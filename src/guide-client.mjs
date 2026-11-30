function renderGuide(){
 $('#view').innerHTML=header('操作说明','每天主要做两件事：有新品就登记，导出昨日全站销量后上传。')+`<section class="panel"><div class="contentpad helptext">
<h3>1．新品上架时：登记产品</h3>
<p>进入<strong>「新品总表」→「新增产品」</strong>，填写产品名称、Product ID、上架日期等资料并保存。</p>
<ul><li><strong>上架当天就是D1</strong>，之后自动记录到D120。</li><li>Product ID要填完整，系统靠它匹配销量。</li><li>同一个ID重新上架，需要保留两段记录时，新增一个上架批次。</li></ul>
<h3>2．每天更新：导入昨日销量</h3>
<ol><li>在Shopify导出<strong>昨日全站产品销量CSV</strong>，使用现在这张固定表头的报表。</li><li>打开<strong>「导入每日销量」</strong>，选择CSV文件。</li><li>日常更新选择<strong>「完整全站日报」</strong>，并勾选确认。</li><li>点击<strong>「校验并预览」</strong>，核对日期与提示，再确认导入。</li><li>回到<strong>「新品总表」</strong>查看。</li></ol>
<div class="info warning"><strong>注意：</strong>全站日报不能只筛选新品或部分产品，也不能因导出行数限制而漏数据。</div>
<div style="overflow:auto;margin:18px 0"><table class="compacttable"><thead><tr><th>导入方式</th><th>什么时候用</th><th>文件没出现的新品</th></tr></thead><tbody><tr><td><strong>完整全站日报</strong></td><td>每天上传完整全站销量，日常用这个</td><td>当天按0计</td></tr><tr><td><strong>部分补数</strong></td><td>只补某几款产品或修正个别销量</td><td>保持原样，可能仍显示“？”</td></tr></tbody></table></div>
<p>同一天重复导入会<strong>覆盖更新，不会重复累加</strong>。漏了几天，可以分别补传对应日期的文件。</p>
<h3>3．怎么看总表</h3>
<div style="overflow:auto;margin:18px 0"><table class="compacttable"><thead><tr><th>显示内容</th><th>含义</th></tr></thead><tbody><tr><td><strong>0</strong></td><td>已确认当天净销量为0</td></tr><tr><td><strong>？</strong></td><td>尚未确认当天销量，不等于0</td></tr><tr><td><strong>空白</strong></td><td>未来日期</td></tr><tr><td><strong>负数</strong></td><td>原报表中的负净销量，系统保留</td></tr><tr><td><strong>缺×天</strong></td><td>计算周期内还有未知数据，需要补查</td></tr></tbody></table></div>
<p>每款产品的D列对应日期不同，<strong>鼠标悬停在销量格上可以查看实际日期</strong>。</p>
<p>原表的“前7天日均、前14天日均”等，从上架日开始计算，分母固定。例如上架3天共卖3件，前7天日均仍为<strong>3÷7＝0.43</strong>。</p>
<h3>4．怎么看新品分析</h3>
<p>进入<strong>「新品分析」</strong>，点击分类，查看连续销售、加速增长、稳定动销等新品名单及入选依据。</p>
<ul><li><strong>悬停产品名称：</strong>预览近期每日销量。</li><li><strong>点击名称或「定位销量」：</strong>跳到原表对应产品及近期D列。</li><li>可以按分析日期、上架阶段、名称或Product ID筛选。</li></ul>
<p>这里的“最近7天日均”是近期表现，与原表“上架后前7天日均”含义不同。</p>
<h3>5．导出与备份</h3>
<p>进入<strong>「总表导入与导出」</strong>，可导出<strong>XLSX或CSV</strong>，也可导入腾讯文档导出的历史总表。</p>
<p>建议定期到<strong>「设置与备份」</strong>下载完整JSON备份，保留一份数据副本。</p>
<h3>遇到问题先看这里</h3>
<ul><li><strong>导入后仍有“？”：</strong>先核对实际日期，再检查是否误选了「部分补数」。</li><li><strong>某款销量没匹配上：</strong>检查Product ID、上架日期，以及销量日期是否处于D1～D120。</li><li><strong>当天数据还没有：</strong>每天导入的是昨日销量，今天的数据需等对应日报。</li><li><strong>上传报错：</strong>使用Shopify原始CSV，保持固定表头和完整Product ID。</li></ul>
</div></section>`;
}
const renderBeforeGuide=render;
render=function(){if(page==='guide'){hideSignalTooltip();if(!data)return;document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));renderGuide();return;}renderBeforeGuide();};
