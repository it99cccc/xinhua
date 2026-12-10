// 湖北五月 OA。保存为可编辑的草稿数据，奖励沿用方案编辑器已有的规则模型。
import type { BaseStandard, Condition, ConditionGroup, FieldRef, Measure, RewardItem, Scheme, Standard } from '@/types/scheme';
import { blankScheme } from '@/utils/blank';
import { attachScheme, createMaster, type World } from '@/utils/engine';
import { emptyRules } from '@/utils/masterRules';
import { attendanceSplit, ensureScopes, setDeadlineFor, setObjectConditions, setPolicy } from '@/utils/fixedRules';
import { USERS } from './users';
import { defaultBudgetSubject } from './library';

const author = USERS.find(u => u.id === 'u-hb-1')!;
const title = '湖北分公司营销渠道2026年5月业务企划案';
const filename = '附件1：' + title + '（OA）.docx';
const royal = '盛世荣耀臻享版终身寿险(分红型)';
const newcomerHealth = '健康多倍庆典版重大疾病';
const may = '2026-05-';
const ids = ['S-mx4h61et0','S-mx4h625j3','S-mx4h63396','S-mx4h63sg9','S-mx4h64iuc','S-mx4h656hf'];
const names = ['机构费用政策-常规','机构费用政策-专项','五月首爆奖','荣耀平台奖','五年期单件大单奖','健康专项方案'];
const budgets = [235000,460000,1020000,941800,202000,300000];
const terms = [['01','31'],['01','31'],['01','05'],['06','20'],['06','20'],['06','31']];
const personAttendance = '按基本法，出勤率分子为自然日实际打卡天数（含晨夕会、活动），分母为法定工作日含调休。入司次日起、离司前一日止。5月19个应出勤日，60%至少12天，40%至少8天。一季度低继续率人员含申诉成功者。';
const institutionException = '机构费用豁免低继续率、参会率、72%及品质指标，趸交主险可计入FYC。';
const F = (measureId: string): FieldRef => ({kind:'measure',measureId});
const D = (dimensionId: string): FieldRef => ({kind:'dimension',dimensionId});
const cond = (id:string, field:FieldRef, op:Condition['op'], value?:Condition['value']):Condition => ({id,field,op,value});
const group = (id:string,items:ConditionGroup['items'],logic:ConditionGroup['logic']='and'):ConditionGroup => ({id,logic,items});
const num = (value:number) => ({kind:'single',value} as const);
const period = (start:string,end:string) => ({mode:'fixed',start,end} as const);
const full = period(may+'01',may+'31');
function metric(id:string,base:string,unitLabel:string,extra:Partial<Measure>={}):Measure {
  return {id,source:{indicatorId:base,slices:{}},unitLabel,aggregate:unitLabel==='元'?'sum':unitLabel==='%'?'ratio':'countDistinct',scopeId:'self',filters:[],basis:'inherit',dataStatus:'mapped',...extra};
}
const xin = () => metric('XIN','IDX-13','人',{source:{indicatorId:'IDX-13',slices:{},params:{threshold:3000}}});
function award(id:string,name:string,standard:Standard,extra:Partial<RewardItem>={}):RewardItem{
  return {id,name,standard,period:{mode:'scheme'},eligibility:[],controls:[],flags:{basicLawBenefit:false,promotionAssessment:false,achievementRate:false,costBase:false},...extra};
}
const per = (id:string,price:number):Standard => ({mode:'fixed',output:{type:'unitPrice',qty:F(id),value:num(price)}});
function target(s:Scheme,id:string,label:string,measureId:string,value:number,unit:string){
  s.basic.targets.push({id,label,measureId,value:num(value),unit});
}
function note(s:Scheme,id:string,path:string,text:string,kind:Scheme['pending'][number]['kind']='data'){
  s.pending.push({id,path,text,kind});
}
const term = (op:Condition['op'],v:number) => cond('term',D('D04-05'),op,v);
const product = (...v:string[]) => cond('product',D('D04-03'),'in',v);
const health = () => cond('health',D('D04-06'),'in',['健康险']);
const mainRider = (v:string) => cond('primary',D('D04-28'),'in',[v]);
function priceTiers(key:string,levels:number[][]):Standard {
  return {mode:'tier',keys:[F(key)],method:'highest',rows:levels.map(([min,pct],i)=>({id:'tier'+i,ranges:[{min,max:levels[i+1]?.[0]??null,bounds:'[)'}],output:{type:'rate',base:F(key),value:num(pct/100)}}))};
}
function regular(s:Scheme){
  s.participants.objectType='org';s.participants.orgLevel='中支';
  s.measures=[xin(),metric('GROUP','IDX-23','个')];
  target(s,'t-x','鑫人力','XIN',1000,'人');target(s,'t-g','三优组','GROUP',70,'组');
  s.rewards=[award('people','鑫人力 · 200元/人',per('XIN',200)),award('groups','三优组 · 500元/组',per('GROUP',500),{
    groupInclusions:[{target:{kind:'measure',measureId:'GROUP'},groupKey:'directGroupId',leaderPolicy:'include',logic:'and',rows:[{id:'qualified',level:'group',field:{kind:'measure',measureId:'XIN'},op:'≥',value:3}]}]
  })];s.settlement.relations=[{a:'people',b:'groups',relation:'both'}];
  s.basic.note=institutionException+' 自然月内按直辖组统计，含达标主管，同一人计一次。2026年3月至4月违约金由财务部划拨。';
}
function special(s:Scheme){
  s.basic.note=institutionException+' 逐营销员核定最高档，再归集至其所属中心支公司。仅使用鑫智能后台经鑫智能入口圈客且面访的客户。';
  s.participants.scopes.push({id:'branch',relation:'ownOrg',level:'中支'});
  const apr=period('2026-04-01','2026-04-30');
  s.measures=[metric('VISITS','IDX-31','人',{dataStatus:'import',dedupe:'鑫智能后台：按营销员对经鑫智能圈客且完成面访的客户编号去重，每位客户计一次。'}),
    metric('FYC','IDX-05','元'),metric('APR_FYC','IDX-05','元',{period:apr}),
    ...[['MAY_NEW',full],['APR_NEW',apr]].map(([id,win])=>metric(String(id),'IDX-08','件',{
      period:win as typeof apr,filters:[cond('new',D('D04-10'),'in',['新单'])],dataStatus:'import',dedupe:'按业务核定的有效新契约保单号去重。'})),xin()];
  const face=()=>cond('visit',F('VISITS'),'gte',20);
  const active=()=>cond('may-xin',F('FYC'),'gte',3000);
  s.rewards=[award('tiers','圈客面访 · 逐人择高归集中支',{mode:'conditional',pick:'highest',rows:[
    {id:'face',label:'圈客且面访达标',condition:group('a',[face()]),output:{type:'amount',value:num(200)}},
    {id:'xin',label:'圈客面访且5月达鑫',condition:group('b',[face(),active()]),output:{type:'amount',value:num(400)}},
    {id:'both',label:'圈客面访且4月、5月持续达鑫',condition:group('c',[face(),active(),cond('aprx',F('APR_FYC'),'gte',3000),cond('apr-count',F('APR_NEW'),'gte',2),cond('may-count',F('MAY_NEW'),'gte',2)]),output:{type:'amount',value:num(600)}}]},
    {organizationPayout:{enabled:true,scopeId:'branch',period:'scheme'}})];
  s.basic.qualitativeTarget={objective:'圈客且面访达标人力1500人、鑫人力1000人',evidence:'按鑫智能后台与承保业绩逐人核定后汇总至中支。'};
  note(s,'xin-data','measures.VISITS','指标问题：需鑫智能入口、圈客及面访成功标识、客户与营销员关联键，以及每月有效新契约件数。按核定明细导入。');
}
function personal(s:Scheme){
  s.settlement.taxConfirmed=true;s.settlement.clawbacks=[{id:'leave',trigger:'离职/解约',action:'未兑现部分不予兑现',note:'兑现时营销员须未解约。'}];
  s.measures.push(metric('RATE_M','IDX-35','%',{period:full}),metric('RATE_2M','IDX-35','%',{period:period(may+'01','2026-06-30')}));
  s.basic.note=personAttendance+' 5月1日至5日与5月6日起独立核算。趸交主险不计入，一年期医疗主险和医疗附加险依原文例外。';
  note(s,'renewal','measures.RATE_2M','指标问题：收费率须取二、三、四次总保费（含自有业务），5月与5—6月累计分别取值。两月累计按应收、实收汇总计算，待核对取数字段。');
  note(s,'quality','policy','指标问题：请核对一季度低继续率人员名单（含申诉成功）、新人标识与签约日期的对应，以及6月19日前出犹与电子投保确认书录入、审核完成字段。');
}
function amountBasis(s:Scheme,id:string,base:string,filters:Condition[],extra:Partial<Measure>={}){
  const basis=metric(id,base,'元',{filters,conversions:[],...extra});s.measures.push(basis);return basis;
}
const invalidNewHealth=()=>[cond('joined',D('D05-03'),'gte','2026-04-01'),health(),cond('other-health',D('D04-03'),'notIn',[newcomerHealth])];
function launch(s:Scheme){
  const fyc=amountBasis(s,'FYC','IDX-05',[term('gt',3)]);
  fyc.conversions!.unshift({condition:invalidNewHealth(),factor:0,label:'4月起签约新人其他健康险不计入'});
  s.measures.push(xin());target(s,'launch-goal','首爆奖达鑫人力','XIN',500,'人');
  const every=(unit:number):BaseStandard=>({mode:'tier',keys:[F('FYC')],method:'everyStep',step:{size:3000,startFrom:0},rows:[{id:'each',ranges:[{min:3000,max:null,bounds:'[)'}],output:{type:'amount',value:num(unit)}}]});
  const first=every(2000),total=every(1200);
  s.rewards=[award('first','5月1日 · 每满3000元奖2000元',first,{period:period(may+'01',may+'01')}),
    award('balance','5月2日至5日 · 含首日未满档余额',{mode:'formula',expression:'',baseStandard:total,tree:{kind:'binary',op:'subtract',left:{kind:'base'},right:{kind:'binary',op:'multiply',left:{kind:'field',ref:{kind:'reward',rewardId:'first'}},right:{kind:'number',value:60,unit:'比例'}}},note:'全期每满3000元按1200元计算，扣除首日已使用档数对应的1200元/档（首日奖金×60%）。'}, {period:period(may+'01',may+'05')})];
  s.settlement.relations=[{a:'first',b:'balance',relation:'both'}];
  s.basic.note+=' 首日余额转入第二段。原文示例：首日8000元，后段4000元，奖励4000+2400=6400元。';
}
// 对标准先判档再计奖。折算业绩等价于提升门槛；比例奖再折算计价基数，定额奖保留档额。
function renewalBranches(s:Scheme) {
  const rewards=s.rewards.flatMap(original=>{
    const common=structuredClone(original);
    common.name+=' · 正常';common.eligibility.push(group('normal-rate',[
      cond('may-pass',F('RATE_M'),'gte',72),cond('cum-pass',F('RATE_2M'),'gte',72)],'or'));
    const low=structuredClone(original);low.id+='-low';low.name+=' · 双未达标';
    low.eligibility.push(group('low-rate',[cond('may-low',F('RATE_M'),'lt',72),cond('cum-low',F('RATE_2M'),'lt',72)]));
    const standard=low.standard.mode==='formula'?low.standard.baseStandard:low.standard;
    if(standard?.mode==='tier'){
      if(standard.method==='everyStep'&&standard.step)standard.step.size*=1.2;
      standard.rows.forEach(row=>row.ranges.forEach(range=>{
        if(range.min!=null)range.min=Math.round(range.min*1.2);
        if(range.max!=null)range.max=Math.round(range.max*1.2);
      }));
    }
    if(original.id==='balance' && low.standard.mode==='formula'){
      const tree=low.standard.tree;
      if(tree?.kind==='binary'&&tree.right.kind==='binary'&&tree.right.left.kind==='field')
        tree.right.left.ref={kind:'reward',rewardId:'first-low'};
    }else if(original.id==='tiers'||original.id==='bundle'){
      if(original.id==='bundle') low.eligibility[0].items[0]=cond('premium',F('FYP'),'gte',6000);
      low.standard={mode:'formula',expression:'',baseStandard:standard,
        tree:{kind:'binary',op:'divide',left:{kind:'base'},right:{kind:'number',value:120,unit:'比例'}},
        note:'保费先除以1.2。按原保费比对等价门槛，命中原档比例后再除以1.2。'};
    }
    return [common,low];
  });
  s.settlement.relations.push(...s.rewards.map(r=>({a:r.id,b:r.id+'-low',relation:'exclusive' as const})));
  if(s.rewards.some(r=>r.id==='balance'))s.settlement.relations.push({a:'first-low',b:'balance-low',relation:'both'});
  s.rewards=rewards;
}
function productAwards(s:Scheme,index:number){
  const orgProducts=[royal,'臻佑世家终身寿（分红型）','盛世恒盈年金保险（分红型）'];
  const f= index===3?[term('gte',10),product(royal)]:index===4?[term('eq',5),product(...orgProducts)]:[term('gte',10),health(),mainRider('主险')];
  const basis=amountBasis(s,'FYP',index===4?'IDX-64':'IDX-01',f);
  const [goal,value]=index===3?['十年期保费',25000000] as const:index===4?['五年期保费',5000000] as const:['健康险保费',3000000] as const;
  s.measures.push(metric('TARGET','IDX-01','元',{period:full,filters:[index===5?health():term(index===3?'gte':'eq',index===3?10:5)]}));
  target(s,'goal',goal,'TARGET',value,'元');
  if(index!==5){
    s.rewards=[award('tiers',index===3?'个人累计FYP · 最高档比例':'逐张保单FYP · 最高档比例',priceTiers('FYP',index===3?[[20000,5],[40000,7],[60000,9]]:[[200000,3],[300000,5],[500000,7]]),{calculationGrain:index===3?'object':'policy'})];
    return;
  }
  basis.conversions!.unshift({condition:invalidNewHealth(),factor:0,label:'4月起签约新人限健康多倍庆典版'});
  s.measures.push(metric('RIDERS','IDX-08','件',{filters:[health(),mainRider('附险'),cond('annual',D('D04-29'),'in',['一年期'])],dataStatus:'import',dedupe:'同一主险保单下的一年期健康附险按附险明细编号计件。'}));
  s.rewards=[award('bundle','健康险1+N · 主险FYP的10%',{mode:'fixed',output:{type:'rate',base:F('FYP'),value:num(.1)}},{
    calculationGrain:'policy',eligibility:[group('combo',[cond('premium',F('FYP'),'gte',5000),cond('rider',F('RIDERS'),'gte',1)])]})];
  note(s,'health-data','measures.RIDERS','指标问题：须按同一主险保单关联计数一年期健康附险；待补附件4健康险分类及新上市产品系统分类，核对主附险关联键及附险明细编号。');
}

