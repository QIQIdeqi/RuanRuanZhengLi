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
const L = await import(new URL('logic.ts', game));
const { levelAt, setPlayerSeed } = await import(new URL('gen.ts', game));
loader.deregister();

const lv = (stacks, slotCount = 5) => L.cloneLevel({ name: 't', stacks, slotCount });
/** 依次点堆顶直到失败（逐个颜色塞车） */
const fillToLoss = (s) => { for (let si = 0; s.status === 'playing'; si = (si + 1) % s.stacks.length) L.clickStack(s, si); return s; };
const fiveColours = () => lv([['红'], ['黄'], ['蓝'], ['绿'], ['紫'], ['橙'], ['红', '红'], ['黄', '黄']]);

test('ad slot and item slot each open one bay in either order, up to 7', () => {
  for (const order of [['ad', 'item'], ['item', 'ad']]) {
    const s = lv([['红']]);
    for (const k of order) assert.ok(k === 'ad' ? L.useAdSlot(s) : L.useAddSlot(s), k);
    assert.equal(s.slotCount, 7);
    assert.ok(!L.canAdSlot(s) && !L.canAddSlot(s), 'each source only once');
    assert.equal(s.itemUses, 1, 'only the item slot counts as an item');
  }
});

test('hand-made 7-slot levels never offer the ad slot; the item slot still opens the tailgate (8)', () => {
  const s = lv([['红']], 7);
  assert.ok(!L.canAdSlot(s));
  assert.ok(L.useAddSlot(s));
  assert.equal(s.slotCount, 8);
});

test('opening a slot on the loss screen continues the round; undo never refunds a slot', () => {
  const s = fillToLoss(fiveColours());
  assert.equal(s.status, 'lost');
  assert.ok(L.useAdSlot(s));
  assert.equal(s.status, 'playing');
  assert.ok(L.useUndo(s));
  assert.equal(s.slotCount, 6);
});

test('revive returns the last cars into the free temp bays, once per round, and clears undo history', () => {
  for (const [inTemp, back] of [[0, 3], [1, 2], [2, 1]]) {
    const s = fiveColours();
    s.temp = ['紫', '橙', '紫'].slice(0, inTemp);
    fillToLoss(s);
    const car = s.car.slice();
    assert.ok(L.canRevive(s));
    assert.deepEqual(L.useRevive(s), car.slice(car.length - back));
    assert.equal(s.temp.length, inTemp + back);
    assert.equal(s.status, 'playing');
    assert.equal(s.hist.length, 0);
    assert.equal(s.itemUses, 0);
    fillToLoss(s);
    assert.ok(!L.canRevive(s), 'second revive refused');
  }
  const full = fiveColours();
  full.temp = ['紫', '橙', '紫'];
  fillToLoss(full);
  assert.ok(!L.canRevive(full), 'temp full → no revive');
  assert.ok(!L.canRevive(lv([['红']])), 'only after losing');
});

test('cleared percentage only counts packed items, never drops, and is 100 when won', () => {
  setPlayerSeed(7);
  for (const i of [1, 5, 12]) {
    const level = levelAt(i), s = L.cloneLevel(level);
    let last = 0;
    while (s.status === 'playing') {
      const before = s.car.length;
      const si = s.stacks.findIndex((st) => st.length && st.at(-1) && s.car.filter((c) => c === st.at(-1)).length === 2);
      L.clickStack(s, si >= 0 ? si : s.stacks.findIndex((st) => st.length));
      const p = L.clearedPct(s, level);
      assert.ok(p >= last, 'never drops');
      last = p;
      if (s.status === 'lost') break;
      void before;
    }
    if (s.status === 'won') assert.equal(L.clearedPct(s, level), 100);
  }
  assert.equal(L.clearedPct(lv([['红', '红', '红']]), { stacks: [['红', '红', '红']] }), 0);
});

test('3-star invariant: extra bays and revive only matter at 5 cars, so they can never yield 3 stars', () => {
  setPlayerSeed(99);
  let checked = 0;
  for (let i = 2; i < 20; i++) {
    const level = levelAt(i);
    for (let seed = 0; seed < 20; seed++) {
      const s = L.cloneLevel(level);
      let r = seed * 7 + i;
      const pick = (n) => (r = (r * 1103515245 + 12345) % 2147483648) % n;
      let usedExtra = false;
      for (let guard = 0; guard < 200 && s.status !== 'won'; guard++) {
        if (s.status === 'lost') {
          if (L.canRevive(s)) L.useRevive(s); else if (L.canAdSlot(s)) L.useAdSlot(s); else break;
          usedExtra = true;
          continue;
        }
        const opts = s.stacks.map((st, k) => (st.length ? k : -1)).filter((k) => k >= 0);
        if (s.temp.length && (!opts.length || pick(2))) L.clickTemp(s, 0); else L.clickStack(s, opts[pick(opts.length)]);
      }
      if (s.status === 'won' && usedExtra) { checked++; assert.ok(s.peak >= 5 && L.starsOf(s, level) < 3, level.name); }
      if (s.status === 'won' && s.peak <= level.star3MaxPeak && s.itemUses === 0) assert.equal(L.starsOf(s, level), 3);
    }
  }
  assert.ok(checked > 20, 'enough rescued wins sampled: ' + checked);
});
