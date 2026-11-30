import {addDays,dayOffset,isoDate} from './core.mjs';

// Batch NP-20261130-02: one exclusive state per tracking batch and analysis date.
export const SIGNAL_VERSION='NP-20261130-02';
export const SIGNAL_RULES={weekBase:7,weekRatio:0.3,weekGain:3,shortRatio:0.5,shortGain:2,confirmDays:3,spikeRatio:0.6,peerMinimum:5};
const state=(key,name,board,action,rule)=>({key,name,board,action,rule});
export const SIGNAL_DEFINITIONS=[
 state('growth','增长延续 · 近期提速','先核实再测试','主要与短期方向一致；核对库存、利润和曝光后，可安排小规模增量测试。','周趋势向上，近3天也向上，且状态连续3个分析日一致。'),
 state('growth_stable','增长趋稳','维持支持','维持现有支持，关注增长能否延续，再结合库存与利润决定是否增加资源。','周趋势向上，近3天变化未达到明确上升或下降门槛。'),
 state('pullback','增长中回调','观察回调幅度','周表现仍在增长；先核对短期变化，观察回调是否扩散到周表现，不因几天下降直接撤资源。','周趋势向上，近3天转弱。'),
 state('breakout','向上突破待验证','小步验证','周表现尚未明确增长，近期出现向上变化；先验证连续性，不单凭短期涨幅明显加码。','周趋势未达到方向门槛，近3天向上。'),
 state('stable','平稳或小幅波动','按规模维持','近期变化未达明确方向门槛；结合日均规模、曝光与利润决定维持还是继续测试。','周趋势与近3天均未达到方向门槛，不等于已形成高销量或盈利。'),
 state('weakening','转弱待验证','核对近期变化','周表现尚未明确下降，近几天转弱；核查近期动作并观察后续，不直接认定产品衰退。','周趋势未达到方向门槛，近3天向下。'),
 state('rebound','下降后反弹','恢复观察','整体周表现仍弱，近期有反弹；先验证反弹持续性及是否回到此前水平，暂不单凭翻倍明显加码。','周趋势向下，近3天向上；反弹不等于已经恢复。'),
 state('bottoming','下降后低位整理','观察是否企稳','整体周表现偏弱，短期未继续明显变化；先核查曝光、库存与近期动作，不能仅凭几天平稳宣布恢复。','周趋势向下，近3天变化未达到方向门槛。'),
 state('declining','下降延续','优先复查','周表现与近几天均向下；优先核对库存、曝光、活动与负销量记录，再决定调整。','周趋势向下，近3天也向下。'),
 state('startup','低基数启动','先验证规模','已从低基数起量，先观察连续性和绝对销量；不使用无限增长率，也不直接判为成熟潜力款。','前周低于7件，最近7天≥7件且增加≥3件；或前周≤1件、最近3天≥3件且至少2天正销量。'),
 state('low','持续低动销','检查测试条件','上架时间已较长且近期销量低；先核查是否获得曝光、是否可售，再决定重新测试。','上架≥30天、近14天净销量≤2件，且没有近期启动证据。'),
 state('volatile','单日驱动 · 待核验','验证连续性','近期销量主要集中在一天，方向容易受偶发订单影响；先核验集中销量及后续连续性。','近7天净销量≥5件，最高日超过近7天正销量总和60%；作为唯一主状态，不另发增长指令。'),
 state('adjustment','负销量影响 · 待核对','核对负数记录','净销量方向与仅看正销量时不同，先核对售后或订单调整；当前数据不能判断负数的具体原因。','近14天有负销量，且周净销量方向与周正销量方向不同。'),
 state('transition','状态转变待确认','暂不大幅调资源','新方向尚未连续出现3个分析日，先保持审慎观察；结合当前候选状态和业务信息处理。','候选主状态未连续3个完整分析日一致；展示当前判断与已持续天数。'),
 state('early','早期观察','继续积累数据','上架未满14天，先观察净销量、正销量天数和连续性，不硬判定周趋势。','上架未满14天且已过去的近14天内数据完整。'),
 state('insufficient','数据不足','优先补齐数据','先补齐必要窗口的数据，再判断趋势；缺数不能当零，也不输出增长或衰退结论。','近14天内已过去的必要销量存在未知值，或无法构成判断窗口。')
];
export const SIGNAL_STAGES = [
 {key:'observe',name:'D1～D7 · 观察期'}, {key:'validate',name:'D8～D14 · 验证期'},
 {key:'screen',name:'D15～D30 · 筛选期'}, {key:'scale',name:'D31～D120 · 放量与复查期'}
];
export function signalStage(age){return age<=7?'observe':age<=14?'validate':age<=30?'screen':'scale';}
export function signalDayValue(product,date,coverage={}){
 const day=dayOffset(product.launch_date,date)+1;
 if(day<1||day>120)return null;
 const values=product.day_values;
 if(values&&Object.prototype.hasOwnProperty.call(values,String(day))){const n=values[day];return Number.isSafeInteger(n)?n:null;}
 if(coverage[date]?.complete)return 0;
 const value=product.days?.[day-1]?.qty;
 return Number.isSafeInteger(value)?value:null;
}
export function signalWindow(product,end,n,coverage={}){
 const days=Array.from({length:n},(_,i)=>{const date=addDays(end,i-n+1);return {date,day:dayOffset(product.launch_date,date)+1,qty:signalDayValue(product,date,coverage)};});
 const outside=days.filter(d=>d.day<1||d.day>120).length;
 const missing=days.filter(d=>d.day>=1&&d.day<=120&&d.qty===null).length;
 const complete=outside===0&&missing===0;
 const known=days.filter(d=>d.qty!==null);
 return {days,complete,missing,outside,known:known.length,net:complete?known.reduce((s,d)=>s+d.qty,0):null,
  sellingDays:complete?known.filter(d=>d.qty>0).length:null,positive:complete?known.reduce((s,d)=>s+Math.max(0,d.qty),0):null,
  maxDay:complete?Math.max(0,...known.map(d=>d.qty)):null,negativeDays:known.filter(d=>d.qty<0).length};
}
export function latestSignalDate(products,today,coverage={}){
 const yesterday=addDays(isoDate(today),-1);let latest=null;
 for(const p of products){
  const entries=p.day_values?Object.entries(p.day_values).map(([n,q])=>({date:addDays(p.launch_date,Number(n)-1),qty:q})):p.days??[];
  for(const d of entries)if(Number.isSafeInteger(d.qty)&&d.date<=yesterday&&(!latest||d.date>latest))latest=d.date;
 }
 for(const [date,c] of Object.entries(coverage))if(c.complete&&date<=yesterday&&(!latest||date>latest))latest=date;
 return latest;
}
const rate=(n,p)=>p>0?(n-p)/p:null;
const directionName={up:'向上',flat:'未达明确方向门槛',down:'向下',unknown:'无法判断'};
export function signalDirection(current,previous,{base=7,ratio=.3,gain=3}={}){
 if(!Number.isFinite(current)||!Number.isFinite(previous))return 'unknown';
 if(previous>=base&&current>=base&&current-previous>=gain&&current+1e-9>=previous*(1+ratio))return 'up';
 if(previous>=base&&previous-current>=gain&&current<=previous*(1-ratio)+1e-9)return 'down';
 return 'flat';
}
const shortDirection=(n,p)=>{
 if(n-p>=SIGNAL_RULES.shortGain&&(p<=0?n>=3:n+1e-9>=p*1.5))return 'up';
 if(p>=3&&p-n>=SIGNAL_RULES.shortGain&&n<=p*.5+1e-9)return 'down';
 return 'flat';
};
function metricsAt(p,end,coverage){
 const age=dayOffset(p.launch_date,end)+1;
 const w7=signalWindow(p,end,7,coverage),prev7=signalWindow(p,addDays(end,-7),7,coverage),w14=signalWindow(p,end,14,coverage);
 const prev14=signalWindow(p,addDays(end,-14),14,coverage),last3=signalWindow(p,end,3,coverage),prev3=signalWindow(p,addDays(end,-3),3,coverage);
 const sameWeek3=signalWindow(p,addDays(end,-7),3,coverage),own14=signalWindow(p,end,Math.min(Math.max(age,1),14),coverage);
 let streak=0,streakNet=0;for(let i=age-1;i>=0;i--){const q=signalDayValue(p,addDays(p.launch_date,i),coverage);if(q===null||q<=0)break;streak++;streakNet+=q;}
 const week=w14.complete?signalDirection(w7.net,prev7.net):'unknown';
 const momentum=last3.complete&&prev3.complete?shortDirection(last3.net,prev3.net):'unknown';
 const background=prev14.complete&&w14.complete?signalDirection(w14.net,prev14.net,{base:14,ratio:.3,gain:6}):'unknown';
 const concentration=w7.complete&&w7.positive>0?w7.maxDay/w7.positive:null;
 const positiveWeek=w14.complete?signalDirection(w7.positive,prev7.positive):'unknown';
 return {age,w7,prev7,w14,prev14,last3,prev3,sameWeek3,own14,streak,streakNet,week,momentum,background,positiveWeek,concentration,
  gain7:w14.complete?w7.net-prev7.net:null,rate7:w14.complete?rate(w7.net,prev7.net):null,
  gain3:last3.complete&&prev3.complete?last3.net-prev3.net:null,rate3:last3.complete&&prev3.complete?rate(last3.net,prev3.net):null};
}
export function rawSignalState(s){
 if(!s.own14.complete)return 'insufficient';
 if(s.age<14)return 'early';
 if(!s.w14.complete)return 'insufficient';
 if(s.w14.negativeDays&&s.week!==s.positiveWeek)return 'adjustment';
 if(s.w7.net>=5&&s.concentration>SIGNAL_RULES.spikeRatio)return 'volatile';
 const startup=(s.prev7.net<7&&s.w7.net>=7&&s.gain7>=3&&s.w7.sellingDays>=3)||
  (s.prev7.net<=1&&s.prev7.sellingDays<=1&&s.last3.net>=3&&s.last3.sellingDays>=2);
 if(startup)return 'startup';
 if(s.age>=30&&s.w14.net<=2)return 'low';
 const matrix={up:{up:'growth',flat:'growth_stable',down:'pullback'},flat:{up:'breakout',flat:'stable',down:'weakening'},down:{up:'rebound',flat:'bottoming',down:'declining'}};
 return matrix[s.week]?.[s.momentum]??'insufficient';
}
const defFor=key=>SIGNAL_DEFINITIONS.find(d=>d.key===key);
function classify(p,end,coverage){
 const s=metricsAt(p,end,coverage),candidate=rawSignalState(s);
 let consecutive=1;const recent=[candidate];
 if(!['early','insufficient','volatile','adjustment'].includes(candidate)){
  for(let n=1;n<SIGNAL_RULES.confirmDays;n++){
   const earlier=metricsAt(p,addDays(end,-n),coverage);const key=rawSignalState(earlier);recent.push(key);
   if(key!==candidate)break;consecutive++;
  }
 }
 // Unknown/early states and data caveats take effect immediately; directional promotion requires persistence.
 const immediate=['early','insufficient','volatile','adjustment'].includes(candidate);
 const state=immediate||consecutive>=SIGNAL_RULES.confirmDays?candidate:'transition';
 const caveats=[];let confidence='中';
 if(s.background==='unknown')caveats.push('不足28天完整历史，暂无14天对前14天的背景判断。');
 else if(s.week!=='flat'&&s.background!=='flat'&&s.week!==s.background)caveats.push('周趋势与28天背景方向不同，可能处于转折，尚不能确认长期方向。');
 if(s.w14.negativeDays)caveats.push(`近14天内有${s.w14.negativeDays}天负销量；保留净销量，负数原因需人工核对。`);
 if(s.concentration>.6)caveats.push('近7天销量集中在单日，先验证连续性。');
 // Symmetric peak removal is a sensitivity check, not a replacement for net sales.
 if(s.w14.complete&&s.week!=='flat'){
  const withoutPeak=signalDirection(s.w7.net-s.w7.maxDay,s.prev7.net-s.prev7.maxDay,{base:6,ratio:.3,gain:3});
  if(withoutPeak!==s.week)caveats.push('两周各去掉最高单日后，周方向不再相同，结论对单日峰值敏感。');
 }
 if(s.sameWeek3.complete&&s.last3.complete){const weekday=shortDirection(s.last3.net,s.sameWeek3.net);if(s.momentum!=='flat'&&weekday!==s.momentum)caveats.push('近3天变化未获上周相同星期3天支持，可能存在星期差异。');}
 if(s.w7.complete&&s.w7.net<7)caveats.push('最近7天净销量不足7件，规模较小，涨跌幅仅作辅助。');
 if(state==='insufficient'||state==='early'||state==='transition'||caveats.some(c=>/不同|敏感|集中|负销量|未获|规模较小/.test(c)))confidence='低';
 else if(s.prev14.complete&&s.background===s.week&&s.w14.sellingDays>=8&&s.concentration<=.4)confidence='较高';
 let reason;
 if(candidate==='insufficient')reason=`截至分析日，上架后近${Math.min(s.age,14)}天缺${s.own14.missing}天数据，不能判断必要窗口。`;
 else if(candidate==='early')reason=`上架D${s.age}，尚不足两个完整7天窗口；已知期间净销量${s.own14.net}件，连续${s.streak}天正销量。`;
 else{
  const pct=s.rate7===null?'前周净销量≤0，不计算百分比':`${s.rate7>=0?'+':''}${Math.round(s.rate7*100)}%`;
  reason=`周表现：前7天${s.prev7.net}件（日均${(s.prev7.net/7).toFixed(2)}），最近7天${s.w7.net}件（日均${(s.w7.net/7).toFixed(2)}），${pct}，主要方向${directionName[s.week]}。`;
  reason+=` 最近3天${s.last3.net}件，前一个3天${s.prev3.net}件，短期${directionName[s.momentum]}。`;
  if(s.week==='down'&&s.momentum==='up'&&s.prev7.net>0){const recovery=(s.last3.net/3)/(s.prev7.net/7);reason+=` 最近3天日均为前周日均的${Math.round(recovery*100)}%，仅作恢复幅度参照，不代表恢复已确认。`;}
  if(s.prev14.complete)reason+=` 背景：最近14天${s.w14.net}件，前14天${s.prev14.net}件，${directionName[s.background]}。`;
  if(s.sameWeek3.complete)reason+=` 上周相同星期3天${s.sameWeek3.net}件。`;
 }
 reason+=state==='transition'?` 当前候选判断「${defFor(candidate).name}」，已连续${consecutive}/3个分析日，尚待确认。`:
  ['early','insufficient','volatile','adjustment'].includes(state)?'':` 主状态已连续至少3个分析日一致。`;
 reason+=` 判断把握：${confidence}（规则判断，非统计概率）。`;
 let action=defFor(state).action;
 if(confidence==='低'&&!['insufficient','early','transition','volatile','adjustment'].includes(state))action+=' 当前证据把握较低，优先核验，暂不依据此结论大幅增加或撤减资源。';
 return {stats:s,state,candidate,consecutive,confidence,reason,action,caveats};
}
function addPeers(entries){
 for(const e of entries){
  const peers=entries.filter(x=>x.recordId!==e.recordId&&x.stage===e.stage&&x.stats.w14.complete);
  const prev=peers.reduce((n,x)=>n+x.stats.prev7.net,0),now=peers.reduce((n,x)=>n+x.stats.w7.net,0);
  if(peers.length<SIGNAL_RULES.peerMinimum||prev<peers.length*7||now<=0||!e.stats.w14.complete||e.stats.prev7.net<=0){e.peer=null;continue;}
  const peerRate=now/prev,relative=(e.stats.w7.net/e.stats.prev7.net)/peerRate-1;
  e.peer={count:peers.length,previous:prev,current:now,relative};
  const detail=` 同阶段参照：固定${peers.length}个其他完整新品批次合计${prev}→${now}件，本品相对变化${relative>=0?'+':''}${Math.round(relative*100)}%；仅为同阶段新品参照，不代表全站或品类。`;
  e.reasons[e.state]+=detail;
 }
}
export function makeSignalReport(products,coverage={},today,asOf){
 const yesterday=addDays(isoDate(today),-1),latest=latestSignalDate(products,today,coverage),end=isoDate(asOf??latest??yesterday);
 if(end>yesterday)throw Error('分析日最多选择店铺昨日，今日尚未结束。');
 const entries=[];let archived=0,notInPeriod=0;
 for(const p of products){
  if(p.archived){archived++;continue;}const age=dayOffset(p.launch_date,end)+1;if(age<1||age>120){notInPeriod++;continue;}
  const c=classify(p,end,coverage),recordId=p.record_id??p.product_id+'@'+p.launch_date;
  const flags=Object.fromEntries(SIGNAL_DEFINITIONS.map(d=>[d.key,d.key===c.state]));
  entries.push({recordId,product:p,age,stage:signalStage(age),...c,flags,reasons:{[c.state]:c.reason},missing:c.stats.own14.missing,preview:c.stats.own14.days});
 }
 addPeers(entries);
 const groups=Object.fromEntries(SIGNAL_DEFINITIONS.map(d=>[d.key,entries.filter(e=>e.state===d.key).sort((a,b)=>{
  if(d.key==='low')return b.age-a.age||(a.stats.w14.net??0)-(b.stats.w14.net??0)||a.recordId.localeCompare(b.recordId);
  if(['declining','weakening'].includes(d.key))return (a.stats.gain7??0)-(b.stats.gain7??0)||a.recordId.localeCompare(b.recordId);
  return (b.stats.w7.net??-Infinity)-(a.stats.w7.net??-Infinity)||b.age-a.age||a.recordId.localeCompare(b.recordId);
 })]));
 return {version:SIGNAL_VERSION,asOf:end,yesterday,latest,lagDays:latest?Math.max(0,dayOffset(latest,yesterday)):null,entries,groups,eligible:entries.length,
  full14:entries.filter(e=>e.stats.w14.complete).length,early:entries.filter(e=>e.age<14).length,missing:entries.filter(e=>e.missing>0).length,archived,notInPeriod};
}
export function signalLocatePlan(products,recordId,sortedRecords,pageSize=40,asOf){
 const product=products.find(p=>(p.record_id??p.product_id+'@'+p.launch_date)===recordId);if(!product)throw Error('这条跟踪记录已不存在，请刷新后重试。');
 const index=sortedRecords.findIndex(p=>(p.record_id??p.product_id+'@'+p.launch_date)===recordId);if(index<0)throw Error('找不到对应表格记录。');
 const lastDay=Math.max(1,Math.min(120,dayOffset(product.launch_date,asOf)+1));
 return {page:Math.floor(index/pageSize)+1,row:index%pageSize,firstDay:Math.max(1,lastDay-13),lastDay,recordId};
}
