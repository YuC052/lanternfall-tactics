#!/usr/bin/env python3
"""Rasterize recorded canvas ops (tools/shot-ops.json) into screenshots.

The ops come from executing the game's own draw code; this script only
paints them (plus the HUD state the game itself produced) with PIL.
Preferred alternative when Chrome is available: tools/shots.mjs.
"""
import json, math, os, re, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SS = 2  # supersample
W, H = 1240, 800
BOARD_X, BOARD_Y = 26, 118
PANEL_X = 892

F = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
EMOJI = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"
_fonts = {}
def font(size, bold=False):
    k = (size, bold)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(FB if bold else F, int(size * SS))
    return _fonts[k]

_emoji_cache = {}
def emoji_img(ch, size):
    k = (ch, size)
    if k in _emoji_cache:
        return _emoji_cache[k]
    try:
        f = ImageFont.truetype(EMOJI, 109)
        im = Image.new("RGBA", (140, 140), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((8, 8), ch, font=f, embedded_color=True)
        bbox = im.getbbox()
        if bbox:
            im = im.crop(bbox)
        px = max(4, int(size * SS))
        im = im.resize((px, px), Image.LANCZOS)
    except Exception:
        im = Image.new("RGBA", (int(size * SS),) * 2, (0, 0, 0, 0))
    _emoji_cache[k] = im
    return im

EMOJI_RE = re.compile(r"[\U0001F000-\U0001FAFF☀-➿️]")
def text_width(draw, text, size, bold=False):
    w = 0
    for ch in text:
        if EMOJI_RE.match(ch):
            w += size * SS
        else:
            w += draw.textlength(ch, font=font(size, bold))
    return w

def draw_text(img, xy, text, size, fill, bold=False, anchor="la", stroke=0):
    d = ImageDraw.Draw(img)
    total = text_width(d, text, size, bold)
    x, y = xy
    if anchor == "ma":
        x -= total / 2
    elif anchor == "ra":
        x -= total
    # baseline-ish: PIL anchors top; canvas fillText y is baseline
    y -= size * SS * 0.82
    for ch in text:
        if EMOJI_RE.match(ch):
            e = emoji_img(ch, size)
            img.alpha_composite(e, (int(x), int(y)))
            x += size * SS
        else:
            if stroke:
                d.text((x, y), ch, font=font(size, bold), fill=fill,
                       stroke_width=int(stroke * SS), stroke_fill=(20, 10, 30, 220))
            else:
                d.text((x, y), ch, font=font(size, bold), fill=fill)
            x += d.textlength(ch, font=font(size, bold))
    return total

def parse_color(c, alpha=1.0):
    if isinstance(c, dict):
        return None  # gradient handled by caller
    c = c.strip()
    if c.startswith("#"):
        h = c[1:]
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        return (r, g, b, int(255 * alpha))
    m = re.match(r"rgba?\(([^)]+)\)", c)
    if m:
        parts = [float(p) for p in m.group(1).split(",")]
        a = parts[3] if len(parts) > 3 else 1.0
        return (int(parts[0]), int(parts[1]), int(parts[2]), int(255 * a * alpha))
    return (255, 255, 255, int(255 * alpha))

def gradient_fill(img, box, grad, alpha):
    """Paint a gradient clipped to box (x0,y0,x1,y1) in supersampled px."""
    x0, y0, x1, y1 = [int(v) for v in box]
    if x1 <= x0 or y1 <= y0:
        return
    stops = sorted(grad["stops"], key=lambda s: s[0])
    def color_at(t):
        if t <= stops[0][0]:
            return parse_color(stops[0][1], alpha)
        for (o1, c1), (o2, c2) in zip(stops, stops[1:]):
            if t <= o2:
                f = 0 if o2 == o1 else (t - o1) / (o2 - o1)
                a, b = parse_color(c1, alpha), parse_color(c2, alpha)
                return tuple(int(a[i] + (b[i] - a[i]) * f) for i in range(4))
        return parse_color(stops[-1][1], alpha)
    small = Image.new("RGBA", (max(2, (x1 - x0) // 6), max(2, (y1 - y0) // 6)))
    px = small.load()
    coords = grad["coords"]
    for j in range(small.height):
        for i in range(small.width):
            gx = (x0 + (i + 0.5) * 6) / SS - BOARD_X
            gy = (y0 + (j + 0.5) * 6) / SS - BOARD_Y
            if grad["grad"] == "linear":
                ax, ay, bx, by = coords
                dx, dy = bx - ax, by - ay
                t = ((gx - ax) * dx + (gy - ay) * dy) / max(1e-6, dx * dx + dy * dy)
            else:
                cx, cy, r0, _cx2, _cy2, r1 = coords
                t = (math.hypot(gx - cx, gy - cy) - r0) / max(1e-6, r1 - r0)
            px[i, j] = color_at(max(0.0, min(1.0, t)))
    img.alpha_composite(small.resize((x1 - x0, y1 - y0), Image.BILINEAR), (x0, y0))

class Painter:
    def __init__(self, img):
        self.img = img
        self.path = []
        self.stack = []
        self.tx = BOARD_X * SS
        self.ty = BOARD_Y * SS
    def pt(self, x, y):
        return (self.tx + x * SS, self.ty + y * SS)
    def apply(self, op):
        a, st = op["args"], op["state"]
        alpha = st.get("globalAlpha", 1)
        d = ImageDraw.Draw(self.img)
        name = op["op"]
        if name == "save":
            self.stack.append((self.tx, self.ty))
        elif name == "restore":
            if self.stack:
                self.tx, self.ty = self.stack.pop()
        elif name == "translate":
            self.tx += a[0] * SS; self.ty += a[1] * SS
        elif name in ("fillRect", "strokeRect"):
            box = [*self.pt(a[0], a[1]), *self.pt(a[0] + a[2], a[1] + a[3])]
            style = st["fillStyle"] if name == "fillRect" else st["strokeStyle"]
            if isinstance(style, dict):
                if name == "fillRect":
                    gradient_fill(self.img, box, style, alpha)
            elif name == "fillRect":
                d.rectangle(box, fill=parse_color(style, alpha))
            else:
                d.rectangle(box, outline=parse_color(style, alpha),
                            width=max(1, int(st["lineWidth"] * SS)))
        elif name == "beginPath":
            self.path = []
        elif name == "moveTo":
            self.path.append([self.pt(a[0], a[1])])
        elif name == "lineTo":
            if not self.path: self.path.append([])
            self.path[-1].append(self.pt(a[0], a[1]))
        elif name == "quad":
            if not self.path: self.path.append([])
            p0 = self.path[-1][-1] if self.path[-1] else self.pt(a[2], a[3])
            p1, p2 = self.pt(a[0], a[1]), self.pt(a[2], a[3])
            for i in range(1, 13):
                t = i / 12
                self.path[-1].append((
                    (1-t)**2 * p0[0] + 2*(1-t)*t * p1[0] + t*t * p2[0],
                    (1-t)**2 * p0[1] + 2*(1-t)*t * p1[1] + t*t * p2[1]))
        elif name == "arcTo":
            # quadratic approximation through the corner point
            if not self.path: self.path.append([])
            p0 = self.path[-1][-1] if self.path[-1] else self.pt(a[2], a[3])
            p1, p2 = self.pt(a[0], a[1]), self.pt(a[2], a[3])
            for i in range(1, 9):
                t = i / 8
                self.path[-1].append((
                    (1-t)**2 * p0[0] + 2*(1-t)*t * p1[0] + t*t * p2[0],
                    (1-t)**2 * p0[1] + 2*(1-t)*t * p1[1] + t*t * p2[1]))
        elif name == "arc":
            x, y, r, s, e = a
            pts = []
            steps = max(8, int(abs(e - s) * 14))
            for i in range(steps + 1):
                t = s + (e - s) * i / steps
                pts.append(self.pt(x + r * math.cos(t), y + r * math.sin(t)))
            self.path.append(pts)
        elif name == "ellipse":
            x, y, rx, ry = a
            pts = [self.pt(x + rx * math.cos(t), y + ry * math.sin(t))
                   for t in [i * math.pi / 24 for i in range(49)]]
            self.path.append(pts)
        elif name == "closePath":
            if self.path and self.path[-1]:
                self.path[-1].append(self.path[-1][0])
        elif name in ("fill", "stroke"):
            style = st["fillStyle"] if name == "fill" else st["strokeStyle"]
            for sub in self.path:
                if len(sub) < 2:
                    continue
                if name == "fill":
                    if isinstance(style, dict):
                        xs = [p[0] for p in sub]; ys = [p[1] for p in sub]
                        mask = Image.new("L", self.img.size, 0)
                        ImageDraw.Draw(mask).polygon(sub, fill=255)
                        layer = Image.new("RGBA", self.img.size, (0, 0, 0, 0))
                        gradient_fill(layer, [min(xs), min(ys), max(xs), max(ys)], style, alpha)
                        self.img.paste(Image.composite(layer, self.img, mask), (0, 0))
                    else:
                        d.polygon(sub, fill=parse_color(style, alpha))
                else:
                    d.line(sub, fill=parse_color(style, alpha) if not isinstance(style, dict)
                           else (255, 255, 255, 255),
                           width=max(1, int(st["lineWidth"] * SS)), joint="curve")
            self.path = []
        elif name in ("fillText", "strokeText"):
            text, x, y = a
            m = re.search(r"(\d+(?:\.\d+)?)px", st["font"])
            size = float(m.group(1)) if m else 12
            bold = "bold" in st["font"] or "900" in st["font"]
            anchor = {"center": "ma", "right": "ra"}.get(st["textAlign"], "la")
            px, py = self.pt(x, y)
            draw_text(self.img, (px, py), str(text), size,
                      parse_color(st["fillStyle"], alpha) if not isinstance(st["fillStyle"], dict)
                      else (255, 255, 255, 255),
                      bold=bold, anchor=anchor,
                      stroke=st["lineWidth"] / 2 if name == "strokeText" else 0)

def rounded(d, box, r, **kw):
    d.rounded_rectangle(box, radius=r * SS, **kw)

def panel(img, hud):
    d = ImageDraw.Draw(img)
    x = PANEL_X * SS
    def card(y, h, title):
        rounded(d, [x, y * SS, (W - 22) * SS, (y + h) * SS], 14,
                fill=(43, 35, 66, 255), outline=(69, 58, 99, 255), width=2)
        draw_text(img, ((PANEL_X + 14) * SS, (y + 24) * SS), title, 11,
                  (245, 185, 66, 255), bold=True)
        return y + 36
    y = card(118, 118, "⚔️ OBJECTIVE")
    for line in textwrap.wrap("Defeat the Gloom Captain and rout the raiders. "
                              "Keep at least one lantern-keeper standing.", 34):
        draw_text(img, ((PANEL_X + 14) * SS, (y + 14) * SS), line, 13, (243, 234, 216, 255))
        y += 18
    draw_text(img, ((PANEL_X + 14) * SS, (118 + 104) * SS),
              f"● Lantern-keepers {hud['allyCount']}    ● Gloom raiders {hud['foeCount']}",
              12.5, (185, 172, 147, 255))
    y = card(248, 168, "SELECTED UNIT")
    for line in textwrap.wrap(hud["unit"] or "—", 36)[:7]:
        draw_text(img, ((PANEL_X + 14) * SS, (y + 15) * SS), line, 13.5, (243, 234, 216, 255))
        y += 20
    top = 428
    if hud["forecast"]:
        y = card(top, 104, "COMBAT FORECAST")
        for line in textwrap.wrap(hud["forecast"], 36)[:3]:
            draw_text(img, ((PANEL_X + 14) * SS, (y + 16) * SS), line, 14,
                      (255, 233, 184, 255), bold=True)
            y += 21
        top += 116
    y = card(top, 150, "BATTLE LOG")
    for entry in hud["log"][:5]:
        for line in textwrap.wrap(entry, 38)[:2]:
            draw_text(img, ((PANEL_X + 14) * SS, (y + 14) * SS), line, 12,
                      (221, 210, 186, 255))
            y += 16
        y += 3

def render(name, shot):
    img = Image.new("RGBA", (W * SS, H * SS), (23, 18, 40, 255))
    d = ImageDraw.Draw(img)
    # header
    draw_text(img, (26 * SS, 58 * SS), "🏮 Lanternfall Tactics", 27, (255, 233, 184, 255), bold=True)
    draw_text(img, (28 * SS, 84 * SS), "Hold the lantern bridge until dawn", 13, (185, 172, 147, 255))
    hud = shot["hud"]
    rounded(d, [430 * SS, 22 * SS, (W - 22) * SS, 96 * SS], 14,
            fill=(34, 28, 51, 255), outline=(69, 58, 99, 255), width=2)
    draw_text(img, (446 * SS, 44 * SS), "TURN ORDER · " + hud["round"], 11, (245, 185, 66, 255), bold=True)
    tokens = hud["turnOrder"].split()
    names, i = [], 0
    while i < len(tokens):
        if EMOJI_RE.match(tokens[i]) and i + 1 < len(tokens):
            names.append(tokens[i] + " " + tokens[i + 1]); i += 2
        else:
            names.append(tokens[i]); i += 1
    cx = 446
    for nm in names:
        w = text_width(d, nm, 12.5) / SS + 18
        if cx + w > W - 34:
            break
        rounded(d, [cx * SS, 56 * SS, (cx + w) * SS, 84 * SS], 14,
                fill=(25, 19, 49, 255), outline=(69, 58, 99, 255), width=2)
        draw_text(img, ((cx + w / 2) * SS, 76 * SS), nm, 12.5, (243, 234, 216, 255), anchor="ma")
        cx += w + 7
    # board frame
    rounded(d, [(BOARD_X - 10) * SS, (BOARD_Y - 10) * SS, (BOARD_X + 842) * SS, (BOARD_Y + 586) * SS],
            18, fill=(36, 26, 16, 255), outline=(87, 69, 42, 255), width=2)
    painter = Painter(img)
    for op in shot["ops"]:
        painter.apply(op)
    # banner
    if hud["banner"] and not hud["overlay"]:
        parts = hud["banner"].split(" — ")
        title = parts[0]
        sub = " — ".join(parts[1:])
        bw = max(text_width(d, title, 28, True), text_width(d, sub, 13)) / SS + 64
        bx, by = BOARD_X + 416 - bw / 2, BOARD_Y + 238
        rounded(d, [bx * SS, by * SS, (bx + bw) * SS, (by + (76 if sub else 54)) * SS], 14,
                fill=(16, 12, 31, 225), outline=(245, 185, 66, 255), width=3)
        draw_text(img, ((BOARD_X + 416) * SS, (by + 38) * SS), title, 28,
                  (255, 233, 184, 255), bold=True, anchor="ma")
        if sub:
            draw_text(img, ((BOARD_X + 416) * SS, (by + 64) * SS), sub, 13,
                      (185, 172, 147, 255), anchor="ma")
    panel(img, hud)
    # overlay card
    if hud["overlay"]:
        ov = hud["overlay"]
        layer = Image.new("RGBA", img.size, (13, 9, 26, 150))
        img.alpha_composite(layer)
        d = ImageDraw.Draw(img)
        rounded(d, [330 * SS, 250 * SS, 790 * SS, 520 * SS], 18,
                fill=(38, 30, 66, 255), outline=(245, 185, 66, 255), width=3)
        draw_text(img, (560 * SS, 330 * SS), ov["emoji"], 52, (255, 255, 255, 255), anchor="ma")
        draw_text(img, (560 * SS, 382 * SS), ov["title"], 29, (255, 233, 184, 255),
                  bold=True, anchor="ma")
        yy = 416
        for line in textwrap.wrap(ov["text"], 46):
            draw_text(img, (560 * SS, yy * SS), line, 14, (185, 172, 147, 255), anchor="ma")
            yy += 21
        rounded(d, [470 * SS, (yy + 12) * SS, 650 * SS, (yy + 56) * SS], 12,
                fill=(240, 140, 46, 255))
        draw_text(img, (560 * SS, (yy + 42) * SS), "Play again", 16, (58, 34, 5, 255),
                  bold=True, anchor="ma")
    out = img.convert("RGB").resize((W, H), Image.LANCZOS)
    path = os.path.join(ROOT, "screenshots", name + ".png")
    out.save(path)
    print("wrote", path)

with open(os.path.join(ROOT, "tools", "shot-ops.json")) as f:
    shots = json.load(f)
for name, shot in shots.items():
    render(name, shot)
