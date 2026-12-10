/** 复制历史方案新建：从数据范围内的规则配置型子方案中选择来源，进入新建页完成名称、分类、期间与归属主方案 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Input, Modal, Table, Typography } from 'antd';
import { useLC } from '@/store/lifecycle';
import { SchemeStatusTag } from '@/components/common';
import { Money } from '@/components/lc';
import { isCopySource } from '@/utils/copyScope';
import { roiText } from '@/utils/lc';
import { orgName, subCategoryLabel } from '@/mock/library';

export function CopyHistory({ open, onClose, masterId }: { open: boolean; onClose: () => void; /** 指定后新方案默认归属该主方案 */ masterId?: string }) {
  const nav = useNavigate();
  const { lc, visible } = useLC();
  const [kw, setKw] = useState('');
  const kind = new Map(lc.runtimes.map((r) => [r.schemeId, r]));
  // 已执行过的方案排在前面，便于沿用经过检验的规则
  const rank = (st: string) => ['evaluated', 'settled', 'settling', 'running', 'approved', 'terminated', 'reviewing', 'draft'].indexOf(st);
  const rows = visible.filter((s) => isCopySource(s, kind.get(s.id)?.kind) && (!kw || [s.basic.name, s.code, orgName(s.basic.orgId), subCategoryLabel(s.basic.subCategory)].some((v) => v.includes(kw))))
    .sort((a, b) => rank(a.status) - rank(b.status) || (b.basic.periodStart ?? '').localeCompare(a.basic.periodStart ?? ''));
  const evalOf = (id: string) => lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === id && d.status === 'approved');
  const go = (id: string) => { onClose(); nav(`/schemes/new?copy=${id}${masterId ? `&master=${masterId}` : ''}`); };

  return (
    <Modal title="复制历史方案" open={open} width={920} footer={null} onCancel={onClose} destroyOnHidden>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} title="复制后生成新的子方案草稿：对象与范围、指标、奖励规则、兑现与控制一并带入；名称、分类、方案期间须重新填写，原方案中的日期按新期间预填并逐项核对；附件默认不带入，审批记录、预算占用与兑现结果不带入。" />
      <Input.Search allowClear placeholder="方案名称、编码、机构或分类" style={{ width: 300, marginBottom: 12 }} onSearch={setKw} onChange={(e) => !e.target.value && setKw('')} />
      <Table size="small" rowKey="id" dataSource={rows} pagination={{ pageSize: 7, hideOnSinglePage: true, size: 'small' }} locale={{ emptyText: '数据范围内没有可复制的方案' }}
        columns={[
          { title: '子方案', render: (_v, s) => <div><b>{s.basic.name}</b><div className="muted">{subCategoryLabel(s.basic.subCategory)}　{orgName(s.basic.orgId)}</div></div> },
          { title: '方案期间', width: 190, render: (_v, s) => `${s.basic.periodStart ?? '—'} 至 ${s.basic.periodEnd ?? '—'}` },
          { title: '状态', width: 84, render: (_v, s) => <SchemeStatusTag status={s.status} /> },
          { title: '已兑现（元）', width: 120, align: 'right', render: (_v, s) => <Money v={kind.get(s.id)?.settled || null} /> },
          { title: '评价', width: 150, render: (_v, s) => { const d = evalOf(s.id); const m = d?.payload.metrics; return d ? <span>{d.payload.rating ?? '—'}{m && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>　{roiText(m).label} {roiText(m).value}</Typography.Text>}</span> : <span className="muted">未评价</span>; } },
          { title: '操作', width: 90, render: (_v, s) => <a onClick={() => go(s.id)}>复制新建</a> },
        ]} />
    </Modal>
  );
}
