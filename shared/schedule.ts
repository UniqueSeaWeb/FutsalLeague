/**
 * 対戦表の自動作成。
 *
 * 1. 1チームあたりの試合数を決め、対戦の組み合わせを作る
 * 2. 同じチームが同時刻に重ならず、できるだけ連戦にならないよう枠に割り当てる
 * 3. 開始〜終了時間に収まる試合時間とインターバルを1分単位で決める
 */
import type { MatchInput } from './types';

export const MIN_MATCH = 3;
/** 自動で決めるときの範囲 */
const AUTO_MATCH_MAX = 20;
const AUTO_MATCH_MIN = 5;
const AUTO_INTERVAL_MAX = 5;
/** 試合数を増やすか試合時間を延ばすかの判断基準。長い方から順に満たせるか試す */
const PREFERRED_MATCH = [10, 8, 6, AUTO_MATCH_MIN];
const ATTEMPTS = 40;

export interface PlanOptions {
  entryIds: string[];
  /** すでに実施した（残す）試合の対戦相手 */
  history?: { homeEntryId: string; awayEntryId: string }[];
  startMin: number;
  endMin: number;
  courts: number;
  /** 未指定なら自動 */
  matchMinutes?: number | undefined;
  intervalMinutes?: number | undefined;
  /** 残す試合も含めた1チームあたりの試合数。未指定なら自動 */
  gamesPerTeam?: number | undefined;
  /** 変えると別の組み合わせになる */
  seed?: number;
}

export interface Plan {
  matchMinutes: number;
  intervalMinutes: number;
  gamesPerTeam: number;
  matches: MatchInput[];
  endMin: number;
  /** 休みなしの連戦が発生する回数（全チーム合計） */
  backToBack: number;
  /** チームごとの試合数（残す試合も含む）の最小と最大 */
  minGames: number;
  maxGames: number;
}

export type PlanResult = { ok: true; plan: Plan } | { ok: false; reason: string };

type Pair = [number, number];
type Rng = () => number;

