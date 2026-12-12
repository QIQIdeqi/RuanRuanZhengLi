"""Bake the two experiment settings from the actual glTF base-color textures."""
import io
import json
import struct
from pathlib import Path

from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]


def body_palette(model):
    data = (PROJECT / 'extra_v3_1' / f'{model}.glb').read_bytes()
    json_size = struct.unpack_from('<I', data, 12)[0]
    gltf = json.loads(data[20:20 + json_size])
    body = next(m for m in gltf['materials'] if m['name'] == f'{model}_mat')
    tex = gltf['textures'][body['pbrMetallicRoughness']['baseColorTexture']['index']]
    view = gltf['bufferViews'][gltf['images'][tex['source']]['bufferView']]
    start = 28 + json_size + view.get('byteOffset', 0)
    return data[start:start + view['byteLength']]


def saturate(pixel, amount):
    rgb = [v / 255 for v in pixel[:3]]
    linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in rgb]
    y = sum(v * w for v, w in zip(linear, (.2126, .7152, .0722)))
    delta = [v - y for v in linear]
    # Stop at the gamut boundary along the same line through neutral gray.
    for d in delta:
        if d > 0:
            amount = min(amount, (1 - y) / d)
        elif d < 0:
            amount = min(amount, -y / d)
    result = [y + amount * d for d in delta]
    return tuple(round(255 * (12.92 * v if v <= .0031308 else 1.055 * v ** (1 / 2.4) - .055))
                 for v in result) + (pixel[3],)


if __name__ == '__main__':
    shared = body_palette('sofa')
    if not shared == body_palette('lamp') == body_palette('box'):
        raise ValueError('Sofa, lamp and box now use different base-color palettes')
    for name, data in [('furniture', shared), ('books', body_palette('books'))]:
        image = Image.open(io.BytesIO(data)).convert('RGBA')
        pixels = list(image.getdata())
        for percent in (120, 140):
            lut = {p: saturate(p, percent / 100) for p in set(pixels)}
            out = Image.new('RGBA', image.size)
            out.putdata([lut[p] for p in pixels])
            out.save(PROJECT / 'assets' / 'resources' / f'{name}-sat{percent}.png')
