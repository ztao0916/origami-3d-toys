import os
import numpy as np
from PIL import Image

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "public", "assets", "textures")
os.makedirs(OUT_DIR, exist_ok=True)


def tileable_noise(size, octaves=4, seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    weight = 1.0
    total_w = 0.0
    for o in range(octaves):
        freq = 2 ** (o + 3)
        grid = rng.random((freq, freq)).astype(np.float32)
        tiled = np.tile(grid, (3, 3))
        img = Image.fromarray((tiled * 255).astype(np.uint8))
        up = img.resize((size * 3, size * 3), Image.Resampling.BICUBIC)
        arr = np.asarray(up, dtype=np.float32)[size:size * 2, size:size * 2] / 255.0
        acc += arr * weight
        total_w += weight
        weight *= 0.52
    return acc / total_w


def add_tileable_fibers(size=512, count=3600, seed=101):
    rng = np.random.default_rng(seed)
    canvas = np.zeros((size, size), dtype=np.float32)
    flecks = np.zeros((size, size), dtype=np.float32)
    for i in range(count):
        x0 = rng.uniform(0, size)
        y0 = rng.uniform(0, size)
        angle = rng.uniform(0, np.pi * 2)
        length = rng.uniform(5, 18)
        amp = rng.uniform(-1.0, 1.0) * 0.45
        steps = int(length)
        bend_dir = rng.uniform(-1.6, 1.6)
        for s in range(steps):
            t = s / max(1, steps - 1)
            bend = np.sin(t * np.pi) * bend_dir
            px = int(round(x0 + np.cos(angle) * s - np.sin(angle) * bend)) % size
            py = int(round(y0 + np.sin(angle) * s + np.cos(angle) * bend)) % size
            canvas[py, px] += amp
        if i % 7 == 0:
            fx = int(x0) % size
            fy = int(y0) % size
            flecks[fy, fx] -= rng.uniform(0.25, 0.55)
    return canvas, flecks


def main():
    size = 512
    base_noise = tileable_noise(size, octaves=5, seed=17)
    fine_grain = tileable_noise(size, octaves=3, seed=99)
    fibers, flecks = add_tileable_fibers(size, count=3800, seed=73)

    # Tactile cotton cardstock height field [0, 1]
    height = (
        0.44 * base_noise
        + 0.34 * fine_grain
        + 0.22 * np.clip(fibers * 0.5 + 0.5, 0.0, 1.0)
    )
    height = (height - height.min()) / (height.max() - height.min() + 1e-6)

    # Richer warm fiber albedo multiplier (centered ~232, range 198..255 + subtle cotton flecks)
    lum = 208.0 + height * 44.0 + flecks * 36.0
    r = np.clip(lum * 1.012, 0, 255).astype(np.uint8)
    g = np.clip(lum * 0.992, 0, 255).astype(np.uint8)
    b = np.clip(lum * 0.955, 0, 255).astype(np.uint8)
    albedo = np.stack([r, g, b], axis=-1)
    Image.fromarray(albedo).save(os.path.join(OUT_DIR, "tex_cardstock_fiber_albedo.png"))

    # Stronger tileable Normal map so paper tooth catches warm/cool grazing light
    strength = 4.2
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nz = np.ones_like(height)
    norm_len = np.sqrt(dx * dx + dy * dy + nz * nz)
    nx = (-dx / norm_len) * 0.5 + 0.5
    ny = (-dy / norm_len) * 0.5 + 0.5
    nz_u = (nz / norm_len) * 0.5 + 0.5
    normal_rgb = np.stack([
        np.clip(nx * 255, 0, 255).astype(np.uint8),
        np.clip(ny * 255, 0, 255).astype(np.uint8),
        np.clip(nz_u * 255, 0, 255).astype(np.uint8),
    ], axis=-1)
    Image.fromarray(normal_rgb).save(os.path.join(OUT_DIR, "tex_cardstock_fiber_normal.png"))

    # Matte cardstock roughness [0.89, 0.99]
    rough = np.clip((0.89 + (1.0 - height) * 0.10) * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(rough).save(os.path.join(OUT_DIR, "tex_cardstock_fiber_roughness.png"))

    src_atlas = os.environ.get("ATLAS_PAGE_SRC", "")
    if src_atlas and os.path.exists(src_atlas):
        im = Image.open(src_atlas).convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
        im.save(os.path.join(OUT_DIR, "tex_atlas_printed_page.png"))
        im.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(OUT_DIR, "tex_atlas_printed_page_512.jpg"), quality=90)
    print("Regenerated high-tooth paper textures in", OUT_DIR)


if __name__ == "__main__":
    main()
