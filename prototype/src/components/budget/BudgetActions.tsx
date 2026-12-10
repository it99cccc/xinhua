/** 预算调整单（追加、调减、调剂）与额度下拨单的发起弹窗：预算池总览、预算池明细共用 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Descriptions, Form, Input, InputNumber, Modal, Radio, Select, Table, Typography } from 'antd';
import { useLC, useAct } from '@/store/lifecycle';
import { adjustDownRoom, createAdjust, createAllocate, holdSettle, isBusy } from '@/utils/engine';
import { balanceOf, canOperate, childOrgs, poolName, yuan } from '@/utils/lc';
import { validate } from '@/utils/form';

export type AdjustKind = '追加' | '调减' | '调剂';

/** 当前用户可发起的预算调整类型：追加、调减由渠道方案管理岗按子方案发起；调剂由本机构预算管理岗发起 */
export function useAdjustKinds(): AdjustKind[] {
  const { can } = useLC();
  return [...(can('budget.adjust') ? (['追加', '调减'] as AdjustKind[]) : []), ...(can('budget.manage') ? (['调剂'] as AdjustKind[]) : [])];
}

export function AdjustModal({ open, onClose, kind: kind0, poolId, schemeId }: { open: boolean; onClose: () => void; kind?: AdjustKind; poolId?: string; schemeId?: string }) {
  const nav = useNavigate();
  const { lc, user, visible } = useLC();
  const act = useAct();
  const kinds = useAdjustKinds();
  const [form] = Form.useForm();
  const kind: AdjustKind | undefined = Form.useWatch('kind', form);
  const sid: string | undefined = Form.useWatch('schemeId', form);
  const from: string | undefined = Form.useWatch('from', form);
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ kind: kind0 && kinds.includes(kind0) ? kind0 : kinds[0], schemeId, from: poolId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 追加、调减：本人办理范围内已立项、执行中、兑现中的子方案
  const schemes = useMemo(() => visible.filter((s) => ['approved', 'running', 'settling'].includes(s.status) && canOperate(user, s.basic.orgId, s.basic.channel))
    .map((s) => ({ s, rt: lc.runtimes.find((r) => r.schemeId === s.id)! })).filter((x) => x.rt?.poolId && x.rt.terminate?.kind !== '全部终止' && (!poolId || kind === '调剂' || x.rt.poolId === poolId)), [visible, lc.runtimes, user, poolId, kind]);
  const cur = schemes.find((x) => x.s.id === sid);
  const curPool = lc.pools.find((p) => p.id === cur?.rt.poolId);
  const busy = cur && lc.docs.find((d) => d.type === 'adjust' && d.schemeIds[0] === cur.s.id && isBusy(d));
  // 调剂：本机构的预算池之间
  const own = lc.pools.filter((p) => p.orgId === user.orgId);
  const fromPool = own.find((p) => p.id === from);
  const targets = fromPool ? lc.pools.filter((p) => p.id !== fromPool.id && p.orgId === fromPool.orgId && p.year === fromPool.year && (lc.settings.budget.allowCrossChannel || p.channel === fromPool.channel) && (lc.settings.budget.allowCrossSubject || p.subject === fromPool.subject)) : [];
  const short = (p: typeof own[number]) => `${p.year}年度｜${p.channel}｜${p.subject}（可用 ${yuan(balanceOf(lc, p.id).available)} 元）`;

  const submit = async () => {
    const v = await validate<{ kind: AdjustKind; schemeId?: string; from?: string; to?: string; amount: number; reason: string }>(form);
    if (!v) return;
    const d = act((c) => (v.kind === '调剂'
      ? createAdjust(c, { adjustKind: '调剂', poolId: v.from!, toPoolId: v.to, amount: v.amount, reason: v.reason })
      : createAdjust(c, { adjustKind: v.kind, schemeId: v.schemeId, poolId: schemes.find((x) => x.s.id === v.schemeId)!.rt.poolId!, amount: v.amount, reason: v.reason })), '预算调整单已提交');
    if (d) { onClose(); nav(`/docs/${d}`); }
  };

  return (
    <Modal title="发起预算调整单" open={open} width={620} okText="提交审批" cancelText="取消" onCancel={onClose} onOk={submit} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="kind" label="调整类型" rules={[{ required: true, message: '请选择调整类型' }]}>
          <Radio.Group options={[
            { value: '追加', label: '追加（增加方案预算占用）', disabled: !kinds.includes('追加') },
            { value: '调减', label: '调减（核减未兑现占用）', disabled: !kinds.includes('调减') },
            { value: '调剂', label: '调剂（预算池之间转移额度）', disabled: !kinds.includes('调剂') },
          ]} />
        </Form.Item>
        {kind && kind !== '调剂' && <>
          <Form.Item name="schemeId" label="子方案" rules={[{ required: true, message: '请选择子方案' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择已立项、执行中或兑现中的子方案" options={schemes.map((x) => ({ value: x.s.id, label: x.s.basic.name }))} />
          </Form.Item>
          {cur && <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
            { key: 'p', label: '预算池', children: poolName(curPool) },
            { key: 'a', label: '预算池可用余额', children: `${yuan(curPool ? balanceOf(lc, curPool.id).available : null)} 元` },
            { key: 'e', label: '现行预算', children: `${yuan(cur.rt.estimate)} 元${cur.rt.targetBudget != null && cur.rt.targetBudget !== cur.rt.estimate ? `（方案变更批准的变更后预算 ${yuan(cur.rt.targetBudget)} 元）` : ''}` },
            { key: 'o', label: '当前占用 / 已兑现', children: `${yuan(cur.rt.occupied)} 元 / ${yuan(cur.rt.settled)} 元` },
            { key: 'd', label: '可调减上限', children: `${yuan(adjustDownRoom(lc, cur.rt))} 元（未兑现占用${holdSettle(lc, cur.s.id) ? ` − 在办兑现 ${yuan(holdSettle(lc, cur.s.id))} 元` : ''}）` },
          ]} />}
          {busy && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`该方案已有在办预算调整单 ${busy.no}，同一方案只允许一张在办预算调整单，请先办结或作废。`} />}
        </>}
        {kind === '调剂' && <>
          <Form.Item name="from" label="转出预算池" rules={[{ required: true, message: '请选择转出预算池' }]}>
            <Select placeholder="选择本机构预算池" options={own.map((p) => ({ value: p.id, label: short(p) }))} onChange={() => form.setFieldValue('to', undefined)} />
          </Form.Item>
          <Form.Item name="to" label="转入预算池" rules={[{ required: true, message: '请选择转入预算池' }]} extra={`同机构、同年度内调剂；${lc.settings.budget.allowCrossSubject ? '允许跨预算科目（须上级预算管理岗复核）' : '不允许跨预算科目'}，${lc.settings.budget.allowCrossChannel ? '允许跨渠道' : '不允许跨渠道'}。`}>
            <Select placeholder={fromPool ? '选择' : '请先选择转出预算池'} options={targets.map((p) => ({ value: p.id, label: short(p) }))} />
          </Form.Item>
        </>}
        <Form.Item name="amount" label={`${kind ?? '调整'}金额（元）`} rules={[{ required: true, message: '请填写金额' }]}><InputNumber style={{ width: '100%' }} min={0.01} precision={2} /></Form.Item>
        <Form.Item name="reason" label={`${kind ?? '调整'}原因`} rules={[{ required: true, whitespace: true, message: '请填写原因' }]}><Input.TextArea rows={3} maxLength={300} showCount /></Form.Item>
      </Form>
    </Modal>
  );
}

