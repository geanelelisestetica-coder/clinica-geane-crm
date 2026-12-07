/** Public presentation only. Stored clinical facts and recovery snapshots stay intact. */
export function displayClinicText(value){
 if(typeof value!=='string'||!/(?:planilh|\bexcel\b|\bcsv\b|\bxlsx?\b|importad[oa]|importa[çc][aã]o|arquivo\s+(?:financeiro\s+)?original|(?:dados|valores)\s+originais)/iu.test(value))return value;
 return value.split(/\r?\n/).filter(line=>!/^\s*\[(?:Dados\s+(?:da|de)\s+planilha|Importa[çc][aã]o)[^\]]*\]\s*$/iu.test(line)&&!/^\s*Importad[oa]\s+(?:da|de|do)\s+(?:planilha|arquivo|excel|csv)(?:\s+(?:atualizad[oa]|original|enviad[oa]))?(?:\s*\([^)]*\))?\s*\.?\s*$/iu.test(line)).map(line=>line
  .replace(/^\s*Importad[oa]\s+(?:da|de|do)\s+(?:planilha|arquivo|excel|csv)(?:\s+(?:atualizad[oa]|original|enviad[oa]))?(?:\s*\([^)]*\))?\s*[.;—–-]*\s*/iu,'')
  .replace(/\[(?:Dados\s+(?:da|de)\s+planilha|Importa[çc][aã]o)[^\]]*\]/giu,'')
  .replace(/\([^)]*(?:planilha\s*\d*|arquivo\s+(?:excel|csv|original)|excel\s+original)[^)]*\)/giu,'')
  .replace(/(?:conforme|segundo|informad[oa]\s+(?:na|pela)|registrad[oa]\s+na)\s+(?:planilha|excel|csv)(?:\s+original)?/giu,'conforme o cadastro')
  .replace(/\bplanilha\s*\d*\b(?:\s*[,;—–-]\s*linha\s*\d+)?/giu,'')
  .replace(/\b(?:do|da|no|na|de)\s+(?:arquivo\s+)?(?:excel|csv|xlsx?)(?:\s+original)?\b/giu,'do cadastro')
  .replace(/\b(?:excel|csv|xlsx?)\s*(?:original|enviado|importado)?\b/giu,'cadastro')
  .replace(/\bimportad([oa])\b/giu,'cadastrad$1')
  .replace(/\bimporta[çc][aã]o\b/giu,'cadastro anterior')
  .replace(/\barquivo\s+(?:financeiro\s+)?original\b/giu,'arquivo de dados')
  .replace(/\b(?:dados|valores)\s+originais\b/giu,'dados registrados')
  .replace(/[ \t]{2,}/g,' ').trimEnd()).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
const visibleFields=new Set(['cells','original_cells','notes','note','name','full_name','title','description','reason','evidence','text','message','currentMessage','label','error','interest','procedure','procedure_name','groupName','patient_name','patient','actor_name','actorName','filename','sheet_name','source_sheet','sourceName','source_name','next_action','response_notes','body','context','closing','greeting','suppression_reason','blockedReason']);
const hiddenProvenance=new Set(['original_cells','source_sheet','source_row','sourceSheet','sourceRow','source_filename','sourceFilename','imported_at']);
export function displayClinicPayload(value,key=''){
 if(typeof value==='string')return visibleFields.has(key)?displayClinicText(value):value;
 if(Array.isArray(value))return value.map(item=>displayClinicPayload(item,key));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([name])=>!hiddenProvenance.has(name)).map(([name,item])=>[name,displayClinicPayload(item,name)]));
 return value;
}
