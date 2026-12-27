import {charsToVisemes} from './avatar.js';
const API='https://api.elevenlabs.io/v1';
const AUDIO_TAGS={sussurra:'[whispers]',sospira:'[sighs]',ride:'[laughs softly]'};
const tagged=m=>/v3|v4/.test(m);
export const splitTags=s=>({tags:[...s.matchAll(/\[([^\]]+)\]/g)].map(m=>m[1].trim().toLowerCase()),plain:s.replace(/\[[^\]]*\]\s*/g,'').trim()});
// need: il permesso della chiave che serve per la richiesta, con il nome usato da ElevenLabs
async function fail(r,need){
  let d={};try{const j=await r.json();d=typeof j.detail==='string'?{message:j.detail}:j.detail||{}}catch{}
  const code=d.code||d.status||'',why=`${code} ${d.status||''} ${d.message||''}`;
  const kind=/permission/i.test(why)?'permesso':/voice_not_found/.test(why)?'voce':/unusual_activity/.test(why)?'attivita':/quota|insufficient_credits/.test(why)?'crediti':/subscription_required|paid_plan|payment_required|free users/i.test(why)?'piano':/invalid_api_key/.test(why)||r.status===401?'chiave':'';
  const e=new Error({
    permesso:`alla chiave manca il permesso "${need}". Su elevenlabs.io apri le chiavi API, modifica questa chiave, attiva il permesso e riprova.`,
    voce:'questa voce non è più nel tuo account ElevenLabs. Scegline un\'altra nelle impostazioni.',
    attivita:'ElevenLabs ha bloccato l\'uso gratuito per attività insolita. Succede per esempio con una VPN attiva.',
    crediti:'i crediti ElevenLabs di questo periodo sono finiti.',
    piano:'il tuo piano ElevenLabs non permette di usare questa voce da qui. Prova un\'altra voce.',
    chiave:'ElevenLabs non riconosce la chiave. Copiala intera: si vede solo quando la crei, quindi se non l\'hai più creane una nuova.',
  }[kind]||(r.status===429?'troppe richieste a ElevenLabs in poco tempo. Riprova fra poco.':d.message||'errore '+r.status));
  e.status=r.status;e.kind=kind;return e;
}
const eleven=(path,o)=>fetch(API+path,o).catch(e=>{if(e.name==='AbortError')throw e;throw new Error('non riesco a collegarmi a ElevenLabs. Controlla la connessione.')});

export async function listVoices(key){
  const r=await eleven('/voices',{headers:{'xi-api-key':key}});if(!r.ok)throw await fail(r,'Voices: Read');
  const score=v=>{const s=(v.name+' '+(v.description||'')+' '+JSON.stringify(v.labels||{})).toLowerCase();
    return (/"gender":"female"/.test(s)?20:0)+(/sensual|sultry|seduct|sexy|velvet/.test(s)?12:0)+(/warm|soft|smooth|intimate|calm|breathy|husky/.test(s)?5:0)+(/ital/.test(s)?8:0)+(/child|kid|cartoon|"age":"old"/.test(s)?-20:0)};
  return (await r.json()).voices.map(v=>({id:v.voice_id,name:v.name,info:[v.labels?.gender,v.labels?.accent,v.labels?.descriptive||v.labels?.description].filter(Boolean).join(', '),preview:v.preview_url,s:score(v)})).sort((a,b)=>b.s-a.s);
}

