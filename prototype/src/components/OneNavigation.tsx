import { useContext, useMemo, type ReactNode } from 'react';
import { UNSAFE_NavigationContext as NavigationContext } from 'react-router-dom';
import { oneRewrite } from '@/utils/onePage';

/** 复用的分步版区块按分步版地址跳转，这里统一改写到一屏版 */
export function OneNavigation({ children }: { children: ReactNode }) {
  const parent = useContext(NavigationContext);
  const value = useMemo(() => ({
    ...parent,
    navigator: {
      createHref: (to: Parameters<typeof parent.navigator.createHref>[0]) => parent.navigator.createHref(oneRewrite(to)),
      encodeLocation: parent.navigator.encodeLocation,
      go: (delta: number) => parent.navigator.go(delta),
      push: (to: Parameters<typeof parent.navigator.push>[0], state?: unknown, opts?: Parameters<typeof parent.navigator.push>[2]) => parent.navigator.push(oneRewrite(to), state, opts),
      replace: (to: Parameters<typeof parent.navigator.replace>[0], state?: unknown, opts?: Parameters<typeof parent.navigator.replace>[2]) => parent.navigator.replace(oneRewrite(to), state, opts),
    },
  }), [parent]);
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}
