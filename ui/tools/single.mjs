// node tools/single.mjs out.html [height] : the whole app in one file, as a guest of another page
import { build } from 'vite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [out, height = '600'] = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), 'mm-'));
await build({ logLevel: 'error', base: './', build: { outDir: join(dir, 'out'), target: 'es2023', modulePreload: false, assetsInlineLimit: 0, copyPublicDir: false } });
const pictures = {};
for (const f of readdirSync('public/apps')) {
  execFileSync('sips', ['-Z', '44', join('public/apps', f), '--out', join(dir, f)], { stdio: 'ignore' });
  pictures[f.replace('.png', '')] = `data:image/png;base64,${readFileSync(join(dir, f)).toString('base64')}`;
}
for (const f of readdirSync('public/mice')) pictures[`mice/${f.replace('.webp', '')}`] = `data:image/webp;base64,${readFileSync(join('public/mice', f)).toString('base64')}`;
const at = join(dir, 'out/assets');
const read = (end) => readFileSync(join(at, readdirSync(at).find((f) => f.endsWith(end))), 'utf8');
const [css, js] = [read('.css'), read('.js').replaceAll('</script', '<\\/script')];
writeFileSync(out, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mouse Master</title>
<style>${css}
html, body { height: ${height}px; background: transparent; }
#app { border-radius: 12px; background: var(--night); }
#sorry { display: none; position: absolute; inset: 0; place-items: center; font: 14px/20px system-ui; }
</style></head>
<body><div id="app"></div>
<script>window.guest = { pictures: ${JSON.stringify(pictures)} };</script>
<script type="module">${js}</script></body></html>
`);
rmSync(dir, { recursive: true, force: true });
console.log(out, Math.round(readFileSync(out).length / 1024), 'KB');
