import * as THREE from 'three';

const IT={couch:'divano',table:'tavolo',desk:'scrivania',chair:'sedia',bed:'letto',shelf:'scaffale',storage:'mobile',screen:'schermo',lamp:'lampada',plant:'pianta',door:'porta',window:'finestra','wall art':'quadro',other:'oggetto',posto:'posto a sedere'};
const STRUCT=new Set(['floor','ceiling','wall','global mesh']);
const ALIAS={sofa:'couch',armchair:'chair',stool:'chair',cabinet:'storage'};
const SEAT=new Set(['couch','chair','bed','posto']);
const FLAT=new Set(['door','window','wall art']);
const MANY={divano:'divani',tavolo:'tavoli',scrivania:'scrivanie',sedia:'sedie',letto:'letti',scaffale:'scaffali',mobile:'mobili',schermo:'schermi',lampada:'lampade',pianta:'piante',porta:'porte',finestra:'finestre',quadro:'quadri','posto a sedere':'posti a sedere'};
const NUM={un:1,uno:1,una:1,due:2,tre:3,quattro:4,cinque:5,sei:6,sette:7,otto:8,nove:9,dieci:10},ORD=['prim','second','terz','quart','quint','sest','settim','ottav','non','decim'];
// "al terzo divano", "divano tre", "divano numero 3" → ["divano",3]
export function spoken(s){
  let n=0;const w=[];for(const t of s.toLowerCase().replace(/[’']/g,' ').replace(/([a-zà-ù])(\d)/g,'$1 $2').split(/[^a-zà-ù0-9]+/).filter(Boolean)){
    const o=ORD.findIndex(r=>t===r+'o'||t===r+'a');if(/^\d+$/.test(t))n=+t;else if(o>=0)n=o+1;else if(w.length&&NUM[t])n=NUM[t];else if(!/^(il|lo|la|l|i|gli|le|al|allo|alla|sul|sulla|sullo|sull|del|della|numero|n|un|uno|una)$/.test(t))w.push(t)}
  return [w.join(' '),n];
}
const CELL=.1,BODY=.28,v=new THREE.Vector3(),m=new THREE.Matrix4(),inv=new THREE.Matrix4();

const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
export function hull(p){
  p=[...p].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);if(p.length<3)return p;
  const half=q=>{const h=[];for(const x of q){while(h.length>1&&cross(h.at(-2),h.at(-1),x)<=1e-7)h.pop();h.push(x)}h.pop();return h};
  return [...half(p),...half(p.reverse())];
}
export function distPoly(x,z,h){
  let best=Infinity,inside=h.length>2;
  for(let i=0;i<h.length;i++){const a=h[i],b=h[(i+1)%h.length],dx=b[0]-a[0],dz=b[1]-a[1],L=dx*dx+dz*dz||1e-9;
    const t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[1])*dz)/L));best=Math.min(best,Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz));
    if(cross(a,b,[x,z])<0)inside=false;}
  return inside?0:best;
}

