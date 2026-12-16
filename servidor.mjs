import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, chmodSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const home=dirname(fileURLToPath(import.meta.url));
const data=resolve(process.env.PIJAMAS_DATOS || resolve(home,'datos'));
mkdirSync(data,{recursive:true,mode:0o700});
const dbfile=resolve(data,'pijamas.sqlite');
const db=new DatabaseSync(dbfile);
try{chmodSync(dbfile,0o600)}catch{}
db.exec(`
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,login TEXT NOT NULL UNIQUE,secret TEXT NOT NULL,role TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,must INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY,name TEXT NOT NULL,phone TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS models(id INTEGER PRIMARY KEY,name TEXT NOT NULL,kind TEXT NOT NULL,photo TEXT NOT NULL DEFAULT '',UNIQUE(name,kind));
CREATE TABLE IF NOT EXISTS variants(id INTEGER PRIMARY KEY,model_id INTEGER NOT NULL REFERENCES models(id),size TEXT NOT NULL,price INTEGER NOT NULL,stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0),UNIQUE(model_id,size));
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY,ref TEXT NOT NULL UNIQUE,created TEXT NOT NULL,actor INTEGER NOT NULL REFERENCES users(id),supplier TEXT NOT NULL,doc TEXT NOT NULL,guide TEXT NOT NULL,shipping INTEGER NOT NULL,extra INTEGER NOT NULL,discount INTEGER NOT NULL,total INTEGER NOT NULL,paid INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS buy_lines(id INTEGER PRIMARY KEY,purchase_id INTEGER NOT NULL REFERENCES purchases(id),variant_id INTEGER NOT NULL REFERENCES variants(id),label TEXT NOT NULL,qty INTEGER NOT NULL,cost INTEGER NOT NULL,received INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,ref TEXT NOT NULL UNIQUE,created TEXT NOT NULL,actor INTEGER NOT NULL REFERENCES users(id),customer_id INTEGER NOT NULL REFERENCES customers(id),recipient TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,city TEXT NOT NULL,area TEXT NOT NULL,note TEXT NOT NULL,delivery TEXT NOT NULL,freight INTEGER,carrier TEXT NOT NULL DEFAULT '',guide TEXT NOT NULL DEFAULT '',total INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'open',method TEXT,received INTEGER,change_due INTEGER,paid_at TEXT,paid_by INTEGER REFERENCES users(id),fulfilled_at TEXT,fulfilled_by INTEGER REFERENCES users(id));
CREATE TABLE IF NOT EXISTS sells(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders(id),variant_id INTEGER NOT NULL REFERENCES variants(id),label TEXT NOT NULL,qty INTEGER NOT NULL,price INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT NOT NULL,actor INTEGER NOT NULL REFERENCES users(id),entity TEXT NOT NULL,target INTEGER NOT NULL,action TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stock_entries(ref TEXT PRIMARY KEY, variant_id INTEGER NOT NULL REFERENCES variants(id), qty INTEGER NOT NULL CHECK(qty>0));
CREATE INDEX IF NOT EXISTS order_state_paid ON orders(state,paid_at,id);
CREATE INDEX IF NOT EXISTS order_events ON events(entity,target,id);
CREATE INDEX IF NOT EXISTS sell_order ON sells(order_id,id);
CREATE INDEX IF NOT EXISTS sells_variant ON sells(variant_id);
CREATE INDEX IF NOT EXISTS buys_variant ON buy_lines(variant_id);
`);
const all=(q,...p)=>db.prepare(q).all(...p), get=(q,...p)=>db.prepare(q).get(...p), run=(q,...p)=>db.prepare(q).run(...p);
const now=()=>new Date().toISOString(), token=()=>randomBytes(24).toString('base64url');
const setupKey=token();
const assert=(ok,message,status=400)=>{if(!ok)throw Object.assign(new Error(message),{status})};
const str=(x,max=150)=>typeof x==='string'?x.trim().slice(0,max):'';
const needed=(x,label,max)=>{x=str(x,max);assert(x,`Completa ${label}.`);return x};
const number=(x,label,min=0,max=1000000000)=>{assert(Number.isSafeInteger(x)&&x>=min&&x<=max,`Revisa ${label}.`);return x};
const id=x=>number(x,'el identificador',1);
const code=x=>{x=str(x,64);assert(/^[a-zA-Z0-9_-]{12,64}$/.test(x),'Recarga la pantalla y vuelve a intentar.');return x};
const login=x=>{x=str(x,48).toLowerCase();assert(/^[a-z0-9_.-]{3,48}$/.test(x),'Usa un usuario de 3 a 48 caracteres: letras sin tildes, números o . _ -');return x};
const strong=p=>{assert(typeof p==='string'&&p.length>=10&&p.length<=128,'Usa una contraseña de 10 a 128 caracteres.');return p};
function hash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,32).toString('hex')}
const dummy=hash(token());
function equal(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))}
function verify(p,h){if(typeof p!=='string'||p.length>128)return false;const [s,t]=h.split(':');return equal(scryptSync(p,s,32).toString('hex'),t)}
function tx(fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}
const track=(u,e,target,action)=>run('INSERT INTO events(at,actor,entity,target,action) VALUES(?,?,?,?,?)',now(),u.id,e,target,action);
const variantsSql=`
SELECT v.id,v.size,v.price,v.stock,m.name,m.kind,m.id model_id, length(m.photo)>0 has_photo,
COALESCE((SELECT sum(s.qty) FROM sells s JOIN orders o ON o.id=s.order_id WHERE s.variant_id=v.id AND o.state='open'),0) reserved,
COALESCE((SELECT sum(b.qty-b.received) FROM buy_lines b WHERE b.variant_id=v.id),0) incoming
FROM variants v JOIN models m ON m.id=v.model_id`;
function variant(k){return get(variantsSql+' WHERE v.id=?',k)}
const label=v=>`${v.kind} · ${v.name} · ${v.size}`;
const orderList='SELECT o.id,o.created,o.delivery,o.total,o.state,o.paid_at,c.name customer FROM orders o JOIN customers c ON c.id=o.customer_id';
function order(k){return get('SELECT o.*,c.name customer,a.name created_name,p.name paid_name,f.name fulfilled_name FROM orders o JOIN customers c ON c.id=o.customer_id JOIN users a ON a.id=o.actor LEFT JOIN users p ON p.id=o.paid_by LEFT JOIN users f ON f.id=o.fulfilled_by WHERE o.id=?',k)}
function orderPage(search){
 const q=str(search.get('q'),100), state=str(search.get('state'),24), rawPage=Number(search.get('page')??1), size=25;
 const rules=new Map([
  ['all',''],['unpaid',"o.state='open' AND o.paid_at IS NULL"],['paid',"o.state='open' AND o.paid_at IS NOT NULL"],
  ['done',"o.state='done'"],['cancelled',"o.state='cancelled'"]
 ]);
 assert(!state||rules.has(state),'Elige un estado válido.');
 const parts=[], params=[];
 if(rules.get(state))parts.push(rules.get(state));
 if(q){
  const n=q.match(/^#?([0-9]+)$/);
  if(n&&Number.isSafeInteger(Number(n[1]))){parts.push('(o.id=? OR instr(lower(o.guide),lower(?))>0)');params.push(Number(n[1]),n[1]);}
  else{parts.push('(instr(lower(c.name),lower(?))>0 OR instr(lower(o.guide),lower(?))>0)');params.push(q,q);}
 }
 const where=parts.length?' WHERE '+parts.join(' AND '):'';
 const total=get('SELECT count(*) AS n FROM orders o JOIN customers c ON c.id=o.customer_id'+where,...params).n;
 const pages=Math.max(1,Math.ceil(total/size)), page=Number.isSafeInteger(rawPage)?Math.max(1,Math.min(pages,rawPage)):1;
 return {rows:all(orderList+where+' ORDER BY o.id DESC LIMIT ? OFFSET ?',...params,size,(page-1)*size),total,page,pages,size};
}
function addStock(u,k,qty,reason,ref){
 const previous=get('SELECT variant_id,qty FROM stock_entries WHERE ref=?',ref);
 if(previous){assert(previous.variant_id===k&&previous.qty===qty,'Esta entrada ya fue registrada.',409);return}
 run('INSERT INTO stock_entries(ref,variant_id,qty) VALUES(?,?,?)',ref,k,qty);
 run('UPDATE variants SET stock=stock+? WHERE id=?',qty,k);
 track(u,'stock',k,'Ingresó '+qty+' · '+reason);
}
function purchases(k=null){const q=`SELECT b.*,u.name actor_name FROM purchases b JOIN users u ON b.actor=u.id`;return k===null?all(q+' ORDER BY b.id DESC'):get(q+' WHERE b.id=?',k)}
const sessions=new Map();const limits=new Map();
function throttle(key){const t=Date.now();let z=limits.get(key);if(!z||z.until<t){z={count:0,until:t+60000};limits.set(key,z)}assert(++z.count<=12,'Demasiados intentos. Espera un minuto.',429)}
const gc=setInterval(()=>{const t=Date.now();for(const [k,v] of sessions)if(v.until<t)sessions.delete(k);for(const [k,v] of limits)if(v.until<t)limits.delete(k)},60000);gc.unref();
function sid(req){return (req.headers.cookie||'').match(/(?:^|;\s*)pijama_sesion=([A-Za-z0-9_-]+)/)?.[1]}
function current(req){const s=sessions.get(sid(req));if(!s||s.until<Date.now())return null;const u=get('SELECT id,name,login,role,active,must FROM users WHERE id=?',s.id);return u?.active?{u,s}:null}
function session(res,u){const t=token();sessions.set(t,{id:u.id,until:Date.now()+8*3600000,admin:0});res.setHeader('Set-Cookie',`pijama_sesion=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`)}
const admin=u=>assert(u.role==='admin','Esta sección es solo para administración.',403);
function management(u,s){admin(u);assert(s.admin>Date.now(),'Confirma tu contraseña para administrar perfiles.',403)}
function photo(x){
 if(x===''||x==null)return '';assert(typeof x==='string'&&x.length<=1400000,'La foto es demasiado pesada.');
 const a=x.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);assert(a,'Sube una foto JPG, PNG o WebP.');
 const b=Buffer.from(a[2],'base64'); const marks=a[1]==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:a[1]==='image/png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
 assert(marks,'La imagen no coincide con el formato indicado.');return x;
}
function body(req){return new Promise((ok,no)=>{let size=0,parts=[];req.on('data',s=>{size+=s.length;if(size>1550000){parts=[];no(Object.assign(new Error('Archivo o formulario demasiado grande.'),{status:413}))}else parts.push(s)});req.on('end',()=>{if(size>1550000)return;try{const x=JSON.parse(Buffer.concat(parts).toString('utf8')||'{}');assert(x&&typeof x==='object'&&!Array.isArray(x),'Formulario inválido.');ok(x)}catch(e){no(Object.assign(new Error('Formulario inválido.'),{status:400}))}});req.on('error',no)})}
const statics=new Map([['/',['index.html','text/html; charset=utf-8']],['/app.js',['app.js','text/javascript; charset=utf-8']],['/estilo.css',['estilo.css','text/css; charset=utf-8']]]);
const maps=new Map([...statics].map(([k,[f,m]])=>[k,[readFileSync(resolve(home,'public',f)),m]]));
const port=Number(process.env.PORT||4317);
const server=http.createServer(async(req,res)=>{
res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
try{
 const actual=server.address().port;const host=req.headers.host;
 assert(host===`127.0.0.1:${actual}`||host===`localhost:${actual}`,'Acceso solo local.',403);
 const origin=req.headers.origin;
 if(req.method!=='GET'){assert(origin===`http://${host}`&&req.headers['x-pijamas']==='local'&&req.headers['content-type']?.startsWith('application/json'),'Solicitud no autorizada.',403)}
 const url=new URL(req.url,`http://${host}`), path=url.pathname;
 if(req.method==='GET'&&maps.has(path)){const [data,type]=maps.get(path);res.writeHead(200,{'Content-Type':type});return res.end(data)}
 const action=path.slice(5);assert(path.startsWith('/api/'),'Página no encontrada.',404);
 const me=current(req), exists=!!get('SELECT id FROM users LIMIT 1');
 if(req.method==='GET'&&action==='session')return json({user:me?.u??null,setup:!exists,store:get("SELECT v FROM settings WHERE k='store'")?.v??''});
 const x=req.method==='POST'?await body(req):{};
 if(req.method==='POST'&&action==='setup'){
  throttle('setup');assert(!exists&&!get('SELECT id FROM users LIMIT 1'),'La cuenta inicial ya existe.',409);assert(equal(typeof x.key==='string'?x.key.trim():'',setupKey),'La clave de inicio no coincide. Abre el enlace de configuración de la terminal donde está corriendo el sistema.',403);
  const name=needed(x.name,'tu nombre',80), l=login(x.login), h=hash(strong(x.password)), shop=needed(x.store,'el nombre del negocio',80);
  const n=tx(()=>{const r=run("INSERT INTO users(name,login,secret,role) VALUES(?,?,?,'admin')",name,l,h);run("INSERT INTO settings VALUES('store',?)",shop);return Number(r.lastInsertRowid)});session(res,{id:n});return json({ok:true});
 }
 if(req.method==='POST'&&action==='login'){
  throttle('login');const l=login(x.login), u=get('SELECT * FROM users WHERE login=?',l);assert(verify(x.password,u?.secret??dummy)&&u?.active,'Usuario o contraseña incorrectos.',401);sessions.delete(sid(req));session(res,u);return json({ok:true});
 }
 assert(me,'Inicia sesión.',401);const {u,s}=me;
 if(req.method==='POST'&&action==='logout'){sessions.delete(sid(req));res.setHeader('Set-Cookie','pijama_sesion=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json({ok:true})}
 if(req.method==='POST'&&action==='password'){
  throttle('clave'+u.id);const prev=get('SELECT secret FROM users WHERE id=?',u.id).secret;assert(verify(x.old,prev),'La contraseña actual no coincide.',403);assert(!verify(x.password,prev),'La contraseña nueva debe ser distinta.');
  run('UPDATE users SET secret=?,must=0 WHERE id=?',hash(strong(x.password)),u.id);for(const [k,v] of sessions)if(v.id===u.id&&k!==sid(req))sessions.delete(k);s.admin=0;return json({ok:true});
 }
 assert(!u.must,'Cambia tu contraseña temporal para continuar.',403);
 let m;
 if(req.method==='GET'&&(m=action.match(/^photo\/(\d+)$/))){
  const x=get('SELECT photo FROM models WHERE id=?',Number(m[1]))?.photo;
  assert(x,'Foto no encontrada.',404);const z=x.match(/^data:([^;]+);base64,(.*)$/);res.writeHead(200,{'Content-Type':z[1]});return res.end(Buffer.from(z[2],'base64'));
 }
 if(req.method==='GET'&&action==='overview'){
  const rows=all(variantsSql+' ORDER BY m.kind,m.name,v.size').map(v=>({...v,available:v.stock-v.reserved}));
  const summary=get("SELECT COUNT(*) AS total, COUNT(CASE WHEN state='open' THEN 1 END) AS open, COUNT(CASE WHEN state='open' AND paid_at IS NULL THEN 1 END) AS unpaid FROM orders");
  return json({variants:rows,models:all('SELECT id,name,kind,length(photo)>0 has_photo FROM models ORDER BY kind,name'),orders:all(orderList+' ORDER BY o.id DESC LIMIT 6'),summary,customers:all('SELECT * FROM customers ORDER BY name'),purchases:u.role==='admin'?purchases():[]});
 }
 if(req.method==='GET'&&action==='orders')return json(orderPage(url.searchParams));
 if(req.method==='GET'&&(m=action.match(/^order\/(\d+)$/))){
  const k=id(Number(m[1]));const o=order(k);assert(o,'Pedido no encontrado.',404);return json({...o,lines:all('SELECT label,qty,price FROM sells WHERE order_id=? ORDER BY id',k),history:all("SELECT e.at,e.action,u.name FROM events e JOIN users u ON u.id=e.actor WHERE e.entity='order' AND e.target=? ORDER BY e.id",k)});
 }
 if(req.method==='GET'&&(m=action.match(/^purchase\/(\d+)$/))){
  admin(u);const k=id(Number(m[1])),p=purchases(k);assert(p,'Compra no encontrada.',404);return json({...p,lines:all('SELECT * FROM buy_lines WHERE purchase_id=? ORDER BY id',k),history:all("SELECT e.at,e.action,u.name FROM events e JOIN users u ON u.id=e.actor WHERE e.entity='purchase' AND e.target=? ORDER BY e.id",k)});
 }
 if(req.method==='GET'&&action==='team'){management(u,s);return json(all('SELECT id,name,login,role,active,must FROM users ORDER BY id'))}
 assert(req.method==='POST','Ruta no encontrada.',404);
 let result;
 switch(action){
 case 'customer':{const n=needed(x.name,'el nombre del cliente',90), p=str(x.phone,36);result={id:Number(run('INSERT INTO customers(name,phone) VALUES(?,?)',n,p).lastInsertRowid)};break}
 case 'model':{admin(u);const kind=str(x.kind,20);assert(['Corta','Larga'].includes(kind),'Selecciona el tipo de pijama.');
  const n=needed(x.name,'el estampado o modelo',70);assert(!get('SELECT id FROM models WHERE name=? AND kind=?',n,kind),'Ese modelo ya existe. Agrega una talla al modelo existente.',409);
  result={id:Number(run('INSERT INTO models(name,kind,photo) VALUES(?,?,?)',n,kind,photo(x.photo)).lastInsertRowid)};break}
 case 'product':{admin(u);result=tx(()=>{
  const kind=str(x.kind,20), name=needed(x.name,'el modelo o estampado',70), size=needed(x.size,'la talla',20).toUpperCase();
  const price=number(x.price,'el precio de venta',1), qty=number(x.qty,'las unidades que tienes',0,100000);
  assert(['Corta','Larga'].includes(kind),'Selecciona corta o larga.');
  assert(!get('SELECT id FROM models WHERE name=? AND kind=?',name,kind),'Ese modelo ya existe. Agrega una talla o carga existencias en su ficha.',409);
  const model=Number(run('INSERT INTO models(name,kind,photo) VALUES(?,?,?)',name,kind,photo(x.photo)).lastInsertRowid);
  const v=Number(run('INSERT INTO variants(model_id,size,price) VALUES(?,?,?)',model,size,price).lastInsertRowid);
  if(qty)addStock(u,v,qty,'Stock al crear el producto',code(x.ref));
  return {id:model,variant:v};
 });break}
 case 'stock-in':{admin(u);result=tx(()=>{
  const v=variant(id(x.variant));assert(v,'Talla no encontrada.',404);
  const qty=number(x.qty,'las unidades por ingresar',1,100000), reason=needed(x.reason,'el motivo',90);
  addStock(u,v.id,qty,reason,code(x.ref));
  return {available:variant(v.id).stock-v.reserved};
 });break}
 case 'photo':{admin(u);assert(run('UPDATE models SET photo=? WHERE id=?',photo(x.photo),id(x.id)).changes,'Modelo no encontrado.',404);break}
 case 'variant':{admin(u);const k=id(x.model),z=needed(x.size,'la talla',20).toUpperCase(),p=number(x.price,'el precio',1);
  assert(get('SELECT id FROM models WHERE id=?',k),'Modelo no encontrado.',404);
  run('INSERT INTO variants(model_id,size,price) VALUES(?,?,?) ON CONFLICT(model_id,size) DO UPDATE SET price=excluded.price',k,z,p);break}
 case 'purchase':{admin(u);result=tx(()=>{
  const key=code(x.ref);const prev=get('SELECT id FROM purchases WHERE ref=?',key);if(prev)return {id:prev.id};
  assert(Array.isArray(x.lines)&&x.lines.length>0&&x.lines.length<=50,'Agrega al menos una variante.');
  const v=x.lines.map(l=>{const z=variant(id(l.variant));assert(z,'Variante no encontrada.');return {z,qty:number(l.qty,'las unidades',1,10000),cost:number(l.cost,'el costo',0,100000000)}});
  assert(new Set(v.map(a=>a.z.id)).size===v.length,'Combina las filas de la misma variante.');
  const shipping=number(x.shipping,'el envío'),extra=number(x.extra,'los cargos'),discount=number(x.discount,'el descuento');
  const total=number(v.reduce((n,l)=>n+l.qty*l.cost,shipping+extra-discount),'el total de compra',0,1000000000000);
  const paid=number(x.paid,'el abono',0,total);
  const n=Number(run('INSERT INTO purchases(ref,created,actor,supplier,doc,guide,shipping,extra,discount,total,paid) VALUES(?,?,?,?,?,?,?,?,?,?,?)',key,now(),u.id,needed(x.supplier,'el proveedor',90),str(x.doc,100),str(x.guide,100),shipping,extra,discount,total,paid).lastInsertRowid);
  for(const l of v)run('INSERT INTO buy_lines(purchase_id,variant_id,label,qty,cost) VALUES(?,?,?,?,?)',n,l.z.id,label(l.z),l.qty,l.cost);
  track(u,'purchase',n,'Registró la compra');return {id:n}});break}
 case 'receive':{admin(u);tx(()=>{
  const k=id(x.purchase), line=get('SELECT * FROM buy_lines WHERE id=? AND purchase_id=?',id(x.line),k);
  assert(line,'Línea no encontrada.',404);const q=number(x.qty,'las unidades recibidas',1,line.qty-line.received);
  run('UPDATE buy_lines SET received=received+? WHERE id=?',q,line.id);run('UPDATE variants SET stock=stock+? WHERE id=?',q,line.variant_id);
  track(u,'purchase',k,`Recibió ${q} · ${line.label}`);
 });break}
 case 'purchasepay':{admin(u);tx(()=>{const k=id(x.id), p=purchases(k);assert(p,'Compra no encontrada.',404);const n=number(x.amount,'el abono',1,p.total-p.paid);run('UPDATE purchases SET paid=paid+? WHERE id=?',n,k);track(u,'purchase',k,`Registró abono: $${n}`)});break}
 case 'purchaseguide':{admin(u);tx(()=>{const k=id(x.id);assert(run('UPDATE purchases SET guide=? WHERE id=?',needed(x.guide,'la guía',100),k).changes,'Compra no encontrada.',404);track(u,'purchase',k,'Guardó la guía de entrada')});break}
 case 'order':{result=tx(()=>{
  const key=code(x.ref);const old=get('SELECT id FROM orders WHERE ref=?',key);if(old)return {id:old.id};
  const customer=get('SELECT * FROM customers WHERE id=?',id(x.customer));assert(customer,'Elige un cliente.',404);
  const delivery=str(x.delivery,20);assert(['pickup','local','carrier'].includes(delivery),'Elige el tipo de entrega.');const ship=delivery!=='pickup';
  assert(Array.isArray(x.lines)&&x.lines.length>0&&x.lines.length<=50,'Agrega al menos una prenda.');
  const v=x.lines.map(l=>{const z=variant(id(l.variant));assert(z,'Variante no encontrada.');return {z,qty:number(l.qty,'las unidades',1,10000)}});
  assert(new Set(v.map(a=>a.z.id)).size===v.length,'Combina las filas de la misma variante.');
  for(const l of v) assert(l.z.stock-l.z.reserved>=l.qty, `No hay suficiente inventario: ${label(l.z)}.`,409);
  const total=number(v.reduce((n,l)=>n+l.qty*l.z.price,0),'el total de la venta',1,1000000000000);
  const freight=ship&&x.freight!=null?number(x.freight,'el flete',0):null;
  const n=Number(run('INSERT INTO orders(ref,created,actor,customer_id,recipient,phone,address,city,area,note,delivery,freight,total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',key,now(),u.id,customer.id,ship?needed(x.recipient||customer.name,'quien recibe',90):customer.name,ship?needed(x.phone||customer.phone,'el celular',36):'',ship?needed(x.address,'la dirección',140):'',ship?needed(x.city,'la ciudad',80):'',ship?str(x.area,80):'',ship?str(x.note,170):'',delivery,freight,total).lastInsertRowid);
  for(const l of v)run('INSERT INTO sells(order_id,variant_id,label,qty,price) VALUES(?,?,?,?,?)',n,l.z.id,label(l.z),l.qty,l.z.price);
  track(u,'order',n,'Registró el pedido');return {id:n}});break}
 case 'pay':{tx(()=>{
  const k=id(x.id),o=order(k);assert(o?.state==='open'&&!o.paid_at,'Este pedido no admite otro cobro.',409);
  const method=str(x.method,30);assert(['Efectivo','Transferencia','Nequi','Tarjeta'].includes(method),'Elige un medio de pago.');
  const received=method==='Efectivo'?number(x.received,'el efectivo recibido',o.total,1000000000000):o.total;
  run('UPDATE orders SET method=?,received=?,change_due=?,paid_at=?,paid_by=? WHERE id=?',method,received,received-o.total,now(),u.id,k);track(u,'order',k,`Confirmó pago · ${method}`);result={id:k,change:received-o.total};
 });break}
 case 'guide':{tx(()=>{
  const k=id(x.id),o=order(k);assert(o&&o.delivery==='carrier'&&o.state!=='cancelled','La guía solo aplica a envíos por transportadora.');
  run('UPDATE orders SET carrier=?,guide=? WHERE id=?',needed(x.carrier,'la transportadora',90),needed(x.guide,'la guía',100),k);track(u,'order',k,'Guardó la guía de entrega');
 });break}
 case 'fulfill':{tx(()=>{
  const k=id(x.id),o=order(k);assert(o?.state==='open'&&o.paid_at,'Confirma el pago de las prendas antes de enviar o entregar.',409);
  assert(o.delivery!=='carrier'||(o.guide&&o.carrier),'Agrega primero la transportadora y la guía.');
  for(const l of all('SELECT * FROM sells WHERE order_id=?',k))assert(run('UPDATE variants SET stock=stock-? WHERE id=? AND stock>=?',l.qty,l.variant_id,l.qty).changes,'Inventario insuficiente.',409);
  run("UPDATE orders SET state='done',fulfilled_at=?,fulfilled_by=? WHERE id=?",now(),u.id,k);track(u,'order',k,o.delivery==='pickup'?'Entregó el pedido':'Despachó el pedido');
 });break}
 case 'cancel':{tx(()=>{const k=id(x.id);assert(run("UPDATE orders SET state='cancelled' WHERE id=? AND state='open' AND paid_at IS NULL",k).changes,'Solo se cancelan pedidos abiertos que no se han cobrado.',409);track(u,'order',k,'Canceló el pedido sin pago')});break}
 case 'unlock':{admin(u);throttle('admin'+u.id);assert(verify(x.password,get('SELECT secret FROM users WHERE id=?',u.id).secret),'La contraseña no coincide.',403);s.admin=Date.now()+5*60000;break}
 case 'lock':{s.admin=0;break}
 case 'user':{management(u,s);
  const l=login(x.login), n=needed(x.name,'el nombre',80), role=str(x.role,20);assert(['admin','staff'].includes(role),'Rol inválido.');
  const key=hash(strong(x.password));assert(!get('SELECT id FROM users WHERE login=?',l),'Ese usuario ya existe.',409);
  run('INSERT INTO users(name,login,secret,role,must) VALUES(?,?,?,?,1)',n,l,key,role);break}
 case 'user-update':{management(u,s);const k=id(x.id), role=str(x.role,20);assert(k!==u.id,'No puedes cambiar o desactivar tu propio perfil desde aquí.');assert(['admin','staff'].includes(role)&&typeof x.active==='boolean','Perfil inválido.');assert(run('UPDATE users SET role=?,active=? WHERE id=?',role,Number(x.active),k).changes,'Perfil no encontrado.',404);for(const [a,b] of sessions)if(b.id===k)sessions.delete(a);break}
 default:assert(false,'Ruta no encontrada.',404);
 }
 return json(result??{ok:true});
}catch(e){
 if(!e.status)console.error(e);
 if(!res.headersSent)json({error:e.status?e.message:'No se pudo completar. Revisa los datos y vuelve a intentar.'},e.status||500);
}
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'El puerto está ocupado. Cierra la otra ventana de Pijamas.':e.message);process.exitCode=1});
server.listen(port,'127.0.0.1',()=>{
 const origin='http://127.0.0.1:'+server.address().port;
 console.log('PIJAMAS LOCAL · '+origin);
 if(!get('SELECT id FROM users LIMIT 1')){
  console.log('Clave de inicio (solo en este equipo): '+setupKey);
  console.log('Abre este enlace completo para crear tu cuenta:');
  console.log(origin+'/#inicio='+setupKey);
 }
 console.log('Para cerrar, pulsa Ctrl+C.');
});
