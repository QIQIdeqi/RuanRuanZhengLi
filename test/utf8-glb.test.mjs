import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

// package.json 是 commonjs：和 tutorial-rules 一样按 ES 模块 TypeScript 读入
const src = new URL('../src/utf8.ts', import.meta.url).href;
const loader = registerHooks({ resolve: (sp, ctx, next) => { const r = next(sp, ctx); return r.url === src ? { ...r, format: 'module-typescript' } : r; } });
const { utf8Decode, installTextDecoder } = await import(src);
loader.deregister();
const res = new URL('../extra_v3_1/', import.meta.url);

// 真机 bug：安卓微信没有 TextDecoder，8 个 glb 全部 "Failed to load ... TextDecoder is not defined"
test('polyfill decodes every shipped glb JSON chunk exactly like TextDecoder', () => {
  const glbs = readdirSync(res).filter((f) => f.endsWith('.glb'));
  assert.equal(glbs.length, 8);
  for (const f of glbs) {
    const b = readFileSync(new URL(f, res));
    const len = b.readUInt32LE(12);
    const chunk = b.subarray(20, 20 + len);
    assert.equal(utf8Decode(chunk), new TextDecoder().decode(chunk), f);
    JSON.parse(utf8Decode(chunk));
  }
});

test('multi-byte, BOM and invalid bytes match TextDecoder', () => {
  for (const s of ['软软整理', 'a€😀z', '\uFEFFbom']) {
    const bytes = new TextEncoder().encode(s);
    assert.equal(utf8Decode(bytes), new TextDecoder().decode(bytes));
  }
  const bad = new Uint8Array([0x61, 0xff, 0x62]);
  assert.equal(utf8Decode(bad), new TextDecoder().decode(bad));
});

test('installTextDecoder fills a missing global and keeps an existing one', () => {
  const g = {};
  installTextDecoder(g);
  assert.equal(new g.TextDecoder().decode(new TextEncoder().encode('盒')), '盒');
  const native = { TextDecoder };
  installTextDecoder(native);
  assert.equal(native.TextDecoder, TextDecoder);
});
