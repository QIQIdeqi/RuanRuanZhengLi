"""Read GLBs and render offline detail comparisons; never save a blend or GLB.

Run after asset validation:
  blender --background --factory-startup --python scripts/render_review.py
The six before/after pairs use identical cameras and lights. Outline shells are
explicitly excluded from these previews, independent of any engine behavior.
"""
import argparse
import json
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector


OUT = Path(__file__).resolve().parents[1]
OLD = OUT.parent / 'extra_v3'
RENDERS = OUT / 'renders'
WORK = OUT / '.work'

# target, direction from target to camera, orthographic scale. Blender Z is up.
VIEWS = {
    'truck': ((-2.10, -1.20, 1.45), (-2, -3, 1.6), 1.40),
    'lamp': ((0, -.015, .79), (1, -.6, .2), .47),
    'box': ((0, -.24, .48), (1, -3, 1.5), .25),
    'sofa': ((.36, -.32, .17), (.45, -1, .08), .38),
    'room': ((-2.15, 2.15, 1.10), (4, -3, 1.8), 2.85),
    'mover': ((.14, -.15, .602), (1, -4, .4), .16),
    'books': ((0, 0, .30), (1, -1.6, 1.25), 1.25),
}


def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def import_asset(path, scene_name):
    # Factory reset also releases the preceding render's geometry and textures.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = scene_name
    bpy.context.preferences.filepaths.temporary_directory = str(WORK)
    bpy.ops.import_scene.gltf(filepath=str(path))
    excluded = []
    for obj in scene.objects:
        if obj.type == 'ARMATURE':
            if obj.animation_data:
                obj.animation_data.action = None
                for track in obj.animation_data.nla_tracks:
                    track.mute = True
            for bone in obj.pose.bones:
                bone.matrix_basis.identity()
        if obj.type == 'MESH' and ('outline_shell' in obj.name.lower() or any(
                slot.material and 'outline_shell' in slot.material.name.lower()
                for slot in obj.material_slots)):
            obj.hide_render = True
            excluded.append(obj.name)
    scene.frame_set(0)
    bpy.context.view_layer.update()
    return scene, excluded


def render_setup(scene, asset, bounds):
    # Same studio principle as extra_v3 render_setup/render_angle, with a fixed
    # close-up camera per asset and lower-cost CPU settings for review images.
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('review_studio')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (.48, .40, .32, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = .45
    scene.world = world
    low, high = (Vector(v) for v in bounds)
    center = (low + high) / 2
    span = max(high - low)
    bpy.ops.mesh.primitive_plane_add(size=span * 200, location=(center.x, center.y, low.z - .015))
    ground = bpy.context.object
    ground.name = 'REVIEW_GROUND'
    material = bpy.data.materials.new('review_ground')
    material.use_nodes = True
    principled = material.node_tree.nodes.get('Principled BSDF')
    principled.inputs['Base Color'].default_value = (.84, .77, .63, 1)
    principled.inputs['Roughness'].default_value = .85
    ground.data.materials.append(material)
    for name, direction, power, size in [
            ('Key', (-3, -4, 6), 650, 4),
            ('Fill', (4, -1, 3), 380, 5),
            ('Rim', (1, 4, 5), 500, 3)]:
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = power * span ** 2
        data.shape = 'DISK'
        data.size = size * span
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = center + Vector(direction) * span
        look_at(obj, center)
    target, direction, scale = VIEWS[asset]
    data = bpy.data.cameras.new('review_camera')
    camera = bpy.data.objects.new('review_camera', data)
    scene.collection.objects.link(camera)
    data.type = 'ORTHO'
    data.ortho_scale = scale
    data.clip_end = 1000
    camera.location = Vector(target) + Vector(direction).normalized() * span * 7
    look_at(camera, target)
    scene.camera = camera


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='+', choices=VIEWS)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    os.environ['TEMP'] = os.environ['TMP'] = str(WORK)
    RENDERS.mkdir(exist_ok=True)
    WORK.mkdir(exist_ok=True)
    # A single bounds reference makes lighting and ground identical in each pair.
    manifest = json.loads((OLD / 'manifest.json').read_text(encoding='utf-8'))
    bounds = {entry['name']: entry['bounds_blender'] for entry in manifest['assets']}
    paths = [(asset, version, folder / (asset + '.glb'))
             for asset in (args.only or VIEWS)
             for version, folder in ([('after', OUT)] if asset == 'books' else
                                     [('before', OLD), ('after', OUT)])]
    for _, _, path in paths:
        if not path.is_file():
            raise FileNotFoundError(path)
    for asset, version, path in paths:
        scene, excluded = import_asset(path, asset + '_' + version)
        render_setup(scene, asset, bounds[asset])
        image_path = RENDERS / (asset + '_' + version + '_detail.png')
        scene.render.filepath = str(image_path)
        print('REVIEW_RENDER', asset, version, 'excluded_outline_shells', excluded, flush=True)
        bpy.ops.render.render(write_still=True)
        print('REVIEW_IMAGE_READY', image_path.name, flush=True)
    print('REVIEW_IMAGES_READY', len(paths), '; offline Blender previews only', flush=True)


if __name__ == '__main__':
    main()
