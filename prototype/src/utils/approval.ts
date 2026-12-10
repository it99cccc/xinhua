/**
 * 审批办理的补充动作：转办、加签、退回至指定环节、催办、批量通过，以及审批中心列表用的审批要点。
 * 通过、退回发起人仍由 utils/engine.ts 的 act 办理；这里的动作只调整审批环节，不触发预算与状态联动。
 */
import type { Doc, LCState, Step, User } from '@/types/lifecycle';
import { activeUser, activeUsers } from './effectiveUsers';
import { BizError, act, type Ctx } from './engine';
import { DOC_NAME, ROLE_NAME, branchOf, dayNum, yuan } from './lc';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
const notify = (c: Ctx, to: string | undefined, text: string, doc: Doc) => { if (to) c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to, text, link: `/docs/${doc.id}` }); };

function mine(c: Ctx, docId: string): { doc: Doc; index: number; step: Step } {
  const doc = c.w.lc.docs.find((d) => d.id === docId) ?? fail('单据不存在');
  if (doc.status !== 'approving') fail('单据不在审批中');
  const index = doc.steps.findIndex((s) => s.status === 'current');
  const step = doc.steps[index];
  if (!step || step.userId !== c.user.id) fail('当前环节不由您办理');
  return { doc, index, step };
}

/** 可转办、加签的人员：本分公司内除本人外的在岗人员 */
export const handlerChoices = (lc: LCState, user: User) => activeUsers(lc).filter((u) => u.id !== user.id && branchOf(u.orgId) === branchOf(user.orgId));

/** 转办：当前环节改由他人办理 */
export function transfer(c: Ctx, docId: string, toUserId: string, comment: string) {
  const { doc, step } = mine(c, docId);
  const to = handlerChoices(c.w.lc, c.user).find((u) => u.id === toUserId) ?? fail('请选择转办对象');
  if (!comment.trim()) fail('转办须填写说明');
  step.userId = to.id;
  doc.log.push({ time: c.now, user: who(c), action: `${step.name} 转办给 ${to.name}`, comment: comment.trim() });
  notify(c, to.id, `${DOC_NAME[doc.type]}转办待审批：${doc.title}`, doc);
}

/** 加签：在当前环节之前增加一人办理，其通过后回到当前环节 */
export function addSign(c: Ctx, docId: string, toUserId: string, comment: string) {
  const { doc, index, step } = mine(c, docId);
  const to = handlerChoices(c.w.lc, c.user).find((u) => u.id === toUserId) ?? fail('请选择加签对象');
  if (!comment.trim()) fail('加签须填写说明');
  step.status = 'wait';
  doc.steps.splice(index, 0, { name: `加签（${ROLE_NAME[to.role]}）`, role: to.role, orgId: to.orgId, userId: to.id, status: 'current' });
  doc.log.push({ time: c.now, user: who(c), action: `${step.name} 加签 ${to.name}`, comment: comment.trim() });
  notify(c, to.id, `${DOC_NAME[doc.type]}加签待审批：${doc.title}`, doc);
}

/** 退回至此前已通过的某一环节重新办理（单据仍在审批中，不退回发起人） */
export function returnTo(c: Ctx, docId: string, stepIndex: number, comment: string) {
  const { doc, index, step } = mine(c, docId);
  const target = doc.steps[stepIndex];
  if (!target || stepIndex >= index || target.status !== 'approved') fail('请选择此前已通过的环节');
  if (doc.steps.slice(stepIndex, index).some(s => !activeUser(c.w.lc, s.userId))) fail('要重新办理的环节有账号已停用，请退回发起人重新报送。');
  if (!comment.trim()) fail('退回须填写审批意见');
  for (let i = stepIndex; i <= index; i++) { doc.steps[i].status = 'wait'; delete doc.steps[i].time; delete doc.steps[i].comment; }
  target.status = 'current';
  doc.log.push({ time: c.now, user: who(c), action: `${step.name} 退回至 ${target.name}`, comment: comment.trim() });
  notify(c, target.userId, `${DOC_NAME[doc.type]}被退回重新办理：${doc.title}`, doc);
}

/** 催办：发起人提醒当前环节办理人，每张单据每天一次 */
export function urge(c: Ctx, docId: string) {
  const doc = c.w.lc.docs.find((d) => d.id === docId) ?? fail('单据不存在');
  if (doc.status !== 'approving' || doc.createdBy !== c.user.id) fail('仅发起人可催办审批中的单据');
  const step = doc.steps.find((s) => s.status === 'current') ?? fail('单据没有待办理的环节');
  if (doc.log.some((x) => x.action === '催办' && x.time.slice(0, 10) === c.now.slice(0, 10))) fail('今日已催办，请明日再试');
  doc.log.push({ time: c.now, user: who(c), action: '催办', comment: `提醒 ${step.name} 办理` });
  notify(c, step.userId, `催办：${DOC_NAME[doc.type]}待审批 ${doc.title}`, doc);
}

/** 批量通过：逐张按单张通过的规则办理，返回未能通过的单据及原因 */
export function batchApprove(c: Ctx, docIds: string[], comment: string): { done: number; failed: { no: string; reason: string }[] } {
  const failed: { no: string; reason: string }[] = []; let done = 0;
  docIds.forEach((id) => {
    const doc = c.w.lc.docs.find((d) => d.id === id);
    try { act(c, id, 'approve', comment); done += 1; } catch (e) { if (e instanceof BizError) failed.push({ no: doc?.no ?? id, reason: e.message }); else throw e; }
  });
  return { done, failed };
}

/** 当前环节已停留天数；不在审批中时为 null */
export function waitDays(doc: Doc, today: string): number | null {
  const i = doc.steps.findIndex((s) => s.status === 'current');
  if (i < 0) return null;
  const since = [...doc.steps.slice(0, i)].reverse().find((s) => s.time)?.time ?? doc.submittedAt ?? doc.createdAt;
  return dayNum(today) - dayNum(since);
}

/** 审批要点：列表中不打开单据即可判断的关键信息 */
export function keyPoints(doc: Doc, lc: LCState): string[] {
  const p = doc.payload; const out: string[] = [];
  const rts = doc.schemeIds.map((id) => lc.runtimes.find((r) => r.schemeId === id)).filter(Boolean);
  if (doc.type === 'initiation') out.push(`${doc.schemeIds.length} 个子方案`, `申请预算 ${yuan(doc.amount)} 元`);
  else if (doc.type === 'settle') out.push(`期次 ${p.period ?? '—'}`, `${(p.people ?? 0).toLocaleString()} 人`, `应兑 ${yuan(doc.amount)} 元`, ...(rts[0] ? [`预算占用 ${yuan(rts[0]!.occupied)} 元，已兑现 ${yuan(rts[0]!.settled)} 元`] : []));
  else if (doc.type === 'accrual') out.push(`预提月份 ${p.month ?? '—'}`, `预提 ${yuan(doc.amount)} 元`);
  else out.push(`金额 ${yuan(doc.amount)} 元`);
  const steps = doc.steps.length; const passed = doc.steps.filter((s) => s.status === 'approved').length;
  if (steps) out.push(`审批进度 ${passed}/${steps}`);
  if ((doc.round ?? 1) > 1) out.push(`第 ${doc.round} 次报送`);
  return out;
}
