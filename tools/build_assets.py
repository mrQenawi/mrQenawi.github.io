"""
Build web-ready assets for qenawi.com from the raw work folder.

    python tools/build_assets.py [SOURCE_DIR]

SOURCE_DIR defaults to ../2026 (next to this repo). Everything is written into
assets/ and js/data.js. Re-running skips files that are already built, so you
can drop new work into the source folder and run it again.

- images  -> .webp, max 1600px long edge (+ 480px thumbnail)
- videos  -> H.264 .mp4 (crf 26, max 1080px wide, no audio track kept if silent)
             + poster frame thumbnail
- PDFs    -> calendars: one .webp per page (for the flipbook)
             logos: rendered to transparent .webp
- svg     -> copied as is
"""
import json, re, shutil, subprocess, sys
from pathlib import Path

import pymupdf
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "2026"
OUT = ROOT / "assets"
IMG_EXT = {".png", ".jpg", ".jpeg", ".webp"}
VID_EXT = {".mp4", ".mov"}

# sections switched off for now (the build keeps their code)
INCLUDE_MUSIC = False
INCLUDE_TOOLS = False

Image.MAX_IMAGE_PIXELS = None


def slug(s):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s[:60] or "x"


def nice_title(stem):
    # "01 - Name" / "01_Name" / "01. Name": the number is only for ordering
    t = strip_num(stem)
    # Firefly mockup names: pull the product out of the prompt
    m = re.match(r"Firefly_.*?_(.*)", t)
    if m:
        t = re.split(r",| with | front view", m.group(1))[0]
        t = re.sub(r"\b(realistic|mockup|studio|photography)\b", "", t)
    t = re.sub(r"\s*\d{6}\+?(\(\d\))?$", "", t)
    t = re.sub(r"\s+IG\b", "", t)
    t = re.sub(r"\s+", " ", t).strip(" -_")
    return t


def save_webp(im, dest, max_edge):
    im = im.copy()
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
    im.thumbnail((max_edge, max_edge), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, "WEBP", quality=82, method=6)
    return im.size


_taken = {}


def out_base(path, dest_dir):
    """Built file name without the ordering number, unless another file in the
    same folder would end up with the same name."""
    base = slug(strip_num(path.stem))
    key = (dest_dir, base)
    if _taken.setdefault(key, path) != path:
        base = slug(path.stem)
    return base


def image_item(path, dest_dir):
    base = out_base(path, dest_dir)
    full, thumb = dest_dir / f"{base}.webp", dest_dir / f"{base}.t.webp"
    with Image.open(path) as im:
        size = im.size
        if not full.exists():
            save_webp(im, full, 1600)
        if not thumb.exists():
            save_webp(im, thumb, 480)
    return {"type": "image", "title": nice_title(path.stem),
            "src": rel(full), "thumb": rel(thumb), "w": size[0], "h": size[1]}


def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def video_item(path, dest_dir):
    base = out_base(path, dest_dir)
    out, thumb = dest_dir / f"{base}.mp4", dest_dir / f"{base}.t.webp"
    dest_dir.mkdir(parents=True, exist_ok=True)
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height", "-of", "json", str(path)]))
    w, h = probe["streams"][0]["width"], probe["streams"][0]["height"]
    if not out.exists():
        tmp = out.with_suffix(".tmp.mp4")
        run(["ffmpeg", "-y", "-i", str(path),
             "-vf", "scale='min(1080,iw)':-2", "-c:v", "libx264", "-preset", "medium",
             "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
             "-c:a", "aac", "-b:a", "128k", str(tmp)])
        tmp.replace(out)
    if not thumb.exists():
        png = thumb.with_suffix(".png")
        run(["ffmpeg", "-y", "-ss", "1", "-i", str(path), "-frames:v", "1", str(png)])
        with Image.open(png) as im:
            save_webp(im, thumb, 480)
        png.unlink()
    return {"type": "video", "title": nice_title(path.stem),
            "src": rel(out), "thumb": rel(thumb), "w": w, "h": h}


