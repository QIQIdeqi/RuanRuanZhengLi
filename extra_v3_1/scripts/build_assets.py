"""Blender background authoring. Run from any directory; all outputs stay beside this script."""
import bpy, bmesh, math, json, pathlib, hashlib, sys, shutil
from mathutils import Vector

OUT = pathlib.Path(__file__).resolve().parents[1]
OLD = OUT.parent / 'extra'
V2 = OUT.parent / 'extra_v2'
RENDERS = OUT / 'renders'
RENDERS.mkdir(exist_ok=True)
NAMES = ['sofa', 'box', 'lamp', 'books', 'truck', 'mover', 'packbox', 'room']
BUDGET = dict(sofa=5000, box=2500, lamp=2500, books=2500, truck=10000, mover=5000, packbox=2500, room=10000)
COLORS = {
    'red':'BA5F4D', 'red_light':'D17A63', 'red_dark':'9B4D3E', 'wood':'AB774F',
    'yellow':'DCAD45', 'tape':'F3D896', 'cardboard':'B98653', 'card_edge':'95663F',
    'blue':'619CB8', 'blue_dark':'45768E', 'cream':'F5E4BF', 'page':'E9D9B6',
    'green':'7B9B65', 'green_dark':'52794D', 'green_light':'9AAE79', 'bookmark':'CE9360',
    'mint':'A6C5AE', 'mint_dark':'6D9582', 'mint_inner':'527264', 'seat':'7F9E87',
    'rubber':'4A4940', 'hub':'C5C6AE', 'glass':'8DAEB1', 'light':'F0DCA8',
    'tail_red':'BE705B', 'skin':'E9BD89', 'hair':'654B35', 'khaki':'C7B484',
    'khaki_dark':'AA976E', 'shoe':'71654E', 'wall':'DEA997', 'wall_edge':'F0C8AE',
    'floor_a':'D2AA79', 'floor_b':'DAB584', 'floor_c':'C89D6E', 'trim':'AC8057',
    'white':'F3E9D3', 'clay':'BB8265', 'leaf':'809663', 'leaf_light':'9DB47B',
    'art_sky':'ABC5BE', 'art_hill':'81956F', 'rug':'C9B382', 'label':'F4E3BA',
    'ink':'705E45', 'buckle':'DCCB9F', 'stem':'638059', 'curtain':'EDDBB9',
    'truck_glass':'496470', 'pack_carton':'998976', 'wall_soft':'D7BBA7',
}
SWATCH = {name:i for i,name in enumerate(COLORS)}
MATERIALS = {}
ASSETS = {}


def srgb(v):
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4


def empty(name, parent=None, pos=(0,0,0)):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    o.location = pos
    return o


def material(name):
    if name not in MATERIALS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        p = m.node_tree.nodes.get('Principled BSDF')
        p.inputs['Roughness'].default_value = .80
        p.inputs['Metallic'].default_value = 0
        p.inputs['Specular IOR Level'].default_value = .26
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = ATLAS
        t.interpolation = 'Closest'
        m.node_tree.links.new(t.outputs['Color'], p.inputs['Base Color'])
        MATERIALS[name] = m
    return MATERIALS[name]


def finish(o, name, color, family, parent):
    o.name = name
    o.parent = parent
    o.data.materials.clear()
    o.data.materials.append(material(family))
    uv = o.data.uv_layers.active or o.data.uv_layers.new(name='PaletteUV')
    uv.name = 'PaletteUV'
    index = SWATCH[color]
    for d in uv.data:
        d.uv = ((index % 8 + .5) / 8, (index // 8 + .5) / 8)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def cube(name, pos, size, color, parent, radius=.04, segments=3, family=None, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if radius:
        b = o.modifiers.new('Soft clay corners', 'BEVEL')
        b.width = min(radius, min(size)*.48)
        b.segments = segments
        bpy.ops.object.modifier_apply(modifier=b.name)
        n = o.modifiers.new('Weighted corner normals', 'WEIGHTED_NORMAL')
        n.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=n.name)
    o.rotation_euler = rot
    return finish(o, name, color, family or FAMILY, parent)


def ellipsoid(name, pos, size, color, parent, family=None, segments=16, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=pos)
    o = bpy.context.object
    o.scale = tuple(x/2 for x in size)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, name, color, family or FAMILY, parent)


