/**
 * 方案工作区外壳：顶部方案信息条 + 左侧步骤导航 + 内容区 + 底部操作栏
 *
 *  - 左侧导航：① 基本信息 → ② 对象与范围 → ③ 奖励项 → ④ 兑现与控制 → ⑤ 检查与提交，可任意跳转；底部操作栏提供“上一步 / 下一步”。
 *  - 指标在用到的位置引用（components/MeasureHub.tsx）：从指标库选择或当场新建，本方案引用的指标由系统汇总到“引用指标汇总”；选择、构建与口径查看窗口全工作区唯一，由本外壳承载。
 *  - 序号颜色表示检查状态：绿 = 无必须处理项，红 = 存在必须处理项。
 *  - 只读：非草稿状态、不在当前用户办理范围或无方案编辑权限（plan.edit）时只读；审批中不提供修改入口；
 *    已立项、执行中可“发起方案变更”生成变更草稿（须填写变更原因）。
 *  - 提交立项：确认弹窗列出方案名称、编码、预算与占用、后续流程、提交时需说明项与待明确事项，设统一的提交说明。
 * 导航与九维的对应：基本信息 D01 / 对象与范围 D02+方案级 D05 / 奖励项 D02粒度+D05+D06～D08（所用指标 D03+D04）/ 兑现与控制 D06兑现+D09
 */
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Alert, App, Badge, Breadcrumb, Button, DatePicker, Descriptions, Divider, Flex, Input, Modal, Result, Space, Tag, Tooltip, Typography } from 'antd';
import dayjs from 'dayjs';
import { ArrowLeftOutlined, SaveOutlined, SendOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MeasureUse, PeriodSpec, Scheme } from '@/types/scheme';
import { indicators } from '@/mock/library';
import { useStore } from '@/store';
import { useAct, useLC } from '@/store/lifecycle';
import { BizError, createChangeDraft, isReturned, submitChange, type World } from '@/utils/engine';
import { hasPerm } from '@/utils/guard';
import { addDays, canOperate } from '@/utils/lc';
import { confirmCopyDate, copyDateKey, copyDatePending, issueOfReward, type Issue } from '@/utils/checks';
import { configurationIssues, submissionReviewKey } from '@/utils/submissionChecks';
import { SchemeStatusTag } from '@/components/common';
import { SubmissionFindings } from '@/components/SubmissionFindings';
import { MeasureHubCtx, type MeasureHub } from '@/components/MeasureHub';
import { NewPeriodModal } from '@/components/NewPeriodModal';
import { DefView, IndicatorBuilder, IndicatorPickModal, LevelTag, type BuilderSeed, type Picked } from '@/components/IndicatorKit';
import { adjustCommon, defOfMeasure, refName, refState, referBase, referCommon, referIndicator, refreshRef, replaceRef, replaceWithBase, replaceWithCommon, type MeasureEditTarget } from '@/utils/indicatorLib';
import { CommonAdjust } from '@/components/CommonIndicatorKit';
import { commonById } from '@/mock/library';
import { boot, hasSavedScheme, persistFailed, refreshSavedWorld, retrySave } from '@/store/boot';
import { ConditionDefaultsCtx, CopyReviewCtx } from '@/components/ConditionBuilder';
import { pruneBlankConditions } from '@/utils/conditions';
import { budgetOccupyText, budgetText, periodText, scopeLabelFor } from '@/utils/describe';
import { measureLocations } from '@/utils/measureUsage';
import { currentSubmitNote, warningCheckKey } from '@/utils/submissionNote';
import { syncFollowPeriods, addScope, addStatPeriod, caliberList, ensureVariant, inheritsPolicy, policyText, sameCaliber } from '@/utils/fixedRules';
import type { Master, User } from '@/types/lifecycle';
import { OneNavigation } from '@/components/OneNavigation';
import { issuePath, oneRewrite } from '@/utils/onePage';

export interface SchemeCtx {
  scheme: Scheme;
  master?: Master;
  issues: Issue[];
  update: (mutate: (d: Scheme) => void) => void;
  readonly: boolean;
}
export const useScheme = () => useOutletContext<SchemeCtx>();

/** 主流程步骤（顺序即“上一步 / 下一步”的顺序） */
/**
 * 已经过的步骤（按方案记，页面会话内有效）。
 * 必须处理项只在“已离开的步骤”上标红；还没填到的步骤不提前报错。进入过“检查与提交”后全部按检查结果显示。
 */
const passedSteps = new Map<string, Set<string>>();
const ONE_PAGE = typeof __ONE_PAGE__ !== 'undefined' && __ONE_PAGE__;

const STEPS = [
  { key: 'basic', label: '基本信息' },
  { key: 'participants', label: '对象与范围' },
  { key: 'rewards', label: '奖励项' },
  { key: 'settlement', label: '兑现与控制' },
  { key: 'review', label: '检查与提交' },
] as const;

