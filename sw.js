const CACHE = "wm-fit-cache-v5";
const FILES = ["./", "./index.html", "./manifest.json", "./icon.svg", "./icon-192.png", "./icon-512.png", "./logo.webp"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro (pega atualizações), cache como reserva offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return r;
      })
      .catch(() => caches.match(e.request).then(m => m || caches.match("./index.html")))
  );
});

// Notificações push (lembretes enviados pelo Supabase com o app fechado).
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch (_) { d = { title: "WM FIT", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "WM FIT", {
    body: d.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: d.tag || "wmfit",
    data: { url: d.url || "./index.html" }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./index.html";
  const go = (url.split("#")[1] || "");
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if ("focus" in c) { c.postMessage({ go }); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

// Fim do descanso com o app em segundo plano: o app avisa o horário e o SW
// mostra uma notificação com vibração se nenhuma janela estiver visível.
let restTimer = null, restDone = null;
function clearRest() {
  if (restTimer) { clearTimeout(restTimer); restTimer = null; }
  if (restDone) { restDone(); restDone = null; }
}
async function fireRest(d) {
  const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (list.some(c => c.visibilityState === "visible")) return;
  const o = {
    body: d.label || "Próxima série!",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: "rest",
    renotify: true,
    data: { url: "./index.html#workout" }
  };
  if (d.pat && d.pat.length) o.vibrate = d.pat;
  await self.registration.showNotification("Descanso finalizado", o);
}
self.addEventListener("message", e => {
  const d = e.data || {};
  if (d.type === "rest-cancel") { clearRest(); return; }
  if (d.type !== "rest") return;
  clearRest();
  const ms = d.end - Date.now();
  if (!(ms > 0) || ms > 30 * 60 * 1000) return;
  e.waitUntil(new Promise(res => {
    restDone = res;
    restTimer = setTimeout(() => {
      restTimer = null; restDone = null;
      fireRest(d).catch(() => {}).then(res);
    }, ms);
  }));
});
