import * as THREE from 'three';

const IT={couch:'divano',table:'tavolo',desk:'scrivania',chair:'sedia',bed:'letto',shelf:'scaffale',storage:'mobile',screen:'schermo',lamp:'lampada',plant:'pianta',door:'porta',window:'finestra','wall art':'quadro',other:'oggetto'};
const STRUCT=new Set(['floor','ceiling','wall','global mesh']);
const FLAT=new Set(['door','window','wall art']);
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
  constructor(){this.group=new THREE.Group();this.lines=new THREE.Group();this.group.add(this.lines);this.items=[];this.grid=null;this.sig='';this.next=0;this.show=false;this.floor=0;
    this.mat=new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide});
    // La scansione grezza è irregolare vicino a terra: lì non deve mai coprire le scarpe
    this.low={value:0};this.feet={value:new THREE.Vector3()};
    this.scan=new THREE.MeshBasicMaterial({colorWrite:false,side:THREE.DoubleSide});
    this.scan.onBeforeCompile=s=>{s.uniforms.uLow=this.low;s.uniforms.uFeet=this.feet;
      s.vertexShader='varying vec3 vW;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader='varying vec3 vW;uniform float uLow;uniform vec3 uFeet;\n'+s.fragmentShader.replace('#include <map_fragment>',`if(vW.y<uLow+.1||(vW.y<uLow+${LOW}&&distance(vW.xz,uFeet.xz)<.6))discard;`)};}
  get known(){return this.items.length>0}
  clear(){this.items=[];this.grid=null;this.sig='';this.next=0;for(const g of [this.group,this.lines])for(const o of [...g.children])if(o!==this.lines){g.remove(o);o.geometry.dispose()}}
  // Legge ciò che il visore conosce. Restituisce true quando la stanza è cambiata.
  update(frame,ref,time){
    if(!frame||!ref||time<this.next)return false;this.next=time+(this.known?2000:250);
    const raw=[];let sig='';
    const add=(o,space,kind)=>{const pose=frame.getPose(space,ref);if(!pose)return;const M=pose.transform.matrix;sig+=(o.semanticLabel||'')+o.lastChangedTime+[M[0],M[2],M[12],M[13],M[14]].map(x=>x.toFixed(2))+';';raw.push({o,kind,M})};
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
      let label=(o.semanticLabel||'').toLowerCase()||(kind==='plane'?(orient?.toLowerCase()==='vertical'?'wall':Math.max(...ys)<F+.1?'floor':'other'):'global mesh');
      let bottom=Infinity,top=-Infinity;for(const y of ys){bottom=Math.min(bottom,y);top=Math.max(top,y)}
      bottom-=F;top-=F;   // da qui in poi le altezze sono dal pavimento
      const global=label==='global mesh';
      const it={label,kind,o,mat,bottom:kind==='plane'&&!STRUCT.has(label)&&!FLAT.has(label)?0:bottom,top,foot:global?[]:hull(w.map(p=>[p.x,p.z]))};
      if(FLAT.has(label)||label==='wall')it.foot=segment(it.foot);
      it.center=it.foot.reduce((a,p)=>[a[0]+p[0]/it.foot.length,a[1]+p[1]/it.foot.length],[0,0]);all.push(it);
    }
    // lo stesso mobile può arrivare sia come volume sia come piano: vince il volume
    const meshes=all.filter(i=>i.kind==='mesh'&&!STRUCT.has(i.label));
    this.items=all.filter(i=>i.kind==='mesh'||STRUCT.has(i.label)||!meshes.some(k=>k.label===i.label&&distPoly(...i.center,k.foot)<.1));
    const count={};for(const i of this.items)if(!STRUCT.has(i.label)){const n=IT[i.label]||i.label;count[n]=(count[n]||0)+1;i.name=n;i.n=count[n]}
    for(const i of this.items)if(i.name&&count[i.name]>1)i.name+=' '+i.n;
    this.grid=new Grid(this.items);
    for(const i of this.items)this.occluder(i);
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
    if(it.label!=='global mesh'){const l=new THREE.LineSegments(new THREE.EdgesGeometry(g),new THREE.LineBasicMaterial({color:it.label==='wall'?0x39c8ff:0xffb84d,toneMapped:false}));l.matrixAutoUpdate=false;l.matrix.copy(it.mat);this.lines.add(l)}
  }
  find(name){
    name=name.trim().toLowerCase();const L=this.items.filter(i=>i.name);
    return L.find(i=>i.name===name)||L.find(i=>i.name.startsWith(name))||L.find(i=>name.startsWith(i.name.replace(/ \d+$/,'')));
  }
  path(from,to,avoid){return this.grid?.route(from,(x,z)=>Math.hypot(x-to[0],z-to[1]),avoid)||null}
  pathTo(item,from,user){return this.grid.route(from,(x,z)=>distPoly(x,z,item.foot)+.12*Math.hypot(x-user[0],z-user[1]),user)}
  // Descrizione per Claude, dal punto di vista della persona
  describe(user,yaw,robot){
    const side=(x,z)=>{const a=Math.atan2(x-user[0],z-user[1]),d=Math.atan2(Math.sin(a-yaw),Math.cos(a-yaw))*180/Math.PI;return Math.abs(d)<35?'davanti':Math.abs(d)>145?'dietro':d>0?'a sinistra':'a destra'};
    const L=this.items.filter(i=>i.name&&!/^oggetto/.test(i.name)).slice(0,25);if(!L.length)return '';
    const near=L.map(i=>[distPoly(...robot,i.foot),i]).sort((a,b)=>a[0]-b[0])[0];
    return `Nella stanza vera ci sono, rispetto alla persona: ${L.map(i=>`${i.name} (${side(...i.center)}, ${Math.max(.5,Math.round(distPoly(...user,i.foot)*2)/2).toLocaleString('it-IT')} m)`).join(', ')}.${near[0]<.9?` Tu sei accanto a: ${near[1].name}.`:''}`;
  }
}
// porte, finestre e pareti viste dall'alto sono segmenti: tiene i due estremi più lontani
function segment(h){let best=[h[0],h.at(-1)],d=-1;for(const a of h)for(const b of h){const q=Math.hypot(a[0]-b[0],a[1]-b[1]);if(q>d){d=q;best=[a,b]}}return best}
