/**
 * 列表版面用的紧凑写法：期间缩写等。只影响显示，不改变数据。
 */

/** 方案期间缩写：同一年度省略止日年份（2026-09-21 至 11-03），跨年保留完整止日 */
export function periodShort(start?: string | null, end?: string | null): string {
  if (!start && !end) return '待确定';
  if (!start || !end) return `${start ?? '—'} 至 ${end ?? '—'}`;
  return start.slice(0, 4) === end.slice(0, 4) ? `${start} 至 ${end.slice(5)}` : `${start} 至 ${end}`;
}
