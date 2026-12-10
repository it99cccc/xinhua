/**
 * 演示数据：以业务日期 2026-11-30 为基准，通过联动引擎按时间顺序办理一组真实流程得到，
 * 保证预算池流水、单据、方案状态、接口记录之间相互一致。
 */
import type { Scheme } from '@/types/scheme';
import type { DocType, FlowNode, LCState, RoleKey, Settings } from '@/types/lifecycle';
import { schemes as schemeSeed } from './schemes';
import { HB2607_MASTER, hb2607MasterRules, hb2607Schemes } from './hb2607';
import { syncWorld } from '@/utils/masterRules';
import { addBeijingBudgetPools } from './beijingGroup';
import { seedMonitor } from './monitorDemo';
import { USERS } from './users';
import { settleDemoFinish, settleDemoInit, settleDemoSettle } from './settleDemo';
import { allocTargets, retitleTargets } from './targetAlloc';
import { shiftMonths } from '@/utils/checks';
import * as E from '@/utils/engine';
import { seedSchemeLibrary } from '@/utils/schemeLibrary';
import { addDays } from '@/utils/lc';
import { policyNoOf } from '@/utils/rewardTiers';
import { reviewIndicator, saveIndicator, seedLibrary, submitIndicator } from '@/utils/indicatorLib';

/** 业务日期（演示环境固定） */
export const TODAY = '2026-11-30';

export const PERMS: { key: string; name: string; group: string }[] = [
  { key: 'plan.edit', name: '方案配置与立项发起', group: '方案立项' },
  { key: 'plan.change', name: '方案变更与终止发起', group: '方案立项' },
  { key: 'approve', name: '审批办理', group: '审批' },
  { key: 'budget.view', name: '预算池查询', group: '预算管理' },
  { key: 'budget.manage', name: '额度下拨与调剂', group: '预算管理' },
  { key: 'budget.adjust', name: '方案预算追加与调减', group: '预算管理' },
  { key: 'monitor.view', name: '执行监控查询', group: '执行监控' },
  { key: 'accrual.create', name: '预提发起', group: '预提与兑现' },
  { key: 'settle.create', name: '兑现发起与调整', group: '预提与兑现' },
  { key: 'settle.push', name: '发放批次推送', group: '预提与兑现' },
  { key: 'eval.create', name: '方案评价与模板萃取', group: '方案评价' },
  { key: 'eval.view', name: '评价与对标查询', group: '方案评价' },
  { key: 'ind.build', name: '自定义指标构建', group: '指标中心' },
  { key: 'ind.publish', name: '指标下发申请（总部）', group: '指标中心' },
  { key: 'ind.review', name: '指标下发复核（总部）', group: '指标中心' },
  { key: 'lib.manage', name: '标准库与参数维护', group: '基础配置' },
  { key: 'sys.manage', name: '流程、权限与接口管理', group: '系统管理' },
];

const node = (name: string, role: RoleKey, scope: FlowNode['scope'] = 'self', cond?: FlowNode['cond']): FlowNode => ({ id: `${role}-${scope}-${name}`, name, role, scope, cond });
const flows: Record<DocType, FlowNode[]> = {
  initiation: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务审核', 'finance', 'branch'), node('预算确认', 'budget', 'branch'), node('机构负责人审批', 'leader', 'branch'), node('总公司渠道部门审批', 'deptHead', 'hq', { kind: 'amountGte', value: 20000000 })],
  change: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务审核', 'finance', 'branch'), node('机构负责人审批', 'leader', 'branch')],
  adjust: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('预算管理岗审核', 'budget', 'branch'), node('机构负责人审批', 'leader', 'branch', { kind: 'amountGte', value: 500000 }), node('上级预算管理岗复核', 'budget', 'hq', { kind: 'crossSubject' })],
  allocate: [node('财务审核', 'finance'), node('机构负责人审批', 'leader')],
  accrual: [node('渠道部门负责人确认', 'deptHead', 'branch'), node('预算管理岗复核', 'budget', 'branch')],
  settle: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务复核', 'finance', 'branch'), node('机构负责人审批', 'leader', 'branch')],
  clawback: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务审核', 'finance', 'branch')],
  terminate: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务审核', 'finance', 'branch'), node('机构负责人审批', 'leader', 'branch')],
  evaluate: [node('渠道部门负责人审核', 'deptHead', 'branch'), node('财务审核', 'finance', 'branch')],
};

