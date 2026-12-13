// Importador de documentos migrados (Agenda HOF e Clinicorp).
//
// O padrão é SIMULAÇÃO (dry-run): nada é gravado. O plano separa o que
// está pronto, duplicados e exceções, sem expor o conteúdo dos arquivos
// no relatório. A gravação só acontece quando executeMigratedDocumentImport
// recebe dryRun:false e uma função apply aprovada pelo chamador.
//
// O arquivo original é preservado byte a byte: a validação calcula o
// SHA-256 e mantém o base64 exatamente como recebido. Nunca recomprimir,
// converter ou reescrever um PDF assinado — isso quebraria o hash da
// assinatura de origem.
import {createHash} from 'node:crypto';
import {
  CHART_DOCUMENT_TOTAL_LIMIT,
  CHART_HISTORICAL_DOCUMENT_TOTAL_LIMIT,
  validateChartData,
} from './patient-chart.js';
import {
  historicalDocumentCategoryLabel,
  historicalDocumentDedupKeys,
  historicalSourceSystemLabel,
  isHistoricalDocumentData,
} from './patient-chart-documents.js';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);

// UUID determinístico a partir da chave de deduplicação: repetir a mesma
// importação gera o mesmo id/requestId, então a gravação é idempotente.
export function migratedDocumentIdentity(key){
  const hex=createHash('sha256').update(String(key)).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

function entryData(row){return row?.data||row||{};}
function entryPersonId(row){return row?.person_id||row?.personId||entryData(row).personId||'';}

function summarize(rows){
  const bySource={},byCategory={};
  let bytes=0;
  for(const row of rows){
    const data=entryData(row);
    bytes+=Number(data.size||0);
    if(data.sourceSystem)bySource[data.sourceSystem]=(bySource[data.sourceSystem]||0)+1;
    if(data.category)byCategory[data.category]=(byCategory[data.category]||0)+1;
  }
  return {count:rows.length,bytes,bySource,byCategory};
}

export function planMigratedDocumentImport({items=[],existingEntries=[],today}={}){
  const ready=[],duplicates=[],exceptions=[];
  const seen=new Map(); // dedupKey -> {origin:'existing'|'batch',sha256,sourceDocumentId}
  const totals=new Map(); // personId -> {regular,historical}

  const addTotal=(personId,data)=>{
    const current=totals.get(personId)||{regular:0,historical:0};
    if(isHistoricalDocumentData(data))current.historical+=Number(data.size||0);
    else current.regular+=Number(data.size||0);
    totals.set(personId,current);
  };

  for(const row of existingEntries||[]){
    if(row?.kind&&row.kind!=='document')continue;
    if(row?.archived)continue;
    const personId=entryPersonId(row),data=entryData(row);
    if(personId)addTotal(personId,data);
    if(!isHistoricalDocumentData(data)&&!data.sha256)continue;
    const keys=historicalDocumentDedupKeys(
      isHistoricalDocumentData(data)?data:{...data,historicalOnly:true,sourceSystem:data.sourceSystem||'agenda-hof'},
      {personId},
    );
    // Anexo comum também bloqueia o mesmo conteúdo de entrar de novo.
    if(data.sha256&&personId)keys.push(personId+':content-sha256:'+String(data.sha256).toLowerCase());
    for(const key of keys){
      if(!seen.has(key))seen.set(key,{origin:'existing',id:row.id||null,sha256:data.sha256||null,sourceDocumentId:data.sourceDocumentId||null});
    }
  }

  (items||[]).forEach((item,index)=>{
    const label=item?.title||item?.filename||`item ${index+1}`;
    const failItem=reason=>exceptions.push({index,label,personId:item?.personId||null,reason});
    if(!own(item)){failItem('Item do manifesto inválido.');return;}
    if(!uuid(item.personId)){failItem('Paciente de destino não identificada no EstetikHub; conferir o cruzamento antes de importar.');return;}

    let data;
    try{
      data=validateChartData('document',{
        filename:item.filename,
        mime:item.mime||'application/pdf',
        base64:item.base64,
        title:item.title||`${historicalDocumentCategoryLabel(item.category)} — ${historicalSourceSystemLabel(item.sourceSystem)}`,
        notes:item.notes||'',
        category:item.category,
        originalDocumentOn:item.originalDocumentOn||item.originalCreatedOn,
        originalSignedOn:item.originalSignedOn,
        originalSignedAt:item.originalSignedAt,
        signatureStatus:item.signatureStatus,
        signatureMethod:item.signatureMethod,
        sourceSystem:item.sourceSystem,
        sourcePatientId:item.sourcePatientId,
        sourceDocumentId:item.sourceDocumentId,
        sourceHash:item.sourceHash,
        migratedOn:item.migratedOn||today,
        historicalOnly:true,
        countsForAnnualCycle:false,
        procedureKeys:item.procedureKeys,
      },{today,allowHistoricalDocument:true});
    }catch(error){
      failItem(error.message);
      return;
    }

    if(item.expectedSha256&&String(item.expectedSha256).toLowerCase()!==data.sha256){
      failItem('SHA-256 do arquivo não confere com o manifesto; não importar sem conferir a origem.');
      return;
    }

    const keys=historicalDocumentDedupKeys(data,{personId:item.personId});
    const conflicts=keys.map(key=>({key,found:seen.get(key)})).filter(row=>row.found);
    if(conflicts.length){
      const sourceIdConflict=conflicts.find(row=>row.key.includes(':source-id:')&&row.found.sha256&&row.found.sha256!==data.sha256);
      if(sourceIdConflict){
        failItem('Mesmo ID de origem já importado com conteúdo diferente; conferir manualmente antes de substituir qualquer histórico.');
        return;
      }
      duplicates.push({
        index,label,personId:item.personId,
        reason:conflicts.some(row=>row.key.includes(':source-id:'))
          ?'Já importado com o mesmo ID de origem.'
          :conflicts.some(row=>row.key.includes(':source-hash:'))
            ?'Já importado com o mesmo hash de origem.'
            :'Mesmo arquivo já está na ficha (SHA-256 igual).',
        existingId:conflicts[0].found.id||null,
        sha256:data.sha256,
      });
      return;
    }

    const current=totals.get(item.personId)||{regular:0,historical:0};
    if(current.historical+data.size>CHART_HISTORICAL_DOCUMENT_TOTAL_LIMIT){
      failItem('Histórico migrado da paciente passaria do limite total de 100 MB; revisar exceções antes de importar.');
      return;
    }
    if(current.regular>CHART_DOCUMENT_TOTAL_LIMIT){
      failItem('Anexos comuns da paciente já passam do limite total de 20 MB; conferir a ficha antes de importar.');
      return;
    }

    const identityKey=keys[0]||`${item.personId}:content-sha256:${data.sha256}`;
    const payload={
      personId:item.personId,
      id:migratedDocumentIdentity('migrated-document:'+identityKey),
      version:0,
      kind:'document',
      data,
      requestId:migratedDocumentIdentity('migrated-document-request:'+identityKey),
    };
    ready.push({index,label,personId:item.personId,payload});
    addTotal(item.personId,data);
    for(const key of keys)seen.set(key,{origin:'batch',id:payload.id,sha256:data.sha256,sourceDocumentId:data.sourceDocumentId||null});
  });

  const report={
    dryRun:true,
    ready:summarize(ready.map(row=>row.payload)),
    duplicates:{count:duplicates.length,items:duplicates},
    exceptions:{count:exceptions.length,items:exceptions},
    // Relatório nunca carrega base64/conteúdo do arquivo.
    readyItems:ready.map(row=>({
      index:row.index,label:row.label,personId:row.personId,id:row.payload.id,
      category:row.payload.data.category,sourceSystem:row.payload.data.sourceSystem,
      signatureStatus:row.payload.data.signatureStatus,
      originalSignedOn:row.payload.data.originalSignedOn||null,
      migratedOn:row.payload.data.migratedOn,
      filename:row.payload.data.filename,size:row.payload.data.size,sha256:row.payload.data.sha256,
    })),
  };
  return {ready,duplicates,exceptions,report};
}

export async function executeMigratedDocumentImport(plan,{dryRun=true,apply}={}){
  if(dryRun)return {...plan.report,dryRun:true,applied:0,failed:[]};
  if(typeof apply!=='function')throw Error('Importação real exige a função de gravação aprovada.');
  const applied=[],failed=[];
  for(const row of plan.ready){
    try{
      const result=await apply(row.payload);
      applied.push({index:row.index,id:row.payload.id,result:result?.result||result||null});
    }catch(error){
      failed.push({index:row.index,label:row.label,reason:error.message});
    }
  }
  return {...plan.report,dryRun:false,applied:applied.length,appliedItems:applied,failed};
}
