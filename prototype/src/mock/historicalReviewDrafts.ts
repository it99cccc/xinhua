import type { Condition, ConditionGroup, FieldRef, Measure, Output, PeriodSpec, RewardItem, Scheme } from '@/types/scheme';
import type { World } from '@/utils/engine';
import { attachScheme, createMaster } from '@/utils/engine';
import { blankScheme } from '@/utils/blank';
import { ensureScopes, setPolicy } from '@/utils/fixedRules';
import { defaultBudgetSubject } from './library';
import { USERS } from './users';

const reviewer = USERS.find((user) => user.id === 'u-admin')!;
const m = (measureId: string): FieldRef => ({ kind: 'measure', measureId });
const d = (dimensionId: string): FieldRef => ({ kind: 'dimension', dimensionId });
const amount = (value: number): Output => ({ type: 'amount', value: { kind: 'single', value } });
const rate = (value: number, measureId: string): Output => ({ type: 'rate', value: { kind: 'single', value }, base: m(measureId) });

function condition(id: string, field: FieldRef, op: Condition['op'], value?: unknown): Condition {
  return { id, field, op, value, ...(op === 'between' ? { bounds: '[]' as const } : {}) };
}

function group(id: string, items: ConditionGroup['items'], logic: ConditionGroup['logic'] = 'and', label?: string): ConditionGroup {
  return { id, logic, items, label };
}

function measure(id: string, indicatorId: string, unitLabel: string, extra: Partial<Measure> = {}): Measure {
  return { id, source: { indicatorId, slices: {} }, filters: [], scopeId: 'self', aggregate: 'sum', unitLabel, dataStatus: 'mapped', ...extra };
}

function reward(id: string, name: string, standard: RewardItem['standard'], extra: Partial<RewardItem> = {}): RewardItem {
  return {
    id, name, standard, period: { mode: 'scheme' }, calculationGrain: 'object', eligibility: [], controls: [],
    flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false },
    ...extra,
  };
}

type NewCase = {
  key: string;
  name: string;
  scope: [string, Scheme['basic']['channel']];
  category: string;
  dates: [string, string];
  file: string;
  sourceTitle?: string;
};

function draft(spec: NewCase): Scheme {
  const scheme = blankScheme(`S-REVIEW-${spec.key}`, reviewer, ...spec.scope);
  const [periodStart, periodEnd] = spec.dates;
  scheme.basic = {
    ...scheme.basic, name: spec.name, category: spec.category.startsWith('ZD') ? 'ZD' : 'BD',
    subCategory: spec.category, periodStart, periodEnd, budgetSubject: defaultBudgetSubject[spec.category] ?? null,
  };
  scheme.source = { title: spec.sourceTitle ?? spec.name, attachments: [{ name: spec.file }] };
  return scheme;
}

function pending(scheme: Scheme, path: string, text: string, kind: Scheme['pending'][number]['kind'] = 'definition') {
  scheme.pending.push({ id: `review-${scheme.pending.length + 1}`, path, text, kind });
}

function target(scheme: Scheme, measureId: string, label: string, value: number, unit: string) {
  scheme.basic.targets.push({ id: `target-${measureId}`, measureId, label, value: { kind: 'single', value }, unit });
}

function cloneCase(seed: World, id: string, key: string): Scheme {
  const scheme = structuredClone(seed.schemes.find((item) => item.id === id)!);
  scheme.id = `S-REVIEW-${key}`;
  scheme.code = '';
  scheme.basic.name += '（复制）';
  scheme.status = 'draft';
  scheme.version = 1;
  delete scheme.change;
  delete scheme.submittedAt;
  delete scheme.submitNote;
  delete scheme.submitNoteCheckKey;
  return scheme;
}

