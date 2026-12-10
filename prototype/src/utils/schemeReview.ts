import { orgName } from '@/mock/library';
import type { Measure, Scheme } from '@/types/scheme';
import { schemeCapActive, type Issue } from './checks';
import { dataAvailability } from './dataReadiness';
import { carryoverLines, firstComeLines, fmtMoney, groupText, measureName, measureStatRows, measureText, recipientArrangementLines, rewardNarrative, schemeCtx, schemeOneLine, schemeTargetLines, scopeText, SCHEME_STATUS_TEXT } from './describe';
import { objectName, policyText } from './fixedRules';
import { dedupeText } from './caliberRules';
import { filterText, refName } from './indicatorLib';
import {
  CLAWBACK_ACTIONS, CLAWBACK_TRIGGERS, CROSS_SCHEME_POLICY, CROSS_SCHEME_RELATIONS, DATA_STATUS, ISSUE_FOCUS,
  ISSUE_LEVELS, OVERFLOW_OPTIONS, PAY_CHANNELS, SETTLE_METHODS, TAX_MODES, deriveFrequency, effectivePayChannels, labelOf,
} from './labels';
import { measureUses, type MeasureUseLoc } from './measureUsage';
import { currentSubmitNote } from './submissionNote';
import { submissionReviewKey } from './submissionChecks';

export const SECTION_LABELS: Record<Issue['section'], string> = {
  basic: '基本信息', participants: '对象与范围', measures: '引用指标', rewards: '奖励项', settlement: '兑现与控制',
};

export function participantSummary(scheme: Scheme) {
  const { orgScope, population, eligibility, scopes } = scheme.participants;
  return [
    ['奖励对象', objectName(scheme)],
    ['适用机构', orgScope?.length ? orgScope.map(orgName).join('、') : '制定机构全辖'],
    ['参与名单来源', population.mode === 'list' ? '报送名单：' + (population.listName.trim() || '未填写') : '按参与条件筛选'],
    ['参与条件', eligibility.items.length ? groupText(eligibility, { ...schemeCtx(scheme), reviewUse: 'participation' }) : '不限'],
    ['已登记的统计范围', scopes.map((scope) => scopeText(scope, scheme)).join('、')],
  ];
}

/** 64 位 FNV-1a，以当前生效配置和提交说明生成草稿复核编号。 */
export function schemeReviewCode(scheme: Scheme) {
  const snapshot = JSON.stringify([submissionReviewKey(scheme), scheme.submitNote, scheme.submitNoteCheckKey]);
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(snapshot)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0').toUpperCase();
}

