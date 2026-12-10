/**
 * 限制与调整编辑（公共组件，奖励项区块 4）
 * 同一作用阶段内按列表顺序执行，可在阶段内调整顺序。
 * 封顶范围：每个对象 / 每张保单 / 每场活动 / 每个机构（机构层级）/ 每个团队（团队层级）；层级取 utils/labels.ts 组织层级字典。
 *   存储上“每个机构”“每个团队”均为 scope = perOrg + orgLevel，按层级所属类别区分显示。
 */
import { useState } from 'react';
import { App, Button, Checkbox, Dropdown, Flex, Input, InputNumber, Select, Space, Table, Tag, Typography } from 'antd';
import { PlusOutlined, DeleteOutlined, ArrowUpOutlined, FilterOutlined } from '@ant-design/icons';
import type { CoefficientDraft, CoefficientMode, Control, OrgLevel } from '@/types/scheme';
import { admissionListFor, admissionLists, controlsInOrder, controlText, fieldLabel, fieldUnit, groupText, type MCtx } from '@/utils/describe';
import { FieldPicker, newId, useLocked } from './ConditionBuilder';
import { ORG_UNIT_LEVELS, TEAM_LEVELS, coefficientRangeControl, type OrgLevelItem } from '@/utils/labels';
import { GroupQuotaTrial } from './GroupQuotaTrial';
import { defaultQuotaOrderBasis, quotaDimensions, quotaOrderOverride } from '@/utils/groupQuota';
import { ParamInput } from './common';
import { ConditionModal, NumericRangeInput } from './StandardEditor';

const P0 = { kind: 'single' as const, value: null };

const templates: { key: Control['type']; label: string; desc: string; make: () => Control }[] = [
  { key: 'cap', label: '封顶', desc: '每个对象、每张保单、每场活动或每个机构的上限', make: () => ({ id: newId('x'), type: 'cap', scope: 'perObject', value: P0, measure: 'amount' }) },
  { key: 'floor', label: '保底', desc: '不低于指定金额', make: () => ({ id: newId('x'), type: 'floor', value: P0 }) },
  { key: 'coefficient', label: '系数调整', desc: '满足条件时乘以系数，或按指标查系数表', make: () => ({ id: newId('x'), type: 'coefficient', label: '调节系数', value: 1 }) },
  { key: 'deduct', label: '扣减', desc: '满足触发条件时扣减金额', make: () => ({ id: newId('x'), type: 'deduct', label: '扣减', when: { id: newId('g'), logic: 'and', items: [] }, value: P0 }) },
  { key: 'times', label: '次数上限', desc: '方案期间内享受次数上限', make: () => ({ id: newId('x'), type: 'times', max: 1, window: '方案期间内' }) },
  { key: 'quota', label: '名额', desc: '整体或按维度分配名额，先到先得或按排名', make: () => ({ id: newId('x'), type: 'quota', total: null, order: 'firstCome' }) },
  { key: 'admissionRef', label: '引用入围名单', desc: '沿用其他奖励项已核定的入围结果', make: () => ({ id: newId('x'), type: 'admissionRef', matchBasis: '' }) },
  { key: 'round', label: '取整', desc: '结果保留小数位数', make: () => ({ id: newId('x'), type: 'round', mode: 'half', digits: 2 }) },
];

const levelOptions = (list: OrgLevelItem[]) => list.map((x) => ({ value: x.value, label: x.note ? `${x.label}（${x.note}）` : x.label }));
const isTeamLevel = (level?: string) => !!level && TEAM_LEVELS.some((x) => x.value === level);

