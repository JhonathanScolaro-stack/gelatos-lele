const {chromium}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=process.cwd();
const date='2026-12-28', flavors=['Ninho com Nutella','Abacaxi com doce de leite'];
const order=(id,tag,status='scheduled',extra={})=>({id,customer:'Cliente '+id,date,dueDate:'2027-01-02',scheduledFor:'2027-01-02',status,orderKind:'scheduled',paymentMethod:'Pix',total:24,tags:[tag],items:flavors.map((name,i)=>({productId:'r'+(i+1),productName:name,quantity:i+1,saleUnitPrice:8,total:(i+1)*8,reservedQuantity:id==='1'&&i===0?1:0,pendingProductionQuantity:id==='1'&&i===0?0:i+1})),...extra});
const fixture={settings:{scheduledEnabled:true,scheduledLeadDays:1,deliveryModes:'Retirada'},recipes:flavors.map((name,i)=>({id:'r'+(i+1),name,saleUnitPrice:8,yieldUnits:10,items:[]})),readyStock:flavors.map((name,i)=>({id:'s'+i,recipeId:'r'+(i+1),name,quantity:50,unitCost:2,saleUnitPrice:8})),orders:[...['1','2','3','4'].map(id=>order(id,'Lote A')),order('5','Lote B'),order('6','Cancelado','cancelled'),order('7','Outro','scheduled',{archived:true}),order('8','Outro','scheduled',{source:'revenda'})]};
const mock='window.testState='+JSON.stringify(fixture)+';window.rev=1;window.saves=0;window.GelatosCloud={hasSession:()=>true,getState:async()=>({state:window.testState,revision:window.rev}),getRevision:async()=>({revision:window.rev}),saveState:async(state)=>{window.saves++;window.testState=structuredClone(state);return {revision:++window.rev}},email:()=>"test@example.invalid",role:()=>"owner",isPasswordRecovery:()=>false};';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.join(root,new URL(req.url,'http://localhost').pathname);if(f.endsWith('/'))f+='index.html';if(!fs.existsSync(f)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');res.end(f.endsWith('/cloud-sync.js')?mock:fs.readFileSync(f))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 try {
  for(const width of [320,360,390,412,768,1280]){
   const c=await browser.newContext({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500,timezoneId:'America/Sao_Paulo',serviceWorkers:'block',acceptDownloads:true});
   await c.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());const p=await c.newPage();
   p.on('pageerror',error=>{console.error(error);process.exitCode=1});
   await p.clock.setFixedTime(new Date('2026-12-28T15:00:00Z'));await p.goto(url);await p.locator('.app-shell').waitFor();
   const go=async route=>p.locator('.drawer [data-route="'+route+'"]').first().evaluate(e=>e.click());
   const action=name=>p.locator('[data-action='+name+']');
   const overflow=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'overflow '+width);
   await go('orders:history');await action('toggle-order-selection').click();
   assert.equal(await p.locator('[data-select-order]').count(),5);assert.equal(await action('view-order-summary').isEnabled(),false);
   await p.locator('[data-order-tag-filter]').selectOption('Lote A');
   await p.locator('[data-select-order="1"]').check();await p.locator('[data-select-order="2"]').check();
   assert.equal(await p.locator('[data-select-order]:checked').count(),2);
   await action('view-order-summary').click();await p.locator('.production-summary-table').waitFor();
   assert.deepEqual(await p.locator('.production-summary-table tbody tr').allTextContents(),['Abacaxi com doce de leite44','Ninho com Nutella21']);
   await p.locator('.in-app-back').click();assert.equal(await p.locator('[data-select-order]:checked').count(),2);
   await action('select-visible-orders').click();assert.equal(await p.locator('[data-select-order]:checked').count(),4);
   await overflow();await action('view-order-summary').click();
   assert.deepEqual(await p.locator('.production-summary-table tbody tr').allTextContents(),['Abacaxi com doce de leite88','Ninho com Nutella43']);
   assert.deepEqual(await p.locator('.production-summary-table tfoot td').allTextContents(),['12','11']);await overflow();
   assert.equal(await p.evaluate(()=>window.saves),0,'summary must not write cloud data');
   if(width===390)await p.screenshot({path:'/tmp/gelatos-production-summary-v84.png'});
   await p.locator('.in-app-back').click();await p.locator('[data-order-tag-filter]').selectOption('Lote B');assert.equal(await p.locator('[data-select-order]:checked').count(),0);
   await p.locator('[data-order-tag-filter]').selectOption('Lote A');
   await action('select-visible-orders').click();await action('select-visible-orders').click();assert.equal(await action('view-order-summary').isEnabled(),false);
   await go('reports:orders');await action('toggle-report-filters').click();await p.locator('[data-filter=tag]').selectOption('Lote A');
   assert.match(await p.locator('.report-summary').innerText(),/unidades: 12/);
   const download=p.waitForEvent('download');await action('export-xlsx').click();const file=await download;const target='/tmp/gelatos-summary-test-'+width+'.xlsx';await file.saveAs(target);
   execFileSync('python',['-c',`import openpyxl,sys
w=openpyxl.load_workbook(sys.argv[1],data_only=True)
assert w.sheetnames==['Pedidos','Itens por pedido','Totais por sabor']
p=list(w['Pedidos'].values)
assert len(p)==5 and all(r[3]==3 for r in p[1:]) and all('1 × Ninho' in r[2] and '2 × Abacaxi' in r[2] for r in p[1:])
i=list(w['Itens por pedido'].values)
assert len(i)==9 and sum(r[5] for r in i[1:])==12
t=list(w['Totais por sabor'].values)
assert t[1:]==[('Abacaxi com doce de leite',8,8),('Ninho com Nutella',4,3),('TOTAL',12,11)],t
`,target]);fs.unlinkSync(target);
   await go('orders:history');await p.locator('[data-order-tag-filter]').selectOption('');await action('new-order-from-history').click();await p.locator('#orderForm').waitFor();
   assert.equal(await p.locator('[name=customer]').inputValue(),'');
   await p.locator('[name=customer]').fill('Novo cliente');
   await p.locator('[data-order-product="0"]').selectOption('r1');
   await p.locator('#orderForm button.primary').click();await p.locator('.screen-orders-history').waitFor();
   await action('new-order-from-history').click();await p.locator('#orderForm').waitFor();assert.equal(await p.locator('[name=customer]').inputValue(),'');
   assert.equal(await p.locator('[data-order-product="0"]').inputValue(),'');
   await c.close();console.log(width+'px: seleção, soma 4+8, saldo 3+8, filtros, Excel e novo pedido em sequência');
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
