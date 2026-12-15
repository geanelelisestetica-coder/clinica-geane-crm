import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateConfirmationTemplate,validateConfirmationSent,pruneSentMap,isConfirmationCatalogRow,DEFAULT_CONFIRMATION_TEMPLATE} from '../lib/confirmation-messages-repository.js';

// Servidor: validação do modelo e das marcações
assert.equal(validateConfirmationTemplate({template:'  Olá {nome}  '}).template,'Olá {nome}');
assert.throws(()=>validateConfirmationTemplate({template:''}));
assert.throws(()=>validateConfirmationTemplate({template:'x'.repeat(601)}));
assert.ok(DEFAULT_CONFIRMATION_TEMPLATE.includes('{nome}'));
const now=new Date('2026-12-15T12:00:00Z');
const pruned=pruneSentMap({'confirmacao:a:2026-12-15:14:00':'2026-12-15T10:00:00.000Z','confirmacao:b:2026-01-01:09:00':'2026-01-01T10:00:00.000Z',lixo:123},now);
assert.deepEqual(Object.keys(pruned),['confirmacao:a:2026-12-15:14:00']);
assert.throws(()=>validateConfirmationSent(null));
assert.equal(isConfirmationCatalogRow('confirmacao-modelo'),true);
assert.equal(isConfirmationCatalogRow('clinic-abc'),false);

// Fiação: rota no servidor, filtro do catálogo, tela inicial e configurações
const [settingsRepo,dashboard,settingsUi,deployment]=await Promise.all([
 readFile(new URL('../lib/clinic-settings-repository.js',import.meta.url),'utf8'),
 readFile(new URL('../public/dashboard-ui.js',import.meta.url),'utf8'),
 readFile(new URL('../public/settings-ui.js',import.meta.url),'utf8'),
 readFile(new URL('./deployment-files.mjs',import.meta.url),'utf8'),
]);
assert.ok(settingsRepo.includes("action.startsWith('clinic-confirmation')"));
assert.ok(settingsRepo.includes('isConfirmationCatalogRow(row.id)'));
assert.ok(dashboard.includes("B.api('clinic-confirmation')"));
assert.ok(dashboard.includes("B.api('clinic-confirmation-sent-save'"));
assert.ok(dashboard.includes('data-reminder-sent'));
assert.ok(dashboard.includes('Mensagem enviada'));
assert.ok(!dashboard.includes('geane-mensagens-enviadas'),'marcação não pode ficar só no navegador');
assert.ok(settingsUi.includes('data-settings-tab="messages"'));
assert.ok(settingsUi.includes("B.api('clinic-confirmation-template-save'"));
assert.ok(deployment.includes('lib/confirmation-messages-repository.js'));
console.log('confirmacao-mensagem-enviada ok');
