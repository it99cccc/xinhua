/** 用人工输入核对一条奖励项。多人归集、外部结果和实际发放由正式引擎处理。 */
import type { Condition, ConditionGroup, Control, FieldRef, Milestone, Output, ParamValue, RewardItem, Scheme, Standard, TierRow } from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import { resolveOrgParameter } from './orgParameter';
import { orgName } from '@/mock/library';
import { controlsInOrder, controlText, rateCoefficient, fieldLabel, fieldUnit, grainOf, isObjectTotalControl, isOrganizationPayoutControl, outputText, type MCtx } from './describe';
import { evalFormula, formulaFields, formulaProblems, formulaText, usesBase } from './formula';
import { rewardUsesSchemePeriod } from './fixedRules';
import { advanceDifference, installmentPlanProblems, reconcileInstallmentMoney, type Installment } from './installments';

import { memberInputPrefix, peopleSources } from './conditionSubjects';
import { fmtNum } from './describe';
import { resolveTargetValue, targetIdsIn, targetRefLabel } from './targetRate';

export type Inputs = Record<string, number | string | boolean | null | undefined>;
export const refKey = (f: FieldRef) => (f.kind === 'measure' ? `m:${f.measureId}` : f.kind === 'dimension' ? `d:${f.dimensionId}` : f.kind === 'period' ? `p:${f.stat}` : f.kind === 'target' ? `t:${f.targetId}:${f.part}` : `r:${f.rewardId}`);
/** 试算输入：方案目标所用指标的实际值（对象所属机构）、手工填写的目标值 */
export const targetActualKey = (id: string) => `ta:${id}`;
export const targetValueKey = (id: string) => `tv:${id}`;
const settlementMonthPrefix = (part?: Installment) => part ? `settlementMonth:${part.id}:` : 'settlementMonth:';
const installmentPrefix = (part: Installment) => `installment:${part.id}:`;

type TrialParameters = { orgId?: string; steps: TrialResult['steps'] };

function param(p: ParamValue, { orgId, steps }: TrialParameters, label: string, unit = '元', percentIsFraction = true): number | null {
  if (p.kind === 'single') return p.value;
  const { inherited, value } = resolveOrgParameter(p, orgId);
  const org = orgId ? orgName(orgId) : '未选择机构';
  const shown = value == null ? undefined : `${(unit === '%' && percentIsFraction ? value * 100 : value).toLocaleString('zh-CN', { maximumFractionDigits: 8 })}${unit}`;
  const detail = value != null ? `${org} · 使用${inherited ? '默认' : '专属'}${label} ${shown}`
    : !inherited ? `${org}的专属${label}未填写`
    : orgId ? `${org}没有专属${label}，也没有设置默认值` : '请选择试算对象所属机构';
  steps.push({ label: '分机构取值', detail, ok: value == null ? null : true, parameterScope: 'organization' });
  return value;
}

function approvedListRow(standard: Standard, level?: string) {
  if (standard.mode !== 'list' || !standard.importName.trim() || !level?.trim()) return undefined;
  const matches = standard.outputByLevel.filter((row) => row.level.trim() === level.trim());
  return matches.length === 1 ? matches[0] : undefined;
}

function amountBasis(output: Output): FieldRef | undefined {
  switch (output.type) {
    case 'rate': return output.base;
    case 'unitPrice': return output.qty;
    case 'topUp': return output.actual;
  }
}

interface TrialField {
  key: string;
  caption?: string;
  memberCount?: boolean;
  ref: FieldRef;
  values: Set<string>;
  use: 'eligibility' | 'reward' | 'shared' | 'settlementMonth' | 'installment';
  /** 方案目标派生量的输入：actual 实际值 / value 目标值（不填按方案目标取） */
  targetInput?: 'actual' | 'value';
}

