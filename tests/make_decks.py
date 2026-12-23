"""Create test decks: uv run --with anki --with genanki tests/make_decks.py OUTDIR"""
import os, struct, sys, tempfile, zlib, math, wave
from anki.collection import Collection, ExportAnkiPackageOptions, DeckIdLimit
out = sys.argv[1]; os.makedirs(out, exist_ok=True); tmp = tempfile.mkdtemp()
def png(path, rgb):
    raw = b"".join(b"\0" + bytes(rgb) * 60 for _ in range(40)); ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", 60, 40, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b""))
def wav(path):
    with wave.open(path, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"".join(struct.pack("<h", int(9000 * math.sin(i / 3))) for i in range(2400)))
col = Collection(os.path.join(tmp, "c.anki2"))
def add(deck, model, fields):
    n = col.new_note(col.models.by_name(model)); n.fields = fields; col.add_note(n, col.decks.id(deck))
wav(os.path.join(tmp, "s.wav")); snd = col.media.add_file(os.path.join(tmp, "s.wav"))
for i, (c, r) in enumerate({"red": (200, 30, 30), "green": (30, 160, 60), "blue": (40, 60, 200), "yellow": (240, 210, 40), "grey": (128, 128, 128)}.items()):
    p = os.path.join(tmp, f"colour {c}é.png"); png(p, r); name = col.media.add_file(p)
    add("Mixed::1 Colours", "Basic", [f'<img src="{name}">', f"{c} [sound:{snd}]"])
for q, a in [("猫", "cat"), ("犬", "dog"), ("<ruby>鳥<rt>とり</rt></ruby>", "bird"), ("魚", "fish; a fish"), ("馬 &amp; 牛", "horse / cow"), ("हिन्दी", "Hindi")]: add("Mixed::2 Words", "Basic (and reversed card)", [q, a])
for t in ["The capital of France is {{c1::Paris}} on the {{c2::Seine::river}}.", "Water is {{c1::H2O}}.", "The Sun is a {{c1::star}}.", "{{c1::Rome}} is in {{c2::Italy}}."]: add("Mixed::3 Facts", "Cloze", [t, "extra"])
add("Mixed::4 Long", "Basic", ["Explain photosynthesis", "Plants turn light, water and carbon dioxide into sugar and oxygen. " * 4])
add("Mixed::4 Long", "Basic", ["Say it", "the quick brown fox jumps"])
evil = '<img src=x onerror="window.PWNED=1"><script>window.PWNED=1</script><svg onload="window.PWNED=1"></svg><a href="javascript:window.PWNED=1">click</a><iframe srcdoc="<script>parent.PWNED=1</script>"></iframe>'
for i in range(5): add("Mixed::5 Hostile", "Basic", [f"hostile {i} {evil}", f"&lt;img src=x onerror=window.PWNED=1&gt; {i}{evil}"])
# formulas in every notation Anki has used, and image occlusion
maths = [(r"Derivative of \(x^2\)", r"\(2x\)"), (r"\[\int_0^1 x\,dx\]", r"\(\frac{1}{2}\)"), ("[$]a &lt; b[/$] means", "[$$]b > a[/$$]"), (r"[latex]$\sqrt{x^2}$[/latex]", r"\(|x|\)"),
         (r"Water", r"\(\ce{H2O}\)"), (r"Cube root of \(-1\)", "-1"), (r"Broken \(\frac{1\)", r"\(\href{javascript:alert(1)}{x}\)")]
for q, a in maths: add("Mixed::6 Maths", "Basic", [q, a])
add("Mixed::6 Maths", "Cloze", [r"\(e^{i\pi} + 1 = {{c1::0}}\) by {{c2::Euler::who}}, so \({{c3::e^{i\pi} }} = -1\)", ""])
png(os.path.join(tmp, "map.png"), (150, 190, 220)); col.add_image_occlusion_notetype()
def occlude(shapes, header, extra):
    col.decks.select(col.decks.id("Mixed::7 Pictures")); col.decks.set_current(col.decks.id("Mixed::7 Pictures"))
    col.add_image_occlusion_note(notetype_id=col.models.by_name("Image Occlusion")["id"], image_path=os.path.join(tmp, "map.png"), occlusions=shapes, header=header, back_extra=extra, tags=[])
occlude("{{c1::image-occlusion:rect:left=.1:top=.1:width=.3:height=.2:oi=1}}<br>{{c2::image-occlusion:ellipse:left=.5:top=.5:rx=.15:ry=.2:oi=1}}<br>{{c3::image-occlusion:polygon:left=.6:top=.1:points=.6,.1 .9,.1 .75,.4:oi=1}}<br>{{c0::image-occlusion:text:left=.1:top=.7:text=a\\:b:scale=1:fs=.12:oi=1}}<br>", "Hide all", "Extra note")
occlude("{{c1::image-occlusion:rect:left=.2:top=.2:width=.3:height=.2:angle=1250}}<br>{{c2::image-occlusion:rect:left=.6:top=.6:width=.2:height=.2}}<br>", "Hide one", "")
io = col.models.new("Image Occlusion Enhanced")
for name in ["ID (hidden)", "Header", "Image", "Question Mask", "Footer", "Remarks", "Sources", "Extra 1", "Extra 2", "Answer Mask", "Original Mask"]: col.models.add_field(io, col.models.new_field(name))
t = col.models.new_template("IO Card"); t["qfmt"] = "{{Image}}{{Question Mask}}"; t["afmt"] = "{{Image}}{{Answer Mask}}{{Header}}"; col.models.add_template(io, t); col.models.add(io)
def svg(n, body): open(os.path.join(tmp, n), "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40">{body}</svg>'); return col.media.add_file(os.path.join(tmp, n))
qm = svg("q.svg", '<rect x="5" y="5" width="20" height="10" fill="#ff7e7e"/><rect x="35" y="20" width="20" height="10" fill="#ffeba2"/>'); am = svg("a.svg", '<rect x="35" y="20" width="20" height="10" fill="#ffeba2"/>')
im = col.media.add_file(os.path.join(tmp, "map.png")); n = col.new_note(col.models.by_name("Image Occlusion Enhanced"))
n["ID (hidden)"], n["Header"], n["Image"], n["Question Mask"], n["Answer Mask"], n["Remarks"] = "id-ao-1", "Add-on", f'<img src="{im}">', f'<img src="{qm}">', f'<img src="{am}">', "Remark"; col.add_note(n, col.decks.id("Mixed::7 Pictures"))
did = col.decks.id("Mixed")
for legacy in (False, True):
    col.export_anki_package(out_path=os.path.join(out, "legacy.apkg" if legacy else "modern.apkg"), limit=DeckIdLimit(did),
        options=ExportAnkiPackageOptions(with_scheduling=False, with_deck_configs=False, with_media=True, legacy=legacy))
open(os.path.join(out, "broken.apkg"), "wb").write(b"not a deck")
# a big deck
big = Collection(os.path.join(tmp, "big.anki2")); m = big.models.by_name("Basic"); d = big.decks.id("Big")
from anki.collection import AddNoteRequest
reqs = []
for i in range(15000):
    n = big.new_note(m); n.fields = [f"<b>question {i}</b>", f"answer {i}"]; reqs.append(AddNoteRequest(n, d))
big.add_notes(reqs)
big.export_anki_package(out_path=os.path.join(out, "big.apkg"), limit=DeckIdLimit(d), options=ExportAnkiPackageOptions(with_scheduling=False, with_deck_configs=False, with_media=False, legacy=False))
print(sorted((f, os.path.getsize(os.path.join(out, f))) for f in os.listdir(out)))
