// Isolated regression: browser UI against an in-memory cloud and the real
// Worker order/expiry functions evaluated without database or network access.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),vm=require('node:vm'),assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const {chromium}=require('playwright');
const root=process.cwd(),date='2026-12-29',future='2027-01-01',expires='2026-12-29T16:00:00Z';
const recipes=[
 {id:'r1',name:'Chocolate',active:true,saleUnitPrice:6,yieldUnits:10,items:[{supplyId:'s1',quantity:1,unit:'kg'}]},
 {id:'r2',name:'Morango',active:true,saleUnitPrice:5,yieldUnits:10,items:[{supplyId:'s2',quantity:1,unit:'kg'}]}
];
const supply={id:'s1',name:'Leite',unit:'kg',quantity:5,averageUnitCost:10,movements:[]};
const stock=(recipe,quantity)=>({id:'ready-'+recipe.id,recipeId:recipe.id,name:recipe.name,quantity,unitCost:2,saleUnitPrice:recipe.saleUnitPrice,movements:[]});
const line=(recipe,quantity,reserved)=>({productId:recipe.id,productName:recipe.name,quantity,saleUnitPrice:recipe.saleUnitPrice,total:quantity*recipe.saleUnitPrice,unitCost:2,cost:quantity*2,reservedQuantity:reserved,reservedCost:reserved*2,pendingProductionQuantity:quantity-reserved,pendingUnitCost:2,pendingCost:(quantity-reserved)*2,picked:false});
const order=(id,kind,status,items,extra={})=>({id,customer:id,orderKind:kind,status,items,date,dueDate:kind==='scheduled'?future:date,scheduledFor:kind==='scheduled'?future:'',source:'cardapio-cliente',paymentMethod:'Pix',total:items.reduce((s,x)=>s+x.total,0),cost:items.reduce((s,x)=>s+x.cost,0),stockReserved:!['cancelled','expired'].includes(status)&&items.every(x=>!x.pendingProductionQuantity),...extra});
const base={recipes:[recipes[0]],supplies:[supply],readyStock:[stock(recipes[0],20)],orders:[],settings:{catalogAvailabilityMode:'always',scheduledLeadDays:2,scheduledEnabled:true,reservationMinutes:5}};
const fixedDate=new Date('2026-12-29T15:00:00Z');
// Execute actual business functions of the deployed Worker in a local VM. No
// Worker request handler is invoked and no credentials or DB are supplied.
const workerSrc=fs.readFileSync(path.join(root,'cloudflare-sync-worker.js'),'utf8')
 .replace(/^import .*;\s*$/m,'').replace('export default {','globalThis.__worker = {')
 +'\nglobalThis.__test={makeOrder,expireReservations};';
