"""子ども部屋の小物・家具（ローポリのおもちゃ風）をまとめて作り、glb と見本画像を書き出す。

使い方: python tools/make_room.py <出力フォルダ>   （--yoru で積み木と掃除機の見本だけ撮る）
（bpy モジュール = 画面なしの Blender で動く。pip install bpy）

・長さの単位は「盤面の1マス = 1」。どの小物も足元（壁掛けは壁との接点の下端）が原点。
・壁に付ける物（窓・棚・ポスター）は Blender の -Y を正面にして作る（three.js では +Z が正面）。
・色は名前付きのマテリアルで持たせる。ブラウザ側で名前を見て夜空や明かりの色を差し替える。
"""
import math
import random
import sys
from pathlib import Path

import bpy
import bmesh  # bpy の後でないと読めない
from mathutils import Euler, Vector

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "out")
OUT.mkdir(parents=True, exist_ok=True)
random.seed(7)
ROUND = "--flat" not in sys.argv  # 既定は角を丸める。--flat で以前のカクカク版（見比べ用）

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------- 色 ----------
def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


MATS = {}


def mat(name, hexcol, rough=0.8, glow=0.0, two_sided=False):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(hexcol), 1)
    b.inputs["Roughness"].default_value = rough
    if glow:
        b.inputs["Emission Color"].default_value = (*srgb(hexcol), 1)
        b.inputs["Emission Strength"].default_value = glow
    m.use_backface_culling = not two_sided
    MATS[name] = m
    return m


WOOD = mat("wood", "#a8693a")
WOOD_L = mat("wood_light", "#d9a66b")
WOOD_D = mat("wood_dark", "#7a4a2a")
RED = mat("red", "#d9483b", 0.6)
YELLOW = mat("yellow", "#ffd23f", 0.6)
BLUE = mat("blue", "#3f7fd0", 0.6)
TEAL = mat("teal", "#3fb5a6", 0.6)
GREEN = mat("green", "#7cc35a", 0.7)
ORANGE = mat("orange", "#f08a3c", 0.6)
PINK = mat("pink", "#f2a0b5", 0.7)
PURPLE = mat("purple", "#8d6cc9", 0.7)
CREAM = mat("cream", "#f3ead7")
WHITE = mat("white", "#f7f4ee", 0.6)
GREY = mat("grey", "#c9c2b4")
GREY_D = mat("grey_dark", "#6d6a72")
DARK = mat("dark", "#3b2a20")
NAVY = mat("navy", "#27345e")
BEAR = mat("bear", "#c48a54", 0.95)
BEAR_L = mat("bear_light", "#e8c79a", 0.95)
METAL = mat("metal", "#d8d4cc", 0.35)
# 光るもの（ブラウザ側で名前を見て色・強さを差し替える）
SKY = mat("sky", "#1c2a5c", 1.0, glow=1.0)
MOON = mat("moon", "#fff3c4", 1.0, glow=1.0)
STAR = mat("star", "#fff6b8", 1.0, glow=1.0)
HILL = mat("hill", "#141d42", 1.0, glow=1.0)
HOUSE_WIN = mat("house_window", "#ffcf6b", 1.0, glow=1.0)
BULB = mat("bulb", "#ffe2a0", 1.0, glow=1.0)
NIGHTLIGHT = mat("nightlight", "#ffb86b", 1.0, glow=1.0)
ROBOT_EYE = mat("robot_eye", "#9df2ff", 1.0, glow=1.0)
CURTAIN = mat("curtain", "#e6b85c", 0.9, two_sided=True)
BLANKET = mat("blanket", "#5b8fd6", 0.9)
RUG_A = mat("rug_a", "#d96a5b", 1.0)
RUG_B = mat("rug_b", "#f3d9a6", 1.0)

# ---------- 形づくりの道具 ----------
_parts = []


def _finish(o, material, bevel=0.0, seg=1, thin=1.0):
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = False
    if ROUND:
        # 角は必ず丸める：指定がなければ細い辺の2割ほど、指定があれば少し太らせて3段で丸く
        bevel = min(max(bevel * 1.5, thin * 0.2), thin * 0.45, 0.35) if thin >= 0.05 else 0.0
        seg = 3
    if bevel:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = seg
        mod.limit_method = "ANGLE"
    _parts.append(o)
    return o


def box(size, loc, material, rot=(0, 0, 0), bevel=0.0, seg=1):
    """size=(x,y,z) の箱。loc は箱の中心。"""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return _finish(o, material, bevel, seg, thin=min(size))


def cyl(r1, r2, h, at, material, verts=12, bevel=0.0, rot=(0, 0, 0)):
    """at=底の中心。rot で傾けるときは底の中心を支点に傾く。"""
    e = Euler(rot)
    c = Vector(at) + e.to_matrix() @ Vector((0, 0, h / 2))
    if ROUND and verts >= 10:
        verts = 20  # 丸い物はちゃんと丸く（6角・8角はデザインなのでそのまま）
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=h, location=c, rotation=rot)
    return _finish(bpy.context.object, material, bevel, thin=min(max(r1, r2) * 1.2, h))


def ball(r, loc, material, scale=(1, 1, 1), sub=2):
    if ROUND:
        sub = 3 if r * max(scale) >= 0.5 else 2
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return _finish(o, material)


def torus(R, r, loc, material, rot=(0, 0, 0), major=12, minor=5):
    if ROUND:
        major, minor = max(major, 16), max(minor, 6)
    bpy.ops.mesh.primitive_torus_add(major_segments=major, minor_segments=minor, major_radius=R, minor_radius=r,
                                     location=loc, rotation=rot)
    return _finish(bpy.context.object, material)


def mesh(verts, faces, material, loc=(0, 0, 0), rot=(0, 0, 0)):
    me = bpy.data.meshes.new("m")
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new("m", me)
    scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = rot
    return _finish(o, material)


def star_shape(r, depth, material, loc, rot=(0, 0, 0), points=5):
    """-Y 正面の星（XZ 平面に描いて Y 方向に厚み）。"""
    vs, n = [], points * 2
    for y in (-depth / 2, depth / 2):
        for i in range(n):
            a = math.pi / 2 + i * math.pi / points
            rr = r if i % 2 == 0 else r * 0.45
            vs.append((rr * math.cos(a), y, rr * math.sin(a)))
    fs = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    fs += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh(vs, fs, material, loc, rot)


def zigzag(w, h, folds, amp, material, loc):
    """カーテン用のひだ付きの布（-Y 正面）。"""
    vs, fs = [], []
    for i in range(folds + 1):
        x = -w / 2 + w * i / folds
        y = -amp if i % 2 else 0
        vs += [(x, y, 0), (x, y, h)]
    for i in range(folds):
        a = i * 2
        fs.append((a, a + 2, a + 3, a + 1))
    return mesh(vs, fs, material, loc)


PROPS = []


