/**
 * 统计方式“达标次数”：按月（季）逐期判断指标是否达到门槛，统计连续或累计达标的期数。
 * 说明文字示例：“FYC ≥ 10,000元的连续达标月数（自2024年1月起算，截至当月）”。
 */
import type { AchieveCountMode, CountOf, IndicatorDef, Measure, MeasureSource, RewardItem, Scheme } from '@/types/scheme';

export const isAchieveCount = (m?: Pick<Measure, 'statMode'>): m is Pick<Measure, 'statMode'> & { statMode: AchieveCountMode } => m?.statMode?.kind === 'achieveCount';

export const blankAchieveCount = (): AchieveCountMode => ({ kind: 'achieveCount', unit: 'month', op: '≥', value: null, mode: 'consecutive' });

export const ACHIEVE_MODES = [
  { value: 'consecutive', label: '连续达标' },
  { value: 'cumulative', label: '累计达标' },
] as const;

const monthText = (ym: string) => {
  const [y, m] = ym.split('-');
  return `${y}年${Number(m)}月`;
};

/** 起算月份：未设置时为方案期间起点 */
export function achieveFrom(mode: AchieveCountMode, scheme?: Pick<Scheme, 'basic'>): string | undefined {
  return mode.from ?? scheme?.basic.periodStart?.slice(0, 7) ?? undefined;
}

/** 达标次数的口径说明；baseName 为指标名称，reward 用于判断“截至当期” */
export function achieveCountText(mode: AchieveCountMode, baseName: string, unitLabel: string, scheme?: Pick<Scheme, 'basic'>, reward?: Pick<RewardItem, 'periodic'>): string {
  const threshold = mode.value == null ? '门槛未填写' : `${mode.op} ${mode.value.toLocaleString('zh-CN')}${unitLabel === '是/否' ? '' : unitLabel}`;
  const per = mode.unit === 'quarter' ? '季数' : '月数';
  const from = mode.from ? monthText(mode.from) : '方案期间起点';
  const upto = reward?.periodic ? (mode.unit === 'quarter' ? '当季' : '当月') : '统计期末';
  return `${baseName} ${threshold}的${mode.mode === 'cumulative' ? '累计' : '连续'}达标${per}（自${from}起算，截至${upto}）`;
}

/** 配置检查：门槛未填写、起算月份晚于方案期间起点 */
export function achieveCountProblems(mode: AchieveCountMode, scheme: Pick<Scheme, 'basic'>): string[] {
  const out: string[] = [];
  if (mode.value == null) out.push('达标次数的达标门槛未填写');
  const start = scheme.basic.periodStart?.slice(0, 7);
  if (mode.from && !/^\d{4}-\d{2}$/.test(mode.from)) out.push('达标次数的起算月份格式不正确');
  else if (mode.from && start && mode.from > start) out.push(`达标次数的起算月份（${monthText(mode.from)}）晚于方案期间起点，请核对`);
  return out;
}

/**
 * 由逐月（逐季）实际值计算达标次数：values 按期次顺序排列，截至最后一期。
 * 连续达标：从最后一期往前数连续达标的期数；累计达标：达标期数合计。
 */
