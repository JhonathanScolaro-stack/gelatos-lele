// Isolated, synthetic checkout: commit/drop-response/restore scenarios without live orders.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{chromium}=require('playwright');
const home=process.cwd(),types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const fixture={brand:'Gelatos Lelê',catalogAvailabilityMode:'hours',scheduledEnabled:true,scheduledLeadDays:2,deliveryModes:'Retirada',categories:[{id:'gourmet',name:'Gourmet'}],products:[{id:'ninho',name:'Ninho com Nutella',description:'Sabor fictício',price:7,available:2,categoryId:'gourmet'}]};
const js=`window.GelatosCloud={hasSession:()=>false,getCatalog:async()=>await(await fetch('/fixture/catalog')).json(),getCatalogImages:async()=>({images:{}}),placeCustomerOrder:async p=>{const r=await fetch('/fixture/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});const data=await r.json();if(!r.ok){const e=new Error(data.error);e.status=r.status;throw e;}return data;}};`;
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');let f=path.resolve(home,'.'+u.pathname);if(f===home)f=path.join(home,'index.html');if(!f.startsWith(home+path.sep)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');if(path.basename(f)==='cloud-sync.js')return res.end(js);if(path.basename(f)==='service-worker.js')return res.end('/* no service worker */');res.end(fs.readFileSync(f));});
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 let checks=0;
 for(const scenario of ['last-units','scheduled-edit','lost-before-save','initial-reject','closed-after-save']){
  const context=await browser.newContext({viewport:{width:scenario==='last-units'?360:412,height:820},serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(8000);const orders=new Map(),payloads=[];let stock=2,postCalls=0;
  await page.route('**/fixture/catalog',r=>r.fulfill({json:{...fixture,...(scenario==='closed-after-save'&&postCalls?{catalogAvailabilityMode:'calendar',catalogOpenDates:[]}:{}),products:[{...fixture.products[0],available:stock}]}}));
  await page.route('**/fixture/order',async route=>{
   const p=route.request().postDataJSON();postCalls++;payloads.push(p);
   if(postCalls===1&&scenario==='initial-reject')return route.fulfill({status:400,json:{error:'Condição de teste inválida.'}});
   if(postCalls===1&&scenario==='lost-before-save')return route.abort();
   let saved=orders.get(p.requestId);
   if(!saved){const n=p.items[0].quantity;const reserved=Math.min(n,stock);stock-=reserved;saved={id:'FIXTURE-'+(orders.size+1),requestId:p.requestId,status:p.orderKind==='scheduled'?'scheduled':'reserved',orderKind:p.orderKind,scheduledFor:p.scheduledFor,deliveryMode:p.mode,paymentMethod:p.payment,total:n*7,items:[{productId:'ninho',productName:'Ninho com Nutella',quantity:n,saleUnitPrice:7,total:n*7,reservedQuantity:reserved,pendingProductionQuantity:n-reserved}]};orders.set(p.requestId,saved);}
   if(postCalls===1&&scenario!=='initial-reject')return route.abort();return route.fulfill({json:saved});
  });
  const L=x=>page.locator(x);
  await page.goto(base+'/customer.html');await L('.menu-header').waitFor();
  if(scenario==='scheduled-edit')await L('[data-kind=scheduled]').click();
  await L('[data-action=choose-product][data-product=ninho]').click();
  for(let i=0;i<2;i++)await L('[data-change="ninho:1"]').click();
  await L('[name=customer]').fill('Cliente Fictício');await L('[name=phone]').fill('14999887766');
  const date=scenario==='scheduled-edit'?await L('[name=scheduledFor]').inputValue():'';
  await L('#customerOrder button.primary').click();await L('.checkout-review').waitFor();
  await L('.checkout-review button.primary').click();
  if(scenario==='initial-reject'){
    await L('.menu-header').waitFor();await L('#checkoutError').waitFor();assert.equal(orders.size,0);
    await L('#customerOrder button.primary').click();await L('.checkout-review').waitFor();await L('.checkout-review button.primary').click();await L('.confirmation').waitFor();
    assert.equal(orders.size,1);assert.notEqual(payloads[0].requestId,payloads[1].requestId);checks+=4;
  }else{
    await L('h1').filter({hasText:'Confirmação pendente'}).waitFor();
    assert.equal(await L('#customerOrder').count(),0);assert.equal(await L('[data-change]').count(),0);
    assert.match(await L('.pending-order-items').innerText(),/2x Ninho com Nutella/);
    if(date)assert.match(await L('.confirmation').innerText(),new RegExp(date.split('-').reverse().join('/')));
    // Reload after loss and even when last stock is gone or calendar pauses.
    await page.reload();await L('h1').filter({hasText:'Confirmação pendente'}).waitFor();
    assert.equal(await L('#customerOrder').count(),0);
    await L('[data-action=recover-order]').click();await L('h1').filter({hasText:'Pedido recebido'}).waitFor();
    assert.deepEqual(payloads[0],payloads[1]);assert.equal(orders.size,1);assert.equal(stock,0);
    assert.match(await L('.pending-order-items').innerText(),/2x Ninho com Nutella/);
    if(date)assert.match(await L('.confirmation').innerText(),new RegExp(date.split('-').reverse().join('/')));
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('gelatos-lele-pending-order-v2')),null);
    checks+=10;await L('#newOrder').click();if(scenario==='closed-after-save'){await L('.catalog-open-status.is-closed').waitFor();assert.equal(await L('[data-menu-product]').count(),1);assert.equal(await L('#customerOrder').count(),0);}else await L('.menu-header').waitFor();
  }
  console.log('PASS',scenario);await context.close();
 }
 await browser.close();console.log('PASS',checks,'assertions');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
