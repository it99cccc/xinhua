import { captureAccrualDetails, reconcileAccrualDetails } from './accrualDetails';
/**
 * 单据与联动引擎：所有跨模块联动在这里集中实现。
 * 每个函数接收“当前数据 + 当前用户 + 当前时间”，直接修改传入的数据副本；管控不通过时抛出 BizError。
 *
 * 联动主线：
 *   立项单提交 → 预算预占 → 审批通过 → 转正式占用、方案发布、版本生效
 *   预提单通过 → 预提入账（全冲全提）→ 推送 SAP、投产分析平台
 *   兑现单通过 → 进入发放批次 → 推送佣金系统 → 兑现核销、冲销预提 →（全部期次核销后）结余释放、进入待评价
 *   预算调整单 / 额度下拨单 / 追回冲销单 / 终止单 / 评价单 通过后分别回写预算池与方案状态
 *
 * 记账正确性由三个通用机制保证（各类单据共用，不逐单据打补丁）：
 *   一、在办锁：同一方案同一类型、同一期次（月份）只允许一张在办单据；退回、撤回的单据在原单修改后重新提交或作废，不另行生成。
 *   二、在办扣减：兑现、调减、追回、预提的各类上限统一扣除在办单据金额（settleRoom / adjustDownRoom / clawRoom / accrualCap）。
 *   三、通过时复核：末环节审批通过前按当时余额重新校验（recheck），不满足时拦截并提示退回发起人调整。
 */
import type { Scheme } from '@/types/scheme';
import type { Attachment, Bucket, Doc, DocPayload, DocType, Entry, EvalMetrics, IfaceLog, LCState, Master, Runtime, Step, User } from '@/types/lifecycle';
import { parsePaymentFile, summarizePayments } from './policyPayments';
import { effectivePayChannels } from './labels';
import { channelRouting } from './channelRouting';
import { masterObjective } from './masterObjective';
import { sharedBudgetProblem, sharedBudgetShortage } from './sharedBudgets';
import { hasPerm } from './guard';
import { activeUser, activeUsers } from './effectiveUsers';
import { USERS } from '@/mock/users';
import { objectCode } from './fixedRules';
import { orgName } from '@/mock/library';
import { suggestRating } from './evaluation';
import { rewardShape } from './rewardTiers';
import { settledWinners } from './settleRoster';
import { DOC_NAME, DOC_PREFIX, DOC_STATUS, ROLE_NAME, balanceOf, branchOf, canOperate, budgetYear, costAt, dayNum, evalMetrics, findPool, genSettleRows, inOrg, monthEnd, orgLevel, parentOrg, pct, pendingInitiationItems, periodsOf, poolName, roiText, settleNet, settlePay, versionAt, yuan } from './lc';

export interface World { lc: LCState; schemes: Scheme[] }
export interface Ctx { w: World; user: User; now: string }
export class BizError extends Error {}
const fail: (m: string) => never = (m) => { throw new BizError(m); };

/* ---------- 基础 ---------- */
const nid = (c: Ctx, p: string) => `${p}${++c.w.lc.seq}`;
export const schemeOf = (c: Ctx, id: string) => c.w.schemes.find((s) => s.id === id) ?? fail('方案不存在');
export const rtOf = (c: Ctx, id: string) => c.w.lc.runtimes.find((r) => r.schemeId === id) ?? fail('方案尚未归属主方案');
const docOf = (c: Ctx, id: string) => c.w.lc.docs.find((d) => d.id === id) ?? fail('单据不存在');
const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
const today = (c: Ctx) => c.now.slice(0, 10);
const LIVE: Scheme['status'][] = ['approved', 'running', 'settling'];

function entry(c: Ctx, poolId: string, kind: string, d: Partial<Record<Bucket, number>>, x: Partial<Entry> = {}) {
  c.w.lc.entries.push({ id: nid(c, 'E'), poolId, time: c.now, kind, d, by: who(c), ...x });
}
function notify(c: Ctx, to: string | undefined, text: string, link: string) {
  if (to) c.w.lc.notices.unshift({ id: nid(c, 'N'), time: c.now, to, text, link });
}
function log(c: Ctx, action: string, target: string) {
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action, target });
  if (c.w.lc.logs.length > 400) c.w.lc.logs.length = 400;
}
function iface(c: Ctx, x: Omit<IfaceLog, 'id' | 'time'>) {
  const id = nid(c, 'IF');
  c.w.lc.ifaces.unshift({ id, time: c.now, ...x });
  return id;
}
function event(c: Ctx, rt: Runtime, text: string, docId?: string) {
  rt.events.push({ time: c.now, text, user: who(c), docId });
}

/* ================= 通用机制一：在办锁 ================= */
/** 在办：待提交、审批中、已退回、已撤回（待原单重提或作废），以及已审定待推送发放 */
export const isBusy = (d: Doc) => {
  if (d.type === 'initiation' && isReturned(d)) return pendingInitiationItems(d).length > 0;
  return ['draft', 'approving', 'rejected', 'withdrawn'].includes(d.status) || (d.status === 'approved' && d.payload.pay === 'pending');
};
/** 在途：审批中或已审定待推送（金额即将或已经确定，其他单据必须让行） */
export const inFlight = (d: Doc) => d.status === 'approving' || (d.status === 'approved' && d.payload.pay === 'pending');
/** 已退回或已撤回、等待在原单修改后重新提交 */
export const isReturned = (d: Doc) => d.status === 'rejected' || d.status === 'withdrawn';
const ofScheme = (lc: LCState, schemeId: string, type: DocType) => lc.docs.filter((d) => d.type === type && d.schemeIds[0] === schemeId && d.status !== 'voided');
/** 统一查询：方案上某类（或全部）在办单据 */
export const busyDocs = (lc: LCState, schemeId: string, type?: DocType) => lc.docs.filter((d) => {
  if ((!type || d.type === type) && isBusy(d)) {
    return d.type === 'initiation' && isReturned(d) ? pendingInitiationItems(d).some(item => item.schemeId === schemeId) : d.schemeIds.includes(schemeId);
  }
  return false;
});
const stateText = (d: Doc) => (d.status === 'approved' ? '待推送' : DOC_STATUS[d.status].text);
const termInFlight = (lc: LCState, schemeId: string) => ofScheme(lc, schemeId, 'terminate').find((d) => d.status === 'approving');
/** 有审批中的终止单时，不得生成、提交、推送兑现，不得发起变更与预算调整 */
function noTerminating(c: Ctx, schemeId: string, what: string) {
  const t = termInFlight(c.w.lc, schemeId);
  if (t) fail(`该方案的终止单 ${t.no} 正在审批，暂不能${what}。请待终止单办结（通过、退回或撤回）后再办理`);
}
/** 同一方案同一类型只允许一张在办单据 */
function oneBusy(c: Ctx, schemeId: string, type: DocType, except?: string) {
  const d = ofScheme(c.w.lc, schemeId, type).find((x) => x.id !== except && isBusy(x));
  if (d) fail(`该方案已有在办的${DOC_NAME[type]} ${d.no}（${stateText(d)}）。${isReturned(d) ? '请在原单上修改后重新提交，或先作废原单' : '请待其办结后再发起'}`);
}

/* ================= 通用机制二：在办扣减 ================= */
/** 在办兑现金额：同方案全部在办兑现单（含待提交、已退回、已撤回、审批中、待推送）的应兑合计 */
export const holdSettle = (lc: LCState, schemeId: string, except?: string) => ofScheme(lc, schemeId, 'settle').filter((d) => d.id !== except && isBusy(d)).reduce((a, d) => a + settleNet(d), 0);
/** 累计压降金额：预算超出按配置折算时压降的部分，不挂账、不补发 */
export const cutSum = (lc: LCState, schemeId: string, except?: string) => ofScheme(lc, schemeId, 'settle').filter((d) => d.id !== except && (isBusy(d) || d.status === 'approved')).reduce((a, d) => a + (d.payload.scale?.cut ?? 0), 0);
const holdAdjustDown = (lc: LCState, schemeId: string, except?: string) => ofScheme(lc, schemeId, 'adjust').filter((d) => d.id !== except && d.status === 'approving' && d.payload.adjustKind === '调减').reduce((a, d) => a + d.amount, 0);
const holdClaw = (lc: LCState, schemeId: string, except?: string) => ofScheme(lc, schemeId, 'clawback').filter((d) => d.id !== except && d.status === 'approving').reduce((a, d) => a + d.amount, 0);
/** 可兑现额度 = 预算占用 − 已兑现 − 其他在办兑现 */
export const settleRoom = (lc: LCState, rt: Runtime, except?: string) => rt.occupied - rt.settled - holdSettle(lc, rt.schemeId, except);
/** 可调减上限 = 预算占用 − 已兑现 − 在办兑现 − 在办调减 */
export const adjustDownRoom = (lc: LCState, rt: Runtime, except?: string) => Math.max(0, settleRoom(lc, rt) - holdAdjustDown(lc, rt.schemeId, except));
/** 可追回上限 = 已兑现净额 − 在办追回 */
export const clawRoom = (lc: LCState, rt: Runtime, except?: string) => Math.max(0, rt.settled - holdClaw(lc, rt.schemeId, except));
/** 预提上限 = 预算占用 − 已兑现 */
export const accrualCap = (rt: Runtime) => Math.max(0, rt.occupied - rt.settled);
/** 截至指定日期尚未兑现的应兑金额（累计应兑 − 已兑现毛额 − 已压降） */
export const dueAmount = (lc: LCState, s: Scheme, rt: Runtime, date: string, except?: string) => Math.max(0, costAt(s, rt, date) - rt.settled - rt.clawed - cutSum(lc, s.id, except));
/** 部分终止的保留金额下限：截至终止日应兑 − 已兑现（不超过未兑现占用） */
export const terminateFloor = (lc: LCState, s: Scheme, rt: Runtime, date: string) => Math.min(dueAmount(lc, s, rt, date), Math.max(0, rt.occupied - rt.settled));

/* ---------- 审批流 ---------- */
function resolveUser(directory: User[], role: Step['role'], orgId: string, channel: string): string | undefined {
  let org: string | null = orgId;
  while (org) {
    const u = directory.find((x) => x.role === role && x.orgId === org && (!x.channel || x.channel === channel));
    if (u) return u.id;
    org = parentOrg(org);
  }
  return undefined;
}
export function buildSteps(c: Ctx, type: DocType, orgId: string, channel: string, amount: number, crossSubject = false, file = false): Step[] {
  const directory = activeUsers(c.w.lc);
  return c.w.lc.settings.flows[type].filter((n) => {
    // 停用的环节不参与；报备环节不进入审批链（file = true 时只取报备环节）
    if (n.off || (n.kind === 'file') !== file) return false;
    if (!n.cond) return true;
    if (n.cond.kind === 'amountGte') return amount >= n.cond.value;
    if (n.cond.kind === 'fromLevel') return orgLevel(orgId) === n.cond.value;
    return crossSubject;
  }).map((n) => {
    const scopeOrg = n.scope === 'hq' ? 'HQ' : n.scope === 'branch' ? branchOf(orgId) : orgId;
    const userId = resolveUser(directory, n.role, scopeOrg, channel);
    return { name: n.name, role: n.role, orgId: USERS.find((u) => u.id === userId)?.orgId ?? scopeOrg, userId, status: 'wait' as const };
  });
}

type NewDoc = { title: string; orgId: string; channel: Doc['channel']; masterId?: string; schemeIds?: string[]; amount: number; note?: string; payload: DocPayload; attachments?: Attachment[] };
/** 新建单据；传入 reuse 时在原单上修改（退回、撤回后重新提交沿用原单号） */
function newDoc(c: Ctx, type: DocType, x: NewDoc, reuse?: Doc): Doc {
  if (reuse) {
    if (reuse.type !== type || !isReturned(reuse)) fail('仅已退回或已撤回的单据可修改后重新提交');
    archiveRound(reuse);
    Object.assign(reuse, { title: x.title, orgId: x.orgId, channel: x.channel, masterId: x.masterId, schemeIds: x.schemeIds ?? [], amount: x.amount, note: x.note, payload: x.payload });
    if (x.attachments) reuse.attachments = x.attachments;
    reuse.status = 'draft';
    return reuse;
  }
  const max = c.w.lc.docs.filter((d) => d.type === type).reduce((a, d) => Math.max(a, Number(d.no.slice(-4)) || 0), 0);
  const doc: Doc = {
    id: nid(c, 'D'), no: `${DOC_PREFIX[type]}${c.now.slice(0, 7).replace('-', '')}${String(max + 1).padStart(4, '0')}`, type, title: x.title, orgId: x.orgId, channel: x.channel,
    masterId: x.masterId, schemeIds: x.schemeIds ?? [], amount: x.amount, status: 'draft', createdBy: c.user.id, createdAt: c.now, note: x.note, steps: [], payload: x.payload, attachments: x.attachments ?? [],
    log: [{ time: c.now, user: who(c), action: '创建' }],
  };
  c.w.lc.docs.unshift(doc);
  return doc;
}
/** 把上一次报送的审批轨迹归档（按报送次数分段展示） */
function archiveRound(doc: Doc) {
  if (!doc.steps.length) return;
  (doc.history ??= []).push({
    round: doc.round ?? 1, submittedAt: doc.submittedAt, endedAt: doc.finishedAt,
    outcome: doc.steps.some((s) => s.status === 'rejected') ? '退回' : '撤回',
    steps: doc.steps, note: doc.note,
    ...(doc.type === 'initiation' && doc.attachments.length ? { attachments: doc.attachments.map(attachment => ({ ...attachment })) } : {}),
  });
  doc.steps = [];
}

