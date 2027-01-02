import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { createPlan } from '../../shared/schedule';
import type { TournamentDetail, TournamentSummary } from '../../shared/types';
import app from '../src/index';

const dir = new URL('../', import.meta.url);
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;
let token = '';
let ip = 0;

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, auth = '') {
  const res = await app.request(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': `10.0.0.${ip}`,
      ...(auth && { Authorization: `Bearer ${auth}` }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }, env);
  const raw = await res.text();
  return { status: res.status, body: (raw ? JSON.parse(raw) : null) as T };
}
const adm = <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => call<T>(method, path, body, token);
const detail = async (id: string) => (await call<TournamentDetail>('GET', `/tournaments/${id}`)).body;

async function setup(teams = ['営企', '情シス', 'ブラ戦', '地リレ']) {
  const created = await adm<{ id: string }>('POST', '/admin/tournaments', { name: '第1回', heldOn: '2026-06-01', teams });
  const id = created.body.id;
  await adm('PATCH', `/admin/tournaments/${id}`, { status: 'active' });
  return id;
}
async function makeSchedule(id: string) {
  const d = await detail(id);
  const r = createPlan({ entryIds: d.entries.map((e) => e.id), startMin: 540, endMin: 720, courts: 2, gamesPerTeam: 3 });
  if (!r.ok) throw new Error(r.reason);
  const { matchMinutes, intervalMinutes, matches } = r.plan;
  return { startMin: 540, endMin: 720, matchMinutes, intervalMinutes, matches, keptMatchIds: [] as string[], keepBefore: null as number | null };
}

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ configPath: new URL('wrangler.jsonc', dir).pathname, persist: false });
  env = { ...proxy.env, ADMIN_PASSWORD: 'test-password' };
  for (const file of readdirSync(new URL('migrations', dir).pathname).sort()) {
    const sql = readFileSync(new URL(`migrations/${file}`, dir).pathname, 'utf8').replace(/--.*$/gm, '');
    for (const s of sql.split(';').map((x) => x.trim()).filter(Boolean)) await env.DB.prepare(s).run();
  }
});
afterAll(() => proxy.dispose());
beforeEach(async () => {
  ip++;
  token = (await call<{ token: string }>('POST', '/admin/login', { password: 'test-password' })).body.token;
});

describe('大会の作成', () => {
  it('開催日は空でもよく、あとから設定・解除できる。時間とコートの初期値が入る', async () => {
    const { status, body } = await adm<{ id: string }>('POST', '/admin/tournaments', { name: '未定', heldOn: '', teams: [] });
    expect(status).toBe(201);
    expect((await detail(body.id)).tournament).toMatchObject({ heldOn: '', startMin: 1155, endMin: 1305, courtNames: ['コート1', 'コート2', 'コート3'] });
    await adm('PATCH', `/admin/tournaments/${body.id}`, { heldOn: '2026-07-31' });
    expect((await detail(body.id)).tournament.heldOn).toBe('2026-07-31');
    await adm('PATCH', `/admin/tournaments/${body.id}`, { status: 'active' });
    expect((await detail(body.id)).tournament.heldOn).toBe('2026-07-31');
    await adm('PATCH', `/admin/tournaments/${body.id}`, { heldOn: '' });
    expect((await detail(body.id)).tournament.heldOn).toBe('');
    expect((await adm('POST', '/admin/tournaments', { name: '不正', heldOn: '2026-02-30', teams: [] })).status).toBe(400);
  });
});

