// Tela de login do CRM (Frente D, 2026-12-08).
// Script clássico, sem dependências: registra globalThis.GeaneLoginUI e
// se apresenta sozinho quando não há sessão válida. As credenciais só
// transitam no corpo da requisição de login; nada é salvo no navegador.
(function(){
 'use strict';
 var API='/api/data?action=';
 function el(id){return document.getElementById(id);}
 function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function post(action,body){
  return fetch(API+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})}).then(function(response){
   return response.json().catch(function(){return {};}).then(function(payload){
    if(!response.ok){var error=new Error(payload.error||'Não foi possível concluir.');error.status=response.status;error.code=payload.code;throw error;}
    return payload;
   });
  });
 }
 function get(action){
  return fetch(API+action).then(function(response){
   return response.json().catch(function(){return {};}).then(function(payload){
    if(!response.ok){var error=new Error(payload.error||'Não foi possível concluir.');error.status=response.status;error.code=payload.code;throw error;}
    return payload;
   });
  });
 }
 function overlay(){
  var node=el('login-screen');
  if(node)return node;
  node=document.createElement('div');
  node.id='login-screen';
  node.className='login-screen';
  node.innerHTML='<div class="login-card" role="dialog" aria-labelledby="login-title">'
   +'<div class="login-brand"><img class="login-flower" src="/assets/estetikhub-lotus-metalico-flor.png" alt=""><span class="login-name" id="login-title">Estetik<span class="brand-hub">Hub</span></span><span class="login-slogan">Gestão • Estética • Inteligência</span></div>'
   +'<p class="login-subtitle">Sua clínica, em um só lugar.</p>'
   +'<p id="login-message" class="login-message hidden" role="alert"></p>'
   +'<form id="login-form" autocomplete="off">'
   +'<label>Usuário<input id="login-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>'
   +'<label>Senha<input id="login-password" name="password" type="password" autocomplete="current-password" required></label>'
   +'<button type="submit" class="btn primary login-submit">Entrar</button>'
   +'</form>'
   +'<form id="login-password-form" class="hidden" autocomplete="off">'
   +'<p class="login-subtitle">Antes de continuar, defina sua senha pessoal.</p>'
   +'<label>Senha atual<input id="login-current-password" name="currentPassword" type="password" autocomplete="current-password" required></label>'
   +'<label>Nova senha<input id="login-new-password" name="newPassword" type="password" autocomplete="new-password" required minlength="12"></label>'
   +'<label>Repita a nova senha<input id="login-new-password-confirm" name="newPasswordConfirm" type="password" autocomplete="new-password" required minlength="12"></label>'
   +'<p class="login-hint">A nova senha precisa ter ao menos 12 caracteres, com letras e números.</p>'
   +'<button type="submit" class="btn primary login-submit">Definir senha e entrar</button>'
   +'</form>'
   +'<p class="login-footer">Acesso restrito à equipe da clínica. Sem usuário? Peça à Geane para criar o seu.</p>'
   +'</div>';
  document.body.appendChild(node);
  el('login-form').addEventListener('submit',onLoginSubmit);
  el('login-password-form').addEventListener('submit',onPasswordSubmit);
  return node;
 }
 function message(text){
  var node=el('login-message');
  if(!node)return;
  if(!text){node.classList.add('hidden');node.textContent='';return;}
  node.textContent=text;node.classList.remove('hidden');
 }
 function showForm(which){
  var node=overlay();
  node.classList.remove('hidden');
  document.body.classList.add('showing-login');
  el('login-form').classList.toggle('hidden',which!=='login');
  el('login-password-form').classList.toggle('hidden',which!=='password');
  message('');
  var focus=which==='password'?el('login-current-password'):el('login-username');
  if(focus)focus.focus();
 }
 function onLoginSubmit(event){
  event.preventDefault();
  var button=event.target.querySelector('button[type="submit"]');
  button.disabled=true;message('');
  post('access-login',{username:el('login-username').value.trim(),password:el('login-password').value}).then(function(){
   return get('access-session');
  }).then(function(session){
   if(session&&session.user&&session.user.forcePasswordChange){showForm('password');return;}
   window.location.reload();
  }).catch(function(error){
   if(error.status===428){showForm('password');return;}
   message(error.message||'Usuário ou senha incorretos.');
  }).finally(function(){button.disabled=false;});
 }
 function onPasswordSubmit(event){
  event.preventDefault();
  var current=el('login-current-password').value,newPassword=el('login-new-password').value;
  if(newPassword!==el('login-new-password-confirm').value){message('A nova senha e a confirmação não conferem.');return;}
  var button=event.target.querySelector('button[type="submit"]');
  button.disabled=true;message('');
  post('access-password',{currentPassword:current,newPassword:newPassword}).then(function(){
   window.location.reload();
  }).catch(function(error){
   message(error.message||'Não foi possível trocar a senha.');
  }).finally(function(){button.disabled=false;});
 }
 function injectLogout(){
  if(el('logout-button'))return;
  var bar=document.querySelector('.topbar-right');
  if(!bar)return;
  var button=document.createElement('button');
  button.id='logout-button';
  button.type='button';
  button.className='btn secondary logout-button';
  button.textContent='Sair';
  button.addEventListener('click',function(){
   button.disabled=true;
   post('access-logout',{}).catch(function(){}).finally(function(){window.location.reload();});
  });
  bar.appendChild(button);
 }
 function boot(){
  get('access-session').then(function(session){
   if(session&&session.user)injectLogout();
  }).catch(function(error){
   // 401/428: sem sessão válida, mostra a tela de login. Qualquer outro
   // erro (ex.: prévia fictícia sem rota de acesso) deixa o app seguir.
   if(error.status===401||error.status===428)showForm(error.status===428?'password':'login');
  });
 }
 var api={
  showLogin:function(reason){if(reason==='password-change')showForm('password');else showForm('login');},
  showPasswordChange:function(){showForm('password');},
  onSignedIn:injectLogout,
  logout:function(){return post('access-logout',{}).finally(function(){window.location.reload();});}
 };
 globalThis.GeaneLoginUI=api;
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);
 else boot();
})();