export const defaultSettings = (): Settings => ({
  flows: structuredClone(flows),
  perms: {
    handler: ['plan.edit', 'plan.change', 'ind.build', 'ind.publish', 'budget.view', 'budget.adjust', 'monitor.view', 'settle.create', 'eval.create', 'eval.view'],
    deptHead: ['approve', 'ind.build', 'ind.review', 'budget.view', 'monitor.view', 'eval.view'],
    finance: ['approve', 'budget.view', 'monitor.view', 'accrual.create', 'settle.push', 'eval.view'],
    budget: ['approve', 'budget.view', 'budget.manage', 'monitor.view', 'eval.view'],
    leader: ['approve', 'budget.view', 'monitor.view', 'eval.view'],
    admin: ['budget.view', 'monitor.view', 'eval.view', 'lib.manage', 'sys.manage'],
  },
  alert: { poolLow: 0.1, costAhead: 0.1, targetLag: 0.15, approvalDays: 2, evalDays: 30 },
  budget: { allowCrossSubject: true, allowCrossChannel: false, occupyAt: 'submit', yearEndVoid: true },
  params: [
    { id: 'PA-01', name: '期交保费折标系数（10年期及以上）', level: '公司级', owner: '总公司个险销售部', value: '1.0', scope: '个险渠道', from: '2026-01-01', to: '2026-12-31', source: '本系统维护' },
    { id: 'PA-02', name: '期交保费折标系数（5年期）', level: '公司级', owner: '总公司个险销售部', value: '0.5', scope: '个险渠道', from: '2026-01-01', to: '2026-12-31', source: '本系统维护' },
    { id: 'PA-03', name: '13个月继续率达标阈值', level: '机构级', owner: '湖北分公司个险销售部', value: '85%', scope: '湖北分公司', from: '2026-01-01', to: '2026-12-31', source: '本系统维护' },
    { id: 'PA-04', name: '13个月继续率达标阈值', level: '机构级', owner: '浙江分公司渠道部门', value: '88%', scope: '浙江分公司', from: '2026-01-01', to: '2026-12-31', source: '本系统维护' },
    { id: 'PA-05', name: '月度参会率达标阈值', level: '机构级', owner: '湖北分公司个险销售部', value: '80%', scope: '湖北分公司', from: '2026-07-01', to: '2026-12-31', source: '本系统维护' },
    { id: 'PA-06', name: '报备费用率', level: '公司级', owner: '数据中台', value: '按产品', scope: '全渠道', from: '2026-01-01', to: '2026-12-31', source: '数据中台同步' },
    { id: 'PA-07', name: '佣金率', level: '公司级', owner: '数据中台', value: '按产品、缴费年期', scope: '全渠道', from: '2026-01-01', to: '2026-12-31', source: '数据中台同步' },
    { id: 'PA-08', name: '考核价值率', level: '公司级', owner: '数据中台', value: '按产品', scope: '全渠道', from: '2026-01-01', to: '2026-12-31', source: '数据中台同步' },
    { id: 'PA-09', name: '犹豫期判定：15日后承保视同当月已过犹豫期', level: '公司级', owner: '总公司个险销售部', value: '启用', scope: '个险渠道', from: '2026-01-01', to: '2026-12-31', source: '本系统维护' },
  ],
  subjectMap: [
    { subject: '11500010 激励推动费', account: '6601150010 业务推动费-激励推动', costCenter: '渠道销售成本中心' },
    { subject: '12600010 新增组织发展', account: '6601260010 组织发展费-新增', costCenter: '渠道组织发展成本中心' },
    { subject: '12600030 内部晋升组织发展', account: '6601260030 组织发展费-内部晋升', costCenter: '渠道组织发展成本中心' },
    { subject: '12800011 客户经营活动费', account: '6601280011 客户经营费-活动', costCenter: '客户经营成本中心' },
    { subject: '11500011 客户经营支持', account: '6601150011 业务推动费-客户经营支持', costCenter: '客户经营成本中心' },
    { subject: '11500012 基础管理支持', account: '6601150012 业务推动费-基础管理支持', costCenter: '渠道销售成本中心' },
    { subject: '12300050 外勤专业训练费', account: '6601230050 教育训练费-外勤专业训练', costCenter: '渠道培训成本中心' },
    { subject: '12800013 基础管理活动费', account: '6601280013 客户经营费-基础管理活动', costCenter: '渠道销售成本中心' },
  ],
});