function zhejiangRanking(): Scheme {
  const scheme = draft({
    key: 'ZJ-02', name: '浙江团险2026年5月·卡单排位赛', scope: ['ZJ', '团险'], category: 'BD-01',
    dates: ['2026-05-01', '2026-05-31'], file: '附件1.团险部门2026年5月考核方案.doc',
  });
  scheme.participants.eligibility.label = '全渠道营销员';
  scheme.basic.note = '原文口径为新契约保费。个销团、微店单全额计入，和家通宝类按50%计入，学平险不计入。60万元为全份考核方案目标。';
  const earlyPeriod: PeriodSpec = { mode: 'fixed', start: '2026-05-01', end: '2026-05-08' };
  scheme.measures = [
    measure('MONTH', 'IDX-60', '元', { dataStatus: 'import' }),
    measure('EARLY', 'IDX-60', '元', { dataStatus: 'import', period: earlyPeriod }),
  ];
  scheme.rewards = [reward('rank', '卡单排位赛', {
    mode: 'rank', sortBy: m('MONTH'), order: 'desc', tieBreak: '以内网最后一件录入时间为准',
    rankSource: 'verifiedList', verifiedRank: { listName: '卡单排位赛核定排名', orderRule: '按原文口径核定，排名以内网最后一件录入时间为准' },
    rows: [[1, 1, 588], [2, 2, 388], [3, 3, 188], [4, 10, 88]].map(([from, to, value]) => ({ id: `rank-${from}`, from, to, output: amount(value) })),
  }, {
    eligibility: [group('min-5000', [condition('min', m('MONTH'), 'gte', 5000)], 'and', '个人全月考核保费不低于5,000元')],
    controls: [{ id: 'early-discount', type: 'coefficient', label: '5月1日至8日未达2,500元按八折', value: 0.8, when: group('early', [condition('early-min', m('EARLY'), 'lt', 2500)]) }],
  })];
  scheme.settlement.channels = ['佣金加款'];
  pending(scheme, 'measures.MONTH', '由已核定考核保费提供个销团、微店单、和家通宝和学平险的识别与折算结果。目录暂缺这些分类的统一取值。', 'data');
  pending(scheme, 'rewards.rank.standard', '原文未写明内网录入时间的排序方向及并列处理，按业务核定排名留待核对。');
  return scheme;
}

function innerMongoliaMonthly(): Scheme {
  const scheme = draft({
    key: 'NM-01', name: '呼和浩特银代2025年9月·个人全月方案', scope: ['NM-HH', '银代'], category: 'BD-01',
    dates: ['2025-09-01', '2025-09-30'], file: '关于呼市银代渠道2025年9月竞赛方案明细.doc',
  });
  scheme.participants.eligibility = group('staff', [condition('active', d('D05-08'), 'eq', '在职')], 'and', '在职全员');
  const products = condition('products', d('D04-02'), 'in', ['宏泰世家', '宏愿人生']);
  const paymentTerm = d('D04-05');
  scheme.measures = [measure('BASE', 'IDX-01', '元', {
    filters: [products, condition('term', d('D04-30'), 'in', ['3年交', '5年交', '10年交', '15年交', '20年交'])],
    conversions: [
      { condition: [condition('ht', d('D04-02'), 'in', ['宏泰世家']), condition('ht3', paymentTerm, 'eq', 3)], factor: 0.5, label: '宏泰世家3年期按2:1折算' },
      { condition: [condition('hy', d('D04-02'), 'in', ['宏愿人生']), condition('hy3', paymentTerm, 'eq', 3)], factor: 1 / 3, label: '宏愿人生3年期按3:1折算' },
    ],
  })];
  scheme.basic.note = '两类产品的5年期及以上业务全额计入，3年期按产品分别折算。全案保费目标500万元，预计27.66万元为发文业务推动总额。';
  scheme.rewards = [reward('commission', '个人期交奖励', { mode: 'fixed', output: rate(0.04, 'BASE') }, {
    settlementMonthEligibility: group('pay-active', [condition('still-active', d('D05-08'), 'eq', '在职')], 'and', '兑现时仍在职'),
  })];
  scheme.settlement.channels = ['佣金加款'];
  setPolicy(scheme, { basis: '承保日', excludeCooling: true, excludeSelf: true, excludeMutual: true });
  pending(scheme, 'measures.BASE', '核对产品的其他缴费期及新增准入产品是否参与。原文明确3年和5年以上，直销单与跨月才出犹豫期的保单排除规则需依据业务清单核定。');
  return scheme;
}

