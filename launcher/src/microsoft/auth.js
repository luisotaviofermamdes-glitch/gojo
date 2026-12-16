const { safeStorage } = require('electron');
const { Auth } = require('msmc');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../settings/config');
let xbox = null;
const enc = (s) => safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(s).toString('base64') : 'raw:' + s;
const dec = (s) => s.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')) : s.slice(4);
function listAccounts() {
  const c=config.get(); return [{id:'offline',type:'offline',name:c.offlineUsername||'GojoPlayer'},...(c.accounts||[])];
}
function createOfflineAccount(username) {
  const name=String(username||'').trim();
  if(!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('O nickname local deve ter 3 a 16 caracteres: letras, números ou _.');
  const uuid=crypto.createHash('md5').update('OfflinePlayer:'+name,'utf8').digest('hex');
  const id='local-'+uuid;
  const c=config.get();
  if(listAccounts().some(a=>a.name.toLowerCase()===name.toLowerCase())) throw new Error('Já existe uma conta com esse nickname.');
  const account={id,type:'offline',name};
  config.set({accounts:[...(c.accounts||[]),account],activeAccountId:id,accountMode:'offline'});
  return account;
}
function activeAccount() { const c=config.get(); const all=listAccounts(); return all.find(a=>a.id===c.activeAccountId)||all.find(a=>a.type===c.accountMode)||all[0]; }
function selectAccount(id) {
  const a=listAccounts().find(x=>x.id===id); if(!a) throw new Error('Conta não encontrada.');
  config.set({activeAccountId:id,accountMode:a.type}); return {id:a.id,type:a.type,name:a.name};
}
function createOfflineAuthorization(username) {
  const name=String(username||'').trim(); if(!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('O nickname local deve ter 3 a 16 caracteres: letras, números ou _.');
  const d=crypto.createHash('md5').update('OfflinePlayer:'+name,'utf8').digest(); d[6]=(d[6]&15)|48; d[8]=(d[8]&63)|128;
  const x=d.toString('hex'), uuid=`${x.slice(0,8)}-${x.slice(8,12)}-${x.slice(12,16)}-${x.slice(16,20)}-${x.slice(20)}`;
  return {access_token:'0',client_token:'',uuid,name,user_properties:'{}',meta:{type:'mojang'}};
}
async function loginMicrosoft() {
  xbox=await new Auth('select_account').launch('electron'); const mc=await xbox.getMinecraft();
  config.set({accountMode:'microsoft',activeAccountId:'microsoft',msToken:enc(JSON.stringify(xbox.save())),
    accounts:[...(config.get().accounts||[]).filter(a=>a.id!=='microsoft'),{id:'microsoft',type:'microsoft',name:mc.profile.name}]});
  return {name:mc.profile.name,uuid:mc.profile.id};
}
async function restoreMicrosoft() {
  const saved=config.get().msToken; if(!saved) return null;
  try { xbox=await new Auth('select_account').refresh(JSON.parse(dec(saved))); const mc=await xbox.getMinecraft();
    config.set({msToken:enc(JSON.stringify(xbox.save())),accounts:[...(config.get().accounts||[]).filter(a=>a.id!=='microsoft'),{id:'microsoft',type:'microsoft',name:mc.profile.name}]});
    return {name:mc.profile.name,uuid:mc.profile.id};
  } catch { xbox=null; config.set({msToken:null}); return null; }
}
async function elyRequest(endpoint,body) {
  const r=await fetch('https://authserver.ely.by/auth/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({})); if(!r.ok) {
    const m=d.errorMessage||d.error||'Erro de autenticação Ely.by ('+r.status+').';
    if(/two factor|2fa/i.test(m)) throw new Error('Esta conta usa autenticação de dois fatores. Introduza o código 2FA e tente novamente.');
    throw new Error(m);
  } return d;
}
async function loginElyby(username,password,code='') {
  if(!String(username||'').trim()||!password) throw new Error('Informe o email/nickname e a palavra-passe Ely.by.');
  const clientToken=crypto.randomUUID(), secret=code?password+':'+String(code).trim():password;
  const d=await elyRequest('authenticate',{username:String(username).trim(),password:secret,clientToken,requestUser:true});
  const p=d.selectedProfile||(d.availableProfiles||[])[0]; if(!p||!d.accessToken) throw new Error('A Ely.by não devolveu um perfil Minecraft.');
  const a={id:'elyby-'+p.id,type:'elyby',name:p.name,uuid:p.id,clientToken:d.clientToken||clientToken,token:enc(d.accessToken)};
  config.set({accounts:[...(config.get().accounts||[]).filter(x=>x.id!==a.id),a],activeAccountId:a.id,accountMode:'elyby'});
  return {name:a.name,uuid:a.uuid};
}
async function getElyAuthorization(a) {
  let token=dec(a.token), profile={id:a.uuid,name:a.name};
  try { const d=await elyRequest('refresh',{accessToken:token,clientToken:a.clientToken,requestUser:true});
    token=d.accessToken; profile=d.selectedProfile||profile;
    const updated={...a,token:enc(token),uuid:profile.id,name:profile.name};
    config.set({accounts:(config.get().accounts||[]).map(x=>x.id===a.id?updated:x)});
  } catch(e) { if(/two factors/i.test(e.message)) throw e; }
  return {access_token:token,client_token:a.clientToken,uuid:profile.id,name:profile.name,user_properties:'{}',meta:{type:'mojang'}};
}
async function elyJvmArgs() {
  const api='https://account.ely.by/api/authlib-injector/';
  const meta=await fetch(api); if(!meta.ok) throw new Error('Não foi possível obter a configuração de autenticação Ely.by.');
  const encoded=Buffer.from(await meta.text()).toString('base64');
  const jar=path.join(config.ROOT,'runtime','authlib-injector.jar'); fs.mkdirSync(path.dirname(jar),{recursive:true});
  if(!fs.existsSync(jar)||fs.statSync(jar).size<50000) {
    const rr=await fetch('https://api.github.com/repos/yushijinhun/authlib-injector/releases/latest',{headers:{Accept:'application/vnd.github+json','User-Agent':'Gojo-Launcher'}});
    if(!rr.ok) throw new Error('Não foi possível localizar o authlib-injector.');
    const release=await rr.json(), asset=(release.assets||[]).find(x=>/\.jar$/i.test(x.name));
    if(!asset) throw new Error('Download do authlib-injector indisponível.');
    const bin=await fetch(asset.browser_download_url); if(!bin.ok) throw new Error('Falha ao baixar authlib-injector.');
    const bytes=Buffer.from(await bin.arrayBuffer()); if(bytes.length<50000) throw new Error('Download incompleto do authlib-injector.');
    const tmp=jar+'.tmp'; fs.writeFileSync(tmp,bytes); fs.renameSync(tmp,jar);
  }
  return ['-javaagent:'+jar+'=ely.by','-Dauthlibinjector.yggdrasil.prefetched='+encoded];
}
function removeAccount(id) {
  if(id==='offline') throw new Error('A conta local padrão não pode ser removida.');
  const c=config.get(); config.set({accounts:(c.accounts||[]).filter(a=>a.id!==id),
    activeAccountId:c.activeAccountId===id?'offline':c.activeAccountId,accountMode:c.activeAccountId===id?'offline':c.accountMode});
  if(id==='microsoft'){xbox=null;config.set({msToken:null});} return true;
}
function logoutMicrosoft(){xbox=null;const c=config.get();config.set({msToken:null,activeAccountId:'offline',accountMode:'offline',accounts:(c.accounts||[]).filter(a=>a.id!=='microsoft')});}
async function authorizationForAccount(a) {
  const c=config.get();
  if(a.type==='offline') return createOfflineAuthorization(a.name || c.offlineUsername);
  if(a.type==='microsoft'){if(!xbox&&!(await restoreMicrosoft()))throw new Error('Sessão Microsoft expirada. Faça login novamente.');return (await xbox.getMinecraft()).mclc();}
  if(a.type==='elyby') return getElyAuthorization(a);
  throw new Error('Selecione uma conta para jogar.');
}
async function getAuthorization(mode=null) {
  const a=mode==='offline'?{type:'offline'}:mode==='microsoft'?{type:'microsoft'}:activeAccount();
  return authorizationForAccount(a);
}
async function launchContext() {
  const selected=activeAccount();
  const account={id:selected.id,type:selected.type,name:selected.name};
  const authorization=await authorizationForAccount(selected);
  const jvmArgs=selected.type==='elyby'?await elyJvmArgs():[];
  return {authorization,jvmArgs,account};
}
async function launchOptions(){return activeAccount().type==='elyby'?elyJvmArgs():[];}
async function status(){
  const c=config.get(); if(c.msToken&&!xbox) await restoreMicrosoft(); const a=activeAccount();
  return {mode:a.type,microsoft:!!xbox,offline:a.type==='offline',username:c.offlineUsername,active:{id:a.id,type:a.type,name:a.name},
    accounts:listAccounts().map(({id,type,name})=>({id,type,name}))};
}

async function uploadSkin(filePath, model='classic') {
  const selected=activeAccount();
  if(!['classic','slim'].includes(model)) throw new Error('Modelo de skin inválido.');
  const bytes=fs.readFileSync(filePath);
  if(bytes.length<24 || bytes.length>10*1024*1024 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') {
    throw new Error('Escolhe uma imagem PNG válida com até 10 MB.');
  }
  const width=bytes.readUInt32BE(16), height=bytes.readUInt32BE(20);
  if(width!==64 || ![32,64].includes(height)) throw new Error('A skin deve ter tamanho 64×64 ou 64×32 pixels.');

  if(selected.type==='microsoft') {
    const {authorization}=await launchContext();
    if(!authorization?.access_token) throw new Error('Não foi possível obter o token Microsoft. Entra novamente.');
    const form=new FormData();
    form.append('variant',model);
    form.append('file',new Blob([bytes],{type:'image/png'}),'skin.png');
    const response=await fetch('https://api.minecraftservices.com/minecraft/profile/skins',{
      method:'PUT',headers:{Authorization:'Bearer '+authorization.access_token},body:form
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(result.errorMessage||result.error||'Falha ao enviar a skin ('+response.status+').');
    return {name:selected.name,provider:'microsoft',variant:model};
  }

  if(selected.type==='elyby') {
    // Ely.by não documenta um endpoint público de upload autenticado.
    return {name:selected.name,provider:'elyby',externalUrl:'https://ely.by/skins/add'};
  }

  // Offline: guardar a skin associada ao perfil local. O cliente Vanilla não
  // consegue publicar/mostrar skins offline sem um mod ou servidor compatível.
  const safeName=String(selected.name||'GojoPlayer').replace(/[^A-Za-z0-9_-]/g,'_');
  const dir=path.join(config.ROOT,'skins');
  fs.mkdirSync(dir,{recursive:true});
  const destination=path.join(dir,safeName+'.png');
  fs.copyFileSync(filePath,destination);
  const c=config.get();
  const skins={...(c.localSkins||{}),[selected.id]:{path:destination,model,updatedAt:Date.now()}};
  config.set({localSkins:skins});
  return {name:selected.name,provider:'offline',path:destination,variant:model};
}

module.exports={loginMicrosoft,loginElyby,logoutMicrosoft,getAuthorization,launchOptions,launchContext,status,createOfflineAuthorization,createOfflineAccount,selectAccount,removeAccount,uploadSkin};
