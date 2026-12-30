import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Corte de desperdício 21/12/2026, reaplicado sobre a produção de
// 29/12/2026 (cache 2026-12-30.1): lista enxuta, sem refetch à toa,
// sem log por string, analytics reaproveitando o financeiro calculado.
// O corte de public/relationship-ui.js (não refetch ao trocar de
// sub-tela com dado fresco) já estava em produção em 30/12/2026 e por
// isso não entra neste pacote nem neste teste.
test('list compact=1 não monta o payload legado', async () => {
  const api = await readFile('api/data.js', 'utf8');
  const slim = api.indexOf("compact')==='1'");
  assert.ok(slim > 0);
  const branch = api.slice(slim, slim + 520);
  assert.match(branch, /SELECT id,person_id FROM geane_sheet\.records/);
  assert.doesNotMatch(branch, /readWorkflow|listPayload|compactPayload|restrictLegacyDrafts/);
  assert.match(branch, /workflow:\{today:clinicToday\(\)\}/);
  // A rota legada sem compact continua existindo para quem precisar.
  assert.match(api, /restrictLegacyDrafts\(db,payload\)/);
});

test('entrar em tela com dado fresco não refaz state pesado', async () => {
  const dash = await readFile('public/dashboard-ui.js', 'utf8');
  assert.doesNotMatch(dash, /loadFinance\(entering\)|loadClinical\(entering\)/);
  assert.match(dash, /confirmationLoaded&&!force/);
  assert.match(dash, /loadConfirmation\(true\)/);
});

test('analytics reaproveita readFinance sem recalcular nem quebrar', async () => {
  const route = await readFile('lib/analytics-route.js', 'utf8');
  assert.match(route, /readFinance\(db,\{includeCommercialRows:true\}\)/);
  assert.doesNotMatch(route, /projectFinancialItems|buildFinanceState|financeCommercialRows/);
  const repo = await readFile('lib/finance-repository.js', 'utf8');
  assert.match(repo, /options\.includeCommercialRows\?\{commercialRows\}/);
});

test('sem log por string reescrita e sem dependência morta', async () => {
  const display = await readFile('lib/display-content.js', 'utf8');
  assert.doesNotMatch(display, /console\.info/);
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(pkg.dependencies['@neondatabase/serverless'], undefined);
  const lock = await readFile('package-lock.json', 'utf8');
  assert.doesNotMatch(lock, /@neondatabase\/serverless/);
});

test('cache novo igual em app.js e index.html, sem CSS duplicado', async () => {
  const app = await readFile('public/app.js', 'utf8');
  assert.match(app, /const ASSET_VERSION='2026-12-30\.1';/);
  assert.match(app, /loadedStyles=new Set\(\[\.\.\.document\.querySelectorAll\('link\[rel="stylesheet"\]'\)\]/);
  const index = await readFile('public/index.html', 'utf8');
  assert.match(index, /grade-clinica\.css\?v=2026-12-30\.1/);
  assert.doesNotMatch(index, /2026-12-29\.4/);
  assert.doesNotMatch(app, /2026-12-29\.4/);
});
