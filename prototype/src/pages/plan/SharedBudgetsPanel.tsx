import { useState, type ReactNode } from 'react';
import { Alert, Button, Flex, Form, Input, InputNumber, Modal, Select, Typography } from 'antd';
import { newId } from '@/components/ConditionBuilder';
import { useAct, useLC } from '@/store/lifecycle';
import type { Master, Runtime, SharedBudget } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { saveSharedBudgets } from '@/utils/engine';
import { sharedBudgetProblem, sharedBudgetUsage } from '@/utils/sharedBudgets';
import { yuan } from '@/utils/lc';

const newGroup = (): SharedBudget => ({ id: newId('budget'), name: '', amount: 0, schemeIds: [] });

export default function SharedBudgetsPanel({ master, kids, mine, addChildMenu }: {
  master: Master; kids: { s: Scheme; rt: Runtime }[]; mine: boolean; addChildMenu: ReactNode;
}) {
  const { lc } = useLC();
  const act = useAct();
  const saved = master.sharedBudgets ?? [];
  const [draft, setDraft] = useState<SharedBudget[] | null>(null);
  const [baseline, setBaseline] = useState('');
  const fixed = new Set(kids.filter(({ s }) => s.status !== 'draft').map(({ s }) => s.id));
  const members = new Set(kids.map(({ s }) => s.id));
  // 历史成员保持在预算清单中，即便列表已经隐藏了归档版本。
  for (const g of saved) for (const id of g.schemeIds) if (!members.has(id)) { members.add(id); fixed.add(id); }
  const draftCount = kids.filter(({ s }) => s.status === 'draft').length;
  const nameOf = (id: string) => kids.find(k => k.s.id === id)?.s.basic.name ?? id;
  const patch = (id: string, update: Partial<SharedBudget>) => setDraft(prev => prev?.map(g => g.id === id ? { ...g, ...update } : g) ?? null);
  const error = draft && sharedBudgetProblem(draft, members, lc.runtimes, saved, fixed);
  const options = Array.from(members).map(id => ({ value: id, label: nameOf(id) }));
  const open = () => {
    setDraft(saved.length ? structuredClone(saved) : [newGroup()]);
    setBaseline(JSON.stringify(saved));
  };
  return <Flex vertical gap={10} style={{ padding: '10px 2px' }}>
    <Flex gap={12} wrap align="center" justify="space-between">
      <Typography.Text type="secondary">{saved.length ? `已设置 ${saved.length} 笔共享预算`
        : !mine ? '尚未设置共享预算。当前账号仅可查看。'
        : draftCount < 2 ? `当前有 ${draftCount} 个草稿子方案。设置共享预算至少需要 2 个草稿子方案，已报送的子方案不能新加入。`
        : '选择至少两个草稿子方案，共用一笔预算额度。'}</Typography.Text>
      {mine && (saved.length || draftCount >= 2
        ? <Button size="small" onClick={open}>{saved.length ? '管理共享预算' : '设置共享预算'}</Button>
        : addChildMenu)}
    </Flex>
    {saved.map(group => {
      const { reserved, occupied, available } = sharedBudgetUsage(group, lc.runtimes);
      return <div key={group.id} style={{ marginBottom: 6 }}>
        <strong>{group.name} · {yuan(group.amount)} 元</strong>　{group.schemeIds.map(nameOf).join('、')}
        <div>预占 {yuan(reserved)} 元　占用 {yuan(occupied)} 元　可用 {yuan(available)} 元</div>
      </div>;
    })}
    <Modal title="指定子方案共享预算" width={650} open={draft !== null} onCancel={() => setDraft(null)} okText="保存" cancelText="取消"
      okButtonProps={{ disabled: !!error || JSON.stringify(draft) === baseline }}
      onOk={() => { if (draft && act(c => saveSharedBudgets(c, master.id, draft, baseline), '共享预算已保存')) setDraft(null); }}>
      <Form layout="vertical">
        {draft?.map(g => {
          const locked = g.schemeIds.some(id => fixed.has(id));
          return <div key={g.id} style={{ borderBottom: '1px solid #ddd', marginBottom: 10 }}>
            <Flex gap={12} wrap align="end">
              <Form.Item label="预算名称" style={{ flex: 1 }}><Input aria-label="共享预算名称" value={g.name} maxLength={50} onChange={e => patch(g.id, { name: e.target.value })} /></Form.Item>
              <Form.Item label="共享额度（元）"><InputNumber aria-label="共享额度" min={0} precision={2} value={g.amount || null} disabled={locked} onChange={n => patch(g.id, { amount: n ?? 0 })} /></Form.Item>
              <Form.Item><Button type="link" disabled={locked} onClick={() => setDraft(d => d?.filter(item => item.id !== g.id) ?? null)}>移除</Button></Form.Item>
            </Flex>
            <Form.Item label="共用子方案"><Select mode="multiple" aria-label="共用子方案" value={g.schemeIds} showSearch optionFilterProp="label" disabled={locked}
              options={options.map(o => ({ ...o, disabled: !g.schemeIds.includes(o.value) && (fixed.has(o.value) || draft.some(other => other.id !== g.id && other.schemeIds.includes(o.value))) }))}
              onChange={ids => patch(g.id, { schemeIds: ids })} /></Form.Item>
          </div>;
        })}
        <Button onClick={() => setDraft(d => [...d ?? [], newGroup()])}>添加共享预算</Button>
        {error && <Alert style={{ marginTop: 10 }} type="warning" showIcon title={error} />}
      </Form>
    </Modal>
  </Flex>;
}