/** 保留历史选项。同一指标随不同使用位置取不同期间时，分别收集参与条件和计奖的输入。 */
export function collectTrialFields(r: RewardItem, schemeEligibility?: ConditionGroup, approvedLevel?: string, scheme?: Scheme, installment?: Installment, inputs?: Inputs): TrialField[] {
  const eligibility = new Map<string, TrialField>();
  const reward = new Map<string, TrialField>();
  // 先按全量引用区分输入期间，再筛出本次计奖实际用到的字段。
  const visibleRewardFields = new Set<string>();
  const settlementMonth = new Map<string, TrialField>();
  const installmentFields = new Map<string, TrialField>();
  type InputUse = Exclude<TrialField['use'], 'shared'>;
  const groups = { eligibility, reward, settlementMonth, installment: installmentFields };
  const targetFields = new Map<string, TrialField>();
  const add = (ref?: FieldRef, values: unknown[] = [], use: InputUse = 'reward', visible = true, prefix = '', caption?: string, memberCount?: boolean) => {
    if (!ref || (ref.kind === 'measure' && !ref.measureId)) return;
    if (ref.kind === 'target') {
      // 达成率、超额达成值由“实际值 ÷ 目标值”得出：输入所用指标的实际值，目标值按所属机构取（也可手工填写）
      for (const targetInput of ['actual', 'value'] as const) {
        const key = (targetInput === 'actual' ? targetActualKey : targetValueKey)(ref.targetId);
        if (!targetFields.has(key)) targetFields.set(key, { key, ref, use: 'shared', targetInput, values: new Set() });
      }
      return;
    }
    const key = prefix + (memberCount ? 'count' : refKey(ref));
    if (use === 'reward' && visible) visibleRewardFields.add(key);
    const out = groups[use];
    const field = out.get(key) ?? { key, ref, use, caption, memberCount, values: new Set<string>() };
    values.forEach(value => { if (typeof value === 'string' && value.trim()) field.values.add(value); });
    out.set(key, field);
  };
  const walk = (g?: ConditionGroup, use?: InputUse, prefix='', caption='') => {
    if (!g) return;
    if (g.people) {
      const key = memberInputPrefix(g.people.source);
      const label = peopleSources(scheme).find(s=>s.value===g.people!.source)?.label ?? '关联人员';
      add({kind:'dimension',dimensionId:''},[],use,true,key,label+'人数',true);
      const phase = use==='settlementMonth' ? settlementMonthPrefix(installment) : use==='installment' && installment ? installmentPrefix(installment) : '';
      const count = Math.min(100, Math.max(0, Number(inputs?.[phase+key+'count']) || 0));
      for (let i=0;i<count;i++) walk({...g,people:undefined},use,key+i+':',label+'第'+(i+1)+'人');
      return;
    }
    for (const condition of g.items) {
      if (isGroup(condition)) walk(condition,use,prefix,caption);
      else add(condition.field, Array.isArray(condition.value) ? condition.value : [condition.value], use,true,prefix,caption || undefined);
    }
  };
  const outp = (o: Output, visible = true) => add(amountBasis(o), [], 'reward', visible);
  // 目标达成率、超额达成值在试算时才由实际值与目标值得出，此前不按命中档位隐藏比例基数
  const targetPending = (x: unknown) => !!inputs && [...targetIdsIn(x)].some((id) => inputs[`t:${id}:rate`] == null);
  const std = (s: Standard) => {
    if (s.mode === 'fixed') outp(s.output);
    if (s.mode === 'tier') {
      s.keys.forEach((ref, index) => add(ref, s.rows.flatMap(row => row.ranges[index]?.values ?? [])));
      s.rows.forEach((row) => {
        walk(row.precondition);
        outp(row.output, !inputs || s.method !== 'highest' || targetPending([s.keys, row.precondition]) || evaluateTier(row, s.keys, inputs).condition === true);
      });
    }
    if (s.mode === 'conditional') s.rows.forEach((row) => {
      walk(row.condition);
      outp(row.output, !inputs || targetPending(row.condition) || evalGroup(row.condition, inputs) === true);
    });
    if (s.mode === 'formula') {
      formulaFields(s.tree).forEach(ref => add(ref));
      if (usesBase(s.tree) && s.baseStandard) std(s.baseStandard);
    }
  };
  walk(schemeEligibility, 'eligibility');
  r.eligibility.forEach((group) => walk(group));
  std(r.standard);
  const approved = approvedListRow(r.standard, approvedLevel);
  if (approved) outp(approved.output);
  r.extraParts?.forEach(part => std(part.standard));
  const grain = grainOf(r, scheme?.measures);
  r.controls.forEach((c) => {
    if (c.type === 'coefficient' && c.rateTable && rateCoefficient(r)?.id !== c.id) return;
    if (isOrganizationPayoutControl(c) || (grain && isObjectTotalControl(c))) return;
    if (c.type === 'coefficient') { walk(c.when); add(c.keyRef); }
    if (c.type === 'deduct') walk(c.when);
  });
  walk(r.periodic?.stopWhen);
  if (!r.installments?.length || installment) walk(r.settlementMonthEligibility, 'settlementMonth');
  if (installment) {
    walk(installment.condition, 'installment');
    walk(installment.recovery?.condition, 'installment');
  }
  const differingPeriods = scheme && !rewardUsesSchemePeriod(scheme, r);
  const fields: TrialField[] = [];
  for (const [key, field] of eligibility) {
    const rewardField = reward.get(key);
    if (!rewardField) {
      fields.push(field);
      continue;
    }
    const ref = field.ref;
    const measure = ref.kind === 'measure' ? scheme?.measures.find((m) => m.id === ref.measureId) : undefined;
    if (differingPeriods && measure && !measure.period) {
      fields.push({ ...field, key: `eligibility:${key}` });
      continue;
    }
    reward.delete(key);
    fields.push({ ...field, use: 'shared', values: new Set([...field.values, ...rewardField.values]) });
  }
  return [
    ...fields,
    ...[...reward.values()].filter(({ key }) => visibleRewardFields.has(key)),
    ...targetFields.values(),
    ...Array.from(settlementMonth.values(), (field) => ({ ...field, key: settlementMonthPrefix(installment) + field.key })),
    ...(installment ? Array.from(installmentFields.values(), (field) => ({ ...field, key: installmentPrefix(installment) + field.key })) : []),
  ];
}

