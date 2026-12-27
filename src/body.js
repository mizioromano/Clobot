import * as THREE from 'three';
// Movimento libero: il cervello descrive le pose a parole ([corpo ...]), qui diventano rotazioni delle ossa.
// Spazio del personaggio: guarda verso +Z, la sua sinistra è +X.
const {clamp,lerp,degToRad:rad}=THREE.MathUtils,V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z),Q=()=>new THREE.Quaternion();
const X=V(1),Y=V(0,1),Z=V(0,0,1),smooth=k=>k*k*(3-2*k);
const SIDES={dx:['Right',-1],sx:['Left',1]};

// ---------- linguaggio ----------
// numeri: [min,max]. Positivo: destra, avanti o in basso, come spiegato in BODY_GUIDE
const NUM={testagira:[-80,80],testachina:[-45,55],testapiega:[-40,40],bustogira:[-70,70],bustochina:[-35,110],bustopiega:[-45,45],bacinogiu:[-10,65],bacinolato:[-15,15],bacinoavanti:[-20,20],bacinogira:[-40,40],bacinopiega:[-25,25],piedilarghi:[0,45],spalle:[-10,25],inclina:[-1080,1080],inclinalato:[-1080,1080]};
const STEP={gira:[-1080,1080],avanti:[-150,150],lato:[-150,150],salto:[0,60]};       // valgono solo per la loro fase
const HAND={aperta:'99999',pugno:'00000',indica:'09000',pollice:'90000',vittoria:'09900',corna:'09009',telefono:'90009',ok:'33999',morbida:'76655',pinza:'44000'};
// punto: osso, posizione a riposo (x verso l'esterno della mano usata), normale della superficie, direzione delle dita, distanza dal polso
const POINT={ // misure del corpo senza tacchi
  naso:['Head',0,1.625,.166,[0,0,1],[-.45,.75,-.45],.17],bocca:['Head',0,1.583,.158,[0,0,1],[-.6,.75,-.2],.15],mento:['Head',0,1.54,.146,[0,-.4,.9],[-.45,.85,-.1],.15],
  guancia:['Head',.058,1.59,.11,[.75,0,.65],[-.05,1,-.25],.11],occhi:['Head',.034,1.65,.146,[0,0,1],[-.6,.8,-.1],.14],fronte:['Head',0,1.69,.137,[0,.2,1],[-1,.3,-.15],.12],
  tempia:['Head',.078,1.68,.09,[.7,.1,.7],[-.7,.55,.1],.17],orecchio:['Head',.09,1.63,.02,[1,0,.2],[-.05,.95,-.3],.12],testa:['Head',.02,1.785,.03,[0,1,0],[-1,.1,.1],.12],nuca:['Head',.035,1.63,-.08,[.1,0,-1],[-1,.25,0],.1],
  petto:['Spine2',.026,1.33,.125,[0,0,1],[-1,.25,-.1],.11],pancia:['Spine',.02,1.13,.16,[0,0,1],[-1,-.05,-.1],.1],
  fianco:['Hips',.143,1.035,.02,[1,.1,0],[-.15,-.55,.8],.08],spalla:['Spine2',-.135,1.42,.03,[-.1,.6,.8],[-1,.15,-.15],.12],spallastessa:['Spine2',.135,1.43,.02,[0,.7,.7],[-.1,.4,-1],.13],
  braccio:['Spine2',-.12,1.19,.2,[0,0,1],[-1,.12,-.2],.08],schiena:['Spine',-.02,1.1,-.07,[0,0,-1],[-1,.1,0],.1],
  coscia:['UpLeg',.092,.66,.115,[0,0,1],[-.1,-1,.05],.09],ginocchio:['Leg',.09,.466,.065,[0,.2,1],[-.1,-1,.1],.09],piede:['ToeBase',.09,-.024,.13,[0,1,.2],[0,-.75,.65],.13],
};
const WORDS={su:[0,1,0],alto:[0,1,0],giu:[0,-1,0],basso:[0,-1,0],avanti:[0,0,1],dietro:[0,0,-1],indietro:[0,0,-1]};
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f_]/g,'');
// "avanti+su", "2fuori+giu" → direzione; sg: +1 sinistra, -1 destra
function direction(s,sg){
  const v=V();let ok=false;
  for(const m of s.matchAll(/(\d*\.?\d+)?\*?([a-z]+)/g)){const k=m[1]?+m[1]:1,w=m[2],a=WORDS[w]||({fuori:[sg,0,0],dentro:[-sg,0,0],destra:[-1,0,0],sinistra:[1,0,0]})[w];if(a){v.add(V(...a).multiplyScalar(k));ok=true}}
  return ok&&v.lengthSq()>1e-6?v.normalize():null;
}
const triple=s=>{const n=s.split(',').map(Number);return n.length===3&&n.every(Number.isFinite)?n:null};
const PAIR={mani:'mano',braccia:'braccio',avambracci:'avambraccio',gambe:'gamba',stinchi:'stinco',piedi:'piede',palmi:'palmo'};
export function parseBody(text){
  let s=norm(text).replace(/^\s*corpo\b[:\s]*/,'').replace(/\s*=\s*/g,'=').replace(/\s*,\s*/g,',').replace(/\s*\+\s*(?=[a-z\d.])/g,'+').replace(/=\+/g,'=').replace(/;/g,' ');
  let repeat=1,hold=false;const phases=[];
  for(const part of s.split(/[/|]/)){
    const ph={t:.7,wait:0,set:{},step:{}};let any=false;
    for(const tok of part.trim().split(/\s+/).filter(Boolean)){
      let m;if((m=/^x(\d+)$/.exec(tok))){repeat=clamp(+m[1],1,40);continue}
      if(tok==='resta'){hold=true;continue}
      if(tok==='riposo'){ph.set={riposo:true};any=true;continue}
      m=/^([a-z]+)=(.+)$/.exec(tok);if(!m)continue;let [,k,v]=m;
      if(k==='t'||k==='pausa'){const n=parseFloat(v.replace(',','.'));if(Number.isFinite(n)){if(k==='t')ph.t=clamp(n,.12,8);else ph.wait=clamp(n,0,20);any=true}continue}
      const n=parseFloat(v);
      if(NUM[k]){if(Number.isFinite(n)){ph.set[k]=clamp(n,...NUM[k]);any=true}continue}
      if(STEP[k]){if(Number.isFinite(n)){ph.step[k]=clamp(n,...STEP[k]);any=true}continue}
      m=/^(.*?)(dx|sx)?$/.exec(k);const base=PAIR[m[1]]||m[1];for(const side of m[2]?[m[2]]:['dx','sx']){
        const sg=SIDES[side][1],put=(key,val)=>{if(val!==undefined&&val!==null){ph.set[key+side]=val;any=true}};
        if(v==='riposo'&&/^(mano|braccio|gamba|piede|dita|palmo)$/.test(base)){put({mano:'arm',braccio:'arm',gamba:'leg',piede:'leg',dita:'fingers',palmo:'palm'}[base],'riposo');continue}
        if(base==='mano'){const c=triple(v);put('arm',c?{at:V(sg*c[0]/94,c[1]/94,c[2]/94)}:POINT[v]||['cuore','centro','terra','persona'].includes(v)?{point:v}:direction(v,sg)?{up:direction(v,sg)}:null)}
        else if(base==='braccio'){const d=direction(v,sg);if(d)put('arm',{up:d})}
        else if(base==='avambraccio'){const d=direction(v,sg);if(d)put('fore',d)}
        else if(base==='palmo')put('palm',v==='persona'?v:direction(v,sg));
        else if(base==='dita')put('fingers',HAND[v]||(/^\d{5}$/.test(v)?v:null));
        else if(base==='gamba'){const d=direction(v,sg);if(d)put('leg',{th:d})}
        else if(base==='stinco'){const d=direction(v,sg);if(d)put('shin',d)}
        else if(base==='piede'){const c=triple(v);if(c)put('leg',{foot:V(sg*c[0]/100,Math.max(0,c[1])/100,c[2]/100)})}
      }
    }
    if(any)phases.push(ph);
  }
  return phases.length?{phases,repeat,hold}:null;
}
const neutral=()=>({n:Object.fromEntries(Object.keys(NUM).map(k=>[k,0])),head:0,arm:{},palm:{},fingers:{},leg:{}});
const copy=p=>({seat:p.seat,n:{...p.n},head:p.head,arm:{...p.arm},palm:{...p.palm},fingers:{...p.fingers},leg:{...p.leg}});
// Le parti non nominate restano come nella fase prima
function nextPose(prev,set){
  if(set.riposo)return neutral();const p=copy(prev);
  for(const k in set){const v=set[k];if(NUM[k]){p.n[k]=v;if(k.startsWith('testa'))p.head=1;continue}
    const side=k.slice(-2),part=k.slice(0,-2),off=v==='riposo';
    if(part==='arm')p.arm[side]=off?null:v;else if(part==='palm')p.palm[side]=off?null:v;else if(part==='fingers')p.fingers[side]=off?null:v;else if(part==='leg')p.leg[side]=off?null:v;}
  for(const side of ['dx','sx']){
    if(set['fore'+side]){const a=p.arm[side];p.arm[side]={up:a?.up||V(0,-1,0),fo:set['fore'+side]}}
    if(set['shin'+side]){const l=p.leg[side];p.leg[side]={th:l?.th||V(0,-1,0),sh:set['shin'+side]}}
    if(set['arm'+side]&&!set['palm'+side])p.palm[side]=null;
  }
  return p;
}