function innerMongoliaOpening(): Scheme {
  const scheme = draft({
    key: 'NM-02', name: '呼和浩特银代2025年9月·月初开单方案', scope: ['NM-HH', '银代'], category: 'BD-02',
    dates: ['2025-09-01', '2025-09-07'], file: '关于呼市银代渠道2025年9月竞赛方案明细.doc',
  });
  scheme.basic.undertake = '02';
  scheme.basic.parentDoc = { title: '' };
  scheme.participants.scopes.push({ id: 'area', relation: 'ownTeam', level: '营业区' });
  scheme.participants.eligibility = group('staff', [condition('active', d('D05-08'), 'eq', '在职')], 'and', '营业区内在职人员');
  scheme.measures = [
    measure('FYP', 'IDX-01', '元'),
    measure('AREA-DIV', 'IDX-01', '元', { scopeId: 'area', source: { indicatorId: 'IDX-01', slices: { 险种类型: '分红险' } } }),
    measure('AREA-OPEN', 'IDX-47', '%', { scopeId: 'area', aggregate: 'ratio', dataStatus: 'import' }),
  ];
  target(scheme, 'FYP', '保费目标', 1_000_000, '元');
  scheme.rewards = [reward('opening', '营业区达标后的个人期交奖励', {
    mode: 'conditional', pick: 'highest',
    rows: [
      { id: 'both', label: '两个条件均达到', condition: group('and-qualify', [
        condition('and-fyp', m('AREA-DIV'), 'gte', 200_000),
        condition('and-rate', m('AREA-OPEN'), 'gte', 70),
      ]), output: rate(0.01, 'FYP') },
      { id: 'either', label: '达成任一条件', condition: group('or-qualify', [
        condition('or-fyp', m('AREA-DIV'), 'gte', 200_000),
        condition('or-rate', m('AREA-OPEN'), 'gte', 70),
      ], 'or'), output: rate(0.005, 'FYP') },
    ],
  }, {
    settlementMonthEligibility: group('pay-active', [condition('still-active', d('D05-08'), 'eq', '在职')], 'and', '兑现时仍在职'),
  })];
  scheme.settlement.channels = ['佣金加款'];
  setPolicy(scheme, { basis: '承保日', excludeCooling: true, excludeSelf: true, excludeMutual: true });
  pending(scheme, 'measures.AREA-OPEN', '此处活动率按开单标准期交不低于3,000元核定，取营业区核定值。请确认3,000元按单件或个人累计判断及分母口径。', 'data');
  pending(scheme, 'basic.parentDoc', '来源文件确认由分公司政策转化，上级发文名称和文号待补。', 'source');
  pending(scheme, 'measures.FYP', '直销件及跨月才出犹豫期保单排除需结合来源清单核定。');
  return scheme;
}

