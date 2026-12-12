/** ponytail: one runnable check for core rules (bun src/game/run_check.ts；浏览器开局也跑) */
import { LEVELS, cloneLevel, cloneState, clickStack, clickTemp, starsOf, canUndo, useUndo, canMoveOut, useMoveOut, canAddSlot, useAddSlot, roomEmpty, TEMP_MAX, type GameState } from "./logic";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

/** DFS 求通关点击序列（列号），车上件数始终 ≤ cap；无解 null */
function dfs(s: GameState, cap: number, seen: Set<string>): number[] | null {
  if (s.status === "won") return [];
  if (s.status === "lost" || s.car.length > cap) return null;
  const key = s.stacks.map((x) => x.join("")).join("|") + "#" + s.car.slice().sort().join("");
  if (seen.has(key)) return null;
  seen.add(key);
  for (let si = 0; si < s.stacks.length; si++) {
    const n = cloneState(s);
    if (!clickStack(n, si)) continue;
    const rest = dfs(n, cap, seen);
    if (rest) return [si, ...rest];
  }
  return null;
}
/** 最小 peak 的通关解（逐个放宽上限） */
export function solve(s: GameState): number[] | null {
  for (let cap = 0; cap < s.slotCount; cap++) {
    const r = dfs(s, cap, new Set());
    if (r) return r;
  }
  return null;
}

export function runLogicCheck(): void {
  const lv = (stacks: string[][], slotCount = 7) => cloneLevel({ name: "t", stacks, slotCount });

  // 三消 + 补齐：车 [红,黄,红] + 红 → 红打包，剩 [黄] 在最前（不留空洞）
  const a = lv([["红", "红"], ["黄"], ["红"], ["黄", "黄"]]);
  clickStack(a, 0); clickStack(a, 1); clickStack(a, 0);
  assert(a.car.join() === "红,黄,红", "car order " + a.car);
  const r = clickStack(a, 2)!;
  assert(r.packed && r.color === "红", "third red packs");
  assert(a.car.join() === "黄", "compacted to [黄], got " + a.car);
  // 全清判胜
  clickStack(a, 3); clickStack(a, 3);
  assert(a.car.length === 0 && a.status === "won", "all clear wins, got " + a.status);

  // 点非顶层无效（不改局面）
  const b = lv([["红", "黄"]]);
  assert(clickStack(b, 0, 0) === null && b.stacks[0].length === 2 && b.car.length === 0, "non-top click ignored");
  assert(clickStack(b, 5) === null, "bad column ignored");
  assert(clickStack(b, 0, 1)!.color === "黄", "top click ok");

  // 满格判负：7 件凑不出 3 → lost，之后点击一律拒绝
  const c = lv([["红", "红", "黄", "黄", "蓝", "蓝", "绿"], ["绿"]]);
  for (let i = 0; i < 6; i++) clickStack(c, 0);
  assert(c.status === "playing" && c.car.length === 6, "6 in car still playing");
  clickStack(c, 0);
  assert(c.status === "lost", "7th non-matching → lost");
  assert(clickStack(c, 1) === null, "no clicks after lost");
  // 第 7 件凑成 3 → 不判负（逻辑计数，打包当下就腾格）
  const d = lv([["红", "黄", "黄", "蓝", "蓝", "红", "红"]]);
  for (let i = 0; i < 6; i++) clickStack(d, 0);
  assert(clickStack(d, 0)!.packed && d.status === "won", "7th packs → won");
  // slotCount 可配置
  const e = lv([["红", "黄", "蓝"]], 2);
  clickStack(e, 0); clickStack(e, 0);
  assert(e.status === "lost", "slotCount 2 → lost at 2");
  assert(cloneLevel({ name: "x", stacks: [] }).slotCount === 5, "default slotCount 5");

  // 9 关：每关可解，按解法通关；L4 起能构造出满格失败
  assert(LEVELS.length === 9, "LEVELS should have 9 levels, got " + LEVELS.length);
  LEVELS.forEach((L, i) => {
    const sol = solve(cloneLevel(L));
    assert(!!sol, `${L.name} unsolvable`);
    const s = cloneLevel(L);
    for (const si of sol!) assert(!!clickStack(s, si), `${L.name} click ${si}`);
    assert(s.status === "won", `${L.name} solution should win, got ${s.status}`);
  });
  // L4 最短失败线（策划 md）：列1 红→蓝→黄，列2 红→绿→绿，列3 黄
  const f = cloneLevel(LEVELS[3]);
  for (const si of [0, 0, 0, 1, 1, 1, 2]) clickStack(f, si);
  assert(f.status === "lost" && f.car.length === 7, "L4 shortest lose line → lost, got " + f.status);

  // 评星：peak 按打包之后计；= 阈值 3 星，超过 2 星；道具 1 次 2 星、≥2 次 1 星
  const g = cloneLevel({ name: "s", stacks: [["红", "红", "红", "黄", "黄", "黄"]], star3MaxPeak: 2 }); // 顶→ 黄黄黄红红红
  clickStack(g, 0); clickStack(g, 0);
  assert(g.peak === 2, "peak 2 before pack, got " + g.peak);
  clickStack(g, 0);
  assert(g.peak === 2 && g.car.length === 0, "pack does not raise peak (after-pack count)");
  for (let i = 0; i < 3; i++) clickStack(g, 0);
  assert(g.status === "won" && starsOf(g, { name: "s", stacks: [], star3MaxPeak: 2 }) === 3, "peak == threshold → 3★");
  assert(starsOf(g, { name: "s", stacks: [], star3MaxPeak: 1 }) === 2, "peak > threshold → 2★");
  g.itemUses = 1;
  assert(starsOf(g, { name: "s", stacks: [], star3MaxPeak: 2 }) === 2, "itemUses 1 → 2★");
  g.itemUses = 2;
  assert(starsOf(g, { name: "s", stacks: [], star3MaxPeak: 2 }) === 1, "itemUses 2 → 1★");
  assert(starsOf(cloneLevel(LEVELS[0]), LEVELS[0]) === 0, "not won → 0★");
  const peaks = LEVELS.map((L) => { const s = cloneLevel(L); for (const si of solve(cloneLevel(L))!) clickStack(s, si); return s.peak; });
  LEVELS.forEach((L, i) => assert(starsOf({ ...cloneLevel(L), status: "won", peak: peaks[i] }, L) === 3, `${L.name} DFS 解法应 3★ (peak ${peaks[i]} / ${L.star3MaxPeak})`));

  itemChecks();
  console.log("logic_check OK");
}

