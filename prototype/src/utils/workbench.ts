/**
 * 工作台：到期提醒、在期方案进度、消息已读。
 * 提醒与进度由当前数据即时计算；消息已读状态写回消息记录。
 */
import type { LCState, User } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { duePeriods, isBusy, type Ctx } from './engine';
import { DOC_NAME, addDays, canSeeOrg, dayNum, execOf, periodsOf, type Exec } from './lc';
import type { Alert, Todo } from './insight';

/* ---------- 到期提醒 ---------- */
export type ReminderKind = '兑现到期' | '待评价' | '审批超时' | '方案到期';
export const REMINDER_KINDS: ReminderKind[] = ['兑现到期', '待评价', '审批超时', '方案到期'];
/** left：距到期的天数；负数为已逾期天数 */
export interface Reminder { key: string; kind: ReminderKind; title: string; desc: string; left: number; link: string }

/** 提前提醒的天数 */
export const REMIND_AHEAD = 15;

/**
 * 到期提醒：兑现期次到期（已到期未发起、15 天内到期）、结清或终止后未评价、审批停留超时、方案 15 天内到期。
 * schemes 为当前用户应关注的方案（经办人为本人办理范围，其他岗位为数据范围）。
 */
export function remindersOf(lc: LCState, schemes: Scheme[], u: User, today: string): Reminder[] {
  const out: Reminder[] = [];
  const t = dayNum(today);
  const cfg = lc.settings.alert;
  schemes.forEach((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt) return;
    if (['running', 'settling'].includes(s.status)) {
      duePeriods(lc, s, today).forEach((p) => out.push({ key: `s-${s.id}-${p.label}`, kind: '兑现到期', title: `${s.basic.name}｜${p.label}`, desc: `统计期已于 ${p.end} 结束，${p.blocked ?? '待生成兑现单'}`, left: dayNum(p.end) - t, link: `/archive/${s.id}?tab=settle` }));
      const docs = lc.docs.filter((d) => d.type === 'settle' && d.schemeIds.includes(s.id) && isBusy(d));
      periodsOf(s, rt).filter((p) => dayNum(p.end) > t && dayNum(p.end) - t <= REMIND_AHEAD && !rt.settledPeriods.includes(p.label) && !docs.some((d) => d.payload.period === p.label))
        .forEach((p) => out.push({ key: `u-${s.id}-${p.label}`, kind: '兑现到期', title: `${s.basic.name}｜${p.label}`, desc: `统计期将于 ${p.end} 结束，结束后可生成兑现单${p.final ? '（末期，结清）' : ''}`, left: dayNum(p.end) - t, link: `/archive/${s.id}?tab=settle` }));
      if (s.basic.periodEnd && dayNum(s.basic.periodEnd) >= t && dayNum(s.basic.periodEnd) - t <= REMIND_AHEAD) out.push({ key: `p-${s.id}`, kind: '方案到期', title: s.basic.name, desc: `方案期间至 ${s.basic.periodEnd}，到期后办理末期兑现与评价`, left: dayNum(s.basic.periodEnd) - t, link: `/archive/${s.id}` });
    }
    if (['settled', 'terminated'].includes(s.status) && !lc.docs.some((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status !== 'voided')) {
      const fin = [...rt.events].reverse().find((x) => /全部兑现完毕|终止审批通过/.test(x.text))?.time ?? rt.events[rt.events.length - 1]?.time ?? today;
      const limit = addDays(fin, cfg.evalDays);
      out.push({ key: `e-${s.id}`, kind: '待评价', title: s.basic.name, desc: `方案已于 ${fin.slice(0, 10)} ${s.status === 'settled' ? '结清' : '终止'}，应在 ${limit} 前完成评价`, left: dayNum(limit) - t, link: `/archive/${s.id}?tab=eval` });
    }
  });
  lc.docs.filter((d) => d.status === 'approving' && (d.createdBy === u.id || d.steps.some((x) => x.userId === u.id) || canSeeOrg(u, d.orgId, d.channel))).forEach((d) => {
    const i = d.steps.findIndex((x) => x.status === 'current');
    if (i < 0) return;
    const since = i > 0 ? d.steps[i - 1].time ?? d.submittedAt! : d.submittedAt!;
    const days = t - dayNum(since);
    if (days > cfg.approvalDays) out.push({ key: `w-${d.id}`, kind: '审批超时', title: `${DOC_NAME[d.type]} ${d.no}`, desc: `「${d.title}」在“${d.steps[i].name}”已停留 ${days} 天（时限 ${cfg.approvalDays} 天）`, left: cfg.approvalDays - days, link: `/docs/${d.id}` });
  });
  return out.sort((a, b) => a.left - b.left);
}

/* ---------- 待办分组 ---------- */
export const TODO_ORDER: Todo['kind'][] = ['待审批', '已退回', '待提交', '待发起', '待推送', '待办理'];
export const TODO_HINT: Record<Todo['kind'], string> = {
  待审批: '当前环节由本人办理的单据', 已退回: '被退回的单据，可修改后重新提交或作废', 待提交: '已生成或已撤回、尚未提交的单据',
  待发起: '已到办理时点、尚未生成单据的事项', 待推送: '已审定、待推送佣金系统的发放', 待办理: '需跟进办结的事项',
};
/** 待办标题中“｜”之前为事项，如 立项单、兑现、预提 */
export const todoBiz = (t: Todo) => (t.title.includes('｜') ? t.title.split('｜')[0] : '');
export const todoName = (t: Todo) => (t.title.includes('｜') ? t.title.slice(t.title.indexOf('｜') + 1) : t.title);
export function groupTodos(todos: Todo[]): { kind: Todo['kind']; items: Todo[] }[] {
  return TODO_ORDER.map((kind) => ({ kind, items: todos.filter((t) => t.kind === kind) })).filter((g) => g.items.length);
}

/* ---------- 在期方案进度 ---------- */
export interface ProgressRow { s: Scheme; exec: Exec; estimate: number; settled: number; alerts: Alert[] }
/** 在期（执行中、兑现中）规则配置型子方案的时间进度、投入进度、目标达成与预警 */
export function progressRows(lc: LCState, schemes: Scheme[], alerts: Alert[], today: string): ProgressRow[] {
  return schemes.filter((s) => ['running', 'settling'].includes(s.status)).flatMap((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt || rt.kind !== 'rule') return [];
    return [{ s, exec: execOf(s, rt, today), estimate: rt.estimate ?? 0, settled: rt.settled, alerts: alerts.filter((a) => a.schemeId === s.id) }];
  }).sort((a, b) => b.alerts.length - a.alerts.length || b.estimate - a.estimate);
}

/* ---------- 消息通知 ---------- */
/** 标记已读：不传编号时将本人全部未读消息标为已读 */
export function markNoticesRead(c: Ctx, ids?: string[]): number {
  let n = 0;
  c.w.lc.notices.forEach((x) => { if (x.to === c.user.id && !x.read && (!ids || ids.includes(x.id))) { x.read = true; n += 1; } });
  return n;
}
