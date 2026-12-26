// REST client for the Awaaz API.
// The access token lives in memory; the refresh token in localStorage (rotated on every refresh,
// reuse is detected by the API). A 401 triggers one refresh and a retry.
// Empty = the same address as the page (online, behind one web server).
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export type Role = 'owner' | 'customer';
export interface Session { accessToken: string; refreshToken: string; role: Role }

const KEY = 'kiryana.session';
let session: Session | null = null;
const listeners = new Set<(s: Session | null) => void>();

export function loadSession(): Session | null {
  if (session || typeof window === 'undefined') return session;
  try { session = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { session = null; }
  return session;
}
export function setSession(s: Session | null) {
  session = s;
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
  listeners.forEach((l) => l(s));
}
export const onSession = (l: (s: Session | null) => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const s = loadSession();
  if (!s) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }),
      });
      if (!r.ok) { setSession(null); return false; }
      const b = await r.json();
      setSession({ accessToken: b.accessToken, refreshToken: b.refreshToken, role: b.role });
      return true;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}

type Init = RequestInit & { json?: unknown };
async function send(path: string, init: Init, retry = true): Promise<Response> {
  const s = loadSession();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (s) headers.Authorization = `Bearer ${s.accessToken}`;
  let body = init.body;
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json); }
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api/v1${path}`, { ...init, headers, body });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The server is not reachable');
  }
  if (r.status === 401 && retry && s && (await refresh())) return send(path, init, false);
  if (r.ok) return r;
  const data = await r.json().catch(() => ({}));
  throw new ApiError(r.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? r.statusText, data?.error?.details);
}
export const api = async <T = any>(path: string, init: Init = {}): Promise<T> => (await send(path, init)).json().catch(() => ({}));
/** A file from the API, such as a recording. */
export const apiBlob = async (path: string, init: Init = {}) => (await send(path, init)).blob();

export async function logout() {
  const s = loadSession();
  if (s) await api('/auth/logout', { method: 'POST', json: { refreshToken: s.refreshToken } }).catch(() => undefined);
  setSession(null);
}
