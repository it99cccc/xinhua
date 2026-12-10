import React from 'react';
import ReactDOM from 'react-dom/client';
import { App as AntApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import { HashRouter } from 'react-router-dom';
import { StoreProvider } from './store';
import { LifecycleProvider } from './store/lifecycle';
import ErrorBoundary from './components/ErrorBoundary';
import App from './App';
import AccessGate from './components/AccessGate';
import './styles.css';

dayjs.locale('zh-cn');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#1d4ed8', borderRadius: 6, fontSize: 14 } }}>
      <AntApp>
        <ErrorBoundary>
          <AccessGate>
            <LifecycleProvider>
              <StoreProvider>
                <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                  <App />
                </HashRouter>
              </StoreProvider>
            </LifecycleProvider>
          </AccessGate>
        </ErrorBoundary>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