function innerMongoliaNewcomer(): Scheme {
  const scheme = draft({
    key: 'NM-03', name: '呼和浩特2026年三季度·签约新人奖励', scope: ['NM-HH', '个险'], category: 'ZD-02',
    dates: ['2026-07-01', '2026-09-30'], file: '方案台账(主++子方案罗列实际)-内蒙古20250101-20260630.xlsx',
    sourceTitle: '2026年三季度组织发展方案（子方案编号7.1、7.2、7.13）',
  });
  scheme.participants.eligibility = group('new-signed', [
    condition('sign-date', d('D05-03'), 'between', ['2026-07-01', '2026-09-30']),
  ], 'and', '三季度签约新人');
  scheme.measures = [
    measure('MEETING', 'IDX-30', '%', { aggregate: 'avg' }),
    measure('VISIT', 'IDX-28', '次', { dataStatus: 'import' }),
    measure('TRAINED', 'IDX-20', '人', { aggregate: 'countDistinct', dataStatus: 'import' }),
  ];
  const monthlyCheck = group('monthly-check', [
    condition('attendance', m('MEETING'), 'gte', 80), condition('visits', m('VISIT'), 'gte', 15),
  ], 'and', '本考核月参会率不低于80%，拜访不少于15次');
  scheme.rewards = [
    reward('training', '岗前及衔接培训津贴', { mode: 'fixed', output: amount(500) }, {
      period: { mode: 'relative', anchorDimensionId: 'D05-03', rule: '签约自然月', offset: { from: 0, to: 0, unit: 'month' } },
      eligibility: [group('training-qualification', [condition('trained', m('TRAINED'), 'gte', 1)], 'and', '岗前结项且衔接培训不少于10天（核定名单）')],
    }),
    reward('monthly', '首两考核月津贴', { mode: 'fixed', output: amount(1000) }, {
      periodic: { periods: { mode: 'relative', anchorDimensionId: 'D05-03', count: 2, unit: 'month' } },
      eligibility: [monthlyCheck],
    }),
  ];
  scheme.settlement.channels = ['佣金加款'];
  pending(scheme, 'rewards.training.eligibility', '结训人数取核定名单，本人须岗前培训结项且衔接培训不少于10天，并在培训对应自然月签约。', 'data');
  pending(scheme, 'rewards.monthly.period', '台账未说明首个考核月起止算法和再入司人员是否纳入。', 'source');
  pending(scheme, 'basic.budgetAmount', '台账按三条子记录登记预计投入，待核对是否可作为此政策预算及超额处理方式。', 'source');
  return scheme;
}

function headquartersLongTerm(): Scheme {
  const scheme = draft({
    key: 'HQ-01', name: '总部收展2025年二季度·长年期推动政策', scope: ['HQ', '收展'], category: 'BD-01',
    dates: ['2025-04-01', '2025-06-30'], file: '关于印发《收展渠道2025年二季度长年期推动政策》的通知.docx',
  });
  scheme.participants.objectType = 'org';
  scheme.participants.orgLevel = '分公司';
  const payTerm = d('D04-05');
  scheme.measures = [
    measure('LONG', 'IDX-01', '元', { filters: [condition('long-term', payTerm, 'gte', 10)] }),
    measure('DIV5', 'IDX-01', '元', {
      source: { indicatorId: 'IDX-01', slices: { 险种类型: '分红险' } },
      filters: [condition('term-five', payTerm, 'eq', 5)],
    }),
    measure('ACHIEVE', 'IDX-39', '%', { aggregate: 'ratio', dataStatus: 'import' }),
  ];
  target(scheme, 'LONG', '全系统十年期及以上期交目标（发文附表）', 206_090_000, '元');
  scheme.basic.budgetAmount = 3_000_000;
  scheme.basic.milestones = [
    { id: 'sign-by', name: '客户签收截止', kind: 'deadline', end: '2025-07-05' },
    { id: 'receipt-by', name: '回单录入截止', kind: 'deadline', end: '2025-07-19' },
  ];
  scheme.basic.note = '机构目标采用发文附表，按分公司年度分红险目标×35%下达。目标达成率分子和费用基数均纳入五年期分红险期交保费的50%。';
  scheme.rewards = [reward('support', '达到分公司目标后给予费用支持', {
    mode: 'formula', expression: '', tree: {
      kind: 'binary', op: 'multiply',
      left: {
        kind: 'binary', op: 'add', left: { kind: 'field', ref: m('LONG') },
        right: {
          kind: 'binary', op: 'multiply', left: { kind: 'field', ref: m('DIV5') },
          right: { kind: 'number', value: 50, unit: '比例' },
        },
      },
      right: { kind: 'number', value: 3, unit: '比例' },
    },
  }, {
    eligibility: [group('achieved', [condition('goal', m('ACHIEVE'), 'gte', 100)], 'and', '分公司期交达成率不低于100%')],
  })];
  scheme.settlement.channels = ['预算划拨'];
  scheme.settlement.schemeCap = { enabled: true, base: 'budget', overflow: 'prorate' };
  setPolicy(scheme, { basis: '承保日', excludeCooling: true, signNode: 'sign-by', receiptNode: 'receipt-by' });
  pending(scheme, 'measures.ACHIEVE', '须按发文附表绑定35家机构各自目标，达成率由对应的核定值提供。两类业务均须在方案期内预收并承保，预收时间需随供数校核。', 'data');
  return scheme;
}

