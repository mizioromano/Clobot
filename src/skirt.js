import * as THREE from 'three';
// Gonna del tubino, elastica in larghezza: poche particelle simulate (gravità, tessuto che non si allunga, urti con gambe, bacino, mani e pavimento)
// guidano la superficie fine modellata in Blender, che conserva le sue pieghe.
const CT=40,CR=11,STEP=1/72,v=new THREE.Vector3(),m=new THREE.Matrix4();
export class Skirt{
  // mesh: griglia nr x nt modellata; bones: ossa; root: personaggio
  constructor(mesh,bones,root,nt,nr){
    this.root=root;this.B=bones;this.nt=nt;this.nr=nr;const g=mesh.geometry,P=g.attributes.position,I=g.attributes.skinIndex,W=g.attributes.skinWeight,sk=mesh.skeleton;
    // particelle: campioni della griglia fine, lisciati attorno perché le pieghe restano nella superficie fine
    this.n=CT*CR;this.rest=new Float32Array(this.n*3);this.bi=[];
    for(let r=0;r<CR;r++){const R=Math.round(r*(nr-1)/(CR-1));for(let c=0;c<CT;c++){const i=r*CT+c,C=c*nt/CT,h=nt/20;let x=0,y=0,z=0,s=0;
      for(let d=-h;d<=h;d++){const w=r?1+Math.cos(Math.PI*d/(h+1)):d===0?1:0,k=R*nt+((Math.round(C+d)%nt)+nt)%nt;x+=w*P.getX(k);y+=w*P.getY(k);z+=w*P.getZ(k);s+=w}
      this.rest.set([x/s,y/s,z/s],i*3);const k=R*nt+Math.round(C)%nt;this.bi.push([0,1,2,3].filter(q=>W.getComponent(k,q)>.01).map(q=>[I.getComponent(k,q),W.getComponent(k,q)]))}}
    this.sk=sk;this.mats=sk.bones.map(()=>new THREE.Matrix4());this.used=[...new Set(this.bi.flat().map(x=>x[0]))];
    this.goal=new Float32Array(this.n*3);this.p=new Float32Array(this.n*3);this.q=new Float32Array(this.n*3);
    // legami di distanza: verticali, orizzontali, diagonali e di piega
    const L=[],id=(r,c)=>r*CT+(c+CT)%CT,add=(a,b,k)=>L.push([a,b,k]);
    for(let r=0;r<CR;r++)for(let c=0;c<CT;c++){if(r+1<CR){add(id(r,c),id(r+1,c),1);add(id(r,c),id(r+1,c+1),.35);add(id(r,c+1),id(r+1,c),.35)}if(r)add(id(r,c),id(r,c+1),-.8);if(r+2<CR)add(id(r,c),id(r+2,c),.22);if(r)add(id(r,c),id(r,c+2),.12)}
    this.la=new Uint16Array(L.map(l=>l[0]*3));this.lb=new Uint16Array(L.map(l=>l[1]*3));this.lk=new Float32Array(L.map(l=>l[2]));this.ll=new Float32Array(L.length);const a=this.rest;
    L.forEach(([i,j],k)=>{this.ll[k]=Math.hypot(a[i*3]-a[j*3],a[i*3+1]-a[j*3+1],a[i*3+2]-a[j*3+2])});
    // superficie fine: interpolazione cubica delle particelle più lo scarto delle pieghe
    const N=nt*nr;this.wi=new Uint16Array(N*16);this.ww=new Float32Array(N*16);const cub=t=>[(-t+2*t*t-t*t*t)/2,(2-5*t*t+3*t*t*t)/2,(t+4*t*t-3*t*t*t)/2,(-t*t+t*t*t)/2];
    for(let r=0;r<nr;r++)for(let c=0;c<nt;c++){const fr=r*(CR-1)/(nr-1),fc=c*CT/nt,r0=Math.min(CR-2,Math.floor(fr)),c0=Math.floor(fc),a=cub(fr-r0),b=cub(fc-c0);for(let i=0;i<4;i++)for(let j=0;j<4;j++){const k=(r*nt+c)*16+i*4+j;this.wi[k]=3*id(Math.min(CR-1,Math.max(0,r0+i-1)),c0+j-1);this.ww[k]=a[i]*b[j]}}
    this.S=new Float32Array(N*3);this.F=new Float32Array(N*9);this.off=new Float32Array(N*3);this.surface(this.rest);
    for(let i=0;i<N;i++){const dx=P.getX(i)-this.S[i*3],dy=P.getY(i)-this.S[i*3+1],dz=P.getZ(i)-this.S[i*3+2];for(let k=0;k<3;k++)this.off[i*3+k]=dx*this.F[i*9+k*3]+dy*this.F[i*9+k*3+1]+dz*this.F[i*9+k*3+2]}
    const G=new THREE.BufferGeometry();this.pa=new THREE.BufferAttribute(new Float32Array(P.array),3).setUsage(THREE.DynamicDrawUsage);this.na=new THREE.BufferAttribute(new Float32Array(N*3),3).setUsage(THREE.DynamicDrawUsage);G.setAttribute('position',this.pa);G.setAttribute('normal',this.na);for(const k of ['_ao','_orlo','uv'])if(g.attributes[k])G.setAttribute(k,g.attributes[k]);G.setIndex(g.index);
    this.mesh=new THREE.Mesh(G,mesh.material);this.mesh.name='skirt';this.mesh.frustumCulled=false;this.mesh.castShadow=this.mesh.receiveShadow=true;root.add(this.mesh);mesh.removeFromParent();this.acc=0;this.fresh=true;this.its=7;this.ms=0;
    this.capsules=[];for(const s of ['Left','Right'])this.capsules.push([s+'UpLeg',s+'Leg',.074,.064],[s+'Leg',s+'Foot',.058,.041],[s+'ForeArm',s+'Hand',.035,.035]);this.capsules.push(['LeftUpLeg','RightUpLeg',.080,.080,.27],['LeftUpLeg','RightUpLeg',.07,.07],['Hips','Spine',.056,.052],['grembo','',.062,.056]);
    this.lap=0;   // 1 da seduta: la stoffa si tende da una coscia all'altra
    this.caps=new Float32Array(this.capsules.length*8);this.legs=this.capsules.flatMap((c,i)=>/Leg$/.test(c[0])&&!/UpLeg$/.test(c[1])?[i*8]:[]);this.stuck=new Uint8Array(this.n);this.last=new THREE.Vector3();
  }
  // interpola le particelle e calcola la terna locale (lungo l'orlo, verso il basso, normale)
  surface(p){
    const {S,F,wi,ww,nt,nr}=this,N=nt*nr;
    for(let i=0;i<N;i++){let x=0,y=0,z=0;for(let k=i*16,e=k+16;k<e;k++){const w=ww[k],j=wi[k];x+=w*p[j];y+=w*p[j+1];z+=w*p[j+2]}S[i*3]=x;S[i*3+1]=y;S[i*3+2]=z}
    for(let r=0;r<nr;r++)for(let c=0;c<nt;c++){const i=r*nt+c,a=3*(r*nt+(c+1)%nt),b=3*(r*nt+(c+nt-1)%nt),d=3*(Math.min(nr-1,r+1)*nt+c),u=3*(Math.max(0,r-1)*nt+c);
      let ax=S[a]-S[b],ay=S[a+1]-S[b+1],az=S[a+2]-S[b+2],dx=S[d]-S[u],dy=S[d+1]-S[u+1],dz=S[d+2]-S[u+2],l=Math.hypot(ax,ay,az)||1;ax/=l;ay/=l;az/=l;
      let nx=dy*az-dz*ay,ny=dz*ax-dx*az,nz=dx*ay-dy*ax;l=Math.hypot(nx,ny,nz)||1;nx/=l;ny/=l;nz/=l;const o=i*9;F[o]=ax;F[o+1]=ay;F[o+2]=az;F[o+3]=ay*nz-az*ny;F[o+4]=az*nx-ax*nz;F[o+5]=ax*ny-ay*nx;F[o+6]=nx;F[o+7]=ny;F[o+8]=nz}
  }
  goals(){
    for(const i of this.used)this.mats[i].multiplyMatrices(this.sk.bones[i].matrixWorld,this.sk.boneInverses[i]);const G=this.goal,R=this.rest;
    for(let i=0;i<this.n;i++){let x=0,y=0,z=0;const a=R[i*3],b=R[i*3+1],c=R[i*3+2];for(const [j,w] of this.bi[i]){const e=this.mats[j].elements;x+=w*(e[0]*a+e[4]*b+e[8]*c+e[12]);y+=w*(e[1]*a+e[5]*b+e[9]*c+e[13]);z+=w*(e[2]*a+e[6]*b+e[10]*c+e[14])}G[i*3]=x;G[i*3+1]=y;G[i*3+2]=z}
    const s=this.root.scale.x,K=this.caps;this.capsules.forEach(([a,b,ra,rb,cut=0],i)=>{
      if(a==='grembo'){const o=i*8,q=['LeftUpLeg','RightUpLeg','LeftLeg','RightLeg'].map(n=>this.B[n].matrixWorld.elements);for(let k=0;k<3;k++){K[o+k]=(q[0][12+k]+q[1][12+k])/2;K[o+3+k]=(q[2][12+k]+q[3][12+k])/2}K[o+6]=ra*s*this.lap;K[o+7]=rb*s*this.lap;return}
      const A=this.B[a].matrixWorld.elements,Z=this.B[b].matrixWorld.elements,o=i*8;for(let k=0;k<3;k++){const d=(Z[12+k]-A[12+k])*cut;K[o+k]=A[12+k]+d;K[o+3+k]=Z[12+k]-d}K[o+6]=ra*s;K[o+7]=rb*s});
  }
  // Dopo una mossa ampia un lembo può restare dalla parte sbagliata di una gamba: se tra il suo posto e lui c'è una gamba, lo lascia ripassare
  untangle(){
    const {p,goal,caps,legs,stuck}=this,d2=(o,x,y,z)=>{const ax=caps[o],ay=caps[o+1],az=caps[o+2],bx=caps[o+3]-ax,by=caps[o+4]-ay,bz=caps[o+5]-az,t=Math.min(1,Math.max(0,((x-ax)*bx+(y-ay)*by+(z-az)*bz)/(bx*bx+by*by+bz*bz)));return (x-ax-bx*t)**2+(y-ay-by*t)**2+(z-az-bz*t)**2};
    for(let i=CT;i<this.n;i++){const o=i*3,gx=goal[o],gy=goal[o+1],gz=goal[o+2],x=p[o]-gx,y=p[o+1]-gy,z=p[o+2]-gz;let hit=0;
      if(x*x+y*y+z*z>.0064)for(const l of legs){const r=(caps[l+6]*.6)**2;if(d2(l,gx,gy,gz)<r)continue;for(let k=1;k<7&&!hit;k++)if(d2(l,gx+x*k/7,gy+y*k/7,gz+z*k/7)<r)hit=1}
      stuck[i]=hit?12:Math.max(0,stuck[i]-1)}
  }
  step(){
    const {p,q,goal,n,la,lb,ll,lk,caps}=this,s=this.root.scale.x,g=9.81*STEP*STEP,floor=this.root.position.y+.012,seat=this.lap>.7?this.seat:null;
    for(let i=0;i<CT;i++)for(let k=0;k<3;k++)p[i*3+k]=q[i*3+k]=goal[i*3+k];
    for(let i=CT;i<n;i++){const t=Math.floor(i/CT)/(CR-1),pull=this.stuck[i]?.16:.10*(1-t)*(1-t)+.03,o=i*3;for(let k=0;k<3;k++){const x=p[o+k];let d=(x-q[o+k])*.965;d=d>.05?.05:d<-.05?-.05:d;q[o+k]=x;p[o+k]=x+d+(goal[o+k]-x)*pull-(k===1?g*.55:0)}}
    for(let it=0;it<this.its;it++){
      for(let e=0;e<la.length;e++){const a=la[e],b=lb[e],dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2],d=Math.sqrt(dx*dx+dy*dy+dz*dz)||1e-6,r=d-ll[e]*s,f=r/d*(lk[e]>0?lk[e]:r>0?.3:.8),wa=a<CT*3?0:b<CT*3?1:.5,wb=b<CT*3?0:a<CT*3?1:.5;
        p[a]+=dx*f*wa;p[a+1]+=dy*f*wa;p[a+2]+=dz*f*wa;p[b]-=dx*f*wb;p[b+1]-=dy*f*wb;p[b+2]-=dz*f*wb}
      if(it%2===0)for(let i=CT;i<n;i++){if(this.stuck[i])continue;const o=i*3;let x=p[o],y=p[o+1],z=p[o+2];
        for(let c=0;c<caps.length;c+=8){const ax=caps[c],ay=caps[c+1],az=caps[c+2],bx=caps[c+3]-ax,by=caps[c+4]-ay,bz=caps[c+5]-az;let t=((x-ax)*bx+(y-ay)*by+(z-az)*bz)/(bx*bx+by*by+bz*bz);t=t<0?0:t>1?1:t;
          const dx=x-ax-bx*t,dy=y-ay-by*t,dz=z-az-bz*t,r0=caps[c+6]+(caps[c+7]-caps[c+6])*t,r=r0>.005?r0+.010:0,d2=dx*dx+dy*dy+dz*dz;if(d2<r*r&&d2>1e-9){const d=Math.sqrt(d2),k=(r-d)/d;x+=dx*k;y+=dy*k;z+=dz*k;q[o]+=(x-q[o])*.08;q[o+1]+=(y-q[o+1])*.08;q[o+2]+=(z-q[o+2])*.08}}
        if(y<floor)y=floor;if(seat&&y<seat[0]&&(x-seat[1])*seat[3]+(z-seat[2])*seat[4]<0)y=seat[0];p[o]=x;p[o+1]=y;p[o+2]=z}
    }
  }
  update(dt){
    const t0=performance.now();
    this.goals();v.setFromMatrixPosition(this.B.Hips.matrixWorld);
    if(this.fresh||v.distanceTo(this.last)>.6){const G=this.goal;for(let i=0;i<this.n*3;i+=3){const k=1+.3*i/(this.n*3);this.p[i]=v.x+(G[i]-v.x)*k;this.p[i+1]=G[i+1];this.p[i+2]=v.z+(G[i+2]-v.z)*k}this.q.set(this.p);this.fresh=false;   // parte larga, così si posa senza infilarsi tra le gambe
      for(let i=0;i<40;i++)this.step()}
    this.last.copy(v);this.untangle();this.acc=Math.min(this.acc+dt,STEP*4);while(this.acc>=STEP){this.step();this.acc-=STEP}
    // superficie fine, nello spazio del personaggio
    const e=m.copy(this.root.matrixWorld).invert().elements,L=this.loc||=new Float32Array(this.n*3),p=this.p;for(let i=0;i<this.n*3;i+=3){const x=p[i],y=p[i+1],z=p[i+2];L[i]=e[0]*x+e[4]*y+e[8]*z+e[12];L[i+1]=e[1]*x+e[5]*y+e[9]*z+e[13];L[i+2]=e[2]*x+e[6]*y+e[10]*z+e[14]}
    this.surface(L);const {S,F,off,nt,nr}=this,A=this.pa.array,N=this.na.array;
    for(let i=0;i<nt*nr;i++){const o=i*9,a=off[i*3],b=off[i*3+1],c=off[i*3+2];for(let k=0;k<3;k++)A[i*3+k]=S[i*3+k]+a*F[o+k]+b*F[o+3+k]+c*F[o+6+k]}
    // anche la superficie fine resta fuori da gambe e bacino
    const K=this.lcaps||=new Float32Array(this.caps.length),Q=this.caps,s=this.root.scale.x;
    for(let c=0;c<Q.length;c+=8){for(let k=0;k<6;k+=3)for(let j=0;j<3;j++)K[c+k+j]=e[j]*Q[c+k]+e[4+j]*Q[c+k+1]+e[8+j]*Q[c+k+2]+e[12+j];K[c+6]=Q[c+6]/s;K[c+7]=Q[c+7]/s}
    for(let o=nt*6;o<nt*nr*3;o+=3)for(const c of this.legs){const ax=K[c],ay=K[c+1],az=K[c+2],bx=K[c+3]-ax,by=K[c+4]-ay,bz=K[c+5]-az,x=A[o]-ax,y=A[o+1]-ay,z=A[o+2]-az;let t=(x*bx+y*by+z*bz)/(bx*bx+by*by+bz*bz);t=t<0?0:t>1?1:t;
      const dx=x-bx*t,dy=y-by*t,dz=z-bz*t,r=K[c+6]+(K[c+7]-K[c+6])*t+.006,d2=dx*dx+dy*dy+dz*dz;if(d2<r*r&&d2>1e-9){const k=r/Math.sqrt(d2)-1;A[o]+=dx*k;A[o+1]+=dy*k;A[o+2]+=dz*k}}
    for(let r=0;r<nr;r++)for(let c=0;c<nt;c++){const i=3*(r*nt+c),a=3*(r*nt+(c+1)%nt),b=3*(r*nt+(c+nt-1)%nt),d=3*(Math.min(nr-1,r+1)*nt+c),u=3*(Math.max(0,r-1)*nt+c),ax=A[a]-A[b],ay=A[a+1]-A[b+1],az=A[a+2]-A[b+2],dx=A[d]-A[u],dy=A[d+1]-A[u+1],dz=A[d+2]-A[u+2],x=dy*az-dz*ay,y=dz*ax-dx*az,z=dx*ay-dy*ax,l=Math.hypot(x,y,z)||1;N[i]=x/l;N[i+1]=y/l;N[i+2]=z/l}
    this.pa.needsUpdate=this.na.needsUpdate=true;
    // sul visore lento meno iterazioni, per non perdere fluidità
    this.ms+=(performance.now()-t0-this.ms)*.02;if(this.ms>4&&this.its>4)this.its=4;
  }
}