export function settlementReviewLines(scheme: Scheme): string[] {
  const { basic, settlement } = scheme;
  const { schemeCap, crossSchemePolicy, window, windowNode } = settlement;
  const capAmount = schemeCap.base === 'custom' ? schemeCap.value : basic.budgetAmount;
  const channelText = effectivePayChannels(scheme).map(channel => labelOf(PAY_CHANNELS, channel)).join('、') || '非现金奖励，无资金通道';
  const milestone = basic.milestones.find(({ id }) => id === windowNode);
  const windowText = window?.start || window?.end
    ? [milestone?.name, `${window.start ?? '起日未填'} 至 ${window.end ?? '止日未填'}`].filter(Boolean).join(' · ')
    : milestone?.name;
  const lines = [
    `兑现方式 · ${labelOf(SETTLE_METHODS, settlement.method ?? 'auto')}`,
    `兑现通道 · ${channelText}`,
    ...deriveFrequency(scheme).map(({ reward, text }) => `兑现频次 · ${reward} · ${text}`),
    `默认计税方式 · ${labelOf(TAX_MODES, settlement.tax)}${settlement.taxConfirmed ? '' : '（待核对）'}`,
    ...(windowText ? [`兑现窗口 · ${windowText}`] : []),
    `与同期其他方案的关系 · ${labelOf(CROSS_SCHEME_POLICY, crossSchemePolicy) || '未设置'}`,
  ];
  if (crossSchemePolicy === 'specified') {
    for (const item of settlement.crossScheme) {
      const arrangement = [item.schemeName.trim() || '名称未填写', labelOf(CROSS_SCHEME_RELATIONS, item.relation), item.note?.trim()].filter(Boolean);
      lines.push(`指定方案 · ${arrangement.join(' · ')}`);
    }
  }
  if (basic.budgetUnlimited) {
    lines.push(`方案总额上限 · 不设上限 · ${basic.budgetUnlimitedReason?.trim() || '原因未填写'}`);
  } else if (schemeCapActive(scheme)) {
    lines.push(`${schemeCap.carryover ? '本方案预算金额' : '方案总额上限'} · ${capAmount == null ? '未设置' : fmtMoney(capAmount) + ' 元'}`);
    if (schemeCap.overflow) lines.push(`超额处理 · ${labelOf(OVERFLOW_OPTIONS, schemeCap.overflow)}`);
    if (schemeCap.overflow === 'priority') {
      const names = (schemeCap.priorityRewardIds ?? []).flatMap(id => scheme.rewards.find(reward => reward.id === id)?.name ?? []);
      lines.push(`全额兑付的奖励项 · ${names.join('、') || '未设置'}`);
    }
    lines.push(...firstComeLines(schemeCap));
  }
  lines.push(...carryoverLines(schemeCap));
  if (settlement.redistribution?.trim()) lines.push(`机构内部分配 · ${settlement.redistribution.trim()}`);
  if (settlement.proxyNote?.trim()) lines.push(`原方案级代领说明 · ${settlement.proxyNote.trim()}`);
  lines.push(...recipientArrangementLines(scheme));
  for (const item of settlement.clawbacks) {
    const arrangement = [labelOf(CLAWBACK_TRIGGERS, item.trigger), labelOf(CLAWBACK_ACTIONS, item.action), item.note?.trim()].filter(Boolean);
    lines.push(`退出、追回与补还 · ${arrangement.join(' · ')}`);
  }
  return lines;
}

export const noteTitle = (scheme: Scheme, issues: Issue[]) => scheme.status === 'draft' && !currentSubmitNote(scheme, issues)
  ? '原提交说明（待复核）' : '提交说明';

export const reviewCheckGroups = (issues: Issue[], readonly: boolean) => readonly ? [
  { label: '配置复核发现', color: 'default', rows: issues.filter((issue) => issue.level !== 'info') },
  { label: '资料与口径提示', color: 'default', rows: issues.filter((issue) => issue.level === 'info') },
] : ISSUE_LEVELS.map(({ label, color, value }) => ({ label, color, rows: issues.filter((issue) => issue.level === value) }));

export function reviewFieldRows(availability: ReturnType<typeof dataAvailability>) {
  const { eligibility, statistics, rewardFields, controlFields } = availability;
  const byId = new Map<string, typeof eligibility>();
  for (const input of [...eligibility, ...statistics, ...rewardFields, ...controlFields]) {
    const existing = byId.get(input.dimensionId);
    if (existing) existing.push(input);
    else byId.set(input.dimensionId, [input]);
  }
  return [...byId.values()].map((uses) => ({
    dimensionId: uses[0].dimensionId, name: uses[0].name, dataStatus: uses[0].dataStatus, uses,
  }));
}

function reviewMeasureUses(scheme: Scheme, measure: Measure, locations: MeasureUseLoc[]) {
  return locations.map((location) => {
    const [entry] = measureStatRows(measure, scheme, [location]);
    return {
      label: entry.use ?? location.label,
      scope: entry.scope,
      period: location.kind === 'settlement' && !measure.period ? '按兑现与控制规则' : entry.period,
    };
  });
}

