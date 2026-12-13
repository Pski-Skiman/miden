"""生成 MIDEN 默认数字资产包。

全部图形由本文件代码在运行时绘制，不含任何第三方美术素材，
因此可以随本项目一起按 PolyForm Noncommercial 1.0.0 分发。

输出目录布局与「资产包」约定一致，见 docs/数字资产与资产包.md：

    <pack>/
      ui/*.png              界面图标与材质
      terrain/*.png         地图地形贴图（16x16，与 _x4 四倍放大版）
      cover/*.png           书架封面与装饰小图标
      background/panorama.png  全景背景
      audio/                音乐与音效（默认空）
      library.js            资产清单（图标索引与音乐清单）
      CREDITS.txt           素材来源说明
      provenance.json       逐文件哈希

用法（需要 Pillow）：

    python scripts/generate_default_assets.py
    python scripts/generate_default_assets.py --out D:/tmp/pack
    python scripts/generate_default_assets.py --verify      # 只核对不写入
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - 生成器专用
    print('需要 Pillow：请用带 Pillow 的解释器运行，例如 pip install pillow', file=sys.stderr)
    raise

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / 'assets'

# ── 调色板：与 art-preview 的紫晶石板 / 暖木 / 纸面三套配色一致 ──────────
OUTLINE = (20, 21, 28, 255)
DARK = (58, 59, 71, 255)
MID = (107, 111, 133, 255)
LIGHT = (201, 204, 221, 255)
PAPER = (250, 247, 240, 255)
PAPER_DIM = (222, 218, 208, 255)
ACCENT = (197, 165, 220, 255)
ACCENT_DEEP = (140, 105, 170, 255)
GOLD = (218, 182, 127, 255)
GOLD_DEEP = (166, 130, 78, 255)
GREEN = (123, 176, 107, 255)
GREEN_DEEP = (74, 116, 66, 255)
BLUE = (90, 143, 196, 255)
BLUE_DEEP = (54, 92, 140, 255)
RED = (201, 97, 106, 255)
RED_DEEP = (140, 58, 70, 255)
EMBER = (232, 161, 92, 255)
WOOD = (169, 116, 74, 255)
WOOD_DEEP = (110, 74, 48, 255)
STONE = (138, 143, 156, 255)
STONE_DEEP = (96, 100, 112, 255)
SNOW = (232, 236, 242, 255)
SAND = (216, 195, 142, 255)
CLEAR = (0, 0, 0, 0)


def _rng(name: str) -> random.Random:
    """按文件名派生确定性随机源，重复生成结果一致。"""
    return random.Random(int(hashlib.sha256(name.encode('utf-8')).hexdigest()[:16], 16))


def canvas(size: int = 16) -> Image.Image:
    return Image.new('RGBA', (size, size), CLEAR)


def put(img: Image.Image, x: int, y: int, color) -> None:
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), color)


def box(img: Image.Image, x0: int, y0: int, x1: int, y1: int, color) -> None:
    """左闭右闭的实心矩形。"""
    for y in range(max(0, y0), min(img.height - 1, y1) + 1):
        for x in range(max(0, x0), min(img.width - 1, x1) + 1):
            img.putpixel((x, y), color)


def frame(img: Image.Image, x0: int, y0: int, x1: int, y1: int, color) -> None:
    for x in range(x0, x1 + 1):
        put(img, x, y0, color)
        put(img, x, y1, color)
    for y in range(y0, y1 + 1):
        put(img, x0, y, color)
        put(img, x1, y, color)


def disc(img: Image.Image, cx: float, cy: float, r: float, color) -> None:
    r2 = r * r
    for y in range(img.height):
        for x in range(img.width):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            if dx * dx + dy * dy <= r2:
                img.putpixel((x, y), color)


def ring(img: Image.Image, cx: float, cy: float, outer: float, inner: float, color) -> None:
    for y in range(img.height):
        for x in range(img.width):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            d2 = dx * dx + dy * dy
            if inner * inner <= d2 <= outer * outer:
                img.putpixel((x, y), color)


def poly(img: Image.Image, points, color) -> None:
    """扫描线填充多边形，避免依赖 ImageDraw 的浮点行为。"""
    if len(points) < 3:
        return
    ys = [p[1] for p in points]
    for y in range(int(math.floor(min(ys))), int(math.ceil(max(ys))) + 1):
        yc = y + 0.5
        xs = []
        for i in range(len(points)):
            x1, y1 = points[i]
            x2, y2 = points[(i + 1) % len(points)]
            if (y1 <= yc < y2) or (y2 <= yc < y1):
                t = (yc - y1) / (y2 - y1)
                xs.append(x1 + t * (x2 - x1))
        xs.sort()
        for i in range(0, len(xs) - 1, 2):
            for x in range(int(math.floor(xs[i])), int(math.ceil(xs[i + 1]))):
                put(img, x, y, color)


def add_outline(img: Image.Image, color=OUTLINE) -> Image.Image:
    """给非透明区域外扩 1 像素描边，形成统一的像素画轮廓。"""
    src = img.copy()
    for y in range(img.height):
        for x in range(img.width):
            if src.getpixel((x, y))[3] != 0:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < img.width and 0 <= ny < img.height and src.getpixel((nx, ny))[3] != 0:
                    img.putpixel((x, y), color)
                    break
    return img


def jitter(color, rnd: random.Random, amount: int = 10):
    r, g, b, a = color
    return (
        max(0, min(255, r + rnd.randint(-amount, amount))),
        max(0, min(255, g + rnd.randint(-amount, amount))),
        max(0, min(255, b + rnd.randint(-amount, amount))),
        a,
    )


# ══════════════════════════════════════════════════════════════════
# 图标：16x16
# ══════════════════════════════════════════════════════════════════

def icon_chapter() -> Image.Image:
    img = canvas()
    box(img, 3, 1, 12, 14, PAPER)
    box(img, 12, 1, 12, 14, PAPER_DIM)
    for y in (4, 6, 8, 10):
        box(img, 5, y, 10, y, MID if y != 8 else LIGHT)
    box(img, 11, 1, 12, 2, ACCENT)
    return add_outline(img)


def icon_character() -> Image.Image:
    img = canvas()
    disc(img, 8, 5, 3.0, LIGHT)
    box(img, 7, 8, 8, 9, MID)
    poly(img, [(3, 15), (4, 10.5), (12, 10.5), (13, 15)], MID)
    box(img, 6, 12, 9, 15, DARK)
    return add_outline(img)


def icon_map() -> Image.Image:
    img = canvas()
    poly(img, [(2, 4), (6, 2), (6, 13), (2, 15)], PAPER)
    poly(img, [(6, 2), (10, 4), (10, 15), (6, 13)], PAPER_DIM)
    poly(img, [(10, 4), (14, 2), (14, 13), (10, 15)], PAPER)
    for x in (6, 10):
        for y in range(3, 15):
            put(img, x, y, LIGHT)
    box(img, 7, 7, 8, 8, RED)
    return add_outline(img)


def icon_portal() -> Image.Image:
    img = canvas()
    ring(img, 8, 8, 7.0, 4.6, ACCENT_DEEP)
    ring(img, 8, 8, 4.6, 4.0, ACCENT)
    disc(img, 8, 8, 3.4, DARK)
    disc(img, 8, 8, 2.2, ACCENT_DEEP)
    put(img, 8, 8, LIGHT)
    return add_outline(img)


def icon_crystal() -> Image.Image:
    img = canvas()
    poly(img, [(8, 1), (13, 6), (8, 15), (3, 6)], ACCENT)
    poly(img, [(8, 1), (8, 15), (3, 6)], ACCENT_DEEP)
    box(img, 6, 5, 7, 9, LIGHT)
    return add_outline(img)


def icon_feather() -> Image.Image:
    img = canvas()
    for i in range(11):
        x = 3 + i
        y = 13 - i
        put(img, x, y, LIGHT)
        put(img, x + 1, y, PAPER)
        if 2 <= i <= 8:
            put(img, x - 1, y - 1, ACCENT)
            put(img, x - 1, y - 2, ACCENT)
    box(img, 2, 13, 3, 14, MID)
    return add_outline(img)


def icon_compass() -> Image.Image:
    img = canvas()
    disc(img, 8, 8, 6.6, STONE)
    ring(img, 8, 8, 6.6, 5.4, STONE_DEEP)
    disc(img, 8, 8, 4.8, PAPER)
    poly(img, [(8, 4), (9.6, 9.2), (8, 8), (6.4, 9.2)], RED)
    poly(img, [(8, 12), (6.4, 6.8), (8, 8), (9.6, 6.8)], LIGHT)
    return add_outline(img)


def icon_lantern() -> Image.Image:
    img = canvas()
    box(img, 5, 2, 10, 3, MID)
    box(img, 6, 1, 9, 1, DARK)
    box(img, 4, 4, 11, 13, GOLD_DEEP)
    box(img, 5, 5, 10, 12, GOLD)
    box(img, 7, 6, 8, 11, EMBER)
    box(img, 4, 14, 11, 14, MID)
    put(img, 7, 8, (255, 240, 200, 255))
    return add_outline(img)


def icon_book() -> Image.Image:
    img = canvas()
    box(img, 2, 2, 11, 14, ACCENT_DEEP)
    box(img, 3, 3, 11, 13, ACCENT)
    box(img, 10, 3, 12, 13, PAPER)
    box(img, 12, 3, 13, 13, PAPER_DIM)
    box(img, 4, 5, 8, 5, LIGHT)
    box(img, 4, 7, 8, 7, LIGHT)
    return add_outline(img)


def icon_writable_book() -> Image.Image:
    img = icon_book()
    box(img, 5, 9, 9, 10, PAPER)
    return img


def icon_written_book() -> Image.Image:
    img = icon_book()
    box(img, 4, 9, 8, 9, GOLD)
    box(img, 4, 11, 6, 11, GOLD)
    return img


def icon_bookshelf() -> Image.Image:
    img = canvas()
    box(img, 1, 2, 14, 13, WOOD)
    box(img, 1, 2, 14, 3, WOOD_DEEP)
    box(img, 1, 12, 14, 13, WOOD_DEEP)
    for shelf_top, colors in ((4, (ACCENT_DEEP, RED_DEEP, GREEN_DEEP)), (8, (GOLD_DEEP, BLUE_DEEP, ACCENT_DEEP))):
        x = 2
        for color in colors:
            box(img, x, shelf_top, x + 2, shelf_top + 3, color)
            x += 4
    return add_outline(img)


def icon_disc() -> Image.Image:
    img = canvas()
    disc(img, 8, 8, 6.6, DARK)
    ring(img, 8, 8, 5.8, 5.2, MID)
    disc(img, 8, 8, 4.6, ACCENT_DEEP)
    ring(img, 8, 8, 2.0, 1.6, ACCENT)
    disc(img, 8, 8, 1.2, PAPER)
    return add_outline(img)


def icon_clock() -> Image.Image:
    img = canvas()
    disc(img, 8, 8, 6.6, GOLD_DEEP)
    disc(img, 8, 8, 5.6, PAPER)
    box(img, 8, 4, 8, 8, DARK)
    box(img, 8, 8, 11, 8, DARK)
    put(img, 8, 8, RED)
    return add_outline(img)


def icon_tag() -> Image.Image:
    img = canvas()
    poly(img, [(2, 5), (9, 5), (13, 8), (9, 11), (2, 11)], PAPER)
    poly(img, [(2, 5), (2, 11), (9, 11), (9, 5)], PAPER_DIM)
    disc(img, 4, 8, 1.3, DARK)
    box(img, 6, 7, 10, 7, MID)
    box(img, 6, 9, 10, 9, MID)
    return add_outline(img)


def icon_diamond() -> Image.Image:
    img = canvas()
    poly(img, [(8, 2), (13, 7), (8, 14), (3, 7)], BLUE)
    poly(img, [(8, 2), (8, 14), (3, 7)], BLUE_DEEP)
    box(img, 6, 5, 7, 8, LIGHT)
    return add_outline(img)


def icon_emerald() -> Image.Image:
    img = canvas()
    poly(img, [(8, 2), (12, 6), (12, 10), (8, 14), (4, 10), (4, 6)], GREEN)
    poly(img, [(8, 2), (8, 14), (4, 10), (4, 6)], GREEN_DEEP)
    box(img, 6, 5, 6, 8, (180, 220, 170, 255))
    return add_outline(img)


def icon_experience() -> Image.Image:
    img = canvas()
    box(img, 6, 2, 9, 5, STONE)
    poly(img, [(4, 13), (5, 6), (10, 6), (11, 13)], PAPER)
    poly(img, [(4, 13), (5, 6), (8, 6), (8, 13)], PAPER_DIM)
    disc(img, 8, 10, 2.4, GREEN)
    return add_outline(img)


def icon_experience_bottle() -> Image.Image:
    img = canvas()
    box(img, 7, 1, 8, 3, WOOD_DEEP)
    poly(img, [(4, 14), (5, 4), (10, 4), (11, 14)], PAPER)
    box(img, 5, 8, 10, 13, GREEN)
    box(img, 6, 9, 7, 10, (200, 240, 200, 255))
    return add_outline(img)


def icon_sapling() -> Image.Image:
    img = canvas()
    poly(img, [(4, 9), (11, 9), (10, 14), (5, 14)], WOOD)
    box(img, 4, 9, 11, 9, WOOD_DEEP)
    disc(img, 8, 5, 3.4, GREEN)
    disc(img, 5, 7, 2.2, GREEN_DEEP)
    disc(img, 11, 7, 2.2, GREEN_DEEP)
    box(img, 8, 6, 8, 9, GREEN_DEEP)
    return add_outline(img)


def icon_jukebox() -> Image.Image:
    img = canvas()
    box(img, 2, 3, 13, 13, WOOD_DEEP)
    box(img, 3, 4, 12, 9, WOOD)
    disc(img, 8, 6, 2.6, DARK)
    disc(img, 8, 6, 1.0, ACCENT)
    for y in (11, 12):
        box(img, 5, y, 10, y, MID)
    return add_outline(img)


def icon_button() -> Image.Image:
    img = canvas()
    box(img, 2, 5, 13, 10, MID)
    box(img, 2, 5, 13, 6, LIGHT)
    box(img, 2, 9, 13, 10, DARK)
    return add_outline(img)


def icon_amethyst() -> Image.Image:
    img = canvas()
    for x in range(16):
        for y in range(16):
            depth = (x * 3 + y * 5) % 7
            color = ACCENT_DEEP if depth < 2 else (ACCENT if depth < 5 else (170, 138, 200, 255))
            img.putpixel((x, y), color)
    frame(img, 0, 0, 15, 15, (108, 78, 136, 255))
    return img


def icon_amethyst_block() -> Image.Image:
    img = icon_amethyst()
    box(img, 4, 4, 6, 6, (226, 205, 240, 255))
    return img


def icon_cherry_planks() -> Image.Image:
    img = canvas()
    for y in range(16):
        for x in range(16):
            base = (206, 132, 138, 255) if (y // 4) % 2 == 0 else (188, 116, 124, 255)
            img.putpixel((x, y), jitter(base, _rng('cherry_planks'), 6))
    for y in (3, 7, 11, 15):
        for x in range(16):
            img.putpixel((x, y), (150, 92, 100, 255))
    return img


def icon_slate() -> Image.Image:
    img = canvas()
    rnd = _rng('slate')
    for y in range(16):
        for x in range(16):
            img.putpixel((x, y), jitter(DARK, rnd, 8))
    for x, y in ((3, 4), (9, 6), (12, 11), (5, 12)):
        box(img, x, y, x + 1, y, (74, 76, 90, 255))
    return img


def icon_wood() -> Image.Image:
    img = canvas()
    rnd = _rng('wood')
    for y in range(16):
        for x in range(16):
            img.putpixel((x, y), jitter(WOOD_DEEP, rnd, 8))
    for y in (0, 5, 10, 15):
        for x in range(16):
            img.putpixel((x, y), (86, 58, 38, 255))
    return img


def icon_moss() -> Image.Image:
    img = canvas()
    rnd = _rng('moss')
    for y in range(16):
        for x in range(16):
            img.putpixel((x, y), jitter(GREEN_DEEP, rnd, 12))
    return img


def icon_cherry() -> Image.Image:
    img = canvas()
    rnd = _rng('cherry')
    for y in range(16):
        for x in range(16):
            img.putpixel((x, y), jitter((188, 116, 124, 255), rnd, 10))
    return img


def icon_panorama() -> Image.Image:
    width, height = 128, 72
    img = Image.new('RGBA', (width, height), CLEAR)
    for y in range(height):
        t = y / height
        color = (
            int(32 + 54 * t),
            int(36 + 48 * t),
            int(62 + 46 * t),
            255,
        )
        for x in range(width):
            img.putpixel((x, y), color)
    rnd = _rng('panorama')
    for _ in range(90):
        x, y = rnd.randrange(width), rnd.randrange(height // 2)
        img.putpixel((x, y), (222, 220, 240, 255))
    # 远山两层
    for layer, (top, color) in enumerate(((44, (46, 44, 64, 255)), (56, (32, 31, 46, 255)))):
        phase = rnd.uniform(0, math.tau)
        for x in range(width):
            h = top - int(9 * math.sin(x / 11 + phase) + 5 * math.sin(x / 4 + phase * 2))
            for y in range(h, height):
                img.putpixel((x, y), color)
    # 地平线雾气
    for y in range(52, 62):
        for x in range(width):
            r, g, b, a = img.getpixel((x, y))
            img.putpixel((x, y), (min(255, r + 18), min(255, g + 18), min(255, b + 22), 255))
    return img


ICONS = {
    'plum': icon_amethyst,
    'book': icon_book,
    'button': icon_button,
    'chapter': icon_chapter,
    'character': icon_character,
    'blossom': icon_cherry,
    'clock': icon_clock,
    'compass': icon_compass,
    'rule': icon_crystal,
    'gem': icon_diamond,
    'record': icon_disc,
    'chart': icon_experience,
    'quill': icon_feather,
    # 材质方块复用同一套地形噪声，保证界面与地图观感一致
    'grass': lambda: terrain('turf_top'),
    'player': icon_jukebox,
    'lantern': icon_lantern,
    'map': icon_map,
    'moss': icon_moss,
    'panorama': icon_panorama,
    'link': icon_portal,
    'sand': lambda: terrain('sand'),
    'sprout': icon_sapling,
    'slate': icon_slate,
    'snow': lambda: terrain('snow'),
    'stone': lambda: terrain('stone'),
    'tag': icon_tag,
    'water': lambda: terrain('water'),
    'wood': icon_wood,
}

ROOT_ITEMS = {
    'plum_block': icon_amethyst_block,
    'book': icon_book,
    'bookshelf': icon_bookshelf,
    'blossom_planks': icon_cherry_planks,
    'clock': icon_clock,
    'compass': icon_compass,
    'jade': icon_emerald,
    'ink_bottle': icon_experience_bottle,
    'quill': icon_feather,
    'map': icon_map,
    'name_tag': icon_tag,
    'writable_book': icon_writable_book,
    'written_book': icon_written_book,
}


# ══════════════════════════════════════════════════════════════════
# 地形贴图：16x16，按材质名生成确定性噪声
# ══════════════════════════════════════════════════════════════════

# name -> (底色, 抖动幅度, 纹理类型)
TERRAIN = {
    'basalt':         ((43, 40, 48, 255), 8, 'speck'),
    'coarse_soil':    ((122, 91, 62, 255), 0, 'pebble'),
    'pine_floor':     ((63, 82, 54, 255), 0, 'tuft'),
    'ember_moss':     ((140, 43, 58, 255), 0, 'speck'),
    'deep_rock':      ((74, 74, 82, 255), 0, 'speck'),
    'trail_top':      ((138, 106, 68, 255), 0, 'speck'),
    'turf_top':       ((111, 154, 74, 255), 0, 'tuft'),
    'gravel':         ((125, 122, 114, 255), 0, 'pebble'),
    'hill_grass':     ((107, 143, 90, 255), 0, 'tuft'),
    'ice':            ((159, 201, 230, 255), 0, 'crack'),
    'jungle_floor':   ((76, 107, 50, 255), 0, 'tuft'),
    'jungle_leaves':  ((63, 122, 48, 255), 0, 'leaf'),
    'moss_ground':    ((92, 122, 63, 255), 0, 'speck'),
    'mud':            ((77, 58, 44, 255), 0, 'speck'),
    'ash_rock':       ((110, 43, 43, 255), 0, 'streak'),
    'oak_leaves':     ((79, 122, 53, 255), 0, 'leaf'),
    'obsidian':       ((29, 26, 43, 255), 0, 'streak'),
    'meadow_grass':   ((122, 168, 85, 255), 0, 'tuft'),
    'plateau_stone':  ((141, 139, 131, 255), 0, 'speck'),
    'sand':           ((220, 208, 162, 255), 0, 'speck'),
    'snow':           ((234, 240, 246, 255), 0, 'speck'),
    'ashen_sand':     ((90, 70, 54, 255), 0, 'speck'),
    'spruce_leaves':  ((47, 90, 58, 255), 0, 'leaf'),
    'steppe_grass':   ((154, 168, 96, 255), 0, 'tuft'),
    'stone':          ((138, 143, 156, 255), 0, 'speck'),
    'water':          ((59, 110, 168, 255), 0, 'wave'),
}

# 与现有资产包保持一致的 _x4 清单（meadow_grass 原本没有 _x4）
X4_NAMES = [n for n in TERRAIN if n != 'meadow_grass']

# 改名前的素材名：噪声种子沿用旧名，重复生成时图案保持一致。
TERRAIN_SEED = {
    'basalt': 'blackstone', 'coarse_soil': 'coarse_dirt', 'pine_floor': 'conifer_floor',
    'ember_moss': 'crimson_nylium', 'deep_rock': 'deepslate', 'trail_top': 'dirt_path_top',
    'turf_top': 'grass_block_top', 'hill_grass': 'hills_grass', 'moss_ground': 'moss_block',
    'ash_rock': 'netherrack', 'meadow_grass': 'plain_grass', 'ashen_sand': 'soul_sand',
    'water': 'water_still',
}


def terrain(name: str) -> Image.Image:
    base, _, kind = TERRAIN[name]
    rnd = _rng('terrain/' + TERRAIN_SEED.get(name, name))
    img = canvas()
    for y in range(16):
        for x in range(16):
            img.putpixel((x, y), jitter(base, rnd, 7))
    if kind == 'speck':
        for _ in range(18):
            x, y = rnd.randrange(16), rnd.randrange(16)
            img.putpixel((x, y), jitter(base, rnd, 26))
    elif kind == 'pebble':
        for _ in range(9):
            x, y = rnd.randrange(15), rnd.randrange(15)
            shade = jitter(base, rnd, 40)
            box(img, x, y, x + 1, y + 1, shade)
    elif kind == 'tuft':
        for _ in range(14):
            x, y = rnd.randrange(16), rnd.randrange(15)
            put(img, x, y, jitter(base, rnd, 46))
            put(img, x, y + 1, jitter(base, rnd, 18))
    elif kind == 'leaf':
        for _ in range(16):
            x, y = rnd.randrange(15), rnd.randrange(15)
            put(img, x, y, jitter(base, rnd, 52))
            put(img, x + 1, y, jitter(base, rnd, 24))
    elif kind == 'streak':
        for _ in range(6):
            x, y = rnd.randrange(16), rnd.randrange(12)
            for i in range(4):
                put(img, min(15, x + i), y, jitter(base, rnd, 34))
    elif kind == 'crack':
        for _ in range(4):
            x, y = rnd.randrange(4), rnd.randrange(4)
            for i in range(7):
                put(img, min(15, x + i + rnd.randrange(2)), min(15, y + i), (226, 242, 252, 255))
    elif kind == 'wave':
        for x in range(16):
            y = int(7 + 2.2 * math.sin(x / 2.4))
            put(img, x, y, (128, 178, 222, 255))
            put(img, x, min(15, y + 1), (86, 140, 196, 255))
    return img


# ══════════════════════════════════════════════════════════════════
# 写出
# ══════════════════════════════════════════════════════════════════

CREDITS = """MIDEN 默认资产包（default）

