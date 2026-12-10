import type { SettleRow } from '@/types/lifecycle';

const cents = (n: number) => Math.round(n * 100);
export const sumMoney = (values: number[]) => values.reduce((sum, v) => sum + cents(v), 0) / 100;

/** 金额按业绩分摊到分。对小额调减优先按业绩扣减，单张最多扣至零。 */
export function distribute(amount: number, weights: number[], limits?: number[]): number[] {
  let left = Math.abs(cents(amount));
  const parts = weights.map(() => 0);
  const capacities = weights.map((_, i) => limits ? cents(limits[i]) : Infinity);
  while (left > 0) {
    const eligible = weights.map((_, i) => i).filter(i => parts[i] < capacities[i]);
    if (!eligible.length) throw new Error('调整金额超过可分摊金额');
    const weight = eligible.reduce((n, i) => n + weights[i], 0);
    const before = left;
    for (const i of eligible) {
      const share = Math.floor(before * (weight ? weights[i] / weight : 1 / eligible.length));
      const n = Math.min(left, share, capacities[i] - parts[i]);
      parts[i] += n;
      left -= n;
    }
    if (left === 0) break;
    // 尾差归业绩最大的保单。遇到调减上限时重新计算剩余保单的比例。
    if (eligible.every(i => parts[i] < capacities[i])) {
      const largest = eligible.reduce((a, b) => weights[b] > weights[a] ? b : a);
      const n = Math.min(left, capacities[largest] - parts[largest]);
      parts[largest] += n;
      left -= n;
    }
  }
  return parts.map(n => (amount < 0 ? -n : n) / 100);
}

export function policyBreakdown(rows: SettleRow[]) {
  return rows.flatMap(r => {
    const policies = r.policies ?? [];
    if (!policies.length) return [];
    const weights = policies.map(p => p.measure);
    const fallback = weights.some(Boolean) ? weights : policies.map(p => p.amount);
    const deltas = r.policySplit === 'byPerformance'
      ? distribute(sumMoney([r.amount, r.adjust]), fallback).map((v, i) => sumMoney([v, -policies[i].amount]))
      : distribute(r.adjust, fallback, r.adjust < 0 ? policies.map(p => p.amount) : undefined);
    const total = sumMoney(weights);
    return policies.map((p, i) => ({
      ...p, key: JSON.stringify([r.id, p.policyNo]), agentCode: r.agentCode, name: r.name, org: r.org,
      rewardName: r.rewardName, share: total ? p.measure / total : null, adjust: deltas[i],
      net: sumMoney([p.amount, deltas[i]]),
    }));
  });
}

export function summarizePayments(rows: SettleRow[]) {
  const orgs = new Map<string, { codes: Set<string>; cents: number }>();
  for (const row of rows) {
    const org = orgs.get(row.org) ?? { codes: new Set<string>(), cents: 0 };
    org.codes.add(row.agentCode);
    org.cents += cents(row.amount);
    orgs.set(row.org, org);
  }
  return {
    people: new Set(rows.map(r => r.agentCode)).size,
    orgRows: Array.from(orgs, ([org, v]) => ({ org, people: v.codes.size, amount: v.cents / 100 })),
  };
}

