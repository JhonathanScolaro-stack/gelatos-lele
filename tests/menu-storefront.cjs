// Isolated browser regression for v86. No cloud, no real requests or data.
const http=require('http'),fs=require('fs'),path=require('path');
const home=process.cwd();
const fixture={brand:'Gelatos Lelê',intro:'Geladinhos artesanais preparados com carinho.',catalogAvailabilityMode:'hours',scheduledEnabled:true,scheduledLeadDays:2,deliveryModes:'Retirada,Entrega',deliveryZones:[{id:'thermas',name:'Thermas',fee:8,requiresThermasAddress:true}],freeDeliveryMinItems:5,phone:'14999999999',categories:[{id:'gourmet',name:'Gourmet'},{id:'agua',name:'Geladinho de água'},{id:'especial',name:'Especiais da Lelê'}],products:[{id:'ninho',name:'Ninho com Nutella',description:'Leite e creme de avelã',price:7,available:4,categoryId:'gourmet'},{id:'abacaxi',name:'Abacaxi com doce de leite',price:6,available:2,categoryId:'gourmet'},{id:'limao',name:'Limão',price:4,available:0,categoryId:'agua'},{id:'morango',name:'Morango',price:8,available:10,categoryId:'especial'}]};
const mock=cat=>'window.GelatosCloud={hasSession:()=>false,getCatalog:async()=>('+JSON.stringify(cat)+'),getCatalogImages:async()=>({images:{}}),placeCustomerOrder:async function(p){window.__payload=p;return {id:"SIMULADO",orderKind:p.orderKind,scheduledFor:p.scheduledFor,deliveryMode:p.mode,paymentMethod:p.payment,total:p.items.reduce((s,i)=>s+i.quantity*7,0),items:p.items.map(i=>({...i,productName:"Sabor teste",saleUnitPrice:7,total:i.quantity*7,reservedQuantity:Math.min(i.quantity,4),pendingProductionQuantity:Math.max(0,i.quantity-4)}))}}};';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const html=String.raw`<!doctype html><meta charset="utf-8"><title>Gelatos v86 - testes isolados</title><style>body{font:14px system-ui;background:#f5f5f5}iframe{height:850px;border:1px solid #aaa}pre{white-space:pre-wrap}</style><h1>Validação do novo cardápio</h1><pre id="results">Executando…</pre><section id="frames"></section><script>
(async()=>{
const out=document.getElementById('results'), notes=[];
const log=s=>{notes.push(s);out.textContent=notes.join('\n')};
const check=(value,label)=>{if(!value)throw Error(label);log('OK '+label)};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await pause(50)}throw Error('Timeout')};
const make=async(width,closed=false)=>{let f=document.createElement('iframe');f.width=width;f.src='customer.html?fixture=1'+(closed?'&closed=1':'')+'&w='+width;document.querySelector('#frames').append(f);await wait(()=>f.contentDocument?.querySelector(closed?'.catalog-open-status.is-closed':'.menu-header'));return f};
const click=(d,s)=>{const x=d.querySelector(s);if(!x)throw Error('Elemento ausente '+s);x.click()};
const fill=(d,s,v)=>{let x=d.querySelector(s);x.value=v;x.dispatchEvent(new x.ownerDocument.defaultView.Event('input',{bubbles:true}));if(x.tagName==='SELECT')x.dispatchEvent(new x.ownerDocument.defaultView.Event('change',{bubbles:true}))};
const visible=(d,s)=>[...d.querySelectorAll(s)].filter(x=>x.getClientRects().length);
try{
for(const w of [320,360,390,412,768,1024]){
let f=await make(w),d=f.contentDocument;
check(d.documentElement.scrollWidth<=w,'Sem overflow '+w+'px');
check(visible(d,'[data-menu-product]').length===4,'Todos os sabores visíveis '+w+'px');
check(f.contentWindow.getComputedStyle(d.querySelector('#menuSearch')).fontSize==='14px','Busca 14px '+w+'px');
fill(d,'#menuSearch','limao');check(visible(d,'[data-menu-product]').length===1&&visible(d,'[data-menu-product]')[0].dataset.menuProduct==='limao','Busca sem acento '+w+'px');
fill(d,'#menuSearch','inválido');check(!d.querySelector('#menuEmpty').hidden,'Estado vazio '+w+'px');
fill(d,'#menuSearch','');click(d,'[data-category=gourmet]');check(visible(d,'[data-menu-product]').length===2,'Categoria gourmet '+w+'px');
click(d,'[data-category=""]');check(visible(d,'[data-menu-product]').length===4,'Todas categorias '+w+'px');
click(d,'[data-action=choose-highlight][data-product=abacaxi]');check(d.querySelector('[data-change="abacaxi:1"]'),'Destaque abre seletor correto '+w+'px');click(d,'[data-action=choose-product][data-product=ninho]');
for(let i=0;i<4;i++)click(d,'[data-change="ninho:1"]');check(d.querySelector('[data-change="ninho:1"]').disabled,'Limite estoque preservado '+w+'px');
fill(d,'[name=customer]','Cliente fictício');fill(d,'[name=phone]','14999887766');click(d,'[data-kind=scheduled]');click(d,'[data-action=choose-product][data-product=ninho]');if(!d.querySelector('[data-change="ninho:1"]'))click(d,'[data-action=choose-product][data-product=ninho]');
click(d,'[data-change="ninho:1"]');check(d.querySelector('[name=customer]').value==='Cliente fictício','Rascunho preservado '+w+'px');
check(d.querySelector('[name=scheduledFor]').value,'Data encomenda '+w+'px');fill(d,'[name=mode]','Entrega');fill(d,'[name=zoneId]','thermas');check(d.querySelector('[name=thermasGleba]'),'Campos Thermas '+w+'px');fill(d,'[name=thermasGleba]','2');for(const n of ['thermasQuadra','thermasLote','thermasRua','thermasNumero'])fill(d,'[name='+n+']','123');
click(d,'#customerOrder button.primary');await wait(()=>d.querySelector('.checkout-review'));check(d.querySelector('.checkout-review').innerText.includes('Encomenda para'),'Revisão da encomenda '+w+'px');click(d,'.checkout-review button.primary');await wait(()=>d.querySelector('.confirmation'));check(f.contentWindow.__payload.items[0].quantity===5,'Payload 5 unidades '+w+'px');check(f.contentWindow.__payload.orderKind==='scheduled','Tipo encomenda '+w+'px');check(f.contentWindow.__payload.address.includes('Gleba 2'),'Endereço Thermas '+w+'px');f.remove();
}
let closed=await make(390,true);check(!closed.contentDocument.querySelector('#customerOrder'),'Calendário fechado bloqueia checkout');closed.remove();log('PASSOU tudo — nenhuma operação real.');await make(390);
}catch(e){log('FALHA '+e.message)}
})()
</script>`;
http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'); if(u.pathname==='/test-v86.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
let f=path.resolve(home,'.'+u.pathname);if(f===home)f+='/index.html';if(!f.startsWith(home+path.sep)||!fs.existsSync(f)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream');if(path.basename(f)==='cloud-sync.js'){const ref=new URL(req.headers.referer||'http://localhost/');const cat=ref.searchParams.get('closed')?{...fixture,catalogAvailabilityMode:'calendar',catalogOpenDates:[]}:fixture;return res.end(mock(cat))}if(path.basename(f)==='service-worker.js'){return res.end('/* no service worker in fixture test */')}res.end(fs.readFileSync(f));}).listen(4173,'127.0.0.1',()=>console.log('Testes em http://127.0.0.1:4173/test-v86.html'));
