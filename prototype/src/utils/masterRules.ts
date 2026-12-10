/**
 * 主方案通用规则与子方案继承。
 *
 * 主方案登记对全部子方案统一生效的规则（Master.rules）；子方案继承，不重复配置：
 *   对象与范围类  人员/机构筛选、参加门槛、业绩认定、保单范围
 *   兑现与控制类  兑现方式与通道、计税方式、兑现凭证、退出追回与补还、解释与修订
 *   子方案之间    不可兼得 / 择高享受、主方案总额上限
 *
 * 规则强度两档：统一执行（子方案不可改）/ 默认沿用（子方案可调整，须填写原因，审批时单独列出）。
 * 规则不设适用范围：对全部子方案生效；只对人员有意义的规则（人员属性、人员指标门槛、离职/解约、计税）
 * 遇到奖励对象为机构的子方案时，由系统判为不适用。
 *
 * 继承是引用而非复制：草稿子方案随主方案同步（syncWorld，在数据装载与每次提交时执行）；
 * 非草稿的子方案停在提交立项时的规则版本，主方案此后的修改通过方案变更生效。
 * 同步把规则写到子方案自身的字段上并打 master 标记，计算、检查与方案说明不需要另行处理继承。
 */
import type { Condition, ConditionGroup, Measure, Scheme } from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import type { LCState, Master, MasterRules, RuleStrength, User } from '@/types/lifecycle';
import { dimensions, paramsOfSource } from '@/mock/library';
import { blankScheme } from './blank';
import { conditionText, fmtMoney, groupText, schemeCtx } from './describe';
import {
  addScope, caliberKey, milestoneKind, objectFilters, objectThresholds, policyDeadlines, policyText, schemeMeasureIdUsed, takeOfIndicatorStat,
  setDeadlineFor, setObjectConditions, setPolicy, setProductScope, takeKey, type DeadlineValue,
} from './fixedRules';
import { PAY_CHANNELS, SETTLE_METHODS, effectivePayChannels, labelOf } from './labels';
import { measureLocations } from './measureUsage';
import { BizError, type Ctx } from './engine';
import { hasPerm } from './guard';
import { canOperate } from './lc';

export type RuleSection = 'filter' | 'threshold' | 'policy' | 'product' | 'method' | 'channels' | 'tax' | 'evidence' | 'clawback' | 'interpretation';
export type RuleGroup = 'scope' | 'settle';

export const SECTION_NAME: Record<RuleSection, string> = {
  filter: '人员/机构筛选', threshold: '参加门槛', policy: '业绩认定', product: '保单范围',
  method: '兑现方式', channels: '兑现通道', tax: '计税方式', evidence: '兑现凭证', clawback: '退出、追回与补还', interpretation: '解释与修订',
};
export const GROUP_NAME: Record<RuleGroup, string> = { scope: '对象与范围', settle: '兑现与控制' };
export const STRENGTH_NAME: Record<RuleStrength, string> = { lock: '统一执行', default: '默认沿用' };
export const RELATION_NAME: Record<MasterRules['relations'][number]['relation'], string> = { exclusive: '不可兼得', highest: '择高享受' };
export const CAP_OVERFLOW_NAME: Record<string, string> = { prorate: '同比例折算', priority: '分层兑付', truncate: '先到先得、额满即止', warn: '仅预警、人工处理' };

export interface MasterRule {
  key: string;
  section: RuleSection;
  group: RuleGroup;
  /** 规则名称（筛选项名、触发情形…） */
  name: string;
  /** 规则内容 */
  text: string;
  strength: RuleStrength;
  /** 只对该类奖励对象有意义；不设 = 两类对象都适用 */
  audience?: 'person' | 'org';
}

const dimOf = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
const dimension = (id: string) => dimensions.find((d) => d.id === id);

/** 规则内容的载体：与子方案同结构的空白方案 */
export function emptyRules(m: Pick<Master, 'id' | 'orgId' | 'channel' | 'periodStart' | 'periodEnd'>): MasterRules {
  const carrier = blankScheme(`MR-${m.id}`, { name: '', dept: '' } as User, m.orgId, m.channel);
  carrier.updatedBy = '';
  carrier.basic.periodStart = m.periodStart;
  carrier.basic.periodEnd = m.periodEnd;
  return { version: 0, carrier, strength: {}, relations: [] };
}

const splitText = (text: string): [string, string] => { const i = text.indexOf(' '); return i > 0 ? [text.slice(0, i), text.slice(i + 1).trim()] : [text, '']; };

/** 筛选项只对哪类对象有意义 */
function dimAudience(id: string): MasterRule['audience'] {
  const d = dimension(id);
  if (d?.objectTypes?.length === 1) return d.objectTypes[0];
  return d?.group === '人员' ? 'person' : d?.group === '组织' ? 'org' : undefined;
}

