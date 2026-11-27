#!/usr/bin/env node
// Build zoomable HTML viewers for mermaid diagrams in markdown files.
// Usage: node tools/mermaid-view.mjs [file.md ...]   (no args = all .md with mermaid)
// Output: _diagrams/<path>.html  — scroll to zoom, drag to pan, ⛶ for fullscreen.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, '_diagrams');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '_diagrams') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.md') ? [p] : [];
  });
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function extract(md) {
  const lines = md.split('\n');
  const out = [];
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^#{1,6}\s+(.*)/);
    if (h) heading = h[1].replace(/`/g, "").trim();
    const open = lines[i].match(/^(\s*(?:>\s?)*)```mermaid\s*$/);
    if (open) {
      const strip = (l) => l.replace(/^\s*(?:>\s?)*/, (m) => (m.includes('>') ? '' : m));
      const body = [];
      for (i++; i < lines.length && !/^\s*```\s*$/.test(strip(lines[i])); i++) body.push(strip(lines[i]));
      out.push({ title: heading || `Diagram ${out.length + 1}`, code: body.join('\n') });
    }
  }
  return out;
}

function page(rel, diagrams) {
  const items = diagrams
    .map(
      (d, i) => `
<section class="card" id="d${i + 1}">
  <header><h2>${i + 1}. ${esc(d.title)}</h2>
    <div class="btns">
      <button data-act="in">＋</button><button data-act="out">－</button>
      <button data-act="reset">Fit</button><button data-act="full">⛶</button>
    </div>
  </header>
  <div class="stage"><pre class="mermaid">${esc(d.code)}</pre></div>
</section>`
    )
    .join('\n');
  const toc = diagrams.map((d, i) => `<a href="#d${i + 1}">${i + 1}. ${esc(d.title)}</a>`).join('');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(path.basename(rel))}</title>
<style>
  :root{--bg:#f6f7f9;--card:#fff;--fg:#1d2330;--mut:#6b7280;--bd:#e3e6eb}
  @media (prefers-color-scheme: dark){:root{--bg:#14161a;--card:#1d2026;--fg:#e6e8ec;--mut:#9aa1ad;--bd:#2c3038}}
  *{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif}
  .top{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--bd);padding:10px 16px}
  .top h1{margin:0 0 6px;font-size:16px} .toc{display:flex;flex-wrap:wrap;gap:4px 14px}
  .toc a{color:var(--mut);text-decoration:none;font-size:13px} .toc a:hover{color:var(--fg)}
  main{padding:16px;display:grid;gap:16px}
  .card{background:var(--card);border:1px solid var(--bd);border-radius:10px;overflow:hidden;scroll-margin-top:90px}
  .card header{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--bd)}
  .card h2{margin:0;font-size:14px;font-weight:600}
  .btns{display:flex;gap:4px;flex-shrink:0} button{border:1px solid var(--bd);background:var(--bg);color:var(--fg);border-radius:6px;padding:3px 9px;cursor:pointer}
  .stage{height:70vh;cursor:grab;background:#fff} .stage:active{cursor:grabbing}
  .stage pre{margin:0;height:100%} .stage svg{width:100%!important;height:100%!important;max-width:none!important}
  .card:fullscreen{border-radius:0;display:flex;flex-direction:column} .card:fullscreen .stage{flex:1;height:auto}
  .card.err{border-color:#d33} .errmsg{white-space:pre-wrap;color:#b00;padding:16px;font:12px/1.5 monospace}
  .hint{color:var(--mut);font-size:12px}
</style></head><body>
<div class="top"><h1>${esc(rel)} <span class="hint">— cuộn chuột để zoom, kéo để di chuyển, double-click để zoom vào</span></h1><nav class="toc">${toc}</nav></div>
<main>${items}</main>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/svg-pan-zoom@3.6.1/dist/svg-pan-zoom.min.js"></script>
<script>
  mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'loose', maxTextSize: 200000 });
  // Render từng chart riêng: 1 chart lỗi không làm hỏng zoom của các chart khác.
  (async () => {
    const cards = [...document.querySelectorAll('.card')];
    for (const [i, card] of cards.entries()) {
      const pre = card.querySelector('.mermaid');
      const code = pre.textContent;
      try {
        const { svg: out } = await mermaid.render('m' + i, code);
        pre.innerHTML = out;
      } catch (err) {
        document.getElementById('dm' + i)?.remove();
        card.classList.add('err');
        pre.innerHTML = '<div class="errmsg"><b>Lỗi cú pháp mermaid</b>\\n' +
          String(err?.message || err).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) + '</div>';
        continue;
      }
      const svg = pre.querySelector('svg');
      if (!svg) continue;
      svg.removeAttribute('style'); svg.removeAttribute('height');
      const pz = svgPanZoom(svg, { zoomEnabled: true, controlIconsEnabled: false, fit: true, center: true,
        minZoom: 0.1, maxZoom: 40, zoomScaleSensitivity: 0.3 });
      const refit = () => { pz.resize(); pz.fit(); const rz = pz.getSizes().realZoom; if (rz > 1.2) pz.zoom(pz.getZoom() * 1.2 / rz); pz.center(); };
      refit();
      card.querySelector('.btns').addEventListener('click', (e) => {
        const a = e.target.dataset.act;
        if (a === 'in') pz.zoomIn(); else if (a === 'out') pz.zoomOut(); else if (a === 'reset') refit();
        else if (a === 'full') document.fullscreenElement ? document.exitFullscreen() : card.requestFullscreen();
      });
      card.addEventListener('fullscreenchange', () => setTimeout(refit, 50));
      window.addEventListener('resize', refit);
    }
  })();
</script></body></html>`;
}

const files = process.argv.length > 2 ? process.argv.slice(2).map((f) => path.resolve(f)) : walk(root);
for (const f of files) {
  const diagrams = extract(fs.readFileSync(f, 'utf8'));
  if (!diagrams.length) continue;
  const rel = path.relative(root, f);
  const out = path.join(outDir, rel.replace(/\.md$/, '.html'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page(rel, diagrams));
  console.log(`${String(diagrams.length).padStart(3)} diagrams → ${path.relative(root, out)}`);
}
