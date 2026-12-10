/**
 * 兑现中心的查询口径与办理动作（引擎之外的部分）：
 *   全量人员清单（单据逐人保存金额靠前的人员，其余人员按机构汇总推算，合计与机构汇总一致）、
 *   到单分摊、计算数据留存、调整记录、导入清单校验、发放批次按工号合并、批次回执与追回进度。
 */
import type { Doc, LCState, PayBatch, Runtime, SettleRow } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { BizError, adjustSettleRow, createClawback, duePeriods, holdSettle, offsetState, type Ctx } from './engine';
import { branchOf, dayNum, periodsOf, personName, rng, scopeOrgs, settleNet, settlePay, yuan } from './lc';
import { distribute, inspectPaymentFile, paymentHeaders, sumMoney, type PaymentIssue, type PaymentLine } from './policyPayments';
import { effectivePayChannels } from './labels';
import { dimensions } from '@/mock/library';
import { docRoster, type Roster, type ViewRow } from './settleRoster';
import { policyNoOf } from './rewardTiers';

const cents = (n: number) => Math.round(n * 100);
const round100 = (v: number) => Math.round(v / 100) * 100;

/* ---------- 待推送发放：工作台与兑现中心共用同一口径 ---------- */
/** 已审定、尚未推送佣金系统的兑现单与追回冲销单 */
export const isPendingPay = (d: Doc) => (d.type === 'settle' || d.type === 'clawback') && d.status === 'approved' && d.payload.pay === 'pending';
/** 单张单据计入发放批次的金额：兑现单为实发金额，追回冲销单在同批内扣减，计为负数 */
export const payNetOf = (d: Doc) => (d.type === 'settle' ? settlePay(d) : -d.amount);
/** 待推送发放汇总：实发净额 = 兑现实发 − 追回冲销 */
export function pendingPaySum(docs: Doc[]) {
  const settles = docs.filter((d) => d.type === 'settle'); const claws = docs.filter((d) => d.type === 'clawback');
  const pay = sumMoney(settles.map(settlePay)); const claw = sumMoney(claws.map((d) => d.amount));
  return { settles: settles.length, claws: claws.length, pay, claw, net: sumMoney(docs.map(payNetOf)),
    countText: [settles.length ? `兑现单 ${settles.length} 张` : '', claws.length ? `追回冲销单 ${claws.length} 张` : ''].filter(Boolean).join('、') };
}
/** 追回冲销单对应的原兑现单：未登记时取该方案在追回发起前最近一张已审定的兑现单 */
export function clawSourceDoc(lc: Pick<LCState, 'docs'>, d: Doc): Doc | undefined {
  if (d.payload.settleDocId) return lc.docs.find((x) => x.id === d.payload.settleDocId);
  const at = d.submittedAt ?? d.createdAt;
  return lc.docs.filter((x) => x.type === 'settle' && x.status === 'approved' && x.schemeIds[0] === d.schemeIds[0] && (x.finishedAt ?? '') <= at)
    .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
}

/* ---------- 兑现方式与办理阶段 ---------- */
export type SettleMethod = '自动兑现' | '手工兑现';
/** 规则配置＝自动兑现（系统按规则生成清单）；台账登记＝手工兑现（兑现时导入清单）。规则配置的方案改用导入清单时按手工兑现办理 */
export const methodOf = (rt?: Runtime, doc?: Doc): SettleMethod => (rt?.kind === 'ledger' || doc?.payload.source === 'import' ? '手工兑现' : '自动兑现');

