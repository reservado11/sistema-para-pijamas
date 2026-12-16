import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn,spawnSync } from 'node:child_process';
import { mkdtemp,rm,readFile,mkdir } from 'node:fs/promises';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const script=fileURLToPath(new URL('./servidor.mjs',import.meta.url));
const p1='reemplazar mañana 123',p2='temporal test 123';
function server(path){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[script],{env:{...process.env,PIJAMAS_DATOS:path,PORT:'0'}});
  let text='',stderr='',ready=false;
  const timeout=setTimeout(()=>{child.kill();reject(new Error('No arrancó el sistema. '+stderr))},7500);
  child.stderr.on('data',c=>stderr+=c);
  child.on('exit',c=>{if(!ready){clearTimeout(timeout);reject(Error('El servidor cerró: '+c+' '+stderr))}});
  child.on('error',reject);
  child.stdout.on('data',c=>{
   text+=c;const origin=text.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
   if(origin&&text.includes('pulsa Ctrl+C')&&!ready){ready=true;clearTimeout(timeout);resolve({child,origin,link:text.split(/\r?\n/).find(x=>x.startsWith(origin+'/#inicio=')),key:text.match(/en este equipo\): (\S+)/)?.[1]})}
  });
 });
}
function agent(s){
 let cookie='';
 return async (action,x,expected=200)=>{
  const opts={headers:cookie?{Cookie:cookie}:{}};
  if(x!==undefined){opts.method='POST';opts.body=JSON.stringify(x);Object.assign(opts.headers,{'Content-Type':'application/json','X-Pijamas':'local',Origin:s.origin})}
  const r=await fetch(s.origin+'/api/'+action,opts);
  if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const j=await r.json();
  assert.equal(r.status,expected,action+': '+JSON.stringify(j));return j;
 };
}
async function stop(s){if(s?.child.exitCode===null)await new Promise(ok=>{s.child.once('exit',ok);s.child.kill()})}
test('Compra parcial → catálogo → pedido → cobro → guía → despacho; permisos y persistencia',async()=>{
 const path=await mkdtemp(join(tmpdir(),'pijamas-e2e-'));let s;
 try{
  s=await server(path);let api=agent(s);
  const html=await fetch(s.origin);assert.equal(html.status,200);assert.match(await html.text(),/app.js/);
  assert.equal((await api('session')).setup,true);await api('overview',undefined,401);
  const setup={key:s.key,store:'Pijamas de prueba',name:'Camila de prueba',login:'adminprueba',password:p1};
  await api('setup',{...setup,key:'incorrecta'},403);await api('setup',{...setup,key:' '+s.key+' '});
  assert.equal((await api('session')).user.role,'admin');await api('setup',setup,409);
  const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jT1sAAAAASUVORK5CYII=';
  const {id:model}=await api('model',{kind:'Corta',name:'Luna',photo});await api('variant',{model,size:'M',price:28000});
  const v=(await api('overview')).variants[0];assert.equal(v.has_photo,1);
  const buy={ref:'prueba-compra-00001',supplier:'Mayorista ejemplo',doc:'F-123',guide:'',shipping:12000,extra:0,discount:0,paid:60000,lines:[{variant:v.id,qty:6,cost:18000}]};
  const p=await api('purchase',buy);assert.equal((await api('purchase',buy)).id,p.id);
  assert.equal((await api('overview')).variants[0].available,0);assert.equal((await api('overview')).variants[0].incoming,6);
  let info=await api('purchase/'+p.id);assert.equal(info.total,120000);assert.equal(info.paid,60000);
  await api('receive',{purchase:p.id,line:info.lines[0].id,qty:4});
  await api('receive',{purchase:p.id,line:info.lines[0].id,qty:3},400);
  await api('purchasepay',{id:p.id,amount:60000});await api('purchasepay',{id:p.id,amount:1},400);
  await api('purchaseguide',{id:p.id,guide:'ENT-001'});
  info=await api('purchase/'+p.id);assert.equal(info.lines[0].received,4);assert.equal(info.paid,120000);assert.equal(info.guide,'ENT-001');
  const c=await api('customer',{name:'Cliente de prueba',phone:'3000000000'});
  const order={ref:'prueba-pedido-00001',customer:c.id,phone:'',address:'Calle ficticia',city:'Cali',delivery:'carrier',freight:8000,lines:[{variant:v.id,qty:2}]};
  await api('order',{...order,customer:999},404);const o=await api('order',order);
  assert.equal((await api('order',order)).id,o.id);
  let item=(await api('overview')).variants[0];assert.equal(item.incoming,2);assert.equal(item.available,2);assert.equal(item.reserved,2);
  await api('order',{...order,ref:'prueba-pedido-00002',lines:[{variant:v.id,qty:3}]},409);
  const o2=await api('order',{...order,ref:'prueba-pedido-00003',delivery:'pickup',address:'No se conserva',freight:1500,lines:[{variant:v.id,qty:1}]});
  assert.equal((await api('order/'+o2.id)).address,'');assert.equal((await api('order/'+o2.id)).freight,null);
  await api('cancel',{id:o2.id});assert.equal((await api('overview')).variants[0].available,2);
  await api('fulfill',{id:o.id},409);await api('pay',{id:o.id,method:'Efectivo',received:55000},400);
  const cash=await api('pay',{id:o.id,method:'Efectivo',received:65000});assert.equal(cash.change,9000);
  await api('pay',{id:o.id,method:'Efectivo',received:65000},409);
  await api('fulfill',{id:o.id},400);await api('guide',{id:o.id,carrier:'Transportadora ficticia',guide:'SAL-001'});
  let sale=await api('order/'+o.id);assert.equal(sale.total,56000);assert.equal(sale.freight,8000);assert.equal(sale.paid_name,'Camila de prueba');assert.equal(sale.change_due,9000);
  await api('fulfill',{id:o.id});await api('fulfill',{id:o.id},409);
  let snapshot=await api('overview');assert.equal(snapshot.variants[0].stock,2);assert.equal(snapshot.variants[0].reserved,0);
  await api('team',undefined,403);await api('unlock',{password:'equivocada'},403);await api('unlock',{password:p1});
  await api('user',{name:'Vendedora ejemplo',login:'venta1',password:p2,role:'staff'});const team=await api('team');assert.equal(team.length,2);
  await api('lock',{});await api('team',undefined,403);
  const staff=agent(s);await staff('login',{login:'venta1',password:p2});await staff('overview',undefined,403);
  await staff('password',{old:p2,password:'definitiva test 123'});await staff('overview');await staff('team',undefined,403);
  assert.equal((await staff('overview')).purchases.length,0);await staff('model',{name:'No se guarda',kind:'Corta'},403);
  await api('unlock',{password:p1});await api('user-update',{id:team[1].id,role:'staff',active:false});await staff('overview',undefined,401);
  await stop(s);s=await server(path);api=agent(s);assert.equal((await api('session')).setup,false);
  await api('login',{login:'adminprueba',password:p1});sale=await api('order/'+o.id);assert.equal(sale.state,'done');assert.equal(sale.guide,'SAL-001');assert.equal(sale.history.length,4);
 }finally{await stop(s);await rm(path,{recursive:true,force:true})}
});

