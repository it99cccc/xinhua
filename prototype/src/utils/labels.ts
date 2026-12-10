/**
 * 共用枚举文案表（页面标签 + 标准原名/子码）
 *
 * 用法：
 *   - 编辑器、规则预览、检查文字用 label（页面标签）；九维视图用 std + code（标准原名与子码），即 stdText(item)。
 *   - 每项结构 LabelItem：{ value 存储值, label 页面标签, std? 标准原名, code? 子码, tip? 悬浮说明, note? 标注, proposed? 标准维度外的扩展项, pending? 保留字段 }
 *   - 常用辅助：
 *       labelOf(LIST, value)      → 页面标签（找不到时返回 value）
 *       itemOf(LIST, value)       → 整条 LabelItem
 *       stdText(item)             → “D07-02 定额”（九维视图用；无子码时只返回原名）
 *       toOptions(LIST)           → antd Select / Radio 的 [{ value, label }]
 *   - 示例：
 *       import { STANDARD_MODES, TIER_METHODS, labelOf, toOptions, stdText, itemOf } from '@/utils/labels';
 *       <Segmented options={toOptions(TIER_METHODS)} />
 *       labelOf(OUTPUT_TYPES, o.type)                     // “比例”
 *       stdText(itemOf(OUTPUT_TYPES, o.type))             // “D07-01 定比”
 *
 * 导出清单：
 *   STANDARD_MODES 奖励标准方式 / TIER_METHODS 累计方式 / CONDITIONAL_PICK 条件分档叠加规则 / CALC_CYCLES 计算周期
 *   OUTPUT_TYPES 奖励值类型 / OBJECT_TYPES 对象类型 / OBJECT_CODES 对象码 / TIE_BREAKS 排名并列处理 / ORG_LEVELS 组织层级字典（ORG_UNIT_LEVELS 机构层级、TEAM_LEVELS 团队层级）
 *   CHANNELS 主渠道 / UNDERTAKE 承接关系 / FILING_STATUS 报备状态 / ORG_BASIS 组织归属口径
 *   SETTLE_METHODS 兑现方式 / PAY_CHANNELS 兑现通道 / TAX_MODES 计税方式 / EVIDENCE_OPTIONS 兑现凭证（兑现证明材料）
 *   REWARD_FORMS 奖励形式（派生）/ OVERFLOW_OPTIONS 预算超出时处理
 *   REWARD_RELATIONS 奖励项关系 / CROSS_SCHEME_POLICY、CROSS_SCHEME_RELATIONS 与同期其他方案的关系
 *   CLAWBACK_TRIGGERS、CLAWBACK_ACTIONS 退出、追回与补还
 *   PERIOD_BASIS 期间基准类型（D04-27 标准枚举 + 扩展项）/ DATA_STATUS 数据可得性 / ISSUE_LEVELS 问题分级
 *   派生：deriveRewardForms / rewardFormsText（奖励形式）、deriveFrequency（兑现频次）、measurePeriodBasis / rewardPeriodBases（期间基准类型）
 *
 * 检查问题定位（utils/checks.ts Issue.path / Issue.focus）：
 *   path 命名：
 *     basic.name / basic.subCategory / basic.channel / basic.orgId / basic.period / basic.budgetAmount / basic.budgetSubject
 *     basic.targets(.<目标id>) / basic.milestones.<节点id> / basic.undertake / basic.parentDoc / basic.filing / basic.files
 *     participants.objectType / participants.eligibility / participants.population
 *     measures.<指标id>
 *     rewards.<奖励项id>.<字段>：period / periodic → 区块 1；eligibility → 区块 2；
 *                               standard / extraParts → 区块 3；controls → 区块 4；
 *                               installments / flags / tax → 兑现与控制 · 各奖励项的兑现设置
 *     settlement.method / settlement.channels / settlement.tax / settlement.evidence / settlement.window → 兑现安排
 *     settlement.schemeCap → 方案总额控制；settlement.relations → 奖励项之间的关系；
 *     settlement.crossScheme → 与同期其他方案的关系；settlement.clawbacks(.<行id>) → 退出、追回与补还
 *   focus = 页面区块锚点（元素 id），由 focusOfPath(path) 换算，见 ISSUE_FOCUS。各页面区块请使用这些 id。
 */
import type { Measure, MeasureSource, Output, PeriodBasis, Scheme, Standard } from '@/types/scheme';
import { dimensions, indicators } from '@/mock/library';
import { activeBaseStandard } from './formula';

export interface LabelItem<V extends string = string> {
  value: V;
  /** 页面标签（编辑器、规则预览、检查文字） */
  label: string;
  /** 标准原名（九维视图） */
  std?: string;
  /** 标准子码，如 D07-02 */
  code?: string;
  /** 悬浮说明 */
  tip?: string;
  /** 标注文字，如“扩展层级”“扩展项” */
  note?: string;
  /** 标准维度之外的扩展项 */
  proposed?: boolean;
  /** 保留字段（界面不显示） */
  pending?: boolean;
}

