// Viso libero: il cervello descrive i muscoli a parole ([viso ...]), qui diventano espressioni.
// Ogni comando va da 0 a 100 o da -100 a 100. dx e sx sono i lati di lei; senza, valgono entrambi.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),lerp=(a,b,k)=>a+(b-a)*k,smooth=k=>k*k*(3-2*k),L='Left',R='Right';
const two=(k,f)=>[k+'dx',k+'sx'].forEach((n,i)=>CTRL[n]=(v,m)=>f(v,m,i?L:R));
const CTRL={};
// comandi con un lato: valore fra -1 e 1, m raccoglie le forme del viso
two('palpebra',(v,m,s)=>{m['eyeBlink'+s]=Math.max(0,v);m['eyeWide'+s]=Math.max(0,-v)});
two('strizza',(v,m,s)=>{m['eyeSquint'+s]=Math.max(0,v)});
two('sopracciglio',(v,m,s)=>{m['browOuterUp'+s]=v>0?v:v*.35;m['browInnerUp'+s]=v>0?v*.7:v*.45;m['browDown'+s]=Math.max(0,-v)*1.45});
two('interno',(v,m,s)=>{m['browInnerUp'+s]=v>0?v:v*.5;if(v<0)m['browDown'+s]=-v});
two('guancia',(v,m,s)=>{m['cheekSquint'+s]=Math.max(0,v)});
two('gonfia',(v,m,s)=>{m['cheekPuff'+s]=v>0?v:v*.55});
two('naso',(v,m,s)=>{v=Math.max(0,v);m['noseSneer'+s]=v*.75;m['mouthUpperUp'+s]=-v*.45});
two('narice',(v,m,s)=>{m['noseFlare'+s]=v});
two('angolo',(v,m,s)=>{m['mouthSmile'+s]=v>0?v*.85:v*.6;m['mouthFrown'+s]=Math.max(0,-v)});
two('stira',(v,m,s)=>{m['mouthStretch'+s]=Math.max(0,v)});
two('fossetta',(v,m,s)=>{m['mouthDimple'+s]=Math.max(0,v)});
two('labbrosu',(v,m,s)=>{m['mouthUpperUp'+s]=Math.max(0,v)*.6});
two('labbrogiu',(v,m,s)=>{m['mouthLowerDown'+s]=Math.max(0,v)*.8});
two('premi',(v,m,s)=>{m['mouthPress'+s]=Math.max(0,v)});
const one=(k,f)=>CTRL[k]=f;
one('apri',(v,m)=>{m.jawOpen=Math.max(0,v)*.75});
one('mandibola',(v,m)=>{m.jawRight=Math.max(0,v);m.jawLeft=Math.max(0,-v)});
one('mento',(v,m)=>{m.jawForward=Math.max(0,v);add(m,'mouthShrugLower',Math.max(0,-v))});
one('bocca',(v,m)=>{m.mouthRight=Math.max(0,v);m.mouthLeft=Math.max(0,-v)});
one('bacio',(v,m)=>{m.mouthPucker=Math.max(0,v)});
one('tonda',(v,m)=>{m.mouthFunnel=Math.max(0,v)});
one('broncio',(v,m)=>{v=Math.max(0,v);add(m,'mouthShrugLower',v*.95);add(m,'mouthPucker',v*.22);m.mouthRollLower=-v*.25});
one('dentrosu',(v,m)=>{m.mouthRollUpper=v>0?v:v*.4});
one('dentrogiu',(v,m)=>{m.mouthRollLower=v>0?v:v*.4});
one('mordi',(v,m)=>{v=Math.max(0,v);m.mouthRollLower=v*.75;m.jawOpen=Math.max(m.jawOpen||0,v*.06);for(const s of [L,R])m['mouthUpperUp'+s]=Math.max(m['mouthUpperUp'+s]||0,v*.2)});
one('lingua',(v,m)=>{v=Math.max(0,v);m.tongueOut=v;if(v>.05){m.jawOpen=Math.max(m.jawOpen||0,.12+.25*v);for(const s of [L,R])m['mouthLowerDown'+s]=Math.max(m['mouthLowerDown'+s]||0,.25*v)}});
one('linguasu',(v,m)=>{m.tongueUp=v>0?v*.55:v*.35});
one('lingualato',(v,m)=>{m.tongueRight=Math.max(0,v);m.tongueLeft=Math.max(0,-v)});
one('pupille',(v,m)=>{m.pupil=v});
const add=(m,k,v)=>{m[k]=Math.min(1,(m[k]||0)+v)};
// sinonimi e forme al plurale, che comandano i due lati
const PLUR={palpebre:'palpebra',sopracciglia:'sopracciglio',sopraccigli:'sopracciglio',guance:'guancia',narici:'narice',angoli:'angolo',sorriso:'angolo',labbro:'angolo',fossette:'fossetta',zigomo:'guancia',zigomi:'guancia',occhio:'palpebra',fronte:'interno',sopraccigliointerno:'interno',sopraccigliainterne:'interno',labbra:'premi',arriccia:'naso',gote:'gonfia',mascella:'mandibola',pupilla:'pupille'};
const DIR={su:[0,1],alto:[0,1],giu:[0,-1],basso:[0,-1],destra:[1,0],dx:[1,0],sinistra:[-1,0],sx:[-1,0]};
const WORD={su:100,alto:100,alzate:100,alzato:100,giu:-100,basso:-100,chiuse:100,chiusa:100,chiusi:100,chiuso:100,aperte:-20,spalancate:-100,spalancati:-100,si:100,max:100,destra:100,sinistra:-100,fuori:100,dentro:-100,no:0,normale:0};
// Espressioni intere, da usare da sole, dosate (broncio=60) o insieme ai singoli muscoli
export const FACES={
  neutro:{angolo:14,strizza:16},
  sorride:{angolo:44,guancia:40,strizza:30},
  seducente:{angolodx:22,angolosx:40,strizza:30,palpebra:16,sopracciglio:10,pupille:45},
  maliziosa:{angolodx:6,angolosx:52,fossettasx:40,guanciasx:35,strizza:34,sopracciglio:-8,sopraccigliodx:55,pupille:30},
  ride:{angolo:78,guancia:75,strizza:60,apri:26,labbrosu:22},
  tenera:{angolo:30,interno:38,strizza:20,guancia:18,pupille:40},
  timida:{angolo:28,interno:30,premi:30,palpebra:18,guancia:25},
  sorpresa:{sopracciglio:75,palpebra:-60,apri:22,tonda:18},
  spavento:{sopracciglio:60,interno:80,palpebra:-90,stira:45,apri:26,angolo:-35},
  pensa:{sopracciglio:12,sopraccigliosx:-30,premi:35,angolo:-14,bocca:-24},
  dubbio:{sopracciglio:-30,sopraccigliosx:70,angolodx:-45,angolosx:-10,bocca:22,strizzadx:40},
  sfida:{sopracciglio:-28,sopraccigliosx:42,angolosx:30,strizza:38,mento:22},
  triste:{interno:85,angolo:-68,strizza:14,palpebra:10,mento:-22},
  broncio:{broncio:95,interno:36,angolo:-40},
  arrabbiata:{sopracciglio:-100,naso:45,strizza:30,palpebra:-18,premi:60,narice:60,angolo:-52},
  disgusto:{naso:85,labbrosu:38,sopracciglio:-50,strizza:42,angolo:-55},
  annoiata:{palpebra:36,sopracciglio:6,angolo:-38,bocca:16},
  estasiata:{palpebra:30,interno:30,angolo:34,guancia:25},
  bacio:{bacio:90,palpebra:34},
  linguaccia:{lingua:90,strizza:50,naso:30,angolo:25},
};
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f_]/g,'');
const key=k=>{ // nome scritto dal modello → comandi interni
  let m=/^(.+?)(dx|sx|destr[oa]|sinistr[oa])?$/.exec(k),b=PLUR[m[1]]||m[1],s=m[2]?(/^(dx|d)/.test(m[2])?'dx':'sx'):'';
  if(CTRL[b])return [b];if(CTRL[b+'dx'])return s?[b+s]:[b+'dx',b+'sx'];return null;
};
export function expand(o,k=1){const c={};for(const g in o){const n=key(norm(g));if(n)for(const x of n)c[x]=o[g]/100*k}return c}
function gaze(v){
  if(/^(persona|te|avanti|dritto|normale)$/.test(v))return 'persona';if(/^incroc|^strabic/.test(v))return 'incrociati';
  let x=0,y=0,ok=false;const p=v.split(',').map(Number);if(p.length===2&&p.every(Number.isFinite))return [clamp(p[0]/100,-1,1),clamp(p[1]/100,-1,1)];
  for(const m of v.matchAll(/(\d*\.?\d+)?\*?([a-z]+)/g)){const d=DIR[m[2]];if(d){const k=m[1]?+m[1]:1;x+=d[0]*k;y+=d[1]*k;ok=true}}
  return ok?[clamp(x,-1,1),clamp(y,-1,1)]:null;
}
export function parseFace(text){
  let s=norm(text).replace(/^\s*viso\b[:\s]*/,'').replace(/\s*=\s*/g,'=').replace(/\s*,\s*/g,',').replace(/\s*\+\s*/g,'+').replace(/=\+/g,'=').replace(/[;%]/g,' ');
  s=s.replace(/\b([a-z]+) (?:destr[ao]|dx)=/g,'$1dx=').replace(/\b([a-z]+) (?:sinistr[ao]|sx)=/g,'$1sx=');
  let repeat=1,hold=false;const ph=[];
  for(const part of s.split(/[/|]/)){
    const p={t:.28,wait:null,set:{},look:undefined,looks:{},reset:false};let any=false;
    for(const tok of part.trim().split(/\s+/).filter(Boolean)){
      let m;if((m=/^x(\d+)$/.exec(tok))){repeat=clamp(+m[1],1,30);continue}if(tok==='resta'){hold=true;continue}
      if(tok==='riposo'||tok==='neutro'){p.reset=any=true;continue}
      m=/^([a-z]+)(?:=(.+))?$/.exec(tok);if(!m)continue;const [,k,v]=m;
      if(k==='t'||k==='pausa'){const n=parseFloat((v||'').replace(',','.'));if(Number.isFinite(n)){if(k==='t')p.t=clamp(n,.05,5);else p.wait=clamp(n,0,20);any=true}continue}
      if((m=/^(sguardo|sguardi|guarda|occhi)(dx|sx)?$/.exec(k))&&v){ // occhi=chiusi vale per le palpebre
        const g=gaze(v);if(g){if(m[2]&&Array.isArray(g))p.looks[m[2]]=g;else p.look=g;any=true;continue}
        const w=WORD[v];if(w!==undefined&&m[1]==='occhi'){for(const x of m[2]?[m[2]]:['dx','sx'])p.set['palpebra'+x]=w/100;any=true}continue}
      let n=v===undefined?100:parseFloat(v);if(!Number.isFinite(n))n=WORD[v];if(n===undefined)continue;n=clamp(n,-100,100)/100;
      const names=key(k);
      if(FACES[k]&&!(names&&v!==undefined&&k!=='broncio'&&k!=='bacio')){Object.assign(p.set,expand(FACES[k],Math.abs(n)));any=true;continue}
      if(names){for(const x of names)p.set[x]=n;any=true}
    }
    if(any)ph.push(p);
  }
  return ph.length?{phases:ph,repeat,hold}:null;
}
// Quanto il parlato attenua un comando: gli occhi mai, la bocca lascia spazio alle sillabe
const MOUTH=/^(apri|bacio|tonda|broncio|premi|dentro|mordi|lingua|stira|labbro|mandibola|bocca)/;