test('Enlace local completa la primera cuenta sin copiar la clave a un campo',async()=>{
 const path=await mkdtemp(join(tmpdir(),'pijamas-enlace-'));let s;
 try{
  s=await server(path);
  const location=new URL(s.link);
  assert.equal(location.origin,s.origin);assert.equal(location.hash,'#inicio='+s.key);
  const send=agent(s), calls={};
  const app={innerHTML:'',addEventListener(name,fn){calls[name]=fn}};
  const fields={'#app':app,'#aviso':{},'#ticket':{}};
  const js=await readFile(new URL('./public/app.js',import.meta.url),'utf8');
  const sandbox=vm.createContext({
   document:{querySelector:k=>fields[k]},window:{location,history:{replaceState(_state,_title,url){location.href=new URL(url,location).href}}},
   FormData:class{constructor(f){return Object.entries(f.values)}},
   crypto,Intl,Date, setTimeout, clearTimeout,
   fetch:async (url,opts={})=>({ok:true,json:()=>send(url.slice(5),opts.body?JSON.parse(opts.body):undefined)})
  });
  vm.runInContext(js.replace(/start\(\)\.catch\(e=>\{app\.innerHTML=.*\n?$/,''),sandbox);
  await vm.runInContext('start()',sandbox);
  assert.equal(location.hash,'');assert.match(app.innerHTML,/Código de inicio cargado/);assert.ok(!app.innerHTML.includes(s.key));
  await calls.submit({preventDefault(){},target:{dataset:{form:'setup'},querySelector:()=>({disabled:false,isConnected:true}),values:{name:'Perfil de prueba',store:'Tienda de prueba',login:'adminprueba',password:p1}}});
  const {user,setup}=await send('session');assert.equal(setup,false);assert.equal(user.role,'admin');assert.match(app.innerHTML,/Tienda de prueba/);
 }finally{await stop(s);await rm(path,{recursive:true,force:true})}
});

test('360 pedidos: busca el primero, pagina los demás y conserva todo tras reiniciar',async()=>{
 const path=await mkdtemp(join(tmpdir(),'pijamas-volumen-'));let s;
 try{
  s=await server(path);let api=agent(s);
  await api('setup',{key:s.key,store:'Tienda de prueba',name:'Administradora',login:'adminprueba',password:p1});
  const model={kind:'Corta',name:'Estampado de prueba',size:'M',price:28000,qty:350,ref:'producto-stock-00001'};
  const v=await api('product',model);await api('product',model,409);
  let item=(await api('overview')).variants[0];assert.equal(item.available,350);assert.equal(item.size,'M');
  const entry={variant:v.variant,qty:20,reason:'Inventario existente',ref:'entrada-existencias-00001'};
  assert.equal((await api('stock-in',entry)).available,370);assert.equal((await api('stock-in',entry)).available,370);
  await api('stock-in',{...entry,qty:30},409);
  const a=await api('customer',{name:'Cliente Antiguo',phone:'3000000000'});
  const b=await api('customer',{name:'Cliente Nuevo',phone:''});
  for(let i=1;i<=360;i++){
   await api('order',{ref:'pedido-volumen-'+String(i).padStart(6,'0'),customer:i===1?a.id:b.id,delivery:'pickup',lines:[{variant:v.variant,qty:1}]});
  }
  await api('pay',{id:1,method:'Nequi'});await api('fulfill',{id:1});await api('cancel',{id:2});
  let snapshot=await api('overview');assert.equal(snapshot.orders.length,6);assert.equal(snapshot.summary.total,360);assert.equal(snapshot.summary.unpaid,358);
  item=snapshot.variants[0];assert.equal(item.stock,369);assert.equal(item.reserved,358);assert.equal(item.available,11);
  const ids=[];
  for(let i=1;i<=15;i++){
   const page=await api('orders?page='+i);
   assert.equal(page.total,360);assert.equal(page.pages,15);assert.ok(page.rows.length<=25);
   assert.ok(page.rows.every(x=>!('phone' in x)&&!('address' in x)));
   ids.push(...page.rows.map(r=>r.id));
  }
  assert.deepEqual(ids,Array.from({length:360},(_,i)=>360-i));
  assert.equal((await api('orders?q=%231')).rows[0].id,1);
  assert.equal((await api('orders?q=antiguo&state=done')).total,1);
  assert.equal((await api('orders?state=cancelled')).rows[0].id,2);
  assert.equal((await api('orders?state=unpaid')).total,358);
  assert.equal((await api('orders?q=nombre-inexistente')).total,0);
  assert.equal((await api('order/1')).lines.length,1);
  await stop(s);s=await server(path);api=agent(s);
  await api('login',{login:'adminprueba',password:p1});
  assert.equal((await api('orders?page=15')).rows.at(-1).id,1);
  assert.equal((await api('overview')).summary.total,360);
  await api('unlock',{password:p1});await api('user',{name:'Cajera',login:'ventas2',password:p2,role:'staff'});
  const staff=agent(s);await staff('login',{login:'ventas2',password:p2});await staff('password',{old:p2,password:'definitiva test 456'});
  await staff('stock-in',{...entry,ref:'entrada-unica-00002'},403);await staff('product',{...model,name:'No permitido'},403);
  assert.equal((await staff('orders')).total,360);
 }finally{await stop(s);await rm(path,{recursive:true,force:true})}
});

test('Copia los datos y la contraseña a una nueva instalación sin tocar la anterior',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'pijamas-importar-'));
 const old=join(temp,'Pijamas-Local'), oldData=join(old,'datos'), next=join(temp,'datos-v2');
 let s;
 try{
  await mkdir(oldData,{recursive:true});
  s=await server(oldData);let api=agent(s);
  await api('setup',{key:s.key,store:'Tienda anterior',name:'Administradora',login:'adminprueba',password:p1});
  const v=await api('product',{kind:'Larga',name:'Modelo anterior',size:'S',price:38000,qty:5,ref:'modelo-anterior-00001'});
  const c=await api('customer',{name:'Cliente anterior',phone:''});
  await api('order',{ref:'venta-anterior-00001',customer:c.id,delivery:'pickup',lines:[{variant:v.variant,qty:1}]});
  await stop(s);s=null;
  const original=await readFile(join(oldData,'pijamas.sqlite'));
  const importer=fileURLToPath(new URL('./importar-datos.mjs',import.meta.url));
  const env={...process.env,PIJAMAS_DATOS:next};
  function copy(){return spawnSync(process.execPath,[importer,old],{env,encoding:'utf8'})}
  const outcome=copy();assert.equal(outcome.status,0,outcome.stderr);assert.match(outcome.stdout,/Pedidos: 1/);
  assert.ok(original.equals(await readFile(join(oldData,'pijamas.sqlite'))));
  assert.equal(copy().status,1);
  s=await server(next);api=agent(s);
  await api('login',{login:'adminprueba',password:p1});
  const snap=await api('overview');assert.equal(snap.summary.total,1);assert.equal(snap.variants[0].available,4);
 }finally{await stop(s);await rm(temp,{recursive:true,force:true})}
});
