"""Rebuild and re-render only named assets after visual review, preserving other scenes."""
import bpy, pathlib, sys, json

root=pathlib.Path(__file__).resolve().parents[1]
names=sys.argv[sys.argv.index('--')+1:]
assert names and set(names)<=set(['box','lamp','truck','mover','packbox','room'])
bpy.ops.wm.open_mainfile(filepath=str(root/'clay_assets_v3.blend'))
namespace={'__name__':'asset_builder','__file__':str(root/'scripts'/'build_assets.py')}
exec(compile((root/'scripts'/'build_assets.py').read_text(encoding='utf-8'),namespace['__file__'],'exec'),namespace)
namespace['ATLAS']=bpy.data.images['clay_palette_v3']
namespace['GPU']=False
m=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
for name in names:
    sc=bpy.data.scenes[name]
    for obj in list(sc.objects): bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.scenes.remove(sc)
    namespace[name]()
    sc,r=namespace['ASSETS'][name]
    sc.render.fps=24;sc.frame_set(0)
    namespace['consolidate'](sc)
    bpy.context.view_layer.update()
    objects=list(sc.objects);meshes=[o for o in objects if o.type=='MESH']
    lo,hi=namespace['bbox'](meshes)
    tris=sum(len(p.vertices)-2 for o in meshes for p in o.data.polygons)
    assert tris<=namespace['BUDGET'][name]
    for o in objects:o.select_set(True)
    bpy.context.view_layer.objects.active=r
    bpy.ops.export_scene.gltf(filepath=str(root/(name+'.glb')),export_format='GLB',use_selection=True,use_active_scene=True,export_yup=True,export_animations=name=='mover',export_animation_mode='NLA_TRACKS',export_skins=True,export_extras=True,export_cameras=False,export_lights=False)
    a=next(a for a in m['assets'] if a['name']==name)
    a.update(triangles=tris,dimensions_xyz_blender=[round(v,6) for v in hi-lo],bounds_blender=[list(lo),list(hi)],materials=sorted({s.material.name for o in meshes for s in o.material_slots}),nodes=[o.name for o in objects],bytes=(root/(name+'.glb')).stat().st_size)
    cam,center,span=namespace['render_setup'](sc,name)
    if name=='truck':
        for o in sc.objects:
            if o.name=='cargo_roof' or (o.parent and o.parent.name=='cargo_roof'):o.hide_render=True
    for kind in ['iso','threequarter']:
        namespace['render_angle'](sc,cam,center,span,kind,root/'renders'/f'{name}_{kind}.png')
    if name=='truck':
        roof_objects=[o for o in sc.objects if o.name=='cargo_roof' or (o.parent and o.parent.name=='cargo_roof')]
        for o in roof_objects:o.hide_render=False
        namespace['render_angle'](sc,cam,center,span,'iso',root/'renders'/'truck_roof_closed.png')
        for o in roof_objects:o.hide_render=True
(root/'manifest.json').write_text(json.dumps(m,indent=2,ensure_ascii=False),encoding='utf-8')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'clay_assets_v3.blend'))
print('REBUILT',names,flush=True)
