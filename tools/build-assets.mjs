// Prepara i modelli 3D: volto umano (MPFB, CC0) + corpo androide (X Bot, Mixamo).
// Uso: node tools/build-assets.mjs <mpfb.glb> <Xbot.glb> <cartella-uscita>
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {prune,dedup,sparse} from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'fs';
const [,,headSrc,bodySrc,out]=process.argv;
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

const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
const bump=(d,r)=>1-smooth(0,1,d/r);
// Rimodella il volto di partenza: mento piu' sottile, occhi e labbra piu' grandi, naso e fronte piu' piccoli
function sculpt(x,y,z){
  const jaw=1-smooth(1.545,1.635,y),front=smooth(.0,.07,z);
  x*=1-.11*jaw*front*smooth(1.50,1.54,y);
  const nose=bump(Math.hypot((y-1.617)/.028,x/.024),1)*smooth(.125,.15,z);x*=1-.2*nose;z-=.004*nose;
  for(const s of [-1,1]){const ex=s*.0325,d=Math.hypot(x-ex,(y-1.652)*1.15);const k=.15*bump(d,.038)*smooth(.07,.1,z);x=ex+(x-ex)*(1+k);y=1.652+(y-1.652)*(1+k);}
  const lip=bump(Math.hypot(x/.034,(y-1.578)/.022),1)*smooth(.1,.12,z);y=1.578+(y-1.578)*(1+.28*lip);z+=.003*lip;
  if(y>1.675)y=1.675+(y-1.675)*(1-.13*smooth(1.675,1.72,y));
  return [x,y,z];
}
// ---------- testa ----------
{
  const doc=await io.read(headSrc),root=doc.getRoot();
  const rename={'Human':'face','Human.high-poly':'eyes','Human.mindfront_eyebrows_02':'brows','Human.mindfront_eyelashes_02':'lashes','Human.ponytail01':'hair','Human.teeth_base':'teeth','Human.tongue01':'tongue'};
  const scene=root.listScenes()[0],keepNodes=[];
  for(const n of root.listNodes()){
    if(!n.getMesh())continue;
    if(!rename[n.getName()]){n.dispose();continue}
    n.setName(rename[n.getName()]).setSkin(null);keepNodes.push(n);
    for(const p of n.getMesh().listPrimitives()){
      p.setAttribute('JOINTS_0',null).setAttribute('WEIGHTS_0',null);
      for(const t of p.listTargets()){t.setAttribute('NORMAL',null);t.setAttribute('TANGENT',null);
        const a=t.getAttribute('POSITION').getArray();for(let i=0;i<a.length;i++)if(Math.abs(a[i])<2e-5)a[i]=0;}
      if(n.getName()==='face'){const pos=p.getAttribute('POSITION').getArray();
        filterPrimitive(doc,p,i=>pos[i*3+1]>1.462&&(pos[i*3+1]>1.54||Math.abs(pos[i*3])<0.085));}
      {const a=p.getAttribute('POSITION'),b=a.getArray();for(let i=0;i<b.length;i+=3)b.set(sculpt(b[i],b[i+1],b[i+2]),i);a.setArray(b);}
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
      for(const [cx,cy] of [[725,307],[299,725]])for(let y=cy-135;y<cy+135;y++)for(let x=cx-135;x<cx+135;x++){
        const r=Math.hypot(x-cx,y-cy);if(r>124)continue;const o=(y*1024+x)*4;
        const l=Math.min(1,(data[o]*.6+data[o+1]*.3+data[o+2]*.1)/70),limb=1-Math.max(0,(r-98)/26)*.8,pupil=r<41?0:Math.min(1,(r-41)/9);
        const v=pupil*limb*(.35+.75*l),e=3*(y*1024+x);
        const c=[70*v,175*v,225*v];for(let k=0;k<3;k++){data[o+k]=Math.min(255,c[k]);em[e+k]=Math.min(255,c[k]*.9*(r<112?1:0))}
      }
      await sharp(em,{raw:{width:1024,height:1024,channels:3}}).resize(512,512).webp({quality:85}).toFile(out+'/iris.webp');
      img=sharp(data,{raw:{width:1024,height:1024,channels:4}}).resize(512,512);
    }else if(/skinned/.test(name))img=img.removeAlpha().resize(2048,2048);
    else if(/ponytail/.test(name))img=img.resize(1024,1024);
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
  const joints=root.listSkins()[0].listJoints().map(j=>j.getName());
  const headJ=new Set(joints.map((n,i)=>/:(Neck|Head|HeadTop_End|LeftEye|RightEye)$/.test(n)?i:-1));
  for(const m of root.listMeshes())for(const p of m.listPrimitives()){
    const j=p.getAttribute('JOINTS_0').getArray(),w=p.getAttribute('WEIGHTS_0').getArray();
    filterPrimitive(doc,p,i=>{let s=0,t=0;for(let k=0;k<4;k++){t+=w[i*4+k];if(headJ.has(j[i*4+k]))s+=w[i*4+k]}return s<t*.5});
    p.getMaterial().setName(/Joint/i.test(p.getMaterial().getName())?'joints':'shell');
  }
  for(const a of root.listAnimations())if(!['idle','walk','agree','headShake'].includes(a.getName()))a.dispose();
  // Le scale animate del file originale fanno sparire alcune ossa: restano solo rotazioni e bacino
  for(const a of root.listAnimations())for(const c of a.listChannels()){const p=c.getTargetPath();
    if(p==='scale'||(p==='translation'&&!/Hips/.test(c.getTargetNode().getName())))c.dispose();}
  await doc.transform(prune(),dedup());
  await io.write(out+'/body.glb',doc);
}
for(const f of fs.readdirSync(out))console.log(f,fs.statSync(out+'/'+f).size);
