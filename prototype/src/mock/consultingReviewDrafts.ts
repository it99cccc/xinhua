/** Consulted source documents, configured as editable historical drafts. */
import type { Condition, ConditionGroup, Control, FieldRef, Measure, Output, PeriodSpec, Range, RewardItem, Scheme } from '@/types/scheme';
import type { World } from '@/utils/engine';
import { attachScheme, createMaster } from '@/utils/engine';
import { blankScheme } from '@/utils/blank';
import { addMilestone, ensureScopes, liftPeriods, setPolicy } from '@/utils/fixedRules';
import { defaultBudgetSubject, flatOrgs, indicators } from './library';
import { USERS } from './users';

const reviewer = USERS.find(({ id }) => id === 'u-admin')!;
const fileNames = [
  '关于印发《四级机构银保建设试点机构费用支持方案》的通知 (1).docx',
  '关于印发《营销渠道2026年三季度系列推动方案》的通知.docx',
  '关于印发《营销渠道卓越人才政策、创业人才政策》及优化“XIN一代”荣誉体系政策的通知.docx',
  '关于呼市银代财富2025年12月业务方案明细.docx',
  '团险渠道2025年二季度职域每月分红险开单“TOP50”竞赛(1).docx',
  '收展渠道2025年末备战专项支持政策（2025.9.24报财务）.docx',
  '附件1：团险渠道2025年“职域双新强化”分红险冲刺支持政策.docx',
  '附件1：学平险方案.docx',
  '附件1：收展渠道2025年一季度业务支持政策.docx',
  '附件1：银保财富渠道“优增优引”费用支持机制.pdf',
  '附件3：关于呼和浩特中心支公司营销拓展部2026年6月业务方案 (1).docx',
  '附件3：呼和浩特中心支公司收展部2026年6月全月方案.docx',
  '附件：团体渠道2026年“三十而立 争先进位”学平险业务推动方案.pdf',
  '附件：银保渠道2025年”强部优组“队伍支持政策.pdf',
  '附件：银行业务2025年6月至8月业务支持政策.docx',
] as const;
const objectives = [
  '支持试点四级机构建设及银保业务平台增长',
  '落实三季度经营目标，推动业务和鑫人力增长',
  '引进、培养及留存营销人才，完善荣誉权益体系',
  '推进客户服务及生态权益宣传推广',
  '推动职域分红险开单，完成二季度分红险计划',
  '支持年末备战，推动客户积累及四级机构发展',
  '推动职域分红险全年业务目标达成',
  '推动学平险业务平台提升',
  '支持收展开局战，推动首年期交及考核价值达成',
  '支持银保财富优质增员及引进，改善队伍质量',
  '支持呼和浩特个险客户经营及保费目标达成',
  '支持呼和浩特收展客户经营及业务目标达成',
  '推动学平险业务规模增长',
  '支持银行业务部经理及渠道经理引进',
  '推动银行业务符合政策的单张大单',
] as const;
const hq = 'HQ';
const hh = 'NM-HH';
const commission = '佣金加款';
const allocation = '预算划拨';
const m = (measureId: string): FieldRef => ({ kind: 'measure', measureId });
const d = (dimensionId: string): FieldRef => ({ kind: 'dimension', dimensionId });
const value = (n: number | null) => ({ kind: 'single', value: n } as const);
const amount = (n: number | null): Output => ({ type: 'amount', value: value(n) });
const rate = (n: number, id: string): Output => ({ type: 'rate', value: value(n), base: m(id) });
const unit = (n: number, id: string, maxQuantity?: number): Output => ({ type: 'unitPrice', value: value(n), qty: m(id), maxQuantity });
const goods = (name: string, qty = 1): Output => ({ type: 'goods', name, qty });
const honor = (name: string): Output => ({ type: 'honor', name });
const fixed = (output: Output): RewardItem['standard'] => ({ mode: 'fixed', output });
const span = (start: string, end: string): PeriodSpec => ({ mode: 'fixed', start, end });

function cond(id: string, field: FieldRef, op: Condition['op'], v?: unknown): Condition {
  return { id, field, op, value: v, ...(op === 'between' ? { bounds: '[]' as const } : {}) };
}
function group(id: string, label: string, items: ConditionGroup['items'], logic: 'and' | 'or' = 'and'): ConditionGroup {
  return { id, label, items, logic };
}
function metric(id: string, number: number, extra: Partial<Measure> = {}): Measure {
  const indicatorId = 'IDX-' + String(number).padStart(2, '0');
  const base = indicators.find(({ id: baseId }) => baseId === indicatorId)!;
  const aggregate = base.aggregate.toUpperCase();
  return {
    id, source: { indicatorId, slices: {}, ...(number===13 ? { params:{threshold:3000} } : {}) }, unitLabel: base.unit,
    aggregate: aggregate.includes('DISTINCT') ? 'countDistinct' : aggregate.includes('COUNT') ? 'count'
      : aggregate.includes('RATIO') ? 'ratio' : aggregate.includes('AVG') ? 'avg' : 'sum',
    filters: [], scopeId: 'self', dataStatus: base.dataStatus, ...extra,
  };
}
function net(id: string) { return metric(id, 45, { dataStatus: 'import' }); }
function qualified(id: string, number: number, dedupe?: string) {
  return metric(id, number, { dataStatus: 'import', dedupe });
}
function award(id: string, name: string, standard: RewardItem['standard'], extra: Partial<RewardItem> = {}): RewardItem {
  return {
    id, name, standard, eligibility: [], controls: [], period: { mode: 'scheme' },
    flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false }, ...extra,
  };
}
function tiers(id: string, rows: [number | null, number | null, Output, Range['bounds']?, number?][]): RewardItem['standard'] {
  return { mode: 'tier', method: 'highest', keys: [m(id)], rows: rows.map(([min, max, output, bounds = '[)', recordLimit], i) => ({
    id: 'tier-' + (i + 1), ranges: [{ min, max, bounds }], output, recordLimit,
  })) };
}
function rank(id: string, rows: [number, number, Output][], tieBreak: string, listName?: string): RewardItem['standard'] {
  return { mode: 'rank', sortBy: m(id), order: 'desc', tieBreak,
    ...(listName ? { rankSource: 'verifiedList', verifiedRank: { listName, orderRule: tieBreak } } : {}),
    rows: rows.map(([from, to, output]) => ({ id: 'rank-' + from, from, to, output })) };
}
function coeff(id: string, label: string, key: string | undefined, bands: [number | null, number | null, number, boolean?][], phase?: 'objectTotal' | 'organizationPayout'): Control {
  return { id, type: 'coefficient', label, keyRef: key ? m(key) : undefined, phase,
    table: bands.map(([min, max, factor, useActualRate]) => ({ range: { min, max, bounds: '[)' }, factor, useActualRate })) };
}
function cap(s: Scheme, limit: number, overflow: 'prorate' | 'priority' | 'truncate' | 'warn', firstCome?: Scheme['settlement']['schemeCap']['firstCome']) {
  s.basic.budgetAmount = limit;
  s.settlement.schemeCap = { enabled: true, base: 'budget', overflow, firstCome };
}
function todo(s: Scheme, path: string, text: string, kind: Scheme['pending'][number]['kind'] = 'definition') {
  s.pending.push({ id: 'source-' + (s.pending.length + 1), path, text, kind });
}
function target(s: Scheme, id: string, label: string, goal: number, unitLabel: string) {
  s.basic.targets.push({ id: 'target-' + id, measureId: id, label, value: value(goal), unit: unitLabel });
}
type Scope = [string, Scheme['basic']['channel']];
type Dates = [string, string];
type SubCategory = `${Scheme['basic']['category']}-${string}`;
function build(file: number, key: string, name: string, scope: Scope, category: SubCategory, dates: Dates, org = false) {
  const s = blankScheme('S-LUO-' + key, reviewer, ...scope);
  const [periodStart, periodEnd] = dates;
  s.basic = { ...s.basic, name, category: category.slice(0, 2) as Scheme['basic']['category'], subCategory: category, periodStart, periodEnd,
    budgetSubject: defaultBudgetSubject[category] ?? null,
    qualitativeTarget: {objective:objectives[file-1],evidence:'按原发文及核定达成资料评价'},
  };
  s.source = { title: name, attachments: [{ name: fileNames[file - 1] }] };
  if (org) {
    s.participants.objectType = 'org';
    s.participants.orgLevel = '分公司';
  }
  return s;
}
const openEnd = (s: Scheme) => todo(s, 'basic.periodEnd', '原政策为持续实施，草稿止日为暂定，正式执行期限按后续发文或批复。', 'source');
const confirmedList = (s: Scheme, name: string) => { s.participants.population = { mode: 'list', listName: name, dataStatus: 'import' }; };
const divided = (s: Scheme, id: string, period: 'scheme' | 'calculationPeriod' = 'scheme') => {
  const r = s.rewards.find(({ id: key }) => key === id)!;
  if (!s.participants.scopes.some((scope) => scope.id === 'branch')) s.participants.scopes.push({ id: 'branch', relation: 'ownOrg', level: '分公司' });
  r.organizationPayout = { enabled: true, scopeId: 'branch', period };
};
const monthly = { periods: { mode: 'calendar', unit: 'month' } } as const;
const active = (id: string) => cond(id, d('D05-08'), 'eq', '在职');
const div = (id: string, lo: number, hi?: number) => metric(id, 64, { filters: [
  cond(id + '-kind', d('D04-06'), 'in', ['分红险']), cond(id + '-term', d('D04-05'), hi == null ? 'gte' : 'between', hi == null ? lo : [lo, hi]),
  cond(id + '-main', d('D04-28'), 'eq', '主险'),
] });
const groupScope: Scope = [hq, '团险'];
const bankScope: Scope = [hq, '银代'];
const personalScope: Scope = [hq, '个险'];
const serviceScope: Scope = [hq, '收展'];
const q3: Dates = ['2026-07-01', '2026-09-30'];
const june: Dates = ['2026-06-01', '2026-06-30'];
const schoolPoolReview = '各机构获奖不高于本机构净增保费的20%。奖金池可登记指标金额上限，各项封顶的先后及金额封顶后的余额按核定清单确认。';

