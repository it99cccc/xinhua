/**
 * 系统管理的查询与维护动作：审批流程配置与流程试算、角色权限、用户与机构、管控参数、接口监控、操作与审计日志。
 * 维护动作通过 store 的 run / useAct 调用；变更写入系统设置或 lc.admin，并记操作日志与审计日志。
 */
import type { AuditLog } from '@/types/admin';
import type { DocType, FlowNode, IfaceLog, LCState, RoleKey, Settings, User } from '@/types/lifecycle';
import { flatOrgs, orgName } from '@/mock/library';
import { PERMS } from '@/mock/lifecycle';
import { activeUser } from './effectiveUsers';
import { USERS } from '@/mock/users';
import { BizError, buildSteps, type Ctx } from './engine';
import { hasPerm } from './guard';
import { DOC_NAME, ROLE_NAME, addDays, branchOf, dayNum, orgLevel, rng, yuan } from './lc';
import { adminOf, cleanName, ownAdmin, whoText, writeLog } from './libadmin';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
const mustAdmin = (c: Ctx) => { if (!hasPerm(c.w.lc, c.user, 'sys.manage')) fail('仅系统管理员可办理'); };

/* ---------- 审批流程 ---------- */
export const SCOPE_NAME: Record<FlowNode['scope'], string> = { self: '发起机构本级', branch: '所属分公司', hq: '总公司' };
export const kindName = (n: Pick<FlowNode, 'kind'>) => (n.kind === 'file' ? '报备' : '审批');
export const condText = (n: Pick<FlowNode, 'cond'>) => (!n.cond ? '必经' : n.cond.kind === 'amountGte' ? `金额 ≥ ${yuan(n.cond.value / 10000)} 万元` : n.cond.kind === 'fromLevel' ? `${n.cond.value}发起` : '跨预算科目或跨渠道');
export const postText = (n: Pick<FlowNode, 'scope' | 'role'>) => `${SCOPE_NAME[n.scope]} · ${ROLE_NAME[n.role]}`;
/** 可设为办理岗位的角色（系统管理员不参与业务审批） */
export const FLOW_ROLES = (Object.keys(ROLE_NAME) as RoleKey[]).filter((r) => r !== 'admin' && r !== 'handler');

export function flowProblems(nodes: FlowNode[]): string[] {
  const out: string[] = [];
  if (nodes.some((n) => !n.name.trim())) out.push('环节名称不能为空');
  const names = nodes.map((n) => n.name.trim());
  if (new Set(names).size !== names.length) out.push('环节名称不能重复');
  if (nodes.some((n) => n.cond?.kind === 'amountGte' && !(n.cond.value > 0))) out.push('金额条件须大于 0');
  if (!nodes.some((n) => !n.off && n.kind !== 'file' && !n.cond)) out.push('至少保留一个启用的必经审批环节');
  return out;
}
/** 两版流程的差异（用于保存前确认与变更记录） */
export function flowDiff(before: FlowNode[], after: FlowNode[]): string[] {
  const out: string[] = [];
  const old = new Map(before.map((n) => [n.id, n]));
  after.forEach((n) => {
    const o = old.get(n.id);
    if (!o) { out.push(`新增${kindName(n)}环节“${n.name}”（${postText(n)}，${condText(n)}）`); return; }
    if (o.name !== n.name) out.push(`“${o.name}”更名为“${n.name}”`);
    if (postText(o) !== postText(n)) out.push(`“${n.name}”办理岗位由 ${postText(o)} 改为 ${postText(n)}`);
    if (condText(o) !== condText(n)) out.push(`“${n.name}”触发条件由 ${condText(o)} 改为 ${condText(n)}`);
    if (kindName(o) !== kindName(n)) out.push(`“${n.name}”由${kindName(o)}改为${kindName(n)}`);
    if (!!o.off !== !!n.off) out.push(`${n.off ? '停用' : '启用'}环节“${n.name}”`);
  });
  before.filter((o) => !after.some((n) => n.id === o.id)).forEach((o) => out.push(`删除环节“${o.name}”`));
  const keep = (l: FlowNode[], other: FlowNode[]) => l.filter((n) => other.some((x) => x.id === n.id)).map((n) => n.id).join('|');
  if (keep(before, after) !== keep(after, before)) out.push('调整环节顺序');
  return out;
}
/** 保存流程：对此后发起（含退回后重新提交）的单据生效，审批中的单据仍按发起时的环节办理 */
export function saveFlow(c: Ctx, type: DocType, nodes: FlowNode[]): string[] {
  mustAdmin(c);
  const problems = flowProblems(nodes);
  if (problems.length) fail(problems.join('；'));
  const diff = flowDiff(c.w.lc.settings.flows[type], nodes);
  if (!diff.length) fail('流程没有变化');
  c.w.lc.settings.flows[type] = nodes.map((n) => { const x: FlowNode = { id: n.id, name: n.name.trim(), role: n.role, scope: n.scope }; if (n.cond) x.cond = { ...n.cond }; if (n.kind === 'file') x.kind = 'file'; if (n.off) x.off = true; return x; });
  const a = ownAdmin(c);
  diff.forEach((text) => a.flowLog.unshift({ time: c.now, user: whoText(c.user), docType: type, text }));
  writeLog(c, '修改审批流程', `${DOC_NAME[type]}：${diff.join('；')}`);
  return diff;
}

