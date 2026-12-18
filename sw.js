// 香港巴士到站 — 離線模式 + 推送通知
// HTML 永遠 network-first（唔會卡舊版），冇網先用 cache；
// app 資產/車站/車費 precache；巴士 API network-first，冇網回上次資料並標記離線。
const CACHE='hkbus-v49';
const FIRED_CACHE='hkbus-eta-fired'; // 到站前提醒已推送標記，俾頁面清本地狀態
const TILE_CACHE='hkbus-tiles-v4';
const PRECACHE=['./','index.html','manifest.webmanifest','fares.json','stops.json','gmb-routes.json','freq.json','shapes.json',
  'icon-192.png','icon-512.png','apple-touch-icon.png','mtr-map.b64',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];
const API_HOSTS=['data.etabus.gov.hk','rt.data.gov.hk','data.etagmb.gov.hk'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE)
    .then(c=>Promise.allSettled(PRECACHE.map(u=>c.add(u))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&k!==TILE_CACHE&&k!==FIRED_CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim()));
});

async function putWithTime(cache,req,res){
  try{
    const body=await res.clone().arrayBuffer();
    const headers=new Headers(res.headers);
    headers.set('x-hkbus-cached-at',String(Date.now()));
    await cache.put(req,new Response(body,{status:res.status,statusText:res.statusText,headers}));
  }catch(_){}
}
async function offlineCopy(res){
  const body=await res.clone().arrayBuffer();
  const headers=new Headers(res.headers);
  headers.set('x-hkbus-offline','1');
  return new Response(body,{status:res.status,statusText:res.statusText,headers});
}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);

  // 頁面：network-first 拎最新版，成功順手更新 cache，冇網先用 cache 開 app
  if(req.mode==='navigate'){
    e.respondWith((async()=>{
      try{
        const res=await fetch(req,{cache:'no-store'});
        const cache=await caches.open(CACHE);
        putWithTime(cache,'index.html',res.clone());
        return res;
      }catch(_){
        const cache=await caches.open(CACHE);
        return (await cache.match('index.html'))||(await cache.match('./'))||
          new Response('離線，而且未有已儲存嘅版本，請連接網絡開一次。',
            {headers:{'Content-Type':'text/plain; charset=utf-8'}});
      }
    })());
    return;
  }

  // 路線列表/逐站表（少變）：stale-while-revalidate，有 cache 即出，背景更新；
  // ETA 就要即時，維持下面 network-first
  if(API_HOSTS.includes(url.hostname)&&(/\/route-stop\//.test(url.pathname)||/\/kmb\/route\/$/.test(url.pathname)||url.pathname.endsWith('/citybus/route/CTB')||url.search.includes('action=list'))){
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      const hit=await cache.match(req);
      const network=fetch(req).then(res=>{
        if(res.ok)putWithTime(cache,req,res.clone());
        return res;
      }).catch(()=>null);
      if(hit){e.waitUntil(network);return hit}
      const res=await network;
      if(res)return res;
      throw new Error('offline and not cached: '+req.url);
    })());
    return;
  }

  // 巴士 API（ETA）：network-first，冇網回上次資料 + 離線標記
  if(API_HOSTS.includes(url.hostname)){
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      try{
        const res=await fetch(req);
        if(res.ok)putWithTime(cache,req,res.clone());
        return res;
      }catch(err){
        const hit=await cache.match(req);
        if(hit)return offlineCopy(hit);
        throw err;
      }
    })());
    return;
  }

  // 地圖磚：cache-first（睇過嘅範圍離線都顯示到）
  if(url.hostname==='tile.openstreetmap.org'){
    e.respondWith((async()=>{
      const cache=await caches.open(TILE_CACHE);
      const hit=await cache.match(req);
      if(hit)return hit;
      const res=await fetch(req);
      if(res.ok)cache.put(req,res.clone()).catch(()=>{});
      return res;
    })());
    return;
  }

  // 路線真實形狀（hkbus.app route-waypoints）：stale-while-revalidate，離線用返已載入嘅形狀
  if(url.hostname==='hkbus.github.io'){
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      const hit=await cache.match(req);
      const network=fetch(req).then(res=>{
        if(res.ok)cache.put(req,res.clone()).catch(()=>{});
        return res;
      }).catch(()=>null);
      if(hit){e.waitUntil(network);return hit}
      const res=await network;
      if(res)return res;
      throw new Error('offline and not cached: '+req.url);
    })());
    return;
  }

  // 同源資產（json/icon/manifest）同 Leaflet CDN：stale-while-revalidate
  if(url.origin===self.location.origin||url.hostname==='unpkg.com'){
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      const hit=await cache.match(req);
      const network=fetch(req).then(res=>{
        if(res.ok)putWithTime(cache,req,res.clone());
        return res;
      }).catch(()=>null);
      if(hit){e.waitUntil(network);return hit}
      const res=await network;
      if(res)return res;
      throw new Error('offline and not cached: '+req.url);
    })());
  }
});

self.addEventListener('push',e=>{
  let d={title:'🚌 巴士到站通知',body:'',url:'https://hunschris.github.io/hk-bus/'};
  try{d={...d,...e.data.json()}}catch(_){}
  e.waitUntil((async()=>{
    // 到站前提醒推咗之後留標記，頁面下次檢查會清走本地「已設定」狀態
    if(d.etaAlertId){
      try{const c=await caches.open(FIRED_CACHE);
        await c.put('eta-fired/'+encodeURIComponent(d.etaAlertId),new Response(String(Date.now())))}catch(_){}
    }
    // tag 去重：Worker 重試推送時同一提醒只會取代舊通知，唔會疊住彈兩次
    await self.registration.showNotification(d.title,{body:d.body,icon:'icon-192.png',badge:'icon-192.png',tag:d.tag||undefined,renotify:false,data:{url:d.url}});
  })());
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||'https://hunschris.github.io/hk-bus/';
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if(c.url.startsWith('https://hunschris.github.io/hk-bus'))return c.focus()}
    return clients.openWindow(url);
  }));
});

// 推送訂閱被系統換走時即刻用返同一 VAPID key 重新訂閱；
// 新訂閱會喺下次開 app 時同步返 Worker 嘅提醒/排程記錄。
self.addEventListener('pushsubscriptionchange',e=>{
  const key=e.oldSubscription&&e.oldSubscription.options&&e.oldSubscription.options.applicationServerKey;
  if(!key)return;
  e.waitUntil(self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key}).catch(()=>{}));
});