/** 同じ seed なら同じ結果になる乱数（mulberry32） */
function createRng(seed: number): Rng {
  let a = (seed * 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 各チームの不足試合数を埋める組み合わせを作る。対戦済みの相手はできるだけ避ける */
function buildPairs(played: number[], metBefore: number[][], games: number, rng: Rng) {
  const n = played.length;
  const need = played.map((p) => Math.max(0, games - p));
  const met = metBefore.map((row) => [...row]);
  const pairs: Pair[] = [];
  let deficit = 0;
  let repeats = 0;

  for (;;) {
    const order = need.map((_, i) => ({ i, r: rng() })).filter(({ i }) => need[i]! > 0);
    if (order.length === 0) break;
    order.sort((a, b) => need[b.i]! - need[a.i]! || a.r - b.r);
    const a = order[0]!.i;
    const rest = order.slice(1).sort(
      (x, y) => met[a]![x.i]! - met[a]![y.i]! || need[y.i]! - need[x.i]! || x.r - y.r,
    );
    const b = rest[0]?.i;
    if (b === undefined) {
      deficit += need[a]!;
      need[a] = 0;
      continue;
    }
    const leastMet = Math.min(...met[a]!.filter((_, i) => i !== a));
    if (met[a]![b]! > leastMet) repeats++;
    met[a]![b]!++;
    met[b]![a]!++;
    need[a]!--;
    need[b]!--;
    pairs.push([a, b]);
  }

  // 全チームが対戦でつながっていないと、順位を比べる根拠が弱くなる
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const t = stack.pop()!;
    for (let i = 0; i < n; i++) {
      if (met[t]![i]! > 0 && !seen.has(i)) { seen.add(i); stack.push(i); }
    }
  }
  return { pairs, deficit, repeats, isolated: n - seen.size };
}

/** 組み合わせを時間枠に割り当てる */
function assignSlots(pairs: Pair[], n: number, courts: number, rng: Rng): Pair[][] {
  const remaining = [...pairs];
  const last = new Array<number>(n).fill(-3);
  const left = new Array<number>(n).fill(0);
  for (const [a, b] of pairs) { left[a]!++; left[b]!++; }
  const slots: Pair[][] = [];

  while (remaining.length) {
    const t = slots.length;
    const slot: Pair[] = [];
    const busy = new Set<number>();
    const slotsLeft = Math.ceil(remaining.length / courts);
    const weight = (team: number) => {
      const rest = Math.min(t - last[team]!, 5);
      return rest * 3 - (rest === 1 ? 20 : 0) + left[team]! * 2 + (left[team]! >= slotsLeft ? 50 : 0);
    };
    while (slot.length < courts) {
      let best = -1;
      let bestScore = -Infinity;
      remaining.forEach(([a, b], i) => {
        if (busy.has(a) || busy.has(b)) return;
        const score = weight(a) + weight(b) + rng() * 4;
        if (score > bestScore) { bestScore = score; best = i; }
      });
      if (best < 0) break;
      const [pair] = remaining.splice(best, 1) as [Pair];
      slot.push(pair);
      busy.add(pair[0]).add(pair[1]);
    }
    for (const team of busy) { last[team] = t; left[team]!--; }
    slots.push(slot);
  }
  return slots;
}

/** 全コートを同時に使い切る総当たり（円盤方式） */
function circleRounds(n: number, games: number): Pair[][] {
  const size = n + (n % 2);
  const ring = Array.from({ length: size }, (_, i) => i);
  const rounds: Pair[][] = [];
  for (let r = 0; r < (n % 2 ? n : games); r++) {
    const round: Pair[] = [];
    for (let i = 0; i < size / 2; i++) {
      const a = ring[i]!;
      const b = ring[size - 1 - i]!;
      if (a < n && b < n) round.push([a, b]);
    }
    rounds.push(round);
    ring.splice(1, 0, ring.pop()!);
  }
  return rounds;
}

function countBackToBack(slots: Pair[][]): number {
  let count = 0;
  for (let t = 1; t < slots.length; t++) {
    const prev = new Set(slots[t - 1]!.flat());
    count += slots[t]!.flat().filter((team) => prev.has(team)).length;
  }
  return count;
}

interface Draw { slots: Pair[][]; backToBack: number; deficit: number }

/** 何通りか試して最もよい割り当てを選ぶ */
function draw(played: number[], met: number[][], games: number, courts: number, seed: number): Draw | null {
  const n = played.length;
  let best: Draw | null = null;
  let bestKey: number[] = [];
  const consider = (slots: Pair[][], deficit: number, repeats: number, isolated: number) => {
    const backToBack = countBackToBack(slots);
    const key = [deficit, repeats, isolated, slots.length, backToBack];
    const diff = key.findIndex((v, i) => v !== bestKey[i]);
    if (!best || (diff >= 0 && key[diff]! < bestKey[diff]!)) {
      best = { slots, backToBack, deficit };
      bestKey = key;
    }
  };

  const fresh = played.every((p) => p === 0);
  if (fresh && courts >= Math.floor(n / 2) && games <= n - 1 && (n % 2 === 0 || games === n - 1)) {
    const rng = createRng(seed);
    const label = Array.from({ length: n }, (_, i) => i)
      .map((i) => ({ i, r: rng() })).sort((a, b) => a.r - b.r).map(({ i }) => i);
    const rounds = circleRounds(n, games).map((round) => round.map(([a, b]): Pair => [label[a]!, label[b]!]));
    consider(rounds, 0, 0, games === 1 && n > 2 ? 1 : 0);
  }
  for (let i = 0; i < ATTEMPTS; i++) {
    const rng = createRng(seed * 1000 + games * 100 + i + 1);
    const { pairs, deficit, repeats, isolated } = buildPairs(played, met, games, rng);
    if (pairs.length === 0) return null;
    consider(assignSlots(pairs, n, courts, rng), deficit, repeats, isolated);
  }
  return best;
}

/** 枠数と持ち時間から、試合時間とインターバルを1分単位で決める */
export function fitTiming(
  slots: number, totalMin: number, matchMinutes?: number, intervalMinutes?: number,
): { match: number; interval: number } | null {
  const fits = (m: number, i: number) => slots * m + (slots - 1) * i <= totalMin;
  const growInterval = (m: number, from: number) => {
    let i = from;
    while (i < AUTO_INTERVAL_MAX && fits(m, i + 1)) i++;
    return i;
  };
  if (matchMinutes !== undefined) {
    if (intervalMinutes !== undefined) {
      return fits(matchMinutes, intervalMinutes) ? { match: matchMinutes, interval: intervalMinutes } : null;
    }
    return fits(matchMinutes, 0) ? { match: matchMinutes, interval: growInterval(matchMinutes, 0) } : null;
  }
  for (let m = AUTO_MATCH_MAX; m >= MIN_MATCH; m--) {
    const interval = intervalMinutes ?? (m >= 10 ? 3 : 2);
    if (fits(m, interval)) {
      return { match: m, interval: intervalMinutes ?? growInterval(m, interval) };
    }
  }
  return null;
}

export function createPlan(options: PlanOptions): PlanResult {
  const { entryIds, history = [], startMin, endMin, courts, matchMinutes, intervalMinutes, seed = 1 } = options;
  const n = entryIds.length;
  if (n < 2) return { ok: false, reason: '参加チームを2チーム以上登録してください。' };
  if (endMin <= startMin) return { ok: false, reason: '終了時間は開始時間より後にしてください。' };
  const totalMin = endMin - startMin;

  const index = new Map(entryIds.map((id, i) => [id, i]));
  const played = new Array<number>(n).fill(0);
  const met = entryIds.map(() => new Array<number>(n).fill(0));
  for (const h of history) {
    const a = index.get(h.homeEntryId);
    const b = index.get(h.awayEntryId);
    if (a !== undefined) played[a]!++;
    if (b !== undefined) played[b]!++;
    if (a !== undefined && b !== undefined) { met[a]![b]!++; met[b]![a]!++; }
  }

  const build = (games: number, minMatch: number): Plan | null => {
    const result = draw(played, met, games, courts, seed);
    if (!result) return null;
    const timing = fitTiming(result.slots.length, totalMin, matchMinutes, intervalMinutes);
    if (!timing || timing.match < minMatch) return null;
    const step = timing.match + timing.interval;
    const totals = [...played];
    const matches = result.slots.flatMap((slot, t) =>
      slot.map(([a, b], court) => {
        totals[a]!++;
        totals[b]!++;
        return {
          court: court + 1,
          startMin: startMin + t * step,
          durationMin: timing.match,
          homeEntryId: entryIds[a]!,
          awayEntryId: entryIds[b]!,
        };
      }),
    );
    return {
      matchMinutes: timing.match,
      intervalMinutes: timing.interval,
      gamesPerTeam: games,
      matches,
      endMin: startMin + (result.slots.length - 1) * step + timing.match,
      backToBack: result.backToBack,
      minGames: Math.min(...totals),
      maxGames: Math.max(...totals),
    };
  };

  const tooShort = {
    ok: false,
    reason: '時間内に収まりません。終了時間を延ばすか、コート数・試合時間・試合数を見直してください。',
  } as const;

  if (options.gamesPerTeam !== undefined) {
    if (played.every((p) => p >= options.gamesPerTeam!)) {
      return { ok: false, reason: '全チームがすでに指定の試合数を終えています。試合数を増やしてください。' };
    }
    const plan = build(options.gamesPerTeam, matchMinutes ?? MIN_MATCH);
    return plan ? { ok: true, plan } : tooShort;
  }

  // 自動: 総当たりから減らしていき、十分な試合時間を取れる最大の試合数を選ぶ
  const maxGames = Math.max(n - 1, Math.min(...played) + 1);
  const thresholds = matchMinutes === undefined ? PREFERRED_MATCH : [matchMinutes];
  for (const even of [true, false]) {
    const plans = new Map<number, Plan | null>();
    for (const threshold of thresholds) {
      for (let games = maxGames; games >= 1; games--) {
        const totalNeed = played.reduce((sum, p) => sum + Math.max(0, games - p), 0);
        // 合計が奇数だと1チームだけ試合数が少なくなるので、なるべく避ける
        if (totalNeed === 0 || (totalNeed % 2 === 0) !== even) continue;
        // 短い試合で本数を増やすのは、1チーム3試合を確保するため
        if (threshold !== thresholds.at(-1) && games < Math.min(3, n - 1)) break;
        if (!plans.has(games)) plans.set(games, build(games, matchMinutes ?? MIN_MATCH));
        const plan = plans.get(games);
        if (plan && plan.matchMinutes >= threshold) return { ok: true, plan };
      }
    }
  }
  return tooShort;
}

interface Timed extends MatchInput { id: string }

/** 同時刻に同じチームやコートが重なっている試合を探す。キーは試合ID */
export function findConflicts(matches: Timed[]): Map<string, { team: boolean; court: boolean }> {
  const found = new Map<string, { team: boolean; court: boolean }>();
  const mark = (id: string, kind: 'team' | 'court') => {
    const c = found.get(id) ?? { team: false, court: false };
    c[kind] = true;
    found.set(id, c);
  };
  for (let i = 0; i < matches.length; i++) {
    for (let j = i + 1; j < matches.length; j++) {
      const a = matches[i]!;
      const b = matches[j]!;
      if (a.startMin >= b.startMin + b.durationMin || b.startMin >= a.startMin + a.durationMin) continue;
      if (a.court === b.court) { mark(a.id, 'court'); mark(b.id, 'court'); }
      const teams = [a.homeEntryId, a.awayEntryId];
      if (teams.includes(b.homeEntryId) || teams.includes(b.awayEntryId)) { mark(a.id, 'team'); mark(b.id, 'team'); }
    }
  }
  return found;
}
