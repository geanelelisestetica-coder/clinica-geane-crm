/** Public presentation only. Stored clinical facts and recovery snapshots stay intact.
 * M11 — a reescrita por regex NÃO é silenciosa: quando o texto exibido muda,
 * displayClinicText registra em console.info quais regras atuaram e o tamanho
 * antes/depois. O log só acontece quando há mudança real; textos sem nenhuma
 * menção de origem (planilha/Excel/CSV/importado) voltam intactos e sem log.
 * As regras abaixo só mascaram a PROVENIÊNCIA (de onde o dado veio); fatos
 * clínicos, valores, datas e identificadores passam sem alteração. */
const REWRITE_GATE=/(?:planilh|\bexcel\b|\bcsv\b|\bxlsx?\b|importad[oa]|importa[çc][aã]o|arquivo\s+(?:financeiro\s+)?original|(?:dados|valores)\s+originais)/iu;
/* Linhas inteiras removidas: a linha só contém a anotação de proveniência. */
const DROP_LINE=[
 ['provenance-bracket',/^\s*\[(?:Dados\s+(?:da|de)\s+planilha|Importa[çc][aã]o)[^\]]*\]\s*$/iu],
 ['imported-line',/^\s*Importad[oa]\s+(?:da|de|do)\s+(?:planilha|arquivo|excel|csv)(?:\s+(?:atualizad[oa]|original|enviad[oa]))?(?:\s*\([^)]*\))?\s*\.?\s*$/iu],
];
/* Reescritas dentro da linha, NA ORDEM ORIGINAL — a ordem importa porque uma
   regra pode criar ou remover o texto que a seguinte procura (ex.: remover o
   prefixo "Importado da planilha…" antes de trocar "importado" por
   "cadastrado" no restante da frase). */
const REWRITE_STEPS=[
 /* Começo de frase "Importado da planilha (…)." some; o resto da frase fica. */
 ['drop-imported-prefix',/^\s*Importad[oa]\s+(?:da|de|do)\s+(?:planilha|arquivo|excel|csv)(?:\s+(?:atualizad[oa]|original|enviad[oa]))?(?:\s*\([^)]*\))?\s*[.;—–-]*\s*/iu,''],
 /* "[Dados da planilha — …]" ou "[Importação …]" no meio do texto some. */
 ['drop-provenance-bracket',/\[(?:Dados\s+(?:da|de)\s+planilha|Importa[çc][aã]o)[^\]]*\]/giu,''],
 /* "(… planilha 1 …)" / "(… arquivo Excel original …)" entre parênteses some. */
 ['drop-provenance-parens',/\([^)]*(?:planilha\s*\d*|arquivo\s+(?:excel|csv|original)|excel\s+original)[^)]*\)/giu,''],
 /* "conforme a planilha" / "registrado na planilha" vira "conforme o cadastro". */
 ['source-to-cadastro',/(?:conforme|segundo|informad[oa]\s+(?:na|pela)|registrad[oa]\s+na)\s+(?:planilha|excel|csv)(?:\s+original)?/giu,'conforme o cadastro'],
 /* "planilha 2, linha 5" solta some (a referência de origem, não o fato). */
 ['drop-planilha-mention',/\bplanilha\s*\d*\b(?:\s*[,;—–-]\s*linha\s*\d+)?/giu,''],
 /* "do Excel" / "da planilha" / "no CSV original" vira "do cadastro". */
 ['file-to-cadastro',/\b(?:do|da|no|na|de)\s+(?:arquivo\s+)?(?:excel|csv|xlsx?)(?:\s+original)?\b/giu,'do cadastro'],
 /* "Excel original" / "CSV enviado" solto vira "cadastro". */
 ['format-to-cadastro',/\b(?:excel|csv|xlsx?)\s*(?:original|enviado|importado)?\b/giu,'cadastro'],
 /* "importado/importada" vira "cadastrado/cadastrada" (preserva o gênero). */
 ['imported-to-registered',/\bimportad([oa])\b/giu,'cadastrad$1'],
 /* "importação" vira "cadastro anterior". */
 ['import-to-prior-record',/\bimporta[çc][aã]o\b/giu,'cadastro anterior'],
 /* "arquivo original" / "arquivo financeiro original" vira "arquivo de dados". */
 ['original-file-to-data-file',/\barquivo\s+(?:financeiro\s+)?original\b/giu,'arquivo de dados'],
 /* "dados/valores originais" vira "dados registrados". */
 ['original-data-to-recorded',/\b(?:dados|valores)\s+originais\b/giu,'dados registrados'],
];
function applyLineSteps(line,applied){
 let out=line;
 for(const [name,pattern,replacement] of REWRITE_STEPS){
  const next=out.replace(pattern,replacement);
  if(next!==out){applied.add(name);out=next;}
 }
 const collapsed=out.replace(/[ \t]{2,}/g,' ').trimEnd();
 if(collapsed!==out)applied.add('collapse-spaces');
 return collapsed;
}
export function displayClinicText(value){
 if(typeof value!=='string'||!REWRITE_GATE.test(value))return value;
 const applied=new Set();
 const joined=value.split(/\r?\n/).filter(line=>{
  for(const [name,pattern] of DROP_LINE)if(pattern.test(line)){applied.add(name);return false;}
  return true;
 }).map(line=>applyLineSteps(line,applied)).join('\n');
 const collapsed=joined.replace(/\n{3,}/g,'\n\n');
 if(collapsed!==joined)applied.add('collapse-blank-lines');
 const rewritten=collapsed.trim();
 if(rewritten!==collapsed)applied.add('trim');
 if(rewritten!==value)console.info('display-content rewrite',{rules:[...applied],before:value.length,after:rewritten.length});
 return rewritten;
}
const visibleFields=new Set(['cells','original_cells','notes','note','name','full_name','title','description','reason','evidence','text','message','currentMessage','label','error','interest','procedure','procedure_name','groupName','patient_name','patient','actor_name','actorName','filename','sheet_name','source_sheet','sourceName','source_name','next_action','response_notes','body','context','closing','greeting','suppression_reason','blockedReason']);
const hiddenProvenance=new Set(['original_cells','source_sheet','source_row','sourceSheet','sourceRow','source_filename','sourceFilename','imported_at']);
export function displayClinicPayload(value,key=''){
 // Otimização 19/12/2026: devolve a mesma referência quando nada muda
 // (antes reconstruía todos os objetos/arrays do payload a cada resposta).
 if(typeof value==='string')return visibleFields.has(key)?displayClinicText(value):value;
 if(Array.isArray(value)){
  let changed=false;const out=value.map(item=>{const next=displayClinicPayload(item,key);if(next!==item)changed=true;return next;});
  return changed?out:value;
 }
 if(value&&typeof value==='object'){
  let changed=false;const out={};
  for(const [name,item] of Object.entries(value)){
   if(hiddenProvenance.has(name)){changed=true;continue;}
   const next=displayClinicPayload(item,name);if(next!==item)changed=true;out[name]=next;
  }
  return changed?out:value;
 }
 return value;
}
