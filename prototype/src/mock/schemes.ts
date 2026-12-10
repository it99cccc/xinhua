/**
 * 初始方案数据（依据各机构发文登记；发文未载明的内容留空，并登记待明确事项）
 * 每个方案独立配置；同一发文中多个方案共用的条款（如湖北首爆的业务口径、品质剔除、出勤要求）在各方案内分别配置。
 *
 * 湖北 2026年1月首爆营销企划案：荣耀累计奖 / 荣耀单件奖 / 机构费用政策奖
 * 湖北 2026年8月组织发展方案：新人学习津贴
 * 丽水银代渠道 2026年1月业务方案：网点客户积累活动 / 业务奖励方案
 * 浙江个险 2025年12月组织发展方案：1212工程
 * 湖北 2026年7月组织发展方案：新人三鑫津贴 / 准主任政策（逐期计算）
 *
 * 指标引用统一登记在 scheme.measures；奖励项与参与条件通过 M(id) 引用。
 * 期间基准类型只在指标上表达（附加筛选 D04-27）；奖励项不存储期间基准。
 * 非草稿状态的样例（S-HB-11 审批中、S-ZJ-12 已立项）不得有“必须处理”项。
 */
import type {
  Condition, ConditionGroup, FieldRef, Measure, MeasureSource, Output, ParamValue, RewardItem, Scheme, TierRow,
} from '@/types/scheme';
import { setPolicy, ensureScopes } from '@/utils/fixedRules';

let seq = 0;
const uid = (p: string) => `${p}${++seq}`;
export const P = (v: number | null): ParamValue => ({ kind: 'single', value: v });
const D = (id: string): FieldRef => ({ kind: 'dimension', dimensionId: id });
const M = (id: string): FieldRef => ({ kind: 'measure', measureId: id });
const C = (field: FieldRef, op: Condition['op'], value?: unknown, bounds?: Condition['bounds']): Condition => ({ id: uid('c'), field, op, value, bounds });
const G = (logic: 'and' | 'or', items: ConditionGroup['items'], extra: Partial<ConditionGroup> = {}): ConditionGroup => ({ id: uid('g'), logic, items, ...extra });
const amt = (v: number | null): Output => ({ type: 'amount', value: P(v) });
const rate = (v: number | null, base: FieldRef): Output => ({ type: 'rate', value: P(v), base });
/** 逐期指标引用 */
const PER = (stat: 'periodIndex' | 'achieveSeq' | 'consecutive' | 'achievedBefore' | 'firstAchieved'): FieldRef => ({ kind: 'period', stat });
/** 基础指标 + 指标维度取值（+ 参数） */
const IND = (indicatorId: string, slices: Record<string, string> = {}, params?: MeasureSource['params']): MeasureSource => ({ indicatorId, slices, ...(params ? { params } : {}) });
const FLAGS = { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false };

/* ================================================================== */
/* 湖北首爆：发文“方案说明”中多个方案共用的条款，在各方案内分别配置    */
/* ================================================================== */

/** 业务口径（发文“方案说明·业务口径”）：须在 2026-01-01 至 01-03 承保；2026-02-19（含）前完成回单；回访成功；未在犹豫期内退保。
 *  “趸交主险不计入”：首年期交保费（IDX-01）定义即不含趸交，且本发文三个方案限 3 年交，不另设筛选。
 *  “2026-02-05（含）前签收回执”“电子投保确认书录入及审核”无对应日期字段，登记为业务时间节点。 */
