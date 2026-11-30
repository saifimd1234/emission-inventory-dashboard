"""Build a self-contained, printable explanation from Markdown; no network resources.

Requires Python's markdown package. Flowcharts deliberately use a small supported
Mermaid subset (named rectangular nodes and simple directed edges) in the source.
"""
from pathlib import Path
from html import escape
import json
import re
import textwrap
import markdown

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/professor-guide.md'
OUT = ROOT / 'public/project-explained.html'
DIAGRAMS = ROOT / 'docs/diagrams'
DIAGRAMS.mkdir(exist_ok=True)
text = SOURCE.read_text(encoding='utf-8')
diagram_number = 0


def diagram(match):
    global diagram_number
    diagram_number += 1
    code = match.group(1)
    nodes = dict(re.findall(r'\b(\w+)\[([^\]]+)\]', code))
    edges = re.findall(r'^\s*(\w+)\s*-->\s*(\w+)', code, re.M)
    rank = {k: 0 for k in nodes}
    for _ in nodes:
        for a, b in edges:
            rank[b] = max(rank[b], rank[a] + 1)
    levels = [[k for k in nodes if rank[k] == r] for r in range(max(rank.values()) + 1)]
    positions, labels = {}, {}
    y = 26
    for row in levels:
        count = len(row)
        width = min(624, (688 - 20 * (count - 1)) / count)
        max_chars = max(18, int((width - 28) / 8.1))
        for key in row:
            labels[key] = textwrap.wrap(nodes[key], width=max_chars)
        height = max(62, max(len(labels[k]) for k in row) * 22 + 26)
        span = count * width + (count - 1) * 20
        for col, key in enumerate(row):
            positions[key] = ((720 - span) / 2 + col * (width + 20), y, width, height)
        y += height + 48
    height_total = y - 22
    marker = f'arrow-{diagram_number}'
    title = f'Flowchart {diagram_number}: ' + nodes[next(iter(nodes))]
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 {height_total}" role="img" aria-labelledby="title-{diagram_number}">',
             f'<title id="title-{diagram_number}">{escape(title)}</title>',
             '<desc>' + escape('; '.join(f'{nodes[a]} leads to {nodes[b]}' for a, b in edges)) + '</desc>',
             f'<defs><marker id="{marker}" markerWidth="9" markerHeight="9" refX="8" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="none" stroke="#64756e" stroke-width="1.5"/></marker></defs>']
    for a, b in edges:
        ax, ay, aw, ah = positions[a]
        bx, by, bw, _ = positions[b]
        sx, sy, ex, ey = ax + aw / 2, ay + ah, bx + bw / 2, by - 3
        mid = (sy + ey) / 2
        parts.append(f'<path d="M{sx},{sy} C{sx},{mid} {ex},{mid} {ex},{ey}" fill="none" stroke="#64756e" stroke-width="1.6" marker-end="url(#{marker})"/>')
    for key, (x, yy, w, h) in positions.items():
        parts.append(f'<rect x="{x}" y="{yy}" width="{w}" height="{h}" rx="8" fill="#edf4ef" stroke="#acc3b4"/>')
        ty = yy + h / 2 - (len(labels[key]) - 1) * 11 + 5
        for line in labels[key]:
            parts.append(f'<text x="{x+w/2}" y="{ty}" text-anchor="middle" fill="#183b2b" font-family="Arial, sans-serif" font-size="16">{escape(line)}</text>')
            ty += 22
    parts.append('</svg>')
    svg = ''.join(parts)
    (DIAGRAMS / f'flowchart-{diagram_number:02}.svg').write_text(svg, encoding='utf-8')
    steps = ''.join(f'<li>{escape(nodes[a])} <strong>→</strong> {escape(nodes[b])}</li>' for a, b in edges)
    # SVG for print/desktop; an equivalent text flow remains readable on phones.
    return f'\n\n<figure class="flow"><figcaption>Figure {diagram_number}</figcaption><div class="flow-image">{svg}</div><ol class="flow-mobile">{steps}</ol></figure>\n\n'


