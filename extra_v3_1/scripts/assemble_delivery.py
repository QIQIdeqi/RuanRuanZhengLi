"""Assemble the measured inventory and provenance after reimport and offline renders."""
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(name, data):
    (ROOT / name).write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def assemble():
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
    validation = json.loads((ROOT / 'validation.json').read_text(encoding='utf-8'))
    assert validation['result'] == 'PASS' and len(validation['assets']) == 8
    commit = manifest['baseline']['s0_commit']
    lamp = next(a for a in validation['assets'] if a['name'] == 'lamp')['lamp_y']
    rows = []
    headers = ['asset', 'solid_triangles', 'outline_triangles', 'total_triangles', 'triangle_budget']
    for kind in ['solid', 'combined']:
        for field in ['min', 'max', 'size']:
            headers += [f'{kind}_{field}_{axis}' for axis in 'XYZ']
    for asset in validation['assets']:
        row = [asset['name'], asset['solid_triangles'], asset['outline_triangles'], asset['triangles'], asset['budget']]
        for kind in ['solid', 'combined']:
            for field in ['min', 'max', 'size']:
                row += asset[f'bounds_{kind}_game_yup'][field]
        rows.append(row)
    with (ROOT / 'inventory.csv').open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(headers)
        writer.writerows(rows)

    # The manifest describes immutable payloads. Evidence sidecars and documents
    # cite its digest and stay outside it to avoid a checksum reference cycle.
    payloads = [ROOT / (a['name'] + '.glb') for a in validation['assets']]
    payloads += [ROOT / name for name in ['clay_assets_v3_1.blend', 'clay_palette_v3.png',
        'baseline.json', 'manifest.json', 'validation.json', 'animation_samples.json', 'node_contracts.json',
        'previous_versions_sha256.json', 'previous_versions_sha256_after.json', 'inventory.csv']]
    payloads += sorted((ROOT / 'scripts').glob('*.py'))
    payloads += sorted((ROOT / 'renders').glob('*.png'))
    if (ROOT / 'renders' / 'render_review.json').exists():
        payloads.append(ROOT / 'renders' / 'render_review.json')
    write_json('artifact-manifest.json', {
        'version': '3.1', 'platform': 'Blender 5.2.3 LTS asset export/reimport and offline render',
        'commit_sha': commit, 'candidate_commit_sha': None, 'commit_role': 's0 baseline; extra_v3_1 outputs are uncommitted worktree changes',
        'runtime_build': None, 'files': [
            {'path': p.relative_to(ROOT).as_posix(), 'bytes': p.stat().st_size, 'sha256': digest(p)}
            for p in sorted(set(payloads))]})
    artifact_sha = digest(ROOT / 'artifact-manifest.json')
    (ROOT / 'artifact-manifest.sha256').write_text(artifact_sha + '  artifact-manifest.json\n', encoding='ascii')
    evidence = []
    for path in sorted((ROOT / 'renders').glob('*.png')):
        asset_name = path.stem.split('_')[0]
        origin = ROOT.parent / 'extra_v3' if '_before_' in path.stem else ROOT
        sidecar = {'image': path.relative_to(ROOT).as_posix(), 'image_sha256': digest(path),
            'platform': 'Blender 5.2.3 LTS / Cycles CPU offline asset render', 'commit_sha': commit,
            'commit_role': 's0 baseline; candidate assets are uncommitted', 'candidate_commit_sha': None,
            'artifact_manifest_sha256': artifact_sha,
            'asset_source': (origin / (asset_name + '.glb')).relative_to(ROOT.parent).as_posix(),
            'asset_sha256': digest(origin / (asset_name + '.glb')),
            'scope': 'offline static asset detail; not a game screenshot or runtime acceptance'}
        write_json(path.relative_to(ROOT).as_posix() + '.json', sidecar)
        evidence.append(sidecar)
    write_json('evidence-index.json', {'images': evidence, 'videos': [],
        'pending_runtime_checks': ['level4 before/after take: lamp recognition and outline transfer',
            'level9 highlighted books: cover and page readability',
            'seventh item: continuous insertion through settling and seven countable slots',
            'truck/room seams: continuous frames for flicker']})

    table = '\n'.join(f"| {a['name']} | {a['solid_triangles']} | {a['outline_triangles']} | {a['triangles']}/{a['budget']} | "
        + ' × '.join(f'{v:.6f}' for v in a['bounds_solid_game_yup']['size']) + ' | '
        + ' × '.join(f'{v:.6f}' for v in a['bounds_combined_game_yup']['size']) + ' |'
        for a in validation['assets'])
    text = f'''# 搬家日记 · v3.1 资产交接

八件 GLB 已由 Blender 重新导入通过。源基线为 `{commit}`（本地没有 s0 标签，按上游首次基线提交识别 s0）。本目录为未提交候选产物，由应用负责提交和合入。

旧 `extra/`、`extra_v2/`、`extra_v3/` 共 {validation['previous_files_checked']} 个文件的前后完整 SHA-256 及文件集合相同。`Main.ts`、`logic.ts`、`levels.ts` 的源指纹未变。未接入网页/微信构建，AppID `{manifest['baseline']['appid']}` 仅记录在基线中。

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
{table}

台灯实体：**Ymin={lamp['min_y']:.6f}，Ymax={lamp['max_y']:.6f}，实高={lamp['height']:.6f}，底面锚点 Y={lamp['bottom_y']:.6f}**。描边不计台灯实高。

## outline_shell 接入约定

sofa、box、lamp、books 各有且仅有一个根节点下的 `outline_shell` Mesh，沿实体顶点外法线外扩，正向绕序，配 `CULL_FRONT`，无中心等比放大。书堆描边覆盖封面、书脊和书签；排除内缩的 pages_mat 页块/页边，书堆实体几何、UV、变换、材质和贴图保持 s0。

现有 `Main.ts` 按精确节点名进入描边分支，跳过实体调色和被压件自发光；拾取按逻辑物件中心计算，不遍历描边 Mesh。上述为静态调用链检查，描边切换和画面效果仍需运行时复核。源 .blend 中壳体使用 `sofa_outline_shell` 等带资产前缀名称以避开跨 Scene 的名称冲突，导出 GLB 时均写为精确名 `outline_shell`。

交接后由主程替换实际构建资源，按实体高度更新 FURN_TOP（sofa=1、box=0.5、lamp=0.9、books=0.608），处理顶件竖直缩放与点击中心/镜头/阴影关联，并在玩法镜头隐藏 `cargo_roof`。本轮没有修改这部分源码，也没有把当前网页当成已接入候选包。

保留 `slot_0..6`、`tailgate_ext`、`slot_7`、`tier_tag`、`hand_socket` 及其父子关系。搬工五段动画的完整通道、插值、时序与 s0 相同；每段首、中、末共 15 个采样姿态对照见 `animation_samples.json`。

## 证据与边界

`validation.json` 为八件重导入、实体/描边尺寸与预算、节点、接合和五段动画结果。`renders/` 是同机位资产特写前后图，描边隐藏，仅作离线辅助；`evidence-index.json` 和每张 PNG 的 `.json` 关联平台、基线提交 SHA、图片与资源 SHA-256、产物清单 SHA-256。没有采集桌面或游戏短片。

产物清单 SHA-256：`{artifact_sha}`。该清单覆盖 GLB、blend、脚本、实测报告、CSV 和离线图，排除引用清单指纹的文档、memory、图像 sidecar，避免循环指纹。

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
'''
    (ROOT / 'README.md').write_text(text, encoding='utf-8')
    memory = f'''# 2026-12-11 v3.1 资产执行记录

任务范围：s0 基线 {commit} 上六项资产修复、四件 outline_shell、八件 Blender 重导入、实体与含描边包围盒、台灯实高。输出均在 SSD 的 extra_v3_1，提交及合入由应用处理。

已完成：六项修改见 README；八件重导入 PASS，旧三个目录 {validation['previous_files_checked']} 文件前后指纹和集合不变，三个游戏源文件不变；五段动画 15 姿态对照通过，books 实体保持。台灯 Ymin={lamp['min_y']:.6f}、Ymax={lamp['max_y']:.6f}、高={lamp['height']:.6f}、底面 Y={lamp['bottom_y']:.6f}。描边正向绕序配 CULL_FRONT，预算含壳。

产物清单 SHA-256：{artifact_sha}。全部图片为 Blender 离线辅助图，均有 sidecar 平台、基线提交、资源和清单指纹；未做网页/微信构建、未做游戏实拍和连续短片、未提交推送、未接入 AppID。第4/9关、第7件入槽和连续闪烁仍待核，不能提升为通过。

首次构建 build-01 因书堆壳未排除合并 Mesh 的 pages_mat 超预算失败；修为按面材质排除后 build-02 通过。随后纸箱胶带改为沿实际圆角包覆，build-03 通过；最后补齐清单调色板元数据供验证使用。保留各次原日志，最终有效结果见 validation.json。

后续提示：
1. 复核第 4 关取件对照。
2. 验第 9 关书堆描边。
3. 复核第 7 件入槽短片。
'''
    (ROOT / 'memory' / '2026-12-11-v3_1.md').write_text(memory, encoding='utf-8')
    print('DELIVERY_READY', len(validation['assets']), 'assets', len(evidence), 'images', artifact_sha)


if __name__ == '__main__':
    assemble()
