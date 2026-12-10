/**
 * P05 方案 · 引用指标汇总
 *
 * 指标在方案目标、方案对象条件、奖励项中引用后，自动出现在这里；同一指标全方案只登记一份，可在多处、以不同取值方式使用。
 * 本页用于核对：引用了哪些指标（来源、版本、口径全文）、各在哪里以什么取值方式使用；并处理指标更新（有新版本、已停用）。
 * 口径在指标中心定义，本页不修改口径；需要不同口径时更换指标，或另存为新指标。
 * 数据可得性按“计奖所用指标”与“只用于方案目标的指标”分开计数，与检查页同一口径（PD14）。
 */
import { useState } from 'react';
import { App, Button, Card, Empty, Flex, Modal, Space, Statistic, Tag, Typography } from 'antd';
import { FileSearchOutlined, PlusOutlined } from '@ant-design/icons';
import type { DataStatus, Measure } from '@/types/scheme';
import { useScheme } from './SchemeShell';
import { DataStatusTag, PageHeader } from '@/components/common';
import { useMeasureHub } from '@/components/MeasureHub';
import { DefView, LevelTag } from '@/components/IndicatorKit';
import { useLC } from '@/store/lifecycle';
import { calculationMeasures, measureUsedInObjectScopeDraft, measureUsedInRewardDraft, measureUses } from '@/utils/measureUsage';
import { confirmCopyDate, copyDateKey, copyDatePending, measureCopyDateConditions } from '@/utils/checks';
import { caliberList, productLimits, productText, timeLimits } from '@/utils/fixedRules';
import { defOfMeasure, refName, refState } from '@/utils/indicatorLib';
import { conditionText, measureStatRows, periodText, scopeLabelFor } from '@/utils/describe';
import { DATA_STATUS } from '@/utils/labels';