export function trialEligibilityInputs(fields: TrialField[], inputs: Inputs): Inputs {
  return Object.fromEntries(fields.filter((field) => field.use === 'eligibility' || field.use === 'shared')
    .map((field) => [field.key.replace(/^eligibility:/,''), inputs[field.key]]));
}

function readNumber(value: unknown): number | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || value === '' || (typeof value === 'string' && !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function compare(a: unknown, b: unknown): number | null {
  if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b)) return Math.sign(a.localeCompare(b));
  const av = readNumber(a), bv = readNumber(b);
  return av == null || bv == null ? null : Math.sign(av - bv);
}

const evalCond = (c: Condition, inp: Inputs): boolean | null => {
  const v = inp[refKey(c.field)];
  if (v === undefined || v === null || v === '') return null;
  const t = c.targetId ? inp['target:'+c.targetId] : c.value;
  if (c.targetId && t == null) return null;
  if (c.op === 'isTrue' || c.op === 'isFalse') return typeof v === 'boolean' ? v === (c.op === 'isTrue') : null;
  if (c.op === 'between') {
    if (!Array.isArray(t)) return null;
    const low = t[0] == null ? null : compare(v, t[0]);
    const high = t[1] == null ? null : compare(v, t[1]);
    if ((t[0] != null && low == null) || (t[1] != null && high == null)) return null;
    return (low == null || (c.bounds?.[0] === '(' ? low > 0 : low >= 0)) &&
      (high == null || (c.bounds?.[1] === ')' ? high < 0 : high <= 0));
  }
  if (t == null || t === '') return null;
  if (c.op === 'eq' || c.op === 'ne') return (String(v) === String(Array.isArray(t) ? t[0] : t)) === (c.op === 'eq');
  if (c.op === 'in' || c.op === 'notIn') return (Array.isArray(t) ? t.map(String).includes(String(v)) : String(v) === String(t)) === (c.op === 'in');
  if (c.op === 'contains' || c.op === 'notContains') return String(v).includes(String(t)) === (c.op === 'contains');
  const cmp = compare(v, t);
  if (cmp == null) return null;
  switch (c.op) {
    case 'gt': return cmp > 0;
    case 'gte': return cmp >= 0;
    case 'lt': return cmp < 0;
    case 'lte': return cmp <= 0;
  }
};

export const evalGroup = (g: ConditionGroup | undefined, inp: Inputs): boolean | null => {
  if (!g || !g.items.length) return true;
  if (g.people) {
    const {source,match,minimum}=g.people;
    const prefix=memberInputPrefix(source);
    const count=readNumber(inp[prefix+'count']);
    if (count==null || !Number.isSafeInteger(count) || count<0 || source.startsWith('role:') && count>1) return null;
    if (count===0) return false;
    const needed = match==='all' ? count : match==='atLeast' ? minimum : 1;
    if (needed==null || !Number.isInteger(needed) || needed<1) return null;
    const members=new Map<number,Inputs>();
    for (const [key,value] of Object.entries(inp)) {
      if (!key.startsWith(prefix)) continue;
      const tail=key.slice(prefix.length);
      const pos=tail.indexOf(':');
      if (pos<1) continue;
      const index=Number(tail.slice(0,pos));
      if (!Number.isInteger(index) || index<0 || index>=count) continue;
      const row=members.get(index) ?? {};
      row[tail.slice(pos+1)]=value;
      members.set(index,row);
    }
    let matched=0, unknown=count-members.size;
    for (const row of members.values()) {
      const result=evalGroup({...g,people:undefined},row);
      if (result===true) matched++;
      if (result==null) unknown++;
    }
    return matched>=needed ? true : matched+unknown<needed ? false : null;
  }
  const res = g.items.map(x => isGroup(x) ? evalGroup(x, inp) : evalCond(x, inp));
  if (g.logic === 'or') return res.includes(true) ? true : res.includes(null) ? null : false;
  return res.includes(false) ? false : res.includes(null) ? null : true;
};

function unresolvedGroupFields(group: ConditionGroup | undefined, inputs: Inputs): FieldRef[] {
  if (!group || evalGroup(group, inputs) !== null) return [];
  return group.items.flatMap((item) => isGroup(item) ? unresolvedGroupFields(item, inputs)
    : evalCond(item, inputs) === null ? [item.field] : []);
}

function scopedInputs(inputs: Inputs, prefix: string): Inputs {
  return Object.fromEntries(Object.entries(inputs).filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => [key.slice(prefix.length), value]));
}