const hbPolicyFilters = (): Condition[] => [
  C(D('D04-08'), 'between', ['2026-01-01', '2026-01-03'], '[]'),
  C(D('D04-21'), 'lte', '2026-02-19'),
  C(D('D04-11'), 'in', ['回访成功']),
  C(D('D04-12'), 'isTrue'),
];
const ROYAL = '盛世荣耀庆典版终身寿险(分红型)';
/** 出勤率（个人，与基本法口径一致）：发文“不享受1月业务方案”“以2026年1月为例”，按 2026 年 1 月统计 */
const hbAtt = (): Measure => ({ id: 'ATT', source: IND('IDX-66'), filters: [], period: { mode: 'fixed', start: '2026-01-01', end: '2026-01-31' }, scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' });
/** 期间基准类型（D04-27）附加筛选 */
const BASIS = (v: '承保日' | '预收日' | '交易日' | '节点日'): Condition => C(D('D04-27'), 'eq', v);
/** 参与条件：在职个险营销员；四季度低继续率人员不享受；出勤率 新人≥60%、非新人≥40% */
const hbEligibility = (): ConditionGroup['items'] => [
  C(D('D05-15'), 'eq', '个险'),
  C(D('D05-08'), 'eq', '在职'),
  C(D('NEW-03'), 'isFalse'),
  G('or', [
    G('and', [C(D('NEW-01'), 'isTrue'), C(M('ATT'), 'gte', 60)], { label: '新人' }),
    G('and', [C(D('NEW-01'), 'isFalse'), C(M('ATT'), 'gte', 40)], { label: '非新人' }),
  ], { label: '出勤率要求' }),
];
const hbSource = { title: '关于下发2026年1月首爆营销企划案的通知', issueDate: '2025-11-26', attachments: [{ name: '附件1：关于下发2026年1月首爆营销企划案的通知（OA）11.26.docx' }] };

/** 样例的兑现安排：兑现方式、兑现通道按发文登记；总额控制随预算金额同步（见文件末尾） */
const baseSettlement = (): Scheme['settlement'] => ({
  method: 'auto', channels: ['佣金加款'], tax: '合并佣金计税', evidence: [],
  schemeCap: { enabled: false, base: 'budget', overflow: null },
  relations: [], crossSchemePolicy: null, crossScheme: [], clawbacks: [],
});

/** 盛世荣耀庆典版三年期首年期交保费：按预收日落入统计期间（预录），且须满足业务口径中的承保时间（预录与承保双基准） */
const hbRoyalFyp = (id: string, period?: Measure['period']): Measure => ({
  id, source: IND('IDX-01', { 险种类型: '分红险', 缴费年期: '3年交' }),
  filters: [C(D('D04-03'), 'in', [ROYAL]), BASIS('预收日'), ...hbPolicyFilters()],
  ...(period ? { period } : {}), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped',
});
/** 业务时间节点：预录时间、承保时间（方案页“开始承保之日起-2026年1月3日”，业务口径“2026年1月1日-1月3日期间承保”）、回执签收与回单截止 */
const hbMilestones = (extra: Scheme['basic']['milestones'] = []): Scheme['basic']['milestones'] => [
  { id: 'ms-pre', name: '预录时间', start: '2025-11-21', end: '2026-01-03' },
  ...extra,
  { id: 'ms-uw', name: '承保时间', start: '2026-01-01', end: '2026-01-03' },
  { id: 'ms-receipt', name: '回执签收截止', end: '2026-02-05' },
  { id: 'ms-cool', name: '出犹豫期、回单及电子投保确认书审核截止', end: '2026-02-19' },
];
const HB_ORG: Record<string, string> = {
  武汉: 'HB-01', 襄阳: 'HB-02', 孝感: 'HB-03', 宜昌: 'HB-04', 荆州: 'HB-05', 十堰: 'HB-06', 潜江: 'HB-07',
  黄石: 'HB-08', 黄冈: 'HB-09', 恩施: 'HB-10', 咸宁: 'HB-11', 随州: 'HB-12', 荆门: 'HB-13',
};
const hbByOrg = (v: Record<string, number>, factor = 1): ParamValue => ({
  kind: 'byOrg', defaultValue: null, rows: Object.entries(HB_ORG).map(([n, orgId]) => ({ orgId, value: v[n] != null ? v[n] * factor : null })),
});
/** 发文“一、业务目标”表：26年1月3日期交目标（万元），全省 50000 万 */
const HB_PREM_TARGET: Record<string, number> = {
  武汉: 11600, 襄阳: 5820, 孝感: 5780, 荆州: 4000, 十堰: 4000, 潜江: 3690, 宜昌: 3260,
  黄石: 2920, 恩施: 2080, 咸宁: 2000, 荆门: 1960, 黄冈: 1690, 随州: 1200,
};
/** 发文“一、业务目标”表：12月1日5万P人力预约目标（人），全省 2000 人 */
const HB_5W_TARGET: Record<string, number> = {
  武汉: 400, 襄阳: 244, 孝感: 230, 荆州: 176, 十堰: 168, 潜江: 162, 宜昌: 148,
  黄石: 112, 恩施: 86, 咸宁: 82, 荆门: 82, 黄冈: 60, 随州: 50,
};
/** 方案目标“诉求1月期交保费50000万”（荣耀累计奖、荣耀单件奖共用条款，各自配置） */
const hbPremTarget = (): Scheme['basic']['targets'][number] => ({ id: 't1', label: '1月期交保费', measureId: 'TGT', value: hbByOrg(HB_PREM_TARGET, 10000), unit: '元' });
/** 方案目标用：营销渠道首年期交保费（全部产品），按承保日统计承保时间内业绩 */
const hbTgtMeasure = (): Measure => ({ id: 'TGT', source: IND('IDX-01'), filters: [BASIS('承保日')], period: { mode: 'milestone', milestoneId: 'ms-uw' }, scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' });
/** 荣耀累计奖“方案前提”：12月1日个人累计5万 / 12月8日个人累计10万（预录且承保），含备注④⑤豁免 */
const hbPremise = (): ConditionGroup => G('or', [
  C(M('PRE1'), 'gte', 50000),
  C(M('PRE2'), 'gte', 100000),
  G('and', [C(D('D05-03'), 'gte', '2025-12-01')], { label: '豁免：2025-12-01 起签约新人' }),
  G('and', [C(D('D05-03'), 'between', ['2025-10-01', '2025-11-30'], '[]'), C(D('D05-07'), 'between', ['2025-10-01', '2025-12-31'], '[]')], { label: '豁免：2025-10-01 至 11-30 签约且四季度转正' }),
], { label: '已达成方案资格（含豁免）' });
/** 发文“兑现要求”：兑现时以营销员未解约为前提（个人对象预置行） */
const hbLeaveClawback = (): Scheme['settlement']['clawbacks'][number] => ({ id: 'cb1', trigger: '离职/解约', action: '未兑现部分不予兑现', note: '发文“兑现要求”：兑现时以营销员未解约为前提', preset: true });
/** 兑现安排：计税依据发文“扣税说明”；兑现方式、兑现时间、预算超出处理发文未载明，留空 */
const hbSettlement = (): Scheme['settlement'] => ({
  ...baseSettlement(), method: null, taxConfirmed: true,
  interpretation: '方案以 OA 正式文件为准，由湖北分公司营销拓展部负责解释和修订',
});
const HB_NOTE_72 = '发文特别说明①：1月首爆业务（1月1日至1月3日承保的保单）方案不与72%指标挂钩。';

/* ================================================================== */
/* 湖北组发（2026年7月、8月）：发文“方案说明”中多个方案共用的条款，在各方案内分别配置 */
/* ================================================================== */

/** 发文信息：标题取通知标题，发文日期取落款日期（附件文件名中的 0804、0730 为文稿版本日期） */
const hb07Source = { title: '关于下发湖北分公司营销渠道2026年7月组织发展方案的通知', issueDate: '2026-07-03', attachments: [{ name: '湖北分公司营销渠道2026年7月组织发展方案文字稿（OA）0804.docx' }] };
const hb08Source = { title: '关于下发湖北分公司营销渠道2026年8月组织发展方案的通知', issueDate: '2026-07-27', attachments: [{ name: '附件1：湖北分公司营销渠道2026年8月组织发展方案文字稿（OA）0730.docx' }] };

/** 7月组织发展目标表（新增转正，全省 120 人；分中支合计 124 人，见待明确事项） */
const HB07_ZZ = { 武汉: 24, 襄阳: 14, 孝感: 14, 十堰: 11, 潜江: 11, 宜昌: 11, 荆州: 11, 黄石: 8, 黄冈: 6, 恩施: 5, 咸宁: 3, 荆门: 3, 随州: 3 };
/** 8月组织发展目标表（新增转正，全省 79 人） */
const HB08_ZZ = { 武汉: 16, 襄阳: 9, 孝感: 9, 宜昌: 7, 荆州: 7, 十堰: 7, 潜江: 7, 黄石: 5, 黄冈: 3, 恩施: 3, 咸宁: 2, 随州: 2, 荆门: 2 };

/** 首个考核月：1–15 日签约统计至当月末；16–30/31 日签约统计至次月末 */
const hbFirstMonth = () => [
  { label: '1–15日签约', anchorDayFrom: 1, anchorDayTo: 15, endOffsetMonths: 0 },
  { label: '16日及以后签约', anchorDayFrom: 16, anchorDayTo: 31, endOffsetMonths: 1 },
];
/** 业务口径（方案说明 1）：当月及以前承保（承保日基准）、回访成功；FYC、绩优人力另须剔除犹豫期撤单 */
const hbZdPolicyFilters = (): Condition[] => [BASIS('承保日'), C(D('D04-11'), 'in', ['回访成功'])];
const hbZdValidFilters = (): Condition[] => [...hbZdPolicyFilters(), C(D('D04-12'), 'isTrue')];
/** 兑现要求（方案说明 4）与“三假”“五虚”追回（方案说明 6） */
const hbZdClawbacks = (): Scheme['settlement']['clawbacks'] => [
  { id: 'cb1', trigger: '离职/解约', action: '未兑现部分不予兑现', note: '发文：兑现时以营销员未解约为前提' },
  { id: 'cb2', trigger: '违规/套利', action: '全额追回', note: '发文：严防“三假”“五虚”问题，一经发现追回方案所得' },
];
const HB_ZD_INTERPRETATION = '方案以 OA 正式文件为准，由湖北分公司组织发展部负责解释和修订';

/* ================================================================== */
/* 丽水银代 2026年1月业务方案：方案一、方案二共用的条款，在各方案内分别配置 */
/* ================================================================== */

const lsSource = { title: '丽水银代渠道2026年1月业务方案', attachments: [{ name: '附件1：丽水银代渠道2026年1月业务方案.doc' }] };
/** 方案对象：丽水中支银行业务部在职渠道经理 */
const lsEligibility = (): ConditionGroup => G('and', [C(D('D05-15'), 'eq', '银代'), C(D('D05-08'), 'eq', '在职')], { label: '丽水中支银行业务部在职渠道经理' });
/** 七、方案说明“统计口径：承保且未在犹豫期内退保的保单（含预约单保费）”：按承保日归属 + 剔除犹豫期撤单 */
const lsValid = (): Condition[] => [BASIS('承保日'), C(D('D04-12'), 'isTrue')];
/** 方案目标“保费2000万”：整份业务方案（方案一至方案五）的共同目标 */
const lsTarget = (measureId: string): Scheme['basic']['targets'][number] => ({ id: 't1', label: '保费', measureId, value: P(20000000), unit: '元' });
/** 个人对象预置的离职/解约处理 */
const LEAVE_PRESET = { id: 'cb1', trigger: '离职/解约', action: '未兑现部分不予兑现' as const, note: '依据：管理办法，以在职为前提', preset: true };

/** 银行简称（发文用语）→ 合作银行 / 网点（NEW-02）取值；“双邮”按邮储银行与中国邮政两类合作机构理解 */
const LS_BANK: Record<string, string[]> = {
  工行: ['工商银行'], 农行: ['农业银行'], 中行: ['中国银行'], 建行: ['建设银行'], 邮储: ['邮储银行'], 邮政: ['中国邮政'], 双邮: ['邮储银行', '中国邮政'],
  中信: ['中信银行'], 宁波: ['宁波银行'], 浦发: ['浦发银行'], 杭州: ['杭州银行'], 泰隆: ['泰隆银行'], 台行: ['台州银行'],
};
/** 发文一个费率块：【银行（区县）】10年交 / 5年交 / 3年交 / 1年交 的“首期服务津贴比例 + 业务推动”合计（%） */
type LsRow = [bank: string, area: string, y10: number, y5: number, y3: number, y1: number];
const pct = (v: number) => Math.round(v * 1000) / 100000;
/** 费率块 → 档位：银行 × 交费期间；区县（全市以外）作为本档前置条件（销售机构）；10/5/3 年交以首年期交保费为基数，1 年交以新单保费为基数 */
const lsRateRows = (rows: LsRow[]): TierRow[] => rows.flatMap(([bank, area, ...rates], i) => ([10, 5, 3, 1] as const).map((term, k): TierRow => ({
  id: `t${i * 4 + k + 1}`,
  ranges: [{ values: LS_BANK[bank], bounds: '[]' }, { min: term, max: term, bounds: '[]' }],
  ...(area === '全市' ? {} : { precondition: G('and', [C(D('D04-26'), 'in', area.split('、'))], { label: `区县：${area}` }) }),
  output: rate(pct(rates[k]), M(term === 1 ? 'PREM' : 'FYP')),
})));
/** 方案二按产品列示的业务奖励（逐单计算） */
const lsReward = (id: string, products: string[], standard: RewardItem['standard']): RewardItem => ({
  id, name: `${products.length > 1 ? '两全保险五款' : products[0]} 业务奖励`, flags: FLAGS,
  period: { mode: 'scheme' },
  eligibility: [G('and', [C(D('D04-03'), 'in', products)], { label: `产品：${products.join('、')}` })],
  standard,
  controls: [],
});
const lsTier = (rows: LsRow[]): RewardItem['standard'] => ({ mode: 'tier', keys: [D('NEW-02'), D('D04-05')], method: 'highest', rows: lsRateRows(rows) });


export const schemes: Scheme[] = [
  /* ---------------- 荣耀累计奖 ---------------- */
  {
    id: 'S-HB-01', code: '', source: hbSource, status: 'draft', version: 1,
    updatedAt: '2026-11-20 16:22', updatedBy: '张晓（湖北分公司个险销售部）',
    basic: {
      name: '2026年1月首爆·荣耀累计奖', category: 'BD', subCategory: 'BD-01', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      periodStart: '2025-11-21', periodEnd: '2026-01-03',
      milestones: hbMilestones(),
      budgetSubject: '11500010 激励推动费', budgetAmount: 24240000,
      budgetSplit: [{ source: '总公司', amount: null }, { source: '分公司', amount: null }],
      targets: [hbPremTarget()],
      orgBasis: 'latest',
      note: HB_NOTE_72,
    },
    participants: {
      objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' },
      eligibility: G('and', hbEligibility(), { label: '在册个险营销员（含品质与出勤要求）' }),
    },
    measures: [
      hbAtt(),
      hbRoyalFyp('FYP'),
      hbRoyalFyp('PRE1', { mode: 'fixed', start: '2025-11-21', end: '2025-12-01' }), // 方案前提：12月1日个人累计5万
      hbRoyalFyp('PRE2', { mode: 'fixed', start: '2025-11-21', end: '2025-12-08' }), // 方案前提：12月8日个人累计10万
      hbTgtMeasure(),
    ],
    rewards: [
      {
        id: 'r1', name: '荣耀累计奖（个人累计首年期交保费分档）', flags: FLAGS,
        period: { mode: 'milestone', milestoneId: 'ms-pre' },
        eligibility: [],
        standard: {
          mode: 'tier', keys: [M('FYP')], method: 'highest',
          rows: [
            { id: 't1', ranges: [{ min: 50000, max: 100000, bounds: '[)' }], output: amt(1000), fundingSplit: [{ source: '总公司', part: amt(0) }, { source: '分公司', part: amt(1000) }] },
            { id: 't2', ranges: [{ min: 100000, max: null, bounds: '[)' }], output: rate(0.04, M('FYP')), fundingSplit: [{ source: '总公司', part: rate(0.04, M('FYP')) }, { source: '分公司', part: rate(0, M('FYP')) }] },
            { id: 't3', ranges: [{ min: 250000, max: 1000000, bounds: '[)' }], precondition: hbPremise(), output: rate(0.10, M('FYP')), fundingSplit: [{ source: '总公司', part: rate(0.04, M('FYP')) }, { source: '分公司', part: rate(0.06, M('FYP')) }] },
            { id: 't4', ranges: [{ min: 1000000, max: null, bounds: '[)' }], precondition: hbPremise(), output: rate(0.12, M('FYP')), fundingSplit: [{ source: '总公司', part: rate(0.08, M('FYP')) }, { source: '分公司', part: rate(0.04, M('FYP')) }] },
          ],
        },
        controls: [],
      },
    ],
    settlement: {
      ...hbSettlement(),
      crossSchemePolicy: 'allBoth',
      crossScheme: [
        { schemeId: 'S-HB-02', schemeName: '2026年1月首爆·荣耀单件奖', relation: 'both', note: '本方案备注①：此方案与“荣耀单件奖”重复享受' },
        { schemeName: '2026年1月首爆·50万P领航奖', relation: 'both', note: '50万P领航奖备注①：此方案与其他方案重复享受' },
        { schemeId: 'S-HB-04', schemeName: '2026年1月首爆·机构费用政策奖', relation: 'both', note: '机构费用政策奖备注①：此方案与其他方案重复享受' },
      ],
      clawbacks: [hbLeaveClawback()],
    },
    pending: [
      { id: 'p1', path: 'rewards.r1.standard', kind: 'definition', text: '方案前提“12月1日个人累计5万”与“12月8日个人累计10万”，发文未载明满足其一还是同时满足；当前按满足其一配置，请业务部门明确。' },
      { id: 'p2', path: 'basic.milestones.ms-uw', kind: 'definition', text: '承保时间方案页载明“开始承保之日起至2026年1月3日”，业务口径载明“2026年1月1日至1月3日期间承保”；当前按 2026-01-01 起登记，请明确承保起日。' },
      { id: 'p3', path: 'settlement.method', kind: 'source', text: '发文未载明兑现方式及兑现时间。' },
    ],
  },

  /* ---------------- 荣耀单件奖 ---------------- */
  {
    id: 'S-HB-02', code: '', source: hbSource, status: 'draft', version: 1,
    updatedAt: '2026-11-20 15:10', updatedBy: '张晓（湖北分公司个险销售部）',
    basic: {
      name: '2026年1月首爆·荣耀单件奖', category: 'BD', subCategory: 'BD-01', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      periodStart: '2025-11-21', periodEnd: '2026-01-03',
      milestones: hbMilestones(),
      budgetSubject: '11500010 激励推动费', budgetAmount: 1800000,
      budgetSplit: [{ source: '总公司', amount: null }, { source: '分公司', amount: null }],
      targets: [hbPremTarget()],
      orgBasis: 'latest',
      note: HB_NOTE_72,
    },
    participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', hbEligibility(), { label: '在册个险营销员（含品质与出勤要求）' }) },
    measures: [
      hbAtt(),
      // 逐单分档依据：单件期交保费（每张保单分别落档）
      { id: 'PPREM', source: IND('IDX-64'), filters: [C(D('D04-03'), 'in', [ROYAL]), BASIS('预收日'), ...hbPolicyFilters()], scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      hbTgtMeasure(),
    ],
    rewards: [
      {
        id: 'r1', name: '荣耀单件奖（逐单分档）', flags: FLAGS,
        period: { mode: 'milestone', milestoneId: 'ms-pre' },
        eligibility: [],
        standard: {
          mode: 'tier', keys: [M('PPREM')], method: 'highest', rows: [
            { id: 't1', ranges: [{ min: 100000, max: 1000000, bounds: '[)' }], output: amt(666), fundingSplit: [{ source: '总公司', part: amt(666) }, { source: '分公司', part: amt(0) }] },
            { id: 't2', ranges: [{ min: 1000000, max: 10000000, bounds: '[)' }], output: amt(18888), fundingSplit: [{ source: '总公司', part: amt(8888) }, { source: '分公司', part: amt(10000) }] },
            { id: 't3', ranges: [{ min: 10000000, max: null, bounds: '[)' }], output: amt(199999), fundingSplit: [{ source: '总公司', part: amt(99999) }, { source: '分公司', part: amt(100000) }] },
          ],
        },
        controls: [],
      },
    ],
    settlement: {
      ...hbSettlement(),
      crossSchemePolicy: 'allBoth',
      crossScheme: [
        { schemeId: 'S-HB-01', schemeName: '2026年1月首爆·荣耀累计奖', relation: 'both', note: '本方案备注①：此方案与“荣耀累计奖”重复享受' },
        { schemeName: '2026年1月首爆·50万P领航奖', relation: 'both', note: '50万P领航奖备注①：此方案与其他方案重复享受' },
        { schemeId: 'S-HB-04', schemeName: '2026年1月首爆·机构费用政策奖', relation: 'both', note: '机构费用政策奖备注①：此方案与其他方案重复享受' },
      ],
      clawbacks: [hbLeaveClawback()],
    },
    pending: [
      { id: 'p1', path: 'measures.PREM', kind: 'definition', text: '“单件”是否以保单号为单位、是否含附加险保费，发文未载明；当前按单张保单的首年期交保费登记。' },
      { id: 'p2', path: 'rewards.r1.standard', kind: 'business', text: '发文“拆单撤单”规定拆单件不享受“与件数相关”的方案；本方案按单件计奖，是否适用该规定请业务部门明确。' },
      { id: 'p3', path: 'settlement.clawbacks', kind: 'source', text: '发文未载明兑现后发生退保、失效的追回规则。' },
    ],
  },

  /* ---------------- 机构费用政策奖 ---------------- */
  {
    id: 'S-HB-04', code: '', source: hbSource, status: 'draft', version: 1,
    updatedAt: '2026-11-19 11:02', updatedBy: '张晓（湖北分公司个险销售部）',
    basic: {
      name: '2026年1月首爆·机构费用政策奖', category: 'BD', subCategory: 'BD-03', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      periodStart: '2025-11-21', periodEnd: '2026-01-03',
      milestones: hbMilestones([{ id: 'ms-q1', name: '期交保费5万元达标人力统计截止（12月1日）', start: '2025-11-21', end: '2025-12-01' }]),
      budgetSubject: '11500010 激励推动费', budgetAmount: 1000000,
      budgetSplit: [{ source: '分公司', amount: 1000000 }],
      targets: [{ id: 't1', label: '期交保费5万元达标人力', measureId: 'N5W', value: hbByOrg(HB_5W_TARGET), unit: '人' }],
      orgBasis: 'latest',
      note: HB_NOTE_72,
    },
    participants: { objectType: 'org', orgLevel: '中支', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-29'), 'eq', '中支')], { label: '中心支公司' }) },
    measures: [
      hbRoyalFyp('FYP'),
      { id: 'N5W', source: IND('IDX-65', {}, { basis: 'FYP', threshold: 50000 }), filters: [], scopeId: 'self', aggregate: 'count', unitLabel: '人', dataStatus: 'mapped' },
      { id: 'ACH', source: IND('IDX-39'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
    ],
    rewards: [
      {
        id: 'r1', name: '机构活动费用', flags: FLAGS,
        period: { mode: 'milestone', milestoneId: 'ms-q1' },
        eligibility: [],
        standard: { mode: 'fixed', output: { type: 'unitPrice', value: P(500), qty: M('N5W') } },
        controls: [{
          id: 'x1', type: 'coefficient', label: '达成率调节系数', keyRef: M('ACH'),
          table: [
            { range: { min: 90, max: null, bounds: '[)' }, factor: 1 },
            { range: { min: 80, max: 90, bounds: '[)' }, factor: 0.8 },
            { range: { min: null, max: 80, bounds: '[)' }, factor: 0 },
          ],
        }],
      },
    ],
    settlement: {
      ...hbSettlement(), channels: ['预算划拨'], tax: '不涉及',
      crossSchemePolicy: 'allBoth',
      crossScheme: [
        { schemeId: 'S-HB-01', schemeName: '2026年1月首爆·荣耀累计奖', relation: 'both', note: '本方案备注①：此方案与其他方案重复享受' },
        { schemeId: 'S-HB-02', schemeName: '2026年1月首爆·荣耀单件奖', relation: 'both', note: '本方案备注①：此方案与其他方案重复享受' },
        { schemeName: '2026年1月首爆·50万P领航奖', relation: 'both', note: '本方案备注①：此方案与其他方案重复享受' },
      ],
      clawbacks: [],
    },
    pending: [
      { id: 'p1', path: 'measures.ACH', kind: 'definition', text: '调节系数表表头为“2000个5万P人力达成率”；当前按各中支 5万P 人力实际达成人数 ÷ 该中支预约目标计算，是否按全省 2000 人计算请业务部门明确。' },
      { id: 'p2', path: 'settlement.redistribution', kind: 'source', text: '发文载明奖励为“机构活动费用”，未载明中支的使用范围与二次分配规则。' },
      { id: 'p3', path: 'settlement.evidence', kind: 'source', text: '发文未载明机构活动费用的兑现凭证及使用证明材料。' },
    ],
  },

  /* ---------------- 新人学习津贴（2026年8月组发） ---------------- */
  {
    id: 'S-HB-11', code: '01-01-ZD-02-HB-0002', source: hb08Source, status: 'reviewing', version: 2,
    updatedAt: '2026-11-18 10:05', updatedBy: '张晓（湖北分公司个险销售部）', submittedAt: '2026-11-18 10:05',
    submitNote: '“出勤率（个人）”按发文“参会口径”统计，与基本法出勤口径一致；“一次活动仅可计入一个方案”登记为与同期其他活动类方案不可兼得，涉及的具体方案在兑现时按活动汇总表核对；发文未列示费用预算，按不设预算上限登记。',
    basic: {
      name: '2026年8月组织发展·新人学习津贴', category: 'ZD', subCategory: 'ZD-02', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      filing: { status: null, date: null },
      periodStart: '2026-08-01', periodEnd: '2026-08-31', milestones: [],
      budgetSubject: '12600010 新增组织发展', budgetAmount: 0, budgetUnlimited: true, budgetUnlimitedReason: '发文未列示费用预算，按实际达标人数兑现',
      targets: [{ id: 't1', label: '新增转正人数', measureId: 'TGT', unit: '人', value: hbByOrg(HB08_ZZ) }],
      orgBasis: 'latest',
      note: '新人活动不限形式（含职场活动、新人家宴等），须有序组织；带客人数可按多场活动累计计算。',
    },
    participants: {
      objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' },
      eligibility: G('and', [C(D('D05-03'), 'between', ['2026-08-01', '2026-08-31'], '[]'), C(D('D05-09'), 'in', ['首次入司'])], { label: '方案期间内首次签约新人' }),
    },
    measures: [
      // 出勤率（个人）：首个考核月 ≥80% 与兑现前提 ≥60% 共用；口径见发文“参会口径”
      { id: 'ATT', source: IND('IDX-66'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
      // 新人活动带客人数：以中支填报的活动汇总表为准，兑现前导入
      { id: 'GUEST', source: IND('IDX-26'), filters: [], scopeId: 'self', aggregate: 'sum', unitLabel: '人', dataStatus: 'import' },
      { id: 'TGT', source: IND('IDX-10'), filters: [], scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' }, // 方案目标用：新增转正
    ],
    rewards: [
      {
        id: 'r1', name: '新人学习津贴', flags: FLAGS,
        period: { mode: 'relative', anchorDimensionId: 'D05-03', rule: '首个考核月', segments: hbFirstMonth() },
        eligibility: [
          G('and', [C(M('ATT'), 'gte', 80), C(M('GUEST'), 'gte', 3)], { label: '达标条件：首个考核月出勤率≥80%且新人活动带客≥3人' }),
          G('and', [C(M('ATT'), 'gte', 60)], { label: '兑现前提：新人出勤率≥60%' }),
        ],
        standard: { mode: 'tier', keys: [D('D05-05')], method: 'highest', rows: [
          { id: 't1', ranges: [{ min: null, max: 45, bounds: '(]' }], output: amt(2000) },
          { id: 't2', ranges: [{ min: 45, max: null, bounds: '()' }], output: amt(1000) },
        ] },
        controls: [],
      },
    ],
    settlement: {
      ...baseSettlement(), method: 'semi', taxConfirmed: true,
      evidence: ['签到表', '现场照片', '活动汇总表'],
      evidenceNote: '由中支统一收集每场活动的凭证（活动签到表及带日期水印照片），并按分公司模板填报经组发负责人、中支总签字确认的活动汇总表',
      crossSchemePolicy: 'specified',
      crossScheme: [{ schemeName: '同期其他活动类方案', relation: 'exclusive', note: '发文：本方案不与其他活动方案重复计算，即一次活动仅可计入一个方案' }],
      clawbacks: hbZdClawbacks(),
      interpretation: HB_ZD_INTERPRETATION,
    },
    pending: [
      { id: 'p1', path: 'rewards.r1.standard', kind: 'definition', text: '年龄分档（45岁以下（含）2000元、45岁以上（不含）1000元）的年龄计算时点（签约日或首个考核月末）发文未载明。' },
      { id: 'p2', path: 'measures.GUEST', kind: 'definition', text: '带客人数按多场活动累计计算；同一客户参加多场活动是否重复计数，发文未载明。' },
    ],
  },

  /* ---------------- 丽水银代：网点客户积累活动（方案一） ---------------- */
  {
    id: 'S-ZJ-01', code: '', source: lsSource, status: 'draft', version: 1,
    updatedAt: '2026-11-17 09:30', updatedBy: '周婷（浙江分公司丽水中心支公司个险销售部）',
    basic: {
      name: '丽水银代2026年1月·网点客户积累活动', category: 'KH', subCategory: 'KH-02', channel: '银代', initiatorLevel: '中支', orgId: 'ZJ-LS', undertake: '01',
      filing: { status: null },
      periodStart: '2026-01-01', periodEnd: '2026-01-31', milestones: [],
      budgetSubject: '12800011 客户经营活动费', budgetAmount: null,
      targets: [lsTarget('TGT')], orgBasis: 'latest',
      note: '《丽水银代渠道2026年1月业务方案》方案一。方案说明：方案择高发放，直销活动也可按此方案执行。',
    },
    participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: ['ZJ-LS'], population: { mode: 'rule' }, eligibility: lsEligibility() },
    measures: [
      // “该网点当月开单期交保费”：按活动所在网点归集
      { id: 'BRPREM', source: IND('IDX-01'), filters: lsValid(), scopeId: 'outlet', aggregate: 'sum', unitLabel: '元', dataStatus: 'pending' },
      { id: 'TGT', source: IND('IDX-02'), filters: lsValid(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' }, // 方案目标用：保费
    ],
    rewards: [
      {
        id: 'r1', name: '网点客户积累活动补贴', flags: FLAGS,
        period: { mode: 'scheme' },
        eligibility: [G('and', [C(M('BRPREM'), 'gt', 0)], { label: '享受前提：当月开单' })],
        // 到场客户 ≥ 4 人进入档位；4–7 人由“限制与调整”折半
        standard: { mode: 'tier', keys: [D('NEW-06'), M('BRPREM')], method: 'highest', rows: [
          { id: 't1', ranges: [{ min: 4, max: null, bounds: '[)' }, { min: null, max: 50000, bounds: '[)' }], output: amt(200) },
          { id: 't2', ranges: [{ min: 4, max: null, bounds: '[)' }, { min: 50000, max: 100000, bounds: '[)' }], output: amt(300) },
          { id: 't3', ranges: [{ min: 4, max: null, bounds: '[)' }, { min: 100000, max: null, bounds: '[)' }], output: amt(500) },
        ] },
        controls: [
          { id: 'x1', type: 'coefficient', label: '到场客户 4–7 人补贴折半', when: G('and', [C(D('NEW-06'), 'between', [4, 8], '[)')]), value: 0.5 },
        ],
      },
    ],
    settlement: {
      ...baseSettlement(), method: 'semi', channels: [], evidence: ['签到表'],
      clawbacks: [
        LEAVE_PRESET,
        { id: 'cb2', trigger: '违规/套利', action: '全额追回', note: '发文：若弄虚作假，一经发现处罚1000元/场' },
      ],
    },
    pending: [],
  },

  /* ---------------- 丽水银代：业务奖励方案（方案二：产品 × 银行（区县）× 交费年期费率表） ---------------- */
  {
    id: 'S-ZJ-02', code: '', source: lsSource, status: 'draft', version: 1,
    updatedAt: '2026-11-17 09:42', updatedBy: '周婷（浙江分公司丽水中心支公司个险销售部）',
    basic: {
      name: '丽水银代2026年1月·业务奖励方案', category: 'BD', subCategory: 'BD-01', channel: '银代', initiatorLevel: '中支', orgId: 'ZJ-LS', undertake: '01',
      filing: { status: null },
      periodStart: '2026-01-01', periodEnd: '2026-01-31', milestones: [],
      budgetSubject: '11500010 激励推动费', budgetAmount: null,
      targets: [lsTarget('PREM')], orgBasis: 'latest',
      note: '《丽水银代渠道2026年1月业务方案》方案二。各费率为“首期服务津贴比例 + 业务推动”合计；统计口径：承保且未在犹豫期内退保的保单；2026.1.1-1.3日生效预约保单方案以此为准。',
    },
    participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: ['ZJ-LS'], population: { mode: 'rule' }, eligibility: lsEligibility() },
    measures: [
      { id: 'FYP', source: IND('IDX-01'), filters: lsValid(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' }, // 10/5/3 年交“奖励期交保费”
      { id: 'PREM', source: IND('IDX-02'), filters: lsValid(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' }, // 1 年交“奖励保费”、两全“出单保费”；方案目标同用
    ],
    rewards: [
      lsReward('r1', ['福盛世家添翼版终身寿险'], lsTier([
        ['中信', '全市', 12, 7, 4, 1.2],
        ['宁波', '全市', 14, 8, 4.5, 2.2],
        ['工行', '全市', 12, 8, 4, 2],
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 12, 11, 6, 2.7],
        ['中行', '本级', 12, 10.5, 6, 3.2],
        ['中行', '青田', 12, 10, 5, 1.7],
        ['中行', '缙云', 12, 7, 3.5, 0.7],
        ['双邮', '全市', 12, 9, 4.5, 1.2],
        ['浦发', '全市', 12, 7, 3.5, 1.2],
        ['建行', '全市', 12, 8, 5, 1.2],
        ['杭州', '全市', 12, 7, 3.5, 1.2],
      ])),
      lsReward('r2', ['臻选世家添翼版终身寿险'], lsTier([
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 12, 11, 6, 2.7],
        ['中行', '本级', 12, 10.5, 6, 3.2],
        ['中行', '青田', 12, 10, 5, 1.7],
        ['中行', '缙云', 12, 7, 3.5, 0.7],
        ['建行', '全市', 10, 8, 5, 1.2],
        ['工行', '全市', 12, 8, 4, 2],
        ['泰隆', '全市', 10, 8.5, 5, 1.5],
        ['浦发', '全市', 12, 7, 3.5, 1.2],
      ])),
      lsReward('r3', ['福欣世家添翼版终身寿险'], lsTier([
        ['工行', '全市', 15, 11, 7, 3],
        ['台行', '全市', 12, 8, 5, 2],
        ['农行', '全市', 15, 10, 6, 2.5],
        ['建行', '全市', 12, 6, 4, 1.5],
        ['中信', '全市', 12, 7, 4.5, 1.5],
      ])),
      lsReward('r4', ['宏泰世家终身寿险（分红型）'], lsTier([
        ['中行', '青田', 28, 15, 11, 2.5],
        ['中行', '本级', 28, 18.5, 14.5, 5.2],
        ['中行', '缙云', 28, 13, 9, 1.5],
        ['农行', '本级', 28, 15, 11, 4],
        ['农行', '缙云', 28, 10, 7, 2.5],
        ['农行', '青田', 28, 16, 12, 4],
        ['工行', '全市', 28, 14, 12, 5],
        ['建行', '全市', 28, 12, 10, 3],
        ['浦发', '全市', 28, 12, 11, 1.5],
        ['中信', '全市', 28, 18, 15.5, 2.5],
        ['台行', '全市', 15, 12, 10, 2],
        ['邮储', '本级、青田', 28, 18, 12, 4],
        ['邮储', '缙云', 28, 18, 14, 2],
        ['邮政', '全市', 28, 18, 12, 4],
        ['杭州', '全市', 28, 15, 12, 4],
      ])),
      lsReward('r5', ['鑫享人生添翼版养老年金保险'], lsTier([
        ['农行', '本级', 27, 14, 10, 3],
        ['农行', '缙云', 27, 10, 7, 2.5],
        ['农行', '青田', 27, 17, 13, 3],
        ['建行', '全市', 27, 11, 9, 2],
        ['邮储', '全市', 27, 17, 11, 3],
        ['邮政', '全市', 27, 14, 11, 3],
        ['浦发', '全市', 28, 13, 11, 1.5],
        ['泰隆', '全市', 27, 13.5, 11.5, 2],
      ])),
      lsReward('r6', ['宏安世家终身寿险（分红型）'], lsTier([
        ['泰隆', '全市', 15, 10.5, 8.5, 2],
        ['中行', '本级', 15, 11.5, 7.5, 2.2],
        ['中行', '青田', 12, 10, 5, 1.7],
        ['中行', '缙云', 12, 7, 3.5, 0.7],
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 12, 11, 6, 2.7],
        ['建行', '全市', 15, 8.5, 6.5, 2],
      ])),
      lsReward('r7', ['宏御世家终身寿险（分红型）'], lsTier([
        ['工行', '全市', 12, 8, 4, 2],
        ['中信', '全市', 15, 10, 8, 1.2],
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 12, 10, 6.5, 2.7],
      ])),
      lsReward('r8', ['恒享人生年金保险'], lsTier([
        ['建行', '全市', 10, 8, 5, 1.2],
        ['双邮', '全市', 12, 9, 4.5, 1.2],
        ['工行', '全市', 12, 8, 4, 2],
        ['中行', '本级', 12, 10.5, 6, 3.2],
        ['中行', '青田', 12, 10, 5, 1.7],
        ['中行', '缙云', 12, 7, 3.5, 0.7],
        ['浦发', '全市', 12, 7, 3.5, 1.2],
      ])),
      lsReward('r9', ['臻享人生添翼版养老年金保险'], lsTier([
        ['农行', '本级', 27, 14, 10, 3],
        ['农行', '缙云', 27, 10, 7, 2.5],
        ['农行', '青田', 27, 17, 13, 3],
        ['工行', '全市', 28, 14, 12, 5],
      ])),
      lsReward('r10', ['宏坤人生养老年金保险（分红型）'], lsTier([
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 15, 12, 7.5, 2.7],
        ['工行', '全市', 18, 14, 12, 4],
      ])),
      lsReward('r11', ['宏愿人生养老年金保险（分红型）'], lsTier([
        ['中行', '本级', 15, 12.5, 8.5, 2.2],
        ['中行', '青田', 15, 12, 7, 1.7],
        ['中行', '缙云', 12, 9, 5.5, 0.7],
        ['农行', '本级', 12, 9, 5.5, 2.2],
        ['农行', '缙云', 12, 7, 3.5, 1.2],
        ['农行', '青田', 12, 11, 6, 2.7],
        ['建行', '全市', 15, 8.5, 6.5, 2],
        ['工行', '全市', 12, 8, 4, 2],
        ['浦发', '全市', 12, 7, 3.5, 1.2],
        ['中信', '全市', 12, 7, 4, 1.2],
        ['双邮', '全市', 12, 9, 4.5, 1.2],
        ['杭州', '全市', 12, 7, 3.5, 1.2],
      ])),
      lsReward('r12', ['鑫满盈两全保险', '鑫意农两全保险', '金穗宝两全保险', '聚福享两全保险', '欣安晟两全保险'], { mode: 'fixed', output: rate(pct(0.2), M('PREM')) }),
      lsReward('r13', ['宏禧来两全保险（分红型）'], { mode: 'fixed', output: rate(pct(0.5), M('PREM')) }),
    ],
    settlement: { ...baseSettlement(), clawbacks: [LEAVE_PRESET] },
    pending: [],
  },

  /* ---------------- 浙江个险：1212工程（条件分档 + 差额补足；已立项） ---------------- */
  {
    id: 'S-ZJ-12', code: '02-01-ZD-03-ZJ-0005', source: { title: '个险渠道12月组织发展方案', issueDate: '2025-11-27', attachments: [{ name: '个险25年12月组织发展方案.doc' }] }, status: 'approved', version: 1,
    updatedAt: '2026-11-15 09:30', updatedBy: '周婷（浙江分公司丽水中心支公司个险销售部）',
    basic: {
      name: '个险2025年12月组发·1212工程', category: 'ZD', subCategory: 'ZD-03', channel: '个险', initiatorLevel: '中支', orgId: 'ZJ-LS', undertake: '01',
      filing: { status: null },
      periodStart: '2025-12-01', periodEnd: '2025-12-31', milestones: [],
      budgetSubject: '12600030 内部晋升组织发展', budgetAmount: 80000,
      // 发文“方案目标：新增绩优18人”（整份组织发展方案的目标）
      targets: [{ id: 't1', label: '新增绩优', measureId: 'TGT', value: P(18), unit: '人' }],
      orgBasis: 'latest',
      note: '《个险渠道12月组织发展方案》第（五）项。奖励形式和内容：现金兑现；统计口径：回单，其余同总公司要求；管理收入包含管佣、主任津贴、增员奖。',
    },
    participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: ['ZJ-LS'], population: { mode: 'rule' }, eligibility: G('and', [C(D('D05-04'), 'in', ['中支主任'])], { label: '中支主任' }) },
    measures: [
      // 发文“统计口径：回单”：以客户回单日期附加筛选表达，期间基准类型为节点日
      { id: 'DTJY', source: IND('IDX-13', {}, { threshold: 3000 }), filters: [BASIS('节点日'), C(D('D04-21'), 'between', ['2025-12-01', '2025-12-31'], '[]')], scopeId: 'directGroup', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
      { id: 'TFYC', source: IND('IDX-05'), filters: [BASIS('节点日'), C(D('D04-21'), 'between', ['2025-12-01', '2025-12-31'], '[]')], scopeId: 'team', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      { id: 'MGMT', source: IND('IDX-38'), filters: [], scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      { id: 'TGT', source: IND('IDX-09', { '绩优／荣誉／聘才身份': '绩优' }), filters: [], scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' }, // 方案目标用：新增绩优
    ],
    rewards: [
      {
        id: 'r1', name: '1212工程 管理收入补足', flags: FLAGS,
        period: { mode: 'scheme' },
        eligibility: [],
        standard: { mode: 'conditional', pick: 'highest', rows: [
          { id: 'c1', label: '1+1 绩优', condition: G('and', [C(D('D05-25'), 'eq', '绩优'), C(M('DTJY'), 'gte', 1)]), output: { type: 'topUp', target: P(1500), actual: M('MGMT') } },
          { id: 'c2', label: '团队 FYC ≥ 1.2万', condition: G('and', [C(M('TFYC'), 'gte', 12000)]), output: { type: 'topUp', target: P(3000), actual: M('MGMT') } },
          { id: 'c3', label: '1+2 绩优 且 团队 FYC ≥ 1.2万', condition: G('and', [C(D('D05-25'), 'eq', '绩优'), C(M('DTJY'), 'gte', 2), C(M('TFYC'), 'gte', 12000)]), output: { type: 'topUp', target: P(5000), actual: M('MGMT') } },
        ] },
        controls: [],
      },
    ],
    settlement: {
      ...baseSettlement(),
      schemeCap: { enabled: true, base: 'budget', overflow: 'warn' },
      crossSchemePolicy: 'allBoth', crossScheme: [],
      clawbacks: [LEAVE_PRESET],
    },
    pending: [
      { id: 'p1', path: 'measures.DTJY', kind: 'definition', text: '“1+1 绩优”按“本人绩优且直辖组绩优人力 ≥ 1”组合表达，与基本法 1+N 口径一致。', resolved: true },
      { id: 'p2', path: 'basic.budgetAmount', kind: 'business', text: '发文“费用投入”载明预算 8 万元，为整份组织发展方案（第（一）至第（七）项）合计；本方案按 8 万元登记，分项预算请中支确认。' },
      { id: 'p3', path: 'measures.TFYC', kind: 'definition', text: '“团队FYC”的统计范围（所辖全部团队或直辖组、是否含本人）发文未载明，当前按所辖全部团队登记。' },
    ],
  },

  /* ---------------- 新人三鑫津贴（2026年7月组发；逐期计算：第几次达成） ---------------- */
  {
    id: 'S-HB-12', code: '', source: hb07Source, status: 'draft', version: 1,
    updatedAt: '2026-11-21 10:20', updatedBy: '张晓（湖北分公司个险销售部）',
    basic: {
      name: '2026年7月组织发展·新人三鑫津贴', category: 'ZD', subCategory: 'ZD-02', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      filing: { status: null, date: null },
      periodStart: '2026-07-01', periodEnd: '2026-07-31', milestones: [],
      budgetSubject: '12600010 新增组织发展', budgetAmount: null,
      targets: [{ id: 't1', label: '新增转正人数', measureId: 'TGT', unit: '人', value: hbByOrg(HB07_ZZ) }],
      orgBasis: 'latest',
      note: '出勤以新时代数据为准；健康险分类以发文附件4《险种分类明细》为准，如有新健康险产品上市则以系统定义为准。',
    },
    participants: {
      objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' },
      eligibility: G('and', [C(D('D05-03'), 'between', ['2026-07-01', '2026-07-31'], '[]'), C(D('D05-09'), 'in', ['首次入司'])], { label: '方案期间内首次签约新人' }),
    },
    measures: [
      // 方案 FYC：达鑫为 FYC≥3000 元；健康险主险 70% 计入，非健康险 100% 计入
      { id: 'FYC', source: IND('IDX-05'), filters: hbZdValidFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped',
        conversions: [{ label: '健康险主险按70%计入（非健康险按100%计入）', condition: [C(D('D04-03'), 'in', [])], factor: 0.7 }] },
      // 出勤率（个人）：首个考核月 ≥80% 与兑现前提 ≥60% 共用；口径见发文“参会口径”
      { id: 'ATT', source: IND('IDX-66'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
      { id: 'TGT', source: IND('IDX-10'), filters: [], scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' }, // 方案目标用：新增转正
    ],
    rewards: [
      {
        id: 'r1', name: '新人三鑫津贴', flags: FLAGS,
        period: { mode: 'scheme' },
        periodic: {
          periods: { mode: 'relative', anchorDimensionId: 'D05-03', count: 3, unit: 'month', firstSegments: hbFirstMonth() },
          achievement: G('and', [C(M('FYC'), 'gte', 3000)], { label: '本期达鑫（FYC≥3000元）' }),
        },
        eligibility: [
          G('and', [C(M('ATT'), 'gte', 60)], { label: '兑现前提：新人出勤率≥60%（每期判定）' }),
        ],
        standard: { mode: 'conditional', pick: 'highest', rows: [
          { id: 'c1', label: '首个考核月：出勤率≥80%且FYC≥3000元', condition: G('and', [C(PER('periodIndex'), 'eq', 1), C(M('ATT'), 'gte', 80), C(M('FYC'), 'gte', 3000)]), output: amt(1000) },
          { id: 'c2', label: '第2–3个考核月：以首月达鑫为前提，第二次达鑫', condition: G('and', [C(PER('periodIndex'), 'between', [2, 3], '[]'), C(PER('firstAchieved'), 'isTrue'), C(PER('achieveSeq'), 'eq', 2)]), output: amt(1000) },
          { id: 'c3', label: '第2–3个考核月：以首月达鑫为前提，第三次达鑫', condition: G('and', [C(PER('periodIndex'), 'between', [2, 3], '[]'), C(PER('firstAchieved'), 'isTrue'), C(PER('achieveSeq'), 'eq', 3)]), output: amt(2000) },
        ] },
        controls: [],
      },
    ],
    settlement: {
      ...baseSettlement(), taxConfirmed: true,
      crossSchemePolicy: 'allBoth',
      clawbacks: hbZdClawbacks(),
      interpretation: HB_ZD_INTERPRETATION,
    },
    pending: [
      { id: 'p1', path: 'basic.targets', kind: 'source', text: '发文“7月组织发展目标”表分中支目标合计 124 人，与全省目标 120 人不一致；方案目标按分中支目标登记，请组织发展部明确。' },
      { id: 'p2', path: 'measures.FYC', kind: 'definition', text: '发文规定“健康险主险70%计入、非健康险100%计入”，健康险附加险的计入比例未载明。' },
      { id: 'p3', path: 'rewards.r1.periodic', kind: 'definition', text: '“第二次/第三次达鑫”按首个考核月计为第一次达鑫配置（以首月达鑫为前提），请业务部门明确。' },
    ],
  },

  /* ---------------- 准主任政策（2026年7月组发，季度制定；逐期计算：停止享受 + 次数上限） ---------------- */
  {
    id: 'S-HB-13', code: '', source: hb07Source, status: 'draft', version: 1,
    updatedAt: '2026-11-21 10:40', updatedBy: '张晓（湖北分公司个险销售部）',
    basic: {
      name: '2026年三季度组织发展·准主任政策', category: 'ZD', subCategory: 'ZD-03', channel: '个险', initiatorLevel: '分公司', orgId: 'HB', undertake: '01',
      filing: { status: null, date: null },
      periodStart: '2026-07-01', periodEnd: '2026-09-30', milestones: [],
      budgetSubject: '12600030 内部晋升组织发展', budgetAmount: null,
      targets: [{ id: 't1', label: '新增转正人数', measureId: 'TGT', unit: '人', value: hbByOrg(HB07_ZZ) }],
      orgBasis: 'latest',
      note: '本方案为季度制定方案，2026年7月、8月组织发展方案均载明。',
    },
    participants: {
      objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'list', listName: '选拔通过的准业务经理名单', dataStatus: 'import' },
      eligibility: G('and', [C(D('NEW-03'), 'isFalse')], { label: '二季度低继续率人员不享受' }),
    },
    measures: [
      { id: 'SELF', source: IND('IDX-05'), filters: hbZdValidFilters(), scopeId: 'self', aggregate: 'sum', unitLabel: '元', dataStatus: 'mapped' },
      { id: 'TEAMXIN', source: IND('IDX-13', {}, { threshold: 3000 }), filters: hbZdValidFilters(), scopeId: 'team', aggregate: 'count', unitLabel: '人', dataStatus: 'mapped' },
      // 出勤率（个人）：新人≥60%、非新人自然月≥40%
      { id: 'ATT', source: IND('IDX-66'), filters: [], scopeId: 'self', aggregate: 'ratio', unitLabel: '%', dataStatus: 'mapped' },
      // 方案目标用：7月新增转正（统计期间为 7 月）
      { id: 'TGT', source: IND('IDX-10'), filters: [], period: { mode: 'fixed', start: '2026-07-01', end: '2026-07-31' }, scopeId: 'self', aggregate: 'countDistinct', unitLabel: '人', dataStatus: 'mapped' },
    ],
    rewards: [
      {
        id: 'r1', name: '准主任月度奖励', flags: FLAGS,
        period: { mode: 'scheme' },
        periodic: {
          periods: { mode: 'calendar', unit: 'month' },
          achievement: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 1)], { label: '本期达成1+1达鑫' }),
          stopWhen: G('and', [C(PER('periodIndex'), 'gte', 3), C(PER('achievedBefore'), 'eq', 0)], { label: '7–8月均未达成1+1达鑫' }),
        },
        eligibility: [
          G('or', [
            G('and', [C(D('NEW-01'), 'isTrue'), C(M('ATT'), 'gte', 60)], { label: '新人' }),
            G('and', [C(D('NEW-01'), 'isFalse'), C(M('ATT'), 'gte', 40)], { label: '非新人（自然月）' }),
          ], { label: '兑现前提：出勤率（每期判定）' }),
        ],
        standard: { mode: 'conditional', pick: 'highest', rows: [
          { id: 'c1', label: '当月本人含下辖人力达成1+1达鑫', condition: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 1)]), output: amt(1000) },
          { id: 'c2', label: '当月本人含下辖人力达成1+2及以上达鑫', condition: G('and', [C(M('SELF'), 'gte', 3000), C(M('TEAMXIN'), 'gte', 2)]), output: amt(2000) },
        ] },
        controls: [{ id: 'x1', type: 'times', max: 3, window: '方案期间内（统计截至9月30日）' }],
      },
    ],
    settlement: {
      ...baseSettlement(), taxConfirmed: true,
      clawbacks: hbZdClawbacks(),
      interpretation: HB_ZD_INTERPRETATION,
    },
    pending: [
      { id: 'p1', path: 'participants.population', kind: 'source', text: '发文未载明准业务经理的选拔标准及名单报送方式。' },
      { id: 'p2', path: 'measures.TEAMXIN', kind: 'definition', text: '“下辖人力”的范围（直辖组或所辖全部团队）发文未载明，当前按所辖全部团队、不含本人配置。' },
      { id: 'p3', path: 'basic.targets', kind: 'business', text: '本方案为季度方案，7月、8月发文分别载明“新增转正120人”“新增转正79人”；方案目标按7月发文登记。' },
    ],
  },

];

/** 方案总额控制随预算金额同步：填写预算金额（未勾选不设预算上限）时启用，上限依据为预算金额 */
schemes.forEach((s) => {
  ensureScopes(s);
  // 回执签收、回单审核截止属于业绩认定时间：与方案的业绩认定时间关联，不在“其他时间节点”中重复登记
  if (!s.policy && s.basic.milestones.some((m) => m.id === 'ms-receipt') && s.basic.milestones.some((m) => m.id === 'ms-cool')) setPolicy(s, { basis: null, signNode: 'ms-receipt', receiptNode: 'ms-cool' });
  const active = !s.basic.budgetUnlimited && !!s.basic.budgetAmount && s.basic.budgetAmount > 0;
  s.settlement.schemeCap.enabled = active;
  s.settlement.schemeCap.base = 'budget';
});
