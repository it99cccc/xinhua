import { useState } from 'react';
import { Button, DatePicker, Form, Input, InputNumber, Modal, Select, Space } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { ChannelRoutingFields } from '@/components/ChannelRoutingFields';
import { channelRouting } from '@/utils/channelRouting';
import { CHANNELS, toOptions } from '@/utils/labels';
import { useAct, useLC } from '@/store/lifecycle';
import { masterInfoBaseline, updateMasterInfo } from '@/utils/engine';
import type { Master } from '@/types/lifecycle';

type GoalForm = Pick<Master, 'name' | 'channel' | 'goal' | 'targets'> & { period: [Dayjs, Dayjs]; sign?: string; businessLine?:string; channelConfirmation?:string };

export default function MasterGoalEditor({ master }: { master: Master }) {
  const act = useAct();
  const { lc, user } = useLC();
  const channelLocked = !!user.channel || !!master.rules?.version || lc.runtimes.some(rt => rt.masterId === master.id) || lc.docs.some(d => d.masterId === master.id);
  const [open, setOpen] = useState(false);
  const [baseline, setBaseline] = useState('');
  const [form] = Form.useForm<GoalForm>();
  const selectedChannel = Form.useWatch('channel',form);
  const begin = () => {
    form.resetFields();
    form.setFieldsValue({ name: master.name, channel: master.channel, businessLine:master.channelRouting?.businessLine, channelConfirmation:master.channelRouting?.confirmation, period: master.periodStart && master.periodEnd ? [dayjs(master.periodStart), dayjs(master.periodEnd)] : undefined, goal: master.goal, targets: master.targets.map(t => ({ ...t })) });
    setBaseline(masterInfoBaseline(master));
    setOpen(true);
  };
  const save = async () => {
    const values = await form.validateFields();
    const done = act(c => updateMasterInfo(c, master.id, {
      name: values.name, channel: values.channel, channelRouting:channelRouting(values.channel,values.businessLine,values.channelConfirmation), periodStart: values.period[0].format('YYYY-MM-DD'),
      periodEnd: values.period[1].format('YYYY-MM-DD'), goal: values.goal?.trim() ?? '',
      targets: (values.targets ?? []).map(t => ({label: t.label.trim(), value: t.value ?? null, unit: t.unit?.trim() ?? ''})),
    }, baseline, values.sign), '主方案信息已保存');
    if (done) setOpen(false);
  };
  return <>
    <Button size="small" onClick={begin}>编辑主方案信息</Button>
    <Modal forceRender open={open} title="编辑主方案信息" onCancel={() => setOpen(false)} okText="保存" cancelText="取消" onOk={save} width={650}>
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item name="name" label="主方案名称" rules={[{ required: true, whitespace: true, message: '请填写主方案名称' }]}><Input maxLength={50} showCount /></Form.Item>
        <Form.Item name="period" label="方案期间" rules={[{ required: true, message: '请选择方案期间' }]}><DatePicker.RangePicker style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="channel" label="渠道" extra={channelLocked ? '渠道已按经办岗位或既有业务配置锁定。' : undefined}>
          <Select disabled={channelLocked} onChange={() => form.setFieldValue('channelConfirmation',undefined)} options={toOptions(CHANNELS)} />
        </Form.Item>
        <ChannelRoutingFields channel={selectedChannel ?? master.channel} />
        <Form.Item name="goal" label="总体目标"><Input.TextArea rows={2} maxLength={300} /></Form.Item>
        <Form.List name="targets">{(fields, { add, remove }) => <>
          {fields.map(({ key, name }) => <Space key={key} align="start" wrap>
            <Form.Item name={[name, 'label']} label="衡量指标" rules={[{ required: true, whitespace: true, message: '请填写指标名称或移除此行' }]}><Input /></Form.Item>
            <Form.Item name={[name, 'value']} label="目标值"><InputNumber min={0} placeholder="待定" /></Form.Item>
            <Form.Item name={[name, 'unit']} label="单位" rules={[({ getFieldValue }) => ({ validator: async (_, unit) => {
              if (getFieldValue(['targets', name, 'value']) != null && !unit?.trim()) throw new Error('请填写目标值的单位');
            } })]}><Input style={{ width: 78 }} /></Form.Item>
            <Button type="link" style={{ marginTop: 28 }} onClick={() => remove(name)}>移除</Button>
          </Space>)}
          <div><Button onClick={() => add({ value: null })}>添加衡量指标</Button></div>
        </>}</Form.List>
        <Form.Item name="sign" label="补充签报文件名称" style={{ marginTop: 18 }}><Input /></Form.Item>
      </Form>
    </Modal>
  </>;
}
