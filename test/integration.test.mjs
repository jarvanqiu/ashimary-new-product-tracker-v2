import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import Worker from '../src/worker.mjs';import {LocalD1} from './d1-adapter.mjs';import {HEADERS} from '../src/core.mjs';
const DB=new LocalD1(),env={DB,APP_PASSWORD:'only-local-test-password-2026'};let cookie='';
async function call(path,body,method=body?'POST':'GET',auth=true){const headers={Origin:'https://tracker.test','Content-Type':'application/json'};if(auth)headers.Cookie=cookie;const res=await Worker.fetch(new Request('https://tracker.test'+(path==='/api/data'?path+'?full=1':path),{method,headers,body:body?JSON.stringify(body):undefined}),env);return res;}
const csv=(date,rows)=>[HEADERS.join(','),...rows.map(([id,q])=>[date,'title','vendor','type',id,q,0,0,0,0,0,0].join(','))].join('\n');
test('完整业务流程与权限：导入、补录新品、重复覆盖、缺数、完整替换、审计、并发保护',async()=>{
 assert.equal((await call('/api/data',null,'GET',false)).status,401);
 assert.equal((await call('/api/login',{password:'wrong'},'POST',false)).status,401);
 const login=await call('/api/login',{password:env.APP_PASSWORD},'POST',false);assert.equal(login.status,200);cookie=login.headers.get('Set-Cookie').split(';')[0];
 const real=readFileSync(new URL('./fixtures/shopify-daily-sales.csv', import.meta.url),'utf8');const preview=await call('/api/import/preview',{mode:'full',csv:real});assert.equal((await preview.json()).sourceCount,132);
 assert.equal((await call('/api/import',{mode:'full',csv:real})).status,400);
 assert.equal((await call('/api/import',{mode:'full',csv:real,filename:'real.csv',confirmFull:true})).status,200);
 const product={product_id:'15457849966774',name:'原表测试新品',launch_date:'2026-11-07',custom:{负责人:'运营'}};
 assert.equal((await call('/api/products',product)).status,201);
 let data=await (await call('/api/data')).json();assert.equal(data.products[0].days[20].qty,1);assert.equal(data.products[0].custom.负责人,'运营');
 assert.equal((await call('/api/import',{mode:'partial',csv:csv('2026-11-27',[[product.product_id,4]])})).status,200);
 assert.equal((await call('/api/import',{mode:'partial',csv:csv('2026-11-27',[[product.product_id,4]])})).status,200);
 data=await (await call('/api/data')).json();assert.equal(data.products[0].days[20].qty,4);
 assert.equal((await call('/api/import',{mode:'full',confirmFull:true,csv:csv('2026-11-27',[['999',2]])})).status,200);
 data=await (await call('/api/data')).json();assert.equal(data.products[0].days[20].qty,0);assert.ok(data.products[0].missing>0);
 const version=data.products[0].version;
 assert.equal((await call('/api/products/'+product.product_id,{...product,launch_date:'2026-11-27',version},'PUT')).status,200);
 assert.equal((await call('/api/products/'+product.product_id,{...product,version},'PUT')).status,409);
 assert.equal((await call('/api/products/bulk',{products:[{product_id:'12345',name:'批量产品',launch_date:'2026-11-27'}]})).status,200);
 data=await (await call('/api/data')).json();assert.equal(data.products.find(p=>p.product_id===product.product_id).days[0].qty,0);
 const before=DB.sql.prepare('SELECT count(*) n FROM sales').get().n;
 assert.equal((await call('/api/import',{mode:'full',confirmFull:true,csv:csv('2026-11-27',[['12345','invalid']])})).status,400);
 assert.equal(DB.sql.prepare('SELECT count(*) n FROM sales').get().n,before);
 const backup=await (await call('/api/backup.json')).json();assert.equal(backup.tables.tracking_products.length,2);assert.ok(backup.tables.audit.length>0);assert.equal(backup.APP_PASSWORD,undefined);
 const exported=await (await call('/api/export.csv')).text();assert.ok(exported.includes('D120'));assert.ok(exported.includes('15457849966774'));
 const bad=await Worker.fetch(new Request('https://tracker.test/api/products',{method:'POST',headers:{Origin:'https://evil.test',Cookie:cookie},body:JSON.stringify(product)}),env);assert.equal(bad.status,403);
 const logout=await call('/api/logout',{});assert.ok(logout.headers.get('Set-Cookie').includes('Max-Age=0'));
});
test('D1批事务失败回滚，避免销量部分覆盖',async()=>{const before=DB.sql.prepare('SELECT count(*) n FROM sales').get().n;await assert.rejects(DB.batch([DB.prepare('DELETE FROM sales'),DB.prepare('INSERT INTO table_does_not_exist VALUES (1)')]));assert.equal(DB.sql.prepare('SELECT count(*) n FROM sales').get().n,before);});

