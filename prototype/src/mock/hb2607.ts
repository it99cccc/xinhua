/**
 * 湖北分公司营销渠道2026年7月组织发展方案（OA 文字稿 0804）
 * 发文共九部分：一至八为八项奖励，各自作为一个子方案独立配置；九“方案说明”为共用条款，登记为主方案通用规则（hb2607MasterRules），各子方案继承。
 * 全部子方案挂在主方案 M-HB-2607A 下，状态为草稿。发文未载明的内容留空，并登记为待明确事项。
 */
import type { Condition, ConditionGroup, FieldRef, Measure, MeasureSource, Output, ParamValue, RewardItem, Scheme } from '@/types/scheme';
import type { Milestone, PolicyRule } from '@/types/scheme';
import type { Master, MasterRules } from '@/types/lifecycle';
import { type PersonPreset as PersonRule, applyPerson, applyPolicy, attendanceSplit, ensureScopes, policyApplies, setDeadlineFor, setObjectConditions } from '@/utils/fixedRules';
import { emptyRules } from '@/utils/masterRules';

let seq = 0;
const uid = (p: string) => `${p}7${++seq}`;
const P = (v: number | null): ParamValue => ({ kind: 'single', value: v });
const D = (id: string): FieldRef => ({ kind: 'dimension', dimensionId: id });
const M = (id: string): FieldRef => ({ kind: 'measure', measureId: id });
const PER = (stat: 'periodIndex' | 'achieveSeq' | 'consecutive' | 'achievedBefore' | 'firstAchieved'): FieldRef => ({ kind: 'period', stat });
const C = (field: FieldRef, op: Condition['op'], value?: unknown, bounds?: Condition['bounds']): Condition => ({ id: uid('c'), field, op, value, bounds });
const G = (logic: 'and' | 'or', items: ConditionGroup['items'], extra: Partial<ConditionGroup> = {}): ConditionGroup => ({ id: uid('g'), logic, items, ...extra });
const amt = (v: number | null): Output => ({ type: 'amount', value: P(v) });
const IND = (indicatorId: string, slices: Record<string, string> = {}, params?: MeasureSource['params']): MeasureSource => ({ indicatorId, slices, ...(params ? { params } : {}) });
const BASIS = (v: '承保日' | '预收日' | '交易日' | '节点日'): Condition => C(D('D04-27'), 'eq', v);
const FLAGS = { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false };

export const HB2607_MASTER = 'M-HB-2607A';
const UPDATED = { updatedAt: '2026-11-28 14:30', updatedBy: '张晓（湖北分公司个险销售部）' };
const source = { title: '关于下发湖北分公司营销渠道2026年7月组织发展方案的通知', issueDate: '2026-07-03', attachments: [{ name: '湖北分公司营销渠道2026年7月组织发展方案文字稿（OA）0804.docx' }] };

const HB_ORG: Record<string, string> = {
  武汉: 'HB-01', 襄阳: 'HB-02', 孝感: 'HB-03', 宜昌: 'HB-04', 荆州: 'HB-05', 十堰: 'HB-06', 潜江: 'HB-07',
  黄石: 'HB-08', 黄冈: 'HB-09', 恩施: 'HB-10', 咸宁: 'HB-11', 随州: 'HB-12', 荆门: 'HB-13',
};
const byOrg = (v: Record<string, number | null>): ParamValue => ({ kind: 'byOrg', defaultValue: null, rows: Object.entries(HB_ORG).map(([n, orgId]) => ({ orgId, value: v[n] ?? null })) });
/** 发文“2026年7月组织发展目标”表（7月新增转正） */
const ZZ_TARGET = { 武汉: 24, 襄阳: 14, 孝感: 14, 十堰: 11, 潜江: 11, 宜昌: 11, 荆州: 11, 黄石: 8, 黄冈: 6, 恩施: 5, 咸宁: 3, 荆门: 3, 随州: 3 };
/** 发文“五、组发启动支持费用”表（元） */
const LAUNCH_FEE = { 武汉: 20000, 襄阳: 20000, 孝感: 20000, 宜昌: 20000, 荆州: 20000, 十堰: 20000, 潜江: 20000, 黄石: 20000, 黄冈: 10000, 恩施: 10000, 荆门: 10000, 随州: 10000, 咸宁: 10000 };

/* ---------------- 共用条款（发文“九、方案说明”及各方案备注） ---------------- */