def lathe(name, profile, color, parent, pos=(0,0,0), steps=20, family=None):
    vertices = [(r*math.cos(2*math.pi*i/steps), r*math.sin(2*math.pi*i/steps), z) for r,z in profile for i in range(steps)]
    faces = [(j*steps+i, j*steps+(i+1)%steps, (j+1)*steps+(i+1)%steps, (j+1)*steps+i) for j in range(len(profile)-1) for i in range(steps)]
    faces += [tuple(reversed(range(steps))), tuple((len(profile)-1)*steps+i for i in range(steps))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.location = pos
    return finish(o, name, color, family or FAMILY, parent)


def new_asset(name, family):
    global FAMILY
    FAMILY = family
    sc = bpy.data.scenes.new(name)
    bpy.context.window.scene = sc
    root = empty(name+'_root' if name != 'packbox' else 'pack_root')
    root['project_units'] = 'grid units; not metres'
    root['generator'] = 'Blender procedural clay v3.1'
    ASSETS[name] = (sc, root)
    return root


def join_parts(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    return o


def consolidate(sc):
    groups = {}
    for o in list(sc.objects):
        if o.type == 'MESH' and not o.modifiers.get('Mover deformation'):
            groups.setdefault(o.parent, []).append(o)
    for parent, objects in groups.items():
        if objects:
            join_parts(objects, parent.name.replace('_root','')+'_body')


def sofa():
    r = new_asset('sofa','sofa_mat')
    for x in [-.36,.36]:
        for y in [-.32,.32]:
            cube('wood_foot', (x,y,.105), (.10,.10,.21), 'wood', r, .022, 2)
    cube('upholstered_base', (0,0,.29), (.96,.94,.24),'red_dark',r,.11)
    cube('back_frame',(0,.35,.64),(1,.30,.72),'red',r,.14)
    for x in [-.40,.40]:
        cube('round_arm',(x,-.05,.53),(.20,.90,.58),'red',r,.095)
    for x in [-.195,.195]:
        cube('seat_cushion',(x,-.12,.46),(.385,.66,.19),'red_light',r,.085,4)
        cube('back_cushion',(x,.245,.76),(.385,.20,.43),'red_light',r,.090,4)
    empty('top_socket',r,(0,0,1))


def wrapped_tape(parent):
    # Follow the carton's actual .035-radius top/front bevel, with a buried inner skin.
    profile=[(.215,.492,0,1)]
    for i in range(7):
        a=i*math.pi/12
        profile.append((-.208-.035*math.sin(a),.457+.035*math.cos(a),-math.sin(a),math.cos(a)))
    profile.append((-.243,.274,-1,0))
    vertices=[]
    for y,z,ny,nz in profile:
        for x,outer in [(-.0525,False),(.0525,False),(.0525,True),(-.0525,True)]:
            dy=.007 if outer else -.002; dz=.008 if outer else -.002
            vertices.append((x,y+ny*dy,z+nz*dz))
    faces=[]
    for j in range(len(profile)-1):
        for k in range(4): faces.append((4*j+k,4*j+(k+1)%4,4*(j+1)+(k+1)%4,4*(j+1)+k))
    faces += [(3,2,1,0),tuple(4*(len(profile)-1)+k for k in range(4))]
    mesh=bpy.data.meshes.new('wrapped_tape'); mesh.from_pydata(vertices,[],faces); mesh.update()
    obj=bpy.data.objects.new('wrapped_tape',mesh); bpy.context.collection.objects.link(obj)
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free()
    finish(obj,'wrapped_tape','tape',FAMILY,parent)


def box():
    r = new_asset('box','box_mat')
    # Tape penetrates the surface slightly, while the full solid stays .5 cubed.
    # All decoration stays inside the strict .5-grid placement envelope.
    cube('carton',(0,.0035,.246),(.50,.493,.492),'yellow',r,.035)
    wrapped_tape(r)
    cube('shipping_label',(-.11,-.244,.18),(.12,.010,.09),'label',r,.001,2)
    for x in [-.143,-.119,-.095]:
        cube('label_lines',(x,-.2495,.18),(.009,.001,.05),'card_edge',r,0)
    empty('top_socket',r,(0,0,.5))


def books():
    r = new_asset('books','books_mat')
    for i,(w,d,angle,c) in enumerate([(.82,.62,-.055,'green_dark'),(.75,.58,.08,'green'),(.67,.55,-.065,'green_light')]):
        g = empty('volume_'+str(i),r,(0,0,i*.20))
        g.rotation_euler.z = angle
        cube('pages',(0,0,.10),(w-.045,d-.04,.13),'page',g,.023,2,family='pages_mat')
        for z in [.018,.182]:
            cube('padded_cover',(0,0,z),(w,d,.036),c,g,.017,2)
        cube('cloth_spine',(-w/2+.018,0,.10),(.036,d,.18),c,g,.016,2)
        for z in [.061,.09,.124]:
            cube('page_edge',(0,-d/2+.017,z),(w-.08,.004,.004),'cream',g,0,family='pages_mat')
        if i==2:
            cube('bookmark',(.14,-.14,.204),(.055,.34,.008),'bookmark',g,.003,1)
    empty('top_socket',r,(0,0,.608))


def mover():
    r = new_asset('mover','mover_mat')
    bpy.ops.import_scene.gltf(filepath=str(OLD/'mover.glb'))
    rig = next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    for o in list(bpy.context.scene.objects):
        if o.type=='MESH':
            bpy.data.objects.remove(o,do_unlink=True)
    rig.parent = r
    rig.animation_data.action = None
    for tr in rig.animation_data.nla_tracks:
        tr.mute=True
    bpy.context.scene.frame_set(0)
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()
    pieces=[]
    def skin(o,bone):
        g=o.vertex_groups.new(name=bone)
        g.add(list(range(len(o.data.vertices))),1,'REPLACE')
        pieces.append(o)
        return o
    skin(cube('jacket',(0,0,.545),(.385,.28,.35),'khaki',r,.105),'spine')
    skin(cube('overalls',(0,-.015,.43),(.34,.27,.20),'khaki_dark',r,.07),'pelvis')
    skin(cube('bib',(0,-.151,.57),(.22,.036,.20),'khaki_dark',r,.03,2),'spine')
    for x in [-.14,.14]:
        skin(cube('strap',(x,-.147,.635),(.04,.025,.14),'khaki_dark',r,.012,2),'spine')
        skin(ellipsoid('button',(x,-.164,.602),(.025,.015,.025),'buckle',r,segments=8,rings=4),'spine')
    for side,x in [('L',.075),('R',-.075)]:
        skin(ellipsoid('trouser_thigh',(x,0,.285),(.17,.21,.24),'khaki_dark',r,segments=12,rings=6),'thigh.'+side)
        skin(ellipsoid('trouser_cuff',(x,0,.16),(.16,.19,.18),'khaki',r,segments=12,rings=6),'shin.'+side)
        skin(cube('work_shoe',(x,-.045,.067),(.18,.29,.134),'shoe',r,.062,3),'foot.'+side)
        sx=1 if side=='L' else -1
        skin(ellipsoid('sleeve',(sx*.208,0,.582),(.17,.24,.23),'khaki',r,segments=12,rings=6),'upperarm.'+side)
        skin(ellipsoid('forearm',(sx*.217,-.008,.462),(.12,.15,.18),'khaki',r,segments=12,rings=6),'forearm.'+side)
        skin(ellipsoid('mitten',(sx*.22,-.018,.383),(.135,.16,.14),'skin',r,segments=12,rings=6),'hand.'+side)
    # Hair occupies the back and sideburns, rather than a sphere through the face.
    skin(ellipsoid('hair_back',(0,.15,.985),(.48,.25,.37),'hair',r),'head')
    for x in [-.255,.255]:
        skin(ellipsoid('sideburn',(x,-.015,1.025),(.065,.13,.16),'hair',r,segments=8,rings=6),'head')
    skin(ellipsoid('face',(0,-.045,.923),(.55,.50,.54),'skin',r),'head')
    skin(ellipsoid('round_cap',(0,.005,1.153),(.63,.59,.25),'khaki',r),'head')
    skin(cube('cap_brim',(0,-.235,1.173),(.61,.29,.055),'khaki_dark',r,.025,3,rot=(-.13,0,0)),'head')
    for x in [-.10,.10]:
        skin(ellipsoid('eye',(x,-.282,.973),(.027,.022,.035),'ink',r,segments=8,rings=4),'head')
    skin(ellipsoid('nose',(0,-.304,.928),(.085,.075,.075),'skin',r,segments=12,rings=6),'head')
    for x in [-.278,.278]:
        skin(ellipsoid('ear',(x,-.005,.927),(.075,.10,.115),'skin',r,segments=8,rings=6),'head')
    mesh=join_parts(pieces,'mover_body')
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    mesh.parent=rig
    mod=mesh.modifiers.new('Mover deformation','ARMATURE')
    mod.object=rig
    for tr in rig.animation_data.nla_tracks:
        tr.mute=False
    print('MOVER_TRACKS',[(tr.name,[s.action.name for s in tr.strips]) for tr in rig.animation_data.nla_tracks],flush=True)


def packbox():
    r=new_asset('packbox','pack_mat')
    cube('shipping_carton',(0,0,.245),(.63,.63,.49),'pack_carton',r,.054)
    for x in [-.17,.17]:
        cube('cross_tape',(x,0,.494),(.075,.596,.015),'tape',r,.006,2)
        cube('front_tape',(x,-.313,.28),(.075,.014,.43),'tape',r,.005,2)
    cube('belt_top',(0,0,.503),(.604,.076,.015),'tape',r,.006,2)
    tag=empty('tier_tag',r)
    cube('color_label',(.04,-.324,.23),(.21,.014,.14),'label',tag,.015,2,family='pack_tag_mat')
    for x in [-.06,-.035,-.01]:
        cube('label_bar',(x,-.333,.23),(.008,.004,.07),'card_edge',r,0)
    # A real arch, centred between tape strips; the hole survives small previews.
    for x in [-.065,.065]:
        cube('handle_leg',(x,-.326,.395),(.025,.026,.10),'ink',r,.010,2)
    cube('handle_grip',(0,-.326,.445),(.155,.028,.028),'ink',r,.012,3)


def room():
    r=new_asset('room','room_mat')
    fl=empty('floor',r)
    cube('foundation',(0,0,-.11),(6.2,4.90,.17),'trim',fl,.075,3)
    for i in range(15):
        for j in range(2):
            cube('wood_plank',(-2.893+i*.413,(-1 if j==0 else 1)*1.2025,-.018),(.405,2.397,.036),['floor_a','floor_b','floor_c'][(i+j)%3],fl,.012,1)
    wb=empty('wall_back',r)
    cube('warm_back',(0,2.39,1.00),(6.20,.18,2.00),'wall_soft',wb,.085,3,family='room_wall_mat')
    cube('wall_cap',(0,2.39,2.015),(6.20,.20,.10),'wall_edge',wb,.048,3,family='room_wall_mat')
    cube('back_skirting',(0,2.275,.115),(6.02,.07,.20),'trim',wb,.032,2)
    wl=empty('wall_left',r)
    cube('warm_left',(-3.01,0,1.00),(.18,4.70,2.00),'wall_soft',wl,.085,3,family='room_wall_mat')
    cube('left_cap',(-3.01,0,2.015),(.20,4.72,.10),'wall_edge',wl,.048,3,family='room_wall_mat')
    cube('left_skirting',(-2.90,0,.115),(.07,4.63,.20),'trim',wl,.032,2)
    fw=empty('wall_front_low',r)
    for x,w in [(-1.73,2.54),(2.06,1.88)]:
        cube('low_wall',(x,-2.36,.09),(w,.18,.18),'wall_soft',fw,.045,3,family='room_wall_mat')
        cube('low_cap',(x,-2.36,.195),(w,.23,.05),'wall_edge',fw,.022,2,family='room_wall_mat')
    wr=empty('wall_right_low',r)
    cube('right_boundary',(3.01,0,.09),(.18,4.70,.18),'wall_soft',wr,.045,3,family='room_wall_mat')
    cube('right_cap',(3.01,0,.195),(.20,4.72,.05),'wall_edge',wr,.022,2,family='room_wall_mat')
    # Corner blocks cover the rounded wall ends, with no coincident outer planes.
    for x,y,h in [(-2.99,2.32,2.08),(-2.99,-2.32,.24),(2.99,2.32,.24),(2.99,-2.32,.24)]:
        cube('corner_joint',(x,y,h/2),(.26,.28,h),'wall_edge',wl if x<0 else wr,.025,2,family='room_wall_mat')
    door=empty('door_frame',r,(.35,-2.35,0))
    for x in [-.70,.70]:
        cube('door_post',(x,0,.43),(.13,.24,.86),'wood',door,.04,2)
    cube('threshold',(0,0,.035),(1.28,.26,.07),'wood',door,.025,2)
    deco=empty('decorations',r)
    win=empty('window',deco,(1.25,2.26,1.22))
    cube('sky',(0,0,0),(1.56,.05,1.15),'art_sky',win,.055,2,family='room_wall_mat')
    for x in [-.8,0,.8]:
        cube('frame_vertical',(x,-.052,0),(.07,.09,1.27),'white',win,.025,2,family='room_wall_mat')
    for z in [-.61,0,.61]:
        cube('frame_horizontal',(0,-.05,z),(1.65,.09,.07),'white',win,.025,2,family='room_wall_mat')
    cube('sill',(0,-.12,-.66),(1.98,.35,.09),'wood',win,.035,2)
    curtain=empty('curtain',deco,(1.25,2.13,1.25))
    for sx in [-1,1]:
        for j in range(3):
            cube('soft_fabric',(sx*(.91+j*.068),-.025,0),(.13,.13,1.30),'curtain',curtain,.063,3)
    cube('curtain_rail',(0,.02,.72),(2.30,.065,.065),'wood',curtain,.03,2)
    shelf=empty('wall_shelf',deco,(-1.55,2.14,.82))
    cube('shelf',(0,0,0),(1.65,.40,.10),'wood',shelf,.04,3)
    for i,c in enumerate(['green','blue','bookmark','green_dark']):
        cube('standing_book',(-.56+i*.16,-.02,.27),(.13,.22,.45+(i%2)*.05),c,shelf,.025,2)
    art=empty('picture_0',deco,(-1.75,2.23,1.67))
    cube('frame',(0,0,0),(.72,.10,.59),'wood',art,.045,3)
    cube('art_paper',(0,-.058,0),(.60,.02,.47),'cream',art,.025,2)
    cube('art_hills',(.01,-.073,-.09),(.48,.01,.19),'art_hill',art,.065,3)
    ellipsoid('art_sun',(-.13,-.085,.095),(.10,.012,.10),'yellow',art,segments=12,rings=6)
    for i,(x,y,s) in enumerate([(-2.55,1.72,1),(2.58,1.85,.85)]):
        pot=empty('plant_'+str(i),deco,(x,y,0))
        lathe('pot',[(.14,0),(.17,.03),(.21,.27),(.23,.30),(.23,.34),(.18,.34)],'clay',pot,steps=16)
        lathe('soil',[(.18,.31),(.18,.325)],'wood',pot,steps=16)
        for j in range(5):
            a=j*math.tau/5
            leaf=ellipsoid('leaf',(.14*math.cos(a),.14*math.sin(a),.48+(j%2)*.09),(.16,.12,.40),'leaf_light' if j%2 else 'leaf',pot,segments=8,rings=6)
            leaf.rotation_euler=(.45*math.cos(a),.45*math.sin(a),a)
        pot.scale=(s,s,s)
    rug=empty('door_mat',deco,(.35,-1.95,0))
    cube('woven_mat',(0,0,.014),(1.15,.57,.028),'rug',rug,.10,3)
    for y in [-.16,-.08,0,.08,.16]:
        cube('weave_line',(0,y,.031),(.92,.012,.004),'khaki_dark',rug,0)


def bbox(objects, evaluated=False):
    points=[]
    deps=bpy.context.evaluated_depsgraph_get()
    for o in objects:
        if o.type!='MESH': continue
        ob=o.evaluated_get(deps) if evaluated else o
        points.extend(ob.matrix_world @ v.co for v in ob.data.vertices)
    low=Vector([min(v[i] for v in points) for i in range(3)])
    high=Vector([max(v[i] for v in points) for i in range(3)])
    return low,high


def camera_look(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()


def render_setup(sc, name):
    sc.render.engine='CYCLES'
    sc.cycles.samples=32
    sc.cycles.use_denoising=True
    sc.cycles.device='GPU' if GPU else 'CPU'
    sc.render.resolution_x=800
    sc.render.resolution_y=800
    sc.render.resolution_percentage=100
    sc.render.image_settings.file_format='PNG'
    sc.render.film_transparent=False
    sc.view_settings.view_transform='AgX'
    sc.view_settings.look='AgX - Medium High Contrast'
    world=bpy.data.worlds.new(name+'_studio')
    world.use_nodes=True
    world.node_tree.nodes['Background'].inputs[0].default_value=(.48,.40,.32,1)
    world.node_tree.nodes['Background'].inputs[1].default_value=.45
    sc.world=world
    meshes=[o for o in sc.objects if o.type=='MESH']
    low,high=bbox(meshes)
    center=(low+high)/2
    span=max(high-low)
    g=cube('STUDIO_GROUND',(center.x,center.y,low.z-.05),(span*200,span*200,.07),'cream',None,.01,1,family='studio_mat')
    # Studio objects are added after export and never enter the GLBs.
    for label,delta,power,size in [('Key',(-3,-4,6),650,4),('Fill',(4,-1,3),380,5),('Rim',(1,4,5),500,3)]:
        data=bpy.data.lights.new(label,'AREA')
        data.energy=power*(span**2)
        data.shape='DISK'
        data.size=size*span
        o=bpy.data.objects.new(label,data)
        sc.collection.objects.link(o)
        o.location=center+Vector(delta)*span
        camera_look(o,center)
    data=bpy.data.cameras.new(name+'_camera')
    cam=bpy.data.objects.new(name+'_camera',data)
    sc.collection.objects.link(cam)
    sc.camera=cam
    data.type='ORTHO'
    data.clip_end=1000
    return cam,center,span


def render_angle(sc,cam,center,span,kind,path):
    azimuth=math.radians(45 if kind=='iso' else 24)
    elevation=math.radians(45 if kind=='iso' else 22)
    cam.location=center+Vector((math.sin(azimuth)*math.cos(elevation),-math.cos(azimuth)*math.cos(elevation),math.sin(elevation)))*span*7
    camera_look(cam,center)
    cam.data.ortho_scale=span*(1.62 if kind=='iso' else 1.45)
    sc.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)


def reuse_asset(name):
    sc=bpy.data.scenes.new(name)
    bpy.context.window.scene=sc
    bpy.ops.import_scene.gltf(filepath=str(V2/(name+'.glb')))
    root=next(o for o in sc.objects if o.parent is None)
    ASSETS[name]=(sc,root)


# Only these two models are redesigned. The module shares the authoring helpers.
exec(compile((OUT/'scripts'/'hero_models.py').read_text(encoding='utf-8'),
             str(OUT/'scripts'/'hero_models.py'),'exec'))


def add_outline(sc, root, name):
    # A single exact-name MeshRenderer matches Main.ts; no body material in this subtree.
    thickness = {'sofa':.008, 'box':.006, 'lamp':.004, 'books':.004}[name]
    copies=[]
    for obj in list(sc.objects):
        if obj.type!='MESH': continue
        if name=='books' and all(slot.material.name.startswith('pages_mat') for slot in obj.material_slots):
            continue  # Recessed pages are inside the cover silhouette; keep page detail legible.
        clone=obj.copy(); clone.data=obj.data.copy()
        sc.collection.objects.link(clone)
        clone.matrix_world=obj.matrix_world.copy()
        bm=bmesh.new(); bm.from_mesh(clone.data)
        if name=='books':
            page_slots={i for i,slot in enumerate(obj.material_slots) if slot.material.name.startswith('pages_mat')}
            bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index in page_slots],context='FACES')
            bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
        # glTF splits vertices on UV/normal boundaries; weld before averaging normals.
        bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=1e-6)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces)); bm.normal_update()
        for vert in bm.verts: vert.co += vert.normal * thickness
        bm.to_mesh(clone.data); bm.free(); clone.data.update()
        copies.append(clone)
    shell=join_parts(copies,'outline_shell')
    world=shell.matrix_world.copy()
    shell.parent=root
    shell.matrix_world=world
    shell.data.materials.clear(); shell.data.materials.append(material('outline_mat'))
    for poly in shell.data.polygons: poly.material_index=0
    shell['role']='outline_only'; shell['cull']='CULL_FRONT'
    shell['winding']='outward_positive'; shell['normal_offset']=thickness
    shell['exclude_solid_bounds']=True; shell['exclude_body_tint_emission_picking']=True
    # Hide in Blender studio only. GLB visibility is controlled by freeTop at runtime.
    shell.hide_render=True
    return shell


