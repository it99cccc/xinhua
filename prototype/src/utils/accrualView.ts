/**
 * 月度预提页面用的派生数据：办理单位、各月状态、计提依据、冲回与计提、SAP 推送汇总、预提余额核销轨迹、月结检查。
 * 全部由预提单、预算池流水、接口记录与方案运行信息推导；预提单的生成、调整、记账仍由 utils/engine.ts 办理。
 */
import type { Scheme } from '@/types/scheme';
import type { Doc, DocPayload, IfaceLog, LCState, Runtime, User } from '@/types/lifecycle';
import { accrualCap, cutSum, isBusy } from './engine';
import { branchOf, canSeeOrg, clamp, costAt, dayNum, monthEnd } from './lc';

type Line = NonNullable<DocPayload['accrual']>[number];
const LIVE: Scheme['status'][] = ['approved', 'running', 'settling'];
const RUN: Scheme['status'][] = ['running', 'settling'];

/* ---------- 办理单位：预提按机构（分公司、总公司本级）× 渠道办理 ---------- */
export interface Unit { orgId: string; channel: string }
export const unitKey = (u: Unit) => `${u.orgId}|${u.channel}`;
export const unitOfScheme = (s: Scheme): Unit => ({ orgId: branchOf(s.basic.orgId), channel: s.basic.channel });
const inUnit = (s: Scheme, u: Unit) => branchOf(s.basic.orgId) === u.orgId && s.basic.channel === u.channel;
const unitDocs = (lc: Pick<LCState, 'docs'>, u: Unit) => lc.docs.filter((d) => d.type === 'accrual' && d.orgId === u.orgId && d.channel === u.channel && d.status !== 'voided');

export function accrualUnits(lc: LCState, visible: Scheme[], user: User): Unit[] {
  const m = new Map<string, Unit>();
  lc.docs.forEach((d) => { if (d.type === 'accrual' && d.status !== 'voided' && canSeeOrg(user, d.orgId, d.channel)) m.set(unitKey(d), { orgId: d.orgId, channel: d.channel }); });
  visible.forEach((s) => { const rt = lc.runtimes.find((r) => r.schemeId === s.id); if (rt?.poolId && (rt.accrued > 0 || (rt.kind === 'rule' && RUN.includes(s.status)) || (rt.kind === 'ledger' && LIVE.includes(s.status)))) { const u = unitOfScheme(s); m.set(unitKey(u), u); } });
  return [...m.values()];
}

/* ---------- 各月状态 ---------- */
export type MonthStatus = '未到期' | '无在期方案' | '未生成' | '待提交' | '审批中' | '已退回' | '待推送' | '待回执' | '推送失败' | '已推送' | '已回写凭证';
export const MONTH_STATUS_COLOR: Record<MonthStatus, string> = { 未到期: '#9ca3af', 无在期方案: '#9ca3af', 未生成: '#d97706', 待提交: '#d97706', 审批中: '#2563eb', 已退回: '#dc2626', 待推送: '#d97706', 待回执: '#d97706', 推送失败: '#dc2626', 已推送: '#0891b2', 已回写凭证: '#059669' };

/** 方案结清或终止的时间（未结清为空） */
function closedAt(lc: Pick<LCState, 'entries'>, s: Scheme, rt: Runtime): string | undefined {
  if (!['settled', 'evaluated', 'terminated'].includes(s.status)) return undefined;
  const ts = lc.entries.filter((e) => e.schemeId === s.id && ['结余释放', '终止释放', '兑现核销'].includes(e.kind)).map((e) => e.time);
  return ts.sort().pop() ?? rt.terminate?.date;
}
/** 某月月末仍在期的规则配置型子方案（已发布、方案期间已开始、月末尚未结清或终止） */
export function liveAt(lc: LCState, schemes: Scheme[], u: Unit, month: string): Scheme[] {
  const end = monthEnd(month);
  return schemes.filter((s) => {
    if (!inUnit(s, u)) return false;
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt?.poolId || rt.kind !== 'rule' || !rt.publishedAt || !s.basic.periodStart) return false;
    if (rt.publishedAt.slice(0, 10) > end || s.basic.periodStart > end) return false;
    const c = closedAt(lc, s, rt);
    return !c || c.slice(0, 10) > end;
  });
}

