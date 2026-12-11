"""Build the requested inventory, contact sheet and local image gallery."""
import pathlib,json,csv,html
from PIL import Image,ImageDraw,ImageFont

root=pathlib.Path(__file__).resolve().parents[1]
m=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
v=json.loads((root/'validation.json').read_text(encoding='utf-8'))
assert v['result']=='PASS'
labels={'sofa':'红沙发','box':'黄纸箱','lamp':'蓝台灯','books':'绿书堆','truck':'七格货车','mover':'搬工','packbox':'打包箱','room':'无床房间壳'}
rows=[]
for a in m['assets']:
    x,depth,height=a['dimensions_xyz_blender']
    rows.append([a['name'],a['triangles'],a['budget'],x,height,depth,len(a['materials']),a['bytes']])
    for view in ['iso','threequarter']:
        p=root/'renders'/f"{a['name']}_{view}.png"
        with Image.open(p) as im: assert im.size==(800,800)
with (root/'inventory.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['asset','triangles','triangle_budget','width_X','height_Y','depth_Z','materials','bytes']);w.writerows(rows)
font='C:/Windows/Fonts/msyh.ttc'
title=ImageFont.truetype(font,37)
body=ImageFont.truetype(font,23)
small=ImageFont.truetype(font,18)
sheet=Image.new('RGB',(1664,1056),'#f2eadf')
d=ImageDraw.Draw(sheet)
d.text((32,18),'软软整理 · Blender 3D 资产 v2',font=title,fill='#533f34')
d.text((34,76),'8 件资产 / 45° 等距渲染 / 同一色板、灯光与哑光材质',font=small,fill='#806958')
for i,a in enumerate(m['assets']):
    x=32+(i%4)*408;y=122+(i//4)*458
    im=Image.open(root/'renders'/f"{a['name']}_iso.png").convert('RGB').resize((384,384),Image.Resampling.LANCZOS)
    sheet.paste(im,(x,y))
    d.text((x+8,y+389),labels[a['name']],font=body,fill='#533f34')
    d.text((x+8,y+423),f"{a['name']} · {a['triangles']:,} tris",font=small,fill='#806958')
sheet.save(root/'renders'/'overview.png')
table='\n'.join('| '+ ' | '.join([r[0],str(r[1]),str(r[2]),f'{r[3]:.3f} × {r[4]:.3f} × {r[5]:.3f}',str(r[6]),f'{r[7]/1024:.1f} KB'])+' |' for r in rows)
total=sum(r[-1] for r in rows)
readme=f'''# 软软整理 · 3D 资产 v2

交付：2026-12-10。用 SSD 上的 Blender {m['generator']} 重新建模，旧 `../extra/` 的 8 个 GLB SHA-256 均保持一致。

## 查看与使用

- [本地双机位图册](gallery.html) / [八件总览](renders/overview.png)。
- 根目录 8 个同名 `.glb` 是运行时模型，总计 {total/1024:.1f} KB；图集已嵌入每个 GLB，可单文件移动。
- `clay_assets_v2.blend` 包含 8 个按资产命名的独立 Scene、建模对象、材质、灯光与相机。
- `scripts/build_assets.py` 可重新建模、导出与渲染；`scripts/verify_assets.py` 重新导入核查；`scripts/review_runtime.cjs` 运行隔离的游戏预览。
- `manifest.json` 记录节点、尺寸、面数、材质、色板与旧版指纹；`validation.json` 记录最终 GLB 校验；`inventory.csv` 便于表格查看。

## 清单

尺寸按 GLB 的 X 宽、Y 高、Z 深排列，单位为项目格子单位，不解释成米。三角面数按最终 GLB 索引统计。

| 资产 | 三角面 | 预算 | 宽 × 高 × 深 | 材质数 | GLB 大小 |
|---|---:|---:|---|---:|---:|
{table}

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
& 'D:\\Steam\\steamapps\\common\\Blender\\blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210\\clear-room\\extra_v2\\scripts\\build_assets.py'
& 'D:\\Steam\\steamapps\\common\\Blender\\blender.exe' --background --factory-startup --python-exit-code 1 --python 'box导出_20261210\\clear-room\\extra_v2\\scripts\\verify_assets.py'
node 'box导出_20261210\\clear-room\\extra_v2\\scripts\\review_runtime.cjs'
python 'box导出_20261210\\clear-room\\extra_v2\\scripts\\assemble_delivery.py'
```

所有新网格由本次 Blender 脚本生成，未下载第三方模型；搬工骨架与动画来自项目已有 `extra/mover.glb`。GPU 的 OptiX 内核编译失败，最终展示图改用 CPU Cycles 完成。相关日志在 `logs/`。
'''
(root/'README.md').write_text(readme,encoding='utf-8')
cards=[]
for a in m['assets']:
    n=a['name'];x,z,y=a['dimensions_xyz_blender']
    cards.append(f'''<article><header><h2>{labels[n]} <small>{n}</small></h2><a href="{n}.glb">GLB ↓</a></header><div class="views"><figure><img src="renders/{n}_iso.png" alt="{labels[n]}等距图"><figcaption>45° 等距俯视</figcaption></figure><figure><img src="renders/{n}_threequarter.png" alt="{labels[n]}正视图"><figcaption>3/4 正视</figcaption></figure></div><p>{a['triangles']:,} tris / {a['budget']:,} · {x:.3f} × {y:.3f} × {z:.3f} · {a['bytes']/1024:.1f} KB</p></article>''')
gallery='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>软软整理 · 3D 资产 v2</title><style>body{margin:0;background:#f2eadf;color:#533f34;font:16px/1.6 system-ui,"Microsoft Yahei",sans-serif}main{max-width:1120px;margin:40px auto;padding:0 20px}h1{font-size:34px;margin-bottom:5px}h2{margin:0;font-size:22px}a{color:#557a64}small{font-weight:400;color:#967e6b}article{background:#fffaf3;border:1px solid #dfd0bf;border-radius:18px;padding:20px;margin:24px 0}header{display:flex;justify-content:space-between;align-items:center}.views{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:15px 0 0}img{width:100%;display:block;border-radius:12px}figcaption{color:#967e6b;margin-top:6px}p{margin:12px 0;color:#806958}.overview{max-width:100%;margin:25px 0}.note{padding:14px 18px;background:#e6dccb;border-radius:12px}@media(max-width:650px){.views{grid-template-columns:1fr}h1{font-size:26px}}</style><main><h1>软软整理 · 3D 资产 v2</h1><p>8 件 Blender 模型 · 双机位渲染 · 圆角哑光 · 旧 extra 保留</p><p><a href="clay_assets_v2.blend">Blender 源文件</a>　<a href="inventory.csv">尺寸与面数表</a>　<a href="README.md">使用与验证说明</a></p><p class="note">这是独立资产交付，正式游戏尚未替换资源。沙发与纸箱已按 1 : 0.5 定标；接入需同步堆叠高度与顶件高亮。</p><img class="overview" src="renders/overview.png" alt="八件资产总览">'''+''.join(cards)+'''<article><h2>实际 LayaAir 相机与装载检查</h2><p>隔离的本机 headless 预览；素材与展示图采用同一组 GLB。灯光和硬接触影沿用现有游戏。</p><div class="views"><figure><img src="renders/laya_level4.png" alt="第四关预览"><figcaption>第四关 · 新尺寸高度表</figcaption></figure><figure><img src="renders/laya_cargo.png" alt="两件货物已上车"><figcaption>两件沙发完成搬运，装载 2/7</figcaption></figure></div></article></main></html>'''
(root/'gallery.html').write_text(gallery,encoding='utf-8')
print('DELIVERY_READY',len(rows),'GLBs',total,'bytes')
