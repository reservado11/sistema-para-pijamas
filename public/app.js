const app=document.querySelector('#app'),toast=document.querySelector('#aviso'),ticket=document.querySelector('#ticket');
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const h=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);
const money=n=>'$'+new Intl.NumberFormat('es-CO').format(n);
const date=s=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(s));
const vname=v=>[v.kind,v.name,v.size].join(' · ');
const shipment={pickup:'Recoge el cliente',local:'Domicilio local',carrier:'Transportadora'};
const ref=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
let session={},data={},screen='inicio',person=null,cart=[],saleModel=null,saleRef=ref(),saleFields={},showCustomer=false,query='',team=null,buyCart=[],buyRef=ref(),buyFields={},view=null,draftPayment='Efectivo',timer;
function consumeSetupLink(){
 const {hash,pathname,search}=window.location;
 if(!hash.startsWith('#inicio='))return '';
 window.history.replaceState(null,'',pathname+search);
 return /^#inicio=([A-Za-z0-9_-]{32})$/.exec(hash)?.[1]??'';
}
let setupFromLink=consumeSetupLink();
const isAdmin=()=>session.user?.role==='admin';
function notify(s,error=false){toast.textContent=s;toast.classList.toggle('error',error);toast.hidden=false;clearTimeout(timer);timer=setTimeout(()=>toast.hidden=true,4200)}
async function api(action,body){const r=await fetch('/api/'+action,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Pijamas':'local'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Object.assign(new Error(j.error||'No se pudo completar.'),{status:r.status});return j}
const btn=(text,action,extra='',id='')=>`<button type="button" class="btn ${extra}" data-action="${h(action)}"${id===''?'':` data-id="${h(id)}"`}>${h(text)}</button>`;
const submit=(t,css='primary')=>`<button class="btn ${css}" type="submit">${h(t)}</button>`;
const form=(id,contents,css='stack')=>`<form data-form="${h(id)}" class="${css}">${contents}</form>`;
const field=(label,name,{type='text',value='',required=false,more='',placeholder=''}={})=>`<label class="field"><span class="label">${h(label)}</span><input name="${h(name)}" type="${h(type)}" value="${h(value)}" placeholder="${h(placeholder)}" ${required?'required':''} ${more}></label>`;
const number=(label,name,value=0,more='min="0" step="1" required')=>field(label,name,{type:'number',value,more});
const select=(label,name,opts,value='',more='')=>`<label class="field"><span class="label">${h(label)}</span><select name="${h(name)}" ${more}>${opts.map(([v,t])=>`<option value="${h(v)}"${String(v)===String(value)?' selected':''}>${h(t)}</option>`).join('')}</select></label>`;
const fields=(...x)=>`<div class="fields">${x.join('')}</div>`;
const card=(title,body)=>`<section class="card stack"><h2>${h(title)}</h2>${body}</section>`;
const kv=(a,b)=>`<div class="kv"><span>${h(a)}</span><strong class="money">${h(b)}</strong></div>`;
const chip=(x,w=false)=>`<span class="chip ${w?'warn':''}">${h(x)}</span>`;
const intro=(tag,t,s,extra='')=>`<header class="heading"><div><span class="eyebrow">${h(tag)}</span><h1>${h(t)}</h1><p>${h(s)}</p></div>${extra}</header>`;
const record=(title,sub,actions='')=>`<div class="record"><div><p>${h(title)}</p><small>${h(sub)}</small></div><div class="actions row">${actions}</div></div>`;
const note=(s,w=false)=>`<p class="notice ${w?'warnbox':''}">${h(s)}</p>`;
const pic=m=>m?.has_photo?`<img class="photo" src="/api/photo/${m.model_id??m.id}" alt="" loading="lazy">`:'<span class="photo placeholder" aria-hidden="true">◇</span>';
const vault=(s='')=>'<main class="auth" id="contenido"><section class="card stack">'+s+'</section></main>';
const store=()=>session.store||'Pijamas';
function newSale(){person=null;cart=[];saleRef=ref();saleFields={};showCustomer=false;query='';saleModel=null}
function newBuy(){buyCart=[];buyFields={};buyRef=ref()}
function snapshot(){if(screen==='venta'){const f=$('[data-form=order]');if(f)saleFields={...saleFields,...Object.fromEntries(new FormData(f))}}if(screen==='compra'){const f=$('[data-form=purchase]');if(f)buyFields={...buyFields,...Object.fromEntries(new FormData(f))}}}
async function refresh(){data=await api('overview')}
async function start(){session=await api('session');if(!session.setup)setupFromLink='';if(session.user&&!session.user.must)await refresh();render()}
function shell(body){
 const nav=[['inicio','Inicio'],['venta','Nueva venta'],['pedidos','Pedidos'],['inventario','Inventario'],...(isAdmin()?[['compras','Compras'],['equipo','Perfiles']]:[])];const active={pedido:'pedidos',compra:'compras',detalleCompra:'compras',cuenta:'equipo'}[screen]||screen;
 return `<div class="layout"><aside class="sidebar"><div class="brand"><span class="brand-mark" aria-hidden="true">◇</span><div>${h(store())}<br><small>Sistema local</small></div></div><nav aria-label="Menú principal">${nav.map(([a,b])=>`<button type="button" data-action="go" data-id="${a}" ${active===a?'aria-current="page"':''}>${b}</button>`).join('')}</nav><div class="session"><div><strong>${h(session.user.name)}</strong><br><small>${isAdmin()?'Administración':'Ventas'} · sesión activa</small></div><div class="row">${btn('Cuenta','go','', 'cuenta')}${btn('Salir','logout')}</div></div></aside><main id="contenido">${body}</main></div>`;
}
function loginScreen(){const common=field('Usuario','login',{required:true,more:'autocomplete="username" maxlength="48"'})+field('Contraseña','password',{type:'password',required:true,more:session.setup?'autocomplete="new-password" minlength="10" maxlength="128"':'autocomplete="current-password"'});
return vault('<span class="eyebrow">Pijamas / Sistema local</span><h1>'+(session.setup?'Tu primera cuenta':'Bienvenida')+'</h1>'+ (session.setup?'<p>Ponle nombre a tu negocio y crea la cuenta de administración.</p>':'<p>Entra con tu cuenta para registrar quién está usando el sistema.</p>')+form(session.setup?'setup':'login',(session.setup?(setupFromLink?note('Código de inicio cargado desde el enlace de la terminal.'):'<p class="muted">Abre el enlace de configuración que aparece en la terminal una vez arranque el sistema.</p>'+field('Clave de inicio de la terminal','key',{type:'password',required:true,more:'autocomplete="off" spellcheck="false"'}))+field('Nombre del negocio','store',{required:true})+field('Tu nombre','name',{required:true}):'')+common+submit(session.setup?'Crear cuenta de administración':'Entrar')))}
function passwordForm(temp=false){return form('password',field(temp?'Contraseña temporal':'Contraseña actual','old',{type:'password',required:true,more:'autocomplete="current-password"'})+field('Nueva contraseña (mínimo 10 caracteres)','password',{type:'password',required:true,more:'autocomplete="new-password" minlength="10" maxlength="128"'})+submit('Cambiar contraseña'))}
function state(o){return o.state==='cancelled'?['Cancelado',true]:o.state==='done'?[o.delivery==='pickup'?'Entregado':'Despachado',false]:o.paid_at?['Pagado',false]:['Pago pendiente',true]}
function orderRows(list){return list.length?list.map(o=>record('#'+o.id+' · '+o.customer,money(o.total)+' · '+shipment[o.delivery]+' · '+date(o.created),chip(...state(o))+btn('Abrir','order','',o.id))).join(''):'<p class="muted">Todavía no hay pedidos aquí.</p>'}
let orderQuery={q:'',state:'all',page:1}, orderResult={rows:[],total:0,page:1,pages:1,size:25};
let stockSearch='', stockModel=null, stockRef=ref(), productRef=ref();
const orderStates=[['all','Todos'],['unpaid','Por cobrar'],['paid','Pagados por entregar'],['done','Entregados o despachados'],['cancelled','Cancelados']];
async function loadOrders(next=orderQuery){
 const result=await api('orders?'+new URLSearchParams({...next,page:String(next.page)}));
 orderQuery={...next,page:result.page};orderResult=result;
}
function orderHistory(){
 const {rows,total,page,pages,size}=orderResult;
 const from=total?(page-1)*size+1:0, to=(page-1)*size+rows.length;
 return intro('Ventas','Pedidos','Busca por número de pedido, cliente o guía.',btn('Nueva venta','go','primary','venta'))+
 card('Buscar pedidos',form('filterOrders',fields(field('Número, cliente o guía','q',{value:orderQuery.q,placeholder:'Ej. #301, Ana o una guía'}),select('Estado','state',orderStates,orderQuery.state))+
 '<div class="row">'+submit('Buscar')+(orderQuery.q||orderQuery.state!=='all'?btn('Limpiar filtros','resetOrders','soft'):'')+'</div>'))+
 '<div class="history-results">'+card('Resultados',
 `<div class="result-count" aria-live="polite">${total?from+'–'+to+' de '+total+' pedidos':'0 pedidos'}</div>`+
 (rows.length?orderRows(rows):note('No hay pedidos con esos filtros. Prueba otro nombre o elige Todos.'))+
 (pages>1?`<nav class="pagination" aria-label="Páginas de pedidos"><button class="btn" data-action="orderPage" data-id="${page-1}" ${page<=1?'disabled':''}>Anterior</button><span>Página ${page} de ${pages}</span><button class="btn" data-action="orderPage" data-id="${page+1}" ${page>=pages?'disabled':''}>Siguiente</button></nav>`:''))+'</div>';
}
function home(){
 const summary=data.summary??{open:0,unpaid:0}, avail=data.variants.reduce((x,v)=>x+v.available,0);
 const quick=[['Abre una venta','Escoge al cliente y agrega las prendas.','Nueva venta','venta'],
  ['Encuentra un pedido','Consulta pagos, entregas y guías.','Ver pedidos','pedidos'],
  ['Revisa las existencias','Mira lo disponible por modelo y talla.','Ver inventario','inventario']];
 return intro('Tu negocio','Inicio','Elige qué necesitas hacer hoy.')+
 `<div class="stack"><div class="three actions-home">${quick.map(([t,d,b,id],i)=>card(t,'<p class="muted">'+d+'</p>'+btn(b,'go',i===0?'primary':'soft',id))).join('')}</div><div class="three">${[['Pedidos abiertos',summary.open],['Por cobrar',summary.unpaid],['Unidades disponibles',avail]].map(([a,b])=>`<section class="card"><small>${a}</small><div class="huge">${b}</div></section>`).join('')}</div>${card('Pedidos recientes',orderRows(data.orders))}</div>`;
}
function sales(){
 const customer=data.customers.find(c=>c.id===person);
 if(!customer)return intro('Ventas / Paso 1','Nueva venta','Primero selecciona o agrega al cliente.')+card('Cliente',form('chooseCustomer',select('Cliente','id',[['','Seleccionar…'],...data.customers.map(c=>[c.id,c.name+(c.phone?' · '+c.phone:'')])],'','required')+submit('Seleccionar cliente'))+btn(showCustomer?'Ocultar formulario':'Agregar cliente','toggleCustomer','soft')+(showCustomer?form('customer',fields(field('Nombre','name',{required:true}),field('Celular','phone',{type:'tel'}))+submit('Guardar y seleccionar')):''));
 const products=data.models.filter(m=>(m.kind+' '+m.name).toLowerCase().includes(query.toLowerCase()));
 const known=saleFields.delivery||'pickup', shipping=known!=='pickup';
 const selected=data.models.find(m=>m.id===saleModel), sizes=data.variants.filter(v=>v.model_id===saleModel&&v.available>0);
 return intro('Ventas / Paso 2','Nueva venta','Completa las prendas, la entrega y el cobro.')+
 `<div class="split"><div class="stack">${card('1. Cliente',record(customer.name,customer.phone||'Sin celular registrado',btn('Cambiar','changeCustomer','soft')))}
 ${card('2. Prendas',form('search',fields(field('Buscar modelo o estampado','q',{value:query,placeholder:'Ejemplo: Luna'}))+submit('Buscar','soft'))+
 (products.length?products.map(m=>{
 const count=data.variants.filter(v=>v.model_id===m.id).reduce((n,v)=>n+v.available,0);
 return `<div class="product"><div class="product-photo">${pic(m)}</div><div><strong>${h(m.name)}</strong><br><small>${h(m.kind)} · ${count?count+' disponibles':'Sin existencias'}</small></div>${count?btn(m.id===saleModel?'Cambiar talla':'Elegir talla','modelSale','soft',m.id):chip('Agotado',true)}</div>`+
 (selected?.id===m.id&&sizes.length?'<div class="chosen">'+form('addCart',fields(select('Talla y precio','variant',sizes.map(v=>[v.id,v.size+' · '+money(v.price)+' · '+v.available+' disp.'])),number('Cantidad','qty',1,'min="1" step="1" required'))+submit('Agregar al pedido'))+'</div>':'');
 }).join(''):'<p class="muted">No hay modelos con esa búsqueda.</p>')+
 (products.length&&!products.some(m=>data.variants.some(v=>v.model_id===m.id&&v.available>0))?note('No quedan unidades de estos modelos.'+(isAdmin()?' Puedes cargarlas en Inventario si ya las tienes.':''),true):''))}
 ${card('3. Entrega',form('order',select('Tipo de entrega','delivery',Object.entries(shipment),known)+
 (shipping?fields(field('Quién recibe','recipient',{value:saleFields.recipient??customer.name,required:true}),field('Celular','phone',{value:saleFields.phone??customer.phone,type:'tel',required:true}),field('Dirección','address',{value:saleFields.address,required:true}),field('Ciudad','city',{value:saleFields.city,required:true}),field('Barrio (opcional)','area',{value:saleFields.area}),field('Indicaciones (opcional)','note',{value:saleFields.note}),number('Flete al recibir (si lo conoces)','freight',saleFields.freight??'','min="0" step="1"'))+note((known==='carrier'?'Agrega la guía después de guardar. Usa una transportadora que permita cobrar el flete al destinatario. ':'')+'El flete no se suma al cobro de las prendas.'):'<p class="muted">Si el cliente recoge, no necesitas dirección ni guía.</p>')+
 `<button class="btn primary" type="submit" ${cart.length?'':'disabled'}>Guardar pedido</button>`))}
 </div>${card('Resumen del pedido',(cart.length?cart.map(i=>record(i.name, i.qty+' × '+money(i.price),btn('Quitar','removeCart','',i.variant))).join(''):'<p class="muted">Las prendas que agregues aparecen aquí.</p>')+
 kv('Total de las prendas',money(cart.reduce((a,i)=>a+i.qty*i.price,0)))+'<small>Se confirma el pago antes de despachar o entregar.</small>')}</div>`;
}
function orderDetail(o){
 const canPay=o.state==='open'&&!o.paid_at, canFulfill=o.state==='open'&&!!o.paid_at, freight=o.freight==null?'Por confirmar':money(o.freight);
 const pay=canPay?form('pay',select('Método de pago','method',['Efectivo','Transferencia','Nequi','Tarjeta'].map(a=>[a,a]),draftPayment)+
 `<div id="cash" class="stack" ${draftPayment==='Efectivo'?'':'hidden'}>${number('Efectivo recibido','received',o.total,`min="${o.total}" step="1"`)}${kv('Devuelta',money(0)).replace('class="money"','class="money" id="cambio"')}</div>`+
 (draftPayment==='Efectivo'?submit('Confirmar pago e imprimir'):submit('Confirmar pago'))):
 o.paid_at?kv('Método',o.method)+kv('Pagado por',o.paid_name)+(o.method==='Efectivo'?kv('Efectivo recibido',money(o.received))+kv('Devuelta',money(o.change_due)):'')+btn('Imprimir / guardar PDF','print','primary'):'<p>El pedido fue cancelado sin cobrar.</p>';
 return intro('Pedidos / Detalle','Pedido #'+o.id,o.customer+' · '+date(o.created),btn('Volver a pedidos','go','', 'pedidos'))+
 `<div class="split"><div class="stack">${card('Prendas',o.lines.map(l=>record(l.label,l.qty+' × '+money(l.price),'<strong>'+money(l.qty*l.price)+'</strong>')).join('')+kv('Total de las prendas',money(o.total))+chip(...state(o)))}
 ${card('Entrega',kv('Tipo',shipment[o.delivery])+(o.delivery!=='pickup'?kv('Recibe',o.recipient)+kv('Celular',o.phone)+kv('Dirección',o.address)+kv('Ciudad y barrio',[o.city,o.area].filter(Boolean).join(' · '))+(o.note?kv('Indicaciones',o.note):'')+kv('Flete al recibir, aparte',freight):'')+
 (o.delivery==='carrier'&&o.state!=='cancelled'?form('guide',fields(field('Transportadora','carrier',{value:o.carrier,required:true}),field('Número de guía','guide',{value:o.guide,required:true}))+submit('Guardar guía','soft')):'')+
 (canFulfill?form('fulfill',submit(o.delivery==='pickup'?'Marcar entregado':'Marcar despachado')):'')+
 (canPay?btn('Cancelar pedido sin pago','cancel','danger'):'') )}
 </div><div class="stack">${card('Pago de las prendas',pay)}${card('Historial',o.history.map(r=>record(r.action,r.name+' · '+date(r.at))).join(''))}</div></div>`;
}
function stock(){
 const needle=stockSearch.toLocaleLowerCase('es'), shown=data.models.filter(m=>(m.kind+' '+m.name).toLocaleLowerCase('es').includes(needle));
 return intro('Catálogo','Inventario','Disponible: unidades que puedes vender. Reservado: unidades apartadas en pedidos.')+'<div class="stack">'+
 (isAdmin()?'<details class="card new-product"><summary>+ Agregar producto</summary><div class="stack"><p class="muted">Crea el modelo y su primera talla juntos. Si no tienes las prendas aún, deja 0 unidades.</p>'+
 form('product',fields(select('Tipo','kind',[['Corta','Corta'],['Larga','Larga']]),field('Modelo o estampado','name',{required:true}),field('Talla','size',{required:true}),number('Precio de venta','price','','min="1" step="1" required'),number('Unidades que tienes','qty',0,'min="0" max="100000" step="1" required'),field('Foto (opcional)','photo',{type:'file',more:'accept="image/jpeg,image/png,image/webp"'}))+submit('Guardar producto'))+'</div></details>':'')+
 card('Buscar productos',form('filterStock',field('Nombre o tipo','q',{value:stockSearch,placeholder:'Ej. Jorge el Curioso'})+'<div class="row">'+submit('Buscar','soft')+(stockSearch?btn('Ver todos','resetStock'):'')+'</div>'))+
 (shown.length?shown.map(m=>{
 const vv=data.variants.filter(v=>v.model_id===m.id), available=vv.reduce((a,v)=>a+v.available,0), expanded=stockModel===m.id;
 return card(m.kind+' · '+m.name,`<div class="stock-head"><div class="row">${pic(m)}${chip(available+' disponibles',available===0)}</div>${isAdmin()?btn(expanded?'Cerrar edición':'Cargar existencias o editar','stockModel','soft',m.id):''}</div>`+
 (vv.length?`<div class="table-wrap"><table><thead><tr><th>Talla</th><th>Precio</th><th>Disponibles</th><th>Reservadas</th><th>Por recibir</th></tr></thead><tbody>${vv.map(v=>`<tr><th scope="row">${h(v.size)}</th><td>${money(v.price)}</td><td><strong>${v.available}</strong></td><td>${v.reserved}</td><td>${v.incoming}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Este modelo aún no tiene tallas.</p>')+
 (isAdmin()&&expanded?`<div class="editor stack">
 ${vv.length?form('stock-in','<h3>Cargar unidades que ya tienes</h3>'+fields(select('Talla','variant',vv.map(v=>[v.id,v.size+' · '+v.available+' dispo.'])),number('Unidades a sumar','qty',1,'min="1" max="100000" step="1" required'),select('Motivo','reason',[['Inventario existente','Inventario existente'],['Otra entrada física','Otra entrada física']]))+'<small>No dupliques unidades ya recibidas en Compras. Si la prenda está en una compra registrada, usa Confirmar recepción en esa compra.</small>'+submit('Sumar unidades')):''}
 <details><summary>Agregar talla o cambiar precio</summary>${form('variant',hidden('model',m.id)+fields(field('Talla','size',{required:true}),number('Precio de venta','price','','min="1" step="1" required'))+submit('Guardar talla','soft'))}</details>
 <details><summary>Cambiar foto</summary>${form('photo',hidden('id',m.id)+field('Foto','photo',{type:'file',required:true,more:'accept="image/jpeg,image/png,image/webp"'})+submit('Actualizar foto','soft'))}</details>
 </div>`:''));
 }).join(''):'<section class="card"><p>No hay productos con esa búsqueda.</p></section>')+'</div>';
}
function buyList(){return intro('Compras / Proveedores','Compras','Registra costos, gastos, abonos y mercancía recibida.',btn('Nueva compra','go','primary','compra'))+
 card('Pedidos al proveedor',data.purchases.length?data.purchases.map(p=>record('#'+p.id+' · '+p.supplier,money(p.total)+' total · '+money(p.total-p.paid)+' pendiente',btn('Abrir','buy','',p.id))).join(''):'<p class="muted">Aún no has registrado compras.</p>')}
function buyNew(){
 const t=buyCart.reduce((a,l)=>a+l.cost*l.qty,0);
 return intro('Compras / Nuevo pedido','Nueva compra','Guarda lo que pediste y confirma las unidades cuando lleguen.',btn('Volver','go','', 'compras'))+
 `<div class="split"><div class="stack">${card('1. Unidades y costo',form('buyLine',select('Modelo y talla','variant',[['','Seleccionar…'],...data.variants.map(v=>[v.id,vname(v)])],'','required')+fields(number('Cantidad','qty',1,'min="1" step="1" required'),number('Costo unitario','cost',''))+submit('Agregar variante'))+
 buyCart.map(i=>record(i.name,i.qty+' × '+money(i.cost),btn('Quitar','removeBuy','',i.variant))).join(''))}
 ${card('2. Proveedor y costos',form('purchase',fields(field('Proveedor','supplier',{value:buyFields.supplier,required:true}),field('Factura o referencia (opcional)','doc',{value:buyFields.doc}),field('Guía de entrada (opcional)','guide',{value:buyFields.guide}),number('Flete del proveedor','shipping',buyFields.shipping??0),number('Otros cargos','extra',buyFields.extra??0),number('Descuento','discount',buyFields.discount??0),number('Pagado hasta hoy','paid',buyFields.paid??0))+`<button type="submit" class="btn primary" ${buyCart.length?'':'disabled'}>Guardar compra</button>`))}
 </div>${card('Resumen',kv('Subtotal prendas',money(t))+`<div id="buy-total">${kv('Total compra',money(t))}</div><div id="buy-cost"></div><div id="buy-pending"></div><small>El inventario disponible solo sube al confirmar la recepción.</small>`)}</div>`;
}
function buyDetail(p){
 const s=p.lines.reduce((a,l)=>a+l.qty*l.cost,0);
 return intro('Compras / Detalle','Compra #'+p.id,p.supplier+' · '+date(p.created),btn('Volver','go','', 'compras'))+
 `<div class="split"><div class="stack">${card('Recibir mercancía',p.lines.map(l=>record(l.label,`${l.received}/${l.qty} recibidas · ${money(l.cost)} por unidad`,l.received<l.qty?form('receive',hidden('line',l.id)+number('Unidades recibidas','qty',l.qty-l.received,`min="1" max="${l.qty-l.received}" step="1" required`)+submit('Confirmar recepción','soft')):chip('Recibido'))).join(''))}
 ${card('Guía de entrada',form('purchaseguide',field('Número de guía','guide',{value:p.guide,required:true})+submit('Guardar guía','soft')))}</div><div class="stack">
 ${card('Costos y abonos',kv('Referencia',p.doc||'Sin referencia')+kv('Costo de las prendas',money(s))+kv('Flete del proveedor',money(p.shipping))+kv('Otros cargos',money(p.extra))+kv('Descuento',money(p.discount))+kv('Total de compra',money(p.total))+(p.lines.length===1?kv('Costo por prenda con gastos',money(Math.round(p.total/p.lines[0].qty))):'')+kv('Pagado al proveedor',money(p.paid))+kv('Saldo del proveedor',money(p.total-p.paid))+
 (p.total>p.paid?form('purchasepay',number('Registrar un abono','amount','',`min="1" max="${p.total-p.paid}" step="1" required`)+submit('Guardar abono','soft')):''))}
 ${card('Historial',p.history.map(r=>record(r.action,r.name+' · '+date(r.at))).join(''))}</div></div>`;
}
function hidden(name,value){return `<input type="hidden" name="${h(name)}" value="${h(value)}">`}
function users(){return intro('Administración / Equipo','Perfiles','Cada persona usa su propia cuenta. Los pedidos conservan el nombre de quien hizo cada operación.')+
 (team===null?card('Confirma que eres tú',form('unlock',field('Tu contraseña de administración','password',{type:'password',required:true,more:'autocomplete="current-password"'})+submit('Desbloquear perfiles'))):
 `<div class="two">${card('Personas con acceso',team.map(u=>record(u.name,u.login+' · '+(u.role==='admin'?'Administración':'Ventas')+(u.active?'':' · desactivado'),u.id===session.user.id?chip('Tu cuenta'):form('user-update',hidden('id',u.id)+select('Rol','role',[['staff','Ventas'],['admin','Administración']],u.role)+select('Acceso','active',[['yes','Activo'],['no','Desactivado']],u.active?'yes':'no')+submit('Guardar cambios','soft')))).join(''))}
 ${card('Agregar persona',form('user',field('Nombre','name',{required:true})+field('Usuario','login',{required:true,more:'autocomplete="off"'})+field('Contraseña temporal','password',{type:'password',required:true,more:'autocomplete="new-password" minlength="10" maxlength="128"'})+select('Rol','role',[['staff','Ventas'],['admin','Administración']])+submit('Crear perfil'))+'<small>La persona debe cambiar la contraseña temporal al entrar por primera vez.</small>'+btn('Bloquear perfiles','lock','soft'))}</div>`);
}
function render(){
 if(!session.user){app.innerHTML=loginScreen();return}
 if(session.user.must){app.innerHTML=vault('<span class="eyebrow">Tu cuenta</span><h1>Cambia tu contraseña</h1><p>Esta cuenta tiene una contraseña temporal.</p>'+passwordForm(true)+btn('Salir','logout'));return}
 let content;
 switch(screen){
 case 'venta':content=sales();break;
 case 'pedidos':content=orderHistory();break;
 case 'pedido':content=orderDetail(view);break;
 case 'inventario':content=stock();break;
 case 'compras':content=buyList();break;
 case 'compra':content=buyNew();break;
 case 'detalleCompra':content=buyDetail(view);break;
 case 'equipo':content=users();break;
 case 'cuenta':content=intro('Cuenta / Seguridad','Mi cuenta','Tu perfil queda identificado en las operaciones que realices.')+card('Cambiar contraseña',passwordForm());break;
 default:content=home()
 }
 app.innerHTML=shell(content);if(screen==='compra')buyTotals();
}
function int(x){return x===''?0:Number(x)}
async function compressed(file){
 if(!file?.size)return '';
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12000000)throw Error('Usa JPG, PNG o WebP de hasta 12 MB.');
 const image=await createImageBitmap(file);const n=Math.min(1,850/Math.max(image.width,image.height));
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.width*n));c.height=Math.max(1,Math.round(image.height*n));
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);image.close();return c.toDataURL('image/jpeg',.82);
}
async function openOrder(k){view=await api('order/'+k);screen='pedido';draftPayment='Efectivo';render()}
async function openBuy(k){view=await api('purchase/'+k);screen='detalleCompra';render()}
function print(o){
 ticket.innerHTML=`<h1>${h(store())}</h1><div class="receipt">Comprobante de venta #${o.id}<br>${h(date(o.paid_at))} · ${h(o.method)}<br>${h(o.customer)}</div><div class="ticket-detail">${o.lines.map(l=>kv(l.label+' × '+l.qty,money(l.price*l.qty))).join('')}</div><div class="ticket-detail">${kv('Total de las prendas',money(o.total))}${kv('Pagado por las prendas',money(o.total))}${o.method==='Efectivo'?kv('Efectivo recibido',money(o.received))+kv('Devuelta',money(o.change_due)):''}${o.delivery!=='pickup'?kv('Flete aparte, al recibir',o.freight==null?'Por confirmar':money(o.freight)):''}</div><div class="end">Atendió: ${h(o.paid_name||o.created_name)}<br>Comprobante interno · No es factura electrónica DIAN</div>`;
 window.print();
}
function buyTotals(){
 const f=$('[data-form=purchase]');if(!f)return;
 const x=Object.fromEntries(new FormData(f)),total=buyCart.reduce((a,l)=>a+l.qty*l.cost,0)+int(x.shipping)+int(x.extra)-int(x.discount);
 $('#buy-total').innerHTML=kv('Total compra',money(total));$('#buy-cost').innerHTML=buyCart.length===1&&total>=0?kv('Costo por prenda con gastos',money(Math.round(total/buyCart[0].qty))):'';
 $('#buy-pending').innerHTML=kv('Pendiente por pagar',money(total-int(x.paid)));
}
app.addEventListener('input',e=>{
 if(screen==='compra'&&e.target.closest('[data-form=purchase]'))buyTotals();
 if(e.target.name==='received'&&screen==='pedido'&&$('#cambio'))$('#cambio').textContent=money(Math.max(0,int(e.target.value)-view.total));
});
app.addEventListener('change',e=>{
 if(e.target.name==='delivery'&&screen==='venta'){snapshot();render()}
 if(e.target.name==='method'&&screen==='pedido'){draftPayment=e.target.value;render()}
});
function clearSession(){newSale();newBuy();view=null;team=null;data={};screen='inicio';orderQuery={q:'',state:'all',page:1};orderResult={rows:[],total:0,page:1,pages:1,size:25};stockSearch='';stockModel=null;}
async function handleError(e){notify(e.message||'Algo salió mal.',true);if(e.status===401&&session.user){clearSession();await start()}if(e.status===403&&screen==='equipo'&&e.message.includes('administra perfiles')){team=null;render()}}
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const a=b.dataset.action,k=Number(b.dataset.id);
 b.disabled=true;
 try{
  if(a==='go'){
   snapshot();if(screen==='equipo'&&team!==null){await api('lock',{});team=null}
   const next=b.dataset.id;await refresh();if(next==='pedidos')await loadOrders();screen=next;render();
  }else if(a==='orderPage'){await loadOrders({...orderQuery,page:k});render();document.querySelector('.history-results')?.scrollIntoView({block:'nearest'});}
  else if(a==='resetOrders'){await loadOrders({q:'',state:'all',page:1});render()}
  else if(a==='resetStock'){stockSearch='';render()}
  else if(a==='stockModel'){stockModel=stockModel===k?null:k;stockRef=ref();render()}
  else if(a==='toggleCustomer'){showCustomer=!showCustomer;render()}
  else if(a==='changeCustomer'){snapshot();person=null;saleFields={delivery:saleFields.delivery};render()}
  else if(a==='modelSale'){snapshot();saleModel=k;render()}
  else if(a==='removeCart'){snapshot();cart=cart.filter(x=>x.variant!==k);render()}
  else if(a==='removeBuy'){snapshot();buyCart=buyCart.filter(x=>x.variant!==k);render()}
  else if(a==='order')await openOrder(k);
  else if(a==='buy')await openBuy(k);
  else if(a==='print'){if(view.paid_at)print(view)}
  else if(a==='cancel'){if(confirm('¿Cancelar el pedido sin pago y liberar las prendas?')){await api('cancel',{id:view.id});await refresh();await openOrder(view.id);notify('Pedido cancelado. Inventario liberado.')}}
  else if(a==='logout'){await api('logout',{});clearSession();await start()}
  else if(a==='lock'){await api('lock',{});team=null;render()}
 }catch(e){await handleError(e)}finally{if(b.isConnected)b.disabled=false}
});
app.addEventListener('submit',async e=>{
 const f=e.target;if(!f.dataset.form)return;e.preventDefault();const x=Object.fromEntries(new FormData(f)),a=f.dataset.form,b=$('button[type=submit]',f);if(b?.disabled)return;if(b)b.disabled=true;
 try{
  if(a==='setup'||a==='login'){if(a==='setup'&&setupFromLink)x.key=setupFromLink;await api(a,x);clearSession();await start()}
  else if(a==='filterOrders'){await loadOrders({q:x.q.trim(),state:x.state,page:1});render()}
  else if(a==='filterStock'){stockSearch=x.q.trim();render()}
  else if(a==='product'){
   const r=await api(a,{...x,photo:await compressed(x.photo),price:int(x.price),qty:int(x.qty),ref:productRef});
   productRef=ref();stockSearch='';stockModel=r.id;stockRef=ref();await refresh();render();notify('Producto guardado.'+(int(x.qty)?' Unidades disponibles para vender.':''));
  }
  else if(a==='stock-in'){
   const r=await api(a,{...x,variant:int(x.variant),qty:int(x.qty),ref:stockRef});stockRef=ref();await refresh();render();notify('Existencias actualizadas: '+r.available+' disponibles para esta talla.');
  }
  else if(a==='password'){await api(a,x);await start();notify('Contraseña actualizada.')}
  else if(a==='chooseCustomer'){person=Number(x.id);render()}
  else if(a==='customer'){const r=await api(a,x);person=r.id;showCustomer=false;await refresh();render()}
  else if(a==='search'){snapshot();query=x.q.trim();render()}
  else if(a==='addCart'){
   snapshot();const v=data.variants.find(v=>v.id===Number(x.variant)),q=int(x.qty),i=cart.find(i=>i.variant===v?.id);
   if(!v||q<1||(i?.qty||0)+q>v.available)throw Error('No hay suficientes unidades disponibles.');
   if(i)i.qty+=q;else cart.push({variant:v.id,qty:q,price:v.price,name:vname(v)});render();
  }
  else if(a==='order'){const r=await api(a,{...x,ref:saleRef,customer:person,lines:cart,freight:x.freight==null||x.freight===''?null:int(x.freight)});newSale();await refresh();await openOrder(r.id);notify('Pedido guardado.')}
  else if(a==='pay'){const k=view.id;await api(a,{id:k,method:x.method,received:int(x.received)});await refresh();await openOrder(k);notify('Pago confirmado.');if(x.method==='Efectivo')print(view)}
  else if(a==='guide'||a==='fulfill'){const k=view.id;await api(a,{...x,id:k});await refresh();await openOrder(k);notify(a==='guide'?'Guía guardada.':'Estado de entrega actualizado.')}
  else if(a==='model'||a==='photo'||a==='variant'){
   if(a==='model'||a==='photo')x.photo=await compressed(x.photo);
   if(a==='photo')x.id=int(x.id);if(a==='variant'){x.model=int(x.model);x.price=int(x.price)}
   await api(a,x);await refresh();render();notify('Inventario actualizado.');
  }
  else if(a==='buyLine'){
   snapshot();const v=data.variants.find(v=>v.id===int(x.variant)),q=int(x.qty),cost=int(x.cost);
   if(!v||q<1||cost<0)throw Error('Revisa la variante, cantidad y costo.');
   const i=buyCart.find(k=>k.variant===v.id);
   if(i){i.qty=q;i.cost=cost}else buyCart.push({variant:v.id,qty:q,cost,name:vname(v)});render();
  }
  else if(a==='purchase'){for(const k of ['shipping','extra','discount','paid'])x[k]=int(x[k]);const r=await api(a,{...x,ref:buyRef,lines:buyCart});newBuy();await refresh();await openBuy(r.id);notify('Compra guardada.')}
  else if(['receive','purchasepay','purchaseguide'].includes(a)){const k=view.id;await api(a,{id:k,purchase:k,line:int(x.line),qty:int(x.qty),amount:int(x.amount),guide:x.guide});await refresh();await openBuy(k);notify('Compra actualizada.')}
  else if(a==='unlock'){await api(a,x);team=await api('team');render()}
  else if(a==='user'||a==='user-update'){if(a==='user-update'){x.id=int(x.id);x.active=x.active==='yes'}await api(a,x);team=await api('team');render();notify('Perfil actualizado.')}
 }catch(e){await handleError(e)}finally{if(b?.isConnected)b.disabled=false}
});
start().catch(e=>{app.innerHTML=vault('<h1>No se pudo abrir</h1><p>'+h(e.message)+'</p>')});
