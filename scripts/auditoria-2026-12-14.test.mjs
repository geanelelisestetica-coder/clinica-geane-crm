// Pacote de correções da auditoria de 14/12/2026 (madrugada):
// 1) as 6 ações de modelos/etiquetas/regras do Relacionamento da ficha
//    existem no servidor (antes: leitura 405, gravação 404 — caminho
//    vazio mascarado pelo mock do teste da aba);
// 2) Precificação/Avisos não repintam por cima de edição aberta;
// 3) pergunta das Métricas preservada na repintura;
// 5) versão de cache única (index × ASSET_VERSION, icons/premium);
// 6) assinar.js sem style inline (CSP);
// 7) camada final de estética + nomes humanos nas Regras;
// 8) Cache-Control immutable só para asset versionado (?v=).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {
 relationshipSettingsRoute,readRelationshipTemplates,readRelationshipTagDefinitions,
 readRelationshipSettings,isRelationshipSettingsCatalogRow,
} from '../lib/relationship-settings-repository.js';
import {relationshipRoute} from '../lib/relationship-repository.js';

// clinic_catalog fictício em memória com o mesmo contrato de
// apply_clinic_catalog (versão otimista + idempotência por requestId).
function fakeCatalogDb(seed = []) {
 const rows = structuredClone(seed);
 const requests = new Map();
 const db = (strings, ...values) => {
  const sql = strings.join('?');
  if (sql.includes('apply_clinic_catalog')) {
   const payload = JSON.parse(values[0]);
   const prior = requests.get(payload.requestId);
   if (prior) return [{result: {...prior, replayed: true}}];
   let row = rows.find(item => item.id === payload.id);
   if ((row?.version || 0) !== payload.version) {const error = Error('O item mudou em outra janela.'); error.code = '40001'; throw error;}
   if (!row) {row = {id: payload.id, version: 0, data: null}; rows.push(row);}
   row.data = structuredClone(payload.data); row.version++;
   const result = {id: row.id, version: row.version};
   requests.set(payload.requestId, result);
   return [{result}];
  }
  if (sql.includes('WHERE id LIKE')) {const prefix = String(values[0]).replace(/%$/, ''); return rows.filter(row => row.id.startsWith(prefix)).map(row => structuredClone(row));}
  if (sql.includes('WHERE id=')) return rows.filter(row => row.id === values[0]).map(row => structuredClone(row));
  throw Error('Consulta fictícia não prevista: ' + sql.slice(0, 80));
 };
 return {db, rows};
}
const req = (method, body) => ({method, text: async () => JSON.stringify(body || {})});

test('modelos: leitura traz os padrões com versão 0 e gravação cria/edita/arquiva', async () => {
 const {db} = fakeCatalogDb();
 const initial = await relationshipSettingsRoute(db, 'relationship-templates', req('GET'));
 assert.ok(initial.templates.length >= 4);
 assert.ok(initial.templates.every(row => row.version === 0));
 const welcome = initial.templates.find(row => row.id === 'tpl-welcome');
 assert.ok(welcome, 'modelo padrão de boas-vindas presente');

 // Editar um padrão grava a linha versionada por cima do padrão.
 const edited = await relationshipSettingsRoute(db, 'relationship-templates-save',
  req('POST', {id: 'tpl-welcome', version: 0, requestId: randomUUID(), data: {name: 'Boas-vindas', category: 'administrative', body: 'Olá {{preferredName}}, bem-vinda!', active: true}}));
 assert.equal(edited.result.version, 1);
 assert.equal(edited.templates.find(row => row.id === 'tpl-welcome').body, 'Olá {{preferredName}}, bem-vinda!');

 // Criar modelo novo (id uuid, como a interface) e arquivar.
 const id = randomUUID();
 const created = await relationshipSettingsRoute(db, 'relationship-templates-save',
  req('POST', {id, version: 0, requestId: randomUUID(), data: {name: 'Retorno', category: 'clinical', body: 'Oi {{preferredName}}, como você está?', active: true}}));
 assert.equal(created.templates.find(row => row.id === id).version, 1);
 const archived = await relationshipSettingsRoute(db, 'relationship-templates-save',
  req('POST', {id, version: 1, requestId: randomUUID(), data: {name: 'Retorno', category: 'clinical', body: 'Oi {{preferredName}}, como você está?', active: false}}));
 assert.equal(archived.templates.find(row => row.id === id).active, false);

 // Versão velha = conflito 409, não sobrescreve.
 await assert.rejects(
  relationshipSettingsRoute(db, 'relationship-templates-save',
   req('POST', {id, version: 1, requestId: randomUUID(), data: {name: 'Retorno', category: 'clinical', body: 'outro texto', active: true}})),
  error => error.status === 409);
 // Campo dinâmico desconhecido é recusado pela validação.
 await assert.rejects(
  relationshipSettingsRoute(db, 'relationship-templates-save',
   req('POST', {id: randomUUID(), version: 0, requestId: randomUUID(), data: {name: 'X', category: 'clinical', body: 'Oi {{cpf}}', active: true}})),
  /Campo dinâmico desconhecido/);
});

