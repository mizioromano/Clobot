import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Body,parseBody} from './body.js';

const {clamp,lerp,damp}=THREE.MathUtils;
const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
const q1=new THREE.Quaternion(),q2=new THREE.Quaternion(),q3=new THREE.Quaternion(),v1=new THREE.Vector3(),v2=new THREE.Vector3();
const angDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

const EXPR={
  neutro:{mouthSmileLeft:.05,mouthSmileRight:.05,eyeSquintLeft:.12,eyeSquintRight:.12},
  sorride:{mouthSmileLeft:.34,mouthSmileRight:.34,cheekSquintLeft:.4,cheekSquintRight:.4,eyeSquintLeft:.3,eyeSquintRight:.3},
  seducente:{mouthSmileLeft:.32,mouthSmileRight:.18,eyeSquintLeft:.28,eyeSquintRight:.28,browOuterUpLeft:.4,browDownRight:.12},
  ride:{mouthSmileLeft:.62,mouthSmileRight:.62,jawOpen:.18,cheekSquintLeft:.7,cheekSquintRight:.7,eyeSquintLeft:.55,eyeSquintRight:.55},
  sorpresa:{browInnerUp:.7,browOuterUpLeft:.6,browOuterUpRight:.6,eyeWideLeft:.55,eyeWideRight:.55,jawOpen:.12},
  pensa:{browInnerUp:.2,browDownLeft:.28,mouthPressLeft:.3,mouthPressRight:.3,mouthLeft:.15},
  triste:{browInnerUp:.6,mouthFrownLeft:.4,mouthFrownRight:.4,eyeSquintLeft:.15,eyeSquintRight:.15},
};
export const STATE_COLORS={idle:0x39c8ff,listening:0x2be8c0,thinking:0xa97bff,speaking:0xff7fb8};

const GLSL_REVEAL=`if(vWorldY>uReveal)discard;`;
const GLSL_EDGE=`totalEmissiveRadiance+=uGlow*3.*smoothstep(.05,0.,uReveal-vWorldY);`;