describe('コート', () => {
  const put = (id: string, courts: unknown) => adm('PUT', `/admin/tournaments/${id}/courts`, { courts });
  const same = (...names: string[]) => names.map((name) => ({ name, from: name }));

  it('大会の作成時に決められ、次に作る大会の初期値になる', async () => {
    const create = (courts?: unknown) => adm<{ id: string }>('POST', '/admin/tournaments', { name: 'コート', heldOn: '', teams: [], courts });
    const id = (await create([' 体育館 ', '中庭'])).body.id;
    expect((await detail(id)).tournament.courtNames).toEqual(['体育館', '中庭']);
    expect((await adm('GET', '/admin/default-courts')).body).toEqual(['体育館', '中庭']);
    expect((await detail((await create()).body.id)).tournament.courtNames).toEqual(['体育館', '中庭']);
    for (const courts of [[], [''], ['A', 'A'], ['あ'.repeat(13)], 'A', Array.from({ length: 11 }, (_, i) => `${i}`)]) {
      expect((await create(courts)).status).toBe(400);
    }
    await put(id, [...same('体育館', '中庭'), { name: '校庭', from: null }]);
    expect((await detail(id)).tournament.courtNames).toEqual(['体育館', '中庭', '校庭']);
  });

  it('名前の変更・追加・削除をしても、試合は同じコートのまま残る', async () => {
    const id = await setup();
    await put(id, [{ name: 'A', from: null }, { name: 'B', from: null }]);
    const [a, b] = ['A', 'B'];
    await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id));
    const courtsOf = async () => {
      const d = await detail(id);
      return d.matches.map((m) => `${m.id} ${d.tournament.courtNames[m.court - 1]}`).sort();
    };
    const before = await courtsOf();
    // 前に1面増やし、並びを入れ替える
    expect((await put(id, [{ name: '新', from: null }, ...same(b, a)])).status).toBe(200);
    expect((await detail(id)).tournament.courtNames).toEqual(['新', b, a]);
    expect(await courtsOf()).toEqual(before);
    // 使っていないコートは消せて、番号が詰まっても試合は動かない
    expect((await put(id, same(b, a))).status).toBe(200);
    expect(await courtsOf()).toEqual(before);
    expect((await put(id, [{ name: '改名', from: b }, ...same(a)])).status).toBe(200);
    expect(await courtsOf()).toEqual(before.map((v) => v.replace(` ${b}`, ' 改名')));
    // 試合があるコートは消せない
    expect((await put(id, same(a))).status).toBe(409);
    expect(await courtsOf()).toHaveLength(before.length);
  });

  it('古い内容、重複、ない大会、管理者以外の変更は受け付けない', async () => {
    const id = await setup();
    const [a] = (await detail(id)).tournament.courtNames as [string];
    expect((await put(id, [{ name: 'X', from: 'ないコート' }])).status).toBe(409);
    expect((await put(id, [{ name: 'X', from: a }, { name: 'Y', from: a }])).status).toBe(409);
    for (const courts of [[], same('A', 'A'), [null], 'A', undefined]) expect((await put(id, courts)).status).toBe(400);
    expect((await put(crypto.randomUUID(), [{ name: 'X', from: null }])).status).toBe(404);
    expect((await call('PUT', `/admin/tournaments/${id}/courts`, { courts: same(a) })).status).toBe(401);
  });

  it('ないコートには試合を入れられない', async () => {
    const id = await setup();
    const { entries, tournament } = await detail(id);
    const match = { startMin: 540, durationMin: 10, homeEntryId: entries[0]!.id, awayEntryId: entries[1]!.id };
    const count = tournament.courtNames.length;
    expect((await adm('POST', `/admin/tournaments/${id}/matches`, { ...match, court: count })).status).toBe(201);
    expect((await adm('POST', `/admin/tournaments/${id}/matches`, { ...match, court: count + 1 })).status).toBe(409);
  });
});

describe('過去のメンバー', () => {
  it('同じ名前のチームの過去のメンバーを返し、まとめて登録できる', async () => {
    const old = (await detail(await setup(['過去A', '過去B']))).entries;
    for (const [i, name] of ['一郎', '二郎'].entries()) await call('POST', `/entries/${old[0]!.id}/members`, { id: crypto.randomUUID(), name: `${name}${i}` });
    await call('POST', `/entries/${old[1]!.id}/members`, { id: crypto.randomUUID(), name: '別チーム' });
    const id = await setup(['過去A', '新規']);
    const [a, fresh] = (await detail(id)).entries;
    expect((await call<string[]>('GET', `/entries/${a!.id}/past-members`)).body).toEqual(['一郎0', '二郎1']);
    expect((await call<string[]>('GET', `/entries/${fresh!.id}/past-members`)).body).toEqual([]);

    await call('POST', `/entries/${a!.id}/members`, { id: crypto.randomUUID(), name: '一郎0' });
    const batch = (names: string[]) => call('POST', `/entries/${a!.id}/members/batch`, { names });
    expect((await batch(['一郎0', '二郎1', '二郎1'])).status).toBe(201);
    expect((await detail(id)).members.map((m) => m.name)).toEqual(['一郎0', '二郎1']);
    expect((await batch([])).status).toBe(400);
    expect((await batch(Array.from({ length: 49 }, (_, i) => `人${i}`))).status).toBe(409);
    await adm('PATCH', `/admin/tournaments/${id}`, { status: 'finished' });
    expect((await batch(['遅刻'])).status).toBe(403);
  });
});