let now=fixedDate.getTime();
class TestDate extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const scope=vm.createContext({Date:TestDate,Intl,crypto:webcrypto,TextEncoder,console,structuredClone});
vm.runInContext(workerSrc,scope);
const state=structuredClone(base);
const payload=(id,kind,qty)=>({requestId:'request-'+id,clientId:'synthetic-client-id-123',customer:id,orderKind:kind,scheduledFor:future,items:[{productId:'r1',quantity:qty}],mode:'Retirada',payment:'Pix'});
let ready=scope.__test.makeOrder(state,payload('ready-fixture','ready',3));
assert.equal(ready.status,'reserved');assert.equal(state.readyStock[0].quantity,17);
assert.equal(scope.__test.expireReservations(state),false);assert.equal(state.readyStock[0].quantity,17);
now+=6*60000;assert.equal(scope.__test.expireReservations(state),true);assert.equal(state.orders.find(x=>x.id===ready.id).status,'expired');assert.equal(state.readyStock[0].quantity,20);
assert.equal(scope.__test.expireReservations(state),false);assert.equal(state.readyStock[0].quantity,20);
assert.throws(()=>scope.__test.makeOrder(state,payload('too-many','ready',21)),/Estoque insuficiente/);
let scheduled=scope.__test.makeOrder(state,payload('all-in-stock','scheduled',2));
assert.equal(scheduled.status,'scheduled');assert.equal(scheduled.items[0].pendingProductionQuantity,0);assert.equal(scheduled.stockReserved,true);assert.equal(state.readyStock[0].quantity,18);
let partial=scope.__test.makeOrder(state,payload('partial','scheduled',20));
assert.equal(partial.items[0].reservedQuantity,18);assert.equal(partial.items[0].pendingProductionQuantity,2);assert.equal(state.readyStock[0].quantity,0);
console.log('Worker: pronta entrega, rejeição sem saldo, expiração idempotente, encomenda integral e parcial.');
const fixture={...base,readyStock:[stock(recipes[0],10)],orders:[
 order('Integral','scheduled','scheduled',[line(recipes[0],2,2)]),
 order('Aprovação','ready','reserved',[line(recipes[0],3,3)],{reservationExpiresAt:expires}),
 order('Expirado','ready','expired',[line(recipes[0],2,2)],{reservationExpiresAt:'2026-12-29T14:00:00Z'}),
 order('Cancelado','scheduled','cancelled',[line(recipes[0],2,1)]),
 order('Paga','scheduled','paid',[line(recipes[0],2,2)],{paidAt:date})
]};
const rollbackFixture={...base,recipes,readyStock:[stock(recipes[0],1),stock(recipes[1],1)],orders:[
 order('Falha parcial','scheduled','production',[line(recipes[0],2,0),line(recipes[1],2,0)])
]};
const mockFor=fixture=>'window.testState='+JSON.stringify(fixture)+';window.testRevision=1;window.testSaves=0;window.GelatosCloud={hasSession:()=>true,getState:async()=>({state:window.testState,revision:window.testRevision}),getRevision:async()=>({revision:window.testRevision}),saveState:async(state)=>{window.testState=structuredClone(state);window.testSaves++;return {revision:++window.testRevision}},email:()=>"fixture@example.invalid",role:()=>"owner",isPasswordRecovery:()=>false};';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.join(root,new URL(req.url,'http://localhost').pathname);if(f.endsWith('/'))f+='index.html';if(!f.startsWith(root)||!fs.existsSync(f)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 try {
  async function open(width,model) {
   const c=await browser.newContext({viewport:{width,height:840},isMobile:true,hasTouch:true,timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
   await c.route('**/*',r=>r.request().url().includes('/cloud-sync.js')?r.fulfill({status:200,contentType:'application/javascript',body:mockFor(model)}):r.request().url().startsWith(url)?r.continue():r.abort());
   const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>{console.error(e);process.exitCode=1});p.on('dialog',d=>d.accept());
   await p.clock.setFixedTime(fixedDate);await p.goto(url);await p.locator('.app-shell').waitFor();
   const go=async route=>{await p.locator('.drawer [data-route="'+route+'"]').evaluate(e=>e.click());};
   const card=name=>p.locator('details.list-card').filter({has:p.locator('summary h3').getByText(name,{exact:true})});
   const opened=async name=>{const item=card(name);if(!await item.evaluate(e=>e.open))await item.locator('summary').click();return item};
   const act=async(name,action)=>{const item=await opened(name);await item.locator('[data-action="'+action+'"]').click();return item};
   const state=()=>p.evaluate(()=>window.testState);
   const waitOrder=async(name,status,qty)=>{try{return await p.waitForFunction(({name,status,qty})=>window.testState.orders.some(o=>o.customer===name&&o.status===status&&(qty===undefined||o.items[0].quantity===qty)),{name,status,qty})}catch(e){console.log('waitOrder',name,status,qty,await p.locator('#toast').innerText(),await p.evaluate(()=>window.testState.orders.map(o=>[o.customer,o.status,o.items[0].quantity])));throw e}};
   const stockQty=async()=> (await state()).readyStock.find(x=>x.recipeId==='r1').quantity;
   return {c,p,go,opened,act,state,waitOrder,stockQty};
  }
  for(const width of [360,412]){
   const {c,p,go,opened,act,state,waitOrder,stockQty}=await open(width,fixture);
   await go('orders:history');
   // Customer-created, fully reserved scheduled order: previously stuck
   // because "Marcar em produção" refused a zero pending balance.
   let integral=await opened('Integral');
   assert.equal(await integral.locator('[data-action=confirm-reserved-scheduled-order]').count(),1,'encomenda 100% reservada precisa de ação de confirmação');
   assert.match(await integral.locator('.badge').innerText(),/totalmente reservado/i);
   await integral.locator('[data-action=confirm-reserved-scheduled-order]').click();
   await waitOrder('Integral','confirmed');assert.equal(await stockQty(),10);
   await act('Integral','mark-paid');await waitOrder('Integral','paid');assert.equal(await stockQty(),10);
   assert.equal(await (await opened('Integral')).locator('[data-action=delete-order]').count(),0);
   // Editing an online reservation preserves approval status and expiry.
   await act('Aprovação','edit-order');await p.locator('#orderEditForm').waitFor();
   await p.locator('[data-order-quantity="0"]').fill('4');
   await p.locator('#orderEditForm button.primary').click();await waitOrder('Aprovação','reserved',4);
   assert.equal((await state()).orders.find(o=>o.customer==='Aprovação').reservationExpiresAt,expires);
   assert.equal(await stockQty(),9);
   await act('Aprovação','approve-order');await waitOrder('Aprovação','confirmed');
   assert.equal((await state()).orders.find(o=>o.customer==='Aprovação').reservationExpiresAt,'');assert.equal(await stockQty(),9);
   await act('Aprovação','cancel-order');await waitOrder('Aprovação','cancelled');assert.equal(await stockQty(),13);
   // Archived expired records stay expired and do not return stock twice.
   for(const name of ['Cancelado','Expirado','Aprovação']){
    const item=await opened(name);
    assert.equal(await item.locator('[data-action=edit-order]').count(),0);
    assert.equal(await item.locator('[data-action=cancel-order]').count(),0);
    assert.match(await item.innerText(),/histórico foi preservado/i);
   }
   await act('Expirado','delete-order');
   await p.waitForFunction(()=>window.testState.orders.find(o=>o.customer==='Expirado').archived);
   assert.equal((await state()).orders.find(o=>o.customer==='Expirado').status,'expired');assert.equal(await stockQty(),13);
   // A paid scheduled order cannot silently turn back into unpaid production.
   await act('Paga','edit-order');
   await p.locator('[data-order-quantity="0"]').fill('30');
   await p.locator('#orderEditForm button.primary').click();
   await p.getByText('Uma encomenda paga não pode voltar', {exact:false}).waitFor();
   assert.equal((await state()).orders.find(o=>o.customer==='Paga').status,'paid');assert.equal(await stockQty(),13);
   await go('orders:history');
   // Manual ready order: debit once, then cancel/return once.
   await p.locator('[data-action=new-order-from-history]').click();
   await p.locator('#orderForm [name=customer]').fill('Pronta manual');
   await p.locator('[data-order-product="0"]').selectOption('r1');
   await p.locator('[data-order-quantity="0"]').fill('3');
   await p.locator('#orderForm button.primary').click();await waitOrder('Pronta manual','confirmed',3);assert.equal(await stockQty(),10);
   await act('Pronta manual','cancel-order');await waitOrder('Pronta manual','cancelled');assert.equal(await stockQty(),13);
   // Partial order: reserve existing 13, show deficit of 3, produce 1
   // genuine recipe batch, reserve only the deficit, then receive payment.
   await p.locator('[data-action=new-order-from-history]').click();
   await p.locator('#orderForm [name=customer]').fill('Parcial manual');
   await p.locator('[data-action=choose-manual-order-kind][data-kind=scheduled]').click();
   await p.locator('[data-order-product="0"]').selectOption('r1');
   await p.locator('[data-order-quantity="0"]').fill('16');
   await p.locator('#orderForm [name=scheduledFor]').fill(future);
   await p.locator('#orderForm button.primary').click();await waitOrder('Parcial manual','scheduled',16);
   const pending=(await state()).orders.find(o=>o.customer==='Parcial manual').items[0];
   assert.equal(pending.reservedQuantity,13);assert.equal(pending.pendingProductionQuantity,3);assert.equal(await stockQty(),0);
   await act('Parcial manual','start-scheduled-production');await waitOrder('Parcial manual','production');
   await go('production');await p.locator('#productionRecipe').selectOption('r1');
   await p.locator('#productionForm button.primary').click();
   await p.waitForFunction(()=>window.testState.productions.length===1);
   assert.equal(await stockQty(),10);assert.equal((await state()).supplies[0].quantity,4);
   await go('orders:history');await act('Parcial manual','reserve-scheduled-order');
   await waitOrder('Parcial manual','confirmed');
   assert.equal((await state()).orders.find(o=>o.customer==='Parcial manual').items[0].reservedQuantity,16);assert.equal(await stockQty(),7);
   await act('Parcial manual','mark-paid');await waitOrder('Parcial manual','paid');assert.equal(await stockQty(),7);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await c.close();
   console.log(width+'px: fluxo integral, aprovação, edição, cancelamento, expiração, arquivamento, pronta, parcial, produção e pagamento.');
  }
  const {c,p,go,opened,act,state,stockQty}=await open(390,rollbackFixture);
  await go('orders:history');
  const before=(await state()).orders[0];const stockBefore=await stockQty();const savesBefore=await p.evaluate(()=>window.testSaves);
  await act('Falha parcial','reserve-scheduled-order');await p.locator('#toast.show').waitFor();
  await go('production');await go('orders:history');
  const item=await opened('Falha parcial');
  assert.match(await item.innerText(),/Pendente de produção: 2,000/i);
  assert.equal((await state()).orders[0].items[0].reservedQuantity,before.items[0].reservedQuantity);
  assert.equal(await stockQty(),stockBefore);assert.equal(await p.evaluate(()=>window.testSaves),savesBefore);
  await c.close();console.log('390px: falha no segundo sabor reverte também a reserva do primeiro.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
