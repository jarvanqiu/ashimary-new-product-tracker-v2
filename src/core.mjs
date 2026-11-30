export const HEADERS = ['Day','Product title','Product vendor','Product type','Product ID','Net items sold','Gross sales','Discounts','Sales reversals','Net sales','Taxes','Total sales'];
export const PERIODS = [7,14,30,60,90,120];
export const DAY_MS = 86400000;
export function isoDate(value) {
  const s=String(value??'').trim().replaceAll('/','-');
  const m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if(!m) throw Error('日期格式应为 YYYY-MM-DD');
  const out=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  if(!Number.isFinite(Date.parse(out))||new Date(out).toISOString().slice(0,10)!==out) throw Error('日期不存在：'+s);
  return out;
}
export const dayOffset = (start,end)=>Math.round((Date.parse(end)-Date.parse(start))/DAY_MS);
export const addDays = (day,n)=>new Date(Date.parse(day)+n*DAY_MS).toISOString().slice(0,10);
export function todayInZone(zone='America/New_York',now=new Date()) {
  const p=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const o=Object.fromEntries(p.map(x=>[x.type,x.value]));return `${o.year}-${o.month}-${o.day}`;
}
export function parseCSV(input) {
  const text=String(input).replace(/^\uFEFF/,'');
  let rows=[],row=[],cell='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted) {if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'&&!cell&&!closed){quoted=true;continue;}
    if(c===','){row.push(cell);cell='';closed=false;continue;}
    if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()!==''))rows.push(row);row=[];cell='';closed=false;continue;}
    if(closed&&c.trim())throw Error('CSV 引号后出现非法字符');
    if(c==='"')throw Error('CSV 引号格式错误');
    if(!closed)cell+=c;
  }
  if(quoted)throw Error('CSV 有未闭合的引号');
  row.push(cell);if(row.some(x=>x.trim()!==''))rows.push(row);
  return rows;
}
export function parseSalesCSV(text) {
  const matrix=parseCSV(text);
  if(matrix.length<2)throw Error('文件没有销量数据；零销量整日请使用“确认零销量日期”');
  const headers=matrix.shift().map(x=>x.trim());
  if(new Set(headers).size!==headers.length)throw Error('CSV 存在重复表头');
  const missing=HEADERS.filter(h=>!headers.includes(h));
  if(missing.length)throw Error('缺少固定表头：'+missing.join(', '));
  const index=Object.fromEntries(headers.map((x,i)=>[x,i]));
  const grouped=new Map();const errors=[];let sourceCount=0,duplicates=0;
  matrix.forEach((r,i)=>{
    try{
      if(r.length!==headers.length)throw Error('列数与表头不一致');
      const id=r[index['Product ID']].trim();
      if(!/^\d+$/.test(id))throw Error('Product ID 必须为完整数字文本，不能是科学计数法');
      const date=isoDate(r[index.Day]);const raw=r[index['Net items sold']].trim();
      if(!/^-?\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw Error('Net items sold 必须为整数（允许负数）');
      const qty=Number(raw);const key=id+'|'+date;const old=grouped.get(key);
      if(old){old.qty+=qty;duplicates++;if(!Number.isSafeInteger(old.qty))throw Error('汇总销量超出整数范围');}
      else grouped.set(key,{product_id:id,date,qty,title:r[index['Product title']].trim(),vendor:r[index['Product vendor']].trim(),type:r[index['Product type']].trim()});
      sourceCount++;
    }catch(e){errors.push(`第 ${i+2} 行：${e.message}`);}
  });
  if(errors.length)throw Error(errors.slice(0,12).join('\n')+(errors.length>12?`\n另有 ${errors.length-12} 条错误`:''));
  const rows=[...grouped.values()];const dates=[...new Set(rows.map(x=>x.date))].sort();
  if(dates.length>120)throw Error('一次最多导入120个日期，请拆分文件');
  return {rows,dates,sourceCount,duplicates,negativeCount:rows.filter(x=>x.qty<0).length,total:rows.reduce((s,x)=>s+x.qty,0)};
}
export function validateProduct(p) {
  const product_id=String(p.product_id??'').trim();if(!/^\d{1,30}$/.test(product_id))throw Error('请输入完整的数字 Product ID');
  const name=String(p.name??'').trim();if(!name)throw Error('请填写产品内部名称');
  const launch_date=isoDate(p.launch_date);let url=String(p.url??'').trim();
  if(url&&!/^https?:\/\//i.test(url))throw Error('产品链接必须以 https:// 或 http:// 开头');
  let custom=p.custom??{};
  if(typeof custom!=='object'||Array.isArray(custom)||custom===null)throw Error('自定义字段格式错误');
  if(Object.keys(custom).length>20)throw Error('每款产品最多20个自定义字段');
  custom=Object.fromEntries(Object.entries(custom).map(([k,v])=>[k.trim().slice(0,60),String(v).slice(0,2000)]).filter(([k])=>k));
  const out={product_id,name,launch_date,url,title:String(p.title??'').trim(),note:String(p.note??''),indicator:String(p.indicator??''),custom};
  if(Object.values(out).some(x=>typeof x==='string'&&x.length>4000))throw Error('字段内容过长');
  return out;
}
export function productMetrics(product, sales, coverage, today) {
  const lastComplete=addDays(today,-1);const elapsed=Math.max(0,Math.min(120,dayOffset(product.launch_date,lastComplete)+1));
  const byDate=new Map(sales.map(x=>[x.date,x.qty]));
  const days=Array.from({length:120},(_,i)=>{
    const date=addDays(product.launch_date,i);const known=byDate.has(date);const cov=coverage[date];
    return {day:i+1,date,qty:known?byDate.get(date):(cov?.complete?0:null),state:date>today?'future':date===today?'today':known||cov?.complete?'known':'missing'};
  });
  const metrics=Object.fromEntries(PERIODS.map(n=>{
    const slice=days.slice(0,n);const eligible=slice.filter(x=>x.date<today);
    return [n,{value:slice.filter(x=>x.date<today).reduce((s,x)=>s+(x.qty??0),0)/n,missing:eligible.filter(x=>x.qty===null).length,mature:elapsed>=n}];
  }));
  return {days,metrics,elapsed,total:days.filter(x=>x.date<today).reduce((s,x)=>s+(x.qty??0),0),missing:days.filter(x=>x.date<today&&x.qty===null).length,complete:elapsed===120};
}
export function csvCell(value) {let s=String(value??'');if(/^[=+@\t\r]/.test(s)||(/^\-/.test(s)&&!/^\-?\d+(\.\d+)?$/.test(s)))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}

export function transferHeader(value) {
  return String(value??'').replace(/^\uFEFF/,'').normalize('NFKC').replace(/[\s\u200b\uFEFF]+/g,'').toLowerCase();
}
const TRANSFER_FIELDS={
  '产品':'name','产品名称':'name','产品内部名称':'name','name':'name',
  'productid':'product_id','产品id':'product_id','product_id':'product_id',
  '上架标题':'title','产品标题':'title','title':'title',
  '产品链接':'url','商品链接':'url','url':'url',
  '上架日期':'launch_date','上市日期':'launch_date','launch_date':'launch_date',
  '备注':'note','note':'note','表现指标':'indicator','indicator':'indicator','归档':'archived','archived':'archived'
};
function transferColumn(value){
 const h=transferHeader(value);if(!h)return {kind:'empty'};
 if(TRANSFER_FIELDS[h])return {kind:'field',key:TRANSFER_FIELDS[h]};
 const day=/^(?:d|day)(\d+)(?:\(.*\))?$/.exec(h);if(day){const n=Number(day[1]);if(n<1||n>120)throw Error('D列超出D1～D120：'+value);return {kind:'day',day:n};}
 if(/^(?:前)?(?:7|14|30|60|90|120)(?:天)?日均(?:销量)?$/.test(h)||/^(?:120天.*(?:销量|总计|合计)|120天内累计(?:净销量)?|累计(?:净)?销量|销量总计|销量合计|120天总销量)$/.test(h))return {kind:'computed'};
 return {kind:'custom',key:String(value).trim().replace(/\s+/g,' ')};
}
export function findTransferHeader(matrix){
 for(let i=0;i<Math.min(matrix.length,100);i++){
  const fields=matrix[i].map(v=>TRANSFER_FIELDS[transferHeader(v)]);
  if(['name','product_id','launch_date'].every(x=>fields.includes(x)))return i;
 }
 throw Error('未识别到新品表头，需要包含“产品、Product ID、上架日期”；支持表头上方有标题行。');
}
export function transferDate(value,date1904=false){
 if(value instanceof Date){if(!Number.isFinite(value.getTime()))throw Error('上架日期无效');return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;}
 if(typeof value==='number'){
  if(!Number.isFinite(value)||value<(date1904?0:1)||value>100000)throw Error('Excel日期序列无效');
  return addDays(date1904?'1904-01-01':value<60?'1899-12-31':'1899-12-30',Math.floor(value));
 }
 const raw=String(value??'').trim();const reup=/(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})\s*重上/.exec(raw);const s=(reup?reup[1]:raw).replace(/年|月/g,'-').replace(/日$/,'');return isoDate(s);
}
export function parseTransferMatrix(matrix,{headerRow,date1904=false}={}){
 if(!Array.isArray(matrix)||matrix.length<2||matrix.length>20000)throw Error('新品总表需包含表头和数据，最多20000行');
 if(matrix.some(r=>!Array.isArray(r)||r.length>400))throw Error('表格列数过多或格式错误（最多400列）');
 const h=headerRow===undefined?findTransferHeader(matrix):Number(headerRow);
 if(!Number.isInteger(h)||h<0||h>=matrix.length)throw Error('表头行无效');
 const headers=matrix[h],columns=headers.map(transferColumn);const required=['name','product_id','launch_date'];
 for(const k of required)if(!columns.some(c=>c.kind==='field'&&c.key===k))throw Error('缺少必需列：'+k);
 const keys=columns.map(c=>c.kind==='empty'||c.kind==='computed'?null:c.kind+':'+(c.key??c.day)).filter(Boolean);
 if(new Set(keys).size!==keys.length)throw Error('表头中存在重复资料字段或D列，请先合并重复列');
 const records=[],errors=[],seen=new Set();let skippedBlank=0,repeatedHeaders=0,cellCount=0,negativeCount=0,markerCount=0;
 for(let i=h+1;i<matrix.length;i++){
  const r=matrix[i];if(!r.some(x=>x!==null&&x!==undefined&&String(x).trim()!=='')){skippedBlank++;continue;}
  if(required.every(k=>{const at=columns.findIndex(c=>c.key===k&&c.kind==='field');return TRANSFER_FIELDS[transferHeader(r[at])]===k;})){repeatedHeaders++;continue;}
  try{
   const fields={},custom={},sales=[],markers=[];let archived;
   columns.forEach((c,j)=>{
    const v=r[j];if(c.kind==='field'){
      if(c.key==='archived'){if(v===null||v===undefined||v==='')archived=false;else if(['是','true','1','已归档','yes'].includes(transferHeader(v)))archived=true;else if(['否','false','0','未归档','no'].includes(transferHeader(v)))archived=false;else throw Error('归档列仅支持是/否');}
      else fields[c.key]=v??'';
    }else if(c.kind==='custom')custom[c.key]=String(v??'');
   });
   if(typeof fields.product_id==='number'&&!Number.isSafeInteger(fields.product_id))throw Error('Product ID已超出Excel精度，请将原始ID改为文本后重导');
   fields.product_id=String(fields.product_id).trim();
   const originalDate=fields.launch_date;fields.launch_date=transferDate(fields.launch_date,date1904);const recordKey=fields.product_id+'@'+fields.launch_date;if(seen.has(recordKey))throw Error('同一Product ID和上架日期重复：'+recordKey);if(typeof originalDate==='string'&&/重上/.test(originalDate))markers.push('原表上架记录：'+originalDate.replace(/\s*\n\s*/g,'；')+'；D1按重上日期');
   const product=validateProduct({...fields,custom});
   columns.forEach((c,j)=>{
    if(c.kind!=='day')return;const v=r[j];
    if(v===null||v===undefined||String(v).trim()===''||['?','—','-','待补数'].includes(String(v).trim()))return;
    if(['已下架','下架','停售','已停售'].includes(String(v).trim())){markers.push(`原表D${c.day}（${addDays(product.launch_date,c.day-1)}）：${String(v).trim()}`);markerCount++;return;}
    if(typeof v==='boolean'||!/^[-+]?\d+(?:\.0+)?$/.test(String(v).trim())||!Number.isSafeInteger(Number(v)))throw Error('D'+c.day+'必须是整数、0或空白；发现：'+String(v).slice(0,50));
    const qty=Number(v);sales.push({product_id:product.product_id,date:addDays(product.launch_date,c.day-1),qty,title:product.title,vendor:'',type:''});if(qty<0)negativeCount++;
   });
   if(r.slice(headers.length).some(v=>v!==null&&v!==undefined&&String(v).trim()!==''))throw Error('表头范围之外有数据列，不能自动丢弃');
   if(markers.length)product.note=[product.note,...markers].filter(Boolean).join('\n');
   seen.add(recordKey);cellCount+=sales.length;
   records.push({product,provided:[...new Set([...columns.filter(c=>c.kind==='field').map(c=>c.key),...(markers.length?['note']:[])])],archived,sales,row:i+1});
  }catch(e){errors.push('第'+(i+1)+'行：'+e.message);}
 }
 if(errors.length)throw Error(errors.slice(0,15).join('\n')+(errors.length>15?'\n另有'+(errors.length-15)+'行错误':''));
 if(!records.length)throw Error('没有可导入的新品资料');if(records.length>2000)throw Error('一次最多导入2000款新品，请拆分文件');
 const calendar=new Map();for(const rec of records)for(const sale of rec.sales){const key=sale.product_id+'|'+sale.date;if(calendar.has(key)&&calendar.get(key)!==sale.qty)throw Error('复用ID的跟踪批次在同一日期销量冲突：'+key);calendar.set(key,sale.qty);}
 return {records,uniqueProductCount:new Set(records.map(r=>r.product.product_id)).size,headerRow:h,productCount:records.length,cellCount,negativeCount,markerCount,skippedBlank,repeatedHeaders,dayColumns:columns.filter(c=>c.kind==='day').length,computedColumns:columns.filter(c=>c.kind==='computed').length,customColumns:columns.filter(c=>c.kind==='custom').map(c=>c.key)};
}
export function transferExportMatrix(products){
 const reserved=new Set(['产品','Product ID','上架标题','产品链接','上架日期','备注','表现指标','归档','120天内累计净销量',...PERIODS.map(n=>'前'+n+'天日均'),...Array.from({length:120},(_,i)=>'D'+(i+1))].map(transferHeader));
 const custom=[...new Set(products.flatMap(p=>Object.keys(p.custom??{})))].filter(k=>!reserved.has(transferHeader(k)));
 const headers=['产品','Product ID','上架标题','产品链接','上架日期','备注','表现指标','归档','120天内累计净销量',...PERIODS.map(n=>'前'+n+'天日均'),...custom,...Array.from({length:120},(_,i)=>'D'+(i+1))];
 const rows=products.map(p=>[p.name,p.product_id,p.title,p.url,p.launch_date,p.note,p.indicator,p.archived?'是':'否',p.total,...PERIODS.map(n=>p.metrics[n].value),...custom.map(k=>p.custom[k]??''),...p.days.map(x=>x.state==='future'?'':x.qty===null?'?':x.qty)]);
 return {matrix:[headers,...rows],custom};
}
