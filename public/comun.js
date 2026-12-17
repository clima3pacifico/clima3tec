const S={get t(){return localStorage.c3tok},set t(v){localStorage.c3tok=v}};
async function api(url,opt={}){const r=await fetch(url,{...opt,headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.t},body:opt.body?JSON.stringify(opt.body):undefined});
 const j=await r.json().catch(()=>({}));if(r.status===401){localStorage.removeItem('c3tok');location='/';}if(!r.ok)throw new Error(j.error||'Error');return j}
function toast(m){document.querySelectorAll('.toast').forEach(x=>x.remove());const d=document.createElement('div');d.className='toast';d.textContent=m;document.body.append(d);setTimeout(()=>d.remove(),5000)}
const $=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ESTADOS={publicado:'Publicado',aceptado:'Aceptado',en_camino:'En camino',en_sitio:'En sitio',terminado:'Terminado',aprobado:'Aprobado'};
const money=n=>'$'+(+n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})+' MXN';
function vivo(cb){try{const es=new EventSource('/api/eventos?token='+S.t);es.onmessage=e=>cb(JSON.parse(e.data));es.onerror=()=>{};}catch(e){}setInterval(()=>cb({tipo:'poll'}),20000)}
// salir(): ver abajo
const _i=d=>`<svg class="ico" viewBox="0 0 24 24">${d}</svg>`;
const ICO={equipo:_i('<rect x="2" y="5" width="20" height="9" rx="2"/><path d="M6 10h12M7 18l-1 2M12 17v3M17 18l1 2"/>'),fecha:_i('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),ubic:_i('<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>'),dinero:_i('<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>')};
const fecha=f=>{if(!f)return'—';const d=new Date(f);return isNaN(d)?esc(f):d.toLocaleString('es-MX',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})};

// ---- Sistema de tickets Carrier: utilidades comunes ----
const fechaL=(f,hora=true)=>{if(!f)return'—';const m=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(f);const naive=m&&!/Z|[+-]\d{2}:?\d{2}$/.test(f);
 const d=naive?new Date(+m[1],m[2]-1,+m[3],+(m[4]||0),+(m[5]||0)):new Date(f);if(isNaN(d))return esc(f);
 return d.toLocaleString('es-MX',{day:'2-digit',month:'short',year:'numeric',...(hora&&(!naive||m[4])?{hour:'2-digit',minute:'2-digit'}:{})})};
const imgUrl=(tid,a)=>!a?'':a.startsWith('data:')?a:`/api/archivo/${tid}/${a.split('/').pop()}?token=${S.t}`;
const pdfUrl=(tid,formato,descargar)=>`/api/tickets/${tid}/pdf?token=${S.t}${formato?'&formato='+formato:''}${descargar?'&descargar=1':''}`;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function comprimir(file,max=1600){return new Promise((ok,ko)=>{const img=new Image();img.onload=()=>{const s=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);
 c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(img.src);ok(c.toDataURL('image/jpeg',.82))};img.onerror=()=>ko(new Error('No se pudo leer la imagen'));img.src=URL.createObjectURL(file)})}
const EST_CLASE={nuevo:'e-nuevo',asignado:'e-asig',aceptado:'e-asig',traslado:'e-proc',en_sitio:'e-proc',ejecucion:'e-proc',suspendido:'e-susp',pend_autorizacion:'e-pend',terminado:'e-term',revision:'e-rev',cerrado:'e-cerr'};
const chipEstado=(e,txt)=>`<span class="estado ${EST_CLASE[e]||''}">${esc(txt||e)}</span>`;
// colores institucionales configurables
fetch('/api/config').then(r=>r.json()).then(c=>{const st=document.documentElement.style;if(c.color_primario)st.setProperty('--navy',c.color_primario);if(c.color_secundario){st.setProperty('--teal',c.color_secundario);st.setProperty('--teal2',c.color_secundario)}}).catch(()=>{});
// Pad de firma táctil
function PadFirma(c){let cx,dib=false,trazos=0;const init=()=>{const r=c.getBoundingClientRect(),dpr=window.devicePixelRatio||1;c.width=Math.max(1,r.width*dpr);c.height=Math.max(1,r.height*dpr);cx=c.getContext('2d');cx.setTransform(dpr,0,0,dpr,0,0);cx.lineWidth=2.4;cx.lineCap='round';cx.lineJoin='round';cx.strokeStyle='#0b2545';trazos=0};init();
 const pt=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
 c.onpointerdown=e=>{e.preventDefault();dib=true;try{c.setPointerCapture(e.pointerId)}catch(_){}cx.beginPath();cx.moveTo(...pt(e));cx.lineTo(...pt(e));cx.stroke();trazos++};
 c.onpointermove=e=>{if(dib){cx.lineTo(...pt(e));cx.stroke()}};c.onpointerup=c.onpointercancel=()=>dib=false;
 return{limpiar:init,vacio:()=>trazos===0,png:()=>c.toDataURL('image/png')}}


