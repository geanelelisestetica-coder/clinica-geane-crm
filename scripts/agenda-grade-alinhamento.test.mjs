import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Bug relatado pela Geane em 13/12/2026: blocos da grade deslocados
// para baixo em relação à régua de horas (cabeçalho/chips da coluna
// empurravam o corpo, mas o eixo não tinha o mesmo deslocamento).
// A correção alinha os corpos por baixo: grade estica, coluna e eixo
// em flex-coluna e corpo com margin-top:auto.
test('grade: corpo alinhado ao eixo (bloco na linha do horário)', async () => {
  const css = await readFile('public/estetikhub.css', 'utf8');
  assert.ok(css.includes('align-items:stretch;overflow-x:auto'), 'grade precisa esticar colunas e eixo à mesma altura');
  assert.equal(css.includes('align-items:start;overflow-x:auto'), false, 'align-items:start desalinhava bloco x régua');
  assert.ok(css.includes('.ag-gcol{display:flex;flex-direction:column;'), 'coluna do dia em flex-coluna');
  assert.ok(css.includes('.ag-gaxis{position:sticky;left:0;z-index:4;display:flex;flex-direction:column;'), 'eixo em flex-coluna');
  assert.ok(css.includes('.ag-gbody{position:relative;margin-top:auto;'), 'corpo da coluna encosta embaixo');
  assert.ok(css.includes('.ag-gaxis-body{position:relative;margin-top:auto;border-top:1px solid transparent}'), 'corpo do eixo encosta embaixo, compensando a borda do corpo');
  // Rodapé da coluna (padding 6 + borda 1) compensado no eixo.
  assert.ok(css.includes('padding-bottom:7px}'), 'eixo compensa o rodapé da coluna');
});
