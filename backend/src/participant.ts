/** 誰でも使えるAPI（閲覧・メンバー登録・得点入力）。終了した大会を変更できるのは管理者だけ */
import { Hono } from 'hono';
import type { TournamentStatus, TournamentSummary } from '../../shared/types';
import { type AppContext, type AppEnv, bool, fail, id, isUniqueError, readBody, text } from './http';
import { bump, loadDetail, refreshChampion } from './store';

const MAX_MEMBERS = 50;
const MAX_GOALS = 99;

export const participant = new Hono<AppEnv>();

const membersLocked = () => fail(403, '大会が終了したため、メンバーは変更できません。');
const scoresLocked = () => fail(403, '大会の開催中だけ得点を入力できます。');

participant.get('/tournaments', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.held_on AS heldOn, t.status, t.champion,
            (SELECT COUNT(*) FROM entries e WHERE e.tournament_id = t.id) AS entryCount
     FROM tournaments t ORDER BY t.held_on DESC, t.created_at DESC`,
  ).all<TournamentSummary>();
  return c.json(results);
});

participant.get('/tournaments/:id', async (c) => {
  const tid = c.req.param('id');
  const since = Number(c.req.query('since'));
  if (since) {
    // 変更がなければ1行だけ読んで終える（定期更新の負荷対策）
    const row = await c.env.DB.prepare('SELECT revision FROM tournaments WHERE id = ?').bind(tid)
      .first<{ revision: number }>();
    if (row?.revision === since) return c.body(null, 204);
  }
  const detail = await loadDetail(c.env.DB, tid);
  if (!detail) throw fail(404, '大会が見つかりません。');
  return c.json(detail);
});

/** 終了済みの大会を管理者が直したときだけ、優勝チームを計算し直す */
async function afterWrite(c: AppContext, tournamentId: string, status: TournamentStatus) {
  if (status === 'finished') await refreshChampion(c.env.DB, tournamentId);
}

// ---- メンバー ----

const memberOf = (c: AppContext, mid: string) =>
  c.env.DB.prepare(
    `SELECT t.id AS tournamentId, t.status FROM members m
     JOIN entries e ON e.id = m.entry_id JOIN tournaments t ON t.id = e.tournament_id WHERE m.id = ?`,
  ).bind(mid).first<{ tournamentId: string; status: TournamentStatus }>();

participant.post('/entries/:id/members', async (c) => {
  const entryId = c.req.param('id');
  const body = await readBody(c);
  const memberId = id(body.id);
  const name = text(body.name, '名前', 30);
  const db = c.env.DB;
  const entry = await db.prepare(
    `SELECT t.id AS tournamentId, t.status, (SELECT COUNT(*) FROM members m WHERE m.entry_id = e.id) AS count
     FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ?`,
  ).bind(entryId).first<{ tournamentId: string; status: TournamentStatus; count: number }>();
  if (!entry) throw fail(404, 'チームが見つかりません。');
  const isAdmin = c.get('isAdmin');
  if (entry.status === 'finished' && !isAdmin) throw membersLocked();
  if (entry.count >= MAX_MEMBERS) throw fail(409, `メンバーは1チーム${MAX_MEMBERS}人までです。`);
  try {
    const [inserted] = await db.batch([
      db.prepare(
        `INSERT INTO members (id, entry_id, name) SELECT ?, e.id, ?
         FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND (t.status <> 'finished' OR ?)`,
      ).bind(memberId, name, entryId, isAdmin ? 1 : 0),
      bump(db, entry.tournamentId),
    ]);
    if (!inserted?.meta.changes) throw membersLocked();
  } catch (e) {
    if (isUniqueError(e)) throw fail(409, `「${name}」さんはすでに登録されています。`);
    throw e;
  }
  return c.json({ ok: true }, 201);
});

/** 同じ名前のチームで、ほかの大会に登録されたメンバーの名前（最近の大会から順） */
participant.get('/entries/:id/past-members', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT m.name FROM entries e
     JOIN entries p ON p.name = e.name AND p.tournament_id <> e.tournament_id
     JOIN tournaments t ON t.id = p.tournament_id JOIN members m ON m.entry_id = p.id
     WHERE e.id = ? GROUP BY m.name ORDER BY MAX(t.held_on) DESC, MAX(t.created_at) DESC, MIN(m.created_at), m.name LIMIT 100`,
  ).bind(c.req.param('id')).all<{ name: string }>();
  return c.json(results.map((r) => r.name));
});