export function refreshConsultingPoolReview(world: World) {
  const scheme = world.schemes.find(({ id, status }) => id === 'S-LUO-13-SCHOOL' && status === 'draft');
  const original = scheme?.pending.find(({ path, text, resolved }) => !resolved && path === 'rewards.pool.standard' &&
    text === '原文要求各机构获奖不高于其净增保费的20%，目前不能在奖金池按各机构浮动金额封顶并联动重分配；正式依核定分配底稿。');
  if (original) original.text = schoolPoolReview;
}

function coreCases(): Scheme[] {
  const bank = build(1, '01-PLATFORM', '总部银保四级机构建设·平台提升奖', bankScope, 'ZD-03', ['2026-01-01','2026-12-31'], true);
  bank.participants.scopes.push({ id: 'pilot', relation: 'subOrg', level: '支公司', memberListName: '总公司四级机构银保试点机构名单（原发文附表）' });
  bank.measures = [metric('FYP', 1, { scopeId: 'pilot' }), qualified('YOY', 46), qualified('CONT', 34)];
  bank.measures.slice(1).forEach((x) => { x.scopeId = 'pilot'; });
  bank.rewards = [award('platform', '逐试点机构判定后向分公司划拨', tiers('FYP', [
    [10_000_000,20_000_000,amount(100_000)], [20_000_000,null,amount(250_000)],
  ]), { calculationGrain: 'subOrg', calculationScopeId: 'pilot',
    eligibility: [group('growth','试点机构首年期交同比增长至少50%', [cond('growth-min',m('YOY'),'gte',50)])],
    controls: [coeff('persistency','13个月保费继续率回算','CONT',[[null,80,0],[80,90,.8],[90,null,1]])] })];
  cap(bank,7_100_000,'truncate',{orderBasis:'',tieBreak:'',remainder:null});
  bank.settlement.channels = [allocation];
  bank.settlement.method = 'semi';
  bank.settlement.clawbacks = [
    { id: 'poor-quality', trigger: '13个月保费继续率低于80%', action: '全额追回', note: '未划拨费用不予划拨' },
    { id: 'noncompliance', trigger: '违规/套利', action: '全额追回', note: '未划拨费用不予划拨' },
  ];
  todo(bank,'settlement.schemeCap','先到先得的时间、同序和尾笔规则待核。两奖合计1135万元，平台奖710万元，架构奖425万元。新开展机构按2027年13个月继续率回算。');

  const wealth = build(4, '04-EVENT', '呼和浩特银保财富2025年12月·生态权益客户活动', [hh,'银代'],'BD-02',['2025-12-01','2025-12-31']);
  wealth.measures = [qualified('ATTEND',26), metric('FYP',1), qualified('MEETING',30)];
  wealth.participants.eligibility = group('eligible','财富营业区总监（按核定名单识别）',[]);
  confirmedList(wealth,'财富业务部营业区总监名单');
  wealth.rewards = [award('activity','逐场生态权益活动补贴',tiers('ATTEND',[
    [5,10,amount(200),'[)',20],[10,20,amount(400),'[)',20],[20,30,amount(600),'[)',20],[30,null,amount(800),'[)',20],
  ]),{calculationGrain:'event',eligibility:[group('meeting','方案月参会率≥70%',[cond('meeting-min',m('MEETING'),'gte',70)])],
    settlementMonthEligibility: group('pay','兑现时在职',[active('pay-active')])})];
  target(wealth,'FYP','首年期交保费',200_000,'元');
  wealth.basic.budgetAmount = 40_000;
  wealth.settlement.channels = [commission];
  wealth.settlement.method = 'semi';
  wealth.settlement.evidence = ['签到表','现场照片','活动视频'];
  todo(wealth,'settlement','4万元为预计投入，原文未明确超预算策略。20场按各档上限配置，计入顺序和跨营业区的上限归属待核。','business');

  const top = build(5,'05-TOP50','总部团险2025年二季度·职域分红险开单TOP50',groupScope,'BD-01',['2025-04-01','2025-06-30']);
  top.measures = [
    qualified('DIVFYC',5), qualified('BRANCHACH',39),
  ];
  top.measures[1].scopeId = 'branch';
  top.measures[1].period = { mode: 'scheme' };
  top.rewards = [award('monthly','月度分红险FYC排名奖',rank('DIVFYC',[
    [1,1,amount(3000)],[2,10,amount(2000)],[11,30,amount(1500)],[31,50,amount(1000)],
  ],'按全国团险人员当月FYC降序，同值以保单签单时间排序。','全国月度职域分红险FYC核定排名'),{
    periodic:monthly, eligibility:[group('floor','当月分红险新单期交对应FYC不少于3000元',[cond('fyc-min',m('DIVFYC'),'gte',3000)])],
    controls:[coeff('branch-factor','分公司二季度职域分红险目标达成系数','BRANCHACH',[[null,80,0],[80,100,1,true],[100,null,1]],'organizationPayout')],
  })];
  divided(top,'monthly');
  top.basic.budgetAmount = 220_000;
  top.settlement.channels = [allocation];
  top.settlement.method = 'semi';
  todo(top,'measures.DIVFYC','按核心系统核定职域分红险FYC。3P8分红型年金以新单期交×50%计FYC，公示前退保排除；签单时间同值处理与数据明细待核。','data');
  todo(top,'settlement.schemeCap','22万元为发文预算，未明示超额处理，待核。');

  const sprint = build(7,'07-DIV','总部团险2025年·职域双新强化分红险冲刺',groupScope,'BD-01',['2025-09-22','2025-11-21'],true);
  sprint.measures = [qualified('POLICY',64),metric('YEARFYP',1,{period:span('2025-01-01','2025-11-21')})];
  sprint.rewards = [award('policy','逐张分红险保单支持',{
    mode:'tier',method:'highest',keys:[d('D04-05')],rows:[
      {id:'three',ranges:[{min:3,max:3,bounds:'[]'}],output:rate(.03,'POLICY')},
      {id:'five',ranges:[{min:5,max:null,bounds:'[)'}],output:rate(.05,'POLICY')},
    ],
  },{calculationGrain:'policy'})];
  target(sprint,'YEARFYP','全年职域分红险新单期交目标',29_400_000,'元');
  cap(sprint,150_000,'truncate',{orderBasis:'',tieBreak:'',remainder:'partial'});
  sprint.settlement.channels = [allocation];
  todo(sprint,'measures.POLICY','逐单导入政策期内承保、核定为职域分红险且公示前未退保的单件保费。三年交及五年交以上按表，未规定四年交的费率。','data');
  todo(sprint,'settlement.schemeCap','原文未明确按何字段排序、同时间记录如何处理。尾笔按剩余额度部分兑现已登记。');

  const school = build(8,'08-SCHOOL','总部团险2025年·争先进位学平险',groupScope,'BD-03',['2025-06-01','2025-09-30'],true);
  school.measures = [net('NET'),qualified('YOY',46)];
  const monthAwards = [[7,31,[20000,10000,8000,5000]],[8,31,[30000,15000,10000,8000]],[9,30,[40000,25000,15000,10000]]] as const;
  school.rewards = monthAwards.map(([month, end, values]) => award('m' + month, month + '月月度争先奖',
    rank('NET',[[1,1,amount(values[0])],[2,5,amount(values[1])],[6,10,amount(values[2])],[11,15,amount(values[3])]],
      '按当月学平险净增保费由高到低；并列由业务核定。'),{
      period:span('2025-0'+month+'-01','2025-0'+month+'-'+end),
      eligibility:[group('qualify','同比至少10%且净增至少10万元',[cond('yoy',m('YOY'),'gte',10),cond('net',m('NET'),'gte',100_000)])],
    }));
  school.rewards.push(award('growth','6至9月业务成长奖',
    rank('NET',[[1,1,amount(200000)],[2,3,amount(150000)],[4,6,amount(120000)],[7,9,amount(100000)],[10,12,amount(60000)],[13,15,amount(30000)]],
      '按6至9月学平险累计净增保费排序；并列由业务核定。'),
    {eligibility:[group('qualify','同比至少10%且净增高于50万元',[cond('yoy',m('YOY'),'gte',10),cond('net',m('NET'),'gt',500_000)])]}));
  cap(school,2_000_000,'warn');
  target(school,'YOY','竞赛期末学平险业务规模同比增长',10,'%');
  school.settlement.channels = [allocation];
  school.settlement.method = 'semi';
  todo(school,'measures.NET','有效学平险保单及2024年同期基期按业务核定。预算采用200万元，超额只提示核对，正式超额及兼得未明示。','data');

  const pool = build(13,'13-SCHOOL','总部团险2026年·三十而立争先进位学平险',groupScope,'BD-03',['2026-06-01','2026-09-30'],true);
  pool.measures = [metric('BASE',60,{dataStatus:'import',period:span('2025-06-01','2025-09-30')}),net('NET'),qualified('YOY',46),qualified('ALLYOY',46)];
  pool.participants.scopes.push({id:'head',relation:'ownOrg',level:'总公司'});
  pool.measures[3].scopeId = 'head';
  pool.rewards = [award('pool','三组入围后按净增保费分配',{mode:'pool',poolAmount:value(1_740_000),shareBy:m('NET'),maxSharePct:40},{
    eligibility:[group('qualify','按2025年同期学平险规模确定分组和入围门槛',[
      group('a','A组：同期规模至少1000万，同比增长至少15%',[cond('ba',m('BASE'),'gte',10_000_000),cond('ya',m('YOY'),'gte',15)]),
      group('b','B组：同期规模500万至不足1000万，同比增长至少20%',[cond('bb-lo',m('BASE'),'gte',5_000_000),cond('bb-hi',m('BASE'),'lt',10_000_000),cond('yb',m('YOY'),'gte',20)]),
      group('c','C组：同期规模低于500万，同比增长至少30%且净增不低于50万',[cond('bc',m('BASE'),'lt',5_000_000),cond('yc',m('YOY'),'gte',30),cond('nc',m('NET'),'gte',500_000)]),
    ],'or')],
    controls:[coeff('all-factor','全系统同比不足10%按90%发放','ALLYOY',[[null,10,.9],[10,null,1]])],
  })];
  cap(pool,1_740_000,'warn');
  target(pool,'ALLYOY','竞赛期末全系统学平险业务规模同比增长',20,'%');
  pool.settlement.channels = [allocation];
  pool.settlement.method = 'semi';
  todo(pool,'rewards.pool.standard',schoolPoolReview,'business');
  todo(pool,'measures.ALLYOY','全系统统一输入同比值，按发文基期机构表、有效学平险产品及保单认定核验。','data');

  const big = build(15,'15-BANK','总部银保·2025年6月至8月单张大单加点',bankScope,'BD-01',['2025-06-01','2025-08-31'],true);
  big.measures = [qualified('POLICY',64)];
  big.rewards = [award('big','逐张符合产品范围的保单分档',tiers('POLICY',[
    [500_000,1_000_000,rate(.008,'POLICY')],[1_000_000,null,rate(.016,'POLICY')],
  ]),{calculationGrain:'policy'})];
  setPolicy(big,{basis:'承保日'});
  cap(big,10_000_000,'truncate',{orderBasis:'保单实际承保时间',tieBreak:'',remainder:'stop'});
  todo(big,'measures.POLICY','按产品与缴费年期核验首年费用计提率≥16%，仅银行业务、不含财富及直销，且未撤保。未取得匹配数据前按审核后的有效保单明细取数。','data');
  todo(big,'settlement','发文没有明确同刻承保排序、尾笔不足额的具体分配和兑现手续。草稿将额满即止设为完整记录顺序停兑，同序及尾笔边界待业务复核。');
  return [bank, wealth, top, sprint, school, pool, big];
}

