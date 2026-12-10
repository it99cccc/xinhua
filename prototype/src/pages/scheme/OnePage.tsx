/**
 * 方案配置 · 一屏版（与分步版并行）
 *
 * 一个页面自上而下六个栏目：基础信息 → 奖励管理 → 条件限制 → 兑现方式 → 费用投入 → 方案检查。
 *  - 左侧导航定位：显示各栏目待处理数量，点击定位；奖励管理下列出各奖励项。
 *  - 右侧方案预览：配置内容实时转成方案文字，点击预览中的段落定位到对应栏目。
 *  - 减法：每个栏目默认只显示主干，其余能力以“按需添加 / 展开”的入口出现。
 *  - 一处录入：面向谁 → 基础信息；达到多少、给多少（含单个对象的上限保底、奖励项之间的关系）→ 奖励管理；
 *    对全部奖励项生效的人员约束、保单约束 → 条件限制；怎么发 → 兑现方式；预算、分项额度、名额与超出处理 → 费用投入。
 *  - 以指标为核心：统计谁、统计哪段时间在选用指标时就地选择；只影响某一个数的保单条件、人员条件属于指标口径。
 *  - 方案约束与指标自己的条件同时满足。
 *  - 各栏目复用分步版的配置区块（Basic / Participants / Rewards / RewardEditor / Settlement / Review 的 only、inline、embedded 用法），
 *    区块内部的跳转由 components/OneNavigation 改写为一屏版地址（utils/onePage.ts）。
 *  - 历史数据试算是独立页面（TrialPage），本页“费用投入”只保留入口与登记摘要。
 */
import { trialResult } from '@/utils/trialDemo';
import { yuan as yuanText } from '@/utils/lc';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Drawer, Flex, Tabs, Tag, Tooltip, Typography } from 'antd';
import { CheckCircleFilled, DownOutlined, ProfileOutlined, FundProjectionScreenOutlined, MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined } from '@ant-design/icons';
import { useScheme } from './SchemeShell';
import Basic from './Basic';
import Participants from './Participants';
import Rewards from './Rewards';
import RewardEditor from './RewardEditor';
import Settlement from './Settlement';
import Review from './Review';
import Measures from './Measures';
import { useMeasureHub } from '@/components/MeasureHub';
import { budgetText, periodText, rewardNarrative, schemeOneLine, schemeTargetLines } from '@/utils/describe';
import { participantSummary, settlementReviewLines } from '@/utils/schemeReview';
import { caliberList, policyText, productText } from '@/utils/fixedRules';
import { QuotaBoard, quotaLines } from '@/components/QuotaBoard';
import { ONE_SECTIONS, onePlace, oneSecOfIssue, ruleKeyOf, type OneSec } from '@/utils/onePage';

const secId = (key: OneSec) => `one-sec-${key}`;
const previewBreakpoint = '(min-width: 1360px)';

function Section({ id, title, number, summary, status, open, onToggle, children }: {
  id: string; title: string; number: number; summary: string; status: ReactNode;
  open: boolean; onToggle: () => void; children: ReactNode;
}) {
  const heading = id + '-title';
  const body = id + '-body';
  return (
    <section id={id} className="one-sec" aria-labelledby={heading}>
      <h3 className="one-sec-title">
        <button type="button" className="one-sec-toggle" aria-labelledby={heading} aria-expanded={open} aria-controls={body} onClick={onToggle}>
          <span className="one-sec-no" aria-hidden="true">{number}</span>
          <span id={heading} className="one-sec-name">{title}</span>
          <span className="one-sec-summary" title={summary}>{summary}</span>
          {status}
          <span className="one-sec-action" aria-hidden="true">{open ? '收起' : '展开'} {open ? <DownOutlined /> : <RightOutlined />}</span>
        </button>
      </h3>
      <div id={body} className="one-sec-body" hidden={!open}>{children}</div>
    </section>
  );
}

function Fold({ title, summary, open, onToggle, children }: { title: string; summary: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="one-fold">
      <button type="button" className="one-fold-head" aria-expanded={open} onClick={onToggle}>
        {open ? <DownOutlined style={{ fontSize: 11 }} /> : <RightOutlined style={{ fontSize: 11 }} />}
        <b>{title}</b>
        {!open && <Typography.Text type="secondary" ellipsis style={{ flex: 1, minWidth: 0 }}>{summary}</Typography.Text>}
        <span className="one-fold-action">{open ? '收起' : '展开设置'}</span>
      </button>
      {open && <div className="one-fold-body">{children}</div>}
    </div>
  );
}

