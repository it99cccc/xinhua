/**
 * 方案数据存取。数据由 store/boot.ts 统一装载与写入（方案与全生命周期数据为同一份数据）；
 * 修改方案与联动引擎办理共用存储，写入前读取其他页签已保存的修改。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { App } from 'antd';
import type { Scheme } from '@/types/scheme';
import { DATA_KEY, boot, clock, commit, persistFailed, refreshSavedWorld, resetAll, subscribe } from './boot';
import { userLabel } from '@/mock/users';
import { hasPerm } from '@/utils/guard';
import { canOperate } from '@/utils/lc';
import { useLC } from './lifecycle';

/** 恢复初始数据：清除本机保存的数据并重新载入 */
export function resetDemo() {
  resetAll();
}

interface Store {
  schemes: Scheme[];
  getScheme: (id?: string) => Scheme | undefined;
  /** 修改方案：传入一个“就地修改”的函数，store 负责复制并保存 */
  updateScheme: (id: string, mutate: (draft: Scheme) => void) => void;
  addScheme: (s: Scheme) => void;
  /** 整体回写方案数据 */
  setAllSchemes: (list: Scheme[]) => void;
  persistenceError: boolean;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const { message } = App.useApp();
  const { user } = useLC();
  const world = useSyncExternalStore(subscribe, boot, boot);
  const schemes = world.schemes;
  const persistenceError = useSyncExternalStore(subscribe, persistFailed, persistFailed);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DATA_KEY && event.storageArea === localStorage) refreshSavedWorld();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const updateScheme = useCallback((id: string, mutate: (d: Scheme) => void) => {
    const before = boot();
    const current = refreshSavedWorld();
    const scheme = current.schemes.find((item) => item.id === id);
    if (scheme?.status !== 'draft') { message.warning('该方案已无法编辑，请查看当前状态。'); return; }
    if (!hasPerm(current.lc, user, 'plan.edit') || !canOperate(user, scheme.basic.orgId, scheme.basic.channel)) {
      message.warning('当前账号没有编辑该方案的权限。');
      return;
    }
    if (current !== before && JSON.stringify(scheme) !== JSON.stringify(before.schemes.find((item) => item.id === id))) {
      message.warning('已载入其他页签保存的配置，请在当前内容上重新修改。');
      return;
    }
    const draft = structuredClone(scheme);
    mutate(draft);
    draft.updatedBy = userLabel(user.id);
    draft.updatedAt = clock();
    commit({ ...current, schemes: current.schemes.map((item) => item.id === id ? draft : item) });
  }, [message, user]);
  const addScheme = useCallback((s: Scheme) => { const cur = refreshSavedWorld(); commit({ ...cur, schemes: [s, ...cur.schemes] }); }, []);
  const setAllSchemes = useCallback((list: Scheme[]) => { commit({ ...refreshSavedWorld(), schemes: list }); }, []);

  const value = useMemo<Store>(() => ({
    schemes,
    getScheme: (id) => schemes.find((s) => s.id === id),
    updateScheme, addScheme, setAllSchemes,
    persistenceError,
  }), [schemes, updateScheme, addScheme, setAllSchemes, persistenceError]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
};