function startFlow(c: Ctx, doc: Doc, crossSubject = false) {
  const steps = buildSteps(c, doc.type, doc.orgId, doc.channel, Math.abs(doc.amount), crossSubject);
  const missing = steps.filter(step => !step.userId);
  if (missing.length) {
    const roles = missing.map(step => `${step.name}（${orgName(step.orgId)} · ${doc.channel} · ${ROLE_NAME[step.role]}）`);
    fail('以下审批环节缺少在岗办理人：' + roles.join('、'));
  }
  archiveRound(doc);
  doc.round = (doc.history?.length ?? 0) + 1;
  doc.steps = steps;
  doc.status = 'approving'; doc.submittedAt = c.now; doc.finishedAt = undefined;
  doc.log.push({ time: c.now, user: who(c), action: doc.round > 1 ? `重新提交（第 ${doc.round} 次报送）` : '提交', comment: doc.note });
  log(c, `${doc.round > 1 ? '重新提交' : '提交'}${DOC_NAME[doc.type]}`, `${doc.no} ${doc.title}`);
  // 报备环节：提交时送达报备岗位并留痕，不阻断审批
  buildSteps(c, doc.type, doc.orgId, doc.channel, Math.abs(doc.amount), crossSubject, true).forEach((s) => {
    doc.log.push({ time: c.now, user: who(c), action: `报备：${s.name}`, comment: s.userId ? `已送达 ${USERS.find((u) => u.id === s.userId)?.name}` : '报备岗位缺少在岗人员，未送达' });
    notify(c, s.userId, `${DOC_NAME[doc.type]}报备：${doc.title}`, `/docs/${doc.id}`);
  });
  if (!doc.steps.length) { recheck(c, doc); finish(c, doc); return; }
  doc.steps[0].status = 'current';
  notify(c, doc.steps[0].userId, `${DOC_NAME[doc.type]}待审批：${doc.title}`, `/docs/${doc.id}`);
}

/** 审批：通过 / 退回 */
export function act(c: Ctx, docId: string, decision: 'approve' | 'reject', comment: string) {
  const doc = docOf(c, docId);
  if (doc.status !== 'approving') fail('单据不在审批中');
  const i = doc.steps.findIndex((s) => s.status === 'current');
  const cur = doc.steps[i];
  if (!cur || cur.userId !== c.user.id) fail('当前环节不由您办理');
  if (decision === 'reject' && !comment.trim()) fail('退回须填写审批意见');
  // 通过时复核：末环节通过前按当时余额重新校验，不满足时不得通过
  if (decision === 'approve' && !doc.steps[i + 1]) recheck(c, doc);
  cur.time = c.now; cur.comment = comment.trim() || undefined;
  doc.log.push({ time: c.now, user: who(c), action: decision === 'approve' ? `${cur.name} 通过` : `${cur.name} 退回`, comment: cur.comment });
  log(c, decision === 'approve' ? '审批通过' : '审批退回', `${doc.no} ${doc.title}`);
  if (decision === 'reject') {
    cur.status = 'rejected'; doc.status = 'rejected'; doc.finishedAt = c.now;
    undo(c, doc);
    notify(c, doc.createdBy, `${DOC_NAME[doc.type]}被退回：${doc.title}`, `/docs/${doc.id}`);
    return;
  }
  cur.status = 'approved';
  const next = doc.steps[i + 1];
  if (next) { next.status = 'current'; notify(c, next.userId, `${DOC_NAME[doc.type]}待审批：${doc.title}`, `/docs/${doc.id}`); } else finish(c, doc);
}

export function withdraw(c: Ctx, docId: string) {
  const doc = docOf(c, docId);
  if (doc.status !== 'approving' || doc.createdBy !== c.user.id) fail('仅发起人可撤回审批中的单据');
  doc.status = 'withdrawn'; doc.finishedAt = c.now;
  doc.steps.forEach((s) => { if (s.status === 'current') s.status = 'wait'; });
  doc.log.push({ time: c.now, user: who(c), action: '撤回' });
  log(c, '撤回单据', `${doc.no} ${doc.title}`);
  undo(c, doc);
}

/** 退回或撤回的预提单、兑现单、评价单转回待提交，在原单上修改后重新提交（沿用原单号） */
export function reopen(c: Ctx, docId: string) {
  const doc = docOf(c, docId);
  if (!isReturned(doc) || !['accrual', 'settle', 'evaluate'].includes(doc.type)) fail('该单据不支持重新编辑');
  if (doc.createdBy !== c.user.id) fail('仅发起人可修改后重新提交');
  archiveRound(doc);
  doc.status = 'draft';
  if (doc.type === 'evaluate') { const rt = rtOf(c, doc.schemeIds[0]); doc.payload.metrics = metricsOf(c, schemeOf(c, rt.schemeId), rt); doc.amount = doc.payload.metrics.cost; }
  doc.log.push({ time: c.now, user: who(c), action: '重新编辑' });
}

export function submitDraft(c: Ctx, docId: string, note?: string, opt: { confirmZero?: boolean } = {}) {
  const doc = docOf(c, docId);
  if (doc.status !== 'draft') fail('单据已提交');
  if (note !== undefined) doc.note = note;
  if (doc.type === 'settle') { if (opt.confirmZero) doc.payload.zeroConfirmed = true; checkSettle(c, doc); }
  if (doc.type === 'evaluate' && !doc.payload.conclusion?.trim()) fail('请填写评价结论');
  if (doc.type === 'evaluate' && !doc.payload.rating) fail('请选择评价等级');
  if (doc.type === 'evaluate' && doc.payload.sysRating && doc.payload.rating !== doc.payload.sysRating && !doc.payload.ratingReason?.trim()) fail('评价等级与系统建议等级不一致，请填写调整理由');
  if (doc.type === 'accrual') {
    if (doc.payload.accrual!.some((l) => l.final !== l.calc && !l.reason?.trim())) fail('调整后的预提金额须填写调整原因');
    doc.payload.accrual!.forEach((l) => { const cap = accrualCap(rtOf(c, l.schemeId)); if (l.final > cap) fail(`「${schemeOf(c, l.schemeId).basic.name}」预提金额 ${yuan(l.final)} 元超过上限（预算占用 − 已兑现）${yuan(cap)} 元，请调整后提交`); });
  }
  startFlow(c, doc);
}

/** 退回、撤回后重新提交时可修改的内容（未填写的沿用原单） */
export interface ResubmitPatch {
  note?: string; reason?: string; amount?: number;
  items?: { schemeId: string; amount: number }[]; crossYear?: string; supplement?: string; attachments?: Attachment[];
  effective?: string;
  lines?: { orgId: string; amount: number }[];
  method?: '扣佣' | '追款' | '下期抵扣'; rows?: NonNullable<DocPayload['clawRows']>;
  kind?: '全部终止' | '部分终止'; date?: string; keep?: number;
}
/**
 * 九类单据统一：退回或撤回后在原单修改并重新提交，沿用原单号，从第一环节重走，历次审批轨迹按报送次数保留。
 * 预提、兑现、评价单转回待提交后在单据页修改；其余单据按 patch 修改并立即重新提交（各项管控按当时余额重新校验）。
 */
export function resubmit(c: Ctx, docId: string, patch: ResubmitPatch = {}): string {
  const doc = docOf(c, docId); const p = doc.payload;
  if (!isReturned(doc)) fail('仅已退回或已撤回的单据可修改后重新提交');
  if (doc.createdBy !== c.user.id) fail('仅发起人可修改后重新提交');
  const reason = patch.reason ?? p.reason ?? doc.note ?? '';
  switch (doc.type) {
    case 'accrual': case 'settle': case 'evaluate': reopen(c, docId); return docId;
    case 'initiation': return submitInitiation(c, doc.masterId!, patch.items ?? p.items!.map((it) => ({ schemeId: it.schemeId, amount: it.amount })), patch.note ?? doc.note ?? '', { crossYear: patch.crossYear ?? p.crossYear, supplement: patch.supplement ?? p.supplement, attachments: patch.attachments ?? doc.attachments }, doc);
    case 'change': return submitChange(c, p.draftId!, patch.effective ?? p.effective!, patch.note ?? doc.note ?? '');
    case 'adjust': return createAdjust(c, { adjustKind: p.adjustKind!, schemeId: doc.schemeIds[0], poolId: p.poolId!, toPoolId: p.toPoolId, amount: patch.amount ?? doc.amount, reason }, doc);
    case 'allocate': return createAllocate(c, p.poolId!, patch.lines ?? p.lines!.map((l) => ({ orgId: l.orgId, amount: l.amount })), reason, doc);
    case 'clawback': return createClawback(c, { schemeId: doc.schemeIds[0], settleDocId: p.settleDocId, method: patch.method ?? p.method!, rows: patch.rows ?? p.clawRows!, reason }, doc);
    case 'terminate': return createTerminate(c, { schemeId: doc.schemeIds[0], kind: patch.kind ?? p.terminateKind!, date: patch.date ?? p.date!, keep: patch.keep ?? p.keep ?? 0, reason, attachments: patch.attachments ?? doc.attachments }, doc);
  }
}

/** 作废或删除单据：从未提交过的草稿直接删除；进入过审批的单据（已退回、已撤回、重新编辑中）作废留痕 */
function dropDoc(c: Ctx, doc: Doc, reason: string) {
  const lc = c.w.lc;
  const never = doc.status === 'draft' && !doc.submittedAt;
  if (never) lc.docs.splice(lc.docs.indexOf(doc), 1);
  else { archiveRound(doc); doc.status = 'voided'; doc.finishedAt = c.now; doc.log.push({ time: c.now, user: who(c), action: '作废', comment: reason }); }
  if (doc.type === 'change' && doc.payload.draftId) { const i = c.w.schemes.findIndex((s) => s.id === doc.payload.draftId && s.status === 'draft' && !!s.change); if (i >= 0) c.w.schemes.splice(i, 1); }
  if (['settle', 'evaluate', 'change', 'adjust', 'clawback', 'terminate'].includes(doc.type)) { const rt = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]); if (rt) event(c, rt, `${DOC_NAME[doc.type]} ${doc.no}${doc.payload.period ? `（${doc.payload.period}）` : ''}${never ? '草稿已删除' : '已作废'}：${reason}`, never ? undefined : doc.id); }
  log(c, never ? `删除${DOC_NAME[doc.type]}草稿` : `作废${DOC_NAME[doc.type]}`, `${doc.no} ${doc.title}`);
  return never ? 'deleted' as const : 'voided' as const;
}
export function discardDoc(c: Ctx, docId: string, reason = ''): 'deleted' | 'voided' {
  const doc = docOf(c, docId);
  if (doc.status === 'approving') fail('审批中的单据须先撤回，再作废');
  if (!['draft', 'rejected', 'withdrawn'].includes(doc.status)) fail('已办结的单据不能作废');
  if (doc.type === 'initiation' && isReturned(doc) && !pendingInitiationItems(doc).length) fail('原立项单已无待重报的子方案');
  if (doc.createdBy !== c.user.id && !canOperate(c.user, doc.orgId, doc.channel)) fail('仅发起人或本机构同岗位人员可作废单据');
  if ((doc.submittedAt || doc.status !== 'draft') && !reason.trim()) fail('作废已报送过的单据须填写作废原因');
  return dropDoc(c, doc, reason.trim() || '发起人删除草稿');
}

/* ---------- 退回 / 撤回时的回滚 ---------- */
function undo(c: Ctx, doc: Doc) {
  const p = doc.payload;
  const how = doc.status === 'withdrawn' ? '撤回' : '退回';
  if (doc.type === 'initiation') {
    p.items!.forEach((it) => {
      const rt = rtOf(c, it.schemeId); const s = schemeOf(c, it.schemeId);
      entry(c, it.poolId, '预占释放', { reserved: -it.amount }, { schemeId: it.schemeId, docId: doc.id, note: `立项单${how}` });
      rt.reserved = 0; s.status = 'draft';
      event(c, rt, `立项单 ${doc.no} ${how}，预占额度已释放`, doc.id);
    });
  } else if (doc.type === 'change') {
    const d = c.w.schemes.find((s) => s.id === p.draftId); if (d) d.status = 'draft';
  } else if (doc.type === 'adjust' && p.adjustKind !== '调减') {
    entry(c, p.poolId!, '预占释放', { reserved: -doc.amount }, { docId: doc.id, schemeId: doc.schemeIds[0], note: `预算调整单${how}` });
    if (p.adjustKind === '追加') { const rt = rtOf(c, doc.schemeIds[0]); rt.reserved = Math.max(0, rt.reserved - doc.amount); }
  } else if (doc.type === 'allocate') {
    entry(c, p.poolId!, '预占释放', { reserved: -doc.amount }, { docId: doc.id, note: `额度下拨单${how}` });
  }
}

