import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const game = new URL('../src/game/', import.meta.url);
const loader = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(game.href) && specifier.startsWith('./') && !specifier.endsWith('.ts')) specifier += '.ts';
    const result = next(specifier, context);
    return result.url.startsWith(game.href) && result.url.endsWith('.ts') ? { ...result, format: 'module-typescript' } : result;
  },
});
const { LEVELS, cloneLevel, clickStack } = await import(new URL('logic.ts', game));
const { solve } = await import(new URL('logic_check.ts', game));
const { levelAt, generateLevel, levelSpec, minPeak, analyze, setPlayerSeed } = await import(new URL('gen.ts', game));
loader.deregister();

const N = 40, SEEDS = [1, 12345, 2026121299];
const levelsFor = (seed) => { setPlayerSeed(seed); return Array.from({ length: N }, (_, i) => levelAt(i)); };
const bySeed = new Map(SEEDS.map((seed) => [seed, levelsFor(seed)]));
const levels = bySeed.get(SEEDS[0]);
setPlayerSeed(SEEDS[0]);

test('minPeak agrees with the DFS solver on the hand-made levels', () => {
  for (const L of LEVELS) {
    const s = cloneLevel(L);
    for (const si of solve(cloneLevel(L))) clickStack(s, si);
    assert.equal(minPeak(L.stacks, L.slotCount), s.peak, L.name);
  }
});

test('level 1 stays the fixed tutorial; retry gives the same layout', () => {
  assert.deepEqual(levelAt(0).stacks, LEVELS[0].stacks);
  assert.equal(levelAt(0).slotCount, 5, 'level 1 uses the default 5-slot truck');
  for (const n of [2, 7, 25]) assert.deepEqual(generateLevel(n), levelAt(n - 1));
});

test('different players get different layouts; the same player always gets the same one', () => {
  const [a, b, c] = SEEDS.map((seed) => bySeed.get(seed));
  for (const other of [b, c]) {
    const same = a.slice(2, 20).filter((L, i) => JSON.stringify(L.stacks) === JSON.stringify(other[i + 2].stacks)).length;
    assert.ok(same <= 1, 'layouts shared between players: ' + same);
    assert.equal(other[0], a[0], 'level 1 stays the fixed tutorial for everyone');
  }
  assert.deepEqual(levelsFor(SEEDS[1]).map((L) => L.stacks), b.map((L) => L.stacks));
  setPlayerSeed(SEEDS[0]);
});

test('every generated level is solvable with the default 5 slots and no items; 3-star line ≤ 4 slots', () => {
  for (const L of levels) {
    assert.equal(L.slotCount, 5, L.name);
    assert.ok(minPeak(L.stacks, 5) <= 4 && L.star3MaxPeak <= 4, L.name);
  }
  levels.slice(1).forEach((L, i) => {
    const sol = solve(cloneLevel(L));
    assert.ok(sol, L.name + ' unsolvable');
    const s = cloneLevel(L);
    for (const si of sol) assert.ok(clickStack(s, si), L.name);
    assert.equal(s.status, 'won', L.name);
    assert.ok(s.peak <= L.star3MaxPeak, L.name);
  });
});

test('layout fits the room: 3-6 stacks, height <= 5, whole triples, colour intro order', () => {
  levels.slice(1).forEach((L, i) => {
    const n = i + 2, items = L.stacks.flat(), { triples, colors } = levelSpec(n);
    assert.ok(L.stacks.length >= 3 && L.stacks.length <= 6, L.name);
    assert.ok(L.stacks.every((s) => s.length >= 1 && s.length <= 5), L.name);
    assert.equal(items.length, triples * 3, L.name);
    assert.equal(new Set(items).size, colors, L.name);
    for (const c of new Set(items)) assert.equal(items.filter((x) => x === c).length % 3, 0, L.name);
  });
  assert.deepEqual([...new Set(levelAt(1).stacks.flat())].sort(), ['红', '黄'].sort());
  assert.ok(levelAt(2).stacks.flat().includes('蓝'));
  assert.ok(levelAt(1).stacks.some((s) => s.length >= 2), 'level 2 teaches buried items');
});

test('difficulty: item count is a 3-level staircase; novice fail rate tracks the linear target', () => {
  for (let n = 3; n <= N; n++) assert.ok(levelSpec(n).triples >= levelSpec(n - 1).triples, 'count at ' + n);
  for (let n = 4; n + 2 <= N; n += 3) {
    const sizes = [n, n + 1, n + 2].map((k) => levelAt(k - 1).stacks.flat().length);
    assert.ok(sizes[0] === sizes[2], 'same count within tier ' + n);
  }
  for (const [seed, list] of bySeed) for (let n = 2; n <= N; n++) {
    const { fail } = analyze(list[n - 1].stacks), { target } = levelSpec(n);
    assert.ok(Math.abs(fail - target) <= 0.05, `seed ${seed} level ${n} fail ${fail.toFixed(3)} target ${target.toFixed(3)}`);
  }
  for (let n = 2; n + 1 <= N; n++) assert.ok(levelSpec(n + 1).target >= levelSpec(n).target, 'target never drops at ' + n);
});
