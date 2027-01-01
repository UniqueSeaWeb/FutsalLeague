import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';

export type AppEnv = { Bindings: Env; Variables: { isAdmin: boolean } };
export type AppContext = Context<AppEnv>;

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string) =>
  new HTTPException(status, { message });

export async function readBody(c: AppContext): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, '送信内容の形式が正しくありません。');
  return body as Record<string, unknown>;
}

/** 前後の空白を除き、連続する空白を1つにまとめた文字列 */
export function text(value: unknown, label: string, max: number): string {
  const s = typeof value === 'string' ? value.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
  if (!s) throw fail(400, `${label}を入力してください。`);
  if ([...s].length > max) throw fail(400, `${label}は${max}文字以内で入力してください。`);
  return s;
}

export function int(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw fail(400, `${label}は${min}〜${max}の整数で入力してください。`);
  }
  return value;
}

export function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw fail(400, 'IDの形式が正しくありません。');
  return value;
}

export function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw fail(400, `${label}の値が正しくありません。`);
  return value;
}

export function isUniqueError(e: unknown): boolean {
  return e instanceof Error && /UNIQUE constraint failed/.test(e.message);
}
