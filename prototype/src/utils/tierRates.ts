import type { FieldRef, Measure, OrgNode, Output, ParamValue, TierRow } from '@/types/scheme';
import { resolveOrgParameter } from './orgParameter';

export const DEFAULT_RATE_ROW = '@default';
export type RateColumn = { id: string; title: string; value: ParamValue };
export type RateGrid = Record<string, Record<string, string>>;

export function amountBasis(key: FieldRef | undefined, measures: Measure[]): FieldRef | undefined {
  if (key?.kind === 'measure' && measures.some(m => m.id === key.measureId && m.unitLabel === '元')) return { ...key };
}

/** Empty rate bases follow the first monetary tier key. Explicit user overrides stay with their own measure. */
export function editTierOutput(row: TierRow, output: Output, basis?: FieldRef): TierRow {
  if (output.type !== 'rate') return { ...row, output, followRateBasis: undefined };
  if (row.output.type !== 'rate' && basis)
    return { ...row, output: { ...output, base: basis }, followRateBasis: true };
  const baseChanged = row.output.type === 'rate' && JSON.stringify(row.output.base) !== JSON.stringify(output.base);
  return { ...row, output, followRateBasis: baseChanged ? !!basis && JSON.stringify(output.base) === JSON.stringify(basis) : row.followRateBasis };
}

export function updateTierBasis(row: TierRow, basis?: FieldRef): TierRow {
  if (row.output.type !== 'rate') return row;
  const empty = row.output.base.kind === 'measure' && !row.output.base.measureId;
  if (!row.followRateBasis && !empty) return row;
  return { ...row, output: { ...row.output, base: basis ?? { kind: 'measure', measureId: '' } }, followRateBasis: !!basis };
}

export const rateColumns = (rows: TierRow[]): RateColumn[] => rows.flatMap((row, index) =>
  row.output.type === 'rate' ? [{ id: row.id, title: '第' + (index + 1) + '档', value: row.output.value }] : []);

export function matrixOrgIds(scope: string[], cols: RateColumn[]) {
  return [...new Set([...scope, ...cols.flatMap(c => c.value.kind === 'byOrg' ? c.value.rows.map(r => r.orgId) : [])])];
}

const displayRate = (v?: number | null) => v == null ? '待补' : Number((v * 100).toFixed(10)) + '%';

export function rateGrid(cols: RateColumn[], ids: string[]): RateGrid {
  return Object.fromEntries([DEFAULT_RATE_ROW, ...ids].map(id => [id, Object.fromEntries(cols.map(c => {
    const p = c.value;
    if (id === DEFAULT_RATE_ROW) return [c.id, displayRate(p.kind === 'byOrg' ? p.defaultValue : p.value)];
    if (p.kind === 'single') return [c.id, '沿用'];
    const resolved = resolveOrgParameter(p, id);
    return [c.id, resolved.inherited ? '沿用' : displayRate(resolved.value)];
  }))]));
}

function parseRate(raw: string, isDefault: boolean): string {
  const cell = raw.trim().replace(/％$/, '%');
  if (['默认', '继承', '沿用', '沿用默认值'].includes(cell)) {
    if (isDefault) throw new Error('默认比例不能引用自身');
    return '沿用';
  }
  if (cell === '待补' || !cell) return '待补';
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(cell)) throw new Error('请填写非负百分数、沿用或待补');
  const num = Number(cell.replace('%', ''));
  if (!Number.isFinite(num)) throw new Error('比例超出数值范围');
  return num + '%';
}
function storedRate(cell: string) {
  if (cell === '待补') return null;
  // Move the percentage decimal point before conversion so 0.7% is stored exactly like 0.007.
  const [digits, exponent = '0'] = cell.replace('%', '').split('e');
  return Number(digits + 'e' + (Number(exponent) - 2));
}

/** Parse the complete paste before changing the grid. Empty spreadsheet cells keep the current value. */
export function pasteRateGrid(text: string, grid: RateGrid, cols: RateColumn[], orgs: Pick<OrgNode, 'id'|'name'>[]): RateGrid {
  const rows = text.replace(/\r\n?/g, '\n').split('\n').filter(line => line.trim());
  if (!rows.length) throw new Error('请先粘贴机构和档位比例');
  const next = structuredClone(grid);
  const seen = new Set<string>();
  const titles = cols.map(c => c.title);
  let count = 0;
  rows.forEach((line, index) => {
    const [label, ...cells] = line.split('\t').map(c => c.trim());
    if (index === 0 && ['机构','机构名称','机构编码'].includes(label)) {
      if (cells.length !== cols.length || cells.some((x,i)=>x !== titles[i])) throw new Error('表头须按当前档位顺序填写：' + titles.join('、'));
      return;
    }
    if (cells.length !== cols.length) throw new Error('第' + (index + 1) + '行须有机构和' + cols.length + '列比例');
    const hits = orgs.filter(o => o.id === label || o.name === label || o.name.replace(/中支$/, '') === label);
    const id = ['默认', '默认比例','其他机构默认值'].includes(label) ? DEFAULT_RATE_ROW : hits.length === 1 ? hits[0].id : undefined;
    if (!id || !grid[id]) throw new Error('无法唯一识别本方案机构「' + label + '」，请核对名称或编码');
    if (seen.has(id)) throw new Error('重复的机构行：' + label);
    seen.add(id);
    cells.forEach((cell,i) => {
      if (!cell) return;
      try { next[id][cols[i].id] = parseRate(cell, id === DEFAULT_RATE_ROW); count++; }
      catch (e) { throw new Error(label + ' · ' + titles[i] + '：' + (e as Error).message); }
    });
  });
  if (!count) throw new Error('没有可导入的比例单元格');
  return next;
}

/** Only modified cells are applied. Old values, out-of-scope rows and unrelated outputs are preserved. */
export function applyRateGrid(rows: TierRow[], ids: string[], grid: RateGrid): TierRow[] {
  const origin = rateGrid(rateColumns(rows), ids);
  return rows.map((row,index) => {
    if (row.output.type !== 'rate') return row;
    const p = row.output.value;
    const normalized = (id: string) => {
      try { return parseRate(grid[id][row.id], id === DEFAULT_RATE_ROW); }
      catch (e) { throw new Error((id === DEFAULT_RATE_ROW ? '默认比例' : id) + ' · 第' + (index+1) + '档：' + (e as Error).message); }
    };
    const defaultCell = normalized(DEFAULT_RATE_ROW);
    const changes = ids.map(id => ({id, cell:normalized(id)})).filter(({id,cell})=>cell !== origin[id][row.id]);
    if (!changes.length && defaultCell === origin[DEFAULT_RATE_ROW][row.id]) return row;
    const defaultValue = defaultCell === origin[DEFAULT_RATE_ROW][row.id]
      ? p.kind === 'single' ? p.value : p.defaultValue : storedRate(defaultCell);
    if (!changes.length && p.kind === 'single') return { ...row, output:{ ...row.output, value:{kind:'single',value:defaultValue ?? null} } };
    const byOrg = p.kind === 'byOrg' ? [...p.rows] : [];
    for (const {id,cell} of changes) {
      const next = cell === '沿用' ? {orgId:id,mode:'default' as const,value:null} : {orgId:id,value:storedRate(cell)};
      const position = byOrg.findIndex(r => r.orgId === id);
      if (position === -1) byOrg.push(next); else byOrg[position] = next;
    }
    return { ...row, output:{ ...row.output, value:{kind:'byOrg',defaultValue,rows:byOrg} } };
  });
}
