#!/usr/bin/env python3
"""Chrome Web Store assets from the demo screens: five 1280x800 screenshots with a
headline, the 440x280 small promo tile, and the 1400x560 marquee tile.

    cd extension && npx wxt build && CHROME_PATH=... node scripts/demo.mjs ../docs/screens
    python3 scripts/store-assets.py ../docs/screens ../docs/store

Headlines are drawn on the image: people read them in the gallery, and Google does not
index screenshot text, so the keywords belong in the name, summary and description,
not here. Stand-in data only (the demo seeds Acme Tracker, PAY-231). Needs Pillow.
Order and captions: docs/STORE-LISTING.md -> Assets.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ACCENT = (79, 70, 229)  # --wp-accent
ACCENT_DARK = (55, 48, 163)
WHITE = (255, 255, 255)

# (demo file, output name, headline, crop box on the source or None for the top 1280x800)
SHOTS = [
    ('04-hourly-prompt.png', '01-hourly-card.png', 'One question an hour. Done in seconds.', None),
    ('08-review-timesheet.png', '02-zoho-timesheet.png', 'Your Zoho timesheet, written for you.', None),
    ('02-checkin-forced-overlay.png', '03-check-in-reminder.png', 'Never miss a Zoho People check-in.', None),
    ('10-regularisation.png', '04-regularisation.png', 'Missed punches found before payroll.', None),
    ('14-wrapup-forced.png', '05-wrap-up.png', 'Close the day in one click.', None),
]

FONTS = ['/System/Library/Fonts/SFNS.ttf', '/System/Library/Fonts/HelveticaNeue.ttc', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    for f in FONTS:
        if Path(f).exists():
            try:
                ft = ImageFont.truetype(f, size)
                if bold:
                    try:
                        ft.set_variation_by_name('Bold')
                    except Exception:
                        pass
                return ft
            except OSError:
                continue
    return ImageFont.load_default(size)


def background(w: int, h: int) -> Image.Image:
    """A vertical accent gradient, so the white UI card stands out from it."""
    bg = Image.new('RGB', (w, h), ACCENT)
    px = bg.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(round(ACCENT[i] * (1 - t) + ACCENT_DARK[i] * t) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return bg


def rounded(im: Image.Image, r: int) -> Image.Image:
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), r, fill=255)
    out = im.convert('RGBA')
    out.putalpha(mask)
    return out


def screenshot(src: Path, headline: str, crop) -> Image.Image:
    W, H, TOP = 1280, 800, 132
    shot = Image.open(src).convert('RGB')
    shot = shot.crop(crop or (0, 0, min(shot.width, 1280), min(shot.height, 800)))
    room_w, room_h = W - 120, H - TOP - 40
    k = min(room_w / shot.width, room_h / shot.height)
    shot = shot.resize((round(shot.width * k), round(shot.height * k)), Image.LANCZOS)
    canvas = background(W, H).convert('RGBA')
    x, y = (W - shot.width) // 2, TOP
    shadow = Image.new('RGBA', (shot.width + 40, shot.height + 40), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((20, 24, shot.width + 20, shot.height + 20), 14, fill=(0, 0, 0, 90))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(12)), (x - 20, y - 20))
    canvas.alpha_composite(rounded(shot, 12), (x, y))
    d = ImageDraw.Draw(canvas)
    f = font(46)
    tw = d.textlength(headline, font=f)
    d.text(((W - tw) / 2, 44), headline, font=f, fill=WHITE)
    return canvas.convert('RGB')


def promo_tile(icon: Path) -> Image.Image:
    W, H = 440, 280
    tile = background(W, H).convert('RGBA')
    d = ImageDraw.Draw(tile)
    badge = Image.new('RGBA', (84, 84), (0, 0, 0, 0))
    ImageDraw.Draw(badge).rounded_rectangle((0, 0, 83, 83), 20, fill=WHITE)
    ic = Image.open(icon).convert('RGBA').resize((60, 60), Image.LANCZOS)
    badge.alpha_composite(ic, (12, 12))
    tile.alpha_composite(badge, (36, 40))
    d.text((136, 50), 'WorkPulse', font=font(40), fill=WHITE)
    d.text((138, 100), 'for Zoho People', font=font(20, bold=False), fill=(224, 231, 255))
    lines = ['Timesheet & attendance', 'reminders, one question', 'an hour.']
    for i, line in enumerate(lines):
        d.text((36, 152 + i * 32), line, font=font(26), fill=WHITE)
    return tile.convert('RGB')


def marquee(icon: Path, screen: Path) -> Image.Image:
    """1400x560: only used if the Store features the item in its marquee. Words left, the hourly card right."""
    W, H = 1400, 560
    tile = background(W, H).convert('RGBA')
    d = ImageDraw.Draw(tile)
    badge = Image.new('RGBA', (96, 96), (0, 0, 0, 0))
    ImageDraw.Draw(badge).rounded_rectangle((0, 0, 95, 95), 22, fill=WHITE)
    badge.alpha_composite(Image.open(icon).convert('RGBA').resize((68, 68), Image.LANCZOS), (14, 14))
    tile.alpha_composite(badge, (80, 96))
    d.text((196, 104), 'WorkPulse', font=font(56), fill=WHITE)
    for i, line in enumerate(['Your Zoho People timesheet,', 'written while you remember.']):
        d.text((80, 240 + i * 58), line, font=font(44), fill=WHITE)
    d.text((80, 380), 'Check-in reminders · one question an hour · missed punches caught', font=font(22, bold=False), fill=(224, 231, 255))
    shot = Image.open(screen).convert('RGB').crop((360, 36, 920, 790))
    k = (H - 80) / shot.height
    shot = shot.resize((round(shot.width * k), H - 80), Image.LANCZOS)
    tile.alpha_composite(rounded(shot, 14), (W - shot.width - 70, 40))
    return tile.convert('RGB')


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    screens, store = Path(sys.argv[1]), Path(sys.argv[2])
    (store / 'screenshots').mkdir(parents=True, exist_ok=True)
    (store / 'promo').mkdir(parents=True, exist_ok=True)
    missing = [s for s, *_ in SHOTS if not (screens / s).exists()]
    if missing:
        print('Missing demo screens (run scripts/demo.mjs first):', ', '.join(missing))
        return 1
    for src, out, headline, crop in SHOTS:
        im = screenshot(screens / src, headline, crop)
        im.save(store / 'screenshots' / out, optimize=True)
        print(f'{out}  {im.width}x{im.height}  "{headline}"')
    icon = Path(__file__).resolve().parent.parent / 'public' / 'icon' / '128.png'
    tile = promo_tile(icon)
    tile.save(store / 'promo' / 'small-tile-440x280.png', optimize=True)
    print(f'small-tile-440x280.png  {tile.width}x{tile.height}')
    m = marquee(icon, screens / '04-hourly-prompt.png')
    m.save(store / 'promo' / 'marquee-1400x560.png', optimize=True)
    print(f'marquee-1400x560.png  {m.width}x{m.height}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
