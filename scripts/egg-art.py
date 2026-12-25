# Draws the product photos for each egg pack size and renders them to public/farm/egg-<kind>-<pack>.webp:
#   1 egg   -> a single egg on a straw nest
#   6 / 12  -> an open Sai Balaji carton holding that many eggs
#   30      -> a closed Sai Balaji box in the label colours, with eggs beside it
# Needs Python with Playwright (Chrome) and Pillow:  python scripts/egg-art.py
import base64, io, math, random
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'farm'
LOGO = 'data:image/jpeg;base64,' + base64.b64encode((OUT / 'logo.jpg').read_bytes()).decode()
W, H = 800, 600
GREEN, DEEP, LIME = '#145a22', '#0b4a1b', '#dfeb8e'

EGGS = {
    'white':     dict(light='#ffffff', base='#f2eee6', shade='#c8bfb1', speck=None,    name='White Eggs',           tamil='வெள்ளை முட்டை'),
    'brown':     dict(light='#eebb8f', base='#c98652', shade='#87502b', speck='dark',  name='Brown Eggs',           tamil=''),
    'country':   dict(light='#f7e6cd', base='#e2c39b', shade='#ad845d', speck='fine',  name='Country Chicken Eggs', tamil='நாட்டுக்கோழி முட்டை'),
    'jumbo':     dict(light='#f4dfc1', base='#dbb78b', shade='#a57c55', speck='fine',  name='Nattu Kozhi Jumbo',    tamil='நாட்டுக்கோழி முட்டை'),
    'duck':      dict(light='#fdfffd', base='#e4ece5', shade='#adbdb2', speck=None,    name='Duck Eggs',            tamil='வாத்து முட்டை'),
    'quail':     dict(light='#f5eddd', base='#e2d3b5', shade='#ad9a78', speck='quail', name='Quail Eggs',           tamil='காடை முட்டை'),
    'kadaknath': dict(light='#f4dfcf', base='#dfb89c', shade='#a87f61', speck='fine',  name='Kadaknath Eggs',       tamil=''),
    'sonali':    dict(light='#f2d6b3', base='#d9ac7c', shade='#a07247', speck='fine',  name='Sonali Eggs',          tamil=''),
}
IMAGES = [('white', 1), ('white', 6), ('white', 30), ('brown', 1), ('brown', 6), ('country', 1), ('country', 6),
          ('jumbo', 1), ('duck', 1), ('duck', 6), ('quail', 1), ('quail', 12), ('kadaknath', 1), ('sonali', 1)]

uid = [0]
def nid():
    uid[0] += 1
    return uid[0]

def egg_path(w, h):
    a, b = w / 2, h / 2  # narrow end up, widest point below the middle
    return (f'M0,{-b:.1f} C{a*.6:.1f},{-b:.1f} {a:.1f},{-b*.42:.1f} {a:.1f},{b*.2:.1f} '
            f'C{a:.1f},{b*.7:.1f} {a*.6:.1f},{b:.1f} 0,{b:.1f} '
            f'C{-a*.6:.1f},{b:.1f} {-a:.1f},{b*.7:.1f} {-a:.1f},{b*.2:.1f} '
            f'C{-a:.1f},{-b*.42:.1f} {-a*.6:.1f},{-b:.1f} 0,{-b:.1f} Z')

