/**
 * 対戦表の自動作成。
 *
 * 1. 持ち時間から、終了時間いっぱいまで試合が入る枠の数を1分単位で決める
 * 2. 全コートが埋まるように試合の合計を決め、対戦の組み合わせを作る（チームの試合数の差は1まで。
 *    総当たりでも時間が余るときは、対戦の少ない相手から順に再戦を入れる）
 * 3. 試合を入れ替えて、続けて出る試合を2つまでに抑え、連戦を減らす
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
/** 1チームが続けて出てよい試合の数 */
const RUN_MAX = 2;
/** 試合を入れ替えるとき、試す組み合わせの数と、1回に試す入れ替えの数 */
const ARRANGE_DRAWS = 4;
const ARRANGE_STEPS = 8000;

export interface PlanOptions {
  entryIds: string[];
  /** すでに実施した（残す）試合の対戦相手 */
  history?: { homeEntryId: string; awayEntryId: string; startMin?: number; durationMin?: number }[];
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
  matches: MatchInput[];
  endMin: number;
  /** 休みなしの連戦が発生する回数（全チーム合計） */
  backToBack: number;
  /** 1チームが続けて出る試合の最大。連戦がなければ1 */
  longestRun: number;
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

/** 各チームがあと何試合するか（need）を満たす組み合わせを作る。対戦済みの相手はできるだけ避ける */
function buildPairs(needed: number[], metBefore: number[][], rng: Rng) {
  const n = needed.length;
  const need = [...needed];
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

/** 連戦の回数。resting は、最初の枠の直前まで試合をしているチーム */
function countBackToBack(slots: Pair[][], resting: Set<number>): number {
  let count = 0;
  let prev = resting;
  for (const slot of slots) {
    const teams = slot.flat();
    count += teams.filter((team) => prev.has(team)).length;
    prev = new Set(teams);
  }
  return count;
}

/** 1チームが続けて出る試合の最大。連戦がなければ1 */
function longestRun(slots: Pair[][], resting: Set<number>): number {
  let run = new Map([...resting].map((team) => [team, 1]));
  let longest = 1;
  for (const slot of slots) {
    run = new Map(slot.flat().map((team) => [team, (run.get(team) ?? 0) + 1]));
    longest = Math.max(longest, ...run.values());
  }
  return longest;
}

/** となり合う2つの枠で、同じ対戦が続く数 */
const countEchoes = (slot: Pair[] = [], next: Pair[] = []) =>
  slot.filter(([a, b]) => next.some((pair) => pair.includes(a) && pair.includes(b))).length;

/** 小さいほどよい値を、前から順に比べる */
const compare = (a: number[], b: number[]) => {
  const at = a.findIndex((v, i) => v !== b[i]);
  return at < 0 ? 0 : a[at]! - b[at]!;
};

/** 何通りか組み合わせを作り、試合数の過不足と再戦が最も少ないものを、枠に仮に割り当てて返す */
function draw(needOf: (rng: Rng) => number[], met: number[][], courts: number, seed: number): Pair[][][] {
  const n = met.length;
  const found: { slots: Pair[][]; key: number[] }[] = [];
  const add = (slots: Pair[][], ...key: number[]) => found.push({ slots, key });

  const need = needOf(createRng(seed));
  const games = need[0]!;
  const fresh = met.every((row) => row.every((v) => v === 0)) && need.every((v) => v === games);
  if (fresh && courts >= Math.floor(n / 2) && games <= n - 1 && (n % 2 === 0 || games === n - 1)) {
    const rng = createRng(seed);
    const label = Array.from({ length: n }, (_, i) => i)
      .map((i) => ({ i, r: rng() })).sort((a, b) => a.r - b.r).map(({ i }) => i);
    add(circleRounds(n, games).map((round) => round.map(([a, b]): Pair => [label[a]!, label[b]!])), 0, 0, games === 1 && n > 2 ? 1 : 0);
  }
  for (let i = 0; i < ATTEMPTS; i++) {
    const rng = createRng(seed * 1000 + i + 1);
    const { pairs, deficit, repeats, isolated } = buildPairs(needOf(rng), met, rng);
    if (pairs.length > 0) add(assignSlots(pairs, n, courts, rng), deficit, repeats, isolated);
  }
  found.sort((a, b) => compare([...a.key, a.slots.length], [...b.key, b.slots.length]));
  return found.filter(({ key }) => compare(key, found[0]!.key) === 0).slice(0, ARRANGE_DRAWS).map((f) => f.slots);
}

/**
 * size 個の枠の中で試合の移動と入れ替えをくり返し、連戦と、同じ相手と続けて当たる試合を減らす（焼きなまし法）。
 * 同じチームが同時刻に重なったまま直せなければ null
 */
function rearrange(from: Pair[][], n: number, courts: number, size: number, resting: Set<number>, rng: Rng): Pair[][] | null {
  const slots: Pair[][] = Array.from({ length: size }, () => []);
  from.slice(0, size).forEach((slot, t) => slots[t]!.push(...slot));
  // はみ出した試合は、重なりを気にせず空いているコートに置き、あとの入れ替えで直す
  for (const pair of from.slice(size).flat()) slots.find((slot) => slot.length < courts)?.push(pair);
  const plays = Array.from({ length: n }, () => new Uint8Array(size));
  slots.forEach((slot, t) => slot.flat().forEach((team) => { plays[team]![t]!++; }));
  /** 1チームの無理の大きさ。同時刻の重なり、3連戦、連戦、同じチームへの偏りの順に重い */
  const strain = (team: number) => {
    const row = plays[team]!;
    let [count, long, clash] = [0, 0, 0];
    let run = resting.has(team) ? 1 : 0;
    for (let t = 0; t < size; t++) {
      if (!row[t]) { run = 0; continue; }
      if (row[t]! > 1) clash += row[t]! - 1;
      if (run > 0) count++;
      if (run >= RUN_MAX) long++;
      run++;
    }
    return clash * 240 + long * 30 + count * 6 + count * count * 0.5;
  };
  // 誰も試合をしない枠は作らない
  const empty = (t: number) => (slots[t]!.length === 0 ? 60 : 0);
  // 再戦は、続けて当たらないように離す
  const echo = (...at: number[]) => [...new Set(at.flatMap((t) => [t - 1, t]))].reduce((sum, t) => sum + countEchoes(slots[t], slots[t + 1]) * 24, 0);
  const pick = (max: number) => Math.floor(rng() * max);
  const shift = ([a, b]: Pair, t: number, by: 1 | -1) => { plays[a]![t]! += by; plays[b]![t]! += by; };

  let cost = slots.reduce((sum, _, t) => sum + empty(t), 0) + echo(...slots.keys());
  for (let team = 0; team < n; team++) cost += strain(team);
  let best = slots.map((slot) => [...slot]);
  let bestCost = cost;
  for (let i = 0; i < ARRANGE_STEPS && bestCost > 0; i++) {
    const [s, t] = [pick(size), pick(size)];
    if (s === t || slots[s]!.length === 0) continue;
    const x = pick(slots[s]!.length);
    const y = pick(courts); // 空いているコートなら移動、試合があれば入れ替え
    const moved = slots[s]![x]!;
    const other = slots[t]![y];
    const teams = [...new Set(other ? [...moved, ...other] : moved)];
    const swap = (back: boolean) => {
      const by = back ? -1 : 1;
      shift(moved, t, by);
      shift(moved, s, -by as 1 | -1);
      if (other) {
        shift(other, s, by);
        shift(other, t, -by as 1 | -1);
        slots[s]![x] = back ? moved : other;
        slots[t]![y] = back ? other : moved;
      } else if (back) {
        slots[t]!.pop();
        slots[s]!.splice(x, 0, moved);
      } else {
        slots[s]!.splice(x, 1);
        slots[t]!.push(moved);
      }
    };
    const total = () => teams.reduce((sum, team) => sum + strain(team), empty(s) + empty(t) + echo(s, t));
    const before = total();
    swap(false);
    const change = total() - before;
    const heat = 10 * (1 - i / ARRANGE_STEPS) + 0.1;
    if (change > 0 && rng() >= Math.exp(-change / heat)) { swap(true); continue; }
    cost += change;
    if (cost < bestCost - 1e-6) { bestCost = cost; best = slots.map((slot) => [...slot]); }
  }
  const clash = best.some((slot) => new Set(slot.flat()).size < slot.length * 2);
  return clash ? null : best.filter((slot) => slot.length > 0);
}

interface Layout { slots: Pair[][]; backToBack: number; longestRun: number; echoes: number }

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
  const resting = new Set<number>(); // 残す試合が終わってから、1試合分も休めないチーム
  for (const h of history) {
    const a = index.get(h.homeEntryId);
    const b = index.get(h.awayEntryId);
    if (h.startMin !== undefined && h.durationMin !== undefined && startMin - (h.startMin + h.durationMin) < h.durationMin) {
      for (const team of [a, b]) if (team !== undefined) resting.add(team);
    }
    if (a !== undefined) played[a]!++;
    if (b !== undefined) played[b]!++;
    if (a !== undefined && b !== undefined) { met[a]![b]!++; met[b]![a]!++; }
  }

  const perSlot = Math.min(courts, Math.floor(n / 2)); // 同じ時刻にできる試合の数
  const tooShort = {
    ok: false,
    reason: '時間内に収まりません。終了時間を延ばすか、コート数・試合時間・試合数を見直してください。',
  } as const;

  /** least〜most 個の枠で組む。3連戦にならない範囲で、枠が少ない（コートが空かない）ものを選ぶ */
  const arrange = (needOf: (rng: Rng) => number[], least: number, most: number): Layout | null => {
    const draws = draw(needOf, met, perSlot, seed);
    let best: Layout | null = null;
    for (let size = least; size <= most; size++) {
      draws.forEach((from, i) => {
        if (from.flat().length > size * perSlot) return;
        const slots = rearrange(from, n, perSlot, size, resting, createRng(seed * 1000 + size * 10 + i));
        if (!slots) return;
        const layout = { slots, backToBack: countBackToBack(slots, resting), longestRun: longestRun(slots, resting), echoes: slots.reduce((sum, slot, t) => sum + countEchoes(slot, slots[t + 1]), 0) };
        const rank = ({ slots: { length }, backToBack, longestRun: run, echoes }: Layout) => [Math.max(run, RUN_MAX), length, echoes, backToBack];
        if (!best || compare(rank(layout), rank(best)) < 0) best = layout;
      });
      if (best && (best as Layout).longestRun <= RUN_MAX) break;
    }
    return best;
  };

  const finish = ({ slots, backToBack, longestRun: longest }: Layout): PlanResult => {
    const timing = fitTiming(slots.length, totalMin, matchMinutes, intervalMinutes);
    if (!timing) return tooShort;
    const step = timing.match + timing.interval;
    const totals = [...played];
    const matches = slots.flatMap((slot, t) =>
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
      ok: true,
      plan: {
        matchMinutes: timing.match,
        intervalMinutes: timing.interval,
        matches,
        endMin: startMin + (slots.length - 1) * step + timing.match,
        backToBack,
        longestRun: longest,
        minGames: Math.min(...totals),
        maxGames: Math.max(...totals),
      },
    };
  };

  /** 1試合が m 分以上になる枠の数の上限 */
  const slotsFor = (m: number, gap = intervalMinutes ?? (m >= 10 ? 3 : 2)) => Math.floor((totalMin + gap) / (m + gap));

  if (options.gamesPerTeam !== undefined) {
    const games = options.gamesPerTeam;
    const need = played.map((p) => Math.max(0, games - p));
    const total = Math.floor(need.reduce((sum, v) => sum + v, 0) / 2);
    if (need.every((v) => v === 0)) {
      return { ok: false, reason: '全チームがすでに指定の試合数を終えています。試合数を増やしてください。' };
    }
    const least = Math.max(1, Math.ceil(total / perSlot));
    const limits = matchMinutes === undefined ? [...PREFERRED_MATCH, MIN_MATCH].map((m) => slotsFor(m)) : [slotsFor(matchMinutes), slotsFor(matchMinutes, intervalMinutes ?? 0)];
    for (const most of limits) {
      const layout = most >= least && arrange(() => need, least, most);
      if (layout) return finish(layout);
    }
    return tooShort;
  }

  // 自動: 終了時間まで全コートを使い切る試合数にする。3連戦になる分は減らす
  /** slots 個の枠に、全コートを使い、3連戦なしで入れられる試合の数 */
  const capacity = (slots: number) => Math.min(slots * perSlot, Math.floor((n * (slots - Math.floor(slots / (RUN_MAX + 1)))) / 2));
  const unmet = met.reduce((sum, row, i) => sum + row.filter((v, k) => k > i && v === 0).length, 0);
  const roundRobin = Math.max(unmet, Math.ceil(n / 2)); // 全チームと対戦済みなら、もう1回ずつ
  /** 試合時間とインターバルを最も長くしたとき、終了時間まで埋めるのに要る枠の数。2チームだけなら休めないので埋めない */
  const longest = AUTO_MATCH_MAX + (intervalMinutes ?? AUTO_INTERVAL_MAX);
  const toFill = n === 2 ? 1 : matchMinutes === undefined ? Math.ceil((totalMin + longest - AUTO_MATCH_MAX) / longest) : Infinity;
  const playedTotal = played.reduce((sum, p) => sum + p, 0);
  /** 試合の少ないチームから順に1試合ずつ足して、合計を total 試合にする */
  const share = (total: number) => (rng: Rng) => {
    const need = new Array<number>(n).fill(0);
    const order = need.map((_, i) => ({ i, r: rng() })).sort((a, b) => a.r - b.r).map(({ i }) => i);
    for (let k = 0; k < total * 2; k++) {
      const next = order.reduce((a, b) => (played[b]! + need[b]! < played[a]! + need[a]! ? b : a));
      need[next]!++;
    }
    return need;
  };
  const spare = (slots: number) => {
    const timing = fitTiming(slots, totalMin, matchMinutes, intervalMinutes);
    return timing ? totalMin - slots * timing.match - (slots - 1) * timing.interval : Infinity;
  };
  // 枠を1つ減らして試合を長くした方が終了時間に近づくなら、そうする
  const fullest = (slots: number) => (slots > 1 && spare(slots - 1) < spare(slots) ? slots - 1 : slots);
  const choices = matchMinutes === undefined ? PREFERRED_MATCH.map((m) => fullest(slotsFor(m))) : [slotsFor(matchMinutes), slotsFor(matchMinutes, intervalMinutes ?? 0)];
  for (const [i, most] of choices.entries()) {
    if (most < 1) continue;
    const filled = Math.min(most, toFill);
    const total = Math.min(capacity(most), Math.max(capacity(filled), roundRobin));
    const least = Math.max(filled, Math.ceil(total / perSlot));
    // 短い試合で本数を増やすのは、1チーム3試合を確保するため
    const enough = i < choices.length - 1 ? Math.min(3, n - 1) : 1;
    if (Math.floor((playedTotal + total * 2) / n) < enough) continue;
    let best: Layout | null = null;
    for (let cut = 0; cut <= perSlot * 2 && total > cut; cut++) {
      if (Math.floor((playedTotal + (total - cut) * 2) / n) < enough) break;
      const layout = arrange(share(total - cut), cut ? most : least, most);
      if (layout && (!best || compare([layout.longestRun, layout.echoes], [best.longestRun, best.echoes]) < 0)) best = layout;
      // 同じ相手と続けて当たるときは、1試合だけ減らして避けられるかも試す
      if (best && best.longestRun <= RUN_MAX && (best.echoes === 0 || cut > 0)) break;
    }
    if (best) return finish(best);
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
