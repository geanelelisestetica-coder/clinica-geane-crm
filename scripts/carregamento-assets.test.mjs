import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const [index,login,css,app]=await Promise.all(['public/index.html','public/login-ui.js','public/estetikhub.css','public/app.js'].map(f=>readFile(f,'utf8')));
// 17/12/2026: flor 476 KB exibida a 44–96px e favicon 106 KB pesavam o
// primeiro carregamento. Viraram WebP 192px / PNG 64px embutidos (data URI).
test('carregamento: nenhuma tela baixa a flor nem o favicon pesados',()=>{
 for(const src of [index,login])assert.doesNotMatch(src,/src="\/assets\/estetikhub-(lotus-metalico-flor|icone)\.png"/);
 assert.doesNotMatch(index,/rel="icon" href="\/assets\//);
 assert.match(index,/rel="icon" href="data:image\/png;base64,/);
 assert.match(index,/class="eh-flower startup-flower"/);
 assert.match(index,/class="eh-flower brand-flower"/);
 assert.match(login,/class="eh-flower login-flower"/);
});
test('carregamento: data URIs enxutos e flor com proporção',()=>{
 const flor=css.match(/\.eh-flower\{[^}]*url\("data:image\/webp;base64,([A-Za-z0-9+/=]+)"\)/);
 assert.ok(flor,'flor WebP embutida no CSS');
 assert.ok(Buffer.from(flor[1],'base64').length<30000,'flor < 30 KB');
 assert.match(css,/\.eh-flower\{[^}]*aspect-ratio:709\/553/);
 const icone=index.match(/rel="icon" href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/);
 assert.ok(icone&&Buffer.from(icone[1],'base64').length<8000,'favicon < 8 KB');
 assert.match(css,/montserrat\.woff2\?v=2026-12-17\.12/);
 assert.match(app,/ASSET_VERSION='2026-12-17\.12'/);
 assert.doesNotMatch(index,/2026-12-17\.11/);
});