export const itemOf = <V extends string>(list: readonly LabelItem<V>[], value: V | string | null | undefined): LabelItem<V> | undefined =>
  list.find((x) => x.value === value);
export const labelOf = <V extends string>(list: readonly LabelItem<V>[], value: V | string | null | undefined): string =>
  itemOf(list, value)?.label ?? (value ?? '');
/** 九维视图用：子码 + 标准原名 */
export const stdText = (item?: LabelItem): string => (item ? [item.code, item.std ?? item.label].filter(Boolean).join(' ') : '');
export const toOptions = <V extends string>(list: readonly LabelItem<V>[]) => list.map((x) => ({ value: x.value, label: x.label }));

/* ------------------------------------------------------------------ */
/* 奖励标准                                                             */
/* ------------------------------------------------------------------ */

/** 奖励标准方式（按钮、弹窗统一为“更换奖励标准方式”）；组合计算放在“其他方式”中 */
export const STANDARD_MODES: LabelItem<Standard['mode']>[] = [
  { value: 'fixed', label: '统一标准', std: '固定奖励 / 达标奖励', code: 'D06-08/D06-06' },
  { value: 'tier', label: '区间分档', std: '分档区间（下界、上界、边界开闭）', code: 'D06-33～35' },
  { value: 'conditional', label: '条件分档', std: '子规则引用', code: 'D06-28' },
  { value: 'rank', label: '名次排名', std: '排名（前 N 名／前 N%）/ 排名奖励', code: 'D06-03/D06-07' },
  { value: 'list', label: '批准名单', std: '入围（按批准名单）', code: 'D06-02', note: '名单由外部评选或审批确定' },
  { value: 'pool', label: '奖金池', std: '奖金池分配', code: 'D06-12' },
  { value: 'formula', label: '组合计算', std: '计算公式', code: 'D06-26' },
];

/** 累计方式（区间分档） */
export const TIER_METHODS: LabelItem<'highest' | 'progressive' | 'everyStep'>[] = [
  { value: 'highest', label: '整档适用（择高）', std: '整档适用（择高）', code: 'D07-11', tip: '达到哪一档就整体按该档计算，多档同时满足时取最高档' },
  { value: 'progressive', label: '分段累进', std: '分段累进', code: 'D07-12', tip: '各区间分别按本档标准计算后求和' },
  { value: 'everyStep', label: '每满 N 计奖', std: '累进步长', code: 'D06-36', tip: '每满 N 计奖一次，可累计' },
];

/** 条件分档：多档同时满足时的叠加规则 */
export const CONDITIONAL_PICK: LabelItem<'highest' | 'all'>[] = [
  { value: 'highest', label: '择高', std: '就高取一', code: 'D07-05' },
  { value: 'all', label: '叠加', std: '叠加', code: 'D07-06' },
];

/** 计算周期：存储上 periodic 有值 = 逐期计算 */
export const CALC_CYCLES: LabelItem<'once' | 'periodic'>[] = [
  { value: 'once', label: '一次性计算', std: '一次性计算' },
  { value: 'periodic', label: '逐期计算', std: '分期享受', code: 'D07-10' },
];

/** 奖励值类型（统一标准与档位表共用） */
export const OUTPUT_TYPES: LabelItem<Output['type']>[] = [
  { value: 'amount', label: '定额', std: '定额', code: 'D07-02' },
  { value: 'rate', label: '比例', std: '定比', code: 'D07-01' },
  { value: 'unitPrice', label: '单价', std: '计价（单价×计数量）', code: 'D07-04' },
  { value: 'topUp', label: '差额补足', std: '差额补足', code: 'D07-07' },
  { value: 'goods', label: '实物', std: '实物', code: 'D06-19' },
  { value: 'quota', label: '名额或服务', std: '服务', code: 'D06-20' },
  { value: 'honor', label: '荣誉', std: '荣誉', code: 'D06-21' },
  { value: 'lottery', label: '抽奖次数', std: '随机抽取', code: 'D07-08' },
  { value: 'none', label: '不奖励', std: '不奖励' },
  { value: 'coefficient', label: '系数', std: '系数', code: 'D08-08', note: '仅用于调节系数表' },
];

/* ------------------------------------------------------------------ */
/* 方案对象                                                             */
/* ------------------------------------------------------------------ */

/** 对象类型：人员（营销员、主管等，按职级区分）/ 机构（含团队）。主管与营销员的差别在职级与统计范围，不另设对象类型 */
export const OBJECT_TYPES: LabelItem<Scheme['participants']['objectType']>[] = [
  { value: 'person', label: '人员', std: '人员', tip: '营销员、主管、销售人员等个人；需要限定主管时在“人员条件 · 职级”中选择主管职级' },
  { value: 'org', label: '机构', std: '机构', code: 'D02-03', tip: '中支、支公司、营业部、营业组等机构或团队；奖励发到机构，内部分配办法在“兑现与控制”中登记' },
];
/** 对象码（D02-01～03，子方案编码首段）：由对象类型与职级限定派生，见 utils/fixedRules.ts objectCode */
export const OBJECT_CODES: LabelItem<'01' | '02' | '03'>[] = [
  { value: '01', label: '业务员/营销员', std: '业务员/营销员', code: 'D02-01' },
  { value: '02', label: '主管', std: '团队长/主管', code: 'D02-02' },
  { value: '03', label: '机构', std: '机构', code: 'D02-03' },
];

