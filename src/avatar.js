import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Body,parseBody} from './body.js';
import {Skirt} from './skirt.js';
import {Face,FACES,expand,parseFace,feel} from './face.js';
import {skinGrain,weave} from './look.js';

const {clamp,lerp,damp}=THREE.MathUtils;
const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
const q1=new THREE.Quaternion(),q2=new THREE.Quaternion(),q3=new THREE.Quaternion(),v1=new THREE.Vector3(),v2=new THREE.Vector3();
const EXP={},formOf=n=>{const f=new Face(),m={};f.c=Object.fromEntries(Object.entries(expand(FACES[n])).map(([k,v])=>[k,{v,w:1}]));f.apply(m,0);return m};
const angDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

const HEIGHT=.94;   // con i tacchi arriva a circa un metro e 74
export const STATE_COLORS={idle:0x39c8ff,listening:0x2be8c0,thinking:0xa97bff,speaking:0xff7fb8};

const GLSL_REVEAL=`if(vWorldY>uReveal)discard;`;
const GLSL_EDGE=`totalEmissiveRadiance+=uGlow*3.*smoothstep(.05,0.,uReveal-vWorldY);`;

const GLSL_AO=`{float a=clamp(vAO*1.25,0.,1.);reflectedLight.indirectDiffuse*=a*a;reflectedLight.indirectSpecular*=a*a;reflectedLight.directDiffuse*=mix(1.,a,.45);reflectedLight.directSpecular*=a;}`;
// diffusione sotto la pelle, approssimata: il bordo fra luce e ombra si allarga e si scalda
const SKIN_LIGHT=`{float d=dot(normal,directionalLights[0].direction),w=clamp((d+.45)/1.45,0.,1.);w=w*w-max(d,0.)*max(d,0.)*.9;
  reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*max(w,0.)*vec3(.15,.06,.045);
  float f=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.);reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.30,.16,.12)*f*.5;}`;
const CLOTH_LIGHT=`{float f=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),2.5);reflectedLight.indirectDiffuse+=vec3(.42,.035,.05)*f*.35;}`;
// riflessi lungo le ciocche: due bande, una chiara e una bruna, spostate dal disegno dei fili
const HAIR_LIGHT=`{vec3 T=normalize(vFilo+vec3(1e-6));
  float n=(sampledDiffuseColor.r*14.-.5)*.16;vec3 V=geometryViewDir,N=normal;
  for(int i=0;i<2;i++){vec3 L=i==0?directionalLights[0].direction:normalize((viewMatrix*vec4(-.25,1.,.35,0.)).xyz);vec3 H=normalize(L+V);
    vec3 C=i==0?directionalLights[0].color*.34:vec3(.42,.45,.5);float wrap=clamp((dot(N,L)+.35)/1.35,0.,1.);
    float a=dot(normalize(T+N*(n+.06)),H),b=dot(normalize(T+N*(n-.10)),H);
    reflectedLight.directSpecular+=C*wrap*(pow(sqrt(max(0.,1.-a*a)),160.)*vec3(.13,.12,.115)+pow(sqrt(max(0.,1.-b*b)),36.)*vec3(.05,.031,.023));}}`;
const EYE_DEPTH=`{vec2 c=distance(vMapUv,vec2(.708,.2998))<.2?vec2(.708,.2998):vec2(.292,.708),d=(vMapUv-c)/.1211;float q=length(d),in_=1.-smoothstep(.85,1.05,q);
  vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);vec2 ux=dFdx(vMapUv),uy=dFdy(vMapUv);float det=ux.x*uy.y-uy.x*ux.y;vec3 T=normalize((px*uy.y-py*ux.y)*sign(det)+1e-9),B=normalize((py*ux.x-px*uy.x)*sign(det)+1e-9),N=normalize(cross(px,py)),V=normalize(vViewPosition);
  vec2 v=vec2(dot(V,T),dot(V,B))/max(.35,abs(dot(V,N)));vec3 L=directionalLights[0].direction;vec2 l=vec2(dot(L,T),dot(L,B));
  vec2 w=vMapUv-v*.022*in_*(1.-q*q*.6)-c;float k=length(w)/.1211,r=.36*uPupil;w*=k<r?1./uPupil:k<1.?(.36+(k-r)*.64/(1.-r))/max(k,1e-4):1.;vec4 t=texture2D(map,c+w);diffuseColor.rgb=diffuse*t.rgb;
  diffuseColor.rgb*=1.+in_*(.12+.62*clamp(dot(d,-normalize(l+1e-5)),-.6,1.));
  vec2 e=vec2(abs(vRest.x)-.0315,vRest.y-1.6541);diffuseColor.rgb*=(1.-.62*smoothstep(-.0005,.0075,e.y))*(1.-.45*smoothstep(.007,.0145,abs(e.x)))*(1.-.25*smoothstep(.004,.008,-e.y));}`;
