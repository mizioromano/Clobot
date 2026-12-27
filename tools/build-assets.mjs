// Prepara i modelli 3D: volto e corpo umani (MakeHuman/MPFB, CC0) sullo scheletro animato di X Bot (Mixamo).
// Uso: node tools/build-assets.mjs <volto.glb, da volto_blender.py> <Xbot.glb> <corpo.bin, da corpo_blender.py> <cartella-uscita>
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {prune,dedup,sparse} from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'fs';
import {Vector3,Quaternion,Matrix4} from 'three';
const [,,headSrc,bodySrc,corpoSrc,out]=process.argv;
const raw=fs.readFileSync(corpoSrc),hl=raw.readUInt32LE(0),C=JSON.parse(raw.subarray(4,4+hl));
const leggi=(raw,hl,C)=>k=>{const [t,s,o]=C.arrays[k],T={f4:Float32Array,u4:Uint32Array,u2:Uint16Array}[t],n=s.reduce((a,b)=>a*b,1),b=raw.subarray(4+hl+o,4+hl+o+n*T.BYTES_PER_ELEMENT);return new T(new Uint8Array(b).buffer)};
const arr=leggi(raw,hl,C),raO=fs.readFileSync(headSrc.replace('.glb','_ombre.bin')),hO=raO.readUInt32LE(0),ombra=leggi(raO,hO,JSON.parse(raO.subarray(4,4+hO)));
const u8=a=>Uint8Array.from(a,x=>Math.round(Math.min(1,Math.max(0,x))*255));
// ombre morbide di un punto del volto o dei capelli, ritrovato dalla posizione
function ombreDi(nome,pos){const P=ombra(nome+'_p'),A=ombra(nome),M=new Map(),key=(a,i)=>[0,1,2].map(k=>Math.round(a[i*3+k]*2e4)).join();for(let i=0;i<A.length;i++)M.set(key(P,i),A[i]);
  const r=new Float32Array(pos.length/3);let miss=0;for(let i=0;i<r.length;i++){let v=M.get(key(pos,i));if(v===undefined){miss++;let b=9;for(let j=0;j<A.length;j++){const d=(P[j*3]-pos[i*3])**2+(P[j*3+1]-pos[i*3+1])**2+(P[j*3+2]-pos[i*3+2])**2;if(d<b){b=d;v=A[j]}}}r[i]=v}console.log('ombre',nome,'per vicinanza',miss);return r}
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
fs.mkdirSync(out,{recursive:true});

// Tiene solo i triangoli accettati da keep(i) e ricompatta tutti gli attributi
function filterPrimitive(doc,prim,keep){
  const idx=prim.getIndices().getArray(),map=new Map(),ni=[];
  for(let i=0;i<idx.length;i+=3){
    if(!(keep(idx[i])&&keep(idx[i+1])&&keep(idx[i+2])))continue;
    for(let k=0;k<3;k++){const v=idx[i+k];if(!map.has(v))map.set(v,map.size);ni.push(map.get(v));}
  }
  const old=[...map.keys()],buf=doc.getRoot().listBuffers()[0];
  const remap=a=>{const n=a.getElementSize(),s=a.getArray(),r=new s.constructor(old.length*n);
    old.forEach((o,j)=>{for(let k=0;k<n;k++)r[j*n+k]=s[o*n+k]});
    return doc.createAccessor(a.getName()).setType(a.getType()).setArray(r).setNormalized(a.getNormalized()).setBuffer(buf)};
  for(const s of prim.listSemantics())prim.setAttribute(s,remap(prim.getAttribute(s)));
  for(const t of prim.listTargets())for(const s of t.listSemantics())t.setAttribute(s,remap(t.getAttribute(s)));
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ni)).setBuffer(buf));
}