/** 排名并列处理的预置选项（可自定义） */
export const TIE_BREAKS = ['并列者同奖，后续名次顺延', '并列者同奖，后续名次不顺延', '并列者平分所占名次的奖励', '按先达成时间排序'] as const;

/**
 * 组织层级字典（D02 粒度 L1～L6 + 扩展层级）
 *   kind: standard 标准层级 / extended 扩展层级
 *   use:  org 可作“每个机构”的层级 / team 可作“每个团队”的层级 / person 明细层级
 * 页面名称以机构层级码表为准。
 */
export interface OrgLevelItem extends LabelItem<string> {
  layer?: string;
  kind: 'standard' | 'extended';
  use: 'org' | 'team' | 'person';
  /** 数据缺口：接入前不参与自动兑现 */
  dataGap?: boolean;
}
export const ORG_LEVELS: OrgLevelItem[] = [
  { value: '分公司', label: '分公司', layer: 'L1', std: '分公司', code: 'D02-04', kind: 'standard', use: 'org' },
  { value: '中支', label: '中支', layer: 'L2', std: '中支', code: 'D02-05', kind: 'standard', use: 'org' },
  { value: '服务部', label: '服务部', layer: 'L3', std: '服务部', code: 'D02-06', kind: 'standard', use: 'org' },
  { value: '营业部', label: '营业部', layer: 'L4', std: '营业部', code: 'D02-07', kind: 'standard', use: 'team', dataGap: true, note: '数据未接入，接入前不参与自动兑现' },
  { value: '营业组', label: '营业组', layer: 'L5', std: '营业组', code: 'D02-08', kind: 'standard', use: 'team' },
  { value: '业务员', label: '业务员', layer: 'L6', std: '代理人', code: 'D02-09', kind: 'standard', use: 'person' },
  { value: '支公司', label: '支公司', std: '支公司', code: 'D01-06', kind: 'extended', use: 'org', note: '扩展层级' },
  { value: '营业区', label: '营业区', std: '营业区', kind: 'extended', use: 'team', proposed: true, note: '扩展层级' },
  { value: '直辖组', label: '直辖组', std: '直辖组', kind: 'extended', use: 'team', proposed: true, note: '扩展层级' },
];
/** “每个机构”可选层级（封顶“每个机构”也只列这些） */
export const ORG_UNIT_LEVELS = ORG_LEVELS.filter((x) => x.use === 'org');
/** “每个团队”可选层级 */
export const TEAM_LEVELS = ORG_LEVELS.filter((x) => x.use === 'team');
/** 九维显示：“L2 中支” */
export const orgLevelStd = (level: string) => { const x = ORG_LEVELS.find((i) => i.value === level); return x ? [x.layer, x.std].filter(Boolean).join(' ') : level; };

/* ------------------------------------------------------------------ */
/* 基本信息                                                             */
/* ------------------------------------------------------------------ */

/** 业务渠道的界面名称。旧台账的银代键仍用于审批、预算池及指标引用。 */
import { PLAN_CHANNELS, channelDisplayName } from './channels';
export { channelDisplayName } from './channels';

export const CHANNELS: LabelItem<Scheme['basic']['channel']>[] = PLAN_CHANNELS.map(value => ({
  value, label: channelDisplayName(value), code: 'D01-05',
  ...(value === '财富' ? { proposed: true } : { std: channelDisplayName(value) }),
}));

/** 承接关系（D01-07）：页面不显示编码 */
export const UNDERTAKE: LabelItem<Scheme['basic']['undertake']>[] = [
  { value: '01', label: '直接推动型', std: '直接推动型', code: 'D01-07 01' },
  { value: '02', label: '总分联动型', std: '总分联动型', code: 'D01-07 02' },
];

/** 报备状态（D01-16） */
export const FILING_STATUS: LabelItem<'未报备' | '已报备' | '免报备'>[] = (['未报备', '已报备', '免报备'] as const)
  .map((v) => ({ value: v, label: v, std: v, code: 'D01-16' }));

/** 组织归属口径（D01-13） */
export const ORG_BASIS: LabelItem<Scheme['basic']['orgBasis']>[] = [
  { value: 'latest', label: '最新架构', std: '最新（按当前架构）', code: 'D01-13' },
  { value: 'history', label: '历史架构（事件时点）', std: '历史（按事件发生时点架构）', code: 'D01-13' },
  { value: 'both', label: '两者均可', std: '两者均可', code: 'D01-13' },
];

/* ------------------------------------------------------------------ */
/* 兑现安排                                                             */
/* ------------------------------------------------------------------ */

