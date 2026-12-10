/**
 * 执行监控的初始数据：按业务日期做一次预警扫描（登记首次触发时间并通知责任人与财务），
 * 并补充已发生的处置动作与两条已解除的历史预警。预警本身由方案、预算、单据的现有数据计算得到，这里不另造预警。
 */
import type { World } from '@/utils/engine';
import type { AlertRecord } from '@/types/lifecycle';
import { USERS } from './users';
import { ackAlert, scanAlerts, schemeOwner, type MAlert } from '@/utils/monitor';
import { addDays } from '@/utils/lc';

export function seedMonitor(w: World, today: string) {
  const lc = w.lc;
  const user = (id: string) => USERS.find((u) => u.id === id)!;
  const cfg = lc.settings.alert;
  const FIRST: Record<string, string> = { 'o-S-HB-21': '2026-11-27 00:30', 'o-S-HB-32': '2026-11-23 00:30', 'c-S-HB-31': '2026-11-26 00:30' };
  const days = (a: MAlert) => Number(/(\d+) 天/.exec(a.value)?.[1] ?? 0);
  const firstAt = (a: MAlert) => {
    if (FIRST[a.key]) return FIRST[a.key];
    if (a.rule === 'approvalSlow') return `${addDays(today, -Math.max(0, days(a) - cfg.approvalDays - 1))} 00:30`;
    if (a.rule === 'evalDue') return `${addDays(today, -Math.max(0, days(a) - cfg.evalDays - 1))} 00:30`;
    if (a.rule === 'poolLow') return lc.entries.filter((e) => e.poolId === a.poolId && ((e.d.reserved ?? 0) > 0 || (e.d.occupied ?? 0) > 0 || (e.d.total ?? 0) < 0)).map((e) => e.time).sort().pop();
    return undefined;
  };
  scanAlerts({ w, user: user('u-admin'), now: `${today} 00:30` }, { firstAt });

  const rec = (key: string) => lc.alertRecords?.find((r) => r.key === key && !r.closedAt);
  const ahead = rec('c-S-HB-31');
  if (ahead) {
    ackAlert({ w, user: user('u-hb-1'), now: '2026-11-26 10:15' }, ahead.id, '开门红首周为集中出单期，累计奖按首周预收业绩滚动计算，投入前置属正常节奏；已安排按周跟踪，12 月 10 日前复核全期应兑预计。');
    ackAlert({ w, user: user('u-hb-3'), now: '2026-11-26 15:40' }, ahead.id, '已知悉，11 月月末预提按系统计算数足额预提，并列入重点关注方案。');
  }

  const evalDue = rec('e-S-HB-01');
  if (evalDue) ackAlert({ w, user: user('u-hb-1'), now: '2026-04-13 09:30' }, evalDue.id, '本方案有犹豫期后退保的追回冲销在办（4 月 12 日发起），待追回完成、投入净额确定后开展评价。');

  /* 已解除的历史预警 */
  const closed = (schemeId: string, x: Pick<AlertRecord, 'firstAt' | 'desc' | 'closedAt' | 'closeNote' | 'actions'>) => {
    const s = w.schemes.find((v) => v.id === schemeId);
    if (!s) return;
    const owner = schemeOwner(lc, s);
    const finance = USERS.find((u) => u.role === 'finance' && u.orgId === 'HB')?.id;
    lc.alertRecords!.push({ id: `AR${++lc.seq}`, key: `t-${schemeId}`, rule: 'targetLag', level: 'mid', kind: '执行', title: '目标达成进度滞后', object: s.basic.name, link: `/archive/${schemeId}?tab=exec`, orgId: s.basic.orgId, channel: s.basic.channel, schemeId, owner, notified: [owner, finance].filter((v): v is string => !!v), ...x });
  };
  closed('S-HB-24', { firstAt: '2026-11-10 00:30', desc: '目标达成 13.9%，落后时间进度 19.4 个百分点（阈值：超过 15 个百分点）', closedAt: '2026-11-17 00:30', closeNote: '方案已全部终止，系统自动解除', actions: [
    { time: '2026-11-10 09:50', userId: 'u-hb-1', user: '张晓（湖北分公司个险销售部）', kind: '已知悉', note: '总公司拟调整新人培育政策，各中支新人班开班推迟；待政策明确后决定是否终止本方案。' },
  ] });
  closed('S-HB-13', { firstAt: '2026-08-11 00:30', desc: '目标达成 28.6%，落后时间进度 16.1 个百分点（阈值：超过 15 个百分点）', closedAt: '2026-08-24 00:30', closeNote: '预警条件已不再满足，系统自动解除', actions: [
    { time: '2026-08-11 10:20', userId: 'u-hb-1', user: '张晓（湖北分公司个险销售部）', kind: '已知悉', note: '7 月晋升考核结果于 8 月中旬确认，达成将集中体现；已要求各中支按周报送准主任育成进度。' },
  ] });

  // 通知按时间倒序排列；11 月 27 日之前的预警通知视为已读
  lc.notices.forEach((n) => { if (n.link.startsWith('/monitor') && n.time < '2026-11-27') n.read = true; });
  lc.notices = lc.notices.map((n, i) => ({ n, i })).sort((a, b) => b.n.time.localeCompare(a.n.time) || a.i - b.i).map((x) => x.n);
}
