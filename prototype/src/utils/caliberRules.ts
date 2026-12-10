/**
 * 折算与去重的统一写法（指标口径、方案保单范围、奖励项统计明细处理共用同一套选项与文字）。
 *   折算：满足【保单条件】的，按【比例】计入；条件为空的一条表示“其余按 X% 计入”。
 *   去重：按【谁】去重、在【什么范围内】、保留【哪条】。文字说明由规则生成，不手工填写。
 */
import type { Condition, DedupeRule, IndicatorConversion } from '@/types/scheme';
import { conditionValueProblem } from './conditions';
import { conditionText } from './describe';

/* ---------------- 去重 ---------------- */
export const DEDUPE_KEYS = ['同一客户', '同一投保人', '同一被保险人', '同一投保人且同一被保险人', '同一保单'];
export const DEDUPE_SCOPES: { value: DedupeRule['scope']; label: string }[] = [
  { value: 'perObject', label: '每个统计对象内' }, { value: 'all', label: '统计期间内跨统计对象' },
];
export const DEDUPE_KEEPS: { value: DedupeRule['keep']; label: string }[] = [
  { value: 'first', label: '最早一条' }, { value: 'last', label: '最晚一条' }, { value: 'max', label: '金额最高一条' },
];
export const DEDUPE_PRESETS: { label: string; rule: DedupeRule }[] = [
  { label: '同一客户只计 1 次', rule: { key: '同一客户', scope: 'perObject', keep: 'first' } },
  { label: '同投保人、同被保险人多件只计最高 1 件', rule: { key: '同一投保人且同一被保险人', scope: 'perObject', keep: 'max' } },
  { label: '同一保单只计 1 次', rule: { key: '同一保单', scope: 'all', keep: 'first' } },
];
export const dedupeReady = (r: DedupeRule | undefined): r is DedupeRule => !!r && !!r.key.trim();
export function dedupeText(r: DedupeRule): string {
  const scope = DEDUPE_SCOPES.find((x) => x.value === r.scope)?.label ?? '';
  const keep = DEDUPE_KEEPS.find((x) => x.value === r.keep)?.label ?? '';
  return `${scope}，${r.key.trim()}只计 1 次，保留${keep}`;
}

/* ---------------- 折算 ---------------- */
/** 常用的折算依据：险种、险种类型、缴费年期、产品、主附险 */
export const CONV_COMMON = ['D04-03', 'D04-06', 'D04-30', 'D04-02', 'D04-28'];
type Conv = { condition: Condition[]; factor: number; label: string };
const filledCond = (c: Condition) => c.field.kind === 'dimension' && !!c.field.dimensionId && !conditionValueProblem(c);
/** “其余按 X% 计入”：条件为空的一条 */
export const isRestConv = (c: Pick<Conv, 'condition'>) => c.condition.length === 0;
export const convReady = (c: Pick<Conv, 'condition'>) => isRestConv(c) || c.condition.every(filledCond);
export const pctOf = (factor: number) => Math.round(factor * 1000) / 10;
export function convText(condition: Condition[], factor: number): string {
  const pct = pctOf(factor);
  if (!condition.length) return `其余按${pct}%计入`;
  if (!condition.every(filledCond)) return '';
  // 单一“属于”条件沿用“健康险主险按70%计入”的写法
  const only = condition.length === 1 && condition[0].op === 'in' && Array.isArray(condition[0].value) ? (condition[0].value as unknown[]).map(String).join('、') : '';
  return `${only || condition.map(c => conditionText(c)).join('且')}按${pct}%计入`;
}

export function conversionProblem(rules: IndicatorConversion[] = []) {
  if (rules.some(rule => !convReady(rule))) return '请补全折算条件的取值';
  if (rules.some(rule => !Number.isFinite(rule.factor) || rule.factor < 0 || rule.factor > 10)) return '计入比例须在 0% 至 1000% 之间';
  if (rules.filter(isRestConv).length > 1) return '其余保单只能设置一个计入比例';
}

/** 保留有业务作用的 100% 例外，所有档均为 100% 时沿用原始值。 */
export function effectiveConversions(rules: IndicatorConversion[] = []) {
  return rules.some(rule => rule.factor !== 1)
    ? rules.filter(rule => !isRestConv(rule) || rule.factor !== 1).map(rule => ({ ...rule, label: convText(rule.condition, rule.factor) }))
    : [];
}
