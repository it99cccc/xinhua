import { usesResultList } from '@/utils/recordProcessing';
/**
 * 试算面板：输入单个对象的试算输入（指标取值、人员属性），逐步展示计算过程与试算结果
 */
import { useMemo, useState } from 'react';
import { Alert, AutoComplete, Checkbox, Divider, Flex, InputNumber, Select, Typography } from 'antd';
import { CheckCircleTwoTone, CloseCircleTwoTone, QuestionCircleTwoTone } from '@ant-design/icons';
import type { ConditionGroup, RewardItem, Scheme } from '@/types/scheme';
import { analyzeGates } from '@/utils/indicatorGates';
import { FormulaTrial } from './FormulaEditor';
import { dimensions, flatOrgs, indicators } from '@/mock/library';
import { calculationUnitText, fieldLabel, fieldUnit, grainOf, installmentMeasurePeriodText, isObjectTotalControl, measureName, organizationPayoutText, periodText, rewardMeasurePeriodText, scopeLabelFor, subOrgCalculationScope, type MCtx } from '@/utils/describe';
import { schemeCapActive } from '@/utils/checks';
import { installmentWhenText, recoveryTargetNames } from '@/utils/installments';
import { objectName, objectRanks } from '@/utils/fixedRules';
import { channelDisplayName } from '@/utils/labels';
import { collectTrialFields, runTrial, trialEligibilityInputs, trialInstallments, trialStepGroups, type Inputs } from '@/utils/trial';
import { RewardMergeTrial } from './RewardMergeTrial';
import { personTargetLevel, targetRefLabel } from '@/utils/targetRate';
import { isPeriodCount } from '@/utils/achieveCount';

const trialAmount = (value: number) => `${value.toLocaleString('zh-CN', { maximumFractionDigits: 8 })} 元`;
const installmentAmount = (value: number) => `${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 元`;
const conditionStatus = (ok: boolean | null) => ok == null ? '待补输入' : ok ? '满足' : '不满足';

