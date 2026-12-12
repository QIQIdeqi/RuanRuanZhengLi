/** 无限关：第 1 关固定（教学），第 2 关起按「玩家种子 + 关号」随机生成：每个玩家布局不同，同一玩家重试同布局。
 *  件数每 3 关涨一档（同档 3 关件数不变），难度按「新手玩家失败率」逐关线性上调，到上限后持平。 */
import { LEVELS, SLOT_COUNT, type LevelData } from "./logic";

const COLORS = ["红", "黄", "蓝", "绿"];
const MAX_STACKS = 6; // Main.ts STACK_POS 只摆得下 3–6 堆
const MAX_DEPTH = 5; // 再高会顶出画面
/** 件数上限 21（7 组）：5 格车 + 3 色时，24 件以上挑不出接近 20% 失败率的布局（实测 5 种子 × 39 关：21 件 0 关偏离，24 件 7 关偏离） */
const MAX_TRIPLES = 7;
const CANDIDATES = 64; // 5 格车下好布局更稀，32 个候选会有 1/3 的关偏离目标
/** 失败率每关 +3 个百分点，第 9 关到顶 20%。 */
const FAIL_STEP = 0.03, FAIL_CAP = 0.2;

/** 关卡参数（n 为 1 起的关号，n ≥ 2）。第 2 关红黄、第 3 关加蓝；第 4 关起每关从四色里随机挑 3 色
 *  （5 格车配 4 色时，12 件的布局新手失败率最低也有 20% 以上，30 件最低 67%，做不出平缓曲线）。 */
export function levelSpec(n: number): { triples: number; colors: number; target: number } {
  const target = Math.min(FAIL_CAP, FAIL_STEP * (n - 2));
  if (n <= 3) return { triples: n, colors: n, target };
  return { triples: Math.min(4 + Math.floor((n - 4) / 3), MAX_TRIPLES), colors: 3, target };
}

/** 一次遍历得到两个数（局面只由各堆剩余高度决定：车上每色件数 = 已拿件数 mod 3）：
 *  peak：不用道具时最少要几格车（无解 = Infinity）；
 *  fail：新手玩家的失败率——能凑 3 就凑，否则随手点任一堆顶。 */
export function analyze(stacks: string[][], slots = SLOT_COUNT): { peak: number; fail: number } {
  const names = [...new Set(([] as string[]).concat(...stacks))];
  const col = stacks.map((s) => s.map((c) => names.indexOf(c)));
  const h = stacks.map((s) => s.length);
  const radix = h.map((x) => x + 1);
  const stride = radix.map((_, i) => radix.slice(0, i).reduce((a, b) => a * b, 1));
  const size = radix.reduce((a, b) => a * b, 1);
  const peakMemo = new Int8Array(size).fill(-1); // 127 = 无解
  const winMemo = new Float64Array(size);
  const taken = new Array(names.length).fill(0);
  let car = 0, key = size - 1, left = h.reduce((a, b) => a + b, 0);
  const visit = (): void => {
    if (peakMemo[key] >= 0) return;
    if (left === 0) { peakMemo[key] = 0; winMemo[key] = 1; return; }
    let peak = 127, sumAll = 0, nAll = 0, sumPack = 0, nPack = 0;
    for (let i = 0; i < h.length; i++) {
      if (!h[i]) continue;
      const c = col[i][h[i] - 1], packs = taken[c] % 3 === 2, next = car + (packs ? -2 : 1);
      nAll++; if (packs) nPack++;
      if (next >= slots) continue;
      const saved = car;
      h[i]--; taken[c]++; car = next; key -= stride[i]; left--;
      visit();
      peak = Math.min(peak, Math.max(next, peakMemo[key]));
      sumAll += winMemo[key]; if (packs) sumPack += winMemo[key];
      h[i]++; taken[c]--; car = saved; key += stride[i]; left++;
    }
    peakMemo[key] = peak;
    winMemo[key] = nPack ? sumPack / nPack : sumAll / nAll;
  };
  visit();
  return { peak: peakMemo[key] === 127 ? Infinity : peakMemo[key], fail: 1 - winMemo[key] };
}

