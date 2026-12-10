/**
 * 预算管理页面用的派生数据：资金流向、三维执行分析、余额预警、释放记录、年度状态、单据对预算池的影响。
 * 全部由预算池流水、单据与方案运行信息推导，不新增存储；记账仍由 utils/engine.ts 办理。
 */
import type { Scheme } from '@/types/scheme';
import type { Doc, Entry, IfaceLog, LCState, Pool, User } from '@/types/lifecycle';
import { balanceOf, branchOf, canSeeOrg, dayNum, findPool } from './lc';
import { sumPools, type PoolRow, type PoolSum } from './analysis';
import { orgName } from '@/mock/library';

/* ---------- 资金流向：额度来源 → 预占 → 占用 → 预提 → 兑现 → 释放 ---------- */
export interface FlowStage { key: string; label: string; amount: number; note: string; color: string }
export function fundFlow(s: PoolSum): FlowStage[] {
  return [
    { key: 'total', label: '额度来源', amount: s.total, note: '预算管理系统划拨与上级下拨，扣除已下拨下级', color: '#334155' },
    { key: 'reserved', label: '预占', amount: s.reserved, note: '立项、追加、调剂、下拨提交后审批中冻结', color: '#f5b942' },
    { key: 'occupied', label: '占用', amount: s.occupied, note: '审批通过的方案预算（已扣除释放）', color: '#bcd0ff' },
    { key: 'accrued', label: '预提', amount: s.accrued, note: '月末已预提、尚未兑现', color: '#7aa2f7' },
    { key: 'settled', label: '兑现', amount: s.settled, note: '已兑现净额（扣除追回）', color: '#3f6ad8' },
    { key: 'released', label: '释放', amount: s.released, note: '结余、终止、追回释放，已回到可用余额', color: '#10b981' },
  ];
}

/* ---------- 三维执行分析 ---------- */
export type BudgetDim = 'org' | 'channel' | 'subject';
export const BUDGET_DIM_NAME: Record<BudgetDim, string> = { org: '机构', channel: '渠道', subject: '预算科目' };
export interface DimGroup { key: string; label: string; sum: PoolSum; rows: PoolRow[] }
export function groupPools(rows: PoolRow[], dim: BudgetDim): DimGroup[] {
  const keyOf = (x: PoolRow) => (dim === 'org' ? branchOf(x.p.orgId) : dim === 'channel' ? x.p.channel : x.p.subject);
  const labelOf = (k: string) => (dim === 'org' ? (k === 'HQ' ? '总公司本级' : orgName(k)) : k);
  const groups = new Map<string, PoolRow[]>();
  rows.forEach((x) => { const k = keyOf(x); groups.set(k, [...(groups.get(k) ?? []), x]); });
  return [...groups].map(([key, list]) => ({ key, label: labelOf(key), sum: sumPools(list), rows: list })).sort((a, b) => b.sum.total - a.sum.total);
}

/* ---------- 余额预警 ---------- */
export interface PoolAlert {
  row: PoolRow;
  /** 可用余额占现有额度的比例 */
  rate: number;
  /** 在审单据：已在本预算池预占，审批通过后转占用或转出 */
  inflight: Doc[];
  /** 尚未立项的子方案：方案预算超过可用余额，提交立项将被阻断 */
  blocked: { s: Scheme; need: number }[];
  /** 方案变更已批准、尚待办理预算追加的子方案 */
  pending: { s: Scheme; need: number }[];
}
const touches = (d: Doc, poolId: string) => d.payload.poolId === poolId || d.payload.toPoolId === poolId || !!d.payload.items?.some((i) => i.poolId === poolId) || !!d.payload.lines?.some((l) => l.poolId === poolId);
export function poolAlerts(lc: LCState, schemes: Scheme[], rows: PoolRow[], low: number): PoolAlert[] {
  return rows.filter((x) => x.b.total > 0 && x.b.available / x.b.total < low).map((row) => {
    const id = row.p.id;
    const inflight = lc.docs.filter((d) => d.status === 'approving' && ['initiation', 'adjust', 'allocate'].includes(d.type) && touches(d, id));
    const blocked: PoolAlert['blocked'] = []; const pending: PoolAlert['pending'] = [];
    lc.runtimes.forEach((rt) => {
      const s = schemes.find((x) => x.id === rt.schemeId);
      if (!s) return;
      if (s.status === 'draft' && !s.change && (s.basic.budgetAmount ?? 0) > row.b.available && findPool(lc, s)?.id === id) blocked.push({ s, need: s.basic.budgetAmount ?? 0 });
      if (rt.poolId === id && rt.targetBudget != null && rt.estimate != null && rt.targetBudget > rt.estimate + rt.reserved) pending.push({ s, need: rt.targetBudget - rt.estimate - rt.reserved });
    });
    return { row, rate: row.b.available / row.b.total, inflight, blocked, pending };
  }).sort((a, b) => a.rate - b.rate);
}