describe('管理者ログイン', () => {
  it('パスワードが違えば拒否し、10回失敗すると制限する', async () => {
    for (let i = 0; i < 10; i++) expect((await call('POST', '/admin/login', { password: 'x' })).status).toBe(401);
    expect((await call('POST', '/admin/login', { password: 'test-password' })).status).toBe(429);
  });

  it('管理者APIはログインが必須', async () => {
    for (const [method, path] of [
      ['POST', '/admin/tournaments'], ['GET', '/admin/past-teams'], ['GET', '/admin/session'],
      ['PUT', '/admin/tournaments/x/schedule'], ['DELETE', '/admin/tournaments/x'],
    ] as const) {
      expect((await call(method, path, method === 'GET' ? undefined : {})).status).toBe(401);
      expect((await call(method, path, method === 'GET' ? undefined : {}, 'a'.repeat(64))).status).toBe(401);
    }
  });

  it('ログアウトやパスワード変更でセッションが無効になる', async () => {
    expect((await adm('GET', '/admin/session')).status).toBe(200);
    const original = env;
    env = { ...env, ADMIN_PASSWORD: 'changed' };
    expect((await adm('GET', '/admin/session')).status).toBe(401);
    env = original;
    await adm('POST', '/admin/logout');
    expect((await adm('GET', '/admin/session')).status).toBe(401);
  });
});

it('CORSは許可したサイトだけに応答する', async () => {
  const origin = (o: string) => app.request('/api/tournaments', { headers: { Origin: o } }, env);
  expect((await origin('https://uniqueseaweb.github.io')).headers.get('Access-Control-Allow-Origin'))
    .toBe('https://uniqueseaweb.github.io');
  expect((await origin('https://evil.example')).headers.get('Access-Control-Allow-Origin')).toBeNull();
});

