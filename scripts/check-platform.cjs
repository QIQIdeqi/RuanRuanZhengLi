const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("../layaair-home/windows-x64/Resources/node_modules/typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/platform.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018 }, reportDiagnostics: true });
assert.equal(compiled.diagnostics.length, 0);
function platform(globals = {}, adUnitId = "") {
  const context = { exports: {}, console: { warn() {} }, require: (name) => name === "./utf8" ? { installTextDecoder() {} } : { WX_CONFIG: { rewardedVideoAdUnitId: adUnitId } }, ...globals };
  vm.runInNewContext(compiled.outputText, context);
  return context.exports;
}

function nativeAd(options = {}) {
  const close = new Set(), error = new Set();
  let shows = 0;
  const ad = {
    onClose: (fn) => close.add(fn), offClose: (fn) => close.delete(fn),
    onError: (fn) => error.add(fn), offError: (fn) => error.delete(fn),
    load() { if (options.throwLoad) throw Error("load"); return options.failLoad ? Promise.reject(Error("load")) : Promise.resolve(); },
    show() { shows++; return options.failShow ? Promise.reject(Error("show")) : Promise.resolve(); },
  };
  return { ad, close, error, shows: () => shows, wx: { createRewardedVideoAd: () => ad } };
}

const deadline = setTimeout(() => { throw Error("Ad checks did not finish within 15 seconds"); }, 15000);
(async () => {
  const web = platform({ location: { search: "?lv=6&slow=2&encoded=a%20b&plus=a+b&broken=%" } });
  assert.equal(web.launchParam("lv"), "6");
  assert.equal(web.launchParam("encoded"), "a b");
  assert.equal(web.launchParam("plus"), "a b");
  assert.equal(web.launchParam("broken"), undefined);
  assert.equal(platform().launchParam("lv"), undefined);
  assert.equal(platform({ wx: { getLaunchOptionsSync: () => ({ query: { lv: 7 } }) } }).launchParam("lv"), "7");
  assert.equal(web.clientPixelsPerStage({ getBoundingClientRect: () => ({ width: 600 }) }, 750, 390), 0.8);
  assert.equal(web.clientPixelsPerStage({}, 750, 390), 390 / 750);
  assert.equal(web.clientPixelsPerStage(null, 0, 0), 1);
  assert.equal(await platform().requestItemReward(), "placeholder");
  assert.equal(await platform({}, "ad-test").requestItemReward(), "failed");

  const native = nativeAd();
  const api = platform({ wx: native.wx }, "ad-test");
  let request = api.requestItemReward();
  assert.equal(await api.requestItemReward(), "busy");
  await new Promise(setImmediate);
  assert.equal(native.shows(), 1);
  const [onClose] = native.close;
  onClose({ isEnded: true });
  onClose({ isEnded: true });
  assert.equal(await request, "rewarded");
  assert.equal(native.close.size + native.error.size, 0);
  // An already queued old close callback cannot settle a later request.
  request = api.requestItemReward();
  onClose({ isEnded: true });
  for (const close of native.close) close({ isEnded: false });
  assert.equal(await request, "cancelled");
  request = api.requestItemReward();
  for (const close of native.close) close();
  assert.equal(await request, "cancelled");
  request = api.requestItemReward();
  for (const error of native.error) error(Error("native error"));
  assert.equal(await request, "failed");
  assert.equal(native.close.size + native.error.size, 0);

  for (const option of ["failLoad", "failShow", "throwLoad"]) {
    const native = nativeAd({ [option]: true });
    const api = platform({ wx: native.wx }, "ad-test");
    assert.equal(await api.requestItemReward(), "failed");
    assert.equal(native.close.size + native.error.size, 0);
    assert.equal(await api.requestItemReward(), "failed");
  }
  assert.equal(await platform({ wx: { createRewardedVideoAd() { throw Error("create"); } } }, "ad-test").requestItemReward(), "failed");
  for (const method of ["onClose", "onError", "offClose", "offError"]) {
    const native = nativeAd();
    const original = native.ad[method];
    native.ad[method] = () => { throw Error(method); };
    const api = platform({ wx: native.wx }, "ad-test");
    const interrupted = api.requestItemReward();
    if (method.startsWith("off")) for (const close of native.close) close({ isEnded: true });
    assert.equal(await interrupted, method.startsWith("off") ? "rewarded" : "failed", method);
    native.ad[method] = original;
    const retry = api.requestItemReward();
    for (const close of native.close) close({ isEnded: true });
    assert.equal(await retry, "rewarded", method + " retry");
  }
  await require("./check-item-rewards.cjs")();
  console.log("WX_PLATFORM_CHECK_PASS: launch query, canvas scale, reward completion/cancel/failure, duplicate event and click handling");
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => clearTimeout(deadline));