export const paymentHeaders = ['工号', '姓名', '机构', '奖励项', '保单号', '计入业绩', '奖励金额'];
export function encodeCsv(records: (string | number)[][]) {
  return '\uFEFF' + records.map(row => row.map(v => {
    const s = String(v);
    const safe = typeof v === 'string' && /^[=+@\-\t\r]/.test(s) ? "'" + s : s;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}
export function downloadCsv(name: string, records: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob([encodeCsv(records)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvRecords(text: string) {
  const records: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, closed = false;
  const finish = () => { row.push(cell.trim()); cell = ''; closed = false; };
  const end = () => { finish(); if (row.some(Boolean)) records.push(row); row = []; };
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',') finish();
    else if (ch === '\n') end();
    else if (ch === '"' && !cell && !closed) quoted = true;
    else if (ch === '"' || closed) throw new Error('CSV 引号格式有误');
    else cell += ch;
  }
  if (quoted) throw new Error('CSV 引号未闭合');
  end();
  return records;
}

/** 一行对应一个人员、奖励项和保单。金额来自清单，避免按业绩再次计算逐单奖。 */
export function parsePaymentFile(text: string, rewards: string[]): SettleRow[] {
  const [header, ...records] = csvRecords(text);
  const cols = paymentHeaders.map(h => header?.indexOf(h) ?? -1);
  if (cols.includes(-1) || new Set(header).size !== header.length) throw new Error('请使用模板表头：' + paymentHeaders.join('、'));
  if (!records.length) throw new Error('清单没有明细');
  if (records.length > 5000) throw new Error('每次最多导入 5,000 条明细');
  const seen = new Set<string>(), rows = new Map<string, SettleRow>(), people = new Map<string, string>();
  records.forEach((record, index) => {
    const [agentCode, name, org, rewardName, policyNo, measure, amount] = cols.map(i => record[i] ?? '');
    const fail = (reason: string) => { throw new Error(`第 ${index + 2} 行：${reason}`); };
    if (record.length !== header.length || cols.some(i => !record[i])) fail('请填全模板中的七列');
    // 台账登记的方案不配置奖励项，奖励项名称按清单填写
    if (rewards.length && !rewards.includes(rewardName)) fail('奖励项须与本方案一致');
    if (![measure, amount].every(v => /^\d{1,10}(\.\d{1,2})?$/.test(v))) fail('业绩和金额须为非负数，最多两位小数');
    const identity = JSON.stringify([name, org]);
    if (people.has(agentCode) && people.get(agentCode) !== identity) fail('同一工号的姓名或机构不一致');
    people.set(agentCode, identity);
    const key = JSON.stringify([agentCode, rewardName]), item = JSON.stringify([agentCode, rewardName, policyNo]);
    if (seen.has(item)) fail('同一人员和奖励项内保单号重复');
    seen.add(item);
    let row = rows.get(key);
    if (!row) {
      row = { id: key, agentCode, name, org, team: '', rewardName, measure: 0, measureUnit: '元', tier: '清单核定', amount: 0, adjust: 0, policies: [] };
      rows.set(key, row);
    }
    row.policies!.push({ policyNo, measure: Number(measure), amount: Number(amount) });
    row.measure = sumMoney([row.measure, Number(measure)]);
    row.amount = sumMoney([row.amount, Number(amount)]);
  });
  return [...rows.values()];
}

/**
 * 逐人明细与机构汇总对齐：系统只逐人保存金额靠前的一部分人员，其余人员由机构汇总数推算。
 * 处理后每个机构“已列人员金额合计 ≤ 机构金额、已列人数 ≤ 机构人数”，全部列出的机构两者相等。
 */
export function fitSample(rows: SettleRow[], orgRows: { org: string; people: number; amount: number }[]) {
  const listed = (org: string) => rows.filter(r => r.org === org);
  for (const o of orgRows) {
    let lack = listed(o.org).length - o.people;
    while (lack > 0) {
      const donor = orgRows.filter(x => x !== o).map(x => ({ x, slack: x.people - listed(x.org).length })).sort((a, b) => b.slack - a.slack)[0];
      const take = donor && donor.slack > 0 ? Math.min(lack, donor.slack) : 0;
      if (take) donor.x.people -= take;
      o.people += take || lack;
      lack -= take || lack;
    }
  }
  // 人数调整后已无人员的机构，其金额并入已列人员最多的机构
  const main = orgRows.slice().sort((x, y) => listed(y.org).length - listed(x.org).length)[0];
  for (const o of orgRows) if (o !== main && o.people <= 0 && o.amount) { main.amount += o.amount; o.amount = 0; }
  for (const o of orgRows) {
    const list = listed(o.org);
    if (!list.length) continue;
    const share = list.length >= o.people ? 1 : Math.min(0.92, Math.pow(list.length / o.people, 0.6));
    const target = share === 1 ? o.amount : Math.floor((o.amount * share) / 100) * 100;
    const parts = distribute(Math.floor(target / 100) / 100, list.map(r => Math.max(1, r.amount))).map(v => Math.round(v * 100) * 100);
    const gap = target - parts.reduce((a, b) => a + b, 0);
    parts[parts.indexOf(Math.max(...parts))] += gap;
    list.forEach((r, i) => {
      const ratio = r.amount > 0 ? r.measure / r.amount : 0;
      if (r.measureUnit === '元') { if (parts[i] > 0 && ratio > 0) r.measure = Math.max(100, Math.round((parts[i] * ratio) / 100) * 100); }
      else r.measure = Math.max(1, Math.round(parts[i] / 1400));
      r.amount = parts[i];
    });
  }
  const rank = rows.map((r, i) => ({ i, v: r.amount })).sort((a, b) => b.v - a.v || a.i - b.i);
  rank.forEach(({ i }, k) => { rows[i].tier = `第 ${Math.max(1, 5 - Math.floor((k * 5) / rows.length))} 档`; });
}

export interface PaymentIssue { line: number; level: 'error' | 'warn'; kind: string; text: string }
export interface PaymentLine { line: number; agentCode: string; name: string; org: string; rewardName: string; policyNo: string; measure: number; amount: number }
/** 逐行检查导入清单，列出全部问题；没有错误时返回可导入的汇总明细。 */
export function inspectPaymentFile(text: string, rewards: string[]): { lines: PaymentLine[]; issues: PaymentIssue[]; rows?: SettleRow[] } {
  const issues: PaymentIssue[] = [], lines: PaymentLine[] = [];
  const fatal = (reason: string) => ({ lines, issues: [{ line: 1, level: 'error' as const, kind: '文件格式', text: reason }] });
  let records: string[][];
  try { records = csvRecords(text); } catch (e) { return fatal(e instanceof Error ? e.message : '文件无法读取'); }
  const [header, ...body] = records;
  const cols = paymentHeaders.map(h => header?.indexOf(h) ?? -1);
  if (!header || cols.includes(-1) || new Set(header).size !== header.length) return fatal('表头与模板不一致，应为：' + paymentHeaders.join('、'));
  if (!body.length) return fatal('清单没有明细行');
  if (body.length > 5000) return fatal('每次最多导入 5,000 条明细');
  const seen = new Map<string, number>(), people = new Map<string, string>();
  body.forEach((record, index) => {
    const line = index + 2;
    const [agentCode, name, org, rewardName, policyNo, measure, amount] = cols.map(i => record[i] ?? '');
    const add = (kind: string, reason: string, level: PaymentIssue['level'] = 'error') => issues.push({ line, level, kind, text: reason });
    if (record.length !== header.length || cols.some(i => !record[i])) add('必填项', '模板中的七列须全部填写');
    if (rewardName && rewards.length && !rewards.includes(rewardName)) add('奖励项', `“${rewardName}”不是本方案的奖励项`);
    const numeric = [measure, amount].every(v => /^\d{1,10}(\.\d{1,2})?$/.test(v));
    if ((measure || amount) && !numeric) add('金额格式', '计入业绩和奖励金额须为非负数，最多两位小数');
    if (agentCode) {
      const identity = JSON.stringify([name, org]);
      if (people.has(agentCode) && people.get(agentCode) !== identity) add('人员信息', `工号 ${agentCode} 的姓名或机构与前面的行不一致`);
      else people.set(agentCode, identity);
    }
    if (agentCode && policyNo) {
      const item = JSON.stringify([agentCode, rewardName, policyNo]);
      if (seen.has(item)) add('保单重复', `保单 ${policyNo} 与第 ${seen.get(item)} 行重复`);
      else seen.set(item, line);
    }
    if (numeric && Number(amount) === 0) add('金额为零', '奖励金额为 0，请确认是否需要列入清单', 'warn');
    lines.push({ line, agentCode, name, org, rewardName, policyNo, measure: numeric ? Number(measure) : 0, amount: numeric ? Number(amount) : 0 });
  });
  if (issues.some(i => i.level === 'error')) return { lines, issues };
  try { return { lines, issues, rows: parsePaymentFile(text, rewards) }; }
  catch (e) { return { lines, issues: [...issues, { line: 1, level: 'error', kind: '文件格式', text: e instanceof Error ? e.message : '文件无法读取' }] }; }
}
