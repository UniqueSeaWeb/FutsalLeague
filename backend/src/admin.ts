/** 管理者専用API */
import { Hono } from 'hono';
import { isValidDate } from '../../shared/date';
import type { MatchInput, TournamentStatus } from '../../shared/types';
import { login, logout, requireAdmin } from './auth';
import { type AppEnv, bool, fail, id, int, isUniqueError, readBody, text } from './http';
import { bump, loadCourtNames, refreshChampion } from './store';

const MAX_ENTRIES = 30;
const MAX_MATCHES = 500;
const MAX_COURTS = 10;
const DAY = 24 * 60;
/** 新しい大会の、対戦表を組むときの初期値 */
const DEFAULTS = { startMin: 19 * 60 + 15, endMin: 21 * 60 + 45 };

export const admin = new Hono<AppEnv>();

admin.post('/login', async (c) => {
  const { password } = await readBody(c);
  if (typeof password !== 'string' || !password) throw fail(400, 'パスワードを入力してください。');
  return c.json(await login(c, password.slice(0, 200)));
});

admin.use('*', requireAdmin);

admin.get('/session', (c) => c.json({ ok: true }));

admin.post('/logout', async (c) => {
  await logout(c);
  return c.json({ ok: true });
});

// ---- 大会 ----

/** 開催日。空なら未定として空文字で保存する */
function heldOn(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || !isValidDate(value)) throw fail(400, '開催日を正しく入力してください。');
  return value;
}

function teamNames(value: unknown): string[] {
  if (!Array.isArray(value)) throw fail(400, 'チームの形式が正しくありません。');
  if (value.length > MAX_ENTRIES) throw fail(400, `チームは${MAX_ENTRIES}チームまでです。`);
  const names = value.map((v) => text(v, 'チーム名', 30));
  const duplicate = names.find((n, i) => names.indexOf(n) !== i);
  if (duplicate) throw fail(400, `「${duplicate}」が重複しています。`);
  return names;
}

function courtNames(value: unknown): string[] {
  if (!Array.isArray(value)) throw fail(400, 'コートの形式が正しくありません。');
  if (value.length < 1 || value.length > MAX_COURTS) throw fail(400, `コートは1〜${MAX_COURTS}面にしてください。`);
  const names = value.map((v) => text(v, 'コート名', 12));
  const duplicate = names.find((n, i) => names.indexOf(n) !== i);
  if (duplicate) throw fail(400, `「${duplicate}」が重複しています。`);
  return names;
}

/** チームをまとめて追加する文。プレースホルダー数の上限を避けるためJSONで渡す */
const insertEntries = (db: D1Database, tournamentId: string, names: string[]) =>
  db.prepare(
    `INSERT INTO entries (id, tournament_id, name, position)
     SELECT value ->> 'id', ?1, value ->> 'name',
            key + (SELECT COALESCE(MAX(position), 0) + 1 FROM entries WHERE tournament_id = ?1)
     FROM json_each(?2)`,
  ).bind(tournamentId, JSON.stringify(names.map((name) => ({ id: crypto.randomUUID(), name }))));

/** 過去に参加したチーム名（最近使われた順） */
admin.get('/past-teams', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT e.name, MAX(t.held_on) AS lastHeldOn FROM entries e JOIN tournaments t ON t.id = e.tournament_id
     GROUP BY e.name ORDER BY lastHeldOn DESC, MIN(e.position) LIMIT 200`,
  ).all<{ name: string; lastHeldOn: string }>();
  return c.json(results);
});

/** 新しい大会のコートの初期値。最後に作った大会と同じ会場とみなす */
admin.get('/default-courts', async (c) => c.json(await loadCourtNames(c.env.DB, null)));

admin.post('/tournaments', async (c) => {
  const body = await readBody(c);
  const tid = crypto.randomUUID();
  const name = text(body.name, '大会名', 50);
  const date = heldOn(body.heldOn);
  const names = teamNames(body.teams);
  const db = c.env.DB;
  const courts = body.courts === undefined ? (await loadCourtNames(db, null))! : courtNames(body.courts);
  const create = db.prepare(
    `INSERT INTO tournaments (id, name, held_on, start_min, end_min, courts, court_names)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(tid, name, date, DEFAULTS.startMin, DEFAULTS.endMin, courts.length, JSON.stringify(courts));
  await db.batch(names.length ? [create, insertEntries(db, tid, names)] : [create]);
  return c.json({ id: tid }, 201);
});