/** 兑现方式（D06-14～17），tip 为标准说明原文 */
export const SETTLE_METHODS: LabelItem<NonNullable<Scheme['settlement']['method']>>[] = [
  { value: 'auto', label: '自动兑现', std: '自动兑现', code: 'D06-14', tip: '严格按立项规则取同口径数据自动计算；规则须与立项一致，结果直接入账' },
  { value: 'semi', label: '半自动兑现', std: '半自动兑现', code: 'D06-15', tip: '系统算后支持手工调整；调整须留痕可回溯' },
  { value: 'manual', label: '手工兑现', std: '手工兑现', code: 'D06-16', tip: '支持手工上传兑现结果；上传表须含对象编码与金额' },
  { value: 'reimburse', label: '报销制', std: '报销制', code: 'D06-17', tip: '先发生费用、后凭票在规则额度内报销，实报实销且不超过标准额' },
];

/** 兑现通道（可多选）；兑现方式为报销制时自动为“费用报销” */
export const PAY_CHANNELS: LabelItem<Scheme['settlement']['channels'][number]>[] = [
  { value: '佣金加款', label: '佣金加款', std: '现金奖金（佣金加款）', code: 'D06-18' },
  { value: '预算划拨', label: '预算划拨', std: '预算下拨', code: 'D06-10', tip: '以预算形式划拨下级机构，不直达个人' },
  { value: '费用报销', label: '费用报销', std: '现金奖金（费用报销）', code: 'D06-18' },
];

type PoolStandard = Extract<Standard, { mode: 'pool' }>;
export const POOL_REMAINDER: LabelItem<NonNullable<PoolStandard['shareCapRemainder']>>[] = [
  { value: 'redistribute', label: '按分配依据重新分给未达上限对象' },
  { value: 'hold', label: '保留余额' },
  { value: 'review', label: '按核定分配清单确认' },
];
export const POOL_CAP_ORDER: LabelItem<NonNullable<PoolStandard['capOrder']>>[] = [
  { value: 'shareFirst', label: '先处理奖金池占比上限' },
  { value: 'amountFirst', label: '先处理指标金额上限' },
  { value: 'together', label: '同时应用两项上限' },
  { value: 'review', label: '按核定分配清单确认' },
];

/** 计税方式（D06-42）；方案级为默认值，奖励项可覆盖 */
export const TAX_MODES: LabelItem<Scheme['settlement']['tax']>[] = [
  { value: '合并佣金计税', label: '合并佣金计税', std: '合并佣金计税', code: 'D06-42' },
  { value: '单独计税', label: '单独计税', std: '单独计税', code: 'D06-42' },
  { value: '不涉及', label: '不涉及', std: '不涉及' },
];

/** 兑现凭证（兑现证明材料）：D06-31 预置项 + 扩展项 */
export const EVIDENCE_OPTIONS: LabelItem[] = [
  ...['签到表', '现场照片', 'PPT', '结训名单', '邀约记录', '系统流水'].map((v) => ({ value: v, label: v, std: v, code: 'D06-31' })),
  { value: '发票', label: '发票', std: '发票', proposed: true },
  { value: '评选结果审批单', label: '评选结果审批单', std: '评选结果审批单', proposed: true },
];

/** 预算超出时处理：必选，不预设 */
export const OVERFLOW_OPTIONS: LabelItem<NonNullable<Scheme['settlement']['schemeCap']['overflow']>>[] = [
  { value: 'prorate', label: '按“上限 ÷ 应发合计”同比例折算', std: '封顶保底（超预算同比例打折）', code: 'D09-02' },
  { value: 'priority', label: '分层兑付：指定奖励项全额，余额按比例', std: '封顶内分层兑付顺序', code: 'D09-08' },
  { value: 'truncate', label: '先到先得，额满即止', std: '先到先得／额满即止', code: 'D09-09' },
  { value: 'warn', label: '仅预警，人工处理', std: '仅预警，人工处理' },
];
export const FIRST_COME_REMAINDER = [
  { value: 'partial', label: '尾笔按剩余额度部分兑现' },
  { value: 'stop', label: '尾笔不足时停止兑现' },
] as const;

/** 奖励形式（D06-18～22），由各档奖励值类型派生，只读 */
export const REWARD_FORMS: LabelItem<'奖金' | '实物' | '服务' | '荣誉' | '抽奖' | '扣减'>[] = [
  { value: '奖金', label: '奖金', std: '现金奖金', code: 'D06-18' },
  { value: '实物', label: '实物', std: '实物', code: 'D06-19' },
  { value: '服务', label: '服务', std: '服务', code: 'D06-20' },
  { value: '荣誉', label: '荣誉', std: '荣誉', code: 'D06-21' },
  { value: '抽奖', label: '抽奖', std: '随机/抽奖发放', code: 'D06-13', note: '奖品形式以开奖结果为准' },
  { value: '扣减', label: '扣减', std: '扣减', code: 'D06-22' },
];
const formOfOutput = (t: Output['type']): (typeof REWARD_FORMS)[number]['value'] | null =>
  ({ amount: '奖金', rate: '奖金', unitPrice: '奖金', topUp: '奖金', goods: '实物', quota: '服务', honor: '荣誉', lottery: '抽奖', none: null, coefficient: null } as const)[t];