test('总表迁入：预览、新增、幂等更新、空白保留、0覆盖、版本冲突与重新导出',async()=>{
 const matrix=[['腾讯文档新品表'],['产品','Product ID','上架日期','上架标题','备注','7天日均','负责人','D1','D2','D3','D120'],['迁移测试','99999999999999999999','2026-06-01','Title','旧备注',999,'甲',0,3,'',-1]];
 let body={matrix,filename:'腾讯新品.xlsx'};
 assert.equal((await call('/api/transfer/preview',body,'POST',false)).status,401);
 let preview=await (await call('/api/transfer/preview',body)).json();assert.equal(preview.newCount,1);assert.equal(preview.cellCount,3);
 let result=await call('/api/transfer',{...body,versions:preview.versions});assert.equal(result.status,200);
 let d=await (await call('/api/data')).json();let p=d.products.find(x=>x.product_id==='99999999999999999999');assert.equal(p.days[0].qty,0);assert.equal(p.days[1].qty,3);assert.equal(p.days[2].qty,null);assert.equal(p.days[119].qty,-1);assert.equal(p.metrics[7].value,3/7);assert.equal(p.custom.负责人,'甲');
 const first=(await call('/api/transfer/preview',body));preview=await first.json();assert.equal(preview.updateCount,1);
 assert.equal((await call('/api/transfer',{...body,versions:preview.versions})).status,400);
 assert.equal((await call('/api/transfer',{...body,versions:preview.versions,updateExisting:true})).status,200);
 assert.equal((await call('/api/transfer',{...body,versions:preview.versions,updateExisting:true})).status,409);
 matrix[2][4]='新备注';matrix[2][7]='';matrix[2][8]=0;
 preview=await (await call('/api/transfer/preview',body)).json();assert.equal((await call('/api/transfer',{...body,versions:preview.versions,updateExisting:true})).status,200);
 d=await (await call('/api/data')).json();p=d.products.find(x=>x.product_id==='99999999999999999999');assert.equal(p.days[0].qty,0);assert.equal(p.days[1].qty,0);assert.equal(p.note,'新备注');
 const exported=await (await call('/api/export/table')).json();const migration=await (await call('/api/transfer/preview',{matrix:exported.matrix})).json();assert.equal(migration.productCount,d.products.length);
 const vendor=await call('/vendor/xlsx.mini.min.js',null,'GET',false);assert.equal(vendor.status,200);assert.equal(vendor.headers.get('Content-Encoding'),'gzip');assert.ok((await new Response(vendor.body.pipeThrough(new DecompressionStream('gzip'))).text()).includes('0.20.3'));
 const home=await call('/',null,'GET',false);assert.ok((await new Response(home.body.pipeThrough(new DecompressionStream('gzip'))).text()).includes('总表导入与导出'));
 assert.equal(DB.sql.prepare('SELECT count(*) n FROM transfer_guards').get().n,0);
 // A concurrent edit after a plan must make the guarded SQL batch roll back.
 await assert.rejects(DB.batch([DB.prepare('INSERT INTO transfer_guards(id,ok) VALUES(?,0)').bind('blocked'),DB.prepare('DELETE FROM tracking_products')]));assert.equal(DB.sql.prepare('SELECT count(*) n FROM tracking_products').get().n,3);
});

test('复用ID的两段120天记录独立，编辑和日报回填不会串到另一批次',async()=>{
 const matrix=[['产品','Product ID','上架日期','D1'],['旧Bob','8260151640246','2025-07-15',21],['新Bob','8260151640246','2026-07-01',4]];let b={matrix,filename:'复用ID.xlsx'};const preview=await (await call('/api/transfer/preview',b)).json();assert.equal(preview.productCount,2);assert.equal(preview.uniqueProductCount,1);assert.equal((await call('/api/transfer',{...b,versions:preview.versions})).status,200);
 let d=await (await call('/api/data')).json();let ps=d.products.filter(p=>p.product_id==='8260151640246');assert.equal(ps.length,2);assert.equal(ps.find(p=>p.launch_date==='2025-07-15').total,21);assert.equal(ps.find(p=>p.launch_date==='2026-07-01').total,4);
 const old=ps.find(p=>p.launch_date==='2025-07-15');assert.equal((await call('/api/products/'+encodeURIComponent(old.record_id),{...old,note:'只更新旧批次'},'PUT')).status,200);
 await call('/api/import',{mode:'partial',csv:csv('2026-07-01',[['8260151640246',9]])});d=await (await call('/api/data')).json();ps=d.products.filter(p=>p.product_id==='8260151640246');assert.equal(ps.find(p=>p.launch_date==='2025-07-15').total,21);assert.equal(ps.find(p=>p.launch_date==='2026-07-01').total,9);assert.equal(ps.find(p=>p.launch_date==='2026-07-01').note,'');
 const exported=await (await call('/api/export/table')).json();const p=await (await call('/api/transfer/preview',{matrix:exported.matrix})).json();assert.equal(p.productCount,d.products.length);
});