def egg(kind, cx, cy, w, h, tilt=0, seed=1):
    u, e, p = nid(), EGGS[kind], egg_path(w, h)
    rnd = random.Random(seed * 131 + u)
    dots = []
    if e['speck'] == 'quail':
        for _ in range(int(w * h / 520)):
            x, y, r = rnd.uniform(-w/2, w/2), rnd.uniform(-h/2, h/2), rnd.uniform(w*.008, w*.042)
            dots.append(f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{r*rnd.uniform(.8,1.8):.1f}" ry="{r:.1f}" transform="rotate({rnd.uniform(0,180):.0f} {x:.1f} {y:.1f})" '
                        f'fill="{rnd.choice(["#3a2618","#4b3221","#2b1d13","#6b4a30","#5a3c26"])}" opacity="{rnd.uniform(.45,.85):.2f}"/>')
    elif e['speck']:
        colour = '#7a4a25' if e['speck'] == 'dark' else '#a27650'
        for _ in range(int(w * h / 420)):
            x, y = rnd.uniform(-w/2, w/2), rnd.uniform(-h/2, h/2)
            dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{rnd.uniform(.5,1.7)*max(w,60)/160:.2f}" fill="{colour}" opacity="{rnd.uniform(.18,.45):.2f}"/>')
    blur = 'soft' if w > 120 else 'soft-s'
    return (f'<g transform="translate({cx:.1f},{cy:.1f}) rotate({tilt})"><clipPath id="ec{u}"><path d="{p}"/></clipPath>'
            f'<path d="{p}" fill="url(#eg-{kind})"/><g clip-path="url(#ec{u})">'
            f'<rect x="{-w:.0f}" y="{-h:.0f}" width="{2*w:.0f}" height="{2*h:.0f}" filter="url(#grain)" opacity=".13" style="mix-blend-mode:multiply"/>'
            + ''.join(dots) +
            f'<path d="{p}" fill="url(#rim)"/>'
            f'<ellipse cx="{-w*.17:.1f}" cy="{-h*.21:.1f}" rx="{w*.12:.1f}" ry="{h*.16:.1f}" fill="#fff" opacity=".55" filter="url(#{blur})"/>'
            f'<ellipse cx="{w*.2:.1f}" cy="{h*.36:.1f}" rx="{w*.22:.1f}" ry="{h*.08:.1f}" fill="#fff" opacity=".12" filter="url(#{blur})"/></g></g>')