const outputsOf = (s: Standard | undefined): Output[] => {
  if (!s) return [];
  switch (s.mode) {
    case 'fixed': return [s.output];
    case 'tier': return s.rows.map((r) => r.output);
    case 'conditional': return s.rows.map((r) => r.output);
    case 'rank': return s.rows.map((r) => r.output);
    case 'list': return s.outputByLevel.map((x) => x.output);
    case 'pool': return [{ type: 'amount', value: s.poolAmount }];
    case 'formula': {
      const base = activeBaseStandard(s);
      return base ? outputsOf(base) : [{ type: 'amount', value: { kind: 'single', value: null } }];
    }
  }
};

/** 奖励明确为非现金且没有资金拆分、折现或扣减时，可以不登记资金通道。 */
export function hasOnlyNonCashRewards(scheme: Pick<Scheme, 'rewards'>): boolean {
  return scheme.rewards.length > 0 && scheme.rewards.every(({ standard, extraParts, controls }) =>
    !controls.some(({ type }) => type === 'deduct') && [standard, ...(extraParts ?? []).map(part => part.standard)].every(item => {
      if (!item || item.mode === 'formula' || (item.mode === 'tier' && item.rows.some(row => row.fundingSplit?.length))) return false;
      const outputs = outputsOf(item);
      return outputs.some(output => output.type !== 'none') && outputs.every(output =>
        output.type === 'none' || output.type === 'honor' || output.type === 'goods' || (output.type === 'quota' && !output.cashAlt));
    }));
}

export function defaultPayChannels(scheme: Pick<Scheme, 'participants' | 'rewards'>): Scheme['settlement']['channels'] {
  if (hasOnlyNonCashRewards(scheme)) return [];
  return [scheme.participants.objectType === 'org' ? '预算划拨' : '佣金加款'];
}

export function effectivePayChannels(scheme: Pick<Scheme, 'settlement' | 'participants' | 'rewards'>): Scheme['settlement']['channels'] {
  const { method, channels } = scheme.settlement;
  if (method === 'reimburse') return ['费用报销'];
  return channels.length ? channels : defaultPayChannels(scheme);
}

/** 奖励形式派生：[{ form: '奖金', rewards: ['准主任月度奖励'] }, …] */
export function deriveRewardForms(s: Pick<Scheme, 'rewards'>) {
  const map = new Map<string, string[]>();
  s.rewards.forEach((r) => {
    const forms = new Set<string>();
    [r.standard, ...(r.extraParts ?? []).map((p) => p.standard)].forEach((st) => outputsOf(st).forEach((o) => { const f = formOfOutput(o.type); if (f) forms.add(f); }));
    if (r.controls.some((c) => c.type === 'deduct')) forms.add('扣减');
    forms.forEach((f) => map.set(f, [...(map.get(f) ?? []), r.name]));
  });
  return REWARD_FORMS.filter((f) => map.has(f.value)).map((f) => ({ form: f.value, item: f, rewards: map.get(f.value)! }));
}
/** “奖金：准主任月度奖励；实物：出勤奖” */
export const rewardFormsText = (s: Pick<Scheme, 'rewards'>) => deriveRewardForms(s).map((x) => `${x.form}：${x.rewards.join('、')}`).join('；');

/** 兑现频次派生（由各奖励项计算周期与分期兑现汇总，只读）：[{ reward, text }] */
export function deriveFrequency(s: Pick<Scheme, 'rewards'>) {
  return s.rewards.map((r) => {
    const cycle = !r.periodic ? '一次性' : r.periodic.periods.mode === 'calendar' ? (r.periodic.periods.unit === 'quarter' ? '按季核算' : '按月核算') : `按个人考核期核算（${r.periodic.periods.count}期）`;
    const batches = r.installments?.length ? r.installments.map(p=>p.label || p.when).filter(Boolean).join('、') : '';
    const payout = r.installments?.length ? '分'+r.installments.length+'期兑现'+(batches ? '（'+batches+'）':'') : r.periodic ? '兑现批次未单列' : '';
    return {reward:r.name,text:[cycle,payout].filter(Boolean).join('，')};
  });
}

/* ------------------------------------------------------------------ */
/* 兼得关系                                                             */
/* ------------------------------------------------------------------ */

