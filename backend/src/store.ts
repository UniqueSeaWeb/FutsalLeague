import type { TournamentDetail, TournamentStatus } from '../../shared/types';
import { championOf } from '../../shared/standings';

interface TournamentRow {
  id: string; name: string; held_on: string; status: TournamentStatus; start_min: number; end_min: number;
  courts: number; match_minutes: number; interval_minutes: number; revision: number;
}
interface EntryRow { id: string; name: string; withdrawn: number }
interface MemberRow { id: string; entry_id: string; name: string }
interface MatchRow {
  id: string; court: number; start_min: number; duration_min: number;
  home_entry_id: string; away_entry_id: string; finished: number;
}
interface GoalRow { id: string; match_id: string; entry_id: string; member_id: string | null; own_goal: number }

export async function loadDetail(db: D1Database, id: string): Promise<TournamentDetail | null> {
  const [t, entries, members, matches, goals] = (await db.batch([
    db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id),
    db.prepare('SELECT id, name, withdrawn FROM entries WHERE tournament_id = ? ORDER BY position, rowid').bind(id),
    db.prepare(
      `SELECT m.id, m.entry_id, m.name FROM members m JOIN entries e ON e.id = m.entry_id
       WHERE e.tournament_id = ? ORDER BY m.created_at, m.rowid`,
    ).bind(id),
    db.prepare(
      `SELECT id, court, start_min, duration_min, home_entry_id, away_entry_id, finished
       FROM matches WHERE tournament_id = ? ORDER BY start_min, court, rowid`,
    ).bind(id),
    db.prepare(
      `SELECT g.id, g.match_id, g.entry_id, g.member_id, g.own_goal FROM goals g JOIN matches m ON m.id = g.match_id
       WHERE m.tournament_id = ? ORDER BY g.created_at, g.rowid`,
    ).bind(id),
  ])) as [
    D1Result<TournamentRow>, D1Result<EntryRow>, D1Result<MemberRow>, D1Result<MatchRow>, D1Result<GoalRow>,
  ];
  const row = t.results[0];
  const scored = new Set(goals.results.map((g) => g.match_id));
  if (!row) return null;
  return {
    tournament: {
      id: row.id, name: row.name, heldOn: row.held_on, status: row.status, startMin: row.start_min,
      endMin: row.end_min, courts: row.courts, matchMinutes: row.match_minutes,
      intervalMinutes: row.interval_minutes, revision: row.revision,
    },
    entries: entries.results.map((e) => ({ id: e.id, name: e.name, withdrawn: e.withdrawn === 1 })),
    members: members.results.map((m) => ({ id: m.id, entryId: m.entry_id, name: m.name })),
    matches: matches.results.map((m) => ({
      id: m.id, court: m.court, startMin: m.start_min, durationMin: m.duration_min,
      homeEntryId: m.home_entry_id, awayEntryId: m.away_entry_id, 
      // matches.finished は、得点のない試合を「0-0の引き分け」と記録した印
      finished: m.finished === 1 || scored.has(m.id),
    })),
    goals: goals.results.map((g) => ({
      id: g.id, matchId: g.match_id, entryId: g.entry_id, memberId: g.member_id, ownGoal: g.own_goal === 1,
    })),
  };
}

/** 画面側が変更を検知できるよう、更新のたびに番号を進める */
export const bump = (db: D1Database, tournamentId: string) =>
  db.prepare('UPDATE tournaments SET revision = revision + 1 WHERE id = ?').bind(tournamentId);

/** 大会一覧に出す優勝チームを更新する。終了後に管理者が記録を直したときにも呼ぶ */
export async function refreshChampion(db: D1Database, tournamentId: string): Promise<void> {
  const detail = await loadDetail(db, tournamentId);
  if (!detail) return;
  const champion = detail.tournament.status === 'finished' ? championOf(detail) : null;
  await db.prepare('UPDATE tournaments SET champion = ? WHERE id = ? AND champion IS NOT ?')
    .bind(champion, tournamentId, champion).run();
}
