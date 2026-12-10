/** 发起追回冲销：选择原方案、原兑现单，从可追回范围内按人员、保单选择，登记追回原因分类与追回方式 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Flex, Form, Input, InputNumber, Modal, Radio, Select, Table, Typography } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { Money } from '@/components/lc';
import { clawRoom, clawableOf } from '@/utils/engine';
import { canOperate, periodsOf, settleNet, yuan } from '@/utils/lc';
import { policyBreakdown, sumMoney } from '@/utils/policyPayments';
import { CLAW_METHOD_TEXT, CLAW_REASONS, clawFromDoc, rosterOf, withPolicies, type ViewRow } from '@/utils/settleView';

interface ClawItem { key: string; row: ViewRow; policyNo: string; cap: number; amount: number }

export function ClawbackModal({ open, onClose, settleDocId }: { open: boolean; onClose: () => void; settleDocId?: string }) {
  const nav = useNavigate();
  const { lc, user, visible } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [form] = Form.useForm();
  const [picks, setPicks] = useState<ClawItem[]>([]);
  const [person, setPerson] = useState<string>();
  const [policy, setPolicy] = useState<string>();
  const preset = lc.docs.find((d) => d.id === settleDocId);
  useEffect(() => {
    if (!open) return;
    form.resetFields(); setPicks([]); setPerson(undefined); setPolicy(undefined);
    form.setFieldsValue({ method: '扣佣', kind: '退保', schemeId: preset?.schemeIds[0], settleDocId: preset?.id });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const schemeId: string | undefined = Form.useWatch('schemeId', form);
  const docId: string | undefined = Form.useWatch('settleDocId', form);
  const kind: string | undefined = Form.useWatch('kind', form);
  const rt = lc.runtimes.find((r) => r.schemeId === schemeId);
  const s = schemes.find((x) => x.id === schemeId);
  const clawable = visible.filter((x) => canOperate(user, x.basic.orgId, x.basic.channel) && (lc.runtimes.find((r) => r.schemeId === x.id)?.settled ?? 0) > 0);
  const srcDocs = lc.docs.filter((d) => d.type === 'settle' && d.schemeIds[0] === schemeId && d.status === 'approved' && d.payload.pay !== 'pending' && settleNet(d) > 0);
  const src = srcDocs.find((d) => d.id === docId);
  const rows = useMemo(() => (src ? withPolicies(rosterOf(lc, src, s).rows, src, s) : []), [lc, src, s]);
  /** 原兑现单上各保单已被追回（含在办）的金额 */
  const usedByPolicy = useMemo(() => {
    const m = new Map<string, number>();
    if (src) lc.docs.filter((d) => d.type === 'clawback' && d.payload.settleDocId === src.id && (d.status === 'approving' || d.status === 'approved'))
      .forEach((d) => (d.payload.clawRows ?? []).forEach((r) => { if (r.policyNo) m.set(`${r.rowId}|${r.policyNo}`, sumMoney([m.get(`${r.rowId}|${r.policyNo}`) ?? 0, r.amount])); }));
    return m;
  }, [lc, src]);
  const capOf = (row: ViewRow) => (src ? (row.derived ? sumMoney([row.amount, row.adjust]) : clawableOf(lc, src, row.id)) : 0);
  const cur = rows.find((r) => r.id === person);
  const curLines = useMemo(() => (cur ? policyBreakdown([cur]) : []), [cur]);
  const pickedOf = (rowId: string) => sumMoney(picks.filter((k) => k.row.id === rowId).map((k) => k.amount));
  const add = () => {
    if (!cur) return;
    const line = curLines.find((l) => l.policyNo === policy);
    const left = sumMoney([capOf(cur), -pickedOf(cur.id)]);
    const cap = Math.max(0, Math.min(left, line ? sumMoney([line.net, -(usedByPolicy.get(`${cur.id}|${line.policyNo}`) ?? 0)]) : left));
    const key = `${cur.id}|${policy ?? ''}`;
    if (cap <= 0 || picks.some((k) => k.key === key)) return;
    setPicks((list) => [...list, { key, row: cur, policyNo: policy ?? '', cap, amount: cap }]);
    setPerson(undefined); setPolicy(undefined);
  };
  const total = sumMoney(picks.map((k) => k.amount));
  const room = rt ? clawRoom(lc, rt) : 0;
  const later = !!s && !!rt && ['running', 'settling'].includes(s.status) && periodsOf(s, rt).some((p) => !rt.settledPeriods.includes(p.label));
  const submit = async () => {
    const v = await form.validateFields();
    if (!src) return;
    const id = act((c) => clawFromDoc(c, { settleDocId: src.id, method: v.method, note: v.reason, picks: picks.map((k) => ({ row: k.row, policyNo: k.policyNo, amount: k.amount, reason: v.kind })) }), '追回冲销单已提交审批');
    if (id) { onClose(); nav(`/docs/${id}`); }
  };
  const options = useMemo(() => rows.filter((r) => capOf(r) > 0).map((r) => ({ value: r.id, label: `${r.name}（${r.agentCode}）${r.org}｜可追回 ${yuan(capOf(r))}` })), [rows, lc]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title="发起追回冲销" open={open} width={860} okText="提交审批" cancelText="取消" onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !picks.length }} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Flex gap={16}>
          <Form.Item name="schemeId" label="原方案" style={{ flex: 3 }} rules={[{ required: true, message: '请选择方案' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择已兑现的子方案" disabled={!!preset} onChange={() => { form.setFieldsValue({ settleDocId: undefined }); setPicks([]); setPerson(undefined); }}
              options={clawable.map((x) => ({ value: x.id, label: `${x.basic.name}（已兑现净额 ${yuan(lc.runtimes.find((r) => r.schemeId === x.id)?.settled)} 元）` }))} />
          </Form.Item>
          <Form.Item name="settleDocId" label="原兑现单" style={{ flex: 2 }} rules={[{ required: true, message: '请选择原兑现单' }]}>
            <Select placeholder={schemeId ? '选择已完成发放的兑现单' : '请先选择方案'} disabled={!schemeId || !!preset} onChange={() => { setPicks([]); setPerson(undefined); }}
              options={srcDocs.map((d) => ({ value: d.id, label: `${d.no}｜${d.payload.period}｜应兑 ${yuan(settleNet(d))} 元` }))} />
          </Form.Item>
        </Flex>
        {rt && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`可追回范围：原兑现单内的人员及其保单。该方案可追回上限 ${yuan(room)} 元（已兑现净额 ${yuan(rt.settled)} 元${rt.settled - room > 0 ? ` − 在办追回 ${yuan(rt.settled - room)} 元` : ''}）；个人追回不超过其在原单的应兑金额，单张保单不超过该保单的应兑金额。`} />}
        <Flex gap={16}>
          <Form.Item name="kind" label="追回原因分类" style={{ width: 200 }} rules={[{ required: true }]}><Select options={CLAW_REASONS.map((x) => ({ value: x, label: x }))} /></Form.Item>
          <Form.Item name="method" label="追回方式" style={{ flex: 1 }} rules={[{ required: true }]} extra={later ? undefined : '该方案已无后续兑现期次，不能选择下期抵扣'}>
            <Radio.Group options={(['扣佣', '追款', '下期抵扣'] as const).map((m) => ({ value: m, label: `${m}（${CLAW_METHOD_TEXT[m]}）`, disabled: m === '下期抵扣' && !later }))} />
          </Form.Item>
        </Flex>
        <Typography.Text strong>追回明细</Typography.Text>
        <Flex gap={8} style={{ margin: '6px 0 8px' }} wrap>
          <Select aria-label="选择人员" showSearch optionFilterProp="label" style={{ flex: 2, minWidth: 320 }} placeholder={src ? '按姓名或工号查找原兑现单内的人员' : '请先选择原兑现单'} disabled={!src} value={person} onChange={(v) => { setPerson(v); setPolicy(undefined); }} options={options} />
          <Select aria-label="选择保单" style={{ flex: 2, minWidth: 280 }} allowClear disabled={!cur || !curLines.length} value={policy} onChange={setPolicy} placeholder={cur && !curLines.length ? '该奖励无保单依据，按人员追回' : kind === '退保' || kind === '保单失效' ? '选择退保或失效的保单' : '选择保单（不选则按人员追回）'}
            options={curLines.map((l) => ({ value: l.policyNo, label: `${l.policyNo}｜计入业绩 ${yuan(l.measure)}｜应兑 ${yuan(l.net)}` }))} />
          <Button onClick={add} disabled={!cur}>添加</Button>
        </Flex>
        <Table size="small" rowKey="key" dataSource={picks} pagination={false} locale={{ emptyText: '尚未添加追回明细' }}
          columns={[
            { title: '工号', width: 110, render: (_v, k) => k.row.agentCode }, { title: '姓名', width: 90, render: (_v, k) => k.row.name }, { title: '机构', width: 100, render: (_v, k) => k.row.org },
            { title: '原保单', render: (_v, k) => k.policyNo || <span className="muted">按人员</span> },
            { title: '可追回（元）', align: 'right', width: 120, render: (_v, k) => <Money v={k.cap} /> },
            { title: '本次追回（元）', width: 160, render: (_v, k) => <InputNumber aria-label={`${k.row.name}追回金额`} size="small" style={{ width: '100%' }} min={0.01} max={k.cap} precision={2} value={k.amount} onChange={(x) => setPicks((list) => list.map((q) => (q.key === k.key ? { ...q, amount: x ?? 0 } : q)))} /> },
            { title: '', width: 40, render: (_v, k) => <DeleteOutlined aria-label="移除" onClick={() => setPicks((list) => list.filter((q) => q.key !== k.key))} /> },
          ]}
          summary={() => (picks.length ? <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={5}>本次追回合计</Table.Summary.Cell><Table.Summary.Cell index={1} colSpan={2}><b>{yuan(total)}</b> 元{total > room && <Typography.Text type="danger">　超过可追回上限</Typography.Text>}</Table.Summary.Cell></Table.Summary.Row> : null)} />
        <Form.Item name="reason" label="情况说明" style={{ marginTop: 12 }} rules={[{ required: true, whitespace: true, message: '请填写情况说明' }]}><Input.TextArea rows={2} maxLength={300} showCount placeholder="说明触发追回的人员状态或保单状态变化及依据" /></Form.Item>
      </Form>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0 }}>追回冲销单独立审批，挂原方案、原兑现单与原保单。审批通过后冲减方案已兑现金额与预算占用，对应额度释放回预算池。</Typography.Paragraph>
    </Modal>
  );
}
