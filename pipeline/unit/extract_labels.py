#!/usr/bin/env python3
"""
extract_labels.py — back-panel labels and the motor-bracket rotation arrow from the supplied photographs (v2.3)
==============================================================================================================

No artwork files were supplied; engineering asked for the labels to be taken from the photographs:

  BackSticker1.jpg   Aeroex data tag (nameplate) and the CFM motor information sticker under it
  BackSticker2.jpg   orange WARNING and yellow CAUTION stickers under the information sticker
  MarksArrow.jpg     yellow rotation-arrow sticker on Motor Mounting Bracket-1 (next to the motor)

Each label is perspective-rectified from its four corners (picked on the photographs, listed below) to its
measured size at 10 px/mm, lightly flattened and sharpened. The print is NOT redrawn. The data tag's serial
number belongs to one unit, so its value box is blanked (engineering decision); the "Serial No:" field stays.
Sizes (mm) were measured with homographies fitted to parts whose CAD positions are known (back panel
rivets / data-tag screws for the back labels, the four motor bolts for the arrow; residuals < 1 mm).

Output: public/assets/unit/decals/{data-tag,motor-info,warning-disconnect,caution-disconnect,rotation-arrow}.png

Usage: python3 pipeline/unit/extract_labels.py BackSticker1.jpg BackSticker2.jpg MarksArrow.jpg OUT_DIR

v2.4: sharper back labels from the NewStickers1 photograph (taken square to the back panel, about 2.4x the
resolution of BackSticker1/2) and the two connector labels from StickerPlug1 (white 230/3/60 label) and
StickerPlug2 (yellow WARNING label). Their sizes are scaled from the photographs with the hood's locking pegs
(63 mm apart in the supplied TMAV 06 L25 model) as the reference:

       python3 pipeline/unit/extract_labels.py --v24 NewStickers1.jpg StickerPlug1.jpg StickerPlug2.jpg OUT_DIR

v2.5: the level sticker of the pressure gauge (StickerLevel_Gaudge photograph; layout measured, see GAUGE_LEVEL):

       python3 pipeline/unit/extract_labels.py --gauge OUT_DIR
"""
import sys
from pathlib import Path

import cv2
import numpy as np

PX_PER_MM = 10
# (photo index, file, corners TL TR BL BR in photo pixels, size mm (w, h))
LABELS = (
    (0, "data-tag.png", ((854, 478), (1285, 497), (851, 706), (1272, 721)), (100.4, 50.4)),
    (0, "motor-info.png", ((860, 712), (1257, 723), (860, 862), (1252, 869)), (94.6, 33.5)),
    (1, "warning-disconnect.png", ((665, 985), (842.5, 997.5), (662.5, 1090), (840, 1097.5)), (62.0, 36.0)),
    (1, "caution-disconnect.png", ((844, 997.5), (1015, 1005), (841, 1100), (1012.5, 1109)), (62.5, 37.0)),
    (2, "rotation-arrow.png", ((514, 1273), (596, 1273), (519, 1509), (596, 1509)), (26.0, 77.0)),
)
SERIAL_BOX = ((962, 563), (1040, 597))      # data tag: serial value box (photo 0 pixels) — blanked
# v2.4 (photo index into NewStickers1, StickerPlug1, StickerPlug2): corners picked on the photographs (rounded label
# corners: intersection of the straight edges)
LABELS_V24 = (
    (0, "data-tag.png", ((470, 906.5), (1509, 862.5), (496, 1419), (1522.5, 1386)), (100.4, 50.4)),
    (0, "motor-info.png", ((530, 1427.5), (1484, 1391.5), (545, 1760), (1492.5, 1741)), (94.6, 33.5)),
    (0, "warning-disconnect.png", ((368, 1772), (990, 1768), (378, 2136), (997, 2132)), (62.0, 36.0)),
    (0, "caution-disconnect.png", ((990, 1765), (1629, 1751), (997, 2132), (1636, 2125)), (62.5, 37.0)),
    (1, "plug-prewired.png", ((680, 1970), (735, 1049), (974, 1958), (1027, 1062)), (100.0, 32.0)),   # text runs up the label
    (2, "plug-warning.png", ((685, 1750), (955, 1800), (650, 1892), (951, 1945)), (44.0, 23.0)),
)
SERIAL_MM = (24.8, 19.9, 41.9, 24.6)        # v2.4 data tag: serial value box (mm from the tag's top left) — blanked


