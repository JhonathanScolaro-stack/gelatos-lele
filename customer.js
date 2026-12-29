(() => {
  'use strict';

  const root = document.getElementById('customerApp');
  const businessDate = window.GelatosDate;
  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const num = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    let text = String(value ?? '').trim().replace(/\s/g, '');
    if (text.includes(',') && text.includes('.')) text = text.replace(/\./g, '').replace(',', '.'); else text = text.replace(',', '.');
    const number = Number(text.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(number) ? number : 0;
  };
  const availability = product => Math.max(0, Math.floor(num(product?.available)));
  const productType = value => {
    const type = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR');
    if (type === 'agua') return 'Água';
    if (type === 'leite') return 'Leite';
    return 'Gourmet';
  };
  const categorySlug = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const DEFAULT_CATEGORIES = [
    { id: 'agua', name: 'Geladinho de água' },
    { id: 'leite', name: 'Geladinho de leite' },
    { id: 'gourmet', name: 'Geladinho gourmet' }
  ];
  const legacyCategoryId = value => {
    const type = productType(value);
    return type === 'Água' ? 'agua' : type === 'Leite' ? 'leite' : 'gourmet';
  };
  const managementUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'index.html?v=62';
  const openedFromManagement = () => new URLSearchParams(location.search).get('gestao') === '1';
  const ORDER_ATTEMPT_KEY = 'gelatos-lele-customer-order-attempt-v1';
  const PENDING_ORDER_KEY = 'gelatos-lele-pending-order-v2';
  const CUSTOMER_CLIENT_KEY = 'gelatos-lele-customer-client-v1';
  const PUBLIC_IMAGE_CACHE_PREFIX = 'gelatos-lele-public-image-v1:';
  const CATALOG_LOGO_ID = '__catalog_logo__';
  const DEFAULT_CATALOG_LOGO = 'logo-transparente-v2.png';
  const newAttemptId = () => (window.crypto?.randomUUID?.() || (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)));
  const customerClientId = () => {
    let value = localStorage.getItem(CUSTOMER_CLIENT_KEY);
    if (!value) {
      value = newAttemptId() + '-' + newAttemptId();
      localStorage.setItem(CUSTOMER_CLIENT_KEY, value);
    }
    return value;
  };
  const managementBack = () => (openedFromManagement() || window.GelatosCloud?.hasSession?.())
    ? '<button type="button" class="back-app" data-action="back-customer">← Gestão</button>'
    : '';

  let catalog = null;
  let quantities = {};
  let selectedProductId = '';
  let openCategoryId = '';
  let menuSearch = '';
  let imageObserver = null;
  let reviewing = false;
  let submitting = false;
  let checkoutError = '';
  let cartObserver = null;
  let draft = { customer: '', phone: '', mode: 'Retirada', zoneId: '', address: '', thermasGleba: '', thermasQuadra: '', thermasLote: '', thermasRua: '', thermasNumero: '', locationUrl: '', payment: 'Pix', orderKind: 'ready', scheduledFor: '' };
  let orderAttemptId = '';
  let pendingOrder = readPendingOrder();
  let publicImages = Object.create(null);
  let pendingPublicImages = new Set();

  function readPendingOrder() {
    try {
      const pending = JSON.parse(sessionStorage.getItem(PENDING_ORDER_KEY) || 'null');
      const p = pending?.payload;
      if (!p || typeof p.requestId !== 'string' || p.requestId.length < 8 || typeof p.clientId !== 'string' || p.clientId.length < 16 || !Array.isArray(p.items) || !p.items.length || !Number.isFinite(pending.createdAt)) return null;
      return pending;
    } catch (_) { return null; }
  }
  function savePendingOrder(pending) {
    pendingOrder = pending;
    try { sessionStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(pending)); } catch (_) { /* In-memory recovery remains available. */ }
  }
  function clearPendingOrder() {
    pendingOrder = null;
    try { sessionStorage.removeItem(PENDING_ORDER_KEY); sessionStorage.removeItem(ORDER_ATTEMPT_KEY); } catch (_) {}
    orderAttemptId = '';
  }
  function pendingExpired() { return !!pendingOrder && Date.now() - pendingOrder.createdAt > 24 * 60 * 60 * 1000; }
  function recoveryScreen(message = '') {
    if (!pendingOrder) return;
    cartObserver?.disconnect(); imageObserver?.disconnect();
    const {payload, names} = pendingOrder;
    const quantityList = payload.items.map(item => '<li>' + esc(item.quantity) + 'x ' + esc(names?.[item.productId] || 'Geladinho') + '</li>').join('');
    const when = payload.orderKind === 'scheduled' ? 'Encomenda para ' + scheduledDateText(payload.scheduledFor) + ' (' + payload.scheduledFor.split('-').reverse().join('/') + ')' : 'Pronta entrega';
    const expired = pendingExpired();
    root.innerHTML = '<section class="hero"><h1>Confirmação pendente</h1><p>Não recebemos a resposta do seu pedido. Ele pode já estar registrado.</p></section><section class="panel confirmation"><h2>Pedido enviado</h2><p><b>' + esc(when) + '</b></p><ul class="pending-order-items">' + quantityList + '</ul><p>Para evitar pedidos em duplicidade, não altere as quantidades ou a data antes de recuperar esta confirmação. Vamos consultar ou reenviar somente o pedido original, com o mesmo identificador.</p>' + (message ? '<p class="notice" role="alert">' + esc(message) + '</p>' : '') + (expired ? '<p>Essa tentativa é antiga. Fale com a Gelatos Lelê antes de fazer outro pedido.</p>' : '<div class="checkout-actions"><button type="button" class="primary" data-action="recover-order"' + (submitting?' disabled':'') + '>' + (submitting?'Recuperando pedido…':'Recuperar confirmação') + '</button></div>') + '<p class="small">Se não conseguir confirmar, fale com a loja antes de repetir a compra.</p></section>' + catalogCredit() + customerWhatsAppButton();
  }
  async function resumePendingOrder() {
    recoveryScreen();
    // Do not rebuild/clamp the cart on resume; availability may already include
    // the reservation created by this exact attempt.
    const attempt = pendingOrder;
    try { const fresh = await window.GelatosCloud.getCatalog(); if (pendingOrder === attempt && pendingOrder) { catalog = fresh; if (!submitting) recoveryScreen(); } } catch (_) {}
  }
  function legacyCatalog() {
    try {
      const fragment = location.hash.replace(/^#c=/, '');
      if (!fragment) return null;
      const parsed = JSON.parse(decodeURIComponent(escape(atob(fragment))));
      return Array.isArray(parsed?.products) ? parsed : null;
    } catch (_) { return null; }
  }
  function imageMeta(id) {
    if (!catalog) return null;
    if (id === CATALOG_LOGO_ID) return {
      id,
      source: String(catalog.logoUrl || catalog.logo || '').trim(),
      token: String(catalog.logoToken || '').trim(),
      exists: Boolean(catalog.hasLogo || catalog.logoUrl || catalog.logo)
    };
    const product = catalog.products.find(item => String(item.id) === String(id));
    if (!product) return null;
    return {
      id: String(product.id),
      source: String(product.imageUrl || product.image || '').trim(),
      token: String(product.imageToken || '').trim(),
      exists: Boolean(product.hasImage || product.imageUrl || product.image)
    };
  }
  function imageCacheKey(id, token) {
    return token ? PUBLIC_IMAGE_CACHE_PREFIX + String(catalog?.store || 'gelatos-lele') + ':' + id + ':' + token : '';
  }
  function readCachedImage(id, token) {
    const key = imageCacheKey(id, token);
    if (!key) return '';
    try { return String(localStorage.getItem(key) || ''); } catch (_) { return ''; }
  }
  function writeCachedImage(id, token, source) {
    const key = imageCacheKey(id, token);
    if (!key || !source) return;
    try { localStorage.setItem(key, source); } catch (_) { /* O catálogo continua funcionando se o navegador estiver sem espaço. */ }
  }
  function imageSource(id) {
    const meta = imageMeta(id);
    if (!meta) return '';
    return meta.source || String(publicImages[meta.id] || '') || readCachedImage(meta.id, meta.token);
  }
  function loadCatalogImages(ids) {
    if (!catalog || !window.GelatosCloud?.getCatalogImages) return;
    const missing = [...new Set((ids || []).map(value => String(value || '')).filter(id => {
      const meta = imageMeta(id);
      return meta?.exists && !imageSource(id) && !pendingPublicImages.has(id);
    }))];
    if (!missing.length) return;
    missing.forEach(id => pendingPublicImages.add(id));
    const activeCatalog = catalog;
    window.GelatosCloud.getCatalogImages(missing).then(result => {
      if (catalog !== activeCatalog) return;
      Object.entries(result?.images || {}).forEach(([id, source]) => {
        const meta = imageMeta(id);
        if (!meta || !source) return;
        publicImages[meta.id] = String(source);
        writeCachedImage(meta.id, meta.token, String(source));
      });
      hydrateCatalogImages();
    }).catch(() => {
      // Foto indisponível nunca impede o cliente de consultar estoque ou pedir.
    }).finally(() => missing.forEach(id => pendingPublicImages.delete(id)));
  }
  function menuImage(product) {
    const source = imageSource(product.id);
    return '<span class="menu-photo" data-menu-image="' + esc(product.id) + '">' + (source ? '<img loading="lazy" src="' + esc(source) + '" alt="' + esc(product.name) + '">' : '<span class="image-placeholder" aria-hidden="true">❄</span>') + '</span>';
  }
  function hydrateCatalogImages() {
    root.querySelectorAll('[data-menu-image]').forEach(node => {
      const id = node.dataset.menuImage;
      const src = imageSource(id);
      if (!src) return;
      if (id === CATALOG_LOGO_ID) {
        if (node.getAttribute('src') !== src) node.src = src;
        return;
      }
      if (node.querySelector('img')) return;
      const img = document.createElement('img');
      img.src = src; img.loading = 'lazy';
      img.alt = catalog.products.find(p => String(p.id) === id)?.name || '';
      node.replaceChildren(img);
    });
  }
  function watchCatalogImages() {
    imageObserver?.disconnect();
    const nodes = [...root.querySelectorAll('.menu-photo[data-menu-image]')];
    if (!('IntersectionObserver' in window)) return;
    imageObserver = new IntersectionObserver(entries => {
      const ids = [];
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        imageObserver.unobserve(entry.target);
        ids.push(entry.target.dataset.menuImage);
      });
      // Only visible or about-to-be-visible products; never fetch the full catalog.
      if (ids.length) loadCatalogImages(ids);
    }, { rootMargin: '80px', threshold: 0 });
    nodes.forEach(node => imageObserver.observe(node));
  }
  function start(nextCatalog, preserveDraft = false) {
    const previousQuantities = quantities;
    catalog = nextCatalog;
    quantities = Object.fromEntries(catalog.products.map(product => {
      const previous = preserveDraft ? num(previousQuantities[product.id]) : 0;
      // Ao atualizar o catálogo, não deixamos no carrinho uma quantidade que
      // outro cliente já reservou. Encomendas continuam sem esse teto porque
      // elas podem entrar na programação de produção.
      return [product.id, isScheduled() ? previous : Math.min(previous, availability(product))];
    }));
    const modes = availableModes();
    if (!preserveDraft) {
      draft = { customer: '', phone: '', mode: modes[0] || 'Retirada', zoneId: deliveryZones()[0]?.id || '', address: '', thermasGleba: '', thermasQuadra: '', thermasLote: '', thermasRua: '', thermasNumero: '', locationUrl: '', payment: 'Pix', orderKind: 'ready', scheduledFor: scheduledMinDate() };
      orderAttemptId = '';
      checkoutError = '';
      sessionStorage.removeItem(ORDER_ATTEMPT_KEY);
    }
    selectedProductId = '';
    openCategoryId = '';
    if (!preserveDraft) menuSearch = '';
    reviewing = false;
    publicImages = Object.create(null);
    pendingPublicImages = new Set();
    render();
    // A logo é buscada separadamente; estoque e preço nunca ficam em cache.
    // Fotos são buscadas conforme entram na região visível.
    loadCatalogImages([CATALOG_LOGO_ID]);
  }
  function availableModes() { return String(catalog?.deliveryModes || 'Retirada,Entrega').split(',').map(mode => mode.trim()).filter(Boolean); }
  function scheduledEnabled() { return catalog?.scheduledEnabled !== false; }
  function scheduledLeadDays() { return Math.max(2, Math.min(30, Math.floor(num(catalog?.scheduledLeadDays || 2)))); }
  function catalogAvailability(now = new Date()) {
    if (catalog?.catalogAvailabilityMode === 'calendar') {
      const date = businessDate.dateKey(now);
      const open = Array.isArray(catalog.catalogOpenDates) && catalog.catalogOpenDates.includes(date);
      return open ? { open: true, label: 'Aberto hoje', detail: 'Escolha seus sabores e envie o pedido.' } : { open: false, label: 'Fechado hoje · Em produção', detail: 'Estamos preparando novos geladinhos. Confira nossos sabores normalmente.' };
    }
    const day = businessDate.weekday(now);
    const entry = catalog?.catalogHours?.[day] || catalog?.catalogHours?.[String(day)];
    // Empresas que já usavam o cardápio antes deste recurso ainda não têm a
    // agenda salva. Mantemos o acesso delas aberto até a proprietária definir
    // horários, para não interromper vendas em uma atualização.
    if (!entry) return { open: true, label: 'Aberto para pedidos', detail: 'Horários de atendimento em configuração.' };
    if (entry.enabled !== true || !/^\d{2}:\d{2}$/.test(String(entry.open || '')) || !/^\d{2}:\d{2}$/.test(String(entry.close || ''))) return { open: false, label: 'Fechado hoje', detail: 'Pedidos pelo cardápio estão fechados hoje.' };
    const current = businessDate.hourMinute(now);
    const open = current >= entry.open && current < entry.close;
    return open ? { open: true, label: 'Aberto hoje até ' + entry.close, detail: 'Você pode montar e enviar seu pedido agora.' } : { open: false, label: 'Fechado agora', detail: 'Hoje atendemos das ' + entry.open + ' às ' + entry.close + '.' };
  }
  function catalogIsOpen() { return catalogAvailability().open; }
  function availabilityBanner() {
    const status = catalogAvailability();
    return '<section role="status" class="catalog-open-status ' + (status.open ? 'is-open' : 'is-closed') + '"><span aria-hidden="true">' + (status.open ? '●' : '○') + '</span><div><b>' + esc(status.label) + '</b><small>' + esc(status.detail) + '</small></div></section>';
  }
  function scheduledMinDate() {
    return businessDate.addDays(businessDate.dateKey(), scheduledLeadDays());
  }
  function isScheduled() { return draft.orderKind === 'scheduled'; }
  function scheduledDateText(value) {
    if (!businessDate.valid(value)) return '—';
    return new Date(value + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  }
  function deliveryZones() { return (Array.isArray(catalog?.deliveryZones) ? catalog.deliveryZones : []).map((zone, index) => { const name = String(zone.name || '').trim(); return { id: String(zone.id || index), name, fee: Math.max(0, num(zone.fee)), requiresThermasAddress: Boolean(zone.requiresThermasAddress) || /(thermas|santa\s*b[aá]rbara\s*resort)/i.test(name) }; }).filter(zone => zone.name); }
  function businessWhatsAppNumber() {
    let digits = String(catalog?.phone || '').replace(/\D/g, '');
    // Para facilitar o cadastro, aceitamos um celular brasileiro com DDD e
    // acrescentamos o 55 automaticamente. Quem já informar 55 permanece igual.
    if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) digits = '55' + digits;
    return digits.length >= 12 && digits.length <= 15 ? digits : '';
  }
  function personalWhatsAppHref(phone, text) {
    const webUrl = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text);
    // Em Android, o link comum (wa.me) abre o aplicativo definido como padrão,
    // que pode ser o WhatsApp Business. Este intent aponta explicitamente para
    // o pacote do WhatsApp pessoal; se ele não estiver instalado, o navegador
    // volta com segurança para o link comum.
    if (!/Android/i.test(navigator.userAgent || '')) return { href: webUrl, target: '_blank' };
    const intent = 'intent://send?phone=' + encodeURIComponent(phone) + '&text=' + encodeURIComponent(text) + '#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=' + encodeURIComponent(webUrl) + ';end';
    return { href: intent, target: '_self' };
  }
  function customerWhatsAppButton() {
    const phone = businessWhatsAppNumber();
    if (!phone) return '';
    const link = personalWhatsAppHref(phone, 'Olá! Vim pelo cardápio da ' + String(catalog?.brand || 'Gelatos Lele') + ' e gostaria de tirar uma dúvida.');
    return '<a class="catalog-whatsapp" href="' + esc(link.href) + '" target="' + link.target + '" rel="noopener" aria-label="Falar com a Gelatos Lele no WhatsApp pessoal" title="Falar no WhatsApp pessoal"><svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M16 4.5a11.2 11.2 0 0 0-9.6 17l-1.3 5.9 6-1.5A11.2 11.2 0 1 0 16 4.5Zm0 20.4a9.1 9.1 0 0 1-4.35-1.1l-.42-.23-3.55.89.91-3.47-.27-.45A9.1 9.1 0 1 1 16 24.9Zm5-6.8c-.28-.14-1.65-.81-1.9-.9-.26-.1-.44-.14-.63.14-.18.27-.72.9-.88 1.08-.16.19-.32.21-.6.07-1.64-.81-2.72-1.45-3.8-3.29-.28-.48.28-.45.8-1.5.1-.2.05-.37-.02-.51-.07-.14-.63-1.52-.86-2.08-.23-.55-.47-.48-.64-.49h-.55c-.2 0-.51.07-.78.37-.27.3-1.03 1.01-1.03 2.46s1.06 2.85 1.2 3.05c.15.2 2.09 3.2 5.08 4.49.71.31 1.26.49 1.69.62.71.22 1.35.19 1.86.11.57-.09 1.65-.67 1.89-1.32.23-.65.23-1.21.16-1.32-.06-.12-.25-.19-.53-.33Z" fill="currentColor"/></svg></a>';
  }
  function orderWhatsAppText(result) {
    const lines = (result.items || []).map(item => (num(item.quantity) + 'x ' + String(item.productName || 'Geladinho') + ' — ' + money.format(num(item.total || (num(item.quantity) * num(item.saleUnitPrice)))))).join('\n');
    const delivery = result.deliveryMode === 'Entrega' ? ('Entrega: ' + String(result.deliveryZone || '') + (result.address ? '\nEndereço: ' + String(result.address) : '')) : 'Retirada';
    const schedule = result.orderKind === 'scheduled' && businessDate.valid(result.scheduledFor) ? 'Encomenda para ' + result.scheduledFor.split('-').reverse().join('/') + '\n\n' : '';
    return 'Olá! Fiz um pedido pelo cardápio da Gelatos Lele.\n\n' + schedule + lines + '\n\n' + delivery + '\nPagamento: ' + String(result.paymentMethod || 'Pix') + '\nTotal: ' + money.format(num(result.total)) + '\nPedido nº ' + String(result.id || result.orderId || '');
  }
  function orderWhatsAppButton(result) {
    const phone = businessWhatsAppNumber();
    if (!phone) return '';
    const link = personalWhatsAppHref(phone, orderWhatsAppText(result));
    return '<a class="outline whatsapp-order-send" href="' + esc(link.href) + '" target="' + link.target + '" rel="noopener">Enviar este pedido pelo WhatsApp</a>';
  }
  const catalogCredit = () => '<footer class="catalog-credit" aria-label="Créditos"><div class="catalog-credit-legal"><span>Todos os direitos reservados · Gelatos Lele · ' + new Date().getFullYear() + '</span><span>Ícones: <a href="https://www.flaticon.com/uicons" target="_blank" rel="noopener">Flaticon UIcons</a></span></div><div class="developer-credit" aria-label="Powered by Jhonathan Scolaro"><svg class="developer-mark" viewBox="0 0 34 28" aria-hidden="true" focusable="false"><defs><linearGradient id="customerDeveloperBlue" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#1fa5e8"/><stop offset="1" stop-color="#2468d8"/></linearGradient><linearGradient id="customerDeveloperViolet" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#7c58e7"/><stop offset="1" stop-color="#254fc8"/></linearGradient></defs><path fill="url(#customerDeveloperBlue)" d="M15.8 2.5h5.2v13.1c0 6.4-4 10-10 10-4.7 0-8.3-2-10.2-5.6l4.8-2.8c.9 1.8 2.4 2.8 4.3 2.8 3.1 0 4.9-1.7 4.9-5.3z"/><path fill="url(#customerDeveloperViolet)" d="M24.5 2.5c3.9 0 6.9 1.5 8.8 4.1l-4.1 3.1c-1.2-1.5-2.7-2.2-4.6-2.2-1.7 0-2.7.6-2.7 1.7 0 1 .8 1.5 3.8 2.2 5.4 1.3 8 3.6 8 7.6 0 4.5-3.7 7.1-9.1 7.1-4.3 0-7.7-1.7-9.8-4.7l4.3-3.1c1.4 1.8 3.2 2.8 5.5 2.8 2 0 3.1-.7 3.1-1.9 0-1.1-.8-1.6-4.1-2.4-5.2-1.2-7.7-3.5-7.7-7.4 0-4.2 3.5-6.9 8.7-6.9z"/></svg><span class="developer-credit-copy"><small>Powered by</small><b>Jhonathan Scolaro</b></span></div></footer>';
  function selectedProducts() { return catalog.products.filter(product => quantities[product.id] > 0); }
  function catalogCategories() {
    const entries = Array.isArray(catalog?.categories) ? catalog.categories : [];
    const used = new Set();
    const normalized = entries.map((category, index) => {
      const name = String(category?.name || '').trim();
      let id = categorySlug(category?.id || name) || 'categoria-' + (index + 1);
      if (!name || used.has(id)) return null;
      used.add(id);
      return { id, name };
    }).filter(Boolean);
    return normalized.length ? normalized : DEFAULT_CATEGORIES.map(category => ({ ...category }));
  }
  function categoryForProduct(product) {
    const categories = catalogCategories();
    const id = String(product?.categoryId || product?.productCategoryId || '');
    const direct = categories.find(category => category.id === id);
    if (direct) return direct;
    const legacy = categories.find(category => category.id === legacyCategoryId(product?.type || product?.productType));
    return legacy || categories[0];
  }
  function catalogGroups() {
    return catalogCategories().map(category => ({
      category,
      products: catalog.products.filter(product => categoryForProduct(product).id === category.id).sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'))
    })).filter(group => group.products.length);
  }
  function applyConfirmedStock(saved) {
    // A resposta do servidor é a fonte da verdade. Em encomendas, somente a
    // parte que já estava pronta é retirada agora; o restante fica pendente de
    // produção e não pode reduzir o estoque duas vezes.
    const reservedByProduct = Object.fromEntries((saved?.items || []).map(item => [String(item.productId), num(item.reservedQuantity ?? (saved?.orderKind === 'scheduled' ? 0 : item.quantity))]));
    selectedProducts().forEach(product => {
      const reserved = Object.prototype.hasOwnProperty.call(reservedByProduct, String(product.id))
        ? reservedByProduct[String(product.id)]
        : (isScheduled() ? 0 : num(quantities[product.id]));
      product.available = Math.max(0, num(product.available) - reserved);
    });
  }
  function isDelivery() { return String(draft.mode || '').toLocaleLowerCase('pt-BR').includes('entrega'); }
  function thermasRequired(zone) { return Boolean(zone?.requiresThermasAddress) || /(thermas|santa\s*b[aá]rbara\s*resort)/i.test(String(zone?.name || '')); }
  function deliveryAddress(result = orderTotals()) {
    if (!result.delivery) return draft.address.trim();
    if (!thermasRequired(result.zone)) {
      const fields = [draft.address.trim()];
      if (draft.locationUrl.trim()) fields.push('Localização fixa: ' + draft.locationUrl.trim());
      return fields.filter(Boolean).join('\n');
    }
    const fields = ['Thermas Resort Residence', 'Gleba ' + draft.thermasGleba, 'Quadra ' + draft.thermasQuadra, 'Lote ' + draft.thermasLote, 'Rua ' + draft.thermasRua, 'Número ' + draft.thermasNumero];
    if (draft.address.trim()) fields.push('Referência: ' + draft.address.trim());
    if (draft.locationUrl.trim()) fields.push('Localização fixa: ' + draft.locationUrl.trim());
    return fields.join('\n');
  }
  function syncDraft(form) {
    if (!form) return;
    const f = form.elements;
    if (f.customer) draft.customer = f.customer.value;
    if (f.phone) draft.phone = f.phone.value;
    if (f.mode) draft.mode = f.mode.value;
    if (f.zoneId) draft.zoneId = f.zoneId.value;
    if (f.address) draft.address = f.address.value;
    if (f.thermasGleba) draft.thermasGleba = f.thermasGleba.value;
    if (f.thermasQuadra) draft.thermasQuadra = f.thermasQuadra.value;
    if (f.thermasLote) draft.thermasLote = f.thermasLote.value;
    if (f.thermasRua) draft.thermasRua = f.thermasRua.value;
    if (f.thermasNumero) draft.thermasNumero = f.thermasNumero.value;
    if (f.locationUrl) draft.locationUrl = f.locationUrl.value;
    if (f.payment) draft.payment = f.payment.value;
    if (f.scheduledFor) draft.scheduledFor = f.scheduledFor.value;
  }
  function orderTotals() {
    const selected = selectedProducts();
    const quantity = selected.reduce((sum, product) => sum + quantities[product.id], 0);
    const subtotal = selected.reduce((sum, product) => sum + num(product.price) * quantities[product.id], 0);
    const zone = deliveryZones().find(item => String(item.id) === String(draft.zoneId));
    const freeByValue = num(catalog.freeDeliveryMinValue) > 0 && subtotal >= num(catalog.freeDeliveryMinValue);
    const freeByQuantity = num(catalog.freeDeliveryMinItems) > 0 && quantity >= num(catalog.freeDeliveryMinItems);
    const delivery = isDelivery();
    const free = delivery && (freeByValue || freeByQuantity);
    const fee = delivery && zone && !free && quantity > 0 ? zone.fee : 0;
    return { selected, quantity, subtotal, zone, delivery, free, fee, freeReason: freeByValue ? 'Frete grátis por valor mínimo' : freeByQuantity ? 'Frete grátis por quantidade mínima' : '', total: subtotal + fee };
  }
  function validateOrderDraft(result) {
    if (!catalogIsOpen()) return 'O cardápio está fechado para pedidos agora. Confira o horário no topo e volte durante o atendimento.';
    if (draft.customer.trim().length < 2) return 'Informe seu nome.';
    if (draft.phone.replace(/\D/g, '').length < 10) return 'Informe um WhatsApp válido para confirmar o pedido.';
    if (!result.selected.length) return 'Escolha pelo menos um geladinho.';
    if (isScheduled() && (!businessDate.valid(draft.scheduledFor) || draft.scheduledFor < scheduledMinDate())) return 'Escolha uma data a partir de ' + scheduledDateText(scheduledMinDate()) + '.';
    if (result.delivery && !result.zone) return 'Escolha o local de entrega.';
    if (result.delivery && thermasRequired(result.zone)) {
      if (!['1', '2', '3'].includes(String(draft.thermasGleba)) || ![draft.thermasQuadra, draft.thermasLote, draft.thermasRua, draft.thermasNumero].every(value => String(value || '').trim())) return 'No Thermas, informe Gleba (1, 2 ou 3), quadra, lote, rua e número.';
    } else if (result.delivery && draft.address.trim().length < 5) return 'Informe o endereço de entrega completo.';
    return '';
  }
  function cartLines(result) {
    return result.selected.length
      ? '<ul class="cart-lines">' + result.selected.map(product => '<li><span>' + quantities[product.id] + ' × ' + esc(product.name) + '</span><b>' + money.format(num(product.price) * quantities[product.id]) + '</b></li>').join('') + '</ul>'
      : '<p class="cart-empty">Nenhum geladinho selecionado ainda.</p>';
  }
  function productCard(product) {
    const available = availability(product);
    const chosen = quantities[product.id] || 0;
    const opened = String(selectedProductId) === String(product.id);
    const scheduled = isScheduled();
    const soldOut = !scheduled && available === 0;
    const maximum = scheduled ? 99 : available;
    const category = categoryForProduct(product);
    const closed = !catalogIsOpen();
    if (closed) return '<article data-menu-product="' + esc(product.id) + '" data-search="' + esc(categorySlug([product.name, product.description, category.name].join(' '))) + '" class="product catalog-closed-product"><div class="product-open product-view">' + menuImage(product) + '<span class="product-copy"><span class="product-title"><b>' + esc(product.name) + '</b></span><span class="product-description">' + esc(product.description || 'Geladinho artesanal.') + '</span><span class="price">' + money.format(num(product.price)) + '</span></span></div></article>';
    return '<article data-menu-product="' + esc(product.id) + '" data-search="' + esc(categorySlug([product.name, product.description, category.name].join(' '))) + '" class="product ' + (soldOut ? 'sold-out' : '') + (closed ? ' catalog-closed-product' : '') + '"><button class="product-open" type="button" data-action="choose-product" data-product="' + esc(product.id) + '" aria-expanded="' + opened + '">' +
      menuImage(product) +
      '<span class="product-copy"><span class="product-title"><b>' + esc(product.name) + '</b>' + (chosen ? '<em>' + chosen + ' no pedido</em>' : '') + '</span><span class="product-type category-' + esc(categorySlug(category.id)) + '">' + esc(category.name) + '</span><span class="product-description">' + esc(product.description || 'Geladinho artesanal.') + '</span><span class="price">' + money.format(num(product.price)) + '</span><span class="availability ' + (soldOut ? 'unavailable' : '') + '">' + (scheduled ? 'Disponível por encomenda' : soldOut ? 'Esgotado no momento' : available + ' disponível(is)') + '</span></span><span class="product-arrow" aria-hidden="true">' + (opened ? '−' : '+') + '</span></button>' +
      (opened ? '<section class="product-picker"><b>' + (closed ? 'Pedidos fechados neste horário.' : soldOut ? 'Este sabor está esgotado.' : 'Quantos você quer?') + '</b>' + (closed ? '<span>Confira o horário de atendimento no topo do cardápio.</span>' : soldOut ? '<span>Acompanhe o cardápio; ele volta a ficar disponível assim que houver produção.</span>' : '<div class="quantity"><button type="button" data-change="' + esc(product.id) + ':-1" aria-label="Diminuir ' + esc(product.name) + '"' + (chosen ? '' : ' disabled') + '>−</button><strong>' + chosen + '</strong><button type="button" data-change="' + esc(product.id) + ':1" aria-label="Aumentar ' + esc(product.name) + '"' + (chosen >= maximum ? ' disabled' : '') + '>+</button><small>' + (scheduled ? 'A Gelatos Lele confirmará a disponibilidade para a data escolhida.' : 'Máximo disponível: ' + available) + '</small></div>') + '<button type="button" class="picker-back" data-action="close-product">← Voltar aos sabores</button></section>' : '') +
      '</article>';
  }
  // Pequenos pictogramas próprios para o agrupamento do cardápio. Eles não
  // dependem de imagens externas e continuam claros quando novas categorias
  // forem criadas pela empresa.
  function categoryGlyph(category) {
    const id = categorySlug(category?.id || category?.name);
    if (/agua|água/.test(id)) return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s-5.5 6.2-5.5 10.2a5.5 5.5 0 0 0 11 0C17.5 9.2 12 3 12 3Z"/><path d="M9.5 15.2c.55.85 1.35 1.3 2.5 1.3"/></svg>';
    if (/leite|milk/.test(id)) return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6v3l2 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-3z"/><path d="M8 11h8M10 6h4"/></svg>';
    if (/gourmet|premium|especial/.test(id)) return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 1.35 4.65L18 9l-4.65 1.35L12 15l-1.35-4.65L6 9l4.65-1.35z"/><path d="m18.5 15 .65 2.35 2.35.65-2.35.65-.65 2.35-.65-2.35-2.35-.65 2.35-.65z"/></svg>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12V5a2 2 0 0 1 2-2h7l8 9-8 9H6a2 2 0 0 1-2-2z"/><circle cx="9" cy="8" r="1"/></svg>';
  }
  function categoryNav(groups) {
    return '<nav class="menu-categories" aria-label="Categorias do cardápio"><button type="button" data-action="toggle-category" data-category="" aria-pressed="' + !openCategoryId + '">Todos</button>' + groups.map(group => '<button type="button" data-action="toggle-category" data-category="' + esc(group.category.id) + '" aria-pressed="' + (openCategoryId === group.category.id) + '">' + categoryGlyph(group.category) + '<span>' + esc(group.category.name) + '</span></button>').join('') + '</nav>';
  }
  function categoryCard(group) {
    return '<section class="catalog-type menu-section" data-menu-category="' + esc(group.category.id) + '"><h3 class="menu-section-title">' + esc(group.category.name) + '</h3><div class="product-list">' + group.products.map(productCard).join('') + '</div></section>';
  }
  function highlightMarkup(groups) {
    const closed = !catalogIsOpen();
    const featured = groups.map(group => group.products.find(p => availability(p) > 0) || (closed || isScheduled() ? group.products[0] : null)).filter(Boolean).slice(0,6);
    if (!featured.length) return '';
    return '<section class="menu-highlights"><div class="menu-section-heading"><h2>Sabores para experimentar</h2><button type="button" data-action="jump-menu">Ver cardápio →</button></div><div class="highlight-rail">' + featured.map(product => (closed ? '<article class="highlight-card">' : '<button type="button" class="highlight-card" data-action="choose-highlight" data-product="' + esc(product.id) + '">') + menuImage(product) + '<span><b>' + esc(product.name) + '</b><strong>' + money.format(num(product.price)) + '</strong></span>' + (closed ? '</article>' : '<span class="highlight-plus" aria-hidden="true">+</span></button>')).join('') + '</div></section>';
  }
  function applyMenuFilter() {
    const words = categorySlug(menuSearch).split('-').filter(Boolean);
    let count = 0;
    root.querySelectorAll('.menu-section').forEach(section => {
      const inCategory = !openCategoryId || section.dataset.menuCategory === openCategoryId;
      let matches=0;
      section.querySelectorAll('[data-menu-product]').forEach(card => {
        const visible=inCategory && words.every(word => card.dataset.search.includes(word));
        card.hidden=!visible;
        if (visible) matches++;
      });
      section.hidden=matches===0;
      count+=matches;
    });
    const message=root.querySelector('#menuEmpty');
    if (message) message.hidden=!!count;
    const landing=root.querySelector('.menu-landing');
    if (landing) { landing.hidden=Boolean(menuSearch) && catalogIsOpen(); landing.classList.toggle('is-filtering-closed', Boolean(menuSearch) && !catalogIsOpen()); }
    const highlights=root.querySelector('.menu-highlights');
    if (highlights) highlights.hidden=!!(menuSearch || openCategoryId);
    root.querySelectorAll('[data-action="toggle-category"]').forEach(btn => btn.setAttribute('aria-pressed', String((btn.dataset.category || '')===openCategoryId)));
  }
  function fulfillmentChooser() {
    const ready = !isScheduled();
    const scheduled = isScheduled();
    return '<section class="fulfillment-picker" aria-label="Tipo de pedido"><p>Como você quer pedir?</p><div><button type="button" aria-pressed="' + ready + '" class="' + (ready ? 'selected' : '') + '" data-action="choose-order-kind" data-kind="ready"><b>Pronta entrega</b><span>Escolha somente os sabores que já estão produzidos.</span></button>' + (scheduledEnabled() ? '<button type="button" aria-pressed="' + scheduled + '" class="' + (scheduled ? 'selected' : '') + '" data-action="choose-order-kind" data-kind="scheduled"><b>Encomendar</b><span>Peça sabores para uma data futura.</span></button>' : '') + '</div>' + (scheduled ? '<label class="schedule-date">Data desejada<input name="scheduledFor" form="customerOrder" type="date" min="' + scheduledMinDate() + '" value="' + esc(draft.scheduledFor || scheduledMinDate()) + '" required><small>Encomendas precisam de pelo menos ' + scheduledLeadDays() + ' dias para preparo.</small></label>' : '') + '</section>';
  }
  function totalsMarkup(result) {
    const freightText = !result.quantity ? 'Selecione os sabores' : !result.delivery ? 'R$ 0,00 (retirada)' : result.free ? 'Grátis' : result.zone ? money.format(result.fee) : 'A combinar';
    return '<div class="total total-breakdown"><span>Subtotal dos geladinhos</span><b>' + money.format(result.subtotal) + '</b><span>Frete' + (result.freeReason ? ' · ' + esc(result.freeReason) : '') + '</span><b>' + freightText + '</b><strong>Valor total</strong><strong>' + money.format(result.total) + '</strong></div>';
  }
  function thermasFields(result) {
    if (!result.delivery || !thermasRequired(result.zone)) return '';
    const location = String(draft.locationUrl || '').trim();
    return '<section class="thermas-address"><div><h3>Endereço no Thermas</h3><p>Para a entrega chegar certinho, preencha todos os campos.</p></div><div class="thermas-grid"><label>Gleba<select name="thermasGleba" required><option value="">Selecione</option>' + ['1', '2', '3'].map(value => '<option' + (String(draft.thermasGleba) === value ? ' selected' : '') + '>' + value + '</option>').join('') + '</select></label><label>Quadra<input name="thermasQuadra" required value="' + esc(draft.thermasQuadra) + '" placeholder="Ex.: 12"></label><label>Lote<input name="thermasLote" required value="' + esc(draft.thermasLote) + '" placeholder="Ex.: 8"></label><label>Rua<input name="thermasRua" required value="' + esc(draft.thermasRua) + '" placeholder="Ex.: Rua das Palmeiras"></label><label>Número<input name="thermasNumero" required value="' + esc(draft.thermasNumero) + '" placeholder="Ex.: 123"></label></div>' + fixedLocationFields(location) + '<label>Ponto de referência (opcional)<textarea name="address" placeholder="Ex.: portaria, bloco ou instrução para entrega.">' + esc(draft.address) + '</textarea></label></section>';
  }
  function fixedLocationFields(location = String(draft.locationUrl || '').trim()) {
    return '<input name="locationUrl" type="hidden" value="' + esc(location) + '"><div class="location-actions"><button type="button" class="outline" data-action="capture-location">Usar minha localização fixa</button>' + (location ? '<a href="' + esc(location) + '" target="_blank" rel="noopener">Localização adicionada</a><button type="button" class="text-link" data-action="clear-location">Remover</button>' : '<span>Opcional: envia um ponto fixo do mapa junto do pedido.</span>') + '</div>';
  }
  function orderForm(result, zones, modes) {
    const closed = !catalogIsOpen();
    const zoneField = result.delivery ? '<label>Local de entrega<select name="zoneId" required><option value="">Selecione o local</option>' + zones.map(zone => '<option value="' + esc(zone.id) + '"' + (String(zone.id) === String(draft.zoneId) ? ' selected' : '') + '>' + esc(zone.name) + ' · frete ' + money.format(zone.fee) + '</option>').join('') + '</select></label>' : '';
    const pickupNotice = !result.delivery && String(catalog.pickupAddress || '').trim() ? '<section class="notice"><b>Endereço para retirada:</b><br>' + esc(catalog.pickupAddress).replace(/\n/g, '<br>') + '</section>' : '';
    const usingThermas = result.delivery && thermasRequired(result.zone);
    const addressLabel = result.delivery ? 'Endereço de entrega' : 'Observação para retirada (opcional)';
    const addressPlaceholder = result.delivery ? 'Rua, número, bairro e ponto de referência.' : 'Ex.: horário desejado para retirar.';
    const addressField = usingThermas ? thermasFields(result) : '<label>' + addressLabel + '<textarea name="address"' + (result.delivery ? ' required' : '') + ' placeholder="' + addressPlaceholder + '">' + esc(draft.address) + '</textarea></label>' + (result.delivery ? fixedLocationFields() : '');
    const scheduleNotice = isScheduled() ? '<section class="notice scheduled-notice"><b>Encomenda para ' + esc(scheduledDateText(draft.scheduledFor)) + '.</b><br>Depois do envio, a Gelatos Lele confirmará o preparo e o pagamento pelo WhatsApp.</section>' : '';
    return pickupNotice + '<form id="customerOrder" class="panel checkout"><h2>Seu pedido</h2>' + checkoutErrorMarkup() + scheduleNotice + cartLines(result) + '<label>Seu nome<input name="customer" required value="' + esc(draft.customer) + '" placeholder="Ex.: Maria"></label><label>WhatsApp para confirmação<input name="phone" inputmode="tel" required value="' + esc(draft.phone) + '" placeholder="Ex.: 11999999999"></label><p class="small">Usaremos somente para confirmar este pedido.</p><label>Forma de receber<select name="mode">' + modes.map(mode => '<option' + (mode === draft.mode ? ' selected' : '') + '>' + esc(mode) + '</option>').join('') + '</select></label>' + zoneField + addressField + '<label>Forma de pagamento<select name="payment"><option' + (draft.payment === 'Pix' ? ' selected' : '') + '>Pix</option><option' + (draft.payment === 'Dinheiro' ? ' selected' : '') + '>Dinheiro</option><option' + (draft.payment === 'Crédito' ? ' selected' : '') + '>Crédito</option><option' + (draft.payment === 'Débito' ? ' selected' : '') + '>Débito</option></select></label>' + totalsMarkup(result) + '<button class="primary"' + (closed ? ' disabled' : '') + '>' + (closed ? 'Pedidos fechados agora' : 'Revisar pedido') + '</button><p class="small">' + (closed ? 'O cardápio volta a aceitar pedidos no próximo horário de atendimento.' : 'Antes de enviar, você verá itens, frete, endereço e valor total.') + '</p></form>';
  }
  function reviewForm(result) {
    const deliveryText = result.delivery ? (result.zone?.name || 'Local não informado') : 'Retirada';
    const addressText = result.delivery ? deliveryAddress(result) : (catalog.pickupAddress || draft.address || 'A combinar');
    const orderDescription = isScheduled() ? 'Ao enviar, o que já estiver pronto será separado para você; somente os sabores restantes entram na programação de produção. A confirmação será enviada pelo WhatsApp.' : 'Ao enviar, o estoque será reservado por um tempo limitado até a Gelatos Lele aprovar o pedido.';
    const scheduling = isScheduled() ? '<dt>Encomenda para</dt><dd>' + esc(scheduledDateText(draft.scheduledFor)) + '</dd>' : '';
    return '<form id="customerOrder" class="panel checkout checkout-review"><h2>Confira seu pedido</h2>' + checkoutErrorMarkup() + '<p class="small">' + orderDescription + '</p>' + cartLines(result) + '<dl class="review-details"><dt>Cliente</dt><dd>' + esc(draft.customer) + '</dd><dt>WhatsApp</dt><dd>' + esc(draft.phone) + '</dd>' + scheduling + '<dt>Recebimento</dt><dd>' + esc(draft.mode) + '</dd><dt>Local</dt><dd>' + esc(deliveryText) + '</dd><dt>Endereço</dt><dd>' + esc(addressText).replace(/\n/g, '<br>') + '</dd><dt>Pagamento</dt><dd>' + esc(draft.payment) + '</dd></dl>' + totalsMarkup(result) + '<div class="checkout-actions"><button type="button" class="outline" data-action="edit-checkout">Editar pedido</button><button class="primary">Enviar pedido</button></div></form>';
  }
  function checkoutErrorMarkup() { return '<p class="checkout-error" id="checkoutError" role="alert"' + (checkoutError ? '' : ' hidden') + '>' + esc(checkoutError) + '</p>'; }
  function showCheckoutError(message) {
    checkoutError = message;
    const node = document.getElementById('checkoutError');
    if (node) { node.textContent = message; node.hidden = !message; node.scrollIntoView({block:'center', behavior:'smooth'}); }
  }
  function jumpToCheckout() {
    document.getElementById('customerOrder')?.scrollIntoView({block:'start',behavior:'smooth'});
  }
  function mobileCart(result) {
    return !reviewing && result.quantity && catalogIsOpen()
      ? '<div class="mobile-cart"><div><small>' + result.quantity + (result.quantity === 1 ? ' geladinho' : ' geladinhos') + '</small><b>' + money.format(result.subtotal) + '</b></div><button type="button" data-action="jump-checkout">Ver pedido <span aria-hidden="true">→</span></button></div>' : '';
  }
  function render() {
    cartObserver?.disconnect();
    imageObserver?.disconnect();
    const closed = !catalogIsOpen();
    const result = orderTotals();
    const zones = deliveryZones();
    const modes = availableModes();
    const groups = catalogGroups();
    const products = groups.length ? groups.map(categoryCard).join('') : '<p class="empty">Nenhum sabor foi cadastrado no cardápio ainda.</p>';
    const logo = imageSource(CATALOG_LOGO_ID) || DEFAULT_CATALOG_LOGO;
    root.innerHTML = '<header class="menu-header" id="menuTop"><div class="menu-brand"><img class="catalog-logo" data-menu-image="' + CATALOG_LOGO_ID + '" src="' + esc(logo) + '" alt="' + esc(catalog.brand || 'Gelatos Lele') + '"><span>' + esc(catalog.brand || 'Gelatos Lele') + '</span></div><div class="menu-header-actions">'  + managementBack() + (closed ? '' : '<button type="button" class="menu-cart-button" data-action="jump-checkout" aria-label="Seu pedido, ' + result.quantity + ' itens"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 5h2l2.5 12h12l2-9H6"/><circle cx="9" cy="21" r="1"/><circle cx="18" cy="21" r="1"/></svg><b>' + result.quantity + '</b></button>') + '</div></header>' +
      '<div class="menu-search-wrap"><label class="menu-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" id="menuSearch" aria-label="Buscar sabores" placeholder="Buscar sabores..." value="' + esc(menuSearch) + '"></label></div><div class="menu-landing"><section class="menu-welcome"><div><small>FEITO COM CARINHO</small><h1>Qual sabor vai adoçar seu dia?</h1><p>' + esc(catalog.intro || 'Confira nossos geladinhos artesanais.') + '</p><button type="button" class="menu-hero-action" data-action="jump-menu">' + (closed ? 'Ver sabores' : 'Escolher sabores') + ' <span aria-hidden="true">→</span></button></div><div class="menu-hero-art" aria-hidden="true"><svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="68" fill="#fff" opacity=".13"/><g transform="translate(75 75) rotate(-25) translate(-75 -75)"><rect x="47" y="17" width="56" height="105" rx="25" fill="#fff3f1" stroke="#fff" stroke-width="3"/><path d="M48 68h54v25c0 16-12 27-27 27S48 109 48 93z" fill="#d85e78"/><path d="M66 31c-8 4-12 12-12 22" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M74 123v11M68 134h14" stroke="#fff" stroke-width="4" stroke-linecap="round"/></g><path d="M117 21v19m-9-9h18M24 95v12m-6-6h12" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg></div></section>' +
      '<aside class="menu-status-column">' + availabilityBanner() + (catalog.address ? '<section class="notice menu-info"><b>Informações:</b><br>' + esc(catalog.address).replace(/\n/g, '<br>') + '</section>' : '') + (businessWhatsAppNumber() ? '<a class="menu-contact" href="' + esc(personalWhatsAppHref(businessWhatsAppNumber(), 'Olá! Vim pelo cardápio da Gelatos Lele.').href) + '" rel="noopener" target="' + personalWhatsAppHref(businessWhatsAppNumber(), '').target + '"><b>Ficou com alguma dúvida?</b><span>Fale com a Gelatos Lelê no WhatsApp →</span></a>' : '') + '</aside></div>' +
      (closed ? '' : fulfillmentChooser()) + highlightMarkup(groups) + '<section class="products" id="menuCatalog"><div class="catalog-heading"><div><h2>' + (!closed && isScheduled() ? 'Cardápio para encomenda' : 'Cardápio') + '</h2><span>' + (closed ? 'Confira nossos sabores; pedidos voltam no próximo atendimento.' : isScheduled() ? 'Escolha os sabores para a data desejada.' : 'Toque em um sabor para escolher a quantidade.') + '</span></div><button type="button" class="catalog-refresh" data-action="refresh-catalog">Atualizar disponibilidade</button></div>' + '<div class="menu-catalog-body">' + categoryNav(groups) + '<div class="menu-sections">' + products + '<p class="empty" id="menuEmpty" hidden>Nenhum sabor encontrado. Experimente outra busca ou categoria.</p></div></div></section>' +
      (closed ? '' : reviewing ? reviewForm(result) : orderForm(result, zones, modes)) + catalogCredit() + (closed ? '' : mobileCart(result)) + customerWhatsAppButton();
    applyMenuFilter();
    watchCatalogImages();
    const bar = root.querySelector('.mobile-cart');
    const form = document.getElementById('customerOrder');
    if (bar && form && 'IntersectionObserver' in window) {
      cartObserver = new IntersectionObserver(([entry]) => { bar.classList.toggle('cart-in-checkout', entry.isIntersecting); }, {rootMargin:'0px 0px -90px 0px', threshold:0.08});
      cartObserver.observe(form);
    }
  }
  function confirmation(result) {
    const items = '<ul class="pending-order-items">' + (result.items || []).map(item => '<li>' + esc(num(item.quantity)) + 'x ' + esc(item.productName || 'Geladinho') + '</li>').join('') + '</ul>';
    const freight = num(result.freight) > 0 ? '<p>Frete: ' + money.format(num(result.freight)) + '</p>' : '';
    const scheduled = result.orderKind === 'scheduled';
    const status = String(result.status || '').toLowerCase();
    const inactive = ['expired','canceled','cancelled','cancelado','expirado','archived'].includes(status);
    const reservation = !inactive && result.reservationExpiresAt ? '<p>Sua reserva fica ativa até ' + esc(new Date(result.reservationExpiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })) + '.</p>' : '';
    const schedule = scheduled ? '<p><b>Encomenda para ' + esc(scheduledDateText(result.scheduledFor)) + ' (' + esc(String(result.scheduledFor || '').split('-').reverse().join('/')) + ').</b></p>' : '';
    const reserved = (result.items || []).reduce((sum, item) => sum + num(item.reservedQuantity ?? (scheduled ? 0 : item.quantity)), 0);
    const pending = (result.items || []).reduce((sum, item) => sum + num(item.pendingProductionQuantity ?? (scheduled ? item.quantity : 0)), 0);
    const allocation = scheduled && !inactive ? '<p><b>' + reserved + ' geladinho(s) já foram separados.</b>' + (pending > 0 ? '<br>' + pending + ' geladinho(s) ficaram programados para produção.' : '') + '</p>' : '';
    root.innerHTML = '<section class="hero">' + managementBack() + '<h1>' + (inactive?'Pedido localizado':'Pedido recebido') + '</h1><p>' + (inactive?'Este pedido já está registrado, mas a reserva não está mais ativa. Fale com a loja antes de repetir a compra.':scheduled ? 'Recebemos sua encomenda e já separamos automaticamente tudo o que estava pronto.' : 'Recebemos seu pedido e reservamos os geladinhos selecionados temporariamente.') + '</p></section><section class="panel confirmation"><h2>Total: ' + money.format(num(result.total)) + '</h2><p>Pedido nº ' + esc(result.id || result.orderId || '—') + '. A Gelatos Lele confirmará os próximos passos pelo WhatsApp informado.</p>' + schedule + items + allocation + reservation + freight + '<div class="checkout-actions"><button class="primary" id="newOrder">Fazer outro pedido</button>' + orderWhatsAppButton(result) + '</div><p class="small">Se preferir, envie também esta cópia para o WhatsApp. O pedido já está registrado.' + (inactive?' A reserva não está ativa.':' O estoque foi tratado conforme o pedido.') + '</p></section>' + catalogCredit() + customerWhatsAppButton();
    document.getElementById('newOrder')?.addEventListener('click', () => {
      orderAttemptId = '';
      checkoutError = '';
      sessionStorage.removeItem(ORDER_ATTEMPT_KEY);
      loadCatalog();
    });
  }
  function reviewOrder() {
    syncDraft(document.getElementById('customerOrder'));
    const error = validateOrderDraft(orderTotals());
    if (error) { showCheckoutError(error); return; }
    checkoutError = '';
    if (!orderAttemptId) {
      orderAttemptId = sessionStorage.getItem(ORDER_ATTEMPT_KEY) || newAttemptId();
      sessionStorage.setItem(ORDER_ATTEMPT_KEY, orderAttemptId);
    }
    reviewing = true;
    render();
    jumpToCheckout();
  }
  async function sendPendingOrder(recovering = false) {
    if (submitting || !pendingOrder || pendingExpired()) return;
    const attempt = pendingOrder;
    submitting = true;
    checkoutError = '';
    if (recovering) recoveryScreen();
    else {
      const button = document.querySelector('#customerOrder button.primary');
      if (button) { button.disabled = true; button.textContent = 'Confirmando pedido…'; }
    }
    try {
      const saved = await window.GelatosCloud.placeCustomerOrder(attempt.payload);
      if (!saved || !Array.isArray(saved.items) || !saved.items.length || !(saved.id || saved.orderId) || (saved.requestId && saved.requestId !== attempt.payload.requestId)) throw new Error('Resposta incompleta.');
      if (!recovering && catalog) applyConfirmedStock(saved);
      confirmation(saved);
      clearPendingOrder();
    } catch (error) {
      // A definitive 400/404/409 reply on the *first* attempt is a business
      // rejection from the worker. After a lost response we cannot rely on
      // rejection alone to prove that a previous in-flight attempt never saved.
      const definitivelyRejected = !recovering && [400,404,409].includes(Number(error?.status));
      if (definitivelyRejected) {
        clearPendingOrder();
        checkoutError = error.message || 'Não foi possível confirmar o pedido.';
        await loadCatalog(true);
        jumpToCheckout();
      } else {
        submitting = false;
        recoveryScreen(recovering ? 'Ainda não conseguimos recuperar a confirmação. Tente novamente com o mesmo pedido ou fale com a loja.' : 'A conexão foi interrompida durante a confirmação.');
      }
    } finally { submitting = false; }
  }
  async function submitOrder() {
    if (submitting) return;
    if (pendingOrder) { recoveryScreen(); return; }
    const result = orderTotals();
    const error = validateOrderDraft(result);
    if (error) { checkoutError = error; reviewing = false; render(); jumpToCheckout(); return; }
    // Freeze exactly what the customer reviewed before sending. An ambiguous
    // network error cannot turn a modified cart into another submission.
    const payload = { requestId: orderAttemptId, clientId: customerClientId(), customer: draft.customer.trim(), phone: draft.phone.trim(), mode: draft.mode, zoneId: draft.zoneId, address: deliveryAddress(result), payment: draft.payment, orderKind: draft.orderKind, scheduledFor: isScheduled() ? draft.scheduledFor : '', items: result.selected.map(product => ({ productId: product.id, quantity: quantities[product.id] })) };
    savePendingOrder({payload, names:Object.fromEntries(result.selected.map(product=>[product.id,product.name])), createdAt:Date.now()});
    await sendPendingOrder(false);
  }
  async function loadCatalog(preserveDraft = false) {
    if (pendingOrder) { await resumePendingOrder(); return; }
    root.innerHTML = '<section class="error"><b>Carregando cardápio…</b><br>Estamos conferindo os sabores disponíveis.</section>';
    try { start(await window.GelatosCloud.getCatalog(), preserveDraft); }
    catch (_) {
      const legacy = legacyCatalog();
      if (legacy) { start(legacy, preserveDraft); return; }
      root.innerHTML = '<section class="error"><b>Não foi possível abrir o cardápio agora.</b><br>Confira sua internet e tente novamente.<button type="button" class="outline" data-action="retry-catalog">Tentar novamente</button></section>';
    }
  }
  document.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (submitting) return;
    if (action === 'recover-order') { sendPendingOrder(true); return; }
    if (pendingOrder) return;
    if (action === 'jump-checkout') { syncDraft(document.getElementById('customerOrder')); jumpToCheckout(); return; }
    if (action === 'back-customer') {
      // O histórico pode apontar para WhatsApp, uma busca ou uma aba fechada.
      // A área de gestão tem uma rota fixa, então voltar sempre funciona.
      location.href = managementUrl();
      return;
    }
    if (action === 'retry-catalog') { loadCatalog(Boolean(catalog)); return; }
    if (action === 'refresh-catalog') {
      syncDraft(document.getElementById('customerOrder'));
      loadCatalog(true);
      return;
    }
    if (action === 'choose-product') {
      if (!catalogIsOpen()) { alert('O cardápio está fechado para pedidos agora. Confira o horário no topo.'); return; }
      syncDraft(document.getElementById('customerOrder'));
      const id = event.target.closest('[data-product]')?.dataset.product;
      selectedProductId = String(selectedProductId) === String(id) ? '' : id;
      reviewing = false;
      render();
      return;
    }
    if (action === 'close-product') {
      selectedProductId = '';
      reviewing = false;
      render();
      return;
    }
    if (action === 'capture-location') {
      if (!navigator.geolocation) { alert('Este navegador não permite usar a localização. Você pode continuar preenchendo o endereço.'); return; }
      const button = event.target.closest('button');
      if (button) { button.disabled = true; button.textContent = 'Obtendo localização…'; }
      navigator.geolocation.getCurrentPosition(position => {
        syncDraft(document.getElementById('customerOrder'));
        draft.locationUrl = 'https://www.google.com/maps?q=' + position.coords.latitude.toFixed(6) + ',' + position.coords.longitude.toFixed(6);
        render();
      }, () => {
        if (button?.isConnected) { button.disabled = false; button.textContent = 'Usar minha localização fixa'; }
        alert('Não foi possível obter a localização. Você pode continuar preenchendo o endereço.');
      }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
      return;
    }
    if (action === 'clear-location') {
      syncDraft(document.getElementById('customerOrder'));
      draft.locationUrl = '';
      render();
      return;
    }
    if (action === 'choose-order-kind') {
      if (!catalogIsOpen()) { alert('O cardápio está fechado para pedidos agora. Confira o horário no topo.'); return; }
      syncDraft(document.getElementById('customerOrder'));
      draft.orderKind = event.target.closest('[data-kind]')?.dataset.kind === 'scheduled' && scheduledEnabled() ? 'scheduled' : 'ready';
      if (isScheduled() && draft.scheduledFor < scheduledMinDate()) draft.scheduledFor = scheduledMinDate();
      if (!isScheduled()) Object.keys(quantities).forEach(id => { const product = catalog.products.find(item => String(item.id) === String(id)); quantities[id] = Math.min(quantities[id], availability(product)); });
      reviewing = false;
      render();
      return;
    }
    if (action === 'jump-menu') { document.getElementById('menuCatalog')?.scrollIntoView({block:'start',behavior:'smooth'}); return; }
    if (action === 'choose-highlight') {
      if (!catalogIsOpen()) { alert('O cardápio está fechado para pedidos agora.'); return; }
      syncDraft(document.getElementById('customerOrder'));
      const id = event.target.closest('[data-product]')?.dataset.product;
      const product = catalog.products.find(p => String(p.id) === String(id));
      if (!product) return;
      menuSearch = '';
      openCategoryId = categoryForProduct(product).id;
      selectedProductId = id;
      reviewing = false;
      render();
      [...root.querySelectorAll('[data-menu-product]')].find(card => card.dataset.menuProduct === String(id))?.scrollIntoView({block:'center',behavior:'smooth'});
      return;
    }
    if (action === 'toggle-category') {
      syncDraft(document.getElementById('customerOrder'));
      openCategoryId = String(event.target.closest('[data-category]')?.dataset.category || '');
      applyMenuFilter();
      return;
    }
    if (action === 'edit-checkout') { reviewing = false; render(); return; }
    const button = event.target.closest('[data-change]');
    if (!button || !catalog || !catalogIsOpen()) return;
    syncDraft(document.getElementById('customerOrder'));
    const [id, change] = button.dataset.change.split(':');
    const product = catalog.products.find(item => String(item.id) === String(id));
    quantities[id] = Math.max(0, Math.min(isScheduled() ? 99 : availability(product), quantities[id] + Number(change)));
    reviewing = false;
    render();
  });
  document.addEventListener('change', event => {
    if (!event.target.closest('#customerOrder') && event.target.form?.id !== 'customerOrder') return;
    syncDraft(document.getElementById('customerOrder'));
    if (event.target.name === 'mode' || event.target.name === 'zoneId' || event.target.name === 'scheduledFor') { reviewing = false; render(); }
  });
  document.addEventListener('input', event => { if (event.target.id === 'menuSearch') { menuSearch = event.target.value; openCategoryId = ''; applyMenuFilter(); return; } if (event.target.closest('#customerOrder') || event.target.form?.id === 'customerOrder') { syncDraft(document.getElementById('customerOrder')); reviewing = false; } });
  document.addEventListener('submit', event => {
    if (event.target.id !== 'customerOrder') return;
    event.preventDefault();
    syncDraft(event.target);
    if (reviewing) submitOrder(); else reviewOrder();
  });
  loadCatalog();
})();
