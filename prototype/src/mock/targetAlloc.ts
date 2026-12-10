/**
 * 主方案目标向子方案分摊（初始数据装载时使用）。
 *   - 保费类目标（元）：主方案目标按各业务推动子方案的预算占比分摊，记为子方案的产出目标；子方案自身的保费目标同步改为分摊数，
 *     同一主方案下各子方案不重复认领全量保费，合计不超过主方案目标。
 *   - 人数类目标：同一主方案下各子方案目标合计超过主方案目标时，按预算占比分摊；未超过的保持原值。
 * 目标名称中的月份、季度随方案名称所载期间改写。
 */
import type { Scheme } from '@/types/scheme';
import type { World } from '@/utils/engine';

type Target = Scheme['basic']['targets'][number];
const totalOf = (t?: Target): number | null => {
  const v = t?.value;
  if (!v) return null;
  if (v.kind === 'single') return v.value ?? null;
  if (v.kind === 'byOrg') { const xs = v.rows.map((r) => r.value); return xs.length && xs.every((x) => x != null) ? (xs as number[]).reduce((a, b) => a + b, 0) : null; }
  return null;
};
/** 把目标改为 total：分机构目标按原比例缩放，各机构取整后合计等于 total */
function setTotal(t: Target, total: number, step: number) {
  const v = t.value;
  if (!v) return;
  if (v.kind === 'single') { v.value = total; return; }
  if (v.kind !== 'byOrg') return;
  const old = v.rows.map((r) => r.value ?? 0); const sum = old.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return;
  const parts = old.map((x) => Math.floor((total * x) / sum / step) * step);
  parts[old.indexOf(Math.max(...old))] += total - parts.reduce((a, b) => a + b, 0);
  v.rows.forEach((r, i) => { r.value = parts[i]; });
}

/** 目标名称随方案期间改写：“1月期交保费”在 10 月方案中为“10月期交保费”，季度方案为“四季度…” */
export function retitleTargets(s: Scheme) {
  const month = /(\d{1,2})月/.exec(s.basic.name)?.[1];
  const quarter = /([一二三四])季度/.exec(s.basic.name)?.[1];
  const prefix = month ? `${month}月` : quarter ? `${quarter}季度` : null;
  if (!prefix) return;
  s.basic.targets.forEach((t) => { if (/^\d{1,2}月/.test(t.label)) t.label = t.label.replace(/^\d{1,2}月/, prefix); });
}

/** 按比例调整子方案目标（except 单位的目标不动） */
export function scaleTargets(s: Scheme, ratio: number, except: string) {
  s.basic.targets.forEach((t) => { const v = totalOf(t); if (t.unit !== except && v != null) setTotal(t, Math.max(1, Math.round(v * ratio)), 1); });
}

export function allocTargets(w: World, masterId: string) {
  const master = w.lc.masters.find((m) => m.id === masterId);
  if (!master) return;
  const kids = w.lc.runtimes.filter((rt) => rt.masterId === masterId).flatMap((rt) => { const s = w.schemes.find((x) => x.id === rt.schemeId); return s ? [{ s, rt, w: Math.max(0, s.basic.budgetAmount ?? rt.estimate ?? 0) }] : []; });
  const share = (list: typeof kids) => { const sum = list.reduce((a, k) => a + k.w, 0); return list.map((k) => (sum > 0 ? k.w / sum : 1 / list.length)); };
  // 保费类
  const money = master.targets.find((t) => t.unit === '元' && (t.value ?? 0) > 0)?.value;
  const bd = kids.filter((k) => k.s.basic.category === 'BD' || k.s.basic.targets[0]?.unit === '元');
  if (money && bd.length) {
    const sh = share(bd);
    bd.forEach((k, i) => {
      const v = Math.floor((money * sh[i]) / 10000) * 10000;
      k.rt.outputTarget = v;
      const t0 = k.s.basic.targets[0];
      if (t0?.unit === '元' && totalOf(t0) != null) setTotal(t0, v, 10000);
    });
  }
  // 人数类：合计超过主方案目标时分摊
  const units = [...new Set(master.targets.filter((t) => t.unit !== '元' && (t.value ?? 0) > 0).map((t) => t.unit))];
  units.forEach((unit) => {
    const cap = Math.max(...master.targets.filter((t) => t.unit === unit).map((t) => t.value ?? 0));
    const list = kids.filter((k) => k.s.basic.targets[0]?.unit === unit && totalOf(k.s.basic.targets[0]) != null);
    const sum = list.reduce((a, k) => a + (totalOf(k.s.basic.targets[0]) ?? 0), 0);
    if (!list.length || sum <= cap) return;
    const sh = share(list);
    const parts = sh.map((x) => Math.floor(cap * x));
    parts[sh.indexOf(Math.max(...sh))] += cap - parts.reduce((a, b) => a + b, 0);
    list.forEach((k, i) => setTotal(k.s.basic.targets[0], parts[i], 1));
  });
}
