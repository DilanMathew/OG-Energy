"""Front liquid layer for the sachet standee.

Takes chrome-bg.png and sachets-layer.png (the page rendered with ?layer=sachets at 2x)
and writes chrome-front.png: the metal below the liquid surface, with a wobbly mirror
reflection of the sachets and a bright rim where they meet the liquid.
"""
import numpy as np
from PIL import Image

bg = np.asarray(Image.open("chrome-bg.png").convert("RGB"), np.float32)
sa = np.asarray(Image.open("sachets-layer.png").convert("RGBA"), np.float32)
H, W = bg.shape[:2]
S = W / 1200
x = np.arange(W) / S
y = np.arange(H)[:, None] / S

surf = 1482 + 10 * np.sin(x / 70 + 1) + 5 * np.sin(x / 31 + .4)
d = y - surf[None, :]                       # >0 below the surface (CSS px)
alpha = np.clip(d * S / 3 + .5, 0, 1)

# mirror the sachets about the surface, with ripples bending the reflection
lum = bg.mean(-1) / 255.0
gy, gx = np.gradient(lum)
wob_x = np.clip(gx * 900, -40, 40) * S
wob_y = np.clip(gy * 600, -26, 26) * S
yy, xx = np.mgrid[0:H, 0:W]
src_y = (2 * surf[None, :] * S - yy + wob_y).round().astype(int)
src_x = (xx + wob_x).round().astype(int)
ok = (d > 0) & (src_y >= 0) & (src_y < H) & (src_x >= 0) & (src_x < W)
src_y = np.clip(src_y, 0, H - 1)
src_x = np.clip(src_x, 0, W - 1)
ref = sa[src_y, src_x]
fade = np.clip(1 - d / 330, 0, 1) ** 1.6 * ok
ra = ref[..., 3:4] / 255.0 * fade[..., None] * .62
# tint the reflection by the metal it sits in so it reads as reflected, not pasted
tinted = ref[..., :3] * (0.55 + 0.45 * lum[..., None])
out = bg * (1 - ra) + tinted * ra

# rim of light where the surface meets the sachets
rim = np.exp(-((d - 1.5) / 2.0) ** 2)[..., None]
out = out * (1 - .5 * rim) + 255 * .5 * rim

rgba = np.dstack([out.clip(0, 255), (alpha * 255)[..., None].repeat(1, -1)])
Image.fromarray(rgba.astype(np.uint8), "RGBA").save("chrome-front.png")
print("saved chrome-front.png")