/* ---------- 释放记录 ---------- */
/** 占用释放的四类情形（预算专题访谈口径），另有追回冲销带来的释放与审批退回、撤回的预占释放 */
export const RELEASE_REASONS = ['正常兑现完毕', '零兑现', '超期未兑现', '明确不再兑现', '追回冲销', '退回或撤回'] as const;
export type ReleaseReason = (typeof RELEASE_REASONS)[number];
export interface ReleaseRow { e: Entry; pool: Pool; kind: '占用释放' | '预占释放'; reason: ReleaseReason; amount: number }
export function releaseRows(lc: Pick<LCState, 'entries' | 'pools'>, poolIds: Set<string>): ReleaseRow[] {
  const out: ReleaseRow[] = [];
  lc.entries.forEach((e) => {
    if (!poolIds.has(e.poolId)) return;
    const pool = lc.pools.find((p) => p.id === e.poolId)!;
    if (e.kind === '预占释放') out.push({ e, pool, kind: '预占释放', reason: '退回或撤回', amount: -(e.d.reserved ?? 0) });
    else if ((e.d.released ?? 0) > 0) {
      const reason: ReleaseReason = e.kind === '结余释放' ? (e.note === '零兑现' ? '零兑现' : '正常兑现完毕') : e.kind === '终止释放' ? '明确不再兑现' : e.kind === '追回冲减' ? '追回冲销' : e.kind.includes('超期') ? '超期未兑现' : '明确不再兑现';
      out.push({ e, pool, kind: '占用释放', reason, amount: e.d.released ?? 0 });
    }
  });
  return out.reverse();
}

/** 超期未兑现：方案期间结束超过该天数，仍有未兑现占用且没有在办兑现单 */
export const OVERDUE_DAYS = 60;
export interface OverdueRow { s: Scheme; poolId: string; end: string; days: number; remain: number }
export function overdueSchemes(lc: LCState, schemes: Scheme[], poolIds: Set<string>, today: string): OverdueRow[] {
  return lc.runtimes.flatMap((rt) => {
    const s = schemes.find((x) => x.id === rt.schemeId);
    if (!s || !rt.poolId || !poolIds.has(rt.poolId) || !['approved', 'running', 'settling'].includes(s.status) || !s.basic.periodEnd) return [];
    const days = dayNum(today) - dayNum(s.basic.periodEnd);
    const remain = rt.occupied - rt.settled;
    if (days <= OVERDUE_DAYS || remain <= 0) return [];
    if (lc.docs.some((d) => d.type === 'settle' && d.schemeIds[0] === s.id && ['draft', 'approving'].includes(d.status))) return [];
    return [{ s, poolId: rt.poolId, end: s.basic.periodEnd, days, remain }];
  });
}

/* ---------- 年度 ---------- */
export type YearState = 'closed' | 'current' | 'advance';
export const yearState = (year: number, today: string): YearState => { const y = Number(today.slice(0, 4)); return year < y ? 'closed' : year === y ? 'current' : 'advance'; };

