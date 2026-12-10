/**
 * 历史数据试算（独立页面，由一屏版“费用投入”进入）
 *
 * 选取一段历史业绩区间，按本方案当前规则对该区间的实际业务数据进行测算，结果作为预算依据。
 *  - 进入时带入当前全部规则；经办人只选历史业绩区间。
 *  - 登记试算后，在方案上记录所选区间与规则版本；之后规则再有改动，“费用投入”提示重新试算。
 *  - 试算调整：本方案的某个取值在历史期间对应什么（如产品曾用名），只影响试算，不改方案规则，随试算一并登记。
 *  - 发起人登记的试算随方案进入审批单；财务审核岗可在审批时使用本工具另行测算，不登记、不影响发起人的试算。
 *  - 选定区间后列出该区间内本机构同渠道的其他方案，可对照当时规则与本方案规则。
 *  - 试算结果取自历史业务数据。数据接入前，结果区只呈现结构，不生成数值。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs, { type Dayjs } from 'dayjs';
import { Alert, Button, Card, DatePicker, Descriptions, Empty, Flex, Input, Modal, Select, Space, Statistic, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { ArrowLeftOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useStore } from '@/store';
import { trialResult } from '@/utils/trialDemo';
import { yuan } from '@/utils/lc';
import { newId } from '@/components/ConditionBuilder';
import type { Scheme } from '@/types/scheme';
import { useScheme } from './SchemeShell';
import { useLC } from '@/store/lifecycle';
import { budgetText, ruleSentence } from '@/utils/describe';
import { participantSummary } from '@/utils/schemeReview';
import { ruleKeyOf } from '@/utils/onePage';

const ADJUST_FIELDS = ['产品', '险种', '机构', '职级'];
type Basis = NonNullable<Scheme['trialBasis']>;
type Adjustment = NonNullable<Basis['adjustments']>[number];

export default function TrialPage() {
  const { scheme, issues, update, readonly } = useScheme();
  const { today, user } = useLC();
  const { schemes } = useStore();
  const nav = useNavigate();
  const back = () => nav(`/schemes/${scheme.id}/one?from=basic&focus=basic-budget`);
  const { periodStart, periodEnd } = scheme.basic;
  const recorded = scheme.trialBasis;
  /** 财务审核岗：审批时可使用试算工具，结果不登记 */
  const toolOnly = readonly && user.role === 'finance';
  const canUse = !readonly || toolOnly;
  const [localRun, setLocalRun] = useState<Basis>();
  const saved = toolOnly ? localRun ?? recorded : recorded;
  const [adjust, setAdjust] = useState<Adjustment[]>(() => structuredClone(recorded?.adjustments ?? []));
  const [compare, setCompare] = useState<Scheme>();
  const lastYear: [Dayjs, Dayjs] | null = periodStart && periodEnd ? [dayjs(periodStart).subtract(1, 'year'), dayjs(periodEnd).subtract(1, 'year')] : null;
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(saved ? [dayjs(saved.start), dayjs(saved.end)] : lastYear);
  const errors = issues.filter((issue) => issue.level === 'error').length;
  const summary = participantSummary(scheme);
  const stale = !!saved && saved.ruleKey !== ruleKeyOf(scheme);
  const previousSpan = (): [Dayjs, Dayjs] | null => {
    if (!periodStart || !periodEnd) return null;
    const days = dayjs(periodEnd).diff(dayjs(periodStart), 'day') + 1;
    return [dayjs(periodStart).subtract(days, 'day'), dayjs(periodStart).subtract(1, 'day')];
  };
  const run = () => {
    if (!range || !canUse) return;
    const adjustments = adjust.filter((item) => item.current.trim() && item.history.trim());
    const basis = (target: Scheme): Basis => ({ start: range[0].format('YYYY-MM-DD'), end: range[1].format('YYYY-MM-DD'), at: today, ruleKey: ruleKeyOf(target), ...(adjustments.length ? { adjustments } : {}) });
    if (toolOnly) setLocalRun(basis(scheme));
    else update((draft) => { draft.trialBasis = basis(draft); });
  };
  const editAdjust = (id: string, patch: Partial<Adjustment>) => setAdjust((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  /** 所选区间内本机构同渠道的其他方案 */
  const peers = !range ? [] : schemes.filter((other) => other.id !== scheme.id && other.basic.channel === scheme.basic.channel && other.basic.orgId === scheme.basic.orgId
    && !!other.basic.periodStart && !!other.basic.periodEnd
    && other.basic.periodStart <= range[1].format('YYYY-MM-DD') && other.basic.periodEnd >= range[0].format('YYYY-MM-DD'));
  const result = saved ? trialResult(scheme, saved) : undefined;
  const pctText = (v: number) => `${(v * 100).toFixed(2)}%`;

  return (
    <div className="trial-page">
      <Flex justify="space-between" align="flex-start" wrap gap={12} style={{ marginBottom: 16 }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>历史数据试算</Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>选取一段历史业绩区间，按本方案当前规则对该区间的实际业务数据进行测算，结果作为预算金额的依据。</Typography.Text>
        </div>
        <Button icon={<ArrowLeftOutlined />} onClick={back}>返回方案配置</Button>
      </Flex>

      {toolOnly && <Alert type="info" showIcon style={{ marginBottom: 12 }} title="财务审核使用" description="可更换历史业绩区间和试算调整另行测算，用于核对预算。本次测算不登记，不影响发起人随方案提交的试算。" />}
      {errors > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`方案规则还有 ${errors} 项必须处理`}
        description="试算按当前已配置的规则进行。补齐后请重新试算，以保证结果完整。" />}

      <div className="trial-grid">
        <div>
          <Card size="small" title="试算设置" style={{ marginBottom: 12 }}>
            <div className="field-label">历史业绩区间</div>
            <DatePicker.RangePicker aria-label="历史业绩区间" style={{ width: '100%' }} disabled={!canUse} value={range}
              disabledDate={(date) => date.format('YYYY-MM-DD') >= today}
              onChange={(value) => setRange(value?.[0] && value[1] ? [value[0], value[1]] : null)} />
            {canUse && <Space wrap size={6} style={{ marginTop: 8 }}>
              <Button size="small" disabled={!lastYear} onClick={() => setRange(lastYear)}>上年同期</Button>
              <Button size="small" disabled={!previousSpan()} onClick={() => setRange(previousSpan())}>方案开始前的等长区间</Button>
            </Space>}
            <Descriptions size="small" column={1} style={{ marginTop: 14 }} items={[
              { key: 'object', label: '试算对象', children: summary[0][1] },
              { key: 'org', label: '机构范围', children: summary[1][1] },
              { key: 'cond', label: '参与条件', children: summary[3][1] },
              { key: 'budget', label: '当前预算金额', children: budgetText(scheme.basic) },
            ]} />
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 12px' }}>对象、机构范围与规则沿用方案当前配置，需要调整请返回方案配置修改。</Typography.Paragraph>
            <Button type="primary" block disabled={!canUse || !range} onClick={run}>{saved ? '按所选区间重新试算' : '开始试算'}</Button>
          </Card>

          <Card size="small" title="试算调整" style={{ marginBottom: 12 }}
            extra={canUse && <Button size="small" icon={<PlusOutlined />} onClick={() => setAdjust((list) => [...list, { id: newId('ta'), field: ADJUST_FIELDS[0], current: '', history: '' }])}>添加</Button>}>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: adjust.length ? 8 : 0 }}>
              本方案的取值在历史期间名称不同时在此对应，例如产品在历史期间使用的是另一个名称。只影响试算取数，不改变方案规则。
            </Typography.Paragraph>
            {adjust.map((item) => (
              <Flex key={item.id} gap={6} align="center" wrap style={{ marginBottom: 8 }}>
                <Select aria-label="调整项" size="small" disabled={!canUse} style={{ width: 76, flex: 'none' }} value={item.field} options={ADJUST_FIELDS.map((value) => ({ value, label: value }))} onChange={(field) => editAdjust(item.id, { field })} />
                <Input aria-label="本方案取值" size="small" disabled={!canUse} placeholder="本方案取值" style={{ flex: 1, minWidth: 120 }} value={item.current} onChange={(event) => editAdjust(item.id, { current: event.target.value })} />
                <span style={{ flex: 'none', color: '#6b7280' }}>历史对应</span>
                <Input aria-label="历史期间对应取值" size="small" disabled={!canUse} placeholder="历史期间的名称" style={{ flex: 1, minWidth: 120 }} value={item.history} onChange={(event) => editAdjust(item.id, { history: event.target.value })} />
                {canUse && <Button size="small" type="text" aria-label="删除试算调整" icon={<DeleteOutlined />} onClick={() => setAdjust((list) => list.filter((x) => x.id !== item.id))} />}
              </Flex>
            ))}
          </Card>

          <Card size="small" title={`所选区间内本机构的同渠道方案（${peers.length}）`} style={{ marginBottom: 12 }}>
            {!peers.length && <Typography.Text type="secondary">{range ? '所选区间内没有本机构同渠道的其他方案。' : '选择历史业绩区间后列出。'}</Typography.Text>}
            {peers.map((other) => (
              <Flex key={other.id} gap={8} align="center" wrap style={{ marginBottom: 6 }}>
                <span style={{ flex: 1, minWidth: 0 }}><b>{other.basic.name || '未命名方案'}</b>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5, marginLeft: 8 }}>{other.basic.periodStart} 至 {other.basic.periodEnd}</Typography.Text></span>
                <Button size="small" onClick={() => setCompare(other)}>对照规则</Button>
                <Button size="small" type="link" style={{ padding: 0 }} onClick={() => nav(`/schemes/${other.id}/review`)}>查看方案</Button>
              </Flex>
            ))}
          </Card>

          <Card size="small" title={`本次试算所用规则（${scheme.rewards.length} 个奖励项）`}>
            {!scheme.rewards.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未设置奖励项" />}
            {scheme.rewards.map((reward, index) => (
              <div key={reward.id} style={{ marginBottom: 10 }}>
                <b>{index + 1}. {reward.name}</b>
                <div className="narr-line">{ruleSentence(reward, scheme)}</div>
              </div>
            ))}
          </Card>
        </div>

        <div>
          {!saved ? <Card size="small"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择历史业绩区间后开始试算" /></Card> : <>
            <Alert type="info" showIcon style={{ marginBottom: 12 }}
              title={`${toolOnly && localRun ? '本次测算区间' : '已登记试算区间'} ${saved.start} 至 ${saved.end}`}
              description={`按本方案规则对该区间的历史业务数据测算，登记于 ${saved.at}。`}
              action={stale ? <Tag color="orange" variant="filled">规则已变更，建议重新试算</Tag> : <Tag variant="filled">与当前规则一致</Tag>} />
            {!!saved.adjustments?.length && <Card size="small" title="本次试算采用的调整" style={{ marginBottom: 12 }}>
              {saved.adjustments.map((item) => <div key={item.id} className="narr-line">{item.field}：「{item.current}」按历史期间的「{item.history}」取数</div>)}
            </Card>}
            {result && <>
            <Card size="small" title="结果概览" style={{ marginBottom: 12 }}>
              <Flex gap={40} wrap>
                <Statistic title="区间内参与对象数" value={result.participants} />
                <Statistic title="预计获奖对象数" value={result.winners} />
                <Statistic title="预计投入合计（元）" value={yuan(result.total)} />
                <Statistic title="费用率" value={pctText(result.rate)} />
                <Statistic title="与当前预算的差额（元）" value={result.budgetGap == null ? '未填写预算' : `${result.budgetGap > 0 ? '+' : result.budgetGap < 0 ? '−' : ''}${yuan(Math.abs(result.budgetGap))}`}
                  styles={{ content: { color: result.budgetGap != null && result.budgetGap > 0 ? '#dc2626' : undefined } }} />
              </Flex>
              {result.adjustGain > 0 && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '10px 0 0' }}>其中 {yuan(result.adjustGain)} 元来自试算调整后取到的历史业绩；不做调整时预计投入为 {yuan(result.total - result.adjustGain)} 元。</Typography.Paragraph>}
            </Card>
            <Card size="small" style={{ marginBottom: 12 }}>
              <Tabs items={[
                { key: 'reward', label: '按奖励项', children: (
                  <Table size="small" rowKey="id" pagination={false} dataSource={result.rewards}
                    columns={[
                      { title: '奖励项', dataIndex: 'name' },
                      { title: '预计获奖对象数', width: 150, align: 'right', dataIndex: 'winners' },
                      { title: '预计金额（元）', width: 150, align: 'right', render: (_v, row) => yuan(row.amount) },
                      { title: '占比', width: 100, align: 'right', render: (_v, row) => pctText(row.share) },
                    ]} />
                ) },
                { key: 'org', label: '按机构', children: (
                  <Table size="small" rowKey="org" pagination={false} dataSource={result.orgs}
                    columns={[
                      { title: '机构', dataIndex: 'org' },
                      { title: '参与对象数', align: 'right', dataIndex: 'participants' },
                      { title: '预计获奖对象数', align: 'right', dataIndex: 'winners' },
                      { title: '预计金额（元）', align: 'right', render: (_v, row) => yuan(row.amount) },
                      { title: '区间保费（元）', align: 'right', render: (_v, row) => yuan(row.premium) },
                      { title: '费用率', align: 'right', render: (_v, row) => pctText(row.rate) },
                    ]} />
                ) },
                { key: 'detail', label: '对象明细', children: (
                  <Table size="small" rowKey="id" pagination={{ pageSize: 10, size: 'small', hideOnSinglePage: true }} dataSource={result.details}
                    footer={() => <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>展示金额最高的 {result.details.length} 个对象，共 {result.winners} 个获奖对象。</Typography.Text>}
                    columns={[
                      { title: '工号', dataIndex: 'agentCode', width: 120 }, { title: '名称', dataIndex: 'name', width: 110 }, { title: '机构', dataIndex: 'org' },
                      { title: '奖励项', dataIndex: 'reward' },
                      { title: '指标取值', align: 'right', render: (_v, row) => row.measure.toLocaleString() },
                      { title: '预计奖励（元）', align: 'right', render: (_v, row) => yuan(row.amount) },
                    ]} />
                ) },
              ]} />
            </Card>
            <Flex justify="flex-end" gap={8}>
              {!readonly && <Tooltip title="把预计投入合计写入本方案的预算金额">
                <Button type="primary" disabled={scheme.basic.budgetAmount === result.total} onClick={() => update((draft) => { draft.basic.budgetAmount = result.total; })}>{scheme.basic.budgetAmount === result.total ? '已采用为预算金额' : '采用为预算金额'}</Button>
              </Tooltip>}
              <Button onClick={back}>返回方案配置</Button>
            </Flex>
            </>}
          </>}
        </div>
      </div>
      <Modal title="规则对照" open={!!compare} width={980} footer={<Button onClick={() => setCompare(undefined)}>关闭</Button>} onCancel={() => setCompare(undefined)} destroyOnHidden>
        {compare && <div className="trial-compare">
          {[compare, scheme].map((item, index) => (
            <div key={item.id}>
              <div className="trial-compare-head">{index ? '本方案' : '所选区间内的方案'} · {item.basic.name || '未命名方案'}
                <Typography.Text type="secondary" style={{ fontSize: 12.5, fontWeight: 400, marginLeft: 8 }}>{item.basic.periodStart} 至 {item.basic.periodEnd} · 预算 {budgetText(item.basic)}</Typography.Text></div>
              {!item.rewards.length && <Typography.Text type="secondary">未设置奖励项</Typography.Text>}
              {item.rewards.map((reward, k) => <div key={reward.id} style={{ marginBottom: 10 }}><b>{k + 1}. {reward.name}</b><div className="narr-line">{ruleSentence(reward, item)}</div></div>)}
            </div>
          ))}
        </div>}
      </Modal>
    </div>
  );
}
