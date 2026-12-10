export const PLAN_CHANNELS = ['个险', '收展', '银代', '团险', '财富'] as const;
export const channelDisplayName = (value: string) => value === '银代' ? '银保' : value;