export function reviewMeasureRows(scheme: Scheme, availability: ReturnType<typeof dataAvailability>) {
  return [...availability.calc, ...availability.targetOnly].map((measure) => {
    const locations = measureUses(scheme, measure.id).filter(({ kind }) => kind !== 'measure');
    return {
      measure,
      name: measureName({ ...measure, scopeId: 'self', period: undefined }, scheme.measures),
      uses: reviewMeasureUses(scheme, measure, locations),
    };
  });
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const paragraph = (text: string) => `<p>${esc(text).replace(/\r?\n/g, '<br>')}</p>`;
const itemList = (items: string[]) => items.length ? `<ul>${items.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>` : '';

interface SchemeReviewOptions {
  readonly: boolean;
  budget?: number | null;
  unmatchedBudgetScope?: string;
  unsaved?: boolean;
  /** 继承自主方案的通用条款（逐条） */
  masterClauses?: { masterName: string; lines: string[] };
  /** 与主方案默认规定不一致的事项 */
  deviations?: { name: string; from: string; now: string; reason: string }[];
}

/** 用检查页的当前配置生成 Word 可打开的复核稿。 */
export function schemeReviewDocument(scheme: Scheme, issues: Issue[], options: SchemeReviewOptions) {
  const basic = scheme.basic;
  const issueGroups = reviewCheckGroups(issues, options.readonly);
  const pending = scheme.pending.filter((note) => !note.resolved);
  const availability = dataAvailability(scheme);
  const dataFields = reviewFieldRows(availability);
  const statusOf = (status: Scheme['measures'][number]['dataStatus']) => labelOf(DATA_STATUS, status);
  const ctx = schemeCtx(scheme);
  const indicatorDetails = scheme.measures.flatMap((measure) => {
    const locations = measureUses(scheme, measure.id);
    if (!locations.length) return [];
    const version = measure.ref ? `引用版本 v${measure.ref.version}` : '基础指标';
    const measureDefinition = { ...measure, scopeId: 'self', period: undefined, ownProduct: undefined };
    return [
      `<h3>${esc(refName(measure))}</h3>`,
      paragraph([version, measure.unitLabel, statusOf(measure.dataStatus)].filter(Boolean).join(' · ')),
      paragraph(measureText(measureDefinition, ctx, scheme, { codes: false, stat: false })),
      itemList(reviewMeasureUses(scheme, measure, locations).map(({ label, scope, period }) => `${label} · ${scope} · ${period}`)),
    ];
  });
  const code = scheme.code && !scheme.code.startsWith('（') ? scheme.code : '提交立项时生成';
  const body = [
    `<h1>${esc(basic.name || '未命名方案')}</h1>`,
    paragraph(`方案状态 ${SCHEME_STATUS_TEXT[scheme.status]} · 版本 v${scheme.version}${scheme.updatedAt ? ` · 更新于 ${scheme.updatedAt}` : ''}`),
    ...(scheme.status === 'draft' ? [paragraph(`草稿复核编号 ${schemeReviewCode(scheme)}`)] : []),
    ...(options.unsaved ? [paragraph('保存状态 · 未保存。以下内容来自导出时的页面。')] : []),
    paragraph(schemeOneLine(scheme, options.budget)),
    paragraph(`方案编码 ${code} · 预算科目 ${basic.budgetSubject ?? '未填写'}`),
    ...(basic.note?.trim() ? [paragraph(`方案备注 · ${basic.note.trim()}`)] : []),
    paragraph('本说明记录导出时的配置。审批、预算办理及实际兑现以相关业务单据为准。'),
    '<h2>配置检查</h2>',
    ...(options.readonly && !issues.length ? [paragraph('暂无配置复核发现')] : []),
    ...issueGroups.flatMap(({ label, rows }) => {
      if (!rows.length && label !== '必须处理' && label !== '提交时需说明') return [];
      return [`<h3>${esc(label)}（${rows.length} 项）</h3>`, itemList(rows.map((issue) => `${issue.focus === ISSUE_FOCUS.dataPreparation ? '数据准备' : SECTION_LABELS[issue.section]} · ${issue.text}`))];
    }),
    ...(options.unmatchedBudgetScope ? [paragraph(`立项待匹配预算池 · ${options.unmatchedBudgetScope}`)] : []),
    '<h2>待明确事项</h2>',
    pending.length ? itemList(pending.map((note) => note.text)) : paragraph('暂无待明确事项'),
    '<h2>数据准备</h2>',
    paragraph(availability.text),
    ...availability.inputs.map((input) => paragraph(`${input.kind} · ${input.name.trim() || '名称待填写'} · ${input.location}${input.copiedRecheck ? ' · 适用范围已变化，待重新核对' : input.copiedPending ? ' · 复制带入，适用范围待核对' : ''}`)
      + itemList((input.scopeDetails ?? []).filter(({ label }) => label !== '统计范围').map(({ label, text }) => `${label} · ${text || '待填写'}`))),
    ...reviewMeasureRows(scheme, availability).filter(({ measure }) => measure.dataStatus !== 'mapped')
      .map(({ measure, name, uses }) => `<p><b>${esc(name)}</b> · ${esc(statusOf(measure.dataStatus))}</p>`
        + itemList(uses.map(({ label, scope, period }) => `${label} · ${scope} · ${period}`))),
    ...dataFields.map((field) => {
      const locations = field.uses.map((use) => use.location);
      const title = `${field.name} · ${statusOf(field.dataStatus)}`;
      return locations.length === 1 ? paragraph(`${title} · ${locations[0]}`)
        : `<p><b>${esc(title)}</b> · ${locations.length} 处使用</p>${itemList(locations)}`;
    }),
    ...(availability.evidence.length || availability.evidenceNote ? [
      '<h3>兑现凭证要求</h3>', itemList(availability.evidence),
      ...(availability.evidenceNote ? [paragraph(availability.evidenceNote)] : []),
    ] : []),
    '<h2>方案目标</h2>', ...schemeTargetLines(scheme, true).map(paragraph),
    '<h2>对象与范围</h2>',
    ...participantSummary(scheme).map(([label, value]) => paragraph(`${label} · ${value}`)),
    ...(scheme.productScope?.length ? [paragraph(`方案保单范围 · ${scheme.productScope.map((condition) => filterText(condition)).join('、')}`)] : []),
    ...(scheme.productConversions?.length ? [paragraph(`方案折算 · ${scheme.productConversions.map((c) => c.label).filter(Boolean).join('；')}`)] : []),
    ...(scheme.productDedupes?.length ? [paragraph(`方案去重 · ${scheme.productDedupes.map((d) => dedupeText(d.rule)).filter(Boolean).join('；')}`)] : []),
    ...(scheme.policy ? [paragraph(`业绩类指标认定时间 · ${policyText(scheme.policy, scheme)}`)] : []),
    '<h2>奖励项</h2>',
    ...scheme.rewards.map((reward, index) => `<h3>${index + 1}. ${esc(reward.name)}</h3>${rewardNarrative(reward, scheme)
      .map((section) => `<p><b>${esc(section.title)}</b></p>${itemList(section.lines)}`).join('')}`),
    '<h2>兑现与控制</h2>', ...settlementReviewLines(scheme).map(paragraph),
    ...(options.masterClauses?.lines.length ? [
      '<h2>主方案通用条款</h2>', paragraph(`以下条款由主方案「${options.masterClauses.masterName}」统一规定，本方案继承执行。`), itemList(options.masterClauses.lines),
    ] : []),
    ...(options.deviations?.length ? [
      '<h2>与主方案规定不一致的事项</h2>', itemList(options.deviations.map((d) => `主方案规定：${d.from}；本方案：${d.now}；原因：${d.reason}`)),
    ] : []),
    '<h2>引用指标及口径</h2>', ...(indicatorDetails.length ? indicatorDetails : [paragraph('本方案未引用指标。')]),
    ...(scheme.submitNote ? [`<h2>${esc(noteTitle(scheme, issues))}</h2>`, paragraph(scheme.submitNote)] : []),
  ].join('');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(basic.name)}</title></head><body style="font-family:SimSun;font-size:12pt">${body}</body></html>`;
}

export function downloadSchemeReview(scheme: Scheme, issues: Issue[], options: SchemeReviewOptions) {
  const content = schemeReviewDocument(scheme, issues, options);
  const file = new Blob(['\uFEFF', content], { type: 'application/msword' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  const name = scheme.basic.name.trim() || '未命名方案';
  link.href = url;
  const reviewCode = scheme.status === 'draft' ? `-${schemeReviewCode(scheme)}` : '';
  const saveStatus = options.unsaved ? '-未保存' : '';
  link.download = `${name}-方案说明${reviewCode}-v${scheme.version}-${SCHEME_STATUS_TEXT[scheme.status]}${saveStatus}.doc`;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
