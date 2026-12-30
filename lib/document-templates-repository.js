// Modelos de documentos da clínica (§05, Geane 11/12/2026): moram em
// Configurações → Documentos e são lidos pela aba Documentos da paciente
// pelos mesmos registros, sem duplicidade. Alterar um modelo nunca muda
// um documento já emitido ou assinado — o emitido guarda templateId +
// templateVersion + o corpo congelado.
//
// Armazenamento (sem migração nova): reutiliza a tabela
// geane_sheet.clinic_catalog com o prefixo de id "doc-template-". A
// função apply_clinic_catalog já dá versionamento (concorrência otimista),
// idempotência por requestId e histórico de eventos — o mesmo contrato do
// catálogo de procedimentos. A leitura do catálogo
// (lib/clinic-settings-repository.js) ignora as linhas com esse prefixo,
// para os modelos nunca aparecerem como itens do catálogo.
// Se um dia os modelos precisarem de tabela própria, a migração é só
// mover estas linhas para a tabela nova — o contrato (read/save/route)
// não muda.
import {createHash,randomUUID} from 'node:crypto';
import '../public/documents-lib.js';

const {validateDocumentTemplate,defaultDocumentTemplates,markImageTermBody} = globalThis.GeaneDocumentsLib;

export const DOCUMENT_TEMPLATE_ROW_PREFIX='doc-template-';
export const DOCUMENT_TEMPLATE_SAVE_LIMIT=300000;
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const rowId=templateId=>DOCUMENT_TEMPLATE_ROW_PREFIX+templateId;
const validTemplateId=value=>typeof value==='string'&&value.length>0&&(uuid(value)||/^tpl-[a-z0-9-]+$/.test(value));

export async function readDocumentTemplates(db){
 const saved=await db`SELECT id,version,data FROM geane_sheet.clinic_catalog WHERE id LIKE ${DOCUMENT_TEMPLATE_ROW_PREFIX+'%'}`;
 const builtins=defaultDocumentTemplates();
 // A versão é a da linha salva (0 quando o modelo padrão ainda não foi
 // editado): é ela que a interface envia na próxima gravação, como no
 // catálogo de preços, para a concorrência otimista funcionar.
 const byId=new Map(builtins.map(row=>[row.id,{...row,version:0,standard:true}]));
 for(const row of saved||[]){
  const templateId=String(row.id||'').slice(DOCUMENT_TEMPLATE_ROW_PREFIX.length);
  if(!templateId)continue;
  // Linha salva inválida não derruba a biblioteca inteira: o modelo
  // padrão continua valendo e a linha é ignorada até ser corrigida.
  let data;try{data=validateDocumentTemplate(row.data||{});}catch{continue;}
  // Perguntas de alerta clínico (Geane, 14/12/2026 — lista completa
  // aprovada) entram também no modelo geral já editado por ela, sem
  // tocar no resto do modelo, antes das Observações.
  if(templateId==='tpl-anamnesis-geral'){
   const builtin=builtins.find(row=>row.id===templateId);
   const alertIds=['alergia-abelha','alergia-abelha-reacao','alergia-anestesico','alergia-componente','doenca-neuromuscular','aminoglicosideo','anticoagulante','anticoagulante-qual','coagulacao','roacutan','roacutan-parou','pmma-silicone','pmma-onde','herpes-crises','herpes-crise-hoje','infeccao-area','dentario-recente','dentario-data','trombose','varizes','disfagia-tireoide','cancer-tratamento','autoimune-atividade','cirurgia-programada','gestante','amamentando','planeja-engravidar','finasterida','pele-bronzeada','diabetes-descompensado','vacina','vacina-data','vacina-qual'];
   const missing=(builtin?.questions||[]).filter(question=>alertIds.includes(question.id)&&!(data.questions||[]).some(row=>row.id===question.id));
   if(missing.length){
    const questions=[...(data.questions||[])];
    const at=questions.findIndex(row=>row.id==='observacoes');
    if(at>=0)questions.splice(at,0,...missing);else questions.push(...missing);
    data={...data,questions};
   }
  }
  // Retorno ≠ sessão (Geane, 17/12/2026): entra também nos TCLEs já
  // editados/salvos, sem tocar no resto do modelo.
  if(data.category==='consent'&&typeof data.body==='string'&&!data.body.includes('Retorno é diferente de sessão')){
   const clause='Retorno é diferente de sessão: o retorno é uma avaliação de acompanhamento, sem custo, para verificar a evolução do procedimento já realizado, e não é uma nova sessão do tratamento. Por não ter valor próprio nem consumir sessão contratada, o retorno não gera reembolso, crédito, abatimento ou conversão em sessão caso não seja realizado.';
   const body=data.body.includes('Cancelamento e reembolso')?data.body.replace('Cancelamento e reembolso',clause+'\n\nCancelamento e reembolso'):data.body+'\n\n'+clause;
   data={...data,body};
  }
  // Contrato consolidado (Geane, 29/12/2026): o texto novo substitui o
  // contrato existente também quando há modelo salvo/editado no banco
  // — sem isso a geração continuaria usando o contrato antigo. Vale
  // só para o modelo padrão do contrato; documentos já emitidos ou
  // assinados guardam o corpo congelado e não mudam.
  if(templateId==='tpl-contract'){
   const builtin=builtins.find(row=>row.id===templateId);
   // Quadro-resumo simples (Geane, 30/12/2026): modelo salvo com
   // instrução entre parênteses/linha ____ no quadro também recebe
   // o texto novo; a cliente vê o quadro pronto, sem instrução.
   // Contratante completa (30/12 16:43): modelo salvo do quadro
   // simples sem nascimento/telefone/e-mail/endereço da paciente
   // também recebe o texto novo.
   if(builtin&&(!String(data.body||'').includes('QUADRO-RESUMO DA CONTRATAÇÃO')||String(data.body||'').includes('(informar data de término)')||String(data.body||'').includes('(se houver):')||(String(data.body||'').includes('Paciente: {{name}}')&&!String(data.body||'').includes('Data de nascimento: {{birthDate}}')))){
    data={...data,name:builtin.name,description:builtin.description,body:builtin.body,clauses:[],active:true};
   }
  }
  // Termo de imagem (Geane, 17/12/2026): clínico obrigatório e
  // divulgação como pergunta Sim/Não também no modelo já editado/salvo.
  if(data.category==='image-authorization'&&typeof data.body==='string'){
   data={...data,body:markImageTermBody(data.body,{},'until-revoked')};
  }
  byId.set(templateId,{...data,id:templateId,version:row.version||1,standard:builtins.some(builtin=>builtin.id===templateId)});
 }
 return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}

