const { chromium }=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=process.cwd();
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const stamp='2026-12-28',closedStamp='2026-12-27';
const fixture={settings:{catalogName:'Gelatos Lele',catalogIntro:'Geladinhos artesanais',catalogPhone:'11999999999',catalogAvailabilityMode:'calendar',catalogOpenDates:[stamp],scheduledEnabled:true,scheduledLeadDays:2,deliveryModes:'Retirada,Entrega',deliveryZones:[{id:'cidade',name:'Cidade',fee:5},{id:'thermas',name:'Thermas',fee:8,requiresThermasAddress:true}]},recipes:[{id:'r1',name:'Chocolate com morango e leite condensado',saleUnitPrice:6,yieldUnits:10,productCategoryId:'gourmet',items:[{supplyId:'su1',quantity:1,unit:'kg'}],active:true}],supplies:[{id:'su1',name:'Chocolate em pó com embalagem de 1 kg',quantity:40,averageUnitCost:10,unit:'kg',category:'ingredient'}],readyStock:[{recipeId:'r1',name:'Chocolate com morango e leite condensado',productName:'Chocolate com morango e leite condensado',quantity:28,unitCost:2,saleUnitPrice:6}],orders:[{id:'o1',customer:'Cliente fictício de nome comprido de teste',phone:'11999999999',date:stamp,status:'paid',paymentMethod:'Pix',paidAt:stamp,total:12,items:[{productId:'r1',productName:'Chocolate com morango e leite condensado',quantity:2,saleUnitPrice:6,total:12}],tags:['Rota teste']}],suppliers:[{id:'s1',name:'Fornecedor de teste com nome comprido'}],resellers:[{id:'p1',name:'Revendedor de teste'}]};
const catalog={...fixture.settings,brand:'Gelatos Lele',intro:'Geladinhos artesanais preparados com carinho. Confira os sabores.',phone:'11999999999',deliveryZones:fixture.settings.deliveryZones,products:[{id:'r1',name:'Chocolate com morango e leite condensado',price:6,available:28,categoryId:'gourmet',productCategoryId:'gourmet',description:'Geladinho artesanal'},{id:'r2',name:'Limão',price:4,available:0,categoryId:'agua',productCategoryId:'agua'}]};
const mock=(session=true,cat=catalog)=>'window.GelatosCloud={hasSession:()=>'+session+',getState:async()=>({state:'+JSON.stringify(fixture)+',revision:1}),getRevision:async()=>({revision:1}),getCatalog:async()=>('+JSON.stringify(cat)+'),getCatalogImages:async()=>({}),email:()=>"teste@example.invalid",role:()=>"owner",listBackups:async()=>[],listTeam:async()=>[],isPasswordRecovery:()=>false,placeCustomerOrder:async function(p){window.__payload=p;return {id:"teste-1",orderKind:p.orderKind,scheduledFor:p.scheduledFor,deliveryMode:p.mode,paymentMethod:p.payment,total:p.items.reduce((s,i)=>s+i.quantity*(i.productId==="r1"?6:4),0),items:p.items.map(i=>({...i,productName:"Sabor teste",saleUnitPrice:6,total:i.quantity*6}))}}};';
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.join(root,new URL(req.url,'http://localhost').pathname);if(f.endsWith('/'))f+='index.html';if(!f.startsWith(root)||!fs.existsSync(f)){res.writeHead(404);return res.end()};res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),headless:true,args:['--no-sandbox']});
 const failures=[], reports=[];
 let screenshots=process.env.SCREENSHOTS==='1';
 const widths=[320,360,390,412,768,1280];
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:width<500?840:900},timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
  await context.route('**/*',r=>{if(!r.request().url().startsWith(url))return r.abort();if(r.request().url().includes('/cloud-sync.js'))return r.fulfill({contentType:'application/javascript',body:mock()});r.continue()});
  const page=await context.newPage();page.on('pageerror',e=>failures.push({width,error:e.message}));page.on('dialog',d=>d.dismiss());
  await page.clock.setFixedTime(new Date('2026-12-28T15:00:00Z'));
  await page.goto(url);await page.locator('.app-shell').waitFor({timeout:5000});
  const routes=await page.locator('.drawer [data-route]').evaluateAll(x=>x.map(e=>e.dataset.route));
  const uniq=[...new Set(routes)];
  for(const route of uniq){
   await page.locator('.drawer [data-route="'+route+'"]').first().evaluate(e=>e.click());await page.waitForTimeout(25);
   const checks=await page.evaluate(()=>{const main=document.querySelector('.app-shell main');const w=window.innerWidth;const bad=[...main.querySelectorAll('button,input,select,textarea,.panel,.list-card,.metric,.form-field')].filter(e=>{if(!e.getClientRects().length)return false;const x=e.getBoundingClientRect();return x.width>0&&(x.left < -2||x.right>w+2)}).slice(0,6).map(e=>({tag:e.tagName,cls:e.className,text:e.innerText?.slice(0,50),rect:[Math.round(e.getBoundingClientRect().left),Math.round(e.getBoundingClientRect().right)]}));return {heading:main.querySelector('h1,h2')?.innerText,overflow:document.documentElement.scrollWidth>w+1,bad};});
   reports.push({width,route,...checks});if(checks.overflow||checks.bad.length)failures.push({width,route,...checks});
   if(screenshots&&width===390&&['home','orders:new','reports:orders','settings:catalog'].includes(route))await page.screenshot({path:'/tmp/gelatos-'+route.replace(':','-')+'.png',fullPage:false});
  }

  await page.locator('.drawer [data-route="stock:ready"]').first().evaluate(e=>e.click());
  await page.locator('[data-action="edit-ready"]').first().evaluate(e=>e.click());
  const fontStyles=await page.locator('#readyEditForm textarea,#readyEditForm input:not([type=hidden]),#readyEditForm button.primary,#readyEditForm button.outline').evaluateAll(nodes=>nodes.map(el=>({tag:el.tagName,name:el.name||el.textContent,px:getComputedStyle(el).fontSize,weight:getComputedStyle(el).fontWeight})));
  assert(fontStyles.some(x=>x.name==='adjustmentReason'));
  for(const x of fontStyles){assert.equal(x.px,'15px',JSON.stringify({width,...x}));assert.equal(x.weight,x.tag==='BUTTON'?'850':'400',JSON.stringify({width,...x}));}
  await page.locator('#readyEditForm textarea').fill('Para dar baixa');
  if(screenshots&&width===390)await page.screenshot({path:'/tmp/gelatos-ready-font.png',fullPage:true});
  await page.goto(url+'/customer.html');await page.locator('.fulfillment-picker').waitFor({timeout:5000});
  await page.locator('[data-action=toggle-category]').filter({hasText:'gourmet'}).click();await page.locator('[data-action=choose-product][data-product=r1]').click();await page.locator('[data-change="r1:1"]').click();
  const customerFontStyles=await page.locator('input:not([type=checkbox]):not([type=radio]):not([type=hidden]),select,textarea,button.primary,button.outline,.mobile-cart button').evaluateAll(nodes=>nodes.filter(el=>el.getClientRects().length).map(el=>({tag:el.tagName,px:getComputedStyle(el).fontSize,weight:getComputedStyle(el).fontWeight})));
  for(const x of customerFontStyles){assert.equal(x.px,'15px',JSON.stringify({width,...x}));assert.equal(x.weight,x.tag==='BUTTON'?'850':'400',JSON.stringify({width,...x}));}
  let overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  reports.push({width,route:'customer:cart',overflow});if(overflow)failures.push({width,route:'customer:cart'});
  if(screenshots&&width===390)await page.screenshot({path:'/tmp/gelatos-customer.png'});
  await context.close();
 }
 console.log(JSON.stringify({checked:reports.length,failures,reports},null,2));
 await browser.close();server.close();if(failures.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
