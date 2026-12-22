// Clima 3 Tec - prototipo. Red cerrada: solo técnicos dados de alta por Clima 3.
const express = require('express'), Database = require('better-sqlite3'), bcrypt = require('bcryptjs');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const app = express(); app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(['/uploads/tickets', '/uploads/pdf'], (req, res) => res.status(404).end());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
fs.mkdirSync(path.join(__dirname, 'uploads'), { recursive: true });
const db = new Database(process.env.DB_FILE || path.join(__dirname, 'clima3tec.db')); db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, usuario TEXT UNIQUE, pass TEXT, rol TEXT, nombre TEXT, telefono TEXT,
  especialidades TEXT DEFAULT '', zona TEXT DEFAULT '', activo INTEGER DEFAULT 1, demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sesiones(token TEXT PRIMARY KEY, user_id INTEGER);
CREATE TABLE IF NOT EXISTS trabajos(id INTEGER PRIMARY KEY, cliente TEXT, direccion TEXT, tipo TEXT, fecha TEXT, pago REAL, urgencia TEXT,
  notas TEXT, destino TEXT, destino_valor TEXT, tecnico_id INTEGER, estado TEXT DEFAULT 'publicado', creado TEXT DEFAULT CURRENT_TIMESTAMP,
  checklist TEXT, lecturas TEXT, materiales TEXT, firma TEXT, demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS eventos(id INTEGER PRIMARY KEY, trabajo_id INTEGER, estado TEXT, lat REAL, lng REAL, user_id INTEGER, ts TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS fotos(id INTEGER PRIMARY KEY, trabajo_id INTEGER, tipo TEXT, archivo TEXT, ts TEXT DEFAULT CURRENT_TIMESTAMP);`);
// migración segura: columna comentarios
if (!db.prepare('PRAGMA table_info(trabajos)').all().some(c => c.name === 'comentarios')) db.exec('ALTER TABLE trabajos ADD COLUMN comentarios TEXT');
// migraciones aditivas de cuentas: correo, contraseña temporal (cambio obligatorio), fecha de alta y caducidad de sesiones
const addCol = (tab, col, def) => { if (!db.prepare(`PRAGMA table_info(${tab})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${tab} ADD COLUMN ${col} ${def}`); };
addCol('users', 'email', "TEXT DEFAULT ''"); addCol('users', 'pass_temporal', 'INTEGER DEFAULT 0'); addCol('users', 'creado', 'TEXT'); addCol('sesiones', 'creado', 'TEXT');
db.prepare('UPDATE sesiones SET creado=? WHERE creado IS NULL').run(new Date().toISOString());

// ---- DEMO seed ----
// Contraseña inicial de las cuentas DEMO: variable de entorno SEED_PASSWORD (si no existe, demo123). Nunca se guarda en texto plano.
const SEED_PW = process.env.SEED_PASSWORD || 'demo123';
if (!db.prepare('SELECT 1 FROM users').get()) {
  const ins = db.prepare('INSERT INTO users(usuario,pass,rol,nombre,telefono,especialidades,zona,demo) VALUES(?,?,?,?,?,?,?,1)');
  ins.run('admin', bcrypt.hashSync(SEED_PW, 10), 'admin', 'Clima 3 Admin (DEMO)', '', '', '');
  ins.run('tec1', bcrypt.hashSync(SEED_PW, 10), 'tecnico', 'Juan Pérez (DEMO)', '6620000001', 'minisplit,central', 'Norte');
  ins.run('tec2', bcrypt.hashSync(SEED_PW, 10), 'tecnico', 'Luis Ramírez (DEMO)', '6620000002', 'chiller,refrigeracion', 'Centro');
  ins.run('tec3', bcrypt.hashSync(SEED_PW, 10), 'tecnico', 'Ana Torres (DEMO)', '6620000003', 'minisplit,refrigeracion', 'Sur');
  const t = db.prepare(`INSERT INTO trabajos(cliente,direccion,tipo,fecha,pago,urgencia,notas,destino,destino_valor,demo) VALUES(?,?,?,?,?,?,?,?,?,1)`);
  t.run('Cliente DEMO Restaurante', 'Blvd. Kino 123, Hermosillo (DEMO)', 'minisplit', '2026-10-22T10:00', 800, 'normal', 'Mantenimiento 2 equipos 1.5 ton', 'todos', '');
  t.run('Cliente DEMO Oficinas', 'Calle Rosales 200, Hermosillo (DEMO)', 'central', '2026-10-23T11:00', 1500, 'normal', 'Mantenimiento preventivo unidad 5 ton', 'zona', 'Norte');
  t.run('Cliente DEMO Plaza', 'Av. Reforma 456, Hermosillo (DEMO)', 'chiller', '2026-10-22T08:00', 3500, 'urgente', 'Chiller 60 ton no enfría', 'especialidad', 'chiller');
}

// ---- auth ----
const SESION_DIAS = 30;
const auth = (rol) => (req, res, next) => {
  const tok = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token;
  const lim = new Date(Date.now() - SESION_DIAS * 864e5).toISOString();
  const u = tok && db.prepare('SELECT u.* FROM sesiones s JOIN users u ON u.id=s.user_id WHERE s.token=? AND (s.creado IS NULL OR s.creado>=?)').get(tok, lim);
  if (!u || !u.activo) return res.status(401).json({ error: 'Sesión vencida, cuenta inactiva o no autorizada' });
  if (rol && u.rol !== rol) return res.status(403).json({ error: 'Sin permiso' });
  req.user = u; next();
};
// límite de intentos: 5 fallos seguidos por usuario bloquean 15 minutos
const intentos = new Map();
app.post('/api/login', (req, res) => {
  const usuario = String(req.body.usuario || '').trim().toLowerCase();
  const k = usuario + '|' + (req.headers['x-forwarded-for'] || req.ip || '').split(',')[0], it = intentos.get(k);
  if (it && it.n >= 5 && Date.now() - it.t < 15 * 6e4) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos o pide a la oficina que restablezca tu contraseña.' });
  const u = db.prepare('SELECT * FROM users WHERE usuario=?').get(usuario);
  // Modo sin contraseña (hasta que la app esté pulida y aprobada): con la contraseña vacía basta el usuario.
  // Si se escribe una contraseña, debe coincidir con el hash guardado. Para volver a exigirla, poner EXIGIR_PASSWORD=1 en Render.
  const pw = String(req.body.password ?? '').trim();
  const exigir = process.env.EXIGIR_PASSWORD === '1';
  const hashOk = !!u && typeof u.pass === 'string' && /^\$2[aby]?\$\d{2}\$/.test(u.pass);
  let pwOk = false; if (hashOk && pw) { try { pwOk = bcrypt.compareSync(pw, u.pass); } catch (e) { pwOk = false; } }
  const ok = !!u && (pw ? (hashOk && pwOk) : !exigir);
  if (!ok) { intentos.set(k, { n: (it && Date.now() - it.t < 15 * 6e4 ? it.n : 0) + 1, t: Date.now() }); return res.status(401).json({ error: 'Usuario o contraseña incorrectos' }); }
  intentos.delete(k);
  if (!u.activo) return res.status(403).json({ error: 'Cuenta inactiva. Comunícate con la oficina de Clima 3.' });
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sesiones(token,user_id,creado) VALUES(?,?,?)').run(token, u.id, new Date().toISOString());
  res.json({ token, rol: u.rol, nombre: u.nombre, cambiar: !!u.pass_temporal && !!pw });
});
app.post('/api/logout', auth(), (req, res) => { db.prepare('DELETE FROM sesiones WHERE token=?').run((req.headers.authorization || '').replace('Bearer ', '')); res.json({ ok: true }); });
app.get('/api/yo', auth(), (req, res) => res.json({ id: req.user.id, nombre: req.user.nombre, rol: req.user.rol, usuario: req.user.usuario, cambiar: !!req.user.pass_temporal }));
const pwValida = (p) => typeof p === 'string' && p.trim().length >= 8;
app.post('/api/cambiar-password', auth(), (req, res) => {
  const b = req.body, u = req.user;
  if (!u.pass_temporal && !(b.actual && bcrypt.compareSync(String(b.actual), u.pass))) return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  if (!pwValida(b.nueva)) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres' });
  if (String(b.nueva) !== String(b.confirmacion)) return res.status(400).json({ error: 'La confirmación no coincide' });
  db.prepare('UPDATE users SET pass=?, pass_temporal=0 WHERE id=?').run(bcrypt.hashSync(String(b.nueva).trim(), 10), u.id);
  C.audit(u, 'usuario', u.id, 'cambio_password', 'El usuario cambió su contraseña'); res.json({ ok: true });
});

// ---- SSE (tiempo real) ----
const clientes = new Set();
app.get('/api/eventos', auth(), (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
  const c = { res, user: req.user }; clientes.add(c); res.write('retry: 3000\ndata: {"tipo":"hola"}\n\n');
  req.on('close', () => clientes.delete(c));
});
setInterval(() => clientes.forEach(c => c.res.write(': ping\n\n')), 25000).unref();
const avisar = (tipo, id, para, extra) => clientes.forEach(c => { if (!para || c.user.rol === 'admin' || para.includes(c.user.id)) c.res.write(`data: ${JSON.stringify({ tipo, id, ...(extra || {}) })}\n\n`); });
const enviarA = (uid, obj) => clientes.forEach(c => { if (c.user.id === uid) c.res.write(`data: ${JSON.stringify(obj)}\n\n`); });
let C = null; // módulo de tickets (se carga abajo)

// ---- Bolsa anterior (tabla trabajos): se conserva solo por compatibilidad; la bolsa actual vive en los tickets ----
// ---- trabajos ----
app.post('/api/trabajos', auth('admin'), (req, res) => {
  const b = req.body, destino = b.destino || 'todos';
  const r = db.prepare(`INSERT INTO trabajos(cliente,direccion,tipo,fecha,pago,urgencia,notas,destino,destino_valor,tecnico_id,estado) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .run(b.cliente, b.direccion, b.tipo, b.fecha, +b.pago || 0, b.urgencia || 'normal', b.notas || '', destino, b.destino_valor || '',
      destino === 'directo' ? +b.destino_valor : null, destino === 'directo' ? 'aceptado' : 'publicado');
  avisar('nuevo', r.lastInsertRowid); res.json({ id: r.lastInsertRowid });
});
const conTodo = (t) => t && ({ ...t, checklist: JSON.parse(t.checklist || '[]'), lecturas: JSON.parse(t.lecturas || '{}'), materiales: t.materiales || '', comentarios: t.comentarios || '',
  fotos: db.prepare('SELECT * FROM fotos WHERE trabajo_id=?').all(t.id), eventos: db.prepare('SELECT * FROM eventos WHERE trabajo_id=? ORDER BY id').all(t.id) });
