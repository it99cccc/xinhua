/**
 * P09 方案 · 检查与提交
 * 顶部四卡：配置完整性 / 数据可得性 / 口径确认 / 计算核对 + 固定声明
 * 页签：检查结果 / 方案说明 / 待明确事项 / 版本记录
 * 提交审批的确认弹窗由方案外壳（SchemeShell）承载。
 */
import { RefIndicatorList } from '@/components/IndicatorKit';
import { orgName } from '@/mock/library';
import { policyText } from '@/utils/fixedRules';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Empty, Form, Input, Modal, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { CopyOutlined, FileWordOutlined } from '@ant-design/icons';
import { deviations, masterClauseLines } from '@/utils/masterRules';
import { useScheme } from './SchemeShell';
import { useStore } from '@/store';
import { hasUnsavedScheme } from '@/store/boot';
import { useLC } from '@/store/lifecycle';
import { balanceOf, findPool, poolName, schemeBudgetScopeText, yuan } from '@/utils/lc';
import { DataStatusTag, PageHeader, SchemeStatusTag } from '@/components/common';
import { filterText } from '@/utils/indicatorLib';
import { measureName, rewardNarrative, sameCode, schemeOneLine, schemeTargetLines, versionLabel } from '@/utils/describe';
import { ISSUE_FOCUS, channelDisplayName, focusOfPath } from '@/utils/labels';
import { copiedListKey, dataAvailability } from '@/utils/dataReadiness';
import { newId } from '@/components/ConditionBuilder';
import type { PendingNote } from '@/types/scheme';
import { confirmCopiedList, schemeCapActive, type Issue } from '@/utils/checks';
import { isCopySource } from '@/utils/copyScope';
import { SECTION_LABELS, downloadSchemeReview, noteTitle, participantSummary, reviewCheckGroups, reviewFieldRows, reviewMeasureRows, schemeReviewCode, settlementReviewLines } from '@/utils/schemeReview';

const noteKinds = { source: '文件信息', definition: '口径认定', data: '数据来源', business: '业务规则' };
const listRowId = (schemeId: string, key: string) => `review-list-${schemeId}-${encodeURIComponent(key)}`;