export interface TrialRow { node: FlowNode; state: 'pass' | 'file' | 'skip' | 'off'; reason: string; handler?: User; org?: string }
/** 流程试算：按给定流程（可为尚未保存的配置）计算一张单据实际经过的环节与办理人 */
export function trialFlow(lc: LCState, nodes: FlowNode[], type: DocType, orgId: string, channel: string, amount: number, crossSubject: boolean): TrialRow[] {
  return nodes.map((node): TrialRow => {
    if (node.off) return { node, state: 'off', reason: '环节已停用' };
    const file = node.kind === 'file';
    const w = { lc: { ...lc, settings: { ...lc.settings, flows: { ...lc.settings.flows, [type]: [node] } } }, schemes: [] };
    const [step] = buildSteps({ w, user: USERS[0], now: '' }, type, orgId, channel, amount, crossSubject, file);
    if (!step) return { node, state: 'skip', reason: node.cond?.kind === 'amountGte' ? `金额未达到 ${yuan(node.cond.value / 10000)} 万元` : node.cond?.kind === 'fromLevel' ? `发起机构为${orgLevel(orgId)}，不是${node.cond.value}` : '未跨预算科目或跨渠道' };
    return { node, state: file ? 'file' : 'pass', reason: node.cond ? `满足条件：${condText(node)}` : '必经环节', handler: activeUser(lc, step.userId), org: step.orgId };
  });
}

/* ---------- 角色与权限 ---------- */
export const DATA_SCOPE: Record<RoleKey, { org: string; channel: string; note: string }> = {
  handler: { org: '本机构及下辖机构', channel: '限本渠道', note: '办理限本分公司内；上级机构只能查看下级已提交立项的方案' },
  deptHead: { org: '本机构及下辖机构', channel: '限本渠道', note: '总公司渠道部门可查看本渠道全国数据' },
  finance: { org: '本级及下辖机构', channel: '全部渠道', note: '预提发起、发放批次推送限本机构' },
  budget: { org: '本级及下辖机构', channel: '全部渠道', note: '可查看本机构实际使用的所属分公司预算池' },
  leader: { org: '本级及下辖机构', channel: '全部渠道', note: '' },
  admin: { org: '全部机构', channel: '全部渠道', note: '只做配置与查询，不办理业务单据' },
};
const ipOf = (u: User) => { const r = rng(`ip-${u.id}`); const i = Math.max(0, flatOrgs.findIndex((o) => o.id === branchOf(u.orgId))); return `10.${i + 1}.${8 + Math.floor(r() * 24)}.${20 + Math.floor(r() * 200)}`; };
const audit = (c: Ctx, kind: AuditLog['kind'], detail: string) => { const a = ownAdmin(c); a.audit.unshift({ id: `AU-${a.audit.length + 1}-${++c.w.lc.seq}`, time: c.now, kind, user: whoText(c.user), org: orgName(c.user.orgId), detail }); };

export function permDiff(before: Settings['perms'], after: Settings['perms']): string[] {
  const name = (k: string) => PERMS.find((p) => p.key === k)?.name ?? k;
  return (Object.keys(ROLE_NAME) as RoleKey[]).flatMap((r) => {
    const add = after[r].filter((k) => !before[r].includes(k)); const del = before[r].filter((k) => !after[r].includes(k));
    return [...(add.length ? [`${ROLE_NAME[r]} 增加权限项：${add.map(name).join('、')}`] : []), ...(del.length ? [`${ROLE_NAME[r]} 取消权限项：${del.map(name).join('、')}`] : [])];
  });
}
export function savePerms(c: Ctx, next: Settings['perms']): string[] {
  mustAdmin(c);
  if (!next.admin.includes('sys.manage')) fail('系统管理员须保留“流程、权限与接口管理”权限');
  const diff = permDiff(c.w.lc.settings.perms, next);
  if (!diff.length) fail('权限没有变化');
  c.w.lc.settings.perms = structuredClone(next);
  diff.forEach((d) => { audit(c, '授权变更', d); writeLog(c, '修改角色权限', d); });
  return diff;
}

