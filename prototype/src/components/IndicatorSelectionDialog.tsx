import { useState, type ReactNode } from 'react';
import { Button, Flex, Input, Modal, Segmented, Space, Table, Tabs, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import type { CustomIndicator, Indicator, IndicatorLevel } from '@/types/scheme';
import { baseSearchAliases, indicatorCategories, type CommonIndicator } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import { commonMatches, defText, isComposite } from '@/utils/indicatorLib';
import { channelDisplayName } from '@/utils/labels';
import { CommonPickTable, presetSummary } from './CommonIndicatorKit';
import { DefView, LevelTag } from './IndicatorDefinition';

type Tab = 'common' | 'all' | IndicatorLevel | 'base';
interface SelectionProps {
  open: boolean;
  title: string;
  initialSearch?: string;
  scopeHint?: string;
  zIndex?: number;
  common: CommonIndicator[];
  custom: CustomIndicator[];
  base: Indicator[];
  commonAction: (item: CommonIndicator) => ReactNode;
  customAction: (item: CustomIndicator) => ReactNode;
  baseAction: (item: Indicator) => ReactNode;
  wideActions?: boolean;
  footerAction?: ReactNode;
  onClose: () => void;
}

/** 使用位置决定可见指标及选中后的操作；分类、搜索、口径详情共用同一窗口。 */
export function IndicatorSelectionDialog(props: SelectionProps) {
  const { lc } = useLC();
  const [tab, setTab] = useState<Tab>('common');
  const [kw, setKw] = useState(props.initialSearch ?? '');
  const key = kw.trim().toLowerCase();
  const contains = (...fields: string[]) => fields.some(field => field.toLowerCase().includes(key));
  const definition = (i: CustomIndicator) => defText(i.def, lc.indicators, i.paramRefs);
  /** 指标分类（指标库 11 类）：常用指标、基础指标按分类切换；搜索时在全部分类中查找 */
  const [cat, setCat] = useState('all');
  const catSource: { category: string }[] = tab === 'common' ? props.common : tab === 'base' ? props.base : [];
  const catCounts = indicatorCategories.map(c => ({ c, n: catSource.filter(i => i.category === c).length })).filter(x => x.n > 0);
  const showCats = !key && catCounts.length > 1;
  const activeCat = showCats && catCounts.some(x => x.c === cat) ? cat : 'all';
  const inCat = (i: { category: string }) => activeCat === 'all' || i.category === activeCat;
  const common = key ? props.common.filter(c => commonMatches(c, key) || contains(c.definition, c.combo || '', presetSummary(c))) : props.common.filter(inCat);
  const custom = props.custom.filter(i => key ? contains(i.name, i.code, i.id, definition(i)) : tab === 'all' || i.level === tab)
    .sort((a, b) => ['hq', 'org', 'mine'].indexOf(a.level) - ['hq', 'org', 'mine'].indexOf(b.level));
  const base = key ? props.base.filter(i => contains(i.name, i.id, i.definition, baseSearchAliases(i))) : props.base.filter(inCat);
  const count = (level: IndicatorLevel) => props.custom.filter(i => i.level === level).length;
  const resultCount = common.length + custom.length + base.length;
  const multiSource = !!key && [common, custom, base].filter(list => list.length).length > 1;
  const pageSize = multiSource ? 5 : 8;
  const actionWidth = props.wideActions ? 136 : 120;

  return <Modal open={props.open} title={props.title} onCancel={props.onClose} width={1040} zIndex={props.zIndex ?? 1100} destroyOnHidden
    footer={<Flex justify={props.footerAction ? 'space-between' : 'flex-end'} gap={12} align="center">
      {props.footerAction}<Button onClick={props.onClose}>关闭</Button>
    </Flex>}>
    <Flex gap={12} wrap align="center" style={{ marginBottom: 10 }}>
      <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
        <Segmented aria-label="指标来源" value={tab} onChange={setTab} options={[
          { value: 'common', label: `常用指标（${props.common.length}）` }, { value: 'all', label: `自定义指标（${props.custom.length}）` },
          { value: 'hq', label: `总部下发（${count('hq')}）` }, { value: 'org', label: `本机构（${count('org')}）` },
          { value: 'mine', label: `我的（${count('mine')}）` }, { value: 'base', label: '基础指标' },
        ]} />
      </div>
      <Input aria-label="搜索指标" prefix={<SearchOutlined />} placeholder="名称、编码、别称、口径" style={{ width: 240, maxWidth: '100%' }}
        value={kw} onChange={e => setKw(e.target.value)} allowClear />
    </Flex>
    {showCats && <Tabs size="small" aria-label="指标分类" activeKey={activeCat} onChange={setCat} tabBarGutter={18} style={{ marginBottom: 4 }}
      items={[{ key: 'all', label: `全部（${catSource.length}）` }, ...catCounts.map(({ c, n }) => ({ key: c, label: `${c}（${n}）` }))]} />}
    {props.scopeHint && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>{props.scopeHint}</Typography.Paragraph>}
    {key && <Typography.Paragraph type="secondary" role="status" style={{ fontSize: 12.5, marginBottom: 8 }}>
      {resultCount ? `已在全部指标中查找“${kw.trim()}”：常用指标 ${common.length} 项，自定义指标 ${custom.length} 项，基础指标 ${base.length} 项。`
        : `可选指标中没有与“${kw.trim()}”相符的结果，可尝试名称、编码或别称。`}
    </Typography.Paragraph>}
    {multiSource && common.length > 0 && <div className="sub-title">常用指标</div>}
    {(key ? common.length > 0 : tab === 'common') && <CommonPickTable list={common} pageSize={pageSize} actionWidth={actionWidth} renderAction={props.commonAction} />}
    {multiSource && custom.length > 0 && <div className="sub-title">自定义指标</div>}
    {(key ? custom.length > 0 : tab !== 'common' && tab !== 'base') && <Table size="small" rowKey="id" dataSource={custom}
      pagination={{ pageSize, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的自定义指标' }}
      expandable={{ expandedRowRender: i => <DefView def={i.def} paramRefs={i.paramRefs} compact /> }}
      columns={[
        { title: '指标', width: 330, render: (_v, i) => <div><Typography.Text strong>{i.name}</Typography.Text>
          <div><Space size={4} wrap><LevelTag level={i.level} />
            {i.def.source.countOf ? <Tag color="cyan" variant="filled">达标统计</Tag> : isComposite(i.def) && <Tag color="purple" variant="filled">复合</Tag>}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{i.code} · v{i.version}{i.def.unitLabel && ` · ${i.def.unitLabel}`}{i.channel && ` · ${channelDisplayName(i.channel)}`}</Typography.Text>
          </Space></div></div> },
        { title: '口径', render: (_v, i) => <Typography.Paragraph style={{ fontSize: 12.5, margin: 0 }} ellipsis={{ rows: 2, tooltip: true }}>{definition(i)}</Typography.Paragraph> },
        { title: '', width: actionWidth, render: (_v, i) => props.customAction(i) },
      ]} />}
    {multiSource && base.length > 0 && <div className="sub-title">基础指标</div>}
    {(key ? base.length > 0 : tab === 'base') && <Table size="small" rowKey="id" dataSource={base}
      pagination={{ pageSize, showSizeChanger: false, hideOnSinglePage: true }} locale={{ emptyText: '没有符合条件的基础指标' }}
      columns={[
        { title: '基础指标', width: 200, render: (_v, i) => <div><Typography.Text strong>{i.name}</Typography.Text>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{i.id} · {i.category} · {i.unit}</Typography.Text></div></div> },
        { title: '定义', dataIndex: 'definition', render: (v: string) => <Typography.Paragraph style={{ fontSize: 12.5, margin: 0 }} ellipsis={{ rows: 2, tooltip: true }}>{v}</Typography.Paragraph> },
        { title: '', width: actionWidth, render: (_v, i) => props.baseAction(i) },
      ]} />}
  </Modal>;
}
