"""Read-only source/build/asset audit; writes only route-metrics.json beside this script."""
from pathlib import Path
from collections import Counter
import hashlib
import json
import re
import struct

HERE = Path(__file__).resolve().parent
BOX = HERE.parent.parent
COMP_BYTES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMPONENTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def png(data):
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    width, height, bits, color = struct.unpack_from(">IIBB", data, 16)
    rgba = width * height * 4
    w, h, mip_rgba = width, height, 0
    while True:
        mip_rgba += w * h * 4
        if w == h == 1:
            break
        w, h = max(1, w // 2), max(1, h // 2)
    # RGBA decode is performed, rather than treating compressed bytes as pixels.
    from PIL import Image
    import io
    with Image.open(io.BytesIO(data)) as im:
        im.load()
        native_mode = im.mode
        native_bytes = len(im.tobytes())
        decoded_bytes = len(im.convert("RGBA").tobytes())
    assert decoded_bytes == rgba
    return {"width": width, "height": height, "bit_depth": bits,
            "png_color_type": color, "native_mode": native_mode,
            "native_decoded_bytes": native_bytes, "rgba8_decoded_bytes": rgba,
            "rgba8_full_mip_chain_bytes": mip_rgba}


def glb(path):
    data = path.read_bytes()
    magic, version, length = struct.unpack_from("<III", data)
    assert magic == 0x46546C67 and version == 2 and length == len(data)
    chunks, offset = {}, 12
    while offset < len(data):
        size, kind = struct.unpack_from("<II", data, offset)
        chunks[kind] = data[offset + 8:offset + 8 + size]
        offset += size + 8
    document = json.loads(chunks[0x4E4F534A])
    binary = chunks.get(0x004E4942, b"")
    accessors = document.get("accessors", [])
    views = document.get("bufferViews", [])

    def logical_bytes(indices):
        return sum(accessors[i]["count"] * COMP_BYTES[accessors[i]["componentType"]]
                   * COMPONENTS[accessors[i]["type"]] for i in set(indices))

    attrs, indices, positions, anim, skins = set(), set(), set(), set(), set()
    triangle_count, primitives = 0, 0
    attribute_semantics = {}
    for mesh in document.get("meshes", []):
        for p in mesh.get("primitives", []):
            primitives += 1
            attrs.update(p["attributes"].values())
            positions.add(p["attributes"]["POSITION"])
            for semantic, index in p["attributes"].items():
                attribute_semantics.setdefault(semantic, set()).add(index)
            if "indices" in p:
                indices.add(p["indices"])
                count = accessors[p["indices"]]["count"]
            else:
                count = accessors[p["attributes"]["POSITION"]]["count"]
            assert p.get("mode", 4) == 4, "Non-triangle primitive requires a separate metric"
            triangle_count += count // 3
            assert not p.get("targets"), "Morph targets require an additional metric"
    for a in document.get("animations", []):
        for s in a["samplers"]:
            anim.update([s["input"], s["output"]])
    for s in document.get("skins", []):
        if "inverseBindMatrices" in s:
            skins.add(s["inverseBindMatrices"])
    images = []
    for img in document.get("images", []):
        if "bufferView" not in img:
            raise AssertionError("External image requires a separate metric")
        view = views[img["bufferView"]]
        start = view.get("byteOffset", 0)
        blob = binary[start:start + view["byteLength"]]
        images.append({"name": img.get("name", ""), "file_bytes": len(blob),
                       "sha256": sha(blob), **png(blob)})
    all_mesh_ids = attrs | indices
    mesh_view_ids = {accessors[i]["bufferView"] for i in all_mesh_ids}
    return {"name": path.name, "file_bytes": len(data), "sha256": sha(data),
            "triangles": triangle_count,
            "unique_position_vertices": sum(accessors[i]["count"] for i in positions),
            "unique_index_count": sum(accessors[i]["count"] for i in indices),
            "mesh_attribute_bytes": logical_bytes(attrs),
            "mesh_index_bytes": logical_bytes(indices),
            "mesh_logical_bytes": logical_bytes(all_mesh_ids),
            "mesh_buffer_view_bytes": sum(views[i]["byteLength"] for i in mesh_view_ids),
            "animation_accessor_bytes": logical_bytes(anim),
            "skin_inverse_bind_bytes": logical_bytes(skins),
            "attribute_semantic_bytes": {s: logical_bytes(ids) for s, ids in attribute_semantics.items()},
            "mesh_count": len(document.get("meshes", [])), "primitive_count": primitives,
            "mesh_node_instances": sum("mesh" in n for n in document.get("nodes", [])),
            "node_count": len(document.get("nodes", [])),
            "joint_count": sum(len(s.get("joints", [])) for s in document.get("skins", [])),
            "animations": [{"name": a.get("name"), "channels": len(a["channels"])}
                           for a in document.get("animations", [])],
            "embedded_images": images,
            "embedded_rgba8_bytes": sum(i["rgba8_decoded_bytes"] for i in images),
            "embedded_mip_rgba8_bytes": sum(i["rgba8_full_mip_chain_bytes"] for i in images)}


def file_inventory(path):
    files = [{"path": f.relative_to(path).as_posix(), "bytes": f.stat().st_size,
              "sha256": sha(f.read_bytes())} for f in sorted(path.rglob("*")) if f.is_file()]
    return {"path": path.relative_to(BOX).as_posix(), "file_count": len(files),
            "total_bytes": sum(f["bytes"] for f in files), "files": files}


def image_inventory(path, recursive=False):
    paths = path.rglob("*.png") if recursive else path.glob("*.png")
    images = [{"name": f.relative_to(path).as_posix(), "file_bytes": f.stat().st_size,
               "sha256": sha(f.read_bytes()), **png(f.read_bytes())}
              for f in sorted(paths)]
    return {"path": path.relative_to(BOX).as_posix(), "image_count": len(images),
            "file_bytes": sum(i["file_bytes"] for i in images),
            "rgba8_decoded_bytes": sum(i["rgba8_decoded_bytes"] for i in images),
            "rgba8_full_mip_chain_bytes": sum(i["rgba8_full_mip_chain_bytes"] for i in images),
            "images": images}


metrics = {"units": "bytes; MiB=1048576 bytes; mesh counts are unique stored mesh data, not per-frame draw totals",
           "glb_sets": {}, "web_builds": {}, "png_sets": {}, "source_equality": {}}
for label in ["extra", "extra_v2", "extra_v3"]:
    paths = sorted((BOX / "clear-room" / label).glob("*.glb"))
    assets = [glb(f) for f in paths]
    sums = {k: sum(a[k] for a in assets) for k in ["file_bytes", "triangles", "unique_position_vertices",
            "unique_index_count", "mesh_attribute_bytes", "mesh_index_bytes", "mesh_logical_bytes",
            "animation_accessor_bytes", "skin_inverse_bind_bytes", "embedded_rgba8_bytes",
            "embedded_mip_rgba8_bytes"]}
    metrics["glb_sets"][label] = {"asset_count": len(assets), "totals": sums, "assets": assets}
for label in ["clear-room", "clear-room-2d", "ruanruan-2d/preview-2d"]:
    metrics["web_builds"][label] = file_inventory(BOX / label / "out-web")
for label, path in {"clear-room-2d/current": "clear-room-2d/out-web/res2d",
                    "ruanruan-2d/preview": "ruanruan-2d/preview-2d/out-web/res2d",
                    "ruanruan-2d/game": "ruanruan-2d/game"}.items():
    metrics["png_sets"][label] = image_inventory(BOX / path)
for label in ["clear-room", "clear-room-2d", "ruanruan-2d/preview-2d"]:
    metrics["png_sets"][label + "/all_build_png"] = image_inventory(BOX / label / "out-web", recursive=True)
for name in ["levels.ts", "logic.ts", "logic_check.ts"]:
    blobs = [(BOX / rel / "src/game" / name).read_bytes()
             for rel in ["clear-room", "clear-room-2d", "ruanruan-2d/preview-2d"]]
    metrics["source_equality"][name] = {"equal_all_three": len({sha(b) for b in blobs}) == 1,
                                                "sha256": [sha(b) for b in blobs]}
level_text = (BOX / "clear-room/src/game/levels.ts").read_text(encoding="utf-8-sig")
metrics["levels"] = []
for name, slot_count, stacks in re.findall(r'name: "([^"]+)", slotCount: (\d+),.*?stacks: (\[\[.*?\]\])', level_text):
    stacks = json.loads(stacks)
    colors = Counter(c for s in stacks for c in s)
    metrics["levels"].append({"name": name, "slot_count": int(slot_count), "stack_count": len(stacks),
                              "max_depth": max(map(len, stacks)), "item_count": sum(map(len, stacks)),
                              "colors": dict(colors)})
assert len(metrics["levels"]) == 9
(HERE / "route-metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"glb": {k: v["totals"] for k, v in metrics["glb_sets"].items()},
                  "web": {k: v["total_bytes"] for k, v in metrics["web_builds"].items()},
                  "png": {k: {n: v[n] for n in ["file_bytes", "rgba8_decoded_bytes"]} for k, v in metrics["png_sets"].items()},
                  "levels": metrics["levels"]}, ensure_ascii=False, indent=2))
