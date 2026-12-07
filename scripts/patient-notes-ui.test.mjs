
import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/patient-notes-ui.js';
const notes=globalThis.GeanePatientNotes;
test('ficha separa observação recente das notas antigas e oculta metadados técnicos',()=>{
 const src='Anotação antiga\nLinha seguinte\n\n[atualizada — ; ref abc123]\nOutro registro\n\n01/12/2026 — Primeira nota\nContinuação\n\n02/12/2026 — Recente <teste>';
 const separated=notes.split(src);
 assert.deepEqual(separated.map(r=>r.date),['2026-12-02','2026-12-01',null,null]);
 assert.match(separated[1].text,/Continuação/);
 assert.equal(separated[2].text,'Anotação antiga\nLinha seguinte');
 assert.equal(separated[3].text,'Outro registro');
 const html=notes.render(src,x=>x.replaceAll('<','&lt;'));
 assert.match(html,/datetime="2026-12-02"/);
 assert.match(html,/Recente &lt;teste>/);
 assert.doesNotMatch(html,/ref abc123/);
 assert.match(src,/ref abc123/);
});