export function evidenceText(st: Pick<Scheme['settlement'], 'evidence' | 'evidenceNote'>): string {
  return [st.evidence.join('、'), st.evidenceNote?.trim()].filter(Boolean).join('；');
}
export function methodText(st: Pick<Scheme['settlement'], 'method' | 'channels'>): string {
  return labelOf(SETTLE_METHODS, st.method);
}

/** 主方案的规则清单（对象与范围类、兑现与控制类） */
export function masterRuleList(rules: MasterRules | undefined): MasterRule[] {
  if (!rules) return [];
  const { carrier, strength } = rules;
  const ctx = schemeCtx(carrier);
  const st = carrier.settlement;
  const of = (key: string): RuleStrength => strength[key] ?? 'lock';
  const out: MasterRule[] = [];
  objectFilters(carrier).forEach((c) => {
    const [name, text] = splitText(conditionText(c, ctx));
    out.push({ key: `filter:${c.id}`, section: 'filter', group: 'scope', name, text, strength: of(`filter:${c.id}`), audience: dimAudience(dimOf(c)) });
  });
  objectThresholds(carrier).forEach((x) => {
    const text = isGroup(x) ? groupText(x, ctx) : conditionText(x, ctx);
    out.push({ key: `threshold:${x.id}`, section: 'threshold', group: 'scope', name: isGroup(x) ? x.label || '参加门槛' : splitText(text)[0], text: isGroup(x) ? text : splitText(text)[1], strength: of(`threshold:${x.id}`), audience: 'person' });
  });
  if (carrier.policy) out.push({ key: 'policy', section: 'policy', group: 'scope', name: '业绩认定', text: policyText(carrier.policy, carrier), strength: of('policy') });
  (carrier.productScope ?? []).forEach((c) => {
    const [name, text] = splitText(conditionText(c, ctx));
    out.push({ key: `product:${c.id}`, section: 'product', group: 'scope', name, text, strength: of(`product:${c.id}`) });
  });
  if (st.method) out.push({ key: 'method', section: 'method', group: 'settle', name: '兑现方式', text: methodText(st), strength: of('method') });
  if (st.channels.length) out.push({ key: 'channels', section: 'channels', group: 'settle', name: '兑现通道',
    text: st.channels.map((x) => labelOf(PAY_CHANNELS, x)).join('、'), strength: st.method === 'reimburse' && of('method') === 'lock' ? 'lock' : strength.channels ?? of('method') });
  if (st.taxConfirmed) out.push({ key: 'tax', section: 'tax', group: 'settle', name: '计税方式', text: st.tax, strength: of('tax'), audience: 'person' });
  if (evidenceText(st)) out.push({ key: 'evidence', section: 'evidence', group: 'settle', name: '兑现凭证', text: evidenceText(st), strength: of('evidence') });
  st.clawbacks.forEach((c) => out.push({
    key: `clawback:${c.id}`, section: 'clawback', group: 'settle', name: c.trigger, text: [c.action, c.note?.trim()].filter(Boolean).join('；'),
    strength: of(`clawback:${c.id}`), audience: c.trigger === '离职/解约' ? 'person' : undefined,
  }));
  if (st.interpretation?.trim()) out.push({ key: 'interpretation', section: 'interpretation', group: 'settle', name: '解释与修订', text: st.interpretation.trim(), strength: of('interpretation') });
  return out;
}

export const hasMasterRules = (m: Pick<Master, 'rules'> | undefined) =>
  !!m?.rules && (masterRuleList(m.rules).length > 0 || m.rules.relations.length > 0 || !!m.rules.cap?.amount || !!m.rules.defaults?.crossPolicy || !!m.rules.defaults?.overflow);

/** 方案的执行台账；变更草稿取原方案的 */
const runtimeOf = (lc: Pick<LCState, 'runtimes'>, s: Pick<Scheme, 'id' | 'change'>) =>
  lc.runtimes.find((r) => r.schemeId === s.id) ?? (s.change ? lc.runtimes.find((r) => r.schemeId === s.change!.fromId) : undefined);

/** 子方案所属的主方案（变更草稿按原方案归属） */
export const masterOf = (lc: Pick<LCState, 'masters' | 'runtimes'>, s: Pick<Scheme, 'id' | 'change'>) => {
  const rt = runtimeOf(lc, s);
  return rt && rt.kind !== 'ledger' ? lc.masters.find((m) => m.id === rt.masterId) : undefined;
};

const applies = (rule: MasterRule, s: Scheme) => !rule.audience || rule.audience === s.participants.objectType;

export type RuleState = 'locked' | 'default' | 'adjusted' | 'na';
export interface InheritedRule extends MasterRule { state: RuleState; override?: NonNullable<Scheme['masterRules']>['overrides'][string] }

/** 子方案眼中的主方案规则：带锁、可调整、已调整、不适用 */
export function inheritedRules(s: Scheme, m: Master | undefined): InheritedRule[] {
  return masterRuleList(m?.rules).map((rule) => {
    const override = s.masterRules?.overrides[rule.key];
    const state: RuleState = !applies(rule, s) ? 'na' : rule.strength === 'lock' ? 'locked' : override ? 'adjusted' : 'default';
    return { ...rule, state, ...(state === 'adjusted' ? { override } : {}) };
  });
}