test('etiquetas: padrões presentes e nova etiqueta persiste', async () => {
 const {db} = fakeCatalogDb();
 const initial = await relationshipSettingsRoute(db, 'relationship-tag-definitions', req('GET'));
 assert.ok(initial.definitions.some(row => row.id === 'tag-fidelizada' && row.version === 0));
 const id = randomUUID();
 const created = await relationshipSettingsRoute(db, 'relationship-tag-definitions-save',
  req('POST', {id, version: 0, requestId: randomUUID(), data: {label: 'Aniversário em dezembro', color: 'rose'}}));
 const saved = created.definitions.find(row => row.id === id);
 assert.equal(saved.label, 'Aniversário em dezembro');
 assert.equal(saved.color, 'rose');
 assert.equal(saved.version, 1);
 const reread = await readRelationshipTagDefinitions(db);
 assert.ok(reread.some(row => row.id === id));
 await assert.rejects(
  relationshipSettingsRoute(db, 'relationship-tag-definitions-save',
   req('POST', {id: randomUUID(), version: 0, requestId: randomUUID(), data: {label: 'X', color: 'roxo'}})),
  /cor válida/);
});

test('regras: padrão sem linha salva; salvar sem id/versão (como a interface) persiste', async () => {
 const {db} = fakeCatalogDb();
 const initial = await relationshipSettingsRoute(db, 'relationship-settings', req('GET'));
 assert.equal(initial.settings.version, 0);
 assert.equal(initial.settings.loyaltyRule.pointsPerReal, 0.1);

 const data = {...initial.settings, googleReviewUrl: 'https://g.page/clinica-exemplo', surveyDelayDays: 15,
  loyaltyRule: {...initial.settings.loyaltyRule, pointsPerReal: 0.2, minRedeem: 80}};
 delete data.version;
 const saved = await relationshipSettingsRoute(db, 'relationship-settings-save',
  req('POST', {requestId: randomUUID(), data}));
 assert.equal(saved.settings.version, 1);
 assert.equal(saved.settings.surveyDelayDays, 15);
 assert.equal(saved.settings.loyaltyRule.pointsPerReal, 0.2);

 // Segunda gravação também sem versão: lê a atual e avança.
 const again = await relationshipSettingsRoute(db, 'relationship-settings-save',
  req('POST', {requestId: randomUUID(), data: {...data, surveyDelayDays: 20}}));
 assert.equal(again.settings.version, 2);
 assert.equal((await readRelationshipSettings(db)).surveyDelayDays, 20);

 await assert.rejects(
  relationshipSettingsRoute(db, 'relationship-settings-save',
   req('POST', {requestId: randomUUID(), data: {...data, surveyDelayDays: 999}})),
  /prazo da pesquisa/);
});

test('método errado nas 6 ações é 405 (não 404) e o despachante conhece as ações', async () => {
 const {db} = fakeCatalogDb();
 for (const action of ['relationship-templates', 'relationship-tag-definitions', 'relationship-settings']) {
  await assert.rejects(relationshipSettingsRoute(db, action, req('POST', {})), error => error.status === 405, action);
 }
 for (const action of ['relationship-templates-save', 'relationship-tag-definitions-save', 'relationship-settings-save']) {
  await assert.rejects(relationshipSettingsRoute(db, action, req('GET')), error => error.status === 405, action);
 }
 // Pelo despachante real do relacionamento (o caminho do api/data.js):
 const url = new URL('https://exemplo.test/api/data?action=relationship-templates');
 const viaRoute = await relationshipRoute(db, 'relationship-templates', req('GET'), url, {actorName: 'Teste'});
 assert.ok(viaRoute.templates.length >= 4);
 const savedViaRoute = await relationshipRoute(db, 'relationship-settings-save',
  req('POST', {requestId: randomUUID(), data: {googleReviewUrl: '', loyaltyRule: {pointsPerReal: 0.1, minRedeem: 50}, cashbackCampaigns: [], surveyDelayDays: 30, whatsappConfigured: false}}),
  url, {actorName: 'Teste'});
 assert.equal(savedViaRoute.ok, true);
});

test('linhas do relacionamento são reconhecidas e fora do catálogo de procedimentos', async () => {
 assert.equal(isRelationshipSettingsCatalogRow('rel-template-tpl-welcome'), true);
 assert.equal(isRelationshipSettingsCatalogRow('rel-tagdef-tag-fidelizada'), true);
 assert.equal(isRelationshipSettingsCatalogRow('rel-settings-main'), true);
 assert.equal(isRelationshipSettingsCatalogRow('botox'), false);
 assert.equal(isRelationshipSettingsCatalogRow('doc-template-tpl-x'), false);
 const clinicSettings = await readFile('lib/clinic-settings-repository.js', 'utf8');
 assert.match(clinicSettings, /isRelationshipSettingsCatalogRow\(row\.id\)/);
 const relationshipRepo = await readFile('lib/relationship-repository.js', 'utf8');
 assert.match(relationshipRepo, /!isRelationshipSettingsCatalogRow\(row\.id\)/);
 // Linha salva inválida não derruba a leitura: o padrão continua valendo.
 const {db} = fakeCatalogDb([{id: 'rel-template-tpl-welcome', version: 3, data: {name: '', category: 'x', body: ''}}]);
 const templates = await readRelationshipTemplates(db);
 assert.match(templates.find(row => row.id === 'tpl-welcome').body, /bem-vinda/);
});