export function TrialCalc({ reward, scheme, ctx, schemeEligibility }: { reward: RewardItem; scheme: Scheme; ctx: MCtx; schemeEligibility?: ConditionGroup }) {
  const [inp, setInp] = useState<Inputs>({});
  const [assumeEligible, setAssumeEligible] = useState(false);
  const [orgId, setOrgId] = useState<string>();
  const [selectedLevel, setSelectedLevel] = useState<string>();
  const [partId, setPartId] = useState<string>();
  const [alreadyPaid, setAlreadyPaid] = useState<number | null>(null);
  const balance = reward.installmentBalance;
  const parts = reward.installments ?? [];
  const hasInstallments = parts.length > 0;
  const currentPart = parts.find((item) => item.id === partId) ?? parts[0];
  const grain = grainOf(reward, scheme.measures);
  const listStandard = reward.standard.mode === 'list' ? reward.standard : undefined;
  const levels = listStandard?.outputByLevel.map((row) => row.level.trim()).filter(Boolean) ?? [];
  const uniqueLevels = levels.filter((level, index) => levels.indexOf(level) === index && levels.lastIndexOf(level) === index);
  const approvedLevel = listStandard?.importName.trim() && selectedLevel && uniqueLevels.includes(selectedLevel) ? selectedLevel : undefined;
  const hasEligibility = !!schemeEligibility?.items.length;
  const fields = useMemo(() => collectTrialFields(reward, assumeEligible ? undefined : schemeEligibility, approvedLevel, scheme, currentPart, inp), [reward, assumeEligible, schemeEligibility, approvedLevel, scheme, currentPart, inp]);
  const trialOptions = useMemo(() => ({
    schemeEligibility, schemeEligibilityInputs: trialEligibilityInputs(fields, inp), assumeEligible, orgId, approvedLevel,
  }), [fields, inp, schemeEligibility, assumeEligible, orgId, approvedLevel]);
  const res = useMemo(() => runTrial(reward, inp, ctx, trialOptions), [reward, inp, ctx, trialOptions]);
  const mergeBase = scheme.rewards.length > 1 && reward.settlementMonthEligibility && !hasInstallments
    ? runTrial(reward, inp, ctx, { ...trialOptions, beforeSettlement: true })
    : res;
  const payout = organizationPayoutText(reward, scheme);
  const hasSubtotalAdjustment = !!payout || (!!grain && reward.controls.some(isObjectTotalControl));
  const hasUnresolvedControls = hasSubtotalAdjustment || res.hasDeferredControls;
  const installments = trialInstallments(reward, inp, hasUnresolvedControls ? null : res.final, alreadyPaid, scheme.basic.milestones);
  const reconciliation = installments.reconciliation;
  const needsOrganization = !res.unsupported
    && (res.steps.some((step) => step.parameterScope === 'organization') || mergeBase.steps.some((step) => step.parameterScope === 'organization'));
  const hasRewardRelations = scheme.settlement.relations.some((item) => item.relation !== 'both' && (item.a === reward.id || item.b === reward.id));
  const installmentResultLabel = schemeCapActive(scheme) || hasRewardRelations ? '本期金额（合并及总额控制前）' : '本期可兑试算';
  const orgScope = subOrgCalculationScope(reward, scheme);
  const participants = scheme.participants;
  const ranks = participants.objectType === 'person' && participants.population.mode === 'rule' && participants.eligibility.logic === 'and'
    ? objectRanks(scheme)
    : [];
  const recipient = ranks.length === 1 ? ranks[0] : objectName(scheme);
  const unitLabel = grain === 'unit' ? '单个计奖单位' : grain === 'subOrg' ? '单家下辖机构' : grain === 'event' ? '单场' : grain === 'policy' ? '单张保单' : '单个奖励对象';
  const resultLabel = hasSubtotalAdjustment ? `${unitLabel}试算金额（归集前）`
    : balance ? `${unitLabel}终核试算金额（冲抵前）`
    : hasInstallments ? `${unitLabel}计奖金额（分期前）` : `${unitLabel}试算金额`;
  const hasDistributionNote = !!(scheme.settlement.proxyNote?.trim() || (scheme.participants.objectType === 'org' && scheme.settlement.redistribution?.trim())
    || scheme.settlement.recipientArrangements?.some(({ rewardIds }) => rewardIds.includes(reward.id)));
  const context = <dl className="trial-context">
    <dt>计奖单位</dt><dd>{calculationUnitText(grain)}</dd>
    {orgScope && <><dt>计奖范围</dt><dd>{orgScope}</dd></>}
    <dt>奖励归集</dt><dd>{payout ?? (grain === 'subOrg' ? `汇总至所属${recipient}` : recipient)}</dd>
  </dl>;
  const listInput = listStandard && <div style={{ marginBottom: 12 }}>
    <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 6 }}>
      批准名单 · {listStandard.importName.trim() || '待填写'}
    </Typography.Paragraph>
    <Select aria-label="已核定奖励等级" placeholder="选择已核定奖励等级" allowClear
      disabled={!listStandard.importName.trim() || !uniqueLevels.length} value={approvedLevel} onChange={setSelectedLevel}
      options={uniqueLevels.map((level) => ({ value: level, label: level }))} style={{ width: '100%' }} />
    {(!listStandard.importName.trim() || !uniqueLevels.length) && <Typography.Text type="secondary">请先填写批准名单名称，并设置可唯一匹配的等级。</Typography.Text>}
  </div>;

  if (listStandard && !approvedLevel) return <div>{context}{listInput}</div>;

  return (
    <div>
      {context}
      {listInput}
      {hasEligibility && <Checkbox checked={assumeEligible} onChange={e => setAssumeEligible(e.target.checked)} style={{ marginBottom: 8 }}>按已满足方案参与条件试算</Checkbox>}
      {currentPart && (reward.settlementMonthEligibility || parts.some((part) => part.condition?.items.length || part.recovery?.condition?.items.length)) && (
        <Flex style={{ marginBottom: 12 }} align="center" gap={8} wrap>
          <Typography.Text strong>本次核对期次</Typography.Text>
          <Select aria-label="本次核对期次" size="small" value={currentPart.id} onChange={setPartId}
            options={parts.map((part, index) => ({ value: part.id, label: part.label || `第${index + 1}期` }))} />
        </Flex>
      )}
      {fields.map(({ key: k, ref: f, values, use, caption, memberCount, targetInput }) => {
        if (targetInput && f.kind === 'target') {
          const t = scheme.basic.targets.find((x) => x.id === f.targetId);
          const tm = t && scheme.measures.find((x) => x.id === t.measureId);
          const whose = scheme.participants.objectType === 'person' ? `所属${(t && personTargetLevel(t)) ?? '机构'}` : '本机构';
          const title = targetInput === 'actual'
            ? `${t?.label ?? '方案目标'} · ${whose}实际值`
            : `${t?.label ?? '方案目标'} · ${whose}目标值`;
          const sub = targetInput === 'actual'
            ? (tm ? `用于计算${targetRefLabel(t, 'rate')} · ${measureName({ ...tm, scopeId: 'self', period: undefined }, ctx.measures)}` : undefined)
            : t?.value.kind === 'byOrg' ? '不填写时按分机构目标取所属机构的值' : '不填写时取方案目标值';
          return <div key={k}><Flex justify="space-between" align="center" gap={8} style={{ marginBottom: 10 }}>
            <div className="trial-field-name"><div>{title}</div>{sub && <Typography.Text type="secondary">{sub}</Typography.Text>}</div>
            <InputNumber aria-label={title} size="small" style={{ width: 140, flexShrink: 0 }} value={inp[k] as number} placeholder={targetInput === 'value' ? '按方案目标' : undefined}
              onChange={(v) => setInp({ ...inp, [k]: v })} suffix={t?.unit} />
          </Flex></div>;
        }
        const dim = f.kind === 'dimension' ? dimensions.find((d) => d.id === f.dimensionId) : undefined;
        const m = f.kind === 'measure' ? ctx.measures.find((x) => x.id === f.measureId) : undefined;
        const fieldName = m && !isPeriodCount(m) ? measureName({ ...m, scopeId: 'self', period: undefined }, ctx.measures) : fieldLabel(f, ctx);
        const name = memberCount ? caption : [caption,fieldName].filter(Boolean).join(' · ');
        const useName = use === 'settlementMonth' ? '兑现月' : use === 'eligibility' ? '参与条件' : use === 'shared' ? '参与条件与奖励项' : '奖励项';
        const source = use === 'installment' ? [
          `${currentPart?.label || '本期'}核对条件`,
          m && scopeLabelFor(m, scheme, reward.id),
          m && installmentMeasurePeriodText(m, scheme),
        ].filter(Boolean).join(' · ')
          : use === 'settlementMonth' ? [currentPart?.label, useName, m && scopeLabelFor(m, scheme, reward.id)].filter(Boolean).join(' · ') : m ? [
          useName,
          scopeLabelFor(m, scheme, use === 'eligibility' ? undefined : reward.id),
          use === 'eligibility' ? periodText(m.period ?? { mode: 'scheme' }, scheme) : rewardMeasurePeriodText(m, reward, scheme),
        ].join(' · ') : undefined;
        const verified = m && reward.recordProcessing && usesResultList(reward.recordProcessing) && m.id === reward.recordProcessing.measureId && use !== 'eligibility';
        const label = [name, source, verified && '输入核定清单中的取值'].filter(Boolean).join(' · ');
        const standardOptions = dim?.options?.map(option => dim.id === 'D05-15'
          ? { ...option, label: channelDisplayName(option.value) }
          : option);
        const options = [
          ...[...values].map(value => standardOptions?.find(option => option.value === value) ?? { value, label: `${value}（本规则已配置）` }),
          ...(standardOptions?.filter(option => !values.has(option.value)) ?? []),
        ];
        const isBool = dim?.valueType === 'bool' || m?.unitLabel === '是/否' || (f.kind === 'period' && f.stat === 'firstAchieved');
        const gatedPeople = !verified && m?.source.entryGates?.length && !m.statMode && !m.source.countOf && m.aggregate === 'countDistinct'
          && m.unitLabel === '人' && indicators.find(i => i.id === m.source.indicatorId)?.category === '人力类';
        return (
          <div key={k}><Flex justify="space-between" align="center" gap={8} style={{ marginBottom: 10 }}>
            <div className="trial-field-name">
              <div>{name}</div>
              {verified && <Typography.Text type="secondary">输入核定清单中的取值</Typography.Text>}
              {source && <Typography.Text type="secondary">{source}</Typography.Text>}
            </div>
            {memberCount ? <InputNumber aria-label={label} size="small" value={inp[k] as number} min={0} max={k.includes('role%3A') ? 1 : 100} precision={0} onChange={v=>setInp({...inp,[k]:v})} placeholder="样例人数" /> : isBool ? <Select aria-label={label} size="small" style={{ width: 120, flexShrink: 0 }} allowClear placeholder="未填写"
              value={inp[k] == null ? undefined : String(inp[k])}
              options={[{ value: 'true', label: '是' }, { value: 'false', label: '否' }]}
              onChange={(v) => setInp({ ...inp, [k]: v == null ? undefined : v === 'true' })} />
              : standardOptions ? <Select aria-label={label} size="small" style={{ width: 160, flexShrink: 0 }} showSearch optionFilterProp="label" allowClear
                  value={inp[k] as string} options={options} onChange={(v) => setInp({ ...inp, [k]: v })} />
                : dim && (dim.valueType === 'enum' || dim.valueType === 'multiEnum') ? <AutoComplete aria-label={label} size="small" style={{ width: 160, flexShrink: 0 }} allowClear
                    placeholder="选择或输入" options={options} filterOption={(input, option) => String(option?.label ?? '').includes(input)}
                    value={(inp[k] ?? '') as string} onChange={(v) => setInp({ ...inp, [k]: v })} />
                : dim && (dim.valueType === 'date' || dim.valueType === 'dateRange') ? <input aria-label={label} className="ant-input ant-input-sm" style={{ width: 120, flexShrink: 0 }}
                    placeholder="yyyy-mm-dd" value={(inp[k] ?? '') as string} onChange={(e) => setInp({ ...inp, [k]: e.target.value })} />
                  : <InputNumber aria-label={label} size="small" style={{ width: 120, flexShrink: 0 }} value={inp[k] as number} onChange={(v) => setInp({ ...inp, [k]: v })} suffix={fieldUnit(f, ctx) === '是/否' ? undefined : fieldUnit(f, ctx)} />}
          </Flex>
            {gatedPeople ? <details style={{ marginBottom: 10 }}>
              <summary>按人员明细试算达标人数</summary>
              <Typography.Text type="secondary">每行填写一位人员的期间实际值。有折算时，分栏填写各档折算前的业绩，每张保单只计入一档。</Typography.Text>
              <FormulaTrial analysis={analyzeGates(m!.source.entryGates!, true)} onApply={n => setInp(prev => ({ ...prev, [k]: n }))} />
            </details> : null}
          </div>
        );
      })}
      {needsOrganization && <Flex justify="space-between" align="center" gap={8} style={{ marginBottom: 8 }}>
        <div className="trial-field-name"><div>试算对象所属机构</div><Typography.Text type="secondary">分机构取值时按所选机构取目标值、参数</Typography.Text></div>
        <Select aria-label="试算对象所属机构" placeholder="搜索机构" showSearch optionFilterProp="label" allowClear
          style={{ width: 200, flexShrink: 0 }} value={orgId} onChange={setOrgId} options={flatOrgs.map(o => ({ value: o.id, label: o.name }))} /></Flex>}
      <Divider style={{ margin: '10px 0' }} />
      {res.unsupported ? <Alert type="info" showIcon title={res.unsupported} /> : (
        <>
          <Flex role="status" justify="space-between" align="center" gap={8} wrap
            style={{ marginBottom: 8, padding: '8px 10px', background: '#f0f5ff', borderRadius: 6 }}>
            <div><b>{resultLabel}</b>{res.hasDeferredControls && res.final != null && <Typography.Text type="warning" style={{ display: 'block', fontSize: 12 }}>汇总控制待核</Typography.Text>}</div>
            <b style={{ color: res.final == null ? '#8a5200' : '#1d4ed8', fontSize: 16 }}>{res.final == null ? '暂无法计算' : trialAmount(res.final)}</b>
          </Flex>
          {trialStepGroups(res.steps).map(({ outcome, steps }, index) => {
            const rows = steps.map((step, row) => (
              <div key={row} style={{ fontSize: 12.5, lineHeight: 1.7 }}>
                {step.ok === true ? <CheckCircleTwoTone twoToneColor="#52c41a" /> : step.ok === false ? <CloseCircleTwoTone twoToneColor="#ff4d4f" /> : step.ok === null ? <QuestionCircleTwoTone twoToneColor="#faad14" /> : <span style={{ display: 'inline-block', width: 14 }}>·</span>}{' '}
                <b>{step.label}</b>　{step.detail}
              </div>
            ));
            const fields = outcome === 'undetermined' ? [...new Set(steps.flatMap((step) => step.fieldsToCheck ?? []))] : [];
            return outcome ? (
              <details key={`${outcome}-${index}`} className="trial-tier-details">
                <summary>
                  {outcome === 'undetermined' ? '待判定档位' : '未命中档位'}（{steps.length} 档）
                  {!!fields.length && <span> · 待核对{fields.join('、')}</span>}
                </summary>
                {rows}
              </details>
            ) : <div key={index}>{rows}</div>;
          })}
          {hasInstallments && <section className="trial-installments" aria-label="分期兑现试算">
            <Typography.Text strong>{balance ? '预兑现与终核试算' : '分期兑现试算'}</Typography.Text>
            {hasUnresolvedControls && <div>各期金额须在汇总和控制处理后核对。</div>}
            {!installments.rows.length && <div>{balance ? '请先补齐预兑和终核安排。' : '请先补齐分期兑现安排和比例。'}</div>}
            {balance && <>
              <Flex gap={8} align="center" wrap style={{ marginTop: 6 }}>
                <Typography.Text>实际已兑现额</Typography.Text>
                <InputNumber aria-label="实际已兑现额" size="small" value={alreadyPaid} onChange={setAlreadyPaid} min={0} precision={2} suffix="元" />
                <Typography.Text type="secondary">按原兑现单填写</Typography.Text>
              </Flex>
              {balance.difference === 'review' && <Typography.Text type="warning">终核冲抵口径待确认</Typography.Text>}
              {installments.difference != null && installments.difference < 0 && (
                <Typography.Text type="warning">已兑超过终核试算 {installmentAmount(-installments.difference)}，差额待核对。</Typography.Text>
              )}
            </>}
            {reconciliation && <div style={{ marginTop: 4 }}>
              <Typography.Text type="secondary">分币基数 {installmentAmount(reconciliation.total)} · 各期合计 {installmentAmount(reconciliation.subtotal)}</Typography.Text>
              {reconciliation.difference !== 0 && <Typography.Text type="warning" style={{ display: 'block' }}>
                各期合计{reconciliation.difference > 0 ? '少' : '多'} {installmentAmount(Math.abs(reconciliation.difference))}。
                {reconciliation.cannotAdjust ? '末期金额不足以调整，请复核分期比例或尾差处理。' : '尾差待确认。'}
              </Typography.Text>}
              {reconciliation.adjustment !== 0 && <Typography.Text style={{ display: 'block' }}>
                末期已{reconciliation.adjustment > 0 ? '增加' : '扣减'} {installmentAmount(Math.abs(reconciliation.adjustment))}
              </Typography.Text>}
            </div>}
            {installments.rows.map(({ part, planned, monthOk, partOk, recoveryOk, payable }, index) => (
              <div className="trial-installment" key={part.id}>
                <Flex align="baseline" justify="space-between" gap={8} wrap>
                  <Typography.Text strong>{part.label}{!balance && ` · ${part.pct}%`}</Typography.Text>
                  {!balance && <Typography.Text type="secondary">分币试算 {planned == null ? '待计算' : installmentAmount(planned)}</Typography.Text>}
                </Flex>
                <div>{installmentWhenText(part, scheme.basic.milestones)}</div>
                {reward.settlementMonthEligibility && <div>兑现月条件 · {conditionStatus(monthOk)}</div>}
                {part.condition?.items.length ? <div>本期附加条件 · {conditionStatus(partOk)}</div> : null}
                {part.recovery && <div>
                  追回「{recoveryTargetNames(parts, part)}」已兑金额 · {recoveryOk == null ? '待补输入' : recoveryOk ? '触发' : '未触发'}
                </div>}
                {balance && index === 0 ? <Typography.Text type="secondary">核定依据 · {balance.advanceBasis}</Typography.Text>
                  : <Typography.Text strong>{balance && installmentResultLabel === '本期可兑试算' ? '终核应补试算' : installmentResultLabel} · {payable == null ? '待核对' : installmentAmount(payable)}</Typography.Text>}
              </div>
            ))}
          </section>}
        </>
      )}
      <RewardMergeTrial scheme={scheme} reward={reward} amount={mergeBase.final} deferred={mergeBase.hasDeferredControls}
        contextKey={JSON.stringify([inp, assumeEligible, orgId, approvedLevel])} />
      <Typography.Paragraph type="secondary" style={{ fontSize: 11.5, marginTop: 8 }}>
        正式兑现需复核批量汇总和方案总额控制。{hasRewardRelations && '奖励项之间的兑现关系需在合并时核对。'}{hasDistributionNote && '分配或代领安排按兑现配置复核。'}
      </Typography.Paragraph>
    </div>
  );
}