/**
 * 页面上展示的继承规则。草稿、或规则版本与主方案一致时取主方案现行规则；
 * 已提交且主方案此后有更新的，只列出本方案按原版本带入的条目（以本方案自身内容为准）。
 */
export function shownRules(s: Scheme, m: Master | undefined): InheritedRule[] {
  if (!m || !hasMasterRules(m)) return [];
  if (s.status === 'draft' || s.masterRules?.version === m.rules!.version) return s.status !== 'draft' && s.masterRules?.masterId !== m.id ? [] : inheritedRules(s, m);
  const ctx = schemeCtx(s);
  const out: InheritedRule[] = [];
  const push = (key: string | undefined, name: string, text: string) => {
    if (!key) return;
    const section = key.split(':')[0] as RuleSection;
    out.push({ key, section, group: ['filter', 'threshold', 'policy', 'product'].includes(section) ? 'scope' : 'settle', name, text, strength: 'lock', state: 'locked' });
  };
  objectFilters(s).forEach((c) => { const [name, text] = splitText(conditionText(c, ctx)); push(c.master, name, text); });
  objectThresholds(s).forEach((x) => { const text = isGroup(x) ? groupText(x, ctx) : conditionText(x, ctx); push(x.master, isGroup(x) ? x.label || '参加门槛' : splitText(text)[0], isGroup(x) ? text : splitText(text)[1]); });
  (s.productScope ?? []).forEach((c) => { const [name, text] = splitText(conditionText(c, ctx)); push(c.master, name, text); });
  s.settlement.clawbacks.forEach((c) => push(c.master, c.trigger, [c.action, c.note?.trim()].filter(Boolean).join('；')));
  return out;
}

/** 该规则在本方案是否由主方案管住（界面不可直接修改） */
export const ruleHeld = (rules: InheritedRule[], key: string) => rules.some((r) => r.key === key && (r.state === 'locked' || r.state === 'default'));

/* ------------------------------------------------------------------ */
/* 同步：把主方案规则写到子方案字段                                     */
/* ------------------------------------------------------------------ */

const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v);
const condSig = (c: Condition) => JSON.stringify(sortKeys({ f: c.field, o: c.op, v: Array.isArray(c.value) && c.op !== 'between' ? [...c.value].map((x) => JSON.stringify(x)).sort() : c.value ?? null, b: c.bounds ?? null }));
/** 条件（组）签名：引用的指标按口径与取值方式比较，不看 id */
function itemSig(x: Condition | ConditionGroup, measures: Measure[]): string {
  if (isGroup(x)) return JSON.stringify({ l: x.logic, i: x.items.map((y) => itemSig(y, measures)).sort() });
  if (x.field.kind !== 'measure') return condSig(x);
  const id = x.field.measureId;
  const m = measures.find((y) => y.id === id);
  return JSON.stringify({ m: m ? [caliberKey(m), takeKey(m)] : id, o: x.op, v: x.value ?? null, b: x.bounds ?? null });
}

/** 门槛引用的指标取值落到子方案：已有同口径、同取值方式的直接沿用，否则带入 */
function measureParameters(m: Measure) {
  return (paramsOfSource(m.source) ?? []).flatMap(p => {
    const value = m.source.params?.[p.key];
    return p.type === 'measure' && typeof value === 'string' ? [{ key: p.key, id: value }] : [];
  });
}

function landMeasure(s: Scheme, carrier: Scheme, measureId: string, brought: Set<string>, path = new Set<string>()): string {
  const cm = carrier.measures.find((m) => m.id === measureId);
  if (!cm) return measureId;
  if (path.has(measureId)) throw new BizError('参加门槛的指标参数存在循环引用');
  const next = structuredClone(cm);
  const scope = carrier.participants.scopes.find(x => x.id === cm.scopeId);
  if (scope && scope.relation !== 'self') next.scopeId = addScope(s, scope.relation, scope.level);
  const period = cm.period;
  if (period?.mode === 'milestone') {
    const follow = carrier.basic.milestones.find(ms => ms.id === period.milestoneId)?.follow;
    if (follow) next.period = takeOfIndicatorStat(s, { relation: 'self', period: follow }).period ?? undefined;
  }
  for (const p of measureParameters(cm)) {
    next.source.params![p.key] = landMeasure(s, carrier, p.id, brought, new Set(path).add(measureId));
  }
  const ck = caliberKey(next); const tk = takeKey(next);
  const hit = s.measures.find((m) => caliberKey(m) === ck && takeKey(m) === tk && (!next.ref || (m.ref?.id === next.ref.id && m.ref.version === next.ref.version)));
  if (hit) return hit.id;
  let id = cm.id;
  for (let n = 2; schemeMeasureIdUsed(s, id); n++) id = `${cm.id}${n}`;
  s.measures.push({ ...next, id });
  brought.add(id);
  return id;
}

