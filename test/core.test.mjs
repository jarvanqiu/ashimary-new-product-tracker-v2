import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {HEADERS,parseCSV,parseSalesCSV,productMetrics,addDays,isoDate,validateProduct,todayInZone,csvCell} from '../src/core.mjs';
const file=readFileSync(new URL('./fixtures/shopify-daily-sales.csv', import.meta.url),'utf8');
test('用户原始CSV：132行、日期、产品ID文本、负销量原样保留',()=>{const p=parseSalesCSV(file);assert.equal(p.sourceCount,132);assert.deepEqual(p.dates,['2026-11-27']);assert.equal(p.negativeCount,2);assert.equal(p.rows.find(x=>x.product_id==='15457849966774').qty,1);assert.equal(p.rows.find(x=>x.product_id==='7583532646582').qty,-1);});
test('CSV正确解析BOM、逗号、双引号和多行字段',()=>{assert.deepEqual(parseCSV('\uFEFFa,b\r\n"hello, world","a""b\nc"\r\n'),[['a','b'],['hello, world','a"b\nc']]);assert.throws(()=>parseCSV('a,b\n"oops,b'),/未闭合/);});
test('同产品同日期跨标题聚合，科学计数法ID与空销量拒绝',()=>{const rows=[HEADERS.join(','),'2026-11-27,a,b,c,123,2,0,0,0,0,0,0','2026-11-27,z,b,c,123,-1,0,0,0,0,0,0'].join('\n');assert.equal(parseSalesCSV(rows).rows[0].qty,1);assert.equal(parseSalesCSV(rows).duplicates,1);assert.throws(()=>parseSalesCSV(rows.replace('123','1.23E+13')),/科学计数法/);assert.throws(()=>parseSalesCSV(rows.replace(',2,',',,')),/整数/);});
test('上架当日D1，第120天计入，第121天不计入；固定分母',()=>{const p={launch_date:'2026-11-27'};const m=productMetrics(p,[{date:'2026-11-27',qty:3},{date:'2027-03-26',qty:2},{date:'2027-03-27',qty:99}],{},'2027-03-28');assert.equal(m.days[0].date,'2026-11-27');assert.equal(m.days[119].date,'2027-03-26');assert.equal(m.metrics[7].value,3/7);assert.equal(m.total,5);assert.equal(m.complete,true);});
test('未来空白、漏数未知、完整日报补0、当日数不计入已完成日均',()=>{const m=productMetrics({launch_date:'2026-11-27'},[{date:'2026-11-27',qty:3},{date:'2026-11-30',qty:7}],{'2026-11-28':{complete:true}},'2026-11-30');assert.equal(m.days[0].qty,3);assert.equal(m.days[1].qty,0);assert.equal(m.days[2].qty,null);assert.equal(m.days[4].state,'future');assert.equal(m.metrics[7].value,3/7);assert.equal(m.metrics[7].missing,1);assert.equal(m.elapsed,3);});
test('日期验证、闰年和店铺时区',()=>{assert.equal(isoDate('2026/1/2'),'2026-01-02');assert.throws(()=>isoDate('2026-02-29'));assert.equal(addDays('2028-02-28',1),'2028-02-29');assert.equal(todayInZone('America/New_York',new Date('2026-11-28T01:00:00Z')),'2026-11-27');});
test('链接拒绝脚本，CSV导出防公式注入',()=>{assert.throws(()=>validateProduct({product_id:'123',name:'n',launch_date:'2026-11-27',url:'javascript:alert(1)'}));assert.equal(csvCell('=HYPERLINK("x")'),'"\'=HYPERLINK(""x"")"');assert.equal(csvCell(-1),'"-1"');});

