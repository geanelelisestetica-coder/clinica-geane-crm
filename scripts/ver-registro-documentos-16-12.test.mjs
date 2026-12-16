import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Ver registro sem opts e com excluir',()=>{
 const chart=read('public/patient-chart-ui.js'),rel=read('public/relationship-ui.js');
 assert(!chart.includes('opts.clinical'));
 assert(chart.includes('data-chart-delete-session'));
 assert(rel.includes('data-rel-delete-procedure'));
 assert(rel.includes("?'U':'mL'"));
});
test('migração amplia kinds de documentos',()=>{
 const sql=read('database/06-documentos-e-ficha-kinds.sql');
 for(const kind of ['patient-document','signature-session','image-authorization'])assert(sql.includes(kind));
 assert(read('database/geane_sheet.sql').includes("'patient-document'::text"));
});
