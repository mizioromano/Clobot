import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {lights} from './look.js';
import {Avatar,STATE_COLORS} from './avatar.js';
import {Brain,Splitter,explain} from './brain.js';
import {localModels,localChat} from './local.js';
import {Room} from './room.js';
import {Voice,Ears,listVoices,elevenSample,googleSpeech,googleUsage,GOOGLE_VOICES,askMic} from './voice.js';

const $=id=>document.getElementById(id),CFG='clobot.config';
const cfg=Object.assign({name:'Clo',style:'',claudeKey:'',brain:'claude',localUrl:'',localModel:'',localKey:'',model:'claude-haiku-5-5',voiceProvider:'',googleKey:'',googleVoice:'Sulafat',elevenKey:'',voiceId:'',voiceModel:'eleven_v4_turbo',lang:'it-IT',subs:true,hair:true,room:true,outline:false},JSON.parse(localStorage.getItem(CFG)||'{}'));
// chi aveva già salvato le impostazioni con il vecchio modello di base passa a Haiku una volta sola
if(!cfg.haikuDefault){cfg.model='claude-haiku-5-5';cfg.haikuDefault=true;if(localStorage.getItem(CFG))localStorage.setItem(CFG,JSON.stringify(cfg));}
// Google vale solo se c'è la sua chiave: senza, si parte da ElevenLabs
if(cfg.voiceProvider==='google'&&!cfg.googleKey)cfg.voiceProvider='';
cfg.voiceProvider||=cfg.googleKey&&!cfg.elevenKey?'google':'eleven';
const hasBrain=()=>cfg.brain==='local'?!!(cfg.localUrl&&cfg.localModel):!!cfg.claudeKey;
const save=()=>localStorage.setItem(CFG,JSON.stringify(cfg));