/** まとめて登録する。ほかの人が先に登録した名前は飛ばす */
participant.post('/entries/:id/members/batch', async (c) => {
  const entryId = c.req.param('id');
  const { names } = await readBody(c);
  if (!Array.isArray(names) || !names.length) throw fail(400, 'メンバーを選んでください。');
  if (names.length > MAX_MEMBERS) throw fail(400, `メンバーは1チーム${MAX_MEMBERS}人までです。`);
  const wanted = [...new Set(names.map((n) => text(n, '名前', 30)))];
  const db = c.env.DB;
  const entry = await db.prepare('SELECT t.id AS tournamentId, t.status FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ?')
    .bind(entryId).first<{ tournamentId: string; status: TournamentStatus }>();
  if (!entry) throw fail(404, 'チームが見つかりません。');
  const isAdmin = c.get('isAdmin');
  if (entry.status === 'finished' && !isAdmin) throw membersLocked();
  const { results } = await db.prepare('SELECT name FROM members WHERE entry_id = ?').bind(entryId).all<{ name: string }>();
  const registered = new Set(results.map((r) => r.name));
  const added = wanted.filter((n) => !registered.has(n));
  if (registered.size + added.length > MAX_MEMBERS) throw fail(409, `メンバーは1チーム${MAX_MEMBERS}人までです。`);
  if (added.length) {
    await db.batch([
      db.prepare(
        `INSERT OR IGNORE INTO members (id, entry_id, name) SELECT j.value ->> 'id', e.id, j.value ->> 'name'
         FROM json_each(?1) j JOIN entries e ON e.id = ?2 JOIN tournaments t ON t.id = e.tournament_id
         WHERE t.status <> 'finished' OR ?3 ORDER BY j.key`,
      ).bind(JSON.stringify(added.map((name) => ({ id: crypto.randomUUID(), name }))), entryId, isAdmin ? 1 : 0),
      bump(db, entry.tournamentId),
    ]);
  }
  return c.json({ ok: true }, 201);
});

participant.patch('/members/:id', async (c) => {
  const mid = c.req.param('id');
  const name = text((await readBody(c)).name, '名前', 30);
  const member = await memberOf(c, mid);
  if (!member) throw fail(404, 'メンバーが見つかりません。');
  if (member.status === 'finished' && !c.get('isAdmin')) throw membersLocked();
  const db = c.env.DB;
  try {
    await db.batch([
      db.prepare('UPDATE members SET name = ? WHERE id = ?').bind(name, mid),
      bump(db, member.tournamentId),
    ]);
  } catch (e) {
    if (isUniqueError(e)) throw fail(409, `「${name}」さんはすでに登録されています。`);
    throw e;
  }
  return c.json({ ok: true });
});

participant.delete('/members/:id', async (c) => {
  const mid = c.req.param('id');
  const member = await memberOf(c, mid);
  if (!member) return c.json({ ok: true });
  if (member.status === 'finished' && !c.get('isAdmin')) throw membersLocked();
  const db = c.env.DB;
  const [deleted] = await db.batch([
    db.prepare('DELETE FROM members WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM goals WHERE member_id = ?1)').bind(mid),
    bump(db, member.tournamentId),
  ]);
  if (!deleted?.meta.changes) {
    throw fail(409, '得点の記録があるメンバーは削除できません。先に得点の記録を取り消してください。');
  }
  return c.json({ ok: true });
});

// ---- 得点 ----

const matchOf = (c: AppContext, mid: string) =>
  c.env.DB.prepare(
    `SELECT t.id AS tournamentId, t.status, m.finished FROM matches m
     JOIN tournaments t ON t.id = m.tournament_id WHERE m.id = ?`,
  ).bind(mid).first<{ tournamentId: string; status: TournamentStatus; finished: number }>();

const matchFinished = () => fail(409, 'この試合の結果は確定済みです。直す場合は先に確定を取り消してください。');

