/**
 * 历史数据试算的结果（演示环境）：按方案、历史业绩区间与试算调整生成一份固定的测算结果，
 * 同一方案、同一区间、同一调整得到的结果不变。正式环境由历史业务数据按方案规则计算。
 */
import type { Scheme } from '@/types/scheme';
import { branchOf, dayNum, personName, rng, scopeOrgs } from './lc';

export interface TrialResult {
  participants: number; winners: number; total: number; premium: number; rate: number; budgetGap: number | null;
  /** 试算调整带来的金额变化：不做调整时取不到的历史业绩所对应的奖励 */
  adjustGain: number;
  rewards: { id: string; name: string; winners: number; amount: number; share: number }[];
  orgs: { org: string; participants: number; winners: number; amount: number; premium: number; rate: number }[];
  details: { id: string; agentCode: string; name: string; org: string; reward: string; measure: number; amount: number }[];
}

const round100 = (v: number) => Math.round(v / 100) * 100;
/** 按权重把整数拆开，合计不变 */
function split(total: number, weights: number[], unit = 1): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let left = total;
  return weights.map((w, i) => { const v = i === weights.length - 1 ? left : Math.round((total * w) / sum / unit) * unit; left -= v; return v; });
}

export function trialResult(scheme: Scheme, basis: NonNullable<Scheme['trialBasis']>): TrialResult {
  const adjustments = basis.adjustments ?? [];
  const r = rng(`${scheme.id}|${basis.start}|${basis.end}|trial`);
  const span = Math.max(1, dayNum(basis.end) - dayNum(basis.start) + 1);
  const own = scheme.basic.periodStart && scheme.basic.periodEnd ? Math.max(1, dayNum(scheme.basic.periodEnd) - dayNum(scheme.basic.periodStart) + 1) : span;
  const base = (scheme.basic.budgetAmount ?? 500000) * Math.min(1.5, Math.max(0.2, span / own));
  const plain = round100(base * (0.78 + r() * 0.3));
  const ra = rng(`${scheme.id}|${adjustments.map((x) => x.current + x.history).join('|')}|adjust`);
  const adjustGain = adjustments.length ? round100(plain * adjustments.reduce((a) => a + 0.03 + ra() * 0.05, 0)) : 0;
  const total = plain + adjustGain;
  const isOrg = scheme.participants.objectType === 'org';
  const participants = isOrg ? 12 + Math.floor(r() * 40) : 180 + Math.floor(r() * 700);
  const winners = Math.max(1, Math.round(participants * (0.18 + r() * 0.27)));
  const premium = round100(total * (9 + r() * 5));

  const list = scheme.rewards.length ? scheme.rewards : [{ id: 'all', name: '全部奖励' }];
  const weights = list.map(() => 0.4 + r());
  const amounts = split(total, weights, 100);
  const rewards = list.map((reward, i) => ({ id: reward.id, name: reward.name, winners: Math.max(1, Math.round(winners * (0.35 + r() * 0.6))), amount: amounts[i], share: total ? amounts[i] / total : 0 }));

  const names = scopeOrgs(scheme);
  const ow = names.map(() => 0.5 + r());
  const oAmount = split(total, ow, 100); const oPart = split(participants, ow); const oWin = split(winners, ow); const oPrem = split(premium, ow.map((w) => w * (0.85 + r() * 0.3)), 100);
  const orgs = names.map((org, i) => ({ org, participants: Math.max(1, oPart[i]), winners: Math.max(0, oWin[i]), amount: oAmount[i], premium: oPrem[i], rate: oPrem[i] ? oAmount[i] / oPrem[i] : 0 }));

  const n = Math.min(40, winners);
  const avg = total / Math.max(1, winners);
  const details = Array.from({ length: n }, (_, i) => {
    const amount = round100(avg * (2.8 - (2.2 * i) / n) * (0.9 + r() * 0.2));
    return { id: `t${i + 1}`, agentCode: `${branchOf(scheme.basic.orgId)}${String(100000 + Math.floor(r() * 899999))}`, name: isOrg ? names[i % names.length] : personName(r), org: names[Math.floor(r() * names.length)],
      reward: list[Math.floor(r() * list.length)].name, measure: round100(amount * (8 + r() * 5)), amount };
  });
  return { participants, winners, total, premium, rate: premium ? total / premium : 0, budgetGap: scheme.basic.budgetAmount != null ? total - scheme.basic.budgetAmount : null, adjustGain, rewards, orgs, details };
}
