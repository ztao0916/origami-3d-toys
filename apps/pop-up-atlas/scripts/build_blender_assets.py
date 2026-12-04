import bpy
import bmesh
import math
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX_DIR = os.path.join(BASE_DIR, "public", "assets", "textures")
OUT_DIR = os.path.join(BASE_DIR, "public", "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)
    for datablocks in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.actions):
        for item in list(datablocks):
            datablocks.remove(item)


def load_image_cached(filepath, colorspace="sRGB"):
    name = os.path.basename(filepath)
    if name in bpy.data.images:
        img = bpy.data.images[name]
    else:
        img = bpy.data.images.load(filepath)
    img.colorspace_settings.name = colorspace
    return img


def make_paper_material(name, hex_rgb, roughness=0.93, use_atlas_print=False, emission_rgb=None, emission_strength=0.0, normal_strength=0.55):
    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (280, 0)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12

    r = ((hex_rgb >> 16) & 0xFF) / 255.0
    g = ((hex_rgb >> 8) & 0xFF) / 255.0
    b = (hex_rgb & 0xFF) / 255.0
    def srgb_to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    lin_col = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)

    vcol = nodes.new("ShaderNodeVertexColor")
    vcol.location = (-450, 220)
    vcol.layer_name = "Col"

    tex_coord = nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-750, 0)

    albedo_path = os.path.join(TEX_DIR, "tex_atlas_printed_page_512.jpg" if use_atlas_print else "tex_cardstock_fiber_albedo.png")
    tex_alb = nodes.new("ShaderNodeTexImage")
    tex_alb.location = (-450, 0)
    tex_alb.image = load_image_cached(albedo_path, "sRGB")
    links.new(tex_coord.outputs["UV"], tex_alb.inputs["Vector"])

    mix_tint = nodes.new("ShaderNodeMix")
    mix_tint.data_type = "RGBA"
    mix_tint.blend_type = "MULTIPLY"
    mix_tint.inputs["Factor"].default_value = 1.0
    mix_tint.location = (-160, 120)
    mix_tint.inputs[6].default_value = lin_col
    links.new(tex_alb.outputs["Color"], mix_tint.inputs[7])

    mix_ao = nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 1.0
    mix_ao.location = (60, 140)
    links.new(mix_tint.outputs[2], mix_ao.inputs[6])
    links.new(vcol.outputs["Color"], mix_ao.inputs[7])
    links.new(mix_ao.outputs[2], bsdf.inputs["Base Color"])

    norm_path = os.path.join(TEX_DIR, "tex_cardstock_fiber_normal.png")
    if os.path.exists(norm_path):
        tex_norm = nodes.new("ShaderNodeTexImage")
        tex_norm.location = (-450, -260)
        tex_norm.image = load_image_cached(norm_path, "Non-Color")
        links.new(tex_coord.outputs["UV"], tex_norm.inputs["Vector"])

        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.location = (-120, -260)
        nmap.inputs["Strength"].default_value = normal_strength
        links.new(tex_norm.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if emission_rgb is not None and emission_strength > 0.0:
        er = ((emission_rgb >> 16) & 0xFF) / 255.0
        eg = ((emission_rgb >> 8) & 0xFF) / 255.0
        eb = (emission_rgb & 0xFF) / 255.0
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (srgb_to_lin(er), srgb_to_lin(eg), srgb_to_lin(eb), 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def init_palette():
    return {
        "page": make_paper_material("Mat_PageBase", 0xEFE6D5, roughness=0.96, use_atlas_print=True),
        # Unbleached warm cream-buff paper core edge (prevents harsh white aliasing)
        "edge": make_paper_material("Mat_PaperEdge", 0xDDD0B8, roughness=0.97, normal_strength=0.35),
        "grass_light": make_paper_material("Mat_GrassLight", 0x99A978, roughness=0.94),
        "grass_mid": make_paper_material("Mat_GrassMid", 0x7A8D5E, roughness=0.94),
        "grass_dark": make_paper_material("Mat_GrassDark", 0x566A43, roughness=0.94),
        "path": make_paper_material("Mat_PathOchre", 0xD2B080, roughness=0.94),
        "river_bank": make_paper_material("Mat_RiverBank", 0x8BA189, roughness=0.93),
        "river_shallow": make_paper_material("Mat_RiverShallow", 0x749CA3, roughness=0.90),
        "river_deep": make_paper_material("Mat_RiverDeep", 0x4A717B, roughness=0.90),
        "kraft": make_paper_material("Mat_KraftCard", 0xA8845B, roughness=0.94),
        "stone": make_paper_material("Mat_StonePaper", 0xB9AE9D, roughness=0.95),
        "wood": make_paper_material("Mat_WoodPaper", 0x8B674A, roughness=0.94),
        "roof": make_paper_material("Mat_RoofTerracotta", 0xB85D43, roughness=0.92),
        "wall": make_paper_material("Mat_WallCream", 0xECE0CB, roughness=0.94),
        "hill_front": make_paper_material("Mat_HillFront", 0x8E9E6E, roughness=0.94),
        "hill_back": make_paper_material("Mat_HillBack", 0x6A7E54, roughness=0.94),
        "lantern_glow": make_paper_material("Mat_LanternGlow", 0xFFBE4D, roughness=0.78, emission_rgb=0xFF9828, emission_strength=1.65),
        "traveler_body": make_paper_material("Mat_TravelerCream", 0xEFE2CD, roughness=0.93),
        "traveler_cape": make_paper_material("Mat_TravelerTerra", 0xBC5E42, roughness=0.92),
        "traveler_pack": make_paper_material("Mat_TravelerPack", 0x866548, roughness=0.94),
    }


def create_extruded_cardboard_mesh(name, poly_2d, thickness, mat_face, mat_edge, ao_bottom=0.72, ao_top=1.0, uv_scale=0.85, horizontal_plateau=False):
    bm = bmesh.new()
    verts_bot = [bm.verts.new((x, y, 0.0)) for (x, y) in poly_2d]
    bm.verts.ensure_lookup_table()
    f_bot = bm.faces.new(list(reversed(verts_bot)))
    res = bmesh.ops.extrude_face_region(bm, geom=[f_bot])
    extruded_verts = [ele for ele in res["geom"] if isinstance(ele, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=extruded_verts, vec=(0.0, 0.0, thickness))

    bm.faces.ensure_lookup_table()
    color_layer = bm.loops.layers.color.new("Col")
    uv_layer = bm.loops.layers.uv.new("UVMap")

    ys = [v.co.y for v in bm.verts]
    min_y, max_y = min(ys), max(ys)
    span_y = max(1e-4, max_y - min_y)

    for f in bm.faces:
        nz = f.normal.z
        is_cap = abs(nz) > 0.7
        f.material_index = 0 if is_cap else 1
        for loop in f.loops:
            co = loop.vert.co
            if is_cap:
                loop[uv_layer].uv = (co.x * uv_scale + 0.5, co.y * uv_scale + 0.5)
            else:
                loop[uv_layer].uv = ((co.x + co.y) * uv_scale, co.z * 3.5)
            if horizontal_plateau:
                t_ao = co.z / max(1e-4, thickness)
                ao = ao_bottom + (ao_top - ao_bottom) * t_ao
            else:
                t_ao = (co.y - min_y) / span_y
                ao = ao_bottom + (ao_top - ao_bottom) * (t_ao ** 0.7)
            loop[color_layer] = (ao, ao, ao, 1.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)
    return obj


def make_box_card(name, sx, sy, sz, mat_face, mat_edge, origin_bottom=True, ao_bottom=0.76, ao_top=1.0, uv_scale=0.85):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
        if origin_bottom:
            v.co.z += sz * 0.5
    bm.faces.ensure_lookup_table()
    color_layer = bm.loops.layers.color.new("Col")
    uv_layer = bm.loops.layers.uv.new("UVMap")
    min_z = min(v.co.z for v in bm.verts)
    max_z = max(v.co.z for v in bm.verts)
    span_z = max(1e-4, max_z - min_z)
    for f in bm.faces:
        is_top_bot = abs(f.normal.z) > 0.7
        f.material_index = 0 if is_top_bot else 1
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * uv_scale + 0.5, (co.y + co.z) * uv_scale + 0.5)
            t = (co.z - min_z) / span_z
            ao = ao_bottom + (ao_top - ao_bottom) * t
            loop[color_layer] = (ao, ao, ao, 1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)
    return obj


def stand_upright_from_xy(obj, z_offset=0.0):
    zs = [v.co.z for v in obj.data.vertices]
    thick = max(zs) - min(zs)
    for v in obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        v.co.x = x
        v.co.y = -(z - thick * 0.5)
        v.co.z = y + z_offset
    obj.data.update()


def create_empty(name, col, parent=None, loc=(0, 0, 0)):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.15
    emp.location = loc
    if parent:
        emp.parent = parent
    col.objects.link(emp)
    return emp


def add_fold_tab(name, col, parent, loc, rot_z=0.0, mat_face=None, mat_edge=None):
    tab = make_box_card(name, 0.16, 0.08, 0.012, mat_face, mat_edge, origin_bottom=True, ao_bottom=0.84, ao_top=0.95)
    tab.parent = parent
    tab.location = loc
    tab.rotation_euler = (0.0, 0.0, rot_z)
    col.objects.link(tab)
    return tab


def build_curved_river_corner_poly(half_width, steps=9):
    """Smooth quarter-circle cardstock river ribbon connecting +Y (North) to +X (East)."""
    cx, cy = 1.0, 1.0
    r_inner = 1.0 - half_width
    r_outer = 1.0 + half_width
    pts = []
    # Outer arc from North (angle pi) to East (angle 1.5*pi)
    for i in range(steps + 1):
        a = math.pi + (math.pi * 0.5) * (i / steps)
        pts.append((max(-0.99, min(1.002, cx + math.cos(a) * r_outer)),
                    max(-0.99, min(1.002, cy + math.sin(a) * r_outer))))
    # Inner arc back from East to North
    for i in range(steps, -1, -1):
        a = math.pi + (math.pi * 0.5) * (i / steps)
        pts.append((max(-0.99, min(1.002, cx + math.cos(a) * r_inner)),
                    max(-0.99, min(1.002, cy + math.sin(a) * r_inner))))
    return pts


def build_curved_path_corner_poly(half_width=0.19, steps=8):
    cx, cy = 1.0, 1.0
    r_inner = 1.0 - half_width
    r_outer = 1.0 + half_width
    pts = []
    for i in range(steps + 1):
        a = math.pi + (math.pi * 0.5) * (i / steps)
        pts.append((max(-0.99, min(1.002, cx + math.cos(a) * r_outer)),
                    max(-0.99, min(1.002, cy + math.sin(a) * r_outer))))
    for i in range(steps, -1, -1):
        a = math.pi + (math.pi * 0.5) * (i / steps)
        pts.append((max(-0.99, min(1.002, cx + math.cos(a) * r_inner)),
                    max(-0.99, min(1.002, cy + math.sin(a) * r_inner))))
    return pts


def build_base_plate(tile_name, col, parent, pal, river_mode=None, path_dirs=()):
    """
    Seamless 2.004x2.004 grass cardstock sheet with recessed stepped river channel
    (raised grass bank plateaus flanking sunken teal water layers) and ochre paths.
    """
    if river_mode == "straight":
        # Sunken channel: thin teal riverbed base + raised left/right grass cardstock banks
        base = make_box_card(f"{tile_name}_RiverCore", 2.004, 2.004, 0.014, pal["river_deep"], pal["edge"], origin_bottom=True, ao_bottom=0.72, ao_top=0.90)
        base.parent = parent
        col.objects.link(base)

        r1 = make_box_card(f"{tile_name}_RiverBed", 0.82, 2.004, 0.012, pal["river_shallow"], pal["edge"], origin_bottom=True, ao_bottom=0.76, ao_top=0.94)
        r1.parent = parent
        r1.location = (0.0, 0.0, 0.014)
        col.objects.link(r1)

        # Raised grass banks on West (-X) and East (+X) matched cleanly to corner height
        for side_x in (-0.68, 0.68):
            bank = make_box_card(f"{tile_name}_Base_{side_x:.1f}", 0.65, 2.004, 0.038, pal["grass_light"], pal["edge"], origin_bottom=True, ao_bottom=0.78, ao_top=1.0)
            bank.parent = parent
            bank.location = (side_x, 0.0, 0.0)
            col.objects.link(bank)

        # Inner stepped bank ledge
        for side_x in (-0.42, 0.42):
            ledge = make_box_card(f"{tile_name}_RiverBank_{side_x:.1f}", 0.16, 2.004, 0.024, pal["river_bank"], pal["edge"], origin_bottom=True, ao_bottom=0.76, ao_top=0.96)
            ledge.parent = parent
            ledge.location = (side_x, 0.0, 0.0)
            col.objects.link(ledge)
    elif river_mode == "corner":
        base = make_box_card(f"{tile_name}_Base", 2.004, 2.004, 0.026, pal["grass_light"], pal["grass_mid"], origin_bottom=True, ao_bottom=0.88, ao_top=1.0)
        base.parent = parent
        col.objects.link(base)

        pts_bank = build_curved_river_corner_poly(0.50, steps=10)
        rb = create_extruded_cardboard_mesh(f"{tile_name}_RiverBank", pts_bank, 0.016, pal["river_bank"], pal["edge"], ao_bottom=0.78, ao_top=0.95, horizontal_plateau=True)
        rb.parent = parent
        rb.location = (0.0, 0.0, 0.024)
        col.objects.link(rb)

        pts_outer = build_curved_river_corner_poly(0.36, steps=10)
        r1 = create_extruded_cardboard_mesh(f"{tile_name}_RiverBed", pts_outer, 0.010, pal["river_shallow"], pal["edge"], ao_bottom=0.76, ao_top=0.94, horizontal_plateau=True)
        r1.parent = parent
        r1.location = (0.0, 0.0, 0.032)
        col.objects.link(r1)

        pts_inner = build_curved_river_corner_poly(0.22, steps=10)
        r2 = create_extruded_cardboard_mesh(f"{tile_name}_RiverCore", pts_inner, 0.008, pal["river_deep"], pal["edge"], ao_bottom=0.74, ao_top=0.92, horizontal_plateau=True)
        r2.parent = parent
        r2.location = (0.0, 0.0, 0.038)
        col.objects.link(r2)
    else:
        base = make_box_card(f"{tile_name}_Base", 2.004, 2.004, 0.036, pal["grass_light"], pal["grass_mid"], origin_bottom=True, ao_bottom=0.88, ao_top=1.0)
        base.parent = parent
        col.objects.link(base)

    path_z = 0.040 if river_mode == "straight" else (0.042 if river_mode == "corner" else 0.036)
    if path_dirs:
        if "N" in path_dirs and "S" in path_dirs and len(path_dirs) == 2:
            p = make_box_card(f"{tile_name}_PathNS", 0.38, 2.004, 0.014, pal["path"], pal["edge"], origin_bottom=True, ao_bottom=0.82, ao_top=1.0)
            p.parent = parent
            p.location = (0.0, 0.0, path_z)
            col.objects.link(p)
        elif "N" in path_dirs and "E" in path_dirs and len(path_dirs) == 2:
            pts_path = build_curved_path_corner_poly(0.19, steps=9)
            pc = create_extruded_cardboard_mesh(f"{tile_name}_PathCorner", pts_path, 0.014, pal["path"], pal["edge"], ao_bottom=0.82, ao_top=1.0, horizontal_plateau=True)
            pc.parent = parent
            pc.location = (0.0, 0.0, path_z)
            col.objects.link(pc)
        elif "E" in path_dirs and "W" in path_dirs and len(path_dirs) == 2 and river_mode == "straight":
            for side_x in (-0.66, 0.66):
                p = make_box_card(f"{tile_name}_PathBank_{side_x:.1f}", 0.68, 0.38, 0.014, pal["path"], pal["edge"], origin_bottom=True, ao_bottom=0.82, ao_top=1.0)
                p.parent = parent
                p.location = (side_x, 0.0, path_z)
                col.objects.link(p)
        else:
            hub = make_box_card(f"{tile_name}_PathHub", 0.40, 0.40, 0.014, pal["path"], pal["edge"], origin_bottom=True, ao_bottom=0.82, ao_top=1.0)
            hub.parent = parent
            hub.location = (0.0, 0.0, path_z)
            col.objects.link(hub)
            arm_offsets = {
                "N": (0.0, 0.60, 0.38, 0.81),
                "S": (0.0, -0.60, 0.38, 0.81),
                "E": (0.60, 0.0, 0.81, 0.38),
                "W": (-0.60, 0.0, 0.81, 0.38),
            }
            for d in path_dirs:
                ax, ay, sx, sy = arm_offsets[d]
                arm = make_box_card(f"{tile_name}_Path_{d}", sx, sy, 0.014, pal["path"], pal["edge"], origin_bottom=True, ao_bottom=0.82, ao_top=1.0)
                arm.parent = parent
                arm.location = (ax, ay, path_z)
                col.objects.link(arm)


def make_organic_contour_plateau(name, col, parent, loc, rx, ry, height, mat, pal, seed_offset=0.0):
    pts = []
    segs = 14
    for i in range(segs):
        a = (i / segs) * math.pi * 2
        wobble = 1.0 + 0.14 * math.sin(a * 3.0 + seed_offset) + 0.07 * math.cos(a * 5.0 - seed_offset)
        pts.append((math.cos(a) * rx * wobble, math.sin(a) * ry * wobble))
    plateau = create_extruded_cardboard_mesh(name, pts, height, mat, pal["edge"], ao_bottom=0.72, ao_top=1.0, horizontal_plateau=True)
    plateau.parent = parent
    plateau.location = loc
    col.objects.link(plateau)
    return plateau


def build_pine_tree_hinge(name, col, parent, loc, scale, pal, rot_z=0.0):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge.rotation_euler = (0.0, 0.0, rot_z)
    hinge["fold_axis"] = "X"

    pts = [
        (-0.08 * scale, 0.0),
        (0.08 * scale, 0.0),
        (0.07 * scale, 0.10 * scale),
        (0.28 * scale, 0.12 * scale),
        (0.14 * scale, 0.33 * scale),
        (0.23 * scale, 0.35 * scale),
        (0.10 * scale, 0.56 * scale),
        (0.16 * scale, 0.58 * scale),
        (0.0, 0.86 * scale),
        (-0.16 * scale, 0.58 * scale),
        (-0.10 * scale, 0.56 * scale),
        (-0.23 * scale, 0.35 * scale),
        (-0.14 * scale, 0.33 * scale),
        (-0.28 * scale, 0.12 * scale),
        (-0.07 * scale, 0.10 * scale),
    ]
    mat_t = pal["grass_dark"] if scale > 0.95 else pal["grass_mid"]
    # Thicker 0.028m card so cut edges read crisply without 1px aliasing
    card_a = create_extruded_cardboard_mesh(f"{name}_A", pts, 0.028, mat_t, pal["edge"], ao_bottom=0.66, ao_top=1.0)
    stand_upright_from_xy(card_a, z_offset=0.0)
    card_a.parent = hinge
    col.objects.link(card_a)

    card_b = create_extruded_cardboard_mesh(f"{name}_B", pts, 0.026, pal["grass_mid"], pal["edge"], ao_bottom=0.66, ao_top=1.0)
    stand_upright_from_xy(card_b, z_offset=0.0)
    card_b.parent = hinge
    card_b.rotation_euler = (0.0, 0.0, math.pi * 0.5)
    col.objects.link(card_b)

    add_fold_tab(f"{name}_Tab", col, hinge, (0.0, 0.06 * scale, 0.0), mat_face=pal["page"], mat_edge=pal["edge"])
    return hinge


def build_lantern_post_hinge(name, col, parent, loc, pal):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge["fold_axis"] = "X"
    post = make_box_card(f"{name}_Post", 0.052, 0.028, 0.42, pal["kraft"], pal["edge"], origin_bottom=True, ao_bottom=0.72, ao_top=0.98)
    post.parent = hinge
    col.objects.link(post)

    arm = make_box_card(f"{name}_Arm", 0.15, 0.026, 0.036, pal["kraft"], pal["edge"], origin_bottom=True)
    arm.parent = hinge
    arm.location = (0.065, 0.0, 0.38)
    col.objects.link(arm)

    cap = make_box_card(f"{name}_Cap", 0.12, 0.12, 0.024, pal["roof"], pal["edge"], origin_bottom=True)
    cap.parent = hinge
    cap.location = (0.115, 0.0, 0.36)
    col.objects.link(cap)

    lamp = make_box_card(f"{name}_Lantern", 0.09, 0.09, 0.105, pal["lantern_glow"], pal["edge"], origin_bottom=True, ao_bottom=0.95, ao_top=1.0)
    lamp.parent = hinge
    lamp.location = (0.115, 0.0, 0.255)
    col.objects.link(lamp)
    return hinge


def build_hill_layer_hinge(name, col, parent, loc, width, height, mat, pal, rot_z=0.0):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge.rotation_euler = (0.0, 0.0, rot_z)
    hinge["fold_axis"] = "X"

    pts = [
        (-width * 0.5, 0.0),
        (width * 0.5, 0.0),
        (width * 0.46, height * 0.36),
        (width * 0.28, height * 0.72),
        (width * 0.10, height * 0.62),
        (-width * 0.04, height * 0.98),
        (-width * 0.24, height * 0.78),
        (-width * 0.42, height * 0.40),
    ]
    hill = create_extruded_cardboard_mesh(f"{name}_Card", pts, 0.030, mat, pal["edge"], ao_bottom=0.68, ao_top=1.0)
    stand_upright_from_xy(hill, z_offset=0.0)
    hill.parent = hinge
    col.objects.link(hill)

    strut = make_box_card(f"{name}_Strut", 0.09, 0.020, height * 0.50, pal["page"], pal["edge"], origin_bottom=True, ao_bottom=0.78, ao_top=0.92)
    strut.parent = hinge
    strut.location = (0.0, 0.22, 0.0)
    strut.rotation_euler = (math.radians(-26), 0.0, 0.0)
    col.objects.link(strut)
    return hinge


def build_bridge_hinge(name, col, parent, loc, pal):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge["fold_axis"] = "X"

    # Articulated kraft-cardboard arch rails with triangular truss cutouts (concept_02 inspired)
    arch_pts = [
        (-0.66, 0.0),
        (-0.46, 0.0),
        (-0.36, 0.16),
        (-0.18, 0.26),
        (0.0, 0.30),
        (0.18, 0.26),
        (0.36, 0.16),
        (0.46, 0.0),
        (0.66, 0.0),
        (0.58, 0.22),
        (0.34, 0.38),
        (0.0, 0.45),
        (-0.34, 0.38),
        (-0.58, 0.22),
    ]
    for side_y in (-0.21, 0.21):
        rail = create_extruded_cardboard_mesh(f"{name}_Arch_{side_y:.2f}", arch_pts, 0.028, pal["kraft"], pal["edge"], ao_bottom=0.72, ao_top=1.0)
        stand_upright_from_xy(rail, z_offset=0.0)
        rail.parent = hinge
        rail.location = (0.0, side_y, 0.0)
        col.objects.link(rail)

    plank_specs = [
        (-0.48, 0.08, 0.28, 18),
        (-0.25, 0.21, 0.26, 10),
        (0.0, 0.28, 0.28, 0),
        (0.25, 0.21, 0.26, -10),
        (0.48, 0.08, 0.28, -18),
    ]
    for i, (px, pz, plen, tilt_deg) in enumerate(plank_specs):
        deck = make_box_card(f"{name}_Deck_{i}", plen, 0.40, 0.026, pal["kraft"], pal["edge"], origin_bottom=True, ao_bottom=0.80, ao_top=1.0)
        deck.parent = hinge
        deck.location = (px, 0.0, pz)
        deck.rotation_euler = (0.0, math.radians(tilt_deg), 0.0)
        col.objects.link(deck)

    for tx in (-0.54, 0.54):
        add_fold_tab(f"{name}_Tab_{tx:.2f}", col, hinge, (tx, 0.0, 0.0), mat_face=pal["page"], mat_edge=pal["edge"])
    return hinge


def build_cottage_hinge(name, col, parent, loc, pal):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge["fold_axis"] = "X"

    body = make_box_card(f"{name}_Walls", 0.70, 0.58, 0.48, pal["wall"], pal["edge"], origin_bottom=True, ao_bottom=0.72, ao_top=0.98)
    body.parent = hinge
    col.objects.link(body)

    for side_y, tilt in [(-0.185, 34), (0.185, -34)]:
        flap = make_box_card(f"{name}_Roof_{side_y:.2f}", 0.80, 0.42, 0.028, pal["roof"], pal["edge"], origin_bottom=True, ao_bottom=0.80, ao_top=1.0)
        flap.parent = hinge
        flap.location = (0.0, side_y, 0.46)
        flap.rotation_euler = (math.radians(tilt), 0.0, 0.0)
        col.objects.link(flap)

    ridge = make_box_card(f"{name}_Ridge", 0.81, 0.055, 0.026, pal["roof"], pal["edge"], origin_bottom=True)
    ridge.parent = hinge
    ridge.location = (0.0, 0.0, 0.67)
    col.objects.link(ridge)

    chim = make_box_card(f"{name}_Chimney", 0.13, 0.13, 0.25, pal["stone"], pal["edge"], origin_bottom=True)
    chim.parent = hinge
    chim.location = (0.19, 0.12, 0.50)
    col.objects.link(chim)

    door = make_box_card(f"{name}_Door", 0.15, 0.026, 0.25, pal["wood"], pal["edge"], origin_bottom=True)
    door.parent = hinge
    door.location = (0.0, -0.295, 0.0)
    col.objects.link(door)

    for wx in (-0.20, 0.20):
        win = make_box_card(f"{name}_Win_{wx:.2f}", 0.12, 0.026, 0.13, pal["lantern_glow"], pal["edge"], origin_bottom=True)
        win.parent = hinge
        win.location = (wx, -0.295, 0.19)
        col.objects.link(win)

    add_fold_tab(f"{name}_Tab", col, hinge, (0.0, -0.34, 0.0), mat_face=pal["page"], mat_edge=pal["edge"])
    return hinge


def build_bush_hinge(name, col, parent, loc, scale, pal):
    hinge = create_empty(f"Hinge_Fold_{name}", col, parent=parent, loc=loc)
    hinge["fold_axis"] = "X"
    pts = [
        (-0.14 * scale, 0.0),
        (0.14 * scale, 0.0),
        (0.18 * scale, 0.11 * scale),
        (0.10 * scale, 0.21 * scale),
        (0.0, 0.24 * scale),
        (-0.12 * scale, 0.19 * scale),
        (-0.18 * scale, 0.10 * scale),
    ]
    bush = create_extruded_cardboard_mesh(f"{name}_Leaf", pts, 0.024, pal["grass_mid"], pal["edge"], ao_bottom=0.70, ao_top=1.0)
    stand_upright_from_xy(bush, z_offset=0.0)
    bush.parent = hinge
    col.objects.link(bush)
    return hinge


def build_all_tiles(pal):
    tile_defs = []

    def new_tile(tname, idx, river_mode=None, path_dirs=()):
        col = bpy.data.collections.new(tname)
        bpy.context.scene.collection.children.link(col)
        root = create_empty(tname, col)
        grid_x = (idx % 5) * 2.4 - 4.8
        grid_y = -(idx // 5) * 2.4 + 1.2
        root.location = (grid_x, grid_y, 0.0)
        build_base_plate(tname, col, root, pal, river_mode=river_mode, path_dirs=path_dirs)
        tile_defs.append((tname, col, root))
        return col, root

    # 0. Tile_Meadow (with subtle layered paper contour mound)
    c, r = new_tile("Tile_Meadow", 0)
    make_organic_contour_plateau("Meadow_Contour1", c, r, (-0.30, 0.25, 0.024), 0.56, 0.44, 0.032, pal["grass_mid"], pal, seed_offset=0.8)
    build_bush_hinge("Meadow_Bush1", c, r, (-0.36, 0.32, 0.056), 0.95, pal)
    build_bush_hinge("Meadow_Bush2", c, r, (0.48, -0.30, 0.026), 0.80, pal)
    build_pine_tree_hinge("Meadow_Tree1", c, r, (-0.52, -0.45, 0.026), 0.86, pal, rot_z=0.3)

    # 1. Tile_Path_Straight (N-S)
    c, r = new_tile("Tile_Path_Straight", 1, path_dirs=("N", "S"))
    build_lantern_post_hinge("PathStr_Lamp", c, r, (-0.36, 0.15, 0.026), pal)
    build_bush_hinge("PathStr_Bush", c, r, (0.46, -0.42, 0.026), 0.9, pal)
    build_pine_tree_hinge("PathStr_Tree", c, r, (0.58, 0.45, 0.026), 0.92, pal, rot_z=-0.2)

    # 2. Tile_Path_Corner (N-E)
    c, r = new_tile("Tile_Path_Corner", 2, path_dirs=("N", "E"))
    make_organic_contour_plateau("PathCor_Contour", c, r, (-0.42, -0.38, 0.024), 0.48, 0.42, 0.034, pal["grass_mid"], pal, seed_offset=2.1)
    build_pine_tree_hinge("PathCor_Tree1", c, r, (-0.46, -0.42, 0.058), 1.0, pal, rot_z=0.2)
    build_bush_hinge("PathCor_Bush", c, r, (-0.45, 0.42, 0.026), 0.88, pal)

    # 3. Tile_Path_Tee (N-E-S)
    c, r = new_tile("Tile_Path_Tee", 3, path_dirs=("N", "E", "S"))
    build_lantern_post_hinge("PathTee_Lamp", c, r, (-0.34, 0.25, 0.026), pal)
    build_pine_tree_hinge("PathTee_Tree", c, r, (-0.60, -0.45, 0.026), 0.94, pal)

    # 4. Tile_River_Straight (N-S)
    c, r = new_tile("Tile_River_Straight", 4, river_mode="straight")
    build_bush_hinge("RivStr_Reed1", c, r, (-0.62, 0.40, 0.026), 0.9, pal)
    build_bush_hinge("RivStr_Reed2", c, r, (0.62, -0.35, 0.026), 0.9, pal)

    # 5. Tile_River_Corner (N-E)
    c, r = new_tile("Tile_River_Corner", 5, river_mode="corner")
    make_organic_contour_plateau("RivCor_Contour", c, r, (-0.48, -0.45, 0.024), 0.44, 0.40, 0.036, pal["grass_mid"], pal, seed_offset=1.4)
    build_pine_tree_hinge("RivCor_Tree", c, r, (-0.52, -0.48, 0.060), 0.95, pal)
    build_bush_hinge("RivCor_Bush", c, r, (-0.55, 0.48, 0.026), 0.85, pal)

    # 6. Tile_Bridge (River N-S + Path E-W)
    c, r = new_tile("Tile_Bridge", 6, river_mode="straight", path_dirs=("E", "W"))
    build_bridge_hinge("Bridge_Arch", c, r, (0.0, 0.0, 0.024), pal)
    build_lantern_post_hinge("Bridge_Lamp", c, r, (0.54, 0.30, 0.038), pal)

    # 7. Tile_Hill_Ridge (4 bold stacked horizontal contour terraces + 3 upright layered hill cutouts)
    c, r = new_tile("Tile_Hill_Ridge", 7)
    make_organic_contour_plateau("Hill_Terrace1", c, r, (0.0, 0.04, 0.036), 0.90, 0.78, 0.056, pal["grass_mid"], pal, seed_offset=0.4)
    make_organic_contour_plateau("Hill_Terrace2", c, r, (0.02, 0.12, 0.092), 0.74, 0.60, 0.056, pal["hill_front"], pal, seed_offset=1.9)
    make_organic_contour_plateau("Hill_Terrace3", c, r, (-0.02, 0.20, 0.148), 0.56, 0.42, 0.056, pal["grass_dark"], pal, seed_offset=3.1)
    make_organic_contour_plateau("Hill_Terrace4", c, r, (0.0, 0.28, 0.204), 0.38, 0.28, 0.052, pal["hill_back"], pal, seed_offset=4.4)
    build_hill_layer_hinge("Hill_Back", c, r, (0.0, 0.45, 0.256), 1.46, 0.86, pal["hill_back"], pal, rot_z=0.04)
    build_hill_layer_hinge("Hill_Mid", c, r, (0.06, 0.14, 0.148), 1.40, 0.68, pal["grass_mid"], pal, rot_z=-0.05)
    build_hill_layer_hinge("Hill_Front", c, r, (-0.08, -0.18, 0.092), 1.32, 0.48, pal["hill_front"], pal, rot_z=0.03)
    build_pine_tree_hinge("Hill_Pine1", c, r, (-0.58, -0.54, 0.036), 0.92, pal)
    build_pine_tree_hinge("Hill_Pine2", c, r, (0.55, -0.48, 0.036), 0.82, pal)

    # 8. Tile_Forest_Grove (2 stepped cardstock terraces)
    c, r = new_tile("Tile_Forest_Grove", 8)
    make_organic_contour_plateau("Forest_Contour1", c, r, (0.0, 0.04, 0.036), 0.84, 0.74, 0.050, pal["grass_mid"], pal, seed_offset=4.2)
    make_organic_contour_plateau("Forest_Contour2", c, r, (-0.06, 0.12, 0.086), 0.58, 0.50, 0.046, pal["hill_front"], pal, seed_offset=1.7)
    build_pine_tree_hinge("Forest_T1", c, r, (-0.42, 0.36, 0.132), 1.18, pal, rot_z=0.1)
    build_pine_tree_hinge("Forest_T2", c, r, (0.32, 0.44, 0.086), 0.98, pal, rot_z=-0.3)
    build_pine_tree_hinge("Forest_T3", c, r, (0.0, -0.04, 0.132), 1.10, pal, rot_z=0.45)
    build_pine_tree_hinge("Forest_T4", c, r, (-0.54, -0.48, 0.036), 0.90, pal, rot_z=-0.15)
    build_pine_tree_hinge("Forest_T5", c, r, (0.50, -0.42, 0.036), 0.94, pal, rot_z=0.25)

    # 9. Tile_Lantern_Cottage (raised village cardstock terrace + cottage)
    c, r = new_tile("Tile_Lantern_Cottage", 9, path_dirs=("S",))
    make_organic_contour_plateau("Cottage_Terrace", c, r, (0.0, 0.18, 0.036), 0.72, 0.54, 0.044, pal["grass_mid"], pal, seed_offset=2.6)
    build_cottage_hinge("Cottage_Main", c, r, (0.0, 0.18, 0.080), pal)
    build_lantern_post_hinge("Cottage_Lamp", c, r, (-0.44, -0.34, 0.036), pal)
    build_pine_tree_hinge("Cottage_Pine", c, r, (0.62, 0.45, 0.036), 0.98, pal)

    return tile_defs


def build_paper_traveler(pal):
    col = bpy.data.collections.new("PaperTraveler")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("PaperTraveler", col, loc=(0.0, -3.6, 0.0))
    root.scale = (1.32, 1.32, 1.32)

    body_pivot = create_empty("Traveler_BodyPivot", col, parent=root, loc=(0.0, 0.0, 0.19))

    torso = make_box_card("Traveler_Torso", 0.19, 0.10, 0.22, pal["traveler_body"], pal["edge"], origin_bottom=True, ao_bottom=0.76, ao_top=1.0)
    torso.parent = body_pivot
    col.objects.link(torso)

    cape = make_box_card("Traveler_Cape", 0.21, 0.032, 0.18, pal["traveler_cape"], pal["edge"], origin_bottom=True)
    cape.parent = body_pivot
    cape.location = (0.0, 0.06, 0.04)
    cape.rotation_euler = (math.radians(10), 0.0, 0.0)
    col.objects.link(cape)

    pack = make_box_card("Traveler_Backpack", 0.16, 0.095, 0.17, pal["traveler_pack"], pal["edge"], origin_bottom=True)
    pack.parent = body_pivot
    pack.location = (0.0, 0.09, 0.05)
    col.objects.link(pack)

    head = make_box_card("Traveler_Head", 0.135, 0.115, 0.135, pal["traveler_body"], pal["edge"], origin_bottom=True)
    head.parent = body_pivot
    head.location = (0.0, 0.0, 0.23)
    col.objects.link(head)

    hat_brim = make_box_card("Traveler_HatBrim", 0.18, 0.18, 0.024, pal["traveler_cape"], pal["edge"], origin_bottom=True)
    hat_brim.parent = head
    hat_brim.location = (0.0, -0.02, 0.12)
    col.objects.link(hat_brim)

    hat_top = make_box_card("Traveler_HatTop", 0.125, 0.115, 0.062, pal["traveler_cape"], pal["edge"], origin_bottom=True)
    hat_top.parent = head
    hat_top.location = (0.0, 0.0, 0.14)
    col.objects.link(hat_top)

    for side, sx in [("L", -0.048), ("R", 0.048)]:
        leg_p = create_empty(f"Traveler_Leg_{side}", col, parent=root, loc=(sx, 0.0, 0.19))
        leg = make_box_card(f"Traveler_LegMesh_{side}", 0.058, 0.058, 0.19, pal["traveler_cape"], pal["edge"], origin_bottom=True)
        leg.parent = leg_p
        leg.location = (0.0, 0.0, -0.19)
        col.objects.link(leg)

    arm_l_p = create_empty("Traveler_Arm_L", col, parent=body_pivot, loc=(-0.125, 0.0, 0.19))
    arm_l = make_box_card("Traveler_ArmMesh_L", 0.048, 0.048, 0.17, pal["traveler_body"], pal["edge"], origin_bottom=True)
    arm_l.parent = arm_l_p
    arm_l.location = (0.0, 0.0, -0.17)
    col.objects.link(arm_l)

    arm_r_p = create_empty("Traveler_Arm_R", col, parent=body_pivot, loc=(0.125, 0.0, 0.19))
    arm_r = make_box_card("Traveler_ArmMesh_R", 0.048, 0.048, 0.17, pal["traveler_body"], pal["edge"], origin_bottom=True)
    arm_r.parent = arm_r_p
    arm_r.location = (0.0, 0.0, -0.17)
    col.objects.link(arm_r)

    stick = make_box_card("Traveler_Stick", 0.026, 0.026, 0.35, pal["wood"], pal["edge"], origin_bottom=True)
    stick.parent = arm_r_p
    stick.location = (0.0, -0.04, -0.25)
    stick.rotation_euler = (math.radians(15), 0.0, 0.0)
    col.objects.link(stick)

    mini_lamp = make_box_card("Traveler_Lantern", 0.068, 0.068, 0.084, pal["lantern_glow"], pal["edge"], origin_bottom=True)
    mini_lamp.parent = arm_r_p
    mini_lamp.location = (0.0, -0.12, -0.09)
    col.objects.link(mini_lamp)

    return col, root


def author_sample_fold_animation(tile_defs):
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 48
    for _, col, _ in tile_defs:
        for obj in col.objects:
            if obj.name.startswith("Hinge_Fold_"):
                obj.rotation_mode = "XYZ"
                base_z = obj.rotation_euler.z
                obj.rotation_euler = (0.0, 0.0, base_z)
                obj.keyframe_insert(data_path="rotation_euler", frame=1)
                obj.rotation_euler = (math.radians(89.0), 0.0, base_z)
                obj.keyframe_insert(data_path="rotation_euler", frame=10)
                obj.rotation_euler = (math.radians(-10.0), 0.0, base_z)
                obj.keyframe_insert(data_path="rotation_euler", frame=28)
                obj.rotation_euler = (math.radians(4.0), 0.0, base_z)
                obj.keyframe_insert(data_path="rotation_euler", frame=37)
                obj.rotation_euler = (0.0, 0.0, base_z)
                obj.keyframe_insert(data_path="rotation_euler", frame=46)
    bpy.context.scene.frame_set(1)


def setup_preview_lighting_and_camera():
    sun_data = bpy.data.lights.new(name="WarmKeySun", type="SUN")
    sun_data.energy = 3.0
    sun_data.color = (1.0, 0.87, 0.72)
    sun = bpy.data.objects.new("WarmKeySun", sun_data)
    sun.rotation_euler = (math.radians(48), math.radians(18), math.radians(32))
    bpy.context.scene.collection.objects.link(sun)

    world = bpy.data.worlds.new("CoolFillWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.36, 0.45, 0.58, 1.0)
        bg.inputs[1].default_value = 0.7

    cam_data = bpy.data.cameras.new("PreviewCamera")
    cam = bpy.data.objects.new("PreviewCamera", cam_data)
    cam.location = (0.0, -12.8, 10.6)
    cam.rotation_euler = (math.radians(46), 0.0, 0.0)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam


def export_clean_glb(tile_defs, traveler_col, traveler_root):
    saved_locs = {}
    for tname, _, root in tile_defs:
        saved_locs[tname] = root.location.copy()
        root.location = (0.0, 0.0, 0.0)
    saved_t_loc = traveler_root.location.copy()
    traveler_root.location = (0.0, 0.0, 0.0)

    bpy.ops.object.select_all(action="DESELECT")
    for _, col, _ in tile_defs:
        for obj in col.objects:
            obj.select_set(True)
    kit_path = os.path.join(OUT_DIR, "popup_atlas_kit.glb")
    bpy.ops.export_scene.gltf(
        filepath=kit_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_materials="EXPORT",
    )

    bpy.ops.object.select_all(action="DESELECT")
    for obj in traveler_col.objects:
        obj.select_set(True)
    trav_path = os.path.join(OUT_DIR, "traveler.glb")
    bpy.ops.export_scene.gltf(
        filepath=trav_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_materials="EXPORT",
    )

    for tname, _, root in tile_defs:
        root.location = saved_locs[tname]
    traveler_root.location = saved_t_loc
    print("Exported:", kit_path, os.path.getsize(kit_path))
    print("Exported:", trav_path, os.path.getsize(trav_path))


def main():
    clear_scene()
    pal = init_palette()
    tile_defs = build_all_tiles(pal)
    trav_col, trav_root = build_paper_traveler(pal)
    author_sample_fold_animation(tile_defs)
    setup_preview_lighting_and_camera()
    export_clean_glb(tile_defs, trav_col, trav_root)
    total_polys = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"Built {len(tile_defs)} tiles + PaperTraveler. Total polys: {total_polys}")


if __name__ == "__main__":
    main()
