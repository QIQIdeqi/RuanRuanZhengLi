# 软软整理 · 3D 资产 v2

交付：2026-12-10。用 SSD 上的 Blender 5.2.3 LTS 重新建模，旧 `../extra/` 的 8 个 GLB SHA-256 均保持一致。

## 查看与使用

- [本地双机位图册](gallery.html) / [八件总览](renders/overview.png)。
- 根目录 8 个同名 `.glb` 是运行时模型，总计 685.1 KB；图集已嵌入每个 GLB，可单文件移动。
- `clay_assets_v2.blend` 包含 8 个按资产命名的独立 Scene、建模对象、材质、灯光与相机。
- `scripts/build_assets.py` 可重新建模、导出与渲染；`scripts/verify_assets.py` 重新导入核查；`scripts/review_runtime.cjs` 运行隔离的游戏预览。
- `manifest.json` 记录节点、尺寸、面数、材质、色板与旧版指纹；`validation.json` 记录最终 GLB 校验；`inventory.csv` 便于表格查看。

## 清单

尺寸按 GLB 的 X 宽、Y 高、Z 深排列，单位为项目格子单位，不解释成米。三角面数按最终 GLB 索引统计。

| 资产 | 三角面 | 预算 | 宽 × 高 × 深 | 材质数 | GLB 大小 |
|---|---:|---:|---|---:|---:|
| sofa | 2384 | 5000 | 1.000 × 1.000 × 1.000 | 1 | 54.9 KB |
| box | 700 | 2500 | 0.500 × 0.500 × 0.500 | 1 | 18.4 KB |
| lamp | 976 | 2500 | 0.700 × 0.900 × 0.700 | 1 | 24.1 KB |
| books | 1448 | 2500 | 0.851 × 0.608 × 0.662 | 2 | 35.8 KB |
| truck | 6648 | 10000 | 4.620 × 1.535 × 4.090 | 1 | 149.8 KB |
| mover | 3608 | 5000 | 0.631 × 1.278 × 0.680 | 1 | 182.2 KB |
| packbox | 980 | 2500 | 0.630 × 0.510 × 0.650 | 2 | 25.7 KB |
| room | 8260 | 10000 | 6.210 × 2.260 × 4.970 | 2 | 194.3 KB |

每件各有 `renders/名称_iso.png`（45° 等距俯视）和 `renders/名称_threequarter.png`（3/4 正视），均为 800×800。

## 造型与接口

- 统一大圆角、低饱和暖色、Roughness 0.80、Metallic 0；结构靠圆角高光和柔和暗部区分。沙发保留红色、箱子黄色、灯蓝色、书堆绿色，沿用实际玩法识别色。参考讨论中的青绿沙发和 5 格货车没有覆盖当前规则。
- 沙发包围盒严格 1×1×1；纸箱严格 0.5×0.5×0.5。其余资产依原型的摆放尺度建模，没有逐件归一化。
- 可摆放物体以原点为底面锚点；台灯原点在灯座底面中心。房间原点为地板顶面，地板厚度向下延伸。
- `books` 是三本圆角书组成的书堆。房间的挂墙书是独立装饰。
- 货车保留 `slot_0` 至 `slot_6`，格心局部坐标 `(0.6×(i−3),0.45,0.5)`；另保留 `tailgate_ext` 与 `slot_7`。标准预览显示尾托架，游戏按原逻辑隐藏它，使用 +1 格时显示。
- 搬工重新制作了网格、浅卡其制服、帽子和五官；复用项目旧版骨架和 `idle / walk / lift / carry_walk / drop` 五段动画，保留 `hand_socket`。
- 打包箱使用暖棕纸板、交叉胶带和独立 `tier_tag`，与黄色游戏纸箱区分。
- 房间无床；`floor / wall_back / wall_left / wall_front_low / decorations / door_frame` 为独立节点，含窗、窗帘、墙架、装饰书和盆栽。中间保持摆放空间。
- 运行时 GLB 采用标准 PBR 和共享调色图集；不含渲染地面、灯光、相机、烘焙投影或纯黑描边壳。`outline_shell` 是旧代码的可选节点，本版没有生成；正式接入时需要接回顶件的高亮表现。

## 实际验证与接入边界

- 8/8 GLB 经 Blender 重新导入，面数、嵌入材质、有限坐标、底部锚点、关键节点和动画检查通过。导出限定当前 Scene，未混入其他资产。
- 本机 Chrome **headless** 加载现有 LayaAir `out-web`，资源 URL 仅在临时本地服务中转到 v2；没有改写 `src`、旧资源或发布目录，没有桌面输入或前台窗口操作。
- `runtime_review.json` 与 `renders/laya_*.png` 记录实际游戏相机下的第 1/4 关和搬运落格结果；两件货物完成点击、拾取、挂手、放下，7 个格心误差日志为 0.0000，未记录运行异常。
- 预览的 `v2spacing=1` **只在服务响应内**把 `FURN_TOP` 的红/黄/绿改为 `1.0 / 0.5 / 0.608`。正式替换资产时应同步这三个高度；否则沙发堆叠会穿插、箱子会悬空。原游戏文件未修改。
- Blender 展示图使用 Cycles 柔光；实际 LayaAir 仍沿用旧灯光、硬接触影和相机。自动运行检查不等于手机性能测试或用户美术终审，本次没有发布或替换线上版本。

## 重现

在工作区用 PowerShell 执行（均为后台 Blender，不操控桌面）：

```powershell
& 'D:\Steam\steamapps\common\Blender\blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210\clear-room\extra_v2\scripts\build_assets.py'
& 'D:\Steam\steamapps\common\Blender\blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210\clear-room\extra_v2\scripts\verify_assets.py'
node 'box导出_20261210\clear-room\extra_v2\scripts\review_runtime.cjs'
python 'box导出_20261210\clear-room\extra_v2\scripts\assemble_delivery.py'
```

所有新网格由本次 Blender 脚本生成，未下载第三方模型；搬工骨架与动画来自项目已有 `extra/mover.glb`。GPU 的 OptiX 内核编译失败，最终展示图改用 CPU Cycles 完成。相关日志在 `logs/`。
