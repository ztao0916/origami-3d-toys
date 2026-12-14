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
    for datablocks in (
        bpy.data.meshes,
        bpy.data.materials,
        bpy.data.lights,
        bpy.data.cameras,
        bpy.data.actions,
    ):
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


def make_paper_material(
    name,
    hex_rgb,
    roughness=0.93,
    metallic=0.0,
    emission_rgb=None,
    emission_strength=0.0,
    normal_strength=0.55,
):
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
        bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14

    def srgb_to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r = ((hex_rgb >> 16) & 0xFF) / 255.0
    g = ((hex_rgb >> 8) & 0xFF) / 255.0
    b = (hex_rgb & 0xFF) / 255.0
    lin_col = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)

    vcol = nodes.new("ShaderNodeVertexColor")
    vcol.location = (-450, 220)
    vcol.layer_name = "Col"

    tex_coord = nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-750, 0)

    albedo_path = os.path.join(TEX_DIR, "tex_cardstock_fiber_albedo.png")
    tex_alb = nodes.new("ShaderNodeTexImage")
    tex_alb.location = (-450, 0)
    if os.path.exists(albedo_path):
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
            bsdf.inputs["Emission Color"].default_value = (
                srgb_to_lin(er),
                srgb_to_lin(eg),
                srgb_to_lin(eb),
                1.0,
            )
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def init_christmas_palette():
    return {
        "edge": make_paper_material("Mat_PaperEdge", 0xEDE1CB, roughness=0.96, normal_strength=0.35),
        "snow": make_paper_material("Mat_SnowPaper", 0xF5F0E6, roughness=0.94),
        "snow_cool": make_paper_material("Mat_SnowCool", 0xE2E7EE, roughness=0.94),
        "pine_dark": make_paper_material("Mat_PineDark", 0x244A35, roughness=0.93),
        "pine_mid": make_paper_material("Mat_PineMid", 0x3A6B4F, roughness=0.93),
        "pine_light": make_paper_material("Mat_PineLight", 0x568B67, roughness=0.92),
        "red": make_paper_material("Mat_ChristmasRed", 0xB8332A, roughness=0.91),
        "red_dark": make_paper_material("Mat_CrimsonDark", 0x8C231D, roughness=0.92),
        "wood": make_paper_material("Mat_WoodPaper", 0x7A5337, roughness=0.94),
        "wood_warm": make_paper_material("Mat_WoodWarm", 0x9F7148, roughness=0.93),
        "ginger_gold": make_paper_material("Mat_GingerGold", 0xD88B44, roughness=0.91),
        "mint_candy": make_paper_material("Mat_MintCandy", 0x5FB487, roughness=0.90),
        "stone": make_paper_material("Mat_StonePaper", 0xC4BCAE, roughness=0.95),
        "ice_pond": make_paper_material("Mat_IcePond", 0xA9D7EE, roughness=0.22, normal_strength=0.18),
        "ice_deep": make_paper_material("Mat_IceDeep", 0x6BB0D6, roughness=0.32, normal_strength=0.25),
        "royal_blue": make_paper_material("Mat_RoyalBlue", 0x26487A, roughness=0.92),
        "charcoal": make_paper_material("Mat_CharcoalPaper", 0x22262E, roughness=0.92),
        "copper": make_paper_material("Mat_CopperPaper", 0xC67B43, roughness=0.68, metallic=0.12),
        "gold_foil": make_paper_material("Mat_GoldFoil", 0xE5B44B, roughness=0.52, metallic=0.18, normal_strength=0.3),
        "lantern_glow": make_paper_material(
            "Mat_LanternGlow",
            0xFFD27A,
            roughness=0.72,
            emission_rgb=0xFFAE3D,
            emission_strength=1.9,
            normal_strength=0.2,
        ),
    }


def _apply_uv_and_ao(bm, ao_bottom=0.72, ao_top=1.0, uv_scale=0.85, cap_normal_axis="z"):
    bm.faces.ensure_lookup_table()
    color_layer = bm.loops.layers.color.verify()
    uv_layer = bm.loops.layers.uv.verify()

    zs = [v.co.z for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    min_z, max_z = min(zs), max(zs)
    min_y, max_y = min(ys), max(ys)
    span_z = max(1e-4, max_z - min_z)
    span_y = max(1e-4, max_y - min_y)

    for f in bm.faces:
        if cap_normal_axis == "z":
            is_cap = abs(f.normal.z) > 0.65
        else:
            is_cap = abs(f.normal.y) > 0.65
        f.material_index = 0 if is_cap else 1
        for loop in f.loops:
            co = loop.vert.co
            if cap_normal_axis == "z":
                loop[uv_layer].uv = (co.x * uv_scale + 0.5, co.y * uv_scale + 0.5)
                t = (co.y - min_y) / span_y
            else:
                loop[uv_layer].uv = (co.x * uv_scale + 0.5, co.z * uv_scale + 0.5)
                t = (co.z - min_z) / span_z
            ao = ao_bottom + (ao_top - ao_bottom) * (max(0.0, min(1.0, t)) ** 0.72)
            loop[color_layer] = (ao, ao, ao, 1.0)


def create_extruded_card(
    name,
    poly_2d,
    thickness,
    mat_face,
    mat_edge,
    ao_bottom=0.70,
    ao_top=1.0,
    bevel_width=0.004,
    uv_scale=0.9,
):
    bm = bmesh.new()
    verts_bot = [bm.verts.new((x, y, -thickness * 0.5)) for (x, y) in poly_2d]
    bm.verts.ensure_lookup_table()
    f_bot = bm.faces.new(list(reversed(verts_bot)))
    res = bmesh.ops.extrude_face_region(bm, geom=[f_bot])
    ext_verts = [e for e in res["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=ext_verts, vec=(0.0, 0.0, thickness))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    if bevel_width > 0:
        try:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=bevel_width,
                offset_type="OFFSET",
                segments=1,
                profile=0.5,
                affect="EDGES",
            )
        except Exception:
            pass

    _apply_uv_and_ao(bm, ao_bottom=ao_bottom, ao_top=ao_top, uv_scale=uv_scale, cap_normal_axis="z")

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)
    return obj


def stand_upright(obj, z_offset=0.0):
    for v in obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        v.co.x = x
        v.co.y = -z
        v.co.z = y + z_offset
    obj.data.update()


def make_beveled_box(
    name,
    sx,
    sy,
    sz,
    mat_face,
    mat_edge,
    origin_bottom=True,
    bevel_width=0.005,
    ao_bottom=0.74,
    ao_top=1.0,
):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
        if origin_bottom:
            v.co.z += sz * 0.5

    if bevel_width > 0 and min(sx, sy, sz) > bevel_width * 3.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            offset_type="OFFSET",
            segments=1,
            profile=0.5,
            affect="EDGES",
        )

    _apply_uv_and_ao(bm, ao_bottom=ao_bottom, ao_top=ao_top, uv_scale=0.9, cap_normal_axis="y")

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat_face)
    obj.data.materials.append(mat_edge)
    return obj


def create_empty(name, col, parent=None, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.12
    emp.location = loc
    emp.rotation_euler = rot
    if parent:
        emp.parent = parent
    col.objects.link(emp)
    return emp


def link_obj(obj, col, parent, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0)):
    obj.parent = parent
    obj.location = loc
    obj.rotation_euler = rot
    col.objects.link(obj)
    return obj


def add_fold_tab(name, col, parent, loc, rot_z, pal):
    tab = make_beveled_box(name, 0.16, 0.08, 0.012, pal["snow"], pal["edge"], origin_bottom=True, bevel_width=0.002)
    return link_obj(tab, col, parent, loc=loc, rot=(0.0, 0.0, rot_z))


def build_snow_mound_plate(name, col, parent, loc, rx, ry, height, pal):
    pts = []
    segs = 14
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        w = 1.0 + 0.12 * math.sin(a * 3.0) + 0.06 * math.cos(a * 5.0)
        pts.append((math.cos(a) * rx * w, math.sin(a) * ry * w))
    plate = create_extruded_card(name, pts, height, pal["snow"], pal["edge"], ao_bottom=0.78, ao_top=1.0, bevel_width=0.004)
    # Lay flat on ground
    for v in plate.data.vertices:
        v.co.z += height * 0.5
    plate.data.update()
    return link_obj(plate, col, parent, loc=loc)


def build_layered_origami_pine(prefix, col, parent, scale, pal, with_lights=True):
    # Cross-slotted interlocking kirigami pine silhouette (two perpendicular cards + snow boughs)
    pts = [
        (-0.07 * scale, 0.0),
        (0.07 * scale, 0.0),
        (0.06 * scale, 0.14 * scale),
        (0.42 * scale, 0.16 * scale),
        (0.20 * scale, 0.42 * scale),
        (0.34 * scale, 0.44 * scale),
        (0.14 * scale, 0.70 * scale),
        (0.25 * scale, 0.72 * scale),
        (0.08 * scale, 0.94 * scale),
        (0.15 * scale, 0.96 * scale),
        (0.0, 1.18 * scale),
        (-0.15 * scale, 0.96 * scale),
        (-0.08 * scale, 0.94 * scale),
        (-0.25 * scale, 0.72 * scale),
        (-0.14 * scale, 0.70 * scale),
        (-0.34 * scale, 0.44 * scale),
        (-0.20 * scale, 0.42 * scale),
        (-0.42 * scale, 0.16 * scale),
        (-0.06 * scale, 0.14 * scale),
    ]
    for idx, (ang, mat) in enumerate([(0.0, pal["pine_dark"]), (math.pi * 0.5, pal["pine_mid"]), (math.pi * 0.25, pal["pine_light"])]):
        card = create_extruded_card(f"{prefix}_Wing{idx}", pts, 0.024, mat, pal["edge"], ao_bottom=0.66, ao_top=1.0, bevel_width=0.003)
        stand_upright(card)
        link_obj(card, col, parent, rot=(0.0, 0.0, ang))

    # Snow caps tucked onto upper bough tiers
    for tier_idx, (ty, tw) in enumerate([(0.44 * scale, 0.31 * scale), (0.72 * scale, 0.22 * scale), (0.96 * scale, 0.13 * scale)]):
        snow_pts = [
            (-tw, 0.0),
            (tw, 0.0),
            (tw * 0.55, 0.085 * scale),
            (0.0, 0.14 * scale),
            (-tw * 0.55, 0.085 * scale),
        ]
        for ang in (0.0, math.pi * 0.5):
            sc = create_extruded_card(f"{prefix}_Snow_{tier_idx}_{int(ang*10)}", snow_pts, 0.028, pal["snow"], pal["edge"], bevel_width=0.003)
            stand_upright(sc)
            link_obj(sc, col, parent, loc=(0.0, 0.0, ty), rot=(0.0, 0.0, ang))

    if with_lights:
        # Origami 4-point star topper
        star_pts = [
            (0.0, 0.13 * scale),
            (0.035 * scale, 0.035 * scale),
            (0.12 * scale, 0.0),
            (0.035 * scale, -0.035 * scale),
            (0.0, -0.13 * scale),
            (-0.035 * scale, -0.035 * scale),
            (-0.12 * scale, 0.0),
            (-0.035 * scale, 0.035 * scale),
        ]
        star = create_extruded_card(f"{prefix}_Lantern_Star", star_pts, 0.026, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.002)
        stand_upright(star)
        link_obj(star, col, parent, loc=(0.0, 0.0, 1.24 * scale))

        # Fairy light baubles
        bulb_locs = [
            (0.28 * scale, 0.06, 0.25 * scale),
            (-0.26 * scale, -0.06, 0.30 * scale),
            (0.06, 0.24 * scale, 0.52 * scale),
            (-0.18 * scale, 0.14 * scale, 0.62 * scale),
            (0.16 * scale, -0.14 * scale, 0.80 * scale),
            (-0.08 * scale, -0.12 * scale, 0.92 * scale),
        ]
        for b_i, bloc in enumerate(bulb_locs):
            bulb = make_beveled_box(f"{prefix}_FairyLight_{b_i}", 0.055, 0.055, 0.055, pal["lantern_glow"], pal["gold_foil"], origin_bottom=False, bevel_width=0.006)
            link_obj(bulb, col, parent, loc=bloc)


def build_day1_snow_pine():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day1_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day1", col)

    mound_h = create_empty("Hinge_Fold_SnowMound", col, parent=root, loc=(0.0, 0.0, 0.02))
    build_snow_mound_plate("D1_MoundA", col, mound_h, (0.0, 0.0, 0.0), 0.72, 0.66, 0.035, pal)
    build_snow_mound_plate("D1_MoundB", col, mound_h, (-0.28, -0.22, 0.025), 0.36, 0.32, 0.035, pal)

    tree_h = create_empty("Hinge_Fold_PineMain", col, parent=root, loc=(0.02, 0.04, 0.025))
    build_layered_origami_pine("D1_MainTree", col, tree_h, 1.08, pal, with_lights=True)
    add_fold_tab("D1_TabA", col, tree_h, (0.0, 0.09, 0.0), 0.0, pal)

    side_h = create_empty("Hinge_Fold_PineSide", col, parent=root, loc=(-0.48, -0.22, 0.025))
    build_layered_origami_pine("D1_SideTree", col, side_h, 0.56, pal, with_lights=False)

    # Small red & gold gift parcel tucked under the main pine
    gift_h = create_empty("Hinge_Fold_MiniParcel", col, parent=root, loc=(0.42, -0.26, 0.025), rot=(0.0, 0.0, 0.32))
    link_obj(make_beveled_box("D1_ParcelBox", 0.24, 0.22, 0.18, pal["red"], pal["edge"], bevel_width=0.006), col, gift_h)
    link_obj(make_beveled_box("D1_ParcelRibA", 0.255, 0.048, 0.19, pal["gold_foil"], pal["gold_foil"], bevel_width=0.003), col, gift_h)
    link_obj(make_beveled_box("D1_ParcelRibB", 0.048, 0.235, 0.19, pal["gold_foil"], pal["gold_foil"], bevel_width=0.003), col, gift_h)

    return col, root