// ---------- testa ----------
{
  const doc=await io.read(headSrc),root=doc.getRoot();
  const rename={'Human':'face','Human.high-poly':'eyes','Human.mindfront_eyelashes_02':'lashes','Human.hair':'hair','Human.teeth_base':'teeth','Human.tongue01':'tongue'};
  const scene=root.listScenes()[0],keepNodes=[];
  for(const n of root.listNodes()){
    if(!n.getMesh())continue;
    if(!rename[n.getName()]){n.dispose();continue}
    n.setName(rename[n.getName()]).setSkin(null);keepNodes.push(n);
    for(const p of n.getMesh().listPrimitives()){
      p.setAttribute('JOINTS_0',null).setAttribute('WEIGHTS_0',null);
      for(const t of p.listTargets()){t.setAttribute('NORMAL',null);t.setAttribute('TANGENT',null);
        const a=t.getAttribute('POSITION').getArray();for(let i=0;i<a.length;i++)if(Math.abs(a[i])<2e-5)a[i]=0;}
      const ao=nome=>p.setAttribute('_AO',doc.createAccessor().setType('SCALAR').setNormalized(true).setArray(u8(ombreDi(nome,p.getAttribute('POSITION').getArray()))).setBuffer(root.listBuffers()[0]));
      if(n.getName()==='hair')ao('hair');
      if(n.getName()==='lashes'){const P=p.getAttribute('POSITION').getArray(),E=root.listNodes().find(x=>/high-poly|^eyes$/.test(x.getName())).getMesh().listPrimitives()[0].getAttribute('POSITION').getArray();let y=0;for(let i=1;i<E.length;i+=3)y+=E[i]*3/E.length;filterPrimitive(doc,p,i=>P[i*3+1]>y-.0045)}   // sotto poche ciglia
      if(n.getName()==='face'){const pos=p.getAttribute('POSITION').getArray();
        // sul collo tiene proprio i triangoli che al corpo mancano
        const P0=arr('base_p'),BV=arr('base_volto'),zona=[];for(let i=0;i<BV.length;i++)if(P0[i*3+1]>1.38&&P0[i*3+1]<1.58&&Math.abs(P0[i*3])<.14)zona.push(i);
        filterPrimitive(doc,p,i=>{const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2];if(y>1.55)return true;if(y<1.40||Math.abs(x)>.12)return false;let b=0,d=9;for(const j of zona){const e=(P0[j*3]-x)**2+(P0[j*3+1]-y)**2+(P0[j*3+2]-z)**2;if(e<d){d=e;b=j}}return BV[b]>0});
        // pesi di testa, collo e petto presi dal corpo, così il collo si piega senza fessure
        const bp=arr('base_p'),bw=arr('base_w'),q=p.getAttribute('POSITION').getArray(),W=new Float32Array(q.length),near=[];
        for(let i=0;i<bp.length/3;i++)if(bp[i*3+1]>1.40&&Math.abs(bp[i*3])<.12)near.push(i);
        for(let v=0;v<q.length/3;v++){if(q[v*3+1]>1.63){W[v*3]=1;continue}let b=0,bd=9;for(const i of near){const d=(bp[i*3]-q[v*3])**2+(bp[i*3+1]-q[v*3+1])**2+(bp[i*3+2]-q[v*3+2])**2;if(d<bd){bd=d;b=i}}
          const t=bw[b*3]+bw[b*3+1]+bw[b*3+2]||1;for(let k=0;k<3;k++)W[v*3+k]=t>.01?bw[b*3+k]/t:+(k===0)}
        p.setAttribute('_COLLO',doc.createAccessor().setType('VEC3').setArray(W).setBuffer(root.listBuffers()[0]));ao('face');}
    }
  }
  root.listSkins().forEach(s=>s.dispose());
  scene.listChildren().forEach(c=>scene.removeChild(c));
  keepNodes.forEach(n=>{n.setTranslation([0,0,0]);scene.addChild(n)});
  root.listNodes().forEach(n=>{if(!keepNodes.includes(n))n.dispose()});
  for(const t of root.listTextures()){
    const name=t.getName();let img=sharp(Buffer.from(t.getImage()));
    if(/eye/.test(name)){
      const {data,info}=await img.resize(1024,1024).ensureAlpha().raw().toBuffer({resolveWithObject:true});
      const em=Buffer.alloc(1024*1024*3);
      // iride verde dipinta fibra per fibra: ambra attorno alla pupilla, verde, bordo scuro che sfuma nel bianco
      let sd=11;const rn=()=>(sd=(sd*16807)%2147483647)/2147483647,fib=Array.from({length:3},(_,o)=>Array.from({length:[46,110,230][o]},rn)),mixc=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t),sm=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
      const nz=(o,t)=>{const A=fib[o],n=A.length,u=((t%1)+1)%1*n,k=Math.floor(u),f=u-k;return A[k%n]*(1-f)+A[(k+1)%n]*f};
      for(const [cx,cy] of [[725,307],[299,725]])for(let y=cy-140;y<cy+140;y++)for(let x=cx-140;x<cx+140;x++){
        const r=Math.hypot(x-cx,y-cy);if(r>134)continue;const o=(y*1024+x)*4,e=3*(y*1024+x),q=r/124,t=Math.atan2(y-cy,x-cx)/(2*Math.PI);
        const w=t+.010*Math.sin(q*9+nz(0,t)*6),f=.45*nz(0,w)+.35*nz(1,w+.003*q)+.30*nz(2,w),coll=.47+.05*(nz(0,t*1.0+.3)-.5);
        let c=mixc([40,60,46],[122,142,102],sm(.25,.85,f));c=mixc(c,mixc([96,72,38],[158,130,76],f),(1-sm(coll-.10,coll+.08,q))*.85);
        c=mixc(c,[150,162,120],.35*Math.exp(-(((q-coll)/.035)**2))*f);c=c.map(v=>v*(.86+.24*sm(.4,.8,q)));
        c=mixc(c,[12,26,22],sm(.78,.98,q)*.88);c=mixc([3,3,4],c,sm(.285,.335,q+.012*(nz(1,t)-.5)));
        const fine=1-sm(.955,1.075,q);em[e]=em[e+1]=em[e+2]=255*Math.max(0,1-Math.abs(q-.80)/.09)*(.35+.65*f);
        for(let k=0;k<3;k++)data[o+k]=data[o+k]*(1-fine)+c[k]*fine;
      }
      await sharp(em,{raw:{width:1024,height:1024,channels:3}}).resize(512,512).webp({quality:85}).toFile(out+'/iris.webp');
      img=sharp(data,{raw:{width:1024,height:1024,channels:4}});
    }else if(/skinned/.test(name))img=img.removeAlpha().resize(2048,2048);
    else if(/capelli/.test(name))img=img.resize(1024,512);
    else img=img.removeAlpha().resize(256,256);
    t.setImage(await img.webp({quality:88}).toBuffer()).setMimeType('image/webp');
  }
  doc.createExtension(ALL_EXTENSIONS.find(e=>e.EXTENSION_NAME==='EXT_texture_webp')).setRequired(true);
  await doc.transform(prune(),dedup(),sparse({ratio:.5}));
  await io.write(out+'/head.glb',doc);
}
// ---------- corpo ----------
{
  const doc=await io.read(bodySrc),root=doc.getRoot();
  // Scheletro: stesse ossa e stessi assi di X Bot, così le animazioni restano valide, ma con le misure del corpo umano.
  const nodes=new Map(root.listNodes().map(n=>[n.getName().replace('mixamorig:',''),n])),J=C.joints,V=a=>new Vector3(...a);
  const rest=n=>{const p=new Vector3(),q=new Quaternion(),s=new Vector3();new Matrix4().fromArray(n.getWorldMatrix()).decompose(p,q,s);return {p,q,s}};
  const R0=new Map([...nodes].map(([k,n])=>[k,rest(n)])),par=k=>nodes.get(k).getParentNode()?.getName().replace('mixamorig:','');
  const between=(a,b)=>new Quaternion().setFromUnitVectors(a.clone().normalize(),b.clone().normalize());
  const frame=(d,n)=>{const x=d.clone().normalize(),z=n.clone().addScaledVector(x,-n.dot(x)).normalize();return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,new Vector3().crossVectors(z,x),z))};
  // rotazione che porta ogni osso dalla posa a T dello scheletro alla posa in cui è modellato il corpo
  const A=new Map(),I=new Quaternion(),dir0=(a,b)=>R0.get(b).p.clone().sub(R0.get(a).p),dir1=(a,b)=>V(J[b]).sub(V(J[a]));
  for(const k of nodes.keys())A.set(k,I);
  for(const S of ['Left','Right']){
    const chain=(k,c,up)=>{const q=between(dir0(k,c).applyQuaternion(up),dir1(k,c)).multiply(up);A.set(k,q);return q};
    const ar=chain(S+'Arm',S+'ForeArm',I),fo=chain(S+'ForeArm',S+'Hand',ar),H=S+'Hand',sg=S==='Left'?1:-1;
    const palm=(f)=>new Vector3().crossVectors(f(H,H+'Middle1'),f(H+'Pinky1',H+'Index1')).multiplyScalar(sg);
    const ha=frame(dir1(H,H+'Middle1'),palm(dir1)).multiply(frame(dir0(H,H+'Middle1'),palm(dir0)).invert());
    const full=frame(dir1(S+'ForeArm',H),palm(dir1)).multiply(frame(dir0(S+'ForeArm',H),palm(dir0)).invert());
    A.set(S+'ForeArm',fo.clone().slerp(full,.5));A.set(H,ha);
    for(const f of ['Thumb','Index','Middle','Ring','Pinky']){let q=ha;for(const i of [1,2])q=chain(H+f+i,H+f+(i+1),q);A.set(H+f+3,q);if(nodes.has(H+f+4))A.set(H+f+4,q)}
    chain(S+'Leg',S+'Foot',chain(S+'UpLeg',S+'Leg',I));
  }
  // posizioni a riposo dalla catena, poi tutto si alza finché la suola tocca terra
  const at=new Map(),order=[];const walk=n=>{const k=n.getName().replace('mixamorig:','');if(n.getName().startsWith('mixamorig'))order.push(k);n.listChildren().forEach(walk)};root.listScenes()[0].listChildren().forEach(walk);
  for(const k of order){const u=par(k);if(k==='Hips'){at.set(k,V(J.Hips));continue}
    const d=J[k]&&J[u]?dir1(u,k).applyQuaternion(A.get(u).clone().invert()):dir0(u,k).multiplyScalar(.9);at.set(k,at.get(u).clone().add(d))}
  const lift=J.LeftFoot[1]-C.ground-at.get('LeftFoot').y;root.listScenes()[0].setExtras({lift});for(const v of at.values())v.y+=lift;
  const hips0=nodes.get('Hips').getTranslation();
  for(const k of order){const u=par(k),P=R0.get(u),o=u&&at.has(u)?at.get(u):P.p;nodes.get(k).setTranslation(at.get(k).clone().sub(o).applyQuaternion(P.q.clone().invert()).divide(P.s).toArray())}
  const hips1=nodes.get('Hips').getTranslation();
  // via il corpo robotico, dentro quello umano
  const buf=root.listBuffers()[0],acc=(a,t)=>doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
  root.listNodes().forEach(n=>{if(n.getMesh())n.dispose()});root.listSkins().forEach(s=>s.dispose());root.listMeshes().forEach(m=>m.dispose());root.listMaterials().forEach(m=>m.dispose());
  const skin=doc.createSkin('corpo'),ib=new Float32Array(C.bones.length*16);
  C.bones.forEach((k,i)=>{skin.addJoint(nodes.get(k));const r=R0.get(k);new Matrix4().compose(V(J[k]),A.get(k).clone().multiply(r.q),r.s).invert().toArray(ib,i*16)});
  skin.setInverseBindMatrices(acc(ib,'MAT4'));
  for(const m of ['skin','dress','skirt','shorts','shoes']){
    const pr=doc.createPrimitive().setIndices(acc(arr(m+'_t'),'SCALAR')).setAttribute('POSITION',acc(arr(m+'_p'),'VEC3')).setAttribute('NORMAL',acc(arr(m+'_n'),'VEC3')).setAttribute('JOINTS_0',acc(arr(m+'_j'),'VEC4')).setAttribute('WEIGHTS_0',acc(arr(m+'_w'),'VEC4')).setMaterial(doc.createMaterial(m));
    if(m==='skin'){const uv=arr('skin_uv');for(let i=1;i<uv.length;i+=2)uv[i]=1-uv[i];pr.setAttribute('TEXCOORD_0',acc(uv,'VEC2'))}
    if(m!=='shorts')pr.setAttribute('_AO',acc(u8(ombra(m)),'SCALAR').setNormalized(true));
    if(m==='dress')pr.setAttribute('_ORLO',acc(u8(arr('dress_e').map(x=>x/.05)),'SCALAR').setNormalized(true));
    root.listScenes()[0].addChild(doc.createNode(m).setMesh(doc.createMesh(m).addPrimitive(pr)).setSkin(skin));
  }
  for(const a of root.listAnimations())if(!['idle','walk','agree','headShake'].includes(a.getName()))a.dispose();
  // Le scale animate del file originale fanno sparire alcune ossa: restano solo rotazioni e bacino
  for(const a of root.listAnimations())for(const c of a.listChannels()){const p=c.getTargetPath();
    if(p==='scale'||(p==='translation'&&!/Hips/.test(c.getTargetNode().getName())))c.dispose();}
  // il bacino animato si muove attorno alla nuova altezza
  for(const a of root.listAnimations())for(const c of a.listChannels())if(c.getTargetPath()==='translation'){const o=c.getSampler().getOutput(),v=o.getArray().slice();for(let i=0;i<v.length;i++)v[i]+=hips1[i%3]-hips0[i%3];o.setArray(v)}
  // postura più raccolta: da ferma piedi vicini e braccia lungo il corpo
  for(const a of root.listAnimations()){const g={idle:[3.6,4],walk:[1.5,3]}[a.getName()];if(!g)continue;
    for(const c of a.listChannels()){if(c.getTargetPath()!=='rotation')continue;const n=c.getTargetNode().getName().replace('mixamorig:',''),m=/^(Left|Right)(UpLeg|Foot|Arm)$/.exec(n);if(!m)continue;
      const deg=(m[2]==='Arm'?-g[1]:m[2]==='Foot'?g[0]:-g[0])*(m[1]==='Left'?1:-1),P=R0.get(par(n)).q,D=P.clone().invert().multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),deg*Math.PI/180)).multiply(P);
      const o=c.getSampler().getOutput(),v=o.getArray().slice(),q=new Quaternion();for(let i=0;i<v.length;i+=4)q.fromArray(v,i).premultiply(D).toArray(v,i);c.getSampler().setOutput(o.clone().setArray(v))}}
  await doc.transform(prune({keepLeaves:true,keepAttributes:true}),dedup());
  await io.write(out+'/body.glb',doc);
}
for(const f of fs.readdirSync(out))console.log(f,fs.statSync(out+'/'+f).size);