/** 奖励项之间的关系；可重复享受时 D06-29 填 0 */
export const REWARD_RELATIONS: LabelItem<Scheme['settlement']['relations'][number]['relation']>[] = [
  { value: 'both', label: '可重复享受', std: '无互斥', code: '0' },
  { value: 'highest', label: '择高享受', note: '同一奖励对象同时达标，比较可比金额，领取较高的一项。', std: '本方案内规则间（取就高）', code: 'D09-15' },
  { value: 'exclusive', label: '按优先顺序享受', note: '同时达标时只发指定的优先项；只有一项达标时发该项。', std: '本方案内规则间（二选一）', code: 'D09-15' },
  { value: 'highestEach', label: '按被统计单位择高', std: '本方案内规则间（取就高）', code: 'D09-15', note: '同一网点、同一张保单同时满足两个奖励项时，各取较高的一项；适用于按网点数、保单件数计奖的奖励项' },
];

export function rewardRelationText(row: Scheme['settlement']['relations'][number], name: (id: string) => string) {
  if (row.relation !== 'exclusive') return labelOf(REWARD_RELATIONS, row.relation);
  return row.priorityRewardId && [row.a, row.b].includes(row.priorityRewardId)
    ? '同时达标优先发「' + name(row.priorityRewardId) + '」' : '不可兼得（待指定优先奖励项）';
}

/** 与同期其他方案的关系（必选，不设默认值） */
export const CROSS_SCHEME_POLICY: LabelItem<'allBoth' | 'specified'>[] = [
  { value: 'allBoth', label: '与同期全部方案可重复享受', std: '无互斥', code: '0' },
  { value: 'specified', label: '逐项指定方案与兼得关系', std: '跨方案（本年度）', code: 'D09-17' },
];
/** 与指定方案的关系（逐条登记） */
export const CROSS_SCHEME_RELATIONS: LabelItem<Scheme['settlement']['crossScheme'][number]['relation']>[] = [
  { value: 'exclusive', label: '与指定方案不可兼得', std: '跨方案（本年度）', code: 'D09-17' },
  { value: 'highest', label: '与指定方案择高享受', std: '跨方案（本年度）', code: 'D09-17' },
  { value: 'deductPaid', label: '本方案扣除对方已发金额', std: '跨方案（本年度）', code: 'D09-17' },
  { value: 'both', label: '可重复享受', std: '无互斥', code: '0' },
];

/* ------------------------------------------------------------------ */
/* 退出、追回与补还（D09-24～27）                                       */
/* ------------------------------------------------------------------ */

export const CLAWBACK_TRIGGERS: LabelItem[] = [
  { value: '预发后实际未达', label: '预发后实际未达（预发扣回）', std: '预发扣回', code: 'D09-24' },
  { value: '退保/失效', label: '退保/失效（退保/失效追回）', std: '退保/失效追回', code: 'D09-25' },
  { value: '犹豫期撤单', label: '犹豫期撤单（退保/失效追回）', std: '退保/失效追回', code: 'D09-25' },
  { value: '离职/解约', label: '离职/解约（离职/解约处理）', std: '离职追回', code: 'D09-26' },
  { value: '前期扣罚后达标', label: '前期扣罚后达标（跨期补还）', std: '跨期补还', code: 'D09-27' },
  { value: '违规/套利', label: '违规/套利', std: '套利风险约束', code: 'D09-01' },
];
export const CLAWBACK_ACTIONS: LabelItem<Scheme['settlement']['clawbacks'][number]['action']>[] = [
  { value: '未兑现部分不予兑现', label: '未兑现部分不予兑现', std: '未兑现部分不予兑现', code: 'D09-26' },
  { value: '按比例追回', label: '按比例追回', std: '按比例追回' },
  { value: '全额追回', label: '全额追回', std: '全额追回' },
  { value: '按实际重算、追回差额', label: '按实际重算、追回差额', std: '按实际重算、追回差额', code: 'D09-24/D09-25' },
  { value: '补还原扣罚', label: '跨期补还', std: '跨期补还／冲销', code: 'D09-27' },
];
/** 个人对象新建方案预置行 */
export const PRESET_LEAVE_CLAWBACK = { trigger: '离职/解约', action: '未兑现部分不予兑现' as const, note: '依据：管理办法，以在职为前提' };

/* ------------------------------------------------------------------ */
/* 期间基准类型（D04-27）                                               */
/* ------------------------------------------------------------------ */

export const PERIOD_BASIS: LabelItem<'承保日' | '预收日' | '生效日' | '交易日' | '节点日' | '签约日' | '事件日'>[] = [
  { value: '承保日', label: '承保日', std: '承保日', code: 'D04-27' },
  { value: '预收日', label: '预收日', std: '预收日', code: 'D04-27' },
  { value: '生效日', label: '生效日', std: '生效日', proposed: true },
  { value: '交易日', label: '交易日', std: '交易日', code: 'D04-27' },
  { value: '节点日', label: '节点日', std: '节点日', code: 'D04-27' },
  { value: '签约日', label: '签约日', std: '签约日', proposed: true },
  { value: '事件日', label: '事件日', std: '事件日', proposed: true },
];
/** 指标的期间基准类型：取附加筛选中 D04-27 的取值；未设置返回 undefined（按指标定义默认） */
export const measurePeriodBasis = (m: Pick<Measure, 'filters'>): string | undefined => {
  const c = m.filters.find((f) => f.field.kind === 'dimension' && f.field.dimensionId === 'D04-27');
  return c ? (Array.isArray(c.value) ? c.value.join('、') : String(c.value ?? '')) || undefined : undefined;
};
/**
 * 相对期间起点字段的页面称谓：“代理人入司时间”统一称“签约日”。
 */
