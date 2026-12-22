"""Make a depth map for every hero portrait: <slug>.jpg -> <slug>.depth.jpg (bright = near).

The 3D card on hero pages (frontend/src/components/DepthPortrait.tsx) uses these to move near
parts of the picture more than far ones. A hero without a map just gets the flat tilting card.
Like the portraits, the maps are Moonton-derived art: gitignored, never committed.

Run it after new portraits arrive. The tools are only needed here, so they live in their own venv:
    python3 -m venv /tmp/depth && /tmp/depth/bin/pip install onnxruntime numpy pillow
    curl -L -o /tmp/depth/model.onnx \\
      https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx
    /tmp/depth/bin/python -m scripts.make_depth_maps /tmp/depth/model.onnx [--force]
Model: Depth Anything V2 Small (Apache 2.0, about 100 MB).
"""
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

PORTRAITS = Path(__file__).resolve().parent.parent / "frontend" / "public" / "portraits"
SIZE = 518  # the model's input size
# Portraits where the effect smears or the model misreads the picture: keep the flat card.
SKIP: set[str] = set()


def depth_map(session: ort.InferenceSession, portrait: Path) -> Image.Image:
    image = Image.open(portrait).convert("RGB").resize((SIZE, SIZE), Image.Resampling.BICUBIC)
    pixels = np.asarray(image, np.float32) / 255
    pixels = (pixels - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]  # the scaling it was trained with
    batch = pixels.astype(np.float32).transpose(2, 0, 1)[None]
    depth = session.run(None, {session.get_inputs()[0].name: batch})[0].squeeze()
    low, high = np.percentile(depth, [1, 99])
    grey = (np.clip((depth - low) / (high - low), 0, 1) * 255).astype("uint8")
    # Grow the near areas a little, then soften: outlines move with the hero instead of tearing.
    soft = Image.fromarray(grey).filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.GaussianBlur(6))
    return soft.resize((256, 256), Image.Resampling.LANCZOS)


def main() -> None:
    session = ort.InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"])
    force = "--force" in sys.argv
    made = 0
    for portrait in sorted(PORTRAITS.glob("*.jpg")):
        slug = portrait.stem
        out = PORTRAITS / f"{slug}.depth.jpg"
        if slug.endswith(".depth"):
            continue
        if slug in SKIP:
            out.unlink(missing_ok=True)
            continue
        if force or not out.exists():
            depth_map(session, portrait).save(out, quality=88)
            made += 1
    print(f"{made} depth maps written to {PORTRAITS}")


if __name__ == "__main__":
    main()