export default function SchemeShell() {
  const { modal, message } = App.useApp();
  const { id } = useParams();
  const { getScheme, updateScheme, schemes, persistenceError } = useStore();
  const scheme = getScheme(id);
  const nav = useNavigate();
  const loc = useLocation();
  const [periodAsk, setPeriodAsk] = useState<{ onAdded: (period: PeriodSpec) => void } | null>(null);
  const [pick, setPick] = useState<{ onSaved?: (id: string) => void; initialSearch?: string; ownOrg?: boolean; use?: MeasureUse; replace?: MeasureEditTarget } | null>(null);
  const [builder, setBuilder] = useState<{ seed?: BuilderSeed } | null>(null);
  const [detail, setDetail] = useState<MeasureEditTarget | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitNote, setSubmitNote] = useState('');
  const [submitTried, setSubmitTried] = useState(false);
  const [saveConflict, setSaveConflict] = useState<{ schemeId: string; savedVersion: boolean }>();
  const [submitReview, setSubmitReview] = useState<{ schemeId: string; key: string }>();
  const { lc, today, user, can: lcCan } = useLC();
  const act = useAct();
  const [effective, setEffective] = useState('');

  const masterId = lc.runtimes.find((r) => r.schemeId === scheme?.id)?.masterId
    ?? (scheme?.change && lc.runtimes.find((r) => r.schemeId === scheme.change?.fromId)?.masterId);
  const master = lc.masters.find((m) => m.id === masterId);
  const issues = useMemo(() => (scheme ? configurationIssues(scheme, undefined, master, schemes) : []), [scheme, master, schemes]);
  const reviewKey = useMemo(() => scheme ? submissionReviewKey(scheme, master) : '', [scheme, master]);
  useLayoutEffect(() => {
    const params = new URLSearchParams(loc.search);
    const focus = params.get('focus');
    const control = params.get('control');
    if (!focus) {
      // 一屏版在同一页面内定位，由页面自行滚动
      if (!/\/one$/.test(loc.pathname) || !loc.search) window.scrollTo({ top: 0 });
      return;
    }
    let controlFrame: number | undefined;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(focus);
      if (target) {
        const openControl = target.querySelector<HTMLButtonElement>('button[aria-expanded]');
        if (openControl?.getAttribute('aria-expanded') === 'false') openControl.click();
        target.scrollIntoView({ block: 'center' });
        if (!openControl && target.tabIndex < 0) target.tabIndex = -1;
        (openControl ?? target).focus({ preventScroll: true });
        if (control) controlFrame = requestAnimationFrame(() => {
          const input = document.getElementById(control);
          if (!input || !target.contains(input) || !input.getClientRects().length) return;
          const field = input.matches(':disabled') ? input.closest('td') ?? input : input;
          if (field !== input) field.tabIndex = -1;
          field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          field.focus({ preventScroll: true });
        });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (controlFrame !== undefined) cancelAnimationFrame(controlFrame);
    };
  }, [loc.pathname, loc.search, loc.key]);

  /* 两个版本分端口运行：一屏版只走一屏页面，分步版只走分步页面 */
  const stepPath = /^\/schemes\/[^/]+\/(basic|participants|measures|rewards|settlement|review)(\/|$)/.test(loc.pathname);
  const onePath = /^\/schemes\/[^/]+\/one(\/|$)/.test(loc.pathname);
  useEffect(() => {
    if (!id) return;
    if (ONE_PAGE && stepPath) nav(oneRewrite(loc.pathname + loc.search), { replace: true });
    else if (!ONE_PAGE && onePath) nav(`/schemes/${id}/basic`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname, loc.search, id]);

  if (!scheme) return <Result status="404" title="当前浏览器未找到该方案"
    subTitle="试用草稿保存在创建时使用的浏览器中。请用原浏览器打开链接，或在方案中心新建草稿。"
    extra={<Button onClick={() => nav('/plans')}>返回方案中心</Button>} />;

  // 只读：非草稿；或不在办理范围（本机构、本渠道）；或无方案编辑权限
  const inScope = canOperate(user, scheme.basic.orgId, scheme.basic.channel);
  const editable = inScope && lcCan('plan.edit');
  const readonly = scheme.status !== 'draft' || !editable;
  const returnedDoc = readonly ? undefined : lc.docs.find((doc) => doc.createdBy === user.id && isReturned(doc) &&
    (doc.type === 'initiation' && doc.schemeIds.includes(scheme.id) || doc.type === 'change' && doc.payload.draftId === scheme.id));
  const errorsOf = (sec: Issue['section'], rid?: string) => issues.filter((i) => i.level === 'error' && i.section === sec && (!rid || issueOfReward(i, rid))).length;
  const errs = issues.filter((i) => i.level === 'error');
  const rewardErr = (rid: string) => errs.filter((i) => issueOfReward(i, rid)).length;
  const measureOnlyErr = errs.filter((i) => i.section === 'measures' && !i.rewardIds?.length).length;
  const base = `/schemes/${scheme.id}/`;
  const sub = loc.pathname.startsWith(base) ? loc.pathname.slice(base.length) : '';
  const at = (p: string) => sub === p;
  const errCount = issues.filter((i) => i.level === 'error').length;
  // 指标类问题：被奖励项引用的计入对应奖励项；未被奖励项引用的在“引用指标汇总”提示
  const stepErrors: Record<string, number> = {
    basic: errorsOf('basic'), participants: errorsOf('participants'), rewards: errs.filter((i) => i.section === 'rewards' || (i.section === 'measures' && i.rewardIds?.length)).length,
    settlement: errorsOf('settlement'), review: errCount,
  };

  /* ---------- 上一步 / 下一步 ---------- */
  const curKey = sub.split('/')[0];
  const rid = sub.startsWith('rewards/') ? sub.slice('rewards/'.length) : undefined;
  const stepIdx = STEPS.findIndex((s) => s.key === curKey);
  let prev: { to: string; label: string } | undefined;
  let next: { to: string; label: string } | undefined;
  if (rid) {
    // 奖励项配置页：在奖励项之间前后移动，最后一个奖励项的下一步是“兑现与控制”
    const i = scheme.rewards.findIndex((r) => r.id === rid);
    prev = i > 0 ? { to: `rewards/${scheme.rewards[i - 1].id}`, label: scheme.rewards[i - 1].name } : { to: 'rewards', label: '奖励项列表' };
    next = i >= 0 && i < scheme.rewards.length - 1 ? { to: `rewards/${scheme.rewards[i + 1].id}`, label: scheme.rewards[i + 1].name } : { to: 'settlement', label: '兑现与控制' };
  } else if (stepIdx >= 0) {
    if (stepIdx > 0) prev = { to: STEPS[stepIdx - 1].key, label: STEPS[stepIdx - 1].label };
    if (stepIdx < STEPS.length - 1) next = { to: STEPS[stepIdx + 1].key, label: STEPS[stepIdx + 1].label };
  } else if (curKey === 'measures') {
    prev = { to: 'rewards', label: '奖励项' };
    next = { to: 'review', label: '检查与提交' };
  }
  /** 一屏版（与分步版并行）：one 为一屏配置页，one/trial 为历史数据试算页 */
  const one = curKey === 'one';
  const trial = sub === 'one/trial';
  const go = (to: string) => { if (one) { nav(oneRewrite(base + to)); return; } nav(base + to); window.scrollTo({ top: 0 }); };

  /* ---------- 检查提示的出现时机；离开页面时收回未填写的空条件行 ---------- */
  const [, bump] = useState(0);
  const lastSub = useRef<string | null>(null);
  const passed = passedSteps.get(scheme.id) ?? new Set<string>();
  useEffect(() => {
    const before = lastSub.current;
    lastSub.current = sub;
    const set = passedSteps.get(scheme.id) ?? new Set<string>();
    passedSteps.set(scheme.id, set);
    const size = set.size;
    if (before && before !== sub) { set.add(before); if (before.split('/')[0] !== sub.split('/')[0]) set.add(before.split('/')[0]); }
    if (sub === 'review') set.add('review');
    if (set.size !== size) bump((n) => n + 1);
    if (before && before !== sub && !readonly && pruneBlankConditions(structuredClone(scheme))) updateScheme(scheme.id, (x) => { pruneBlankConditions(x); });
    // 只在切换页面时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, scheme.id]);
  const checked = passed.has('review');
  const due = (key: string) => checked || passed.has(key);

  const ctx: SchemeCtx = { scheme, master, issues, readonly, update: (m) => { if (!readonly) updateScheme(scheme.id, (x) => { m(x); syncFollowPeriods(x); x.settlement.method ??= 'auto'; }); } };

  /* ---------- 指标引用：全工作区唯一的“选择指标”窗口、指标构建界面与口径查看窗口 ---------- */
  const lib = lc.indicators;
  /** 在方案副本上先算出结果指标 id，再提交同样的修改（id 生成规则是确定的） */
  const mutateForId = (fn: (x: Scheme) => string): string => {
    const id = fn(structuredClone(scheme));
    updateScheme(scheme.id, (x) => { fn(x); });
    return id;
  };
  const confirmUnitChange: MeasureHub['confirmUnitChange'] = (previous, next, apply) => {
    if (!previous || !next || previous === next) { apply(); return; }
    modal.confirm({
      title: '指标单位将变化',
      content: <>从「{previous}」变为「{next}」。已填写的单价、门槛和上限仍按原数值保留，请核对是否适用于新单位。</>,
      okText: '保留数值并更换', cancelText: '取消', focusable: { autoFocusButton: 'cancel' }, onOk: apply,
    });
  };
  const hub: MeasureHub = {
    readonly,
    confirmUnitChange,
    openNew: (onSaved, use, seed, initialSearch) => {
      if (readonly) return;
      // 兼容旧字段入口；新增引用按当前指标库选择。
      if (seed?.source?.indicatorId) {
        const baseId = seed.source.indicatorId;
        const basis = indicators.find(i => i.id === baseId);
        const successor = commonById(basis?.successor?.to ?? undefined);
        if (basis?.retired && (!successor || successor.mode === 'complex')) {
          setPick({ use, initialSearch: successor?.name ?? basis.name, ownOrg: seed.scopeId === 'ownOrg', onSaved });
          return;
        }
        const id = mutateForId(x => {
          const mid = successor ? referCommon(x, successor.id) : referBase(x, baseId);
          return mid && seed.scopeId === 'ownOrg' && x.participants.objectType === 'person'
            ? ensureVariant(x, mid, { newScope: { relation: 'ownOrg', level: '支公司' } }) : mid;
        });
        if (id) onSaved?.(id);
        return;
      }
      setPick({ onSaved, use, initialSearch });
    },
    openEdit: (mid, context) => {
      if (scheme.measures.some((x) => x.id === mid)) setDetail({ measureId: mid, rewardId: context?.rewardId });
    },
    scheme,
    registerPeopleScope: (relation) => {
      if (readonly) return;
      let id: string | undefined;
      updateScheme(scheme.id, draft => { id = addScope(draft, relation); });
      return id;
    },
    newPeriod: (onAdded) => { if (!readonly) setPeriodAsk({ onAdded }); },
    variant: (baseId, take) => {
      if (readonly) return baseId;
      const id = ensureVariant(structuredClone(scheme), baseId, take);
      if (!scheme.measures.some((m) => m.id === id)) updateScheme(scheme.id, (x) => { ensureVariant(x, baseId, take); });
      return id;
    },
  };
  const updateReference = (edit: (draft: Scheme) => boolean, success: string) => {
    if (readonly) return;
    let applied: boolean | undefined;
    updateScheme(scheme.id, (draft) => { applied = edit(draft); });
    if (applied) message.success(success);
    else if (applied === false) message.warning('当前引用已变更，请重新打开指标口径。');
  };
  /** 选定指标：引用到方案并回填发起位置；更换时沿用入口指定的范围。 */
  const applyPick = (p: Picked, library = lib) => {
    const cur = pick;
    if (!cur) return;
    const nextUnit = p.kind === 'custom' ? p.ci.def.unitLabel : p.kind === 'common' ? commonById(p.id)?.unit : indicators.find((item) => item.id === p.indicatorId)?.unit;
    const rewardUse = cur.use?.kind === 'reward' ? cur.use : undefined;
    setBuilder(null);
    if (rewardUse?.requiredUnit && rewardUse.requiredUnit !== nextUnit) {
      message.error(`请选择单位为「${rewardUse.requiredUnit}」的指标。`);
      return;
    }
    setPick(null);
    if (cur.replace) {
      const { measureId, rewardId } = cur.replace;
      confirmUnitChange(scheme.measures.find((m) => m.id === measureId)?.unitLabel, nextUnit, () => {
        updateReference((x) => p.kind === 'custom'
          ? replaceRef(x, measureId, p.ci, library, rewardId)
          : p.kind === 'common' ? replaceWithCommon(x, measureId, p.id, rewardId)
            : replaceWithBase(x, measureId, p.indicatorId, rewardId),
        rewardId ? '已更换本奖励项的指标' : '已更换方案内各处引用');
      });
      return;
    }
    confirmUnitChange(rewardUse?.previousUnit, nextUnit, () => {
      const id = mutateForId(x => {
        const mid = p.kind === 'custom' ? referIndicator(x, p.ci, library) : p.kind === 'common' ? referCommon(x, p.id) : referBase(x, p.indicatorId);
        return mid && cur.ownOrg && x.participants.objectType === 'person'
          ? ensureVariant(x, mid, { newScope: { relation: 'ownOrg', level: '支公司' } }) : mid;
      });
      if (id) cur.onSaved?.(id);
    });
  };
  /** 新建指标保存后：已启用的直接引用；待复核的总部下发指标启用后方可引用 */
  const afterBuilt = (ciId: string) => {
    const library = boot().lc.indicators;
    const ci = library.find((x) => x.id === ciId);
    setBuilder(null);
    if (!ci) return;
    if (ci.status !== 'active') { message.info('指标已保存，复核通过并启用后方可引用'); return; }
    applyPick({ kind: 'custom', ci }, library);
  };
  const detailM = detail ? scheme.measures.find((m) => m.id === detail.measureId) : undefined;
  const detailReward = detail?.rewardId ? scheme.rewards.find((reward) => reward.id === detail.rewardId) : undefined;
  const detailState = detailM ? refState(lib, detailM) : undefined;
  const detailUses = detailM ? [...new Set((detailReward ? [detailM] : sameCaliber(scheme, detailM)).flatMap((m) => measureLocations(scheme, m.id)))] : [];

  /* ---------- 方案变更：已立项、执行中的版本生成变更草稿 ---------- */
  const canChange = ['approved', 'running', 'settling'].includes(scheme.status) && inScope && lcCan('plan.change');
  const hasCode = !!scheme.code && !scheme.code.startsWith('（');
  const related = schemes.filter((x) => x.id === scheme.id || (hasCode && x.code === scheme.code));
  const activeDraft = related.find((x) => x.status === 'draft' && x.version > scheme.version);
  const nextVersion = Math.max(scheme.version, ...related.map((x) => x.version)) + 1;
  const createChange = () => {
    const reason = changeReason.trim();
    if (!reason) { message.error('请填写变更原因'); return; }
    const draftId = act((c) => createChangeDraft(c, scheme.id, reason), `已生成变更草稿 v${nextVersion}`);
    if (!draftId) return;
    setChangeOpen(false);
    nav(`/schemes/${draftId}/basic`);
  };

  /* ---------- 提交立项 / 提交变更审批 ---------- */
  const warns = issues.filter((i) => i.level === 'warn');
  const savedNote = currentSubmitNote(scheme, warns);
  const hasSaveConflict = persistenceError && saveConflict?.schemeId === scheme.id;
  const summaryUrl = `/schemes/${scheme.id}/review?tab=preview`;
  const submitReviewChanged = submitReview?.schemeId !== scheme.id || submitReview.key !== reviewKey;
  const confirmSubmitReview = () => setSubmitReview({ schemeId: scheme.id, key: reviewKey });
  const changeFrom = scheme.change ? schemes.find((x) => x.id === scheme.change!.fromId) : undefined;
  const saveDraft = () => {
    const result = retrySave({ schemeId: scheme.id, user });
    if (result === 'saved') {
      setSaveConflict(undefined);
      message.success('草稿已保存');
    } else if (result === 'conflict') {
      setSaveConflict({ schemeId: scheme.id, savedVersion: hasSavedScheme(scheme.id) });
      requestAnimationFrame(() => document.getElementById('draft-save-conflict')?.scrollIntoView({ block: 'nearest' }));
    } else {
      message.error('草稿仍未保存。请检查浏览器存储后重试。');
    }
  };
  const openSubmit = () => {
    if (persistFailed()) { message.warning('请先保存草稿，再提交。'); return; }
    if (errCount) {
      modal.warning({ title: '存在必须处理项', content: `请先处理 ${errCount} 项必须处理项，再提交。`, okText: '查看检查结果', onOk: () => go('review') });
      return;
    }
    if (submitReview?.schemeId !== scheme.id) {
      setSubmitNote(savedNote ?? '');
      confirmSubmitReview();
    }
    setSubmitTried(false);
    setSubmitOpen(true);
  };
  const reviewedDraft = (world: World, operator: User) => {
    const draft = world.schemes.find(item => item.id === scheme.id);
    if (!draft || draft.status !== 'draft' || !canOperate(operator, draft.basic.orgId, draft.basic.channel) || !hasPerm(world.lc, operator, 'plan.edit')) {
      throw new BizError('当前方案状态或办理权限已变化，请返回检查。');
    }
    const runtime = world.lc.runtimes.find(item => item.schemeId === draft.id)
      ?? world.lc.runtimes.find(item => item.schemeId === draft.change?.fromId);
    const currentMaster = world.lc.masters.find(item => item.id === runtime?.masterId);
    if (!currentMaster) throw new BizError('当前方案所属主方案不可用，请核对归属。');
    const findings = configurationIssues(draft, runtime, currentMaster, world.schemes);
    if (findings.some(issue => issue.level === 'error')) throw new BizError('当前方案有必须处理项，请返回检查。');
    if (submitReview?.schemeId !== draft.id || submitReview.key !== submissionReviewKey(draft, currentMaster)) {
      throw new BizError('方案配置已变更，请重新核对。');
    }
    return { draft, findings, masterId: currentMaster.id };
  };
  const doSubmit = () => {
    if (persistFailed()) { message.warning('请先保存草稿，再提交。'); return; }
    setSubmitTried(true);
    let latest: ReturnType<typeof reviewedDraft>;
    try {
      latest = reviewedDraft(refreshSavedWorld(), user);
    } catch (error) {
      if (!(error instanceof BizError)) throw error;
      message.warning(error.message);
      return;
    }
    const note = submitNote.trim() || undefined;
    const requiredKey = warningCheckKey(latest.findings);
    if (requiredKey && !note) return;
    const checkKey = note ? requiredKey : undefined;
    const saveNote = (draft: Scheme) => { draft.submitNote = note; draft.submitNoteCheckKey = checkKey; };
    updateScheme(scheme.id, saveNote);
    if (persistFailed()) {
      setSubmitOpen(false);
      message.warning('提交说明尚未保存，请保存草稿后重新核对。');
      return;
    }
    const saved = boot().schemes.find(item => item.id === scheme.id);
    if (!saved || saved.submitNote !== note || saved.submitNoteCheckKey !== checkKey) {
      message.warning('提交说明未能保存，请重新核对当前配置。');
      return;
    }
    if (latest.draft.change) {
      // 变更草稿：直接生成方案变更单进入审批；审批通过后新版本自生效日期起生效
      const id = act(c => {
        const current = reviewedDraft(c.w, c.user);
        if (current.draft.submitNote !== note || current.draft.submitNoteCheckKey !== checkKey) {
          throw new BizError('提交说明已由其他页签更新，请重新核对。');
        }
        return submitChange(c, scheme.id, effective || addDays(today, 1), note ?? '');
      }, '方案变更单已提交');
      if (!id) return;
      setSubmitOpen(false);
      nav(`/docs/${id}`);
    } else {
      setSubmitOpen(false);
      nav(`/plans/${latest.masterId}?submit=${scheme.id}`);
    }
  };

  const no = (n: number | string, errors: number, key: string) => <span className={`step-no ${readonly ? 'neutral' : !errors ? 'ok' : due(key) ? 'err' : 'todo'}`}>{n}</span>;
  const savedAt = scheme.updatedAt.match(/(\d{1,2}:\d{2})/)?.[1];
  const readonlyTip = scheme.status === 'reviewing' ? '审批中，当前版本只读'
    : scheme.status === 'draft' ? (inScope ? '无方案编辑权限，仅可查看' : '不在办理范围，仅可查看')
      : canChange ? '当前版本只读，修改请发起方案变更' : '当前版本只读';

  const copyReview = {
    pending: (cid: string) => copyDatePending(scheme, copyDateKey.condition(cid)),
    confirm: (cid: string) => { if (!readonly) updateScheme(scheme.id, (x) => confirmCopyDate(x, copyDateKey.condition(cid))); },
  };

  return (
    <MeasureHubCtx.Provider value={hub}>
     <CopyReviewCtx.Provider value={copyReview}>
     <ConditionDefaultsCtx.Provider value={{ channel: scheme.basic.channel }}>
      <div>
        <div className="scheme-top">
          <Flex justify="space-between" align="center">
            <div>
              <Flex align="center" gap={12} wrap>
                {master && <Button size="small" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={() => nav(`/plans/${master.id}`)}>返回主方案</Button>}
                <Breadcrumb items={[
                  { title: <a onClick={() => nav('/plans')}>方案中心</a> },
                  ...(master ? [{ title: <a onClick={() => nav(`/plans/${master.id}`)}>{master.name}</a> }] : []),
                  { title: <a onClick={() => nav(`/archive/${scheme.change?.fromId ?? scheme.id}`)}>{scheme.basic.name}</a> },
                  { title: '方案配置' },
                ]} />
              </Flex>
              <Space style={{ marginTop: 4 }}>
                <Typography.Text strong style={{ fontSize: 16 }}>{scheme.basic.name}</Typography.Text>
                <SchemeStatusTag status={scheme.status} />
                <Tag variant="filled">{scheme.status === 'draft' && (scheme.change || scheme.version > 1) ? '变更草稿 ' : ''}v{scheme.version}</Tag>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>编号 {hasCode ? scheme.code : '提交立项时生成'}　·　{scheme.updatedBy} 更新于 {scheme.updatedAt}</Typography.Text>
              </Space>
              {scheme.change && scheme.status === 'draft' && <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>基于 v{scheme.change.fromVersion} 发起方案变更，变更原因：{scheme.change.reason}</Typography.Text></div>}
            </div>
            <Space wrap>
              {readonly && <Tag color="warning">{readonlyTip}</Tag>}
            </Space>
          </Flex>
        </div>
        <div className="scheme-body">
          {!one && <div className="scheme-nav">
            <div className="nav-caption">方案配置</div>
            {STEPS.map((s, i) => (
              <div key={s.key}>
                <button type="button" aria-current={at(s.key) ? 'page' : undefined} className={`nav-item ${at(s.key) ? 'active' : ''}`} style={{ width: '100%', border: 'none', textAlign: 'left' }} onClick={() => go(s.key)}>
                  {no(i + 1, stepErrors[s.key], s.key)}
                  <Typography.Text ellipsis style={{ color: 'inherit', fontWeight: 'inherit', flex: 1 }}>{s.key === 'review' && readonly ? '配置复核' : s.label}{s.key === 'rewards' ? `（${scheme.rewards.length}）` : ''}</Typography.Text>
                  {!readonly && stepErrors[s.key] > 0 && s.key !== 'review' && due(s.key) && <Badge count={stepErrors[s.key]} size="small" />}
                </button>
                {s.key === 'rewards' && curKey === 'rewards' && scheme.rewards.map((r) => {
                  const e = rewardErr(r.id);
                  return (
                    <button type="button" aria-current={at(`rewards/${r.id}`) ? 'page' : undefined} style={{ width: '100%', border: 'none', textAlign: 'left' }} key={r.id} className={`nav-item nav-sub ${at(`rewards/${r.id}`) ? 'active' : ''}`} onClick={() => go(`rewards/${r.id}`)}>
                      <span className="dot" style={{ background: readonly ? '#8b9ab0' : !e ? '#52c41a' : due(`rewards/${r.id}`) ? '#ff4d4f' : '#c3ccd8' }} />
                      <Typography.Text ellipsis style={{ color: 'inherit', fontWeight: 'inherit', flex: 1 }}>{r.name}</Typography.Text>
                      {!readonly && e > 0 && due(`rewards/${r.id}`) && <Badge count={e} size="small" />}
                    </button>
                  );
                })}
              </div>
            ))}
            <Divider style={{ margin: '10px 0 6px' }} />
            <div className="nav-caption">指标核对</div>
            <Tooltip placement="right" title="本方案在各处引用的指标由系统自动汇总到这里，用于核对口径与版本。">
              <button type="button" aria-current={at('measures') ? 'page' : undefined} className={`nav-item nav-aux ${at('measures') ? 'active' : ''}`} style={{ width: '100%', border: 'none', textAlign: 'left' }} onClick={() => go('measures')}>
                <span className="dot" style={{ background: !readonly && measureOnlyErr ? '#ff4d4f' : '#bfbfbf' }} />
                <Typography.Text ellipsis style={{ color: 'inherit', fontWeight: 'inherit', flex: 1 }}>引用指标汇总（{caliberList(scheme).length}）</Typography.Text>
              </button>
            </Tooltip>
          </div>}
          <div className={`scheme-content${readonly ? ' is-readonly' : ''}${one ? ' scheme-content-one' : ''}`}>
            {hasSaveConflict && <div id="draft-save-conflict" style={{ marginBottom: 12, scrollMarginTop: 132 }}>
              <Alert type="warning" showIcon title="草稿保存冲突"
                description={<>
                  <div>{saveConflict?.savedVersion
                    ? '其他页签已有保存记录。本页待保存内容仍在，可对照后继续处理。'
                    : '其他页签已有保存记录。当前找不到此草稿的已保存版本，可先导出本页内容备查。'}</div>
                  <Space wrap style={{ marginTop: 6 }}>
                    <Button size="small" onClick={() => nav(summaryUrl)}>查看本页待保存内容</Button>
                    {saveConflict?.savedVersion && <Link to={summaryUrl} target="_blank" rel="noopener noreferrer">查看已保存版本（新页签）</Link>}
                  </Space>
                </>} />
            </div>}
            {one ? <OneNavigation key={scheme.id}><Outlet context={ctx} /></OneNavigation> : <Outlet context={ctx} />}
          </div>
        </div>
        <div className="action-bar">
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {readonly ? '只读版本' : <>
              {persistenceError ? <Typography.Text type="danger">{hasSaveConflict ? '草稿保存冲突，请先核对' : '修改尚未保存，请点击「保存草稿」重试'}</Typography.Text> : `已自动保存${savedAt ? ` ${savedAt}` : ''}`}　·　
              {!errCount ? <Typography.Text type="success">无必填缺项</Typography.Text>
                : one ? <>
                  <Button type="link" size="small" style={{ color: '#b45309', paddingInline: 4 }} onClick={() => go('review')}>{errCount} 项待处理</Button>
                  {!trial && <Tooltip title="定位到这一项"><Button type="link" size="small" style={{ maxWidth: 420, paddingInline: 4 }} onClick={() => nav(oneRewrite(issuePath(scheme, errs[0])))}>
                    <span className="cell-ellipsis">下一项：{errs[0].text}</span></Button></Tooltip>}
                </>
                : checked ? <Button type="link" size="small" danger onClick={() => go('review')}>{errCount} 项必须处理</Button>
                  : <Tooltip title="提交前需要补齐的内容，可先继续配置，到“检查与提交”统一查看"><Button type="link" size="small" style={{ color: '#6b7280' }} onClick={() => go('review')}>还有 {errCount} 项待完善</Button></Tooltip>}
            </>}
          </Typography.Text>
          <Space>
            {prev && <Tooltip title={`上一步：${prev.label}`}><Button icon={<LeftOutlined />} onClick={() => go(prev!.to)}>上一步</Button></Tooltip>}
            {next && <Button type="primary" ghost={curKey === 'measures'} onClick={() => go(next!.to)} style={{ maxWidth: 260 }}><span className="cell-ellipsis">下一步：{readonly && next.to === 'review' ? '配置复核' : next.label}</span><RightOutlined /></Button>}
            <Divider orientation="vertical" />
            {readonly
              ? canChange && (activeDraft
                ? <Button onClick={() => nav(`/schemes/${activeDraft.id}/basic`)}>打开变更草稿 v{activeDraft.version}</Button>
                : <Button onClick={() => { setChangeReason(''); setChangeOpen(true); }}>发起方案变更</Button>)
              : <Button icon={<SaveOutlined />} onClick={saveDraft}>保存草稿</Button>}
            {returnedDoc && <Button type={curKey === 'review' ? 'primary' : 'default'} onClick={() => nav(`/docs/${returnedDoc.id}`)}>返回原{scheme.change ? '变更单' : '立项单'}</Button>}
            {!readonly && !returnedDoc && (curKey === 'review' || (one && !trial)) && <Tooltip title={persistenceError ? '请先保存草稿，再提交。' : errCount ? `还有 ${errCount} 项必须处理项，处理完成后方可提交；点击检查结果中的条目可直接定位` : undefined}>
              <Button type="primary" icon={<SendOutlined />} disabled={persistenceError || errCount > 0} onClick={openSubmit}>{scheme.change ? '提交变更审批' : '提交立项'}{errCount ? `（${errCount} 项待处理）` : ''}</Button>
            </Tooltip>}
          </Space>
        </div>

        <Modal title="发起方案变更" open={changeOpen} okText="生成变更草稿" cancelText="取消" onCancel={() => setChangeOpen(false)} onOk={createChange} okButtonProps={{ disabled: !changeReason.trim() }}>
          <Alert type="info" showIcon style={{ marginBottom: 12 }} title="方案变更须按原流程重新审批，原版本在变更审批通过前继续有效。" />
          <Typography.Paragraph style={{ marginBottom: 6 }}>将基于当前版本 v{scheme.version} 生成变更草稿 v{nextVersion}。</Typography.Paragraph>
          <Typography.Text strong><span style={{ color: '#ff4d4f', marginRight: 4 }}>*</span>变更原因</Typography.Text>
          <Input.TextArea aria-label="变更原因" rows={3} maxLength={500} showCount value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder="说明变更内容与依据，随变更审批提交" style={{ marginTop: 6 }} />
        </Modal>

        <Modal title={scheme.change ? '提交方案变更' : '提交立项'} open={submitOpen && submitReview?.schemeId === scheme.id} width={680} okText={scheme.change ? '提交变更审批' : '前往立项提交'} cancelText="返回检查" onCancel={() => setSubmitOpen(false)} onOk={doSubmit}
          okButtonProps={{ disabled: readonly || persistenceError || errCount > 0 || submitReviewChanged }}>
          {errCount > 0 ? <Alert type="error" showIcon style={{ marginBottom: 10 }} title={`已有 ${errCount} 项必须处理，请返回检查`} />
            : submitReviewChanged && <Alert type="warning" showIcon style={{ marginBottom: 10 }} title="方案配置已变更，请重新核对"
              description="已输入的说明会保留。请核对当前配置和说明后继续。"
              action={!readonly && <Button size="small" onClick={confirmSubmitReview}>已核对当前配置</Button>} />}
          <Descriptions size="small" column={1} bordered items={[
            { key: 'name', label: '方案名称', children: scheme.basic.name },
            { key: 'code', label: '方案编码', children: hasCode ? scheme.code : '提交立项时生成' },
            { key: 'budget', label: '预算金额 / 预算科目', children: `${budgetText(scheme.basic)} / ${scheme.basic.budgetSubject ?? '未填写'}` },
            ...(scheme.change
              ? [{ key: 'occupy', label: '预算占用', children: budgetOccupyText(scheme, changeFrom) },
                { key: 'eff', label: '变更生效日期', children: <Space><DatePicker aria-label="变更生效日期" allowClear={false} value={dayjs(effective || addDays(today, 1))} disabledDate={(d) => d.format('YYYY-MM-DD') < today} onChange={(d) => setEffective(d ? d.format('YYYY-MM-DD') : '')} /><Typography.Text type="secondary" style={{ fontSize: 12 }}>变更内容自生效日期起向后生效，此前已兑现的结果不受影响</Typography.Text></Space> },
                { key: 'flow', label: '后续流程', children: '确认后生成方案变更单并进入审批；审批通过前原版本继续有效' }]
              : [{ key: 'master', label: '所属主方案', children: master?.name ?? '—' },
                { key: 'flow', label: '后续流程', children: scheme.basic.budgetUnlimited
                  ? '前往主方案填写申报预算，再核对审批路径'
                  : '前往主方案核对申报预算和审批路径' }]),
            ...(scheme.change ? [{ key: 'change', label: '变更原因', children: `基于 v${scheme.change.fromVersion}：${scheme.change.reason}` }] : []),
          ]} />
          <SubmissionFindings scheme={scheme} warnings={warns} master={master} />
          {!savedNote && scheme.submitNote?.trim() && <div className="submission-saved-note">
            <Typography.Text strong>原提交说明（待复核）</Typography.Text>
            <div>{scheme.submitNote}</div>
          </div>}
          <div style={{ margin: '12px 0 6px' }}><Typography.Text strong>提交说明</Typography.Text>{warns.length ? <Typography.Text type="danger">（必填）</Typography.Text> : <Typography.Text type="secondary">（选填）</Typography.Text>}</div>
          <Input.TextArea aria-label="提交说明" rows={3} maxLength={1000} showCount value={submitNote} onChange={(e) => setSubmitNote(e.target.value)}
            status={submitTried && warns.length && !submitNote.trim() ? 'error' : undefined} placeholder="对提交时需说明的事项统一说明，随方案送审" />
          {submitTried && warns.length > 0 && !submitNote.trim() && <div><Typography.Text type="danger" style={{ fontSize: 12 }}>存在提交时需说明项，请填写提交说明</Typography.Text></div>}
        </Modal>

        <IndicatorPickModal key={pick ? 'open-' + (pick.initialSearch ?? '') : 'closed'} initialSearch={pick?.initialSearch} open={!!pick && !builder} use={pick?.use?.kind} channel={scheme.basic.channel} orgId={scheme.basic.orgId}
          requiredUnit={pick?.use?.kind === 'reward' ? pick.use.requiredUnit : undefined}
          title={pick?.replace ? (pick.replace.rewardId ? '更换本奖励项的指标' : '更换方案内各处引用') : undefined}
          onClose={() => setPick(null)} onPick={applyPick} onCreate={(seed) => setBuilder({ seed })} />
        {builder && <IndicatorBuilder open seed={builder.seed} defaultChannel={scheme.basic.channel} schemeOrgId={scheme.basic.orgId} onClose={() => setBuilder(null)} onSaved={afterBuilt} onUseExisting={(ci) => applyPick({ kind: 'custom', ci })} />}
        <NewPeriodModal open={!!periodAsk} scheme={scheme} onCancel={() => setPeriodAsk(null)}
          onOk={(input) => {
            const ask = periodAsk;
            setPeriodAsk(null);
            if (!ask) return;
            const period = addStatPeriod(structuredClone(scheme), input);
            updateScheme(scheme.id, (x) => { addStatPeriod(x, input); });
            ask.onAdded(period);
            message.success(ONE_PAGE ? '已添加统计期间，其他指标可直接选用' : '已添加统计期间，并登记到“对象与范围”');
          }} />

        <Modal title="指标口径" open={!!detailM} width={760} onCancel={() => setDetail(null)} zIndex={1050}
          footer={<Flex justify="space-between">
            <Space>
              {!readonly && detail && detailState?.newer && <Button type="primary" ghost onClick={() => {
                const ci = detailState.ci!;
                const target = detail.rewardId ? { measureId: detail.measureId, rewardId: detail.rewardId } : undefined;
                setDetail(null);
                confirmUnitChange(detailM?.unitLabel, ci.def.unitLabel, () => {
                  updateReference((x) => refreshRef(x, ci, lib, target), `已将${target ? '本奖励项' : '方案内各处'}引用更新到 v${ci.version}`);
                });
              }}>{detail.rewardId ? '更新本项' : '更新方案内各处'}到 v{detailState.ci!.version}</Button>}
              {!readonly && detail && <Button onClick={() => { setPick({ replace: detail }); setDetail(null); }}>{detail.rewardId ? '更换本项指标' : '更换方案内各处引用'}</Button>}
              {!readonly && detail && detailM && lcCan('ind.build') && <Tooltip title={detail.rewardId ? '保存新口径后替换本奖励项所选指标的引用' : '保存新口径后替换方案内同口径的各处引用'}><Button onClick={() => {
                setPick({ replace: detail });
                setBuilder({ seed: { def: defOfMeasure(detailM), paramRefs: detailState?.ci?.paramRefs } });
                setDetail(null);
              }}>调整</Button></Tooltip>}
            </Space>
            <Button onClick={() => setDetail(null)}>关闭</Button>
          </Flex>}>
          {detailM && <>
            <Space wrap style={{ marginBottom: 10 }}>
              <Typography.Text strong style={{ fontSize: 15 }}>{refName(detailM)}</Typography.Text>
              {detailState?.ci ? <><LevelTag level={detailState.ci.level} /><Tag variant="filled">引用版本 v{detailM.ref!.version}</Tag></> : detailM.ref ? <Tag variant="filled">v{detailM.ref.version}</Tag> : <Tag variant="filled">{detailM.source.common ? `常用指标 ${detailM.source.common.id}` : '基础指标'}</Tag>}
              {detailState?.newer && <Tag color="gold">指标中心已有 v{detailState.ci!.version}</Tag>}
              {detailState?.disabled && <Tag color="red">指标已停用</Tag>}
            </Space>
            <DefView def={defOfMeasure(detailM)} paramRefs={detailState?.ci?.paramRefs} />
            {!readonly && detail && <CommonAdjust measure={detailM} onChange={(patch) => {
              // 调整后口径变化：从奖励项打开且该指标另有他用时会生成独立取值，窗口跟随到调整后的指标
              const rewardId = detail.rewardId;
              const before = new Set(scheme.measures.map((m) => m.id));
              let next: string | undefined;
              updateScheme(scheme.id, (x) => { if (adjustCommon(x, detail.measureId, patch, rewardId)) next = x.measures.find((m) => !before.has(m.id))?.id; });
              if (next) setDetail({ measureId: next, rewardId });
            }} />}
            {detailReward && <Typography.Paragraph style={{ fontSize: 12.5, margin: '10px 0 0' }}>
              当前取值 · {detailReward.name} · {scopeLabelFor(detailM, scheme, detailReward.id)} · {periodText(detailM.period ?? detailReward.period, scheme)}
            </Typography.Paragraph>}
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '10px 0 0' }} ellipsis={{ rows: 3, tooltip: true }}>
              引用位置 · {detailUses.length ? detailUses.join('、') : '尚未使用'}
            </Typography.Paragraph>
            {inheritsPolicy(detailM, scheme) && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '6px 0 0' }}>业绩认定 · {policyText(scheme.policy, scheme)}</Typography.Paragraph>}
          </>}
        </Modal>
      </div>
     </ConditionDefaultsCtx.Provider>
     </CopyReviewCtx.Provider>
    </MeasureHubCtx.Provider>
  );
}