text = re.sub(r'```mermaid\n(.*?)```', diagram, text, flags=re.S)
md = markdown.Markdown(extensions=['tables', 'fenced_code', 'toc', 'sane_lists'], extension_configs={'toc': {'toc_depth': '2-2'}})
body = md.convert(text)
# Keep wide tables contained without restricting prose or diagrams.
body = body.replace('<table>', '<div class="table-wrap"><table>').replace('</table>', '</table></div>')

calculator = '''<section class="calculator" aria-labelledby="calc-title">
<h3 id="calc-title">Explore cell size and actual footprint</h3>
<p>This applies the real grid limits and tile-address maths. It does not fetch traffic or predict emissions.</p>
<div class="controls">
<label>Requested domain side <select id="domain"><option>10</option><option>20</option><option selected>40</option><option>60</option></select> km</label>
<label>Cell side <select id="cell"><option>50</option><option>75</option><option>100</option><option selected>200</option><option>500</option><option>1000</option></select> m</label>
<label>Traffic detail <select id="detail"><option value="12">z12 · Main roads</option><option value="13">z13 · All roads</option></select></label>
</div><div id="calc-results" aria-live="polite"></div>
<p class="small">At a fixed footprint, changing cell size reallocates mass between cells. When the cap trims the footprint, the total describes a different area.</p>
</section>'''
body = body.replace('<h2 id="10-', calculator + '<h2 id="10-', 1)
# Markdown's heading slug can differ across versions; insert at a stable exact heading.
if calculator not in body:
    loc = body.find('>10. What is constant')
    start = body.rfind('<h2', 0, loc)
    if start < 0:
        raise RuntimeError('Could not locate calculator insertion point')
    body = body[:start] + calculator + body[start:]

