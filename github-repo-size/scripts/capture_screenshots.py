"""Regenerate the README screenshots and demo GIF in assets/.

Needs the sctl CLI connected to a browser with the userscript installed and the
browser window not minimized. Opens a background tab, captures, and closes it.

    python3 scripts/capture_screenshots.py            # writes ../assets/
    python3 scripts/capture_screenshots.py OUTDIR

Uses ~2 GitHub API requests (react, linux) unless their sizes are cached.
The copy-button frame puts a git clone command on your clipboard.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

import tempfile

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / 'assets'
OUT.mkdir(parents=True, exist_ok=True)
RAW = Path(tempfile.mkdtemp(prefix='ghrs-shots-'))
TAB = json.loads(subprocess.run(['sctl', 'tabs', 'open', 'about:blank', '--background', '-o', 'json'],
                                capture_output=True, text=True, check=True).stdout)['tabId']
TAB = str(TAB)


def sctl(*args, check=True):
    r = subprocess.run(['sctl', 'page', *args, '--tab', TAB], capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(f'{args}: {r.stderr}')
    return r.stdout


def ev(js):
    r = subprocess.run(['sctl', 'page', 'eval', js, '--tab', TAB, '-o', 'json'], capture_output=True, text=True)
    return json.loads(r.stdout)['value']


def goto(url):
    sctl('goto', url)
    sctl('wait', '--selector', '.gh-repo-size-badge:not(.is-loading)', '--timeout', '40s')
    time.sleep(1)


def theme(mode):
    # Load GitHub's default light/dark stylesheet (lazy) and switch to it.
    ev(f'''(()=>{{const l=document.querySelector('link[data-color-theme="{mode}"]');
      if(l&&!l.getAttribute('href'))l.setAttribute('href',l.dataset.href);
      const h=document.documentElement;h.setAttribute('data-color-mode','{mode}');
      h.setAttribute('data-{mode}-theme','{mode}');return 1}})()''')
    time.sleep(1.5)


def is_open():
    return ev('!!document.querySelector(".gh-repo-size-popover")')


def open_pop():
    if not is_open():
        sctl('click', '--selector', '.gh-repo-size-badge')
    time.sleep(0.9)


def close_pop():
    if is_open():
        sctl('press', 'Escape')
    time.sleep(0.3)


def hover(sel):
    sctl('hover', '--selector', sel)
    time.sleep(0.7)


def rest():
    # Park the mouse on the repo name so no tooltip is showing.
    hover('#repo-title-component img')
    ev('document.activeElement && document.activeElement.blur(); 1')


def box(extra_bottom=0):
    """CSS-px crop box around repo title + popover (whatever is open)."""
    return ev('''(()=>{const h=document.querySelector("#repo-title-component").getBoundingClientRect();
      const p=document.querySelector(".gh-repo-size-popover");const r=p?p.getBoundingClientRect():null;
      const right=Math.max(h.right, r?r.right:0, document.querySelector(".gh-repo-size-badge").getBoundingClientRect().right);
      return {x:h.left-20,y:h.top-16,r:right+24,b:(r?r.bottom:h.bottom)+20,dpr:devicePixelRatio}})()''')


def elbox(sel, pad=12):
    """CSS-px crop box around one element."""
    return ev(f'''(()=>{{const r=document.querySelector({json.dumps(sel)}).getBoundingClientRect();
      return {{x:r.left-{pad},y:r.top-{pad},r:r.right+{pad},b:r.bottom+{pad},dpr:devicePixelRatio}}}})()''')


def shot(name, b, extra_bottom=0):
    raw = RAW / f'{name}.png'
    sctl('screenshot', '-f', str(raw))
    im = Image.open(raw)
    d = b['dpr']
    crop = im.crop((int(b['x'] * d), int(b['y'] * d), int(b['r'] * d), int((b['b'] + extra_bottom) * d)))
    crop.save(OUT / f'{name}.png', optimize=True)
    return crop


frames = []
sctl('screenshot', '-f', str(RAW / 'activate.png'), '--activate')  # bring tab to front

# --- React: hero (dark + light) and demo frames -----------------------------
goto('https://github.com/react/react')
for mode in ('dark', 'light'):
    theme(mode)
    close_pop()
    open_pop()
    rest()
    shot(f'popover-{mode}', box())
    if mode == 'dark':
        shot('feature-largest', elbox('.ghrs-breakdown', 4))

theme('dark')
close_pop()
rest()
open_pop()
big = box()          # fixed crop for all GIF frames
close_pop()
rest()
frames.append((shot('f1-pill', big), 1200))
hover('.gh-repo-size-badge')
frames.append((shot('f2-pill-tip', big), 2200))
pill = ev('(()=>{const r=document.querySelector(".gh-repo-size-badge").getBoundingClientRect();return {c:(r.left+r.right)/2,b:r.bottom}})()')
shot('pill-tooltip', {**big, 'r': pill['c'] + 175, 'b': pill['b'] + 44})
sctl('click', '--selector', '.gh-repo-size-badge')
time.sleep(0.9)
rest()
frames.append((shot('f3-popover', big), 2600))
hover('.ghrs-help')
frames.append((shot('f4-help', big), 3000))
sctl('click', '--selector', '.ghrs-icon-btn')
time.sleep(0.5)
frames.append((shot('f5-copied', big), 1800))
clone_box = elbox('.gh-repo-size-popover .ghrs-section:last-child', 0)
clone_box['y'] -= 22   # keep the "Copied!" tooltip, which sits above the button
shot('feature-clone', clone_box)
rest()
frames.append((shot('f6-end', big), 1200))

# --- Linux: partial label ---------------------------------------------------
close_pop()
goto('https://github.com/torvalds/linux')
theme('dark')
open_pop()
if not ev('!!document.querySelector(".ghrs-flag")'):
    sctl('click', '--selector', '.ghrs-breakdown button')
    sctl('wait', '--selector', '.ghrs-flag', '--timeout', '90s')
    time.sleep(0.5)
hover('.ghrs-flag')
shot('partial', box())
close_pop()

# --- GIF --------------------------------------------------------------------
w = max(f.width for f, _ in frames)
h = max(f.height for f, _ in frames)
scale = min(1.0, 900 / w)
size = (int(w * scale), int(h * scale))
imgs = []
for f, _ in frames:
    canvas = Image.new('RGB', (w, h), f.getpixel((2, 2)))
    canvas.paste(f, (0, 0))
    imgs.append(canvas.resize(size, Image.LANCZOS).convert('P', palette=Image.ADAPTIVE, colors=128))
imgs[0].save(OUT / 'demo.gif', save_all=True, append_images=imgs[1:],
             duration=[d for _, d in frames], loop=0, optimize=True, disposal=2)
for name in ('f1-pill', 'f2-pill-tip', 'f3-popover', 'f4-help', 'f5-copied', 'f6-end'):
    (OUT / f'{name}.png').unlink(missing_ok=True)   # GIF frames only
subprocess.run(['sctl', 'tabs', 'close', TAB], capture_output=True)
print('done', size, OUT)
