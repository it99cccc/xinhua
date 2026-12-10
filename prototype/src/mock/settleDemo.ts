/**
 * 兑现中心样例：湖北分公司 2026 年 10 月业务推动方案（规则配置与台账登记各两个子方案、一个机构费用子方案），
 * 通过联动引擎按时间顺序办理，覆盖兑现的各个办理阶段：
 *   待发起（手工兑现）、清单核对中（含逐行调整）、审批中、待推送发放（含扣佣追回）、已发放已回执、追回冲销（扣佣待扣回、追款审批中）。
 */
import type { Scheme } from '@/types/scheme';
import { schemes as schemeSeed } from './schemes';
import { USERS } from './users';
import { shiftMonths } from '@/utils/checks';
import * as E from '@/utils/engine';
import { addDays, personName, rng, scopeOrgs } from '@/utils/lc';
import { allocTargets, retitleTargets, scaleTargets } from './targetAlloc';
import { encodeCsv, paymentHeaders, policyBreakdown } from '@/utils/policyPayments';
import { adjustRow, policyNoOf, rosterOf, withPolicies } from '@/utils/settleView';
import { blankScheme } from '@/utils/blank';

export const SETTLE_DEMO_MASTER = 'M-HB-2610-BD';
const SUBJECT = '11500010 激励推动费';
const AUTHOR = '张晓（湖北分公司个险销售部）';

function clone(srcId: string, id: string, name: string, amount: number): Scheme {
  const src = schemeSeed.find((x) => x.id === srcId)!;
  const s: Scheme = JSON.parse(JSON.stringify(src).replace(/"(20\d\d-\d\d-\d\d)"/g, (_m, d: string) => `"${shiftMonths(d, 10)}"`));
  Object.assign(s, { id, code: '', status: 'draft', version: 1, source: undefined, pending: [], updatedBy: AUTHOR, updatedAt: '2026-09-08 10:00' });
  Object.assign(s.basic, { name, budgetAmount: amount, budgetUnlimited: false, budgetUnlimitedReason: undefined, parentDoc: undefined });
  s.settlement.schemeCap.enabled = true; s.settlement.schemeCap.base = 'budget'; s.settlement.schemeCap.overflow ??= 'warn';
  s.settlement.crossSchemePolicy ??= 'allBoth'; s.settlement.method ??= 'auto';
  // 目标名称随方案期间改写；按数量计奖的目标随预算规模同比例调整
  retitleTargets(s);
  if (src.basic.budgetAmount) scaleTargets(s, amount / src.basic.budgetAmount, '元');
  return s;
}

const S51 = 'S-HB-51', S52 = 'S-HB-52', S53 = 'S-HB-53', S54 = 'S-HB-54', S55 = 'S-HB-55';
const helpers = (w: E.World) => {
  const lc = w.lc;
  const at = (uid: string, now: string): E.Ctx => ({ w, user: USERS.find((u) => u.id === uid)!, now });
  /** 按审批链逐级通过：每个环节的办理时间晚于提交时间与上一环节（工作时间 10:20、15:20 两个时点依次顺延） */
  const pass = (docId: string, day: string, upTo = 99) => {
    const doc = lc.docs.find((d) => d.id === docId)!;
    let i = 0, k = 0, last = doc.submittedAt ?? doc.createdAt;
    while (doc.status === 'approving' && i < upTo) {
      const cur = doc.steps.find((s) => s.status === 'current')!;
      let now = '';
      do { now = `${addDays(day, Math.floor(k / 2))} ${String(10 + (k % 2) * 5).padStart(2, '0')}:20`; k++; } while (now <= last);
      E.act(at(cur.userId!, now), docId, 'approve', ['同意。', '清单与预算占用已核对，同意。', '同意。', ''][i % 4]);
      last = now; i++;
    }
  };
  return { lc, at, pass };
};