css = '''
:root{color-scheme:light;--ink:#1b3028;--muted:#52655b;--green:#1d6847;--rule:#d6e0d9;--paper:#fff;--wash:#f2f6f1}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#f7f8f4;color:var(--ink);font:16px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:var(--green);text-underline-offset:3px}a:hover{text-decoration-thickness:2px}header{background:#163c2b;color:#fff;padding:48px max(24px,calc((100% - 1160px)/2));border-bottom:5px solid #aac8a0}
header .eyebrow{letter-spacing:.14em;text-transform:uppercase;font-size:12px;color:#c5dcc8}header h1{font-size:clamp(30px,4vw,47px);line-height:1.15;max-width:850px;margin:16px 0}header p{color:#e0ece0;max-width:790px;margin:12px 0 24px}
button{font:inherit;border:1px solid #b1c8b6;border-radius:5px;background:#fff;color:#173e2a;padding:9px 15px;cursor:pointer}button:focus-visible,a:focus-visible,select:focus-visible{outline:3px solid #c48129;outline-offset:3px}.header-actions{display:flex;gap:16px;align-items:center;flex-wrap:wrap}.header-actions a{color:#fff}
.layout{max-width:1208px;margin:0 auto;display:grid;grid-template-columns:235px minmax(0,1fr);gap:38px;padding:36px 24px 64px}nav{font-size:13px;line-height:1.5}nav h2{font-size:13px;letter-spacing:.09em;text-transform:uppercase;margin:0 0 16px}nav ul{list-style:none;padding:0}nav li{padding:6px 0;border-bottom:1px solid var(--rule)}nav a{text-decoration:none}article{min-width:0;background:var(--paper);padding:30px 36px;box-shadow:0 2px 20px #223d2810;border:1px solid #e2e9e0;border-radius:8px}
article>h1{font-size:30px;line-height:1.25;margin-top:0}h2{font-size:25px;line-height:1.3;margin:48px 0 20px;padding-top:22px;border-top:2px solid var(--rule);scroll-margin-top:20px}h3{font-size:19px;line-height:1.4;margin:30px 0 12px}p{margin:14px 0}strong{font-weight:650}code{font:13px/1.6 ui-monospace,Consolas,monospace;overflow-wrap:anywhere;color:#334f3d;background:#f1f4ef;padding:2px 4px;border-radius:3px}pre{overflow-x:auto;padding:18px;background:#f1f4ef;border-left:3px solid #8db19a;line-height:1.5}pre code{padding:0;background:none;overflow-wrap:normal}li{padding-left:3px;margin:7px 0}article>ol{padding-left:25px}
.table-wrap{overflow-x:auto;margin:22px 0}table{border-collapse:collapse;width:100%;font-size:13px;line-height:1.6}th{text-align:left;color:#21442f;background:#eef3ec;font-weight:650}td,th{padding:11px 12px;border-bottom:1px solid var(--rule);vertical-align:top;min-width:80px}td code{font-size:12px}tbody tr:nth-child(even){background:#fafbf8}
.flow{margin:28px 0;padding:16px 0;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);break-inside:avoid}.flow figcaption{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.09em;margin-bottom:12px}.flow svg{width:100%;height:auto;display:block}.flow-mobile{display:none}
.calculator{margin:36px 0;padding:22px;background:#eef4ec;border:1px solid #c8d9c7;border-radius:7px}.calculator h3{margin-top:0}.controls{display:flex;gap:18px;flex-wrap:wrap;margin:20px 0}.controls label{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:14px}select{font:inherit;background:#fff;border:1px solid #91b299;border-radius:4px;padding:8px;max-width:100%}.small{font-size:13px;color:var(--muted)}.calc-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.calc-grid>div{padding-top:12px;border-top:2px solid #a9c2ad}.calc-grid h4{margin:0 0 8px}.calc-grid p{margin:4px 0}.cap-note{font-weight:650;color:#8b421b}.calc-requests{padding-top:16px}footer{max-width:1160px;margin:0 auto 40px;padding:0 24px;color:var(--muted);font-size:13px}
@media(max-width:1000px){.layout{grid-template-columns:1fr;gap:20px}nav{border-bottom:1px solid var(--rule);padding-bottom:15px}nav ul{display:grid;grid-template-columns:1fr 1fr;gap:2px 25px}article{padding:25px}}@media(max-width:600px){body{font-size:15px}.layout{padding:20px 14px}.layout article{padding:20px 17px}header{padding:30px 22px}nav ul{grid-template-columns:1fr}h2{font-size:22px}.flow-image{display:none}.flow-mobile{display:block;list-style:none;padding:0;margin:0}.flow-mobile li{margin:0;padding:12px;background:#edf4ef;border:1px solid #acc3b4;text-align:center;border-radius:5px}.flow-mobile li+li{margin-top:28px;position:relative}.flow-mobile li+li:before{content:"↓";position:absolute;left:calc(50% - 5px);top:-30px;color:#64756e}.calc-grid{grid-template-columns:1fr}pre{font-size:12px}.table-wrap{margin-right:-4px}}
@media print{@page{size:A4;margin:15mm}html{scroll-behavior:auto}body{background:#fff;color:#000;font-size:10pt;line-height:1.5}header{background:#fff;color:#173b28;padding:0 0 18px;border-bottom:2px solid #1d6847}header .eyebrow,header p{color:#334f3d}header h1{font-size:28pt}.header-actions,nav,.calculator{display:none!important}.layout{display:block;padding:0;max-width:none}article{border:0;box-shadow:none;padding:0}article>h1{font-size:20pt;margin-top:20px}h2{font-size:17pt;margin-top:26px;break-after:avoid}h3{font-size:13pt;break-after:avoid}p{orphans:3;widows:3}.table-wrap{overflow:visible}table{font-size:8pt}td,th{padding:6px;min-width:0;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:8pt}pre code{font-size:8pt}.flow-image{display:block!important}.flow-mobile{display:none!important}.flow{max-width:145mm;margin:16px auto}.flow svg{max-height:205mm}a{color:#1b4b32}footer{padding:20px 0 0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
'''

