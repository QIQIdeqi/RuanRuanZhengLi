import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Laya resolves extensionless imports in game sources. Use the same files in Node.
const game = new URL('../src/game/', import.meta.url);
const loader = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(game.href) && specifier.startsWith('./') && !specifier.endsWith('.ts')) {
      specifier += '.ts';
    }
    const result = next(specifier, context);
    return result.url.startsWith(game.href) && result.url.endsWith('.ts')
      ? { ...result, format: 'module-typescript' }
      : result;
  },
});
const { LEVELS, cloneLevel, clickStack } = await import(new URL('logic.ts', game));
loader.deregister();

test('a buried target stays in place until a separate click after its cover is taken', () => {
  const state = cloneLevel(LEVELS[1]);
  assert.deepEqual(state.stacks[0], ['红', '黄']);
  const before = structuredClone(state);
  assert.equal(clickStack(state, 0, 0), null);
  assert.deepEqual(state, before);

  assert.deepEqual(clickStack(state, 0, 1), { color: '黄', packed: false });
  assert.deepEqual(state.stacks[0], ['红']);
  assert.deepEqual(state.car, ['黄']);
  assert.equal(state.hist.length, 1);

  assert.deepEqual(clickStack(state, 0, 0), { color: '红', packed: false });
  assert.deepEqual(state.stacks[0], []);
  assert.deepEqual(state.car, ['黄', '红']);
});

test('mixed clicks can complete the other colour first and preserve the first pair', () => {
  const state = cloneLevel(LEVELS[0]);
  for (const stack of [3, 0, 4, 1]) assert.equal(clickStack(state, stack).packed, false);
  assert.deepEqual(state.car, ['黄', '红', '黄', '红']);

  assert.deepEqual(clickStack(state, 2), { color: '红', packed: true });
  assert.deepEqual(state.car, ['黄', '黄']);
  assert.equal(state.status, 'playing');
  assert.deepEqual(state.stacks[5], ['黄']);

  assert.deepEqual(clickStack(state, 5), { color: '黄', packed: true });
  assert.deepEqual(state.car, []);
  assert.equal(state.hist.length, 6);
  assert.equal(state.status, 'won');
});
