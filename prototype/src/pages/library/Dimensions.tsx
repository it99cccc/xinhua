/**
 * 指标中心 · 筛选项（只读）
 * 一套字典，两个筛选：保单筛选（哪些保单算数）、人员筛选（哪些人）。
 * 与指标维度含义相同的项，名称与取值同指标库枚举值；指标库未收录的属性沿用标准维度库；另有少量补充项。
 * 已移出的非属性项（应引用指标、属于折算或时间）单独列出，说明改在何处表达。
 * 本页：筛选与检索、取值字典、来源系统字段、使用情况（基础指标、自定义指标、方案）、新增与调整申请。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { dimensions, flatOrgs, orgName } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import { DataStatusTag, PageHeader, SchemeStatusTag, dataStatusMeta } from '@/components/common';
import { SchemeLink } from '@/components/lc';
import { RequestDrawer, RequestModal, RequestTable, requestsOf } from '@/components/libadmin/Requests';
import { operatorLabel } from '@/utils/describe';
import { LEVEL_TEXT, visibleTo } from '@/utils/indicatorLib';
import { adminOf, dimUsage } from '@/utils/libadmin';
import type { Dimension } from '@/types/scheme';

const VIEWS = [
  { value: '全部', label: '全部' },
  { value: '保单', label: '保单筛选' },
  { value: '人员', label: '人员筛选' },
  { value: '组织', label: '机构筛选' },
  { value: '活动', label: '活动属性' },
  { value: '已移出', label: '已移出' },
];
const TYPE_LABEL: Record<string, string> = { number: '数值', date: '日期', dateRange: '日期区间', bool: '是 / 否', enum: '单选', multiEnum: '多选', text: '文本', month: '年月' };
const GROUP_LABEL: Record<string, string> = { 保单: '保单', 人员: '人员', 组织: '机构', 活动: '活动' };
const RETIRED_TEXT: Record<string, string> = {
  indicator: '属于“指标达到多少”：引用对应指标并填写门槛值',
  conversion: '属于折算：在指标的“折算与去重”中设置',
  time: '属于时间：在方案的“业绩认定”（奖励项 · 统计期间）或指标的业绩归属日期中设置',
  merged: '已并入“绩优／荣誉／聘才身份”',
};
const originOf = (d: Dimension) => d.origin ?? '标准维度库';
const originGroup = (d: Dimension) => (originOf(d).startsWith('指标库枚举值') ? '指标库枚举值' : originOf(d) === '项目补充' ? '补充项' : originOf(d));
/** 取值字典：机构类取机构清单 */
const optionsOf = (d: Dimension): string[] => (d.enumSource === 'ORG-01' ? flatOrgs.filter((o) => o.level === '总公司' || o.level === '分公司').map((o) => o.name) : (d.options ?? []).map((o) => o.label));
const valueHint = (d: Dimension) => (d.valueType === 'bool' ? '是 / 否' : d.valueType === 'number' ? `输入数值${d.unit ? `（${d.unit}）` : ''}` : d.valueType === 'date' || d.valueType === 'dateRange' ? '选择日期' : d.valueType === 'enum' || d.valueType === 'multiEnum' ? '码表（随来源系统同步）' : '输入值');