function landItem<T extends Condition | ConditionGroup>(x: T, key: string, s: Scheme, carrier: Scheme, brought: Set<string>, top = true): T {
  const copy = { ...structuredClone(x), id: `mr-${x.id}` } as T;
  if (top) copy.master = key; else delete copy.master;
  if (isGroup(copy)) copy.items = (x as ConditionGroup).items.map((y) => landItem(y, key, s, carrier, brought, false));
  else if (copy.field.kind === 'measure') copy.field = { kind: 'measure', measureId: landMeasure(s, carrier, copy.field.measureId, brought) };
  return copy;
}

const itemMeasureIds = (x: Condition | ConditionGroup): string[] =>
  (isGroup(x) ? x.items.flatMap(itemMeasureIds) : x.field.kind === 'measure' ? [x.field.measureId] : []);

/** 业绩认定签名：归属日期、各项截止时间、其他日期要求 */
function policySig(s: Scheme): string {
  const p = s.policy;
  if (!p) return '';
  const nodes = policyDeadlines(p).map((d) => { const n = s.basic.milestones.find((x) => x.id === d.nodeId); return [d.dimensionId, n ? milestoneKind(n) : '', n?.rule?.monthOffset ?? null, n?.rule?.day ?? null, n?.end ?? null]; });
  return JSON.stringify([p.basis, p.additionalDateWindow, p.coolingCutoff && [p.coolingCutoff.audience,p.coolingCutoff.days,p.coolingCutoff.inheritedEnd ?? s.basic.periodEnd], nodes.sort((a, b) => String(a[0]).localeCompare(String(b[0]))), (p.dates ?? []).map(condSig).sort()]);
}

