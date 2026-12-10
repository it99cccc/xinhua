/**
 * 方案评价：目标对照的投产分析、评价等级判定规则、评估底稿文字、主方案汇总。
 * 投入、产出、达成一律取自 utils/lc.ts 的 evalMetrics / execOf（与执行监控、方案档案同源），本文件只做对照、拆解与归集，不另算指标。
 *  - 投产比 = 产出 / 投入，投入强度 = 投入 / 产出，两个字段分开列示；人员类产出只列单位投入（元/人）。
 *  - 实际投入 = 已兑现净额（已兑现毛额 − 已追回）。
 */
import type { Scheme } from '@/types/scheme';
import type { Doc, DocPayload, EvalMetrics, LCState, Master, Runtime } from '@/types/lifecycle';
import { BENCHMARK_MIN, benchReady, evalMetrics, execOf, pct, rng, wan, yuan } from './lc';
import { rewardShape, ruleSpec } from './rewardTiers';
import { settledTiers, settledWinners } from './settleRoster';
import { ANALYSIS_STATUS, facts } from './analysis';
import { trialResult } from './trialDemo';
import { orgName } from '@/mock/library';

export type Rating = NonNullable<DocPayload['rating']>;
export type FollowUp = NonNullable<DocPayload['followUp']>;
export const RATINGS: Rating[] = ['优秀', '良好', '一般', '较差'];
export const RATING_COLOR: Record<string, string> = { 优秀: 'green', 良好: 'blue', 一般: 'gold', 较差: 'red' };
export const FOLLOW_UPS: FollowUp[] = ['续做', '调整', '停止'];
export const FOLLOW_UP_COLOR: Record<string, string> = { 续做: 'green', 调整: 'gold', 停止: 'red' };
const ENDED: Scheme['status'][] = ['settled', 'evaluated', 'terminated'];

/* ---------- 评价等级判定规则 ---------- */
export const RATING_THRESHOLD = { excellent: 1, good: 0.9, fair: 0.75 };
export const RATING_RULES: { rating: Rating; rule: string }[] = [
  { rating: '优秀', rule: `目标达成率不低于 100%，预算执行率不超过 100%，且投产比不低于同类基准（人员类产出为单位投入不高于同类基准；同类已评价方案不足 ${BENCHMARK_MIN} 个时样本不足，不参与判定）` },
  { rating: '良好', rule: '目标达成率不低于 90%；目标达成率已达 100% 但超出预算或效益低于同类基准的，定为良好' },
  { rating: '一般', rule: '目标达成率不低于 75%' },
  { rating: '较差', rule: '目标达成率低于 75%' },
];

const isMoney = (m: EvalMetrics) => m.roiShown ?? m.outputUnit === '元';
/** 效益相对同类基准：金额类比投产比（越高越优），人员类比单位投入（越低越优）；同类样本不足、无同类基准或零投入时为 null（不参与判定） */
export function vsBenchmark(m: EvalMetrics): { better: boolean; gap: number } | null {
  if (!benchReady(m) || m.cost <= 0 || m.output <= 0) return null;
  if (isMoney(m)) return m.benchmarkRoi > 0 ? { better: m.roi >= m.benchmarkRoi, gap: m.roi / m.benchmarkRoi - 1 } : null;
  const uc = m.unitCost ?? m.cost / m.output;
  return m.benchmarkUnitCost ? { better: uc <= m.benchmarkUnitCost, gap: uc / m.benchmarkUnitCost - 1 } : null;
}