export type Stage = 'draft' | 'approving' | 'pending' | 'paid' | 'returned' | 'voided';
export const STAGE_NAME: Record<Stage, string> = { draft: '清单核对中', approving: '审批中', pending: '待推送发放', paid: '已发放', returned: '已退回', voided: '已作废' };
export const STAGE_COLOR: Record<Stage, string> = { draft: 'gold', approving: 'processing', pending: 'warning', paid: 'success', returned: 'error', voided: 'default' };
export const stageOf = (d: Doc): Stage => (d.status === 'draft' ? 'draft' : d.status === 'approving' ? 'approving' : d.status === 'approved' ? (d.payload.pay === 'pending' ? 'pending' : 'paid') : d.status === 'voided' ? 'voided' : 'returned');
export function payWay(s?: Scheme, doc?: Doc) {
  const channels = doc?.payload.payChannels ?? (s && effectivePayChannels(s));
  return channels ? channels.join('、') || '非现金奖励，无资金通道' : '通道待核对';
}

/* ---------- 全量人员清单 ---------- */
export type { Roster, ViewRow } from './settleRoster';
/** 各单据已逐人保存的工号 */
export const takenCodes = (lc: Pick<LCState, 'docs'>) => new Set(lc.docs.flatMap((d) => (d.payload.rows ?? []).map((r) => r.agentCode)));
/** 兑现单的全量人员清单：与方案评价的获奖人数、档位分布取自同一份名单（utils/settleRoster.ts） */
export function rosterOf(_lc: Pick<LCState, 'docs'>, doc: Doc, s?: Scheme): Roster { return docRoster(doc, s); }

/* ---------- 到单 ---------- */
/**
 * 清单到保单的方式：业务推动类方案到单。split = 先算到人，再按各保单“计入业绩”占比分摊；
 * direct = 逐单计奖的奖励项直接到单；none = 无保单依据，只到人（或对象为机构）。
 */
export type PolicyMode = 'none' | 'split' | 'direct';
export function policyMode(s?: Scheme): PolicyMode {
  if (!s || s.basic.category !== 'BD' || s.participants.objectType === 'org') return 'none';
  const reward = s.rewards[0];
  return reward && (reward.calculationGrain === 'policy' || /逐单/.test(reward.name)) ? 'direct' : 'split';
}
export const POLICY_MODE_TEXT: Record<PolicyMode, string> = {
  split: '先按奖励项计算到人的奖励，再在计入该奖励项的保单之间按各保单“计入业绩”占比分摊，尾差计入业绩最大的保单；人员金额调整后按同一比例重新分摊。',
  direct: '奖励项逐单计奖，奖励金额直接对应到保单；人员金额调整后按各保单“计入业绩”占比分摊到单。',
  none: '奖励项无保单依据，兑现清单只到人。',
};
export { policyNoOf };
export function withPolicies(rows: ViewRow[], doc: Doc, s?: Scheme): ViewRow[] {
  const mode = policyMode(s);
  if (mode === 'none') return rows;
  const year = (doc.payload.periodEnd ?? doc.createdAt).slice(0, 4);
  const rewardName = s?.rewards[0]?.name ?? '';
  return rows.map((row) => {
    if (row.policies?.length || row.measureUnit !== '元' || !(row.measure > 0)) return row;
    const r = rng(`${doc.id}-${row.agentCode}-policies`);
    const u = r();
    const k = row.measure < 20000 ? 1 : u < 0.45 ? 1 : u < 0.8 ? 2 : u < 0.95 ? 3 : 4;
    const measures = distribute(row.measure / 100, Array.from({ length: k }, () => 0.3 + r())).map((v) => Math.round(v * 100));
    const amounts = distribute(row.amount, measures);
    return { ...row, rewardName: row.rewardName ?? rewardName, ...(mode === 'split' ? { policySplit: 'byPerformance' as const } : {}),
      policies: measures.map((measure, j) => ({ policyNo: policyNoOf(row.agentCode, j, year), measure, amount: amounts[j] })) };
  });
}