app.get('/api/trabajos', auth('admin'), (req, res) =>
  res.json(db.prepare('SELECT t.*, u.nombre tecnico FROM trabajos t LEFT JOIN users u ON u.id=t.tecnico_id ORDER BY t.id DESC').all()));
app.get('/api/trabajos/:id', auth(), (req, res) => {
  const t = db.prepare('SELECT t.*, u.nombre tecnico FROM trabajos t LEFT JOIN users u ON u.id=t.tecnico_id WHERE t.id=?').get(req.params.id);
  if (!t || (req.user.rol === 'tecnico' && t.tecnico_id !== req.user.id)) return res.status(404).json({ error: 'No encontrado' });
  res.json(conTodo(t));
});
// bolsa: trabajos publicados visibles para este técnico
const visible = (t, u) => t.destino === 'todos' || (t.destino === 'especialidad' && u.especialidades.split(',').includes(t.destino_valor))
  || (t.destino === 'zona' && u.zona === t.destino_valor);
app.get('/api/bolsa', auth('tecnico'), (req, res) =>
  res.json(db.prepare("SELECT id,cliente,direccion,tipo,fecha,pago,urgencia,notas,destino,destino_valor FROM trabajos WHERE estado='publicado' ORDER BY urgencia='urgente' DESC, fecha").all().filter(t => visible(t, req.user))));