function branchJuneCases(file: 11 | 12): Scheme[] {
  const isSales = file === 11;
  const scope: Scope = [hh, isSales ? '个险' : '收展'];
  const label = '呼和浩特' + scope[1] + '2026年6月·';
  const key = String(file) + '-';
  const entry = (id: string, name: string, type: SubCategory = 'BD-01') => {
    const s = build(file,key+id,label+name,scope,type,june);
    s.participants.eligibility = group('active','方案月在职',[active('active-now')]);
    setPolicy(s,{basis:'预收日',dates:[cond('month',d('D04-08'),'between',june)],visitOk:true,excludeCooling:true,excludeSelf:true,excludeMutual:true,excludeSplit:true});
    s.settlement.channels = [commission];
    s.settlement.method = 'semi';
    todo(s,'basic.budgetAmount',isSales?'原签报118.8155万元为整份方案总投入，单项预算待拆分。':'原签报22.99万元为整份方案预计投入，单项预算待拆分。','source');
    if (isSales) s.settlement.taxConfirmed = true;
    todo(s,'participants.eligibility',isSales
      ? '方案月参会≥60%及上一考核季继续率低于75%的排除需按历史人员名单核验。'
      : '方案月和兑现月参训≥60%、低继续率人员剔除及达成月自有业务继续率≥88%按核定数据核验。参会与参训口径分别保留。','data');
    todo(s,'settlement','原发文的回访、拆单、互保以及退保等追扣以原保单及核定结果复核。','data');
    return s;
  };
  const svc = entry('SERVICE','客户服务支持','BD-02');
  svc.measures = [metric('FYC',5),metric('PREV',5,{period:span('2026-05-01','2026-05-31')}),qualified('ALL',26),qualified('VIP',26),metric('TARGET-FYP',1),qualified('TARGET-CLIENTS',57)];
  target(svc,'TARGET-FYP','整份发文期交保费目标',isSales?15_300_000:4_306_300,'元');
  target(svc,'TARGET-CLIENTS','整份发文客户积累或服务目标',isSales?7900:760,'人次');
  const limits = isSales ? [7000,600,300] : [650,60,50];
  svc.rewards = ([['general','中支服务活动',20,'ALL',isSales?50:30],['high','高端客户活动·上月达鑫',200,'VIP',5],
    ['basic','高端客户活动',100,'VIP',4]] as const).map(([id,name,price,qty,maximum],i) =>
    award(id,name,fixed(unit(price,qty,maximum)),{
      eligibility:[group('qualify','方案月FYC≥50元及有效活动客户',[cond('current',m('FYC'),'gte',50),
        ...(i===1?[cond('prev',m('PREV'),'gte',3000)]:[])])],
    }));
  svc.settlement.method='semi';
  svc.settlement.evidence=['签到表','现场照片','活动视频'];
  todo(svc,'rewards','三类支持总名额分别为'+limits.join('、')+'人次，个人上限已录入。单位总客户名额跨营销员的核销顺序、两档高端活动是否分开配给，须用核定客户清单验证。','business');

  const long = entry('LONG','长年期分红险奖励');
  long.measures=[div('POLICY',10)];
  long.rewards=[award('long','逐张10年及以上分红险主险保单',tiers('POLICY',[
    [0,20000,rate(.05,'POLICY'),'()'],[20000,50000,rate(.07,'POLICY')],[50000,null,rate(.09,'POLICY')],
  ]),{calculationGrain:'policy'})];
  const five=entry('FIVE','五年期分红险大单奖励');
  five.measures=[div('POLICY',5,5)];
  five.rewards=[award('five','逐张五年期分红险主险保单',tiers('POLICY',[
    [200000,500000,rate(.02,'POLICY')],[500000,null,rate(.04,'POLICY')],
  ]),{calculationGrain:'policy'})];
  const stars=entry('STARS','六月冲刺荣耀鑫星');
  stars.measures=[metric('PREM',1,{filters:div('single',10).filters})];
  stars.rewards=[[1,8],[9,15],[16,22],[23,30]].map(([from,to],index) => award('phase-'+index,'第'+(index+1)+'阶段荣耀鑫星',
    rank('PREM',[[1,isSales?5:3,amount(1500)]],isSales?'同保费依承保时间先后、FYC高低':'渠道前3；同序规则由业务核定'),
    {period:span('2026-06-'+String(from).padStart(2,'0'),'2026-06-'+String(to).padStart(2,'0')),
      eligibility:[group('floor','阶段累计主险保费至少5万元',[cond('min',m('PREM'),'gte',50_000)])]}));
  stars.settlement.relations=stars.rewards.flatMap((a,i) => stars.rewards.slice(i+1).map(b=>({a:a.id,b:b.id,relation:'both' as const})));
  [long,five,stars].forEach(s=>s.settlement.crossSchemePolicy='allBoth');
  const all=[svc,long,five,stars];
  if (isSales) {
    const daxin=entry('DAXIN','达鑫专项奖励','BD-02');
    daxin.measures=[metric('MAIN',5,{filters:[cond('main',d('D04-28'),'eq','主险')]})];
    daxin.rewards=[award('daxin','主险FYC三档择高',tiers('MAIN',[[3000,6000,amount(1000)],[6000,10000,amount(2000)],[10000,null,amount(3000)]]),
      {settlementMonthEligibility:group('active-pay','兑现月在职',[active('pay-active')])})];
    daxin.settlement.crossSchemePolicy='allBoth';
    all.push(daxin);
  } else {
    const renew=entry('RENEW','续期指标战队PK','BD-03');
    renew.participants.scopes.push({id:'team',relation:'team'});
    confirmedList(renew,'收展序列及督管序列战队与发放人员名单（原文）');
    renew.measures=[qualified('ACH',39)];
    renew.measures[0].scopeId='team';
    renew.rewards=Array.from({length:6},(_,i)=>{
      const name=i<4?'本月第'+(i+1)+'阶段':i===4?'本月全月':'最终月全月';
      const period: PeriodSpec = i === 4 ? { mode: 'scheme' } : { mode: 'milestone', milestoneId: addMilestone(renew, {
        name, kind: 'range', start: null, end: null,
      }) };
      return award('pk-'+i,name+'战队胜组',rank('ACH',[[1,1,amount(i<4?800:1000)]],
        '分收展序列和督管序列比较，各序列取胜组','续期指标核定胜组·'+name), { period });
    });
    liftPeriods(renew);
    renew.settlement.proxyNote='发给小组主管或指定在职人员；主管离职时由小组其他在职人员领取。';
    todo(renew,'rewards','各阶段日期以分公司续期数据发布为准；需分别导入两赛道胜组及其领取人。收展战队大于5人，无头和外引定位组排除。','data');
    all.push(renew);
  }
  return all;
}

