(function(){
 'use strict';
 // The original text stays unchanged in the editor and database.
 const importMarker=/^\s*\[(?:planilha\s+atualizada|dados\s+da\s+planilha|atualizada)\b[^\]\r\n]*;\s*ref\s+[a-z0-9]+\]\s*$/i;
 const dateAtStart=/^(\d{2})\/(\d{2})\/(\d{4})\s+[–—-]\s*/;
 function split(value){
  const units=[];let item=null;
  function flush(){if(item){const text=item.lines.join('\n').trim();if(text)units.push({date:item.date,text,index:units.length});}item=null;}
  for(const line of String(value??'').replace(/\r\n?/g,'\n').split('\n')){
   if(importMarker.test(line)){flush();continue;}
   const m=line.match(dateAtStart);
   if(m){flush();const date=m[3]+'-'+m[2]+'-'+m[1];item={date,lines:[line.slice(m[0].length)]};continue;}
   if(!item){if(line.trim())item={date:null,lines:[line]};continue;}
   if(!line.trim()&&!item.date){flush();continue;}
   item.lines.push(line);
  }
  flush();
  return units.sort((a,b)=>a.date&&b.date?b.date.localeCompare(a.date)||b.index-a.index:a.date?-1:b.date?1:a.index-b.index);
 }
 function render(value,esc){
  const list=split(value);
  if(!list.length)return '<p class="rel-muted">Nenhuma anotação registrada.</p>';
  const firstDated=list.findIndex(row=>row.date);
  return '<ol class="rel-note-cards">'+list.map((row,i)=>{
   const date=row.date?'<time datetime="'+esc(row.date)+'">'+esc(row.date.split('-').reverse().join('/'))+'</time>':'<span>Sem data registrada</span>';
   return '<li class="rel-note-card'+(i===firstDated?' rel-note-recent':'')+'"><div class="rel-note-meta">'+date+(i===firstDated?'<strong>Mais recente</strong>':'')+'</div><p class="rel-preserved-notes">'+esc(row.text)+'</p></li>';
  }).join('')+'</ol>';
 }
 globalThis.GeanePatientNotes={split,render};
})();
