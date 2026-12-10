/**
 * 通用小组件：数据状态标签、方案状态标签、区块卡片、参数输入（支持分机构设值）
 */
import { useState, type ReactNode } from 'react';
import { useOutletContext } from 'react-router-dom';
import { App, Button, Card, Flex, InputNumber, Modal, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { DownOutlined, RightOutlined, ApartmentOutlined } from '@ant-design/icons';
import type { DataStatus, ParamValue, Scheme, SchemeStatus } from '@/types/scheme';
import { orgName } from '@/mock/library';
import { parameterOrgIds, resolveOrgParameter } from '@/utils/orgParameter';
import { DATA_STATUS } from '@/utils/labels';
import { SCHEME_STATUS_TEXT } from '@/utils/describe';

/* ---------- 数据可得性（文案见 utils/labels.ts DATA_STATUS） ---------- */
export const dataStatusMeta = Object.fromEntries(DATA_STATUS.map((d) => [d.value, { text: d.label, color: d.color, tip: d.tip ?? '' }])) as Record<DataStatus, { text: string; color: string; tip: string }>;

export function DataStatusTag({ status }: { status: DataStatus }) {
  const m = dataStatusMeta[status];
  return <Tooltip title={m.tip}><Tag color={m.color} style={{ marginInlineEnd: 0 }}>{m.text}</Tag></Tooltip>;
}

/* ---------- 方案状态 ---------- */
const statusColor: Record<SchemeStatus, string> = {
  draft: 'default', reviewing: 'processing', approved: 'success', running: 'cyan', settling: 'blue', terminated: 'red', settled: 'purple', evaluated: 'geekblue', archived: 'default',
};
export const schemeStatusMeta = Object.fromEntries((Object.keys(statusColor) as SchemeStatus[]).map((k) => [k, { text: SCHEME_STATUS_TEXT[k], color: statusColor[k] }])) as Record<SchemeStatus, { text: string; color: string }>;
export const SchemeStatusTag = ({ status }: { status: SchemeStatus }) => <Tag color={schemeStatusMeta[status].color}>{schemeStatusMeta[status].text}</Tag>;

/* ---------- 区块卡片：序号、标题、校验状态、折叠摘要 ---------- */
export function SectionCard(props: {
  no?: string; title: string; question?: string; summary?: ReactNode; extra?: ReactNode;
  defaultOpen?: boolean; status?: 'ok' | 'error' | 'warn' | 'none'; children: ReactNode; id?: string;
}) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  const dot = { ok: '#52c41a', error: '#ff4d4f', warn: '#faad14', none: '#d9d9d9' }[props.status ?? 'none'];
  return (
    <Card
      id={props.id}
      size="small"
      style={{ marginBottom: 12 }}
      styles={{ header: { cursor: 'pointer' }, body: { display: open ? 'block' : 'none' } }}
      title={
        <button type="button" aria-expanded={open} aria-label={props.title}
          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, background: 'transparent', padding: '3px 0', textAlign: 'left', font: 'inherit', cursor: 'pointer' }}
          onClick={() => setOpen(!open)}>
          {open ? <DownOutlined style={{ fontSize: 11, color: '#999' }} /> : <RightOutlined style={{ fontSize: 11, color: '#999' }} />}
          {props.no && <span className="sec-no" style={{ borderColor: dot, color: dot === '#d9d9d9' ? '#666' : dot }}>{props.no}</span>}
          <span style={{ fontWeight: 600 }}>{props.title}</span>
          {props.question && <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 13 }}>{props.question}</Typography.Text>}
          {!open && props.summary && <Typography.Text ellipsis style={{ fontWeight: 400, fontSize: 13, color: '#555', flex: 1, minWidth: 0 }}>｜{props.summary}</Typography.Text>}
        </button>
      }
      extra={<span onClick={(e) => e.stopPropagation()}>{props.extra}</span>}
    >
      {props.children}
    </Card>
  );
}