function serviceCases(): Scheme[] {
  const year = build(6,'06-CUSTOMER','总部收展2025年末备战·客户积累',serviceScope,'BD-02',['2025-11-01','2025-12-31'],true);
  year.measures=[qualified('ATTEND',26)];
  year.rewards=[
    award('ecology','生态场景活动',tiers('ATTEND',[[5,10,amount(300)],[10,null,amount(600)]]),{
      calculationGrain:'event',controls:[coeff('register','尊瑞客户注册率增幅调节',undefined,[[null,10,1],[10,20,1.1],[20,null,1.2]],'objectTotal')],
    }),
    award('large','大型客户活动',fixed(amount(1000)),{
      calculationGrain:'event',eligibility:[group('customers','每场不少于20名客户',[cond('at-least-20',m('ATTEND'),'gte',20)])],
      controls:[coeff('qualification','11至12月机构月均合格率调节',undefined,[[null,30,.8],[30,40,1],[40,null,1.1]],'objectTotal')],
    }),
  ];
  cap(year,2_000_000,'prorate');
  year.settlement.channels=[allocation];
  year.settlement.method='semi';
  year.settlement.evidence=['签到表','现场照片','活动视频'];
  todo(year,'rewards.ecology.controls','以9月30日为尊瑞注册率基点。原表两档均覆盖10%边界，保持待核。当前分档仅作复核稿。两项可能共用的活动是否兼得原文未明确。','business');
  todo(year,'rewards.large.controls','合格率需按月报，营销初始FYC≥800元，承保有效。集团活动报备表由分管总签字。现有库无已确认同口径的两个调整指标。','data');

  const grow=build(6,'06-GROW','总部收展2025年末备战·四级机构新收展发展',serviceScope,'ZD-03',['2025-10-01','2025-12-31'],true);
  const region=build(6,'06-REGION','总部收展2025年末备战·战略营业区',serviceScope,'BD-03',['2026-01-01','2026-03-31'],true);
  [grow,region].forEach(s=>s.participants.scopes.push({id:'pilot',relation:'subOrg',level:'支公司',memberListName:'符合原文条件的四级机构及分公司归属'}));
  grow.measures=[qualified('VAL',4),qualified('PEOPLE',9)];
  grow.measures[0].period=span('2025-01-01','2025-12-31');
  grow.measures.forEach(x=>{x.scopeId='pilot';});
  grow.rewards=[award('growth','逐四级机构按年度考核价值与四季度人力计奖',tiers('VAL',[
    [1e6,3e6,amount(20000)],[3e6,5e6,amount(40000)],[5e6,7e6,amount(60000)],[7e6,1e7,amount(80000)],[1e7,null,amount(100000)],
  ]),{calculationGrain:'subOrg', calculationScopeId:'pilot',
    controls:[coeff('people','四季度新增人力系数','PEOPLE',[[null,3,0],[3,6,.7],[6,9,1],[9,12,1.1],[12,null,1.2]])]})];
  cap(grow,3_000_000,'prorate');
  grow.settlement.channels=[allocation];
  grow.settlement.method='semi';
  todo(grow,'measures.VAL','按统计平台核定的新收展考核价值、渠道预警人员清单取数。','data');

  region.measures=[metric('FYP',1),qualified('VAL',4),qualified('YOY',46)];
  region.measures.forEach(x=>{x.scopeId='pilot';});
  region.rewards=([
    ['main','本部',10_000_000,2_000_000,70_000],['other','非本部',8_000_000,1_500_000,40_000],
  ] as const).map(([id,name,fyp,val,amt])=>award(id,name+'四级机构奖励',fixed(amount(amt)),{
    calculationGrain:'subOrg',calculationScopeId:'pilot',
    eligibility:[group('targets',name+'清单及两项目标均超出门槛',[cond('fyp',m('FYP'),'gt',fyp),cond('val',m('VAL'),'gt',val)])],
    controls:[coeff('yoy','一季度首年期交同比调整','YOY',[[null,0,.7],[0,10,1],[10,20,1.1],[20,null,1.2]])],
  }));
  cap(region,3_000_000,'prorate');
  region.settlement.channels=[allocation];
  region.settlement.method='semi';
  todo(region,'rewards','本部与非本部须分名单，分别封顶220万和80万元。原文按类别限额的统一比例调减须取得核定名单并分池核算。','business');
  todo(region,'measures.VAL','考核价值使用核定的同口径输入，不能直接以价值保费替代。','data');

  const large=build(9,'09-JAN','总部收展2025年一季度·首月大单专项',serviceScope,'BD-01',['2025-01-01','2025-01-23'],true);
  large.measures=[qualified('POLICY',64),qualified('PLAN',39)];
  large.measures[1].period=span('2025-01-01','2025-01-31');
  large.rewards=[award('january','首月单件支持后汇总至分公司',fixed(rate(.03,'POLICY')),{
    calculationGrain:'policy',
    eligibility:[group('tiers','首段三年期5万元或五年及以上2万元，后段仅五年及以上',[
      group('early3','1月1日至3日三年交',[cond('date3',d('D04-08'),'between',['2025-01-01','2025-01-03']),cond('term3',d('D04-05'),'eq',3),cond('min3',m('POLICY'),'gte',50_000)]),
      group('long5','1月1日至23日五年交及以上',[cond('term5',d('D04-05'),'gte',5),cond('min5',m('POLICY'),'gte',20_000)]),
    ],'or')],
    controls:[coeff('month','机构首年期交月计划达成率','PLAN',[[null,70,0],[70,100,1,true],[100,null,1]],'objectTotal')],
  })];
  cap(large,15_000_000,'truncate',{orderBasis:'承保自然日',tieBreak:'首次超额当日所有合格保单按剩余额度同比分摊',remainder:'partial'});
  large.settlement.channels=[allocation];
  large.settlement.method='semi';
  todo(large,'rewards.january.eligibility','2025年1月1日生效预约单按核定清单一并计入；3P8正式产品目录待补，支持比例在原档基础上减半。尾日当日批量同比下调依核定批次。','data');
  const val=build(9,'09-VAL','总部收展2025年一季度·考核价值专项',serviceScope,'BD-03',['2025-01-01','2025-03-31'],true);
  val.measures=[qualified('VALUE',4),qualified('ACH',39)];
  val.rewards=[award('value','考核价值按3%及年计划达成系数',fixed(rate(.03,'VALUE')),{
    controls:[coeff('annual','一季度考核价值年计划达成率','ACH',[[null,25,0],[25,35,.7],[35,40,1],[40,45,1.2],[45,null,1.4]])],
  })];
  cap(val,3_000_000,'prorate');
  val.settlement.channels=[allocation];
  val.settlement.method='semi';
  todo(val,'rewards.value','排除首月实际获费的保单后取得核定考核价值，不可直接以价值保费替代。首月结余可增加此项上限，两个奖项共享1800万元的余额回补须按业务底稿。','data');
  todo(val,'participants','原文含1月1日生效预约单，且签收不晚于4月5日、回单不晚于4月19日。预约单及首月获费排除复核后供数。','data');
  return [year,grow,region,large,val];
}