// ---------- corpo ----------
const m1=new THREE.Matrix4(),m2=new THREE.Matrix4();
const basis=(d,b,out=Q())=>{const e1=d.clone().normalize(),e2=b.clone().addScaledVector(e1,-b.dot(e1));if(e2.lengthSq()<1e-6)e2.copy(Math.abs(e1.y)<.9?Y:Z).addScaledVector(e1,-(Math.abs(e1.y)<.9?e1.y:e1.z));e2.normalize();return out.setFromRotationMatrix(m1.makeBasis(e1,e2,V().crossVectors(e1,e2)))};
const FINGERS=['Thumb','Index','Middle','Ring','Pinky'];
export class Body{
  constructor(root,bones,lift=0){
    this.root=root;this.lift=lift;this.B=bones;this.bind={};this.canStep=()=>true;this.yaw=0;this.queue=[];this.feet=null;
    // posa di costruzione (braccia aperte), da cui si ricavano assi e misure
    root.updateMatrixWorld(true);const inv=root.matrixWorld.clone().invert();
    for(const n in bones){const M=inv.clone().multiply(bones[n].matrixWorld),p=V(),q=Q();M.decompose(p,q,V());this.bind[n]={p,q,M:new THREE.Matrix4().compose(p,q,V(1,1,1)).invert()}}
    this.len=(a,b)=>this.bind[a].p.distanceTo(this.bind[b].p);
    this.stop(true);
  }
  get active(){return !!this.seq||this.held}
  get moving(){return !!this.seq}
  // cmd: risultato di parseBody. append: aspetta la fine del movimento in corso
  play(cmd,append=false){
    if(!cmd)return;if(append&&this.seq){this.queue.push(cmd);return}
    if(!append)this.queue=[];this.start(cmd);
  }
  start(cmd){
    // da seduta i gesti non la fanno alzare; gambe, passi e bacino sì
    if(this.home&&cmd.phases.some(h=>Object.keys(h.step).length||Object.keys(h.set).some(k=>/^(leg|shin|bacino|piedi|inclina)/.test(k)))){this.home=null;this.held=false}
    const poses=[];let p=this.held?this.to:this.base();
    for(let r=0;r<cmd.repeat;r++)for(const ph of cmd.phases){p=ph.set.riposo?this.base():nextPose(p,ph.set);poses.push({...ph,pose:p})}
    if(!cmd.hold)poses.push({t:.8,wait:0,step:{},pose:this.base(),end:true});
    this.snapshot();this.seq=poses;this.i=0;this.time=0;this.held=false;this.enter();
  }
  base(){return this.home?copy(this.home):neutral()}
  // Si siede: h altezza della seduta e back distanza del bacino dietro ai piedi, in metri. Resta seduta finché non cammina o si alza
  sit(h,back){
    const s=this.root.scale.x,p=neutral();p.n.bacinogiu=clamp((this.bind.Hips.p.y-h/s-.12)*100,5,75);p.n.bacinoavanti=-clamp(back/s*100,20,75);p.n.bustochina=2;p.seat=1;
    for(const q of ['dx','sx'])p.arm[q]={point:'coscia'};
    this.snapshot();this.queue=[];this.home=p;this.seq=[{t:1.4,wait:0,step:{},pose:copy(p),end:true,arc:30}];this.i=0;this.time=0;this.held=false;this.enter();
  }
  rise(){if(!this.home)return;this.snapshot();this.queue=[];this.home=null;this.rising=true;this.seq=[{t:1.2,wait:0,step:{},pose:neutral(),end:true,arc:30}];this.i=0;this.time=0;this.held=false;this.enter()}
  // in posa con le gambe, girata o in movimento: non deve voltarsi da sola verso la persona
  get still(){return this.active&&(!!this.seq||Math.abs(this.yaw)>.3||this.grounded)}
  get grounded(){const p=this.to;return !!(p.leg.dx||p.leg.sx||p.n.inclina||p.n.inclinalato||p.n.bacinogiu>12)}
  // torna alla posa naturale
  stop(now=false){this.queue=[];if(now){this.home=null;this.lap=0;this.rising=false;this.seq=null;this.held=false;this.from=this.to=neutral();this.cur=neutral().n;this.head=0;this.last=null;this.yaw=0;return}
    if(!this.active)return;this.snapshot();this.seq=[{t:.6,wait:0,step:{},pose:this.base(),end:true}];this.i=0;this.time=0;this.held=false;this.enter();}
  // fotografa la posa attuale, così un comando nuovo parte da dov'è
  snapshot(){
    const f=neutral();f.n={...this.cur};f.head=this.head;f.seat=this.lap;for(const k of ['inclina','inclinalato'])f.n[k]-=360*Math.round(f.n[k]/360);
    f.ground=this.ground||0;if(this.last)for(const s of ['dx','sx']){f.arm[s]={raw:this.last.arm[s]};f.fingers[s]={raw:this.last.fingers[s]};if(this.from?.leg[s]||this.to?.leg[s])f.leg[s]={raw:this.last.leg[s]}}   // un piede a terra resta a terra
    this.from=f;
  }
  enter(){
    const ph=this.seq[this.i];this.to=ph.pose;this.arc=ph.arc||0;this.done={gira:0,avanti:0,lato:0};
    this.goal={gira:ph.step.gira||0,avanti:ph.step.avanti||0,lato:ph.step.lato||0};
    if(ph.end){this.yaw-=2*Math.PI*Math.round(this.yaw/(2*Math.PI));this.goal.gira=THREE.MathUtils.radToDeg(this.yaw)}
    this.salto=(ph.step.salto||0)/100;const move=Math.max(Math.abs(this.goal.avanti),Math.abs(this.goal.lato))/35,turn=Math.abs(this.goal.gira)/75;
    // spostamenti e giri calmi: i passi li fa stand(); una piroetta ruota sulle punte
    const fast=!ph.end&&turn*75/ph.t>200;this.spin=fast;this.dur=Math.max(ph.t,this.salto?2*Math.sqrt(2*this.salto/9.81)*1.05:0,Math.max(move*.4,turn*(fast?.16:.62)));
  }
  advance(dt){
    if(!this.seq)return 1;this.time+=dt;const ph=this.seq[this.i];
    if(this.time>=this.dur+ph.wait){
      this.travel(1);const over=this.time-this.dur-ph.wait;
      if(this.i+1<this.seq.length){this.from=this.to;this.i++;this.time=Math.min(over,.05);this.enter()}
      else{this.seq=null;this.held=!ph.end||!!this.home;this.rising=false;this.from=this.to;this.salto=0;if(ph.end)this.yaw=0;if(this.queue.length)this.start(this.queue.shift())}
    }
    if(!this.seq)return 1;const k=clamp(this.time/this.dur,0,1);this.travel(this.salto?k:smooth(k));return k;
  }
  // giri e passi sono relativi: ogni fotogramma ne aggiunge un pezzo
  travel(k){
    const d={};for(const a in this.done){const v=this.goal[a]*k;d[a]=v-this.done[a];this.done[a]=v}
    this.yaw-=rad(d.gira);if(!d.avanti&&!d.lato)return;
    const r=this.root.rotation.y,f=d.avanti/100,l=d.lato/100,p=this.root.position,x=p.x+Math.sin(r)*f-Math.cos(r)*l,z=p.z+Math.cos(r)*f+Math.sin(r)*l;
    if(this.canStep(x,z,p.x,p.z)){p.x=x;p.z=z}
  }
  // ---- ossa, nello spazio del personaggio ----
  frame(){this.root.updateWorldMatrix(true,true);this.inv=this.root.matrixWorld.clone().invert();this.rq=this.root.getWorldQuaternion(Q())}
  pos(n){return this.B[n].getWorldPosition(V()).applyMatrix4(this.inv)}
  quat(n){return this.rq.clone().invert().multiply(this.B[n].getWorldQuaternion(Q()))}
  setQuat(n,q){const b=this.B[n];b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(this.rq).multiply(q));b.updateWorldMatrix(false,true)}
  turn(n,q){this.setQuat(n,q.clone().multiply(this.quat(n)))}
  shift(v){const h=this.B.Hips,w=h.getWorldPosition(V()).add(v.clone().multiplyScalar(this.root.scale.x).applyQuaternion(this.rq));h.position.copy(h.parent.worldToLocal(w));h.updateWorldMatrix(false,true)}
  read(names){return names.map(n=>this.B[n].quaternion.clone())}
  write(names,qs){names.forEach((n,i)=>this.B[n].quaternion.copy(qs[i]));this.B[names[0]].updateWorldMatrix(false,true)}
  mix(a,b,k){return a.map((q,i)=>q.clone().slerp(b[i],k))}
  limb(up,lo,S,T,pole){ // gomito o ginocchio per arrivare a T
    const a=this.len(...up),b=this.len(...lo),d=T.clone().sub(S),L=clamp(d.length(),Math.abs(a-b)+.06,(a+b)*.997);d.normalize();
    const c=clamp((a*a+L*L-b*b)/(2*a*L),-1,1),o=pole.clone().addScaledVector(d,-pole.dot(d));if(o.lengthSq()<1e-5)o.set(.3,.1,1).addScaledVector(d,-(.3*d.x+.1*d.y+d.z));o.normalize();
    const E=S.clone().addScaledVector(d,a*c).addScaledVector(o,a*Math.sqrt(1-c*c));return [E.clone().sub(S).normalize(),S.clone().addScaledVector(d,L).sub(E).normalize()];
  }
  // orienta un osso: d direzione, b lato verso cui piega; d0,b0 gli stessi nella posa di costruzione
  orient(n,d,b,d0,b0){this.setQuat(n,basis(d,b).multiply(basis(d0,b0).invert()).multiply(this.bind[n].q))}
  armNames(s){const N=SIDES[s][0];return [N+'Arm',N+'ForeArm',N+'Hand']}
  target(spec,s){ // {T polso, u dita, n palmo, pole}
    const [N,sg]=SIDES[s],flip=a=>V(sg*a[0],a[1],a[2]);
    if(spec.at){const S=this.pos(N+'Arm'),u=spec.at.clone().sub(S).normalize();return {T:spec.at.clone(),pole:V(sg*.7,-1,-.5)}}
    const p=spec.point;
    if(p==='centro'){const C=this.chestMat();return {T:V(sg*.022,1.27,.28).addScaledVector(V(0,.94,.34),-.09).add(V(0,this.lift)).applyMatrix4(C),u:V(0,.94,.34).transformDirection(C),n:V(-sg,0,0).transformDirection(C),pole:V(sg*1,-.7,-.1)}}
    if(p==='terra'){const h=this.pos(N+'Arm');return {T:V(sg*.2,.075,Math.max(.12,h.z+.02)),u:V(-sg*.1,-.12,1).normalize(),n:V(0,-1,0),pole:V(sg*.8,.2,-.6)}}
    if(p==='persona'){const S=this.pos(N+'Arm'),d=this.eye.clone();d.y-=.28;d.sub(S);const L=Math.min(.94*(this.len(N+'Arm',N+'ForeArm')+this.len(N+'ForeArm',N+'Hand')),Math.max(.2,d.length()-.3));d.normalize();return {T:S.addScaledVector(d,L),u:d.clone(),n:V(-sg*.35,1,0),pole:V(sg*.5,-1,-.2)}}
    let [bone,x,y,z,n,u,L]=p==='cuore'?['Spine2',.055*sg,1.34,.125,[0,0,1],[-1,.25,-.1],.1]:POINT[p];if(/Leg|Toe/.test(bone))bone=N+bone;
    const M=this.inv.clone().multiply(this.B[bone].matrixWorld),q=Q(),t=V();M.decompose(t,q,V());M.compose(t,q,V(1,1,1)).multiply(this.bind[bone].M);
    const P=flip([x,y+this.lift,z]),nn=flip(n).normalize(),uu=flip(u).normalize();if(p==='braccio'&&sg>0){P.y+=.035;P.z+=.05}
    P.addScaledVector(nn,.022).addScaledVector(uu,-L).applyMatrix4(M);nn.transformDirection(M);uu.transformDirection(M);
    const pole=/^(nuca|testa|fronte|tempia|orecchio)$/.test(p)?V(sg,.25,.25):/fianco|schiena/.test(p)?V(sg,-.05,-.75):/spalla|braccio|petto|cuore|pancia/.test(p)?V(sg*.8,-.8,.15):V(sg*.55,-1,.1);
    return {T:P,u:uu,n:nn.negate(),pole:pole.applyQuaternion(this.D)};
  }
  chestMat(){const M=this.inv.clone().multiply(this.B.Spine2.matrixWorld),q=Q(),t=V();M.decompose(t,q,V());return M.compose(t,q,V(1,1,1)).multiply(this.bind.Spine2.M)}
  solveArm(s,spec,palm){
    const names=this.armNames(s),[N,sg]=SIDES[s],d0=V(sg,0,0),b0=V(0,0,1);let up,fo,u,n;
    if(spec.up){up=spec.up.clone().applyQuaternion(this.D);fo=(spec.fo||spec.up).clone().applyQuaternion(this.D)}
    else{const g=this.target(spec,s);[up,fo]=this.limb([names[0],names[1]],[names[1],names[2]],this.pos(names[0]),g.T,g.pole);u=g.u;n=g.n}
    let b=fo.clone().addScaledVector(up,-fo.dot(up));if(b.lengthSq()<.004)b=V(0,.45,1).applyQuaternion(this.D);
    this.orient(names[0],up,b,d0,b0);const h=V().crossVectors(up,b).normalize();this.orient(names[1],fo,V().crossVectors(h,fo),d0,b0);
    if(palm)n=palm==='persona'?this.eye.clone().sub(this.pos(names[2])):palm.clone();
    if(n){u||=fo;let e=n.clone().addScaledVector(u,-n.dot(u));if(palm&&e.length()<.5){ // il palmo chiede di piegare il polso
        u=u.clone().addScaledVector(n.clone().normalize(),-u.dot(n)/n.length()).add(V(0,Math.abs(n.y)<.7*n.length()?.8:0,Math.abs(n.y)<.7*n.length()?0:.8)).normalize();}
      this.orient(names[2],u,n,d0,V(0,-1,0));}
    else if(u)this.orient(names[2],u,V().crossVectors(h,u),d0,b0);
    else this.B[names[2]].quaternion.copy(this.localBind(names[2]));
    this.B[names[2]].updateWorldMatrix(false,true);return this.read(names);
  }
  localBind(n){const p=this.B[n].parent.name.replace('mixamorig','');return this.bind[p].q.clone().invert().multiply(this.bind[n].q)}
  fingerNames(s){const N=SIDES[s][0];return FINGERS.flatMap(f=>[1,2,3].map(i=>N+'Hand'+f+i)).filter(n=>this.B[n])}
  solveFingers(s,code){
    const [N,sg]=SIDES[s];return this.fingerNames(s).map(n=>{const f=FINGERS.findIndex(x=>n.includes(x)),i=+n.at(-1),c=1-code[f]/9,P=this.bind[this.B[n].parent.name.replace('mixamorig','')].q;
      const r=f?Q().setFromAxisAngle(V(0,0,-sg),rad([72,92,62][i-1])*c):Q().setFromAxisAngle(V(-.25*sg,sg,-.75*sg).normalize(),rad([34,42,52][i-1])*c);
      return P.clone().invert().multiply(r).multiply(P).multiply(this.localBind(n))});
  }
  legNames(s){const N=SIDES[s][0];return [N+'UpLeg',N+'Leg',N+'Foot']}
  solveLeg(s,spec,foot){
    const n=this.legNames(s),sg=SIDES[s][1],d0=V(0,-1,0),b0=V(0,0,1);let th,sh,pole;
    if(spec.th){th=spec.th.clone().applyQuaternion(this.R);sh=(spec.sh||spec.th).clone().applyQuaternion(this.R);
      const bend=sh.clone().addScaledVector(th,-sh.dot(th));pole=bend.lengthSq()>.01?bend.negate():V(0,Math.max(0,spec.th.z)*1.2,spec.th.z<-.3?-.0+.4:1).applyQuaternion(this.R);}
    else{pole=V(sg*(lerp(.12,-.11,this.lap||0)+foot.wide*1.6),0,1);[th,sh]=this.limb([n[0],n[1]],[n[1],n[2]],this.pos(n[0]),foot.p,pole)}
    const hinge=V().crossVectors(th,pole);
    // ginocchio molto piegato: l'asse vero è quello fra coscia e stinco, altrimenti la coscia si torce
    if(!spec.th){const h=V().crossVectors(sh,th),w=smooth(clamp((h.length()-.15)/.35,0,1));if(w)hinge.normalize().multiplyScalar(1-w).addScaledVector(h.normalize(),w)}
    if(hinge.lengthSq()<1e-5)hinge.copy(X).negate();hinge.normalize();
    this.orient(n[0],th,V().crossVectors(hinge,th),d0,b0);this.orient(n[1],sh,V().crossVectors(hinge,sh),d0,b0);
    if(spec.th)this.B[n[2]].quaternion.copy(this.localBind(n[2])).multiply(Q().setFromAxisAngle(X,-rad(0)));else this.setQuat(n[2],foot.q);
    this.B[n[2]].updateWorldMatrix(false,true);return this.read(n);
  }
  // Chiamata dopo l'animazione di base; walk: peso della camminata, eye: occhi della persona
  apply(dt,walk,eye){
    const lin=this.advance(dt),k=smooth(lin),A=this.from,B=this.to,c=this.cur;
    for(const key in c)c[key]=lerp(A.n[key],B.n[key],k);this.head=lerp(A.head,B.head,k);this.lap=lerp(A.seat||0,B.seat||0,k);if(this.arc&&this.seq)c.bustochina+=this.arc*Math.sin(Math.PI*k);   // il busto va avanti mentre si siede o si alza
    this.D=Q();if(!this.active&&!this.last){return}if(!this.active)this.last=null;
    this.frame();this.eye=eye.clone().applyMatrix4(this.inv);const W=1-walk;
    const base={};for(const s of ['dx','sx'])base[s]={arm:this.read(this.armNames(s)),fing:this.read(this.fingerNames(s)),leg:this.read(this.legNames(s)),foot:this.pos(this.legNames(s)[2]),fq:this.quat(this.legNames(s)[2])};
    // bacino e busto
    const lean=Math.max(0,c.bustochina)*.62*W,R=this.R=Q().setFromEuler(new THREE.Euler(rad(c.inclina)*W,0,0)).premultiply(Q().setFromAxisAngle(Z,rad(c.inclinalato)*W));
    const wrap=a=>Math.abs(a-360*Math.round(a/360)),tip=smooth(clamp(Math.max(wrap(c.inclina),wrap(c.inclinalato))/28,0,1))*W;
    const hip=Q().setFromEuler(new THREE.Euler(rad(lean),-rad(c.bacinogira)*W,rad(c.bacinopiega)*W,'YXZ')),hipQ=R.clone().multiply(hip);
    const single=(p,s)=>p.leg[s]&&!p.leg[s].raw&&!p.leg[s==='dx'?'sx':'dx']?SIDES[s][1]*-.075:0,bal=lerp(single(A,'dx')+single(A,'sx'),single(B,'dx')+single(B,'sx'),k);
    const hop=this.seq&&this.salto?4*this.salto*lin*(1-lin):0;
    this.turn('Hips',hipQ);this.shift(V((-c.bacinolato/100+bal)*W,-c.bacinogiu/100*W,(c.bacinoavanti/100-Math.sin(rad(lean))*.13*(1-tip))*W));
    const tq=Q().setFromEuler(new THREE.Euler(rad(c.bustochina-lean),-rad(c.bustogira),rad(c.bustopiega),'YXZ')),third=Q().slerp(tq,1/3),inR=hipQ.clone().multiply(third).multiply(hipQ.clone().invert());
    // ogni vertebra prende un terzo della rotazione
    let acc=hipQ.clone();for(const n of ['Spine','Spine1','Spine2']){const r=acc.clone().multiply(third).multiply(acc.clone().invert());this.turn(n,r);acc=r.multiply(acc)}
    this.D=hipQ.clone().multiply(tq);
    // spalle: salgono un poco con il braccio
    const rise=(p,s)=>{const a=p.arm[s];if(!a||a.raw)return 0;if(a.up)return Math.max(0,a.up.y+.1);return /nuca|testa|fronte/.test(a.point||'')?.5:a.at?clamp((a.at.y-1.45)*1.5,0,1):0};
    for(const s of ['dx','sx']){const [N,sg]=SIDES[s],a=lerp(rise(A,s),rise(B,s),k)*20+c.spalle;if(a)this.turn(N+'Shoulder',Q().setFromAxisAngle(V(0,0,1).applyQuaternion(this.D),sg*rad(a)))}
    const arms=()=>{for(const s of ['dx','sx']){const n=this.armNames(s),get=p=>{const a=p.arm[s];if(!a){if(!p.palm[s])return base[s].arm;this.write(n,base[s].arm);return this.solveArm(s,{up:V(0,-1,.05).normalize()},p.palm[s])}return a.raw||this.solveArm(s,a,p.palm[s])};
      const a=get(A),b=get(B);this.write(n,this.mix(a,b,k))}};
    arms();
    for(const s of ['dx','sx']){const n=this.fingerNames(s),auto=p=>{const f=p.fingers[s];if(f)return f.raw||this.solveFingers(s,f);const a=p.arm[s];return a&&!a.raw?this.solveFingers(s,/^(naso|bocca)$/.test(a.point)?HAND.indica:a.point==='centro'||a.point==='terra'||a.point==='tempia'?HAND.aperta:a.up||a.point==='persona'?'98877':HAND.morbida):base[s].fing};
      if(n.length)this.write2(n,this.mix(auto(A),auto(B),k))}
    // gambe: libere (direzioni) o con il piede a terra
    const free=p=>p.ground??(p.leg.dx?.th&&p.leg.sx?.th?1:0),g=Math.max(tip,lerp(free(A),free(B),k)*W);this.ground=lerp(free(A),free(B),k);
    const used=clamp((Math.abs(c.bacinogiu)+Math.abs(c.bacinolato)+Math.abs(c.bacinoavanti)+Math.abs(c.bacinogira)+Math.abs(c.bacinopiega)+c.piedilarghi+lean+Math.abs(bal)*100+hop*100)/4,0,1);
    const legs=()=>{for(const s of ['dx','sx']){
      const n=this.legNames(s),sg=SIDES[s][1],toe=Math.max(0,-c.bacinogiu)/100;
      const plant=(off,flat)=>{const p=base[s].foot.clone().add(V(sg*c.piedilarghi/200,hop+toe,0)),q=base[s].fq.clone();if(off)p.add(off);if(toe&&!off)q.premultiply(Q().setFromAxisAngle(X,Math.asin(Math.min(.9,toe/.13))));
        return {p,q,wide:c.piedilarghi/200}};
      const get=p=>{const l=p.leg[s];if(l?.raw)return l.raw;if(l?.th)return this.solveLeg(s,l);if(l?.foot)return this.solveLeg(s,{},plant(l.foot));
        this.write(n,base[s].leg);let q=base[s].leg;if(used)q=this.mix(q,this.solveLeg(s,{},plant()),used);if(tip)q=this.mix(q,this.solveLeg(s,{th:V(sg*.05,-1,0).normalize()}),tip);return q};
      const a=get(A),b=get(B);this.write(n,this.mix(base[s].leg,this.mix(a,b,k),W))}};
    legs();
    if(g>0){let low=9;for(const n in REST){const p=this.B[n]&&this.pos(n).y-REST[n];if(p<low)low=p}this.shift(V(0,(hop-low)*g,0));}
    else if(hop)this.shift(V(0,hop,0));
    if(g>0||hop)legs();arms();
    this.last={arm:{},fingers:{},leg:{}};for(const s of ['dx','sx']){this.last.arm[s]=this.read(this.armNames(s));this.last.fingers[s]=this.read(this.fingerNames(s));this.last.leg[s]=this.read(this.legNames(s))}
    if(!this.active)this.last=null;
  }
  // Piedi piantati: ognuno resta dov'è nella stanza finché non fa un passo, anche se il corpo gira o si sposta.
  // feet[lato] è la posizione del corpo {x,z,a} quando quel piede si è appoggiato.
  stand(dt,walk){
    const p=this.root.position,now={x:p.x,z:p.z,a:this.root.rotation.y},ang=a=>Math.atan2(Math.sin(a),Math.cos(a));
    const F=this.feet||={dx:{...now},sx:{...now},was:{...now},v:{x:0,z:0,a:0},step:null,last:'sx'},s=this.root.scale.x;
    if(dt>0){const k=1-Math.exp(-dt*14);F.v.x+=((now.x-F.was.x)/dt-F.v.x)*k;F.v.z+=((now.z-F.was.z)/dt-F.v.z)*k;F.v.a+=(ang(now.a-F.was.a)/dt-F.v.a)*k}
    const go={x:now.x-F.was.x,z:now.z-F.was.z,a:ang(now.a-F.was.a)};F.was=now;const lag=f=>Math.hypot(now.x-f.x,now.z-f.z)/.28+Math.abs(ang(now.a-f.a))/.6;
    // camminata, salti, pose a terra e piroette muovono i piedi per conto loro
    if(walk>.04||this.ground>.02||(this.seq&&(this.salto||this.spin))||Math.max(lag(F.dx),lag(F.sx))>4){
      const k=1-Math.exp(-dt*12);F.step=null;for(const q of ['dx','sx']){const f=F[q];f.x+=go.x;f.z+=go.z;f.a+=go.a;f.x+=(now.x-f.x)*k;f.z+=(now.z-f.z)*k;f.a+=ang(now.a-f.a)*k}
      if(Math.max(lag(F.dx),lag(F.sx))<.02)return;
    }else{
      const fast=Math.hypot(F.v.x,F.v.z)/.28+Math.abs(F.v.a)/.6;
      if(!F.step){const a=lag(F.dx),b=lag(F.sx),lim=fast>.25?.42:.05;
        if(Math.max(a,b)>lim){ // parte il piede più indietro; a pari merito quello dal lato del giro
          const q=Math.abs(a-b)<.05?(F.rest&&Math.abs(F.v.a)>.1?(F.v.a>0?'sx':'dx'):F.last==='dx'?'sx':'dx'):a>b?'dx':'sx';F.rest=false;
          F.step={q,t:0,T:clamp(.42-.05*fast,.2,.4),from:{...F[q]},h:clamp(.02+.04*Math.max(a,b),.025,.06)};F.last=q}
        else if(fast<.05&&Math.max(a,b)<.05){F.rest=true;if(Math.max(a,b)<.004)return}
      }
      if(F.step){const S=F.step,f=F[S.q];S.t+=dt;const k=smooth(clamp(S.t/S.T,0,1)),left=Math.max(0,S.T-S.t)+S.T*.5;
        f.x=lerp(S.from.x,now.x+F.v.x*left,k);f.z=lerp(S.from.z,now.z+F.v.z*left,k);f.a=S.from.a+ang(now.a+F.v.a*left-S.from.a)*k;
        S.up=S.h*Math.sin(Math.PI*clamp(S.t/S.T,0,1));if(S.t>=S.T)F.step=null}
    }
    this.frame();const c=Math.cos(now.a),n=Math.sin(now.a),goal={};
    for(const q of ['dx','sx']){const f=F[q],nm=this.legNames(q)[2],r=Q().setFromAxisAngle(Y,ang(f.a-now.a)),dx=f.x-now.x,dz=f.z-now.z;
      goal[q]={p:this.pos(nm).applyQuaternion(r).add(V((dx*c-dz*n)/s,F.step?.q===q?F.step.up:0,(dx*n+dz*c)/s)),q:this.quat(nm).premultiply(r),wide:0}}
    // il peso passa sul piede d'appoggio e il bacino scende quanto basta alle gambe
    F.sway=lerp(F.sway||0,F.step?SIDES[F.step.q][1]*-.02:0,1-Math.exp(-dt*9));
    let low=0;for(const q of ['dx','sx']){const nm=this.legNames(q),h=this.pos(nm[0]),g=goal[q].p,L=(this.len(nm[0],nm[1])+this.len(nm[1],nm[2]))*.995,r=Math.hypot(h.x-g.x,h.z-g.z);low=Math.max(low,h.y-g.y-Math.sqrt(Math.max(.01,L*L-r*r)))}
    F.low=lerp(F.low||0,Math.min(low,.12),1-Math.exp(-dt*16));this.shift(V(F.sway,-F.low,0));
    for(const q of ['dx','sx'])this.solveLeg(q,{},goal[q]);
  }
  write2(names,qs){names.forEach((n,i)=>this.B[n].quaternion.copy(qs[i]))}
}
// spessore attorno alle ossa, per appoggiare il corpo a terra
const REST={Hips:.125,Spine1:.1,Spine2:.11,Head:.1,LeftUpLeg:.095,RightUpLeg:.095,LeftLeg:.06,RightLeg:.06,LeftFoot:.075,RightFoot:.075,LeftToeBase:.06,RightToeBase:.06,LeftArm:.07,RightArm:.07,LeftForeArm:.045,RightForeArm:.045,LeftHand:.035,RightHand:.035};