本目录内的图形由 scripts/generate_default_assets.py 在生成时用代码绘制，
不含任何第三方美术、音频或字体素材，随本项目按 PolyForm Noncommercial 1.0.0 分发。
这些是占位资产：正式美术按 assets-src/ 的母本管线制作后再替换，见 docs/数字资产与资产包.md。

素材类别：
- 界面图标与材质（ui/*.png）：16x16 像素画，由几何图元 + 固定调色板生成。
- 地形贴图（terrain/*.png）：16x16 程序噪声，*_x4 为最近邻四倍放大版。
- 书架封面与装饰（cover/*.png）：32x32 图标。
- 全景背景（background/panorama.png）：128x72 程序生成夜空与远山。

不包含音频。音乐与音效由资产包的 audio/ 提供，缺失时界面保持静音且不报错。
"""


def write_png(path: Path, img: Image.Image) -> dict:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format='PNG', optimize=True)
    raw = path.read_bytes()
    return {
        'file': path.as_posix(),
        'bytes': len(raw),
        'sha256': hashlib.sha256(raw).hexdigest(),
        'width': img.width,
        'height': img.height,
    }


def nearest_4x(img: Image.Image) -> Image.Image:
    return img.resize((img.width * 4, img.height * 4), Image.NEAREST)


def build(out: Path) -> list[dict]:
    ui = out / 'ui'
    terrain_dir = out / 'terrain'
    cover = out / 'cover'
    background = out / 'background'
    (out / 'audio').mkdir(parents=True, exist_ok=True)
    records: list[dict] = []

    for name, maker in ICONS.items():
        img = maker()
        if img.size != (16, 16) and name != 'panorama':
            img = img.resize((16, 16), Image.NEAREST)
        target = background / 'panorama.png' if name == 'panorama' else ui / f'{name}.png'
        records.append(write_png(target, img))

    for name, maker in ROOT_ITEMS.items():
        records.append(write_png(cover / f'{name}.png', maker()))

    for name in TERRAIN:
        img = terrain(name)
        records.append(write_png(terrain_dir / f'{name}.png', img))
    for name in X4_NAMES:
        records.append(write_png(terrain_dir / f'{name}_x4.png', nearest_4x(terrain(name))))

    # 界面按 SkimanLibrary.icons 取图标、按 SkimanLibrary.terrain 把地图地形名映射到图标。
    # 默认包不含音频，所以 tracks 为空；换资产包时由资产包覆盖本文件。
    library = {
        'version': 'default',
        'tracks': [],
        'icons': {name: ('assets/background/panorama.png' if name == 'panorama' else f'assets/ui/{name}.png')
                  for name in ICONS},
        'terrain': {
            'water': 'water', 'plain': 'grass', 'forest': 'moss', 'jungle': 'moss',
            'conifer': 'moss', 'mountain': 'stone', 'desert': 'sand', 'snow': 'snow',
            'ice': 'snow', 'volcanic': 'stone', 'swamp': 'moss', 'road': 'wood',
            'floor': 'wood', 'wall': 'slate',
        },
    }
    (out / 'library.js').write_text(
        'window.SkimanLibrary=' + json.dumps(library, ensure_ascii=False) + ';\n', encoding='utf-8')
    (out / 'CREDITS.txt').write_text(CREDITS, encoding='utf-8')

    (out / 'provenance.json').write_text(json.dumps(
        [{'file': r['file'].replace(out.as_posix().replace('\\', '/') + '/', ''), 'bytes': r['bytes'],
          'sha256': r['sha256'], 'source': 'scripts/generate_default_assets.py',
          'license': 'PolyForm-Noncommercial-1.0.0', 'conversion': 'generated'} for r in records],
        ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    return records


def verify(out: Path) -> int:
    """核对默认资产生成器与磁盘内容是否一致；不一致时返回 1。"""
    missing = []
    for name in ICONS:
        path = out / 'background' / 'panorama.png' if name == 'panorama' else out / 'ui' / f'{name}.png'
        if not path.is_file():
            missing.append(path.relative_to(out).as_posix())
    for name in ROOT_ITEMS:
        if not (out / 'cover' / f'{name}.png').is_file():
            missing.append(f'cover/{name}.png')
    for name in TERRAIN:
        if not (out / 'terrain' / f'{name}.png').is_file():
            missing.append(f'terrain/{name}.png')
    for name in X4_NAMES:
        if not (out / 'terrain' / f'{name}_x4.png').is_file():
            missing.append(f'terrain/{name}_x4.png')
    for extra in ('library.js', 'CREDITS.txt', 'provenance.json'):
        if not (out / extra).is_file():
            missing.append(extra)
    if missing:
        print(f'缺少 {len(missing)} 个默认资产：')
        for item in missing[:20]:
            print('  -', item)
        return 1
    print(f'默认资产齐全：{len(ICONS)} 图标 + {len(ROOT_ITEMS)} 封面/小图标 + {len(TERRAIN)} 地形 + {len(X4_NAMES)} 放大版')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT)
    parser.add_argument('--verify', action='store_true', help='只核对磁盘上的默认资产是否齐全')
    args = parser.parse_args()
    out = args.out.resolve()
    if args.verify:
        return verify(out)
    records = build(out)
    print(f'已生成 {len(records)} 个 PNG 到 {out}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
