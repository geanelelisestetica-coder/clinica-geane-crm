// The clinic is intentionally public: this context never identifies a visitor.
export function openWorkspace(){return {accessMode:'public',user:{id:'clinic-public',name:'Geane',role:'admin',forcePasswordChange:false},permissions:{read:true,write:true,export:true,manage:true,manageUsers:false,settings:true},actorId:null,actorName:'Acesso aberto'};}
export function workspacePayload(context=openWorkspace()){return {ok:true,accessMode:'public',user:context.user,permissions:context.permissions};}