export const BODY_GUIDE=`Hai la padronanza completa del tuo corpo. Quando ti chiedono un movimento, una posa, un ballo o un'imitazione, componilo tu con [corpo ...]: non ti serve che esista già. Scrivi una o più fasi separate da /, e ogni fase è una serie di chiave=valore. Una fase porta il corpo in una posa; ciò che non nomini resta come nella fase prima. Alla fine torni da sola alla posa naturale, a meno che tu scriva resta: usalo quando la richiesta è una posizione da tenere (alza, girati, siediti, mettiti), non quando è un'azione che finisce (salta, applaudi, balla). Destra e sinistra sono le tue: dx è la tua destra.

Tempo: t=secondi per arrivare alla posa (di norma 0.7; 0.3 è veloce), pausa=secondi di attesa. In fondo: x4 ripete tutta la sequenza, resta mantiene l'ultima posa. [corpo riposo] scioglie la posa.
Direzioni, rispetto al busto: su giu avanti dietro fuori dentro, da sommare con + e pesare con un numero, come avanti+su o 2fuori+giu. Fuori è il lato di quel braccio o gamba.
- braccio, avambraccio: una direzione. Se dai solo braccio, è teso. Gomito piegato: bracciodx=fuori avambracciodx=su.
- mano: porta la mano su un punto, il gomito si regola da solo: ${Object.keys(POINT).filter(p=>p!=='braccio').join(' ')} cuore centro terra persona. Spalla è quella opposta, centro unisce le mani davanti al petto, persona tende la mano a chi ti parla, braccio è il braccio opposto (mani=braccio: braccia conserte). Oppure fuori,altezza,avanti in centimetri: manodx=30,140,40.
- palmo: direzione verso cui guarda, oppure persona. dita: aperta pugno indica pollice vittoria corna telefono ok, oppure cinque cifre dal pollice al mignolo, 0 chiuso e 9 teso: ditadx=09900.
- gamba, stinco: una direzione, la gamba si stacca da terra. piede: spostamento fuori,alto,avanti in centimetri: piededx=0,40,50.
- Aggiungi dx o sx a queste chiavi, oppure usa il plurale per entrambi i lati: mani braccia avambracci palmi dita gambe stinchi piedi.
Gradi: testagira testapiega bustogira bustopiega bacinogira bacinopiega (positivo a destra, negativo a sinistra); testachina bustochina (positivo in giù o in avanti, bustochina fino a 110); spalle (alza, fino a 25).
Centimetri: bacinogiu (piega le ginocchia, fino a 65; negativo: in punta di piedi), bacinolato, bacinoavanti, piedilarghi.
Tutto il corpo: inclina (90 a pancia in giù, -90 sulla schiena, 360 capriola), inclinalato (360 ruota). Solo per quella fase: gira=gradi su te stessa (positivo a destra), avanti e lato=centimetri di spostamento, salto=centimetri.
Con tutte e due le gambe nominate, il corpo si appoggia da solo al pavimento.

Esempi:
- Alza il braccio destro: [corpo bracciodx=su+0.2fuori ditadx=aperta resta]
- Girati di spalle, e resta così: [corpo t=1.2 gira=180 resta]; per tornare a guardare la persona: [corpo riposo]
- Braccia in alto: [corpo braccia=su+fuori dita=aperta pausa=1.5]
- Toccati il naso: [corpo manodx=naso pausa=1]
- Mani sui fianchi, e resta così: [corpo mani=fianco resta]
- Piroetta: [corpo t=0.4 braccia=fuori+avanti bacinogiu=6 / t=1.3 braccia=su bacinogiu=-6 gira=360]
- Tre squat: [corpo t=0.8 braccia=avanti bacinogiu=45 bustochina=25 piedilarghi=20 / t=0.7 braccia=giu bacinogiu=0 bustochina=0 x3]
- Siediti per terra: [corpo t=1.4 gambe=avanti mani=ginocchio resta]
- In ginocchio: [corpo t=1.2 gambe=giu stinchi=dietro mani=coscia resta]
- Inchino: [corpo t=1 manodx=cuore bracciosx=fuori+dietro bustochina=45 testachina=15 pausa=0.6]
- Sdraiati: [corpo t=2 inclina=-90 gambe=giu mani=nuca resta]
- Calcio: [corpo t=0.4 gambadx=dietro+2giu stincodx=dietro braccia=fuori / t=0.25 gambadx=avanti+0.4giu stincodx=avanti pausa=0.2]
- Flessioni: [corpo t=1.5 inclina=68 gambe=giu braccia=avanti / t=0.6 inclina=80 braccia=fuori avambracci=avanti / t=0.6 inclina=68 braccia=avanti avambracci=avanti x4]
- Applauso: [corpo t=0.18 mani=centro dita=aperta / t=0.18 mani=14,125,32 x6]
- Balla: [corpo t=0.4 bacinolato=9 bacinogiu=7 bustopiega=-10 bracciodx=fuori avambracciodx=su bracciosx=giu+fuori avambracciosx=avanti / t=0.4 bacinolato=-9 bustopiega=10 bracciosx=fuori avambracciosx=su bracciodx=giu+fuori avambracciodx=avanti x8]

Combina, varia e inventa: un ballo ha più fasi diverse, un'imitazione muove tutto il corpo. Metti il marcatore all'inizio della risposta e parla poco mentre ti muovi. Un nuovo [corpo] sostituisce il movimento in corso; se eri rimasta in posa, parte da quella. Non dire mai di saper fare solo gesti preimpostati. Se qualcosa è fisicamente impossibile, come volare o afferrare oggetti veri, dillo e proponi il movimento più vicino.`;
