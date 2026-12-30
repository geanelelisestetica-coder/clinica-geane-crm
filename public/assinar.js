/* Página pública da paciente — ciclo fácil de documentos (Geane,
 * 14/12/2026). Link individual enviado no WhatsApp: preencher a
 * anamnese ou ler e assinar contrato/TCLE/termo de imagem, sem login.
 * Concluir exige código de 6 dígitos + aceite de cada documento +
 * selfie tirada no momento + assinatura desenhada. A selfie é a prova
 * de quem assinou: fica guardada no documento, só a clínica vê. */
(function(){
'use strict';
const app=document.getElementById('pub-app');
const token=new URLSearchParams(location.search).get('t')||'';
const stripPlaceLine=text=>String(text||'').split('\n').filter(line=>!/^\s*(?:local\s+e\s+data|local|data)\s*:\s*_{3,}.*$/i.test(line)&&!/^\s*[^,\n]{0,60}?\/[A-Z]{2},?\s*_{2,}\s+de\s+_{3,}\s+de\s+_{2,}\.?\s*$/i.test(line)).join('\n').replace(/\n{3,}/g,'\n\n');
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
async function api(action,body){
 const response=await fetch('/api/data?action='+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||'Não foi possível concluir. Tente de novo ou fale com a clínica.');
 return data;
}
function fail(message){app.innerHTML='<div class="pub-card"><h1>Ops…</h1><p class="pub-error" role="alert">'+esc(message)+'</p><p class="pub-muted">Se o link expirou ou já foi usado, peça um novo para a clínica no WhatsApp (31) 99312-6906.</p></div>';}
function questionField(question,index){
 const name='q-'+esc(question.id);
 const head='<span class="pub-q-head"><span class="pub-q-num" aria-hidden="true">'+(index+1)+'</span><span class="pub-q-label">'+esc(question.text)+(question.required?' <span class="pub-q-req" aria-hidden="true">*</span>':'')+'</span></span>';
 const pills=(options,type)=>'<span class="pub-pills">'+options.map(option=>'<label class="pub-pill"><input type="'+type+'" name="'+name+'" value="'+esc(option)+'"><span>'+esc(option)+'</span></label>').join('')+'</span>';
 let control;
 if(question.type==='yes-no')control=pills(['Sim','Não'],'radio');
 else if(question.type==='choice')control=(question.options||[]).length<=8?pills(question.options||[],'radio'):'<select name="'+name+'"><option value="">Escolha…</option>'+(question.options||[]).map(option=>'<option value="'+esc(option)+'">'+esc(option)+'</option>').join('')+'</select>';
 else if(question.type==='multi')control=pills(question.options||[],'checkbox');
 else if(question.type==='number')control='<input type="number" step="any" name="'+name+'">';
 else if(question.type==='date')control='<input type="date" name="'+name+'">';
 else control='<textarea rows="2" name="'+name+'" placeholder="Escreva aqui…"></textarea>';
 return '<div class="pub-q" data-question="'+esc(question.id)+'">'+head+control+'</div>';
}
function questionValue(form,question){
 const input=form.elements['q-'+question.id];
 if(!input)return question.type==='multi'?[]:'';
 if(question.type==='multi'){const boxes=input.length!==undefined&&!input.tagName?[...input]:[input];return boxes.filter(box=>box.checked).map(box=>box.value);}
 return input.value??'';
}
async function start(){
 if(!token)return fail('Este link está incompleto. Peça um novo link à clínica.');
 let data;
 try{data=await api('public-documents',{token});}
 catch(error){return fail(error.message);}
 const docs=data.documents||[];
 if(!docs.length)return fail('Não há documentos aguardando neste link.');
 const firstName=String(data.patientName||'').trim().split(/\s+/)[0]||'';
 const isAnamnesis=data.purpose==='anamnesis';
 const intro=isAnamnesis
  ?'<h1>'+(firstName?'Olá, '+esc(firstName)+'!':'Olá!')+'</h1><p class="pub-muted">Preencha sua anamnese com calma — são as perguntas de saúde que a Dra. Geane confere antes do atendimento. No fim, assine com o dedo na tela. Vale por 1 ano.</p>'
  :'<h1>'+(firstName?'Olá, '+esc(firstName)+'!':'Olá!')+'</h1><p class="pub-muted">A clínica preparou '+(docs.length===1?'este documento':'estes '+docs.length+' documentos')+' para você ler e assinar. Leia cada um, marque o aceite e assine no fim.</p>';
 const docCards=docs.map(doc=>{
  let inner='<h2>'+esc(doc.title)+'</h2>';
  if(doc.questions){
   inner+='<div class="pub-progress" role="status"><span data-progress-bar></span></div><p class="pub-muted" data-progress-text></p><div class="pub-questions">'+doc.questions.map(questionField).join('')+'</div>';
  }else{
   inner+='<div class="pub-body">'+esc(stripPlaceLine(doc.body))+'</div>';
   if((doc.clauses||[]).length)inner+='<div class="pub-body pub-body-clauses">'+doc.clauses.map(clause=>esc(clause.title)+'\n'+esc(stripPlaceLine(clause.text))).join('\n\n')+'</div>';
   if(doc.imagePurposes){
    inner+='<p class="pub-purposes-title"><strong>Uso clínico obrigatório e perguntas de divulgação</strong></p>'
     +doc.imagePurposes.map(purpose=>purpose.id==='clinical'||purpose.mandatory
       ?'<p class="pub-purpose"><span><strong>'+esc(purpose.label)+' — obrigatório:</strong> fotos e vídeos para acompanhar a evolução do tratamento, sem divulgação. Faz parte do atendimento e do prontuário, como respaldo clínico, e não depende de assinalar.</span></p>'
       :'<div class="pub-q"><span class="pub-q-label">'+esc(purpose.question||('Você autoriza: '+purpose.label+'?'))+' <span class="pub-q-req" aria-hidden="true">*</span></span><span class="pub-pills"><label class="pub-pill"><input type="radio" name="purpose-'+esc(purpose.id)+'" value="granted" '+(purpose.state==='granted'?'checked':'')+'><span>Sim</span></label><label class="pub-pill"><input type="radio" name="purpose-'+esc(purpose.id)+'" value="refused" '+(purpose.state==='refused'?'checked':'')+'><span>Não</span></label></span></div>').join('')
     +'<p class="pub-muted">Responder Não a qualquer destino de divulgação não muda seu atendimento. Prazo da divulgação: '+esc(doc.imageTerm||'até revogação')+', contado da assinatura. Você pode revogar depois, para usos futuros de divulgação.</p>';
   }
  }
  inner+='<label class="pub-accept"><input type="checkbox" name="accept-'+esc(doc.id)+'"><span>'+(doc.questions?'Confirmo que as respostas acima são verdadeiras e aceito assinar esta anamnese.':'Li o documento acima e aceito expressamente o seu conteúdo.')+'</span></label>';
  return '<section class="pub-card" data-doc="'+esc(doc.id)+'">'+inner+'</section>';
 }).join('');
 app.innerHTML='<form id="pub-form"><section class="pub-card">'+intro+'</section>'+docCards
  +'<section class="pub-card"><h2>Para concluir</h2>'
  +'<label class="pub-field"><span>Seu nome completo *</span><input type="text" name="name" required maxlength="240" value="'+esc(data.patientName||'')+'" autocomplete="name"></label>'
  +'<label class="pub-field"><span>Seu CPF ou documento *</span><input type="text" name="document" required maxlength="60" inputmode="numeric" autocomplete="off" placeholder="Só números"></label>'
  +'<label class="pub-field"><span>Código de 6 dígitos enviado pela clínica *</span><input type="text" name="code" required maxlength="6" inputmode="numeric" autocomplete="one-time-code" placeholder="000000"></label>'
  +'<div class="pub-selfie"><span class="pub-q-label">Sua selfie ao assinar *</span>'
  +'<p class="pub-muted">Tire uma foto sua agora, para comprovar que foi você quem assinou. Ela fica guardada junto do documento, só a clínica vê — não é divulgação.</p>'
  +'<div class="pub-selfie-frame"><video id="pub-selfie-video" class="pub-selfie-media" autoplay playsinline muted hidden></video>'
  +'<img id="pub-selfie-preview" class="pub-selfie-media" alt="Sua selfie" hidden><span class="pub-selfie-placeholder" id="pub-selfie-placeholder">Câmera</span></div>'
  +'<div class="pub-selfie-actions"><button type="button" class="pub-btn" id="pub-selfie-open">Abrir câmera</button>'
  +'<button type="button" class="pub-btn" id="pub-selfie-shoot" hidden>Tirar selfie</button></div>'
  +'<p class="pub-muted" id="pub-selfie-status" role="status">Abrindo a câmera… sem selfie não dá para assinar.</p></div>'
  +'<span class="pub-q-label">Sua assinatura (desenhe com o dedo) *</span>'
  +'<canvas id="pub-pad" class="pub-pad" aria-label="Área de assinatura"></canvas>'
  +'<button type="button" class="pub-btn pub-btn-ghost" id="pub-pad-clear">Limpar assinatura</button>'
  +'<p class="pub-error pub-error-spaced" id="pub-error" role="alert" hidden></p>'
  +'<button class="pub-btn pub-btn-spaced" id="pub-submit">'+(isAnamnesis?'Enviar anamnese assinada':'Assinar e enviar')+'</button>'
  +'<p class="pub-muted pub-valid-until">Link válido até '+esc(String(data.expiresOn||'').split('-').reverse().join('/'))+'.</p>'
  +'</section></form>';
 const form=document.getElementById('pub-form');
 // Condições e progresso da anamnese, igual à ficha.
 const anamnesisDoc=docs.find(doc=>doc.questions);
 if(anamnesisDoc){
  const apply=()=>{
   for(const question of anamnesisDoc.questions){
    const wrapper=form.querySelector('[data-question="'+question.id+'"]');
    if(!wrapper||!question.dependsOn)continue;
    const source=anamnesisDoc.questions.find(row=>row.id===question.dependsOn.questionId);
    const shown=source&&questionValue(form,source)===question.dependsOn.value;
    wrapper.style.display=shown?'':'none';
    wrapper.querySelectorAll('input,select,textarea').forEach(control=>{control.disabled=!shown;});
   }
   const visible=anamnesisDoc.questions.filter(question=>question.required&&form.querySelector('[data-question="'+question.id+'"]')?.style.display!=='none');
   const answered=visible.filter(question=>{const value=questionValue(form,question);return Array.isArray(value)?value.length>0:String(value).trim()!=='';}).length;
   const bar=form.querySelector('[data-progress-bar]'),text=form.querySelector('[data-progress-text]');
   if(bar)bar.style.width=(visible.length?Math.round(answered/visible.length*100):0)+'%';
   if(text)text.textContent=visible.length?answered+' de '+visible.length+' perguntas obrigatórias respondidas':'';
  };
  form.addEventListener('change',apply);form.addEventListener('input',apply);apply();
 }
 // Selfie no momento de assinar (Geane, 30/12/2026): UM quadro só,
 // câmera direto, sem galeria/anexar foto. Tenta abrir sozinha; se o
 // navegador pedir permissão ou bloquear, o botão abre com um toque.
 let selfieData=null,selfieStream=null,selfieOpening=false;
 const selfieVideo=document.getElementById('pub-selfie-video'),selfiePreview=document.getElementById('pub-selfie-preview'),selfieOpen=document.getElementById('pub-selfie-open'),selfieShoot=document.getElementById('pub-selfie-shoot'),selfieStatus=document.getElementById('pub-selfie-status'),selfiePlaceholder=document.getElementById('pub-selfie-placeholder');
 const stopSelfieCamera=()=>{selfieStream?.getTracks?.().forEach(track=>track.stop());selfieStream=null;selfieVideo.hidden=true;selfieShoot.hidden=true;selfieOpen.hidden=false;selfieOpen.textContent=selfieData?'Tirar outra selfie':'Abrir câmera';if(selfiePlaceholder)selfiePlaceholder.hidden=!!selfieData;};
 const shrinkSelfie=(source,width,height)=>{const scale=Math.min(1,640/Math.max(width,height));const shot=document.createElement('canvas');shot.width=Math.max(1,Math.round(width*scale));shot.height=Math.max(1,Math.round(height*scale));shot.getContext('2d').drawImage(source,0,0,shot.width,shot.height);return shot.toDataURL('image/jpeg',0.72);};
 const setSelfie=dataUrl=>{selfieData=dataUrl;selfiePreview.src=dataUrl;selfiePreview.hidden=false;selfieStatus.textContent='Selfie registrada ✓ Pode tirar outra se ficou ruim.';stopSelfieCamera();};
 const openSelfieCamera=async()=>{
  if(selfieOpening||selfieStream)return;selfieOpening=true;
  if(!navigator.mediaDevices?.getUserMedia){selfieStatus.textContent='Este aparelho não tem câmera aqui — assine em um aparelho com câmera.';selfieOpening=false;return;}
  try{
   selfieStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
   selfieVideo.srcObject=selfieStream;selfieVideo.hidden=false;selfiePreview.hidden=true;if(selfiePlaceholder)selfiePlaceholder.hidden=true;selfieShoot.hidden=false;selfieOpen.hidden=true;
   selfieStatus.textContent='Enquadre seu rosto e toque em “Tirar selfie”.';
  }catch(error){selfieStatus.textContent='Câmera não autorizada — permita a câmera no navegador e toque em “Abrir câmera”.';}
  selfieOpening=false;
 };
 selfieOpen.addEventListener('click',openSelfieCamera);
 selfieShoot.addEventListener('click',()=>{if(selfieVideo.videoWidth)setSelfie(shrinkSelfie(selfieVideo,selfieVideo.videoWidth,selfieVideo.videoHeight));});
 openSelfieCamera();
 // Assinatura desenhada.
 const canvas=document.getElementById('pub-pad');
 const context=canvas.getContext('2d');
 const dpr=window.devicePixelRatio||1,width=Math.max(280,canvas.clientWidth||600),height=180;
 canvas.width=width*dpr;canvas.height=height*dpr;canvas.style.height=height+'px';
 context.scale(dpr,dpr);context.lineWidth=2.2;context.lineCap='round';context.strokeStyle='#3A3230';
 context.fillStyle='#fff';context.fillRect(0,0,width,height);
 let drawing=false,last=null,hasStrokes=false;
 const pos=event=>{const rect=canvas.getBoundingClientRect();return {x:event.clientX-rect.left,y:event.clientY-rect.top};};
 canvas.addEventListener('pointerdown',event=>{event.preventDefault();drawing=true;last=pos(event);});
 canvas.addEventListener('pointermove',event=>{if(!drawing)return;event.preventDefault();const point=pos(event);context.beginPath();context.moveTo(last.x,last.y);context.lineTo(point.x,point.y);context.stroke();last=point;hasStrokes=true;});
 canvas.addEventListener('pointerup',()=>{drawing=false;});
 canvas.addEventListener('pointerleave',()=>{drawing=false;});
 document.getElementById('pub-pad-clear').addEventListener('click',()=>{context.clearRect(0,0,width,height);context.fillStyle='#fff';context.fillRect(0,0,width,height);hasStrokes=false;});
 form.onsubmit=async event=>{
  event.preventDefault();
  const errorEl=document.getElementById('pub-error'),submit=document.getElementById('pub-submit');
  const showError=message=>{errorEl.textContent=message;errorEl.hidden=false;errorEl.scrollIntoView({behavior:'smooth',block:'center'});};
  errorEl.hidden=true;
  const acceptedIds=docs.filter(doc=>form.elements['accept-'+doc.id]?.checked).map(doc=>doc.id);
  if(acceptedIds.length!==docs.length)return showError('Marque o aceite de cada documento antes de assinar.');
  if(!selfieData)return showError('Tire sua selfie no momento de assinar para concluir.');
  if(!hasStrokes)return showError('Desenhe sua assinatura na área indicada.');
  const body={token,code:form.elements.code.value.trim(),name:form.elements.name.value.trim(),document:form.elements.document.value.trim(),selfieData,signatureData:canvas.toDataURL('image/png'),acceptedIds};
  if(anamnesisDoc){
   body.anamnesisResponses=anamnesisDoc.questions
    .filter(question=>form.querySelector('[data-question="'+question.id+'"]')?.style.display!=='none')
    .map(question=>({questionId:question.id,answer:questionValue(form,question)}));
  }
  const imageDoc=docs.find(doc=>doc.imagePurposes);
  if(imageDoc){
   body.imagePurposes={clinical:'granted'};
   for(const purpose of imageDoc.imagePurposes){
    if(purpose.id==='clinical'||purpose.mandatory)continue;
    const answer=form.elements['purpose-'+purpose.id]?.value||'';
    if(!['granted','refused'].includes(answer))return showError('Responda Sim ou Não em cada pergunta de divulgação do termo de uso de imagem.');
    body.imagePurposes[purpose.id]=answer;
   }
  }
  submit.disabled=true;submit.textContent='Enviando…';
  try{
   const result=await api('public-documents-sign',body);
   app.innerHTML='<section class="pub-card"><h1>Pronto, obrigada!</h1><p class="pub-ok" role="status">'+(isAnamnesis?'Sua anamnese foi enviada e assinada. A Dra. Geane confere tudo antes do seu atendimento.':'Documento(s) assinado(s) e enviado(s) para a clínica: '+esc((result.signed||[]).map(item=>item.title).join(', '))+'.')+'</p><p class="pub-muted">Você pode fechar esta página. Qualquer dúvida, fale com a clínica no WhatsApp (31) 99312-6906.</p></section>';
   window.scrollTo({top:0});
  }catch(error){
   submit.disabled=false;submit.textContent=isAnamnesis?'Enviar anamnese assinada':'Assinar e enviar';
   showError(error.message);
  }
 };
}
start();
})();
