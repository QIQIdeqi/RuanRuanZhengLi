const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("../layaair-home/windows-x64/Resources/node_modules/typescript");

function compile(file) {
  const source = fs.readFileSync(path.join(__dirname, "../src", file + ".ts"), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018, experimentalDecorators: true },
  }).outputText;
}

// Run Main's real button handlers, HUD, level transitions and save logic. The three
// GLB scene builders are skipped in memory so this check needs no GPU or assets.
const main = compile("Main").replace(/function (buildTruckBody|rebuildRoom|ensureCrew)\([^)]*\)\s*\{/g, "$&return;");
const noop = () => {};
class Sprite {
  constructor() {
    this.children = [];
    this.events = {};
    this.graphics = { clear: noop, drawRoundRect: noop, drawPoly: noop };
    this.transform = { lookAt: noop };
  }
  get numChildren() { return this.children.length; }
  addChild(child) { this.children.push(child); return child; }
  addComponent() { return {}; }
  removeChildren() { this.children = []; }
  getChildIndex(child) { return this.children.indexOf(child); }
  setChildIndex() {}
  size() {}
  on(event, owner, callback) { this.events[event] = callback; }
}

module.exports = async function checkItemRewards() {
  const writes = [];
  const empty = { undo: 0, out: 0, slot: 0 };
  const stage = new Sprite();
  Object.assign(stage, { width: 750, height: 1334 });
  const requests = [];
  const adapter = {
    launchParam: (key) => key === "lv" ? "6" : undefined,
    rewardIsPlaceholder: true,
    safeInsetsCss: () => ({ top: 0, bottom: 0 }),
    requestItemReward: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
  };
  function runModule(js, require) {
    const context = { require, exports: {}, Laya, console: { log: noop, warn: noop, error: console.error } };
    vm.runInNewContext(js, context);
    return context;
  }
  const Laya = {
    stage, Browser: { clientWidth: 375 }, regClass: () => noop, Script: class {}, Event: { CLICK: "click" }, timer: { clearAll: noop, clear: noop, frameLoop: noop },
    LocalStorage: {
      getItem: (key) => (key === "ruanruan_seed_v1" ? "12345" : key === "ruanruan_items_v1" ? JSON.stringify({ granted: true, ...empty }) : null),
      setItem: (key, json) => { if (key === "ruanruan_items_v1") writes.push(JSON.parse(json)); },
    },
    loader: { load: () => ({ data: { nodes: [] } }) }, Loader: { TEXTURE2D: "TEXTURE2D" }, ShadowMode: { SoftHigh: "SoftHigh" }, Tween: { killAll: noop },
    CameraClearFlags: {}, AmbientMode: {}, Camera: Sprite, Scene3D: Sprite, Sprite3D: Sprite, Sprite, Text: Sprite,
    Color: class {}, Vector3: class {}, Vector4: class {}, Viewport: class {},
  };
  const levels = runModule(compile("game/levels")).exports;
  const logic = runModule(compile("game/logic"), () => levels).exports;
  let round;
  const modules = {
    "./game/logic": { ...logic, cloneLevel: (level) => (round = logic.cloneLevel(level)) },
    "./game/logic_check": { runLogicCheck: noop }, "./platform": adapter,
    "./game/gen": runModule(compile("game/gen"), () => logic).exports,
  };
  const game = runModule(main, (name) => modules[name]);
  await game.$_main_();
  const ui = stage.children.find((child) => child.name === "UI");
  const button = (name) => ui.children.find((child) => child.children[0]?.text === name);
  const click = (name) => button(name).events.click();
  const inv = () => ({ ...game.__rr.inv() });

  assert.equal(game.__rr.level(), 5);
  assert.equal(button("撤回").children[1].text, "广告未开放");
  for (const result of ["placeholder", "cancelled", "failed", "busy", "rejection"]) {
    const count = requests.length;
    const request = click("撤回");
    assert.equal(requests.length, count + 1);
    if (result === "rejection") requests.at(-1).reject(Error("SDK rejection"));
    else requests.at(-1).resolve(result);
    await request;
    assert.deepEqual(inv(), empty, result);
    assert.equal(writes.length, 0, result);
  }

  for (const transition of ["重来", "下一关"]) {
    const first = requests.length;
    const previous = click("撤回");
    const duplicate = click("移出");
    assert.equal(requests.length, first + 1, "double tap");
    await duplicate;
    if (transition === "下一关") round.status = "won";
    click(transition);
    assert.equal(game.__rr.level(), transition === "重来" ? 5 : 6);
    const current = click("移出");
    assert.equal(requests.length, first + 2);
    requests[first].resolve("rewarded");
    await previous;
    assert.deepEqual(inv(), empty, transition);
    assert.equal(writes.length, 0, transition);
    const duringCurrent = click("撤回");
    assert.equal(requests.length, first + 2, "stale completion must preserve the current request lock");
    await duringCurrent;
    requests.at(-1).resolve("cancelled");
    await current;
  }

  const finished = click("撤回");
  round.status = "won";
  requests.at(-1).resolve("rewarded");
  await finished;
  assert.deepEqual(inv(), empty, "completed level");
  assert.equal(writes.length, 0);
  click("下一关");

  const valid = click("移出");
  round.status = "lost";
  requests.at(-1).resolve("rewarded");
  await valid;
  assert.deepEqual(inv(), { ...empty, out: 1 });
  assert.deepEqual(writes, [{ granted: true, ...empty, out: 1 }]);
  assert.ok(ui.children.some((child) => child.visible && child.text?.includes("广告看完啦")), "reward feedback on loss");
  console.log("ITEM_REWARD_CHECK_PASS: Main button, storage, double tap, retry, restart, level change and late callbacks");
};