// ---------- Google Chirp 3 HD ----------
const GAPI='https://texttospeech.googleapis.com/v1/text:synthesize',USE='clobot.google.uso';
export const GOOGLE_VOICES=[['Sulafat','calda'],['Achernar','morbida'],['Despina','vellutata'],['Vindemiatrix','dolce'],['Aoede','ariosa'],['Gacrux','matura'],['Callirrhoe','rilassata'],['Erinome','limpida'],['Leda','giovane'],['Kore','decisa'],['Autonoe','luminosa'],['Zephyr','brillante'],['Laomedeia','vivace'],['Pulcherrima','diretta']];
const month=()=>new Date().toISOString().slice(0,7);
export function googleUsage(add=0){let u=JSON.parse(localStorage.getItem(USE)||'{}');if(u.m!==month())u={m:month(),n:0};if(add){u.n+=add;localStorage.setItem(USE,JSON.stringify(u))}return u.n;}
function googleError(status,e){
  const why=JSON.stringify(e||{});
  if(/API_KEY_INVALID/.test(why))return 'la chiave Google non è valida.';
  if(/SERVICE_DISABLED/.test(why))return 'nel progetto Google va attivata la Cloud Text-to-Speech API.';
  if(/BILLING/i.test(why))return 'nel progetto Google va attivata la fatturazione.';
  if(/REFERRER/.test(why))return `la chiave Google non accetta questo sito. Fra i siti consentiti metti ${location.origin}/*`;
  if(/API_KEY_SERVICE_BLOCKED/.test(why))return 'la chiave Google è limitata ad altre API. Consenti Cloud Text-to-Speech API.';
  if(status===429)return 'troppe richieste a Google in poco tempo.';
  return e?.message||'errore '+status;
}
// Restituisce i campioni a 24 kHz di una frase
export async function googleSpeech({key,voice,lang='it-IT',text,tags=[],signal}){
  const soft=tags.includes('sussurra');
  const r=await fetch(GAPI,{method:'POST',signal,headers:{'content-type':'application/json','x-goog-api-key':key},body:JSON.stringify({input:{text},voice:{languageCode:lang,name:`${lang}-Chirp3-HD-${voice}`},audioConfig:{audioEncoding:'LINEAR16',sampleRateHertz:24000,speakingRate:soft?.84:.93,volumeGainDb:soft?-5:0}})});
  const j=await r.json().catch(()=>null);if(!r.ok){const e=new Error(googleError(r.status,j?.error));e.status=r.status;throw e}
  googleUsage(text.length);
  const b=Uint8Array.from(atob(j.audioContent),c=>c.charCodeAt(0)),dv=new DataView(b.buffer);let o=0,end=b.length;
  if(b.length>44&&dv.getUint32(0)===0x52494646){o=12;while(o+8<=b.length&&dv.getUint32(o)!==0x64617461)o+=8+dv.getUint32(o+4,true);end=Math.min(b.length,o+8+dv.getUint32(o+4,true));o+=8;}
  const n=Math.max(0,end-o)>>1,d=new Float32Array(n);for(let i=0;i<n;i++)d[i]=dv.getInt16(o+i*2,true)/32768;return d;
}
// Google non dà i tempi delle lettere: le distribuisce solo sui tratti in cui c'è voce, così le pause restano pause
export function estimateTimes(text,pcm,rate=24000){
  const H=rate/100,F=Math.floor(pcm.length/H),lv=[];let max=0;for(let f=0;f<F;f++){let s=0;for(let i=0;i<H;i++)s+=pcm[f*H+i]**2;lv[f]=Math.sqrt(s/H);max=Math.max(max,lv[f])}
  const on=lv.map((x,f)=>x>max*.06?f:-1).filter(f=>f>=0),cs=[...text],w=cs.map(c=>/[aeiouàèéìòù]/i.test(c)?1.25:/\p{L}/u.test(c)?.8:/\d/.test(c)?4:0),tot=w.reduce((a,b)=>a+b,0)||1;
  const at=x=>on.length?on[Math.min(on.length-1,Math.floor(x*on.length))]/100:0;let a=0;const S=[],E=[];
  for(const x of w){S.push(at(a/tot));a+=x;E.push(Math.max(S.at(-1),Math.min(S.at(-1)+.3,at(a/tot))))}return {cs,S,E};
}

// Una frase intera con ElevenLabs, per la prova nelle impostazioni: stessa richiesta della conversazione
export async function elevenSample({key,voiceId,model,text}){
  const v=new Voice({elevenKey:key,voiceId,voiceModel:model},null),r=await v.request({plain:text,tags:[]},''),parts=[];
  for(const l of (await r.text()).split('\n')){const s=l.replace(/^data:\s*/,'').trim();if(s[0]!=='{')continue;const a=JSON.parse(s).audio_base64;if(a)parts.push(Uint8Array.from(atob(a),c=>c.charCodeAt(0)))}
  const b=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){b.set(p,o);o+=p.length}
  const n=b.length>>1,dv=new DataView(b.buffer),d=new Float32Array(n);for(let i=0;i<n;i++)d[i]=dv.getInt16(i*2,true)/32768;
  if(!n)throw new Error('ElevenLabs ha risposto senza audio.');return d;
}