export class Face{
  constructor(){this.c={};this.seq=null;this.look=null;this.queue=[];this.at=-1}
  get active(){return !!this.seq}
  // now: tempo; due marcatori nella stessa frase si uniscono in fila
  play(cmd,now=0){if(!cmd)return;if(this.seq&&now===this.at){this.queue.push(cmd);return}this.at=now;this.queue=[];this.start(cmd)}
  start(cmd){
    this.ending=false;const S=[];let cur={},look=null,looks={};
    for(let r=0;r<cmd.repeat;r++)for(const p of cmd.phases){
      if(p.reset){cur={};look=null;looks={}}cur={...cur,...p.set};if(p.look!==undefined){look=p.look==='persona'?null:p.look;looks={}}looks={...looks,...p.looks};
      S.push({t:p.t,wait:p.wait,to:{...cur},look,looks:{...looks}})}
    // una sola posa resta visibile un momento, una sequenza scorre senza soste non richieste
    for(const s of S)s.wait??=S.length>1?0:1.8;this.hold=cmd.hold;this.seq=S;this.i=0;this.time=0;this.enter();
  }
  enter(){const s=this.seq[this.i];this.from={};for(const k of new Set([...Object.keys(this.c),...Object.keys(s.to)])){const c=this.c[k]||{v:0,w:0};this.from[k]={v:c.w>.01?c.v:s.to[k]||0,w:c.w}}
    this.look0=this.eye?{...this.eye}:null}
  stop(){if(this.seq||Object.keys(this.c).length||this.eye){this.queue=[];this.hold=false;this.seq=[{t:.4,wait:0,to:{},look:null,looks:{}}];this.i=0;this.time=0;this.enter();this.ending=true}}
  update(dt){
    if(!this.seq)return;this.time+=dt;const s=this.seq[this.i],k=smooth(clamp(this.time/s.t,0,1));
    for(const n in this.from){const f=this.from[n],on=n in s.to;this.c[n]={v:on?lerp(f.v,s.to[n],k):f.v,w:lerp(f.w,on?1:0,k)}}
    // sguardo: x,y per ciascun occhio, w quanto prevale sul guardare la persona
    const g=s.look==='incrociati'?{dx:[-.85,-.12],sx:[.85,-.12]}:s.look?{dx:s.look,sx:s.look}:null,want={...(g||{}),...s.looks},o=this.look0||{w:0};
    if(want.dx||want.sx||o.w>.001){const e=this.eye={w:0,both:!!g&&s.look!=='incrociati'};
      for(const q of ['dx','sx']){const p=o[q]||[0,0,0],a=want[q];e[q]=a?(p[2]>.01?[lerp(p[0],a[0],k),lerp(p[1],a[1],k),lerp(p[2],1,k)]:[a[0],a[1],k]):[p[0],p[1],lerp(p[2],0,k)];e.w=Math.max(e.w,e[q][2])}}else this.eye=null;
    if(this.time>=s.t+s.wait){
      if(this.i+1<this.seq.length){this.i++;this.time=0;this.enter()}
      else if(this.ending)this.end();
      else if(this.queue.length)this.start(this.queue.shift());
      else if(!this.hold)this.stop();
      else this.time=s.t+s.wait;
    }
  }
  end(){this.seq=null;this.ending=false;this.c={};this.eye=null}
  // Applica i comandi sulle forme già calcolate. talk: 1 mentre pronuncia
  apply(m,talk){
    const by={};
    for(const n in this.c){const {v,w}=this.c[n];if(w<.004)continue;const a=w*(MOUTH.test(n)?1-.72*talk:/^angolo/.test(n)?1-.35*talk:1),f={};CTRL[n](v,f);
      for(const k in f){const b=by[k]||=[0,0];if(/^(browInner|mouthShrugL|mouthPucker|mouthRollL)/.test(k)){b[0]+=f[k]*a}else if(Math.abs(f[k]*a)>=Math.abs(b[0]))b[0]=f[k]*a;b[1]=Math.max(b[1],a)}}
    for(const k in by)m[k]=/^jawOpen/.test(k)&&talk>.1?Math.max(m[k]||0,by[k][0]):(m[k]||0)*(1-by[k][1])+Math.max(-1,Math.min(1,by[k][0]));
    return by;
  }
}

