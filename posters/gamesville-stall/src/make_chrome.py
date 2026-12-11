"""Liquid chrome background for the sachet standee.

Builds a height field (rings spreading out from where the sachets sit, warped by
smooth noise), lights it like polished metal and saves chrome-bg.png.
Usage: python3 make_chrome.py OUT.png [scale]   (scale 1 = 1200x2400)
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

out = sys.argv[1] if len(sys.argv) > 1 else "chrome-bg.png"
S = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
W, H = int(1200 * S), int(2400 * S)
rng = np.random.default_rng(11)


def box(a, rad, axis):
    rad = max(1, int(rad))
    c = np.cumsum(np.pad(a, [(rad + 1, rad) if i == axis else (0, 0) for i in range(2)], mode="edge"), axis=axis)
    hi = np.take(c, range(2 * rad + 1, c.shape[axis]), axis=axis)
    lo = np.take(c, range(0, c.shape[axis] - 2 * rad - 1), axis=axis)
    return (hi - lo) / (2 * rad + 1)


def blur(a, rad):
    for _ in range(3):
        a = box(box(a, rad, 0), rad, 1)
    return a


def noise(cells_x, cells_y, seed):
    r = np.random.default_rng(seed).random((cells_y, cells_x)).astype(np.float32)
    a = np.asarray(Image.fromarray(r, "F").resize((W, H), Image.BICUBIC), np.float32)
    a = blur(a, W / cells_x / 3.0)
    return (a - a.mean()) / (a.std() + 1e-6)


ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
x = xs / S
y = ys / S

# warp the coordinates so the rings wobble like a real liquid
wx = noise(7, 14, 1) * 26 + noise(16, 32, 2) * 10
wy = noise(7, 14, 3) * 26 + noise(16, 32, 4) * 10
cx, cy = 600.0, 1420.0
dx = (x + wx - cx)
dy = (y + wy - cy) * 1.9          # flattened rings: we look at the pool at an angle
r = np.sqrt(dx * dx + dy * dy)

# envelope: strong ripples around the sachets, calm metal where the text sits
env = np.exp(-((r / 760.0) ** 2))
top_calm = np.clip((y - 520) / 380, 0, 1) ** 1.5
bot_calm = np.clip((2060 - y) / 420, 0, 1) ** 1.2
env = env * top_calm * bot_calm

rings = np.sin(r / 34.0 - 0.6) * (0.55 + 0.45 * np.exp(-r / 260))
blobs = noise(5, 10, 7) * 0.5 + noise(11, 22, 8) * 0.25
h = rings * env * 1.0 + blobs * (0.25 + 0.75 * env) + noise(3, 6, 9) * 0.35

# smooth the field so the highlights look molten, not crunchy
h = blur(h, 3 * S)

gy, gx = np.gradient(h)
k = 34.0 * S
nx, ny, nz = -gx * k, -gy * k, np.ones_like(h)
n = np.sqrt(nx * nx + ny * ny + nz * nz)
nx, ny, nz = nx / n, ny / n, nz / n

# reflect a straight-on view ray; look the reflection up in a studio environment
rx, ry, rz = 2 * nz * nx, 2 * nz * ny, 2 * nz * nz - 1
t = 0.5 - ry * 0.5 + rx * 0.12      # 0 = up (bright softbox), 1 = down (floor)


def gauss(v, c, w):
    return np.exp(-((v - c) / w) ** 2)


envv = (0.80
        - 0.70 * gauss(t, 0.66, 0.07)     # dark horizon band
        - 0.35 * gauss(t, 0.88, 0.10)     # darker floor
        + 0.22 * gauss(t, 0.30, 0.10)     # bright softbox
        - 0.25 * gauss(t, 0.43, 0.035))   # thin dark line, gives the chrome edge
L = np.array([-0.35, -0.55, 0.76])
L = L / np.linalg.norm(L)
spec = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1) ** 90
val = envv + spec * 0.6

# gentle vertical fall-off: lighter top for the headline, a touch darker at the pool
val = val * (0.92 + 0.10 * np.clip(1 - y / 2400, 0, 1))
val = np.clip(val, 0, 1)

# cool steel tint
r_ = val * 0.97
g_ = val * 0.99
b_ = np.clip(val * 1.04 + 0.01, 0, 1)
rgb = np.stack([r_, g_, b_], -1)
Image.fromarray((rgb * 255).astype(np.uint8)).save(out)
print("saved", out, W, H)