participant.post('/matches/:id/goals', async (c) => {
  const matchId = c.req.param('id');
  const body = await readBody(c);
  const goalId = id(body.id);
  const entryId = id(body.entryId);
  const ownGoal = bool(body.ownGoal, 'オウンゴール');
  const memberId = body.memberId == null ? null : id(body.memberId);
  if (ownGoal && memberId) throw fail(400, 'オウンゴールに得点者は登録できません。');

  const match = await matchOf(c, matchId);
  if (!match) throw fail(404, '試合が見つかりません。対戦表が組み直された可能性があります。');
  const isAdmin = c.get('isAdmin');
  if (match.status !== 'active' && !isAdmin) throw scoresLocked();
  if (match.finished) throw matchFinished();

  const db = c.env.DB;
  // 確定や大会終了と同時に届いても食い違わないよう、条件を満たすときだけ登録する。
  // IDは画面側で発行するため、通信エラーで再送しても二重に加算されない
  const [inserted] = await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO goals (id, match_id, entry_id, member_id, own_goal)
       SELECT ?1, m.id, ?3, ?4, ?5 FROM matches m JOIN tournaments t ON t.id = m.tournament_id
       WHERE m.id = ?2 AND m.finished = 0 AND (t.status = 'active' OR ?6)
         AND ?3 IN (m.home_entry_id, m.away_entry_id)
         AND (?4 IS NULL OR EXISTS (SELECT 1 FROM members WHERE id = ?4 AND entry_id = ?3))
         AND (SELECT COUNT(*) FROM goals WHERE match_id = ?2) < ${MAX_GOALS}`,
    ).bind(goalId, matchId, entryId, memberId, ownGoal ? 1 : 0, isAdmin ? 1 : 0),
    bump(db, match.tournamentId),
  ]);
  if (!inserted?.meta.changes) {
    const existing = await db.prepare('SELECT 1 FROM goals WHERE id = ? AND match_id = ?').bind(goalId, matchId).first();
    if (!existing) throw fail(409, '得点を登録できませんでした。画面を更新して、もう一度お試しください。');
  }
  await afterWrite(c, match.tournamentId, match.status);
  return c.json({ ok: true }, 201);
});

/** 得点者だけを変える。得点の順番とチームは変わらない */
participant.put('/goals/:id/scorer', async (c) => {
  const goalId = c.req.param('id');
  const body = await readBody(c);
  const ownGoal = bool(body.ownGoal, 'オウンゴール');
  const memberId = body.memberId == null ? null : id(body.memberId);
  if (ownGoal && memberId) throw fail(400, 'オウンゴールに得点者は登録できません。');

  const db = c.env.DB;
  const goal = await db.prepare('SELECT match_id AS matchId FROM goals WHERE id = ?').bind(goalId)
    .first<{ matchId: string }>();
  const match = goal && (await matchOf(c, goal.matchId));
  if (!match) throw fail(404, 'この得点は、すでに取り消されています。');
  const isAdmin = c.get('isAdmin');
  if (match.status !== 'active' && !isAdmin) throw scoresLocked();
  if (match.finished) throw matchFinished();
  const [updated] = await db.batch([
    db.prepare(
      `UPDATE goals SET member_id = ?2, own_goal = ?3 WHERE id = ?1
       AND EXISTS (SELECT 1 FROM matches m JOIN tournaments t ON t.id = m.tournament_id
                   WHERE m.id = goals.match_id AND m.finished = 0 AND (t.status = 'active' OR ?4))
       AND (?2 IS NULL OR EXISTS (SELECT 1 FROM members WHERE id = ?2 AND entry_id = goals.entry_id))`,
    ).bind(goalId, memberId, ownGoal ? 1 : 0, isAdmin ? 1 : 0),
    bump(db, match.tournamentId),
  ]);
  if (!updated?.meta.changes) throw fail(409, '得点者を変更できませんでした。画面を更新して、もう一度お試しください。');
  await afterWrite(c, match.tournamentId, match.status);
  return c.json({ ok: true });
});

participant.delete('/goals/:id', async (c) => {
  const goalId = c.req.param('id');
  const db = c.env.DB;
  const goal = await db.prepare('SELECT match_id AS matchId FROM goals WHERE id = ?').bind(goalId)
    .first<{ matchId: string }>();
  const match = goal && (await matchOf(c, goal.matchId));
  if (!match) return c.json({ ok: true });
  if (match.status !== 'active' && !c.get('isAdmin')) throw scoresLocked();
  const [deleted] = await db.batch([
    db.prepare(
      'DELETE FROM goals WHERE id = ? AND EXISTS (SELECT 1 FROM matches m WHERE m.id = goals.match_id AND m.finished = 0)',
    ).bind(goalId),
    bump(db, match.tournamentId),
  ]);
  if (!deleted?.meta.changes) throw matchFinished();
  await afterWrite(c, match.tournamentId, match.status);
  return c.json({ ok: true });
});

participant.put('/matches/:id/finished', async (c) => {
  const matchId = c.req.param('id');
  const finished = bool((await readBody(c)).finished, '試合の状態');
  const match = await matchOf(c, matchId);
  if (!match) throw fail(404, '試合が見つかりません。対戦表が組み直された可能性があります。');
  const isAdmin = c.get('isAdmin');
  if (match.status !== 'active' && !isAdmin) throw scoresLocked();
  const db = c.env.DB;
  const [updated] = await db.batch([
    db.prepare(
      `UPDATE matches SET finished = ?1 WHERE id = ?2
       AND EXISTS (SELECT 1 FROM tournaments t WHERE t.id = matches.tournament_id AND (t.status = 'active' OR ?3))`,
    ).bind(finished ? 1 : 0, matchId, isAdmin ? 1 : 0),
    bump(db, match.tournamentId),
  ]);
  if (!updated?.meta.changes) throw scoresLocked();
  await afterWrite(c, match.tournamentId, match.status);
  return c.json({ ok: true });
});