/* ---------- 用户与机构 ---------- */
export interface UserRow { user: User; name: string; role: RoleKey; off: boolean; changed?: string }
export function userRows(lc: LCState): UserRow[] {
  const st = adminOf(lc).users;
  return USERS.map((user) => { const s = st[user.id]; return { user, name: cleanName(user.name), role: s?.role ?? user.role, off: !!s?.off, changed: s ? `${s.at} ${s.by}${s.note ? `：${s.note}` : ''}` : undefined }; });
}
export function pendingAssignments(lc: LCState, userId: string) {
  return lc.docs.flatMap(doc => {
    if (doc.status !== 'approving') return [];
    const steps = doc.steps.filter(step => step.userId === userId && (step.status === 'current' || step.status === 'wait'));
    return steps.length ? [{ doc, steps }] : [];
  });
}

function checkAssignments(lc: LCState, userId: string) {
  const pending = pendingAssignments(lc, userId);
  if (pending.length) fail(`还有 ${pending.length} 张单据等待此人办理，请先完成或交接相应审批环节：${pending.slice(0, 3).map(({ doc }) => doc.no).join('、')}`);
}

export function setUserOff(c: Ctx, userId: string, off: boolean, note: string) {
  mustAdmin(c);
  const u = USERS.find((x) => x.id === userId) ?? fail('用户不存在');
  if (u.id === c.user.id) fail('不能停用本人账号');
  if (!note.trim()) fail('请填写原因');
  const a = ownAdmin(c);
  a.users[userId] = { ...a.users[userId], off, at: c.now, by: whoText(c.user), note: note.trim() };
  const text = `${off ? '停用' : '恢复启用'}用户：${whoText(u)}，原因：${note.trim()}`;
  audit(c, '账号变更', text); writeLog(c, off ? '停用用户' : '启用用户', whoText(u));
}
export function setUserRole(c: Ctx, userId: string, role: RoleKey, note: string) {
  mustAdmin(c);
  const u = USERS.find((x) => x.id === userId) ?? fail('用户不存在');
  const a = ownAdmin(c);
  const cur = a.users[userId]?.role ?? u.role;
  if (cur === role) fail('岗位没有变化');
  if (u.id === c.user.id) fail('不能调整本人岗位');
  if (!note.trim()) fail('请填写调整依据');
  checkAssignments(c.w.lc, userId);
  a.users[userId] = { ...a.users[userId], role, at: c.now, by: whoText(c.user), note: note.trim() };
  const text = `调整岗位：${whoText(u)}，${ROLE_NAME[cur]} → ${ROLE_NAME[role]}，依据：${note.trim()}`;
  audit(c, '授权变更', text); writeLog(c, '调整用户岗位', `${whoText(u)}：${ROLE_NAME[cur]} → ${ROLE_NAME[role]}`);
}
/** 机构的立项权限：四级机构不设立项权 */
export const orgRight = (level: string) => (level === '总公司' || level === '分公司' || level === '中支' ? '可发起立项' : '无立项权');

/* ---------- 管控参数 ---------- */
export function setAlert(c: Ctx, key: keyof Settings['alert'], value: number, label: string, text: string) {
  mustAdmin(c);
  if (c.w.lc.settings.alert[key] === value) return;
  c.w.lc.settings.alert[key] = value;
  writeLog(c, '修改管控参数', `${label}：${text}`);
}
export function setBudgetSwitch(c: Ctx, key: 'allowCrossSubject' | 'allowCrossChannel' | 'yearEndVoid', value: boolean, label: string) {
  mustAdmin(c);
  c.w.lc.settings.budget[key] = value;
  writeLog(c, '修改管控参数', `${label}：${value ? '开启' : '关闭'}`);
}