// Espressione che nasce dal tono della frase, quando il cervello non ne indica una
export function feel(t){
  const s=t.toLowerCase();
  if(/\b(ah ?ah|ahah|eheh|ih ?ih|che ridere)/.test(s))return 'ride';
  if(/\b(mi dispiace|purtroppo|triste|peccato|mi manchi|che male)/.test(s))return 'triste';
  if(/\b(che schifo|orribile|disgust)/.test(s))return 'disgusto';
  if(/\b(non ci credo|davvero\?|caspita|accidenti|wow|incredibile|oh!)/.test(s))return 'sorpresa';
  if(/\b(uffa|non è giusto|cattiv)/.test(s))return 'broncio';
  if(/\b(coraggio|scommett|provaci|prova a|vediamo se|sfid)/.test(s))return 'sfida';
  if(/\b(mm+h|forse|segreto|indovina|chissà|curios|attenzione|dipende)/.test(s))return 'maliziosa';
  if(/\b(vicin|voce|guard|occhi|piaci|piace|aspett|stasera|voglia)/.test(s))return 'seducente';
  if(/\b(grazie|dolce|tesoro|caro|cara|sono qui|tranquill|respira)/.test(s))return 'tenera';
  if(/\b(ciao|bello|bella|bene|certo|volentieri|felice)/.test(s))return 'sorride';
  if(/\b(fammi pensare|vediamo|dunque|allora|credo)/.test(s))return 'pensa';
  return /\?\s*$/.test(s)?'curiosa':null;
}
FACES.curiosa={angolo:20,sopracciglio:26,sopraccigliosx:46,strizza:14};

