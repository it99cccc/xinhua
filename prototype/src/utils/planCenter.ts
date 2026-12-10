/**
 * 方案中心的查询与对照：全生命周期时间线、版本取数与两版本对比、归档检索。
 * 全部由现有方案、单据与预算流水即时归集，不单独存储。
 */
import type { Doc, DocType, LCState, Runtime } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { DOC_NAME, DOC_STATUS, yuan } from './lc';
import { ruleSentence } from './describe';

/** 两类草稿分别回到规则编辑器或主方案中的台账编辑框。 */
export function draftConfigLink(schemeId: string, runtime?: Runtime) {
  if (runtime?.kind === 'ledger') return `/plans/${runtime.masterId}?ledger=${schemeId}`;
  return `/schemes/${schemeId}/basic`;
}

/* ---------- 全生命周期时间线 ---------- */
export type LifeKind = '立项' | '变更' | '预算调整' | '预提' | '兑现' | '追回' | '终止' | '评价';
export const LIFE_KINDS: LifeKind[] = ['立项', '变更', '预算调整', '预提', '兑现', '追回', '终止', '评价'];
export const LIFE_COLOR: Record<LifeKind, string> = { 立项: 'blue', 变更: 'gold', 预算调整: 'cyan', 预提: 'geekblue', 兑现: 'green', 追回: 'volcano', 终止: 'red', 评价: 'purple' };
const TYPE_KIND: Record<DocType, LifeKind> = { initiation: '立项', change: '变更', adjust: '预算调整', allocate: '预算调整', accrual: '预提', settle: '兑现', clawback: '追回', terminate: '终止', evaluate: '评价' };

export interface LifeItem { key: string; time: string; kind: LifeKind; text: string; user?: string; doc?: Doc }

const kindOfText = (text: string): LifeKind => (
  /需办理预算/.test(text) ? '预算调整' : /追回/.test(text) ? '追回' : /终止/.test(text) ? '终止' : /评价/.test(text) && !/进入待评价/.test(text) ? '评价' : /预提 /.test(text) ? '预提'
    : /兑现/.test(text) ? '兑现' : /变更/.test(text) ? '变更' : /预算(追加|调减|调整)/.test(text) ? '预算调整' : '立项'
);

/**
 * 子方案全生命周期时间线：以运行记录为主，补入运行记录未覆盖的单据节点（预算调整、在办与退回的单据）。
 * 按时间先后排列。
 */
export function lifeline(lc: Pick<LCState, 'docs'>, s: Scheme, rt: Runtime): LifeItem[] {
  const out: LifeItem[] = rt.events.map((e, i) => {
    const doc = e.docId ? lc.docs.find((d) => d.id === e.docId) : undefined;
    // “变更后预算…需办理预算追加”挂在变更单上，按内容归入预算调整
    const kind = doc && !/需办理预算/.test(e.text) ? TYPE_KIND[doc.type] : kindOfText(e.text);
    return { key: `e${i}`, time: e.time, kind, text: e.text, user: e.user, doc };
  });
  const covered = new Set(rt.events.map((e) => e.docId).filter(Boolean));
  lc.docs.filter((d) => d.schemeIds.includes(s.id) && d.type !== 'accrual').forEach((d) => {
    const head = `${DOC_NAME[d.type]} ${d.no}`;
    const amt = d.amount ? `，金额 ${yuan(d.amount)} 元` : '';
    if (!covered.has(d.id)) {
      if (d.submittedAt) out.push({ key: `d${d.id}-s`, time: d.submittedAt, kind: TYPE_KIND[d.type], text: `${head} 提交审批：${d.title}${amt}`, doc: d });
      if (d.status === 'approved' && d.finishedAt) out.push({ key: `d${d.id}-f`, time: d.finishedAt, kind: TYPE_KIND[d.type], text: `${head} 审批通过${amt}`, doc: d });
    }
    if (['rejected', 'withdrawn', 'voided'].includes(d.status) && d.finishedAt) out.push({ key: `d${d.id}-x`, time: d.finishedAt, kind: TYPE_KIND[d.type], text: `${head} ${DOC_STATUS[d.status].text}`, doc: d });
  });
  return out.map((x, i) => ({ x, i })).sort((a, b) => a.x.time.localeCompare(b.x.time) || a.i - b.i).map((o) => o.x);
}

