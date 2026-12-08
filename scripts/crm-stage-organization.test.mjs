import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CRM_STAGES} from '../lib/crm-stages.js';

const css = readFileSync(new URL('../public/relationship.css', import.meta.url), 'utf8');

test('cada fase do CRM tem dica de ação e cor própria', () => {
  assert.equal(CRM_STAGES.length, 8);
  assert.equal(new Set(CRM_STAGES.map(stage => stage.id)).size, 8);
  for (const stage of CRM_STAGES) {
    assert.equal(typeof stage.label, 'string');
    assert.ok(stage.label.length > 0);
    assert.equal(typeof stage.action, 'string');
    assert.ok(stage.action.length > 0, `fase ${stage.id} sem dica de ação`);
    // Selo da fase e ponto da coluna do quadro usam a cor própria da fase.
    assert.ok(css.includes(`.rel-crm-stage.rel-stage-${stage.id}{`),
      `selo sem cor própria para a fase ${stage.id}`);
    assert.ok(css.includes(`.rel-crm-board .rel-stage-${stage.id}{--stage-dot:`),
      `ponto da coluna sem cor própria para a fase ${stage.id}`);
  }
});

test('botão de WhatsApp mantém o verde de marca', () => {
  const chart = readFileSync(new URL('../public/patient-chart.css', import.meta.url), 'utf8');
  assert.ok(chart.includes('.chart-whatsapp{color:#fff;background:#075e54;border-color:#075e54}'));
  assert.ok(css.includes('.rel-board-action[data-rel-message]{background:#075e54;border-color:#075e54;color:#fff}'));
  assert.ok(css.includes('#rel-open-whatsapp{background:#075e54;border-color:#075e54;color:#fff}'));
});
