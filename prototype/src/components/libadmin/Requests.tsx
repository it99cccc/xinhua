/** 基础指标、筛选项的新增与调整申请：提交、清单、处理 */
import { useState } from 'react';
import { Button, Drawer, Form, Input, Modal, Radio, Segmented, Select, Table, Tag, Typography } from 'antd';
import { useLC, useAct } from '@/store/lifecycle';
import type { LibRequest } from '@/types/admin';
import { adminOf, canHandleRequest, handleRequest, submitRequest, userText } from '@/utils/libadmin';

export type RequestScope = '基础指标' | '筛选项';
export const requestsOf = (list: LibRequest[], scope: RequestScope) => list.filter((r) => r.kind.endsWith(scope));

const StatusTag = ({ r }: { r: LibRequest }) => (r.status === '待处理' ? <Tag color="warning" style={{ marginInlineEnd: 0 }}>待处理</Tag> : <Tag color={r.result === '采纳' ? 'success' : 'default'} style={{ marginInlineEnd: 0 }}>已处理 · {r.result}</Tag>);

/** 提交申请：target 有值时为调整申请 */
export function RequestModal({ open, scope, target, onClose }: { open: boolean; scope: RequestScope; target?: { id: string; name: string }; onClose: () => void }) {
  const act = useAct();
  const [form] = Form.useForm();
  const kind = `${target ? '调整' : '新增'}${scope}` as LibRequest['kind'];
  const submit = async () => {
    const v = await form.validateFields();
    if (act((c) => submitRequest(c, { kind, title: v.title, reason: v.reason, targetId: target?.id }), '申请已提交，处理结果将通过消息通知')) { form.resetFields(); onClose(); }
  };
  return (
    <Modal title={`申请${kind}`} open={open} okText="提交申请" cancelText="取消" onCancel={onClose} onOk={submit} destroyOnHidden>
      <Form form={form} layout="vertical" preserve={false}>
        {target && <Form.Item label={scope}><Input disabled value={`${target.name}（${target.id}）`} /></Form.Item>}
        <Form.Item name="title" label={target ? '调整内容' : `${scope}名称`} rules={[{ required: true, whitespace: true, message: '请填写' }]}><Input maxLength={40} placeholder={target ? '如：增加可选维度、修订定义表述' : '按业务常用叫法填写'} /></Form.Item>
        <Form.Item name="reason" label="业务场景与现行做法" rules={[{ required: true, whitespace: true, message: '请填写' }, { min: 10, message: '不少于 10 个字' }]} extra={`${scope}由总公司统一维护。提交后由标准库维护岗位处理：能用现有${scope}组合表达的，答复表达方式；确需${target ? '调整' : '新增'}的，纳入标准库后全辖可用。`}>
          <Input.TextArea rows={4} maxLength={300} showCount placeholder="哪类方案要用、现在如何取数或计算、现有标准库为什么不能满足" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** 申请清单；标准库维护岗位可处理 */
export function RequestTable({ list, compact }: { list: LibRequest[]; compact?: boolean }) {
  const { lc, user } = useLC();
  const act = useAct();
  const [form] = Form.useForm();
  const [cur, setCur] = useState<LibRequest | null>(null);
  const canHandle = canHandleRequest(lc, user);
  const handle = async () => {
    const v = await form.validateFields();
    if (act((c) => handleRequest(c, cur!.id, v.result, v.reply), '已处理，结果已通知申请人')) { form.resetFields(); setCur(null); }
  };
  return (
    <>
      <Table<LibRequest> size="small" rowKey="id" dataSource={list} pagination={list.length > 8 ? { pageSize: 8, showSizeChanger: false } : false} locale={{ emptyText: '暂无申请' }}
        expandable={{ expandedRowRender: (r) => <div style={{ fontSize: 13 }}>
          <div><Typography.Text type="secondary">业务场景：</Typography.Text>{r.reason}</div>
          {r.status === '已处理' && <div style={{ marginTop: 4 }}><Typography.Text type="secondary">处理意见：</Typography.Text>{r.reply}<span className="muted">　{userText(r.handledBy)}　{r.handledAt}</span></div>}
        </div>, defaultExpandedRowKeys: compact ? list.map((r) => r.id) : list.filter((r) => r.status === '待处理').map((r) => r.id) }}
        columns={[
          { title: '类型', dataIndex: 'kind', width: 104 },
          { title: '名称 / 调整内容', render: (_v: unknown, r: LibRequest) => <div><b>{r.title}</b>{!compact && <div className="muted">{r.no}{r.targetId ? `　${r.targetId}` : ''}</div>}</div> },
          { title: '申请人', width: compact ? 170 : 190, render: (_v: unknown, r: LibRequest) => <div>{userText(r.by)}<div className="muted">{r.time}</div></div> },
          { title: '状态', width: 116, render: (_v: unknown, r: LibRequest) => <StatusTag r={r} /> },
          ...(canHandle ? [{ title: '操作', width: 60, render: (_v: unknown, r: LibRequest) => r.status === '待处理' && <a onClick={() => { form.setFieldsValue({ result: '采纳', reply: '' }); setCur(r); }}>处理</a> }] : []),
        ]} />
      <Modal title="处理申请" open={!!cur} okText="确定" cancelText="取消" onCancel={() => setCur(null)} onOk={handle} destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item label="申请内容"><div><b>{cur?.kind}：{cur?.title}</b><div className="muted">{cur?.reason}</div></div></Form.Item>
          <Form.Item name="result" label="处理结果" rules={[{ required: true }]}><Radio.Group options={[{ value: '采纳', label: '采纳（纳入标准库）' }, { value: '不采纳', label: '不采纳（用现有内容表达）' }]} /></Form.Item>
          <Form.Item name="reply" label="处理意见" rules={[{ required: true, whitespace: true, message: '请填写处理意见' }]} extra="不采纳时请写明用哪些现有指标、维度或筛选项组合表达。"><Input.TextArea rows={3} maxLength={300} showCount /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

export function RequestDrawer({ open, scope, onClose, onNew }: { open: boolean; scope: RequestScope; onClose: () => void; onNew: () => void }) {
  const { lc, user } = useLC();
  const [view, setView] = useState('全部');
  const [kind, setKind] = useState<string>();
  const all = requestsOf(adminOf(lc).requests, scope);
  const list = all.filter((r) => (view === '全部' || (view === '我提交的' ? r.by === user.id : r.status === view)) && (!kind || r.kind === kind));
  return (
    <Drawer title={`${scope}申请记录`} open={open} onClose={onClose} size="large" destroyOnHidden extra={<Button type="primary" onClick={onNew}>申请新增{scope}</Button>}>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12, alignItems: 'center' }}>
        <Segmented value={view} onChange={(v) => setView(String(v))} options={[{ value: '全部', label: `全部（${all.length}）` }, { value: '待处理', label: `待处理（${all.filter((r) => r.status === '待处理').length}）` }, '已处理', '我提交的']} />
        <Select allowClear placeholder="全部类型" style={{ width: 150 }} value={kind} onChange={setKind} options={[`新增${scope}`, `调整${scope}`].map((x) => ({ value: x, label: x }))} />
      </div>
      <RequestTable list={list} />
    </Drawer>
  );
}