def rectify(img, quad, size_mm):
    w, h = int(round(size_mm[0] * PX_PER_MM)), int(round(size_mm[1] * PX_PER_MM))
    src = np.float32(quad); dst = np.float32([[0, 0], [w, 0], [0, h], [w, h]])
    M = cv2.getPerspectiveTransform(src, dst)
    out = cv2.warpPerspective(img, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return out, M


def finish(img, dark=False):
    f = img.astype(np.float32)
    lum = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    bg = cv2.GaussianBlur(lum, (0, 0), 60)                                # slow lighting gradient only,
    f = f * (float(np.median(bg)) / np.maximum(bg, 1))[..., None]         # same factor on every channel (hue kept)
    lo, hi = np.percentile(f, 1.5), np.percentile(f, 99.5)                # contrast stretch (photo haze)
    f = (f - lo) / max(hi - lo, 1) * 255
    if dark:                                                              # nameplate: deepen the black
        f = (f - 10) * 1.1
    bl = cv2.GaussianBlur(f, (0, 0), 1.6)
    return np.clip(f * 1.5 - bl * 0.5, 0, 255).astype(np.uint8)


def main_v24(args):
    photos = [cv2.imread(p) for p in args[:3]]
    out = Path(args[3]); out.mkdir(parents=True, exist_ok=True)
    for idx, fn, quad, size in LABELS_V24:
        im, M = rectify(photos[idx], quad, size)
        if fn == "data-tag.png":
            x0, y0, x1, y1 = (int(round(v * PX_PER_MM)) for v in SERIAL_MM)
            im[y0:y1, x0:x1] = np.median(im[y0:y1, x0 - 25:x0 - 5].reshape(-1, 3), axis=0).astype(np.uint8)
        im = finish(im, dark=fn == "data-tag.png")
        cv2.imwrite(str(out / fn), im, [cv2.IMWRITE_PNG_COMPRESSION, 9])
        print(f"{fn}: {im.shape[1]} x {im.shape[0]} px ({size[0]} x {size[1]} mm)")


# v2.5 level sticker of the pressure gauge (StickerLevel_Gaudge photograph, 163 x 229 px): measured in polar coordinates
# about the needle hub (98.3, 125.8 px) — band from r 30 to 36.5 px, dial edge at r 41 px (= the CAD dial face, R 29.2 mm:
# 0.71 mm/px). Angles (degrees, counter-clockwise from 3 o'clock, seen from the front): white 141 -> 186 (the needle rests
# at 180 = zero), green 62.5 -> 141, red -10.5 -> 62.5. Colours: median of the saturated band pixels, white-balanced on the
# dial (124, 129, 135 -> neutral). The photograph is too small (and in perspective) to be used as the texture itself, so
# the sticker is re-drawn from these measurements at 20 px/mm — same layout, proportions and colours.
GAUGE_LEVEL = dict(r_in=30.0 * 0.712, r_out=36.5 * 0.712, segments=[("#f6f6f4", 141.0, 186.0), ("#549d62", 62.5, 141.0), ("#d1424a", -10.5, 62.5)],
                   outline="#9a9ea4", px_per_mm=20, radius=26.5)


def main_gauge(out):
    """--gauge OUT_DIR: gauge-level.png (transparent outside the band; the image width = 2 x radius mm)."""
    from PIL import Image, ImageDraw
    G = GAUGE_LEVEL; k = G["px_per_mm"]; R = G["radius"]; N = int(round(2 * R * k)); c = N / 2
    big = Image.new("RGBA", (N * 2, N * 2), (0, 0, 0, 0)); d = ImageDraw.Draw(big)   # 2x supersampled
    s2 = 2 * k
    box = lambda r: [2 * c - r * s2, 2 * c - r * s2, 2 * c + r * s2, 2 * c + r * s2]
    for col, a0, a1 in G["segments"]:                    # PIL angles: clockwise from 3 o'clock (image y down)
        d.pieslice(box(G["r_out"]), -a1, -a0, fill=col)
    d.ellipse(box(G["r_in"]), fill=(0, 0, 0, 0))
    # thin outline round the white segment (it is drawn on a white dial)
    w = max(2, int(0.25 * s2))
    d.arc(box(G["r_out"]), -186.0, -141.0, fill=G["outline"], width=w); d.arc(box(G["r_in"] + 0.25), -186.0, -141.0, fill=G["outline"], width=w)
    import math
    for a in (141.0, 186.0):
        ra = math.radians(a)
        d.line([2 * c + G["r_in"] * s2 * math.cos(ra), 2 * c - G["r_in"] * s2 * math.sin(ra),
                2 * c + G["r_out"] * s2 * math.cos(ra), 2 * c - G["r_out"] * s2 * math.sin(ra)], fill=G["outline"], width=w)
    img = big.resize((N, N), Image.LANCZOS)
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    img.save(out / "gauge-level.png")
    print(f"gauge-level.png {N} px = {2 * R:.1f} mm (band r {G['r_in']:.1f}-{G['r_out']:.1f} mm)")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--gauge":
        return main_gauge(sys.argv[2])
    if len(sys.argv) == 6 and sys.argv[1] == "--v24":
        return main_v24(sys.argv[2:])
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    photos = [cv2.imread(p) for p in sys.argv[1:4]]
    out = Path(sys.argv[4]); out.mkdir(parents=True, exist_ok=True)
    for idx, fn, quad, size in LABELS:
        im, M = rectify(photos[idx], quad, size)
        if fn == "data-tag.png":
            (x0, y0), (x1, y1) = SERIAL_BOX
            box = cv2.perspectiveTransform(np.float32([[(x0, y0), (x1, y0), (x0, y1), (x1, y1)]]), M)[0]
            a, b = box.min(0).astype(int) + 4, box.max(0).astype(int) - 4
            plate = np.median(im[a[1]:b[1], a[0]:b[0]].reshape(-1, 3), axis=0) * 0 + np.median(im[5:40, 5:40].reshape(-1, 3), axis=0)
            im[a[1]:b[1], a[0]:b[0]] = plate.astype(np.uint8)
        im = finish(im, dark=fn == "data-tag.png")
        cv2.imwrite(str(out / fn), im, [cv2.IMWRITE_PNG_COMPRESSION, 9])
        print(f"{fn}: {im.shape[1]} x {im.shape[0]} px ({size[0]} x {size[1]} mm)")


if __name__ == "__main__":
    main()