/* ================= 通用机制三：通过时复核 ================= */
/** 末环节审批通过前，按当时余额与方案状态重新校验；不满足时抛出 BizError，单据停留在当前环节 */
export function recheck(c: Ctx, doc: Doc) {
  const lc = c.w.lc; const p = doc.payload;
  const stop = (m: string) => fail(`审批通过前复核未通过：${m}。请退回发起人调整后重新提交`);
  try {
    if (doc.type === 'settle') checkSettle(c, doc);
    if (doc.type === 'adjust' && p.adjustKind !== '调剂') {
      const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
      if (!LIVE.includes(s.status)) fail(`方案当前状态为“${s.status === 'terminated' ? '已终止' : '已结清'}”，不能再调整预算占用`);
      if (p.adjustKind === '调减') { const room = adjustDownRoom(lc, rt, doc.id); if (doc.amount > room) fail(`调减金额 ${yuan(doc.amount)} 元超过当前可调减上限 ${yuan(room)} 元（预算占用 ${yuan(rt.occupied)} − 已兑现 ${yuan(rt.settled)} − 在办兑现 ${yuan(holdSettle(lc, rt.schemeId))}）`); }
    }
    if (doc.type === 'clawback') { const rt = rtOf(c, doc.schemeIds[0]); const room = clawRoom(lc, rt, doc.id); if (doc.amount > room) fail(`追回金额 ${yuan(doc.amount)} 元超过当前可追回上限 ${yuan(room)} 元（已兑现净额 ${yuan(rt.settled)} − 其他在办追回）`); }
    if (doc.type === 'terminate') {
      const rt = rtOf(c, doc.schemeIds[0]);
      if (rt.terminate) fail('该方案已办理终止');
      terminateBlockers(c, rt.schemeId);
      if (p.terminateKind === '部分终止' && (p.keep ?? 0) > rt.occupied - rt.settled) fail(`保留金额 ${yuan(p.keep)} 元超过当前未兑现占用 ${yuan(rt.occupied - rt.settled)} 元`);
    }
  } catch (e) {
    if (e instanceof BizError && !e.message.startsWith('审批通过前复核未通过')) stop(e.message.replace(/。$/, ''));
    throw e;
  }
}

/** 预提余额不得超过未兑现占用：占用减少（调减、终止、追回）后超出部分即时冲回 */
function capAccrual(c: Ctx, rt: Runtime, docId: string, note: string, to = accrualCap(rt)) {
  const over = rt.accrued - Math.max(0, to);
  if (over <= 0) return;
  entry(c, rt.poolId!, '预提冲回', { accrued: -over }, { docId, schemeId: rt.schemeId, note });
  rt.accrued -= over;
  const s = schemeOf(c, rt.schemeId);
  iface(c, { system: 'SAP', direction: '推送', biz: '预提冲回', ref: lcDocNo(c, docId), docId, summary: `${s.basic.name}：${note}`, amount: -over, status: '成功' });
  event(c, rt, `冲回预提 ${yuan(over)} 元（${note}）`, docId);
}
const lcDocNo = (c: Ctx, docId: string) => c.w.lc.docs.find((d) => d.id === docId)?.no ?? '';

/* ---------- 审批通过后的联动 ---------- */
function finish(c: Ctx, doc: Doc) {
  doc.status = 'approved'; doc.finishedAt = c.now;
  const p = doc.payload;
  const lc = c.w.lc;
  switch (doc.type) {
    case 'initiation': {
      p.items!.forEach((it) => {
        const rt = rtOf(c, it.schemeId); const s = schemeOf(c, it.schemeId);
        entry(c, it.poolId, '立项占用', { reserved: -it.amount, occupied: it.amount }, { schemeId: it.schemeId, docId: doc.id });
        rt.reserved = 0; rt.occupied = it.amount; rt.estimate = it.amount; rt.origEstimate = it.amount; rt.publishedAt = c.now;
        rt.versions.push({ version: s.version, docId: doc.id, effective: s.basic.periodStart ?? today(c), note: '立项', base: it.amount });
        s.status = dayNum(s.basic.periodStart ?? today(c)) <= dayNum(today(c)) ? 'running' : 'approved';
        event(c, rt, `立项审批通过，占用预算 ${yuan(it.amount)} 元，方案已发布至执行机构`, doc.id);
      });
      iface(c, { system: '预算管理系统', direction: '推送', biz: '预算占用回写', ref: doc.no, docId: doc.id, summary: `${orgName(doc.orgId)} 立项占用 ${p.items!.length} 个子方案`, amount: doc.amount, status: '成功' });
      activeUsers(c.w.lc).filter((u) => u.role === 'handler' && u.id !== doc.createdBy && inOrg(doc.orgId, u.orgId) && (!u.channel || u.channel === doc.channel))
        .forEach((u) => notify(c, u.id, `新方案已发布：${doc.title}`, `/plans/${doc.masterId}`));
      break;
    }
    case 'change': {
      const from = schemeOf(c, doc.schemeIds[0]); const draft = schemeOf(c, p.draftId!); const rt = rtOf(c, from.id);
      const old = structuredClone(from); const neo = structuredClone(draft);
      Object.assign(from, neo, { id: old.id, status: old.status, code: old.code });
      Object.assign(draft, old, { id: neo.id, status: 'archived' as const });
      const prevBase = [...rt.versions].sort((a, b) => b.version - a.version)[0]?.base ?? rt.origEstimate ?? rt.estimate ?? 0;
      rt.versions.push({ version: from.version, snapshotId: draft.id, docId: doc.id, effective: p.effective!, note: p.reason ?? '', base: p.amountAfter ?? prevBase });
      const prev = rt.versions.find((v) => v.version === old.version); if (prev) prev.snapshotId = draft.id;
      const later = dayNum(p.effective!) > dayNum(today(c));
      event(c, rt, `方案变更审批通过，v${from.version} 自 ${p.effective} 起生效${later ? `（生效日之前的统计期仍按 v${old.version} 计算）` : ''}；预提金额在下次预提时重估`, doc.id);
      if (p.amountAfter != null && p.amountAfter !== rt.estimate) { rt.targetBudget = p.amountAfter; event(c, rt, `变更后预算 ${yuan(p.amountAfter)} 元，现行预算 ${yuan(rt.estimate)} 元，需办理预算${p.amountAfter > (rt.estimate ?? 0) ? '追加' : '调减'}`, doc.id); }
      break;
    }
    case 'adjust': {
      if (p.adjustKind === '调剂') {
        entry(c, p.poolId!, '调剂转出', { reserved: -doc.amount, total: -doc.amount }, { docId: doc.id, note: p.reason });
        entry(c, p.toPoolId!, '调剂转入', { total: doc.amount }, { docId: doc.id, note: p.reason });
      } else {
        const rt = rtOf(c, doc.schemeIds[0]);
        if (p.adjustKind === '追加') {
          entry(c, p.poolId!, '追加占用', { reserved: -doc.amount, occupied: doc.amount }, { docId: doc.id, schemeId: rt.schemeId, note: p.reason });
          rt.reserved = Math.max(0, rt.reserved - doc.amount); rt.occupied += doc.amount; rt.estimate = (rt.estimate ?? 0) + doc.amount;
          if (rt.targetBudget != null && rt.estimate >= rt.targetBudget) rt.targetBudget = null;
        } else {
          // 调减：核减现行预算与占用，额度回到预算池可用余额（不计入“已释放”，已释放只统计结余、终止、追回释放）
          entry(c, p.poolId!, '调减占用', { occupied: -doc.amount }, { docId: doc.id, schemeId: rt.schemeId, note: p.reason });
          rt.occupied -= doc.amount; rt.estimate = (rt.estimate ?? 0) - doc.amount;
          if (rt.targetBudget != null && rt.estimate <= rt.targetBudget) rt.targetBudget = null;
          capAccrual(c, rt, doc.id, '预算调减后预提余额超出未兑现占用');
        }
        event(c, rt, `预算${p.adjustKind} ${yuan(doc.amount)} 元，现行预算 ${yuan(rt.estimate)} 元，当前占用 ${yuan(rt.occupied)} 元`, doc.id);
      }
      iface(c, { system: '预算管理系统', direction: '推送', biz: '预算调整回写', ref: doc.no, docId: doc.id, summary: `${p.adjustKind}：${poolName(lc.pools.find((x) => x.id === p.poolId))}`, amount: doc.amount, status: '成功' });
      break;
    }
    case 'allocate': {
      const from = lc.pools.find((x) => x.id === p.poolId)!;
      entry(c, from.id, '下拨下级', { reserved: -doc.amount, total: -doc.amount }, { docId: doc.id, note: p.reason });
      p.lines!.forEach((l) => {
        let to = lc.pools.find((x) => x.orgId === l.orgId && x.channel === from.channel && x.subject === from.subject && x.year === from.year);
        if (!to) { to = { id: nid(c, 'P'), orgId: l.orgId, channel: from.channel, subject: from.subject, year: from.year }; lc.pools.push(to); }
        l.poolId = to.id;
        entry(c, to.id, '上级下拨', { total: l.amount }, { docId: doc.id, note: `${orgName(from.orgId)}下拨` });
        activeUsers(c.w.lc).filter((u) => u.role === 'budget' && u.orgId === l.orgId).forEach((u) => notify(c, u.id, `收到上级下拨额度 ${yuan(l.amount)} 元：${from.subject}`, `/budget/pools/${to!.id}`));
      });
      iface(c, { system: '预算管理系统', direction: '推送', biz: '额度下拨回写', ref: doc.no, docId: doc.id, summary: `${orgName(from.orgId)} 向 ${p.lines!.length} 家机构下拨 ${from.subject}`, amount: doc.amount, status: '成功' });
      break;
    }
    case 'accrual': {
      const bySubject = new Map<string, number>();
      p.accrual!.forEach((l) => {
        const rt = rtOf(c, l.schemeId); const s = schemeOf(c, l.schemeId);
        // 通过时按当时已兑现重新核定：审批期间已兑现的部分从本期预提中扣除；已结清、已终止的方案不再预提；不超过未兑现占用
        const paid = Math.max(0, rt.settled - (l.settledAt ?? rt.settled));
        const closed = !LIVE.includes(s.status) || rt.terminate?.kind === '全部终止';
        const fin = closed ? 0 : Math.min(Math.max(0, l.final - paid), accrualCap(rt));
        if (fin !== l.final) { l.submitted = l.final; l.final = fin; l.recheck = closed ? '审批通过时方案已结清或终止，不再预提' : `审批通过时按当时已兑现重新核定（审批期间已兑现 ${yuan(paid)} 元）`; }
        l.prev = rt.accrued;
        const delta = l.final - rt.accrued;
        if (delta) entry(c, l.poolId, delta > 0 ? '预提' : '预提冲回', { accrued: delta }, { docId: doc.id, schemeId: l.schemeId, note: `${p.accrualCutoff ?? p.month} ${p.accrualKind === 'temporary' ? '临时' : '月度'}预提（全冲全提）` });
        rt.accrued = l.final;
        event(c, rt, `${p.month} 预提 ${yuan(l.final)} 元（${l.basis}）`, doc.id);
        const pool = lc.pools.find((x) => x.id === l.poolId)!;
        bySubject.set(pool.subject, (bySubject.get(pool.subject) ?? 0) + l.final);
      });
      reconcileAccrualDetails(doc, lc);
      doc.amount = p.accrual!.reduce((a, l) => a + l.final, 0);
      p.voucher = `SAP${p.month!.replace('-', '')}${String(lc.seq).padStart(5, '0')}`;
      iface(c, { system: 'SAP', direction: '推送', biz: p.accrualKind === 'temporary' ? '临时预提' : '月度预提', ref: doc.no, docId: doc.id, summary: `${orgName(doc.orgId)}｜${doc.channel}｜${[...bySubject.keys()].join('、')}（按机构-渠道-预算科目-成本中心汇总）`, amount: doc.amount, status: '成功', receipt: `凭证号 ${p.voucher}` });
      iface(c, { system: '智慧投产分析平台', direction: '推送', biz: '预提数据', ref: doc.no, docId: doc.id, summary: `${p.month} 预提明细 ${p.accrual!.length} 个子方案`, amount: doc.amount, status: '成功' });
      if (p.accrualDetails?.length) iface(c, { system: '财务数据集市', direction: '推送', biz: '预提明细', ref: doc.no, docId: doc.id, summary: `${p.accrualCutoff} 人—事—单明细 ${p.accrualDetails.length} 条`, amount: doc.amount, status: '成功', receipt: `批次 ${doc.id}，明细与汇总金额一致` });
      break;
    }
    case 'settle': {
      const s = schemeOf(c, doc.schemeIds[0]);
      if ((p.payChannels ?? effectivePayChannels(s)).includes('佣金加款')) { p.pay = 'pending'; event(c, rtOf(c, s.id), `兑现单 ${doc.no} 审批通过，待财务审核岗随发放批次推送佣金系统`, doc.id); } else { p.pay = 'none'; finalizeSettle(c, doc); }
      break;
    }
    case 'clawback': {
      const rt = rtOf(c, doc.schemeIds[0]);
      entry(c, rt.poolId!, '追回冲减', { settled: -doc.amount, occupied: -doc.amount, released: doc.amount }, { docId: doc.id, schemeId: rt.schemeId, note: `${p.method}，${p.clawRows!.length} 笔` });
      rt.clawed += doc.amount; rt.settled -= doc.amount; rt.occupied -= doc.amount; rt.released += doc.amount;
      event(c, rt, `追回冲销 ${yuan(doc.amount)} 元（${p.method}${p.method === '下期抵扣' ? '，在下期兑现单自动带出抵扣行' : ''}）`, doc.id);
      if (p.method === '扣佣') p.pay = 'pending';
      break;
    }
    case 'terminate': {
      const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
      const full = p.terminateKind === '全部终止';
      const rel = Math.max(0, rt.occupied - rt.settled - (full ? 0 : p.keep ?? 0));
      if (rel) { entry(c, rt.poolId!, '终止释放', { occupied: -rel, released: rel }, { docId: doc.id, schemeId: rt.schemeId, note: p.terminateKind }); rt.occupied -= rel; rt.released += rel; }
      doc.amount = rel;
      rt.terminate = { kind: p.terminateKind!, date: p.date!, docId: doc.id };
      if (full) s.status = 'terminated';
      capAccrual(c, rt, doc.id, full ? '方案全部终止，冲回预提' : '部分终止后预提余额超出保留金额', full ? 0 : accrualCap(rt));
      // 终止通过时自动作废该方案未在审批中的兑现单、预算调整单与变更草稿
      lc.docs.filter((d) => d.schemeIds[0] === s.id && ['settle', 'adjust', 'change'].includes(d.type) && ['draft', 'rejected', 'withdrawn'].includes(d.status)).forEach((d) => dropDoc(c, d, `方案${p.terminateKind}（${doc.no}）审批通过，自动作废`));
      c.w.schemes.filter((x) => x.change?.fromId === s.id && x.status === 'draft').forEach((x) => c.w.schemes.splice(c.w.schemes.indexOf(x), 1));
      rt.targetBudget = null;
      event(c, rt, `${p.terminateKind}审批通过，释放预算 ${yuan(rel)} 元${full ? '，预提余额已冲回' : `，保留 ${yuan(p.keep ?? 0)} 元待终止结算`}`, doc.id);
      break;
    }
    case 'evaluate': {
      const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
      s.status = 'evaluated'; rt.evalDocId = doc.id;
      event(c, rt, `方案评价完成，评价等级：${p.rating}`, doc.id);
      const rtxt = roiText(p.metrics!);
      iface(c, { system: '智慧投产分析平台', direction: '推送', biz: '方案效益指标', ref: doc.no, docId: doc.id, summary: `${s.basic.name}：${rtxt.label} ${rtxt.value}，预算执行率 ${pct(p.metrics!.budgetRate)}`, amount: p.metrics!.cost, status: '成功' });
      break;
    }
  }
  notify(c, doc.createdBy, `${DOC_NAME[doc.type]}审批通过：${doc.title}`, `/docs/${doc.id}`);
}

