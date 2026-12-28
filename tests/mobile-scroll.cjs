const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = process.cwd();
const date = '2026-12-28';
const order = (id, status = 'confirmed') => ({
  id, customer: 'Cliente fictício ' + id, date, dueDate: date, scheduledFor: date, status,
  orderKind: 'scheduled', paymentMethod:'Pix', total:30, items:[{
    productId:'r1', productName:'Chocolate', quantity:5, saleUnitPrice:6, total:30,
    reservedQuantity: status === 'confirmed' ? 5 : 0, pendingProductionQuantity: status === 'confirmed' ? 0 : 5
  }]
});
const fixture = {recipes:[{id:'r1',name:'Chocolate',saleUnitPrice:6,yieldUnits:10,items:[]}],
 readyStock:[{id:'ready1',recipeId:'r1',name:'Chocolate',quantity:30,unitCost:2,saleUnitPrice:6}],
 orders:Array.from({length:30},(_,i)=>order('o'+i,i===15?'scheduled':'confirmed'))};
const mock = 'window.testState='+JSON.stringify(fixture)+';window.testRevision=1;window.GelatosCloud={hasSession:()=>true,getState:async()=>({state:window.testState,revision:window.testRevision}),getRevision:async()=>({revision:window.testRevision}),saveState:async(state)=>{window.testState=structuredClone(state);return {revision:++window.testRevision}},email:()=>"tester@example.invalid",role:()=>"owner",isPasswordRecovery:()=>false};';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.join(root,new URL(req.url,'http://localhost').pathname);if(f.endsWith('/'))f+='index.html';if(!f.startsWith(root)||!fs.existsSync(f)){res.writeHead(404);return res.end()};res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(f.endsWith('/cloud-sync.js')?mock:fs.readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 try {
  for(const width of [360,412]){
   const c=await browser.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
   await c.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
   const p=await c.newPage();p.on('pageerror',e=>{console.error(e);process.exitCode=1});
   await p.clock.setFixedTime(new Date('2026-12-28T15:00:00Z'));
   await p.goto(url);await p.locator('.app-shell').waitFor();
   const go=async route=>{await p.locator('.drawer [data-route="'+route+'"]').evaluate(e=>e.click());await p.waitForFunction(()=>window.scrollY===0)};
   for(const route of ['orders:history','orders:calendar']){
    // For the calendar use a fresh scheduled order, not an already-paid fixture.
    if(route==='orders:calendar'){
      await p.waitForFunction(()=>window.testState.orders.find(o=>o.id==='o15').status==='paid');
      await p.evaluate(()=>{window.testState.orders=window.testState.orders.map(o=>o.id==='o15'?{...o,status:'scheduled',stockReserved:false,items:o.items.map(i=>({...i,reservedQuantity:0,pendingProductionQuantity:5,picked:false}))}:o);window.testRevision++;window.dispatchEvent(new Event('focus'))});
      await p.waitForFunction(()=>JSON.parse(Object.values(localStorage).find(v=>{try{return Array.isArray(JSON.parse(v).orders)}catch{return false}})).orders.find(o=>o.id==='o15').status==='scheduled');
    }
    await go(route);
    const card=p.locator('details.list-card').filter({has:p.locator('[data-action=edit-order][data-id=o15]')});
    await card.locator('summary').click();
    const run=async(action,next)=>{
      const btn=card.locator('[data-action='+action+']');
      await btn.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
      const before=await p.evaluate(()=>scrollY);assert(before>800,'fixture requires a long list');
      await btn.tap();
      await card.locator('[data-action='+next+']').waitFor();
      assert.equal(await card.evaluate(e=>e.open),true,'updated card stays open');
      const after=await p.evaluate(()=>scrollY);
      assert(Math.abs(after-before)<100,'scroll jumped: '+before+' → '+after);
    };
    await run('start-scheduled-production','reserve-scheduled-order');
    await run('reserve-scheduled-order','mark-paid');
    const checked=card.locator('[data-pick]');await checked.check();assert(await checked.isChecked());
    const paid=card.locator('[data-action=mark-paid]');await paid.evaluate(e=>e.scrollIntoView({block:'center'}));const before=await p.evaluate(()=>scrollY);
    await paid.tap();assert.equal(await card.evaluate(e=>e.open),true);assert.match(await card.locator('.badge').innerText(),/^pago$/i);assert(Math.abs(await p.evaluate(()=>scrollY)-before)<100);
    // A remote change refreshes the same screen without collapsing this card.
    await p.waitForFunction(()=>window.testState.orders.find(o=>o.id==='o15').status==='paid');
    await p.evaluate(()=>{window.testState.orders=window.testState.orders.map(o=>o.id==='o0'?{...o,customer:'Cliente atualizado na nuvem'}:o);window.testRevision++;window.dispatchEvent(new Event('focus'))});
    await p.getByText('Cliente atualizado na nuvem',{exact:true}).waitFor();
    assert.equal(await card.evaluate(e=>e.open),true);
    assert(await p.evaluate(()=>scrollY)>800);
    await go('home');
    console.log(width+'px '+route+': produção, reserva, pagamento, sincronização e navegação');
   }
   await c.close();
  }
 } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
