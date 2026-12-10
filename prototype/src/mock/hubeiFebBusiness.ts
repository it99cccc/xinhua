// 湖北二月首爆 OA，按发文章节建立七份可编辑草稿。
import type { Condition, ConditionGroup, FieldRef, Measure, Output, RewardItem, Scheme, Standard } from '@/types/scheme';
import { blankScheme } from '@/utils/blank';
import { attachScheme, createMaster, type World } from '@/utils/engine';
import { emptyRules } from '@/utils/masterRules';
import { attendanceSplit, ensureScopes, setDeadlineFor, setObjectConditions, setPolicy } from '@/utils/fixedRules';
import { defaultBudgetSubject, dimensions } from './library';
import { USERS } from './users';

const title = '湖北分公司营销渠道2026年2月首爆业务企划案';
const filename = '附件1：' + title + '（OA）.docx';
const masterId = 'M-HB-2602-BIZ';
const author = USERS.find(u => u.id === 'u-hb-1')!;
const windowOf = (start:string,end:string) => ({mode:'fixed' as const,start:'2026-'+start,end:'2026-'+end});
const january = windowOf('01-01','01-31'), february = windowOf('02-01','02-28'), launch = windowOf('02-01','02-10');
const quarter = windowOf('01-01','03-31'), march = windowOf('03-01','03-31');
const cumulative = windowOf('01-04','02-28'), events = windowOf('01-15','02-10');
const F = (measureId:string):FieldRef => ({kind:'measure',measureId});
const D = (dimensionId:string):FieldRef => ({kind:'dimension',dimensionId});
const C = (id:string,field:FieldRef,op:Condition['op'],value?:unknown):Condition => ({id,field,op,value});
const G = (id:string,items:ConditionGroup['items'],logic:ConditionGroup['logic']='and'):ConditionGroup => ({id,items,logic});
const atLeast = (id:string,n:number) => C(id,F(id),'gte',n);
const money = (value:number) => ({kind:'single' as const,value});
const amount = (n:number):Output => ({type:'amount',value:money(n)});
const rate = (id:string,n:number):Output => ({type:'rate',base:F(id),value:money(n)});
const unitPrice = (id:string,n:number):Standard => ({mode:'fixed',output:{type:'unitPrice',qty:F(id),value:money(n)}});
const fyc = (id:string,p:typeof launch) => metric(id,'IDX-05','元',p);
const xin = (id:string,p:typeof launch,scopeId='self') => metric(id,'IDX-13','人',p,{scopeId,source:{indicatorId:'IDX-13',slices:{},params:{threshold:3000}}});
const term = (op:Condition['op']) => C('years',D('D04-05'),op,10);
const supervisors = dimensions.find(d => d.id==='D05-04')!.options!.filter(o=>/^A[23]/.test(o.value)).map(o=>o.value);
const supervisor = () => C('supervisor',D('D05-04'),'in',supervisors);
function metric(id:string,base:string,unitLabel:string,period:typeof launch,extra:Partial<Measure>={}):Measure {
  return {id,source:{indicatorId:base,slices:{}},unitLabel,period,aggregate:unitLabel==='元'?'sum':'countDistinct',filters:[],basis:'inherit',scopeId:'self',dataStatus:'mapped',...extra};
}
function reward(id:string,name:string,standard:Standard,extra:Partial<RewardItem>={}):RewardItem{
  return {id,name,standard,period:{mode:'scheme'},controls:[],eligibility:[],flags:{basicLawBenefit:false,promotionAssessment:false,achievementRate:false,costBase:false},...extra};
}
function pending(s:Scheme,id:string,text:string,kind:Scheme['pending'][number]['kind']='definition'){
  s.pending.push({id,path:'basic.note',kind,text});
}
const province = [{label:'十年期交保费',value:32000000,unit:'元'},{label:'价值保费',value:16000000,unit:'元'},{label:'鑫人力',value:1000,unit:'人'},{label:'三优组',value:120,unit:'组'}];
// 原表顺序，前两列为万元。
const branches = [
  ['01',704,352,200,24],['02',380,190,122,14],['03',344,172,103,12],['06',284,142,87,10],
  ['05',264,132,81,10],['07',248,124,84,10],['04',232,116,81,10],['08',200,100,72,9],
  ['09',128,64,43,5],['10',124,62,38,5],['13',108,54,32,4],['11',108,54,30,4],['12',76,38,28,3],
] as const;
function branchTarget(s:Scheme,column:number,measureId:string,label:string){
  const unit=province[column].unit;
  s.basic.targets.push({id:'target-'+measureId,measureId,label,unit,value:{kind:'byOrg',defaultValue:null,
    rows:branches.map(([id,...values])=>({orgId:'HB-'+id,value:values[column]*(unit==='元'?10000:1)}))}});
}
function goal(s:Scheme,objective:string,evidence:string){
  s.basic.qualitativeTarget={objective,evidence};
}
function product(s:Scheme){
  s.measures.push(metric('PREMIUM','IDX-01','元',launch,{filters:[term('gte'),C('product',D('D04-03'),'in',['盛世荣耀臻享版终身寿险(分红型)'])]}),fyc('JAN',january),fyc('FEB',launch));
  goal(s,'十年期荣耀臻享3200万元','发文列示的全省目标');
  s.rewards=[reward('hq','总部加佣 · 8%',{mode:'fixed',output:rate('PREMIUM',.08)},{eligibility:[G('premium',[atLeast('PREMIUM',10000)])]}),
    reward('branch','达鑫平移 · 分公司加奖2%',{mode:'fixed',output:rate('PREMIUM',.02)},{eligibility:[G('transfer',[atLeast('PREMIUM',10000),atLeast('JAN',3000),atLeast('FEB',3000)])]})];
  s.settlement.relations=[{a:'hq',b:'branch',relation:'both'}];
}
function eventMeasure(group:boolean){
  return metric('EVENT','IDX-27','场',events,{filters:[C('guests',D('NEW-06'),'gte',group?10:8)],dataStatus:'import',
    dedupe:group?'按活动编号去重，取主管本人和至少1名其他营销员到场的联合答谢活动，客户以活动后台扫码为准。':'按活动编号去重，取本人举办的个人答谢活动，客户以活动后台扫码为准。'});
}
function personalEvent(s:Scheme){
  s.measures.push(fyc('FYC',launch),eventMeasure(false));
  goal(s,'举办个人答谢活动300场','营销活动后台扫码记录');
  s.rewards=[reward('personal','个人答谢活动',{mode:'conditional',pick:'highest',rows:[
    {id:'wan',label:'万C',condition:G('w',[atLeast('FYC',10000)]),output:amount(800)},
    {id:'double',label:'双鑫',condition:G('d',[C('double',D('D05-25'),'in',['双鑫'])]),output:amount(500)}]},
    {eligibility:[G('event',[atLeast('EVENT',1)])]})];
  pending(s,'overlap','指标及口径待确认：原文未写万C与双鑫同时达成时如何取奖，草稿暂按同一人取高；双鑫取2月1日至10日核定标签。');
}
function groupEvent(s:Scheme){
  s.participants.scopes.push({id:'teamAll',relation:'directGroup',excludeSelf:false},{id:'members',relation:'directGroup',excludeSelf:true});
  s.participants.eligibility.items.push(supervisor());
  s.measures.push(eventMeasure(true),fyc('SELF',launch),xin('JAN_TEAM',january,'teamAll'),xin('FEB_TEAM',launch,'teamAll'),xin('MEMBERS',launch,'members'));
  goal(s,'举办小组联合答谢活动400场','核对活动后台客户与营销员签到名单及主管身份');
  const pairing=(n:number)=>G('pair'+n,[atLeast('SELF',3000),atLeast('MEMBERS',n)]);
  s.rewards=[reward('group','联合答谢活动 · 各档择高',{mode:'conditional',pick:'highest',rows:[
    {id:'repeat',label:'三优组平移',condition:G('repeat',[atLeast('JAN_TEAM',3),atLeast('FEB_TEAM',3)]),output:amount(800)},
    {id:'two',label:'主管及至少2名组员达鑫',condition:pairing(2),output:amount(600)},
    {id:'one',label:'主管及1名组员达鑫',condition:pairing(1),output:amount(400)}]},
    {eligibility:[G('participation',[atLeast('EVENT',1),C('no-personal',{kind:'reward',schemeId:'S-HB-2602-PERSON',rewardId:'personal'},'eq',0)])]})];
  pending(s,'event-roster','指标问题：活动后台须提供逐场客户、营销员及主管签到关联，使用核定活动场次。1+N暂按主管本人及N名其他组员各自达鑫，待业务复核。领取个人奖的组员可计数，主管本人领过个人奖则不重复领奖。');
}
const quota = (name:string):Standard => ({mode:'fixed',output:{type:'quota',name,qty:1,cashAlt:null}});
function summit(s:Scheme){
  s.participants.scopes.push({id:'teamAll',relation:'directGroup',excludeSelf:false});
  [january,february,march].forEach((p,i)=>s.measures.push(fyc('FYC'+i,p),xin('TEAM'+i,p,'teamAll')));
  const pairs=[[0,1],[1,2],[0,2]].map(([a,b])=>G('months'+a+b,[atLeast('TEAM'+a,3),atLeast('TEAM'+b,3)]));
  s.rewards=[reward('visit','双峰山生态访问 · 每人一个名额',quota('双峰山生态访问'),{eligibility:[G('either',[
    G('individual',[0,1,2].map(i=>atLeast('FYC'+i,3000))),G('manager',[supervisor(),G('two-of-three',pairs,'or')])],'or')]})];
  goal(s,'1至3月持续达鑫220人、至少两次三优组180个','逐月核定；主管和组员适用同一达鑫门槛');
  s.basic.note='限本人参与，无法参与视为放弃，不折现。';
}
function half(s:Scheme){
  s.measures.push(fyc('FYC',quarter));
  goal(s,'季度IDA半马达成60人','按季度累计FYC核对');
  s.rewards=[reward('visit','生态访问 · 每人一个名额',quota('生态访问（地点待定）'),{eligibility:[G('half',[atLeast('FYC',75000)])]})];
  s.basic.note='限本人参加，不得转让或折现。';
}
function regular(s:Scheme){
  s.measures.push(xin('XIN',february),metric('GROUP','IDX-23','个',february),metric('VALUE','IDX-04','元',february));
  branchTarget(s,2,'XIN','2月鑫人力');branchTarget(s,1,'VALUE','2月价值保费');
  // 组目标中的数量为三优组，普通营业组数本身不能替代。
  goal(s,'全省1000个鑫人力、120个三优组','按基本法核对，分机构三优组目标见附件第一节。');
  s.rewards=[reward('people','鑫人力 · 200元/人',unitPrice('XIN',200)),reward('groups','三优组 · 500元/组',unitPrice('GROUP',500),{
    groupInclusions:[{target:F('GROUP') as {kind:'measure';measureId:string},groupKey:'directGroupId',leaderPolicy:'include',logic:'and',rows:[
      {id:'qualified',level:'group',field:{kind:'measure',measureId:'XIN'},op:'≥',value:3}]}]})];
  s.settlement.relations=[{a:'people',b:'groups',relation:'both'}];
}
function longTerm(s:Scheme){
  s.measures.push(metric('BASE','IDX-01','元',cumulative,{filters:[term('eq')]}),metric('FEB','IDX-01','元',february,{filters:[term('eq')]}));
  branchTarget(s,0,'FEB','2月十年期保费');
  s.rewards=[reward('fee','十年期承保保费 × 1% × 2月达成系数',{mode:'fixed',output:rate('BASE',.01)},{
    rateSource:{mode:'multiply',tableId:'attainment'},
    controls:[{id:'attainment',type:'coefficient',rateTable:true,label:'2月十年期保费达成系数',keyRef:F('FEB'),targetId:'target-FEB',table:[
      {range:{min:null,max:80,bounds:'[)'},factor:0},{range:{min:80,max:100,bounds:'[)'},factor:1,useActualRate:true,ratePrecision:2},
      {range:{min:100,max:null,bounds:'[)'},factor:1.2}]}]})];
  s.basic.note='省级目标3200万元；各中支以本机构2月目标为分母，1月4日至31日保费仅计入奖励基数。';
  pending(s,'premium-scope','指标问题：目标写“十年期荣耀臻享”，公式写“十年期保费”。草稿按缴费年期等于10年、产品不限，两段采用相同口径。请确认是否限荣耀臻享、是否包含超过10年及系数两位小数的取舍方法。');
}
const definitions=[
  ['PRODUCT','产品专项奖',launch,500000,product],['PERSON','活动赋能奖-个人',launch,224000,personalEvent],
  ['GROUP','活动赋能奖-小组',launch,368000,groupEvent],['SUMMIT','季度荣誉奖-荣耀登顶',quarter,380000,summit],
  ['HALF','季度荣誉奖-半马知途',quarter,182000,half],['REGULAR','机构费用奖-常规',february,260000,regular],
  ['LONG','机构费用奖-十年期专项',cumulative,360000,longTerm],
] as const;
export function addHubeiFebBusiness(world:World,now:string){
  if(world.lc.masters.some(m=>m.id===masterId))return;
  const ctx={w:world,user:author,now};
  createMaster(ctx,{id:masterId,name:title,orgId:'HB',channel:'个险',periodStart:quarter.start,periodEnd:quarter.end,
    goal:'聚力十年，策马启航新盛世。分项按各自承保、活动或季度考核期间执行。',targets:structuredClone(province),
    attachments:[{name:filename,kind:'方案原文',by:author.name,at:now}]});
  const master=world.lc.masters.find(m=>m.id===masterId)!;
  const rules=emptyRules(master),carrier=rules.carrier;
  const attendance=attendanceSplit(carrier,60,40);attendance.id='attendance';
  carrier.measures.find(m=>m.source.indicatorId==='IDX-66')!.period=february;
  setObjectConditions(carrier,[C('active',D('D05-08'),'eq','在职'),C('low',D('NEW-03'),'isFalse')],[attendance]);
  carrier.settlement.taxConfirmed=true;
  carrier.settlement.clawbacks=[{id:'leave',trigger:'离职/解约',action:'未兑现部分不予兑现',note:'兑现时须未解约'}];
  carrier.settlement.interpretation='以OA正式文件为准，由湖北分公司营销拓展部负责解释和修订。';
  rules.version=1;rules.updatedAt=now;rules.updatedBy=author.name;master.rules=rules;
  for(const [key,name,p,budget,configure] of definitions){
    const s=blankScheme('S-HB-2602-'+key,author,'HB','个险');
    const org=configure===regular||configure===longTerm;
    const sub=org?'BD-02':configure===product?'BD-01':'BD-03';
    Object.assign(s.basic,{name,subCategory:sub,periodStart:p.start,periodEnd:p.end,budgetSubject:defaultBudgetSubject[sub],budgetAmount:budget});
    s.source={title:title+' · '+name,attachments:[{name:filename}]};s.updatedAt=now;
    if(org){s.participants.objectType='org';s.participants.orgLevel='中支';}
    configure(s);
    if(!org)s.settlement.crossSchemePolicy='allBoth';
    setPolicy(s,{basis:'承保日',visitOk:true,excludeCooling:true});
    if(p!==quarter){
      setDeadlineFor(s,'NEW-04',{kind:'deadline',end:'2026-03-05'});
      for(const dim of ['D04-21','D04-22'])setDeadlineFor(s,dim,{kind:'deadline',end:'2026-03-19'});
    }else{
      pending(s,'quarter-dates','指标口径：季度考核截至3月31日，发文统一品质截止3月19日，须确认3月业绩的回执、回访和出犹截止日期，及2月出勤要求在季度方案的适用方式。');
    }
    pending(s,'quality','指标问题：原文要求出犹、回单、电子投保确认录入与审核、回访成功，趸交主险按医疗险例外处理。使用核定业绩，核对字段及适用期间。','data');
    pending(s,'renewal','指标问题：先核对当月二三四次收费率（含自有），不足72%再核对连续两月累计；均不足时，个人保费或FYC除以1.2后判档。须取得按人员调整的核定业绩'+(org?'，并确认计入机构汇总的范围。':'，及四季度低继续率名单（含申诉成功）。'),'data');
    if(org)pending(s,'org-person','机构计入明细的人员品质与出勤口径请业务核对。');
    ensureScopes(s);world.schemes.push(s);attachScheme(ctx,s.id,masterId);
  }
}