export function validateDocumentTemplateRequest(body){
 if(!body||!uuid(body.requestId)||!Number.isInteger(body.version)||body.version<0)fail('Atualize os modelos antes de salvar.');
 if(body.id!==undefined&&body.id!==null&&!validTemplateId(body.id))fail('Confira o modelo.');
 if(body.id&&/^tpl-/.test(body.id)&&!defaultDocumentTemplates().some(row=>row.id===body.id))fail('Este id de modelo é reservado aos modelos padrão.');
 return {id:body.id||null,data:validateDocumentTemplate(body.data)};
}

export async function saveDocumentTemplate(db,body,actor={}){
 const {id,data}=validateDocumentTemplateRequest(body);
 const templateId=id||randomUUID();
 // A concorrência otimista e a idempotência por requestId ficam com a
 // função apply_clinic_catalog (ela confere o requestId antes da versão,
 // então um reenvio devolve o resultado original sem duplicar).
 const fingerprint=createHash('sha256').update(JSON.stringify(stable({id:templateId,version:body.version,data}))).digest('hex');
 const payload={id:rowId(templateId),version:body.version,requestId:body.requestId,data,fingerprint,eventId:randomUUID(),actorName:actor.actorName||'Equipe'};
 let row;
 try{
  [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
 }catch(error){
  // A função do banco também confere a versão (erro 40001): aqui vira 409
  // com a mensagem que a interface já mostra no conflito de versão.
  if(error?.code==='40001')fail('Os dados mudaram em outra janela. Atualize antes de salvar.',409);
  throw error;
 }
 return {ok:true,result:row.result,templates:await readDocumentTemplates(db)};
}

export async function documentTemplatesRoute(db,action,request,url,actor={}){
 if(action==='document-templates'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {templates:await readDocumentTemplates(db)};
 }
 if(action!=='document-template-save')fail('Modelo não encontrado.',404);
 if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();
 if(raw.length>DOCUMENT_TEMPLATE_SAVE_LIMIT)fail('O modelo excede o limite permitido.',413);
 let body;try{body=JSON.parse(raw);}catch{fail('Solicitação de modelo inválida.');}
 return saveDocumentTemplate(db,body,actor);
}
