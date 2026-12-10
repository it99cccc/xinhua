import { Alert, App, Button } from 'antd';
import { orgName } from '@/mock/library';
import { confirmCopyScope, copyScopeReview, type CopyScopePart } from '@/utils/copyScope';
import { channelDisplayName } from '@/utils/labels';
import { useScheme } from './SchemeShell';

export default function CopyScopeNotice({ part }: { part: CopyScopePart }) {
  const { scheme, update, readonly } = useScheme();
  const { message } = App.useApp();
  const review = copyScopeReview(scheme);
  if (!review?.[part]) return null;
  const budget = part === 'budget';
  const label = budget ? '预算归属和科目' : '奖励对象和统计范围';
  return <div id={`copy-scope-${part}`} tabIndex={-1} style={{ marginBottom: 12 }}>
    <Alert type="warning" showIcon title={`请${review.recheck[part] ? '重新' : ''}核对${label}`}
      description={<>
        <div>来源为{orgName(review.source.orgId)} · {channelDisplayName(review.source.channel)}，当前为{orgName(scheme.basic.orgId)} · {channelDisplayName(scheme.basic.channel)}。</div>
        {!budget && <div>请核对适用机构、参与名单和业务渠道等筛选条件。</div>}
        {!readonly && <Button type="link" size="small" style={{ paddingInline: 0, marginTop: 4 }}
          onClick={() => update((draft) => {
            if (!confirmCopyScope(draft, part, review.signatures[part])) message.info('配置已更新，请按当前内容核对。');
          })}>确认{label}</Button>}
      </>} />
  </div>;
}
