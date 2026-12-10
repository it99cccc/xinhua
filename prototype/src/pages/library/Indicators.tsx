/**
 * 指标中心 · 基础指标（只读）
 * 基础指标即指标库的“基础本体”（70 个，11 个指标分类），由总公司统一维护；常用指标、自定义指标均在其上加过滤维度、阈值得到。
 * 上一版基础指标（IDX-xx）已停用：默认不显示，打开“含已停用”可查看；已有方案与自定义指标照常回显。
 * 本页：分层概览、筛选与检索、指标详情（六要素、过滤维度、引用它的常用指标、数据来源）、被引用情况、新增与调整申请。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { activeIndicators, commonById, commonIndicators, indicatorCategories, indicatorDimensions, indicators, orgName } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import { DataStatusTag, PageHeader, SchemeStatusTag, dataStatusMeta } from '@/components/common';
import { Kpi, SchemeLink } from '@/components/lc';
import { RequestDrawer, RequestModal, RequestTable, requestsOf } from '@/components/libadmin/Requests';
import { LEVEL_TEXT, STATUS_TEXT, commonVisibleTo, visibleTo } from '@/utils/indicatorLib';
import { adminOf, baseUsage, indicatorSource } from '@/utils/libadmin';
import { lastSyncOf } from '@/utils/dataSync';
import type { Indicator } from '@/types/scheme';

const SHOW = 14;
const all = <T,>(placeholder: string, values: T[]) => ({ allowClear: true, placeholder, options: values.map((v) => ({ value: v, label: String(v) })) });

export default function Indicators() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, visible, today } = useLC();
  const syncOf = (i: Indicator) => lastSyncOf(i.id, i.dataStatus, indicatorSource(i).freq, today);
  const [kw, setKw] = useState('');
  const [cat, setCat] = useState<string>();
  const [withRetired, setWithRetired] = useState(false);
  const [status, setStatus] = useState<string>();
  const [sys, setSys] = useState<string>();
  const [used, setUsed] = useState<string>();
  const sel = sp.get('id') ?? undefined;
  const setSel = (id?: string) => setSp(id ? { id } : {}, { replace: true });
  const [apply, setApply] = useState<{ target?: Indicator } | null>(null);

  const lib = useMemo(() => lc.indicators.filter((ci) => visibleTo(ci, user)), [lc.indicators, user]);
  const usage = useMemo(() => baseUsage(lib, visible), [lib, visible]);
  const requests = requestsOf(adminOf(lc).requests, '基础指标');
  const pending = requests.filter((r) => r.status === '待处理').length;
  const pool = withRetired ? indicators : activeIndicators;
  const cats = withRetired ? [...new Set(indicators.flatMap((i) => i.domains ?? [i.category]))] : indicatorCategories;
  const statuses = [...new Set(pool.map((i) => i.dataStatus))];
  const systems = [...new Set(pool.map((i) => indicatorSource(i).system))];
  const commons = useMemo(() => commonVisibleTo(commonIndicators, user), [user]);
  const commonOf = (i: Indicator) => commons.filter((c) => c.objects.includes(i.id));
  const useCount = (id: string) => { const u = usage.get(id)!; return u.customs.length + u.schemes.length; };
  const list = useMemo(() => pool.filter((i) => (!cat || (i.domains ?? [i.category]).includes(cat)) && (!status || i.dataStatus === status) && (!sys || indicatorSource(i).system === sys)
    && (!used || (used === '已引用') === useCount(i.id) > 0) && (!kw || `${i.id}${i.name}${i.alias ?? ''}${i.definition}`.toLowerCase().includes(kw.trim().toLowerCase()))), [kw, cat, pool, status, sys, used, usage]); // eslint-disable-line react-hooks/exhaustive-deps
  const ind = indicators.find((i) => i.id === sel);
  const u = ind ? usage.get(ind.id)! : undefined;
  const src = ind ? indicatorSource(ind) : undefined;
  const hq = lib.filter((x) => x.level === 'hq' && x.status === 'active').length, org = lib.filter((x) => x.level === 'org').length, mine = lib.filter((x) => x.level === 'mine').length;
  const inScheme = visible.reduce((n, s) => n + s.measures.filter((m) => !m.ref).length, 0);
  const showRequests = sp.get('requests') === '1';

  return (
    <div className="page">
      <PageHeader title="基础指标" desc="基础指标即指标库的“基础本体”：能单独识别、单独计量、单独复用的最小对象，由总公司统一维护。期间、渠道、机构、达标条件等限定由过滤维度承接；常用指标与自定义指标均在基础指标上加过滤维度、阈值得到。"
        extra={<Space><Badge count={pending} size="small"><Button onClick={() => setSp({ requests: '1' }, { replace: true })}>申请记录</Button></Badge><Button type="primary" onClick={() => setApply({})}>申请新增基础指标</Button></Space>} />
      <div className="kpi-grid">
        <Kpi label="公司级 · 基础指标" value={activeIndicators.length} unit="个" hint={`${indicatorCategories.length} 个指标分类；过滤维度 ${indicatorDimensions.length} 项`} />
        <Kpi label="可见常用指标" value={commons.length} unit="条" hint={`可直接引用 ${commons.filter(c => c.mode !== 'complex').length} 条；须先配置公式 ${commons.filter(c => c.mode === 'complex').length} 条`} onClick={() => nav('/library/common')} />
        <Kpi label="公司级 · 总部下发指标" value={hq} unit="个" hint="总公司构建并下发，全辖可引用" onClick={() => nav('/library/custom')} />
        <Kpi label="机构级 · 自定义指标" value={org + mine} unit="个" hint={`本机构 ${org} 个、个人 ${mine} 个`} onClick={() => nav('/library/custom')} />
        <Kpi label="方案级 · 方案内设定" value={inScheme} unit="项" hint="在方案中直接引用常用指标、基础指标并设定参数" />
      </div>
      <Card size="small">
        <Flex gap={8} wrap style={{ marginBottom: 12 }}>
          <Input prefix={<SearchOutlined />} placeholder="编码、名称、业务别称、定义" allowClear value={kw} onChange={(e) => setKw(e.target.value)} style={{ width: 260 }} />
          <Select style={{ width: 130 }} value={cat} onChange={setCat} {...all('全部类别', cats)} />
          <Select style={{ width: 170 }} value={sys} onChange={setSys} {...all('全部来源系统', systems)} />
          <Select style={{ width: 140 }} value={status} onChange={setStatus} allowClear placeholder="全部数据状态" options={statuses.map((s) => ({ value: s, label: dataStatusMeta[s].text }))} />
          <Select style={{ width: 130 }} value={used} onChange={setUsed} {...all('引用情况', ['已引用', '未引用'])} />
          <Space size={6} style={{ alignSelf: 'center' }}><Switch size="small" aria-label="含已停用" checked={withRetired} onChange={setWithRetired} /><span>含已停用</span></Space>
          <span className="muted" style={{ alignSelf: 'center' }}>共 {list.length} 个</span>
        </Flex>
        <Table<Indicator> size="small" rowKey="id" dataSource={list} pagination={{ pageSize: 15, showSizeChanger: false }} locale={{ emptyText: '没有符合条件的基础指标' }}
          onRow={(r) => ({ onClick: () => setSel(r.id), style: { cursor: 'pointer' } })}
          columns={[
            { title: '标准编码', dataIndex: 'id', width: 92 },
            { title: '指标', dataIndex: 'name', width: 170, render: (v, r) => <Space size={4}><a onClick={() => setSel(r.id)}>{v}</a>{r.retired && <Tag style={{ marginInlineEnd: 0 }}>已停用</Tag>}</Space> },
            { title: '指标分类', dataIndex: 'category', width: 92 },
            { title: '单位', dataIndex: 'unit', width: 60 },
            { title: '默认聚合', width: 84, render: (_v, r) => r.aggregateLabel ?? r.aggregate },
            { title: '定义', dataIndex: 'definition', ellipsis: true, render: (v: string, r) => r.parts ? `${r.parts.object}；${r.parts.measure}` : v },
            { title: '常用指标', width: 84, align: 'right', sorter: (a, b) => commonOf(a).length - commonOf(b).length, render: (_v, r) => commonOf(r).length || <span className="muted">—</span> },
            { title: '来源系统', width: 150, render: (_v, r) => indicatorSource(r).system },
            { title: '更新频率', width: 104, render: (_v, r) => indicatorSource(r).freq },
            { title: '自定义指标', width: 92, align: 'right', sorter: (a, b) => usage.get(a.id)!.customs.length - usage.get(b.id)!.customs.length, render: (_v, r) => usage.get(r.id)!.customs.length || <span className="muted">—</span> },
            { title: '引用方案', width: 92, align: 'right', sorter: (a, b) => usage.get(a.id)!.schemes.length - usage.get(b.id)!.schemes.length, render: (_v, r) => usage.get(r.id)!.schemes.length || <span className="muted">—</span> },
            { title: '数据状态', dataIndex: 'dataStatus', width: 150, render: (v: Indicator['dataStatus'], r) => { const s = syncOf(r); return <div><DataStatusTag status={v} />{s && <div className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{s.label} {s.time.slice(5)}</div>}</div>; } },
          ]} />
      </Card>

      <Drawer open={!!ind} onClose={() => setSel(undefined)} size="large" destroyOnHidden title={ind && <span>{ind.name}　<Typography.Text type="secondary" style={{ fontWeight: 400 }}>{ind.id}</Typography.Text></span>}
        extra={ind && !ind.retired && <Space><Button onClick={() => setApply({ target: ind })}>申请调整</Button><Button type="primary" onClick={() => nav('/library/custom')}>构建自定义指标</Button></Space>}>
        {ind && u && src && <Tabs items={[
          { key: 'def', label: '定义与口径', children: <>
            {ind.retired && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="已停用：上一版基础指标"
              description={<>已有方案与自定义指标继续按原口径回显、计算；新建或新选指标时不再提供。{ind.successor?.to
                ? <>现行指标库对应项：<a onClick={() => (commonById(ind.successor!.to!) ? nav(`/library/common?id=${ind.successor!.to}`) : setSel(ind.successor!.to!))}>{ind.successor.to} {ind.successor.toName}</a>。</>
                : <>现行指标库暂无对应项，已提请咨询端确认。{ind.successor?.note}</>}</>} />}
            <Descriptions size="small" column={2} bordered styles={{ label: { width: 92, whiteSpace: 'nowrap' } }} items={[
              { label: '标准编码', children: ind.id },
              { label: '管理层级', children: '公司级（总公司统一维护）' },
              { label: '指标分类', children: (ind.domains ?? [ind.category]).join('、') },
              ...(ind.kind ? [{ label: '类型', children: `${ind.kind}指标` }] : [{ label: '层次', children: '基础本体' }]),
              ...(ind.parts ? [
                { label: '统计对象', span: 2, children: ind.parts.object },
                { label: '算什么量', span: 2, children: ind.parts.measure },
                { label: '时间锚点', span: 2, children: ind.parts.anchor },
                { label: '范围', span: 2, children: ind.parts.scope },
              ] : [{ label: '定义', span: 2, children: ind.definition }]),
              { label: '单位', children: ind.unit },
              { label: '聚合方式', children: ind.aggregateLabel ?? ind.aggregate },
              ...(ind.formula ? [{ label: '计算公式', span: 2, children: ind.formula }] : []),
              ...(ind.retired ? [{ label: '业务别称', span: 2, children: ind.alias ?? '—' }] : []),
              ...(ind.note ? [{ label: '说明', span: 2, children: ind.note }] : []),
            ]} />
            <Typography.Title level={5} style={{ marginTop: 16 }}>数据来源</Typography.Title>
            <Descriptions size="small" column={2} bordered styles={{ label: { width: 92, whiteSpace: 'nowrap' } }} items={[
              { label: '来源系统', children: src.system },
              { label: '数据域', children: src.domain },
              { label: '更新频率', children: src.freq },
              { label: '数据状态', children: <Space size={4} wrap><DataStatusTag status={ind.dataStatus} />{syncOf(ind) && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{syncOf(ind)!.label} {syncOf(ind)!.time}</Typography.Text>}</Space> },
              { label: '业绩认定', span: 2, children: ind.perf ? '业绩类指标：适用方案的业绩认定时间与险种折算' : '非业绩类指标：按统计期间直接取数' },
            ]} />
          </> },
          { key: 'dim', label: ind.retired ? `可用维度与参数（${ind.slices.length + (ind.params?.length ?? 0)}）` : `过滤维度（${ind.slices.length}）`, children: <>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>{ind.retired ? '指标维度按指标类别带出。“定义内含”的维度已在定义中固定，不可再选。' : '过滤维度按指标分类带出，另含全类别的渠道、业务来源。构建自定义指标或引用常用指标时按需选择取值，不选即按默认值（不限）。统计对象、统计期间、机构范围由方案的统计范围、统计期间与适用机构设置，不在此重复选择。'}</Typography.Paragraph>
            <Table size="small" rowKey="dimension" pagination={false} dataSource={ind.slices} locale={{ emptyText: '本指标没有可选的指标维度' }} columns={[
              { title: '编码', dataIndex: 'code', width: 70, render: (v?: string) => (v && !v.startsWith('X-') ? v : '—') },
              { title: '维度', dataIndex: 'dimension', width: 150 },
              { title: '选择方式', width: 100, render: (_v, r) => (r.role.startsWith('定义') ? <Tag>定义内含</Tag> : <Tag color="blue">{r.multi ? '可多选' : '单选'}</Tag>) },
              { title: '取值', dataIndex: 'values', render: (v: string[]) => <>{v.slice(0, SHOW).map((x) => <Tag key={x} variant="filled" style={{ marginBottom: 4 }}>{x}</Tag>)}{v.length > SHOW && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>等 {v.length} 项</Typography.Text>}</> },
            ]} />
            {ind.retired && <Typography.Title level={5} style={{ marginTop: 16 }}>指标参数</Typography.Title>}
            {!ind.retired ? null : ind.params?.length ? <Table size="small" rowKey="key" pagination={false} dataSource={ind.params} columns={[
              { title: '参数', dataIndex: 'label' },
              { title: '类型', width: 140, render: (_v, p) => (p.type === 'measure' ? '引用方案内另一指标' : '数值') },
              { title: '单位', dataIndex: 'unit', width: 80, render: (v?: string) => v ?? '—' },
              { title: '默认值', width: 100, render: (_v, p) => p.defaultValue ?? '引用时填写' },
            ]} /> : <Typography.Text type="secondary">本指标没有需要在引用时填写的参数。</Typography.Text>}
          </> },
          ...(ind.retired ? [] : [{ key: 'common', label: `常用指标（${commonOf(ind).length}）`, children: <>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>由本基础指标计算的常用指标。阈值、方案专属门槛不进基础指标，登记在常用指标的阈值档位与参数中。</Typography.Paragraph>
            <Table size="small" rowKey="id" pagination={commonOf(ind).length > 10 ? { pageSize: 10, showSizeChanger: false } : false} dataSource={commonOf(ind)} locale={{ emptyText: '暂无常用指标引用本基础指标' }} columns={[
              { title: '指标编码', dataIndex: 'id', width: 84 },
              { title: '常用指标', dataIndex: 'name', width: 200, render: (v, c) => <a onClick={() => nav(`/library/common?id=${c.id}`)}>{v}</a> },
              { title: '对象类型', dataIndex: 'objectType', width: 80 },
              { title: '过滤维度取值', render: (_v, c) => c.bound.filter((b) => !b.isDefault).map((b) => `${b.name}＝${b.value}`).join('；') || <span className="muted">—</span> },
              { title: '机构范围', dataIndex: 'orgScope', width: 150, ellipsis: true },
            ]} />
          </> }]),
          { key: 'use', label: `被引用情况（${u.customs.length + u.schemes.length}）`, children: <>
            <Typography.Title level={5} style={{ marginTop: 0 }}>自定义指标（{u.customs.length}）</Typography.Title>
            {u.customs.length ? <Table size="small" rowKey="id" pagination={u.customs.length > 6 ? { pageSize: 6, showSizeChanger: false } : false} dataSource={u.customs} columns={[
              { title: '指标编号', dataIndex: 'code', width: 110 },
              { title: '名称', dataIndex: 'name', render: (v) => <a onClick={() => nav('/library/custom')}>{v}</a> },
              { title: '归属', width: 150, render: (_v, c) => `${LEVEL_TEXT[c.level]} · ${orgName(c.orgId)}` },
              { title: '版本', width: 60, render: (_v, c) => `v${c.version}` },
              { title: '状态', width: 80, render: (_v, c) => <Tag color={STATUS_TEXT[c.status].color} style={{ marginInlineEnd: 0 }}>{STATUS_TEXT[c.status].text}</Tag> },
            ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无自定义指标基于本指标构建" />}
            <Typography.Title level={5} style={{ marginTop: 16 }}>方案（{u.schemes.length}）</Typography.Title>
            {u.schemes.length ? <Table size="small" rowKey={(x) => x.scheme.id} pagination={u.schemes.length > 8 ? { pageSize: 8, showSizeChanger: false } : false} dataSource={u.schemes} columns={[
              { title: '子方案', render: (_v, x) => <SchemeLink s={x.scheme} /> },
              { title: '机构', width: 120, render: (_v, x) => orgName(x.scheme.basic.orgId) },
              { title: '方案期间', width: 190, render: (_v, x) => `${x.scheme.basic.periodStart ?? '—'} 至 ${x.scheme.basic.periodEnd ?? '—'}` },
              { title: '引用方式', width: 170, render: (_v, x) => (x.viaCustom === x.measures ? `经自定义指标 ${x.measures} 处` : x.viaCustom ? `直接 ${x.measures - x.viaCustom} 处、经自定义指标 ${x.viaCustom} 处` : `直接引用 ${x.measures} 处`) },
              { title: '状态', width: 90, render: (_v, x) => <SchemeStatusTag status={x.scheme.status} /> },
            ]} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="您的数据范围内暂无方案引用本指标" />}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>方案按您的数据范围统计（本机构及下辖、本渠道）。已提交立项的方案固定引用当时的口径，基础指标调整不影响已审定的方案。</Typography.Paragraph>
          </> },
          { key: 'req', label: `调整申请（${requests.filter((r) => r.targetId === ind.id).length}）`, children: <RequestTable compact list={requests.filter((r) => r.targetId === ind.id)} /> },
        ]} />}
      </Drawer>
      <RequestDrawer scope="基础指标" open={showRequests} onClose={() => setSp({}, { replace: true })} onNew={() => setApply({})} />
      <RequestModal scope="基础指标" open={!!apply} target={apply?.target && { id: apply.target.id, name: apply.target.name }} onClose={() => setApply(null)} />
    </div>
  );
}
