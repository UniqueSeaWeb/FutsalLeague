import { createMiddleware } from 'hono/factory';
import { type AppContext, type AppEnv, fail } from './http';

const SESSION_MS = 12 * 60 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

const encoder = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** 処理時間の差から推測されないよう、一度限りの鍵で HMAC 化してから比較する */
async function samePassword(input: string, expected: string): Promise<boolean> {
  const key = await hmacKey(crypto.randomUUID());
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(expected));
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(input));
}

/** パスワードを鍵にするので、パスワードを変更すると既存のログインはすべて無効になる */
async function sessionId(env: Env, token: string): Promise<string> {
  return hex(await crypto.subtle.sign('HMAC', await hmacKey(env.ADMIN_PASSWORD), encoder.encode(token)));
}

const bearer = (c: AppContext) => /^Bearer ([0-9a-f]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1];

export async function login(c: AppContext, password: string) {
  if (!c.env.ADMIN_PASSWORD) throw new Error('ADMIN_PASSWORD is not configured');
  const db = c.env.DB;
  const now = Date.now();
  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';

  // 照合より先に試行を記録し、並列に送られても上限を超えないようにする
  const [, , counted] = await db.batch<{ n: number }>([
    db.prepare('DELETE FROM login_attempts WHERE attempted_at < ?').bind(now - ATTEMPT_WINDOW_MS),
    db.prepare('INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)').bind(ip, now),
    db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ?').bind(ip),
  ]);
  if ((counted?.results[0]?.n ?? 0) > MAX_ATTEMPTS) {
    throw fail(429, 'ログインの失敗が続いたため、一時的に制限しています。15分ほど待ってからお試しください。');
  }
  if (!(await samePassword(password, c.env.ADMIN_PASSWORD))) throw fail(401, 'パスワードが違います。');

  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const expiresAt = now + SESSION_MS;
  await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('INSERT INTO sessions (id, expires_at) VALUES (?, ?)').bind(await sessionId(c.env, token), expiresAt),
  ]);
  return { token, expiresAt };
}

export async function logout(c: AppContext) {
  const token = bearer(c);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sessionId(c.env, token)).run();
}

/** トークンがあれば管理者かどうかを判定する。なければ参加者として扱う */
export const identify = createMiddleware<AppEnv>(async (c, next) => {
  const token = bearer(c);
  let isAdmin = false;
  if (token && c.env.ADMIN_PASSWORD) {
    const row = await c.env.DB.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?')
      .bind(await sessionId(c.env, token), Date.now())
      .first();
    isAdmin = row !== null;
  }
  // 期限切れに気づけるよう、無効なトークンでの更新は参加者扱いにせず拒否する
  if (c.req.header('Authorization') && !isAdmin && c.req.method !== 'GET' && !c.req.path.endsWith('/login')) {
    throw fail(401, 'ログインの有効期限が切れました。もう一度ログインしてください。');
  }
  c.set('isAdmin', isAdmin);
  await next();
});

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('isAdmin')) throw fail(401, '管理者としてログインしてください。');
  await next();
});