export const ANCHOR_ALIAS: Record<string, string> = { 'D05-03': '签约日' };
export const anchorLabel = (dimensionId: string | undefined, fallback = '事件日') =>
  (dimensionId && ANCHOR_ALIAS[dimensionId]) || dimensions.find((d) => d.id === dimensionId)?.name || fallback;
/**
 * 条件字段的页面称谓：D05-03 统一称“签约日”（同 ANCHOR_ALIAS）；D04-21 提示文字统一为“回单完成日”。
 * 编辑页、规则预览显示“称谓（标准字段名）”；九维视图行名保留标准原名。
 */
export const FIELD_ALIAS: Record<string, string> = { 'D05-03': '签约日', 'D04-21': '回单完成日' };
export const dimDisplayName = (dimensionId: string) => {
  const name = dimensions.find((d) => d.id === dimensionId)?.name ?? '未识别的字段';
  if (dimensionId === 'D04-30') return `${name}（档位）`;
  return FIELD_ALIAS[dimensionId] ? `${FIELD_ALIAS[dimensionId]}（${name}）` : name;
};
/** 起点字段下拉选项：有统一称谓的显示“称谓（标准字段名）” */
export const anchorOptions = (list: { id: string; name: string }[]) =>
  list.map((d) => ({ value: d.id, label: ANCHOR_ALIAS[d.id] ? `${ANCHOR_ALIAS[d.id]}（${d.name}）` : d.name }));

/**
 * 期间基准类型默认值（由指标定义带出）：
 *   业绩类指标（保费、件数、FYC）→ 承保日；其他指标不预设。
 */
export function defaultPeriodBasis(src: MeasureSource): PeriodBasis | undefined {
  const ind = indicators.find((i) => i.id === src.indicatorId);
  if (!ind) return undefined;
  if (ind.perf) return '承保日';
  return undefined;
}
/** 指标的期间基准类型：已设置取设置值，未设置取指标定义的默认值 */
export const measurePeriodBasisOrDefault = (m: Pick<Measure, 'filters' | 'source'>): string | undefined =>
  measurePeriodBasis(m) ?? defaultPeriodBasis(m.source);
/** 默认期间基准类型的页面标注 */
export const DEFAULT_BASIS_MARK = '（默认值）';
/** 指标期间基准类型的页面文字：已设置 → 取值；未设置 → “承保日（默认值）”；无默认值 → 未设置 */
export const periodBasisText = (m: Pick<Measure, 'filters' | 'source'>) => {
  const v = measurePeriodBasis(m);
  if (v) return v;
  const d = defaultPeriodBasis(m.source);
  return d ? `${d}${DEFAULT_BASIS_MARK}` : '未设置';
};
/** 奖励项所引用指标的期间基准类型页面文字（去重；仅由默认值得到的取值标注“默认值”） */
export const rewardPeriodBasisText = (measures: Measure[], measureIds: string[], empty = '未设置') => {
  const used = measures.filter((m) => measureIds.includes(m.id));
  const map = new Map<string, boolean>();
  used.forEach((m) => {
    const set = measurePeriodBasis(m);
    const v = set ?? defaultPeriodBasis(m.source);
    if (v) map.set(v, (map.get(v) ?? false) || !!set);
  });
  return map.size ? [...map].map(([v, explicit]) => (explicit ? v : `${v}${DEFAULT_BASIS_MARK}`)).join('、') : empty;
};
/** 奖励项所引用指标的期间基准类型（去重，未设置的按指标定义默认值）；长度 > 1 时提示“本奖励项所用指标的期间基准类型不一致，请核对” */
export const rewardPeriodBases = (measures: Measure[], measureIds: string[]) =>
  [...new Set(measures.filter((m) => measureIds.includes(m.id)).map(measurePeriodBasisOrDefault).filter((x): x is string => !!x))];

/* ------------------------------------------------------------------ */
/* 数据可得性、问题分级                                                 */
/* ------------------------------------------------------------------ */

export const DATA_STATUS: (LabelItem<'mapped' | 'pending' | 'import' | 'gap'> & { color: string })[] = [
  { value: 'mapped', label: '已接入', color: 'green', tip: '源数据已接入，可自动取数' },
  { value: 'pending', label: '未接入', color: 'gold', tip: '口径已定义，源数据尚未接入；接入前须在兑现前导入数据' },
  { value: 'import', label: '需导入数据', color: 'blue', tip: '不在源系统中的数据，兑现前导入（凭证、名单、认定结果等）' },
  { value: 'gap', label: '无数据源', color: 'red', tip: '源系统无该数据，不能自动兑现' },
];

