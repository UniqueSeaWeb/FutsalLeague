import { useSyncExternalStore } from 'react';

const BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:8787').replace(/\/$/, '');
const SESSION_KEY = 'futsal-league:admin';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

// ---- 管理者セッション ----

interface Session { token: string; expiresAt: number }
const listeners = new Set<() => void>();
let session = readSession();

function readSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s && s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export function setSession(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* 保存できない環境では、画面を閉じるまで有効 */ }
  listeners.forEach((l) => l());
}

window.addEventListener('storage', (e) => {
  if (e.key !== SESSION_KEY) return;
  session = readSession();
  listeners.forEach((l) => l());
});

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useIsAdmin = () => useSyncExternalStore(subscribe, () => session !== null);

// ---- 通信 ----

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** retry は、同じ内容を2回送っても結果が変わらない呼び出しにだけ指定する */
export async function api<T = unknown>(
  method: Method, path: string, body?: unknown, { retry = method === 'GET' } = {},
): Promise<T> {
  const sent = session;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/api${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(sent && { Authorization: `Bearer ${sent.token}` }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      if (retry && attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      throw new ApiError('通信できませんでした。電波の良い場所で、もう一度お試しください。', 0);
    }
    if (res.status === 204) return null as T;
    const data = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
    if (res.ok) return data as T;
    if (res.status === 401 && sent && session?.token === sent.token) setSession(null);
    throw new ApiError(data?.error ?? `エラーが発生しました（${res.status}）。`, res.status);
  }
}

export const errorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : '予期しないエラーが発生しました。画面を更新してください。';
