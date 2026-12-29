// Manual scheduled ordering, using synthetic data with no production network.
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
const hidden = {...recipes[1],id:'hidden-public',active:false};
const publicFixture={...base,recipes:[...recipes,hidden],readyStock:[]};
assert.throws(()=>scope.__test.makeOrder(publicFixture,{...payload('hidden','scheduled',1),items:[{productId:hidden.id,quantity:1}]}));
console.log('Public Worker: an unavailable catalog flavor remains blocked; ready stock and reservation rules preserved.');
const mockFor=fixture=>'window.testState='+JSON.stringify(fixture)+';window.testRevision=1;window.testSaves=0;window.GelatosCloud={hasSession:()=>true,getState:async()=>({state:window.testState,revision:window.testRevision}),getRevision:async()=>({revision:window.testRevision}),saveState:async(state)=>{window.testState=structuredClone(state);window.testSaves++;return {revision:++window.testRevision}},email:()=>"fixture@example.invalid",role:()=>"owner",isPasswordRecovery:()=>false};';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.join(root,new URL(req.url,'http://localhost').pathname);if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');if(!f.startsWith(root)||!fs.existsSync(f)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f))});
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
    const r3={...recipes[1],id:'r3',name:'Oculto',active:false};
    const r4={...recipes[1],id:'r4',name:'Nunca produzido'};
    const fixture={...base,supplies:[supply,{...supply,id:'s2',name:'Morango'}],recipes:[...recipes,r3,r4],readyStock:[stock(recipes[0],2),stock(recipes[1],0),stock(r3,0)],orders:[]};
    const {c,p,go,state,waitOrder}=await open(width,fixture);
    await go('orders:new');
    await p.locator('#orderForm [name=customer]').fill('Encomenda sem estoque');
    const first=p.locator('[data-order-product="0"]');
    assert.equal(await first.locator('option[value=r2]').isDisabled(),true);
    assert.equal(await first.locator('option[value=r4]').isDisabled(),true);
    assert.equal(await first.locator('option[value=r3]').count(),0);
    await p.locator('[data-action=choose-manual-order-kind][data-kind=scheduled]').click();
    assert.equal(await p.locator('#orderForm [name=orderKind]').inputValue(),'scheduled');
    for(const id of ['r1','r2','r3','r4']){
      assert.equal(await first.locator('option[value='+id+']').count(),1,'flavor '+id+' available in internal scheduled order');
      assert.equal(await first.locator('option[value='+id+']').isDisabled(),false);
    }
    await first.selectOption('r2');
    await p.locator('[data-order-quantity="0"]').fill('4');
    await p.locator('[data-action=choose-manual-order-kind][data-kind=ready]').click();
    assert.equal(await first.inputValue(),'');
    assert.equal(await first.locator('option[value=r2]').isDisabled(),true);
    await p.locator('[data-action=choose-manual-order-kind][data-kind=scheduled]').click();
    assert.match(await first.locator('option[value=r3]').innerText(),/oculto no card\u00e1pio/);
    const chosen=[['r1',3],['r2',4],['r3',5],['r4',6]];
    for(const [i,[id,q]] of chosen.entries()){
      if(i) await p.locator('[data-action=add-order-line]').click();
      await p.locator('[data-order-product="'+i+'"]').selectOption(id);
      await p.locator('[data-order-quantity="'+i+'"]').fill(String(q));
    }
    await p.locator('#orderForm [name=scheduledFor]').fill(future);
    await p.locator('#orderForm button.primary').click();
    await waitOrder('Encomenda sem estoque','scheduled',3);
    const saved=(await state()).orders[0];
    assert.deepEqual(saved.items.map(x=>[x.productId,x.quantity,x.reservedQuantity,x.pendingProductionQuantity]),[['r1',3,2,1],['r2',4,0,4],['r3',5,0,5],['r4',6,0,6]]);
    assert.equal((await state()).readyStock.find(x=>x.recipeId==='r1').quantity,0);
    assert.equal((await state()).readyStock.find(x=>x.recipeId==='r2').quantity,0);
    assert.equal((await state()).readyStock.find(x=>x.recipeId==='r3').quantity,0);
    assert.equal((await state()).readyStock.some(x=>x.recipeId==='r4'),false);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await c.close();
    console.log(width+'px: ready excludes zero stock; manual scheduled reserves 2, schedules 16, including hidden and never-produced.');
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