/* ---------- 演示方案：在方案录入样例基础上补充当前在办的方案 ---------- */
function clone(srcId: string, id: string, months: number, patch: (s: Scheme) => void): Scheme {
  const src = schemeSeed.find((x) => x.id === srcId)!;
  const s: Scheme = JSON.parse(JSON.stringify(src).replace(/"(20\d\d-\d\d-\d\d)"/g, (_m, d: string) => `"${shiftMonths(d, months)}"`));
  s.id = id; s.code = ''; s.status = 'draft'; s.version = 1; s.source = undefined; s.pending = []; s.updatedBy = '张晓（湖北分公司营销部）'; s.updatedAt = '2026-11-20 10:00';
  patch(s);
  retitleTargets(s);
  s.settlement.schemeCap.enabled = true; s.settlement.schemeCap.base = 'budget'; s.settlement.schemeCap.overflow ??= 'warn';
  s.settlement.crossSchemePolicy ??= 'allBoth'; s.settlement.method ??= 'auto';
  return s;
}
const S31 = 'S-HB-31', S32 = 'S-HB-32', S21 = 'S-HB-21', S22 = 'S-HB-22', S23 = 'S-HB-23', S33 = 'S-HB-33', S24 = 'S-HB-24';
export function demoSchemes(): Scheme[] {
  const fix = (name: string, amount: number) => (s: Scheme) => { s.basic.name = name; s.basic.budgetAmount = amount; s.basic.budgetUnlimited = false; s.basic.budgetUnlimitedReason = undefined; s.basic.parentDoc = undefined; };
  return [
    clone('S-HB-01', S31, 12, fix('2027年1月开门红·荣耀累计奖', 26000000)),
    clone('S-HB-02', S32, 12, fix('2027年1月开门红·荣耀单件奖', 1900000)),
    clone('S-ZJ-01', S33, 11, (s) => { fix('2026年12月开门红·客户答谢会', 360000)(s); Object.assign(s.basic, { channel: '个险', orgId: 'HB', initiatorLevel: '分公司', periodStart: '2026-12-10', periodEnd: '2026-12-20', budgetSubject: '12800011 客户经营活动费' }); s.settlement.channels = ['费用报销']; s.settlement.method = 'reimburse'; }),
    clone('S-HB-13', S21, 3, fix('2026年四季度组织发展·准主任政策', 1600000)),
    clone('S-HB-11', S24, 3, fix('2026年11月组织发展·新人学习津贴', 600000)),
    clone('S-HB-11', S22, 4, (s) => { fix('2026年12月组织发展·新人学习津贴', 1250000)(s); }),
    clone('S-HB-12', S23, 5, fix('2026年12月组织发展·新人三鑫津贴', 900000)),
    ...structuredClone(schemeSeed).map((s) => ({ ...s, status: 'draft' as const })),
    ...structuredClone(hb2607Schemes),
  ];
}

export function emptyState(): LCState {
  return { masters: [], runtimes: [], docs: [], pools: [], entries: [], ifaces: [], batches: [], templates: [], notices: [], logs: [], settings: defaultSettings(), indicators: [], seq: 1000 };
}