// ---------- scena ----------
const renderer=new THREE.WebGLRenderer({canvas:$('scene'),antialias:true,alpha:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.xr.enabled=true;renderer.xr.setReferenceSpaceType('local-floor');
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(32,1,.05,40);
const light=lights(scene,renderer);
const orbit=new OrbitControls(camera,renderer.domElement);orbit.enablePan=false;orbit.enableDamping=true;orbit.maxPolarAngle=1.62;
function frame(){const w=innerWidth,h=innerHeight,tall=h>w;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();
  if(tall){camera.position.set(.2,1.5,3.1);orbit.target.set(0,1.08,0)}else{camera.position.set(.35,1.5,3);orbit.target.set(0,1.18,0)}
  orbit.minDistance=.6;orbit.maxDistance=5;orbit.update();}
frame();addEventListener('resize',()=>{if(!renderer.xr.isPresenting)frame()});

const avatar=new Avatar(),voice=new Voice(cfg,avatar),ears=new Ears(cfg),brain=new Brain(cfg),room=new Room();scene.add(room.group);

// sottotitoli nello spazio, accanto a lei
const subC=document.createElement('canvas');subC.width=1024;subC.height=320;const subT=new THREE.CanvasTexture(subC);subT.colorSpace=THREE.SRGBColorSpace;
const sub=new THREE.Mesh(new THREE.PlaneGeometry(.8,.25),new THREE.MeshBasicMaterial({map:subT,transparent:true,depthWrite:false,toneMapped:false}));sub.visible=false;scene.add(sub);
const STATE_TXT={idle:'',listening:'Ti ascolto',thinking:'Sto pensando',speaking:''};
// Quando non ascolta dice perché e come rimediare
const deaf=()=>state==='idle'&&placed&&!(talkOn&&ears.on);
const deafWhy=()=>(ears.reason?ears.reason+' Per riprovare':'Per parlarmi')+' punta il raggio su di me e premi il grilletto.';
let line='';
function drawSub(){
  const g=subC.getContext('2d'),W=1024,H=320,col='#'+new THREE.Color(STATE_COLORS[state]).getHexString();g.clearRect(0,0,W,H);
  const D=deaf()?44:56;g.font=`600 ${D*.75}px system-ui,sans-serif`;const rows=[];let r='';for(const w of (deaf()?deafWhy():line).split(' ')){if(g.measureText(r+w).width>W-110){rows.push(r);r=''}r+=w+' '}if(r.trim())rows.push(r);const show=rows.slice(D<50?-5:-4);
  const st=deaf()?(ears.reason?'Non ti sento':'Microfono spento'):STATE_TXT[state],n=show.length+(st?1:0);if(!n){subT.needsUpdate=true;return}
  const h=Math.min(H,n*D+48);g.fillStyle='rgba(12,15,20,.78)';g.beginPath();g.roundRect(8,8,W-16,h-16,34);g.fill();g.textBaseline='middle';let y=24+D/2;
  if(st){g.fillStyle=col;g.beginPath();g.arc(56,y,10,0,7);g.fill();g.fillText(st,82,y);y+=D}
  g.fillStyle='#f2f5f8';for(const s of show){g.fillText(s,50,y);y+=D}subT.needsUpdate=true;
}

// ---------- dialogo ----------
let state='idle',talkOn=false,ready=false;
function setState(s){state=s;avatar.setState(s);document.body.dataset.state=s;$('stateText').textContent={idle:ears.reason?'Non ti sento':'Pronta',listening:'Ti ascolto',thinking:'Sto pensando',speaking:'Sto parlando'}[s];drawSub();}
function caption(t,who='lei'){line=t;$('caption').textContent=t;$('caption').dataset.who=who;drawSub();}
function note(t){$('note').textContent=t;$('note').hidden=!t;if(t&&renderer.xr.isPresenting)caption(t);}
let placed=true;
const afterTurn=()=>{if(talkOn&&ears.on){ears.resume();setState('listening')}else setState('idle')};
let turn=0;
async function hear(text){
  if(!ready)return;const my=++turn;interrupt(false);voice.unlock();note('');ears.pause();caption(text,'tu');setState('thinking');avatar.heed();
  if(!hasBrain()){for(const s of ['[sorride] Ti ho sentito.','Per risponderti davvero ho bisogno del mio cervello: apri le impostazioni e scegli chi mi fa pensare: Claude, con la sua chiave, oppure un modello locale.'])voice.say(s);voice.finish();return}
  const sp=new Splitter(s=>my===turn&&voice.say(s));
  try{const r=await brain.ask(text,d=>my===turn&&sp.push(d),placeText(text));if(my!==turn||r===null)return;sp.end();voice.finish();}
  catch(e){if(my!==turn)return;const m=explain(e);note(m);voice.say('[triste] '+m);voice.finish();}
}
function interrupt(back=true){brain.abort();voice.stop();if(back){turn++;afterTurn()}}
voice.onStart=()=>{ears.pause();setState('speaking')};
voice.onLine=t=>{caption(t);avatar.feel(t)};
voice.onEnd=()=>setTimeout(()=>{if(!voice.speaking&&state!=='thinking')afterTurn()},250);
voice.onError=note;
// i [corpo] della stessa risposta si accodano, quello di una risposta nuova sostituisce
let bodyTurn=-1;
// un marcatore sbagliato si ignora, la conversazione continua
voice.onTag=t=>{try{doTag(t)}catch(e){console.warn('marcatore ignorato',t,e)}};
const doTag=t=>{if(/^viso\b/.test(t))avatar.setFace(t);else if(/^corpo\b/.test(t)){avatar.move(t,bodyTurn===turn);bodyTurn=turn}else if(t.startsWith('vai:'))goTo(t.slice(4));else if(/^siediti\b/.test(t))sitOn(t.slice(8));else if(t==='alzati'){if(avatar.seated)avatar.body.rise();else avatar.body.stop()}else if(t==='mostra')showRoom();else if(t==='guardami')avatar.faceUser();else if(t==='vieni')approach(1.0);else if(t==='allontanati')approach(2.3);else if(t==='sussurra')avatar.setExpression('seducente',6);else avatar.gesture(t)};
ears.onText=hear;ears.onPartial=t=>caption(t,'tu');ears.onError=note;
ears.onChange=()=>{if(!ears.on)talkOn=false;syncMic();if(state==='listening'||state==='idle')afterTurn()};
async function startEars(){
  note('');talkOn=await ears.start();syncMic();
  // la richiesta del permesso può durare più del saluto: conta che cosa sta facendo adesso
  if(talkOn&&(!placed||state==='speaking'||state==='thinking'))ears.pause();else if(placed&&state!=='speaking'&&state!=='thinking')afterTurn();
}
async function toggleMic(on=!(talkOn&&ears.on)){voice.unlock();if(on)await startEars();else{talkOn=false;ears.reason='';ears.stop();if(state==='listening'||state==='idle')setState('idle');syncMic()}}
function syncMic(){$('mic').setAttribute('aria-pressed',talkOn);$('mic').querySelector('span').textContent=talkOn?'Smetti di ascoltare':'Parla con lei'}
function greet(){
  voice.unlock();setTimeout(()=>avatar.gesture('saluta'),900);
  for(const s of [`[sorride] Ciao, sono ${cfg.name}.`,hasBrain()?'[seducente] Finalmente. Cominciavo a pensare che volessi farmi aspettare.':'Il corpo è pronto. Per farmi pensare e parlare davvero, inserisci le chiavi nelle impostazioni.'])voice.say(s);voice.finish();
}

// ---------- realtà aumentata ----------
const vp=new THREE.Vector3(),vd=new THREE.Vector3(),vh=new THREE.Vector3();
const viewer=()=>renderer.xr.isPresenting?renderer.xr.getCamera():camera;
function approach(d){viewer().getWorldPosition(vp);vd.copy(avatar.root.position).sub(vp).setY(0);if(vd.lengthSq()<.01)vd.set(0,0,-1);vd.normalize().multiplyScalar(d);if(renderer.xr.isPresenting){vd.add(vp);walk([vd.x,vd.z])}}
const here=()=>[avatar.root.position.x,avatar.root.position.z],me=()=>{viewer().getWorldPosition(vp);return [vp.x,vp.z]};
// Con la scansione aggira gli ostacoli, senza va dritta
function walk(to){const u=me();if(!room.grid){avatar.walkPath([to]);return}const p=room.path(here(),to,u);if(p?.length)avatar.walkPath(p)}
function goTo(name){const it=room.find(name);if(!it)return;const p=room.pathTo(it,here(),me());if(p?.length)avatar.walkPath(p)}
// Si siede sul mobile chiesto, o sul posto più vicino. Se non c'è, resta in piedi: lo dice a parole il cervello
function sitOn(name){const it=room.findSeat(name,here()),s=it&&room.grid&&room.seat(it,here(),me());if(!s)return false;avatar.sitOn(s,room.path(here(),[s.x,s.z],me())||[]);return true}
avatar.onSeat=s=>room.sitting(s);
let showUntil=0;
function showRoom(){showUntil=performance.now()+20000;if(!room.names.length)note(room.known?'Dalla scansione non ricevo nessun mobile, solo la forma della stanza. Rifai la scansione dello spazio dalle impostazioni del visore e aggiungi i mobili.':'Non ricevo la scansione della stanza. Controlla che il sito abbia il permesso per i dati spaziali.')}
// Quello che Claude sa della stanza. Le posizioni servono solo se la persona ne parla
const WHERE=/\b(dove|dov|destra|sinistra|dietro|davanti|vicin|accanto|stanza|mobil|arred|vedi|vai|sied|sedi)|divan|sedi[ae]|letto|tavol|scrivani|poltron|port[ae]\b|finestr/i;
function placeText(text=''){if(!renderer.xr.isPresenting)return '';if(!room.known)return 'In questo momento non vedi la stanza e non sai dove siano i mobili.';const u=me();viewer().getWorldDirection(vd);return room.describe(u,Math.atan2(vd.x,vd.z),here(),WHERE.test(text))+(avatar.seated?` Sei seduta: ${avatar.seated.it.name}.`:'')}
let session=null,arAt=0,asked=false;
async function enterAR(){
  try{
    voice.unlock();
    if(await askMic()&&navigator.userActivation&&!navigator.userActivation.isActive){note('Il microfono è pronto. Premi di nuovo per entrare.');return}
    session=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['local-floor'],optionalFeatures:['hand-tracking','dom-overlay',...(cfg.room?['plane-detection','mesh-detection']:[])],domOverlay:{root:$('hud')}});
    placed=false;arAt=0;floor.constant=0;asked=false;room.clear();room.lines.visible=cfg.outline;scene.background=null;avatar.root.visible=false;document.body.classList.add('ar');
    session.addEventListener('end',()=>{session=null;room.clear();document.body.classList.remove('ar');avatar.root.visible=true;avatar.u.uReveal.value=99;avatar.revealing=false;avatar.place(new THREE.Vector3(),0);sub.visible=false;reticle.visible=false;interrupt(false);turn++;toggleMic(false);setState('idle');frame()});
    renderer.xr.setFoveation(.4);await renderer.xr.setSession(session);document.body.classList.toggle('overlay',!!session.domOverlayState);
    if(!(talkOn&&ears.on))await startEars();
  }catch(e){document.body.classList.remove('ar');note('Non riesco ad avviare la realtà aumentata: '+e.message)}
}
const reticle=new THREE.Mesh(new THREE.RingGeometry(.09,.11,40).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({color:0x7fe3ff,transparent:true,opacity:.8,toneMapped:false}));reticle.visible=false;scene.add(reticle);
const ray=new THREE.Raycaster(),floor=new THREE.Plane(new THREE.Vector3(0,1,0),0),body=new THREE.Box3(),pt=new THREE.Vector3(),mr=new THREE.Matrix4();
function aim(c){
  mr.extractRotation(c.matrixWorld);ray.ray.origin.setFromMatrixPosition(c.matrixWorld);ray.ray.direction.set(0,0,-1).applyMatrix4(mr);
  body.min.copy(avatar.root.position).add(vd.set(-.3,.05,-.3));body.max.copy(avatar.root.position).add(vd.set(.3,1.85,.3));
  if(ray.ray.intersectBox(body,pt))return 'lei';
  return ray.ray.intersectPlane(floor,pt)&&pt.distanceTo(ray.ray.origin)<6?'pavimento':null;
}
const hands=[0,1].map(i=>{const c=renderer.xr.getController(i);scene.add(c);
  c.addEventListener('connected',e=>c.userData.src=e.data);c.addEventListener('disconnected',()=>c.userData.src=null);
  c.addEventListener('select',()=>{const h=aim(c);if(h==='lei'){if(state==='speaking'||state==='thinking')interrupt();else toggleMic()}else if(h==='pavimento')walk([pt.x,pt.z])});return c});

