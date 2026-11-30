// SheetJS 0.20.3 is vendored and served from the same origin; no file is uploaded to an external conversion service.
let spreadsheetLibrary;
export async function loadSpreadsheetLibrary(){
 if(globalThis.XLSX)return globalThis.XLSX;
 if(!spreadsheetLibrary)spreadsheetLibrary=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/vendor/xlsx.mini.min.js';s.onload=()=>resolve(globalThis.XLSX);s.onerror=()=>{spreadsheetLibrary=null;s.remove();reject(Error('Excel组件加载失败，请刷新后重试'));};document.head.appendChild(s);});
 return spreadsheetLibrary;
}
export async function readTransferFile(file){
 if(file.size>8*1024*1024)throw Error('文件超过8MB，请拆分工作表');
 if(/\.csv$/i.test(file.name)){
  const bytes=await file.arrayBuffer();let text=new TextDecoder('utf-8',{fatal:false}).decode(bytes);
  if(text.includes('\uFFFD')){try{text=new TextDecoder('gb18030').decode(bytes);}catch{throw Error('CSV编码无法识别，请导出UTF-8格式');}}
  return {names:['CSV'],matrices:[parseCSV(text)],date1904:false};
 }
 if(!/\.xlsx$/i.test(file.name))throw Error('支持.xlsx和.csv文件，请从腾讯文档导出这两种格式');
 const X=await loadSpreadsheetLibrary();const book=X.read(await file.arrayBuffer(),{type:'array',cellDates:false,cellNF:true,cellFormula:true,cellHTML:false,sheetRows:20001});
 const matrices=book.SheetNames.map(name=>{
  const sheet=book.Sheets[name];const full=sheet['!fullref']??sheet['!ref'];let range={s:{r:0,c:0},e:{r:0,c:0}};if(full){range=X.utils.decode_range(full);if(range.e.r>=20000||range.e.c>=400)throw Error('工作表范围过大（最多20000行、400列），请清理多余格式或拆分');range.s={r:0,c:0};}
  const matrix=Array.from({length:range.e.r+1},(_,r)=>Array.from({length:range.e.c+1},(_,c)=>sheet[X.utils.encode_cell({r,c})]?.v??null));
  for(let i=0;i<matrix.length;i++)for(let j=0;j<matrix[i].length;j++){
   const cell=sheet[X.utils.encode_cell({r:i,c:j})];if(!cell)continue;
   if(cell.t==='e'||(cell.f&&(cell.v===undefined||cell.v===null)))matrix[i][j]='公式未计算或错误';
  }
  // A vertically merged remark applies to every product it spans.
  try{const h=findTransferHeader(matrix);for(const merge of sheet['!merges']??[]){if(merge.s.c!==merge.e.c||merge.s.r<=h||transferHeader(matrix[h][merge.s.c])!=='备注')continue;const value=matrix[merge.s.r]?.[merge.s.c];for(let r=merge.s.r+1;r<=merge.e.r&&r<matrix.length;r++)if(matrix[r][merge.s.c]===null)matrix[r][merge.s.c]=value;}}catch{}
  // Resolve hyperlink targets for product links without replacing plain titles.
  try{const h=findTransferHeader(matrix);matrix[h].forEach((v,j)=>{if(!['产品链接','商品链接','url'].includes(transferHeader(v)))return;for(let i=h+1;i<matrix.length;i++){const cell=sheet[X.utils.encode_cell({r:i,c:j})];if(cell?.l?.Target&&/^https?:\/\//i.test(cell.l.Target))matrix[i][j]=cell.l.Target;}});}catch{}
  return matrix;
 });
 return {names:book.SheetNames,matrices,date1904:!!book.Workbook?.WBProps?.date1904};
}
export async function writeTransferXlsx(matrix,filename){
 const X=await loadSpreadsheetLibrary();const sheet=X.utils.aoa_to_sheet(matrix);sheet['!cols']=matrix[0].map((h,i)=>({wch:i===0?27:h==='Product ID'?22:h==='上架标题'?50:h==='产品链接'?45:h==='备注'?28:/^D\d+$/.test(h)?6:16}));
 sheet['!autofilter']={ref:X.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(0,matrix.length-1),c:matrix[0].length-1}})};
 const idColumn=matrix[0].indexOf('Product ID');const launchColumn=matrix[0].indexOf('上架日期');
 for(let r=1;r<matrix.length;r++){
  if(idColumn>=0){const cell=sheet[X.utils.encode_cell({r,c:idColumn})];if(cell){cell.t='s';cell.v=String(matrix[r][idColumn]);cell.z='@';}}
  // Export dates as Excel numeric dates; preserve IDs as text.
  if(launchColumn>=0&&/^\d{4}-\d{2}-\d{2}$/.test(String(matrix[r][launchColumn]))){const addr=X.utils.encode_cell({r,c:launchColumn});sheet[addr]={t:'n',v:Math.round((Date.parse(matrix[r][launchColumn])-Date.parse('1899-12-30'))/86400000),z:'yyyy-mm-dd'};}
  matrix[0].forEach((h,c)=>{const cell=sheet[X.utils.encode_cell({r,c})];if(cell&&/日均/.test(h))cell.z='0.00';});
 }
 const book=X.utils.book_new();X.utils.book_append_sheet(book,sheet,'新品总表');
 const bytes=X.write(book,{type:'array',bookType:'xlsx',compression:true});
 download(filename,bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