if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.temporary_directory=str(OUT/'.work')
    ATLAS=bpy.data.images.new('clay_palette_v3',width=128,height=128,alpha=True)
    pixels=[1.0]*(128*128*4)
    for key,i in SWATCH.items():
        h=COLORS[key]; rgb=[int(h[k:k+2],16)/255 for k in (0,2,4)]
        for y in range((i//8)*16,(i//8+1)*16):
            for x in range((i%8)*16,(i%8+1)*16):
                at=(y*128+x)*4; pixels[at:at+4]=rgb+[1]
    ATLAS.pixels.foreach_set(pixels); ATLAS.filepath_raw=str(OUT/'clay_palette_v3.png')
    ATLAS.file_format='PNG'; ATLAS.save(); ATLAS.pack()
    GPU=False
    for fn in [sofa,box,lamp,truck,mover,packbox,room]:
        print('BUILD',fn.__name__,flush=True); fn()
    # Preserve books entity nodes, transforms and materials from the actual s0 v3 asset.
    sc=bpy.data.scenes.new('books'); bpy.context.window.scene=sc
    bpy.ops.import_scene.gltf(filepath=str(OUT.parent/'extra_v3'/'books.glb'))
    ASSETS['books']=(sc,next(o for o in sc.objects if o.parent is None))
    report={'version':'3.1','generator':bpy.app.version_string,'units':'project grid units','palette_srgb':COLORS,
            'baseline':json.loads((OUT/'baseline.json').read_text()),
            'outline':{'winding':'outward_positive','cull':'CULL_FRONT',
                       'method':'weld and offset each vertex along its outward normal',
                       'books_excludes':'pages_mat recessed page blocks and page lines'},'assets':[]}
    for name in NAMES:
        sc,r=ASSETS[name]; bpy.context.window.scene=sc
        sc.render.fps=24; sc.frame_set(0)
        if name!='books': consolidate(sc)
        bpy.context.view_layer.update()
        solid=[o for o in sc.objects if o.type=='MESH']; lo,hi=bbox(solid)
        solid_tris=sum(len(p.vertices)-2 for o in solid for p in o.data.polygons)
        if name in ['sofa','box']:
            target=1 if name=='sofa' else .5
            assert all(abs(d-target)<.0001 for d in hi-lo),(name,list(hi-lo))
        shell=add_outline(sc,r,name) if name in ['sofa','box','lamp','books'] else None
        outline_tris=sum(len(p.vertices)-2 for p in shell.data.polygons) if shell else 0
        tris=solid_tris+outline_tris
        assert tris<=BUDGET[name],(name,solid_tris,outline_tris,BUDGET[name])
        for o in sc.objects: o.select_set(True)
        bpy.context.view_layer.objects.active=r
        bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),export_format='GLB',use_selection=True,
            use_active_scene=True,export_yup=True,export_animations=name=='mover',
            export_animation_mode='NLA_TRACKS',export_skins=True,export_extras=True,
            export_cameras=False,export_lights=False)
        report['assets'].append({'name':name,'triangles':tris,'solid_triangles':solid_tris,
            'outline_triangles':outline_tris,'budget':BUDGET[name],
            'dimensions_xyz_blender':[round(v,6) for v in hi-lo], 'bounds_blender':[list(lo),list(hi)],
            'nodes':[o.name for o in sc.objects], 'bytes':(OUT/(name+'.glb')).stat().st_size})
        if shell: shell.name=name+'_outline_shell'
        print('EXPORTED',name,solid_tris,outline_tris,tris,flush=True)
    (OUT/'manifest.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'clay_assets_v3_1.blend'))
    print('BUILD_8_READY',flush=True)
