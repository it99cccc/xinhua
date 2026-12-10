/**
 * P04 方案 · 对象与范围
 * 本步回答两个问题，分两个区块：
 *   一、对象——按人员或机构计奖；领取方式在兑现与控制设置。
 *       人员筛选（机构筛选）：一行一个筛选项＋取值，筛选项与取值同指标库，常用项一点即加；只奖励主管时添加“职级”。
 *       参加门槛：对象须先达到的指标要求（指标 ≥ 值），选填，对全部奖励项生效。
 *   二、统计范围——算谁的业务。以归集关系登记（本人、直接增员、所辖团队、负责网点等），默认只有“本人”；
 *       奖励项从已登记的范围中选用。被统计对象的筛选在对应范围内设置，指标自带条件也在同处显示。
 *   统计期间与业绩认定——算哪段时间的业务。默认只有“方案期间”；只统计其中一段时在此增加，奖励项、指标处选用。
 *       业绩认定（归属日期、签收与回单截止、其他日期要求）全方案一份。
 *   保单范围——计入哪些保单（保单属性）。全方案一份；指标自身限定了的维度以指标为准。
 * 一个子方案只有一类对象；同一业绩还要奖励其他角色时另建子方案。
 * 对象类型为人员时预置“离职/解约 → 未兑现部分不予兑现”；切换为机构时移除未修改的预置行（决策 25）。
 */