const EYE_WET=`{vec3 V=geometryViewDir;float a=pow(max(0.,dot(normal,normalize(V+normalize(vec3(-.34,.30,.75))))),1400.),b=pow(max(0.,dot(normal,normalize(V+normalize(vec3(.5,-.35,.8))))),260.);
  reflectedLight.directSpecular+=vec3(1.)*a*2.2+vec3(.75,.85,1.)*b*.10;}`;
const UNDER_DRESS='{float x=abs(position.x),y=position.y,b=.075*smoothstep(.47,.59,y)*step(y,1.12)*step(x,.27)+.045*step(1.12,y)*(1.-smoothstep(1.43,1.47,y)*(1.-smoothstep(.07,.095,x)))*(1.-smoothstep(.19,.25,x));vec4 c=projectionMatrix*(mvPosition-vec4(0.,0.,b,0.));gl_Position.z=c.z/c.w*gl_Position.w;}';
export class Avatar{
  constructor(){
    this.root=new THREE.Group();
    this.u={uGlow:{value:new THREE.Color(STATE_COLORS.idle)},uLevel:{value:0},uTime:{value:0},uReveal:{value:99},uPupil:{value:1}};
    this.glowTarget=new THREE.Color(STATE_COLORS.idle);
    this.state='idle';this.expr='neutro';this.viso=new Face();this.tic={a:0,b:0,c:0,at:0};this.punch=0;this.lev=0;this.exprUntil=0;this.morphs={};this.t=0;
    this.blinkAt=2;this.blink=0;this.sacc=new THREE.Vector2();this.saccAt=0;
    this.yaw=0;this.lookYaw=0;this.lookPitch=0;this.target=null;this.facing=false;this.spin=0;this.walkW=0;this.waveT=-1;this.talk=0;
    this.visemes=[];this.audioLevel=()=>0;this.audioTime=()=>0;this.onArrive=null;
  }
  async load(base='assets/',onProgress){
    const L=new GLTFLoader();const done={};
    const get=n=>L.loadAsync(base+n,e=>{done[n]=e.loaded;onProgress?.(Object.values(done).reduce((a,b)=>a+b,0)/12.2e6)});
    const [body,head,iris]=await Promise.all([get('body.glb'),get('head.glb'),new THREE.TextureLoader().loadAsync(base+'iris.webp')]);
    iris.flipY=false;iris.colorSpace=THREE.SRGBColorSpace;
    this.root.add(body.scene);this.bones={};
    body.scene.traverse(o=>{
      if(o.isBone)this.bones[o.name.replace('mixamorig','')]=o;
      if(o.isMesh)o.frustumCulled=false;
    });
    this.root.updateMatrixWorld(true);
    // volto, occhi e capelli poggiano sul corpo, che i tacchi alzano di lift
    const h=head.scene;h.position.set(0,body.scene.userData.lift||0,0);this.root.add(h);h.updateMatrixWorld(true);
    this.faceMeshes=[];
    h.traverse(o=>{
      if(!o.isMesh)return;o.frustumCulled=false;o.castShadow=/face|hair/.test(o.name);o.receiveShadow=true;
      if(o.morphTargetDictionary)this.faceMeshes.push(o);
      const m=o.material;
      if(o.name==='face')o.material=this.faceMat(m.map);
      else if(o.name==='eyes')o.material=this.eyeMat(m.map,iris);
      else if(o.name==='lashes')o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,color:0xffffff,roughness:.8,side:2,alphaTest:.35,alphaToCoverage:true}));
      else if(o.name==='tongue')o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,color:0xf2e2de,roughness:.62,envMapIntensity:.18,side:2}));
      else if(o.name==='lingua'){this.lingua=o;o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,color:0xf2e2de,roughness:.5,envMapIntensity:.3}))}
      else if(o.name==='hair'){o.material=this.hairMat(m.map);this.filo(o.geometry);this.hair=o}
      else o.material=this.patch(new THREE.MeshStandardMaterial({map:m.map,color:0xb8b0aa,roughness:.35,envMapIntensity:.5,side:2}));
    });
    const face=this.faceMeshes.find(o=>o.name==='face'),w=face.geometry.attributes._collo;this.faceMeshes[this.faceMeshes.indexOf(face)]=this.skinTo(face,i=>[w.getX(i),w.getY(i),w.getZ(i)]);
    if(this.hair)this.hair=this.skinHair(this.hair);
    body.scene.traverse(o=>{if(o.isMesh)o.material=o.name==='skin'?this.faceMat(o.material.map):o.name==='shoes'?this.shoeMat():this.dressMat(o.name)});
    body.scene.traverse(o=>{if(!o.isMesh)return;o.castShadow=o.receiveShadow=true;
      // coordinate della trama: giro del corpo e altezza, in centimetri di stoffa
      if(o.name==='dress'||o.name==='skirt'){const P=o.geometry.attributes.position,U=new Float32Array(P.count*2);for(let i=0;i<P.count;i++){U[i*2]=Math.round(Math.atan2(P.getX(i),P.getZ(i)-.012)/(2*Math.PI)*1e5)/1e5*48;U[i*2+1]=P.getY(i)*60}o.geometry.setAttribute('uv',new THREE.BufferAttribute(U,2))}});
    this.bones.Head.attach(h);
    this.root.scale.setScalar(HEIGHT);this.root.updateMatrixWorld(true);
    this.skirt=new Skirt(body.scene.getObjectByName('skirt'),this.bones,this.root,120,22);
    this.body=new Body(this.root,this.bones,body.scene.userData.lift);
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
  // Aggiunge a ogni materiale l'effetto di comparsa, le ombre morbide precalcolate (_ao) e, se serve, codice proprio
  patch(mat,{frag='',emis='',pre='',rough='',vert='',light='',ao=false}={}){
    mat.onBeforeCompile=s=>{
      Object.assign(s.uniforms,this.u);
      s.vertexShader='varying vec3 vRest;varying float vWorldY;'+(ao?'attribute float _ao;varying float vAO;':'')+(/vFilo/.test(light)?'attribute vec3 filo;varying vec3 vFilo;':'')+(/vOrlo/.test(frag)?'attribute float _orlo;varying float vOrlo;':'')+'\n'+s.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvRest=position;'+(ao?'vAO=_ao;':'')+(/vOrlo/.test(frag)?'vOrlo=_orlo;':''))
        .replace('#include <project_vertex>','#include <project_vertex>\nvWorldY=(modelMatrix*vec4(transformed,1.)).y;'+vert+(/vFilo/.test(light)?`
#ifdef USE_SKINNING
vFilo=normalMatrix*mat3(bindMatrixInverse*skinMatrix*bindMatrix)*filo;
#else
vFilo=normalMatrix*filo;
#endif
`:''));
      s.fragmentShader='varying vec3 vRest;varying float vWorldY;uniform vec3 uGlow;uniform float uLevel,uTime,uReveal,uPupil;\n'+(ao?'varying float vAO;':'')+(/vFilo/.test(light)?'varying vec3 vFilo;':'')+(/vOrlo/.test(frag)?'varying float vOrlo;':'')+pre+'\n'+s.fragmentShader
        .replace('#include <map_fragment>','#include <map_fragment>\n'+GLSL_REVEAL+frag)
        .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n'+rough)
        .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+emis+GLSL_EDGE)
        .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n'+light+(ao?GLSL_AO:''));
    };
    mat.customProgramCacheKey=()=>pre+frag+emis+rough+vert+light+ao;
    return mat;
  }
  // I capelli seguono la testa in alto e il busto dove poggiano sulle spalle
  skinHair(o){
    const P=o.geometry.attributes.position,S=THREE.MathUtils.smoothstep;
    return this.skinTo(o,i=>{const y=P.getY(i),h=S(y,1.47,1.6),c=1-S(y,1.38,1.5);return [h,Math.max(0,1-h-c),c]});
  }
  // Lega una mesh a testa, collo e petto con i pesi dati
  skinTo(o,weights){
    const B=this.bones,g=o.geometry,n=g.attributes.position.count,I=new Uint16Array(n*4),W=new Float32Array(n*4);
    for(let i=0;i<n;i++){const w=weights(i),s=w[0]+w[1]+w[2];I.set([0,1,2,0],i*4);for(let k=0;k<3;k++)W[i*4+k]=w[k]/s}
    g.setAttribute('skinIndex',new THREE.BufferAttribute(I,4));g.setAttribute('skinWeight',new THREE.BufferAttribute(W,4));
    const m=new THREE.SkinnedMesh(g,o.material);m.name=o.name;m.frustumCulled=false;m.castShadow=o.castShadow;m.receiveShadow=true;m.position.setFromMatrixPosition(o.matrixWorld);m.quaternion.setFromRotationMatrix(o.matrixWorld);
    if(o.morphTargetDictionary){m.morphTargetDictionary=o.morphTargetDictionary;m.morphTargetInfluences=o.morphTargetInfluences}
    o.removeFromParent();this.root.add(m);m.updateMatrixWorld(true);m.bind(new THREE.Skeleton([B.Head,B.Neck,B.Spine2]),m.matrixWorld);return m;
  }
  // Pelle di volto e corpo: stessa texture, stesso materiale, così il collo non ha giunture.
  // Pori, luce che filtra rossastra al bordo dell'ombra, zone più lucide su fronte, naso e labbra.
  // Cosce e spalle, nella profondità, stanno un po' più indietro: così non bucano l'abito quando si muove
  faceMat(map){
    this.pores||=skinGrain();const b=this.pores;b.repeat.set(52,52);
    return this.patch(new THREE.MeshStandardMaterial({map,bumpMap:b,bumpScale:.09,roughness:.54,metalness:0,envMapIntensity:.85}),{vert:UNDER_DRESS,ao:true,
      frag:`diffuseColor.rgb*=mix(vec3(.80,.66,.58),vec3(1.),smoothstep(.12,.02,diffuseColor.r));{float g=dot(diffuseColor.rgb,vec3(.3,.55,.15));diffuseColor.rgb=mix(vec3(g),diffuseColor.rgb,.80)*vec3(.96,1.,.97);}`,
      rough:`{float t=smoothstep(.075,.02,abs(vRest.x))*smoothstep(1.55,1.58,vRest.y)*step(.06,vRest.z);roughnessFactor-=.10*t;roughnessFactor-=.10*smoothstep(.10,.22,diffuseColor.r-diffuseColor.g*1.5);}`,
      light:SKIN_LIGHT});
  }
  dressMat(part){const under=part==='shorts';
    // crêpe opaco: trama fine, riflesso radente, cuciture sul corpino e lungo i bordi
    this.cloth||=weave();const w=this.cloth;w.repeat.set(1,1);
    return this.patch(new THREE.MeshStandardMaterial({color:0x960817,bumpMap:under?null:w,bumpScale:.5,roughness:.86,metalness:0,envMapIntensity:.8,side:under?0:2}),{vert:under?UNDER_DRESS:'',ao:!under,light:under?'':CLOTH_LIGHT,
      frag:under?'':`{float ax=abs(vRest.x),y=vRest.y;float px=.055+.040*smoothstep(1.17,1.33,y);
        ${part==='dress'?`float l=smoothstep(.0016,.0003,abs(ax-px))*smoothstep(1.05,1.08,y)*smoothstep(1.32,1.30,y),e=vOrlo*.05;l=max(l,.6*smoothstep(.0012,.0002,abs(e-.007)));diffuseColor.rgb*=1.-.38*l;`:''}
        if(!gl_FrontFacing)diffuseColor.rgb*=.5;}`});
  }
  hairMat(map){
    return this.patch(new THREE.MeshStandardMaterial({map,roughness:.9,metalness:0,envMapIntensity:.35,side:2,alphaTest:.3,alphaToCoverage:true}),{ao:true,light:HAIR_LIGHT});
  }
  // Occhi: l'iride sta dietro la cornea (parallasse), si accende dal lato opposto alla luce, la palpebra fa ombra e il velo umido riflette
  eyeMat(map,iris){
    return this.patch(new THREE.MeshStandardMaterial({map,alphaTest:.5,color:0xe2dbd6,roughness:.2,metalness:0,emissiveMap:iris,emissive:0xffffff,envMapIntensity:.03}),{
      vert:'vNormal=normalize(normalMatrix*(position-vec3(sign(position.x)*.0315,1.6541,.1171)));',   // l'iride è una conca: per i riflessi conta la cornea, che è una sfera
      frag:EYE_DEPTH,emis:'totalEmissiveRadiance*=uGlow*(.05+.35*uLevel);',light:EYE_WET});
  }
  // direzione dei fili, dalla radice alla punta, per i riflessi
  filo(g){
    const P=g.attributes.position,U=g.attributes.uv,I=g.index,F=new Float32Array(P.count*3),a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(let i=0;i<I.count;i+=3){const [p,q,r]=[I.getX(i),I.getX(i+1),I.getX(i+2)];a.fromBufferAttribute(P,p);b.fromBufferAttribute(P,q).sub(a);c.fromBufferAttribute(P,r).sub(a);
      const u1=U.getX(q)-U.getX(p),v1=U.getY(q)-U.getY(p),u2=U.getX(r)-U.getX(p),v2=U.getY(r)-U.getY(p),s=Math.sign(u1*v2-u2*v1)||1;b.multiplyScalar(-u2*s).addScaledVector(c,u1*s).normalize();
      for(const k of [p,q,r]){F[k*3]+=b.x;F[k*3+1]+=b.y;F[k*3+2]+=b.z}}
    g.setAttribute('filo',new THREE.BufferAttribute(F,3));
  }
  shoeMat(){return this.patch(new THREE.MeshStandardMaterial({color:0x0b0a0b,roughness:.42,metalness:0,envMapIntensity:1,side:2}),{ao:true});}
  setState(s){this.state=s;this.glowTarget.set(STATE_COLORS[s]??STATE_COLORS.idle);}
  setExpression(n,sec=5){if(FACES[n]){this.expr=n;this.exprUntil=this.t+sec;}}
  // Una frase comincia: se il testo ha un tono, il viso lo prende. I marcatori della frase arrivano dopo e prevalgono
  feel(text){const e=feel(text);if(e)this.setExpression(e,4.5)}
  // Muscoli del viso composti dal cervello, per esempio "viso sopraccigliosx=80 sguardo=alto"
  setFace(text){const c=parseFace(text);if(c)this.viso.play(c,this.t);return !!c}
  gesture(n){
    if(n==='saluta')this.waveT=0;
    else if(n==='annuisce')this.playAdd('agree');
    else if(n==='nega')this.playAdd('headShake');
    else if(n==='occhiolino')this.setFace('viso palpebrasx=100 guanciasx=60 angolosx=62 palpebradx=0 t=0.11 pausa=0.2');
    else this.setExpression(n);
  }
  // Movimento composto dal cervello, per esempio "corpo braccia=su pausa=1"
  move(text,append){const c=parseBody(text);if(c){this.waveT=-1;this.body.play(c,append)}return !!c}
  playAdd(n){const a=this.adds[n];a.reset();a.setEffectiveWeight(1);a.play();}
  walkTo(p){this.walkPath([[p.x,p.z]]);}
  // Percorre una serie di punti [x,z]
  walkPath(pts){
    const b=this.body;if(b?.active){this.yaw+=b.yaw;b.yaw=0;if(b.home)b.rise();else if(b.moving||b.grounded)b.stop()}this.seatPlan=this.faceDir=null;   // prima si rialza
    this.facing=false;this.path=pts.map(q=>new THREE.Vector3(q[0],this.root.position.y,q[1]));this.target=this.path.shift()||null;}
  // Va davanti alla seduta, le dà le spalle e si siede. seat: risultato di Room.seat, pts: strada per arrivarci
  sitOn(seat,pts=[]){this.walkPath([...pts,[seat.x,seat.z]]);this.seatPlan=seat}
  get seated(){return this.body?.home?this.seat:null}
  place(p,yaw){this.seatPlan=this.faceDir=null;this.body?.home&&this.body.stop(true);this.root.position.copy(p);this.yaw=yaw;this.root.rotation.y=yaw;this.target=null;this.path=null;this.facing=false;this.spin=0;if(this.body)this.body.feet=null;}
  // Si gira verso la persona, a piccoli passi. Da sola non lo fa mai: la segue con occhi e testa
  faceUser(){this.facing=true}
  // Se la persona le parla di lato o da dietro
  heed(){if(!this.target&&!this.body?.still&&Math.abs(this.side||0)>1)this.facing=true}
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
    cam.getWorldPosition(v1);const p=this.root.position;let want=Math.atan2(v1.x-p.x,v1.z-p.z),ww=0;const toUser=want,rising=this.body.rising;if(this.faceDir!=null)want=this.faceDir;
    if(this.target&&!rising){v2.subVectors(this.target,p).setY(0);const d=v2.length();
      const more=this.path?.length>0;
      if(d<(more?.15:.06)){this.target=more?this.path.shift():null;if(!this.target){this.facing=true;if(this.seatPlan)this.faceDir=this.seatPlan.yaw;this.onArrive?.()}}
      else{want=Math.atan2(v2.x,v2.z);const facing=Math.cos(angDiff(want,this.yaw));ww=more?1:clamp(d*2.5,.35,1);if(facing<.5)ww=0;else if(facing<.8)ww*=.5;
        const sp=(this.stride||0)*Math.max(0,facing);v2.set(Math.sin(this.yaw),0,Math.cos(this.yaw));p.addScaledVector(v2,Math.min(d,sp*dt));}}
    const off=angDiff(want,this.yaw);
    this.side=angDiff(toUser,this.yaw+this.body.yaw);
    if(Math.abs(this.body.yaw)>.3)this.wasTurned=true;else if(this.wasTurned&&!this.body.active){this.wasTurned=false;if(Math.abs(off)>.3)this.facing=true}
    if(this.body.still&&!this.target)this.facing=false;
    const turn=(this.target&&!rising)||(this.facing&&this.walkW<.05);if(this.facing&&!this.target&&Math.abs(off)<.03&&Math.abs(this.spin)<.15){this.facing=false;
      if(this.seatPlan&&this.faceDir!=null){const s=this.seat=this.seatPlan;this.seatPlan=this.faceDir=null;this.body.sit(s.h,-((s.hx-p.x)*Math.sin(this.yaw)+(s.hz-p.z)*Math.cos(this.yaw)));this.onSeat?.(s)}}
    // parte e si ferma con dolcezza; da ferma gira di circa 100 gradi al secondo
    const top=this.walkW>.3?3.4:1.8;this.spin=damp(this.spin,turn?clamp(off*(this.walkW>.3?6:3.2),-top,top):0,turn?9:14,dt);if(!turn&&Math.abs(this.spin)<.01)this.spin=0;
    this.yaw+=this.spin*dt;
    this.root.rotation.y=this.yaw+this.body.yaw;
    this.walkW=damp(this.walkW,ww,6,dt);this.walk.setEffectiveWeight(this.walkW);this.idle.setEffectiveWeight(1-this.walkW);
    this.mixer.update(dt);this.root.updateMatrixWorld(true);
    // avanza quanto il piede appoggiato va all'indietro, così la camminata non scivola
    {const q=this.toes||={L:new THREE.Vector3(),R:new THREE.Vector3()},V={},dir=v2.set(Math.sin(this.root.rotation.y),0,Math.cos(this.root.rotation.y));let lo=null;
      for(const [k,n] of [['L','LeftToeBase'],['R','RightToeBase']]){const w=V[k]=B[n].getWorldPosition(new THREE.Vector3()).sub(p);w.z=w.dot(new THREE.Vector3(dir.x,0,dir.z));if(!lo||w.y<V[lo].y)lo=k}
      const v=dt>0?clamp((q[lo].z-V[lo].z)/dt,0,1.8):0;this.stride=this.walkW<.03?0:damp(this.stride||0,v,30,dt);q.L.copy(V.L);q.R.copy(V.R);}
    // da ferma tiene le gambe più vicine
    {const k=.12*(1-this.walkW);for(const [n,s] of [['Left',-1],['Right',1]]){this.rotChar(B[n+'UpLeg'],new THREE.Quaternion().setFromAxisAngle(Z,s*k));this.rotChar(B[n+'Foot'],new THREE.Quaternion().setFromAxisAngle(Z,-s*k));}}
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
    const body=this.body;body.apply(dt,this.walkW,v1);this.root.rotation.y=this.yaw+body.yaw;this.root.updateMatrixWorld(true);body.stand(dt,this.walkW);
    // sguardo, rispetto a dove è rivolto il busto
    this.headWorld(v2);v1.sub(v2).applyAxisAngle(Y,-this.root.rotation.y);v1.y-=.07;const D=body.D,Di=D.clone().invert();v1.applyQuaternion(Di);const dist=Math.hypot(v1.x,v1.z);
    let gy=Math.atan2(v1.x,v1.z),gp=Math.atan2(v1.y,Math.max(dist,.3));this.lost=Math.abs(gy)>(this.lost?1.75:2);if(this.lost){gy=0;gp=0}
    if(this.state==='thinking'){gy+=.28;gp+=.2}
    // se guarda altrove, la testa accompagna un poco gli occhi
    this.viso.update(dt);const eye=this.viso.eye;if(eye?.both){gy+=-eye.dx[0]*.16*eye.w;gp+=eye.dx[1]*.12*eye.w}
    const hw=body.head,rd=Math.PI/180,hy=lerp(clamp(gy,-.95,.95)*(this.target?.5:1),-body.cur.testagira*rd,hw),hp=lerp(clamp(gp,-.45,.45),-body.cur.testachina*rd,hw),hs=lerp(4.5,22,hw);
    this.lookYaw=damp(this.lookYaw,hy,hs,dt);this.lookPitch=damp(this.lookPitch,hp,hs,dt);
    const tilt=body.cur.testapiega*rd+Math.sin(t*.31)*.05+(this.state==='listening'?.07:0)+(speaking?Math.sin(t*1.9)*.025:0),nod=speaking?Math.sin(t*2.7)*.03*(.4+u.uLevel.value):0;
    const e=new THREE.Euler(0,0,0,'YXZ'),qq=new THREE.Quaternion();
    e.set(-this.lookPitch*.35,this.lookYaw*.4,tilt*.4,'YXZ');this.rotChar(B.Neck,qq.setFromEuler(e).premultiply(D).multiply(Di));
    e.set(-this.lookPitch*.65+nod,this.lookYaw*.6,tilt*.6,'YXZ');this.rotChar(B.Head,qq.setFromEuler(e).premultiply(D).multiply(Di));
    this.skirt.lap=body.lap||0;if(this.seat){const s=this.seat,q=this.skirt.seat||=[];q[0]=p.y+s.h+.006;q[1]=p.x-Math.sin(s.yaw)*.31;q[2]=p.z-Math.cos(s.yaw)*.31;q[3]=Math.sin(s.yaw);q[4]=Math.cos(s.yaw)}this.skirt.update(dt);
    this.face(dt,(gy-this.lookYaw)*(1-hw*.6),(gp-this.lookPitch)*(1-hw*.6),level);
  }
  face(dt,ey,ep,level){
    const t=this.t,m={};if(t>this.exprUntil)this.expr=this.state==='thinking'?'pensa':'neutro';
    // espressione di fondo, con piccole variazioni: un viso vero non è mai fermo né simmetrico
    Object.assign(m,EXP[this.expr]||=formOf(this.expr));
    const live=this.state==='speaking'?1:.45,c=this.tic;if(t>c.at){c.a=(Math.random()-.4)*.22;c.b=(Math.random()-.4)*.16;c.c=(Math.random()-.5)*.12;c.at=t+1.2+Math.random()*2.6}
    this.punch=Math.max(damp(this.punch,0,3.5,dt),clamp((level-this.lev)*2.2,0,1));this.lev=damp(this.lev,level,3,dt);   // le sopracciglia sottolineano gli accenti della voce
    const up=(k,v)=>m[k]=clamp((m[k]||0)+v,0,1);up('browOuterUpLeft',c.a*live+this.punch*.16);up('browOuterUpRight',c.b*live+this.punch*.16);up('browInnerUpLeft',this.punch*.14);up('browInnerUpRight',this.punch*.14);up('mouthSmileLeft',c.c*live*.5);up('mouthSmileRight',-c.c*live*.5);
    if(t>this.saccAt){this.sacc.set((Math.random()-.5)*.09,(Math.random()-.5)*.06);this.saccAt=t+.6+Math.random()*2}
    const lx=clamp((ey+this.sacc.x)/.5,-1,1),ly=clamp((ep+this.sacc.y)/.45,-1,1),E=this.viso.eye;
    for(const [s,q] of [['Left','sx'],['Right','dx']]){ // positivo: verso la sua sinistra
      const x=E?lerp(lx,-E[q][0],E[q][2]):lx,y=E?lerp(ly,E[q][1],E[q][2]):ly,out=s==='Left'?x:-x;
      m['eyeLookOut'+s]=Math.max(0,out);m['eyeLookIn'+s]=Math.max(0,-out);m['eyeLookUp'+s]=Math.max(0,y);m['eyeLookDown'+s]=Math.max(0,-y)}
    // labiale: dai tempi delle lettere se ci sono, altrimenti dal volume
    let has=false;const at=this.audioTime();
    while(this.visemes.length&&this.visemes[0].t1<at-.08)this.visemes.shift();
    for(const v of this.visemes){if(v.t0>at+.08)break;const c=(v.t0+v.t1)/2,w=Math.max(.05,(v.t1-v.t0)/2+.045);const k=clamp(1-Math.abs(at-c)/w,0,1);
      if(k>0){has=true;m['viseme_'+v.v]=Math.max(m['viseme_'+v.v]||0,k*v.w);if(v.j)m.jawOpen=Math.max(m.jawOpen||0,k*v.j)}}
    if(!has&&level>.02){m.jawOpen=Math.max(m.jawOpen||0,Math.min(.22,level*.35));m.viseme_aa=Math.min(.4,level*.5);m.viseme_O=.2*level*(.5+.5*Math.sin(t*7))}
    if((has||level>.02)&&m.mouthSmileLeft){const s=(m.mouthSmileLeft+m.mouthSmileRight)*.3;m.mouthSmileLeft=m.mouthSmileRight=s}
    // muscoli comandati dal cervello: prevalgono sull'espressione, la bocca lascia spazio alle sillabe
    this.say=damp(this.say||0,has||level>.02?1:0,14,dt);const by=this.viso.apply(m,this.say);
    // battito: chiude gli occhi che non sono già comandati
    if(t>this.blinkAt){this.blink=1;this.blinkAt=t+2+Math.random()*4}this.blink=Math.max(0,this.blink-dt*6);const b=Math.sin(Math.min(1,this.blink)*Math.PI);
    for(const s of ['Left','Right'])m['eyeBlink'+s]=Math.max(m['eyeBlink'+s]||0,b*(this.viso.c['palpebra'+(s==='Left'?'sx':'dx')]?.w>.5&&!this.viso.hold?0:1));
    this.u.uPupil.value=damp(this.u.uPupil.value,1+.32*(m.pupil||0)+Math.sin(t*.9)*.015,5,dt);
    for(const k of new Set([...Object.keys(this.morphs),...Object.keys(m)])){const f=/^viseme|jaw/.test(k)?26:/Blink/.test(k)?60:/eyeLook/.test(k)?24:by[k]?22:7;this.morphs[k]=damp(this.morphs[k]||0,m[k]||0,f,dt)}
    for(const o of this.faceMeshes)for(const k in this.morphs){const i=o.morphTargetDictionary[k];if(i!==undefined)o.morphTargetInfluences[i]=Math.abs(this.morphs[k])<.002?0:this.morphs[k]*(/^tongue(Up|L|R)/.test(k)?clamp(this.morphs.tongueOut||0,0,1):1)}
    if(this.lingua)this.lingua.visible=(this.morphs.tongueOut||0)>.02;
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