// Mappa dei punti in cui può camminare
export class Grid{
  constructor(items){
    const P=items.flatMap(i=>i.foot);const xs=P.map(p=>p[0]),zs=P.map(p=>p[1]),lim=(a,f,d)=>P.length?f(...a)+d:d*3;
    this.x0=lim(xs,Math.min,-1.5);this.z0=lim(zs,Math.min,-1.5);
    this.w=Math.min(300,Math.ceil((lim(xs,Math.max,1.5)-this.x0)/CELL));this.h=Math.min(300,Math.ceil((lim(zs,Math.max,1.5)-this.z0)/CELL));
    this.b=new Uint8Array(this.w*this.h);const doors=items.filter(i=>i.label==='door');
    for(const it of items){
      if(it.label==='floor'||it.label==='ceiling'||it.label==='global mesh'||FLAT.has(it.label)||it.top<.12||it.bottom>1.75)continue;
      const X=it.foot.map(p=>p[0]),Z=it.foot.map(p=>p[1]),r=BODY,i0=this.ix(Math.min(...X)-r),i1=this.ix(Math.max(...X)+r),j0=this.iz(Math.min(...Z)-r),j1=this.iz(Math.max(...Z)+r);
      for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const [x,z]=this.at(i,j);if(distPoly(x,z,it.foot)>r)continue;
        // le porte aprono un varco nelle pareti, non nei mobili
        if(it.label==='wall'&&doors.some(d=>inDoor(x,z,d)))continue;this.b[j*this.w+i]=1;}
    }
  }
  ix(x){return Math.min(this.w-1,Math.max(0,Math.floor((x-this.x0)/CELL)))}
  iz(z){return Math.min(this.h-1,Math.max(0,Math.floor((z-this.z0)/CELL)))}
  at(i,j){return [this.x0+(i+.5)*CELL,this.z0+(j+.5)*CELL]}
  blocked(x,z){return !!this.b[this.iz(z)*this.w+this.ix(x)]}
  clear(a,b){const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/(CELL*.5)));for(let k=0;k<=n;k++)if(this.isB(a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n))return false;return true}
  isB(x,z){const c=this.iz(z)*this.w+this.ix(x);return !!this.b[c]||(this.avoid&&Math.hypot(x-this.avoid[0],z-this.avoid[1])<.42)}
  // Distanze da start verso tutte le celle raggiungibili, poi sceglie quella con costo minore
  route(start,score,avoid=null){
    this.avoid=avoid;const {w,h}=this,N=w*h,D=new Float64Array(N).fill(Infinity),prev=new Int32Array(N).fill(-1),heap=[];
    const push=(d,c)=>{let i=heap.push([d,c])-1;while(i){const p=(i-1)>>1;if(heap[p][0]<=heap[i][0])break;[heap[p],heap[i]]=[heap[i],heap[p]];i=p}};
    const pop=()=>{const t=heap[0],l=heap.pop();if(heap.length){heap[0]=l;let i=0;for(;;){let k=2*i+1;if(k>=heap.length)break;if(k+1<heap.length&&heap[k+1][0]<heap[k][0])k++;if(heap[i][0]<=heap[k][0])break;[heap[k],heap[i]]=[heap[i],heap[k]];i=k}}return t};
    const bl=c=>{const [x,z]=this.at(c%w,(c/w)|0);return this.isB(x,z)};
    const s=this.iz(start[1])*w+this.ix(start[0]);D[s]=0;push(0,s);let best=-1,bs=Infinity;
    while(heap.length){const [d,c]=pop();if(d>D[c])continue;const i=c%w,j=(c/w)|0,cb=bl(c);
      if(!cb){const [x,z]=this.at(i,j),q=score(x,z)+d*.05*CELL;if(q<bs){bs=q;best=c}}
      for(let a=-1;a<2;a++)for(let e=-1;e<2;e++){if(!a&&!e)continue;const I=i+a,J=j+e;if(I<0||J<0||I>=w||J>=h)continue;const n=J*w+I;
        if(!cb&&bl(n))continue;const nd=d+Math.hypot(a,e)*(cb?4:1);if(nd<D[n]){D[n]=nd;prev[n]=c;push(nd,n)}}}
    if(best<0){this.avoid=null;return null}
    const pts=[];for(let c=best;c>=0&&c!==s;c=prev[c])pts.push(this.at(c%w,(c/w)|0));pts.push(start);pts.reverse();
    const out=[];let i=0;while(i<pts.length-1){let k=pts.length-1;while(k>i+1&&!this.clear(pts[i],pts[k]))k--;out.push(pts[k]);i=k}
    this.avoid=null;return out;
  }
}
function inDoor(x,z,d){const a=d.foot[0],b=d.foot.at(-1),dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz)||1,t=((x-a[0])*dx+(z-a[1])*dz)/L,n=Math.abs((x-a[0])*dz-(z-a[1])*dx)/L;return t>.12&&t<L-.12&&n<.45}

