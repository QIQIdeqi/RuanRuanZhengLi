"""Reimport the eight v3.1 GLBs and verify their asset contracts in Blender."""
import bpy, bmesh, pathlib, json, struct, math, hashlib
from mathutils import Vector, Matrix, Quaternion
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[1]
PREVIOUS = ROOT.parent / 'extra_v3'
NAMES = ['sofa', 'box', 'lamp', 'books', 'truck', 'mover', 'packbox', 'room']
OUTLINED = {'sofa', 'box', 'lamp', 'books'}
TOL = .0001


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def gltf(path):
    raw = path.read_bytes()
    assert struct.unpack_from('<III', raw) == (0x46546c67, 2, len(raw)), path
    count = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + count])
    doc['_binary'] = raw[28 + count:]
    return doc


def accessor(g, index):
    a = g['accessors'][index]
    v = g['bufferViews'][a['bufferView']]
    fmt, width = {5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [struct.unpack_from('<' + fmt * n, g['_binary'], start + i * v.get('byteStride', n * width)) for i in range(a['count'])]


def action_signature(g):
    return {a['name']: sorted((g['nodes'][c['target']['node']]['name'], c['target']['path'],
        a['samplers'][c['sampler']].get('interpolation', 'LINEAR'),
        accessor(g, a['samplers'][c['sampler']]['input']), accessor(g, a['samplers'][c['sampler']]['output']))
        for c in a['channels']) for a in g.get('animations', [])}


def load(path):
    mesh_names = {n['name'] for n in gltf(path)['nodes'] if 'mesh' in n}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()
    # Blender creates armature display meshes; only actual glTF mesh nodes are assets.
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name in mesh_names]
    assert {o.name for o in meshes} == mesh_names, ('glTF mesh node import mismatch', mesh_names)
    return meshes


def points(objects, evaluated=False):
    deps = bpy.context.evaluated_depsgraph_get()
    out = []
    for original in objects:
        o = original.evaluated_get(deps) if evaluated else original
        out.extend(o.matrix_world @ v.co for v in o.data.vertices)
    assert out and all(math.isfinite(c) for v in out for c in v)
    return out


def bounds(pts, yup=False):
    if yup:
        pts = [Vector((v.x, v.z, -v.y)) for v in pts]
    low = [min(v[i] for v in pts) for i in range(3)]
    high = [max(v[i] for v in pts) for i in range(3)]
    return {'min': [round(v, 6) for v in low], 'max': [round(v, 6) for v in high],
            'size': [round(high[i] - low[i], 6) for i in range(3)]}


def triangles(objects):
    return sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)


def rounded(values):
    return tuple(round(v, 5) for v in values)


def node_contract(g, names):
    parents = {child: i for i, node in enumerate(g['nodes']) for child in node.get('children', [])}
    result = {}
    for i, node in enumerate(g['nodes']):
        name = node.get('name')
        if name not in names:
            continue
        if 'matrix' in node:
            m = Matrix([node['matrix'][j:j+4] for j in range(0, 16, 4)]).transposed()
        else:
            r = node.get('rotation', [0, 0, 0, 1])
            m = Matrix.LocRotScale(Vector(node.get('translation', [0, 0, 0])), Quaternion((r[3], *r[:3])), Vector(node.get('scale', [1, 1, 1])))
        result[name] = {'parent': g['nodes'][parents[i]].get('name') if i in parents else None,
                        'local_matrix_game_yup': [rounded(row) for row in m]}
    assert result.keys() == set(names), ('protected node missing', names, result.keys())
    return result


def book_signature():
    """Compare transforms, material meaning and corner geometry, ignoring vertex order."""
    materials = {}
    def mat_signature(m):
        if m.name not in materials:
            p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            images = []
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image:
                    im = n.image
                    pixels = struct.pack('<' + 'f' * len(im.pixels), *[round(v, 6) for v in im.pixels])
                    images.append((tuple(im.size), hashlib.sha256(pixels).hexdigest()))
            materials[m.name] = (m.name, rounded(p.inputs['Base Color'].default_value),
                round(p.inputs['Metallic'].default_value, 5), round(p.inputs['Roughness'].default_value, 5),
                round(p.inputs['Specular IOR Level'].default_value, 5), sorted(images))
        return materials[m.name]
    records = {}
    for o in bpy.context.scene.objects:
        if o.name == 'outline_shell':
            continue
        rec = {'parent': o.parent.name if o.parent else None, 'local_matrix': [rounded(row) for row in o.matrix_local]}
        if o.type == 'MESH':
            mesh = o.data
            mesh.calc_loop_triangles()
            uv = mesh.uv_layers.active
            faces = []
            for tri in mesh.loop_triangles:
                verts = [rounded(mesh.vertices[mesh.loops[li].vertex_index].co) +
                    rounded(mesh.corner_normals[li].vector) + (rounded(uv.data[li].uv) if uv else ()) for li in tri.loops]
                canon = min(tuple(verts[i:] + verts[:i]) for i in range(3))
                faces.append((repr(mat_signature(mesh.materials[tri.material_index])), canon))
            rec['triangles'] = sorted(faces)
        records[o.name] = rec
    return records