function headquartersBank(): Scheme {
  const scheme = draft({
    key: 'HQ-02', name: '总部银行2025年1月·单张保单加点支持', scope: ['HQ', '银代'], category: 'BD-01',
    dates: ['2025-01-01', '2025-01-31'], file: '附件：银行业务2025年一月份业务支持政策.docx',
  });
  scheme.participants.objectType = 'org';
  scheme.participants.orgLevel = '分公司';
  scheme.measures = [
    measure('POLICY', 'IDX-64', '元'),
    measure('PROGRESS', 'IDX-39', '%', { aggregate: 'ratio', dataStatus: 'import' }),
    measure('GROWTH', 'IDX-45', '元', { dataStatus: 'import' }),
  ];
  scheme.rewards = [reward('single-policy', '单张保单期交加点', {
    mode: 'tier', keys: [m('POLICY')], method: 'highest', rows: [
      { id: 'tier-50', ranges: [{ min: 500_000, max: 1_000_000, bounds: '[)' }], output: rate(0.01, 'POLICY') },
      { id: 'tier-100', ranges: [{ min: 1_000_000, bounds: '[)' }], output: rate(0.02, 'POLICY') },
    ],
  }, {
    calculationGrain: 'policy',
    controls: [{
      id: 'org-coefficient', type: 'coefficient', phase: 'objectTotal', label: '同时未达增长和进度要求按70%计发', value: 0.7,
      when: group('not-achieved', [
        condition('no-growth', m('GROWTH'), 'lte', 0), condition('low-progress', m('PROGRESS'), 'lt', 15),
      ]),
    }],
  })];
  scheme.settlement.channels = ['预算划拨'];
  setPolicy(scheme, { basis: '承保日', excludeCooling: true });
  pending(scheme, 'rewards.single-policy.controls', '正增长或年进度达15%即按100%发放。两个指标按分公司核定，系数作用于该机构汇总金额。兑现前需核对机构汇总与划拨口径。');
  pending(scheme, 'measures.POLICY', '政策限定银行业务，排除财富业务、直销及已撤保保单。财富和直销需由供数侧标记。', 'data');
  return scheme;
}

