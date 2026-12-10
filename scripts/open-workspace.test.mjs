import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {openWorkspace,workspacePayload} from '../lib/workspace.js';import {assertPermission,permissionsFor} from '../lib/access.js';import handler from '../api/data.js';
// Frente D (2026-12-08): o acesso aberto foi desativado. Não existe mais
// sessão pública: sem cookie de sessão, as rotas de dados negam acesso.
const admin={user:{id:'admin-1',username:'geane',name:'Geane',role:'admin',forcePasswordChange:false},permissions:permissionsFor('admin'),actorId:'admin-1',actorName:'Geane',expires_at:new Date(Date.now()+3600000).toISOString()};
test('o espaço de trabalho só existe com uma sessão válida',()=>{
 assert.equal(openWorkspace(),null);assert.equal(openWorkspace(admin),admin);
 assertPermission(admin,'read');assertPermission(admin,'write');assertPermission(admin,'export');assertPermission(admin,'manage');assertPermission(admin,'settings');
 const payload=workspacePayload(admin);assert.equal(payload.accessMode,'authenticated');assert.equal(payload.user.role,'admin');assert(!JSON.stringify(payload).includes('password_hash'));
 const anonymous=workspacePayload();assert.equal(anonymous.accessMode,'anonymous');assert.equal(anonymous.ok,false);
 assert.throws(()=>assertPermission(null,'read'),e=>e.status===401&&e.publicCode==='SIGN_IN_REQUIRED');
});
test('visitante sem login não acessa dados, sincronização, backup nem exportação',async()=>{
 for(const [action,method]of [['list','GET'],['sync','GET'],['backup','GET'],['csv','GET'],['actions-csv','GET'],['create','POST'],['update','POST'],['patient-chart','GET'],['relationship-state','GET'],['finance-state','GET']]){
  const response=await handler.fetch(new Request('https://clinic.invalid/api/data?action='+action,{method,headers:{origin:'https://clinic.invalid'},body:method==='POST'?'{}':undefined}));
  assert.equal(response.status,401,action);assert.equal((await response.json()).code,'SIGN_IN_REQUIRED',action);
 }
});
test('as rotas de acesso existem e não devolvem mais 410',async()=>{
 // Sem DATABASE_URL no ambiente de testes, o acesso responde 503 (banco
 // indisponível) em vez de 410; o fluxo com banco é coberto por
 // access-login.test.mjs com banco fictício.
 const response=await handler.fetch(new Request('https://clinic.invalid/api/data?action=access-login',{method:'POST',headers:{origin:'https://clinic.invalid'},body:'{}'}));
 assert.equal(response.status,503);
 const session=await handler.fetch(new Request('https://clinic.invalid/api/data?action=access-session'));
 assert.equal(session.status,503);
});
test('a página carrega a tela de login e o app trata sessão expirada',async()=>{
 const html=await readFile('public/index.html','utf8'),app=await readFile('public/app.js','utf8'),login=await readFile('public/login-ui.js','utf8');
 assert(html.includes('/login.css'));assert(html.includes('/login-ui.js'));assert(login.includes('access-login'));assert(login.includes('access-password'));assert(login.includes('access-logout'));assert(!/localStorage/.test(login));
 assert(app.includes('GeaneLoginUI'));assert(app.includes('401'));assert(app.includes('startWorkspace();'));
});
