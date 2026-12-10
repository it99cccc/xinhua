/**
 * 基础指标的最近同步时间（接入状态见 mock/indicatorStatus.ts）。
 * 同步时间由业务日期与指标编码确定性推导，同一指标在各页面一致。
 */
import type { DataStatus } from '@/types/scheme';
import { addDays, rng } from './lc';

const two = (n: number) => String(n).padStart(2, '0');
/** 最近同步（或最近导入）时间：每日同步的取业务日期凌晨批次，每月同步的取当月 1 日批次，需导入的取最近一次导入 */
export function lastSyncOf(id: string, status: DataStatus, freq: string, today: string): { label: string; time: string } | null {
  const r = rng(`sync-${id}`);
  if (status === 'import') return { label: '最近导入', time: `${addDays(today, -(2 + Math.floor(r() * 9)))} ${two(9 + Math.floor(r() * 8))}:${two(Math.floor(r() * 60))}` };
  if (status !== 'mapped') return null;
  const clock = `${two(1 + Math.floor(r() * 3))}:${two(Math.floor(r() * 60))}`;
  return { label: '最近同步', time: `${freq.includes('月') ? `${today.slice(0, 8)}01` : today} ${clock}` };
}