/** 方案目标：7月新增转正（分中支下达） */
const target = (): Scheme['basic']['targets'] => [{ id: 't1', label: '7月新增转正', measureId: 'TGT', unit: '人', value: byOrg(ZZ_TARGET) }];
const tgtMeasure = (): Measure => ({ id: 'TGT', source: IND('IDX-10'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-31' }, scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' });
/** 业务口径：当月及以前承保（承保日）、回访成功；FYC、绩优人力另须剔除犹豫期撤单；拆单件不计入 */
const policyFilters = (): Condition[] => [BASIS('承保日'), C(D('D04-11'), 'in', ['回访成功'])];
const validFilters = (): Condition[] => [...policyFilters(), C(D('D04-12'), 'isTrue')];
/** 出勤率（个人）：与基本法口径一致 */
const attMeasure = (): Measure => ({ id: 'ATT', source: IND('IDX-66'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' });
/** 兑现前提：新人出勤率≥60%，非新人自然月出勤率≥40%（有13个月继续率之后为非新人） */
const attPremise = (label = '兑现前提：出勤率'): ConditionGroup => G('or', [
  G('and', [C(D('NEW-01'), 'isTrue'), C(M('ATT'), 'gte', 60)], { label: '新人' }),
  G('and', [C(D('NEW-01'), 'isFalse'), C(M('ATT'), 'gte', 40)], { label: '非新人（自然月）' }),
], { label });
const newAttPremise = (): ConditionGroup => G('and', [C(M('ATT'), 'gte', 60)], { label: '兑现前提：新人出勤率≥60%' });
/** 方案 FYC：健康险主险按70%计入，非健康险按100%计入 */
const healthConv = (): Measure['conversions'] => [{ label: '健康险主险按70%计入（非健康险按100%计入）', condition: [C(D('D04-03'), 'in', [])], factor: 0.7 }];
/** 新人转正：达成基本法考核转正，且8月10日前承保折后FYC≥3500元且新契约件≥2，或承保新契约件≥10 */
const zzMeasures = (): Measure[] => [
  { id: 'ZZ', source: IND('IDX-10'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-08-10' }, scopeId: 'directRecruit', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
  { id: 'ZFYC', source: IND('IDX-05', { 计价口径: '折后' }), filters: validFilters(), period: { mode: 'fixed', start: '2026-07-01', end: '2026-08-10' }, scopeId: 'directRecruit', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped', conversions: healthConv() },
  { id: 'ZCNT', source: IND('IDX-08'), filters: policyFilters(), period: { mode: 'fixed', start: '2026-07-01', end: '2026-08-10' }, scopeId: 'directRecruit', aggregate: 'count', unitLabel: '件', dataStatus: 'mapped' },
];
const zzCondition = (label: string): ConditionGroup => G('and', [
  C(M('ZZ'), 'gte', 1),
  G('or', [
    G('and', [C(M('ZFYC'), 'gte', 3500), C(M('ZCNT'), 'gte', 2)], { label: '折后FYC≥3500元且新契约件≥2' }),
    G('and', [C(M('ZCNT'), 'gte', 10)], { label: '新契约件≥10' }),
  ], { label: '8月10日前承保业绩' }),
], { label });
const firstSign = (): Condition => C(D('D05-09'), 'in', ['首次入司']);
const firstMonth = () => [
  { label: '1–15日签约', anchorDayFrom: 1, anchorDayTo: 15, endOffsetMonths: 0 },
  { label: '16日及以后签约', anchorDayFrom: 16, anchorDayTo: 31, endOffsetMonths: 1 },
];
/** 兑现要求：未解约为前提；“三假”“五虚”追回方案所得 */
const clawbacks = (): Scheme['settlement']['clawbacks'] => [
  { id: 'cb1', trigger: '离职/解约', action: '未兑现部分不予兑现', note: '发文：兑现时以营销员未解约为前提' },
  { id: 'cb2', trigger: '违规/套利', action: '全额追回', note: '发文：严防“三假”“五虚”问题，一经发现追回方案所得' },
];
const orgClawbacks = (): Scheme['settlement']['clawbacks'] => [
  { id: 'cb1', trigger: '违规/套利', action: '全额追回', note: '发文：严防“三假”“五虚”问题，一经发现追回方案所得' },
];
const INTERPRETATION = '方案以 OA 正式文件为准，由湖北分公司组织发展部负责解释和修订';
const EVIDENCE_NOTE = '由中支统一收集每场活动的凭证（活动签到表及带日期水印照片），并按分公司模板填报经组发负责人、中支总签字确认的活动汇总表';
const QUALITY_NOTE = '方案兑现须遵循《关于进一步明确激励方案中纳入续收指标达成要求的通知》（新保鄂办〔2018〕144号）、《湖北分公司营销渠道方案管理实施细则（2025版）》（新保鄂发〔2025〕130号）等品质管理要求。';
const settlement = (over: Partial<Scheme['settlement']> = {}): Scheme['settlement'] => ({
  method: 'auto', channels: ['佣金加款'], tax: '合并佣金计税', taxConfirmed: true, evidence: [],
  schemeCap: { enabled: false, base: 'budget', overflow: null },
  relations: [], crossSchemePolicy: 'allBoth', crossScheme: [], clawbacks: clawbacks(), interpretation: INTERPRETATION,
  ...over,
});
const basic = (name: string, subCategory: string, periodStart: string, periodEnd: string, note: string, over: Partial<Scheme['basic']> = {}): Scheme['basic'] => ({
  name, category: 'ZD', subCategory, channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
  filing: { status: null, date: null },
  periodStart, periodEnd, milestones: [],
  budgetSubject: subCategory === 'ZD-03' ? '12600030 内部晋升组织发展' : '12600010 新增组织发展', budgetAmount: null,
  targets: target(), orgBasis: 'latest', note,
  ...over,
});
const scheme = (id: string, b: Scheme['basic'], participants: Scheme['participants'], measures: Measure[], rewards: RewardItem[], st: Scheme['settlement'], pending: Scheme['pending']): Scheme => ({
  id, code: '', source, status: 'draft', version: 1, ...UPDATED,
  basic: b, participants, measures, rewards, settlement: st, pending,
});
const budgetNote = (id = 'pb'): Scheme['pending'][number] => ({ id, path: 'basic.budgetAmount', kind: 'source', text: '发文未列示本项费用预算，请按测算结果填写预算金额。' });

export const hb2607Schemes: Scheme[] = [
  /* ---------------- 一、新人学习津贴 ---------------- */
  scheme('S-HB-41',
    basic('2026年7月组织发展·新人学习津贴', 'ZD-02', '2026-07-01', '2026-07-31', '新人活动不限形式（含职场活动、新人家宴等），须有序组织；带客人数可按多场活动累计计算。'),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-03'), 'between', ['2026-07-01', '2026-07-31'], '[]'), firstSign()], { label: '方案期间内首次签约新人（不含再次签约人员）' }) },
    [
      attMeasure(),
      { id: 'GUEST', source: IND('IDX-26'), filters: [], scopeId: 'self', aggregate: 'sum', unitLabel: '人', dataStatus: 'import' },
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '新人学习津贴', flags: FLAGS,
      period: { mode: 'relative', anchorDimensionId: 'D05-03', rule: '首个考核月', segments: firstMonth() },
      eligibility: [
        G('and', [C(M('ATT'), 'gte', 80), C(M('GUEST'), 'gte', 3)], { label: '达标条件：首个考核月出勤率≥80%且新人活动带客≥3人' }),
        newAttPremise(),
      ],
      standard: { mode: 'tier', keys: [D('D05-05')], method: 'highest', rows: [
        { id: 't1', ranges: [{ min: null, max: 45, bounds: '(]' }], output: amt(2000) },
        { id: 't2', ranges: [{ min: 45, max: null, bounds: '()' }], output: amt(1000) },
      ] },
      controls: [{ id: 'x1', type: 'quota', byOrg: byOrg({}), order: 'firstCome' }],
    }],
    settlement({
      method: 'semi', evidence: ['签到表', '现场照片', '活动汇总表'], evidenceNote: EVIDENCE_NOTE,
      crossSchemePolicy: 'specified',
      crossScheme: [{ schemeName: '同期其他活动类方案', relation: 'exclusive', note: '发文：本方案不与其他活动方案重复计算，即一次活动仅可计入一个方案' }],
    }),
    [
      budgetNote(),
      { id: 'p1', path: 'rewards.r1.controls', kind: 'source', text: '中支名额按“4月转正人数+5月转正人数+6月转正人数+6月剩余名额（全省二次分配）”确定，发文同时表述为“按各机构5月及6月新增转正人数分配”，两种口径不一致，且未列示各中支名额数，请组织发展部提供名额表。' },
      { id: 'p2', path: 'rewards.r1.standard', kind: 'definition', text: '年龄分档（45岁以下（含）2000元、45岁以上（不含）1000元）的年龄计算时点（签约日或首个考核月末）发文未载明。' },
      { id: 'p3', path: 'measures.GUEST', kind: 'definition', text: '带客人数按多场活动累计计算；同一客户参加多场活动是否重复计数，发文未载明。' },
    ]),

  /* ---------------- 二、新人三鑫津贴 ---------------- */
  scheme('S-HB-42',
    basic('2026年7月组织发展·新人三鑫津贴', 'ZD-02', '2026-07-01', '2026-07-31', '出勤以新时代数据为准；健康险分类以发文附件4《险种分类明细》为准，如有新健康险产品上市则以系统定义为准。'),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-03'), 'between', ['2026-07-01', '2026-07-31'], '[]'), firstSign()], { label: '方案期间内首次签约新人（不含再次签约人员）' }) },
    [
      { id: 'FYC', source: IND('IDX-05'), filters: validFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped', conversions: healthConv() },
      attMeasure(),
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '新人三鑫津贴', flags: FLAGS,
      period: { mode: 'scheme' },
      periodic: {
        periods: { mode: 'relative', anchorDimensionId: 'D05-03', count: 3, unit: 'month', firstSegments: firstMonth() },
        achievement: G('and', [C(M('FYC'), 'gte', 3000)], { label: '本期达鑫（FYC≥3000元）' }),
      },
      eligibility: [G('and', [C(M('ATT'), 'gte', 60)], { label: '兑现前提：新人出勤率≥60%（每期判定）' })],
      standard: { mode: 'conditional', pick: 'highest', rows: [
        { id: 'c1', label: '首个考核月：出勤率≥80%且FYC≥3000元', condition: G('and', [C(PER('periodIndex'), 'eq', 1), C(M('ATT'), 'gte', 80), C(M('FYC'), 'gte', 3000)]), output: amt(1000) },
        { id: 'c2', label: '第2–3个考核月：以首月达鑫为前提，第二次达鑫', condition: G('and', [C(PER('periodIndex'), 'between', [2, 3], '[]'), C(PER('firstAchieved'), 'isTrue'), C(PER('achieveSeq'), 'eq', 2)]), output: amt(1000) },
        { id: 'c3', label: '第2–3个考核月：以首月达鑫为前提，第三次达鑫', condition: G('and', [C(PER('periodIndex'), 'between', [2, 3], '[]'), C(PER('firstAchieved'), 'isTrue'), C(PER('achieveSeq'), 'eq', 3)]), output: amt(2000) },
      ] },
      controls: [],
    }],
    settlement(),
    [
      budgetNote(),
      { id: 'p1', path: 'basic.targets', kind: 'source', text: '发文“7月组织发展目标”表分中支目标合计124人，与全省目标120人不一致；方案目标按分中支目标登记，请组织发展部明确。' },
      { id: 'p2', path: 'measures.FYC', kind: 'definition', text: '发文规定“健康险主险70%计入、非健康险100%计入”，健康险附加险的计入比例未载明。' },
    ]),

  /* ---------------- 三、7月推荐人政策（延长政策） ---------------- */
  scheme('S-HB-43',
    basic('2026年7月组织发展·推荐人政策（延长政策）', 'ZD-01', '2026-07-01', '2026-08-10', '新增新人可享受本方案（新人作为推荐人亦可参与）。' + QUALITY_NOTE),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-15'), 'eq', '个险'), C(D('D05-08'), 'eq', '在职'), C(D('NEW-03'), 'isFalse')], { label: '在册营销员；二季度低继续率人员不享受' }) },
    [
      { id: 'TRAIN', source: IND('IDX-20'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-31' }, scopeId: 'directRecruit', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
      ...zzMeasures(),
      attMeasure(),
      tgtMeasure(),
    ],
    [
      {
        id: 'r1', name: '新人结训辅导奖励', flags: FLAGS,
        period: { mode: 'scheme' },
        eligibility: [G('and', [C(M('TRAIN'), 'gte', 1)], { label: '被推荐新人参加7月新人岗前培训班且结训' }), attPremise()],
        // 每名结训的被推荐新人 400 元：直接增员中的结训人数 × 单价
        standard: { mode: 'fixed', output: { type: 'unitPrice', value: P(400), qty: M('TRAIN') } },
        controls: [],
      },
      {
        id: 'r2', name: '新人转正辅导奖励', flags: FLAGS,
        period: { mode: 'scheme' },
        eligibility: [G('and', [C(M('TRAIN'), 'gte', 1)], { label: '被推荐新人参加7月新人岗前培训班且结训' }), zzCondition('被推荐新人达成基本法转正'), attPremise()],
        // 每名转正的被推荐新人 500 元：直接增员中的转正人数 × 单价
        standard: { mode: 'fixed', output: { type: 'unitPrice', value: P(500), qty: M('ZZ') } },
        controls: [],
      },
    ],
    settlement({ relations: [{ a: 'r1', b: 'r2', relation: 'both' }] }),
    [
      budgetNote(),
      { id: 'p0', path: 'basic.periodStart', kind: 'source', text: '发文方案期间为7月1日至7月31日（推荐新人参加7月新人班），转正考核截止8月10日；方案期间按转正考核截止日登记为7月1日至8月10日，请确认。' },
      { id: 'p1', path: 'settlement.relations', kind: 'definition', text: '结训奖励（400元/人）与转正奖励（500元/人）按可同时享受配置（同一新人结训并转正合计900元），请组织发展部确认。' },
      { id: 'p2', path: 'measures.ZZ', kind: 'definition', text: '转正时限按结训日期分段：7月15日及以前结训的新人须在7月31日前转正，7月16日及以后结训的须在8月10日前转正；当前统一按8月10日前登记，分段时限在兑现核对时按结训名单校验。' },
      { id: 'p3', path: 'measures.ZFYC', kind: 'definition', text: '转正业绩条件中“折后FYC≥3500C”的折算口径按健康险70%、非健康险100%登记，请确认与基本法转正考核口径是否一致。' },
    ]),

  /* ---------------- 四、中支支持费用（708班专属） ---------------- */
  scheme('S-HB-44',
    basic('2026年7月组织发展·中支支持费用（708班）', 'ZD-01', '2026-07-01', '2026-07-08', '按中支7月8日新人班结训人数给予中支费用支持；新增新人可计入本方案。'),
    { objectType: 'org', orgLevel: '中支', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-29'), 'eq', '中支')], { label: '各中心支公司' }) },
    [
      { id: 'TRAIN708', source: IND('IDX-20'), filters: [firstSign()], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-08' }, scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '708班结训中支费用支持', flags: FLAGS,
      period: { mode: 'scheme' },
      eligibility: [G('and', [C(M('TRAIN708'), 'gte', 1)], { label: '708班成功结训新人≥1人' })],
      standard: { mode: 'fixed', output: { type: 'unitPrice', value: P(100), qty: M('TRAIN708') } },
      controls: [],
    }],
    settlement({ channels: ['预算划拨'], tax: '不涉及', clawbacks: orgClawbacks() }),
    [
      budgetNote(),
      { id: 'p1', path: 'settlement.redistribution', kind: 'source', text: '发文未载明中支支持费用的使用范围与二次分配规则。' },
      { id: 'p2', path: 'measures.TRAIN708', kind: 'definition', text: '发文载明“以业绩统计期新人出勤率≥60%为兑现前提”，对机构费用的适用方式未载明；当前未设该前提，请确认是否仅计入出勤率达标新人的结训人数。' },
    ]),

  /* ---------------- 五、组发启动支持费用 ---------------- */
  scheme('S-HB-45',
    basic('2026年7月组织发展·组发启动支持费用', 'ZD-01', '2026-07-01', '2026-07-31', '按中支组发启动参会情况给予费用支持；未达成参会条件的机构不获取费用。', { budgetAmount: 210000 }),
    { objectType: 'org', orgLevel: '中支', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-29'), 'eq', '中支')], { label: '各中心支公司' }) },
    [
      { id: 'LATT', source: IND('IDX-30'), filters: [C(D('D05-04'), 'in', ['A201（业务主任）', 'A202（高级业务主任）', 'A203（资深业务主任）', 'A301（营业部经理）', 'A302（高级营业部经理）', 'A303（资深营业部经理）'])], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
      { id: 'AATT', source: IND('IDX-30'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '组发启动费用支持', flags: FLAGS,
      period: { mode: 'scheme' },
      eligibility: [G('or', [C(M('LATT'), 'gte', 80), C(M('AATT'), 'gte', 20)], { label: '主管参会率≥80%或整体参会率≥20%' })],
      standard: { mode: 'fixed', output: { type: 'amount', value: byOrg(LAUNCH_FEE) } },
      controls: [],
    }],
    settlement({ channels: ['预算划拨'], tax: '不涉及', clawbacks: orgClawbacks(), schemeCap: { enabled: true, base: 'budget', overflow: 'warn' } }),
    [
      { id: 'p1', path: 'measures.LATT', kind: 'definition', text: '参会率对应的会议（组发启动会）场次与时间、主管的职级范围发文未载明，当前按方案期间内、业务主任及以上登记。' },
      { id: 'p2', path: 'settlement.redistribution', kind: 'source', text: '发文未载明组发启动费用的使用范围与二次分配规则。' },
    ]),

  /* ---------------- 六、7月增设方案：新人活动辅导奖 ---------------- */
  scheme('S-HB-46',
    basic('2026年7月组织发展·新人活动辅导奖', 'ZD-01', '2026-07-01', '2026-08-10', '7月增设方案；新增新人可享受本方案。新人活动不限形式（含职场活动、新人家宴等），须有序组织。' + QUALITY_NOTE),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-15'), 'eq', '个险'), C(D('D05-08'), 'eq', '在职'), C(D('NEW-03'), 'isFalse')], { label: '7月31日前结训新人的推荐人；二季度低继续率人员不享受' }) },
    [
      { id: 'TRAIN', source: IND('IDX-20'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-31' }, scopeId: 'directRecruit', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
      { id: 'ACT1', source: IND('IDX-27'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-31' }, scopeId: 'dr-early', aggregate: 'sum', unitLabel: '场', dataStatus: 'import' },
      { id: 'ACT2', source: IND('IDX-27'), filters: [], period: { mode: 'fixed', start: '2026-07-16', end: '2026-08-10' }, scopeId: 'dr-late', aggregate: 'sum', unitLabel: '场', dataStatus: 'import' },
      ...zzMeasures(),
      attMeasure(),
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '新人活动辅导奖', flags: FLAGS,
      period: { mode: 'scheme' },
      eligibility: [G('and', [C(M('TRAIN'), 'gte', 1)], { label: '被推荐新人7月31日前结训' }), zzCondition('被推荐新人首次达成基本法转正'), attPremise()],
      standard: { mode: 'conditional', pick: 'highest', rows: [
        { id: 'c1', label: '7月15日及以前签约：新人在7月31日及以前召开活动', condition: G('and', [C(M('ACT1'), 'gte', 1)]), output: amt(1000) },
        { id: 'c2', label: '7月16日至8月10日（含）签约：新人在7月16日至8月10日（含）召开活动', condition: G('and', [C(M('ACT2'), 'gte', 1)]), output: amt(1000) },
      ] },
      controls: [],
    }],
    settlement({ method: 'semi', evidence: ['签到表', '现场照片', '活动汇总表'], evidenceNote: EVIDENCE_NOTE }),
    [
      budgetNote(),
      { id: 'p1', path: 'participants.eligibility', kind: 'source', text: '方案对象为“7月31日前结训新人的推荐人”，而第二档适用7月16日至8月10日签约的新人，8月签约新人无法在7月31日前结训，两处表述需组织发展部明确。' },
      { id: 'p2', path: 'measures.ACT1', kind: 'definition', text: '新人召开活动以中支填报的活动汇总表为准，兑现前导入；活动的最低规模（如带客人数）发文未载明。' },
    ]),

  /* ---------------- 七、新人转正津贴（季度制定） ---------------- */
  scheme('S-HB-47',
    basic('2026年三季度组织发展·新人转正津贴', 'ZD-02', '2026-07-01', '2026-09-30', '季度制定方案。转正指试用营销员（A101）晋升为正式营销员（A103）；出勤以新时代数据为准；健康险分类以发文附件4《险种分类明细》为准。'),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-04'), 'in', ['A101（试用/降级营销员）']), C(D('D05-08'), 'eq', '在职'), firstSign()], { label: '首次签约的在职A101职级（不含再次签约人员）' }) },
    [
      { id: 'ZZ', source: IND('IDX-10', { 职级: 'A101（试用/降级营销员）' }), filters: [], scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
      { id: 'FYC', source: IND('IDX-05', { 计价口径: '折后' }), filters: validFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped', conversions: healthConv() },
      { id: 'FYCRAW', source: IND('IDX-05', { 计价口径: '折前' }), filters: validFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      { id: 'CNT', source: IND('IDX-08'), filters: policyFilters(), scopeId: 'self', aggregate: 'count', unitLabel: '件', dataStatus: 'mapped' },
      attMeasure(),
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '新人转正津贴（首鑫津贴）', flags: FLAGS,
      period: { mode: 'scheme' },
      periodic: { periods: { mode: 'calendar', unit: 'month' } },
      eligibility: [
        G('and', [
          C(M('ZZ'), 'gte', 1),
          G('or', [
            G('and', [C(M('FYC'), 'gte', 3500)], { label: '健康险FYC七折后FYC≥3500元' }),
            G('and', [C(M('CNT'), 'gte', 10), C(M('FYCRAW'), 'gte', 3500)], { label: '新契约件≥10件，FYC不打折≥3500元' }),
          ], { label: '转正业绩' }),
        ], { label: '三季度任意月首次达成基本法转正' }),
        newAttPremise(),
      ],
      standard: { mode: 'fixed', output: amt(1000) },
      controls: [{ id: 'x1', type: 'times', max: 1, window: '方案期间内（首次转正）' }],
    }],
    settlement(),
    [
      budgetNote(),
      { id: 'p1', path: 'measures.FYC', kind: 'definition', text: '首月数据统计按签约日分段（1–15日签约截止当月末，16日及以后签约截止次月末），与“三季度任意月首次转正”的逐月判定如何衔接，请业务部门明确。' },
    ]),

  /* ---------------- 八、准主任政策（季度制定） ---------------- */
  scheme('S-HB-48',
    basic('2026年三季度组织发展·准主任政策', 'ZD-03', '2026-07-01', '2026-09-30', '季度制定方案；统计截至9月30日，准业务经理最多可获取3次奖励，每月两档择高奖励。'),
    { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'list', listName: '选拔通过的准业务经理名单', dataStatus: 'import' }, eligibility: G('and', [C(D('NEW-03'), 'isFalse')], { label: '二季度低继续率人员不享受' }) },
    [
      { id: 'SELF', source: IND('IDX-05'), filters: validFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      { id: 'TEAMXIN', source: IND('IDX-13', {}, { threshold: 3000 }), filters: validFilters(), scopeId: 'team', aggregate: 'count', unitLabel: '人', dataStatus: 'mapped' },
      attMeasure(),
      tgtMeasure(),
    ],
    [{
      id: 'r1', name: '准主任月度奖励', flags: FLAGS,
      period: { mode: 'scheme' },
      periodic: {
        periods: { mode: 'calendar', unit: 'month' },
        achievement: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 1)], { label: '本期达成1+1达鑫' }),
        stopWhen: G('and', [C(PER('periodIndex'), 'gte', 3), C(PER('achievedBefore'), 'eq', 0)], { label: '7–8月均未达成1+1达鑫' }),
      },
      eligibility: [attPremise('兑现前提：出勤率（每期判定）')],
      standard: { mode: 'conditional', pick: 'highest', rows: [
        { id: 'c1', label: '当月本人含下辖人力达成1+1达鑫', condition: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 1)]), output: amt(1000) },
        { id: 'c2', label: '当月本人含下辖人力达成1+2及以上达鑫', condition: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 2)]), output: amt(2000) },
      ] },
      controls: [{ id: 'x1', type: 'times', max: 3, window: '方案期间内（统计截至9月30日）' }],
    }],
    settlement(),
    [
      budgetNote(),
      { id: 'p1', path: 'participants.population', kind: 'source', text: '发文未载明准业务经理的选拔标准及名单报送方式。' },
      { id: 'p2', path: 'measures.TEAMXIN', kind: 'definition', text: '“下辖人力”的范围（直辖组或所辖全部团队）发文未载明，当前按所辖全部团队、不含本人配置。' },
    ]),
];

/* ---------------- 固定区域：人员条件与保单筛选（发文“方案说明”共用条款） ---------------- */
/** 业务口径：当月及以前承保，次月5日（含）前客户签收，次月19日（含）前完成回单录入及审核且回访成功，未在犹豫期内退保；拆单件不计入 */
const policyOf = (health: boolean): PolicyRule => ({
  basis: '承保日', visitOk: true, excludeCooling: true, excludeSplit: true,
  signNode: 'ms-sign', receiptNode: 'ms-receipt',
  conversions: health ? [{ id: 'cv1', scope: ['健康险主险'], pct: 70, applyTo: ['FYC', '保费'] }] : [],
});
/** 时间安排：签收、回单截止按统计月滚动；培训班、考核期等统计期间登记为节点，由指标引用 */
const ROLLING: Milestone[] = [
  { id: 'ms-sign', name: '客户签收截止', kind: 'monthly', rule: { kind: 'monthly', monthOffset: 1, day: 5 } },
  { id: 'ms-receipt', name: '回单录入及审核截止', kind: 'monthly', rule: { kind: 'monthly', monthOffset: 1, day: 19 } },
];
const PERIOD_NODES: Record<string, { id: string; name: string }> = {
  '2026-07-01|2026-07-31': { id: 'ms-class', name: '7月新人班' },
  '2026-07-01|2026-08-10': { id: 'ms-zz', name: '转正考核期' },
  '2026-07-01|2026-07-08': { id: 'ms-708', name: '708班' },
  '2026-07-16|2026-08-10': { id: 'ms-act2', name: '7月16日后签约新人活动期' },
};
/** 出勤率门槛（新人≥60%、非新人≥40%）由主方案通用规则统一带入，各子方案不再分别配置 */
const ATT_BOTH = { newPct: 60, oldPct: 40 };
const FIXED: Record<string, { person?: PersonRule; policy?: PolicyRule }> = {
  'S-HB-41': { person: { sign: { mode: 'scheme' }, firstSignOnly: true } },
  'S-HB-42': { person: { sign: { mode: 'scheme' }, firstSignOnly: true }, policy: policyOf(true) },
  'S-HB-43': { person: { activeOnly: true, channel: true, excludeLowCont: true }, policy: policyOf(true) },
  'S-HB-46': { person: { activeOnly: true, channel: true, excludeLowCont: true }, policy: policyOf(true) },
  'S-HB-47': { person: { activeOnly: true, firstSignOnly: true, ranks: ['A101（试用/降级营销员）'] }, policy: policyOf(true) },
  'S-HB-48': { person: { excludeLowCont: true }, policy: policyOf(false) },
};
const POLICY_DIMS = new Set(['D04-27', 'D04-11', 'D04-12']);
hb2607Schemes.forEach((s) => {
  // 指标的指定日期统计期间 → 引用时间节点（与方案期间相同的改为跟随方案期间）
  s.measures.forEach((m) => {
    if (m.period?.mode !== 'fixed') return;
    const { start, end } = m.period;
    if (start === s.basic.periodStart && end === s.basic.periodEnd) { m.period = { mode: 'scheme' }; return; }
    const n = PERIOD_NODES[`${start}|${end}`] ?? { id: `ms-${start}-${end}`, name: '统计期间' };
    const name = m.id === 'TGT' ? '7月目标统计期' : n.name;
    const id = m.id === 'TGT' ? 'ms-tgt' : n.id;
    if (!s.basic.milestones.some((x) => x.id === id)) s.basic.milestones.push({ id, name, kind: 'range', start, end });
    m.period = { mode: 'milestone', milestoneId: id };
  });
  // 统计范围：推荐人按“直接增员”统计，被统计对象限首次签约新人（限制的是被统计的人员，不是对象本人）
  if (s.measures.some((m) => m.scopeId === 'directRecruit')) s.participants.scopes.push({ id: 'directRecruit', relation: 'directRecruit', members: [firstSign()] });
  if (s.id === 'S-HB-46') {
    s.participants.scopes.push(
      { id: 'dr-early', relation: 'directRecruit', members: [firstSign(), C(D('D05-03'), 'lte', '2026-07-15')] },
      { id: 'dr-late', relation: 'directRecruit', members: [firstSign(), C(D('D05-03'), 'between', ['2026-07-16', '2026-08-10'], '[]')] },
    );
  }
  ensureScopes(s);
  const f = FIXED[s.id];
  if (!f) return;
  if (f.policy) {
    s.basic.milestones.unshift(...structuredClone(ROLLING));
    s.policy = f.policy;
    s.measures.forEach((m) => {
      if (!policyApplies(m.source.indicatorId)) return;
      m.basis = 'inherit';
      m.filters = m.filters.filter((c) => !(c.field.kind === 'dimension' && POLICY_DIMS.has(c.field.dimensionId)));
      m.conversions = undefined;
    });
    applyPolicy(s);
  }
  if (f.person) {
    s.rewards.forEach((r) => { r.eligibility = r.eligibility.filter((g) => !(g.label ?? '').startsWith('兑现前提')); });
    s.participants.eligibility = { id: `${s.id}-pe`, logic: 'and', items: [] };
    applyPerson(s, f.person);
  }
});

/** 方案总额控制随预算金额同步 */
hb2607Schemes.forEach((s) => {
  const active = !s.basic.budgetUnlimited && !!s.basic.budgetAmount && s.basic.budgetAmount > 0;
  s.settlement.schemeCap.enabled = active;
});

/**
 * 主方案通用规则：发文“九、方案说明”中对八项奖励统一生效的条款。
 * 出勤率门槛、离职/解约只对人员有意义，奖励对象为机构的子方案由系统判为不适用。
 */
export function hb2607MasterRules(master: Pick<Master, 'id' | 'orgId' | 'channel' | 'periodStart' | 'periodEnd'>): MasterRules {
  const rules = emptyRules(master);
  const c = rules.carrier;
  const att = { ...attendanceSplit(c, ATT_BOTH.newPct, ATT_BOTH.oldPct), id: 'att' };
  att.items.forEach((g, i) => { g.id = `att-${i + 1}`; if ('items' in g) g.items.forEach((x, j) => { x.id = `att-${i + 1}-${j + 1}`; }); });
  setObjectConditions(c, [], [att]);
  c.policy = { basis: '承保日' };
  setDeadlineFor(c, 'NEW-04', { kind: 'monthly', monthOffset: 1, day: 5 });
  setDeadlineFor(c, 'D04-21', { kind: 'monthly', monthOffset: 1, day: 19 });
  c.settlement.tax = '合并佣金计税';
  c.settlement.taxConfirmed = true;
  c.settlement.clawbacks = clawbacks();
  c.settlement.interpretation = INTERPRETATION;
  // 第九部分第5条要求所有个人奖励合并佣金计税，按通用规则的默认强度统一执行。
  rules.version = 1;
  rules.updatedAt = '2026-11-28 14:10';
  rules.updatedBy = '张晓（湖北分公司个险销售部）';
  return rules;
}
