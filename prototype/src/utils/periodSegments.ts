import dayjs from 'dayjs';
import type { PeriodSegment, PeriodSpec } from '@/types/scheme';

/** 生成与方案期间相交的自然月/季度；第一段和最后一段可以是不完整的自然期间。 */
export function calendarWindows(start: string | null, end: string | null, unit: 'month' | 'quarter') {
  const result: Extract<PeriodSpec, { mode: 'multi' }>['periods'] = [];
  const valid = (value: string | null): value is string =>
    !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && dayjs(value).format('YYYY-MM-DD') === value;
  if (!valid(start) || !valid(end) || start > end) return result;
  let cursor = dayjs(start);
  while (cursor.format('YYYY-MM-DD') <= end) {
    const months = unit === 'month' ? 1 : 3 - cursor.month() % 3;
    const next = cursor.startOf('month').add(months, 'month');
    const last = next.subtract(1, 'day').format('YYYY-MM-DD');
    const from = cursor.format('YYYY-MM-DD');
    const label = unit === 'month' ? cursor.format('YYYY年M月') : cursor.year() + '年第' + (Math.floor(cursor.month() / 3) + 1) + '季度';
    result.push({ id: unit + '-' + from, label, start: from, end: last < end ? last : end });
    if (last >= end) break;
    cursor = next;
  }
  return result;
}

export function periodSegmentProblem(segments: readonly PeriodSegment[] = []): string | undefined {
  const ranges: { index: number; from: number; to: number }[] = [];
  for (const [index, segment] of segments.entries()) {
    const { anchorDayFrom: from, anchorDayTo: to, endOffsetMonths: end } = segment;
    const label = `第 ${index + 1} 段`;
    if (from == null || to == null || end == null) return `${label}请填写起止日和统计截止月份`;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > 31 || from > to) {
      return `${label}起止日应为 1–31 日，起日不能晚于止日`;
    }
    if (!Number.isInteger(end) || end < 0) return `${label}请选择有效的统计截止月份`;
    const overlap = ranges.find((other) => from <= other.to && to >= other.from);
    if (overlap) return `分段日期重叠，请核对第 ${overlap.index + 1} 段和第 ${index + 1} 段`;
    ranges.push({ index, from, to });
  }
}

export function relativePeriodProblem(period: PeriodSpec | undefined): string | undefined {
  if (period?.mode !== 'relative') return;
  if (!period.anchorDimensionId) return '请选择相对期间的起算日期';
  if (period.segments?.length) return periodSegmentProblem(period.segments);
  const { offset } = period;
  if (!offset) return '相对个人事件期间请添加分段';
  if (!Number.isInteger(offset.from) || !Number.isInteger(offset.to) || offset.from > offset.to) {
    return '相对期间偏移值无效，请核对起止';
  }
}

/** 同一统计期间中的多个窗口按自然日包含两端。两个奖励项各自的期间可独立设置。 */
export function multiPeriodOverlap(period?: PeriodSpec): string | undefined {
  if (period?.mode !== 'multi') return;
  const valid: { start: string; end: string; label: string }[] = [];
  for (const [index, window] of period.periods.entries()) {
    const { start, end } = window;
    if (!start || !end || start > end) continue;
    const label = `第 ${index + 1} 段${window.label.trim() ? `「${window.label.trim()}」` : ''}`;
    const conflict = valid.find((other) => start <= other.end && end >= other.start);
    if (conflict) return `统计期间重叠，请核对${conflict.label}和${label}`;
    valid.push({ start, end, label });
  }
}
