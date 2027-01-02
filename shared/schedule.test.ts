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

/** 対戦表から数え直した、連戦の回数と、続けて出る試合の最大 */
function countRuns(p: Plan, ids: string[]) {
  const starts = [...new Set(p.matches.map((m) => m.startMin))].sort((a, b) => a - b);
  let [backToBack, longest] = [0, 0];
  for (const id of ids) {
    let run = 0;
    for (const s of starts) {
      run = p.matches.some((m) => m.startMin === s && (m.homeEntryId === id || m.awayEntryId === id)) ? run + 1 : 0;
      if (run > 1) backToBack++;
      longest = Math.max(longest, run);
    }
  }
  return { backToBack, longest };
}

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
        // 再戦は、総当たりを終えてから入れる
        if (new Set(pairs).size < pairs.length) expect(new Set(pairs).size).toBe((n * (n - 1)) / 2);
      }
    }
  }, 30_000); // 約50通りを計算するので、混み合う環境でも時間切れにしない

  it('自動では、終了時間の間際まで試合を入れ、同じ相手と続けて当てない', () => {
    for (let n = 3; n <= 14; n++) {
      for (const [courts, endMin, matchMinutes] of [[3, 690], [3, 690, 10], [2, 780], [1, 660], [3, 690, 15]] as const) {
        const p = plan({ entryIds: teams(n), startMin: 540, endMin, courts, matchMinutes });
        expect(endMin - p.endMin).toBeLessThanOrEqual(8);
        const slots = [...Map.groupBy(p.matches, (m) => m.startMin).values()].map((slot) => slot.map((m) => [m.homeEntryId, m.awayEntryId].sort().join()));
        expect(slots.filter((slot, i) => slot.some((pair) => slots[i + 1]?.includes(pair)))).toEqual([]);
      }
    }
  }, 30_000);

  it('試合時間を決めていて総当たりで時間が余れば、対戦の少ない相手から再戦を入れる', () => {
    const o = { entryIds: teams(6), startMin: 1155, endMin: 1305, courts: 3, matchMinutes: 10, intervalMinutes: 5 };
    const p = plan(o);
    assertValid(p, o);
    expect(p.endMin).toBe(1300);
    const times = [...Map.groupBy(p.matches, (m) => [m.homeEntryId, m.awayEntryId].sort().join()).values()].map((m) => m.length);
    expect([times.length, Math.min(...times), Math.max(...times)]).toEqual([15, 1, 2]);
  });

  it('時間が十分なら総当たりになる', () => {
    const p = plan({ entryIds: teams(6), startMin: 540, endMin: 690, courts: 3 });
    expect([p.minGames, p.maxGames]).toEqual([5, 5]);
    expect(p.matches).toHaveLength(15);
  });

  it('時間に余裕がなければ、全チームが同時に試合して最短の枠数で総当たりを組む', () => {
    for (const n of [4, 6, 8, 10]) {
      const p = plan({ entryIds: teams(n), startMin: 540, endMin: 540 + (n - 1) * 10, courts: n / 2, matchMinutes: 8, intervalMinutes: 2, gamesPerTeam: n - 1 });
      expect(new Set(p.matches.map((m) => m.startMin)).size).toBe(n - 1);
    }
  });

  const perSlot = (p: Plan) => [...Map.groupBy(p.matches, (m) => m.startMin).values()].map((slot) => slot.length);

  it('自動では、試合数に1の差が出ても全コートを使い切る', () => {
    for (const [n, courts, endMin] of [[10, 3, 690], [11, 3, 690], [12, 3, 690], [14, 3, 660], [10, 2, 720], [14, 4, 720]] as const) {
      const p = plan({ entryIds: teams(n), startMin: 540, endMin, courts });
      expect(perSlot(p).every((count) => count === courts)).toBe(true);
    }
  });

  it('自動では、どのチームも3試合続けて出ない', () => {
    for (let n = 3; n <= 14; n++) {
      for (let courts = 1; courts <= 4; courts++) {
        const p = plan({ entryIds: teams(n), startMin: 540, endMin: 690, courts });
        expect(countRuns(p, teams(n))).toEqual({ backToBack: p.backToBack, longest: p.longestRun });
        expect(p.longestRun).toBeLessThanOrEqual(2);
      }
    }
  }, 30_000); // 約50通りを計算するので、混み合う環境でも時間切れにしない

  it('チームが十分に多ければ、全コートを使っても連戦を作らない', () => {
    for (const [n, courts] of [[6, 1], [11, 2], [12, 2]] as const) {
      expect(plan({ entryIds: teams(n), startMin: 540, endMin: 720, courts }).backToBack).toBe(0);
    }
  });

  it('組み直しでは、直前まで試合をしていたチームを最初の枠に入れない', () => {
    const history = [
      { homeEntryId: 't0', awayEntryId: 't1', startMin: 588, durationMin: 10 },
      { homeEntryId: 't2', awayEntryId: 't3', startMin: 588, durationMin: 10 },
    ];
    for (let seed = 1; seed <= 5; seed++) {
      const p = plan({ entryIds: teams(10), history, startMin: 600, endMin: 720, courts: 2, gamesPerTeam: 3, seed });
      const first = p.matches.filter((m) => m.startMin === 600).flatMap((m) => [m.homeEntryId, m.awayEntryId]);
      expect(first.filter((id) => ['t0', 't1', 't2', 't3'].includes(id))).toEqual([]);
    }
  });

  it('管理者が指定した試合時間・インターバル・試合数を守る', () => {
    const p = plan({
      entryIds: teams(10), startMin: 540, endMin: 720, courts: 2, matchMinutes: 7, intervalMinutes: 3, gamesPerTeam: 3,
    });
    expect([p.matchMinutes, p.intervalMinutes]).toEqual([7, 3]);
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
