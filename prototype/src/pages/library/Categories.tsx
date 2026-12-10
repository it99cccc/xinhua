/**
 * 方案分类与编码：四大类十三子类的树形展示，各子类对应的子方案类型、默认预算科目、核心产出指标与在用方案；
 * 适用的审批流程；主方案、子方案、单据、指标与参数的编码规则及现行示例（只读，由总公司统一维护）。
 */
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, Descriptions, Flex, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { flatOrgs, indicators } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import { OBJECT_CODES, UNDERTAKE } from '@/utils/labels';
import { DOC_NAME, DOC_PREFIX } from '@/utils/lc';
import { categoryRows, type CategoryRow } from '@/utils/libadmin';
import { condText, kindName, postText } from '@/utils/sysadmin';
import { PageHeader } from '@/components/common';
import { Kpi } from '@/components/lc';
import type { DocType } from '@/types/lifecycle';

const KindTag = ({ kind }: { kind: string }) => <Tag color={kind === '规则配置型' ? 'blue' : 'cyan'} style={{ marginInlineEnd: 0 }}>{kind}</Tag>;
const Code = ({ children }: { children: string }) => <Typography.Text code>{children}</Typography.Text>;
const segCols = [{ title: '编码段', dataIndex: 'seg', width: 140 }, { title: '含义', dataIndex: 'name', width: 200 }, { title: '取值规则', dataIndex: 'rule' }];