export function countAchieved(mode: AchieveCountMode, values: readonly (number | null)[]): number | null {
  if (mode.value == null) return null;
  const v = mode.value;
  const hit = (x: number) => ({ '≥': x >= v, '>': x > v, '=': x === v, '<': x < v, '≤': x <= v })[mode.op];
  if (mode.mode === 'cumulative') return values.filter((x) => x != null && hit(x)).length;
  let n = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const x = values[i];
    if (x == null || !hit(x)) break;
    n++;
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* 达标统计类指标（构建方式“达标统计”）                                  */
/* 规则：改变计量单位的是指标；只改变统计谁、统计哪段时间的是取值。        */
/* 达标次数（次）、达标人数/个数（人、个）在指标构建中定义；方案在使用位置   */
/* 只选统计对象、统计期间与起算月份。                                      */
/* ------------------------------------------------------------------ */

type CountMeasure = Pick<Measure, 'source'> & Partial<Pick<Measure, 'statMode' | 'countFrom'>>;

/** 达标人数（个数）可选的计数单位：人，或统计对象中的团队、网点、机构 */
export const COUNT_OBJECT_UNITS = ['人', '营业组', '营业部', '营业区', '团队', '网点', '机构', '中支', '支公司'] as const;

export const isCountDef = (d?: { source: MeasureSource }) => !!d?.source.countOf;
/** 计量单位：达标次数为“次”，达标人数为“人”，其余计数单位为“个” */
export const countUnitLabel = (c: Pick<CountOf, 'kind' | 'objectUnit'>) => c.kind === 'periods' ? '次' : (c.objectUnit ?? '人') === '人' ? '人' : '个';

const amountText = (v: number | null, unit: string) => v == null ? '门槛未填写' : `${v.toLocaleString('zh-CN')}${unit === '是/否' ? '' : unit}`;
/** 统计量名称：连续达标月数 / 累计达标季数 / 达标人数 / 达标营业部个数 */
export const countMeasureWord = (c: CountOf) => c.kind === 'periods'
  ? `${c.streak === 'cumulative' ? '累计' : '连续'}达标${c.unit === 'quarter' ? '季数' : '月数'}`
  : (c.objectUnit ?? '人') === '人' ? '达标人数' : `达标${c.objectUnit}个数`;

/** 自动名称，如“FYC≥10,000元连续达标月数”“期交保费≥50,000元达标人数” */
export const countSuggestName = (c: CountOf) => `${c.base.name}${c.op}${amountText(c.value, c.base.unit)}${countMeasureWord(c)}`;

/** 口径全文中的“达标统计”说明 */
export function countDefLines(c: CountOf): { label: string; text: string }[] {
  const threshold = `${c.base.name} ${c.op} ${amountText(c.value, c.base.unit)}`;
  const lines = [
    { label: '构成方式', text: c.kind === 'periods' ? '达标次数（以判定指标的取值逐期判断是否达标，再计数）' : '达标人数（以判定指标的取值逐个判断是否达标，再计数）' },
    { label: '判定指标', text: !c.base.id ? '未选择' : `${c.base.name}（${c.base.kind === 'base' ? '基础指标' : c.base.kind === 'common' ? '常用指标' : '自定义指标'}${c.base.version ? ' v' + c.base.version : ''}）` },
    { label: '达标门槛', text: threshold },
  ];
  if (c.kind === 'periods') lines.push({ label: '统计什么', text: `按${c.unit === 'quarter' ? '季' : '月'}逐期判断是否达标，统计${c.streak === 'cumulative' ? '累计达标的期数' : '截至末期往前连续达标的期数'}；单位：次` },
    { label: '起算与截至', text: '起算月份在方案引用处设置（可早于方案期间，不设为方案期间起点）；奖励项逐期计算时截至当期' });
  else lines.push({ label: '统计什么', text: `逐个${c.objectUnit ?? '人'}判断是否达标，统计达标的${(c.objectUnit ?? '人') === '人' ? '人数；单位：人' : `${c.objectUnit}个数；单位：个`}` },
    { label: '统计对象', text: '统计谁（如下辖团队、增员关系）在方案引用处选择；统计对象为本人时取值为 1 或 0' });
  return lines;
}

/** 指标构建时的问题（保存前核对） */
export function countDefProblem(c: CountOf): string | undefined {
  if (!c.base.id) return '请选择判定指标';
  if (c.value == null) return '请填写达标门槛';
  if (c.kind === 'objects' && !c.objectUnit) return '请选择计数单位';
}

/**
 * 方案指标的达标次数设置：新写法（达标统计类指标 + 起算月份）或旧写法（统计方式“达标次数”）。
 * 两者计算与说明文字一致，供试算、说明、配置检查共用。
 */
export function countModeOf(m?: CountMeasure): AchieveCountMode | undefined {
  if (!m) return;
  if (m.statMode?.kind === 'achieveCount') return m.statMode;
  const c = m.source.countOf;
  if (c?.kind !== 'periods') return;
  return { kind: 'achieveCount', unit: c.unit ?? 'month', op: c.op, value: c.value, mode: c.streak ?? 'consecutive', from: m.countFrom ?? null };
}
export const isPeriodCount = (m?: CountMeasure) => !!countModeOf(m);
export const isObjectCount = (m?: CountMeasure) => m?.source.countOf?.kind === 'objects';

/** 起算与截至的说明：“（自2024年1月起算，截至当月）” */
export function countSpanText(mode: AchieveCountMode, reward?: Pick<RewardItem, 'periodic'>): string {
  const from = mode.from ? monthText(mode.from) : '方案期间起点';
  const upto = reward?.periodic ? (mode.unit === 'quarter' ? '当季' : '当月') : '统计期末';
  return `（自${from}起算，截至${upto}）`;
}

/** 新建“达标统计”指标的初始口径 */
export const blankCountDef = (): IndicatorDef => ({ source: { indicatorId: '', slices: {}, countOf: { base: { kind: 'base', id: '', name: '', unit: '' }, op: '≥', value: null, kind: 'periods', unit: 'month', streak: 'consecutive' } },
  filters: [], aggregate: 'times', unitLabel: '次', dataStatus: 'pending' });
/** 把达标统计写到基础指标的口径上：计量单位随统计什么变为 次 / 人 / 个；基础指标的默认统计范围不带入 */
export function withCount(base: IndicatorDef, c: CountOf): IndicatorDef {
  const { stat: _stat, ...rest } = base;
  const next: CountOf = c.kind === 'periods'
    ? { base: c.base, op: c.op, value: c.value, kind: 'periods', unit: c.unit ?? 'month', streak: c.streak ?? 'consecutive' }
    : { base: c.base, op: c.op, value: c.value, kind: 'objects', objectUnit: c.objectUnit ?? '人' };
  return { ...rest, source: { ...base.source, countOf: next }, unitLabel: countUnitLabel(next), aggregate: next.kind === 'periods' ? 'times' : 'count' };
}

