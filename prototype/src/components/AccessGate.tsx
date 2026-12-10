/** 访问保护：未登录时只显示登录首页，登录后才加载系统内容 */
import { useEffect, useState, type ReactNode } from 'react';
import { isSignedIn, onAccessChange } from '@/auth';
import Login from '@/pages/Login';

export default function AccessGate({ children }: { children: ReactNode }) {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  useEffect(() => onAccessChange(() => setSignedIn(isSignedIn())), []);
  return signedIn ? <>{children}</> : <Login />;
}
