import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
// Luci: ambiente morbido, luce principale con ombre vere, controluce che stacca i capelli dallo sfondo.
export function lights(scene,renderer){
  renderer.toneMapping=THREE.NeutralToneMapping;renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
  scene.environment=new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(),.04).texture;scene.environmentIntensity=.7;
  const sun=new THREE.DirectionalLight(0xfff4ea,1.7),rim=new THREE.DirectionalLight(0xdfe9ff,.9);
  sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);sun.shadow.radius=4;sun.shadow.bias=-.0006;sun.shadow.normalBias=.022;sun.shadow.intensity=.7;
  Object.assign(sun.shadow.camera,{left:-.95,right:.95,top:1.05,bottom:-1.05,near:.5,far:6});
  scene.add(sun,sun.target,rim,rim.target);
  let avg=1/72,t=0;   // sul visore, se i fotogrammi rallentano, rinuncia alle ombre vere e tiene quelle precalcolate
  // la luce segue il personaggio, così le ombre restano nitide
  return {sun,rim,follow(root,dt=0){if(dt&&renderer.xr.isPresenting&&sun.castShadow){t+=dt;avg+=(Math.min(dt,.1)-avg)*.02;if(t>6&&avg>1/55)sun.castShadow=false}
    const p=root.position,y=p.y+.9;sun.target.position.set(p.x,y,p.z);sun.position.set(p.x+1.3,y+2.1,p.z+2);rim.target.position.set(p.x,y,p.z);rim.position.set(p.x-1.6,y+1.8,p.z-2)}};
}
// Rumore ripetibile per la grana di pelle e tessuto
function grain(size,draw){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d'),d=g.createImageData(size,size);let s=7;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){const v=draw(x,y,rnd),i=(y*size+x)*4;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}g.putImageData(d,0,0);
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;return t}
export const skinGrain=()=>{const n=96,P=[];let s=3;const r=()=>(s=(s*16807)%2147483647)/2147483647;for(let i=0;i<620;i++)P.push([r()*n,r()*n,1.2+r()*1.6,.4+r()*.6]);
  const c=n*2.6667|0;return grain(256,(x,y)=>{const u=x*n/256,v=y*n/256;let h=1;for(const [a,b,q,k] of P){let dx=Math.abs(u-a),dy=Math.abs(v-b);dx=Math.min(dx,n-dx);dy=Math.min(dy,n-dy);const d=dx*dx+dy*dy;if(d<q*q)h-=k*(1-d/(q*q))}return 255*Math.max(0,Math.min(1,.35+h*.6))})};
export const weave=()=>grain(128,(x,y,r)=>{const a=Math.sin((x+y)*Math.PI/4),b=Math.sin((x-y)*Math.PI/8);return 128+52*a+24*b+(r()-.5)*60});