export const sapIface = (lc: Pick<LCState, 'ifaces'>, doc: Doc): IfaceLog | undefined => lc.ifaces.find((i) => i.docId === doc.id && i.system === 'SAP' && ['月度预提', '临时预提'].includes(i.biz));
export function docStatus(lc: Pick<LCState, 'ifaces'>, doc: Doc): MonthStatus {
  if (doc.status === 'draft') return '待提交';
  if (doc.status === 'approving') return '审批中';
  if (doc.status === 'approved') {
    const record = sapIface(lc, doc);
    if (record?.status === '失败') return '推送失败';
    if (record?.status === '待回执') return '待回执';
    if (doc.payload.voucher) return '已回写凭证';
    return record ? '已推送' : '待推送';
  }
  return '已退回';
}
export interface MonthInfo { month: string; status: MonthStatus; doc?: Doc; amount: number | null; count: number; adjusted: number }
export function monthInfo(lc: LCState, schemes: Scheme[], u: Unit, month: string, today: string): MonthInfo {
  const doc = unitDocs(lc, u).filter((d) => d.payload.month === month && d.payload.accrualKind !== 'temporary').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (doc) return { month, status: docStatus(lc, doc), doc, amount: doc.amount, count: doc.payload.accrual?.length ?? 0, adjusted: doc.payload.accrual?.filter((l) => l.final !== l.calc).length ?? 0 };
  const cur = today.slice(0, 7);
  if (month > cur) return { month, status: '未到期', amount: null, count: 0, adjusted: 0 };
  const n = month === cur ? previewLines(lc, schemes, u, month).length : liveAt(lc, schemes, u, month).length;
  return { month, status: n ? '未生成' : '无在期方案', amount: null, count: n, adjusted: 0 };
}

/** 尚未生成预提单的月份：按当前数据测算应纳入的子方案与金额（与生成预提单同一算法） */
export function previewLines(lc: LCState, schemes: Scheme[], u: Unit, month: string): Line[] {
  const end = monthEnd(month);
  return lc.runtimes.flatMap((rt): Line[] => {
    const s = schemes.find((x) => x.id === rt.schemeId);
    if (!s || !rt.poolId || !inUnit(s, u)) return [];
    const base = { schemeId: s.id, poolId: rt.poolId, prev: rt.accrued, settledAt: rt.settled, cap: accrualCap(rt) };
    if (rt.kind === 'ledger') {
      if (!LIVE.includes(s.status) || !s.basic.periodEnd || dayNum(s.basic.periodEnd) > dayNum(end) || rt.settledPeriods.length) return rt.accrued ? [{ ...base, basis: '实际数', calc: 0, final: 0 }] : [];
      return [{ ...base, basis: '预估数', calc: accrualCap(rt), final: accrualCap(rt) }];
    }
    if (!RUN.includes(s.status) && !(rt.accrued > 0)) return [];
    const calc = RUN.includes(s.status) ? Math.max(0, Math.min(costAt(s, rt, end) - rt.clawed - cutSum(lc, s.id), rt.occupied) - rt.settled) : 0;
    if (!calc && !rt.accrued) return [];
    return [{ ...base, basis: dayNum(s.basic.periodEnd!) <= dayNum(end) ? '实际数' : '预估数', calc, final: calc }];
  });
}

/* ---------- 计提依据 ---------- */
export interface BasisRow {
  line: Line;
  s?: Scheme;
  subject: string;
  /** 预算占用（生成时） */
  occupied: number | null;
  /** 截至预提月末的时间进度 */
  progress: number | null;
  /** 截至预提月末累计应计 = 已兑现 + 系统计算的未兑现部分 */
  due: number | null;
  settled: number | null;
  /** 人工调整额 */
  manual: number;
  /** 审批通过时按当时已兑现重新核定的调整额 */
  recheck: number;
}
export function basisRows(lc: Pick<LCState, 'pools' | 'runtimes'>, schemes: Scheme[], lines: Line[], month: string, cutoff?: string): BasisRow[] {
  const end = cutoff ?? monthEnd(month);
  return lines.map((line) => {
    const s = schemes.find((x) => x.id === line.schemeId);
    const settled = line.settledAt ?? null;
    const a = s?.basic.periodStart ? dayNum(s.basic.periodStart) : null; const b = s?.basic.periodEnd ? dayNum(s.basic.periodEnd) : null;
    const submitted = line.submitted ?? line.final;
    return {
      line, s, subject: lc.pools.find((p) => p.id === line.poolId)?.subject ?? '',
      occupied: line.cap != null && settled != null ? line.cap + settled : null,
      progress: a != null && b != null ? clamp((dayNum(end) - a + 1) / Math.max(1, b - a + 1)) : null,
      due: settled == null ? null : settled + line.calc, settled, manual: submitted - line.calc, recheck: line.final - submitted,
    };
  });
}

