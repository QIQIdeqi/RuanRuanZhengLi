"""Create inventory, annotated overview, before/after sheet and a local gallery."""
import csv, html, json, pathlib
from PIL import Image, ImageDraw, ImageFont, ImageOps

root=pathlib.Path(__file__).resolve().parents[1]
m=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
v=json.loads((root/'validation.json').read_text(encoding='utf-8'))
assert v['result']=='PASS'
labels=dict(sofa='沙发（复用）',box='纸箱',lamp='台灯（重做）',books='书堆（复用）',truck='七格货车（重做）',mover='搬工',packbox='打包箱',room='房间')
font='C:/Windows/Fonts/msyh.ttc'
title=ImageFont.truetype(font,32)
body=ImageFont.truetype(font,22)
small=ImageFont.truetype(font,17)
rows=[]
sheet=Image.new('RGB',(1664,1080),'#f2eadf');d=ImageDraw.Draw(sheet)
d.text((32,18),'搬家日记 · 3D v3',font=title,fill='#533f34')
d.text((34,67),'8 件 / 双机位 800×800 / 货车车顶独立，预览隐藏 / 沙发、书堆原样复用',font=small,fill='#806958')
cards=[]
for i,a in enumerate(m['assets']):
    n=a['name'];x,depth,height=a['dimensions_xyz_blender']
    rows.append([n,a['triangles'],a['budget'],x,height,depth,len(a['materials']),a['bytes'],*a['bounds_blender'][0],*a['bounds_blender'][1]])
    for view in ['iso','threequarter']:
        with Image.open(root/'renders'/f'{n}_{view}.png') as im: assert im.size==(800,800)
    xx=32+(i%4)*408;yy=110+(i//4)*476
    with Image.open(root/'renders'/f'{n}_iso.png') as im:
        sheet.paste(im.convert('RGB').resize((384,384),Image.Resampling.LANCZOS),(xx,yy))
    d.text((xx+6,yy+391),labels[n],font=body,fill='#533f34')
    d.text((xx+6,yy+424),f'{n} · {a["triangles"]:,} tris · {a["bytes"]:,} B',font=small,fill='#806958')
    cards.append(f'<article><h2>{labels[n]} <small>{n}</small></h2><div class="views"><img src="renders/{n}_iso.png"><img src="renders/{n}_threequarter.png"></div><p>{a["triangles"]:,} tris / {x:.3f} × {height:.3f} × {depth:.3f} 格 / <a href="{n}.glb">GLB</a></p></article>')
sheet.save(root/'renders'/'overview.png')
with (root/'inventory.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f);w.writerow(['asset','triangles','triangle_budget','width_X','height_Y','depth_Z','materials','bytes','min_blender_X','min_blender_Y','min_blender_Z','max_blender_X','max_blender_Y','max_blender_Z']);w.writerows(rows)

changed=['truck','lamp','box','packbox','room','mover']
compare=Image.new('RGB',(1040,2224),'#f2eadf');d=ImageDraw.Draw(compare)
d.text((24,15),'六处定向修改 · 左 v2 / 右 v3',font=title,fill='#533f34')
for i,n in enumerate(changed):
    y=76+i*356
    d.text((20,y+5),labels[n],font=body,fill='#533f34')
    for col,base in enumerate([root.parent/'extra_v2',root]):
        with Image.open(base/'renders'/f'{n}_iso.png') as im:
            compare.paste(im.convert('RGB').resize((332,332),Image.Resampling.LANCZOS),(286+col*354,y))
compare.save(root/'renders'/'v2-v3-comparison.png')

# Native-size and monochrome checks are additional evidence, not phone screenshots.
read=Image.new('RGB',(864,350),'#f2eadf');d=ImageDraw.Draw(read)
d.text((16,10),'缩小轮廓检查（展示渲染，非真机）',font=body,fill='#533f34')
for i,n in enumerate(['lamp','mover','box','packbox']):
    im=Image.open(root/'renders'/f'{n}_iso.png').convert('RGB').resize((160,160),Image.Resampling.LANCZOS)
    read.paste(im,(20+i*216,48));read.paste(ImageOps.grayscale(im).convert('RGB').resize((96,96)),(52+i*216,216))
read.save(root/'renders'/'small-grayscale.png')
total=sum(a['bytes'] for a in m['assets'])
table='\n'.join(f'| {a["name"]} | {a["triangles"]:,} | {a["dimensions_xyz_blender"][0]:.3f} × {a["dimensions_xyz_blender"][2]:.3f} × {a["dimensions_xyz_blender"][1]:.3f} | {a["bytes"]:,} |' for a in m['assets'])
readme=f'''# 搬家日记 3D v3

交付目录独立于 `extra/`、`extra_v2/`。八件 GLB 合计 **{total:,} B**。生成源为项目内 Blender 脚本，搬工沿用原骨架与五段动作；没有引入外部模型。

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
{table}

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
'''
(root/'README.md').write_text(readme,encoding='utf-8')
(root/'gallery.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>搬家日记 3D v3</title><style>body{background:#f2eadf;color:#533f34;font:16px/1.6 system-ui;margin:24px auto;padding:0 20px;max-width:1100px}h1{font-size:32px}article{background:#fffaf3;padding:20px;margin:20px 0;border-radius:12px}small{color:#806958}a{color:#52794d}img{max-width:100%}.views{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:650px){.views{grid-template-columns:1fr}}</style><h1>搬家日记 · 3D v3</h1><p>两件重做、四件定向修改；沙发与书堆复用。</p><p><a href="README.md">说明</a> / <a href="inventory.csv">面数与尺寸</a> / <a href="route-comparison.md">两条路线成本</a></p><img src="renders/overview.png">'''+''.join(cards),encoding='utf-8')
with (root/'gallery.html').open('a',encoding='utf-8') as f:
    f.write('<h2>实际游戏机位 · 390×844 本机预览</h2><p>原游戏相机；隔离响应接入v3。微信真机与正式发布包仍待验证。</p><div class="views">')
    for p in sorted((root/'renders').glob('laya_*.png')):
        f.write(f'<figure><img src="renders/{p.name}"><figcaption>{html.escape(p.stem)}</figcaption></figure>')
    f.write('</div>')
print('DELIVERY_READY',len(rows),'GLBs',total,'bytes')