/** 第一段（2026-09-08 至 09-21）：建立主方案与五个子方案、立项审批、到期转执行。须在 9 月末预提之前调用 */
export function settleDemoInit(w: E.World) {
  const { lc, at, pass } = helpers(w);
  if (lc.masters.some((m) => m.id === SETTLE_DEMO_MASTER)) return;
  const rule = [
    clone('S-HB-01', S51, '2026年10月业务推动·荣耀累计奖', 3000000),
    clone('S-HB-02', S52, '2026年10月业务推动·荣耀单件奖', 900000),
    clone('S-HB-04', S53, '2026年10月业务推动·机构费用政策奖', 600000),
  ];
  const { periodStart, periodEnd } = rule[0].basic;
  const ledger = (id: string, name: string, amount: number, text: string) => {
    const s = blankScheme(id, USERS.find((u) => u.id === 'u-hb-1')!, 'HB', '个险');
    Object.assign(s, { code: '', updatedAt: '2026-09-08 10:30', updatedBy: AUTHOR });
    Object.assign(s.basic, { name, category: 'BD', subCategory: 'BD-01', periodStart, periodEnd, budgetSubject: SUBJECT, budgetAmount: amount, noTarget: true });
    s.settlement.method = 'manual'; s.settlement.channels = ['佣金加款'];
    return { s, text, amount };
  };
  const ledgers = [
    ledger(S54, '2026年10月业务推动·高峰会达标奖', 480000, '方案期间个人累计首年期交保费达到高峰会入围标准的营销员，按入围保单给予达标奖励；达标名单与金额由分公司个险销售部线下核定，兑现时导入兑现清单。'),
    ledger(S55, '2026年10月业务推动·产说会签单奖', 300000, '方案期间经报备的产品说明会现场签单并承保的保单，按单给予签单奖励；签单名单由各中支报送、分公司核定，兑现时导入兑现清单。'),
  ];
  w.schemes.push(...rule, ...ledgers.map((x) => x.s));

  const c0 = at('u-hb-1', '2026-09-08 09:00');
  E.createMaster(c0, { id: SETTLE_DEMO_MASTER, name: '湖北分公司营销渠道2026年10月业务推动方案', orgId: 'HB', channel: '个险', periodStart: periodStart!, periodEnd: periodEnd!, goal: '四季度业务节奏前置，带动期交保费与绩优人力增长。', targets: [{ label: '首年期交保费', value: 100000000, unit: '元' }], attachments: [{ name: '关于下发2026年10月业务推动方案的通知.pdf', kind: '签报', by: AUTHOR, at: '2026-09-08 09:00' }] });
  [...rule.map((s) => s.id), S54, S55].forEach((id) => E.attachScheme(c0, id, SETTLE_DEMO_MASTER));
  allocTargets(w, SETTLE_DEMO_MASTER);
  ledgers.forEach(({ s, text, amount }) => { lc.runtimes.find((r) => r.schemeId === s.id)!.kind = 'ledger'; E.setLedger(c0, s.id, { rule: text, item: text, quota: 1, unitPrice: amount }); });
  const d = E.submitInitiation(at('u-hb-1', '2026-09-10 10:00'), SETTLE_DEMO_MASTER, [...rule.map((s) => ({ schemeId: s.id, amount: s.basic.budgetAmount! })), ...ledgers.map((x) => ({ schemeId: x.s.id, amount: x.amount }))], '10月业务推动方案，测算底稿见附件。', { attachments: [{ name: '10月业务推动方案测算底稿.xlsx', kind: '测算底稿', by: AUTHOR, at: '2026-09-10 09:40' }] });
  pass(d, '2026-09-10');
  E.tick(at('u-admin', `${periodStart} 00:10`));
}

