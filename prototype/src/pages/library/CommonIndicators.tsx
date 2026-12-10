/**
 * 指标中心 · 常用指标（只读）
 * 指标库的“常用指标”：方案里反复出现、已立项使用的指标，由基础本体加过滤维度、阈值得到，全公司一指标一口径。
 * 本页：按指标分类、渠道范围、机构范围筛选，按名称、编码、别称关键词检索；
 * 详情：定义、所用基础本体、已绑定的过滤维度及取值、组合定义、阈值与档位、参数、单位、机构范围、渠道范围、引用方案。
 * 可见范围：总公司人员查看全部；机构人员查看全国通用与本分公司的常用指标。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Drawer, Empty, Flex, Input, Select, Table, Tabs, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { allCommonIndicators, indicatorCategories, orgName, type CommonIndicator, type LibChannel } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import { DataStatusTag, PageHeader, SchemeStatusTag } from '@/components/common';
import { Kpi, SchemeLink } from '@/components/lc';
import { CommonDetail, ModeTag, presetSummary } from '@/components/CommonIndicatorKit';
import { commonMatches, commonVisibleTo } from '@/utils/indicatorLib';
import { channelDisplayName } from '@/utils/labels';
import { lastSyncOf } from '@/utils/dataSync';

const CHANNELS: LibChannel[] = ['个险', '团险', '银代', '收展'];
const channelText = (c: CommonIndicator) => (c.channelScope === '全渠道' ? '全渠道' : c.channels.map(channelDisplayName).join('、'));

export default function CommonIndicators() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { user, visible, today, can } = useLC();
  const [kw, setKw] = useState('');
  const [cat, setCat] = useState<string>();
  const [channel, setChannel] = useState<LibChannel>();
  const [org, setOrg] = useState<string>();
  const [type, setType] = useState<string>();

  const pool = useMemo(() => commonVisibleTo(allCommonIndicators, user), [user]);
  const orgChoices = useMemo(() => ['全国', ...new Set(pool.flatMap((c) => (c.orgScope === '总公司' ? ['总公司'] : c.orgs)))], [pool]);
  const list = pool.filter((c) => (!cat || c.category === cat) && (!channel || c.channels.includes(channel)) && (!type || c.objectType === type)
    && (!org || (org === '全国' ? c.orgScope === '全国' : org === '总公司' ? c.orgScope === '总公司' : c.orgs.includes(org))) && commonMatches(c, kw));
  /** 引用方案：当前用户数据范围内引用了该常用指标的方案 */
  const usage = useMemo(() => { const m = new Map<string, typeof visible>(); visible.forEach((s) => new Set(s.measures.map((x) => x.source.common?.id).filter(Boolean)).forEach((id) => m.set(id!, [...(m.get(id!) ?? []), s]))); return m; }, [visible]);
  const sel = pool.find((c) => c.id === sp.get('id'));
  const open = (id?: string) => setSp(id ? { id } : {}, { replace: true });
  const sync = (c: CommonIndicator) => lastSyncOf(c.id, c.dataStatus, /继续率|收费率|费用|保单价值/.test(c.category) ? '每月' : '每日', today);
  const schemes = sel ? usage.get(sel.id) ?? [] : [];

  return (
    <div className="page">
      <PageHeader title="常用指标" desc="指标库的常用指标：方案里反复出现、已立项使用的指标，由基础指标（基础本体）加过滤维度、阈值得到，一指标一口径、多渠道共用同一编码。方案选指标时默认先列常用指标，并按方案的渠道与制定机构筛选；需要不同口径时，在常用指标基础上调整，另存为自定义指标。" />
      <div className="kpi-grid">
        <Kpi label="常用指标" value={pool.length} unit="条" hint={user.orgId === 'HQ' ? '指标库全部常用指标' : '全国通用与本分公司的常用指标'} />
        <Kpi label="全国通用" value={pool.filter((c) => c.orgScope === '全国').length} unit="条" hint="总公司统一口径" onClick={() => setOrg('全国')} />
        <Kpi label="机构自定口径" value={pool.filter((c) => c.orgScope !== '全国').length} unit="条" hint={user.orgId === 'HQ' ? '分公司自定口径与总公司专属' : '本分公司自定口径'} />
        <Kpi label="对象类型 · 本体" value={pool.filter((c) => c.objectType === '本体').length} unit="条" hint="直接由一个基础本体加过滤维度取得" onClick={() => setType('本体')} />
        <Kpi label="对象类型 · 组合" value={pool.filter((c) => c.objectType === '组合').length} unit="条" hint="由多个本体按组合定义计算" onClick={() => setType('组合')} />
      </div>
      <Card size="small">
        <Flex gap={8} wrap style={{ marginBottom: 12 }}>
          <Input prefix={<SearchOutlined />} placeholder="名称、编码、别称关键词" allowClear value={kw} onChange={(e) => setKw(e.target.value)} style={{ width: 240 }} />
          <Select aria-label="指标分类" style={{ width: 130 }} allowClear placeholder="全部指标分类" value={cat} onChange={setCat} options={indicatorCategories.map((v) => ({ value: v, label: v }))} />
          <Select aria-label="渠道范围" style={{ width: 130 }} allowClear placeholder="全部渠道" value={channel} onChange={setChannel} options={CHANNELS.map((v) => ({ value: v, label: channelDisplayName(v) }))} />
          <Select aria-label="机构范围" style={{ width: 150 }} allowClear showSearch placeholder="全部机构范围" value={org} onChange={setOrg} options={orgChoices.map((v) => ({ value: v, label: v }))} />
          <Select aria-label="对象类型" style={{ width: 120 }} allowClear placeholder="全部对象类型" value={type} onChange={setType} options={['本体', '组合'].map((v) => ({ value: v, label: v }))} />
          <span className="muted" style={{ alignSelf: 'center' }}>共 {list.length} 条</span>
        </Flex>
        <Table<CommonIndicator> size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 15, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的常用指标' }}
          onRow={(r) => ({ onClick: () => open(r.id), style: { cursor: 'pointer' } })}
          columns={[
            { title: '指标编码', dataIndex: 'id', width: 84 },
            { title: '常用指标', dataIndex: 'name', width: 210, render: (v, r) => <a onClick={() => open(r.id)}>{v}</a> },
            { title: '指标分类', dataIndex: 'category', width: 92 },
            { title: '对象类型', width: 80, render: (_v, r) => <ModeTag c={r} /> },
            { title: '单位', dataIndex: 'unit', width: 64 },
            { title: '定义', dataIndex: 'definition', ellipsis: true },
            { title: '渠道范围', width: 150, render: (_v, r) => channelText(r) },
            { title: '机构范围', dataIndex: 'orgScope', width: 150, ellipsis: true },
            { title: '引用方案', width: 84, align: 'right', sorter: (a, b) => (usage.get(a.id)?.length ?? 0) - (usage.get(b.id)?.length ?? 0), render: (_v, r) => usage.get(r.id)?.length || <span className="muted">—</span> },
            { title: '数据状态', width: 150, render: (_v, r) => { const s = sync(r); return <div><DataStatusTag status={r.dataStatus} />{s && <div className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{s.label} {s.time.slice(5)}</div>}</div>; } },
          ]} />
      </Card>

      <Drawer open={!!sel} onClose={() => open()} size="large" destroyOnHidden title={sel && <span>{sel.name}　<Typography.Text type="secondary" style={{ fontWeight: 400 }}>{sel.id}</Typography.Text></span>}
        extra={sel && can('ind.build') && <Button type="primary" onClick={() => nav(`/library/custom?common=${sel.id}`)}>{sel.mode === 'complex' ? '配置计算公式' : '基于本指标构建自定义指标'}</Button>}>
        {sel && <Tabs items={[
          { key: 'def', label: '定义与口径', children: <>
            {presetSummary(sel) && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>引用到方案时带入——{presetSummary(sel)}。{sel.formula ? `按组合定义生成计算公式：${sel.formula?.text}。` : sel.mode === 'complex' ? '已收录业务定义，使用前须配置并校验计算公式。' : ''}</Typography.Paragraph>}
            {!presetSummary(sel) && sel.mode !== 'ontology' && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>引用到方案时{sel.formula ? `按组合定义生成计算公式：${sel.formula?.text}。` : '须先配置并校验计算公式。'}</Typography.Paragraph>}
            <CommonDetail c={sel} onOpenBase={(id) => nav(`/library/indicators?id=${id}`)} />
            {sel.notes.filter((n) => n.code).length > 0 && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>
              {sel.notes.filter((n) => n.code).map((n) => `${n.name}“${n.value}”${n.why}`).join('；')}，引用时不作为预设带入。
            </Typography.Paragraph>}
          </> },
          { key: 'use', label: `引用方案（${schemes.length}）`, children: schemes.length ? <Table size="small" rowKey="id" pagination={schemes.length > 10 ? { pageSize: 10, showSizeChanger: false } : false} dataSource={schemes} columns={[
            { title: '子方案', render: (_v, s) => <SchemeLink s={s} /> },
            { title: '机构', width: 120, render: (_v, s) => orgName(s.basic.orgId) },
            { title: '方案期间', width: 190, render: (_v, s) => `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}` },
            { title: '状态', width: 90, render: (_v, s) => <SchemeStatusTag status={s.status} /> },
          ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="您的数据范围内暂无方案引用本指标" /> },
        ]} />}
      </Drawer>
    </div>
  );
}
