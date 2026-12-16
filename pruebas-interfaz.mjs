import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const file=await readFile(new URL('./public/app.js',import.meta.url),'utf8');
const screenSize=await readFile(new URL('./public/estilo.css',import.meta.url),'utf8');
test('Vistas: cliente primero, efectivo, comprobante, perfiles y costos',()=>{
 const app={innerHTML:'',addEventListener(){}},ticket={innerHTML:''},m={'#app':app,'#aviso':{},'#ticket':ticket};
 let printed=0;
 const sandbox=vm.createContext({document:{querySelector:s=>m[s]??null},window:{location:{hash:''},print(){printed++}},crypto,Intl,Date});
 vm.runInContext(file.replace(/start\(\)\.catch\(e=>\{app\.innerHTML=.*\n?$/,''),sandbox);
 const run=code=>vm.runInContext(code,sandbox);
 run(`
 session={store:'Pijamas & prueba',user:{id:1,name:'Persona de prueba',role:'admin'}};
 data={variants:[{id:1,model_id:1,kind:'Corta',name:'Luna',size:'M',price:28000,stock:4,available:4,reserved:0,incoming:2}], models:[{id:1,kind:'Corta',name:'Luna',has_photo:1}],customers:[{id:1,name:'Cliente de prueba',phone:'3000000000'}],purchases:[],orders:[]};
 screen='venta';render();
 `);
 assert.match(app.innerHTML,/Seleccionar cliente/);assert.doesNotMatch(app.innerHTML,/Tipo de entrega|Flete al recibir/);
 run("person=1;saleFields={delivery:'local'};saleModel=1;render()");
 assert.match(app.innerHTML,/Dirección/);assert.match(app.innerHTML,/Flete al recibir/);assert.match(app.innerHTML,/src="\/api\/photo\/1"/);
 run("saleFields={delivery:'pickup'};render()");assert.doesNotMatch(app.innerHTML,/name="address"/);
 run(`
 view={id:1,customer:'Cliente & prueba',created:'2026-12-14T12:00:00Z',state:'open',delivery:'carrier',total:91000,freight:8000,lines:[{label:'Corta Luna M',price:28000,qty:2},{label:'Larga Nubes L',price:35000,qty:1}],history:[]};
 screen='pedido';draftPayment='Efectivo';render();
 `);
 assert.match(app.innerHTML,/Efectivo recibido/);assert.match(app.innerHTML,/Confirmar pago e imprimir/);
 run("draftPayment='Nequi';render()");assert.match(app.innerHTML,/id="cash" class="stack" hidden/);assert.doesNotMatch(app.innerHTML,/Confirmar pago e imprimir/);
 run("view.paid_at=view.created;view.method='Efectivo';view.paid_name='Persona de prueba';view.received=100000;view.change_due=9000;render();print(view)");
 assert.equal(printed,1);assert.match(ticket.innerHTML,/\$91\.000/);assert.match(ticket.innerHTML,/\$100\.000/);assert.match(ticket.innerHTML,/\$9\.000/);assert.match(ticket.innerHTML,/Flete aparte, al recibir/);assert.match(ticket.innerHTML,/Pijamas &amp; prueba/);
 assert.match(screenSize,/@page\{size:80mm/);
 run("screen='equipo';render()");assert.match(app.innerHTML,/Tu contraseña de administración/);assert.doesNotMatch(app.innerHTML,/Crear perfil/);
 run("team=[{id:1,name:'Prueba',role:'admin',active:1,login:'adminprueba'}];render()");assert.match(app.innerHTML,/Crear perfil/);
 run("screen='compra';render()");assert.match(app.innerHTML,/Costo unitario/);assert.match(app.innerHTML,/Pagado hasta hoy/);
});

test('Inventario editable y pedidos paginados muestran el siguiente paso',()=>{
 const app={innerHTML:'',addEventListener(){}};
 const sandbox=vm.createContext({document:{querySelector:s=>s==='#app'?app:{}},window:{location:{hash:''}},crypto,Intl,Date});
 vm.runInContext(file.replace(/start\(\)\.catch\(e=>\{app\.innerHTML=.*\n?$/,''),sandbox);
 const run=x=>vm.runInContext(x,sandbox);
 run(`
 session={store:'Tienda de prueba',user:{id:1,name:'Administradora',role:'admin'}};
 data={summary:{open:350,unpaid:320},variants:[{id:1,model_id:1,size:'L',price:38000,available:0,reserved:0,incoming:2}],models:[{id:1,kind:'Larga',name:'Modelo A',has_photo:0}],orders:[],customers:[{id:1,name:'Comprador'}]};
 screen='inventario';render();
 `);
 assert.match(app.innerHTML,/Agregar producto/);
 assert.match(app.innerHTML,/Unidades que tienes/);
 assert.match(app.innerHTML,/Cargar existencias o editar/);
 run("stockModel=1;render()");assert.match(app.innerHTML,/Sumar unidades/);assert.match(app.innerHTML,/Confirmar recepción/);
 run("screen='venta';person=1;render()");assert.match(app.innerHTML,/Sin existencias/);assert.doesNotMatch(app.innerHTML,/Elegir talla/);
 run("data.variants[0].available=3;saleModel=1;render()");assert.match(app.innerHTML,/3 disponibles/);assert.match(app.innerHTML,/Agregar al pedido/);
 run("screen='pedidos';orderResult={rows:[{id:335,created:'2026-12-14T12:00:00Z',customer:'Persona',delivery:'pickup',total:38000,state:'open'}],total:360,page:2,pages:15,size:25};render()");
 assert.match(app.innerHTML,/Página 2 de 15/);assert.match(app.innerHTML,/Número, cliente o guía/);assert.match(app.innerHTML,/#335/);
});
