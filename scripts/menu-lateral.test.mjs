/* Menu lateral (pedido da Geane, 13/12/2026): casca lateral marrom,
   sem barra superior; celular com gaveta recolhível. Só lê o CSS. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const css=await readFile('public/estetikhub.css','utf8');

test('casca é menu lateral marrom, não barra superior',()=>{
 assert.match(css,/Casca com menu lateral/);
 assert.match(css,/\.sidebar\{position:fixed;inset:0 auto 0 0;width:var\(--sidebar\);height:100dvh/);
 assert.match(css,/\.workspace-main\{margin-left:var\(--sidebar\)/);
 assert.doesNotMatch(css,/barra\s*\n?\s*superior marrom com navegação em pílulas/);
 assert.doesNotMatch(css,/\.sidebar\{position:fixed;inset:0 0 auto 0;width:100%;height:58px/);
});

test('item ativo dourado, utilidades no rodapé e ordem definida',()=>{
 assert.match(css,/\.sidebar nav \.nav-item\.active\{background:var\(--gold\)/);
 assert.match(css,/\.nav-utilities\{[^}]*margin-top:auto/);
 for(const view of ['dashboard','agenda','relationship-patients','relationship-week','relationship-clubs','gestao','avisos'])
  assert.match(css,new RegExp(`data-view="${view}"\\]\\{order:\\d\\}`));
});

test('celular mantém gaveta recolhível marrom',()=>{
 assert.match(css,/@media\(max-width:900px\)\{\n body:not\(\.luxury-dark\) \.sidebar\{background:var\(--brown\)/);
});