export const FACE_GUIDE=`Hai la stessa padronanza del viso, muscolo per muscolo, con [viso ...]. Funziona anche mentre parli e insieme a [corpo ...], scritti uno accanto all'altro. La scrittura è la stessa: chiave=valore, fasi separate da /, t, pausa, x3, resta; [viso riposo] torna naturale. I valori sono da 0 a 100, o da -100 a 100 dove indicato. Aggiungi dx o sx per un lato solo.
- sguardo: alto basso destra sinistra, da sommare (alto+sinistra, 0.4basso), oppure persona, incrociati.
- palpebra (100 chiusa, 0 naturale, -100 spalancata), strizza (occhio socchiuso), pupille (-100 strette, 100 larghe).
- sopracciglio (-100 aggrottato, 100 alzato), interno (solo la parte verso il naso, -100 a 100).
- guancia (alzata), gonfia (-100 risucchiata, 100 gonfia), naso (arricciato), narice (allargata).
- angolo della bocca (100 sorriso, -100 in giù), fossetta, stira, labbrosu e labbrogiu (scoprono i denti sopra e sotto), premi (labbra strette).
- Senza lato: apri (bocca), bacio, tonda (labbra a O), broncio, mordi (il labbro di sotto), dentrosu e dentrogiu (labbro in dentro), bocca (-100 a sinistra, 100 a destra), mandibola (idem), mento (100 in avanti), lingua (fuori), linguasu (-100 a 100), lingualato (-100 a sinistra, 100 a destra).
- Espressioni intere, anche dosate come triste=50 e modificabili con i muscoli: ${Object.keys(FACES).filter(k=>k!=='neutro').join(' ')}.
Esempi: occhiolino [viso palpebrasx=100 guanciasx=60 angolosx=60 t=0.12 pausa=0.25]; alza un sopracciglio [viso sopraccigliodx=100 sopraccigliosx=-20]; guarda in alto a sinistra [viso sguardo=alto+sinistra]; alza gli occhi al cielo [viso sguardo=alto+0.8sinistra / sguardo=alto t=0.3 / sguardo=alto+0.8destra t=0.3]; manda un bacio [viso bacio=100 palpebra=40 / bacio=0 angolo=50] con [corpo manodx=bocca / bracciodx=avanti palmodx=su]; tieni il broncio [viso broncio resta].
Il viso accompagna sempre quello che dici: quasi ogni frase ha un'emozione, e se cambia a metà risposta cambia anche il viso. Mettine una all'inizio della risposta e un'altra quando il tono cambia, scegliendo sfumature precise invece di sorridere sempre.`;
