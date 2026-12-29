// Public menu remains browsable when checkout is closed. All data are synthetic.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{chromium}=require('playwright');
const root=process.cwd();
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const products=[{id:'ninho',name:'Ninho com Nutella',description:'Leite e creme',price:7,available:2,categoryId:'gourmet'},{id:'limao',name:'Lim\u00e3o',description:'Sabor refrescante',price:5,available:0,categoryId:'agua'}];
const fixture={brand:'Gelatos Lele',catalogAvailabilityMode:'calendar',catalogOpenDates:[],scheduledEnabled:true,scheduledLeadDays:2,deliveryModes:'Retirada',categories:[{id:'gourmet',name:'Gourmet'},{id:'agua',name:'Geladinho de agua'}],products};
let model=fixture,posts=0;
const mock='window.GelatosCloud={hasSession:()=>false,getCatalog:async()=>await(await fetch("/fixture/catalog")).json(),getCatalogImages:async()=>({images:{}}),placeCustomerOrder:async()=>{window.testPosts=(window.testPosts||0)+1;throw Error("No real checkout in test")}}';
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/fixture/catalog'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(model))}let f=path.resolve(root,'.'+u.pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');if(path.basename(f)==='cloud-sync.js')return res.end(mock);return res.end(fs.readFileSync(f));});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 try{
 for(const width of [320,360,390,412,768,1280]){
  model=fixture;
  const c=await browser.newContext({viewport:{width,height:840},timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  const p=await c.newPage();p.on('pageerror',e=>{console.error(e);process.exitCode=1});
  await p.clock.setFixedTime(new Date('2026-12-29T19:00:00Z'));
  await p.goto(url+'/customer.html');
  const L=s=>p.locator(s);
  await L('.catalog-open-status.is-closed').waitFor();
  assert.match(await L('.catalog-open-status').innerText(),/Fechado hoje.*Em produ\u00e7\u00e3o/);
  assert.equal(await L('[data-menu-product]:visible').count(),2);
  assert.equal(await L('[data-menu-product] .price').count(),2);
  assert.equal(await L('[data-menu-product] .menu-photo').count(),2);
  assert.equal(await L('#customerOrder,.fulfillment-picker,.menu-cart-button,.mobile-cart,[data-action=choose-product],[data-action=choose-highlight],[data-change]').count(),0);
  assert.equal(await L('.catalog-open-status').evaluate(e=>e.getBoundingClientRect().top<innerHeight),true);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await L('#menuSearch').fill('limao');
  assert.equal(await L('[data-menu-product]:visible').count(),1);
  assert.equal(await L('[data-menu-product=limao]:visible').count(),1);
  assert.equal(await L('.catalog-open-status.is-closed').isVisible(),true);
  await L('#menuSearch').fill('');
  await L('[data-category=gourmet]').click();assert.equal(await L('[data-menu-product]:visible').count(),1);
  await L('[data-category=""]').click();assert.equal(await L('[data-menu-product]:visible').count(),2);
  // Reopen via refresh; both order kinds function as before.
  model={...fixture,catalogOpenDates:['2026-12-29']};
  await L('[data-action=refresh-catalog]').click();
  await L('.catalog-open-status.is-open').waitFor();
  await L('[data-action=choose-product][data-product=ninho]').click();
  await L('[data-change="ninho:1"]').click();
  await L('[name=customer]').fill('Cliente ficticio');
  await L('[name=phone]').fill('14999999999');
  // Close while a cart exists: keep it in memory, remove all checkout controls.
  model=fixture;
  await L('[data-action=refresh-catalog]').click();await L('.catalog-open-status.is-closed').waitFor();
  assert.equal(await L('#customerOrder,.menu-cart-button,.mobile-cart,[data-change]').count(),0);
  assert.equal(await L('[data-menu-product]:visible').count(),2);
  model={...fixture,catalogOpenDates:['2026-12-29']};
  await L('[data-action=refresh-catalog]').click();await L('.catalog-open-status.is-open').waitFor();
  assert.equal(await L('[name=customer]').inputValue(),'Cliente ficticio');assert.match(await L('.menu-cart-button').innerText(),/1/);
  await L('[data-kind=scheduled]').click();await L('[data-action=choose-product][data-product=limao]').click();assert.equal(await L('[data-change="limao:1"]').isEnabled(),true);
  assert.equal(await p.evaluate(()=>window.testPosts||0),0);
  // Weekly disabled day uses its own truthful closing label.
  model={...fixture,catalogAvailabilityMode:'hours',catalogHours:{2:{enabled:false}}};
  await L('[data-action=refresh-catalog]').click();await L('.catalog-open-status.is-closed').waitFor();assert.match(await L('.catalog-open-status').innerText(),/Fechado hoje/);assert.equal(await L('#customerOrder').count(),0);
  console.log(width+'px: closed calendar/weekly browsing, search, categories, no checkout; reopening retains draft.');
  await c.close();
 }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