const clock=new THREE.Clock();let slow=0,moved='';
// Pavimento vero, letto dalla scansione
function floorAt(y){floor.constant=-y;avatar.root.position.y=y;for(const q of [avatar.target,...(avatar.path||[])])if(q)q.y=y}
renderer.setAnimationLoop((time,xrFrame)=>{
  const dt=clock.getDelta(),cam=viewer(),xr=renderer.xr.isPresenting;
  if(!ready){renderer.render(scene,camera);return}
  if(xr&&cfg.room){
    arAt||=time;
    if(room.update(xrFrame,renderer.xr.getReferenceSpace(),time)){floorAt(room.floor);if(avatar.seated)room.sitting(avatar.seated)}
    // si sposta solo se un mobile le sta davvero addosso, non per i piccoli aggiustamenti della scansione
    if(placed&&room.grid&&!avatar.target&&!avatar.body.active&&!avatar.seatPlan&&moved!==room.sig){moved=room.sig;if(room.grid.blocked(...here())){const e=room.path(here(),here(),me())?.at(-1);if(e&&Math.hypot(e[0]-here()[0],e[1]-here()[1])>.2)walk(here())}}
    room.feet.value.copy(avatar.root.position);if(!avatar.seated&&!avatar.body.active&&room.reach.value>.2)room.sitting(null);
    room.lines.visible=cfg.outline||time<showUntil;
    if(!room.known&&!asked&&time-arAt>9000&&state!=='speaking'){asked=true;note('Non ricevo la scansione della stanza. Controlla che il sito abbia il permesso per i dati spaziali.')}
  }
  // aspetta un attimo la scansione, così non compare dentro un mobile
  if(xr&&!placed&&(!cfg.room||room.known||time-arAt>1800)){cam.getWorldPosition(vp);if(vp.y>.3||++slow>60){
      cam.getWorldDirection(vd).setY(0);if(vd.lengthSq()<.01)vd.set(0,0,-1);vd.normalize();
      let sp=[vp.x+vd.x*1.7,vp.z+vd.z*1.7];if(room.grid)sp=room.path([vp.x,vp.z],sp)?.at(-1)||sp;
      avatar.place(new THREE.Vector3(sp[0],-floor.constant,sp[1]),Math.atan2(vp.x-sp[0],vp.z-sp[1]));avatar.root.visible=true;avatar.reveal();placed=true;slow=0;setTimeout(greet,1900);}}
  if(!xr)orbit.update();
  avatar.update(dt,cam);light.follow(avatar.root,dt);avatar.headWorld(vh);vh.y+=.05;voice.spatial(vh,cam);
  if(xr&&placed){
    cam.getWorldPosition(vp);sub.visible=cfg.subs&&(line||state!=='speaking')&&!document.body.classList.contains('overlay');
    vd.copy(vp).sub(avatar.root.position).setY(0).normalize();
    sub.position.lerp(pt.copy(avatar.root.position).add(vh.set(vd.x*.32,avatar.seated?.42:.92,vd.z*.32)),1-Math.exp(-dt*6));sub.lookAt(vp);
    reticle.visible=false;for(const c of hands)if(c.userData.src?.targetRayMode==='tracked-pointer'&&aim(c)==='pavimento'){reticle.position.copy(pt).setY(.006-floor.constant);reticle.visible=true}
  }
  renderer.render(scene,camera);
});