/** 分期按单次计奖金额计算计划份额，各期按本期输入独立核对。 */
export function trialInstallments(reward: RewardItem, inputs: Inputs, amount: number | null, alreadyPaid?: number | null, milestones?: readonly Milestone[]) {
  const parts = reward.installments ?? [];
  const balance = reward.installmentBalance;
  const offset = balance?.difference === 'deduct' && amount != null && alreadyPaid != null
    ? advanceDifference(amount, alreadyPaid) : undefined;
  if (installmentPlanProblems(parts, balance, milestones).length) return { rows: [], reconciliation: undefined, difference: undefined };
  const reconciliation = !balance && parts.length && amount != null ? reconcileInstallmentMoney(parts, amount, reward.installmentRemainder) : undefined;
  const rows = parts.map((part, index) => {
    const shared = reward.settlementMonthEligibility;
    const monthOk = shared ? shared.items.length ? evalGroup(shared, scopedInputs(inputs, settlementMonthPrefix(part))) : null : true;
    const phaseInputs = scopedInputs(inputs, installmentPrefix(part));
    const partOk = evalGroup(part.condition, phaseInputs);
    const recoveryOk = part.recovery ? evalGroup(part.recovery.condition, phaseInputs) : undefined;
    const planned = reconciliation?.amounts[index] ?? null;
    const eligible = monthOk === false || partOk === false ? false : monthOk == null || partOk == null ? null : true;
    if (balance) return {
      part, planned: null, monthOk, partOk, recoveryOk,
      payable: index === 0 ? null : eligible === false ? 0 : eligible && offset != null && offset >= 0 ? offset : null,
    };
    return {
      part, planned, monthOk, partOk, recoveryOk,
      payable: planned == null ? null : eligible === false || (planned === 0 && !reconciliation?.difference) ? 0 : eligible && !reconciliation?.difference ? planned : null,
    };
  });
  return { rows, reconciliation, difference: offset };
}

function outAmount(o: Output, inp: Inputs, parameters: TrialParameters): number | null {
  const n = (f: FieldRef) => readNumber(inp[refKey(f)]);
  switch (o.type) {
    case 'amount': return param(o.value, parameters, '奖励金额');
    case 'rate': {
      const rate = param(o.value, parameters, '奖励比例', '%'), base = n(o.base);
      return rate == null || base == null ? null : base * rate;
    }
    case 'unitPrice': {
      const price = param(o.value, parameters, '奖励单价'), quantity = n(o.qty);
      const cap = o.maxQuantity;
      if (price == null || quantity == null || cap === null || (cap !== undefined && (!Number.isFinite(cap) || cap < 0))) return null;
      return Math.min(quantity, cap ?? Infinity) * price;
    }
    case 'topUp': {
      const target = param(o.target, parameters, '补足目标'), actual = n(o.actual);
      return target == null || actual == null ? null : Math.max(0, target - actual);
    }
    case 'goods': return o.unitValue == null ? null : o.unitValue * o.qty;
    case 'none': return 0;
    default: return null;
  }
}

const inRange = (v: unknown, rg: { min?: number | null; max?: number | null; bounds: string; values?: string[] }) => {
  if (v === undefined || v === null || v === '') return null;
  if (rg.values) return rg.values.map(String).includes(String(v));
  const x = readNumber(v);
  if (x == null) return null;
  const lo = rg.min == null || (rg.bounds[0] === '(' ? x > rg.min : x >= rg.min);
  const hi = rg.max == null || (rg.bounds[1] === ')' ? x < rg.max : x <= rg.max);
  return lo && hi;
};

function evaluateTier(row: TierRow, keys: FieldRef[], inputs: Inputs) {
  const ranges = row.ranges.map((range, index) => {
    const ref = keys[index];
    return { ref, ok: ref ? inRange(inputs[refKey(ref)], range) : null };
  });
  const judgments = [...ranges.map(({ ok }) => ok), evalGroup(row.precondition, inputs)];
  const condition = judgments.includes(false) ? false : judgments.includes(null) ? null : true;
  const missing = condition === null ? ranges.flatMap(({ ref, ok }) => ref && ok === null ? [ref] : []) : [];
  if (condition === null) missing.push(...unresolvedGroupFields(row.precondition, inputs));
  return { condition, missing };
}

/** 档内递增次数：floor((分档值 − 本档下限) ÷ 步长)；配置不全或缺少分档值时为 null */
export function applyStepUp(row: TierRow, x: number | null): { times: number; add: number } | null {
  const size = row.stepUp?.size, add = row.stepUp?.add, min = row.ranges[0]?.min;
  if (!size || size <= 0 || add == null || min == null || x == null) return null;
  return { times: Math.max(0, Math.floor((x - min) / size + 1e-9)), add };
}

