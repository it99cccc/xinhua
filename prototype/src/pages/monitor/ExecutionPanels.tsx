import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, DatePicker, Descriptions, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import type { Scheme } from '@/types/scheme';
import type { Runtime } from '@/types/lifecycle';
import { canOperate, monthEnd, pct, yuan } from '@/utils/lc';
import { publishExecution, saveExecutionRule } from '@/utils/executionOperations';
import { executionRoi, executionRule } from '@/utils/executionRules';
import { genAccrual } from '@/utils/engine';
import { safeExecutionReturn } from '@/utils/executionNavigation';
import { orgName } from '@/mock/library';
import { seeDoc } from '@/utils/guard';
import { DocStatusTag, Section } from '@/components/lc';

export function PublicationPanel({ schemeId }: { schemeId?: string }) {
  const { lc, visible, user, can } = useLC(); const act = useAct(); const nav = useNavigate();
  const list = visible.filter(s => (!schemeId || s.id === schemeId) && ['approved', 'running', 'settling', 'settled', 'evaluated', 'terminated'].includes(s.status));
  return <Section title="发布与送达" extra={<Typography.Text type="secondary">按已审批版本发布至执行机构与渠道</Typography.Text>}>
    <Table size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 8, hideOnSinglePage: true }} expandable={{ expandedRowRender: s => {
      const records = lc.runtimes.find(r => r.schemeId === s.id)?.deliveries ?? [];
      return records.length ? <Table size="small" rowKey="id" pagination={false} dataSource={records} columns={[
        { title: '版本', render: (_, r) => `v${r.version}` }, { title: '接收机构', render: (_, r) => orgName(r.orgId) }, { title: '渠道', dataIndex: 'channel' },
        { title: '送达结果', render: (_, r) => <Tag color={r.status === '已送达' ? 'green' : 'red'}>{r.status}</Tag> },
        { title: '接收人数', render: (_, r) => r.recipients.length }, { title: '时间', dataIndex: 'at' }, { title: '原因', dataIndex: 'reason' },
      ]} /> : <Alert type="info" title="历史版本未留存逐机构送达回执，可发布当前已审批版本以登记接收结果。" />;
    } }} columns={[
      { title: '子方案', render: (_, s) => <a onClick={() => nav(`/archive/${s.id}?tab=rules`)}>{s.basic.name}</a> },
      { title: '执行范围', render: (_, s) => `${orgName(s.basic.orgId)}｜${s.basic.channel}` },
      { title: '版本', render: (_, s) => `v${s.version}` },
      { title: '发布结果', render: (_, s) => { const rt = lc.runtimes.find(r => r.schemeId === s.id)!; const rows = rt.deliveries?.filter(r => r.version === s.version) ?? []; return rows.length ? <Space><Tag color={rows.every(r => r.status === '已送达') ? 'green' : 'orange'}>送达 {rows.filter(r => r.status === '已送达').length}/{rows.length}</Tag></Space> : <Tag>{rt.publishedAt ? '已发布 · 回执待登记' : '待发布'}</Tag>; } },
      { title: '操作', render: (_, s) => { const rt = lc.runtimes.find(r => r.schemeId === s.id)!; const rows = rt.deliveries?.filter(r => r.version === s.version) ?? []; const failed = rows.some(r => r.status === '失败'); return <Space><a onClick={() => nav(`/archive/${s.id}?tab=rules`)}>查询规则</a>{can('plan.change') && canOperate(user, s.basic.orgId, s.basic.channel) && ['approved', 'running', 'settling'].includes(s.status) && <Button size="small" disabled={!!rows.length && !failed} onClick={() => act(c => publishExecution(c, s.id, failed), '发布任务已处理，请核对各机构送达结果')}>{failed ? '重试失败送达' : rows.length ? '已送达' : '一键发布'}</Button>}</Space>; } },
    ]} />
  </Section>;
}