function ControlBody({ c, onChange, ctx, coefficientDraft, onCoefficientModeChange }: {
  c: Control; onChange: (c: Control) => void; ctx: MCtx;
  coefficientDraft?: CoefficientDraft; onCoefficientModeChange: (mode: CoefficientMode) => void;
}) {
  const { modal } = App.useApp();
  const [cond, setCond] = useState(false);
  const [editingQuotaBasis, setEditingQuotaBasis] = useState(false);
  const locked = useLocked();
  switch (c.type) {
    case 'cap':
      return (
        <Space wrap>
          <Select aria-label="封顶范围" style={{ width: 130 }} value={c.scope === 'perOrg' && isTeamLevel(c.orgLevel) ? 'perTeam' : c.scope}
            onChange={(v: string) => v === 'perTeam' ? onChange({ ...c, scope: 'perOrg', orgLevel: TEAM_LEVELS[0].value as OrgLevel })
              : onChange({ ...c, scope: v as typeof c.scope, orgLevel: v === 'perOrg' ? (isTeamLevel(c.orgLevel) ? undefined : c.orgLevel) : undefined })}
            options={[{ value: 'perObject', label: '每个对象' }, { value: 'perPolicy', label: '每张保单' }, { value: 'perEvent', label: '每场活动' }, { value: 'perOrg', label: '每个机构' }, { value: 'perTeam', label: '每个团队' }]} />
          {c.scope === 'perOrg' && <Select aria-label={isTeamLevel(c.orgLevel) ? '团队层级' : '机构层级'} style={{ width: 200 }} value={c.orgLevel} placeholder="选择层级" popupMatchSelectWidth={false}
            onChange={(v: string) => onChange({ ...c, orgLevel: v as OrgLevel })}
            options={levelOptions(isTeamLevel(c.orgLevel) ? TEAM_LEVELS : ORG_UNIT_LEVELS)} />}
          <Select style={{ width: 90 }} value={c.measure} onChange={(v) => onChange({ ...c, measure: v })} options={[{ value: 'amount', label: '金额' }, { value: 'count', label: '次数' }]} />
          <ParamInput value={c.value} unit={c.measure === 'amount' ? '元' : '次'} onChange={(v) => onChange({ ...c, value: v })} />
        </Space>
      );
    case 'floor': return <ParamInput value={c.value} unit="元" onChange={(v) => onChange({ ...c, value: v })} />;
    case 'times': return <Space><Input style={{ width: 140 }} value={c.window} onChange={(e) => onChange({ ...c, window: e.target.value })} />最多<InputNumber min={1} style={{ width: 80 }} value={c.max} onChange={(v) => onChange({ ...c, max: v ?? 1 })} />次</Space>;
    case 'quota': {
      const rule = c.verification;
      const group = c.groupBy;
      const override = quotaOrderOverride(c);
      // 把旧方案里的排序依据带到名额本身，切换分组或取消名单时仍可沿用。
      const quota = { ...c, orderBasis: override || undefined,
        groupBy: group && { ...group, orderBasis: undefined },
        verification: rule && { ...rule, orderBasis: undefined } };
      const changeOrder = (order: typeof c.order) => {
        const change = () => {
          onChange({ ...quota, order, orderBasis: undefined, verification: quota.verification && { ...quota.verification, tieBreak: '' } });
          setEditingQuotaBasis(false);
        };
        if (!override.trim() && !rule?.tieBreak.trim()) {
          change();
          return;
        }
        modal.confirm({
          title: '切换名额取得方式', content: `切换后将按「${defaultQuotaOrderBasis(order)}」排序，并清除原有的自定义排序或同序约定。`,
          okText: '切换', cancelText: '取消', focusable: { autoFocusButton: 'cancel' },
          onOk: change,
        });
      };
      return (
        <Flex vertical gap={8}>
          <Space wrap>
            统计维度<Select aria-label="名额统计维度" showSearch optionFilterProp="label" style={{ width: 205 }} value={group?.dimension ?? 'shared'}
              options={[{ label: '整体', options: [{ value: 'shared', label: '整体名额（可分机构设值）' }] }, ...quotaDimensions()]}
              onChange={dimension => onChange({ ...quota, groupBy: dimension === 'shared' ? undefined :
                { dimension, limit: group?.limit ?? null } })} />
            {group ? <>每组名额<InputNumber aria-label="每组名额" min={1} precision={0} suffix="个" value={group.limit}
              onChange={limit => onChange({ ...c, groupBy: { ...group, limit } })} /></> : <>总名额<InputNumber aria-label="总名额" style={{ width: 100 }} value={c.total} placeholder="不限" onChange={(v) => onChange({ ...c, total: v })} />
            分机构名额<ParamInput value={c.byOrg ?? P0} unit="个" onChange={(v) => onChange({ ...c, byOrg: v })} /></>}
            <Select aria-label="名额取得方式" style={{ width: 126 }} value={c.order} onChange={changeOrder}
              options={[{ value: 'firstCome', label: '先到先得' }, { value: 'rank', label: '按排名' }]} />
            {!locked && <Button size="small" type="link" aria-expanded={editingQuotaBasis}
              onClick={() => setEditingQuotaBasis(!editingQuotaBasis)}>{editingQuotaBasis ? '收起排序设置' : '调整排序依据'}</Button>}
          </Space>
          {editingQuotaBasis && !locked && <Space wrap>
            <Input aria-label="名额排序依据" addonBefore="排序依据" style={{ width: 340, maxWidth: '100%' }} maxLength={100}
              placeholder={`默认按${defaultQuotaOrderBasis(c.order)}`} value={override}
              onChange={e => onChange({ ...quota, orderBasis: e.target.value })} />
            {override.trim() && <Button type="link" size="small"
              onClick={() => onChange({ ...quota, orderBasis: undefined })}>恢复默认</Button>}
          </Space>}
          {group && <GroupQuotaTrial key={group.dimension + c.order} quota={c} />}
          <div><Checkbox checked={!!rule} onChange={(e) => {
            if (e.target.checked) {
              onChange({ ...quota, verification: { tieBreak: '', listName: '' } });
            } else {
              modal.confirm({
                title: '取消核定名单', content: '已登记的核定阶段、名单名称和同序处理会一并移除。',
                okText: '取消使用', cancelText: '保留名单', focusable: { autoFocusButton: 'cancel' },
                onOk: () => onChange({ ...quota, verification: undefined }),
              });
            }
          }}>使用核定名单</Checkbox></div>
          {rule && <Flex vertical gap={8}>
            <Space wrap>
              核定阶段<Select aria-label="名额核定阶段" style={{ width: 140 }} placeholder="选择阶段" value={rule.stage}
                options={[{ value: 'admission', label: '入围时核定' }, { value: 'award', label: '获奖时核定' }]}
                onChange={(stage) => onChange({ ...c, verification: { ...rule, stage } })} />
              <Input aria-label="名额核定名单名称" addonBefore="名单名称" placeholder="填写业务核定的名单名称"
                style={{ width: 300, maxWidth: '100%' }} value={rule.listName}
                onChange={(e) => onChange({ ...c, verification: { ...rule, listName: e.target.value } })} />
            </Space>
            <Input aria-label="名额同序处理" addonBefore="同序处理" placeholder="填写规则或留待确认" value={rule.tieBreak}
              onChange={(e) => onChange({ ...c, verification: { ...rule, tieBreak: e.target.value } })} />
          </Flex>}
        </Flex>
      );
    }
    case 'admissionRef': {
      const valueOf = (list: { rewardId: string; quotaId: string }) => JSON.stringify([list.rewardId, list.quotaId]);
      const lists = admissionLists(ctx.scheme, ctx.reward?.id);
      const selected = admissionListFor(c, ctx.scheme, ctx.reward?.id);
      return <Flex vertical gap={8}>
        <Select aria-label="来源入围名单" placeholder="选择其他奖励项的入围名单" style={{ maxWidth: '100%', width: 380 }}
          value={selected ? valueOf(selected) : c.source ? 'unavailable' : undefined}
          options={[
            ...(c.source && !selected ? [{ value: 'unavailable', label: '原名单不可用，请重新选择', disabled: true }] : []),
            ...lists.map((list) => ({ value: valueOf(list), label: `${list.rewardName} · ${list.name}` })),
          ]}
          notFoundContent="请先在来源奖励项登记入围名单"
          onChange={(value) => {
            const list = lists.find((item) => valueOf(item) === value);
            if (list) onChange({ ...c, source: { rewardId: list.rewardId, quotaId: list.quotaId } });
          }} />
        <Input aria-label="入围名单关联依据" addonBefore="关联依据" placeholder="填写用名单中的哪些对象、按什么依据关联"
          value={c.matchBasis} onChange={(e) => onChange({ ...c, matchBasis: e.target.value })} />
      </Flex>;
    }
    case 'round': return <Space><Select style={{ width: 110 }} value={c.mode} onChange={(v) => onChange({ ...c, mode: v })} options={[{ value: 'half', label: '四舍五入' }, { value: 'up', label: '向上' }, { value: 'down', label: '向下' }]} />保留<InputNumber min={0} max={4} style={{ width: 70 }} value={c.digits} onChange={(v) => onChange({ ...c, digits: v ?? 0 })} />位小数</Space>;
    case 'deduct':
      return (
        <Space wrap>
          <Input style={{ width: 140 }} value={c.label} onChange={(e) => onChange({ ...c, label: e.target.value })} />
          <Button size="small" icon={<FilterOutlined />} onClick={() => setCond(true)}>{c.when.items.length ? groupText(c.when, ctx) : c.when.label || '触发条件'}</Button>
          扣<ParamInput value={c.value} unit="元" onChange={(v) => onChange({ ...c, value: v })} />
          <ConditionModal open={cond} title="扣减触发条件" value={c.when} ctx={ctx} onClose={() => setCond(false)} onSave={(g) => { onChange({ ...c, when: g ?? { id: newId('g'), logic: 'and', items: [] } }); setCond(false); }} />
        </Space>
      );
    case 'coefficient':
      return (
        <div>
          <Space wrap>
            <Input aria-label="系数名称" style={{ width: 160 }} value={c.label} onChange={(e) => onChange({ ...c, label: e.target.value })} />
            {!c.rateTable && (ctx.grain || ctx.reward?.organizationPayout?.enabled || c.phase) && <Select<'calculationUnit' | 'objectTotal' | 'organizationPayout'> aria-label="系数作用阶段" style={{ width: 220, maxWidth: '100%' }}
              value={c.phase ?? 'calculationUnit'}
              options={[
                { value: 'calculationUnit', label: '按计奖单位调整' },
                { value: 'objectTotal', label: '汇总到奖励对象后调整' },
                ...(ctx.reward?.organizationPayout?.enabled || c.phase === 'organizationPayout'
                  ? [{ value: 'organizationPayout', label: '汇总到领取机构后调整' }] : []),
              ]}
              onChange={(value) => onChange({ ...c, phase: value === 'calculationUnit' ? undefined : value })} />}
            <Select<CoefficientMode> disabled={c.rateTable || locked} aria-label="系数计算方式" style={{ width: 144 }} value={c.when ? 'when' : 'table'} onChange={onCoefficientModeChange}
              options={[{ value: 'when', label: '满足条件时乘以' }, { value: 'table', label: '按系数表' }]} />
            {c.when && <>
              <Button size="small" icon={<FilterOutlined />} onClick={() => setCond(true)}>{c.when.items.length ? groupText(c.when, ctx) : '设置条件'}</Button>
              ×<InputNumber aria-label="满足条件时的系数" style={{ width: 90 }} step={0.1} value={c.value} onChange={(v) => onChange({ ...c, value: v ?? 1 })} />
            </>}
            {!c.when && <>依据
              {/* 原“按目标达成率”写法仅回显；新配置在依据中选“方案目标”下的目标达成率 */}
              {c.targetId && <Select
                aria-label="系数分档依据" value={c.targetId ?? ''} style={{ minWidth: 165 }}
                options={[{ value: '', label: '指标实际值' }, ...(ctx.scheme?.basic.targets ?? []).filter(t => t.measureId).map(t => ({value:t.id, label:t.label + '达成率'}))]}
                onChange={id => {
                  const target = ctx.scheme?.basic.targets.find(t => t.id === id);
                  onChange({...c, targetId: target?.id, keyRef: target?.measureId ? {kind:'measure', measureId:target.measureId} : undefined});
                }} />}
              {c.targetId ? <Typography.Text type="secondary">{fieldLabel(c.keyRef, {...ctx, reviewUse:'reward'})} ÷ {ctx.scheme?.basic.targets.find(t => t.id === c.targetId)?.label ?? '待选目标'}</Typography.Text> : <FieldPicker label="系数依据" width={190} value={c.keyRef} scope={{ measures: ctx.measures, groups: [] }} onChange={(f) => onChange({ ...c, keyRef: f })} />}</>}
          </Space>
          {!locked && coefficientDraft && <Typography.Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
            {coefficientDraft.mode === 'table' ? '原系数表已暂存，切回可恢复。' : '原条件及系数已暂存，切回可恢复。'}
          </Typography.Text>}
          {!c.when && (
            <div style={{ marginTop: 8 }}>
              <Table size="small" pagination={false} scroll={{ x: 'max-content' }} rowKey={(r) => String((c.table ?? []).indexOf(r))} dataSource={c.table ?? []} locale={{ emptyText: '尚未填写系数表' }} columns={[
                { title: '区间', render: (_v, r, i) => <NumericRangeInput value={r.range} unit={c.targetId ? '%' : fieldUnit(c.keyRef, ctx)}
                  id={coefficientRangeControl(c.id, i)} label={`第 ${i + 1} 档系数`}
                  onChange={range => onChange({ ...c, table: c.table!.map((item, index) => index === i ? { ...item, range } : item) })} /> },
                { title: '系数', render: (_v, r, i) => {
                  const patchRow = (patch: Partial<typeof r>) => onChange({ ...c, table: c.table!.map((x, k) => k === i ? { ...x, ...patch } : x) });
                  const canUseActual = !!c.targetId || fieldUnit(c.keyRef, ctx) === '%' || r.useActualRate;
                  return <Space wrap size={6}>
                    {canUseActual && <Select size="small" aria-label={`第 ${i + 1} 档系数来源`} value={r.useActualRate ? 'actualRate' : 'fixed'}
                      options={[{ value: 'fixed', label: '固定数值' }, { value: 'actualRate', label: '按实际百分比' }]}
                      onChange={(source) => patchRow({ useActualRate: source === 'actualRate' })} />}
                    {r.useActualRate && <Select size="small" aria-label="系数小数位" value={r.ratePrecision ?? -1}
                      options={[-1,0,1,2,3,4].map(n => ({value:n,label:n < 0 ? '保留原值' : '四舍五入至' + n + '位小数'}))}
                      onChange={n => patchRow({ratePrecision:n < 0 ? undefined : n})} />}
                    {!r.useActualRate && <InputNumber size="small" aria-label={`第 ${i + 1} 档系数值`} step={0.1} value={r.factor} onChange={(v) => patchRow({ factor: v ?? 1 })} />}
                  </Space>;
                } },
                ...(locked ? [] : [{ title: '', width: 40, render: (_v: unknown, _r: unknown, i: number) => <Button size="small" type="text" aria-label="删除" icon={<DeleteOutlined />} onClick={() => onChange({ ...c, table: c.table!.filter((_, k) => k !== i) })} /> }]),
              ]} />
              {!locked && <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => onChange({ ...c, table: [...(c.table ?? []), { range: { min: null, max: null, bounds: '[)' }, factor: 1 }] })}>添加一行</Button>}
            </div>
          )}
          <ConditionModal open={cond} title="系数触发条件" value={c.when} ctx={ctx} unavailable={!c.when} onClose={() => setCond(false)} onSave={(g) => { onChange({ ...c, when: g ?? { id: newId('g'), logic: 'and', items: [] } }); setCond(false); }} />
        </div>
      );
  }
}

