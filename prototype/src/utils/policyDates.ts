import type { PolicyRule, Scheme } from '@/types/scheme';

type DateBasis = NonNullable<PolicyRule['basis']>;
type ObjectType = Scheme['participants']['objectType'];
export type DateWindow = { start: string; end: string };
export type PolicyDateRecord = { dates: Partial<Record<DateBasis, string>>; coolingEnd?: string };
export type CompanyCalendar = ReadonlyMap<string, boolean>;

export const isDate = (s?: string | null): s is string => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === s;
};

export function policyDateProblems(rule?: PolicyRule, period?: {start?: string | null; end?: string | null}): string[] {
  const issues: string[] = [];
  const window = rule?.additionalDateWindow;
  if (window) {
    if (!rule?.basis || window.basis === rule.basis) issues.push('请选择两个不同的业绩归属日期');
    if (!isDate(window.start) || !isDate(window.end) || window.start > window.end) issues.push('请填写完整、有效的补充计入期间');
    else if ((period?.start && window.start < period.start) || (period?.end && window.end > period.end))
      issues.push('补充计入期间应在方案期间内');
  }
  const cutoff = rule?.coolingCutoff;
  if (cutoff && (cutoff.days == null || !Number.isSafeInteger(cutoff.days) || cutoff.days < 0))
    issues.push('请填写非负整数工作日');
  return issues;
}

/** 输入为公司明确标记的逐日日历；调休班和节假日由来源决定，缺一日即待核。 */
export function workdayCutoff(end: string, days: number, calendar: CompanyCalendar): string | undefined {
  if (!isDate(end) || !Number.isSafeInteger(days) || days < 0) return;
  const cursor = new Date(end + 'T00:00:00Z');
  let day = end;
  let count = 0;
  while (count < days) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    day = cursor.toISOString().slice(0,10);
    if (!calendar.has(day)) return;
    if (calendar.get(day)) count++;
  }
  return day;
}

export const appliesCutoff = (r: PolicyRule | undefined, object: ObjectType) =>
  !!r?.coolingCutoff && (r.coolingCutoff.audience === 'all' || r.coolingCutoff.audience === object);

export function policyDateSummary(rule: PolicyRule, object?: ObjectType): string[] {
  const window = rule.additionalDateWindow;
  const cutoff = rule.coolingCutoff;
  return [
    ...(window ? [`${window.start ?? '…'} 至 ${window.end ?? '…'} 也计入${window.basis}落在本期间的保单，同单一次`] : []),
    ...(cutoff && (!object || appliesCutoff(rule, object)) ? [`${cutoff.audience === 'all' ? '' : cutoff.audience === 'org' ? '机构奖励：' : '人员奖励：'}犹豫期须在${cutoff.inheritedEnd ? '主方案' : '方案'}结束后第 ${cutoff.days ?? '…'} 个工作日（含）前届满`] : []),
  ];
}

/** 每个保单在一个统计窗口仅产生一个结果；两个日期均命中也不会产生两笔业绩。 */
export function checkPolicyDateRecord(rule: PolicyRule, record: PolicyDateRecord, period: DateWindow, object: ObjectType,
  schemeEnd: string, calendar: CompanyCalendar, defaultBasis?: DateBasis, schemeStart = period.start): { included: boolean | null; reason: string } {
  const reject = (reason: string) => ({ included: false, reason });
  const pending = (reason: string) => ({ included: null, reason });
  if (!isDate(period.start) || !isDate(period.end) || period.start > period.end || policyDateProblems(rule).length) return pending('日期配置待补齐');
  const within = (date: string | undefined, min: string, max: string) => isDate(date) && date >= min && date <= max;
  const basis = rule.basis ?? defaultBasis;
  const primary = basis ? record.dates[basis] : undefined;
  const extra = rule.additionalDateWindow;
  const alternative = extra ? record.dates[extra.basis] : undefined;
  const overlap = !!extra?.start && !!extra.end && period.start <= extra.end && period.end >= extra.start;
  const primaryMatches = within(primary, period.start, period.end);
  const extraMatches = !!(overlap && extra?.start && extra.end && within(alternative, extra.start, extra.end) && within(alternative, period.start, period.end));
  const matches = primaryMatches || extraMatches;
  if (!matches && isDate(primary) && (!overlap || isDate(alternative))) return reject('归属日期不在计入期间');
  if (appliesCutoff(rule, object)) {
    const cutoff = workdayCutoff(rule.coolingCutoff!.inheritedEnd ?? schemeEnd, rule.coolingCutoff!.days!, calendar);
    if (!cutoff || !isDate(record.coolingEnd)) return pending('待提供完整公司工作日历及犹豫期届满日');
    if (record.coolingEnd > cutoff) return reject('犹豫期晚于截止日 ' + cutoff);
  }
  if (extra?.start && extra.end && within(primary, schemeStart, schemeEnd) && within(alternative, extra.start, extra.end)
      && primaryMatches !== within(alternative, period.start, period.end))
    return pending('两个归属日期落在不同考核期间，须核定该单归属，避免跨期重复');
  if (!matches) return pending('缺少逐日归属数据');
  return { included: true, reason: primaryMatches && extraMatches ? '两个日期均命中，同单计入一次' : '符合日期要求' };
}
