(function(){
 'use strict';
 const DEFAULT='black-friday-2026',FALLBACK_STAGES=[['contact','Entrar em contato'],['waiting','Aguardando resposta'],['interested','Demonstrou interesse'],['scheduled','Agendou'],['won','Fechou'],['lost','Sem interesse nesta campanha']];
 const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const uuid=()=>crypto.randomUUID(),fold=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),validId=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
 const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'Sem data';
 const months=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
 const shortDate=value=>Number(value.slice(8,10))+' '+months[Number(value.slice(5,7))-1];
 function install(B={}){
  const queueRoot=document.getElementById('campaign-queue-root'),queueMode=Boolean(queueRoot),esc=B.esc||html,campaignId=queueMode?(new URLSearchParams(location.search).get('campaign')||DEFAULT):DEFAULT;
  const api=B.api||async function(action,body){const response=await fetch('/api/data?action='+action,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});let result;try{result=await response.json();}catch{throw Error('Não foi possível ler a resposta. Tente atualizar.');}if(!response.ok){const e=Error(result.error||result.message||'Não foi possível salvar a campanha.');e.status=response.status;throw e;}if(body){try{localStorage.setItem('geane-data-changed',String(Date.now()));}catch{}}return result;};
  const host=queueRoot||document.createElement('section');if(!queueMode){host.id='campaign-section';host.className='campaign-section hidden';document.getElementById('records-section')?.before(host);const nav=document.querySelector('.sidebar .nav-primary')||document.querySelector('.sidebar nav');if(nav&&!nav.querySelector('[data-view="campaigns"]')){const button=document.createElement('button');button.type='button';button.className='nav-item';button.dataset.view='campaigns';button.innerHTML=(B.icon?.('chat')||'')+'Campanhas';nav.append(button);}}
  const dialog=document.createElement('dialog');dialog.id='campaign-editor';dialog.className='campaign-editor';dialog.setAttribute('aria-labelledby','campaign-editor-title');document.body.append(dialog);
  let state=null,active=queueMode,loading=null,saving=false,modalDirty=false,stale=true,query='',filterStage='',showRemoved=false,policyLoading=null,queueOrder=[],queueIndex=0,noticeText='',noticeError=false,lastRemoved=null,queueConflictId=null,disposed=false;
  let boardScroll=0,dragged=null,moving=false;
  const icon=name=>B.icon?.(name)||'';
  const queueDrafts=new Map(),phaseScroll=new Map();let channel;try{channel=new BroadcastChannel('geane-campaign-'+campaignId);}catch{}
  if(queueMode){try{for(const [id,value]of Object.entries(JSON.parse(sessionStorage.getItem('geane-campaign-drafts:'+campaignId)||'{}')))if(validId(id)&&value&&typeof value==='object')queueDrafts.set(id,value);}catch{}}
  const rows=()=>state?.recipients||[],row=id=>rows().find(r=>r.id===id),stages=()=>state?.stages?.length?state.stages:FALLBACK_STAGES.map(([id,label])=>({id,label})),label=id=>stages().find(s=>s.id===id)?.label||id;
  const closed=()=>state?.campaign?.active===false;
  const today=()=>state?.currentDay||state?.today||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const hasDrafts=()=>modalDirty||queueDrafts.size>0,field=(name,control,help='')=>`<label class="campaign-field"><span>${name}</span>${control}${help?`<small>${help}</small>`:''}</label>`;
  const input=(name,value='',type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}>`,options=selected=>stages().map(s=>`<option value="${esc(s.id)}" ${s.id===selected?'selected':''}>${esc(s.label)}</option>`).join('');
  function rememberPhaseScroll(){for(const column of host.querySelectorAll("[data-campaign-phase]"))phaseScroll.set(column.dataset.campaignPhase,column.scrollTop);}
  function restorePhaseScroll(){for(const column of host.querySelectorAll("[data-campaign-phase]"))column.scrollTop=phaseScroll.get(column.dataset.campaignPhase)||0;}
  function persistQueueDrafts(){if(queueMode)try{sessionStorage.setItem('geane-campaign-drafts:'+campaignId,JSON.stringify(Object.fromEntries(queueDrafts)));}catch{}}
  const interestText=person=>(Array.isArray(person.interests)?person.interests.map(key=>({botox:'Botox',biostimulator:'Bioestimulador'}[key]||key)).join(' e '):person.interests)||person.interest||state?.patients?.find(p=>p.id===person.personId)?.interest||'os cuidados que você procura';
  const terminal=person=>Boolean(stages().find(s=>s.id===person.stage)?.terminal||['won','lost'].includes(person.stage));
  function messageFor(person,stage=person.stage){const template=person.drafts?.[stage]||(stage===person.stage&&person.message)||state?.campaign?.templates?.[stage]||'';return String(template).replace(/\{(?:name|nome)\}/g,person.name||'').replace(/\{primeiro_nome\}/g,String(person.name||'').trim().split(/\s+/)[0]||'').replace(/\{interesse\}/g,interestText(person));}
  function phone(person){let digits=String(person.phone||'').replace(/\D/g,'');if([10,11].includes(digits.length))digits='55'+digits;return /^55\d{10,11}$/.test(digits)?digits:null;}
  function contactTargets(person,message=messageFor(person)){
   const latest=row(person.id);
   if(latest)person={...person,...latest};
   const digits=phone(person);
   if(closed()||person.canContact===false||person.removed||!digits)return {};
   return {wa:'https://wa.me/'+digits+'?text='+encodeURIComponent(message),tel:'tel:+'+digits};
  }
  function contactLinks(person,message=messageFor(person),prefix=''){
   const {wa,tel}=contactTargets(person,message);
   return `${wa?`<a class="btn primary" ${prefix?'id="'+prefix+'-whatsapp"':''} href="${esc(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`:`<span class="campaign-disabled" aria-disabled="true">WhatsApp indisponível</span>`}${tel?`<a class="btn secondary" href="${esc(tel)}">Ligar</a>`:'<span class="campaign-disabled" aria-disabled="true">Ligação indisponível</span>'}<button type="button" class="btn secondary" data-campaign-patient="${esc(person.personId)}">Ficha</button>`;
  }
  function notice(text,error=false){noticeText=text;noticeError=error;const el=host.querySelector('[data-campaign-notice]');if(el){el.innerHTML=esc(text)+(lastRemoved&&!closed()?` <button type="button" class="campaign-link" data-campaign-readd="${esc(lastRemoved)}">Reincluir pessoa</button>`:'');el.className='campaign-notice'+(error?' error':'');if(queueConflictId){const button=document.createElement('button');button.type='button';button.className='campaign-link';button.dataset.campaignAction='queue-rebase';button.textContent='Atualizar versão mantendo meu rascunho';el.append(button);}el.hidden=!text;}else B.toast?.(text);}
  function changed(){stale=false;try{channel?.postMessage({type:'changed'});}catch{}B.synchronize?.();}
  function adopt(value){const before=state,current=queueOrder[queueIndex],wasEligible=before?.queueIds?.includes(current);state=value?.state||value;stale=false;if(queueMode){const ids=state.queueIds||state.queue?.map(r=>r.id)||[];queueOrder=[...queueOrder.filter(id=>{const r=state.recipients?.find(r=>r.id===id);return r&&!r.removed&&(r.canContact!==false||queueDrafts.has(id));}),...ids.filter(id=>!queueOrder.includes(id)),...[...queueDrafts.keys()].filter(id=>!queueOrder.includes(id)&&!ids.includes(id)&&state.recipients?.some(r=>r.id===id&&!r.removed))];if(current&&queueOrder.includes(current)){queueIndex=queueOrder.indexOf(current);if(wasEligible&&!ids.includes(current))queueIndex++;}else queueIndex=Math.min(queueIndex,queueOrder.length);}paint();}
  function refreshPolicy(){if(policyLoading)return policyLoading;policyLoading=api('campaign-state&campaignId='+encodeURIComponent(campaignId)).then(latest=>{if(latest.campaign?.active===false){queueConflictId=null;adopt(latest);if(dialog.open){modalDirty=false;dialog.close();}notice('Campanha encerrada. O histórico foi preservado.');return latest;}state=latest;stale=true;const queuePersonId=queueOrder[queueIndex],queueMember=row(queuePersonId),queueLinks=document.getElementById('campaign-queue-links'),queueMessage=document.getElementById('campaign-queue-message');if(queueMember&&queueLinks&&queueMessage)queueLinks.innerHTML=contactLinks(queueMember,queueMessage.value);const queueSent=host.querySelector('[data-campaign-action="queue-sent"]');if(queueSent&&queueMember)queueSent.disabled=queueMember.canContact===false||queueMember.removed||terminal(queueMember)||document.getElementById('campaign-queue-phase')?.value!==queueMember.stage;const form=dialog.querySelector('form[data-recipient-id]'),member=form&&row(form.dataset.recipientId),links=document.getElementById('campaign-editor-links');if(member&&links&&form.elements.message)links.innerHTML=contactLinks(member,form.elements.message.value);if(member&&form.id==='campaign-sent-form'){const submit=form.querySelector('.campaign-form-actions button');if(submit)submit.disabled=member.canContact===false||member.removed||terminal(member);}notice('Dados de contato conferidos com a versão atual. Seu rascunho foi preservado.');return latest;}).catch(error=>{notice(error.message,true);throw error;}).finally(()=>{policyLoading=null;});return policyLoading;}
  async function refresh(sync=false){if(disposed)return;if(loading)return loading;if(saving)return state;if(state&&hasDrafts())return refreshPolicy();loading=(sync&&!closed()?api('campaign-sync',{campaignId,requestId:uuid()}):api('campaign-state&campaignId='+encodeURIComponent(campaignId))).then(value=>{if(!state||!hasDrafts())adopt(value);else stale=true;return value;}).catch(error=>{notice(error.message,true);if(!state)host.innerHTML=contextNav()+`<p class="campaign-empty" role="alert">Não foi possível carregar a campanha.</p><button class="btn secondary" data-campaign-action="refresh">Tentar novamente</button>`;throw error;}).finally(()=>{loading=null;});return loading;}
  async function mutate(action,body){const result=await api(action,{campaignId,...body});if(result.state)adopt(result);else{state=await api('campaign-state&campaignId='+encodeURIComponent(campaignId));paint();}changed();return result;}
  function modal(title,content){if(dialog.open&&modalDirty&&!confirm('Há alterações ainda não salvas. Deseja descartá-las?'))return false;modalDirty=false;dialog.innerHTML=`<header><div><span class="campaign-kicker">${esc(state?.campaign?.name||'Campanhas')}</span><h2 id="campaign-editor-title">${esc(title)}</h2></div><button type="button" class="btn secondary" data-campaign-close>Voltar</button></header><div class="campaign-editor-body">${content}<p id="campaign-form-error" class="campaign-error" role="alert"></p></div>`;if(!dialog.open)dialog.showModal();return true;}
  function closeModal(){if(saving)return;if(modalDirty&&!confirm('Há alterações ainda não salvas. Deseja descartá-las?'))return;modalDirty=false;dialog.close();}
  function working(value){saving=value;dialog.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=value);}
  function conflict(error,form){const box=document.getElementById('campaign-form-error');if(!box)return;box.textContent=error.message;if(error.status===409){box.append(document.createElement('br'));const button=document.createElement('button');button.type='button';button.className='campaign-link';button.textContent='Atualizar versão mantendo meu rascunho';button.dataset.campaignReloadVersion='';box.append(button);form.dataset.conflict='true';}}
  async function rebase(){const form=dialog.querySelector('form');if(!form)return;try{const current=await api('campaign-state&campaignId='+encodeURIComponent(campaignId));state=current;const latest=form.dataset.recipientId?current.recipients?.find(r=>r.id===form.dataset.recipientId):current.campaign;if(!latest||latest.removed)throw Error('Este registro não está mais disponível. Copie seu rascunho antes de fechar.');form.dataset.version=String(latest.version);document.getElementById('campaign-form-error').textContent='Versão atualizada. Seu rascunho foi mantido; confira antes de salvar novamente.';delete form.dataset.conflict;}catch(error){document.getElementById('campaign-form-error').textContent=error.message;}}
  const contextNav=()=>queueMode?'':B.relationshipNav?.('campaigns')||'';

  function menuTrigger(id,label){
   return `<button type="button" class="campaign-menu-trigger" data-campaign-menu aria-controls="${esc(id)}" aria-expanded="false" aria-label="${esc(label)}">${icon('more')}</button>`;
  }
  function header(){
   const summary=state.summary||{},editable=B.canWrite?.()!==false;
   return `<header class="campaign-toolbar">
    <div><span class="campaign-kicker">Campanha</span><h2>${esc(state.campaign?.name||'Black Friday 2026')}</h2>${closed()?`<span class="campaign-card-status sent">Encerrada${state.campaign?.closedAt?' em '+date(state.campaign.closedAt):''}</span>`:''}</div>
    <div class="campaign-toolbar-actions">
     ${!closed()&&editable?'<button type="button" class="btn secondary" data-campaign-action="add">Adicionar clientes</button>':''}
     ${!closed()?`<button type="button" class="btn primary" data-campaign-action="queue">${icon('list')}Abrir fila de contato</button>`:''}
     ${menuTrigger('campaign-tools','Mais ações da campanha')}
     <div class="campaign-popover" id="campaign-tools" popover aria-label="Ações da campanha">
      ${!closed()&&editable?'<button type="button" data-campaign-action="templates">Mensagens por fase</button><button type="button" data-campaign-action="sync">Atualizar do CRM</button>':''}
      <button type="button" data-campaign-action="refresh">Atualizar quadro</button>
      <button type="button" data-campaign-action="removed">Pessoas removidas</button>
      ${!closed()&&editable?'<button type="button" class="campaign-danger" data-campaign-action="end">Encerrar campanha</button>':''}
     </div>
    </div>
   </header>
   <div class="campaign-metrics"><span><strong>${Number(summary.total)||0}</strong> pessoas</span><span><strong>${Number(summary.ready)||0}</strong> na fila de contato</span><span><strong>${Number(summary.blocked)||0}</strong> com contato restrito</span></div>`;
  }
  function syncBoard(){
   const board=host.querySelector('.campaign-board');
   if(!board)return;
   const max=board.scrollWidth-board.clientWidth,slider=host.querySelector('.campaign-board-scroll');
   slider.max=max;
   slider.value=Math.round(board.scrollLeft);
   slider.hidden=max<3;
   host.querySelector('[data-campaign-scroll="-1"]').disabled=board.scrollLeft<=2;
   host.querySelector('[data-campaign-scroll="1"]').disabled=board.scrollLeft>=max-2;
  }
  function paint(){
   if(!state){host.innerHTML=contextNav()+'<p class="campaign-empty" role="status">Organizando a campanha…</p>';return;}
   if(queueMode){paintQueue();return;}
   rememberPhaseScroll();
   boardScroll=host.querySelector('.campaign-board:not(.is-filtered)')?.scrollLeft??boardScroll;
   const q=fold(query),ready=new Set(state.queueIds||state.queue?.map(r=>r.id)||[]);
   const filtered=rows().filter(r=>!r.removed&&(!filterStage||r.stage===filterStage)&&
    (!q||fold([r.name,r.phone,interestText(r)].join(' ')).includes(q)));
   const removed=rows().filter(r=>r.removed);
   host.innerHTML=contextNav()+header()+`
    <p data-campaign-notice class="campaign-notice${noticeError?' error':''}" role="status" ${noticeText?'':'hidden'}>${esc(noticeText)}${lastRemoved&&!closed()?` <button class="campaign-link" data-campaign-readd="${esc(lastRemoved)}">Reincluir pessoa</button>`:''}</p>
    ${closed()?'<p class="campaign-notice" role="status">A campanha foi encerrada. O quadro abaixo fica disponível para consulta, sem novos contatos.</p>':''}
    <div class="campaign-filters">
     <label class="campaign-search-field"><span class="sr-only">Buscar pessoa</span>${icon('search')}<input id="campaign-search" type="search" value="${esc(query)}" placeholder="Nome, telefone ou interesse"></label>
     <label><span class="sr-only">Fase da campanha</span><select id="campaign-stage-filter"><option value="">Todas as fases da campanha</option>${options(filterStage)}</select></label>
     <div class="campaign-scroll-actions" role="group" aria-label="Navegar pelas fases">
      <button type="button" data-campaign-scroll="-1" aria-controls="campaign-board" aria-label="Fases anteriores">${icon('left')}</button>
      <button type="button" data-campaign-scroll="1" aria-controls="campaign-board" aria-label="Próximas fases">${icon('right')}</button>
     </div>
    </div>
    <div class="campaign-board${filterStage?' is-filtered':''}" id="campaign-board" tabindex="0" aria-label="Pessoas por fase da campanha">
     ${stages().filter(s=>!filterStage||s.id===filterStage).map(stage=>{
      const members=filtered.filter(r=>r.stage===stage.id);
      return `<section class="campaign-column stage-${esc(stage.id)}" data-campaign-lane="${esc(stage.id)}" aria-label="${esc(stage.label)}">
       <header class="campaign-lane-heading"><h3 title="${esc(stage.label)}"><span>${esc(stage.label)}</span></h3><span class="campaign-count">${members.length}</span></header>
       <div class="campaign-column-cards" data-campaign-phase="${esc(stage.id)}" ${members.length?`tabindex="0" role="region" aria-label="Pessoas em ${esc(stage.label)}"`:''}>${members.map(person=>card(person,ready.has(person.id))).join('')||'<p class="campaign-column-empty">Nenhuma pessoa nesta fase.</p>'}</div>
      </section>`;
     }).join('')}
    </div>
    <input class="campaign-board-scroll" type="range" min="0" max="0" value="0" aria-label="Rolar o quadro entre as fases" aria-controls="campaign-board">
    <details class="campaign-removed" ${showRemoved?'open':''}><summary>Pessoas removidas · ${removed.length}</summary>
     ${removed.map(r=>`<article><strong>${esc(r.name)}</strong>${closed()?'':`<button class="campaign-link" data-campaign-readd="${esc(r.id)}">Reincluir na campanha</button>`}</article>`).join('')||'<p>Nenhuma pessoa removida.</p>'}
     <p class="campaign-footnote">Remover uma pessoa da campanha mantém a ficha no CRM. Confirme o envio após realizar o contato.</p>
    </details>
    <p class="campaign-popup-fallback" hidden><a href="/campaign-queue.html?campaign=${encodeURIComponent(campaignId)}" target="_blank" rel="noopener">Abrir a fila em outra janela</a></p>`;
   restorePhaseScroll();
   const board=host.querySelector('.campaign-board');
   board.scrollLeft=filterStage?0:boardScroll;
   board.addEventListener('scroll',syncBoard,{passive:true});
   syncBoard();
  }
  function cardStatus(person,ready){
   if(person.blockedReason)return {text:'Contato restrito',tone:'blocked',title:person.blockedReason};
   if(person.appointmentOn)return {text:'Agendou '+shortDate(person.appointmentOn),tone:'sent',title:date(person.appointmentOn)};
   if(!closed()&&person.nextOn)return {text:'Retomar '+(person.nextOn===today()?'hoje':shortDate(person.nextOn)),tone:'due',title:date(person.nextOn)};
   if(person.lastSentOn)return {text:'Enviado '+shortDate(person.lastSentOn),tone:'sent',title:date(person.lastSentOn)};
   if(ready)return {text:'Na fila',tone:'due'};
   return null;
  }
  function card(person,ready){
   const id=esc(person.id),name=esc(person.name),interest=esc(interestText(person)),menuId='campaign-actions-'+id;
   const {wa,tel}=contactTargets(person),status=cardStatus(person,ready),editable=!closed()&&B.canWrite?.()!==false;
   return `<article class="campaign-card campaign-compact-card" data-campaign-card="${id}">
    <header class="campaign-card-head">
     ${editable?`<button type="button" class="campaign-grip" draggable="true" data-campaign-grip="${id}" aria-label="Mover ${name} de fase" title="Arraste para mudar de fase">${icon('grip')}</button>`:''}
     <strong title="${name}">${name}</strong>
     ${menuTrigger(menuId,'Ações de '+person.name)}
     <div id="${menuId}" class="campaign-popover campaign-card-manage" popover aria-label="Ações de ${name}">
      ${editable?`<button type="button" data-campaign-edit="${id}">Editar acompanhamento</button>`:''}
      <button type="button" data-campaign-patient="${esc(person.personId)}">Abrir ficha</button>
      ${tel?`<a href="${esc(tel)}">Ligar</a>`:''}
      ${editable?`<button type="button" class="campaign-danger" data-campaign-remove="${id}" aria-label="Remover ${name} da campanha">Remover da campanha</button>`:''}
      <details><summary>Mensagem e acompanhamento</summary>
       <p class="campaign-preserved">${esc(messageFor(person))}</p>
       ${person.blockedReason?`<p class="campaign-blocked">${esc(person.blockedReason)}</p>`:''}
       ${person.notes?`<p class="campaign-preserved">${esc(person.notes)}</p>`:''}
       ${person.lastSentOn?`<p>Último envio confirmado: ${date(person.lastSentOn)} · ${esc(label(person.lastSentStage))}</p>`:''}
       ${editable?`<button type="button" class="campaign-link" data-campaign-sent="${id}" ${person.canContact===false||terminal(person)?'disabled':''}>Confirmar mensagem enviada</button>`:''}
      </details>
     </div>
    </header>
    <p class="campaign-interest" title="${interest}">${interest}</p>
    <div class="campaign-card-foot">
     ${status?`<span class="campaign-card-status ${status.tone}" ${status.title?`title="${esc(status.title)}"`:''}>${esc(status.text)}</span>`:''}
     ${wa?`<a class="campaign-card-contact" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}WhatsApp</a>`:''}
    </div>
   </article>`;
  }
  function addEditor(){const selected=new Set();if(modal('Adicionar pessoas à campanha',`<form id="campaign-add-form">${field('Buscar no CRM','<input id="campaign-picker-search" type="search" placeholder="Nome, telefone ou interesse">')}<p class="campaign-help">Pessoas que já estão na campanha ficam fora da seleção. Removidas podem ser incluídas novamente.</p><div id="campaign-picker-list"></div><p id="campaign-picker-count" role="status">Nenhuma pessoa selecionada.</p><div class="campaign-form-actions"><button class="btn primary">Adicionar selecionadas</button></div></form>`)===false)return;const form=document.getElementById('campaign-add-form'),requestId=uuid();function fill(){const q=fold(document.getElementById('campaign-picker-search').value),candidates=(state.patients||[]).filter(p=>!p.archived&&(!p.enrolled||p.removed)&&(!q||fold([p.name,p.phone,p.interest].join(' ')).includes(q)));document.getElementById('campaign-picker-list').innerHTML=candidates.map(p=>`<label class="campaign-candidate" data-campaign-candidate="${esc(p.id)}"><input type="checkbox" name="personIds" value="${esc(p.id)}" ${selected.has(p.id)?'checked':''} ${p.blockedReason?'disabled':''}><span><strong>${esc(p.name)}</strong><small>${esc(p.phone||'Telefone não informado')}${p.removed?' · Reincluir pessoa removida':''}</small>${p.interest?`<small>${esc(p.interest)}</small>`:''}${p.blockedReason?`<small>${esc(p.blockedReason)}</small>`:''}</span></label>`).join('')||'<p class="campaign-empty">Nenhuma pessoa disponível nesta busca.</p>';document.getElementById('campaign-picker-count').textContent=selected.size?selected.size+' pessoas selecionadas.':'Nenhuma pessoa selecionada.';}form.addEventListener('input',e=>{if(e.target.id==='campaign-picker-search')fill();});form.addEventListener('change',e=>{if(e.target.name==='personIds'){e.target.checked?selected.add(e.target.value):selected.delete(e.target.value);fill();}});fill();form.onsubmit=async e=>{e.preventDefault();if(!selected.size){document.getElementById('campaign-form-error').textContent='Selecione ao menos uma pessoa.';return;}working(true);try{await mutate('campaign-add',{personIds:[...selected],requestId});modalDirty=false;dialog.close();notice('Pessoas adicionadas à campanha.');}catch(error){conflict(error,form);}finally{working(false);}};}
  function recipientEditor(id){const person=row(id);if(!person||person.removed)return;const drafts={},changedFields=new Set();let phase=person.stage;if(modal('Acompanhamento de '+person.name,`<form id="campaign-recipient-form" data-recipient-id="${esc(id)}" data-version="${person.version}"><div class="campaign-form-grid">${field('Fase da campanha',`<select name="stage">${options(person.stage)}</select>`)}${field('Próximo contato',input('nextOn',person.nextOn||'','date'))}${field('Data combinada para agendamento',input('appointmentOn',person.appointmentOn||'','date'))}</div><fieldset class="campaign-message-editor"><legend>Mensagem personalizada por fase</legend>${field('Editar mensagem da fase',`<select name="draftStage" id="campaign-draft-stage">${options(phase)}</select>`)}${field('Texto para esta pessoa',`<textarea name="message" id="campaign-person-message" rows="6" maxlength="8000">${esc(messageFor(person,phase))}</textarea>`,'A alteração vale somente para esta pessoa e para a fase selecionada. Deixe vazio para usar o modelo da fase.')}<div class="campaign-card-actions" id="campaign-editor-links">${contactLinks(person,messageFor(person,phase))}</div></fieldset>${field('Anotações do acompanhamento',`<textarea name="notes" rows="3" maxlength="8000">${esc(person.notes||'')}</textarea>`)}<div class="campaign-form-actions"><button class="btn primary">Salvar acompanhamento</button></div></form>`)===false)return;const form=document.getElementById('campaign-recipient-form');form.addEventListener('input',e=>{if(e.target.name==='message')drafts[phase]=e.target.value;else if(['stage','nextOn','appointmentOn','notes'].includes(e.target.name))changedFields.add(e.target.name);if(e.target.name==='message')document.getElementById('campaign-editor-links').innerHTML=contactLinks(person,e.target.value);});form.addEventListener('change',e=>{if(e.target.name==='draftStage'){phase=e.target.value;form.elements.message.value=Object.hasOwn(drafts,phase)?drafts[phase]:messageFor(person,phase);document.getElementById('campaign-editor-links').innerHTML=contactLinks(person,form.elements.message.value);}else if(['stage','nextOn','appointmentOn','notes'].includes(e.target.name))changedFields.add(e.target.name);});form.onsubmit=async e=>{e.preventDefault();const data={};for(const key of changedFields)data[key]=['nextOn','appointmentOn'].includes(key)?form.elements[key].value||null:form.elements[key].value;if(Object.keys(drafts).length)data.drafts=drafts;if(!Object.keys(data).length){modalDirty=false;dialog.close();return;}working(true);try{await mutate('campaign-recipient',{id,version:Number(form.dataset.version),data,requestId:uuid()});modalDirty=false;dialog.close();notice('Acompanhamento e mensagens salvos.');}catch(error){conflict(error,form);}finally{working(false);}};}
  function endEditor(){
   if(closed()||B.canWrite?.()===false||!state?.campaign?.version)return;
   if(modal('Encerrar campanha?', '<form id="campaign-end-form" data-version="'+state.campaign.version+'"><p>Tem certeza que deseja encerrar <strong>'+esc(state.campaign.name)+'</strong>?</p><p>A fila e os novos envios serão desativados. Pessoas, fases e histórico ficam preservados para consulta.</p><div class="campaign-form-actions"><button type="submit" class="btn secondary campaign-danger">Encerrar campanha</button></div></form>')===false)return;
   const form=document.getElementById('campaign-end-form'),requestId=uuid();
   form.onsubmit=async event=>{event.preventDefault();if(saving)return;working(true);try{await mutate('campaign-close',{version:Number(form.dataset.version),requestId});lastRemoved=null;modalDirty=false;dialog.close();notice('Campanha encerrada. O histórico foi preservado.');}catch(error){conflict(error,form);}finally{working(false);}};
  }
  function templateEditor(){const changedPhases=new Set();if(modal('Mensagens por fase',`<form id="campaign-template-form" data-version="${state.campaign.version}"><p class="campaign-help">Use {primeiro_nome}, {name} e {interesse}. Textos personalizados de cada pessoa são preservados.</p>${stages().map(s=>field(s.label,`<textarea name="template-${s.id}" rows="4" maxlength="8000">${esc(state.campaign.templates?.[s.id]||'')}</textarea>`)).join('')}<div class="campaign-form-actions"><button class="btn primary">Salvar modelos</button></div></form>`)===false)return;const form=document.getElementById('campaign-template-form');form.addEventListener('input',e=>{if(e.target.name.startsWith('template-'))changedPhases.add(e.target.name.slice(9));});form.onsubmit=async e=>{e.preventDefault();if(!changedPhases.size){dialog.close();return;}const templates=Object.fromEntries([...changedPhases].map(s=>[s,form.elements['template-'+s].value]));working(true);try{await mutate('campaign-settings',{version:Number(form.dataset.version),data:{templates},requestId:uuid()});modalDirty=false;dialog.close();notice('Modelos das fases atualizados.');}catch(error){conflict(error,form);}finally{working(false);}};}
  function sentEditor(id,message){const person=row(id);if(closed()||!person||person.canContact===false||person.removed||terminal(person))return;const exactMessage=message??messageFor(person);if(modal('Confirmar envio manual',`<form id="campaign-sent-form" data-recipient-id="${esc(id)}" data-version="${person.version}"><p><strong>${esc(person.name)}</strong> · ${esc(label(person.stage))}</p><details><summary>Texto enviado</summary><p class="campaign-preserved">${esc(exactMessage)}</p></details>${field('Data real do envio',input('sentOn',today(),'date',`required max="${today()}"`))}${field('Próximo contato combinado (opcional)',input('nextOn','','date'))}<label class="campaign-confirm"><input type="checkbox" name="confirmed" required> Confirmo que enviei esta mensagem manualmente.</label><div class="campaign-form-actions"><button class="btn primary">Registrar mensagem enviada</button></div></form>`)===false)return;const form=document.getElementById('campaign-sent-form');form.onsubmit=async e=>{e.preventDefault();if(!form.reportValidity())return;working(true);try{await mutate('campaign-sent',{id,version:Number(form.dataset.version),stage:person.stage,sentOn:form.elements.sentOn.value,message:exactMessage,...(form.elements.nextOn.value?{nextOn:form.elements.nextOn.value}:{}) ,requestId:uuid()});modalDirty=false;dialog.close();notice('Envio manual confirmado. A fase foi preservada.');}catch(error){conflict(error,form);}finally{working(false);}};}
  function queueCached(id){if(!queueDrafts.has(id))queueDrafts.set(id,{drafts:{},fields:{}});return queueDrafts.get(id);}
  function queuePerson(){return row(queueOrder[queueIndex]);}
  function paintQueue(){if(closed()){host.innerHTML='<header class="campaign-queue-heading"><div><span class="campaign-kicker">Fila de contato</span><h1>'+esc(state.campaign.name)+'</h1><p>Campanha encerrada. Não há novos contatos nesta fila.</p></div><a class="btn secondary" href="/?view=campaigns" data-campaign-leave>Voltar à campanha</a></header><p data-campaign-notice class="campaign-notice" role="status" hidden></p>';return;}const person=queuePerson(),cache=person?queueDrafts.get(person.id):null,phase=cache?.phase||person?.stage;host.innerHTML=`<header class="campaign-queue-heading"><div><span class="campaign-kicker">Fila de contato</span><h1>${esc(state.campaign?.name||'Campanha')}</h1><p>${person?queueIndex+1+' de '+queueOrder.length+' pessoas da fila':queueOrder.length?'Fila percorrida · '+queueOrder.length+' pessoas':'Nenhuma pessoa disponível na fila'}</p></div><div><button class="btn secondary" data-campaign-action="refresh">Atualizar fila</button><a class="btn secondary" href="/" data-campaign-leave>Voltar ao sistema</a></div></header><p data-campaign-notice class="campaign-notice${noticeError?' error':''}" ${noticeText?'':'hidden'}>${esc(noticeText)}</p>${person?`<article class="campaign-queue-card" data-campaign-card="${esc(person.id)}"><header><div><h2>${esc(person.name)}</h2><p>${esc(person.phone||'Telefone não informado')} · ${esc(label(person.stage))}</p></div><button class="campaign-link" data-campaign-edit="${esc(person.id)}">Editar acompanhamento</button></header>${field('Mensagem da fase',`<select id="campaign-queue-phase">${options(phase)}</select>`)}${field('Mensagem para esta pessoa',`<textarea id="campaign-queue-message" rows="7" maxlength="8000">${esc(cache&&Object.hasOwn(cache.drafts||{},phase)?cache.drafts[phase]:messageFor(person,phase))}</textarea>`)}<div class="campaign-card-actions" id="campaign-queue-links">${contactLinks(person,cache&&Object.hasOwn(cache.drafts||{},phase)?cache.drafts[phase]:messageFor(person,phase))}</div><div class="campaign-queue-save"><button class="btn secondary" data-campaign-action="queue-save">Salvar rascunho e acompanhamento</button><button class="btn secondary" data-campaign-action="queue-sent" ${phase!==person.stage||terminal(person)?'disabled':''}>Confirmar mensagem enviada</button></div><details ${cache&&Object.keys(cache.fields||{}).length?'open':''}><summary>Resultado e próximo contato</summary><div class="campaign-form-grid">${field('Resultado / fase',`<select id="campaign-queue-stage">${options(cache?.fields?.stage||person.stage)}</select>`)}${field('Próximo contato',`<input id="campaign-queue-next" type="date" value="${esc(cache?.fields?.nextOn??person.nextOn??'')}">`)}${field('Data combinada',`<input id="campaign-queue-appointment" type="date" value="${esc(cache?.fields?.appointmentOn??person.appointmentOn??'')}">`)}</div>${field('Anotações',`<textarea id="campaign-queue-notes" rows="3" maxlength="8000">${esc(cache?.fields?.notes??person.notes??'')}</textarea>`)}</details></article><nav class="campaign-queue-navigation" aria-label="Navegar pelas pessoas da fila"><button class="btn secondary" data-campaign-queue="previous" ${queueIndex===0?'disabled':''}>Anterior</button><button class="btn secondary" data-campaign-queue="skip">Pular por agora</button><button class="btn primary" data-campaign-queue="next">Próxima pessoa</button></nav><p class="campaign-help">Avançar ou pular apenas muda a pessoa exibida. Rascunhos não salvos permanecem nesta janela.</p>`:'<p class="campaign-empty">A fila considera as pessoas com contato permitido, nas fases ativas e com prazo disponível. Atualize a campanha no sistema para incluir novos contatos.</p>'}${!person&&queueOrder.length?'<nav class="campaign-queue-navigation"><button class="btn secondary" data-campaign-queue="previous">Voltar à pessoa anterior</button></nav>':''}`;}
  async function saveQueue(){const person=queuePerson(),cache=person&&queueDrafts.get(person.id);if(!person||!cache)return notice('Nenhuma alteração para salvar.');const data={...cache.fields,...(Object.keys(cache.drafts||{}).length?{drafts:cache.drafts}:{})};if(!Object.keys(data).length)return notice('Nenhuma alteração para salvar.');saving=true;try{const result=await api('campaign-recipient',{campaignId,id:person.id,version:cache.version??person.version,data,requestId:uuid()});queueDrafts.delete(person.id);queueConflictId=null;persistQueueDrafts();adopt(result);changed();notice('Rascunho e acompanhamento salvos.');}catch(error){if(error.status===409)queueConflictId=person.id;notice(error.message+(error.status===409?' Seu rascunho foi mantido. Atualize a versão e confira antes de salvar.':''),true);}finally{saving=false;}}
  async function rebaseQueue(){const id=queueConflictId||queuePerson()?.id,cache=id&&queueDrafts.get(id);if(!cache)return;try{const current=await api('campaign-state&campaignId='+encodeURIComponent(campaignId)),latest=current.recipients?.find(r=>r.id===id);if(!latest||latest.removed)throw Error('Esta pessoa foi removida. Copie o rascunho antes de sair desta janela.');state=current;cache.version=latest.version;queueConflictId=null;persistQueueDrafts();paintQueue();notice('Versão atualizada. Seu rascunho foi mantido; confira antes de salvar novamente.');}catch(error){notice(error.message,true);}}
  function openPatient(personId){if(!validId(personId))return;if(queueMode){try{if(window.opener&&!window.opener.closed){window.opener.dispatchEvent(new window.opener.CustomEvent('geane:open-patient',{detail:{personId,tab:'relationship'}}));window.opener.focus();return;}}catch{}window.open('/?patient='+encodeURIComponent(personId)+'&patientTab=relationship','clinic-main');}else window.dispatchEvent(new CustomEvent('geane:open-patient',{detail:{personId,tab:'relationship'}}));}
  async function remove(id){const person=row(id);if(!person||!confirm('Remover '+person.name+' desta campanha? A pessoa não voltará pela inclusão automática. Você pode reincluí-la manualmente.'))return;try{await mutate('campaign-remove',{id,version:person.version,requestId:uuid()});lastRemoved=id;notice('Pessoa removida da campanha.');}catch(error){notice(error.message,true);}}
  function placeMenu(menu,trigger){
   const anchor=trigger.getBoundingClientRect(),box=menu.getBoundingClientRect(),gutter=8;
   const below=anchor.bottom+4,above=anchor.top-box.height-4;
   menu.style.left=Math.max(gutter,Math.min(anchor.right-box.width,document.documentElement.clientWidth-box.width-gutter))+'px';
   menu.style.top=Math.max(gutter,below+box.height+gutter<=innerHeight?below:above)+'px';
  }
  function toggleMenu(trigger){
   const menu=document.getElementById(trigger.getAttribute('aria-controls'));
   if(menu.matches(':popover-open')){menu.hidePopover();return;}
   menu.showPopover({source:trigger});
   placeMenu(menu,trigger);
   menu.querySelector('button')?.focus({preventScroll:true});
  }
  function updateOpenMenu(event){
   const menu=host.querySelector('.campaign-popover:popover-open');
   if(!menu||event.target instanceof Node&&menu.contains(event.target))return;
   const trigger=host.querySelector(`[aria-controls="${menu.id}"]`);
   const anchor=trigger.getBoundingClientRect();
   const lane=trigger.closest('.campaign-column-cards')?.getBoundingClientRect();
   const board=trigger.closest('.campaign-board')?.getBoundingClientRect();
   if(anchor.bottom<=0||anchor.top>=innerHeight||lane&&(anchor.bottom<=lane.top||anchor.top>=lane.bottom)
    ||board&&(anchor.right<=board.left||anchor.left>=board.right)){
    menu.hidePopover();
   }else placeMenu(menu,trigger);
  }
  function clearDrag(){
   dragged=null;
   host.querySelector('.campaign-card.dragging')?.classList.remove('dragging');
   host.querySelector('.campaign-column.drop-ready')?.classList.remove('drop-ready');
  }
  async function moveCampaignCard(person,stage){
   moving=true;
   const card=host.querySelector(`[data-campaign-card="${person.id}"]`);
   card?.setAttribute('aria-busy','true');
   try{
    await mutate('campaign-recipient',{id:person.id,version:person.version,data:{stage},requestId:uuid()});
    notice('Pessoa movida para '+label(stage)+'.');
   }catch(error){notice(error.message,true);}
   finally{moving=false;card?.removeAttribute('aria-busy');}
  }
  if(!queueMode){
   host.addEventListener('toggle',event=>{
    const target=event.target;
    if(target.matches('.campaign-removed'))showRemoved=target.open;
    const menu=target.closest('.campaign-popover');
    if(!menu)return;
    const trigger=host.querySelector(`[aria-controls="${menu.id}"]`);
    const open=typeof menu.hidePopover==='function'&&menu.matches(':popover-open');
    trigger?.setAttribute('aria-expanded',String(open));
    if(open&&trigger)placeMenu(menu,trigger);
   },true);
   window.addEventListener('resize',syncBoard);
   window.addEventListener('resize',updateOpenMenu);
   window.addEventListener('scroll',updateOpenMenu,{capture:true,passive:true});
   host.addEventListener('dragstart',event=>{
    const grip=event.target.closest('[data-campaign-grip]'),person=grip&&row(grip.dataset.campaignGrip);
    if(!person||loading||saving||moving||B.canWrite?.()===false){event.preventDefault();return;}
    dragged=person;
    const card=grip.closest('.campaign-card');
    card.classList.add('dragging');
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('application/x-geane-campaign',person.id);
    event.dataTransfer.setDragImage(card,20,20);
   });
   host.addEventListener('dragover',event=>{
    if(!dragged)return;
    const lane=event.target.closest('[data-campaign-lane]');
    const previous=host.querySelector('.campaign-column.drop-ready');
    if(previous!==lane)previous?.classList.remove('drop-ready');
    if(!lane||lane.dataset.campaignLane===dragged.stage)return;
    event.preventDefault();
    event.dataTransfer.dropEffect='move';
    lane.classList.add('drop-ready');
   });
   host.addEventListener('dragend',clearDrag);
   host.addEventListener('drop',event=>{
    const stage=event.target.closest('[data-campaign-lane]')?.dataset.campaignLane,person=dragged;
    if(!stage||!person||person.stage===stage)return;
    event.preventDefault();
    clearDrag();
    void moveCampaignCard(person,stage);
   });
  }
  async function handle(event){const target=event.target.closest('button');if(!target||target.disabled)return;
   if(target.dataset.campaignScroll){
    const board=host.querySelector('.campaign-board'),lane=board?.querySelector('.campaign-column');
    if(lane)board.scrollBy({left:Number(target.dataset.campaignScroll)*(lane.getBoundingClientRect().width+parseFloat(getComputedStyle(board).columnGap)),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    return;
   }
   if(target.hasAttribute('data-campaign-menu'))return toggleMenu(target);
   if(target.hasAttribute('data-campaign-grip')){if(event.detail===0)toggleMenu(target.parentElement.querySelector('[data-campaign-menu]'));return;}
   const popupMenu=target.closest('.campaign-popover');
   if(typeof popupMenu?.hidePopover==='function'&&popupMenu.matches(':popover-open'))popupMenu.hidePopover();
   if(target.hasAttribute('data-campaign-close'))return closeModal();if(target.hasAttribute('data-campaign-reload-version'))return rebase();if(target.dataset.campaignPatient)return openPatient(target.dataset.campaignPatient);if(target.dataset.campaignEdit)return recipientEditor(target.dataset.campaignEdit);if(target.dataset.campaignSent)return sentEditor(target.dataset.campaignSent);if(target.dataset.campaignRemove)return remove(target.dataset.campaignRemove);if(target.dataset.campaignReadd){const person=row(target.dataset.campaignReadd);if(person)try{await mutate('campaign-add',{personIds:[person.personId],requestId:uuid()});lastRemoved=null;notice('Pessoa reincluída manualmente.');}catch(error){notice(error.message,true);}return;}if(target.dataset.campaignQueue){queueIndex=Math.max(0,Math.min(queueOrder.length,queueIndex+(target.dataset.campaignQueue==='previous'?-1:1)));paintQueue();return;}const action=target.dataset.campaignAction;if(action==='end')endEditor();if(action==='add'&&!closed())addEditor();if(action==='templates')templateEditor();if(action==='refresh')await refresh();if(action==='removed'){const removed=host.querySelector('.campaign-removed');if(removed){removed.open=true;removed.querySelector('summary').focus();}}if(action==='sync')await refresh(true);if(action==='queue'){const popup=window.open('/campaign-queue.html?campaign='+encodeURIComponent(campaignId),'geane-campaign-'+campaignId,'popup=yes,width=620,height=820,resizable=yes,scrollbars=yes');if(!popup)host.querySelector('.campaign-popup-fallback').hidden=false;}if(action==='queue-rebase')await rebaseQueue();if(action==='queue-save')await saveQueue();if(action==='queue-sent'){const person=queuePerson();if(person)sentEditor(person.id,document.getElementById('campaign-queue-message').value);}}
  host.addEventListener('click',event=>void handle(event).catch(error=>notice(error.message,true)));dialog.addEventListener('click',event=>void handle(event).catch(error=>notice(error.message,true)));dialog.addEventListener('input',event=>{if(event.target.type!=='search')modalDirty=true;});dialog.addEventListener('change',event=>{if(event.target.name!=='draftStage')modalDirty=true;});dialog.addEventListener('cancel',event=>{if(saving||modalDirty&&!confirm('Há alterações ainda não salvas. Deseja descartá-las?'))event.preventDefault();else modalDirty=false;});
  host.addEventListener('input',event=>{if(event.target.matches('.campaign-board-scroll')){host.querySelector('.campaign-board').scrollLeft=event.target.valueAsNumber;return;}if(event.target.id==='campaign-search'){query=event.target.value;const position=event.target.selectionStart;paint();const search=document.getElementById('campaign-search');search?.focus();search?.setSelectionRange(position,position);}if(queueMode&&queuePerson()){const person=queuePerson(),id=event.target.id;if(id==='campaign-queue-message'){const cache=queueCached(person.id),phase=document.getElementById('campaign-queue-phase').value;cache.drafts[phase]=event.target.value;cache.phase=phase;cache.version??=person.version;document.getElementById('campaign-queue-links').innerHTML=contactLinks(person,event.target.value);persistQueueDrafts();}const fieldNames={'campaign-queue-next':'nextOn','campaign-queue-appointment':'appointmentOn','campaign-queue-notes':'notes'};if(fieldNames[id]){const cache=queueCached(person.id);cache.fields[fieldNames[id]]=fieldNames[id]==='notes'?event.target.value:event.target.value||null;cache.version??=person.version;persistQueueDrafts();}}});
  host.addEventListener('change',event=>{if(event.target.id==='campaign-stage-filter'){filterStage=event.target.value;paint();}if(queueMode&&queuePerson()){const person=queuePerson();if(event.target.id==='campaign-queue-phase'){const cache=queueDrafts.get(person.id);if(cache)cache.phase=event.target.value;const phase=event.target.value,text=cache&&Object.hasOwn(cache.drafts,phase)?cache.drafts[phase]:messageFor(person,phase);document.getElementById('campaign-queue-message').value=text;document.getElementById('campaign-queue-links').innerHTML=contactLinks(person,text);host.querySelector('[data-campaign-action="queue-sent"]').disabled=phase!==person.stage||terminal(person);}if(event.target.id==='campaign-queue-stage'){const cache=queueCached(person.id);cache.fields.stage=event.target.value;cache.version??=person.version;persistQueueDrafts();}}});
  const externalChange=()=>{stale=true;if(active&&!saving&&!moving&&!dragged&&!hasDrafts()&&!dialog.open)void refresh().catch(()=>{});else if(hasDrafts()||dialog.open)void refreshPolicy().catch(()=>{});};if(channel)channel.onmessage=externalChange;window.addEventListener('storage',event=>{if(event.key==='geane-data-changed')externalChange();});window.addEventListener('beforeunload',event=>{if(!closed()&&hasDrafts()){event.preventDefault();event.returnValue='';}});
  const interval=setInterval(()=>{if(active&&stale&&!saving&&!moving&&!dragged&&!hasDrafts()&&!dialog.open&&!document.hidden)void refresh().catch(()=>{});},30000);
  const controller={render(view){if(queueMode)return true;const wasActive=active;active=view==='campaigns';host.classList.toggle('hidden',!active);if(!active)return false;document.querySelectorAll('[data-view]').forEach(button=>button.classList.toggle('active',button.dataset.view==='campaigns'));for(const id of ['source-tabs','stats','records-section','backup-section','priority-dashboard','workflow-section','operations-section','recovery-section','relationship-section','finance-section'])document.getElementById(id)?.classList.add('hidden');document.getElementById('new-record')?.classList.add('hidden');document.getElementById('export')?.classList.add('hidden');if(document.getElementById('page-title'))document.getElementById('page-title').textContent='Campanhas';if(document.getElementById('page-subtitle'))document.getElementById('page-subtitle').textContent='Acompanhe cada pessoa e retome a conversa na fase certa.';if(document.getElementById('breadcrumb'))document.getElementById('breadcrumb').textContent='Campanhas';paint();if(!wasActive||!state||stale)void refresh(!wasActive).catch(()=>{});return true;},refresh,invalidate(){stale=true;},canRefresh:()=>!saving&&!moving&&!dragged&&!hasDrafts()&&!dialog.open,hasUnsavedChanges:hasDrafts,state:()=>state,clear(){disposed=true;clearInterval(interval);channel?.close();}};
  if(queueMode){paint();void refresh().catch(()=>{});}return controller;
 }
 globalThis.GeaneCampaignUI={install};
 if(document.getElementById('campaign-queue-root'))globalThis.campaignQueueUI=install();
})();