describe('大会の進行', () => {
  it('メンバー登録→得点→確定→終了まで進み、終了後は参加者が変更できない', async () => {
    const id = await setup();
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id))).status).toBe(200);
    let d = await detail(id);
    expect(d.matches).toHaveLength(6);
    const match = d.matches[0]!;

    expect((await call('POST', `/entries/${match.homeEntryId}/members`, { id: `m-${id}`, name: ' 山田　太郎 ' })).status).toBe(201);
    expect((await call('POST', `/entries/${match.homeEntryId}/members`, { id: 'dup', name: '山田 太郎' })).status).toBe(409);

    const goal = { id: `g1-${id}`, entryId: match.homeEntryId, memberId: `m-${id}`, ownGoal: false };
    expect((await call('POST', `/matches/${match.id}/goals`, goal)).status).toBe(201);
    expect((await call('POST', `/matches/${match.id}/goals`, goal)).status).toBe(201); // 再送
    expect((await call('POST', `/matches/${match.id}/goals`, { id: `g2-${id}`, entryId: match.homeEntryId, memberId: null, ownGoal: true })).status).toBe(201);
    // 相手チームのメンバーは得点者にできない
    expect((await call('POST', `/matches/${match.id}/goals`, { ...goal, id: 'g3', entryId: match.awayEntryId })).status).toBe(409);
    expect((await call('DELETE', `/members/m-${id}`)).status).toBe(409);
    d = await detail(id);
    expect(d.goals).toHaveLength(2);

    // 得点者の変更。順番は変わらず、相手チームのメンバーにはできない
    const change = (goalId: string, body: object) => call('PUT', `/goals/${goalId}/scorer`, body);
    expect((await call('POST', `/entries/${match.awayEntryId}/members`, { id: `away-${id}`, name: '鈴木' })).status).toBe(201);
    expect((await change(goal.id, { memberId: `away-${id}`, ownGoal: false })).status).toBe(409);
    expect((await change(goal.id, { memberId: `m-${id}`, ownGoal: true })).status).toBe(400);
    expect((await change('none', { memberId: null, ownGoal: false })).status).toBe(404);
    expect((await change(goal.id, { memberId: null, ownGoal: true })).status).toBe(200);
    expect((await detail(id)).goals[0]).toMatchObject({ id: goal.id, memberId: null, ownGoal: true });
    expect((await change(goal.id, { memberId: `m-${id}`, ownGoal: false })).status).toBe(200);
    expect((await detail(id)).goals[0]).toMatchObject({ id: goal.id, memberId: `m-${id}`, ownGoal: false });

    expect((await call('PUT', `/matches/${match.id}/finished`, { finished: true })).status).toBe(200);
    expect((await call('POST', `/matches/${match.id}/goals`, { ...goal, id: 'g4' })).status).toBe(409);
    expect((await call('DELETE', `/goals/${goal.id}`)).status).toBe(409);
    expect((await change(goal.id, { memberId: null, ownGoal: false })).status).toBe(409);

    await adm('PATCH', `/admin/tournaments/${id}`, { status: 'finished' });
    const other = d.matches[1]!;
    expect((await call('POST', `/entries/${match.homeEntryId}/members`, { id: 'late', name: '遅刻' })).status).toBe(403);
    expect((await call('PATCH', `/members/m-${id}`, { name: '変更' })).status).toBe(403);
    expect((await call('DELETE', `/members/m-${id}`)).status).toBe(403);
    expect((await call('POST', `/matches/${other.id}/goals`, { id: 'g5', entryId: other.homeEntryId, memberId: null, ownGoal: false })).status).toBe(403);
    expect((await call('PUT', `/matches/${match.id}/finished`, { finished: false })).status).toBe(403);
    expect((await call('DELETE', `/goals/${goal.id}`)).status).toBe(403);
    expect((await change(goal.id, { memberId: null, ownGoal: false })).status).toBe(403);

    const home = d.entries.find((e) => e.id === match.homeEntryId)!.name;
    const list = (await call<TournamentSummary[]>('GET', '/tournaments')).body;
    expect(list.find((t) => t.id === id)).toMatchObject({ champion: home, entryCount: 4 });
    // 管理者は終了後も訂正できる
    expect((await adm('PUT', `/matches/${match.id}/finished`, { finished: false })).status).toBe(200);
    expect((await call<TournamentSummary[]>('GET', '/tournaments')).body.find((t) => t.id === id)?.champion).toBeNull();
  });

  it('準備中はメンバー登録だけできる', async () => {
    const id = await setup();
    await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id));
    await adm('PATCH', `/admin/tournaments/${id}`, { status: 'preparing' });
    const m = (await detail(id)).matches[0]!;
    expect((await call('POST', `/entries/${m.homeEntryId}/members`, { id: `p-${id}`, name: '佐藤' })).status).toBe(201);
    expect((await call('POST', `/matches/${m.id}/goals`, { id: 'p1', entryId: m.homeEntryId, memberId: null, ownGoal: false })).status).toBe(403);
  });

  it('変更がなければ 204 を返す', async () => {
    const id = await setup();
    const { revision } = (await detail(id)).tournament;
    expect((await call('GET', `/tournaments/${id}?since=${revision}`)).status).toBe(204);
    await adm('PATCH', `/admin/tournaments/${id}`, { name: '改名' });
    expect((await call('GET', `/tournaments/${id}?since=${revision}`)).status).toBe(200);
  });

  it('途中棄権と組み直しで、記録のある試合だけが残る', async () => {
    const id = await setup();
    await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id));
    const m = (await detail(id)).matches[0]!;
    await call('PUT', `/matches/${m.id}/finished`, { finished: true });
    expect((await adm('DELETE', `/admin/entries/${m.homeEntryId}`)).status).toBe(409);
    await adm('PATCH', `/admin/entries/${m.homeEntryId}`, { withdrawn: true });
    let d = await detail(id);
    expect(d.matches.filter((x) => [x.homeEntryId, x.awayEntryId].includes(m.homeEntryId)).map((x) => x.id)).toEqual([m.id]);

    const next = { ...(await makeSchedule(id)), matches: [] };
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, next)).status).toBe(409); // 確定した試合を把握していない
    // 終わった試合と重なる時間には組めない
    const at = (startMin: number) => [{ court: 1, startMin, durationMin: 5, homeEntryId: m.homeEntryId, awayEntryId: m.awayEntryId }];
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, { ...next, matches: at(m.startMin), keptMatchIds: [m.id] })).status).toBe(409);
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, { ...next, matches: at(m.startMin + m.durationMin), keptMatchIds: [m.id] })).status).toBe(200);
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, { ...next, keptMatchIds: [m.id] })).status).toBe(200);
    d = await detail(id);
    // 終わった試合しかなければ、組み直せない
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, { ...next, matches: at(700), keptMatchIds: [m.id] })).status).toBe(409);
    expect(d.matches.map((x) => x.id)).toEqual([m.id]);
    // 記録のある試合は時間だけ直せる
    const { id: _id, finished: _f, ...input } = m;
    expect((await adm('PATCH', `/admin/matches/${m.id}`, { ...input, court: 2 })).status).toBe(200);
    expect((await adm('PATCH', `/admin/matches/${m.id}`, { ...input, homeEntryId: m.awayEntryId, awayEntryId: m.homeEntryId })).status).toBe(409);
  });

  it('途中からの組み直しでは、指定時刻より前に始まった試合も残す', async () => {
    const id = await setup();
    const schedule = await makeSchedule(id);
    await adm('PUT', `/admin/tournaments/${id}/schedule`, schedule);
    const before = (await detail(id)).matches;
    const keepBefore = 541;
    const keptMatchIds = before.filter((m) => m.startMin < keepBefore).map((m) => m.id);
    expect(keptMatchIds.length).toBeGreaterThan(0);
    const next = { ...schedule, matches: [], keepBefore };
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, next)).status).toBe(409);
    expect((await adm('PUT', `/admin/tournaments/${id}/schedule`, { ...next, keptMatchIds })).status).toBe(200);
    expect((await detail(id)).matches.map((m) => m.id)).toEqual(keptMatchIds);
  });

  it('未実施の試合だけをまとめてずらす', async () => {
    const id = await setup();
    await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id));
    const before = (await detail(id)).matches;
    await call('PUT', `/matches/${before[0]!.id}/finished`, { finished: true });
    await adm('POST', `/admin/tournaments/${id}/shift`, { minutes: 5 });
    const after = new Map((await detail(id)).matches.map((m) => [m.id, m.startMin]));
    before.forEach((m, i) => expect(after.get(m.id)).toBe(m.startMin + (i === 0 ? 0 : 5)));
  });

  it('過去の大会のチーム名を選べ、改名しても過去の記録は変わらない', async () => {
    const first = await setup(['旧部署']);
    const second = await setup(['旧部署']);
    const e = (await detail(second)).entries[0]!;
    await adm('PATCH', `/admin/entries/${e.id}`, { name: '新部署' });
    expect((await detail(first)).entries[0]!.name).toBe('旧部署');
    const names = (await adm<{ name: string }[]>('GET', '/admin/past-teams')).body.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['旧部署', '新部署']));
  });

  it('終了した大会では、チームを追加・削除できない', async () => {
    const id = await setup();
    const [a, b] = (await detail(id)).entries;
    await adm('PATCH', `/admin/entries/${b!.id}`, { withdrawn: true });
    await adm('PATCH', `/admin/tournaments/${id}`, { status: 'finished' });
    const before = (await detail(id)).entries;
    expect((await adm('POST', `/admin/tournaments/${id}/entries`, { names: ['飛び入り'] })).status).toBe(409);
    expect((await adm('DELETE', `/admin/entries/${a!.id}`)).status).toBe(409);
    expect((await adm('PATCH', `/admin/entries/${a!.id}`, { withdrawn: true })).status).toBe(409);
    expect((await adm('PATCH', `/admin/entries/${b!.id}`, { withdrawn: false })).status).toBe(409);
    expect((await detail(id)).entries).toEqual(before);
    expect((await adm('PATCH', `/admin/entries/${a!.id}`, { name: '改名後' })).status).toBe(200); // 名前の訂正はできる
    await adm('PATCH', `/admin/tournaments/${id}`, { status: 'active' });
    expect((await adm('POST', `/admin/tournaments/${id}/entries`, { names: ['飛び入り'] })).status).toBe(201);
  });

  it('大会を削除すると関連データも消える', async () => {
    const id = await setup();
    await adm('PUT', `/admin/tournaments/${id}/schedule`, await makeSchedule(id));
    expect((await adm('DELETE', `/admin/tournaments/${id}`)).status).toBe(200);
    expect((await call('GET', `/tournaments/${id}`)).status).toBe(404);
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ?').bind(id).first<{ n: number }>();
    expect(row?.n).toBe(0);
  });
});