// Altezza del pavimento vero: quello riconosciuto dal visore, altrimenti la quota con più superficie orizzontale della scansione.
// Lo zero di local-floor può sbagliare di parecchi centimetri.
const LOW=.2;
function floorHeight(raw){
  const known=[];
  for(const {o,M} of raw)if((o.semanticLabel||'').toLowerCase()==='floor'){const p=o.polygon?o.polygon.map(q=>[q.x,q.y,q.z]):Array.from({length:o.vertices.length/3},(_,i)=>o.vertices.slice(i*3,i*3+3));
    const y=p.map(q=>q[0]*M[1]+q[1]*M[5]+q[2]*M[9]+M[13]).sort((a,b)=>a-b)[p.length>>1];if(Math.abs(y)<1)known.push(y)}
  if(known.length)return known.sort((a,b)=>a-b)[known.length>>1];
  const bins=new Float64Array(52),sum=new Float64Array(52),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),mt=new THREE.Matrix4();
  for(const {o,M} of raw){if(!o.vertices||(o.semanticLabel&&!/global/i.test(o.semanticLabel)))continue;mt.fromArray(M);const I=o.indices;
    for(let i=0;i<I.length;i+=3){a.fromArray(o.vertices,I[i]*3).applyMatrix4(mt);b.fromArray(o.vertices,I[i+1]*3).applyMatrix4(mt);c.fromArray(o.vertices,I[i+2]*3).applyMatrix4(mt);
      const y=(a.y+b.y+c.y)/3;if(Math.abs(y)>.5)continue;b.sub(a);c.sub(a);b.cross(c);const S=b.length()/2;if(!S||Math.abs(b.y)/S/2<.85)continue;const k=Math.round(y/.02)+26;bins[k]+=S;sum[k]+=S*y}}
  let best=0,at=0;for(let k=1;k<51;k++){const S=bins[k-1]+bins[k]+bins[k+1];if(S>best){best=S;at=(sum[k-1]+sum[k]+sum[k+1])/S}}
  return best>1?at:0;
}