export const ISSUE_LEVELS: (LabelItem<'error' | 'warn' | 'info'> & { alert: 'error' | 'warning' | 'info'; color: string })[] = [
  { value: 'error', label: '必须处理', alert: 'error', color: 'red' },
  { value: 'warn', label: '提交时需说明', alert: 'warning', color: 'gold' },
  { value: 'info', label: '提示', alert: 'info', color: 'blue' },
];

/* ------------------------------------------------------------------ */
/* 问题定位：path → 页面区块锚点                                        */
/* ------------------------------------------------------------------ */

export const ISSUE_FOCUS = {
  basicBudget: 'basic-budget',
  basicOverview: 'basic-overview', //           方案概况
  basicTarget: 'basic-target', //               方案目标
  basicUndertake: 'basic-undertake', //         承接关系、上级发文与报备
  basicFiles: 'basic-files', //                 关联文件与附件
  participantsObject: 'participants-object', // 对象类型与机构范围
  participantsRoster: 'participants-roster', // 参与名单
  participantsEligibility: 'participants-eligibility', // 参与条件
  participantsScopes: 'participants-scopes', // 统计范围
  participantsPeriods: 'participants-periods', // 统计期间与业绩认定
  participantsPolicy: 'participants-policy', // 方案级业绩认定
  measure: (id: string) => `measure-${id}`, //  指标卡片
  rewardAdd: 'reward-add', //                    新增奖励项
  rewardObject: 'reward-object', //             区块 1 统计期间与计算周期
  rewardEligibility: 'reward-eligibility', //   区块 2 本项条件
  rewardStandard: 'reward-standard', //         区块 3 奖励标准
  rewardCopy: 'reward-copy-review', //          复制奖励项核对
  rewardControl: 'reward-control', //           区块 4 限制与调整
  rewardRelease: 'settlement-reward-release', // 兑现与控制 · 各奖励项的兑现设置（分期兑现、计入、计税）
  rewardInstallments: (id: string) => `settlement-reward-release-${id}`,
  dataPreparation: 'review-data-preparation',
  settlementArrangement: 'settlement-arrangement', // 兑现安排
  settlementEvidence: 'settlement-evidence',
  settlementPayee: 'settlement-payee', //         领取与分配
  schemeCap: 'scheme-cap', //                   方案总额控制
  settlementRelations: 'settlement-relations', // 奖励项之间的关系
  settlementCross: 'settlement-cross', //       与同期其他方案的关系
  settlementClawbacks: 'settlement-clawbacks', // 退出、追回与补还
} as const;

export const rewardStandardControl = {
  tier: (rowId: string, index: number) => `reward-tier-${rowId}-${index}`,
  rank: (rowId: string) => `reward-rank-${rowId}`,
} as const;
export const PARTICIPANT_ROSTER_NAME = 'participants-roster-name';
export const coefficientRangeControl = (controlId: string, index: number) => `reward-coefficient-${controlId}-${index}`;

/** 由问题 path 换算页面区块锚点 */
export function focusOfPath(path?: string): string | undefined {
  if (!path) return undefined;
  const [sec, id, field] = path.split('.');
  const F = ISSUE_FOCUS;
  if (sec === 'basic') {
    if (id === 'budgetAmount' || id === 'budgetSubject') return F.basicBudget;
    if (id === 'targets' || id === 'noTarget') return F.basicTarget;
    if (id === 'undertake' || id === 'parentDoc' || id === 'filing' || id === 'budgetSplit' || id === 'orgBasis') return F.basicUndertake;
    if (id === 'files') return F.basicFiles;
    return F.basicOverview;
  }
  if (sec === 'participants' && id === 'policy') return F.participantsPolicy;
  if (sec === 'participants' && id === 'population') return F.participantsRoster;
  if (sec === 'participants' && id === 'scopeFilters' && field) return `person-box-${field}`;
  if (sec === 'participants') return id === 'eligibility' ? F.participantsEligibility : id === 'scopes' ? F.participantsScopes : id === 'periods' ? F.participantsPeriods : F.participantsObject;
  if (sec === 'measures') return id ? F.measure(id) : undefined;
  if (sec === 'rewards') {
    if (field === 'copy') return F.rewardCopy;
    if (['period', 'periodic'].includes(field)) return F.rewardObject;
    if (field === 'eligibility') return F.rewardEligibility;
    if (field === 'standard' || field === 'extraParts' || field === 'recordProcessing') return F.rewardStandard;
    if (field === 'controls') return F.rewardControl;
    if (field === 'organizationPayout') return F.settlementPayee;
    if (field === 'installments') return F.rewardInstallments(id);
    if (field === 'flags' || field === 'tax') return F.rewardRelease;
    return undefined;
  }
  if (sec === 'settlement') {
    if (id === 'schemeCap') return F.schemeCap;
    if (id === 'relations') return F.settlementRelations;
    if (id === 'redistribution') return F.settlementPayee;
    if (id === 'crossScheme') return F.settlementCross;
    if (id === 'clawbacks') return F.settlementClawbacks;
    return F.settlementArrangement;
  }
  return undefined;
}
