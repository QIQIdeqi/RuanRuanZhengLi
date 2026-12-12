const { regClass } = Laya;
import { GameState, ColorId, cloneLevel, clickStack, clickTemp, roomEmpty, starsOf, ITEMS_FROM_LEVEL, canUndo, useUndo, canMoveOut, useMoveOut, canAddSlot, useAddSlot, canAdSlot, useAdSlot, canRevive, useRevive, clearedPct } from "./game/logic";
import { levelAt, prewarm, setPlayerSeed, useHandmadeLevels } from "./game/gen";
import { runLogicCheck } from "./game/logic_check";
import { launchParam, clientPixelsPerStage, requestItemReward, rewardIsPlaceholder, RewardResult, safeInsetsCss } from "./platform";

/** 文案：策划 三消改版L1L4.md §4 / L5L8与道具.md §2（禁用词：死锁、槽位） */
const COPY = {
  BTN_RETRY: "重来",
  BTN_NEXT: "下一关",
  STATUS_TRUCK: (n: number, cap: number) => `货车 ${n}/${cap}`,
  L1_START: "点家具上车，3 件同款就打包",
  L2_BURIED: "上面压着的，要先拿走哦",
  L3_INTRO: "蓝色来啦～先拿最上面的",
  BURIED: "先拿最上面的",
  ITEMS_INTRO: "从这关起有 3 个小道具：车满了就用～",
  ITEM_LOSE_HINT: "\n车满啦，用个小道具腾腾位置？",
  ITEM_AD: "广告看完啦，道具 +1",
  ITEM_AD_PLACEHOLDER: "广告位尚未开放，暂时无法领取",
  ITEM_AD_CANCELLED: "还没看完，本次未获得道具",
  ITEM_AD_FAILED: "广告暂时不可用，请稍后再试",
  ITEM_AD_BUSY: "已有广告正在处理，请稍后再试",
  ITEM_BUSY: "搬工还在路上",
  ITEM_NO_UNDO: "还没有可撤回的操作",
  ITEM_NO_OUT_TEMP: "暂存区还有件，先放回车上",
  ITEM_NO_OUT_CAR: "车上不足 3 件",
  ITEM_NO_SLOT: "这一关已经加过一格啦",
  TEMP_HINT: "暂存区的件，点一下放回车上",
  WIN_L1: "过关！\n两组同款都打包好啦♪",
  WIN_A: "过关！\n打包完成，房间清爽啦♪",
  WIN_B: "过关！\n全部搬走，今天也整整齐齐～",
  CLEARED: (p: number) => `已清理 ${p}%`,
  STAR_GOAL: (n: number) => `三星：不用道具，车上最多同时 ${n} 件`,
  STAR_TOTAL: (n: number) => `已攒 ★${n}，攒星星解锁更多搬工（即将开放）`,
  AD_SLOT: (n: number, free: boolean) => (free ? `免费开\n第${n}格` : `▶看广告\n开第${n}格`),
  AD_SLOT_DONE: (n: number) => `第 ${n} 格打开了，这一关过关前都保留`,
  REVIVE: (free: boolean) => (free ? "免费复活" : "▶ 看广告复活"),
  REVIVE_DONE: (k: number) => `复活！最后 ${k} 件退回暂存区，点它们放回车上`,
  LOSE_A: "车厢塞满啦\n凑不齐就搬不走～",
  LOSE_B: "差一点点\n换个顺序再试试",
  LOSE_L45: "车厢塞满啦\n先把车上有的颜色凑满，\n别什么新颜色都往车上放",
  LOSE_L8: "差一点点\n别一路挖一整列，\n看车上有啥，先找能配对的",
} as const;
// 关名取「第N关 · xxx」后半（随机关没有副标题就用全名）；按 levelIndex 取文案
const levelTitle = (i: number) => levelAt(i).name.split("·")[1]?.trim() ?? levelAt(i).name;
const winCopy = (i: number) => (i === 0 ? COPY.WIN_L1 : i % 2 ? COPY.WIN_A : COPY.WIN_B);
const loseCopy = (i: number) => (i < 3 ? COPY.LOSE_A : [COPY.LOSE_L45, COPY.LOSE_B, COPY.LOSE_L8][i % 3]);

/** RGB 0–1 */
const COLOR_RGB: Record<string, [number, number, number]> = {
  红: [0.906, 0.298, 0.235],
  黄: [0.945, 0.769, 0.059],
  蓝: [0.204, 0.596, 0.859],
  绿: [0.180, 0.800, 0.443],
  紫: [0.608, 0.349, 0.714],
  橙: [0.902, 0.494, 0.133],
};

/** Color → furniture silhouette (greybox readable). */
const FURN_NAME: Record<string, string> = {
  红: "沙发",
  黄: "纸箱",
  蓝: "台灯",
  绿: "书堆",
  紫: "盆栽",
  橙: "筐",
};

const CELL = 1.0;
const GAP = 0.12;
// 底面为 Y=0；v3.1 实体高度（排除描边）。加载时优先取本次 GLB 的顶面锚点。
const FURN_TOP: Record<string, number> = { 红: 1, 黄: 0.5, 蓝: 0.9, 绿: 0.608, 紫: 0.72, 橙: 0.48 };
const STACK_GAP = 0.01; // hairline so faces don't z-fight
const TOP_SCALE_XZ = 1.05;

function stackBaseY(stack: ColorId[], bi: number): number {
  let y = 0;
  for (let j = 0; j < bi; j++) y += (FURN_TOP[stack[j]] ?? 0.6) + STACK_GAP;
  return y;
}

@regClass()
export class Main extends Laya.Script {
  onStart(): void {
    bootMover();
  }
}