def build_day2_mulled_wine_stall():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day2_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day2", col)

    # Timber & stone counter booth
    stall_h = create_empty("Hinge_Fold_StallCounter", col, parent=root, loc=(0.0, -0.04, 0.025))
    link_obj(make_beveled_box("D2_Plinth", 1.12, 0.66, 0.05, pal["stone"], pal["edge"], bevel_width=0.005), col, stall_h)
    link_obj(make_beveled_box("D2_CounterBody", 0.98, 0.46, 0.38, pal["wood"], pal["edge"], bevel_width=0.007), col, stall_h, loc=(0.0, 0.0, 0.05))
    # Front decorative wood planks
    for px in (-0.32, 0.0, 0.32):
        link_obj(make_beveled_box(f"D2_Plank_{px:.2f}", 0.28, 0.03, 0.34, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, stall_h, loc=(px, -0.24, 0.07))
    # Snow-dusted counter ledge
    link_obj(make_beveled_box("D2_CounterTop", 1.06, 0.54, 0.045, pal["snow"], pal["edge"], bevel_width=0.006), col, stall_h, loc=(0.0, -0.02, 0.43))

    # Copper mulled wine cauldron + glowing hearth + mugs
    link_obj(make_beveled_box("D2_Cauldron", 0.22, 0.22, 0.17, pal["copper"], pal["edge"], bevel_width=0.012), col, stall_h, loc=(-0.22, -0.02, 0.475))
    link_obj(make_beveled_box("D2_SteamAnchor", 0.06, 0.06, 0.04, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, stall_h, loc=(-0.22, -0.02, 0.65))
    for mx in (0.12, 0.26):
        link_obj(make_beveled_box(f"D2_Mug_{mx:.2f}", 0.075, 0.075, 0.095, pal["red"], pal["edge"], bevel_width=0.006), col, stall_h, loc=(mx, -0.08, 0.475))

    # Signboard beside stall
    sign_h = create_empty("Hinge_Fold_MenuSign", col, parent=root, loc=(0.64, -0.32, 0.025), rot=(0.0, 0.0, -0.25))
    link_obj(make_beveled_box("D2_SignPost", 0.05, 0.04, 0.38, pal["wood"], pal["edge"], bevel_width=0.004), col, sign_h)
    link_obj(make_beveled_box("D2_SignBoard", 0.26, 0.03, 0.20, pal["pine_dark"], pal["gold_foil"], bevel_width=0.004), col, sign_h, loc=(0.0, 0.0, 0.24))

    # Striped red & snow canopy + timber support posts + hanging lanterns
    canopy_h = create_empty("Hinge_Fold_Canopy", col, parent=root, loc=(0.0, 0.06, 0.025))
    for sx in (-0.46, 0.46):
        for sy in (-0.24, 0.16):
            link_obj(make_beveled_box(f"D2_Post_{sx:.2f}_{sy:.2f}", 0.065, 0.065, 0.88, pal["wood"], pal["edge"], bevel_width=0.004), col, canopy_h, loc=(sx, sy, 0.05))
    # Backboard banner
    link_obj(make_beveled_box("D2_BackWall", 0.94, 0.036, 0.42, pal["pine_mid"], pal["edge"], bevel_width=0.004), col, canopy_h, loc=(0.0, 0.18, 0.46))

    # Striped sloped paper awning
    stripe_count = 7
    stripe_w = 1.16 / stripe_count
    for i in range(stripe_count):
        sx = -0.58 + stripe_w * (i + 0.5)
        s_mat = pal["red"] if i % 2 == 0 else pal["snow"]
        stripe = make_beveled_box(f"D2_Awning_{i}", stripe_w - 0.004, 0.68, 0.045, s_mat, pal["edge"], origin_bottom=False, bevel_width=0.004)
        link_obj(stripe, col, canopy_h, loc=(sx, -0.04, 0.94), rot=(math.radians(22), 0.0, 0.0))

    # Twin warm glowing lanterns hanging under front awning eaves
    for lx, lname in [(-0.32, "D2_Lantern_L"), (0.32, "D2_Lantern_R")]:
        link_obj(make_beveled_box(f"{lname}_Cord", 0.02, 0.02, 0.10, pal["wood"], pal["edge"], bevel_width=0.002), col, canopy_h, loc=(lx, -0.28, 0.72))
        link_obj(make_beveled_box(lname, 0.11, 0.11, 0.13, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.006), col, canopy_h, loc=(lx, -0.28, 0.60))

    return col, root


def _add_ribbon_bow(prefix, col, parent, z_top, size, mat_rib, pal):
    # Crossed vertical ribbons + folded 4-petal origami bow
    link_obj(make_beveled_box(f"{prefix}_RibX", size[0] + 0.018, 0.055, size[2] + 0.014, mat_rib, pal["edge"], bevel_width=0.003), col, parent)
    link_obj(make_beveled_box(f"{prefix}_RibY", 0.055, size[1] + 0.018, size[2] + 0.014, mat_rib, pal["edge"], bevel_width=0.003), col, parent)
    for b_i, rot_z in enumerate([0.45, -0.45, math.pi + 0.45, math.pi - 0.45]):
        loop_pts = [(0.0, 0.0), (0.11, 0.045), (0.12, 0.105), (0.04, 0.08)]
        petal = create_extruded_card(f"{prefix}_Bow_{b_i}", loop_pts, 0.018, mat_rib, pal["edge"], bevel_width=0.002)
        stand_upright(petal)
        link_obj(petal, col, parent, loc=(0.0, 0.0, z_top), rot=(0.0, 0.0, rot_z))


def build_day3_gifts_and_tree():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day3_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day3", col)

    # Large red & gold gift box
    g1_h = create_empty("Hinge_Fold_GiftLarge", col, parent=root, loc=(-0.20, -0.14, 0.025), rot=(0.0, 0.0, 0.24))
    link_obj(make_beveled_box("D3_Gift1_Box", 0.46, 0.44, 0.36, pal["red"], pal["edge"], bevel_width=0.008), col, g1_h)
    link_obj(make_beveled_box("D3_Gift1_Lid", 0.50, 0.48, 0.08, pal["red_dark"], pal["edge"], bevel_width=0.006), col, g1_h, loc=(0.0, 0.0, 0.32))
    _add_ribbon_bow("D3_Gift1", col, g1_h, 0.405, (0.50, 0.48, 0.40), pal["gold_foil"], pal)

    # Medium pine-green gift box + stacked ivory parcel
    g2_h = create_empty("Hinge_Fold_GiftStack", col, parent=root, loc=(0.36, -0.18, 0.025), rot=(0.0, 0.0, -0.32))
    link_obj(make_beveled_box("D3_Gift2_Box", 0.38, 0.36, 0.26, pal["pine_mid"], pal["edge"], bevel_width=0.007), col, g2_h)
    _add_ribbon_bow("D3_Gift2", col, g2_h, 0.265, (0.38, 0.36, 0.26), pal["red"], pal)

    # Stacked top parcel
    top_box = make_beveled_box("D3_Gift3_Box", 0.24, 0.24, 0.18, pal["snow"], pal["edge"], bevel_width=0.006)
    link_obj(top_box, col, g2_h, loc=(0.0, 0.0, 0.265), rot=(0.0, 0.0, 0.42))
    link_obj(make_beveled_box("D3_Gift3_Rib", 0.255, 0.045, 0.19, pal["red"], pal["edge"], bevel_width=0.003), col, g2_h, loc=(0.0, 0.0, 0.265), rot=(0.0, 0.0, 0.42))

    # Petite festive fir tree standing behind the gift pile
    fir_h = create_empty("Hinge_Fold_GiftTree", col, parent=root, loc=(0.06, 0.28, 0.025))
    build_layered_origami_pine("D3_MiniFir", col, fir_h, 0.82, pal, with_lights=True)

    return col, root


def build_day4_snow_log_cabin():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day4_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day4", col)

    cabin_h = create_empty("Hinge_Fold_LogCabin", col, parent=root, loc=(-0.06, 0.0, 0.025))
    # Stone foundation plinth
    link_obj(make_beveled_box("D4_Plinth", 1.04, 0.84, 0.07, pal["stone"], pal["edge"], bevel_width=0.006), col, cabin_h)
    # Main log cabin core
    link_obj(make_beveled_box("D4_Walls", 0.92, 0.72, 0.48, pal["wood"], pal["edge"], bevel_width=0.007), col, cabin_h, loc=(0.0, 0.0, 0.07))

    # Layered horizontal log-beam ribs on front/back/sides
    for lz in (0.14, 0.26, 0.38, 0.49):
        link_obj(make_beveled_box(f"D4_LogFront_{lz:.2f}", 0.98, 0.76, 0.05, pal["wood_warm"], pal["edge"], bevel_width=0.006), col, cabin_h, loc=(0.0, 0.0, lz))

    # Front & back triangular gable walls
    gable_pts = [(-0.46, 0.0), (0.46, 0.0), (0.0, 0.38)]
    for gy, gname in [(-0.36, "D4_GableFront"), (0.36, "D4_GableBack")]:
        gb = create_extruded_card(gname, gable_pts, 0.036, pal["wood"], pal["edge"], bevel_width=0.003)
        stand_upright(gb)
        link_obj(gb, col, cabin_h, loc=(0.0, gy, 0.55))

    # Thick beveled snowy gable roof panels + crimson fascia trim
    for side, rz, lx in [("L", math.radians(-37), -0.28), ("R", math.radians(37), 0.28)]:
        roof = make_beveled_box(f"D4_Roof_{side}", 0.68, 0.92, 0.065, pal["snow"], pal["edge"], origin_bottom=False, bevel_width=0.008)
        link_obj(roof, col, cabin_h, loc=(lx, 0.0, 0.74), rot=(0.0, rz, 0.0))
        trim = make_beveled_box(f"D4_RoofTrim_{side}", 0.69, 0.94, 0.025, pal["red"], pal["edge"], origin_bottom=False, bevel_width=0.003)
        link_obj(trim, col, cabin_h, loc=(lx, 0.0, 0.705), rot=(0.0, rz, 0.0))

    # Ridge snow cap
    link_obj(make_beveled_box("D4_RidgeCap", 0.12, 0.94, 0.06, pal["snow"], pal["edge"], bevel_width=0.008), col, cabin_h, loc=(0.0, 0.0, 0.93))

    # Glowing front doorway + mullioned windows (cross frames over warm glowing glass)
    link_obj(make_beveled_box("D4_Lantern_Door", 0.20, 0.035, 0.30, pal["lantern_glow"], pal["wood"], bevel_width=0.004), col, cabin_h, loc=(0.0, -0.385, 0.09))
    link_obj(make_beveled_box("D4_DoorCanopy", 0.28, 0.14, 0.04, pal["snow"], pal["edge"], bevel_width=0.005), col, cabin_h, loc=(0.0, -0.43, 0.39))

    for wx, wname in [(-0.28, "D4_WinL"), (0.28, "D4_WinR")]:
        link_obj(make_beveled_box(f"{wname}_Lantern", 0.17, 0.035, 0.17, pal["lantern_glow"], pal["wood"], bevel_width=0.003), col, cabin_h, loc=(wx, -0.385, 0.24))
        # Cross window mullions
        link_obj(make_beveled_box(f"{wname}_MullV", 0.022, 0.045, 0.17, pal["wood"], pal["edge"], bevel_width=0.002), col, cabin_h, loc=(wx, -0.39, 0.24))
        link_obj(make_beveled_box(f"{wname}_MullH", 0.17, 0.045, 0.022, pal["wood"], pal["edge"], bevel_width=0.002), col, cabin_h, loc=(wx, -0.39, 0.315))

    # Side glowing mullioned windows
    for sx, sname in [(-0.495, "D4_SideWinL"), (0.495, "D4_SideWinR")]:
        link_obj(make_beveled_box(f"{sname}_Lantern", 0.035, 0.22, 0.18, pal["lantern_glow"], pal["wood"], bevel_width=0.003), col, cabin_h, loc=(sx, 0.0, 0.24))
        link_obj(make_beveled_box(f"{sname}_Mull", 0.045, 0.024, 0.18, pal["wood"], pal["edge"], bevel_width=0.002), col, cabin_h, loc=(sx, 0.0, 0.24))

    # Brick-red chimney + snow cap + Chimney_Top empty for paper smoke puffs
    chim_h = create_empty("Hinge_Fold_Chimney", col, parent=root, loc=(0.24, 0.16, 0.025))
    link_obj(make_beveled_box("D4_ChimneyShaft", 0.18, 0.18, 0.56, pal["red_dark"], pal["edge"], bevel_width=0.005), col, chim_h, loc=(0.0, 0.0, 0.56))
    link_obj(make_beveled_box("D4_ChimneySnow", 0.22, 0.22, 0.055, pal["snow"], pal["edge"], bevel_width=0.006), col, chim_h, loc=(0.0, 0.0, 1.12))
    create_empty("Chimney_Top", col, parent=chim_h, loc=(0.0, 0.0, 1.20))

    # Snowy front pine & porch lamp
    porch_h = create_empty("Hinge_Fold_PorchLamp", col, parent=root, loc=(0.56, -0.26, 0.025))
    link_obj(make_beveled_box("D4_LampPost", 0.055, 0.055, 0.44, pal["pine_dark"], pal["edge"], bevel_width=0.004), col, porch_h)
    link_obj(make_beveled_box("D4_Lantern_Porch", 0.11, 0.11, 0.12, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.006), col, porch_h, loc=(0.0, 0.0, 0.44))
    link_obj(make_beveled_box("D4_LampCap", 0.14, 0.14, 0.04, pal["snow"], pal["edge"], bevel_width=0.005), col, porch_h, loc=(0.0, 0.0, 0.56))

    return col, root


def _add_candy_cane(prefix, col, parent, loc, rot_z, height, pal):
    cane = create_empty(prefix, col, parent=parent, loc=loc, rot=(0.0, 0.0, rot_z))
    seg_h = height / 6.0
    for i in range(6):
        mat = pal["red"] if i % 2 == 0 else pal["snow"]
        link_obj(
            make_beveled_box(f"{prefix}_Stem_{i}", 0.065, 0.065, seg_h, mat, pal["edge"], bevel_width=0.004),
            col,
            cane,
            loc=(0.0, 0.0, i * seg_h),
        )
    # Hook arch at top
    link_obj(make_beveled_box(f"{prefix}_HookTop", 0.14, 0.065, 0.062, pal["red"], pal["edge"], bevel_width=0.004), col, cane, loc=(0.04, 0.0, height))
    link_obj(make_beveled_box(f"{prefix}_HookTip", 0.065, 0.065, 0.10, pal["snow"], pal["edge"], bevel_width=0.004), col, cane, loc=(0.11, 0.0, height - 0.08))
    return cane


def build_day5_gingerbread_bakery():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day5_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day5", col)

    # 1. Left-side tall Two-Story Gingerbread Clock Tower (distinct asymmetric silhouette!)
    tower_h = create_empty("Hinge_Fold_BakeryTower", col, parent=root, loc=(-0.24, 0.06, 0.025))
    link_obj(make_beveled_box("D5_TowerPlinth", 0.62, 0.64, 0.07, pal["wood"], pal["edge"], bevel_width=0.006), col, tower_h)
    link_obj(make_beveled_box("D5_TowerBody", 0.54, 0.56, 0.72, pal["ginger_gold"], pal["edge"], bevel_width=0.007), col, tower_h, loc=(0.0, 0.0, 0.07))

    # Royal icing mid-belt & corner pilasters on tower
    link_obj(make_beveled_box("D5_TowerIcingBelt", 0.58, 0.60, 0.055, pal["snow"], pal["edge"], bevel_width=0.005), col, tower_h, loc=(0.0, 0.0, 0.42))
    link_obj(make_beveled_box("D5_TowerIcingEave", 0.60, 0.62, 0.06, pal["snow"], pal["edge"], bevel_width=0.005), col, tower_h, loc=(0.0, 0.0, 0.76))
    for cx in (-0.26, 0.26):
        for cy in (-0.27, 0.27):
            link_obj(make_beveled_box(f"D5_TowerCol_{cx:.2f}_{cy:.2f}", 0.055, 0.055, 0.70, pal["snow"], pal["edge"], bevel_width=0.004), col, tower_h, loc=(cx, cy, 0.07))

    # Steep Crimson-Red Stepped Spire Roof (contrasts sharply with Day 4 white gable roof!)
    link_obj(make_beveled_box("D5_TowerRoof1", 0.54, 0.56, 0.14, pal["red"], pal["edge"], bevel_width=0.006), col, tower_h, loc=(0.0, 0.0, 0.82))
    link_obj(make_beveled_box("D5_TowerRoofTrim1", 0.48, 0.50, 0.045, pal["snow"], pal["edge"], bevel_width=0.004), col, tower_h, loc=(0.0, 0.0, 0.96))
    link_obj(make_beveled_box("D5_TowerRoof2", 0.38, 0.40, 0.16, pal["red_dark"], pal["edge"], bevel_width=0.006), col, tower_h, loc=(0.0, 0.0, 1.005))
    link_obj(make_beveled_box("D5_TowerRoof3", 0.22, 0.24, 0.13, pal["red"], pal["edge"], bevel_width=0.006), col, tower_h, loc=(0.0, 0.0, 1.165))

    # Large golden cookie-star finial atop the red spire
    star_pts = []
    for i in range(10):
        ang = math.radians(i * 36.0 + 90.0)
        rad = 0.12 if i % 2 == 0 else 0.055
        star_pts.append((math.cos(ang) * rad, math.sin(ang) * rad))
    finial = create_extruded_card("D5_TowerStar", star_pts, 0.036, pal["gold_foil"], pal["edge"], bevel_width=0.003)
    stand_upright(finial)
    link_obj(finial, col, tower_h, loc=(0.0, 0.0, 1.38))

    # Glowing arched bakery entrance + giant glowing circular sugar-cookie clock medallion
    link_obj(make_beveled_box("D5_Lantern_Door", 0.20, 0.038, 0.28, pal["lantern_glow"], pal["snow"], bevel_width=0.004), col, tower_h, loc=(0.0, -0.29, 0.09))
    link_obj(make_beveled_box("D5_DoorFrame", 0.26, 0.05, 0.045, pal["red"], pal["edge"], bevel_width=0.003), col, tower_h, loc=(0.0, -0.30, 0.36))
    link_obj(make_beveled_box("D5_ClockRim", 0.24, 0.045, 0.24, pal["gold_foil"], pal["edge"], bevel_width=0.006), col, tower_h, loc=(0.0, -0.295, 0.52))
    link_obj(make_beveled_box("D5_Lantern_Clock", 0.17, 0.052, 0.17, pal["lantern_glow"], pal["snow"], bevel_width=0.004), col, tower_h, loc=(0.0, -0.305, 0.555))

    # Tower side & back glowing windows
    link_obj(make_beveled_box("D5_TowerSideWin_Lantern", 0.036, 0.22, 0.22, pal["lantern_glow"], pal["snow"], bevel_width=0.003), col, tower_h, loc=(-0.28, 0.0, 0.50))

    # 2. Right-side lower Pastry Shop Wing with Red-White Striped Awning & Giant Cupcake Sign
    shop_h = create_empty("Hinge_Fold_PastryShop", col, parent=root, loc=(0.28, 0.08, 0.025))
    link_obj(make_beveled_box("D5_ShopPlinth", 0.56, 0.56, 0.07, pal["wood"], pal["edge"], bevel_width=0.005), col, shop_h)
    link_obj(make_beveled_box("D5_ShopBody", 0.52, 0.50, 0.38, pal["ginger_gold"], pal["edge"], bevel_width=0.006), col, shop_h, loc=(0.0, 0.0, 0.07))

    # Crimson & Mint flat-sloped pastry roof (no white gable!)
    link_obj(make_beveled_box("D5_ShopRoofBase", 0.58, 0.56, 0.055, pal["snow"], pal["edge"], bevel_width=0.005), col, shop_h, loc=(0.0, 0.0, 0.45))
    link_obj(make_beveled_box("D5_ShopRoofTop", 0.52, 0.50, 0.06, pal["mint_candy"], pal["edge"], bevel_width=0.006), col, shop_h, loc=(0.0, 0.0, 0.505))

    # Giant rooftop Frosting Cupcake sign (unmistakable bakery silhouette!)
    link_obj(make_beveled_box("D5_CupcakeBase", 0.24, 0.24, 0.12, pal["wood_warm"], pal["edge"], bevel_width=0.006), col, shop_h, loc=(0.02, 0.0, 0.565))
    link_obj(make_beveled_box("D5_CupcakeFrost1", 0.28, 0.28, 0.075, pal["snow"], pal["edge"], bevel_width=0.008), col, shop_h, loc=(0.02, 0.0, 0.685))
    link_obj(make_beveled_box("D5_CupcakeFrost2", 0.20, 0.20, 0.065, pal["snow"], pal["edge"], bevel_width=0.007), col, shop_h, loc=(0.02, 0.0, 0.76))
    link_obj(make_beveled_box("D5_CupcakeCherry", 0.085, 0.085, 0.085, pal["red"], pal["edge"], bevel_width=0.008), col, shop_h, loc=(0.02, 0.0, 0.825))

    # Wide 5-stripe Red & White Bakery Awning projecting over glowing display window
    link_obj(make_beveled_box("D5_Lantern_Display", 0.38, 0.036, 0.20, pal["lantern_glow"], pal["snow"], bevel_width=0.004), col, shop_h, loc=(0.0, -0.26, 0.14))
    link_obj(make_beveled_box("D5_DisplayMull", 0.026, 0.045, 0.20, pal["snow"], pal["edge"], bevel_width=0.002), col, shop_h, loc=(0.0, -0.265, 0.14))
    for s_i in range(5):
        sx = -0.20 + s_i * 0.10
        mat_aw = pal["red"] if s_i % 2 == 0 else pal["snow"]
        link_obj(make_beveled_box(f"D5_Awning_{s_i}", 0.102, 0.24, 0.045, mat_aw, pal["edge"], origin_bottom=False, bevel_width=0.004), col, shop_h, loc=(sx, -0.34, 0.37), rot=(math.radians(18), 0.0, 0.0))

    # 3. Tall Bakery Chimney with Chimney_Top anchor for warm steam puffs
    chim_h = create_empty("Hinge_Fold_Chimney", col, parent=root, loc=(-0.14, 0.20, 0.025))
    link_obj(make_beveled_box("D5_ChimneyShaft", 0.16, 0.16, 0.56, pal["red_dark"], pal["edge"], bevel_width=0.005), col, chim_h, loc=(0.0, 0.0, 0.72))
    link_obj(make_beveled_box("D5_ChimneyIcing", 0.20, 0.20, 0.055, pal["snow"], pal["edge"], bevel_width=0.005), col, chim_h, loc=(0.0, 0.0, 1.28))
    create_empty("Chimney_Top", col, parent=chim_h, loc=(0.0, 0.0, 1.35))

    # 4. Giant Red & White Hooked Candy Canes + Lollipops + Cookie Greeter in Foreground
    canes_h = create_empty("Hinge_Fold_CandyProps", col, parent=root, loc=(0.0, 0.0, 0.025))
    _add_candy_cane("D5_BigCaneL", col, canes_h, (-0.64, -0.24, 0.0), 0.16, 0.68, pal)
    _add_candy_cane("D5_BigCaneR", col, canes_h, (0.64, -0.22, 0.0), math.pi - 0.18, 0.64, pal)

    # Mint & Red oversized lollipops
    for lx, ly, lmat, lname in [(-0.54, -0.46, pal["mint_candy"], "L"), (0.50, -0.46, pal["red"], "R")]:
        link_obj(make_beveled_box(f"D5_LolliStick_{lname}", 0.032, 0.032, 0.28, pal["snow"], pal["edge"], bevel_width=0.003), col, canes_h, loc=(lx, ly, 0.0))
        link_obj(make_beveled_box(f"D5_LolliHead_{lname}", 0.16, 0.045, 0.16, lmat, pal["snow"], bevel_width=0.012), col, canes_h, loc=(lx, ly, 0.26))
        link_obj(make_beveled_box(f"D5_LolliCore_{lname}", 0.075, 0.055, 0.075, pal["snow"], pal["edge"], bevel_width=0.006), col, canes_h, loc=(lx, ly, 0.30))

    # Oversized Gingerbread Cookie Greeter standing at front center-right
    greeter_h = create_empty("Hinge_Fold_CookieGreeter", col, parent=root, loc=(0.12, -0.44, 0.025), rot=(0.0, 0.0, -0.18))
    link_obj(make_beveled_box("D5_CookieBase", 0.28, 0.20, 0.035, pal["snow"], pal["edge"], bevel_width=0.004), col, greeter_h)
    link_obj(make_beveled_box("D5_CookieLegs", 0.15, 0.06, 0.14, pal["ginger_gold"], pal["edge"], bevel_width=0.004), col, greeter_h, loc=(0.0, 0.0, 0.035))
    link_obj(make_beveled_box("D5_CookieTorso", 0.26, 0.06, 0.18, pal["ginger_gold"], pal["edge"], bevel_width=0.005), col, greeter_h, loc=(0.0, 0.0, 0.16))
    link_obj(make_beveled_box("D5_CookieHead", 0.17, 0.06, 0.16, pal["ginger_gold"], pal["edge"], bevel_width=0.006), col, greeter_h, loc=(0.0, 0.0, 0.33))
    link_obj(make_beveled_box("D5_CookieBowtie", 0.09, 0.07, 0.042, pal["red"], pal["edge"], bevel_width=0.003), col, greeter_h, loc=(0.0, 0.0, 0.30))
    link_obj(make_beveled_box("D5_CookieBtn", 0.04, 0.07, 0.04, pal["mint_candy"], pal["edge"], bevel_width=0.002), col, greeter_h, loc=(0.0, 0.0, 0.21))

    return col, root


def build_day6_skating_pond():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day6_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day6", col)

    # 1. Shimmering Ice Skating Pond & Snowy Rink Rim (open, low-profile terrain)
    pond_h = create_empty("Hinge_Fold_PondBase", col, parent=root, loc=(0.0, -0.02, 0.025))

    # Outer sculpted snow bank
    build_snow_mound_plate("D6_SnowRim", col, pond_h, (0.0, 0.0, 0.0), 0.76, 0.70, 0.042, pal)

    # Smooth 16-sided frozen cardstock ice rink
    ice_pts = []
    segs = 16
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        ice_pts.append((math.cos(a) * 0.64, math.sin(a) * 0.58))
    ice_plate = create_extruded_card("D6_IceSurface", ice_pts, 0.032, pal["ice_pond"], pal["ice_deep"], ao_bottom=0.88, ao_top=1.0, bevel_width=0.004)
    for v in ice_plate.data.vertices:
        v.co.z += 0.016
    ice_plate.data.update()
    link_obj(ice_plate, col, pond_h, loc=(0.0, 0.0, 0.028))

    # Center frost star medallion & low perimeter guardrails (side/back)
    star_pts = []
    for i in range(12):
        ang = math.radians(i * 30.0)
        rad = 0.17 if i % 2 == 0 else 0.075
        star_pts.append((math.cos(ang) * rad, math.sin(ang) * rad))
    ice_star = create_extruded_card("D6_IceCenterStar", star_pts, 0.012, pal["snow"], pal["ice_deep"], bevel_width=0.002)
    for v in ice_star.data.vertices:
        v.co.z += 0.006
    ice_star.data.update()
    link_obj(ice_star, col, pond_h, loc=(0.0, 0.0, 0.056))

    for rx, ry, rz, rname in [(-0.62, 0.08, math.radians(82), "L"), (0.62, 0.08, math.radians(-82), "R")]:
        link_obj(make_beveled_box(f"D6_RailPost1_{rname}", 0.042, 0.042, 0.14, pal["wood"], pal["edge"], bevel_width=0.003), col, pond_h, loc=(rx, ry - 0.18, 0.04))
        link_obj(make_beveled_box(f"D6_RailPost2_{rname}", 0.042, 0.042, 0.14, pal["wood"], pal["edge"], bevel_width=0.003), col, pond_h, loc=(rx, ry + 0.18, 0.04))
        link_obj(make_beveled_box(f"D6_RailBar_{rname}", 0.42, 0.036, 0.032, pal["wood_warm"], pal["edge"], bevel_width=0.003), col, pond_h, loc=(rx, ry, 0.14), rot=(0.0, 0.0, rz))

    # 2. Openwork Holly Wreath Archway at back of rink (frames Day 1 pine behind it!)
    arch_h = create_empty("Hinge_Fold_HollyArch", col, parent=root, loc=(0.0, 0.34, 0.025))
    for sx, sname in [(-0.46, "L"), (0.46, "R")]:
        link_obj(make_beveled_box(f"D6_ArchPost_{sname}", 0.085, 0.085, 0.66, pal["wood"], pal["edge"], bevel_width=0.005), col, arch_h, loc=(sx, 0.0, 0.0))
        link_obj(make_beveled_box(f"D6_ArchSnow_{sname}", 0.105, 0.105, 0.045, pal["snow"], pal["edge"], bevel_width=0.004), col, arch_h, loc=(sx, 0.0, 0.0))
        bx = sx + (0.09 if sx < 0 else -0.09)
        link_obj(make_beveled_box(f"D6_LanternArm_{sname}", 0.11, 0.03, 0.03, pal["wood_warm"], pal["edge"], bevel_width=0.002), col, arch_h, loc=(sx + (0.045 if sx < 0 else -0.045), 0.0, 0.56))
        link_obj(make_beveled_box(f"D6_Lantern_Arch{sname}", 0.09, 0.09, 0.11, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, arch_h, loc=(bx, 0.0, 0.43))
        link_obj(make_beveled_box(f"D6_LanternCap_{sname}", 0.11, 0.11, 0.032, pal["red"], pal["edge"], bevel_width=0.004), col, arch_h, loc=(bx, 0.0, 0.54))

    arch_steps = 11
    for i in range(arch_steps):
        t = i / (arch_steps - 1)
        ang = math.pi * (1.0 - t)
        ax = math.cos(ang) * 0.46
        az = 0.62 + math.sin(ang) * 0.42
        tilt = (t - 0.5) * math.pi * 0.82
        mat_leaf = [pal["pine_dark"], pal["pine_mid"], pal["pine_light"]][i % 3]
        link_obj(make_beveled_box(f"D6_HollyLeaf_{i}", 0.135, 0.115, 0.075, mat_leaf, pal["edge"], origin_bottom=False, bevel_width=0.006), col, arch_h, loc=(ax, 0.0, az), rot=(0.0, tilt, 0.0))
        if i % 2 == 1:
            link_obj(make_beveled_box(f"D6_HollyBerry_{i}", 0.055, 0.055, 0.055, pal["red"], pal["edge"], origin_bottom=False, bevel_width=0.006), col, arch_h, loc=(ax, -0.065, az + 0.01))

    _add_ribbon_bow("D6_ArchBow", col, arch_h, 1.07, (0.14, 0.14, 0.08), pal["red"], pal)
    link_obj(make_beveled_box("D6_ArchBell", 0.09, 0.09, 0.10, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.006), col, arch_h, loc=(0.0, -0.03, 0.94))
    create_empty("Arch_Top", col, parent=arch_h, loc=(0.0, 0.0, 1.06))

    # 3. Twirling Origami Ice Skater (Skater_Pivot animated continuously in AdventTileManager)
    skater_h = create_empty("Hinge_Fold_SkaterOrbit", col, parent=root, loc=(0.0, -0.02, 0.088))
    pivot = create_empty("Skater_Pivot", col, parent=skater_h, loc=(0.0, 0.0, 0.0))
    skater = create_empty("D6_SkaterBody", col, parent=pivot, loc=(0.31, 0.0, 0.0))

    for lx, sname in [(-0.035, "L"), (0.035, "R")]:
        link_obj(make_beveled_box(f"D6_Skate_{sname}", 0.028, 0.10, 0.024, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, skater, loc=(lx, 0.0, 0.0))
        link_obj(make_beveled_box(f"D6_Leg_{sname}", 0.032, 0.032, 0.085, pal["snow_cool"], pal["edge"], bevel_width=0.003), col, skater, loc=(lx, 0.0, 0.024))

    skirt_pts = [(-0.11, 0.0), (0.11, 0.0), (0.055, 0.13), (-0.055, 0.13)]
    skirt = create_extruded_card("D6_SkaterSkirt", skirt_pts, 0.09, pal["red"], pal["edge"], bevel_width=0.004)
    stand_upright(skirt)
    link_obj(skirt, col, skater, loc=(0.0, 0.0, 0.10))

    link_obj(make_beveled_box("D6_SkaterTorso", 0.11, 0.08, 0.12, pal["snow"], pal["edge"], bevel_width=0.005), col, skater, loc=(0.0, 0.0, 0.22))
    link_obj(make_beveled_box("D6_SkaterArmL", 0.10, 0.035, 0.035, pal["snow"], pal["edge"], bevel_width=0.003), col, skater, loc=(-0.09, 0.01, 0.30), rot=(0.0, math.radians(-18), 0.0))
    link_obj(make_beveled_box("D6_SkaterArmR", 0.10, 0.035, 0.035, pal["snow"], pal["edge"], bevel_width=0.003), col, skater, loc=(0.09, -0.01, 0.31), rot=(0.0, math.radians(20), 0.0))
    link_obj(make_beveled_box("D6_SkaterScarf", 0.125, 0.095, 0.032, pal["mint_candy"], pal["edge"], bevel_width=0.003), col, skater, loc=(0.0, 0.0, 0.335))
    link_obj(make_beveled_box("D6_SkaterScarfTail", 0.04, 0.11, 0.024, pal["mint_candy"], pal["edge"], bevel_width=0.002), col, skater, loc=(0.03, -0.07, 0.31), rot=(math.radians(28), 0.0, 0.0))
    link_obj(make_beveled_box("D6_SkaterHead", 0.095, 0.095, 0.095, pal["edge"], pal["snow"], bevel_width=0.008), col, skater, loc=(0.0, 0.0, 0.365))
    link_obj(make_beveled_box("D6_SkaterHatTrim", 0.11, 0.11, 0.032, pal["snow"], pal["edge"], bevel_width=0.004), col, skater, loc=(0.0, 0.0, 0.455))
    link_obj(make_beveled_box("D6_SkaterHatTop", 0.075, 0.075, 0.075, pal["red"], pal["edge"], bevel_width=0.006), col, skater, loc=(0.0, 0.0, 0.485))

    # 4. Cozy Wooden Bench & Warm Lantern Post at front-left + Ice Signpost at front-right
    bench_h = create_empty("Hinge_Fold_RinkBench", col, parent=root, loc=(-0.58, -0.38, 0.025), rot=(0.0, 0.0, 0.42))
    link_obj(make_beveled_box("D6_BenchSeat", 0.30, 0.13, 0.035, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(0.0, 0.0, 0.09))
    link_obj(make_beveled_box("D6_BenchLegL", 0.045, 0.11, 0.09, pal["wood"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(-0.10, 0.0, 0.0))
    link_obj(make_beveled_box("D6_BenchLegR", 0.045, 0.11, 0.09, pal["wood"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(0.10, 0.0, 0.0))
    link_obj(make_beveled_box("D6_BenchLampPost", 0.048, 0.048, 0.36, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(-0.16, 0.12, 0.0))
    link_obj(make_beveled_box("D6_Lantern_Bench", 0.095, 0.095, 0.105, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, bench_h, loc=(-0.16, 0.12, 0.36))
    link_obj(make_beveled_box("D6_BenchLampCap", 0.125, 0.125, 0.035, pal["snow"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(-0.16, 0.12, 0.465))

    sign_h = create_empty("Hinge_Fold_IceSign", col, parent=root, loc=(0.56, -0.38, 0.025), rot=(0.0, 0.0, -0.38))
    link_obj(make_beveled_box("D6_SignPost", 0.05, 0.05, 0.32, pal["wood"], pal["edge"], bevel_width=0.003), col, sign_h)
    link_obj(make_beveled_box("D6_SignBoard", 0.24, 0.036, 0.15, pal["ice_deep"], pal["snow"], bevel_width=0.004), col, sign_h, loc=(0.0, 0.0, 0.24))
    link_obj(make_beveled_box("D6_SignStar", 0.075, 0.048, 0.075, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, sign_h, loc=(0.0, -0.005, 0.315), rot=(0.0, math.radians(45), 0.0))

    return col, root


def build_day7_christmas_carousel():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day7_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day7", col)

    # 1. Octagonal Carousel Platform, Steps & Side Ticket Lantern
    base_h = create_empty("Hinge_Fold_CarouselBase", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D7_SnowRim", col, base_h, (0.0, 0.0, 0.0), 0.76, 0.74, 0.036, pal)

    oct_outer = [(math.cos(i * math.pi / 4.0) * 0.66, math.sin(i * math.pi / 4.0) * 0.66) for i in range(8)]
    plinth = create_extruded_card("D7_RedSkirt", oct_outer, 0.065, pal["red"], pal["edge"], bevel_width=0.005)
    for v in plinth.data.vertices:
        v.co.z += 0.0325
    plinth.data.update()
    link_obj(plinth, col, base_h, loc=(0.0, 0.0, 0.032))

    oct_deck = [(math.cos(i * math.pi / 4.0) * 0.60, math.sin(i * math.pi / 4.0) * 0.60) for i in range(8)]
    deck = create_extruded_card("D7_CreamDeck", oct_deck, 0.045, pal["snow"], pal["gold_foil"], bevel_width=0.004)
    for v in deck.data.vertices:
        v.co.z += 0.0225
    deck.data.update()
    link_obj(deck, col, base_h, loc=(0.0, 0.0, 0.095))

    # Front steps
    link_obj(make_beveled_box("D7_Step1", 0.34, 0.14, 0.042, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, base_h, loc=(0.0, -0.66, 0.025))
    link_obj(make_beveled_box("D7_Step2", 0.28, 0.11, 0.042, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, base_h, loc=(0.0, -0.61, 0.066))

    # Ticket lantern kiosk (front-left) & music-box plaque (front-right)
    kiosk_h = create_empty("Hinge_Fold_TicketLantern", col, parent=root, loc=(-0.64, -0.44, 0.025), rot=(0.0, 0.0, 0.35))
    link_obj(make_beveled_box("D7_LampPost", 0.055, 0.055, 0.42, pal["pine_dark"], pal["edge"], bevel_width=0.004), col, kiosk_h)
    link_obj(make_beveled_box("D7_Lantern_Booth", 0.11, 0.11, 0.12, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.006), col, kiosk_h, loc=(0.0, 0.0, 0.42))
    link_obj(make_beveled_box("D7_LampCap", 0.14, 0.14, 0.04, pal["red"], pal["edge"], bevel_width=0.005), col, kiosk_h, loc=(0.0, 0.0, 0.54))

    sign_h = create_empty("Hinge_Fold_TicketSign", col, parent=root, loc=(0.60, -0.42, 0.025), rot=(0.0, 0.0, -0.32))
    link_obj(make_beveled_box("D7_SignPost", 0.048, 0.048, 0.30, pal["wood"], pal["edge"], bevel_width=0.003), col, sign_h)
    link_obj(make_beveled_box("D7_SignBoard", 0.24, 0.036, 0.15, pal["red"], pal["gold_foil"], bevel_width=0.004), col, sign_h, loc=(0.0, 0.0, 0.23))
    link_obj(make_beveled_box("D7_SignStar", 0.075, 0.048, 0.075, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, sign_h, loc=(0.0, -0.005, 0.305), rot=(0.0, math.radians(45), 0.0))

    # 2. Spinning Carousel Rotor (center hub, 4 steeds, striped canopy & star finial)
    rotor_h = create_empty("Hinge_Fold_CarouselRotor", col, parent=root, loc=(0.0, 0.0, 0.165))
    pivot = create_empty("Carousel_Pivot", col, parent=rotor_h, loc=(0.0, 0.0, 0.0))

    # Central fluted hub + warm glowing core ring
    link_obj(make_beveled_box("D7_HubBase", 0.20, 0.20, 0.14, pal["red"], pal["edge"], bevel_width=0.005), col, pivot)
    link_obj(make_beveled_box("D7_HubShaft", 0.14, 0.14, 0.62, pal["gold_foil"], pal["edge"], bevel_width=0.006), col, pivot, loc=(0.0, 0.0, 0.14))
    link_obj(make_beveled_box("D7_Lantern_Hub", 0.18, 0.18, 0.16, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, pivot, loc=(0.0, 0.0, 0.38))

    # 4 Golden brass poles + 4 Origami Steeds (Carousel_Steed_0..3) bobbing in AdventTileManager
    steed_mats = [pal["red"], pal["snow"], pal["mint_candy"], pal["ginger_gold"]]
    saddle_mats = [pal["gold_foil"], pal["red"], pal["gold_foil"], pal["red"]]
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.radians(22.5)
        px = math.cos(ang) * 0.41
        py = math.sin(ang) * 0.41
        link_obj(make_beveled_box(f"D7_Pole_{i}", 0.030, 0.030, 0.68, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, pivot, loc=(px, py, 0.0))

        steed = create_empty(f"Carousel_Steed_{i}", col, parent=pivot, loc=(px, py, 0.19), rot=(0.0, 0.0, ang + math.pi * 0.5))
        s_mat = steed_mats[i]
        sad_mat = saddle_mats[i]
        # Origami steed: faceted body, saddle, upright neck, snout, ears & flared tail
        link_obj(make_beveled_box(f"D7_SteedBody_{i}", 0.085, 0.20, 0.088, s_mat, pal["edge"], bevel_width=0.005), col, steed)
        link_obj(make_beveled_box(f"D7_SteedSaddle_{i}", 0.098, 0.075, 0.032, sad_mat, pal["edge"], bevel_width=0.003), col, steed, loc=(0.0, 0.0, 0.072))
        link_obj(make_beveled_box(f"D7_SteedNeck_{i}", 0.062, 0.065, 0.11, s_mat, pal["edge"], bevel_width=0.004), col, steed, loc=(0.0, 0.075, 0.065), rot=(math.radians(-18), 0.0, 0.0))
        link_obj(make_beveled_box(f"D7_SteedHead_{i}", 0.060, 0.105, 0.055, s_mat, pal["edge"], bevel_width=0.004), col, steed, loc=(0.0, 0.11, 0.155), rot=(math.radians(16), 0.0, 0.0))
        link_obj(make_beveled_box(f"D7_SteedEar_{i}", 0.048, 0.025, 0.042, sad_mat, pal["edge"], bevel_width=0.002), col, steed, loc=(0.0, 0.088, 0.205))
        link_obj(make_beveled_box(f"D7_SteedTail_{i}", 0.040, 0.075, 0.045, sad_mat, pal["edge"], bevel_width=0.003), col, steed, loc=(0.0, -0.115, 0.048), rot=(math.radians(28), 0.0, 0.0))

    # 8-panel Red & White Striped Conical Canopy Roof
    wedge_pts = [(-0.255, 0.0), (0.255, 0.0), (0.055, 0.62), (-0.055, 0.62)]
    for k in range(8):
        ang = k * (math.pi / 4.0)
        wx = math.cos(ang) * 0.62
        wy = math.sin(ang) * 0.62
        mat_w = pal["red"] if k % 2 == 0 else pal["snow"]
        wedge = create_extruded_card(f"D7_CanopyPanel_{k}", wedge_pts, 0.026, mat_w, pal["edge"], bevel_width=0.003)
        link_obj(wedge, col, pivot, loc=(wx, wy, 0.68), rot=(math.radians(32), 0.0, ang + math.pi * 0.5))

        # Golden scalloped valence trim + under-eave glowing mini lantern
        link_obj(make_beveled_box(f"D7_Valence_{k}", 0.45, 0.036, 0.068, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, pivot, loc=(math.cos(ang) * 0.57, math.sin(ang) * 0.57, 0.615), rot=(0.0, 0.0, ang + math.pi * 0.5))
        if k % 2 == 0:
            link_obj(make_beveled_box(f"D7_Lantern_Eave_{k}", 0.065, 0.065, 0.065, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, pivot, loc=(math.cos(ang) * 0.50, math.sin(ang) * 0.50, 0.595))

    # Top golden crown & origami star finial + Carousel_Top emitter anchor
    link_obj(make_beveled_box("D7_CrownCap", 0.22, 0.22, 0.075, pal["gold_foil"], pal["edge"], bevel_width=0.006), col, pivot, loc=(0.0, 0.0, 0.99))
    star_pts = []
    for i in range(10):
        a = math.radians(i * 36.0 + 90.0)
        r = 0.13 if i % 2 == 0 else 0.055
        star_pts.append((math.cos(a) * r, math.sin(a) * r))
    finial = create_extruded_card("D7_CrownStar", star_pts, 0.036, pal["gold_foil"], pal["edge"], bevel_width=0.003)
    stand_upright(finial)
    link_obj(finial, col, pivot, loc=(0.0, 0.0, 1.18))
    create_empty("Carousel_Top", col, parent=rotor_h, loc=(0.0, 0.0, 1.14))

    return col, root


def build_day8_nutcracker_drum():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day8_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day8", col)

    # 1. Toy Drum Bandstand Base, Flanking Snare Drums & Sentry Lanterns
    stage_h = create_empty("Hinge_Fold_DrumStage", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D8_SnowRim", col, stage_h, (0.0, 0.0, 0.0), 0.76, 0.74, 0.036, pal)

    oct_drum = [(math.cos(i * math.pi / 4.0) * 0.54, math.sin(i * math.pi / 4.0) * 0.54) for i in range(8)]
    oct_rim = [(math.cos(i * math.pi / 4.0) * 0.58, math.sin(i * math.pi / 4.0) * 0.58) for i in range(8)]

    bot_rim = create_extruded_card("D8_DrumRimBot", oct_rim, 0.036, pal["gold_foil"], pal["edge"], bevel_width=0.004)
    for v in bot_rim.data.vertices:
        v.co.z += 0.018
    bot_rim.data.update()
    link_obj(bot_rim, col, stage_h, loc=(0.0, 0.0, 0.032))

    shell = create_extruded_card("D8_DrumShell", oct_drum, 0.20, pal["red"], pal["edge"], bevel_width=0.005)
    for v in shell.data.vertices:
        v.co.z += 0.10
    shell.data.update()
    link_obj(shell, col, stage_h, loc=(0.0, 0.0, 0.068))

    top_head = create_extruded_card("D8_DrumHead", oct_rim, 0.038, pal["snow"], pal["gold_foil"], bevel_width=0.004)
    for v in top_head.data.vertices:
        v.co.z += 0.019
    top_head.data.update()
    link_obj(top_head, col, stage_h, loc=(0.0, 0.0, 0.268))

    # Diagonal golden drum-rope struts around shell
    for k in range(8):
        ang = k * (math.pi / 4.0)
        cx = math.cos(ang) * 0.525
        cy = math.sin(ang) * 0.525
        tilt = math.radians(22) if k % 2 == 0 else math.radians(-22)
        link_obj(make_beveled_box(f"D8_DrumCord_{k}", 0.028, 0.028, 0.21, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, stage_h, loc=(cx, cy, 0.068), rot=(0.0, tilt, ang))

    # Front step & flanking mini snare drums + sentry lantern posts
    link_obj(make_beveled_box("D8_FrontStep", 0.34, 0.16, 0.045, pal["royal_blue"], pal["gold_foil"], bevel_width=0.004), col, stage_h, loc=(0.0, -0.60, 0.025))
    for sx, smat, sname in [(-0.54, pal["royal_blue"], "L"), (0.54, pal["red"], "R")]:
        link_obj(make_beveled_box(f"D8_SideDrum_{sname}", 0.20, 0.20, 0.14, smat, pal["gold_foil"], bevel_width=0.005), col, stage_h, loc=(sx, -0.34, 0.03))
        link_obj(make_beveled_box(f"D8_SideDrumTop_{sname}", 0.22, 0.22, 0.025, pal["snow"], pal["gold_foil"], bevel_width=0.003), col, stage_h, loc=(sx, -0.34, 0.17))

    for lx, lname in [(-0.58, "L"), (0.58, "R")]:
        link_obj(make_beveled_box(f"D8_Post_{lname}", 0.052, 0.052, 0.40, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, stage_h, loc=(lx, -0.02, 0.03))
        link_obj(make_beveled_box(f"D8_Lantern_Sentry{lname}", 0.10, 0.10, 0.11, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, stage_h, loc=(lx, -0.02, 0.43))
        link_obj(make_beveled_box(f"D8_PostCap_{lname}", 0.13, 0.13, 0.038, pal["red"], pal["edge"], bevel_width=0.004), col, stage_h, loc=(lx, -0.02, 0.54))

    # 2. Origami Nutcracker Soldier (Nutcracker_Pivot + Arm_L/R animated in AdventTileManager)
    nut_h = create_empty("Hinge_Fold_Nutcracker", col, parent=root, loc=(0.0, 0.0, 0.33))
    pivot = create_empty("Nutcracker_Pivot", col, parent=nut_h, loc=(0.0, 0.0, 0.0))

    # Tall charcoal boots, gold cuffs & royal-blue trousers
    for bx, bname in [(-0.088, "L"), (0.088, "R")]:
        link_obj(make_beveled_box(f"D8_BootFoot_{bname}", 0.105, 0.16, 0.055, pal["charcoal"], pal["edge"], bevel_width=0.004), col, pivot, loc=(bx, -0.025, 0.0))
        link_obj(make_beveled_box(f"D8_BootShaft_{bname}", 0.095, 0.10, 0.13, pal["charcoal"], pal["edge"], bevel_width=0.004), col, pivot, loc=(bx, 0.0, 0.055))
        link_obj(make_beveled_box(f"D8_BootTrim_{bname}", 0.105, 0.11, 0.028, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, pivot, loc=(bx, 0.0, 0.17))
        link_obj(make_beveled_box(f"D8_Leg_{bname}", 0.088, 0.092, 0.10, pal["royal_blue"], pal["edge"], bevel_width=0.003), col, pivot, loc=(bx, 0.0, 0.195))

    # Crimson military coat + royal-blue chest placket + gold belt & epaulettes
    link_obj(make_beveled_box("D8_CoatSkirt", 0.31, 0.21, 0.11, pal["red_dark"], pal["edge"], bevel_width=0.005), col, pivot, loc=(0.0, 0.0, 0.28))
    link_obj(make_beveled_box("D8_CoatTorso", 0.29, 0.20, 0.25, pal["red"], pal["edge"], bevel_width=0.006), col, pivot, loc=(0.0, 0.0, 0.38))
    link_obj(make_beveled_box("D8_ChestPlacket", 0.15, 0.036, 0.21, pal["royal_blue"], pal["gold_foil"], bevel_width=0.003), col, pivot, loc=(0.0, -0.095, 0.40))
    link_obj(make_beveled_box("D8_GoldBelt", 0.31, 0.22, 0.042, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, pivot, loc=(0.0, 0.0, 0.375))
    for bz in (0.45, 0.51, 0.57):
        link_obj(make_beveled_box(f"D8_Button_{bz:.2f}", 0.034, 0.026, 0.028, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, pivot, loc=(0.0, -0.112, bz))

    for ex, ename in [(-0.185, "L"), (0.185, "R")]:
        link_obj(make_beveled_box(f"D8_Epaulette_{ename}", 0.11, 0.13, 0.042, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, pivot, loc=(ex, 0.0, 0.595))

    # Articulated Drumming Arms + Drumsticks
    for ax, aname in [(-0.185, "L"), (0.185, "R")]:
        arm = create_empty(f"Nutcracker_Arm_{aname}", col, parent=pivot, loc=(ax, 0.0, 0.555))
        link_obj(make_beveled_box(f"D8_Sleeve_{aname}", 0.078, 0.19, 0.082, pal["red"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, arm, loc=(0.0, -0.075, -0.03), rot=(math.radians(22), 0.0, 0.0))
        link_obj(make_beveled_box(f"D8_Cuff_{aname}", 0.086, 0.045, 0.09, pal["snow"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, arm, loc=(0.0, -0.165, -0.065), rot=(math.radians(22), 0.0, 0.0))
        link_obj(make_beveled_box(f"D8_Stick_{aname}", 0.026, 0.22, 0.026, pal["wood_warm"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, arm, loc=(0.0, -0.24, -0.095), rot=(math.radians(22), 0.0, 0.0))
        link_obj(make_beveled_box(f"D8_StickTip_{aname}", 0.042, 0.042, 0.042, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, arm, loc=(0.0, -0.34, -0.135))

    # Head, Mustache, Beard & Tall Charcoal Shako Hat
    link_obj(make_beveled_box("D8_Collar", 0.18, 0.16, 0.04, pal["snow"], pal["edge"], bevel_width=0.003), col, pivot, loc=(0.0, 0.0, 0.62))
    link_obj(make_beveled_box("D8_Head", 0.21, 0.19, 0.20, pal["edge"], pal["snow"], bevel_width=0.006), col, pivot, loc=(0.0, 0.0, 0.65))
    link_obj(make_beveled_box("D8_Nose", 0.038, 0.055, 0.052, pal["wood_warm"], pal["edge"], bevel_width=0.003), col, pivot, loc=(0.0, -0.105, 0.73))
    for ex, ename in [(-0.052, "L"), (0.052, "R")]:
        link_obj(make_beveled_box(f"D8_Eye_{ename}", 0.028, 0.024, 0.028, pal["charcoal"], pal["edge"], bevel_width=0.002), col, pivot, loc=(ex, -0.095, 0.765))
        link_obj(make_beveled_box(f"D8_Cheek_{ename}", 0.036, 0.022, 0.028, pal["red"], pal["edge"], bevel_width=0.002), col, pivot, loc=(ex * 1.25, -0.095, 0.725))

    link_obj(make_beveled_box("D8_Mustache", 0.26, 0.048, 0.048, pal["snow"], pal["edge"], bevel_width=0.004), col, pivot, loc=(0.0, -0.108, 0.695))
    link_obj(make_beveled_box("D8_Beard", 0.15, 0.045, 0.13, pal["snow"], pal["edge"], bevel_width=0.004), col, pivot, loc=(0.0, -0.102, 0.585))

    # Tall Charcoal Shako Hat + Crimson Band + Golden Star Emblem + Top Plume
    link_obj(make_beveled_box("D8_HatBrim", 0.25, 0.24, 0.032, pal["charcoal"], pal["edge"], bevel_width=0.004), col, pivot, loc=(0.0, -0.02, 0.84))
    link_obj(make_beveled_box("D8_HatBand", 0.24, 0.21, 0.052, pal["red"], pal["edge"], bevel_width=0.004), col, pivot, loc=(0.0, 0.0, 0.865))
    link_obj(make_beveled_box("D8_HatCrown", 0.23, 0.20, 0.22, pal["charcoal"], pal["edge"], bevel_width=0.006), col, pivot, loc=(0.0, 0.0, 0.91))
    link_obj(make_beveled_box("D8_HatBadge", 0.075, 0.035, 0.075, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, pivot, loc=(0.0, -0.105, 1.00), rot=(0.0, math.radians(45), 0.0))
    link_obj(make_beveled_box("D8_HatPlume", 0.085, 0.085, 0.09, pal["snow"], pal["gold_foil"], bevel_width=0.008), col, pivot, loc=(0.0, 0.0, 1.125))

    create_empty("Nutcracker_Top", col, parent=nut_h, loc=(0.0, 0.0, 1.22))

    return col, root


def build_day9_reindeer_sleigh():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day9_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day9", col)

    yaw = math.radians(22.0)

    # 1. Snow Drift Trail, North Pole Postbox & Glowing Path Lantern
    road_h = create_empty("Hinge_Fold_SleighRoad", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D9_SnowDrift", col, road_h, (0.0, 0.0, 0.0), 0.76, 0.68, 0.036, pal)

    # Ski tracks in cool snow along sleigh heading
    for ty in (-0.15, 0.15):
        track = make_beveled_box(f"D9_Track_{ty:.2f}", 1.10, 0.045, 0.012, pal["snow_cool"], pal["edge"], bevel_width=0.002)
        link_obj(track, col, road_h, loc=(0.0, ty, 0.032), rot=(0.0, 0.0, yaw))

    # North Pole red postbox at back-right
    post_h = create_empty("Hinge_Fold_Postbox", col, parent=root, loc=(0.56, 0.34, 0.025), rot=(0.0, 0.0, -0.25))
    link_obj(make_beveled_box("D9_PostStand", 0.06, 0.06, 0.18, pal["wood"], pal["edge"], bevel_width=0.003), col, post_h)
    link_obj(make_beveled_box("D9_PostBody", 0.16, 0.14, 0.22, pal["red"], pal["edge"], bevel_width=0.005), col, post_h, loc=(0.0, 0.0, 0.18))
    link_obj(make_beveled_box("D9_PostSnow", 0.18, 0.16, 0.042, pal["snow"], pal["edge"], bevel_width=0.005), col, post_h, loc=(0.0, 0.0, 0.40))
    link_obj(make_beveled_box("D9_PostSlot", 0.11, 0.028, 0.032, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, post_h, loc=(0.0, -0.075, 0.31))

    # Warm glowing snowy path lantern at back-left
    lamp_h = create_empty("Hinge_Fold_PathLantern", col, parent=root, loc=(-0.56, 0.32, 0.025))
    link_obj(make_beveled_box("D9_LampPost", 0.052, 0.052, 0.38, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, lamp_h)
    link_obj(make_beveled_box("D9_Lantern_Path", 0.10, 0.10, 0.11, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, lamp_h, loc=(0.0, 0.0, 0.38))
    link_obj(make_beveled_box("D9_LampCap", 0.13, 0.13, 0.038, pal["snow"], pal["edge"], bevel_width=0.004), col, lamp_h, loc=(0.0, 0.0, 0.49))

    # 2. Santa's Crimson & Gold Sleigh (Sleigh_Pivot animated in AdventTileManager)
    sleigh_h = create_empty("Hinge_Fold_Sleigh", col, parent=root, loc=(0.28, 0.12, 0.032), rot=(0.0, 0.0, yaw))
    s_pivot = create_empty("Sleigh_Pivot", col, parent=sleigh_h, loc=(0.0, 0.0, 0.0))

    # Golden sleigh runners + curled front prows
    for ry, rname in [(-0.15, "L"), (0.15, "R")]:
        link_obj(make_beveled_box(f"D9_Runner_{rname}", 0.64, 0.032, 0.032, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, s_pivot, loc=(0.0, ry, 0.0))
        link_obj(make_beveled_box(f"D9_RunnerCurl_{rname}", 0.14, 0.032, 0.032, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, s_pivot, loc=(-0.34, ry, 0.055), rot=(0.0, math.radians(42), 0.0))
        link_obj(make_beveled_box(f"D9_RunnerStrutF_{rname}", 0.032, 0.032, 0.095, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, s_pivot, loc=(-0.18, ry, 0.025))
        link_obj(make_beveled_box(f"D9_RunnerStrutB_{rname}", 0.032, 0.032, 0.095, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, s_pivot, loc=(0.18, ry, 0.025))

    # Crimson sleigh side walls (extruded side profile) + wood deck + gold backrest trim
    sleigh_pts = [
        (-0.28, 0.14),
        (-0.20, 0.0),
        (0.26, 0.0),
        (0.34, 0.31),
        (0.20, 0.28),
        (-0.04, 0.14),
        (-0.24, 0.21),
    ]
    for sy, sname in [(-0.145, "L"), (0.145, "R")]:
        side_wall = create_extruded_card(f"D9_SleighSide_{sname}", sleigh_pts, 0.032, pal["red"], pal["gold_foil"], bevel_width=0.004)
        stand_upright(side_wall)
        link_obj(side_wall, col, s_pivot, loc=(0.0, sy, 0.10))

    link_obj(make_beveled_box("D9_SleighDeck", 0.50, 0.28, 0.045, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, s_pivot, loc=(0.02, 0.0, 0.10))
    link_obj(make_beveled_box("D9_SleighBack", 0.05, 0.30, 0.26, pal["red_dark"], pal["gold_foil"], bevel_width=0.004), col, s_pivot, loc=(0.27, 0.0, 0.14), rot=(0.0, math.radians(14), 0.0))
    link_obj(make_beveled_box("D9_SleighFront", 0.045, 0.30, 0.16, pal["red"], pal["gold_foil"], bevel_width=0.004), col, s_pivot, loc=(-0.25, 0.0, 0.14), rot=(0.0, math.radians(-22), 0.0))
    link_obj(make_beveled_box("D9_Lantern_Sleigh", 0.075, 0.075, 0.085, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, s_pivot, loc=(-0.29, 0.0, 0.28))

    # Festive wrapped gift cargo inside the sleigh bed
    link_obj(make_beveled_box("D9_Cargo1", 0.18, 0.18, 0.15, pal["mint_candy"], pal["edge"], bevel_width=0.005), col, s_pivot, loc=(0.08, -0.03, 0.145), rot=(0.0, 0.0, 0.22))
    link_obj(make_beveled_box("D9_Cargo1Rib", 0.19, 0.038, 0.16, pal["red"], pal["edge"], bevel_width=0.002), col, s_pivot, loc=(0.08, -0.03, 0.145), rot=(0.0, 0.0, 0.22))
    link_obj(make_beveled_box("D9_Cargo2", 0.15, 0.15, 0.13, pal["gold_foil"], pal["edge"], bevel_width=0.005), col, s_pivot, loc=(0.14, 0.07, 0.26), rot=(0.0, 0.0, -0.35))
    link_obj(make_beveled_box("D9_Cargo3", 0.14, 0.16, 0.11, pal["red_dark"], pal["edge"], bevel_width=0.004), col, s_pivot, loc=(-0.08, 0.04, 0.145), rot=(0.0, 0.0, -0.18))

    # Golden harness reins linking sleigh to reindeer
    for ry, rname in [(-0.08, "L"), (0.08, "R")]:
        link_obj(make_beveled_box(f"D9_Rein_{rname}", 0.34, 0.018, 0.018, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, s_pivot, loc=(-0.42, ry, 0.23), rot=(0.0, math.radians(-8), 0.0))

    # 3. Galloping Origami Reindeer (Reindeer_Pivot animated in AdventTileManager)
    deer_h = create_empty("Hinge_Fold_Reindeer", col, parent=root, loc=(-0.295, -0.112, 0.032), rot=(0.0, 0.0, yaw))
    d_pivot = create_empty("Reindeer_Pivot", col, parent=deer_h, loc=(0.0, 0.0, 0.0))

    # Dynamic galloping legs
    for lx, ly, tilt, lname in [
        (-0.11, -0.055, math.radians(-28), "FL"),
        (-0.11, 0.055, math.radians(-16), "FR"),
        (0.11, -0.055, math.radians(24), "BL"),
        (0.11, 0.055, math.radians(14), "BR"),
    ]:
        link_obj(make_beveled_box(f"D9_Leg_{lname}", 0.042, 0.042, 0.17, pal["wood_warm"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, d_pivot, loc=(lx, ly, 0.12), rot=(0.0, tilt, 0.0))
        link_obj(make_beveled_box(f"D9_Hoof_{lname}", 0.046, 0.046, 0.036, pal["charcoal"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, d_pivot, loc=(lx + math.sin(tilt) * 0.075, ly, 0.045), rot=(0.0, tilt, 0.0))

    # Faceted body, festive mint-green scarf + gold collar bell, tail
    link_obj(make_beveled_box("D9_DeerBody", 0.30, 0.145, 0.155, pal["wood_warm"], pal["edge"], bevel_width=0.006), col, d_pivot, loc=(0.0, 0.0, 0.18))
    link_obj(make_beveled_box("D9_DeerTail", 0.065, 0.055, 0.065, pal["snow"], pal["edge"], bevel_width=0.004), col, d_pivot, loc=(0.17, 0.0, 0.29), rot=(0.0, math.radians(28), 0.0))
    link_obj(make_beveled_box("D9_DeerScarf", 0.08, 0.165, 0.055, pal["mint_candy"], pal["edge"], bevel_width=0.004), col, d_pivot, loc=(-0.12, 0.0, 0.30))
    link_obj(make_beveled_box("D9_DeerBell", 0.048, 0.048, 0.048, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, d_pivot, loc=(-0.165, 0.0, 0.275))

    # Upright origami neck, sculpted head, glowing red Rudolph nose & branching gold antlers
    link_obj(make_beveled_box("D9_DeerNeck", 0.088, 0.105, 0.17, pal["wood_warm"], pal["edge"], bevel_width=0.005), col, d_pivot, loc=(-0.13, 0.0, 0.32), rot=(0.0, math.radians(-16), 0.0))
    link_obj(make_beveled_box("D9_DeerHead", 0.18, 0.115, 0.105, pal["wood_warm"], pal["edge"], bevel_width=0.005), col, d_pivot, loc=(-0.18, 0.0, 0.45))
    link_obj(make_beveled_box("D9_DeerNose", 0.052, 0.052, 0.052, pal["red"], pal["gold_foil"], bevel_width=0.006), col, d_pivot, loc=(-0.275, 0.0, 0.47))

    for ey, ename in [(-0.06, "L"), (0.06, "R")]:
        link_obj(make_beveled_box(f"D9_DeerEar_{ename}", 0.045, 0.028, 0.065, pal["wood"], pal["edge"], bevel_width=0.002), col, d_pivot, loc=(-0.12, ey, 0.54), rot=(math.radians(18 if ey < 0 else -18), math.radians(16), 0.0))
        link_obj(make_beveled_box(f"D9_AntlerMain_{ename}", 0.026, 0.026, 0.17, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, d_pivot, loc=(-0.135, ey * 0.8, 0.55), rot=(math.radians(-14 if ey < 0 else 14), math.radians(12), 0.0))
        link_obj(make_beveled_box(f"D9_AntlerTine_{ename}", 0.085, 0.024, 0.024, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, d_pivot, loc=(-0.16, ey * 1.1, 0.64), rot=(0.0, math.radians(24), 0.0))

    create_empty("Sleigh_Top", col, parent=sleigh_h, loc=(-0.25, 0.0, 0.72))

    return col, root


def build_day10_ferris_wheel():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day10_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day10", col)

    wheel_yaw = math.radians(-18.0)

    # 1. Snow Platform, Crimson Ticket Booth & Warm Path Lamp
    base_h = create_empty("Hinge_Fold_FerrisBase", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D10_SnowBase", col, base_h, (0.0, 0.0, 0.0), 0.76, 0.72, 0.038, pal)

    # Raised wooden boarding deck beneath the wheel
    link_obj(make_beveled_box("D10_Deck", 0.92, 0.62, 0.045, pal["wood_warm"], pal["edge"], bevel_width=0.005), col, base_h, loc=(0.0, 0.04, 0.03), rot=(0.0, 0.0, wheel_yaw))

    # Mini Christmas ticket booth (front-left)
    booth_h = create_empty("Hinge_Fold_TicketBooth", col, parent=root, loc=(-0.56, -0.34, 0.025), rot=(0.0, 0.0, 0.32))
    link_obj(make_beveled_box("D10_BoothBody", 0.24, 0.22, 0.26, pal["red"], pal["edge"], bevel_width=0.005), col, booth_h, loc=(0.0, 0.0, 0.02))
    link_obj(make_beveled_box("D10_Lantern_Booth", 0.14, 0.036, 0.12, pal["lantern_glow"], pal["snow"], bevel_width=0.003), col, booth_h, loc=(0.0, -0.115, 0.12))
    link_obj(make_beveled_box("D10_BoothRoof", 0.29, 0.27, 0.06, pal["snow"], pal["edge"], bevel_width=0.006), col, booth_h, loc=(0.0, 0.0, 0.28))

    # Glowing lamp post (front-right)
    lamp_h = create_empty("Hinge_Fold_FerrisLamp", col, parent=root, loc=(0.56, -0.34, 0.025))
    link_obj(make_beveled_box("D10_LampPost", 0.05, 0.05, 0.38, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, lamp_h)
    link_obj(make_beveled_box("D10_Lantern_Lamp", 0.095, 0.095, 0.105, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, lamp_h, loc=(0.0, 0.0, 0.38))
    link_obj(make_beveled_box("D10_LampCap", 0.125, 0.125, 0.036, pal["ice_deep"], pal["snow"], bevel_width=0.004), col, lamp_h, loc=(0.0, 0.0, 0.485))

    # 2. A-Frame Supports & Rotating Snowflake Ferris Wheel (Ferris_Pivot)
    ferris_h = create_empty("Hinge_Fold_FerrisWheel", col, parent=root, loc=(0.0, 0.04, 0.055), rot=(0.0, 0.0, wheel_yaw))

    axle_z = 0.80
    leg_tilt = math.atan2(0.32, axle_z)
    leg_len = math.hypot(0.32, axle_z) + 0.04
    for ay, aname in [(-0.18, "F"), (0.18, "B")]:
        link_obj(make_beveled_box(f"D10_LegL_{aname}", 0.052, 0.052, leg_len, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, ferris_h, loc=(-0.16, ay, axle_z * 0.5), rot=(0.0, leg_tilt, 0.0))
        link_obj(make_beveled_box(f"D10_LegR_{aname}", 0.052, 0.052, leg_len, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, ferris_h, loc=(0.16, ay, axle_z * 0.5), rot=(0.0, -leg_tilt, 0.0))
        link_obj(make_beveled_box(f"D10_CrossBrace_{aname}", 0.46, 0.038, 0.038, pal["red"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, ferris_h, loc=(0.0, ay, 0.24))

    link_obj(make_beveled_box("D10_AxleShaft", 0.075, 0.46, 0.075, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, ferris_h, loc=(0.0, 0.0, axle_z))

    pivot = create_empty("Ferris_Pivot", col, parent=ferris_h, loc=(0.0, 0.0, axle_z))
    link_obj(make_beveled_box("D10_Lantern_Hub", 0.14, 0.14, 0.14, pal["lantern_glow"], pal["gold_foil"], origin_bottom=False, bevel_width=0.006), col, pivot, rot=(0.0, math.radians(45), 0.0))

    # 12-segment twin outer golden & ice-blue rim
    rim_r = 0.49
    for k in range(12):
        a_mid = (k + 0.5) * (math.pi * 2.0 / 12.0)
        rx = math.cos(a_mid) * rim_r
        rz = math.sin(a_mid) * rim_r
        rim_mat = pal["gold_foil"] if k % 2 == 0 else pal["ice_deep"]
        for ry, rname in [(-0.075, "F"), (0.075, "B")]:
            link_obj(
                make_beveled_box(f"D10_Rim_{rname}_{k}", 0.275, 0.028, 0.034, rim_mat, pal["edge"], origin_bottom=False, bevel_width=0.003),
                col,
                pivot,
                loc=(rx, ry, rz),
                rot=(0.0, -(a_mid + math.pi * 0.5), 0.0),
            )

    # 6 Snowflake Spokes + 6 Counter-Rotating Gondolas (Ferris_Gondola_0..5)
    gondola_mats = [pal["red"], pal["mint_candy"], pal["ginger_gold"], pal["red"], pal["ice_deep"], pal["gold_foil"]]
    for i in range(6):
        ang = i * (math.pi / 3.0)
        sx = math.cos(ang) * (rim_r * 0.5)
        sz = math.sin(ang) * (rim_r * 0.5)
        for ry, sname in [(-0.068, "F"), (0.068, "B")]:
            link_obj(make_beveled_box(f"D10_Spoke_{sname}_{i}", 0.028, 0.024, rim_r, pal["snow"], pal["ice_deep"], origin_bottom=False, bevel_width=0.002), col, pivot, loc=(sx, ry, sz), rot=(0.0, math.pi * 0.5 - ang, 0.0))
        # Snowflake crystalline cross-tine mid-spoke
        link_obj(make_beveled_box(f"D10_FlakeTine_{i}", 0.085, 0.145, 0.032, pal["ice_pond"], pal["snow"], origin_bottom=False, bevel_width=0.003), col, pivot, loc=(sx * 1.15, 0.0, sz * 1.15), rot=(0.0, math.pi * 0.5 - ang, 0.0))

        # Hanging Gondola pinned at rim
        gx = math.cos(ang) * rim_r
        gz = math.sin(ang) * rim_r
        gondola = create_empty(f"Ferris_Gondola_{i}", col, parent=pivot, loc=(gx, 0.0, gz))
        link_obj(make_beveled_box(f"D10_GonPin_{i}", 0.028, 0.16, 0.045, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, gondola, loc=(0.0, 0.0, -0.02))
        link_obj(make_beveled_box(f"D10_GonRoof_{i}", 0.145, 0.135, 0.030, pal["snow"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, gondola, loc=(0.0, 0.0, -0.055))
        link_obj(make_beveled_box(f"D10_Lantern_Gon_{i}", 0.105, 0.10, 0.068, pal["lantern_glow"], pal["snow"], origin_bottom=False, bevel_width=0.003), col, gondola, loc=(0.0, 0.0, -0.102))
        link_obj(make_beveled_box(f"D10_GonPod_{i}", 0.135, 0.125, 0.062, gondola_mats[i], pal["edge"], origin_bottom=False, bevel_width=0.005), col, gondola, loc=(0.0, 0.0, -0.155))

    create_empty("Ferris_Top", col, parent=ferris_h, loc=(0.0, 0.0, axle_z + rim_r + 0.08))

    return col, root


def _add_origami_gear(name, col, parent, loc, radius, teeth, thickness, mat_gear, pal):
    gear = create_empty(name, col, parent=parent, loc=loc)
    hub_pts = [(math.cos(i * math.pi * 2.0 / teeth) * radius, math.sin(i * math.pi * 2.0 / teeth) * radius) for i in range(teeth)]
    core = create_extruded_card(f"{name}_Core", hub_pts, thickness, mat_gear, pal["edge"], bevel_width=0.003)
    stand_upright(core)
    link_obj(core, col, gear)
    for t_i in range(teeth):
        a = t_i * (math.pi * 2.0 / teeth)
        tx = math.cos(a) * (radius + 0.025)
        tz = math.sin(a) * (radius + 0.025)
        link_obj(
            make_beveled_box(f"{name}_Tooth_{t_i}", 0.042, thickness + 0.006, 0.048, mat_gear, pal["edge"], origin_bottom=False, bevel_width=0.002),
            col,
            gear,
            loc=(tx, 0.0, tz),
            rot=(0.0, math.pi * 0.5 - a, 0.0),
        )
    link_obj(make_beveled_box(f"{name}_Axle", 0.048, thickness + 0.024, 0.048, pal["red"], pal["gold_foil"], origin_bottom=False, bevel_width=0.003), col, gear)
    return gear


def build_day11_toy_workshop():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day11_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day11", col)

    # 1. Open-Front Workshop Timber Frame, Glowing Windows & Meshed Gears (keeps Day 6 visible behind!)
    shop_h = create_empty("Hinge_Fold_Workshop", col, parent=root, loc=(0.0, 0.34, 0.025))
    build_snow_mound_plate("D11_SnowFloor", col, shop_h, (0.0, -0.34, 0.0), 0.78, 0.74, 0.036, pal)

    # Low back benchboard + open timber posts + striped crimson/mint overhead beam
    link_obj(make_beveled_box("D11_BackPlinth", 1.24, 0.14, 0.36, pal["wood"], pal["edge"], bevel_width=0.005), col, shop_h, loc=(0.0, 0.06, 0.02))
    for px, pname in [(-0.56, "L"), (0.56, "R")]:
        link_obj(make_beveled_box(f"D11_Post_{pname}", 0.08, 0.10, 0.72, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, shop_h, loc=(px, 0.04, 0.02))
    link_obj(make_beveled_box("D11_TopBeam", 1.28, 0.16, 0.11, pal["red"], pal["gold_foil"], bevel_width=0.005), col, shop_h, loc=(0.0, 0.04, 0.68))
    link_obj(make_beveled_box("D11_BeamSnow", 1.32, 0.20, 0.042, pal["snow"], pal["edge"], bevel_width=0.005), col, shop_h, loc=(0.0, 0.04, 0.79))
    link_obj(make_beveled_box("D11_ShopSign", 0.42, 0.04, 0.12, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, shop_h, loc=(0.0, -0.05, 0.73))

    # Glowing workshop windows at lower rear panel
    for wx, wname in [(-0.34, "L"), (0.34, "R")]:
        link_obj(make_beveled_box(f"D11_Lantern_Win{wname}", 0.20, 0.036, 0.20, pal["lantern_glow"], pal["snow"], bevel_width=0.003), col, shop_h, loc=(wx, -0.02, 0.14))
        link_obj(make_beveled_box(f"D11_WinMullV_{wname}", 0.022, 0.044, 0.20, pal["wood_warm"], pal["edge"], bevel_width=0.002), col, shop_h, loc=(wx, -0.025, 0.14))

    # Two interlocking origami gears on open upper-mid backdrop
    _add_origami_gear("Workshop_Gear_0", col, shop_h, (-0.16, -0.03, 0.50), 0.135, 8, 0.028, pal["gold_foil"], pal)
    _add_origami_gear("Workshop_Gear_1", col, shop_h, (0.09, -0.03, 0.44), 0.105, 6, 0.028, pal["copper"], pal)

    # 2. Central Toymaker Workbench & Oval Looping Conveyor Track (Workshop_Loop_0..5)
    bench_h = create_empty("Hinge_Fold_Workbench", col, parent=root, loc=(-0.04, -0.08, 0.025))
    for lx in (-0.44, 0.44):
        for ly in (-0.22, 0.22):
            link_obj(make_beveled_box(f"D11_BenchLeg_{lx:.2f}_{ly:.2f}", 0.068, 0.068, 0.30, pal["wood"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(lx, ly, 0.02))
    link_obj(make_beveled_box("D11_BenchTop", 1.08, 0.56, 0.055, pal["wood_warm"], pal["edge"], bevel_width=0.006), col, bench_h, loc=(0.0, 0.0, 0.30))

    # Stadium oval conveyor belt surface inlaid on top of workbench
    belt_pts = []
    segs = 20
    for i in range(segs):
        a = (i / segs) * math.pi * 2.0
        belt_pts.append((math.cos(a) * 0.44, math.sin(a) * 0.21))
    belt_pad = create_extruded_card("D11_BeltTrack", belt_pts, 0.022, pal["charcoal"], pal["gold_foil"], bevel_width=0.003)
    for v in belt_pad.data.vertices:
        v.co.z += 0.011
    belt_pad.data.update()
    link_obj(belt_pad, col, bench_h, loc=(0.0, 0.0, 0.355))

    inner_pts = [(math.cos((i / segs) * math.pi * 2.0) * 0.30, math.sin((i / segs) * math.pi * 2.0) * 0.10) for i in range(segs)]
    inner_island = create_extruded_card("D11_BeltIsland", inner_pts, 0.028, pal["pine_mid"], pal["gold_foil"], bevel_width=0.003)
    for v in inner_island.data.vertices:
        v.co.z += 0.014
    inner_island.data.update()
    link_obj(inner_island, col, bench_h, loc=(0.0, 0.0, 0.358))

    # Warm glowing workbench desk lamp at left end
    link_obj(make_beveled_box("D11_DeskLampBase", 0.08, 0.08, 0.18, pal["copper"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(-0.47, -0.18, 0.355))
    link_obj(make_beveled_box("D11_Lantern_Desk", 0.095, 0.095, 0.085, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, bench_h, loc=(-0.47, -0.16, 0.51))
    link_obj(make_beveled_box("D11_DeskLampShade", 0.13, 0.13, 0.04, pal["red"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(-0.47, -0.16, 0.58))

    # Root container for the 6 looping toys on the workbench belt
    belt_root = create_empty("Workshop_BeltRoot", col, parent=bench_h, loc=(0.0, 0.0, 0.378))
    rx, ry = 0.37, 0.155
    for idx in range(6):
        a = idx * (math.pi / 3.0)
        toy = create_empty(f"Workshop_Loop_{idx}", col, parent=belt_root, loc=(math.cos(a) * rx, math.sin(a) * ry, 0.0))
        if idx == 0:
            # Red & Gold gift box
            link_obj(make_beveled_box("D11_Toy0_Box", 0.11, 0.11, 0.10, pal["red"], pal["gold_foil"], bevel_width=0.004), col, toy)
            link_obj(make_beveled_box("D11_Toy0_Rib", 0.118, 0.028, 0.108, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, toy)
        elif idx == 1:
            # Mini origami pine toy
            link_obj(make_beveled_box("D11_Toy1_Tier1", 0.12, 0.12, 0.06, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, toy)
            link_obj(make_beveled_box("D11_Toy1_Tier2", 0.08, 0.08, 0.06, pal["pine_light"], pal["edge"], bevel_width=0.003), col, toy, loc=(0.0, 0.0, 0.055))
            link_obj(make_beveled_box("D11_Toy1_Star", 0.04, 0.04, 0.04, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, toy, loc=(0.0, 0.0, 0.11))
        elif idx == 2:
            # Miniature wooden rocking horse
            link_obj(make_beveled_box("D11_Toy2_Rocker", 0.045, 0.14, 0.022, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, toy)
            link_obj(make_beveled_box("D11_Toy2_Body", 0.052, 0.10, 0.065, pal["ginger_gold"], pal["edge"], bevel_width=0.003), col, toy, loc=(0.0, 0.0, 0.022))
            link_obj(make_beveled_box("D11_Toy2_Head", 0.045, 0.055, 0.055, pal["red"], pal["edge"], bevel_width=0.002), col, toy, loc=(0.0, 0.038, 0.082))
        elif idx == 3:
            # Mint candy parcel
            link_obj(make_beveled_box("D11_Toy3_Box", 0.105, 0.105, 0.095, pal["mint_candy"], pal["edge"], bevel_width=0.004), col, toy)
            link_obj(make_beveled_box("D11_Toy3_Rib", 0.028, 0.115, 0.102, pal["red"], pal["edge"], bevel_width=0.002), col, toy)
        elif idx == 4:
            # Mini royal-blue toy train engine
            link_obj(make_beveled_box("D11_Toy4_Body", 0.075, 0.13, 0.07, pal["royal_blue"], pal["gold_foil"], bevel_width=0.003), col, toy, loc=(0.0, 0.0, 0.015))
            link_obj(make_beveled_box("D11_Toy4_Cab", 0.08, 0.06, 0.055, pal["red"], pal["edge"], bevel_width=0.003), col, toy, loc=(0.0, -0.032, 0.08))
            link_obj(make_beveled_box("D11_Toy4_Stack", 0.035, 0.035, 0.05, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, toy, loc=(0.0, 0.038, 0.08))
        else:
            # Ivory snow-wrapped toy box
            link_obj(make_beveled_box("D11_Toy5_Box", 0.105, 0.105, 0.095, pal["snow"], pal["edge"], bevel_width=0.004), col, toy)
            link_obj(make_beveled_box("D11_Toy5_Rib", 0.112, 0.028, 0.102, pal["red"], pal["edge"], bevel_width=0.002), col, toy)

    # 3. Christmas Elf Toymaker with Hammering Arm at front-right corner
    elf_h = create_empty("Hinge_Fold_Elf", col, parent=root, loc=(0.56, -0.30, 0.025), rot=(0.0, 0.0, 0.65))
    link_obj(make_beveled_box("D11_ElfBoots", 0.13, 0.10, 0.06, pal["charcoal"], pal["edge"], bevel_width=0.003), col, elf_h)
    link_obj(make_beveled_box("D11_ElfCoat", 0.16, 0.12, 0.17, pal["pine_mid"], pal["edge"], bevel_width=0.005), col, elf_h, loc=(0.0, 0.0, 0.06))
    link_obj(make_beveled_box("D11_ElfBelt", 0.17, 0.13, 0.032, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, elf_h, loc=(0.0, 0.0, 0.12))
    link_obj(make_beveled_box("D11_ElfCollar", 0.15, 0.13, 0.03, pal["red"], pal["edge"], bevel_width=0.003), col, elf_h, loc=(0.0, 0.0, 0.225))
    link_obj(make_beveled_box("D11_ElfHead", 0.13, 0.12, 0.12, pal["edge"], pal["snow"], bevel_width=0.006), col, elf_h, loc=(0.0, 0.0, 0.25))
    link_obj(make_beveled_box("D11_ElfHatRim", 0.15, 0.14, 0.032, pal["snow"], pal["edge"], bevel_width=0.003), col, elf_h, loc=(0.0, 0.0, 0.365))
    link_obj(make_beveled_box("D11_ElfHat", 0.11, 0.11, 0.14, pal["red"], pal["edge"], bevel_width=0.005), col, elf_h, loc=(0.0, 0.01, 0.395), rot=(math.radians(-12), 0.0, 0.0))

    elf_arm = create_empty("Workshop_ElfArm", col, parent=elf_h, loc=(-0.10, 0.0, 0.21))
    link_obj(make_beveled_box("D11_ElfSleeve", 0.055, 0.13, 0.055, pal["pine_mid"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, elf_arm, loc=(0.0, -0.055, -0.01))
    link_obj(make_beveled_box("D11_MalletHandle", 0.022, 0.12, 0.022, pal["wood_warm"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, elf_arm, loc=(0.0, -0.12, 0.03))
    link_obj(make_beveled_box("D11_MalletHead", 0.075, 0.042, 0.042, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, elf_arm, loc=(0.0, -0.17, 0.04))

    create_empty("Workshop_Top", col, parent=shop_h, loc=(0.0, -0.24, 0.86))

    return col, root


def build_day12_windup_reindeer():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day12_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day12", col)

    # 1. Toy-Tester Long Workbench & Runway Track (low open profile keeps Day 7 Carousel visible)
    bench_h = create_empty("Hinge_Fold_WindupBench", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D12_SnowBase", col, bench_h, (0.0, 0.0, 0.0), 0.78, 0.72, 0.036, pal)

    # Four sturdy trestle legs & lower stretcher beam
    for lx in (-0.54, 0.54):
        for ly in (-0.21, 0.21):
            link_obj(make_beveled_box(f"D12_Leg_{lx:.2f}_{ly:.2f}", 0.072, 0.072, 0.26, pal["wood"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(lx, ly, 0.02))
    link_obj(make_beveled_box("D12_Stretcher", 1.08, 0.06, 0.05, pal["wood"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(0.0, 0.0, 0.09))

    # Wide caramel-oak workbench tabletop
    link_obj(make_beveled_box("D12_BenchTop", 1.38, 0.60, 0.055, pal["wood_warm"], pal["edge"], bevel_width=0.006), col, bench_h, loc=(0.0, 0.0, 0.28))

    # Recessed runway track + golden guide rails + checkered sprint markers
    link_obj(make_beveled_box("D12_RunwayBase", 1.18, 0.24, 0.016, pal["charcoal"], pal["gold_foil"], bevel_width=0.003), col, bench_h, loc=(0.0, -0.02, 0.334))
    for ry, rname in [(-0.145, "F"), (0.105, "B")]:
        link_obj(make_beveled_box(f"D12_Rail_{rname}", 1.18, 0.026, 0.028, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, bench_h, loc=(0.0, ry, 0.334))
    for idx in range(9):
        cx = -0.48 + idx * 0.12
        mat_c = pal["red"] if idx % 2 == 0 else pal["snow"]
        link_obj(make_beveled_box(f"D12_Check_{idx}", 0.09, 0.16, 0.012, mat_c, pal["edge"], bevel_width=0.002), col, bench_h, loc=(cx, -0.02, 0.344))

    # End bumper pads & checkered finish-line flags at left and right ends of workbench
    for ex, ename in [(-0.61, "L"), (0.61, "R")]:
        link_obj(make_beveled_box(f"D12_Bumper_{ename}", 0.055, 0.22, 0.075, pal["red"], pal["gold_foil"], bevel_width=0.004), col, bench_h, loc=(ex, -0.02, 0.335))
        link_obj(make_beveled_box(f"D12_FlagPost_{ename}", 0.026, 0.026, 0.24, pal["pine_dark"], pal["edge"], bevel_width=0.002), col, bench_h, loc=(ex, 0.11, 0.335))
        link_obj(make_beveled_box(f"D12_Flag_{ename}", 0.09, 0.022, 0.068, pal["mint_candy"] if ename == "L" else pal["gold_foil"], pal["edge"], bevel_width=0.002), col, bench_h, loc=(ex + (0.045 if ename == "L" else -0.045), 0.11, 0.495))

    # Rear-left warm desk lamp + rear-right gift box & spare wind-up key
    link_obj(make_beveled_box("D12_LampBase", 0.08, 0.08, 0.18, pal["copper"], pal["edge"], bevel_width=0.003), col, bench_h, loc=(-0.50, 0.21, 0.335))
    link_obj(make_beveled_box("D12_Lantern_Desk", 0.095, 0.095, 0.085, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, bench_h, loc=(-0.50, 0.19, 0.49))
    link_obj(make_beveled_box("D12_LampShade", 0.13, 0.13, 0.04, pal["red"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(-0.50, 0.19, 0.56))

    link_obj(make_beveled_box("D12_ToyBox", 0.16, 0.14, 0.11, pal["mint_candy"], pal["edge"], bevel_width=0.004), col, bench_h, loc=(0.48, 0.20, 0.335), rot=(0.0, 0.0, -0.22))
    link_obj(make_beveled_box("D12_ToyBoxRib", 0.17, 0.032, 0.118, pal["red"], pal["edge"], bevel_width=0.002), col, bench_h, loc=(0.48, 0.20, 0.335), rot=(0.0, 0.0, -0.22))

    # 2. Running Wind-Up Toy Reindeer (Windup_ReindeerPivot + spinning Windup_Key)
    deer = create_empty("Windup_ReindeerPivot", col, parent=bench_h, loc=(0.0, -0.02, 0.354))

    # Rolling toy sled base + 4 tiny brass wheels
    link_obj(make_beveled_box("D12_ToyBase", 0.22, 0.12, 0.026, pal["red"], pal["gold_foil"], bevel_width=0.003), col, deer)
    for wx in (-0.075, 0.075):
        for wy in (-0.068, 0.068):
            link_obj(make_beveled_box(f"D12_Wheel_{wx:.2f}_{wy:.2f}", 0.055, 0.024, 0.055, pal["gold_foil"], pal["charcoal"], origin_bottom=False, bevel_width=0.005), col, deer, loc=(wx, wy, 0.018), rot=(0.0, math.radians(45), 0.0))

    # Dynamic galloping legs facing local +X
    for lx, ly, tilt, lname in [
        (0.07, -0.035, math.radians(22), "FL"),
        (0.07, 0.035, math.radians(10), "FR"),
        (-0.07, -0.035, math.radians(-22), "BL"),
        (-0.07, 0.035, math.radians(-10), "BR"),
    ]:
        link_obj(make_beveled_box(f"D12_Leg_{lname}", 0.032, 0.032, 0.105, pal["ginger_gold"], pal["edge"], origin_bottom=False, bevel_width=0.003), col, deer, loc=(lx, ly, 0.07), rot=(0.0, tilt, 0.0))

    # Caramel toy reindeer body, red saddle, mint scarf, white tail, golden antlers & red nose
    link_obj(make_beveled_box("D12_Body", 0.21, 0.105, 0.11, pal["ginger_gold"], pal["edge"], bevel_width=0.005), col, deer, loc=(0.0, 0.0, 0.105))
    link_obj(make_beveled_box("D12_Saddle", 0.11, 0.118, 0.038, pal["red"], pal["gold_foil"], bevel_width=0.003), col, deer, loc=(-0.01, 0.0, 0.195))
    link_obj(make_beveled_box("D12_Tail", 0.05, 0.045, 0.05, pal["snow"], pal["edge"], bevel_width=0.003), col, deer, loc=(-0.115, 0.0, 0.18), rot=(0.0, math.radians(-26), 0.0))
    link_obj(make_beveled_box("D12_Scarf", 0.065, 0.12, 0.042, pal["mint_candy"], pal["edge"], bevel_width=0.003), col, deer, loc=(0.085, 0.0, 0.195))

    link_obj(make_beveled_box("D12_Neck", 0.068, 0.08, 0.125, pal["ginger_gold"], pal["edge"], bevel_width=0.004), col, deer, loc=(0.09, 0.0, 0.205), rot=(0.0, math.radians(16), 0.0))
    link_obj(make_beveled_box("D12_Head", 0.135, 0.088, 0.082, pal["ginger_gold"], pal["edge"], bevel_width=0.004), col, deer, loc=(0.125, 0.0, 0.305))
    link_obj(make_beveled_box("D12_Nose", 0.044, 0.044, 0.044, pal["red"], pal["gold_foil"], bevel_width=0.005), col, deer, loc=(0.195, 0.0, 0.325))
    for ey, ename in [(-0.045, "L"), (0.045, "R")]:
        link_obj(make_beveled_box(f"D12_Antler_{ename}", 0.022, 0.022, 0.125, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, deer, loc=(0.095, ey * 0.85, 0.38), rot=(math.radians(-14 if ey < 0 else 14), math.radians(-14), 0.0))
        link_obj(make_beveled_box(f"D12_AntlerTip_{ename}", 0.065, 0.02, 0.02, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.002), col, deer, loc=(0.115, ey * 1.1, 0.445), rot=(0.0, math.radians(-22), 0.0))

    # Oversized Golden Butterfly Wind-Up Key spinning atop the reindeer's back!
    wkey = create_empty("Windup_Key", col, parent=deer, loc=(-0.015, 0.0, 0.23))
    link_obj(make_beveled_box("D12_KeyStem", 0.028, 0.028, 0.11, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, wkey)
    link_obj(make_beveled_box("D12_KeyTopBar", 0.032, 0.16, 0.032, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.004), col, wkey, loc=(0.0, 0.0, 0.135))
    for ky, kname in [(-0.058, "L"), (0.058, "R")]:
        link_obj(make_beveled_box(f"D12_KeyWing_{kname}", 0.026, 0.072, 0.092, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.005), col, wkey, loc=(0.0, ky, 0.125))
        link_obj(make_beveled_box(f"D12_KeyWingHole_{kname}", 0.032, 0.028, 0.038, pal["red"], pal["gold_foil"], origin_bottom=False, bevel_width=0.002), col, wkey, loc=(0.0, ky, 0.125))

    # Front-right yard lantern post
    post_h = create_empty("Hinge_Fold_BenchLamp", col, parent=root, loc=(0.62, -0.44, 0.025))
    link_obj(make_beveled_box("D12_YardPost", 0.048, 0.048, 0.34, pal["pine_dark"], pal["edge"], bevel_width=0.003), col, post_h)
    link_obj(make_beveled_box("D12_Lantern_Yard", 0.095, 0.095, 0.10, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.005), col, post_h, loc=(0.0, 0.0, 0.34))
    link_obj(make_beveled_box("D12_YardCap", 0.12, 0.12, 0.034, pal["snow"], pal["edge"], bevel_width=0.004), col, post_h, loc=(0.0, 0.0, 0.44))

    create_empty("Bench_Top", col, parent=bench_h, loc=(0.0, -0.02, 0.85))

    return col, root


def build_day13_wishing_fountain():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day13_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day13", col)

    # 1. Octagonal Stone Wishing Fountain & Shimmering Ice Pool (open center preserves Day 8 view)
    fount_h = create_empty("Hinge_Fold_Fountain", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D13_SnowBase", col, fount_h, (0.0, 0.0, 0.0), 0.76, 0.76, 0.036, pal)

    oct_step = [(math.cos(i * math.pi / 4.0) * 0.64, math.sin(i * math.pi / 4.0) * 0.64) for i in range(8)]
    step = create_extruded_card("D13_StoneStep", oct_step, 0.048, pal["stone"], pal["edge"], bevel_width=0.005)
    for v in step.data.vertices:
        v.co.z += 0.024
    step.data.update()
    link_obj(step, col, fount_h, loc=(0.0, 0.0, 0.032))

    # 8 perimeter stone basin walls + inner glossy ice-blue water surface
    for k in range(8):
        a = (k + 0.5) * (math.pi / 4.0)
        wx = math.cos(a) * 0.50
        wy = math.sin(a) * 0.50
        link_obj(
            make_beveled_box(f"D13_BasinWall_{k}", 0.43, 0.085, 0.13, pal["stone"], pal["snow"], bevel_width=0.005),
            col,
            fount_h,
            loc=(wx, wy, 0.075),
            rot=(0.0, 0.0, a + math.pi * 0.5),
        )
        link_obj(
            make_beveled_box(f"D13_BasinCap_{k}", 0.44, 0.098, 0.026, pal["snow"], pal["edge"], bevel_width=0.003),
            col,
            fount_h,
            loc=(wx, wy, 0.205),
            rot=(0.0, 0.0, a + math.pi * 0.5),
        )

    oct_water = [(math.cos(i * math.pi / 4.0) * 0.49, math.sin(i * math.pi / 4.0) * 0.49) for i in range(8)]
    water = create_extruded_card("D13_IcePool", oct_water, 0.024, pal["ice_pond"], pal["ice_deep"], bevel_width=0.003)
    for v in water.data.vertices:
        v.co.z += 0.012
    water.data.update()
    link_obj(water, col, fount_h, loc=(0.0, 0.0, 0.135))

    # Central stone & gold pedestal
    link_obj(make_beveled_box("D13_PedestalBase", 0.22, 0.22, 0.14, pal["stone"], pal["gold_foil"], bevel_width=0.005), col, fount_h, loc=(0.0, 0.0, 0.14))
    link_obj(make_beveled_box("D13_PedestalRim", 0.26, 0.26, 0.04, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, fount_h, loc=(0.0, 0.0, 0.28))

    # 4 Slender Golden Corner Columns + Hanging Warm Lanterns + Open Lattice Crown Canopy
    for cx, cy, cname in [(-0.41, -0.41, "FL"), (0.41, -0.41, "FR"), (-0.41, 0.41, "BL"), (0.41, 0.41, "BR")]:
        link_obj(make_beveled_box(f"D13_Col_{cname}", 0.052, 0.052, 0.68, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, fount_h, loc=(cx, cy, 0.18))
        link_obj(make_beveled_box(f"D13_Lantern_Col{cname}", 0.088, 0.088, 0.095, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, fount_h, loc=(cx, cy, 0.68))

        # Diagonal golden arch rib rising to central crown ring
        ang_c = math.atan2(cy, cx)
        link_obj(
            make_beveled_box(f"D13_Rib_{cname}", 0.56, 0.036, 0.038, pal["gold_foil"], pal["edge"], origin_bottom=False, bevel_width=0.003),
            col,
            fount_h,
            loc=(cx * 0.52, cy * 0.52, 0.94),
            rot=(0.0, math.radians(-24), ang_c),
        )

    # Top open crown ring & crossed golden origami star finial
    link_obj(make_beveled_box("D13_CrownRing", 0.22, 0.22, 0.06, pal["gold_foil"], pal["edge"], bevel_width=0.005), col, fount_h, loc=(0.0, 0.0, 1.00))
    star_pts = []
    for i in range(10):
        a = math.radians(i * 36.0 + 90.0)
        r = 0.135 if i % 2 == 0 else 0.058
        star_pts.append((math.cos(a) * r, math.sin(a) * r))
    for s_idx, rz in enumerate((0.0, math.pi * 0.5)):
        star = create_extruded_card(f"D13_CrownStar_{s_idx}", star_pts, 0.024, pal["gold_foil"], pal["edge"], bevel_width=0.003)
        stand_upright(star)
        link_obj(star, col, fount_h, loc=(0.0, 0.0, 1.18), rot=(0.0, 0.0, rz))

    # 2. Floating Rotating Snowflake Crystal Spire (Fountain_CrystalPivot)
    crys = create_empty("Fountain_CrystalPivot", col, parent=fount_h, loc=(0.0, 0.0, 0.56))
    flake_pts = []
    for i in range(16):
        a = math.radians(i * 22.5)
        r = 0.22 if i % 2 == 0 else 0.095
        flake_pts.append((math.cos(a) * r, math.sin(a) * r))
    for f_idx, rz in enumerate((0.0, math.pi * 0.5)):
        flake = create_extruded_card(f"D13_Flake_{f_idx}", flake_pts, 0.024, pal["ice_pond"], pal["snow"], bevel_width=0.003)
        stand_upright(flake)
        link_obj(flake, col, crys, rot=(0.0, 0.0, rz))
    link_obj(make_beveled_box("D13_Lantern_CrystalCore", 0.11, 0.11, 0.11, pal["lantern_glow"], pal["gold_foil"], origin_bottom=False, bevel_width=0.005), col, crys, rot=(math.radians(45), math.radians(45), 0.0))

    # Cozy snow-dusted wishing benches at front-left & front-right
    for bx, rot_z, bname in [(-0.56, 0.65, "L"), (0.56, -0.65, "R")]:
        link_obj(make_beveled_box(f"D13_Bench_{bname}", 0.24, 0.10, 0.065, pal["wood_warm"], pal["edge"], bevel_width=0.004), col, fount_h, loc=(bx, -0.46, 0.03), rot=(0.0, 0.0, rot_z))
        link_obj(make_beveled_box(f"D13_BenchSnow_{bname}", 0.22, 0.08, 0.022, pal["snow"], pal["edge"], bevel_width=0.002), col, fount_h, loc=(bx, -0.46, 0.095), rot=(0.0, 0.0, rot_z))

    create_empty("Fountain_Top", col, parent=fount_h, loc=(0.0, 0.0, 1.15))

    return col, root


def build_day14_mini_express():
    pal = init_christmas_palette()
    col = bpy.data.collections.new("Day14_Collection")
    bpy.context.scene.collection.children.link(col)
    root = create_empty("Advent_Day14", col)

    yaw = math.radians(18.0)

    # 1. Diagonal Timber Railway Bed, Steel Rails, Crossing Signal & Station Plaque
    rail_h = create_empty("Hinge_Fold_Railway", col, parent=root, loc=(0.0, 0.0, 0.025))
    build_snow_mound_plate("D14_SnowBase", col, rail_h, (0.0, 0.0, 0.0), 0.78, 0.68, 0.036, pal)

    track_grp = create_empty("D14_TrackBed", col, parent=rail_h, loc=(0.0, -0.02, 0.03), rot=(0.0, 0.0, yaw))
    link_obj(make_beveled_box("D14_Ballast", 1.38, 0.36, 0.022, pal["stone"], pal["edge"], bevel_width=0.003), col, track_grp)
    for t_i in range(9):
        tx = -0.56 + t_i * 0.14
        link_obj(make_beveled_box(f"D14_Tie_{t_i}", 0.052, 0.30, 0.024, pal["wood"], pal["edge"], bevel_width=0.002), col, track_grp, loc=(tx, 0.0, 0.016))
    for ry, rname in [(-0.105, "F"), (0.105, "B")]:
        link_obj(make_beveled_box(f"D14_Rail_{rname}", 1.34, 0.026, 0.028, pal["ice_deep"], pal["gold_foil"], bevel_width=0.002), col, track_grp, loc=(0.0, ry, 0.038))

    # Crossing signal post & red/white gate arm at back-left
    sig_h = create_empty("Hinge_Fold_Signal", col, parent=root, loc=(-0.54, 0.34, 0.025), rot=(0.0, 0.0, -0.25))
    link_obj(make_beveled_box("D14_SigPost", 0.052, 0.052, 0.50, pal["charcoal"], pal["edge"], bevel_width=0.003), col, sig_h)
    link_obj(make_beveled_box("D14_SigBox", 0.18, 0.055, 0.085, pal["charcoal"], pal["gold_foil"], bevel_width=0.003), col, sig_h, loc=(0.0, -0.02, 0.42))
    link_obj(make_beveled_box("D14_Lantern_Signal", 0.065, 0.065, 0.065, pal["lantern_glow"], pal["red"], bevel_width=0.003), col, sig_h, loc=(-0.04, -0.04, 0.45))
    link_obj(make_beveled_box("D14_SigRed", 0.065, 0.065, 0.065, pal["red"], pal["gold_foil"], bevel_width=0.003), col, sig_h, loc=(0.04, -0.04, 0.45))
    for g_i in range(4):
        mat_g = pal["red"] if g_i % 2 == 0 else pal["snow"]
        link_obj(make_beveled_box(f"D14_Gate_{g_i}", 0.08, 0.026, 0.028, mat_g, pal["edge"], bevel_width=0.002), col, sig_h, loc=(0.07 + g_i * 0.08, -0.03, 0.24), rot=(0.0, math.radians(-18), 0.0))

    # Mini express station signboard at front-right
    sign_h = create_empty("Hinge_Fold_ExpressSign", col, parent=root, loc=(0.56, -0.36, 0.025), rot=(0.0, 0.0, -0.38))
    link_obj(make_beveled_box("D14_SignPost", 0.046, 0.046, 0.28, pal["wood"], pal["edge"], bevel_width=0.003), col, sign_h)
    link_obj(make_beveled_box("D14_SignBoard", 0.24, 0.036, 0.13, pal["pine_dark"], pal["gold_foil"], bevel_width=0.004), col, sign_h, loc=(0.0, 0.0, 0.21))

    # 2. Forest-Green Steam Locomotive & Gift Tender Car (Train_Pivot)
    train_h = create_empty("Hinge_Fold_Express", col, parent=root, loc=(0.0, -0.02, 0.095), rot=(0.0, 0.0, yaw))
    t_pivot = create_empty("Train_Pivot", col, parent=train_h, loc=(0.0, 0.0, 0.0))

    # Locomotive chassis, cowcatcher & 4 crimson wheels (facing local -X)
    link_obj(make_beveled_box("D14_LocoFrame", 0.56, 0.21, 0.055, pal["charcoal"], pal["gold_foil"], bevel_width=0.004), col, t_pivot, loc=(-0.22, 0.0, 0.03))
    link_obj(make_beveled_box("D14_Cowcatcher", 0.09, 0.20, 0.07, pal["red"], pal["gold_foil"], bevel_width=0.003), col, t_pivot, loc=(-0.51, 0.0, 0.01), rot=(0.0, math.radians(-26), 0.0))
    for wx in (-0.40, -0.26, -0.08):
        for wy in (-0.115, 0.115):
            link_obj(make_beveled_box(f"D14_Wheel_{wx:.2f}_{wy:.2f}", 0.085, 0.026, 0.085, pal["red"], pal["gold_foil"], origin_bottom=False, bevel_width=0.006), col, t_pivot, loc=(wx, wy, 0.032), rot=(0.0, math.radians(45), 0.0))

    # Forest-green boiler + golden boiler bands + glowing headlamp + tall copper smokestack
    link_obj(make_beveled_box("D14_Boiler", 0.34, 0.175, 0.175, pal["pine_dark"], pal["edge"], bevel_width=0.008), col, t_pivot, loc=(-0.31, 0.0, 0.085))
    for bx in (-0.40, -0.24):
        link_obj(make_beveled_box(f"D14_Band_{bx:.2f}", 0.028, 0.185, 0.185, pal["gold_foil"], pal["edge"], bevel_width=0.003), col, t_pivot, loc=(bx, 0.0, 0.083))
    link_obj(make_beveled_box("D14_Lantern_Headlamp", 0.048, 0.068, 0.068, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.004), col, t_pivot, loc=(-0.49, 0.0, 0.14))

    link_obj(make_beveled_box("D14_ChimneyBase", 0.075, 0.075, 0.16, pal["copper"], pal["edge"], bevel_width=0.004), col, t_pivot, loc=(-0.39, 0.0, 0.25))
    link_obj(make_beveled_box("D14_ChimneyFlange", 0.105, 0.105, 0.042, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, t_pivot, loc=(-0.39, 0.0, 0.40))
    create_empty("Train_Chimney", col, parent=t_pivot, loc=(-0.39, 0.0, 0.47))

    # Crimson & gold locomotive cab with warm glowing side windows & snowy roof
    link_obj(make_beveled_box("D14_CabBody", 0.21, 0.22, 0.24, pal["red"], pal["gold_foil"], bevel_width=0.005), col, t_pivot, loc=(-0.05, 0.0, 0.085))
    link_obj(make_beveled_box("D14_CabRoof", 0.25, 0.26, 0.042, pal["snow"], pal["edge"], bevel_width=0.005), col, t_pivot, loc=(-0.05, 0.0, 0.325))
    for wy in (-0.112, 0.112):
        link_obj(make_beveled_box(f"D14_Lantern_Cab_{wy:.2f}", 0.095, 0.026, 0.095, pal["lantern_glow"], pal["gold_foil"], bevel_width=0.003), col, t_pivot, loc=(-0.05, wy, 0.19))

    # Coupling bar + Gift-Laden Tender Car
    link_obj(make_beveled_box("D14_Coupler", 0.16, 0.032, 0.028, pal["gold_foil"], pal["edge"], bevel_width=0.002), col, t_pivot, loc=(0.11, 0.0, 0.045))
    link_obj(make_beveled_box("D14_TenderBed", 0.40, 0.21, 0.065, pal["royal_blue"], pal["gold_foil"], bevel_width=0.004), col, t_pivot, loc=(0.35, 0.0, 0.03))
    for wx in (0.24, 0.46):
        for wy in (-0.115, 0.115):
            link_obj(make_beveled_box(f"D14_TWheel_{wx:.2f}_{wy:.2f}", 0.075, 0.026, 0.075, pal["red"], pal["gold_foil"], origin_bottom=False, bevel_width=0.005), col, t_pivot, loc=(wx, wy, 0.028), rot=(0.0, math.radians(45), 0.0))

    # Gift parcels stacked in tender car
    link_obj(make_beveled_box("D14_Parcel1", 0.14, 0.14, 0.11, pal["mint_candy"], pal["edge"], bevel_width=0.004), col, t_pivot, loc=(0.27, -0.02, 0.095), rot=(0.0, 0.0, 0.18))
    link_obj(make_beveled_box("D14_Parcel2", 0.14, 0.14, 0.12, pal["red"], pal["gold_foil"], bevel_width=0.004), col, t_pivot, loc=(0.43, 0.02, 0.095), rot=(0.0, 0.0, -0.22))
    link_obj(make_beveled_box("D14_Parcel3", 0.11, 0.11, 0.095, pal["gold_foil"], pal["edge"], bevel_width=0.004), col, t_pivot, loc=(0.36, 0.0, 0.21), rot=(0.0, 0.0, 0.35))

    return col, root


def export_model(col, root, filename):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col.objects:
        obj.select_set(True)
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_materials="EXPORT",
    )
    print(f"Exported {filename}: {os.path.getsize(out_path)} bytes")


def main():
    only_day = os.environ.get("ADVENT_ONLY_DAY")
    builders = [
        ("1", build_day1_snow_pine, "advent_day1.glb"),
        ("2", build_day2_mulled_wine_stall, "advent_day2.glb"),
        ("3", build_day3_gifts_and_tree, "advent_day3.glb"),
        ("4", build_day4_snow_log_cabin, "advent_day4.glb"),
        ("5", build_day5_gingerbread_bakery, "advent_day5.glb"),
        ("6", build_day6_skating_pond, "advent_day6.glb"),
        ("7", build_day7_christmas_carousel, "advent_day7.glb"),
        ("8", build_day8_nutcracker_drum, "advent_day8.glb"),
        ("9", build_day9_reindeer_sleigh, "advent_day9.glb"),
        ("10", build_day10_ferris_wheel, "advent_day10.glb"),
        ("11", build_day11_toy_workshop, "advent_day11.glb"),
        ("12", build_day12_windup_reindeer, "advent_day12.glb"),
        ("13", build_day13_wishing_fountain, "advent_day13.glb"),
        ("14", build_day14_mini_express, "advent_day14.glb"),
    ]
    for day_id, builder, fname in builders:
        if only_day and day_id != only_day:
            continue
        clear_scene()
        col, root = builder()
        export_model(col, root, fname)


if __name__ == "__main__":
    main()
