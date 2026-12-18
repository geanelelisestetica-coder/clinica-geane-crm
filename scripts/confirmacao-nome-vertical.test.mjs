import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../public/estetikhub.css',import.meta.url),'utf8');
const index=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('lembrete: nome com largura mínima, botões descem, sem quebra no meio',()=>{
 assert.match(css,/\.eh-reminder-row\{display:flex;flex-wrap:wrap/);
 assert.match(css,/\.eh-reminder-row>div:first-child\{flex:1 1 180px;min-width:min\(180px,100%\)\}/);
 assert.match(css,/\.eh-reminder-row strong,\.eh-reminder-row span\{overflow-wrap:break-word;word-break:normal;hyphens:none\}/);
});
test('versão de cache consistente .15',()=>{
 assert.match(index,/2026-12-17\.15/); assert.doesNotMatch(index,/2026-12-17\.14/);
 assert.match(app,/ASSET_VERSION='2026-12-17\.15'/);
});