export function ExecutionRulePanel({ scheme, runtime }: { scheme: Scheme; runtime: Runtime }) {
  const { lc, user, today, can } = useLC(); const act = useAct(); const [open, setOpen] = useState(false); const [form] = Form.useForm();
  const r = executionRule(lc, runtime), roi = executionRoi(lc, scheme, runtime, today);
  const able = can('sys.manage') || (['handler', 'finance'].includes(user.role) && canOperate(user, scheme.basic.orgId, scheme.basic.channel));
  return <>
    <Section title="本方案预警规则" extra={able && <Button onClick={() => { form.setFieldsValue({ costAhead: r.costAhead * 100, targetLag: r.targetLag * 100, roiThreshold: (r.roiThreshold ?? .2) * 100, roiBaseline: r.roiBaseline }); setOpen(true); }}>设置阈值与投产比基准</Button>}>
      <Descriptions size="small" column={3} items={[
        { key: 'version', label: '规则版本', children: runtime.executionRule ? `v${runtime.executionRule.version} · ${runtime.executionRule.effectiveAt}` : '沿用系统默认规则' },
        { key: 'cost', label: '投入超前', children: `${r.costAhead * 100} 个百分点` }, { key: 'target', label: '达成滞后', children: `${r.targetLag * 100} 个百分点` },
        { key: 'roi', label: '投产比 / 基准', children: roi.reason || `${roi.actual?.toFixed(2)} / ${roi.baseline}` },
        { key: 'deviation', label: '偏离 / 阈值', children: `${pct(roi.deviation)} / 低于基准 ${roi.threshold * 100}%` },
        { key: 'formula', label: '口径', children: '产出 ÷ 累计应兑；偏离＝实际 ÷ 基准 − 1' },
      ]} />
      <Typography.Text type="secondary">负责人和财务接收同一预警；缺少基准或零投入时显示不可计算，不判为正常。</Typography.Text>
    </Section>
    <Modal title="设置本方案预警规则" open={open} onCancel={() => setOpen(false)} okText="保存并生效" onOk={async () => { const v = await form.validateFields(); if (act(c => { saveExecutionRule(c, scheme.id, { costAhead: v.costAhead / 100, targetLag: v.targetLag / 100, roiThreshold: v.roiThreshold / 100, roiBaseline: v.roiBaseline ?? undefined }); return true; }, '规则已保存，预警将按新阈值复核')) setOpen(false); }}>
      <Alert type="info" showIcon title="投产比基准应来自已确认的立项测算。保存后留存旧版本，并重新检查当前异常。" style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical">
        <Form.Item name="costAhead" label="投入领先时间进度（百分点）" rules={[{ required: true }]}><InputNumber min={0} max={100} /></Form.Item>
        <Form.Item name="targetLag" label="目标落后时间进度（百分点）" rules={[{ required: true }]}><InputNumber min={0} max={100} /></Form.Item>
        <Form.Item name="roiBaseline" label="已确认的立项投产比基准（非金额产出可留空）"><InputNumber min={0.01} precision={4} /></Form.Item>
        <Form.Item name="roiThreshold" label="实际投产比低于基准（%）" rules={[{ required: true }]}><InputNumber min={0} max={100} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

export function AccrualTasks({ schemeId }: { schemeId?: string }) {
  const { lc, user, today, visible, can } = useLC(); const { schemes } = useStore(); const act = useAct(); const nav = useNavigate(); const [sp] = useSearchParams();
  const [open, setOpen] = useState(false); const [form] = Form.useForm();
  const target = schemes.find(s => s.id === schemeId);
  const ids = new Set(visible.map(s => s.id));
  const docs = lc.docs.filter(d => d.type === 'accrual' && d.status !== 'voided' && seeDoc(lc, user, d) && d.schemeIds.some(id => ids.has(id)) && (!schemeId || d.schemeIds.includes(schemeId))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const channels = [...new Set(visible.filter(s => canOperate(user, s.basic.orgId, s.basic.channel)).map(s => s.basic.channel))];
  const eligible = can('accrual.create') && user.role === 'finance' && (!target || canOperate(user, target.basic.orgId, target.basic.channel));
  const returnTo = schemeId ? `/archive/${schemeId}?${new URLSearchParams({ ...Object.fromEntries(sp), tab: 'settle' })}` : '/monitor?tab=accrual';
  return <Section title="阶段性预提任务" extra={<Space><Button onClick={() => nav(`/accrual?${new URLSearchParams({ scheme: schemeId ?? '', returnTo })}`)}>月度预提工作台</Button>{eligible && <Button type="primary" onClick={() => { form.setFieldsValue({ kind: 'temporary', date: dayjs(today), channel: target?.basic.channel ?? channels[0], node: '阶段结束', reason: '' }); setOpen(true); }}>发起预提</Button>}</Space>}>
    <Alert style={{ marginBottom: 12 }} type="info" showIcon title="月度与关键节点临时预提共用余额，范围包含期间已结束但仍未结清的方案。" description={eligible ? '按本机构、渠道统一生成批次；当前子方案作为定位条件，不拆成第二套计提。' : '由本机构财务审核岗生成并提交；可在此查询批次与推送结果。'} />
    <Table size="small" rowKey="id" dataSource={docs} pagination={{ pageSize: 8, hideOnSinglePage: true }} rowClassName={d => d.id === sp.get('batch') ? 'execution-focus-row' : ''} columns={[
      { title: '预提单', render: (_, d) => <a onClick={() => nav(`/docs/${d.id}?${new URLSearchParams({ returnTo: safeExecutionReturn(returnTo), scheme: schemeId ?? '' })}`)}>{d.no}</a> },
      { title: '类型 / 截止日', render: (_, d) => <><Tag color={d.payload.accrualKind === 'temporary' ? 'purple' : 'blue'}>{d.payload.accrualKind === 'temporary' ? '临时' : '月度'}</Tag>{d.payload.accrualCutoff ?? monthEnd(d.payload.month!)}</> },
      { title: '触发原因', render: (_, d) => d.payload.accrualTrigger ?? '月末定期计提' },
      { title: '目标预提余额（元）', align: 'right', render: (_, d) => yuan(schemeId ? d.payload.accrual?.find(l => l.schemeId === schemeId)?.final : d.amount) },
      { title: '审批', render: (_, d) => <DocStatusTag status={d.status} /> },
      { title: '财务 / 集市', render: (_, d) => ['SAP', '财务数据集市'].map(system => <div key={system}>{system}：{lc.ifaces.find(i => i.docId === d.id && i.system === system && ['月度预提', '临时预提', '预提明细'].includes(i.biz))?.status ?? (d.status === 'approved' ? '无回执' : '待审批')}</div>) },
    ]} />
    <Modal title="生成阶段性预提批次" open={open} onCancel={() => setOpen(false)} okText="生成并核对明细" onOk={async () => { const v = await form.validateFields(); const date = v.date.format('YYYY-MM-DD'); const id = act(c => genAccrual(c, date.slice(0, 7), v.channel, { kind: v.kind, cutoff: date, trigger: v.kind === 'temporary' ? `${v.node}：${v.reason}` : undefined })); if (id) { setOpen(false); nav(`/docs/${id}?${new URLSearchParams({ returnTo, scheme: schemeId ?? '' })}`); } }}>
      <Form form={form} layout="vertical">
        <Form.Item name="kind" label="触发类型" rules={[{ required: true }]}><Select options={[{ value: 'monthly', label: '月度定期' }, { value: 'temporary', label: '关键节点临时' }]} /></Form.Item>
        <Form.Item name="channel" label="核算渠道" rules={[{ required: true }]}><Select options={channels.map(value => ({ value, label: value }))} /></Form.Item>
        <Form.Item name="date" label="统计截止日（月度按所选月份月末测算）" rules={[{ required: true }]}><DatePicker disabledDate={d => d.format('YYYY-MM-DD') > today} /></Form.Item>
        <Form.Item noStyle shouldUpdate>{({ getFieldValue }) => getFieldValue('kind') === 'temporary' && <><Form.Item name="node" label="关键节点" rules={[{ required: true }]}><Select options={['阶段结束', '规则变更生效', '专项重估'].map(value => ({ value, label: value }))} /></Form.Item><Form.Item name="reason" label="节点编号或触发依据" rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item></>}</Form.Item>
      </Form>
    </Modal>
  </Section>;
}