export interface RatingBasis { label: string; value: string; pass: boolean | null; note: string }
/** 系统建议等级及依据 */
export function suggestRating(m: EvalMetrics): { rating: Rating | undefined; basis: RatingBasis[]; text: string } {
  const tr = m.targetRate ?? 0;
  const vb = vsBenchmark(m);
  const inBudget = m.budgetRate <= 1;
  const rating = m.targetRate == null ? undefined : tr >= RATING_THRESHOLD.excellent ? (inBudget && (vb?.better ?? true) ? '优秀' : '良好') : tr >= RATING_THRESHOLD.good ? '良好' : tr >= RATING_THRESHOLD.fair ? '一般' : '较差';
  const eff = effOf(m);
  const basis: RatingBasis[] = [
    { label: `${m.targetLabel}达成率`, value: pct(m.targetRate), pass: m.targetRate == null ? null : tr >= RATING_THRESHOLD.excellent, note: m.targetRate == null ? '无量化目标' : tr >= 1 ? '达到目标' : tr >= 0.9 ? '达到 90%，未达目标' : tr >= 0.75 ? '达到 75%，未达 90%' : '低于 75%' },
    { label: '预算执行率', value: pct(m.budgetRate), pass: inBudget, note: inBudget ? '未超出预算' : '超出预算' },
    { label: `${eff.label}相对同类基准`, value: eff.value, pass: vb ? vb.better : null, note: vb ? `${isMoney(m) ? (vb.better ? '不低于' : '低于') : (vb.better ? '不高于' : '高于')}同类基准（${eff.bench}）` : benchNote(m) },
  ];
  const text = !rating ? '无量化目标，请经办人结合实际成效评价。' : rating === '优秀' ? '目标达成、未超预算，效益不低于同类基准' : rating === '良好' ? (tr >= 1 ? `目标已达成，但${!inBudget ? '超出预算' : '效益低于同类基准'}` : '目标达成率在 90% 以上') : rating === '一般' ? '目标达成率在 75% 至 90% 之间' : '目标达成率低于 75%';
  return { rating, basis, text };
}
/** 不与同类基准比较时的说明 */
export const benchNote = (m: EvalMetrics) => (!m.benchmarkN ? '暂无同类已评价方案，不作要求' : !benchReady(m) ? `同类已评价方案 ${m.benchmarkN} 个，样本不足，不参与判定` : '本方案未发生投入，不作比较');
/** 后续同类方案建议的系统默认：优秀、良好续做，一般调整，较差停止 */
export const suggestFollowUp = (rating: Rating | undefined): FollowUp | undefined => (!rating ? undefined : rating === '优秀' || rating === '良好' ? '续做' : rating === '一般' ? '调整' : '停止');

/** 效益指标：金额类为投产比，人员类为单位投入 */
export function effOf(m: EvalMetrics): { label: string; value: string; bench: string; num: number | null } {
  if (isMoney(m)) return { label: '投产比', value: m.cost > 0 ? m.roi.toFixed(2) : '—', bench: benchReady(m) ? m.benchmarkRoi.toFixed(2) : '—', num: m.cost > 0 ? m.roi : null };
  const uc = m.unitCost ?? (m.output > 0 && m.cost > 0 ? m.cost / m.output : null);
  return { label: `单位投入（元/${m.outputUnit}）`, value: uc == null ? '—' : yuan(Math.round(uc)), bench: benchReady(m) && m.benchmarkUnitCost != null ? yuan(Math.round(m.benchmarkUnitCost)) : '—', num: uc };
}
/** 产出、目标值的显示：金额按万元，人员类按整数加单位 */
export const qty = (v: number | null | undefined, unit: string) => (v == null ? '—' : unit === '元' ? `${wan(v)}元` : `${Math.round(v).toLocaleString('zh-CN')} ${unit}`);

/* ---------- 评价指标（未评价方案按当前数据计算，口径与评价单生成时一致） ---------- */
const evalDocOf = (lc: Pick<LCState, 'docs'>, sid: string) => lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === sid && !['rejected', 'withdrawn', 'voided'].includes(d.status));
/** 同类方案：同方案子类且同奖励结构、评价已通过的其他方案；asOf 之后才完成评价的不计入 */
export function peerDocs(lc: Pick<LCState, 'docs'>, schemes: Scheme[], s: Scheme, asOf?: string): Doc[] {
  return lc.docs.filter((d) => d.type === 'evaluate' && d.status === 'approved' && d.schemeIds[0] !== s.id && !!d.payload.metrics && (!asOf || (d.finishedAt ?? '') <= asOf)
    && schemes.some((x) => x.id === d.schemeIds[0] && x.basic.subCategory === s.basic.subCategory && rewardShape(x) === rewardShape(s)));
}
/** 评价单尚未生成时按当前数据计算：获奖人数取已通过兑现单的清单 */
export function liveMetrics(lc: Pick<LCState, 'docs' | 'masters'>, schemes: Scheme[], s: Scheme, rt: Runtime, today: string): EvalMetrics {
  const doc = evalDocOf(lc, s.id);
  if (doc?.payload.metrics) return doc.payload.metrics;
  const m = lc.masters.find((x) => x.id === rt.masterId);
  return evalMetrics(s, rt, today, { masterTargets: m?.targets, peers: peerDocs(lc, schemes, s).map((d) => d.payload.metrics!), winners: settledWinners(lc, s) ?? undefined });
}

