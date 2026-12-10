/** 系统管理 · 审批流程：按单据类型配置环节链（审批 / 报备、办理岗位、触发条件、启停），流程试算，变更记录 */
import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Card, Checkbox, Flex, Form, Input, InputNumber, Modal, Radio, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { flatOrgs, orgName } from '@/mock/library';
import { CHANNELS } from '@/utils/labels';
import { DOC_NAME, ROLE_NAME, orgLevel } from '@/utils/lc';
import { adminOf, cleanName } from '@/utils/libadmin';
import { FLOW_ROLES, SCOPE_NAME, condText, flowDiff, flowProblems, kindName, postText, saveFlow, trialFlow } from '@/utils/sysadmin';
import type { DocType, FlowNode } from '@/types/lifecycle';

const TYPES = Object.keys(DOC_NAME) as DocType[];
const TYPE_NOTE: Partial<Record<DocType, string>> = {
  initiation: '四级机构不具有立项权，方案由所属中支及以上机构发起；金额条件按本次立项申请预算合计判断。',
  change: '方案变更涉及预算增减的，变更通过后另行办理预算调整单。',
  adjust: '金额条件按调整金额判断；“跨预算科目或跨渠道”指调剂的转出、转入预算池科目或渠道不同。',
  accrual: '预提由财务岗位按月发起。',
  settle: '评估底稿随兑现单走同一审批流程；零兑现同样须办理。',
};
const box = (n: FlowNode): React.CSSProperties => ({ width: 190, padding: '10px 12px', borderRadius: 8, background: n.off ? '#f5f5f5' : '#fff', border: `1px ${n.kind === 'file' ? 'dashed' : 'solid'} ${n.off ? '#d9d9d9' : n.kind === 'file' ? '#9254de' : '#91caff'}`, opacity: n.off ? 0.7 : 1 });
const end: React.CSSProperties = { padding: '8px 14px', borderRadius: 16, background: '#f0f5ff', color: '#1d39c4', fontSize: 13, whiteSpace: 'nowrap' };
const Arrow = () => <span style={{ color: '#bfbfbf', fontSize: 16 }}>→</span>;

