"""Build the user manuals (PDF) from their Markdown source.

    python3 docs/manual/build.py            # both
    python3 docs/manual/build.py en         # one

Needs Python's markdown and playwright (with its Chromium). The source is docs/manual/<lang>.md: a front
block (title, subtitle, tagline, edition, footer, page), then Markdown: "# n. Chapter" starts a page,
"## n.n" a section, pipe tables (a first column with an icon image: the tool as it looks in GNEZDO),
"![caption](img/name)" a screenshot with its caption. Images are in docs/manual/img.
"""
import html
import os
import re
import sys

import markdown
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = {"en": "GNEZDO_User_Manual-eng.pdf", "sl": "GNEZDO_Navodila_za_uporabo-slo.pdf"}

CSS = """
@page { size: A4; margin: 20mm 20mm 22mm 20mm;
  @bottom-left { content: var(--footer); font: 8pt Helvetica, Arial, "Liberation Sans", sans-serif; color: #64748b; }
  @bottom-right { content: var(--page) " " counter(page); font: 8pt Helvetica, Arial, "Liberation Sans", sans-serif; color: #64748b; } }
@page :first { @bottom-left { content: none; } @bottom-right { content: none; } }
html { font: 10pt/1.38 Helvetica, Arial, "Liberation Sans", sans-serif; color: #1e293b; }
body { margin: 0; }
.cover { height: 247mm; position: relative; break-after: page; }
.cover img { width: 44mm; position: absolute; left: -4mm; top: 64mm; }
.cover h1 { position: absolute; top: 112mm; margin: 0; font-size: 46pt; color: #0f172a; break-before: auto; }
.cover .sub { position: absolute; top: 133mm; font-size: 18pt; }
.cover .tag { position: absolute; top: 144mm; font-size: 11pt; color: #64748b; }
.cover .ed { position: absolute; bottom: 0; font-size: 9pt; color: #64748b; }
h1 { font-size: 20pt; color: #0f172a; margin: 0 0 12pt; break-before: page; }
h2 { font-size: 13pt; color: #0f766e; margin: 16pt 0 6pt; break-after: avoid; }
h3 { font-size: 11pt; color: #0f172a; margin: 12pt 0 4pt; break-after: avoid; }
p { margin: 0 0 7pt; }
ul { margin: 0 0 8pt; padding-left: 13pt; }
li { margin: 0 0 4pt; }
p.shot { margin: 4pt 0 10pt; break-inside: avoid; }
p.shot img { width: 100%; border: 0.5pt solid #e2e8f0; display: block; }
p.shot .cap { display: block; font-size: 8pt; font-style: italic; color: #64748b; margin-top: 3pt; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 12pt; font-size: 9pt; }
thead { display: table-header-group; }
th { background: #f1f5f9; color: #0f172a; text-align: left; padding: 6pt 5pt; font-weight: bold; }
td { padding: 6pt 5pt; vertical-align: top; border-bottom: 0.6pt solid #e2e8f0; }
tr { break-inside: avoid; }
td:first-child { color: #0f172a; }
td img { width: 31pt; display: block; margin: -2pt 0; }
td.ic { width: 46pt; }
table.icons td:nth-child(2) { width: 75pt; font-weight: bold; color: #0f172a; }
table.plain td:first-child { width: 110pt; font-weight: bold; }
code { font-family: inherit; }
.new { color: #0f766e; }
"""


def build(lang: str) -> str:
    src = open(os.path.join(HERE, f"{lang}.md"), encoding="utf8").read()
    front, body = re.match(r"^---\n(.*?)\n---\n(.*)$", src, re.S).groups()
    meta = dict(re.findall(r"^(\w+):\s*(.*)$", front, re.M))
    md = markdown.Markdown(extensions=["tables"])
    h = md.convert(body)
    # screenshots: a paragraph holding only an image, with its caption under it
    h = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)" ?/?></p>',
               lambda m: f'<p class="shot"><img src="{m.group(2)}" alt=""><span class="cap">{m.group(1)}</span></p>', h)
    # tables with an icon column
    def table(m):
        t = m.group(0)
        icons = "<img" in t
        t = t.replace("<table>", f'<table class="{"icons" if icons else "plain"}">', 1)
        if icons:
            t = re.sub(r"<tr>\s*<td>", '<tr>\n<td class="ic">', t)
        return t
    h = re.sub(r"<table>.*?</table>", table, h, flags=re.S)
    cover = (f'<section class="cover"><img src="img/logo.png" alt=""><h1>{html.escape(meta["title"])}</h1>'
             f'<div class="sub">{html.escape(meta["subtitle"])}</div><div class="tag">{html.escape(meta["tagline"])}</div>'
             f'<div class="ed">{html.escape(meta["edition"])}</div></section>')
    page = (f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><title>{html.escape(meta["title"])} - {html.escape(meta["subtitle"])}</title>'
            f'<style>:root {{ --footer: "{meta["footer"]}"; --page: "{meta["page"]}"; }}{CSS}</style></head><body>{cover}{h}</body></html>')
    out = os.path.join(HERE, f"{lang}.html")
    open(out, "w", encoding="utf8").write(page)
    return out


def main():
    langs = sys.argv[1:] or ["en", "sl"]
    with sync_playwright() as p:
        b = p.chromium.launch()
        for lang in langs:
            f = build(lang)
            pg = b.new_page()
            pg.goto("file://" + f)
            pg.wait_for_load_state("networkidle")
            dest = os.path.join(os.path.dirname(HERE), OUT[lang])
            pg.pdf(path=dest, prefer_css_page_size=True, print_background=True)
            pg.close()
            os.remove(f)
            print(dest)
        b.close()


if __name__ == "__main__":
    main()