/* ---------- 主方案与归属 ---------- */
function masterCode(lc: LCState, orgId: string, start: string) {
  if (!start) return '';
  const prefix = `ZF-${orgId}-${start.slice(0, 7).replace('-', '')}-`;
  let seq = lc.masters.filter((m) => m.orgId === orgId).length + 1;
  const codes = new Set(lc.masters.map((m) => m.code));
  while (codes.has(prefix + String(seq).padStart(2, '0'))) seq++;
  return prefix + String(seq).padStart(2, '0');
}

export function completeMasterPeriod(c: Ctx, id: string, start: string, end: string) {
  const m = c.w.lc.masters.find((item) => item.id === id) ?? fail('主方案不存在');
  if (!canOperate(c.user, m.orgId, m.channel) || !hasPerm(c.w.lc, c.user, 'plan.edit')) fail('无权维护此主方案');
  if (m.periodStart && m.periodEnd) fail('方案期间已登记，请刷新后查看');
  if (!start || !end || end < start) fail('请选择有效的起止日期');
  m.periodStart = start;
  m.periodEnd = end;
  m.code ||= masterCode(c.w.lc, m.orgId, start);
  log(c, '补充主方案期间', m.name);
}

export const masterInfoBaseline = (m: Master) =>
  JSON.stringify([m.name, m.channel, m.periodStart, m.periodEnd, m.goal, m.targets, m.channelRouting]);

type MasterInfo = Pick<Master, 'name' | 'channel' | 'periodStart' | 'periodEnd' | 'goal' | 'targets' | 'channelRouting'>;

export function updateMasterInfo(c: Ctx, id: string, input: MasterInfo, baseline: string, sign?: string) {
  const lc = c.w.lc;
  const m = lc.masters.find(item => item.id === id) ?? fail('主方案不存在');
  if (!canOperate(c.user, m.orgId, m.channel) || !hasPerm(lc, c.user, 'plan.edit')) fail('无权维护此主方案');
  if (masterInfoBaseline(m) !== baseline) fail('主方案信息已更新，请重新打开核对');
  const ids = new Set(lc.runtimes.filter(rt => rt.masterId === m.id).map(rt => rt.schemeId));
  const children = c.w.schemes.filter(s => ids.has(s.id));
  if (children.some(s => s.status !== 'draft')) fail('已有子方案提交或生效，基本信息已锁定');
  if (!input.name.trim() || input.name.trim().length > 50) fail('请填写 1 至 50 字的主方案名称');
  if (!input.periodStart || !input.periodEnd || input.periodEnd < input.periodStart) fail('请选择有效的起止日期');
  if (input.channel !== m.channel && (children.length || lc.docs.some(d => d.masterId === id) || m.rules?.version || !canOperate(c.user, m.orgId, input.channel))) {
    fail('渠道受岗位、既有子方案、报送记录或通用规则限制');
  }
  if (input.periodStart !== m.periodStart || input.periodEnd !== m.periodEnd) {
    const outside = children.filter(s => (s.basic.periodStart && s.basic.periodStart < input.periodStart) || (s.basic.periodEnd && s.basic.periodEnd > input.periodEnd));
    if (outside.length) fail(`请先调整超出新期间的子方案：${outside.map(s => s.basic.name || s.id).join('、')}`);
  }
  const prior = masterInfoBaseline(m);
  const routing = Object.prototype.hasOwnProperty.call(input, 'channelRouting')
    ? channelRouting(input.channel, input.channelRouting?.businessLine, input.channelRouting?.confirmation)
    : input.channel === m.channel ? m.channelRouting : channelRouting(input.channel);
  Object.assign(m, input, { name: input.name.trim() });
  for (const child of children) {
    if (child.basic.parentObjective?.masterId === m.id) child.basic.parentObjective = masterObjective(m);
  }
  if (routing) m.channelRouting = { ...routing }; else delete m.channelRouting;
  if (m.rules) {
    m.rules.carrier.basic.periodStart = m.periodStart;
    m.rules.carrier.basic.periodEnd = m.periodEnd;
  }
  m.code ||= masterCode(lc, m.orgId, m.periodStart);
  const name = sign?.trim();
  if (name && !m.attachments.some(a => a.name === name && a.kind === '签报')) {
    m.attachments.push({ name, kind: '签报', by: c.user.name, at: c.now });
  }
  if (prior !== masterInfoBaseline(m) || name) log(c, '编辑主方案信息', m.name);
  return true;
}

export function saveSharedBudgets(c: Ctx, id: string, groups: NonNullable<Master['sharedBudgets']>, baseline: string) {
  const lc = c.w.lc;
  const m = lc.masters.find(item => item.id === id) ?? fail('主方案不存在');
  if (!canOperate(c.user, m.orgId, m.channel) || !hasPerm(lc, c.user, 'plan.edit')) fail('无权维护此主方案');
  if (JSON.stringify(m.sharedBudgets ?? []) !== baseline) fail('共享预算已更新，请重新打开核对');
  const ids = new Set(lc.runtimes.filter(rt => rt.masterId === id).map(rt => rt.schemeId));
  const fixed = new Set(c.w.schemes.filter(s => ids.has(s.id) && s.status !== 'draft').map(s => s.id));
  const problem = sharedBudgetProblem(groups, ids, lc.runtimes, m.sharedBudgets ?? [], fixed);
  if (problem) fail(problem);
  m.sharedBudgets = groups.map(g => ({...g, name: g.name.trim(), schemeIds: [...g.schemeIds]}));
  log(c, '维护主方案共享预算', m.name);
  return true;
}

export function createMaster(c: Ctx, x: Pick<Master, 'name' | 'orgId' | 'channel' | 'periodStart' | 'periodEnd' | 'goal'> & Partial<Master>): string {
  const lc = c.w.lc;
  if (!x.periodStart || !x.periodEnd || x.periodEnd < x.periodStart) fail('请选择有效的方案起止日期');
  const routing = channelRouting(x.channel, x.channelRouting?.businessLine, x.channelRouting?.confirmation);
  if (routing && (!canOperate(c.user, x.orgId, x.channel) || !hasPerm(lc,c.user,'plan.edit'))) fail('此渠道不在当前岗位的方案办理范围');
  const id = x.id ?? nid(c, 'M');
  lc.masters.unshift({ targets: [], attachments: [], ...x, ...(routing && {channelRouting:routing}), id, code: masterCode(lc, x.orgId, x.periodStart), createdBy: who(c), createdAt: c.now });
  log(c, '新建主方案', x.name);
  return id;
}
export function attachScheme(c: Ctx, schemeId: string, masterId: string) {
  const s = schemeOf(c, schemeId);
  const lc = c.w.lc;
  const kind = s.basic.category === 'JG' || s.basic.category === 'KH' ? 'ledger' : 'rule';
  const old = lc.runtimes.find((r) => r.schemeId === schemeId);
  if (old) {
    if (old.masterId !== masterId && lc.masters.find(m => m.id === old.masterId)?.sharedBudgets?.some(g => g.schemeIds.includes(schemeId))) {
      fail('请先从原主方案的共享预算移除此子方案');
    }
    old.masterId = masterId;
    return;
  }
  lc.runtimes.push({ schemeId, masterId, kind, estimate: null, reserved: 0, occupied: 0, accrued: 0, settled: 0, released: 0, clawed: 0, versions: [], settledPeriods: [], events: [{ time: c.now, text: '创建子方案', user: who(c) }], ...(kind === 'ledger' ? { ledger: { item: '', quota: null, unitPrice: null } } : {}) });
}

/** 删除子方案草稿，已报送过的明细在原立项单留存。 */
export function deleteScheme(c: Ctx, schemeId: string) {
  const s = schemeOf(c, schemeId); const lc = c.w.lc;
  if (s.status !== 'draft') fail('仅草稿状态的子方案可以删除');
  if (s.change) fail('变更草稿请使用“放弃变更”');
  if (!canOperate(c.user, s.basic.orgId, s.basic.channel)) fail('只能删除本机构、本渠道的子方案草稿');
  const master = lc.masters.find(m => m.id === lc.runtimes.find(r => r.schemeId === s.id)?.masterId);
  if (master?.sharedBudgets?.some(group => group.schemeIds.includes(s.id))) fail('此子方案属于共享预算，请先在主方案调整共享范围');
  lc.docs.filter((d) => d.type === 'initiation' && isReturned(d)).forEach((d) => {
    const item = pendingInitiationItems(d).find(it => it.schemeId === schemeId);
    if (!item) return;
    item.schemeName ??= s.basic.name;
    item.draftDeleted = true;
    if (d.payload.items?.every(it => it.draftDeleted)) dropDoc(c, d, '所含子方案草稿已全部删除');
  });
  c.w.schemes.splice(c.w.schemes.indexOf(s), 1);
  const i = lc.runtimes.findIndex((r) => r.schemeId === schemeId); if (i >= 0) lc.runtimes.splice(i, 1);
  log(c, '删除子方案草稿', s.basic.name || s.id);
}

/* ---------- 立项 ---------- */
function canReuseInitiation(doc: Doc, schemeIds: Set<string>, userId: string) {
  return doc.createdBy === userId && doc.schemeIds.length === schemeIds.size
    && pendingInitiationItems(doc).length === doc.schemeIds.length && doc.schemeIds.every(id => schemeIds.has(id));
}

export function initiationResubmission(lc: Pick<LCState, 'docs'>, masterId: string, ids: string[], userId: string) {
  const selected = new Set(ids);
  const previous = lc.docs.filter(d => d.type === 'initiation' && d.masterId === masterId && isReturned(d)
    && pendingInitiationItems(d).some(item => selected.has(item.schemeId)));
  const original = previous.length === 1 && canReuseInitiation(previous[0], selected, userId) ? previous[0] : undefined;
  return { previous, original };
}

