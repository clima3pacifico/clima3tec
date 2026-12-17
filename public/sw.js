// Service worker: la app del técnico abre sin conexión (las llamadas /api/ las maneja offline.js con IndexedDB) y recibe notificaciones push
const C='c3tec-v6',A=['/','/index.html','/tecnico.html','/admin.html','/estilos.css','/comun.js','/offline.js','/icono.svg','/logo_clima3.svg','/logo_carrier.png','/manifest.json'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(A)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.pathname.startsWith('/api/'))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok&&u.origin===location.origin){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(_){d={titulo:'Clima 3 Tec',cuerpo:e.data?e.data.text():''}}
 e.waitUntil(self.registration.showNotification(d.titulo||'Clima 3 Tec',{body:d.cuerpo||'',icon:'/icono.svg',badge:'/icono.svg',tag:'c3-'+(d.ticket_id||Date.now()),data:{url:d.url||'/tecnico.html'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=(e.notification.data&&e.notification.data.url)||'/tecnico.html';
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{const w=ws.find(x=>new URL(x.url).pathname===new URL(url,self.location.origin).pathname);if(w){w.focus();return w.navigate?w.navigate(url):null}return clients.openWindow(url)}))});
