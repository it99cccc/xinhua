import { useState } from 'react';
import { Alert, Button, Card, Flex, Form, Modal, Popconfirm, Select, Table, Tooltip, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { Scheme } from '@/types/scheme';
import { ISSUE_FOCUS, REWARD_RELATIONS, rewardRelationText } from '@/utils/labels';
import { addRewardRelation, priorityCycle, rewardComparisonScope, rewardPairKey, rewardPairScopeProblems, rewardRelationBatch, type RewardRelation } from '@/utils/rewardRelations';

const relationOptions = REWARD_RELATIONS.map((item) => ({
  value: item.value,
  label: item.note ? <Tooltip title={item.note}><span>{item.label}</span></Tooltip> : item.label,
}));

export function RewardRelations({ scheme, readonly, update }: { scheme: Scheme; readonly: boolean; update: (mutate: (draft: Scheme) => void) => void }) {
  const [filter, setFilter] = useState<string>();
  const [draft, setDraft] = useState<Partial<RewardRelation> | null>(null);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [group, setGroup] = useState<{ids: string[]; mode: RewardRelation['relation']; priority: string[]} | null>(null);
  const batch = group && rewardRelationBatch(scheme, group.ids, group.mode, group.priority);
  const relations = scheme.settlement.relations;
  if (scheme.rewards.length < 2 && !relations.length) return null;

  const rewardNames = new Map(scheme.rewards.map((item) => [item.id, item.name]));
  const rewardName = (id: string) => rewardNames.get(id) ?? '已删除的奖励项';
  const rewardOptions = scheme.rewards.map((item) => ({ value: item.id, label: item.name }));
  const assigned = new Set(relations.filter((item) => item.a !== item.b && rewardNames.has(item.a) && rewardNames.has(item.b))
    .map((item) => rewardPairKey(item.a, item.b)));
  const canAdd = assigned.size < scheme.rewards.length * (scheme.rewards.length - 1) / 2;
  const visible = relations.map((item, index) => ({ ...item, index })).filter((item) => !filter || item.a === filter || item.b === filter);
  const comparisonScopes = new Map(scheme.rewards.map((reward) => [reward.id, rewardComparisonScope(scheme, reward)]));
  const comparisonMessages = (pair: Partial<RewardRelation>) => {
    if (!pair.a || !pair.b || !pair.relation || pair.relation === 'both') return [];
    const left = comparisonScopes.get(pair.a);
    const right = comparisonScopes.get(pair.b);
    if (!left || !right) return [];
    const messages = rewardPairScopeProblems(left, right);
    if (pair.relation === 'highestEach' && (!left.grain || left.grain !== right.grain)) {
      messages.unshift('按被统计单位择高时须使用同一明细单位。');
    }
    return messages;
  };
  const first = draft?.a;
  const secondOptions = first ? rewardOptions.filter((item) => item.value !== first && (editIndex !== null || !assigned.has(rewardPairKey(first, item.value)))) : [];
  const pair = draft?.a && draft.b && draft.relation ? { a: draft.a, b: draft.b, relation: draft.relation,
    ...(draft.relation === 'exclusive' && draft.priorityRewardId ? { priorityRewardId: draft.priorityRewardId } : {}) } : null;
  const cycle = pair?.relation === 'exclusive' && priorityCycle([...relations.filter((_, i) => i !== editIndex), pair]);
  const canSave = pair && secondOptions.some(item => item.value === pair.b) && !cycle &&
    (pair.relation !== 'exclusive' || [pair.a, pair.b].includes(pair.priorityRewardId ?? ''));
  const save = () => {
    if (!pair || !canSave) return;
    update((item) => {
      if (editIndex === null) addRewardRelation(item, pair);
      else if (item.settlement.relations[editIndex]?.a === pair.a && item.settlement.relations[editIndex]?.b === pair.b) item.settlement.relations[editIndex] = pair;
    });
    setDraft(null);
  };

  return (
    <Card id={ISSUE_FOCUS.settlementRelations} size="small" title="奖励项之间的关系" style={{ marginBottom: 12 }}
      extra={!readonly && <Flex gap={6}>
        {scheme.rewards.length > 2 && <Button size="small" disabled={!canAdd} onClick={() => setGroup({ ids: [], mode: 'highest', priority: [] })}>批量设置关系</Button>}
        <Button size="small" icon={<PlusOutlined />} disabled={!canAdd} onClick={() => { setEditIndex(null); setDraft({ a: filter }); }}>添加关系</Button>
      </Flex>}>
      <Flex align="center" justify="space-between" gap={8} wrap style={{ marginBottom: 8 }}>
        <Typography.Text type="secondary">未单独设置的奖励项可重复享受。</Typography.Text>
        {relations.length > 0 && <Select aria-label="按奖励项筛选关系" placeholder="按奖励项筛选" value={filter} onChange={setFilter}
          style={{ width: 260, maxWidth: '100%' }} allowClear showSearch optionFilterProp="label" options={rewardOptions} />}
      </Flex>
      {relations.length ? <Table size="small" rowKey="index" scroll={{ x: 650 }} dataSource={visible}
        pagination={visible.length > 8 ? { pageSize: 8, showSizeChanger: false } : false}
        locale={{ emptyText: '该奖励项暂无已登记关系' }} columns={[
          { title: '奖励项', render: (_value, row) => rewardName(row.a) },
          { title: '相关奖励项', render: (_value, row) => rewardName(row.b) },
          { title: '兑现关系', width: 228, render: (_value, row) => <div>
            {rewardRelationText(row, rewardName)}
            {!readonly && <Button size="small" type="link" onClick={() => { setEditIndex(row.index); setDraft({ ...row }); }}>编辑关系</Button>}
            {comparisonMessages(row).map((message) => <Typography.Text key={message} type="warning" style={{ display: 'block', marginTop: 4 }}>
              {message}
            </Typography.Text>)}
          </div> },
          ...(readonly ? [] : [{ title: '', width: 80, render: (_value: unknown, row: (typeof visible)[number]) =>
            <Popconfirm title="移除这条奖励项关系？" description="移除后，该组合按可重复享受处理。" okText="移除" cancelText="保留"
              onConfirm={() => update((item) => { item.settlement.relations.splice(row.index, 1); })}>
              <Button size="small" type="link" danger>移除</Button>
            </Popconfirm> }]),
        ]} /> : <Typography.Text type="secondary">尚未登记奖励项关系</Typography.Text>}
      <Modal title="批量设置奖励项关系" open={!!group} onCancel={() => setGroup(null)} okText="保存" cancelText="取消"
        okButtonProps={{ disabled: !batch || !!batch.conflicts.length || !batch.missing.length }}
        onOk={() => { if (!group) return; update(s => {
          const result = rewardRelationBatch(s, group.ids, group.mode, group.priority);
          if (!result.conflicts.length) s.settlement.relations.push(...result.missing);
        }); setGroup(null); }}>
        {group && <Form layout="vertical">
          <Form.Item label="组内奖励项"><Select mode="multiple" aria-label="组内奖励项" value={group.ids} options={rewardOptions} onChange={ids => setGroup({ ...group, ids, priority: group.priority.filter(id => ids.includes(id)) })} /></Form.Item>
          <Form.Item label="组内任意两项的关系"><Select aria-label="组内兑现关系" value={group.mode} options={relationOptions} onChange={mode => setGroup({ ...group, mode })} /></Form.Item>
          {group.mode === 'exclusive' && <Form.Item label="兑现优先顺序" required extra={group.priority.map((id, i) => (i + 1) + '. ' + rewardName(id)).join(' → ')}>
            <Select mode="multiple" aria-label="兑现优先顺序" placeholder="从最优先的一项开始依次选择" value={group.priority}
              options={rewardOptions.filter(item => group.ids.includes(item.value))} onChange={priority => setGroup({ ...group, priority })} /></Form.Item>}
          {batch && group.ids.length > 1 && (batch.conflicts.length > 0 ?
            <Alert type="warning" title="请核对兑现关系" description={batch.conflicts.join('、')} /> :
            <Typography.Text>将补充 {batch.missing.length} 条关系。{REWARD_RELATIONS.find(item => item.value === group.mode)?.note}</Typography.Text>)}
          {batch && group.mode !== 'both' && [...new Set(batch.missing.flatMap(comparisonMessages))].map(msg => <Typography.Paragraph type="warning" key={msg}>{msg}</Typography.Paragraph>)}
        </Form>}
      </Modal>
      <Modal title={editIndex === null ? '添加奖励项关系' : '编辑奖励项关系'} open={!!draft} onCancel={() => setDraft(null)} onOk={save} okText="保存关系"
        okButtonProps={{ disabled: !canSave }}>
        {draft && <Form layout="vertical">
          <Form.Item label="奖励项" required>
            <Select aria-label="奖励项" disabled={editIndex !== null} placeholder="选择一项奖励" value={draft.a} showSearch optionFilterProp="label" options={rewardOptions}
              onChange={(a) => setDraft({ ...draft, a, b: undefined, priorityRewardId: undefined })} />
          </Form.Item>
          <Form.Item label="相关奖励项" required>
            <Select aria-label="相关奖励项" disabled={!draft.a || editIndex !== null} placeholder="选择另一项奖励" value={draft.b} showSearch optionFilterProp="label" options={secondOptions}
              notFoundContent="没有可新增的奖励项组合" onChange={(b) => setDraft({ ...draft, b, priorityRewardId: undefined })} />
          </Form.Item>
          <Form.Item label="兑现关系" required>
            <Select aria-label="选择兑现关系" placeholder="选择兑现关系" value={draft.relation} options={relationOptions}
              onChange={(relation) => setDraft({ ...draft, relation })} />
          </Form.Item>
          {draft.relation === 'exclusive' && <Form.Item label="同时达标时优先发" required>
            <Select aria-label="优先奖励项" placeholder="选择优先奖励项" disabled={!draft.a || !draft.b} value={draft.priorityRewardId}
              options={rewardOptions.filter(item => [draft.a, draft.b].includes(item.value))}
              onChange={priorityRewardId => setDraft({ ...draft, priorityRewardId })} /></Form.Item>}
          {cycle && <Alert type="error" title="优先顺序形成循环，请调整优先项或已登记的关系" />}
          {draft.relation && <Typography.Paragraph type="secondary">{REWARD_RELATIONS.find(item => item.value === draft.relation)?.note}</Typography.Paragraph>}
          {comparisonMessages(draft).map((message) => <Typography.Paragraph key={message} type="warning" style={{ marginBlock: 4 }}>
            {message}
          </Typography.Paragraph>)}
        </Form>}
      </Modal>
    </Card>
  );
}