export class Room{
  constructor(){this.group=new THREE.Group();this.lines=new THREE.Group();this.group.add(this.lines);this.items=[];this.surf=[];this.flat=[];this.grid=null;this.sig='';this.next=0;this.floor=0;this.poses=new WeakMap();this.nums=new WeakMap();this.past=[];
    this.mat=new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide});
    // La scansione grezza è irregolare vicino a terra: lì non deve mai coprire le scarpe
    this.low={value:0};this.feet={value:new THREE.Vector3()};this.reach={value:LOW};this.radius={value:.6};
    this.scan=new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide});
    this.scan.onBeforeCompile=s=>{s.uniforms.uLow=this.low;s.uniforms.uFeet=this.feet;s.uniforms.uReach=this.reach;s.uniforms.uRadius=this.radius;
      s.vertexShader='varying vec3 vW;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader='varying vec3 vW;uniform float uLow,uReach,uRadius;uniform vec3 uFeet;\n'+s.fragmentShader.replace('#include <map_fragment>',`if(vW.y<uLow+.1||(vW.y<uLow+uReach&&distance(vW.xz,uFeet.xz)<uRadius))discard;`)};}
  get known(){return this.items.length>0}
  clear(){this.items=[];this.surf=[];this.flat=[];this.grid=null;this.sig='';this.next=0;for(const g of [this.group,this.lines])for(const o of [...g.children])if(o!==this.lines){g.remove(o);o.geometry?.dispose()}}
  // Legge ciò che il visore conosce. Restituisce true quando la stanza è cambiata.
  update(frame,ref,time){
    if(!frame||!ref||time<this.next)return false;this.next=time+(this.known?2000:250);
    const raw=[];let sig='';
    const add=(o,space,kind)=>{const pose=frame.getPose(space,ref),M=pose?pose.transform.matrix:this.poses.get(o);if(!M)return;this.poses.set(o,M); // se la posizione manca per un attimo vale l'ultima
      sig+=(o.semanticLabel||'')+o.lastChangedTime+[M[0],M[2],M[12],M[13],M[14]].map(x=>x.toFixed(2))+';';raw.push({o,kind,M})};
    try{frame.detectedMeshes?.forEach(o=>add(o,o.meshSpace,'mesh'));frame.detectedPlanes?.forEach(o=>add(o,o.planeSpace,'plane'));}catch{return false}
    if(!raw.length||sig===this.sig)return false;this.clear();this.sig=sig;this.next=time+2000;this.build(raw);return true;
  }
  build(raw){
    const all=[],F=this.floor=this.low.value=floorHeight(raw);
    for(const {o,kind,M} of raw){
      const mat=new THREE.Matrix4().fromArray(M),w=[];
      if(kind==='mesh')for(let i=0;i<o.vertices.length;i+=3)w.push(new THREE.Vector3().fromArray(o.vertices,i).applyMatrix4(mat));
      else for(const p of o.polygon)w.push(new THREE.Vector3(p.x,p.y,p.z).applyMatrix4(mat));
      if(w.length<3)continue;const ys=w.map(p=>p.y),orient=o.orientation;
      let label=(o.semanticLabel||'').toLowerCase();label=ALIAS[label]||label||(kind==='plane'?(orient?.toLowerCase()==='vertical'?'wall':Math.max(...ys)<F+.1?'floor':'other'):'global mesh');
      let bottom=Infinity,top=-Infinity;for(const y of ys){bottom=Math.min(bottom,y);top=Math.max(top,y)}
      bottom-=F;top-=F;   // da qui in poi le altezze sono dal pavimento
      const global=label==='global mesh';
      const it={label,kind,o,mat,bottom:kind==='plane'&&!STRUCT.has(label)&&!FLAT.has(label)?0:bottom,top,M,foot:global?[]:hull(w.map(p=>[p.x,p.z]))};
      if(FLAT.has(label)||label==='wall')it.foot=segment(it.foot);
      it.center=it.foot.reduce((a,p)=>[a[0]+p[0]/it.foot.length,a[1]+p[1]/it.foot.length],[0,0]);all.push(it);
    }
    this.flat=all.filter(i=>i.kind==='plane'&&SEAT.has(i.label));
    // lo stesso mobile può arrivare sia come volume sia come piano: vince il volume
    const meshes=all.filter(i=>i.kind==='mesh'&&!STRUCT.has(i.label));
    this.items=all.filter(i=>i.kind==='mesh'||STRUCT.has(i.label)||!meshes.some(k=>k.label===i.label&&distPoly(...i.center,k.foot)<.1&&apart(i,k)<.6));
    this.surf=this.surfaces(all,F);this.items.push(...this.guessSeats());
    const count=this.number();
    for(const i of this.items)if(i.name&&count[i.name]>1)i.name+=' '+i.n;
    this.grid=new Grid(this.items);
    for(const i of this.items)if(i.label!=='posto')this.occluder(i);
    this.tags();
  }
  // Ogni mobile tiene il suo numero anche quando la stanza viene riletta in un altro ordine
  number(){
    const count={},used={},L=this.items.filter(i=>!STRUCT.has(i.label));
    const take=(i,n)=>{const u=used[i.name]||=new Set();if(!n||u.has(n))return;u.add(n);i.n=n};
    for(const i of L){i.name=IT[i.label]||i.label;count[i.name]=(count[i.name]||0)+1;if(i.o)take(i,this.nums.get(i.o))}
    for(const i of L)if(!i.n)take(i,this.past.find(q=>q.name===i.name&&Math.hypot(q.x-i.center[0],q.z-i.center[1])<.4)?.n);
    for(const i of L){for(let n=1;!i.n;n++)take(i,n);if(i.o)this.nums.set(i.o,i.n)}
    this.past=L.map(i=>({name:i.name,n:i.n,x:i.center[0],z:i.center[1]}));return count;
  }
  occluder(it){
    if(it.label==='floor'||it.label==='ceiling'||FLAT.has(it.label)||it.top<LOW)return;let g;
    if(it.kind==='mesh'){g=new THREE.BufferGeometry();const pos=new Float32Array(it.o.vertices),src=it.o.indices;g.setAttribute('position',new THREE.BufferAttribute(pos,3));const idx=src;
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx),1));
    }else{
      const s=new THREE.Shape(it.o.polygon.map(p=>new THREE.Vector2(p.x,p.z)));
      if(it.label==='wall'){inv.copy(it.mat).invert();const X=it.o.polygon.map(p=>p.x),Z=it.o.polygon.map(p=>p.z),b=[Math.min(...X)+.005,Math.max(...X)-.005,Math.min(...Z)+.005,Math.max(...Z)-.005];
        for(const d of this.items){if(d.kind!=='plane'||d.label!=='door')continue;m.multiplyMatrices(inv,d.mat);const q=d.o.polygon.map(p=>v.set(p.x,p.y,p.z).applyMatrix4(m).toArray());if(q.some(p=>Math.abs(p[1])>.3))continue;
          const c=(x,a,z)=>Math.min(z,Math.max(a,x)),x0=c(Math.min(...q.map(p=>p[0])),b[0],b[1]),x1=c(Math.max(...q.map(p=>p[0])),b[0],b[1]),z0=c(Math.min(...q.map(p=>p[2])),b[2],b[3]),z1=c(Math.max(...q.map(p=>p[2])),b[2],b[3]);
          if(x1-x0>.3&&z1-z0>.3)s.holes.push(new THREE.Path([[x0,z0],[x1,z0],[x1,z1],[x0,z1]].map(p=>new THREE.Vector2(...p))));}}
      g=new THREE.ShapeGeometry(s);g.rotateX(Math.PI/2);
    }
    const o=new THREE.Mesh(g,it.label==='global mesh'?this.scan:this.mat);o.matrixAutoUpdate=false;o.matrix.copy(it.mat);o.renderOrder=-10;o.frustumCulled=false;this.group.add(o);
    it.occ=o;if(it.label!=='global mesh'){const l=new THREE.LineSegments(new THREE.EdgesGeometry(g),new THREE.LineBasicMaterial({color:it.label==='wall'?0x39c8ff:0xffb84d,toneMapped:false}));l.matrixAutoUpdate=false;l.matrix.copy(it.mat);this.lines.add(l)}
  }
  // Superfici rivolte in alto, dal pavimento in su: servono a trovare la seduta vera di un mobile
  surfaces(all,F){
    const out=[],a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(const it of all){if(it.label!=='global mesh')continue;const P=it.o.vertices,I=it.o.indices;
      for(let i=0;i<I.length;i+=3){a.fromArray(P,I[i]*3).applyMatrix4(it.mat);b.fromArray(P,I[i+1]*3).applyMatrix4(it.mat);c.fromArray(P,I[i+2]*3).applyMatrix4(it.mat);
        const x=(a.x+b.x+c.x)/3,y=(a.y+b.y+c.y)/3-F,z=(a.z+b.z+c.z)/3;if(y<.25||y>1.3)continue;
        const lx=Math.max(a.x,b.x,c.x)-Math.min(a.x,b.x,c.x),lz=Math.max(a.z,b.z,c.z)-Math.min(a.z,b.z,c.z);b.sub(a);c.sub(a);b.cross(c);const S=b.length()/2;if(S<1e-6)continue;
        out.push({x,y,z,S,up:Math.abs(b.y)/S/2>.8,lx,lz})}}
    return out;
  }
  // Nella scansione senza nomi cerca ripiani larghi e bassi, all'altezza di una seduta
  guessSeats(){
    const C=.1,cell=new Map(),key=(i,j)=>i*4096+j;
    for(const t of this.surf){if(!t.up||t.y<.34||t.y>.6)continue;const nx=Math.max(1,Math.round(t.lx/C)),nz=Math.max(1,Math.round(t.lz/C)),n=Math.min(400,nx*nz);
      for(let k=0;k<n;k++){const i=Math.floor((t.x+((k%nx+.5)/nx-.5)*t.lx*(nx>1?.6:0))/C),j=Math.floor((t.z+((((k/nx)|0)+.5)/nz-.5)*t.lz*(nz>1?.6:0))/C),q=cell.get(key(i,j))||{i,j,h:0,S:0};q.h+=t.y*t.S/n;q.S+=t.S/n;cell.set(key(i,j),q)}}
    const tall=this.items.filter(i=>!STRUCT.has(i.label)&&!FLAT.has(i.label)&&i.top>.25),out=[],seen=new Set();
    for(const [k0,c0] of cell){if(seen.has(k0))continue;const h0=c0.h/c0.S,L=[],Qe=[c0];seen.add(k0);
      while(Qe.length){const c=Qe.pop();L.push(c);for(let a=-1;a<2;a++)for(let b=-1;b<2;b++){const k=key(c.i+a,c.j+b),n=cell.get(k);if(n&&!seen.has(k)&&Math.abs(n.h/n.S-h0)<.1){seen.add(k);Qe.push(n)}}}
      if(L.length<18)continue;const foot=hull(L.flatMap(c=>[[c.i*C,c.j*C],[c.i*C+C,c.j*C],[c.i*C,c.j*C+C],[c.i*C+C,c.j*C+C]])),r=rect(foot);if(Math.min(r.a,r.b)<.4||Math.max(r.a,r.b)>3.2)continue;
      const center=[r.x,r.z];if(tall.some(t=>distPoly(...center,t.foot)<.25||distPoly(...t.center,foot)<.1))continue;
      out.push({label:'posto',kind:'mesh',bottom:0,top:h0,foot,center})}
    return out;
  }
  // Dove e come sedersi: bordo della seduta, direzione in cui guardare, altezza. from: dove si trova lei, user: la persona
  seat(it,from,user){
    const r=rect(it.foot),near=(x,z,m=0)=>distPoly(x,z,it.foot)<=m;
    let S=0,h=0;const bins={};for(const t of this.surf)if(t.up&&t.y>.3&&t.y<.68&&near(t.x,t.z)){const k=Math.round(t.y/.04);for(const q of [k-1,k,k+1])bins[q]=(bins[q]||0)+t.S;}
    const k=Object.keys(bins).sort((a,b)=>bins[b]-bins[a])[0];if(k&&bins[k]>.06){for(const t of this.surf)if(t.up&&Math.abs(t.y/.04-k)<1.6&&near(t.x,t.z)){S+=t.S;h+=t.S*t.y}h/=S}
    if(!h)for(const p of this.flat)if(p.label===it.label&&p.top>.3&&p.top<.68&&near(...p.center,.1))h=p.top;
    if(!h)h=it.top>.3&&it.top<.62?it.top:it.label==='bed'?.5:.44;
    // schienale: la parte più alta della seduta, vista dal centro
    let bx=0,bz=0,bs=0;for(const t of this.surf)if(t.y>h+.18&&near(t.x,t.z,.06)){bx+=(t.x-r.x)*t.S;bz+=(t.z-r.z)*t.S;bs+=t.S}if(bs>.05){bx/=bs;bz/=bs}else bx=bz=0;
    const walls=this.items.filter(i=>i.label==='wall');let best=null;
    for(const [ux,uz,dep,wid] of [[r.ux,r.uz,r.a,r.b],[-r.ux,-r.uz,r.a,r.b],[-r.uz,r.ux,r.b,r.a],[r.uz,-r.ux,r.b,r.a]]){
      if(wid<.35)continue;const fx=r.x+ux*dep/2,fz=r.z+uz*dep/2,tx=-uz,tz=ux,m=Math.max(0,wid/2-(wid>1.2?.42:wid/2));
      // punto lungo il bordo più comodo per la persona
      const want=clampN((user[0]-fx)*tx+(user[1]-fz)*tz,-m,m);
      for(const s of new Set([want,0,-m,m])){const ex=fx+tx*s,ez=fz+tz*s,sx=ex+ux*.42,sz=ez+uz*.42;let c=0;
        const free=!this.grid.isB(sx,sz)&&!this.grid.isB(ex+ux*.5,ez+uz*.5);if(!free)c+=6;
        c-=3*(-(bx*ux+bz*uz))/(dep/2);                                            // spalle allo schienale
        if(it.label==='couch'||it.label==='posto')c+=dep>wid*1.15?2:0;            // un divano si usa dal lato lungo
        if(it.label!=='chair')c+=Math.min(2,Math.min(...walls.map(w=>distPoly(r.x-ux*dep/2,r.z-uz*dep/2,w.foot)),2))*.8;
        const du=Math.hypot(user[0]-ex,user[1]-ez)||1;c-=.8*((user[0]-ex)*ux+(user[1]-ez)*uz)/du;c+=.15*Math.hypot(from[0]-sx,from[1]-sz)+.3*Math.abs(s-want);if(du<.45)c+=3;
        if(!best||c<best.c)best={c,ex,ez,ux,uz,dep}}}
    if(!best)return null;const {ex,ez,ux,uz,dep}=best;
    return {x:ex+ux*.31,z:ez+uz*.31,hx:ex-ux*Math.min(.2,dep*.45),hz:ez-uz*Math.min(.2,dep*.45),yaw:Math.atan2(ux,uz),h,it,free:best.c<5};
  }
  // La seduta più vicina con quel nome, o una qualsiasi
  findSeat(name,from){
    const L=this.items.filter(i=>SEAT.has(i.label)),q=(name||'').trim().toLowerCase(),d=i=>distPoly(...from,i.foot);if(!L.length)return null;
    const [w,n]=spoken(q),G=n?[]:L.filter(i=>i.name.replace(/ \d+$/,'')===w);if(G.length)return G.sort((a,b)=>d(a)-d(b))[0];
    const it=q&&this.find(q);if(it&&SEAT.has(it.label))return it;if(n&&L.some(i=>i.name.replace(/ \d+$/,'')===w))return null;const g=L.filter(i=>i.label==='posto');
    if(q&&!/post|sedut|seder|qualsiasi/.test(q))return g.sort((a,b)=>d(a)-d(b))[0]||null;return L.sort((a,b)=>d(a)-d(b))[0];
  }
  // Da sedute le parti finte del mobile (il volume pieno) non devono coprirla
  sitting(seat){this.reach.value=seat?seat.h+.14:LOW;this.radius.value=seat?.85:.6;for(const i of this.items)if(i.occ&&i.label!=='global mesh'&&i.label!=='wall')i.occ.visible=!(seat&&distPoly(seat.hx,seat.hz,i.foot)<.25)}
  // Cartellini con i nomi, visibili insieme ai contorni
  tags(){
    for(const i of this.items){if(!i.name&&i.label!=='wall')continue;if(i.label==='wall'||/^oggetto/.test(i.name))continue;
      const c=document.createElement('canvas');c.width=512;c.height=112;const g=c.getContext('2d');g.font='600 58px system-ui,sans-serif';const w=Math.min(500,g.measureText(i.name).width+56);g.fillStyle='rgba(12,15,20,.82)';g.beginPath();g.roundRect(256-w/2,8,w,96,30);g.fill();g.fillStyle='#ffd08a';g.textAlign='center';g.textBaseline='middle';g.fillText(i.name,256,58);
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,transparent:true,toneMapped:false}));s.scale.set(.55,.12,1);s.position.set(i.center[0],this.floor+Math.min(1.9,Math.max(.5,i.top+.18)),i.center[1]);s.renderOrder=20;this.lines.add(s)}
    // un posto trovato dalla forma non ha contorno proprio
    for(const i of this.items)if(i.label==='posto'){const l=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(i.foot.map(p=>new THREE.Vector3(p[0],this.floor+i.top+.01,p[1]))),new THREE.LineBasicMaterial({color:0xffb84d,toneMapped:false}));this.lines.add(l)}
  }
  get names(){return this.items.filter(i=>i.name&&!/^oggetto/.test(i.name)).map(i=>i.name)}
  get seats(){return this.items.filter(i=>SEAT.has(i.label)).map(i=>i.name)}
  find(name){
    name=name.trim().toLowerCase();const L=this.items.filter(i=>i.name);
    const base=i=>i.name.replace(/ \d+$/,''),[w,n]=spoken(name),one=L.find(i=>i.name===name)||L.find(i=>i.name===w+' '+n);if(one)return one;
    const G=L.filter(i=>base(i)===w);if(n&&G.length>1)return null;   // chiede un numero che non c'è: meglio non andare da un altro
    return G[0]||(w&&(L.find(i=>i.name.startsWith(w))||L.find(i=>w.startsWith(base(i)))))||undefined;
  }
  path(from,to,avoid){return this.grid?.route(from,(x,z)=>Math.hypot(x-to[0],z-to[1]),avoid)||null}
  pathTo(item,from,user){return this.grid.route(from,(x,z)=>distPoly(x,z,item.foot)+.12*Math.hypot(x-user[0],z-user[1]),user)}
  // Descrizione per Claude, dal punto di vista della persona
  describe(user,yaw,robot,where){
    const side=(x,z)=>{const a=Math.atan2(x-user[0],z-user[1]),d=Math.atan2(Math.sin(a-yaw),Math.cos(a-yaw))*180/Math.PI;return Math.abs(d)<35?'davanti':Math.abs(d)>145?'dietro':d>0?'a sinistra':'a destra'};
    const all=this.items.filter(i=>i.name&&!/^oggetto/.test(i.name)),far=i=>distPoly(...robot,i.foot);
    // i mobili ci sono sempre tutti; porte, finestre e quadri solo i più vicini
    const flat=new Set(all.filter(i=>FLAT.has(i.label)).sort((a,b)=>far(a)-far(b)).slice(0,12)),L=all.filter(i=>!FLAT.has(i.label)||flat.has(i));if(!L.length)return 'Vedi la stanza, ma non riconosci nessun mobile.';
    const near=L.map(i=>[distPoly(...robot,i.foot),i]).sort((a,b)=>a[0]-b[0])[0],S=this.seats;
    const kinds=new Map();for(const i of L){const b=i.name.replace(/ \d+$/,'');kinds.set(b,[...(kinds.get(b)||[]),i])}
    const one=i=>i.name+(where?` (${side(...i.center)} rispetto alla persona)`:'');
    return `Attorno a te, adesso: ${[...kinds].map(([b,g])=>g.length>1?`${g.length} ${MANY[b]||b}, cioè ${g.sort((a,b)=>a.n-b.n).map(one).join(', ')}`:one(g[0])).join('; ')}. ${S.length?`Puoi sederti su: ${S.join(', ')}.`:'Non c\'è nulla su cui sederti.'}${where&&near[0]<.9?` Sei accanto a: ${near[1].name}.`:''}`;
  }
}
const apart=(a,b)=>{const p=rect(a.foot),q=rect(b.foot);return Math.hypot(p.x-q.x,p.z-q.z)};
const clampN=(x,a,b)=>Math.min(b,Math.max(a,x));
// Rettangolo più piccolo che contiene la pianta: centro, asse u, lati a (lungo u) e b
function rect(h){let best=null;for(let i=0;i<h.length;i++){const p=h[i],q=h[(i+1)%h.length],L=Math.hypot(q[0]-p[0],q[1]-p[1]);if(L<1e-4)continue;const ux=(q[0]-p[0])/L,uz=(q[1]-p[1])/L,U=h.map(k=>k[0]*ux+k[1]*uz),W=h.map(k=>-k[0]*uz+k[1]*ux),u0=Math.min(...U),u1=Math.max(...U),w0=Math.min(...W),w1=Math.max(...W),A=(u1-u0)*(w1-w0);
  if(!best||A<best.A){const u=(u0+u1)/2,w=(w0+w1)/2;best={A,ux,uz,a:u1-u0,b:w1-w0,x:u*ux-w*uz,z:u*uz+w*ux}}}return best||{ux:1,uz:0,a:.5,b:.5,x:h[0]?.[0]||0,z:h[0]?.[1]||0}}
// porte, finestre e pareti viste dall'alto sono segmenti: tiene i due estremi più lontani
function segment(h){let best=[h[0],h.at(-1)],d=-1;for(const a of h)for(const b of h){const q=Math.hypot(a[0]-b[0],a[1]-b[1]);if(q>d){d=q;best=[a,b]}}return best}