/* ---------- 参数输入：单值 / 分机构设值 ---------- */
export function ParamInput(props: {
  value: ParamValue; onChange: (v: ParamValue) => void; unit?: string; percent?: boolean; width?: number;
  orgIds?: string[]; allowByOrg?: boolean; placeholder?: string;
}) {
  const { modal } = App.useApp();
  const { value, onChange, unit, percent, width = 140, allowByOrg = true } = props;
  const [open, setOpen] = useState(false);
  const scheme = useOutletContext<{ scheme: Scheme } | null>()?.scheme;
  const orgs = props.orgIds ?? parameterOrgIds(scheme);

  const toDisplay = (v: number | null) => (v == null ? null : percent ? +(v * 100).toFixed(4) : v);
  const fromDisplay = (v: number | null) => (v == null ? null : percent ? +(v / 100).toFixed(6) : v);

  if (value.kind === 'byOrg') {
    const filled = value.rows.filter((r) => resolveOrgParameter(value, r.orgId).value != null).length;
    return (
      <Space size={4}>
        <Button size="small" icon={<ApartmentOutlined />} onClick={() => setOpen(true)}>分机构设值 {filled}/{value.rows.length}</Button>
        <Button size="small" type="link" onClick={() => modal.confirm({ title: '改为统一设值', content: '已填写的分机构专属取值将被移除。', okText: '改为统一', cancelText: '保留分机构',
          onOk: () => onChange({ kind: 'single', value: value.defaultValue ?? null }) })}>改为统一设值</Button>
        <OrgValueModal open={open} onClose={() => setOpen(false)} orgIds={orgs} value={value} onChange={onChange} unit={unit} percent={percent} />
      </Space>
    );
  }
  return (
    <Space.Compact>
      <InputNumber
        style={{ width }}
        value={toDisplay(value.value)}
        placeholder={props.placeholder ?? '请输入'}
        onChange={(v) => onChange({ kind: 'single', value: fromDisplay(v as number | null) })}
        suffix={percent ? '%' : unit}
      />
      {allowByOrg && orgs.length > 0 && (
        <Tooltip title="分机构设值（如目标、名额、费用标准）">
          <Button aria-label="分机构设值" icon={<ApartmentOutlined />} onClick={() => {
            onChange({ kind: 'byOrg', defaultValue: value.value, rows: orgs.map((id) => ({ orgId: id, value: null, mode: 'default' as const })) });
            setOpen(true);
          }} />
        </Tooltip>
      )}
    </Space.Compact>
  );
}

function OrgValueModal(props: { orgIds: string[]; open: boolean; onClose: () => void; value: Extract<ParamValue, { kind: 'byOrg' }>; onChange: (v: ParamValue) => void; unit?: string; percent?: boolean }) {
  const { value, onChange } = props;
  const display = (v: number | null | undefined) => v == null ? null : props.percent ? +(v * 100).toFixed(4) : v;
  const stored = (v: number | null) => v == null ? null : props.percent ? +(v / 100).toFixed(6) : v;
  const unit = props.percent ? '%' : props.unit;
  const rows = [...new Set([...value.rows.map(row => row.orgId), ...props.orgIds])].map(id =>
    value.rows.find(row => row.orgId === id) ?? { orgId: id, value: null, mode: 'default' as const });
  const changeRow = (id: string, next: typeof rows[number]) => onChange({ ...value,
    rows: rows.map(row => row.orgId === id ? next : row) });
  const missing = rows.some(row => resolveOrgParameter(value, row.orgId).value == null);
  return (
    <Modal title="分机构设值" open={props.open} onCancel={props.onClose} onOk={props.onClose} width={620} okText="完成" cancelButtonProps={{ style: { display: 'none' } }}>
      <Space style={{ marginBottom: 12 }}>
        <Typography.Text>其他机构默认值</Typography.Text>
        <InputNumber aria-label="其他机构默认值" value={display(value.defaultValue)} suffix={unit} placeholder="请输入" onChange={v => onChange({ ...value, defaultValue: stored(v) })} />
      </Space>
      <Table
        size="small" pagination={false} rowKey="orgId" dataSource={rows} scroll={{ y: 360 }}
        columns={[
          { title: '机构', dataIndex: 'orgId', render: (id: string) => orgName(id) },
          { title: '取值方式', width: 135, render: (_, row) => <Select aria-label={orgName(row.orgId) + '取值方式'}
            size="small" value={row.mode ?? 'own'} options={[{ value: 'default', label: '沿用默认值' }, { value: 'own', label: '专属值' }]}
            onChange={mode => changeRow(row.orgId, mode === 'default' ? { orgId: row.orgId, value: null, mode }
              : { orgId: row.orgId, value: value.defaultValue ?? null })} /> },
          {
            title: `取值${unit ? `（${unit}）` : ''}`, dataIndex: 'value', width: 180,
            render: (v: number | null, row) => row.mode === 'default'
              ? <Typography.Text type={value.defaultValue == null ? 'warning' : 'secondary'}>{value.defaultValue == null ? '默认值待填' : `${display(value.defaultValue)}${unit ?? ''}`}</Typography.Text>
              : (
              <InputNumber aria-label={orgName(row.orgId) + '取值'} size="small" style={{ width: 150 }} value={display(v)} suffix={unit} placeholder="请输入"
                onChange={(nv) => changeRow(row.orgId, { orgId: row.orgId, value: stored(nv) })} />
            ),
          },
        ]}
        summary={props.percent ? undefined : () => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
            <Table.Summary.Cell index={1}>{missing ? '待补齐' : rows.reduce((a, r) => a + (resolveOrgParameter(value, r.orgId).value ?? 0), 0).toLocaleString()}</Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
    </Modal>
  );
}

/** 页面标题区 */
export function PageHeader(props: { title: ReactNode; desc?: ReactNode; extra?: ReactNode }) {
  return (
    <Flex justify="space-between" align="flex-start" style={{ marginBottom: 16 }}>
      <div>
        <Typography.Title level={4} style={{ margin: 0 }}>{props.title}</Typography.Title>
        {props.desc && <Typography.Text type="secondary" style={{ fontSize: 13 }}>{props.desc}</Typography.Text>}
      </div>
      <Space>{props.extra}</Space>
    </Flex>
  );
}
