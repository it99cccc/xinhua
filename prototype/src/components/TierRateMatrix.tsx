import { useState } from 'react';
import { Alert, Button, Input, Modal, Space, Table, Typography } from 'antd';
import type { Scheme, TierRow } from '@/types/scheme';
import { orgName } from '@/mock/library';
import { refreshSavedWorld } from '@/store/boot';
import { parameterOrgIds } from '@/utils/orgParameter';
import { DEFAULT_RATE_ROW, applyRateGrid, matrixOrgIds, pasteRateGrid, rateColumns, rateGrid } from '@/utils/tierRates';

type Props = { rows: TierRow[]; ranges: Record<string, string>; scheme?: Scheme; onSave: (rows: TierRow[]) => void; onClose: () => void; readonly: boolean };

/** Retain the user's draft while changes made in another window are being reviewed. */
export default function TierRateMatrix({ rows, ranges, scheme, onSave, onClose, readonly }: Props) {
  const cols = rateColumns(rows);
  const orgIds = matrixOrgIds(parameterOrgIds(scheme), cols);
  const signature = JSON.stringify([scheme?.id, rows, orgIds]);
  const [baseline] = useState(signature);
  const [initialScheme] = useState(() => JSON.stringify(scheme));
  const [initialCols] = useState(cols);
  const [initialRanges] = useState(ranges);
  const [initialOrgs] = useState(orgIds);
  const [original] = useState(() => rateGrid(cols, orgIds));
  const [grid, setGrid] = useState(original);
  const [pasteText, setPasteText] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const stale = conflict || baseline !== signature;
  const orgs = initialOrgs.map(id => ({ id, name: orgName(id) }));
  const dirty = JSON.stringify(grid) !== JSON.stringify(original);
  const rowName = (id: string) => id === DEFAULT_RATE_ROW ? '默认比例' : orgName(id);

  const save = () => {
    if (!dirty || stale || readonly || pasteText.trim()) return;
    if (scheme && JSON.stringify(refreshSavedWorld().schemes.find(s => s.id === scheme.id)) !== initialScheme) {
      setConflict(true);
      return;
    }
    try {
      onSave(applyRateGrid(rows, initialOrgs, grid));
      onClose();
    } catch (e) { setError((e as Error).message); }
  };
  const preview = () => {
    try {
      setGrid(pasteRateGrid(pasteText, grid, initialCols, orgs));
      setPasteText('');
      setShowPaste(false);
      setError('');
    } catch (e) { setError((e as Error).message); }
  };
  return <Modal title="按机构设置各档比例" open width={Math.min(1040, 330 + initialCols.length * 175)} onCancel={onClose}
    okText="保存比例" cancelText="取消" onOk={save} okButtonProps={{ disabled: !dirty || stale || readonly || !!pasteText.trim() }}>
    {stale && <Alert type="warning" showIcon title="方案或档位已更新，请关闭后重新核对比例。" />}
    {error && <Alert type="error" showIcon title={error} />}
    <Space wrap style={{ marginBlock: 10 }}>
      <Button onClick={() => setShowPaste(!showPaste)}>{showPaste ? '收起粘贴区' : '从 Excel 粘贴'}</Button>
      <Typography.Text type="secondary">各档按百分数录入，可填 0%、沿用或待补。</Typography.Text>
    </Space>
    {showPaste && <div style={{ marginBottom: 12 }}>
      <Typography.Paragraph>从 Excel 复制“机构、{initialCols.map(c => c.title).join('、')}”各列。空白格保留当前值。</Typography.Paragraph>
      <Input.TextArea aria-label="粘贴机构和各档比例" value={pasteText} rows={4}
        placeholder={['机构', ...initialCols.map(c => c.title)].join('\t')}
        onChange={e => { setPasteText(e.target.value); setError(''); }} />
      <Space style={{ marginTop: 6 }}>
        <Button onClick={preview} disabled={!pasteText.trim() || stale}>预览粘贴结果</Button>
        <Button type="link" onClick={() => { setPasteText(''); setShowPaste(false); setError(''); }}>放弃粘贴</Button>
      </Space>
    </div>}
    <Table size="small" pagination={false} rowKey="id" scroll={{ x: 'max-content', y: 420 }}
      dataSource={[DEFAULT_RATE_ROW, ...initialOrgs].map(id => ({id}))}
      columns={[
        { title:'机构', width:145, fixed:'left' as const, render:(_,row) => rowName(row.id) },
        ...initialCols.map(col => ({
          title:<div>{col.title}<div style={{ fontSize: 12, color: '#626c78', whiteSpace: 'normal' }}>{initialRanges[col.id]}</div></div>,
          width:145,
          render:(_:unknown,row:{id:string}) => {
            const text = grid[row.id][col.id];
            const inherited = text === '沿用' && row.id !== DEFAULT_RATE_ROW;
            return <div>
              <Input size="small" aria-label={rowName(row.id) + col.title + '比例'} value={text}
                disabled={stale || readonly} style={text !== original[row.id][col.id] ? { background:'#eef5ff' } : undefined}
                onFocus={e => e.target.select()} onChange={e => {
                  setGrid({ ...grid, [row.id]:{ ...grid[row.id], [col.id]:e.target.value } });
                  setError('');
                }} />
              {inherited && <Typography.Text type="secondary" style={{ fontSize:12 }}>
                {grid[DEFAULT_RATE_ROW][col.id] === '待补' ? '默认比例待补' : '按 ' + grid[DEFAULT_RATE_ROW][col.id]}
              </Typography.Text>}
            </div>;
          },
        })),
      ]} />
  </Modal>;
}