export interface TrialStep {
  label: string;
  detail: string;
  ok?: boolean | null;
  tierOutcome?: 'matched' | 'unmatched' | 'undetermined';
  fieldsToCheck?: string[];
  parameterScope?: 'organization';
}
export interface TrialResult { steps: TrialStep[]; final: number | null; unsupported?: string; hasDeferredControls?: boolean }
export function trialStepGroups(steps: TrialStep[]) {
  const groups: { outcome?: 'unmatched' | 'undetermined'; steps: TrialStep[] }[] = [];
  for (const step of steps) {
    const outcome = step.tierOutcome === 'matched' ? undefined : step.tierOutcome;
    const current = groups[groups.length - 1];
    if (current && current.outcome === outcome) current.steps.push(step);
    else groups.push({ outcome, steps: [step] });
  }
  return groups;
}
export interface TrialOptions {
  schemeEligibility?: ConditionGroup;
  schemeEligibilityInputs?: Inputs;
  assumeEligible?: boolean;
  orgId?: string;
  approvedLevel?: string;
  /** 比较两个奖励项时，先核对未经过兑现月条件、分期的计奖金额。 */
  beforeSettlement?: boolean;
}

function computeStandard(
  st: Standard, inp: Inputs, ctx: MCtx, parameters: TrialParameters,
): { amount: number | null; unsupported?: string } {
  const { steps } = parameters;
  const n = (f: FieldRef) => readNumber(inp[refKey(f)]);
  const unavailable: { amount: null; unsupported?: string } = { amount: null };
  if (st.mode === 'fixed') {
    const amount = outAmount(st.output, inp, parameters);
    steps.push({ label: '统一标准', detail: `${outputText(st.output, ctx)} = ${amount ?? '待补输入或折算依据'}` });
    return { amount };
  }
  if (st.mode === 'formula') {
    if (!st.tree || formulaProblems(st, ctx).length) return { ...unavailable, unsupported: '请先完成组合计算及单位检查' };
    const prior = usesBase(st.tree) && st.baseStandard ? computeStandard(st.baseStandard, inp, ctx, parameters) : unavailable;
    if (prior.unsupported) return prior;
    const result = evalFormula(st.tree, prior.amount, f => {
      const value = n(f);
      return value != null && fieldUnit(f, ctx) === '%' ? value / 100 : value;
    });
    const amount = result != null && Number.isFinite(result) ? result : null;
    steps.push({ label: '组合计算', detail: `${formulaText(st.tree, ctx)} = ${amount ?? '待补输入或除数为零'}`, ok: amount == null ? null : true });
    return { amount };
  }
  if (st.mode === 'tier' && st.method !== 'highest') {
    const x = st.keys[0] ? n(st.keys[0]) : null;
    if (x == null || !st.rows.length) return unavailable;
    if (st.keys.length !== 1 || st.rows.some(row => row.precondition?.items.length)) return { ...unavailable, unsupported: '此类累进或循环组合暂不支持试算，正式兑现前以实际数据复核' };
    if (st.method === 'everyStep') {
      const size = st.step?.size;
      if (!size || size <= 0 || st.rows.length !== 1) return { ...unavailable, unsupported: '每满 N 计奖需一个计奖标准和正数步长' };
      const count = Math.floor(Math.max(0, x - (st.step?.startFrom ?? 0)) / size);
      const each = outAmount(st.rows[0].output, inp, parameters);
      const amount = each == null ? null : each * count;
      steps.push({ label: '每满 N 计奖', detail: `${fieldLabel(st.keys[0], ctx)} 共命中 ${count} 次，每次 ${each ?? '待填'} 元` });
      return { amount };
    }
    if (st.rows.some(row => row.output.type !== 'rate' || !row.ranges[0] || row.ranges[0].values)) {
      return { ...unavailable, unsupported: '当前试算支持单一数值依据的分段比例规则' };
    }
    let total = 0;
    for (const [i, row] of st.rows.entries()) {
      if (row.output.type !== 'rate') return unavailable;
      const range = row.ranges[0];
      const part = Math.max(0, Math.min(x, range.max ?? Infinity) - (range.min ?? 0));
      if (part === 0) continue;
      const rate = param(row.output.value, parameters, '分段奖励比例', '%');
      if (rate == null) return unavailable;
      total += part * rate;
      steps.push({ label: `第${i + 1}段`, detail: `${part} × ${rate * 100}% = ${part * rate} 元` });
    }
    return { amount: total };
  }
  if (st.mode === 'tier' || st.mode === 'conditional') {
    const matches: number[] = [];
    let uncertain = false;
    for (const [i, row] of st.rows.entries()) {
      let condition: boolean | null;
      let missing: FieldRef[] = [];
      if ('ranges' in row && st.mode === 'tier') {
        ({ condition, missing } = evaluateTier(row, st.keys, inp));
      } else {
        const group = 'condition' in row ? row.condition : undefined;
        condition = group ? evalGroup(group, inp) : null;
        if (condition === null) missing = unresolvedGroupFields(group, inp);
      }
      let value = condition ? outAmount(row.output, inp, parameters) : null;
      let stepUpDetail = '';
      if (value != null && st.mode === 'tier' && 'ranges' in row && row.stepUp && row.output.type === 'amount') {
        const up = applyStepUp(row, n(st.keys[0]));
        if (up == null) value = null;
        else if (up.times > 0) {
          stepUpDetail = `；档内递增 ${up.times} 次 × ${up.add.toLocaleString('zh-CN')} 元`;
          value += up.times * up.add;
        }
      }
      uncertain ||= condition == null || (condition === true && value == null);
      if (value != null) matches.push(value);
      const fieldsToCheck = [...new Set(missing.map((ref) => fieldLabel(ref, ctx)))];
      const basis = condition === true ? amountBasis(row.output) : undefined;
      const amountText = value != null ? value.toLocaleString('zh-CN', { maximumFractionDigits: 8 })
        : basis && n(basis) == null ? `待补${fieldLabel(basis, ctx)}` : '待补计奖输入或参数';
      steps.push({
        label: `第${i + 1}档`, ok: condition,
        tierOutcome: condition === null ? 'undetermined' : condition ? 'matched' : 'unmatched',
        fieldsToCheck,
        detail: condition === null ? fieldsToCheck.length ? `待核对${fieldsToCheck.join('、')}` : '输入不足，无法判断'
          : condition ? `命中 · ${outputText(row.output, ctx)}${stepUpDetail} = ${amountText}` : '未命中',
      });
    }
    if (uncertain) return unavailable;
    if (!matches.length) return { amount: 0 };
    if (st.mode === 'tier') {
      if (matches.length > 1) steps.push({ label: '档位优先级', detail: '命中多档，取最高档' });
      return { amount: Math.max(...matches) };
    }
    return { amount: st.pick === 'all' ? matches.reduce((a, b) => a + b, 0) : Math.max(...matches) };
  }
  if (st.mode === 'rank' && st.rankSource === 'verifiedList') {
    return { ...unavailable, unsupported: '本奖项需核定名次清单，单对象试算无法给出排名奖励。' };
  }
  return { ...unavailable, unsupported: '名次排名、批准名单和奖金池需全量对象或外部结果，暂不支持试算，可核对配置。' };
}

