/** 系统管理 · 接口监控：按对接系统分组的接口清单、接口日志筛选、失败记录的人工处理登记 */
import { useMemo, useState } from 'react';
import { Alert, Card, Flex, Form, Input, Modal, Segmented, Select, Table, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { DocLink, Money } from '@/components/lc';
import { adminOf } from '@/utils/libadmin';
import { HANDLE_ACTIONS, IFACE_CATALOG, IFACE_SYSTEMS, allIfaces, handleIface, type IfaceRow } from '@/utils/sysadmin';

const STATUS_COLOR: Record<string, string> = { 成功: 'success', 待回执: 'warning', 失败: 'error' };

export default function IfaceTab() {
  const { lc, today } = useLC();
  const act = useAct();
  const [view, setView] = useState('日志');
  const [system, setSystem] = useState<string>();
  const [biz, setBiz] = useState<string>();
  const [dir, setDir] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [kw, setKw] = useState('');
  const [cur, setCur] = useState<IfaceRow | null>(null);
  const [form] = Form.useForm();
  const all = useMemo(() => allIfaces(lc, today), [lc, today]);
  const handled = adminOf(lc).ifaceHandled;
  const open = all.filter((x) => x.status === '失败' && !handled[x.id]);
  const list = all.filter((x) => (!system || x.system === system) && (!biz || x.biz === biz) && (!dir || x.direction === dir) && (!status || (status === '失败待处理' ? x.status === '失败' && !handled[x.id] : x.status === status)) && (!kw || `${x.summary}${x.ref ?? ''}${x.receipt ?? ''}`.includes(kw.trim())));
  const last = (s: string, b?: string) => all.find((x) => x.system === s && (!b || x.biz === b));
  const filter = (s?: string, b?: string, st?: string) => { setSystem(s); setBiz(b); setStatus(st); setDir(undefined); setView('日志'); };
  const submit = async () => {
    const v = await form.validateFields();
    if (act((c) => { handleIface(c, cur!.id, v.action, v.note); return true; }, '处理结果已登记')) setCur(null);
  };

  return (
    <>
      {open.length > 0 && <Alert type="error" showIcon style={{ marginBottom: 12 }} title={`${open.length} 条失败记录待处理`} description={<span>{open.slice(0, 2).map((x) => `${x.system} ${x.biz}（${x.time}）`).join('；')}　<a onClick={() => filter(undefined, undefined, '失败待处理')}>查看</a></span>} />}
      <Flex gap={12} wrap style={{ marginBottom: 12 }}>
        {IFACE_SYSTEMS.map((s) => { const l = all.filter((x) => x.system === s); const defs = IFACE_CATALOG.filter((d) => d.system === s); const planned = defs.every((d) => d.planned); const bad = l.filter((x) => x.status === '失败' && !handled[x.id]).length; return (
          <Card key={s} size="small" hoverable={!planned} onClick={() => !planned && filter(s)} style={{ flex: 1, minWidth: 190 }}>
            <Flex justify="space-between" align="center"><b>{s}</b><Tag color={planned ? 'default' : bad ? 'error' : 'success'} style={{ marginInlineEnd: 0 }}>{planned ? '未启用' : bad ? '有失败' : '正常'}</Tag></Flex>
            <div className="muted" style={{ marginTop: 4 }}>{defs.length} 个接口{planned ? '' : `　调用 ${l.length} 次`}</div>
            <div className="muted">{planned ? '签报系统开通接口后启用' : `待回执 ${l.filter((x) => x.status === '待回执').length}　失败 ${l.filter((x) => x.status === '失败').length}`}</div>
            <div className="muted">最近：{last(s)?.time ?? '—'}</div>
          </Card>); })}
      </Flex>
      <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
        <Segmented value={view} onChange={(v) => setView(String(v))} options={[{ value: '日志', label: `接口日志（${all.length}）` }, { value: '清单', label: `接口清单（${IFACE_CATALOG.length}）` }]} />
        {view === '日志' && <>
          <Select allowClear placeholder="全部对接系统" style={{ width: 170 }} value={system} onChange={(v) => { setSystem(v); setBiz(undefined); }} options={IFACE_SYSTEMS.map((s) => ({ value: s, label: s }))} />
          <Select allowClear placeholder="全部业务" style={{ width: 180 }} value={biz} onChange={setBiz} options={IFACE_CATALOG.filter((d) => !d.planned && (!system || d.system === system)).map((d) => ({ value: d.biz, label: d.biz }))} />
          <Select allowClear placeholder="方向" style={{ width: 90 }} value={dir} onChange={setDir} options={['推送', '接收'].map((s) => ({ value: s, label: s }))} />
          <Select allowClear placeholder="全部状态" style={{ width: 130 }} value={status} onChange={setStatus} options={['成功', '待回执', '失败', '失败待处理'].map((s) => ({ value: s, label: s }))} />
          <Input prefix={<SearchOutlined />} allowClear placeholder="摘要、单据或批次号" style={{ width: 210 }} value={kw} onChange={(e) => setKw(e.target.value)} />
          <span className="muted">共 {list.length} 条</span>
        </>}
      </Flex>
      {view === '清单' ? <>
        <Table size="middle" rowKey={(d) => d.system + d.biz} pagination={false} dataSource={IFACE_CATALOG}
          columns={[
            { title: '对接系统', dataIndex: 'system', width: 160, onCell: (d) => { const first = IFACE_CATALOG.findIndex((x) => x.system === d.system) === IFACE_CATALOG.indexOf(d); return { rowSpan: first ? IFACE_CATALOG.filter((x) => x.system === d.system).length : 0 }; }, render: (v) => <b>{v}</b> },
            { title: '业务', dataIndex: 'biz', width: 170 },
            { title: '方向', width: 70, render: (_v, d) => <Tag color={d.direction === '推送' ? 'blue' : 'cyan'} style={{ marginInlineEnd: 0 }}>{d.direction}</Tag> },
            { title: '内容与粒度', dataIndex: 'content' },
            { title: '频率', dataIndex: 'freq', width: 210 },
            { title: '最近一次', width: 150, render: (_v, d) => last(d.system, d.biz)?.time ?? '—' },
            { title: '结果', width: 80, render: (_v, d) => { const l = last(d.system, d.biz); return d.planned ? <Tag style={{ marginInlineEnd: 0 }}>未启用</Tag> : l ? <Tag color={STATUS_COLOR[l.status]} style={{ marginInlineEnd: 0 }}>{l.status}</Tag> : '—'; } },
            { title: '日志', width: 60, render: (_v, d) => !d.planned && <a onClick={() => filter(d.system, d.biz)}>查看</a> },
          ]} />
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>推送财务系统与佣金系统的数据为汇总级（机构、渠道、预算科目、成本中心；按人合计），方案到人、到单的明细保留在本系统并推送智慧投产分析平台。</Typography.Paragraph>
      </> : <Table<IfaceRow> size="middle" rowKey="id" dataSource={list} pagination={{ pageSize: 12, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的接口记录' }}
        columns={[
          { title: '时间', width: 150, dataIndex: 'time' },
          { title: '对接系统', width: 150, dataIndex: 'system' },
          { title: '方向', width: 70, render: (_v, f) => <Tag color={f.direction === '推送' ? 'blue' : 'cyan'} style={{ marginInlineEnd: 0 }}>{f.direction}</Tag> },
          { title: '业务', width: 160, dataIndex: 'biz' },
          { title: '摘要', render: (_v, f) => <div>{f.summary}{f.receipt && <div className="muted">{f.status === '失败' ? `失败原因：${f.receipt}` : f.receipt}</div>}{handled[f.id] && <div className="muted">处理：{handled[f.id].action}，{handled[f.id].note}（{handled[f.id].user}　{handled[f.id].time}）</div>}</div> },
          { title: '金额（元）', width: 130, align: 'right', render: (_v, f) => (f.amount == null ? <span className="muted">—</span> : <Money v={f.amount} />) },
          { title: '关联单据', width: 130, render: (_v, f) => (f.docId ? <DocLink doc={lc.docs.find((d) => d.id === f.docId)} /> : f.ref ?? '—') },
          { title: '状态', width: 110, render: (_v, f) => <span><Tag color={STATUS_COLOR[f.status]} style={{ marginInlineEnd: 0 }}>{f.status}</Tag>{f.status === '失败' && handled[f.id] && <Tag style={{ marginInlineStart: 4, marginInlineEnd: 0 }}>已处理</Tag>}</span> },
          { title: '操作', width: 90, render: (_v, f) => f.status === '失败' && !handled[f.id] && <a onClick={() => { form.setFieldsValue({ action: undefined, note: '' }); setCur(f); }}>登记处理</a> },
        ]} />}
      <Modal title="登记失败处理" open={!!cur} okText="登记" cancelText="取消" onCancel={() => setCur(null)} onOk={submit} destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item label="接口记录"><div><b>{cur?.system}　{cur?.biz}</b><div className="muted">{cur?.time}　{cur?.receipt}</div></div></Form.Item>
          <Form.Item name="action" label="处理方式" rules={[{ required: true, message: '请选择处理方式' }]}><Select options={HANDLE_ACTIONS.map((x) => ({ value: x, label: x }))} /></Form.Item>
          <Form.Item name="note" label="处理说明" rules={[{ required: true, whitespace: true, message: '请填写处理说明' }]}><Input.TextArea rows={3} maxLength={200} showCount placeholder="联系人、处理经过与结果" /></Form.Item>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>接口失败由管理员联系对方系统或线下处理后在此登记结果，登记记入操作日志。</Typography.Text>
        </Form>
      </Modal>
    </>
  );
}