/* ---------- 目标对照的投产分析 ---------- */
export interface Factor { name: string; plan: string; actual: string; effect: number }
export interface OrgRow { org: string; targetRate: number | null; input: number; share: number; output: number; eff: number | null; pull: '拉高' | '拉低' | '持平' }
export interface TierRow { key: string; reward: string; tier: string; winners: number; amount: number; share: number; per: number | null; output: number | null }
export interface EvalAnalysis {
  money: boolean;
  /** 立项预算（立项审批批复数）；与现行预算不同时另列现行预算 */
  planBudget: number;
  curBudget: number;
  /** 历史数据试算的预计投入（方案做过试算时有值） */
  trialCost: number | null;
  cost: number;
  planPeople: number; planWinners: number; planPer: number;
  people: number; winners: number; per: number | null;
  planOutput: number | null;
  /** 立项预期效益：金额类 = 产出目标 / 立项预算；人员类 = 立项预算 / 产出目标 */
  planEff: number | null;
  eff: number | null;
  costFactors: Factor[];
  outputFactors: Factor[];
  /** 归因结论 */
  attribution: string;
  master?: { name: string; id: string; targets: Master['targets'] };
  peers: { doc: Doc; scheme?: Scheme; m: EvalMetrics }[];
  orgs: OrgRow[];
  tiers: TierRow[];
}

