"""Generate the app icons: the Portfolio mark (rising bars, pulse line turning into an arrow) on midnight navy.
Run: python3 scripts/make_icons.py   (needs Pillow)"""
from PIL import Image, ImageDraw

NAVY_TOP, NAVY_BOTTOM = (0x14, 0x2B, 0x47), (0x0D, 0x1B, 0x2A)
BAR_TOP, BAR_BOTTOM = (0x3D, 0x8B, 0xFF), (0x00, 0x47, 0xCC)
LINE = [(0x00, 0x66, 0xFF), (0x00, 0xA8, 0xC8), (0x00, 0xC8, 0x96)]
GREEN = (0x00, 0xC8, 0x96)
# the mark on a 32 x 32 grid (same as src/logo.js)
PULSE = [(2, 19.5), (7.5, 19.5), (10.1, 23.8), (14, 11.5), (17.4, 20.9), (20.7, 15.3), (28.5, 5.5)]
ARROW = [(22.8, 5.2), (28.8, 5.2), (28.8, 11.2)]
BARS = [(12.5, 13, 5, 13, 0.9), (19.5, 8.5, 5, 17.5, 1.0)]  # x, y, w, h, opacity


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def vgrad(w, h, top, bottom):
    g = Image.new("RGB", (1, h))
    for y in range(h):
        g.putpixel((0, y), lerp(top, bottom, y / max(1, h - 1)))
    return g.resize((w, h))


def hgrad(w, h, stops):
    g = Image.new("RGB", (w, 1))
    for x in range(w):
        t = x / max(1, w - 1) * (len(stops) - 1)
        i = min(int(t), len(stops) - 2)
        g.putpixel((x, 0), lerp(stops[i], stops[i + 1], t - i))
    return g.resize((w, h))


def render(size, path, ss=4):
    S = size * ss
    img = vgrad(S, S, NAVY_TOP, NAVY_BOTTOM)
    scale = S * 0.62 / 32  # the mark fills about 62% of the icon, inside the maskable safe zone
    off = (S - 32 * scale) / 2
    P = lambda x, y: (off + x * scale, off + y * scale + S * 0.01)
    # bars
    for x, y, w, h, op in BARS:
        mask = Image.new("L", (S, S), 0)
        (x0, y0), (x1, y1) = P(x, y), P(x + w, y + h)
        ImageDraw.Draw(mask).rounded_rectangle([x0, y0, x1, y1], radius=1.6 * scale, fill=round(255 * op))
        img.paste(vgrad(S, S, BAR_TOP, BAR_BOTTOM), (0, 0), mask)
    # pulse line, blue to emerald
    width = round(2.6 * scale)
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    pts = [P(*p) for p in PULSE]
    d.line(pts, fill=255, width=width, joint="curve")
    for p in pts:
        d.ellipse([p[0] - width / 2, p[1] - width / 2, p[0] + width / 2, p[1] + width / 2], fill=255)
    img.paste(hgrad(S, S, LINE), (0, 0), mask)
    # arrow head
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    pts = [P(*p) for p in ARROW]
    d.line(pts, fill=255, width=width, joint="curve")
    for p in pts:
        d.ellipse([p[0] - width / 2, p[1] - width / 2, p[0] + width / 2, p[1] + width / 2], fill=255)
    img.paste(Image.new("RGB", (S, S), GREEN), (0, 0), mask)
    img.resize((size, size), Image.LANCZOS).save(path)


for size, name in [(180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")]:
    render(size, f"public/icons/{name}")
    print("wrote", name)
