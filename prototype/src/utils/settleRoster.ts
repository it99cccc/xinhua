/**
 * 兑现单的全量人员清单，以及由已通过兑现单清单汇总出的获奖人数、档位分布。
 * 兑现单逐人保存金额靠前的人员与有调整的人员，其余人员按同一名单生成规则（utils/lc.ts 的 scaledRoster）重算，
 * 合计与单据的机构汇总一致。方案评价的获奖人数、档位分布、人均奖励只取这里的汇总，不另行生成。
 */
import type { Doc, LCState, SettleRow } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { scaledRoster } from './lc';
import { sumMoney } from './policyPayments';
import { tierNames } from './rewardTiers';

export interface ViewRow extends SettleRow { /** 尚未逐人保存在单据上的人员（按名单生成规则重算） */ derived?: boolean }
export interface Roster { rows: ViewRow[]; /** 无法逐人列示的部分（只登记了清单合计，或历史单据的逐人金额与机构汇总不一致） */ residual?: { people: number; amount: number } }

const cents = (n: number) => Math.round(n * 100);

export function docRoster(doc: Doc, s?: Scheme): Roster {
  const p = doc.payload; const stored: ViewRow[] = p.rows ?? [];
  const orgRows = p.orgRows ?? [];
  if (doc.type !== 'settle') return { rows: [] };
  const orgTotal = sumMoney(orgRows.map((o) => o.amount));
  const lump = (): Roster => {
    const amount = sumMoney([orgTotal, ...stored.map((r) => -r.amount)]);
    const people = Math.max(0, (p.people ?? 0) - stored.length);
    return amount || people ? { rows: stored, residual: { people, amount } } : { rows: stored };
  };
  if (p.source === 'import' || !s) {
    if (stored.length || !orgRows.length) return { rows: stored };
    return { rows: [], residual: { people: p.people ?? 0, amount: orgTotal } };
  }
  if (!p.period) return lump();
  const full = scaledRoster(s, p.period, p.scale?.raw ?? orgTotal, p.scale).rows;
  // 单据逐人保存的人员须与名单一致（方案规则在清单生成后变化的历史单据，只列示已保存人员，其余按合计列示）
  const byId = new Map(stored.map((r) => [r.id, r]));
  const same = cents(sumMoney(full.map((r) => r.amount))) === cents(orgTotal)
    && stored.every((r) => { const f = full[Number(r.id.slice(1)) - 1]; return /^r\d+$/.test(r.id) && !!f && f.agentCode === r.agentCode && cents(f.amount) === cents(r.amount); });
  if (!same) return lump();
  return { rows: full.map((f) => byId.get(f.id) ?? { ...f, derived: true }) };
}

const SETTLED = (d: Doc, sid: string) => d.type === 'settle' && d.schemeIds[0] === sid && d.status === 'approved';
/** 方案已通过兑现单的清单 */
export function settledRosters(lc: Pick<LCState, 'docs'>, s: Scheme): { doc: Doc; roster: Roster }[] {
  return lc.docs.filter((d) => SETTLED(d, s.id)).map((doc) => ({ doc, roster: docRoster(doc, s) }));
}
const net = (r: SettleRow) => sumMoney([r.amount, r.adjust]);

/** 获奖人数：已通过兑现单清单中应兑金额大于 0 的人员，同一人员在多个期次只计一次；尚无已通过兑现单时为 null */
export function settledWinners(lc: Pick<LCState, 'docs'>, s: Scheme): number | null {
  const list = settledRosters(lc, s);
  if (!list.length) return null;
  const codes = new Set<string>(); let extra = 0;
  list.forEach(({ roster }) => { roster.rows.forEach((r) => { if (net(r) > 0) codes.add(r.agentCode); }); extra += roster.residual?.people ?? 0; });
  return codes.size + extra;
}

export interface TierSum { tier: string; winners: number; amount: number }
/**
 * 档位分布：按已通过兑现单的清单汇总。同一人员多期获奖的，人数计入其最高档位，金额按各期所在档位累计。
 * 档位名称与顺序取自子方案奖励标准；未逐人列示的部分计入“未逐人列示”。
 */
export function settledTiers(lc: Pick<LCState, 'docs'>, s: Scheme): { reward: string; tiers: TierSum[]; winners: number; amount: number } | null {
  const list = settledRosters(lc, s);
  if (!list.length) return null;
  const imported = list.some((x) => x.doc.payload.source === 'import');
  const names = imported ? [] : tierNames(s);
  const idx = (t: string) => { let i = names.indexOf(t); if (i < 0) { names.push(t); i = names.length - 1; } return i; };
  const amount: number[] = []; const best = new Map<string, number>();
  let restPeople = 0, restAmount = 0;
  list.forEach(({ roster }) => {
    roster.rows.forEach((r) => {
      const v = net(r); if (!(v > 0)) return;
      const i = idx(r.tier || r.rewardName || '统一标准');
      amount[i] = sumMoney([amount[i] ?? 0, v]);
      best.set(r.agentCode, Math.max(best.get(r.agentCode) ?? -1, i));
    });
    restPeople += roster.residual?.people ?? 0; restAmount = sumMoney([restAmount, roster.residual?.amount ?? 0]);
  });
  const count = names.map(() => 0);
  best.forEach((i) => { count[i] += 1; });
  const tiers: TierSum[] = names.map((tier, i) => ({ tier, winners: count[i], amount: amount[i] ?? 0 }));
  if (restPeople || restAmount) tiers.push({ tier: '未逐人列示', winners: restPeople, amount: restAmount });
  return { reward: s.rewards[0]?.name ?? '', tiers, winners: best.size + restPeople, amount: sumMoney(tiers.map((t) => t.amount)) };
}