def pdf_pages(path, dest_dir, alpha=False, max_edge=1600):
    doc = pymupdf.open(path)
    pages = []
    base = slug(strip_num(path.stem))
    for i, page in enumerate(doc):
        dest = dest_dir / f"{base}-{i + 1:02d}.webp"
        if not dest.exists():
            zoom = max_edge / max(page.rect.width, page.rect.height)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=alpha)
            im = Image.frombytes("RGBA" if alpha else "RGB", (pix.width, pix.height), pix.samples)
            save_webp(im, dest, max_edge)
        pages.append(rel(dest))
    r = doc[0].rect
    return pages, (round(r.width), round(r.height))


def rel(p):
    return p.relative_to(ROOT).as_posix()


def natural(p):
    return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p.name.lower())]


def media_in(folder, dest_dir, skip=()):
    texts, _ = folder_texts(folder)
    items = []
    for p in sorted(folder.iterdir(), key=natural):
        if p.is_dir() or p.name in skip or " copy." in p.name:
            continue
        ext = p.suffix.lower()
        n_before = len(items)
        try:
            if ext in IMG_EXT:
                items.append(image_item(p, dest_dir))
            elif ext in VID_EXT:
                items.append(video_item(p, dest_dir))
            elif ext == ".svg":
                dest = dest_dir / f"{out_base(p, dest_dir)}.svg"
                dest_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(p, dest)
                items.append({"type": "image", "title": nice_title(p.stem), "src": rel(dest), "thumb": rel(dest)})
            elif ext == ".pdf":
                pages, (w, h) = pdf_pages(p, dest_dir, alpha=True, max_edge=1400)
                items.append({"type": "image", "title": nice_title(p.stem), "src": pages[0],
                              "thumb": pages[0], "w": w, "h": h})
            else:
                continue
            text = texts.get(strip_num(p.stem).lower())
            if text and len(items) > n_before:
                items[-1]["text"] = text
            print("  ok ", p.name)
        except Exception as e:  # keep going, report at the end
            print("  !! ", p.name, e)
    return items


NUM = re.compile(r"^\d{1,3}\s*[-_.)]\s*")


def strip_num(name):
    return NUM.sub("", name)


def folder_texts(folder):
    """Text files in a folder.
    - "<same name as a piece>.txt" (ordering number optional) is shown above that
      piece in the viewer.
    - any other .txt is the folder's caption, shown above its thumbnails.
    Returns ({piece name: text}, caption)."""
    pieces = {strip_num(p.stem).lower() for p in folder.iterdir()
              if p.is_file() and p.suffix.lower() != ".txt"}
    texts, notes = {}, []
    for t in sorted(folder.glob("*.txt"), key=natural):
        body = t.read_text(encoding="utf-8-sig").strip()
        key = strip_num(t.stem).lower()
        if key in pieces:
            texts[key] = body
        elif body:
            notes.append(body)
    return texts, "\n\n".join(notes)


def section(id_, label, groups):
    return {"id": id_, "label": label, "groups": groups}


def group(label, items):
    return {"label": label, "items": items}


def books_in(folder, dest_dir):
    """Calendars: every PDF becomes a flip-through book."""
    texts, _ = folder_texts(folder)
    items = []
    for p in sorted(folder.glob("*.pdf"), key=natural):
        d = dest_dir / slug(strip_num(p.stem))
        pages, (w, h) = pdf_pages(p, d)
        thumb = d / "cover.t.webp"
        if not thumb.exists():
            with Image.open(ROOT / pages[0]) as im:
                save_webp(im, thumb, 480)
        items.append({"type": "book", "title": nice_title(p.stem), "pages": pages,
                      "thumb": rel(thumb), "w": w, "h": h})
        if texts.get(strip_num(p.stem).lower()):
            items[-1]["text"] = texts[strip_num(p.stem).lower()]
        print("  ok ", p.name, len(pages), "pages")
    return items


def groups_in(folder, dest_dir, label, books=False):
    """Files directly in a folder form one group; each subfolder (at any depth)
    adds its own group after it, in numbered order."""
    out = []
    items = books_in(folder, dest_dir) if books else media_in(folder, dest_dir)
    _, note = folder_texts(folder)
    if items:
        g = group(label, items)
        if note:
            g["note"] = note
        out.append(g)
    for sub in sorted((d for d in folder.iterdir() if d.is_dir()), key=natural):
        name = strip_num(sub.name)
        out += groups_in(sub, dest_dir / slug(name), name, books)
    return out


def menu_label(name):
    # long "X & Y" names break onto two lines, like the design
    return name.replace(" & ", " &\n") if len(name) > 14 else name


