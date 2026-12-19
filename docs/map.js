// Offline map of the Gulf and Oman drawn from NASA imagery. No map service is contacted.
const RM=matchMedia('(prefers-reduced-motion:reduce)').matches;
const MAPIMG={};
const mapReady=()=>Promise.all(['gulf','mid','detail'].map(k=>{if(!MAPIMG[k]){MAPIMG[k]=new Image;MAPIMG[k].src=`img/${k}.jpg`}return MAPIMG[k].decode().catch(()=>{})}));
const soft={};
function feather(k){
  const im=MAPIMG[k];if(soft[k]||!im?.naturalWidth)return soft[k];
  const c=document.createElement('canvas'),w=c.width=im.naturalWidth,h=c.height=im.naturalHeight,x=c.getContext('2d');
  x.drawImage(im,0,0);x.globalCompositeOperation='destination-in';
  for(const[d,e]of[[w,0],[0,h]]){const g=x.createLinearGradient(0,0,d,e);g.addColorStop(0,'transparent');g.addColorStop(.08,'#000');g.addColorStop(.92,'#000');g.addColorStop(1,'transparent');x.fillStyle=g;x.fillRect(0,0,w,h)}
  return soft[k]=c;
}
const ease=t=>t*t*(3-2*t);
class GMap{
  constructor(cv){this.cv=cv;this.x=cv.getContext('2d');this.c={x:58.47,y:23.36,z:300};this.size()}
  size(){const r=this.cv.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);this.w=r.width||390;this.h=r.height||300;this.cv.width=this.w*d;this.cv.height=this.h*d;this.d=d;this.k=Math.max(1,Math.min(this.w,this.h*1.3)/390)}
  fit(c){const z=Math.min(2600,Math.max(c.z,this.w/16,this.h/8)),a=this.w/2/z,b=this.h/2/z;return{z,x:Math.min(62-a,Math.max(46+a,c.x)),y:Math.min(27-b,Math.max(19+b,c.y))}}
  px(lo,la){const c=this.c;return[(lo-c.x)*c.z+this.w/2,(c.y-la)*c.z+this.h/2]}
  put(im,L,T,W,H,al){
    const c=this.c,x=this.x,x0=Math.max(L,c.x-this.w/2/c.z),x1=Math.min(L+W,c.x+this.w/2/c.z),y0=Math.min(T,c.y+this.h/2/c.z),y1=Math.max(T-H,c.y-this.h/2/c.z);
    if(x1<=x0||y0<=y1)return;
    const iw=im.naturalWidth||im.width,ih=im.naturalHeight||im.height,[a,b]=this.px(x0,y0),[e,f]=this.px(x1,y1);
    x.globalAlpha=al;x.drawImage(im,(x0-L)/W*iw,(T-y0)/H*ih,(x1-x0)/W*iw,(y0-y1)/H*ih,a,b,e-a,f-b);x.globalAlpha=1;
  }
  draw(){
    if(!MAPIMG.gulf?.naturalWidth)return;
    const x=this.x,c=this.c=this.fit(this.c);x.setTransform(this.d,0,0,this.d,0,0);x.fillStyle='#0C2B25';x.fillRect(0,0,this.w,this.h);
    this.put(MAPIMG.gulf,46,27,16,8,1);
    for(const[k,lo,la,w,h,z0,z1]of[['mid',56.9,24,3,1.8,80,130],['detail',58.05,23.75,.8,.9,260,420]]){const D=feather(k),al=Math.max(0,Math.min(1,(c.z-z0)/(z1-z0)));if(D&&al)this.put(D,lo,la,w,h,al)}
  }
  leg(A,B,t,faint){ // the road between two stations, drawn as a water channel
    if(t<=0)return;const x=this.x,[a,b]=this.px(...A),[e,f]=this.px(...B);if(Math.hypot(e-a,f-b)<14)return;
    const mx=(a+e)/2-(f-b)*.12,my=(b+f)/2+(e-a)*.12,pt=[];
    for(let j=0;j<=40*Math.min(1,t);j++){const u=j/40,v=1-u;pt.push([v*v*a+2*v*u*mx+u*u*e,v*v*b+2*v*u*my+u*u*f])}
    const go=(w,c)=>{x.beginPath();pt.forEach((q,j)=>j?x.lineTo(...q):x.moveTo(...q));x.lineWidth=w;x.strokeStyle=c;x.stroke()};
    x.lineCap=x.lineJoin='round';x.globalAlpha=faint?.45:1;go(9,'#E7D6A8');go(4.5,'#2F7F72');x.globalAlpha=1;
  }
  dot(lo,la,on){const x=this.x,[a,b]=this.px(lo,la);x.beginPath();x.arc(a,b,on?10:6,0,7);x.fillStyle=on?'#D9BC82':'#F7F3E9';x.strokeStyle='#0C2B25';x.lineWidth=3.5;x.fill();x.stroke()}
}
// Journey: the map follows the chapter being read.
let J=null;
function journey(cv,cap,stations){ // stations: [{el,cam:[lon,lat,zoom,label]}]
  if(!cv||!stations.length)return;J={m:new GMap(cv),cap,st:stations};mapReady().then(journeyTick);
}
function journeyTick(){
  if(!J)return;const S=J.st,y=innerHeight*(innerWidth<900?.68:.5),m=J.m;let i=0;
  while(i<S.length-1&&S[i+1].el.getBoundingClientRect().top<y)i++;
  const A=S[i].cam,B=(S[i+1]||S[i]).cam;let t=0;
  if(S[i+1]){const p=S[i].el.getBoundingClientRect().top,q=S[i+1].el.getBoundingClientRect().top;t=Math.max(0,Math.min(1,(y-p)/(q-p)));t=Math.max(0,(t-.5)/.5);t=RM?(t>.6?1:0):ease(t)}
  const dist=Math.hypot(A[0]-B[0],A[1]-B[1]);
  m.c={x:A[0]+(B[0]-A[0])*t,y:A[1]+(B[1]-A[1])*t,z:Math.exp(Math.log(A[2])*(1-t)+Math.log(B[2])*t)*m.k/(1+Math.sin(Math.PI*t)*Math.min(1.2,dist*.25))};
  m.draw();for(let j=Math.max(0,i-1);j<i;j++)m.leg(S[j].cam,S[j+1].cam,1,j<i-1||t>.5);m.leg(A,B,t);
  const on=t<.5?A:B;for(const s of S)if(Math.hypot(s.cam[0]-on[0],s.cam[1]-on[1])>.005)m.dot(s.cam[0],s.cam[1]);m.dot(on[0],on[1],1);
  if(J.name!==on[3]){J.name=on[3];J.cap.textContent=on[3]}
}
// Explorer: drag, pinch, tap a marker.
let X=null;
function explorer(cv,over,places,open){
  const m=new GMap(cv);
  X={m,ps:places.map(p=>{const el=document.createElement('button');el.className='mk';el.innerHTML='<i></i><span></span>';el.lastChild.textContent=p.title;el.setAttribute('aria-label',p.title);el.onclick=()=>open(p);over.append(el);return{...p,el}})};
  m.c={x:58.47,y:23.36,z:330*m.k};
  const P=new Map;let last=null;
  cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);P.set(e.pointerId,[e.offsetX,e.offsetY]);last=null;cancelAnimationFrame(X.raf)};
  cv.onpointermove=e=>{
    if(!P.has(e.pointerId)||!X)return;P.set(e.pointerId,[e.offsetX,e.offsetY]);
    const v=[...P.values()],cx=v.reduce((s,q)=>s+q[0],0)/v.length,cy=v.reduce((s,q)=>s+q[1],0)/v.length,d=v.length>1?Math.hypot(v[0][0]-v[1][0],v[0][1]-v[1][1]):0;
    if(last&&last.n===v.length){if(d&&last.d)zoomAt(cx,cy,d/last.d);m.c.x-=(cx-last.x)/m.c.z;m.c.y+=(cy-last.y)/m.c.z;explorerDraw()}
    last={x:cx,y:cy,d,n:v.length}};
  cv.onpointerup=cv.onpointercancel=e=>{P.delete(e.pointerId);last=null};
  cv.onwheel=e=>{e.preventDefault();zoomAt(e.offsetX,e.offsetY,Math.exp(-e.deltaY*.0016));explorerDraw()};
  mapReady().then(explorerDraw);
}
function zoomAt(a,b,k){const m=X.m,c=m.c,lo=c.x+(a-m.w/2)/c.z,la=c.y-(b-m.h/2)/c.z,z=m.fit({...c,z:c.z*k}).z;m.c={z,x:lo-(a-m.w/2)/z,y:la+(b-m.h/2)/z}}
function explorerDraw(){
  if(!X)return;X.m.draw();const seen=[];
  for(const p of X.ps){const[a,b]=X.m.px(p.meta.lon,p.meta.lat),off=a<-40||b<-10||a>X.m.w+40||b>X.m.h+40;p.el.style.transform=`translate(${a}px,${b}px)`;p.el.style.visibility=off?'hidden':'';if(off)continue;
    const hit=seen.some(([c,d])=>Math.abs(a-c)<100&&Math.abs(b-d)<36);p.el.classList.toggle('mini',hit);if(!hit)seen.push([a,b])}
}
function fly(x,y,z){
  if(!X)return;const m=X.m,A={...m.c},B=m.fit({x,y,z}),t0=performance.now(),d=Math.hypot(A.x-B.x,A.y-B.y);cancelAnimationFrame(X.raf);
  if(RM){m.c=B;return explorerDraw()}
  const T=900+Math.min(900,d*160),f=n=>{if(!X)return;const t=Math.min(1,(n-t0)/T),e=ease(t);m.c={x:A.x+(B.x-A.x)*e,y:A.y+(B.y-A.y)*e,z:Math.exp(Math.log(A.z)*(1-e)+Math.log(B.z)*e)/(1+Math.sin(Math.PI*e)*Math.min(1.4,d*.3))};explorerDraw();if(t<1)X.raf=requestAnimationFrame(f)};
  X.raf=requestAnimationFrame(f);
}
function mapsOff(){J=null;if(X)cancelAnimationFrame(X.raf);X=null}
addEventListener('resize',()=>{if(J){J.m.size();journeyTick()}if(X){X.m.size();explorerDraw()}});
addEventListener('scroll',()=>J&&requestAnimationFrame(journeyTick),{passive:true});
