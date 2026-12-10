/**
 * 登录首页：打开系统地址先到这里，登录后进入工作台。
 * 左侧说明系统做什么（方案从制定到评价的一条线），右侧登录。
 */
import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Form, Input } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { lockedSeconds, signIn } from '@/auth';

const STAGES: [string, string][] = [
  ['方案制定', '对象、范围、奖励项与兑现规则结构化配置，口径引用指标中心'],
  ['立项审批', '检查、试算与数据准备情况随方案一并提交，逐级审批留痕'],
  ['预算管控', '预算池占用与释放，方案费用不超预算'],
  ['执行监控', '达成进度与费用预提按月跟踪'],
  ['兑现发放', '按规则计算到人，凭证与追回统一管理'],
  ['方案评价', '核对目标与实际成效，复盘可复用的奖励规则'],
];

export default function Login() {
  const [error, setError] = useState('');
  const [wait, setWait] = useState(lockedSeconds());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = window.setInterval(() => setWait(lockedSeconds()), 1000);
    return () => window.clearInterval(timer);
  }, [wait > 0]);

  const submit = ({ account, password, keep }: { account: string; password: string; keep?: boolean }) => {
    setBusy(true);
    const result = signIn(account ?? '', password ?? '', !!keep);
    setBusy(false);
    if (result.ok) return;
    if (result.reason === 'locked') { setError(''); setWait(result.seconds ?? lockedSeconds()); return; }
    setError(`账号或密码不正确，还可再试 ${result.left} 次`);
  };

  return (
    <div className="login-page">
      <section className="login-intro" aria-label="系统介绍">
        <div className="login-brand"><div className="app-logo">方</div><span>业务方案管理系统</span></div>
        <h1>业务方案管理<br />从方案制定到兑现与评价</h1>
        <p className="login-lead">从业务目标开始，逐步确定奖励对象、计奖规则和兑现安排。</p>
        <ol className="login-stages">
          {STAGES.map(([name, desc], index) => (
            <li key={name}><span className="no">{index + 1}</span><div><b>{name}</b><span>{desc}</span></div></li>
          ))}
        </ol>
      </section>
      <section className="login-side">
        <div className="login-card">
          <h2>登录</h2>
          <p className="login-sub">请使用分配的账号登录后使用</p>
          {wait > 0
            ? <Alert type="warning" showIcon style={{ marginBottom: 16 }} title={`连续输错次数过多，请 ${wait} 秒后再试`} />
            : error && <Alert type="error" showIcon style={{ marginBottom: 16 }} title={error} />}
          <Form layout="vertical" requiredMark={false} initialValues={{ keep: true }} onFinish={submit} onValuesChange={() => setError('')}>
            <Form.Item label="账号" name="account" rules={[{ required: true, message: '请输入账号' }]}>
              <Input size="large" prefix={<UserOutlined />} placeholder="请输入账号" autoComplete="username" autoFocus />
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password size="large" prefix={<LockOutlined />} placeholder="请输入密码" autoComplete="current-password" />
            </Form.Item>
            <Form.Item name="keep" valuePropName="checked" style={{ marginBottom: 16 }}>
              <Checkbox>7 天内保持登录</Checkbox>
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={busy} disabled={wait > 0}>登录</Button>
          </Form>
        </div>
        <p className="login-foot">仅限授权人员访问</p>
      </section>
    </div>
  );
}