/** 第二段（2026-11-10 至 11-29）：五个子方案的兑现、发放与追回，覆盖兑现各办理阶段。须在 10 月末预提之后调用 */
export function settleDemoSettle(w: E.World) {
  const { lc, at, pass } = helpers(w);
  const find = (id: string) => w.schemes.find((x) => x.id === id)!;
  if (!lc.masters.some((m) => m.id === SETTLE_DEMO_MASTER) || lc.docs.some((x) => x.type === 'settle' && x.schemeIds[0] === S51)) return;
  const rule = [find(S51), find(S52), find(S53)]; const ledgers = [{ s: find(S54) }, { s: find(S55) }];
  let d = '';

  /* 荣耀累计奖：自动兑现，已发放并回执 */
  const d51 = E.genSettle(at('u-hb-1', '2026-11-10 09:30'), S51, '全期');
  E.submitDraft(at('u-hb-1', '2026-11-10 10:00'), d51, '系统计算结果已核对。'); pass(d51, '2026-11-10');
  const b51 = E.pushCommission(at('u-hb-3', '2026-11-17 15:00'), '2026-11', '个险'); E.confirmReceipt(at('u-hb-3', '2026-11-18 09:00'), b51);
  const doc51 = lc.docs.find((x) => x.id === d51)!; const s51 = rule[0];
  const paid = withPolicies(rosterOf(lc, doc51, s51).rows.slice(0, 40), doc51, s51);
  // 追回与高峰会名单取同一批人员（清单中位置靠后的三人），发放批次按工号合并
  const P1 = 24, P2 = 33, P3 = 37;
  const lineOf = (i: number) => policyBreakdown([paid[i]])[0];

  /* 高峰会达标奖：手工兑现，导入逐单清单，已审定待推送 */
  const d54 = E.genSettle(at('u-hb-1', '2026-11-20 09:30'), S54, '全期');
  {
    const r = rng('S-HB-54-list'); const orgs = scopeOrgs(ledgers[0].s);
    const people = [paid[P1], paid[P2], ...Array.from({ length: 34 }, () => ({ agentCode: `HB${300000 + Math.floor(r() * 99999)}`, name: personName(r), org: orgs[Math.floor(r() * orgs.length)] }))];
    const records: (string | number)[][] = [paymentHeaders];
    people.forEach((p) => {
      const n = r() < 0.4 ? 2 : 1;
      for (let j = 0; j < n; j++) { const measure = Math.round((60000 + r() * 260000) / 1000) * 1000; records.push([p.agentCode, p.name, p.org, '高峰会达标奖', policyNoOf(p.agentCode, j + 4, '2026'), measure, measure >= 200000 ? 12000 : measure >= 100000 ? 8000 : 5000]); }
    });
    E.importSettleDetails(at('u-hb-1', '2026-11-20 10:10'), d54, '10月高峰会达标奖兑现清单.csv', encodeCsv(records));
  }
  E.submitDraft(at('u-hb-1', '2026-11-20 10:30'), d54, '达标名单经个险销售部核定，清单已导入。'); pass(d54, '2026-11-23');

  /* 追回冲销：退保扣佣（已审定，随下一发放批次扣回）、违规追款（审批中） */
  d = E.createClawback(at('u-hb-1', '2026-11-25 10:00'), { schemeId: S51, settleDocId: d51, method: '扣佣', reason: '保单于犹豫期后退保，按方案约定追回该保单对应奖励。', rows: [P1, P2].map((i) => ({ rowId: paid[i].id, agentCode: paid[i].agentCode, name: paid[i].name, policyNo: lineOf(i).policyNo, amount: lineOf(i).net, reason: '退保' })) });
  pass(d, '2026-11-25');
  d = E.createClawback(at('u-hb-1', '2026-11-28 14:00'), { schemeId: S51, settleDocId: d51, method: '追款', reason: '稽核发现代签名销售行为，按方案约定取消获奖资格并追回已发奖励；人员已离司，线下追款。', rows: [{ rowId: paid[P3].id, agentCode: paid[P3].agentCode, name: paid[P3].name, policyNo: lineOf(P3).policyNo, amount: paid[P3].amount, reason: '违规' }] });
  pass(d, '2026-11-28', 1);

  /* 荣耀单件奖：自动兑现，逐行调整后提交，财务复核中 */
  const d52 = E.genSettle(at('u-hb-1', '2026-11-26 09:30'), S52, '全期');
  {
    const doc = lc.docs.find((x) => x.id === d52)!; const rows = rosterOf(lc, doc, rule[1]).rows;
    // 核减、补计各一件：取只有一张达标保单的人员，金额为一件的档位金额
    const ones = rows.filter((x) => x.policies?.length === 1 && x.tier === '第 1 档');
    const cutRow = ones[3] ?? rows[rows.length - 1]; const addRow = ones[11] ?? rows[rows.length - 2];
    adjustRow(at('u-hb-1', '2026-11-26 10:05'), d52, cutRow, -cutRow.amount, '保单于统计期内撤单，系统取数时点晚于撤单日，核减该单奖励。');
    adjustRow(at('u-hb-1', '2026-11-26 10:12'), d52, addRow, ones[0]?.amount ?? 666, '11月2日承保保单回执回销延迟未计入，经中支核实后补计一件。');
  }
  E.submitDraft(at('u-hb-1', '2026-11-27 10:00'), d52, '系统计算结果已核对，2 笔调整附说明。'); pass(d52, '2026-11-27', 1);

  /* 机构费用政策奖：对象为机构，清单核对中 */
  const d53 = E.genSettle(at('u-hb-1', '2026-11-29 09:30'), S53, '全期');
  {
    const doc = lc.docs.find((x) => x.id === d53)!; const rows = rosterOf(lc, doc, rule[2]).rows;
    adjustRow(at('u-hb-1', '2026-11-29 10:20'), d53, rows[1], -2000, '该营业部一场活动未按要求留存签到表，核减对应费用。');
  }
}

/** 收尾：记录按时间排列。在全部初始数据办理完毕后调用 */
export function settleDemoFinish(w: E.World) {
  const lc = w.lc;

  /* 记录按时间排列，与其余样例衔接 */
  const desc = <T,>(list: T[], key: (x: T) => string) => { const order = new Map(list.map((x, i) => [x, i])); list.sort((a, b) => key(b).localeCompare(key(a)) || order.get(a)! - order.get(b)!); };
  desc(lc.docs, (x) => x.createdAt); desc(lc.ifaces, (x) => x.time); desc(lc.batches, (x) => x.time); desc(lc.logs, (x) => x.time); desc(lc.notices, (x) => x.time);
  const order = new Map(lc.entries.map((x, i) => [x, i])); lc.entries.sort((a, b) => a.time.localeCompare(b.time) || order.get(a)! - order.get(b)!);
}

/** 一次装载全部三段（不经主时间线时使用） */
export function addSettleDemo(w: E.World) {
  if (w.lc.masters.some((m) => m.id === SETTLE_DEMO_MASTER)) return;
  settleDemoInit(w); settleDemoSettle(w); settleDemoFinish(w);
}