function bankPeopleCases(): Scheme[] {
  const promote=build(10,'10-YUYING','总部银保财富·育英工程晋升及留存支持',bankScope,'ZD-02',['2024-10-01','2026-12-31']);
  openEnd(promote);
  confirmedList(promote,'财富渠道签约且完成要求培训的新人名单');
  promote.measures=[metric('FYC',5),qualified('PERSIST',34)];
  promote.measures[1].scopeId='branch';
  const levels=['正式财富经理','高级财富经理','资深财富经理','首席财富经理','财富销售总监','财富营业部总监及以上'];
  const promotion=[2000,6000,10000,15000,20000,20000];
  const retention=[2000,8000,15000,25000,30000,30000];
  promote.rewards=[['promotion','首次晋升费用支持',promotion],['retention','第12个考核月留存支持',retention]].map(([id,name,fees])=>
    award(id as string,name as string,{mode:'list', importName:name+'核定名单（含职级和优增类型）',
      outputByLevel:(fees as number[]).flatMap((fee,i)=>[
        {level:levels[i]+'·典型性优增',output:amount(fee)},{level:levels[i]+'·普增',output:amount(fee/2)},
      ])},{
      controls:[coeff('quality','分公司新人13个月保费继续率调整','PERSIST',
        [[null,85,0],[85,86,.25],[86,87,.4],[87,88,.55],[88,89,.7],[89,90,.85],[90,null,1]],'organizationPayout')],
    }));
  promote.rewards.forEach(r=>divided(promote,r.id));
  promote.settlement.channels=[allocation];
  promote.settlement.method='semi';
  promote.settlement.crossSchemePolicy='specified';
  promote.settlement.crossScheme=[{schemeName:'龙腾凤舞',relation:'exclusive',note:'已外引主管及符合原文的整队不重复享受'}];
  todo(promote,'rewards','按B版档位登记。A版上浮20%，普增12个考核月内FYC≥7.2万按优增通算补发；降级再升、12个月留存、2024规模底线及80万预支扣回需按核定名单与原文处理。','business');

  const external=build(10,'10-DRAGON','总部银保财富·龙腾凤舞分批划拨',bankScope,'ZD-04',['2024-10-01','2026-12-31'],true);
  openEnd(external);
  external.measures=[qualified('APPROVED',49),qualified('COUNT',19),qualified('ACH',39),qualified('CONT',34)];
  external.rewards=[award('dragon','按个案核定费用分批划拨',fixed(rate(1,'APPROVED')),{controls:[
    coeff('achievement','主管达标后费用调节','ACH',[[null,60,.6],[60,80,.8],[80,null,1]]),
  ],installments:[
    {id:'first',label:'首批',pct:80,when:'总部核定费用后'},
    {id:'second',label:'二批',pct:20,when:'核验后续13个月保费继续率后',
      condition:group('second','继续率至少90%',[cond('gte90',m('CONT'),'gte',90)]),
      recovery:{previousIds:['first'],condition:group('recover','继续率低于85%追回首批',[cond('lt85',m('CONT'),'lt',85)])}},
  ],installmentRemainder:'last'})];
  external.settlement.channels=[allocation];
  external.settlement.method='semi';
  todo(external,'rewards.dragon.controls','原文定级主管“≥3”与“≤3”在3人重叠，且达成率等于100%的小规模分支未说明。调节表适用对象及小规模分支走总部核定，现只配置明确系数与80%／20%分批。','business');
  todo(external,'measures.CONT','个案审批金额与主管、达成率、个人或团队13个月继续率由总部审核清单提供。','data');

  const strong=build(14,'14-STRONG','总部银保2025年·强部优组',bankScope,'ZD-04',['2025-09-01','2025-12-31']);
  confirmedList(strong,'完成上编并带强部优组标识的核定人员及归属');
  const half=span('2026-01-01','2026-06-30');
  strong.participants.scopes.push({id:'department',relation:'ownTeam',level:'营业部',excludeSelf:true});
  strong.measures=[qualified('FYPAVG',1),qualified('TEAMFYP',1),qualified('ACTAVG',16),qualified('PASS',19)];
  strong.measures.forEach(x=>{x.period=half;});
  strong.measures[1].scopeId='department';
  strong.measures[2].scopeId='department';
  const endCondition=(id:string,field:string,n:number)=>group(id,'终核月均保费门槛及相关在职要求',[cond('threshold',m(field),'gte',n),active(id+'-active')]);
  const advance=(basis:string,end:ConditionGroup):Pick<RewardItem,'installments'|'installmentBalance'>=>({
    installments:[
      {id:'advance',label:'预兑现',pct:0,when:'2026年1月按方案期实际引进核定'},
      {id:'final',label:'最终核定',pct:100,when:'2026年6月底终核',condition:end,
        recovery:{previousIds:['advance'],condition:group('failure','未达终核要求追回预兑现',[{...end.items[0] as Condition,id:'below',op:'lt'}])}},
    ],installmentBalance:{advanceBasis:basis,difference:'review'},
  });
  strong.rewards=[
    award('agent','正式渠道经理达标奖励',fixed(amount(8000)),{
      ...advance('人员上编及预兑现核定清单',endCondition('qualify','FYPAVG',50_000)),
      controls:[{id:'agent-quota',type:'quota',total:1700,order:'firstCome',verification:{
        stage:'admission',listName:'渠道经理1700人核定入围名单',orderBasis:'人员上编顺序',tieBreak:'待核定',
      }}],
    }),
    award('single','单人引进渠道经理归部经理或区总监',fixed(unit(4000,'PASS',5)),{
      eligibility:[group('team','营业部1至6月月均活动人力不少于5人',[cond('min',m('ACTAVG'),'gte',5)])],
      controls:[{id:'linked',type:'admissionRef',source:{rewardId:'agent',quotaId:'agent-quota'},matchBasis:'渠道经理工号及上编时归属部门'}],
    }),
    award('whole','整编引进部达标奖励',fixed(amount(24000)),{
      ...advance('部设立、主管任命和预兑现核定清单',endCondition('qualify','TEAMFYP',250_000)),
      eligibility:[group('team','营业部1至6月月均活动人力不少于5人',[cond('min',m('ACTAVG'),'gte',5)])],
      controls:[{id:'manager-quota',type:'quota',total:120,order:'firstCome',verification:{
        stage:'admission',listName:'部经理120人核定入围名单',orderBasis:'部设立或主管任命顺序',tieBreak:'待核定',
      }}],
    }),
  ];
  strong.settlement.channels=[allocation];
  strong.settlement.method='semi';
  strong.settlement.crossSchemePolicy='specified';
  strong.settlement.crossScheme=[{schemeId:'S-REVIEW-HQ-03',schemeName:'四级机构银保建设·架构新增奖',relation:'exclusive'}];
  todo(strong,'rewards','不含财富。保留上编/设立时归属。部经理、区总监、直辖部和整编引进的任命、标识、在职、月度出勤、半年度月均及回扣等由核定清单支持。整编不足5人时转单人引进，不能与整编同时计奖。','data');
  todo(strong,'settlement','按原文留预兑、终核和追回环节。预兑金额口径与达标后冲抵方式以核定单为准，尚无统一百分比。','business');
  return [promote,external,strong];
}