export function ControlsEditor({ value, onChange, ctx, coefficientDrafts, onCoefficientModeChange, singleEditor = false, only, exclude, addText, emptyText }: {
  singleEditor?: boolean;
  /** 只显示、只可添加这些类型（其余类型保留在数据中） */
  only?: Control['type'][];
  /** 不显示、不可添加这些类型（保留在数据中，由其他位置维护） */
  exclude?: Control['type'][];
  addText?: string; emptyText?: string;
  value: Control[]; onChange: (v: Control[]) => void; ctx: MCtx;
  coefficientDrafts?: Record<string, CoefficientDraft>;
  onCoefficientModeChange: (id: string, mode: CoefficientMode) => void;
}) {
  const locked = useLocked();
  const all = controlsInOrder(value);
  const match = (type: Control['type']) => (!only || only.includes(type)) && !exclude?.includes(type);
  const controls = all.filter((c) => match(c.type));
  const usable = templates.filter((t) => match(t.key));
  return (
    <div>
      {!controls.length && (emptyText === '' ? null : <Typography.Text type="secondary">{emptyText ?? '未设置限制与调整。'}</Typography.Text>)}
      {controls.map((c, i) => {
        const previous = controls[i - 1];
        const canMoveUp = !!previous && (previous.type === 'coefficient' ? previous.phase : undefined) === (c.type === 'coefficient' ? c.phase : undefined);
        return (
          <Flex key={c.id} gap={10} align="flex-start" className="control-row">
            <Tag color="geekblue" style={{ minWidth: 64, textAlign: 'center', marginTop: 4 }}>{i + 1}. {c.type === 'coefficient' && c.rateTable ? (ctx.reward?.rateSource?.tableId === c.id ? '比例已引用' : '备选系数表') : templates.find((t) => t.key === c.type)?.label}</Tag>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ControlBody c={c} ctx={ctx} onChange={(nc) => onChange(value.map((x) => (x.id === c.id ? nc : x)))}
                coefficientDraft={coefficientDrafts?.[c.id]} onCoefficientModeChange={mode => onCoefficientModeChange(c.id, mode)} />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>{controlText(c, ctx)}</Typography.Text>
            </div>
            {!locked && <Space size={0}>
              {!singleEditor && <Button size="small" type="text" aria-label="在同一作用阶段内上移" icon={<ArrowUpOutlined />} disabled={!canMoveUp} onClick={() => {
                const next = [...all];
                const from = next.indexOf(c), to = next.indexOf(previous);
                [next[to], next[from]] = [next[from], next[to]];
                onChange(next);
              }} />}
              <Button size="small" type="text" aria-label="删除" disabled={ctx.reward?.rateSource?.tableId === c.id} title={ctx.reward?.rateSource?.tableId === c.id ? '请先在奖励标准中解除关联' : undefined} icon={<DeleteOutlined />} onClick={() => onChange(value.filter((x) => x.id !== c.id))} />
            </Space>}
          </Flex>
        );
      })}
      {!locked && !singleEditor && <Dropdown trigger={['click']} menu={{ items: usable.map((t) => ({ key: t.key, label: <div><b>{t.label}</b><div style={{ fontSize: 12, color: '#888' }}>{t.desc}</div></div> })), onClick: ({ key }) => onChange([...value, templates.find((t) => t.key === key)!.make()]) }}>
        <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 8 }}>{addText ?? '添加限制与调整'}</Button>
      </Dropdown>}
    </div>
  );
}
