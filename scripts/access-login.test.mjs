import test from 'node:test';import assert from 'node:assert/strict';import {randomBytes,randomUUID} from 'node:crypto';
import {passwordHash,checksum} from '../lib/core.js';
import {currentSession,assertPermission,handleAccess,permissionsFor,restrictClinicalData,recordAccessEvent} from '../lib/access.js';
// Frente D (2026-12-08): login e papéis contra um banco fictício em
// memória. As senhas de teste são sorteadas a cada execução e nunca
// saem deste arquivo: só o hash (scrypt) vai para o banco fictício.
const testPassword=()=>randomBytes(12).toString('base64url')+'aA1!';
function fakeDb(){
 const users=new Map(),sessions=new Map(),attempts=[],events=[];
 const adminPassword=testPassword(),operatorPassword=testPassword();
 const admin={id:randomUUID(),username:'geane',name:'Geane Lelis',role:'admin',active:true,password_hash:passwordHash(adminPassword),force_password_change:false,version:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),password_changed_at:new Date().toISOString()};
 const operator={id:randomUUID(),username:'secretaria',name:'Secretária',role:'operator',active:true,password_hash:passwordHash(operatorPassword),force_password_change:false,version:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),password_changed_at:new Date().toISOString()};
 users.set(admin.id,admin);users.set(operator.id,operator);
 const byUsername=name=>[...users.values()].find(u=>u.username===name);
 const activeSessions=userId=>[...sessions.values()].filter(s=>s.user_id===userId&&!s.revoked_at&&s.expires_at>new Date()).length;
 async function applyAccess(operation,body){
  if(operation==='login'){const session={id:body.sessionId,user_id:body.userId,token_hash:body.tokenHash,expires_at:new Date(Date.now()+12*3600*1000),revoked_at:null,created_at:new Date()};sessions.set(session.id,session);const user=users.get(body.userId);events.push({id:randomUUID(),actor_id:user.id,actor_name:user.name,action:'login',details:{},created_at:new Date().toISOString()});return {ok:true};}
  if(operation==='logout'){const session=sessions.get(body.sessionId);if(session)session.revoked_at=new Date();return {ok:true};}
  if(operation==='password'){const session=sessions.get(body.sessionId),user=session?users.get(session.user_id):undefined;if(!user||user.password_hash!==body.expectedPasswordHash)throw Object.assign(new Error('Senha atual não confere.'),{code:'P0002'});user.password_hash=body.passwordHash;user.force_password_change=false;user.password_changed_at=new Date().toISOString();user.version++;const old=sessions.get(body.sessionId);if(old)old.revoked_at=new Date();sessions.set(body.newSessionId,{id:body.newSessionId,user_id:user.id,token_hash:body.tokenHash,expires_at:new Date(Date.now()+12*3600*1000),revoked_at:null,created_at:new Date()});events.push({id:randomUUID(),actor_id:user.id,actor_name:user.name,action:'password-change',details:{},created_at:new Date().toISOString()});return {ok:true};}
  if(operation==='create'){if(byUsername(body.username))throw Object.assign(new Error('Usuário já existe.'),{code:'23505'});const user={id:body.id,username:body.username,name:body.name,role:body.role,active:true,password_hash:body.passwordHash,force_password_change:true,version:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),password_changed_at:null};users.set(user.id,user);return {id:user.id,username:user.username};}
  if(operation==='update'){const user=users.get(body.id);if(!user)throw Object.assign(new Error('Usuário não encontrado.'),{code:'P0002'});if(user.version!==body.version)throw Object.assign(new Error('Os dados mudaram em outra janela.'),{code:'40001'});Object.assign(user,{name:body.name,role:body.role,active:body.active,version:user.version+1,updated_at:new Date().toISOString()});return {ok:true};}
  if(operation==='reset'){const user=users.get(body.id);if(!user)throw Object.assign(new Error('Usuário não encontrado.'),{code:'P0002'});if(user.version!==body.version)throw Object.assign(new Error('Os dados mudaram em outra janela.'),{code:'40001'});user.password_hash=body.passwordHash;user.force_password_change=true;user.version++;return {ok:true};}
  if(operation==='revoke'){for(const session of sessions.values())if(session.user_id===body.id)session.revoked_at=new Date();return {ok:true};}
  throw new Error('Operação de acesso desconhecida: '+operation);
 }
 const db=async(strings,...values)=>{
  const sql=strings.join('?');
  if(sql.includes('apply_access'))return [{result:await applyAccess(values[0],JSON.parse(values[1]))}];
  if(sql.includes('INSERT INTO geane_sheet.access_login_attempts')){attempts.push({pair_key:values[0],created_at:new Date()});return [];}
  if(sql.includes('FROM geane_sheet.access_login_attempts'))return [{count:attempts.filter(a=>a.pair_key===values[0]&&a.created_at>new Date(Date.now()-15*60*1000)).length}];
  if(sql.includes('FROM geane_sheet.access_users WHERE username=')){const user=byUsername(values[0]);return user?[user]:[];}
  if(sql.includes('SELECT password_hash FROM geane_sheet.access_users WHERE id=')){const user=users.get(values[0]);return user?[{password_hash:user.password_hash}]:[];}
  if(sql.includes('FROM geane_sheet.access_users u ORDER BY'))return [...users.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(u=>({...u,active_sessions:activeSessions(u.id)}));
  if(sql.includes('WHERE s.token_hash=')){const session=[...sessions.values()].find(s=>s.token_hash===values[0]&&!s.revoked_at&&s.expires_at>new Date());if(!session)return [];const user=users.get(session.user_id);if(!user||!user.active)return [];return [{session_id:session.id,expires_at:session.expires_at,id:user.id,username:user.username,name:user.name,role:user.role,force_password_change:user.force_password_change}];}
  if(sql.includes('SELECT id,name,role FROM geane_sheet.access_users WHERE active=true'))return [...users.values()].filter(u=>u.active).map(u=>({id:u.id,name:u.name,role:u.role}));
  if(sql.includes('INSERT INTO geane_sheet.access_events')){events.push({id:values[0],actor_id:values[1],actor_name:values[2],action:values[3],details:JSON.parse(values[4]),created_at:new Date().toISOString()});return [];}
  if(sql.includes('FROM geane_sheet.access_events ORDER BY'))return [...events].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100);
  throw new Error('Consulta fictícia não suportada: '+sql.slice(0,120));
 };
 return {db,users,sessions,attempts,events,admin,operator,passwords:{admin:adminPassword,operator:operatorPassword}};
}
const request=(action,{method='POST',body,cookie}={})=>new Request('https://clinic.invalid/api/data?action='+action,{method,headers:{origin:'https://clinic.invalid',...(cookie?{cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
async function login(fixture,username,password){
 const response=await handleAccess(fixture.db,'access-login',request('access-login',{body:{username,password}}),null);
 assert.equal(response.status,200,username);
 const cookie=response.headers.get('set-cookie');
 assert.match(cookie,/^geane_session=g2_[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200/);
 return cookie.split(';')[0];
}
async function sessionFor(fixture,cookie){
 const session=await currentSession(fixture.db,cookie);
 assert(session,'sessão deveria existir');
 return session;
}
test('login válido cria sessão com cookie HttpOnly e resolve papéis',async()=>{
 const fixture=fakeDb();
 const adminCookie=await login(fixture,'geane',fixture.passwords.admin);
 const adminSession=await sessionFor(fixture,adminCookie);
 assert.equal(adminSession.user.role,'admin');assert.equal(adminSession.permissions.export,true);assert.equal(adminSession.permissions.manageUsers,true);
 const operatorCookie=await login(fixture,'secretaria',fixture.passwords.operator);
 const operatorSession=await sessionFor(fixture,operatorCookie);
 assert.equal(operatorSession.user.role,'operator');assert.equal(operatorSession.permissions.write,true);assert.equal(operatorSession.permissions.export,false);assert.equal(operatorSession.permissions.manage,false);
 assert.deepEqual(permissionsFor('viewer'),{read:true,write:false,export:false,manage:false,manageUsers:false,settings:false});
});
test('login inválido nega sem vazar se o usuário existe e registra a tentativa',async()=>{
 const fixture=fakeDb();
 const wrong=await handleAccess(fixture.db,'access-login',request('access-login',{body:{username:'geane',password:'senha-errada-123'}}),null);
 assert.equal(wrong.status,401);assert.equal((await wrong.json()).error,'Usuário ou senha incorretos.');assert.equal(wrong.headers.get('set-cookie'),null);assert.equal(fixture.attempts.length,1);assert.equal(fixture.sessions.size,0);
 const unknown=await handleAccess(fixture.db,'access-login',request('access-login',{body:{username:'ninguem',password:'senha-errada-123'}}),null);
 assert.equal(unknown.status,401);assert.equal((await unknown.json()).error,'Usuário ou senha incorretos.');
});
test('muitas tentativas bloqueiam o login por 15 minutos',async()=>{
 const fixture=fakeDb();
 for(let i=0;i<12;i++){const r=await handleAccess(fixture.db,'access-login',request('access-login',{body:{username:'geane',password:'errada-123456'}}),null);assert.equal(r.status,401);}
 const blocked=await handleAccess(fixture.db,'access-login',request('access-login',{body:{username:'geane',password:fixture.passwords.admin}}),null);
 assert.equal(blocked.status,429);
});
test('sem sessão, sessão e usuários exigem login; viewer não gerencia',async()=>{
 const fixture=fakeDb();
 const noSession=await handleAccess(fixture.db,'access-session',request('access-session',{method:'GET'}),null);
 assert.equal(noSession.status,401);assert.equal((await noSession.json()).code,'SIGN_IN_REQUIRED');
 const operatorCookie=await login(fixture,'secretaria',fixture.passwords.operator);
 const operatorSession=await sessionFor(fixture,operatorCookie);
 const denied=await handleAccess(fixture.db,'access-users',request('access-users',{method:'GET',cookie:operatorCookie}),operatorSession);
 assert.equal(denied.status,403);assert.equal((await denied.json()).code,'PERMISSION_DENIED');
 assert.throws(()=>assertPermission(operatorSession,'export'),e=>e.status===403);
});
test('admin lista usuários e vê a auditoria de acessos',async()=>{
 const fixture=fakeDb();
 const cookie=await login(fixture,'geane',fixture.passwords.admin);
 const session=await sessionFor(fixture,cookie);
 const users=await handleAccess(fixture.db,'access-users',request('access-users',{method:'GET',cookie}),session);
 assert.equal(users.status,200);assert.equal((await users.json()).users.length,2);
 const events=await handleAccess(fixture.db,'access-events',request('access-events',{method:'GET',cookie}),session);
 assert.equal(events.status,200);
 const listed=(await events.json()).events;
 assert(listed.some(e=>e.action==='login'&&e.actor_name==='Geane Lelis'));
});
test('admin cria conta de operadora com senha temporária e sem expor hash',async()=>{
 const fixture=fakeDb();
 const cookie=await login(fixture,'geane',fixture.passwords.admin);
 const session=await sessionFor(fixture,cookie);
 const created=await handleAccess(fixture.db,'access-create',request('access-create',{body:{username:'nova.secretaria',name:'Nova Secretária',role:'operator'}}),session);
 assert.equal(created.status,201);
 const payload=await created.json();
 assert.equal(typeof payload.temporaryPassword,'string');assert(payload.temporaryPassword.length>=12);
 assert(!JSON.stringify(payload).includes('password_hash'));
 const createdUser=fixture.users.get(payload.id);
 assert.equal(createdUser.force_password_change,true);
 const firstLogin=await login(fixture,'nova.secretaria',payload.temporaryPassword);
 const firstSession=await sessionFor(fixture,firstLogin);
 assert.equal(firstSession.user.forcePasswordChange,true);
 assert.throws(()=>assertPermission(firstSession,'read'),e=>e.status===428&&e.publicCode==='PASSWORD_CHANGE_REQUIRED');
});
test('troca de senha obrigatória libera o acesso e revoga a sessão antiga',async()=>{
 const fixture=fakeDb();
 const temporary=testPassword();
 const created=await handleAccess(fixture.db,'access-create',request('access-create',{body:{username:'troca.senha',name:'Troca Senha',role:'viewer'}}),await sessionFor(fixture,await login(fixture,'geane',fixture.passwords.admin)));
 const payload=await created.json();
 const cookie=await login(fixture,'troca.senha',payload.temporaryPassword);
 const before=await sessionFor(fixture,cookie);
 assert.equal(before.user.forcePasswordChange,true);
 const changed=await handleAccess(fixture.db,'access-password',request('access-password',{body:{currentPassword:payload.temporaryPassword,newPassword:temporary}}),before);
 assert.equal(changed.status,200);
 assert.equal(await currentSession(fixture.db,cookie),null);
 const afterCookie=changed.headers.get('set-cookie').split(';')[0];
 const after=await sessionFor(fixture,afterCookie);
 assert.equal(after.user.forcePasswordChange,false);assertPermission(after,'read');
});
test('logout revoga a sessão e ela deixa de validar',async()=>{
 const fixture=fakeDb();
 const cookie=await login(fixture,'geane',fixture.passwords.admin);
 const session=await sessionFor(fixture,cookie);
 const out=await handleAccess(fixture.db,'access-logout',request('access-logout',{body:{}}),session);
 assert.equal(out.status,200);assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal(await currentSession(fixture.db,cookie),null);
});
const chartFixture=()=>({personId:'p1',entries:[
 {id:'e1',kind:'procedure-detail',version:1,data:{procedureId:'x',name:'Botox',professional:'Dra. Geane',quantity:1,product:'Toxina botulínica',lot:'LOTE-123',applicationUnits:20,volumeMl:1,notes:'Anotação clínica da aplicação.',guidanceDelivered:'Cuidados explicados.',performedTime:'10:00'}},
 {id:'e2',kind:'combo-session',version:1,data:{groupId:'g',sessionNumber:1,status:'completed',notes:'Evolução clínica da sessão.',items:[{procedureId:'x',quantity:1,procedureName:'Microagulhamento',product:'Sérum',lot:'LOTE-ABC',executor:'Dra. Geane',guidanceDelivered:'Cuidados entregues.',applicationUnits:2,notes:'Pele reagiu bem.'}]}},
 {id:'e3',kind:'identity',version:1,data:{name:'Paciente',intake:{origin:'Instagram',email:'paciente@exemplo.com',city:'Viçosa'}}},
 {id:'e4',kind:'document',version:1,data:{title:'Termo de consentimento',filename:'termo.pdf',base64:'aGVsbG8=',notes:'Assinado em consulta.'}},
 {id:'e6',kind:'appointment',version:1,data:{title:'Sessão',status:'completed',contractSession:{targetType:'contract',targetId:'c1',itemId:'i1',performedOn:'2026-12-01',product:'Produto',lot:'LOTE-1',executor:'Dra. Geane',guidanceDelivered:'Cuidados entregues.'}}},
 {id:'e7',kind:'contract',version:1,data:{title:'Contrato',chartData:{product:'Produto',lot:'LOTE-2',professional:'Dra. Geane',guidanceDelivered:'Cuidados entregues.'}}},
 {id:'e5',kind:'planning',version:1,data:{mode:'custom-protocol',title:'Protocolo',items:[{id:'i1',name:'Peeling',procedureKey:'peeling',quantity:1,product:'Ácido',notes:'Aplicar com cuidado.'}]}},
],procedures:[{id:'pr1',procedure_key:'botox',performed_on:'2026-12-01',amount:1500,status:'active',notes:'Detalhe clínico do procedimento.',manual_steps:['Aplicar 20 unidades']}],
history:[{id:'h1',kind:'chart:save',payload:{after:{kind:'procedure-detail',data:{product:'Toxina',lot:'LOTE-9',notes:'Clínico.'}}}}]});
test('operadora e visitante não veem dados clínicos sensíveis; admin vê tudo',()=>{
 const original=chartFixture();
 const forOperator=restrictClinicalData(original,'operator');
 assert.equal(forOperator.entries[0].data.product,undefined);assert.equal(forOperator.entries[0].data.lot,undefined);assert.equal(forOperator.entries[0].data.applicationUnits,undefined);assert.equal(forOperator.entries[0].data.notes,undefined);
 assert.equal(forOperator.entries[0].data.name,'Botox');assert.equal(forOperator.entries[0].data.professional,'Dra. Geane');
 assert.equal(forOperator.entries[1].data.notes,undefined);assert.equal(forOperator.entries[1].data.items[0].product,undefined);assert.equal(forOperator.entries[1].data.items[0].procedureName,'Microagulhamento');assert.equal(forOperator.entries[0].data.guidanceDelivered,undefined);assert.equal(forOperator.entries[1].data.items[0].guidanceDelivered,undefined);assert.equal(forOperator.entries[1].data.items[0].executor,'Dra. Geane');assert.equal(forOperator.entries[4].data.contractSession.product,undefined);assert.equal(forOperator.entries[4].data.contractSession.guidanceDelivered,undefined);assert.equal(forOperator.entries[4].data.contractSession.executor,'Dra. Geane');assert.equal(forOperator.entries[5].data.chartData.product,undefined);assert.equal(forOperator.entries[5].data.chartData.guidanceDelivered,undefined);
 assert.deepEqual(forOperator.entries[2].data.intake,{restricted:true});assert.equal(forOperator.entries[2].data.name,'Paciente');
 assert.equal(forOperator.entries[3].data.base64,undefined);assert.equal(forOperator.entries[3].data.title,'Termo de consentimento');
 assert.equal(forOperator.entries[6].data.items[0].product,undefined);assert.equal(forOperator.entries[6].data.items[0].name,'Peeling');
 assert.equal(forOperator.procedures[0].notes,undefined);assert.equal(forOperator.procedures[0].manual_steps,undefined);assert.equal(forOperator.procedures[0].amount,1500);
 assert.equal(forOperator.history[0].payload.after.data.product,undefined);
 assert.equal(forOperator.clinicalRestricted,true);
 assert.equal(original.entries[0].data.product,'Toxina botulínica');
 const forAdmin=restrictClinicalData(chartFixture(),'admin');
 assert.equal(forAdmin.entries[0].data.product,'Toxina botulínica');assert.equal(forAdmin.clinicalRestricted,undefined);
 const forViewer=restrictClinicalData(chartFixture(),'viewer');
 assert.equal(forViewer.entries[0].data.lot,undefined);
});
test('auditoria registra quem, o quê e os detalhes sem bloquear a operação',async()=>{
 const fixture=fakeDb();
 const cookie=await login(fixture,'geane',fixture.passwords.admin);
 const session=await sessionFor(fixture,cookie);
 await recordAccessEvent(fixture.db,session,'data-export',{action:'backup'});
 await recordAccessEvent(fixture.db,session,'data-write',{action:'create',recordId:'r1'});
 const listed=fixture.events.filter(e=>['data-export','data-write'].includes(e.action));
 assert.equal(listed.length,2);
 assert.equal(listed[0].actor_name,'Geane Lelis');assert.equal(listed[0].actor_id,session.user.id);assert.equal(listed[0].details.action,'backup');
 assert.equal(listed[1].details.recordId,'r1');
 const failingDb=()=>{throw new Error('banco fora');};
 await recordAccessEvent(failingDb,session,'data-export',{});
});