export function submitInitiation(c: Ctx, masterId: string, items: { schemeId: string; amount: number }[], note: string, opt: { crossYear?: string; supplement?: string; attachments?: Attachment[] } = {}, reuse?: Doc): string {
  const lc = c.w.lc;
  const m = lc.masters.find((x) => x.id === masterId) ?? fail('主方案不存在');
  if (!m.periodStart || !m.periodEnd) fail('请先在主方案信息中补充方案期间');
  if (m.channelRouting || m.channel === '财富') {
    if (!canOperate(c.user,m.orgId,m.channel) || !hasPerm(lc,c.user,'plan.edit')) fail('此渠道不在当前岗位的方案办理范围');
    if (buildSteps(c,'initiation',m.orgId,m.channel,items.reduce((n,it) => n + it.amount,0)).some(step => {
      const handler = activeUser(lc, step.userId);
      return !handler || (!!handler.channel && handler.channel !== m.channel);
    })) fail('此渠道的立项审批岗位尚未配置，请核实权限归口');
  }
  if (!items.length) fail('请选择要提交立项的子方案');
  if (items.some(it => rtOf(c, it.schemeId).masterId !== masterId)) fail('本次立项包含其他主方案的子方案');
  const shortage = sharedBudgetShortage(m, lc.runtimes, items);
  if (shortage) fail(shortage);
  const ids = items.map(item => item.schemeId);
  const selected = new Set(ids);
  if (selected.size !== ids.length) fail('同一子方案只能提交一次');
  const { previous, original } = initiationResubmission(lc, masterId, ids, c.user.id);
  if (reuse && (!previous.includes(reuse) || !canReuseInitiation(reuse, selected, c.user.id))) {
    fail('原单所含子方案已变化，请在主方案选择待报送的子方案。');
  }
  const base = reuse ?? original;
  const need = new Map<string, number>();
  const rows = items.map((it) => {
    const s = schemeOf(c, it.schemeId);
    if (m.channelRouting && (s.basic.channel !== m.channel || s.basic.orgId !== m.orgId)) fail('子方案与主方案的渠道归口不一致');
    if (s.status !== 'draft') fail(`「${s.basic.name}」不是草稿状态`);
    if (!(it.amount > 0)) fail(`请填写「${s.basic.name}」的立项预算`);
    const pool = findPool(lc, s) ?? fail(`未找到「${s.basic.name}」对应的预算池（${orgName(s.basic.orgId)}｜${s.basic.channel}｜${s.basic.budgetSubject ?? '未选科目'}｜${budgetYear(s)}年度），请先由预算管理岗完成额度划拨`);
    if (budgetYear(s) !== Number(today(c).slice(0, 4)) && !opt.crossYear?.trim()) fail(`「${s.basic.name}」占用 ${budgetYear(s)} 年度预算，须填写跨年度占用授权说明`);
    if (dayNum(s.basic.periodStart ?? today(c)) < dayNum(today(c)) && !opt.supplement?.trim() && !opt.crossYear?.trim() && dayNum(today(c)) - dayNum(s.basic.periodStart!) > 3) fail(`「${s.basic.name}」方案期间早于提交日期，属事后补录，须填写补录原因`);
    need.set(pool.id, (need.get(pool.id) ?? 0) + it.amount);
    return { s, pool, amount: it.amount };
  });
  need.forEach((amt, pid) => {
    const b = balanceOf(lc, pid);
    if (amt > b.available) fail(`预算池「${poolName(lc.pools.find((x) => x.id === pid))}」可用余额 ${yuan(b.available)} 元，不足以占用 ${yuan(amt)} 元。请先办理预算追加或调剂`);
  });
  const total = rows.reduce((a, x) => a + x.amount, 0);
  const sources = previous.filter(d => d !== base);
  const resubmittedFrom = [...new Set([...(base?.payload.resubmittedFrom ?? []), ...sources.map(d => d.id)])];
  const doc = newDoc(c, 'initiation', { title: `${m.name}（${rows.length} 个子方案）`, orgId: m.orgId, channel: m.channel, masterId, schemeIds: ids, amount: total, note, attachments: opt.attachments,
    payload: { items: rows.map(({ s, pool, amount }) => ({ schemeId: s.id, schemeName: s.basic.name, poolId: pool.id, amount })),
      resubmittedFrom: resubmittedFrom.length ? resubmittedFrom : undefined,
      crossYear: opt.crossYear?.trim() || undefined, supplement: opt.supplement?.trim() || undefined } }, base);
  // 分批或合并重报只标记原报送明细的去向，不改原单清单、说明和审批意见。
  for (const source of sources) {
    for (const item of pendingInitiationItems(source)) {
      if (selected.has(item.schemeId)) item.resubmittedDocId = doc.id;
    }
    source.log.push({ time: c.now, user: who(c), action: '子方案另单重报', comment: doc.no });
  }
  rows.forEach(({ s, pool, amount }) => {
    const rt = rtOf(c, s.id);
    if (!s.code || s.code.startsWith('（')) {
      const prefix = `${objectCode(s)}-${s.basic.undertake}-${s.basic.subCategory}-${branchOf(s.basic.orgId)}`;
      s.code = `${prefix}-${String(c.w.schemes.filter((x) => x.code.startsWith(prefix)).length + 1).padStart(4, '0')}`;
    }
    s.status = 'reviewing'; s.submittedAt = c.now;
    rt.poolId = pool.id; rt.estimate = amount; rt.reserved = amount; rt.crossYear = opt.crossYear?.trim() || undefined; rt.supplement = opt.supplement?.trim() || undefined;
    entry(c, pool.id, '立项预占', { reserved: amount }, { schemeId: s.id, docId: doc.id });
    event(c, rt, `${base ? '重新提交立项' : '提交立项'}，预占预算 ${yuan(amount)} 元`, doc.id);
  });
  startFlow(c, doc);
  return doc.id;
}

/* ---------- 方案变更 ---------- */
function diffSummary(a: Scheme, b: Scheme): string[] {
  const out: string[] = [];
  const j = (x: unknown) => JSON.stringify(x);
  if (a.basic.periodStart !== b.basic.periodStart || a.basic.periodEnd !== b.basic.periodEnd) out.push(`方案期间：${a.basic.periodStart} 至 ${a.basic.periodEnd} → ${b.basic.periodStart} 至 ${b.basic.periodEnd}`);
  if (a.basic.budgetAmount !== b.basic.budgetAmount) out.push(`预算金额：${yuan(a.basic.budgetAmount)} → ${yuan(b.basic.budgetAmount)} 元`);
  if (j(a.basic.targets) !== j(b.basic.targets)) out.push('方案目标有调整');
  if (j(a.participants) !== j(b.participants)) out.push('方案对象或参与条件有调整');
  b.rewards.forEach((r) => { const o = a.rewards.find((x) => x.id === r.id); if (!o) out.push(`新增奖励项：${r.name}`); else if (j(o) !== j(r)) out.push(`奖励项「${r.name}」的条件、标准或限制有调整`); });
  a.rewards.forEach((r) => { if (!b.rewards.some((x) => x.id === r.id)) out.push(`删除奖励项：${r.name}`); });
  if (j(a.measures) !== j(b.measures)) out.push('指标口径有调整');
  if (j(a.settlement) !== j(b.settlement)) out.push('兑现与控制设置有调整');
  if (a.basic.name !== b.basic.name) out.push(`方案名称：${a.basic.name} → ${b.basic.name}`);
  return out.length ? out : ['未检测到配置差异'];
}
/** 由当前生效版本生成变更草稿 */
export function createChangeDraft(c: Ctx, schemeId: string, reason: string, id?: string): string {
  const from = schemeOf(c, schemeId);
  if (!LIVE.includes(from.status)) fail('仅已立项、执行中、兑现中的方案可发起变更');
  if (!reason.trim()) fail('请填写变更原因');
  const rt = c.w.lc.runtimes.find((r) => r.schemeId === schemeId);
  if (rt?.terminate) fail('该方案已办理终止，不能再发起变更');
  noTerminating(c, schemeId, '发起方案变更');
  if (c.w.schemes.some((x) => x.change?.fromId === schemeId && ['draft', 'reviewing'].includes(x.status))) fail('该方案已有在办的变更。请打开变更草稿继续办理，或先“放弃变更”后再发起');
  const draft: Scheme = { ...structuredClone(from), id: id ?? nid(c, 'S-C'), version: from.version + 1, status: 'draft', updatedAt: c.now, updatedBy: who(c), change: { fromId: from.id, fromVersion: from.version, reason: reason.trim(), createdAt: c.now }, submitNote: undefined, submittedAt: undefined };
  c.w.schemes.unshift(draft);
  return draft.id;
}
/** 提交方案变更；该变更草稿此前被退回或撤回的变更单沿用原单号重新报送 */
export function submitChange(c: Ctx, draftId: string, effective: string, note: string): string {
  const draft = schemeOf(c, draftId);
  if (!draft.change || draft.status !== 'draft') fail('不是可提交的变更草稿');
  const from = schemeOf(c, draft.change.fromId); const rt = rtOf(c, from.id);
  if (!LIVE.includes(from.status) || rt.terminate) fail('方案已终止或已结清，不能再提交变更。请放弃该变更草稿');
  noTerminating(c, from.id, '提交方案变更');
  if (dayNum(effective) < dayNum(today(c))) fail('变更生效日期不得早于提交日期，变更内容只向后生效');
  if (draft.basic.periodEnd && dayNum(effective) > dayNum(draft.basic.periodEnd)) fail(`变更生效日期不得晚于方案期间止日 ${draft.basic.periodEnd}`);
  const m = c.w.lc.masters.find((x) => x.id === rt.masterId)!;
  const reuse = c.w.lc.docs.find((d) => d.type === 'change' && d.payload.draftId === draftId && isReturned(d));
  const doc = newDoc(c, 'change', { title: `${from.basic.name}（v${from.version} → v${draft.version}）`, orgId: m.orgId, channel: m.channel, masterId: m.id, schemeIds: [from.id], amount: draft.basic.budgetAmount ?? rt.occupied, note,
    payload: { draftId, effective, reason: draft.change.reason, amountBefore: rt.occupied, amountAfter: draft.basic.budgetUnlimited ? null : draft.basic.budgetAmount, changes: diffSummary(from, draft) } }, reuse);
  draft.status = 'reviewing'; draft.submittedAt = c.now;
  event(c, rt, `${reuse ? '重新提交' : '发起'}方案变更 v${draft.version}：${draft.change.reason}`, doc.id);
  startFlow(c, doc);
  return doc.id;
}
/** 放弃变更：删除变更草稿；该草稿对应的已退回、已撤回变更单同时作废 */
export function discardChange(c: Ctx, draftId: string) {
  const draft = schemeOf(c, draftId);
  if (!draft.change) fail('不是变更草稿');
  if (draft.status === 'reviewing') fail('变更单正在审批，请先撤回变更单');
  if (draft.status !== 'draft') fail('该变更已办结，不能放弃');
  if (!canOperate(c.user, draft.basic.orgId, draft.basic.channel)) fail('只能放弃本机构、本渠道方案的变更');
  const doc = c.w.lc.docs.find((d) => d.type === 'change' && d.payload.draftId === draftId && isReturned(d));
  if (doc) dropDoc(c, doc, '发起人放弃变更');
  const i = c.w.schemes.indexOf(draft); if (i >= 0) c.w.schemes.splice(i, 1);
  const rt = c.w.lc.runtimes.find((r) => r.schemeId === draft.change!.fromId);
  if (rt && !doc) event(c, rt, `放弃方案变更草稿 v${draft.version}`);
  log(c, '放弃方案变更', draft.basic.name);
}

/* ---------- 预算调整与下拨 ---------- */
export function createAdjust(c: Ctx, x: { adjustKind: '追加' | '调减' | '调剂'; schemeId?: string; poolId: string; toPoolId?: string; amount: number; reason: string }, reuse?: Doc): string {
  const lc = c.w.lc;
  if (!(x.amount > 0)) fail('请填写调整金额');
  if (!x.reason.trim()) fail('请填写调整原因');
  const pool = lc.pools.find((p) => p.id === x.poolId) ?? fail('预算池不存在');
  const b = balanceOf(lc, pool.id);
  let cross = false; let title = '';
  let schemeIds: string[] = []; let masterId: string | undefined;
  if (x.adjustKind === '调剂') {
    const to = lc.pools.find((p) => p.id === x.toPoolId) ?? fail('请选择转入预算池');
    if (to.id === pool.id) fail('转出与转入预算池不能相同');
    if (to.year !== pool.year) fail('预算额度不得跨年度调剂');
    if (to.subject !== pool.subject && !lc.settings.budget.allowCrossSubject) fail('当前管控规则不允许跨预算科目调剂');
    if (to.channel !== pool.channel && !lc.settings.budget.allowCrossChannel) fail('当前管控规则不允许跨渠道调剂');
    if (x.amount > b.available) fail(`转出预算池可用余额 ${yuan(b.available)} 元，不足以调剂 ${yuan(x.amount)} 元`);
    cross = to.subject !== pool.subject || to.channel !== pool.channel;
    title = `额度调剂：${pool.subject} → ${to.subject}`;
  } else {
    const rt = rtOf(c, x.schemeId!); const s = schemeOf(c, x.schemeId!);
    if (!LIVE.includes(s.status)) fail('仅已立项、执行中、兑现中的方案可调整预算占用');
    if (rt.terminate?.kind === '全部终止') fail('该方案已全部终止，不能再调整预算占用');
    noTerminating(c, s.id, '办理预算调整');
    oneBusy(c, s.id, 'adjust', reuse?.id);
    if (x.adjustKind === '追加' && x.amount > b.available) fail(`预算池可用余额 ${yuan(b.available)} 元，不足以追加 ${yuan(x.amount)} 元。请先办理额度调剂或申请上级下拨`);
    if (x.adjustKind === '追加') {
      const master = lc.masters.find(m => m.id === rt.masterId);
      const shortage = master && sharedBudgetShortage(master, lc.runtimes, [{ schemeId: s.id, amount: x.amount }]);
      if (shortage) fail(shortage);
    }
    if (x.adjustKind === '调减') {
      const room = adjustDownRoom(lc, rt, reuse?.id); const hold = holdSettle(lc, s.id);
      if (x.amount > room) fail(`可调减金额上限为 ${yuan(room)} 元（预算占用 ${yuan(rt.occupied)} − 已兑现 ${yuan(rt.settled)}${hold ? ` − 在办兑现 ${yuan(hold)}` : ''}）`);
    }
    title = `预算${x.adjustKind}：${s.basic.name}`; schemeIds = [s.id]; masterId = rt.masterId;
  }
  const doc = newDoc(c, 'adjust', { title, orgId: pool.orgId, channel: pool.channel, masterId, schemeIds, amount: x.amount, note: x.reason, payload: { adjustKind: x.adjustKind, poolId: pool.id, toPoolId: x.toPoolId, reason: x.reason } }, reuse);
  if (x.adjustKind !== '调减') entry(c, pool.id, '调整预占', { reserved: x.amount }, { docId: doc.id, schemeId: x.schemeId });
  if (x.adjustKind === '追加') rtOf(c, x.schemeId!).reserved += x.amount;
  startFlow(c, doc, cross);
  return doc.id;
}

export function createAllocate(c: Ctx, poolId: string, lines: { orgId: string; amount: number }[], reason: string, reuse?: Doc): string {
  const lc = c.w.lc;
  const pool = lc.pools.find((p) => p.id === poolId) ?? fail('预算池不存在');
  const ls = lines.filter((l) => l.amount > 0).map((l) => ({ orgId: l.orgId, amount: l.amount }));
  if (!ls.length) fail('请填写下拨金额');
  const total = ls.reduce((a, l) => a + l.amount, 0);
  const b = balanceOf(lc, poolId);
  if (total > b.available) fail(`可用余额 ${yuan(b.available)} 元，不足以下拨 ${yuan(total)} 元`);
  const doc = newDoc(c, 'allocate', { title: `额度下拨：${pool.subject}（${ls.length} 家机构）`, orgId: pool.orgId, channel: pool.channel, amount: total, note: reason, payload: { poolId, lines: ls, reason } }, reuse);
  entry(c, poolId, '下拨预占', { reserved: total }, { docId: doc.id });
  startFlow(c, doc);
  return doc.id;
}

