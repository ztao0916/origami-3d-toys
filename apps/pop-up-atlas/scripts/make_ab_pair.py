import sys
import random
import os
from PIL import Image, ImageDraw, ImageFont


def make_ab_pair(ref_path, impl_path, out_path, seed=None):
    rng = random.Random(seed)
    ref_is_left = rng.choice([True, False])
    left_path = ref_path if ref_is_left else impl_path
    right_path = impl_path if ref_is_left else ref_path

    im_l = Image.open(left_path).convert("RGB")
    im_r = Image.open(right_path).convert("RGB")

    target_h = 720
    def fit_h(im):
        w, h = im.size
        nw = int(round(w * (target_h / h)))
        return im.resize((nw, target_h), Image.Resampling.LANCZOS)

    im_l = fit_h(im_l)
    im_r = fit_h(im_r)
    gap = 24
    pad_top = 48
    total_w = im_l.width + im_r.width + gap * 3
    total_h = target_h + pad_top + gap

    canvas = Image.new("RGB", (total_w, total_h), (242, 236, 224))
    canvas.paste(im_l, (gap, pad_top))
    canvas.paste(im_r, (gap * 2 + im_l.width, pad_top))

    draw = ImageDraw.Draw(canvas)
    draw.text((gap, 14), "Option A", fill=(45, 38, 32))
    draw.text((gap * 2 + im_l.width, 14), "Option B", fill=(45, 38, 32))

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    canvas.save(out_path, quality=92)
    mapping = {"A": "reference" if ref_is_left else "implementation", "B": "implementation" if ref_is_left else "reference"}
    print(f"Saved {out_path} | mapping={mapping}")


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print("Usage: make_ab_pair.py <ref> <impl> <out> [seed]")
        sys.exit(1)
    seed = int(sys.argv[4]) if len(sys.argv) > 4 else None
    make_ab_pair(sys.argv[1], sys.argv[2], sys.argv[3], seed=seed)