admin.patch('/tournaments/:id', async (c) => {
  const tid = c.req.param('id');
  const body = await readBody(c);
  const name = body.name === undefined ? null : text(body.name, '大会名', 50);
  const date = body.heldOn === undefined ? null : heldOn(body.heldOn);
  const status = body.status ?? null;
  if (status !== null && !['preparing', 'active', 'finished'].includes(status as string)) {
    throw fail(400, '大会の状態が正しくありません。');
  }
  const { meta } = await c.env.DB.prepare(
    `UPDATE tournaments SET name = COALESCE(?, name), held_on = COALESCE(?, held_on),
       status = COALESCE(?, status), revision = revision + 1 WHERE id = ?`,
  ).bind(name, date, status, tid).run();
  if (!meta.changes) throw fail(404, '大会が見つかりません。');
  await refreshChampion(c.env.DB, tid);
  return c.json({ ok: true });
});

/** コートの追加・削除・名前の変更。番号が変わるコートの試合は、同じコートに付け替える */
admin.put('/tournaments/:id/courts', async (c) => {
  const tid = c.req.param('id');
  const { courts } = await readBody(c);
  const names = courtNames(Array.isArray(courts) ? courts.map((v: { name?: unknown } | null) => v?.name) : courts);
  const db = c.env.DB;
  const current = await loadCourtNames(db, tid);
  if (!current) throw fail(404, '大会が見つかりません。');
  const from = (courts as { from?: unknown }[]).map((v) => v.from ?? null);
  const kept = from.filter((v) => v !== null);
  if (new Set(kept).size !== kept.length || !kept.every((v) => current.includes(v as string))) {
    throw fail(409, 'コートが変更されています。画面を更新して、もう一度お試しください。');
  }
  const { results } = await db.prepare('SELECT DISTINCT court FROM matches WHERE tournament_id = ?').bind(tid).all<{ court: number }>();
  const removed = results.map((r) => current[r.court - 1]!).find((n) => !kept.includes(n));
  if (removed) throw fail(409, `「${removed}」を使う試合があるため、削除できません。`);
  const moves = current.map((n) => from.indexOf(n) + 1);
  await db.batch([
    db.prepare('UPDATE matches SET court = json_extract(?2, \'$[\' || (court - 1) || \']\') WHERE tournament_id = ?1').bind(tid, JSON.stringify(moves)),
    db.prepare('UPDATE tournaments SET courts = ?, court_names = ?, revision = revision + 1 WHERE id = ?').bind(names.length, JSON.stringify(names), tid),
  ]);
  return c.json({ ok: true });
});