function quarterCases(): Scheme[] {
  const branchGroupRows = [
    [['山东',5717],['河南',3943],['浙江',3430],['湖北',2726],['陕西',2595],['内蒙古',2301],['江苏',2213],['湖南',2169],['河北',2155],['北京',2038],['吉林',1642],['广东',1554]],
    [['黑龙江',1744],['四川',1612],['新疆',1510],['山西',1422],['江西',1334],['云南',1319],['辽宁',909],['宁夏',894],['广西',821],['重庆',792],['福建',762],['上海',630]],
    [['安徽',689],['天津',616],['青岛',528],['青海',381],['大连',322],['甘肃',264],['贵州',264],['海南',220],['厦门',220],['宁波',132],['深圳',132]],
  ] as const;
  const branchId = (name: string) => flatOrgs.find(org => org.name===name+'分公司')!.id;
  const orgParam = (getValue: (group: number, limit: number) => number) => ({
    kind:'byOrg' as const, defaultValue:null,
    rows:branchGroupRows.flatMap((branches,index) => branches.map(([name,limit]) => ({
      orgId:branchId(name), value:getValue(index,limit),
    }))),
  });
  const batch = (key: string, label: string, dates: Dates = q3, org = true, category: SubCategory = 'BD-03') => {
    const s = build(2, '02-'+key, '总部营销2026年三季度·'+label, personalScope, category, dates, org);
    s.settlement.channels=[allocation];
    return s;
  };
  const ratioBands:[number|null,number|null,number][]=[[null,100,1],[100,110,1.1],[110,120,1.2],[120,null,1.5]];
  const peak=batch('PEAK','问鼎巅峰');
  peak.measures=[qualified('VALUE',4),qualified('QVALUE',39),qualified('QFYP10',39),qualified('YVALUE',39)];
  peak.rewards=[award('peak','三季度考核价值的5%乘各项系数',fixed(rate(.05,'VALUE')),{controls:[
    coeff('qv','考核价值季度达成率系数','QVALUE',ratioBands),
    coeff('qfyp','十年期及以上期交季度达成率系数','QFYP10',ratioBands),
    coeff('year','考核价值年度达成率系数','YVALUE',[[null,100,1],[100,110,1.1],[110,null,1.2]]),
    {id:'class',type:'coefficient',label:'A组分公司系数1.1',value:1.1,
      when:group('class-a','附件分组表A组',[cond('a-orgs',d('D05-28'),'in',branchGroupRows[0].map(([name])=>branchId(name)))])},
  ]})];
  cap(peak,120_000_000,'prorate');
  todo(peak,'measures','考核价值及各达成率按渠道日报核定。季度考核价值目标为年计划25%；十年期及以上目标为年计划×11.2/33.87。A组已按同发文附表绑定，最终以渠道日报分组为准。','data');

  const step=batch('STEP','鑫人力平台跃升');
  step.measures=[qualified('ANNTARGET',13),qualified('EXTRA',13),qualified('ACH',39)];
  step.rewards=[
    award('base','基础平台支持',fixed(unit(400,'ANNTARGET'))),
    award('extra','超额贡献支持',fixed({type:'unitPrice',value:orgParam(group => [800,1200,1500][group]),qty:m('EXTRA')})),
  ];
  step.rewards.forEach(r=>r.eligibility=[group('achieve','三季度月均鑫人力达到年度月均目标',[cond('achieve',m('ACH'),'gte',100)])]);
  cap(step,35_000_000,'priority');
  step.settlement.schemeCap.priorityRewardIds=['base'];
  step.settlement.relations=[{a:'base',b:'extra',relation:'both'}];
  todo(step,'rewards','计价数量由日报表形成：年度月均鑫人力目标×3计基础，实际达鑫人次－同基数计超额。A/B/C费率按同发文35家机构表登记，最终按正式日报核对分组。','data');

  const leaders=batch('LEAD','主管率先垂范');
  leaders.measures=[qualified('FIRST',13),qualified('RATE',39)];
  leaders.rewards=[award('lead','自然月首周达鑫主管人数分档',tiers('RATE',[[50,70,unit(300,'FIRST')],[70,null,unit(600,'FIRST')]]),{periodic:monthly})];
  todo(leaders,'measures','统计自然月1至7日FYC≥3000元；主管层级、月初分母、当周定级、客户签收回单及人工核保例外按附件7由供数方认定。','data');

  const time=batch('TIME','时光保单线上活动',['2026-07-01','2026-07-31'],true,'BD-02');
  time.measures=[qualified('CUSTOMERS',31,'同一活动同一客户计一次，归首个有效链接营销员')];
  target(time,'CUSTOMERS','有效触达存量客户',1_000_000,'人');
  time.rewards=[award('activity','线上有效参与客户按人支持',fixed(unit(3,'CUSTOMERS')))];
  cap(time,3_000_000,'prorate');
  todo(time,'measures.CUSTOMERS','按客养平台有效参与客户，纳入认证、首链接归属及分公司和中支同主题互斥发布。','data');

  const visits=batch('VISITS','百万触达线下活动',['2026-07-01','2026-08-31'],true,'BD-02');
  visits.measures=[qualified('CUSTOMERS',31,'按Oneid跨人员去重，归最早有效拜访')];
  target(visits,'CUSTOMERS','线下有效触达客户',2_000_000,'人');
  visits.rewards=[award('visits','有效拜访客户按人支持',fixed(unit(20,'CUSTOMERS')))];
  cap(visits,40_000_000,'truncate',{orderBasis:'鑫智能提交拜访记录的自然日',tieBreak:'首次超过上限当天全体有效拜访按同一比例折算',remainder:'partial'});
  todo(visits,'rewards.visits','打卡、留影、日志及异常回退按鑫智能核定。按日合并后的尾日比例及跨机构去重用核定明细复核。','data');

  const events=batch('EVENTS','万场回馈客户活动',['2026-08-01','2026-09-30'],true,'BD-02');
  events.measures=[qualified('EVENTS',27,'按鑫智能活动ID去重，客户仅算最早符合的活动')];
  events.rewards=[award('events','核定合格活动按场支持',fixed(unit(200,'EVENTS')),{controls:[
    {id:'branch-limit',type:'cap',scope:'perOrg',orgLevel:'分公司',value:orgParam((_,limit)=>limit*200),measure:'amount'},
  ]})];
  cap(events,10_000_000,'warn');
  todo(events,'measures.EVENTS','每场剔除重复客户后≥8名有效客户，要求签到、关联档案、活动当日提交审核。扣重顺序按鑫智能核定。','data');
  todo(events,'rewards.events','35家分公司各自的场次上限按每场200元折成等值机构封顶，总量5万场。每家按有效活动清单核定可计场次后兑现。','data');

  const mascot=batch('MASCOT','新力宝盲盒及抽奖',q3,false,'BD-02');
  confirmedList(mascot,'各阶段新增、推荐人、达鑫及抽奖兑现核定名单');
  mascot.rewards=[
    award('recruit','7至8月新增上岗新人及其推荐人',fixed(goods('单盒新力宝盲盒及乐享专属序列码')),{
      period:span('2026-07-01','2026-08-31'),
    }),
    award('aug','8月达鑫营销员',fixed(goods('单盒新力宝盲盒及乐享专属序列码')),{
      period:span('2026-08-01','2026-08-31'),
    }),
    award('sep','9月每达成1万元FYC',fixed(goods('整套新力宝盲盒6盒及康养专属序列码')),{
      period:span('2026-09-01','2026-09-30'),
    }),
    award('leisure','乐享体验金抽中人员',{mode:'list',importName:'乐享体验金核定中奖明细',outputByLevel:[{level:'每份奖励',output:amount(666)}]}),
    award('care','康养体验金抽中人员',{mode:'list',importName:'康养体验金核定中奖明细',outputByLevel:[{level:'每份奖励',output:amount(5000)}]}),
  ];
  todo(mascot,'rewards','7至8月按新增事件或达鑫清单识别；9月按每满10000元重复计整套，数量自行核定导入。乐享1000份、康养600份，抽奖和按序列码多份处理由活动系统执行。退减保导致不合格及低继续率、出勤不达标须在发放前剔除。','business');

  const aug=batch('AUG','众鑫闪耀',['2026-08-01','2026-08-31']);
  aug.measures=[qualified('PEOPLE',13),qualified('ACH',39)];
  aug.rewards=[award('aug','按鑫人力达成率分档单价',tiers('ACH',[[70,100,unit(500,'PEOPLE')],[100,null,unit(1000,'PEOPLE')]]))];
  cap(aug,25_000_000,'prorate');
  todo(aug,'measures.ACH','目标按年度月均目标×3万/1.7万或原逐分公司附表取得。9月5日签收、9月19日回单及其他取数依附件7。','data');

  const sep=batch('SEP','司庆礼赞',['2026-09-01','2026-09-30'],false,'BD-01');
  confirmedList(sep,'8月达鑫营销员或2026年8月16日起录入的9月新人');
  const productGroup=['盛世荣耀盈家版终身寿险（分红型）','尊佑荣耀终身寿险（分红型）','金悦优选庆典版养老年金保险（分红型）','尊佑金悦庆典版养老年金保险（分红型）'];
  const paymentCases=[
    {id:'ten',name:'十年期及以上四款产品',min:10,max:undefined,products:productGroup,thresholds:[50_000,100_000],rates:[.08,.10,.13]},
    {id:'five-h',name:'五至九年期盈家版',min:5,max:9,products:productGroup.slice(0,1),thresholds:[200_000,400_000],rates:[.03,.05,.08]},
    {id:'five-o',name:'五至九年期其余三款产品',min:5,max:9,products:productGroup.slice(1),thresholds:[200_000,400_000],rates:[.02,.03,.04]},
  ];
  sep.measures=paymentCases.map(x=>qualified(x.id.toUpperCase(),64));
  sep.rewards=paymentCases.map(({id,name,min,max,products,thresholds,rates})=>{
    const measureId=id.toUpperCase();
    return award(id,name,tiers(measureId,[
      [null,thresholds[0],rate(rates[0],measureId)],[thresholds[0],thresholds[1],rate(rates[1],measureId)],[thresholds[1],null,rate(rates[2],measureId)],
    ]),{calculationGrain:'policy',eligibility:[group('products','本产品分组及缴费年期',[
      cond('select',d('D04-03'),'in',products),
      cond('payterm',d('D04-05'),max==null?'gte':'between',max==null?min:[min,max]),
    ])]});
  });
  sep.rewards.forEach(r=>divided(sep,r.id));
  cap(sep,120_000_000,'prorate');
  todo(sep,'rewards','最低档起售额按产品规则核验，认定为本档对应产品的合格保单才参与。名单及产品正式编码须从源系统核对。','data');

  const titles=batch('HONORS','三季度荣誉表彰',q3,false,'BD-02');
  titles.measures=[qualified('SYNTH',60),qualified('TOPGROUP',25),qualified('STARCOUNT',13)];
  titles.measures[1].source.params={threshold:3};
  const ranks=[['person','营销员综合保费排名','SYNTH',30,100,300],['dept','标准部排名','TOPGROUP',10,30,100],['team','标准组排名','STARCOUNT',20,60,200]] as const;
  titles.rewards=ranks.map(([id,name,basis,first,second,last])=>award(id,name,rank(basis,[
    [1,first,honor('金奖')],[first+1,second,honor('银奖')],[second+1,last,honor('铜奖')],
  ],'按已核定达成口径排名，同名次按原文有效FYC核定',name+'核定榜单')));
  titles.rewards.push(award('org','分公司、中支和二管四机构奖牌',{mode:'list',importName:'机构年度三项达成核定名单',
    outputByLevel:['金奖','银奖','铜奖'].map(level=>({level,output:honor(level)}))}));
  titles.settlement.channels=[];
  todo(titles,'rewards','部组和个人分别排名；机构奖须考核价值达到年度目标且不少于100万元，再按考核价值、首年期交、十年期及以上期交达标项授级。人员继续率、出勤和原文准入按核定名单。','data');
  todo(titles,'measures','综合保费按缴费期/10和最高1系数、不含保证续保；附件6指定附加险每2件折1件，是荣誉及考核统计口径，作为关联说明，未当作金额奖励。','business');

  return [peak,step,leaders,time,visits,events,mascot,aug,sep,titles];
}