def prop(name):
    """ここまでに作った部品を1つの小物にまとめる（原点=足元）。"""
    global _parts
    bpy.ops.object.select_all(action="DESELECT")
    for o in _parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = _parts[0]
    bpy.ops.object.convert(target="MESH")
    if len(_parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = name
    o.data.name = name
    if ROUND:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    _parts = []
    PROPS.append(o)
    return o


def book_at(w, d, h, cover, x=0, y=0, z=0, rz=0.0):
    """寝かせた本。w=横, d=縦, h=厚み。背は -X 側。"""
    e = Euler((0, 0, rz))
    def p(v):
        q = e.to_matrix() @ Vector(v)
        return (q.x + x, q.y + y, q.z + z)
    box((w, d, h), p((0, 0, h / 2)), cover, rot=(0, 0, rz), bevel=0.03)
    box((w - 0.08, d + 0.02, h - 0.12), p((0.06, 0, h / 2)), CREAM, rot=(0, 0, rz))
    box((w + 0.02, 0.12, h + 0.01), p((0, d * 0.28, h / 2)), YELLOW, rot=(0, 0, rz))


# ============================================================
# 机の上の物（盤面の障害物にもなる）
# ============================================================
book_at(1.9, 2.9, 0.42, RED)
prop("book_red")
book_at(1.9, 2.9, 0.42, BLUE)
prop("book_blue")
book_at(1.9, 2.9, 0.42, GREEN)
prop("book_green")

# ノート（リングとじ）
box((1.9, 2.9, 0.16), (0, 0, 0.08), TEAL, bevel=0.02)
box((1.1, 0.7, 0.02), (0.15, 0.6, 0.17), CREAM)
for i in range(9):
    torus(0.09, 0.025, (-0.86, -1.2 + i * 0.3, 0.1), METAL, rot=(math.pi / 2, 0, 0), major=6, minor=3)
prop("notebook")

# 筆箱
box((0.9, 2.9, 0.55), (0, 0, 0.275), ORANGE, bevel=0.14, seg=2)
box((0.06, 2.6, 0.04), (0, 0, 0.56), DARK)
box((0.14, 0.2, 0.06), (0, 1.15, 0.58), METAL)
prop("pencil_case")

# マグカップ
cyl(0.42, 0.45, 0.9, (0, 0, 0), WHITE, verts=12, bevel=0.03)
cyl(0.37, 0.37, 0.02, (0, 0, 0.89), mat("cocoa", "#6b4226"), verts=12)
cyl(0.44, 0.46, 0.2, (0, 0, 0.3), RED, verts=12)
torus(0.24, 0.06, (0.52, 0, 0.46), WHITE, rot=(math.pi / 2, 0, 0), major=8, minor=4)
prop("mug")

# まくら（ゴール）
box((2.6, 1.6, 0.6), (0, 0, 0.34), WHITE, bevel=0.26, seg=2)
box((2.64, 0.12, 0.5), (0, -0.5, 0.34), mat("pillow_stripe", "#a9c8f0", 0.9), bevel=0.05)
box((2.64, 0.12, 0.5), (0, 0.5, 0.34), MATS["pillow_stripe"], bevel=0.05)
prop("pillow")

# 消しゴム・定規・クレヨン
box((0.5, 0.9, 0.3), (0, 0, 0.15), WHITE, bevel=0.04)
box((0.52, 0.5, 0.32), (0, -0.1, 0.16), BLUE)
prop("eraser")
box((0.6, 4.0, 0.06), (0, 0, 0.03), YELLOW, bevel=0.01)
for i in range(13):
    box((0.2 if i % 2 == 0 else 0.12, 0.02, 0.01), (-0.2, -1.8 + i * 0.3, 0.065), DARK)
prop("ruler")
for i, (m, rz, x, y) in enumerate([(RED, 0.3, 0, 0), (BLUE, -0.5, 0.5, 0.3), (GREEN, 1.3, -0.3, 0.7), (YELLOW, 0.9, 0.7, -0.5)]):
    r = (math.pi / 2, 0, rz)
    cyl(0.09, 0.09, 0.9, (x, y, 0.09), m, verts=6, rot=r)
    e = Euler(r).to_matrix()
    tip = Vector((x, y, 0.09)) + e @ Vector((0, 0, 0.9))
    cyl(0.09, 0.02, 0.2, tip, m, verts=6, rot=r)
    band = Vector((x, y, 0.09)) + e @ Vector((0, 0, 0.25))
    cyl(0.095, 0.095, 0.35, band, CREAM, verts=6, rot=r)
prop("crayons")

# ============================================================
# 机のまわりの物（未開放エリアや壁ぎわに置く）
# ============================================================
# 電気スタンド
cyl(0.9, 0.8, 0.22, (0, 0, 0), TEAL, verts=12, bevel=0.04)
cyl(0.1, 0.1, 2.6, (0, 0, 0.2), METAL, verts=6, rot=(0, math.radians(-18), 0))
j1 = Vector((0, 0, 0.2)) + Euler((0, math.radians(-18), 0)).to_matrix() @ Vector((0, 0, 2.6))
ball(0.16, j1, TEAL, sub=1)
cyl(0.09, 0.09, 2.0, j1, METAL, verts=6, rot=(0, math.radians(55), 0))
j2 = j1 + Euler((0, math.radians(55), 0)).to_matrix() @ Vector((0, 0, 2.0))
ball(0.16, j2, TEAL, sub=1)
shade_rot = (0, math.radians(150), 0)
cyl(0.25, 0.85, 0.9, j2, TEAL, verts=12, rot=shade_rot)
bulb_pos = j2 + Euler(shade_rot).to_matrix() @ Vector((0, 0, 0.7))
ball(0.3, bulb_pos, BULB, sub=1)
lamp = prop("desk_lamp")
lamp["bulb"] = list(bulb_pos)

# ペン立て
cyl(0.6, 0.55, 1.4, (0, 0, 0), BLUE, verts=8, bevel=0.03)
cyl(0.5, 0.5, 0.02, (0, 0, 1.38), DARK, verts=8)
for i, m in enumerate([YELLOW, RED, GREEN, ORANGE, PURPLE]):
    a = i * 1.3
    rx, ry = math.radians(8 + 3 * i) * math.cos(a), math.radians(8 + 3 * i) * math.sin(a)
    base = (0.22 * math.cos(a), 0.22 * math.sin(a), 0.2)
    hgt = 1.9 + 0.15 * (i % 3)
    cyl(0.085, 0.085, hgt, base, m, verts=6, rot=(rx, ry, 0))
    top = Vector(base) + Euler((rx, ry, 0)).to_matrix() @ Vector((0, 0, hgt))
    cyl(0.085, 0.085, 0.14, top, PINK, verts=6, rot=(rx, ry, 0))
prop("pencil_cup")

# 積んだ本
z = 0
for cover, w, d, h, rz in [(PURPLE, 2.2, 3.0, 0.5, 0.05), (YELLOW, 2.0, 2.8, 0.4, -0.2), (RED, 1.8, 2.6, 0.45, 0.15), (TEAL, 1.5, 2.2, 0.3, -0.1)]:
    book_at(w, d, h, cover, z=z, rz=rz)
    z += h
prop("book_stack")

# 立てた本の列（-Y 正面、壁ぎわ用）
x = -2.3
for cover, t, hgt, dep in [(RED, 0.5, 3.0, 2.2), (BLUE, 0.4, 2.6, 2.0), (YELLOW, 0.6, 3.2, 2.2), (GREEN, 0.45, 2.8, 2.1),
                           (PURPLE, 0.5, 3.0, 2.2), (ORANGE, 0.4, 2.5, 1.9), (TEAL, 0.55, 3.1, 2.2)]:
    box((t, dep, hgt), (x + t / 2, 0, hgt / 2), cover, bevel=0.03)
    box((t - 0.1, dep - 0.1, 0.04), (x + t / 2, 0.06, hgt), CREAM)
    box((t + 0.01, 0.02, 0.3), (x + t / 2, -dep / 2, hgt * 0.75), YELLOW if cover is not YELLOW else RED)
    x += t + 0.02
box((0.45, 2.1, 2.8), (x + 0.75, 0, 1.33), RED, rot=(0, math.radians(-22), 0), bevel=0.03)
prop("book_row")

# 地球儀
cyl(0.8, 0.7, 0.2, (0, 0, 0), WOOD_D, verts=12, bevel=0.03)
cyl(0.09, 0.09, 0.6, (0, 0, 0.2), WOOD_D, verts=6)
g = ball(1.15, (0, 0, 2.0), BLUE, sub=2)
g.data.materials.append(GREEN)
for p in g.data.polygons:
    c = p.center
    if math.sin(c.x * 2.3 + 1.0) + math.cos(c.y * 2.9) + math.sin(c.z * 2.1 + 2) > 0.9:
        p.material_index = 1
g.rotation_euler = (0, math.radians(20), 0)
torus(1.3, 0.06, (0, 0, 2.0), METAL, rot=(math.pi / 2, 0, 0), major=14, minor=4)
prop("globe")

# くまのぬいぐるみ（すわり）
ball(0.85, (0, 0, 0.8), BEAR, scale=(1, 0.9, 1.0))
ball(0.5, (0, -0.6, 0.75), BEAR_L, scale=(1, 0.5, 1.05), sub=1)
ball(0.66, (0, -0.05, 1.95), BEAR)
ball(0.26, (0, -0.58, 1.82), BEAR_L, scale=(1.2, 0.9, 0.9), sub=1)
ball(0.08, (0, -0.8, 1.88), DARK, sub=1)
ball(0.07, (-0.25, -0.58, 2.1), DARK, sub=1)
ball(0.07, (0.25, -0.58, 2.1), DARK, sub=1)
for s in (-1, 1):
    ball(0.26, (s * 0.5, 0, 2.5), BEAR, scale=(1, 0.6, 1), sub=1)
    ball(0.14, (s * 0.5, -0.1, 2.5), BEAR_L, scale=(1, 0.6, 1), sub=1)
    ball(0.33, (s * 0.85, -0.25, 1.05), BEAR, scale=(0.8, 1.0, 1.4), sub=1)
    ball(0.38, (s * 0.55, -0.85, 0.36), BEAR, scale=(0.9, 1.5, 0.9), sub=1)
    ball(0.2, (s * 0.55, -1.38, 0.38), BEAR_L, scale=(1, 0.4, 1), sub=1)
prop("teddy")

# ロボット
box((1.2, 0.8, 1.2), (0, 0, 1.3), TEAL, bevel=0.06)
box((0.7, 0.05, 0.5), (0, -0.41, 1.35), CREAM)
for i, m in enumerate([RED, YELLOW, GREEN]):
    box((0.14, 0.04, 0.14), (-0.2 + i * 0.2, -0.44, 1.35), m)
box((1.0, 0.8, 0.8), (0, 0, 2.4), GREY, bevel=0.06)
for s in (-1, 1):
    box((0.24, 0.05, 0.24), (s * 0.25, -0.41, 2.45), ROBOT_EYE)
    box((0.26, 0.4, 1.0), (s * 0.78, 0, 1.3), GREY, bevel=0.04)
    ball(0.2, (s * 0.78, 0, 0.75), RED, sub=1)
    box((0.4, 0.5, 0.6), (s * 0.32, 0, 0.4), GREY, bevel=0.04)
    box((0.48, 0.75, 0.22), (s * 0.32, -0.1, 0.11), RED, bevel=0.04)
    box((0.12, 0.3, 0.3), (s * 0.56, 0, 2.4), RED)
cyl(0.04, 0.04, 0.4, (0, 0, 2.8), METAL, verts=6)
ball(0.12, (0, 0, 3.25), RED, sub=1)
prop("robot")

# ロケット
cyl(0.5, 0.55, 0.4, (0, 0, 0.5), WHITE, verts=10)
cyl(0.55, 0.5, 1.5, (0, 0, 0.9), WHITE, verts=10)
cyl(0.5, 0.0, 0.9, (0, 0, 2.4), RED, verts=10)
cyl(0.56, 0.56, 0.15, (0, 0, 2.25), RED, verts=10)
cyl(0.25, 0.25, 0.1, (0, -0.5, 1.55), BLUE, verts=8, rot=(math.pi / 2, 0, 0))
cyl(0.3, 0.42, 0.3, (0, 0, 0.2), GREY_D, verts=10)
for i in range(3):
    a = math.pi / 2 + i * 2 * math.pi / 3
    mesh([(0.45, -0.05, 1.3), (0.45, -0.05, 0.45), (1.05, -0.05, 0.0), (1.05, -0.05, 0.5),
          (0.45, 0.05, 1.3), (0.45, 0.05, 0.45), (1.05, 0.05, 0.0), (1.05, 0.05, 0.5)],
         [(0, 1, 2, 3), (7, 6, 5, 4), (0, 3, 7, 4), (3, 2, 6, 7), (2, 1, 5, 6), (1, 0, 4, 5)], RED, rot=(0, 0, a))
prop("rocket")

# 車
box((1.1, 2.2, 0.5), (0, 0, 0.5), RED, bevel=0.1, seg=2)
box((0.9, 1.1, 0.45), (0, 0.15, 0.95), mat("car_glass", "#bfe3f5", 0.3), bevel=0.1)
box((0.95, 0.9, 0.05), (0, 0.15, 1.2), RED, bevel=0.02)
for sx in (-1, 1):
    for sy in (-1, 1):
        cyl(0.3, 0.3, 0.22, (sx * 0.48, sy * 0.7, 0.3), DARK, verts=10, rot=(0, sx * math.pi / 2, 0))
        cyl(0.14, 0.14, 0.24, (sx * 0.48, sy * 0.7, 0.3), YELLOW, verts=6, rot=(0, sx * math.pi / 2, 0))
    box((0.2, 0.06, 0.14), (sx * 0.32, -1.1, 0.55), YELLOW)
prop("toy_car")

# 輪っか積み
cyl(0.85, 0.8, 0.2, (0, 0, 0), WOOD_L, verts=12, bevel=0.04)
cyl(0.1, 0.08, 2.1, (0, 0, 0.2), WOOD_L, verts=8)
ball(0.17, (0, 0, 2.35), WOOD_L, sub=1)
for i, m in enumerate([RED, ORANGE, YELLOW, GREEN, BLUE]):
    torus(0.58 - i * 0.075, 0.19 - i * 0.012, (0, 0, 0.4 + i * 0.36), m, major=12, minor=6)
prop("ring_stacker")

# ボール
b = ball(0.8, (0, 0, 0.8), RED, sub=2)
for m in (YELLOW, BLUE, WHITE):
    b.data.materials.append(m)
for p in b.data.polygons:
    a = math.atan2(p.center.y, p.center.x)
    p.material_index = 3 if abs(p.center.z) > 0.72 else int((a + math.pi) / (math.pi / 3)) % 3
prop("ball")

# たいこ
cyl(0.9, 0.9, 1.0, (0, 0, 0.1), RED, verts=12)
cyl(0.96, 0.96, 0.14, (0, 0, 0), YELLOW, verts=12, bevel=0.03)
cyl(0.96, 0.96, 0.14, (0, 0, 1.0), YELLOW, verts=12, bevel=0.03)
cyl(0.84, 0.84, 0.03, (0, 0, 1.13), CREAM, verts=12)
for i in range(12):
    a0, a1 = i * math.pi / 6, (i + 1) * math.pi / 6
    z0, z1 = (0.16, 0.98) if i % 2 == 0 else (0.98, 0.16)
    p0 = Vector((0.92 * math.cos(a0), 0.92 * math.sin(a0), z0))
    p1 = Vector((0.92 * math.cos(a1), 0.92 * math.sin(a1), z1))
    d = p1 - p0
    cyl(0.025, 0.025, d.length, p0, CREAM, verts=4, rot=d.to_track_quat("Z", "Y").to_euler())
prop("drum")

# きのこの常夜灯
cyl(0.55, 0.5, 0.18, (0, 0, 0), WOOD_L, verts=10, bevel=0.03)
cyl(0.32, 0.26, 0.9, (0, 0, 0.18), NIGHTLIGHT, verts=10)
cap = ball(0.95, (0, 0, 1.0), RED, scale=(1, 1, 0.75), sub=2)
bpy.context.view_layer.objects.active = cap
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.bisect(plane_co=(0, 0, 1.02), plane_no=(0, 0, -1), clear_inner=False, clear_outer=True, use_fill=True)
bpy.ops.object.mode_set(mode="OBJECT")
for a, zz, r in [(0.3, 1.55, 0.16), (2.2, 1.45, 0.14), (4.1, 1.5, 0.15), (5.4, 1.3, 0.12), (1.2, 1.25, 0.11), (3.2, 1.22, 0.12)]:
    rr = 0.95 * math.sqrt(max(0, 1 - ((zz - 1.0) / 0.71) ** 2)) - 0.02
    ball(r, (rr * math.cos(a), rr * math.sin(a), zz), NIGHTLIGHT, scale=(1, 1, 0.6), sub=1)
prop("mushroom_light")

# 目ざまし時計
cyl(0.7, 0.7, 0.45, (0, 0.22, 0.85), RED, verts=12, rot=(math.pi / 2, 0, 0), bevel=0.04)
cyl(0.58, 0.58, 0.03, (0, -0.24, 0.85), CREAM, verts=12, rot=(math.pi / 2, 0, 0))
box((0.05, 0.03, 0.4), (0, -0.28, 1.02), DARK)
box((0.3, 0.03, 0.05), (0.13, -0.28, 0.85), DARK)
for s in (-1, 1):
    ball(0.26, (s * 0.45, 0, 1.55), METAL, scale=(1, 1, 0.8), sub=1)
    cyl(0.06, 0.04, 0.35, (s * 0.4, 0, 0.0), METAL, verts=6, rot=(0, s * math.radians(-20), 0))
box((0.5, 0.06, 0.06), (0, 0, 1.78), METAL)
prop("alarm_clock")

# 壁に貼る光る星
star_shape(0.5, 0.06, STAR, (0, -0.03, 0.5))
prop("star")

# ============================================================
# 部屋の大物
# ============================================================
# 夜の窓（幅8・高さ9、-Y 正面、原点=壁との接点の下端）
W, H = 8.0, 9.0
box((W, 0.04, H), (0, -0.04, H / 2), SKY)
cyl(0.95, 0.95, 0.04, (1.9, -0.06, 6.6), MOON, verts=16, rot=(math.pi / 2, 0, 0))
cyl(0.2, 0.2, 0.04, (1.6, -0.11, 6.9), mat("moon_shade", "#f1dc9c", 1.0, glow=1.0), verts=8, rot=(math.pi / 2, 0, 0))
cyl(0.13, 0.13, 0.04, (2.25, -0.11, 6.3), MATS["moon_shade"], verts=8, rot=(math.pi / 2, 0, 0))
for sx, sz, sr in [(-3.0, 7.6, 0.12), (-1.6, 6.3, 0.09), (-0.4, 8.0, 0.1), (-2.6, 4.9, 0.08), (0.6, 5.4, 0.1),
                   (3.3, 8.2, 0.09), (3.2, 4.6, 0.08), (-1.0, 4.3, 0.07), (0.9, 7.2, 0.07), (-3.4, 6.2, 0.07)]:
    cyl(sr, sr, 0.03, (sx, -0.07, sz), STAR, verts=4, rot=(math.pi / 2, 0, 0))
# 遠くの丘と家
cyl(4.2, 4.2, 0.04, (-2.2, -0.07, -2.3), HILL, verts=20, rot=(math.pi / 2, 0, 0))
cyl(3.6, 3.6, 0.04, (2.6, -0.08, -2.1), HILL, verts=20, rot=(math.pi / 2, 0, 0))
for hx, hz, hw, hh in [(-2.3, 1.9, 0.9, 0.7), (-1.1, 1.75, 0.7, 0.9), (2.4, 1.5, 1.0, 0.7)]:
    box((hw, 0.04, hh), (hx, -0.1, hz + hh / 2), HILL)
    mesh([(-hw * 0.65, 0, 0), (hw * 0.65, 0, 0), (0, 0, hw * 0.55)], [(0, 1, 2)], HILL, loc=(hx, -0.12, hz + hh))
    box((0.2, 0.04, 0.22), (hx - hw * 0.18, -0.13, hz + hh * 0.5), HOUSE_WIN)
# 窓枠
FR = 0.5
for sx in (-1, 1):
    box((FR, 0.5, H + FR), (sx * W / 2, -0.25, H / 2), WHITE, bevel=0.05)
box((W + FR, 0.5, FR), (0, -0.25, H), WHITE, bevel=0.05)
box((W + FR, 0.5, FR), (0, -0.25, 0), WHITE, bevel=0.05)
box((0.26, 0.36, H), (0, -0.2, H / 2), WHITE)
box((W, 0.36, 0.26), (0, -0.2, H * 0.52), WHITE)
box((W + 1.6, 1.1, 0.3), (0, -0.55, -0.35), WHITE, bevel=0.05)
# カーテン
cyl(0.12, 0.12, W + 4.4, (-(W + 4.4) / 2, -0.75, H + 1.0), WOOD_D, verts=8, rot=(0, math.pi / 2, 0))
for sx in (-1, 1):
    ball(0.26, (sx * (W + 4.4) / 2, -0.75, H + 1.0), WOOD_D, sub=1)
    zigzag(2.6, H + 1.6, 8, 0.32, CURTAIN, (sx * (W / 2 + 0.9), -0.6, -0.7))
    box((2.5, 0.5, 0.3), (sx * (W / 2 + 0.9), -0.72, 3.2), RED, bevel=0.05)
prop("window")

# 壁の棚（幅10）
box((10, 1.8, 0.3), (0, -0.9, 0.15), WOOD, bevel=0.04)
for sx in (-1, 1):
    mesh([(-0.12, 0, 0), (-0.12, -1.4, 0), (-0.12, 0, -1.4), (0.12, 0, 0), (0.12, -1.4, 0), (0.12, 0, -1.4)],
         [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], WOOD_D, loc=(sx * 3.8, 0, 0))
prop("shelf")

# ポスター2種（-Y 正面）
box((4.4, 0.16, 5.4), (0, -0.08, 2.7), WOOD_L, bevel=0.04)
box((3.9, 0.04, 4.9), (0, -0.17, 2.7), NAVY)
cyl(0.9, 0.9, 0.03, (-0.4, -0.2, 2.5), ORANGE, verts=14, rot=(math.pi / 2, 0, 0))
box((2.9, 0.03, 0.16), (-0.4, -0.22, 2.5), YELLOW, rot=(0, math.radians(20), 0))
star_shape(0.4, 0.03, YELLOW, (1.1, -0.2, 4.2))
star_shape(0.22, 0.03, WHITE, (-1.2, -0.2, 4.4))
star_shape(0.18, 0.03, WHITE, (1.3, -0.2, 1.0))
prop("poster_space")
box((5.4, 0.16, 4.0), (0, -0.08, 2.0), WHITE, bevel=0.04)
box((4.9, 0.04, 3.5), (0, -0.17, 2.0), mat("poster_sky", "#9fd4ee"))
cyl(0.55, 0.55, 0.03, (1.4, -0.2, 2.9), YELLOW, verts=12, rot=(math.pi / 2, 0, 0))
mesh([(-2.45, 0, 0), (0.6, 0, 0), (-0.9, 0, 2.2)], [(0, 1, 2)], GREEN, loc=(0, -0.2, 0.25))
mesh([(-0.6, 0, 0), (2.45, 0, 0), (1.1, 0, 1.6)], [(0, 1, 2)], TEAL, loc=(0, -0.22, 0.25))
prop("poster_hills")

# ベッド（幅12・長さ22、頭が +Y 側、床置き）
box((12, 22, 1.6), (0, 0, 2.4), WOOD, bevel=0.1)
for sx in (-1, 1):
    for sy in (-1, 1):
        box((0.9, 0.9, 1.7), (sx * 5.4, sy * 10.4, 0.85), WOOD_D, bevel=0.06)
box((12.4, 0.9, 8.0), (0, 11.2, 4.0), WOOD, bevel=0.2, seg=2)
box((12.4, 0.9, 4.2), (0, -11.2, 2.1), WOOD, bevel=0.2, seg=2)
box((11.4, 21, 1.5), (0, 0, 3.9), CREAM, bevel=0.3, seg=2)
box((11.8, 13.5, 1.0), (0, -3.6, 4.5), BLANKET, bevel=0.3, seg=2)
box((11.9, 2.2, 1.1), (0, 3.9, 4.55), WHITE, bevel=0.3, seg=2)
prop("bed")

# 丸いラグ
for i, (r, m) in enumerate([(9.0, RUG_A), (7.4, RUG_B), (5.6, RUG_A), (3.6, RUG_B), (1.6, RUG_A)]):
    cyl(r, r, 0.08 + i * 0.01, (0, 0, 0), m, verts=28)
prop("rug")

# おもちゃ箱
box((8, 5, 3.6), (0, 0, 1.8), BLUE, bevel=0.12)
box((8.3, 5.3, 0.9), (0, 0.3, 4.3), RED, rot=(math.radians(-14), 0, 0), bevel=0.12)
for sx in (-1, 1):
    box((0.5, 5.1, 3.7), (sx * 2.6, 0, 1.82), YELLOW)
star_shape(0.9, 0.1, YELLOW, (0, -2.52, 1.9))
prop("toy_chest")


# ============================================================
# B案（ベッド横の床・月明かり）用：1マス = 約10cm の床の世界
# ============================================================
SKIN = mat("skin", "#f2c7a2", 0.9)
HAIR = mat("hair", "#6b4226", 0.9)
PAJAMA = mat("pajama", "#9cc3ee", 0.9)
STONE = mat("stone", "#e9dfc8")
STONE_D = mat("stone_dark", "#b9ad94")
DUST = mat("dust", "#6f6880", 1.0)
BUG_EYE = mat("bug_eye", "#fff2b0", 1.0, glow=1.0)
GHOST = mat("ghost", "#cfe6ff", 0.6, glow=0.35)
VOID = mat("void", "#0a0812", 1.0)

# ベッドと眠る子（長さ21=X方向・頭が -X、幅10、部屋側の正面が -Y）
for sx in (-1, 1):
    for sy in (-1, 1):
        box((0.9, 0.9, 1.6), (sx * 9.8, sy * 4.4, 0.8), WOOD_D, bevel=0.06)
box((21, 10, 1.4), (0, 0, 2.2), WOOD, bevel=0.1)
box((0.9, 10.4, 8.4), (-10.7, 0, 4.2), WOOD, bevel=0.25, seg=2)
box((0.9, 10.4, 4.6), (10.7, 0, 2.3), WOOD, bevel=0.25, seg=2)
for sy in (-1, 1):
    ball(0.6, (-10.7, sy * 4.9, 8.7), WOOD_D, sub=1)
    ball(0.5, (10.7, sy * 4.9, 4.9), WOOD_D, sub=1)
box((20, 9.4, 1.5), (0, 0, 3.6), CREAM, bevel=0.3, seg=2)
box((4.4, 6.8, 1.1), (-7.6, 0, 4.85), WHITE, bevel=0.45, seg=2)            # まくら
box((13.8, 9.9, 1.0), (2.9, 0, 4.6), BLANKET, bevel=0.3, seg=2)            # ふとん
box((1.3, 9.95, 1.05), (-4.2, 0, 4.62), WHITE, bevel=0.3, seg=2)           # 折り返し
ball(1.0, (1.5, 0.3, 4.9), BLANKET, scale=(5.6, 2.7, 1.25))                # 体のふくらみ
box((6.4, 0.45, 2.6), (0.2, -5.05, 3.6), BLANKET, bevel=0.15)              # 垂れたふとん
mesh([(-3.0, -5.25, 2.5), (3.4, -5.25, 2.5), (3.9, -8.6, 0.02), (-3.5, -8.6, 0.02), (-3.0, -4.9, 2.3), (3.4, -4.9, 2.3), (3.9, -8.6, 0.0), (-3.5, -8.6, 0.0)],
     [(0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3), (1, 2, 6, 5)], BLANKET)    # 床まで届くすそ（敵の登り口）
ball(1.45, (-7.3, -0.5, 6.0), SKIN)                                         # 頭
ball(1.56, (-7.75, 0.15, 6.2), HAIR)                                        # 髪
for dx in (-0.55, 0.45):
    box((0.42, 0.08, 0.1), (-7.1 + dx, -1.72, 6.25), DARK, rot=(math.radians(35), 0, 0))
ball(0.2, (-7.05, -1.88, 5.8), mat("cheek", "#f0a090", 0.9), sub=1)
cyl(0.5, 0.45, 2.6, (-4.9, -3.3, 4.9), PAJAMA, verts=8, rot=(math.radians(115), 0, 0))  # たれた腕
ball(0.45, (-4.9, -5.75, 3.65), SKIN, sub=1)
prop("bed_child")


def turret_base():
    R = math.pi / 8
    cyl(0.44, 0.40, 0.78, (0, 0, 0), STONE, verts=8, bevel=0.03, rot=(0, 0, R))
    cyl(0.48, 0.48, 0.12, (0, 0, 0.78), STONE_D, verts=8, bevel=0.02, rot=(0, 0, R))
    cyl(0.36, 0.36, 0.02, (0, 0, 0.9), DARK, verts=8, rot=(0, 0, R))
    for i in range(8):
        a = i * math.pi / 4 + R
        if abs(math.sin(a) + 0.92) < 0.2:
            continue  # 正面はあけておく
        box((0.1, 0.2, 0.16), (0.42 * math.cos(a), 0.42 * math.sin(a), 0.98), STONE, rot=(0, 0, a))
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        box((0.06, 0.06, 0.95), (0.4 * math.cos(a), 0.4 * math.sin(a), 1.36), WOOD)
    cyl(0.58, 0.55, 0.07, (0, 0, 1.82), RED, verts=8, rot=(0, 0, R))
    cyl(0.55, 0.0, 0.5, (0, 0, 1.89), RED, verts=8, rot=(0, 0, R))
    box((0.025, 0.025, 0.36), (0, 0, 2.5), WOOD)
    box((0.2, 0.02, 0.13), (0.11, 0, 2.6), YELLOW)
    box((0.3, 0.03, 0.34), (0, -0.44, 0.52), YELLOW)
    star_shape(0.1, 0.02, RED, (0, -0.46, 0.5))
    box((0.22, 0.06, 0.3), (0, 0.42, 0.2), WOOD, bevel=0.02)


# くまの弓兵が中から撃つタワー
turret_base()
ball(0.24, (0, 0.02, 1.02), BEAR, scale=(1, 0.9, 1.1), sub=1)
ball(0.2, (0, -0.02, 1.4), BEAR)
ball(0.09, (0, -0.19, 1.36), BEAR_L, sub=1)
ball(0.028, (0, -0.27, 1.38), DARK, sub=1)
for sx in (-1, 1):
    ball(0.08, (sx * 0.15, 0.0, 1.58), BEAR, scale=(1, 0.6, 1), sub=1)
    ball(0.024, (sx * 0.08, -0.19, 1.46), DARK, sub=1)
ball(0.07, (-0.2, -0.26, 1.16), BEAR, scale=(1, 2.2, 1), sub=1)
ball(0.07, (0.18, -0.1, 1.16), BEAR, scale=(1.4, 1.4, 1), sub=1)
box((0.3, 0.04, 0.09), (0, -0.18, 1.24), RED)
torus(0.26, 0.018, (-0.2, -0.44, 1.18), WOOD_D, rot=(0, math.pi / 2, 0), major=10, minor=3)
box((0.012, 0.012, 0.5), (-0.2, -0.36, 1.18), CREAM)
box((0.02, 0.5, 0.02), (-0.2, -0.5, 1.18), WOOD_L)
cyl(0.035, 0.0, 0.08, (-0.2, -0.75, 1.18), GREY, verts=4, rot=(math.pi / 2, 0, 0))
prop("turret_bear")

# ロボットが中から撃つタワー
turret_base()
box((0.36, 0.28, 0.36), (0, 0.02, 1.08), TEAL, bevel=0.03)
box((0.32, 0.26, 0.26), (0, 0, 1.43), GREY, bevel=0.03)
for sx in (-1, 1):
    box((0.08, 0.02, 0.08), (sx * 0.08, -0.14, 1.45), ROBOT_EYE)
    box((0.05, 0.1, 0.1), (sx * 0.18, 0, 1.43), RED)
box((0.02, 0.02, 0.12), (0, 0, 1.6), METAL)
ball(0.04, (0, 0, 1.68), RED, sub=1)
cyl(0.09, 0.11, 0.42, (0.0, -0.12, 1.12), RED, verts=8, rot=(math.pi / 2, 0, 0))
cyl(0.07, 0.07, 0.02, (0.0, -0.54, 1.12), DARK, verts=8, rot=(math.pi / 2, 0, 0))
prop("turret_robot")

# ホコリ虫
d = ball(0.3, (0, 0, 0.32), DUST, sub=2)
for v in d.data.vertices:
    v.co = v.co * (0.82 + random.random() * 0.42)
for sx in (-1, 1):
    ball(0.055, (sx * 0.11, -0.27, 0.36), BUG_EYE, sub=1)
    ball(0.06, (sx * 0.14, -0.08, 0.04), DARK, sub=1)
    ball(0.06, (sx * 0.14, 0.14, 0.04), DARK, sub=1)
prop("dust_bug")

# お化け
ball(0.3, (0, 0, 0.78), GHOST, scale=(1, 1, 1.15))
cyl(0.33, 0.3, 0.42, (0, 0, 0.36), GHOST, verts=10)
for i in range(5):
    a = i * 2 * math.pi / 5
    cyl(0.14, 0.0, 0.24, (0.19 * math.cos(a), 0.19 * math.sin(a), 0.36), GHOST, verts=5, rot=(math.pi, 0, 0))
for sx in (-1, 1):
    ball(0.05, (sx * 0.11, -0.27, 0.84), NAVY, scale=(1, 0.6, 1.4), sub=1)
ball(0.09, (-0.36, -0.05, 0.62), GHOST, scale=(1.3, 0.8, 0.8), sub=1)
ball(0.09, (0.36, -0.05, 0.66), GHOST, scale=(1.3, 0.8, 0.8), sub=1)
prop("ghost")

# スリッパ
box((0.95, 2.3, 0.18), (0, 0, 0.09), CREAM, bevel=0.08, seg=2)
sl = ball(0.5, (0, -0.5, 0.18), BLUE, scale=(1.0, 1.35, 0.85))
prop("slipper")

# 木馬
box((2.6, 0.9, 1.0), (0, 0, 2.1), CREAM, bevel=0.15, seg=2)
box((0.8, 0.8, 1.5), (-1.3, 0, 2.9), CREAM, rot=(0, math.radians(-25), 0), bevel=0.1)
box((1.3, 0.75, 0.7), (-1.9, 0, 3.6), CREAM, rot=(0, math.radians(20), 0), bevel=0.1)
box((0.25, 0.3, 1.3), (-1.0, 0, 3.4), WOOD_D, rot=(0, math.radians(-25), 0))
for sy in (-1, 1):
    box((0.12, 0.1, 0.3), (-1.5, sy * 0.25, 4.05), CREAM)
    ball(0.07, (-2.0, sy * 0.38, 3.75), DARK, sub=1)
    for sx in (-1, 1):
        box((0.28, 0.24, 1.6), (sx * 0.95, sy * 0.36, 1.0), CREAM, rot=(0, sx * math.radians(-14), 0))
    for i in range(5):  # ゆりかごの足（弧を5本の板で）
        a = math.radians(-36 + i * 18)
        box((0.95, 0.2, 0.2), (2.75 * math.sin(a), sy * 0.36, 2.9 - 2.75 * math.cos(a)), RED, rot=(0, -a, 0))
box((1.0, 0.96, 0.25), (0.1, 0, 2.65), RED, bevel=0.06)
box((0.2, 0.2, 0.9), (1.4, 0, 2.2), WOOD_D, rot=(0, math.radians(35), 0))
prop("rocking_horse")

# ドア（-Y 正面、幅9・高さ20）
box((9.8, 0.5, 20.4), (0, -0.05, 10.2), WHITE, bevel=0.06)
box((8.6, 0.3, 19.6), (0, -0.25, 9.8), WOOD_L, bevel=0.05)
for zc, hh in [(14.0, 8.5), (4.8, 7.0)]:
    box((6.4, 0.1, hh), (0, -0.42, zc), WOOD, bevel=0.05)
ball(0.45, (3.3, -0.75, 9.6), YELLOW, sub=1)
box((9.4, 0.25, 0.12), (0, -0.3, 0.06), VOID)
prop("door")

# 洋服だんす（片方の戸が少しあいて中がまっくら。敵の出どころ）
box((12, 5, 19), (0, -2.5, 10.2), WOOD, bevel=0.12)
box((12.5, 5.4, 0.6), (0, -2.6, 19.9), WOOD_D, bevel=0.1)
for sx in (-1, 1):
    box((0.8, 0.8, 0.8), (sx * 5.3, -0.7, 0.4), WOOD_D)
    box((0.8, 0.8, 0.8), (sx * 5.3, -4.4, 0.4), WOOD_D)
box((11.0, 0.2, 17.6), (0, -5.02, 10.2), VOID)
box((5.5, 0.3, 17.6), (-2.75, -5.15, 10.2), WOOD_L, bevel=0.06)
ball(0.3, (-0.8, -5.45, 10.0), YELLOW, sub=1)
dr = box((5.5, 0.3, 17.6), (2.75 + 2.75 * (1 - math.cos(math.radians(38))), -5.15 - 2.75 * math.sin(math.radians(38)), 10.2), WOOD_L,
         rot=(0, 0, math.radians(38)), bevel=0.06)
box((11.2, 0.3, 0.12), (0, -5.0, 0.86), VOID)
prop("wardrobe")

# 本だな
box((10, 3.4, 0.5), (0, -1.7, 0.25), WOOD, bevel=0.05)
for sx in (-1, 1):
    box((0.5, 3.4, 16), (sx * 4.75, -1.7, 8), WOOD, bevel=0.05)
box((10, 0.3, 16), (0, -0.15, 8), WOOD_D)
cols = [RED, BLUE, YELLOW, GREEN, PURPLE, ORANGE, TEAL, CREAM, PINK]
for k, zs in enumerate([4.0, 8.0, 12.0, 16.0]):
    box((10, 3.4, 0.4), (0, -1.7, zs - 0.2), WOOD, bevel=0.05)
    if k == 3:
        break
    x = -4.3
    while x < 4.0 - (2.6 if k == 1 else 0):
        t = 0.4 + random.random() * 0.35
        hgt = 2.3 + random.random() * 1.0
        box((t, 2.4, hgt), (x + t / 2, -1.9, zs + hgt / 2), random.choice(cols), bevel=0.03)
        x += t + 0.04
ball(1.0, (3.0, -1.8, 9.0), BLUE, sub=2)
prop("bookcase")

# 学習机といす・ナイトテーブル
box((14, 7, 0.6), (0, -3.5, 7.4), WOOD_L, bevel=0.08)
for sx in (-1, 1):
    box((0.7, 6.4, 7.1), (sx * 6.5, -3.5, 3.55), WOOD)
box((4.4, 6.2, 4.6), (4.2, -3.5, 4.8), WOOD, bevel=0.05)
for zc in (6.0, 3.9):
    box((3.8, 0.2, 1.7), (4.2, -6.65, zc), WOOD_L, bevel=0.04)
    ball(0.22, (4.2, -6.85, zc), YELLOW, sub=1)
box((13.4, 0.4, 4), (0, -0.3, 5.0), WOOD)
prop("desk_small")
box((4.4, 4.4, 0.5), (0, 0, 4.4), TEAL, bevel=0.1)
for sx in (-1, 1):
    for sy in (-1, 1):
        box((0.5, 0.5, 4.2 if sy < 0 else 9.5), (sx * 1.8, sy * 1.8, 2.1 if sy < 0 else 4.75), WOOD_L, bevel=0.04)
box((4.1, 0.5, 2.6), (0, 1.8, 7.9), TEAL, bevel=0.1)
prop("chair")
box((5, 5, 5.2), (0, 0, 2.9), WOOD, bevel=0.1)
box((5.4, 5.4, 0.4), (0, 0, 5.7), WOOD_D, bevel=0.08)
for sx in (-1, 1):
    for sy in (-1, 1):
        box((0.6, 0.6, 0.4), (sx * 2.0, sy * 2.0, 0.2), WOOD_D)
box((4.2, 0.2, 1.9), (0, -2.55, 4.1), WOOD_L, bevel=0.04)
ball(0.25, (0, -2.8, 4.1), YELLOW, sub=1)
prop("nightstand")

# ---------- 「5つの夜」用：積み木と掃除機 ----------
# 積み木：1マスぶん（0.92×0.92、高さ0.6＝上におもちゃが乗る高さ）。色はブラウザ側で block_paint を差し替える。
BLOCK_PAINT = mat("block_paint", "#e8615a", 0.55)
BLOCK_WOOD = mat("block_wood", "#ecd3a4", 0.75)


def toy_block(top):
    box((0.92, 0.92, 0.6), (0, 0, 0.3), BLOCK_PAINT, bevel=0.06)
    for i in range(4):  # 横の面は木の色の板をはめこんだ見た目
        a = i * math.pi / 2
        box((0.62, 0.02, 0.34), (0.455 * math.sin(a), -0.455 * math.cos(a), 0.3), BLOCK_WOOD, rot=(0, 0, a))
    box((0.64, 0.64, 0.02), (0, 0, 0.6), BLOCK_WOOD)
    if top == "star":
        o = star_shape(0.25, 0.025, BLOCK_PAINT, (0, 0, 0.6175), rot=(math.pi / 2, 0, 0))
        o.modifiers.clear()  # 薄いので角は丸めない
        bm = bmesh.new()     # 面の表裏をそろえる（上から見える面なので）
        bm.from_mesh(o.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
    elif top == "circle":
        cyl(0.2, 0.2, 0.025, (0, 0, 0.605), BLOCK_PAINT, verts=20)
    else:
        cyl(0.25, 0.25, 0.025, (0, 0.02, 0.605), BLOCK_PAINT, verts=3, rot=(0, 0, math.pi / 6))


for _n, _t in (("toy_block_a", "star"), ("toy_block_b", "circle"), ("toy_block_c", "tri")):
    toy_block(_t)
    prop(_n)

# 夜中に動く掃除機（ボス）。-Y が正面。本体と、首（ホース＋吸い口）を別の小物にして首だけ振れるようにする
VAC = mat("vac_body", "#cf463d", 0.4)
VAC_D = mat("vac_dark", "#2a2d3a", 0.55)
VAC_HOSE = mat("vac_hose", "#8d94a8", 0.5)
VAC_EYE = mat("vac_eye", "#fff2a8", 1.0, glow=1.0)

ball(0.5, (0, 0.1, 0.5), VAC, scale=(0.85, 1.15, 0.8), sub=3)
cyl(0.36, 0.4, 0.16, (0, 0.1, 0.06), VAC_D, verts=16, bevel=0.03)          # 底のバンパー
for sx in (-1, 1):
    cyl(0.31, 0.31, 0.13, (sx * 0.37, 0.3, 0.31), VAC_D, verts=16, bevel=0.03, rot=(0, sx * math.pi / 2, 0))
    cyl(0.13, 0.13, 0.03, (sx * 0.49, 0.3, 0.31), YELLOW, verts=12, rot=(0, sx * math.pi / 2, 0))
    ball(0.105, (sx * 0.2, -0.365, 0.63), VAC_EYE, sub=2)                    # 光る目（ライト）
    box((0.24, 0.1, 0.06), (sx * 0.2, -0.4, 0.745), VAC_D, rot=(0.25, -sx * 0.42, 0), bevel=0.02)  # つり上がった眉
ball(0.09, (0, -0.3, 0.09), VAC_D, sub=1)                                    # 前の小さな車輪
torus(0.2, 0.045, (0, 0.18, 0.86), VAC_D, rot=(0, math.pi / 2, 0))           # 取っ手
cyl(0.09, 0.09, 0.05, (0, -0.16, 0.86), YELLOW, verts=12, bevel=0.015)       # スイッチ
cyl(0.11, 0.11, 0.08, (0, -0.44, 0.36), VAC_D, verts=12, rot=(math.pi / 2, 0, 0))  # ホースの付け根
# しっぽ＝電源コードとプラグ
_cord = [(0.62, 0.34), (0.78, 0.26), (0.9, 0.34), (1.02, 0.46), (1.12, 0.4)]
for (y0, z0), (y1, z1) in zip(_cord, _cord[1:]):
    cyl(0.028, 0.028, math.hypot(y1 - y0, z1 - z0) + 0.02, (0, y0, z0), VAC_D, verts=6, rot=(math.atan2(-(y1 - y0), z1 - z0), 0, 0))
box((0.14, 0.1, 0.12), (0, 1.16, 0.39), CREAM, bevel=0.03)
for sx in (-1, 1):
    box((0.02, 0.09, 0.04), (sx * 0.035, 1.25, 0.39), METAL)
prop("vacuum_body")

# 首：じゃばらのホースが持ち上がって、前の吸い口（口）につながる
_hose = [(-0.5, 0.37), (-0.6, 0.5), (-0.7, 0.6), (-0.81, 0.63), (-0.91, 0.57), (-0.99, 0.45), (-1.04, 0.31), (-1.07, 0.17)]
for i, ((y0, z0), (y1, z1)) in enumerate(zip(_hose, _hose[1:])):
    r = 0.085 if i % 2 == 0 else 0.07
    cyl(r, r, math.hypot(y1 - y0, z1 - z0) + 0.03, (0, y0, z0), VAC_HOSE, verts=10, rot=(math.atan2(-(y1 - y0), z1 - z0), 0, 0))
for (y0, z0) in _hose[1:-1]:
    ball(0.088, (0, y0, z0), VAC_HOSE, sub=1)
box((1.0, 0.34, 0.17), (0, -1.12, 0.095), VAC_D, bevel=0.05)                # 吸い口
box((0.3, 0.2, 0.1), (0, -1.08, 0.2), VAC_D, bevel=0.04)
box((0.8, 0.03, 0.085), (0, -1.288, 0.075), VOID)                            # 口の中
for i in range(6):                                                           # 歯（ブラシ）
    box((0.075, 0.03, 0.045), (-0.325 + i * 0.13, -1.295, 0.1 if i % 2 == 0 else 0.092), CREAM)
box((0.84, 0.05, 0.03), (0, -1.28, 0.128), VAC)                              # 上くちびる
prop("vacuum_neck")

# ---------- 書き出し ----------
tris = 0
for o in PROPS:
    o.data.calc_loop_triangles()
    tris += len(o.data.loop_triangles)
print(f"props={len(PROPS)} triangles={tris}")
bpy.ops.export_scene.gltf(filepath=str(OUT / "room.glb"), export_format="GLB", use_selection=False,
                          export_apply=True, export_yup=True, export_extras=True)

# ---------- 見本画像（小物を並べて撮る） ----------
if "--no-render" in sys.argv:
    sys.exit(0)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#f4f2ec"), 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.55
sun_d = bpy.data.lights.new("sun", "SUN")
sun_d.energy = 2.6
sun_d.angle = math.radians(8)
sun = bpy.data.objects.new("sun", sun_d)
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
scene.collection.objects.link(sun)
bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -0.01))
ground = bpy.context.object
ground.data.materials.append(mat("sheet_ground", "#f4f2ec"))
cam_d = bpy.data.cameras.new("cam")
cam_d.type = "ORTHO"
cam = bpy.data.objects.new("cam", cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def shoot(names, cols, pitch, fname, wall=()):
    by = {o.name: o for o in PROPS}
    for o in PROPS:
        o.location = (0, 0, -500)
    rows = math.ceil(len(names) / cols)
    for i, n in enumerate(names):
        o = by[n]
        o.location = ((i % cols - (cols - 1) / 2) * pitch, -(i // cols - (rows - 1) / 2) * pitch, 0)
        if n in wall:
            o.rotation_euler = (0, 0, math.radians(-25))
    target = Vector((0, 0, pitch * 0.3))
    a, e, d = math.radians(-62), math.radians(36), 200
    cam.location = target + Vector((d * math.cos(e) * math.cos(a), d * math.cos(e) * math.sin(a), d * math.sin(e)))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam_d.ortho_scale = cols * pitch * 1.12
    cam_d.clip_end = 1000
    scene.render.resolution_x = 1600
    scene.render.resolution_y = int(1600 * (rows * 0.62 + 0.75) / cols)
    scene.render.filepath = str(OUT / fname)
    bpy.ops.render.render(write_still=True)
    for o in PROPS:
        o.rotation_euler = (0, 0, 0)


if "--yoru" in sys.argv:
    shoot(["toy_block_a", "toy_block_b", "toy_block_c", "turret_bear"], 4, 2.0, "sheet_yoru.png")
    for o in PROPS:
        o.location = (0, 0, -500)
    by = {o.name: o for o in PROPS}
    by["vacuum_body"].location = by["vacuum_neck"].location = (0, 0, 0)
    for (a, fn) in ((-62, "vac_front.png"), (-150, "vac_side.png")):
        target = Vector((0, -0.1, 0.4))
        a, e, d = math.radians(a), math.radians(30), 200
        cam.location = target + Vector((d * math.cos(e) * math.cos(a), d * math.cos(e) * math.sin(a), d * math.sin(e)))
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam_d.ortho_scale = 3.4
        scene.render.resolution_x, scene.render.resolution_y = 900, 700
        scene.render.filepath = str(OUT / fn)
        bpy.ops.render.render(write_still=True)
    sys.exit(0)
if "--compare" in sys.argv:
    shoot(["teddy", "mug", "book_stack", "desk_lamp", "rocket", "robot", "globe", "toy_car"], 4, 4.6, "sheet_compare.png")
    sys.exit(0)
small = ["book_red", "book_blue", "notebook", "pencil_case", "mug", "pillow", "eraser", "ruler", "crayons", "desk_lamp",
         "pencil_cup", "book_stack", "book_row", "globe", "teddy", "robot", "rocket", "toy_car", "ring_stacker", "ball",
         "drum", "mushroom_light", "alarm_clock", "star"]
shoot(small, 6, 5.2, "sheet_small.png")
big = ["window", "shelf", "poster_space", "poster_hills", "bed", "rug", "toy_chest", "bed_child", "door", "wardrobe", "bookcase",
       "desk_small", "chair", "nightstand", "rocking_horse"]
shoot(big, 5, 24, "sheet_big.png", wall=("window", "shelf", "poster_space", "poster_hills", "door", "wardrobe", "bookcase", "desk_small"))
shoot(["turret_bear", "turret_robot", "dust_bug", "ghost", "slipper"], 5, 2.6, "sheet_chara.png")