/* ---------- 计算数据留存（切片） ---------- */
const RANKS = (dimensions.find((d) => d.id === 'D05-04')?.options ?? []).map((o) => o.label ?? o.value).filter(Boolean);
const PRODUCTS = (dimensions.find((d) => d.id === 'D04-03')?.options ?? []).map((o) => o.label ?? o.value).filter(Boolean);
/** 留存时点：清单生成（或最近一次重新生成、导入）的时间 */
export function sliceTime(doc: Doc) {
  const last = doc.log.filter((l) => ['按当前版本重新生成', '导入兑现清单'].includes(l.action)).at(-1);
  return last?.time ?? doc.createdAt;
}
export const PERSON_SLICE_HEAD = ['工号', '姓名', '机构', '营业部', '职级', '入司日期', '在职状态', '留存时点'];
export function personSlice(rows: ViewRow[], doc: Doc): (string | number)[][] {
  const at = sliceTime(doc);
  return rows.map((row) => {
    const r = rng(`${row.agentCode}-person`);
    const rank = RANKS.length ? RANKS[Math.floor(r() * Math.min(RANKS.length, 6))] : '—';
    const year = 2012 + Math.floor(r() * 14); const month = 1 + Math.floor(r() * 12); const day = 1 + Math.floor(r() * 28);
    return [row.agentCode, row.name, row.org, row.team || '—', rank, `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, '在职', at];
  });
}
export const PERF_SLICE_HEAD = ['工号', '姓名', '机构', '保单号', '险种', '承保日期', '缴费年期', '计入业绩（元）', '保单状态', '留存时点'];
export const MEASURE_SLICE_HEAD = ['工号', '姓名', '机构', '统计指标', '统计值', '单位', '统计截止日', '留存时点'];
/** 业绩切片：到单的方案留存计入的保单明细；不到单的方案留存逐人的统计指标值 */
export function perfSlice(rows: ViewRow[], doc: Doc, s?: Scheme, label = '统计指标'): { head: string[]; body: (string | number)[][] } {
  const at = sliceTime(doc);
  if (rows.some((r) => r.policies?.length)) {
    const end = doc.payload.periodEnd ?? doc.createdAt.slice(0, 10);
    const start = s?.basic.periodStart && s.basic.periodStart <= end ? s.basic.periodStart : end;
    const span = Math.max(1, dayNum(end) - dayNum(start) + 1);
    return { head: PERF_SLICE_HEAD, body: rows.flatMap((row) => (row.policies ?? []).map((x) => {
      const r = rng(`${x.policyNo}-policy`);
      const issued = new Date((dayNum(start) + Math.floor(r() * span)) * 86400000).toISOString().slice(0, 10);
      return [row.agentCode, row.name, row.org, x.policyNo, PRODUCTS.length ? PRODUCTS[Math.floor(r() * Math.min(PRODUCTS.length, 5))] : '—', issued, [10, 10, 15, 20][Math.floor(r() * 4)], x.measure, '有效', at];
    })) };
  }
  return { head: MEASURE_SLICE_HEAD, body: rows.map((row) => [row.agentCode, row.name, row.org, label, row.measure, row.measureUnit, doc.payload.periodEnd ?? '', at]) };
}

/* ---------- 调整记录 ---------- */
export interface AdjustRecord { row: SettleRow; before: number; delta: number; after: number; reason: string; by: string; at: string }
export function adjustRecords(doc: Doc): AdjustRecord[] {
  return (doc.payload.rows ?? []).filter((r) => r.adjust).map((row) => {
    const log = doc.log.filter((l) => l.action === '特殊调整' && ((l.comment ?? '').startsWith(`${row.name}（${row.agentCode}）`) || (l.comment ?? '').startsWith(`${row.org} ${row.team}`))).at(-1);
    return { row, before: row.amount, delta: row.adjust, after: sumMoney([row.amount, row.adjust]), reason: row.reason ?? '', by: log?.user ?? '—', at: log?.time ?? '—' };
  });
}
const keep = ({ derived: _d, policies: _p, policySplit: _s, ...row }: ViewRow): SettleRow => row;
/** 逐行调整：尚未逐人保存的人员先记入单据明细（金额已含在机构汇总内，合计不变），再登记调整额与原因 */
export function adjustRow(c: Ctx, docId: string, row: ViewRow, delta: number, reason: string) {
  const doc = c.w.lc.docs.find((d) => d.id === docId);
  if (!doc || doc.type !== 'settle') throw new BizError('兑现单不存在');
  if (doc.status !== 'draft') throw new BizError('单据已提交，不能修改');
  const rows = (doc.payload.rows ??= []);
  if (!rows.some((r) => r.id === row.id)) rows.push(row.policies?.length && !row.derived && doc.payload.source === 'import' ? row : keep(row));
  adjustSettleRow(c, docId, row.id, delta, reason);
}

/* ---------- 导入清单校验 ---------- */
export interface ImportCheck {
  lines: PaymentLine[]; issues: PaymentIssue[]; rows?: SettleRow[];
  total: number; people: number; policies: number;
  /** 超预算占用：不影响保存清单，提交前须先办理预算追加 */
  over?: { settled: number; hold: number; occupied: number; lack: number };
}
export function checkImport(lc: LCState, schemes: Scheme[], doc: Doc, text: string, control: { total?: number | null; people?: number | null } = {}): ImportCheck {
  const s = schemes.find((x) => x.id === doc.schemeIds[0]); const rt = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]);
  const base = inspectPaymentFile(text, s?.rewards.map((r) => r.name) ?? []);
  const issues = [...base.issues];
  const prefix = branchOf(doc.orgId);
  const orgs = s ? scopeOrgs(s) : [];
  const used = new Map<string, string>();
  lc.docs.filter((d) => d.type === 'settle' && d.id !== doc.id && d.schemeIds[0] === doc.schemeIds[0] && !['voided', 'rejected', 'withdrawn'].includes(d.status))
    .forEach((d) => (d.payload.rows ?? []).forEach((r) => (r.policies ?? []).forEach((x) => used.set(x.policyNo, d.no))));
  const flagged = new Set<string>();
  for (const l of base.lines) {
    if (l.agentCode && !new RegExp(`^${prefix}\\d{6}$`).test(l.agentCode) && !flagged.has(l.agentCode)) { flagged.add(l.agentCode); issues.push({ line: l.line, level: 'error', kind: '工号不存在', text: `工号 ${l.agentCode} 不在本机构在册人员名册内` }); }
    if (l.org && orgs.length && !orgs.includes(l.org)) issues.push({ line: l.line, level: 'error', kind: '机构范围', text: `“${l.org}”不在方案适用机构范围内` });
    if (l.policyNo && used.has(l.policyNo)) issues.push({ line: l.line, level: 'error', kind: '保单重复', text: `保单 ${l.policyNo} 已在兑现单 ${used.get(l.policyNo)} 中兑现` });
  }
  const total = sumMoney(base.lines.map((l) => l.amount));
  const people = new Set(base.lines.map((l) => l.agentCode).filter(Boolean)).size;
  if (control.total != null && cents(control.total) !== cents(total)) issues.push({ line: 0, level: 'error', kind: '金额合计不符', text: `清单奖励金额合计 ${yuan(total)} 元，与核定合计 ${yuan(control.total)} 元相差 ${yuan(sumMoney([total, -control.total]))} 元` });
  if (control.people != null && control.people !== people) issues.push({ line: 0, level: 'error', kind: '人数不符', text: `清单共 ${people} 人，与核定人数 ${control.people} 人不一致` });
  let over: ImportCheck['over'];
  if (rt) {
    const hold = holdSettle(lc, rt.schemeId, doc.id);
    const lack = sumMoney([rt.settled, hold, total, -rt.occupied]);
    if (lack > 0) { over = { settled: rt.settled, hold, occupied: rt.occupied, lack }; issues.push({ line: 0, level: 'warn', kind: '超预算占用', text: `清单合计 ${yuan(total)} 元，已兑现 ${yuan(rt.settled)} 元${hold ? `、其他在办兑现 ${yuan(hold)} 元` : ''}，累计超出预算占用 ${yuan(rt.occupied)} 元 ${yuan(lack)} 元；清单可先保存，办理预算追加后方可提交审批` }); }
  }
  issues.sort((a, b) => a.line - b.line);
  const ok = !issues.some((i) => i.level === 'error');
  return { lines: base.lines, issues, rows: ok ? base.rows : undefined, total, people, policies: base.lines.length, over };
}
/** 导入模板：表头 + 按本方案奖励项与适用机构给出的填写示例 */
export function importTemplate(doc: Doc, s?: Scheme): (string | number)[][] {
  const reward = s?.rewards[0]?.name ?? s?.basic.name.split('·').at(-1) ?? '';
  const orgs = s ? scopeOrgs(s) : [];
  const r = rng(`${doc.schemeIds[0]}-template`);
  const year = (doc.payload.periodEnd ?? doc.createdAt).slice(0, 4);
  const body: (string | number)[][] = [];
  for (let i = 0; i < 6; i++) {
    const code = `${branchOf(doc.orgId)}${300000 + Math.floor(r() * 99999)}`; const name = personName(r); const org = orgs[Math.floor(r() * Math.max(1, orgs.length))] ?? '';
    const n = i % 3 === 0 ? 2 : 1;
    for (let j = 0; j < n; j++) { const measure = round100(30000 + r() * 170000); body.push([code, name, org, reward, policyNoOf(code, j, year), measure, round100(measure * 0.03)]); }
  }
  return [paymentHeaders, ...body];
}

/* ---------- 发放批次：按工号合并 ---------- */
export interface PayLine { docId: string; no: string; scheme: string; period: string; kind: '兑现' | '下期抵扣' | '扣佣追回'; amount: number }
export interface PayPerson { agentCode: string; name: string; org: string; amount: number; lines: PayLine[] }
export interface PayMerge { persons: PayPerson[]; /** 只有合计、未逐人列示的金额 */ residual: number; total: number; docTotal: number; multi: number }
/** 把一组已审定单据按工号合并：兑现按人应兑，下期抵扣与扣佣追回按人扣减；合并后合计与各单实发净额合计一致 */
export function mergePay(lc: LCState, schemes: Scheme[], docs: Doc[]): PayMerge {
  const map = new Map<string, PayPerson>(); let residual = 0;
  const put = (code: string, name: string, org: string, line: PayLine) => {
    const p = map.get(code) ?? { agentCode: code, name, org, amount: 0, lines: [] };
    if (!p.org && org) p.org = org;
    p.lines.push(line); p.amount = sumMoney([p.amount, line.amount]); map.set(code, p);
  };
  for (const d of docs) {
    const s = schemes.find((x) => x.id === d.schemeIds[0]); const scheme = s?.basic.name ?? d.title;
    if (d.type === 'settle') {
      const ro = rosterOf(lc, d, s); const period = d.payload.period ?? '';
      ro.rows.forEach((r) => put(r.agentCode, r.name, r.org, { docId: d.id, no: d.no, scheme, period, kind: '兑现', amount: sumMoney([r.amount, r.adjust]) }));
      residual = sumMoney([residual, settleNet(d), ...ro.rows.map((r) => -sumMoney([r.amount, r.adjust]))]);
      (d.payload.offsets ?? []).forEach((o) => {
        const claw = lc.docs.find((x) => x.id === o.docId); const rows = claw?.payload.clawRows ?? [];
        if (!rows.length) { residual = sumMoney([residual, -o.amount]); return; }
        distribute(o.amount, rows.map((r) => r.amount)).forEach((v, i) => put(rows[i].agentCode, rows[i].name, '', { docId: o.docId, no: o.no, scheme, period, kind: '下期抵扣', amount: -v }));
      });
    } else if (d.type === 'clawback') {
      (d.payload.clawRows ?? []).forEach((r) => put(r.agentCode, r.name, '', { docId: d.id, no: d.no, scheme, period: r.policyNo ? `保单 ${r.policyNo}` : '', kind: '扣佣追回', amount: -r.amount }));
    }
  }
  const persons = [...map.values()].sort((a, b) => b.lines.length - a.lines.length || b.amount - a.amount);
  const total = sumMoney([residual, ...persons.map((p) => p.amount)]);
  const docTotal = sumMoney(docs.map((d) => (d.type === 'settle' ? settlePay(d) : -d.amount)));
  return { persons, residual, total, docTotal, multi: persons.filter((p) => new Set(p.lines.map((l) => l.docId)).size > 1).length };
}

/* ---------- 批次回执 ---------- */
export type BatchState = '待回执' | '已回执' | '接收失败';
export function batchState(lc: Pick<LCState, 'ifaces'>, b: PayBatch): BatchState {
  const f = lc.ifaces.find((x) => x.id === b.ifaceId);
  return f?.status === '失败' ? '接收失败' : b.status === '已回执' ? '已回执' : '待回执';
}
const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
const sysLog = (c: Ctx, action: string, target: string) => { c.w.lc.logs.unshift({ time: c.now, user: who(c), action, target }); };
/** 佣金系统反馈接收失败：批次标记失败，转人工处理（本期不做接口自动重试与冲正） */
export function markBatchFailed(c: Ctx, batchId: string, reason: string) {
  const b = c.w.lc.batches.find((x) => x.id === batchId) ?? (() => { throw new BizError('批次不存在'); })();
  if (b.status === '已回执') throw new BizError('该批次已回执，不能登记接收失败');
  if (!reason.trim()) throw new BizError('请填写佣金系统反馈的失败原因');
  const f = c.w.lc.ifaces.find((x) => x.id === b.ifaceId);
  if (f) { f.status = '失败'; f.receipt = `佣金系统接收失败：${reason.trim()}（${c.now}，${who(c)}登记）`; }
  sysLog(c, '登记发放批次接收失败', b.no);
}
/** 人工处理结果登记：线下与佣金系统核实后，登记处理结果并完成回执 */
export function resolveBatch(c: Ctx, batchId: string, note: string) {
  const b = c.w.lc.batches.find((x) => x.id === batchId) ?? (() => { throw new BizError('批次不存在'); })();
  if (!note.trim()) throw new BizError('请填写处理结果');
  const f = c.w.lc.ifaces.find((x) => x.id === b.ifaceId);
  if (f) { f.status = '成功'; f.receipt = `人工处理：${note.trim()}；佣金系统已接收，总额校验一致（${c.now}，${who(c)}登记）`; }
  b.status = '已回执';
  sysLog(c, '登记发放批次人工处理结果', b.no);
}

/* ---------- 追回冲销 ---------- */
export const CLAW_REASONS = ['退保', '保单失效', '违规', '计算差错'] as const;
export const CLAW_METHOD_TEXT: Record<string, string> = { 扣佣: '随下一发放批次从佣金中扣回', 追款: '线下收回款项后登记到账', 下期抵扣: '在该方案后续期次兑现单中抵减实发金额' };
export interface ClawProgress { text: string; done: boolean; color: string }
export function clawProgress(lc: LCState, d: Doc): ClawProgress {
  const p = d.payload;
  if (d.status === 'approving') return { text: '审批中', done: false, color: 'processing' };
  if (d.status !== 'approved') return { text: d.status === 'voided' ? '已作废' : d.status === 'draft' ? '待提交' : '已退回', done: false, color: 'default' };
  if (p.method === '扣佣') {
    const b = lc.batches.find((x) => x.id === p.batchId);
    return p.pay === 'pushed' ? { text: `已随批次 ${b?.no ?? ''} 扣回`, done: true, color: 'success' } : { text: '待随发放批次扣回', done: false, color: 'warning' };
  }
  if (p.method === '下期抵扣') { const o = offsetState(lc, d); return o.left <= 0 ? { text: '已抵扣完毕', done: true, color: 'success' } : { text: `已抵扣 ${yuan(o.used)}，待抵扣 ${yuan(o.left)}`, done: false, color: 'warning' }; }
  const paid = d.log.find((l) => l.action === '登记追款到账');
  return paid ? { text: `已到账（${paid.time.slice(0, 10)}）`, done: true, color: 'success' } : { text: '待线下收回', done: false, color: 'warning' };
}
/** 追款方式：线下收回后登记到账 */
export function registerRefund(c: Ctx, docId: string, note: string) {
  const d = c.w.lc.docs.find((x) => x.id === docId);
  if (!d || d.type !== 'clawback' || d.status !== 'approved' || d.payload.method !== '追款') throw new BizError('仅已审批通过的追款类追回单可登记到账');
  if (d.log.some((l) => l.action === '登记追款到账')) throw new BizError('该追回单已登记到账');
  if (!note.trim()) throw new BizError('请填写到账说明');
  d.log.push({ time: c.now, user: who(c), action: '登记追款到账', comment: note.trim() });
  sysLog(c, '登记追款到账', d.no);
}
/** 兑现单上已发生的追回（含在办） */
export const clawsOf = (lc: Pick<LCState, 'docs'>, settleDocId: string) => lc.docs.filter((d) => d.type === 'clawback' && d.payload.settleDocId === settleDocId && d.status !== 'voided');
export interface ClawPick { row: ViewRow; policyNo: string; amount: number; reason: string }
/** 从原兑现单发起追回：选中的人员若尚未逐人保存，先记入原单明细（原单金额不变），再按人员、保单建立追回单 */
export function clawFromDoc(c: Ctx, x: { settleDocId: string; method: '扣佣' | '追款' | '下期抵扣'; note: string; picks: ClawPick[] }): string {
  const sd = c.w.lc.docs.find((d) => d.id === x.settleDocId && d.type === 'settle') ?? (() => { throw new BizError('原兑现单不存在'); })();
  if (sd.status !== 'approved' || sd.payload.pay === 'pending') throw new BizError(`原兑现单 ${sd.no} 尚未完成发放，不能追回`);
  const picks = x.picks.filter((k) => k.amount > 0);
  if (!picks.length) throw new BizError('请至少填写一笔追回金额');
  const rows = (sd.payload.rows ??= []);
  const added: string[] = [];
  picks.forEach(({ row }) => { if (!rows.some((r) => r.id === row.id)) { rows.push(keep(row)); added.push(row.id); } });
  try {
    return createClawback(c, { schemeId: sd.schemeIds[0], settleDocId: sd.id, method: x.method, reason: x.note, rows: picks.map((k) => ({ rowId: k.row.id, agentCode: k.row.agentCode, name: k.row.name, policyNo: k.policyNo, amount: k.amount, reason: k.reason })) });
  } catch (e) { sd.payload.rows = rows.filter((r) => !added.includes(r.id)); throw e; }
}

/* ---------- 期次总表 ---------- */
export type PeriodState = '未到期' | '待发起' | Stage;
export interface PeriodCell { schemeId: string; label: string; end: string; final: boolean; state: PeriodState; doc?: Doc; blocked?: string }
export function periodBoard(lc: LCState, s: Scheme, today: string): PeriodCell[] {
  const rt = lc.runtimes.find((r) => r.schemeId === s.id);
  if (!rt || !['approved', 'running', 'settling', 'settled', 'evaluated', 'terminated'].includes(s.status)) return [];
  const docs = lc.docs.filter((d) => d.type === 'settle' && d.schemeIds[0] === s.id && d.status !== 'voided');
  const due = duePeriods(lc, s, today);
  return periodsOf(s, rt).map((p) => {
    const paid = rt.settledPeriods.includes(p.label);
    const doc = docs.find((d) => d.payload.period === p.label && (paid ? d.status === 'approved' : true));
    const d0 = due.find((x) => x.label === p.label);
    const state: PeriodState = paid ? 'paid' : doc ? stageOf(doc) : dayNum(p.end) > dayNum(today) ? '未到期' : '待发起';
    return { schemeId: s.id, ...p, state, doc, blocked: d0?.blocked };
  });
}
