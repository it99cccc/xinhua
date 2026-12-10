/** Shared route contract; return destinations are restricted to known local views. */
export function safeExecutionReturn(value: string | null | undefined, fallback = '/monitor'): string {
  return value && /^\/(monitor|archive\/[^/?#]+|accrual)(\?[^#]*)?$/.test(value) && !/[\\\r\n]/.test(value) ? value : fallback;
}
export function executionHref(id: string, source: URLSearchParams = new URLSearchParams(), section = 'p', rec?: string): string {
  const p = new URLSearchParams({ tab: 'exec', section, from: 'monitor' });
  for (const k of ['org', 'channel', 'asOf', 'period', 'metric']) if (source.get(k)) p.set(k, source.get(k)!);
  const back = new URLSearchParams(source); back.delete('scheme'); back.delete('rec'); back.delete('preview'); back.set('focus', id);
  p.set('returnTo', `/monitor?${back}`);
  if (rec) p.set('rec', rec);
  return `/archive/${encodeURIComponent(id)}?${p}`;
}
export function patchParams(source: URLSearchParams, patch: Record<string, string | undefined>) {
  const p = new URLSearchParams(source);
  Object.entries(patch).forEach(([k, v]) => v == null || v === '' ? p.delete(k) : p.set(k, v));
  return p;
}
