// The app shell opens from the phone at once, whatever the signal. Family data is never stored here.
// Change V with every release: the phone then fetches the new version in the background and switches to it.
const V='v10',SHELL=['./','index.html','boot.js','app.css','app.js','map.js','config.js','supabase.js','manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;
  const keep=r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r};
  e.respondWith(caches.open(V).then(c=>c.match(e.request,{ignoreSearch:true})).then(h=>h||(e.request.mode==='navigate'?caches.match('index.html').then(i=>i||fetch(e.request)):fetch(e.request).then(keep))));
});
