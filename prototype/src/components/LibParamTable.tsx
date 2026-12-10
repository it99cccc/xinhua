/**
 * 指标库参数（只读）：指标库 05 参数登记的 60 个参数与 06 阈值档位的 64 档。
 * 参数是方案条款中会随方案变动的数值项：阈值（判定达标或分档的门槛）与取值（折算系数、计提比例、津贴标准等）。
 * 方案选入常用指标时带出默认值，方案内可调整；本页只读，由总公司随指标库统一更新。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flex, Input, Select, Space, Table, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { commonIndicators, libParams, libTiers, type LibParam } from '@/mock/library';
import { tierRange } from './CommonIndicatorKit';

const usedBy = (p: LibParam) => commonIndicators.filter((c) => c.params.includes(p.id));
const tiersOf = (p: LibParam) => libTiers.filter((t) => t.param === p.id);

export function LibParamTable() {
  const nav = useNavigate();
  const [kw, setKw] = useState('');
  const [type, setType] = useState<string>();
  const [channel, setChannel] = useState<string>();
  const [kind, setKind] = useState<string>();
  const kinds = [...new Set(libParams.map((p) => p.kind))];
  const list = libParams.filter((p) => (!type || p.type === type) && (!kind || p.kind === kind) && (!channel || p.channels.includes(channel as never)) && (!kw || `${p.id}${p.name}${p.note}`.includes(kw.trim())));
  return <>
    <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>指标库登记的参数：阈值是判定达标或分档的门槛，取值是折算系数、计提比例、津贴标准这类赋值项。方案选入常用指标时带出默认值，可在方案内调整；默认值为“方案给定”的由方案填写。本清单随指标库统一更新，本页只读。</Typography.Paragraph>
    <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
      <Input prefix={<SearchOutlined />} allowClear placeholder="编码、名称、口径说明" style={{ width: 240 }} value={kw} onChange={(e) => setKw(e.target.value)} />
      <Select aria-label="参数类型" allowClear placeholder="全部参数类型" style={{ width: 140 }} value={type} onChange={setType} options={['阈值', '取值'].map((x) => ({ value: x, label: x }))} />
      <Select aria-label="参数类别" allowClear placeholder="全部参数类别" style={{ width: 140 }} value={kind} onChange={setKind} options={kinds.map((x) => ({ value: x, label: x }))} />
      <Select aria-label="适用渠道" allowClear placeholder="全部适用渠道" style={{ width: 140 }} value={channel} onChange={setChannel} options={['个险', '团险', '银代', '收展'].map((x) => ({ value: x, label: x === '银代' ? '银保' : x }))} />
      <span className="muted">共 {list.length} 个参数、{list.reduce((n, p) => n + tiersOf(p).length, 0)} 档</span>
    </Flex>
    <Table<LibParam> size="middle" rowKey="id" dataSource={list} pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的参数' }}
      expandable={{ rowExpandable: () => true, expandedRowRender: (p) => <div>
        <Typography.Paragraph style={{ marginBottom: 8 }}>{p.note}</Typography.Paragraph>
        {tiersOf(p).length > 0 && <Table size="small" rowKey="id" pagination={false} style={{ marginBottom: 8 }} dataSource={tiersOf(p)} columns={[
          { title: '档位编码', dataIndex: 'id', width: 92 },
          { title: '门槛', width: 190, render: (_v, t) => `${tierRange(t)}${t.min == null ? '' : ` ${t.unit}`}` },
          { title: '档位', dataIndex: 'label', width: 100 },
          { title: '组合方式', dataIndex: 'combine', width: 84 },
          { title: '适用层级', dataIndex: 'level', width: 84 },
          { title: '适用渠道', dataIndex: 'channelScope', width: 110, render: (v: string) => v.replace(/＋/g, '、') },
          { title: '适用说明', dataIndex: 'note' },
        ]} />}
        <Space size={[6, 4]} wrap><Typography.Text type="secondary">使用本参数的常用指标：</Typography.Text>{usedBy(p).length ? usedBy(p).map((c) => <a key={c.id} onClick={() => nav(`/library/common?id=${c.id}`)}>{c.id} {c.name}</a>) : <Typography.Text type="secondary">暂无</Typography.Text>}</Space>
      </div> }}
      columns={[
        { title: '参数编码', dataIndex: 'id', width: 84 },
        { title: '参数名称', dataIndex: 'name' },
        { title: '参数类型', width: 84, render: (_v, p) => <Tag color={p.type === '阈值' ? 'volcano' : 'gold'} style={{ marginInlineEnd: 0 }}>{p.type}</Tag> },
        { title: '参数类别', dataIndex: 'kind', width: 84 },
        { title: '默认值', width: 220, render: (_v, p) => <span><b>{p.defaultText}</b>{p.defaultValue != null && p.unit ? <span className="muted">　{p.unit}</span> : null}</span> },
        { title: '单位', dataIndex: 'unit', width: 90 },
        { title: '适用渠道', dataIndex: 'channelScope', width: 110, render: (v: string) => v.replace(/＋/g, '、') },
        { title: '阈值档位', width: 84, align: 'right', render: (_v, p) => tiersOf(p).length || <span className="muted">—</span> },
        { title: '常用指标', width: 84, align: 'right', render: (_v, p) => usedBy(p).length || <span className="muted">—</span> },
      ]} />
  </>;
}