function landPolicy(s: Scheme, carrier: Scheme) {
  if (!carrier.policy || policySig(s) === policySig(carrier)) return;
  const wanted = policyDeadlines(carrier.policy);
  policyDeadlines(s.policy).filter((d) => !wanted.some((w) => w.dimensionId === d.dimensionId)).forEach((d) => setDeadlineFor(s, d.dimensionId, null));
  wanted.forEach((w) => {
    const node = carrier.basic.milestones.find((x) => x.id === w.nodeId);
    if (!node) return;
    const value: DeadlineValue = milestoneKind(node) === 'monthly' && node.rule ? { kind: 'monthly', monthOffset: node.rule.monthOffset, day: node.rule.day } : { kind: 'deadline', end: node.end ?? null };
    setDeadlineFor(s, w.dimensionId, value);
  });
  const next = { ...(s.policy ?? { basis: null }), basis: carrier.policy.basis };
  if (carrier.policy.additionalDateWindow) next.additionalDateWindow = structuredClone(carrier.policy.additionalDateWindow);
  else delete next.additionalDateWindow;
  if (carrier.policy.coolingCutoff) next.coolingCutoff = { ...carrier.policy.coolingCutoff, inheritedEnd: carrier.basic.periodEnd ?? undefined };
  else delete next.coolingCutoff;
  if (carrier.policy.dates?.length) next.dates = structuredClone(carrier.policy.dates).map((c) => ({ ...c, id: `mr-${c.id}` })); else delete next.dates;
  setPolicy(s, next);
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 把主方案规则同步到一个子方案（就地修改）。只应对草稿调用。
 * peers：同一主方案下的其他子方案，用于写入“子方案之间的关系”。
 */
export function syncMasterRules(s: Scheme, m: Master | undefined, peers: Pick<Scheme, 'id' | 'basic'>[] = []) {
  const rules = m?.rules;
  const prev = s.masterRules;
  const list = masterRuleList(rules);
  const byKey = new Map(list.map((r) => [r.key, r]));
  const carrier = rules?.carrier;

  // 调整只对“默认沿用”的现行规则有效
  const overrides = Object.fromEntries(Object.entries(prev?.overrides ?? {}).filter(([key]) => byKey.get(key)?.strength === 'default' && applies(byKey.get(key)!, s)));
  if (!prev?.independentChannels && overrides.method && byKey.get('channels')?.strength === 'default' && !overrides.channels) {
    overrides.channels = { ...overrides.method };
  }
  /** 需要写入子方案的规则 */
  const live = (key: string) => { const r = byKey.get(key); return !!r && applies(r, s) && !overrides[key]; };
  /** 已有内容中归本方案自己管理的：未标记的，以及已调整的 */
  const own = <T extends { master?: string }>(x: T) => !x.master || !!overrides[x.master];
  /** 规则已从主方案取消：此前调整过的留作本方案自己的设置 */
  const settle = <T extends { master?: string }>(x: T): T => { if (x.master && !byKey.has(x.master)) { const y = { ...x }; delete y.master; return y; } return x; };
  const wasOverridden = (key?: string) => !!key && !!prev?.overrides[key];

  // 人员/机构筛选、参加门槛
  const brought = new Set<string>(prev?.measures ?? []);
  const filterRules = carrier ? objectFilters(carrier).filter((c) => live(`filter:${c.id}`)) : [];
  const thresholdRules = carrier ? objectThresholds(carrier).filter((x) => live(`threshold:${x.id}`)) : [];
  const landedFilters = filterRules.map((c) => landItem(c, `filter:${c.id}`, s, carrier!, brought));
  const landedThresholds = thresholdRules.map((x) => landItem(x, `threshold:${x.id}`, s, carrier!, brought));
  const filterSigs = new Set(landedFilters.map(condSig));
  const thresholdSigs = new Set(landedThresholds.map((x) => itemSig(x, s.measures)));
  const keepItem = (x: Condition | ConditionGroup) => own(x) || (!byKey.has(x.master!) && wasOverridden(x.master));
  const ownFilters = objectFilters(s).filter(keepItem).map(settle).filter((c) => !!c.master || !filterSigs.has(condSig(c)));
  const ownThresholds = objectThresholds(s).filter(keepItem).map(settle).filter((x) => !!x.master || !thresholdSigs.has(itemSig(x, s.measures)));
  const nextItems = [...landedFilters, ...ownFilters, ...landedThresholds, ...ownThresholds];
  if (!sameJson(nextItems, s.participants.eligibility.items)) setObjectConditions(s, [...landedFilters, ...ownFilters], [...landedThresholds, ...ownThresholds]);

  // 随门槛带入、现已无人使用的指标取值
  const needed = new Set([...landedThresholds, ...ownThresholds].flatMap(itemMeasureIds));
  [...brought].forEach((id) => {
    if (!s.measures.some((x) => x.id === id)) { brought.delete(id); return; }
    if (needed.has(id) || measureLocations(s, id).length) return;
    s.measures = s.measures.filter((x) => x.id !== id);
    brought.delete(id);
  });

  // 保单范围
  const productRules = (carrier?.productScope ?? []).filter((c) => live(`product:${c.id}`));
  const landedProduct = productRules.map((c): Condition => ({ ...structuredClone(c), id: `mr-${c.id}`, master: `product:${c.id}` }));
  const productSigs = new Set(landedProduct.map(condSig));
  const ownProduct = (s.productScope ?? []).filter(keepItem).map(settle).filter((c) => !!c.master || !productSigs.has(condSig(c)));
  const nextProduct = [...landedProduct, ...ownProduct];
  if (!sameJson(nextProduct, s.productScope ?? [])) setProductScope(s, nextProduct);

  // 业绩认定
  if (carrier && live('policy')) landPolicy(s, carrier);

  // 兑现与控制
  const st = s.settlement;
  if (carrier && live('method')) st.method = carrier.settlement.method;
  if (carrier && live('channels')) {
    if (!sameJson(st.channels, carrier.settlement.channels)) st.channels = [...carrier.settlement.channels];
  } else if (st.method === 'reimburse' && !sameJson(st.channels, ['费用报销'])) {
    st.channels = ['费用报销'];
  }
  if (carrier && live('tax')) { st.tax = carrier.settlement.tax; st.taxConfirmed = true; }
  if (carrier && live('evidence')) {
    if (!sameJson(st.evidence, carrier.settlement.evidence)) st.evidence = [...carrier.settlement.evidence];
    if (carrier.settlement.evidenceNote?.trim()) st.evidenceNote = carrier.settlement.evidenceNote; else delete st.evidenceNote;
  }
  if (carrier && live('interpretation')) st.interpretation = carrier.settlement.interpretation;
  const landedClaw = (carrier?.settlement.clawbacks ?? []).filter((c) => live(`clawback:${c.id}`))
    .map((c) => ({ id: `mr-${c.id}`, trigger: c.trigger, action: c.action, ...(c.note ? { note: c.note } : {}), master: `clawback:${c.id}` }));
  const ownClaw = st.clawbacks.filter((c) => own(c) || (!byKey.has(c.master!) && wasOverridden(c.master))).map(settle)
    .filter((c) => !!c.master || !landedClaw.some((x) => x.trigger === c.trigger && (x.action === c.action || c.preset)));
  const nextClaw = [...landedClaw, ...ownClaw];
  if (!sameJson(nextClaw, st.clawbacks)) st.clawbacks = nextClaw;

  // 子方案之间的关系
  const landedCross = (rules?.relations ?? []).flatMap((r) => {
    const otherId = r.a === s.id ? r.b : r.b === s.id ? r.a : undefined;
    const other = peers.find((x) => x.id === otherId);
    return other ? [{ schemeId: other.id, schemeName: other.basic.name || '（未命名）', relation: r.relation, ...(r.note ? { note: r.note } : {}), master: `relation:${r.id}` }] : [];
  });
  const ownCross = st.crossScheme.filter((x) => !x.master).filter((x) => !landedCross.some((y) => y.schemeId === x.schemeId));
  const hadLanded = st.crossScheme.some((x) => x.master);
  const nextCross = [...landedCross, ...ownCross];
  if (!sameJson(nextCross, st.crossScheme)) st.crossScheme = nextCross;
  let crossPrev = prev?.crossPrev;
  if (landedCross.length && st.crossSchemePolicy !== 'specified') { crossPrev = st.crossSchemePolicy; st.crossSchemePolicy = 'specified'; }
  else if (!landedCross.length && hadLanded && !ownCross.length && st.crossSchemePolicy === 'specified') { st.crossSchemePolicy = crossPrev ?? 'allBoth'; crossPrev = undefined; }
  else if (!landedCross.length) crossPrev = undefined;

  const defaults: NonNullable<MasterRules['defaults']> = {};
  const oldDefaults = prev?.defaults;
  // 只填空白或更新上次带入的值。已有指定例外及经办人修改过的值优先。
  if (!st.crossScheme.length && (!st.crossSchemePolicy || (oldDefaults?.crossPolicy && st.crossSchemePolicy === oldDefaults.crossPolicy))) {
    st.crossSchemePolicy = rules?.defaults?.crossPolicy ?? null;
    if (st.crossSchemePolicy === 'allBoth') defaults.crossPolicy = 'allBoth';
  }
  if (!st.schemeCap.overflow || (oldDefaults?.overflow && st.schemeCap.overflow === oldDefaults.overflow)) {
    st.schemeCap.overflow = rules?.defaults?.overflow ?? null;
    if (st.schemeCap.overflow) defaults.overflow = st.schemeCap.overflow;
  }

  if (!m || !hasMasterRules(m)) {
    if (prev && !Object.keys(prev.overrides).length) delete s.masterRules;
    else if (prev) s.masterRules = { masterId: prev.masterId, version: rules?.version ?? prev.version, overrides: {} };
    return;
  }
  const na = list.filter((r) => !applies(r, s)).map((r) => r.key);
  s.masterRules = {
    masterId: m.id, version: rules!.version, overrides, independentChannels: true,
    ...(na.length ? { na } : {}),
    ...(brought.size ? { measures: [...brought] } : {}),
    ...(crossPrev !== undefined ? { crossPrev } : {}),
    ...(Object.keys(defaults).length ? { defaults } : {}),
  };
}

/** 全部草稿子方案与所属主方案的规则对齐；有变化的方案换成新对象，其余保持原引用 */
export function syncWorld<W extends { lc: Pick<LCState, 'masters' | 'runtimes'>; schemes: Scheme[] }>(world: W): W {
  const withRules = new Set(world.lc.masters.filter(hasMasterRules).map((m) => m.id));
  let changed = false;
  const schemes = world.schemes.map((s) => {
    if (s.status !== 'draft') return s;
    const rt = runtimeOf(world.lc, s);
    const m = rt && world.lc.masters.find(x => x.id === rt.masterId);
    const group = m?.sharedBudgets?.find(g => g.schemeIds.includes(rt!.schemeId));
    const budget = group && { id: group.id, name: group.name, amount: group.amount, masterId: m!.id };
    const inheritRules = rt && rt.kind !== 'ledger' && (withRules.has(rt.masterId) || !!s.masterRules);
    const routingChanged = !!m && !sameJson(m.channelRouting, s.basic.channelRouting);
    if (!inheritRules && !routingChanged && sameJson(budget, s.basic.sharedBudget)) return s;
    const next = structuredClone(s);
    if (routingChanged) {
      if (m?.channelRouting) next.basic.channelRouting = { ...m.channelRouting };
      else delete next.basic.channelRouting;
    }
    if (budget) next.basic.sharedBudget = budget; else delete next.basic.sharedBudget;
    if (inheritRules) {
      const peerIds = new Set(world.lc.runtimes.filter(r => r.masterId === rt.masterId && r.schemeId !== rt.schemeId).map(r => r.schemeId));
      syncMasterRules(next, m, world.schemes.filter(x => peerIds.has(x.id)));
    }
    if (sameJson(next, s)) return s;
    changed = true;
    return next;
  });
  return changed ? { ...world, schemes } : world;
}

/* ------------------------------------------------------------------ */
/* 子方案对“默认沿用”规则的调整                                         */
/* ------------------------------------------------------------------ */

/** 调整一条默认沿用的规则：登记原因；此后该规则在本方案按本方案的设置执行 */
export function overrideRule(s: Scheme, m: Master, key: string, reason: string, stamp: { at: string; by: string }) {
  const rule = masterRuleList(m.rules).find((r) => r.key === key);
  if (!rule || rule.strength !== 'default' || !reason.trim()) return;
  const state = s.masterRules ?? (s.masterRules = { masterId: m.id, version: m.rules!.version, overrides: {} });
  state.overrides[key] = { reason: reason.trim(), at: stamp.at, by: stamp.by, from: [rule.name, rule.text].filter(Boolean).join(' ') };
}

/** 恢复沿用主方案规定：清除本方案对该规则的设置，由同步重新带入 */
export function restoreRule(s: Scheme, m: Master, key: string) {
  if (!s.masterRules?.overrides[key]) return;
  delete s.masterRules.overrides[key];
  const carrier = m.rules?.carrier;
  const [section, id] = key.split(':');
  const dim = (list: Condition[]) => { const c = list.find((x) => x.id === id); return c ? dimOf(c) : ''; };
  if (section === 'filter' && carrier) {
    const d = dim(objectFilters(carrier));
    setObjectConditions(s, objectFilters(s).filter((c) => c.master !== key && !(d && !c.master && dimOf(c) === d)), objectThresholds(s));
  } else if (section === 'threshold') {
    setObjectConditions(s, objectFilters(s), objectThresholds(s).filter((x) => x.master !== key));
  } else if (section === 'product' && carrier) {
    const d = dim(carrier.productScope ?? []);
    setProductScope(s, (s.productScope ?? []).filter((c) => c.master !== key && !(d && !c.master && dimOf(c) === d)));
  } else if (section === 'clawback') {
    s.settlement.clawbacks = s.settlement.clawbacks.filter((c) => c.master !== key);
  }
}

/** 子方案现行设置的文字（用于对照主方案规定） */
function currentText(s: Scheme, rule: MasterRule): string {
  const ctx = schemeCtx(s);
  const st = s.settlement;
  const [section] = rule.key.split(':');
  switch (section) {
    case 'filter': { const hit = objectFilters(s).filter((c) => c.master === rule.key); return hit.length ? hit.map((c) => conditionText(c, ctx)).join('；') : '未设置'; }
    case 'threshold': { const hit = objectThresholds(s).filter((x) => x.master === rule.key); return hit.length ? hit.map((x) => (isGroup(x) ? groupText(x, ctx) : conditionText(x, ctx))).join('；') : '未设置'; }
    case 'product': { const hit = (s.productScope ?? []).filter((c) => c.master === rule.key); return hit.length ? hit.map((c) => conditionText(c, ctx)).join('；') : '未设置'; }
    case 'clawback': { const hit = st.clawbacks.filter((c) => c.master === rule.key); return hit.length ? hit.map((c) => `${c.trigger} ${c.action}`).join('；') : '未设置'; }
    case 'policy': return policyText(s.policy, s);
    case 'method': return methodText(st) || '未设置';
    case 'channels': return effectivePayChannels(s).join('、') || '非现金奖励，无资金通道';
    case 'tax': return st.tax;
    case 'evidence': return evidenceText(st) || '未设置';
    default: return st.interpretation?.trim() || '未设置';
  }
}

export interface Deviation { key: string; section: RuleSection; name: string; from: string; now: string; reason: string; by: string; at: string }
/** 与主方案不一致的规则（审批时单独列出） */
export function deviations(s: Scheme, m: Master | undefined): Deviation[] {
  return shownRules(s, m).filter((r) => r.state === 'adjusted' && r.override).map((r) => ({
    key: r.key, section: r.section, name: r.name, from: [r.name, r.text].filter(Boolean).join(' '), now: currentText(s, r),
    reason: r.override!.reason, by: r.override!.by, at: r.override!.at,
  }));
}

/** 本方案自己设置的内容与主方案规则落在同一筛选项上 */
export function masterConflicts(s: Scheme, m: Master | undefined): { section: 'filter' | 'product'; name: string }[] {
  const carrier = m?.rules?.carrier;
  if (!carrier) return [];
  const rules = inheritedRules(s, m);
  const out: { section: 'filter' | 'product'; name: string }[] = [];
  const scan = (section: 'filter' | 'product', masterList: Condition[], ownList: Condition[]) => masterList.forEach((c) => {
    if (!ruleHeld(rules, `${section}:${c.id}`)) return;
    if (ownList.some((x) => !x.master && dimOf(x) === dimOf(c))) out.push({ section, name: dimension(dimOf(c))?.name ?? '' });
  });
  scan('filter', objectFilters(carrier), objectFilters(s));
  scan('product', carrier.productScope ?? [], s.productScope ?? []);
  return out;
}

/** 非草稿的子方案停在提交立项时的规则版本：主方案此后有更新时给出提示 */
export function staleMasterRules(s: Scheme, m: Master | undefined): { from: number; to: number } | undefined {
  if (s.status === 'draft' || !m || !hasMasterRules(m)) return undefined;
  const from = s.masterRules?.masterId === m.id ? s.masterRules.version : 0;
  return m.rules!.version > from ? { from, to: m.rules!.version } : undefined;
}

/** 主方案总额上限与子方案预算合计 */
export function masterCapUsage(m: Master | undefined, kids: Pick<Scheme, 'basic' | 'status'>[]): { cap: number; total: number; over: boolean } | undefined {
  const cap = m?.rules?.cap?.amount;
  if (!cap) return undefined;
  const budgets = new Map<string, number>();
  let total = 0;
  for (const s of kids.filter(s => !['terminated', 'archived'].includes(s.status))) {
    if (s.basic.sharedBudget) budgets.set(s.basic.sharedBudget.id, s.basic.sharedBudget.amount);
    else if (!s.basic.budgetUnlimited) total += s.basic.budgetAmount ?? 0;
  }
  for (const amount of budgets.values()) total += amount;
  return { cap, total, over: total > cap };
}

export function capText(rules: MasterRules | undefined): string {
  const cap = rules?.cap;
  if (!cap?.amount) return '';
  return `全部子方案合计不超过 ${fmtMoney(cap.amount)}${cap.overflow ? `，超出时${CAP_OVERFLOW_NAME[cap.overflow]}` : ''}`;
}

/** 方案说明中的“主方案通用条款”：本方案继承的规则逐条列出 */
export function masterClauseLines(s: Scheme, m: Master | undefined, peers: Pick<Scheme, 'id' | 'basic'>[] = []): string[] {
  if (!m || !hasMasterRules(m)) return [];
  const lines = shownRules(s, m).filter((r) => r.state !== 'na').map((r) => {
    const body = `${SECTION_NAME[r.section]}：${[r.name === SECTION_NAME[r.section] ? '' : r.name, r.text].filter(Boolean).join(' ')}`;
    return r.state === 'adjusted' ? `${body}（本方案已调整，原因：${r.override?.reason ?? ''}）` : `${body}（${STRENGTH_NAME[r.strength]}）`;
  });
  m.rules!.relations.forEach((r) => {
    const otherId = r.a === s.id ? r.b : r.b === s.id ? r.a : undefined;
    const other = peers.find((x) => x.id === otherId);
    if (other) lines.push(`与子方案「${other.basic.name}」${RELATION_NAME[r.relation]}${r.note ? `（${r.note}）` : ''}`);
  });
  if (capText(m.rules)) lines.push(`主方案总额上限：${capText(m.rules)}`);
  return lines;
}

/* ------------------------------------------------------------------ */
/* 主方案保存通用规则                                                   */
/* ------------------------------------------------------------------ */

/** 规则内容是否有变化（不比较版本与保存信息） */
export const rulesChanged = (a: MasterRules | undefined, b: MasterRules) => {
  const core = (r: MasterRules | undefined) => (r ? JSON.stringify([r.carrier.participants.eligibility.items, r.carrier.measures, r.carrier.policy ?? null, r.carrier.basic.milestones, r.carrier.productScope ?? [], r.carrier.settlement, r.strength, r.relations, r.cap ?? null, r.defaults?.crossPolicy ?? null, r.defaults?.overflow ?? null]) : '');
  return core(a) !== core(b);
};

/** 清理不再对应任何规则的强度登记、指向已不存在子方案的关系 */
export function tidyRules(rules: MasterRules, kidIds: string[]): MasterRules {
  const keys = new Set(masterRuleList(rules).map((r) => r.key));
  const used = new Set(objectThresholds(rules.carrier).flatMap(itemMeasureIds));
  for (const id of used) {
    const m = rules.carrier.measures.find(item => item.id === id);
    if (m) measureParameters(m).forEach(p => used.add(p.id));
  }
  rules.carrier.measures = rules.carrier.measures.filter((x) => used.has(x.id));
  return {
    ...rules,
    strength: Object.fromEntries(Object.entries(rules.strength).filter(([key, v]) => keys.has(key) && (v === 'default' || key === 'channels'))),
    relations: rules.relations.filter((r) => r.a && r.b && r.a !== r.b && kidIds.includes(r.a) && kidIds.includes(r.b)),
    ...(rules.cap?.amount ? { cap: rules.cap } : { cap: undefined }),
  };
}

/** 保存主方案通用规则：内容有变化时版本递增；草稿子方案在提交数据时同步，已立项的不受影响 */
export function saveMasterRules(c: Ctx, masterId: string, rules: MasterRules): boolean {
  const lc = c.w.lc;
  const m = lc.masters.find((x) => x.id === masterId);
  if (!m) throw new BizError('主方案不存在');
  if (!canOperate(c.user, m.orgId, m.channel) || !hasPerm(lc, c.user, 'plan.edit')) throw new BizError('只能维护本机构、本渠道主方案的通用规则');
  const kidIds = lc.runtimes.filter((r) => r.masterId === masterId).map((r) => r.schemeId);
  const next = tidyRules(structuredClone(rules), kidIds);
  if (!rulesChanged(m.rules, next)) return false;
  next.version = (m.rules?.version ?? 0) + 1;
  next.updatedAt = c.now;
  next.updatedBy = `${c.user.name}（${c.user.dept}）`;
  m.rules = next;
  lc.logs.unshift({ time: c.now, user: next.updatedBy, action: '维护主方案通用规则', target: `${m.name}（规则 v${next.version}）` });
  return true;
}