def pose_samples(meshes):
    rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    tracks = list(rig.animation_data.nla_tracks)
    rig.animation_data.action = None
    for tr in tracks:
        tr.mute = True
    samples = {}
    for tr in tracks:
        tr.mute = False
        strip = tr.strips[0]
        for frame in [strip.frame_start, (strip.frame_start + strip.frame_end) / 2, strip.frame_end]:
            bpy.context.scene.frame_set(int(frame), subframe=frame - int(frame))
            bpy.context.view_layer.update()
            mats = {b.name: [float(x) for row in b.matrix for x in row] for b in rig.pose.bones}
            samples[(strip.action.name, round(frame, 5))] = {'bones': mats, 'bounds': bounds(points(meshes, True), True)}
        tr.mute = True
    bpy.context.scene.frame_set(0)
    assert len(samples) == 15, ('animation sample count', len(samples))
    return samples


def islands(meshes, palette):
    """Recover authoring parts from joined meshes, welding exported normal/UV splits."""
    result, colors = [], list(palette)
    for o in meshes:
        parent = list(range(len(o.data.vertices)))
        def find(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i
        def union(a, b):
            parent[find(a)] = find(b)
        same = {}
        for v in o.data.vertices:
            key = tuple(round(c, 6) for c in v.co)
            if key in same:
                union(v.index, same[key])
            else:
                same[key] = v.index
        for p in o.data.polygons:
            for v in p.vertices[1:]:
                union(p.vertices[0], v)
        groups = defaultdict(list)
        for v in o.data.vertices:
            groups[find(v.index)].append(v.index)
        color_by_group, uv = {}, o.data.uv_layers.active
        for p in o.data.polygons:
            if uv:
                u, v = uv.data[p.loop_start].uv
                i = min(7, int(u * 8)) + 8 * min(7, int(v * 8))
                color_by_group[find(p.vertices[0])] = colors[i] if i < len(colors) else None
        for key, indices in groups.items():
            b = bounds([o.matrix_world @ o.data.vertices[i].co for i in indices])
            result.append(dict(b, color=color_by_group.get(key), object=o, indices=indices))
    return result


def one(parts, predicate, label):
    selected = [p for p in parts if predicate(p)]
    assert len(selected) == 1, (label, len(selected), [(p['color'], p['min'], p['max']) for p in selected])
    return selected[0]


def contact_checks(name, parts):
    checks = {}
    if name == 'sofa':
        base = one(parts, lambda p: p['color'] == 'red_dark', 'sofa base')
        feet = [p for p in parts if p['color'] == 'wood']
        assert len(feet) == 4
        overlaps = [p['max'][2] - base['min'][2] for p in feet]
        assert min(overlaps) > .005, ('feet must enter base', overlaps)
        checks['foot_base_overlap_z'] = overlaps
    elif name == 'box':
        carton = one(parts, lambda p: p['color'] == 'yellow', 'carton')
        tape = one(parts, lambda p: p['color'] == 'tape', 'continuous wrapped tape')
        obj, ids = carton['object'], set(carton['indices'])
        tree = BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
            [tuple(p.vertices) for p in obj.data.polygons if all(i in ids for i in p.vertices)], all_triangles=False)
        tape_obj = tape['object']
        unique = {tuple(round(c, 7) for c in tape_obj.matrix_world @ tape_obj.data.vertices[i].co) for i in tape['indices']}
        signed = []
        for pt in unique:
            point = Vector(pt)
            nearest, normal, _, _ = tree.find_nearest(point)
            signed.append((point-nearest).dot(normal))
        buried = [d for d in signed if d < -.0001]
        assert len(buried) * 2 == len(unique), ('each tape profile ring must enter carton', len(buried), len(unique), signed)
        assert min(buried) > -.003 and max(buried) < -.0001
        checks['wrapped_tape'] = {'continuous_islands': 1, 'vertices': len(unique),
            'buried_inner_vertices': len(buried), 'inner_signed_distance_min': min(buried),
            'inner_signed_distance_max': max(buried), 'outer_signed_distance_max': max(signed)}
    elif name == 'room':
        shelf = one(parts, lambda p: p['color'] == 'wood' and 1.6 < p['size'][0] < 1.7 and .35 < p['size'][1] < .45, 'wall shelf')
        back = one(parts, lambda p: p['object'].parent and p['object'].parent.name == 'wall_back' and p['size'][2] > 1.9, 'back wall')
        overlap = shelf['max'][1] - back['min'][1]
        assert overlap > .005, ('shelf must enter wall', overlap)
        corners = [p for p in parts if p['color'] == 'wall_edge' and p['size'][2] > 1.9 and .20 <= p['size'][0] <= .40 and .20 <= p['size'][1] <= .40]
        assert corners, 'room requires an overlapping corner joint'
        left = one(parts, lambda p: p['object'].parent and p['object'].parent.name == 'wall_left' and p['color'] == 'wall_soft' and p['size'][2] > 1.9, 'left wall')
        joint = corners[0]
        overlaps = {label: [min(joint['max'][i], wall['max'][i])-max(joint['min'][i], wall['min'][i]) for i in range(3)]
                    for label, wall in [('back', back), ('left', left)]}
        assert all(min(v) > .025 for v in overlaps.values()), ('corner overlaps both walls', overlaps)
        checks.update(shelf_wall_overlap_y=overlap, corner_joint_wall_overlaps=overlaps,
            corner_joint_bounds=[{'min': p['min'], 'max': p['max']} for p in corners])
    elif name == 'mover':
        buttons = [p for p in parts if p['color'] == 'buckle']
        straps = [p for p in parts if p['color'] == 'khaki_dark' and .035 < p['size'][0] < .045 and .13 < p['size'][2] < .15]
        assert len(buttons) == len(straps) == 2, ('mover buttons/straps', len(buttons), len(straps))
        overlaps = []
        for button in buttons:
            strap = min(straps, key=lambda p: abs(p['min'][0] - button['min'][0]))
            overlap = button['max'][1] - strap['min'][1]
            assert overlap > .0001, ('buckle must enter strap', overlap)
            overlaps.append(overlap)
            for part in [button, strap]:
                o = part['object']
                for index in part['indices']:
                    weights = [(o.vertex_groups[g.group].name, g.weight) for g in o.data.vertices[index].groups if g.weight > 1e-6]
                    assert weights == [('spine', 1.0)], ('button/strap skin', weights)
        checks.update(button_strap_overlap_y=overlaps, button_and_strap_skin='spine:1.0')
    elif name == 'lamp':
        stem = one(parts, lambda p: p['color'] == 'blue_dark' and p['size'][2] > .4 and abs((p['min'][1]+p['max'][1])/2+.12)<.001, 'lamp visible stem')
        neck = one(parts, lambda p: p['color'] == 'blue_dark' and p['min'][2] > .6 and p['size'][1] > .10 and p['size'][2] < .06, 'lamp horizontal neck')
        shade = one(parts, lambda p: p['color'] == 'blue' and p['min'][2] > .5, 'lamp shade')
        assert neck['size'][1] < .245, ('neck shortened', neck['size'])
        assert neck['min'][1] <= stem['max'][1] and neck['max'][1] >= stem['min'][1]
        assert neck['max'][1] <= .20, ('neck must terminate inside shade', neck['max'])
        assert neck['max'][1] >= shade['min'][1] + .07, ('neck must enter shade', neck['max'], shade['min'])
        checks.update(stem_preserved=True, neck_bounds={'min': neck['min'], 'max': neck['max']}, neck_y_length=neck['size'][1])
    elif name == 'truck':
        trays = sorted([p for p in parts if p['color'] == 'seat'], key=lambda p: p['min'][0])
        insets = sorted([p for p in parts if p['color'] == 'mint_inner'], key=lambda p: p['min'][0])
        assert len(trays) == len(insets) == 7, ('truck tray count', len(trays), len(insets))
        offsets = [inset['max'][2] - tray['max'][2] for tray, inset in zip(trays, insets)]
        assert min(offsets) >= .002, ('truck tray/inset tops must not be coplanar', offsets)
        assert all(abs(p['max'][2]-.45)<TOL for p in insets), 'inset top preserves slot height .45'
        body = one(parts, lambda p: p['object'].parent and p['object'].parent.name == 'truck_root' and p['size'][0] > 4.5 and p['size'][2] > 1.4, 'unioned cargo body')
        roof = one(parts, lambda p: p['object'].parent and p['object'].parent.name == 'cargo_roof' and p['size'][0] > 4.5, 'unioned roof body')
        for label, part in [('cargo_body', body), ('cargo_roof', roof)]:
            bm = bmesh.new()
            bm.from_mesh(part['object'].data)
            ids = set(part['indices'])
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in ids], context='VERTS')
            bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
            assert all(e.is_manifold for e in bm.edges), ('truck union body is not closed', label)
            assert bm.calc_volume(signed=True)>0, ('truck union body winding', label)
            bm.free()
        checks.update(tray_inset_top_offsets_z=offsets, cargo_and_roof_closed_manifold=True,
            roof_to_fixed_wall_overlap_z=body['max'][2]-1.60)
    return checks


