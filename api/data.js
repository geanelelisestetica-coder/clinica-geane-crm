import {displayClinicPayload,displayClinicText} from '../lib/display-content.js';
import {database} from '../lib/database.js';
import {HEADERS,csvText} from '../lib/core.js';
import {clinicToday} from '../lib/suggestions.js';
import {readWorkflow,listPayload,patientHistory,createPatient,updatePatient,workflowRoute} from '../lib/workflow-repository.js';
import {assertPermission,currentSession,getAssignableUsers,handleAccess,recordAccessEvent,restrictClinicalData} from '../lib/access.js';
import {workspacePayload} from '../lib/workspace.js';
import {compactPayload,safeCsvText,syncRevision} from '../lib/transport.js';
import {captureSnapshot,createBackup,recoveryStatus,runBackup,validateStoredBackup,validCronSecret,decryptBackup,restoreDryRun} from '../lib/recovery.js';
import {operationsRoute} from '../lib/operations.js';
import {relationshipRoute} from '../lib/relationship-repository.js';
import {relationshipAiRoute,legacyContactGuard,restrictLegacyDrafts} from '../lib/relationship-ai-route.js';
import {financeRoute,readPaymentSettings} from '../lib/finance-repository.js';
import {patientChartRoute,publicDocumentRoute} from '../lib/patient-chart.js';
import {campaignRoute} from '../lib/campaign-repository.js';
import {dataStoreFingerprint} from '../lib/data-store.js';
import {readClinicProcedurePricing,clinicSettingsRoute} from '../lib/clinic-settings-repository.js';
import {documentTemplatesRoute} from '../lib/document-templates-repository.js';
import {analyticsRoute} from '../lib/analytics-route.js';
import {agendaRoute} from '../lib/agenda.js';
const sql=()=>database(process.env.DATABASE_URL);
const json=(body,status=200)=>Response.json(displayClinicPayload(body),{status,headers:{'Cache-Control':'no-store'}});
const download=(data,name,type)=>new Response(data,{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store'}});
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const accessAliases={login:'access-login',logout:'access-logout',session:'access-session'};
export default {async fetch(request){const url=new URL(request.url),requested=url.searchParams.get('action')||'list',action=accessAliases[requested]||requested;try{
 if(!['GET','POST'].includes(request.method))return json({error:'Método não permitido.'},405);
 if(request.method==='POST'&&request.headers.get('origin')&&request.headers.get('origin')!==url.origin)return json({error:'Origem não permitida.'},403);
 if(action==='health'){try{const healthDb=sql();await healthDb`SELECT 1 AS connected`;return json({status:'ok',database:'connected',dataStoreFingerprint:dataStoreFingerprint(process.env.DATABASE_URL)});}catch{return json({status:'unavailable',database:'unavailable'},503);}}
 if(['original','original-values','finance-source','finance-original','data-backup'].includes(action))return json({error:'Este recurso foi removido.'},410);
 // Frente D (2026-12-08): o login voltou. As rotas de acesso (login,
 // sessão, senha, usuários, auditoria) passam por lib/access.js e exigem
 // o banco; sem ele, 503 como no health.
 if(action.startsWith('access-')){
  if(!process.env.DATABASE_URL)return json({error:'Banco de dados indisponível.'},503);
  const accessDb=sql(),session=await currentSession(accessDb,request.headers.get('cookie'));
  const result=await handleAccess(accessDb,action,request,session);
  return result||json({error:'Operação de acesso não encontrada.'},404);
 }
 if(action==='backup-cron'){if(request.method!=='GET')return json({error:'Método não permitido.'},405);if(!validCronSecret(request))return json({error:'Acesso reservado à rotina de backup.'},401);if(!process.env.DATABASE_URL)return json({error:'Banco de dados indisponível.'},503);const result=await runBackup(sql(),{mode:'daily',actor:{id:null,name:'Rotina automática'}});return json(result,result.ok?200:503);}
 // Ciclo fácil (Geane, 14/12/2026): página pública da paciente
 // (/assinar.html) — link individual com token + código de 6 dígitos,
 // sem login, só os documentos daquela sessão. É a única rota de dados
 // aberta; todo o resto continua exigindo sessão.
 if(action==='public-documents'||action==='public-documents-sign'){
  if(!process.env.DATABASE_URL)return json({error:'Banco de dados indisponível.'},503);
  return json(await publicDocumentRoute(sql(),action,request));
 }
 // Sem o cookie de sessão, nem se consulta o banco: visitante anônimo
 // recebe 401 em qualquer rota de dados, incluindo backup e exportações.
 if(!/(?:^|;\s*)geane_session=/.test(request.headers.get('cookie')||''))return json({error:'Entre com seu usuário e senha.',code:'SIGN_IN_REQUIRED'},401);
 if(!process.env.DATABASE_URL)return json({error:'Banco de dados indisponível.'},503);
 const db=sql();
 const session=await currentSession(db,request.headers.get('cookie'));
 // Frente C: IA analítica e dicionário. Antes da exigência genérica de
 // escrita para POST, para o perfil viewer (só leitura) também poder
 // perguntar — a rota exige leitura e registra a pergunta em auditoria.
 if(action.startsWith('analytics-')){const result=await analyticsRoute(db,action,request,session);return result?json(result):json({error:'Operação de análise não encontrada.'},404);}
 const exportActions=['csv','backup','data-backup','original','actions-csv'];assertPermission(session,exportActions.includes(action)?'export':action==='workflow-settings'?'settings':action.startsWith('recovery-')?'manage':request.method==='POST'?'write':'read');
 if(action==='procedure-pricing'){if(request.method!=='GET')return json({error:'Método não permitido.'},405);return json(await readClinicProcedurePricing(db));}
 if(action==='payment-settings'){if(request.method!=='GET')return json({error:'Método não permitido.'},405);return json(await readPaymentSettings(db));}
 if(action==='sync')return json({revision:await syncRevision(db),today:clinicToday(),session:workspacePayload(session)});
 if(action==='assignable-users')return json({users:await getAssignableUsers(db,session)});
 if(action.startsWith('finance-')){const result=await financeRoute(db,action,request,url,session);return result instanceof Response?result:json(result);}
 if(action.startsWith('campaign-')){const result=await campaignRoute(db,action,request,url,session);return result instanceof Response?result:json(result);}
 if(action==='patient-chart'||action.startsWith('patient-chart-')){const result=await patientChartRoute(db,action,request,url,session);return result instanceof Response?result:json(restrictClinicalData(result,session.user.role));}
 // Modelos de documentos (Configurações → Documentos, Geane 11/12/2026):
 // a rota nova vem ANTES do ramo do hotfix abaixo, porque ele casa
 // action.startsWith('document-') e engoliria document-templates/save.
 if(action==='document-templates'||action==='document-template-save'){const result=await documentTemplatesRoute(db,action,request,url,session);return result instanceof Response?result:json(result);}
 // Hotfix Documentos + EstetikSign (11/12/2026): as ações de documentos
 // (assinar, link remoto, assinatura física, termo aditivo, verificação
 // e modelos) vivem em patientChartRoute — o despachante não as conhecia
 // e todas caíam no 404 final. Mesmo tratamento da ficha: restringe os
 // dados clínicos conforme o papel da sessão.
 if(action.startsWith('patient-document-')||action.startsWith('document-')){const result=await patientChartRoute(db,action,request,url,session);return result instanceof Response?result:json(restrictClinicalData(result,session.user.role));}
 if(action==='relationship-ai')return json(await relationshipAiRoute(db,request));
 if(action.startsWith('clinic-'))return json(await clinicSettingsRoute(db,action,request,url,session));
 if(action.startsWith('agenda-')){const result=await agendaRoute(db,action,request,url,session);return result instanceof Response?result:json(result);}
 if(action.startsWith('relationship-'))return json(restrictClinicalData(await relationshipRoute(db,action,request,url,session),session.user.role));
 if(['workflow-message','update','workflow-stage'].includes(action)){const blocked=await legacyContactGuard(db,action,request,url);if(blocked)return json(blocked);}
 if(action.startsWith('operations-'))return json(await operationsRoute(db,action,request,session));
 if(action.startsWith('workflow-'))return json(await workflowRoute(db,action,request,url,session.actorId,session.actorName));
 if(action==='recovery-status'&&request.method==='GET')return json(await recoveryStatus(db));
 if(action==='recovery-run'&&request.method==='POST'){const result=await runBackup(db,{mode:'manual',actor:{id:session.actorId,name:session.actorName}});await recordAccessEvent(db,session,'data-export',{action:'recovery-run',ok:result.ok});return json(result,result.ok?200:503);}
 if(action==='recovery-verify'&&request.method==='POST'){const body=await request.json();return json(await validateStoredBackup(db,body.id,{dryRun:true}));}
 if(action==='recovery-upload'&&request.method==='POST'){const text=await request.text();if(text.length>4000000)fail('O arquivo ultrapassa o limite de conferência.',413);const body=JSON.parse(text);if(typeof body.base64!=='string'||!/^[A-Za-z0-9+/=]+$/.test(body.base64))fail('Selecione um arquivo de backup criptografado válido.');const bytes=Buffer.from(body.base64,'base64'),opened=decryptBackup(bytes),restore=await restoreDryRun(db,opened.snapshot);return json({valid:true,verification:opened.verification,restore});}
 if(action==='list'&&request.method==='GET'&&url.searchParams.get('compact')==='1'){/* Corte 21/12/2026: o front so le records id/person_id, workflow.today, session, revision e users; o payload legado (profiles/dashboard/queue, ~98%) nao e mais montado nem transferido. */const records=await db`SELECT id,person_id FROM geane_sheet.records ORDER BY created_at,id`;return json({transport:'compact-v2',records,sources:[],lists:[],workflow:{today:clinicToday()},revision:await syncRevision(db),session:workspacePayload(session),users:await getAssignableUsers(db,session)});}
 if(action==='list'&&request.method==='GET'){const state=await readWorkflow(db),payload=listPayload(state,HEADERS);payload.revision=await syncRevision(db);payload.session=workspacePayload(session);payload.users=await getAssignableUsers(db,session);await restrictLegacyDrafts(db,payload);return json(payload);}

 if(action==='history'&&request.method==='GET'){const id=url.searchParams.get('id');if(!id)fail('Escolha uma ficha para consultar o histórico.');if(!url.searchParams.has('limit'))return json(restrictClinicalData(await patientHistory(db,id),session.user.role));const limit=Math.max(1,Math.min(100,Math.floor(Number(url.searchParams.get('limit'))||30))),offset=Math.max(0,Math.floor(Number(url.searchParams.get('offset'))||0)),history=await patientHistory(db,id,{limit,offset}),[counts]=await db`WITH patient AS(SELECT person_id FROM geane_sheet.records WHERE id=${id}::uuid) SELECT((SELECT count(*) FROM geane_sheet.events e JOIN geane_sheet.records r ON r.id=e.record_id WHERE r.person_id=(SELECT person_id FROM patient))+(SELECT count(*) FROM geane_sheet.conversations WHERE person_id=(SELECT person_id FROM patient))+(SELECT count(*) FROM geane_sheet.workflow_events WHERE person_id=(SELECT person_id FROM patient) AND kind IN('decision','stage_changed','owner_changed','commercial_result_changed','review')))::int AS total`;return json(restrictClinicalData({items:history,total:counts.total,nextOffset:offset+limit<counts.total?offset+limit:null},session.user.role));}
 if(action==='create'&&request.method==='POST'){const created=await createPatient(db,await request.json(),session.actorId,session.actorName);await recordAccessEvent(db,session,'data-write',{action:'create',recordId:created?.id||null});return json(created,201);}
 if(action==='update'&&request.method==='POST'){const updated=await updatePatient(db,await request.json(),session.actorId,session.actorName);await recordAccessEvent(db,session,'data-write',{action:'update',recordId:updated?.id||null});return json(updated);}

 if(action==='backup'&&request.method==='GET'){const encrypted=createBackup(await captureSnapshot(db));await recordAccessEvent(db,session,'data-export',{action:'backup'});return download(encrypted.bytes,'clinica-geane-backup.json.enc','application/octet-stream');}

 if(['csv','actions-csv'].includes(action)&&request.method==='GET'){const state=await readWorkflow(db),{records:live,lists}=state,sourceId=url.searchParams.get('source')||'all',list=lists.find(l=>l.id===sourceId);const matches=r=>sourceId==='all'||sourceId==='manual'&&!r.source_id||(list?list.source_ids.includes(r.source_id):r.source_id===sourceId),listName=r=>lists.find(l=>l.source_ids.includes(r.source_id))?.name||'Adicionados no sistema';let rows;
 if(action==='actions-csv'){const seen=new Set(),matching=live.filter(r=>!r.archived&&r.patient_action&&matches(r)).filter(r=>{if(seen.has(r.person_id))return false;seen.add(r.person_id);return true;});rows=[['Paciente','Telefone','Listas','Etapa','Próxima ação','Data','Situação','Motivo','Retomar em'],...matching.map(r=>[r.cells[1],r.cells[2],r.person_lists.map(l=>l.name).join(' | '),r.pipeline_stage,r.patient_action.description,r.patient_action.on||'',r.patient_action.done?'Concluída':r.patient_action.state,r.patient_action.reason||'',r.patient_action.snoozed_until||''])];}
 else {const exportCells=r=>[r.pipeline_stage??r.cells[0],...r.cells.slice(1)];if(sourceId==='all')rows=[['Lista',...HEADERS,'Próxima ação','Data da próxima ação'],...live.map(r=>[listName(r),...exportCells(r),r.patient_action?.description||'',r.patient_action?.on||''])];else rows=[HEADERS,...live.filter(matches).map(exportCells)];}
 const unsafe=url.searchParams.get('raw')==='1';await recordAccessEvent(db,session,'data-export',{action,source:sourceId});return download(unsafe?csvText(rows.map(row=>row.map(displayClinicText))):safeCsvText(rows.map(row=>row.map(displayClinicText))),action==='actions-csv'?'clinica-geane-acoes.csv':'clinica-geane-atualizada.csv','text/csv; charset=utf-8');}
 return json({error:'Operação não encontrada.'},404);
 }catch(e){if(e.status)return json({error:e.message,...(e.publicCode?{code:e.publicCode}:{})},e.status);if(e instanceof SyntaxError)return json({error:'Solicitação inválida. Confira os dados enviados.'},400);if(e.code==='40001')return json({error:'Os dados mudaram em outra janela. Atualize antes de salvar.'},409);if(e.code==='23514')return json({error:'O banco recusou este tipo de registro da ficha. Aplique a migração database/06-documentos-e-ficha-kinds.sql e tente de novo.'},500);if(['22023','P0002','42501','23505'].includes(e.code))return json({error:e.code==='23505'?'Já existe um registro com estes dados.':e.message},e.code==='P0002'?404:e.code==='42501'?403:400);console.error('clinic_api_error',{action,type:e.name,code:e.code||'unknown'});return json({error:'Não foi possível concluir. Os dados preenchidos continuam nesta janela.'},500);}}};
