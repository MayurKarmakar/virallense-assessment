"""
Samples reference sentences for the text-integrity check in run.ts, using PyMuPDF (PDF) and the raw
document XML (DOCX) so the reference does not depend on this app's parser. Re-run only when the
corpus changes:

    uv run --with pymupdf python -I eval/real/make-sentences.py test/corpus eval/real/sentences.json
"""
import sys, re, json, zipfile, pymupdf
corpus, out = sys.argv[1], sys.argv[2]
def pdf_text(p):
    d = pymupdf.open(p)
    # blocks in reading order as PyMuPDF sorts them per column; join lines within a block
    parts = []
    for pg in d:
        for b in pg.get_text("blocks", sort=False):
            if b[6] == 0: parts.append(b[4])
    return "\n\n".join(parts)
def docx_text(p):
    x = zipfile.ZipFile(p).read("word/document.xml").decode()
    paras = []
    for para in re.findall(r"<w:p[ >].*?</w:p>", x, flags=re.S):
        para = re.sub(r"<w:instrText[^>]*>.*?</w:instrText>", "", para, flags=re.S)
        paras.append(re.sub(r"<[^>]+>", "", para))
    return "\n\n".join(paras)
def sentences(text):
    text = re.sub(r"-\n(?=[a-z])", "", text)
    out = []
    for block in re.split(r"\n\s*\n", text):
        flat = re.sub(r"\s+", " ", block).strip()
        for s in re.split(r"(?<=[.!?])\s+(?=[A-Z])", flat):
            s = s.strip()
            if 80 <= len(s) <= 220 and re.match(r"^[A-Z]", s) and s.endswith(".") and len(re.findall(r"[A-Za-z]", s)) > 0.75 * len(s) and "http" not in s and "{{" not in s and "|" not in s and "](" not in s and "`" not in s:
                out.append(s)
    return out
res = {}
for f, kind in [("irs-p15-2026.pdf","pdf"),("bert-naacl-2019.pdf","pdf"),("uk-short-form-contract-v1.5A.docx","docx"),("rfc6585.txt","txt"),("k8s-deployment.md","txt")]:
    p = f"{corpus}/{f}"
    t = pdf_text(p) if kind=="pdf" else docx_text(p) if kind=="docx" else open(p, encoding="utf8").read()
    ss = sentences(t)
    step = max(1, len(ss) // 40)
    res[f] = ss[::step][:40]
    print(f, len(ss), "->", len(res[f]))
json.dump(res, open(out, "w"), indent=1, ensure_ascii=False)