css += '\n.flow-mobile li+li{margin-top:12px}.flow-mobile li+li:before{content:none}\n'

js = '''
const byId=id=>document.getElementById(id);
byId('print-guide').addEventListener('click',()=>window.print());
if(location.protocol==='file:')document.querySelector('.header-actions a').href='https://saifimd1234.github.io/emission-inventory-dashboard/';
function update(){
  const domain=Number(byId('domain').value), cell=Number(byId('cell').value), z=Number(byId('detail').value);
  const geom=limit=>{const n=Math.max(4,Math.min(limit,Math.round(domain*1000/cell)));return {n,side:n*cell/1000};};
  const city=geom(1200),traffic=geom(600),rad=Math.PI/180;
  const lat0=12.9716,lng0=77.5946,R=6378137,half=traffic.side*500;
  const dlat=half/R/rad,dlng=half/(R*Math.cos(lat0*rad))/rad;
  const tx=lng=>(lng+180)/360*2**z;
  const ty=lat=>(1-Math.log(Math.tan(lat*rad)+1/Math.cos(lat*rad))/Math.PI)/2*2**z;
  const tiles=(Math.floor(tx(lng0+dlng))-Math.floor(tx(lng0-dlng))+1)*(Math.floor(ty(lat0-dlat))-Math.floor(ty(lat0+dlat))+1);
  const fmt=x=>x.toLocaleString('en-IN',{maximumFractionDigits:3});
  const box=(title,g)=>`<div><h4>${title}</h4><p>${fmt(g.n)} × ${fmt(g.n)} = <strong>${fmt(g.n*g.n)} cells</strong></p><p>Actual side: <strong>${fmt(g.side)} km</strong></p><p>Actual area: ${fmt(g.side*g.side)} km²</p>${g.side<domain-.001?'<p class="cap-note">Requested footprint is trimmed or rounded.</p>':''}</div>`;
  const cellArea=((cell/1000)**2).toLocaleString('en-IN',{maximumFractionDigits:6});
  byId('calc-results').innerHTML=`<div class="calc-grid">${box('City grid · limit 1,200 / side',city)}${box('Traffic grid · limit 600 / side',traffic)}</div><p class="calc-requests">Each cell: ${cellArea} km². Traffic footprint at z${z}: <strong>${tiles} tiles · ${tiles*2} TomTom relative + absolute jobs</strong>. ${tiles>150?'Over the 150-tiles-per-style limit: loading is blocked.':'Within the 150-tiles-per-style limit.'}</p>`;
}
for(const id of ['domain','cell','detail'])byId(id).addEventListener('change',update);
update();
'''

html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Source-grounded professor guide to the Bengaluru emission dashboard: KPIs, map layers, API aggregation, assumptions and tile sizes.">
<title>How the emission dashboard works · Professor guide</title><style>{css}</style></head>
<body><header><div class="eyebrow">Bengaluru transport emission inventory</div><h1>From traffic data<br>to emission estimates</h1><p>A complete explanation of the KPI calculations, map layers, assumptions, multi-provider aggregation and the difference between pixels and metres.</p><div class="header-actions"><button type="button" id="print-guide">Print / Save as PDF</button><a href="./">Open dashboard</a><span>Code review · 3 November 2026</span></div></header>
<div class="layout"><nav aria-label="Guide contents"><h2>Presentation route</h2>{md.toc}</nav><article>{body}</article></div>
<footer>Built from docs/professor-guide.md. Flowcharts and calculator are embedded; no API calls or external assets are required. Synthetic checks verify code behavior, not real-world accuracy.</footer><script>{js}</script></body></html>'''
OUT.write_text(html, encoding='utf-8')
print(json.dumps({'html': str(OUT), 'flowcharts': diagram_number, 'bytes': OUT.stat().st_size}))