const signed = (v: number, unit: string) => `${v > 0 ? '多' : '少'} ${qty(Math.abs(v), unit)}`;
export function evalAnalysis(lc: Pick<LCState, 'docs' | 'masters' | 'runtimes' | 'entries'>, schemes: Scheme[], s: Scheme, rt: Runtime, m: EvalMetrics, today: string, asOf?: string): EvalAnalysis {
  const money = isMoney(m);
  const r = rng(`${s.id}-plan`);
  const planBudget = rt.origEstimate ?? rt.estimate ?? m.estimate;
  const cost = m.cost;
  // 立项测算的参与人数、获奖面：立项预算 = 预计获奖人数 × 预计人均奖励
  const planPeople = Math.max(1, Math.round(m.people * (0.94 + r() * 0.14)));
  const planWinners = Math.max(1, Math.round(planPeople * (0.62 + r() * 0.2)));
  const planRate = planWinners / planPeople;
  const planPer = planBudget / planWinners;
  const people = m.people, winners = m.reach;
  const per = winners > 0 ? cost / winners : null;
  const e1 = Math.round((people - planPeople) * planRate * planPer);
  const e2 = Math.round(people * ((people ? winners / people : 0) - planRate) * planPer);
  const e3 = cost - planBudget - e1 - e2;
  const costFactors: Factor[] = [
    { name: '参与面', plan: `${planPeople.toLocaleString('zh-CN')} 人`, actual: `${people.toLocaleString('zh-CN')} 人`, effect: e1 },
    { name: '获奖面', plan: pct(planRate), actual: pct(people ? winners / people : null), effect: e2 },
    { name: '人均奖励', plan: `${yuan(Math.round(planPer))} 元`, actual: per == null ? '—' : `${yuan(Math.round(per))} 元`, effect: e3 },
  ];
  const planOutput = m.outputTarget ?? m.target;
  const outputFactors: Factor[] = [];
  if (planOutput) {
    const planOutPer = planOutput / planWinners;
    const o1 = Math.round((winners - planWinners) * planOutPer);
    const o2 = m.output - planOutput - o1;
    const perText = (v: number | null) => (v == null ? '—' : money ? `${wan(v)}元` : `${v.toFixed(2)} ${m.outputUnit}`);
    outputFactors.push(
      { name: '获奖人数', plan: `${planWinners.toLocaleString('zh-CN')} 人`, actual: `${winners.toLocaleString('zh-CN')} 人`, effect: o1 },
      { name: `每名获奖人员对应${m.outputLabel}`, plan: perText(planOutPer), actual: perText(winners > 0 ? m.output / winners : null), effect: o2 },
    );
  }
  const planEff = planOutput && planBudget > 0 ? (money ? planOutput / planBudget : planBudget / planOutput) : null;
  const eff = effOf(m).num;
  // 归因结论：投入、产出各取影响最大的因素
  const top = (fs: Factor[]) => fs.slice().sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect))[0];
  const dir = (f: Factor, up: string, down: string) => (f.effect >= 0 ? up : down);
  const parts: string[] = [];
  if (cost <= 0) parts.push('方案未发生兑现，实际投入为 0');
  else {
    const f = top(costFactors); const d = cost - planBudget;
    parts.push(Math.abs(d) < planBudget * 0.005 ? '实际投入与立项预算基本持平' : `实际投入较立项预算${signed(d, '元')}，主要来自${f.name}${dir(f, '高于', '低于')}立项测算（影响 ${f.effect >= 0 ? '+' : '−'}${wan(Math.abs(f.effect))}元）`);
  }
  if (planOutput && outputFactors.length) {
    const f = top(outputFactors); const d = m.output - planOutput;
    parts.push(d === 0 ? `${m.outputLabel}与目标持平` : `${m.outputLabel}较目标${signed(d, m.outputUnit)}，主要来自${f.name}${dir(f, '高于', '低于')}立项测算`);
  }
  if (planEff != null && eff != null) {
    const better = money ? eff >= planEff : eff <= planEff;
    parts.push(money ? `实际投产比 ${eff.toFixed(2)}，${better ? '不低于' : '低于'}立项预期 ${planEff.toFixed(2)}` : `实际单位投入 ${yuan(Math.round(eff))} 元/${m.outputUnit}，${better ? '不高于' : '高于'}立项预期 ${yuan(Math.round(planEff))} 元/${m.outputUnit}`);
  }
  const master = lc.masters.find((x) => x.id === rt.masterId);
  const peers = peerDocs(lc, schemes, s, asOf).map((doc) => ({ doc, scheme: schemes.find((x) => x.id === doc.schemeIds[0]), m: doc.payload.metrics! }));

  // 按机构：投入、产出取“方案成效”同一份分摊结果（各机构合计等于方案数），达成率取执行监控的机构达成
  const e = execOf(s, rt, today, master?.targets);
  const fs = facts(lc, [s], today);
  const sumIn = fs.reduce((a, f) => a + f.input, 0), sumOut = fs.reduce((a, f) => a + f.output, 0);
  const overall = sumIn > 0 && sumOut > 0 ? (money ? sumOut / sumIn : sumIn / sumOut) : null;
  const orgs: OrgRow[] = fs.map((f) => {
    const name = orgName(f.org);
    const bo = e.byOrg.find((x) => x.org === name);
    const ef = f.input > 0 && f.output > 0 ? (money ? f.output / f.input : f.input / f.output) : null;
    const rel = ef != null && overall ? ef / overall - 1 : 0;
    const good = money ? rel : -rel;
    return { org: name, targetRate: bo && bo.target ? bo.actual / bo.target : fs.length === 1 ? m.targetRate : null, input: f.input, share: sumIn > 0 ? f.input / sumIn : 0, output: f.output, eff: ef, pull: good > 0.1 ? '拉高' : good < -0.1 ? '拉低' : '持平' };
  });

  // 按奖励项与档位：直接由已通过兑现单的清单汇总（人数、金额与兑现单一致）；发生追回的在末行列示，合计等于实际投入
  const st = settledTiers(lc, s);
  const spec = ruleSpec(s);
  const tierName = (label: string) => { const n = spec.tiers.find((x) => x.label === label)?.name; return n ? `${label}　${n}` : label; };
  const rewardName = st?.reward || (rt.kind === 'ledger' ? rt.ledger?.item : s.rewards[0]?.name) || '全部奖励';
  const tiers: TierRow[] = (st?.tiers ?? []).map((x, k) => ({ key: `t-${k}`, reward: rewardName, tier: tierName(x.tier), winners: x.winners, amount: x.amount, share: cost > 0 ? x.amount / cost : 0, per: x.winners > 0 ? x.amount / x.winners : null, output: k === 0 ? m.output : null }));
  if (st && (m.clawed ?? 0) > 0) tiers.push({ key: 't-claw', reward: rewardName, tier: '追回冲销', winners: 0, amount: -(m.clawed ?? 0), share: cost > 0 ? -(m.clawed ?? 0) / cost : 0, per: null, output: null });

  return { money, planBudget, curBudget: m.estimate, trialCost: s.trialBasis ? trialResult(s, s.trialBasis).total : null, cost, planPeople, planWinners, planPer, people, winners, per, planOutput, planEff, eff,
    costFactors, outputFactors, attribution: `${parts.join('；')}。`, master: master ? { name: master.name, id: master.id, targets: master.targets } : undefined, peers, orgs, tiers };
}

