import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, csvText, checkPassword, passwordHash, sessionToken, validSession, validateCells, validateNextAction } from '../lib/core.js';
test('CSV mantém espaços, células vazias, quebras de linha e aspas', () => {
  const rows = [['Status','Paciente','Telefone','Observações','Data','Interesse'], ['', ' José ', '001234', 'linha\n"citada";fim', '17q07/2026', 'botox  '], ['', '', '', '', '', '']];
  assert.deepEqual(parseCsv(csvText(rows)), rows);
});
test('CSV recusa aspas abertas', () => assert.throws(() => parseCsv('a;"b')));
test('senha e sessão verificadas, expiram e recusam adulteração', () => {
  const stored = passwordHash('senha-teste');
  assert(checkPassword('senha-teste', stored)); assert(!checkPassword('outra', stored));
  const token = sessionToken('segredo', 100);
  assert(validSession(token, 'segredo', 101)); assert(!validSession(token, 'outro', 101));
  assert(!validSession(token, 'segredo', 43200101)); assert(!validSession(token + 'x', 'segredo', 101));
});
test('seis campos de texto exatos, sem conversão automática', () => {
  assert(validateCells(['', '', '000', ' ', '17q07/2026', ''])); assert(!validateCells(['a'])); assert(!validateCells(['', '', 123, '', '', '']));
});
test('próxima ação aceita data opcional e recusa datas impossíveis ou conclusão sem descrição',()=>{
 assert(validateNextAction({description:'',date:null,done:false}));assert(validateNextAction({description:'Retornar',date:null,done:false}));assert(validateNextAction({description:'Retornar',date:'2028-02-29',done:true}));
 for(const value of [{description:'',date:'2026-10-24',done:false},{description:'',date:null,done:true},{description:'Retornar',date:'2026-02-30',done:false},{description:'Retornar',date:'2027-02-29',done:false},{description:'Retornar',date:'0000-01-01',done:false},{description:'Retornar',date:'24/10/2026',done:false},{description:'Retornar',date:null,done:'false'},null])assert(!validateNextAction(value));
});
