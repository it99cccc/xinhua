/**
 * P07 奖励项配置（核心页面）
 *
 * 两栏：左 配置区 ｜ 右 规则预览 + 检查结果 + 试算
 *
 * 奖励项本页只回答“达到多少、奖多少”：对象、统计范围、统计期间与业绩认定在“对象与范围”，合并与发放在“兑现与控制”；完整规则见右侧规则预览。
 *
 * 配置区四个区块（页面锚点见 utils/labels.ts ISSUE_FOCUS）：
 *   1 计算周期             整期计算一次或逐期计算；方案登记了多个统计期间时在此选用（统计期间、业绩认定在“对象与范围”登记）
 *   2 本项条件             只填本项独有的条件；对全部奖励项生效的在“对象与范围”
 *   3 奖励标准             奖励标准方式平铺选择；档位表；本项用到的指标（引用处选择统计范围）
 *   4 限制与调整           封顶（每个对象 / 每张保单 / 每场活动 / 每个机构）、保底、系数、扣减、次数、名额、取整
 *   分期兑现、兑现结果计入、计税方式在“兑现与控制 · 各奖励项的兑现设置”中按奖励项逐行设置
 * 共用文案取 utils/labels.ts；区块状态按检查问题的 focus / path 判断。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, App, Button, Card, ConfigProvider, Drawer, Flex, Grid, Input, Popconfirm, Result, Segmented, Select, Space, Tabs, Tag, Tooltip, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import type { Condition, ConditionGroup, RewardItem, Standard, StatScope } from '@/types/scheme';
import { isGroup } from '@/types/scheme';
import { useScheme } from './SchemeShell';
import { SectionCard, DataStatusTag, ParamInput } from '@/components/common';
import { ConditionBuilder, blankCondition, newId, rewardConditionScope, type FieldScope } from '@/components/ConditionBuilder';
import { MeasureUseCtx, useMeasureHub } from '@/components/MeasureHub';
import { StandardEditor } from '@/components/StandardEditor';
import { ControlsEditor } from '@/components/ControlsEditor';
import { TrialCalc } from '@/components/TrialCalc';
import { PeriodicEditor } from '@/components/PeriodicEditor';
import { GroupInclusionEditor } from '@/components/GroupInclusionEditor';
import { RecordProcessing } from '@/components/RecordProcessing';
import { calculationUnitText, controlText, controlsInOrder, grainOf, groupText, measureName, measureStatRows, organizationPayoutText, periodText, statPeriodOptions, plainFilters, rewardMeasureIds, rewardNarrative, schemeCtx, scopeLabelFor, scopeText, SETTLEMENT_MONTH_CONDITION, sourceText, rewardStandardLines } from '@/utils/describe';
import { confirmCopyDate, copyDateKey, copyDatePending, eligibilityHints, issueOfReward } from '@/utils/checks';
import { CALC_CYCLES, ISSUE_FOCUS, ISSUE_LEVELS, focusOfPath, rewardPeriodBases } from '@/utils/labels';
import { UNIT_GRAIN_RELATIONS, unitGrainName, relationChoices, scopeLevels, scopeName, scopeOf, addScope, objectFilters, objectThresholds, setObjectConditions, periodFromEntry, registeredPeriod, statModeText, subordinateLevels, subordinateScopeProblem, switchRewardPeriodMode } from '@/utils/fixedRules';
import { replaceRewardControls, switchCoefficientMode } from '@/utils/coefficientMode';
import { verifiedRanking } from '@/utils/verifiedRanking';
import { measureUses } from '@/utils/measureUsage';

export default function RewardEditor({ rewardId, embedded }: { rewardId?: string; embedded?: boolean } = {}) {
  const { rid: routeRid } = useParams();
  const rid = rewardId ?? routeRid;
  const { scheme, issues, update, readonly } = useScheme();
  const hub = useMeasureHub();
  const { message } = App.useApp();
  const nav = useNavigate();
  const r = scheme.rewards.find((x) => x.id === rid);
  const [rightTab, setRightTab] = useState('narr');
  const [sideOpen, setSideOpen] = useState(false);
  const [shown, setShown] = useState<string[]>([]);
  const [restorePanelFocus, setRestorePanelFocus] = useState(true);
  const wideScreen = Grid.useBreakpoint().xxl;
  const wide = !embedded && wideScreen;
  const openPanel = (tab: string) => { setRestorePanelFocus(true); setRightTab(tab); setSideOpen(true); };
  const navigateFromPanel = (target: string) => {
    // 定位主动转移焦点，抽屉关闭后保留目标位置。
    setRestorePanelFocus(false);
    setSideOpen(false);
    nav(target);
  };

  const ctx = useMemo(() => schemeCtx(scheme, r), [scheme, r]);
  if (!r) return <Result status="404" title="奖励项不存在" extra={<Button onClick={() => nav(`/schemes/${scheme.id}/rewards`)}>返回奖励项列表</Button>} />;

  const set = (mutate: (x: RewardItem) => void) => {
    if (!readonly) update((d) => { const x = d.rewards.find((y) => y.id === r.id); if (x) mutate(x); });
  };
  const switchStandard = (next: Standard, keepCurrent: boolean) => update((draft) => {
    const item = draft.rewards.find((reward) => reward.id === r.id);
    if (!item || item.standard.mode === next.mode) return;
    const drafts = { ...draft.rewardStandardDrafts?.[r.id] };
    // 即使清空了独立标准，也要保留该状态，避免切回时恢复公式里的旧值。
    const formulaReferencesThisMode = next.mode === 'formula' && next.baseStandard?.mode === item.standard.mode;
    if (keepCurrent || formulaReferencesThisMode) drafts[item.standard.mode] = structuredClone(item.standard);
    delete drafts[next.mode];
    if (Object.keys(drafts).length) (draft.rewardStandardDrafts ??= {})[r.id] = drafts;
    else if (draft.rewardStandardDrafts) delete draft.rewardStandardDrafts[r.id];
    item.standard = structuredClone(next);
  });
  const myIssues = issues.filter((i) => issueOfReward(i, r.id));
  const trialIssue = myIssues.find((issue) => issue.code === 'calculation-period') ?? myIssues.find((issue) => issue.code === 'condition-value' || issue.code === 'calculation-unit');
  const trialTitle = trialIssue?.code === 'calculation-period' ? '请先核对计算周期' : trialIssue?.code === 'condition-value' ? '请先完善计奖条件' : '请先修正奖励标准的计算单位';
  const trialIssues = trialIssue ? myIssues.filter((issue) => issue.code === trialIssue.code) : [];
  const focusOf = (i: (typeof issues)[number]) => i.focus ?? focusOfPath(i.path);
  const secStatus = (focus: string) => {
    const concerns = (issue: (typeof issues)[number]) => focusOf(issue) === focus
      || (focus === ISSUE_FOCUS.rewardObject && issue.code === 'calculation-period' && issue.section === 'participants');
    return readonly ? 'none' : myIssues.some((issue) => issue.level === 'error' && concerns(issue)) ? 'error'
      : myIssues.some((issue) => issue.level === 'warn' && concerns(issue)) ? 'warn' : 'ok';
  };
  const tables = r.controls.filter(c => c.type === 'coefficient' && !c.when && !c.phase);
  const bind = (mode:'fixed'|'direct'|'multiply', tableId?:string) => set(item => {
    if (mode === 'fixed') { delete item.rateSource; return; }
    if (tableId === '__new') {
      tableId = newId('coef');
      item.controls.push({type:'coefficient',id:tableId,label:'分档系数',rateTable:true,table:[]});
    }
    const table = item.controls.find(c => c.id === tableId && c.type === 'coefficient');
    if (table?.type === 'coefficient') table.rateTable = true;
    item.rateSource = {mode, tableId:tableId ?? ''};
  });
  const rateMode = r.rateSource?.mode ?? 'fixed';
  const rateInput = r.standard.mode === 'fixed' && r.standard.output.type === 'rate' ? <Space wrap size={6}>
    <Select<'fixed'|'direct'|'multiply'> aria-label="计奖比例来源" value={rateMode} style={{minWidth:160}}
      options={[{value:'fixed',label:'固定比例'},{value:'direct',label:'直接取系数表'},{value:'multiply',label:'基础比例 × 系数表'}]}
      onChange={mode => bind(mode, r.rateSource?.tableId || (tables.length === 1 ? tables[0].id : undefined))} />
    {rateMode !== 'direct' && <ParamInput value={r.standard.output.value} percent width={110} onChange={v => set(item => {
      if (item.standard.mode === 'fixed' && item.standard.output.type === 'rate') item.standard.output.value = v;
    })} />}
    {rateMode === 'multiply' && <span>×</span>}
    {rateMode !== 'fixed' && <Select aria-label="关联的系数表" placeholder="选择系数表" style={{minWidth:210}}
      value={r.rateSource?.tableId || undefined} options={[...tables.map(c => ({value:c.id,label:c.type === 'coefficient' ? c.label : ''})),
        {value:'__new',label:'＋ 新建系数表'}]} onChange={id => bind(rateMode,id)} />}
  </Space> : undefined;
  const usedIds = rewardMeasureIds(r);
  const used = scheme.measures.filter((m) => usedIds.includes(m.id));
  const pe = scheme.participants.eligibility;
  const hasSavedPeriod = !!scheme.rewardPeriodicDrafts?.[r.id];
  const changePeriodicity = (type: string | number) => update((draft) => {
    const item = draft.rewards.find((reward) => reward.id === r.id);
    if (!item) return;
    if (type === 'once' && item.periodic) {
      (draft.rewardPeriodicDrafts ??= {})[r.id] = item.periodic;
      delete item.periodic;
    } else if (type === 'periodic' && !item.periodic) {
      item.periodic = draft.rewardPeriodicDrafts?.[r.id] ?? { periods: { mode: 'calendar', unit: 'month' } };
      if (draft.rewardPeriodicDrafts) delete draft.rewardPeriodicDrafts[r.id];
    }
  });
  const grain = grainOf(r, scheme.measures);
  const reportUnit = verifiedRanking(r.standard)?.reportUnit;
  /** 计奖单位“逐个下辖团队或网点”：机构对象选下辖团队、下辖网点；人员对象选所辖网点 */
  const unitScopes = scheme.participants.scopes.filter((scope) => UNIT_GRAIN_RELATIONS.includes(scope.relation) && relationChoices(scheme.participants.objectType).some((x) => x.value === scope.relation));
  const unitScope = grain === 'unit' ? scopeOf(scheme, r.calculationScopeId) : undefined;
  const unitFresh = readonly ? [] : relationChoices(scheme.participants.objectType).filter((rel) => UNIT_GRAIN_RELATIONS.includes(rel.value)).flatMap((rel) => {
    const levels = rel.levels ? scopeLevels(rel.value, scheme.basic.channel) : [undefined];
    return levels.filter((level) => !unitScopes.some((sc) => sc.relation === rel.value && sc.level === level))
      .map((level) => ({ value: `new:${rel.value}:${level ?? ''}`, label: scopeName({ relation: rel.value, level: level as StatScope['level'] }, scheme.participants.objectType) }));
  });
  const canUnit = unitScopes.length > 0 || unitFresh.length > 0;
  const grainLabel = reportUnit?.enabled && !grain ? '按核定清单逐个报送对象计奖' : calculationUnitText(grain, grain === 'unit' ? unitGrainName(unitScope) : undefined);
  const subOrgScopes = scheme.participants.scopes.filter((scope) => scope.relation === 'subOrg');
  const scopeOptions = subOrgScopes.map((scope) => {
    const disabled = !!subordinateScopeProblem(scope, scheme.participants.orgLevel);
    return { value: scope.id, disabled, label: scopeText(scope, scheme) + (disabled ? '（需调整）' : '') };
  });
  /** 尚未登记的下辖机构层级：选中即登记到“对象与范围 · 统计范围”并选用 */
  const freshSubOrg = readonly ? [] : subordinateLevels(scheme.participants.orgLevel)
    .filter((level) => !subOrgScopes.some((scope) => scope.level === level))
    .map((level) => ({ value: `new:${level}`, disabled: false, label: `下辖${level}` }));
  const invalidSubOrg = grain === 'subOrg' && (scheme.participants.objectType !== 'org' ||
    !scopeOptions.some((option) => option.value === r.calculationScopeId && !option.disabled));
  const selectedScope = scopeOptions.find((option) => option.value === r.calculationScopeId);
  const followsPeriod = r.period.mode === 'scheme';
  const periodKey = copyDateKey.reward(r.id);
  const periodPending = copyDatePending(scheme, periodKey);
  const stdKey = copyDateKey.standard(r.id);
  const stdPending = copyDatePending(scheme, stdKey);
  const itemCopyKey = copyDateKey.rewardItem(r.id);
  const itemCopyPending = copyDatePending(scheme, itemCopyKey);
  const multiScope = scheme.participants.scopes.length > 1;
  /** 统计期间在“对象与范围”登记；登记了方案期间以外的期间时，这里选用 */
  const periods = scheme.statPeriods ?? [];
  const periodHit = registeredPeriod(scheme, r.period);
  const periodValue = followsPeriod ? 'scheme' : periodHit?.id ?? 'own';
  const NEW_PERIOD = '__new';
  const periodOpts = [
    { value: 'scheme', label: periodText({ mode: 'scheme' }, scheme) },
    ...statPeriodOptions(scheme),
    ...(periodValue === 'own' ? [{ value: 'own', label: '独立期间 · ' + periodText(r.period, scheme) }] : []),
    ...(readonly ? [] : [{ value: NEW_PERIOD, label: '＋ 新增统计期间…' }]),
  ];
  /** 期间基准类型：只读汇总自所引用指标；只比较未单独设置统计期间的指标（单独设置期间的指标可有自己的基准） */
  const basesToCompare = rewardPeriodBases(scheme.measures.filter((m) => !m.period), usedIds);
  const eligHints = eligibilityHints(scheme, r);
  const eligScope = {...rewardConditionScope(ctx), subjects:true, targetComparison:true};
  const monthScope: FieldScope = { groups: ['人员', '组织'], measures: ctx.measures, subjects:true };
  const monthCondition = r.settlementMonthEligibility;
  const rewardRuleCtx = { ...ctx, reviewUse: 'reward' as const };
  const monthRuleCtx = { ...ctx, reviewUse: 'settlementMonth' as const };
  /**
   * 本项条件改为对全部奖励项生效：移到“对象与范围 · 参加门槛”。
   * 只对指标条件提供（人员、机构属性属于人员筛选）；本项另设统计期间或逐期计算时取值口径不同，不提供。
   */
  const leavesAllMeasure = (it: Condition | ConditionGroup): boolean => (isGroup(it) ? it.items.length > 0 && it.items.every(leavesAllMeasure) : it.field.kind === 'measure' && !!it.field.measureId);
  const canShare = (g: ConditionGroup) => followsPeriod && !r.periodic && g.effect !== 'coefficient' && leavesAllMeasure(g);
  const shareGroup = (gid: string) => {
    update((draft) => {
      const item = draft.rewards.find((x) => x.id === r.id);
      const g = item?.eligibility.find((y) => y.id === gid);
      if (!item || !g) return;
      const moved = g.logic === 'and' ? g.items : [{ id: g.id, logic: g.logic, items: g.items }];
      setObjectConditions(draft, objectFilters(draft), [...objectThresholds(draft), ...structuredClone(moved)]);
      item.eligibility = item.eligibility.filter((y) => y.id !== gid);
    });
    message.success('已移到参加门槛，对全部奖励项生效');
  };
  const eligibilitySummary = [...r.eligibility.map((g) => groupText(g, rewardRuleCtx)),
    ...(monthCondition ? [`${SETTLEMENT_MONTH_CONDITION} · ${groupText(monthCondition, monthRuleCtx)}`] : [])].join('；');
  const levelMeta = (lv: string) => ISSUE_LEVELS.find((x) => x.value === lv);
  const issueCount = myIssues.filter((i) => i.level !== 'info').length;

  const panel = (
    <Tabs size="small" activeKey={rightTab} onChange={setRightTab} items={[
      { key: 'narr', label: '规则预览', children: rewardNarrative(r, scheme).map((sec) => (
        <div key={sec.title}>
          <div className="narr-title">{sec.title}</div>
          {sec.lines.map((line, index) => <div key={index} className="narr-line">{line}</div>)}
        </div>
      )) },
      { key: 'check', label: `检查结果${issueCount ? `（${issueCount}）` : ''}`, children: (
        <div>
          {!myIssues.length && <Typography.Text>本项暂无检查问题</Typography.Text>}
          {myIssues.map((issue, index) => {
            const meta = levelMeta(issue.level);
            const focus = focusOf(issue);
            const section = issue.section;
            return <div key={index} className="issue-row">
              <Tag color={readonly ? 'default' : meta?.color}>{readonly ? '复核提示' : meta?.label}</Tag>
              <span className="issue-text">{issue.text.replace(`「${r.name}」`, '')}</span>
              {focus && <Button size="small" type="link" className="issue-go" onClick={() => {
                const path = section === 'rewards' ? `rewards/${r.id}` : section;
                const params = new URLSearchParams({ focus,
                  ...(issue.formulaFocus ? { formula: issue.formulaFocus } : {}),
                  ...(issue.controlFocus ? { control: issue.controlFocus } : {}),
                });
                navigateFromPanel(`/schemes/${scheme.id}/${path}?${params}`);
              }}>定位</Button>}
            </div>;
          })}
        </div>
      ) },
      { key: 'trial', label: '试算', children: invalidSubOrg
        ? <Alert type="warning" showIcon title="请先选用有效的逐机构计奖范围" />
        : trialIssue ? <Alert type={trialIssue.level === 'warn' ? 'warning' : 'error'} showIcon title={trialTitle}
          description={trialIssues.slice(0, 3).map((issue, index) => <div key={index}>{issue.text.replace(`「${r.name}」`, '')}</div>)}
          action={<Button size="small" type="link" onClick={() => {
            const path = trialIssue.section === 'rewards' ? `rewards/${r.id}` : trialIssue.section;
            navigateFromPanel(`/schemes/${scheme.id}/${path}?focus=${focusOf(trialIssue) ?? ISSUE_FOCUS.rewardStandard}`);
          }}>定位</Button>} />
          : <TrialCalc key={r.id} reward={r} scheme={scheme} ctx={ctx} schemeEligibility={pe} /> },
    ]} />
  );

  const copyAlert = <>
      {itemCopyPending && <div id={ISSUE_FOCUS.rewardCopy} style={{ marginBottom: 12 }}>
        <Alert type="warning" showIcon title="复制内容待核对"
          description={<>
            请核对本项的统计范围、适用条件、奖励标准及兑现设置。
            <Button size="small" type="link" onClick={() => nav(`/schemes/${scheme.id}/settlement?focus=${ISSUE_FOCUS.settlementRelations}`)}>核对奖励项之间的关系</Button>
          </>}
          action={!readonly && <Button size="small" onClick={() => update((x) => confirmCopyDate(x, itemCopyKey))}>确认复制内容</Button>} />
      </div>}

  </>;
  const periodFields = <>
            <div className="sub-title">
              统计期间
              {periodPending && <Tag color="gold" variant="filled" style={{ fontWeight: 400, marginLeft: 6 }}>已按新方案期间预填，待核对</Tag>}
              {periodPending && !readonly && <Button size="small" type="link" onClick={() => update((x) => confirmCopyDate(x, periodKey))}>确认</Button>}
            </div>
            <Flex gap={8} align="center" wrap>
              <Select aria-label="统计期间" disabled={readonly} style={{ width: 320, maxWidth: '100%' }} popupMatchSelectWidth={false} value={periodValue} options={periodOpts}
                onChange={(v: string) => {
                  if (v === NEW_PERIOD) { hub?.newPeriod((period) => set((x) => { x.period = period; })); return; }
                  const entry = periods.find((x) => x.id === v);
                  if (entry) set((x) => { x.period = periodFromEntry(entry); });
                  else if (v === 'scheme') set((x) => { x.period = { mode: 'scheme' }; });
                }} />
              {!readonly && periods.length > 0 && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => nav(`/schemes/${scheme.id}/participants?focus=${ISSUE_FOCUS.participantsPeriods}`)}>修改已登记的期间</Button>}
            </Flex>
            {basesToCompare.length > 1 && <Alert type="warning" showIcon style={{ marginTop: 6, padding: '4px 8px', fontSize: 12.5 }} title="本奖励项所用指标的业绩归属日期不一致，请核对" />}

  </>;
  const grainFields = <>
            <div className="sub-title">计算单位</div>
            {reportUnit?.enabled && !grain ? <Typography.Text>{grainLabel}</Typography.Text> :
            <Select<NonNullable<RewardItem['calculationGrain']> | 'auto'> aria-label="计算单位" value={r.calculationGrain ?? 'auto'} disabled={readonly}
              style={{ width: 245, maxWidth: '100%' }}
              options={[
                { value: 'auto', label: `按分档依据识别（${grainLabel}）` },
                { value: 'object', label: '按奖励对象汇总' },
                { value: 'policy', label: '逐张保单独立计奖' },
                { value: 'event', label: '逐场活动独立计奖' },
                ...(scheme.participants.objectType === 'org' || grain === 'subOrg' ? [{ value: 'subOrg' as const, label: '逐个下辖机构独立计奖' }] : []),
                ...(canUnit || grain === 'unit' ? [{ value: 'unit' as const, label: scheme.participants.objectType === 'org' ? '逐个下辖团队或网点独立计奖' : '逐个所辖网点独立计奖' }] : []),
              ]}
              onChange={(value) => set((x) => { x.calculationGrain = value === 'auto' ? undefined : value; })} />}
            {grain === 'unit' && <>
              <div className="sub-title">计奖单位范围</div>
              <Select aria-label="计奖单位范围" placeholder="选择下辖团队或网点" disabled={readonly} style={{ width: 320, maxWidth: '100%' }}
                value={unitScope && UNIT_GRAIN_RELATIONS.includes(unitScope.relation) ? unitScope.id : undefined} popupMatchSelectWidth={false}
                status={!unitScope ? 'error' : undefined}
                options={[...unitScopes.map((sc) => ({ value: sc.id, label: `${scopeText(sc, scheme)} · 按每个${unitGrainName(sc)}计奖` })), ...unitFresh.map((o) => ({ ...o, label: `${o.label} · 按每个${o.label.replace(/^(下辖|所辖)/, '')}计奖` }))]}
                onChange={(value: string) => {
                  if (!value.startsWith('new:')) { set((x) => { x.calculationScopeId = value; }); return; }
                  const [, relation, level] = value.split(':');
                  update((draft) => {
                    const scopeId = addScope(draft, relation as StatScope['relation'], (level || undefined) as StatScope['level']);
                    const item = draft.rewards.find((x) => x.id === r.id);
                    if (item) item.calculationScopeId = scopeId;
                  });
                }} />
              <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '6px 0 0' }}>每个单位分别判定、分别计奖，结果汇总至方案对象。逐个判定后只计数（如达标营业部数）请改用达标统计类指标。</Typography.Paragraph>
            </>}
            {grain === 'subOrg' && <>
              <div className="sub-title">逐机构计奖范围</div>
              <Flex gap={6} wrap align="center">
                <Select aria-label="逐机构计奖范围" placeholder="选择下辖机构范围" disabled={readonly}
                  style={{ width: 420, maxWidth: '100%' }} value={selectedScope?.value} popupMatchSelectWidth={false}
                  status={invalidSubOrg ? 'error' : undefined} options={[...scopeOptions, ...freshSubOrg]}
                  onChange={(value: string) => {
                    if (!value.startsWith('new:')) { set((x) => { x.calculationScopeId = value; }); return; }
                    const level = value.slice(4) as NonNullable<ReturnType<typeof subordinateLevels>[number]>;
                    update((draft) => {
                      const scopeId = addScope(draft, 'subOrg', level);
                      const item = draft.rewards.find((x) => x.id === r.id);
                      if (item) item.calculationScopeId = scopeId;
                    });
                  }} />
                {!readonly && selectedScope && <Button size="small" type="link" onClick={() => {
                  nav(`/schemes/${scheme.id}/participants?${new URLSearchParams({ focus: `scope-coverage-${selectedScope.value}` })}`);
                }}>查看所选范围</Button>}
              </Flex>
            </>}

  </>;
  const cycleFields = <>
            <div className="sub-title">计算周期</div>
            <Segmented aria-label="计算周期" disabled={readonly} value={r.periodic ? 'periodic' : 'once'}
              onChange={changePeriodicity}
              options={CALC_CYCLES.map((x) => ({ value: x.value, label: <Tooltip title={x.value === 'once' ? '将统计期间作为一个计算批次' : '各期独立判断、独立计奖'}>{x.label}</Tooltip> }))} />
            {!r.periodic && hasSavedPeriod && <div style={{ marginTop: 8 }}>切回逐期计算可恢复原设置。</div>}
            {r.periodic && <ConfigProvider componentDisabled={readonly}>
              <PeriodicEditor value={r.periodic} ctx={ctx} readonly={readonly} savedMode={scheme.rewardPeriodModeDrafts?.[r.id]?.mode}
                onModeChange={(mode) => update((draft) => switchRewardPeriodMode(draft, r.id, mode))}
                onChange={(v) => set((x) => { x.periodic = v; })} />
            </ConfigProvider>}
  </>;
  const eligGroups = <>
            {eligHints.map((t) => <Alert key={t} type="warning" showIcon style={{ marginBottom: 8, padding: '4px 8px', fontSize: 12.5 }} title={t} />)}
            {r.eligibility.map((g, gi) => (
              <div key={g.id}>
              {gi > 0 && <div className="cond-join and"><span>且</span></div>}
              <Flex gap={8} align="flex-start" className={r.eligibility.length > 1 ? 'elig-block' : undefined} style={{ marginBottom: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {g.effect === 'coefficient' && <Tooltip title="“不满足时打折”请在“限制与调整”中添加系数（条件 + 系数），并删除本条件组"><Tag color="warning" style={{ marginBottom: 6 }}>原设置：不满足按系数调整</Tag></Tooltip>}
                  <ConfigProvider componentDisabled={readonly}><ConditionBuilder value={g} scope={eligScope}
                    onChange={(ng) => set((x) => { x.eligibility = ng.items.length ? x.eligibility.map((y) => (y.id === g.id ? ng : y)) : x.eligibility.filter(y=>y.id!==g.id); })} /></ConfigProvider>
                </div>
                {!readonly && canShare(g) && <Tooltip title="移到“对象与范围 · 参加门槛”，对全部奖励项生效；本项不再单独保留">
                  <Button size="small" type="link" style={{ padding: 0 }} onClick={() => shareGroup(g.id)}>对全部奖励项生效</Button>
                </Tooltip>}
                {!readonly && <Button size="small" type="text" danger aria-label="删除条件组" icon={<DeleteOutlined />} onClick={() => set((x) => { x.eligibility = x.eligibility.filter((y) => y.id !== g.id); })} />}
              </Flex>
              </div>
            ))}
  </>;
  const monthBlock = <>
            {monthCondition && <div className="elig-block" style={{ marginBlock: 8 }}>
              <Flex justify="space-between" align="center" wrap gap={8} style={{ marginBottom: 8 }}>
                <Typography.Text strong>{SETTLEMENT_MONTH_CONDITION}</Typography.Text>
                {!readonly && <Popconfirm title="移除兑现月条件？" okText="移除" cancelText="取消" onConfirm={() => set((x) => { delete x.settlementMonthEligibility; })}>
                  <Button size="small" type="text" danger aria-label="移除兑现月条件" icon={<DeleteOutlined />} />
                </Popconfirm>}
              </Flex>
              <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>按本批兑现所属月份取值。不满足时，本项在该批次不兑现。</Typography.Paragraph>
              <MeasureUseCtx.Provider value={{ kind: 'reward', rewardId: r.id, settlementMonth: true }}>
                <ConfigProvider componentDisabled={readonly}><ConditionBuilder value={monthCondition} scope={monthScope}
                  onChange={(group) => set((x) => { x.settlementMonthEligibility = group; })} /></ConfigProvider>
              </MeasureUseCtx.Provider>
            </div>}
  </>;
  const stdFields = <>
            {stdPending && <Alert type="warning" showIcon style={{ marginBottom: 10, padding: '6px 10px' }} title="奖励标准由原方案复制带入，请核对档位、金额、比例是否适用于本方案。"
              action={!readonly && <Button size="small" type="link" onClick={() => update((x) => confirmCopyDate(x, stdKey))}>已核对</Button>} />}
            {rateInput && r.rateSource && <Typography.Paragraph strong style={{marginBottom:8}}>{rewardStandardLines(r,rewardRuleCtx)[0]}</Typography.Paragraph>}
            <ConfigProvider componentDisabled={readonly}><StandardEditor rateInput={rateInput} key={r.id} value={r.standard} drafts={scheme.rewardStandardDrafts?.[r.id]}
              ctx={rewardRuleCtx} readonly={readonly} onChange={(s) => set((x) => { x.standard = s; })} onSwitch={switchStandard} /></ConfigProvider>

  </>;
  const tailFields = <>
            {(r.groupInclusions ?? []).filter(rule => !used.some(m => m.id === rule.target.measureId)).map(rule =>
              <Flex key={rule.target.measureId} gap={8} align="center"><span>原营业组计数指标已移出奖励标准</span>
                {!readonly && <Popconfirm title="移除原指标的计入条件？" onConfirm={() => set(item => {
                  item.groupInclusions = item.groupInclusions?.filter(old => old.target.measureId !== rule.target.measureId);
                })}><Button size="small">移除计入条件</Button></Popconfirm>}</Flex>)}
            <RecordProcessing reward={r} scheme={scheme} used={used} readonly={readonly}
              onParamChange={(id, key, value) => update((draft) => {
                const measure = draft.measures.find((m) => m.id === id);
                if (measure && !measure.ref) (measure.source.params ??= {})[key] = value;
              })}
              onChange={(value) => set((item) => {
                if (value) item.recordProcessing = value;
                else delete item.recordProcessing;
              })} />
  </>;
  const controlFields = <>
            {r.organizationPayout?.enabled && <Flex wrap gap={6} align="center" style={{ marginBottom: 6 }}>
              <Typography.Text type="secondary">{organizationPayoutText(r, scheme)}</Typography.Text>
              <Button size="small" type="link" onClick={() => nav(`/schemes/${scheme.id}/settlement?focus=${ISSUE_FOCUS.settlementPayee}`)}>查看领取与分配</Button>
            </Flex>}
            <ConfigProvider componentDisabled={readonly}><ControlsEditor value={r.controls} ctx={ctx} emptyText={embedded ? '' : undefined}
              coefficientDrafts={scheme.rewardCoefficientDrafts?.[r.id]}
              onChange={controls => { if (!readonly) update(draft => replaceRewardControls(draft, r.id, controls)); }}
              onCoefficientModeChange={(id, mode) => { if (!readonly) update(draft => switchCoefficientMode(draft, r.id, id, mode, newId('g'))); }} />
            </ConfigProvider>
  </>;

  /* ---------- 一屏版：只保留“达标条件 + 奖励标准”，其余规则按需添加 ---------- */
  if (embedded) {
    const has: Record<string, boolean> = {
      controls: r.controls.length > 0 || !!r.organizationPayout?.enabled, cycle: !!r.periodic, month: !!monthCondition,
      grain: !!r.calculationGrain || grain === 'subOrg', period: !followsPeriod || periodPending,
    };
    const on = (key: string) => has[key] || shown.includes(key);
    const addable = [
      { key: 'cycle', label: '按月或按季逐期计算', tip: '各期独立判断、独立计奖，可设置连续达成要求' },
      { key: 'month', label: '兑现月条件', tip: '发放当月须满足的条件，不满足时该批次不兑现' },
      { key: 'grain', label: '计奖单位', tip: '默认按方案对象计奖；可改为逐张保单、逐场活动、逐个下辖机构、下辖团队或网点独立计奖' },
    ].filter((item) => !on(item.key));
    const add = (key: string) => {
      if (key === 'cycle') changePeriodicity('periodic');
      else if (key === 'month') set((x) => { x.settlementMonthEligibility = { id: newId('g'), logic: 'and', items: [blankCondition(monthScope)] }; });
      setShown([...shown, key]);
    };
    const rule = (label: string, body: React.ReactNode, id?: string) => (
      <div className="one-rule" id={id} tabIndex={-1}><div className="one-rule-label">{label}</div><div className="one-rule-body">{body}</div></div>
    );
    return (
      <MeasureUseCtx.Provider value={{ kind: 'reward', rewardId: r.id }}>
        <div className="one-reward">
          {copyAlert}
          <Flex gap={8} wrap align="center" style={{ marginBottom: 4 }}>
            <Input aria-label="奖励项名称" value={r.name} disabled={readonly} onChange={(e) => set((x) => { x.name = e.target.value; })} style={{ width: 'min(340px, 100%)', fontWeight: 600 }} />
            <span style={{ flex: 1 }} />
            {issueCount > 0 && <Button size="small" onClick={() => openPanel('check')}>待处理（{issueCount}）</Button>}
            <Button size="small" onClick={() => openPanel('trial')}>单人试算</Button>
          </Flex>
          {rule('达标条件', <>
            {eligGroups}
            {!r.eligibility.length && (readonly ? '无' : <Space wrap>
              <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => set((x) => { x.eligibility.push({ id: newId('g'), logic: 'and', items: [blankCondition(eligScope)] }); })}>设置达标条件</Button>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>选指标、填达到多少；不设置时，满足“条件限制”即可获得本项奖励</Typography.Text>
            </Space>)}
          </>, ISSUE_FOCUS.rewardEligibility)}
          {rule('奖励标准', <>
            {stdFields}
            {used.length > 0 && <Flex gap={6} wrap align="center" style={{ marginTop: 10 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>所用指标</Typography.Text>
              {used.map((m) => <Tooltip key={m.id} title="查看口径，可更换指标"><Button id={`reward-measure-${m.id}`} className="one-reward-measure" size="small" onClick={() => hub?.openEdit(m.id, { rewardId: r.id })}>{measureName(m, scheme.measures)}</Button></Tooltip>)}
            </Flex>}
            {used.map((m) => <GroupInclusionEditor key={m.id} m={m} reward={r} scheme={scheme} readonly={readonly} update={update} />)}
            {tailFields}
          </>, ISSUE_FOCUS.rewardStandard)}
          {(!readonly || on('controls')) && rule('限制与调整', controlFields, ISSUE_FOCUS.rewardControl)}
          {on('cycle') && rule('逐期计算', cycleFields, ISSUE_FOCUS.rewardObject)}
          {on('month') && monthCondition && rule('兑现月条件', monthBlock)}
          {on('grain') && rule('计奖单位', grainFields, on('cycle') ? undefined : ISSUE_FOCUS.rewardObject)}
          {on('period') && rule('本项期间', periodFields)}
          {!readonly && addable.length > 0 && <Flex gap={6} wrap align="center" className="one-add">
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>需要时添加</Typography.Text>
            {addable.map((item) => <Tooltip key={item.key} title={item.tip}><Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => add(item.key)}>{item.label}</Button></Tooltip>)}
          </Flex>}
          <Drawer title="奖励项核对" size={520} open={sideOpen} onClose={() => setSideOpen(false)}
            focusable={{ focusTriggerAfterClose: restorePanelFocus }}>{panel}</Drawer>
        </div>
      </MeasureUseCtx.Provider>
    );
  }

  return (
    <MeasureUseCtx.Provider value={{ kind: 'reward', rewardId: r.id }}>
    <div>
      <Flex className="reward-editor-head" justify="space-between" align="center" gap={8} wrap>
        <Input aria-label="奖励项名称" value={r.name} disabled={readonly} onChange={(e) => set((x) => { x.name = e.target.value; })} style={{ width: 'min(380px, 100%)', fontWeight: 600, fontSize: 16 }} />
        <Space wrap>
          {!wide && <>
            {!embedded && <Button onClick={() => openPanel('narr')}>规则预览</Button>}
            <Button onClick={() => openPanel('check')}>检查结果{issueCount > 0 ? `（${issueCount}）` : ''}</Button>
            <Button aria-label="试算" autoInsertSpace={false} onClick={() => openPanel('trial')}>{embedded ? '单人试算' : '试算'}</Button>
          </>}
          {!embedded && <Button type="link" onClick={() => nav(`/schemes/${scheme.id}/rewards`)}>返回奖励项</Button>}
        </Space>
      </Flex>

            {copyAlert}
      <div className={`workbench${wide ? ' workbench-wide' : ''}`}>
        {/* ---------------- 左：配置区 ---------------- */}
        <div>
          <SectionCard id={ISSUE_FOCUS.rewardObject} no="1" title="统计期间与计算周期" status={invalidSubOrg && !readonly ? 'error' : secStatus(ISSUE_FOCUS.rewardObject)}
            defaultOpen={invalidSubOrg || !followsPeriod || !!r.periodic || hasSavedPeriod || periodPending || secStatus(ISSUE_FOCUS.rewardObject) !== 'ok'}
            summary={`${grainLabel}${grain === 'subOrg' && selectedScope ? ` · ${selectedScope.label}` : grain === 'unit' && unitScope ? ` · ${scopeText(unitScope, scheme)}` : ''}；${periodText(r.period, scheme)}${r.periodic ? '；逐期计算' : ''}`}>
            {periodFields}
            {grainFields}
            {cycleFields}
          </SectionCard>

          <SectionCard id={ISSUE_FOCUS.rewardEligibility} no="2" title="本项条件" status={secStatus(ISSUE_FOCUS.rewardEligibility)}
            defaultOpen={r.eligibility.length > 0 || !!monthCondition}
            summary={eligibilitySummary || '无'}>
            {pe.items.length > 0 && (
              <details className="shared-conds">
                <summary>另有 {pe.items.length} 项参加条件对全部奖励项生效，本项不必重复填写</summary>
                <ul>{pe.items.map((item) => <li key={item.id}>{groupText({ id: item.id, logic: 'and', items: [item] }, ctx)}</li>)}</ul>
                {!readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => nav(`/schemes/${scheme.id}/participants?focus=${ISSUE_FOCUS.participantsEligibility}`)}>到“对象与范围”修改</Button>}
              </details>
            )}
            {eligGroups}
            {monthBlock}
            {!readonly && <Space wrap>
              {!r.eligibility.length && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => set((x) => { x.eligibility.push({ id: newId('g'), logic: 'and', items: [blankCondition(eligScope)] }); })}>添加本项条件</Button>}
              {!monthCondition && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => set((x) => {
                x.settlementMonthEligibility = { id: newId('g'), logic: 'and', items: [blankCondition(monthScope)] };
              })}>添加兑现月条件</Button>}
            </Space>}
            {r.eligibility.length > 0 && <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>不满足则本项不发放。豁免情形用“满足任一”子组表达。</Typography.Paragraph>}
          </SectionCard>

          <SectionCard id={ISSUE_FOCUS.rewardStandard} no="3" title="奖励标准" status={secStatus(ISSUE_FOCUS.rewardStandard)}
            summary={rewardStandardLines(r, rewardRuleCtx)[0]}>
            {stdFields}
            {used.length > 0 && <>
              <div className="sub-title" style={{ marginTop: 18 }}>引用指标（{used.length}）</div>
              <div className="ref-list">
                {used.map((m) => {
                  const usesHere = measureUses(scheme, m.id).filter((use) => use.rewardId === r.id);
                  const periods = [...new Set(measureStatRows(m, scheme, usesHere).map(({ period }) => period))];
                  return (
                    <div key={m.id}><Flex id={`reward-measure-${m.id}`} tabIndex={-1} gap={8} align="center" className="ref-row">
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Typography.Text strong>{measureName(m, scheme.measures)}</Typography.Text>
                        {multiScope && m.scopeId === 'self' && <Tag variant="filled" style={{ marginInlineStart: 6 }}>统计{scopeLabelFor(m, scheme, r.id)}</Tag>}
                        <div style={{ fontSize: 12, color: '#888' }}>{sourceText(m.source, scheme.measures, { codes: false })}{plainFilters(m).filter((c) => !c.fixed).length ? `；筛选项 ${plainFilters(m).filter((c) => !c.fixed).length} 项` : ''}</div>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>统计期间 · {periods.join('；')}{m.statMode ? ` · ${statModeText(m, scheme, m.unitLabel ?? '', r)}` : ''}</Typography.Text>
                      </div>
                      <DataStatusTag status={m.dataStatus} />
                      <Button size="small" type="text" icon={<EditOutlined />} onClick={() => hub?.openEdit(m.id, { rewardId: r.id })}>查看口径</Button>
                    </Flex><GroupInclusionEditor m={m} reward={r} scheme={scheme} readonly={readonly} update={update}/></div>
                  );
                })}
              </div>
            </>}
            {tailFields}
          </SectionCard>

          <SectionCard id={ISSUE_FOCUS.rewardControl} no="4" title="限制与调整" status={secStatus(ISSUE_FOCUS.rewardControl)} defaultOpen={r.controls.length > 0}
            summary={controlsInOrder(r.controls).map((c) => controlText(c, ctx)).join('；') || '未设置'}>
            {controlFields}
          </SectionCard>

        </div>

        {wide && <div className="side-panel"><Card size="small" styles={{ body: { paddingTop: 0 } }}>{panel}</Card></div>}
      </div>
      {!wide && <Drawer title="奖励项核对" size={520} open={sideOpen} onClose={() => setSideOpen(false)}
        focusable={{ focusTriggerAfterClose: restorePanelFocus }}>{panel}</Drawer>}
    </div>
    </MeasureUseCtx.Provider>
  );
}