function lookupCoefficient(c: Extract<Control,{type:'coefficient'}>, inp:Inputs, ctx:MCtx, parameters:TrialParameters) {
  const missing = (detail:string) => { parameters.steps.push({label:c.label,detail,ok:null}); return null; };
  if (!c.keyRef || !c.table?.length) return missing('请补齐系数表及分档依据');
  let input = inp[refKey(c.keyRef)];
  if (c.targetId) {
    const target = ctx.scheme?.basic.targets.find(t => t.id === c.targetId);
    const denominator = target && c.keyRef.kind === 'measure' && target.measureId === c.keyRef.measureId
      ? param(target.value, parameters, target.label, target.unit, false) : null;
    if (typeof input !== 'number' || denominator == null || denominator <= 0)
      return missing('需填写实际值及对应机构的大于零的目标');
    input = input * 100 / denominator;
    parameters.steps.push({label:'目标达成率',detail:input.toLocaleString('zh-CN',{maximumFractionDigits:8}) + '%'});
  }
  const matches = c.table.map(row => ({row, ok:inRange(input, row.range)}));
  if (matches.some(m => m.ok == null)) return missing('缺少系数表输入');
  const hits = matches.filter(m => m.ok);
  if ((c.targetId || c.rateTable) && hits.length !== 1) return missing('取值未命中唯一一档，请核对系数区间');
  const row = hits[0]?.row;
  if (!row) return 1; // 原有独立调整：不在适用区间时金额沿用原值。
  if (!row.useActualRate) return Number.isFinite(row.factor) ? row.factor : missing('请填写系数');
  if (typeof input !== 'number' || (!c.targetId && fieldUnit(c.keyRef,ctx) !== '%')) return missing('系数来源须为百分比');
  const rate = input / 100;
  if (row.ratePrecision == null) return rate;
  const scale = 10 ** row.ratePrecision;
  return Math.round((rate + Number.EPSILON) * scale) / scale;
}