export default function FlowTab() {
  const { lc } = useLC();
  const act = useAct();
  const { modal } = App.useApp();
  const [type, setType] = useState<DocType>('initiation');
  const saved = lc.settings.flows[type];
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<FlowNode[]>(saved);
  useEffect(() => { setDraft(structuredClone(lc.settings.flows[type])); }, [type, savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [edit, setEdit] = useState<{ index: number } | null>(null);
  const [form] = Form.useForm();
  const [trial, setTrial] = useState({ orgId: 'HB', channel: '个险', amount: 300, cross: false });

  const diff = useMemo(() => flowDiff(saved, draft), [saved, draft]);
  const problems = flowProblems(draft);
  const rows = useMemo(() => trialFlow(lc, draft, type, trial.orgId, trial.channel, trial.amount * 10000, trial.cross), [lc, draft, type, trial]);
  const log = adminOf(lc).flowLog.filter((x) => x.docType === type);
  const switchType = (t: DocType) => { if (t === type) return; if (!diff.length) { setType(t); return; } modal.confirm({ title: '流程修改尚未保存', content: `${DOC_NAME[type]}的流程有 ${diff.length} 项修改未保存，切换后将放弃。`, okText: '放弃修改', cancelText: '继续编辑', onOk: () => setType(t) }); };
  const move = (i: number, d: number) => setDraft((l) => { const n = [...l]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
  const openEdit = (index: number) => {
    const n = draft[index];
    form.setFieldsValue(n ? { name: n.name, kind: n.kind === 'file' ? 'file' : 'approve', scope: n.scope, role: n.role, cond: n.cond?.kind ?? 'none', amount: n.cond?.kind === 'amountGte' ? n.cond.value / 10000 : undefined, level: n.cond?.kind === 'fromLevel' ? n.cond.value : '中支' }
      : { name: '', kind: 'approve', scope: 'branch', role: 'finance', cond: 'none', level: '中支' });
    setEdit({ index });
  };
  const saveNode = async () => {
    const v = await form.validateFields();
    const old = draft[edit!.index];
    const node: FlowNode = { id: old?.id ?? `${v.role}-${v.scope}-${v.name.trim()}-${Date.now().toString(36)}`, name: v.name.trim(), role: v.role, scope: v.scope };
    if (v.cond === 'amountGte') node.cond = { kind: 'amountGte', value: Math.round(v.amount * 10000) };
    else if (v.cond === 'fromLevel') node.cond = { kind: 'fromLevel', value: v.level };
    else if (v.cond === 'crossSubject') node.cond = { kind: 'crossSubject' };
    if (v.kind === 'file') node.kind = 'file';
    if (old?.off) node.off = true;
    if (draft.some((n, i) => i !== edit!.index && n.name.trim() === node.name)) { form.setFields([{ name: 'name', errors: ['环节名称不能重复'] }]); return; }
    setDraft((l) => (old ? l.map((n, i) => (i === edit!.index ? node : n)) : [...l, node]));
    setEdit(null);
  };
  const save = () => modal.confirm({ title: `保存${DOC_NAME[type]}审批流程`, width: 520, okText: '保存', cancelText: '取消',
    content: <div><ul style={{ paddingLeft: 18, margin: '8px 0' }}>{diff.map((d) => <li key={d}>{d}</li>)}</ul><Typography.Text type="secondary">保存后对此后发起（含退回后重新提交）的单据生效；审批中的单据仍按发起时的环节办理。本次修改记入变更记录与操作日志。</Typography.Text></div>,
    onOk: () => { act((c) => saveFlow(c, type, draft), '流程已保存，对新发起的单据生效'); } });
  let seq = 0;

  return (
    <Flex gap={12} align="flex-start">
      <Card size="small" title="单据类型" style={{ width: 210, flex: 'none' }} styles={{ body: { padding: 6 } }}>
        {TYPES.map((t) => { const l = lc.settings.flows[t].filter((n) => !n.off); const f = l.filter((n) => n.kind === 'file').length; return (
          <div key={t} role="button" tabIndex={0} onClick={() => switchType(t)} onKeyDown={(e) => e.key === 'Enter' && switchType(t)} style={{ padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: t === type ? '#e6f4ff' : undefined }}>
            <div style={{ fontWeight: t === type ? 600 : 400 }}>{DOC_NAME[t]}</div>
            <div className="muted">{l.length - f} 个审批环节{f ? `、${f} 个报备` : ''}</div>
          </div>); })}
      </Card>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Card size="small" title={<span>{DOC_NAME[type]}审批流程{diff.length > 0 && <Tag color="warning" style={{ marginLeft: 8 }}>有 {diff.length} 项修改未保存</Tag>}</span>}
          extra={<Space><Button disabled={!diff.length} onClick={() => setDraft(structuredClone(saved))}>还原</Button><Button type="primary" disabled={!diff.length || problems.length > 0} onClick={save}>保存</Button></Space>} style={{ marginBottom: 12 }}>
          {TYPE_NOTE[type] && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>{TYPE_NOTE[type]}</Typography.Paragraph>}
          <Flex gap={8} wrap align="center">
            <span style={end}>发起人提交</span>
            {draft.map((n, i) => (
              <Flex key={n.id} gap={8} align="center">
                <Arrow />
                <div style={box(n)}>
                  <Flex justify="space-between" align="center">
                    <Tag color={n.off ? 'default' : n.kind === 'file' ? 'purple' : 'blue'} style={{ marginInlineEnd: 0 }}>{n.off ? '已停用' : `${n.kind === 'file' ? '' : `${i + 1 - draft.slice(0, i).filter((x) => x.kind === 'file').length} · `}${kindName(n)}`}</Tag>
                    <Tooltip title={n.off ? '启用环节' : '停用环节（保留配置，新发起的单据不经过）'}><Switch size="small" aria-label={`启用-${n.name}`} checked={!n.off} onChange={(v) => setDraft((l) => l.map((x, k) => (k === i ? { ...x, off: v ? undefined : true } : x)))} /></Tooltip>
                  </Flex>
                  <div style={{ fontWeight: 600, margin: '6px 0 2px' }}>{n.name}</div>
                  <div className="muted">{postText(n)}</div>
                  <div style={{ marginTop: 4 }}><Tag color={n.cond ? 'gold' : 'default'} variant="filled" style={{ marginInlineEnd: 0 }}>{condText(n)}</Tag></div>
                  <Flex gap={2} justify="flex-end" style={{ marginTop: 6 }}>
                    <Button type="text" size="small" aria-label={`前移-${n.name}`} icon={<ArrowLeftOutlined />} disabled={i === 0} onClick={() => move(i, -1)} />
                    <Button type="text" size="small" aria-label={`后移-${n.name}`} icon={<ArrowRightOutlined />} disabled={i === draft.length - 1} onClick={() => move(i, 1)} />
                    <Button type="text" size="small" aria-label={`编辑-${n.name}`} icon={<EditOutlined />} onClick={() => openEdit(i)} />
                    <Button type="text" size="small" danger aria-label={`删除-${n.name}`} icon={<DeleteOutlined />} onClick={() => setDraft((l) => l.filter((_x, k) => k !== i))} />
                  </Flex>
                </div>
              </Flex>
            ))}
            <Arrow />
            <Button type="dashed" icon={<PlusOutlined />} onClick={() => openEdit(draft.length)}>新增环节</Button>
            <Arrow />
            <span style={end}>审批完成</span>
          </Flex>
          {problems.length > 0 && <Alert type="error" showIcon style={{ marginTop: 12 }} title={problems.join('；')} />}
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '12px 0 0' }}>审批环节须办理通过后流转下一环节；报备环节在单据提交时送达报备岗位并留痕，不阻断审批。办理人按“办理层级 + 岗位 + 单据渠道”自动确定，本级未设该岗位的逐级向上取。</Typography.Paragraph>
        </Card>

        <Card size="small" title="流程试算" extra={<Typography.Text type="secondary" style={{ fontSize: 12.5 }}>按上方配置（含未保存的修改）计算</Typography.Text>} style={{ marginBottom: 12 }}>
          <Flex gap={12} wrap align="center" style={{ marginBottom: 12 }}>
            <span>发起机构 <Select aria-label="发起机构" showSearch optionFilterProp="label" style={{ width: 190 }} value={trial.orgId} onChange={(v) => setTrial({ ...trial, orgId: v })} options={flatOrgs.map((o) => ({ value: o.id, label: `${o.name}（${o.level}）` }))} /></span>
            <span>渠道 <Select aria-label="渠道" style={{ width: 100 }} value={trial.channel} onChange={(v) => setTrial({ ...trial, channel: v })} options={CHANNELS.map((x) => ({ value: x.value, label: x.label }))} /></span>
            <span>金额 <InputNumber aria-label="金额（万元）" min={0} style={{ width: 120 }} value={trial.amount} onChange={(v) => setTrial({ ...trial, amount: v ?? 0 })} /> 万元</span>
            {type === 'adjust' && <Checkbox checked={trial.cross} onChange={(e) => setTrial({ ...trial, cross: e.target.checked })}>跨预算科目或跨渠道</Checkbox>}
          </Flex>
          <Table size="small" rowKey={(r) => r.node.id} pagination={false} dataSource={rows} rowClassName={(r) => (r.state === 'skip' || r.state === 'off' ? 'muted' : '')}
            columns={[
              { title: '顺序', width: 60, render: (_v, r) => (r.state === 'pass' ? ++seq : '—') },
              { title: '环节', render: (_v, r) => <span style={{ fontWeight: r.state === 'pass' || r.state === 'file' ? 600 : 400 }}>{r.node.name}</span> },
              { title: '结果', width: 110, render: (_v, r) => <Tag color={{ pass: 'blue', file: 'purple', skip: 'default', off: 'default' }[r.state]} style={{ marginInlineEnd: 0 }}>{(r.state === 'pass' || r.state === 'file') && !r.handler ? '缺少办理人' : { pass: '须审批', file: '报备', skip: '不经过', off: '已停用' }[r.state]}</Tag> },
              { title: '依据', dataIndex: 'reason', width: 230 },
              { title: '办理人', render: (_v, r) => (r.state === 'pass' || r.state === 'file' ? (r.handler ? `${cleanName(r.handler.name)}（${orgName(r.org ?? r.handler.orgId)} · ${ROLE_NAME[r.node.role]}）` : <Typography.Text type="danger">未找到办理人</Typography.Text>) : '—') },
            ]} />
          <Typography.Paragraph style={{ margin: '10px 0 0' }}>
            {orgName(trial.orgId)}（{orgLevel(trial.orgId)}）发起 {trial.amount.toLocaleString()} 万元的{DOC_NAME[type]}：经 <b>{rows.filter((r) => r.state === 'pass').length}</b> 个审批环节
            {rows.some((r) => r.state === 'file') && <>，报备 <b>{rows.filter((r) => r.state === 'file').length}</b> 处</>}
            {rows.filter((r) => r.state === 'pass').length ? <>，审批至 <b>{rows.filter((r) => r.state === 'pass').at(-1)!.node.name}</b></> : '，提交后直接生效'}。
            {rows.some(r => r.state === 'pass' && !r.handler) && <Typography.Text type="danger">缺少审批办理人，提交前须补齐。</Typography.Text>}
          </Typography.Paragraph>
        </Card>

        <Card size="small" title={`变更记录（${log.length}）`}>
          <Table size="small" rowKey={(r) => r.time + r.text} pagination={log.length > 6 ? { pageSize: 6, showSizeChanger: false } : false} dataSource={log} locale={{ emptyText: '本单据类型的流程尚未调整过' }}
            columns={[{ title: '时间', dataIndex: 'time', width: 150 }, { title: '操作人', dataIndex: 'user', width: 240 }, { title: '变更内容', dataIndex: 'text' }]} />
        </Card>
      </div>

      <Modal title={edit && draft[edit.index] ? '编辑环节' : '新增环节'} open={!!edit} okText="确定" cancelText="取消" onCancel={() => setEdit(null)} onOk={saveNode} destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="环节名称" rules={[{ required: true, whitespace: true, message: '请填写环节名称' }]}><Input maxLength={20} placeholder="如：风险合规审核" /></Form.Item>
          <Form.Item name="kind" label="环节类型" extra="审批：须办理通过后流转；报备：提交时送达并留痕，不阻断审批。"><Radio.Group options={[{ value: 'approve', label: '审批' }, { value: 'file', label: '报备' }]} /></Form.Item>
          <Flex gap={12}>
            <Form.Item name="scope" label="办理层级" style={{ flex: 1 }}><Select options={(Object.keys(SCOPE_NAME) as FlowNode['scope'][]).map((k) => ({ value: k, label: SCOPE_NAME[k] }))} /></Form.Item>
            <Form.Item name="role" label="办理岗位" style={{ flex: 1 }}><Select options={FLOW_ROLES.map((r) => ({ value: r, label: ROLE_NAME[r] }))} /></Form.Item>
          </Flex>
          <Form.Item name="cond" label="触发条件"><Select options={[{ value: 'none', label: '必经' }, { value: 'amountGte', label: '金额达到' }, { value: 'fromLevel', label: '发起机构层级为' }, { value: 'crossSubject', label: '跨预算科目或跨渠道' }]} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(a, b) => a.cond !== b.cond}>{({ getFieldValue }) => (getFieldValue('cond') === 'amountGte'
            ? <Form.Item name="amount" label="金额（万元）" rules={[{ required: true, message: '请填写金额' }, { type: 'number', min: 0.01, message: '须大于 0' }]}><InputNumber min={0} style={{ width: 200 }} /></Form.Item>
            : getFieldValue('cond') === 'fromLevel' ? <Form.Item name="level" label="发起机构层级"><Select style={{ width: 200 }} options={['分公司', '中支'].map((x) => ({ value: x, label: x }))} /></Form.Item> : null)}</Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
}
