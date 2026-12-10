import type { Condition, ConditionGroup, Operator, Scheme } from '@/types/scheme';
import { isGroup } from '@/types/scheme';

const isList = (op: Operator) => op === 'in' || op === 'notIn';
const isBoolean = (op: Operator) => op === 'isTrue' || op === 'isFalse';
const isBlank = (value: unknown) => value == null || (typeof value === 'string' && !value.trim()) || (typeof value === 'number' && !Number.isFinite(value));
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isNumber = (value: unknown) => (typeof value === 'number' || typeof value === 'string') && !isBlank(value) && Number.isFinite(Number(value));

/** 条件区间允许只有一个端点，空区间须由经办人补齐。 */
export function conditionValueProblem(condition: Condition): string | undefined {
  const { op, value } = condition;
  if (condition.targetId && ['eq','ne','gt','gte','lt','lte'].includes(op)) return;
  if (isBoolean(op)) return;
  if (op === 'between') {
    const [lower, upper] = Array.isArray(value) ? value : [];
    if (isBlank(lower) && isBlank(upper)) return '请填写区间下限或上限';
    const ends = [lower, upper].filter((end) => end != null);
    const bothDates = ends.every(isDate);
    if (!bothDates && !ends.every(isNumber)) return '请填写同类的数值或日期';
    if (ends.length < 2) return;
    const order = bothDates ? String(lower).localeCompare(String(upper)) : Number(lower) - Number(upper);
    if (order > 0) return '区间下限须小于或等于上限';
    if (order === 0 && condition.bounds && condition.bounds !== '[]') return '上下限相同时须包含两端';
    return;
  }
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.some(isBlank)) return '请填写取值';
  if (isList(op) && condition.field.kind==='period' && condition.field.stat==='periodIndex' && values.some(n=>!Number.isInteger(Number(n)) || Number(n)<1)) return '期数请填写大于零的整数';
  if (!isList(op) && values.length > 1) return '此比较方式请选择一个值';
}

/** 保留可直接对应的取值。区间改为单侧比较时沿用对应端点。 */
export function changeConditionOperator(condition: Condition, op: Operator): Condition {
  if (condition.op === op) return condition;
  const lower = (o: Operator) => o === 'gt' || o === 'gte';
  const upper = (o: Operator) => o === 'lt' || o === 'lte';
  let value = condition.value;
  if (condition.op === 'between') {
    const [lo, hi] = Array.isArray(value) ? value : [];
    value = lower(op) ? lo ?? undefined : upper(op) ? hi ?? undefined : undefined;
  }
  if (isBoolean(op)) return { ...condition, op, value: undefined, bounds: undefined };
  if (isList(op)) return { ...condition, op, value: Array.isArray(value) ? value : isBlank(value) ? [] : [value], bounds: undefined };
  const single = Array.isArray(value) ? value.length === 1 ? value[0] : undefined : value;
  if (op !== 'between') return { ...condition, op, value: single, bounds: undefined };
  const from = condition.op;
  if (lower(from)) return { ...condition, op, value: [single, null], bounds: from === 'gt' ? '()' : '[)' };
  if (upper(from)) return { ...condition, op, value: [null, single], bounds: from === 'lt' ? '[)' : '[]' };
  if (from === 'eq') return { ...condition, op, value: [single, single], bounds: '[]' };
  return { ...condition, op, value: [], bounds: '[]' };
}

/**
 * 清理未填写的空条件行：点了“添加门槛 / 添加本项条件”但既没选指标也没填值的行，离开页面时收回，不作为待处理项。
 * 只处理指标条件（未选指标且无取值）；已选指标或已填值的保留，由检查提示补齐。返回是否有变化。
 */
export function pruneBlankConditions(s: Scheme): boolean {
  let changed = false;
  const blank = (c: Condition) => c.field.kind === 'measure' && !c.field.measureId && isBlank(c.value) && !c.master && !c.fixed;
  const clean = (items: (Condition | ConditionGroup)[]): (Condition | ConditionGroup)[] => items.flatMap<Condition | ConditionGroup>((it) => {
    if (!isGroup(it)) { if (blank(it)) { changed = true; return []; } return [it]; }
    const had = it.items.length;
    const kept = clean(it.items);
    if (had > 0 && !kept.length && !it.master && !it.fixed && !it.people) { changed = true; return []; }
    if (kept.length !== had) it.items = kept;
    return [it];
  });
  const top = s.participants.eligibility;
  const keptTop = clean(top.items);
  if (keptTop.length !== top.items.length) top.items = keptTop;
  s.rewards.forEach((r) => {
    const kept = clean(r.eligibility) as ConditionGroup[];
    if (kept.length !== r.eligibility.length) r.eligibility = kept;
  });
  return changed;
}