export function AllocateModal({ open, onClose, poolId }: { open: boolean; onClose: () => void; poolId?: string }) {
  const nav = useNavigate();
  const { lc, user } = useLC();
  const act = useAct();
  const [pid, setPid] = useState<string | undefined>(poolId);
  const [lines, setLines] = useState<Record<string, number | null>>({});
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) { setPid(poolId); setLines({}); setReason(''); } }, [open, poolId]);
  const own = lc.pools.filter((p) => p.orgId === user.orgId);
  const pool = own.find((p) => p.id === pid);
  const kids = pool ? childOrgs(pool.orgId) : [];
  const b = pool ? balanceOf(lc, pool.id) : undefined;
  const total = Object.values(lines).reduce((a: number, v) => a + (v ?? 0), 0);
  const submit = () => {
    if (!pool) return;
    const d = act((c) => createAllocate(c, pool.id, Object.entries(lines).map(([orgId, amount]) => ({ orgId, amount: amount ?? 0 })), reason), '额度下拨单已提交');
    if (d) { onClose(); nav(`/docs/${d}`); }
  };
  return (
    <Modal title="发起额度下拨单" open={open} width={620} okText="提交审批" cancelText="取消" onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !pool || !total || total > (b?.available ?? 0) || !reason.trim() }} destroyOnHidden>
      {!poolId && <Select aria-label="下拨预算池" style={{ width: '100%', marginBottom: 12 }} placeholder="选择下拨预算池" value={pid} onChange={(v) => { setPid(v); setLines({}); }}
        options={own.map((p) => ({ value: p.id, label: `${p.year}年度｜${p.channel}｜${p.subject}（可用 ${yuan(balanceOf(lc, p.id).available)} 元）` }))} />}
      {pool && b && <>
        <Descriptions size="small" column={1} style={{ marginBottom: 8 }} items={[{ key: 'p', label: '下拨预算池', children: poolName(pool) }, { key: 'a', label: '可用余额', children: `${yuan(b.available)} 元` }]} />
        <Table size="small" rowKey="id" dataSource={kids} pagination={kids.length > 8 ? { pageSize: 8, size: 'small' } : false} locale={{ emptyText: '本机构没有下级机构' }}
          columns={[{ title: '接收机构', dataIndex: 'name' }, { title: '下拨金额（元）', width: 220, render: (_v, o) => <InputNumber aria-label={`${o.name}下拨金额`} style={{ width: '100%' }} min={0} precision={2} value={lines[o.id]} onChange={(v) => setLines((x) => ({ ...x, [o.id]: v }))} /> }]} />
        <Typography.Paragraph style={{ margin: '8px 0' }}>合计下拨 <b>{yuan(total)}</b> 元，下拨后余额 <b style={{ color: total > b.available ? '#dc2626' : undefined }}>{yuan(b.available - total)}</b> 元。审批通过后额度转入接收机构同渠道、同科目、同年度的预算池，并回写预算管理系统。</Typography.Paragraph>
        <Input.TextArea aria-label="下拨说明" rows={2} placeholder="下拨说明（必填）" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} showCount style={{ marginBottom: 20 }} />
      </>}
    </Modal>
  );
}