/* ---------- 预提 ---------- */
const nextMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const accrualDocs = (lc: LCState, orgId: string, channel: string) => lc.docs.filter((d) => d.type === 'accrual' && d.orgId === orgId && d.channel === channel && d.status !== 'voided');
/** 预提办理进度：最近已通过月份、在办预提单、可生成的月份范围（已通过月份及以前关账；存在预提余额时须逐月办理） */
export function accrualState(lc: LCState, schemes: Scheme[], u: User, channel: string, date: string): { last?: string; busy?: Doc; next?: string; balance: number } {
  const docs = accrualDocs(lc, u.orgId, channel);
  const last = docs.filter((d) => d.status === 'approved' && d.payload.accrualKind !== 'temporary').map((d) => d.payload.month!).sort().pop();
  const balance = lc.runtimes.reduce((a, rt) => { const s = schemes.find((x) => x.id === rt.schemeId); return a + (s && s.basic.channel === channel && canOperate(u, s.basic.orgId, s.basic.channel) ? rt.accrued : 0); }, 0);
  const cur = date.slice(0, 7);
  const next = !last ? cur : nextMonth(last) > cur ? undefined : balance > 0 ? nextMonth(last) : cur;
  return { last, busy: docs.find((d) => isBusy(d)), next, balance };
}
/** 生成月度预提单（由财务审核岗办理）。channel 不传时取当前用户渠道 */
export function genAccrual(c: Ctx, month: string, channel?: Doc['channel'], opt: { kind?: 'monthly' | 'temporary'; cutoff?: string; trigger?: string } = {}): string {
  const lc = c.w.lc;
  if (c.user.role !== 'finance' || !hasPerm(lc, c.user, 'accrual.create')) fail('预提由有权限的财务审核岗生成并提交，请联系本机构财务审核岗办理');
  const orgId = c.user.orgId; const ch = channel ?? c.user.channel ?? '个险';
  const kind = opt.kind ?? 'monthly';
  const cutoff = kind === 'temporary' ? opt.cutoff ?? today(c) : monthEnd(month);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || !Number.isFinite(Date.parse(cutoff)) || new Date(cutoff).toISOString().slice(0, 10) !== cutoff || cutoff.slice(0, 7) !== month || (kind === 'temporary' && cutoff > today(c))) fail('请选择有效的统计截止日，临时预提不得选择未来日期');
  if (kind === 'temporary' && !opt.trigger?.trim()) fail('请选择关键节点并填写触发原因');
  const key = `${orgId}|${ch}|${kind}|${cutoff}|${opt.trigger ?? '月末'}|${c.w.schemes.filter(s => s.basic.channel === ch && canOperate(c.user, s.basic.orgId, ch)).map(s => `${s.id}:v${s.version}`).sort().join(',')}`;
  const prior = accrualDocs(lc, orgId, ch).find(d => d.payload.accrualKey === key);
  if (prior) return prior.id;
  const st = accrualState(lc, c.w.schemes, c.user, ch, today(c));
  const latest = accrualDocs(lc, orgId, ch).filter(d => d.status === 'approved').map(d => d.payload.accrualCutoff ?? monthEnd(d.payload.month!)).sort().pop();
  if (latest && cutoff < latest) fail(`已有截至 ${latest} 的有效预提，请勿用较早快照覆盖余额`);
  if (st.busy) {
    if (st.busy.payload.month === month && (st.busy.payload.accrualKind ?? 'monthly') === kind && kind === 'monthly') return st.busy.id;
    fail(`${st.busy.payload.month} 预提单 ${st.busy.no}（${stateText(st.busy)}）尚未办结。同一机构、渠道只允许一张在办预提单，请先办结或作废后再生成其他月份`);
  }
  if (month > today(c).slice(0, 7)) fail('不能生成未来月份的预提单');
  if (st.last && month <= st.last) fail(`${st.last} 及以前月份已完成预提并关账，不能补做或重做。当前可生成 ${nextMonth(st.last)} 及以后月份的预提单`);
  if (kind === 'monthly' && st.last && month > nextMonth(st.last) && st.balance > 0) fail(`当前仍有预提余额 ${yuan(st.balance)} 元，预提须逐月办理（全冲全提）。请先生成 ${nextMonth(st.last)} 预提单`);
  const end = cutoff;
  const lines = lc.runtimes.flatMap((rt) => {
    const s = c.w.schemes.find((x) => x.id === rt.schemeId);
    if (!s || !rt.poolId || !canOperate(c.user, s.basic.orgId, s.basic.channel) || s.basic.channel !== ch) return [];
    const base = { schemeId: s.id, poolId: rt.poolId, prev: rt.accrued, settledAt: rt.settled, cap: accrualCap(rt) };
    if (rt.kind === 'ledger') {
      // 台账登记型：方案期间已结束、尚未结算的，按未兑现占用预估纳入预提
      if (!LIVE.includes(s.status) || !s.basic.periodEnd || dayNum(s.basic.periodEnd) > dayNum(end) || rt.settledPeriods.length) return rt.accrued ? [{ ...base, basis: '实际数' as const, calc: 0, final: 0 }] : [];
      return [{ ...base, basis: '预估数' as const, calc: accrualCap(rt), final: accrualCap(rt) }];
    }
    if (!['running', 'settling'].includes(s.status) && !(rt.accrued > 0)) return [];
    const calc = ['running', 'settling'].includes(s.status) ? Math.max(0, Math.min(costAt(s, rt, end) - rt.clawed - cutSum(lc, s.id), rt.occupied) - rt.settled) : 0;
    if (!calc && !rt.accrued) return [];
    return [{ ...base, basis: dayNum(s.basic.periodEnd!) <= dayNum(end) ? '实际数' as const : '预估数' as const, calc, final: calc }];
  });
  if (!lines.length) fail(`${month} 没有需要预提的在期方案`);
  const doc = newDoc(c, 'accrual', { title: `${month.slice(0, 4)}年${Number(month.slice(5))}月预提（${orgName(orgId)}｜${ch}）`, orgId, channel: ch, schemeIds: lines.map((l) => l.schemeId), amount: lines.reduce((a, l) => a + l.final, 0), payload: { month, accrual: lines, accrualKind: kind, accrualCutoff: cutoff, accrualTrigger: opt.trigger, accrualKey: key } });
  if (kind === 'temporary') doc.title = `${cutoff} 临时预提（${orgName(orgId)}｜${ch}）`;
  captureAccrualDetails(lc, c.w.schemes, doc);
  log(c, '生成预提单', doc.title);
  return doc.id;
}
export function setAccrualLine(c: Ctx, docId: string, schemeId: string, final: number, reason: string) {
  const doc = docOf(c, docId);
  if (doc.type !== 'accrual' || doc.createdBy !== c.user.id || c.user.role !== 'finance' || !canOperate(c.user, doc.orgId, doc.channel)) fail('仅本机构预提单发起人可调整明细');
  if (doc.status !== 'draft') fail('单据已提交，不能修改');
  const l = doc.payload.accrual!.find((x) => x.schemeId === schemeId) ?? fail('预提明细不存在');
  const rt = rtOf(c, schemeId); const cap = accrualCap(rt);
  if (!(final >= 0)) fail('预提金额不能为负数');
  if (final > cap) fail(`预提金额不得超过上限 ${yuan(cap)} 元（预算占用 ${yuan(rt.occupied)} − 已兑现 ${yuan(rt.settled)}）。如预计应兑超出预算占用，请先办理预算追加`);
  l.final = final; l.reason = reason; l.cap = cap;
  reconcileAccrualDetails(doc);
  doc.amount = doc.payload.accrual!.reduce((a, x) => a + x.final, 0);
  doc.log.push({ time: c.now, user: who(c), action: '调整预提金额', comment: `${schemeOf(c, schemeId).basic.name}：${yuan(l.calc)} → ${yuan(final)} 元；${reason}` });
}

/* ---------- 兑现 ---------- */
export interface DuePeriod { label: string; end: string; final: boolean; /** 暂不能生成兑现单的原因（须先办理前一期，或终止单审批中） */ blocked?: string }
/**
 * 待发起兑现的期次：统计期已结束、尚未兑现且无在办兑现单。
 * 期次按顺序办理：前一期兑现单审批通过（或已核销）后，后一期方可生成；此前的期次在返回结果中带 blocked 说明。
 */
export function duePeriods(lc: LCState, s: Scheme, date: string): DuePeriod[] {
  const rt = lc.runtimes.find((r) => r.schemeId === s.id);
  if (!rt || !['running', 'settling'].includes(s.status)) return [];
  const all = periodsOf(s, rt);
  const docs = ofScheme(lc, s.id, 'settle');
  const stateOf = (label: string) => { if (rt.settledPeriods.includes(label)) return 'done'; const d = docs.find((x) => x.payload.period === label && isBusy(x)); return !d ? 'none' : d.status === 'approved' ? 'approved' : 'busy'; };
  const term = termInFlight(lc, s.id);
  return all.flatMap((p, i) => {
    if (dayNum(p.end) > dayNum(date) || stateOf(p.label) !== 'none') return [];
    const prev = all.slice(0, i).find((q) => ['none', 'busy'].includes(stateOf(q.label)));
    const blocked = term ? `终止单 ${term.no} 审批中，暂不能发起兑现` : prev ? `须先办理「${prev.label}」兑现${stateOf(prev.label) === 'busy' ? '（兑现单审批通过后方可生成本期）' : ''}` : undefined;
    return [{ ...p, blocked }];
  });
}

/** 下期抵扣：分配该方案已通过、尚未抵扣完的追回金额（不超过本期应兑） */
function allocOffsets(c: Ctx, schemeId: string, net: number, except?: string): NonNullable<DocPayload['offsets']> {
  const lc = c.w.lc;
  const used = (id: string) => lc.docs.filter((d) => d.type === 'settle' && d.status !== 'voided' && d.id !== except).reduce((a, d) => a + (d.payload.offsets ?? []).filter((o) => o.docId === id).reduce((x, o) => x + o.amount, 0), 0);
  let left = Math.max(0, net); const out: NonNullable<DocPayload['offsets']> = [];
  ofScheme(lc, schemeId, 'clawback').filter((d) => d.status === 'approved' && d.payload.method === '下期抵扣').sort((a, b) => (a.finishedAt ?? '').localeCompare(b.finishedAt ?? '')).forEach((d) => {
    const take = Math.min(d.amount - used(d.id), left);
    if (take > 0) { out.push({ docId: d.id, no: d.no, amount: take }); left -= take; }
  });
  return out;
}
/** 追回单的下期抵扣进度 */
export function offsetState(lc: LCState, claw: Doc): { used: number; left: number; docs: Doc[] } {
  const docs = lc.docs.filter((d) => d.type === 'settle' && d.status !== 'voided' && (d.payload.offsets ?? []).some((o) => o.docId === claw.id));
  const used = docs.reduce((a, d) => a + d.payload.offsets!.filter((o) => o.docId === claw.id).reduce((x, o) => x + o.amount, 0), 0);
  return { used, left: claw.amount - used, docs };
}

/** 计算一期兑现：系统应兑扣除已兑现与全部在办金额；预算超出时按子方案“预算超出时处理”配置折算 */
function calcSettle(c: Ctx, s: Scheme, rt: Runtime, p: { label: string; end: string; final: boolean }, except?: string): Pick<Doc, 'amount'> & { payload: DocPayload } {
  const lc = c.w.lc;
  const hold = holdSettle(lc, s.id, except);
  const raw = rt.kind === 'ledger' ? 0 : Math.max(0, dueAmount(lc, s, rt, p.end, except) - hold);
  const room = Math.max(0, rt.occupied - rt.settled - hold);
  const mode = s.settlement.schemeCap.overflow;
  const scale = raw > room && (mode === 'prorate' || mode === 'truncate') ? { mode, raw, room, factor: room / raw, cut: raw - room } : undefined;
  const total = scale ? room : raw;
  // 清单按子方案奖励标准的档位结构生成；预算超出时逐人折算，机构汇总由逐人金额加总
  const g = rt.kind === 'ledger' ? { people: 0, orgRows: [], rows: [] } : genSettleRows(s, rt, p.label, raw, scale);
  const periodVersion = versionAt(rt, p.end);
  const ver = periodVersion?.version ?? s.version;
  const periodScheme = ver === s.version ? s : c.w.schemes.find(item => item.id === periodVersion?.snapshotId && item.version === ver);
  const payChannels = [...effectivePayChannels(periodScheme ?? s)];
  const m = metricsOf(c, s, rt, p.end);
  const rtxt = roiText({ ...m, cost: rt.settled + total, roi: m.output && rt.settled + total ? m.output / (rt.settled + total) : 0, unitCost: m.output ? (rt.settled + total) / m.output : null });
  return { amount: total, payload: { period: p.label, periodEnd: p.end, final: p.final, version: ver, payChannels, source: 'auto', people: g.people, orgRows: g.orgRows, rows: g.rows, pay: 'none', scale, offsets: allocOffsets(c, s.id, total, except),
    evalSummary: [{ label: `${m.targetLabel}达成率`, value: pct(m.targetRate) }, { label: '预算执行率', value: pct(rt.estimate ? (rt.settled + total) / rt.estimate : 0) }, { label: rtxt.label, value: total ? rtxt.value : '—' }] } };
}

