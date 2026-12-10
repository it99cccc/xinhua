/** 发放批次明细：批次内单据、按工号合并后的推送金额（可展开到方案明细）、总额校验、佣金系统回执与人工处理 */
import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Descriptions, Drawer, Flex, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import type { Doc, PayBatch } from '@/types/lifecycle';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, DocTypeTag, Money } from '@/components/lc';
import { confirmReceipt } from '@/utils/engine';
import { canOperate, settlePay, yuan } from '@/utils/lc';
import { downloadCsv } from '@/utils/policyPayments';
import { batchState, markBatchFailed, mergePay, resolveBatch, type BatchState } from '@/utils/settleView';
import { orgName } from '@/mock/library';

export const BATCH_COLOR: Record<BatchState, string> = { 待回执: 'warning', 已回执: 'success', 接收失败: 'error' };

export function BatchDrawer({ batch, docs, title, onClose }: { batch?: PayBatch; /** 未推送时：待合批的单据 */ docs?: Doc[]; title?: string; onClose: () => void }) {
  const { lc, user, can } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [q, setQ] = useState('');
  const [multiOnly, setMultiOnly] = useState(false);
  const [dialog, setDialog] = useState<'fail' | 'resolve' | null>(null);
  const [text, setText] = useState('');
  const list = useMemo(() => (batch ? batch.docIds.map((id) => lc.docs.find((d) => d.id === id)).filter((d): d is Doc => !!d) : docs ?? []), [batch, docs, lc]);
  const merge = useMemo(() => mergePay(lc, schemes, list), [lc, schemes, list]);
  const open = !!batch || !!docs;
  const state = batch ? batchState(lc, batch) : undefined;
  const iface = batch ? lc.ifaces.find((f) => f.id === batch.ifaceId) : undefined;
  const mine = !!batch && can('settle.push') && canOperate(user, batch.orgId);
  const matched = Math.round(merge.total * 100) === Math.round(merge.docTotal * 100);
  const persons = merge.persons.filter((p) => (!q.trim() || p.name.includes(q.trim()) || p.agentCode.includes(q.trim().toUpperCase())) && (!multiOnly || new Set(p.lines.map((l) => l.docId)).size > 1));
  const name = batch?.no ?? '待推送';
  const done = (ok: unknown) => { if (ok) { setDialog(null); setText(''); } };
  return (
    <Drawer title={title ?? (batch ? `发放批次 ${batch.no}` : '合批预览')} open={open} onClose={onClose} size="large" destroyOnHidden
      extra={mine && state !== '已回执' && <Space>
        {state === '待回执' && <Button onClick={() => { setText(''); setDialog('fail'); }}>登记接收失败</Button>}
        {state === '待回执' && <Button type="primary" onClick={() => act((c) => { confirmReceipt(c, batch!.id); return true; }, '已同步佣金系统回执')}>同步回执</Button>}
        {state === '接收失败' && <Button type="primary" onClick={() => { setText(''); setDialog('resolve'); }}>登记处理结果</Button>}
      </Space>}>
      {state === '接收失败' && <Alert style={{ marginBottom: 12 }} type="error" showIcon title="佣金系统接收失败，待人工处理" description={<>{iface?.receipt}<div className="muted" style={{ marginTop: 4 }}>由财务审核岗与佣金系统核实后，在本页登记处理结果。接口自动重试与冲正不在本期范围。</div></>} />}
      {batch && <Descriptions size="small" column={2} style={{ marginBottom: 12 }} items={[
        { key: 'm', label: '发放月份', children: batch.month }, { key: 'o', label: '机构｜渠道', children: `${orgName(batch.orgId)}｜${batch.channel}` },
        { key: 'b', label: '推送', children: `${batch.by}　${batch.time}` }, { key: 's', label: '回执状态', children: <Tag color={BATCH_COLOR[state!]} style={{ marginInlineEnd: 0 }}>{state}</Tag> },
        { key: 'i', label: '接口业务', children: iface ? `${iface.system}｜${iface.biz}` : '—' }, { key: 'r', label: '回执信息', children: iface?.receipt ?? '佣金系统尚未回写接收状态' },
      ]} />}
      <Alert style={{ marginBottom: 12 }} type={matched ? 'success' : 'error'} showIcon
        title={`总额校验${matched ? '一致' : '不一致'}：各单实发净额合计 ${yuan(merge.docTotal)} 元，按工号合并后合计 ${yuan(merge.total)} 元`}
        description={`${list.length} 张单据合并为 ${merge.persons.length.toLocaleString()} 人${batch && batch.people !== merge.persons.length ? `（批次登记 ${batch.people.toLocaleString()} 人）` : ''}，其中 ${merge.multi} 人在多张单据中有金额、已合并为一笔。向佣金系统只推送按人合计金额，方案与保单明细留存本系统。${merge.residual ? `另有 ${yuan(merge.residual)} 元为只登记清单合计的单据金额，未逐人列示。` : ''}`} />
      <Typography.Text strong>批次内单据</Typography.Text>
      <Table style={{ margin: '6px 0 16px' }} size="small" rowKey="id" dataSource={list} pagination={false}
        columns={[
          { title: '类型', width: 100, render: (_v, d) => <DocTypeTag type={d.type} /> },
          { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
          { title: '方案', render: (_v, d) => schemes.find((s) => s.id === d.schemeIds[0])?.basic.name ?? d.title },
          { title: '期次 / 方式', width: 110, render: (_v, d) => (d.type === 'settle' ? d.payload.period : d.payload.method) },
          { title: '实发净额（元）', width: 140, align: 'right', render: (_v, d) => <Money v={d.type === 'settle' ? settlePay(d) : -d.amount} strong /> },
        ]} />
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Typography.Text strong>按工号合并明细</Typography.Text>
        <Space wrap>
          <Checkbox checked={multiOnly} onChange={(e) => setMultiOnly(e.target.checked)}>只看多单据合并</Checkbox>
          <Input.Search aria-label="查找人员" allowClear placeholder="姓名或工号" style={{ width: 180 }} onSearch={setQ} onChange={(e) => !e.target.value && setQ('')} />
          <Button size="small" onClick={() => downloadCsv(`${name}-推送佣金系统清单.csv`, [['工号', '姓名', '合计金额'], ...merge.persons.map((p) => [p.agentCode, p.name, p.amount])])}>导出推送清单</Button>
          <Button size="small" onClick={() => downloadCsv(`${name}-方案明细.csv`, [['工号', '姓名', '机构', '单据编号', '方案', '期次或保单', '类别', '金额'], ...merge.persons.flatMap((p) => p.lines.map((l) => [p.agentCode, p.name, p.org, l.no, l.scheme, l.period, l.kind, l.amount]))])}>导出方案明细</Button>
        </Space>
      </Flex>
      <Table style={{ marginTop: 6 }} size="small" rowKey="agentCode" dataSource={persons} pagination={{ pageSize: 10, size: 'small', hideOnSinglePage: true, showSizeChanger: false, showTotal: (n) => `共 ${n.toLocaleString()} 人` }}
        expandable={{ expandedRowRender: (p) => <Table size="small" rowKey={(l) => `${l.docId}-${l.kind}-${l.period}`} dataSource={p.lines} pagination={false}
          columns={[{ title: '单据编号', width: 140, render: (_v, l) => <DocLink doc={lc.docs.find((d) => d.id === l.docId)} /> }, { title: '方案', dataIndex: 'scheme' }, { title: '期次 / 保单', dataIndex: 'period', width: 200 }, { title: '类别', dataIndex: 'kind', width: 90 }, { title: '金额（元）', align: 'right', width: 120, render: (_v, l) => <Money v={l.amount} /> }]} /> }}
        columns={[
          { title: '工号', dataIndex: 'agentCode', width: 110 }, { title: '姓名', dataIndex: 'name', width: 90 }, { title: '机构', dataIndex: 'org' },
          { title: '涉及单据', width: 90, align: 'right', render: (_v, p) => { const n = new Set(p.lines.map((l) => l.docId)).size; return n > 1 ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>{n} 张</Tag> : n; } },
          { title: '推送金额（元）', width: 140, align: 'right', render: (_v, p) => <Money v={p.amount} strong color={p.amount < 0 ? '#dc2626' : undefined} /> },
        ]} />
      <Modal title={dialog === 'fail' ? `登记接收失败：${name}` : `登记处理结果：${name}`} open={!!dialog} okText="确定" cancelText="取消" onCancel={() => setDialog(null)}
        onOk={() => (dialog === 'fail' ? done(act((c) => { markBatchFailed(c, batch!.id, text); return true; }, '已登记接收失败，转人工处理')) : done(act((c) => { resolveBatch(c, batch!.id, text); return true; }, '处理结果已登记，批次已回执')))}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>{dialog === 'fail' ? '佣金系统反馈未接收或总额校验不一致时登记。登记后批次标记为“接收失败”，预算核销不变，待人工核实处理。' : '与佣金系统核实并完成处理（如补传、线下加款）后登记，登记后批次视为已回执。'}</Typography.Paragraph>
        <Input.TextArea aria-label={dialog === 'fail' ? '失败原因' : '处理结果'} rows={3} maxLength={200} showCount value={text} onChange={(e) => setText(e.target.value)} placeholder={dialog === 'fail' ? '佣金系统反馈的失败原因' : '处理经过与结果'} />
      </Modal>
    </Drawer>
  );
}