const masterTargets = [
  {label:'首爆十年期交',value:10000000,unit:'元'},{label:'首爆鑫人力',value:400,unit:'人'},
  {label:'全月十年期交',value:25000000,unit:'元'},{label:'全月价值保费',value:18000000,unit:'元'},
  {label:'全月健康险保费',value:3000000,unit:'元'},{label:'全月鑫人力',value:1000,unit:'人'},
];
// OA 第一节。编号取现有机构字典，保费列原单位为万元。
const branches = [
  ['01',220,80,549,404,67,200],['02',119,49,296,217,36,122],['03',107,42,268,197,33,104],
  ['06',88,35,221,155,25,87],['05',82,32,205,150,25,81],['07',78,33,195,137,23,83],
  ['04',72,32,180,130,21,81],['08',63,29,157,114,19,72],['09',40,17,101,70,11,43],
  ['10',39,15,97,66,11,38],['13',34,13,85,59,11,32],['11',34,12,85,59,11,30],['12',24,11,61,42,7,27],
] as const;
function branchTargets(s:Scheme){
  const first=period(may+'01',may+'05');
  const m=[
    metric('OPEN_TEN','IDX-01','元',{period:first,filters:[term('gte',10)]}),
    {...xin(),id:'OPEN_XIN',period:first},metric('MONTH_TEN','IDX-01','元',{period:full,filters:[term('gte',10)]}),
    metric('VALUE','IDX-04','元',{period:full}),metric('HEALTH','IDX-01','元',{period:full,filters:[health()]}),s.measures[0],
  ];
  s.measures.push(...m.slice(0,-1));
  masterTargets.forEach((t,i)=>s.basic.targets.push({id:'org-'+i,label:'主方案分机构目标 · '+t.label,measureId:m[i].id,unit:t.unit,
    value:{kind:'byOrg',defaultValue:null,rows:branches.map(([id,...values])=>({orgId:'HB-'+id,value:values[i]*(t.unit==='元'?10000:1)}))}}));
}
export function addHubeiMayBusiness(world:World,now:string){
  const ctx={w:world,user:author,now};
  // 本次经办界面产生的草稿才可补录；其他同名方案保留。
  const entered=world.lc.masters.find(m=>m.id==='M1327' && m.name===title && world.lc.runtimes.some(r=>r.masterId===m.id && ids.includes(r.schemeId)));
  const masterId=entered?.id??'M-HB-2605-BIZ';
  const master=entered??world.lc.masters.find(m=>m.id===masterId)??(() => {
    createMaster(ctx,{id:masterId,name:title,orgId:'HB',channel:'个险',periodStart:may+'01',periodEnd:may+'31',
      goal:'五一首爆、达鑫四百、平台赋能、引爆千万。各中支首爆及全月目标见机构费用政策-常规的目标明细。'});
    return world.lc.masters.find(m=>m.id===masterId)!;
  })();
  if(!master.targets.length)master.targets=structuredClone(masterTargets);
  if(!master.attachments.some(a=>a.name===filename))master.attachments.push({name:filename,kind:'方案原文',by:author.name,at:now});
  if(!master.rules){
    const rules=emptyRules(master),c=rules.carrier;
    const attendance=attendanceSplit(c,60,40);attendance.id='attendance';
    c.measures.find(m=>m.source.indicatorId==='IDX-66')!.period=full;
    setObjectConditions(c,[cond('active',D('D05-08'),'eq','在职'),cond('low-q1',D('NEW-03'),'isFalse')],[attendance]);
    c.policy={basis:'承保日'};
    setDeadlineFor(c,'NEW-04',{kind:'deadline',end:'2026-06-05'});
    for(const dim of ['D04-21','D04-22'])setDeadlineFor(c,dim,{kind:'deadline',end:'2026-06-19'});
    c.settlement.interpretation='方案以OA正式文件为准，由湖北分公司营销拓展部负责解释和修订。';
    c.settlement.taxConfirmed=true;
    c.settlement.clawbacks=[{id:'leave',trigger:'离职/解约',action:'未兑现部分不予兑现',note:'兑现时营销员须未解约。'}];
    rules.strength={'filter:active':'default','filter:low-q1':'default','threshold:attendance':'default',policy:'default',tax:'default','clawback:leave':'default'};
    rules.version=1;rules.updatedAt=now;rules.updatedBy=author.name;master.rules=rules;
  }
  ids.forEach((id,i)=>{
    const existing=world.schemes.find(s=>s.id===id);
    if(existing && (existing.status!=='draft'||existing.rewards.length||existing.measures.length||existing.basic.name!==names[i]))return;
    const s=blankScheme(id,author,'HB','个险'),sub=i<2?'BD-02':i===2?'BD-03':'BD-01';
    Object.assign(s.basic,{name:names[i],subCategory:sub,periodStart:may+terms[i][0],periodEnd:may+terms[i][1],budgetSubject:defaultBudgetSubject[sub],budgetAmount:budgets[i]});
    s.source={title:title+' · '+names[i],attachments:[{name:filename}]};s.updatedAt=now;
    if(i<2){
      setPolicy(s,{basis:'承保日'});
      s.masterRules={masterId,version:1,overrides:Object.fromEntries(['policy',...(i===1?['tax','clawback:leave','filter:active','filter:low-q1','threshold:attendance']:[])].map(key=>[key,{at:now,by:author.name,reason:institutionException+' 按中支列支。',from:({'policy':'个人业务品质与回执截止要求','tax':'合并佣金计税','clawback:leave':'兑现时未解约','filter:active':'在册营销员','filter:low-q1':'排除一季度低继续率人员','threshold:attendance':'新人60%、非新人40%'} as Record<string,string>)[key]}]))};
      if(i===0){regular(s);branchTargets(s);}else special(s);
    }else{
      personal(s);if(i===2)launch(s);else productAwards(s,i);renewalBranches(s);
      // 认定规则只展开至业务量；收费率观察到六月、出勤按五月全月另取。
      s.measures.filter(m=>['RATE_M','RATE_2M'].includes(m.id)||m.source.indicatorId==='IDX-66').forEach(m=>{m.ownTime=true;m.basis='own';});
      setPolicy(s,{basis:'承保日',visitOk:true,excludeCooling:true});
    }
    if(i!==2)s.settlement.crossSchemePolicy='allBoth';
    note(s,'payment','settlement','原文列预计费用，未列具体发放频次与支付通道，留待经办人确认。','source');
    ensureScopes(s);
    if(existing)Object.assign(existing,s);else world.schemes.push(s);
    attachScheme(ctx,s.id,masterId);
  });
}