export function genSettle(c: Ctx, schemeId: string, period: string): string {
  const lc = c.w.lc;
  const s = schemeOf(c, schemeId); const rt = rtOf(c, schemeId);
  noTerminating(c, schemeId, '发起兑现');
  const dup = ofScheme(lc, schemeId, 'settle').find((d) => d.payload.period === period && isBusy(d));
  if (dup) fail(`「${period}」已有在办兑现单 ${dup.no}（${stateText(dup)}）。${isReturned(dup) ? '请在原单上“修改后重新提交”，或先作废原单后重新生成' : '同一期次只允许一张在办兑现单'}`);
  const p = duePeriods(lc, s, today(c)).find((x) => x.label === period) ?? fail('该期次不在待兑现范围内（统计期尚未结束、已兑现，或方案当前状态不可兑现）');
  if (p.blocked) fail(`兑现按期次顺序办理：${p.blocked}`);
  const x = calcSettle(c, s, rt, p);
  const doc = newDoc(c, 'settle', { title: `${s.basic.name}｜${period}`, orgId: s.basic.orgId, channel: s.basic.channel, masterId: rt.masterId, schemeIds: [schemeId], amount: x.amount, payload: x.payload });
  event(c, rt, `生成兑现单 ${doc.no}（${period}，按 v${x.payload.version} 计算），系统计算应兑 ${yuan(x.amount)} 元${x.payload.scale ? `（原应兑 ${yuan(x.payload.scale.raw)} 元，超出预算占用，按配置${x.payload.scale.mode === 'prorate' ? '同比例折算' : '额满即止'}）` : ''}`, doc.id);
  log(c, '生成兑现单', doc.title);
  return doc.id;
}
const editable = (c: Ctx, docId: string) => { const d = docOf(c, docId); if (d.status !== 'draft') fail('单据已提交，不能修改'); return d; };
/** 按当前版本重新生成：方案变更生效或预算、在办金额变化后，在原兑现单上按统计期适用版本重算明细（原特殊调整与导入清单清除） */
export function regenSettle(c: Ctx, docId: string) {
  const doc = editable(c, docId);
  if (doc.type !== 'settle') fail('仅兑现单可重新生成');
  const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
  noTerminating(c, s.id, '重新生成兑现单');
  const p = periodsOf(s, rt).find((x) => x.label === doc.payload.period) ?? fail('该期次已不在方案的兑现期次内，请作废本单');
  const old = doc.payload.version; const n = (doc.payload.rows ?? []).filter((r) => r.adjust).length;
  const x = calcSettle(c, s, rt, p, doc.id);
  doc.payload = x.payload; doc.amount = x.amount;
  doc.attachments = doc.attachments.filter((a) => a.kind !== '兑现清单');
  doc.log.push({ time: c.now, user: who(c), action: '按当前版本重新生成', comment: `v${old} → v${x.payload.version}，系统计算应兑 ${yuan(x.amount)} 元${n ? `；原 ${n} 笔特殊调整已清除` : ''}` });
}
export function adjustSettleRow(c: Ctx, docId: string, rowId: string, delta: number, reason: string) {
  const doc = editable(c, docId);
  if (doc.type !== 'settle' || !Number.isFinite(delta)) fail('请核对兑现单及调整金额');
  if (!reason.trim()) fail('请填写调整原因');
  const r = doc.payload.rows!.find((x) => x.id === rowId) ?? fail('兑现明细不存在');
  if (r.amount + delta < 0) fail(`调减金额不得超过该人员的计算金额 ${yuan(r.amount)} 元，调整后个人应兑不得为负`);
  r.adjust = delta; r.reason = reason;
  doc.amount = settleNet(doc);
  doc.payload.offsets = allocOffsets(c, doc.schemeIds[0], doc.amount, doc.id);
  // 对象为机构的方案，调整对象按机构、营业部列示
  const target = schemeOf(c, doc.schemeIds[0]).participants.objectType === 'org' ? `${r.org} ${r.team}` : `${r.name}（${r.agentCode}）`;
  doc.log.push({ time: c.now, user: who(c), action: '特殊调整', comment: `${target}${delta >= 0 ? '+' : ''}${yuan(delta)} 元；${reason}` });
}
export function importSettle(c: Ctx, docId: string, fileName: string, total: number | null, people: number | null) {
  const doc = editable(c, docId);
  const p = doc.payload;
  if (total != null && total < 0) fail('清单合计金额不能为负数');
  const n = (p.rows ?? []).filter((r) => r.adjust).length;
  p.source = 'import'; p.importNote = fileName;
  if (total != null) { p.orgRows = [{ org: orgName(doc.orgId), people: people ?? p.people ?? 0, amount: total }]; p.rows = []; p.people = people ?? p.people; p.scale = undefined; }
  doc.amount = settleNet(doc);
  doc.attachments.push({ name: fileName, kind: '兑现清单', by: who(c), at: c.now });
  doc.log.push({ time: c.now, user: who(c), action: '导入兑现清单', comment: `${fileName}${n && total != null ? `；原系统计算明细及 ${n} 笔特殊调整已由清单覆盖` : ''}` });
}
/** 将核定的逐单清单汇总到人、奖励项和机构，沿用普通草稿的登记及审批流程。 */
export function importSettleDetails(c: Ctx, docId: string, filename: string, csv: string) {
  const doc = editable(c, docId);
  if (doc.type !== 'settle' || doc.createdBy !== c.user.id) fail('仅发起人可导入兑现草稿');
  const scheme = schemeOf(c, doc.schemeIds[0]);
  let rows;
  try { rows = parsePaymentFile(csv, scheme.rewards.map(r => r.name)); }
  catch (e) { return fail(e instanceof Error ? e.message : '无法读取清单'); }
  const { people, orgRows } = summarizePayments(rows);
  const total = orgRows.reduce((sum, r) => sum + Math.round(r.amount * 100), 0) / 100;
  importSettle(c, docId, filename, total, people);
  Object.assign(doc.payload, { rows, orgRows, people, evalSummary: undefined });
  doc.payload.offsets = allocOffsets(c, doc.schemeIds[0], total, docId);
  doc.log[doc.log.length - 1].comment += `；${people} 人、${rows.reduce((n, r) => n + r.policies!.length, 0)} 条保单明细，合计 ${yuan(total)} 元`;
}
/** 兑现单提交与通过时的统一校验（通过时复核复用） */
function checkSettle(c: Ctx, doc: Doc) {
  const lc = c.w.lc; const p = doc.payload;
  const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
  if (!['running', 'settling'].includes(s.status)) fail(`方案当前状态为“${s.status === 'terminated' ? '已终止' : s.status === 'approved' ? '已立项待执行' : '已结清'}”，不能兑现。请作废本兑现单`);
  noTerminating(c, s.id, '提交或通过兑现单');
  if (rt.settledPeriods.includes(p.period!)) fail(`「${p.period}」已完成兑现，请作废本兑现单`);
  const need = versionAt(rt, p.periodEnd ?? today(c))?.version ?? s.version;
  if (p.version !== need) fail(`兑现单按 v${p.version} 计算，该统计期适用的方案版本为 v${need}。请在兑现单上点击“按当前版本重新生成”后再提交`);
  if (rt.kind === 'ledger' && p.source !== 'import') fail('台账登记型方案按实际发生金额结算，请先导入兑现清单（结算清单）后再提交');
  const neg = (p.rows ?? []).find((r) => r.amount + r.adjust < 0);
  if (neg) fail(`${neg.name}（${neg.agentCode}）调整后应兑为负数，请修改特殊调整`);
  const net = settleNet(doc);
  if (net < 0) fail('应兑金额不能为负数');
  const hold = holdSettle(lc, s.id, doc.id);
  if (rt.settled + hold + net > rt.occupied) {
    const mode = s.settlement.schemeCap.overflow;
    fail(`本次应兑 ${yuan(net)} 元，已兑现 ${yuan(rt.settled)} 元${hold ? `、其他在办兑现 ${yuan(hold)} 元` : ''}，累计将达 ${yuan(rt.settled + hold + net)} 元，超出预算占用 ${yuan(rt.occupied)} 元。${mode === 'prorate' || mode === 'truncate' ? '请核减特殊调整或“按当前版本重新生成”，或先办理预算追加' : '该方案预算超出时不自动折算，请先办理预算追加'}，不得无预算兑现`);
  }
  if (net === 0 && p.final && !p.zeroConfirmed) fail('本期应兑金额为 0 元且为末期：提交并审批通过后，方案将按零兑现结清并释放全部未兑现占用。请确认后提交');
  p.offsets = allocOffsets(c, s.id, net, doc.id);
  doc.amount = net;
}
/** 兑现核销：记入已兑现、冲销预提；全部期次核销后结清 */
function finalizeSettle(c: Ctx, doc: Doc) {
  const rt = rtOf(c, doc.schemeIds[0]); const s = schemeOf(c, rt.schemeId);
  const net = settleNet(doc);
  const rev = Math.min(rt.accrued, Math.max(0, net));
  entry(c, rt.poolId!, '兑现核销', { settled: net, accrued: -rev }, { docId: doc.id, schemeId: s.id, note: doc.payload.period });
  rt.settled += net; rt.accrued -= rev; rt.settledPeriods.push(doc.payload.period!);
  if (rt.kind === 'ledger' && rt.ledger) { rt.ledger.actualAmount = net; rt.ledger.actualQuota = doc.payload.people ?? null; }
  doc.payload.pay = doc.payload.pay === 'none' ? 'none' : 'pushed';
  // 已终止状态不被兑现核销覆盖
  if (s.status === 'running') s.status = 'settling';
  event(c, rt, `${doc.payload.period} 兑现 ${yuan(net)} 元，累计兑现 ${yuan(rt.settled)} 元`, doc.id);
  iface(c, { system: '智慧投产分析平台', direction: '推送', biz: '实际兑现数据', ref: doc.no, docId: doc.id, summary: `${s.basic.name}｜${doc.payload.period}`, amount: net, status: '成功' });
  closeIfDone(c, rt, doc);
}
/** 结清：全部期次核销且无在办兑现单后，释放结余、冲回预提余额、进入待评价 */
function closeIfDone(c: Ctx, rt: Runtime, doc: Doc) {
  const s = schemeOf(c, rt.schemeId);
  if (s.status !== 'settling') return;
  if (!periodsOf(s, rt).every((p) => rt.settledPeriods.includes(p.label)) || ofScheme(c.w.lc, s.id, 'settle').some((d) => inFlight(d))) return;
  const rem = rt.occupied - rt.settled;
  if (rem > 0) { entry(c, rt.poolId!, '结余释放', { occupied: -rem, released: rem }, { docId: doc.id, schemeId: s.id, note: rt.settled === 0 ? '零兑现' : '兑现完毕' }); rt.occupied -= rem; rt.released += rem; }
  capAccrual(c, rt, doc.id, '方案结清，冲回预提余额', 0);
  rt.targetBudget = null;
  // 部分终止的方案在终止结算核销后归为已终止
  s.status = rt.terminate ? 'terminated' : 'settled';
  // 结清时仍在审批中的预算调整单、变更单由系统退回（释放预占）并作废
  c.w.lc.docs.filter((d) => d.schemeIds[0] === s.id && ['adjust', 'change'].includes(d.type) && d.status === 'approving').forEach((d) => {
    const cur = d.steps.find((x) => x.status === 'current'); const why = '方案已结清，系统自动退回';
    if (cur) { cur.status = 'rejected'; cur.time = c.now; cur.comment = why; }
    d.status = 'rejected'; d.finishedAt = c.now; d.log.push({ time: c.now, user: '系统', action: '系统退回', comment: why });
    undo(c, d); notify(c, d.createdBy, `${DOC_NAME[d.type]}已由系统退回：${d.title}`, `/docs/${d.id}`);
  });
  // 结清后自动作废尚未提交的其余兑现单、预算调整单与变更单
  c.w.lc.docs.filter((d) => d.schemeIds[0] === s.id && d.id !== doc.id && ['settle', 'adjust', 'change'].includes(d.type) && ['draft', 'rejected', 'withdrawn'].includes(d.status)).forEach((d) => dropDoc(c, d, '方案已结清，自动作废'));
  event(c, rt, `${rt.terminate ? '终止结算完毕' : '全部兑现完毕'}，累计兑现 ${yuan(rt.settled)} 元，释放结余 ${yuan(Math.max(0, rem))} 元，进入待评价`, doc.id);
  notify(c, doc.createdBy, `方案已结清，请开展方案评价：${s.basic.name}`, `/archive/${s.id}?tab=eval`);
}

