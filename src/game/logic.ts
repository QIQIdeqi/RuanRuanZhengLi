/** Pure rules (羊了个羊式): occlusion stacks → truck; 3 same color pack away; truck full = lost. No Laya.
 *  救援道具（策划 L5L8与道具.md §3）：撤回 3 步 / 移出最早 3 件到暂存区 / 加一格；道具库存与广告在表现层，这里只管规则。 */
import { LEVELS as LEVEL_DATA, starsFor, type Level } from "./levels";

export type ColorId = string;

export interface LevelData {
  name: string;
  /** Each stack: bottom → top (last = free top). */
  stacks: ColorId[][];
  /** Truck slots; default SLOT_COUNT. */
  slotCount?: number;
  /** 3 星阈值（levels.ts）：不用道具且 peak ≤ 此值 → 3 星 */
  star3MaxPeak?: number;
}

export const SLOT_COUNT = 7;
export const TEMP_MAX = 3;
/** 道具从第 6 关开放（0 起的下标 5） */
export const ITEMS_FROM_LEVEL = 5;
export const LEVELS: LevelData[] = LEVEL_DATA; // 唯一数据源：levels.ts = /workspace/match3-verify/levels.ts 原样拷贝

export type GameStatus = "playing" | "won" | "lost";

/** 一次点击之前的局面（撤回用） */
export interface Snap {
  stacks: ColorId[][];
  car: ColorId[];
  temp: ColorId[];
}

export interface GameState {
  stacks: ColorId[][];
  /** 暂存区（移出的件），上限 TEMP_MAX；点一下放回车上；没清空不算过关 */
  temp: ColorId[];
  /** 每次点击（含暂存件放回）之前的局面，撤回用 */
  hist: Snap[];
  /** 本关原车格数；slotCount = slotBase + 加一格(0/1) */
  slotBase: number;
  /** Truck contents in arrival order (logic count; visuals may lag). */
  car: ColorId[];
  slotCount: number;
  status: GameStatus;
  /** 本局车上同时最多件数（按自动打包之后计，策划 L1L4 md §7.1） */
  peak: number;
  /** 本局用掉的道具数（三种合计；评星用） */
  itemUses: number;
}

export function cloneLevel(level: LevelData): GameState {
  const n = level.slotCount ?? SLOT_COUNT;
  return { stacks: level.stacks.map((s) => s.slice()), temp: [], hist: [], slotBase: n, car: [], slotCount: n, status: "playing", peak: 0, itemUses: 0 };
}

/** 深拷贝（搜索/对拍用；扩展运算符会让 hist/temp 与原局面共用同一个数组） */
export function cloneState(s: GameState): GameState {
  return { ...s, stacks: s.stacks.map((x) => x.slice()), car: s.car.slice(), temp: s.temp.slice(), hist: s.hist.map((h) => ({ stacks: h.stacks.map((x) => x.slice()), car: h.car.slice(), temp: h.temp.slice() })) };
}

/** 房间清空 = 所有堆空且暂存区空 */
export function roomEmpty(state: GameState): boolean {
  return state.temp.length === 0 && state.stacks.every((s) => s.length === 0);
}

const snap = (s: GameState): Snap => ({ stacks: s.stacks.map((x) => x.slice()), car: s.car.slice(), temp: s.temp.slice() });

/** 一件进车：同色满 3 自动打包；车满判负；全清判胜。 */
function place(state: GameState, color: ColorId): { color: ColorId; packed: boolean } {
  state.car.push(color);
  const packed = state.car.filter((c) => c === color).length === 3;
  if (packed) state.car = state.car.filter((c) => c !== color);
  state.peak = Math.max(state.peak, state.car.length);
  settle(state);
  return { color, packed };
}
/** 按当前车/堆/暂存重判状态 */
function settle(state: GameState): void {
  if (state.car.length >= state.slotCount) state.status = "lost";
  else if (roomEmpty(state)) state.status = "won";
  else state.status = "playing";
}

/** Click item bi of stack si (default: its top). Non-top / empty / not playing → null. Decides pack + win/lose now. */
export function clickStack(state: GameState, si: number, bi?: number): { color: ColorId; packed: boolean } | null {
  const st = state.stacks[si];
  if (state.status !== "playing" || !st || st.length === 0) return null;
  if (bi !== undefined && bi !== st.length - 1) return null;
  state.hist.push(snap(state));
  return place(state, st.pop()!);
}

/** 点暂存区第 k 件：放回车上（和点堆一样占格、可凑 3 打包、可能满格判负；算一次点击，可被撤回）。 */
export function clickTemp(state: GameState, k: number): { color: ColorId; packed: boolean } | null {
  if (state.status !== "playing" || k < 0 || k >= state.temp.length) return null;
  state.hist.push(snap(state));
  return place(state, state.temp.splice(k, 1)[0]);
}

// ———— 道具（playing / lost 都可用：失败那一刻就地用，不重开；won 不可用）————
const itemOk = (s: GameState) => s.status !== "won";

/** 撤回 3 步：回到 3 次点击之前（不足 3 步回到历史起点：开局，或最近一次移出之后那一刻——移出会清空历史）。没有可撤的点击不可用。不退还已用的道具/加的格。 */
export function canUndo(s: GameState): boolean {
  return itemOk(s) && s.hist.length > 0;
}
export function useUndo(s: GameState): boolean {
  if (!canUndo(s)) return false;
  const to = Math.max(0, s.hist.length - 3);
  const h = s.hist[to];
  s.stacks = h.stacks.map((x) => x.slice());
  s.car = h.car.slice();
  s.temp = h.temp.slice();
  s.hist.length = to;
  s.itemUses++;
  settle(s);
  return true;
}

/** 移出：车上最早进车的 3 件 → 暂存区。暂存区为空且车上 ≥3 件才可用。返回被移出的颜色（按进车顺序）。 */
export function canMoveOut(s: GameState): boolean {
  return itemOk(s) && s.temp.length === 0 && s.car.length >= 3;
}
export function useMoveOut(s: GameState): ColorId[] | null {
  if (!canMoveOut(s)) return null;
  const out = s.car.splice(0, 3);
  s.temp.push(...out);
  s.hist.length = 0; // 策划：移出清空撤回历史，撤回最多退到移出之后那一刻
  s.itemUses++;
  settle(s);
  return out;
}

/** 加一格：本局车格 +1（每局最多一次）。 */
export function canAddSlot(s: GameState): boolean {
  return itemOk(s) && s.slotCount === s.slotBase;
}
export function useAddSlot(s: GameState): boolean {
  if (!canAddSlot(s)) return false;
  s.slotCount++;
  s.itemUses++;
  settle(s);
  return true;
}

/** 通关评星（策划 starsFor）；未通关 0 */
export function starsOf(state: GameState, level: LevelData): number {
  if (state.status !== "won") return 0;
  return starsFor({ star3MaxPeak: SLOT_COUNT, ...level } as Level, state.peak, state.itemUses);
}
