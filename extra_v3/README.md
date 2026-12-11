# 搬家日记 3D v3

交付目录独立于 `extra/`、`extra_v2/`。八件 GLB 合计 **795,456 B**。生成源为项目内 Blender 脚本，搬工沿用原骨架与五段动作；没有引入外部模型。

- [八件总览](renders/overview.png)、[六处前后对比](renders/v2-v3-comparison.png)、[双机位图册](gallery.html)
- [面数与包围盒 CSV](inventory.csv)、[生成清单](manifest.json)、[Blender 重新导入结果](validation.json)
- [工期、内存和成本计算](route-comparison.md)
- [实际堆叠与顶件高亮](renders/laya_level9_actual_highlight.png)、[货车空载](renders/laya_truck_empty.png)／[七格满载](renders/laya_truck_full7.png)
- 源工程 `clay_assets_v3.blend`；每件独立 Scene；16 张 800×800 单件图在 `renders/`。

## 实际修改

货车重做独立短驾驶室、深色车窗与可见轮胎，驾驶室移到货厢 +X 端以免遮住房间，保留七格坐标和尾托架；顶盖及近侧上围板属于独立 `cargo_roof` 裁切组，GLB 默认四周封闭带顶，玩法预览隐藏该组、保留低围板。另附 [完整带顶图](renders/truck_roof_closed.png)。台灯重做封顶下扣圆罩、细杆和厚底座，按45°轮廓检查后缩小灯罩、抬高罩口，露出灯杆。纸箱贴纸、胶带距箱面 .002 格，去掉多余棕片，尺寸严格 .5 格。打包箱改灰棕，抬高并避开胶带的拱形提手。房间补右侧边界、压低前墙、书架前移和挂画上移。搬工帽檐抬高上翘，头发拆为后脑与两侧。沙发和书堆 GLB 与 v2 逐字节相同。

台灯另针对正式高俯视机位做前后错位：杆与底部套圈前移 .12 格，罩与灯泡后移 .13 格，细颈连接；总高仍 .9 格，`top_socket=(0,.13,.9)` 为 Blender 坐标。此举让灯杆在高俯视下仍从灯罩前侧露出。

## 几何清单

尺寸为最终模型 X 宽 × Y 高 × Z 深，单位为项目格子。三角面数包含带顶完整货车，不含运行时另建的高亮壳。完整 min/max 在 CSV；Blender 原生坐标 Z 向上，GLB 为 Y 向上。

| 资产 | 三角面 | 宽 × 高 × 深 | GLB 字节 |
|---|---:|---|---:|
| sofa | 2,384 | 1.000 × 1.000 × 1.000 | 56,176 |
| box | 548 | 0.500 × 0.500 × 0.500 | 15,428 |
| lamp | 1,568 | 0.607 × 0.900 × 0.683 | 37,860 |
| books | 1,448 | 0.851 × 0.608 × 0.662 | 36,632 |
| truck | 9,364 | 5.806 × 1.780 × 2.835 | 217,928 |
| mover | 3,768 | 0.631 × 1.278 × 0.679 | 191,916 |
| packbox | 1,276 | 0.630 × 0.510 × 0.655 | 32,972 |
| room | 8,556 | 6.220 × 2.260 × 4.970 | 206,544 |

## 验证与接入范围

Blender 重新导入全部八件，检查面数预算、有限坐标、嵌入材质、底面锚点、房间节点、货车七格与尾托架、搬工骨架和 `hand_socket`。五段动作按节点名比对完整关键帧与时长，并各采样首、中、末帧验证变形。`previous_versions_sha256.json` 保存两旧目录所有文件的制作前指纹；校验脚本逐一复查。

`scripts/review_runtime.cjs` 只在临时本地 HTTP 响应内替换 v3 GLB，并同步 `FURN_TOP` 红 1.0／黄 .5／绿 .608、隐藏车顶裁切组、补可搬顶高亮、将被新驾驶室占用的右侧两名搬工待机点移到车前空地；正式 `src/` 与 `out-web/` 未替换。预览截图是无界面的本机 Chrome 在手机尺寸下运行当前 LayaAir 游戏，不能当作微信真机测试。正式接入仍须带入相同修改后重新构建微信包。

最终静态检查为 `runtime_review.json` 的27项，8件哈希均为当前版本；此前完整动作检查38项保存在 `runtime_animation_review.json`，其中只有台灯随后修改，货车/搬工等7件未改。搬运与七格满载图属于该次动作留证，最终1/4/9关图与空车图已按最新台灯重拍。高俯视390px图里台灯杆和底座已露出，杆仍显短细；书堆在现有引擎增亮下偏白，正式接入时仍需调运行内亮度。离线渲染与技术通过不等于用户美术终验。

## 重现

在项目根目录执行，Blender 与 Python 均从 D 盘调用，临时目录指向交付目录 `.work/`：

```powershell
& 'D:/Steam/steamapps/common/Blender/blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210/clear-room/extra_v3/scripts/build_assets.py'
& 'D:/Steam/steamapps/common/Blender/blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210/clear-room/extra_v3/scripts/verify_assets.py'
& 'D:/Anaconda/python.exe' 'box导出_20261210/clear-room/extra_v3/scripts/assemble_delivery.py'
```

生产日志在 `logs/`。本次无全局键鼠模拟、前台控制、桌面截图或账号操作；Git 提交与合入由应用处理。
