/**
 * 指标中心 · 自定义指标
 *
 * 在基础指标或常用指标上叠加筛选项、折算与去重，组合成可直接引用的指标；指标库的常用指标口径不合用时在此调整后另存。
 *  - 归属：我的（仅本人可用）/ 本机构（本机构人员可用）/ 总部下发（全辖可用，须经复核后下发）
 *  - 版本：已启用的指标修改口径或名称时生成新版本；方案锁定引用时的版本，由经办人决定是否更新
 *  - 状态：停用后不能被新方案引用，已引用的方案不受影响；已被引用的指标不能删除
 * 总部下发指标对机构只读，需要调整时“复制并调整”建立本机构或个人指标。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Descriptions, Drawer, Empty, Flex, Form, Input, Modal, Popconfirm, Tooltip, Segmented, Select, Space, Table, Tag, Timeline, Typography } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { CustomIndicator, IndicatorLevel } from '@/types/scheme';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DataStatusTag, PageHeader, SchemeStatusTag } from '@/components/common';
import { DefView, IndicatorBuilder, LevelTag, StatusTag, type BuilderSeed } from '@/components/IndicatorKit';
import { commonById, indicators, orgName } from '@/mock/library';
import { USERS } from '@/mock/users';
import {
  hasRetiredBasis, LEVEL_TEXT, canEdit, canReview, commonDef, defText, hqTwinOf, levelChoices, removeIndicator, reviewIndicator, submitIndicator, toggleIndicator, usageOf, visibleTo, formulaDependents,
} from '@/utils/indicatorLib';

const ORDER: Record<IndicatorLevel, number> = { hq: 0, org: 1, mine: 2 };
type Scope = 'all' | 'hq' | 'org' | 'mine' | 'review';
const CATS = ['全部', ...Array.from(new Set(indicators.map((i) => i.category)))];
const userName = (id: string) => { const u = USERS.find((x) => x.id === id); return u ? `${u.name}（${u.dept}）` : id; };

export default function CustomIndicators() {
  const { lc, user, can } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const nav = useNavigate();
  const [scope, setScope] = useState<Scope>('all');
  const [cat, setCat] = useState('全部');
  const [kw, setKw] = useState('');
  const [status, setStatus] = useState<string>();
  const [openId, setOpenId] = useState<string | null>(null);
  const [builder, setBuilder] = useState<{ edit?: CustomIndicator; seed?: BuilderSeed } | null>(null);
  const [reject, setReject] = useState<CustomIndicator | null>(null);
  const [rejectForm] = Form.useForm();
  /** 从常用指标页进入：以该常用指标的口径为基础打开构建界面 */
  const [sp, setSp] = useSearchParams();
  const fromCommon = sp.get('common');
  useEffect(() => {
    const c = commonById(fromCommon ?? undefined);
    if (!fromCommon) return;
    if (c && can('ind.build')) setBuilder({ seed: { def: commonDef(c, user.channel) } });
    setSp({}, { replace: true });
  }, [fromCommon]); // eslint-disable-line react-hooks/exhaustive-deps

  const lib = lc.indicators;
  const visible = useMemo(() => lib.filter((x) => visibleTo(x, user)), [lib, user]);
  const reviewing = visible.filter((x) => x.status === 'reviewing');
  const baseOf = (ci: CustomIndicator) => indicators.find((i) => i.id === ci.def.source.indicatorId);
  const list = visible.filter((x) => (scope === 'all' || (scope === 'review' ? x.status === 'reviewing' : x.level === scope))
    && (!status || x.status === status)
    && (cat === '全部' || baseOf(x)?.category.startsWith(cat))
    && (!kw || x.name.includes(kw) || x.code.includes(kw) || (baseOf(x)?.name ?? '').includes(kw) || defText(x.def, lib, x.paramRefs).includes(kw)))
    .sort((a, b) => ORDER[a.level] - ORDER[b.level] || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.name.localeCompare(b.name, 'zh')));
  const count = (s: Scope) => visible.filter((x) => (s === 'all' ? true : s === 'review' ? x.status === 'reviewing' : x.level === s)).length;
  const open = openId ? lib.find((x) => x.id === openId) : undefined;
  const uses = open ? usageOf(schemes, open.id) : [];
  const editable = open ? canEdit(lc, open, user) : false;
  const levels = levelChoices(lc, user);
  const copyLevels = levels.filter((l) => l !== 'hq');
  const twin = open ? hqTwinOf(lib, open) : undefined;
  const paramUsers = open ? lib.filter((x) => Object.values(x.paramRefs ?? {}).includes(open.id)) : [];

  const formulaUsers = open ? formulaDependents(lib, schemes, open.id) : { indicators: [], schemes: [] };
  const referencedByFormula = formulaUsers.indicators.length > 0 || formulaUsers.schemes.length > 0;
  const visibleFormulaUsers = formulaUsers.indicators.filter(ci => visibleTo(ci, user));

  const doReject = async () => {
    const v = await rejectForm.validateFields();
    if (act((c) => { reviewIndicator(c, reject!.id, false, v.note); return true; }, '已退回')) setReject(null);
  };

  const usesOld = !!open && hasRetiredBasis(open.def, open.paramRefs, lc.indicators);
  return (
    <div className="page">
      <PageHeader title="自定义指标"
        extra={can('ind.build') && <Button type="primary" icon={<PlusOutlined />} onClick={() => setBuilder({})}>新建指标</Button>} />

      <Flex gap={12} wrap align="center" style={{ marginBottom: 12 }}>
        <Segmented value={scope} onChange={(v) => setScope(v as Scope)} options={[
          { value: 'all', label: `全部（${count('all')}）` },
          { value: 'hq', label: `总部下发（${count('hq')}）` },
          { value: 'org', label: `本机构（${count('org')}）` },
          { value: 'mine', label: `我的（${count('mine')}）` },
          ...(reviewing.length || can('ind.review') ? [{ value: 'review', label: <Space size={4}>待复核<Badge count={reviewing.length} size="small" /></Space> }] : []),
        ]} />
        <Select style={{ width: 130 }} value={cat} onChange={setCat} options={CATS.map((x) => ({ value: x, label: x === '全部' ? '全部类别' : x }))} />
        <Select style={{ width: 120 }} allowClear placeholder="全部状态" value={status} onChange={setStatus}
          options={[{ value: 'active', label: '已启用' }, { value: 'draft', label: '草稿' }, { value: 'reviewing', label: '复核中' }, { value: 'disabled', label: '已停用' }]} />
        <Input prefix={<SearchOutlined />} allowClear placeholder="指标名称、编码、口径内容" style={{ width: 260 }} value={kw} onChange={(e) => setKw(e.target.value)} />
      </Flex>

      <Table size="middle" rowKey="id" dataSource={list} pagination={{ pageSize: 15, hideOnSinglePage: true }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={scope === 'mine' ? '尚未建立本人的指标' : '没有符合条件的指标'} /> }}
        onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: '指标名称', width: 280, render: (_v, r) => <><b>{r.name}</b>{r.def.source.formula != null && <Tag color="purple" variant="filled" style={{ marginInlineStart: 6 }}>复合</Tag>}<div style={{ fontSize: 12, color: '#888' }}>{r.code}</div></> },
          { title: '归属', width: 96, render: (_v, r) => <LevelTag level={r.level} /> },
          { title: '口径', render: (_v, r) => <Typography.Paragraph style={{ margin: 0, fontSize: 13 }} ellipsis={{ rows: 2, tooltip: defText(r.def, lib, r.paramRefs) }}>{defText(r.def, lib, r.paramRefs)}</Typography.Paragraph> },
          { title: '适用渠道', width: 88, render: (_v, r) => r.channel ?? '不分渠道' },
          { title: '单位', width: 64, render: (_v, r) => r.def.unitLabel || '—' },
          { title: '版本', width: 64, render: (_v, r) => `v${r.version}` },
          { title: '状态', width: 88, render: (_v, r) => <StatusTag status={r.status} /> },
          { title: '引用方案', width: 88, align: 'right' as const, render: (_v, r) => usageOf(schemes, r.id).length || '—' },
          { title: '最近更新', width: 150, render: (_v, r) => <span style={{ fontSize: 12.5 }}>{r.updatedAt.slice(0, 10)}<div style={{ color: '#888' }}>{r.updatedBy}</div></span> },
        ]} />

      <Drawer open={!!open} onClose={() => setOpenId(null)} size={760} destroyOnHidden
        title={open && <Space size={8} wrap><span>{open.name}</span><LevelTag level={open.level} /><StatusTag status={open.status} /><Tag variant="filled" style={{ marginInlineEnd: 0 }}>v{open.version}</Tag></Space>}
        footer={open && (
          <Flex justify="space-between" wrap gap={8}>
            <Space wrap>
              {editable && <Button type="primary" ghost onClick={() => setBuilder({ edit: open })}>{open.publishedAt ? '修订' : '修改'}</Button>}
              {!usesOld && editable && open.level === 'hq' && open.status === 'draft' && <Button type="primary" onClick={() => act((c) => { submitIndicator(c, open.id); return true; }, '已提交复核')}>提交下发复核</Button>}
              {!usesOld && canReview(lc, open, user) && <Button type="primary" onClick={() => act((c) => { reviewIndicator(c, open.id, true); return true; }, '复核通过，已下发全辖')}>复核通过并下发</Button>}
              {canReview(lc, open, user) && <Button danger onClick={() => { rejectForm.resetFields(); setReject(open); }}>退回</Button>}
              {can('ind.build') && copyLevels.length > 0 && (open.status === 'active' || open.status === 'disabled') && (
                <Tooltip title="以本指标口径为基础建立新指标；须调整口径后才能保存，口径相同的指标不重复建立"><Button onClick={() => setBuilder({ seed: { def: open.def, paramRefs: open.paramRefs, name: `${open.name}（调整）`, level: copyLevels[0], channel: open.channel, copiedFrom: { id: open.id, name: open.name, version: open.version } } })}>复制并调整</Button></Tooltip>
              )}
            </Space>
            <Space wrap>
              {editable && open.status === 'active' && (
                <Popconfirm title="停用该指标？" description="停用后不能被新方案引用，已引用的方案不受影响。" okText="停用" cancelText="取消" onConfirm={() => act((c) => { toggleIndicator(c, open.id, false); return true; }, '已停用')}>
                  <Button>停用</Button>
                </Popconfirm>
              )}
              {editable && !usesOld && open.status === 'disabled' && <Button onClick={() => act((c) => { toggleIndicator(c, open.id, true); return true; }, '已启用')}>启用</Button>}
              {editable && !uses.length && !paramUsers.length && !referencedByFormula && (
                <Popconfirm title="删除该指标？" okText="删除" cancelText="取消" onConfirm={() => { if (act((c) => { removeIndicator(c, open.id); return true; }, '已删除')) setOpenId(null); }}>
                  <Button danger type="text">删除</Button>
                </Popconfirm>
              )}
            </Space>
          </Flex>
        )}>
        {open && <>
          {usesOld && <Alert type="info" showIcon title="此版本引用旧指标。历史方案继续沿用原口径，修订时可选择新版指标。" style={{ marginBottom: 12 }} />}
          {open.status === 'reviewing' && <Alert type="info" showIcon style={{ marginBottom: 12 }} title={`${userName(open.review?.by ?? open.owner)} 于 ${open.review?.time ?? ''} 提交下发复核${open.review?.note ? `：${open.review.note}` : ''}。复核通过后全辖可引用${open.review?.by === user.id ? '；须由其他具备复核权限的人员办理' : ''}。`} />}
          {open.status === 'draft' && open.level === 'hq' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={open.publishedAt ? `v${open.version} 修订尚未下发：复核通过前不可新增引用，已引用的方案继续按原版本口径执行。` : '尚未下发：提交复核并通过后，全辖方可引用。'} />}
          {open.status === 'disabled' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="已停用：不能被新方案引用，已引用的方案不受影响。" />}
          {open.level === 'hq' && !editable && open.status === 'active' && <Alert type="info" showIcon style={{ marginBottom: 12 }} title="总部下发指标可直接引用，口径由总部统一维护。需要调整口径时，可“复制并调整”建立新指标。" />}

          {twin && open.status === 'active' && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`总部已下发口径相同的指标「${twin.name}」`} description="建议后续方案改用总部下发指标，并停用本指标，避免同一口径并存。已引用本指标的方案不受影响。" action={<Button size="small" onClick={() => setOpenId(twin.id)}>查看</Button>} />}
          <div className="builder-title">口径</div>
          <DefView def={open.def} paramRefs={open.paramRefs} />
          <Descriptions size="small" column={2} style={{ marginTop: 14 }} items={[
            { key: 'code', label: '指标编码', children: open.code },
            { key: 'unit', label: '单位', children: open.def.unitLabel || '—' },
            { key: 'channel', label: '适用渠道', children: open.channel ?? '不分渠道' },
            { key: 'data', label: '数据可得性', children: <DataStatusTag status={open.def.dataStatus} /> },
            { key: 'org', label: '归属', children: `${LEVEL_TEXT[open.level]} · ${open.level === 'hq' ? '全辖可用' : open.level === 'org' ? `${orgName(open.orgId)}人员可用` : '仅本人可用'}` },
            { key: 'owner', label: '建立人', children: userName(open.owner) },
            { key: 'time', label: '建立时间', span: open.copiedFrom ? 1 : 2, children: open.createdAt },
            ...(open.copiedFrom ? [{ key: 'from', label: '复制自', children: `${open.copiedFrom.name} v${open.copiedFrom.version}` }] : []),
            ...(open.desc ? [{ key: 'desc', label: '补充说明', span: 2, children: open.desc }] : []),
          ]} />

          <div className="builder-title" style={{ marginTop: 18 }}>引用情况</div>
          {uses.length ? (
            <Table size="small" rowKey={(r) => r.scheme.id} pagination={false} dataSource={uses} columns={[
              { title: '方案', render: (_v, r) => <a onClick={() => nav(`/schemes/${r.scheme.id}/measures`)}>{r.scheme.basic.name}</a> },
              { title: '机构', width: 130, render: (_v, r) => orgName(r.scheme.basic.orgId) },
              { title: '方案状态', width: 100, render: (_v, r) => <SchemeStatusTag status={r.scheme.status} /> },
              { title: '引用版本', width: 150, render: (_v, r) => <Space size={4}>v{r.version}{r.version < open.version && open.status === 'active' && <Tag color="gold" style={{ marginInlineEnd: 0 }}>非最新版本</Tag>}</Space> },
            ]} />
          ) : <Typography.Text type="secondary">尚未被方案引用。</Typography.Text>}
          {referencedByFormula && <div style={{ marginTop: 8, fontSize: 13 }}>
            {visibleFormulaUsers.length ? '被公式或门槛引用（含历史版本） · ' + visibleFormulaUsers.map(ci => ci.name).join('、') : '有公式或门槛引用当前指标'}
          </div>}
          {paramUsers.length > 0 && <div style={{ marginTop: 8, fontSize: 13 }}>作为判定指标被以下指标使用：{paramUsers.map((x) => x.name).join('、')}</div>}

          {!!open.reviewHistory?.length && <>
            <div className="builder-title" style={{ marginTop: 18 }}>下发复核记录</div>
            <Timeline style={{ marginTop: 10 }} items={[...open.reviewHistory].reverse().map((r) => ({
              color: r.passed ? 'green' : 'orange',
              content: <div><b>v{r.version} · {r.passed ? '通过' : '退回'}</b>　{r.reviewedAt}　{r.reviewedBy}
                {r.comment && <div>处理意见　{r.comment}</div>}
                <div className="muted">{userName(r.submittedBy)} 于 {r.submittedAt} 提交{r.submitNote && ` · ${r.submitNote}`}</div></div>,
            }))} />
          </>}
          <div className="builder-title" style={{ marginTop: 18 }}>版本记录</div>
          <Timeline style={{ marginTop: 10 }} items={[
            { color: 'blue', content: <div><b>v{open.version}</b>（当前）<span style={{ color: '#888', marginLeft: 8 }}>{open.updatedAt} {open.updatedBy}</span></div> },
            ...open.history.map((h) => ({ color: 'gray', content: (
              <div>
                <b>v{h.version}</b><span style={{ color: '#888', marginLeft: 8 }}>{h.time} {h.by}</span>
                {h.name !== open.name && <div style={{ fontSize: 12.5 }}>名称：{h.name}</div>}
                <div style={{ fontSize: 12.5, color: '#555' }}>{defText(h.def, lib)}</div>
                {h.note && <div style={{ fontSize: 12.5, color: '#888' }}>修订说明：{h.note}</div>}
              </div>
            ) })),
          ]} />
        </>}
      </Drawer>

      {builder && <IndicatorBuilder open edit={builder.edit} seed={builder.seed} onClose={() => setBuilder(null)} onSaved={(id) => { setBuilder(null); setOpenId(id); }} onOpenExisting={(ci) => { setBuilder(null); setOpenId(ci.id); }} />}

      <Modal title="退回下发申请" open={!!reject} okText="退回" cancelText="取消" onCancel={() => setReject(null)} onOk={doReject} destroyOnHidden>
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="note" label="退回原因" rules={[{ required: true, whitespace: true, message: '请填写退回原因' }]}><Input.TextArea rows={3} maxLength={200} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
