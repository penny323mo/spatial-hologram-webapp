// Draws the app icons: Vivi (public/characters/extra/vivi.vrm, CC0) waving out of the light ring of 光之舞台.
// Run by hand, never in the build:  node scripts/make-icons.mjs   (needs Playwright's Chromium; writes public/icons/*.png)
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const ROOT = new URL('..', import.meta.url);
const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });

// 1. the character on a transparent background
const p = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await p.route('http://x/**', (r) => {
  const u = new URL(r.request().url()).pathname;
  if (u === '/') return r.fulfill({ contentType: 'text/html', body: '<body><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","@pixiv/three-vrm":"/node_modules/@pixiv/three-vrm/lib/three-vrm.module.js"}}</script>' });
  try {
    return r.fulfill({ contentType: u.endsWith('js') ? 'text/javascript' : 'application/octet-stream', body: readFileSync(new URL('.' + u, ROOT)) });
  } catch {
    return r.fulfill({ status: 404, body: '' });
  }
});
await p.goto('http://x/');
await p.addScriptTag({ type: 'module', content: `import * as T from 'three'; import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'; import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'; import {VRMLoaderPlugin,VRMUtils} from '@pixiv/three-vrm';
const r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setSize(1024,1024);r.setClearColor(0,0);document.body.append(r.domElement);
window.go=async(f,o)=>{const s=new T.Scene(),l=new GLTFLoader();l.setMeshoptDecoder(MeshoptDecoder);l.register(q=>new VRMLoaderPlugin(q));const v=(await l.loadAsync('/public/characters/extra/'+f)).userData.vrm;VRMUtils.rotateVRM0(v);s.add(v.scene);
const h=v.humanoid,z0=v.meta.metaVersion==='0',B=(n,x,y,z)=>{const e=h.getNormalizedBoneNode(n);if(e)e.rotation.set(x,y,z)};
for(const n in o.pose)B(n,...o.pose[n]); for(const e in o.face)v.expressionManager.setValue(e,o.face[e]);
v.update(0);for(let i=0;i<120;i++)v.update(1/60);
s.add(new T.AmbientLight(0xffffff,o.amb??1.5));const d=new T.DirectionalLight(0xffffff,o.key??1.0);d.position.set(.6,1.2,2);s.add(d);const e=new T.DirectionalLight(0xb070ff,2.5);e.position.set(-2,1,-1.5);s.add(e);const g=new T.DirectionalLight(0x5fe8ff,2.5);g.position.set(2,.6,-1.5);s.add(g);
const c=new T.PerspectiveCamera(20,1,.01,20);c.position.set(...o.cam);c.lookAt(...o.at);r.render(s,c);const hd=h.getNormalizedBoneNode('head').getWorldPosition(new T.Vector3());return [r.domElement.toDataURL(),z0,hd.toArray()]};window.ok=1;` });
await p.waitForFunction(() => window.ok);
const base={spine:[0,0,.03],leftUpperArm:[0,0,1.15],leftLowerArm:[0,-.5,.25],neck:[0,0,0]};
const wave=k=>({...base,rightUpperArm:[0,.25,-.45],rightLowerArm:[0,0,2.15],rightHand:[k*1.35,0,.1],head:[.02,0,.1*k],neck:[0,0,.05*k]});
const [img] = await p.evaluate(([f, o]) => window.go(f, o), ['vivi.vrm', { pose: wave(1), face: { happy: 0.7 }, cam: [0, 1.16, 2.35], at: [-0.03, 1.1, 0], amb: 1, key: 1.25 }]);

// 2. the stage around it. FULL: iOS and browsers; SAFE: everything important inside the maskable safe circle (Android)
const dots=[...Array(9)].flatMap((_,r)=>[...Array(13)].map((_,c)=>`<circle cx="${16+c*40}" cy="${16+r*40}" r="4.2"/>`)).join('');
const makeArt=({ix,iy,iw,rx,ry,cy})=>{const l=256-rx,rr=256+rx;return `<defs>
<linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#31158f"/><stop offset=".6" stop-color="#6b3df5"/><stop offset="1" stop-color="#d0a8ff"/></linearGradient>
<radialGradient id="halo" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff9df2" stop-opacity=".85"/><stop offset=".55" stop-color="#a667ff" stop-opacity=".45"/><stop offset="1" stop-color="#6b3df5" stop-opacity="0"/></radialGradient>
<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d5cff"/><stop offset=".5" stop-color="#4a22c9"/><stop offset="1" stop-color="#1d0b62"/></linearGradient>
<filter id="g6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter><filter id="g14" filterUnits="userSpaceOnUse" x="-60" y="200" width="640" height="420"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="rim" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="9" result="b"/><feFlood flood-color="#8ff1ff" flood-opacity=".9"/><feComposite in2="b" operator="in" result="gl"/><feMerge><feMergeNode in="gl"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="body"><path d="M0 -40H512V${cy}H${rr}A${rx} ${ry} 0 0 1 ${l} ${cy}H0Z"/></clipPath></defs>
<rect width="512" height="512" fill="url(#wall)"/><g fill="#fff" opacity=".2">${dots}</g>
<ellipse cx="256" cy="215" rx="250" ry="235" fill="url(#halo)"/>
<rect y="352" width="512" height="160" fill="url(#floor)"/><rect y="340" width="512" height="24" fill="#ffe9ff" filter="url(#g6)"/><rect y="350" width="512" height="4" fill="#fff"/>
<ellipse cx="256" cy="${cy}" rx="${rx}" ry="${ry}" fill="#1a0a5c" opacity=".55"/>
<ellipse cx="256" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#6ff0ff" stroke-width="30" filter="url(#g14)"/><ellipse cx="256" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#fff" stroke-width="13"/>
<g clip-path="url(#body)"><image href="${img}" x="${ix}" y="${iy}" width="${iw}" height="${iw}" filter="url(#rim)"/></g>
<path d="M${l} ${cy}A${rx} ${ry} 0 0 0 ${rr} ${cy}" fill="none" stroke="#6ff0ff" stroke-width="28" filter="url(#g14)"/><path d="M${l} ${cy}A${rx} ${ry} 0 0 0 ${rr} ${cy}" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/>
<g fill="#fff"><path d="M424 88l7 19 19 7-19 7-7 19-7-19-19-7 19-7Z"/><path d="M394 158l4 11 11 4-11 4-4 11-4-11-11-4 11-4Z" opacity=".85"/></g>`;};
const FULL=makeArt({ix:-20,iy:-30,iw:560,rx:196,ry:50,cy:424}), SAFE=makeArt({ix:42,iy:32,iw:430,rx:150,ry:40,cy:394});
for (const [name, size, art] of [['icon-192', 192, FULL], ['icon-512', 512, FULL], ['apple-touch-icon', 180, FULL], ['icon-512-maskable', 512, SAFE]]) {
  const q = await browser.newPage({ viewport: { width: size, height: size } });
  await q.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" style="display:block">${art}</svg>`);
  await q.waitForTimeout(500);
  writeFileSync(new URL(`public/icons/${name}.png`, ROOT), await q.screenshot());
  await q.close();
}
await browser.close();
console.log('icons written');
