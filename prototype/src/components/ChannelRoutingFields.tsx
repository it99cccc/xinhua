import { AutoComplete, Form, Input } from 'antd';
import type { Channel } from '@/types/scheme';

/** 经办岗位和预算使用主渠道；业务条线名称可由机构登记。 */
export function ChannelRoutingFields({ channel, namePrefix = '' }: { channel?: Channel; namePrefix?: string }) {
  const form = Form.useFormInstance();
  const name = namePrefix + 'businessLine';
  const source = namePrefix + 'channelConfirmation';
  const line = Form.useWatch(name, form) as string | undefined;
  return <>
    <Form.Item name={name} label="业务条线（选填）">
      <AutoComplete allowClear placeholder={channel === '财富' ? '财富，可进一步细分' : '例如财富'} options={[{value:'财富'}]}
        onChange={() => form.setFieldValue(source, undefined)}><Input maxLength={40} /></AutoComplete>
    </Form.Item>
    {(channel === '财富' || line?.trim()) && <Form.Item name={source} label="归口说明（选填）">
      <Input maxLength={160} placeholder="机构已有的归口文件或说明" />
    </Form.Item>}
  </>;
}