/** 道具用例（撤回 / 移出 / 暂存区 / 加一格 / 星级）；规则出处：策划 L5L8与道具.md §3.1 + 程序解释（见进度 md） */
function itemChecks(): void {
  const lv = (stacks: string[][], slotCount = 7) => cloneLevel({ name: "t", stacks, slotCount });
  const car = (s: GameState) => s.car.join("");
  const click = (s: GameState, ...cols: number[]) => cols.forEach((c) => assert(!!clickStack(s, c), "click " + c));

  // —— 撤回 3 步 ——
  const u0 = lv([["红"], ["黄"], ["蓝"]]);
  assert(!canUndo(u0) && !useUndo(u0) && u0.itemUses === 0, "撤回：没点过 → 不可用、不计次");
  click(u0, 0);
  assert(canUndo(u0) && useUndo(u0), "撤回：点过 1 次可用");
  assert(u0.stacks[0].join() === "红" && u0.car.length === 0 && u0.hist.length === 0 && u0.itemUses === 1, "撤回：不足 3 步 → 回到开局");
  const u1 = lv([["红"], ["黄"], ["蓝"], ["绿"], ["红", "红"]]); // 5 堆
  click(u1, 0, 1, 2, 3, 4); // 5 次点击
  useUndo(u1);
  assert(car(u1) === "红黄", "撤回 3 步：回到第 2 次点击之后，得 " + car(u1));
  assert(u1.stacks[2].join() === "蓝" && u1.stacks[4].join() === "红,红", "撤回：堆也复原");
  useUndo(u1);
  assert(car(u1) === "" && u1.hist.length === 0 && u1.itemUses === 2, "再撤回：不足 3 步回开局");
  assert(!canUndo(u1), "撤回到头后不可再撤回");
  // 含自动打包的结果也撤回：车 红红，第 3 个红打包，再点黄、蓝；撤回 3 步 = 回到点第 1 个红之后
  const u2 = lv([["红", "红", "红"], ["黄"], ["蓝"], ["绿"]]);
  click(u2, 0, 0, 0);
  assert(u2.car.length === 0, "三红打包");
  click(u2, 1, 2);
  useUndo(u2); // 撤回 黄、蓝、第 3 个红(打包)
  assert(car(u2) === "红红" && u2.stacks[0].length === 1 && u2.stacks[1].length === 1, "撤回连同打包：红红回到车上 " + car(u2));
  // 失败后撤回：lost → playing
  const u3 = lv([["红", "红", "黄", "黄", "蓝", "蓝", "绿"]]);
  click(u3, 0, 0, 0, 0, 0, 0, 0);
  assert(u3.status === "lost", "先输");
  assert(canUndo(u3) && useUndo(u3) && u3.status === "playing" && u3.car.length === 4, "失败后撤回 3 步 → 继续玩，车上 4 件");
  assert(clickStack(u3, 0) !== null, "撤回后能继续点");
  // 撤回不退还「加一格」
  const u4 = lv([["红", "黄", "蓝", "绿", "红", "黄"]]);
  click(u4, 0, 0, 0);
  useAddSlot(u4);
  useUndo(u4);
  assert(u4.slotCount === 8 && u4.itemUses === 2, "撤回不退加的格/不退次数");
  // 胜利后不可用
  const w0 = lv([["红"]]);
  click(w0, 0);
  assert(w0.status === "won" && !canUndo(w0) && !canMoveOut(w0) && !canAddSlot(w0), "won 后三种道具都不可用");

  // —— 移出 ——
  const m0 = lv([["红", "黄", "蓝", "绿", "红"]]);
  click(m0, 0, 0);
  assert(!canMoveOut(m0) && useMoveOut(m0) === null && m0.itemUses === 0 && car(m0) === "红绿", "移出：车上不足 3 件 → 不可用，不改局面");
  click(m0, 0);
  assert(canMoveOut(m0), "移出：车上刚好 3 件可用");
  const m1 = lv([["红", "红", "黄", "蓝", "绿", "红", "黄"]]); // 顶 → 黄 红 绿 蓝 黄 红 红
  click(m1, 0, 0, 0, 0, 0); // 车：黄 红 绿 蓝 黄
  assert(car(m1) === "黄红绿蓝黄", "进车顺序 " + car(m1));
  const out = useMoveOut(m1)!;
  assert(out.join() === "黄,红,绿" && car(m1) === "蓝黄" && m1.temp.join() === "黄,红,绿" && m1.itemUses === 1, "移出最早 3 件（按进车顺序），余下保序");
  assert(!canMoveOut(m1) && useMoveOut(m1) === null, "暂存区非空 → 不能再移出");
  assert(TEMP_MAX === 3 && m1.temp.length <= TEMP_MAX, "暂存区上限 3");
  // 移出后再进车：不被误判满；从暂存区点回
  const mm = lv([["红", "红", "黄", "黄", "蓝", "蓝", "绿"]]);
  click(mm, 0, 0, 0, 0, 0, 0, 0); // 绿 蓝 蓝 黄 黄 红 红 → 满
  assert(mm.status === "lost" && car(mm) === "绿蓝蓝黄黄红红", "先输 " + car(mm));
  assert(useMoveOut(mm)!.join() === "绿,蓝,蓝" && mm.status === "playing" && mm.car.length === 4, "失败后移出 → 继续玩");
  assert(clickStack(mm, 0) === null, "堆已空：点堆无效");
  assert(mm.status === "playing" && !roomEmpty(mm), "堆空但暂存区没清 → 不算过关");
  // 暂存件放回：占格；放回凑满 3 自动打包（直接构造局面：车 红蓝蓝，暂存 蓝黄红）
  const pk = lv([["紫"]]);
  pk.car = ["红", "蓝", "蓝"]; pk.temp = ["蓝", "黄", "红"];
  assert(clickTemp(pk, 5) === null && clickTemp(pk, -1) === null, "暂存区下标越界无效");
  const rp = clickTemp(pk, 0)!;
  assert(rp.packed && rp.color === "蓝" && car(pk) === "红" && pk.temp.join() === "黄,红" && pk.hist.length === 1, "放回第 3 个蓝：自动打包；算一次点击 " + car(pk));
  useUndo(pk);
  assert(car(pk) === "红蓝蓝" && pk.temp.join() === "蓝,黄,红", "撤回放回的那次点击：件回暂存区");
  // 暂存件放回占格：车 黄黄红红 + 放回 蓝 蓝 绿 → 第 7 件满格判负
  const r1 = clickTemp(mm, 1)!; // 蓝
  assert(r1.color === "蓝" && !r1.packed && car(mm) === "黄黄红红蓝" && mm.temp.join() === "绿,蓝", "放回 1 件（占格）" + car(mm));
  clickTemp(mm, 1);
  assert(mm.status === "playing" && mm.car.length === 6, "车 6/7 仍在玩");
  clickTemp(mm, 0);
  assert(mm.status === "lost" && mm.car.length === 7 && mm.temp.length === 0, "放回到 7/7 且不凑 3 → 判负");
  // 暂存非空时 lost 后不能放回
  assert(clickTemp(mm, 0) === null, "lost 后不能放回");
  // 全清判胜要求暂存区清空：堆空 + 暂存非空 → 仍 playing；放回后车上凑满打包才算过关
  const t1 = lv([["红", "黄", "蓝"], ["紫"]]);
  click(t1, 0, 0, 0); // 车 蓝黄红
  useMoveOut(t1);
  click(t1, 1); // 堆全空
  assert(roomEmpty(t1) === false && t1.stacks.every((x) => x.length === 0) && t1.temp.join() === "蓝,黄,红" && t1.status === "playing", "堆空+暂存非空 → 不算过关");
  clickTemp(t1, 0); clickTemp(t1, 0);
  assert(t1.status === "playing" && t1.temp.length === 1, "暂存没清完 → playing");
  clickTemp(t1, 0);
  assert(roomEmpty(t1) && t1.status === "won" && car(t1) === "紫蓝黄红", "暂存清空且堆空 → won（与原规则一致：全清即胜，不要求车上清空）");

  // —— 加一格 ——（小车 slotCount=3 好构造）
  const p0 = lv([["蓝", "黄", "蓝", "蓝"]], 3); // 顶→ 蓝 蓝 黄 蓝
  click(p0, 0, 0, 0);
  assert(p0.status === "lost" && car(p0) === "蓝蓝黄", "3 格车 3/3 判负");
  assert(canAddSlot(p0) && useAddSlot(p0) && p0.slotCount === 4 && p0.status === "playing" && p0.itemUses === 1, "失败后加一格 → 4 格，继续玩");
  assert(!canAddSlot(p0) && !useAddSlot(p0) && p0.slotCount === 4 && p0.itemUses === 1, "加一格每局最多一次，不计次");
  click(p0, 0);
  assert(p0.status === "won" && car(p0) === "黄", "第 3 个蓝凑满打包 → 车上剩 1 件，堆空 → 过关");
  assert(starsOf(p0, { name: "t", stacks: [], star3MaxPeak: 9 }) === 2, "加一格 1 次 → 2★");
  const p1 = lv([["蓝", "红", "黄", "绿"]], 3); // 顶→ 绿 黄 红 蓝
  click(p1, 0, 0, 0);
  useAddSlot(p1);
  click(p1, 0);
  assert(p1.status === "lost" && p1.car.length === 4 && p1.slotCount === 4, "加一格后 4/4 且不凑 3 → 判负");
  assert(clickStack(p1, 0) === null && !canAddSlot(p1), "判负后不能再点、不能再加格");
  // 加格后撤回：格数保留，不退次数
  assert(canUndo(p1) && useUndo(p1) && p1.slotCount === 4 && p1.itemUses === 2 && p1.status === "playing", "判负后撤回 → 继续玩，格数/次数不退");
  // 不是失败也能提前用；只影响本局
  const a3 = cloneLevel(LEVELS[5]);
  useAddSlot(a3);
  assert(a3.slotCount === 8 && cloneLevel(LEVELS[5]).slotCount === 7, "加一格只影响本局");


  // —— A. 撤回不能越过「移出」（策划 2026-12-08 回复第 2 条）——
  const a1 = lv([["红", "黄", "蓝", "绿", "紫", "橙", "青", "粉"]]); // 顶→粉 青 橙 紫 绿 蓝 黄 红
  click(a1, 0, 0, 0, 0, 0);
  assert(a1.hist.length === 5, "5 次点击 → 历史 5");
  const a1out = useMoveOut(a1)!;
  assert(a1.hist.length === 0 && a1out.join() === "粉,青,橙" && car(a1) === "紫绿" && a1.temp.join() === "粉,青,橙", "移出清空撤回历史");
  assert(!canUndo(a1) && !useUndo(a1) && a1.itemUses === 1, "移出后没再点过 → 撤回不可用（不能把移出撤掉）");
  clickTemp(a1, 0); // 粉回车：车 紫绿粉
  assert(a1.hist.length === 1 && canUndo(a1), "移出后放回 1 件 → 可撤回");
  useUndo(a1);
  assert(car(a1) === "紫绿" && a1.temp.join() === "粉,青,橙" && a1.hist.length === 0 && a1.itemUses === 2, "撤回退到移出之后那一刻（暂存区仍有移出的件）" + car(a1) + "/" + a1.temp.join());
  assert(!canUndo(a1), "退到移出之后那一刻后不可再撤回");
  // 移出后点 4 次 → 撤回 3 步只退 3 次，仍在移出之后；再撤回退回移出之后那一刻
  const a2 = lv([["红", "黄", "蓝", "绿", "紫", "橙"], ["青", "粉"]]);
  click(a2, 0, 0, 0, 0);
  useMoveOut(a2);
  const afterOut = JSON.stringify([a2.stacks, a2.car, a2.temp]);
  click(a2, 0, 0, 1, 1); // 移出后 4 次点击
  useUndo(a2);
  assert(a2.hist.length === 1, "移出后 4 次点击，撤回 3 步 → 历史剩 1");
  useUndo(a2);
  assert(JSON.stringify([a2.stacks, a2.car, a2.temp]) === afterOut && a2.hist.length === 0, "再撤回：不足 3 步 → 退回移出之后那一刻");
  // 加一格不受撤回/移出清空影响
  const ax = lv([["红", "黄", "蓝", "绿", "紫", "橙", "青"]]);
  useAddSlot(ax);
  click(ax, 0, 0, 0, 0);
  useMoveOut(ax);
  assert(ax.slotCount === 8 && ax.hist.length === 0, "移出后加的格保留");
  // —— C. 移出置灰条件：暂存区为空 且 车上 ≥3 件 ——
  const c1 = lv([["红", "黄", "蓝", "绿", "紫", "橙", "青", "粉"]]);
  assert(!canMoveOut(c1), "C：开局车上 0 件 → 移出不可用");
  click(c1, 0); click(c1, 0);
  assert(!canMoveOut(c1), "C：车上 2 件 → 不可用");
  click(c1, 0);
  assert(canMoveOut(c1), "C：暂存空 + 车上 3 件 → 可用");
  useMoveOut(c1);
  assert(!canMoveOut(c1) && c1.temp.length === 3, "C：暂存区非空 → 不可用");
  click(c1, 0, 0, 0);
  assert(c1.car.length >= 3 && c1.temp.length === 3 && !canMoveOut(c1), "C：车上 ≥3 但暂存区非空 → 不可用");

  // —— 星级：三种合计 1 次 2★，≥2 次 1★；没用道具仍按 peak ——
  const sw = () => lv([["红", "红", "红"], ["黄"]]);
  const g1 = sw(); click(g1, 0); useUndo(g1); click(g1, 0, 0, 0, 1);
  assert(g1.status === "won" && g1.itemUses === 1 && starsOf(g1, { name: "s", stacks: [], star3MaxPeak: 9 }) === 2, "用 1 次撤回 → 2★");
  const g2 = sw(); useAddSlot(g2); click(g2, 0); useUndo(g2); click(g2, 0, 0, 0, 1);
  assert(g2.status === "won" && g2.itemUses === 2 && starsOf(g2, { name: "s", stacks: [], star3MaxPeak: 9 }) === 1, "加一格+撤回共 2 次 → 1★");
  const g3 = lv([["红", "红", "红", "黄", "黄", "黄"]]);
  click(g3, 0, 0, 0); // 车空
  assert(useMoveOut(g3) === null && g3.itemUses === 0, "不可用的道具不计次数");
  const g4 = lv([["红", "黄", "蓝"], ["蓝", "黄", "红"], ["黄", "红", "蓝"]]);
  click(g4, 0, 0, 0, 1, 1, 1); // 车：蓝黄红 + 红黄蓝 → 打包一部分…
  const g5 = lv([["红", "红", "红", "黄", "黄", "黄"]]);
  click(g5, 0, 0, 0, 0, 0, 0);
  assert(g5.status === "won" && g5.itemUses === 0 && starsOf(g5, { name: "s", stacks: [], star3MaxPeak: 9 }) === 3, "不用道具、peak ≤ 阈值 → 3★（道具规则不影响原评星）");
  void g4;
}