// ---- Mejoras dic-2026: sesión, notificaciones, push, navegación y utilidades comunes ----
function salir(){const t=S.t;try{fetch('/api/logout',{method:'POST',headers:{Authorization:'Bearer '+t}}).catch(()=>{})}catch(e){}localStorage.removeItem('c3tok');localStorage.removeItem('c3nom');location='/'}
const moneda=n=>'$'+(+n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})+' MXN';
// si la oficina asignó una contraseña temporal, obliga a cambiarla
if(S.t&&!/\/(index\.html)?$/.test(location.pathname))fetch('/api/yo',{headers:{Authorization:'Bearer '+S.t}}).then(r=>r.ok?r.json():null).then(y=>{if(y&&y.cambiar)location='/?cambiar=1'}).catch(()=>{});
function abrirModal(html){document.querySelectorAll('.modal.gen').forEach(x=>x.remove());const m=document.createElement('div');m.className='modal gen';m.innerHTML=`<div>${html}</div>`;m.onclick=e=>{if(e.target===m)m.remove()};document.body.append(m);return m}
const cerrarModal=()=>document.querySelectorAll('.modal.gen').forEach(x=>x.remove());
// Notificaciones dentro de la app (campana) + aviso del sistema
const CAMP={n:0,items:[],abrir:null,
 async init(abrir){this.abrir=abrir;const h=document.querySelector('header');if(!h||this.b)return;const b=document.createElement('button');b.className='campana';b.title='Notificaciones';b.innerHTML='🔔<span class="badge" hidden></span>';b.onclick=()=>this.panel();h.insertBefore(b,h.querySelector('.salir'));this.b=b;await this.cargar()},
 async cargar(){try{const r=await fetch('/api/notificaciones',{headers:{Authorization:'Bearer '+S.t}});if(!r.ok)return;const d=await r.json();this.items=d.items;this.pintar(d.no_leidas)}catch(e){}},
 pintar(n){this.n=n;if(!this.b)return;const s=this.b.querySelector('.badge');s.hidden=!n;s.textContent=n>99?'99+':n},
 nueva(x){if(!x)return;this.items=[{...x,ts:new Date().toISOString(),leida:0},...this.items].slice(0,60);this.pintar(this.n+1);toast('🔔 '+x.titulo+(x.cuerpo?': '+x.cuerpo:''));
  if(document.hidden&&window.Notification&&Notification.permission==='granted'){try{new Notification(x.titulo,{body:x.cuerpo,icon:'/icono.svg',tag:'c3-'+x.id})}catch(e){}}},
 panel(){const permiso=window.Notification?Notification.permission:'no';
  abrirModal(`<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">Notificaciones</h3><button class="chico sec" onclick="cerrarModal()">Cerrar</button></div>
  ${permiso==='default'?'<div class="aviso" style="margin-top:10px">Activa los avisos para enterarte aunque no tengas la app abierta. <button class="chico" onclick="pedirPermisoNotif()">Activar avisos</button></div>':permiso==='denied'?'<div class="aviso" style="margin-top:10px">Los avisos del sistema están bloqueados en este navegador. Puedes activarlos en la configuración del sitio.</div>':''}
  <div class="acciones" style="margin:10px 0"><button class="chico sec" onclick="CAMP.leer()">Marcar todas como leídas</button></div>
  <div class="notifs">${this.items.map(x=>`<div class="notif ${x.leida?'':'nueva'}" onclick="CAMP.ir(${x.id},${x.ticket_id||'null'},'${x.tipo}')"><b>${esc(x.titulo)}</b><br><span>${esc(x.cuerpo||'')}</span><br><small>${fechaL(x.ts)}</small></div>`).join('')||'<p>Sin notificaciones.</p>'}</div>`)},
 async leer(ids){try{await fetch('/api/notificaciones/leer',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.t},body:JSON.stringify({ids:ids||[]})})}catch(e){}
  if(!ids){this.items.forEach(x=>x.leida=1);this.pintar(0);cerrarModal()}else{this.items.forEach(x=>{if(ids.includes(x.id)&&!x.leida){x.leida=1;this.n=Math.max(0,this.n-1)}});this.pintar(this.n)}},
 ir(id,tid,tipo){this.leer([id]);cerrarModal();if(this.abrir)this.abrir(tid,tipo)}};
