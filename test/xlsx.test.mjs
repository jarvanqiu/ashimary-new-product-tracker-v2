import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const context={console,TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,Blob,setTimeout,clearTimeout,downloads:[]};vm.createContext(context);
vm.runInContext(readFileSync('vendor/xlsx.mini.min.js','utf8'),context);
vm.runInContext(readFileSync('src/core.mjs','utf8').replace(/^export /gm,'')+'\nfunction download(name,bytes,type){downloads.push({name,bytes,type});}\n'+readFileSync('src/spreadsheet-client.mjs','utf8').replace(/^export /gm,'')+'\nthis.testAPI={readTransferFile,writeTransferXlsx,parseTransferMatrix};',context);
const X=context.XLSX,api=context.testAPI;
function fileFrom(book,name='腾讯导出.xlsx'){const b=X.write(book,{type:'array',bookType:'xlsx',compression:true});return {name,size:b.byteLength,arrayBuffer:async()=>b};}
test('真实XLSX二进制读写：工作表选择、日期类型、ID文本与导出再导入',async()=>{
 const book=X.utils.book_new();X.utils.book_append_sheet(book,X.utils.aoa_to_sheet([['说明'],['这是说明页']]),'说明');
 const matrix=[['腾讯新品表'],['产品','Product ID','上架日期','产品链接','D1','D2','D3','前7天日均'],['产品A','15457849966774',46353,'商品链接',0,null,-1,999]];
 const sheet=X.utils.aoa_to_sheet(matrix);sheet.C3.z='yyyy-mm-dd';sheet.D3.l={Target:'https://www.ashimaryhair.com/products/example'};X.utils.book_append_sheet(book,sheet,'新品');
 const parsed=await api.readTransferFile(fileFrom(book));assert.deepEqual([...parsed.names],['说明','新品']);const p=api.parseTransferMatrix(parsed.matrices[1]);assert.equal(p.records[0].product.launch_date,'2026-11-27');assert.equal(p.records[0].product.url,'https://www.ashimaryhair.com/products/example');assert.deepEqual([...p.records[0].sales.map(x=>x.qty)],[0,-1]);
 const exportMatrix=[['产品','Product ID','上架日期','前7天日均','D1','D2','D3'],['产品A','99999999999999999999','2026-11-27',-1/7,0,'?',-1]];
 await api.writeTransferXlsx(exportMatrix,'新品总表.xlsx');const out=context.downloads.at(-1);assert.ok(out.bytes.byteLength>1000);const outputBook=X.read(out.bytes,{type:'array',cellNF:true});const ws=outputBook.Sheets['新品总表'];assert.equal(ws.B2.t,'s');assert.equal(ws.B2.v,'99999999999999999999');assert.equal(ws.C2.t,'n');assert.equal(ws.C2.z,'yyyy-mm-dd');assert.equal(ws.D2.z,'0.00');assert.equal(ws.E2.v,0);assert.equal(ws.F2.v,'?');
 const back=await api.readTransferFile({name:out.name,size:out.bytes.byteLength,arrayBuffer:async()=>out.bytes});assert.equal(api.parseTransferMatrix(back.matrices[0]).records[0].product.product_id,'99999999999999999999');
});
test('1904日期、多行标题、缺失公式缓存拒绝，不把空白D列转0',async()=>{
 const book=X.utils.book_new();book.Workbook={WBProps:{date1904:true}};const ws=X.utils.aoa_to_sheet([[],[],['产品','Product ID','上架日期','D1','D2'],['甲','1',0,1,null]]);ws.C4.z='yyyy-mm-dd';X.utils.book_append_sheet(book,ws,'表');
 let result=await api.readTransferFile(fileFrom(book));let p=api.parseTransferMatrix(result.matrices[0],{date1904:result.date1904});assert.equal(p.headerRow,2);assert.equal(p.records[0].product.launch_date,'1904-01-01');assert.equal(p.cellCount,1);
 ws.D4={t:'n',f:'1+1'};result=await api.readTransferFile(fileFrom(book));assert.throws(()=>api.parseTransferMatrix(result.matrices[0],{date1904:true}),/公式未计算/);
});

test('纵向合并备注复制到其覆盖的产品，D列空白仍然未知',async()=>{
 const b=X.utils.book_new();const s=X.utils.aoa_to_sheet([['产品','Product ID','上架日期','备注','D1'],['A','1',46353,'共同备注',0],['B','2',46353,null,null]]);s['!merges']=[{s:{r:1,c:3},e:{r:2,c:3}}];X.utils.book_append_sheet(b,s,'新品');const out=await api.readTransferFile(fileFrom(b));const p=api.parseTransferMatrix(out.matrices[0]);assert.equal(p.records[1].product.note,'共同备注');assert.equal(p.records[1].sales.length,0);
});
