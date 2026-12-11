# 搬家日记 · v3.1 资产交接

八件 GLB 已由 Blender 重新导入通过。源基线为 `b7192bf853a6564c10e62304b9550b785fc9dd87`（本地没有 s0 标签，按上游首次基线提交识别 s0）。本目录为未提交候选产物，由应用负责提交和合入。

旧 `extra/`、`extra_v2/`、`extra_v3/` 共 123 个文件的前后完整 SHA-256 及文件集合相同。`Main.ts`、`logic.ts`、`levels.ts` 的源指纹未变。未接入网页/微信构建，AppID `wx39e5e3d5b065edcf` 仅记录在基线中。

## 六项实际修改

| 资产 | 修改 |
|---|---|
| truck | 固定货厢的底盘、侧墙、背墙布尔合并；车顶和装载侧上墙布尔合并；顶/墙及可裁切接口相接，避免原有裂隙和重复共面面片。保留裁切组。 |
| lamp | 横杆从 0.28 缩至 0.18 格，接点进入灯罩；竖杆及灯罩独立轮廓保留。降低圆周分段以容纳描边预算。 |
| box | 胶带沿箱体 0.035 格圆角连续包覆，内侧略埋入箱面；贴纸贴入正面。实体仍为 0.5³。 |
| room | 添加明确墙角接合块，避免倒角端部露缝；书架沿深度贴入背墙。 |
| mover | 两颗扣子的深度由 -0.170 调到 -0.164 格，与背带接合；仍全部使用 spine 权重。 |
| sofa | 木脚从高 0.16 改为 0.21 格，底部保持 0，上端接入底座。实体仍为 1³。 |

## 实测清单

坐标统一为导出后游戏 X/Y/Z（Y 向上），单位为项目格。实体尺寸排除整个描边节点；含描边包围盒和总面数包含描边。完整 min/max/size 见 `inventory.csv`、`manifest.json` 和 `validation.json`。

| 资产 | 实体三角 | 描边三角 | 合计/预算 | 实体 X×Y×Z | 含描边 X×Y×Z |
|---|---:|---:|---:|---|---|
| sofa | 2384 | 2384 | 4768/5000 | 1.000000 × 1.000000 × 1.000000 | 1.015729 × 1.015603 × 1.015729 |
| box | 400 | 400 | 800/2500 | 0.500000 × 0.500000 × 0.500000 | 0.511797 × 0.510218 × 0.510702 |
| lamp | 1068 | 1068 | 2136/2500 | 0.606900 × 0.900000 × 0.683450 | 0.614588 × 0.907997 × 0.691293 |
| books | 1448 | 1016 | 2464/2500 | 0.851029 × 0.608000 × 0.662326 | 0.858834 × 0.615371 × 0.670131 |
| truck | 9364 | 0 | 9364/10000 | 5.805500 × 1.780000 × 2.835000 | 5.805500 × 1.780000 × 2.835000 |
| mover | 3768 | 0 | 3768/5000 | 0.631000 × 1.278000 × 0.679101 | 0.631000 × 1.278000 × 0.679101 |
| packbox | 1276 | 0 | 1276/2500 | 0.630000 × 0.510500 × 0.655000 | 0.630000 × 0.510500 × 0.655000 |
| room | 8988 | 0 | 8988/10000 | 6.240000 × 2.275000 × 4.970000 | 6.240000 × 2.275000 × 4.970000 |

台灯实体：**Ymin=0.000000，Ymax=0.900000，实高=0.900000，底面锚点 Y=0.000000**。描边不计台灯实高。

## outline_shell 接入约定

sofa、box、lamp、books 各有且仅有一个根节点下的 `outline_shell` Mesh，沿实体顶点外法线外扩，正向绕序，配 `CULL_FRONT`，无中心等比放大。书堆描边覆盖封面、书脊和书签；排除内缩的 pages_mat 页块/页边，书堆实体几何、UV、变换、材质和贴图保持 s0。

现有 `Main.ts` 按精确节点名进入描边分支，跳过实体调色和被压件自发光；拾取按逻辑物件中心计算，不遍历描边 Mesh。上述为静态调用链检查，描边切换和画面效果仍需运行时复核。源 .blend 中壳体使用 `sofa_outline_shell` 等带资产前缀名称以避开跨 Scene 的名称冲突，导出 GLB 时均写为精确名 `outline_shell`。

交接后由主程替换实际构建资源，按实体高度更新 FURN_TOP（sofa=1、box=0.5、lamp=0.9、books=0.608），处理顶件竖直缩放与点击中心/镜头/阴影关联，并在玩法镜头隐藏 `cargo_roof`。本轮没有修改这部分源码，也没有把当前网页当成已接入候选包。

保留 `slot_0..6`、`tailgate_ext`、`slot_7`、`tier_tag`、`hand_socket` 及其父子关系。搬工五段动画的完整通道、插值、时序与 s0 相同；每段首、中、末共 15 个采样姿态对照见 `animation_samples.json`。

## 证据与边界

`validation.json` 为八件重导入、实体/描边尺寸与预算、节点、接合和五段动画结果。`renders/` 是同机位资产特写前后图，描边隐藏，仅作离线辅助；`evidence-index.json` 和每张 PNG 的 `.json` 关联平台、基线提交 SHA、图片与资源 SHA-256、产物清单 SHA-256。没有采集桌面或游戏短片。

产物清单 SHA-256：`009e8428589f55fa89032de5820aa54e7b06246b3b4a49148db6e8e8f7a819be`。该清单覆盖 GLB、blend、脚本、实测报告、CSV 和离线图，排除引用清单指纹的文档、memory、图像 sidecar，避免循环指纹。

第 4 关取件前后灯杆/灯罩识别与描边转移、第 9 关书堆高亮、第 7 件连续入槽落稳、共面闪烁连续画面均为 **待核**。Blender 通过不等于游戏画面或微信真机通过。

## 重现

在 clear-room 根目录执行，TEMP/TMP 指向 `extra_v3_1/.work`：

```powershell
& 'D:/Steam/steamapps/common/Blender/blender.exe' --background --factory-startup --python-exit-code 1 --python 'extra_v3_1/scripts/build_assets.py'
& 'D:/Steam/steamapps/common/Blender/blender.exe' --background --factory-startup --python-exit-code 1 --python 'extra_v3_1/scripts/verify_assets.py'
& 'D:/Steam/steamapps/common/Blender/blender.exe' --background --factory-startup --python-exit-code 1 --python 'extra_v3_1/scripts/render_review.py'
& 'D:/Anaconda/python.exe' 'extra_v3_1/scripts/assemble_delivery.py'
```

重建会更新本目录产物。`rebuild_selected.py -- sofa` 等接受八件名称，复用同一生成器重建整套，以保证源 blend 与清单一致；重建后重新验证、渲染并生成指纹。