/* ---------- 冲回与计提、SAP 推送汇总 ---------- */
export interface Pair { reverse: number; accrue: number; net: number }
export const pairOf = (lines: Line[]): Pair => { const reverse = lines.reduce((a, l) => a + l.prev, 0); const accrue = lines.reduce((a, l) => a + l.final, 0); return { reverse, accrue, net: accrue - reverse }; };

export interface SapRow extends Pair { key: string; orgId: string; channel: string; subject: string; account: string; costCenter: string; schemes: number }
/** 推送 SAP 的汇总行：机构 × 渠道 × 预算科目 × 财务科目 × 成本中心，不含方案编号与明细 */
export function sapRows(lc: Pick<LCState, 'pools' | 'settings'>, lines: Line[]): SapRow[] {
  const m = new Map<string, SapRow>();
  lines.forEach((l) => {
    const p = lc.pools.find((x) => x.id === l.poolId);
    if (!p) return;
    const map = lc.settings.subjectMap.find((x) => x.subject === p.subject);
    const key = `${p.orgId}|${p.channel}|${p.subject}`;
    const r = m.get(key) ?? { key, orgId: p.orgId, channel: p.channel, subject: p.subject, account: map?.account ?? '未配置', costCenter: map?.costCenter ?? '未配置', schemes: 0, reverse: 0, accrue: 0, net: 0 };
    r.schemes += 1; r.reverse += l.prev; r.accrue += l.final; r.net = r.accrue - r.reverse;
    m.set(key, r);
  });
  return [...m.values()];
}

/** 已保存的月度单据反映计提当时的值，不能以今天的方案余额回填历史快照。 */
export function historicalChecks(lc: LCState, doc: Doc) {
  const lines = doc.payload.accrual ?? [];
  const absent = lines.filter((l) => l.cap == null);
  const over = lines.filter((l) => l.cap != null && l.final > l.cap + 0.005);
  const edits = lines.filter((l) => (l.submitted ?? l.final) !== l.calc);
  const missingReasons = edits.filter((l) => !l.reason?.trim());
  const result = (available: boolean, passed: boolean) => !available ? '缺少快照' : passed ? '通过' : '需核对';
  const receipt = sapIface(lc, doc);
  const status = docStatus(lc, doc);
  return [
    { title: '审批结果', state: doc.status === 'approved' ? '通过' : '待办结', detail: doc.no },
    { title: '计提范围', state: lines.length ? '已登记' : '缺少快照', detail: `单内登记 ${lines.length} 个子方案，历史应纳入清单未单独存档` },
    { title: '人工调整依据', state: result(lines.length > 0, !missingReasons.length), detail: `调整 ${edits.length} 项，缺少原因 ${missingReasons.length} 项` },
    { title: '计提与当时未兑现占用', state: over.length ? '需核对' : result(lines.length > 0 && !absent.length, true), detail: `已保留占用上限 ${lines.length - absent.length}/${lines.length} 项，超上限 ${over.length} 项` },
    { title: 'SAP 回执及凭证', state: status === '已回写凭证' ? '通过' : '需核对', detail: [status, receipt?.time, doc.payload.voucher].filter(Boolean).join('　') },
  ];
}