def main():
    print("source:", SRC)
    data = []

    # Every numbered top-level folder ("01 - Branding & Art Direction") is a menu
    # section, in number order. Unnumbered folders stay off the site.
    for folder in sorted((d for d in SRC.iterdir() if d.is_dir() and NUM.match(d.name)), key=natural):
        name = strip_num(folder.name)
        id_ = slug(name)
        print(name)
        groups = groups_in(folder, OUT / id_, name, books="calendar" in id_)
        if groups:
            data.append(section(id_, menu_label(name), groups))

    if INCLUDE_MUSIC:
        add_music(data)
    if INCLUDE_TOOLS:
        add_tools(data)

    write_data(data)
    prune(data)
    stamp_versions()


def stamp_versions():
    """Add ?v=<content hash> to the page's CSS/JS links, so browsers fetch the
    new files after every change instead of showing a saved old copy."""
    import hashlib
    page = ROOT / "index.html"
    html = page.read_text(encoding="utf-8")
    for f in ("css/style.css", "js/data.js", "js/main.js"):
        v = hashlib.sha1((ROOT / f).read_bytes()).hexdigest()[:8]
        html = re.sub(re.escape(f) + r'(\?v=\w+)?"', f'{f}?v={v}"', html)
    page.write_text(html, encoding="utf-8")
    print("stamped versions in index.html")


def add_music(data):
    print("music")
    links = (SRC / "Music/links.txt").read_text(encoding="utf-8")
    ids = re.findall(r"(?:v=|youtu\.be/)([\w-]{11})", links)
    titles = {}
    for i in ids:  # public oEmbed lookup for the video titles
        try:
            import urllib.request
            with urllib.request.urlopen(f"https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={i}", timeout=10) as r:
                titles[i] = json.load(r)["title"]
        except Exception as e:
            print("  !! title", i, e)
    data.append(section("music", "Music", [group("Music", [
        {"type": "youtube", "id": i, "title": titles.get(i, f"Video {n + 1}"),
         "thumb": f"https://i.ytimg.com/vi/{i}/hqdefault.jpg", "w": 16, "h": 9}
        for n, i in enumerate(ids)])]))


def add_tools(data):
    print("design tools")
    dt = SRC / "Design Tools (made with Claude Code)"
    tools = []
    for p in sorted(dt.glob("*.html"), key=lambda x: x.name.lower()):
        dest = OUT / "tools" / f"{slug(p.stem)}.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dest)
        tools.append({"type": "tool", "title": nice_title(p.stem).replace("-", " ").replace("_", " "),
                      "src": rel(dest)})
    qvj = media_in(dt / "QVJ", OUT / "tools/qvj")
    qvj_text = (dt / "QVJ/page text.txt").read_text(encoding="utf-8").strip()
    plugins = [p.stem for p in sorted((dt / "After Effects").glob("*.aex"))]
    data.append(section("tools", "Design Tools", [
        group("Browser Tools", tools),
        dict(group("QVJ", qvj), note=qvj_text),
        dict(group("After Effects Plugins", []), list=plugins),
    ]))



def write_data(data):
    js = ROOT / "js/data.js"
    js.parent.mkdir(parents=True, exist_ok=True)
    js.write_text("// generated by tools/build_assets.py — edit titles here or in the script\n"
                  "window.PORTFOLIO = " + json.dumps(data, indent=1, ensure_ascii=False) + ";\n",
                  encoding="utf-8")
    print("wrote", js)


def prune(data):
    """Delete built files no longer referenced (renamed or removed sources)."""
    used = set()
    def walk(x):
        if isinstance(x, dict): [walk(v) for v in x.values()]
        elif isinstance(x, list): [walk(v) for v in x]
        elif isinstance(x, str) and x.startswith("assets/"): used.add(x)
    walk(data)
    n = 0
    for f in OUT.rglob("*"):
        rel_ = rel(f)
        if f.is_file() and not rel_.startswith(("assets/home/", "assets/fonts/")) and rel_ not in used:
            f.unlink(); n += 1
    for d in sorted(OUT.rglob("*"), key=lambda p: -len(p.parts)):
        if d.is_dir() and not any(d.iterdir()):
            d.rmdir()
    print("pruned", n, "unused files")


if __name__ == "__main__":
    main()
