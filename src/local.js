// Modello locale: qualunque server compatibile con le API di OpenAI (Ollama, LM Studio, llama.cpp…)
const LAN=/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[f[cde])|\.local$|^[^.:[\]]+$/i,LOOP=/^(localhost|127\.|\[::1\])/i;
// "192.168.1.20" diventa http://192.168.1.20:11434/v1
export function baseUrl(s){
  s=(s||'').trim();if(!s)return '';if(!/^https?:\/\//i.test(s))s='http://'+s;let u;try{u=new URL(s)}catch{return ''}
  if(u.protocol==='http:'&&!u.port&&!/^https?:\/\/[^/]+:80\b/i.test(s))u.port=11434;
  const p=u.pathname.replace(/\/+$/,'').replace(/\/(chat\/completions|models)$/,'');return u.origin+(p||'/v1');
}
// Una pagina https può chiamare un computer di casa in http solo se dichiara che è nella rete locale (Chromium recente, con permesso)
const space=base=>{const u=new URL(base);return u.protocol==='https:'?{}:LOOP.test(u.hostname)?{targetAddressSpace:'loopback'}:LAN.test(u.hostname)?{targetAddressSpace:'local'}:{}};
export class LocalError extends Error{}
async function call(cfg,path,init={}){
  const base=baseUrl(cfg.localUrl);if(!base)throw new LocalError('L\'indirizzo del modello locale non è valido. Esempio: http://192.168.1.20:11434');
  const headers={...(init.body?{'content-type':'application/json'}:{}),...(cfg.localKey?{authorization:'Bearer '+cfg.localKey}:{})};let r;
  try{r=await fetch(base+path,{...init,headers,...space(base)})}
  catch(e){if(e.name==='AbortError')throw e;throw new LocalError(await why(base))}
  if(r.ok)return r;let m='';try{const j=await r.json();m=j.error?.message||j.error||j.message||''}catch{}
  const e=new LocalError(r.status===404?`Il server risponde, ma non trova il modello "${cfg.localModel}". Controlla il nome.`:r.status===401?'Il server locale chiede una chiave, oppure quella inserita non è giusta.':r.status===403?'Il server locale rifiuta questa pagina. Va aggiunto l\'indirizzo del sito fra le origini consentite.':`Il modello locale ha risposto con un errore (${r.status})${m?': '+String(m).slice(0,160):'.'}`);e.status=r.status;throw e;
}
async function why(base){
  const http=base.startsWith('http:')&&location.protocol==='https:';
  if(http&&!('targetAddressSpace' in Request.prototype))return 'Questo browser non permette a un sito sicuro di chiamare il PC in http. Serve un indirizzo https, per esempio con Tailscale Serve.';
  if(http)for(const name of [LOOP.test(new URL(base).hostname)?'loopback-network':'local-network'])try{if((await navigator.permissions.query({name})).state==='denied')return 'Il permesso per la rete locale è negato. Attivalo nelle impostazioni del browser per questo sito.'}catch{}
  return 'Non raggiungo il modello locale. Controlla che il PC sia acceso, il server avviato, l\'indirizzo giusto e questo sito fra le origini consentite.';
}
export async function localModels(cfg){const j=await(await call(cfg,'/models')).json();return (j.data||[]).map(m=>m.id).filter(Boolean)}
// Risponde a pezzi. Alcuni modelli ragionano prima di parlare: quella parte non si pronuncia
export async function localChat(cfg,messages,{signal,onText,max=1200}={}){
  const send=extra=>call(cfg,'/chat/completions',{method:'POST',signal,body:JSON.stringify({model:cfg.localModel,messages,stream:true,max_tokens:max,...extra})});
  let r;try{r=await send({reasoning_effort:'none'})}catch(e){if(e.status!==400&&e.status!==422)throw e;r=await send({})}
  let all='',said='';const think=unthink();const add=t=>{if(!t)return;all+=t;const v=think(t);if(v){said+=v;onText?.(v)}};
  if(!/event-stream/.test(r.headers.get('content-type')||'')){const j=await r.json();add(j.choices?.[0]?.message?.content||'')}
  else{const rd=r.body.getReader(),dec=new TextDecoder();let b='';
    for(;;){const {done,value}=await rd.read();b+=done?dec.decode()+'\n':dec.decode(value,{stream:true});const L=b.split('\n');b=L.pop();
      for(const l of L){const m=/^data:\s*(.+?)\s*$/.exec(l);if(!m||m[1]==='[DONE]')continue;let j;try{j=JSON.parse(m[1])}catch{continue}
        if(j.error)throw new LocalError('Il modello locale si è fermato: '+String(j.error.message||j.error).slice(0,160));add(j.choices?.[0]?.delta?.content)}
      if(done)break}}
  const tail=think('',true);if(tail){said+=tail;onText?.(tail)}
  if(!said.trim())throw new LocalError(all.trim()?'Il modello locale ha solo ragionato, senza rispondere. Spegni il ragionamento nel server o scegli un altro modello.':'Il modello locale ha risposto con un testo vuoto.');
  return said;
}
// toglie <think>…</think> anche quando il segno arriva spezzato
function unthink(){let b='',inside=false;return (t,end)=>{b+=t;let out='';for(;;){
  if(inside){const i=b.indexOf('</think>');if(i<0){b=end?'':b.slice(-8);return out}b=b.slice(i+8);inside=false}
  else{const i=b.indexOf('<think>');if(i>=0){out+=b.slice(0,i);b=b.slice(i+7);inside=true;continue}
    let k=0;if(!end)for(let n=Math.min(6,b.length);n>0;n--)if('<think>'.startsWith(b.slice(-n))){k=n;break}
    out+=b.slice(0,b.length-k);b=b.slice(b.length-k);return out}}}}
