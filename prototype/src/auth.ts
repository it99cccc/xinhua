/**
 * 访问登录：公网部署时的访问保护。
 * 静态托管下在浏览器内校验：只保存“加盐后的摘要”，不保存账号密码明文。
 * 更换账号密码：用 tools/生成登录口令.mjs 生成新的 SALT 与 DIGEST 后替换下面两行。
 */
const SALT = '898a4e9cb4753053';
const ACCOUNT = 'xinhua';
const DIGEST = 'ff91bcd6d0369def4358ff268bc4465a0dbcc1d8ac02923a22b5cc6e195372ca';

const AUTH_KEY = 'xinhua-plan-access';
const FAIL_KEY = 'xinhua-plan-access-fail';
const KEEP_DAYS = 7;
const MAX_FAILS = 5;
const LOCK_MS = 60_000;
const EVENT = 'xinhua-plan-access-change';

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256（同步实现；不依赖 crypto.subtle，非 HTTPS 地址下同样可用） */
export function sha256(text: string): string {
  const src = new TextEncoder().encode(text);
  const bits = src.length * 8;
  const total = (((src.length + 9 + 63) >> 6) << 6);
  const data = new Uint8Array(total);
  data.set(src);
  data[src.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, Math.floor(bits / 0x100000000));
  view.setUint32(total - 4, bits >>> 0);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
  }
  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

const stamp = (exp: number) => sha256(`${DIGEST}:${exp}`);

function read<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; }
}
function write(key: string, value: unknown | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* 本地存储不可用时仅本次有效 */ }
}

let memory = false;

export function isSignedIn(): boolean {
  if (memory) return true;
  const saved = read<{ exp: number; s: string }>(AUTH_KEY);
  return !!saved && typeof saved.exp === 'number' && saved.exp > Date.now() && saved.s === stamp(saved.exp);
}

/** 连续输错后的剩余等待秒数；0 为可以登录 */
export function lockedSeconds(): number {
  const fail = read<{ n: number; until?: number }>(FAIL_KEY);
  return fail?.until && fail.until > Date.now() ? Math.ceil((fail.until - Date.now()) / 1000) : 0;
}

export type SignInResult = { ok: true } | { ok: false; reason: 'wrong' | 'locked'; left?: number; seconds?: number };

export function signIn(account: string, password: string, keep: boolean): SignInResult {
  const wait = lockedSeconds();
  if (wait > 0) return { ok: false, reason: 'locked', seconds: wait };
  if (account.trim() === ACCOUNT && sha256(`${SALT}:${ACCOUNT}:${password}`) === DIGEST) {
    write(FAIL_KEY, null);
    memory = true;
    const exp = Date.now() + (keep ? KEEP_DAYS * 86_400_000 : 12 * 3_600_000);
    write(AUTH_KEY, { exp, s: stamp(exp) });
    window.dispatchEvent(new Event(EVENT));
    return { ok: true };
  }
  const n = (read<{ n: number }>(FAIL_KEY)?.n ?? 0) + 1;
  if (n >= MAX_FAILS) { write(FAIL_KEY, { n: 0, until: Date.now() + LOCK_MS }); return { ok: false, reason: 'locked', seconds: LOCK_MS / 1000 }; }
  write(FAIL_KEY, { n });
  return { ok: false, reason: 'wrong', left: MAX_FAILS - n };
}

export function signOut() {
  memory = false;
  write(AUTH_KEY, null);
  window.dispatchEvent(new Event(EVENT));
}

/** 登录状态变化（含其他页签退出） */
export function onAccessChange(listener: () => void): () => void {
  const storage = (event: StorageEvent) => { if (event.key === AUTH_KEY) { if (!event.newValue) memory = false; listener(); } };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(EVENT, listener); window.removeEventListener('storage', storage); };
}