/** 各类事项的发生次数与最近时间，用于时间线上方的阶段概览 */
export function lifeSummary(items: LifeItem[]): { kind: LifeKind; n: number; last?: string }[] {
  return LIFE_KINDS.map((kind) => { const xs = items.filter((x) => x.kind === kind); return { kind, n: xs.length, last: xs[xs.length - 1]?.time }; });
}

/* ---------- 版本与对比 ---------- */
/** 指定版本的规则配置：当前版本取方案本身，历史版本取变更时留存的快照 */
export function versionScheme(schemes: Scheme[], s: Scheme, rt: Runtime, version: number): Scheme | undefined {
  if (version === s.version) return s;
  const rec = rt.versions.find((v) => v.version === version);
  return schemes.find((x) => x.id === rec?.snapshotId && x.version === version)
    ?? schemes.find((x) => x.status === 'archived' && x.change?.fromId === s.id && (x.version === version || x.change.fromVersion === version));
}

export interface VersionDiff {
  basics: { label: string; a: string; b: string; changed: boolean }[];
  rewards: { key: string; name: string; a?: string; b?: string; state: '一致' | '有调整' | '新增' | '删除' }[];
  /** 变更单登记的变更内容 */
  notes: string[];
  changed: number;
}

/** 两个版本逐项对比：基本要素 + 逐奖励项规则（a 为较早版本，b 为较晚版本） */
export function versionDiff(lc: Pick<LCState, 'docs'>, rt: Runtime, a: { v: number; s: Scheme }, b: { v: number; s: Scheme }): VersionDiff {
  const rec = (v: number) => rt.versions.find((x) => x.version === v);
  const row = (label: string, x: string, y: string) => ({ label, a: x, b: y, changed: x !== y });
  const period = (s: Scheme) => `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}`;
  const base = (v: number, s: Scheme) => `${yuan(rec(v)?.base ?? s.basic.budgetAmount)} 元`;
  const basics = [
    row('生效日期', rec(a.v)?.effective ?? '—', rec(b.v)?.effective ?? '—'),
    row('方案期间', period(a.s), period(b.s)),
    row('方案预算', base(a.v, a.s), base(b.v, b.s)),
    row('奖励项数', `${a.s.rewards.length} 项`, `${b.s.rewards.length} 项`),
  ];
  const rewards: VersionDiff['rewards'] = [];
  const used = new Set<string>();
  a.s.rewards.forEach((r) => {
    const m = b.s.rewards.find((x) => x.id === r.id) ?? b.s.rewards.find((x) => x.name === r.name && !used.has(x.id));
    if (m) used.add(m.id);
    const ta = ruleSentence(r, a.s), tb = m ? ruleSentence(m, b.s) : undefined;
    rewards.push({ key: r.id, name: m && m.name !== r.name ? `${r.name} → ${m.name}` : r.name, a: ta, b: tb, state: !m ? '删除' : ta === tb && m.name === r.name ? '一致' : '有调整' });
  });
  b.s.rewards.filter((x) => !used.has(x.id)).forEach((x) => rewards.push({ key: x.id, name: x.name, b: ruleSentence(x, b.s), state: '新增' }));
  // 两个版本之间（不含较早版本）各次变更单登记的变更内容
  const notes = rt.versions.filter((x) => x.version > a.v && x.version <= b.v).flatMap((x) => {
    const d = lc.docs.find((y) => y.id === x.docId);
    return d?.type === 'change' ? [...(d.payload.reason ? [`v${x.version} 变更原因：${d.payload.reason}`] : []), ...(d.payload.changes ?? []).map((t) => `v${x.version} ${t}`)] : [];
  });
  return { basics, rewards, notes, changed: basics.filter((x) => x.changed && x.label !== '生效日期').length + rewards.filter((x) => x.state !== '一致').length };
}

