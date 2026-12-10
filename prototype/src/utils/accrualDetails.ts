import type { Doc, LCState } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { costAt, settleRoster, versionAt } from './lc';
import { split } from './analysis';
import { orgName } from '@/mock/library';
import { cutSum } from './engine';

/** Persist the calculation snapshot once. Later adjustments only redistribute its amount. */
export function captureAccrualDetails(lc: LCState, schemes: Scheme[], doc: Doc) {
  const cutoff = doc.payload.accrualCutoff!;
  doc.payload.accrualSnapshots = [];
  doc.payload.accrualDetails = [];
  for (const l of doc.payload.accrual ?? []) {
    const current = schemes.find(x => x.id === l.schemeId)!, rt = lc.runtimes.find(x => x.schemeId === l.schemeId)!;
    const v = versionAt(rt, cutoff), snapshot = schemes.find(x => x.id === v?.snapshotId);
    const s = snapshot ? { ...snapshot, id: current.id } : current;
    const due = Math.max(l.settledAt ?? 0, costAt(s, rt, cutoff) - rt.clawed - cutSum(lc, current.id)), version = v?.version ?? s.version;
    doc.payload.accrualSnapshots.push({ schemeId: current.id, version, cutoff, due, occupied: rt.occupied, settled: rt.settled, previous: rt.accrued, uncovered: Math.max(0, due - rt.settled - l.final) });
    const roster = rt.kind === 'rule' && due > 0 ? settleRoster(s, '预提累计', due).rows : [];
    const source = roster.flatMap(r => r.policies?.length ? r.policies.map(p => ({ agentCode: r.agentCode, name: r.name, org: r.org, item: r.rewardName ?? s.rewards[0]?.name ?? '奖励事项', businessNo: p.policyNo, due: p.amount, source: '规则测算明细' })) : [{ agentCode: r.agentCode, name: r.name, org: r.org, item: r.rewardName ?? s.rewards[0]?.name ?? '奖励事项', businessNo: `EV-${s.id}-${r.id}`, due: r.amount, source: '业务事项测算（非保单）' }]);
    if (!source.length) source.push({ agentCode: '机构奖励', name: orgName(s.basic.orgId), org: orgName(s.basic.orgId), item: rt.ledger?.item ?? '机构事项', businessNo: `EV-${s.id}`, due, source: '机构事项测算（非个人保单）' });
    const weights = source.map(r => r.due), amounts = split(l.final, weights), paid = split(rt.settled, weights), dues = split(due, weights);
    source.forEach((r, i) => doc.payload.accrualDetails!.push({ ...r, id: `${current.id}-${i}`, schemeId: current.id, version, due: dues[i], settled: paid[i], amount: amounts[i] }));
  }
}
export function reconcileAccrualDetails(doc: Doc, lc?: LCState) {
  for (const l of doc.payload.accrual ?? []) {
    const rows = doc.payload.accrualDetails?.filter(x => x.schemeId === l.schemeId) ?? [];
    const amounts = split(l.final, rows.map(r => r.due));
    const rt = lc?.runtimes.find(r => r.schemeId === l.schemeId);
    const paid = rt && split(rt.settled, rows.map(r => r.due));
    rows.forEach((r, i) => { r.amount = amounts[i]; if (paid) r.settled = paid[i]; });
  }
}