export class Voice{
  constructor(cfg,avatar){this.cfg=cfg;this.avatar=avatar;this.jobs=[];this.gen=0;this.bad=new Set();this.onStart=this.onEnd=this.onLine=this.onTag=this.onError=()=>{};}
  unlock(){
    if(!this.ctx){
      const c=this.ctx=new AudioContext({latencyHint:'interactive'});
      this.an=c.createAnalyser();this.an.fftSize=512;this.buf=new Float32Array(512);
      this.pan=c.createPanner();Object.assign(this.pan,{panningModel:'HRTF',distanceModel:'inverse',refDistance:1.2,rolloffFactor:.8});
      this.an.connect(this.pan).connect(c.destination);
      this.avatar.audioTime=()=>this.fake?performance.now()/1000:c.currentTime-(c.outputLatency||0);
      this.avatar.audioLevel=()=>this.level();
    }
    this.ctx.resume();
  }
  level(){
    if(!this.speaking)return 0;if(this.fake)return this.fake.on?.12+.1*Math.abs(Math.sin(performance.now()/90)):0;
    this.an.getFloatTimeDomainData(this.buf);let s=0;for(const x of this.buf)s+=x*x;return Math.min(1,Math.sqrt(s/this.buf.length)*4.5);
  }
  spatial(head,cam){
    if(!this.ctx)return;const set=(p,v)=>{p.value=v},P=this.pan,L=this.ctx.listener,e=cam.matrixWorld.elements;
    set(P.positionX,head.x);set(P.positionY,head.y);set(P.positionZ,head.z);
    if(L.positionX){set(L.positionX,e[12]);set(L.positionY,e[13]);set(L.positionZ,e[14]);set(L.forwardX,-e[8]);set(L.forwardY,-e[9]);set(L.forwardZ,-e[10]);set(L.upX,e[4]);set(L.upY,e[5]);set(L.upZ,e[6]);}
  }
  // Mette in coda una frase; last chiude il turno
  say(text){
    const j={text,...splitTags(text)};
    // la frase parte subito verso Google, mentre lei dice ancora quella prima
    if(this.remote==='google'&&j.plain){this.gac??=new AbortController();j.pcm=googleSpeech({key:this.cfg.googleKey,voice:this.cfg.googleVoice,lang:this.cfg.lang,text:j.plain,tags:j.tags,signal:this.gac.signal});j.pcm.catch(()=>{});}
    this.jobs.push(j);this.pump();
  }
  finish(){this.jobs.push({last:true});this.pump();}
  stop(){this.gen++;this.jobs=[];this.ac?.abort();this.gac?.abort();this.gac=null;this.sources?.forEach(s=>{try{s.stop()}catch{}});this.sources=[];globalThis.speechSynthesis?.cancel();this.avatar.visemes=[];this.running=false;this.speaking=false;this.fake=null;}
  get remote(){
    const c=this.cfg;if(performance.now()<(this.brokenUntil||0))return null;
    return c.voiceProvider==='google'&&c.googleKey?'google':c.voiceProvider==='eleven'&&c.elevenKey&&c.voiceId?'eleven':null;
  }
  begin(){if(!this.speaking){this.speaking=true;this.onStart();}}
  async pump(){
    if(this.running)return;this.running=true;const gen=this.gen;this.sources=[];this.next=0;let prev='';
    while(gen===this.gen){
      const j=this.jobs.shift();
      if(!j){await new Promise(r=>setTimeout(r,25));continue}
      if(j.last){await this.drain(gen);break}
      try{
        const via=j.pcm?'google':this.remote==='eleven'?'eleven':null;if(via&&j.plain){
          try{if(via==='google')await this.playGoogle(j,gen);else await this.playEleven(j,prev,gen);prev=(prev+' '+j.plain).slice(-300);}
          catch(e){if(gen!==this.gen)return;if(e.name==='AbortError')return;this.brokenUntil=performance.now()+30000;this.onError(`Voce ${via==='google'?'Google':'ElevenLabs'} non disponibile: ${e.message} Uso la voce del dispositivo.`);await this.drain(gen);await this.playBrowser(j,gen);}
        }else await this.playBrowser(j,gen);
      }catch(e){this.onError('Voce: '+e.message)}
    }
    if(gen!==this.gen)return;this.running=false;this.speaking=false;this.fake=null;if(this.jobs.length){this.pump();return}this.onEnd();
  }
  async drain(gen){while(gen===this.gen&&this.next>this.ctx.currentTime)await new Promise(r=>setTimeout(r,40));}
  async request(j,prev){
    this.ac=new AbortController();const models=[this.cfg.voiceModel,'eleven_flash_v2_5','eleven_multilingual_v2'].filter((m,i,a)=>a.indexOf(m)===i&&!this.bad.has(m));let err;
    for(const m of models){
      const pre=tagged(m)?j.tags.map(t=>AUDIO_TAGS[t]).filter(Boolean).join(' '):'';
      const body={text:(pre?pre+' ':'')+j.plain,model_id:m,voice_settings:{stability:.42,similarity_boost:.8,style:.35,speed:.94}};
      if(!tagged(m)&&prev)body.previous_text=prev;
      const r=await eleven(`/text-to-speech/${this.cfg.voiceId}/stream/with-timestamps?output_format=pcm_24000`,{method:'POST',signal:this.ac.signal,headers:{'xi-api-key':this.cfg.elevenKey,'content-type':'application/json'},body:JSON.stringify(body)});
      if(r.ok)return r;err=await fail(r,'Text to Speech: Access');if(!['','piano'].includes(err.kind)||![400,402,403,404,422].includes(r.status))throw err;this.bad.add(m);
    }
    if(models.length)models.forEach(m=>this.bad.delete(m));throw err||new Error('nessun modello vocale disponibile.');
  }
  async playGoogle(j,gen){
    const c=this.ctx,pcm=await j.pcm;if(gen!==this.gen||!pcm.length)return;this.fake=null;
    const ab=c.createBuffer(1,pcm.length,24000);ab.copyToChannel(pcm,0);const s=c.createBufferSource();s.buffer=ab;s.connect(this.an);
    const at=Math.max(c.currentTime+.05,this.next+(this.next?.05:0));s.start(at);this.sources.push(s);this.next=at+ab.duration;
    const {cs,S,E}=estimateTimes(j.plain,pcm);this.avatar.visemes.push(...charsToVisemes(cs,S,E,at));
    setTimeout(()=>{if(gen!==this.gen)return;this.begin();this.onLine(j.plain);j.tags.forEach(t=>this.onTag(t))},Math.max(0,(at-c.currentTime)*1000));
    while(gen===this.gen&&this.next-c.currentTime>1)await new Promise(r=>setTimeout(r,50));
  }
  async playEleven(j,prev,gen){
    const c=this.ctx,r=await this.request(j,prev),rd=r.body.getReader(),dec=new TextDecoder();let buf='',carry=new Uint8Array(0),first=true,jobStart=0,sent=0,lastEnd=0,relative=false;
    const line=l=>{
      l=l.replace(/^data:\s*/,'').trim();if(!l||l[0]!=='{')return;const o=JSON.parse(l);if(!o.audio_base64&&!o.alignment)return;
      const bin=Uint8Array.from(atob(o.audio_base64||''),x=>x.charCodeAt(0)),all=new Uint8Array(carry.length+bin.length);all.set(carry);all.set(bin,carry.length);
      const n=all.length>>1;carry=all.slice(n*2);
      if(first){jobStart=Math.max(c.currentTime+.06,this.next+(this.next?.09:0));this.next=jobStart;first=false;
        const g=this.gen;setTimeout(()=>{if(g!==this.gen)return;this.begin();this.onLine(j.plain);j.tags.forEach(t=>this.onTag(t))},Math.max(0,(jobStart-c.currentTime)*1000));}
      const at=this.next;
      if(n){const dv=new DataView(all.buffer,0,n*2),ab=c.createBuffer(1,n,24000),d=ab.getChannelData(0);for(let i=0;i<n;i++)d[i]=dv.getInt16(i*2,true)/32768;
        const s=c.createBufferSource();s.buffer=ab;s.connect(this.an);const when=Math.max(at,c.currentTime+.01);s.start(when);this.sources.push(s);if(when>at)jobStart+=when-at;this.next=when+n/24000;}
      const a=o.alignment;
      if(a?.characters?.length){const S=a.character_start_times_seconds,E=a.character_end_times_seconds;
        // i tempi possono essere riferiti alla frase intera o al singolo pezzo
        if(sent>.2&&S[0]<lastEnd-.15)relative=true;const off=relative?sent:0;
        this.avatar.visemes.push(...charsToVisemes(a.characters,S,E,jobStart+off));lastEnd=off+E[E.length-1];}
      sent+=n/24000;
    };
    for(;;){const {done,value}=await rd.read();if(gen!==this.gen){rd.cancel();return}if(done)break;buf+=dec.decode(value,{stream:true});let i;while((i=buf.indexOf('\n'))>=0){line(buf.slice(0,i));buf=buf.slice(i+1)}}
    if(buf.trim())line(buf);
    // tiene al massimo circa due secondi di anticipo prima della frase dopo
    while(gen===this.gen&&this.next-c.currentTime>2.2)await new Promise(r=>setTimeout(r,60));
  }
  // Voce del dispositivo; se manca, restano sottotitoli e gesti
  async playBrowser(j,gen){
    this.fake={on:false};j.tags.forEach(t=>this.onTag(t));if(!j.plain)return;
    const syn=globalThis.speechSynthesis;let vs=syn?.getVoices()||[];
    if(syn&&!vs.length){await new Promise(r=>{syn.onvoiceschanged=r;setTimeout(r,600)});vs=syn.getVoices();}
    const it=vs.filter(v=>/^it/i.test(v.lang)),v=it.find(v=>/female|elsa|isabella|alice|federica|donna|google/i.test(v.name))||it[0];
    const cps=13.5,arm=()=>{this.begin();this.onLine(j.plain);this.fake.on=true;const t=performance.now()/1000,cs=[...j.plain];this.avatar.visemes=charsToVisemes(cs,cs.map((_,i)=>i/cps),cs.map((_,i)=>(i+1)/cps),t);};
    const secs=j.plain.length/cps;
    if(!v){this.begin();this.onLine(j.plain);await new Promise(r=>setTimeout(r,secs*1000+300));return}
    await new Promise(res=>{const u=new SpeechSynthesisUtterance(j.plain);u.voice=v;u.lang=v.lang;u.rate=.95;u.pitch=.92;let done=false;const end=()=>{if(!done){done=true;res()}};
      u.onstart=()=>gen===this.gen&&arm();u.onend=u.onerror=end;setTimeout(end,secs*2000+4000);syn.speak(u);});
    if(this.fake)this.fake.on=false;if(gen===this.gen)this.avatar.visemes=[];
  }
}

