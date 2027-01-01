import { expect, it } from 'vitest';
import type { Goal, Match } from './types';
import { championOf, scorerStandings, teamStandings } from './standings';
import { fiscalYear, isPast } from './date';

const entries = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), withdrawn: false }));
const members = [{ id: 'm1', entryId: 'a', name: '佐藤' }, { id: 'm2', entryId: 'b', name: '鈴木' }];
let seq = 0;
function game(home: string, away: string, h: number, a: number, finished = true): { match: Match; goals: Goal[] } {
  const id = `x${seq++}`;
  const goal = (entryId: string, memberId: string | null): Goal =>
    ({ id: `g${seq++}`, matchId: id, entryId, memberId, ownGoal: false });
  return {
    match: { id, court: 1, startMin: 0, durationMin: 10, homeEntryId: home, awayEntryId: away, finished },
    goals: [
      ...Array.from({ length: h }, () => goal(home, home === 'a' ? 'm1' : null)),
      ...Array.from({ length: a }, () => goal(away, away === 'b' ? 'm2' : null)),
    ],
  };
}
const detail = (...games: ReturnType<typeof game>[]) => ({
  entries, members, matches: games.map((g) => g.match), goals: games.flatMap((g) => g.goals),
});

it('勝ち点÷試合数で並べ、試合数が少なくても不利にならない', () => {
  // a: 1勝（3.00） / b: 2勝1敗（2.00） / c, d: 1敗ずつ以上
  const rows = teamStandings(detail(game('a', 'b', 1, 0), game('b', 'c', 1, 0), game('b', 'd', 3, 0)));
  expect(rows.map((r) => [r.entry.id, r.rank, r.average])).toEqual([
    ['a', 1, 3], ['b', 2, 2], ['c', 3, 0], ['d', 4, 0],
  ]);
});

it('同ポイントは得失点差、それも同じなら同順位', () => {
  const rows = teamStandings(detail(game('a', 'b', 2, 0), game('c', 'd', 2, 0)));
  expect(rows.map((r) => r.rank)).toEqual([1, 1, 3, 3]);
  expect(championOf(detail(game('a', 'b', 2, 0), game('c', 'd', 2, 0)))).toBe('A、C');
});

it('未確定の試合は集計せず、未消化チームは順位なし', () => {
  const rows = teamStandings(detail(game('a', 'b', 2, 0), game('c', 'd', 2, 0, false)));
  expect(rows.slice(2).every((r) => r.rank === null && r.played === 0)).toBe(true);
});

it('個人ランキングはオウンゴールを除く', () => {
  const d = detail(game('a', 'b', 2, 1));
  d.goals[0] = { ...d.goals[0]!, ownGoal: true, memberId: null };
  expect(scorerStandings(d).map((r) => [r.member.name, r.goals, r.rank])).toEqual([['佐藤', 1, 1], ['鈴木', 1, 1]]);
});

it('終了予定を過ぎたかを、開催日と時刻で判断する', () => {
  const at = (day: number, h: number, m: number) => new Date(2026, 6, day, h, m);
  expect(isPast('2026-07-31', 19 * 60 + 21, at(31, 19, 20))).toBe(false);
  expect(isPast('2026-07-31', 19 * 60 + 21, at(31, 19, 21))).toBe(true);
  expect(isPast('2026-07-31', 19 * 60 + 21, at(30, 23, 0))).toBe(false);
  // 開催日が未定なら今日とみなす
  expect(isPast('', 19 * 60 + 21, at(31, 19, 20))).toBe(false);
  expect(isPast('', 19 * 60 + 21, at(31, 19, 21))).toBe(true);
  expect(fiscalYear('')).toBeNull();
});

it('年度は4月始まり', () => {
  expect([fiscalYear('2026-03-31'), fiscalYear('2026-04-01'), fiscalYear('2027-01-10')]).toEqual([2025, 2026, 2026]);
});
