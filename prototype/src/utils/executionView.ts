import type { LCState, Runtime, User } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { facts, scopeFacts } from './analysis';
import { boardOf } from './monitor';
import { inOrg, orgLevel } from './lc';

export function executionDate(value: string | null, today: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value && value <= today ? value : today;
}
export function executionAt(lc: LCState, date: string, today: string): LCState {
  if (date >= today) return lc;
  const entries = lc.entries.filter(e => e.time.slice(0, 10) <= date);
  const runtimes = lc.runtimes.filter(rt => rt.versions.some(v => v.effective.slice(0, 10) <= date)).map(rt => {
    const rows = entries.filter(e => e.schemeId === rt.schemeId);
    const sum = (key: 'occupied' | 'settled' | 'accrued' | 'released' | 'reserved') => Math.round(rows.reduce((v, e) => v + (e.d[key] ?? 0), 0) * 100) / 100;
    const executionRule = [...(rt.ruleHistory ?? []), ...(rt.executionRule ? [rt.executionRule] : [])].filter(r => r.effectiveAt.slice(0, 10) <= date).sort((a, b) => b.version - a.version)[0];
    return { ...rt, executionRule, occupied: sum('occupied'), settled: sum('settled'), accrued: sum('accrued'), released: sum('released'), reserved: sum('reserved'), estimate: sum('occupied') + sum('released'), events: rt.events.filter(e => e.time.slice(0, 10) <= date), versions: rt.versions.filter(v => v.effective.slice(0, 10) <= date) };
  });
  return { ...lc, entries, runtimes, docs: lc.docs.filter(d => d.createdAt.slice(0, 10) <= date) };
}
export function executionScheme(s: Scheme, schemes: Scheme[], rt?: Runtime): Scheme {
  const version = rt && [...rt.versions].sort((a, b) => b.version - a.version)[0];
  const snapshot = version?.snapshotId && schemes.find(x => x.id === version.snapshotId);
  return snapshot ? { ...snapshot, id: s.id, status: s.status } : s;
}
export function executionBoard(lc: LCState, s: Scheme, rt: Runtime, date: string, user: User, org?: string) {
  const board = boardOf(lc, s, rt, date);
  const selected = org || (orgLevel(user.orgId) === '中支' ? user.orgId : undefined);
  const f = scopeFacts(facts(lc, [s], date), user).filter(f => !selected || inOrg(selected, f.org));
  const sum = (key: 'estimate' | 'occupied' | 'settled' | 'due') => Math.round(f.reduce((v, x) => v + x[key], 0) * 100) / 100;
  const allowed = new Set(f.map(f => f.org));
  const scoped = !!selected && orgLevel(selected) === '中支' || orgLevel(user.orgId) === '中支';
  if (!scoped) return { board, runtime: rt, scoped: false, empty: !f.length };
  board.orgs = board.orgs.filter(o => allowed.has(o.key));
  board.near = board.near.filter(n => board.orgs.some(o => o.name === n.org));
  const target = board.orgs.reduce((v, o) => v + o.target, 0), actual = board.orgs.reduce((v, o) => v + o.actual, 0);
  board.e = { ...board.e, cost: sum('due'), costRate: sum('estimate') ? sum('due') / sum('estimate') : 0, target, actual, targetRate: target ? actual / target : null, people: board.orgs.reduce((v, o) => v + o.people, 0), reach: board.orgs.reduce((v, o) => v + o.reach, 0) };
  // Forecasts and tier allocation are scheme-level only; do not display them as scoped results.
  board.segs = []; board.tiers = []; board.full = 0; board.over = 0;
  return { board, runtime: { ...rt, estimate: sum('estimate'), occupied: sum('occupied'), settled: sum('settled'), accrued: rt.accrued }, scoped: true, empty: !f.length };
}