admin.delete('/tournaments/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM tournaments WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

// ---- 参加チーム ----

admin.post('/tournaments/:id/entries', async (c) => {
  const tid = c.req.param('id');
  const names = teamNames((await readBody(c)).names);
  if (!names.length) throw fail(400, 'チーム名を入力してください。');
  const db = c.env.DB;
  const t = await db.prepare(
    'SELECT status, (SELECT COUNT(*) FROM entries WHERE tournament_id = t.id) AS count FROM tournaments t WHERE id = ?',
  ).bind(tid).first<{ status: TournamentStatus; count: number }>();
  if (!t) throw fail(404, '大会が見つかりません。');
  if (t.status === 'finished') throw entriesLocked();
  if (t.count + names.length > MAX_ENTRIES) throw fail(400, `チームは${MAX_ENTRIES}チームまでです。`);
  try {
    await db.batch([insertEntries(db, tid, names), bump(db, tid)]);
  } catch (e) {
    if (isUniqueError(e)) throw fail(409, '同じ名前のチームがすでに参加しています。');
    throw e;
  }
  return c.json({ ok: true }, 201);
});

const entriesLocked = () => fail(409, '大会が終了しているため、チームを追加・削除できません。');

const entryTournament = async (db: D1Database, entryId: string) => {
  const row = await db.prepare('SELECT t.id AS tid, t.status FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ?')
    .bind(entryId).first<{ tid: string; status: TournamentStatus }>();
  if (!row) throw fail(404, 'チームが見つかりません。');
  return row;
};

/** 指定チームの、まだ得点も確定もない試合を取り除く文 */
const removeUnplayed = (db: D1Database, entryId: string) =>
  db.prepare(
    `DELETE FROM matches WHERE ?1 IN (home_entry_id, away_entry_id) AND finished = 0
     AND NOT EXISTS (SELECT 1 FROM goals WHERE match_id = matches.id)`,
  ).bind(entryId);

admin.patch('/entries/:id', async (c) => {
  const eid = c.req.param('id');
  const body = await readBody(c);
  const db = c.env.DB;
  const { tid, status } = await entryTournament(db, eid);
  if (body.withdrawn !== undefined && status === 'finished') throw entriesLocked();
  const statements: D1PreparedStatement[] = [];
  if (body.name !== undefined) {
    statements.push(db.prepare('UPDATE entries SET name = ? WHERE id = ?').bind(text(body.name, 'チーム名', 30), eid));
  }
  if (body.withdrawn !== undefined) {
    const withdrawn = bool(body.withdrawn, '棄権');
    statements.push(db.prepare('UPDATE entries SET withdrawn = ? WHERE id = ?').bind(withdrawn ? 1 : 0, eid));
    if (withdrawn) statements.push(removeUnplayed(db, eid));
  }
  try {
    await db.batch([...statements, bump(db, tid)]);
  } catch (e) {
    if (isUniqueError(e)) throw fail(409, '同じ名前のチームがすでに参加しています。');
    throw e;
  }
  await refreshChampion(db, tid);
  return c.json({ ok: true });
});

admin.delete('/entries/:id', async (c) => {
  const eid = c.req.param('id');
  const db = c.env.DB;
  const { tid, status } = await entryTournament(db, eid);
  if (status === 'finished') throw entriesLocked();
  const played = `SELECT 1 FROM matches m WHERE ?1 IN (m.home_entry_id, m.away_entry_id)
    AND (m.finished = 1 OR EXISTS (SELECT 1 FROM goals g WHERE g.match_id = m.id))`;
  const [deleted] = await db.batch([
    db.prepare(`DELETE FROM entries WHERE id = ?1 AND NOT EXISTS (${played})`).bind(eid),
    bump(db, tid),
  ]);
  if (!deleted?.meta.changes) {
    throw fail(409, '試合の記録があるチームは削除できません。途中で抜ける場合は「棄権にする」を使ってください。');
  }
  return c.json({ ok: true });
});

// ---- 対戦表 ----

function matchInput(value: unknown): MatchInput {
  if (!value || typeof value !== 'object') throw fail(400, '試合の形式が正しくありません。');
  const v = value as Record<string, unknown>;
  const match = {
    court: int(v.court, 'コート', 1, MAX_COURTS),
    startMin: int(v.startMin, '開始時間', 0, DAY - 1),
    durationMin: int(v.durationMin, '試合時間', 1, 120),
    homeEntryId: id(v.homeEntryId),
    awayEntryId: id(v.awayEntryId),
  };
  if (match.homeEntryId === match.awayEntryId) throw fail(400, '対戦するチームには別々のチームを選んでください。');
  return match;
}

/** 参加チームとコートが、この大会のものか確かめる */
async function assertMatches(db: D1Database, tid: string, matches: MatchInput[]) {
  const courts = (await loadCourtNames(db, tid))?.length ?? 0;
  if (matches.some((m) => m.court > courts)) throw fail(409, 'コートが変更されています。画面を更新して、もう一度お試しください。');
  const { results } = await db.prepare('SELECT id FROM entries WHERE tournament_id = ?').bind(tid).all<{ id: string }>();
  const ids = new Set(results.map((r) => r.id));
  if (!matches.every((m) => ids.has(m.homeEntryId) && ids.has(m.awayEntryId))) {
    throw fail(409, '参加チームが変更されています。画面を更新して、もう一度お試しください。');
  }
}

const insertMatches = (db: D1Database, tid: string, matches: MatchInput[]) =>
  db.prepare(
    `INSERT INTO matches (id, tournament_id, court, start_min, duration_min, home_entry_id, away_entry_id)
     SELECT value ->> 'id', ?1, value ->> 'court', value ->> 'startMin', value ->> 'durationMin',
            value ->> 'homeEntryId', value ->> 'awayEntryId' FROM json_each(?2)`,
  ).bind(tid, JSON.stringify(matches.map((m) => ({ ...m, id: crypto.randomUUID() }))));

/** 対戦表を保存する。得点の記録がある試合と keepBefore より前に始まる試合は残し、それ以外を置き換える */
admin.put('/tournaments/:id/schedule', async (c) => {
  const tid = c.req.param('id');
  const body = await readBody(c);
  const startMin = int(body.startMin, '開始時間', 0, DAY - 1);
  const endMin = int(body.endMin, '終了時間', 1, DAY - 1);
  if (endMin <= startMin) throw fail(400, '終了時間は開始時間より後にしてください。');
  const matchMinutes = int(body.matchMinutes, '試合時間', 1, 120);
  const intervalMinutes = int(body.intervalMinutes, 'インターバル', 0, 120);
  if (!Array.isArray(body.matches) || body.matches.length > MAX_MATCHES) throw fail(400, '試合の形式が正しくありません。');
  if (!Array.isArray(body.keptMatchIds)) throw fail(400, '試合の形式が正しくありません。');
  const matches = body.matches.map(matchInput);
  const keptIds = body.keptMatchIds.map(id);
  const keepBefore = body.keepBefore == null ? null : int(body.keepBefore, '組み直す時刻', 0, DAY - 1);

  const db = c.env.DB;
  await assertMatches(db, tid, matches);
  const { results: current } = await db.prepare(
    `SELECT id, start_min AS startMin, start_min + duration_min AS endMin,
            (finished = 1 OR EXISTS (SELECT 1 FROM goals g WHERE g.match_id = m.id)) AS recorded
     FROM matches m WHERE tournament_id = ?`,
  ).bind(tid).all<{ id: string; startMin: number; endMin: number; recorded: number }>();
  const kept = current.filter((m) => m.recorded || m.startMin < (keepBefore ?? 0));
  if (kept.length !== keptIds.length || !kept.every((k) => keptIds.includes(k.id))) {
    throw fail(409, '対戦表を作っている間に試合が進みました。最新の状態で作り直してください。');
  }
  // 終わった試合（得点の入った試合を含む）と重なる時間には組ませない
  if (current.length > 0 && current.every((m) => m.recorded)) throw fail(409, 'すべての試合が終わっているため、組み直せません。');
  const recordedEnd = Math.max(0, ...current.filter((m) => m.recorded).map((m) => m.endMin));
  if (matches.some((m) => m.startMin < recordedEnd)) throw fail(409, '終わった試合と重なる時間には組めません。最新の状態で作り直してください。');

  const [updated] = await db.batch([
    db.prepare(
      `UPDATE tournaments SET start_min = ?, end_min = ?, match_minutes = ?, interval_minutes = ?,
       revision = revision + 1 WHERE id = ?`,
    ).bind(startMin, endMin, matchMinutes, intervalMinutes, tid),
    db.prepare(
      `DELETE FROM matches WHERE tournament_id = ? AND finished = 0 AND start_min >= ?
       AND NOT EXISTS (SELECT 1 FROM goals WHERE match_id = matches.id)`,
    ).bind(tid, keepBefore ?? 0),
    insertMatches(db, tid, matches),
  ]);
  if (!updated?.meta.changes) throw fail(404, '大会が見つかりません。');
  return c.json({ ok: true });
});

/** 未実施の試合の開始時間をまとめてずらす */
admin.post('/tournaments/:id/shift', async (c) => {
  const tid = c.req.param('id');
  const minutes = int((await readBody(c)).minutes, 'ずらす時間', -180, 180);
  const db = c.env.DB;
  const target = `tournament_id = ?1 AND finished = 0 AND NOT EXISTS (SELECT 1 FROM goals WHERE match_id = matches.id)`;
  const range = await db.prepare(`SELECT MIN(start_min) AS min, MAX(start_min) AS max FROM matches WHERE ${target}`)
    .bind(tid).first<{ min: number | null; max: number | null }>();
  if (range?.min == null || range.max == null) throw fail(409, 'ずらせる試合がありません。');
  if (range.min + minutes < 0 || range.max + minutes >= DAY) throw fail(400, '日をまたぐ時間にはずらせません。');
  await db.batch([
    db.prepare(`UPDATE matches SET start_min = start_min + ?2 WHERE ${target}`).bind(tid, minutes),
    bump(db, tid),
  ]);
  return c.json({ ok: true });
});

admin.post('/tournaments/:id/matches', async (c) => {
  const tid = c.req.param('id');
  const match = matchInput(await readBody(c));
  const db = c.env.DB;
  await assertMatches(db, tid, [match]);
  await db.batch([insertMatches(db, tid, [match]), bump(db, tid)]);
  return c.json({ ok: true }, 201);
});

const matchTournament = async (db: D1Database, matchId: string) => {
  const row = await db.prepare('SELECT tournament_id AS tid FROM matches WHERE id = ?').bind(matchId)
    .first<{ tid: string }>();
  if (!row) throw fail(404, '試合が見つかりません。');
  return row.tid;
};

admin.patch('/matches/:id', async (c) => {
  const mid = c.req.param('id');
  const m = matchInput(await readBody(c));
  const db = c.env.DB;
  const tid = await matchTournament(db, mid);
  await assertMatches(db, tid, [m]);
  // 記録のある試合は、時間とコートは直せるが対戦チームは変えられない
  const [updated] = await db.batch([
    db.prepare(
      `UPDATE matches SET court = ?1, start_min = ?2, duration_min = ?3, home_entry_id = ?4, away_entry_id = ?5
       WHERE id = ?6 AND ((home_entry_id = ?4 AND away_entry_id = ?5)
         OR (finished = 0 AND NOT EXISTS (SELECT 1 FROM goals WHERE match_id = ?6)))`,
    ).bind(m.court, m.startMin, m.durationMin, m.homeEntryId, m.awayEntryId, mid),
    bump(db, tid),
  ]);
  if (!updated?.meta.changes) throw fail(409, '得点の記録がある試合は、対戦チームを変更できません。');
  return c.json({ ok: true });
});

admin.delete('/matches/:id', async (c) => {
  const mid = c.req.param('id');
  const db = c.env.DB;
  const tid = await matchTournament(db, mid);
  await db.batch([db.prepare('DELETE FROM matches WHERE id = ?').bind(mid), bump(db, tid)]);
  await refreshChampion(db, tid);
  return c.json({ ok: true });
});
