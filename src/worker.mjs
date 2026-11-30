import {HEADERS, PERIODS, parseSalesCSV, parseCSV, validateProduct, isoDate, addDays, dayOffset, todayInZone, productMetrics, csvCell, parseTransferMatrix, transferExportMatrix} from './core.mjs';
import {HTML_GZIP} from './html.mjs';
import {SPREADSHEET_GZIP} from './vendor.mjs';
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (product_id TEXT PRIMARY KEY, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', launch_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', indicator TEXT NOT NULL DEFAULT '', custom TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tracking_products (record_id TEXT PRIMARY KEY, product_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', launch_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', indicator TEXT NOT NULL DEFAULT '', custom TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, UNIQUE(product_id,launch_date));
CREATE INDEX IF NOT EXISTS tracking_product_id ON tracking_products(product_id);
CREATE TABLE IF NOT EXISTS sales (product_id TEXT NOT NULL, date TEXT NOT NULL, qty INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', vendor TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '', batch_id TEXT NOT NULL, PRIMARY KEY(product_id,date));
DROP INDEX IF EXISTS sales_date;
CREATE TABLE IF NOT EXISTS coverage (date TEXT PRIMARY KEY, complete INTEGER NOT NULL DEFAULT 0, batch_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, filename TEXT NOT NULL, created_at TEXT NOT NULL, mode TEXT NOT NULL, dates TEXT NOT NULL, source_count INTEGER NOT NULL, row_count INTEGER NOT NULL, negatives INTEGER NOT NULL, total INTEGER NOT NULL, hash TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, action TEXT NOT NULL, product_id TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transfer_guards (id TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok=1));
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
INSERT OR IGNORE INTO settings VALUES ('timezone','America/New_York');
INSERT OR IGNORE INTO tracking_products(record_id,product_id,name,title,url,launch_date,note,indicator,custom,archived,version,updated_at) SELECT product_id||'@'||launch_date,product_id,name,title,url,launch_date,note,indicator,custom,archived,version,updated_at FROM products WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='tracking_schema_v2');
INSERT OR IGNORE INTO settings VALUES ('tracking_schema_v2','1');
`;
let initialized;
const enc=new TextEncoder();
const statusError=(message,status=400)=>Object.assign(new Error(message),{status});
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const now=()=>new Date().toISOString();
async function init(DB){if(!initialized)initialized=DB.exec(SCHEMA).catch(e=>{initialized=null;throw e;});await initialized;}
async function digest(s){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function sign(s,key){const k=await crypto.subtle.importKey('raw',enc.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function equal(a,b){const [x,y]=await Promise.all([digest(a),digest(b)]);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;}
async function authenticated(req,env){
  if(!env.APP_PASSWORD||env.APP_PASSWORD.length<12)return false;
  const v=/(?:^|;\s*)npt_session=([^;]+)/.exec(req.headers.get('Cookie')??'')?.[1];
  if(!v)return false;const [expiry,nonce,mac]=v.split('.');
  if(!expiry||!nonce||!mac||Number(expiry)<Date.now()||Number(expiry)>Date.now()+13*3600000)return false;
  return equal(mac,await sign(`${expiry}.${nonce}`,env.APP_PASSWORD));
}
async function bodyJSON(req){if(Number(req.headers.get('content-length'))>8*1024*1024)throw statusError('文件过大，一次最多8MB',413);const t=await req.text();if(t.length>8*1024*1024)throw statusError('文件过大，一次最多8MB',413);try{return JSON.parse(t);}catch{throw statusError('请求格式错误');}}
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const audit=(db,action,id,detail)=>db.prepare('INSERT INTO audit(created_at,action,product_id,detail) VALUES(?,?,?,?)').bind(now(),action,id,JSON.stringify(detail));
async function settings(DB){return Object.fromEntries((await all(DB,'SELECT * FROM settings')).map(x=>[x.key,x.value]));}
async function dataset(DB,enrich=true){
  const sets=await DB.batch([
    DB.prepare('SELECT * FROM tracking_products ORDER BY launch_date DESC, product_id DESC'),
    DB.prepare('SELECT p.record_id,json_group_object(CAST(julianday(s.date)-julianday(p.launch_date)+1 AS INTEGER),s.qty) AS day_values FROM sales s JOIN tracking_products p ON s.product_id=p.product_id WHERE s.date>=p.launch_date AND s.date<=date(p.launch_date,\'+119 day\') GROUP BY p.record_id'),
    DB.prepare('SELECT * FROM coverage ORDER BY date'),DB.prepare('SELECT * FROM settings'),
    DB.prepare('SELECT id,filename,created_at,mode,dates,source_count,row_count,negatives,total,note FROM imports ORDER BY created_at DESC LIMIT 100'),
    DB.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100')
  ]);
  const cfg=Object.fromEntries(sets[3].results.map(x=>[x.key,x.value]));const today=todayInZone(cfg.timezone);
  const cov=Object.fromEntries(sets[2].results.map(x=>[x.date,{complete:!!x.complete,batch_id:x.batch_id}]));
  const byId=new Map(sets[1].results.map(s=>[s.record_id,JSON.parse(s.day_values)]));
  return {products:sets[0].results.map(p=>{const values=byId.get(p.record_id)??{};const base={...p,custom:JSON.parse(p.custom)};return enrich?{...base,...productMetrics(p,Object.entries(values).map(([n,qty])=>({date:addDays(p.launch_date,Number(n)-1),qty})),cov,today)}:{...base,day_values:values};}),coverage:cov,settings:cfg,today,imports:sets[4].results.map(x=>({...x,dates:JSON.parse(x.dates)})),audit:sets[5].results,headers:HEADERS};
}
function importParsed(b){
  if(!['full','partial'].includes(b.mode))throw statusError('请选择完整日报或部分补数');
  if(b.zeroDate){if(b.mode!=='full'||b.confirmZero!==true)throw statusError('确认零销量日期需要明确确认');return {rows:[],dates:[isoDate(b.zeroDate)],sourceCount:0,duplicates:0,negativeCount:0,total:0};}
  return parseSalesCSV(b.csv??'');
}
async function previewImport(DB,b,parsed){
  const products=await all(DB,'SELECT product_id,name,launch_date FROM tracking_products WHERE archived=0');
  const pmap=new Map();for(const p of products){if(!pmap.has(p.product_id))pmap.set(p.product_id,[]);pmap.get(p.product_id).push(p);}
  let matched=0,outside=0;const unmatched=new Map();
  const example=parsed.rows.slice(0,25).map(r=>({...r,tracked:pmap.has(r.product_id)}));
  for(const r of parsed.rows){const p=pmap.get(r.product_id);if(!p){unmatched.set(r.product_id,{product_id:r.product_id,title:r.title});continue;}if(p.some(x=>dayOffset(x.launch_date,r.date)>=0&&dayOffset(x.launch_date,r.date)<120))matched++;else outside++;}
  const previous=await all(DB,'SELECT date,complete,batch_id FROM coverage WHERE date IN (SELECT value FROM json_each(?))',JSON.stringify(parsed.dates));
  let zeroFill=0;
  if(b.mode==='full'){const keys=new Set(parsed.rows.map(r=>r.product_id+'|'+r.date));for(const p of products)for(const d of parsed.dates)if(dayOffset(p.launch_date,d)>=0&&dayOffset(p.launch_date,d)<120&&!keys.has(p.product_id+'|'+d))zeroFill++;}
  return {...parsed,rows:undefined,matched,outside,unmatched:[...unmatched.values()],unmatchedCount:unmatched.size,zeroFill,previous,example};
}
function salesUpsert(DB,rows,batchId){return DB.prepare(`INSERT INTO sales(product_id,date,qty,title,vendor,type,batch_id)
SELECT json_extract(value,'$.product_id'),json_extract(value,'$.date'),json_extract(value,'$.qty'),json_extract(value,'$.title'),json_extract(value,'$.vendor'),json_extract(value,'$.type'),? FROM json_each(?) WHERE 1
ON CONFLICT(product_id,date) DO UPDATE SET qty=excluded.qty,title=excluded.title,vendor=excluded.vendor,type=excluded.type,batch_id=excluded.batch_id`).bind(batchId,JSON.stringify(rows));}
function productStatement(DB,p,stamp){return DB.prepare('INSERT INTO tracking_products(record_id,product_id,name,title,url,launch_date,note,indicator,custom,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(p.product_id+'@'+p.launch_date,p.product_id,p.name,p.title,p.url,p.launch_date,p.note,p.indicator,JSON.stringify(p.custom),stamp);}
async function transferPlan(DB,b){
 const parsed=parseTransferMatrix(b.matrix,{headerRow:b.headerRow,date1904:!!b.date1904});
 const ids=parsed.records.map(r=>r.product.product_id);
 const existing=await all(DB,'SELECT * FROM tracking_products WHERE product_id IN (SELECT value FROM json_each(?))',JSON.stringify(ids));
 const oldMap=new Map(existing.map(x=>[x.product_id+'@'+x.launch_date,x]));let newCount=0,updateCount=0,launchChanges=0;
 const versions=[],products=[],changes=[];
 for(const rec of parsed.records){
  const old=oldMap.get(rec.product.product_id+'@'+rec.product.launch_date);const oldProduct=old?{...old,custom:JSON.parse(old.custom)}:null;
  const candidate={...(oldProduct??{}),custom:{...(oldProduct?.custom??{}),...rec.product.custom}};
  for(const field of rec.provided)if(field!=='archived')candidate[field]=rec.product[field];
  const product={...validateProduct(candidate),record_id:old?.record_id??rec.product.product_id+'@'+rec.product.launch_date,archived:rec.archived===undefined?!!old?.archived:rec.archived};
  if(old){updateCount++;if(old.launch_date!==product.launch_date)launchChanges++;}else newCount++;
  versions.push({record_id:product.record_id,version:old?.version??0});products.push(product);
  changes.push({record_id:product.record_id,product_id:product.product_id,before:oldProduct,after:product});
 }
 const summary={headerRow:parsed.headerRow,productCount:parsed.productCount,uniqueProductCount:parsed.uniqueProductCount,newCount,updateCount,launchChanges,cellCount:parsed.cellCount,negativeCount:parsed.negativeCount,markerCount:parsed.markerCount,dayColumns:parsed.dayColumns,computedColumns:parsed.computedColumns,customColumns:parsed.customColumns,skippedBlank:parsed.skippedBlank,repeatedHeaders:parsed.repeatedHeaders,versions,example:products.slice(0,15).map(p=>({...p,existing:oldMap.has(p.product_id+'@'+p.launch_date),cells:parsed.records.find(r=>r.product.product_id===p.product_id&&r.product.launch_date===p.launch_date).sales.length}))};
 return {parsed,products,versions,changes,summary};
}
async function commitTransfer(DB,b,plan){
 if(plan.summary.updateCount&&!b.updateExisting)throw statusError('请确认更新已有产品；空白D列不会覆盖已有销量');
 if(!Array.isArray(b.versions)||JSON.stringify(b.versions)!==JSON.stringify(plan.versions))throw statusError('预览后资料发生变化，请重新预览再导入',409);
 const id=crypto.randomUUID(),stamp=now(),rows=plan.parsed.records.flatMap(r=>r.sales.map(s=>({...s,title:''}))),dates=[...new Set(rows.map(r=>r.date))].sort();
 const statements=[DB.prepare(`INSERT INTO transfer_guards(id,ok) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN tracking_products p ON p.record_id=json_extract(j.value,'$.record_id') WHERE COALESCE(p.version,0)<>json_extract(j.value,'$.version')) THEN 0 ELSE 1 END`).bind(id,JSON.stringify(plan.versions))];
 for(let i=0;i<plan.products.length;i+=200){const ps=plan.products.slice(i,i+200).map(p=>({...p,custom:JSON.stringify(p.custom),archived:p.archived?1:0}));
  statements.push(DB.prepare(`INSERT INTO tracking_products(record_id,product_id,name,title,url,launch_date,note,indicator,custom,archived,updated_at)