/* ---------- 单据与预算池 ---------- */
/** 与预算池有关的全部单据：在本池记过账，或单据内容指向本池 */
export function poolDocs(lc: Pick<LCState, 'docs' | 'entries'>, poolId: string): Doc[] {
  const ids = new Set(lc.entries.filter((e) => e.poolId === poolId && e.docId).map((e) => e.docId!));
  return lc.docs.filter((d) => ids.has(d.id) || touches(d, poolId) || !!d.payload.accrual?.some((l) => l.poolId === poolId)).sort((a, b) => (b.submittedAt ?? b.createdAt).localeCompare(a.submittedAt ?? a.createdAt));
}
/** 按预算池的业务年度归属，单据和接口可在上一年提前办理。 */
export function poolRecords(lc: LCState, pools: Pool[], user: User) {
  const docIds = new Set(pools.flatMap((p) => poolDocs(lc, p.id).map((d) => d.id)));
  const poolIds = new Set(pools.map((p) => p.id));
  const receiptKeys = new Set(pools.flatMap((p) => [p.orgId, orgName(p.orgId)].map((org) => `${org}｜${p.channel}｜${p.subject}｜${p.year}年度`)));
  const inScope = (i: IfaceLog) => {
    if (i.system !== '预算管理系统') return false;
    if (i.direction === '接收') return i.poolId ? poolIds.has(i.poolId) : receiptKeys.has(i.summary);
    if (i.docId) {
      const doc = lc.docs.find((d) => d.id === i.docId);
      return !!doc && docIds.has(doc.id) && canSeeOrg(user, doc.orgId, doc.channel);
    }
    const batch = lc.batches.find((b) => b.no === i.ref);
    return !!batch && canSeeOrg(user, batch.orgId, batch.channel) && batch.docIds.some((id) => docIds.has(id));
  };
  return {
    docs: lc.docs.filter((d) => docIds.has(d.id) && (d.type === 'adjust' || d.type === 'allocate')),
    sync: lc.ifaces.filter(inScope),
  };
}
/** 子方案的单据链路（按发起时间先后） */
export const schemeChain = (lc: Pick<LCState, 'docs'>, schemeId: string): Doc[] =>
  lc.docs.filter((d) => d.status !== 'voided' && (d.type === 'accrual' || d.type === 'initiation' ? d.schemeIds.includes(schemeId) : d.schemeIds[0] === schemeId)).sort((a, b) => (a.submittedAt ?? a.createdAt).localeCompare(b.submittedAt ?? b.createdAt));

export interface DocEffect { key: string; label: string; poolId?: string; before: number | null; delta: number; after: number | null; state: string }
/** 预算调整单、额度下拨单对各预算池可用余额的影响：办理前可用、本单变动、办理后可用 */
export function docEffects(lc: Pick<LCState, 'entries' | 'pools'>, doc: Doc, poolLabel: (p?: Pool) => string): DocEffect[] {
  const p = doc.payload;
  const dead = ['rejected', 'withdrawn', 'voided'].includes(doc.status);
  const done = doc.status === 'approved';
  const state = dead ? '预占已释放' : done ? '已入账' : doc.status === 'draft' ? '待提交' : '预占中';
  const beforeOf = (poolId?: string): number | null => {
    if (!poolId) return null;
    let avail = 0; let hit: number | null = null;
    for (const e of lc.entries) {
      if (e.poolId !== poolId) continue;
      if (e.docId === doc.id && hit == null) hit = avail;
      avail += (e.d.total ?? 0) - (e.d.reserved ?? 0) - (e.d.occupied ?? 0);
    }
    return hit ?? balanceOf(lc, poolId).available;
  };
  const row = (key: string, poolId: string | undefined, label: string, delta: number, st = state): DocEffect => {
    const before = beforeOf(poolId); const d = dead ? 0 : delta;
    return { key, label, poolId, before, delta: d, after: before == null ? null : before + d, state: st };
  };
  const find = (id?: string) => lc.pools.find((x) => x.id === id);
  if (doc.type === 'allocate') {
    return [row('from', p.poolId, poolLabel(find(p.poolId)), -doc.amount),
      ...(p.lines ?? []).map((l) => row(`to-${l.orgId}`, l.poolId, l.poolId ? poolLabel(find(l.poolId)) : `${orgName(l.orgId)}（审批通过后入账）`, l.amount, dead ? '未入账' : done ? '已入账' : '审批通过后入账'))];
  }
  if (p.adjustKind === '调剂') return [row('from', p.poolId, poolLabel(find(p.poolId)), -doc.amount), row('to', p.toPoolId, poolLabel(find(p.toPoolId)), doc.amount, dead ? '未入账' : done ? '已入账' : '审批通过后入账')];
  if (p.adjustKind === '调减') return [row('pool', p.poolId, poolLabel(find(p.poolId)), doc.amount, dead ? '未入账' : done ? '已入账' : '审批通过后回到可用余额')];
  return [row('pool', p.poolId, poolLabel(find(p.poolId)), -doc.amount)];
}

/** 流水中的经办与说明：对初始化额度统一显示来源系统 */
export const entryBy = (e: Pick<Entry, 'by' | 'kind'>) => (e.kind === '预算划拨' ? '预算管理系统' : e.by);
export const entryNote = (e: Pick<Entry, 'note' | 'kind'>) => (e.kind === '预算划拨' ? '预算管理系统划拨' : e.note ?? '');