// ---------- interfaccia ----------
$('ar').onclick=enterAR;$('exit').onclick=()=>session?.end();$('mic').onclick=()=>toggleMic();
$('ask').onsubmit=e=>{e.preventDefault();const t=$('text').value.trim();if(!t)return;$('text').value='';hear(t)};
$('stop').onclick=()=>{avatar.body.stop();avatar.viso.stop();interrupt()};
const dlg=$('settings'),F=['name','style','brain','localUrl','localModel','localKey','claudeKey','model','voiceProvider','googleKey','googleVoice','elevenKey','voiceModel','lang'];
$('open').onclick=()=>{for(const k of F)$('f_'+k).value=cfg[k];$('f_subs').checked=cfg.subs;$('f_hair').checked=cfg.hair;$('f_room').checked=cfg.room;$('f_outline').checked=cfg.outline;showProvider();showBrain();$('localNote').textContent='';$('usage').textContent=`Questo mese, da questo browser: ${googleUsage().toLocaleString('it-IT')} caratteri su 1.000.000 gratuiti.`;dlg.showModal();loadVoices()};
$('f_googleVoice').replaceChildren(...GOOGLE_VOICES.map(([n,d])=>new Option(`${n}, ${d}`,n)));
function showProvider(){const v=$('f_voiceProvider').value;$('g_google').hidden=v!=='google';$('g_eleven').hidden=v!=='eleven'}
$('f_voiceProvider').onchange=showProvider;
function showBrain(){const l=$('f_brain').value==='local';$('g_local').hidden=!l;$('g_claude').hidden=l}
$('f_brain').onchange=showBrain;$('origin').textContent=location.origin;
// La prova chiede anche il permesso per la rete locale, che in realtà aumentata non si vedrebbe
$('testLocal').onclick=async()=>{
  const out=$('localNote'),c={localUrl:$('f_localUrl').value.trim(),localModel:$('f_localModel').value.trim(),localKey:$('f_localKey').value.trim()};
  $('testLocal').disabled=true;out.textContent='Cerco il server…';
  try{
    const L=await localModels(c).catch(e=>{if(e.status)return [];throw e});$('localList').replaceChildren(...L.map(n=>new Option(n)));
    if(!c.localModel){if(L.length===1)c.localModel=$('f_localModel').value=L[0];else{out.textContent=L.length?`Il server risponde. Scrivi uno di questi modelli: ${L.join(', ')}.`:'Il server risponde, ma non ha modelli. Scaricane uno sul PC.';return}}
    out.textContent='Il server risponde. Aspetto il modello, la prima volta può volerci un minuto…';let t0=performance.now(),first=0;
    await localChat(c,[{role:'user',content:'Rispondi solo con: ciao'}],{max:200,signal:AbortSignal.timeout(180000),onText:()=>first||=performance.now()-t0});
    out.textContent=`Funziona. Prima parola dopo ${(first/1000).toLocaleString('it-IT',{maximumFractionDigits:1})} secondi. Premi Salva.`;
  }catch(e){out.textContent=e.name==='TimeoutError'?'Il modello non ha risposto entro tre minuti. Forse è troppo grande per il PC.':e.message}
  finally{$('testLocal').disabled=false}
};
let voices=[],voicesFor='',loading=0;
async function loadVoices(){
  const key=$('f_elevenKey').value.trim(),sel=$('f_voiceId'),out=$('voiceNote'),my=++loading;
  voices=[];voicesFor='';sel.replaceChildren();sel.disabled=true;$('preview').disabled=true;$('reload').disabled=!key;
  if(!key){out.textContent='Inserisci la chiave per vedere le voci.';return}
  out.textContent='Carico le voci…';
  try{
    const v=await listVoices(key);if(my!==loading)return;voices=v;voicesFor=key;
    if(!v.length){out.textContent='Nel tuo account ElevenLabs non c\'è ancora nessuna voce. Aggiungine una su elevenlabs.io e premi Ricarica le voci.';return}
    sel.replaceChildren(...v.map(x=>new Option(x.name+(x.info?` (${x.info})`:''),x.id)));sel.value=v.some(x=>x.id===cfg.voiceId)?cfg.voiceId:v[0].id;sel.disabled=$('preview').disabled=false;
    out.textContent=`${v.length===1?'Una voce':v.length+' voci'} nel tuo account. In cima quelle femminili più calde. Premi Ascolta per provarla.`;
  }catch(e){if(my===loading)out.textContent='Non riesco a leggere le voci: '+e.message}
}
let typing;$('f_elevenKey').oninput=()=>{clearTimeout(typing);typing=setTimeout(loadVoices,500)};$('reload').onclick=loadVoices;
let prev;
function playSample(d){const c=voice.ctx,b=c.createBuffer(1,d.length,24000);b.copyToChannel(d,0);const s=c.createBufferSource();s.buffer=b;s.connect(c.destination);s.start();prev={pause:()=>{try{s.stop()}catch{}}}}
const sampleText=()=>`Ciao, sono ${$('f_name').value.trim()||'Clo'}. Vieni più vicino, ho voglia di parlare con te.`;
$('preview').onclick=async()=>{
  const out=$('voiceNote');prev?.pause();voice.unlock();out.textContent='Preparo la voce…';$('preview').disabled=true;
  try{playSample(await elevenSample({key:$('f_elevenKey').value.trim(),voiceId:$('f_voiceId').value,model:$('f_voiceModel').value,text:sampleText()}));out.textContent='La voce funziona. Se non la senti, alza il volume del dispositivo. Poi premi Salva.'}
  catch(e){out.textContent='Non riesco a farla parlare: '+e.message}
  $('preview').disabled=!voices.length;
};
// chiave salvata prima che le voci fossero caricate: sceglie da sola la prima
async function pickVoice(){
  if(cfg.voiceProvider!=='eleven'||!cfg.elevenKey||cfg.voiceId)return;const key=cfg.elevenKey;
  try{const v=await listVoices(key);if(cfg.elevenKey!==key||cfg.voiceId)return;if(!v.length)throw new Error('nel tuo account non c\'è nessuna voce.');cfg.voiceId=v[0].id;save();apply()}
  catch(e){note('Voce ElevenLabs non attiva: '+e.message)}
}
$('forget').onclick=()=>{brain.forget();$('forget').textContent='Memoria cancellata'};
$('previewG').onclick=async()=>{
  const key=$('f_googleKey').value.trim(),out=$('googleNote');if(!key){out.textContent='Inserisci prima la chiave.';return}
  voice.unlock();out.textContent='Preparo la voce…';
  try{const d=await googleSpeech({key,voice:$('f_googleVoice').value,lang:'it-IT',text:sampleText()});
    prev?.pause();playSample(d);out.textContent='La chiave funziona.';}
  catch(e){out.textContent='Non funziona: '+e.message}
};
dlg.addEventListener('close',()=>{prev?.pause();if(dlg.returnValue!=='salva')return;const oldKey=cfg.elevenKey;for(const k of F)cfg[k]=$('f_'+k).value.trim();if(cfg.elevenKey!==oldKey)cfg.voiceId='';cfg.name||='Clo';if(voicesFor===cfg.elevenKey&&$('f_voiceId').value)cfg.voiceId=$('f_voiceId').value;cfg.subs=$('f_subs').checked;cfg.hair=$('f_hair').checked;cfg.room=$('f_room').checked;cfg.outline=$('f_outline').checked;save();voice.brokenUntil=0;voice.bad.clear();ears.native=!!(globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition);apply();note('');pickVoice()});
function apply(){$('who').textContent=cfg.name;document.title=cfg.name+', androide in AR';if(avatar.hair)avatar.hair.visible=cfg.hair;$('setup').hidden=!!(hasBrain()&&(cfg.voiceProvider==='device'||voice.remote))}
$('setup').onclick=()=>$('open').click();

apply();setState('idle');syncMic();
(async()=>{
  try{await avatar.load('assets/',p=>$('bar').style.transform=`scaleX(${Math.min(1,p)})`)}catch(e){note('Non riesco a caricare il modello 3D: '+e.message);return}
  scene.add(avatar.root);avatar.body.canStep=(x,z,px,pz)=>{if(room.grid?.blocked(x,z))return false;if(!renderer.xr.isPresenting)return Math.hypot(x,z)<1.2;viewer().getWorldPosition(vp);const d=Math.hypot(x-vp.x,z-vp.z);return d>.55||d>Math.hypot(px-vp.x,pz-vp.z)};apply();pickVoice();ready=true;document.body.classList.add('ready');avatar.reveal();
  const ok=await navigator.xr?.isSessionSupported('immersive-ar').catch(()=>false);$('ar').disabled=!ok;
  if(!ok)note('Questo dispositivo non supporta la realtà aumentata nel browser. Qui puoi vederla e parlarle; aprila sul Quest 3 per averla nella stanza.');
})();
globalThis.clobot={avatar,room,goTo,placeText,voice,ears,brain,cfg,hear,renderer,get state(){return state}};
