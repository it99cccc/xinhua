/**
 * 本地数据的装载、版本校验与统一写入。
 * 方案数据与全生命周期数据作为一份数据整体保存（一次写入、共用错误处理）；
 * 初始样例仅用于初始化。数据版本和关键结构兼容时，保留本机已经保存的数据。
 */
import type { World } from '@/utils/engine';
import type { Scheme } from '@/types/scheme';
import type { User } from '@/types/lifecycle';
import { retireLegacyDefinitions } from '@/utils/indicatorLib';
import { hasPerm } from '@/utils/guard';
import { canOperate } from '@/utils/lc';
import { hasMasterRules, syncWorld } from '@/utils/masterRules';
import { addBeijingBudgetPools, addBeijingDrafts } from '@/mock/beijingGroup';
import { ensureBranchTestBudgets } from '@/mock/branchTesting';
import { TODAY, buildSeed } from '@/mock/lifecycle';
import { upgradeHebeiPolicyDrafts } from '@/mock/hebeiPolicyReview';
import { addHebeiQuarterBank, completeQuarterEvidence } from '@/mock/hebeiQuarterBank';
import { addHebeiBankDrafts } from '@/mock/hebeiBankDrafts';
import { addHubeiFebBusiness } from '@/mock/hubeiFebBusiness';
import { addHubeiMayBusiness } from '@/mock/hubeiMayBusiness';
import { addRateStepExamples, upgradeWancExample } from '@/mock/rateStepExamples';
import { addXinExamples } from '@/mock/xinExamples';
import { HB2607_MASTER } from '@/mock/hb2607';
import { addDaxinReviewDraft, addHistoricalReviewDrafts } from '@/mock/historicalReviewDrafts';
import { addConsultingReviewDrafts, refreshConsultingPoolReview } from '@/mock/consultingReviewDrafts';
import { addJuneCompositeGroupDraft, addHubeiJuneReviewDrafts, repairHubeiJuneDiscountDraft, restoreJuneInstitutionRules, upgradeHubeiJuneGroupDraft } from '@/mock/hubeiJuneReviewDrafts';

/** 数据结构版本：types/lifecycle.ts、types/scheme.ts 的存储结构调整时递增 */
export const SCHEMA_VERSION = 15;
const PREVIOUS_SCHEMA_VERSION = 14;
/** 可直接沿用的最早结构版本：其后的结构调整都只是新增内容，装载时补齐，不清空已保存的数据 */
const MIN_SCHEMA_VERSION = 14;
/** 无法沿用而需按初始数据重建时，原数据先存入此处，可在系统管理中恢复或导出 */
export const BACKUP_KEY = 'xinhua-plan-lifecycle-backup';
export const DATA_KEY = 'xinhua-plan-lifecycle-data';
export const USER_KEY = 'xinhua-plan-lifecycle-user';
/** 历史版本使用过的存储键，启动时清理 */
const LEGACY_KEYS = ['xinhua-plan-entry-6200-v1', 'xinhua-plan-lifecycle-schemes-v1', 'xinhua-plan-lifecycle-state-v1'];

const HISTORICAL_REVIEW_VERSION = 23;
interface Saved { schemaVersion: number; seedMark: string; schemes: unknown; lc: unknown; historicalReviewLoaded?: true | number; beijingGroupReview?: 1; publicMasterTitles?: 1 }

