// Build: bundles src/ into one ES module and inlines it into the HTML template.
//  dist/index.html -> three.js from jsDelivr (for the published artifact)
//  dist/dev.html   -> three.js from local node_modules (for local testing)
//  docs/index.html -> copy of dist/index.html, served by GitHub Pages (main branch, /docs)
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const THREE_VER = '0.170.0';

const result = await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  write: false,
  external: ['three', 'three/addons/*'],
  target: 'es2020',
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = fs.readFileSync('index.template.html', 'utf8');

function page(map, dev) {
  const importMap = JSON.stringify({ imports: { three: map.three, 'three/addons/': map.addons } });
  let html = tpl
    .replace('<!--IMPORTMAP-->', `<script type="importmap">${importMap}</script>`)
    .replace('<!--GAME-->', () => `<script type="module">\n${js}\n</script>`);
  if (dev) html = '<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>\n' + html + '\n</body></html>';
  return html;
}

fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', page({
  three: `https://cdn.jsdelivr.net/npm/three@${THREE_VER}/build/three.module.min.js`,
  addons: `https://cdn.jsdelivr.net/npm/three@${THREE_VER}/examples/jsm/`,
}, false));
fs.writeFileSync('dist/dev.html', page({
  three: '/node_modules/three/build/three.module.min.js',
  addons: '/node_modules/three/examples/jsm/',
}, true));
fs.mkdirSync('docs', { recursive: true });
fs.copyFileSync('dist/index.html', 'docs/index.html');
// realistic people (Rocketbox avatars, motion clips) are loaded at runtime from assets/ next to the page.
// They live in docs/assets (served by GitHub Pages as-is); dist/ gets a copy for local testing / publishing.
if (fs.existsSync('docs/assets')) { fs.rmSync('dist/assets', { recursive: true, force: true }); fs.cpSync('docs/assets', 'dist/assets', { recursive: true }); }
if (!fs.existsSync('docs/.nojekyll')) fs.writeFileSync('docs/.nojekyll', ''); // serve the file as-is, no Jekyll
const kb = (fs.statSync('dist/index.html').size / 1024).toFixed(0);
console.log(`built dist/index.html (${kb} KB) + dist/dev.html + docs/index.html`);