/* ---------- 评估底稿文字（系统生成，渠道补充） ---------- */
export function draftText(a: EvalAnalysis, m: EvalMetrics): { conclusion: string; problems: string; suggestion: string } {
  const eff = effOf(m);
  const vb = vsBenchmark(m);
  const tr = m.targetRate ?? 0;
  const best = a.orgs.filter((o) => o.pull === '拉高').sort((x, y) => (y.targetRate ?? 0) - (x.targetRate ?? 0)).slice(0, 2).map((o) => o.org);
  const weak = a.orgs.filter((o) => o.pull === '拉低').slice(0, 3).map((o) => o.org);
  const conclusion = [
    m.targetRate == null ? '无量化目标，本期成效须结合实际产出评价' : `${m.targetLabel}目标 ${qty(m.target, targetUnitOf(m))}，实际 ${qty(m.actual, targetUnitOf(m))}，目标达成率 ${pct(m.targetRate)}`,
    `实际投入（已兑现净额）${wan(m.cost)}元，预算执行率 ${pct(m.budgetRate)}`,
    m.cost > 0 ? `${a.money ? '投产比' : '单位投入'} ${eff.value}${a.money ? '' : ` 元/${m.outputUnit}`}${a.planEff != null ? `，立项预期 ${a.money ? a.planEff.toFixed(2) : yuan(Math.round(a.planEff))}` : ''}${vb ? `，同类基准 ${eff.bench}` : ''}` : '',
    best.length ? `${best.join('、')}达成与效益高于方案整体` : '',
  ].filter(Boolean).join('；') + '。';
  const ps: string[] = [];
  if (m.targetRate != null && tr < 1) ps.push(`${m.targetLabel}未达目标，差 ${qty((m.target ?? 0) - (m.actual ?? 0), targetUnitOf(m))}`);
  const neg = a.outputFactors.slice().sort((x, y) => x.effect - y.effect)[0];
  if (neg && neg.effect < 0) ps.push(`${neg.name}低于立项测算（立项 ${neg.plan}，实际 ${neg.actual}）`);
  if (m.budgetRate > 1) ps.push(`实际投入超出预算 ${pct(m.budgetRate - 1)}`);
  else if (m.budgetRate < 0.7 && m.cost > 0) ps.push(`预算执行率仅 ${pct(m.budgetRate)}，立项测算偏宽`);
  if (vb && !vb.better) ps.push(`${eff.label.replace(/（.*$/, '')}${a.money ? '低于' : '高于'}同类基准 ${pct(Math.abs(vb.gap))}`);
  if (weak.length) ps.push(`${weak.join('、')}效益低于方案整体`);
  if ((m.clawed ?? 0) > 0) ps.push(`发生追回 ${wan(m.clawed)}元，占已兑现毛额 ${pct((m.clawed ?? 0) / (m.gross || 1))}`);
  const ranked = a.tiers.filter((x) => /^第 \d+ 档/.test(x.tier));
  const top = ranked.length > 1 ? ranked[ranked.length - 1] : undefined;
  if (top && a.winners > 0 && top.winners / a.winners < 0.05) ps.push(`最高档获奖人数仅占 ${pct(top.winners / a.winners)}，档位门槛偏高`);
  const sys = suggestRating(m).rating;
  const fu = suggestFollowUp(sys);
  const suggestion = !fu ? '请结合本期产出和执行情况填写后续建议。' : fu === '续做' ? `建议续做。保留现有奖励结构${weak.length ? `，对${weak.join('、')}加强过程督导` : ''}${tr < 1 ? '，目标值按本期实际达成水平重新核定' : ''}。`
    : fu === '调整' ? `建议调整后再做。${neg && neg.effect < 0 ? `重点针对${neg.name}偏低调整档位门槛或奖励标准` : '重新核定目标值与预算'}${weak.length ? `；${weak.join('、')}单独分析原因` : ''}。`
      : '建议停止同类方案，目标达成与投入不匹配；如确需延续，应重新立项测算。';
  return { conclusion, problems: ps.length ? `${ps.join('；')}。` : '未发现明显问题。', suggestion };
}
const targetUnitOf = (m: EvalMetrics) => (m.targetLabel === m.outputLabel ? m.outputUnit : m.outputUnit === '元' ? '人' : m.outputUnit);