def shadow(cx, cy, rx, ry, strength=.35):
    u = nid()
    return (f'<radialGradient id="sh{u}"><stop offset="0" stop-color="#2a1a0c" stop-opacity="{strength}"/>'
            f'<stop offset="1" stop-color="#2a1a0c" stop-opacity="0"/></radialGradient>'
            f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="url(#sh{u})"/>')

def straw(cx, cy, rx, ry, n, seed, front=False):
    rnd, out = random.Random(seed), []
    colours = ['#d8b26a', '#c99a4f', '#e9cd8c', '#b7863e', '#f0d9a0', '#a8773a', '#ddb874']
    while len(out) < n:
        ang, rr = rnd.uniform(0, math.tau), rnd.uniform(.3, 1.0) ** .6
        x, y = cx + math.cos(ang) * rx * rr, cy + math.sin(ang) * ry * rr
        if front and y < cy + ry * .1:
            continue
        L, a, bend = rnd.uniform(40, 120), rnd.uniform(-.55, .55) + (math.pi if rnd.random() < .5 else 0), rnd.uniform(-16, 16)
        dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2 * .55
        out.append(f'<path d="M{x-dx:.1f},{y-dy:.1f} Q{x:.1f},{y+bend:.1f} {x+dx:.1f},{y+dy:.1f}" stroke="{rnd.choice(colours)}" '
                   f'stroke-width="{rnd.uniform(1.6,4.4):.1f}" fill="none" stroke-linecap="round" opacity="{rnd.uniform(.78,1):.2f}"/>')
    return ''.join(out)

def leaf(x, y, length, width, angle):
    return (f'<g transform="translate({x},{y}) rotate({angle})"><path d="M0,0 C{width},{-length*.22} {width*.62},{-length*.78} 0,{-length} '
            f'C{-width*.62},{-length*.78} {-width},{-length*.22} 0,0 Z" fill="url(#leaf)"/>'
            f'<path d="M0,0 Q{width*.08},{-length*.5} 0,{-length*.96}" stroke="#d9efb0" stroke-opacity=".55" stroke-width="2.2" fill="none"/></g>')

def logo(cx, cy, r, ring='#ffffff'):
    u = nid()
    return (f'<circle cx="{cx}" cy="{cy}" r="{r+3}" fill="{ring}"/><circle cx="{cx}" cy="{cy}" r="{r}" fill="#fff"/>'
            f'<clipPath id="lc{u}"><circle cx="{cx}" cy="{cy}" r="{r*.92}"/></clipPath>'
            f'<image href="{LOGO}" x="{cx-r*.62}" y="{cy-r*.86}" width="{r*1.24}" height="{r*1.72}" clip-path="url(#lc{u})" preserveAspectRatio="xMidYMid meet"/>')

def pack_badge(cx, cy, w, h, n, fill=LIME, ink=DEEP):
    return (f'<g transform="translate({cx},{cy})"><path d="{egg_path(w,h)}" fill="{fill}" stroke="{ink}" stroke-width="3"/>'
            f'<text y="{-h*.2:.0f}" text-anchor="middle" font-family="Oswald" font-weight="500" font-size="{h*.13:.0f}" fill="{ink}">Pack of</text>'
            f'<text y="{h*.17:.0f}" text-anchor="middle" font-family="Oswald" font-weight="700" font-size="{h*.36:.0f}" fill="{ink}">{n}</text>'
            f'<text y="{h*.36:.0f}" text-anchor="middle" font-family="Oswald" font-weight="600" font-size="{h*.14:.0f}" fill="{ink}">EGGS</text></g>')

def defs():
    grads = ''.join(f'<radialGradient id="eg-{k}" cx="38%" cy="32%" r="78%" fx="33%" fy="24%"><stop offset="0" stop-color="{e["light"]}"/>'
                    f'<stop offset=".5" stop-color="{e["base"]}"/><stop offset="1" stop-color="{e["shade"]}"/></radialGradient>' for k, e in EGGS.items())
    return ('<defs>' + grads +
            '<radialGradient id="rim" cx="46%" cy="42%" r="62%"><stop offset=".68" stop-color="#3c2814" stop-opacity="0"/><stop offset="1" stop-color="#3c2814" stop-opacity=".24"/></radialGradient>'
            '<linearGradient id="leaf" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#1f6324"/><stop offset=".6" stop-color="#3f9135"/><stop offset="1" stop-color="#6db54a"/></linearGradient>'
            '<linearGradient id="kraft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cdb48c"/><stop offset="1" stop-color="#dcc6a2"/></linearGradient>'
            '<linearGradient id="panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b6a2b"/><stop offset="1" stop-color="#0b4a1b"/></linearGradient>'
            '<radialGradient id="cup" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#7e6140"/><stop offset="1" stop-color="#a5855c"/></radialGradient>'
            '<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="7"/><feColorMatrix type="saturate" values="0"/></filter>'
            '<filter id="pulp" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="4" seed="11"/><feColorMatrix type="saturate" values="0"/></filter>'
            '<filter id="soft" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>'
            '<filter id="soft-s" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2.5"/></filter>'
            '</defs>')

def single(kind):
    big = kind == 'jumbo'
    w, h = (270, 350) if big else (245, 318)
    cy = 468 - h / 2 + 18
    return (shadow(400, 505, 270, 40, .3) + leaf(345, 440, 235, 78, -38) + leaf(462, 448, 205, 70, 33) +
            '<ellipse cx="400" cy="478" rx="215" ry="52" fill="#8a6330" opacity=".55"/>' + straw(400, 470, 225, 56, 190, 3) +
            egg(kind, 400, cy, w, h, seed=5) + straw(400, 474, 230, 56, 120, 9, front=True))

def carton(kind, n):
    cols, e = n // 2, EGGS[kind]
    back_y, front_y, bl, br, fl, fr = 300, 392, 168, 632, 128, 672
    edge = lambda y: (bl + (fl - bl) * (y - back_y) / (front_y - back_y), br + (fr - br) * (y - back_y) / (front_y - back_y))
    s = [shadow(400, 545, 330, 30, .38)]
    # Lid, open behind the eggs, with the logo stamped on it.
    s.append(f'<path d="M{bl},{back_y} L{br},{back_y} L{br-26},34 L{bl+26},34 Z" fill="url(#kraft)"/>')
    s.append(f'<path d="M{bl},{back_y} L{br},{back_y} L{br-26},34 L{bl+26},34 Z" filter="url(#pulp)" opacity=".16" style="mix-blend-mode:multiply"/>')
    s.append(f'<path d="M{bl+26},34 L{br-26},34 L{br-24},46 L{bl+24},46 Z" fill="#b59a70"/>')
    s.append(logo(400, 104, 44, ring=GREEN))
    s.append(f'<text x="400" y="186" text-anchor="middle" font-family="Oswald" font-weight="600" font-size="30" letter-spacing="2" fill="{DEEP}">SAI BALAJI ORGANIC FARMS</text>')
    s.append(f'<text x="400" y="212" text-anchor="middle" font-family="Oswald" font-weight="500" font-size="17" letter-spacing="4" fill="#5b7a3a">FARM FRESH EGGS</text>')
    # Inside of the base and the cups.
    s.append(f'<path d="M{bl},{back_y} L{br},{back_y} L{fr},{front_y} L{fl},{front_y} Z" fill="#b8996e"/>')
    for row, t, scale in ((0, .3, .93), (1, .72, 1.0)):
        y = back_y + (front_y - back_y) * t
        left, right = edge(y)
        left, right = left + 16, right - 16
        colw = (right - left) / cols
        rx, ry = colw * .42, colw * .42 * .36
        ew = colw * .58 * scale
        eh = ew * (1.22 if kind == 'quail' else 1.28)
        for i in range(cols):
            cx = left + colw * (i + .5)
            s.append(f'<ellipse cx="{cx:.1f}" cy="{y:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="url(#cup)"/>')
            s.append(egg(kind, cx, y + ry * .35 - eh / 2, ew, eh, tilt=random.Random(i * 7 + row).uniform(-4, 4), seed=row * 10 + i))
            s.append(f'<path d="M{cx-rx:.1f},{y:.1f} A{rx:.1f},{ry:.1f} 0 0 0 {cx+rx:.1f},{y:.1f} L{cx+rx:.1f},{y+ry*1.25:.1f} L{cx-rx:.1f},{y+ry*1.25:.1f} Z" fill="#b8996e"/>'
                     f'<path d="M{cx-rx:.1f},{y:.1f} A{rx:.1f},{ry:.1f} 0 0 0 {cx+rx:.1f},{y:.1f}" stroke="#d6bf98" stroke-width="2" fill="none"/>')
    # Branded front panel.
    s.append(f'<path d="M{fl},{front_y} L{fr},{front_y} L{fr-12},540 L{fl+12},540 Z" fill="url(#panel)"/>')
    s.append(f'<path d="M{fl+12},526 L{fr-12},526 L{fr-12},540 L{fl+12},540 Z" fill="{LIME}"/>')
    s.append(f'<path d="M{fl},{front_y} L{fr},{front_y}" stroke="#3d8a45" stroke-width="3"/>')
    s.append(logo(fl + 82, 459, 44))
    s.append(f'<text x="{fl+145}" y="447" font-family="Oswald" font-weight="600" font-size="38" fill="#fff">Farm Fresh Eggs</text>')
    s.append(f'<text x="{fl+147}" y="482" font-family="Oswald" font-weight="500" font-size="23" letter-spacing="1.5" fill="{LIME}">{e["name"].upper()}</text>')
    if e['tamil']:
        s.append(f'<text x="{fl+147}" y="511" font-family="Noto Sans Tamil" font-weight="700" font-size="16" fill="#ffffff" opacity=".9">{e["tamil"]}</text>')
    s.append(pack_badge(fr - 78, 462, 74, 96, n))
    return ''.join(s)

def box(kind):
    e = EGGS[kind]
    s = [shadow(420, 528, 330, 34, .4)]
    # Top face (local coordinates mapped onto the parallelogram).
    s.append(f'<path d="M150,230 L250,150 L660,150 L560,230 Z" fill="#17602a"/>')
    s.append(f'<g transform="matrix(1,0,-0.78125,0.625,250,150)">'
             f'<rect x="0" y="116" width="410" height="12" fill="#0e4f1e"/>' + logo(62, 60, 36) +
             f'<text x="112" y="58" font-family="Oswald" font-weight="700" font-size="34" letter-spacing="1.5" fill="#fff">SAI BALAJI</text>'
             f'<text x="113" y="86" font-family="Oswald" font-weight="500" font-size="18" letter-spacing="4.5" fill="{LIME}">ORGANIC FARMS</text></g>')
    s.append('<path d="M150,230 L250,150 L660,150 L560,230 Z" fill="#fff" opacity=".07"/>')
    # Right side.
    s.append('<path d="M560,230 L660,150 L660,440 L560,520 Z" fill="#0d4a1c"/>')
    s.append(f'<g transform="matrix(0.78125,-0.625,0,1,560,230)">'
             f'<text x="64" y="150" text-anchor="middle" font-family="Oswald" font-weight="700" font-size="92" fill="#fff">30</text>'
             f'<text x="64" y="186" text-anchor="middle" font-family="Oswald" font-weight="600" font-size="24" letter-spacing="3" fill="{LIME}">EGGS</text>'
             f'<rect x="0" y="262" width="128" height="28" fill="{LIME}"/></g>')
    s.append('<path d="M560,230 L660,150 L660,440 L560,520 Z" fill="#000" opacity=".14"/>')
    # Front: the pack label.
    s.append(f'<rect x="150" y="230" width="410" height="290" fill="{LIME}"/>')
    s.append('<path d="M150,230 H560 V344 C486,318 420,404 300,388 C228,379 190,352 150,374 Z" fill="url(#panel)"/>')
    s.append(logo(214, 293, 48))
    s.append('<text x="278" y="282" font-family="Oswald" font-weight="600" font-size="40" fill="#fff">Farm Fresh Eggs</text>')
    s.append(f'<text x="279" y="322" font-family="Oswald" font-weight="700" font-size="30" letter-spacing="1.5" fill="#fff">{e["name"].upper()}</text>')
    if e['tamil']:
        s.append(f'<text x="174" y="432" font-family="Noto Sans Tamil" font-weight="700" font-size="22" fill="{DEEP}">{e["tamil"]}</text>')
    s.append(f'<text x="174" y="468" font-family="Oswald" font-weight="600" font-size="20" letter-spacing=".6" fill="{DEEP}">SAI BALAJI ORGANIC FARMS</text>')
    s.append(f'<text x="175" y="494" font-family="Oswald" font-weight="500" font-size="13" letter-spacing=".4" fill="#2f5a1f">Best before 21 days from packing</text>')
    s.append(pack_badge(497, 432, 88, 112, 30, fill='#f6fbd2'))
    s.append('<rect x="150" y="230" width="410" height="290" fill="none" stroke="#0a3d16" stroke-opacity=".25" stroke-width="2"/>')
    # A few eggs beside the box.
    s.append(shadow(640, 556, 110, 18, .4))
    s.append(egg(kind, 604, 496, 88, 114, tilt=-6, seed=2))
    s.append(egg(kind, 690, 506, 84, 108, tilt=7, seed=3))
    s.append(egg(kind, 632, 538, 82, 106, tilt=82, seed=4))
    return ''.join(s)

def svg(kind, pack):
    body = single(kind) if pack == 1 else box(kind) if pack == 30 else carton(kind, pack)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{defs()}{body}</svg>'

PAGE = ('<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" '
        'href="https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Noto+Sans+Tamil:wght@700&display=block">'
        '<style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>%s</body></html>')

if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        page = browser.new_page(viewport={'width': W, 'height': H})
        for kind, pack in IMAGES:
            page.set_content(PAGE % svg(kind, pack), wait_until='networkidle')
            page.evaluate("Promise.all([document.fonts.load('600 40px Oswald'),document.fonts.load('700 20px \"Noto Sans Tamil\"','முட்டை')]).then(()=>document.fonts.ready)")
            png = page.locator('svg').screenshot(omit_background=True)
            target = OUT / f'egg-{kind}-{pack}.webp'
            Image.open(io.BytesIO(png)).save(target, 'WEBP', quality=88, method=6)
            print(f'{target.name:24} {target.stat().st_size // 1024} KB')
        browser.close()