/* ---------- 接口监控 ---------- */
export interface IfaceRow extends Omit<IfaceLog, 'system'> { system: string }
export interface IfaceDef { system: string; biz: string; direction: '接收' | '推送'; content: string; freq: string; planned?: boolean }
export const IFACE_CATALOG: IfaceDef[] = [
  { system: '预算管理系统', biz: '额度划拨', direction: '接收', content: '按机构、渠道、预算科目、年度划拨的预算额度', freq: '实时接口，日终批量核对' },
  { system: '预算管理系统', biz: '额度下拨回写', direction: '推送', content: '总公司经额度下拨单下拨给分公司的额度', freq: '下拨单审批通过时' },
  { system: '预算管理系统', biz: '预算占用回写', direction: '推送', content: '立项审批通过后的预算占用', freq: '立项单审批通过时' },
  { system: '预算管理系统', biz: '预算调整回写', direction: '推送', content: '方案预算追加、调减与科目间调剂', freq: '预算调整单审批通过时' },
  { system: '预算管理系统', biz: '预算执行回写', direction: '推送', content: '兑现核销、结余与终止释放', freq: '发放批次推送时' },
  { system: 'SAP', biz: '月度预提', direction: '推送', content: '预提金额汇总到机构、渠道、预算科目、成本中心，随附核算科目；凭证号随回执留存', freq: '每月，预提单审批通过时' },
  { system: '佣金系统', biz: '奖励加款', direction: '推送', content: '按人汇总的奖励加款金额（不带方案明细），接收状态回写', freq: '按发放批次' },
  { system: '智慧投产分析平台', biz: '预提数据', direction: '推送', content: '在期方案的月度预提数据', freq: '每月，预提单审批通过后次日' },
  { system: '智慧投产分析平台', biz: '实际兑现数据', direction: '推送', content: '到人、到单的兑现明细与方案主数据', freq: '每日（T+1）' },
  { system: '智慧投产分析平台', biz: '方案效益指标', direction: '推送', content: '方案级投入、产出与投产比', freq: '评价单审批通过后次日' },
  { system: '数据中台', biz: '主数据同步', direction: '接收', content: '机构、渠道、产品、代理人', freq: '每日 02:00' },
  { system: '数据中台', biz: '保单与业绩数据同步', direction: '接收', content: '保单、业绩、人员状态', freq: '每日 02:30' },
  { system: '数据中台', biz: '通用费率参数同步', direction: '接收', content: '报备费用率、佣金率、考核价值率', freq: '每日 03:00' },
  { system: '统一身份认证平台', biz: '账号与组织同步', direction: '接收', content: '用户账号、所属机构与部门、在岗状态', freq: '每日 01:00，变更即时推送' },
  { system: 'OA', biz: '签报附件留存', direction: '接收', content: '签报文件作为方案附件留存', freq: '签报系统开通接口后启用', planned: true },
];
export const IFACE_SYSTEMS = [...new Set(IFACE_CATALOG.map((d) => d.system))];

/** 入向同步记录（数据中台、统一身份认证平台）：按日批量 */
export function syncLogs(today: string): IfaceRow[] {
  const out: IfaceRow[] = [];
  const jobs = [
    { n: 4, time: '01:00', system: '统一身份认证平台', biz: '账号与组织同步', text: (r: () => number) => `账号变更 ${Math.floor(r() * 6)} 条，机构变更 0 条` },
    { n: 1, time: '02:00', system: '数据中台', biz: '主数据同步', text: (r: () => number) => `机构 ${Math.floor(r() * 4)} 条、产品 ${Math.floor(r() * 3)} 条、代理人 ${(1200 + Math.floor(r() * 900)).toLocaleString()} 条变更` },
    { n: 2, time: '02:30', system: '数据中台', biz: '保单与业绩数据同步', text: (r: () => number) => `保单 ${(38000 + Math.floor(r() * 9000)).toLocaleString()} 件，业绩明细 ${(52000 + Math.floor(r() * 12000)).toLocaleString()} 条` },
    { n: 3, time: '03:00', system: '数据中台', biz: '通用费率参数同步', text: () => '报备费用率、佣金率、考核价值率，无变更' },
  ];
  const FAILED: Record<string, string> = { 'SY-20261127-2': '对方批次未就绪，超过等待时限', 'SY-20261129-4': '连接超时，未取得当日账号变更' };
  for (let i = 0; i < 10; i++) {
    const day = addDays(today, -i); const key = day.replace(/-/g, '');
    jobs.forEach((j) => {
      const id = `SY-${key}-${j.n}`; const bad = FAILED[id];
      out.push({ id, time: `${day} ${j.time}`, system: j.system, direction: '接收', biz: j.biz, summary: bad ? `${day} 批次` : j.text(rng(id)), status: bad ? '失败' : '成功', receipt: bad });
      if (id === 'SY-20261127-2') out.push({ id: `${id}R`, time: `${day} 09:05`, system: j.system, direction: '接收', biz: j.biz, summary: `${j.text(rng(id))}（对方重新发送）`, status: '成功' });
    });
  }
  return out;
}
export const allIfaces = (lc: LCState, today: string): IfaceRow[] => [...lc.ifaces, ...syncLogs(today)].sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
export const HANDLE_ACTIONS = ['已联系对方系统重新发送', '已线下处理', '经核实无需处理'];
/** 失败记录的人工处理登记：本系统不自动重试，由管理员联系对方系统或线下处理后登记结果 */
export function handleIface(c: Ctx, id: string, action: string, note: string) {
  mustAdmin(c);
  const row = allIfaces(c.w.lc, c.now.slice(0, 10)).find((x) => x.id === id) ?? fail('接口记录不存在');
  if (row.status !== '失败') fail('仅失败记录需要登记处理');
  if (!HANDLE_ACTIONS.includes(action)) fail('请选择处理方式');
  if (!note.trim()) fail('请填写处理说明');
  const a = ownAdmin(c);
  if (a.ifaceHandled[id]) fail('该记录已登记处理');
  a.ifaceHandled[id] = { time: c.now, user: whoText(c.user), action, note: note.trim() };
  writeLog(c, '登记接口失败处理', `${row.system} ${row.biz}（${row.time}）：${action}`);
}