test('腾讯总表：自动跳过标题与重复表头、保留0和负数、空白与问号不补0',async()=>{
 const {parseTransferMatrix}=await import('../src/core.mjs');
 const m=[['新品运营总表'],['产品','Product ID','上架日期','7天\n日均','120天新品期内销量总计','负责人','D1','D2','D3','D120'],['产品A','15457849966774','2026/11/27','#DIV/0!',99,'运营',0,'',-1,3],[],['产品','Product ID','上架日期'],['产品B','99999999999999999999','2026-11-28','',0,'乙','?',2,'','']];
 const p=parseTransferMatrix(m);assert.equal(p.headerRow,1);assert.equal(p.productCount,2);assert.equal(p.computedColumns,2);assert.equal(p.cellCount,4);assert.equal(p.negativeCount,1);assert.equal(p.records[0].sales[0].qty,0);assert.equal(p.records[0].sales[2].date,'2027-03-26');assert.equal(p.records[1].product.product_id,'99999999999999999999');assert.equal(p.records[0].product.custom.负责人,'运营');assert.equal(p.repeatedHeaders,1);
});
test('腾讯总表：Excel日期序列、1904日期系统、重复ID与公式错误校验',async()=>{
 const {parseTransferMatrix,transferDate}=await import('../src/core.mjs');
 assert.equal(transferDate(46353),'2026-11-27');assert.equal(transferDate(0,true),'1904-01-01');
 const h=['产品','Product ID','上架日期','D1'];
 assert.throws(()=>parseTransferMatrix([h,['A','123','2026-11-27',1],['B','123','2026-11-27',2]]),/重复/);
 assert.throws(()=>parseTransferMatrix([h,['A','123','2026-11-27','公式未计算或错误']]),/D1/);
 assert.throws(()=>parseTransferMatrix([h,['A',99999999999999999999,'2026-11-27',1]]),/精度/);
 assert.throws(()=>parseTransferMatrix([['产品','Product ID','上架日期','D121'],['A','1','2026-11-27',0]]),/D1～D120/);
});
test('导出总表可重新导入，缺数、ID、自定义字段和已知0保持一致',async()=>{
 const {transferExportMatrix,parseTransferMatrix}=await import('../src/core.mjs');
 const p={...validateProduct({product_id:'15457849966774',name:'测试',launch_date:'2026-11-27',custom:{负责人:'运营'}}),archived:1};Object.assign(p,productMetrics(p,[{date:'2026-11-27',qty:0},{date:'2026-11-29',qty:-1}],{},'2026-11-30'));
 const {matrix}=transferExportMatrix([p]);const parsed=parseTransferMatrix(matrix);
 assert.equal(parsed.records[0].product.product_id,p.product_id);assert.deepEqual(parsed.records[0].sales.map(s=>s.qty),[0,-1]);assert.equal(parsed.records[0].product.custom.负责人,'运营');assert.equal(parsed.records[0].archived,true);
});

test('历史D列的下架标记保留为备注，不转换成0，也不丢失原有备注',async()=>{
 const {parseTransferMatrix}=await import('../src/core.mjs');const p=parseTransferMatrix([['产品','Product ID','上架日期','备注','D1','D12'],['已下架产品','123','2024-12-31','原备注',0,'已下架']]);
 assert.equal(p.cellCount,1);assert.equal(p.markerCount,1);assert.equal(p.records[0].sales[0].qty,0);assert.equal(p.records[0].product.note,'原备注\n原表D12（2025-01-11）：已下架');
});

test('同ID不同上架日期分批保留，重上日期为D1且首次上架信息保留备注',async()=>{
 const {parseTransferMatrix}=await import('../src/core.mjs');const h=['产品','Product ID','上架日期','D1'];const p=parseTransferMatrix([h,['旧款','8260151640246','2025-07-15',21],['新款','8260151640246','2026-07-01',4],['重上','8085420081334','2024/9/30\n2024/10/19重上',1]]);assert.equal(p.productCount,3);assert.equal(p.uniqueProductCount,2);assert.equal(p.records[2].product.launch_date,'2024-10-19');assert.match(p.records[2].product.note,/2024\/9\/30/);
 assert.throws(()=>parseTransferMatrix([h,['旧','1','2026-01-01',2],['新','1','2026-01-01',3]]),/重复/);
 const hh=['产品','Product ID','上架日期','D1','D2'];assert.throws(()=>parseTransferMatrix([hh,['旧','1','2026-01-01',1,2],['新','1','2026-01-02',3,4]]),/销量冲突/);
});