export default function Measures({ embedded }: { embedded?: boolean } = {}) {
  const { message } = App.useApp();
  const { scheme, update, readonly } = useScheme();
  const hub = useMeasureHub();
  const { lc } = useLC();
  const [takeId, setTakeId] = useState<string>();
  const selectedTake = scheme.measures.find((m) => m.id === takeId);
  const calc = calculationMeasures(scheme);
  const calcIds = new Set(calc.map((m) => m.id));
  const targetOnly = scheme.measures.filter((m) => !calcIds.has(m.id) && measureUses(scheme, m.id).some((u) => u.kind === 'target'));
  const count = (list: Measure[], s: DataStatus) => list.filter((m) => m.dataStatus === s).length;
  const notReady = (list: Measure[]) => list.filter((m) => m.dataStatus !== 'mapped').length;

  const cals = caliberList(scheme);
  const usesOf = (id: string) => measureUses(scheme, id);
  const removeUnused = (id: string) => update((draft) => {
    if (measureUses(draft, id).length || measureUsedInRewardDraft(draft, id) || measureUsedInObjectScopeDraft(draft, id)) {
      message.warning('该指标仍有引用，请核对后再移除。');
      return;
    }
    draft.measures = draft.measures.filter((measure) => measure.id !== id);
  });
  const takeLimits = (m: Measure) => {
    const time = m.ownTime ? timeLimits(m).map((c) => conditionText(c, { measures: scheme.measures })).join('且') || '不设其他日期要求' : '';
    const product = m.ownProduct ? `保单：${productText(productLimits(m))}` : '';
    return [time, product].filter(Boolean);
  };
  const takeText = (m: Measure, rid?: string) => {
    const scope = scopeLabelFor(m, scheme, rid);
    const period = m.period ? periodText(m.period, scheme) : '按使用位置的统计期间';
    return [scope, period, ...takeLimits(m)].join(' · ');
  };

  const CopyFlag = ({ id }: { id: string }) => (copyDatePending(scheme, copyDateKey.measure(id))
    ? <Space size={4}><Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>已按新方案期间预填，待核对</Tag>{!readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => update((x) => confirmCopyDate(x, copyDateKey.measure(id)))}>确认</Button>}</Space> : null);
  const statusLine = (list: Measure[]) => (
    <Space wrap>{DATA_STATUS.map((s) => <span key={s.value}><DataStatusTag status={s.value} /> {count(list, s.value)}</span>)}</Space>
  );

  return (
    <div>
      {!embedded && <PageHeader title="引用指标汇总"
        extra={!readonly && <Button icon={<PlusOutlined />} onClick={() => hub?.openNew()}>从指标库引用</Button>} />}

      <Card size="small" style={{ marginBottom: 12 }}>
        <Flex gap={40} wrap align="flex-start">
          <Statistic title="引用指标" value={cals.length} suffix={<span style={{ fontSize: 13, color: '#888' }}>（取值 {scheme.measures.length} 种）</span>} />
          <div>
            <div style={{ fontSize: 13, color: '#888', marginBottom: 6 }}>数据可得性 · 计奖所用指标 {calc.length} 项{notReady(calc) ? `，${notReady(calc)} 项未接入或需导入` : ''}</div>
            {statusLine(calc)}
            {targetOnly.length > 0 && (
              <div style={{ fontSize: 12.5, color: '#888', marginTop: 6 }}>
                另有方案目标所用 {targetOnly.length} 项{notReady(targetOnly) ? `（${notReady(targetOnly)} 项未接入或需导入）` : ''}，不影响兑现
              </div>
            )}
          </div>
        </Flex>
      </Card>

      {cals.length ? cals.map((c) => {
        const m = c.rep;
        const st = refState(lc.indicators, m);
        return (
          <Card key={c.key} size="small" className="measure-card" style={{ marginBottom: 10 }} id={`measure-${m.id}`}>
            <Flex justify="space-between" align="flex-start" gap={8}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <Flex gap={8} align="center" wrap>
                  <Button type="link" size="small" style={{ height: 'auto', padding: 0, fontWeight: 600, whiteSpace: 'normal', textAlign: 'left' }}
                    onClick={() => hub?.openEdit(m.id)}>{refName(m)}</Button>
                  {m.ref ? <>{st.ci && <LevelTag level={st.ci.level} />}<Tag variant="filled">v{m.ref.version}</Tag></> : <Tag variant="filled">{m.source.common ? '常用指标' : '基础指标'}</Tag>}
                  <DataStatusTag status={m.dataStatus} />
                  <Tag variant="filled">{m.unitLabel}</Tag>
                  {st.newer && <Tag color="gold">指标已更新至 v{st.ci!.version}，本方案仍按 v{m.ref!.version} 口径</Tag>}
                  {st.disabled && <Tag color="red">指标已停用</Tag>}
                </Flex>
                <div style={{ margin: '6px 0 4px' }}><DefView def={defOfMeasure(m)} compact /></div>
                <div className="take-list">
                  {c.members.map((x) => {
                    const uses = usesOf(x.id);
                    const rid = uses.find((u) => u.kind === 'reward')?.rewardId;
                    const target = uses.length > 0 && uses.every((u) => u.kind === 'target');
                    const savedUses = [
                      measureUsedInRewardDraft(scheme, x.id) ? '暂存的计奖配置' : '',
                      measureUsedInObjectScopeDraft(scheme, x.id) ? '暂存的统计范围' : '',
                    ].filter(Boolean);
                    const periods = measureStatRows(x, scheme, uses);
                    const separatePeriods = uses.some((u) => u.settlementMonth || u.installmentCondition) || new Set(periods.map(({ period }) => period)).size > 1;
                    const usePeriods = separatePeriods ? periods : [];
                    const usesWithoutPeriod = separatePeriods
                      ? uses.filter((u) => u.kind === 'measure' || u.kind === 'settlement')
                      : uses;
                    const pendingDates = measureCopyDateConditions(scheme, x)
                      .filter((condition) => copyDatePending(scheme, copyDateKey.condition(condition.id)));
                    return (
                      <Flex key={x.id} id={x.id === m.id ? undefined : `measure-${x.id}`} gap={8} align="center" wrap className="take-line">
                        <span className="take-chip static">{target ? `方案范围合计 · ${x.period ? periodText(x.period, scheme) : '方案期间'}` : separatePeriods ? scopeLabelFor(x, scheme, rid) : takeText(x, rid)}</span>
                        {c.members.length > 1 && <Button size="small" type="link" onClick={() => setTakeId(x.id)}>查看取值</Button>}
                        {usesWithoutPeriod.length > 0 && <Typography.Text style={{ fontSize: 12.5 }}>用于：{usesWithoutPeriod.map((u) => u.label).join('、')}</Typography.Text>}
                        {savedUses.length > 0 && <Typography.Text style={{ fontSize: 12.5 }}>被{savedUses.join('、')}引用</Typography.Text>}
                        {!uses.length && !savedUses.length && <Typography.Text type="warning" style={{ fontSize: 12.5 }}>尚未使用</Typography.Text>}
                        {usePeriods.length > 0 && <div style={{ flexBasis: '100%', fontSize: 12.5 }}>
                          {usePeriods.map((row, index) => <div key={index}>{row.use} · {row.period}</div>)}
                        </div>}
                        {!readonly && !uses.length && !savedUses.length && <Button size="small" type="link" danger onClick={() => removeUnused(x.id)}>移除</Button>}
                        <CopyFlag id={x.id} />
                        {pendingDates.length > 0 && <div style={{ flexBasis: '100%' }}>
                          {pendingDates.map((condition) => <Space key={condition.id} size={6} wrap>
                            <Tag color="gold" variant="filled">复制日期待核对</Tag>
                            <Typography.Text>{conditionText(condition, { measures: scheme.measures })}</Typography.Text>
                            {!readonly && <Button size="small" type="link" onClick={() => update((draft) =>
                              confirmCopyDate(draft, copyDateKey.condition(condition.id)))}>确认指标日期</Button>}
                          </Space>)}
                        </div>}
                      </Flex>
                    );
                  })}
                </div>
              </div>
              <Button type="text" size="small" icon={<FileSearchOutlined />} onClick={() => hub?.openEdit(m.id)}>{readonly ? '查看口径' : '查看 / 更换'}</Button>
            </Flex>
          </Card>
        );
      }) : <Card><Empty description="本方案尚未引用指标"><Typography.Text type="secondary">方案对象仅使用人员条件且奖励标准为定额时，可以不引用指标。</Typography.Text></Empty></Card>}

      <Modal title="指标取值" open={!!selectedTake} onCancel={() => setTakeId(undefined)}
        footer={<Button onClick={() => setTakeId(undefined)}>关闭</Button>}>
        {selectedTake && <Space orientation="vertical" size={8}>
          <Space wrap>
            <Typography.Text strong>{refName(selectedTake)}</Typography.Text>
            <DataStatusTag status={selectedTake.dataStatus} />
          </Space>
          {measureStatRows(selectedTake, scheme, usesOf(selectedTake.id)).map(({ use, scope, period }, index) =>
            <Typography.Text key={index}>{[use, scope, period].filter(Boolean).join(' · ')}</Typography.Text>)}
          {takeLimits(selectedTake).map((limit) => <Typography.Text key={limit}>{limit}</Typography.Text>)}
        </Space>}
      </Modal>
    </div>
  );
}