/* ---------- 预提余额与兑现核销 ---------- */
export interface TraceRow { id: string; time: string; kind: string; delta: number; balance: number; docId?: string; note?: string }
export interface Trace { schemeId: string; accrued: number; writeoff: number; reversed: number; balance: number; rows: TraceRow[] }
/** 子方案的预提轨迹：月末计提（全冲全提后的净增）、兑现核销冲减、冲回，逐笔滚动余额 */
export function traceOf(lc: Pick<LCState, 'entries'>, schemeId: string): Trace {
  const t: Trace = { schemeId, accrued: 0, writeoff: 0, reversed: 0, balance: 0, rows: [] };
  lc.entries.forEach((e) => {
    const v = e.d.accrued;
    if (e.schemeId !== schemeId || !v) return;
    t.balance += v;
    if (e.kind === '兑现核销') t.writeoff -= v; else if (v > 0) t.accrued += v; else t.reversed -= v;
    t.rows.push({ id: e.id, time: e.time, kind: e.kind === '兑现核销' ? '兑现核销冲减' : v > 0 ? '月末计提' : '预提冲回', delta: v, balance: t.balance, docId: e.docId, note: e.note });
  });
  return t;
}

/* ---------- 月结检查 ---------- */
export interface CheckItem { key: string; title: string; ok: boolean; detail: string; schemeIds?: string[]; docIds?: string[] }
export function monthChecks(lc: LCState, schemes: Scheme[], u: Unit, month: string): CheckItem[] {
  const docs = unitDocs(lc, u);
  const doc = docs.filter((d) => d.payload.month === month && d.payload.accrualKind !== 'temporary').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const st = doc ? docStatus(lc, doc) : undefined;
  const done = doc?.status === 'approved';
  // 应纳入：已通过的预提单以单内明细为准；未办结时按当前数据测算
  const expect = done ? [] : previewLines(lc, schemes, u, month).map((l) => l.schemeId);
  const have = new Set(doc?.payload.accrual?.map((l) => l.schemeId) ?? []);
  const missing = expect.filter((id) => !have.has(id));
  const stuck = docs.filter((d) => d.payload.month! < month && isBusy(d));
  const noVoucher = docs.filter((d) => d.status === 'approved' && !d.payload.voucher);
  const failed = docs.filter((d) => d.status === 'approved' && ['推送失败', '待回执', '待推送'].includes(docStatus(lc, d)));
  const noReason = (doc?.payload.accrual ?? []).filter((l) => (l.submitted ?? l.final) !== l.calc && !l.reason?.trim()).map((l) => l.schemeId);
  const over = lc.runtimes.filter((rt) => { const s = schemes.find((x) => x.id === rt.schemeId); return s && inUnit(s, u) && rt.accrued > Math.max(0, rt.occupied - rt.settled) + 0.005; }).map((rt) => rt.schemeId);
  const total = done ? have.size : expect.length;
  return [
    { key: 'doc', title: `${month} 预提单已生成并审批通过`, ok: done, detail: doc ? `${doc.no}：${st}` : total ? '尚未生成预提单' : '本月没有需要预提的在期方案', docIds: doc ? [doc.id] : [] },
    { key: 'cover', title: '在期方案全部纳入本月预提', ok: done || (!!doc && !missing.length) || (!doc && !total), detail: done ? `已纳入 ${have.size} 个子方案` : missing.length ? `应纳入 ${total} 个，尚有 ${missing.length} 个未纳入` : `应纳入 ${total} 个，已全部纳入`, schemeIds: missing },
    { key: 'reason', title: '人工调整均已说明原因', ok: !noReason.length, detail: noReason.length ? `${noReason.length} 项调整未填写原因` : doc ? `人工调整 ${(doc.payload.accrual ?? []).filter((l) => (l.submitted ?? l.final) !== l.calc).length} 项` : '—', schemeIds: noReason },
    { key: 'prev', title: '以前月份预提单均已办结', ok: !stuck.length, detail: stuck.length ? `${stuck.length} 张尚未办结` : '无在办的以前月份预提单', docIds: stuck.map((d) => d.id) },
    { key: 'voucher', title: '已通过预提单均已回写 SAP 凭证号', ok: !noVoucher.length && !failed.length, detail: noVoucher.length || failed.length ? `${noVoucher.length} 张未回写凭证，${failed.length} 张推送未成功` : `${docs.filter((d) => d.status === 'approved').length} 张已回写凭证`, docIds: [...new Set([...noVoucher, ...failed].map((d) => d.id))] },
    { key: 'cap', title: '预提余额不超过未兑现占用', ok: !over.length, detail: over.length ? `${over.length} 个子方案预提余额超出未兑现占用` : '各子方案预提余额均在未兑现占用以内', schemeIds: over },
  ];
}
