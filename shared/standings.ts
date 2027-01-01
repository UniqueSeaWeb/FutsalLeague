import type { Entry, Goal, Match, Member, TournamentDetail } from './types';

const WIN_POINTS = 3;
const DRAW_POINTS = 1;

export type Result = 'win' | 'draw' | 'loss';

export interface TeamStanding {
  rank: number | null;
  entry: Entry;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  /** 試合順の勝敗（星取表） */
  results: Result[];
  points: number;
  /** ポイント = 勝ち点 ÷ 試合数。未消化なら null */
  average: number | null;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
}

export interface ScorerStanding {
  rank: number;
  member: Member;
  entry: Entry;
  goals: number;
}

export function scoreOf(match: Match, goals: Goal[]): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const g of goals) {
    if (g.matchId !== match.id) continue;
    if (g.entryId === match.homeEntryId) home++;
    else if (g.entryId === match.awayEntryId) away++;
  }
  return { home, away };
}

/**
 * ポイント（勝ち点÷試合数）、得失点差の順で比較する。
 * 割り算の誤差で同率判定が狂わないよう、整数の掛け算で比べる。
 */
function compare(a: TeamStanding, b: TeamStanding): number {
  if (a.played === 0 || b.played === 0) return (a.played === 0 ? 1 : 0) - (b.played === 0 ? 1 : 0);
  return b.points * a.played - a.points * b.played || b.goalDiff - a.goalDiff;
}

type Detail = Pick<TournamentDetail, 'entries' | 'members' | 'matches' | 'goals'>;

/** 終了が確定した試合だけを集計したチーム順位 */
export function teamStandings({ entries, matches, goals }: Detail): TeamStanding[] {
  const rows = new Map<string, TeamStanding>(
    entries.map((entry) => [
      entry.id,
      {
        rank: null, entry, played: 0, won: 0, drawn: 0, lost: 0, results: [], points: 0,
        average: null, goalsFor: 0, goalsAgainst: 0, goalDiff: 0,
      },
    ]),
  );

  for (const match of [...matches].sort((a, b) => a.startMin - b.startMin)) {
    if (!match.finished) continue;
    const score = scoreOf(match, goals);
    const sides = [
      [match.homeEntryId, score.home, score.away],
      [match.awayEntryId, score.away, score.home],
    ] as const;
    for (const [id, scored, conceded] of sides) {
      const row = rows.get(id);
      if (!row) continue;
      row.played++;
      row.goalsFor += scored;
      row.goalsAgainst += conceded;
      row.goalDiff += scored - conceded;
      if (scored > conceded) { row.won++; row.points += WIN_POINTS; row.results.push('win'); }
      else if (scored === conceded) { row.drawn++; row.points += DRAW_POINTS; row.results.push('draw'); }
      else { row.lost++; row.results.push('loss'); }
    }
  }

  const sorted = [...rows.values()].sort(compare);
  sorted.forEach((row, i) => {
    if (row.played === 0) return;
    row.average = row.points / row.played;
    const prev = sorted[i - 1];
    row.rank = prev && compare(prev, row) === 0 ? prev.rank : i + 1;
  });
  return sorted;
}

/** 終了が確定した試合だけを集計した個人得点ランキング（オウンゴールは含めない） */
export function scorerStandings({ entries, members, matches, goals }: Detail): ScorerStanding[] {
  const finished = new Set(matches.filter((m) => m.finished).map((m) => m.id));
  const counts = new Map<string, number>();
  for (const g of goals) {
    if (g.ownGoal || !g.memberId || !finished.has(g.matchId)) continue;
    counts.set(g.memberId, (counts.get(g.memberId) ?? 0) + 1);
  }
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const rows = members
    .filter((m) => counts.has(m.id) && entryById.has(m.entryId))
    .map((member) => ({
      rank: 0, member, entry: entryById.get(member.entryId)!, goals: counts.get(member.id)!,
    }))
    .sort((a, b) => b.goals - a.goals);
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    row.rank = prev && prev.goals === row.goals ? prev.rank : i + 1;
  });
  return rows;
}

/** 優勝チーム名。同率首位は「、」でつなぐ */
export function championOf(detail: Detail): string | null {
  return teamStandings(detail).filter((r) => r.rank === 1).map((r) => r.entry.name).join('、') || null;
}
