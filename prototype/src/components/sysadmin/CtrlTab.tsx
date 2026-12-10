/** 系统管理 · 管控参数：预算管控规则与预警阈值，逐项说明影响的环节；修改记操作日志 */
import { useEffect, useState } from 'react';
import { Card, InputNumber, Space, Switch, Table, Tag, Typography } from 'antd';
import { useLC, useAct } from '@/store/lifecycle';
import { setAlert, setBudgetSwitch } from '@/utils/sysadmin';
import type { Settings } from '@/types/lifecycle';

/** 数值在失去焦点或回车时提交，避免逐字记录日志 */
function Num({ value, onCommit, label, ...rest }: { value: number; onCommit: (v: number) => void; label: string; min?: number; max?: number }) {
  const [v, setV] = useState<number | null>(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { if (v == null) setV(value); else if (v !== value) onCommit(v); };
  return <InputNumber aria-label={label} size="small" style={{ width: 80 }} value={v} onChange={setV} onBlur={commit} onPressEnter={commit} {...rest} />;
}
const Stages = ({ list }: { list: string[] }) => <Space size={4} wrap>{list.map((x) => <Tag key={x} variant="filled" style={{ marginInlineEnd: 0 }}>{x}</Tag>)}</Space>;
interface Row { key: string; name: string; value: React.ReactNode; effect: string; stages: string[] }

export default function CtrlTab() {
  const { lc } = useLC();
  const act = useAct();
  const st = lc.settings;
  const sw = (key: 'allowCrossSubject' | 'allowCrossChannel' | 'yearEndVoid', label: string) => <Switch aria-label={label} size="small" checked={st.budget[key]} checkedChildren="开" unCheckedChildren="关" onChange={(v) => { act((c) => setBudgetSwitch(c, key, v, label), '已保存'); }} />;
  const num = (key: keyof Settings['alert'], label: string, unit: string, pct: boolean, min = 0, max?: number) => <Space size={4}><Num label={label} min={min} max={max} value={pct ? Math.round(st.alert[key] * 100) : st.alert[key]} onCommit={(v) => { act((c) => setAlert(c, key, pct ? v / 100 : v, label, `${v}${unit}`), '已保存'); }} />{unit}</Space>;
  const budget: Row[] = [
    { key: 'a', name: '预算占用时点', value: '提交立项时预占，审批通过转为占用', effect: '立项单提交即预占预算池可用余额；审批通过后预占转为占用，退回或撤回时释放预占。', stages: ['立项提交', '立项审批'] },
    { key: 'b', name: '余额不足时', value: '不允许提交', effect: '预算池可用余额不足时，立项、方案预算追加、额度下拨不能提交。', stages: ['立项提交', '预算调整', '额度下拨'] },
    { key: 'c', name: '无预算占用时', value: '不允许兑现', effect: '应兑金额超出方案的预算占用余额时不能提交兑现；须先办理预算追加，或按方案约定的超预算处理方式折算。', stages: ['兑现'] },
    { key: 'd', name: '允许跨预算科目调剂', value: sw('allowCrossSubject', '允许跨预算科目调剂'), effect: '关闭后，预算调剂只能在同一预算科目的预算池之间进行。开启时跨科目调剂按流程配置增加上级预算管理岗复核。', stages: ['预算调整'] },
    { key: 'e', name: '允许跨渠道调剂', value: sw('allowCrossChannel', '允许跨渠道调剂'), effect: '关闭后，调剂的转入预算池限同一渠道。', stages: ['预算调整'] },
    { key: 'f', name: '年末未使用额度作废', value: sw('yearEndVoid', '年末未使用额度作废'), effect: '开启时，预算池年末可用余额不结转下一年度；跨年方案提前占用下年度预算须在立项时说明授权依据。', stages: ['预算池', '跨年立项'] },
  ];
  const alert: Row[] = [
    { key: 'a', name: '预算池可用余额低于额度的', value: num('poolLow', '预算池余额阈值', '%', true, 0, 100), effect: '可用余额占预算池总额低于该比例时，预算池标红并在工作台提示预算管理岗。', stages: ['预算管理', '工作台'] },
    { key: 'b', name: '投入进度超前时间进度', value: num('costAhead', '投入超前阈值', '个百分点', true, 0, 100), effect: '方案已发生投入的进度超过时间进度达到该幅度时，执行监控标记“投入超前”。', stages: ['执行监控', '工作台'] },
    { key: 'c', name: '目标达成滞后时间进度', value: num('targetLag', '目标滞后阈值', '个百分点', true, 0, 100), effect: '方案目标达成率落后时间进度达到该幅度时，执行监控标记“达成滞后”。', stages: ['执行监控', '工作台'] },
    { key: 'd', name: '审批环节停留超过', value: num('approvalDays', '审批停留阈值', '天', false, 1), effect: '单据在同一审批环节停留超过该天数时标记“超时”，发起人可催办。', stages: ['审批中心', '工作台'] },
    { key: 'e', name: '结清后未评价超过', value: num('evalDays', '评价超期阈值', '天', false, 1), effect: '方案全部兑现结清后超过该天数仍未提交评价的，列入待评价超期。', stages: ['方案评价', '工作台'] },
  ];
  const cols = [
    { title: '参数', dataIndex: 'name', width: 220, render: (v: string) => <b>{v}</b> },
    { title: '当前设置', dataIndex: 'value', width: 250 },
    { title: '作用', dataIndex: 'effect' },
    { title: '影响环节', dataIndex: 'stages', width: 210, render: (v: string[]) => <Stages list={v} /> },
  ];
  return (
    <>
      <Card size="small" title="预算管控" style={{ marginBottom: 12 }}><Table size="small" rowKey="key" pagination={false} dataSource={budget} columns={cols} /></Card>
      <Card size="small" title="预警阈值"><Table size="small" rowKey="key" pagination={false} dataSource={alert} columns={cols} /></Card>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>修改后立即生效并记入操作日志；阈值在输入框失去焦点或按回车后保存。固定规则（预算占用时点、余额不足与无预算时的处理）不提供开关。</Typography.Paragraph>
    </>
  );
}