def source_normal_reference(name, solid):
    """Use original authoring polygons: glTF triangulation can alter averaged normals."""
    thickness = {'sofa': .008, 'box': .006, 'lamp': .004, 'books': .004}[name]
    expected = []
    for source in solid:
        bm = bmesh.new()
        bm.from_mesh(source.data)
        if name == 'books':
            pages = {i for i, m in enumerate(source.data.materials) if m.name.startswith('pages_mat')}
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in pages], context='FACES')
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        normal_matrix = source.matrix_world.to_3x3().inverted().transposed()
        expected.extend((source.matrix_world @ (v.co + v.normal * thickness),
                         source.matrix_world @ v.co, (normal_matrix @ v.normal).normalized()) for v in bm.verts)
        bm.free()
    return expected


def outline_checks(name, solid, shells):
    assert len(shells) == 1 and shells[0].parent and shells[0].parent.parent is None, (name, 'one root-child shell')
    shell = shells[0]
    bm = bmesh.new()
    bm.from_mesh(shell.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    assert all(e.is_manifold for e in bm.edges), (name, 'outline must be closed')
    remaining, volumes = set(bm.faces), []
    while remaining:
        stack, connected = [remaining.pop()], []
        while stack:
            face = stack.pop()
            connected.append(face)
            for edge in face.edges:
                for neighbor in edge.link_faces:
                    if neighbor in remaining:
                        remaining.remove(neighbor)
                        stack.append(neighbor)
        volume = sum(f.verts[0].co.dot(f.verts[i].co.cross(f.verts[i+1].co)) / 6
                     for f in connected for i in range(1, len(f.verts)-1))
        assert volume > 0, (name, 'inverted outline component', volume)
        volumes.append(volume)
    bm.free()
    thickness = {'sofa': .008, 'box': .006, 'lamp': .004, 'books': .004}[name]
    expected = normal_references[name]
    source_points = points(solid)
    source_tree = KDTree(len(source_points))
    for i, p in enumerate(source_points):
        source_tree.insert(p, i)
    source_tree.balance()
    source_error = max(source_tree.find(original)[2] for _, original, _ in expected)
    assert source_error < 1e-5, (name, 'authoring source points differ from reimported solids', source_error)
    tree = KDTree(len(expected))
    for i, (expanded, _, _) in enumerate(expected):
        tree.insert(expanded, i)
    tree.balance()
    distances, direction, errors = [], [], []
    for v in shell.data.vertices:
        p = shell.matrix_world @ v.co
        _, index, error = tree.find(p)
        _, original, normal = expected[index]
        delta = p - original
        errors.append(error)
        distances.append(delta.length)
        direction.append(delta.normalized().dot(normal))
    assert max(errors) < 1e-5, (name, 'shell vertex must equal source + outward normal * thickness', max(errors))
    assert max(abs(d-thickness) for d in distances) < 1e-5, (name, 'normal offset length', min(distances), max(distances))
    assert min(direction) > .999, (name, 'outline displacement follows normals', min(direction))
    return {'closed': True, 'outward_winding': True, 'connected_components': len(volumes),
            'min_normal_direction_dot': min(direction), 'min_offset': min(distances), 'max_offset': max(distances),
            'max_expected_expansion_error': max(errors), 'source_reimport_max_error': source_error,
            'normal_reference': 'authoring polygons before glTF triangulation',
            'runtime_cull': 'CULL_FRONT', 'books_pages_excluded': name == 'books'}


manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
assert {a['name'] for a in manifest['assets']} == set(NAMES)
bpy.ops.wm.open_mainfile(filepath=str(ROOT / 'clay_assets_v3_1.blend'))
normal_references = {}
for name in OUTLINED:
    scene = bpy.data.scenes[name]
    bpy.context.window.scene = scene
    bpy.context.view_layer.update()
    normal_references[name] = source_normal_reference(name, [o for o in scene.objects if o.type == 'MESH' and o.get('role') != 'outline_only'])
load(PREVIOUS / 'books.glb')
old_books = book_signature()
old_poses = pose_samples(load(PREVIOUS / 'mover.glb'))
old_actions = action_signature(gltf(PREVIOUS / 'mover.glb'))
results, animation_report, node_report = [], [], []
for asset in manifest['assets']:
    name = asset['name']
    path = ROOT / (name + '.glb')
    g = gltf(path)
    assert len(g['scenes']) == 1, (name, 'scene leakage')
    assert g.get('images') and all('bufferView' in i for i in g['images'])
    assert not any('uri' in x for k in ['images', 'buffers'] for x in g.get(k, []))
    assert all(.70 <= m['pbrMetallicRoughness']['roughnessFactor'] <= .85 and m['pbrMetallicRoughness'].get('metallicFactor', 1) <= .05 for m in g['materials'])
    meshes = load(path)
    shells = [o for o in meshes if o.name == 'outline_shell']
    solid = [o for o in meshes if o.name != 'outline_shell']
    assert bool(shells) == (name in OUTLINED), (name, 'outline membership')
    total, solid_count, outline_count = triangles(meshes), triangles(solid), triangles(shells)
    assert total == asset['triangles'] and total <= asset['budget'], (name, total, asset['budget'])
    assert solid_count == asset['solid_triangles'] and outline_count == asset['outline_triangles']
    solid_bounds, combined_bounds = bounds(points(solid), True), bounds(points(meshes), True)
    if name in ['sofa', 'box']:
        target = 1 if name == 'sofa' else .5
        assert all(abs(d - target) < TOL for d in solid_bounds['size']), (name, solid_bounds)
    if name != 'room':
        assert abs(solid_bounds['min'][1]) < TOL, (name, 'solid bottom anchor', solid_bounds)
    row = {'name': name, 'reimport': 'PASS', 'triangles': total, 'solid_triangles': solid_count,
           'outline_triangles': outline_count, 'budget': asset['budget'],
           'bounds_solid_game_yup': solid_bounds, 'bounds_combined_game_yup': combined_bounds,
           'bytes': path.stat().st_size, 'sha256': digest(path)}
    if name in OUTLINED:
        row['outline'] = outline_checks(name, solid, shells)
    row['contacts'] = contact_checks(name, islands(solid, manifest['palette_srgb']))
    nodes = {o.name: o for o in bpy.context.scene.objects}
    protected = {'truck': ['slot_' + str(i) for i in range(7)] + ['tailgate_ext', 'slot_7'],
                 'packbox': ['tier_tag'], 'mover': ['hand_socket']}.get(name, [])
    if protected:
        before = node_contract(gltf(PREVIOUS / (name+'.glb')), protected)
        after = node_contract(g, protected)
        assert before == after, (name, 'protected node parent or local transform changed', before, after)
        node_report.extend({'asset': name, 'node': key, 'baseline': before[key], 'readback': after[key], 'result': 'PASS'} for key in protected)
    if name == 'books':
        assert book_signature() == old_books, 'books solid node geometry, transforms or materials changed'
        row['solid_preserved_from_v3'] = True
    if name == 'lamp':
        row['lamp_y'] = dict(min_y=solid_bounds['min'][1], max_y=solid_bounds['max'][1],
                             height=solid_bounds['size'][1], bottom_y=solid_bounds['min'][1])
    if name == 'truck':
        assert {'tailgate_ext', 'slot_7', 'cargo_roof', 'cargo_near_wall', 'cab_assembly'} <= nodes.keys()
        for i in range(7):
            p = nodes['slot_' + str(i)].matrix_world.translation
            assert max(abs(p[j] - [(i-3)*.6, -.50, .45][j]) for j in range(3)) < TOL
        assert any(o.parent == nodes['cargo_roof'] for o in meshes), 'separate roof group missing'
        cab_bounds = bounds(points([o for o in meshes if o.parent == nodes['cab_assembly']]))
        assert cab_bounds['max'][1] <= .8 and cab_bounds['max'][0] <= 3.51
        row['slot_readback_game_yup'] = [[round(nodes['slot_' + str(i)].matrix_world.translation[j] * sign, 6)
            for j, sign in [(0, 1), (2, 1), (1, -1)]] for i in range(7)]
    if name == 'mover':
        assert set(old_actions) == {'idle', 'walk', 'lift', 'carry_walk', 'drop'}
        assert action_signature(g) == old_actions, 'mover animation channels/timing differ from v3'
        assert g.get('skins') and 'hand_socket' in nodes
        samples, max_error = pose_samples(meshes), 0
        assert samples.keys() == old_poses.keys()
        for key, pose in samples.items():
            previous = old_poses[key]
            assert pose['bones'].keys() == previous['bones'].keys()
            error = max(abs(a-b) for bone, values in pose['bones'].items() for a,b in zip(values, previous['bones'][bone]))
            max_error = max(max_error, error)
            animation_report.append(dict(clip=key[0], frame=key[1], max_bone_matrix_error_vs_v3=error,
                bounds_game_yup=pose['bounds'], baseline_bounds_game_yup=previous['bounds']))
        assert max_error < 1e-5, ('mover sampled pose drift', max_error)
        row['animation'] = {'clips': sorted(old_actions), 'channels_and_timing_identical_to_v3': True,
            'pose_samples': len(samples), 'max_bone_matrix_error_vs_v3': max_error}
    else:
        assert not g.get('skins')
    if name == 'packbox':
        assert 'tier_tag' in nodes
    if name == 'room':
        assert {'floor', 'wall_back', 'wall_left', 'wall_front_low', 'wall_right_low', 'decorations', 'door_frame'} <= nodes.keys()
        assert 'bed' not in nodes
    asset.update(bounds_solid_game_yup=solid_bounds, bounds_combined_game_yup=combined_bounds)
    results.append(row)
    print('REIMPORT_PASS', name, 'solid', solid_count, 'outline', outline_count, flush=True)

previous_hashes = json.loads((ROOT / 'previous_versions_sha256.json').read_text(encoding='utf-8-sig'))
after_hashes = {p.relative_to(ROOT.parent).as_posix(): digest(p) for folder in ['extra', 'extra_v2', 'extra_v3']
                for p in sorted((ROOT.parent / folder).rglob('*')) if p.is_file()}
(ROOT / 'previous_versions_sha256_after.json').write_text(json.dumps(after_hashes, indent=2, ensure_ascii=False), encoding='utf-8')
assert after_hashes == previous_hashes, 'previous-version files changed, added or removed'
for relative, expected in previous_hashes.items():
    assert digest(ROOT.parent / relative) == expected, relative + ' changed'
actual_previous = {p.relative_to(ROOT.parent).as_posix() for folder in ['extra', 'extra_v2', 'extra_v3']
                   for p in (ROOT.parent / folder).rglob('*') if p.is_file()}
assert actual_previous == set(previous_hashes), 'previous-version file set changed'
baseline = json.loads((ROOT / 'baseline.json').read_text(encoding='utf-8'))
for relative, expected in baseline['source_files'].items():
    assert digest(ROOT.parent / relative) == expected, relative + ' source changed'
(ROOT / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
(ROOT / 'animation_samples.json').write_text(json.dumps(animation_report, indent=2), encoding='utf-8')
(ROOT / 'node_contracts.json').write_text(json.dumps(node_report, indent=2), encoding='utf-8')
(ROOT / 'validation.json').write_text(json.dumps({'result': 'PASS', 'old_directories_unchanged': ['extra', 'extra_v2', 'extra_v3'],
    'previous_files_checked': len(previous_hashes), 'game_sources_unchanged': list(baseline['source_files']),
    'books_solid_preserved_from_v3': True, 'mover_channels_and_timing_identical_to_v3': True,
    'animation_pose_samples': len(animation_report), 'protected_node_contracts': node_report, 'assets': results}, indent=2, ensure_ascii=False), encoding='utf-8')
print('REIMPORT_8_PASS', flush=True)
