import type { Doc, SettleRow } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { distribute, sumMoney, summarizePayments } from '@/utils/policyPayments';
import { runTrial } from '@/utils/trial';

export function paymentExample(doc: Doc) {
  if (doc.type !== 'settle' || doc.payload.period !== '全期' || doc.status !== 'approved') return;
  if (doc.schemeIds[0] === 'S-HB-01' && doc.no === 'DX2026020002') return 'cumulative';
  if (doc.schemeIds[0] === 'S-HB-02' && doc.no === 'DX2026020003') return 'single';
}

/** 只对原样例的模拟逐人金额补示例保单依据，原单合计、发放批次和审批轨迹不参与修改。 */
export function historicalPolicySample(doc: Doc, rewardName: string): SettleRow[] {
  if (paymentExample(doc) !== 'cumulative' || doc.payload.source !== 'auto') return [];
  return (doc.payload.rows ?? []).filter(r => r.measureUnit === '元' && r.measure > 0).map((row, i) => {
    const weights = distribute(row.measure, [6, 4]);
    const amounts = distribute(row.amount, weights);
    return { ...row, rewardName, policySplit: 'byPerformance' as const, policies: weights.map((measure, j) => ({
      policyNo: `DEMO-HB01-${String(i + 1).padStart(3, '0')}-${j + 1}`, measure, amount: amounts[j],
    })) };
  });
}

/** 用已有奖励项的档表计算演示奖励。人员沿用原单，业绩为人为设置的口径内样本。 */
export function exampleDraft(source: Doc, scheme: Scheme, creator: string): Doc | undefined {
  const kind = paymentExample(source);
  if (!kind) return;
  const reward = scheme.rewards.find(r => r.id === 'r1');
  const people = source.payload.rows?.slice(0, 2);
  if (!reward || people?.length !== 2) return;
  const inputs = kind === 'cumulative' ? [[60000, 40000], [50000, 30000]] : [[100000, 1000000], [250000]];
  const rows: SettleRow[] = [];
  for (const [i, person] of people.entries()) {
    const premiums = inputs[i];
    const values = kind === 'cumulative' ? [sumMoney(premiums)] : premiums;
    const results = values.map(value => runTrial(reward, {
      [kind === 'cumulative' ? 'm:FYP' : 'm:PPREM']: value, 'm:PRE1': 50000, 'm:PRE2': 100000,
    }, { measures: scheme.measures, scheme, reward }, { assumeEligible: true }).final);
    if (results.some(v => v == null)) return;
    const amount = sumMoney(results as number[]);
    const byPolicy = kind === 'cumulative' ? distribute(amount, premiums) : results as number[];
    rows.push({ ...person, rewardName: reward.name, tier: kind === 'cumulative' ? '累计判档' : '逐单判档',
      amount, adjust: 0, policySplit: kind === 'cumulative' ? 'byPerformance' : undefined, reason: undefined, measure: sumMoney(premiums), measureUnit: '元',
      policies: premiums.map((measure, j) => ({
        policyNo: `DEMO-${kind === 'cumulative' ? 'LJ' : 'DJ'}-0${i + 1}0${j + 1}`, measure, amount: byPolicy[j],
      })),
    });
  }
  return { id: source.id + '-practice', no: source.no + '-演示', title: source.title,
    type: 'settle', schemeIds: [...source.schemeIds], orgId: source.orgId, channel: source.channel,
    status: 'draft', createdAt: source.createdAt, createdBy: creator, steps: [], attachments: [], log: [],
    amount: sumMoney(rows.map(r => r.amount)), payload: { period: source.payload.period, source: 'auto',
      rows, ...summarizePayments(rows), pay: 'none', version: source.payload.version },
  };
}
