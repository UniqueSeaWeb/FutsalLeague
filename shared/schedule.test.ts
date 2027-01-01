import { describe, expect, it } from 'vitest';
import { createPlan, findConflicts, fitTiming, type Plan, type PlanOptions } from './schedule';

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
const plan = (o: PlanOptions): Plan => {
  const r = createPlan(o);
  if (!r.ok) throw new Error(r.reason);
  return r.plan;
};
const countGames = (p: Plan, ids: string[]) =>
  ids.map((id) => p.matches.filter((m) => m.homeEntryId === id || m.awayEntryId === id).length);

function assertValid(p: Plan, o: PlanOptions) {
  expect(findConflicts(p.matches.map((m, i) => ({ ...m, id: String(i) }))).size).toBe(0);
  for (const m of p.matches) {
    expect(m.homeEntryId).not.toBe(m.awayEntryId);
    expect(m.court).toBeLessThanOrEqual(o.courts);
    expect(m.startMin).toBeGreaterThanOrEqual(o.startMin);
    expect(m.startMin + m.durationMin).toBeLessThanOrEqual(o.endMin);
    expect(Number.isInteger(m.startMin)).toBe(true);
  }
}

describe('createPlan', () => {
  it('2〜14チーム・1〜4コートで、重複なく時間内に収まり、試合数の差が1以内になる', () => {
    for (let n = 2; n <= 14; n++) {
      for (let courts = 1; courts <= 4; courts++) {
        const o = { entryIds: teams(n), startMin: 540, endMin: 720, courts };
        const p = plan(o);
        assertValid(p, o);
        const games = countGames(p, o.entryIds);
        expect(Math.max(...games) - Math.min(...games)).toBeLessThanOrEqual(1);
        const pairs = p.matches.map((m) => [m.homeEntryId, m.awayEntryId].sort().join());
        expect(new Set(pairs).size).toBe(pairs.length);
      }
    }
  });

  it('時間が十分なら総当たりになる', () => {
    const p = plan({ entryIds: teams(6), startMin: 540, endMin: 780, courts: 2 });
    expect(p.gamesPerTeam).toBe(5);
    expect(p.matches).toHaveLength(15);
  });

  it('全チームが同時に試合できるときは最短の枠数で総当たりを組む', () => {
    for (const n of [4, 6, 8, 10]) {
      const p = plan({ entryIds: teams(n), startMin: 540, endMin: 900, courts: n / 2, gamesPerTeam: n - 1 });
      expect(new Set(p.matches.map((m) => m.startMin)).size).toBe(n - 1);
    }
  });

  it('管理者が指定した試合時間・インターバル・試合数を守る', () => {
    const p = plan({
      entryIds: teams(10), startMin: 540, endMin: 720, courts: 2, matchMinutes: 7, intervalMinutes: 3, gamesPerTeam: 3,
    });
    expect([p.matchMinutes, p.intervalMinutes, p.gamesPerTeam]).toEqual([7, 3, 3]);
    expect(countGames(p, teams(10)).every((g) => g === 3)).toBe(true);
  });

  it('組み直しでは実施済みの試合を考慮し、再戦を避けて試合数をそろえる', () => {
    const ids = teams(7); // t6 は当日参加
    const history = [
      { homeEntryId: 't0', awayEntryId: 't1' },
      { homeEntryId: 't2', awayEntryId: 't3' },
      { homeEntryId: 't4', awayEntryId: 'gone' }, // 途中棄権したチーム
    ];
    const o = { entryIds: ids, history, startMin: 600, endMin: 760, courts: 2, gamesPerTeam: 4 };
    const p = plan(o);
    assertValid(p, o);
    const pairs = p.matches.map((m) => [m.homeEntryId, m.awayEntryId].sort().join());
    expect(pairs).not.toContain('t0,t1');
    expect(pairs).not.toContain('t2,t3');
    expect(p.maxGames - p.minGames).toBeLessThanOrEqual(1);
  });

  it('seed を変えると別の組み合わせになり、同じなら同じ結果になる', () => {
    const o = { entryIds: teams(10), startMin: 540, endMin: 720, courts: 2 };
    expect(plan({ ...o, seed: 1 })).toEqual(plan({ ...o, seed: 1 }));
    expect(plan({ ...o, seed: 1 }).matches).not.toEqual(plan({ ...o, seed: 2 }).matches);
  });

  it('無理な条件では理由を返す', () => {
    expect(createPlan({ entryIds: teams(1), startMin: 540, endMin: 720, courts: 1 }).ok).toBe(false);
    expect(createPlan({ entryIds: teams(4), startMin: 540, endMin: 540, courts: 1 }).ok).toBe(false);
    expect(createPlan({ entryIds: teams(10), startMin: 540, endMin: 560, courts: 1, gamesPerTeam: 9 }).ok).toBe(false);
  });
});

it('fitTiming は最後のインターバルを数えず1分単位で収める', () => {
  expect(fitTiming(3, 30, 8, 3)).toEqual({ match: 8, interval: 3 });
  expect(fitTiming(3, 29, 8, 3)).toBeNull();
  expect(fitTiming(10, 127)).toEqual({ match: 10, interval: 3 });
});
