# รันด้วย: blender -b sbtc_realism.blend --python export_glb.py -- <out.glb>
# ทำงานกับสำเนาในหน่วยความจำเท่านั้น (ไม่ save .blend) — แปลงสีวัสดุแบบ procedural เป็นสีเรียบ แล้ว export GLB
import bpy, sys, os

out = sys.argv[sys.argv.index('--') + 1]

def avg(cols, w=None):
    w = w or [1] * len(cols)
    s = sum(w) or 1
    return [sum(c[i] * k for c, k in zip(cols, w)) / s for i in range(4)]

def color_of(sock, depth=0, gctx=None):
    """ประมาณสีเฉลี่ยของ socket สี (RGBA) จากโหนด procedural"""
    if depth > 30:
        return [0.6, 0.6, 0.6, 1]
    if not sock.is_linked:
        v = sock.default_value
        try:
            return [v[0], v[1], v[2], v[3] if len(v) > 3 else 1]
        except TypeError:
            return [v, v, v, 1]
    link = sock.links[0]
    n = link.from_node
    t = n.type
    if t == 'REROUTE':
        return color_of(n.inputs[0], depth + 1, gctx)
    if t == 'RGB':
        return list(n.outputs[0].default_value)
    if t == 'VALTORGB':
        els = n.color_ramp.elements
        return avg([list(e.color) for e in els])
    if t == 'MIX' or t == 'MIX_RGB':
        if t == 'MIX':
            ins = [i for i in n.inputs if i.enabled]
            fac = next(i for i in ins if i.name == 'Factor')
            a = next(i for i in ins if i.name == 'A'); b = next(i for i in ins if i.name == 'B')
        else:
            fac, a, b = n.inputs[0], n.inputs[1], n.inputs[2]
        f = 0.5 if fac.is_linked else float(fac.default_value if not hasattr(fac.default_value, '__len__') else fac.default_value[0])
        ca, cb = color_of(a, depth + 1, gctx), color_of(b, depth + 1, gctx)
        return [ca[i] * (1 - f) + cb[i] * f for i in range(4)]
    if t == 'GROUP':
        tree = n.node_tree
        go = next((x for x in tree.nodes if x.type == 'GROUP_OUTPUT' and x.is_active_output), None) or next((x for x in tree.nodes if x.type == 'GROUP_OUTPUT'), None)
        if go is None:
            return [0.6, 0.6, 0.6, 1]
        name = link.from_socket.name
        inner = next((i for i in go.inputs if i.name == name), go.inputs[0])
        return color_of(inner, depth + 1, (n, gctx))
    if t == 'GROUP_INPUT' and gctx:
        outer, parent = gctx
        name = link.from_socket.name
        i = next((i for i in outer.inputs if i.name == name), None)
        return color_of(i, depth + 1, parent) if i else [0.6, 0.6, 0.6, 1]
    if t == 'TEX_IMAGE' and n.image and n.image.size[0]:
        img = n.image
        px = list(img.pixels[:])
        step = max(4, (len(px) // 4 // 4096) * 4)
        cols = [px[i:i + 4] for i in range(0, len(px) - 3, step)]
        return avg(cols)
    # โหนดที่รับสีแล้วปรับ (Hue/Sat, Bright/Contrast, Gamma, Invert ...) — ใช้สีขาเข้าแรก
    for i in n.inputs:
        if i.type == 'RGBA':
            return color_of(i, depth + 1, gctx)
    return [0.6, 0.6, 0.6, 1]

fixed = 0
for m in bpy.data.materials:
    if not m.use_nodes:
        continue
    nt = m.node_tree
    for sh in [x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED']:
        bc = sh.inputs['Base Color']
        if bc.is_linked and bc.links[0].from_node.type != 'TEX_IMAGE':
            c = color_of(bc)
            for l in list(bc.links):
                nt.links.remove(l)
            bc.default_value = (c[0], c[1], c[2], 1)
            fixed += 1
        # ช่องอื่นที่ต่อโหนด procedural (roughness/normal/bump) ตัดออก ให้ exporter ไม่สับสน
        for nm in ('Roughness', 'Metallic', 'Normal'):
            s = sh.inputs.get(nm)
            if s and s.is_linked and s.links[0].from_node.type != 'TEX_IMAGE':
                for l in list(s.links):
                    nt.links.remove(l)

print('EXPORT fixed materials', fixed)
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format='GLB',
    use_visible=True,
    export_apply=True,
    export_cameras=False,
    export_lights=False,
    export_yup=True,
    export_texcoords=False,
    export_normals=True,
    export_materials='EXPORT',
    export_image_format='WEBP',
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=8,
    export_animations=False,
    export_extras=False,
)
print('EXPORT done', out, os.path.getsize(out))