/* ---------- 主方案汇总 ---------- */
export interface MasterRow {
  master: Master;
  kids: { s: Scheme; rt: Runtime; doc?: Doc; m: EvalMetrics; ended: boolean }[];
  need: number; done: number;
  budget: number; cost: number;
  targets: { label: string; unit: string; value: number | null; actual: number | null; rate: number | null }[];
  ratings: Record<string, number>;
  followUps: Record<string, number>;
  summary: string;
}
export function masterSummary(lc: Pick<LCState, 'docs' | 'masters' | 'runtimes'>, all: Scheme[], visible: Scheme[], today: string): MasterRow[] {
  return lc.masters.flatMap((master) => {
    const kids = lc.runtimes.filter((rt) => rt.masterId === master.id).flatMap((rt) => {
      const s = visible.find((x) => x.id === rt.schemeId);
      if (!s || !ANALYSIS_STATUS.includes(s.status) || s.status === 'approved') return [];
      const doc = evalDocOf(lc, s.id);
      return [{ s, rt, doc, m: liveMetrics(lc, all, s, rt, today), ended: ENDED.includes(s.status) }];
    });
    if (!kids.length) return [];
    const approved = kids.filter((k) => k.doc?.status === 'approved');
    const budget = kids.reduce((a, k) => a + (k.rt.origEstimate ?? k.rt.estimate ?? 0), 0);
    const cost = kids.reduce((a, k) => a + k.rt.settled, 0);
    // 总目标达成进度：各子方案分目标达成率按立项预算加权
    const wsum = kids.reduce((a, k) => a + (k.m.targetRate != null ? k.m.estimate : 0), 0);
    const rate = wsum > 0 ? kids.reduce((a, k) => a + (k.m.targetRate ?? 0) * (k.m.targetRate != null ? k.m.estimate : 0), 0) / wsum : null;
    const targets = master.targets.map((t) => ({ label: t.label, unit: t.unit, value: t.value, actual: t.value != null && rate != null ? Math.round((t.value * rate) / (t.unit === '元' ? 100 : 1)) * (t.unit === '元' ? 100 : 1) : null, rate })).map((x) => ({ ...x, rate: x.actual != null && x.value ? x.actual / x.value : x.rate }));
    const count = (xs: (string | undefined)[]) => xs.reduce<Record<string, number>>((a, x) => { if (x) a[x] = (a[x] ?? 0) + 1; return a; }, {});
    const ratings = count(approved.map((k) => k.doc!.payload.rating));
    const followUps = count(approved.map((k) => k.doc!.payload.followUp ?? suggestFollowUp(k.doc!.payload.rating)));
    const ranked = kids.filter((k) => k.m.targetRate != null).sort((x, y) => (y.m.targetRate ?? 0) - (x.m.targetRate ?? 0));
    const need = kids.filter((k) => k.ended).length;
    const summary = [
      `${kids.length} 个子方案，已评价 ${approved.length} 个${need > approved.length ? `，待完成评价 ${need - approved.length} 个` : ''}`,
      budget > 0 ? `实际投入 ${wan(cost)}元，占立项预算 ${pct(cost / budget)}` : '',
      ranked.length > 1 ? `「${ranked[0].s.basic.name}」目标达成率最高（${pct(ranked[0].m.targetRate)}），「${ranked[ranked.length - 1].s.basic.name}」最低（${pct(ranked[ranked.length - 1].m.targetRate)}）` : ranked.length ? `目标达成率 ${pct(ranked[0].m.targetRate)}` : '',
    ].filter(Boolean).join('；') + '。';
    return [{ master, kids, need, done: approved.length, budget, cost, targets, ratings, followUps, summary }];
  });
}
