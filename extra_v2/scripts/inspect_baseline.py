import bpy, json, pathlib

base = pathlib.Path(__file__).resolve().parents[2] / 'extra'
result = {}
for path in sorted(base.glob('*.glb')):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    points = [o.matrix_world @ v.co for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'outline_shell' for v in o.data.vertices]
    low = [min(v[i] for v in points) for i in range(3)]
    high = [max(v[i] for v in points) for i in range(3)]
    result[path.stem] = {'blender_bounds': [low, high], 'objects': [o.name for o in bpy.context.scene.objects]}
    for o in bpy.context.scene.objects:
        if o.type == 'ARMATURE':
            result[path.stem]['bones'] = {b.name: {'head':list(b.head_local), 'tail':list(b.tail_local)} for b in o.data.bones}
    if path.stem == 'mover':
        result[path.stem]['actions'] = [(a.name, list(a.frame_range)) for a in bpy.data.actions]
(pathlib.Path(__file__).resolve().parents[1] / 'baseline.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print('BASELINE_READY', json.dumps(result), flush=True)