SELECT json_extract(value,'$.record_id'),json_extract(value,'$.product_id'),json_extract(value,'$.name'),json_extract(value,'$.title'),json_extract(value,'$.url'),json_extract(value,'$.launch_date'),json_extract(value,'$.note'),json_extract(value,'$.indicator'),json_extract(value,'$.custom'),json_extract(value,'$.archived'),? FROM json_each(?) WHERE 1
ON CONFLICT(record_id) DO UPDATE SET name=excluded.name,title=excluded.title,url=excluded.url,launch_date=excluded.launch_date,note=excluded.note,indicator=excluded.indicator,custom=excluded.custom,archived=excluded.archived,version=tracking_products.version+1,updated_at=excluded.updated_at`).bind(stamp,JSON.stringify(ps)));
 }
 for(let i=0;i<rows.length;i+=1000)statements.push(salesUpsert(DB,rows.slice(i,i+1000),id));
 for(let i=0;i<plan.changes.length;i+=100){const changes=plan.changes.slice(i,i+100).map(c=>({product_id:c.product_id,detail:JSON.stringify({...c,batch_id:id})}));statements.push(DB.prepare(`INSERT INTO audit(created_at,action,product_id,detail) SELECT ?,'transfer-product',json_extract(value,'$.product_id'),json_extract(value,'$.detail') FROM json_each(?)`).bind(stamp,JSON.stringify(changes)));}
 statements.push(DB.prepare('INSERT INTO imports(id,filename,created_at,mode,dates,source_count,row_count,negatives,total,hash,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(id,String(b.filename??'新品总表').slice(0,255),stamp,'migration',JSON.stringify(dates),plan.products.length,rows.length,plan.parsed.negativeCount,rows.reduce((s,r)=>s+r.qty,0),await digest(JSON.stringify(b.matrix)),`新增${plan.summary.newCount}款，更新${plan.summary.updateCount}款；${rows.length}个D列单元格`));
 statements.push(audit(DB,'transfer','',{id,...plan.summary,versions:undefined,example:undefined}));
 statements.push(DB.prepare('DELETE FROM transfer_guards WHERE id=?').bind(id));
 try{await DB.batch(statements);}catch(e){if(/CHECK constraint failed/i.test(e.message))throw statusError('其他同事在导入期间修改了资料，请重新预览再导入',409);throw e;}
 return {ok:true,id,newCount:plan.summary.newCount,updateCount:plan.summary.updateCount,cellCount:rows.length};
}
export default {
 async fetch(req,env){
  let response;
  try{response=await route(req,env);}catch(e){if(e.status||(!String(e.message).includes('D1_')&&!String(e.message).includes('SQLITE_')))response=json({error:e.message},e.status??400);else{console.error('Database request failed');response=json({error:'数据库操作失败，请重试；原有数据不会因失败的事务而部分覆盖。'},500);}}
  const h=new Headers(response.headers);h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','same-origin');h.set('X-Frame-Options','DENY');h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  h.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  return new Response(response.body,{status:response.status,headers:h,encodeBody:'manual'});
 }
};
async function route(req,env){
 const url=new URL(req.url),path=url.pathname,method=req.method;
 if(path==='/'&&method==='GET')return new Response(Uint8Array.from(atob(HTML_GZIP),c=>c.charCodeAt(0)),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Encoding':'gzip','Cache-Control':'no-store'}});
 if(path==='/vendor/xlsx.mini.min.js'&&method==='GET')return new Response(Uint8Array.from(atob(SPREADSHEET_GZIP),c=>c.charCodeAt(0)),{headers:{'Content-Type':'text/javascript; charset=utf-8','Content-Encoding':'gzip','Cache-Control':'public, max-age=86400'}});
 if(path==='/favicon.ico')return new Response(null,{status:204});
 if(!path.startsWith('/api/'))return json({error:'页面不存在'},404);
 if(!env.DB)return json({error:'数据库尚未连接，请在 Cloudflare 为此 Worker 添加名为 DB 的 D1 绑定。'},503);
 await init(env.DB);const DB=env.DB;
 if(!['GET','HEAD'].includes(method)&&req.headers.get('Origin')!==url.origin)throw statusError('请求来源不匹配，请刷新页面后重试',403);
 if(path==='/api/session'&&method==='GET')return json({authenticated:await authenticated(req,env),configured:!!env.APP_PASSWORD&&env.APP_PASSWORD.length>=12});
 if(path==='/api/login'&&method==='POST'){
  if(!env.APP_PASSWORD||env.APP_PASSWORD.length<12)throw statusError('请先在 Cloudflare 设置至少12位的 APP_PASSWORD Secret。',503);
  const bucket=Math.floor(Date.now()/900000);const ip=req.headers.get('CF-Connecting-IP')??'local';const key=await digest(ip+'|'+bucket+'|'+env.APP_PASSWORD);
  const result=await DB.prepare('INSERT INTO login_attempts(key,attempts,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(key,Date.now()+900000).first();
  if(result.attempts>10)throw statusError('尝试次数过多，请15分钟后再试',429);
  const b=await bodyJSON(req);if(!await equal(String(b.password??''),env.APP_PASSWORD))throw statusError('访问密码不正确',401);
  const expiry=Date.now()+12*3600000;const nonce=crypto.randomUUID();const content=`${expiry}.${nonce}`;
  await DB.prepare('DELETE FROM login_attempts WHERE expires < ?').bind(Date.now()).run();
  return json({ok:true},200,{'Set-Cookie':`npt_session=${content}.${await sign(content,env.APP_PASSWORD)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`});
 }
 if(!await authenticated(req,env))throw statusError('请先登录',401);
 if(path==='/api/logout'&&method==='POST')return json({ok:true},200,{'Set-Cookie':'npt_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
 if(path==='/api/data'&&method==='GET')return json(await dataset(DB,url.searchParams.get('full')==='1'));
 if(path==='/api/settings'&&method==='POST'){
  const b=await bodyJSON(req);try{todayInZone(b.timezone);}catch{throw statusError('时区无效');}if(typeof b.timezone!=='string'||b.timezone.length>80)throw statusError('时区无效');
  await DB.batch([DB.prepare('INSERT INTO settings(key,value) VALUES(\'timezone\',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(b.timezone),audit(DB,'settings','',{timezone:b.timezone})]);return json({ok:true});
 }
 if(path==='/api/products'&&method==='POST'){
  const b=await bodyJSON(req),p=validateProduct(b);if(await DB.prepare('SELECT 1 FROM tracking_products WHERE product_id=? AND launch_date=?').bind(p.product_id,p.launch_date).first())throw statusError('这个ID的相同上架批次已登记，请编辑现有记录',409);
  await DB.batch([productStatement(DB,p,now()),audit(DB,'create',p.product_id,p)]);return json({ok:true},201);
 }
 if(path.startsWith('/api/products/')&&method==='PUT'){
  const id=decodeURIComponent(path.slice('/api/products/'.length)),b=await bodyJSON(req),p=validateProduct(b);
  const matches=await all(DB,'SELECT * FROM tracking_products WHERE record_id=? OR product_id=?',id,id);if(matches.length>1)throw statusError('此ID有多个批次，请从表格选择具体记录');const old=matches[0];if(old&&p.product_id!==old.product_id)throw statusError('Product ID不能修改；请另建记录');if(!old)throw statusError('产品不存在',404);if(old.version!==b.version)throw statusError('这条产品已被其他人修改，请刷新后重试',409);
  const out=await DB.batch([
    DB.prepare('INSERT INTO audit(created_at,action,product_id,detail) SELECT ?,\'edit\',product_id,? FROM tracking_products WHERE record_id=? AND version=?').bind(now(),JSON.stringify({before:old,after:p,archived:!!b.archived}),old.record_id,b.version),
    DB.prepare('UPDATE tracking_products SET name=?,title=?,url=?,launch_date=?,note=?,indicator=?,custom=?,archived=?,version=version+1,updated_at=? WHERE record_id=? AND version=?').bind(p.name,p.title,p.url,p.launch_date,p.note,p.indicator,JSON.stringify(p.custom),b.archived?1:0,now(),old.record_id,b.version)
  ]);if(!out[1].meta.changes)throw statusError('产品已被他人修改，请刷新',409);return json({ok:true});
 }
 if(path==='/api/products/bulk'&&method==='POST'){
  const b=await bodyJSON(req);if(!Array.isArray(b.products)||b.products.length===0||b.products.length>1000)throw statusError('每次批量登记1～1000款产品');
  const ps=b.products.map(validateProduct);if(new Set(ps.map(x=>x.product_id+'@'+x.launch_date)).size!==ps.length)throw statusError('批量资料中有重复 Product ID');
  const existing=await all(DB,"SELECT record_id FROM tracking_products WHERE product_id||'@'||launch_date IN (SELECT value FROM json_each(?))",JSON.stringify(ps.map(x=>x.product_id+'@'+x.launch_date)));if(existing.length)throw statusError('以下产品已登记，请移除或单独编辑：'+existing.map(x=>x.record_id).slice(0,10).join('、'),409);
  const payload=ps.map(p=>({...p,record_id:p.product_id+'@'+p.launch_date,custom:JSON.stringify(p.custom)}));
  await DB.batch([DB.prepare(`INSERT INTO tracking_products(record_id,product_id,name,title,url,launch_date,note,indicator,custom,updated_at) SELECT json_extract(value,'$.record_id'),json_extract(value,'$.product_id'),json_extract(value,'$.name'),json_extract(value,'$.title'),json_extract(value,'$.url'),json_extract(value,'$.launch_date'),json_extract(value,'$.note'),json_extract(value,'$.indicator'),json_extract(value,'$.custom'),? FROM json_each(?)`).bind(now(),JSON.stringify(payload)),audit(DB,'bulk-create','',{count:ps.length,ids:ps.map(x=>x.product_id)})]);return json({ok:true,count:ps.length});
 }
 if((path==='/api/import/preview'||path==='/api/import')&&method==='POST'){
  const b=await bodyJSON(req),parsed=importParsed(b);
  if(path.endsWith('/preview'))return json(await previewImport(DB,b,parsed));
  if(b.mode==='full'&&b.confirmFull!==true)throw statusError('完整日报模式需确认文件覆盖所选日期的全站产品');
  const id=crypto.randomUUID(),stamp=now(),hash=await digest((b.csv??b.zeroDate)+'|'+b.mode);const statements=[];
  if(b.mode==='full')statements.push(DB.prepare('DELETE FROM sales WHERE date IN (SELECT value FROM json_each(?))').bind(JSON.stringify(parsed.dates)));
  for(let i=0;i<parsed.rows.length;i+=1000)statements.push(salesUpsert(DB,parsed.rows.slice(i,i+1000),id));
  statements.push(DB.prepare(`INSERT INTO coverage(date,complete,batch_id) SELECT value,?,? FROM json_each(?) WHERE 1 ON CONFLICT(date) DO UPDATE SET complete=MAX(coverage.complete,excluded.complete),batch_id=excluded.batch_id`).bind(b.mode==='full'?1:0,id,JSON.stringify(parsed.dates)));
  statements.push(DB.prepare('INSERT INTO imports(id,filename,created_at,mode,dates,source_count,row_count,negatives,total,hash,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(id,String(b.filename??'零销量日期确认').slice(0,255),stamp,b.mode,JSON.stringify(parsed.dates),parsed.sourceCount,parsed.rows.length,parsed.negativeCount,parsed.total,hash,parsed.duplicates?`${parsed.duplicates} 行同产品同日期汇总`:''));
  statements.push(audit(DB,'import','',{id,dates:parsed.dates,mode:b.mode,count:parsed.rows.length}));
  await DB.batch(statements);return json({ok:true,id,dates:parsed.dates,count:parsed.rows.length});
 }
 if((path==='/api/transfer/preview'||path==='/api/transfer')&&method==='POST'){const b=await bodyJSON(req),plan=await transferPlan(DB,b);return json(path.endsWith('/preview')?plan.summary:await commitTransfer(DB,b,plan));}
 if(path==='/api/export/table'&&method==='GET'){const d=await dataset(DB);return json({...transferExportMatrix(d.products),today:d.today});}
 if(path==='/api/catalog'&&method==='GET')return json(await all(DB,'SELECT product_id, MAX(title) AS title FROM sales GROUP BY product_id ORDER BY title'));
 if(path==='/api/export.csv'&&method==='GET'){
  const d=await dataset(DB);const {matrix}=transferExportMatrix(d.products);
  return new Response('\uFEFF'+matrix.map(r=>r.map(csvCell).join(',')).join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="new-products-120-days.csv"','Cache-Control':'no-store'}});
 }
 if(path==='/api/backup.json'&&method==='GET'){
  const out=await DB.batch(['tracking_products','sales','coverage','imports','audit','settings'].map(t=>DB.prepare('SELECT * FROM '+t)));
  return json({format:'new-product-tracker-v2',created_at:now(),tables:Object.fromEntries(['tracking_products','sales','coverage','imports','audit','settings'].map((t,i)=>[t,out[i].results]))},200,{'Content-Disposition':'attachment; filename="new-product-tracker-backup.json"'});
 }
 return json({error:'接口不存在'},404);
}
