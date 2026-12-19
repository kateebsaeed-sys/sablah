// Keeps only the app shell on the phone. Family data is never stored here.
const V='v1',SHELL=['./','index.html','app.css','app.js','map.js','config.js','supabase.js','manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;
  const keep=r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r};
  if(/\/(img|fonts)\//.test(u.pathname))e.respondWith(caches.match(e.request).then(h=>h||fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(h=>h||caches.match('index.html'))));
});
