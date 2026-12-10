import { needScan, scanAlerts } from '@/utils/monitor';
/**
 * 全生命周期数据存取与办理入口。
 * 页面通过 run(fn) 调用联动引擎（utils/engine.ts）：引擎在最新数据的副本上办理，成功后与方案数据一并提交；
 * 管控不通过时由 useAct 统一提示。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { App } from 'antd';
import type { LCState, User } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { activeUser } from '@/utils/effectiveUsers';
import { USERS } from '@/mock/users';
import { TODAY } from '@/mock/lifecycle';
import { BizError, type Ctx } from '@/utils/engine';
import { hasPerm, seeScheme } from '@/utils/guard';
import { USER_KEY, boot, clock, commit, refreshSavedWorld, subscribe } from './boot';

interface LC {
  lc: LCState;
  user: User;
  setUser: (id: string) => void;
  today: string;
  /** 调用联动引擎；管控不通过时抛出 BizError */
  run: <T>(fn: (c: Ctx) => T) => T;
  can: (perm: string) => boolean;
  /** 当前用户数据范围内的方案（不含历史版本快照；上级机构不含下级尚未提交立项的草稿） */
  visible: Scheme[];
}
const Ctx_ = createContext<LC | null>(null);

const savedUser = () => {
  try {
    const tabUser = sessionStorage.getItem(USER_KEY);
    if (tabUser) return tabUser;
  } catch { /* 页签存储不可用时沿用浏览器的最近身份 */ }
  try { return localStorage.getItem(USER_KEY) ?? USERS[0].id; } catch { return USERS[0].id; }
};

export function LifecycleProvider({ children }: { children: ReactNode }) {
  const { lc, schemes } = useSyncExternalStore(subscribe, boot, boot);
  const [userId, setUserId] = useState<string>(savedUser);
  const user = useMemo(() => activeUser(lc, userId) ?? USERS.find(u => u.id === userId) ?? USERS[0], [lc.admin, userId]);
  const userRef = useRef(user); userRef.current = user;

  useEffect(() => {
    try { sessionStorage.setItem(USER_KEY, userId); } catch { /* 忽略 */ }
    try { localStorage.setItem(USER_KEY, userId); } catch { /* 忽略 */ }
  }, [userId]);
  // 恢复初始数据后登录身份一并复位
  useEffect(() => subscribe(() => { let id: string | null = null; try { id = localStorage.getItem(USER_KEY); } catch { /* 忽略 */ } if (id == null) setUserId(USERS[0].id); }), []);

  const run = useCallback(<T,>(fn: (c: Ctx) => T): T => {
    const cur = refreshSavedWorld();
    const actor = activeUser(cur.lc, userRef.current.id);
    if (!actor) throw new BizError('当前账号已停用，请切换到在岗账号。');
    if (actor.role !== userRef.current.role) throw new BizError('当前账号的岗位已变更，请按新岗位重新办理。');
    const w = { lc: structuredClone(cur.lc), schemes: structuredClone(cur.schemes) };
    const out = fn({ w, user: actor, now: clock() });
    commit(w);
    return out;
  }, []);

  // Scan at application scope after data commits, independent of the opened page.
  useEffect(() => {
    if (needScan(lc, schemes, TODAY)) run(c => scanAlerts(c));
  }, [lc, schemes, run]);

  const value = useMemo<LC>(() => ({
    lc, user, setUser: setUserId, today: TODAY, run,
    can: (perm) => hasPerm(lc, user, perm),
    visible: schemes.filter((s) => s.status !== 'archived' && lc.runtimes.some((r) => r.schemeId === s.id) && seeScheme(user, s)),
  }), [lc, user, run, schemes]);
  return <Ctx_.Provider value={value}>{children}</Ctx_.Provider>;
}

export const useLC = () => {
  const v = useContext(Ctx_);
  if (!v) throw new Error('useLC must be used inside LifecycleProvider');
  return v;
};

/** 办理动作：成功返回结果并提示；管控不通过时弹出原因，返回 undefined */
export function useAct() {
  const { run } = useLC();
  const { message, modal } = App.useApp();
  return useCallback(<T,>(fn: (c: Ctx) => T, ok?: string): T | undefined => {
    try {
      const out = run(fn);
      if (ok) message.success(ok);
      return out;
    } catch (e) {
      if (e instanceof BizError) { modal.warning({ title: '无法办理', content: e.message, okText: '确定' }); return undefined; }
      throw e;
    }
  }, [run, message, modal]);
}