/** 由实际值与（所属机构）目标值得出目标达成率、超额达成值，写入 t:目标:rate / t:目标:excess */
function deriveTargetInputs(r: RewardItem, inp: Inputs, ctx: MCtx, options: TrialOptions, steps: TrialStep[]): Inputs | undefined {
  const scheme = ctx.scheme;
  const ids = targetIdsIn([r, options.schemeEligibility]);
  if (!scheme || !ids.size) return;
  const out: Inputs = {};
  for (const id of ids) {
    const t = scheme.basic.targets.find((x) => x.id === id);
    if (!t) { steps.push({ label: '方案目标', detail: '所引用的方案目标已删除', ok: null }); continue; }
    const actual = readNumber(inp[targetActualKey(id)]);
    const manual = readNumber(inp[targetValueKey(id)]);
    const resolved = manual != null ? { value: manual, detail: `手工填写目标值 ${fmtNum(manual, t.unit)}` } : resolveTargetValue(scheme, t, options.orgId);
    if (t.value.kind === 'byOrg' && manual == null) steps.push({ label: '分机构取值', detail: resolved.detail, ok: resolved.value == null ? null : true, parameterScope: 'organization' });
    const label = targetRefLabel(t, 'rate');
    if (actual == null) { steps.push({ label, detail: `请填写${t.label}实际值`, ok: null }); continue; }
    if (resolved.value == null || resolved.value <= 0) { steps.push({ label, detail: '需大于零的目标值', ok: null }); continue; }
    const rate = (actual * 100) / resolved.value;
    const excess = Math.max(0, actual - resolved.value);
    out[`t:${id}:rate`] = rate;
    out[`t:${id}:excess`] = excess;
    steps.push({ label, detail: `实际 ${fmtNum(actual, t.unit)} ÷ 目标 ${fmtNum(resolved.value, t.unit)} = ${rate.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%${excess > 0 ? `；超额达成值 ${fmtNum(excess, t.unit)}` : ''}` });
  }
  return out;
}

