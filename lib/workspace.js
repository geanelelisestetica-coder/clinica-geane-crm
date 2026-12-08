// O acesso aberto foi desativado em 2026-12-08 (Frente D): nenhuma rota de
// dados funciona sem uma sessão válida. Este módulo só formata a sessão
// resolvida por lib/access.js (currentSession); nunca cria uma sessão.
export function openWorkspace(session=null){return session||null;}
export function workspacePayload(session=null){
 if(!session)return {ok:false,accessMode:'anonymous'};
 return {ok:true,accessMode:'authenticated',user:session.user,permissions:session.permissions,expires_at:session.expires_at};
}
