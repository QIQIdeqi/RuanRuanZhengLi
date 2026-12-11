"""Re-import all eight exported GLBs with Blender; fail on contract violations."""
import bpy, pathlib, json, struct, math, hashlib

root=pathlib.Path(__file__).resolve().parents[1]
manifest=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
results=[]
for asset in manifest['assets']:
    name=asset['name']
    p=root/(name+'.glb')
    raw=p.read_bytes()
    magic,version,length=struct.unpack_from('<III',raw)
    assert (magic,version,length)==(0x46546c67,2,len(raw))
    n=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+n])
    assert len(g['scenes'])==1,(name,'scene leakage')
    tris=sum(g['accessors'][p['indices']]['count']//3 for m in g['meshes'] for p in m['primitives'])
    assert tris==asset['triangles'] and tris<=asset['budget'],(name,tris)
    assert g.get('images') and all('bufferView' in i for i in g['images'])
    assert all(.70<=m['pbrMetallicRoughness']['roughnessFactor']<=.85 and m['pbrMetallicRoughness'].get('metallicFactor',1)<=.05 for m in g['materials'])
    assert not any('uri' in x for k in ['images','buffers'] for x in g.get(k,[]))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(p))
    meshes=[o for o in bpy.context.scene.objects if o.type=='MESH' and o.name!='Icosphere']
    bpy.context.view_layer.update()
    pts=[o.matrix_world@v.co for o in meshes for v in o.data.vertices]
    low=[min(v[i] for v in pts) for i in range(3)]
    high=[max(v[i] for v in pts) for i in range(3)]
    assert all(math.isfinite(c) for v in pts for c in v)
    if name in ['sofa','box']:
        target=1 if name=='sofa' else .5
        assert all(abs(high[i]-low[i]-target)<.0001 for i in range(3))
    if name!='room': assert abs(low[2])<.0001,(name,'bottom anchor',low)
    nodes={n.get('name'):n for n in g['nodes']}
    if name=='truck':
        for i in range(7):
            a=nodes['slot_'+str(i)]['translation']
            assert max(abs(a[j]-[(i-3)*.6,.45,.5][j]) for j in range(3))<.0001
        assert {'tailgate_ext','slot_7'}<=nodes.keys()
    if name=='mover':
        assert {a['name'] for a in g['animations']}=={'idle','walk','lift','carry_walk','drop'}
        assert g.get('skins') and 'hand_socket' in nodes
    else: assert not g.get('skins')
    if name=='packbox': assert 'tier_tag' in nodes
    if name=='room':
        assert {'floor','wall_back','wall_left','wall_front_low','decorations','door_frame'}<=nodes.keys()
        assert 'bed' not in nodes
    results.append({'name':name,'import':'PASS','triangles':tris,'dimensions_blender':[round(high[i]-low[i],6) for i in range(3)],'embedded_materials':'PASS','bottom_z':round(low[2],6),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
assert manifest['old_sha256']=={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (root.parent/'extra').glob('*.glb')}
(root/'validation.json').write_text(json.dumps({'result':'PASS','old_extra_unchanged':True,'assets':results},indent=2),encoding='utf-8')
print('REIMPORT_8_PASS',flush=True)
