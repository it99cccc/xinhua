import type { LCState, Runtime } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { execOf } from './lc';

export function executionRule(lc: Pick<LCState, 'settings'>, rt: Runtime) {
  return { ...lc.settings.alert, ...rt.executionRule };
}
/** ROI here means output/cost; a reviewed baseline is mandatory. */
export function executionRoi(lc: Pick<LCState, 'settings'>, s: Scheme, rt: Runtime, date: string) {
  const e = execOf(s, rt, date), cfg = executionRule(lc, rt);
  const baseline = cfg.roiBaseline;
  const reason = rt.kind === 'ledger' ? '台账登记型不计算投产比' : e.outputUnit !== '元' ? '非金额产出，按单位投入分析' : !baseline || baseline <= 0 ? '尚未确认立项投产比基准' : e.cost <= 0 ? '尚无已发生投入' : '';
  const actual = reason ? null : e.output / e.cost;
  const deviation = actual == null || !baseline ? null : actual / baseline - 1;
  return { baseline, actual, deviation, threshold: cfg.roiThreshold ?? 0.2, reason, version: rt.executionRule?.version ?? 0 };
}