export function buildSeed(): E.World {
  const w: E.World = { lc: emptyState(), schemes: demoSchemes() };
  const lc = w.lc;
  // 指标中心：由已登记方案的指标口径归集，方案改为引用
  lc.indicators = seedLibrary(w.schemes, '2026-01-05 09:00');
  const at = (uid: string, now: string): E.Ctx => ({ w, user: USERS.find((u) => u.id === uid)!, now });
  /** 按审批链逐级通过：每个环节的办理时间晚于提交时间与上一环节（工作时间 10:20、15:20 两个时点依次顺延） */
  const pass = (docId: string, day: string, upTo = 99) => {
    const doc = lc.docs.find((d) => d.id === docId)!;
    let i = 0, k = 0, last = doc.submittedAt ?? doc.createdAt;
    while (doc.status === 'approving' && i < upTo) {
      const cur = doc.steps.find((s) => s.status === 'current')!;
      let now = '';
      do { now = `${addDays(day, Math.floor(k / 2))} ${String(10 + (k % 2) * 5).padStart(2, '0')}:20`; k++; } while (now <= last);
      E.act(at(cur.userId!, now), docId, 'approve', ['同意。', '预算额度已核对，同意。', '同意，请按方案执行。', ''][i % 4]);
      last = now; i++;
    }
  };
  const pool = (id: string, orgId: string, channel: '个险' | '银代', subject: string, year: number, total: number, time: string) => {
    lc.pools.push({ id, orgId, channel, subject, year });
    lc.entries.push({ id: `E${++lc.seq}`, poolId: id, time, kind: '预算划拨', d: { total }, by: '预算管理系统', note: '预算管理系统划拨' });
    lc.ifaces.unshift({ id: `IF${++lc.seq}`, time, poolId: id, system: '预算管理系统', direction: '接收', biz: '额度划拨', summary: `${orgId === 'HQ' ? '总公司' : orgId}｜${channel}｜${subject}｜${year}年度`, amount: total, status: '成功' });
  };
  const SUB = { jl: '11500010 激励推动费', xz: '12600010 新增组织发展', js: '12600030 内部晋升组织发展', kh: '12800011 客户经营活动费' };
  const master = (id: string, uid: string, now: string, name: string, orgId: string, channel: '个险' | '银代', ps: string, pe: string, goal: string, targets: { label: string; value: number; unit: string }[], kids: string[], sign?: string) => {
    const c = at(uid, now);
    E.createMaster(c, { id, name, orgId, channel, periodStart: ps, periodEnd: pe, goal, targets, attachments: sign ? [{ name: sign, kind: '签报', by: `${c.user.name}（${c.user.dept}）`, at: now }] : [] });
    kids.forEach((k) => E.attachScheme(c, k, id));
    // 主方案目标按预算占比分摊到子方案：子方案目标合计不超过主方案目标
    allocTargets(w, id);
  };
  const settle = (sid: string, period: string, day: string, uid = 'u-hb-1') => { const id = E.genSettle(at(uid, `${day} 09:30`), sid, period); E.submitDraft(at(uid, `${day} 10:00`), id, '系统计算结果已核对。'); pass(id, day); return id; };
  const evaluate = (sid: string, day: string, conclusion: string, suggestion: string, upTo = 99, uid = 'u-hb-1') => {
    const id = E.genEvaluate(at(uid, `${day} 09:30`), sid);
    E.setEvaluate(at(uid, `${day} 09:50`), id, { conclusion, suggestion });
    E.submitDraft(at(uid, `${day} 10:00`), id); pass(id, day, upTo);
    return id;
  };
  const accrual = (month: string, day: string) => { const id = E.genAccrual(at('u-hb-3', `${day} 16:00`), month, '个险'); E.submitDraft(at('u-hb-3', `${day} 16:30`), id, '按系统计算结果预提。'); pass(id, day); };

  /* 预算划拨与下拨 */
  pool('P-HQ-JL-26', 'HQ', '个险', SUB.jl, 2026, 300000000, '2025-11-01 09:00');
  pool('P-ZJ-JS-25', 'ZJ', '个险', SUB.js, 2025, 500000, '2025-01-06 09:00');
  let d = E.createAllocate(at('u-hq-4', '2025-11-05 10:00'), 'P-HQ-JL-26', [{ orgId: 'HB', amount: 60000000 }, { orgId: 'ZJ', amount: 45000000 }, { orgId: 'NM', amount: 30000000 }], '2026年度个险渠道激励推动费首批下拨');
  pass(d, '2025-11-05');
  pool('P-HB-XZ-26', 'HB', '个险', SUB.xz, 2026, 8000000, '2026-01-05 09:00');
  pool('P-HB-JS-26', 'HB', '个险', SUB.js, 2026, 4200000, '2026-01-05 09:00');
  pool('P-HB-KH-26', 'HB', '个险', SUB.kh, 2026, 2000000, '2026-01-05 09:00');
  pool('P-ZJ-JL-26Y', 'ZJ', '银代', SUB.jl, 2026, 3000000, '2026-01-05 09:00');
  pool('P-ZJ-KH-26Y', 'ZJ', '银代', SUB.kh, 2026, 1000000, '2026-01-05 09:00');

  /* 丽水中支 2025年12月组织发展（已评价） */
  master('M-ZJ-2512', 'u-zj-1', '2025-11-10 09:00', '丽水中支个险渠道2025年12月组织发展方案', 'ZJ-LS', '个险', '2025-12-01', '2025-12-31', '稳定主管队伍，提升架构留存。', [{ label: '新晋主管人数', value: 12, unit: '人' }], ['S-ZJ-12'], '个险25年12月组织发展方案.doc');
  d = E.submitInitiation(at('u-zj-1', '2025-11-12 10:00'), 'M-ZJ-2512', [{ schemeId: 'S-ZJ-12', amount: 80000 }], '按分公司组织发展政策承接。'); pass(d, '2025-11-12');
  E.tick(at('u-admin', '2025-12-01 00:10'));
  d = settle('S-ZJ-12', '全期', '2026-01-08', 'u-zj-1'); E.pushCommission(at('u-zj-3', '2026-01-15 15:00'), '2026-01'); E.confirmReceipt(at('u-zj-3', '2026-01-16 09:00'), lc.batches[0].id);
  evaluate('S-ZJ-12', '2026-01-25', '方案达成预期，主管留存率较上期提升。', '建议下一期提高直辖组人力门槛。', 99, 'u-zj-1');

  /* 湖北 2026年1月首爆（已结清，其中一个待评价） */
  master('M-HB-2601', 'u-hb-1', '2025-11-17 09:00', '2026年1月首爆营销企划案', 'HB', '个险', '2025-11-21', '2026-01-03', '实现2026年开门红首爆期交保费目标，带动绩优人力增长。', [{ label: '首年期交保费', value: 500000000, unit: '元' }, { label: '绩优人力', value: 2600, unit: '人' }], ['S-HB-01', 'S-HB-02', 'S-HB-04'], '关于下发2026年1月首爆营销企划案的通知.pdf');
  d = E.submitInitiation(at('u-hb-1', '2025-11-18 10:00'), 'M-HB-2601', [{ schemeId: 'S-HB-01', amount: 24240000 }, { schemeId: 'S-HB-02', amount: 1800000 }, { schemeId: 'S-HB-04', amount: 1000000 }], '2026年开门红首爆方案，测算底稿见附件。', { crossYear: '开门红方案提前占用2026年度预算，经总公司个险销售部授权（新保个险〔2025〕118号）。', attachments: [{ name: '首爆方案测算底稿.xlsx', kind: '测算底稿', by: '张晓（湖北分公司营销部）', at: '2025-11-18 09:40' }, { name: '套利风险测算表.xlsx', kind: '套利测算', by: '张晓（湖北分公司营销部）', at: '2025-11-18 09:42' }] });
  pass(d, '2025-11-18');
  E.tick(at('u-admin', '2025-11-21 00:10'));
  accrual('2026-01', '2026-01-31');
  settle('S-HB-01', '全期', '2026-02-20'); settle('S-HB-02', '全期', '2026-02-20'); settle('S-HB-04', '全期', '2026-02-21');
  E.pushCommission(at('u-hb-3', '2026-02-26 15:00'), '2026-02'); E.confirmReceipt(at('u-hb-3', '2026-02-27 09:00'), lc.batches[0].id);
  evaluate('S-HB-02', '2026-03-10', '单件奖对大单件均有明显拉动，件均保费较上年同期提升。', '建议保留档位结构，适度提高最高档门槛。');
  evaluate('S-HB-04', '2026-03-11', '机构费用政策执行到位，费用使用与目标达成匹配。', '建议按机构达成率分档拨付。');
  {
    // 追回冲销挂原兑现单、原清单人员；审批通过后随 4 月发放批次扣回
    const sd = lc.docs.find((x) => x.type === 'settle' && x.schemeIds[0] === 'S-HB-01')!;
    const claw = [{ row: sd.payload.rows![26], amount: 15000 }, { row: sd.payload.rows![34], amount: 8400 }];
    d = E.createClawback(at('u-hb-1', '2026-04-12 10:00'), { schemeId: 'S-HB-01', settleDocId: sd.id, method: '扣佣', reason: '犹豫期后退保，按方案约定追回对应奖励。', rows: claw.map(({ row, amount }) => ({ rowId: row.id, agentCode: row.agentCode, name: row.name, policyNo: policyNoOf(row.agentCode, 0, '2026'), amount, reason: '退保' })) });
    pass(d, '2026-04-12');
    E.pushCommission(at('u-hb-3', '2026-04-20 15:00'), '2026-04'); E.confirmReceipt(at('u-hb-3', '2026-04-21 09:00'), lc.batches[0].id);
  }

  /* 湖北 2026年三季度组织发展 */
  master('M-HB-2607', 'u-hb-1', '2026-06-25 09:00', '营销渠道2026年三季度组织发展方案', 'HB', '个险', '2026-07-01', '2026-09-30', '提升新人留存与主管晋升，夯实队伍基础。', [{ label: '新增有效人力', value: 900, unit: '人' }, { label: '新晋主管人数', value: 260, unit: '人' }], ['S-HB-12', 'S-HB-13'], '湖北分公司营销渠道2026年7月组织发展方案.docx');
  d = E.submitInitiation(at('u-hb-1', '2026-06-26 10:00'), 'M-HB-2607', [{ schemeId: 'S-HB-12', amount: 900000 }, { schemeId: 'S-HB-13', amount: 1500000 }], '三季度组织发展方案。'); pass(d, '2026-06-26');
  E.tick(at('u-admin', '2026-07-01 00:10'));
  master('M-HB-2608', 'u-hb-1', '2026-07-27 09:00', '营销渠道2026年8月组织发展方案', 'HB', '个险', '2026-08-01', '2026-08-31', '提升新人转正率。', [{ label: '转正人数', value: 79, unit: '人' }], ['S-HB-11'], '湖北分公司营销渠道2026年8月组织发展方案.docx');
  d = E.submitInitiation(at('u-hb-1', '2026-07-28 10:00'), 'M-HB-2608', [{ schemeId: 'S-HB-11', amount: 1200000 }], '8月组织发展方案。'); pass(d, '2026-07-28');
  accrual('2026-07', '2026-07-31');
  E.tick(at('u-admin', '2026-08-01 00:10'));
  settle('S-HB-12', '全期', '2026-08-05'); settle('S-HB-13', '2026年7月', '2026-08-06');
  E.pushCommission(at('u-hb-3', '2026-08-12 15:00'), '2026-08'); E.confirmReceipt(at('u-hb-3', '2026-08-13 09:00'), lc.batches[0].id);
  const ev12 = evaluate('S-HB-12', '2026-08-25', '新人三鑫津贴带动新人首月出单率提升，新增转正接近目标，单位投入处于合理水平。', '建议沉淀为新人培育类标准模板。');
  E.extractTemplate(at('u-hb-1', '2026-08-28 10:00'), 'S-HB-12', '新人首月逐月津贴模板', '新人入司前三个月，按月出单与出勤达标发放津贴', '逐月计算、连续达标递进；与新人学习津贴不重复享受');
  void ev12;
  accrual('2026-08', '2026-08-31');
  settle('S-HB-13', '2026年8月', '2026-09-05'); settle('S-HB-11', '全期', '2026-09-08');
  E.pushCommission(at('u-hb-3', '2026-09-10 15:00'), '2026-09'); E.confirmReceipt(at('u-hb-3', '2026-09-11 09:00'), lc.batches[0].id);
  evaluate('S-HB-11', '2026-09-25', '8月新增转正接近目标但未达成；新人学习津贴覆盖面较广，人均津贴成本可控。', '建议与继续率指标挂钩。');

  /* 湖北 2026年10月业务推动（9 月立项，9、10 月末纳入预提）：只在浏览器装载；回归测试沿用其余基础数据 */
  const withDemo = typeof window !== 'undefined';
  if (withDemo) settleDemoInit(w);

  /* 湖北 2026年四季度组织发展（执行中、已部分兑现） */
  master('M-HB-2610', 'u-hb-1', '2026-09-23 09:00', '营销渠道2026年四季度组织发展方案', 'HB', '个险', '2026-10-01', '2026-12-31', '保持主管晋升节奏，为2027年开门红储备架构。', [{ label: '新晋主管人数', value: 280, unit: '人' }], [S21], '湖北分公司营销渠道2026年四季度组织发展方案.docx');
  d = E.submitInitiation(at('u-hb-1', '2026-09-24 10:00'), 'M-HB-2610', [{ schemeId: S21, amount: 1600000 }], '四季度延续准主任政策。'); pass(d, '2026-09-24');
  accrual('2026-09', '2026-09-30');
  E.tick(at('u-admin', '2026-10-01 00:10'));
  settle('S-HB-13', '2026年9月', '2026-10-08');
  E.pushCommission(at('u-hb-3', '2026-10-12 15:00'), '2026-10'); E.confirmReceipt(at('u-hb-3', '2026-10-13 09:00'), lc.batches[0].id);
  d = E.createAdjust(at('u-hb-4', '2026-10-20 10:00'), { adjustKind: '调剂', poolId: 'P-HB-XZ-26', toPoolId: 'P-HB-JS-26', amount: 500000, reason: '四季度主管晋升政策投入增加，由新增组织发展科目结余调剂。' }); pass(d, '2026-10-20');
  accrual('2026-10', '2026-10-31');
  pool('P-HQ-JL-27', 'HQ', '个险', SUB.jl, 2027, 200000000, '2026-10-26 09:00');
  d = E.createAllocate(at('u-hq-4', '2026-11-02 10:00'), 'P-HQ-JL-27', [{ orgId: 'HB', amount: 30000000 }], '2027年开门红激励推动费提前下拨'); pass(d, '2026-11-02');
  settle(S21, '2026年10月', '2026-11-05');

  /* 湖北 2026年11月新人学习津贴：执行中因政策调整全部终止 */
  master('M-HB-2611', 'u-hb-1', '2026-10-22 09:00', '营销渠道2026年11月组织发展方案', 'HB', '个险', '2026-11-01', '2026-11-30', '延续新人转正支持政策。', [{ label: '转正人数', value: 60, unit: '人' }], [S24], '湖北分公司营销渠道2026年11月组织发展方案.docx');
  d = E.submitInitiation(at('u-hb-1', '2026-10-23 10:00'), 'M-HB-2611', [{ schemeId: S24, amount: 600000 }], '11月新人学习津贴。'); pass(d, '2026-10-23');
  E.tick(at('u-admin', '2026-11-01 00:10'));
  d = E.createTerminate(at('u-hb-1', '2026-11-16 10:00'), { schemeId: S24, kind: '全部终止', date: '2026-11-16', keep: 0, reason: '总公司统一调整新人培育政策，自12月起执行新标准，本方案不再兑现，由12月方案承接。', attachments: [{ name: '关于调整新人培育政策的通知.pdf', kind: '终止依据', by: '张晓（湖北分公司营销部）', at: '2026-11-16 09:50' }] });
  pass(d, '2026-11-16');
  E.pushCommission(at('u-hb-3', '2026-11-10 15:00'), '2026-11'); E.confirmReceipt(at('u-hb-3', '2026-11-11 09:00'), lc.batches[0].id);
  /* 10月业务推动方案 11 月兑现、发放与追回（兑现时冲销 9、10 月预提） */
  if (withDemo) settleDemoSettle(w);

  /* 湖北 2027年开门红（执行中，占用2027年度预算） */
  master('M-HB-2701', 'u-hb-1', '2026-11-05 09:00', '2027年1月开门红营销企划案', 'HB', '个险', '2026-11-21', '2027-01-03', '实现2027年开门红期交保费目标，绩优人力同比增长。', [{ label: '首年期交保费', value: 540000000, unit: '元' }, { label: '绩优人力', value: 2800, unit: '人' }], [S31, S32, S33], '关于下发2027年1月开门红营销企划案的通知.pdf');
  E.setLedger(at('u-hb-1', '2026-11-05 09:30'), S33, { item: '客户答谢会（场次）', quota: 36, unitPrice: 10000 });
  d = E.submitInitiation(at('u-hb-1', '2026-11-06 10:00'), 'M-HB-2701', [{ schemeId: S31, amount: 26000000 }, { schemeId: S32, amount: 1900000 }, { schemeId: S33, amount: 360000 }], '2027年开门红方案，测算底稿见附件。', { crossYear: '开门红方案提前占用2027年度预算，经总公司个险销售部授权（新保个险〔2026〕126号）。', attachments: [{ name: '开门红方案测算底稿.xlsx', kind: '测算底稿', by: '张晓（湖北分公司营销部）', at: '2026-11-06 09:40' }, { name: '套利风险测算表.xlsx', kind: '套利测算', by: '张晓（湖北分公司营销部）', at: '2026-11-06 09:42' }] });
  pass(d, '2026-11-06');
  E.tick(at('u-admin', '2026-11-21 00:10'));
  /* 开门红单件奖：执行中变更（提高预算），变更通过后待办理预算追加 */
  {
    const cid = E.createChangeDraft(at('u-hb-1', '2026-11-24 09:30'), S32, '开门红首周大单件数高于预期，上调方案预算并延续现有档位。', 'S-HB-32-C2');
    const cd = w.schemes.find((x) => x.id === cid)!; cd.basic.budgetAmount = 2200000;
    d = E.submitChange(at('u-hb-1', '2026-11-24 10:00'), cid, '2026-11-25', '预算由190万元上调至220万元，规则不变。'); pass(d, '2026-11-24');
  }
  evaluate('S-HB-13', '2026-11-26', '准主任政策带动三季度主管晋升人数增长，预算执行率合理。', '建议四季度方案关注晋升后三个月留存。', 1);

  /* 在办：12月新人学习津贴立项（财务审核中）、四季度准主任政策预算追加（渠道部门审核中） */
  master('M-HB-2612', 'u-hb-1', '2026-11-26 09:00', '营销渠道2026年12月组织发展方案', 'HB', '个险', '2026-12-01', '2026-12-31', '年末冲刺新人转正与新人留存。', [{ label: '转正人数', value: 85, unit: '人' }], [S22, S23], '湖北分公司营销渠道2026年12月组织发展方案.docx');
  d = E.submitInitiation(at('u-hb-1', '2026-11-27 10:00'), 'M-HB-2612', [{ schemeId: S22, amount: 1250000 }], '12月新人学习津贴，延续8月方案标准。'); pass(d, '2026-11-27', 1);
  E.createAdjust(at('u-hb-1', '2026-11-29 11:00'), { adjustKind: '追加', schemeId: S21, poolId: 'P-HB-JS-26', amount: 150000, reason: '10—11月晋升人数高于立项预测，按当前进度全期应兑将超出立项预算。' });

  /* 湖北 2026年7月组织发展方案（按 OA 文字稿配置，八个子方案均为草稿，待编辑后提交立项） */
  master(HB2607_MASTER, 'u-hb-1', '2026-11-28 14:00', '营销渠道2026年7月组织发展方案', 'HB', '个险', '2026-07-01', '2026-09-30', '加强组织发展全流程政策支持，全力推动7月新增转正120人目标达成。', [{ label: '7月新增转正', value: 120, unit: '人' }], hb2607Schemes.map((s) => s.id), '湖北分公司营销渠道2026年7月组织发展方案文字稿（OA）0804.docx');

  /* 丽水中支银代渠道草稿 */
  master('M-ZJ-2601', 'u-zj-1', '2026-11-25 09:00', '丽水银代渠道2026年1月业务方案', 'ZJ-LS', '银代', '2026-01-01', '2026-01-31', '提升银代网点活动量与期交产能。', [], ['S-ZJ-01', 'S-ZJ-02'], '丽水银代渠道2026年1月业务方案.doc');

  /* 指标中心：修订并重新下发（v2）、待复核的下发申请、个人指标 */
  const ci = (name: string) => lc.indicators.find((x) => x.name === name);
  const cut = (dimensionId: string, n: number) => ({ id: `sx${n}`, field: { kind: 'dimension' as const, dimensionId }, op: 'isTrue' as const });
  const bank = ci('有效新单规模保费（原口径）');
  if (bank) {
    saveIndicator(at('u-hq-1', '2026-11-18 10:00'), { id: bank.id, name: '有效新单规模保费', desc: bank.desc, level: 'hq', def: { ...bank.def, filters: [...bank.def.filters, cut('D04-13', 1)] }, note: '按2026年四季度考核口径，增加剔除当月退保；名称统一为“有效新单规模保费”。' });
    submitIndicator(at('u-hq-1', '2026-11-18 10:05'), bank.id, '四季度考核口径调整');
    reviewIndicator(at('u-hq-2', '2026-11-19 09:30'), bank.id, true);
  }
  const fyc = ci('个险有效FYC');
  if (fyc) {
    const id = saveIndicator(at('u-hq-1', '2026-11-27 15:00'), { name: '个险有效FYC（剔除自保互保）', desc: '用于2027年开门红竞赛类方案：在个险有效FYC基础上剔除自保件、互保件。', level: 'hq', channel: '个险', def: { ...fyc.def, filters: [...fyc.def.filters, cut('D04-14', 2), cut('D04-15', 3)] } });
    submitIndicator(at('u-hq-1', '2026-11-27 15:10'), id, '2027年开门红竞赛统一口径，申请下发全辖');
  }
  const cnt = ci('个险有效件数');
  if (cnt) saveIndicator(at('u-hb-1', '2026-11-26 16:20'), { name: '有效件数（剔除自保互保）', desc: '荣耀单件奖测算备用。', level: 'mine', channel: '个险', def: { ...cnt.def, filters: [...cnt.def.filters, cut('D04-14', 4), cut('D04-15', 5)] } });

  if (withDemo) settleDemoFinish(w);
  E.tick(at('u-admin', `${TODAY} 00:10`));
  lc.notices.forEach((n) => { if (n.time < '2026-11-20') n.read = true; });
  // 主方案通用规则：湖北 7 月组织发展方案的“方案说明”上收到主方案，八个子方案继承
  const hb = lc.masters.find((m) => m.id === HB2607_MASTER);
  if (hb) hb.rules = hb2607MasterRules(hb);
  addBeijingBudgetPools(w);
  w.schemes = syncWorld(w).schemes;
  seedMonitor(w, TODAY);
  seedSchemeLibrary(w, TODAY);
  return w;
}