function headquartersStructure(): Scheme {
  const scheme = draft({
    key: 'HQ-03', name: '总部银保四级机构建设·架构新增奖', scope: ['HQ', '银代'], category: 'ZD-04',
    dates: ['2025-09-01', '2026-12-31'], file: '关于印发《四级机构银保建设试点机构费用支持方案》的通知 (1).docx',
  });
  scheme.basic.budgetAmount = 4_250_000;
  scheme.basic.note = '试点含财富。试点四级机构须在2025年6月30日前首年期交保费低于2,000万元，期间内内培或外引营业区总监（营业部经理）并完成1+5架构。达标机构奖励归属所在分公司。';
  scheme.participants.objectType = 'org';
  scheme.participants.orgLevel = '分公司';
  scheme.participants.scopes.push({ id: 'pilot', relation: 'subOrg', level: '支公司', memberListName: '已核定达标的四级试点机构及归属清单' });
  scheme.measures = [
    measure('BASE-FYP', 'IDX-01', '元', { scopeId: 'pilot', period: { mode: 'fixed', start: '2025-01-01', end: '2025-06-30' } }),
    measure('CONT', 'IDX-34', '%', { scopeId: 'pilot', aggregate: 'ratio', dataStatus: 'import', source: { indicatorId: 'IDX-34', slices: { 继续率: '13个月继续率' } } }),
  ];
  scheme.rewards = [reward('structure', '达标四级试点机构每个5万元', { mode: 'fixed', output: amount(50_000) }, {
    calculationGrain: 'subOrg', calculationScopeId: 'pilot',
    eligibility: [group('baseline', [condition('low-fyp', m('BASE-FYP'), 'lt', 20_000_000)])],
    controls: [{
      id: 'persistency', type: 'coefficient', label: '13个月继续率回算', keyRef: m('CONT'),
      table: [
        { range: { max: 80, bounds: '()' }, factor: 0 },
        { range: { min: 80, max: 90, bounds: '[)' }, factor: 0.8 },
        { range: { min: 90, bounds: '[)' }, factor: 1 },
      ],
    }],
  })];
  scheme.settlement.channels = ['预算划拨'];
  scheme.settlement.schemeCap = {
    enabled: true, base: 'budget', overflow: 'truncate',
    firstCome: { orderBasis: '', tieBreak: '', remainder: null },
  };
  scheme.settlement.crossSchemePolicy = 'specified';
  scheme.settlement.crossScheme = [{ schemeName: '银保渠道2025年“强部优组”队伍支持政策', relation: 'exclusive', note: '与相关奖项不可兼得，具体奖项和系统方案关联待确认。' }];
  scheme.settlement.clawbacks = [
    { id: 'cont', trigger: '试点机构13个月继续率低于80%', action: '全额追回', note: '未划拨部分不予划拨。' },
    { id: 'compliance', trigger: '违规/套利', action: '全额追回', note: '未划拨部分不予划拨。' },
  ];
  pending(scheme, 'participants.scopes', '试点、内培或外引总监及1+5架构按渠道管理及预警支持系统核定清单导入，核对四级机构与分公司的归属和一机构多次达标处理。', 'data');
  pending(scheme, 'settlement.schemeCap', '原文明确425万元封顶、先到先得，排序依据、同序和尾笔处置待补。');
  pending(scheme, 'measures.CONT', '2026年开始银保建设的试点使用2027年13个月继续率回算。兑现按季度核定，继续率在回算时取值。');
  return scheme;
}

