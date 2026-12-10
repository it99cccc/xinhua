import type { LCState, User } from '@/types/lifecycle';
import { USERS, userOf } from '@/mock/users';

type Directory = Pick<LCState, 'admin'>;

/** 授权只改变岗位，机构及渠道沿用原账号的授权范围。 */
export function activeUser(lc: Directory, id?: string): User | undefined {
  const user = userOf(id);
  if (!user) return undefined;
  const state = lc.admin?.users?.[user.id];
  if (state?.off) return undefined;
  return state?.role && state.role !== user.role ? { ...user, role: state.role } : user;
}

export function activeUsers(lc: Directory): User[] {
  return USERS.flatMap(user => activeUser(lc, user.id) ?? []);
}
