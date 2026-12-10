/** 顶层异常处理：页面加载出现异常时给出恢复途径，避免整页空白 */
import { Component, type ReactNode } from 'react';
import { Button, Modal, Result, Space } from 'antd';
import { restore } from '@/store/boot';

interface State { error: Error | null }

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  private home = () => {
    try { window.location.hash = '#/workbench'; } catch { /* 忽略 */ }
    this.setState({ error: null });
  };

  private reset = () => {
    Modal.confirm({
      title: '恢复初始数据',
      content: '将清除本机保存的全部方案、单据与预算数据，并恢复为初始数据。',
      okText: '恢复', cancelText: '取消',
      onOk: () => {
        restore();
        try { window.location.hash = '#/workbench'; } catch { /* 忽略 */ }
        this.setState({ error: null });
        try { window.location.reload(); } catch { /* 忽略 */ }
      },
    });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f6f8' }}>
        <Result status="warning" title="页面加载出现异常" subTitle="可返回工作台重新进入；如仍无法正常使用，请恢复初始数据。"
          extra={<Space><Button type="primary" onClick={this.home}>返回工作台</Button><Button onClick={this.reset}>恢复初始数据</Button></Space>} />
      </div>
    );
  }
}