/* ---------- 方案中心列表 ---------- */
export type SchemeStatus = Scheme['status'];
/** 状态页签：一个页签对应一组子方案状态 */
export const STATUS_TABS: { key: string; label: string; of: SchemeStatus[] }[] = [
  { key: 'all', label: '全部', of: [] },
  { key: 'draft', label: '草稿', of: ['draft'] },
  { key: 'reviewing', label: '审批中', of: ['reviewing'] },
  { key: 'running', label: '执行中', of: ['approved', 'running'] },
  { key: 'settling', label: '兑现中', of: ['settling'] },
  { key: 'settled', label: '待评价', of: ['settled'] },
  { key: 'done', label: '已评价', of: ['evaluated'] },
  { key: 'terminated', label: '已终止', of: ['terminated'] },
];
/** 列表默认排序用的状态先后：在期（执行中、兑现中）在前，其后是审批中、待评价、已评价与已终止，草稿在最后 */
const STATUS_RANK: Partial<Record<SchemeStatus, number>> = { running: 0, settling: 0, approved: 0, reviewing: 1, settled: 2, evaluated: 3, terminated: 3, draft: 4 };
export const statusRank = (status: SchemeStatus): number => STATUS_RANK[status] ?? 5;
/** 主方案的排序位次：取其下子方案中最靠前的状态；没有子方案的排在最后 */
export const masterRank = (statuses: SchemeStatus[]): number => (statuses.length ? Math.min(...statuses.map(statusRank)) : 5);

/** 地址栏的状态参数（状态页签键，或以逗号分隔的状态清单）对应的页签 */
export function statusTabOf(param: string | null): string {
  if (!param) return 'all';
  if (STATUS_TABS.some((t) => t.key === param && t.key !== 'running' && t.key !== 'settled')) return param;
  const list = param.split(',').filter(Boolean);
  const hit = STATUS_TABS.find((t) => t.of.length && list.every((x) => t.of.includes(x as SchemeStatus)));
  return hit?.key ?? (list.includes('evaluated') ? 'done' : 'all');
}

/** 归档检索的一行：已评价或已终止的子方案及其沉淀的结果 */
export interface ArchiveRow {
  s: Scheme; rt: Runtime; evalDoc?: Doc; closedAt: string; docs: number; atts: number;
  /** 检索文本：名称、编码、主方案、单据编号、附件名、评价结论 */
  hay: string;
}
export function archiveRows(lc: Pick<LCState, 'docs' | 'runtimes' | 'masters'>, schemes: Scheme[]): ArchiveRow[] {
  return schemes.filter((s) => ['evaluated', 'terminated'].includes(s.status)).flatMap((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt) return [];
    const docs = lc.docs.filter((d) => d.schemeIds.includes(s.id));
    const m = lc.masters.find((x) => x.id === rt.masterId);
    const evalDoc = docs.find((d) => d.type === 'evaluate' && d.status === 'approved');
    const atts = [...(m?.attachments ?? []), ...docs.flatMap((d) => d.attachments)];
    const closedAt = (evalDoc?.finishedAt ?? [...rt.events].reverse().find((e) => /终止审批通过|评价完成/.test(e.text))?.time ?? rt.events[rt.events.length - 1]?.time ?? '').slice(0, 10);
    const hay = [s.basic.name, s.code, m?.name, m?.code, ...docs.map((d) => d.no), ...atts.map((a) => a.name), evalDoc?.payload.conclusion, evalDoc?.payload.suggestion, evalDoc?.payload.rating].filter(Boolean).join('\n');
    return [{ s, rt, evalDoc, closedAt, docs: docs.length, atts: atts.length, hay }];
  }).sort((a, b) => b.closedAt.localeCompare(a.closedAt));
}