export class Avatar{
  constructor(){
    this.root=new THREE.Group();
    this.u={uGlow:{value:new THREE.Color(STATE_COLORS.idle)},uLevel:{value:0},uTime:{value:0},uReveal:{value:99}};
    this.glowTarget=new THREE.Color(STATE_COLORS.idle);
    this.state='idle';this.expr='neutro';this.exprUntil=0;this.morphs={};this.t=0;
    this.blinkAt=2;this.blink=0;this.wink=0;this.sacc=new THREE.Vector2();this.saccAt=0;
    this.yaw=0;this.lookYaw=0;this.lookPitch=0;this.target=null;this.walkW=0;this.waveT=-1;this.talk=0;
    this.visemes=[];this.audioLevel=()=>0;this.audioTime=()=>0;this.onArrive=null;
  }
  async load(base='assets/',onProgress){
    const L=new GLTFLoader();const done={};
    const get=n=>L.loadAsync(base+n,e=>{done[n]=e.loaded;onProgress?.(Object.values(done).reduce((a,b)=>a+b,0)/10.4e6)});
    const [body,head,iris]=await Promise.all([get('body.glb'),get('head.glb'),new THREE.TextureLoader().loadAsync(base+'iris.webp')]);
    iris.flipY=false;iris.colorSpace=THREE.SRGBColorSpace;
    this.root.add(body.scene);this.bones={};
    body.scene.traverse(o=>{
      if(o.isBone)this.bones[o.name.replace('mixamorig','')]=o;
      if(o.isMesh){o.frustumCulled=false;const joints=o.material.name==='joints';o.material=joints?this.jointMat():this.shellMat(o);}
    });
    this.root.updateMatrixWorld(true);
    // il volto umano prende il posto della testa dell'androide
    const h=head.scene;h.position.set(0,.012,-.046);this.root.add(h);h.updateMatrixWorld(true);
    this.faceMeshes=[];
    h.traverse(o=>{
      if(!o.isMesh)return;o.frustumCulled=false;
      if(o.morphTargetDictionary)this.faceMeshes.push(o);
      const m=o.material;
      if(o.name==='face')o.material=this.faceMat(m.map);
      else if(o.name==='eyes')o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,alphaTest:.5,roughness:.08,metalness:0,emissiveMap:iris,emissive:0xffffff,envMapIntensity:1.1}),{emis:'totalEmissiveRadiance*=uGlow*(.55+.8*uLevel);'});
      else if(o.name==='lashes')o.material=this.patch(new THREE.MeshStandardMaterial({color:0x0a0708,roughness:.8,side:2}));
      else if(o.name==='hair'){o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,roughness:.52,metalness:0,envMapIntensity:.4,side:2,alphaTest:.45}));this.hair=o;}
      else o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,color:0xc9c0ba,roughness:.4,envMapIntensity:.6}));
    });
    if(this.hair)this.hair=this.skinHair(this.hair);
    this.bones.Head.attach(h);
    this.addCore();
    this.body=new Body(this.root,this.bones);
    // animazioni
    this.mixer=new THREE.AnimationMixer(body.scene);const clip=n=>body.animations.find(a=>a.name===n);
    this.idle=this.mixer.clipAction(clip('idle'));this.walk=this.mixer.clipAction(clip('walk'));
    this.idle.play();this.walk.play();this.walk.setEffectiveWeight(0);
    this.adds={};for(const n of ['agree','headShake']){const c=THREE.AnimationUtils.makeClipAdditive(clip(n));const a=this.mixer.clipAction(c,undefined,THREE.AdditiveAnimationBlendMode);a.setLoop(THREE.LoopOnce);this.adds[n]=a;}
    const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),gr=g.createRadialGradient(64,64,4,64,64,62);
    gr.addColorStop(0,'rgba(0,0,0,.62)');gr.addColorStop(.45,'rgba(0,0,0,.3)');gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);
    this.shadow=new THREE.Mesh(new THREE.PlaneGeometry(.95,.8),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),transparent:true,depthWrite:false}));
    this.shadow.rotation.x=-Math.PI/2;this.shadow.position.y=.004;this.root.add(this.shadow);
    return this;
  }
  // Aggiunge a ogni materiale l'effetto di comparsa e, se serve, codice proprio
  patch(mat,{frag='',emis='',pre='',rough=''}={}){
    mat.onBeforeCompile=s=>{
      Object.assign(s.uniforms,this.u);
      s.vertexShader='varying vec3 vRest;varying float vWorldY;\n'+s.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvRest=position;')
        .replace('#include <project_vertex>','#include <project_vertex>\nvWorldY=(modelMatrix*vec4(transformed,1.)).y;');
      s.fragmentShader='varying vec3 vRest;varying float vWorldY;uniform vec3 uGlow;uniform float uLevel,uTime,uReveal;\n'+pre+s.fragmentShader
        .replace('#include <map_fragment>','#include <map_fragment>\n'+GLSL_REVEAL+frag)
        .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n'+rough)
        .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+emis+GLSL_EDGE);
    };
    mat.customProgramCacheKey=()=>pre+frag+emis+rough;
    return mat;
  }
  // I capelli seguono la testa in alto e il busto dove poggiano sulle spalle
  skinHair(o){
    const B=this.bones,bones=[B.Head,B.Neck,B.Spine2],g=o.geometry,P=g.attributes.position,n=P.count,I=new Uint16Array(n*4),W=new Float32Array(n*4);
    for(let i=0;i<n;i++){const y=P.getY(i),h=THREE.MathUtils.smoothstep(y,1.47,1.6),c=1-THREE.MathUtils.smoothstep(y,1.38,1.5);I.set([0,1,2,0],i*4);W.set([h,Math.max(0,1-h-c),c,0],i*4);const s=W[i*4]+W[i*4+1]+W[i*4+2];for(let k=0;k<3;k++)W[i*4+k]/=s}
    g.setAttribute('skinIndex',new THREE.BufferAttribute(I,4));g.setAttribute('skinWeight',new THREE.BufferAttribute(W,4));
    const m=new THREE.SkinnedMesh(g,o.material);m.name='hair';m.frustumCulled=false;m.position.setFromMatrixPosition(o.matrixWorld);m.quaternion.setFromRotationMatrix(o.matrixWorld);
    o.removeFromParent();this.root.add(m);m.updateMatrixWorld(true);m.bind(new THREE.Skeleton(bones),m.matrixWorld);return m;
  }
  shellMat(o){
    // busto e bacino rosso scuro, arti perlati
    const g=o.geometry,J=g.attributes.skinIndex,W=g.attributes.skinWeight,c=new Float32Array(J.count*3),red=o.skeleton.bones.map(b=>/Spine|Hips|Shoulder|Neck/.test(b.name)),A=new THREE.Color(0x4d0309),L=new THREE.Color(0xe6eaf0);
    for(let i=0;i<J.count;i++){let w=0;for(let k=0;k<4;k++)if(red[J.getComponent(i,k)])w+=W.getComponent(i,k);const q=w>.5?A:L;c.set([q.r,q.g,q.b],i*3)}
    g.setAttribute('color',new THREE.BufferAttribute(c,3));
    return this.patch(new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.24,metalness:.08,envMapIntensity:1.1}),{
      emis:`{float f=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.);totalEmissiveRadiance+=uGlow*f*.12;}`});
  }
  jointMat(){
    return this.patch(new THREE.MeshStandardMaterial({color:0x14171d,roughness:.33,metalness:.85,envMapIntensity:1.2}),{
      emis:`{float f=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.5);totalEmissiveRadiance+=uGlow*f*(.35+.5*uLevel);}`});
  }
  faceMat(map){
    // pelle fino alla mandibola, sotto il collo meccanico ad anelli
    return this.patch(new THREE.MeshStandardMaterial({map,roughness:.5,metalness:0,envMapIntensity:.8}),{
      frag:`float nd=vRest.y+vRest.z*.28-1.577;float nk=smoothstep(.0008,-.0008,nd);
        diffuseColor.rgb*=mix(vec3(.80,.66,.58),vec3(1.),smoothstep(.12,.02,diffuseColor.r));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.014,.02),nk);`,
      rough:`roughnessFactor=mix(roughnessFactor,.35,nk);metalnessFactor=.85*nk;`,
      emis:`{float ln=smoothstep(.0018,.0005,abs(nd+.002));
        float ring=nk*smoothstep(.0014,.0005,abs(fract((vRest.y+vRest.z*.28)/.022)*.022-.011));
        float f=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.);
        totalEmissiveRadiance+=uGlow*(ln*(.9+1.6*uLevel)+ring*(.35+.9*uLevel)+nk*f*.16);}`});
  }
  addCore(){
    // nucleo luminoso sul petto e vita snella che chiude il busto
    const g=new THREE.Group(),glow=this.patch(new THREE.MeshStandardMaterial({color:0x000000}),{emis:'totalEmissiveRadiance+=uGlow*(1.+2.*uLevel+.15*sin(uTime*2.));'});
    const dark=this.jointMat();
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.021,.0028,10,48),glow),rim=new THREE.Mesh(new THREE.TorusGeometry(.028,.004,10,48),dark),dot=new THREE.Mesh(new THREE.CircleGeometry(.009,24),glow);
    const back=new THREE.Mesh(new THREE.CircleGeometry(.027,40),dark);back.position.z=.001;dot.position.z=.003;g.add(ring,rim,dot,back);g.position.set(0,1.375,.2);
    // appoggia il nucleo sulla superficie del busto
    this.root.updateMatrixWorld(true);const meshes=[];this.root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)});
    const hit=new THREE.Raycaster(new THREE.Vector3(0,1.36,1),new THREE.Vector3(0,0,-1)).intersectObjects(meshes,false)[0];
    if(hit){g.position.copy(hit.point);g.position.z+=.001;g.lookAt(v1.copy(hit.point).add(hit.normal))}
    this.root.add(g);this.bones.Spine2.attach(g);
    const w=new THREE.Mesh(new THREE.CylinderGeometry(.078,.082,.12,40,1),dark);w.scale.z=.8;w.position.set(0,1.19,.012);this.root.add(w);this.bones.Spine1.attach(w);
  }
  setState(s){this.state=s;this.glowTarget.set(STATE_COLORS[s]??STATE_COLORS.idle);}
  setExpression(n,sec=5){if(EXPR[n]){this.expr=n;this.exprUntil=this.t+sec;}}
  gesture(n){
    if(n==='saluta')this.waveT=0;
    else if(n==='annuisce')this.playAdd('agree');
    else if(n==='nega')this.playAdd('headShake');
    else if(n==='occhiolino')this.wink=1;
    else this.setExpression(n);
  }
  // Movimento composto dal cervello, per esempio "corpo braccia=su pausa=1"
  move(text,append){const c=parseBody(text);if(c){this.waveT=-1;this.body.play(c,append)}return !!c}
  playAdd(n){const a=this.adds[n];a.reset();a.setEffectiveWeight(1);a.play();}
  walkTo(p){this.walkPath([[p.x,p.z]]);}
  // Percorre una serie di punti [x,z]
  walkPath(pts){
    const b=this.body;if(b?.active){this.yaw+=b.yaw;b.yaw=0;if(b.moving||b.grounded)b.stop()}   // prima si rialza
    this.path=pts.map(q=>new THREE.Vector3(q[0],this.root.position.y,q[1]));this.target=this.path.shift()||null;}
  place(p,yaw){this.root.position.copy(p);this.yaw=yaw;this.root.rotation.y=yaw;this.target=null;this.path=null;}
  reveal(){this.u.uReveal.value=this.root.position.y-.05;this.revealing=true;}
  headWorld(v){return this.bones.Head.getWorldPosition(v)}
  // Ruota un osso di q espresso nello spazio del personaggio
  rotChar(b,q){this.root.getWorldQuaternion(q1);b.parent.getWorldQuaternion(q2);q3.copy(q2).invert().multiply(q1).multiply(q);b.quaternion.premultiply(q3.multiply(q1.invert()).multiply(q2));b.updateWorldMatrix(false,true);}
  update(dt,cam){
    dt=Math.min(dt,.1);this.t+=dt;const t=this.t,B=this.bones,u=this.u;u.uTime.value=t;
    u.uGlow.value.lerp(this.glowTarget,1-Math.exp(-dt*5));
    const level=this.audioLevel();u.uLevel.value=damp(u.uLevel.value,level,18,dt);
    if(this.revealing){u.uReveal.value+=dt*.95;if(u.uReveal.value>this.root.position.y+2.1){u.uReveal.value=99;this.revealing=false}}
    this.shadow.material.opacity=this.revealing?clamp((u.uReveal.value-this.root.position.y)*2,0,1):1;
    // spostamento
    cam.getWorldPosition(v1);const p=this.root.position;let want=Math.atan2(v1.x-p.x,v1.z-p.z),ww=0,rate=2.2;
    if(this.target){v2.subVectors(this.target,p).setY(0);const d=v2.length();
      const more=this.path?.length>0;
      if(d<(more?.15:.06)){this.target=more?this.path.shift():null;if(!this.target)this.onArrive?.()}
      else{want=Math.atan2(v2.x,v2.z);rate=6;const facing=Math.cos(angDiff(want,this.yaw));ww=more?1:clamp(d*2.5,.35,1);if(facing<.6)ww*=.35;
        const sp=1.35*this.walkW*Math.max(0,facing);v2.set(Math.sin(this.yaw),0,Math.cos(this.yaw));p.addScaledVector(v2,Math.min(d,sp*dt));}}
    const off=angDiff(want,this.yaw);
    if(this.body.still&&!this.target)this.turning=false;
    else if(this.target||Math.abs(off)>.6)this.turning=true;if(Math.abs(off)<.05)this.turning=false;
    if(this.turning)this.yaw+=clamp(off,-1,1)*(1-Math.exp(-dt*rate));
    this.root.rotation.y=this.yaw+this.body.yaw;
    this.walkW=damp(this.walkW,ww,6,dt);this.walk.setEffectiveWeight(this.walkW);this.idle.setEffectiveWeight(1-this.walkW);
    this.mixer.update(dt);this.root.updateMatrixWorld(true);
    // da ferma tiene le gambe più vicine
    {const k=.085*(1-this.walkW);for(const [n,s] of [['Left',-1],['Right',1]]){this.rotChar(B[n+'UpLeg'],new THREE.Quaternion().setFromAxisAngle(Z,s*k));this.rotChar(B[n+'Foot'],new THREE.Quaternion().setFromAxisAngle(Z,-s*k));}}
    // gesti delle braccia
    const speaking=this.state==='speaking';this.talk=damp(this.talk,speaking&&this.waveT<0?1:0,2.5,dt);
    if(this.talk>.01){const k=this.talk*(1-this.walkW);
      const n=(a,b)=>.5+.5*Math.sin(t*a+b)*Math.sin(t*a*.37+b*2.1);
      const l=n(1.7,0),r=n(1.45,2.2);
      this.rotChar(B.LeftArm,q3.clone().setFromAxisAngle(X,-.22*l*k));this.rotChar(B.LeftForeArm,new THREE.Quaternion().setFromEuler(new THREE.Euler(-(.35+.75*l)*k,.25*k*l,0)));
      this.rotChar(B.RightArm,new THREE.Quaternion().setFromAxisAngle(X,-.25*r*k));this.rotChar(B.RightForeArm,new THREE.Quaternion().setFromEuler(new THREE.Euler(-(.35+.85*r)*k,-.25*k*r,0)));
    }
    if(this.waveT>=0){this.waveT+=dt;const D=2.9,k=Math.min(1,this.waveT/.55,(D-this.waveT)/.55);
      if(this.waveT>=D)this.waveT=-1;else{const s=k*k*(3-2*k);
        this.rotChar(B.RightArm,new THREE.Quaternion().setFromEuler(new THREE.Euler(-.35*s,0,-.75*s)));
        this.rotChar(B.RightForeArm,new THREE.Quaternion().setFromEuler(new THREE.Euler(-.25*s,0,(-1.75+.28*Math.sin(this.waveT*9))*s)));}}
    const body=this.body;body.apply(dt,this.walkW,v1);this.root.rotation.y=this.yaw+body.yaw;this.root.updateMatrixWorld(true);
    // sguardo, rispetto a dove è rivolto il busto
    this.headWorld(v2);v1.sub(v2).applyAxisAngle(Y,-this.root.rotation.y);v1.y-=.07;const D=body.D,Di=D.clone().invert();v1.applyQuaternion(Di);const dist=Math.hypot(v1.x,v1.z);
    let gy=Math.atan2(v1.x,v1.z),gp=Math.atan2(v1.y,Math.max(dist,.3));if(Math.abs(gy)>2){gy=0;gp=0}
    if(this.state==='thinking'){gy+=.28;gp+=.2}
    const hw=body.head,rd=Math.PI/180,hy=lerp(clamp(gy,-.95,.95)*(this.target?.5:1),-body.cur.testagira*rd,hw),hp=lerp(clamp(gp,-.45,.45),-body.cur.testachina*rd,hw),hs=lerp(4.5,22,hw);
    this.lookYaw=damp(this.lookYaw,hy,hs,dt);this.lookPitch=damp(this.lookPitch,hp,hs,dt);
    const tilt=body.cur.testapiega*rd+Math.sin(t*.31)*.05+(this.state==='listening'?.07:0)+(speaking?Math.sin(t*1.9)*.025:0),nod=speaking?Math.sin(t*2.7)*.03*(.4+u.uLevel.value):0;
    const e=new THREE.Euler(0,0,0,'YXZ'),qq=new THREE.Quaternion();
    e.set(-this.lookPitch*.35,this.lookYaw*.4,tilt*.4,'YXZ');this.rotChar(B.Neck,qq.setFromEuler(e).premultiply(D).multiply(Di));
    e.set(-this.lookPitch*.65+nod,this.lookYaw*.6,tilt*.6,'YXZ');this.rotChar(B.Head,qq.setFromEuler(e).premultiply(D).multiply(Di));
    this.face(dt,(gy-this.lookYaw)*(1-hw*.6),(gp-this.lookPitch)*(1-hw*.6),level);
  }
  face(dt,ey,ep,level){
    const t=this.t,m={};if(t>this.exprUntil)this.expr=this.state==='thinking'?'pensa':'neutro';
    Object.assign(m,EXPR[this.expr]);
    if(t>this.saccAt){this.sacc.set((Math.random()-.5)*.09,(Math.random()-.5)*.06);this.saccAt=t+.6+Math.random()*2}
    const lx=clamp((ey+this.sacc.x)/.5,-1,1),ly=clamp((ep+this.sacc.y)/.45,-1,1);
    m.eyeLookOutLeft=m.eyeLookInRight=Math.max(0,lx);m.eyeLookInLeft=m.eyeLookOutRight=Math.max(0,-lx);
    m.eyeLookUpLeft=m.eyeLookUpRight=Math.max(0,ly);m.eyeLookDownLeft=m.eyeLookDownRight=Math.max(0,-ly);
    if(t>this.blinkAt){this.blink=1;this.blinkAt=t+2+Math.random()*4}
    this.blink=Math.max(0,this.blink-dt*6);this.wink=Math.max(0,this.wink-dt*1.6);
    const b=Math.sin(Math.min(1,this.blink)*Math.PI);m.eyeBlinkRight=b;m.eyeBlinkLeft=Math.max(b,Math.sin(this.wink*Math.PI));
    if(this.wink>0){m.mouthSmileLeft=.7;m.cheekSquintLeft=.6}
    // labiale: dai tempi delle lettere se ci sono, altrimenti dal volume
    let has=false;const at=this.audioTime();
    while(this.visemes.length&&this.visemes[0].t1<at-.08)this.visemes.shift();
    for(const v of this.visemes){if(v.t0>at+.08)break;const c=(v.t0+v.t1)/2,w=Math.max(.05,(v.t1-v.t0)/2+.045);const k=clamp(1-Math.abs(at-c)/w,0,1);
      if(k>0){has=true;m['viseme_'+v.v]=Math.max(m['viseme_'+v.v]||0,k*v.w);if(v.j)m.jawOpen=Math.max(m.jawOpen||0,k*v.j)}}
    if(!has&&level>.02){m.jawOpen=Math.max(m.jawOpen||0,Math.min(.22,level*.35));m.viseme_aa=Math.min(.4,level*.5);m.viseme_O=.2*level*(.5+.5*Math.sin(t*7))}
    if((has||level>.02)&&m.mouthSmileLeft){const s=(m.mouthSmileLeft+m.mouthSmileRight)*.3;m.mouthSmileLeft=m.mouthSmileRight=s}
    for(const k of new Set([...Object.keys(this.morphs),...Object.keys(m)])){const f=/^viseme|jaw/.test(k)?26:/Blink/.test(k)?60:/eyeLook/.test(k)?24:7;this.morphs[k]=damp(this.morphs[k]||0,m[k]||0,f,dt)}
    for(const o of this.faceMeshes)for(const k in this.morphs){const i=o.morphTargetDictionary[k];if(i!==undefined)o.morphTargetInfluences[i]=this.morphs[k]<.002?0:this.morphs[k]}
  }
}

// Italiano: quasi ogni lettera corrisponde a un suono, quindi la mappa è diretta
const V={a:['aa',.85,.22],à:['aa',.9,.25],e:['E',.8,.12],è:['E',.85,.15],é:['E',.8,.12],i:['I',.75,.05],ì:['I',.8,.05],o:['O',.85,.14],ò:['O',.9,.18],u:['U',.85,.05],ù:['U',.85,.05],
  p:['PP',1],b:['PP',1],m:['PP',1],f:['FF',.9],v:['FF',.9],t:['DD',.6],d:['DD',.6],n:['nn',.6],l:['nn',.6],r:['RR',.6],s:['SS',.6],z:['SS',.7],c:['kk',.5],g:['kk',.5],q:['kk',.5],k:['kk',.5],j:['I',.6],y:['I',.6],w:['U',.7],x:['SS',.6]};
export function charsToVisemes(chars,starts,ends,offset=0){
  const out=[];let tag=false;
  chars.forEach((c,i)=>{if(c==='[')tag=true;if(!tag){const v=V[c.toLowerCase()];if(v)out.push({v:v[0],w:v[1],j:v[2]||0,t0:offset+starts[i],t1:offset+ends[i]})}if(c===']')tag=false});
  return out;
}