/* ---------- 日志 ---------- */
export interface LoginRow { id: string; user: string; org: string; ip: string; login: string; logout: string; exit: string; ops: number; content: string }
/** 登录日志：操作员、IP、登录与退出时间、当次操作内容（取自操作日志） */
export function loginLogs(lc: LCState, today: string, days = 21): LoginRow[] {
  const out: LoginRow[] = [];
  const opsOf = new Map<string, { time: string; action: string }[]>();
  lc.logs.forEach((l) => { const k = `${l.user}|${l.time.slice(0, 10)}`; opsOf.set(k, [...(opsOf.get(k) ?? []), l]); });
  const off = adminOf(lc).users;
  for (let i = 0; i < days; i++) {
    const day = addDays(today, -i); const wd = (dayNum(day) + 4) % 7; // 0 = 周日
    USERS.forEach((u) => {
      const ops = opsOf.get(`${u.name}（${u.dept}）|${day}`) ?? opsOf.get(`${whoText(u)}|${day}`) ?? [];
      const r = rng(`login-${u.id}-${day}`);
      const come = r() < (wd === 0 || wd === 6 ? 0.04 : 0.72);
      if (!ops.length && (!come || off[u.id]?.off)) return;
      const first = ops.map((o) => o.time.slice(11)).sort()[0]; const last = ops.map((o) => o.time.slice(11)).sort().at(-1);
      const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
      const inAt = Math.min(first ? mins(first) - 3 - Math.floor(r() * 20) : 24 * 60, 500 + Math.floor(r() * 90));
      const outAt = Math.max(last ? mins(last) + 5 + Math.floor(r() * 40) : 0, inAt + 60 + Math.floor(r() * 420));
      const timeout = r() < 0.35;
      const online = i === 0 && outAt > 9 * 60;
      const kinds = [...new Set(ops.map((o) => o.action))];
      out.push({ id: `LG-${u.id}-${day}`, user: whoText(u), org: orgName(u.orgId), ip: ipOf(u), login: `${day} ${hm(Math.max(0, inAt))}`, logout: online ? '' : `${day} ${hm(Math.min(outAt, 23 * 60 + 50))}`, exit: online ? '在线' : timeout ? '闲置超时强制退出' : '主动退出', ops: ops.length, content: ops.length ? `${kinds.slice(0, 3).join('、')}${kinds.length > 3 ? ' 等' : ''}，共 ${ops.length} 项` : '查询' });
    });
  }
  return out.sort((a, b) => (a.login < b.login ? 1 : -1));
}
export const auditLogs = (lc: LCState): AuditLog[] => [...adminOf(lc).audit].sort((a, b) => (a.time < b.time ? 1 : -1));

/** 导出为 CSV（带 BOM，便于表格软件直接打开） */
export function downloadCsv(filename: string, header: string[], rows: (string | number | undefined | null)[][]) {
  const cell = (v: string | number | undefined | null) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = `\ufeff${[header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
