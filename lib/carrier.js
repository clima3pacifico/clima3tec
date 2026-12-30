// Clima 3 Tec · Sistema de tickets de servicio Carrier (Centro de Servicio Autorizado Carrier)
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { generarPDF, generarQuincenalPDF } = require('./pdf');

const TIPOS_PROY = {
  instalacion: 'Instalación básica de equipo de aire acondicionado',
  garantia: 'Validación de garantía',
  preventivo: 'Mantenimiento preventivo',
};
const TIPOS_SERV = { evaluacion: 'Evaluación', instalacion: 'Instalación', correctivo: 'Correctivo / Reparación', garantia: 'Garantía', preventivo: 'Mantenimiento preventivo', otro: 'Otro' };
const ESTADOS = {
  nuevo: 'Nuevo', asignado: 'Asignado', aceptado: 'Aceptado por técnico', traslado: 'En traslado', en_sitio: 'En sitio',
  ejecucion: 'En ejecución', suspendido: 'Suspendido', pend_autorizacion: 'Pendiente de autorización', terminado: 'Terminado',
  revision: 'En revisión administrativa', cerrado: 'Cerrado', publicado: 'Publicado en bolsa', cancelado: 'Cancelado', rechazado: 'Rechazado por técnico',
};
// Tipo de equipo (lo que se atiende). Independiente del tipo de trabajo (catálogo TIPOS_PROY).
const TIPOS_EQUIPO = { minisplit: 'Minisplit', central: 'Central / ductos', paquete: 'Paquete', chiller: 'Chiller', refrigeracion: 'Refrigeración', otro: 'Otro' };
const CONCL = ['terminado', 'revision', 'cerrado'];
// Clasificación para pagos y reportes: concluido / suspendido / pendiente / publicado / cancelado
const clase = (t) => t.estado === 'cancelado' ? 'cancelado' : t.estado === 'publicado' ? 'publicado'
  : (t.estado === 'suspendido' || (t.resultado === 'suspendido' && CONCL.includes(t.estado))) ? 'suspendido' : CONCL.includes(t.estado) ? 'concluido' : 'pendiente';
const fechaConcl = (t) => t.fin_ts || t.cerrado_ts || null;
// Día calendario en hora de Hermosillo (UTC-7 fijo, Sonora no usa horario de verano)
const diaLocal = (iso) => { if (!iso) return null; if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso); return isNaN(d) ? null : new Date(d.getTime() - 7 * 36e5).toISOString().slice(0, 10); };
const pad2 = (n) => String(n).padStart(2, '0');
const rangoPeriodo = (p) => { const m = /^(\d{4})-(\d{2})-([12])$/.exec(p || ''); if (!m) return null; const a = +m[1], mes = +m[2];
  const ult = new Date(Date.UTC(a, mes, 0)).getUTCDate();
  return m[3] === '1' ? { periodo: p, desde: `${a}-${pad2(mes)}-01`, hasta: `${a}-${pad2(mes)}-15` } : { periodo: p, desde: `${a}-${pad2(mes)}-16`, hasta: `${a}-${pad2(mes)}-${ult}` }; };