export function runTrial(r: RewardItem, inp: Inputs, ctx: MCtx, options: TrialOptions = {}): TrialResult {
  const steps: TrialResult['steps'] = [];
  const approved = approvedListRow(r.standard, options.approvedLevel);
  if (r.standard.mode === 'list' && !approved) {
    return { steps, final: null, unsupported: '请按批准名单选择一个已核定且能唯一匹配的奖励等级。' };
  }
  const parameters = { orgId: options.orgId, steps };
  const derived = deriveTargetInputs(r, inp, ctx, options, steps);
  if (derived) {
    inp = { ...inp, ...derived };
    if (options.schemeEligibilityInputs) options = { ...options, schemeEligibilityInputs: { ...options.schemeEligibilityInputs, ...derived } };
  }
  const targetValues: Inputs = {};
  const referenced = new Set<string>();
  const visit = (g?: ConditionGroup) => g?.items.forEach(c=>{ if (isGroup(c)) visit(c); else if (c.targetId) referenced.add(c.targetId); });
  visit(options.schemeEligibility);
  r.eligibility.forEach(visit);
  for (const id of referenced) {
    const t=ctx.scheme?.basic.targets.find(x=>x.id===id);
    targetValues['target:'+id]= t && (t.value.kind==='single' || options.orgId) ? param(t.value,parameters,t.label,t.unit,false) : null;
    if (t?.value.kind==='byOrg' && !options.orgId) steps.push({label:t.label,detail:'请选择试算对象所属机构',ok:null,parameterScope:'organization'});
  }
  if (referenced.size) inp={...inp,...targetValues};
  if (r.periodic) steps.push({ label: '逐期计算', detail: '以下核对单个考核期，按该期输入指标及达成次数。' });
  let hasUnknown = false;
  if (r.periodic?.stopWhen?.items.length) {
    const stop = evalGroup(r.periodic.stopWhen, inp);
    steps.push({ label: '停止享受', detail: stop == null ? '输入不足' : stop ? '已触发，本期不计奖' : '未触发', ok: stop == null ? null : !stop });
    if (stop) return { steps, final: 0 };
    hasUnknown = stop == null;
  }
  const eligible = options.assumeEligible ? true : evalGroup(options.schemeEligibility, {...(options.schemeEligibilityInputs ?? inp),...targetValues});
  steps.push({ label: '方案参与条件', detail: options.assumeEligible ? '按已满足参与条件试算' : eligible == null ? '输入不足' : eligible ? '满足' : '不满足', ok: eligible });
  if (eligible === false) return { steps, final: 0 };
  hasUnknown ||= eligible == null;
  for (const g of r.eligibility) {
    const ok = evalGroup(g, inp);
    steps.push({ label: g.label ?? '本项条件', detail: ok == null ? '输入不足，无法判断' : ok ? '满足' : g.effect === 'coefficient' ? '不满足，按系数规则处理' : '不满足，本项不发放', ok });
    if (ok === false && g.effect !== 'coefficient') return { steps, final: 0 };
    if (ok == null) hasUnknown = true;
  }
  if (r.settlementMonthEligibility && !r.installments?.length && !options.beforeSettlement) {
    const monthInputs = scopedInputs(inp, settlementMonthPrefix());
    const ok = r.settlementMonthEligibility.items.length ? evalGroup(r.settlementMonthEligibility, monthInputs) : null;
    steps.push({ label: '兑现月条件', detail: ok == null ? '兑现月输入不足' : ok ? '满足' : '不满足，本项不发放', ok });
    if (ok === false) return { steps, final: 0 };
    if (ok == null) hasUnknown = true;
  }

  if (approved) steps.push({ label: '已核定奖励等级', detail: approved.level });
  let standard: Standard = approved ? { mode: 'fixed' as const, output: approved.output } : r.standard;
  if (standard.mode === 'fixed' && standard.output.type === 'rate' && r.standard.mode === 'fixed' && r.rateSource) {
    const table = rateCoefficient(r);
    if (!table) return {steps:[...steps,{label:'比例来源',detail:'引用的系数表不可用',ok:null}],final:null};
    const factor = lookupCoefficient(table,inp,ctx,parameters);
    if (factor == null) return {steps,final:null};
    const base = r.rateSource.mode === 'direct' ? 1 : param(standard.output.value,parameters,'基础比例','%');
    if (base == null) return {steps,final:null};
    const effective = base * factor;
    const percent = (n:number) => (n * 100).toLocaleString('zh-CN',{maximumFractionDigits:8}) + '%';
    steps.push({label:'实际计奖比例', detail:(r.rateSource.mode === 'direct' ? '' : percent(base) + ' × ') +
      `${table.label}（${factor}） = ${percent(effective)}`});
    standard = {mode:'fixed',output:{...standard.output,value:{kind:'single',value:effective}}};
  }
  const result = computeStandard(standard, inp, ctx, parameters);
  if (result.unsupported) return { steps, final: null, unsupported: result.unsupported };
  let amount = result.amount;
  for (const part of r.extraParts ?? []) {
    steps.push({ label: '追加计算', detail: part.label });
    const extra = computeStandard(part.standard, inp, ctx, parameters);
    if (extra.unsupported) return { steps, final: null, unsupported: extra.unsupported };
    amount = amount == null || extra.amount == null ? null : amount + extra.amount;
  }
  if (amount == null || hasUnknown) return { steps, final: null };
  const grain = grainOf(r, ctx.measures);
  const capScope = grain === 'event' ? 'perEvent' : grain === 'policy' ? 'perPolicy' : grain === null ? 'perObject' : undefined;
  let hasDeferredControls = !!r.organizationPayout?.enabled;
  for (const c of controlsInOrder(r.controls)) {
    if (c.type === 'coefficient' && c.rateTable) continue;
    if (isOrganizationPayoutControl(c) || (grain && isObjectTotalControl(c))) {
      hasDeferredControls = true;
      steps.push({ label: '待汇总核验', detail: controlText(c, ctx) });
      continue;
    }
    if (c.type === 'coefficient') {
      if (c.when) {
        const ok = evalGroup(c.when, inp);
        if (ok == null || (ok && c.value == null)) return { steps: [...steps, { label: c.label, detail: '缺少系数或触发条件', ok: null }], final: null };
        if (ok) { amount *= c.value!; steps.push({ label: c.label, detail: `乘 ${c.value} 后为 ${amount} 元` }); }
      } else {
        const factor = lookupCoefficient(c, inp, ctx, parameters);
        if (factor == null) return {steps, final:null};
        amount *= factor;
        steps.push({label:c.label, detail:`乘 ${factor} 后为 ${amount} 元`});
      }
    } else if (c.type === 'deduct' && c.when.items.length) {
      const ok = evalGroup(c.when, inp);
      if (ok == null) return { steps: [...steps, { label: c.label, detail: '缺少扣减触发条件', ok: null }], final: null };
      if (ok) {
        const value = param(c.value, parameters, '扣减金额');
        if (value == null) return { steps: [...steps, { label: c.label, detail: '缺少扣减金额', ok: null }], final: null };
        amount -= value;
        steps.push({ label: c.label, detail: `扣减后为 ${amount} 元` });
      }
    } else if (c.type === 'cap' && c.measure === 'amount' && c.scope === capScope) {
      const value = param(c.value, parameters, '封顶金额');
      if (value == null) return { steps: [...steps, { label: '封顶', detail: `${controlText(c)}，缺少适用的上限金额`, ok: null }], final: null };
      amount = Math.min(amount, value);
      steps.push({ label: '封顶', detail: `${controlText(c)}，调整后为 ${amount.toLocaleString('zh-CN', { maximumFractionDigits: 8 })} 元` });
    } else if (c.type === 'floor') {
      const value = param(c.value, parameters, '保底金额');
      if (value == null) return { steps: [...steps, { label: '保底', detail: '缺少适用的保底金额', ok: null }], final: null };
      amount = Math.max(amount, value); steps.push({ label: '保底', detail: `按保底规则调整后为 ${amount} 元` });
    } else if (c.type === 'round') {
      const f = 10 ** c.digits;
      amount = (c.mode === 'up' ? Math.ceil : c.mode === 'down' ? Math.floor : Math.round)(amount * f) / f;
    } else if (c.type === 'cap' || c.type === 'times' || c.type === 'quota' || c.type === 'admissionRef') {
      hasDeferredControls = true;
      const label = c.type === 'admissionRef' || (c.type === 'quota' && c.verification) ? '待核对名额名单' : '待汇总核验';
      steps.push({ label, detail: controlText(c, ctx) });
    }
  }
  return { steps, final: Number.isFinite(amount) ? amount : null, hasDeferredControls };
}
