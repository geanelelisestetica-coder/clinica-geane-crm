import {randomBytes,randomUUID} from 'node:crypto';
import {checkPassword,passwordHash,checksum} from './core.js';

export const ACCESS_ROLES=['admin','operator','viewer'];
export const SESSION_HOURS=12;
// Hash fictício fixo (sal+digest aleatórios, senha desconhecida): o login de
// usuário inexistente roda o mesmo scrypt, sem pagar 1 hash a cada cold start.
const DUMMY_HASH='5792708bb40dddf6d74acb83bdef1645:b6f7b57e39eef6330dd86820262b0be7d2ae9945aa55c2d53511fca0dee32d886b3607a03d6380ab77fc8469edd9290f74f2a7cf1f8ecb8f3ecd67b3bf278daf';
const opaque=value=>typeof value==='string'&&/^g2_[A-Za-z0-9_-]{43}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const error=(message,status=400,code)=>{const e=new Error(message);e.status=status;if(code)e.publicCode=code;throw e;};
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const cookie=(token,request,age=43200)=>`geane_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${new URL(request.url).protocol==='https:'?'; Secure':''}`;
export const newTemporaryPassword=()=>randomBytes(24).toString('base64url')+'aA9!';
export function validNewPassword(value){return typeof value==='string'&&value.length>=12&&value.length<=256&&/\p{L}/u.test(value)&&/\d/.test(value)&&value.trim().length>=12;}
export function permissionsFor(role){return {read:ACCESS_ROLES.includes(role),write:['admin','operator'].includes(role),export:role==='admin',manage:role==='admin',manageUsers:role==='admin',settings:role==='admin'};}
export function publicSession(session){if(!session)return null;return {ok:true,user:session.user,permissions:session.permissions,expires_at:session.expires_at};}
export async function currentSession(db,cookieHeaderOrToken){const supplied=String(cookieHeaderOrToken||''),token=supplied.startsWith('g2_')?supplied:supplied.split(';').map(v=>v.trim()).find(v=>v.startsWith('geane_session='))?.slice(14);if(!opaque(token))return null;
 const [row]=await db`SELECT s.id AS session_id,s.expires_at,u.id,u.username,u.name,u.role,u.force_password_change FROM geane_sheet.access_sessions s JOIN geane_sheet.access_users u ON u.id=s.user_id WHERE s.token_hash=${checksum(token)} AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active=true`;
 if(!row)return null;return {session_id:row.session_id,expires_at:row.expires_at,user:{id:row.id,username:row.username,name:row.name,role:row.role,forcePasswordChange:row.force_password_change},permissions:permissionsFor(row.role),actorId:row.id,actorName:row.name};
}
export function assertPermission(session,permission='read'){if(!session)error('Entre com seu usuário e senha.',401,'SIGN_IN_REQUIRED');if(session.user.forcePasswordChange)error('Defina sua senha pessoal antes de acessar os dados da clínica.',428,'PASSWORD_CHANGE_REQUIRED');if(!session.permissions?.[permission])error('Seu perfil não tem permissão para esta operação.',403,'PERMISSION_DENIED');return session;}
export async function getAssignableUsers(db,session){assertPermission(session,'read');return db`SELECT id,name,role FROM geane_sheet.access_users WHERE active=true ORDER BY name,username`;}
function validUser(body,{create=false}={}){if(!body||typeof body.name!=='string'||body.name.trim().length<2||body.name.length>100||!ACCESS_ROLES.includes(body.role))error('Informe nome e perfil válidos.');if(create&&(!/^[a-z][a-z0-9._-]{2,39}$/.test(body.username||'')))error('O usuário deve ter entre 3 e 40 letras, números, ponto, hífen ou sublinhado e começar com uma letra.');}
async function apply(db,operation,body){const [result]=await db`SELECT geane_sheet.apply_access(${operation},${JSON.stringify(body)}::jsonb) AS result`;return result.result;}
export async function handleAccess(db,action,request,session){if(!action.startsWith('access-'))return null;
 try{
  const get=['access-session','access-users','access-events'].includes(action);if(request.method!==(get?'GET':'POST'))return json({error:'Método não permitido.'},405);
  const url=new URL(request.url);if(request.method==='POST'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Origem não permitida.'},403);
  const body=get?{}:await request.json();if(!body||typeof body!=='object'||Array.isArray(body))error('Solicitação inválida.');
  if(action==='access-login'){
   const username=typeof body.username==='string'?body.username.trim().toLowerCase():'',password=body.password;if(username.length>100||typeof password!=='string'||password.length>256)error('Usuário ou senha incorretos.',401);
   const ip=(request.headers.get('x-forwarded-for')||'local').split(',')[0].trim(),pair=checksum(username+'\0'+ip+'\0'+(process.env.SESSION_SECRET||'geane-login'));
   const [attempts]=await db`SELECT count(*)::int AS count FROM geane_sheet.access_login_attempts WHERE pair_key=${pair} AND created_at>now()-interval '15 minutes'`;
   if(attempts.count>=12)return json({error:'Muitas tentativas para este usuário nesta conexão. Aguarde 15 minutos e tente novamente.'},429);
   const [user]=await db`SELECT id,username,name,role,active,password_hash,force_password_change,version FROM geane_sheet.access_users WHERE username=${username}`;
   const matches=checkPassword(password,user?.password_hash||DUMMY_HASH);
   if(!user?.active||!matches){await db`INSERT INTO geane_sheet.access_login_attempts(pair_key) VALUES(${pair})`;error('Usuário ou senha incorretos.',401);}
   const token='g2_'+randomBytes(32).toString('base64url'),result=await apply(db,'login',{userId:user.id,expectedPasswordHash:user.password_hash,sessionId:randomUUID(),tokenHash:checksum(token)});
   return json(result,200,{'Set-Cookie':cookie(token,request)});
  }
  if(action==='access-session'){if(!session)error('Entre com seu usuário e senha.',401,'SIGN_IN_REQUIRED');return json(publicSession(session));}
  if(action==='access-logout'){if(session)await apply(db,'logout',{sessionId:session.session_id});return json({ok:true},200,{'Set-Cookie':cookie('',request,0)});}
  if(!session)error('Entre com seu usuário e senha.',401,'SIGN_IN_REQUIRED');
  if(action==='access-password'){
   if(!validNewPassword(body.newPassword))error('A nova senha precisa ter ao menos 12 caracteres, incluindo letras e números.');
   const [user]=await db`SELECT password_hash FROM geane_sheet.access_users WHERE id=${session.user.id}::uuid AND active=true`;
   if(!user||!checkPassword(body.currentPassword,user.password_hash))error('A senha atual não confere.',400);
   if(checkPassword(body.newPassword,user.password_hash))error('Escolha uma senha diferente da atual.');
   const token='g2_'+randomBytes(32).toString('base64url'),result=await apply(db,'password',{sessionId:session.session_id,expectedPasswordHash:user.password_hash,passwordHash:passwordHash(body.newPassword),newSessionId:randomUUID(),tokenHash:checksum(token)});
   return json(result,200,{'Set-Cookie':cookie(token,request)});
  }
  assertPermission(session,action==='access-revoke'&&(!body.id||body.id===session.user.id)?'read':'manage');
  if(action==='access-users'){const users=await db`SELECT u.id,u.username,u.name,u.role,u.active,u.force_password_change,u.version,u.created_at,u.updated_at,u.password_changed_at,(SELECT count(*)::int FROM geane_sheet.access_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>now()) AS active_sessions FROM geane_sheet.access_users u ORDER BY u.active DESC,u.name,u.username`;return json({users});}
  if(action==='access-events'){const events=await db`SELECT id,actor_id,actor_name,action,details,created_at FROM geane_sheet.access_events ORDER BY created_at DESC LIMIT 100`;return json({events});}
  const base={sessionId:session.session_id};
  if(action==='access-create'){const normalized={...body,username:typeof body.username==='string'?body.username.trim().toLowerCase():body.username};validUser(normalized,{create:true});const temporaryPassword=newTemporaryPassword(),result=await apply(db,'create',{...base,id:randomUUID(),username:normalized.username,name:body.name.trim(),role:body.role,passwordHash:passwordHash(temporaryPassword)});return json({...result,temporaryPassword},201);}
  if(action==='access-update'){validUser(body);if(!uuid(body.id)||!Number.isInteger(body.version)||typeof body.active!=='boolean')error('Atualize a lista de usuários e revise os campos.');return json(await apply(db,'update',{...base,id:body.id,version:body.version,name:body.name.trim(),role:body.role,active:body.active}));}
  if(action==='access-reset'){if(!uuid(body.id)||!Number.isInteger(body.version))error('Atualize a lista de usuários antes de redefinir a senha.');if(body.id===session.user.id)error('Para sua própria conta, use Alterar minha senha.');const temporaryPassword=newTemporaryPassword(),result=await apply(db,'reset',{...base,id:body.id,version:body.version,passwordHash:passwordHash(temporaryPassword)});return json({...result,temporaryPassword});}
  if(action==='access-revoke'){const id=body.id||session.user.id;if(!uuid(id))error('Usuário inválido.');const result=await apply(db,'revoke',{...base,id}),signedOut=id===session.user.id;return json({...result,signedOut},200,signedOut?{'Set-Cookie':cookie('',request,0)}:{});}
  return json({error:'Operação de acesso não encontrada.'},404);
 }catch(e){if(e instanceof SyntaxError)return json({error:'Solicitação inválida.'},400);const status=e.status||({40001:409,23505:409,22023:400,42501:403,P0002:404}[e.code])||500;const message=e.status?e.message:e.code==='23505'?'Este nome de usuário já está em uso.':e.code==='40001'?'Os dados mudaram em outra janela. Atualize antes de salvar.':['22023','42501','P0002'].includes(e.code)?e.message:'Não foi possível concluir a operação de acesso. Tente novamente.';return json({error:message,...(e.publicCode?{code:e.publicCode}:{})},status);}
}

// ---- Frente D (2026-12-08): restrição de dados clínicos por perfil ----
// Só o admin vê os detalhes clínicos abaixo. Operator e viewer recebem os
// mesmos payloads com esses campos removidos — nunca o registro inteiro.
// Lista definida a partir dos campos que já existem na ficha da paciente:
//  - procedure-detail: produto, lote, unidades aplicadas, volume, notas
//    clínicas e protocolo da aplicação;
//  - combo-session: notas da sessão e, em cada item, produto, lote,
//    unidades aplicadas, notas clínicas e orientações entregues;
//  - appointment/contract: produto, lote e orientações entregues;
//  - identity: respostas da anamnese (intake);
//  - document: conteúdo, nome, notas e identificadores/hash de origem
//    (título e metadados históricos básicos continuam visíveis);
//  - planning (protocolo personalizado): produto e notas de cada item;
//  - procedimentos da ficha: notas clínicas e passos manuais.
// Nomes, telefones, datas, valores e status comerciais não são clínicos
// e continuam visíveis para todos os perfis com permissão de leitura.
const CLINICAL_ENTRY_FIELDS={
 'procedure-detail':['product','lot','applicationUnits','volumeMl','notes','guidanceDelivered','protocol'],
 'combo-session':['notes'],
 'document':['base64','filename','notes','sourcePatientId','sourceDocumentId','sourceHash','sha256'],
};
const CLINICAL_ITEM_FIELDS={
 'combo-session':['product','lot','applicationUnits','notes','guidanceDelivered'],
 'planning':['product','notes'],
};
const CLINICAL_PROCEDURE_FIELDS=['notes','manual_steps','manualSteps'];
function scrubClinical(node,state){
 if(Array.isArray(node)){for(const item of node)scrubClinical(item,state);return;}
 if(!node||typeof node!=='object')return;
 if(typeof node.kind==='string'&&node.data&&typeof node.data==='object'){
  const data=node.data;
  for(const key of CLINICAL_ENTRY_FIELDS[node.kind]||[])if(key in data){delete data[key];state.restricted=true;}
  if(node.kind==='identity'&&'intake' in data){data.intake={restricted:true};state.restricted=true;}
  for(const key of CLINICAL_ITEM_FIELDS[node.kind]||[])if(Array.isArray(data.items))for(const item of data.items)if(item&&typeof item==='object'&&key in item){delete item[key];state.restricted=true;}
  if(data.contractSession&&typeof data.contractSession==='object')for(const key of ['product','lot','guidanceDelivered'])if(key in data.contractSession){delete data.contractSession[key];state.restricted=true;}
  if(data.chartData&&typeof data.chartData==='object')for(const key of ['product','lot','applicationUnits','volumeMl','notes','guidanceDelivered','protocol'])if(key in data.chartData){delete data.chartData[key];state.restricted=true;}
 }
 if(node.document&&typeof node.document==='object')for(const key of CLINICAL_ENTRY_FIELDS.document)if(key in node.document){delete node.document[key];state.restricted=true;}
 if(typeof node.procedure_key==='string'||typeof node.procedureKey==='string')for(const key of CLINICAL_PROCEDURE_FIELDS)if(key in node){delete node[key];state.restricted=true;}
 for(const value of Object.values(node))scrubClinical(value,state);
}
export function restrictClinicalData(value,role){
 if(role==='admin'||!value||typeof value!=='object')return value;
 const copy=structuredClone(value),state={restricted:false};
 scrubClinical(copy,state);
 if(state.restricted&&!Array.isArray(copy))copy.clinicalRestricted=true;
 return copy;
}

// ---- Frente D (2026-12-08): auditoria mínima de acessos e alterações ----
// Registra quem (ator), quando (created_at, no banco) e o quê (ação +
// detalhes) em geane_sheet.access_events. A auditoria nunca bloqueia a
// operação principal: qualquer falha aqui é engolida. O login, a troca de
// senha e a gestão de usuários já passam por geane_sheet.apply_access.
export async function recordAccessEvent(db,session,action,details={}){
 try{
  await db`INSERT INTO geane_sheet.access_events(id,actor_id,actor_name,action,details) VALUES(${randomUUID()},${session?.actorId||null},${session?.actorName||session?.user?.name||'Sistema'},${action},${JSON.stringify(details)}::jsonb)`;
 }catch{/* Auditoria não bloqueia a operação. */}
}
