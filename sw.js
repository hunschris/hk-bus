self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>fetch(e.request)))});
self.addEventListener('push',e=>{
  let d={title:'🚌 巴士到站通知',body:'',url:'https://hunschris.github.io/hk-bus/'};
  try{d={...d,...e.data.json()}}catch(_){}
  e.waitUntil(self.registration.showNotification(d.title,{body:d.body,icon:'icon-192.png',badge:'icon-192.png',data:{url:d.url}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||'https://hunschris.github.io/hk-bus/';
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if(c.url.startsWith('https://hunschris.github.io/hk-bus'))return c.focus()}
    return clients.openWindow(url);
  }));
});