app.get('/api/mis-trabajos', auth('tecnico'), (req, res) =>
  res.json(db.prepare('SELECT * FROM trabajos WHERE tecnico_id=? ORDER BY id DESC').all(req.user.id)));
// aceptar: transacción atómica, el primero gana
const aceptar = db.transaction((id, u) => {
  const t = db.prepare('SELECT * FROM trabajos WHERE id=?').get(id);
  if (!t || !visible(t, u)) return 'no_visible';
  const r = db.prepare("UPDATE trabajos SET estado='aceptado', tecnico_id=? WHERE id=? AND estado='publicado' AND tecnico_id IS NULL").run(u.id, id);
  return r.changes === 1 ? 'ok' : 'tomado';
});
app.post('/api/trabajos/:id/aceptar', auth('tecnico'), (req, res) => {
  const r = aceptar(+req.params.id, req.user);
  if (r !== 'ok') return res.status(409).json({ error: r === 'tomado' ? 'Otro técnico ya tomó este trabajo' : 'No disponible' });
  db.prepare('INSERT INTO eventos(trabajo_id,estado,lat,lng,user_id) VALUES(?,?,?,?,?)').run(req.params.id, 'aceptado', req.body.lat, req.body.lng, req.user.id);
  avisar('tomado', +req.params.id); res.json({ ok: true });
});
const FLUJO = { aceptado: 'en_camino', en_camino: 'en_sitio', en_sitio: 'terminado' };
app.post('/api/trabajos/:id/estado', auth('tecnico'), (req, res) => {
  const t = db.prepare('SELECT * FROM trabajos WHERE id=? AND tecnico_id=?').get(req.params.id, req.user.id);
  if (!t) return res.status(404).json({ error: 'No encontrado' });
  const nuevo = req.body.estado;
  if (FLUJO[t.estado] !== nuevo) return res.status(400).json({ error: `No se puede pasar de ${t.estado} a ${nuevo}` });
  if (nuevo === 'terminado' && (!t.firma || !db.prepare("SELECT 1 FROM fotos WHERE trabajo_id=? AND tipo='despues'").get(t.id)))
    return res.status(400).json({ error: 'Falta firma del cliente o foto de después' });
  db.prepare('UPDATE trabajos SET estado=? WHERE id=?').run(nuevo, t.id);
  db.prepare('INSERT INTO eventos(trabajo_id,estado,lat,lng,user_id) VALUES(?,?,?,?,?)').run(t.id, nuevo, req.body.lat, req.body.lng, req.user.id);
  avisar('estado', t.id); res.json({ ok: true });
});
const guardarImg = (dataUrl, nombre) => {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl || ''); if (!m) return null;
  const f = `${nombre}-${Date.now()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(__dirname, 'uploads', f), Buffer.from(m[2], 'base64')); return f;
};
app.post('/api/trabajos/:id/evidencia', auth('tecnico'), (req, res) => {
  const t = db.prepare('SELECT * FROM trabajos WHERE id=? AND tecnico_id=?').get(req.params.id, req.user.id);
  if (!t || !['en_sitio', 'en_camino', 'aceptado'].includes(t.estado)) return res.status(400).json({ error: 'No editable' });
  const b = req.body;
  if (b.checklist) db.prepare('UPDATE trabajos SET checklist=? WHERE id=?').run(JSON.stringify(b.checklist), t.id);
  if (b.lecturas) db.prepare('UPDATE trabajos SET lecturas=? WHERE id=?').run(JSON.stringify(b.lecturas), t.id);
  if (b.materiales !== undefined) db.prepare('UPDATE trabajos SET materiales=? WHERE id=?').run(b.materiales, t.id);
  if (b.comentarios !== undefined) db.prepare('UPDATE trabajos SET comentarios=? WHERE id=?').run(String(b.comentarios), t.id);
  if (b.firma) { const f = guardarImg(b.firma, `firma-${t.id}`); if (f) db.prepare('UPDATE trabajos SET firma=? WHERE id=?').run(f, t.id); }
  if (b.foto) { const f = guardarImg(b.foto, `${b.fotoTipo}-${t.id}`); if (f) db.prepare('INSERT INTO fotos(trabajo_id,tipo,archivo) VALUES(?,?,?)').run(t.id, b.fotoTipo === 'antes' ? 'antes' : 'despues', f); }
  avisar('evidencia', t.id); res.json({ ok: true });
});
app.post('/api/trabajos/:id/aprobar', auth('admin'), (req, res) => {
  const r = db.prepare("UPDATE trabajos SET estado='aprobado' WHERE id=? AND estado='terminado'").run(req.params.id);
  if (!r.changes) return res.status(400).json({ error: 'Solo se aprueban trabajos terminados' });
  db.prepare('INSERT INTO eventos(trabajo_id,estado,user_id) VALUES(?,?,?)').run(req.params.id, 'aprobado', req.user.id);
  avisar('estado', +req.params.id); res.json({ ok: true });
});
app.get('/api/pagos', auth('admin'), (req, res) => res.json(db.prepare(`SELECT u.id,u.nombre,
  SUM(CASE WHEN t.estado='aprobado' THEN t.pago ELSE 0 END) aprobado, SUM(CASE WHEN t.estado IN('aceptado','en_camino','en_sitio','terminado') THEN t.pago ELSE 0 END) pendiente,
  SUM(CASE WHEN t.estado='aprobado' THEN 1 ELSE 0 END) trabajos FROM users u LEFT JOIN trabajos t ON t.tecnico_id=u.id WHERE u.rol='tecnico' GROUP BY u.id`).all()));
app.get('/api/ganancias', auth('tecnico'), (req, res) => res.json(db.prepare(`SELECT
  COALESCE(SUM(CASE WHEN estado='aprobado' THEN pago END),0) aprobado, COALESCE(SUM(CASE WHEN estado IN('aceptado','en_camino','en_sitio','terminado') THEN pago END),0) pendiente,
  COUNT(CASE WHEN estado='aprobado' THEN 1 END) trabajos FROM trabajos WHERE tecnico_id=?`).get(req.user.id)));
// ---- Sistema de tickets Carrier ----
const push = require('./lib/push')(app, db, { auth });
C = require('./lib/carrier')(app, db, { auth, avisar, enviarA, push, dir: __dirname });

// ---- admin: TÉCNICOS (alta, edición, contraseña, inactivar, eliminar solo sin historial) ----
const pub = (u) => ({ id: u.id, usuario: u.usuario, nombre: u.nombre, telefono: u.telefono, email: u.email || '', especialidades: u.especialidades, zona: u.zona, activo: u.activo,
  demo: u.demo, pass_temporal: !!u.pass_temporal, creado: u.creado });
const USUARIO_RE = /^[a-z0-9._-]{3,30}$/, EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const espList = (e) => (Array.isArray(e) ? e : String(e || '').split(',')).map(x => String(x).trim()).filter(Boolean).join(',');
app.get('/api/tecnicos', auth('admin'), (req, res) => res.json(db.prepare("SELECT * FROM users WHERE rol='tecnico' ORDER BY activo DESC, nombre").all().map(u => ({ ...pub(u), resumen: C.ingresos(u.id).resumen }))));
app.get('/api/tecnicos/:id/resumen', auth('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND rol='tecnico'").get(req.params.id); if (!u) return res.status(404).json({ error: 'Técnico no encontrado' });
  res.json({ tecnico: pub(u), ...C.ingresos(u.id) });
});
app.post('/api/tecnicos', auth('admin'), (req, res) => {
  const b = req.body, usuario = String(b.usuario || '').trim().toLowerCase();
  if (!String(b.nombre || '').trim()) return res.status(400).json({ error: 'Falta el nombre completo' });
  if (!USUARIO_RE.test(usuario)) return res.status(400).json({ error: 'Usuario inválido: 3 a 30 letras minúsculas, números, punto, guion o guion bajo' });
  if (b.email && !EMAIL_RE.test(String(b.email).trim())) return res.status(400).json({ error: 'Correo electrónico inválido' });
  if (!pwValida(b.password)) return res.status(400).json({ error: 'La contraseña inicial debe tener al menos 8 caracteres' });
  if (String(b.password) !== String(b.confirmacion ?? '')) return res.status(400).json({ error: 'La confirmación de contraseña no coincide' });
  try {
    const r = db.prepare("INSERT INTO users(usuario,pass,rol,nombre,telefono,email,especialidades,zona,activo,pass_temporal,creado) VALUES(?,?,'tecnico',?,?,?,?,?,?,?,?)")
      .run(usuario, bcrypt.hashSync(String(b.password).trim(), 10), String(b.nombre).trim(), String(b.telefono || '').trim(), String(b.email || '').trim(), espList(b.especialidades), b.zona || '',
        b.activo === false || b.activo === 0 ? 0 : 1, b.cambio_obligatorio ? 1 : 0, new Date().toISOString());
    C.audit(req.user, 'usuario', r.lastInsertRowid, 'alta_tecnico', { usuario, nombre: b.nombre, activo: b.activo !== false });
    res.json({ id: r.lastInsertRowid });
  } catch (e) { res.status(400).json({ error: 'Ese usuario ya existe' }); }
});
app.put('/api/tecnicos/:id', auth('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND rol='tecnico'").get(req.params.id); if (!u) return res.status(404).json({ error: 'Técnico no encontrado' });
  const b = req.body, n = { nombre: b.nombre ?? u.nombre, telefono: b.telefono ?? u.telefono, email: b.email ?? u.email, zona: b.zona ?? u.zona,
    especialidades: b.especialidades !== undefined ? espList(b.especialidades) : u.especialidades, usuario: b.usuario !== undefined ? String(b.usuario).trim().toLowerCase() : u.usuario };
  if (!String(n.nombre).trim()) return res.status(400).json({ error: 'Falta el nombre' });
  if (!USUARIO_RE.test(n.usuario)) return res.status(400).json({ error: 'Usuario inválido' });
  if (n.email && !EMAIL_RE.test(String(n.email).trim())) return res.status(400).json({ error: 'Correo electrónico inválido' });
  try { db.prepare('UPDATE users SET nombre=?, telefono=?, email=?, zona=?, especialidades=?, usuario=? WHERE id=?').run(String(n.nombre).trim(), n.telefono || '', String(n.email || '').trim(), n.zona || '', n.especialidades || '', n.usuario, u.id); }
  catch (e) { return res.status(400).json({ error: 'Ese usuario ya existe' }); }
  C.audit(req.user, 'usuario', u.id, 'editar_tecnico', Object.fromEntries(Object.keys(n).filter(k => String(n[k] ?? '') !== String(u[k] ?? '')).map(k => [k, { antes: u[k], despues: n[k] }])));
  res.json({ ok: true });
});
app.patch('/api/tecnicos/:id', auth('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND rol='tecnico'").get(req.params.id); if (!u) return res.status(404).json({ error: 'Técnico no encontrado' });
  db.prepare("UPDATE users SET activo=? WHERE id=? AND rol='tecnico'").run(req.body.activo ? 1 : 0, u.id);
  if (!req.body.activo) db.prepare('DELETE FROM sesiones WHERE user_id=?').run(u.id);
  C.audit(req.user, 'usuario', u.id, req.body.activo ? 'reactivar_tecnico' : 'inactivar_tecnico', u.nombre);
  res.json({ ok: true });
});
app.post('/api/tecnicos/:id/password', auth('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND rol='tecnico'").get(req.params.id); if (!u) return res.status(404).json({ error: 'Técnico no encontrado' });
  if (!pwValida(req.body.password)) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  if (String(req.body.password) !== String(req.body.confirmacion ?? '')) return res.status(400).json({ error: 'La confirmación de contraseña no coincide' });
  db.prepare('UPDATE users SET pass=?, pass_temporal=1 WHERE id=?').run(bcrypt.hashSync(String(req.body.password).trim(), 10), u.id);
  db.prepare('DELETE FROM sesiones WHERE user_id=?').run(u.id);
  C.audit(req.user, 'usuario', u.id, 'restablecer_password', 'Contraseña temporal asignada por el administrador (el técnico debe cambiarla al entrar)');
  res.json({ ok: true });
});
app.delete('/api/tecnicos/:id', auth('admin'), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND rol='tecnico'").get(req.params.id); if (!u) return res.status(404).json({ error: 'Técnico no encontrado' });
  const id = u.id, like = `%,${id},%`;
  const hist = db.prepare('SELECT COUNT(*) n FROM tickets WHERE tecnico_id=? OR apoyo LIKE ?').get(id, like).n + db.prepare('SELECT COUNT(*) n FROM ticket_pagos WHERE user_id=?').get(id).n
    + db.prepare('SELECT COUNT(*) n FROM ticket_estados WHERE user_id=?').get(id).n + db.prepare('SELECT COUNT(*) n FROM ticket_fotos WHERE user_id=?').get(id).n
    + db.prepare('SELECT COUNT(*) n FROM trabajos WHERE tecnico_id=?').get(id).n + db.prepare('SELECT COUNT(*) n FROM eventos WHERE user_id=?').get(id).n;
  if (hist) return res.status(409).json({ error: 'No se puede eliminar: el técnico tiene historial (tickets, pagos, fotos o firmas). Inactívalo para conservar su historial.' });
  db.transaction(() => { db.prepare('DELETE FROM sesiones WHERE user_id=?').run(id); db.prepare('DELETE FROM users WHERE id=?').run(id); C.audit(req.user, 'usuario', id, 'eliminar_tecnico', { usuario: u.usuario, nombre: u.nombre }); })();
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Clima 3 Tec en http://localhost:' + PORT));