import { ThresholdShortcuts } from '@/components/ThresholdShortcuts';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, App, AutoComplete, Button, Card, ConfigProvider, Dropdown, Flex, Input, InputNumber, Modal, Radio, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { DeleteOutlined, InfoCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { useScheme } from './SchemeShell';
import { PageHeader, DataStatusTag } from '@/components/common';
import { ConditionBuilder, ConditionList, newId } from '@/components/ConditionBuilder';
import { PeriodEditor } from '@/components/PeriodEditor';
import { CarriedRow, usePolicyRules } from '@/components/PolicyRules';
import { carriedLimits, condKey, fromText } from '@/utils/indicatorLib';
import { conditionValueProblem } from '@/utils/conditions';
import { TimeRuleForm } from '@/components/FixedAreas';
import { confirmCopyDate, copyDateKey, copyDatePending, policyCopyDateKeys, scopeCopyDateKeys, scopeCopyDatesNeedSync } from '@/utils/checks';
import { isGroup } from '@/types/scheme';
import type { Condition, ConditionGroup } from '@/types/scheme';
import { MeasureUseCtx } from '@/components/MeasureHub';
import { PRODUCT_COMMON_IDS, PRODUCT_DIM_IDS, setProductConversions, setProductDedupes, setProductScope, setScopeMembers, addMilestone, applyDates, applyObjectScopeChanges, applyPolicy, periodUsers, policyNodeIds, policyText, productApplies, removeStatPeriod, setStatPeriod, SCOPE_RELATIONS, SELF_SCOPE, scopeLevels, scopeMember, canPickMember, MEMBER_OPTIONS, addScope, inheritedScopeMembers, objectConditionConflicts, objectFilters, objectLevelFilterProblem, objectName, objectScopeChanges, objectThresholds, relationChoices, removeScope, savedOrgSettings, scopeMemberUseChanges, scopeName, scopeOf, scopeUsers, setObjectConditions, setPopulationMode, setRewardObjectType, subordinateLevels, subordinateScopeProblem } from '@/utils/fixedRules';
import { measureReferences, measureUses, scopeMeasureReferences } from '@/utils/measureUsage';
import { forgetCopiedScopeLists } from '@/utils/dataReadiness';
import { conditionText, measureName, periodText, rewardMeasureIds, scopeText, statPeriodOptions } from '@/utils/describe';
import { activeDimensions, dimensions, flatOrgs, indicators } from '@/mock/library';
import { CONV_COMMON, DEDUPE_KEEPS, DEDUPE_KEYS, DEDUPE_PRESETS, DEDUPE_SCOPES, convText, dedupeText, isRestConv, pctOf } from '@/utils/caliberRules';
import type { OrgLevel, Participants as P, Scheme, StatScope } from '@/types/scheme';
import { ISSUE_FOCUS, OBJECT_TYPES, ORG_UNIT_LEVELS, PARTICIPANT_ROSTER_NAME, PRESET_LEAVE_CLAWBACK, TEAM_LEVELS, labelOf } from '@/utils/labels';
import CopyScopeNotice from './CopyScopeNotice';
import { HeldValue, InheritedRows, MasterRulesBanner, useInherited } from '@/components/MasterRules';

/** 未修改的预置离职行 */
const isUntouchedPreset = (c: Scheme['settlement']['clawbacks'][number]) =>
  !!c.preset && c.trigger === PRESET_LEAVE_CLAWBACK.trigger && c.action === PRESET_LEAVE_CLAWBACK.action;

const periodReferences = (draft: Scheme, entry: NonNullable<Scheme['statPeriods']>[number]) => {
  const { rewards, measures, savedMeasures, installmentRewards } = periodUsers(draft, entry.spec, entry.id);
  const references = measureReferences(draft, measures);
  const activeCount = references.filter(({ active }) => active).length;
  const savedCount = references.length - activeCount + savedMeasures.length;
  const summary = [rewards.length ? `${rewards.length} 个奖励项` : '', activeCount ? `${activeCount} 个指标` : '',
    savedCount ? `${savedCount} 个暂存指标` : '', installmentRewards.length ? `${installmentRewards.length} 个奖励项的分期兑现` : ''].filter(Boolean).join('、');
  return { rewards, measures, references, savedMeasures, installmentRewards, summary };
};

export default function Participants({ only }: { only?: string[] } = {}) {
  /** 一屏版“条件限制”：人员约束（属性条件 + 指标要求）与保单约束（保单条件 + 业绩日期要求）两张清单 */
  const cons = !!only?.includes('constraints');
  const show = (key: string) => !only || only.includes(key) || (cons && (key === 'filters' || key === 'product'));
  const { modal, message } = App.useApp();
  const navigate = useNavigate();
  const { scheme, update, readonly } = useScheme();
  const p = scheme.participants;
  const bySubOrg = scheme.rewards.filter((reward) => reward.calculationGrain === 'subOrg' || reward.calculationGrain === 'unit');
  const scopeRewards = (scopeId: string) => bySubOrg.filter((reward) => reward.calculationScopeId === scopeId);
  const scopePayoutRewards = (scopeId: string) => scheme.rewards.filter(({ organizationPayout }) =>
    organizationPayout?.enabled && organizationPayout.scopeId === scopeId);
  const isOrg = p.objectType === 'org';
  const filterTitle = cons ? (isOrg ? '机构约束' : '人员约束') : isOrg ? '机构筛选' : '人员筛选';
  // 对象条件 = 属性筛选（一行一个筛选项）＋ 参加门槛（指标达到多少）
  const filters = objectFilters(scheme);
  const thresholds = objectThresholds(scheme);
  // 继承自主方案的规则：带锁显示，不进入本方案的可编辑列表
  const inh = useInherited();
  const ownFilters = filters.filter((c) => !inh.held(c.master));
  const ownThresholds = thresholds.filter((x) => !inh.held(x.master));
  const heldOf = <T extends { master?: string }>(list: T[]) => list.filter((x) => inh.held(x.master));
  const filterConflicts = objectConditionConflicts(filters, p.objectType);
  const thresholdConflicts = objectConditionConflicts(thresholds, p.objectType);
  const levelConflict = objectLevelFilterProblem(scheme);
  const filterDims = activeDimensions.filter((d) => d.id !== 'D05-27' && d.group === (isOrg ? '组织' : '人员')
    && (!d.objectTypes?.length || d.objectTypes.includes(p.objectType)));
  const dimName = (id: string) => activeDimensions.find((d) => d.id === id)?.name ?? id;
  /** 常用筛选项：一点即加，带出最常见的取值 */
  const common: { id: string; op?: Condition['op']; value?: (s: Scheme) => unknown; bounds?: Condition['bounds'] }[] = isOrg
    ? [{ id: 'D05-29' }, { id: 'NEW-02' }]
    : [
      { id: 'D05-04', op: 'in' },
      { id: 'D05-08', op: 'eq', value: () => '在职' },
      { id: 'D05-03', op: 'between', value: (s) => [s.basic.periodStart, s.basic.periodEnd], bounds: '[]' },
      { id: 'D05-09', op: 'in', value: () => ['首次入司'] },
      { id: 'D05-25', op: 'in' },
      { id: 'D05-15', op: 'eq', value: (s) => (s.basic.channel !== '通用' ? s.basic.channel : undefined) },
    ];
  const [policyOpen, setPolicyOpen] = useState(false);
  const [showOptionalProduct, setShowOptionalProduct] = useState(false);
  const [listEdit, setListEdit] = useState<{ scopeId: string; name: string } | null>(null);
  const [filterEdit, setFilterEdit] = useState<{ schemeId: string; scopeId: string; original: Condition[]; draft: Condition[] } | null>(null);
  /** 统计期间：默认只有方案期间；另行登记的在奖励项、指标处选用 */
  const periods = scheme.statPeriods ?? [];
  const periodOptions = statPeriodOptions(scheme);
  const schemePeriodUsers = scheme.rewards.filter((r) => r.period.mode === 'scheme').length;
  const policyPending = [
    ...policyNodeIds(scheme).map((id) => copyDateKey.milestone(id)),
    ...policyCopyDateKeys(scheme),
  ].filter((key) => copyDatePending(scheme, key));
  /** 方案级折算：本方案特别规定的计入比例，登记在保单范围区块，写入各业绩指标 */
  type SConv = NonNullable<Scheme['productConversions']>[number];
  const convList = scheme.productConversions ?? [];
  const convRules = convList.filter((c) => !isRestConv(c));
  const convRest = convList.find(isRestConv);
  const hasConvertible = scheme.measures.some((m) => indicators.find((i) => i.id === m.source.indicatorId)?.perf && productApplies(m.source.indicatorId));
  /** 适用指标：方案折算整块一个设置（写到每条折算上），缺省＝全部业绩指标 */
  const perfMeasures = scheme.measures.filter((m) => indicators.find((i) => i.id === m.source.indicatorId)?.perf && productApplies(m.source.indicatorId));
  const perfOptions = perfMeasures.map((m) => ({ value: m.id, label: measureName(m, scheme.measures) }));
  const convScope = convList[0]?.measureIds;
  const withScope = <T extends { measureIds?: string[] }>(c: T, ids: string[] | undefined): T => { const n = { ...c }; if (ids?.length) n.measureIds = ids; else delete n.measureIds; return n; };
  const putConv = (rules: SConv[], rest: SConv | undefined) => update((x) => setProductConversions(x, [...rules, ...(rest ? [rest] : [])].map((c) => withScope(c, convScope))));
  const setConvScope = (ids: string[]) => update((x) => setProductConversions(x, (x.productConversions ?? []).map((c) => withScope(c, ids))));
  type SDedupe = NonNullable<Scheme['productDedupes']>[number];
  const dedupeList = scheme.productDedupes ?? [];
  const putDedupe = (list: SDedupe[]) => update((x) => setProductDedupes(x, list));
  const editDedupe = (id: string, patch: Partial<SDedupe>) => putDedupe(dedupeList.map((d) => (d.id === id ? withScope({ ...d, ...patch }, 'measureIds' in patch ? patch.measureIds : d.measureIds) : d)));
  const editConv = (id: string, patch: Partial<SConv>) => putConv(convRules.map((c) => { if (c.id !== id) return c; const n = { ...c, ...patch }; return { ...n, label: convText(n.condition, n.factor) }; }), convRest);
  const addConv = (dimensionId: string) => { const d = dimensions.find((x) => x.id === dimensionId); if (!d) return; const multi = d.operators.includes('in'); putConv([...convRules, { id: newId('cv'), condition: [{ id: newId('c'), field: { kind: 'dimension', dimensionId }, op: multi ? 'in' : d.operators[0], ...(multi ? { value: [] } : {}) }], factor: 1, label: '' }], convRest); };
  const addPeriod = () => update((x) => {
    const mid = addMilestone(x, { name: '', kind: 'range', start: null, end: null });
    const list = x.statPeriods ?? (x.statPeriods = []);
    let id = `sp${list.length + 1}`; while (list.some((y) => y.id === id)) id += 'x';
    list.push({ id, spec: { mode: 'milestone', milestoneId: mid } });
  });
  const dropPeriod = (sp: NonNullable<Scheme['statPeriods']>[number]) => {
    const { references, rewards, savedMeasures, installmentRewards, summary } = periodReferences(scheme, sp);
    if (!summary) {
      update((draft) => {
        const current = draft.statPeriods?.find((item) => item.id === sp.id);
        if (!current) return;
        if (periodReferences(draft, current).summary) {
          message.info('该期间已有引用，请核对最新配置后再删除。');
          return;
        }
        removeStatPeriod(draft, sp.id);
      });
      return;
    }
    const firstRef = references[0];
    modal.info({
      title: '统计期间正在使用',
      content: <>
        <Typography.Paragraph>{periodText(sp.spec, scheme)}</Typography.Paragraph>
        <ul>
          {rewards.map((reward) => <li key={reward.id}>奖励项 · {reward.name}</li>)}
          {installmentRewards.map((reward) => <li key={`installment-${reward.id}`}>分期兑现 · {reward.name}</li>)}
          {references.map(({ measure, labels }) => <li key={measure.id}>{measureName(measure, scheme.measures)} · {labels.join('、')}</li>)}
          {savedMeasures.map((measure) => <li key={measure.id}>{measureName(measure, scheme.measures)} · 暂存的统计范围</li>)}
        </ul>
        <Typography.Paragraph>{installmentRewards.length ? '请先在相关奖励项的分期兑现中改选时间节点，再删除。' : savedMeasures.length || references.some(({ saved }) => saved)
          ? '请先恢复相关暂存设置并改选统计期间，再删除。'
          : '请先在引用位置改选统计期间，再删除。'}</Typography.Paragraph>
      </>,
      okText: firstRef ? '查看指标引用' : '知道了',
      onOk: firstRef ? () => navigate(`/schemes/${scheme.id}/measures?focus=${encodeURIComponent(`measure-${firstRef.measure.id}`)}`) : undefined,
    });
  };
  /** 参加门槛只选指标；已有的“新人、非新人分设”中的人员属性仍可显示 */
  const thresholdDims = (() => { const ids: string[] = []; const walk = (it: Condition | ConditionGroup) => { if (isGroup(it)) it.items.forEach(walk); else if (it.field.kind === 'dimension') ids.push(it.field.dimensionId); }; ownThresholds.forEach(walk); return [...new Set(ids)]; })();
  const dimCond = (id: string): Condition => { const d = activeDimensions.find((y) => y.id === id); return { id: newId('c'), field: { kind: 'dimension', dimensionId: id }, op: d?.operators.includes('in') ? 'in' : d?.operators[0] ?? 'in' }; };
  const product = scheme.productScope ?? [];
  const productUsed = new Set(product.map((c) => (c.field.kind === 'dimension' ? c.field.dimensionId : '')));
  const carried = carriedLimits(scheme);
  const hasProductMeasures = scheme.measures.some((measure) => productApplies(measure.source.indicatorId));
  const hasProductContext = hasProductMeasures || product.length > 0 || carried.policy.length > 0 || convList.length > 0 || dedupeList.length > 0;
  const showProduct = hasProductContext || (!readonly && showOptionalProduct);
  const cDim = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
  const polKeys = new Set(carried.policy.map((k) => k.key));
  /** 方案行与指标自带条件相同：合并显示为一行“全方案生效” */
  const ownProduct = product.filter((c) => !inh.held(c.master));
  const mergedP = ownProduct.filter((c) => polKeys.has(condKey(c)));
  const rules = usePolicyRules(ownProduct.filter((c) => !mergedP.includes(c)), (v) => { if (!readonly) update((x) => setProductScope(x, [...heldOf(x.productScope ?? []), ...v, ...mergedP])); }, { readonly, hideStatus: carried.policy.some((k) => k.dim === 'D04-11' && k.all) });
  carried.policy.filter((k) => k.all).forEach((k) => productUsed.add(k.dim));
  const [expandedScopes, setExpandedScopes] = useState<Set<string>>(new Set());
  const relatedLevels = subordinateLevels(p.orgLevel).map((value) => ({ value, label: value }));
  const focusSection = (id: string) => {
    const section = document.getElementById(id);
    section?.scrollIntoView({ block: 'start' });
    section?.focus({ preventScroll: true });
  };
  /** 其他统计范围的人员筛选：可选人员、机构属性 */
  const scopeDims = activeDimensions.filter((d) => d.id !== 'D05-27' && (d.group === '人员' || d.group === '组织'));
  const SCOPE_COMMON = ['D05-04', 'D05-08', 'D05-03', 'D05-09'];
  const addFilter = (id: string) => update((x) => {
    const d = activeDimensions.find((y) => y.id === id); if (!d) return;
    const c = common.find((y) => y.id === id);
    const op = c?.op && d.operators.includes(c.op) ? c.op : d.operators.includes('in') ? 'in' : d.operators[0];
    setObjectConditions(x, [...objectFilters(x), { id: newId('c'), field: { kind: 'dimension', dimensionId: id }, op, value: c?.value?.(x), ...(c?.bounds ? { bounds: c.bounds } : {}) }], objectThresholds(x));
  });
  const objectText = (o: P['objectType']) => labelOf(OBJECT_TYPES, o);
  const referencedScopes = (draft: Scheme, scopes: StatScope[]) =>
    scopes.filter((scope) => scopeMeasureReferences(draft, scope.id).length);

  const changeObject = (next: P['objectType']) => {
    if (readonly || next === p.objectType) return;
    if (next === 'person' && bySubOrg.length) {
      const reward = bySubOrg[0];
      modal.info({
        title: '先调整逐个下辖机构计奖',
        content: `奖励项「${reward.name}」正在逐个下辖机构计奖。请先调整计算单位，再切换为人员。`,
        okText: '查看奖励项',
        onOk: () => navigate(`/schemes/${scheme.id}/rewards/${reward.id}`),
      });
      return;
    }
    const { suspend, restore, restoreMeasures } = objectScopeChanges(scheme, next);
    const referenced = referencedScopes(scheme, suspend);
    if (referenced.length) {
      modal.confirm({
        title: '先调整已引用的统计范围',
        content: `以下统计范围关联的指标仍有现行或暂存引用：${referenced.map((sc) => scopeName(sc, p.objectType)).join('、')}。请先核对指标引用，再调整对象类型。`,
        okText: '查看指标引用',
        cancelText: '关闭',
        onOk: () => navigate(`/schemes/${scheme.id}/measures`),
      });
      return;
    }
    const scopeInUse = scheme.measures.some((m) => measureUses(scheme, m.id).length);
    const selfScopeInUse = scopeUsers(scheme, SELF_SCOPE).some((m) => measureUses(scheme, m.id).length);
    const hasConditions = p.eligibility.items.length > 0;
    const conflicts = objectConditionConflicts(p.eligibility.items, next);
    const savesOrgFields = next === 'person' && (!!p.orgLevel || !!scheme.settlement.redistribution?.trim());
    const restoresOrgFields = next === 'org' ? savedOrgSettings(scheme) : undefined;
    const cbs = scheme.settlement.clawbacks;
    const dropPreset = next === 'org' && cbs.some(isUntouchedPreset);
    const addPreset = scheme.status === 'draft' && next !== 'org' && p.objectType === 'org'
      && !cbs.some((c) => c.trigger === PRESET_LEAVE_CLAWBACK.trigger)
      && !(scheme.settlement.removedPresets ?? []).some((x) => x.trigger === PRESET_LEAVE_CLAWBACK.trigger);
    const apply = () => update((draft) => {
      if (draft.participants.objectType !== p.objectType
        || (next === 'person' && draft.rewards.some((reward) => reward.calculationGrain === 'subOrg'))
        || referencedScopes(draft, objectScopeChanges(draft, next).suspend).length) {
        message.warning('方案设置已更新，请重新核对后切换对象。');
        return;
      }
      applyObjectScopeChanges(draft, next);
      setRewardObjectType(draft, next);
      if (dropPreset) draft.settlement.clawbacks = draft.settlement.clawbacks.filter((c) => !isUntouchedPreset(c));
      if (addPreset) draft.settlement.clawbacks.push({ id: newId('cb'), ...PRESET_LEAVE_CLAWBACK, preset: true });
    });
    if (!hasConditions && !suspend.length && !restore.length && !dropPreset && !addPreset && !savesOrgFields && !restoresOrgFields && !scopeInUse) { apply(); return; }
    modal.confirm({
      title: `调整对象类型为${objectText(next)}`,
      okText: '确认调整',
      cancelText: '保持原设置',
      content: <Space orientation="vertical" style={{ marginTop: 8 }}>
        {suspend.length > 0 && <Typography.Text>以下统计范围将暂存在本草稿中：{suspend.map((sc) => scopeName(sc, p.objectType)).join('、')}。</Typography.Text>}
        {restore.length > 0 && <Typography.Text>切回{objectText(next)}后将恢复以下统计范围：{restore.map((sc) => scopeName(sc, next)).join('、')}。</Typography.Text>}
        {suspend.some((scope) => scopeUsers(scheme, scope.id).length) && <Typography.Text>这些范围下尚未使用的指标口径也会一并暂存。</Typography.Text>}
        {restoreMeasures.length > 0 && <Typography.Text>同时恢复 {restoreMeasures.length} 个暂存的指标口径。</Typography.Text>}
        {scopeInUse && <Typography.Text>{selfScopeInUse
          ? `默认统计范围将从「${scopeName(scopeOf(scheme, SELF_SCOPE), p.objectType)}」改为「${scopeName(scopeOf(scheme, SELF_SCOPE), next)}」，请核对引用指标。`
          : '对象类型调整后，请重新核对引用指标的统计范围。'}</Typography.Text>}
        {savesOrgFields && <Typography.Text>机构层级及已填写的二次分配办法将暂存，切回机构时可恢复。</Typography.Text>}
        {restoresOrgFields && <Typography.Text>将恢复原机构层级及已填写的二次分配办法，请核对后使用。</Typography.Text>}
        {conflicts.length > 0
          ? <Typography.Text type="warning">「{conflicts.join('、')}」将保留为待处理条件。请在提交前调整这些条件。</Typography.Text>
          : hasConditions && <Typography.Text>现有参与条件会保留，请核对其适用范围。</Typography.Text>}
        {dropPreset && <Typography.Text>机构对象不适用“离职/解约 → 未兑现部分不予兑现”，退出、追回与补还中的预置行将移除。</Typography.Text>}
        {addPreset && <Typography.Text>退出、追回与补还中将预置“离职/解约 → 未兑现部分不予兑现”（依据：管理办法，以在职为前提）。</Typography.Text>}
      </Space>,
      onOk: apply,
    });
  };

  const choices = relationChoices(p.objectType).filter((x) => x.value !== 'self');
  const levelOpts = (sc: StatScope) => [...new Set([...scopeLevels(sc.relation, scheme.basic.channel), ...(sc.level ? [sc.level] : [])])].map((v) => ({ value: v, label: v }));
  const setScope = (id: string, fn: (sc: StatScope) => void) => update((x) => { const sc = x.participants.scopes.find((y) => y.id === id); if (sc) fn(sc); });
  const scopedUses = (id: string) => [...new Set([
    ...scopeMeasureReferences(scheme, id).flatMap(({ labels }) => labels),
    ...scopeRewards(id).map((reward) => `逐机构计奖：${reward.name}`),
    ...scopePayoutRewards(id).map((reward) => `领取机构归集：${reward.name}`),
  ])];
  const editedScope = listEdit ? p.scopes.find((scope) => scope.id === listEdit.scopeId && scope.relation === 'subOrg') : undefined;
  const editedName = listEdit?.name.trim() ?? '';
  const listUsage = editedScope ? scopedUses(editedScope.id) : [];
  const saveScopeList = () => {
    if (!editedScope || readonly) return;
    setScope(editedScope.id, (scope) => { scope.memberListName = editedName || undefined; });
    setListEdit(null);
  };
  const scopeReferenceList = (id: string, go: (destination: string) => void) => {
    const rewards = scopeRewards(id);
    const payouts = scopePayoutRewards(id);
    const measureRefs = scopeMeasureReferences(scheme, id);
    const measureIds = new Set(measureRefs.map(({ measure }) => measure.id));
    const rewardIds = new Set(measureRefs.flatMap(({ measure }) => measureUses(scheme, measure.id).map((use) => use.rewardId)));
    return <>
      <ul>
        {measureRefs.map(({ measure, labels }) => {
          const name = measureName(measure, scheme.measures);
          return <li key={measure.id}>
            <Button type="link" size="small" style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}
              aria-label={`查看指标口径 ${name}`}
              onClick={() => go(`measures?focus=${encodeURIComponent(`measure-${measure.id}`)}`)}>{name}</Button> · {labels.join('、')}
          </li>;
        })}
        {rewards.map((reward) => <li key={`calculation-${reward.id}`}>逐机构计奖 · {reward.name}</li>)}
        {payouts.map((reward) => <li key={`payout-${reward.id}`}>领取机构归集 · {reward.name}</li>)}
      </ul>
      <Space wrap>
        {scheme.rewards.filter(({ id }) => rewardIds.has(id)).map((reward) => {
          const measureId = rewardMeasureIds(reward).find((id) => measureIds.has(id));
          const control = measureId ? `&control=${encodeURIComponent(`reward-measure-${measureId}`)}` : '';
          return <Button type="link" size="small" key={`measure-${reward.id}`}
            onClick={() => go(`rewards/${reward.id}?focus=${ISSUE_FOCUS.rewardStandard}${control}`)}>查看「{reward.name}」的引用指标</Button>;
        })}
        {payouts.length > 0 && <Button type="link" size="small"
          onClick={() => go(`settlement?focus=${ISSUE_FOCUS.settlementPayee}`)}>查看领取与分配</Button>}
        {rewards.map((reward) => <Button type="link" size="small" key={`calculation-${reward.id}`}
          onClick={() => go(`rewards/${reward.id}?focus=${ISSUE_FOCUS.rewardObject}`)}>查看「{reward.name}」的计奖范围</Button>)}
      </Space>
    </>;
  };
  const showScopeUsage = (sc: StatScope) => {
    const dialog = modal.info({
      title: '统计范围引用',
      content: <>
        <Typography.Paragraph>{scopeText(sc, scheme)}</Typography.Paragraph>
        {scopeReferenceList(sc.id, (destination) => {
          dialog.destroy();
          navigate(`/schemes/${scheme.id}/${destination}`);
        })}
      </>,
      okText: '关闭',
    });
  };
  const changeOrgLevel = (level: OrgLevel) => {
    if (readonly || level === p.orgLevel) return;
    const apply = () => update((draft) => { draft.participants.orgLevel = level; });
    const invalid = p.scopes.filter((sc) => sc.relation === 'subOrg' && subordinateScopeProblem(sc, level) === 'level');
    const changedLevelConflict = objectLevelFilterProblem(scheme, level);
    if (!changedLevelConflict && !invalid.length && !scheme.rewards.length && !p.scopes.some((sc) => scopedUses(sc.id).length)) { apply(); return; }
    modal.confirm({
      title: `将奖励对象层级改为${level}`,
      content: <Space orientation="vertical">
        <Typography.Text>核对已有奖励项和指标的归集层级。奖励标准和统计范围会保留。</Typography.Text>
        {changedLevelConflict && <Typography.Text type="warning">{changedLevelConflict}</Typography.Text>}
        {invalid.length > 0 && <Typography.Text type="warning">改动后需要调整这些统计范围：{invalid.map((scope) => scopeName(scope, p.objectType)).join('、')}。</Typography.Text>}
      </Space>,
      okText: '确认调整',
      cancelText: '保持原设置',
      onOk: apply,
    });
  };
  const confirmScopeChange = (sc: StatScope, patch: Partial<Pick<StatScope, 'level' | 'excludeSelf' | 'member'>>, change: string) => {
    const apply = () => setScope(sc.id, (item) => { Object.assign(item, patch); });
    if (!scopedUses(sc.id).length) { apply(); return; }
    const dialog = modal.confirm({
      title: `调整「${scopeText(sc, scheme)}」统计范围`,
      content: <>
        <p>{change}。调整同时影响以下配置，先查看引用会保留原设置。</p>
        {scopeReferenceList(sc.id, (destination) => {
          dialog.destroy();
          navigate(`/schemes/${scheme.id}/${destination}`);
        })}
      </>,
      okText: '确认调整',
      cancelText: '保持原设置',
      onOk: apply,
    });
  };
  const dropScope = (sc: StatScope) => {
    const [payoutReward] = scopePayoutRewards(sc.id);
    if (payoutReward) {
      modal.info({
        title: '统计范围正在用于领取机构归集',
        content: `请先调整「${payoutReward.name}」的领取方式或领取机构范围，再删除。`,
        okText: '查看领取与分配',
        onOk: () => navigate(`/schemes/${scheme.id}/settlement?focus=${ISSUE_FOCUS.settlementPayee}`),
      });
      return;
    }
    const [reward] = scopeRewards(sc.id);
    if (reward) {
      modal.info({
        title: '统计范围正在用于逐机构计奖',
        content: `请先在「${reward.name}」中改选计奖范围，再删除。`,
        okText: '查看奖励项',
        onOk: () => navigate(`/schemes/${scheme.id}/rewards/${reward.id}?focus=${ISSUE_FOCUS.rewardObject}`),
      });
      return;
    }
    const references = scopeMeasureReferences(scheme, sc.id);
    if (!references.length) {
      update((draft) => {
        if (scopeMeasureReferences(draft, sc.id).length
          || draft.rewards.some((item) => item.calculationGrain === 'subOrg' && item.calculationScopeId === sc.id
            || item.organizationPayout?.enabled && item.organizationPayout.scopeId === sc.id)) {
          message.info('该范围已有引用，请核对最新配置后再删除。');
          return;
        }
        removeScope(draft, sc.id);
        forgetCopiedScopeLists(draft, sc.id);
      });
      return;
    }
    modal.info({
      title: '统计范围正在使用',
      content: <>
        <Typography.Paragraph>{scopeText(sc, scheme)}</Typography.Paragraph>
        <ul>{references.map(({ measure, labels }) =>
          <li key={measure.id}>{measureName(measure, scheme.measures)} · {labels.join('、')}</li>)}</ul>
        <Typography.Paragraph>{references.some(({ saved }) => saved)
          ? '请先恢复相关暂存设置并改选统计范围，再删除。'
          : '请先在引用位置改选统计范围，再删除。'}</Typography.Paragraph>
      </>,
      okText: '查看指标引用',
      onOk: () => navigate(`/schemes/${scheme.id}/measures?focus=${encodeURIComponent(`measure-${references[0].measure.id}`)}`),
    });
  };

  const toggleScopeFilters = (id: string) => setExpandedScopes((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const filterScope = filterEdit?.schemeId === scheme.id ? scopeOf(scheme, filterEdit.scopeId) : undefined;
  const nextFilters = filterEdit?.draft ?? [];
  const filterChanged = !!filterEdit && JSON.stringify(nextFilters) !== JSON.stringify(filterEdit.original);
  const filterStale = !!filterEdit && JSON.stringify(filterScope?.members ?? []) !== JSON.stringify(filterEdit.original);
  const filterInvalid = nextFilters.some((condition) => !!conditionValueProblem(condition));
  const pendingScopeDates = (scope: StatScope) => scopeCopyDateKeys(scheme, scope).filter((key) => copyDatePending(scheme, key));
  const filterNeedsSync = !!filterScope && pendingScopeDates(filterScope).length > 0 && scopeCopyDatesNeedSync(scheme, filterScope);
  const canSaveFilter = (filterChanged || filterNeedsSync) && !filterInvalid && !filterStale;
  const filterMeasures = filterScope ? scopeMeasureReferences(scheme, filterScope.id).filter(({ measure }) => {
    const before = filterNeedsSync ? measure.filters.filter((condition) => condition.fixed === 'scope') : filterScope.members ?? [];
    return scopeMemberUseChanges(measure, before, nextFilters);
  }) : [];
  const filterRewards = filterScope ? scopeRewards(filterScope.id) : [];
  const saveScopeFilters = () => {
    if (!filterScope || !filterEdit || readonly || !canSaveFilter) return;
    let saved = false;
    update((draft) => {
      const current = scopeOf(draft, filterScope.id);
      if (!current || JSON.stringify(current.members ?? []) !== JSON.stringify(filterEdit.original)) return;
      const reviewKeys = scopeCopyDateKeys(draft, current);
      setScopeMembers(draft, filterScope.id, nextFilters);
      reviewKeys.forEach((key) => confirmCopyDate(draft, key));
      saved = true;
    });
    if (saved) setFilterEdit(null);
    else message.info('请核对最新筛选后再保存。');
  };

  const renderScopeFilters = (sc: StatScope, editor?: { list: Condition[]; onChange: (next: Condition[]) => void }) => {
    const isSelf = sc.id === SELF_SCOPE;
    const list = isSelf ? [] : editor?.list ?? sc.members ?? [];
    const inherited = carried.person[sc.id] ?? [];
    const merged = list.filter((c) => inherited.some((k) => k.key === condKey(c)));
    const editable = list.filter((c) => !merged.includes(c));
    const used = new Set([...list.map(cDim), ...inherited.filter((item) => item.all).map((item) => item.dim)]);
    const pendingDates = editor ? [] : pendingScopeDates(sc);
    const needsSync = pendingDates.length > 0 && scopeCopyDatesNeedSync(scheme, sc);
    const put = (next: Condition[]) => editor?.onChange([...next, ...merged]);
    return (
      <div id={editor ? undefined : `scope-filters-${sc.id}`} className={editor ? undefined : 'scope-filter-panel'}>
        {editor ? <ConditionList value={editable} scope={{ dimensionIds: [...new Set([...scopeDims.map((d) => d.id), ...editable.map(cDim)])] }}
            emptyText={!list.length && !inherited.length ? '未设置额外筛选' : ''} hideAdd onChange={put} />
          : editable.map((condition) => <div key={condition.id}>{conditionText(condition, { measures: scheme.measures })}</div>)}
        {!editor && !list.length && !inherited.length && <Typography.Text type="secondary">未设置额外筛选</Typography.Text>}
        {inherited.map((item) => {
          const match = merged.find((c) => condKey(c) === item.key);
          const clash = !match && list.some((c) => cDim(c) === item.dim);
          const count = match ? scopeUsers(scheme, sc.id).filter((m) => inheritedScopeMembers(m, [match]).length).length : 0;
          const tail = match ? `指标自带 · ${fromText(item.names)}${count ? `，另有 ${count} 个指标沿用范围筛选` : ''}`
            : item.all ? '指标自带 · 对本范围全部指标生效' : `指标自带 · 仅对 ${fromText(item.names)} 生效`;
          return <CarriedRow key={item.key} item={item} merged={!!match} tail={tail}
            action={!editor || isSelf ? null : match
              ? <Tooltip title="取消后仅指标自带的条件仍生效">
                  <Button type="text" size="small" aria-label={`移除范围筛选：${item.name}`} icon={<DeleteOutlined />}
                    onClick={() => editor.onChange(list.filter((c) => condKey(c) !== item.key))} />
                </Tooltip>
              : clash ? <span className="warn">这些指标沿用自带的同字段条件</span>
              : !item.all ? <Button size="small" type="link" style={{ padding: 0 }}
                onClick={() => put([...editable, { ...structuredClone(item.cond), id: newId('c'), fixed: undefined }])}>设为范围筛选</Button> : null} />;
        })}
        {editor && !isSelf && <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: 8 }}>
          <Typography.Text type="secondary">添加筛选项</Typography.Text>
          {SCOPE_COMMON.filter((id) => !used.has(id)).map((id) => (
            <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => put([...editable, dimCond(id)])}>{dimName(id)}</Button>
          ))}
          <Select aria-label={`为${scopeName(sc, p.objectType)}添加其他筛选项`} size="small" showSearch optionFilterProp="label"
            style={{ width: 170 }} popupMatchSelectWidth={false} placeholder={cons ? '其他属性…' : '其他筛选项…'} value={null}
            options={scopeDims.filter((d) => !SCOPE_COMMON.includes(d.id) && !used.has(d.id)).map((d) => ({ value: d.id, label: d.name }))}
            onChange={(id: string | null) => { if (id) put([...editable, dimCond(id)]); }} />
        </Flex>}
        {!editor && !isSelf && <Flex gap={6} wrap align="center" style={{ marginTop: 6 }}>
          {pendingDates.length > 0 && <Tag color="gold" variant="filled">复制范围日期待核对</Tag>}
          {needsSync && <Typography.Text type="warning">范围日期与引用指标保存的日期不一致，请编辑后统一。</Typography.Text>}
          {!readonly && <>
            <Button type="link" size="small" onClick={() => {
              const original = structuredClone(sc.members ?? []);
              setFilterEdit({ schemeId: scheme.id, scopeId: sc.id, original, draft: original });
            }}>编辑统计筛选</Button>
            {pendingDates.length > 0 && !needsSync && !list.some((condition) => !!conditionValueProblem(condition)) &&
              <Button type="link" size="small" onClick={() => update((draft) => pendingDates.forEach((key) => confirmCopyDate(draft, key)))}>
                确认范围日期
              </Button>}
          </>}
        </Flex>}
      </div>
    );
  };

  const thresholdBody = <>
        {!!thresholdConflicts.length && <Alert type="error" showIcon style={{ marginBottom: 8 }} title={`「${thresholdConflicts.join('、')}」与当前奖励对象不匹配，请调整条件。`} />}
        <InheritedRows inh={inh} sections={['threshold']} naText="人员指标门槛，奖励对象为机构时不适用" />
        <MeasureUseCtx.Provider value={{ kind: 'eligibility' }}>
          <ConfigProvider componentDisabled={readonly}>
            <ConditionBuilder value={{ ...p.eligibility, items: ownThresholds }} scope={{ measures: scheme.measures, dimensionIds: thresholdDims, targetComparison:true }} lockLogic addText={cons ? '添加指标要求' : '添加门槛'} emptyText={readonly && !thresholds.length ? '无' : ''}
              onChange={(g) => { if (!readonly) update((x) => setObjectConditions(x, objectFilters(x), [...heldOf(objectThresholds(x)), ...g.items])); }} />
          </ConfigProvider>
        </MeasureUseCtx.Provider>
        {!readonly && !isOrg && <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: 8 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>常用：</Typography.Text>
          <ThresholdShortcuts scheme={scheme} update={update} />
        </Flex>}
  </>;
  const policyBody = <>
        <div id={ISSUE_FOCUS.participantsPolicy} tabIndex={-1} className="sub-title" style={{ marginTop: 14 }}>
          {cons ? '业绩日期要求' : '业绩认定'} <Tag variant="filled" style={{ fontWeight: 400, marginLeft: 6 }}>全方案统一</Tag>
          {policyPending.length > 0 && <Tag color="gold" variant="filled" style={{ fontWeight: 400, marginLeft: 6 }}>复制带入的业绩认定日期待核对</Tag>}
          {policyPending.length > 0 && !readonly && <Button size="small" type="link" onClick={() => update((x) => {
            if (policyCopyDateKeys(x).length) applyDates(x);
            policyPending.forEach((key) => confirmCopyDate(x, key));
          })}>确认业绩认定日期</Button>}
        </div>
        <HeldValue inh={inh} ruleKey="policy" text={scheme.policy ? policyText(scheme.policy, scheme) : undefined}>
        {readonly || !policyOpen
          ? <Flex gap={8} align="center" wrap>
              <Typography.Text>{scheme.policy ? policyText(scheme.policy, scheme) : '按指标定义的归属日期统计，不设签收、回单截止'}</Typography.Text>
              {!readonly && <Button size="small" type="link" style={{ padding: 0 }} aria-label="设置业绩认定" onClick={() => setPolicyOpen(true)}>{scheme.policy ? '修改' : '设置'}</Button>}
            </Flex>
          : <TimeRuleForm scheme={scheme} update={(fn) => update((x) => { fn(x); if (x.policy) applyPolicy(x); })} />}
        </HeldValue>
  </>;

  return (
    <div>
      {!only && <PageHeader title="对象与范围" />}
      {show('object') && <CopyScopeNotice part="audience" />}
      {!only && <MasterRulesBanner inh={inh} sections={['filter', 'threshold', 'policy', 'product']} />}
      {inh.dialog}
      {!only && <nav className="section-links" aria-label="对象与范围区块">
        {[
          [ISSUE_FOCUS.participantsObject, '奖励对象'],
          ...(p.population.mode === 'list' ? [[ISSUE_FOCUS.participantsRoster, '参与名单']] : []),
          [ISSUE_FOCUS.participantsEligibility, filterTitle],
          [ISSUE_FOCUS.participantsScopes, '统计范围'],
          [ISSUE_FOCUS.participantsPeriods, '统计期间'],
          ...(showProduct ? [['participants-product', '保单范围']] : []),
          ['participants-thresholds', '参加门槛'],
        ].map(([id, label]) => <Button key={id} type="text" size="small" onClick={() => focusSection(id)}>{label}</Button>)}
      </nav>}
      {show('object') && <Card tabIndex={-1} id={ISSUE_FOCUS.participantsObject} size="small" title="奖励对象" style={{ marginBottom: 12 }}
        extra={<Tag variant="filled" color="blue" style={{ marginInlineEnd: 0 }}>本子方案的对象：{objectName(scheme)}</Tag>}>
        <Flex gap={24} wrap>
          <div>
            <div className="field-label">
              对象类型
              {!readonly && <Tooltip title={OBJECT_TYPES.find((x) => x.value === p.objectType)?.tip}><InfoCircleOutlined style={{ marginLeft: 4, color: '#999' }} /></Tooltip>}
            </div>
            <Radio.Group aria-label="对象类型" disabled={readonly} optionType="button" value={p.objectType}
              onChange={(e) => changeObject(e.target.value)} options={OBJECT_TYPES.map((x) => ({ value: x.value, label: x.label }))} />
          </div>
          {p.objectType === 'org' && <div>
            <div className="field-label">机构层级</div>
            <Select aria-label="机构层级" disabled={readonly} style={{ width: 200 }} value={p.orgLevel} placeholder="选择层级" popupMatchSelectWidth={false}
              onChange={changeOrgLevel}
              options={[{ label: '机构', options: ORG_UNIT_LEVELS.map((x) => ({ value: x.value, label: x.label })) }, { label: '团队', options: TEAM_LEVELS.map((x) => ({ value: x.value, label: x.label })) }]} />
          </div>}
          <div style={{ flex: 1, minWidth: 300 }}>
            <div className="field-label">适用机构</div>
            <Select aria-label="适用机构" mode="multiple" showSearch optionFilterProp="label" disabled={readonly} style={{ width: '100%' }} value={p.orgScope} placeholder="制定机构全辖" onChange={(v) => update((x) => { x.participants.orgScope = v; })} options={flatOrgs.map((o) => ({ value: o.id, label: o.name }))} />
          </div>
        </Flex>
        <div id={ISSUE_FOCUS.participantsRoster} tabIndex={-1} style={{ marginTop: 12 }}>
          <div className="field-label">参与名单来源</div>
          <Radio.Group aria-label="参与名单来源" disabled={readonly} value={p.population.mode}
            onChange={(e) => update((x) => setPopulationMode(x, e.target.value))}>
            <Radio value="rule">按参与条件筛选</Radio>
            <Radio value="list">按报送名单（兑现前导入）</Radio>
          </Radio.Group>
          {p.population.mode === 'list' && <Flex gap={8} wrap align="center" style={{ marginTop: 6 }}>
            <Input id={PARTICIPANT_ROSTER_NAME} aria-label="参与名单名称" disabled={readonly} style={{ width: 'min(360px, 100%)' }} placeholder={readonly ? undefined : '填写参与名单名称'} value={p.population.listName}
              onChange={(e) => update((x) => { if (x.participants.population.mode === 'list') x.participants.population.listName = e.target.value; })} />
            <DataStatusTag status="import" />
            {!!p.population.exampleMembers?.length && <details>
              <summary>查看名单样例（{p.population.exampleMembers.length}人）</summary>
              <Table size="small" pagination={false} rowKey="code" dataSource={p.population.exampleMembers}
                columns={[{title:'工号',dataIndex:'code'}, {title:'姓名',dataIndex:'name'}, {title:'岗位',dataIndex:'position'}]} />
            </details>}
          </Flex>}
        </div>
      </Card>}

      {show('filters') && <Card tabIndex={-1} id={ISSUE_FOCUS.participantsEligibility} size="small" style={{ marginBottom: 12 }}
        title={<span>{filterTitle}<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>{cons ? '参加本方案须满足的身份、状态与指标要求，对全部奖励项生效' : '哪些人员或机构可以参加'}</Typography.Text></span>}>
        {!!filterConflicts.length && <Alert type="error" showIcon style={{ marginBottom: 8 }} title={`「${filterConflicts.join('、')}」与当前奖励对象不匹配，请调整条件。`} />}
        {levelConflict && <Alert type="error" showIcon style={{ marginBottom: 8 }} title={levelConflict} />}
        <InheritedRows inh={inh} sections={['filter']} naText={isOrg ? '人员属性，奖励对象为机构时不适用' : '机构属性，奖励对象为人员时不适用'} />
        <ConfigProvider componentDisabled={readonly}>
          <ConditionList value={ownFilters} scope={{ dimensionIds: [...new Set([...filterDims.map((d) => d.id), ...ownFilters.map(cDim)])] }}
            emptyText={readonly && !filters.length ? '不限' : ''} hideAdd
            onChange={(next) => { if (!readonly) update((x) => setObjectConditions(x, [...heldOf(objectFilters(x)), ...next], objectThresholds(x))); }} />
        </ConfigProvider>
        {!readonly && <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: filters.length || inh.rules.some((r) => r.section === 'filter') ? 8 : 0 }}>
          <Typography.Text type="secondary">{cons ? '添加条款' : '添加筛选项'}</Typography.Text>
          {common.filter(({ id }) => !filters.some((c) => cDim(c) === id)).map(({ id }) => (
            <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => addFilter(id)}>{dimName(id)}</Button>
          ))}
          <Select aria-label={`添加参与对象的${filterTitle}项`} size="small" showSearch optionFilterProp="label" style={{ width: 170 }}
            popupMatchSelectWidth={false} placeholder={cons ? '其他属性…' : '其他筛选项…'} value={null}
            options={filterDims.filter((d) => !common.some(({ id }) => id === d.id) && !filters.some((c) => cDim(c) === d.id))
              .map((d) => ({ value: d.id, label: d.name }))}
            onChange={(id: string | null) => { if (id) addFilter(id); }} />
        </Flex>}
        {cons && <div id="participants-thresholds" tabIndex={-1} style={{ marginTop: 12 }}>
          <div className="sub-title">指标要求</div>
          {thresholdBody}
        </div>}
      </Card>}

      {show('scopes') && <Card tabIndex={-1} id={ISSUE_FOCUS.participantsScopes} size="small" style={{ marginBottom: 12 }}
        title={<span>统计范围<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>计入谁的业绩</Typography.Text></span>}
        extra={!readonly && choices.length > 0 && <Dropdown trigger={['click']} menu={{
          items: choices.map((x) => ({ key: x.value, label: <div style={{ maxWidth: 360 }}><b>{isOrg && x.value === 'subOrg' ? '下辖机构' : x.label}</b><div style={{ color: '#6b7280', fontSize: 12 }}>{x.desc}</div></div> })),
          onClick: ({ key }) => update((x) => { const rel = SCOPE_RELATIONS.find((y) => y.value === key)!; const lvs = scopeLevels(rel.value, x.basic.channel); const lv = lvs.find((l) => !x.participants.scopes.some((sc) => sc.relation === rel.value && sc.level === l)) ?? lvs[0]; addScope(x, rel.value, lv as StatScope['level']); }),
        }}><Button size="small" icon={<PlusOutlined />} aria-label="增加统计范围">增加统计范围</Button></Dropdown>}>
        <div className="scope-list">
          {p.scopes.map((sc) => {
            const references = scopeMeasureReferences(scheme, sc.id);
            const usedBy = scopeRewards(sc.id);
            const payouts = scopePayoutRewards(sc.id);
            const useText = [
              references.length ? `${references.length} 个指标取值被引用` : '',
              usedBy.length ? `${usedBy.length} 个奖励项逐机构计奖` : '',
              payouts.length ? `${payouts.length} 个奖励项领取归集` : '',
            ].filter(Boolean).join(' · ');
            const isSelf = sc.id === SELF_SCOPE;
            const rel = SCOPE_RELATIONS.find((x) => x.value === sc.relation);
            const subordinate = isOrg && sc.relation === 'subOrg';
            const scopeProblem = subordinate ? subordinateScopeProblem(sc, p.orgLevel) : undefined;
            const inheritedCount = (carried.person[sc.id] ?? []).length;
            const filterCount = sc.members?.length ?? 0;
            const canViewFilters = sc.relation !== 'eventOutlet'
              && (isSelf ? inheritedCount > 0 : !readonly || filterCount + inheritedCount > 0);
            const expanded = expandedScopes.has(sc.id);
            const labels = [filterCount ? `${filterCount} 项范围筛选` : '', inheritedCount ? `${inheritedCount} 项指标自带条件` : ''].filter(Boolean);
            return (
              <div className="scope-entry" key={sc.id} id={`scope-${sc.id}`} tabIndex={-1}>
                <div className="scope-row" id={`person-box-${sc.id}`}>
                  <div className="scope-main">
                    <Flex gap={8} align="center" wrap>
                      <b style={{ minWidth: 96 }}>{scopeName(sc, p.objectType)}</b>
                      {isSelf && <Tag variant="filled" style={{ marginInlineEnd: 0 }}>默认</Tag>}
                      {!isSelf && rel?.levels && <Select aria-label={`${scopeName(sc, p.objectType)}层级`} size="small" disabled={readonly} style={{ width: 110 }} value={sc.level} placeholder="选择层级" options={levelOpts(sc)} onChange={(level: StatScope['level']) => confirmScopeChange(sc, { level }, `统计层级改为${level}`)} />}
                      <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{isSelf ? `${p.objectType === 'org' ? '对象机构自己' : '对象自己'}名下的业务` : rel?.desc}</Typography.Text>
                      {canPickMember(sc, p.objectType) && <Select aria-label={`${scopeName({ relation: sc.relation, level: sc.level }, p.objectType)}成员范围`} size="small" disabled={readonly} style={{ width: 130 }}
                        value={scopeMember(sc) ?? 'all'} options={MEMBER_OPTIONS}
                        onChange={(v: string) => { const member = v === 'all' ? undefined : v as StatScope['member']; confirmScopeChange(sc, { member, excludeSelf: undefined }, `成员范围改为${MEMBER_OPTIONS.find((o) => o.value === v)?.label}`); }} />}
                      {canViewFilters && <Button type="link" size="small" aria-expanded={expanded}
                        aria-controls={expanded ? `scope-filters-${sc.id}` : undefined}
                        onClick={() => toggleScopeFilters(sc.id)}>
                        {expanded ? '收起统计筛选' : labels.length ? labels.join(' · ') : '设置统计筛选'}
                      </Button>}
                    </Flex>
                    {subordinate && <Flex id={`scope-coverage-${sc.id}`} tabIndex={-1} gap={8} wrap align="center" style={{ marginTop: 8 }}>
                      {(relatedLevels.length > 0 || !!sc.level) && <Select aria-label="下辖机构统计层级" size="small" allowClear disabled={readonly} style={{ width: 140 }}
                        value={sc.level as OrgLevel | undefined} placeholder="选择下辖层级" options={relatedLevels} status={scopeProblem === 'level' ? 'error' : undefined}
                        onChange={(level?: OrgLevel) => confirmScopeChange(sc, { level }, level ? `统计层级改为${level}` : '清除统计层级')} />}
                      {scopeProblem === 'level' && !readonly && <Button size="small" type="link"
                        onClick={() => confirmScopeChange(sc, { level: undefined }, '清除原层级，请重新指定统计范围')}>清除原层级</Button>}
                      {sc.memberListName?.trim() && <>
                        <Typography.Text style={{ overflowWrap: 'anywhere' }}>报送名单：{sc.memberListName}</Typography.Text>
                        <DataStatusTag status="import" />
                      </>}
                      {!readonly && <Button type="link" size="small" onClick={() => setListEdit({ scopeId: sc.id, name: sc.memberListName ?? '' })}>
                        {sc.memberListName?.trim() ? '编辑名单' : '登记报送名单'}
                      </Button>}
                    </Flex>}
                    {scopeProblem && <Typography.Text type="danger" style={{ display: 'block', marginTop: 4, fontSize: 12.5 }}>
                      {scopeProblem === 'level' ? '原层级与当前奖励对象不匹配。请重选下辖层级，或清除原层级并填写报送名单。' : '请选择下辖层级或填写报送名单。'}
                    </Typography.Text>}
                  </div>
                  <div className="scope-side">
                    {useText ? <Button type="link" size="small" onClick={() => showScopeUsage(sc)}>
                      {useText}
                    </Button> : <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>暂无引用</Typography.Text>}
                    {!readonly && !isSelf && <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`删除统计范围${scopeName(sc, p.objectType)}`} onClick={() => dropScope(sc)} />}
                  </div>
                </div>
                {canViewFilters && expanded && renderScopeFilters(sc)}
              </div>
            );
          })}
        </div>
        {!readonly && !showProduct && <Button type="link" size="small" onClick={() => {
          setShowOptionalProduct(true);
          requestAnimationFrame(() => focusSection('participants-product'));
        }}>设置保单范围</Button>}
      </Card>}

      <Modal open={!!filterScope && !readonly} title={filterScope ? `编辑统计筛选 · ${scopeName(filterScope, p.objectType)}` : '编辑统计筛选'}
        width={820} destroyOnHidden mask={{ closable: false }} okText={filterNeedsSync ? '保存并同步' : '保存筛选'} cancelText="取消" onCancel={() => setFilterEdit(null)} onOk={saveScopeFilters}
        okButtonProps={{ disabled: !canSaveFilter }}>
        {filterScope && filterEdit && <>
          {renderScopeFilters(filterScope, { list: nextFilters, onChange: (draft) => setFilterEdit({ ...filterEdit, draft }) })}
          {filterNeedsSync && <Typography.Paragraph type="warning" style={{ marginTop: 12 }}>保存后，引用指标将按本弹窗中的范围日期重新取数。</Typography.Paragraph>}
          {filterStale ? <Typography.Paragraph type="warning" style={{ marginTop: 12 }}>其他页面已修改这组筛选。请取消后重新打开，核对最新设置。</Typography.Paragraph>
            : (filterChanged || filterNeedsSync) && <div style={{ marginTop: 12 }}>
                {filterInvalid ? <Typography.Text type="danger">请补齐或移除未填写完整的筛选。</Typography.Text>
                  : filterMeasures.length > 0 ? <>
                    <Typography.Text strong>保存后将更新以下指标的统计条件</Typography.Text>
                    <ul>{filterMeasures.map(({ measure, labels }) => (
                      <li key={measure.id}>{measureName(measure, scheme.measures)} · {labels.join('、')}</li>
                    ))}</ul>
                  </> : <Typography.Text type="secondary">本次修改未改变当前引用指标的取数条件。</Typography.Text>}
                {!filterInvalid && filterRewards.length > 0 && <Typography.Paragraph style={{ margin: '6px 0 0' }}>
                  使用本范围逐机构计奖：{filterRewards.map((reward) => reward.name).join('、')}
                </Typography.Paragraph>}
              </div>}
        </>}
      </Modal>

      <Modal open={!!editedScope && !readonly} title={editedScope?.memberListName?.trim() ? '编辑下辖机构报送名单' : '登记下辖机构报送名单'}
        okText="保存名单" cancelText="取消" onCancel={() => setListEdit(null)} onOk={saveScopeList}
        okButtonProps={{ disabled: !editedScope || editedName === (editedScope.memberListName?.trim() ?? '') }}
        destroyOnHidden>
        {editedScope && listEdit && <Space orientation="vertical" style={{ width: '100%' }}>
          {editedScope.memberListName?.trim() && <Typography.Text>当前名单：{editedScope.memberListName}</Typography.Text>}
          <Input aria-label="下辖机构报送名单名称" placeholder="填写报送名单名称" value={listEdit.name}
            onChange={(event) => setListEdit({ ...listEdit, name: event.target.value })} />
          {!editedName && !editedScope.level && <Typography.Text type="secondary">清空名单后，请先选择下辖层级再提交。</Typography.Text>}
          {listUsage.length > 0 && <div>
            <Typography.Text strong>保存后将更新以下引用位置</Typography.Text>
            <ul style={{ marginBottom: 0 }}>{listUsage.map((source) => <li key={source}>{source}</li>)}</ul>
          </div>}
        </Space>}
      </Modal>

      {show('periods') && <Card tabIndex={-1} id={ISSUE_FOCUS.participantsPeriods} size="small" style={{ marginBottom: 12 }}
        title={<span>统计期间与业绩认定<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>计入哪段时间的业绩</Typography.Text></span>}
        extra={!readonly && <Button size="small" icon={<PlusOutlined />} aria-label="增加统计期间" onClick={addPeriod}>增加统计期间</Button>}>
        <div className="scope-list">
          <div className="scope-row">
            <div className="scope-main">
              <Flex gap={8} align="center" wrap>
                <b style={{ minWidth: 96 }}>方案期间</b>
                <Tag variant="filled" style={{ marginInlineEnd: 0 }}>默认</Tag>
                {scheme.basic.periodStart && scheme.basic.periodEnd
                  ? <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{scheme.basic.periodStart} 至 {scheme.basic.periodEnd}</Typography.Text>
                  : <Typography.Text type="warning" style={{ fontSize: 12.5 }}>方案期间尚未填写（在“基本信息”中填写后自动带入）</Typography.Text>}
              </Flex>
            </div>
            <div className="scope-side"><Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{schemePeriodUsers ? `${schemePeriodUsers} 个奖励项选用` : scheme.rewards.length ? '暂无奖励项选用此期间' : '尚无奖励项'}</Typography.Text></div>
          </div>
          {periods.map((sp, index) => {
            const uses = periodReferences(scheme, sp);
            const useText = uses.summary;
            const pendingKeys = [
              ...uses.rewards.map((r) => copyDateKey.reward(r.id)),
              ...[...uses.measures, ...uses.savedMeasures].map((m) => copyDateKey.measure(m.id)),
            ].filter((key) => copyDatePending(scheme, key));
            return (
              <div className="scope-row stat-period" key={sp.id} id={`stat-period-${sp.id}`} tabIndex={-1}>
                <div className="scope-main">
                  {'registration' in periodOptions[index] && <Typography.Text type="secondary">登记 {index + 1}</Typography.Text>}
                  <ConfigProvider componentDisabled={readonly}><PeriodEditor registry value={sp.spec} scheme={scheme}
                    lockMode={!!uses.installmentRewards.length} onChange={(v) => { if (!readonly) update((x) => setStatPeriod(x, sp.id, v)); }} /></ConfigProvider>
                  {pendingKeys.length > 0 && <div style={{ marginTop: 6 }}><Tag color="gold" variant="filled">已按新方案期间预填，待核对</Tag>{!readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => update((x) => pendingKeys.forEach((k) => confirmCopyDate(x, k)))}>确认</Button>}</div>}
                </div>
                <div className="scope-side">
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{useText ? `${useText}选用` : '尚未被选用'}</Typography.Text>
                  {!readonly && <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="删除统计期间" onClick={() => dropPeriod(sp)} />}
                </div>
              </div>
            );
          })}
        </div>
        {policyBody}
      </Card>}

      {show('product') && (showProduct || cons) && <Card tabIndex={-1} id="participants-product" size="small" style={{ marginBottom: 12 }}
        title={<span>{cons ? '保单约束' : '保单范围'}<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>
          {cons ? '对全部业绩指标生效，与指标自己的条件同时满足' : hasProductMeasures ? '指标自带的条件以指标为准' : '当前未引用适用保单范围的指标'}
        </Typography.Text></span>}
        extra={!hasProductContext && !cons && <Button type="link" size="small" aria-expanded={true}
          aria-controls="participants-product-fields"
          onClick={() => setShowOptionalProduct(false)}>收起保单范围</Button>}
        >
        <div id="participants-product-fields">
          <InheritedRows inh={inh} sections={['product']} />
          <ConfigProvider componentDisabled={readonly}>
            <ConditionList value={rules.rest} scope={{ dimensionIds: [...new Set([...PRODUCT_DIM_IDS, ...rules.rest.map((c) => (c.field.kind === 'dimension' ? c.field.dimensionId : ''))])] }} emptyText={readonly && !product.length ? '不限' : ''} hideAdd
              onChange={rules.setRest} />
            {rules.rows}
          </ConfigProvider>
          <div id="product-carried">
            {carried.policy.map((k) => {
              const mg = mergedP.find((c) => condKey(c) === k.key);
              const clash = !cons && !mg && product.some((c) => cDim(c) === k.dim);
              return <CarriedRow key={k.key} item={k} merged={!!mg}
                tail={mg ? `全方案生效（其中 ${k.names.length} 个指标自带）` : k.all ? '指标自带 · 对全部业绩指标生效' : `指标自带 · 仅对 ${fromText(k.names)} 生效`}
                action={readonly ? null : mg
                  ? <Tooltip title="取消后仅指标自带的仍生效"><Button type="text" size="small" aria-label={`取消应用到全部指标：${k.name}`} icon={<DeleteOutlined />} onClick={() => update((x) => setProductScope(x, (x.productScope ?? []).filter((c) => condKey(c) !== k.key)))} /></Tooltip>
                  : clash ? <span className="warn">方案对同一字段的设置对这些指标不生效</span>
                  : !k.all ? <Button size="small" type="link" style={{ padding: 0 }} onClick={() => update((x) => setProductScope(x, [...(x.productScope ?? []), { ...structuredClone(k.cond), id: newId('c'), fixed: undefined }]))}>应用到全部指标</Button> : null} />;
            })}
          </div>
          {!readonly && <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: product.length || carried.policy.length ? 8 : 0 }}>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{product.length || carried.policy.length ? '继续添加：' : '添加：'}</Typography.Text>
            {rules.chips}
            {PRODUCT_COMMON_IDS.filter((id) => !productUsed.has(id)).map((id) => (
              <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => update((x) => setProductScope(x, [...(x.productScope ?? []), dimCond(id)]))}>{dimName(id)}</Button>
            ))}
            <Select aria-label="其他保单属性" size="small" showSearch optionFilterProp="label" style={{ width: 150 }} popupMatchSelectWidth={false} placeholder="其他保单属性…" value={null}
              options={PRODUCT_DIM_IDS.filter((id) => !productUsed.has(id) && !PRODUCT_COMMON_IDS.includes(id)).map((id) => ({ value: id, label: dimName(id) }))}
              onChange={(id: string | null) => { if (id) update((x) => setProductScope(x, [...(x.productScope ?? []), dimCond(id)])); }} />
          </Flex>}
          {(convList.length > 0 || (hasConvertible && !readonly)) && (
            <details key={scheme.id} id="product-conversions" className="policy-conversions" open={cons && convList.length > 0 ? true : undefined}>
              <summary>
                {convList.length ? '方案折算' : '添加方案折算'}
                {convList.length > 0 && <span className="policy-conversions-summary">
                  {convList.length === 1 ? convText(convList[0].condition, convList[0].factor) || '条件待补全' : `已设置 ${convList.length} 条`}
                </span>}
              </summary>
              <div className="policy-conversions-editor">
                <Flex gap={8} align="center" wrap>
                  <Typography.Text type="secondary">适用指标</Typography.Text>
                  <Select aria-label="方案折算适用指标" size="small" mode="multiple" disabled={readonly || !convList.length} style={{ minWidth: 220 }} maxTagCount={3} popupMatchSelectWidth={false}
                    placeholder="全部业绩指标" value={convScope ?? []} options={perfOptions} onChange={(v: string[]) => setConvScope(v)} />
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>按保单属性折算；指标另有折算规定时，沿用指标口径。</Typography.Text>
                </Flex>
                {convRules.map((c) => (
                  <Flex key={c.id} gap={8} align="flex-start" className="conv-rule">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <ConfigProvider componentDisabled={readonly}><ConditionList value={c.condition} emptyText="" addText="且满足"
                        scope={{ dimensionIds: [...new Set([...PRODUCT_DIM_IDS, ...c.condition.map(cDim)])] }}
                        onChange={(v) => (v.length ? editConv(c.id, { condition: v }) : putConv(convRules.filter((x) => x.id !== c.id), convRest))} /></ConfigProvider>
                    </div>
                    <Flex gap={6} align="center" style={{ flex: 'none', paddingTop: 2 }}>
                      <span>按</span>
                      <InputNumber aria-label="计入比例" size="small" disabled={readonly} style={{ width: 96 }} min={0} max={1000} suffix="%" value={pctOf(c.factor)} onChange={(v) => editConv(c.id, { factor: (v ?? 100) / 100 })} />
                      <span>计入</span>
                      {!readonly && <Button size="small" type="text" aria-label="删除折算" icon={<DeleteOutlined />} onClick={() => putConv(convRules.filter((x) => x.id !== c.id), convRest)} />}
                    </Flex>
                  </Flex>
                ))}
                {(convRules.length > 0 || convRest) && <Flex gap={6} align="center" className="conv-rest">
                  <span>其余保单按</span>
                  <InputNumber aria-label="其余保单计入比例" size="small" disabled={readonly} style={{ width: 96 }} min={0} max={1000} suffix="%" value={pctOf(convRest?.factor ?? 1)}
                    onChange={(v) => putConv(convRules, v == null || v === 100 ? undefined : { id: convRest?.id ?? newId('cv'), condition: [], factor: v / 100, label: convText([], v / 100) })} />
                  <span>计入</span>
                </Flex>}
                {!readonly && <Select aria-label="添加方案折算条件" size="small" showSearch optionFilterProp="label"
                  placeholder="选择折算依据" value={null} style={{ width: 160 }}
                  options={[...new Set([...CONV_COMMON, ...PRODUCT_DIM_IDS])].map(id => ({ value: id, label: dimName(id) }))}
                  onChange={addConv} />}
              </div>
            </details>
          )}
          {(dedupeList.length > 0 || (hasConvertible && !readonly)) && (
            <details key={`${scheme.id}-dd`} id="product-dedupes" className="policy-conversions" open={cons && dedupeList.length > 0 ? true : undefined}>
              <summary>
                {dedupeList.length ? '方案去重' : '添加方案去重'}
                {dedupeList.length > 0 && <span className="policy-conversions-summary">
                  {dedupeList.length === 1 ? (dedupeList[0].rule.key ? dedupeText(dedupeList[0].rule) : '去重对象待补全') : `已设置 ${dedupeList.length} 条`}
                </span>}
              </summary>
              <div className="policy-conversions-editor">
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>多张保单只计一次时设置。指标口径自带去重时，沿用指标口径。</Typography.Text>
                {dedupeList.map((d) => (
                  <div key={d.id} className="conv-rule" style={{ marginTop: 8 }}>
                    <Flex gap={8} align="center" wrap>
                      <Select aria-label="去重范围" size="small" disabled={readonly} style={{ width: 190 }} value={d.rule.scope} options={DEDUPE_SCOPES} onChange={(scope) => editDedupe(d.id, { rule: { ...d.rule, scope } })} />
                      <AutoComplete aria-label="按谁去重" size="small" disabled={readonly} style={{ width: 210 }} value={d.rule.key} placeholder="选择或输入，如：同一客户"
                        options={DEDUPE_KEYS.map((v) => ({ value: v }))} onChange={(key: string) => editDedupe(d.id, { rule: { ...d.rule, key } })} />
                      <span>只计 1 次，保留</span>
                      <Select aria-label="保留哪条" size="small" disabled={readonly} style={{ width: 140 }} value={d.rule.keep} options={DEDUPE_KEEPS} onChange={(keep) => editDedupe(d.id, { rule: { ...d.rule, keep } })} />
                      {!readonly && <Button size="small" type="text" aria-label="删除去重" icon={<DeleteOutlined />} onClick={() => putDedupe(dedupeList.filter((x) => x.id !== d.id))} />}
                    </Flex>
                    <Flex gap={8} align="center" wrap style={{ marginTop: 6 }}>
                      <Typography.Text type="secondary">适用指标</Typography.Text>
                      <Select aria-label="方案去重适用指标" size="small" mode="multiple" disabled={readonly} style={{ minWidth: 220 }} maxTagCount={3} popupMatchSelectWidth={false}
                        placeholder="全部业绩指标" value={d.measureIds ?? []} options={perfOptions} onChange={(v: string[]) => editDedupe(d.id, { measureIds: v })} />
                    </Flex>
                    {!d.rule.key && <Typography.Text type="danger" role="alert" style={{ fontSize: 12.5 }}>请选择或输入去重对象</Typography.Text>}
                  </div>
                ))}
                {!readonly && <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: 8 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>添加：</Typography.Text>
                  {DEDUPE_PRESETS.map((x) => <Button key={x.label} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => putDedupe([...dedupeList, { id: newId('dd'), rule: { ...x.rule } }])}>{x.label}</Button>)}
                  <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => putDedupe([...dedupeList, { id: newId('dd'), rule: { key: '', scope: 'perObject', keep: 'first' } }])}>其他规则…</Button>
                </Flex>}
              </div>
            </details>
          )}
          {cons && <div style={{ marginTop: 12 }}>{policyBody}</div>}
        </div>
      </Card>}

      {show('thresholds') && <Card tabIndex={-1} id="participants-thresholds" size="small" style={{ marginBottom: 12 }}
        title={<span>参加门槛<Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>参加本方案须满足的指标条件</Typography.Text></span>}>
        {thresholdBody}
      </Card>}

    </div>
  );
}