function talentCases(): Scheme[] {
  const dates: Dates=['2025-06-25','2026-12-31'];
  return ([
    ['EXCELLENCE','卓越人才',200_000,'A104',51,70,5],
    ['FOUNDERS','创业人才',100_000,'A103',52,60,3],
  ] as const).map(([id,name,bottom,rankName,metricId,score,learn])=>{
    const s=build(3,'03-'+id,'总部营销·'+name+'政策（2026版）',personalScope,'ZD-02',dates);
    openEnd(s);
    confirmedList(s,name+'资质审核及协议津贴核定名单');
    s.measures=[qualified('ALLOW',59),qualified('FYC',5),qualified('CONT',34),qualified('TALENT',metricId),qualified('COURSE',44)];
    const quarterly=award('allowance','按协议津贴核定的季度费用支持',fixed(rate(3,'ALLOW')),{periodic:{periods:{mode:'calendar',unit:'quarter'}}});
    const excess={kind:'binary',op:'subtract',left:{kind:'field',ref:m('FYC')},right:{kind:'number',value:bottom,unit:'元'}} as const;
    const production=award('production','12个考核月产能超越奖励',{mode:'formula',expression:'',tree:id==='EXCELLENCE'?excess:{
      kind:'binary',op:'add',
      left:{kind:'binary',op:'min',left:excess,right:{kind:'number',value:100000,unit:'元'}},
      right:{kind:'binary',op:'multiply',left:{kind:'binary',op:'max',left:{kind:'number',value:0,unit:'元'},
        right:{kind:'binary',op:'subtract',left:{kind:'field',ref:m('FYC')},right:{kind:'number',value:200000,unit:'元'}}},
        right:{kind:'number',value:150,unit:'比例'}},
    }},{
      eligibility:[group('fyc','12个考核月FYC高于'+bottom+'元',[cond('over',m('FYC'),'gt',bottom)])],
      installments:[1,2,3,4].map(i=>({id:'quarter-'+i,label:'第'+i+'个完整考核季',pct:25,when:'满12个考核月后第'+i+'个完整考核季',
        condition:group('verify','个人13个月继续率≥90%，且职级不低于'+rankName,[cond('cont',m('CONT'),'gte',90)])})),
    });
    s.rewards=[quarterly,production];
    if (id==='EXCELLENCE') {
      s.rewards.push(award('scale','分公司卓越人才放量支持',fixed(unit(10_000,'TALENT'))));
      todo(s,'rewards.scale','A/B/C组人数底线分别40／30／20人，统计期末在职且非三挂。组别待绑定分公司分组核定结果。','data');
      todo(s,'rewards.production','正式家办合伙人的超额FYC系数1.5，普通为1；家办身份与时点从核定清单供数，草稿组合式按普通档配置。','data');
    }
    s.rewards.push(award('benefits','生态权益及认证补贴',{mode:'list',importName:name+'生态权益核定明细',
      outputByLevel:[{level:'首转正视频医生权益',output:goods('视频医生'+(id==='EXCELLENCE'?'年卡':'季卡'))},
        {level:'转正次月起月度达鑫洁牙券',output:goods('洁牙服务券')},
        {level:'季度万C康养权益',output:goods('康养体验券')},
        {level:'荣誉会员绿色通道',output:{type:'quota',name:'绿色通道服务权益',qty:1}},
        {level:'认证通过每门补贴',output:amount(300)}]}));
    s.settlement.channels=[allocation];
    s.settlement.crossSchemePolicy='specified';
    s.settlement.crossScheme=[{schemeName:'龙腾凤舞',relation:'exclusive'}];
    todo(s,'rewards.allowance','资质年龄22至45岁原则及特例、学历收入条件、测评≥'+score+'分、面试和协议按核定名单。年度需行为达标6／10月、最多2次万C豁免，不叠加；累计至少'+learn+'项WLP认证。季度达标、家办50%预兑和年度通算需真实名单。','data');
    todo(s,'rewards.production','需核定12个考核月FYC及'+rankName+'职级。四个完整考核季分批和继续率阈值已登记，年度通算补发和职级时点人工复核。','business');
    todo(s,'rewards.benefits','康养每季3张封顶；认证补贴每门300元、'+(id==='EXCELLENCE'?'1500':'900')+'元封顶，年度行为达标一次兑现。权益核定清单分档，绿通和家办按业务权益系统认定。','business');
    return s;
  }).concat((()=>{
    const s=build(3,'03-XIN','总部营销·XIN一代荣誉体系权益升级',personalScope,'BD-02',['2026-07-01','2026-12-31']);
    openEnd(s);
    s.rewards=[
      award('doctor','视频医生权益',{mode:'list',importName:'鑫星会及荣耀新华峰会资格核定表',outputByLevel:[
        {level:'鑫星会准会员及以上',output:goods('视频医生单人版季卡')},{level:'荣耀新华峰会会员',output:goods('视频医生单人版年卡')},
      ]}),
      ...['洁牙券','康养体验券'].map((name,i)=>award('benefit-'+i,name,{mode:'list',importName:name+'会员及主管核定清单',
        outputByLevel:[['鑫耀金牌主管',9],['鑫耀银牌主管',6],['鑫耀铜牌主管',3],['峰会白金',12],['峰会金龙',9],['峰会银龙',6],['峰会铜龙',3]]
          .map(([level,qty])=>({level:String(level),output:goods(name,Number(qty))}))})),
      award('exam','年度高端体检权益',{mode:'list',importName:'荣耀新华峰会银龙及以上年度核定名单',outputByLevel:
        ['银龙','金龙','白金'].map((level,i)=>({level,output:goods('第'+(i+1)+'档高端体检')}))}),
    ];
    todo(s,'rewards','按季度或年度发放，继续率达标、行权在职及升级补差按权益核定。家办件单件总应交300/500/1000万元边界分别折3/5/10件，属于评选统计口径，本稿作为配套依据。','business');
    return s;
  })());
}

export function addConsultingReviewDrafts(world: World, now: string) {
  const cases = [
    ...coreCases(), ...quarterCases(), ...talentCases(), ...serviceCases(),
    ...bankPeopleCases(), ...branchJuneCases(11), ...branchJuneCases(12),
  ];
  const context={w:world,user:reviewer,now};
  for (const scheme of cases) {
    if (world.schemes.some(({ id })=>id===scheme.id)) continue;
        scheme.updatedAt=now;
    scheme.updatedBy=reviewer.name;
    ensureScopes(scheme);
    const {name,orgId,channel,periodStart,periodEnd}=scheme.basic;
    const masterId='M-'+scheme.id.slice(2);
    if (!world.lc.masters.some(({ id })=>id===masterId)) {
      createMaster(context,{id:masterId,name,orgId,channel,periodStart:periodStart!,periodEnd:periodEnd!,goal:''});
    }
    world.schemes.push(scheme);
    attachScheme(context,scheme.id,masterId);
  }
}