/** 发放批次：按渠道分批，把已审定、待推送的兑现单与扣佣追回按工号合并，向佣金系统推送汇总金额；同批内按期次止日升序核销 */
export function pushCommission(c: Ctx, month: string, channel?: Doc['channel']): string {
  const lc = c.w.lc;
  const cand = lc.docs.filter((d) => (d.type === 'settle' || d.type === 'clawback') && d.status === 'approved' && d.payload.pay === 'pending' && canOperate(c.user, d.orgId, d.channel) && (!channel || d.channel === channel));
  const held = cand.filter((d) => d.type === 'settle' && termInFlight(lc, d.schemeIds[0]));
  const docs = cand.filter((d) => !held.includes(d));
  if (!docs.length) fail(held.length ? `待推送的 ${held.length} 张兑现单所属方案有终止单正在审批，须待终止单办结后再推送` : '没有待推送的兑现单');
  const ids: string[] = [];
  [...new Set(docs.map((d) => d.channel))].forEach((ch) => {
    const key = (d: Doc) => `${d.type === 'settle' ? d.payload.periodEnd ?? '' : '9999'}|${d.createdAt}|${d.no}`;
    const list = docs.filter((d) => d.channel === ch).sort((a, b) => key(a).localeCompare(key(b)));
    const amount = list.reduce((a, d) => a + (d.type === 'settle' ? settlePay(d) : -d.amount), 0);
    // 人数按工号去重：各单据明细中的同一工号只计一人
    const codes = list.flatMap((d) => (d.type === 'settle' ? (d.payload.rows ?? []).map((r) => r.agentCode) : d.payload.clawRows!.map((r) => r.agentCode)));
    const raw = list.reduce((a, d) => a + (d.type === 'settle' ? d.payload.people ?? 0 : d.payload.clawRows!.length), 0);
    const people = Math.max(0, raw - (codes.length - new Set(codes).size));
    const id = nid(c, 'B');
    const no = `FF${month.replace('-', '')}${String(lc.batches.length + 1).padStart(3, '0')}`;
    const ifaceId = iface(c, { system: '佣金系统', direction: '推送', biz: amount < 0 ? '奖励扣回' : '奖励加款', ref: no, summary: `${orgName(c.user.orgId)}｜${ch} ${month} 发放批次：${list.length} 张单据按工号合并，共 ${people.toLocaleString()} 人`, amount, status: '待回执' });
    lc.batches.unshift({ id, no, month, orgId: c.user.orgId, channel: ch, docIds: list.map((d) => d.id), people, amount, time: c.now, by: who(c), status: '已推送', ifaceId });
    list.forEach((d) => {
      d.payload.batchId = id;
      if (d.type === 'settle') finalizeSettle(c, d); else d.payload.pay = 'pushed';
      d.log.push({ time: c.now, user: who(c), action: '推送佣金系统', comment: `发放批次 ${no}` });
    });
    iface(c, { system: '预算管理系统', direction: '推送', biz: '预算执行回写', ref: no, summary: `${orgName(c.user.orgId)}｜${ch} ${month} 兑现核销`, amount: list.reduce((a, d) => a + (d.type === 'settle' ? settleNet(d) : -d.amount), 0), status: '成功' });
    log(c, '推送发放批次', no);
    ids.push(id);
  });
  return ids[0];
}
export function confirmReceipt(c: Ctx, batchId: string) {
  const b = c.w.lc.batches.find((x) => x.id === batchId) ?? fail('批次不存在');
  b.status = '已回执';
  const f = c.w.lc.ifaces.find((x) => x.id === b.ifaceId);
  if (f) { f.status = '成功'; f.receipt = `佣金系统已接收，总额校验一致（${c.now}）`; }
  log(c, '同步佣金系统回执', b.no);
}

/* ---------- 追回、终止、评价 ---------- */
/** 原兑现单上某人员尚可追回的金额：该人员应兑 − 已通过及在办追回单中对该人员的追回 */
export function clawableOf(lc: LCState, settleDoc: Doc, rowId: string, except?: string): number {
  const r = (settleDoc.payload.rows ?? []).find((x) => x.id === rowId);
  if (!r) return 0;
  const used = lc.docs.filter((d) => d.type === 'clawback' && d.id !== except && d.payload.settleDocId === settleDoc.id && (d.status === 'approving' || d.status === 'approved')).reduce((a, d) => a + (d.payload.clawRows ?? []).filter((x) => x.rowId === rowId).reduce((x, y) => x + y.amount, 0), 0);
  return Math.max(0, r.amount + r.adjust - used);
}
export function createClawback(c: Ctx, x: { schemeId: string; settleDocId?: string; method: '扣佣' | '追款' | '下期抵扣'; rows: NonNullable<DocPayload['clawRows']>; reason: string }, reuse?: Doc): string {
  const lc = c.w.lc;
  const s = schemeOf(c, x.schemeId); const rt = rtOf(c, x.schemeId);
  const rows = x.rows.filter((r) => r.amount > 0 && r.name.trim()).map((r) => ({ ...r }));
  if (!rows.length) fail('请至少填写一笔追回明细');
  if (!x.reason.trim()) fail('请填写情况说明');
  const total = rows.reduce((a, r) => a + r.amount, 0);
  // 从原兑现单带出人员与金额上限
  if (x.settleDocId) {
    const sd = lc.docs.find((d) => d.id === x.settleDocId && d.type === 'settle' && d.schemeIds[0] === s.id) ?? fail('原兑现单不存在或不属于该方案');
    if (sd.status !== 'approved' || sd.payload.pay === 'pending') fail(`原兑现单 ${sd.no} 尚未完成发放，不能追回`);
    rows.forEach((r) => {
      const src = (sd.payload.rows ?? []).find((q) => q.id === r.rowId || q.agentCode === r.agentCode) ?? fail(`${r.name}（${r.agentCode}）不在兑现单 ${sd.no} 的兑现明细中`);
      r.rowId = src.id; r.agentCode = src.agentCode; r.name = src.name;
    });
    [...new Set(rows.map((r) => r.rowId!))].forEach((rid) => {
      const sum = rows.filter((r) => r.rowId === rid).reduce((a, r) => a + r.amount, 0); const cap = clawableOf(lc, sd, rid, reuse?.id); const src = sd.payload.rows!.find((q) => q.id === rid)!;
      if (sum > cap) fail(`${src.name}（${src.agentCode}）在兑现单 ${sd.no} 中可追回上限为 ${yuan(cap)} 元，本次追回 ${yuan(sum)} 元`);
    });
  }
  const room = clawRoom(lc, rt, reuse?.id); const hold = rt.settled - room;
  if (total > room) fail(`追回金额 ${yuan(total)} 元超过可追回上限 ${yuan(room)} 元（该方案已兑现净额 ${yuan(rt.settled)} 元${hold > 0 ? ` − 在办追回 ${yuan(hold)} 元` : ''}）`);
  if (x.method === '下期抵扣' && !(['running', 'settling'].includes(s.status) && periodsOf(s, rt).some((p) => !rt.settledPeriods.includes(p.label)))) fail('该方案已无后续兑现期次，不能选择“下期抵扣”，请选择扣佣或追款');
  const doc = newDoc(c, 'clawback', { title: `${s.basic.name}｜追回冲销`, orgId: s.basic.orgId, channel: s.basic.channel, masterId: rt.masterId, schemeIds: [s.id], amount: total, note: x.reason, payload: { settleDocId: x.settleDocId, method: x.method, clawRows: rows, reason: x.reason } }, reuse);
  startFlow(c, doc);
  return doc.id;
}
/** 终止互斥：审批中、待推送的兑现单，审批中的变更单、预算调整单阻塞终止；待提交、已退回的不阻塞（终止通过时自动作废） */
function terminateBlockers(c: Ctx, schemeId: string) {
  const lc = c.w.lc;
  const st = ofScheme(lc, schemeId, 'settle').find((d) => inFlight(d));
  if (st) fail(`该方案有${st.status === 'approving' ? '审批中' : '已审定待推送'}的兑现单 ${st.no}（${yuan(settleNet(st))} 元）。请先${st.status === 'approving' ? '完成审批或撤回该兑现单' : '由财务审核岗完成发放批次推送'}，再办理终止`);
  const ch = ofScheme(lc, schemeId, 'change').find((d) => d.status === 'approving');
  if (ch) fail(`该方案有审批中的方案变更单 ${ch.no}。请先完成审批或撤回变更单，再办理终止`);
  const ad = ofScheme(lc, schemeId, 'adjust').find((d) => d.status === 'approving');
  if (ad) fail(`该方案有审批中的预算调整单 ${ad.no}。请先完成审批或撤回预算调整单，再办理终止`);
}
export function createTerminate(c: Ctx, x: { schemeId: string; kind: '全部终止' | '部分终止'; date: string; keep: number; reason: string; attachments?: Attachment[] }, reuse?: Doc): string {
  const lc = c.w.lc;
  const s = schemeOf(c, x.schemeId); const rt = rtOf(c, x.schemeId);
  if (!LIVE.includes(s.status)) fail('仅已立项、执行中、兑现中的方案可以终止');
  if (rt.terminate) fail('该方案已办理终止');
  if (!x.reason.trim()) fail('请填写终止原因');
  oneBusy(c, s.id, 'terminate', reuse?.id);
  terminateBlockers(c, s.id);
  if (!x.date || dayNum(x.date) < dayNum(today(c))) fail(`终止日期不得早于发起日期 ${today(c)}`);
  if (s.basic.periodStart && dayNum(x.date) < dayNum(s.basic.periodStart)) fail(`终止日期须在方案期间内（${s.basic.periodStart} 至 ${s.basic.periodEnd}）。方案尚未开始执行的，终止日期填写方案期间起日`);
  if (s.basic.periodEnd && dayNum(x.date) > dayNum(s.basic.periodEnd)) fail(`终止日期须在方案期间内（${s.basic.periodStart} 至 ${s.basic.periodEnd}）`);
  const left = rt.occupied - rt.settled;
  let keep = 0;
  if (x.kind === '部分终止') {
    keep = x.keep;
    const due = dueAmount(lc, s, rt, x.date);
    if (keep > left) fail(`保留金额不得超过未兑现占用 ${yuan(left)} 元`);
    if (due > left && !['prorate', 'truncate'].includes(s.settlement.schemeCap.overflow ?? '')) fail(`截至终止日应兑未兑约 ${yuan(due)} 元，已超出未兑现占用 ${yuan(left)} 元。请先办理预算追加，再办理部分终止`);
    const floor = Math.min(due, left);
    if (keep < floor) fail(`保留金额不得低于截至终止日应兑未兑金额 ${yuan(floor)} 元（截至 ${x.date} 累计应兑 − 已兑现），否则终止结算无法兑现`);
  }
  const doc = newDoc(c, 'terminate', { title: `${s.basic.name}｜${x.kind}`, orgId: s.basic.orgId, channel: s.basic.channel, masterId: rt.masterId, schemeIds: [s.id], amount: Math.max(0, left - keep), note: x.reason, attachments: x.attachments,
    payload: { terminateKind: x.kind, date: x.date, keep, reason: x.reason } }, reuse);
  event(c, rt, `${reuse ? '重新提交' : '发起'}${x.kind}`, doc.id);
  startFlow(c, doc);
  return doc.id;
}
/** 评价指标：主方案同名目标作为产出目标，同类基准取同方案子类已评价方案 */
function metricsOf(c: Ctx, s: Scheme, rt: Runtime, date = today(c)): EvalMetrics {
  const lc = c.w.lc;
  const m: Master | undefined = lc.masters.find((x) => x.id === rt.masterId);
  // 同类基准：同方案子类且同奖励结构的已评价方案；获奖人数取已通过兑现单的清单
  const peers = lc.docs.filter((d) => { const x = c.w.schemes.find((v) => v.id === d.schemeIds[0]); return d.type === 'evaluate' && d.status === 'approved' && d.schemeIds[0] !== s.id && !!d.payload.metrics && !!x && x.basic.subCategory === s.basic.subCategory && rewardShape(x) === rewardShape(s); }).map((d) => d.payload.metrics!);
  return evalMetrics(s, rt, date, { masterTargets: m?.targets, peers, winners: settledWinners(lc, s) ?? undefined });
}
export function genEvaluate(c: Ctx, schemeId: string): string {
  const s = schemeOf(c, schemeId); const rt = rtOf(c, schemeId);
  const exist = ofScheme(c.w.lc, schemeId, 'evaluate').find((d) => isBusy(d) || d.status === 'approved');
  if (exist) return exist.id;
  if (!['settled', 'terminated'].includes(s.status)) fail('方案结清或终止后方可评价');
  // 追回冲销在审批中时实际投入（已兑现净额）尚未确定，待追回单办结后再评价
  const claw = ofScheme(c.w.lc, schemeId, 'clawback').find((d) => d.status === 'approving');
  if (claw) fail(`追回冲销单 ${claw.no}（${yuan(claw.amount)} 元）正在审批，实际投入尚未确定。请待追回单办结后再发起方案评价`);
  const m = metricsOf(c, s, rt);
  const rating = suggestRating(m).rating;
  const doc = newDoc(c, 'evaluate', { title: `${s.basic.name}｜方案评价`, orgId: s.basic.orgId, channel: s.basic.channel, masterId: rt.masterId, schemeIds: [s.id], amount: m.cost, payload: { metrics: m, rating, sysRating: rating, conclusion: '', suggestion: '' } });
  return doc.id;
}
export function setEvaluate(c: Ctx, docId: string, patch: Pick<DocPayload, 'conclusion' | 'rating' | 'suggestion'>) {
  const doc = editable(c, docId);
  Object.assign(doc.payload, patch);
}
export function extractTemplate(c: Ctx, schemeId: string, name: string, scene: string, highlights: string) {
  const s = schemeOf(c, schemeId);
  if (!name.trim()) fail('请填写模板名称');
  if (s.status !== 'evaluated') fail('方案评价完成后方可萃取为模板');
  c.w.lc.templates.unshift({ id: nid(c, 'T'), name: name.trim(), fromSchemeId: schemeId, subCategory: s.basic.subCategory, scene, highlights, by: who(c), at: c.now, uses: 0, status: '待审核', version: 1, orgId: s.basic.orgId, channel: s.basic.channel });
  log(c, '萃取方案模板', name);
}
export function setLedger(c: Ctx, schemeId: string, patch: Partial<NonNullable<Runtime['ledger']>>) {
  const rt = rtOf(c, schemeId);
  rt.ledger = { item: '', quota: null, unitPrice: null, ...rt.ledger, ...patch };
}

/** 按业务日期推进状态：已立项的方案到达方案期间起日后转为执行中 */
export function tick(c: Ctx) {
  c.w.schemes.forEach((s) => { if (s.status === 'approved' && s.basic.periodStart && dayNum(s.basic.periodStart) <= dayNum(today(c))) s.status = 'running'; });
}