export function minPeak(stacks: string[][], slots = SLOT_COUNT): number {
  return analyze(stacks, slots).peak;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function candidate(n: number, palette: string[], rand: () => number): string[][] {
  const { triples } = levelSpec(n);
  const items: string[] = [];
  for (let t = 0; t < triples; t++) items.push(palette[t % palette.length], palette[t % palette.length], palette[t % palette.length]);
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  // 堆数在能放下的范围内随机（堆越少越深越难，由失败率挑选来定）；第 2 关固定 3 堆 × 2 层教「先拿上面」
  const lo = Math.max(3, Math.ceil(items.length / MAX_DEPTH)), hi = n === 2 ? 3 : Math.min(MAX_STACKS, Math.max(lo, Math.ceil(items.length / 3)));
  const count = lo + Math.floor(rand() * (hi - lo + 1));
  const stacks: string[][] = Array.from({ length: count }, (): string[] => []);
  items.forEach((c, i) => stacks[i % count].push(c));
  return stacks;
}

/** 每次 next() 只试一个候选，供表现层分帧预生成下一关，避免点「下一关」时卡顿。 */
function* build(n: number): Generator<void, LevelData> {
  const { target } = levelSpec(n);
  const rand = rng(Math.imul(n, 0x9e3779b1) ^ Math.imul(playerSeed, 0x85ebca6b));
  const { colors } = levelSpec(n);
  const drop = Math.floor(rand() * COLORS.length); // 第 4 关起去掉一色
  const palette = n <= 3 ? COLORS.slice(0, colors) : COLORS.filter((_, i) => i !== drop);
  let pick: { stacks: string[][]; peak: number; fail: number } | null = null;
  for (let k = 0; k < CANDIDATES; k++) {
    const stacks = candidate(n, palette, rand);
    const r = analyze(stacks);
    if (r.peak < SLOT_COUNT && (!pick || Math.abs(r.fail - target) < Math.abs(pick.fail - target))) pick = { stacks, ...r };
    yield;
  }
  if (!pick) throw new Error(`第${n}关生成失败`);
  return { name: `第${n}关`, slotCount: SLOT_COUNT, stacks: pick.stacks, star3MaxPeak: Math.min(SLOT_COUNT - 1, pick.peak + 1) };
}

export function generateLevel(n: number): LevelData {
  const it = build(n);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

const cache = new Map<number, LevelData>();
const pending = new Map<number, Generator<void, LevelData>>();
let playerSeed = 0;
/** 换玩家种子（启动时从本地存档读）；已生成的关作废。 */
export function setPlayerSeed(seed: number): void {
  if ((seed >>> 0) === playerSeed) return;
  playerSeed = seed >>> 0;
  cache.clear();
  pending.clear();
}
/** 验收脚本用（?fixed=1）：第 2–9 关改回旧的手做关，旧脚本的点击序列才能复用。 */
let handmade = false;
export function useHandmadeLevels(): void {
  handmade = true;
  for (let i = 1; i < LEVELS.length; i++) cache.set(i, LEVELS[i]);
}
/** 预生成第 i 关（0 起）的一步；生成完返回 true。 */
export function prewarm(i: number): boolean {
  if (i === 0 || cache.has(i)) return true;
  let it = pending.get(i);
  if (!it) pending.set(i, (it = build(i + 1)));
  const r = it.next();
  if (!r.done) return false;
  cache.set(i, r.value);
  pending.delete(i);
  return true;
}
/** 第 1 关：levels.ts 的教学布局，车厢按默认 5 格（教学关 2 色 6 件，5 格不会满）。 */
const FIRST: LevelData = { ...LEVELS[0], slotCount: SLOT_COUNT };
/** 0 起下标；第 1 关固定。同一关号永远同一布局。 */
export function levelAt(i: number): LevelData {
  while (!prewarm(i));
  return i === 0 ? (handmade ? LEVELS[0] : FIRST) : cache.get(i)!;
}
