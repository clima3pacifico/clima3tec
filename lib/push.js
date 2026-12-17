// Notificaciones push del navegador (Web Push / VAPID). Funciona con la app cerrada en Android/escritorio;
// en iPhone solo si la app está instalada en la pantalla de inicio (iOS 16.4+).
let webpush = null; try { webpush = require('web-push'); } catch (e) { console.warn('web-push no instalado: sin notificaciones push'); }
module.exports = function (app, db, { auth }) {
  db.exec('CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY, valor TEXT); CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, user_id INTEGER, endpoint TEXT UNIQUE, datos TEXT, ts TEXT)');
  const cfg = (k) => (db.prepare('SELECT valor FROM config WHERE clave=?').get(k) || {}).valor;
  const setCfg = (k, v) => db.prepare('INSERT INTO config VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(k, v);
  let pub = process.env.VAPID_PUBLIC_KEY || cfg('vapid_publica'), priv = process.env.VAPID_PRIVATE_KEY || cfg('vapid_privada');
  if (webpush && (!pub || !priv)) { const k = webpush.generateVAPIDKeys(); pub = k.publicKey; priv = k.privateKey; setCfg('vapid_publica', pub); setCfg('vapid_privada', priv); }
  if (webpush) webpush.setVapidDetails('mailto:' + (process.env.VAPID_EMAIL || 'rns@clima3.mx'), pub, priv);
  app.get('/api/push/clave', auth(), (req, res) => res.json({ clave: webpush ? pub : null }));
  app.post('/api/push/suscribir', auth(), (req, res) => {
    const s = req.body && req.body.subscription; if (!s || !s.endpoint) return res.status(400).json({ error: 'Suscripción inválida' });
    db.prepare('INSERT INTO push_subs(user_id,endpoint,datos,ts) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, datos=excluded.datos, ts=excluded.ts')
      .run(req.user.id, s.endpoint, JSON.stringify(s), new Date().toISOString());
    res.json({ ok: true });
  });
  return function push(uid, payload) {
    if (!webpush) return;
    for (const s of db.prepare('SELECT * FROM push_subs WHERE user_id=?').all(uid))
      webpush.sendNotification(JSON.parse(s.datos), JSON.stringify(payload), { TTL: 86400 }).catch(e => { if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE id=?').run(s.id); });
  };
};