/** 业务时钟：业务日期 + 当前时分，方案与单据的时间统一取自这里 */
export const clock = () => `${TODAY} ${new Date().toTimeString().slice(0, 5)}`;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** 保存当前版本的初始数据标识，用于区分样例批次。 */
function markOf(seed: World): string {
  const text = JSON.stringify(seed);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}-${text.length}`;
}

/** ref 中出现的键在 val 中都存在且类型一致（向下核对 depth 层） */
function sameShape(ref: unknown, val: unknown, depth: number): boolean {
  if (Array.isArray(ref)) return Array.isArray(val);
  if (!isObj(ref)) return ref == null || typeof ref === typeof val;
  if (!isObj(val)) return false;
  return Object.keys(ref).every((k) => ref[k] === undefined || (val[k] !== undefined && val[k] !== null && (depth <= 0 || sameShape(ref[k], val[k], depth - 1))));
}

/** 关键结构校验：数据集合齐全，系统设置（流程、权限、预警、预算管控等）各项齐全，方案具备基本信息 */
function conforms(seed: World, data: Saved): data is Saved & World {
  if (!Array.isArray(data.schemes) || !data.schemes.length || !isObj(data.lc)) return false;
  if (!data.schemes.every((s) => isObj(s) && typeof s.id === 'string' && typeof s.status === 'string' && isObj(s.basic))) return false;
  const lc = data.lc;
  return Object.keys(seed.lc).every((k) => {
    const ref = (seed.lc as unknown as Record<string, unknown>)[k];
    return k === 'settings' ? sameShape(ref, lc[k], 2) : sameShape(ref, lc[k], 0);
  });
}

let world: World | null = null;
let initialWorld: World;
let seedMark = '';
let storedSnapshot: string | null = null;
let failed = false;
let beijingGroupReview: Saved['beijingGroupReview'];
let publicMasterTitles: Saved['publicMasterTitles'];
let historicalReviewLoaded: Saved['historicalReviewLoaded'];
const subs = new Set<() => void>();

function readWorld(raw: string | null): (Saved & World) | undefined {
  if (!raw) return undefined;
  const data = JSON.parse(raw) as Saved;
  if (!isObj(data) || typeof data.schemaVersion !== 'number' || data.schemaVersion < MIN_SCHEMA_VERSION || data.schemaVersion > SCHEMA_VERSION) return undefined;
  if (conforms(initialWorld, data)) return data;
  // 新版本增加了数据集合或系统设置项：按初始数据补齐缺失部分，已保存的内容保留
  if (isObj(data.lc)) {
    const lc = data.lc; const seedLc = initialWorld.lc as unknown as Record<string, unknown>;
    const fill = (ref: unknown, val: Record<string, unknown>, key: string, depth: number) => {
      if (val[key] === undefined || val[key] === null) { val[key] = structuredClone(ref); return; }
      if (depth > 0 && isObj(ref) && isObj(val[key])) Object.keys(ref).forEach((k) => fill(ref[k], val[key] as Record<string, unknown>, k, depth - 1));
    };
    Object.keys(seedLc).forEach((k) => fill(seedLc[k], lc, k, k === 'settings' ? 2 : 0));
    if (conforms(initialWorld, data)) return data;
  }
  return undefined;
}

/** 本机是否留有重建前的数据备份 */
export const hasBackup = () => { try { return !!localStorage.getItem(BACKUP_KEY); } catch { return false; } };
/** 导出当前全部数据（方案、指标、单据、预算与系统设置） */
export function exportData(): string {
  boot();
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, seedMark, beijingGroupReview, publicMasterTitles, schemes: world!.schemes, lc: world!.lc, ...(historicalReviewLoaded ? { historicalReviewLoaded } : {}), exportedAt: clock() });
}
/** 导入数据文件：校验通过后整体替换当前数据；替换前的数据留作备份 */
export function importData(raw: string): { ok: boolean; reason?: string } {
  let opened: (Saved & World) | undefined;
  try { opened = readWorld(raw); } catch { return { ok: false, reason: '文件内容无法识别，请选择由本系统导出的数据文件' }; }
  if (!opened) return { ok: false, reason: '数据文件的版本或结构与当前系统不一致，无法导入' };
  try {
    const current = localStorage.getItem(DATA_KEY);
    if (current) localStorage.setItem(BACKUP_KEY, current);
    localStorage.setItem(DATA_KEY, raw);
  } catch { return { ok: false, reason: '浏览器存储空间不足，导入未完成' }; }
  world = null; boot(); subs.forEach((f) => f());
  return { ok: true };
}
/** 用备份替换当前数据（当前数据与备份互换，可再次换回） */
export function restoreBackup(): { ok: boolean; reason?: string } {
  let raw: string | null = null;
  try { raw = localStorage.getItem(BACKUP_KEY); } catch { /* 忽略 */ }
  if (!raw) return { ok: false, reason: '没有可恢复的备份' };
  return importData(raw);
}

function save(): 'saved' | 'failed' | 'conflict' {
  if (!world) return 'failed';
  try {
    if (failed && localStorage.getItem(DATA_KEY) !== storedSnapshot) return 'conflict';
    const data: Saved = {
      schemaVersion: SCHEMA_VERSION, seedMark, beijingGroupReview, publicMasterTitles, schemes: world.schemes, lc: world.lc,
      ...(historicalReviewLoaded ? { historicalReviewLoaded } : {}),
    };
    const raw = JSON.stringify(data);
    localStorage.setItem(DATA_KEY, raw);
    storedSnapshot = raw;
    failed = false;
    return 'saved';
  } catch {
    failed = true;
    return 'failed';
  }
}

function loadHistoricalReviews(next: World, version: Saved['historicalReviewLoaded']) {
  historicalReviewLoaded = version;
  if (typeof version === 'number' && version >= HISTORICAL_REVIEW_VERSION) return false;
  // 持续万C样例由统计方式“达标次数”改为引用达标统计类指标：仅替换仍为旧写法的该草稿
  upgradeWancExample(next, clock());
  // 目标达成率、达标次数、档内递增的四个子方案草稿（已存在则跳过）
  addRateStepExamples(next, clock());
  // 统计范围与统计方式专项：鑫人力（四个奖励项）、二季度月均鑫人力两个子方案草稿（已存在则跳过）
  addXinExamples(next, clock());
  if (version === 22 || version === 21 || version === 20) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  if (version === 18 || version === 19) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  if (version === 17) {
    completeQuarterEvidence(next);
    historicalReviewLoaded = HISTORICAL_REVIEW_VERSION;
    return true;
  }
  addHebeiQuarterBank(next, clock());
  if (version === 16) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  if (version === 15) {
    const rules = next.lc.masters.find(m => m.id === 'M-HEBEI-BANK-2026')?.rules;
    if (rules?.version === 1) {
      for (const c of rules.carrier.productScope ?? []) {
        if (c.field.kind === 'dimension' && c.op === 'isFalse' &&
            ((c.id === 'mutual' && c.field.dimensionId === 'D04-15') ||
             (c.id === 'cooling' && c.field.dimensionId === 'D04-12'))) c.op = 'isTrue';
      }
      rules.version++;
    }
    historicalReviewLoaded = HISTORICAL_REVIEW_VERSION;
    return true;
  }
  addHebeiBankDrafts(next, clock());
  if (version === 14) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  // Upgrade the existing February draft only if moving its multiplier preserves calculation order.
  if (version === 13) {
    const s = next.schemes.find(item => item.id === 'S-HB-2602-LONG' && item.status === 'draft');
    const r = s?.rewards.find(item => item.id === 'fee');
    const table = r?.controls[0];
    if (r?.standard.mode === 'fixed' && r.standard.output.type === 'rate' && !r.rateSource && !r.extraParts?.length &&
        r.controls.length === 1 && table?.type === 'coefficient' && table.id === 'attainment' && !table.when && !table.phase) {
      r.rateSource = {tableId:table.id, mode:'multiply'};
      table.rateTable = true;
    }
    historicalReviewLoaded = HISTORICAL_REVIEW_VERSION;
    return true;
  }
  addHubeiFebBusiness(next, clock());
  if (version === 12) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  addHubeiMayBusiness(next, clock());
  if (version === 11) { historicalReviewLoaded = HISTORICAL_REVIEW_VERSION; return true; }
  if (typeof version === 'number' && version < 10) restoreJuneInstitutionRules(next);
  const now = clock();
  if (version === 9 || version === 10) {
    addJuneCompositeGroupDraft(next, now);
    historicalReviewLoaded = HISTORICAL_REVIEW_VERSION;
    return true;
  }
  if (version === true) addDaxinReviewDraft(next, now);
  else if (typeof version !== 'number' || version < 2) addHistoricalReviewDrafts(next, initialWorld, now);
  if (typeof version !== 'number' || version < 3) addConsultingReviewDrafts(next, now);
  if (typeof version !== 'number' || version < 4) refreshConsultingPoolReview(next);
  if (typeof version !== 'number' || version < 5) addHubeiJuneReviewDrafts(next, now);
  if (version === 5) repairHubeiJuneDiscountDraft(next);
  if (version === 5 || version === 6) upgradeHubeiJuneGroupDraft(next);
  const rules = next.lc.masters.find((m) => m.id === HB2607_MASTER)?.rules;
  // 仅校正原演示版计税强度。用户保存过的主规则和已有的个别调整保留。
  if (rules?.version === 1 && rules.updatedAt === '2026-11-28 14:10' &&
      rules.strength.tax === 'default' && rules.carrier.settlement.tax === '合并佣金计税' &&
      !next.schemes.some((s) => s.masterRules?.masterId === HB2607_MASTER && s.masterRules.overrides.tax)) {
    delete rules.strength.tax;
    rules.version += 1;
    rules.updatedAt = now;
    rules.updatedBy = '系统更新';
  }
  upgradeMasterRules(next, now);
  addJuneCompositeGroupDraft(next, now);
  historicalReviewLoaded = HISTORICAL_REVIEW_VERSION;
  return true;
}

/** 只为指定演示主方案补入缺失规则，子方案编辑记录不决定主方案能否升级。 */
function upgradeMasterRules(next: World, now: string) {
  const master = next.lc.masters.find(({ id }) => id === HB2607_MASTER);
  const seed = initialWorld.lc.masters.find(({ id }) => id === HB2607_MASTER)?.rules;
  if (!master || !seed || hasMasterRules(master)) return;

  const rules = structuredClone(seed);
  rules.version = (master.rules?.version ?? 0) + 1;
  master.rules = rules;
  const children = new Set(next.lc.runtimes.filter((r) => r.masterId === master.id && r.kind === 'rule').map((r) => r.schemeId));
  for (const s of next.schemes) {
    if (s.status !== 'draft' || !children.has(s.change?.fromId ?? s.id)) continue;
    const old = s.settlement.interpretation?.trim();
    if (old && old !== rules.carrier.settlement.interpretation) {
      next.lc.logs.unshift({ time: now, user: '系统更新', action: '沿用主方案解释与修订', target: s.basic.name + '，原登记：' + old });
    }
  }
}

// 本地与演示站共用一次性名称迁移，保留之后由经办人编辑的名称。

function adopt(opened?: Saved & World) {
  const next = opened ? { schemes: opened.schemes, lc: opened.lc } : initialWorld;
  const addBeijing = opened?.beijingGroupReview !== 1;
  if (addBeijing) {
    addBeijingBudgetPools(next);
    addBeijingDrafts(next);
  }
  beijingGroupReview = 1;
  const migrated = opened?.schemaVersion === PREVIOUS_SCHEMA_VERSION;
  const reviewsAdded = loadHistoricalReviews(next, opened?.historicalReviewLoaded);
  const budgetsAdded = ensureBranchTestBudgets(next.lc);
  if (reviewsAdded) upgradeHebeiPolicyDrafts(next);
  publicMasterTitles = opened?.publicMasterTitles;
  const renameMasters = !publicMasterTitles;
  if (renameMasters) {
    for (const master of next.lc.masters) {
      if (!master.name.includes('湖北')) continue;
      master.name = master.name.replace(/湖北省?(?:分公司)?/g, '').replace(/【\s*】|（\s*）|\(\s*\)/g, '').trim() || master.code || master.id;
    }
    publicMasterTitles = 1;
  }
  // 历史数据不随指标库更新改动：已建立的自定义指标保持原状态（如需随基础指标停用，可恢复为 retireLegacyDefinitions(next.lc.indicators)）
  const retired = 0; void retireLegacyDefinitions;
  world = syncWorld(next);
  if (budgetsAdded || retired || addBeijing || migrated || reviewsAdded || renameMasters || world !== next) save();
  return world;
}

function load(): World {
  initialWorld = buildSeed();
  seedMark = markOf(initialWorld);
  storedSnapshot = null;
  failed = false;
  try { LEGACY_KEYS.forEach((k) => localStorage.removeItem(k)); } catch { /* 本地存储不可用时仅在内存中运行 */ }
  let opened: (Saved & World) | undefined;
  try {
    storedSnapshot = localStorage.getItem(DATA_KEY);
    opened = readWorld(storedSnapshot);
  } catch { /* 数据损坏时按初始数据重建 */ }
  // 已保存的数据无法沿用时先留备份，再按初始数据重建
  if (!opened && storedSnapshot) { try { localStorage.setItem(BACKUP_KEY, storedSnapshot); } catch { /* 空间不足时不留备份 */ } }
  return adopt(opened);
}

/** 当前数据（首次调用时装载） */
export function boot(): World {
  if (!world) world = load();
  return world;
}
/** 整体提交一次数据变更：更新内存、写入本地、通知界面 */
export function commit(next: World) {
  // 主方案通用规则：草稿子方案随主方案同步（改规则、改奖励对象、新建或复制子方案后均在此对齐）
  world = syncWorld(next);
  save();
  subs.forEach((f) => f());
}
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** 最近一次本地写入是否失败（存储空间不足等） */
export const persistFailed = () => failed;

/** 整库写入失败时，判断当前方案与上次成功保存的内容是否一致。 */
export function hasUnsavedScheme(scheme: Scheme): boolean {
  if (!failed) return false;
  try {
    const saved = readWorld(storedSnapshot)?.schemes.find(({ id }) => id === scheme.id);
    return JSON.stringify(saved) !== JSON.stringify(scheme);
  } catch {
    return true;
  }
}

/** 查询其他页签也能打开的最近保存版本。 */
export function hasSavedScheme(schemeId: string): boolean {
  try {
    return !!readWorld(localStorage.getItem(DATA_KEY))?.schemes.some(({ id }) => id === schemeId);
  } catch {
    return false;
  }
}

function saveDisjointDraft(schemeId: string, user: User): 'saved' | 'failed' | 'conflict' {
  if (!world) return 'failed';
  try {
    const saved = readWorld(storedSnapshot);
    const latestRaw = localStorage.getItem(DATA_KEY);
    const latest = readWorld(latestRaw);
    if (!saved || !latest) return 'conflict';

    const draft = world.schemes.find(({ id }) => id === schemeId);
    const original = saved.schemes.find(({ id }) => id === schemeId);
    const latestDraft = latest.schemes.find(({ id }) => id === schemeId);
    if (draft?.status !== 'draft' || original?.status !== 'draft' || JSON.stringify(original) !== JSON.stringify(latestDraft)) return 'conflict';
    if (!canOperate(user, draft.basic.orgId, draft.basic.channel) || !hasPerm(latest.lc, user, 'plan.edit')) return 'conflict';

    // 重试只处理当前草稿单独写入失败的情况。审批、预算等业务记录继续按原路径处理冲突。
    const baselineRecords = JSON.stringify(saved.lc);
    if (baselineRecords !== JSON.stringify(world.lc) || baselineRecords !== JSON.stringify(latest.lc)) return 'conflict';
    const otherSchemes = (schemes: Scheme[]) => schemes.filter(({ id }) => id !== schemeId);
    if (JSON.stringify(otherSchemes(world.schemes)) !== JSON.stringify(otherSchemes(saved.schemes))) return 'conflict';

    const schemes = latest.schemes.map(item => item.id === schemeId ? draft : item);
    const raw = JSON.stringify({ ...latest, schemes });
    if (localStorage.getItem(DATA_KEY) !== latestRaw) return 'conflict';
    localStorage.setItem(DATA_KEY, raw);
    world = { schemes, lc: latest.lc };
    historicalReviewLoaded = latest.historicalReviewLoaded;
    beijingGroupReview = latest.beijingGroupReview;
    publicMasterTitles = latest.publicMasterTitles;
    storedSnapshot = raw;
    failed = false;
    return 'saved';
  } catch {
    return 'failed';
  }
}

/** 重试当前页签尚未写入的草稿，保留其他页签已经保存的版本。 */
export function retrySave(draftContext?: { schemeId: string; user: User }) {
  if (!failed) return 'saved';
  let result = save();
  if (result === 'conflict' && draftContext) result = saveDisjointDraft(draftContext.schemeId, draftContext.user);
  subs.forEach((f) => f());
  return result;
}

/** 重新从本地装载并校验（本地数据被其他窗口改写后使用）；校验不通过时按初始数据重建 */
export function reload() {
  world = null;
  boot();
  subs.forEach((f) => f());
}

/** 其他页签保存后刷新内存，避免下一次编辑使用旧的整库副本。 */
export function refreshSavedWorld(): World {
  const current = boot();
  if (failed) return current;
  let raw: string | null;
  let updated: (Saved & World) | undefined;
  try {
    raw = localStorage.getItem(DATA_KEY);
    if (raw === storedSnapshot) return current;
    updated = readWorld(raw);
  } catch { return current; }
  if (!updated) return current;
  storedSnapshot = raw;
  const next = adopt(updated);
  subs.forEach((f) => f());
  return next;
}

/** 恢复初始数据：清除本机保存的方案、单据、预算数据与登录身份，按初始数据重建 */
export function restore() {
  try { [DATA_KEY, USER_KEY, ...LEGACY_KEYS].forEach((k) => localStorage.removeItem(k)); } catch { /* 忽略 */ }
  try { sessionStorage.removeItem(USER_KEY); } catch { /* 忽略 */ }
  world = null;
  failed = false;
  boot();
  subs.forEach((f) => f());
}
export function resetAll() {
  restore();
  try { window.location.reload(); } catch { /* 忽略 */ }
}
