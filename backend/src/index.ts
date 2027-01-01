import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { admin } from './admin';
import { identify } from './auth';
import { type AppEnv, fail } from './http';
import { participant } from './participant';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});
app.use('/api/*', cors({
  origin: (origin, c) => (c.env.ALLOWED_ORIGINS as string).split(',').includes(origin) ? origin : null,
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowHeaders: ['Authorization', 'Content-Type'],
  maxAge: 86400,
}));
app.use('/api/*', bodyLimit({
  maxSize: 256 * 1024,
  onError: () => { throw fail(413, '送信内容が大きすぎます。'); },
}));
app.use('/api/*', identify);

app.route('/api/admin', admin);
app.route('/api', participant);

app.notFound((c) => c.json({ error: 'ページが見つかりません。' }, 404));
app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(JSON.stringify({ message: 'request failed', path: c.req.path, error: e.message, stack: e.stack }));
  return c.json({ error: 'サーバーでエラーが発生しました。しばらくしてからお試しください。' }, 500);
});

export default app;