export default function Categories() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, visible, can } = useLC();
  const branches = flatOrgs.filter((o) => o.level === '总公司' || o.level === '分公司');
  const rows = useMemo(() => categoryRows(lc, visible), [lc, visible]);
  const subs = rows.flatMap((r) => r.children ?? []);
  const unmapped = subs.filter((s) => !s.mapped);
  const master = lc.masters.find((m) => m.code && !/试配|测试/.test(m.name)) ?? lc.masters.find((m) => m.code);
  const scheme = visible.find((s) => s.code && s.status !== 'archived');
  const custom = lc.indicators[0];
  const types = Object.keys(DOC_NAME) as DocType[];

  return (
    <div className="page">
      <PageHeader title="方案分类与编码" desc="方案按大类、子类两级分类，分类落在子方案上；子类决定默认预算科目与评价用的核心产出指标，并参与子方案编码。全公司统一，由总公司维护。" />
      <Tabs activeKey={sp.get('tab') ?? 'cat'} onChange={(k) => setSp(k === 'cat' ? {} : { tab: k }, { replace: true })} items={[
        {
          key: 'cat', label: `方案分类（${rows.length} 个大类、${subs.length} 个子类）`, children: <>
            <div className="kpi-grid">
              {rows.map((r) => <Kpi key={r.key} label={`${r.name}（${r.code}）`} value={r.schemes} unit="个子方案" hint={`${r.children!.length} 个子类；执行中 ${r.running} 个`} />)}
              <Kpi label="默认科目未建立财务对照" value={unmapped.length} unit="个子类" color={unmapped.length ? '#d97706' : undefined} hint="在参数中心的预算科目对照中维护" onClick={() => nav('/library/params?tab=s')} />
            </div>
            <Table<CategoryRow> size="middle" rowKey="key" dataSource={rows} pagination={false} expandable={{ defaultExpandAllRows: true }}
              columns={[
                { title: '分类名称', dataIndex: 'name', render: (v, r) => (r.children ? <b>{v}</b> : v) },
                { title: '分类编码', dataIndex: 'code', width: 100 },
                { title: '层级', dataIndex: 'level', width: 70 },
                { title: '常用类型', width: 110, render: (_v, r) => <KindTag kind={r.kind} /> },
                { title: '默认预算科目', width: 290, render: (_v, r) => (r.children ? <span className="muted">{r.children.length} 个子类</span> : <span>{r.subject ?? '—'}{r.subject && !r.mapped && <Tooltip title="该预算科目尚未建立与财务科目、成本中心的对照"><Tag color="warning" style={{ marginInlineStart: 6, marginInlineEnd: 0, cursor: 'pointer' }} onClick={() => nav('/library/params?tab=s')}>未建立对照</Tag></Tooltip>}</span>) },
                { title: '核心产出指标（评价用）', width: 190, render: (_v, r) => (r.children ? '' : r.output) },
                { title: '子方案数', dataIndex: 'schemes', width: 90, align: 'right', render: (v: number) => v || <span className="muted">—</span> },
                { title: '其中执行中', dataIndex: 'running', width: 100, align: 'right', render: (v: number) => v || <span className="muted">—</span> },
              ]} />
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginTop: 8 }}>子方案数按您的数据范围统计。核心产出指标用于方案评价的投产测算：金额类产出计算投产比，人数类产出计算单位投入。</Typography.Paragraph>
            <Card size="small" style={{ marginTop: 12 }} title="分类的作用">
              <Descriptions size="small" column={1} items={[
                { key: 'kind', label: '子方案类型', children: '类型是子方案自身的属性，在主方案页新增子方案时选择；上表所列为各子类的常用类型，同一子类下可以同时有规则配置型与台账登记型的子方案。' },
                { key: 'rule', label: <KindTag kind="规则配置型" />, children: '在方案配置中设置方案对象、指标口径、奖励项，系统按规则计算兑现清单；兑现时可对清单逐条调整并登记原因。' },
                { key: 'ledger', label: <KindTag kind="台账登记型" />, children: '只登记方案的基础信息和规则说明，不配置指标与奖励项；兑现时导入兑现清单完成兑现，业务推动类方案的清单须到保单。' },
                { key: 'subject', label: '默认预算科目', children: '新建子方案选择子类后自动带出，可在基本信息中调整；预算科目与财务科目、成本中心的对照在参数中心维护。' },
                { key: 'output', label: '核心产出指标', children: '方案评价时按子类取核心产出指标对比投入；同子类已评价方案的投产水平作为对标基准。' },
                { key: 'main', label: '主方案', children: '主方案不带方案分类，一个主方案下可以有不同子类的子方案。' },
              ]} />
            </Card>
          </>,
        },
        {
          key: 'flow', label: '适用审批流程', children: <>
            <Typography.Paragraph type="secondary">审批流程按单据类型配置，各方案子类使用同一套流程；环节按金额、发起机构层级等条件触发。{can('sys.manage') && <a onClick={() => nav('/system')}>前往系统管理维护</a>}</Typography.Paragraph>
            <Table size="middle" rowKey="t" pagination={false} dataSource={types.map((t) => ({ t }))}
              columns={[
                { title: '单据类型', width: 130, render: (_v, r) => <b>{DOC_NAME[r.t]}</b> },
                { title: '适用方案分类', width: 130, render: () => '全部子类' },
                { title: '流程环节', render: (_v, r) => <Flex gap={4} wrap align="center">{lc.settings.flows[r.t].filter((n) => !n.off).map((n, i) => <span key={n.id}>{i > 0 && <span className="muted" style={{ marginRight: 4 }}>→</span>}<Tooltip title={`${postText(n)}；${condText(n)}`}><Tag color={n.kind === 'file' ? 'purple' : n.cond ? 'gold' : 'blue'} style={{ marginInlineEnd: 0 }}>{n.name}{n.kind === 'file' ? `（${kindName(n)}）` : ''}{n.cond ? ` · ${condText(n)}` : ''}</Tag></Tooltip></span>)}</Flex> },
              ]} />
          </>,
        },
        {
          key: 'code', label: '编码规则', children: <>
            <Card size="small" title="主方案编码" style={{ marginBottom: 12 }}>
              <Typography.Paragraph>
                编码结构：<Code>ZF</Code> - <Code>机构代码</Code> - <Code>起始年月</Code> - <Code>两位流水号</Code>　　示例：<Code>{master?.code ?? 'ZF-HB-202601-01'}</Code>{master && <span className="muted">　{master.name}</span>}
              </Typography.Paragraph>
              <Table size="small" rowKey="seg" pagination={false} columns={segCols} dataSource={[
                { seg: 'ZF', name: '固定前缀', rule: '表示主方案' },
                { seg: '机构代码', name: '制定机构', rule: '取主方案制定机构的代码，如 HB（湖北分公司）、ZJ-LS（丽水中支）' },
                { seg: '起始年月', name: '方案期间起始年月', rule: '6 位数字，如 202601' },
                { seg: '流水号', name: '两位流水号', rule: '同一制定机构内按新建顺序递增' },
              ]} />
              <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0' }}>主方案编码在新建主方案时生成，生成后不再变化。</Typography.Paragraph>
            </Card>
            <Card size="small" title="子方案编码" style={{ marginBottom: 12 }}>
              <Typography.Paragraph>
                编码结构：<Code>对象类型</Code> - <Code>承接关系</Code> - <Code>子类编码</Code> - <Code>机构代码</Code> - <Code>四位流水号</Code>　　示例：<Code>{scheme?.code ?? '01-01-ZD-02-HB-0002'}</Code>{scheme && <span className="muted">　{scheme.basic.name}</span>}
              </Typography.Paragraph>
              <Table size="small" rowKey="seg" pagination={false} columns={segCols} dataSource={[
                { seg: '对象类型', name: '方案对象类型', rule: `${OBJECT_CODES.map((x) => `${x.value} ${x.label}`).join('；')}（对象类型为人员时，限定主管职级的为 02，其余为 01）` },
                { seg: '承接关系', name: '与上级方案的承接关系', rule: UNDERTAKE.map((x) => `${x.value} ${x.label}`).join('；') },
                { seg: '子类编码', name: '方案分类子类', rule: '见“方案分类”页签，如 ZD-02（组织发展 / 新人综合发展类）' },
                { seg: '机构代码', name: '所属分公司', rule: `取制定机构所属分公司（总公司本级取总公司）的代码，如 ${branches.slice(0, 4).map((o) => `${o.id} ${o.name}`).join('；')} 等 ${branches.length} 家` },
                { seg: '流水号', name: '四位流水号', rule: '前四段相同的子方案按提交立项顺序递增' },
              ]} />
              <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0' }}>
                子方案编码在提交立项时生成，草稿阶段不分配编码；编码生成后不再变化。方案变更沿用原编码，版本号加 1，历史版本可在方案档案中查看。
              </Typography.Paragraph>
            </Card>
            <Card size="small" title="单据编号" style={{ marginBottom: 12 }}>
              <Typography.Paragraph>编号结构：<Code>单据类型前缀</Code><Code>年月</Code><Code>四位流水号</Code>；创建单据时生成，退回或撤回后在原单上修改重新提交，沿用原编号。</Typography.Paragraph>
              <Table size="small" rowKey="t" pagination={false} dataSource={types.map((t) => ({ t }))} columns={[
                { title: '单据类型', width: 160, render: (_v, r) => DOC_NAME[r.t] },
                { title: '前缀', width: 90, render: (_v, r) => <Code>{DOC_PREFIX[r.t]}</Code> },
                { title: '现行示例', render: (_v, r) => { const d = lc.docs.find((x) => x.type === r.t); return d ? <span><Code>{d.no}</Code><span className="muted">　{d.title}</span></span> : <span className="muted">{`${DOC_PREFIX[r.t]}2026110001`}</span>; } },
              ]} />
            </Card>
            <Card size="small" title="指标与参数编码">
              <Table size="small" rowKey="k" pagination={false} columns={[{ title: '对象', dataIndex: 'k', width: 160 }, { title: '编码结构', dataIndex: 'rule' }, { title: '现行示例', dataIndex: 'eg', width: 320 }]} dataSource={[
                { k: '基础指标', rule: 'IDX- 加两位序号；公司级标准编码，由总公司统一分配，不复用', eg: `${indicators[0].id} ${indicators[0].name}` },
                { k: '自定义指标', rule: '归属层级代码（ZB 总部下发 / JG 本机构 / GR 个人）- 机构代码 - 四位流水号', eg: custom ? `${custom.code} ${custom.name}` : '—' },
                { k: '筛选项', rule: 'D04- 保单筛选、D05- 人员筛选，加两位序号', eg: 'D04-03 险种' },
                { k: '业务参数', rule: 'PA- 加两位序号', eg: `${lc.settings.params[0]?.id ?? 'PA-01'} ${lc.settings.params[0]?.name ?? ''}` },
              ]} />
            </Card>
          </>,
        },
      ]} />
    </div>
  );
}
