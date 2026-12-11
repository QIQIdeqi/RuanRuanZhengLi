"""Re-import all eight exported GLBs with Blender; fail on contract violations."""
import bpy, pathlib, json, struct, math, hashlib

root=pathlib.Path(__file__).resolve().parents[1]
manifest=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
results=[]
def gltf(path):
    raw=path.read_bytes()
    count=struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:20+count])
    doc['_binary']=raw[28+count:]
    return doc

def action_signature(g):
    def values(index):
        a=g['accessors'][index]; v=g['bufferViews'][a['bufferView']]
        assert a['componentType']==5126
        n={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']]
        start=v.get('byteOffset',0)+a.get('byteOffset',0)
        stride=v.get('byteStride',n*4)
        return [tuple(round(x,5) for x in struct.unpack_from('<'+'f'*n,g['_binary'],start+i*stride)) for i in range(a['count'])]
    return {a['name']:[(g['nodes'][c['target']['node']]['name'],c['target']['path'],
                       a['samplers'][c['sampler']].get('interpolation','LINEAR'),
                       values(a['samplers'][c['sampler']]['input']),values(a['samplers'][c['sampler']]['output']))
                      for c in a['channels']] for a in g.get('animations',[])}

for asset in manifest['assets']:
    name=asset['name']
    p=root/(name+'.glb')
    raw=p.read_bytes()
    magic,version,length=struct.unpack_from('<III',raw)
    assert (magic,version,length)==(0x46546c67,2,len(raw))
    n=struct.unpack_from('<I',raw,12)[0]
    g=gltf(p)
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
        assert {'tailgate_ext','slot_7','cargo_roof','cargo_near_wall','cab_assembly'}<=nodes.keys()
        roof_index=next(i for i,n in enumerate(g['nodes']) if n.get('name')=='cargo_roof')
        assert g['nodes'][roof_index].get('children'), 'roof must contain a separate mesh'
        for parent_name,axis,limit in [('cab_assembly',1,.8),('cab_assembly',0,3.51)]:
            pp=[o.matrix_world@v.co for o in meshes if o.parent and o.parent.name==parent_name for v in o.data.vertices]
            assert pp and max(v[axis] for v in pp)<=limit,(name,'cab obstructs room or exceeds framing')
        rp=[o.matrix_world@v.co for o in meshes if o.parent and o.parent.name=='cargo_roof' for v in o.data.vertices]
        assert abs(min(v.z for v in rp)-.55)<.0001, 'cutaway must include the upper loading wall'
    if name=='mover':
        assert {a['name'] for a in g['animations']}=={'idle','walk','lift','carry_walk','drop'}
        assert g.get('skins') and 'hand_socket' in nodes
        old=gltf(root.parent/'extra_v2'/'mover.glb')
        assert action_signature(g)==action_signature(old), 'animation channels or timing changed'
        # Exercise every imported clip at start/middle/end, including deformation.
        rig=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
        sampled=[]
        for tr in rig.animation_data.nla_tracks: tr.mute=True
        for tr in rig.animation_data.nla_tracks:
            tr.mute=False
            strip=tr.strips[0]
            for frame in [strip.frame_start,(strip.frame_start+strip.frame_end)/2,strip.frame_end]:
                bpy.context.scene.frame_set(int(frame),subframe=frame-int(frame))
                deps=bpy.context.evaluated_depsgraph_get()
                posed=[o.evaluated_get(deps).matrix_world@v.co for o in meshes for v in o.evaluated_get(deps).data.vertices]
                assert all(math.isfinite(c) for v in posed for c in v)
                sampled.append({'track':tr.name,'frame':round(frame,3),
                                'bounds':[[round(f(v[i] for v in posed),5) for i in range(3)] for f in [min,max]]})
            tr.mute=True
        (root/'animation_samples.json').write_text(json.dumps(sampled,indent=2),encoding='utf-8')
    else: assert not g.get('skins')
    if name=='packbox': assert 'tier_tag' in nodes
    if name=='room':
        assert {'floor','wall_back','wall_left','wall_front_low','wall_right_low','decorations','door_frame'}<=nodes.keys()
        assert 'bed' not in nodes
    results.append({'name':name,'import':'PASS','triangles':tris,'dimensions_blender':[round(high[i]-low[i],6) for i in range(3)],'embedded_materials':'PASS','bottom_z':round(low[2],6),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()})
assert manifest['old_sha256']=={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (root.parent/'extra').glob('*.glb')}
previous=json.loads((root/'previous_versions_sha256.json').read_text(encoding='utf-8-sig'))
for relative,digest in previous.items():
    assert hashlib.sha256((root.parent/relative).read_bytes()).hexdigest()==digest,relative+' changed'
for name in ['sofa','books']:
    assert (root/(name+'.glb')).read_bytes()==(root.parent/'extra_v2'/(name+'.glb')).read_bytes()
(root/'validation.json').write_text(json.dumps({'result':'PASS','old_extra_unchanged':True,'old_extra_v2_unchanged':True,
 'previous_files_checked':len(previous),'sofa_books_byte_identical_to_v2':True,'mover_animation_channels_and_timing_identical':True,
 'animation_pose_samples':15,'assets':results},indent=2),encoding='utf-8')
print('REIMPORT_8_PASS',flush=True)