function hohhotDaxin(): Scheme {
  const dates: NewCase['dates'] = ['2026-06-01', '2026-06-30'];
  const scheme = draft({
    key: 'NM-04', name: '呼和浩特收展2026年6月·达鑫专项奖励', scope: ['NM-HH', '收展'], category: 'BD-01',
    dates, file: '附件3：呼和浩特中心支公司收展部2026年6月全月方案.docx',
    sourceTitle: '呼和浩特中支收展部2026年6月全月方案 · 业务推动支持方案',
  });
  // 内蒙古台账中的三个档位子方案，保费目标与预计投入分别归集。
  scheme.basic.budgetAmount = 44_000;
  scheme.basic.note = '预计投入及目标汇总自原台账子方案 137.15–137.17。';
  scheme.participants.population = { mode: 'list', listName: '收展渠道代理制营销员核定名单', dataStatus: 'import' };
  scheme.participants.eligibility = group('staff', [condition('active', d('D05-08'), 'eq', '在职')], 'and', '方案当月在职');
  scheme.measures = [
    measure('FYC', 'IDX-05', '元', { source: { indicatorId: 'IDX-05', slices: { 主附险: '主险' } } }),
    measure('CONT', 'IDX-34', '%', { aggregate: 'ratio', dataStatus: 'import' }),
    measure('FYP', 'IDX-01', '元'),
  ];
  target(scheme, 'FYP', '首年期交保费', 856_250, '元');
  scheme.rewards = [reward('daxin', '达鑫专项奖励', {
    mode: 'tier', method: 'highest', keys: [m('FYC')],
    rows: [
      { id: 'tier-2100', ranges: [{ min: 2100, max: 4200, bounds: '[)' }], output: amount(1000) },
      { id: 'tier-4200', ranges: [{ min: 4200, max: 7000, bounds: '[)' }], output: amount(2000) },
      { id: 'tier-7000', ranges: [{ min: 7000, max: null, bounds: '[)' }], output: amount(3000) },
    ],
  }, {
    eligibility: [group('continuation', [condition('continuation-minimum', m('CONT'), 'gte', 88)], 'and', '达成月自有业务继续率不低于88%')],
    settlementMonthEligibility: group('pay-active', [condition('payout-active', d('D05-08'), 'eq', '在职')], 'and', '兑现月仍在职'),
  })];
  setPolicy(scheme, {
    basis: '预收日',
    dates: [condition('underwriting-month', d('D04-08'), 'between', dates)],
    visitOk: true, excludeCooling: true, excludeSelf: true, excludeMutual: true, excludeSplit: true,
  });
  scheme.settlement.channels = ['佣金加款'];
  scheme.settlement.crossSchemePolicy = 'allBoth';
  scheme.settlement.method = 'semi';
  scheme.settlement.schemeCap = { enabled: true, base: 'budget', overflow: 'warn' };
  pending(scheme, 'participants.population', '按发文核验方案月及兑现月在职、参训率不低于60%和低继续率人员剔除。参训率与参会率按经过核定的人员及批次清单取数。', 'data');
  pending(scheme, 'measures.CONT', '继续率须对应达成月自有业务。向供数方确认分子、分母及保单范围，试用按核定值输入。', 'data');
  pending(scheme, 'settlement', '本方案按半自动兑现、超预算仅预警办理。兑现前核对兑现凭证、计税及追扣依据。', 'business');
  return scheme;
}

function registerReviewDrafts(world: World, cases: Scheme[], now: string) {
  const context = { w: world, user: reviewer, now };
  for (const scheme of cases) {
    if (world.schemes.some((existing) => existing.id === scheme.id)) continue;
    scheme.updatedAt = now;
    scheme.updatedBy = reviewer.name;
    ensureScopes(scheme);
    world.schemes.push(scheme);
    const { name, orgId, channel, periodStart, periodEnd } = scheme.basic;
    const masterId = `M-${scheme.id.slice(2)}`;
    if (!world.lc.masters.some((existing) => existing.id === masterId)) {
      createMaster(context, { id: masterId, name, orgId, channel, periodStart: periodStart!, periodEnd: periodEnd!, goal: '' });
    }
    attachScheme(context, scheme.id, masterId);
  }
}

/** 新增同批试用样例，既有浏览器可单独补入这一份。 */
export function addDaxinReviewDraft(world: World, now: string) {
  registerReviewDrafts(world, [hohhotDaxin()], now);
}

/** Add independent, editable review drafts using the normal plan and lifecycle records. */
export function addHistoricalReviewDrafts(world: World, seed: World, now: string) {
  registerReviewDrafts(world, [
    cloneCase(seed, 'S-ZJ-02', 'ZJ-01'), zhejiangRanking(), cloneCase(seed, 'S-ZJ-12', 'ZJ-03'),
    cloneCase(seed, 'S-HB-01', 'HB-01'), cloneCase(seed, 'S-HB-41', 'HB-02'), cloneCase(seed, 'S-HB-43', 'HB-03'),
    innerMongoliaMonthly(), innerMongoliaOpening(), innerMongoliaNewcomer(),
    headquartersLongTerm(), headquartersBank(), headquartersStructure(),
  ], now);
  addDaxinReviewDraft(world, now);
}
