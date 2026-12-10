/** 审批办理的补充动作：转办、加签、退回至指定环节（单据页与审批中心共用） */
import { useState } from 'react';
import { Button, Dropdown, Form, Input, Modal, Select } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import type { Doc } from '@/types/lifecycle';
import { useAct, useLC } from '@/store/lifecycle';
import { addSign, handlerChoices, returnTo, transfer } from '@/utils/approval';
import { ROLE_NAME } from '@/utils/lc';
import { userOf } from '@/mock/users';

type Kind = 'transfer' | 'sign' | 'return';
const TITLE: Record<Kind, string> = { transfer: '转办', sign: '加签', return: '退回至指定环节' };
const HINT: Record<Kind, string> = {
  transfer: '当前环节改由所选人员办理，您不再办理本环节。',
  sign: '先由所选人员提出意见，其通过后回到您办理。',
  return: '单据退回所选环节重新办理，之后各环节依次重新审批；单据仍在审批中，预算预占保持不变。',
};

export function ApprovalMore({ doc }: { doc: Doc }) {
  const { user, lc } = useLC();
  const act = useAct();
  const [kind, setKind] = useState<Kind>();
  const [form] = Form.useForm();
  const index = doc.steps.findIndex((s) => s.status === 'current');
  if (doc.status !== 'approving' || doc.steps[index]?.userId !== user.id) return null;
  const earlier = doc.steps.slice(0, index).map((s, i) => ({ s, i })).filter(({ s }) => s.status === 'approved');
  const people = handlerChoices(lc, user).map((u) => ({ value: u.id, label: `${u.name}（${u.dept} · ${ROLE_NAME[u.role]}）` }));
  const open = (k: Kind) => { form.resetFields(); setKind(k); };
  const submit = async () => {
    const v = await form.validateFields();
    const ok = act((c) => {
      if (kind === 'transfer') transfer(c, doc.id, v.target, v.comment);
      else if (kind === 'sign') addSign(c, doc.id, v.target, v.comment);
      else returnTo(c, doc.id, v.target, v.comment);
      return true;
    }, kind === 'transfer' ? '已转办' : kind === 'sign' ? '已加签' : '已退回至所选环节');
    if (ok) setKind(undefined);
  };
  return (
    <>
      <Dropdown menu={{ items: [{ key: 'transfer', label: '转办' }, { key: 'sign', label: '加签' }, { key: 'return', label: '退回至指定环节', disabled: !earlier.length }], onClick: ({ key }) => open(key as Kind) }}>
        <Button>更多办理 <DownOutlined style={{ fontSize: 11 }} /></Button>
      </Dropdown>
      <Modal title={kind ? `${TITLE[kind]} · ${doc.no}` : ''} open={!!kind} okText="确定" cancelText="取消" onCancel={() => setKind(undefined)} onOk={submit} destroyOnHidden>
        <p style={{ color: '#6b7280', fontSize: 12.5 }}>{kind && HINT[kind]}</p>
        <Form form={form} layout="vertical">
          <Form.Item name="target" label={kind === 'return' ? '退回至' : kind === 'sign' ? '加签对象' : '转办对象'} rules={[{ required: true, message: '请选择' }]}>
            <Select<string | number> showSearch optionFilterProp="label" placeholder="请选择"
              options={kind === 'return' ? earlier.map(({ s, i }): { value: string | number; label: string } => ({ value: i, label: `${s.name}（${userOf(s.userId)?.name ?? ROLE_NAME[s.role]}）` })) : people} />
          </Form.Item>
          <Form.Item name="comment" label={kind === 'return' ? '审批意见' : '说明'} rules={[{ required: true, whitespace: true, message: '请填写' }]}>
            <Input.TextArea rows={3} maxLength={300} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