export default function Dimensions() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, visible } = useLC();
  const [view, setView] = useState('全部');
  const [kw, setKw] = useState('');
  const [status, setStatus] = useState<string>();
  const [origin, setOrigin] = useState<string>();
  const [used, setUsed] = useState<string>();
  const [sel, setSel] = useState<string>();
  const [optKw, setOptKw] = useState('');
  const [apply, setApply] = useState<{ target?: Dimension } | null>(null);
  const retired = view === '已移出';
  const lib = useMemo(() => lc.indicators.filter((ci) => visibleTo(ci, user)), [lc.indicators, user]);
  const usage = useMemo(() => dimUsage(lib, visible), [lib, visible]);
  const useCount = (id: string) => { const u = usage.get(id)!; return u.customs.length + u.schemes.length; };
  const requests = requestsOf(adminOf(lc).requests, '筛选项');
  const pending = requests.filter((r) => r.status === '待处理').length;
  const active = dimensions.filter((d) => !d.retired);
  const list = dimensions.filter((d) => (retired ? !!d.retired : !d.retired && (view === '全部' || d.group === view)) && (!status || d.dataStatus === status) && (!origin || originGroup(d) === origin)
    && (!used || (used === '已使用') === useCount(d.id) > 0) && (!kw || `${d.id}${d.name}${d.sourceField ?? ''}`.toLowerCase().includes(kw.trim().toLowerCase())));
  const d = dimensions.find((x) => x.id === sel);
  const u = d ? usage.get(d.id)! : undefined;
  const opts = d ? optionsOf(d) : [];
  const shown = opts.filter((x) => !optKw || x.includes(optKw));
  const count = (g: string) => active.filter((x) => x.group === g).length;

  return (
    <div className="page">
      <PageHeader title="筛选项" desc={`全公司共用一套筛选字典：保单筛选 ${count('保单')} 项、人员筛选 ${count('人员')} 项、机构筛选 ${count('组织')} 项、活动属性 ${count('活动')} 项。取值随来源系统同步，机构不另建取值。`}
        extra={<Space><Badge count={pending} size="small"><Button onClick={() => setSp({ requests: '1' }, { replace: true })}>申请记录</Button></Badge><Button type="primary" onClick={() => setApply({})}>申请新增筛选项</Button></Space>} />
      <Card size="small">
        <Flex gap={8} wrap style={{ marginBottom: 12 }} align="center">
          <Segmented value={view} onChange={(v) => setView(String(v))} options={VIEWS} />
          <Input prefix={<SearchOutlined />} placeholder="编码、名称、来源字段" allowClear style={{ width: 220 }} value={kw} onChange={(e) => setKw(e.target.value)} />
          <Select allowClear placeholder="全部数据状态" style={{ width: 140 }} value={status} onChange={setStatus} options={[...new Set(dimensions.map((x) => x.dataStatus))].map((s) => ({ value: s, label: dataStatusMeta[s].text }))} />
          <Select allowClear placeholder="全部取值来源" style={{ width: 150 }} value={origin} onChange={setOrigin} options={[...new Set(dimensions.map(originGroup))].map((s) => ({ value: s, label: s }))} />
          <Select allowClear placeholder="使用情况" style={{ width: 120 }} value={used} onChange={setUsed} options={['已使用', '未使用'].map((s) => ({ value: s, label: s }))} />
          <span className="muted">共 {list.length} 项</span>
        </Flex>
        {retired && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '0 0 8px' }}>以下各项不是保单或人员的属性，不再作为筛选项提供；已有配置仍可显示。</Typography.Paragraph>}
        <Table<Dimension> size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 20, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的筛选项' }}
          onRow={(r) => ({ onClick: () => { setSel(r.id); setOptKw(''); }, style: { cursor: 'pointer' } })}
          columns={[
            { title: '编码', dataIndex: 'id', width: 80, render: (v: string) => (v.startsWith('NEW-') ? '—' : v) },
            { title: '筛选项', dataIndex: 'name', width: 230, render: (v, r) => <a onClick={() => { setSel(r.id); setOptKw(''); }}>{v}</a> },
            { title: '分组', dataIndex: 'group', width: 64, render: (v: string) => GROUP_LABEL[v] ?? v },
            ...(retired
              ? [{ title: '改在何处表达', render: (_v: unknown, x: Dimension) => RETIRED_TEXT[x.retired ?? ''] ?? '—' }]
              : [
                { title: '类型', dataIndex: 'valueType', width: 84, render: (v: string) => TYPE_LABEL[v] ?? v },
                { title: '取值', ellipsis: true, render: (_v: unknown, x: Dimension) => { const o = optionsOf(x); return o.length ? `${o.slice(0, 6).join('、')}${o.length > 6 ? ` 等 ${o.length} 项` : ''}` : <Typography.Text type="secondary">{valueHint(x)}</Typography.Text>; } },
                { title: '取值来源', width: 140, render: (_v: unknown, x: Dimension) => (originOf(x) === '项目补充' ? '补充项' : originOf(x)) },
                { title: '自定义指标', width: 92, align: 'right' as const, render: (_v: unknown, x: Dimension) => usage.get(x.id)!.customs.length || <span className="muted">—</span> },
                { title: '使用方案', width: 84, align: 'right' as const, render: (_v: unknown, x: Dimension) => usage.get(x.id)!.schemes.length || <span className="muted">—</span> },
                { title: '数据状态', dataIndex: 'dataStatus', width: 104, render: (v: Dimension['dataStatus']) => <DataStatusTag status={v} /> },
              ]),
          ]} />
      </Card>

      <Drawer open={!!d} onClose={() => setSel(undefined)} size="large" destroyOnHidden title={d && <span>{d.name}　{!d.id.startsWith('NEW-') && <Typography.Text type="secondary" style={{ fontWeight: 400 }}>{d.id}</Typography.Text>}</span>}
        extra={d && !d.retired && <Button onClick={() => setApply({ target: d })}>申请调整</Button>}>
        {d && u && <Tabs items={[
          { key: 'info', label: '基本信息', children: <>
            <Descriptions size="small" column={2} bordered items={[
              { label: '编码', children: d.id.startsWith('NEW-') ? '补充项，编码随标准库更新分配' : d.id },
              { label: '分组', children: `${GROUP_LABEL[d.group] ?? d.group}${d.retired ? '（已移出）' : ''}` },
              { label: '类型', children: TYPE_LABEL[d.valueType] ?? d.valueType },
              { label: '可用比较符', children: d.operators.map(operatorLabel).join('　') },
              { label: '取值来源', children: originOf(d) === '项目补充' ? '补充项' : originOf(d) },
              { label: '数据状态', children: <DataStatusTag status={d.dataStatus} /> },
              ...(d.retired ? [{ label: '改在何处表达', span: 2, children: RETIRED_TEXT[d.retired] }] : []),
              ...(d.note ? [{ label: '使用说明', span: 2, children: d.note }] : []),
            ]} />
            <Typography.Title level={5} style={{ marginTop: 16 }}>来源系统字段</Typography.Title>
            <Descriptions size="small" column={1} bordered items={[
              { label: '取数方式', children: d.landing ?? (d.dataStatus === 'import' ? '兑现前导入名单或认定结果' : '来源字段随数据接入确定') },
              { label: '对应字段', children: d.sourceField ? d.sourceField.split('、').map((f) => <div key={f}><Typography.Text code>{f}</Typography.Text></div>) : '—' },
            ]} />
          </> },
          { key: 'opt', label: `取值字典${opts.length ? `（${opts.length}）` : ''}`, children: opts.length ? <>
            <Flex gap={12} align="center" style={{ marginBottom: 12 }}>
              <Input prefix={<SearchOutlined />} allowClear placeholder="搜索取值" style={{ width: 240 }} value={optKw} onChange={(e) => setOptKw(e.target.value)} />
              <span className="muted">{d.enumSource ? `与指标维度 ${d.enumSource} 共用同一取值字典` : '取值随来源系统码表同步'}　显示 {shown.length} / {opts.length} 项</span>
            </Flex>
            <div>{shown.map((x) => <Tag key={x} variant="filled" style={{ marginBottom: 6 }}>{x}</Tag>)}</div>
            {!shown.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的取值" />}
          </> : <Typography.Text type="secondary">本筛选项不使用取值字典：{valueHint(d)}。</Typography.Text> },
          { key: 'use', label: `使用情况（${u.customs.length + u.schemes.length}）`, children: <>
            {u.bases.length > 0 && <><Typography.Title level={5} style={{ marginTop: 0 }}>同一取值字典的基础指标维度（{u.bases.length}）</Typography.Title>
              <div style={{ marginBottom: 16 }}>{u.bases.map((i) => <Tag key={i.id} style={{ marginBottom: 6, cursor: 'pointer' }} onClick={() => nav('/library/indicators')}>{i.name}</Tag>)}</div></>}
            <Typography.Title level={5} style={{ marginTop: 0 }}>自定义指标（{u.customs.length}）</Typography.Title>
            {u.customs.length ? <Table size="small" rowKey="id" pagination={u.customs.length > 6 ? { pageSize: 6, showSizeChanger: false } : false} dataSource={u.customs} columns={[
              { title: '指标编号', dataIndex: 'code', width: 110 },
              { title: '名称', dataIndex: 'name', render: (v) => <a onClick={() => nav('/library/custom')}>{v}</a> },
              { title: '归属', width: 150, render: (_v, c) => `${LEVEL_TEXT[c.level]} · ${orgName(c.orgId)}` },
            ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无自定义指标使用本筛选项" />}
            <Typography.Title level={5} style={{ marginTop: 16 }}>方案（{u.schemes.length}）</Typography.Title>
            {u.schemes.length ? <Table size="small" rowKey="id" pagination={u.schemes.length > 8 ? { pageSize: 8, showSizeChanger: false } : false} dataSource={u.schemes} columns={[
              { title: '子方案', render: (_v, s) => <SchemeLink s={s} /> },
              { title: '机构', width: 120, render: (_v, s) => orgName(s.basic.orgId) },
              { title: '方案期间', width: 190, render: (_v, s) => `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}` },
              { title: '状态', width: 90, render: (_v, s) => <SchemeStatusTag status={s.status} /> },
            ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="您的数据范围内暂无方案使用本筛选项" />}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>方案按您的数据范围统计，包括对象与范围、指标口径、奖励项中的使用。</Typography.Paragraph>
          </> },
          { key: 'req', label: `调整申请（${requests.filter((r) => r.targetId === d.id).length}）`, children: <RequestTable compact list={requests.filter((r) => r.targetId === d.id)} /> },
        ]} />}
      </Drawer>
      <RequestDrawer scope="筛选项" open={sp.get('requests') === '1'} onClose={() => setSp({}, { replace: true })} onNew={() => setApply({})} />
      <RequestModal scope="筛选项" open={!!apply} target={apply?.target && { id: apply.target.id, name: apply.target.name }} onClose={() => setApply(null)} />
    </div>
  );
}