// ---------- ascolto ----------
const SR=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
const DENIED='Il permesso del microfono è negato. Esci e consentilo nelle impostazioni del sito, accanto all\'indirizzo.';
const micError=e=>e.name==='NotAllowedError'?DENIED:e.name==='NotFoundError'?'Non trovo nessun microfono.':'Il microfono non si apre: '+e.message;
// Il permesso va chiesto prima della realtà aumentata, dove la richiesta può non vedersi. true se è stato appena chiesto
export async function askMic(){
  try{
    if((await navigator.permissions.query({name:'microphone'})).state!=='prompt')return false;
    (await navigator.mediaDevices.getUserMedia({audio:true})).getTracks().forEach(t=>t.stop());return true;
  }catch{return false}
}
export class Ears{
  constructor(cfg){this.cfg=cfg;this.on=false;this.paused=false;this.native=!!SR;this.reason='';this.onText=this.onPartial=this.onError=this.onChange=()=>{};}
  get mode(){return this.native?'browser':this.cfg.elevenKey?'eleven':'none'}
  async start(){
    if(this.on)return true;this.reason='';this.fails=0;
    // un tentativo chiesto dalla persona riparte dal riconoscimento del browser, se non c'è altro
    if(!this.native&&!this.cfg.elevenKey)this.native=!!SR;
    if(this.mode==='none'){this.fail('Questo browser non ha il riconoscimento vocale. Aggiorna il visore, oppure inserisci la chiave ElevenLabs, che trascrive la voce.');return false}
    this.on=true;this.paused=false;
    if(this.native){this.listen();return true}
    return this.useMic();
  }
  async useMic(){
    try{await this.openMic()}catch(e){if(this.on)this.fail(micError(e));return false}
    if(!this.on){this.stop();return false}   // spento mentre il visore chiedeva il permesso
    return true;
  }
  // Smette di ascoltare e ricorda il perché, così si può mostrare finché non si riprova
  fail(why){this.on=false;this.reason=why;this.onError(why);this.onChange()}
  stop(){this.on=false;this.rec?.abort();this.rec=null;this.mic?.getTracks().forEach(t=>t.stop());this.mic=null;this.mc?.close();this.mc=null;}
  pause(){this.paused=true;this.rec?.abort();this.cap=null;}
  resume(){if(!this.paused)return;this.paused=false;if(this.on&&this.native)this.listen();}
  listen(){
    if(this.rec||!this.on||this.paused)return;const r=this.rec=new SR();r.lang=this.cfg.lang||'it-IT';r.continuous=false;r.interimResults=true;const t0=performance.now();let final='';
    r.onresult=e=>{let p='';final='';for(const x of e.results){if(x.isFinal)final+=x[0].transcript;else p+=x[0].transcript}if(p)this.onPartial(p)};
    r.onerror=e=>{
      if(['no-speech','aborted'].includes(e.error))return;
      if(e.error==='not-allowed'){this.fail(DENIED);return}
      const now=performance.now();this.fails=now-(this.failAt||-1e9)>60000?1:(this.fails||0)+1;this.failAt=now;
      if(this.fails>2||/service|language/.test(e.error)){this.native=false;
        if(this.cfg.elevenKey)this.useMic();   // resta accesa: cambia solo chi trascrive
        else this.fail(`Il riconoscimento vocale del browser non funziona: ${{network:'il servizio non risponde','audio-capture':'non trova il microfono','language-not-supported':'manca la lingua scelta'}[e.error]||e.error}. Con la chiave ElevenLabs posso usare il loro.`);}
    };
    r.onend=()=>{if(this.rec===r)this.rec=null;const s=final.trim();if(s&&!this.paused){this.fails=0;this.onText(s)}
      if(this.on&&this.native&&!this.paused)setTimeout(()=>this.listen(),performance.now()-t0<400?800:80)};
    try{r.start()}catch(e){this.rec=null;this.onError('Ascolto: '+e.message)}
  }
  async openMic(){
    this.mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const c=this.mc=new AudioContext({sampleRate:16000});c.resume().catch(()=>{});
    const src='registerProcessor("cap",class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1600);this.n=0}process(i){const x=i[0][0];if(x)for(const v of x){this.b[this.n++]=v;if(this.n===1600){this.port.postMessage(this.b.slice());this.n=0}}return true}})';
    await c.audioWorklet.addModule(URL.createObjectURL(new Blob([src],{type:'text/javascript'})));
    const n=new AudioWorkletNode(c,'cap');c.createMediaStreamSource(this.mic).connect(n);let floor=.004,pre=[];
    n.port.onmessage=({data})=>{ // blocchi da 100 ms
      if(this.paused||!this.on){pre=[];this.cap=null;return}
      let s=0;for(const v of data)s+=v*v;const rms=Math.sqrt(s/data.length),loud=rms>Math.max(.012,floor*3);
      if(!this.cap){floor=floor*.95+rms*.05;pre.push(data);if(pre.length>5)pre.shift();this.hot=loud?(this.hot||0)+1:0;if(this.hot>=2){this.cap={b:pre,q:0};pre=[];this.onPartial('…')}}
      else{const k=this.cap;k.b.push(data);k.q=loud?0:k.q+1;if(k.q>=9||k.b.length>250){this.cap=null;this.hot=0;if(k.b.length-k.q>6)this.transcribe(k.b)}}
    };
  }
  async transcribe(blocks){
    const n=blocks.length*1600,b=new DataView(new ArrayBuffer(44+n*2)),w=(o,s)=>[...s].forEach((c,i)=>b.setUint8(o+i,c.charCodeAt(0)));
    w(0,'RIFF');b.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);b.setUint32(24,16000,true);b.setUint32(28,32000,true);b.setUint16(32,2,true);b.setUint16(34,16,true);w(36,'data');b.setUint32(40,n*2,true);
    let o=44;for(const x of blocks)for(const v of x){b.setInt16(o,Math.max(-1,Math.min(1,v))*32767,true);o+=2}
    const f=new FormData();f.append('model_id','scribe_v2');f.append('language_code',(this.cfg.lang||'it').slice(0,2));f.append('tag_audio_events','false');f.append('file',new Blob([b.buffer],{type:'audio/wav'}),'voce.wav');
    try{const r=await eleven('/speech-to-text',{method:'POST',headers:{'xi-api-key':this.cfg.elevenKey},body:f});if(!r.ok)throw await fail(r,'Speech to Text: Access');const t=(await r.json()).text?.trim();if(t&&!this.paused)this.onText(t);}
    catch(e){this.onError('Trascrizione: '+e.message)}
  }
}