// Notificaciones push (con la app cerrada): Android y computadora; en iPhone solo con la app instalada en la pantalla de inicio
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from([...b].map(c=>c.charCodeAt(0)))};
async function activarPush(){try{if(!('serviceWorker'in navigator)||!('PushManager'in window)||!window.Notification||Notification.permission!=='granted')return;
 const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;const r=await fetch('/api/push/clave',{headers:{Authorization:'Bearer '+S.t}});const {clave}=await r.json();if(!clave)return;
 let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(clave)});
 await fetch('/api/push/suscribir',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.t},body:JSON.stringify({subscription:sub.toJSON()})})}catch(e){console.warn('push',e)}}
function pedirPermisoNotif(){try{if(window.Notification&&Notification.permission==='default')Notification.requestPermission().then(p=>{if(p==='granted'){activarPush();toast('Avisos activados')}cerrarModal()});else activarPush()}catch(e){}}
// MIS INGRESOS / TRABAJOS ASIGNADOS (técnico y vista del administrador)
function htmlIngresos(d,clickFn){const r=d.resumen,fila=(t,c)=>`<tr ${clickFn?`class="click" onclick="${clickFn}(${t.id})"`:''}><td><b>${esc(t.folio)}</b></td><td>${esc(t.cliente_nombre)}</td><td>${esc(t.tipo_proyecto_txt||'')}</td><td>${c?fechaL(t.fecha_conclusion,false):chipEstado(t.estado,t.estado_txt)}</td><td style="text-align:right;white-space:nowrap"><b>${moneda(t.monto)}</b></td></tr>`;
 return `<div class="card tabla-scroll"><h4>A. TRABAJOS PENDIENTES · ${r.total_pendientes}</h4><table><tr><th>Ticket</th><th>Cliente</th><th>Tipo de servicio</th><th>Estatus</th><th style="text-align:right">Monto asignado</th></tr>${d.pendientes.map(t=>fila(t,false)).join('')||'<tr><td colspan="5">Sin trabajos pendientes</td></tr>'}</table></div>
 <div class="card tabla-scroll"><h4>B. TRABAJOS CONCLUIDOS · ${r.total_concluidos}</h4><table><tr><th>Ticket</th><th>Cliente</th><th>Tipo de servicio</th><th>Fecha de conclusión</th><th style="text-align:right">Monto</th></tr>${d.concluidos.map(t=>fila(t,true)).join('')||'<tr><td colspan="5">Sin trabajos concluidos</td></tr>'}</table></div>
 <div class="card resumen-ing"><h4>RESUMEN</h4><dl><dt>Total de trabajos pendientes</dt><dd>${r.total_pendientes}</dd><dt>Total de trabajos concluidos</dt><dd>${r.total_concluidos}</dd>
 <dt>Importe acumulado de trabajos pendientes</dt><dd>${moneda(r.importe_pendientes)}</dd><dt>Importe acumulado de trabajos concluidos</dt><dd>${moneda(r.importe_concluidos)}</dd>
 <dt class="tot">Total general de ingresos asignados</dt><dd class="tot">${moneda(r.total_general)}</dd></dl><small style="color:var(--muted)">Importes en pesos mexicanos (MXN). Se actualiza solo cuando cambia el estatus de los tickets. Cada importe cuenta una sola vez por ticket y técnico.</small></div>`}