export default function Review({ embedded }: { embedded?: boolean } = {}) {
  const { scheme, issues, update, readonly, master } = useScheme();
  const { modal, message } = App.useApp();
  const { schemes, persistenceError } = useStore();
  const { lc, can, visible } = useLC();
  const runtime = lc.runtimes.find((item) => item.schemeId === scheme.id);
  const canCopy = can('plan.edit') && isCopySource(scheme, runtime?.kind) && visible.some((item) => item.id === scheme.id);
  // 已提交立项的方案，摘要中的预算取立项预算
  const budget = scheme.status === 'draft' ? undefined : runtime?.estimate;
  // 继承自主方案的通用条款、与主方案规定不一致的事项
  const masterClauses = master ? masterClauseLines(scheme, master, schemes) : [];
  const adjusted = deviations(scheme, master);
  const [noteOpen, setNoteOpen] = useState(false);
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const requestedTab = query.get('tab');
  const activeTab = requestedTab && ['data', 'preview', 'caliber', 'pending', 'ver'].includes(requestedTab) ? requestedTab : 'check';
  const focusedList = activeTab === 'data' ? query.get('list') : null;
  const [noteForm] = Form.useForm<Pick<PendingNote, 'text' | 'kind' | 'path'>>();
  const nav = useNavigate();
  const changeTab = (key: string, list?: string) => {
    const next = new URLSearchParams(location.search);
    if (key === 'check') next.delete('tab');
    else next.set('tab', key);
    if (list) next.set('list', list);
    else next.delete('list');
    // 一屏版：切换页签不重新定位到此前的锚点
    if (embedded) ['focus', 'formula', 'control'].forEach((name) => next.delete(name));
    nav({ search: next.toString() }, { replace: true, state: embedded ? { stay: true } : undefined });
  };
  useEffect(() => {
    if (activeTab !== 'data' || !focusedList) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(listRowId(scheme.id, focusedList));
      row?.scrollIntoView({ block: 'center', inline: 'nearest' });
      row?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTab, focusedList, scheme.id, location.key]);
  const go = (sec: string, rid?: string, focus?: string, detail?: Pick<Issue, 'formulaFocus' | 'controlFocus'>) => {
    const params = focus && new URLSearchParams({ focus,
      ...(detail?.formulaFocus ? { formula: detail.formulaFocus } : {}),
      ...(detail?.controlFocus ? { control: detail.controlFocus } : {}),
    });
    nav(`/schemes/${scheme.id}/${sec === 'rewards' && rid ? `rewards/${rid}` : sec}${params ? `?${params}` : ''}`);
  };

  /** 定位：按问题的区块锚点（focus）跳转；奖励项问题进入对应奖励项配置页 */
  const locate = (i: Pick<Issue, 'section' | 'path' | 'focus' | 'formulaFocus' | 'controlFocus' | 'rewardId' | 'rewardIds'>) => () => {
    const focus = i.focus ?? focusOfPath(i.path);
    if (focus === ISSUE_FOCUS.dataPreparation) {
      changeTab('data', i.path?.startsWith('copiedList.') ? i.path : undefined);
      return;
    }
    if (focus?.startsWith('measure-')) return go('measures', undefined, focus);
    if (i.section === 'rewards') {
      const pid = i.path?.split('.')[1];
      const rid = i.rewardId ?? i.rewardIds?.[0] ?? (pid && scheme.rewards.some((r) => r.id === pid) ? pid : undefined);
      return go('rewards', rid, rid || focus === ISSUE_FOCUS.rewardAdd ? focus : undefined, i);
    }
    return go(i.section, undefined, focus, i);
  };

  const count = (l: Issue['level']) => issues.filter((i) => i.level === l).length;
  const isDraft = scheme.status === 'draft';
  const unsaved = isDraft && persistenceError && hasUnsavedScheme(scheme);
  const reviewCode = isDraft ? schemeReviewCode(scheme) : undefined;
  const expectedReviewCode = query.get('reviewVersion')?.toUpperCase();
  const reviewCodeChanged = !!expectedReviewCode && /^[0-9A-F]{16}$/.test(expectedReviewCode) && expectedReviewCode !== reviewCode;
  const copyReviewLink = async () => {
    if (!reviewCode || unsaved) return;
    const url = new URL(window.location.href);
    url.hash = `${location.pathname}?${new URLSearchParams({ tab: 'preview', reviewVersion: reviewCode })}`;
    try {
      await navigator.clipboard.writeText(url.href);
      message.success('复核链接已复制');
    } catch {
      modal.info({
        title: '复核链接',
        content: <Input aria-label="复核链接" readOnly value={url.href} onFocus={(event) => event.target.select()} />,
        okText: '关闭',
      });
    }
  };
  const useReviewLabels = readonly && !isDraft;
  const canCheckInitiationBudget = isDraft && !scheme.change && count('error') === 0;
  const pool = canCheckInitiationBudget ? findPool(lc, scheme) : undefined;
  const poolMissing = canCheckInitiationBudget && !pool;
  const amountNeeded = canCheckInitiationBudget && (scheme.basic.budgetUnlimited || !!scheme.basic.sharedBudget);
  const plannedBudget = schemeCapActive(scheme) ? scheme.basic.budgetAmount : undefined;
  const available = pool && can('budget.view') ? balanceOf(lc, pool.id).available : undefined;
  const budgetGap = plannedBudget != null && available != null ? plannedBudget - available : 0;
  const checkGroups = reviewCheckGroups(issues, useReviewLabels);
  const avail = dataAvailability(scheme);
  const { periodStart, periodEnd } = scheme.basic;
  const listPeriod = periodStart && periodEnd && periodStart <= periodEnd ? `${periodStart} 至 ${periodEnd}` : undefined;
  const fieldRows = reviewFieldRows(avail);
  const hasEvidenceRequirements = avail.evidence.length > 0 || !!avail.evidenceNote;
  const dataRows = reviewMeasureRows(scheme, avail);
  const pending = scheme.pending.filter((p) => !p.resolved).length;
  // 标准库登记：补充筛选项
  const proposedDims = new Set([...JSON.stringify([scheme.participants, scheme.rewards, scheme.measures]).matchAll(/"dimensionId":"(NEW-[^"]+)"/g)].map((x) => x[1])).size;

  const versions = schemes.filter((s) => sameCode(s, scheme)).sort((a, b) => b.version - a.version);
  const noteLocations = [
    { value: 'basic', label: '基本信息' },
    { value: 'participants', label: '对象与范围' },
    ...scheme.rewards.map((r) => ({ value: `rewards.${r.id}`, label: `奖励项 · ${r.name}` })),
    ...scheme.measures.map((m) => ({ value: `measures.${m.id}`, label: `指标 · ${measureName(m, scheme.measures)}` })),
    { value: 'settlement', label: '兑现与控制' },
  ];

  return (
    <div>
      {!embedded && <PageHeader title={readonly ? '配置复核' : '检查与提交'}
        extra={canCopy && <Button icon={<CopyOutlined />} onClick={() => nav(`/schemes/new?${new URLSearchParams({ copy: scheme.id, master: '__new' })}`)}>复制为新方案</Button>}
        desc={readonly ? '按当前配置标准复核，审批与兑现状态以业务单据为准。' : undefined} />}
      {reviewCodeChanged && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
        title={reviewCode ? '草稿已更新' : '链接中的草稿已流转'}
        description={reviewCode
          ? <>链接编号 {expectedReviewCode} · 当前编号 {reviewCode}。请核对后使用当前内容。</>
          : <>链接编号 {expectedReviewCode}。当前页面显示流转后的方案，可向经办人获取原草稿的说明文件。</>} />}
      <div className="review-summary">
        {useReviewLabels ? <span><strong>{count('error') + count('warn')}</strong> 项复核发现</span> : <>
          <span><strong>{count('error')}</strong> 项必须处理</span>
          <span><strong>{count('warn')}</strong> 项提交时需说明</span>
        </>}
        <Button size="small" type="link" onClick={() => changeTab('data')}>数据准备 · {avail.text}</Button>
        <Typography.Text type="secondary">{pending} 项待明确{proposedDims ? ` · ${proposedDims} 项补充筛选项` : ''}</Typography.Text>
      </div>
      {poolMissing && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="立项待匹配预算池"
        description={<>
          {schemeBudgetScopeText(scheme)}。请核对预算科目与方案期间，确认后联系预算管理岗核查额度下发情况。
          {amountNeeded && <div>发起立项时还需填写本次申报预算。</div>}
        </>}
        action={<Button size="small" onClick={() => go('basic', undefined, ISSUE_FOCUS.basicBudget)}>核对方案预算</Button>} />}
      {!poolMissing && amountNeeded && <Alert type="info" showIcon style={{ marginBottom: 12 }} title="申报预算待填写"
        description={scheme.basic.sharedBudget ? `本方案使用「${scheme.basic.sharedBudget.name}」，请在立项时填写本次申报额，系统将同时核对共享额度和预算池余额。` : '方案不设预算上限。发起立项时请填写本次申报预算，系统将按该金额核对预算额度。'} />}
      {pool && budgetGap > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="方案预算超出预算池当前可用额度"
        description={<>
          <div>{poolName(pool)}</div>
          <div>方案预算 {yuan(plannedBudget)} 元，预算池当前可用 {yuan(available)} 元，差额 {yuan(budgetGap)} 元。</div>
          <div>立项按本次实际申报金额校验。如仍超出可用额度，请联系预算管理岗核对。</div>
        </>}
        action={<Button size="small" onClick={() => go('basic', undefined, ISSUE_FOCUS.basicBudget)}>核对方案预算</Button>} />}
      <Card size="small">
        <Tabs activeKey={activeTab} onChange={changeTab} items={[
          {
            key: 'check', label: '检查结果', children: (
              <div>
                {!issues.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无配置检查问题" />}
                {adjusted.length > 0 && <div style={{ marginBottom: 12 }}>
                  <Typography.Text strong>与主方案规定不一致（{adjusted.length} 项，审批时单独列出）</Typography.Text>
                  {adjusted.map((d) => (
                    <div key={d.key} className="issue-row">
                      <Tag color="gold" style={{ flex: 'none' }}>主方案规则</Tag>
                      <span className="issue-text">主方案规定：{d.from}；本方案：{d.now}；原因：{d.reason}</span>
                    </div>
                  ))}
                </div>}
                {checkGroups.map(({ label, color, rows }) => rows.length > 0 && (
                  <div key={label} style={{ marginBottom: 12 }}>
                    <Typography.Text strong>{label}（{rows.length} 项）</Typography.Text>
                    {rows.map((i, k) => (
                      <div key={k} className="issue-row">
                        <Tag color={color} style={{ flex: 'none' }}>{i.focus === ISSUE_FOCUS.dataPreparation ? '数据准备' : SECTION_LABELS[i.section]}</Tag>
                        <span className="issue-text">{i.text}</span>
                        <Button type="link" size="small" className="issue-go" onClick={locate(i)}>{i.text.includes('未被引用') ? '核对指标引用' : '定位'}</Button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ),
          },
          {
            key: 'data', label: '数据准备', children: (
              <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                {hasEvidenceRequirements && <div>
                  <Typography.Text strong>兑现凭证要求</Typography.Text>
                  <Button type="link" size="small" onClick={() => go('settlement', undefined, ISSUE_FOCUS.settlementEvidence)}>查看凭证配置</Button>
                  {avail.evidence.length > 0 && <div>{avail.evidence.join('、')}</div>}
                  {avail.evidenceNote && <Typography.Text type="secondary" style={{ whiteSpace: 'pre-wrap' }}>{avail.evidenceNote}</Typography.Text>}
                </div>}
                {avail.inputs.length > 0 && <div>
                  <Typography.Text strong>名单和清单</Typography.Text>
                  <Table size="small" rowKey="key" pagination={false} dataSource={avail.inputs} scroll={{ x: 430 }}
                    onRow={input => {
                      const key = copiedListKey(input);
                      return {
                        id: listRowId(scheme.id, key),
                        tabIndex: -1,
                        className: focusedList === key ? 'review-list-focused' : undefined,
                      };
                    }}
                    columns={[
                    { title: '用途', width: 165, render: (_v, input) => <div style={{ overflowWrap: 'anywhere' }}>
                      <Typography.Text strong>{input.kind}</Typography.Text>
                      <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{input.location}</Typography.Text></div>
                    </div> },
                    { title: '材料名称', render: (_v, input) => <div style={{ overflowWrap: 'anywhere' }}>
                      {input.name.trim() || '名称待填写'}
                      {input.copiedPending && <div><Tag color="gold">{input.copiedRecheck ? '复制名单待重新核对' : '复制名单待核对'}</Tag></div>}
                    </div> },
                    { title: '操作', width: 100, render: (_v, input) => <Space orientation="vertical" size={0}>
                      <Button size="small" type="link" aria-label={`定位配置 · ${input.name.trim() || input.kind}`}
                        onClick={() => go(input.section, input.rewardId, input.focus)}>定位配置</Button>
                      {input.copiedPending && !readonly && <Button size="small" type="link" disabled={!input.name.trim() || !listPeriod}
                        aria-label={`确认名单 · ${input.name.trim() || input.kind}`} onClick={() => modal.confirm({
                          title: '确认名单适用范围',
                          content: <div>
                            <div>请确认「{input.name.trim()}」适用于本方案的机构、对象及期间。</div>
                            <div>{orgName(scheme.basic.orgId)} · {channelDisplayName(scheme.basic.channel)} · {listPeriod}</div>
                            {!!input.scopeDetails?.length && <dl style={{ marginBlock: '10px 0' }}>
                              {input.scopeDetails.map(({ label, text }, index) => <div key={index} style={{ marginBottom: 4, overflowWrap: 'anywhere' }}>
                                <dt style={{ display: 'inline', fontWeight: 600, marginInlineEnd: 8 }}>{label}</dt>
                                <dd style={{ display: 'inline', margin: 0 }}>{text || '待填写'}</dd>
                              </div>)}
                            </dl>}
                          </div>,
                          okText: '确认适用', cancelText: '返回核对', focusable: { autoFocusButton: 'cancel' },
                          onOk: () => {
                            let applied = false;
                            update((draft) => { applied = confirmCopiedList(draft, copiedListKey(input), input.copySignature ?? ''); });
                            if (applied && focusedList === copiedListKey(input)) changeTab('data');
                            if (!applied) message.warning('名单或适用范围已更新，请重新核对。');
                          },
                        })}>确认名单</Button>}
                    </Space> },
                  ]} />
                </div>}
                {dataRows.length > 0 && <div>
                  <Typography.Text strong>指标接入状态</Typography.Text>
                  <Table size="small" rowKey={(row) => row.measure.id} pagination={false} dataSource={dataRows} scroll={{ x: 480 }} columns={[
                    { title: '指标名称', width: 162, render: (_v, row) => <div style={{ overflowWrap: 'anywhere' }}>
                      {row.name}
                      <div><Button size="small" type="link" style={{ paddingInline: 0 }}
                        aria-label={`查看口径 · ${row.name} · ${[...new Set(row.uses.map(({ scope, period }) => `${scope} · ${period}`))].join('、')}`}
                        onClick={() => go('measures', undefined, ISSUE_FOCUS.measure(row.measure.id))}>查看口径</Button></div>
                    </div> },
                    { title: '使用位置与取值', render: (_v, row) => {
                      const uses = row.uses.map(({ label, scope, period }, index) => <div key={index} style={{ marginBlock: 4 }}>
                        {label}
                        <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>{scope} · {period}</Typography.Text></div>
                      </div>);
                      return uses.length <= 1 ? uses[0] : <details>
                        <summary style={{ cursor: 'pointer' }}>{uses.length} 处使用 · {[...new Set(row.uses.map(({ scope }) => scope))].join('、')}</summary>
                        {uses}
                      </details>;
                    } },
                    { title: '状态', width: 110, render: (_v, row) => <DataStatusTag status={row.measure.dataStatus} /> },
                  ]} />
                </div>}
                {fieldRows.length > 0 && <div>
                  <Typography.Text strong>待准备的业务字段</Typography.Text>
                  <Table size="small" rowKey="dimensionId" pagination={false} dataSource={fieldRows} scroll={{ x: 560 }} columns={[
                    { title: '字段名称', dataIndex: 'name', width: 208 },
                    { title: '状态', width: 110, render: (_v, input) => <DataStatusTag status={input.dataStatus} /> },
                    { title: '使用位置', render: (_v, row) => {
                      const links = row.uses.map((input) => <div key={input.key}>
                        {input.location}
                        <Button size="small" type="link" aria-label={`定位配置 · ${input.name} · ${input.location}`}
                          onClick={() => go(input.section, input.rewardId, input.focus)}>定位配置</Button>
                      </div>);
                      return links.length === 1 ? links[0] : <details>
                        <summary style={{ cursor: 'pointer' }}>{links.length} 处使用</summary>
                        {links}
                      </details>;
                    } },
                  ]} />
                </div>}
                {!hasEvidenceRequirements && !avail.inputs.length && !dataRows.length && !fieldRows.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无供数要求登记" />}
              </Space>
            ),
          },
          {
            key: 'preview', label: '方案说明', children: (
              <div style={{ maxWidth: 900 }}>
                <Space wrap style={{ width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <Typography.Title level={5} style={{ marginTop: 0 }}>{scheme.basic.name}</Typography.Title>
                  <Space wrap>
                    {reviewCode && !unsaved && <Button onClick={copyReviewLink}
                      title="在保存了此草稿的浏览器中打开">复制复核链接</Button>}
                    <Button icon={<FileWordOutlined />} onClick={() => downloadSchemeReview(scheme, issues, {
                      readonly: useReviewLabels, budget, unsaved, unmatchedBudgetScope: poolMissing ? schemeBudgetScopeText(scheme) : undefined,
                      masterClauses: master && masterClauses.length ? { masterName: master.name, lines: masterClauses } : undefined, deviations: adjusted,
                    })}>{unsaved ? '导出未保存内容（Word）' : '导出方案说明（Word）'}</Button>
                  </Space>
                </Space>
                {reviewCode && <Typography.Paragraph type="secondary">草稿复核编号 {reviewCode}</Typography.Paragraph>}
                {unsaved && <Typography.Paragraph type="warning">当前内容尚未保存，可导出备查。</Typography.Paragraph>}
                <Typography.Paragraph type="secondary">{schemeOneLine(scheme, budget)}</Typography.Paragraph>
                {scheme.basic.note?.trim() && <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>
                  方案备注 · {scheme.basic.note.trim()}
                </Typography.Paragraph>}
                <Card size="small" title="方案目标" style={{ marginBottom: 8 }}>
                  {schemeTargetLines(scheme, true).map((line, index) => <div key={index}>{line}</div>)}
                </Card>
                <Card size="small" title="对象与范围" style={{ marginBottom: 8 }}>
                  {participantSummary(scheme).map(([label, value]) => (
                    <Typography.Paragraph key={label} style={{ marginBottom: 4 }}><b>{label}：</b>{value}</Typography.Paragraph>
                  ))}
                </Card>
                {scheme.rewards.map((r, i) => (
                  <Card key={r.id} size="small" title={`${i + 1}. ${r.name}`} style={{ marginBottom: 8 }}>
                    {rewardNarrative(r, scheme).map((s) => <div key={s.title} style={{ marginBottom: 4 }}><span className="narr-title">{s.title}　</span>{s.lines.map((l, k) => <div key={k} className="narr-line">{l}</div>)}</div>)}
                  </Card>
                ))}
                <Card size="small" title="兑现与控制" style={{ marginBottom: 8 }}>
                  {settlementReviewLines(scheme).map((line, index) => <div key={index} className="narr-line">{line}</div>)}
                </Card>
                {master && masterClauses.length > 0 && <Card size="small" title="主方案通用条款" style={{ marginBottom: 8 }}
                  extra={<Typography.Text type="secondary" style={{ fontSize: 12.5 }}>由主方案「{master.name}」统一规定，本方案继承</Typography.Text>}>
                  {masterClauses.map((line, index) => <div key={index} className="narr-line">{line}</div>)}
                </Card>}
                {adjusted.length > 0 && <Card size="small" title={`与主方案规定不一致的事项（${adjusted.length}）`} style={{ marginBottom: 8 }}>
                  {adjusted.map((d) => <div key={d.key} className="narr-line">主方案规定：{d.from}；本方案：{d.now}；原因：{d.reason}</div>)}
                </Card>}
                <Card size="small" title="引用指标及口径" style={{ marginBottom: 8 }} extra={<Button type="link" size="small" onClick={() => go('measures')}>引用指标汇总</Button>}>
                  {!!scheme.productScope?.length && <Typography.Paragraph style={{ marginBottom: 8 }}><b>保单范围：</b>{scheme.productScope.map((c) => filterText(c)).join('；')}（指标自带的限定以指标为准）</Typography.Paragraph>}
                  {scheme.policy && <Typography.Paragraph style={{ marginBottom: 8 }}><b>业绩类指标认定时间：</b>{policyText(scheme.policy, scheme)}</Typography.Paragraph>}
                  <RefIndicatorList scheme={scheme} />
                </Card>
                {scheme.submitNote && <Typography.Paragraph><b>{noteTitle(scheme, issues)}：</b>{scheme.submitNote}</Typography.Paragraph>}
              </div>
            ),
          },
          ...(embedded ? [{
            key: 'caliber', label: '统计口径说明', children: (
              <div style={{ maxWidth: 900 }}>
                <Typography.Paragraph type="secondary">本方案所用指标的统计口径、统计范围与统计期间，由系统按配置汇总。</Typography.Paragraph>
                {!!scheme.productScope?.length && <Typography.Paragraph style={{ marginBottom: 8 }}><b>保单范围：</b>{scheme.productScope.map((c) => filterText(c)).join('；')}（指标自带的限定以指标为准）</Typography.Paragraph>}
                {scheme.policy && <Typography.Paragraph style={{ marginBottom: 8 }}><b>业绩类指标认定时间：</b>{policyText(scheme.policy, scheme)}</Typography.Paragraph>}
                <RefIndicatorList scheme={scheme} />
                <Button type="link" style={{ padding: 0, marginTop: 8 }} onClick={() => go('measures')}>统计口径高级设置（指标版本、统计范围与期间、保单范围）</Button>
              </div>
            ),
          }] : []),
          {
            key: 'pending', label: '待明确事项', children: (
              <div>
                {!readonly && <Button style={{ marginBottom: 10 }} onClick={() => { noteForm.resetFields(); setNoteOpen(true); }}>登记待明确事项</Button>}
                <Table size="small" rowKey="id" pagination={false} dataSource={scheme.pending} columns={[
                  { title: '类型', width: 100, render: (_v, p) => <Tag>{noteKinds[p.kind]}</Tag> },
                  { title: '事项', dataIndex: 'text' },
                  { title: '状态', width: 85, render: (_v, p) => <Tag color={p.resolved ? 'green' : 'orange'}>{p.resolved ? '已明确' : '待明确'}</Tag> },
                  {
                    title: '位置', width: 130, render: (_v, p) => {
                      const key = p.path.split('.')[0];
                      const section = (['basic', 'participants', 'measures', 'rewards', 'settlement'].includes(key) ? key : 'basic') as Issue['section'];
                      return <Space orientation="vertical" size={0}>
                        <Button type="link" size="small" onClick={locate({ section, path: p.path })}>查看配置</Button>
                        {!readonly && <Button type="link" size="small" onClick={() => update((d) => {
                          const note = d.pending.find((x) => x.id === p.id);
                          if (note) note.resolved = !note.resolved;
                        })}>{p.resolved ? '标回待明确' : '标记已明确'}</Button>}
                      </Space>;
                    },
                  },
                ]} />
              </div>
            ),
          },
          {
            key: 'ver', label: '版本记录', children: (
              <Table size="small" rowKey="id" pagination={false} dataSource={versions} columns={[
                { title: '版本', width: 110, render: (_v, v) => <>v{v.version}{v.id === scheme.id ? <Typography.Text type="secondary">（当前）</Typography.Text> : null}</> },
                { title: '版本状态', width: 100, render: (_v, v) => { const l = versionLabel(v, schemes); return <Tag color={l.color}>{l.text}</Tag>; } },
                { title: '方案状态', width: 90, render: (_v, v) => <SchemeStatusTag status={v.status} /> },
                { title: '变更原因', render: (_v, v) => v.change ? <Typography.Text style={{ fontSize: 13 }}>基于 v{v.change.fromVersion}：{v.change.reason}</Typography.Text> : <Typography.Text type="secondary">—</Typography.Text> },
                { title: '更新', width: 230, render: (_v, v) => <Typography.Text type="secondary" style={{ fontSize: 12 }}>{v.updatedBy} {v.updatedAt}</Typography.Text> },
                { title: '', width: 100, render: (_v, v) => v.id !== scheme.id && <Button type="link" size="small" onClick={() => nav(`/schemes/${v.id}/review`)}>查看该版本</Button> },
              ]} />
            ),
          },
        ]} />
      </Card>
      {!embedded && <Space style={{ marginTop: 12 }}><Button onClick={() => nav(`/schemes/${scheme.id}/basic`)}>{readonly ? '返回基本信息' : '返回修改'}</Button></Space>}
      <Modal title="登记待明确事项" open={noteOpen} okText="记录" onCancel={() => setNoteOpen(false)} onOk={() => noteForm.submit()}>
        <Form form={noteForm} layout="vertical" initialValues={{ kind: 'definition', path: 'basic' }} onFinish={(value) => {
          update((d) => { d.pending.push({ id: newId('p'), ...value, text: value.text.trim() }); });
          setNoteOpen(false);
        }}>
          <Form.Item name="kind" label="事项类型" rules={[{ required: true }]}><Select options={Object.entries(noteKinds).map(([value, label]) => ({ value, label }))} /></Form.Item>
          <Form.Item name="path" label="相关配置" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={noteLocations} /></Form.Item>
          <Form.Item name="text" label="事项内容" rules={[{ required: true, whitespace: true, message: '请输入需要明确的内容' }]}>
            <Input.TextArea rows={3} maxLength={500} showCount placeholder="例如：回执签收日期的认定凭证" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

