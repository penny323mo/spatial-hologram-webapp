/** D06-S reproduction (SC-02): angular dot pitch near the fold, surface mode vs one horizontal virtual plane. Record only. */
import { it } from 'vitest';
import { computeLayout } from '../../src/core/geometry/layout';
import { defaultCalibration } from '../../src/calibration/calibration';
const ang = (e: number[], p: number[], q: number[]) => { const a = [p[0]-e[0],p[1]-e[1],p[2]-e[2]], b=[q[0]-e[0],q[1]-e[1],q[2]-e[2]]; const c=(a[0]*b[0]+a[1]*b[1]+a[2]*b[2])/Math.hypot(...a)/Math.hypot(...b); return Math.acos(Math.min(1,c))*180/Math.PI; };
it('SC-02 reproduction', () => {
  const cal = { ...defaultCalibration('iphone-duo-inner'), displayMode: 'dual' as const, hingeAngleDeg: 110 };
  const L = computeLayout(cal, { viewportW: 669, viewportH: 951, segments: [], estimatedFoldY: 475.5, hingeAngleDeg: 110 });
  const E = [0, 0.25, 0.42]; const P = 0.0045;
  const grid = (pl: any) => { const u=[0,1,2].map(i=>pl.pb[i]-pl.pa[i]), v=[0,1,2].map(i=>pl.pc[i]-pl.pa[i]); const lv=Math.hypot(...v); const nv=Math.floor(lv/P); const ov=(lv-nv*P)/2; const pts=[] as number[][]; const lu=Math.hypot(...u); for(let j=0;j<=nv;j++){const b=(ov+j*P)/lv; pts.push([0,1,2].map(i=>pl.pa[i]+u[i]*0.5+v[i]*b));} return pts; };
  const lo = grid(L.dual!.lower), up = grid(L.dual!.upper);
  // nearest-to-fold dots: lower plane pc is the fold edge, upper plane pa is the fold edge
  const loNear = lo.slice(-2), upNear = up.slice(0, 2);
  const fold = L.dual!.lower.pc[2];
  const plane = [0,1].map(k => [0, 0, fold + 0.002 - k * P]); // horizontal virtual plane y=0 straddling the fold line
  const r = { lower: ang(E, loNear[0], loNear[1]), upper: ang(E, upNear[0], upNear[1]), across: ang(E, loNear[1], upNear[0]), plane: ang(E, plane[0], plane[1]), planeBehind: ang(E, [0,0,fold-0.004], [0,0,fold-0.004-P]) };
  console.log('SC-02', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(3)]))), 'U', L.dual!.lower.pc, L.dual!.upper.pa);
});
