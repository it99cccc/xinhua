import { hebeiPolicy, setAnnualSharedBudget, setHebeiIdaRelations } from './hebeiPolicyReview';
import type { Condition, ConditionGroup, Measure, RewardItem, Scheme, Standard } from '@/types/scheme';
import { blankScheme } from '@/utils/blank';
import { createMaster, attachScheme, type World } from '@/utils/engine';
import { setObjectConditions, setPolicy, setProductScope, setProductConversions } from '@/utils/fixedRules';
import { emptyRules } from '@/utils/masterRules';
import { defaultBudgetSubject } from './library';
import { HEBEI_ORG, USERS } from './users';

const masterId = 'M-HEBEI-BANK-2026';
const title = '河北分公司银行渠道部2026年持续绩优建设方案';
const filename = '附件1：' + title + '.docx';
const start = '2026-01-01';
const end = '2026-12-31';
const recipients = [
  { code: 'HE600101', name: '刘建华', position: '渠道总监' },
  { code: 'HE600102', name: '王丽娟', position: '渠道部经理' },
  { code: 'HE600103', name: '赵志强', position: '渠道经理' },
];
const commonNote = '对象为河北银代渠道总监、渠道部经理及渠道经理，双邮不参与。以分公司信息技术部提供并与机构核对的个人有效期交保费为准。渠道在销期交产品，3年交及以上按100%计入；新上线产品以兑现方案为准。1月1日至3日承保或生效的保单均计入，同单只计一次。分公司承担费用，涉税按分公司财务规定。';
const amount = (value: number) => ({type:'amount' as const, value:{kind:'single' as const,value}});
function reward(id: string, name: string, standard: Standard): RewardItem {
  return {id,name,standard,period:{mode:'scheme'},eligibility:[],controls:[],
    flags:{basicLawBenefit:false,promotionAssessment:false,achievementRate:false,costBase:false}};
}
function premium(id: string, from: string, to: string): Measure {
  return {id,source:{indicatorId:'IDX-01',slices:{}},filters:[],scopeId:'self',aggregate:'sum',
    period:{mode:'fixed',start:from,end:to},unitLabel:'元',basis:'inherit',dataStatus:'import'};
}
const minimum = (id: string, value: number): Condition => ({id:'min-'+id,field:{kind:'measure',measureId:id},op:'gte',value});
function configurePerformance(s: Scheme, label: string, threshold: number, annualThreshold: number, quarterAward: number, yearAward: number) {
  const months = Array.from({length:12}, (_, i) => {
    const ym = '2026-' + String(i+1).padStart(2,'0');
    return premium('month-'+(i+1), ym+'-01', ym+'-'+new Date(Date.UTC(2026,i+1,0)).getUTCDate());
  });
  s.measures.push(...months,premium('annual',start,end));
  const quarterRows = Array.from({length:4}, (_, i) => ({
    id:'q'+(i+1),label:'第'+(i+1)+'季度连续三个月均达标',
    condition:{id:'quarter-'+i,logic:'and' as const,items:months.slice(3*i,3*i+3).map(m=>minimum(m.id,threshold))},
    output:amount(quarterAward),
  }));
  const annual: ConditionGroup = {id:'year-rule',logic:'or',items:[
    {id:'all-months',logic:'and',items:months.map(m=>minimum(m.id,threshold))},
    minimum('annual',annualThreshold),
  ]};
  s.rewards = [
    reward('quarters','季度持续'+label+'成长基金（各季度累加）',{mode:'conditional',pick:'all',rows:quarterRows}),
    {...reward('year','年度累计'+label+'学习成长基金',{mode:'fixed',output:amount(yearAward)}),eligibility:[annual]},
  ];
  s.settlement.relations=[{a:'quarters',b:'year',relation:'highest'}];
}
export function addHebeiBankDrafts(world: World, now: string) {
  if (world.lc.masters.some(m=>m.id===masterId)) return;
  const user = USERS.find(u=>u.id==='u-hebei-handler')!;
  const ctx = {w:world,user,now};
  const subject=defaultBudgetSubject['BD-02'];
  if (!world.lc.pools.some(p=>p.orgId===HEBEI_ORG && p.channel==='银代' && p.year===2026 && p.subject===subject)) {
    world.lc.pools.push({id:'P-HEBEI-BANK-2026',orgId:HEBEI_ORG,channel:'银代',year:2026,subject});
  }
  createMaster(ctx,{id:masterId,name:title,orgId:HEBEI_ORG,channel:'银代',periodStart:start,periodEnd:end,
    goal:'建设绩优队伍，拉动季度、年度持续绩优人力。全省期交保费目标4亿元，方案总预算22.86万元，费用点0.05715%，由分公司承担。',
    targets:[{label:'期交保费',value:400000000,unit:'元'}],attachments:[{name:filename,kind:'方案原文',by:user.name,at:now}]});
  const master=world.lc.masters.find(m=>m.id===masterId)!;
  setAnnualSharedBudget(master);
  const rules=emptyRules(master);
  master.rules=rules;
  rules.version=1; rules.updatedAt=now; rules.updatedBy=user.name;
  const carrier=rules.carrier;
  setObjectConditions(carrier,[{id:'retention',field:{kind:'dimension',dimensionId:'NEW-03'},op:'isFalse'}],[]);
  setPolicy(carrier,hebeiPolicy());
  setProductScope(carrier,[{id:'mutual',field:{kind:'dimension',dimensionId:'D04-15'},op:'isTrue'},
    {id:'cooling',field:{kind:'dimension',dimensionId:'D04-12'},op:'isTrue'}]);
  carrier.settlement.clawbacks=[{id:'active-at-settlement',trigger:'离职/解约',action:'未兑现部分不予兑现',note:'个人奖励兑现时须在职。'}];
  carrier.settlement.evidenceNote='分公司信息技术部承保有效数据及机构核对清单；有异议时以分公司信息技术部数据为准。';
  carrier.settlement.interpretation='河北分公司银行业务部负责最终解释。';
  const excellent='S-HEBEI-BANK-EXCELLENT', star='S-HEBEI-BANK-STAR';
  rules.relations=[{id:'performance-tracks',a:excellent,b:star,relation:'exclusive',note:'持续绩优与持续明星不兼得；IDA可以兼得。'}];
  const parts=[[excellent,'持续绩优奖励'],[star,'持续明星奖励'],['S-HEBEI-BANK-IDA','IDA国际龙奖奖励']] as const;
  for (const [id,name] of parts) {
    const s=blankScheme(id,user,HEBEI_ORG,'银代');
    Object.assign(s.basic,{name,subCategory:'BD-02',budgetSubject:subject,periodStart:start,periodEnd:end,note:commonNote,
      qualitativeTarget:{objective:'建设持续绩优队伍，共同承接全省期交保费4亿元目标',evidence:'分公司信息技术部核定数据及机构核对结果'}});
    s.source={title,attachments:[{name:filename}]}; s.updatedAt=now;
    s.participants.population={mode:'list',listName:'河北银代渠道总监、渠道部经理、渠道经理资格名单（剔除双邮及不符合资格人员）',dataStatus:'import',exampleMembers:structuredClone(recipients)};
    s.participants.orgScope=[HEBEI_ORG];
    setHebeiIdaRelations(s);
    if(id===excellent) configurePerformance(s,'绩优',100000,5000000,1000,8000);
    else if(id===star) configurePerformance(s,'明星',200000,10000000,2000,20000);
    else s.rewards=[reward('ida','年度IDA核定等级奖励',{mode:'list',importName:'2026年IDA国际龙奖年度核定名单（每人一个最终等级）',
      outputByLevel:[{level:'铜龙',output:amount(6600)},{level:'银龙',output:amount(8800)},{level:'金龙及以上',output:amount(9900)}]})];
    if(id===excellent || id===star) {
      setProductConversions(s,[{id:'term3',condition:[{id:'years',field:{kind:'dimension',dimensionId:'D04-05'},op:'gte',value:3}],factor:1,label:'3年交及以上按100%计入'}]);
    }
    const pending=(key:string,kind:Scheme['pending'][number]['kind'],text:string)=>s.pending.push({id:key,path:'basic.note',kind,text});
    pending('population','data','指标问题：三类岗位以河北人员名册核定，示例人员仅供操作。核实岗位编码、双邮范围、低继续率人员及不符合出勤（参训）要求的新人名单，不自行设阈值。');
    if (id === excellent || id === star) pending('quarter-comparison','business','现按四个季度的实得奖励合计与年度奖励择高配置；原文未明确逐季已发款如何与年度对账，请业务部门核定比较期间及补发、扣回方式。');
    pending('quality','data','指标问题：结束后20个工作日仍未出犹的保单剔除。请按公司日历核定；自保件依总公司最新发文，违规拆单额外获利者不参与，其他品质问题按品质管理办法考核。');
    if(id!==parts[2][0]) pending('effective-premium','definition','指标问题：以核定期交业绩供数；核对首年期交映射、3年交以下处理、禁入及新上线产品清单、1月1日至3日承保或生效保单并集。');
    else pending('ida-standard','data','指标问题：铜龙、银龙、金龙及以上使用正式IDA入围标准和年度核定名单，原文没有给出入围数值。');
    pending('budget','business','三项奖励共用主方案22.86万元预算；成长基金或IDA奖励的兑现通道及税务处理须由分公司确认。');
    world.schemes.push(s); attachScheme(ctx,id,masterId);
  }
}