export default function OnePage() {
  const { scheme, issues, readonly, update } = useScheme();
  const hub = useMeasureHub();
  const loc = useLocation();
  const nav = useNavigate();
  const base = `/schemes/${scheme.id}/one`;
  const query = new URLSearchParams(loc.search);
  const from = query.get('from');
  const focus = query.get('focus');
  const openRid = from === 'rewards' ? query.get('rid') ?? undefined : undefined;
  const place = from || query.has('tab') ? onePlace(from ?? 'review', focus) : undefined;
  const routeSection = place?.sec;
  const stay = (loc.state as { stay?: boolean } | null)?.stay;

  const [active, setActive] = useState<OneSec>(routeSection ?? 'base');
  const [expanded, setExpanded] = useState<ReadonlySet<OneSec>>(() => new Set(['base', routeSection ?? 'base']));
  const [dockPreview, setDockPreview] = useState(() => window.matchMedia(previewBreakpoint).matches);
  const [preview, setPreview] = useState(dockPreview);
  const [moreOpen, setMoreOpen] = useState(false);
  const [targetOpen, setTargetOpen] = useState(false);
  const [crossOpen, setCrossOpen] = useState(false);
  const [statTab, setStatTab] = useState<string>();
  const [statClosedAt, setStatClosedAt] = useState<string>();
  const [statManual, setStatManual] = useState(false);

  const statOpen = statManual || (!!place?.stat && statClosedAt !== loc.key);
  const statKey = statTab ?? (place?.stat === 'scopes' ? 'scopes' : 'measures');
  const moreForced = place?.sec === 'base' && (focus === 'basic-undertake' || focus === 'basic-files');
  const targetForced = focus === 'basic-target' || issues.some((issue) => issue.level === 'error' && issue.path?.startsWith('basic.targets'));
  const crossForced = focus === 'settlement-cross';
  const targetLines = schemeTargetLines(scheme, true);

  /* 各栏目的必须处理项 */
  const errors = issues.filter((issue) => issue.level === 'error');
  const errorsOf = (key: OneSec) => key === 'check' ? errors.length : errors.filter((issue) => oneSecOfIssue(scheme, issue) === key).length;

  /* 在外层处理具体字段定位前展开栏目。 */
  useLayoutEffect(() => {
    if (!routeSection) return;
    setExpanded(sections => sections.has(routeSection) ? sections : new Set([...sections, routeSection]));
    if (focus || stay) return;
    const frame = requestAnimationFrame(() => {
      const target = openRid ? document.getElementById(`one-reward-${openRid}`) : document.getElementById(secId(routeSection));
      target?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [loc.key, routeSection, focus, stay, openRid]);

  useEffect(() => {
    const media = window.matchMedia(previewBreakpoint);
    const updateDock = () => setDockPreview(media.matches);
    updateDock();
    media.addEventListener('change', updateDock);
    return () => media.removeEventListener('change', updateDock);
  }, []);

  /* 滚动时更新左侧导航的当前栏目 */
  useEffect(() => {
    const onScroll = () => {
      let current: OneSec = 'base';
      for (const { key } of ONE_SECTIONS) {
        const el = document.getElementById(secId(key));
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.42) current = key;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const jump = (key: OneSec) => {
    setExpanded(sections => sections.has(key) ? sections : new Set([...sections, key]));
    setActive(key);
    requestAnimationFrame(() => document.getElementById(secId(key))?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };
  const openReward = (rid: string) => nav(`${base}?${new URLSearchParams({ from: 'rewards', rid })}`);
  const closeStat = () => { setStatManual(false); setStatClosedAt(loc.key); setStatTab(undefined); };

  /* 各栏目摘要 */
  const b = scheme.basic;
  const summary = participantSummary(scheme);
  const settleLines = settlementReviewLines(scheme);
  const indicatorCount = caliberList(scheme).length;
  const trial = scheme.trialBasis;
  const quota = quotaLines(scheme);
  const personLabel = scheme.participants.objectType === 'org' ? '机构约束' : '人员约束';
  const productLine = productText(scheme.productScope);
  const condCount = scheme.participants.eligibility.items.length + (scheme.productScope?.length ?? 0) + (scheme.policy ? 1 : 0);
  const condSummary = condCount ? `${condCount} 条约束，对全部奖励项生效` : '未设置约束';
  const hasRegistry = scheme.participants.scopes.length > 1 || (scheme.statPeriods?.length ?? 0) > 0;
  const trialStale = !!trial && trial.ruleKey !== ruleKeyOf(scheme);

  const section = (key: OneSec, text: string, children: ReactNode) => {
    const index = ONE_SECTIONS.findIndex(item => item.key === key);
    const count = errorsOf(key);
    return (
      <Section id={secId(key)} title={ONE_SECTIONS[index].label} number={index + 1} summary={text}
        status={!readonly && (count > 0 ? <Tag color="orange" variant="filled">{count} 项待处理</Tag> : <CheckCircleFilled style={{ color: '#52c41a' }} aria-label="无待处理项" />)}
        open={expanded.has(key)} onToggle={() => setExpanded(sections => {
          const next = new Set(sections);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        })}>
        {children}
      </Section>
    );
  };

  const jumpFromPreview = (key: OneSec) => {
    if (!dockPreview) setPreview(false);
    jump(key);
  };

  const previewBlock = (key: OneSec, children: ReactNode) => (
    <button type="button" className={`one-pv-block${active === key ? ' active' : ''}`} onClick={() => jumpFromPreview(key)}>
      <div className="one-pv-title">{ONE_SECTIONS.find((item) => item.key === key)!.label}</div>
      {children}
    </button>
  );

  const previewContent = preview && (
    <>
      <div className="one-pv-name">{b.name || '未填写方案名称'}</div>
      {previewBlock('base', <>
        <div className="narr-line">{schemeOneLine(scheme)}</div>
        {schemeTargetLines(scheme, true).map((line, index) => <div key={index} className="narr-line">{line}</div>)}
        {summary.slice(0, 2).map(([label, value]) => <div key={label} className="narr-line">{label}：{value}</div>)}
      </>)}
      {previewBlock('reward', scheme.rewards.length ? scheme.rewards.map((reward, index) => (
        <div key={reward.id} className={`one-pv-reward${openRid === reward.id ? ' editing' : ''}`}>
          <div className="one-pv-reward-name">{index + 1}. {reward.name}</div>
          {rewardNarrative(reward, scheme).map((part) => (
            <div key={part.title}><span className="narr-title">{part.title}　</span>{part.lines.map((line, k) => <div key={k} className="narr-line">{line}</div>)}</div>
          ))}
        </div>
      )) : <div className="narr-line one-pv-empty">尚未设置奖励项</div>)}
      {previewBlock('cond', <>
        <div className="narr-line">{personLabel}：{summary[3][1]}</div>
        <div className="narr-line">保单约束：{productLine || '不限'}</div>
        {scheme.policy && <div className="narr-line">业绩日期要求：{policyText(scheme.policy, scheme)}</div>}
      </>)}
      {previewBlock('pay', settleLines.length
        ? settleLines.map((line, index) => <div key={index} className="narr-line">{line}</div>)
        : <div className="narr-line one-pv-empty">未设置</div>)}
      {previewBlock('cost', <>
        <div className="narr-line">预算金额：{budgetText(b)}</div>
        <div className="narr-line">预算科目：{b.budgetSubject ?? '未填写'}</div>
        {quota.map((line) => <div key={line} className="narr-line">{line}</div>)}
        {trial && <div className="narr-line">试算依据：{trial.start} 至 {trial.end} 历史数据{trialStale ? '（规则已变更）' : ''}</div>}
      </>)}
    </>
  );

  return (
    <div className={`one-page${dockPreview && preview ? ' with-preview' : ''}`}>
      {/* ---------------- 左：导航定位 ---------------- */}
      <nav className="one-nav" aria-label="方案配置栏目">
        {ONE_SECTIONS.map(({ key, label }, index) => {
          const count = errorsOf(key);
          return (
            <div key={key}>
              <button type="button" className={`one-nav-item${active === key ? ' active' : ''}`} aria-current={active === key ? 'true' : undefined} onClick={() => jump(key)}>
                <span className={`step-no ${readonly ? 'neutral' : count ? 'todo' : 'ok'}`}>{index + 1}</span>
                <span style={{ flex: 1 }}>{label}</span>
                {!readonly && count > 0 && <Badge count={count} size="small" color="#f59e0b" />}
              </button>
              {key === 'reward' && scheme.rewards.map((reward) => (
                <Tooltip key={reward.id} title={reward.name} placement="right" trigger={['hover', 'focus']}>
                  <button type="button" className={`one-nav-item one-nav-sub${openRid === reward.id ? ' active' : ''}`}
                    aria-current={openRid === reward.id ? 'location' : undefined} onClick={() => openReward(reward.id)}>
                    <span className="one-nav-reward-name">{reward.name}</span>
                  </button>
                </Tooltip>
              ))}
            </div>
          );
        })}
        <Button size="small" type="text" className="one-preview-toggle" aria-expanded={preview} icon={preview ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setPreview(!preview)}>
          {preview ? '收起方案预览' : '显示方案预览'}
        </Button>
        <button type="button" className="one-nav-item one-nav-measures" aria-haspopup="dialog" aria-expanded={statOpen && statKey === 'measures'}
          onClick={() => { setStatTab('measures'); setStatManual(true); }}>
          <ProfileOutlined /><span>引用指标汇总（{indicatorCount}）</span>
        </button>
      </nav>

      {/* ---------------- 中：六个栏目 ---------------- */}
      <div className="one-main">
        {section('base', '名称、方案期间和奖励对象', <>
          <Basic only={['overview', 'slim']} />
          <Participants only={['object']} />
          <Fold title="方案目标" summary={targetLines.join('；') || '未设置'} open={targetOpen || targetForced} onToggle={() => setTargetOpen(!(targetOpen || targetForced))}>
            <Basic only={['target']} />
          </Fold>
          <Fold title="备注、承接关系与附件" summary="按需填写" open={moreOpen || moreForced} onToggle={() => setMoreOpen(!(moreOpen || moreForced))}>
            <Basic only={['note', 'undertake', 'files']} />
          </Fold>
        </>)}

        {section('reward', scheme.rewards.length ? `${scheme.rewards.length} 个奖励项` : '尚未设置奖励项',
          <>
            <Rewards inline={{ openId: openRid, editor: (rid) => <RewardEditor key={rid} rewardId={rid} embedded /> }} />
            <Settlement only={['relations']} />
          </>
        )}

        {section('cond', condSummary, <>
          <Participants only={['constraints']} />
          <Fold title="与同期其他方案的关系" summary="默认可重复享受" open={crossOpen || crossForced} onToggle={() => setCrossOpen(!(crossOpen || crossForced))}>
            <Settlement only={['cross']} />
          </Fold>
        </>)}

        {section('pay', '发放安排、领取与分配、退出与追回',
          <Settlement only={['arrangement', 'release', 'payee', 'clawbacks', 'explain']} />
        )}

        {section('cost', `预算金额 ${budgetText(b)}`, <>
          <Card size="small" style={{ marginBottom: 12 }} title="历史数据试算"
            extra={<Button type="primary" ghost icon={<FundProjectionScreenOutlined />} onClick={() => nav(`${base}/trial`)}>{readonly ? '查看试算' : trial ? '重新试算' : '进入试算'}</Button>}>
            <Typography.Paragraph type="secondary" style={{ marginBottom: trial ? 8 : 0 }}>
              选取一段历史业绩区间，按本方案当前规则对该区间的实际业务数据进行测算，结果作为预算金额的依据。
            </Typography.Paragraph>
            {trial && <Flex gap={8} wrap align="center">
              <span>试算区间 {trial.start} 至 {trial.end}</span>
              <Typography.Text type="secondary">登记于 {trial.at}</Typography.Text>
              {trialStale
                ? <Tag color="orange" variant="filled">规则已变更，建议重新试算</Tag>
                : <Tag variant="filled">与当前规则一致</Tag>}
              {!!trial.adjustments?.length && <Tag variant="filled">试算调整 {trial.adjustments.length} 项</Tag>}
              <Tag variant="filled">预计投入 {yuanText(trialResult(scheme, trial).total)} 元</Tag>
            </Flex>}
          </Card>
          <Basic only={['budget']} />
          <Settlement only={['cap']} />
          <QuotaBoard scheme={scheme} readonly={readonly} update={update} />
        </>)}

        {section('check', '检查结果、统计口径和待明确事项',
          <Review embedded />
        )}
      </div>

      {/* ---------------- 右：方案预览 ---------------- */}
      {dockPreview && preview && <aside className="one-preview" aria-label="方案预览">
        <div className="one-pv-head">
          <b>方案预览</b>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>随配置实时生成</Typography.Text>
        </div>
        {previewContent}
      </aside>}
      {!dockPreview && <Drawer title="方案预览" open={preview} onClose={() => setPreview(false)} size="min(400px, 100vw)" destroyOnHidden>
        {previewContent}
      </Drawer>}

      {/* ---------------- 指标取值设置 ---------------- */}
      <Drawer title="引用指标汇总" size="min(880px, 100vw)" open={statOpen} onClose={closeStat}
        extra={!readonly && <Button type="primary" ghost onClick={() => hub?.openNew()}>从指标库引用</Button>}>
        <Typography.Paragraph type="secondary">
          方案期间：{periodText({ mode: 'scheme' }, scheme)}
        </Typography.Paragraph>
        <Tabs activeKey={hasRegistry ? statKey : 'measures'} onChange={setStatTab} items={[
          { key: 'measures', label: `本方案指标（${indicatorCount}）`, children: <Measures embedded /> },
          ...(hasRegistry ? [{ key: 'scopes', label: '已用到的统计对象与时间', children: <Participants only={['scopes', 'periods']} /> }] : []),
        ]} />
      </Drawer>
    </div>
  );
}