/** 搬工 glb（laya.gltf 运行时直载）；加载失败直接抛错，不留回退。 */
let MOVER_RES: any = null;
async function bootMover(): Promise<void> {
  const names = ["mover", "sofa", "box", "lamp", "books", "truck", "packbox", "room"];
  const loaded = await Promise.all(names.map((n) => Laya.loader.load(`res/${n}.glb`)));
  const failed = names.filter((_, i) => !loaded[i]);
  if (failed.length) throw new Error("glb load failed: " + failed.join(",")); // Laya 会在这之前 console.warn 具体原因
  const [mv, sofa, box, lamp, books, truck, packbox, room] = loaded;
  GLB_SCENE.truck = truck;
  GLB_SCENE.packbox = packbox;
  GLB_SCENE.room = room;
  GLB_FURN["绿"] = books;
  MOVER_RES = mv;
  GLB_FURN["红"] = sofa;
  GLB_FURN["黄"] = box;
  GLB_FURN["蓝"] = lamp;
  for (const color of Object.keys(GLB_FURN)) {
    // 两版的锚点均直属无变换的家具根，Blender 会为同名节点追加 .001 等后缀。
    const top = GLB_FURN[color].data.nodes.find((n: { name?: string }) => /^top_socket(?:\.\d+)?$/.test(n.name ?? ""));
    if (top?.translation) FURN_TOP[color] = top.translation[1];
  }
  const sat = launchParam("sat");
  const percent = sat === "100" || sat === "140" ? Number(sat) : 120; // 默认彩度 1.20；?sat=100 回原色
  const palettes: Record<string, Laya.Texture2D> = {};
  if (percent !== 100) {
    const loadPalette = (name: string) => Laya.loader.load(`resources/${name}-sat${percent}.png`, Laya.Loader.TEXTURE2D);
    const [shared, cover] = await Promise.all([loadPalette("furniture"), loadPalette("books")]);
    if (!shared || !cover) throw new Error(`家具彩度 ${percent} 色板加载失败`);
    palettes["红"] = palettes["黄"] = palettes["蓝"] = shared;
    palettes["绿"] = cover;
  }
  startGreybox(percent, palettes);
}
/** 家具 glb（按颜色）；没有的颜色仍用几何拼装 */
const GLB_FURN: Record<string, any> = {};
/** 场景件 glb：货车 / 打包箱 / 房间（共用一张图集） */
const GLB_SCENE: Record<string, any> = {};
const GLB_GAIN = 0.9; // 总控定稿 2026-12-08
/** glb 贴图主色（sRGB 0–1）：描边 = 主色 +0.25（绿不用薄荷色 COLOR_RGB.绿） */
const GLB_MAIN: Record<string, number[]> = { 红: [202 / 255, 63 / 255, 48 / 255], 黄: [241 / 255, 196 / 255, 15 / 255], 蓝: [84 / 255, 159 / 255, 233 / 255], 绿: [79 / 255, 141 / 255, 62 / 255] };
function startGreybox(saturationPercent: number, palettes: Record<string, Laya.Texture2D>): void {
  // 调试 ?slow=N：搬运动画时长 ×N（只影响 tween 时长，不改 logic）
  const SLOW = Math.max(1, Number(launchParam("slow")) || 1);
  // 验收开关：不传参数保留原画面，选型后再改默认值。
  const shadowParam = launchParam("shadow");
  // 默认方向投影 0.55（2026-12-12 选定）；?shadow=none 关掉做对照
  const SHADOW_MODE = shadowParam === "contact" || shadowParam === "none" || shadowParam === "both" ? shadowParam : "directional";
  const DIR_SHADOW = SHADOW_MODE === "directional" || SHADOW_MODE === "both";
  const CONTACT_SHADOW = SHADOW_MODE === "contact" || SHADOW_MODE === "both";
  const shadowK = Number(launchParam("shadowk"));
  const SHADOW_STRENGTH = shadowK >= 0.1 && shadowK <= 1 ? shadowK : 0.55;
  try {
    runLogicCheck();
  } catch (e) {
    console.error(e);
  }

  const W = () => Laya.stage.width;
  const H = () => Laya.stage.height;

  // 每个玩家一个随机种子（首次启动生成并存档），随机关按它出布局；调试 ?seed=N 临时指定
  const SEED_KEY = "ruanruan_seed_v1";
  let playerSeed = 0;
  try { playerSeed = Number(Laya.LocalStorage.getItem(SEED_KEY)) >>> 0; } catch { /* 读不到就新建 */ }
  if (!playerSeed) {
    playerSeed = 1 + Math.floor(Math.random() * 0x7ffffffe);
    try { Laya.LocalStorage.setItem(SEED_KEY, String(playerSeed)); } catch { /* 存不了就只在本次有效 */ }
  }
  setPlayerSeed(Number(launchParam("seed")) >>> 0 || playerSeed);
  if (launchParam("fixed") === "1") useHandmadeLevels(); // 验收脚本：第 2–9 关用旧手做关
  // 调试 ?lv=N（1 起）：直接从第 N 关开局，验收截图用
  let levelIndex = Math.max(0, Math.floor(Number(launchParam("lv")) || 1) - 1);
  // 看广告开的格保留到这一关过关（存关号，过关清掉）；星星按关记最好成绩，合计是以后解锁搬工的货币
  const ADSLOT_KEY = "ruanruan_adslot_v1", STARS_KEY = "ruanruan_stars_v1";
  const store = {
    get: (k: string): string | null => { try { return Laya.LocalStorage.getItem(k); } catch { return null; } },
    set: (k: string, v: string): void => { try { Laya.LocalStorage.setItem(k, v); } catch { /* 存不了就只在本次有效 */ } },
  };
  const newRound = (): GameState => {
    const s = cloneLevel(levelAt(levelIndex));
    if (store.get(ADSLOT_KEY) === String(levelIndex)) useAdSlot(s);
    return s;
  };
  const starBook = (): Record<string, number> => {
    try { const j = JSON.parse(store.get(STARS_KEY) || "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; }
  };
  const starTotal = (): number => { const b = starBook(); return Object.keys(b).reduce((a, k) => a + Math.max(0, Math.min(3, Number(b[k]) | 0)), 0); };
  function onWin(): void {
    const book = starBook();
    book[levelIndex] = Math.max(Number(book[levelIndex]) || 0, starsOf(state, levelAt(levelIndex)));
    store.set(STARS_KEY, JSON.stringify(book));
    if (store.get(ADSLOT_KEY) === String(levelIndex)) store.set(ADSLOT_KEY, "");
  }
  let state: GameState = newRound();
  let roundId = 1;
  let pendingRewardRound: number | null = null;
  let flashMsg = "";
  let flashUntil = 0;
  let stackMeshes: Laya.Sprite3D[][] = [];
  /** 车上表现：按点击顺序，与 logic.car 同序但滞后——在途件 mesh=null 占位；pack>0 = 已被逻辑判定打包，三件都落地后播打包再移除。 */
  type Cargo = { c: ColorId; mesh: Laya.Sprite3D | null; pack: number };
  let cargo: Cargo[] = [];
  let packSeq = 0;
  let packing = 0; // 正在播打包的组数
  let lostAt = 0;
  let cleaned: boolean[] = [];
  let flashCells: number[] = [];

  // —— 3D ——
  const scene = new Laya.Scene3D();
  scene.name = "Room3D";
  Laya.stage.addChild(scene);

  const camera = new Laya.Camera(0, 0.1, 100);
  camera.orthographic = true;
  camera.orthographicVerticalSize = 9.2;
  camera.clearFlag = Laya.CameraClearFlags.SolidColor;
  Laya.stage.bgColor = "#d7a28a"; // 3D 视口以外（顶栏、底栏）也用房外粉，画面填满
  camera.clearColor = new Laya.Color(0.843, 0.635, 0.541, 1); // 房外底色 = 方向一粉 (215,162,138)，直接填显示值
  scene.addChild(camera);

  scene.ambientMode = Laya.AmbientMode.SolidColor;
  scene.ambientColor = new Laya.Color(0.48, 0.457, 0.441); // 0.62→0.48 等比降，拉开明暗

  const lightNode = new Laya.Sprite3D("dirLight");
  const light = lightNode.addComponent(Laya.DirectionLightCom) as Laya.DirectionLightCom;
  light.color = new Laya.Color(1, 0.96, 0.88);
  light.intensity = 1.15;
  if (DIR_SHADOW) {
    light.shadowMode = Laya.ShadowMode.SoftHigh;
    light.shadowResolution = 1024;
    light.shadowDistance = 30;
    light.shadowStrength = SHADOW_STRENGTH;
  }
  lightNode.transform.localRotationEuler = new Laya.Vector3(-50, 30, 0);
  scene.addChild(lightNode);

  // fill light from the opposite side, cooler, keeps shadow sides from going black
  const fillNode = new Laya.Sprite3D("fillLight");
  const fill = fillNode.addComponent(Laya.DirectionLightCom) as Laya.DirectionLightCom;
  fill.color = new Laya.Color(0.75, 0.82, 1.0);
  fill.intensity = 0.55;
  fillNode.transform.localRotationEuler = new Laya.Vector3(-30, -140, 0);
  scene.addChild(fillNode);

  const roomRoot = new Laya.Sprite3D("room");
  // 验收 B：房间包围盒偏左 23.5px(390 宽) → 房间整体沿屏幕右向右移 ≈0.48 世界单位，对齐车口/托盘
  const ROOM_SHIFT = new Laya.Vector3(0.476, 0, 0.058);
  roomRoot.transform.localPosition = ROOM_SHIFT;
  scene.addChild(roomRoot);
  const truckRoot = new Laya.Sprite3D("truck");
  scene.addChild(truckRoot);
  const flyRoot = new Laya.Sprite3D("fly");
  scene.addChild(flyRoot);
  const crewRoot = new Laya.Sprite3D("crew");
  scene.addChild(crewRoot);
  let doorPos = { x: 0.4, z: 2.05 }; // front entrance facing truck (+z)
  // mover pool = 4（77 拍板）：每名搬工独立 busy，点托盘有 idle 才进槽派工
  const CREW_N = 4;
  const crewBusyFlags: boolean[] = [false, false, false, false];
  let animGen = 0; // 重来/下一关 +1，旧 carry 回调作废
  const heldMeshes = new Set<Laya.Sprite3D>(); // 已派工、尚未投放销毁的家具：重建房间时保留
  const pendingRoomPickups = new Map<Laya.Sprite3D, number>(); // 仍留在房间的已接单件，取走前继续遮住下层外观
  const crewBusyAny = () => crewBusyFlags.some(Boolean);
  let crewLogged = -1;
  const logCrew = () => {
    const n = crewBusyFlags.filter(Boolean).length;
    if (n !== crewLogged) {
      crewLogged = n;
      console.log(`RR_CREW ${n}/4`);
    }
  };
  const idleMover = () => crewBusyFlags.indexOf(false);
  // 同列连点：只排队、不锁点。每 stack 一个 pickup FIFO（每次 carry 一张 ticket），队首才能伸手 pickup；
  // 后派搬工先到堆边 staging 旁候，队首抬走离堆后放锁叫醒下一名。
  const stackPickupQ: object[][] = [];
  const stackPickupWait: Array<Array<() => void>> = [];

  // —— 2D UI ——
  const ui = new Laya.Sprite();
  ui.name = "UI";
  Laya.stage.addChild(ui);

  const title = makeText("软软整理", 36, "#ffffff");
  const subtitle = makeText("", 20, "#e8e0d5");
  const status = makeText("", 22, "#ffffff");
  const banner = makeText("", 46, "#ffffff");
  banner.bold = true;
  banner.leading = 12;
  const hud = new Laya.Sprite();
  ui.addChild(hud);
  ui.addChild(title);
  ui.addChild(subtitle);
  ui.addChild(status);
  ui.addChild(banner);

  const overlay = new Laya.Sprite();
  overlay.mouseEnabled = false; // mask must never steal button hits
  ui.addChild(overlay);

  /** Force-unlock carry / fly locks so 重来/下一关 never soft-lock. */
  function abortAnims(): void {
    animGen++;
    crewBusyFlags.fill(false);
    logCrew();
    for (const q of [...stackPickupQ, ...stackPickupWait]) if (q) q.length = 0; // 原地清空：在途 carry 手里的 pq 引用仍指向同一数组
    for (const e of cargo) if (e.mesh) Laya.Tween.killAll(e.mesh.transform, false);
    cargo = [];
    packing = 0;
    for (const m of heldMeshes) {
      // 搬工手里/飞行中的家具：重来时丢掉，避免残留在新局面
      if (!m.destroyed) {
        m.removeSelf();
        m.destroy();
      }
    }
    heldMeshes.clear();
    pendingRoomPickups.clear();
    try {
      Laya.Tween.killAll(flyRoot, false);
    } catch (_) {}
    try {
      for (let i = 0; i < flyRoot.numChildren; i++) {
        const ch = flyRoot.getChildAt(i) as Laya.Sprite3D;
        Laya.Tween.killAll(ch, false);
        Laya.Tween.killAll(ch.transform, false);
      }
    } catch (_) {}
    try {
      for (let i = 0; i < crewRoot.numChildren; i++) {
        const ch = crewRoot.getChildAt(i) as Laya.Sprite3D;
        Laya.Tween.killAll(ch, false);
        Laya.Tween.killAll(ch.transform, false);
      }
    } catch (_) {}
    clearChildren(flyRoot);
    Laya.Tween.killAll(truckRoot.transform, false);
    truckRoot.transform.localPosition = new Laya.Vector3(0, 0, 0);
    departPhase = 0;
    departArmed = false;
    Laya.timer.clearAll(DEPART_FX);
    stopWave();
  }

  // —— 通关离场：整个 truckRoot 连货驶向车头一侧（+X）；播完或离场开始后的新轻点才出结算 ——
  const DEPART_X = 14; // 35° 旋转、最大缩放下仍在画面外
  let departPhase: 0 | 1 | 2 = 0; // 0 未开 / 1 行驶中 / 2 已离场
  let departArmed = false; // 离场开始后有过新的按下，松手才算跳过
  const DEPART_FX = {}; // 离场点缀的定时器归属
  /** 车尾粉色软烟团：从排气侧（-X 车尾）冒出，膨胀上飘后缩没。 */
  let PUFF_MATS: Laya.UnlitMaterial[] = [];
  function spawnTailPuff(): void {
    if (!PUFF_MATS.length) PUFF_MATS = [[1, 0.78, 0.86], [1, 0.86, 0.9], [0.98, 0.7, 0.8]].map(([r, g, b]) => { const m = glowMat(r, g, b); m.lock = true; return m; });
    const t = truckRoot.transform.localPosition;
    const x = t.x - truckHalf() - 0.1, z = TRUCK_Z + 0.15 + (Math.random() - 0.5) * 0.5;
    const p = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createSphere(0.5, 10, 10));
    p.meshRenderer.sharedMaterial = PUFF_MATS[Math.floor(Math.random() * PUFF_MATS.length)];
    p.meshRenderer.castShadow = p.meshRenderer.receiveShadow = false;
    const s0 = 0.32 + Math.random() * 0.18;
    p.transform.localPosition = new Laya.Vector3(x, 0.35, z);
    p.transform.localScale = new Laya.Vector3(s0, s0, s0);
    flyRoot.addChild(p);
    const s1 = s0 * 2.2;
    Laya.Tween.create(p.transform)
      .to("localPositionX", x - 0.5 - Math.random() * 0.4).to("localPositionY", 0.9 + Math.random() * 0.4)
      .to("localScaleX", s1).to("localScaleY", s1).to("localScaleZ", s1)
      .duration(380 * SLOW).ease("quadOut")
      .then(() => {
        if (p.destroyed) return;
        Laya.Tween.create(p.transform).to("localScaleX", 0.01).to("localScaleY", 0.01).to("localScaleZ", 0.01)
          .duration(260 * SLOW).then(() => { if (!p.destroyed) p.destroy(); });
      });
  }
  /** 搬工挥手：停掉动画机，转身朝车，右臂举起左右摆；重来/下一关时恢复。 */
  let waving = false;
  function startWave(): void {
    waving = true;
    // 先落到 idle 姿势再冻结动画机（直接停会回到绑定姿势，露出模型里的托板）；面朝镜头略偏车头方向
    for (let i = 0; i < crewRoot.numChildren; i++) {
      const m = crewRoot.getChildAt(i) as Laya.Sprite3D;
      if (rigs[i]) playClip(rigs[i], "idle");
      m.transform.localRotationEulerY = 25;
    }
    Laya.timer.frameOnce(2, DEPART_FX, () => {
      if (!waving) return;
      for (let i = 0; i < crewRoot.numChildren; i++) if (rigs[i]) rigs[i].an.enabled = false;
      Laya.timer.frameLoop(1, DEPART_FX, waveStep);
    });
  }
  const armRest = new WeakMap<Laya.Sprite3D, Laya.Quaternion>();
  function armPose(bone: Laya.Sprite3D, deg: number): Laya.Quaternion {
    let rest = armRest.get(bone);
    if (!rest) { rest = bone.transform.localRotation.clone(); armRest.set(bone, rest); }
    const q = new Laya.Quaternion(), out = new Laya.Quaternion();
    Laya.Quaternion.createFromAxisAngle(new Laya.Vector3(0, 0, 1), (deg * Math.PI) / 180, q);
    Laya.Quaternion.multiply(q, rest, out);
    return out;
  }
  function waveStep(): void {
    const t = Laya.timer.currTimer / 1000;
    for (let i = 0; i < crewRoot.numChildren; i++) {
      const m = crewRoot.getChildAt(i) as Laya.Sprite3D;
      const up = findNode(m, "upperarm.R"), fore = findNode(m, "forearm.R");
      const ph = t * Math.PI * 2 * 2.2 + i * 0.9;
      // 以 idle 姿势为基准绕父节点 Z 轴外抬（右臂在 -X 侧，负角朝外上）；前臂来回摆
      if (up) up.transform.localRotation = armPose(up, -(135 + 15 * Math.sin(ph)));
      if (fore) fore.transform.localRotation = armPose(fore, -30 * Math.sin(ph + 0.6));
      m.transform.localPositionY = Math.max(0, Math.sin(ph * 0.5)) * 0.06; // 小跳
    }
  }
  function stopWave(): void {
    if (!waving) return;
    waving = false;
    for (let i = 0; i < crewRoot.numChildren; i++) {
      const m = crewRoot.getChildAt(i) as Laya.Sprite3D;
      m.transform.localPositionY = 0;
      if (rigs[i]) rigs[i].an.enabled = true;
    }
  }
  function startDepart(): void {
    departPhase = 1;
    departArmed = false;
    hideBubble();
    const gen = animGen;
    const tr = truckRoot.transform;
    const live = () => gen === animGen && departPhase === 1;
    const drive = 1700 * SLOW;
    console.log("RR_DEPART start", levelIndex, 600 * SLOW + drive);
    startWave();
    Laya.timer.once(120 * SLOW, DEPART_FX, () => live() && Laya.timer.loop(70 * SLOW, DEPART_FX, () => live() && spawnTailPuff()));
    Laya.Tween.create(tr).to("localPositionY", -0.03).duration(300 * SLOW).ease("quadOut").then(() => {
      if (!live()) return;
      Laya.Tween.create(tr).to("localPositionY", 0).to("localPositionX", -0.08).duration(300 * SLOW).ease("quadOut").then(() => {
        if (!live()) return;
        Laya.Tween.create(tr).to("localPositionX", DEPART_X).duration(drive).ease("quadIn").then(() => live() && finishDepart(false));
      });
    });
  }
  function finishDepart(skipped: boolean): void {
    if (departPhase !== 1) return;
    Laya.Tween.killAll(truckRoot.transform, false);
    truckRoot.transform.localPosition = new Laya.Vector3(DEPART_X, 0, 0);
    departPhase = 2;
    Laya.timer.clearAll(DEPART_FX);
    console.log("RR_DEPART done", skipped ? "skipped" : "played");
    renderUI();
  }
  Laya.stage.on(Laya.Event.MOUSE_DOWN, null, () => { if (departPhase === 1) departArmed = true; });
  Laya.stage.on(Laya.Event.MOUSE_UP, null, () => { if (departPhase === 1 && departArmed) finishDepart(true); });

  // —— 引导气泡（表现层；不动规则）——
  let l1EverLost = false;
  let tutorialColor: ColorId | null = null;
  let lastLanded: Cargo | null = null; // 首关「X 已上车」只认这一件仍在车格里
  let tutorialPacked = false;
  let guideStack = -1;
  let pairHintShown = false;
  let bubbleMatch: ColorId | null = null;
  let buriedHintShown = false;
  const bubble = new Laya.Sprite();
  bubble.mouseEnabled = false;
  bubble.visible = false;
  const bubbleTx = makeText("", 30, "#5a3d1a");
  bubbleTx.bold = true;
  bubble.addChild(bubbleTx);
  ui.addChild(bubble);
  let bubbleUntil = 0; // 0 = 常驻
  const showBubble = (text: string, ms = 0, match: ColorId | null = null) => {
    bubbleTx.text = text;
    bubbleMatch = match;
    bubble.visible = true;
    bubbleUntil = ms > 0 ? Date.now() + ms : 0;
    Laya.timer.clearAll(bubble);
    if (ms > 0) Laya.timer.once(ms, bubble, () => renderUI());
  };
  const hideBubble = () => {
    Laya.timer.clearAll(bubble);
    bubble.visible = false;
    bubbleMatch = null;
  };
  const packFeedback = makeText("", 34, "#fff3c4");
  ui.addChild(packFeedback);
  const starGoal = makeText("", 22, "#f0e6d8");
  ui.addChild(starGoal);
  const guideDots = new Laya.Sprite();
  guideDots.mouseEnabled = false;
  ui.addChild(guideDots);
  const guideArrow = new Laya.Sprite();
  guideArrow.mouseEnabled = false;
  guideArrow.visible = false;
  ui.addChild(guideArrow);

  function loadLevel(i: number): void {
    if (levelIndex === 0 && state.status === "lost") l1EverLost = true;
    hideBubble();
    abortAnims();
    levelIndex = i;
    state = newRound();
    roundId++;
    pendingRewardRound = null;
    flashMsg = "";
    cleaned = [];
    flashCells = [];
    tutorialColor = null;
    lastLanded = null;
    tutorialPacked = false;
    guideStack = -1;
    pairHintShown = false;
    Laya.timer.clearAll(packFeedback);
    packFeedback.text = "";
    buriedHintShown = false;
    if (levelIndex === 2) showBubble(COPY.L3_INTRO, 2500);
    if (levelIndex === ITEMS_FROM_LEVEL && !packGranted) showBubble(COPY.ITEMS_INTRO, 3500);
    grantPack();
    buildTruckBody();
    rebuildRoom(true);
    ensureCrew();
    renderUI();
    // 分帧预生成下一关（每帧试一个候选），点「下一关」时不卡
    Laya.timer.clear(null, prewarmNext);
    Laya.timer.frameLoop(1, null, prewarmNext);
  }
  function prewarmNext(): void {
    if (prewarm(levelIndex + 1)) Laya.timer.clear(null, prewarmNext);
  }
  const btnRestart = makeButton(COPY.BTN_RETRY, () => loadLevel(levelIndex));
  const btnNext = makeButton(COPY.BTN_NEXT, () => {
    loadLevel(levelIndex + 1);
  });
  ui.addChild(btnRestart);
  ui.addChild(btnNext);
  ui.mouseEnabled = true;
  btnRestart.mouseEnabled = true;
  btnNext.mouseEnabled = true;

  function makeText(t: string, size: number, color: string): Laya.Text {
    const tx = new Laya.Text();
    tx.text = t;
    tx.fontSize = size;
    tx.color = color;
    tx.bold = size >= 30;
    tx.align = "center";
    tx.width = 700;
    return tx;
  }

  function makeButton(label: string, onClick: () => void): Laya.Sprite {
    const sp = new Laya.Sprite();
    sp.mouseEnabled = true;
    const g = sp.graphics;
    const redraw = (pressed: boolean) => {
      g.clear();
      const fill = pressed ? "#6a8f7a" : "#7fb392";
      g.drawRoundRect(0, 0, 210, 78, 28, 28, 28, 28, fill, "#ffffff", 3);
      g.drawRoundRect(6, 6, 198, 66, 24, 24, 24, 24, pressed ? "#5e8570" : "#8fc2a0", null, 0);
    };
    redraw(false);
    const tx = makeText(label, 28, "#1a2e22");
    tx.width = 210;
    tx.height = 78;
    tx.valign = "middle";
    tx.bold = true;
    sp.addChild(tx);
    sp.size(210, 78);
    sp.on(Laya.Event.MOUSE_DOWN, sp, () => redraw(true));
    sp.on(Laya.Event.MOUSE_UP, sp, () => redraw(false));
    sp.on(Laya.Event.CLICK, sp, onClick);
    return sp;
  }

  function clearChildren(node: Laya.Sprite3D): void {
    for (let i = node.numChildren - 1; i >= 0; i--) {
      const c = node.getChildAt(i) as Laya.Sprite3D;
      if (node === roomRoot && heldMeshes.has(c)) continue; // 并行搬运：别的搬工还没拿起的家具不能销毁
      c.removeSelf();
      c.destroy();
    }
  }

  /** Self-lit color: ignores scene lights, used for the clean-floor glow. */
  function glowMat(r: number, g: number, b: number): Laya.UnlitMaterial {
    const m = new Laya.UnlitMaterial();
    m.albedoColor = new Laya.Color(r, g, b, 1);
    return m;
  }

  // —— 场景件 glb（货车 / 打包箱 / 房间）共用一张图集：克隆材质按名缓存（lock 防随节点销毁被释放），贴图共用同一个 texture ——
  const SCENE_MATS: Record<string, Laya.Material> = {};
  let ATLAS_TEX: any = null;
  const GAIN_F = Math.pow(GLB_GAIN, 2.2); // baseColorFactor 基准 = GAIN^2.2
  function sceneMat(src: Laya.Material): Laya.Material {
    const key = (src as any).name as string;
    let m = SCENE_MATS[key];
    if (!m) {
      m = src.clone() as Laya.Material;
      m.lock = true;
      const tex = m.getTexture("u_BaseColorTexture");
      if (tex) { if (!ATLAS_TEX) ATLAS_TEX = tex; else m.setTexture("u_BaseColorTexture", ATLAS_TEX); }
      SCENE_MATS[key] = m;
    }
    return m;
  }
  function setFactor(m: Laya.Material | undefined, r: number, g = r, b = r): void {
    m?.setVector4("u_BaseColorFactor", new Laya.Vector4(r, g, b, 1));
  }
  function useSceneMats(n: Laya.Sprite3D): void {
    const mr = n.getComponent(Laya.MeshRenderer) as Laya.MeshRenderer;
    if (mr) {
      mr.sharedMaterials = mr.sharedMaterials.map(sceneMat);
      mr.castShadow = false;
      mr.receiveShadow = DIR_SHADOW && n.name === "floor_body";
    }
    for (let i = 0; i < n.numChildren; i++) useSceneMats(n.getChildAt(i) as Laya.Sprite3D);
  }
  function findNode(n: Laya.Sprite3D, name: string): Laya.Sprite3D | null {
    if (n.name === name) return n;
    for (let i = 0; i < n.numChildren; i++) {
      const r = findNode(n.getChildAt(i) as Laya.Sprite3D, name);
      if (r) return r;
    }
    return null;
  }

  function boxPart(
    parent: Laya.Sprite3D,
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    material: Laya.Material
  ): Laya.MeshSprite3D {
    const m = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createBox(sx, sy, sz));
    m.meshRenderer.sharedMaterial = material;
    m.meshRenderer.castShadow = m.meshRenderer.receiveShadow = false;
    m.transform.localPosition = new Laya.Vector3(x, y, z);
    parent.addChild(m);
    return m;
  }

  // —— 第 2 关起同色提示：某色已有 2 件落车（未进打包批次），该色可点的顶件（含暂存区）描边用本色呼吸；一次只提示一种颜色 ——
  let litColor: ColorId | null = null;
  const PAIR_MATS: Record<string, Laya.UnlitMaterial> = {};
  function pairMat(color: string): Laya.UnlitMaterial {
    let m = PAIR_MATS[color];
    if (!m) {
      m = glowMat(1, 1, 1);
      m.cull = Laya.RenderState.CULL_FRONT;
      m.lock = true;
      PAIR_MATS[color] = m;
    }
    return m;
  }
  function pairColor(): ColorId | null {
    if (levelIndex === 0 || state.status !== "playing") return null;
    const covered = new Set(pendingRoomPickups.values());
    const tops: (ColorId | undefined)[] = state.stacks.map((s, si) => covered.has(si) ? undefined : s[s.length - 1]);
    const free = tops.concat(state.temp);
    const n: Record<string, number> = {};
    for (const e of cargo) {
      if (!e.mesh || e.pack) continue; // 在途件、已判打包的不算
      n[e.c] = (n[e.c] ?? 0) + 1;
      if (n[e.c] === 2 && free.indexOf(e.c) >= 0) return e.c;
    }
    return null;
  }
  const pairShells: Laya.Sprite3D[] = []; // 本轮提示色的描边壳，呼吸时一起变粗
  const plainShells: Laya.Sprite3D[] = []; // 普通可点件的描边壳（相机定下来后统一重算粗细）
  function breathePair(): void {
    const m = litColor && PAIR_MATS[litColor];
    if (!m) return;
    const rgb = GLB_MAIN[litColor!];
    const p = 0.5 + 0.5 * Math.sin((Laya.timer.currTimer / 1000) * Math.PI * 2); // 1 秒一呼一吸
    // 暗相：本色压暗到 0.55；亮相：混到 90% 白。描边同时在 OUTLINE_T ~ 1.9 倍之间变粗
    const lo = 0.55, k = p * 0.9;
    const c = new Laya.Color(rgb[0] * lo + (1 - rgb[0] * lo) * k, rgb[1] * lo + (1 - rgb[1] * lo) * k, rgb[2] * lo + (1 - rgb[2] * lo) * k, 1);
    // Laya 的 Unlit 走 u_BaseColorFactor；只改 albedoColor 不会刷新到着色器
    m.albedoColor = c;
    m.setVector4("u_BaseColorFactor", new Laya.Vector4(c.r, c.g, c.b, 1));
    for (const sh of pairShells) if (!sh.destroyed && sh.parent) fitShell(sh, PAIR_PX * (1 + 0.35 * p), sh.parent as Laya.Sprite3D);
  }
  /** 描边按屏幕像素给：普通件每侧 2px，提示件每侧 4px；?outline=N 可覆盖，用来出对照图。 */
  const OUT_PX = Math.max(0.5, Math.min(12, Number(launchParam("outline")) || 2));
  const PAIR_PX = OUT_PX * 2;
  const shellBase = new WeakMap<Laya.Sprite3D, { pos: Laya.Vector3; c: Laya.Vector3; e: Laya.Vector3; bot: number; px: number }>();
  /** 屏幕像素 → 世界单位：正交相机下每世界单位 = H / 视野高 个像素（模型带 100 倍缩放，相机算的就是最终世界）。 */
  const pxToWorld = (px: number) => (px * Math.max(0.01, camera.orthographicVerticalSize)) / H();
  /** 网格世界包围盒最低点（y）：算描边贴地时要抬多少。 */
  function meshBottom(n: Laya.Sprite3D, mesh: Laya.Mesh): number {
    const pts: Laya.Vector3[] = [];
    try { mesh.getPositions(pts); } catch (_) { pts.length = 0; }
    if (!pts.length) mesh.bounds.getCorners(pts);
    const w = new Laya.Vector3();
    let lo = Infinity;
    for (const p of pts) { Laya.Vector3.transformCoordinate(p, n.transform.worldMatrix, w); lo = Math.min(lo, w.y); }
    return lo;
  }
  function fitShell(sh: Laya.Sprite3D, px: number, body: Laya.Sprite3D): void {
    let b = shellBase.get(sh);
    if (!b) {
      const mesh = (sh.getComponent(Laya.MeshFilter) as Laya.MeshFilter)?.sharedMesh;
      if (!mesh) return;
      b = { pos: sh.transform.localPosition.clone(), c: mesh.bounds.getCenter().clone(), e: mesh.bounds.getExtent().clone(), bot: meshBottom(sh, mesh), px };
      shellBase.set(sh, b);
    }
    b.px = px;
    const t = pxToWorld(px);
    const sx = (b.e.x + t) / b.e.x, sy = (b.e.y + t) / b.e.y, sz = (b.e.z + t) / b.e.z;
    sh.transform.localScale = new Laya.Vector3(sx, sy, sz);
    // 竖直方向：缩放后底边会下移 t，把它抬回去，描边贴地不外扩（否则被地板切掉）
    const dy = (sy - 1) * (b.bot - b.pos.y);
    sh.transform.localPosition = new Laya.Vector3(b.pos.x - (sx - 1) * b.c.x, b.pos.y - (sy - 1) * b.c.y - dy, b.pos.z - (sz - 1) * b.c.z);
  }

  const originalRoomTextures = new WeakMap<Laya.Sprite3D, [Laya.Material, Laya.BaseTexture][]>();
  /** 书页单独调亮度；描边子树只用剔除正面的纯色材质。 */
  function addGlbFurniture(root: Laya.Sprite3D, color: string, k: number, freeTop: boolean, dim: boolean, showOutline: boolean, pair: boolean): void {
    const kp = (dim ? 0.55 : freeTop ? 0.95 : 0.8) * GLB_GAIN;
    const palette = showOutline && !dim ? palettes[color] : undefined;
    if (palette) originalRoomTextures.set(root, []);
    const walk = (n: Laya.Sprite3D, outline?: Laya.UnlitMaterial) => {
      if (n.name === "outline_shell") {
        n.active = showOutline;
        if (!showOutline) return;
        fitShell(n, pair ? PAIR_PX : OUT_PX, n.parent as Laya.Sprite3D);
        if (pair) pairShells.push(n); else plainShells.push(n);
        const rgb = GLB_MAIN[color];
        outline = pair ? pairMat(color) : color === "黄" ? glowMat(1, 0.93, 0.55) : glowMat(Math.min(1, rgb[0] + 0.25), Math.min(1, rgb[1] + 0.25), Math.min(1, rgb[2] + 0.25));
        outline.cull = Laya.RenderState.CULL_FRONT;
      }
      const mr = n.getComponent(Laya.MeshRenderer) as Laya.MeshRenderer;
      if (mr) {
        if (outline) {
          mr.sharedMaterials = mr.sharedMaterials.map(() => outline);
        } else {
          mr.sharedMaterials = mr.sharedMaterials.map((m0) => {
            const m = m0.clone() as Laya.Material;
            const f = Math.pow(m0.name === "pages_mat" ? kp : k * GLB_GAIN, 2.2);
            m.setVector4("u_BaseColorFactor", new Laya.Vector4(f, f, f, 1));
            // 只替换可点房内家具的本体色板。书页、描边、暗档和车上货物均走原材质。
            if (palette && m0.name !== "pages_mat") {
              originalRoomTextures.get(root).push([m, m0.getTexture("u_BaseColorTexture")]);
              m.setTexture("u_BaseColorTexture", palette);
            }
            if (dim) {
              const a = Math.min(0.25, 0.18 * Math.pow(GLB_GAIN / 1.15, 2.2)), tex = m.getTexture("u_BaseColorTexture");
              if (tex) { m.setTexture("u_EmissionTexture", tex); m.setDefine(Laya.Shader3D.getDefineByName("EMISSIONMAP"), true); }
              m.setDefine(Laya.Shader3D.getDefineByName("EMISSION"), true);
              m.setVector3("u_EmissionFactor", new Laya.Vector3(a, a, a));
            }
            return m;
          });
        }
      }
      for (let i = 0; i < n.numChildren; i++) walk(n.getChildAt(i) as Laya.Sprite3D, outline);
    };
    const s = GLB_FURN[color].create() as Laya.Sprite3D;
    walk(s);
    root.addChild(s);
  }

  function setFurnitureShadow(n: Laya.Sprite3D, cast: boolean): void {
    const body = cast && n.name !== "outline_shell";
    const mr = n.getComponent(Laya.MeshRenderer) as Laya.MeshRenderer;
    if (mr) { mr.castShadow = body; mr.receiveShadow = false; }
    for (let i = 0; i < n.numChildren; i++) setFurnitureShadow(n.getChildAt(i) as Laya.Sprite3D, body);
  }

  let contactMat: Laya.UnlitMaterial | null = null;
  function addContactShadow(base: Laya.Sprite3D, floorY: number, si: number): void {
    // 只取底部 0.06 格的实体顶点，不能把沙发靠背、灯罩或描边算进脚印。
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    const p = new Laya.Vector3(), footY = base.transform.position.y + 0.06;
    const walk = (n: Laya.Sprite3D) => {
      if (n.name === "outline_shell") return;
      const mesh = (n.getComponent(Laya.MeshFilter) as Laya.MeshFilter)?.sharedMesh;
      if (mesh) {
        const vertices: Laya.Vector3[] = [];
        mesh.getPositions(vertices);
        for (const v of vertices) {
          Laya.Vector3.transformCoordinate(v, n.transform.worldMatrix, p);
          if (p.y > footY) continue;
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
          minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        }
      }
      for (let i = 0; i < n.numChildren; i++) walk(n.getChildAt(i) as Laya.Sprite3D);
    };
    walk(base);
    if (!Number.isFinite(minX)) return;
    if (!contactMat) {
      const size = 128, pixels = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
        const radius = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
        const t = Math.max(0, Math.min(1, (1 - radius) / 0.4));
        pixels[(y * size + x) * 4 + 3] = Math.round(255 * 0.16 * t * t * (3 - 2 * t));
      }
      const tex = new Laya.Texture2D(size, size, Laya.TextureFormat.R8G8B8A8, false, false);
      tex.setPixelsData(pixels, false, false);
      tex.filterMode = Laya.FilterMode.Bilinear;
      tex.wrapModeU = tex.wrapModeV = Laya.WrapMode.Clamp;
      tex.lock = true;
      contactMat = glowMat(1, 1, 1);
      contactMat.renderMode = Laya.UnlitMaterial.RENDERMODE_TRANSPARENT;
      contactMat.albedoTexture = tex;
      contactMat.lock = true;
    }
    const shadow = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createPlane(maxX - minX + 0.20, maxZ - minZ + 0.20));
    shadow.name = "contact_shadow_" + si;
    shadow.meshRenderer.sharedMaterial = contactMat;
    shadow.meshRenderer.castShadow = shadow.meshRenderer.receiveShadow = false;
    roomRoot.addChild(shadow);
    shadow.transform.position = new Laya.Vector3((minX + maxX) / 2, floorY + 0.003, (minZ + maxZ) / 2);
  }

  /** cargo=true：车上的货（含 slot_7）——颜色用可搬顶档，但不加描边、不加接触影、不放大。 */
  function makeFurniture(color: ColorId, dim: boolean, freeTop: boolean, cargo = false, pair = false): Laya.Sprite3D {
    const root = new Laya.Sprite3D("furn_" + color);
    const buriedK = color === "蓝" ? 0.55 : 0.3; // 被压台灯仍能辨认细杆与灯罩
    const k = (dim ? buriedK : freeTop ? 1.15 : 0.78) * (color === "黄" ? 0.85 : 1);
    const showOutline = freeTop && !cargo;
    // 接地影按堆统一生成，顶件仍只靠描边区分。
    addGlbFurniture(root, color, k, freeTop, dim, showOutline, pair && showOutline);
    setFurnitureShadow(root, DIR_SHADOW && !cargo);
    return root;
  }

  /**
   * 堆在房间里的落点（room 局部坐标，按堆数取；表现层，logic 只认 stacks）。
   * 6 堆 = L1（红左黄右）；3/4/5 堆前后两排错开，前排落在后排两列之间，避免挡住后排顶件。
   */
  const STACK_POS: Record<number, [number, number][]> = {
    3: [[-0.8, -0.9], [0.9, -0.6], [0.1, 0.75]],
    4: [[-1.0, -0.95], [0.5, -0.95], [-0.25, 0.55], [1.25, 0.55]],
    5: [[-1.1, -1.0], [0.2, -1.0], [1.5, -1.0], [-0.45, 0.5], [0.85, 0.5]],
    6: [[-1.05, -0.8], [-1.05, 0.45], [0.2, -0.8], [0.2, 0.45], [1.45, -0.8], [1.45, 0.45]],
  };

  /** room 局部坐标（家具/地垫/火花挂 roomRoot 用）；搬工用 stackWorldPos（+ROOM_SHIFT）。 */
  /** 暂存区 3 个位（room 局部坐标，房间右侧一列——前排会被货车挡；表现层）。si ≥ 堆数 的「伪堆」下标 = 堆数 + 位序。 */
  const TEMP_POS: [number, number][] = [[2.45, -0.9], [2.45, 0.05], [2.45, 1.0]];
  const TEMP_S = 0.62; // 暂存件缩放
  let tempMeshes: Laya.Sprite3D[] = [];
  function stackLocalPos(si: number): { x: number; z: number } {
    const n = levelAt(levelIndex).stacks.length;
    if (si >= n) { const t = TEMP_POS[si - n]; return { x: t[0], z: t[1] * ROOM_K }; }
    const p = STACK_POS[n]?.[si];
    if (p) return { x: p[0], z: p[1] * ROOM_K };
    const span = n * (CELL + GAP) - GAP;
    return { x: -span / 2 + si * (CELL + GAP) + CELL / 2, z: 0 };
  }
  const MOVER_S = 1.2; // 搬工默认 1.2×（1.0 偏小被家具挡，1.3 笨重）
  const MOVER_R = 0.27 * MOVER_S; // 搬工占地半径（glb 身体 x ±0.268）
  /** 堆占地半径：底层家具 + 轮廓描边，按几何/glb 外沿 */
  const FOOT_R: Record<string, number> = { 红: 0.55, 黄: 0.49, 蓝: 0.43, 绿: 0.45 };
  function footR(si: number): number {
    if (si >= state.stacks.length) return 0.45; // 暂存位
    return FOOT_R[state.stacks[si]?.[0]] ?? 0.55;
  }

  function stackWorldPos(si: number): { x: number; z: number } {
    const p = stackLocalPos(si);
    return { x: p.x + ROOM_SHIFT.x, z: p.z + ROOM_SHIFT.z };
  }

  // —— 货车：slotCount 格，每格宽 BAY_W（含两侧各半块隔板）；truckRoot 在原点，local = world ——
  const TRUCK_STRETCH = 1.15;
  const BAY_W = 0.6 * TRUCK_STRETCH;
  // —— 版面：顶部让开刘海/胶囊、底部让开 Home 横条；长屏把房间沿纵深拉长、卡车跟着下移，竖向空间填满 ——
  const SAFE = (() => { const c = safeInsetsCss(), k = W() / Math.max(1, Laya.Browser.clientWidth); return { top: Math.round(c.top * k), bot: Math.round(c.bottom * k) }; })();
  const VIEW_TOP = 130 + SAFE.top;
  const BOTTOM_BAR = 220 + SAFE.bot; // 状态行 + 底部按钮
  const NEED_W = 6.9; // 房间左墙外缘到右侧驾驶室，两侧各留一点边（搬工已全部移到车下方）
  const BASE_SIZE = 9.2; // 最高堆关卡在原房间深度下需要的竖向视野
  /** 房间纵深倍率：按屏幕竖向富余算，富余的 90% 用来加深房间（前后各加 ROOM_DZ），上限 +1.6。 */
  const ROOM_DZ = (() => {
    const aspect = W() / Math.max(220, H() - VIEW_TOP - BOTTOM_BAR);
    return Math.max(0, Math.min(1.6, ((NEED_W / aspect - BASE_SIZE) * 0.9) / 1.618));
  })();
  const ROOM_K = 1 + ROOM_DZ / 2.45; // 原房间半深 2.45
  const TRUCK_Z = 3.32 + ROOM_DZ;
  const BAY_Z = TRUCK_Z + 0.5;
  const BAY_Y = 0.45; // 格垫顶面
  const CARGO_W = 0.55; // 拓宽后格内净宽 0.606，两侧各留约 0.028。
  // v3.1 实体宽、默认 54° 镜头下轮廓居中所需 Z 偏移、最前端 Z（模型单位，排除描边）。
  const cargoFit: Record<ColorId, { width: number; centerZ: number; front: number }> = {
    红: { width: 1, centerZ: 0.399, front: 0.5 },
    黄: { width: 0.5, centerZ: 0.182, front: 0.25 },
    蓝: { width: 0.6069, centerZ: 0.364, front: 0.25 },
    绿: { width: 0.8510, centerZ: 0.200, front: 0.3311 },
  };
  const TRUCK_N = 7; // 货车 glb 的格数（加一格的第 8 件放车尾托架 slot_7 上，场景件 md §4.2）
  const truckHalf = () => 2.31 * TRUCK_STRETCH; // v3.1 货厢外缘

  function bayWorldPos(i: number): Laya.Vector3 {
    const p = bayParent(i).transform.position;
    return new Laya.Vector3(p.x, p.y + bayLift(i), p.z);
  }

  /** 车体和七个锚点使用同一横向倍率，第八格保留模型的尾板锚点。 */
  let truckSlots: Laya.Sprite3D[] = [];
  let cargoRoof: Laya.Sprite3D | null = null;
  let tailgate: Laya.Sprite3D | null = null, slot7: Laya.Sprite3D | null = null;
  function buildTruckBody(): void {
    clearChildren(truckRoot);
    const t = GLB_SCENE.truck.create() as Laya.Sprite3D;
    useSceneMats(t);
    setFactor(SCENE_MATS.truck_mat, GAIN_F);
    t.transform.localPosition = new Laya.Vector3(0, 0, TRUCK_Z);
    // 仅拉宽货厢与分隔板。车头等比保留，锚点和待机位置跟随新格距。
    for (const name of ["truck_body", "cargo_near_wall", "cargo_roof"]) {
      const part = findNode(t, name);
      if (part) part.transform.localScaleX *= TRUCK_STRETCH;
    }
    const cab = findNode(t, "cab_assembly");
    if (cab) cab.transform.localPositionX += truckHalf() - 2.31;
    const shell = findNode(t, "outline_shell");
    if (shell) shell.active = false; // 货车不可点，描边壳默认隐藏
    cargoRoof = findNode(t, "cargo_roof");
    if (cargoRoof) cargoRoof.active = false; // 玩法镜头从上方看货厢
    tailgate = findNode(t, "tailgate_ext");
    slot7 = findNode(t, "slot_7");
    if (!tailgate || !slot7) throw new Error("truck.glb 缺 tailgate_ext / slot_7");
    tailgate.active = false; // 用了 +1 格才放下
    truckRoot.addChild(t);
    truckSlots = [];
    if (state.slotBase > TRUCK_N) throw new Error(`本关车格 ${state.slotBase} > 货车 glb ${TRUCK_N} 格`);
    for (let i = 0; i < TRUCK_N; i++) {
      const sl = findNode(t, `slot_${i}`);
      if (!sl) throw new Error(`truck.glb 缺 slot_${i}`);
      sl.transform.localPositionX *= TRUCK_STRETCH;
      truckSlots.push(sl);
    }
    let worst = 0;
    truckSlots.forEach((sl, i) => {
      const p = sl.transform.position;
      worst = Math.max(worst, Math.abs(p.x - (i - 3) * BAY_W), Math.abs(p.y - BAY_Y), Math.abs(p.z - BAY_Z));
    });
    console.log("RR_TRUCK_SLOTS", truckSlots.length, "max |slot-bayWorldPos|", worst.toFixed(4));
    if (worst > 0.01) throw new Error("truck.glb slot 与 bayWorldPos 不一致");
    lockNodes = [];
    refreshLocks();
  }

  /** 没开的车格（slotCount..6）盖深色板 + 金色小锁；开格后重画。挂在 truckRoot 下，离场时跟车走。 */
  let lockNodes: Laya.Sprite3D[] = [];
  let lockMats: Laya.UnlitMaterial[] = [];
  function refreshLocks(): void {
    for (const n of lockNodes) if (!n.destroyed) n.destroy();
    lockNodes = [];
    if (!lockMats.length) lockMats = [[0.36, 0.31, 0.29], [0.98, 0.8, 0.36]].map(([r, g, b]) => {
      const m = glowMat(r, g, b);
      m.setVector4("u_BaseColorFactor", new Laya.Vector4(r, g, b, 1));
      m.lock = true;
      return m;
    });
    const o = truckRoot.transform.position;
    for (let i = state.slotCount; i < TRUCK_N; i++) {
      const p = truckSlots[i].transform.position;
      const root = new Laya.Sprite3D("slot_lock_" + i);
      root.transform.localPosition = new Laya.Vector3(p.x - o.x, p.y - o.y, p.z - o.z);
      boxPart(root, BAY_W * 0.86, 0.05, 0.82, 0, 0.03, 0, lockMats[0]);
      boxPart(root, 0.2, 0.16, 0.06, 0, 0.14, 0.2, lockMats[1]);
      truckRoot.addChild(root);
      lockNodes.push(root);
    }
  }

  /** 打包表现尚未腾位时，临时叠在最后一个已启用的格子上。 */
  function bayParent(i: number): Laya.Sprite3D {
    const k = Math.min(i, state.slotCount - 1);
    return k === TRUCK_N && slot7 ? slot7 : truckSlots[k];
  }
  const bayLift = (i: number) => Math.max(0, i + 1 - state.slotCount) * 0.85;
  const cargoScale = (color: ColorId) => cargoFit[color] ? CARGO_W / cargoFit[color].width : 0.5;
  function cargoOffsetZ(color: ColorId, i: number): number {
    const fit = cargoFit[color];
    if (!fit) return 0;
    const s = cargoScale(color);
    const offset = fit.centerZ * s;
    // +1 托架只有 0.79 深，给前沿留出 0.035，确保货物整件落在板上。
    return i >= TRUCK_N && state.slotCount > TRUCK_N ? Math.min(offset, 0.36 - fit.front * s) : offset;
  }

  // 对位核对：车上件实际坐标 vs 隔板/侧墙内面围出的格子中心（口径 dx/dz≈0）
  function logBayAlign(i: number): void {
    const e = cargo[i];
    if (!e?.mesh || e.mesh.destroyed || i > TRUCK_N) return;
    const b = bayWorldPos(i);
    const sp = bayParent(i).transform.position;
    const v = e.mesh.transform.position;
    const targetZ = b.z + cargoOffsetZ(e.c, i);
    console.log(
      "RR_BAY_ALIGN", i, e.c, "visual", `(${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)})`, "bay", `(${b.x.toFixed(3)},${b.y.toFixed(3)},${b.z.toFixed(3)})`,
      "dx", (v.x - b.x).toFixed(3), "dy", (v.y - b.y).toFixed(3), "dz", (v.z - targetZ).toFixed(3), "slot-bay dx", (sp.x - b.x).toFixed(3), "dz", (sp.z - b.z).toFixed(3),
      "yaw", camYaw.toFixed(1), "pitch", camPitch.toFixed(1),
    );
  }

  /** 车上已落地件按当前序号就位（打包移除后补齐：后面的件滑到前面的格子）。 */
  function placeCargo(): void {
    cargo.forEach((e, i) => {
      if (!e.mesh || e.mesh.destroyed) return;
      const par = bayParent(i), tr = e.mesh.transform;
      const y = bayLift(i), z = cargoOffsetZ(e.c, i);
      if (e.mesh.parent === par && Math.abs(tr.localPositionX) < 1e-3 && Math.abs(tr.localPositionY - y) < 1e-3 && Math.abs(tr.localPositionZ - z) < 1e-3) return;
      const gen = animGen;
      Laya.Tween.killAll(tr, false);
      if (e.mesh.parent !== par) { // 补齐：换到新格 slot 下，世界坐标不跳
        const w = tr.position.clone();
        e.mesh.removeSelf();
        par.addChild(e.mesh);
        tr.position = w;
      }
      Laya.Tween.create(tr).to("localPositionX", 0).to("localPositionY", y).to("localPositionZ", z).duration(200 * SLOW)
        .then(() => gen === animGen && logBayAlign(cargo.indexOf(e)));
    });
  }

  /** 在第 i 格 slot 下生成车上小件（land / 撤回重建共用）。 */
  function mountCargo(e: Cargo, i: number): void {
    const m = makeFurniture(e.c, false, true, true);
    const s = cargoScale(e.c);
    m.transform.localScale = new Laya.Vector3(s, s, s);
    m.transform.localPosition = new Laya.Vector3(0, bayLift(i), cargoOffsetZ(e.c, i));
    bayParent(i).addChild(m);
    e.mesh = m;
  }

  /** 搬工放下货：在本件当前序号的格 slot 下生成车上小件，再看能否打包。 */
  function land(e: Cargo): void {
    const i = cargo.indexOf(e);
    if (i < 0 || e.mesh) return;
    mountCargo(e, i);
    if (levelIndex === 0) lastLanded = e;
    logBayAlign(i);
    tryPack(e.pack);
    renderUI();
  }

  /** 打包箱 glb：本体 GAIN^2.2；tier_tag 因子 = (家具色×1.1×GAIN)^2.2 / 0.83（贴图白 ≈0.83），按颜色缓存。 */
  const TAG_MATS: Record<string, Laya.Material> = {};
  function makePack(color: ColorId): Laya.Sprite3D {
    const box = GLB_SCENE.packbox.create() as Laya.Sprite3D;
    useSceneMats(box);
    setFactor(SCENE_MATS.pack_mat, GAIN_F);
    const tag = findNode(box, "tier_tag");
    const mesh = tag && (findNode(tag, "tier_tag_body") ?? tag);
    const renderer = mesh?.getComponent(Laya.MeshRenderer);
    const base = renderer?.sharedMaterial;
    if (!renderer || !base || base !== SCENE_MATS.pack_tag_mat)
      throw new Error("packbox.glb 的 tier_tag 色条缺少使用 pack_tag_mat 的 MeshRenderer");
    let m = TAG_MATS[color];
    if (!m) {
      m = base.clone() as Laya.Material;
      m.lock = true;
      const c = GLB_MAIN[color]; // 色条取家具 glb 主色
      const f = c.map((v) => Math.pow(Math.min(1, v * 1.1 * GLB_GAIN), 2.2) / 0.83);
      setFactor(m, f[0], f[1], f[2]);
      TAG_MATS[color] = m;
    }
    renderer.sharedMaterial = m;
    return box;
  }

  /** 逻辑已判打包的 3 件都落地 → 挤到中间合成纸箱飞走，其余件往前补齐。 */
  function tryPack(id: number): void {
    const g = id ? cargo.filter((x) => x.pack === id) : [];
    if (g.length !== 3 || g.some((x) => !x.mesh)) return;
    const gen = animGen;
    packing++;
    console.log("RR_PACK", g[0].c, "slots", g.map((x) => cargo.indexOf(x)).join(","));
    const mid = g[1].mesh!.transform.position.clone();
    for (const x of g) {
      const w = x.mesh!.transform.position.clone(); // 挤向中间：先从 slot 摘到 truckRoot（原点，局部=世界），世界坐标不跳
      x.mesh!.removeSelf();
      truckRoot.addChild(x.mesh!);
      x.mesh!.transform.position = w;
      Laya.Tween.killAll(x.mesh!.transform, false);
      Laya.Tween.create(x.mesh!.transform)
        .to("localPositionX", mid.x).to("localPositionY", mid.y + 0.25).to("localPositionZ", mid.z)
        .to("localScaleX", 0.3).to("localScaleY", 0.3).to("localScaleZ", 0.3)
        .duration(260 * SLOW);
    }
    Laya.timer.once(260 * SLOW, null, () => {
      if (gen !== animGen) return;
      // 打包纸箱 glb（scale 1）：色条 tier_tag 染成被打包家具的颜色，往上往后飞走
      const box = makePack(g[0].c);
      box.transform.localPosition = new Laya.Vector3(mid.x, mid.y + 0.1, mid.z);
      flyRoot.addChild(box);
      for (const x of g) x.mesh!.destroy();
      cargo = cargo.filter((x) => g.indexOf(x) === -1);
      if (levelIndex === 0 && g[0].c === tutorialColor && !tutorialPacked) {
        tutorialPacked = true;
        packFeedback.text = `打包成功！${tutorialColor}${FURN_NAME[tutorialColor]}腾出 3 个车位`;
        Laya.timer.once(2000, packFeedback, () => {
          if (gen !== animGen) return;
          packFeedback.text = "";
          renderUI();
        });
      }
      spawnPickupPuff(mid.x, mid.y, mid.z);
      const tr = box.transform;
      Laya.Tween.create(tr).to("localPositionY", mid.y + 0.9).duration(180 * SLOW).then(() => {
        if (gen !== animGen || box.destroyed) return;
        Laya.Tween.create(tr)
          .to("localPositionY", mid.y + 4.5).to("localPositionZ", mid.z - 2.5)
          .to("localScaleX", 0.35).to("localScaleY", 0.35).to("localScaleZ", 0.35)
          .duration(420 * SLOW)
          .then(() => {
            if (!box.destroyed) box.destroy();
            if (gen !== animGen) return;
            packing--;
            renderUI();
          });
      });
      placeCargo();
      renderUI();
    });
  }

  const WALL_K = 1.6; // 墙/窗/画框正对镜头，主光几乎打不到，baseColorFactor 在代码里补 ×1.6
  /** 地板和左右墙沿 Z 拉长；后墙、前矮墙、门和墙上/地上摆件按 Z 外移（不变形）。 */
  function stretchRoomDepth(n: Laya.Sprite3D): void {
    if (ROOM_K === 1) return;
    if (n.name === "floor" || n.name === "wall_left" || n.name === "wall_right_low") {
      n.transform.localScaleZ *= ROOM_K;
      return;
    }
    if (n.getComponent(Laya.MeshRenderer)) {
      const p = n.transform.position;
      n.transform.position = new Laya.Vector3(p.x, p.y, ROOM_SHIFT.z + (p.z - ROOM_SHIFT.z) * ROOM_K);
      return;
    }
    for (let i = 0; i < n.numChildren; i++) stretchRoomDepth(n.getChildAt(i) as Laya.Sprite3D);
  }
  function rebuildRoom(_hard: boolean): void {
    clearChildren(roomRoot);
    stackMeshes = [];
    tempMeshes = [];
    const coveredStacks = new Set(pendingRoomPickups.values());
    litColor = pairColor();
    pairShells.length = 0;
    plainShells.length = 0;
    if (litColor) Laya.timer.frameLoop(1, PAIR_MATS, breathePair); // 只在有提示时跑
    else Laya.timer.clear(PAIR_MATS, breathePair);

    const stacks = state.stacks;
    const lv = levelAt(levelIndex);

    // 房间 glb（地板/墙/门/窗/床/书架/装饰）：材质克隆缓存，baseColorFactor = GAIN^2.2 × boost（全清后 ×1.18），墙/窗/画框再 ×1.6
    const allClear = roomEmpty(state);
    const boost = allClear ? 1.18 : 1;
    const room = GLB_SCENE.room.create() as Laya.Sprite3D;
    useSceneMats(room);
    setFactor(SCENE_MATS.room_mat, GAIN_F * boost);
    setFactor(SCENE_MATS.room_wall_mat, GAIN_F * boost * WALL_K);
    roomRoot.addChild(room);
    doorPos = { x: 0.35 + ROOM_SHIFT.x, z: 1.95 * ROOM_K + ROOM_SHIFT.z }; // door_frame 在 (0.35, 2.35)，门内 0.4
    stretchRoomDepth(room);

    // per-cell floor pads: cleaned cell = lighter wood + white rim; just-cleared = bright flash
    stacks.forEach((stack, si) => {
      if (stack.length === 0 && !cleaned[si] && levelAt(levelIndex).stacks[si]?.length) {
        cleaned[si] = true;
        flashCells.push(si);
      }
      if (!cleaned[si]) return;
      const { x, z } = stackLocalPos(si);
      const flashing = flashCells.indexOf(si) !== -1;
      if (flashing) {
        // brief clean glow: soft halo + bright core
        boxPart(roomRoot, CELL * 1.55, 0.012, CELL * 1.55, x, 0.004, z, glowMat(1.0, 0.93, 0.72));
        boxPart(roomRoot, CELL * 1.2, 0.02, CELL * 1.2, x, 0.012, z, glowMat(1.0, 0.98, 0.86));
        boxPart(roomRoot, CELL * 0.9, 0.03, CELL * 0.9, x, 0.022, z, glowMat(1.0, 1.0, 0.97));
      }
    });

    stacks.forEach((stack, si) => {
      const col: Laya.Sprite3D[] = [];
      const { x, z } = stackLocalPos(si);
      stack.forEach((c, bi) => {
        const isTop = bi === stack.length - 1 && !coveredStacks.has(si);
        const hot = isTop && c === litColor;
        const furn = makeFurniture(c, !isTop, isTop, false, hot);
        const y = stackBaseY(stack, bi);
        furn.transform.localPosition = new Laya.Vector3(x, y, z);
        roomRoot.addChild(furn);
        col.push(furn);
      });
      stackMeshes.push(col);
    });
    if (CONTACT_SHADOW) {
      const floor = findNode(room, "floor_body")?.getComponent(Laya.MeshRenderer) as Laya.MeshRenderer;
      if (!floor) throw new Error("room.glb 缺少 floor_body 接影地板");
      const bases = stackMeshes.map((col) => col[0]);
      // 最后一件已接单但未拿走时仍落地，不能按逻辑空堆提前删影。
      for (const [mesh, si] of pendingRoomPickups) {
        if (!bases[si] || mesh.transform.position.y < bases[si].transform.position.y) bases[si] = mesh;
      }
      bases.forEach((base, si) => { if (base) addContactShadow(base, floor.bounds.getMax().y, si); });
    }

    // 暂存区：道具开放的关里常驻 3 个浅色底垫；里面的件缩小摆在垫上，可点（按可搬顶样式描边）
    if (levelIndex >= ITEMS_FROM_LEVEL) {
      TEMP_POS.forEach(([x, z]) => {
        boxPart(roomRoot, 0.8, 0.012, 0.8, x, 0.004, z, glowMat(1.0, 0.93, 0.76));
        boxPart(roomRoot, 0.68, 0.02, 0.68, x, 0.012, z, glowMat(0.62, 0.46, 0.34));
      });
      state.temp.forEach((c, k) => {
        const furn = makeFurniture(c, false, true, false, c === litColor);
        furn.transform.localScale = new Laya.Vector3(TEMP_S, TEMP_S, TEMP_S);
        furn.transform.localPosition = new Laya.Vector3(TEMP_POS[k][0], 0.02, TEMP_POS[k][1]);
        roomRoot.addChild(furn);
        tempMeshes.push(furn);
      });
    }

    // 按关卡初始数据定框（局中堆变矮不缩放镜头）
    const maxH = Math.max(...lv.stacks.map((s) => s.length), 1);
    camBaseSize = Math.max(9, 7.6 + maxH * 0.32) + 1.618 * ROOM_DZ;
    // 最高堆顶（初始数据）：放大时镜头上移，保证它不出框
    towerTops = lv.stacks.map((st, si) => {
      const p = stackWorldPos(si);
      const last = st.length - 1;
      const height = last < 0 ? 0 : stackBaseY(st, last) + FURN_TOP[st[last]];
      return new Laya.Vector3(p.x, height, p.z);
    });
    applyCamView();
    // 相机尺寸到这里才定：按最终视野把描边重算成固定像素宽
    for (const sh of plainShells) if (!sh.destroyed) fitShell(sh, OUT_PX, sh.parent as Laya.Sprite3D);
    for (const sh of pairShells) if (!sh.destroyed) fitShell(sh, PAIR_PX, sh.parent as Laya.Sprite3D);
  }

  /** 搬工 glb 实例：5 段动画 + hand_socket。lift/drop 不循环（loader 默认全循环）。 */
  type Rig = { an: Laya.Animator; sock: Laya.Sprite3D; clip: string; carrying: boolean };
  const rigs: Rig[] = [];
  const rigOfTr = new Map<Laya.Transform3D, Rig>();
  function makeMover(): Laya.Sprite3D {
    const root = MOVER_RES.create() as Laya.Sprite3D;
    root.name = "mover";
    let an: Laya.Animator | null = null;
    let sock: Laya.Sprite3D | null = null;
    const walkTree = (n: Laya.Sprite3D) => {
      const mr = n.getComponent(Laya.SkinnedMeshRenderer) || n.getComponent(Laya.MeshRenderer);
      if (mr) { mr.castShadow = false; mr.receiveShadow = false; }
      if (!an) an = n.getComponent(Laya.Animator) as Laya.Animator;
      if (n.name === "hand_socket") sock = n;
      for (let i = 0; i < n.numChildren; i++) walkTree(n.getChildAt(i) as Laya.Sprite3D);
    };
    walkTree(root);
    if (!an || !sock) throw new Error("mover.glb: Animator or hand_socket missing");
    const layer = (an as Laya.Animator).getControllerLayer();
    for (const c of ["lift", "drop"]) layer.getAnimatorState(c).clip.islooping = false;
    const rig: Rig = { an: an as Laya.Animator, sock: sock as Laya.Sprite3D, clip: "", carrying: false };
    rigs.push(rig);
    rigOfTr.set(root.transform, rig);
    return root;
  }
  const LIFT_SP = 2; // lift 0.75s → 0.375s；家具在 ~0.2s 挂上手
  const DROP_SP = 2; // drop 0.625s → 0.31s；家具在 ~0.165s 摘下
  const LIFT_HANG = 200, LIFT_END = 375, DROP_HANG = 165;
  const WALK_V = 1.6; // walk 一周期 0.5s 迈 2 步 ≈ 1.6 单位/秒（按移动速度调播放速度防滑步）
  function playClip(r: Rig, clip: string, speed = 1): void {
    r.an.speed = speed;
    if (r.clip === clip && clip !== "lift" && clip !== "drop") return;
    r.clip = clip;
    if (clip === "lift" || clip === "drop") r.an.play(clip);
    else r.an.crossFade(clip, 0.1);
  }

  /** Idle spots beside the mint truck (outside room, camera/+z side). */
  function truckHome(side: number): Laya.Vector3 {
    // 四名搬工都站在车下方，让出车左侧的横向空间给房间放大。
    const spots: [number, number][] = [[-1.95, TRUCK_Z + 2.65], [-1, TRUCK_Z + 2.65], [1, TRUCK_Z + 2.65], [1.95, TRUCK_Z + 2.65]];
    const p = spots[side] || spots[0];
    return new Laya.Vector3(p[0], 0, p[1]);
  }

  function faceToward(tr: Laya.Transform3D, x: number, z: number): void {
    tr.localRotationEulerY = Math.atan2(x - tr.localPositionX, z - tr.localPositionZ) * (180 / Math.PI);
  }

  function tweenXZ(tr: Laya.Transform3D, x: number, z: number, ms: number, then?: () => void): void {
    faceToward(tr, x, z);
    const rig = rigOfTr.get(tr);
    if (rig) {
      const v = Math.hypot(x - tr.localPositionX, z - tr.localPositionZ) / (ms * SLOW / 1000);
      playClip(rig, rig.carrying ? "carry_walk" : "walk", Math.min(3, Math.max(0.8, v / WALK_V)));
    }
    const gen = animGen;
    const tw = Laya.Tween.create(tr).to("localPositionX", x).to("localPositionZ", z).duration(ms * SLOW);
    if (then) tw.then(() => {
      if (gen !== animGen) return;
      then();
    });
  }

  /** White puff ring at pickup — same beat as item vanishing into hands. */
  function spawnPickupPuff(x: number, y: number, z: number): void {
    for (let i = 0; i < 6; i++) {
      const p = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createBox(0.16, 0.16, 0.16));
      p.meshRenderer.sharedMaterial = glowMat(1, 1, 1);
      p.meshRenderer.castShadow = p.meshRenderer.receiveShadow = false;
      const ang = (i / 6) * Math.PI * 2;
      p.transform.localPosition = new Laya.Vector3(x + Math.cos(ang) * 0.12, y + 0.2, z + Math.sin(ang) * 0.12);
      flyRoot.addChild(p);
      const tr = p.transform;
      Laya.Tween.create(tr)
        .to("localPositionX", x + Math.cos(ang) * 0.55)
        .to("localPositionY", y + 0.55)
        .to("localPositionZ", z + Math.sin(ang) * 0.55)
        .to("localScaleX", 0.04)
        .to("localScaleY", 0.04)
        .to("localScaleZ", 0.04)
        .duration(280 * SLOW)
        .then(() => {
          p.removeSelf();
          p.destroy();
        });
    }
  }

  function ensureCrew(): Laya.Sprite3D[] {
    while (crewRoot.numChildren < CREW_N) { const m = makeMover(); m.transform.localScale = new Laya.Vector3(MOVER_S, MOVER_S, MOVER_S); crewRoot.addChild(m); }
    const crew: Laya.Sprite3D[] = [];
    for (let i = 0; i < CREW_N; i++) {
      const m = crewRoot.getChildAt(i) as Laya.Sprite3D;
      if (!crewBusyFlags[i]) {
        m.transform.localPosition = truckHome(i);
        m.transform.localRotationEulerY = 0;
        rigs[i].carrying = false;
        playClip(rigs[i], "idle");
      }
      crew.push(m);
    }
    return crew;
  }

  /**
   * Carry loop beats (~1.5s):
   * 1 approach truck→door→pile | 2 pickup puff+hand | 3 egress→outside | 4 deposit bay | 5 return idle@truck
   */
  function carryOne(mesh: Laya.Sprite3D, si: number, e: Cargo, done: () => void, moverIdx: number): void {
    const mover = ensureCrew()[moverIdx];
    const home = truckHome(moverIdx);
    const gen = animGen;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      rigs[moverIdx].carrying = false;
      playClip(rigs[moverIdx], "idle");
      crewBusyFlags[moverIdx] = false;
      logCrew();
      heldMeshes.delete(mesh);
      done();
    };
    const live = () => gen === animGen; // 重来/下一关后旧回调不再推进
    const { x, z } = stackWorldPos(si);
    const door = new Laya.Vector3(doorPos.x, 0, doorPos.z);
    // 拿取点：堆占地边缘外侧，距离 = 堆占地半径 + 搬工半径 + 空隙，方向 = 堆 → 门口（+z 偏门一侧）
    const dl = Math.hypot(door.x - x, door.z - z) || 1;
    const dx = (door.x - x) / dl, dz = (door.z - z) / dl;
    const R = footR(si) + MOVER_R + 0.08;
    const pile = new Laya.Vector3(x + dx * R, 0, z + dz * R);
    // 落点按放下那一刻的序号算（前面打包移除后会往前补）
    const bayNow = () => bayWorldPos(Math.max(0, cargo.indexOf(e)));
    const mtr = mover.transform;
    crewBusyFlags[moverIdx] = true;
    logCrew();
    heldMeshes.add(mesh);
    const pq = (stackPickupQ[si] ||= []);
    const ahead = pq.length; // 前面还有几名搬工要在这堆 pickup（cascade 同人多件也算）
    const ticket = {};
    pq.push(ticket);
    let releasedStack = false;
    const releaseStack = () => {
      if (releasedStack) return;
      releasedStack = true;
      const i = pq.indexOf(ticket);
      if (i < 0) return;
      pq.splice(i, 1);
      if (i === 0) stackPickupWait[si]?.shift()?.();
    };
    const isHead = () => pq[0] === ticket;
    // staging 点：堆旁按排队位次错开（第 1 名候补在 pile 右侧 0.75）
    // 旁候位：沿门外方向再往外排，间距 = 2×搬工半径 + 空隙
    const stagingFor = (k: number) => new Laya.Vector3(pile.x + dx * (2 * MOVER_R + 0.15) * k, 0, pile.z + dz * (2 * MOVER_R + 0.15) * k);
    const worldP = mesh.destroyed ? new Laya.Vector3(pile.x, 0.3, pile.z) : mesh.transform.position.clone();

    // 1) approach（队首去取货位 pile；后派去堆边 staging）
    const k0 = ahead;
    const firstStop = k0 === 0 ? pile : stagingFor(k0);
    const afterArrive = () => {
      if (!live()) return;
      if (isHead()) {
        const atPile = Math.abs(mtr.localPositionX - pile.x) < 0.01 && Math.abs(mtr.localPositionZ - pile.z) < 0.01;
        if (atPile) pickup();
        else tweenXZ(mtr, pile.x, pile.z, 160, () => live() && pickup());
        return;
      }
      console.log("RR_STAGE", moverIdx, si, Math.round(Laya.timer.currTimer));
      playClip(rigs[moverIdx], "idle");
      (stackPickupWait[si] ||= []).push(afterArrive); // 旁候：队首离堆时被叫醒
    };
    tweenXZ(mtr, door.x, door.z, 180, () => {
      tweenXZ(mtr, firstStop.x, firstStop.z, 220, afterArrive);
    });
    const pickup = () => {
        console.log("RR_PICKUP", moverIdx, si, Math.round(Laya.timer.currTimer));

        // 2) pickup：面向家具，播 lift；~0.2s 挂到 hand_socket，播完再出门
        const rig = rigs[moverIdx];
        mtr.localRotationEulerY = Math.atan2(x - mtr.localPositionX, z - mtr.localPositionZ) * (180 / Math.PI);
        playClip(rig, "lift", LIFT_SP / SLOW);
        Laya.timer.once(LIFT_HANG * SLOW, null, () => {
          if (!live()) return; // abortAnims 已解锁；勿调 done 以免新关被旧回调 rebuild
          spawnPickupPuff(x, Math.max(0.3, worldP.y * 0.5), z);
          rig.carrying = true;
          if (!mesh.destroyed) {
            setFurnitureShadow(mesh, false);
            // 待取件挂手时才离开房间表现；待取期间及下层揭开仍随原有时序。
            for (const [mat, tex] of originalRoomTextures.get(mesh) ?? []) mat.setTexture("u_BaseColorTexture", tex);
            originalRoomTextures.delete(mesh);
            mesh.removeSelf();
            rig.sock.addChild(mesh);
            const shell = findNode(mesh, "outline_shell");
            if (shell) shell.active = false;
            mesh.transform.localPosition = new Laya.Vector3(0, 0, 0); // socket = 箱底中心，家具原点在底面
            mesh.transform.localRotationEuler = new Laya.Vector3(0, 0, 0);
            mesh.transform.localScale = new Laya.Vector3(0.45, 0.45, 0.45);
            const hp = mesh.transform.position;
            console.log("RR_HANG", moverIdx, "mesh@socket", hp.x.toFixed(2), hp.y.toFixed(2), hp.z.toFixed(2));
          }
          // 家具已挂到手上，才解除它对房间下层外观和引导目标的遮挡。
          if (pendingRoomPickups.delete(mesh)) {
            rebuildRoom(true);
            renderUI();
          }
          Laya.timer.once((LIFT_END - LIFT_HANG) * SLOW, null, () => {
            if (!live()) return;
            // 3) egress
            tweenXZ(mtr, door.x, door.z, 200, () => {
              releaseStack(); // 已离堆：放同列 pickup 锁，叫醒旁候的下一名
              console.log("RR_RELEASE", moverIdx, si, Math.round(Laya.timer.currTimer));
              tweenXZ(mtr, bayNow().x, TRUCK_Z - 1.10, 220, () => {
                // 4) deposit：面向车槽，播 drop；~0.165s 家具离手，再飞进槽
                const b0 = bayNow();
                mtr.localRotationEulerY = Math.atan2(b0.x - mtr.localPositionX, b0.z - mtr.localPositionZ) * (180 / Math.PI);
                playClip(rig, "drop", DROP_SP / SLOW);
                Laya.timer.once(DROP_HANG * SLOW, null, () => {
                  if (!live()) return;
                  rig.carrying = false;
                  const deposited = () => {
                    land(e);
                    tweenXZ(mtr, home.x, home.z, 240, () => {
                      mtr.localRotationEulerY = 0;
                      finish();
                    });
                  };
                  if (mesh.destroyed) {
                    deposited();
                    return;
                  }
                  const tr = mesh.transform;
                  const start = tr.position.clone(), startScale = tr.getWorldLossyScale().clone(), startRot = tr.rotation.clone();
                  mesh.removeSelf();
                  flyRoot.addChild(mesh);
                  tr.localPosition = start;
                  tr.localRotation = startRot;
                  tr.localScale = startScale;
                  const s = cargoScale(e.c), finalScale = new Laya.Vector3(s, s, s);
                  const scale = new Laya.Vector3(), rotation = new Laya.Quaternion();
                  const flight = { t: 0 };
                  let lastTravel = 0;
                  Laya.Tween.create(flight, mesh).to("t", 1).duration(420 * SLOW).onUpdate(() => {
                    if (!live() || mesh.destroyed) return;
                    const i = cargo.indexOf(e), bay = bayWorldPos(i);
                    // 先在车外抬过 1.62 高的前壁，再飞向格心并落到底板。
                    const t = flight.t, high = Math.max(1.78, start.y, bay.y + 0.4);
                    const rise = Math.min(1, t / 0.25), drop = Math.max(0, (t - 0.66) / 0.34);
                    const travel = Math.max(0, (t - 0.22) / 0.78);
                    // 途中若打包腾出了格子，从当前位置继续追新格，最后一帧仍与装车位置重合。
                    const step = lastTravel < 1 ? (travel - lastTravel) / (1 - lastTravel) : 1;
                    lastTravel = travel;
                    tr.localPositionX += (bay.x - tr.localPositionX) * step;
                    tr.localPositionZ += (bay.z + cargoOffsetZ(e.c, i) - tr.localPositionZ) * step;
                    tr.localPositionY = start.y + (high - start.y) * rise + (bay.y - high) * drop;
                    Laya.Vector3.lerp(startScale, finalScale, t, scale);
                    Laya.Quaternion.slerp(startRot, Laya.Quaternion.DEFAULT, t, rotation);
                    tr.localScale = scale;
                    tr.localRotation = rotation;
                  }).then(() => {
                    if (!live()) return;
                    mesh.destroy();
                    deposited();
                  });
                });
              });
            });
          });
        });
    };
  }

  /** Tiny unlit spark / dust quads that pop and fade — no particle system. */
  function spawnClearFx(si: number): void {
    const { x, z } = stackLocalPos(si);
    const n = 10;
    for (let i = 0; i < n; i++) {
      const spark = new Laya.MeshSprite3D(Laya.PrimitiveMesh.createBox(0.14, 0.14, 0.14));
      const warm = i % 2 === 0;
      spark.meshRenderer.sharedMaterial = glowMat(warm ? 1 : 1, warm ? 0.92 : 0.78, warm ? 0.55 : 0.35);
      spark.meshRenderer.castShadow = spark.meshRenderer.receiveShadow = false;
      const ang = (i / n) * Math.PI * 2;
      const r = 0.15;
      spark.transform.localPosition = new Laya.Vector3(x + Math.cos(ang) * r, 0.12, z + Math.sin(ang) * r);
      roomRoot.addChild(spark);
      const tr = spark.transform;
      const tx = x + Math.cos(ang) * (0.45 + Math.random() * 0.25);
      const tz = z + Math.sin(ang) * (0.45 + Math.random() * 0.25);
      const ty = 0.35 + Math.random() * 0.55;
      Laya.Tween.create(tr)
        .to("localPositionX", tx)
        .to("localPositionY", ty)
        .to("localPositionZ", tz)
        .to("localScaleX", 0.05)
        .to("localScaleY", 0.05)
        .to("localScaleZ", 0.05)
        .duration(420 + i * 20)
        .then(() => {
          spark.removeSelf();
          spark.destroy();
        });
    }
  }

  /** 点中房间里第 si 堆第 bi 件：顶件 → 逻辑当下判定（入车/打包/满格），再派搬工；被压的 → 提示。 */
  function onStackClick(si: number, bi: number): void {
    if (state.status !== "playing") return;
    const nS = state.stacks.length;
    const isTemp = si >= nS; // 暂存区的件：当作普通点击（占一名搬工，可凑 3 / 可满格）
    const st = state.stacks[si];
    if (!isTemp && (!st || bi !== st.length - 1)) {
      console.log("RR_BURIED", si, bi);
      if (levelIndex === 1 && !buriedHintShown) {
        buriedHintShown = true;
        showBubble(COPY.L2_BURIED, 2200);
      } else flash(COPY.BURIED, 800);
      renderUI();
      return;
    }
    // 并行搬运：先看有没有 idle 搬工；全忙 → busy reject，不调用 logic
    const moverIdx = idleMover();
    if (moverIdx < 0) {
      console.log("RR_BUSY_REJECT");
      flash("搬工还在路上", 700);
      renderUI();
      return;
    }
    const queued = !isTemp && Array.from(pendingRoomPickups.values()).indexOf(si) >= 0; // 同堆连点：照常排队，只给轻提示
    const mesh = isTemp ? tempMeshes[si - nS] : stackMeshes[si]?.[bi];
    const r = isTemp ? clickTemp(state, si - nS) : clickStack(state, si, bi);
    if (!r) return;
    const e: Cargo = { c: r.color, mesh: null, pack: 0 };
    cargo.push(e);
    if (r.packed) {
      // 逻辑同色只会有 2 件在车上：连同本件标成一组，三件都落地再播打包
      e.pack = ++packSeq;
      cargo.filter((x) => x.c === r.color && !x.pack).forEach((x) => (x.pack = e.pack));
    }
    if (levelIndex === 0) {
      if (tutorialColor === null) tutorialColor = r.color;
      if (r.color === tutorialColor && r.packed && !tutorialPacked)
        packFeedback.text = `${tutorialColor}${FURN_NAME[tutorialColor]}已选 3/3，搬运中`;
    }
    if (queued) {
      console.log("RR_QUEUE", si);
      flash("排队中：搬工先拿上面那件", 1000);
    }
    console.log(isTemp ? "RR_CLICK_TEMP" : "RR_CLICK", si, r.color, r.packed ? "PACK" : "-", `car ${state.car.length}/${state.slotCount}`, state.status);
    if ((state.status as string) === "won") onWin();
    if ((state.status as string) === "lost") {
      lostAt = Date.now();
      const gen = animGen;
      Laya.timer.once(8000, null, () => gen === animGen && renderUI()); // 兜底：正常等第 7 件落车（land → renderUI）就弹
    }
    crewBusyFlags[moverIdx] = true; // 立刻占位，连点时下一击看到的是更新后的池
    logCrew();
    if (mesh) {
      // 已接单的这件留在原位略微放大，挂到手上时再收起描边与接触影。
      // 同堆排队接单的下层仍被上件盖住，保持原来的被压外观。
      if (isTemp || Array.from(pendingRoomPickups.values()).indexOf(si) < 0) {
        mesh.transform.localScaleX *= 1.07;
        mesh.transform.localScaleZ *= 1.07;
      }
      heldMeshes.add(mesh);
      if (!isTemp) pendingRoomPickups.set(mesh, si);
    }
    rebuildRoom(true); // 已接单件留在原位时，下层继续保留被压外观；在途件由 heldMeshes 保留
    if (flashCells.length) {
      flashCells.forEach((i) => spawnClearFx(i));
      flashCells = [];
      const gen = animGen;
      Laya.timer.once(1100, null, () => gen === animGen && rebuildRoom(true));
    }
    if (mesh) carryOne(mesh, si, e, () => renderUI(), moverIdx);
    else {
      crewBusyFlags[moverIdx] = false;
      logCrew();
      land(e);
    }
    renderUI();
  }

  /** 屏幕点 → 最近的家具（按每件中心投影，半径约半格）；返回 [堆, 层]。 */
  const _pv = new Laya.Vector4();
  function itemScreen(si: number, bi: number): Laya.Vector4 | null {
    const nS = state.stacks.length;
    const m = si >= nS ? tempMeshes[si - nS] : stackMeshes[si]?.[bi];
    if (!m || m.destroyed) return null;
    const p = m.transform.position.clone();
    p.y += (FURN_TOP[si >= nS ? state.temp[si - nS] : state.stacks[si][bi]] ?? 0.6) * m.transform.localScaleY * 0.5;
    camera.worldToViewportPoint(p, _pv);
    return _pv.clone();
  }
  function pickAt(x: number, y: number): [number, number] | null {
    const ppu = scene.height / camera.orthographicVerticalSize;
    let best: [number, number] | null = null;
    let bd = 0.55 * ppu;
    state.stacks.forEach((st, si) => st.forEach((_, bi) => {
      const v = itemScreen(si, bi);
      const d = v ? Math.hypot(v.x - x, v.y - y) : Infinity;
      if (d < bd) {
        bd = d;
        best = [si, bi];
      }
    }));
    state.temp.forEach((_, k) => {
      const si = state.stacks.length + k;
      const v = itemScreen(si, 0);
      const d = v ? Math.hypot(v.x - x, v.y - y) : Infinity;
      if (d < bd) {
        bd = d;
        best = [si, 0];
      }
    });
    return best;
  }

  function flash(msg: string, ms: number): void {
    flashMsg = msg;
    flashUntil = Date.now() + ms;
  }

  // —— 救援道具（撤回 3 步 / 移出 3 件 / +1 格）：库存与「广告」在表现层，规则在 logic.ts ——
  type ItemKind = "undo" | "out" | "slot";
  const ITEM_KINDS: ItemKind[] = ["undo", "out", "slot"];
  const ITEM_LABEL: Record<ItemKind, string> = { undo: "撤回", out: "移出", slot: "+1格" };
  const inv: Record<ItemKind, number> = { undo: 0, out: 0, slot: 0 };
  // 道具存档（策划：L6 礼包每个存档只发一次）：granted 与库存一起存本地，重开游戏不重发、库存不丢。key 带游戏名前缀。
  const ITEM_SAVE_KEY = "ruanruan_items_v1";
  let packGranted = false;
  try { const j = JSON.parse(Laya.LocalStorage.getItem(ITEM_SAVE_KEY) || "null"); if (j?.granted) { packGranted = true; for (const k of ITEM_KINDS) inv[k] = Math.max(0, j[k] | 0); } } catch { /* 存档坏了当没有 */ }
  function saveItems(): void { try { Laya.LocalStorage.setItem(ITEM_SAVE_KEY, JSON.stringify({ granted: packGranted, ...inv })); } catch { /* 存不了就只在本次有效 */ } }
  /** 新 L6 开场送一次救援包（三种各 1）；每个存档只送一次，之后不再补发，用完看广告 */
  function grantPack(): void {
    if (packGranted || levelIndex < ITEMS_FROM_LEVEL) return;
    packGranted = true;
    inv.undo = inv.out = inv.slot = 1;
    saveItems();
    console.log("RR_PACK_GRANT", JSON.stringify(inv));
  }
  const itemsShown = () => levelIndex >= ITEMS_FROM_LEVEL && state.status !== "won";
  /** 现在不能用的原因；"" = 可用 */
  function itemWhy(k: ItemKind): string {
    if (state.status === "won") return "won";
    if (crewBusyAny() || packing > 0) return COPY.ITEM_BUSY;
    if (k === "undo") return canUndo(state) ? "" : COPY.ITEM_NO_UNDO;
    if (k === "slot") return canAddSlot(state) ? "" : COPY.ITEM_NO_SLOT;
    if (state.temp.length > 0) return COPY.ITEM_NO_OUT_TEMP;
    return canMoveOut(state) ? "" : COPY.ITEM_NO_OUT_CAR;
  }
  const IW = 150, IH = 78;
  type ItemBtn = { sp: Laya.Sprite; label: Laya.Text; sub: Laya.Text };
  const itemBtns = {} as Record<ItemKind, ItemBtn>;
  for (const k of ITEM_KINDS) {
    const sp = new Laya.Sprite();
    sp.mouseEnabled = true;
    sp.size(IW, IH);
    const label = makeText(ITEM_LABEL[k], 28, "#1a2e22");
    label.width = IW; label.y = 8; label.bold = true;
    const sub = makeText("", 20, "#1a2e22");
    sub.width = IW; sub.y = 46;
    sp.addChild(label); sp.addChild(sub);
    sp.on(Laya.Event.CLICK, sp, () => tapItem(k));
    ui.addChild(sp);
    itemBtns[k] = { sp, label, sub };
  }
  function redrawItems(): void {
    const show = itemsShown();
    ITEM_KINDS.forEach((k, i) => {
      const b = itemBtns[k];
      b.sp.visible = show;
      b.sp.x = 24 + i * (IW + 12);
      b.sp.y = H() - 120 - SAFE.bot;
      if (!show) return;
      const ad = inv[k] <= 0;
      const usable = !itemWhy(k);
      const g = b.sp.graphics;
      g.clear();
      const fill = ad ? "#e9b44c" : usable ? "#7fb392" : "#6b7480";
      g.drawRoundRect(0, 0, IW, IH, 24, 24, 24, 24, fill, "#ffffff", 3);
      if (state.status === "lost" && k === "out" && usable && !ad) g.drawRoundRect(-5, -5, IW + 10, IH + 10, 28, 28, 28, 28, null, "#ffd56a", 5); // 失败弹窗：先指「移出」
      b.label.color = usable || ad ? "#1a2e22" : "#d5dbe2";
      b.sub.color = b.label.color;
      b.sub.text = ad ? pendingRewardRound !== null ? "加载中…" : rewardIsPlaceholder ? "广告未开放" : "▶ 广告 +1" : `×${inv[k]}`;
      ui.setChildIndex(b.sp, ui.numChildren - 1);
    });
  }
  async function tapItem(k: ItemKind): Promise<void> {
    if (!itemsShown() || pendingRewardRound !== null) return;
    if (inv[k] <= 0) {
      const requestedRound = roundId;
      pendingRewardRound = requestedRound;
      let result: RewardResult;
      try {
        renderUI();
        result = await requestItemReward();
      } catch (error) {
        console.warn("RR_AD_REQUEST_FAILED", error);
        result = "failed";
      } finally {
        if (pendingRewardRound === requestedRound) pendingRewardRound = null;
      }
      if (requestedRound !== roundId || !itemsShown()) return;
      if (result === "rewarded") {
        inv[k]++;
        saveItems();
        flash(COPY.ITEM_AD, 1000);
      } else {
        const message = {
          placeholder: COPY.ITEM_AD_PLACEHOLDER, cancelled: COPY.ITEM_AD_CANCELLED,
          failed: COPY.ITEM_AD_FAILED, busy: COPY.ITEM_AD_BUSY,
        };
        flash(message[result], 1400);
      }
      console.log("RR_AD", result, k, JSON.stringify(inv));
      renderUI();
      return;
    }
    const why = itemWhy(k);
    if (why) { flash(why, 1100); renderUI(); return; }
    inv[k]--;
    saveItems();
    console.log("RR_ITEM", k, "before", JSON.stringify({ car: state.car, temp: state.temp, slots: state.slotCount, st: state.status }));
    if (k === "undo") doUndo();
    else if (k === "out") doMoveOut();
    else doAddSlot();
    console.log("RR_ITEM_DONE", k, JSON.stringify({ car: state.car, temp: state.temp, slots: state.slotCount, st: state.status, uses: state.itemUses, inv }));
  }
  const AD_FAIL: Record<Exclude<RewardResult, "rewarded">, string> = {
    placeholder: COPY.ITEM_AD_PLACEHOLDER, cancelled: COPY.ITEM_AD_CANCELLED, failed: COPY.ITEM_AD_FAILED, busy: COPY.ITEM_AD_BUSY,
  };
  /** 开格 / 复活用的广告：广告位没开通时先免费给（每局各 1 次），开通后自动改成看完广告才给。 */
  async function rewardOnce(): Promise<boolean> {
    if (rewardIsPlaceholder) return true;
    if (pendingRewardRound !== null) return false;
    const requestedRound = roundId;
    pendingRewardRound = requestedRound;
    let result: RewardResult;
    try {
      renderUI();
      result = await requestItemReward();
    } catch (error) {
      console.warn("RR_AD_REQUEST_FAILED", error);
      result = "failed";
    } finally {
      if (pendingRewardRound === requestedRound) pendingRewardRound = null;
    }
    if (requestedRound !== roundId) return false;
    if (result !== "rewarded") { flash(AD_FAIL[result], 1400); renderUI(); return false; }
    return true;
  }
  const adSlotShown = () => levelIndex > 0 && canAdSlot(state) && departPhase === 0 && pendingRewardRound === null &&
    (state.status === "playing" || (state.status === "lost" && cargo.every((e) => e.mesh)));
  async function tapAdSlot(): Promise<void> {
    if (!adSlotShown() || packing > 0) return;
    if (!(await rewardOnce()) || !canAdSlot(state)) return;
    useAdSlot(state);
    store.set(ADSLOT_KEY, String(levelIndex));
    refreshLocks();
    console.log("RR_ADSLOT", state.slotCount, state.status);
    flash(COPY.AD_SLOT_DONE(state.slotCount), 1800);
    afterItem();
  }
  async function tapRevive(): Promise<void> {
    if (!canRevive(state) || crewBusyAny() || packing > 0 || !cargo.every((e) => e.mesh)) return;
    if (!(await rewardOnce()) || !canRevive(state)) return;
    const back = useRevive(state)!;
    const gone = cargo.splice(cargo.length - back.length, back.length);
    const nS = state.stacks.length, t0 = state.temp.length - back.length, gen = animGen;
    let flying = 0;
    gone.forEach((e, j) => {
      const m = e.mesh;
      if (!m || m.destroyed) return;
      flying++;
      const tr = m.transform;
      const w = tr.position.clone();
      Laya.Tween.killAll(tr, false);
      m.removeSelf();
      flyRoot.addChild(m);
      tr.position = w;
      const p = stackWorldPos(nS + t0 + j);
      Laya.Tween.create(tr).to("localPositionX", p.x).to("localPositionY", 0.1).to("localPositionZ", p.z)
        .to("localScaleX", TEMP_S).to("localScaleY", TEMP_S).to("localScaleZ", TEMP_S).duration(380 * SLOW)
        .then(() => {
          if (!m.destroyed) { m.removeSelf(); m.destroy(); }
          if (--flying === 0 && gen === animGen) rebuildRoom(true);
        });
    });
    if (!flying) rebuildRoom(true);
    placeCargo();
    console.log("RR_REVIVE", back.join(","), JSON.stringify({ car: state.car, temp: state.temp, st: state.status }));
    flash(COPY.REVIVE_DONE(back.length), 2400);
    afterItem();
  }
  // 开格标签：贴在第一个没开的格子上方；复活按钮：失败结算时在底部按钮上面
  const adTag = new Laya.Sprite();
  adTag.size(132, 64);
  adTag.mouseEnabled = true;
  const adTagTx = makeText("", 20, "#4a2c08");
  adTagTx.width = 132; adTagTx.height = 64; adTagTx.valign = "middle"; adTagTx.bold = true;
  adTag.addChild(adTagTx);
  adTag.graphics.drawRoundRect(0, 0, 132, 64, 18, 18, 18, 18, "#ffd56a", "#ffffff", 3);
  adTag.on(Laya.Event.CLICK, adTag, (): void => { void tapAdSlot(); });
  ui.addChild(adTag);
  const btnRevive = makeButton(COPY.REVIVE(rewardIsPlaceholder), (): void => { void tapRevive(); });
  ui.addChild(btnRevive);
  const _tagV = new Laya.Vector4();
  function placeAdTag(): void {
    adTag.visible = adSlotShown() && !!truckSlots[state.slotCount]; // 车格锚点在 buildTruckBody 之后才有
    if (!adTag.visible) return;
    const p = truckSlots[state.slotCount].transform.position.clone();
    p.y += 0.55;
    camera.worldToViewportPoint(p, _tagV);
    adTag.x = Math.round(_tagV.x - 66);
    adTag.y = Math.round(_tagV.y - 64);
    adTagTx.text = COPY.AD_SLOT(state.slotCount + 1, rewardIsPlaceholder);
    ui.setChildIndex(adTag, ui.numChildren - 1);
  }
  function afterItem(): void {
    (renderUI as any)._endLogged = "";
    (renderUI as any)._lastFill = -1;
    renderUI();
  }
  /** 撤回 3 步：局面整体回退（无在途搬工时才会走到这里）；车上件、堆、暂存区按新局面重建。 */
  function doUndo(): void {
    const old = cargo;
    abortAnims();
    for (const e of old) if (e.mesh && !e.mesh.destroyed) { e.mesh.removeSelf(); e.mesh.destroy(); }
    useUndo(state);
    state.stacks.forEach((st, si) => { if (st.length) cleaned[si] = false; });
    flashCells = [];
    cargo = state.car.map<Cargo>((c) => ({ c, mesh: null, pack: 0 }));
    cargo.forEach((e, i) => mountCargo(e, i));
    ensureCrew();
    rebuildRoom(true);
    afterItem();
  }
  /** 移出：车上最早的 3 件飞到暂存区（逻辑已即时生效，飞完再画暂存件）。 */
  function doMoveOut(): void {
    useMoveOut(state);
    const gone = cargo.splice(0, 3);
    const gen = animGen;
    const nS = state.stacks.length;
    gone.forEach((e, k) => {
      const m = e.mesh;
      if (!m || m.destroyed) return;
      const tr = m.transform;
      const w = tr.position.clone();
      Laya.Tween.killAll(tr, false);
      m.removeSelf();
      flyRoot.addChild(m);
      tr.position = w;
      const p = stackWorldPos(nS + k);
      Laya.Tween.create(tr).to("localPositionX", p.x).to("localPositionY", 0.1).to("localPositionZ", p.z)
        .to("localScaleX", TEMP_S).to("localScaleY", TEMP_S).to("localScaleZ", TEMP_S).duration(380 * SLOW)
        .then(() => {
          if (!m.destroyed) { m.removeSelf(); m.destroy(); }
          if (k === 2 && gen === animGen) rebuildRoom(true);
        });
    });
    placeCargo();
    flash(COPY.TEMP_HINT, 2200);
    afterItem();
  }
  /** 加一格：本局 8 格；车尾托架 tailgate_ext 放下，第 8 件放在它的 slot_7 上（场景件 md §4.2）。 */
  function doAddSlot(): void {
    useAddSlot(state);
    if (tailgate && state.slotCount > TRUCK_N) tailgate.active = true;
    refreshLocks();
    flash(`车厢 +1 格，现在 ${state.slotCount} 格`, 1400);
    afterItem();
  }


  // 3D band: below header, above status/buttons（托盘已删，房间+货车占到 72% 屏高）
  const viewBottom = () => H() - BOTTOM_BAR;

  function layoutScene3D(): void {
    const w = W();
    const h = H();
    const top = VIEW_TOP;
    const bottom = Math.floor(viewBottom());
    scene.x = 0;
    scene.y = top;
    scene.width = w;
    scene.height = Math.max(220, bottom - top);
    camera.normalizedViewport = new Laya.Viewport(0, top / h, 1, Math.max(220, bottom - top) / h);
  }

  function positionGuideArrow(): void {
    const stack = state.stacks[guideStack];
    const point = stack?.length ? itemScreen(guideStack, stack.length - 1) : null;
    guideArrow.visible = !!point;
    if (point) {
      guideArrow.x = point.x;
      guideArrow.y = point.y - 0.25 * scene.height / camera.orthographicVerticalSize;
    }
  }

  /** 首关从第一笔接单锁定同款，等画面上的货物落车后再指下一件。 */
  function layoutBubble(w: number): void {
    guideStack = -1;
    guideArrow.visible = false;
    guideDots.visible = false;
    let arrowInk = "#ffdc70";
    const coveredStacks = new Set(pendingRoomPickups.values());
    const tops = state.stacks.map((stack, si) => coveredStacks.has(si) ? undefined : stack[stack.length - 1]);
    if (levelIndex === 0) {
      const color = tutorialColor ?? tops.find(Boolean);
      if (!color || state.status === "lost" || (tutorialPacked && !packFeedback.visible)) {
        bubble.visible = false;
        return;
      }
      const count = tutorialPacked ? 3 : cargo.filter((e) => e.c === color).length;
      const rgb = GLB_MAIN[color] ?? COLOR_RGB[color];
      arrowInk = Laya.Color.hexToString(rgb.reduce((value, channel) => value * 256 + Math.round(channel * 255), 0));
      guideDots.graphics.clear();
      for (let i = 0; i < 3; i++) {
        guideDots.graphics.drawCircle((i - 1) * 24, 0, 7, i < count ? arrowInk : "#fff6e4", arrowInk, 2);
      }
      guideDots.pos(w / 2, 130 + SAFE.top);
      guideDots.visible = true;
      if (count >= 3 || state.status !== "playing") {
        bubble.visible = false; // 3/3 搬运和实际打包成功使用车下方的反馈行
        return;
      }
      const name = color + FURN_NAME[color];
      if (cargo.some((e) => !e.mesh)) {
        bubbleTx.text = `${name}已选 ${count}/3，搬运中`;
      } else {
        guideStack = tops.indexOf(color);
        const ll = lastLanded && cargo.indexOf(lastLanded) >= 0 && lastLanded.mesh && !lastLanded.pack ? lastLanded : null; // 已打包/撤回重建的不算
        const arrived = ll ? ll.c + FURN_NAME[ll.c] + "已上车，" : "";
        bubbleTx.text = tutorialColor === null ? COPY.L1_START
          : guideStack >= 0 ? `${arrived}现在可以点${name}了（${count}/3）`
          : `${arrived}先移开上层，再点${name}（${count}/3）`;
      }
      bubble.visible = true;
      bubbleUntil = 0;
    } else {
      if (state.status !== "playing") {
        bubble.visible = false;
        return;
      }
      const car = state.car;
      const pair = litColor;
      if (!pairHintShown && pair) {
        pairHintShown = true;
        showBubble(`${pair}${FURN_NAME[pair]} 2/3 · 再点箭头这件就打包`, 2200, pair);
      }
      if (bubbleUntil && Date.now() >= bubbleUntil) hideBubble();
      if (bubble.visible && bubbleMatch) {
        const target = tops.indexOf(bubbleMatch);
        if (target >= 0 && car.filter((c) => c === bubbleMatch).length === 2) {
          guideStack = target;
        } else hideBubble();
      }
    }
    if (guideStack >= 0) {
      guideArrow.graphics.clear();
      guideArrow.graphics.drawPoly(0, 0, [-14, -18, 14, -18, 0, 0], arrowInk, "#553818", 3);
      positionGuideArrow();
    }
    if (!bubble.visible) return;
    const bw = Math.min(w - 60, bubbleTx.textWidth + 64);
    const bh = 70;
    bubble.graphics.clear();
    bubble.graphics.drawRoundRect(0, 0, bw, bh, 28, 28, 28, 28, "#fff6e4", "#c9a56a", 3);
    bubble.size(bw, bh);
    bubble.x = (w - bw) / 2;
    bubble.y = 150 + SAFE.top;
    bubbleTx.width = bw;
    bubbleTx.height = bh;
    bubbleTx.valign = "middle";
  }

  const STAR = [0, -14, 4, -4, 14, -4, 6, 2, 9, 14, 0, 7, -9, 14, -6, 2, -14, -4, -4, -4];
  function drawStars(g: Laya.Graphics, x0: number, y: number, lit: number, k: number, step: number): void {
    for (let i = 0; i < 3; i++)
      g.drawPoly(x0 + i * step, y, STAR.map((v) => v * k), i < lit ? "#ffd56a" : "#5a6570", "#222", 1 + k);
  }

  function renderUI(): void {
    if (pairColor() !== litColor) {
      rebuildRoom(true); // 落车、接走第三件、挂手露出下层、撤回等都会改变提示色
      console.log("RR_PAIR", litColor ?? "-");
    }
    const w = W();
    const h = H();
    layoutScene3D();

    title.width = w;
    title.x = 0;
    title.y = 10 + SAFE.top;
    subtitle.text = "";
    subtitle.visible = false;

    hud.removeChildren();
    // level badge + 3 stars (lit by cleared levels)
    const badge = new Laya.Sprite();
    badge.graphics.drawRoundRect(0, 0, 86, 52, 26, 26, 26, 26, "#f4e3c2", "#c9a56a", 3);
    const lvTx = makeText(String(levelIndex + 1), 28, "#5a3d1a");
    lvTx.width = 86;
    lvTx.height = 52;
    lvTx.valign = "middle";
    badge.addChild(lvTx);
    badge.x = 24;
    badge.y = 42 + SAFE.top;
    hud.addChild(badge);
    // 三消评星（starsFor）：通关后亮本局星数，未通关全灰
    const nStars = starsOf(state, levelAt(levelIndex));
    const stars = new Laya.Sprite();
    drawStars(stars.graphics, 16, 16, nStars, 1, 40);
    stars.x = w / 2 - 56;
    stars.y = 48 + SAFE.top;
    hud.addChild(stars);
    const nameTx = makeText(levelTitle(levelIndex), 22, "#f0e6d8");
    nameTx.width = w;
    nameTx.y = 85 + SAFE.top; // 三星下沿 y≈78：再空出 5px（原 80）
    hud.addChild(nameTx);
    const clearTx = makeText(COPY.CLEARED(clearedPct(state, levelAt(levelIndex))), 22, "#fff3c4");
    clearTx.align = "left";
    clearTx.x = 122;
    clearTx.y = 56 + SAFE.top;
    hud.addChild(clearTx);

    overlay.removeChildren();
    overlay.graphics.clear();

    const n = state.car.length; // 车满看逻辑计数，不看画面空位
    if (state.status === "playing" && (renderUI as any)._lastFill !== n) {
      (renderUI as any)._lastFill = n;
      console.log("RR_TRUCK", n);
    }
    const hint = Date.now() < flashUntil ? flashMsg : "";
    const onTruck = levelIndex === 0 ? cargo.filter((e) => e.mesh).length : n;
    status.text = state.status === "lost" ? hint : COPY.STATUS_TRUCK(onTruck, state.slotCount) + (hint ? " · " + hint : "");
    status.visible = state.status === "playing" || (state.status === "lost" && !!hint);
    status.width = w;
    status.y = Math.floor(viewBottom()) + 14;
    packFeedback.width = w;
    packFeedback.y = status.y + 38;

    // 胜利：最后一名搬工回车边 + 打包播完 → 货车离场，离场完才结算；失败：在途件都落地（8 秒兜底），不播离场
    const wonReady = state.status === "won" && !crewBusyAny() && packing === 0;
    if (wonReady && departPhase === 0) startDepart();
    const endReady =
      state.status === "won" ? wonReady && departPhase === 2
      : state.status === "lost" ? cargo.every((e) => e.mesh) || Date.now() - lostAt >= 8000 // 等第 7 件落地；8 秒只是兜底
      : false;
    packFeedback.visible = levelIndex === 0 && !!packFeedback.text && !endReady && departPhase === 0;
    starGoal.text = COPY.STAR_GOAL(levelAt(levelIndex).star3MaxPeak ?? 4);
    starGoal.visible = levelIndex > 0 && state.status === "playing" && departPhase === 0;
    starGoal.width = w;
    starGoal.y = status.y + 40;
    btnRevive.visible = state.status === "lost" && endReady && canRevive(state) && pendingRewardRound === null;
    btnRevive.x = w / 2 - 105;
    btnRevive.y = h - 120 - SAFE.bot - 96;
    btnNext.visible = state.status === "won" && endReady;
    // 重来：第1关开场(playing 且未失败过)隐藏；won 且有「下一关」时隐藏；其余显示
    btnRestart.visible =
      !btnNext.visible &&
      !(levelIndex === 0 && state.status === "playing" && !l1EverLost) &&
      (state.status === "playing" || endReady);
    btnRestart.x = itemsShown() ? 24 + 3 * (IW + 12) : w / 2 - 105;
    btnRestart.y = h - 120 - SAFE.bot;
    btnNext.x = w / 2 - 105;
    btnNext.y = h - 120 - SAFE.bot;
    redrawItems();
    // keep buttons above overlay for hit-test
    ui.setChildIndex(btnRestart, ui.numChildren - 1);
    ui.setChildIndex(btnNext, ui.numChildren - 1);
    ui.setChildIndex(btnRevive, ui.numChildren - 1);
    placeAdTag();

    banner.visible = endReady;
    banner.mouseEnabled = false;
    if (state.status === "won") banner.text = winCopy(levelIndex) + "\n" + COPY.STAR_TOTAL(starTotal());
    else if (state.status === "lost") banner.text = loseCopy(levelIndex) + "\n" + COPY.CLEARED(clearedPct(state, levelAt(levelIndex))) + (levelIndex >= ITEMS_FROM_LEVEL ? COPY.ITEM_LOSE_HINT : "");
    banner.width = w;
    banner.y = Math.floor(h * 0.3);
    banner.color = state.status === "lost" ? "#fff1e6" : "#2ecc71";
    banner.stroke = 6;
    banner.strokeColor = "#111111";
    if (endReady) {
      const starH = state.status === "won" ? 96 : 0; // 结算页：大星在横幅上方
      overlay.graphics.drawRoundRect(24, banner.y - 36 - starH, w - 48, banner.textHeight + 72 + starH, 32, 32, 32, 32, "rgba(20,24,32,0.55)", null, 0);
      if (starH) drawStars(overlay.graphics, w / 2 - 100, banner.y - 36 - starH / 2 + 18, nStars, 3, 100);
      if ((renderUI as any)._endLogged !== state.status + levelIndex) {
        (renderUI as any)._endLogged = state.status + levelIndex;
        console.log("RR_END", state.status, "inflight", cargo.filter((e) => !e.mesh).length,
          state.status === "lost" ? "waited " + (Date.now() - lostAt) : `stars ${nStars} peak ${state.peak}/${levelAt(levelIndex).star3MaxPeak} items ${state.itemUses}`);
      }
    } else (renderUI as any)._endLogged = "";
    ui.setChildIndex(overlay, Math.max(0, ui.getChildIndex(banner) - 1)); // 暗底在横幅文字下面，否则 0.55 黑罩把失败文字压成灰（QA 3）
    layoutBubble(w);
    ui.setChildIndex(bubble, ui.numChildren - 1);
  }

  // —— 视角手势（只动相机，不碰逻辑）：单指拖空白 → 绕视点水平转 ±35°；双指捏合 → 0.8–1.6×；双击空白 → 回默认 ——
  const CAM_LOOK = new Laya.Vector3(0.59, 0.9, 1.6); // x 取房间左墙 -2.66 到驾驶室 3.84 的中点
  const YAW_MAX = 35;
  const ZOOM_MIN = 0.8;
  const ZOOM_MAX = 1.6;
  const DRAG_PX = 8; // CSS px
  let camBaseSize = camera.orthographicVerticalSize;
  let towerTops: Laya.Vector3[] = [];
  let camYaw = 0; // degrees
  let camPitch = 0; // degrees，相对默认俯角 ±15
  const PITCH_MAX = 15;
  // 调试 ?zoom=N：开局缩放（0.8–1.6），验收用来代替双指
  const ZOOM_Q = Number(launchParam("zoom"));
  let camZoom = ZOOM_Q > 0 ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, ZOOM_Q)) : 1;
  let camResetTween = false;
  const YAW_FIT = 0.3; // |yaw| 到 35° 时正交 size 补 30%，货车/房间不被左右裁

  const CAM_R = 13;
  const CAM_EL0 = (54 * Math.PI) / 180;

  function applyCamView(): void {
    const a = (camYaw * Math.PI) / 180;
    const el = CAM_EL0 + (camPitch * Math.PI) / 180;
    camera.transform.position = new Laya.Vector3(
      CAM_LOOK.x + Math.sin(a) * CAM_R * Math.cos(el),
      CAM_LOOK.y + CAM_R * Math.sin(el),
      CAM_LOOK.z + Math.cos(a) * CAM_R * Math.cos(el),
    );
    camera.transform.lookAt(CAM_LOOK, new Laya.Vector3(0, 1, 0));
    // 俯仰偏离默认时略拉远，保证低角度时后墙/侧墙不挡堆、高角度时卡车不出框
    const pitchFit = 1 + 0.12 * (Math.abs(camPitch) / PITCH_MAX);
    const yawFit = 1 + YAW_FIT * (Math.abs(camYaw) / YAW_MAX);
    const aspect = W() / Math.max(220, viewBottom() - VIEW_TOP);
    // 视口下扩后画面变高：默认 size 按视口高度同比放大前的比例收回，让房间+车占满（横向仍受 NEED_W 限制）
    const size = (Math.max(camBaseSize, NEED_W / aspect) / camZoom) * pitchFit * yawFit;
    camera.orthographicVerticalSize = size;
    // 放大后最高堆顶若超出上沿 → 整体上移（正交相机平移即可），货车下沿让出去
    const pos = camera.transform.position.clone();
    const f = new Laya.Vector3(CAM_LOOK.x - pos.x, CAM_LOOK.y - pos.y, CAM_LOOK.z - pos.z);
    Laya.Vector3.normalize(f, f);
    const r = new Laya.Vector3();
    Laya.Vector3.cross(f, new Laya.Vector3(0, 1, 0), r);
    Laya.Vector3.normalize(r, r);
    const u = new Laya.Vector3();
    Laya.Vector3.cross(r, f, u);
    let top = -Infinity;
    for (const t of towerTops) top = Math.max(top, (t.x - CAM_LOOK.x) * u.x + (t.y - CAM_LOOK.y) * u.y + (t.z - CAM_LOOK.z) * u.z);
    const lift = Math.max(0, top + 0.35 - size / 2);
    if (lift > 0) camera.transform.position = new Laya.Vector3(pos.x + u.x * lift, pos.y + u.y * lift, pos.z + u.z * lift);
    // Laya 的 worldToViewportPoint 直接读缓存。相机变换后先通过公开 getter 刷新视图矩阵，首帧和拖动帧都可立即投影。
    void camera.viewMatrix;
    if (guideStack >= 0) positionGuideArrow();
    placeAdTag();
  }

  {
    const cssPerStage = () => {
      const c = Laya.Browser.mainCanvas?.source;
      return clientPixelsPerStage(c, Laya.stage.width, Laya.Browser.clientWidth);
    };
    const inRoomView = (y: number) => y >= VIEW_TOP && y <= viewBottom();
    type Ptr = { x0: number; y0: number; x: number; y: number; room: boolean; dragged: boolean };
    const ptrs = new Map<number, Ptr>();
    let yawAtDrag = 0;
    let pitchAtDrag = 0;
    let pinchD0 = 0;
    let zoomAtPinch = 1;
    let lastTapT = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    const clearGestures = () => {
      for (const id of ptrs.keys()) Laya.InputManager.cancelClick(id);
      ptrs.clear();
      pinchD0 = 0;
      lastTapT = 0;
      camResetTween = false;
    };
    // Laya forwards the native onHide/onShow lifecycle; discard interrupted gestures.
    Laya.stage.on(Laya.Event.VISIBILITY_CHANGE, null, (visible: boolean) => {
      clearGestures();
      if (visible) { renderUI(); applyCamView(); }
    });

    const roomPtrs = () => [...ptrs.values()].filter((p) => p.room);
    const pinchDist = (ps: Ptr[]) => Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);

    Laya.stage.on(Laya.Event.MOUSE_DOWN, null, (e: Laya.Event) => {
      const x = e.stageX;
      const y = e.stageY;
      const room = inRoomView(y);
      ptrs.set(e.touchId, { x0: x, y0: y, x, y, room, dragged: false });
      const rp = roomPtrs();
      if (rp.length >= 2) {
        pinchD0 = pinchDist(rp);
        zoomAtPinch = camZoom;
        for (const p of rp) p.dragged = true;
        for (const [id, p] of ptrs) if (p.room) Laya.InputManager.cancelClick(id);
      } else if (room) {
        yawAtDrag = camYaw;
        pitchAtDrag = camPitch;
      }
    });

    Laya.stage.on(Laya.Event.MOUSE_MOVE, null, () => {
      for (const t of Laya.InputManager.touches) {
        const p = ptrs.get(t.touchId);
        if (p) {
          p.x = t.pos.x;
          p.y = t.pos.y;
        }
      }
      const rp = roomPtrs();
      if (rp.length >= 2) {
        if (pinchD0 > 0) {
          camResetTween = false;
          camZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, (zoomAtPinch * pinchDist(rp)) / pinchD0));
          applyCamView();
        }
        return;
      }
      if (rp.length === 1) {
        const p = rp[0];
        const thr = DRAG_PX / cssPerStage();
        if (!p.dragged && Math.hypot(p.x - p.x0, p.y - p.y0) > thr) {
          p.dragged = true;
          p.x0 = p.x; // 从超过阈值的这一点开始算，避免起跳
          yawAtDrag = camYaw;
          pitchAtDrag = camPitch;
          for (const [id, q] of ptrs) if (q === p) Laya.InputManager.cancelClick(id);
        }
        if (p.dragged) {
          camResetTween = false;
          // 像拖地图：手指向右拖 → 场景跟着往右转（相机往右绕）；手指往下拖 → 镜头升高
          camYaw = Math.max(-YAW_MAX, Math.min(YAW_MAX, yawAtDrag - (p.x - p.x0) * (YAW_MAX / (W() * 0.5))));
          camPitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pitchAtDrag + (p.y - p.y0) * (PITCH_MAX / (H() * 0.25))));
          applyCamView();
        }
      }
    });

    Laya.stage.on(Laya.Event.MOUSE_UP, null, (e: Laya.Event) => {
      // Laya 已分发本次触摸。取消浏览器随后合成的鼠标事件，避免低帧率下一次轻点搬走两件。
      const native = e.nativeEvent;
      if (native?.type === "touchend" && native.cancelable) native.preventDefault?.();
      const p = ptrs.get(e.touchId);
      ptrs.delete(e.touchId);
      // 引擎在 touchend 里先派发 MOUSE_UP 再移除触点，所以这里仍在列表里的就是还按着的
      const live = new Set(Laya.InputManager.touches.map((t) => t.touchId));
      for (const id of [...ptrs.keys()]) if (!live.has(id)) ptrs.delete(id);
      if (e.nativeEvent?.type === "touchcancel") { clearGestures(); return; }
      if (!p) return;
      const rp = roomPtrs();
      if (rp.length === 1) {
        // 捏合结束剩一指：以它当前点为新的旋转起点，避免跳变
        rp[0].x0 = rp[0].x;
        rp[0].dragged = true;
        yawAtDrag = camYaw;
        pitchAtDrag = camPitch;
      }
      if (p.room && !p.dragged && ptrs.size === 0) {
        // 轻点：点中家具 → 搬；点空白 → 记一次，两次即双击复位
        const hit = pickAt(e.stageX, e.stageY);
        if (hit) {
          lastTapT = 0;
          onStackClick(hit[0], hit[1]);
          return;
        }
        const now = Laya.timer.currTimer;
        const thr = DRAG_PX * 3 / cssPerStage();
        if (now - lastTapT < 900 && Math.hypot(p.x - lastTapX, p.y - lastTapY) < thr) {
          lastTapT = 0;
          camResetTween = true;
          Laya.timer.frameLoop(1, null, resetStep);
        } else {
          lastTapT = now;
          lastTapX = p.x;
          lastTapY = p.y;
        }
      }
    });

    const resetStep = () => {
      if (!camResetTween) {
        Laya.timer.clear(null, resetStep);
        return;
      }
      // 按时间衰减（约 0.35s 回默认），不随帧率变慢
      const k = Math.pow(0.002, Math.min(100, Laya.timer.delta) / 350);
      camYaw *= k;
      camPitch *= k;
      camZoom = 1 + (camZoom - 1) * k;
      if (Math.abs(camYaw) < 0.05 && Math.abs(camPitch) < 0.05 && Math.abs(camZoom - 1) < 0.002) {
        camYaw = 0;
        camPitch = 0;
        camZoom = 1;
        camResetTween = false;
        Laya.timer.clear(null, resetStep);
      }
      applyCamView();
    };
  }

  Laya.stage.on(Laya.Event.RESIZE, null, () => {
    layoutScene3D();
    applyCamView();
    renderUI();
  });

  // 测试/验收读数（只读）：顶件屏幕坐标（stage 像素）、局面、车上表现、相机
  (globalThis as any).__rr = {
    items: () => state.stacks.map((st, si) => st.map((c, bi) => { const v = itemScreen(si, bi); return v && { si, bi, c, x: Math.round(v.x), y: Math.round(v.y) }; })),
    state: () => JSON.parse(JSON.stringify(state)),
    cargo: () => cargo.map((e) => [e.c, !!e.mesh, e.pack]),
    inv: () => ({ ...inv }),
    temps: () => state.temp.map((c, k) => { const v = itemScreen(state.stacks.length + k, 0); return v && { si: state.stacks.length + k, c, x: Math.round(v.x), y: Math.round(v.y) }; }),
    cam: () => [camYaw, camPitch, camZoom, camera.orthographicVerticalSize],
    level: () => levelIndex,
    seed: () => playerSeed,
    lit: () => litColor,
    layout: () => ({ safe: SAFE, roomK: ROOM_K, truckZ: TRUCK_Z, viewTop: VIEW_TOP, bottomBar: BOTTOM_BAR }),
    stage: () => [W(), H()],
    saturation: () => saturationPercent / 100,
    shadow: () => ({ mode: SHADOW_MODE, resolution: light.shadowResolution, strength: light.shadowStrength,
      distance: light.shadowDistance, depthBias: light.shadowDepthBias, normalBias: light.shadowNormalBias,
      contact: { alpha: 0.16, feather: 0.4, padding: 0.10, floorOffset: 0.003, textureSize: 128 } }),
  };

  // 调试 ?fps=1：左下角显示帧率（每 0.5 秒刷新一次）
  if (launchParam("fps") === "1") {
    const ft = makeText("", 26, "#ffffff");
    ft.stroke = 4; ft.strokeColor = "#000000"; ft.align = "left"; ft.width = 220; ft.x = 16; ft.y = 136;
    ui.addChild(ft);
    let frames = 0, t0 = Date.now();
    Laya.timer.frameLoop(1, null, () => {
      frames++;
      const dt = Date.now() - t0;
      if (dt >= 500) { ft.text = `FPS ${Math.round((frames * 1000) / dt)}`; frames = 0; t0 = Date.now(); }
    });
  }
  grantPack();
  console.log("RR_ITEM_SAVE", JSON.stringify({ granted: packGranted, ...inv }));
  buildTruckBody();
  rebuildRoom(true);
  ensureCrew();
  renderUI();
  Laya.timer.frameLoop(1, null, prewarmNext);
}

const runtimeWindow = typeof window === "undefined" ? globalThis : window;
(runtimeWindow as any).$_main_ = () => bootMover();