const periodoDe = (dia) => `${dia.slice(0, 7)}-${+dia.slice(8, 10) <= 15 ? 1 : 2}`;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombrePeriodo = (r) => { const [a, m, d1] = r.desde.split('-'); return `${+d1 === 1 ? 'Primera' : 'Segunda'} quincena de ${MESES[+m - 1]} ${a} (${d1} al ${r.hasta.slice(8)})`; };
const money = (n) => '$' + (+n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MXN';
const CHECK_ESTADOS = { pendiente: 'Pendiente', realizado: 'Realizado', pospuesto: 'Pospuesto', atencion: 'Requiere atención' };
const ETAPAS = { antes: 'Antes del servicio', durante: 'Durante el servicio', despues: 'Después del servicio' };

const PLANTILLAS = {
  instalacion: ['Verificar ubicación y condiciones del área de instalación.', 'Verificar modelo y números de serie del equipo. (De evaporadora y condensadora)',
    'Verificar condiciones eléctricas. (tierra física)', 'Verificar capacidad y características de alimentación eléctrica. (voltaje)',
    'Revisar instalación de unidad interior y exterior.', 'Verificar soportes y anclajes.', 'Verificar aislamiento de tuberías.',
    'Revisar instalación de drenaje de condensados.', 'Verificar conexiones eléctricas.', 'Realizar vacío al sistema, cuando corresponda.',
    'Realizar arranque del equipo.', 'Verificar parámetros de operación.', 'Comprobar funcionamiento en modo frío.',
    'Comprobar funcionamiento en modo calor cuando aplique.', 'Revisar ausencia de ruidos y vibraciones anormales.', 'Entregar recomendaciones de uso al cliente.'],
  garantia: ['Verificar modelo del equipo.', 'Verificar números de serie del equipo. (De evaporadora y condensadora)', 'Revisar fecha y comprobante de compra.',
    'Revisar condiciones generales del equipo.', 'Verificar condiciones de instalación.', 'Inspeccionar conexiones eléctricas.', 'Revisar filtros y serpentines.',
    'Verificar drenaje.', 'Identificar posibles daños físicos.', 'Realizar pruebas de funcionamiento.', 'Registrar códigos de error, si existen.',
    'Identificar posibles causas de falla.', 'Documentar hallazgos técnicos.', 'Registrar evidencia fotográfica.', 'Emitir diagnóstico técnico.',
    'Registrar si procede o no procede la solicitud de garantía, sujeto a las políticas y autorización correspondientes.'],
  preventivo: ['Inspección general del equipo.', 'Limpieza de filtros.', 'Limpieza de serpentines.', 'Revisión de turbinas y ventiladores.',
    'Limpieza de charola de condensados.', 'Limpieza de líneas de drenaje.', 'Revisión de conexiones eléctricas.', 'Ajuste de conexiones, cuando corresponda.',
    'Revisión de aislamiento térmico.', 'Inspección de soportes y anclajes.', 'Revisión de condiciones del compresor.',
    'Verificación de presiones de operación, cuando aplique.', 'Medición de temperaturas.', 'Medición de voltaje.', 'Medición de amperaje.',
    'Prueba de funcionamiento.', 'Limpieza del área de trabajo.', 'Recomendaciones al cliente.'],
};
const PARAMS_DEF = [['Temperatura de suministro', '°C'], ['Temperatura de retorno', '°C'], ['Temperatura ambiente', '°C'], ['Voltaje', 'V'], ['Amperaje', 'A'],
  ['Presión de succión', 'psi'], ['Presión de descarga', 'psi'], ['Condiciones de operación', ''], ['Observaciones técnicas', '']];

// Campos del ticket (sección 4) y del reporte (sección 5)
const CAMPOS_ADMIN = ['fecha_programada', 'cliente_nombre', 'contacto', 'telefono', 'email', 'direccion', 'ciudad', 'estado_geo', 'cp', 'tienda', 'modelo', 'serie',
  'modelo_cond', 'serie_cond', 'fecha_compra', 'folio_factura', 'centro_servicio', 'tipo_proyecto', 'tipo_servicio', 'tipo_servicio_otro', 'tecnico_id', 'apoyo',
  'obs_iniciales', 'cliente_carrier', 'pago_tecnico', 'tipo_equipo', 'urgencia', 'destino', 'destino_valor', 'indicaciones', 'recibo_carrier', 'identificador'];
// Campos administrativos que NO forman parte del reporte firmado (editarlos no crea nueva versión ni invalida la firma)
const NO_REPORTE = ['tecnico_id', 'apoyo', 'fecha_programada', 'obs_iniciales', 'cliente_carrier', 'contacto', 'telefono', 'email', 'pago_tecnico', 'tipo_equipo', 'urgencia',
  'destino', 'destino_valor', 'indicaciones', 'recibo_carrier', 'identificador'];
const CAMPOS_REPORTE = ['tipo_servicio', 'tipo_servicio_otro', 'descripcion', 'estado_equipo', 'recomendaciones', 'resultado', 'anexos', 'comentarios_cliente',
  'parametros', 'materiales', 'comentarios'];

module.exports = function carrier(app, db, { auth, avisar, enviarA, push, dir }) {
  const UP = path.join(dir, 'uploads'); fs.mkdirSync(path.join(UP, 'pdf'), { recursive: true }); fs.mkdirSync(path.join(UP, 'tickets'), { recursive: true });
  db.exec(`
  CREATE TABLE IF NOT EXISTS clientes(id INTEGER PRIMARY KEY, nombre TEXT, contacto TEXT, telefono TEXT, email TEXT, direccion TEXT, ciudad TEXT,
    estado_geo TEXT, cp TEXT, creado TEXT);
  CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, folio TEXT UNIQUE, creado TEXT, creado_por INTEGER, fecha_programada TEXT,
    cliente_id INTEGER, cliente_nombre TEXT, contacto TEXT, telefono TEXT, email TEXT, direccion TEXT, ciudad TEXT, estado_geo TEXT, cp TEXT, tienda TEXT,
    modelo TEXT, serie TEXT, modelo_cond TEXT, serie_cond TEXT, fecha_compra TEXT, folio_factura TEXT, centro_servicio TEXT DEFAULT 'Clima 3',
    tipo_proyecto TEXT, tipo_servicio TEXT, tipo_servicio_otro TEXT, tecnico_id INTEGER, apoyo TEXT DEFAULT '', obs_iniciales TEXT,
    cliente_carrier INTEGER DEFAULT 1, estado TEXT DEFAULT 'nuevo', llegada_ts TEXT, llegada_lat REAL, llegada_lng REAL, inicio_ts TEXT, fin_ts TEXT, cerrado_ts TEXT,
    descripcion TEXT, estado_equipo TEXT, recomendaciones TEXT, resultado TEXT, anexos TEXT, comentarios_cliente TEXT, parametros TEXT DEFAULT '{}',
    materiales TEXT, comentarios TEXT, firma_tecnico TEXT, firma_tecnico_ts TEXT, firma_cliente TEXT, cliente_firma_nombre TEXT, cliente_firma_cargo TEXT,
    cliente_firma_ts TEXT, firma_hash TEXT, firma_version INTEGER, version INTEGER DEFAULT 1, demo INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS ticket_checklist(id INTEGER PRIMARY KEY, ticket_id INTEGER, orden INTEGER, actividad TEXT, estado TEXT DEFAULT 'pendiente',
    observacion TEXT DEFAULT '', ts TEXT);
  CREATE TABLE IF NOT EXISTS checklist_plantillas(id INTEGER PRIMARY KEY, tipo_proyecto TEXT, orden INTEGER, actividad TEXT);
  CREATE TABLE IF NOT EXISTS parametros_def(id INTEGER PRIMARY KEY, nombre TEXT, unidad TEXT, orden INTEGER);
  CREATE TABLE IF NOT EXISTS ticket_fotos(id INTEGER PRIMARY KEY, ticket_id INTEGER, etapa TEXT, archivo TEXT, descripcion TEXT, ts_captura TEXT, ts_carga TEXT,
    user_id INTEGER, cid TEXT UNIQUE);
  CREATE TABLE IF NOT EXISTS ticket_estados(id INTEGER PRIMARY KEY, ticket_id INTEGER, estado TEXT, ts TEXT, user_id INTEGER, nota TEXT, lat REAL, lng REAL);
  CREATE TABLE IF NOT EXISTS reporte_versiones(id INTEGER PRIMARY KEY, ticket_id INTEGER, version INTEGER, hash TEXT, motivo TEXT, ts TEXT, user_id INTEGER, pdf TEXT);
  CREATE TABLE IF NOT EXISTS auditoria(id INTEGER PRIMARY KEY, ts TEXT, user_id INTEGER, entidad TEXT, entidad_id INTEGER, accion TEXT, detalle TEXT);
  CREATE TABLE IF NOT EXISTS config(clave TEXT PRIMARY KEY, valor TEXT);
  CREATE INDEX IF NOT EXISTS ix_t_serie ON tickets(serie); CREATE INDEX IF NOT EXISTS ix_t_tec ON tickets(tecnico_id);`);
  // ---- migraciones aditivas (nunca borran ni reemplazan datos) ----
  const addCol = (tab, col, def) => { if (!db.prepare(`PRAGMA table_info(${tab})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${tab} ADD COLUMN ${col} ${def}`); };
  addCol('tickets', 'pago_tecnico', 'REAL'); addCol('tickets', 'recibo_carrier', 'TEXT'); addCol('tickets', 'tipo_equipo', 'TEXT'); addCol('tickets', 'urgencia', "TEXT DEFAULT 'normal'");
  addCol('tickets', 'destino', "TEXT DEFAULT ''"); addCol('tickets', 'destino_valor', "TEXT DEFAULT ''"); addCol('tickets', 'indicaciones', 'TEXT'); addCol('tickets', 'archivado', 'INTEGER DEFAULT 0');
  addCol('tickets', 'archivado_motivo', 'TEXT'); addCol('tickets', 'actualizado', 'TEXT');
  addCol('tickets', 'identificador', 'TEXT'); // TICKET capturado por el administrador
  addCol('ticket_fotos', 'archivada', 'INTEGER DEFAULT 0'); addCol('ticket_checklist', 'archivado', 'INTEGER DEFAULT 0');
  db.exec(`
  CREATE TABLE IF NOT EXISTS ticket_pagos(id INTEGER PRIMARY KEY, ticket_id INTEGER, user_id INTEGER, monto REAL DEFAULT 0, rol TEXT, ts TEXT, UNIQUE(ticket_id, user_id));
  CREATE TABLE IF NOT EXISTS notificaciones(id INTEGER PRIMARY KEY, user_id INTEGER, tipo TEXT, titulo TEXT, cuerpo TEXT, ticket_id INTEGER, ts TEXT, leida INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ix_notif_u ON notificaciones(user_id, leida);
  CREATE TABLE IF NOT EXISTS quincenas(id INTEGER PRIMARY KEY, periodo TEXT UNIQUE, desde TEXT, hasta TEXT, ts TEXT, pdf TEXT, resumen TEXT);`);

  const ahora = () => new Date().toISOString();
  const audit = (u, entidad, id, accion, detalle) => {
    const ts = ahora(); db.prepare('INSERT INTO auditoria(ts,user_id,entidad,entidad_id,accion,detalle) VALUES(?,?,?,?,?,?)')
      .run(ts, u ? u.id : null, entidad, id, accion, typeof detalle === 'string' ? detalle : JSON.stringify(detalle ?? ''));
    if (entidad === 'ticket' && id) db.prepare('UPDATE tickets SET actualizado=? WHERE id=?').run(ts, id); // fecha y hora de cada actualización
  };
  const cfg = (k, d) => (db.prepare('SELECT valor FROM config WHERE clave=?').get(k) || {}).valor ?? d;
  const setCfg = (k, v) => db.prepare('INSERT INTO config VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(k, v);

  // ---- seed de catálogos ----
  if (!db.prepare('SELECT 1 FROM checklist_plantillas').get()) {
    const ins = db.prepare('INSERT INTO checklist_plantillas(tipo_proyecto,orden,actividad) VALUES(?,?,?)');
    for (const [tp, acts] of Object.entries(PLANTILLAS)) acts.forEach((a, i) => ins.run(tp, i + 1, a));
  }
  if (!db.prepare('SELECT 1 FROM parametros_def').get()) {
    const ins = db.prepare('INSERT INTO parametros_def(nombre,unidad,orden) VALUES(?,?,?)'); PARAMS_DEF.forEach(([n, u], i) => ins.run(n, u, i + 1));
  }
  if (!cfg('color_primario')) { setCfg('color_primario', '#0b2545'); setCfg('color_secundario', '#13a89e'); }

  // ---- helpers ----
  const cargarChecklist = (tid, tipo) => {
    // el checklist anterior se archiva (no se borra) para conservar el historial
    db.prepare('UPDATE ticket_checklist SET archivado=1 WHERE ticket_id=? AND COALESCE(archivado,0)=0').run(tid);
    const ins = db.prepare('INSERT INTO ticket_checklist(ticket_id,orden,actividad) VALUES(?,?,?)');
    db.prepare('SELECT * FROM checklist_plantillas WHERE tipo_proyecto=? ORDER BY orden,id').all(tipo).forEach(p => ins.run(tid, p.orden, p.actividad));
  };
  const historial = (tid, estado, u, nota, lat, lng) => db.prepare('INSERT INTO ticket_estados(ticket_id,estado,ts,user_id,nota,lat,lng) VALUES(?,?,?,?,?,?,?)')
    .run(tid, estado, ahora(), u ? u.id : null, nota || '', lat ?? null, lng ?? null);
  const apoyoIds = (t) => String(t.apoyo || '').split(',').filter(Boolean).map(Number);
  const puedeVer = (t, u) => u.rol === 'admin' || t.tecnico_id === u.id || apoyoIds(t).includes(u.id);
  const getT = (id) => db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
  const nombreU = (id) => (db.prepare('SELECT nombre FROM users WHERE id=?').get(id) || {}).nombre || '';
  // Identificador visible: solo el que capturo el administrador. El folio interno C3-AAAA-NNNNN nunca se muestra.
  const folioVisible = (t) => String((t && t.identificador) ?? '').trim();
  const conFolioVisible = (t) => t ? { ...t, folio: folioVisible(t) } : t;
  const patronInterno = /C3-\d{4}-\d{5}/g;
  // Textos guardados antes del cambio (auditoría): el código interno se cambia por el identificador capturado (o se quita si no hay)
  const limpiarInterno = (txt, tk) => { const v = tk ? folioVisible(tk) : ''; return String(txt ?? '').replace(/"folio":"C3-\d{4}-\d{5}"/g, '"folio":' + JSON.stringify(v)).replace(patronInterno, v); };
  const completo = (t) => {
    if (!t) return t;
    const r = { ...t, parametros: JSON.parse(t.parametros || '{}'), apoyo_ids: apoyoIds(t) };
    r.tecnico = nombreU(t.tecnico_id); r.apoyo_nombres = r.apoyo_ids.map(nombreU);
    r.checklist = db.prepare('SELECT * FROM ticket_checklist WHERE ticket_id=? AND COALESCE(archivado,0)=0 ORDER BY orden,id').all(t.id);
    r.fotos = db.prepare('SELECT * FROM ticket_fotos WHERE ticket_id=? AND COALESCE(archivada,0)=0 ORDER BY id').all(t.id);
    r.historial = db.prepare('SELECT e.*, u.nombre usuario FROM ticket_estados e LEFT JOIN users u ON u.id=e.user_id WHERE ticket_id=? ORDER BY e.id').all(t.id);
    r.versiones = db.prepare('SELECT v.*, u.nombre usuario FROM reporte_versiones v LEFT JOIN users u ON u.id=v.user_id WHERE ticket_id=? ORDER BY v.id').all(t.id);
    r.firma_vigente = !!(t.firma_hash && t.firma_version === t.version && hashReporte(r) === t.firma_hash);
    r.estado_txt = ESTADOS[t.estado]; r.tipo_proyecto_txt = TIPOS_PROY[t.tipo_proyecto]; r.tipo_servicio_txt = TIPOS_SERV[t.tipo_servicio];
    r.tipo_equipo_txt = TIPOS_EQUIPO[t.tipo_equipo] || t.tipo_equipo || ''; r.clase = clase(t); r.fecha_conclusion = fechaConcl(t);
    return r;
  };
  // Hash del contenido del reporte (lo que el cliente autoriza)
  function hashReporte(r) {
    const c = {
      folio: r.folio, cliente: [r.cliente_nombre, r.direccion, r.ciudad, r.estado_geo, r.cp, r.tienda], equipo: [r.modelo, r.serie, r.modelo_cond, r.serie_cond, r.fecha_compra, r.folio_factura],
      tipo: [r.tipo_proyecto, r.tipo_servicio, r.tipo_servicio_otro], rep: CAMPOS_REPORTE.map(k => k === 'parametros' ? r.parametros : r[k] || ''),
      chk: (r.checklist || []).map(x => [x.actividad, x.estado, x.observacion || '']), fotos: (r.fotos || []).map(f => [f.id, f.etapa, f.descripcion || '']),
      firma: [r.cliente_firma_nombre, r.cliente_firma_cargo, r.cliente_firma_ts], img: r.firma_cliente ? sha(fs.existsSync(path.join(UP, r.firma_cliente)) ? fs.readFileSync(path.join(UP, r.firma_cliente)) : '') : '',
    };
    return sha(JSON.stringify(c));
  }
  const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
  // Cada modificación del reporte después de la firma genera una nueva versión y queda registrada
  const tocar = (t, u, motivo) => {
    if (u.rol !== 'admin' && t.estado === 'revision') { const e = new Error('El servicio está en revisión administrativa; solo la oficina puede modificarlo o devolverlo'); e.code = 423; throw e; }
    if (t.estado === 'cerrado') { const e = new Error('Ticket cerrado: el documento está protegido y no admite cambios'); e.code = 423; throw e; }
    if (t.firma_hash && t.version === t.firma_version) {
      db.prepare('UPDATE tickets SET version=version+1 WHERE id=?').run(t.id);
      db.prepare('INSERT INTO reporte_versiones(ticket_id,version,hash,motivo,ts,user_id) VALUES(?,?,?,?,?,?)').run(t.id, t.version + 1, null, 'Modificación posterior a la firma del cliente: ' + motivo, ahora(), u.id);
      audit(u, 'ticket', t.id, 'modificacion_post_firma', { version: t.version + 1, motivo });
      t.version++;
    }
  };
  const guardarImg = (dataUrl, nombre) => {
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl || ''); if (!m) return null;
    const f = `${nombre}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
    fs.writeFileSync(path.join(UP, 'tickets', f), Buffer.from(m[2], 'base64')); return 'tickets/' + f;
  };
  const err = (res, e) => res.status(e.code && e.code >= 400 ? e.code : 400).json({ error: e.message });
  const conT = (req, res) => {
    const t = getT(req.params.id);
    if (!t || !puedeVer(t, req.user)) { res.status(404).json({ error: 'Ticket no encontrado' }); return null; }
    return t;
  };
  const notificar = (t, tipo) => avisar(tipo, t.id, [t.tecnico_id, ...apoyoIds(t)]);
  const participantes = (t) => [t.tecnico_id, ...apoyoIds(t)].filter(Boolean);
  const tecActivo = (id) => !!db.prepare("SELECT 1 FROM users WHERE id=? AND rol='tecnico' AND activo=1").get(id);
  const admins = () => db.prepare("SELECT id FROM users WHERE rol='admin' AND activo=1").all().map(x => x.id);
  const tecnicosActivos = () => db.prepare("SELECT * FROM users WHERE rol='tecnico' AND activo=1").all();
  // ---- pagos por ticket y técnico (un solo importe por ticket y técnico: UNIQUE(ticket_id,user_id)) ----
  const pagoDe = (tid, uid) => { const r = db.prepare('SELECT monto FROM ticket_pagos WHERE ticket_id=? AND user_id=?').get(tid, uid); return r ? exacto(r.monto) : null; };
  const pagosDe = (tid) => db.prepare('SELECT p.user_id, p.monto, p.rol, u.nombre FROM ticket_pagos p LEFT JOIN users u ON u.id=p.user_id WHERE p.ticket_id=? ORDER BY p.rol DESC, p.id').all(tid).map(p => ({ ...p, monto: exacto(p.monto) }));
  const setPago = (tid, uid, monto, rol) => db.prepare(`INSERT INTO ticket_pagos(ticket_id,user_id,monto,rol,ts) VALUES(?,?,?,?,?)
    ON CONFLICT(ticket_id,user_id) DO UPDATE SET monto=excluded.monto, rol=excluded.rol, ts=CASE WHEN ticket_pagos.monto=excluded.monto THEN ticket_pagos.ts ELSE excluded.ts END`).run(tid, uid, monto, rol, ahora());
  // Importe exacto al centavo: se interpreta el texto capturado digito por digito.
  const aCentavos = (x) => {
    if (x === '' || x === null || x === undefined) return null;
    if (typeof x === 'number') { if (!isFinite(x) || x < 0) throw new Error('Importe inválido (usa pesos, sin signos)'); x = x.toFixed(6).replace(/\.?0+$/, ''); }
    let s = String(x).trim().replace(/^(MXN|\$)\s*/i, '').replace(/\s*(MXN|\$)$/i, '').replace(/[\s\u00a0]/g, '');
    if (s.includes(',') && s.includes('.')) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (s.includes(',')) {
      const partes = s.split(',');
      s = (partes.length > 2 || (partes.length === 2 && partes[1].length === 3 && partes[0].length <= 3 && partes[0] !== '0')) ? partes.join('') : partes.join('.');
    } else if ((s.match(/\./g) || []).length > 1) {
      const partes = s.split('.'); const ult = partes.pop();
      s = ult.length === 3 ? partes.join('') + ult : partes.join('') + '.' + ult;
    }
    const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (!m[1] && !m[2])) throw new Error('Importe inválido (usa pesos, sin signos)');
    const frac = m[2] || '';
    let c = +(m[1] || '0') * 100 + +(frac + '00').slice(0, 2);
    if (frac.length > 2 && +frac[2] >= 5) c += 1;
    if (!Number.isSafeInteger(c)) throw new Error('Importe inválido (usa pesos, sin signos)');
    return c;
  };
  const deCentavos = (c) => c === null || c === undefined ? null : c / 100;
  const montoOk = (x) => deCentavos(aCentavos(x));
  const centavos = (n) => n === null || n === undefined || n === '' ? null : Math.round(+n * 100);
  const exacto = (n) => { const c = centavos(n); return c === null ? null : c / 100; };
  const sumaExacta = (l) => l.reduce((a, n) => a + (centavos(n) || 0), 0) / 100;
  const syncPagos = (tid, pagos) => {
    const t = getT(tid), part = participantes(t), p = pagos || {};
    for (const r of db.prepare('SELECT * FROM ticket_pagos WHERE ticket_id=?').all(tid)) if (!part.includes(r.user_id)) db.prepare('DELETE FROM ticket_pagos WHERE id=?').run(r.id);
    if (t.tecnico_id) setPago(tid, t.tecnico_id, montoOk(p[t.tecnico_id]) ?? (p[t.tecnico_id] === undefined ? (pagoDe(tid, t.tecnico_id) ?? t.pago_tecnico ?? 0) : 0), 'responsable');
    for (const a of apoyoIds(t)) if (a !== t.tecnico_id) setPago(tid, a, montoOk(p[a]) ?? (p[a] === undefined ? (pagoDe(tid, a) ?? 0) : 0), 'apoyo');
  };
  // ---- notificaciones (tabla + tiempo real por SSE + push del navegador) ----
  const notif = (uids, tipo, titulo, cuerpo, tid) => {
    const ins = db.prepare('INSERT INTO notificaciones(user_id,tipo,titulo,cuerpo,ticket_id,ts) VALUES(?,?,?,?,?,?)');
    for (const u of [...new Set((uids || []).filter(Boolean))]) {
      const id = ins.run(u, tipo, titulo, cuerpo, tid ?? null, ahora()).lastInsertRowid;
      try { enviarA(u, { tipo: 'notif', id: tid ?? null, notif: { id, tipo, titulo, cuerpo, ticket_id: tid ?? null } }); } catch (e) {}
      try { const rol = (db.prepare('SELECT rol FROM users WHERE id=?').get(u) || {}).rol;
        push && push(u, { titulo, cuerpo, ticket_id: tid ?? null, tipo, url: rol === 'admin' ? '/admin.html' + (tid ? '#tickets/' + tid : '') : tipo === 'publicado' ? '/tecnico.html#bolsa' : '/tecnico.html' + (tid ? '#t' + tid : '') }); } catch (e) {}
    }
  };
  const fechaTxt = (f) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(f || ''); return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ' ' + m[4] + ':' + m[5] : ''}` : (f || ''); };
  const tipoTxt = (t) => TIPOS_PROY[t.tipo_proyecto] || TIPOS_SERV[t.tipo_servicio] || '';
  const avisarAsignado = (t, uids) => { for (const u of uids) notif([u], 'asignado', 'Nuevo ticket asignado',
    `Ticket ${folioVisible(t)} · ${t.cliente_nombre} · ${tipoTxt(t)} · Fecha: ${fechaTxt(t.fecha_programada)} · Pago: ${money(pagoDe(t.id, u) ?? 0)}`, t.id); };
  const visibleBolsa = (t, u) => !t.destino || t.destino === 'todos' || (t.destino === 'especialidad' && String(u.especialidades || '').split(',').includes(t.destino_valor))
    || (t.destino === 'zona' && u.zona === t.destino_valor);
  const avisarPublicado = (t) => { const ids = tecnicosActivos().filter(u => visibleBolsa(t, u)).map(u => u.id);
    notif(ids, 'publicado', 'Nuevo trabajo publicado', `${folioVisible(t)} · ${t.cliente_nombre} · ${[TIPOS_EQUIPO[t.tipo_equipo], TIPOS_PROY[t.tipo_proyecto]].filter(Boolean).join(' · ')} · ${fechaTxt(t.fecha_programada)} · Pago ofrecido: ${money(t.pago_tecnico)}`, t.id);
    avisar('bolsa', t.id, tecnicosActivos().map(u => u.id)); };
  const upsertCliente = (b) => {
    let c = b.cliente_id && db.prepare('SELECT * FROM clientes WHERE id=?').get(b.cliente_id);
    if (!c && b.cliente_nombre) c = db.prepare('SELECT * FROM clientes WHERE lower(nombre)=lower(?)').get(String(b.cliente_nombre).trim());
    const d = ['contacto', 'telefono', 'email', 'direccion', 'ciudad', 'estado_geo', 'cp'];
    if (c) { db.prepare(`UPDATE clientes SET ${d.map(k => `${k}=COALESCE(NULLIF(?,''),${k})`).join(',')} WHERE id=?`).run(...d.map(k => b[k] || ''), c.id); return c.id; }
    return db.prepare(`INSERT INTO clientes(nombre,${d.join(',')},creado) VALUES(?,${d.map(() => '?').join(',')},?)`).run(String(b.cliente_nombre).trim(), ...d.map(k => b[k] || ''), ahora()).lastInsertRowid;
  };

  // ---- creación de tickets ----
  const REQ = { cliente_nombre: 'Nombre del cliente', telefono: 'Teléfono', direccion: 'Dirección del servicio', ciudad: 'Ciudad', fecha_programada: 'Fecha programada', tipo_proyecto: 'Tipo de proyecto', tipo_servicio: 'Tipo de servicio' };
  const crearTicket = db.transaction((b, u) => {
    const publicar = !!b.publicar;
    if (!b.tipo_servicio && TIPOS_PROY[b.tipo_proyecto]) b = { ...b, tipo_servicio: b.tipo_proyecto }; // en Publicar trabajo el tipo de servicio sale del tipo de trabajo
    for (const [k, n] of Object.entries(REQ)) if (!String(b[k] ?? '').trim()) throw new Error('Falta campo obligatorio: ' + n);
    if (!TIPOS_PROY[b.tipo_proyecto]) throw new Error('Tipo de proyecto inválido');
    if (!TIPOS_SERV[b.tipo_servicio]) throw new Error('Tipo de servicio inválido');
    if (b.tipo_servicio === 'otro' && !String(b.tipo_servicio_otro || '').trim()) throw new Error('Describe el tipo de servicio "Otro"');
    if (b.tipo_equipo && !TIPOS_EQUIPO[b.tipo_equipo]) throw new Error('Tipo de equipo inválido');
    const pago = montoOk(b.pago_tecnico);
    const cliente_id = upsertCliente(b), tec = !publicar && b.tecnico_id ? +b.tecnico_id : null;
    if (tec && !tecActivo(tec)) throw new Error('Técnico inválido o inactivo');
    const apoyo = publicar ? [] : (Array.isArray(b.apoyo) ? b.apoyo : String(b.apoyo || '').split(',')).map(Number).filter(x => x && x !== tec);
    for (const a of apoyo) if (!tecActivo(a)) throw new Error('Técnico de apoyo inválido o inactivo');
    const estado = publicar ? 'publicado' : tec ? 'asignado' : 'nuevo';
    const carrierFlag = b.cliente_carrier === undefined ? 1 : (b.cliente_carrier ? 1 : 0);
    const cols = ['creado', 'creado_por', 'fecha_programada', 'cliente_id', 'cliente_nombre', 'contacto', 'telefono', 'email', 'direccion', 'ciudad', 'estado_geo', 'cp', 'tienda',
      'modelo', 'serie', 'modelo_cond', 'serie_cond', 'fecha_compra', 'folio_factura', 'centro_servicio', 'tipo_proyecto', 'tipo_servicio', 'tipo_servicio_otro',
      'tecnico_id', 'apoyo', 'obs_iniciales', 'cliente_carrier', 'estado', 'demo', 'pago_tecnico', 'tipo_equipo', 'urgencia', 'destino', 'destino_valor', 'indicaciones'];
    const v = { ...b, creado: b.creado || ahora(), creado_por: u.id, cliente_id, tecnico_id: tec, apoyo: apoyo.length ? ',' + apoyo.join(',') + ',' : '', estado,
      cliente_carrier: carrierFlag, centro_servicio: b.centro_servicio || 'Clima 3', demo: b.demo ? 1 : 0, pago_tecnico: pago, urgencia: b.urgencia === 'urgente' ? 'urgente' : 'normal',
      destino: publicar ? (['todos', 'zona', 'especialidad'].includes(b.destino) ? b.destino : 'todos') : '', destino_valor: publicar ? String(b.destino_valor || '') : '', serie: String(b.serie || '').trim().toUpperCase(), serie_cond: String(b.serie_cond || '').trim().toUpperCase() };
    const id = db.prepare(`INSERT INTO tickets(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map(k => v[k] ?? null)).lastInsertRowid;
    const folio = `C3-${new Date(v.creado).getFullYear()}-${String(id).padStart(5, '0')}`;
    db.prepare('UPDATE tickets SET folio=? WHERE id=?').run(folio, id);
    if (b.identificador !== undefined) db.prepare('UPDATE tickets SET identificador=? WHERE id=?').run(String(b.identificador ?? '').trim() || null, id);
    cargarChecklist(id, b.tipo_proyecto);
    historial(id, 'nuevo', u, 'Ticket creado');
    if (publicar) historial(id, 'publicado', u, 'Publicado en la bolsa de trabajo' + (pago != null ? ' · pago ofrecido ' + money(pago) : ''));
    if (tec) historial(id, 'asignado', u, 'Asignado a ' + nombreU(tec));
    syncPagos(id, b.pagos);
    audit(u, 'ticket', id, publicar ? 'publicar' : 'crear', { folio: String(b.identificador ?? '').trim(), tipo_proyecto: b.tipo_proyecto, tipo_equipo: b.tipo_equipo || null, tecnico_id: tec, pagos: pagosDe(id).map(p => [p.nombre, p.monto]) });
    return id;
  });
  app.post('/api/tickets', auth('admin'), (req, res) => {
    try {
      const id = crearTicket(req.body, req.user); const t = getT(id); notificar(t, 'ticket_asignado');
      if (t.estado === 'publicado') avisarPublicado(t); else avisarAsignado(t, participantes(t));
      res.json({ id, folio: folioVisible(t) });
    } catch (e) { err(res, e); }
  });

  // ---- consulta ----
  const filtros = (q) => {
    const w = [], p = [];
    if (q.desde) { w.push('substr(t.creado,1,10)>=?'); p.push(q.desde); }
    if (q.hasta) { w.push('substr(t.creado,1,10)<=?'); p.push(q.hasta); }
    if (q.tecnico) { w.push("(t.tecnico_id=? OR t.apoyo LIKE ?)"); p.push(+q.tecnico, `%,${+q.tecnico},%`); }
    if (q.cliente) { w.push('(t.cliente_id=? OR lower(t.cliente_nombre) LIKE lower(?))'); p.push(+q.cliente || -1, `%${q.cliente}%`); }
    if (q.tipo_proyecto) { w.push('t.tipo_proyecto=?'); p.push(q.tipo_proyecto); }
    if (q.estado) { const es = String(q.estado).split(','); w.push(`t.estado IN (${es.map(() => '?').join(',')})`); p.push(...es); }
    if (q.q) { w.push('(t.identificador LIKE ? OR lower(t.cliente_nombre) LIKE lower(?) OR t.serie LIKE ? OR t.serie_cond LIKE ? OR t.recibo_carrier LIKE ?)'); p.push(...Array(5).fill(`%${q.q}%`)); }
    if (q.archivados === '1') w.push('COALESCE(t.archivado,0)=1'); else if (q.archivados !== 'todos' && q.__admin) w.push('COALESCE(t.archivado,0)=0');
    return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', p };
  };
  const RESUMEN = `SELECT t.id,t.folio,t.identificador,t.creado,t.fecha_programada,t.cliente_id,t.cliente_nombre,t.direccion,t.ciudad,t.estado_geo,t.modelo,t.serie,t.tipo_proyecto,
    t.tipo_servicio,t.tipo_servicio_otro,t.tecnico_id,t.apoyo,t.estado,t.cliente_carrier,t.llegada_ts,t.fin_ts,t.cerrado_ts,t.version,u.nombre tecnico,
    t.resultado,t.recibo_carrier,t.tipo_equipo,t.pago_tecnico,t.urgencia,t.obs_iniciales,t.indicaciones,t.archivado,t.actualizado,
    (SELECT COALESCE(SUM(monto),0) FROM ticket_pagos p WHERE p.ticket_id=t.id) pago_total,
    (SELECT COUNT(*) FROM ticket_checklist c WHERE c.ticket_id=t.id AND COALESCE(c.archivado,0)=0) chk_total, (SELECT COUNT(*) FROM ticket_checklist c WHERE c.ticket_id=t.id AND COALESCE(c.archivado,0)=0 AND c.estado!='pendiente') chk_hechas,
    (SELECT COUNT(*) FROM ticket_fotos f WHERE f.ticket_id=t.id AND COALESCE(f.archivada,0)=0) fotos FROM tickets t LEFT JOIN users u ON u.id=t.tecnico_id`;
  app.get('/api/tickets', auth(), (req, res) => {
    const admin = req.user.rol === 'admin';
    const f = filtros(admin ? { ...req.query, __admin: 1 } : { estado: req.query.estado });
    let sql = `${RESUMEN} ${f.where}`;
    if (!admin) { sql += (f.where ? ' AND' : ' WHERE') + ' (t.tecnico_id=? OR t.apoyo LIKE ?)'; f.p.push(req.user.id, `%,${req.user.id},%`); }
    res.json(db.prepare(sql + ' ORDER BY t.fecha_programada DESC, t.id DESC').all(...f.p).map(t => {
      const r = { ...conFolioVisible(t), estado_txt: ESTADOS[t.estado], tipo_proyecto_txt: TIPOS_PROY[t.tipo_proyecto], tipo_equipo_txt: TIPOS_EQUIPO[t.tipo_equipo] || '', clase: clase(t), fecha_conclusion: fechaConcl(t), pago_total: exacto(t.pago_total), pago_tecnico: exacto(t.pago_tecnico) };
      if (!admin) { r.mi_pago = pagoDe(t.id, req.user.id) ?? (t.tecnico_id === req.user.id ? exacto(t.pago_tecnico) : null); delete r.pago_total; delete r.pago_tecnico; delete r.recibo_carrier; }
      return r;
    }));
  });
  app.get('/api/tickets/:id', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const r = completo(t);
    r.folio = folioVisible(t); r.pago_tecnico = exacto(t.pago_tecnico);
    if (req.user.rol === 'admin') {
      r.auditoria = db.prepare("SELECT a.*, u.nombre usuario FROM auditoria a LEFT JOIN users u ON u.id=a.user_id WHERE entidad='ticket' AND entidad_id=? ORDER BY a.id DESC").all(t.id).map(a => ({ ...a, detalle: limpiarInterno(a.detalle, t) }));
      r.pagos = pagosDe(t.id); r.fotos_archivadas = db.prepare('SELECT * FROM ticket_fotos WHERE ticket_id=? AND COALESCE(archivada,0)=1 ORDER BY id').all(t.id);
    } else { r.mi_pago = pagoDe(t.id, req.user.id) ?? (t.tecnico_id === req.user.id ? exacto(t.pago_tecnico) : null); delete r.pago_tecnico; delete r.recibo_carrier; }
    res.json(r);
  });

  // ---- edición ----
  app.patch('/api/tickets/:id', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    try {
      const b = req.body, admin = req.user.rol === 'admin';
      const permitidos = admin ? [...new Set([...CAMPOS_ADMIN, ...CAMPOS_REPORTE])] : CAMPOS_REPORTE;
      const cambios = {};
      for (const k of permitidos) if (b[k] !== undefined) {
        let v = b[k];
        if (k === 'parametros') v = JSON.stringify(v || {});
        else if (k === 'apoyo') v = (Array.isArray(v) ? v : String(v).split(',')).map(Number).filter(Boolean); 
        else if (k === 'cliente_carrier') v = v ? 1 : 0;
        else if (k === 'tecnico_id') v = v ? +v : null;
        else if (k === 'serie' || k === 'serie_cond') v = String(v || '').trim().toUpperCase();
        else if (k === 'pago_tecnico') v = montoOk(v);
        else if (k === 'identificador') v = String(v ?? '').trim() || null;
        else v = v === null ? null : String(v);
        if (k === 'apoyo') v = v.length ? ',' + v.join(',') + ',' : '';
        if (k === 'resultado' && v && !['terminado', 'suspendido'].includes(v)) throw new Error('Resultado inválido');
        if (k === 'tipo_proyecto' && !TIPOS_PROY[v]) throw new Error('Tipo de proyecto inválido');
        if (k === 'tipo_servicio' && v && !TIPOS_SERV[v]) throw new Error('Tipo de servicio inválido');
        if (k === 'tipo_equipo' && v && !TIPOS_EQUIPO[v]) throw new Error('Tipo de equipo inválido');
        if (k === 'tecnico_id' && v && v !== t.tecnico_id && !tecActivo(v)) throw new Error('Técnico inválido o inactivo');
        if (k === 'apoyo') for (const a of String(v).split(',').filter(Boolean).map(Number)) if (!apoyoIds(t).includes(a) && !tecActivo(a)) throw new Error('Técnico de apoyo inválido o inactivo');
        if (String(t[k] ?? '') !== String(v ?? '')) cambios[k] = v;
      }
      const pagosAntes = JSON.stringify(pagosDe(t.id).map(p => [p.user_id, p.monto]));
      const quierePagos = admin && b.pagos && typeof b.pagos === 'object';
      if (quierePagos) for (const x of Object.values(b.pagos)) montoOk(x);
      if (!Object.keys(cambios).length && !quierePagos) return res.json({ ok: true, sin_cambios: true });
      const reporte = Object.keys(cambios).some(k => !NO_REPORTE.includes(k));
      const antesPart = participantes(t); let pagosDespues = pagosAntes;
      db.transaction(() => {
        if (reporte) tocar(t, req.user, Object.keys(cambios).join(', '));
        if (Object.keys(cambios).length) db.prepare(`UPDATE tickets SET ${Object.keys(cambios).map(k => k + '=?').join(',')} WHERE id=?`).run(...Object.values(cambios), t.id);
        if (cambios.tipo_proyecto) { cargarChecklist(t.id, cambios.tipo_proyecto); audit(req.user, 'ticket', t.id, 'cambio_checklist', `${t.tipo_proyecto} → ${cambios.tipo_proyecto}`); }
        if ('tecnico_id' in cambios && cambios.tecnico_id && ['nuevo', 'publicado'].includes(t.estado)) { db.prepare("UPDATE tickets SET estado='asignado' WHERE id=?").run(t.id); historial(t.id, 'asignado', req.user, 'Asignado a ' + nombreU(cambios.tecnico_id)); }
        else if ('tecnico_id' in cambios) historial(t.id, getT(t.id).estado, req.user, 'Técnico responsable: ' + (nombreU(cambios.tecnico_id) || 'sin asignar'));
        if (admin && ('tecnico_id' in cambios || 'apoyo' in cambios || 'pago_tecnico' in cambios || quierePagos)) {
          let pg = quierePagos ? b.pagos : null;
          const resp = 'tecnico_id' in cambios ? cambios.tecnico_id : t.tecnico_id;
          if (!quierePagos && 'pago_tecnico' in cambios && resp) pg = { [resp]: cambios.pago_tecnico ?? '' };
          syncPagos(t.id, pg);
        }
        pagosDespues = JSON.stringify(pagosDe(t.id).map(p => [p.user_id, p.monto]));
        if (pagosDespues !== pagosAntes) cambios.pagos = pagosDe(t.id).map(p => `${p.nombre}: ${money(p.monto)}`).join(' · ');
        if (Object.keys(cambios).length) audit(req.user, 'ticket', t.id, 'editar', Object.fromEntries(Object.entries(cambios).map(([k, v]) => [k, { antes: k === 'parametros' ? '…' : k === 'pagos' ? pagosAntes : t[k], despues: k === 'parametros' ? '…' : v }])));
      })();
      const n = getT(t.id); if ('tecnico_id' in cambios || 'apoyo' in cambios) notificar(n, 'ticket_asignado'); else notificar(n, 'ticket');
      if (admin) { // avisos al técnico de lo que cambió la oficina
        const nuevos = participantes(n).filter(x => !antesPart.includes(x)), quitados = antesPart.filter(x => !participantes(n).includes(x)), siguen = participantes(n).filter(x => antesPart.includes(x));
        if (nuevos.length) avisarAsignado(n, nuevos);
        if (quitados.length) { notif(quitados, 'reasignado', 'Ticket reasignado', `El ticket ${folioVisible(n)} · ${n.cliente_nombre} ya no está asignado a ti.`, n.id); avisar('ticket', n.id, quitados); }
        if ('fecha_programada' in cambios) notif(siguen, 'fecha', 'Cambio de fecha u horario', `Ticket ${folioVisible(n)} · ${n.cliente_nombre} · nueva fecha: ${fechaTxt(n.fecha_programada)}`, n.id);
        if ('obs_iniciales' in cambios || 'indicaciones' in cambios) notif(siguen, 'instrucciones', 'Modificación de instrucciones', `Ticket ${folioVisible(n)} · ${n.cliente_nombre}: ${String(n.indicaciones || n.obs_iniciales || '').slice(0, 160)}`, n.id);
        if (pagosDespues !== pagosAntes) for (const u of siguen) notif([u], 'pago', 'Cambio en el pago asignado', `Ticket ${folioVisible(n)} · ${n.cliente_nombre} · tu pago: ${money(pagoDe(n.id, u) ?? 0)}`, n.id);
        if (n.estado === 'publicado' && ['pago_tecnico', 'fecha_programada', 'obs_iniciales', 'indicaciones', 'tipo_equipo', 'tipo_proyecto'].some(k => k in cambios)) avisar('bolsa', n.id, tecnicosActivos().map(u => u.id));
      }
      res.json({ ok: true, version: n.version });
    } catch (e) { err(res, e); }
  });
  app.put('/api/tickets/:id/checklist', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    try {
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      const cur = Object.fromEntries(db.prepare('SELECT * FROM ticket_checklist WHERE ticket_id=? AND COALESCE(archivado,0)=0').all(t.id).map(x => [x.id, x]));
      const cambia = items.filter(i => cur[i.id] && (cur[i.id].estado !== i.estado || (cur[i.id].observacion || '') !== (i.observacion || '')));
      for (const i of cambia) if (!CHECK_ESTADOS[i.estado]) throw new Error('Estado de actividad inválido');
      if (!cambia.length) return res.json({ ok: true, sin_cambios: true });
      db.transaction(() => {
        tocar(t, req.user, 'checklist');
        const up = db.prepare('UPDATE ticket_checklist SET estado=?, observacion=?, ts=? WHERE id=? AND ticket_id=?');
        cambia.forEach(i => up.run(i.estado, String(i.observacion || ''), ahora(), i.id, t.id));
        audit(req.user, 'ticket', t.id, 'checklist', cambia.map(i => `${cur[i.id].actividad.slice(0, 40)}: ${cur[i.id].estado}→${i.estado}`).join(' | '));
      })();
      notificar(t, 'ticket'); res.json({ ok: true });
    } catch (e) { err(res, e); }
  });

  // ---- flujo de estados ----
  const FLUJO_TEC = {
    asignado: ['aceptado'], aceptado: ['traslado', 'en_sitio'], traslado: ['en_sitio'], en_sitio: ['ejecucion'], ejecucion: ['pend_autorizacion', 'suspendido'],
    pend_autorizacion: ['ejecucion'], suspendido: ['ejecucion', 'revision'], terminado: ['revision'],
  };
  app.post('/api/tickets/:id/estado', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const b = req.body, nuevo = b.estado, admin = req.user.rol === 'admin';
    if (!ESTADOS[nuevo] || nuevo === 'rechazado') return res.status(400).json({ error: 'Estado inválido' });
    if (nuevo === 'publicado' && (t.tecnico_id || !admin)) return res.status(400).json({ error: 'Solo se publica en la bolsa un ticket sin técnico asignado' });
    if (t.estado === nuevo) return res.json({ ok: true, sin_cambios: true }); // idempotente (re-sincronización offline)
    if (!admin && !(FLUJO_TEC[t.estado] || []).includes(nuevo)) return res.status(400).json({ error: `No se puede pasar de "${ESTADOS[t.estado]}" a "${ESTADOS[nuevo]}"` });
    if (t.estado === 'cerrado' && !admin) return res.status(423).json({ error: 'Ticket cerrado' });
    if (nuevo === 'pend_autorizacion' && !t.resultado) return res.status(400).json({ error: 'Selecciona trabajo terminado o suspendido' });
    if (nuevo === 'revision') {
      const faltan = [];
      if (!t.firma_cliente) faltan.push('firma del cliente'); if (!t.firma_tecnico) faltan.push('firma del técnico');
      const etapas = db.prepare('SELECT DISTINCT etapa FROM ticket_fotos WHERE ticket_id=? AND COALESCE(archivada,0)=0').all(t.id).map(x => x.etapa);
      for (const e of (t.resultado === 'suspendido' ? ['antes'] : ['antes', 'durante', 'despues'])) if (!etapas.includes(e)) faltan.push('fotos ' + ETAPAS[e].toLowerCase());
      if (!t.descripcion) faltan.push('descripción de los trabajos');
      if (t.firma_hash && t.firma_version !== t.version) faltan.push('nueva firma del cliente (el reporte cambió después de firmar)');
      if (faltan.length) return res.status(400).json({ error: 'Falta: ' + faltan.join(', ') });
    }
    if (nuevo === 'cerrado' && !['revision', 'terminado', 'suspendido'].includes(t.estado)) return res.status(400).json({ error: 'Solo se cierran tickets enviados a revisión' });
    const set = { estado: nuevo };
    if (nuevo === 'en_sitio') Object.assign(set, { llegada_ts: ahora(), llegada_lat: b.lat ?? null, llegada_lng: b.lng ?? null });
    if (nuevo === 'ejecucion' && !t.inicio_ts) set.inicio_ts = ahora();
    if (nuevo === 'cerrado') set.cerrado_ts = ahora();
    if (nuevo === 'aceptado' && !t.tecnico_id) set.tecnico_id = req.user.id;
    db.transaction(() => {
      db.prepare(`UPDATE tickets SET ${Object.keys(set).map(k => k + '=?').join(',')} WHERE id=?`).run(...Object.values(set), t.id);
      historial(t.id, nuevo, req.user, b.nota, b.lat, b.lng);
      audit(req.user, 'ticket', t.id, 'estado', `${t.estado} → ${nuevo}${b.nota ? ' · ' + b.nota : ''}`);
    })();
    if (nuevo === 'revision' || nuevo === 'cerrado') { try { guardarPDF(getT(t.id), req.user, nuevo === 'cerrado' ? 'Cierre autorizado' : 'Enviado a revisión'); } catch (e) { console.error(e); } }
    const n = getT(t.id); if (nuevo === 'aceptado') syncPagos(t.id);
    if (!admin) {
      const AV = { aceptado: 'Ticket aceptado por el técnico', traslado: 'Técnico en traslado', en_sitio: 'Técnico llegó al sitio', ejecucion: 'Servicio iniciado',
        pend_autorizacion: n.resultado === 'suspendido' ? 'Servicio suspendido' : 'Servicio terminado (pendiente de firma del cliente)', suspendido: 'Servicio suspendido', terminado: 'Servicio terminado', revision: 'Reporte enviado para revisión' };
      if (AV[nuevo]) notif(admins(), nuevo, AV[nuevo], `${folioVisible(n)} · ${n.cliente_nombre} · ${req.user.nombre}${b.nota ? ' · ' + b.nota : ''}`, n.id);
    } else {
      const AT = { cancelado: 'Servicio cancelado', cerrado: 'Servicio cerrado por la oficina', ejecucion: t.estado === 'revision' ? 'Reporte devuelto por la oficina' : 'Cambio de estatus' };
      notif(participantes(n), nuevo, AT[nuevo] || 'Cambio de estatus', `Ticket ${folioVisible(n)} · ${n.cliente_nombre} · ${ESTADOS[nuevo]}${b.nota ? ' · ' + b.nota : ''}`, n.id);
      if (t.estado === 'publicado' || nuevo === 'publicado') avisar('bolsa', n.id, tecnicosActivos().map(u => u.id));
    }
    notificar(t, 'ticket'); res.json({ ok: true });
  });

  // ---- el técnico rechaza un ticket asignado (vuelve a la oficina sin técnico) ----
  app.post('/api/tickets/:id/rechazar', auth('tecnico'), (req, res) => {
    const t = conT(req, res); if (!t) return;
    if (!['asignado', 'aceptado'].includes(t.estado)) return res.status(400).json({ error: 'Solo puedes rechazar un ticket antes de iniciar el traslado' });
    const motivo = String(req.body.motivo || '').trim(), resp = t.tecnico_id === req.user.id;
    db.transaction(() => {
      if (resp) db.prepare("UPDATE tickets SET tecnico_id=NULL, estado='nuevo' WHERE id=?").run(t.id);
      else db.prepare('UPDATE tickets SET apoyo=? WHERE id=?').run((a => a.length ? ',' + a.join(',') + ',' : '')(apoyoIds(t).filter(x => x !== req.user.id)), t.id);
      historial(t.id, 'rechazado', req.user, 'Rechazado por ' + req.user.nombre + (motivo ? ': ' + motivo : ''));
      if (resp) historial(t.id, 'nuevo', req.user, 'Sin técnico asignado: requiere reasignación');
      syncPagos(t.id); audit(req.user, 'ticket', t.id, 'rechazar', motivo || 'sin motivo');
    })();
    notif(admins(), 'rechazado', 'Ticket rechazado', `${req.user.nombre} rechazó el ticket ${folioVisible(t)} · ${t.cliente_nombre}${motivo ? ' · Motivo: ' + motivo : ''}`, t.id);
    notificar(t, 'ticket'); res.json({ ok: true });
  });
  // ---- bolsa de trabajo (trabajos publicados por la oficina, en la misma tabla de tickets) ----
  app.get('/api/bolsa-tickets', auth('tecnico'), (req, res) => res.json(db.prepare(`SELECT id,folio,identificador,cliente_nombre,direccion,ciudad,estado_geo,cp,tipo_equipo,tipo_proyecto,tipo_servicio,
    obs_iniciales,indicaciones,fecha_programada,pago_tecnico,urgencia,destino,destino_valor,creado,modelo,serie FROM tickets WHERE estado='publicado' AND COALESCE(archivado,0)=0
    ORDER BY urgencia='urgente' DESC, fecha_programada`).all().filter(t => visibleBolsa(t, req.user))
    .map(t => ({ ...conFolioVisible(t), pago_tecnico: exacto(t.pago_tecnico), tipo_proyecto_txt: TIPOS_PROY[t.tipo_proyecto], tipo_equipo_txt: TIPOS_EQUIPO[t.tipo_equipo] || t.tipo_equipo || '', tipo_servicio_txt: TIPOS_SERV[t.tipo_servicio] }))));
  const tomar = db.transaction((id, u) => {
    const t = getT(id); if (!t || t.estado !== 'publicado' || !visibleBolsa(t, u)) return 'no_disponible';
    const r = db.prepare("UPDATE tickets SET tecnico_id=?, estado='aceptado' WHERE id=? AND estado='publicado' AND tecnico_id IS NULL").run(u.id, id);
    if (r.changes !== 1) return 'tomado';
    syncPagos(id); historial(id, 'aceptado', u, 'Tomado de la bolsa de trabajo por ' + u.nombre); audit(u, 'ticket', id, 'tomar_bolsa', { pago: pagoDe(id, u.id) });
    return 'ok';
  });
  app.post('/api/tickets/:id/tomar', auth('tecnico'), (req, res) => {
    const r = tomar(+req.params.id, req.user);
    if (r !== 'ok') return res.status(409).json({ error: r === 'tomado' ? 'Otro técnico ya tomó este trabajo' : 'Este trabajo ya no está disponible' });
    const t = getT(+req.params.id);
    notif(admins(), 'aceptado', 'Ticket aceptado por el técnico', `${folioVisible(t)} · ${t.cliente_nombre} · tomado de la bolsa por ${req.user.nombre} · ${money(pagoDe(t.id, req.user.id))}`, t.id);
    avisar('bolsa', t.id, tecnicosActivos().map(u => u.id)); notificar(t, 'ticket'); res.json({ ok: true, id: t.id });
  });
  // ---- indicación de la oficina al técnico ----
  app.post('/api/tickets/:id/indicacion', auth('admin'), (req, res) => {
    const t = conT(req, res); if (!t) return; const tx = String(req.body.texto || '').trim(); if (!tx) return res.status(400).json({ error: 'Escribe la indicación' });
    historial(t.id, t.estado, req.user, 'Indicación de la oficina: ' + tx); audit(req.user, 'ticket', t.id, 'indicacion', tx);
    notif(participantes(t), 'indicacion', 'Nueva indicación del administrador', `Ticket ${folioVisible(t)} · ${t.cliente_nombre}: ${tx.slice(0, 200)}`, t.id);
    notificar(t, 'ticket'); res.json({ ok: true });
  });
  // ---- número de recibo / factura Carrier (control de cobro a Carrier; no es el folio de facturación del cliente) ----
  app.put('/api/tickets/:id/recibo', auth('admin'), (req, res) => {
    const t = conT(req, res); if (!t) return; const v = String(req.body.recibo_carrier ?? '').trim();
    if (v === String(t.recibo_carrier || '')) return res.json({ ok: true, sin_cambios: true });
    db.prepare('UPDATE tickets SET recibo_carrier=? WHERE id=?').run(v || null, t.id);
    audit(req.user, 'ticket', t.id, 'recibo_carrier', { antes: t.recibo_carrier || '', despues: v }); notificar(t, 'ticket'); res.json({ ok: true });
  });
  // ---- archivar / desarchivar (en lugar de borrar: el expediente se conserva) ----
  app.post('/api/tickets/:id/archivar', auth('admin'), (req, res) => {
    const t = conT(req, res); if (!t) return; const arch = req.body.archivar !== false, motivo = String(req.body.motivo || '').trim();
    if (arch && !motivo) return res.status(400).json({ error: 'Escribe el motivo para archivar' });
    db.prepare('UPDATE tickets SET archivado=?, archivado_motivo=? WHERE id=?').run(arch ? 1 : 0, arch ? motivo : null, t.id);
    historial(t.id, t.estado, req.user, (arch ? 'Archivado (fuera de la vista activa): ' : 'Desarchivado') + motivo);
    audit(req.user, 'ticket', t.id, arch ? 'archivar' : 'desarchivar', motivo); notificar(t, 'ticket'); res.json({ ok: true });
  });

  // ---- fotografías ----
  app.post('/api/tickets/:id/fotos', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const b = req.body;
    if (!ETAPAS[b.etapa]) return res.status(400).json({ error: 'Etapa inválida' });
    if (b.cid) { const ya = db.prepare('SELECT id FROM ticket_fotos WHERE cid=?').get(String(b.cid)); if (ya) return res.json({ id: ya.id, duplicada: true }); }
    try {
      tocar(t, req.user, 'foto agregada');
      const f = guardarImg(b.imagen, `foto-${t.id}-${b.etapa}`); if (!f) return res.status(400).json({ error: 'Imagen inválida (usa JPG, PNG o WEBP)' });
      const id = db.prepare('INSERT INTO ticket_fotos(ticket_id,etapa,archivo,descripcion,ts_captura,ts_carga,user_id,cid) VALUES(?,?,?,?,?,?,?,?)')
        .run(t.id, b.etapa, f, String(b.descripcion || ''), b.ts_captura || ahora(), ahora(), req.user.id, b.cid ? String(b.cid) : null).lastInsertRowid;
      audit(req.user, 'ticket', t.id, 'foto', `${b.etapa}: ${f}`); notificar(t, 'ticket'); res.json({ id, archivo: f });
    } catch (e) { err(res, e); }
  });
  app.patch('/api/tickets/:id/fotos/:fid', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const f = db.prepare('SELECT * FROM ticket_fotos WHERE id=? AND ticket_id=?').get(req.params.fid, t.id); if (!f) return res.status(404).json({ error: 'Foto no encontrada' });
    try { if ((f.descripcion || '') === String(req.body.descripcion || '')) return res.json({ ok: true }); tocar(t, req.user, 'descripción de foto');
      db.prepare('UPDATE ticket_fotos SET descripcion=? WHERE id=?').run(String(req.body.descripcion || ''), f.id); audit(req.user, 'ticket', t.id, 'foto_desc', f.archivo); res.json({ ok: true }); } catch (e) { err(res, e); }
  });
  app.delete('/api/tickets/:id/fotos/:fid', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const f = db.prepare('SELECT * FROM ticket_fotos WHERE id=? AND ticket_id=?').get(req.params.fid, t.id); if (!f) return res.status(404).json({ error: 'Foto no encontrada' });
    // la foto se archiva (se conserva el archivo y el registro), no se borra
    try { tocar(t, req.user, 'foto archivada'); db.prepare('UPDATE ticket_fotos SET archivada=1 WHERE id=?').run(f.id); audit(req.user, 'ticket', t.id, 'foto_archivada', f.archivo); notificar(t, 'ticket'); res.json({ ok: true }); } catch (e) { err(res, e); }
  });

  // ---- firmas ----
  app.post('/api/tickets/:id/firma-tecnico', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    if (req.user.rol !== 'admin' && t.tecnico_id !== req.user.id) return res.status(403).json({ error: 'Solo el técnico responsable firma' });
    if (t.estado === 'cerrado') return res.status(423).json({ error: 'Ticket cerrado' });
    const f = guardarImg(req.body.imagen, `firma-tec-${t.id}`); if (!f) return res.status(400).json({ error: 'Firma inválida' });
    db.prepare('UPDATE tickets SET firma_tecnico=?, firma_tecnico_ts=? WHERE id=?').run(f, ahora(), t.id);
    audit(req.user, 'ticket', t.id, 'firma_tecnico', f); res.json({ ok: true });
  });
  app.post('/api/tickets/:id/firma-cliente', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const b = req.body;
    if (b.cid && t.firma_cliente && cfg('firma_cid_' + t.id) === String(b.cid)) return res.json({ ok: true, duplicada: true });
    if (!['pend_autorizacion', 'terminado', 'suspendido'].includes(t.estado)) return res.status(400).json({ error: 'El cliente firma después de marcar el trabajo como terminado o suspendido' });
    if (!t.resultado) return res.status(400).json({ error: 'Falta el resultado del servicio' });
    if (!String(b.nombre || '').trim()) return res.status(400).json({ error: 'Falta el nombre de quien autoriza' });
    const f = guardarImg(b.imagen, `firma-cli-${t.id}`); if (!f) return res.status(400).json({ error: 'Firma inválida' });
    db.transaction(() => {
      const re = !!t.firma_cliente;
      if (b.comentarios_cliente !== undefined && b.comentarios_cliente !== t.comentarios_cliente) db.prepare('UPDATE tickets SET comentarios_cliente=? WHERE id=?').run(String(b.comentarios_cliente), t.id);
      const ts = ahora(), nuevoEstado = t.resultado === 'suspendido' ? 'suspendido' : 'terminado';
      db.prepare('UPDATE tickets SET firma_cliente=?, cliente_firma_nombre=?, cliente_firma_cargo=?, cliente_firma_ts=?, estado=?, fin_ts=COALESCE(fin_ts,?) WHERE id=?')
        .run(f, String(b.nombre).trim(), String(b.cargo || ''), ts, nuevoEstado, ts, t.id);
      const r = completo(getT(t.id)), h = hashReporte(r);
      db.prepare('UPDATE tickets SET firma_hash=?, firma_version=version WHERE id=?').run(h, t.id);
      db.prepare('INSERT INTO reporte_versiones(ticket_id,version,hash,motivo,ts,user_id) VALUES(?,?,?,?,?,?)').run(t.id, r.version, h, re ? 'Nueva firma del cliente' : 'Firma del cliente', ts, req.user.id);
      if (t.estado !== nuevoEstado) historial(t.id, nuevoEstado, req.user, 'Firmado por ' + String(b.nombre).trim());
      audit(req.user, 'ticket', t.id, re ? 'refirma_cliente' : 'firma_cliente', { version: r.version, hash: h, nombre: b.nombre });
      if (b.cid) setCfg('firma_cid_' + t.id, String(b.cid));
    })();
    const n = getT(t.id); try { guardarPDF(n, req.user, 'Reporte firmado'); } catch (e) { console.error(e); }
    if (req.user.rol !== 'admin') notif(admins(), n.estado, n.estado === 'suspendido' ? 'Servicio suspendido' : 'Servicio terminado', `${folioVisible(n)} · ${n.cliente_nombre} · firmado por ${String(b.nombre).trim()}`, n.id);
    notificar(n, 'ticket'); res.json({ ok: true, version: n.version, hash: n.firma_hash });
  });

  // archivos protegidos (fotos y firmas): solo usuarios con acceso al ticket
  app.get('/api/archivo/:id/:nombre', auth(), (req, res) => {
    const t = conT(req, res); if (!t) return;
    const n = path.basename(req.params.nombre);
    if (!n.includes(`-${t.id}-`)) return res.status(404).end();
    res.sendFile(path.join(UP, 'tickets', n), (e) => e && !res.headersSent && res.status(404).end());
  });
  // ---- Técnico Carrier autorizado (bloque TÉCNICO CARRIER del formato Carrier) ----
  // Las imágenes NO se guardan en el repositorio (es público): se toman de la configuración (BD), de variables de entorno
  // CARRIER_TEC_NOMBRE_B64 / CARRIER_TEC_FIRMA_B64 (PNG en base64) o de la carpeta privado/ (ignorada por git).
  if (!cfg('carrier_tec_nombre')) setCfg('carrier_tec_nombre', 'Andrés Páez Félix');
  const imgCarrier = (clave, archivo, env) => {
    const d = cfg(clave); const m = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(d || '');
    if (m) return { buf: Buffer.from(m[2], 'base64'), origen: 'subida por administrador' };
    if (process.env[env]) return { buf: Buffer.from(process.env[env].replace(/^data:image\/\w+;base64,/, ''), 'base64'), origen: 'variable de entorno' };
    const f = path.join(dir, 'privado', archivo); if (fs.existsSync(f)) return { buf: fs.readFileSync(f), origen: 'archivo inicial' };
    return null;
  };
  const tecCarrier = () => ({ nombre: cfg('carrier_tec_nombre', 'Andrés Páez Félix'),
    nombre_img: imgCarrier('carrier_tec_nombre_img', 'carrier_tec_nombre.png', 'CARRIER_TEC_NOMBRE_B64'),
    firma_img: imgCarrier('carrier_tec_firma_img', 'carrier_tec_firma.png', 'CARRIER_TEC_FIRMA_B64') });
  app.get('/api/tecnico-carrier', auth('admin'), (req, res) => {
    const t = tecCarrier(), url = (x) => x ? 'data:image/png;base64,' + x.buf.toString('base64') : null;
    res.json({ nombre: t.nombre, nombre_img: url(t.nombre_img), firma_img: url(t.firma_img), nombre_origen: t.nombre_img?.origen || null, firma_origen: t.firma_img?.origen || null });
  });
  app.put('/api/tecnico-carrier', auth('admin'), (req, res) => {
    const b = req.body, ok = (x) => /^data:image\/(png|jpe?g);base64,/.test(x);
    if (b.nombre !== undefined) { if (!String(b.nombre).trim()) return res.status(400).json({ error: 'Falta el nombre' }); setCfg('carrier_tec_nombre', String(b.nombre).trim()); }
    for (const k of ['nombre_img', 'firma_img']) if (b[k] !== undefined) {
      if (b[k] === null) db.prepare('DELETE FROM config WHERE clave=?').run('carrier_tec_' + k);
      else if (!ok(b[k])) return res.status(400).json({ error: 'Imagen inválida (PNG o JPG)' }); else setCfg('carrier_tec_' + k, b[k]);
    }
    audit(req.user, 'config', null, 'tecnico_carrier', { nombre: b.nombre, nombre_img: b.nombre_img === undefined ? undefined : (b.nombre_img ? 'nueva imagen' : 'restablecida'), firma_img: b.firma_img === undefined ? undefined : (b.firma_img ? 'nueva imagen' : 'restablecida') });
    res.json({ ok: true });
  });
  // ---- PDF ----
  const datosPDF = (t) => ({ ...completo(t), folio: folioVisible(t), TIPOS_PROY, TIPOS_SERV, ESTADOS, CHECK_ESTADOS, ETAPAS, defs: db.prepare('SELECT * FROM parametros_def ORDER BY orden,id').all(), up: UP, pub: path.join(dir, 'public'), carrierTec: tecCarrier() });
  function guardarPDF(t, u, motivo) {
    return generarPDF(datosPDF(t), {}).then(buf => {
      const f = `pdf/${t.folio}-v${t.version}.pdf`; fs.writeFileSync(path.join(UP, f), buf);
      const v = db.prepare('SELECT id FROM reporte_versiones WHERE ticket_id=? AND version=? ORDER BY id DESC').get(t.id, t.version);
      if (v) db.prepare('UPDATE reporte_versiones SET pdf=? WHERE id=?').run(f, v.id);
      else db.prepare('INSERT INTO reporte_versiones(ticket_id,version,hash,motivo,ts,user_id,pdf) VALUES(?,?,?,?,?,?,?)').run(t.id, t.version, null, motivo, ahora(), u.id, f);
    }).catch(e => console.error('PDF', e));
  }
  app.get('/api/tickets/:id/pdf', auth(), async (req, res) => {
    const t = conT(req, res); if (!t) return;
    try {
      const formato = ['carrier', 'clima3', 'fotos'].includes(req.query.formato) ? req.query.formato : 'completo';
      const buf = await generarPDF(datosPDF(t), { formato });
      const nombre = `${(folioVisible(t) || 'ticket-' + t.id).replace(/[\\/:*?"<>|\r\n]+/g, '-')}${formato === 'carrier' ? '-formato-carrier' : formato === 'fotos' ? '-reporte-fotografico' : ''}-v${t.version}.pdf`;
      audit(req.user, 'ticket', t.id, 'pdf_descarga', formato);
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${req.query.descargar ? 'attachment' : 'inline'}; filename="${nombre}"` }).send(buf);
    } catch (e) { console.error(e); res.status(500).json({ error: 'No se pudo generar el PDF: ' + e.message }); }
  });

  // ---- catálogos / configuración ----
  app.get('/api/catalogos', auth(), (req, res) => res.json({
    TIPOS_PROY, TIPOS_SERV, ESTADOS, CHECK_ESTADOS, ETAPAS, TIPOS_EQUIPO,
    ESPECIALIDADES: { minisplit: 'Minisplit', central: 'Central', chiller: 'Chiller', refrigeracion: 'Refrigeración' }, ZONAS: ['Norte', 'Centro', 'Sur', 'Poniente'],
    tecnicos: db.prepare("SELECT id,nombre,activo FROM users WHERE rol='tecnico' ORDER BY nombre").all(),
    parametros: db.prepare('SELECT * FROM parametros_def ORDER BY orden,id').all(),
    plantillas: db.prepare('SELECT * FROM checklist_plantillas ORDER BY tipo_proyecto,orden,id').all(),
  }));
  app.get('/api/config', (req, res) => res.json({ color_primario: cfg('color_primario'), color_secundario: cfg('color_secundario') }));
  app.put('/api/config', auth('admin'), (req, res) => {
    const ok = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
    for (const k of ['color_primario', 'color_secundario']) if (req.body[k] !== undefined) { if (!ok(req.body[k])) return res.status(400).json({ error: 'Color inválido' }); setCfg(k, req.body[k]); }
    audit(req.user, 'config', null, 'colores', req.body); res.json({ ok: true });
  });
  // plantillas de checklist (configurables sin tocar código)
  app.post('/api/plantillas', auth('admin'), (req, res) => {
    const b = req.body; if (!TIPOS_PROY[b.tipo_proyecto] || !String(b.actividad || '').trim()) return res.status(400).json({ error: 'Faltan datos' });
    const o = (db.prepare('SELECT MAX(orden) m FROM checklist_plantillas WHERE tipo_proyecto=?').get(b.tipo_proyecto).m || 0) + 1;
    const id = db.prepare('INSERT INTO checklist_plantillas(tipo_proyecto,orden,actividad) VALUES(?,?,?)').run(b.tipo_proyecto, o, String(b.actividad).trim()).lastInsertRowid;
    audit(req.user, 'plantilla', id, 'agregar', b); res.json({ id });
  });
  app.put('/api/plantillas/:id', auth('admin'), (req, res) => {
    const p = db.prepare('SELECT * FROM checklist_plantillas WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'No encontrada' });
    if (req.body.mover) { // intercambia con la vecina
      const v = db.prepare(`SELECT * FROM checklist_plantillas WHERE tipo_proyecto=? AND orden ${req.body.mover < 0 ? '<' : '>'} ? ORDER BY orden ${req.body.mover < 0 ? 'DESC' : 'ASC'} LIMIT 1`).get(p.tipo_proyecto, p.orden);
      if (v) { db.prepare('UPDATE checklist_plantillas SET orden=? WHERE id=?').run(v.orden, p.id); db.prepare('UPDATE checklist_plantillas SET orden=? WHERE id=?').run(p.orden, v.id); }
    }
    if (req.body.actividad !== undefined) { if (!String(req.body.actividad).trim()) return res.status(400).json({ error: 'Actividad vacía' }); db.prepare('UPDATE checklist_plantillas SET actividad=? WHERE id=?').run(String(req.body.actividad).trim(), p.id); }
    audit(req.user, 'plantilla', p.id, 'editar', { antes: p.actividad, ...req.body }); res.json({ ok: true });
  });
  app.delete('/api/plantillas/:id', auth('admin'), (req, res) => {
    const p = db.prepare('SELECT * FROM checklist_plantillas WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'No encontrada' });
    db.prepare('DELETE FROM checklist_plantillas WHERE id=?').run(p.id); audit(req.user, 'plantilla', p.id, 'eliminar', p.actividad); res.json({ ok: true });
  });
  // parámetros de operación configurables
  app.post('/api/parametros-def', auth('admin'), (req, res) => {
    if (!String(req.body.nombre || '').trim()) return res.status(400).json({ error: 'Falta nombre' });
    const o = (db.prepare('SELECT MAX(orden) m FROM parametros_def').get().m || 0) + 1;
    const id = db.prepare('INSERT INTO parametros_def(nombre,unidad,orden) VALUES(?,?,?)').run(String(req.body.nombre).trim(), String(req.body.unidad || ''), o).lastInsertRowid;
    audit(req.user, 'parametro', id, 'agregar', req.body); res.json({ id });
  });
  app.put('/api/parametros-def/:id', auth('admin'), (req, res) => {
    db.prepare('UPDATE parametros_def SET nombre=COALESCE(?,nombre), unidad=COALESCE(?,unidad) WHERE id=?').run(req.body.nombre ?? null, req.body.unidad ?? null, req.params.id);
    audit(req.user, 'parametro', +req.params.id, 'editar', req.body); res.json({ ok: true });
  });
  app.delete('/api/parametros-def/:id', auth('admin'), (req, res) => {
    db.prepare('DELETE FROM parametros_def WHERE id=?').run(req.params.id); audit(req.user, 'parametro', +req.params.id, 'eliminar', ''); res.json({ ok: true });
  });

  // ---- clientes / expediente ----
  app.get('/api/clientes', auth('admin'), (req, res) => {
    const q = `%${req.query.q || ''}%`;
    res.json(db.prepare(`SELECT c.*, COUNT(t.id) tickets, MAX(t.fecha_programada) ultimo,
      GROUP_CONCAT(t.id || ':' || COALESCE(t.identificador,'') || ':' || t.estado, '|') tickets_lista FROM clientes c LEFT JOIN tickets t ON t.cliente_id=c.id
      WHERE lower(c.nombre) LIKE lower(?) OR c.id IN (SELECT cliente_id FROM tickets WHERE serie LIKE ? OR serie_cond LIKE ? OR identificador LIKE ?) GROUP BY c.id ORDER BY c.nombre`).all(q, q, q, q)
      .map(c => ({ ...c, tickets_realizados: String(c.tickets_lista || '').split('|').filter(Boolean).map(x => { const [id, folio, estado] = x.split(':'); return { id: +id, folio, estado, estado_txt: ESTADOS[estado] }; })
        .sort((a, b) => b.id - a.id) })));
  });
  app.put('/api/clientes/:id', auth('admin'), (req, res) => {
    const d = ['nombre', 'contacto', 'telefono', 'email', 'direccion', 'ciudad', 'estado_geo', 'cp'];
    db.prepare(`UPDATE clientes SET ${d.map(k => `${k}=COALESCE(?,${k})`).join(',')} WHERE id=?`).run(...d.map(k => req.body[k] ?? null), req.params.id);
    audit(req.user, 'cliente', +req.params.id, 'editar', req.body); res.json({ ok: true });
  });
  app.get('/api/expediente/:id', auth('admin'), (req, res) => {
    const c = db.prepare('SELECT * FROM clientes WHERE id=?').get(req.params.id); if (!c) return res.status(404).json({ error: 'Cliente no encontrado' });
    const tickets = db.prepare('SELECT * FROM tickets WHERE cliente_id=? ORDER BY fecha_programada DESC, id DESC').all(c.id).map(t => ({ ...completo(t), folio: folioVisible(t), pagos: pagosDe(t.id) }));
    const equipos = {};
    for (const t of tickets) for (const [m, s, tipo] of [[t.modelo, t.serie, 'Evaporadora / equipo'], [t.modelo_cond, t.serie_cond, 'Condensadora']]) if (s) {
      equipos[s] = equipos[s] || { serie: s, modelo: m, tipo, fecha_compra: t.fecha_compra, tienda: t.tienda, servicios: [] };
      equipos[s].servicios.push({ folio: folioVisible(t), id: t.id, fecha: t.fecha_programada, tipo_proyecto: TIPOS_PROY[t.tipo_proyecto], estado: ESTADOS[t.estado] });
    }
    const pendientes = [];
    for (const t of tickets) {
      if (t.recomendaciones) pendientes.push({ folio: folioVisible(t), id: t.id, fecha: t.fecha_programada, texto: t.recomendaciones });
      for (const x of t.checklist) if (['atencion', 'pospuesto'].includes(x.estado)) pendientes.push({ folio: folioVisible(t), id: t.id, fecha: t.fecha_programada, texto: `${CHECK_ESTADOS[x.estado]}: ${x.actividad}${x.observacion ? ' — ' + x.observacion : ''}` });
    }
    res.json({ cliente: c, equipos: Object.values(equipos), tickets, pendientes });
  });
  // recuperar datos de un equipo por número de serie
  app.get('/api/equipos/buscar', auth(), (req, res) => {
    const s = String(req.query.serie || '').trim().toUpperCase(); if (s.length < 3) return res.json({ encontrado: false, servicios: [] });
    let rows = db.prepare('SELECT * FROM tickets WHERE serie=? OR serie_cond=? ORDER BY id DESC').all(s, s);
    if (req.user.rol !== 'admin') rows = rows.filter(t => puedeVer(t, req.user));
    if (!rows.length) return res.json({ encontrado: false, servicios: [] });
    const u = rows[0];
    res.json({ encontrado: true, equipo: { modelo: u.modelo, serie: u.serie, modelo_cond: u.modelo_cond, serie_cond: u.serie_cond, fecha_compra: u.fecha_compra, tienda: u.tienda, folio_factura: u.folio_factura },
      cliente: { cliente_id: u.cliente_id, cliente_nombre: u.cliente_nombre, contacto: u.contacto, telefono: u.telefono, email: u.email, direccion: u.direccion, ciudad: u.ciudad, estado_geo: u.estado_geo, cp: u.cp },
      servicios: rows.map(t => ({ id: t.id, folio: folioVisible(t), fecha: t.fecha_programada, tipo_proyecto: TIPOS_PROY[t.tipo_proyecto], estado: ESTADOS[t.estado], recomendaciones: t.recomendaciones, descripcion: t.descripcion })) });
  });

  // ---- dashboard ----
  app.get('/api/dashboard', auth('admin'), (req, res) => {
    const f = filtros(req.query);
    const rows = db.prepare(`${RESUMEN} ${f.where} ORDER BY t.id DESC`).all(...f.p);
    const cuenta = (key) => { const m = {}; rows.forEach(r => { const k = key(r) || '—'; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ k, n })); };
    const por_estado = Object.fromEntries(Object.keys(ESTADOS).map(e => [e, rows.filter(r => r.estado === e).length]));
    const dur = rows.filter(r => r.llegada_ts && r.fin_ts).map(r => (new Date(r.fin_ts) - new Date(r.llegada_ts)) / 60000);
    const resp = rows.filter(r => r.llegada_ts).map(r => (new Date(r.llegada_ts) - new Date(r.creado)) / 60000);
    const cierre = rows.filter(r => r.cerrado_ts).map(r => (new Date(r.cerrado_ts) - new Date(r.creado)) / 60000);
    const prom = (a) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
    res.json({
      total: rows.length, por_estado,
      grupos: { pendientes: por_estado.nuevo, asignados: por_estado.asignado + por_estado.aceptado, ejecucion: por_estado.traslado + por_estado.en_sitio + por_estado.ejecucion + por_estado.pend_autorizacion,
        suspendidos: por_estado.suspendido, terminados: por_estado.terminado, revision: por_estado.revision, cerrados: por_estado.cerrado },
      por_tecnico: cuenta(r => r.tecnico || 'Sin asignar'), por_tipo_proyecto: cuenta(r => TIPOS_PROY[r.tipo_proyecto]), por_tipo_servicio: cuenta(r => TIPOS_SERV[r.tipo_servicio]),
      por_cliente: cuenta(r => r.cliente_nombre).slice(0, 15),
      tiempo_atencion_min: prom(dur), tiempo_respuesta_min: prom(resp), tiempo_cierre_min: prom(cierre),
      tickets: rows.map(t => ({ ...t, estado_txt: ESTADOS[t.estado], tipo_proyecto_txt: TIPOS_PROY[t.tipo_proyecto] })),
    });
  });
  app.get('/api/auditoria', auth('admin'), (req, res) => res.json(db.prepare(`SELECT a.*, u.nombre usuario, COALESCE(t.identificador,'') folio, t.id tid FROM auditoria a LEFT JOIN users u ON u.id=a.user_id
    LEFT JOIN tickets t ON a.entidad='ticket' AND t.id=a.entidad_id ${req.query.ticket ? 'WHERE a.entidad=\'ticket\' AND a.entidad_id=?' : ''} ORDER BY a.id DESC LIMIT 500`).all(...(req.query.ticket ? [+req.query.ticket] : []))
    .map(({ tid, ...a }) => ({ ...a, detalle: limpiarInterno(a.detalle, tid ? { identificador: a.folio } : null) }))));
  // respaldo de información (copia consistente de la base de datos)
  app.get('/api/respaldo', auth('admin'), async (req, res) => {
    const f = path.join(require('os').tmpdir(), `clima3tec-respaldo-${Date.now()}.db`);
    try { await db.backup(f); audit(req.user, 'sistema', null, 'respaldo', ''); res.download(f, `clima3tec-respaldo-${ahora().slice(0, 10)}.db`, () => fs.unlink(f, () => {})); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });


  // ---- MIS INGRESOS / trabajos asignados (por técnico) ----
  function ingresos(uid) {
    const rows = db.prepare(`SELECT t.id,t.folio,t.identificador,t.cliente_nombre,t.tipo_proyecto,t.tipo_servicio,t.tipo_servicio_otro,t.estado,t.resultado,t.fecha_programada,t.fin_ts,t.cerrado_ts,
      t.tecnico_id,p.monto,p.rol FROM ticket_pagos p JOIN tickets t ON t.id=p.ticket_id WHERE p.user_id=? ORDER BY t.fecha_programada DESC, t.id DESC`).all(uid)
      .map(t => ({ ...t, clase: clase(t), estado_txt: ESTADOS[t.estado], tipo_proyecto_txt: TIPOS_PROY[t.tipo_proyecto], tipo_servicio_txt: TIPOS_SERV[t.tipo_servicio], fecha_conclusion: fechaConcl(t), monto: exacto(t.monto) || 0, folio: folioVisible(t) }));
    const pendientes = rows.filter(t => ['pendiente', 'suspendido'].includes(t.clase)), concluidos = rows.filter(t => t.clase === 'concluido');
    const suma = (l) => sumaExacta(l.map(t => t.monto));
    return { pendientes, concluidos, resumen: { total_pendientes: pendientes.length, total_concluidos: concluidos.length, importe_pendientes: suma(pendientes), importe_concluidos: suma(concluidos),
      total_general: suma(pendientes) + suma(concluidos) } };
  }
  app.get('/api/mis-ingresos', auth('tecnico'), (req, res) => res.json(ingresos(req.user.id)));

  // ---- notificaciones ----
  app.get('/api/notificaciones', auth(), (req, res) => res.json({
    items: db.prepare('SELECT * FROM notificaciones WHERE user_id=? ORDER BY id DESC LIMIT 60').all(req.user.id).map(n => {
      if (!patronInterno.test(n.cuerpo || '')) { patronInterno.lastIndex = 0; return n; }
      patronInterno.lastIndex = 0;
      const tk = n.ticket_id ? getT(n.ticket_id) : null;
      return { ...n, cuerpo: String(n.cuerpo).replace(patronInterno, tk ? folioVisible(tk) : '') };
    }),
    no_leidas: db.prepare('SELECT COUNT(*) n FROM notificaciones WHERE user_id=? AND leida=0').get(req.user.id).n }));
  app.post('/api/notificaciones/leer', auth(), (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
    if (ids && ids.length) db.prepare(`UPDATE notificaciones SET leida=1 WHERE user_id=? AND id IN (${ids.map(() => '?').join(',')})`).run(req.user.id, ...ids);
    else db.prepare('UPDATE notificaciones SET leida=1 WHERE user_id=?').run(req.user.id);
    res.json({ ok: true });
  });

  // ---- REPORTE QUINCENAL (por fecha real de conclusión, en hora de Hermosillo) ----
  const hoyLocal = () => diaLocal(new Date().toISOString());
  function datosQuincena({ desde, hasta, tecnico, cliente }) {
    const tec = tecnico ? +tecnico : null;
    let todos = db.prepare('SELECT * FROM tickets ORDER BY id').all();
    if (tec) todos = todos.filter(t => t.tecnico_id === tec || apoyoIds(t).includes(tec));
    if (cliente) { const c = String(cliente).toLowerCase(); todos = todos.filter(t => String(t.cliente_id) === String(cliente) || String(t.cliente_nombre || '').toLowerCase().includes(c)); }
    const fila = (t) => {
      const pagos = pagosDe(t.id), imp = tec ? (pagos.find(p => p.user_id === tec) || {}).monto ?? null : (pagos.length ? pagos.reduce((a, p) => a + (+p.monto || 0), 0) : null);
      return { id: t.id, folio: folioVisible(t), fecha_servicio: t.llegada_ts || t.fecha_programada, fecha_programada: t.fecha_programada, fecha_conclusion: fechaConcl(t), cliente: t.cliente_nombre,
        tipo_servicio: TIPOS_PROY[t.tipo_proyecto] + (t.tipo_servicio && TIPOS_SERV[t.tipo_servicio] && TIPOS_SERV[t.tipo_servicio] !== TIPOS_PROY[t.tipo_proyecto] ? ' · ' + (t.tipo_servicio === 'otro' ? (t.tipo_servicio_otro || 'Otro') : TIPOS_SERV[t.tipo_servicio]) : ''),
        equipo: [TIPOS_EQUIPO[t.tipo_equipo], t.modelo, t.serie].filter(Boolean).join(' · '), tecnico: nombreU(t.tecnico_id), apoyo: apoyoIds(t).map(nombreU).filter(Boolean).join(', '),
        estatus: ESTADOS[t.estado] + (t.resultado === 'suspendido' && t.estado !== 'suspendido' ? ' (suspendido)' : ''), clase: clase(t), importe: exacto(imp), recibo_carrier: t.recibo_carrier || '' };
    };
    const enRango = (d) => d && d >= desde && d <= hasta;
    const concluidos = todos.filter(t => ['concluido', 'suspendido'].includes(clase(t)) && enRango(diaLocal(fechaConcl(t)))).map(fila)
      .sort((a, b) => String(a.fecha_conclusion).localeCompare(String(b.fecha_conclusion)));
    const pendientes = todos.filter(t => ['pendiente', 'publicado'].includes(clase(t)) && enRango(diaLocal(t.fecha_programada))).map(fila)
      .sort((a, b) => String(a.fecha_programada).localeCompare(String(b.fecha_programada)));
    const sumC = concluidos.filter(f => f.clase === 'concluido').reduce((a, f) => a + (+f.importe || 0), 0);
    return { desde, hasta, filas: concluidos, pendientes, resumen: { realizados: concluidos.length, concluidos: concluidos.filter(f => f.clase === 'concluido').length,
      suspendidos: concluidos.filter(f => f.clase === 'suspendido').length, pendientes: pendientes.length, importe_concluidos: sumaExacta(concluidos.filter(f => f.clase === 'concluido').map(f => f.importe)) } };
  }
  const periodos = () => {
    const pr = db.prepare('SELECT MIN(creado) a FROM tickets').get().a, hoy = hoyLocal();
    let d = diaLocal(pr || new Date().toISOString()) || hoy; const out = []; let p = periodoDe(d);
    for (let i = 0; i < 72; i++) { const r = rangoPeriodo(p); out.push({ ...r, nombre: nombrePeriodo(r), cerrado: r.hasta < hoy });
      if (r.hasta >= hoy) break; const sig = new Date(Date.UTC(+r.hasta.slice(0, 4), +r.hasta.slice(5, 7) - 1, +r.hasta.slice(8, 10) + 1)).toISOString().slice(0, 10); p = periodoDe(sig); }
    return out.reverse();
  };
  async function pdfQuincena(q, filtrosTxt) {
    const d = datosQuincena(q), r = q.periodo ? rangoPeriodo(q.periodo) : null;
    return generarQuincenalPDF({ ...d, titulo_periodo: r ? nombrePeriodo(r) : `Del ${q.desde.split('-').reverse().join('/')} al ${q.hasta.split('-').reverse().join('/')}`,
      filtros: filtrosTxt, generado: new Date().toLocaleString('es-MX', { timeZone: 'America/Hermosillo', dateStyle: 'short', timeStyle: 'short' }) + ' (hora de Hermosillo)', pub: path.join(dir, 'public'), money });
  }
  // Genera y guarda automáticamente el PDF de cada quincena terminada (se revisa al arrancar y cada hora)
  async function generarQuincenasPendientes() {
    fs.mkdirSync(path.join(UP, 'quincenas'), { recursive: true });
    for (const r of periodos().filter(p => p.cerrado)) {
      const ya = db.prepare('SELECT * FROM quincenas WHERE periodo=?').get(r.periodo);
      if (ya && ya.pdf && fs.existsSync(path.join(UP, ya.pdf))) continue;
      try {
        const buf = await pdfQuincena({ periodo: r.periodo, desde: r.desde, hasta: r.hasta }, 'Sin filtros (todos los técnicos y clientes)');
        const f = `quincenas/Reporte-quincenal-${r.periodo}.pdf`; fs.writeFileSync(path.join(UP, f), buf);
        const res = JSON.stringify(datosQuincena(r).resumen);
        db.prepare('INSERT INTO quincenas(periodo,desde,hasta,ts,pdf,resumen) VALUES(?,?,?,?,?,?) ON CONFLICT(periodo) DO UPDATE SET ts=excluded.ts, pdf=excluded.pdf, resumen=excluded.resumen')
          .run(r.periodo, r.desde, r.hasta, ahora(), f, res);
      } catch (e) { console.error('quincena', r.periodo, e); }
    }
  }
  setTimeout(() => generarQuincenasPendientes().catch(console.error), 5000); setInterval(() => generarQuincenasPendientes().catch(console.error), 3600e3).unref();
  app.get('/api/quincenas', auth('admin'), (req, res) => res.json(periodos().map(p => { const g = db.prepare('SELECT ts,resumen FROM quincenas WHERE periodo=?').get(p.periodo);
    return { ...p, generado: g ? g.ts : null, resumen: g ? JSON.parse(g.resumen || '{}') : null }; })));
  app.get('/api/reporte-quincenal', auth('admin'), async (req, res) => {
    const q = req.query; let r = q.periodo ? rangoPeriodo(String(q.periodo)) : null;
    if (!r && /^\d{4}-\d{2}-\d{2}$/.test(q.desde || '') && /^\d{4}-\d{2}-\d{2}$/.test(q.hasta || '')) r = { periodo: null, desde: q.desde, hasta: q.hasta };
    if (!r) return res.status(400).json({ error: 'Indica la quincena o el rango de fechas' });
    const filt = { ...r, tecnico: q.tecnico || null, cliente: q.cliente || null };
    if (q.formato !== 'pdf') return res.json({ ...datosQuincena(filt), nombre: r.periodo ? nombrePeriodo(r) : null });
    try {
      const ft = [q.tecnico ? 'Técnico: ' + nombreU(+q.tecnico) : '', q.cliente ? 'Cliente: ' + q.cliente : ''].filter(Boolean).join(' · ') || 'Sin filtros (todos los técnicos y clientes)';
      let buf; const g = r.periodo && !q.tecnico && !q.cliente && !q.regenerar && db.prepare('SELECT * FROM quincenas WHERE periodo=?').get(r.periodo);
      if (g && g.pdf && fs.existsSync(path.join(UP, g.pdf))) buf = fs.readFileSync(path.join(UP, g.pdf)); else buf = await pdfQuincena(filt, ft);
      audit(req.user, 'reporte', null, 'quincenal', { ...r, tecnico: q.tecnico || null, cliente: q.cliente || null });
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${q.descargar ? 'attachment' : 'inline'}; filename="Reporte-quincenal-${r.periodo || r.desde + '_' + r.hasta}.pdf"` }).send(buf);
    } catch (e) { console.error(e); res.status(500).json({ error: 'No se pudo generar el reporte: ' + e.message }); }
  });

  // ---- respaldo completo: base de datos + fotos + firmas + PDF + índice, en un solo archivo .tar.gz ----
  app.get('/api/respaldo-completo', auth('admin'), async (req, res) => {
    const os = require('os'), { spawn } = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c3resp-'));
    try {
      await db.backup(path.join(tmp, 'clima3tec.db'));
      const filas = [['folio', 'cliente', 'estado', 'fecha_programada', 'fecha_conclusion', 'tecnico', 'recibo_carrier', 'fotos', 'pdfs']];
      for (const t of db.prepare('SELECT * FROM tickets ORDER BY id').all()) filas.push([folioVisible(t), t.cliente_nombre, ESTADOS[t.estado], t.fecha_programada, fechaConcl(t) || '', nombreU(t.tecnico_id), t.recibo_carrier || '',
        db.prepare('SELECT archivo FROM ticket_fotos WHERE ticket_id=?').all(t.id).map(x => x.archivo).join(' '), db.prepare('SELECT pdf FROM reporte_versiones WHERE ticket_id=? AND pdf IS NOT NULL').all(t.id).map(x => x.pdf).join(' ')]);
      fs.writeFileSync(path.join(tmp, 'indice_tickets.csv'), '\ufeff' + filas.map(f => f.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\n'));
      fs.writeFileSync(path.join(tmp, 'LEEME.txt'), 'Respaldo completo Clima 3 Tec\nclima3tec.db = base de datos SQLite (abrir con DB Browser for SQLite)\nuploads/tickets = fotos y firmas\nuploads/pdf = reportes PDF por versión\nuploads/quincenas = reportes quincenales\nindice_tickets.csv = índice por ticket\nPara restaurar: copiar clima3tec.db y la carpeta uploads/ a la carpeta de la app y arrancar el servidor.\n');
      audit(req.user, 'sistema', null, 'respaldo_completo', '');
      res.set({ 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="clima3tec-respaldo-completo-${hoyLocal()}.tar.gz"` });
      const p = spawn('tar', ['-czf', '-', '-C', tmp, 'clima3tec.db', 'indice_tickets.csv', 'LEEME.txt', '-C', dir, 'uploads']);
      p.stdout.pipe(res); p.on('close', () => fs.rm(tmp, { recursive: true, force: true }, () => {}));
    } catch (e) { fs.rm(tmp, { recursive: true, force: true }, () => {}); res.status(500).json({ error: e.message }); }
  });

  // ---- datos DEMO ----
  if (!db.prepare('SELECT 1 FROM tickets').get()) {
    const adm = db.prepare("SELECT * FROM users WHERE usuario='admin'").get(), t1 = db.prepare("SELECT id FROM users WHERE usuario='tec1'").get(), t2 = db.prepare("SELECT id FROM users WHERE usuario='tec2'").get();
    const d = (dias, h = 10) => { const x = new Date(); x.setDate(x.getDate() + dias); const z = (n) => String(n).padStart(2, '0'); return `${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}T${z(h)}:00`; };
    const base = { telefono: '6621234567', ciudad: 'Hermosillo', estado_geo: 'Sonora', demo: 1 };
    const S = [
      { cliente_nombre: 'Laura Gómez (DEMO)', contacto: 'Laura Gómez', email: 'laura.demo@ejemplo.com', direccion: 'Calle Yáñez 145, Col. Centro', cp: '83000', tienda: 'Liverpool Galerías', modelo: '38CVURA18', serie: 'DEMO-EVA-1001', modelo_cond: '38CVURA18-C', serie_cond: 'DEMO-CON-1001', fecha_compra: '2026-10-01', tipo_proyecto: 'instalacion', tipo_servicio: 'instalacion', tecnico_id: t1.id, fecha_programada: d(1, 9), obs_iniciales: 'Instalar minisplit inverter 1.5 ton en recámara principal.' },
      { cliente_nombre: 'Farmacia San Benito (DEMO)', contacto: 'Ing. Ramón Ruiz', direccion: 'Blvd. Kino 820, Col. Pitic', cp: '83150', modelo: '50TCQA06', serie: 'DEMO-PAQ-2002', tipo_proyecto: 'instalacion', tipo_servicio: 'instalacion', tecnico_id: t2.id, fecha_programada: d(2, 11), obs_iniciales: 'Paquete 5 ton en azotea, grúa confirmada.' },
      { cliente_nombre: 'Laura Gómez (DEMO)', contacto: 'Laura Gómez', direccion: 'Calle Yáñez 145, Col. Centro', cp: '83000', tienda: 'Liverpool Galerías', modelo: '42QHC012', serie: 'DEMO-EVA-3003', modelo_cond: '38QHC012', serie_cond: 'DEMO-CON-3003', fecha_compra: '2025-06-15', folio_factura: 'CAR-DEMO-7781', tipo_proyecto: 'garantia', tipo_servicio: 'garantia', tecnico_id: t1.id, fecha_programada: d(0, 16), obs_iniciales: 'Cliente reporta que no enfría y marca código E1.' },
      { cliente_nombre: 'Héctor Valenzuela (DEMO)', direccion: 'Av. Rosales 77, Col. Modelo', cp: '83190', tienda: 'Home Depot Solidaridad', modelo: '42KHC018', serie: 'DEMO-EVA-4004', fecha_compra: '2026-03-02', folio_factura: 'CAR-DEMO-7790', tipo_proyecto: 'garantia', tipo_servicio: 'garantia', tecnico_id: t2.id, fecha_programada: d(3, 10), obs_iniciales: 'Gotea agua por la evaporadora.' },
      { cliente_nombre: 'Restaurante El Sahuaro (DEMO)', contacto: 'Gerente Sofía Mendoza', direccion: 'Blvd. Navarrete 300, Col. Valle Hermoso', cp: '83209', modelo: '40MAQB24', serie: 'DEMO-EVA-5005', tipo_proyecto: 'preventivo', tipo_servicio: 'preventivo', tecnico_id: t1.id, fecha_programada: d(4, 8), obs_iniciales: 'Mantenimiento semestral a 3 minisplits del comedor.', cliente_carrier: 0 },
      { cliente_nombre: 'Oficinas Grupo Pitic (DEMO)', direccion: 'Calle Reforma 15, Col. Centro Norte', cp: '83010', modelo: '50TC-D08', serie: 'DEMO-PAQ-6006', tipo_proyecto: 'preventivo', tipo_servicio: 'preventivo', fecha_programada: d(5, 9), obs_iniciales: 'Pendiente de asignar técnico.', cliente_carrier: 0 },
    ];
    for (const s of S) crearTicket({ ...base, cliente_carrier: s.cliente_carrier ?? (s.tipo_proyecto === 'garantia' ? 1 : 1), pago_tecnico: s.pago_tecnico ?? (s.tipo_proyecto === 'instalacion' ? 1200 : 650), ...s }, adm);
    // trabajos publicados en la bolsa (DEMO)
    crearTicket({ ...base, publicar: true, cliente_nombre: 'Restaurante El Sahuaro (DEMO)', contacto: 'Gerente de turno', direccion: 'Blvd. Kino 123, Col. Pitic', cp: '83150', tipo_equipo: 'minisplit',
      tipo_proyecto: 'preventivo', fecha_programada: d(3, 10), pago_tecnico: 800, obs_iniciales: 'Mantenimiento preventivo a 2 minisplits de 1.5 ton en comedor.', indicaciones: 'Llegar antes de las 11:00, el restaurante abre a las 12:00.', destino: 'todos' }, adm);
    crearTicket({ ...base, publicar: true, cliente_nombre: 'Plaza Reforma (DEMO)', contacto: 'Administración', direccion: 'Av. Reforma 456', cp: '83190', tipo_equipo: 'chiller',
      tipo_proyecto: 'garantia', fecha_programada: d(2, 8), pago_tecnico: 2500, urgencia: 'urgente', obs_iniciales: 'Chiller 60 ton no enfría; validar garantía.', destino: 'especialidad', destino_valor: 'chiller' }, adm);
    // un servicio histórico cerrado para el expediente (mismo equipo DEMO-EVA-3003)
    const hid = crearTicket({ ...base, cliente_nombre: 'Laura Gómez (DEMO)', contacto: 'Laura Gómez', direccion: 'Calle Yáñez 145, Col. Centro', cp: '83000', tienda: 'Liverpool Galerías',
      modelo: '42QHC012', serie: 'DEMO-EVA-3003', modelo_cond: '38QHC012', serie_cond: 'DEMO-CON-3003', fecha_compra: '2025-06-15', tipo_proyecto: 'preventivo', tipo_servicio: 'preventivo',
      tecnico_id: t1.id, pago_tecnico: 650, fecha_programada: d(-120, 10), creado: new Date(Date.now() - 125 * 864e5).toISOString(), obs_iniciales: 'Mantenimiento anual.' }, adm);
    db.prepare(`UPDATE tickets SET estado='cerrado', llegada_ts=?, inicio_ts=?, fin_ts=?, cerrado_ts=?, resultado='terminado', descripcion='Limpieza de filtros y serpentines, revisión eléctrica y prueba de funcionamiento.',
      estado_equipo='Operando correctamente.', recomendaciones='Revisar drenaje en el próximo servicio; se observó ligera acumulación de sarro.' WHERE id=?`)
      .run(new Date(Date.now() - 120 * 864e5).toISOString(), new Date(Date.now() - 120 * 864e5 + 6e5).toISOString(), new Date(Date.now() - 120 * 864e5 + 72e5).toISOString(), new Date(Date.now() - 119 * 864e5).toISOString(), hid);
    db.prepare("UPDATE ticket_checklist SET estado='realizado' WHERE ticket_id=?").run(hid);
    db.prepare("UPDATE ticket_checklist SET estado='atencion', observacion='Drenaje con sarro' WHERE ticket_id=? AND actividad LIKE 'Limpieza de líneas%'").run(hid);
    historial(hid, 'cerrado', adm, 'Servicio histórico DEMO');
  }
  // tickets anteriores a este cambio: crea su registro de pago (en 0) para que cuenten una sola vez por técnico
  for (const t of db.prepare("SELECT id FROM tickets WHERE tecnico_id IS NOT NULL AND id NOT IN (SELECT ticket_id FROM ticket_pagos)").all()) syncPagos(t.id);
  return { ESTADOS, audit, ingresos, admins, notif };
};