test('cache: ASSET_VERSION igual ao index e icons/premium versionados', async () => {
 const [index, app] = await Promise.all([readFile('public/index.html', 'utf8'), readFile('public/app.js', 'utf8')]);
 const assetVersion = app.match(/const ASSET_VERSION='([^']+)'/)?.[1];
 assert.ok(assetVersion, 'ASSET_VERSION presente em app.js');
 const indexVersions = [...index.matchAll(/(?:href|src)="[^"]*\?v=([^"]+)"/g)].map(match => match[1]);
 assert.ok(indexVersions.length >= 15, 'assets versionados no index');
 assert.deepEqual([...new Set(indexVersions)], [assetVersion], 'uma única versão, igual nos dois lugares');
 assert.match(index, new RegExp(`src="/icons\\.js\\?v=${assetVersion.replaceAll('.', '\\.')}"`));
 assert.match(index, new RegExp(`src="/premium-ui\\.js\\?v=${assetVersion.replaceAll('.', '\\.')}"`));
});

test('assinar.js sem style inline (CSP) e classes no assinar.css', async () => {
 const [js, css] = await Promise.all([readFile('public/assinar.js', 'utf8'), readFile('public/assinar.css', 'utf8')]);
 assert.doesNotMatch(js, /style="/);
 for (const cls of ['pub-body-clauses', 'pub-purposes-title', 'pub-error-spaced', 'pub-btn-spaced', 'pub-valid-until']) {
  assert.match(js, new RegExp(cls), cls + ' usada');
  assert.match(css, new RegExp('\\.' + cls + '\\{'), cls + ' definida');
 }
});

test('repintura não apaga edição: Precificação, Avisos e Métricas têm guarda', async () => {
 const [pricing, avisos, dashboard] = await Promise.all([
  readFile('public/pricing-ui.js', 'utf8'), readFile('public/avisos-ui.js', 'utf8'), readFile('public/dashboard-ui.js', 'utf8')]);
 assert.match(pricing, /function hasUnsavedChanges\(\)/);
 assert.match(pricing, /canRefresh\(\) \{ return !saving && !hasUnsavedChanges\(\); \}/);
 assert.match(pricing, /refresh\(\) \{ if \(active && !hasUnsavedChanges\(\)\)/);
 assert.match(avisos, /canRefresh\(\) \{ return !rescheduleOpen\(\); \}/);
 assert.match(avisos, /data-reschedule-box\]:not\(\.hidden\)/);
 assert.match(dashboard, /analyticsDraft/);
 assert.match(dashboard, /event\.target\.id==='analytics-question'\)analyticsDraft=event\.target\.value/);
 assert.match(dashboard, /questionAfter\.setSelectionRange/);
});

test('estética segura: camada final do estetikhub.css e nomes humanos nas Regras', async () => {
 const [css, relationshipUi] = await Promise.all([
  readFile('public/estetikhub.css', 'utf8'), readFile('public/relationship-ui.js', 'utf8')]);
 const layer = css.slice(css.lastIndexOf('Auditoria 14/12/2026: camada final'));
 assert.match(layer, /\.btn\.primary\.grade-new-btn[^{]*\.ag-new-btn\{background:#B08D4F/);
 assert.match(layer, /\.chart-whatsapp[^{]*#rel-open-whatsapp\{background:#1FA855/);
 assert.match(layer, /\.routine-context-nav \[aria-current="page"\]\{background:#51463C/);
 assert.match(layer, /\.campaign-toolbar h2[^{]*\{font-size:20px\}/);
 assert.match(layer, /\.rel-stat strong[^{]*\{font-size:22px\}/);
 assert.match(layer, /\.main\{padding-left:20px;padding-right:20px\}/);
 assert.match(layer, /--danger:#B3402E/);
 // Regras sem códigos D visíveis (o paintRules usa diasDepois/emDias).
 const paintRules = relationshipUi.slice(relationshipUi.indexOf('function paintRules()'), relationshipUi.indexOf('function cadenceEditor'));
 assert.match(paintRules, /dias depois/);
 assert.doesNotMatch(paintRules.replace(/\/\/.*$/gm, ''), /'D'\+|' · D\d|D15|D28/);
});

test('vercel.json: immutable só para asset versionado (?v=), CSP intacta', async () => {
 const config = JSON.parse(await readFile('vercel.json', 'utf8'));
 const immutable = config.headers.find(group => group.headers.some(header => header.key === 'Cache-Control' && /immutable/.test(header.value)));
 assert.ok(immutable, 'regra immutable presente');
 assert.deepEqual(immutable.has, [{type: 'query', key: 'v'}]);
 const global = config.headers.find(group => !group.has);
 assert.match(global.headers.find(header => header.key === 'Content-Security-Policy').value, /style-src 'self'/);
 assert.deepEqual(config.regions, ['gru1']);
});
