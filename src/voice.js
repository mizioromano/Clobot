import {charsToVisemes} from './avatar.js';
const API='https://api.elevenlabs.io/v1';
const AUDIO_TAGS={sussurra:'[whispers]',sospira:'[sighs]',ride:'[laughs softly]'};
const tagged=m=>/v3|v4/.test(m);
export const splitTags=s=>({tags:[...s.matchAll(/\[([^\]]+)\]/g)].map(m=>m[1].trim().toLowerCase()),plain:s.replace(/\[[^\]]*\]\s*/g,'').trim()});
async function fail(r){let d='';try{const j=await r.json();d=j.detail?.message||(typeof j.detail==='string'?j.detail:JSON.stringify(j.detail||j))}catch{}const e=new Error(d||r.statusText);e.status=r.status;return e;}

export async function listVoices(key){
  const r=await fetch(API+'/voices',{headers:{'xi-api-key':key}});if(!r.ok)throw await fail(r);
  const score=v=>{const s=(v.name+' '+(v.description||'')+' '+JSON.stringify(v.labels||{})).toLowerCase();
    return (/"gender":"female"/.test(s)?20:0)+(/sensual|sultry|seduct|sexy|velvet/.test(s)?12:0)+(/warm|soft|smooth|intimate|calm|breathy|husky/.test(s)?5:0)+(/ital/.test(s)?8:0)+(/child|kid|cartoon|"age":"old"/.test(s)?-20:0)};
  return (await r.json()).voices.map(v=>({id:v.voice_id,name:v.name,info:[v.labels?.gender,v.labels?.accent,v.labels?.descriptive||v.labels?.description].filter(Boolean).join(', '),preview:v.preview_url,s:score(v)})).sort((a,b)=>b.s-a.s);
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
  say(text){this.jobs.push({text,...splitTags(text)});this.pump();}
  finish(){this.jobs.push({last:true});this.pump();}
  stop(){this.gen++;this.jobs=[];this.ac?.abort();this.sources?.forEach(s=>{try{s.stop()}catch{}});this.sources=[];globalThis.speechSynthesis?.cancel();this.avatar.visemes=[];this.running=false;this.speaking=false;this.fake=null;}
  get eleven(){return this.cfg.elevenKey&&this.cfg.voiceId&&!this.broken}
  begin(){if(!this.speaking){this.speaking=true;this.onStart();}}
  async pump(){
    if(this.running)return;this.running=true;const gen=this.gen;this.sources=[];this.next=0;let prev='';
    while(gen===this.gen){
      const j=this.jobs.shift();
      if(!j){await new Promise(r=>setTimeout(r,25));continue}
      if(j.last){await this.drain(gen);break}
      try{
        if(this.eleven&&j.plain){
          try{await this.playEleven(j,prev,gen);prev=(prev+' '+j.plain).slice(-300);}
          catch(e){if(gen!==this.gen)return;if(e.name==='AbortError')return;this.broken=true;this.onError('Voce ElevenLabs non disponibile: '+e.message+' Uso la voce del browser.');await this.drain(gen);await this.playBrowser(j,gen);}
        }else await this.playBrowser(j,gen);
      }catch(e){this.onError('Voce: '+e.message)}
    }
    if(gen!==this.gen)return;this.running=false;this.speaking=false;this.fake=null;this.onEnd();
  }
  async drain(gen){while(gen===this.gen&&this.next>this.ctx.currentTime)await new Promise(r=>setTimeout(r,40));}
  async request(j,prev){
    this.ac=new AbortController();const models=[this.cfg.voiceModel,'eleven_flash_v2_5','eleven_multilingual_v2'].filter((m,i,a)=>a.indexOf(m)===i&&!this.bad.has(m));let err;
    for(const m of models){
      const pre=tagged(m)?j.tags.map(t=>AUDIO_TAGS[t]).filter(Boolean).join(' '):'';
      const body={text:(pre?pre+' ':'')+j.plain,model_id:m,voice_settings:{stability:.42,similarity_boost:.8,style:.35,speed:.94}};
      if(!tagged(m)&&prev)body.previous_text=prev;
      const r=await fetch(`${API}/text-to-speech/${this.cfg.voiceId}/stream/with-timestamps?output_format=pcm_24000`,{method:'POST',signal:this.ac.signal,headers:{'xi-api-key':this.cfg.elevenKey,'content-type':'application/json'},body:JSON.stringify(body)});
      if(r.ok)return r;err=await fail(r);if(![400,403,404,422].includes(r.status))throw err;this.bad.add(m);
    }
    if(models.length)models.forEach(m=>this.bad.delete(m));throw err||new Error('nessun modello vocale disponibile.');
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
export class Ears{
  constructor(cfg){this.cfg=cfg;this.on=false;this.paused=false;this.native=!!SR;this.onText=this.onPartial=this.onError=()=>{};}
  get mode(){return this.native?'browser':this.cfg.elevenKey?'eleven':'none'}
  async start(){
    if(this.on)return true;
    if(this.mode==='none'){this.onError('Questo browser non ha il riconoscimento vocale. Aggiorna il visore, oppure inserisci la chiave ElevenLabs, che trascrive la voce.');return false}
    this.on=true;this.paused=false;
    if(this.native)this.listen();else{try{await this.openMic()}catch(e){this.on=false;this.onError('Microfono non disponibile: '+e.message);return false}}
    return true;
  }
  stop(){this.on=false;this.rec?.abort();this.rec=null;this.mic?.getTracks().forEach(t=>t.stop());this.mic=null;this.mc?.close();this.mc=null;}
  pause(){this.paused=true;this.rec?.abort();this.cap=null;}
  resume(){if(!this.paused)return;this.paused=false;if(this.on&&this.native)this.listen();}
  listen(){
    if(this.rec||!this.on||this.paused)return;const r=this.rec=new SR();r.lang=this.cfg.lang||'it-IT';r.continuous=false;r.interimResults=true;const t0=performance.now();let final='';
    r.onresult=e=>{let p='';final='';for(const x of e.results){if(x.isFinal)final+=x[0].transcript;else p+=x[0].transcript}if(p)this.onPartial(p)};
    r.onerror=e=>{
      if(['no-speech','aborted'].includes(e.error))return;
      if(e.error==='not-allowed'){this.on=false;this.onError('Permesso del microfono negato. Consentilo nelle impostazioni del sito.');return}
      this.fails=(this.fails||0)+1;
      if(this.fails>2||/service|language/.test(e.error)){this.native=false;this.on=false;
        if(this.cfg.elevenKey)setTimeout(()=>this.start(),50);else this.onError(`Il riconoscimento vocale del browser non funziona (${e.error}). Con la chiave ElevenLabs posso usare il loro.`);}
    };
    r.onend=()=>{if(this.rec===r)this.rec=null;const s=final.trim();if(s&&!this.paused){this.fails=0;this.onText(s)}
      if(this.on&&this.native&&!this.paused)setTimeout(()=>this.listen(),performance.now()-t0<400?800:80)};
    try{r.start()}catch(e){this.rec=null;this.onError('Ascolto: '+e.message)}
  }
  async openMic(){
    this.mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const c=this.mc=new AudioContext({sampleRate:16000});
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
    try{const r=await fetch(API+'/speech-to-text',{method:'POST',headers:{'xi-api-key':this.cfg.elevenKey},body:f});if(!r.ok)throw await fail(r);const t=(await r.json()).text?.trim();if(t&&!this.paused)this.onText(t);}
    catch(e){this.onError('Trascrizione: '+e.message)}
  }
}
