// Mis Finanzas: guarda la app en el iPhone para que abra sin internet.
// Sube VERSION cada vez que cambies archivos para que el teléfono tome la nueva versión.
const VERSION = 'v26';
importScripts('reminders.js');

const SHELL = 'finanzas-shell-' + VERSION;
const FONTS = 'finanzas-fonts';
const FILES = ['./', 'index.html', 'reminders.js', 'voz.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('finanzas-shell-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Tipografías de Google: se guardan la primera vez y luego salen del teléfono.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(FONTS).then(c => c.match(req).then(hit => {
        const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit || Response.error());
        return hit || net;
      }))
    );
    return;
  }
  if (url.origin !== self.location.origin) return;

  // La página: primero la red (para recibir actualizaciones), si no hay internet la copia guardada.
  if (req.mode === 'navigate') {
    // Con mala señal no se espera más de 3,5 segundos: se abre la copia guardada y la nueva llega la próxima vez.
    e.respondWith((async () => {
      const red = fetch(req.url, { cache: 'no-cache' }).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put('index.html', copy)); }
        return res;
      });
      const copia = await caches.match('index.html');
      if (!copia) return red;
      const espera = new Promise(r => setTimeout(() => r(copia), 3500));
      return Promise.race([red.catch(() => copia), espera]);
    })());
    return;
  }
  // Lo demás: copia guardada, y si no existe, la red.
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});

// Aviso diario: el servidor solo manda un "toque" vacío; el mensaje se arma aquí
// con el resumen que la app dejó guardado en el teléfono.
// Si el toque dice {"t":"datos"}, llegaron movimientos nuevos del banco: el mensaje se arma
// descifrando aquí datos.enc.json con la llave del propio teléfono. Nada viaja en claro.
self.addEventListener('push', e => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch (err) {}
  e.waitUntil(msg.t === 'datos' ? avisoDatos() : avisoDiario());
});

function mostrar(title, body, tag) {
  return self.registration.showNotification(title, { body, icon: 'icons/icon-192.png', tag });
}

function avisoDiario() {
  return remLoad().then(snap => {
    const b = remBrief(snap, new Date());
    return mostrar(b.title, b.body, 'finanzas-diario');
  });
}

async function avisoDatos() {
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const auth = sub && sub.toJSON().keys.auth;
    const box = await (await fetch('datos.enc.json', { cache: 'no-cache' })).json();
    const bytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(auth)), 'AES-GCM', false, ['decrypt']);
    const plain = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data))));
    const cache = await caches.open(REM_CACHE);
    const hit = await cache.match('aviso-datos.json');
    const last = hit ? (await hit.json()).id : 0;
    await cache.put('aviso-datos.json', new Response(JSON.stringify({ id: box.id })));
    const movs = (plain.batches || []).filter(b => b.id > last).flatMap(b => (b.body && b.body.movements) || []);
    if (!movs.length) return mostrar('Mis Finanzas', 'Tus datos se actualizaron. Abre la app para verlos.', 'finanzas-datos');

    const ing = movs.filter(m => m.kind === 'ingreso');
    const linea = m => m.kind === 'ingreso' ? remMoney(m.amount) + ' de ' + m.desc
      : m.kind === 'transfer' ? remMoney(m.amount) + ' a ' + m.to
      : (m.desc || 'Gasto') + ' ' + remMoney(m.amount);
    const title = ing.length === 1 && movs.length === 1 ? 'Te entró ' + remMoney(ing[0].amount)
      : ing.length ? 'Te entró plata y hay ' + movs.length + ' movimientos'
      : movs.length === 1 ? 'Movimiento nuevo en tu banco'
      : movs.length + ' movimientos nuevos en tu banco';
    const lista = movs.slice(0, 3).map(linea).join(' · ') + (movs.length > 3 ? ' y ' + (movs.length - 3) + ' más' : '');
    return mostrar(title, lista + '. Abre la app para registrarlos.', 'finanzas-datos');
  } catch (err) {
    return mostrar('Mis Finanzas', 'Hay movimientos nuevos. Abre la app para registrarlos.', 'finanzas-datos');
  }
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    })
  );
});
