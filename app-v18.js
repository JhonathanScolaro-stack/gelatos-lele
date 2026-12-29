(() => {
  'use strict';

  const STORE = 'gelatos-lele-company-v11';
  const OLD_STORE = 'gelatos-lele-company-v10';
  const LAST_SCREEN_KEY = STORE + '-last-screen-v1';
  // A edição pendente e sua base confirmada precisam sobreviver a fechar o
  // navegador. Sem isso, uma alteração feita sem sinal podia ser sobrescrita
  // pela cópia antiga da nuvem na próxima abertura do aplicativo.
  const CLOUD_DIRTY_KEY = STORE + '-cloud-dirty-v2';
  const CLOUD_BASE_KEY = STORE + '-cloud-base-v2';
  const CLOUD_REVISION_KEY = STORE + '-cloud-revision-v2';
  const METHODS = ['Dinheiro', 'Pix', 'Crédito', 'Débito'];
  const $ = (selector, root = document) => root.querySelector(selector);
  const control = (form, name) => form.elements.namedItem(name);
  const moneyFormat = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const businessDate = window.GelatosDate;
  const today = () => businessDate.dateKey();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  const n = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    let text = String(value ?? '').trim().replace(/\s/g, '');
    if (text.includes(',') && text.includes('.')) text = text.replace(/\./g, '').replace(',', '.');
    else text = text.replace(',', '.');
    const result = Number(text.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(result) ? result : 0;
  };
  const round = value => Math.round((n(value) + Number.EPSILON) * 100) / 100;
  // Dinheiro fica em centavos; quantidades físicas podem ter três casas.
  const qty = value => Math.round((n(value) + Number.EPSILON) * 1000) / 1000;
  const qtyText = value => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(qty(value));
  const qtyInput = value => qty(value).toFixed(3).replace('.', ',');
  const money = value => moneyFormat.format(n(value));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const normalizeProductType = value => {
    const type = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR');
    if (type === 'agua') return 'Água';
    if (type === 'leite') return 'Leite';
    return 'Gourmet';
  };
  // Categorias são um cadastro da empresa. Estes três registros mantêm a
  // organização já usada no cardápio, mas podem ser renomeados ou expandidos.
  const DEFAULT_PRODUCT_CATEGORIES = [
    { id: 'agua', name: 'Geladinho de água' },
    { id: 'leite', name: 'Geladinho de leite' },
    { id: 'gourmet', name: 'Geladinho gourmet' }
  ];
  const defaultProductCategories = () => DEFAULT_PRODUCT_CATEGORIES.map(item => ({ ...item }));
  const categorySlug = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const legacyCategoryId = value => {
    const type = normalizeProductType(value);
    return type === 'Água' ? 'agua' : type === 'Leite' ? 'leite' : 'gourmet';
  };
  function normalizeProductCategories(raw) {
    const source = Array.isArray(raw) && raw.length ? raw : defaultProductCategories();
    const used = new Set();
    const entries = source.map((item, index) => {
      const name = String(item?.name || '').trim();
      let id = categorySlug(item?.id || name) || 'categoria-' + (index + 1);
      const base = id;
      let suffix = 2;
      while (used.has(id)) id = base + '-' + suffix++;
      used.add(id);
      return name ? { id, name } : null;
    }).filter(Boolean);
    return entries.length ? entries : defaultProductCategories();
  }
  const categoryNameFrom = (list, id, legacy) => list.find(item => String(item.id) === String(id))?.name || (legacy ? normalizeProductType(legacy) : '') || list[0]?.name || 'Geladinho';
  const brDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value).slice(8, 10) + '/' + String(value).slice(5, 7) + '/' + String(value).slice(0, 4) : '—';
  const brDateTime = value => {
    const instant = new Date(value);
    return Number.isNaN(instant.getTime()) ? '—' : instant.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };
  const empty = text => '<p class="list-empty">' + esc(text) + '</p>';
  const day = value => { const text = String(value || ''); if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text; const instant = new Date(text); return text && Number.isFinite(instant.getTime()) ? businessDate.dateKey(instant) : text.slice(0, 10); };
  const byId = (list, key = 'id') => Object.fromEntries(list.map(item => [String(item[key]), item]));
  // Fotos de sabores vão para o cardápio público. Reduzimos as novas fotos
  // antes de salvar para o link abrir rápido no celular, sem apagar fotos
  // antigas que já tenham sido cadastradas.
  const readFileDataUrl = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(file);
  });
  const optimizeImageDataUrl = (source, { maxSide, mime, quality }) => new Promise(resolve => {
    if (!String(source || '').startsWith('data:image/')) { resolve(source); return; }
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
        canvas.height = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const encoded = canvas.toDataURL(mime, quality);
        resolve(encoded.startsWith('data:image/') ? encoded : source);
      } catch (_) { resolve(source); }
    };
    image.onerror = () => resolve(source);
    image.src = source;
  });
  const optimizeProductImage = async file => {
    const source = await readFileDataUrl(file);
    return optimizeImageDataUrl(source, { maxSide: 512, mime: 'image/jpeg', quality: 0.7 });
  };
  const optimizeBrandImage = async file => {
    const source = await readFileDataUrl(file);
    // WebP preserva transparência de logos e costuma pesar bem menos que um
    // PNG grande. Navegadores atuais de Android exibem normalmente esse tipo.
    return optimizeImageDataUrl(source, { maxSide: 640, mime: 'image/webp', quality: 0.82 });
  };
  const optimizeCatalogImageData = source => optimizeImageDataUrl(source, { maxSide: 512, mime: 'image/jpeg', quality: 0.7 });
  const optimizeBrandImageData = source => optimizeImageDataUrl(source, { maxSide: 640, mime: 'image/webp', quality: 0.82 });
  // Uma foto nova recebe um endereço único. Assim a foto trocada nunca fica
  // presa no cache do navegador do cliente.
  const mediaExtension = source => /^data:image\/png/i.test(String(source || '')) ? 'png' : /^data:image\/webp/i.test(String(source || '')) ? 'webp' : 'jpg';
  const mediaKey = (folder, id, source) => 'gelatos-lele/' + folder + '/' + String(id || uid()).replace(/[^a-z0-9_-]/gi, '-').toLowerCase() + '-' + uid() + '.' + mediaExtension(source);
  // As imagens agora usam o mesmo Worker da sincronização. Antes esta
  // verificação ainda procurava o "mediaWorkerUrl" da arquitetura Supabase,
  // fazendo o upload de foto e logo parecer indisponível após a migração.
  const hasMediaStorage = () => Boolean(window.GelatosCloud?.config?.apiUrl && window.GelatosCloud?.uploadMedia && window.GelatosCloud?.hasSession?.());
  const mediaSource = item => String(item?.imageUrl || item?.imageData || '');

  const DEFAULT_SETTINGS = {
    pixKey: '',
    homeLogoDataUrl: '',
    headerLogoDataUrl: '',
    catalogLogoDataUrl: '',
    homeLogoUrl: '',
    headerLogoUrl: '',
    catalogLogoUrl: '',
    whatsappTemplate: 'Olá, {nome}!\n\nSeu pedido Gelatos Lele foi confirmado!\n\n{itens}\n\nValor total: {total}\n\nChave Pix: {pix}',
    catalogName: 'Gelatos Lele',
    catalogIntro: 'Geladinhos artesanais preparados com carinho. Confira os sabores disponíveis e faça seu pedido.',
    catalogPhone: '',
    businessAddress: '',
    pickupAddress: '',
    deliveryModes: 'Retirada,Entrega',
    deliveryZones: '',
    freeDeliveryMinValue: '',
    freeDeliveryMinItems: '',
    creditFeePercent: '',
    debitFeePercent: '',
    reservationMinutes: '20',
    scheduledEnabled: true,
    scheduledLeadDays: '2',
    scheduledMaxItemsPerDay: '',
    catalogAvailabilityMode: 'legacy',
    catalogOpenDates: [],
    // 0 = domingo ... 6 = sábado. Vazio significa fechado naquele dia.
    catalogHours: {
      0: { enabled: false, open: '', close: '' },
      1: { enabled: true, open: '09:00', close: '18:00' },
      2: { enabled: true, open: '09:00', close: '18:00' },
      3: { enabled: true, open: '09:00', close: '18:00' },
      4: { enabled: true, open: '09:00', close: '18:00' },
      5: { enabled: true, open: '09:00', close: '18:00' },
      6: { enabled: true, open: '09:00', close: '18:00' }
    }
  };
  // O fechamento inicial registra a realidade financeira no dia em que a
  // empresa começa a usar o app. Não representa vendas novas e, portanto,
  // não altera faturamento, custo ou lucro operacional.
  const defaultOpeningFinancial = () => ({
    date: '',
    balances: { Dinheiro: 0, Pix: 0, Crédito: 0, Débito: 0 },
    receivableTotal: 0,
    receivableRemaining: 0,
    payableTotal: 0,
    payableRemaining: 0,
    note: '',
    receipts: [],
    payments: []
  });
  function normalizeOpeningFinancial(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const base = defaultOpeningFinancial();
    const balances = Object.fromEntries(METHODS.map(method => [method, Math.max(0, n(source.balances?.[method]))]));
    const records = key => Array.isArray(source[key]) ? source[key].map(item => ({
      id: item.id || uid(),
      total: Math.max(0, n(item.total)),
      paymentMethod: METHODS.includes(item.paymentMethod) ? item.paymentMethod : 'Pix',
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) ? item.date : today(),
      note: String(item.note || '').trim()
    })).filter(item => item.total > 0) : [];
    const receipts = records('receipts');
    const payments = records('payments');
    const receivableTotal = Math.max(0, n(source.receivableTotal));
    const payableTotal = Math.max(0, n(source.payableTotal));
    const received = receipts.reduce((sum, item) => sum + n(item.total), 0);
    const paid = payments.reduce((sum, item) => sum + n(item.total), 0);
    return {
      ...base,
      ...source,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(source.date || '')) ? source.date : '',
      balances,
      receivableTotal,
      receivableRemaining: Math.max(0, Math.min(receivableTotal, Object.prototype.hasOwnProperty.call(source, 'receivableRemaining') ? n(source.receivableRemaining) : Math.max(0, receivableTotal - received))),
      payableTotal,
      payableRemaining: Math.max(0, Math.min(payableTotal, Object.prototype.hasOwnProperty.call(source, 'payableRemaining') ? n(source.payableRemaining) : Math.max(0, payableTotal - paid))),
      note: String(source.note || '').trim(),
      receipts,
      payments
    };
  }
  const blankData = () => ({
    version: 18,
    supplies: [], recipes: [], productions: [], readyStock: [], orders: [], expenses: [],
    suppliers: [], purchases: [], resellers: [], productCategories: defaultProductCategories(), orderTags: [], notifications: [], notificationKeys: [], openingFinancial: defaultOpeningFinancial(), settings: { ...DEFAULT_SETTINGS }
  });
  function normalize(raw) {
    const old = raw && typeof raw === 'object' ? raw : {};
    const settings = old.settings || {};
    const productCategories = normalizeProductCategories(old.productCategories);
    // A versão antiga guardava uma única logo em base64 em `logoDataUrl`.
    // Depois da migração para R2, não podemos recriar esse arquivo pesado na
    // memória a cada abertura: ele acabaria seguindo de volta para a nuvem em
    // qualquer salvamento comum. A compatibilidade é mantida apenas enquanto
    // a respectiva logo ainda não tem uma URL externa.
    const normalizedSettings = {
      ...DEFAULT_SETTINGS, ...settings,
      homeLogoDataUrl: settings.homeLogoDataUrl || (settings.homeLogoUrl ? '' : settings.logoDataUrl || ''),
      headerLogoDataUrl: settings.headerLogoDataUrl || (settings.headerLogoUrl ? '' : settings.logoDataUrl || ''),
      homeLogoUrl: settings.homeLogoUrl || '',
      headerLogoUrl: settings.headerLogoUrl || '',
      catalogLogoUrl: settings.catalogLogoUrl || ''
    };
    // Só descartamos a chave legada se as duas posições que a utilizavam já
    // estão confirmadas no R2. Assim instalações antigas continuam podendo
    // abrir suas logos antes de concluírem a própria migração.
    if (normalizedSettings.homeLogoUrl && normalizedSettings.headerLogoUrl) delete normalizedSettings.logoDataUrl;
    const categoryId = item => productCategories.some(entry => String(entry.id) === String(item?.productCategoryId))
      ? String(item.productCategoryId)
      : (productCategories.some(entry => entry.id === legacyCategoryId(item?.productType)) ? legacyCategoryId(item?.productType) : productCategories[0].id);
    return {
      ...blankData(), ...old,
      productCategories,
      orderTags: Array.isArray(old.orderTags) ? old.orderTags.map(item => ({ id: item.id || uid(), name: String(item.name || '').trim(), active: item.active !== false })).filter(item => item.name) : Array.from(new Set((old.orders || []).flatMap(order => Array.isArray(order.tags) ? order.tags : []))).map(name => ({ id: uid(), name: String(name), active: true })),
      supplies: Array.isArray(old.supplies) ? old.supplies.map(item => ({
        ...item,
        category: item.category === 'supply' ? 'supply' : 'ingredient',
        quantity: Math.max(0, n(item.quantity)),
        averageUnitCost: Math.max(0, n(item.averageUnitCost)),
        minimumStock: Math.max(0, n(item.minimumStock)),
        unit: item.unit || 'un.',
        active: item.active !== false,
        archivedAt: item.archivedAt || '',
        movements: Array.isArray(item.movements) ? item.movements : []
      })) : [],
      recipes: Array.isArray(old.recipes) ? old.recipes.map(item => ({
        ...item,
        active: item.active !== false,
        productCategoryId: categoryId(item),
        productType: categoryNameFrom(productCategories, categoryId(item), item.productType),
        description: item.description || '',
        preparation: item.preparation || '',
        resaleEnabled: item.resaleEnabled === true,
        resaleUnitPrice: Math.max(0, n(item.resaleUnitPrice)),
        laborAmount: Math.max(0, n(item.laborAmount)),
        laborMode: item.laborMode === 'unit' ? 'unit' : 'batch',
        items: Array.isArray(item.items) ? item.items : []
      })) : [],
      productions: Array.isArray(old.productions) ? old.productions : [],
      readyStock: Array.isArray(old.readyStock) ? old.readyStock.map(item => ({
        ...item,
        productCategoryId: categoryId(item),
        productType: categoryNameFrom(productCategories, categoryId(item), item.productType),
        quantity: Math.max(0, n(item.quantity)),
        unitCost: Math.max(0, n(item.unitCost)),
        saleUnitPrice: Math.max(0, n(item.saleUnitPrice)),
        minimumStock: Math.max(0, n(item.minimumStock)),
        movements: Array.isArray(item.movements) ? item.movements : []
      })) : [],
      orders: Array.isArray(old.orders) ? old.orders.map(item => {
        const orderKind = item.orderKind === 'scheduled' ? 'scheduled' : 'ready';
        const legacyReserved = orderKind === 'scheduled' ? item.stockReserved === true : item.stockReserved !== false;
        const items = (Array.isArray(item.items) ? item.items : []).map(line => {
          const quantity = Math.max(0, qty(line.quantity));
          const saleUnitPrice = Math.max(0, n(line.saleUnitPrice || (quantity > 0 ? n(line.total) / quantity : 0)));
          const grossTotal = round(quantity * saleUnitPrice);
          const requestedDiscount = Object.prototype.hasOwnProperty.call(line, 'discountTotal')
            ? n(line.discountTotal)
            : n(line.discountPerUnit) * quantity;
          const discountTotal = round(Math.max(0, Math.min(grossTotal, requestedDiscount)));
          // Pedidos anteriores à reserva parcial não tinham estes campos.
          // Mantemos seu significado original: encomenda reservada por inteiro
          // já estava separada; as demais ainda dependiam de produção.
          const requestedReserved = Object.prototype.hasOwnProperty.call(line, 'reservedQuantity')
            ? n(line.reservedQuantity)
            : (legacyReserved ? quantity : 0);
          const reservedQuantity = Math.max(0, Math.min(quantity, qty(requestedReserved)));
          const pendingProductionQuantity = Math.max(0, qty(quantity - reservedQuantity));
          const reservedCost = Math.max(0, n(line.reservedCost || (reservedQuantity * n(line.reservedUnitCost || line.unitCost))));
          const pendingUnitCost = Math.max(0, n(line.pendingUnitCost || line.unitCost));
          const pendingCost = Math.max(0, n(line.pendingCost || (pendingProductionQuantity * pendingUnitCost)));
          return {
            ...line,
            quantity,
            saleUnitPrice,
            grossTotal,
            discountTotal,
            discountPerUnit: quantity > 0 ? round(discountTotal / quantity) : 0,
            total: round(grossTotal - discountTotal),
            reservedQuantity,
            pendingProductionQuantity,
            reservedCost: round(reservedCost),
            pendingUnitCost: round(pendingUnitCost),
            pendingCost: round(pendingCost),
            unitCost: quantity > 0 ? round((reservedCost + pendingCost) / quantity) : 0,
            cost: round(reservedCost + pendingCost)
          };
        });
        const stockReserved = orderKind === 'scheduled'
          ? (!['cancelled', 'expired'].includes(item.status) && items.every(line => n(line.pendingProductionQuantity) <= 0))
          : legacyReserved;
        return {
          ...item,
          tags: Array.isArray(item.tags) ? Array.from(new Set(item.tags.map(tag => String(tag || '').trim()).filter(Boolean))).slice(0, 12) : [],
          items,
          date: item.date || today(),
          dueDate: item.dueDate || item.date || today(),
          paidAt: item.paidAt || '',
          paymentFee: Math.max(0, n(item.paymentFee)),
          deliveryCost: Math.max(0, n(item.deliveryCost)),
          reservationExpiresAt: item.reservationExpiresAt || '',
          approvedAt: item.approvedAt || '',
          expiredAt: item.expiredAt || '',
          status: item.status || 'confirmed',
          orderKind,
          scheduledFor: /^\d{4}-\d{2}-\d{2}$/.test(String(item.scheduledFor || '')) ? String(item.scheduledFor) : '',
          stockReserved
        };
      }) : [],
      expenses: Array.isArray(old.expenses) ? old.expenses : [],
      openingFinancial: normalizeOpeningFinancial(old.openingFinancial),
      suppliers: Array.isArray(old.suppliers) ? old.suppliers : [],
      // Cada compra passa a guardar rastreabilidade própria. O saldo do item
      // continua agregado para os cálculos de receita, mas lote e validade
      // permanecem visíveis no histórico de cada entrada.
      purchases: Array.isArray(old.purchases) ? old.purchases.map(purchase => ({
        ...purchase,
        lotNumber: Math.max(0, Math.floor(n(purchase.lotNumber))),
        lotCode: String(purchase.lotCode || (n(purchase.lotNumber) > 0 ? 'Lote ' + Math.floor(n(purchase.lotNumber)) : '')),
        expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(purchase.expiryDate || '')) ? String(purchase.expiryDate) : '',
        // Compras antigas não tinham esse campo; não vamos obrigar a equipe a
        // voltar e preencher validade de registros já concluídos.
        expiryNotApplicable: purchase.expiryNotApplicable === true || (!purchase.expiryDate && purchase.expiryNotApplicable !== false)
      })) : [],
      resellers: Array.isArray(old.resellers) ? old.resellers.map(item => ({
        ...item,
        id: item.id || uid(),
        name: String(item.name || '').trim(),
        phone: String(item.phone || '').trim(),
        city: String(item.city || '').trim(),
        paymentTerms: String(item.paymentTerms || '').trim(),
        discountPercent: Math.max(0, Math.min(100, n(item.discountPercent))),
        notes: String(item.notes || '').trim(),
        active: item.active !== false
      })).filter(item => item.name) : [],
      notifications: Array.isArray(old.notifications) ? old.notifications.map(item => ({
        ...item,
        actorId: String(item?.actorId || '').trim().toLocaleLowerCase('pt-BR')
      })) : [],
      notificationKeys: Array.isArray(old.notificationKeys) ? old.notificationKeys : [],
      settings: normalizedSettings
    };
  }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE) || 'null') || JSON.parse(localStorage.getItem(OLD_STORE) || 'null');
      return normalize(raw);
    } catch (_) {
      return blankData();
    }
  }

  function resumableScreen(value) {
    const fallback = {
      'order-edit': 'orders-history',
      'supply-edit': 'stock-ingredient',
      'ready-edit': 'stock-ready',
      'recipe-view': 'records-catalog',
      'stock-ready-manual': 'stock-ready',
      'production-edit': 'production',
      'supplier-edit': 'records-suppliers',
      'category-edit': 'records-categories'
    };
    const screen = fallback[String(value || '')] || String(value || '');
    return /^(home|orders-(new|history|calendar)|stock-(purchase|ingredient|supply|ready)|recipes|production|finance-(overview|receivable|payable|opening|opening-receive|opening-pay)|reports-(orders|finance|stock|production)|records-(catalog|suppliers|categories|tags)|resale-(dashboard|new|history|people)|tools-(compare|capacity)|settings-(home|cloud|team|notifications|appearance|message|catalog|delivery|backup|restore-preview))$/.test(screen) ? screen : 'home';
  }
  function loadLastScreen() {
    try { return resumableScreen(localStorage.getItem(LAST_SCREEN_KEY)); }
    catch (_) { return 'home'; }
  }
  function rememberScreen() {
    try { localStorage.setItem(LAST_SCREEN_KEY, resumableScreen(state.screen)); }
    catch (_) { /* O app continua funcional se o navegador bloquear armazenamento. */ }
  }

  let data = load();
  const productCategories = () => data.productCategories || [];
  const categoryFor = item => {
    const list = productCategories();
    const id = list.some(entry => String(entry.id) === String(item?.productCategoryId))
      ? String(item.productCategoryId)
      : (list.some(entry => entry.id === legacyCategoryId(item?.productType)) ? legacyCategoryId(item?.productType) : list[0]?.id || 'gourmet');
    return { id, name: categoryNameFrom(list, id, item?.productType) };
  };
  let cloudRevision = null;
  // Última cópia confirmada pela nuvem. Ela permite conciliar duas alterações
  // feitas em aparelhos diferentes sem simplesmente jogar fora uma delas.
  let cloudBaseData = null;
  let cloudSyncTimer = null;
  let cloudSaving = false;
  let cloudPolling = false;
  // A confirmação e a falha mais recentes deixam claro se um aparelho está
  // falando com a nuvem. Antes, uma queda temporária podia deixar a alteração
  // só neste celular, sem uma nova tentativa automática.
  let cloudLastSuccessAt = '';
  let cloudLastReadAt = '';
  let cloudLastError = '';
  let cloudRetryDelay = 5000;
  let cloudDirty = false;
  let cloudInitialLoad = Boolean(window.GelatosCloud?.hasSession?.() && !window.GelatosCloud?.isPasswordRecovery?.());
  let cloudBooting = false;
  let orderSubmitting = false;
  let productionSubmitting = false;
  let deferredInstall = null;
  let rememberedBrowserScreen = '';
  let renderedScreen = '';
  let renderSequence = 0;
  let applyingBrowserHistory = false;
  const state = {
    screen: loadLastScreen(),
    menu: '',
    notices: false,
    info: null,
    orderLines: [{ productId: '', quantity: 1, discountPerUnit: 0 }],
    orderDraft: null,
    orderSelectionMode: false,
    selectedOrderIds: new Set(),
    purchaseDraft: null,
    resaleLines: [{ productId: '', quantity: 1, saleUnitPrice: '' }],
    resaleDraft: null,
    editReseller: '',
    recipeLines: [{ supplyId: '', quantity: '', unit: '' }],
    recipeDraft: null,
    editOrder: '',
    editSupply: '',
    editReady: '',
    editProduction: '',
    editSupplier: '',
    editProductCategory: '',
    editExpense: '',
    viewRecipe: '',
    teamMembers: null,
    teamError: '',
    restorePreview: null,
    serverBackups: null,
    serverBackupError: '',
    deliveryDraft: null,
    compareSupply: '',
    comparePrice: '',
    compareQuantity: '',
    cloudAuthView: 'signin',
    cloudAuthEmail: '',
    cloudAuthError: '',
    reportFilter: { start: '', end: '', min: '', max: '', query: '', payment: '', status: '', location: '', tag: '' },
    reportRanking: '',
    reportFiltersOpen: false
  };
  // Cada endereço (Netlify, GitHub Pages etc.) possui seu próprio armazenamento do navegador.
  // Ao abrir o app em um endereço novo, encaminhe para a entrada em vez de exibir um painel vazio.
  if (window.GelatosCloud?.isPasswordRecovery?.()) {
    state.screen = 'settings-cloud';
    state.cloudAuthView = 'update-password';
  } else if (window.GelatosCloud && !window.GelatosCloud.hasSession()) state.screen = 'settings-cloud';
  // A notificação pode abrir o PWA fechado. Nesse caso, levamos direto ao
  // histórico de pedidos em vez de deixar a pessoa na tela inicial.
  else if (new URLSearchParams(window.location.search).get('abrir') === 'pedidos') state.screen = 'orders-history';
  function saveLocal() {
    try { localStorage.setItem(STORE, JSON.stringify(data)); return true; }
    catch (_) { return false; }
  }
  const cloneData = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const sameData = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  function storedCloudRevision() {
    try {
      const value = Number(localStorage.getItem(CLOUD_REVISION_KEY));
      return Number.isFinite(value) && value >= 0 ? value : null;
    } catch (_) { return null; }
  }
  function storedCloudBase() {
    try {
      const raw = JSON.parse(localStorage.getItem(CLOUD_BASE_KEY) || 'null');
      return raw && typeof raw === 'object' ? normalize(raw) : null;
    } catch (_) { return null; }
  }
  function storedCloudDirty() {
    try { return localStorage.getItem(CLOUD_DIRTY_KEY) === '1'; }
    catch (_) { return false; }
  }
  function rememberCloudBase(snapshot, revision) {
    cloudBaseData = cloneData(normalize(snapshot));
    cloudRevision = Number(revision);
    try {
      localStorage.setItem(CLOUD_BASE_KEY, JSON.stringify(cloudBaseData));
      localStorage.setItem(CLOUD_REVISION_KEY, String(cloudRevision));
    } catch (_) {
      // A cópia principal continua no armazenamento do app. Se a base não
      // couber, preferimos manter os dados locais a apagar uma edição pendente.
    }
  }
  function setCloudDirty(value) {
    cloudDirty = Boolean(value);
    try {
      if (cloudDirty) localStorage.setItem(CLOUD_DIRTY_KEY, '1');
      else localStorage.removeItem(CLOUD_DIRTY_KEY);
    } catch (_) { /* O aplicativo segue com a cópia em memória. */ }
  }
  function clearCloudMetadata() {
    cloudRevision = null;
    cloudBaseData = null;
    setCloudDirty(false);
    try {
      localStorage.removeItem(CLOUD_BASE_KEY);
      localStorage.removeItem(CLOUD_REVISION_KEY);
    } catch (_) { /* O próximo acesso ainda poderá carregar a empresa. */ }
  }
  cloudRevision = storedCloudRevision();
  cloudBaseData = storedCloudBase();
  cloudDirty = storedCloudDirty();
  if (cloudDirty && !cloudBaseData) {
    // Para instalações que receberam a atualização durante uma edição, a
    // cópia atual vira a referência mais segura para a primeira conciliação.
    rememberCloudBase(data, cloudRevision === null ? 0 : cloudRevision);
  }
  const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
  function recordKey(value) {
    if (!isRecord(value)) return '';
    return value.id || value.recipeId || value.supplyId || value.productId || '';
  }
  function mergeCloudValue(base, local, remote, path, conflicts) {
    if (sameData(local, remote)) return cloneData(local);
    if (sameData(local, base)) return cloneData(remote);
    if (sameData(remote, base)) return cloneData(local);
    if (Array.isArray(local) && Array.isArray(remote)) return mergeCloudList(Array.isArray(base) ? base : [], local, remote, path, conflicts);
    if (isRecord(local) && isRecord(remote)) {
      const merged = {};
      const baseRecord = isRecord(base) ? base : {};
      new Set([...Object.keys(baseRecord), ...Object.keys(local), ...Object.keys(remote)]).forEach(key => {
        const hasLocal = Object.prototype.hasOwnProperty.call(local, key);
        const hasRemote = Object.prototype.hasOwnProperty.call(remote, key);
        const hasBase = Object.prototype.hasOwnProperty.call(baseRecord, key);
        if (!hasLocal && !hasRemote) return;
        if (!hasLocal) {
          if (!hasBase || !sameData(remote[key], baseRecord[key])) merged[key] = cloneData(remote[key]);
          return;
        }
        if (!hasRemote) {
          if (!hasBase || !sameData(local[key], baseRecord[key])) merged[key] = cloneData(local[key]);
          return;
        }
        merged[key] = mergeCloudValue(baseRecord[key], local[key], remote[key], path + '.' + key, conflicts);
      });
      return merged;
    }
    // O mesmo campo foi alterado nos dois aparelhos. Mantemos a mudança local
    // e registramos o conflito para que a pessoa confira, em vez de descartá-la
    // silenciosamente como a versão anterior fazia.
    conflicts.push(path);
    return cloneData(local);
  }
  function mergeCloudList(base, local, remote, path, conflicts) {
    const all = [...base, ...local, ...remote];
    if (!all.every(item => recordKey(item))) {
      return local.concat(remote.filter(item => !local.some(localItem => sameData(localItem, item))));
    }
    const mapFor = list => new Map(list.map(item => [String(recordKey(item)), item]));
    const baseMap = mapFor(base), localMap = mapFor(local), remoteMap = mapFor(remote);
    const keys = [...localMap.keys(), ...remoteMap.keys(), ...baseMap.keys()].filter((key, index, list) => list.indexOf(key) === index);
    const merged = [];
    keys.forEach(key => {
      const hasBase = baseMap.has(key), hasLocal = localMap.has(key), hasRemote = remoteMap.has(key);
      const baseItem = baseMap.get(key), localItem = localMap.get(key), remoteItem = remoteMap.get(key);
      if (!hasLocal && !hasRemote) return;
      if (!hasLocal) {
        if (!hasBase || !sameData(remoteItem, baseItem)) merged.push(cloneData(remoteItem));
        return;
      }
      if (!hasRemote) {
        if (!hasBase || !sameData(localItem, baseItem)) merged.push(cloneData(localItem));
        return;
      }
      merged.push(mergeCloudValue(baseItem, localItem, remoteItem, path + '[' + key + ']', conflicts));
    });
    return merged;
  }
  function reconcileCloudState(remoteState) {
    const conflicts = [];
    const remote = normalize(remoteState);
    const base = cloudBaseData ? normalize(cloudBaseData) : remote;
    const merged = normalize(mergeCloudValue(base, data, remote, 'dados', conflicts));
    if (conflicts.length) {
      merged.notifications.unshift({
        id: uid(), type: 'sync', title: 'Revisar sincronização',
        body: 'Algumas informações foram alteradas nos dois celulares. A alteração deste celular foi mantida nos campos: ' + conflicts.slice(0, 3).join(', ') + (conflicts.length > 3 ? '…' : '') + '.',
        route: 'settings-cloud', date: new Date().toISOString(), read: false
      });
    }
    return { merged, conflicts };
  }
  function cloudSaved() {
    cloudLastSuccessAt = new Date().toISOString();
    cloudLastError = '';
    cloudRetryDelay = 5000;
  }
  function cloudRead() {
    cloudLastReadAt = new Date().toISOString();
  }
  function cloudFailed(error) {
    const message = String(error?.message || '');
    cloudLastError = /acesso administrativo|empresa n[aã]o encontrada/i.test(message)
      ? 'Este acesso ainda não está vinculado à empresa. Use o código de ativação no celular que contém os cadastros corretos.'
      : window.GelatosCloud?.isConnectionError?.(error)
      ? 'A nuvem está indisponível neste momento. A alteração ficou guardada neste celular e será tentada novamente.'
      : 'Não foi possível confirmar a sincronização agora. A alteração ficou guardada neste celular e será tentada novamente.';
  }
  function retryCloudSave() {
    if (!window.GelatosCloud?.hasSession()) return;
    clearTimeout(cloudSyncTimer);
    const delay = cloudRetryDelay;
    cloudRetryDelay = Math.min(cloudRetryDelay * 2, 300000);
    cloudSyncTimer = setTimeout(() => {
      if (cloudRevision === null) loadCloudOnStart(false);
      else if (cloudDirty) syncCloudNow(true);
      else refreshFromCloud(true);
    }, delay);
  }
  async function syncCloudNow(silent = false) {
    // O timer de 800 ms pode ficar pendente quando uma ação precisa salvar
    // imediatamente (produção, recuperação de imagens). Sem esta guarda, o
    // mesmo estado seria transmitido uma segunda vez pouco depois.
    if (cloudSaving || !cloudDirty || cloudRevision === null || !window.GelatosCloud?.hasSession()) return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
    cloudSaving = true;
    try {
      const sent = cloneData(data);
      const saved = await window.GelatosCloud.saveState(sent, cloudRevision);
      rememberCloudBase(sent, saved.revision);
      setCloudDirty(!sameData(data, sent));
      cloudSaved();
      if (cloudDirty) queueCloudSave();
      if (!silent) toast('Alterações salvas na nuvem.');
    } catch (error) {
      if (/CONFLITO/i.test(error.message || '')) {
        try {
          const latest = await window.GelatosCloud.getState();
          const reconciliation = reconcileCloudState(latest.state);
          data = reconciliation.merged;
          rememberCloudBase(latest.state, latest.revision);
          const mergedSnapshot = cloneData(data);
          const saved = await window.GelatosCloud.saveState(mergedSnapshot, cloudRevision);
          rememberCloudBase(mergedSnapshot, saved.revision);
          setCloudDirty(!sameData(data, mergedSnapshot));
          cloudSaved();
          saveLocal();
          render();
          if (cloudDirty) queueCloudSave();
          toast(reconciliation.conflicts.length ? 'Dados conciliados. Há um aviso para revisar campos alterados nos dois celulares.' : 'Dados dos dois celulares foram conciliados e salvos.');
          return;
        } catch (innerError) {
          cloudFailed(innerError);
          retryCloudSave();
          toast('Não foi possível atualizar os dados da nuvem agora. A tentativa será refeita automaticamente.');
          return;
        }
      } else if (!silent) {
        toast('Alteração guardada neste celular. A nuvem será tentada novamente quando houver internet.');
      }
      cloudFailed(error);
      retryCloudSave();
    } finally { cloudSaving = false; }
  }
  function queueCloudSave() {
    if (!window.GelatosCloud?.hasSession()) return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => cloudRevision === null ? loadCloudOnStart(false) : syncCloudNow(true), 800);
  }
  const save = () => { saveLocal(); setCloudDirty(true); queueCloudSave(); };
  async function refreshFromCloud(silent = true) {
    if (cloudPolling || !window.GelatosCloud?.hasSession() || document.hidden) return;
    if (cloudRevision === null) { loadCloudOnStart(false); return; }
    cloudPolling = true;
    try {
      const revision = await window.GelatosCloud.getRevision();
      cloudRead();
      if (Number(revision.revision) <= Number(cloudRevision)) return;
      const latest = await window.GelatosCloud.getState();
      if (Number(latest.revision) > Number(cloudRevision)) {
        if (cloudDirty) {
          const reconciliation = reconcileCloudState(latest.state);
          data = reconciliation.merged;
          rememberCloudBase(latest.state, latest.revision);
          saveLocal();
          render();
          queueCloudSave();
          if (!silent) toast('Alterações dos dois celulares foram conciliadas.');
          return;
        }
        data = normalize(latest.state);
        rememberCloudBase(data, latest.revision);
        setCloudDirty(false);
        cloudSaved();
        saveLocal();
        render();
        if (!silent) toast('Dados atualizados pela nuvem.');
      }
    } catch (error) {
      cloudFailed(error);
      /* A cópia local continua disponível sem internet. */
    }
    finally { cloudPolling = false; }
  }
  async function loadCloudOnStart(initial = true) {
    if (!window.GelatosCloud?.hasSession() || window.GelatosCloud?.isPasswordRecovery?.() || cloudBooting) return;
    cloudBooting = true;
    try {
      const remote = await window.GelatosCloud.getState();
      cloudRead();
      if (cloudDirty) {
        const reconciliation = reconcileCloudState(remote.state);
        data = reconciliation.merged;
        rememberCloudBase(remote.state, remote.revision);
        setCloudDirty(!sameData(data, normalize(remote.state)));
        saveLocal();
        if (cloudDirty) queueCloudSave();
      } else {
        data = normalize(remote.state);
        rememberCloudBase(data, remote.revision);
        setCloudDirty(false);
        saveLocal();
      }
      cloudSaved();
    } catch (error) {
      cloudFailed(error);
      // Sem sinal, mantemos a cópia deste celular e tentamos novamente. A base
      // confirmada permanece guardada para que a reconciliação não apague nada.
      if (!cloudBaseData) rememberCloudBase(data, cloudRevision === null ? 0 : cloudRevision);
      if (!/acesso administrativo|empresa n[aã]o encontrada/i.test(String(error?.message || ''))) retryCloudSave();
    } finally {
      cloudBooting = false;
      if (initial) cloudInitialLoad = false;
      render();
    }
  }
  async function confirmLatestStock() {
    if (!window.GelatosCloud?.hasSession()) return true;
    if (cloudRevision === null) {
      toast('Aguarde a nuvem carregar antes de movimentar o estoque.');
      return false;
    }
    try {
      const latest = await window.GelatosCloud.getState();
      if (Number(latest.revision) > Number(cloudRevision)) {
        data = cloudDirty ? reconcileCloudState(latest.state).merged : normalize(latest.state);
        rememberCloudBase(latest.state, latest.revision);
        setCloudDirty(!sameData(data, normalize(latest.state)));
        saveLocal();
        render();
        if (cloudDirty) queueCloudSave();
        toast('O estoque foi atualizado por um pedido novo. Confira as quantidades e confirme novamente.');
        return false;
      }
      cloudSaved();
      return true;
    } catch (error) {
      cloudFailed(error);
      toast('Não foi possível conferir o estoque na nuvem. Verifique a internet e tente novamente.');
      return false;
    }
  }
  const supplies = () => byId(data.supplies);
  const activeSupplies = () => data.supplies.filter(item => item.active !== false);
  const ready = () => byId(data.readyStock, 'recipeId');
  const recipeById = () => byId(data.recipes);
  const headerLogo = () => data.settings.headerLogoUrl || data.settings.headerLogoDataUrl || 'logo-transparente-v2.png';
  const homeLogo = () => data.settings.homeLogoUrl || data.settings.homeLogoDataUrl || headerLogo();
  const detail = (title, subtitle, value, badge, body) => '<details class="list-card"><summary><div class="list-main"><div><h3>' + esc(title) + '</h3><p>' + subtitle + '</p></div><div class="list-summary-value"><span class="badge ' + esc(badge || '') + '">' + esc(badge || '') + '</span><div class="list-value">' + value + '</div><span class="list-chevron" aria-hidden="true">⌄</span></div></div></summary><div class="details-body">' + body + '</div></details>';
  const options = (items, selected, label = item => item.name) => '<option value="">Selecione</option>' + items.map(item => '<option value="' + esc(item.id) + '"' + (String(item.id) === String(selected) ? ' selected' : '') + '>' + esc(label(item)) + '</option>').join('');
  const field = (label, control, help = '') => '<label class="form-field"><span>' + esc(label) + (help ? info(help) : '') + '</span>' + control + '</label>';
  function info(text, title = 'O que significa?') {
    return '<button class="info-button" type="button" aria-label="' + esc(title) + '" data-action="info" data-info-title="' + esc(title) + '" data-info-text="' + esc(text) + '">i</button>';
  }
  function toast(message) {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 3500);
  }
  // A identificação fica somente nos dados internos: ela permite que cada
  // pessoa veja uma atividade feita pela outra sem exibir e-mails no app.
  function currentActorId() {
    return String(window.GelatosCloud?.email?.() || '').trim().toLocaleLowerCase('pt-BR');
  }
  function noticeIsVisible(item) {
    const actorId = String(item?.actorId || '').trim().toLocaleLowerCase('pt-BR');
    return !actorId || !currentActorId() || actorId !== currentActorId();
  }
  const visibleNotifications = () => data.notifications.filter(noticeIsVisible);
  function addNotice(type, title, body, route, key = '', actorId = '') {
    if (key && data.notificationKeys.includes(key)) return;
    data.notifications.unshift({ id: uid(), type, title, body, route, key, actorId: String(actorId || '').trim().toLocaleLowerCase('pt-BR'), date: new Date().toISOString(), read: false });
    // Notificações antigas não precisam acompanhar a empresa para sempre.
    // Mantemos uma janela suficiente para consulta, sem aumentar a cópia da nuvem.
    data.notifications = data.notifications.slice(0, 120);
    if (key) data.notificationKeys.push(key);
  }
  function refreshNotices() {
    const active = [];
    activeSupplies().forEach(item => {
      if (n(item.minimumStock) > 0 && n(item.quantity) <= n(item.minimumStock)) {
        const key = 'min-supply-' + item.id;
        active.push(key);
        addNotice('stock', 'Estoque mínimo: ' + item.name, 'Restam ' + qtyText(item.quantity) + ' ' + item.unit + '.', item.category === 'supply' ? 'stock-supply' : 'stock-ingredient', key);
      }
    });
    data.readyStock.forEach(item => {
      if (n(item.minimumStock) > 0 && n(item.quantity) <= n(item.minimumStock)) {
        const key = 'min-ready-' + item.recipeId;
        active.push(key);
        addNotice('stock', 'Estoque mínimo: ' + item.name, 'Restam ' + round(item.quantity) + ' geladinhos.', 'stock-ready', key);
      }
    });
    data.orders.filter(order => order.status === 'confirmed' && String(order.dueDate) < today()).forEach(order => {
      const key = 'late-order-' + order.id;
      active.push(key);
      addNotice('payment', 'Pagamento pendente: ' + order.customer, 'Pedido de ' + money(order.total) + ' venceu em ' + brDate(order.dueDate) + '.', 'finance-receivable', key);
    });
    data.notificationKeys = data.notificationKeys.filter(key => !key.startsWith('min-') && !key.startsWith('late-') || active.includes(key));
  }
  const openingFinancial = () => data.openingFinancial || defaultOpeningFinancial();
  const openingBalanceTotal = () => round(METHODS.reduce((sum, method) => sum + n(openingFinancial().balances?.[method]), 0));
  function paymentBalances() {
    const opening = openingFinancial();
    const values = Object.fromEntries(METHODS.map(method => [method, n(opening.balances?.[method]) ]));
    data.orders.filter(order => order.status === 'paid').forEach(order => values[order.paymentMethod] = round(values[order.paymentMethod] + n(order.total) - n(order.paymentFee)));
    data.expenses.filter(expense => !expense.voided).forEach(expense => values[expense.paymentMethod] = round(values[expense.paymentMethod] - n(expense.total)));
    opening.receipts.forEach(item => values[item.paymentMethod] = round(values[item.paymentMethod] + n(item.total)));
    opening.payments.forEach(item => values[item.paymentMethod] = round(values[item.paymentMethod] - n(item.total)));
    return values;
  }
  function finance(orders = data.orders.filter(order => order.status === 'paid'), expenses = data.expenses.filter(expense => expense.category !== 'purchase')) {
    const revenue = round(orders.reduce((sum, order) => sum + n(order.total), 0));
    const cost = round(orders.reduce((sum, order) => sum + n(order.cost), 0));
    const paymentFee = round(orders.reduce((sum, order) => sum + n(order.paymentFee), 0));
    const deliveryCost = round(orders.reduce((sum, order) => sum + n(order.deliveryCost), 0));
    const expense = round(expenses.filter(item => !item.voided).reduce((sum, item) => sum + n(item.total), 0));
    return { revenue, cost, paymentFee, deliveryCost, expense, profit: round(revenue - cost - paymentFee - deliveryCost - expense) };
  }
  function paymentFeeFor(total, payment) {
    const rate = payment === 'Crédito' ? n(data.settings.creditFeePercent) : payment === 'Débito' ? n(data.settings.debitFeePercent) : 0;
    return round(n(total) * Math.max(0, rate) / 100);
  }
  function laborCost(recipe, batches = 1) {
    const amount = n(recipe.laborAmount);
    return round((recipe.laborMode === 'unit' ? amount * n(recipe.yieldUnits) : amount) * n(batches));
  }
  function fullRecipeCost(recipe) {
    const material = window.GelatosCore.recipeCost(recipe, supplies());
    const labor = laborCost(recipe);
    const batchCost = round(material.batchCost + labor);
    return { ...material, materialCost: material.batchCost, laborCost: labor, batchCost, unitCost: round(batchCost / n(recipe.yieldUnits)) };
  }
  // Este é o lucro bruto do sabor: preço de venda menos material e mão de obra.
  // Frete e despesas gerais continuam aparecendo no lucro real do Financeiro.
  function recipeMetrics(recipe) {
    const cost = fullRecipeCost(recipe);
    const saleUnitPrice = n(recipe.saleUnitPrice);
    const unitProfit = round(saleUnitPrice - cost.unitCost);
    const resaleEnabled = recipe.resaleEnabled === true;
    const resaleUnitPrice = resaleEnabled ? n(recipe.resaleUnitPrice) : 0;
    const resaleUnitProfit = resaleEnabled ? round(resaleUnitPrice - cost.unitCost) : 0;
    return {
      ...cost,
      saleUnitPrice,
      unitProfit,
      margin: saleUnitPrice > 0 ? round(unitProfit / saleUnitPrice * 100) : 0,
      resaleEnabled,
      resaleUnitPrice,
      resaleUnitProfit,
      resaleMargin: resaleUnitPrice > 0 ? round(resaleUnitProfit / resaleUnitPrice * 100) : 0
    };
  }
  function createProduction(recipe, batches, date, correction = false) {
    const result = window.GelatosCore.produce(recipe, batches, supplies());
    const labor = laborCost(recipe, batches);
    result.totalCost = round(result.totalCost + labor);
    result.unitCost = round(result.totalCost / result.outputQuantity);
    result.consumed.forEach(line => {
      const item = supplies()[line.supplyId];
      item.quantity = qty(n(item.quantity) - n(line.quantity));
      item.movements.push({ id: uid(), kind: correction ? 'Produção corrigida' : 'Produção', quantity: -n(line.quantity), total: n(line.cost), date });
    });
    let product = ready()[recipe.id];
    const category = categoryFor(recipe);
    if (product) {
      const oldQty = n(product.quantity);
      product.unitCost = round((oldQty * n(product.unitCost) + n(result.outputQuantity) * n(result.unitCost)) / (oldQty + n(result.outputQuantity)));
      product.quantity = qty(oldQty + n(result.outputQuantity));
      product.saleUnitPrice = n(recipe.saleUnitPrice);
      product.productCategoryId = category.id;
      product.productType = category.name;
      product.movements.push({ id: uid(), kind: correction ? 'Produção corrigida' : 'Produção', quantity: n(result.outputQuantity), date });
    } else {
      product = { id: uid(), recipeId: recipe.id, name: recipe.name, productCategoryId: category.id, productType: category.name, quantity: n(result.outputQuantity), unitCost: n(result.unitCost), saleUnitPrice: n(recipe.saleUnitPrice), minimumStock: 0, movements: [{ id: uid(), kind: 'Produção', quantity: n(result.outputQuantity), date }] };
      data.readyStock.push(product);
    }
    return result;
  }
  function reverseProduction(production) {
    const product = ready()[production.recipeId];
    if (!product || n(product.quantity) < n(production.outputQuantity)) throw new Error('Não é possível corrigir: parte destes geladinhos já saiu do estoque.');
    (production.consumed || []).forEach(line => {
      const item = supplies()[line.supplyId];
      if (!item) return;
      item.quantity = qty(n(item.quantity) + n(line.quantity));
      item.movements.push({ id: uid(), kind: 'Estorno de produção', quantity: n(line.quantity), total: 0, date: today() });
    });
    const remaining = qty(n(product.quantity) - n(production.outputQuantity));
    const remainingValue = round(n(product.quantity) * n(product.unitCost) - n(production.outputQuantity) * n(production.unitCost));
    product.quantity = remaining;
    product.unitCost = remaining ? round(remainingValue / remaining) : 0;
    product.movements.push({ id: uid(), kind: 'Estorno de produção', quantity: -n(production.outputQuantity), date: today() });
  }

  function navigate(route) {
    if (state.screen === 'order-edit') {
      state.editOrder = ''; state.orderDraft = null; state.orderLines = [{ productId: '', quantity: 1, discountPerUnit: 0 }];
    }
    document.body.classList.remove('drawer-open');
    state.notices = false;
    if (route === 'home') state.screen = 'home';
    else if (route === 'recipes' || route === 'production') state.screen = route;
    else if (route.startsWith('orders:')) state.screen = 'orders-' + route.split(':')[1];
    else if (route.startsWith('stock:')) state.screen = 'stock-' + route.split(':')[1];
    else if (route.startsWith('finance:')) state.screen = 'finance-' + route.split(':')[1];
    else if (route.startsWith('resale:')) state.screen = 'resale-' + route.split(':')[1];
    else if (route.startsWith('reports:')) {
      const [, kind, preset] = route.split(':');
      state.screen = 'reports-' + kind;
      state.reportFiltersOpen = false;
      state.reportRanking = preset === 'week' || preset === 'month' || preset === 'all' ? preset : '';
      state.reportFilter = preset ? reportPreset(preset) : { start: '', end: '', min: '', max: '', query: '', payment: '', status: '', location: '', tag: '' };
    } else if (route.startsWith('records:')) state.screen = 'records-' + route.split(':')[1];
    else if (route.startsWith('tools:')) state.screen = 'tools-' + route.split(':')[1];
    else if (route.startsWith('settings:')) state.screen = 'settings-' + route.split(':')[1];
    else state.screen = route;
    render({ preserveScroll: false });
    if (state.screen === 'settings-team') loadTeamMembers();
    if (state.screen === 'settings-backup') loadServerBackups();
    refreshFromCloud(true);
  }
  function backRouteForScreen(screen = state.screen) {
    const parents = {
      'order-edit': 'orders:history',
      'orders-summary': 'orders:history',
      'supply-edit': 'stock:ingredient',
      'ready-edit': 'stock:ready',
      'stock-ready-manual': 'stock:ready',
      'recipe-view': 'records:catalog',
      'production-edit': 'production',
      'supplier-edit': 'records:suppliers',
      'category-edit': 'records:categories',
      'resale-people-edit': 'resale:people',
      'settings-restore-preview': 'settings:backup'
    };
    if (parents[screen]) return parents[screen];
    if (screen === 'recipes' && (state.editRecipe || state.recipeDraft)) return 'records:catalog';
    if (screen.startsWith('orders-')) return 'home';
    if (screen.startsWith('stock-') || screen === 'recipes' || screen === 'production') return 'home';
    if (screen.startsWith('finance-') || screen.startsWith('reports-') || screen.startsWith('resale-') || screen.startsWith('tools-')) return 'home';
    if (screen.startsWith('records-')) return 'home';
    if (screen.startsWith('settings-') && screen !== 'settings-home') return 'settings:home';
    return '';
  }
  function inAppBackButton() {
    const route = backRouteForScreen();
    return route ? '<button type="button" class="in-app-back" data-action="go-back" data-route="' + esc(route) + '">' + appIcon('back') + '<span>Voltar</span></button>' : '';
  }
  function rememberBrowserScreen() {
    if (!window.history?.pushState || applyingBrowserHistory || rememberedBrowserScreen === state.screen) return;
    const entry = { ...(history.state || {}), gelatosScreen: state.screen };
    if (!rememberedBrowserScreen) history.replaceState(entry, document.title);
    else history.pushState(entry, document.title);
    rememberedBrowserScreen = state.screen;
  }
  window.addEventListener('popstate', event => {
    const screen = event.state?.gelatosScreen;
    if (!screen || screen === state.screen) return;
    applyingBrowserHistory = true;
    state.screen = screen;
    rememberedBrowserScreen = screen;
    render({ preserveScroll: false });
    applyingBrowserHistory = false;
  });
  function reportPreset(preset) {
    const filter = { start: '', end: '', min: '', max: '', query: '', payment: '', status: '', location: '' };
    if (preset === 'today') filter.start = filter.end = today();
    if (preset === 'week') {
      filter.start = businessDate.weekStart();
      filter.end = today();
    }
    if (preset === 'month') {
      filter.start = today().slice(0,7) + '-01';
      filter.end = today();
    }
    if (preset === 'year') {
      filter.start = today().slice(0,4) + '-01-01';
      filter.end = today();
    }
    return filter;
  }
  // Ícones próprios do sistema. São vetores leves (não dependem de uma
  // biblioteca externa), mantêm a identidade do app e funcionam offline.
  const UI_ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    bell: '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
    home: '<path d="m3 11 9-7 9 7v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/>',
    orders: '<path d="M6 3h12l2 4v14H4V7z"/><path d="M8 11h8M8 15h8M8 7h8"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h3M13 14h3M8 17h3"/>',
    stock: '<path d="m4 8 8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8"/>',
    production: '<path d="M7 3v5l-3 5a5 5 0 0 0 4 8h8a5 5 0 0 0 4-8l-3-5V3"/><path d="M7 8h10M9 16h6"/>',
    resale: '<path d="M4 7h16v14H4z"/><path d="M7 7V4h10v3M8 12h8M10 12v3h4v-3"/>',
    finance: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    report: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 17v-3M12 17v-6M16 17v-8"/>',
    records: '<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    cart: '<path d="M3 4h2l2 11h10l2-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="17" cy="20" r="1"/>',
    tag: '<path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9z"/><circle cx="8" cy="8" r="1"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 20a5 5 0 0 0-3-4.6"/>',
    recipe: '<path d="M8 3v5l-4 7a4 4 0 0 0 3.5 6h9A4 4 0 0 0 20 15l-4-7V3"/><path d="M8 8h8M9 16h6"/>',
    tools: '<path d="m14 5 5 5-9 9-5 1 1-5zM13 6l5 5M5 4l3 3M4 11h4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.05 2.05-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56v.09h-2.9v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06L6.9 16.94l.06-.06A1.7 1.7 0 0 0 7.3 15a1.7 1.7 0 0 0-1.56-1.03h-.09v-2.9h.09A1.7 1.7 0 0 0 7.3 10a1.7 1.7 0 0 0-.34-1.88L6.9 8.06 8.95 6l.06.06a1.7 1.7 0 0 0 1.88.34 1.7 1.7 0 0 0 1.03-1.56v-.09h2.9v.09A1.7 1.7 0 0 0 15.85 6.4a1.7 1.7 0 0 0 1.88-.34L17.8 6l2.05 2.06-.06.06a1.7 1.7 0 0 0-.34 1.88 1.7 1.7 0 0 0 1.56 1.03h.09v2.9h-.09A1.7 1.7 0 0 0 19.4 15Z"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 8.5 4.8 4.8 0 0 0 7 18Z"/><path d="M12 11v7M9.5 14.5 12 12l2.5 2.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 2-2 6 4"/>',
    message: '<path d="M4 5h16v12H9l-5 4z"/><path d="M8 10h8M8 13h5"/>',
    delivery: '<path d="M3 6h11v10H3zM14 10h3l3 3v3h-6z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    backup: '<path d="M20 12a8 8 0 1 1-2.35-5.65L20 8"/><path d="M20 3v5h-5M12 8v8M9 13l3 3 3-3"/>',
    price: '<path d="M4 19V5h11l5 5v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M8 9h6M8 13h7M8 17h4"/>',
    capacity: '<path d="M4 20V9l8-5 8 5v11"/><path d="M8 20v-6h8v6M10 9h4"/>'
  };
  // Ícones UIcons usados nas ações que a equipe enxerga com mais frequência.
  // Os demais preservam o SVG local para o aplicativo continuar claro offline.
  // Os pictogramas do aplicativo são mantidos no próprio arquivo. A fonte
  // externa da Flaticon pode ser bloqueada pelo navegador/instalação PWA e,
  // nesse caso, deixava alguns botões sem ícone. Os SVGs seguem a mesma
  // linguagem visual e não dependem de rede para renderizar corretamente.
  function appIcon(name, className = '') {
    return '<span class="icon-token icon-' + esc(name) + ' ' + esc(className) + '" aria-hidden="true"><svg class="app-icon" viewBox="0 0 24 24" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (UI_ICONS[name] || UI_ICONS.records) + '</svg></span>';
  }
  function navGroup(label, group, children, icon = 'records') {
    const open = state.menu === group;
    return '<section class="nav-group ' + (open ? 'open' : '') + '"><button class="nav-heading" data-menu="' + group + '" aria-expanded="' + open + '"><span class="nav-heading-label">' + appIcon(icon) + '<b>' + esc(label) + '</b></span><span class="nav-chevron">⌄</span></button><div class="nav-children">' + children.map(child => '<button data-route="' + child[1] + '">' + appIcon(child[2] || icon, 'nav-child-icon') + '<span>' + esc(child[0]) + '</span></button>').join('') + '</div></section>';
  }
  function developerSignature() {
    return '<div class="developer-credit" aria-label="Powered by Jhonathan Scolaro"><svg class="developer-mark" viewBox="0 0 34 28" aria-hidden="true" focusable="false"><defs><linearGradient id="developerBlue" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#1fa5e8"/><stop offset="1" stop-color="#2468d8"/></linearGradient><linearGradient id="developerViolet" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#7c58e7"/><stop offset="1" stop-color="#254fc8"/></linearGradient></defs><path fill="url(#developerBlue)" d="M15.8 2.5h5.2v13.1c0 6.4-4 10-10 10-4.7 0-8.3-2-10.2-5.6l4.8-2.8c.9 1.8 2.4 2.8 4.3 2.8 3.1 0 4.9-1.7 4.9-5.3z"/><path fill="url(#developerViolet)" d="M24.5 2.5c3.9 0 6.9 1.5 8.8 4.1l-4.1 3.1c-1.2-1.5-2.7-2.2-4.6-2.2-1.7 0-2.7.6-2.7 1.7 0 1 .8 1.5 3.8 2.2 5.4 1.3 8 3.6 8 7.6 0 4.5-3.7 7.1-9.1 7.1-4.3 0-7.7-1.7-9.8-4.7l4.3-3.1c1.4 1.8 3.2 2.8 5.5 2.8 2 0 3.1-.7 3.1-1.9 0-1.1-.8-1.6-4.1-2.4-5.2-1.2-7.7-3.5-7.7-7.4 0-4.2 3.5-6.9 8.7-6.9z"/></svg><span class="developer-credit-copy"><small>Powered by</small><b>Jhonathan Scolaro</b></span></div>';
  }
  function poweredFooter() {
    const year = new Date().getFullYear();
    return '<footer class="app-credit" aria-label="Créditos"><div class="app-credit-legal"><span>Todos os direitos reservados · Gelatos Lele · ' + year + '</span><span>Ícones: <a href="https://www.flaticon.com/uicons" target="_blank" rel="noopener">Flaticon UIcons</a></span></div>' + developerSignature() + '</footer>';
  }
  function shell() {
    if (cloudInitialLoad) return '<div class="boot cloud-boot"><strong>Conectando sua empresa…</strong><span>Estamos conferindo a cópia mais recente antes de liberar alterações.</span></div><div id="toast" role="status" aria-live="polite"></div>';
    const needsAuth = state.screen === 'settings-cloud' && (!window.GelatosCloud?.hasSession() || window.GelatosCloud?.isPasswordRecovery?.());
    if (needsAuth) return '<div class="auth-shell">' + settingsScreen() + poweredFooter() + '</div><div id="toast" role="status" aria-live="polite"></div>';
    const unread = visibleNotifications().filter(item => !item.read).length;
    return '<div class="app-shell"><header class="topbar"><button class="icon-button" data-action="open-menu" aria-label="Abrir menu">' + appIcon('menu') + '</button><img class="brand" src="' + esc(headerLogo()) + '" alt="Gelatos Lele"><button class="bell-button" data-action="open-notices" aria-label="Notificações">' + appIcon('bell') + (unread ? '<b>' + unread + '</b>' : '') + '</button><button id="installCta" class="install-cta" hidden>Instalar</button></header><div class="drawer-shade" data-action="close-menu"></div><aside class="drawer"><div class="drawer-brand"><img src="' + esc(headerLogo()) + '" alt="Gelatos Lele"><button class="icon-button" data-action="close-menu" aria-label="Fechar menu">×</button></div><nav><button class="nav-home" data-route="home">' + appIcon('home') + '<span>Tela inicial</span></button>' +
      navGroup('Controle de pedidos', 'orders', [['Novo pedido', 'orders:new', 'plus'], ['Pedidos realizados', 'orders:history', 'orders'], ['Programação de encomendas', 'orders:calendar', 'calendar']], 'orders') +
      navGroup('Controle de estoque', 'stock', [['Estoque produzido', 'stock:ready', 'stock'], ['Estoque de insumos', 'stock:supply', 'stock'], ['Estoque de ingredientes', 'stock:ingredient', 'recipe'], ['Produções', 'production', 'production']], 'stock') +
      navGroup('Revendas', 'resale', [['Visão das revendas', 'resale:dashboard', 'resale'], ['Nova venda para revenda', 'resale:new', 'plus'], ['Vendas para revenda', 'resale:history', 'orders'], ['Cadastro de revendedores', 'resale:people', 'people']], 'resale') +
      navGroup('Financeiro', 'finance', [['Visão financeira', 'finance:overview', 'finance'], ['Contas a receber', 'finance:receivable', 'price'], ['Contas pagas', 'finance:payable', 'finance'], ['Fechamento inicial', 'finance:opening', 'report']], 'finance') +
      navGroup('Relatórios', 'reports', [['Pedidos', 'reports:orders', 'orders'], ['Financeiro', 'reports:finance', 'finance'], ['Estoque', 'reports:stock', 'stock'], ['Produção mensal', 'reports:production', 'production']], 'report') +
      navGroup('Cadastros', 'records', [['Cadastrar compra', 'stock:purchase', 'cart'], ['Cardápio / sabores', 'records:catalog', 'tag'], ['Categorias de geladinhos', 'records:categories', 'records'], ['Tags de pedidos', 'records:tags', 'tag'], ['Ingredientes', 'stock:ingredient', 'recipe'], ['Insumos', 'stock:supply', 'stock'], ['Fornecedores', 'records:suppliers', 'people'], ['Nova receita', 'recipes', 'recipe']], 'records') +
      navGroup('Ferramentas', 'tools', [['Preços e compras', 'tools:compare', 'price'], ['Produção possível', 'tools:capacity', 'capacity']], 'tools') +
      navGroup('Configurações', 'settings', [['Visão geral', 'settings:home', 'settings'], ['Nuvem e sincronização', 'settings:cloud', 'cloud'], ['Notificações de pedidos', 'settings:notifications', 'bell'], ['Logo do app', 'settings:appearance', 'image'], ['Mensagem e Pix', 'settings:message', 'message'], ['Cardápio do cliente', 'settings:catalog', 'cart'], ['Frete e entrega', 'settings:delivery', 'delivery'], ['Backup', 'settings:backup', 'backup']], 'settings') +
      '</nav></aside><main class="screen-' + esc(state.screen) + '">' + inAppBackButton() + screen() + '</main>' + poweredFooter() + noticesPanel() + infoPanel() + '</div><div id="toast" role="status" aria-live="polite"></div>';
  }
  function heading(kicker, title, description) {
    return '<div class="screen-heading"><p>' + esc(kicker) + '</p><h1>' + esc(title) + '</h1><span>' + esc(description) + '</span></div>';
  }
  function metric(label, id, text, route, featured = false, icon = 'report') {
    return '<button class="metric ' + (featured ? 'featured' : '') + '" data-route="' + route + '"><span class="metric-icon">' + appIcon(icon) + '</span><small>' + esc(label) + '</small><strong id="' + id + '">—</strong><span>' + esc(text) + '</span><em>Ver detalhes <span aria-hidden="true">→</span></em></button>';
  }
  function bestSellers(filter) {
    const counts = {};
    data.orders.filter(order => order.status === 'paid' && filter(order)).forEach(order => order.items.forEach(line => counts[line.productName] = round((counts[line.productName] || 0) + n(line.quantity))));
    return Object.entries(counts).map(([name, quantity]) => ({ name, quantity })).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name)).slice(0, 3);
  }
  function bestCard(label, entries, route) {
    return '<button class="best-card" data-route="' + route + '"><small>' + esc(label) + '</small><div>' + (entries.length ? entries.map((item, index) => '<span><b>' + (index + 1) + '.</b> ' + esc(item.name) + '<em>' + item.quantity + ' un.</em></span>').join('') : '<span>Nenhuma venda paga ainda.</span>') + '</div></button>';
  }
  function homeScreen() {
    const weekStart = businessDate.weekStart();
    const currentMonth = date => String(date).slice(0,7) === today().slice(0,7);
    return '<section class="screen active"><div class="welcome"><img src="' + esc(homeLogo()) + '" alt="Gelatos Lele"><div><h1>Visão geral</h1><span>Acompanhe sua produção e suas vendas.</span></div></div><h2 class="section-title">Atalhos</h2><div class="shortcuts"><button data-route="orders:new">' + appIcon('plus') + '<b>Novo pedido</b><span>Venda e confirmação</span></button><button data-route="stock:purchase">' + appIcon('cart') + '<b>Registrar compra</b><span>Itens e fornecedor</span></button><button data-route="production">' + appIcon('production') + '<b>Produzir lote</b><span>Baixa automática</span></button><button data-route="recipes">' + appIcon('recipe') + '<b>Nova receita</b><span>Custo por item</span></button></div><h2 class="section-title">Resumo da empresa</h2><div class="dashboard-grid">' +
      metric('Geladinhos prontos', 'dashReady', 'Estoque disponível', 'stock:ready', true, 'stock') +
      metric('Pedidos de hoje', 'dashOrders', 'Pedidos criados hoje', 'orders:history', false, 'orders') +
      metric('Recebido hoje', 'dashToday', 'Somente pedidos pagos', 'reports:finance:today', false, 'finance') +
      metric('Faturamento do mês', 'dashMonth', 'Pedidos pagos no mês', 'reports:finance:month', false, 'report') +
      metric('Faturamento do ano', 'dashYear', 'Pedidos pagos no ano', 'reports:finance:year', false, 'price') +
      metric('Lucro real do mês', 'dashProfit', 'Vendas − custos − taxas − despesas', 'reports:finance:month', false, 'finance') +
      '</div><section class="panel balance-panel"><h2>Caixa e conta</h2><div class="payment-balances"><span>Dinheiro <b id="dashCash">—</b></span><span>Pix / conta <b id="dashPix">—</b></span><span>Crédito <b id="dashCredit">—</b></span><span>Débito <b id="dashDebit">—</b></span></div></section><h2 class="section-title">Sabores mais vendidos</h2><div class="best-grid">' +
      bestCard('Na semana', bestSellers(order => day(order.paidAt || order.date) >= weekStart), 'reports:orders:week') +
      bestCard('No mês', bestSellers(order => currentMonth(day(order.paidAt || order.date))), 'reports:orders:month') +
      bestCard('No geral', bestSellers(() => true), 'reports:orders:all') +
      '</div></section>';
  }
  function screen() {
    if (state.screen === 'home') return homeScreen();
    if (state.screen === 'orders-new' || state.screen === 'orders-history' || state.screen === 'orders-calendar' || state.screen === 'orders-summary') return ordersScreen();
    if (state.screen === 'order-edit') return orderEditScreen();
    if (state.screen === 'stock-purchase' || state.screen === 'stock-ingredient' || state.screen === 'stock-supply' || state.screen === 'stock-ready') return stockScreen();
    if (state.screen === 'stock-ready-manual') return manualReadyScreen();
    if (state.screen === 'supply-edit') return supplyEditScreen();
    if (state.screen === 'ready-edit') return readyEditScreen();
    if (state.screen === 'recipes') return recipeScreen();
    if (state.screen === 'recipe-view') return recipeViewScreen();
    if (state.screen === 'production') return productionScreen();
    if (state.screen.startsWith('resale-')) return resaleScreen();
    if (state.screen === 'production-edit') return productionEditScreen();
    if (state.screen.startsWith('finance-')) return financeScreen();
    if (state.screen.startsWith('reports-')) return reportsScreen();
    if (state.screen === 'records-catalog') return catalogScreen();
    if (state.screen === 'records-categories') return categoryScreen();
    if (state.screen === 'records-tags') return orderTagsScreen();
    if (state.screen === 'category-edit') return categoryEditScreen();
    if (state.screen === 'records-suppliers') return supplierScreen();
    if (state.screen === 'supplier-edit') return supplierEditScreen();
    if (state.screen.startsWith('tools-')) return toolsScreen();
    if (state.screen.startsWith('settings-')) return settingsScreen();
    return homeScreen();
  }
  function manualOrderProducts(orderKind = 'ready') {
    // A visibilidade no cardapio publico nao limita encomendas internas.
    return data.recipes.filter(recipe => orderKind === 'scheduled' || recipe.active !== false).map(recipe => {
      const produced = ready()[recipe.id];
      return {
        ...recipe,
        id: recipe.id,
        quantity: n(produced?.quantity),
        saleUnitPrice: n(orderKind === 'scheduled' ? recipe.saleUnitPrice : (produced?.saleUnitPrice || recipe.saleUnitPrice))
      };
    }).sort((left, right) => {
      const leftCategory = categoryFor(left).name;
      const rightCategory = categoryFor(right).name;
      return leftCategory.localeCompare(rightCategory, 'pt-BR') || left.name.localeCompare(right.name, 'pt-BR');
    });
  }
  function scheduledLeadDays() {
    return Math.max(2, Math.min(30, Math.round(n(data.settings.scheduledLeadDays || 2))));
  }
  function scheduledMinDate() {
    return businessDate.addDays(today(), scheduledLeadDays());
  }
  function orderKindForScreen() {
    const editing = state.screen === 'order-edit' ? data.orders.find(order => String(order.id) === String(state.editOrder)) : null;
    return editing ? editing.orderKind : state.orderDraft?.orderKind === 'scheduled' ? 'scheduled' : 'ready';
  }
  function orderDeliveryModes() {
    return String(data.settings.deliveryModes || 'Retirada,Entrega').split(',').map(mode => mode.trim()).filter(Boolean);
  }
  function defaultOrderDeliveryMode() {
    return orderDeliveryModes()[0] || 'Retirada';
  }
  function isDeliveryMode(value) {
    return String(value || '').toLocaleLowerCase('pt-BR').includes('entrega');
  }
  function manualOrderOptions(selected, orderKind = 'ready') {
    const grouped = productCategories().map(category => ({
      category,
      products: manualOrderProducts(orderKind).filter(product => categoryFor(product).id === category.id)
    })).filter(group => group.products.length);
    const option = product => {
      const available = n(product.quantity) > 0;
      const chosen = String(product.id) === String(selected);
      const scheduled = orderKind === 'scheduled';
      const label = product.name + ' · ' + (scheduled ? (available ? qtyText(product.quantity) + ' un. prontas' : 'sem estoque · produzir') + (product.active === false ? ' · oculto no cardápio' : '') : available ? qtyText(product.quantity) + ' un. em estoque' : 'esgotado') + ' · ' + money(product.saleUnitPrice);
      return '<option value="' + esc(product.id) + '"' + (chosen ? ' selected' : '') + (scheduled || available ? '' : ' disabled') + '>' + esc(label) + '</option>';
    };
    return '<option value="">Selecione</option>' + grouped.map(group => '<optgroup label="' + esc(group.category.name) + '">' + group.products.map(option).join('') + '</optgroup>').join('');
  }
  function orderLinesMarkup() {
    const scheduled = orderKindForScreen() === 'scheduled';
    return state.orderLines.map((line, index) => {
      const choices = manualOrderOptions(line.productId, scheduled ? 'scheduled' : 'ready');
      const product = scheduled ? recipeById()[line.productId] : (ready()[line.productId] || recipeById()[line.productId]);
      const quantity = Math.max(0, n(line.quantity));
      const unitPrice = n(product?.saleUnitPrice);
      const discountPerUnit = Math.max(0, Math.min(unitPrice, n(line.discountPerUnit)));
      const lineTotal = round(quantity * Math.max(0, unitPrice - discountPerUnit));
      return '<div class="order-line"><select data-order-product="' + index + '">' + choices + '</select><input data-order-quantity="' + index + '" inputmode="decimal" value="' + esc(line.quantity) + '" aria-label="Quantidade" placeholder="Qtd."><input data-order-discount="' + index + '" inputmode="decimal" value="' + esc(discountPerUnit ? String(discountPerUnit).replace('.', ',') : '') + '" aria-label="Desconto por unidade" placeholder="Desc./un."><span class="order-line-total" data-order-line-total="' + index + '"><small>Total</small><b>' + money(lineTotal) + '</b></span><button type="button" class="line-remove" data-action="remove-order-line" data-index="' + index + '" aria-label="Remover item">×</button></div>';
    }).join('');
  }
  function draftOrderBreakdown() {
    const scheduled = orderKindForScreen() === 'scheduled';
    return state.orderLines.reduce((summary, line) => {
      const product = scheduled ? recipeById()[line.productId] : (ready()[line.productId] || recipeById()[line.productId]);
      if (!product) return summary;
      const quantity = Math.max(0, n(line.quantity));
      const gross = round(quantity * n(product.saleUnitPrice));
      const discount = round(Math.max(0, Math.min(gross, n(line.discountPerUnit) * quantity)));
      summary.gross += gross;
      summary.discount += discount;
      return summary;
    }, { gross: 0, discount: 0, subtotal: 0 });
  }
  function draftOrderTotal() {
    const summary = draftOrderBreakdown();
    return round(summary.gross - summary.discount);
  }
  function orderDraftFromForm(form) {
    if (!form) return state.orderDraft || {};
    const f = form.elements;
    return {
      customer: f.customer?.value || '',
      phone: f.phone?.value || '',
      tags: f.tags?.value || '',
      payment: f.payment?.value || 'Pix',
      date: f.date?.value || today(),
      dueDate: f.dueDate?.value || today(),
      orderKind: ['scheduled', 'ready'].includes(f.orderKind?.value) ? f.orderKind.value : orderKindForScreen(),
      scheduledFor: f.scheduledFor?.value || '',
      deliveryMode: f.deliveryMode?.value || defaultOrderDeliveryMode(),
      zoneId: f.zoneId?.value || '',
      address: f.address?.value || '',
      thermasGleba: f.thermasGleba?.value || '',
      thermasQuadra: f.thermasQuadra?.value || '',
      thermasLote: f.thermasLote?.value || '',
      thermasRua: f.thermasRua?.value || '',
      thermasNumero: f.thermasNumero?.value || '',
      locationUrl: f.locationUrl?.value || state.orderDraft?.locationUrl || ''
    };
  }
  function rememberOrderDraft() {
    const form = $('#orderForm') || $('#orderEditForm');
    if (!form) return;
    state.orderDraft = orderDraftFromForm(form);
  }
  function purchaseDraftFromForm(form = $('#purchaseForm')) {
    if (!form) return state.purchaseDraft || {};
    const f = form.elements;
    return {
      supplyId: f.supplyId?.value || '',
      newName: f.newName?.value || '',
      category: f.category?.value === 'supply' ? 'supply' : 'ingredient',
      unit: f.unit?.value || 'un.',
      minimumStock: f.minimumStock?.value || '',
      supplierId: f.supplierId?.value || '',
      quantity: f.quantity?.value || '',
      total: f.total?.value || '',
      payment: f.payment?.value || 'Pix',
      date: f.date?.value || today(),
      expiryDate: f.expiryDate?.value || '',
      expiryNotApplicable: Boolean(f.expiryNotApplicable?.checked)
    };
  }
  function nextPurchaseLot(itemId) {
    if (!itemId) return 1;
    const history = data.purchases.filter(purchase => String(purchase.supplyId) === String(itemId));
    const explicitLast = history.reduce((maximum, purchase) => Math.max(maximum, Math.floor(n(purchase.lotNumber))), 0);
    // Compras antigas não possuíam lote. Elas ainda contam para não reiniciar a
    // sequência ao ativar esta função em um item que já tinha histórico.
    const rememberedLast = Math.floor(n(supplies()[itemId]?.lastLotNumber));
    return Math.max(explicitLast, history.length, rememberedLast) + 1;
  }
  function expiryText(entry) {
    if (entry?.expiryNotApplicable === true) return 'N/A';
    return entry?.expiryDate ? brDate(entry.expiryDate) : 'não informada';
  }
  function lineReservedQuantity(order, line) {
    const quantity = Math.max(0, qty(line?.quantity));
    if (order?.orderKind !== 'scheduled') return quantity;
    if (Object.prototype.hasOwnProperty.call(line || {}, 'reservedQuantity')) return Math.max(0, Math.min(quantity, qty(line.reservedQuantity)));
    return order.stockReserved ? quantity : 0;
  }
  function linePendingQuantity(order, line) {
    const quantity = Math.max(0, qty(line?.quantity));
    if (order?.orderKind !== 'scheduled') return 0;
    if (Object.prototype.hasOwnProperty.call(line || {}, 'pendingProductionQuantity')) return Math.max(0, Math.min(quantity, qty(line.pendingProductionQuantity)));
    return Math.max(0, qty(quantity - lineReservedQuantity(order, line)));
  }
  function orderReservedQuantity(order) {
    return qty((order?.items || []).reduce((sum, line) => sum + lineReservedQuantity(order, line), 0));
  }
  function orderPendingQuantity(order) {
    return qty((order?.items || []).reduce((sum, line) => sum + linePendingQuantity(order, line), 0));
  }
  function orderFullyReserved(order) {
    return order?.orderKind !== 'scheduled' || orderPendingQuantity(order) <= 0;
  }
  function hasScheduledReservation(order) {
    return order?.orderKind === 'scheduled' && orderReservedQuantity(order) > 0;
  }
  function orderHistoryLocked(order) {
    return Boolean(order && (order.archived || ['cancelled', 'expired'].includes(order.status)));
  }
  function scheduledReadyToConfirm(order) {
    return order?.orderKind === 'scheduled' && ['scheduled', 'production'].includes(order.status)
      && !orderHistoryLocked(order) && Boolean(order.items?.length) && orderFullyReserved(order);
  }
  function orderStatus(order) {
    if (order.status === 'paid') return 'pago';
    if (order.status === 'cancelled') return 'cancelado';
    if (order.status === 'expired') return 'reserva expirada';
    if (order.status === 'reserved') return 'aguardando aprovação';
    if (order.status === 'confirmed') return 'aguardando pagamento';
    if (scheduledReadyToConfirm(order)) return 'totalmente reservado';
    if (order.status === 'scheduled') return hasScheduledReservation(order) ? 'parcialmente reservado' : 'encomenda programada';
    if (order.status === 'production') return hasScheduledReservation(order) ? 'produção e reserva parcial' : 'em produção';
    return 'pendente';
  }
  function orderCard(order) {
    const locked = orderHistoryLocked(order);
    const lines = order.items.map(item => {
      const reserved = lineReservedQuantity(order, item);
      const pending = linePendingQuantity(order, item);
      const allocation = order.orderKind === 'scheduled' && !locked
        ? '<small class="allocation"><b>Separado:</b> ' + qtyText(reserved) + ' · <b>Pendente de produção:</b> ' + qtyText(pending) + '</small>'
        : '';
      const discount = n(item.discountTotal);
      return '<li>' + qtyText(item.quantity) + ' × ' + esc(item.productName) + ' — ' + money(item.total) + (discount > 0 ? '<small class="allocation">Desconto neste sabor: ' + money(discount) + '</small>' : '') + allocation + '</li>';
    }).join('');
    const pick = order.items.map((item, index) => {
      const quantity = lineReservedQuantity(order, item);
      return quantity > 0 ? '<label><input type="checkbox" data-pick="' + esc(order.id) + ':' + index + '"' + (item.picked ? ' checked' : '') + (locked ? ' disabled' : '') + '> Separar ' + qtyText(quantity) + ' × ' + esc(item.productName) + '</label>' : '';
    }).join('');
    let actions = locked ? '' : '<button class="outline" data-action="edit-order" data-id="' + esc(order.id) + '">Editar</button>';
    if (!locked && order.status === 'reserved') actions += '<button class="primary" data-action="approve-order" data-id="' + esc(order.id) + '">Aprovar pedido</button>';
    if (scheduledReadyToConfirm(order)) actions += '<button class="primary" data-action="confirm-reserved-scheduled-order" data-id="' + esc(order.id) + '">Confirmar itens reservados</button>';
    else if (!locked && order.status === 'scheduled') actions += '<button class="primary" data-action="start-scheduled-production" data-id="' + esc(order.id) + '">Marcar em produção</button>';
    else if (!locked && order.status === 'production') actions += '<button class="primary" data-action="reserve-scheduled-order" data-id="' + esc(order.id) + '">Reservar itens pendentes</button>';
    // A confirmação comercial não depende de todos os geladinhos estarem
    // prontos. Em encomendas, ela informa o cliente que o pedido foi recebido
    // enquanto a equipe acompanha a produção neste mesmo cartão.
    if (!locked) actions += '<button class="secondary" data-action="send-order" data-id="' + esc(order.id) + '">Enviar confirmação</button>';
    if (!locked && order.status === 'confirmed') actions += '<button class="primary" data-action="mark-paid" data-id="' + esc(order.id) + '">Marcar como pago</button>';
    if (!locked) actions += '<button class="outline" data-action="cancel-order" data-id="' + esc(order.id) + '">Cancelar</button>';
    if (!order.archived && order.status !== 'paid') actions += '<button class="outline danger-button" data-action="delete-order" data-id="' + esc(order.id) + '">Arquivar</button>';
    const reservation = order.status === 'reserved' ? '<dt>Reserva até</dt><dd>' + brDateTime(order.reservationExpiresAt) + '</dd>' : order.status === 'expired' ? '<dt>Reserva expirada</dt><dd>' + brDateTime(order.expiredAt) + '</dd>' : '';
    const reservedTotal = orderReservedQuantity(order);
    const pendingTotal = orderPendingQuantity(order);
    const schedule = order.orderKind === 'scheduled'
      ? '<dt>Encomenda para</dt><dd>' + brDate(order.scheduledFor || order.dueDate) + '</dd>' + (locked ? '' : '<dt>Já separado do estoque</dt><dd>' + qtyText(reservedTotal) + ' geladinho(s)</dd><dt>Pendente de produção</dt><dd>' + qtyText(pendingTotal) + ' geladinho(s)</dd>')
      : '';
    const checklist = locked
      ? '<section class="form-note">Pedido encerrado. O histórico foi preservado; para atender novamente, cadastre um novo pedido.</section>'
      : order.orderKind !== 'scheduled' || reservedTotal > 0
      ? '<h4>Checklist de separação</h4><div class="pick-list">' + (pick || '<span>Nenhum item separado ainda.</span>') + '</div>'
      : '<section class="form-note"><b>Planejamento de produção:</b> nenhum item desta encomenda estava pronto. Produza os sabores pendentes e então use “Reservar itens pendentes”.</section>';
    const destination = orderDestination(order);
    const address = String(order.address || '').trim();
    const totalDiscount = round((order.items || []).reduce((sum, item) => sum + n(item.discountTotal), 0));
    const addressLocation = String(order.address || '').match(/https:\/\/www\.google\.com\/maps\?q=[^\s<]+/i)?.[0] || '';
    const locationUrl = String(order.locationUrl || '').startsWith('https://www.google.com/maps') ? String(order.locationUrl) : addressLocation;
    const locationLink = locationUrl ? '<dt>Localização fixa</dt><dd><a class="fixed-location-link" href="' + esc(locationUrl) + '" target="_blank" rel="noopener">Abrir mapa</a></dd>' : '';
    const tags = Array.isArray(order.tags) && order.tags.length ? '<div class="order-tags">' + order.tags.map(tag => '<span>#' + esc(tag) + '</span>').join('') + '</div>' : '';
    return detail(order.customer, brDate(order.date) + (order.orderKind === 'scheduled' ? ' · entrega/retirada em ' + brDate(order.scheduledFor || order.dueDate) : ' · vence ' + brDate(order.dueDate)) + ' · ' + esc(order.paymentMethod), money(order.total), orderStatus(order), tags + '<dl><dt>WhatsApp</dt><dd>' + esc(order.phone || 'não informado') + '</dd><dt>Recebimento</dt><dd>' + esc(order.deliveryMode || order.mode || 'Retirada') + '</dd><dt>Local</dt><dd>' + esc(destination) + '</dd>' + (address ? '<dt>Endereço / observação</dt><dd>' + esc(address).replace(/\n/g, '<br>') + '</dd>' : '') + locationLink + schedule + reservation + (totalDiscount > 0 ? '<dt>Descontos por sabor</dt><dd>− ' + money(totalDiscount) + '</dd>' : '') + '<dt>Frete cobrado</dt><dd>' + money(order.freight) + '</dd><dt>Custo vendido</dt><dd>' + money(order.cost) + '</dd><dt>Custo de entrega</dt><dd>' + money(order.deliveryCost) + '</dd><dt>Taxa de pagamento</dt><dd>' + money(order.paymentFee) + '</dd><dt>Lucro da venda</dt><dd>' + money(order.profit) + '</dd></dl>' + checklist + '<h4>Itens</h4><ul>' + lines + '</ul><div class="details-actions">' + actions + '</div>');
  }
  function orderDeliverySummary(draft, subtotal = draftOrderTotal()) {
    const modes = orderDeliveryModes();
    const mode = modes.includes(draft.deliveryMode) ? draft.deliveryMode : defaultOrderDeliveryMode();
    const delivery = isDeliveryMode(mode);
    const zones = deliveryZones(data.settings.deliveryZones);
    const zone = zones.find(item => String(item.id) === String(draft.zoneId)) || null;
    const quantity = state.orderLines.reduce((sum, line) => sum + Math.max(0, n(line.quantity)), 0);
    const freeByValue = n(data.settings.freeDeliveryMinValue) > 0 && subtotal >= n(data.settings.freeDeliveryMinValue);
    const freeByItems = n(data.settings.freeDeliveryMinItems) > 0 && quantity >= n(data.settings.freeDeliveryMinItems);
    const free = delivery && (freeByValue || freeByItems);
    return { mode, delivery, zone, quantity, subtotal: round(subtotal), freight: delivery && !free ? Math.max(0, n(zone?.fee)) : 0, deliveryCost: delivery ? Math.max(0, n(zone?.cost)) : 0, free, total: round(subtotal + (delivery && !free ? Math.max(0, n(zone?.fee)) : 0)) };
  }
  function orderTypeChooser(draft, editing = false) {
    const scheduled = draft.orderKind === 'scheduled';
    if (editing) return '<section class="manual-order-type static"><span>Tipo do pedido</span><b>' + (scheduled ? 'Encomenda programada' : 'Pronta entrega') + '</b><small>' + (scheduled ? 'O que já estiver pronto é separado agora; só o restante fica pendente de produção.' : 'O estoque pronto é reservado ao salvar.') + '</small></section>';
    return '<section class="manual-order-type"><span>Tipo do pedido</span><div><button type="button" class="' + (!scheduled ? 'selected' : '') + '" data-action="choose-manual-order-kind" data-kind="ready"><b>Pronta entrega</b><small>Baixa os geladinhos já produzidos.</small></button><button type="button" class="' + (scheduled ? 'selected' : '') + '" data-action="choose-manual-order-kind" data-kind="scheduled"><b>Encomenda</b><small>Programa a produção para uma data futura.</small></button></div></section>';
  }
  function thermasRequired(zone) {
    return Boolean(zone?.requiresThermasAddress) || /(thermas|santa\s*b[aá]rbara\s*resort)/i.test(String(zone?.name || ''));
  }
  function thermasAddress(draft) {
    const parts = [
      'Thermas Resort Residence',
      'Gleba ' + String(draft.thermasGleba || '').trim(),
      'Quadra ' + String(draft.thermasQuadra || '').trim(),
      'Lote ' + String(draft.thermasLote || '').trim(),
      'Rua ' + String(draft.thermasRua || '').trim(),
      'Número ' + String(draft.thermasNumero || '').trim()
    ];
    const reference = String(draft.address || '').trim();
    const fixedLocation = String(draft.locationUrl || '').trim();
    if (reference) parts.push('Referência: ' + reference);
    if (fixedLocation) parts.push('Localização fixa: ' + fixedLocation);
    return parts.join('\n');
  }
  function fixedOrderLocationFields(draft) {
    const location = String(draft.locationUrl || '').trim();
    return '<input name="locationUrl" type="hidden" value="' + esc(location) + '"><div class="location-actions"><button type="button" class="outline" data-action="capture-order-location">Usar minha localização fixa</button>' + (location ? '<a class="fixed-location-link" href="' + esc(location) + '" target="_blank" rel="noopener">Localização adicionada</a><button type="button" class="text-button" data-action="clear-order-location">Remover</button>' : '<span>Opcional: envia um ponto fixo do mapa junto do endereço.</span>') + '</div>';
  }
  function thermasFields(draft, zone) {
    if (!thermasRequired(zone)) return '';
    return '<section class="thermas-address"><div><h4>Endereço no Thermas</h4><p>Preencha todos os campos para a entrega chegar sem depender de mensagens extras.</p></div><div class="form-grid two">' +
      field('Gleba', '<select name="thermasGleba" required><option value="">Selecione</option>' + ['1', '2', '3'].map(value => '<option' + (String(draft.thermasGleba) === value ? ' selected' : '') + '>' + value + '</option>').join('') + '</select>') +
      field('Quadra', '<input name="thermasQuadra" required value="' + esc(draft.thermasQuadra || '') + '" placeholder="Ex.: 12">') +
      field('Lote', '<input name="thermasLote" required value="' + esc(draft.thermasLote || '') + '" placeholder="Ex.: 8">') +
      field('Rua', '<input name="thermasRua" required value="' + esc(draft.thermasRua || '') + '" placeholder="Ex.: Rua das Palmeiras">') +
      field('Número', '<input name="thermasNumero" required value="' + esc(draft.thermasNumero || '') + '" placeholder="Ex.: 123">') +
      '</div>' + fixedOrderLocationFields(draft) +
      field('Ponto de referência (opcional)', '<textarea name="address" rows="2" placeholder="Ex.: portaria, bloco ou instrução para o entregador.">' + esc(draft.address || '') + '</textarea>') + '</section>';
  }
  function orderFulfillmentFields(draft) {
    const summary = orderDeliverySummary(draft);
    const modes = orderDeliveryModes();
    const zones = deliveryZones(data.settings.deliveryZones);
    const select = '<select name="deliveryMode">' + modes.map(mode => '<option' + (mode === summary.mode ? ' selected' : '') + '>' + esc(mode) + '</option>').join('') + '</select>';
    const pickup = !summary.delivery && String(data.settings.pickupAddress || '').trim() ? '<section class="form-note"><b>Retirada:</b> ' + esc(data.settings.pickupAddress).replace(/\n/g, '<br>') + '</section>' : '';
    const location = summary.delivery ? field('Local de entrega', '<select name="zoneId" required><option value="">Selecione o local</option>' + zones.map(zone => '<option value="' + esc(zone.id) + '"' + (summary.zone?.id === zone.id ? ' selected' : '') + '>' + esc(zone.name) + ' · frete ' + money(zone.fee) + '</option>').join('') + '</select>', 'Usa as cidades e bairros cadastrados em Configurações › Frete e entrega.') : '';
    const thermas = summary.delivery && thermasRequired(summary.zone);
    const addressLabel = summary.delivery ? 'Endereço de entrega' : 'Observação para retirada';
    const address = thermas ? thermasFields(draft, summary.zone) : field(addressLabel, '<textarea name="address"' + (summary.delivery ? ' required' : '') + ' rows="3" placeholder="' + (summary.delivery ? 'Rua, número, bairro e ponto de referência.' : 'Ex.: horário desejado para retirar.') + '">' + esc(draft.address || '') + '</textarea>') + (summary.delivery ? fixedOrderLocationFields(draft) : '');
    return field('Forma de receber', select) + location + address + pickup;
  }
  function orderTotalMarkup(draft) {
    const summary = orderDeliverySummary(draft);
    const breakdown = draftOrderBreakdown();
    const freight = !summary.delivery ? 'R$ 0,00 (retirada)' : summary.free ? 'Grátis' : summary.zone ? money(summary.freight) : 'Selecione o local';
    return '<div class="calculation-row calculation-breakdown"><span>Valor dos geladinhos</span><b id="orderGrossPreview">' + money(breakdown.gross) + '</b><span>Descontos por sabor</span><b id="orderDiscountPreview">− ' + money(breakdown.discount) + '</b><span>Subtotal após descontos</span><b id="orderSubtotalPreview">' + money(summary.subtotal) + '</b><span>Frete</span><b id="orderFreightPreview">' + freight + '</b><strong>Total do pedido</strong><strong id="orderPreview">' + money(summary.total) + '</strong><small>O desconto reduz somente os sabores escolhidos; o frete é calculado sobre o subtotal após descontos. O pedido entra no faturamento e lucro somente quando for marcado como pago.</small></div>';
  }
  function updateOrderPreview() {
    const form = $('#orderForm') || $('#orderEditForm');
    if (!form) return;
    const summary = orderDeliverySummary(orderDraftFromForm(form));
    const breakdown = draftOrderBreakdown();
    const gross = $('#orderGrossPreview');
    const discount = $('#orderDiscountPreview');
    const subtotal = $('#orderSubtotalPreview');
    const freight = $('#orderFreightPreview');
    const total = $('#orderPreview');
    if (gross) gross.textContent = money(breakdown.gross);
    if (discount) discount.textContent = '− ' + money(breakdown.discount);
    document.querySelectorAll('[data-order-line-total]').forEach(node => {
      const line = state.orderLines[n(node.dataset.orderLineTotal)] || {};
      const scheduled = orderKindForScreen() === 'scheduled';
      const product = scheduled ? recipeById()[line.productId] : (ready()[line.productId] || recipeById()[line.productId]);
      const quantity = Math.max(0, n(line.quantity));
      const unitPrice = n(product?.saleUnitPrice);
      const value = round(quantity * Math.max(0, unitPrice - Math.min(unitPrice, Math.max(0, n(line.discountPerUnit)))));
      const totalNode = node.querySelector('b');
      if (totalNode) totalNode.textContent = money(value);
    });
    if (subtotal) subtotal.textContent = money(summary.subtotal);
    if (freight) freight.textContent = !summary.delivery ? 'R$ 0,00 (retirada)' : summary.free ? 'Grátis' : summary.zone ? money(summary.freight) : 'Selecione o local';
    if (total) total.textContent = money(summary.total);
  }
  function captureOrderLocation() {
    if (!navigator.geolocation) { toast('Este navegador não permite enviar a localização fixa. Preencha o endereço normalmente.'); return; }
    const form = $('#orderForm') || $('#orderEditForm');
    const button = document.querySelector('[data-action="capture-order-location"]');
    if (button) { button.disabled = true; button.textContent = 'Obtendo localização…'; }
    navigator.geolocation.getCurrentPosition(position => {
      state.orderDraft = { ...orderDraftFromForm(form), locationUrl: 'https://www.google.com/maps?q=' + position.coords.latitude.toFixed(6) + ',' + position.coords.longitude.toFixed(6) };
      toast('Localização fixa adicionada ao pedido.');
      render({ preserveScroll: true });
    }, () => {
      if (button?.isConnected) { button.disabled = false; button.textContent = 'Usar minha localização fixa'; }
      toast('Não foi possível obter a localização. Você pode continuar preenchendo o endereço.');
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  }
  function scheduledOrdersOn(date) {
    return data.orders
      .filter(order => !order.archived && order.source !== 'revenda' && order.orderKind === 'scheduled' && !['cancelled', 'expired'].includes(order.status) && String(order.scheduledFor || order.dueDate) === String(date))
      .sort((a, b) => String(a.customer || '').localeCompare(String(b.customer || ''), 'pt-BR'));
  }
  function calendarCursor() {
    const value = String(state.scheduleMonth || '');
    if (/^\d{4}-\d{2}$/.test(value)) {
      const [year, month] = value.split('-').map(Number);
      return new Date(year, month - 1, 1);
    }
    const [year,month] = today().split('-').map(Number);
    return new Date(year, month - 1, 1);
  }
  function calendarMonthKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }
  function calendarDayKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  function orderCalendarScreen() {
    const cursor = calendarCursor();
    const monthKey = calendarMonthKey(cursor);
    const selected = /^\d{4}-\d{2}-\d{2}$/.test(String(state.scheduleDay || '')) && String(state.scheduleDay).startsWith(monthKey)
      ? String(state.scheduleDay)
      : today().startsWith(monthKey) ? today() : monthKey + '-01';
    const startWeekday = (new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay() + 6) % 7;
    const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    const leading = Array.from({ length: startWeekday }, () => '<span class="schedule-calendar-empty" aria-hidden="true"></span>').join('');
    const cells = Array.from({ length: days }, (_, offset) => {
      const key = monthKey + '-' + String(offset + 1).padStart(2, '0');
      const orders = scheduledOrdersOn(key);
      const count = orders.length;
      const classes = ['schedule-day'];
      if (key === selected) classes.push('selected');
      if (key === today()) classes.push('today');
      if (count) classes.push('has-orders');
      return '<button type="button" class="' + classes.join(' ') + '" data-action="select-schedule-day" data-date="' + key + '"><b>' + (offset + 1) + '</b>' + (count ? '<span>' + count + (count === 1 ? ' encomenda' : ' encomendas') + '</span>' : '<small>—</small>') + '</button>';
    }).join('');
    const selectedOrders = scheduledOrdersOn(selected);
    const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(cursor);
    const selectedLabel = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }).format(new Date(selected + 'T12:00:00'));
    const list = selectedOrders.map(orderCard).join('') || empty('Nenhuma encomenda programada para este dia.');
    return '<section class="screen active">' + heading('Controle de pedidos', 'Programação de encomendas', 'Escolha um dia para ver os pedidos previstos. Toque no pedido para abrir os detalhes, produção e confirmação.') +
      '<section class="panel schedule-panel"><div class="schedule-toolbar"><button type="button" class="outline" data-action="shift-schedule-month" data-offset="-1" aria-label="Mês anterior">←</button><h2>' + esc(label.charAt(0).toUpperCase() + label.slice(1)) + '</h2><button type="button" class="outline" data-action="shift-schedule-month" data-offset="1" aria-label="Próximo mês">→</button></div><button type="button" class="text-button schedule-today" data-action="schedule-today">Ir para hoje</button><div class="schedule-weekdays"><span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span><span>Dom</span></div><div class="schedule-calendar">' + leading + cells + '</div></section>' +
      '<section class="schedule-day-orders"><div class="section-line"><div><h2>' + esc(selectedLabel.charAt(0).toUpperCase() + selectedLabel.slice(1)) + '</h2><p>' + (selectedOrders.length ? selectedOrders.length + (selectedOrders.length === 1 ? ' encomenda programada.' : ' encomendas programadas.') : 'Sem entregas ou retiradas programadas.') + '</p></div></div><div class="list">' + list + '</div></section></section>';
  }
  const unitsText = value => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(qty(value));
  function orderFlavorLines(order) {
    return (order.items || []).map(line => ({
      productId: String(line.productId || ''),
      name: String(line.productName || recipeById()[line.productId]?.name || 'Sabor não informado').trim(),
      quantity: Math.max(0, qty(line.quantity)),
      pending: ['cancelled', 'expired'].includes(order.status) ? 0 : linePendingQuantity(order, line)
    })).filter(line => line.quantity > 0);
  }
  function summarizeFlavors(lineGroups) {
    const flavors = new Map();
    for (const lines of lineGroups) for (const line of lines) {
      const key = line.productId ? 'id:' + line.productId : 'name:' + line.name.normalize('NFC').toLocaleLowerCase('pt-BR');
      const item = flavors.get(key) || { name: recipeById()[line.productId]?.name || line.name, quantity: 0, pending: 0 };
      item.quantity = qty(item.quantity + line.quantity);
      item.pending = qty(item.pending + line.pending);
      flavors.set(key, item);
    }
    return [...flavors.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  function historyOrders() {
    const tag = String(state.orderTagFilter || '');
    return data.orders.filter(order => !order.archived && order.source !== 'revenda' && (!tag || (order.tags || []).includes(tag))).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  function selectableOrder(order) {
    return !['cancelled','expired'].includes(order.status);
  }
  function selectedHistoryOrders() {
    const visible = historyOrders().filter(selectableOrder);
    const valid = new Set(visible.map(order => String(order.id)));
    for (const id of state.selectedOrderIds) if (!valid.has(id)) state.selectedOrderIds.delete(id);
    return visible.filter(order => state.selectedOrderIds.has(String(order.id)));
  }
  function selectedOrderSummaryScreen() {
    const orders = selectedHistoryOrders();
    const rows = summarizeFlavors(orders.map(orderFlavorLines));
    const total = qty(rows.reduce((sum, row) => sum + row.quantity, 0));
    const pending = qty(rows.reduce((sum, row) => sum + row.pending, 0));
    return '<section class="screen active">' + heading('Controle de pedidos', 'Resumo de produção', 'Quantidade total de cada sabor nos pedidos selecionados.') +
      (orders.length ? '<section class="panel production-selection-summary"><div class="production-summary-metrics"><div><span>Pedidos</span><strong>' + orders.length + '</strong></div><div><span>Geladinhos pedidos</span><strong>' + unitsText(total) + '</strong></div><div><span>A produzir</span><strong>' + unitsText(pending) + '</strong></div></div><p class="form-note">A coluna “A produzir” considera somente o saldo pendente, sem contar novamente o que já foi reservado.</p><table class="production-summary-table"><thead><tr><th scope="col">Sabor</th><th scope="col">Pedido</th><th scope="col">A produzir</th></tr></thead><tbody>' + rows.map(row => '<tr><th scope="row">' + esc(row.name) + '</th><td>' + unitsText(row.quantity) + '</td><td>' + unitsText(row.pending) + '</td></tr>').join('') + '</tbody><tfoot><tr><th scope="row">Total</th><td>' + unitsText(total) + '</td><td>' + unitsText(pending) + '</td></tr></tfoot></table></section><section class="panel"><h2>Pedidos selecionados</h2><ul class="compact-list">' + orders.map(order => '<li><b>' + esc(order.customer) + '</b><span>' + brDate(order.orderKind === 'scheduled' ? order.scheduledFor || order.dueDate : order.date) + ' · ' + unitsText(orderFlavorLines(order).reduce((sum, line) => sum + line.quantity, 0)) + ' un.</span></li>').join('') + '</ul></section>' : empty('Nenhum pedido selecionado. Volte à lista e marque os pedidos que deseja consolidar.')) +
      '<button type="button" class="outline full" data-route="orders:history">Voltar aos pedidos</button></section>';
  }
  function ordersScreen() {
    if (state.screen === 'orders-calendar') return orderCalendarScreen();
    if (state.screen === 'orders-summary') return selectedOrderSummaryScreen();
    if (state.screen === 'orders-history') {
      const tags = Array.from(new Set(data.orders.flatMap(order => Array.isArray(order.tags) ? order.tags : []))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const selectedTag = String(state.orderTagFilter || '');
      const orders = historyOrders();
      const selected = selectedHistoryOrders();
      const cards = orders.map(order => state.orderSelectionMode && selectableOrder(order) ?
        '<div class="order-select-card"><label class="order-select-check"><input type="checkbox" data-select-order="' + esc(order.id) + '"' + (state.selectedOrderIds.has(String(order.id)) ? ' checked' : '') + ' aria-label="Selecionar pedido de ' + esc(order.customer) + '"><span class="sr-only">Selecionar pedido</span></label>' + orderCard(order) + '</div>' : orderCard(order)).join('') || empty(selectedTag ? 'Nenhum pedido encontrado com esta tag.' : 'Nenhum pedido criado ainda.');
      const tools = '<div class="order-history-actions"><button type="button" class="outline" data-action="toggle-order-selection" aria-pressed="' + state.orderSelectionMode + '">' + (state.orderSelectionMode ? 'Sair da seleção' : 'Selecionar pedidos') + '</button><button type="button" class="primary" data-action="new-order-from-history"><span aria-hidden="true">+</span> Novo pedido</button></div>';
      const selection = state.orderSelectionMode ? '<section class="panel order-selection-toolbar"><div class="order-selection-controls"><span aria-live="polite"><b>' + selected.length + '</b> selecionado(s)</span><button type="button" class="text-button" data-action="select-visible-orders">' + (selected.length && selected.length === orders.filter(selectableOrder).length ? 'Desmarcar todos' : 'Selecionar todos') + '</button></div><button type="button" class="primary full" data-action="view-order-summary"' + (selected.length ? '' : ' disabled') + '>Visualizar produção</button></section>' : '';
      return '<section class="screen active">' + heading('Controle de pedidos', 'Pedidos realizados', 'Acompanhe encomendas, produção, reservas, pagamento e separação. Use tags para separar regiões, rotas ou prioridades.') + tools + '<section class="panel compact-filter"><label>Filtrar por tag<select data-order-tag-filter><option value="">Todas as tags</option>' + tags.map(tag => '<option value="' + esc(tag) + '"' + (tag === selectedTag ? ' selected' : '') + '>' + esc(tag) + '</option>').join('') + '</select></label></section>' + selection + '<div class="list">' + cards + '</div></section>';
    }
    const draft = { customer: '', phone: '', tags: '', payment: 'Pix', date: today(), dueDate: today(), orderKind: 'ready', scheduledFor: scheduledMinDate(), deliveryMode: defaultOrderDeliveryMode(), zoneId: '', address: '', ...(state.orderDraft || {}) };
    const tagOptions = (data.orderTags || []).filter(tag => tag.active !== false).map(tag => '<option value="' + esc(tag.name) + '"></option>').join('');
    const scheduled = draft.orderKind === 'scheduled';
    const dateField = scheduled
      ? field('Data desejada para a encomenda', '<input name="scheduledFor" required type="date" min="' + scheduledMinDate() + '" value="' + esc(draft.scheduledFor || scheduledMinDate()) + '">', 'A data precisa ter pelo menos ' + scheduledLeadDays() + ' dias para o preparo.')
      : field('Vencimento / data esperada', '<input name="dueDate" type="date" value="' + esc(draft.dueDate || today()) + '">', 'É a data usada para avisar que o pedido ainda não foi pago.');
    const itemText = (scheduled ? 'Todos os sabores cadastrados podem ser encomendados, mesmo sem estoque ou ocultos do cardápio. Ao salvar, o app separa o que já está pronto e programa somente o restante.' : 'Todos os sabores ativos do cardápio aparecem organizados por categoria. Os esgotados ficam visíveis, mas não podem ser selecionados.') + ' Se conceder desconto, informe em “Desc./un.” somente na linha daquele sabor.';
    return '<section class="screen active">' + heading('Controle de pedidos', 'Novo pedido', 'Registre uma venda feita por telefone, WhatsApp ou presencialmente — inclusive encomendas de clientes que não usam o link.') + '<form id="orderForm" class="panel form-panel"><input type="hidden" name="orderKind" value="' + (scheduled ? 'scheduled' : 'ready') + '"><h2>Dados do cliente</h2><div class="form-grid two">' +
      field('Nome do cliente', '<input name="customer" required value="' + esc(draft.customer) + '" placeholder="Ex.: Maria">') +
      field('WhatsApp', '<input name="phone" inputmode="tel" value="' + esc(draft.phone) + '" placeholder="Ex.: 11999999999">') +
      field('Tags do pedido', '<input name="tags" list="orderTagSuggestions" value="' + esc(draft.tags || '') + '" placeholder="Ex.: Jundiaí, rota sexta"><datalist id="orderTagSuggestions">' + tagOptions + '</datalist>', 'Cadastre as opções em Cadastros › Tags de pedidos. Separe mais de uma por vírgula.') +
      '</div>' + orderTypeChooser(draft) + '<div class="section-line"><div><h3>Itens do pedido</h3><p>' + itemText + '</p></div></div><div class="line-list">' + orderLinesMarkup() + '</div><button type="button" class="outline full" data-action="add-order-line">+ Adicionar outro geladinho</button><div class="form-grid two">' +
      field('Forma de pagamento', '<select name="payment">' + METHODS.map(method => '<option' + (draft.payment === method ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      dateField +
      field('Data do pedido', '<input name="date" type="date" value="' + esc(draft.date) + '">') +
      '</div><section class="order-fulfillment"><h3>Entrega ou retirada</h3>' + orderFulfillmentFields(draft) + '</section>' + orderTotalMarkup(draft) + '<button class="primary full">' + (scheduled ? 'Programar encomenda' : 'Confirmar pedido e reservar estoque') + '</button></form></section>';
  }
  function orderEditScreen() {
    const order = data.orders.find(item => String(item.id) === String(state.editOrder));
    if (!order) return '<section class="screen active">' + empty('Pedido não encontrado.') + '</section>';
    if (orderHistoryLocked(order)) return '<section class="screen active">' + empty('Pedido encerrado. Para atender novamente, cadastre um novo pedido.') + '<button class="outline" type="button" data-route="orders:history">Voltar aos pedidos</button></section>';
    const matchingZone = deliveryZones(data.settings.deliveryZones).find(zone => zone.name === String(order.deliveryZone || ''));
    const draft = { customer: order.customer, phone: order.phone || '', tags: (order.tags || []).join(', '), payment: order.paymentMethod, date: order.date, dueDate: order.dueDate, orderKind: order.orderKind, scheduledFor: order.scheduledFor || order.dueDate, deliveryMode: order.deliveryMode || order.mode || defaultOrderDeliveryMode(), zoneId: order.zoneId || matchingZone?.id || '', address: order.address || '', ...(state.orderDraft || {}) };
    const scheduled = order.orderKind === 'scheduled';
    const tagOptions = (data.orderTags || []).filter(tag => tag.active !== false).map(tag => '<option value="' + esc(tag.name) + '"></option>').join('');
    const dateField = scheduled
      ? field('Data programada', '<input name="scheduledFor" required type="date" value="' + esc(draft.scheduledFor || order.scheduledFor || order.dueDate) + '">', 'Ao mudar a data, o sistema aplica o prazo mínimo atual e verifica a capacidade do dia.')
      : field('Vencimento', '<input name="dueDate" type="date" value="' + esc(draft.dueDate || order.dueDate) + '">');
    return '<section class="screen active">' + heading('Controle de pedidos', 'Editar pedido', scheduled ? 'Ao salvar, o app devolve a reserva anterior, recalcula a divisão por sabor e volta a separar automaticamente o que já estiver pronto.' : 'As quantidades, o total, custo e reserva do estoque são recalculados ao salvar.') + '<form id="orderEditForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(order.id) + '"><input type="hidden" name="orderKind" value="' + esc(order.orderKind) + '">' + orderTypeChooser(draft, true) + '<div class="form-grid two">' +
      field('Nome do cliente', '<input name="customer" required value="' + esc(draft.customer) + '">') +
      field('WhatsApp', '<input name="phone" inputmode="tel" value="' + esc(draft.phone) + '">') +
      field('Tags do pedido', '<input name="tags" list="orderTagSuggestions" value="' + esc(draft.tags || '') + '" placeholder="Ex.: Jundiaí, rota sexta"><datalist id="orderTagSuggestions">' + tagOptions + '</datalist>', 'Cadastre as opções em Cadastros › Tags de pedidos.') +
      field('Forma de pagamento', '<select name="payment">' + METHODS.map(method => '<option' + (draft.payment === method ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      dateField +
      field('Data do pedido', '<input name="date" type="date" value="' + esc(draft.date) + '">') +
      '</div><div class="section-line"><div><h3>Itens</h3><p>' + (scheduled ? 'Você pode incluir qualquer sabor cadastrado, mesmo sem estoque. Os que já estiverem prontos serão separados ao salvar; os demais ficam pendentes de produção.' : 'A situação do pedido continua paga, aguardando aprovação ou aguardando pagamento, conforme a situação original.') + '</p></div></div><div class="line-list">' + orderLinesMarkup() + '</div><button type="button" class="outline full" data-action="add-order-line">+ Adicionar outro geladinho</button><section class="order-fulfillment"><h3>Entrega ou retirada</h3>' + orderFulfillmentFields(draft) + '</section>' + orderTotalMarkup(draft) + '<div class="button-row"><button class="primary">Salvar alterações</button><button class="outline" type="button" data-route="orders:history">Cancelar</button></div></form></section>';
  }
  // Revenda começa com o modelo mais simples e seguro: a revendedora compra
  // o lote, o estoque sai na hora e o valor entra em contas a receber. A
  // consignação pode ser construída depois sem misturar dinheiro e estoque.
  const resellerById = () => byId(data.resellers || []);
  const activeResellers = () => (data.resellers || []).filter(item => item.active !== false);
  const resaleOrders = () => data.orders.filter(order => order.source === 'revenda' && !order.archived);
  function resaleDraftFromForm(form = $('#resaleForm')) {
    const f = form?.elements;
    return {
      resellerId: f?.resellerId?.value || state.resaleDraft?.resellerId || '',
      payment: f?.payment?.value || state.resaleDraft?.payment || 'Pix',
      date: f?.date?.value || state.resaleDraft?.date || today(),
      dueDate: f?.dueDate?.value || state.resaleDraft?.dueDate || today(),
      paidNow: f?.paidNow?.checked || false,
      note: f?.note?.value || state.resaleDraft?.note || ''
    };
  }
  function suggestedResalePrice(productId) {
    const recipe = recipeById()[productId];
    return recipe?.resaleEnabled === true ? n(recipe.resaleUnitPrice) : 0;
  }
  function resaleLines() {
    const grouped = {};
    state.resaleLines.forEach(line => {
      if (!line.productId || !(n(line.quantity) > 0)) return;
      const key = String(line.productId);
      const unitPrice = n(line.saleUnitPrice);
      if (!grouped[key]) grouped[key] = { productId: key, quantity: 0, saleUnitPrice: unitPrice };
      grouped[key].quantity = qty(grouped[key].quantity + n(line.quantity));
      if (unitPrice > 0) grouped[key].saleUnitPrice = unitPrice;
    });
    return Object.values(grouped).map(line => {
      const product = ready()[line.productId];
      const recipe = recipeById()[line.productId];
      const price = suggestedResalePrice(line.productId);
      return { ...line, productName: product?.name || recipe?.name || 'Geladinho', saleUnitPrice: price, unitCost: n(product?.unitCost), available: n(product?.quantity), resaleEnabled: recipe?.resaleEnabled === true };
    });
  }
  function resaleSummary() {
    const lines = resaleLines();
    const subtotal = round(lines.reduce((sum, line) => sum + n(line.quantity) * n(line.saleUnitPrice), 0));
    const cost = round(lines.reduce((sum, line) => sum + n(line.quantity) * n(line.unitCost), 0));
    const shortages = lines.filter(line => n(line.quantity) > n(line.available));
    return { lines, subtotal, cost, profit: round(subtotal - cost), shortages };
  }
  function resaleProductOptions(selected) {
    const entries = data.recipes.filter(recipe => recipe.resaleEnabled === true).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return '<option value="">Selecione um sabor</option>' + entries.map(recipe => {
      const product = ready()[recipe.id];
      const available = n(product?.quantity);
      return '<option value="' + esc(recipe.id) + '"' + (String(recipe.id) === String(selected) ? ' selected' : '') + '>' + esc(recipe.name + ' · ' + qtyText(available) + ' un. em estoque · revenda ' + money(recipe.resaleUnitPrice)) + '</option>';
    }).join('');
  }
  function resaleLineMarkup() {
    return state.resaleLines.map((line, index) => '<div class="resale-line"><select data-resale-product="' + index + '">' + resaleProductOptions(line.productId) + '</select><input data-resale-quantity="' + index + '" inputmode="decimal" value="' + esc(line.quantity) + '" aria-label="Quantidade" placeholder="Quantidade"><input class="resale-price-fixed" readonly value="' + esc(String(suggestedResalePrice(line.productId) || '').replace('.', ',')) + '" aria-label="Preço fixo por unidade" placeholder="Preço fixo"><button class="line-remove" type="button" data-action="remove-resale-line" data-index="' + index + '" aria-label="Remover sabor">×</button></div>').join('');
  }
  function resalePreview() {
    const summary = resaleSummary();
    const shortage = summary.shortages.length ? '<p id="resaleStockWarning" class="form-note"><b>Estoque insuficiente:</b> ' + summary.shortages.map(line => esc(line.productName + ' (tem ' + qtyText(line.available) + ', pedido ' + qtyText(line.quantity) + ')')).join('; ') + '.</p>' : '<p id="resaleStockWarning" class="form-note">Ao salvar, o lote será separado do estoque produzido e ficará registrado em Contas a receber até o pagamento.</p>';
    return '<section class="calculation-row calculation-breakdown"><span>Total da revenda</span><b id="resaleTotalPreview">' + money(summary.subtotal) + '</b><span>Custo do estoque separado</span><b id="resaleCostPreview">' + money(summary.cost) + '</b><strong>Lucro bruto previsto</strong><strong id="resaleProfitPreview">' + money(summary.profit) + '</strong></section>' + shortage;
  }
  function updateResalePreview() {
    const summary = resaleSummary();
    const set = (id, value) => { const element = $('#' + id); if (element) element.textContent = value; };
    set('resaleTotalPreview', money(summary.subtotal));
    set('resaleCostPreview', money(summary.cost));
    set('resaleProfitPreview', money(summary.profit));
    const warning = $('#resaleStockWarning');
    if (warning) warning.innerHTML = summary.shortages.length ? '<b>Estoque insuficiente:</b> ' + summary.shortages.map(line => esc(line.productName + ' (tem ' + qtyText(line.available) + ', pedido ' + qtyText(line.quantity) + ')')).join('; ') + '.' : 'Ao salvar, o lote será separado do estoque produzido e ficará registrado em Contas a receber até o pagamento.';
  }
  function resaleOrderCard(order) {
    const reseller = resellerById()[order.resellerId];
    const lines = (order.items || []).map(line => '<li>' + qtyText(line.quantity) + ' × ' + esc(line.productName) + ' — ' + money(line.total) + '</li>').join('');
    const locked = ['cancelled', 'expired'].includes(order.status);
    let actions = '';
    // A confirmação pode ser reenviada enquanto a venda estiver ativa. Isso
    // ajuda a revendedora a conferir o lote e o total antes mesmo do pagamento.
    if (!locked) actions += '<button class="secondary resale-confirmation" data-action="send-resale-confirmation" data-id="' + esc(order.id) + '">' + appIcon('message') + '<span>Enviar confirmação</span></button>';
    if (order.status === 'confirmed') actions += '<button class="primary" data-action="mark-paid" data-id="' + esc(order.id) + '">Marcar como recebido</button>';
    if (!locked) actions += '<button class="outline" data-action="cancel-order" data-id="' + esc(order.id) + '">Cancelar e devolver estoque</button>';
    actions += '<button class="outline danger-button" data-action="delete-order" data-id="' + esc(order.id) + '">Arquivar</button>';
    return detail(order.customer, brDate(order.date) + ' · vence ' + brDate(order.dueDate) + ' · ' + esc(order.paymentMethod), money(order.total), orderStatus(order), '<dl><dt>Revendedora</dt><dd>' + esc(reseller?.name || order.customer) + '</dd><dt>WhatsApp</dt><dd>' + esc(order.phone || reseller?.phone || 'não informado') + '</dd><dt>Prazo combinado</dt><dd>' + esc(reseller?.paymentTerms || 'não informado') + '</dd><dt>Custo separado</dt><dd>' + money(order.cost) + '</dd><dt>Lucro da revenda</dt><dd>' + money(order.profit) + '</dd></dl><h4>Itens</h4><ul>' + lines + '</ul><div class="details-actions">' + actions + '</div>');
  }
  function resellerFormScreen() {
    const editing = state.editReseller ? resellerById()[state.editReseller] : null;
    const base = editing || { name: '', phone: '', city: '', paymentTerms: '', notes: '', active: true };
    return '<section class="screen active">' + heading('Revendas', editing ? 'Editar revendedora' : 'Cadastrar revendedora', 'Registre quem compra para revender. Cada venda sai do estoque e fica em contas a receber até você marcar o pagamento.') + '<form id="resellerForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(editing?.id || '') + '"><div class="form-grid two">' +
      field('Nome', '<input name="name" required value="' + esc(base.name) + '" placeholder="Ex.: Ana Silva">') +
      field('WhatsApp', '<input name="phone" inputmode="tel" value="' + esc(base.phone) + '" placeholder="Ex.: 11999999999">') +
      field('Cidade ou bairro', '<input name="city" value="' + esc(base.city) + '" placeholder="Ex.: Centro">') +
      field('Prazo de pagamento', '<input name="paymentTerms" value="' + esc(base.paymentTerms) + '" placeholder="Ex.: semanal, 7 dias">') +
      '</div><label class="form-field"><span>Observações</span><textarea name="notes" rows="3" placeholder="Ex.: retira toda sexta-feira.">' + esc(base.notes) + '</textarea></label><label class="catalog-switch"><input name="active" type="checkbox"' + (base.active !== false ? ' checked' : '') + '> Cadastro ativo</label><div class="button-row"><button class="primary">Salvar revendedora</button><button class="outline" type="button" data-route="resale:people">Cancelar</button></div></form></section>';
  }
  function resaleScreen() {
    if (state.screen === 'resale-people-edit') return resellerFormScreen();
    if (state.screen === 'resale-people') {
      const cards = (data.resellers || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(reseller => {
        const sales = resaleOrders().filter(order => String(order.resellerId) === String(reseller.id));
        const outstanding = sales.filter(order => order.status === 'confirmed').reduce((sum, order) => sum + n(order.total), 0);
        const body = '<dl><dt>WhatsApp</dt><dd>' + esc(reseller.phone || 'não informado') + '</dd><dt>Região</dt><dd>' + esc(reseller.city || 'não informada') + '</dd><dt>Prazo</dt><dd>' + esc(reseller.paymentTerms || 'a combinar') + '</dd><dt>A receber</dt><dd>' + money(outstanding) + '</dd></dl><p class="form-note">Os valores de revenda são definidos em cada sabor, no Cardápio / sabores.</p><div class="details-actions"><button class="outline" data-action="edit-reseller" data-id="' + esc(reseller.id) + '">Editar</button><button class="outline danger-button" data-action="delete-reseller" data-id="' + esc(reseller.id) + '">' + (sales.length ? 'Desativar' : 'Excluir') + '</button></div>';
        return detail(reseller.name, (reseller.active === false ? 'Cadastro desativado' : 'Cadastro ativo') + ' · ' + sales.length + ' venda(s)', '', reseller.active === false ? 'inativo' : 'ativo', body);
      }).join('') || empty('Cadastre a primeira revendedora para iniciar vendas por lote.');
      return '<section class="screen active">' + heading('Revendas', 'Cadastro de revendedoras', 'Mantenha contatos e prazo combinado. O valor de revenda é definido em cada sabor.') + '<div class="isolated-actions"><button class="primary" data-action="new-reseller">Cadastrar revendedora</button><button class="secondary" data-route="resale:new">Nova venda</button></div><div class="list">' + cards + '</div></section>';
    }
    if (state.screen === 'resale-history') {
      const cards = resaleOrders().slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(resaleOrderCard).join('') || empty('Nenhuma venda para revenda registrada ainda.');
      return '<section class="screen active">' + heading('Revendas', 'Vendas para revenda', 'Abra uma venda para conferir o lote, enviar a confirmação com valores e acompanhar o recebimento.') + '<div class="isolated-actions"><button class="primary" data-route="resale:new">Nova venda para revenda</button></div><div class="list">' + cards + '</div></section>';
    }
    if (state.screen === 'resale-new') {
      const draft = { resellerId: '', payment: 'Pix', date: today(), dueDate: today(), paidNow: false, note: '', ...(state.resaleDraft || {}) };
      const resellerOptions = '<option value="">Selecione a revendedora</option>' + activeResellers().map(item => '<option value="' + esc(item.id) + '"' + (String(item.id) === String(draft.resellerId) ? ' selected' : '') + '>' + esc(item.name + (item.city ? ' · ' + item.city : '')) + '</option>').join('');
      const resaleReady = data.recipes.some(recipe => recipe.resaleEnabled === true && n(recipe.resaleUnitPrice) > 0);
      return '<section class="screen active">' + heading('Revendas', 'Nova venda para revenda', 'Todos os sabores liberados para revenda aparecem abaixo, mesmo sem estoque. O app só confirma a saída quando houver quantidade pronta suficiente.') + (!resaleReady ? '<section class="panel caution"><b>Nenhum sabor está liberado para revenda.</b><p>Em Cadastros › Cardápio / sabores, abra o sabor, marque “Disponível para revenda” e informe seu valor fixo por unidade.</p></section>' : '') + (activeResellers().length ? '<form id="resaleForm" class="panel form-panel"><div class="form-grid two">' + field('Revendedora', '<select name="resellerId" required>' + resellerOptions + '</select>') + field('Forma de recebimento', '<select name="payment">' + METHODS.map(method => '<option' + (method === draft.payment ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') + field('Data da venda', '<input name="date" type="date" value="' + esc(draft.date) + '">') + field('Vencimento combinado', '<input name="dueDate" type="date" value="' + esc(draft.dueDate) + '">') + '</div><label class="catalog-switch"><input name="paidNow" type="checkbox"' + (draft.paidNow ? ' checked' : '') + '> Já recebi este valor</label><div class="section-line"><div><h3>Lote separado</h3><p>Selecione qualquer sabor liberado. A quantidade em estoque aparece ao lado e o sistema avisa antes de confirmar se faltar produto.</p></div></div><div class="resale-table-title"><span>Sabor</span><span>Quantidade</span><span>Preço fixo</span><span></span></div><div class="resale-lines">' + resaleLineMarkup() + '</div><button type="button" class="outline full" data-action="add-resale-line">+ Adicionar outro sabor</button><label class="form-field"><span>Observação</span><textarea name="note" rows="2" placeholder="Ex.: lote entregue em 24/09.">' + esc(draft.note) + '</textarea></label>' + resalePreview() + '<button class="primary full"' + (resaleReady ? '' : ' disabled') + '>Confirmar venda e separar lote</button></form>' : '<section class="panel"><p>Antes da primeira venda, cadastre a revendedora para manter o controle correto de prazo, contato e contas a receber.</p><button class="primary full" data-action="new-reseller">Cadastrar revendedora</button></section>') + '</section>';
    }
    const sales = resaleOrders();
    const open = sales.filter(order => order.status === 'confirmed').reduce((sum, order) => sum + n(order.total), 0);
    const paid = sales.filter(order => order.status === 'paid').reduce((sum, order) => sum + n(order.total), 0);
    const profit = sales.filter(order => order.status === 'paid').reduce((sum, order) => sum + n(order.profit), 0);
    return '<section class="screen active">' + heading('Revendas', 'Visão das revendas', 'Acompanhe lotes vendidos para revender, valores a receber e o lucro efetivamente recebido.') + '<div class="dashboard-grid">' + metric('Revendedoras ativas', 'resalePeople', 'Cadastros ativos', 'resale:people', true) + metric('Lotes a receber', 'resaleReceivable', 'Vendas ainda não recebidas', 'finance:receivable') + metric('Recebido em revendas', 'resalePaid', 'Vendas já marcadas como pagas', 'resale:history') + metric('Lucro recebido', 'resaleProfit', 'Após custo e taxas', 'resale:history') + '</div><section class="panel"><h2>Como funciona</h2><p>Esta primeira etapa é compra direta: o estoque reduz no momento da venda, a revendedora fica com um valor a pagar e você marca “recebido” quando o pagamento entrar. Consignação ficará separada para não confundir dinheiro, retorno e estoque.</p><div class="button-row"><button class="primary" data-route="resale:new">Nova venda para revenda</button><button class="outline" data-route="resale:people">Gerenciar revendedoras</button></div></section></section>';
  }
  function stockScreen() {
    if (state.screen === 'stock-purchase') return purchaseScreen();
    if (state.screen === 'stock-ready') return readyScreen();
    const category = state.screen === 'stock-supply' ? 'supply' : 'ingredient';
    const label = category === 'supply' ? 'Estoque de insumos' : 'Estoque de ingredientes';
    const cards = activeSupplies().filter(item => item.category === category).sort((a, b) => a.name.localeCompare(b.name)).map(item => {
      const moves = item.movements.slice(-8).reverse().map(move => '<li>' + brDate(move.date) + ' · ' + esc(move.kind) + ' · ' + (n(move.quantity) >= 0 ? '+' : '') + qtyText(move.quantity) + ' ' + esc(item.unit) + (move.reason ? ' · ' + esc(move.reason) : '') + '</li>').join('') || '<li>Sem movimentações.</li>';
      const prices = purchaseStats(item);
      const priceSummary = prices.priced.length ? '<dt>Menor preço pago</dt><dd>' + money(prices.lowestEntry.unitPrice) + ' / ' + esc(item.unit) + '</dd><dt>Média das compras</dt><dd>' + money(prices.weightedAverage) + ' / ' + esc(item.unit) + '</dd>' : '<dt>Histórico de preços</dt><dd>Sem compras registradas</dd>';
      const lots = prices.history.slice(0, 5).map(entry => '<li><b>' + esc(entry.lotCode || 'Lote não informado') + '</b><span>' + brDate(entry.date) + ' · validade: ' + esc(expiryText(entry)) + ' · ' + qtyText(entry.quantity) + ' ' + esc(item.unit) + '</span></li>').join('') || '<li>As próximas compras aparecerão aqui com lote e validade.</li>';
      const latestLot = prices.latest?.lotCode ? '<dt>Último lote</dt><dd>' + esc(prices.latest.lotCode) + '</dd><dt>Validade do último lote</dt><dd>' + esc(expiryText(prices.latest)) + '</dd>' : '';
      return detail(item.name, 'Quantidade: ' + qtyText(item.quantity) + ' ' + esc(item.unit) + ' · mínimo: ' + qtyText(item.minimumStock), money(item.averageUnitCost) + '/' + esc(item.unit), n(item.minimumStock) > 0 && n(item.quantity) <= n(item.minimumStock) ? 'mínimo' : 'em estoque', '<dl><dt>Quantidade atual</dt><dd>' + qtyText(item.quantity) + ' ' + esc(item.unit) + '</dd><dt>Custo médio do estoque</dt><dd>' + money(item.averageUnitCost) + ' / ' + esc(item.unit) + '</dd><dt>Valor em estoque</dt><dd>' + money(n(item.quantity) * n(item.averageUnitCost)) + '</dd><dt>Última compra</dt><dd>' + brDate(item.lastPurchaseAt) + '</dd><dt>Fornecedor</dt><dd>' + esc(item.lastSupplierName || '—') + '</dd>' + latestLot + priceSummary + '</dl><h4>Compras, lotes e validade</h4><ul class="lot-history">' + lots + '</ul><h4>Movimentações recentes</h4><ul>' + moves + '</ul><div class="details-actions"><button class="secondary" data-action="inspect-price" data-id="' + esc(item.id) + '">Consultar preços</button><button class="outline" data-action="edit-supply" data-id="' + esc(item.id) + '">Editar</button><button class="outline danger-button" data-action="delete-supply" data-id="' + esc(item.id) + '">Excluir</button></div>');
    }).join('') || empty('Nenhum item cadastrado.');
    const archived = data.supplies.filter(item => item.category === category && item.active === false).map(item => '<li><b>' + esc(item.name) + '</b><span>Histórico preservado</span><button class="outline" data-action="restore-supply" data-id="' + esc(item.id) + '">Reativar</button></li>').join('');
    return '<section class="screen active">' + heading('Controle de estoque', label, 'Toque em um item para conferir movimentações ou editar todas as informações.') + '<div class="isolated-actions"><button class="primary" data-route="stock:purchase">Cadastrar nova compra</button></div><div class="list">' + cards + '</div>' + (archived ? '<details class="panel archived-list"><summary>Itens arquivados</summary><ul>' + archived + '</ul></details>' : '') + '</section>';
  }
  function purchaseScreen() {
    const draft = {
      supplyId: '', newName: '', category: 'ingredient', unit: 'un.', minimumStock: '', supplierId: '',
      quantity: '', total: '', payment: 'Pix', date: today(), expiryDate: '', expiryNotApplicable: false,
      ...(state.purchaseDraft || {})
    };
    const selectedItem = draft.supplyId ? supplies()[draft.supplyId] : null;
    const lotNumber = nextPurchaseLot(selectedItem?.id);
    const expiryDisabled = draft.expiryNotApplicable ? ' disabled' : '';
    const selectedHelp = selectedItem
      ? '<section class="form-note lot-note"><b>Comprando novamente:</b> este lançamento será registrado como <b>Lote ' + lotNumber + '</b> de ' + esc(selectedItem.name) + '.</section>'
      : '<section class="form-note lot-note"><b>Novo item:</b> ao salvar, esta primeira compra receberá automaticamente o <b>Lote 1</b>.</section>';
    return '<section class="screen active">' + heading('Controle de estoque', 'Cadastrar compra', 'Registre a entrada uma vez. O custo médio e o financeiro são atualizados automaticamente.') + '<form id="purchaseForm" class="panel form-panel"><div class="form-grid two">' +
      field('Item já cadastrado', '<select name="supplyId">' + options(activeSupplies().slice().sort((a, b) => a.name.localeCompare(b.name)), draft.supplyId, item => item.name + ' (' + qtyText(item.quantity) + ' ' + item.unit + ')') + '</select>', 'Selecione aqui quando estiver comprando novamente algo que já existe.') +
      field('Ou nome do novo item', '<input name="newName" value="' + esc(draft.newName) + '" placeholder="Ex.: Leite integral">', 'Preencha somente se este item ainda não foi cadastrado.') +
      field('Tipo do novo item', '<select name="category"><option value="ingredient"' + (draft.category === 'ingredient' ? ' selected' : '') + '>Ingrediente</option><option value="supply"' + (draft.category === 'supply' ? ' selected' : '') + '>Insumo / embalagem</option></select>') +
      field('Unidade de medida', '<select name="unit">' + ['un.', 'pacote', 'L', 'ml', 'kg', 'g', 'rolo', 'caixa'].map(unit => '<option' + (draft.unit === unit ? ' selected' : '') + '>' + unit + '</option>').join('') + '</select>') +
      field('Estoque mínimo', '<input name="minimumStock" inputmode="decimal" value="' + esc(draft.minimumStock) + '" placeholder="Ex.: 5">', 'Quando a quantidade chegar a este número, o sino mostrará um aviso.') +
      field('Fornecedor', '<select name="supplierId">' + options(data.suppliers, draft.supplierId) + '</select>') +
      field('Lote interno', '<div class="readonly-field"><b>Lote ' + lotNumber + '</b><small>Gerado automaticamente para este item. A próxima compra receberá o número seguinte.</small></div>', 'Ajuda a localizar uma compra específica, como “Lote 2” do leite condensado.') +
      field('Validade', '<input name="expiryDate" type="date" value="' + esc(draft.expiryDate) + '"' + expiryDisabled + '>', 'Obrigatória para itens com validade. Marque N/A quando o item não tiver prazo de validade.') +
      field('Quantidade comprada', '<input name="quantity" required inputmode="decimal" value="' + esc(draft.quantity) + '" placeholder="Ex.: 2">') +
      field('Total pago (R$)', '<input name="total" required inputmode="decimal" value="' + esc(draft.total) + '" placeholder="Ex.: 5,98">', 'É o total da compra, não o preço de cada unidade.') +
      field('Pago com', '<select name="payment">' + METHODS.map(method => '<option' + (draft.payment === method ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      field('Data da compra', '<input name="date" type="date" value="' + esc(draft.date) + '">') +
      '</div><label class="catalog-switch expiry-switch"><input name="expiryNotApplicable" type="checkbox"' + (draft.expiryNotApplicable ? ' checked' : '') + '> Validade N/A (não se aplica a este item)</label>' + selectedHelp + '<button class="primary full">Lançar compra no estoque</button></form><p class="form-note">Não encontrou o fornecedor? Cadastre-o em Cadastros › Fornecedores.</p></section>';
  }
  function readyScreen() {
    const cards = data.readyStock.slice().sort((a, b) => a.name.localeCompare(b.name)).map(item => {
      const recipe = recipeById()[item.recipeId];
      const recipeLines = recipe ? recipe.items.map(line => '<li>' + esc(supplies()[line.supplyId]?.name || 'Item removido') + ': ' + round(line.quantity) + ' ' + esc(line.unit) + '</li>').join('') : '<li>Receita não localizada.</li>';
      const movements = item.movements.slice(-8).reverse().map(move => '<li>' + brDate(move.date) + ' · ' + esc(move.kind) + ' · ' + (n(move.quantity) >= 0 ? '+' : '') + round(move.quantity) + ' un.</li>').join('') || '<li>Sem movimentações.</li>';
      return detail(item.name, 'Quantidade: ' + round(item.quantity) + ' un. · mínimo: ' + round(item.minimumStock), money(item.saleUnitPrice), n(item.minimumStock) > 0 && n(item.quantity) <= n(item.minimumStock) ? 'mínimo' : 'pronto', '<dl><dt>Custo por unidade</dt><dd>' + money(item.unitCost) + '</dd><dt>Preço de venda</dt><dd>' + money(item.saleUnitPrice) + '</dd><dt>Valor em estoque</dt><dd>' + money(n(item.quantity) * n(item.unitCost)) + '</dd></dl><h4>Receita</h4><ul>' + recipeLines + '</ul><h4>Movimentações recentes</h4><ul>' + movements + '</ul><div class="details-actions"><button class="outline" data-action="edit-ready" data-id="' + esc(item.recipeId) + '">Editar</button><button class="outline danger-button" data-action="delete-ready" data-id="' + esc(item.recipeId) + '">Excluir cadastro vazio</button></div>');
    }).join('') || empty('Ainda não há geladinhos prontos.');
    return '<section class="screen active">' + heading('Controle de estoque', 'Estoque produzido', 'Veja o que está pronto para vender. Produza lotes ou corrija uma contagem.') + '<div class="isolated-actions"><button class="primary" data-route="production">Produzir lote</button><button class="secondary" data-action="new-ready">Adicionar contagem inicial</button></div><div class="list">' + cards + '</div></section>';
  }
  function manualReadyScreen() {
    return '<section class="screen active">' + heading('Estoque produzido', 'Adicionar contagem inicial', 'Use para registrar uma contagem inicial ou correção. Para fabricar, use Produzir lote.') + '<form id="manualReadyForm" class="panel form-panel"><div class="form-grid two">' +
      field('Receita / sabor', '<select name="recipeId">' + options(data.recipes, '') + '</select>') +
      field('Quantidade pronta', '<input name="quantity" required inputmode="decimal">') +
      field('Custo por unidade (R$)', '<input name="unitCost" inputmode="decimal" placeholder="Usa o custo da receita se vazio">', 'Preencha somente se quiser corrigir o custo calculado pela receita.') +
      field('Estoque mínimo', '<input name="minimumStock" inputmode="decimal" placeholder="Ex.: 10">') +
      field('Data', '<input name="date" type="date" value="' + today() + '">') +
      '</div><div class="button-row"><button class="primary">Salvar estoque produzido</button><button class="outline" type="button" data-route="stock:ready">Cancelar</button></div></form></section>';
  }
  function supplyEditScreen() {
    const item = supplies()[state.editSupply];
    if (!item) return '<section class="screen active">' + empty('Item não encontrado.') + '</section>';
    const latestPurchase = purchaseStats(item).latest;
    const traceability = latestPurchase
      ? '<div class="readonly-field"><b>' + esc(latestPurchase.lotCode || 'Lote não informado') + '</b><small>Validade: ' + esc(expiryText(latestPurchase)) + ' · compra em ' + brDate(latestPurchase.date) + '</small></div>'
      : '<div class="readonly-field"><b>Sem lote ainda</b><small>O lote será criado automaticamente na primeira compra registrada.</small></div>';
    return '<section class="screen active">' + heading('Controle de estoque', 'Editar ' + item.name, 'Altere todas as informações de uma vez. A correção de quantidade ficará registrada no histórico.') + '<form id="supplyEditForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(item.id) + '"><div class="form-grid two">' +
      field('Nome', '<input name="name" required value="' + esc(item.name) + '">') +
      field('Tipo', '<select name="category"><option value="ingredient"' + (item.category === 'ingredient' ? ' selected' : '') + '>Ingrediente</option><option value="supply"' + (item.category === 'supply' ? ' selected' : '') + '>Insumo / embalagem</option></select>') +
      field('Unidade de medida', '<input name="unit" required value="' + esc(item.unit) + '">') +
      field('Quantidade atual', '<input name="quantity" required inputmode="decimal" value="' + esc(qtyInput(item.quantity)) + '">', 'Quantidade física que existe agora. Ingredientes e insumos aceitam três casas decimais.') +
      field('Custo médio por unidade (R$)', '<input name="averageUnitCost" required inputmode="decimal" value="' + esc(String(item.averageUnitCost).replace('.', ',')) + '">', 'Custo usado para calcular a receita a partir de agora.') +
      field('Estoque mínimo', '<input name="minimumStock" inputmode="decimal" value="' + esc(qtyInput(item.minimumStock)) + '">') +
      field('Data da última compra', '<input name="lastPurchaseAt" type="date" value="' + esc(item.lastPurchaseAt || '') + '">') +
      field('Fornecedor da última compra', '<input name="lastSupplierName" value="' + esc(item.lastSupplierName || '') + '">') +
      field('Último lote e validade', traceability, 'Lote e validade são definidos na compra. Para corrigir uma compra antiga, registre a correção no histórico em vez de alterar este campo.') +
      '</div><label class="form-field"><span>Motivo da correção de quantidade' + info('Obrigatório somente se a quantidade atual for alterada. Fica no histórico para vocês saberem por que o saldo mudou.', 'Ajuste de estoque') + '</span><textarea name="adjustmentReason" rows="2" placeholder="Ex.: conferência física, perda, item vencido"></textarea></label><div class="button-row"><button class="primary">Salvar todas as alterações</button><button class="outline" type="button" data-route="stock:' + (item.category === 'supply' ? 'supply' : 'ingredient') + '">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-supply" data-id="' + esc(item.id) + '">Excluir cadastro</button></div></form></section>';
  }
  function readyEditScreen() {
    const item = ready()[state.editReady];
    if (!item) return '<section class="screen active">' + empty('Geladinho não encontrado.') + '</section>';
    return '<section class="screen active">' + heading('Estoque produzido', 'Editar ' + item.name, 'Corrija quantidade, custo, preço e estoque mínimo em uma só tela.') + '<form id="readyEditForm" class="panel form-panel"><input type="hidden" name="recipeId" value="' + esc(item.recipeId) + '"><div class="form-grid two">' +
      field('Quantidade atual', '<input name="quantity" required inputmode="decimal" value="' + esc(String(item.quantity).replace('.', ',')) + '">') +
      field('Custo por unidade (R$)', '<input name="unitCost" required inputmode="decimal" value="' + esc(String(item.unitCost).replace('.', ',')) + '">') +
      field('Preço de venda (R$)', '<input name="saleUnitPrice" required inputmode="decimal" value="' + esc(String(item.saleUnitPrice).replace('.', ',')) + '">') +
      field('Estoque mínimo', '<input name="minimumStock" inputmode="decimal" value="' + esc(String(item.minimumStock).replace('.', ',')) + '">') +
      '</div><label class="form-field"><span>Motivo da correção de quantidade' + info('Obrigatório somente se a quantidade pronta for alterada. Fica registrado no histórico.', 'Ajuste de estoque') + '</span><textarea name="adjustmentReason" rows="2" placeholder="Ex.: conferência física, perda, degustação"></textarea></label><div class="button-row"><button class="primary">Salvar todas as alterações</button><button class="outline" type="button" data-route="stock:ready">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-ready" data-id="' + esc(item.recipeId) + '">Excluir cadastro vazio</button></div></form></section>';
  }
  function recipeRows() {
    const list = activeSupplies().slice().sort((a, b) => a.name.localeCompare(b.name));
    return state.recipeLines.map((line, index) => '<div class="recipe-item"><select data-recipe-supply="' + index + '">' + options(list, line.supplyId, item => item.name + ' (' + item.unit + ')') + '</select><input data-recipe-quantity="' + index + '" inputmode="decimal" value="' + esc(line.quantity) + '" aria-label="Quantidade"><input data-recipe-unit="' + index + '" value="' + esc(line.unit) + '" aria-label="Unidade"><button class="line-remove" type="button" data-action="remove-recipe-line" data-index="' + index + '" aria-label="Remover ingrediente">×</button></div>').join('');
  }
  function recipeDraftFromScreen() {
    const form = $('#recipeForm');
    const f = form?.elements;
    return {
      id: form ? control(form, 'id')?.value || '' : '',
      name: form ? control(form, 'name')?.value || '' : '',
      productCategoryId: f?.productCategoryId?.value || productCategories()[0]?.id || 'gourmet',
      yieldUnits: f?.yieldUnits?.value || '',
      saleUnitPrice: f?.saleUnitPrice?.value || '',
      laborAmount: f?.laborAmount?.value || '',
      laborMode: f?.laborMode?.value || 'batch',
      resaleEnabled: f?.resaleEnabled ? f.resaleEnabled.checked : false,
      resaleUnitPrice: f?.resaleUnitPrice?.value || '',
      preparation: f?.preparation?.value || '',
      description: f?.description?.value || '',
      active: f?.active ? f.active.checked : true
    };
  }
  function recipeDraftCost() {
    const draft = recipeDraftFromScreen();
    const candidate = {
      ...draft,
      yieldUnits: n(draft.yieldUnits),
      laborAmount: n(draft.laborAmount),
      items: state.recipeLines.map(line => ({ supplyId: line.supplyId, quantity: n(line.quantity), unit: line.unit })).filter(line => line.supplyId && line.quantity > 0 && line.unit)
    };
    if (!candidate.items.length || !(candidate.yieldUnits > 0)) return null;
    try { return recipeMetrics(candidate); } catch (_) { return null; }
  }
  function updateRecipePreview() {
    const cost = recipeDraftCost();
    const total = $('#recipePreview');
    const detailText = $('#recipeDetailPreview');
    const materials = $('#recipeMaterialsPreview');
    const labor = $('#recipeLaborPreview');
    const unitCost = $('#recipeUnitCostPreview');
    const profit = $('#recipeProfitPreview');
    const margin = $('#recipeMarginPreview');
    const resaleProfit = $('#recipeResaleProfitPreview');
    if (total) total.textContent = money(cost?.batchCost || 0);
    if (materials) materials.textContent = money(cost?.materialCost || 0);
    if (labor) labor.textContent = money(cost?.laborCost || 0);
    if (unitCost) unitCost.textContent = money(cost?.unitCost || 0);
    if (profit) profit.textContent = money(cost?.unitProfit || 0);
    if (margin) margin.textContent = cost ? cost.margin.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
    if (resaleProfit) resaleProfit.textContent = money(cost?.resaleUnitProfit || 0);
    if (detailText) detailText.textContent = cost ? 'Materiais: ' + money(cost.materialCost) + ' · mão de obra: ' + money(cost.laborCost) + '. Lucro bruto = preço de venda − custo por unidade.' : 'Complete rendimento, item, quantidade e unidade para calcular.';
  }
  function recipeScreen() {
    const editing = state.editRecipe ? recipeById()[state.editRecipe] : null;
    if (editing && !state.recipeLinesLoaded) {
      state.recipeLines = editing.items.map(item => ({ ...item }));
      state.recipeDraft = { ...editing };
      state.recipeLinesLoaded = true;
    }
    // Durante a edição, a cópia em `state.recipeDraft` é a que contém as
    // mudanças feitas nesta tela (inclusive os interruptores). Priorizar a
    // receita gravada aqui fazia o checkbox de revenda voltar imediatamente ao
    // valor antigo, impedindo que a pessoa revelasse o preço de revenda.
    const base = state.recipeDraft || editing || { name: '', productCategoryId: productCategories()[0]?.id || 'gourmet', yieldUnits: '', saleUnitPrice: '', laborAmount: '', laborMode: 'batch', resaleEnabled: false, resaleUnitPrice: '', preparation: '', description: '', active: true };
    const estimation = (() => {
      try {
        const candidate = { ...base, items: state.recipeLines.map(line => ({ supplyId: line.supplyId, quantity: n(line.quantity), unit: line.unit })).filter(line => line.supplyId && line.quantity > 0 && line.unit) };
        return candidate.items.length && n(candidate.yieldUnits) > 0 ? recipeMetrics(candidate) : null;
      } catch (_) { return null; }
    })();
    const resaleEnabled = base.resaleEnabled === true;
    const resaleFields = resaleEnabled ? '<section class="panel resale-pricing-panel"><div class="section-line"><div><h3>Revenda</h3><p>Este valor é fixo por sabor. Ele será usado automaticamente em toda nova venda para revenda.</p></div></div><div class="form-grid two">' +
      field('Valor para a revendedora por unidade (R$)', '<input name="resaleUnitPrice" required inputmode="decimal" value="' + esc(String(base.resaleUnitPrice || '').replace('.', ',')) + '" placeholder="Ex.: 4,50">', 'É quanto a revendedora paga por cada geladinho deste sabor.') +
      '<div class="form-field readonly-field"><span>Seu lucro por unidade na revenda' + info('Preço da revendedora menos o custo atual de materiais e mão de obra deste sabor.', 'Lucro na revenda') + '</span><b id="recipeResaleProfitPreview">' + money(estimation?.resaleUnitProfit || 0) + '</b><small>É recalculado automaticamente quando o custo da receita mudar.</small></div>' +
      '</div></section>' : '';
    return '<section class="screen active">' + heading('Cadastros', editing ? 'Editar receita' : 'Nova receita', 'Cadastre o sabor, os ingredientes, embalagens, modo de preparo e custo do lote.') + '<form id="recipeForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(editing?.id || '') + '"><div class="form-grid two">' +
      field('Nome do sabor', '<input name="name" required value="' + esc(base.name || '') + '" placeholder="Ex.: Ninho com Nutella">') +
      field('Categoria do geladinho', '<select name="productCategoryId">' + productCategories().map(category => '<option value="' + esc(category.id) + '"' + (categoryFor(base).id === category.id ? ' selected' : '') + '>' + esc(category.name) + '</option>').join('') + '</select>', 'Organiza o cardápio do cliente. Você pode criar e editar categorias em Cadastros › Categorias de geladinho. Não muda custo, rendimento ou estoque.') +
      field('Rendimento do lote (un.)', '<input name="yieldUnits" required inputmode="decimal" value="' + esc(base.yieldUnits || '') + '">', 'Quantidade de geladinhos que esta receita completa produz.') +
      field('Preço de venda por unidade (R$)', '<input name="saleUnitPrice" required inputmode="decimal" value="' + esc(String(base.saleUnitPrice || '').replace('.', ',')) + '">') +
      field('Mão de obra (R$)', '<input name="laborAmount" inputmode="decimal" value="' + esc(String(base.laborAmount || '').replace('.', ',')) + '">', 'Será incluída no custo do lote.') +
      field('Como calcular a mão de obra', '<select name="laborMode"><option value="batch"' + ((base.laborMode || 'batch') === 'batch' ? ' selected' : '') + '>Valor por lote</option><option value="unit"' + (base.laborMode === 'unit' ? ' selected' : '') + '>Valor por geladinho</option></select>') +
      field('Imagem do sabor', '<input name="image" type="file" accept="image/*">', 'Opcional. É usada somente no cardápio do cliente.') +
      '</div><label class="form-field"><span>Descrição para o cliente' + info('Esta descrição aparece no cardápio que você compartilha com os clientes.', 'Descrição do cardápio') + '</span><textarea name="description" rows="3" placeholder="Ex.: Creme de leite Ninho com recheio de Nutella.">' + esc(base.description || '') + '</textarea></label><div class="catalog-switch"><label><input name="active" type="checkbox"' + (base.active !== false ? ' checked' : '') + '> Disponível no cardápio</label><span>Sabores marcados como disponíveis aparecem no cardápio, inclusive quando o estoque está zerado. O cliente só consegue escolher quando houver produção pronta.</span></div><div class="catalog-switch"><label><input name="resaleEnabled" type="checkbox"' + (resaleEnabled ? ' checked' : '') + '> Disponível para revenda</label><span>Ative apenas os sabores que vocês entregam para revendedoras. Ao ativar, informe o valor fixo por unidade.</span></div>' + resaleFields + '<div class="section-line"><div><h3>Ingredientes e embalagens</h3><p>Na própria linha: selecione o item, informe a quantidade e a unidade.</p></div></div><div class="recipe-table-title"><span>Item</span><span>Quantidade</span><span>Unidade</span><span></span></div><div class="recipe-items">' + recipeRows() + '</div><button type="button" class="outline full" data-action="add-recipe-line">+ Adicionar item abaixo</button><label class="form-field"><span>Modo de preparo</span><textarea name="preparation" rows="5" placeholder="Explique o preparo passo a passo.">' + esc(base.preparation || '') + '</textarea></label><section class="recipe-cost-summary"><div><span>Custo dos materiais</span><b id="recipeMaterialsPreview">' + money(estimation?.materialCost || 0) + '</b></div><div><span>Mão de obra</span><b id="recipeLaborPreview">' + money(estimation?.laborCost || 0) + '</b></div><div><span>Custo total do lote</span><b id="recipePreview">' + money(estimation?.batchCost || 0) + '</b></div><div><span>Custo por geladinho</span><b id="recipeUnitCostPreview">' + money(estimation?.unitCost || 0) + '</b></div><div class="recipe-profit"><span>Lucro bruto por geladinho</span><b id="recipeProfitPreview">' + money(estimation?.unitProfit || 0) + '</b><small id="recipeMarginPreview">' + (estimation ? estimation.margin.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% da venda' : '—') + '</small></div><small id="recipeDetailPreview">' + (estimation ? 'Preço de venda: ' + money(estimation.saleUnitPrice) + '. Materiais e mão de obra já estão incluídos no custo.' : 'Complete rendimento, item, quantidade e unidade para calcular.') + '</small></section><div class="button-row"><button class="primary">Salvar receita</button>' + (editing ? '<button class="outline" type="button" data-action="cancel-recipe-edit">Cancelar</button>' : '') + '</div></form></section>';
  }
  function productionScreen() {
    const selected = recipeById()[state.productionRecipe] || null;
    const batches = n(state.productionBatches || 1);
    let preview = 'Selecione uma receita e informe os lotes.';
    let canRegister = false;
    if (selected && batches > 0) {
      try {
        const material = window.GelatosCore.produce(selected, batches, supplies());
        const capacity = window.GelatosCore.productionCapacity(selected, supplies());
        const labor = laborCost(selected, batches);
        const total = round(material.totalCost + labor);
        preview = '<strong>Serão produzidos ' + material.outputQuantity + ' geladinhos</strong><span>Materiais: ' + money(material.totalCost) + ' · mão de obra: ' + money(labor) + ' · custo total: ' + money(total) + ' · ' + money(total / material.outputQuantity) + ' por unidade</span><p class="form-note">Com o estoque atual, é possível fazer até <b>' + capacity.maxBatches + ' lote(s)</b> desta receita.</p><ul>' + material.consumed.map(line => '<li><b>' + esc(line.name || 'Item') + ':</b> precisa ' + qtyText(line.quantity) + ' ' + esc(line.unit || '') + ' · disponível ' + qtyText(line.available) + ' ' + esc(line.unit || '') + '</li>').join('') + '</ul>';
        canRegister = true;
      } catch (error) {
        preview = '<strong>Não é possível produzir ainda</strong><span>' + esc(error.message) + '</span>';
      }
    }
    return '<section class="screen active">' + heading('Controle de estoque', 'Produzir lote', 'O app confere os ingredientes antes de baixar o estoque e não permite produzir sem material.') + pendingProductionPanel() + '<form id="productionForm" class="panel form-panel"><div class="form-grid two">' +
      field('Receita', '<select name="recipeId" id="productionRecipe">' + options(data.recipes, selected?.id || '', item => item.name) + '</select>') +
      field('Quantidade de lotes', '<input name="batches" id="productionBatches" required inputmode="decimal" value="' + esc(state.productionBatches || 1) + '">') +
      field('Data da produção', '<input name="date" type="date" value="' + today() + '">') +
      '</div><div class="production-preview" id="productionPreview">' + preview + '</div><button class="primary full"' + (canRegister ? '' : ' disabled') + '>Registrar produção</button></form><section class="panel"><h2>Produções lançadas</h2><div class="list compact">' + productionCards() + '</div></section></section>';
  }
  function pendingProductionPanel() {
    const grouped = {};
    data.orders.filter(order => order.orderKind === 'scheduled' && !['cancelled', 'expired'].includes(order.status)).forEach(order => {
      order.items.forEach(line => {
        const pending = linePendingQuantity(order, line);
        if (!(pending > 0)) return;
        const key = String(line.productId || line.productName);
        if (!grouped[key]) grouped[key] = { name: line.productName || 'Sabor', quantity: 0, orders: [] };
        grouped[key].quantity = qty(grouped[key].quantity + pending);
        grouped[key].orders.push(order.customer + ' · ' + brDate(order.scheduledFor || order.dueDate));
      });
    });
    const rows = Object.values(grouped).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'pt-BR'));
    if (!rows.length) return '<section class="panel"><h2>Pendente de produção</h2><p class="form-note">Não há encomendas aguardando produção. As encomendas com estoque disponível já ficam separadas automaticamente.</p></section>';
    return '<section class="panel"><h2>Pendente de produção</h2><p class="form-note">Produza apenas estes saldos. Depois, abra o pedido e use “Reservar itens pendentes”.</p><ul class="compact-list">' + rows.map(item => '<li><b>' + qtyText(item.quantity) + ' × ' + esc(item.name) + '</b><span>' + esc(item.orders.join(' · ')) + '</span></li>').join('') + '</ul><button class="outline full" data-route="orders:history">Ver encomendas</button></section>';
  }
  function productionCards() {
    return data.productions.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(item => detail(item.recipeName, brDate(item.date) + ' · ' + round(item.batches) + ' lote(s)', round(item.outputQuantity) + ' un.', 'produção', '<dl><dt>Custo total</dt><dd>' + money(item.totalCost) + '</dd><dt>Custo por unidade</dt><dd>' + money(item.unitCost) + '</dd></dl><div class="details-actions"><button class="outline" data-action="edit-production" data-id="' + esc(item.id) + '">Editar</button><button class="outline danger-button" data-action="delete-production" data-id="' + esc(item.id) + '">Excluir</button></div>')).join('') || empty('Nenhuma produção registrada.');
  }
  function productionEditScreen() {
    const production = data.productions.find(item => String(item.id) === String(state.editProduction));
    if (!production) return '<section class="screen active">' + empty('Produção não encontrada.') + '</section>';
    return '<section class="screen active">' + heading('Produções', 'Editar produção', 'A correção devolve o lote anterior e lança novamente a quantidade informada, sem permitir saldo negativo.') + '<form id="productionEditForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(production.id) + '"><div class="form-grid two">' +
      field('Receita', '<input value="' + esc(production.recipeName) + '" disabled>') +
      field('Quantidade de lotes', '<input name="batches" required inputmode="decimal" value="' + esc(production.batches) + '">') +
      field('Data da produção', '<input name="date" type="date" value="' + esc(production.date) + '">') +
      '</div><div class="button-row"><button class="primary">Salvar produção</button><button class="outline" type="button" data-route="production">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-production" data-id="' + esc(production.id) + '">Excluir</button></div></form></section>';
  }
  function expenseForm(expense = null) {
    const edit = Boolean(expense);
    return '<form id="' + (edit ? 'expenseEditForm' : 'expenseForm') + '" class="panel form-panel">' + (edit ? '<input type="hidden" name="id" value="' + esc(expense.id) + '">' : '') + '<div class="form-grid two">' +
      field('Descrição', '<input name="name" required value="' + esc(expense?.name || '') + '" placeholder="Ex.: Frete">') +
      field('Valor (R$)', '<input name="total" required inputmode="decimal" value="' + esc(expense ? String(expense.total).replace('.', ',') : '') + '">', 'Saída de caixa da empresa que não é compra de estoque.') +
      field('Pago com', '<select name="payment">' + METHODS.map(method => '<option' + (expense?.paymentMethod === method ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      field('Data', '<input name="date" type="date" value="' + esc(expense?.date || today()) + '">') +
      '</div><div class="button-row"><button class="' + (edit ? 'primary' : 'secondary') + '">' + (edit ? 'Salvar alterações' : 'Registrar conta paga') + '</button>' + (edit ? '<button class="outline" type="button" data-route="finance:payable">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-expense" data-id="' + esc(expense.id) + '">Excluir</button>' : '') + '</div></form>';
  }
  function openingFinancialSummary() {
    const opening = openingFinancial();
    const configured = Boolean(opening.date || openingBalanceTotal() || n(opening.receivableTotal) || n(opening.payableTotal));
    if (!configured) return '<section class="panel"><h2>Fechamento inicial</h2><p class="form-note">Ainda não registrado. Use este fechamento para trazer o dinheiro e os valores pendentes que já existiam antes do app, sem cadastrar centenas de pedidos antigos.</p><button class="secondary" data-route="finance:opening">Registrar fechamento inicial</button></section>';
    return '<section class="panel"><div class="section-line"><div><h2>Fechamento inicial</h2><p>Base financeira de ' + brDate(opening.date) + '. Não entra no faturamento nem no lucro do app.</p></div><button class="outline" data-route="finance:opening">Editar</button></div><dl><dt>Saldo trazido para o app</dt><dd>' + money(openingBalanceTotal()) + '</dd><dt>Contas antigas a receber</dt><dd>' + money(opening.receivableRemaining) + '</dd><dt>Contas antigas a pagar</dt><dd>' + money(opening.payableRemaining) + '</dd></dl></section>';
  }
  function openingFinancialScreen() {
    const opening = openingFinancial();
    const received = round(opening.receipts.reduce((sum, item) => sum + n(item.total), 0));
    const paid = round(opening.payments.reduce((sum, item) => sum + n(item.total), 0));
    return '<section class="screen active">' + heading('Financeiro', 'Fechamento inicial', 'Traga a realidade da empresa para o app sem cadastrar as vendas antigas uma por uma.') + '<section class="panel"><p class="form-note"><b>Como preencher:</b> informe o que realmente existia na data escolhida, depois de todas as vendas e gastos anteriores. Esses números compõem o caixa e a conta, mas não entram no faturamento nem no lucro operacional.</p></section><form id="openingFinancialForm" class="panel form-panel"><div class="form-grid two">' +
      field('Data de início do controle', '<input name="date" required type="date" value="' + esc(opening.date || today()) + '">', 'É o dia a partir do qual as vendas e despesas passam a formar os relatórios do app.') +
      field('Dinheiro no caixa (R$)', '<input name="cash" inputmode="decimal" value="' + esc(String(n(opening.balances.Dinheiro)).replace('.', ',')) + '" placeholder="Ex.: 250,00">', 'Valor físico contado no caixa nessa data.') +
      field('Pix / saldo em conta (R$)', '<input name="pix" inputmode="decimal" value="' + esc(String(n(opening.balances.Pix)).replace('.', ',')) + '" placeholder="Ex.: 980,50">', 'Saldo disponível na conta da empresa.') +
      field('Crédito a receber (R$)', '<input name="credit" inputmode="decimal" value="' + esc(String(n(opening.balances.Crédito)).replace('.', ',')) + '" placeholder="Ex.: 120,00">', 'Vendas de cartão de crédito já feitas, mas ainda não depositadas.') +
      field('Débito a receber (R$)', '<input name="debit" inputmode="decimal" value="' + esc(String(n(opening.balances.Débito)).replace('.', ',')) + '" placeholder="Ex.: 80,00">', 'Vendas de débito já feitas, mas ainda não depositadas.') +
      field('Contas antigas a receber (R$)', '<input name="receivable" inputmode="decimal" value="' + esc(String(n(opening.receivableTotal)).replace('.', ',')) + '" placeholder="Ex.: 70,00">', 'Fiado, encomenda ou valor de cliente anterior ao app. Não conta como venda nova.') +
      field('Contas antigas a pagar (R$)', '<input name="payable" inputmode="decimal" value="' + esc(String(n(opening.payableTotal)).replace('.', ',')) + '" placeholder="Ex.: 55,00">', 'Dívida já existente com fornecedor ou outra conta antes do app.') +
      '</div><label class="form-field"><span>Observação</span><textarea name="note" rows="3" placeholder="Ex.: fechamento conferido com dinheiro físico e extrato bancário.">' + esc(opening.note) + '</textarea></label><section class="form-note"><b>Histórico já quitado:</b> ' + money(received) + ' de contas antigas recebidas e ' + money(paid) + ' de contas antigas pagas desde o fechamento.</section><div class="button-row"><button class="primary">Salvar fechamento inicial</button><button class="outline" type="button" data-route="finance:overview">Cancelar</button></div></form></section>';
  }
  function openingSettlementScreen(kind) {
    const opening = openingFinancial();
    const receiving = kind === 'receive';
    const remaining = receiving ? n(opening.receivableRemaining) : n(opening.payableRemaining);
    const title = receiving ? 'Receber conta antiga' : 'Pagar conta antiga';
    const description = receiving ? 'Registre a entrada de um valor que já existia antes do app. Isso aumenta o saldo por forma de pagamento, mas não vira faturamento novo.' : 'Registre o pagamento de uma dívida que já existia antes do app. Isso reduz o saldo por forma de pagamento, mas não vira despesa nova.';
    const back = receiving ? 'finance:receivable' : 'finance:payable';
    if (!(remaining > 0)) return '<section class="screen active">' + heading('Financeiro', title, 'Não há saldo antigo pendente para registrar.') + '<button class="outline" data-route="' + back + '">Voltar</button></section>';
    return '<section class="screen active">' + heading('Financeiro', title, description) + '<form id="openingSettlementForm" class="panel form-panel"><input type="hidden" name="kind" value="' + (receiving ? 'receive' : 'pay') + '"><div class="form-grid two">' +
      field('Valor (R$)', '<input name="total" required inputmode="decimal" placeholder="Até ' + esc(String(remaining).replace('.', ',')) + '">', 'Restante do saldo antigo: ' + money(remaining) + '.') +
      field(receiving ? 'Recebido por' : 'Pago com', '<select name="payment">' + METHODS.map(method => '<option' + (method === 'Pix' ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      field('Data', '<input name="date" type="date" value="' + today() + '">') +
      '</div><label class="form-field"><span>Observação</span><input name="note" placeholder="Ex.: recebido da cliente Maria"></label><div class="button-row"><button class="primary">' + (receiving ? 'Registrar recebimento' : 'Registrar pagamento') + '</button><button class="outline" type="button" data-route="' + back + '">Cancelar</button></div></form></section>';
  }
  function financeScreen() {
    const view = state.screen.replace('finance-', '');
    const summary = finance();
    const balances = paymentBalances();
    if (view === 'opening') return openingFinancialScreen();
    if (view === 'opening-receive') return openingSettlementScreen('receive');
    if (view === 'opening-pay') return openingSettlementScreen('pay');
    if (state.editExpense) {
      const item = data.expenses.find(expense => String(expense.id) === String(state.editExpense));
      return '<section class="screen active">' + heading('Financeiro', 'Editar conta paga', 'Altere todos os dados de uma vez.') + (item ? expenseForm(item) : empty('Conta não encontrada.')) + '</section>';
    }
    if (view === 'receivable') {
      const opening = openingFinancial();
      const openingCard = n(opening.receivableRemaining) > 0 ? detail('Saldo anterior ao app', 'Fechamento de ' + brDate(opening.date) + ' · não é faturamento novo', money(opening.receivableRemaining), 'pendente', '<p class="form-note">Valor existente antes do início do controle.</p><div class="details-actions"><button class="primary" data-route="finance:opening-receive">Registrar recebimento</button><button class="outline" data-route="finance:opening">Ver fechamento</button></div>') : '';
      const orders = data.orders.filter(order => order.status === 'confirmed').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))).map(order => detail(order.customer, 'Vence em ' + brDate(order.dueDate) + ' · ' + esc(order.paymentMethod), money(order.total), 'pendente', '<div class="details-actions"><button class="primary" data-action="mark-paid" data-id="' + esc(order.id) + '">Marcar como pago</button><button class="outline" data-action="edit-order" data-id="' + esc(order.id) + '">Abrir pedido</button></div>')).join('');
      return '<section class="screen active">' + heading('Financeiro', 'Contas a receber', 'Pedidos confirmados que só entram no faturamento depois do pagamento.') + '<div class="list">' + (openingCard || '') + (orders || empty('Nenhum pedido aguardando pagamento.')) + '</div></section>';
    }
    if (view === 'payable') {
      const opening = openingFinancial();
      const openingCard = n(opening.payableRemaining) > 0 ? detail('Saldo anterior ao app', 'Fechamento de ' + brDate(opening.date) + ' · não é despesa nova', money(opening.payableRemaining), 'pendente', '<p class="form-note">Dívida existente antes do início do controle.</p><div class="details-actions"><button class="primary" data-route="finance:opening-pay">Registrar pagamento</button><button class="outline" data-route="finance:opening">Ver fechamento</button></div>') : '';
      const cards = data.expenses.filter(item => !item.voided).slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(item => {
        const action = item.category === 'purchase' ? '<p class="form-note">Esta compra é corrigida pelo item de estoque.</p>' : '<div class="details-actions"><button class="outline" data-action="edit-expense" data-id="' + esc(item.id) + '">Editar</button><button class="outline danger-button" data-action="delete-expense" data-id="' + esc(item.id) + '">Anular</button></div>';
        return detail(item.name, brDate(item.date) + ' · ' + esc(item.paymentMethod), '− ' + money(item.total), item.category === 'purchase' ? 'compra' : 'paga', '<dl><dt>Data</dt><dd>' + brDate(item.date) + '</dd><dt>Pago com</dt><dd>' + esc(item.paymentMethod) + '</dd></dl>' + action);
      }).join('') || empty('Nenhuma conta paga registrada.');
      const voided = data.expenses.filter(item => item.voided).map(item => '<li><b>' + esc(item.name) + '</b><span>Anulada; permanece no histórico</span><button class="outline" data-action="restore-expense" data-id="' + esc(item.id) + '">Restaurar</button></li>').join('');
      return '<section class="screen active">' + heading('Financeiro', 'Contas pagas', 'Registre despesas operacionais. As compras de estoque entram automaticamente.') + expenseForm() + '<div class="list">' + (openingCard || '') + cards + '</div>' + (voided ? '<details class="panel archived-list"><summary>Contas anuladas</summary><ul>' + voided + '</ul></details>' : '') + '</section>';
    }
    return '<section class="screen active">' + heading('Financeiro', 'Visão financeira', 'Cada cartão leva para a parte correspondente.') + '<div class="dashboard-grid finance-metrics">' +
      metric('Faturamento', 'financeRevenue', 'Pedidos pagos', 'reports:finance') +
      metric('Custo vendido', 'financeCost', 'Produtos dos pedidos pagos', 'reports:finance') +
      metric('Taxas de cartão', 'financeFees', 'Taxas configuradas no pagamento', 'reports:finance') +
      metric('Custo de entrega', 'financeDelivery', 'Custo configurado por local', 'reports:finance') +
      metric('Despesas operacionais', 'financeExpense', 'Contas pagas', 'finance:payable') +
      metric('Lucro real', 'financeProfit', 'Receita − custos − taxas − despesas', 'reports:finance', true) +
      '</div><section class="panel balance-panel"><h2>Saldo por forma de pagamento</h2><div class="payment-balances"><span>Dinheiro <b>' + money(balances.Dinheiro) + '</b></span><span>Pix / conta <b>' + money(balances.Pix) + '</b></span><span>Crédito <b>' + money(balances.Crédito) + '</b></span><span>Débito <b>' + money(balances.Débito) + '</b></span></div></section>' + openingFinancialSummary() + '<section class="panel"><p class="form-note">Resultado atual: faturamento ' + money(summary.revenue) + ' − custo vendido ' + money(summary.cost) + ' − taxas ' + money(summary.paymentFee) + ' − custo de entrega ' + money(summary.deliveryCost) + ' − despesas operacionais ' + money(summary.expense) + '.</p></section></section>';
  }
  function orderDestination(order) {
    const mode = String(order.deliveryMode || order.mode || '').trim();
    const zone = String(order.deliveryZone || order.zoneName || '').trim();
    if (mode.toLocaleLowerCase('pt-BR').includes('entrega')) return zone || 'Entrega sem local informado';
    if (mode.toLocaleLowerCase('pt-BR').includes('retirada')) return 'Retirada';
    return zone || 'Não informado';
  }
  function reportRows(kind) {
    const query = String(state.reportFilter.query || '').toLocaleLowerCase('pt-BR');
    const min = n(state.reportFilter.min);
    const max = String(state.reportFilter.max || '').trim() ? n(state.reportFilter.max) : Infinity;
    const matches = row => {
      if (state.reportFilter.start && row.date < state.reportFilter.start) return false;
      if (state.reportFilter.end && row.date > state.reportFilter.end) return false;
      if (n(row.value) < min || n(row.value) > max) return false;
      if (state.reportFilter.payment && row.payment !== state.reportFilter.payment) return false;
      if (state.reportFilter.status && row.status !== state.reportFilter.status) return false;
      if (state.reportFilter.location && row.location !== state.reportFilter.location) return false;
      if (state.reportFilter.tag && !(row.tags || []).includes(state.reportFilter.tag)) return false;
      return !query || String(row.search || '').toLocaleLowerCase('pt-BR').includes(query);
    };
    let rows = [];
    if (kind === 'orders') rows = data.orders.map(order => {
      const location = orderDestination(order);
      const tags = Array.isArray(order.tags) ? order.tags : [];
      const lines = orderFlavorLines(order);
      return { orderId: String(order.id), lines, quantity: qty(lines.reduce((sum, line) => sum + line.quantity, 0)), date: day(order.date), name: order.source === 'revenda' ? 'Revenda · ' + order.customer : order.customer, items: lines.map(line => unitsText(line.quantity) + ' × ' + line.name).join(' · '), payment: order.paymentMethod, status: orderStatus(order), location, address: String(order.address || '').trim(), tags, value: n(order.total), search: order.customer + ' ' + (order.source === 'revenda' ? 'revenda revendedora' : 'pedido cliente') + ' ' + location + ' ' + String(order.address || '') + ' ' + tags.join(' ') + ' ' + order.items.map(line => line.productName).join(' ') };
    });
    if (kind === 'finance') {
      const opening = openingFinancial();
      rows = data.orders.filter(order => order.status === 'paid').map(order => ({ date: day(order.paidAt || order.date), name: order.customer, type: 'Entrada', payment: order.paymentMethod, status: 'pago', value: n(order.total), cost: n(order.cost), search: order.customer + ' ' + order.items.map(line => line.productName).join(' ') }))
        .concat(data.expenses.map(item => ({ date: day(item.date), name: item.name, type: item.voided ? 'Saída anulada' : 'Saída', payment: item.paymentMethod, status: item.voided ? 'anulada' : item.category === 'purchase' ? 'compra' : 'paga', value: item.voided ? 0 : -n(item.total), cost: 0, search: item.name })))
        .concat(opening.receipts.map(item => ({ date: day(item.date), name: 'Recebimento de saldo anterior', type: 'Entrada anterior', payment: item.paymentMethod, status: 'saldo anterior', value: n(item.total), cost: 0, search: 'saldo anterior recebimento ' + item.note })))
        .concat(opening.payments.map(item => ({ date: day(item.date), name: 'Pagamento de saldo anterior', type: 'Saída anterior', payment: item.paymentMethod, status: 'saldo anterior', value: -n(item.total), cost: 0, search: 'saldo anterior pagamento ' + item.note })));
    }
    if (kind === 'stock') {
      data.supplies.forEach(item => item.movements.forEach(move => rows.push({ date: day(move.date), name: item.name, type: move.kind, quantity: n(move.quantity), unit: item.unit, payment: move.paymentMethod || '', status: '', value: n(move.total), search: item.name + ' ' + move.kind })));
      data.readyStock.forEach(item => item.movements.forEach(move => rows.push({ date: day(move.date), name: item.name, type: move.kind, quantity: n(move.quantity), unit: 'un.', payment: '', status: '', value: 0, search: item.name + ' ' + move.kind })));
    }
    if (kind === 'production') {
      const grouped = data.productions.reduce((all, item) => {
        const month = String(item.date || '').slice(0, 7);
        if (!month) return all;
        if (!all[month]) all[month] = { date: month + '-01', name: month, type: 'Produção mensal', quantity: 0, unit: 'un.', value: 0, batches: 0, flavors: [] };
        all[month].quantity += n(item.outputQuantity);
        all[month].value += n(item.totalCost);
        all[month].batches += n(item.batches);
        all[month].flavors.push(item.recipeName + ' (' + qtyText(item.outputQuantity) + ' un.)');
        return all;
      }, {});
      rows = Object.values(grouped).map(row => ({ ...row, name: new Date(row.date + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), search: row.name + ' ' + row.flavors.join(' ') }));
    }
    return rows.filter(matches).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  function reportCard(row, kind) {
    if (kind === 'orders') return detail(row.name, brDate(row.date) + ' · ' + esc(row.payment), money(row.value), row.status, '<p>' + esc(row.items) + '</p><p><b>Entrega / retirada:</b> ' + esc(row.location) + (row.address ? '<br><b>Endereço:</b> ' + esc(row.address).replace(/\n/g, '<br>') : '') + '</p>');
    if (kind === 'finance') return detail(row.name, brDate(row.date) + ' · ' + esc(row.payment), (row.value < 0 ? '− ' : '+ ') + money(Math.abs(row.value)), row.type.toLocaleLowerCase('pt-BR'), '<p>' + esc(row.type) + '</p>');
    if (kind === 'production') return detail(row.name, qtyText(row.quantity) + ' geladinho(s) · ' + qtyText(row.batches) + ' lote(s)', qtyText(row.quantity) + ' un.', 'produção', '<p><b>Custo registrado:</b> ' + money(row.value) + '</p><p>' + esc(row.flavors.join(' · ')) + '</p>');
    return detail(row.name, brDate(row.date) + ' · ' + esc(row.type), (row.quantity >= 0 ? '+ ' : '− ') + Math.abs(row.quantity) + ' ' + esc(row.unit), 'estoque', '<p>Valor lançado: ' + money(row.value) + '</p>');
  }
  function reportsScreen() {
    const kind = state.screen.replace('reports-', '');
    const rows = reportRows(kind);
    let totalText = '', headings = [];
    if (kind === 'orders') {
      totalText = 'Pedidos: <b>' + rows.length + '</b> · unidades: <b>' + unitsText(rows.reduce((sum, row) => sum + row.quantity, 0)) + '</b> · valor: <b>' + money(rows.reduce((sum, row) => sum + row.value, 0)) + '</b> · recebidos: <b>' + money(rows.filter(row => row.status === 'pago').reduce((sum, row) => sum + row.value, 0)) + '</b>';
      const destinations = Object.entries(rows.reduce((all, row) => { all[row.location] = (all[row.location] || 0) + 1; return all; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (destinations.length) totalText += '<br><span class="report-destinations">Mais pedidos por local: <b>' + destinations.map(item => esc(item[0]) + ' (' + item[1] + ')').join(' · ') + '</b></span>';
      headings = ['Data', 'Cliente', 'Itens', 'Quantidade total', 'Entrega / retirada', 'Pagamento', 'Situação', 'Valor'];
    } else if (kind === 'finance') {
      const inValue = rows.filter(row => row.value > 0).reduce((sum, row) => sum + row.value, 0);
      const outValue = rows.filter(row => row.value < 0).reduce((sum, row) => sum + Math.abs(row.value), 0);
      totalText = 'Entradas: <b>' + money(inValue) + '</b> · saídas: <b>' + money(outValue) + '</b>';
      headings = ['Data', 'Descrição', 'Tipo', 'Pagamento', 'Valor'];
    } else if (kind === 'production') {
      totalText = 'Produção no período: <b>' + qtyText(rows.reduce((sum, row) => sum + n(row.quantity), 0)) + ' geladinho(s)</b> · lotes: <b>' + qtyText(rows.reduce((sum, row) => sum + n(row.batches), 0)) + '</b>';
      headings = ['Mês', 'Quantidade produzida', 'Lotes', 'Custo', 'Sabores'];
    } else {
      totalText = 'Movimentações: <b>' + rows.length + '</b>';
      headings = ['Data', 'Item', 'Movimento', 'Quantidade', 'Valor'];
    }
    state.exportRows = rows;
    state.exportHeadings = headings;
    const title = kind === 'orders' ? 'Relatório de pedidos' : kind === 'finance' ? 'Relatório financeiro' : kind === 'production' ? 'Produção mensal' : 'Relatório de estoque';
    const rank = kind === 'orders' && state.reportRanking ? '<section class="panel ranking-panel"><h2>Sabores mais vendidos ' + (state.reportRanking === 'week' ? 'na semana' : state.reportRanking === 'month' ? 'no mês' : 'no geral') + '</h2>' + bestCard('Ranking', bestSellers(order => !state.reportFilter.start || day(order.paidAt || order.date) >= state.reportFilter.start), 'reports:orders:' + state.reportRanking) + '</section>' : '';
    const f = state.reportFilter;
    const count = Object.entries(f).filter(([key,value]) => key !== 'query' && String(value || '').trim()).length;
    const filtersTop = '<div class="report-actions">' + field('Buscar', '<input class="filter-search" data-filter="query" value="' + esc(f.query) + '" placeholder="Cliente, sabor, fornecedor...">') + '<button type="button" class="outline" data-action="toggle-report-filters" aria-expanded="' + state.reportFiltersOpen + '" aria-controls="reportFilterFields">Filtros' + (count ? ' (' + count + ')' : '') + ' <span aria-hidden="true">⌄</span></button><button type="button" class="secondary" data-action="export-xlsx">Baixar Excel</button></div>';
    return '<section class="screen active">' + heading('Relatórios', title, 'Filtre por data, valor, cliente, sabor, pagamento ou situação e baixe o resultado em Excel.') + rank + '<section class="panel report-filter-panel">' + filtersTop + '<div id="reportFilterFields" class="filters"' + (state.reportFiltersOpen ? '' : ' hidden') + '>' +
      field('De', '<input data-filter="start" type="date" value="' + esc(f.start) + '">') +
      field('Até', '<input data-filter="end" type="date" value="' + esc(f.end) + '">') +
      field('Valor mínimo', '<input data-filter="min" inputmode="decimal" value="' + esc(f.min) + '">') +
      field('Valor máximo', '<input data-filter="max" inputmode="decimal" value="' + esc(f.max) + '">') +
      field('Pagamento', '<select data-filter="payment"><option value="">Todos</option>' + METHODS.map(method => '<option' + (f.payment === method ? ' selected' : '') + '>' + method + '</option>').join('') + '</select>') +
      (kind === 'orders' ? field('Entrega / retirada', '<select data-filter="location"><option value="">Todos os locais</option>' + Array.from(new Set(data.orders.map(orderDestination))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(location => '<option value="' + esc(location) + '"' + (f.location === location ? ' selected' : '') + '>' + esc(location) + '</option>').join('') + '</select>') : '') +
      (kind === 'orders' ? field('Tag', '<select data-filter="tag"><option value="">Todas as tags</option>' + Array.from(new Set(data.orders.flatMap(order => Array.isArray(order.tags) ? order.tags : []))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(tag => '<option value="' + esc(tag) + '"' + (f.tag === tag ? ' selected' : '') + '>' + esc(tag) + '</option>').join('') + '</select>') : '') +
      field('Situação', '<select data-filter="status"><option value="">Todas</option><option value="totalmente reservado"' + (f.status === 'totalmente reservado' ? ' selected' : '') + '>Totalmente reservado</option><option value="parcialmente reservado"' + (f.status === 'parcialmente reservado' ? ' selected' : '') + '>Parcialmente reservado</option><option value="encomenda programada"' + (f.status === 'encomenda programada' ? ' selected' : '') + '>Encomenda programada</option><option value="produção e reserva parcial"' + (f.status === 'produção e reserva parcial' ? ' selected' : '') + '>Produção e reserva parcial</option><option value="em produção"' + (f.status === 'em produção' ? ' selected' : '') + '>Em produção</option><option value="aguardando aprovação"' + (f.status === 'aguardando aprovação' ? ' selected' : '') + '>Aguardando aprovação</option><option value="aguardando pagamento"' + (f.status === 'aguardando pagamento' ? ' selected' : '') + '>Aguardando pagamento</option><option value="pago"' + (f.status === 'pago' ? ' selected' : '') + '>Pago</option><option value="cancelado"' + (f.status === 'cancelado' ? ' selected' : '') + '>Cancelado</option><option value="reserva expirada"' + (f.status === 'reserva expirada' ? ' selected' : '') + '>Reserva expirada</option></select>') +
      '<button class="outline" type="button" data-action="clear-filter">Limpar filtros</button></div></section><div class="panel report-summary">' + totalText + '</div><div class="list">' + (rows.map(row => reportCard(row, kind)).join('') || empty('Nenhum resultado encontrado.')) + '</div></section>';
  }
  function recipeViewScreen() {
    const recipe = recipeById()[state.viewRecipe];
    if (!recipe) return '<section class="screen active">' + heading('Receitas', 'Receita não encontrada', 'Ela pode ter sido excluída.') + '<button class="outline" data-route="records:catalog">Voltar ao cardápio</button></section>';
    let metrics = null, costError = '';
    try { metrics = recipeMetrics(recipe); } catch (error) { costError = error.message || 'Não foi possível calcular os custos desta receita.'; }
    const product = ready()[recipe.id];
    const ingredientRows = recipe.items.map(item => {
      const supply = supplies()[item.supplyId];
      const line = metrics?.lines.find(entry => String(entry.supplyId) === String(item.supplyId));
      return '<li><b>' + esc(supply?.name || 'Item removido') + '</b><span>' + qtyText(item.quantity) + ' ' + esc(item.unit || supply?.unit || '') + (line ? ' · ' + money(line.total) : '') + '</span></li>';
    }).join('') || '<li>Sem ingredientes cadastrados.</li>';
    const photoUrl = mediaSource(recipe);
    const photo = photoUrl ? '<img class="recipe-view-image" src="' + esc(photoUrl) + '" alt="' + esc(recipe.name) + '">' : '';
    const financial = metrics
      ? '<section class="recipe-cost-summary view"><div><span>Preço de venda</span><b>' + money(metrics.saleUnitPrice) + '</b></div><div><span>Materiais / lote</span><b>' + money(metrics.materialCost) + '</b></div><div><span>Mão de obra / lote</span><b>' + money(metrics.laborCost) + '</b></div><div><span>Custo / geladinho</span><b>' + money(metrics.unitCost) + '</b></div><div class="recipe-profit"><span>Lucro bruto / geladinho</span><b>' + money(metrics.unitProfit) + '</b><small>' + metrics.margin.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% do preço de venda</small></div>' + (metrics.resaleEnabled ? '<div class="recipe-profit"><span>Revenda: ' + money(metrics.resaleUnitPrice) + ' por unidade</span><b>Lucro na revenda: ' + money(metrics.resaleUnitProfit) + '</b><small>' + metrics.resaleMargin.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% do preço de revenda</small></div>' : '') + '<small>Lucro bruto: preço de venda menos custo dos materiais e mão de obra. O lucro real da empresa também considera despesas e frete no Financeiro.</small></section>'
      : '<section class="panel caution"><b>Não foi possível calcular o custo.</b><p>' + esc(costError) + '</p></section>';
    return '<section class="screen active">' + heading('Cadastros', recipe.name, 'Visualização da receita, do preparo e da rentabilidade por geladinho.') + '<section class="panel recipe-view">' + photo + '<p class="recipe-view-description">' + esc(recipe.description || 'Sem descrição para o cardápio.').replace(/\n/g, '<br>') + '</p><dl><dt>Categoria</dt><dd>' + esc(categoryFor(recipe).name) + '</dd><dt>Rendimento do lote</dt><dd>' + qtyText(recipe.yieldUnits) + ' geladinhos</dd><dt>Estoque produzido</dt><dd>' + qtyText(product?.quantity || 0) + ' un.</dd><dt>Status no cardápio</dt><dd>' + (recipe.active === false ? 'Oculto' : 'Disponível') + '</dd><dt>Disponível para revenda</dt><dd>' + (recipe.resaleEnabled === true ? 'Sim · ' + money(recipe.resaleUnitPrice) + ' por unidade' : 'Não') + '</dd></dl></section>' + financial + '<section class="panel recipe-view"><h2>Ingredientes e embalagens</h2><ul class="recipe-view-items">' + ingredientRows + '</ul></section><section class="panel recipe-view"><h2>Modo de preparo</h2><p class="recipe-preparation">' + esc(recipe.preparation || 'Modo de preparo não cadastrado.').replace(/\n/g, '<br>') + '</p></section><div class="button-row"><button class="primary" data-action="edit-recipe" data-id="' + esc(recipe.id) + '">Editar receita</button><button class="outline" data-route="records:catalog">Voltar ao cardápio</button></div></section>';
  }
  function catalogScreen() {
    const cards = data.recipes.slice().sort((a, b) => a.name.localeCompare(b.name)).map(recipe => {
      const product = ready()[recipe.id];
      const quantity = product ? round(product.quantity) : 0;
      const source = 'Categoria: ' + categoryFor(recipe).name + ' · ' + (product ? 'em estoque: ' + quantity + ' un.' : 'ainda não foi produzido');
      const photoUrl = mediaSource(recipe);
      const photo = photoUrl ? '<div class="customer-preview"><img src="' + esc(photoUrl) + '" alt=""></div>' : '';
      let metrics = null;
      try { metrics = recipeMetrics(recipe); } catch (_) { /* A visualização explicará o item que falta. */ }
      const profit = metrics ? '<p class="recipe-card-profit"><b>Lucro bruto por geladinho:</b> ' + money(metrics.unitProfit) + ' · ' + metrics.margin.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' + (metrics.resaleEnabled ? '<br><b>Revenda:</b> ' + money(metrics.resaleUnitPrice) + ' · lucro ' + money(metrics.resaleUnitProfit) + ' por unidade' : '') + '</p>' : '<p class="form-note">Complete os custos para calcular o lucro por geladinho.</p>';
      return detail(recipe.name, source, money(recipe.saleUnitPrice), recipe.active === false ? 'oculto' : 'ativo', '<p>' + esc(recipe.description || 'Sem descrição para o cliente.').replace(/\n/g, '<br>') + '</p>' + photo + profit + '<p class="form-note">Sabor ativo aparece no cardápio mesmo sem estoque; quando estiver zerado, o cliente vê “esgotado” e não consegue selecionar.</p><div class="details-actions"><button class="secondary" data-action="view-recipe" data-id="' + esc(recipe.id) + '">Visualizar receita</button><button class="outline" data-action="edit-recipe" data-id="' + esc(recipe.id) + '">Editar sabor</button><button class="outline" data-action="toggle-catalog" data-id="' + esc(recipe.id) + '">' + (recipe.active === false ? 'Mostrar no cardápio' : 'Ocultar do cardápio') + '</button><button class="outline danger-button" data-action="delete-recipe" data-id="' + esc(recipe.id) + '">Excluir receita</button></div>');
    }).join('') || empty('Ainda não há sabores cadastrados.');
    return '<section class="screen active">' + heading('Cadastros', 'Cardápio e sabores', 'Cadastre, visualize e edite aqui os sabores que podem ser produzidos. Este é o cardápio usado pelo link do cliente.') + '<div class="isolated-actions"><button class="primary" data-action="new-recipe">Cadastrar novo sabor</button><button class="secondary" data-action="copy-catalog-link">Gerar link para o cliente</button></div><section class="panel"><p class="form-note">Todo sabor ativo aparece no cardápio do cliente. A quantidade disponível vem do Estoque produzido; com zero, ele fica visível como esgotado e sem seleção.</p></section><div class="list">' + cards + '</div></section>';
  }
  function categoryRecipesMarkup(category, entries) {
    const recipes = entries.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    if (!recipes.length) return '<section class="category-recipes empty-category"><p>Nenhum sabor foi cadastrado nesta categoria ainda.</p><button class="primary" data-action="new-recipe-category" data-id="' + esc(category.id) + '">Cadastrar o primeiro sabor</button></section>';
    const rows = recipes.map(recipe => {
      const product = ready()[recipe.id];
      const stock = n(product?.quantity);
      const stockText = stock > 0 ? qtyText(stock) + ' un. prontas' : 'Sem unidades prontas';
      const visibility = recipe.active === false ? 'Oculto do cardápio' : 'No cardápio';
      return '<li><div class="category-recipe-copy"><b>' + esc(recipe.name) + '</b><span>' + money(recipe.saleUnitPrice) + ' · ' + esc(stockText) + '</span></div><div class="category-recipe-meta"><em class="category-visibility ' + (recipe.active === false ? 'hidden' : 'visible') + '">' + visibility + '</em><div class="category-recipe-actions"><button class="secondary" data-action="view-recipe" data-id="' + esc(recipe.id) + '">Ver</button><button class="outline" data-action="edit-recipe" data-id="' + esc(recipe.id) + '">Editar</button></div></div></li>';
    }).join('');
    return '<section class="category-recipes"><div class="category-recipes-heading"><h4>Sabores nesta categoria</h4><button class="outline" data-action="new-recipe-category" data-id="' + esc(category.id) + '">Adicionar sabor</button></div><ul>' + rows + '</ul></section>';
  }
  function categoryScreen() {
    const cards = productCategories().map(category => {
      const recipes = data.recipes.filter(recipe => categoryFor(recipe).id === category.id).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      const active = recipes.filter(recipe => recipe.active !== false).length;
      const names = recipes.length ? 'Sabores: ' + recipes.map(recipe => esc(recipe.name)).join(' · ') : 'Nenhum sabor cadastrado nesta categoria.';
      return detail(category.name, names, active + (active === 1 ? ' ativo' : ' ativos'), 'categoria', '<p class="form-note">Esta categoria organiza os sabores no cardápio do cliente. Ela não altera custo, receita, produção ou estoque.</p>' + categoryRecipesMarkup(category, recipes) + '<div class="details-actions"><button class="outline" data-action="edit-category" data-id="' + esc(category.id) + '">Editar categoria</button><button class="outline danger-button" data-action="delete-category" data-id="' + esc(category.id) + '">Excluir categoria</button></div>');
    }).join('') || empty('Cadastre pelo menos uma categoria para organizar o cardápio.');
    return '<section class="screen active">' + heading('Cadastros', 'Categorias de geladinho', 'Crie, consulte e edite as divisões do cardápio. Cada categoria mostra os sabores, estoque e situação de cada item.') + '<form id="categoryForm" class="panel form-panel"><div class="form-grid two">' + field('Nome da categoria', '<input name="name" required placeholder="Ex.: Geladinho de água">', 'Exemplos iniciais: geladinho de água, geladinho de leite e geladinho gourmet.') + '</div><button class="primary full">Cadastrar categoria</button></form><section class="panel"><p class="form-note">Para excluir uma categoria, primeiro altere as receitas que ainda usam essa categoria. Assim nenhum sabor fica sem identificação.</p></section><div class="list">' + cards + '</div></section>';
  }
  function categoryEditScreen() {
    const category = productCategories().find(item => String(item.id) === String(state.editProductCategory));
    if (!category) return '<section class="screen active">' + empty('Categoria não encontrada.') + '</section>';
    const recipes = data.recipes.filter(recipe => categoryFor(recipe).id === category.id);
    const usedBy = recipes.length;
    return '<section class="screen active">' + heading('Cadastros', 'Editar categoria', 'O novo nome aparece nas receitas e no cardápio, sem alterar custos ou estoque.') + '<form id="categoryEditForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(category.id) + '">' + field('Nome da categoria', '<input name="name" required value="' + esc(category.name) + '">') + '<p class="form-note">Esta categoria está sendo usada por ' + usedBy + (usedBy === 1 ? ' receita.' : ' receitas.') + '</p><div class="button-row"><button class="primary">Salvar alterações</button><button class="outline" type="button" data-route="records:categories">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-category" data-id="' + esc(category.id) + '">Excluir categoria</button></div></form><section class="panel category-members-panel">' + categoryRecipesMarkup(category, recipes) + '</section></section>';
  }
  function orderTagsScreen() {
    const tags = (data.orderTags || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const cards = tags.map(tag => {
      const usage = data.orders.filter(order => (order.tags || []).includes(tag.name)).length;
      return detail(tag.name, usage + (usage === 1 ? ' pedido usa esta tag.' : ' pedidos usam esta tag.'), '', tag.active === false ? 'inativa' : 'ativa', '<div class="details-actions"><button class="outline" data-action="toggle-order-tag" data-id="' + esc(tag.id) + '">' + (tag.active === false ? 'Ativar' : 'Desativar') + '</button><button class="outline danger-button" data-action="delete-order-tag" data-id="' + esc(tag.id) + '">Excluir</button></div>');
    }).join('') || empty('Cadastre tags como cidades, rotas ou prioridades. Ex.: Jundiaí, Thermas ou rota sexta.');
    return '<section class="screen active">' + heading('Cadastros', 'Tags de pedidos', 'Crie as etiquetas que a equipe usa para organizar pedidos, entregas e relatórios.') + '<form id="orderTagForm" class="panel form-panel"><div class="form-grid two">' + field('Nome da tag', '<input name="name" required placeholder="Ex.: Jundiaí">', 'Depois ela aparece como sugestão em Novo pedido e nos filtros.') + '</div><button class="primary full">Cadastrar tag</button></form><div class="list">' + cards + '</div></section>';
  }
  function supplierScreen() {
    const cards = data.suppliers.slice().sort((a, b) => a.name.localeCompare(b.name)).map(item => detail(item.name, esc(item.note || 'Sem observação'), '', 'fornecedor', '<div class="details-actions"><button class="outline" data-action="edit-supplier" data-id="' + esc(item.id) + '">Editar</button><button class="outline danger-button" data-action="delete-supplier" data-id="' + esc(item.id) + '">Excluir</button></div>')).join('') || empty('Nenhum fornecedor cadastrado.');
    return '<section class="screen active">' + heading('Cadastros', 'Fornecedores', 'Cadastre onde você compra para identificar preços e últimas compras.') + '<form id="supplierForm" class="panel form-panel"><div class="form-grid two">' + field('Nome do fornecedor', '<input name="name" required placeholder="Ex.: Tenda">') + field('Contato / observação', '<input name="note" placeholder="Ex.: WhatsApp, bairro ou condição de compra">') + '</div><button class="primary full">Salvar fornecedor</button></form><div class="list">' + cards + '</div></section>';
  }
  function supplierEditScreen() {
    const item = data.suppliers.find(supplier => String(supplier.id) === String(state.editSupplier));
    if (!item) return '<section class="screen active">' + empty('Fornecedor não encontrado.') + '</section>';
    return '<section class="screen active">' + heading('Cadastros', 'Editar fornecedor', 'Altere todas as informações de uma vez.') + '<form id="supplierEditForm" class="panel form-panel"><input type="hidden" name="id" value="' + esc(item.id) + '"><div class="form-grid two">' + field('Nome do fornecedor', '<input name="name" required value="' + esc(item.name) + '">') + field('Contato / observação', '<input name="note" value="' + esc(item.note || '') + '">') + '</div><div class="button-row"><button class="primary">Salvar todas as alterações</button><button class="outline" type="button" data-route="records:suppliers">Cancelar</button><button class="outline danger-button" type="button" data-action="delete-supplier" data-id="' + esc(item.id) + '">Excluir</button></div></form></section>';
  }
  function purchaseHistory(item) {
    if (!item) return [];
    const recorded = data.purchases.filter(purchase => String(purchase.supplyId) === String(item.id));
    const source = recorded.length ? recorded : (item.movements || []).filter(move => move.kind === 'Compra');
    return source.map(entry => {
      const quantity = n(entry.quantity);
      const total = n(entry.total);
      const unitPrice = n(entry.unitPrice) || (quantity > 0 ? round(total / quantity) : 0);
      return {
        id: entry.id || uid(), date: entry.date || '', quantity, total, unitPrice,
        supplierId: entry.supplierId || '', supplierName: entry.supplierName || item.lastSupplierName || 'Fornecedor não informado',
        paymentMethod: entry.paymentMethod || '',
        lotNumber: Math.max(0, Math.floor(n(entry.lotNumber))),
        lotCode: String(entry.lotCode || (n(entry.lotNumber) > 0 ? 'Lote ' + Math.floor(n(entry.lotNumber)) : '')),
        expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(entry.expiryDate || '')) ? String(entry.expiryDate) : '',
        expiryNotApplicable: entry.expiryNotApplicable === true || (!entry.expiryDate && entry.expiryNotApplicable !== false)
      };
    }).filter(entry => entry.quantity > 0 && entry.unitPrice >= 0).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  function purchaseStats(item) {
    const history = purchaseHistory(item);
    const priced = history.filter(entry => entry.unitPrice > 0);
    const quantity = priced.reduce((sum, entry) => sum + entry.quantity, 0);
    const total = priced.reduce((sum, entry) => sum + entry.total, 0);
    const lowestEntry = priced.slice().sort((a, b) => a.unitPrice - b.unitPrice || String(b.date).localeCompare(String(a.date)))[0] || null;
    const highestEntry = priced.slice().sort((a, b) => b.unitPrice - a.unitPrice || String(b.date).localeCompare(String(a.date)))[0] || null;
    const suppliers = Object.values(priced.reduce((groups, entry) => {
      const key = entry.supplierId || entry.supplierName;
      if (!groups[key]) groups[key] = { name: entry.supplierName, purchases: [], quantity: 0, total: 0 };
      groups[key].purchases.push(entry);
      groups[key].quantity += entry.quantity;
      groups[key].total += entry.total;
      return groups;
    }, {})).map(group => ({
      ...group,
      average: group.quantity ? round(group.total / group.quantity) : 0,
      lowest: Math.min(...group.purchases.map(entry => entry.unitPrice)),
      latest: group.purchases.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
    })).sort((a, b) => a.lowest - b.lowest || a.name.localeCompare(b.name, 'pt-BR'));
    return { history, priced, quantity, total, latest: history[0] || null, lowestEntry, highestEntry, weightedAverage: quantity ? round(total / quantity) : 0, suppliers };
  }
  function priceDecision(stats, proposedPrice, plannedQuantity) {
    if (!(proposedPrice > 0) || !stats.lowestEntry) return null;
    const best = stats.lowestEntry.unitPrice;
    const difference = round(proposedPrice - best);
    const percentage = best > 0 ? round(difference / best * 100) : 0;
    const amount = plannedQuantity > 0 ? round(difference * plannedQuantity) : 0;
    let level = 'neutral';
    let title = 'Preço dentro do histórico';
    if (difference <= 0) { level = 'good'; title = difference < 0 ? 'Melhor preço já registrado' : 'Empata com o melhor preço registrado'; }
    else if (proposedPrice <= stats.weightedAverage) { level = 'good'; title = 'Abaixo da sua média histórica'; }
    else if (stats.highestEntry && proposedPrice > stats.highestEntry.unitPrice) { level = 'warn'; title = 'Maior preço já registrado'; }
    else { level = 'warn'; title = 'Acima da sua média histórica'; }
    return { best, difference, percentage, amount, level, title };
  }
  function toolsScreen() {
    if (state.screen === 'tools-capacity') {
      const recipe = recipeById()[state.capacityRecipe];
      let result = 'Escolha a receita para descobrir quantos lotes e geladinhos podem ser produzidos.';
      if (recipe) {
        try {
          const computed = window.GelatosCore.recipeCost(recipe, supplies());
          const capacities = computed.lines.map(line => ({ name: supplies()[line.supplyId].name, batches: Math.floor(n(supplies()[line.supplyId].quantity) / n(line.quantity)) }));
          const maxBatches = Math.max(0, Math.min(...capacities.map(item => item.batches)));
          result = '<strong>É possível fazer ' + maxBatches + ' lote(s), ou ' + round(maxBatches * n(recipe.yieldUnits)) + ' geladinhos.</strong><span>Item que limita: ' + esc(capacities.sort((a, b) => a.batches - b.batches)[0]?.name || '—') + '.</span>';
        } catch (error) { result = '<strong>Complete a receita primeiro.</strong><span>' + esc(error.message) + '</span>'; }
      }
      return '<section class="screen active">' + heading('Ferramentas', 'Produção possível', 'Veja o máximo que pode produzir com o estoque atual.') + '<form id="capacityForm" class="panel form-panel">' + field('Receita', '<select name="recipeId">' + options(data.recipes, state.capacityRecipe || '') + '</select>') + '<button class="primary full">Calcular produção possível</button></form><div class="capacity-result">' + result + '</div></section>';
    }
    const item = supplies()[state.compareSupply];
    const price = n(state.comparePrice);
    const plannedQuantity = n(state.compareQuantity);
    const stats = purchaseStats(item);
    const decision = priceDecision(stats, price, plannedQuantity);
    const summary = item && stats.priced.length
      ? '<section class="purchase-metrics"><div><span>Última compra</span><b>' + money(stats.latest.unitPrice) + '</b><small>' + brDate(stats.latest.date) + ' · ' + esc(stats.latest.supplierName) + '</small></div><div><span>Menor preço</span><b>' + money(stats.lowestEntry.unitPrice) + '</b><small>' + esc(stats.lowestEntry.supplierName) + ' · ' + brDate(stats.lowestEntry.date) + '</small></div><div><span>Média das compras</span><b>' + money(stats.weightedAverage) + '</b><small>média ponderada por quantidade</small></div><div><span>Maior preço</span><b>' + money(stats.highestEntry.unitPrice) + '</b><small>' + esc(stats.highestEntry.supplierName) + ' · ' + brDate(stats.highestEntry.date) + '</small></div><div><span>Custo do estoque atual</span><b>' + money(item.averageUnitCost) + '</b><small>média do que ainda está armazenado</small></div><div><span>Histórico</span><b>' + stats.priced.length + '</b><small>' + stats.suppliers.length + (stats.suppliers.length === 1 ? ' fornecedor' : ' fornecedores') + ' comparados</small></div></section>'
      : item ? '<section class="panel caution"><b>Ainda não há compras com preço para comparar.</b><p>Lance a compra deste item com quantidade e total pago. A partir da primeira compra, esta tela mostrará o histórico e a melhor oferta.</p></section>' : '<section class="panel"><p>Escolha um ingrediente ou insumo para consultar o histórico de compras.</p></section>';
    const decisionMarkup = decision
      ? '<section class="price-decision ' + decision.level + '"><strong>' + esc(decision.title) + '</strong><span>Preço visto: ' + money(price) + ' / ' + esc(item.unit) + ' · melhor registrado: ' + money(decision.best) + ' / ' + esc(item.unit) + '.</span><b>' + (decision.difference <= 0 ? 'Economia de ' + money(Math.abs(decision.difference)) + ' por ' + esc(item.unit) : 'Diferença de ' + money(decision.difference) + ' por ' + esc(item.unit) + ' (' + decision.percentage.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% acima do melhor preço)') + '</b>' + (plannedQuantity > 0 ? '<small>' + (decision.amount > 0 ? 'Para ' + qtyText(plannedQuantity) + ' ' + esc(item.unit) + ', custará ' + money(decision.amount) + ' a mais que a melhor compra registrada.' : 'Para ' + qtyText(plannedQuantity) + ' ' + esc(item.unit) + ', a economia estimada é de ' + money(Math.abs(decision.amount)) + ' em relação à melhor compra registrada.') + '</small>' : '') + '</section>'
      : '<section class="comparison-result"><strong>Consulta de mercado</strong><span>Informe o preço que encontrou para saber se vale a pena comprar.</span></section>';
    const supplierRows = stats.suppliers.length ? '<section class="panel price-history"><h2>Por fornecedor</h2><div class="price-table">' + stats.suppliers.map(supplier => '<div><span><b>' + esc(supplier.name) + '</b><small>' + supplier.purchases.length + (supplier.purchases.length === 1 ? ' compra' : ' compras') + ' · última em ' + brDate(supplier.latest.date) + '</small></span><span>Melhor: <b>' + money(supplier.lowest) + '</b><small>Média: ' + money(supplier.average) + '</small></span></div>').join('') + '</div></section>' : '';
    const historyRows = stats.history.length ? '<section class="panel price-history"><h2>Histórico de compras</h2><p class="form-note">A comparação é válida quando a unidade de medida é a mesma para esse item.</p><div class="price-table">' + stats.history.slice(0, 15).map(entry => '<div><span><b>' + brDate(entry.date) + '</b><small>' + esc(entry.supplierName) + ' · ' + qtyText(entry.quantity) + ' ' + esc(item.unit) + '</small></span><span><b>' + money(entry.unitPrice) + ' / ' + esc(item.unit) + '</b><small>Total: ' + money(entry.total) + '</small></span></div>').join('') + '</div></section>' : '';
    return '<section class="screen active">' + heading('Ferramentas', 'Preços e compras', 'Consulte o histórico antes de comprar e veja onde vocês pagaram menos por cada item.') + '<form id="compareForm" class="panel form-panel"><div class="form-grid two">' + field('Item', '<select name="supplyId">' + options(data.supplies.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), state.compareSupply || '') + '</select>', 'Escolha o mesmo item e unidade cadastrados no estoque.') + field('Preço visto (R$) por ' + esc(item?.unit || 'unidade'), '<input name="unitPrice" inputmode="decimal" value="' + esc(state.comparePrice || '') + '" placeholder="Ex.: 2,99">', 'Preço de uma unidade, não o total da compra.') + field('Quantidade que pretende comprar', '<input name="quantity" inputmode="decimal" value="' + esc(state.compareQuantity || '') + '" placeholder="Opcional">', 'Usamos este campo para mostrar quanto você economiza ou paga a mais no total.') + '</div><button class="primary full">Analisar preço</button></form>' + summary + decisionMarkup + supplierRows + historyRows + '</section>';
  }
  function deliveryZoneRows(value) {
    return String(value || '').split(/\r?\n/).map(line => {
      const [city, fee = '', deliveryCost = '', rule = ''] = line.split('|');
      return { city: String(city || '').trim(), fee: String(fee || '').trim(), deliveryCost: String(deliveryCost || '').trim(), requiresThermasAddress: String(rule || '').trim().toLocaleLowerCase('pt-BR') === 'thermas' || /(thermas|santa\s*b[aá]rbara\s*resort)/i.test(String(city || '')) };
    }).filter(row => row.city || row.fee || row.deliveryCost);
  }
  function defaultDeliveryDraft() {
    return {
      deliveryModes: data.settings.deliveryModes || 'Retirada,Entrega',
      pickupAddress: data.settings.pickupAddress || '',
      freeDeliveryMinValue: data.settings.freeDeliveryMinValue || '',
      freeDeliveryMinItems: data.settings.freeDeliveryMinItems || '',
      creditFeePercent: data.settings.creditFeePercent || '',
      debitFeePercent: data.settings.debitFeePercent || '',
      reservationMinutes: data.settings.reservationMinutes || '20',
      zones: deliveryZoneRows(data.settings.deliveryZones)
    };
  }
  function deliveryDraftFromForm(form) {
    if (!form) return state.deliveryDraft || defaultDeliveryDraft();
    const f = form.elements;
    return {
      deliveryModes: f.deliveryModes.value,
      pickupAddress: f.pickupAddress.value,
      freeDeliveryMinValue: f.freeDeliveryMinValue.value,
      freeDeliveryMinItems: f.freeDeliveryMinItems.value,
      creditFeePercent: f.creditFeePercent.value,
      debitFeePercent: f.debitFeePercent.value,
      reservationMinutes: f.reservationMinutes.value,
      zones: Array.from(form.querySelectorAll('[data-delivery-zone]')).map(row => ({
        city: row.querySelector('[data-zone-city]')?.value.trim() || '',
        fee: row.querySelector('[data-zone-fee]')?.value.trim() || '',
        deliveryCost: row.querySelector('[data-zone-cost]')?.value.trim() || '',
        requiresThermasAddress: Boolean(row.querySelector('[data-zone-thermas]')?.checked)
      }))
    };
  }
  function deliveryZoneFields(draft) {
    const rows = draft.zones.length ? draft.zones : [{ city: '', fee: '', deliveryCost: '', requiresThermasAddress: false }];
    return '<section class="delivery-zones"><h2>Locais, frete e custo da entrega</h2><p class="form-note">O frete é o valor que o cliente paga. O custo é o que a empresa paga ao entregador; deixe em branco se não houver custo fixo.</p>' + rows.map((row, index) => '<div class="delivery-zone-row" data-delivery-zone><label>Cidade ou bairro<input data-zone-city="' + index + '" value="' + esc(row.city) + '" placeholder="Ex.: Thermas ou Águas do Centro"></label><label>Frete cobrado (R$)<input data-zone-fee="' + index + '" inputmode="decimal" value="' + esc(row.fee) + '" placeholder="Ex.: 5,00"></label><label>Custo da entrega (R$)<input data-zone-cost="' + index + '" inputmode="decimal" value="' + esc(row.deliveryCost) + '" placeholder="Ex.: 3,00"></label><label class="zone-rule"><input type="checkbox" data-zone-thermas="' + index + '"' + (row.requiresThermasAddress ? ' checked' : '') + '> Pedir Gleba, quadra, lote, rua e nº</label><button class="line-remove" type="button" data-action="remove-delivery-zone" data-index="' + index + '" aria-label="Remover local">×</button></div>').join('') + '<button class="outline full" type="button" data-action="add-delivery-zone">+ Adicionar cidade ou bairro</button></section>';
  }
  function catalogDateKey(date) { return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'); }
  function catalogAvailabilityCalendar() {
    const selected = new Set(Array.isArray(data.settings.catalogOpenDates) ? data.settings.catalogOpenDates : []);
    const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const month = new Date(today() + 'T12:00:00');
    const calendars = [0, 1, 2].map(offset => {
      const cursor = new Date(month.getFullYear(), month.getMonth() + offset, 1, 12);
      const first = cursor.getDay();
      const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
      const blanks = Array.from({ length: first }, () => '<span class="catalog-calendar-blank"></span>').join('');
      const entries = Array.from({ length: days }, (_, index) => {
        const date = new Date(cursor.getFullYear(), cursor.getMonth(), index + 1, 12);
        const key = catalogDateKey(date);
        const active = selected.has(key);
        const todayDate = key === today();
        return '<button type="button" class="catalog-calendar-day' + (active ? ' selected' : '') + (todayDate ? ' today' : '') + '" data-action="toggle-catalog-date" data-date="' + key + '" aria-pressed="' + active + '" aria-label="' + brDate(key) + '">' + (index + 1) + '</button>';
      }).join('');
      return '<section class="catalog-month"><h3>' + cursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) + '</h3><div class="catalog-calendar-weekdays">' + weekdays.map(label => '<span>' + label + '</span>').join('') + '</div><div class="catalog-calendar-grid">' + blanks + entries + '</div></section>';
    }).join('');
    return '<section class="panel nested-panel catalog-availability"><h2>Dias abertos para pedidos</h2><p class="form-note">Toque em cada data que o cardápio poderá receber pedidos. Datas sem marcação exibem uma mensagem bonita de produção, sem mostrar valores ou carrinho.</p><input type="hidden" name="catalogOpenDates" value="' + esc(Array.from(selected).sort().join(',')) + '"><div class="catalog-calendar-legend"><span><i class="selected"></i> aberto para pedidos</span><span><i></i> em produção / fechado</span></div><div class="catalog-calendar-months">' + calendars + '</div></section>';
  }
  function settingsScreen() {
    const section = state.screen.replace('settings-', '');
    if (section === 'cloud') {
      const signedIn = window.GelatosCloud?.hasSession();
      const synced = cloudRevision !== null && !cloudDirty && !cloudLastError;
      const authError = state.cloudAuthError ? '<p class="auth-error" role="alert">' + esc(state.cloudAuthError) + '</p>' : '';
      const authLogo = '<img class="auth-logo" src="' + esc(homeLogo()) + '" alt="Gelatos Lele">';
      if (window.GelatosCloud?.isPasswordRecovery?.() || state.cloudAuthView === 'update-password') {
        return '<section class="auth-screen"><div class="auth-card">' + authLogo + '<form id="cloudPasswordUpdateForm" class="auth-form"><h1>Nova senha</h1><label>Nova senha<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>Confirmar nova senha<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></label>' + authError + '<button class="primary full">Salvar nova senha</button></form></div></section>';
      }
      if (!signedIn && state.cloudAuthView === 'reset') {
        return '<section class="auth-screen"><div class="auth-card">' + authLogo + '<div class="auth-form"><h1>Redefinir senha</h1><p class="auth-note">Para proteger os dados da empresa, peça à proprietária para criar uma nova senha em Configurações › Equipe e acessos.</p><button class="primary full" type="button" data-action="cloud-auth-signin">Voltar para entrar</button></div></div></section>';
      }
      if (!signedIn && state.cloudAuthView === 'migration') {
        return '<section class="auth-screen"><div class="auth-card">' + authLogo + '<form id="cloudMigrationForm" class="auth-form"><h1>Migrar empresa</h1><p class="auth-note">Faça isto somente no celular que já tem os cadastros corretos. A cópia atual será levada para a Cloudflare sem apagar o Supabase.</p><label>Seu e-mail de acesso<input name="email" type="email" autocomplete="email" required value="' + esc(state.cloudAuthEmail) + '" placeholder="voce@exemplo.com"></label><label>Nova senha da empresa<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>Confirmar nova senha<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required></label><label>Código de migração<input name="activationCode" autocomplete="off" required placeholder="Código recebido no atendimento"></label>' + authError + '<button class="primary full">Migrar dados para a nova nuvem</button><button class="auth-link" type="button" data-action="cloud-auth-signin">Voltar para entrar</button></form></div></section>';
      }
      const hasLocalCompanyData = [data.recipes, data.supplies, data.orders, data.productions, data.purchases, data.expenses].some(list => Array.isArray(list) && list.length);
      if (!signedIn) return '<section class="auth-screen"><div class="auth-card">' + authLogo + '<form id="cloudAuthForm" class="auth-form"><h1>Entrar</h1><label>E-mail<input name="email" type="email" autocomplete="email" required value="' + esc(state.cloudAuthEmail) + '" placeholder="voce@exemplo.com"></label><label>Senha<input name="password" type="password" autocomplete="current-password" minlength="8" required></label>' + authError + '<button class="primary full">Entrar</button><button class="auth-link" type="button" data-action="cloud-auth-reset">Esqueci minha senha</button>' + (window.GelatosCloud?.hasLegacySession?.() || hasLocalCompanyData ? '<button class="auth-link" type="button" data-action="cloud-auth-migration">Migrar dados deste celular</button>' : '') + '</form></div></section>';
      const cloudStatus = cloudDirty
        ? '<p class="form-note"><b>Aguardando envio:</b> esta alteração está segura neste celular e será enviada assim que a nuvem responder.</p>'
        : cloudLastError
          ? '<p class="form-note">' + esc(cloudLastError) + '</p>'
          : cloudLastSuccessAt
            ? '<p class="form-note">Última sincronização confirmada: ' + esc(brDateTime(cloudLastSuccessAt)) + '.</p>'
            : cloudLastReadAt
              ? '<p class="form-note">Nuvem acessível; aguardando a primeira confirmação desta abertura.</p>'
              : '<p class="form-note">Conferindo a nuvem…</p>';
      const cloudHelp = cloudRevision !== null
        ? '<section class="panel"><p>Antes de abrir o sistema, este celular confere a cópia mais recente. Alterações pendentes ficam guardadas mesmo se o app for fechado; quando a internet voltar, elas são enviadas e conciliadas com o outro celular.</p><div class="button-row"><button class="secondary" data-action="cloud-refresh">Atualizar agora</button><button class="outline" data-action="cloud-auth-change-password">Trocar minha senha</button><button class="outline" data-action="cloud-signout">Sair deste celular</button></div></section>'
        : '<section class="panel caution"><b>Não foi possível confirmar a empresa agora.</b><p>Você pode consultar a cópia deste celular, mas só movimente estoque quando a conexão voltar e o status ficar sincronizado.</p><div class="button-row"><button class="secondary" data-action="cloud-refresh">Tentar novamente</button><button class="outline" data-action="cloud-signout">Sair deste celular</button></div></section>';
      return '<section class="screen active">' + heading('Configurações', 'Nuvem e sincronização', synced ? 'Sua empresa está sincronizada. Alterações feitas em um celular aparecem no outro.' : cloudDirty ? 'Há uma alteração guardada neste celular aguardando confirmação da nuvem.' : 'Confira a conexão antes de movimentar estoque em mais de um celular.') + '<section class="panel"><h2>Acesso conectado</h2><p>' + esc(window.GelatosCloud.email() || 'E-mail conectado') + '</p><span class="badge ' + (synced ? 'paid' : 'pending') + '">' + (synced ? 'sincronizado' : cloudDirty ? 'aguardando envio' : 'verificar conexão') + '</span>' + cloudStatus + '</section>' + cloudHelp + '</section>';
    }
    if (section === 'notifications') {
      const supported = typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
      const permission = typeof Notification === 'undefined' ? 'indisponível' : Notification.permission;
      const permissionText = permission === 'granted' ? 'Permitida' : permission === 'denied' ? 'Bloqueada' : permission === 'default' ? 'Ainda não permitida' : permission;
      const status = !supported ? '<p class="form-note">Este navegador não oferece notificações push. Abra o aplicativo instalado pelo Chrome neste celular.</p>' : permission === 'denied' ? '<p class="form-note">As notificações foram bloqueadas pelo celular. Abra as permissões do app no Android e permita notificações.</p>' : '<p class="form-note">Ative somente no celular que deve receber o aviso de novo pedido. Pedidos continuam sendo salvos mesmo se a notificação não puder ser entregue.</p>';
      return '<section class="screen active">' + heading('Configurações', 'Notificações de pedidos', 'Receba um alerta com vibração quando um cliente concluir um pedido pelo cardápio.') + '<section class="panel"><h2>Celular que recebe os alertas</h2>' + status + '<dl><dt>Permissão neste celular</dt><dd>' + esc(permissionText) + '</dd><dt>Como funciona</dt><dd>Pedido do cardápio → notificação → abre Controle de pedidos</dd></dl><div class="button-row"><button class="primary" data-action="enable-push-notifications"' + (supported && permission !== 'denied' ? '' : ' disabled') + '>Ativar neste celular</button><button class="secondary" data-action="test-push-notifications"' + (supported && permission === 'granted' ? '' : ' disabled') + '>Testar aviso da nuvem</button><button class="outline" data-action="disable-push-notifications"' + (supported ? '' : ' disabled') + '>Desativar neste celular</button></div><p class="form-note">Este teste vem da nuvem, exatamente como um pedido do cardápio. Não é um aviso criado pelo próprio celular. O sistema não envia alerta para pedidos criados manualmente por vocês.</p></section></section>';
    }
    if (section === 'team') {
      const members = Array.isArray(state.teamMembers) ? state.teamMembers : [];
      const list = members.length
        ? '<div class="list">' + members.map(member => detail(member.email || 'Conta sem e-mail', member.role === 'owner' ? 'Proprietária' : member.role === 'manager' ? 'Gestão' : member.role === 'production' ? 'Produção' : member.role === 'sales' ? 'Vendas' : 'Consulta', '', 'acesso', member.role === 'owner' ? '<p class="form-note">A proprietária mantém o controle total da empresa.</p>' : '<div class="details-actions"><button class="outline danger-button" data-action="remove-member" data-id="' + esc(member.userId) + '">Remover acesso</button></div>')).join('') + '</div>'
        : '<section class="panel"><p>Nenhum acesso adicional cadastrado ainda.</p></section>';
      return '<section class="screen active">' + heading('Configurações', 'Equipe e acessos', 'Crie o acesso de cada pessoa uma vez. Apenas a proprietária pode incluir ou remover pessoas.') + '<form id="teamMemberForm" class="panel form-panel">' + field('E-mail da pessoa', '<input name="email" type="email" required autocomplete="email" placeholder="pessoa@exemplo.com">') + field('Senha provisória', '<input name="password" type="password" required autocomplete="new-password" minlength="8" placeholder="Pelo menos 8 caracteres">', 'Compartilhe esta senha apenas com a pessoa. Ela poderá trocá-la depois de entrar.') + field('Papel inicial', '<select name="role"><option value="manager">Gestão</option><option value="production">Produção</option><option value="sales">Vendas</option><option value="viewer">Consulta</option></select>', 'Gestão pode alterar dados; os demais papéis ficam preparados para permissões específicas.') + '<button class="primary full">Criar acesso</button></form>' + (state.teamError ? '<section class="panel caution"><b>Não foi possível atualizar a equipe.</b><p>' + esc(state.teamError) + '</p></section>' : '') + '<section class="panel"><h2>Pessoas com acesso</h2><p class="form-note">Cada pessoa deve usar seu próprio e-mail e senha. Não compartilhem a senha da proprietária.</p></section>' + list + '</section>';
    }
    if (section === 'appearance') {
      return '<section class="screen active">' + heading('Configurações', 'Logo do app', 'Troque separadamente a logo da tela inicial e a logo do cabeçalho.') + '<form id="appearanceForm" class="panel form-panel">' +
        field('Logo inicial do app', '<input name="homeLogo" type="file" accept="image/*">', 'Aparece centralizada na tela inicial. Se não escolher arquivo, a marca atual será mantida.') +
        '<p class="form-note">A imagem padrão não possui fundo. Use preferencialmente um PNG com fundo transparente.</p>' +
        field('Logo do cabeçalho e menu', '<input name="headerLogo" type="file" accept="image/*">', 'Aparece no alto do app e no menu lateral.') +
        '<div class="button-row"><button class="primary">Salvar logos</button><button class="outline" type="button" data-action="restore-default-logos">Usar logo padrão</button></div></form></section>';
    }
    if (section === 'message') {
      return '<section class="screen active">' + heading('Configurações', 'Mensagem e Pix', 'Personalize a confirmação enviada depois que um pedido é criado.') + '<form id="messageForm" class="panel form-panel">' +
        field('Chave Pix', '<input name="pixKey" value="' + esc(data.settings.pixKey) + '" placeholder="Telefone, e-mail ou chave aleatória">', 'Será incluída no final da mensagem de confirmação.') +
        field('Mensagem do WhatsApp', '<textarea name="whatsappTemplate" rows="9">' + esc(data.settings.whatsappTemplate) + '</textarea>', 'Campos que você pode usar: {nome}, {itens}, {total}, {pix} e {data_entrega}. Em pedido de um sabor, {itens} mostra somente quantidade e sabor; em pedidos com mais sabores, mostra também o total de cada linha.') +
        '<section class="message-fields"><h2>Campos disponíveis</h2><button type="button" data-action="info" data-info-title="Campo {nome}" data-info-text="Nome do cliente informado no pedido.">{nome}</button><button type="button" data-action="info" data-info-title="Campo {itens}" data-info-text="Lista dos sabores e quantidades. Em pedido com mais de um sabor, inclui o total de cada linha.">{itens}</button><button type="button" data-action="info" data-info-title="Campo {total}" data-info-text="Valor total de todo o pedido.">{total}</button><button type="button" data-action="info" data-info-title="Campo {pix}" data-info-text="Chave Pix cadastrada nesta tela.">{pix}</button><button type="button" data-action="info" data-info-title="Campo {data_entrega}" data-info-text="Na encomenda, mostra a data combinada. Nos demais pedidos, mostra a data do pedido.">{data_entrega}</button></section><button class="primary full">Salvar mensagem</button></form></section>';
    }
    if (section === 'catalog') {
      const link = catalogLink();
      return '<section class="screen active">' + heading('Configurações', 'Cardápio do cliente', 'Configure as informações do link que mostra os sabores cadastrados em Cadastros › Cardápio / sabores.') + '<form id="catalogSettingsForm" class="panel form-panel">' +
        field('Nome exibido no cardápio', '<input name="catalogName" value="' + esc(data.settings.catalogName || 'Gelatos Lele') + '" placeholder="Ex.: Gelatos Lele">', 'Título que o cliente vê no topo do cardápio.') +
        field('Logo exibida no cardápio', '<input name="catalogLogo" type="file" accept="image/*">', 'Opcional. Se não escolher uma imagem, o cardápio usa a logo do cabeçalho; se ela também não existir, usa a marca padrão.') +
        field('Texto de apresentação', '<textarea name="catalogIntro" rows="3">' + esc(data.settings.catalogIntro || '') + '</textarea>', 'O cliente lê este texto ao abrir o cardápio.') +
        field('WhatsApp do botão flutuante', '<input name="catalogPhone" inputmode="tel" value="' + esc(data.settings.catalogPhone || '') + '" placeholder="Ex.: 5511999999999">', 'Aparece no canto inferior direito do cardápio do cliente. Informe com DDD; se não escrever 55, o sistema acrescenta o código do Brasil automaticamente.') +
        field('Endereço / instruções', '<textarea name="businessAddress" rows="3">' + esc(data.settings.businessAddress || '') + '</textarea>', 'Ex.: retirada no endereço, horário ou taxa de entrega.') +
        catalogAvailabilityCalendar() +
        '<section class="panel nested-panel"><h2>Encomendas agendadas</h2><p class="form-note">Ao receber uma encomenda, o sistema separa imediatamente os sabores que já existem no estoque. Só o saldo que falta entra na produção pendente.</p><label class="catalog-switch"><input name="scheduledEnabled" type="checkbox"' + (data.settings.scheduledEnabled !== false ? ' checked' : '') + '> Permitir encomendas no cardápio</label><div class="form-grid two">' + field('Prazo mínimo (dias)', '<input name="scheduledLeadDays" inputmode="numeric" value="' + esc(data.settings.scheduledLeadDays || '2') + '" placeholder="Ex.: 2">', 'O cliente só poderá escolher datas a partir deste número de dias. O mínimo do sistema é 2 dias.') + field('Limite por data (geladinhos)', '<input name="scheduledMaxItemsPerDay" inputmode="decimal" value="' + esc(data.settings.scheduledMaxItemsPerDay || '') + '" placeholder="Deixe em branco para não limitar">', 'Evita aceitar mais encomendas do que a produção comporta em um mesmo dia. Conta apenas o que ainda precisa ser produzido para a data.') + '</div></section>' +
        '<button class="primary full">Salvar informações do cardápio</button></form><section class="panel"><h2>Imagens leves para o cardápio</h2><p>Fotos e logos grandes aumentam o tráfego da nuvem. Esta ação diminui as imagens já cadastradas, sem mexer em estoque, pedidos ou valores.</p><button class="secondary full" type="button" data-action="optimize-catalog-images">Otimizar fotos e logos atuais</button>' + (hasMediaStorage() ? '<hr><h3>Mover imagens para o armazenamento econômico</h3><p class="form-note">Faz uma única migração das fotos e logos antigas. O sistema só remove a cópia antiga depois de conferir que a imagem abriu no novo armazenamento.</p><button class="primary full" type="button" data-action="migrate-catalog-media">Migrar fotos e logos agora</button><button class="outline full" type="button" data-action="recover-catalog-media">Recuperar fotos e logos da cópia segura</button><p class="form-note">Use a recuperação somente se alguma foto ou logo não aparecer. Ela busca apenas as imagens na cópia diária da nuvem; estoque, pedidos e financeiro não são alterados.</p>' : '') + '</section><section class="panel"><h2>Link para enviar ao cliente</h2><p>Pronta entrega mostra somente o que já foi produzido. Encomenda mostra os sabores ativos, pede uma data com o prazo mínimo e já separa o estoque que estiver pronto.</p><div class="customer-link"><input readonly value="' + esc(link) + '"><button class="secondary" type="button" data-action="copy-catalog-link">Copiar link</button></div><div class="button-row"><button class="outline" type="button" data-action="open-catalog-management">Abrir para conferir</button></div><p class="form-note">Use “Abrir para conferir” no celular de gestão: o botão “Voltar à gestão” aparecerá somente nessa abertura. O link copiado continua sendo a versão limpa para o cliente.</p><p class="form-note">Com a nuvem ativada, os pedidos entram diretamente no Controle de pedidos.</p></section></section>';
    }
    if (section === 'delivery') {
      const draft = state.deliveryDraft || (state.deliveryDraft = defaultDeliveryDraft());
      return '<section class="screen active">' + heading('Configurações', 'Frete e entrega', 'Crie os locais de entrega e o respectivo frete. O cliente escolhe um local no cardápio e o total é calculado na hora.') + '<form id="deliverySettingsForm" class="panel form-panel">' +
        field('Formas de receber', '<input name="deliveryModes" value="' + esc(draft.deliveryModes) + '">', 'Separe as opções por vírgula. Ex.: Retirada,Entrega.') +
        field('Endereço para retirada', '<textarea name="pickupAddress" rows="3" placeholder="Ex.: Rua das Flores, 123 — Centro">' + esc(draft.pickupAddress) + '</textarea>', 'Aparece ao cliente somente quando ele escolher Retirada. Inclua endereço, horário e ponto de referência se desejar.') +
        deliveryZoneFields(draft) +
        '<section class="panel nested-panel"><h2>Taxas de cartão</h2><p class="form-note">Essas taxas são descontadas do lucro e do saldo esperado de Crédito/Débito. Deixe em branco ou zero se não quiser calcular agora.</p><div class="form-grid two">' + field('Taxa de crédito (%)', '<input name="creditFeePercent" inputmode="decimal" value="' + esc(draft.creditFeePercent) + '" placeholder="Ex.: 3,49">') + field('Taxa de débito (%)', '<input name="debitFeePercent" inputmode="decimal" value="' + esc(draft.debitFeePercent) + '" placeholder="Ex.: 1,99">') + '</div></section>' +
        field('Tempo da reserva do cliente (minutos)', '<input name="reservationMinutes" inputmode="numeric" value="' + esc(draft.reservationMinutes) + '" placeholder="Ex.: 20">', 'Pedido enviado pelo cardápio reserva o estoque apenas por este tempo, até você aprovar. Use de 5 a 120 minutos.') +
        field('Frete grátis acima de valor (R$)', '<input name="freeDeliveryMinValue" inputmode="decimal" value="' + esc(draft.freeDeliveryMinValue) + '" placeholder="Ex.: 50,00">', 'Deixe em branco se não quiser esta regra. O frete fica grátis quando o subtotal dos geladinhos atingir este valor.') +
        field('Frete grátis acima de quantidade', '<input name="freeDeliveryMinItems" inputmode="decimal" value="' + esc(draft.freeDeliveryMinItems) + '" placeholder="Ex.: 10">', 'Deixe em branco se não quiser esta regra. O frete fica grátis quando a quantidade total atingir este número.') +
        '<button class="primary full">Salvar frete e entrega</button></form><section class="panel"><h2>Como o cliente verá</h2><p>Ao escolher Entrega, ele seleciona o local e vê subtotal, frete e total antes de enviar o pedido.</p></section></section>';
    }
    if (section === 'backup') {
      const serverRows = Array.isArray(state.serverBackups)
        ? (state.serverBackups.length ? '<div class="list">' + state.serverBackups.map(item => detail('Cópia de ' + brDate(item.snapshotDate), 'Gerada em ' + brDateTime(item.savedAt), 'revisão ' + item.revision, 'nuvem', '<div class="details-actions"><button class="outline danger-button" data-action="restore-server-backup" data-id="' + esc(item.snapshotDate) + '">Restaurar esta versão</button></div>')).join('') + '</div>' : '<p class="form-note">A primeira cópia diária será criada na próxima alteração salva na nuvem.</p>')
        : '<p class="form-note">Carregando versões da nuvem…</p>';
      return '<section class="screen active">' + heading('Configurações', 'Backup dos dados', 'Salve uma cópia antes de trocar de celular ou fazer alterações grandes.') + '<section class="panel"><h2>Cópia deste aparelho</h2><p>O arquivo inclui receitas, estoque, compras, pedidos, financeiro e configurações.</p><div class="button-row"><button class="secondary" data-action="backup">Baixar backup</button><button class="outline" data-action="restore">Restaurar arquivo</button></div><input id="restoreFile" type="file" accept="application/json" hidden></section><section class="panel"><h2>Histórico seguro da nuvem</h2><p>Guardamos uma cópia diária antes das alterações. Restaurar uma versão também preserva uma cópia do estado atual.</p>' + (state.serverBackupError ? '<p class="form-note">' + esc(state.serverBackupError) + '</p>' : '') + serverRows + '</section></section>';
    }
    if (section === 'restore-preview') {
      const incoming = state.restorePreview;
      if (!incoming) return '<section class="screen active">' + heading('Configurações', 'Restauração', 'Nenhum arquivo de backup foi selecionado.') + '<button class="outline" data-route="settings:backup">Voltar ao backup</button></section>';
      return '<section class="screen active">' + heading('Configurações', 'Conferir backup antes de restaurar', 'Nada foi alterado ainda. Confira os números abaixo antes de substituir os dados atuais deste aparelho e da nuvem.') + '<section class="panel"><dl><dt>Ingredientes e insumos</dt><dd>' + incoming.supplies.length + '</dd><dt>Receitas</dt><dd>' + incoming.recipes.length + '</dd><dt>Produções</dt><dd>' + incoming.productions.length + '</dd><dt>Estoque produzido</dt><dd>' + incoming.readyStock.length + '</dd><dt>Pedidos</dt><dd>' + incoming.orders.length + '</dd><dt>Despesas</dt><dd>' + incoming.expenses.length + '</dd></dl><p class="form-note">Ao confirmar, os dados atuais serão substituídos. Baixe antes um backup dos dados atuais se quiser manter uma cópia.</p><div class="button-row"><button class="primary" data-action="confirm-restore">Restaurar este backup</button><button class="outline" data-action="cancel-restore">Cancelar</button></div></section></section>';
    }
    return '<section class="screen active">' + heading('Configurações', 'Configurações', 'Cada assunto fica em sua própria tela para evitar campos fora do lugar.') + '<div class="settings-list"><button data-route="settings:cloud"><b>Nuvem e sincronização</b><span>Pedidos, estoque e financeiro em todos os celulares</span></button><button data-route="settings:team"><b>Equipe e acessos</b><span>Pessoas, e-mails e funções da empresa</span></button><button data-route="settings:appearance"><b>Logo do app</b><span>Logo inicial e cabeçalho</span></button><button data-route="settings:message"><b>Mensagem e Pix</b><span>Confirmação de pedido e campos disponíveis</span></button><button data-route="settings:catalog"><b>Cardápio do cliente</b><span>Link e informações para quem vai comprar</span></button><button data-route="settings:delivery"><b>Frete e entrega</b><span>Locais, taxas e regras de frete grátis</span></button><button data-route="settings:backup"><b>Backup</b><span>Salvar e restaurar dados</span></button></div></section>';
  }
  function deliveryZones(value) {
    return String(value || '').split(/\r?\n/).map(line => {
      const [name, feeText = '', costText = '', rule = ''] = line.split('|');
      const zoneName = String(name || '').trim();
      return { id: zoneName.toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, '-'), name: zoneName, fee: Math.max(0, n(feeText)), cost: Math.max(0, n(costText)), requiresThermasAddress: String(rule || '').trim().toLocaleLowerCase('pt-BR') === 'thermas' || /(thermas|santa\s*b[aá]rbara\s*resort)/i.test(zoneName) };
    }).filter(zone => zone.name);
  }
  function catalogPayload() {
    return {
      brand: data.settings.catalogName || 'Gelatos Lele',
      intro: data.settings.catalogIntro || '',
      phone: data.settings.catalogPhone || '',
      address: data.settings.businessAddress || '',
      pickupAddress: data.settings.pickupAddress || '',
      deliveryModes: data.settings.deliveryModes || 'Retirada,Entrega',
      deliveryZones: deliveryZones(data.settings.deliveryZones),
      freeDeliveryMinValue: Math.max(0, n(data.settings.freeDeliveryMinValue)),
      freeDeliveryMinItems: Math.max(0, n(data.settings.freeDeliveryMinItems)),
      scheduledEnabled: data.settings.scheduledEnabled !== false,
      scheduledLeadDays: Math.max(2, Math.round(n(data.settings.scheduledLeadDays || 2))),
      scheduledMaxItemsPerDay: Math.max(0, n(data.settings.scheduledMaxItemsPerDay)),
      logo: data.settings.catalogLogoDataUrl || data.settings.headerLogoDataUrl || '',
      logoUrl: data.settings.catalogLogoUrl || data.settings.headerLogoUrl || '',
      categories: productCategories().map(category => ({ id: category.id, name: category.name })),
      products: data.recipes.filter(recipe => recipe.active !== false).map(recipe => ({
        id: recipe.id,
        name: recipe.name,
        categoryId: categoryFor(recipe).id,
        categoryName: categoryFor(recipe).name,
        type: categoryFor(recipe).name,
        description: recipe.description || '',
        price: n(recipe.saleUnitPrice),
        available: n(ready()[recipe.id]?.quantity),
        image: recipe.imageData || '',
        imageUrl: recipe.imageUrl || ''
      }))
    };
  }
  function catalogLink() {
    try {
    if (cloudRevision !== null) return location.origin + location.pathname.replace(/[^/]*$/, '') + 'customer.html?v=68';
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(catalogPayload()))));
      return location.origin + location.pathname.replace(/[^/]*$/, '') + 'customer.html#c=' + encoded;
    } catch (_) {
      return 'Salve as configurações antes de gerar o link.';
    }
  }
  function managementCatalogLink() {
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return base + 'customer.html?v=68&gestao=1';
  }
  function noticesPanel() {
    if (!state.notices) return '';
    const rows = visibleNotifications().slice(0, 30).map(item => '<button class="notice-row ' + (item.read ? 'read' : '') + '" data-action="open-notice" data-id="' + esc(item.id) + '"><b>' + esc(item.title) + '</b><span>' + esc(item.body) + '</span><small>' + new Date(item.date).toLocaleString('pt-BR') + '</small></button>').join('') || empty('Nenhuma notificação no momento.');
    return '<aside class="notice-panel"><div class="section-line"><div><h2>Notificações</h2><p>Atividades da equipe, pedidos de clientes e pendências importantes.</p></div><button class="icon-button" data-action="close-notices" aria-label="Fechar notificações">×</button></div><button class="text-button" data-action="read-notices">Marcar todas como lidas</button><div class="notice-list">' + rows + '</div></aside>';
  }
  function infoPanel() {
    if (!state.info) return '';
    return '<div class="info-overlay" data-action="close-info"><section class="info-dialog" role="dialog" aria-modal="true" aria-label="' + esc(state.info.title) + '"><button class="icon-button" data-action="close-info" aria-label="Fechar">×</button><h2>' + esc(state.info.title) + '</h2><p>' + esc(state.info.text) + '</p><button class="primary full" data-action="close-info">Entendi</button></section></div>';
  }
  function renderDashboard() {
    const paid = data.orders.filter(order => order.status === 'paid');
    const balances = paymentBalances();
    const month = date => String(date).slice(0,7) === today().slice(0,7);
    const paidMonth = paid.filter(order => month(day(order.paidAt || order.date)));
    const monthExpenses = data.expenses.filter(item => item.category !== 'purchase' && month(day(item.date)));
    const monthFinance = finance(paidMonth, monthExpenses);
    const set = (id, value) => { const node = $('#' + id); if (node) node.textContent = value; };
    set('dashReady', round(data.readyStock.reduce((sum, item) => sum + n(item.quantity), 0)) + ' un.');
    set('dashOrders', data.orders.filter(order => day(order.date) === today()).length);
    set('dashToday', money(paid.filter(order => day(order.paidAt || order.date) === today()).reduce((sum, order) => sum + n(order.total), 0)));
    set('dashMonth', money(monthFinance.revenue));
    set('dashYear', money(paid.filter(order => String(day(order.paidAt || order.date)).slice(0, 4) === today().slice(0,4)).reduce((sum, order) => sum + n(order.total), 0)));
    set('dashProfit', money(monthFinance.profit));
    set('dashCash', money(balances.Dinheiro));
    set('dashPix', money(balances.Pix));
    set('dashCredit', money(balances.Crédito));
    set('dashDebit', money(balances.Débito));
    const resale = resaleOrders();
    set('resalePeople', activeResellers().length);
    set('resaleReceivable', money(resale.filter(order => order.status === 'confirmed').reduce((sum, order) => sum + n(order.total), 0)));
    set('resalePaid', money(resale.filter(order => order.status === 'paid').reduce((sum, order) => sum + n(order.total), 0)));
    set('resaleProfit', money(resale.filter(order => order.status === 'paid').reduce((sum, order) => sum + n(order.profit), 0)));
    set('financeRevenue', money(finance().revenue));
    set('financeCost', money(finance().cost));
    set('financeFees', money(finance().paymentFee));
    set('financeDelivery', money(finance().deliveryCost));
    set('financeExpense', money(finance().expense));
    set('financeProfit', money(finance().profit));
  }
  // A tela pode ser reconstruída tanto por uma ação local como por uma
  // atualização da nuvem. Na mesma tela, mantenha os cartões abertos e
  // a posição de leitura; uma navegação real continua começando no topo.
  function screenDetails() {
    const keyed = new Map();
    const ambiguous = new Set();
    document.querySelectorAll('#app main details').forEach(card => {
      const control = card.querySelector('[data-action][data-id]');
      const summary = card.querySelector(':scope > summary');
      const key = card.id ? 'id:' + card.id
        : control ? JSON.stringify([control.dataset.action, control.dataset.id])
        : summary ? 'summary:' + summary.textContent.trim() : '';
      if (!key || ambiguous.has(key)) return;
      if (keyed.has(key)) { keyed.delete(key); ambiguous.add(key); }
      else keyed.set(key, card);
    });
    return keyed;
  }
  function render(options = {}) {
    const sequence = ++renderSequence;
    const preserve = options.preserveScroll ?? (renderedScreen === state.screen);
    const sameScreen = preserve && renderedScreen === state.screen;
    const scrollTop = preserve ? window.scrollY : 0;
    const openCards = new Set();
    let anchor = null;
    if (sameScreen) {
      for (const [key, card] of screenDetails()) {
        if (card.open) openCards.add(key);
        const rect = card.getBoundingClientRect();
        if (!anchor && rect.bottom > 0 && rect.top < window.innerHeight) {
          anchor = { key, top: rect.top };
        }
      }
    }
    rememberBrowserScreen();
    refreshNotices();
    saveLocal();
    rememberScreen();
    $('#app').innerHTML = shell();
    renderedScreen = state.screen;
    renderDashboard();
    let nextTop = scrollTop;
    if (sameScreen) {
      const cards = screenDetails();
      for (const key of openCards) {
        const card = cards.get(key);
        if (card) card.open = true;
      }
      const nextAnchor = anchor && cards.get(anchor.key);
      if (nextAnchor) nextTop = window.scrollY + nextAnchor.getBoundingClientRect().top - anchor.top;
    }
    // Restaure após abrir os cartões, de forma síncrona para evitar piscar
    // no topo. Um cartão removido usa a posição anterior, limitada pelo
    // tamanho atual da página.
    window.scrollTo({ top: Math.max(0, nextTop), behavior: 'instant' });
    if (preserve && options.focusSelector) {
      requestAnimationFrame(() => {
        if (sequence !== renderSequence) return;
        const nextField = $(options.focusSelector);
        if (nextField) {
          nextField.focus({ preventScroll: true });
          nextField.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      });
    }
  }
  function orderLines() {
    const scheduled = orderKindForScreen() === 'scheduled';
    const grouped = {};
    state.orderLines.forEach(line => {
      if (!line.productId || !(n(line.quantity) > 0)) return;
      const product = scheduled ? recipeById()[line.productId] : (ready()[line.productId] || recipeById()[line.productId]);
      if (!product) return;
      const quantity = qty(n(line.quantity));
      const gross = round(quantity * n(product.saleUnitPrice));
      const discountTotal = round(Math.max(0, Math.min(gross, n(line.discountPerUnit) * quantity)));
      const previous = grouped[line.productId] || { quantity: 0, discountTotal: 0 };
      previous.quantity = qty(previous.quantity + quantity);
      previous.discountTotal = round(previous.discountTotal + discountTotal);
      grouped[line.productId] = previous;
    });
    return Object.entries(grouped).map(([productId, groupedLine]) => {
      const product = recipeById()[productId] || ready()[productId];
      const category = categoryFor(product);
      const quantity = qty(groupedLine.quantity);
      const saleUnitPrice = n(scheduled ? recipeById()[productId]?.saleUnitPrice : (ready()[productId]?.saleUnitPrice || recipeById()[productId]?.saleUnitPrice));
      const grossTotal = round(quantity * saleUnitPrice);
      const discountTotal = round(Math.max(0, Math.min(grossTotal, groupedLine.discountTotal)));
      return { productId, quantity, saleUnitPrice, grossTotal, discountTotal, discountPerUnit: quantity > 0 ? round(discountTotal / quantity) : 0, productCategoryId: category.id, productType: category.name };
    });
  }
  function scheduledPendingPreview(lines) {
    return qty(lines.reduce((sum, line) => {
      const available = Math.max(0, qty(ready()[line.productId]?.quantity));
      return sum + Math.max(0, qty(n(line.quantity) - available));
    }, 0));
  }
  function allocateScheduledOrder(lines, date, kind) {
    let revenue = 0, cost = 0, reservedQuantity = 0, pendingQuantity = 0;
    const resultLines = lines.map(line => {
      const recipe = recipeById()[line.productId];
      if (!recipe || !(n(line.quantity) > 0)) throw new Error('Um sabor da encomenda não está mais cadastrado.');
      const quantity = qty(line.quantity);
      const saleUnitPrice = n(line.saleUnitPrice || recipe.saleUnitPrice);
      const grossTotal = round(quantity * saleUnitPrice);
      const requestedDiscount = n(line.discountTotal ?? (n(line.discountPerUnit) * quantity));
      const discountTotal = round(Math.max(0, Math.min(grossTotal, requestedDiscount)));
      const estimatedUnitCost = fullRecipeCost(recipe).unitCost;
      const product = ready()[line.productId];
      const reserved = Math.min(quantity, Math.max(0, qty(product?.quantity)));
      const pending = Math.max(0, qty(quantity - reserved));
      const reservedUnitCost = reserved > 0 ? n(product.unitCost) : estimatedUnitCost;
      const reservedCost = round(reserved * reservedUnitCost);
      const pendingCost = round(pending * estimatedUnitCost);
      if (reserved > 0) {
        product.quantity = qty(n(product.quantity) - reserved);
        product.movements.push({ id: uid(), kind, quantity: -reserved, date });
      }
      const result = {
        ...line,
        productName: recipe.name,
        quantity,
        saleUnitPrice,
        grossTotal,
        discountTotal,
        discountPerUnit: quantity > 0 ? round(discountTotal / quantity) : 0,
        reservedQuantity: reserved,
        pendingProductionQuantity: pending,
        reservedUnitCost: round(reservedUnitCost),
        reservedCost,
        pendingUnitCost: round(estimatedUnitCost),
        pendingCost,
        unitCost: quantity > 0 ? round((reservedCost + pendingCost) / quantity) : 0,
        total: round(grossTotal - discountTotal),
        cost: round(reservedCost + pendingCost),
        picked: false
      };
      revenue += result.total;
      cost += result.cost;
      reservedQuantity += reserved;
      pendingQuantity += pending;
      return result;
    });
    return { lines: resultLines, revenue: round(revenue), cost: round(cost), profit: round(revenue - cost), reservedQuantity: qty(reservedQuantity), pendingQuantity: qty(pendingQuantity) };
  }
  function refreshScheduledOrderTotals(order) {
    order.subtotal = round((order.items || []).reduce((sum, line) => sum + n(line.total), 0));
    order.cost = round((order.items || []).reduce((sum, line) => sum + n(line.cost), 0));
    order.total = round(n(order.subtotal) + n(order.freight));
    order.paymentFee = paymentFeeFor(order.total, order.paymentMethod);
    order.profit = round(n(order.total) - n(order.cost) - n(order.deliveryCost) - n(order.paymentFee));
    order.stockReserved = orderFullyReserved(order);
  }
  function reservePendingScheduledOrder(order, date, kind) {
    let reservedNow = 0;
    (order.items || []).forEach(line => {
      const pending = linePendingQuantity(order, line);
      if (!(pending > 0)) return;
      const recipe = recipeById()[line.productId];
      const product = ready()[line.productId];
      const available = Math.max(0, qty(product?.quantity));
      const reserve = Math.min(pending, available);
      if (!(reserve > 0)) return;
      const previousReserved = lineReservedQuantity(order, line);
      const previousReservedCost = Math.max(0, n(line.reservedCost || (previousReserved * n(line.reservedUnitCost || line.unitCost))));
      const reservedCost = round(previousReservedCost + reserve * n(product.unitCost));
      const totalReserved = qty(previousReserved + reserve);
      const remaining = Math.max(0, qty(n(line.quantity) - totalReserved));
      const pendingUnitCost = recipe ? fullRecipeCost(recipe).unitCost : n(line.pendingUnitCost || line.unitCost);
      product.quantity = qty(n(product.quantity) - reserve);
      product.movements.push({ id: uid(), kind, quantity: -reserve, date });
      Object.assign(line, {
        reservedQuantity: totalReserved,
        pendingProductionQuantity: remaining,
        reservedCost,
        reservedUnitCost: totalReserved > 0 ? round(reservedCost / totalReserved) : 0,
        pendingUnitCost: round(pendingUnitCost),
        pendingCost: round(remaining * pendingUnitCost),
        cost: round(reservedCost + remaining * pendingUnitCost),
        unitCost: n(line.quantity) > 0 ? round((reservedCost + remaining * pendingUnitCost) / n(line.quantity)) : 0
      });
      reservedNow += reserve;
    });
    if (!(reservedNow > 0)) throw new Error('Ainda não há nenhum geladinho pendente pronto no estoque para separar nesta encomenda.');
    refreshScheduledOrderTotals(order);
    return { reservedQuantity: qty(reservedNow), pendingQuantity: orderPendingQuantity(order) };
  }
  function reserveOrder(lines, date, kind) {
    const result = window.GelatosCore.validateOrder(lines, ready());
    result.lines.forEach(line => {
      const product = ready()[line.productId];
      product.quantity = qty(n(product.quantity) - n(line.quantity));
      product.movements.push({ id: uid(), kind, quantity: -n(line.quantity), date });
    });
    return {
      ...result,
      lines: result.lines.map(line => ({ ...line, reservedQuantity: qty(line.quantity), pendingProductionQuantity: 0, reservedUnitCost: n(line.unitCost), reservedCost: n(line.cost), pendingUnitCost: 0, pendingCost: 0, picked: false }))
    };
  }
  function returnOrder(order, date, kind) {
    if (['cancelled', 'expired'].includes(order.status)) return 0;
    if (order.orderKind !== 'scheduled' && order.stockReserved === false) return 0;
    if (order.orderKind === 'scheduled' && !hasScheduledReservation(order)) return 0;
    let returned = 0;
    order.items.forEach(line => {
      const product = ready()[line.productId];
      if (!product) return;
      const quantity = order.orderKind === 'scheduled' ? lineReservedQuantity(order, line) : n(line.quantity);
      if (!(quantity > 0)) return;
      product.quantity = qty(n(product.quantity) + quantity);
      product.movements.push({ id: uid(), kind, quantity, date });
      returned += quantity;
    });
    order.stockReserved = false;
    return qty(returned);
  }
  function scheduledCapacityError(pendingQuantity, scheduledFor, excludeOrderId = '') {
    const capacity = Math.max(0, n(data.settings.scheduledMaxItemsPerDay));
    if (!(capacity > 0)) return '';
    const scheduled = data.orders.filter(order => order.orderKind === 'scheduled' && String(order.scheduledFor || order.dueDate) === String(scheduledFor) && !['cancelled', 'expired'].includes(order.status) && String(order.id) !== String(excludeOrderId));
    const alreadyPlanned = scheduled.reduce((sum, order) => sum + orderPendingQuantity(order), 0);
    const requested = Math.max(0, qty(pendingQuantity));
    if (alreadyPlanned + requested > capacity) return 'Esta data já tem ' + qtyText(alreadyPlanned) + ' geladinho(s) programado(s). O limite configurado é ' + qtyText(capacity) + '. Escolha outra data ou ajuste o limite em Configurações › Cardápio do cliente.';
    return '';
  }
  function manualOrderMeta(form, subtotal, existing = null, pendingQuantity = 0) {
    const draft = orderDraftFromForm(form);
    const kind = existing ? existing.orderKind : draft.orderKind;
    const schedule = kind === 'scheduled';
    const scheduledFor = schedule ? (draft.scheduledFor || existing?.scheduledFor || existing?.dueDate || '') : '';
    if (schedule) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(scheduledFor))) throw new Error('Informe a data desejada para a encomenda.');
      const changingDate = !existing || String(scheduledFor) !== String(existing.scheduledFor || existing.dueDate);
      if (changingDate && scheduledFor < scheduledMinDate()) throw new Error('Escolha uma data de encomenda a partir de ' + brDate(scheduledMinDate()) + '.');
      const capacityError = scheduledCapacityError(pendingQuantity, scheduledFor, existing?.id || '');
      if (capacityError) throw new Error(capacityError);
    }
    const summary = orderDeliverySummary(draft, subtotal);
    if (summary.delivery && !summary.zone) throw new Error('Escolha o local de entrega para calcular o frete.');
    const requiresThermas = summary.delivery && thermasRequired(summary.zone);
    const thermasComplete = ['thermasGleba', 'thermasQuadra', 'thermasLote', 'thermasRua', 'thermasNumero'].every(key => String(draft[key] || '').trim());
    if (requiresThermas && (!['1', '2', '3'].includes(String(draft.thermasGleba || '')) || !thermasComplete)) throw new Error('No Thermas, informe Gleba (1, 2 ou 3), quadra, lote, rua e número.');
    if (summary.delivery && !requiresThermas && String(draft.address || '').trim().length < 5) throw new Error('Informe o endereço de entrega completo.');
    return { kind, scheduledFor, dueDate: schedule ? scheduledFor : (draft.dueDate || today()), deliveryMode: summary.mode, zoneId: summary.zone?.id || '', deliveryZone: summary.zone?.name || '', address: summary.delivery && requiresThermas ? thermasAddress(draft) : String(draft.address || '').trim(), thermasGleba: requiresThermas ? String(draft.thermasGleba) : '', thermasQuadra: requiresThermas ? String(draft.thermasQuadra) : '', thermasLote: requiresThermas ? String(draft.thermasLote) : '', thermasRua: requiresThermas ? String(draft.thermasRua) : '', thermasNumero: requiresThermas ? String(draft.thermasNumero) : '', locationUrl: summary.delivery ? String(draft.locationUrl || '').trim() : '', freight: summary.freight, deliveryCost: summary.deliveryCost, total: summary.total };
  }
  async function submitOrder(form, editing = false) {
    if (orderSubmitting) return;
    orderSubmitting = true;
    try {
      const f = form.elements;
      const customer = f.customer.value.trim();
      let lines = orderLines();
      if (!customer || !lines.length) {
        toast('Informe o cliente e pelo menos um geladinho.');
        return;
      }
      const old = editing ? data.orders.find(order => String(order.id) === String(control(form, 'id').value)) : null;
      if (editing && !old) { toast('Pedido não encontrado.'); return; }
      if (orderHistoryLocked(old)) { toast('Pedido encerrado. Cadastre um novo pedido.'); return; }
      rememberOrderDraft();
      if (!await confirmLatestStock()) return;
      if (old?.status === 'reserved' && old.reservationExpiresAt && new Date(old.reservationExpiresAt).getTime() <= Date.now()) {
        toast('Esta reserva venceu. Atualize a lista de pedidos.'); forceCloudRefresh(); return;
      }
      lines = orderLines();
      const date = f.date.value || today();
      const snapshot = JSON.stringify(data.readyStock);
      const oldReserved = old?.stockReserved;
      try {
        // Ao editar, a reserva anterior volta primeiro para que a nova divisão
        // seja calculada sobre o estoque real. Se a edição falhar, restauramos
        // o snapshot logo abaixo.
        if (old && old.status !== 'cancelled') returnOrder(old, date, 'Estorno para edição');
        const targetKind = old ? old.orderKind : orderDraftFromForm(form).orderKind;
        const pendingPreview = targetKind === 'scheduled' ? scheduledPendingPreview(lines) : 0;
        if (old?.status === 'paid' && pendingPreview > 0) throw new Error('Uma encomenda paga não pode voltar a ficar pendente de produção. Produza os itens faltantes antes de editar.');
        const meta = manualOrderMeta(form, draftOrderTotal(), old, pendingPreview);
        let result;
        let status;
        if (meta.kind === 'scheduled') {
          result = allocateScheduledOrder(lines, date, old ? 'Reserva parcial após edição' : 'Reserva parcial para encomenda');
          status = result.pendingQuantity > 0
            ? (old?.status === 'production' ? 'production' : 'scheduled')
            : (old?.status === 'paid' ? 'paid' : 'confirmed');
        } else {
          result = reserveOrder(lines, date, old ? 'Pedido editado' : 'Pedido confirmado');
          // Uma edição não substitui a aprovação da reserva feita pelo cliente.
          status = old?.status === 'paid' ? 'paid' : old?.status === 'reserved' ? 'reserved' : 'confirmed';
        }
        const total = round(result.revenue + meta.freight);
        const paymentFee = paymentFeeFor(total, f.payment.value);
        const grossSubtotal = round(result.lines.reduce((sum, line) => sum + n(line.grossTotal ?? (n(line.quantity) * n(line.saleUnitPrice))), 0));
        const discountTotal = round(result.lines.reduce((sum, line) => sum + n(line.discountTotal), 0));
        const saved = {
          customer,
          phone: f.phone.value.trim(),
          tags: Array.from(new Set(String(f.tags?.value || '').split(',').map(tag => tag.trim()).filter(Boolean))).slice(0, 12),
          items: result.lines.map(line => ({ ...line, picked: false })),
          subtotal: result.revenue,
          grossSubtotal,
          discountTotal,
          freight: meta.freight,
          total,
          cost: result.cost,
          deliveryCost: meta.deliveryCost,
          paymentFee,
          profit: round(total - result.cost - meta.deliveryCost - paymentFee),
          paymentMethod: f.payment.value,
          status,
          orderKind: meta.kind,
          stockReserved: meta.kind === 'scheduled' ? result.pendingQuantity <= 0 : true,
          date,
          dueDate: meta.dueDate,
          scheduledFor: meta.scheduledFor,
          deliveryMode: meta.deliveryMode,
          deliveryZone: meta.deliveryZone,
          zoneId: meta.zoneId,
          address: meta.address,
          thermasGleba: meta.thermasGleba,
          thermasQuadra: meta.thermasQuadra,
          thermasLote: meta.thermasLote,
          thermasRua: meta.thermasRua,
          thermasNumero: meta.thermasNumero,
          locationUrl: meta.locationUrl,
          source: old?.source || 'pedido-manual',
          paidAt: old?.status === 'paid' ? old.paidAt : ''
        };
        if (old) Object.assign(old, saved);
        else data.orders.unshift({ id: uid(), ...saved });
        state.editOrder = '';
        state.orderLines = [{ productId: '', quantity: 1, discountPerUnit: 0 }];
        state.orderDraft = null;
        if (meta.kind === 'scheduled') {
          const reservedText = qtyText(result.reservedQuantity || orderReservedQuantity(old));
          const pendingText = qtyText(result.pendingQuantity || orderPendingQuantity(old));
          addNotice('order', 'Encomenda: ' + customer, reservedText + ' separado(s) · ' + pendingText + ' para produzir até ' + brDate(meta.scheduledFor) + '.', 'orders-history', '', currentActorId());
          toast(result.pendingQuantity > 0
            ? 'Encomenda salva: ' + reservedText + ' geladinho(s) já foram separados e ' + pendingText + ' ficaram pendentes de produção.'
            : 'Encomenda salva: todos os geladinhos já estavam prontos e foram separados.');
        } else {
          addNotice('order', (status === 'reserved' ? 'Pedido atualizado: ' : 'Pedido confirmado: ') + customer, 'Total de ' + money(total) + (status === 'reserved' ? ' aguardando aprovação.' : ' aguardando pagamento.'), 'orders-history', '', currentActorId());
          toast(old ? 'Pedido atualizado e estoque reservado novamente.' : 'Pedido confirmado e estoque reservado.');
        }
        save();
        navigate('orders:history');
      } catch (error) {
        data.readyStock = JSON.parse(snapshot);
        if (old) old.stockReserved = oldReserved;
        toast(error.message);
      }
    } finally {
      orderSubmitting = false;
    }
  }
  function saveReseller(form) {
    const f = form.elements;
    const name = String(f.name.value || '').trim();
    if (!name) { toast('Informe o nome da revendedora.'); return; }
    const existing = f.id.value ? resellerById()[f.id.value] : null;
    const record = {
      ...(existing || {}),
      id: existing?.id || uid(),
      name,
      phone: String(f.phone.value || '').trim(),
      city: String(f.city.value || '').trim(),
      paymentTerms: String(f.paymentTerms.value || '').trim(),
      // O preço de revenda pertence ao sabor, não à revendedora. Mantemos o
      // campo legado somente para não alterar vendas antigas já registradas.
      discountPercent: Math.max(0, Math.min(100, n(existing?.discountPercent))),
      notes: String(f.notes.value || '').trim(),
      active: Boolean(f.active.checked),
      updatedAt: new Date().toISOString()
    };
    if (existing) Object.assign(existing, record);
    else data.resellers.unshift({ ...record, createdAt: new Date().toISOString() });
    state.editReseller = '';
    save();
    toast('Cadastro da revendedora salvo.');
    navigate('resale:people');
  }
  function deleteReseller(id) {
    const reseller = resellerById()[id];
    if (!reseller) return;
    const hasSales = resaleOrders().some(order => String(order.resellerId) === String(id));
    if (hasSales) {
      reseller.active = false;
      save();
      toast('A revendedora foi desativada para preservar o histórico das vendas.');
      render();
      return;
    }
    data.resellers = data.resellers.filter(item => String(item.id) !== String(id));
    save();
    toast('Cadastro da revendedora excluído.');
    render();
  }
  async function submitResale(form) {
    if (orderSubmitting) return;
    orderSubmitting = true;
    try {
      state.resaleDraft = resaleDraftFromForm(form);
      const draft = state.resaleDraft;
      const reseller = resellerById()[draft.resellerId];
      const summary = resaleSummary();
      if (!reseller) { toast('Selecione a revendedora.'); return; }
      if (!summary.lines.length) { toast('Inclua pelo menos um sabor e uma quantidade.'); return; }
      if (summary.lines.some(line => line.resaleEnabled !== true || !(n(line.saleUnitPrice) > 0))) { toast('Escolha apenas sabores liberados para revenda com preço fixo cadastrado.'); return; }
      if (summary.shortages.length) { toast('Confira o estoque disponível antes de confirmar a revenda.'); return; }
      if (!await confirmLatestStock()) return;
      const afterRefresh = resaleSummary();
      if (afterRefresh.shortages.length) { toast('O estoque mudou. Confira as quantidades e confirme novamente.'); return; }
      const snapshot = JSON.stringify(data.readyStock);
      try {
        const date = draft.date || today();
        const result = reserveOrder(afterRefresh.lines.map(line => ({ productId: line.productId, quantity: line.quantity, saleUnitPrice: line.saleUnitPrice })), date, 'Venda para revenda: ' + reseller.name);
        const paymentFee = paymentFeeFor(result.revenue, draft.payment);
        const paid = Boolean(draft.paidNow);
        const order = {
          id: uid(), customer: reseller.name, phone: reseller.phone || '', resellerId: reseller.id,
          items: result.lines.map(line => ({ ...line, picked: true })),
          subtotal: result.revenue, freight: 0, total: result.revenue, cost: result.cost,
          deliveryCost: 0, paymentFee, profit: round(result.revenue - result.cost - paymentFee),
          paymentMethod: draft.payment, status: paid ? 'paid' : 'confirmed', orderKind: 'ready', stockReserved: true,
          date, dueDate: draft.dueDate || date, scheduledFor: '', deliveryMode: 'Retirada', deliveryZone: '', zoneId: '', address: '',
          source: 'revenda', note: draft.note, paidAt: paid ? date : ''
        };
        data.orders.unshift(order);
        addNotice(paid ? 'payment' : 'order', paid ? 'Revenda recebida: ' + reseller.name : 'Revenda a receber: ' + reseller.name, money(order.total) + (paid ? ' recebido em ' : ' com vencimento em ') + (paid ? draft.payment : brDate(order.dueDate)) + '.', paid ? 'reports-finance' : 'finance-receivable', '', currentActorId());
        state.resaleLines = [{ productId: '', quantity: 1, saleUnitPrice: '' }];
        state.resaleDraft = null;
        save();
        toast(paid ? 'Revenda salva e pagamento registrado.' : 'Revenda salva. O valor está em Contas a receber.');
        navigate('resale:history');
      } catch (error) {
        data.readyStock = JSON.parse(snapshot);
        toast(error.message || 'Não foi possível confirmar esta revenda.');
      }
    } finally { orderSubmitting = false; }
  }
  function savePurchase(form) {
    const f = form.elements;
    const quantity = n(f.quantity.value);
    const total = n(f.total.value);
    const selected = f.supplyId.value;
    const newName = f.newName.value.trim();
    const expiryNotApplicable = Boolean(f.expiryNotApplicable?.checked);
    const expiryDate = expiryNotApplicable ? '' : String(f.expiryDate?.value || '');
    if (!(quantity > 0) || !(total >= 0) || (!selected && !newName)) {
      toast('Informe o item, a quantidade e o total pago.');
      return;
    }
    if (!expiryNotApplicable && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      toast('Informe a validade do item ou marque “Validade N/A”.');
      return;
    }
    let item = selected ? supplies()[selected] : null;
    if (!item) {
      item = { id: uid(), name: newName, category: f.category.value, unit: f.unit.value, quantity: 0, averageUnitCost: 0, minimumStock: Math.max(0, n(f.minimumStock.value)), movements: [] };
      data.supplies.push(item);
    }
    const date = f.date.value || today();
    const supplier = data.suppliers.find(entry => String(entry.id) === String(f.supplierId.value));
    const oldQuantity = n(item.quantity);
    const unitPrice = round(total / quantity);
    item.quantity = qty(oldQuantity + quantity);
    item.averageUnitCost = round((oldQuantity * n(item.averageUnitCost) + total) / (oldQuantity + quantity));
    item.lastPurchaseAt = date;
    item.lastPurchaseTotal = total;
    item.lastSupplierName = supplier?.name || '';
    const lotNumber = nextPurchaseLot(item.id);
    const lotCode = 'Lote ' + lotNumber;
    item.lastLotNumber = lotNumber;
    item.lastLotCode = lotCode;
    item.lastExpiryDate = expiryDate;
    item.lastExpiryNotApplicable = expiryNotApplicable;
    const purchase = { id: uid(), supplyId: item.id, supplyName: item.name, supplierId: supplier?.id || '', supplierName: supplier?.name || '', quantity, unit: item.unit, total, unitPrice, date, paymentMethod: f.payment.value, lotNumber, lotCode, expiryDate, expiryNotApplicable };
    item.movements.push({ id: uid(), purchaseId: purchase.id, kind: 'Compra', quantity, total, date, supplierId: supplier?.id || '', supplierName: supplier?.name || '', unitPrice, paymentMethod: f.payment.value, lotNumber, lotCode, expiryDate, expiryNotApplicable });
    data.purchases.unshift(purchase);
    data.expenses.unshift({ id: uid(), name: 'Compra: ' + item.name, total, paymentMethod: f.payment.value, date, category: 'purchase', supplyId: item.id, purchaseId: purchase.id });
    addNotice('stock', 'Compra registrada: ' + item.name, lotCode + ' · ' + qtyText(quantity) + ' ' + item.unit + ' por ' + money(total) + ' · validade ' + expiryText(purchase) + (supplier?.name ? ' · ' + supplier.name : '') + '.', item.category === 'supply' ? 'stock-supply' : 'stock-ingredient', '', currentActorId());
    state.purchaseDraft = null;
    save();
    toast('Compra lançada como ' + lotCode + '. O custo médio foi atualizado.');
    navigate('stock:' + (item.category === 'supply' ? 'supply' : 'ingredient'));
  }
  function saveSupplyEdit(form) {
    const f = form.elements;
    const item = supplies()[control(form, 'id').value];
    if (!item || !control(form, 'name').value.trim() || !f.unit.value.trim()) {
      toast('Confira nome e unidade do item.');
      return;
    }
    const quantity = Math.max(0, n(f.quantity.value));
    const difference = qty(quantity - n(item.quantity));
    const reason = String(f.adjustmentReason?.value || '').trim();
    if (difference && !reason) {
      toast('Informe o motivo da correção de quantidade para preservar o histórico.');
      return;
    }
    if (difference) item.movements.push({ id: uid(), kind: 'Ajuste manual', quantity: difference, total: 0, date: today(), reason, previousQuantity: n(item.quantity), resultingQuantity: quantity });
    Object.assign(item, { name: control(form, 'name').value.trim(), category: f.category.value, unit: f.unit.value.trim(), quantity, averageUnitCost: Math.max(0, n(f.averageUnitCost.value)), minimumStock: Math.max(0, n(f.minimumStock.value)), lastPurchaseAt: f.lastPurchaseAt.value, lastSupplierName: f.lastSupplierName.value.trim() });
    state.editSupply = '';
    if (difference) addNotice('stock', 'Estoque ajustado: ' + item.name, 'A quantidade foi corrigida para ' + qtyText(quantity) + ' ' + item.unit + '.', item.category === 'supply' ? 'stock-supply' : 'stock-ingredient', '', currentActorId());
    save();
    toast('Item atualizado.');
    navigate('stock:' + (item.category === 'supply' ? 'supply' : 'ingredient'));
  }
  function saveReadyEdit(form) {
    const f = form.elements;
    const item = ready()[f.recipeId.value];
    if (!item) return;
    const quantity = Math.max(0, n(f.quantity.value));
    const difference = qty(quantity - n(item.quantity));
    const reason = String(f.adjustmentReason?.value || '').trim();
    if (difference && !reason) {
      toast('Informe o motivo da correção de quantidade para preservar o histórico.');
      return;
    }
    if (difference) item.movements.push({ id: uid(), kind: 'Ajuste manual', quantity: difference, date: today(), reason, previousQuantity: n(item.quantity), resultingQuantity: quantity });
    Object.assign(item, { quantity, unitCost: Math.max(0, n(f.unitCost.value)), saleUnitPrice: Math.max(0, n(f.saleUnitPrice.value)), minimumStock: Math.max(0, n(f.minimumStock.value)) });
    state.editReady = '';
    save();
    toast('Estoque produzido atualizado.');
    navigate('stock:ready');
  }
  async function saveRecipe(form) {
    const f = form.elements;
    const items = state.recipeLines.map(line => ({ supplyId: line.supplyId, quantity: n(line.quantity), unit: String(line.unit || '').trim() })).filter(line => line.supplyId && line.quantity > 0 && line.unit);
    if (!control(form, 'name').value.trim() || !(n(f.yieldUnits.value) > 0) || !(n(f.saleUnitPrice.value) >= 0) || !items.length) {
      toast('Preencha nome, rendimento, preço e pelo menos um ingrediente ou embalagem.');
      return;
    }
    if (f.resaleEnabled.checked && !(n(f.resaleUnitPrice.value) > 0)) {
      toast('Informe um valor por unidade maior que zero para a revenda.');
      return;
    }
    const recipeId = control(form, 'id').value;
    const old = recipeId ? recipeById()[recipeId] : null;
    const stableId = recipeId || uid();
    const write = async imageData => {
      let imageUrl = old?.imageUrl || '';
      let imageKey = old?.imageKey || '';
      let storedImageData = old?.imageData || '';
      if (imageData) {
        storedImageData = imageData;
        if (hasMediaStorage()) {
          toast('Enviando a foto para o armazenamento econômico…');
          try {
            const uploaded = await window.GelatosCloud.uploadMedia(mediaKey('recipes', stableId, imageData), imageData);
            imageUrl = uploaded.url;
            imageKey = uploaded.key;
            storedImageData = '';
          } catch (error) {
            toast('A foto foi mantida neste celular; o envio para imagens será tentado na migração.');
          }
        }
      }
      const selectedCategory = productCategories().find(category => category.id === f.productCategoryId.value) || productCategories()[0];
      const recipe = {
        id: stableId,
        name: control(form, 'name').value.trim(),
        productCategoryId: selectedCategory.id,
        productType: selectedCategory.name,
        yieldUnits: n(f.yieldUnits.value),
        saleUnitPrice: n(f.saleUnitPrice.value),
        resaleEnabled: f.resaleEnabled.checked,
        resaleUnitPrice: f.resaleEnabled.checked ? n(f.resaleUnitPrice.value) : 0,
        laborAmount: Math.max(0, n(f.laborAmount.value)),
        laborMode: f.laborMode.value === 'unit' ? 'unit' : 'batch',
        description: f.description.value.trim(),
        preparation: f.preparation.value.trim(),
        imageData: storedImageData,
        imageUrl,
        imageKey,
        active: f.active.checked,
        items
      };
      const index = data.recipes.findIndex(item => String(item.id) === String(recipe.id));
      if (index >= 0) data.recipes.splice(index, 1, recipe);
      else data.recipes.push(recipe);
      // Preço e tipo novos valem para vendas futuras; o custo unitário do lote pronto continua histórico.
      data.readyStock.filter(item => String(item.recipeId) === String(recipe.id)).forEach(product => {
        product.name = recipe.name;
        product.productCategoryId = recipe.productCategoryId;
        product.productType = recipe.productType;
        product.saleUnitPrice = recipe.saleUnitPrice;
      });
      state.editRecipe = '';
      state.recipeLinesLoaded = false;
      state.recipeLines = [{ supplyId: '', quantity: '', unit: '' }];
      state.recipeDraft = null;
      addNotice('catalog', old ? 'Sabor atualizado: ' + recipe.name : 'Novo sabor cadastrado: ' + recipe.name, old ? 'A receita, preço ou disponibilidade foi alterada.' : 'O sabor já pode ser produzido e configurado para o cardápio.', 'records-catalog', '', currentActorId());
      save();
      toast('Receita salva com materiais e mão de obra.');
      navigate('records:catalog');
    };
    const image = f.image.files[0];
    if (!image) {
      await write('');
      return;
    }
    try { await write(await optimizeProductImage(image)); }
    catch (error) { toast(error.message || 'Não foi possível ler a imagem. Tente outra foto.'); }
  }
  async function saveProduction(form) {
    if (productionSubmitting) return;
    const f = form.elements;
    const recipe = recipeById()[f.recipeId.value];
    const batches = n(f.batches.value);
    if (!recipe || !(batches > 0)) {
      toast('Selecione a receita e informe os lotes.');
      return;
    }
    try {
      // A mesma regra do servidor é conferida aqui para explicar o impeditivo
      // antes de qualquer baixa e para manter o botão desabilitado no celular.
      window.GelatosCore.produce(recipe, batches, supplies());
    } catch (error) {
      toast(error.message || 'Não é possível produzir com o estoque atual.');
      render();
      return;
    }
    productionSubmitting = true;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const date = f.date.value || today();
      if (window.GelatosCloud?.hasSession?.() && window.GelatosCloud?.registerProduction) {
        // Primeiro salvamos qualquer edição anterior deste aparelho. Depois, a
        // baixa ocorre travada no servidor junto com pedidos de clientes.
        if (cloudDirty) await syncCloudNow(true);
        if (cloudDirty) throw new Error('A nuvem ainda não confirmou as alterações deste celular. Aguarde a sincronização e tente novamente.');
        const saved = await window.GelatosCloud.registerProduction(recipe.id, batches, date);
        data = normalize(saved.state);
        rememberCloudBase(saved.state, saved.revision);
        setCloudDirty(false);
        cloudSaved();
        saveLocal();
      } else {
        // Uso sem internet continua possível; ao voltar à nuvem o aplicativo
        // conciliará a alteração antes de enviar os demais dados.
        const result = createProduction(recipe, batches, date);
        data.productions.unshift({ id: uid(), recipeId: recipe.id, recipeName: recipe.name, batches, outputQuantity: result.outputQuantity, totalCost: result.totalCost, unitCost: result.unitCost, consumed: result.consumed, date });
      }
      addNotice('production', 'Produção registrada: ' + recipe.name, qtyText(n(recipe.yieldUnits) * batches) + ' geladinho(s) foram lançados no estoque produzido.', 'production', '', currentActorId());
      save();
      state.productionBatches = '1';
      toast('Produção registrada e estoque atualizado.');
      render();
    } catch (error) {
      toast(error.message || 'Não foi possível registrar a produção.');
      render();
    } finally {
      productionSubmitting = false;
      if (submit?.isConnected) submit.disabled = false;
    }
  }
  function saveProductionEdit(form) {
    const f = form.elements;
    const old = data.productions.find(item => String(item.id) === String(control(form, 'id').value));
    const recipe = old && recipeById()[old.recipeId];
    const batches = n(f.batches.value);
    if (!old || !recipe || !(batches > 0)) {
      toast('Confira a produção.');
      return;
    }
    const snapshot = JSON.stringify({ supplies: data.supplies, readyStock: data.readyStock });
    try {
      reverseProduction(old);
      const result = createProduction(recipe, batches, f.date.value || today(), true);
      Object.assign(old, { batches, date: f.date.value || today(), outputQuantity: result.outputQuantity, totalCost: result.totalCost, unitCost: result.unitCost, consumed: result.consumed });
      state.editProduction = '';
      addNotice('production', 'Produção corrigida: ' + recipe.name, qtyText(result.outputQuantity) + ' geladinho(s) ficaram registrados na produção.', 'production', '', currentActorId());
      save();
      toast('Produção corrigida.');
      navigate('production');
    } catch (error) {
      const restore = JSON.parse(snapshot);
      data.supplies = restore.supplies;
      data.readyStock = restore.readyStock;
      toast(error.message);
    }
  }
  function saveManualReady(form) {
    const f = form.elements;
    const recipe = recipeById()[f.recipeId.value];
    const quantity = n(f.quantity.value);
    if (!recipe || !(quantity > 0)) {
      toast('Selecione uma receita e informe a quantidade.');
      return;
    }
    let unitCost = n(f.unitCost.value);
    if (!String(f.unitCost.value || '').trim()) {
      try { unitCost = fullRecipeCost(recipe).unitCost; }
      catch (_) { toast('Complete os custos da receita ou informe o custo por unidade.'); return; }
    }
    const date = f.date.value || today();
    let product = ready()[recipe.id];
    const category = categoryFor(recipe);
    if (product) {
      const oldQuantity = n(product.quantity);
      product.unitCost = round((oldQuantity * n(product.unitCost) + quantity * unitCost) / (oldQuantity + quantity));
      product.quantity = qty(oldQuantity + quantity);
      product.saleUnitPrice = n(recipe.saleUnitPrice);
      product.productCategoryId = category.id;
      product.productType = category.name;
      product.minimumStock = n(f.minimumStock.value) || n(product.minimumStock);
      product.movements.push({ id: uid(), kind: 'Cadastro manual', quantity, date });
    } else {
      product = { id: uid(), recipeId: recipe.id, name: recipe.name, productCategoryId: category.id, productType: category.name, quantity, unitCost, saleUnitPrice: n(recipe.saleUnitPrice), minimumStock: Math.max(0, n(f.minimumStock.value)), movements: [{ id: uid(), kind: 'Cadastro manual', quantity, date }] };
      data.readyStock.push(product);
    }
    save();
    toast('Estoque produzido registrado.');
    navigate('stock:ready');
  }
  function saveExpense(form, editing = false) {
    const f = form.elements;
    if (!control(form, 'name').value.trim() || !(n(f.total.value) > 0)) {
      toast('Informe a descrição e o valor.');
      return;
    }
    if (editing) {
      const item = data.expenses.find(expense => String(expense.id) === String(control(form, 'id').value));
      if (!item) return;
      Object.assign(item, { name: control(form, 'name').value.trim(), total: n(f.total.value), paymentMethod: f.payment.value, date: f.date.value || today() });
      state.editExpense = '';
      toast('Conta paga atualizada.');
    } else {
      data.expenses.unshift({ id: uid(), name: control(form, 'name').value.trim(), total: n(f.total.value), paymentMethod: f.payment.value, date: f.date.value || today(), category: 'operational' });
      toast('Conta paga registrada.');
    }
    save();
    navigate('finance:payable');
  }
  function saveOpeningFinancial(form) {
    const f = form.elements;
    const current = openingFinancial();
    const received = round(current.receipts.reduce((sum, item) => sum + n(item.total), 0));
    const paid = round(current.payments.reduce((sum, item) => sum + n(item.total), 0));
    const receivableTotal = Math.max(0, n(f.receivable.value));
    const payableTotal = Math.max(0, n(f.payable.value));
    if (receivableTotal < received || payableTotal < paid) {
      toast('O total inicial não pode ficar menor que o valor já baixado. Confira os recebimentos e pagamentos anteriores.');
      return;
    }
    data.openingFinancial = normalizeOpeningFinancial({
      ...current,
      date: f.date.value || today(),
      balances: {
        Dinheiro: Math.max(0, n(f.cash.value)),
        Pix: Math.max(0, n(f.pix.value)),
        Crédito: Math.max(0, n(f.credit.value)),
        Débito: Math.max(0, n(f.debit.value))
      },
      receivableTotal,
      receivableRemaining: round(receivableTotal - received),
      payableTotal,
      payableRemaining: round(payableTotal - paid),
      note: String(f.note.value || '').trim()
    });
    save();
    toast('Fechamento inicial salvo. O saldo por forma de pagamento foi atualizado sem alterar o lucro.');
    navigate('finance:overview');
  }
  function saveOpeningSettlement(form) {
    const f = form.elements;
    const receiving = f.kind.value === 'receive';
    const opening = openingFinancial();
    const remaining = receiving ? n(opening.receivableRemaining) : n(opening.payableRemaining);
    const total = Math.max(0, n(f.total.value));
    if (!(total > 0) || total > remaining) {
      toast('Informe um valor maior que zero e igual ou menor que o saldo pendente.');
      return;
    }
    const record = { id: uid(), total, paymentMethod: METHODS.includes(f.payment.value) ? f.payment.value : 'Pix', date: f.date.value || today(), note: String(f.note.value || '').trim() };
    if (receiving) {
      opening.receipts.unshift(record);
      opening.receivableRemaining = round(remaining - total);
    } else {
      opening.payments.unshift(record);
      opening.payableRemaining = round(remaining - total);
    }
    data.openingFinancial = normalizeOpeningFinancial(opening);
    save();
    toast(receiving ? 'Recebimento antigo registrado no saldo.' : 'Pagamento antigo registrado no saldo.');
    navigate(receiving ? 'finance:receivable' : 'finance:payable');
  }
  function saveSupplier(form, editing = false) {
    const f = form.elements;
    if (!control(form, 'name').value.trim()) {
      toast('Informe o nome do fornecedor.');
      return;
    }
    if (editing) {
      const item = data.suppliers.find(supplier => String(supplier.id) === String(control(form, 'id').value));
      if (!item) return;
      Object.assign(item, { name: control(form, 'name').value.trim(), note: f.note.value.trim() });
      state.editSupplier = '';
      toast('Fornecedor atualizado.');
    } else {
      data.suppliers.push({ id: uid(), name: control(form, 'name').value.trim(), note: f.note.value.trim() });
      toast('Fornecedor cadastrado.');
    }
    save();
    navigate('records:suppliers');
  }
  function categoryNameIsAvailable(name, exceptId = '') {
    const comparable = String(name || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    return comparable && !productCategories().some(item => String(item.id) !== String(exceptId) && String(item.name).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') === comparable);
  }
  function nextCategoryId(name) {
    const base = categorySlug(name) || 'categoria';
    let id = base;
    let suffix = 2;
    while (productCategories().some(item => item.id === id)) id = base + '-' + suffix++;
    return id;
  }
  function saveCategory(form, editing = false) {
    const name = String(control(form, 'name').value || '').trim();
    const id = editing ? String(control(form, 'id').value || '') : '';
    if (!name) { toast('Informe o nome da categoria.'); return; }
    if (!categoryNameIsAvailable(name, id)) { toast('Já existe uma categoria com este nome.'); return; }
    if (editing) {
      const category = productCategories().find(item => String(item.id) === id);
      if (!category) return;
      category.name = name;
      state.editProductCategory = '';
      toast('Categoria atualizada.');
    } else {
      data.productCategories.push({ id: nextCategoryId(name), name });
      toast('Categoria cadastrada.');
    }
    save();
    navigate('records:categories');
  }
  function saveOrderTag(form) {
    const name = String(control(form, 'name').value || '').trim();
    const key = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    if (!name) { toast('Informe o nome da tag.'); return; }
    if ((data.orderTags || []).some(tag => tag.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR') === key)) { toast('Esta tag já está cadastrada.'); return; }
    data.orderTags.push({ id: uid(), name, active: true });
    save();
    toast('Tag cadastrada.');
    navigate('records:tags');
  }
  function saveMessage(form) {
    data.settings.pixKey = form.elements.pixKey.value.trim();
    data.settings.whatsappTemplate = form.elements.whatsappTemplate.value.trim() || DEFAULT_SETTINGS.whatsappTemplate;
    save();
    toast('Mensagem e Pix atualizados.');
    navigate('settings:home');
  }
  async function saveCatalogSettings(form) {
    const f = form.elements;
    const leadDays = Math.max(2, Math.min(30, Math.round(n(f.scheduledLeadDays.value || 2))));
    const maxItems = Math.max(0, qty(f.scheduledMaxItemsPerDay.value));
    const write = async logo => {
      let catalogLogoUrl = data.settings.catalogLogoUrl || '';
      let catalogLogoDataUrl = data.settings.catalogLogoDataUrl || '';
      if (logo) {
        catalogLogoDataUrl = logo;
        if (hasMediaStorage()) {
          toast('Enviando a logo para o armazenamento econômico…');
          try {
            const uploaded = await window.GelatosCloud.uploadMedia(mediaKey('branding', 'catalogo', logo), logo);
            catalogLogoUrl = uploaded.url;
            catalogLogoDataUrl = '';
          } catch (_) { toast('A logo foi mantida neste celular; o envio será tentado na migração.'); }
        }
      }
      Object.assign(data.settings, {
        catalogName: f.catalogName.value.trim() || 'Gelatos Lele',
        catalogIntro: f.catalogIntro.value.trim(),
        catalogPhone: f.catalogPhone.value.trim(),
        businessAddress: f.businessAddress.value.trim(),
        scheduledEnabled: Boolean(f.scheduledEnabled.checked),
        scheduledLeadDays: String(leadDays),
        scheduledMaxItemsPerDay: maxItems > 0 ? String(maxItems) : '',
        catalogAvailabilityMode: 'calendar',
        catalogOpenDates: Array.from(new Set(String(f.catalogOpenDates?.value || '').split(',').filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value)))).sort(),
        catalogLogoDataUrl,
        catalogLogoUrl
      });
      save();
      toast('Informações do cardápio atualizadas.');
      navigate('settings:catalog');
    };
    const logo = f.catalogLogo?.files?.[0];
    if (!logo) { await write(''); return; }
    try { await write(await optimizeBrandImage(logo)); }
    catch (error) { toast(error.message || 'Não foi possível ler a logo.'); }
  }
  function saveDeliverySettings(form) {
    const draft = deliveryDraftFromForm(form);
    const zones = draft.zones.filter(zone => zone.city);
    if (zones.some(zone => !String(zone.fee).trim())) {
      toast('Informe o valor do frete de cada cidade ou bairro cadastrado.');
      return;
    }
    if (String(draft.deliveryModes || '').toLocaleLowerCase('pt-BR').includes('entrega') && !zones.length) {
      toast('Cadastre pelo menos um local e sua taxa de frete para usar Entrega.');
      return;
    }
    const reservationMinutes = Math.round(n(draft.reservationMinutes));
    if (reservationMinutes < 5 || reservationMinutes > 120) {
      toast('Escolha uma reserva entre 5 e 120 minutos.');
      return;
    }
    Object.assign(data.settings, {
      deliveryModes: draft.deliveryModes.trim() || 'Retirada,Entrega',
      pickupAddress: draft.pickupAddress.trim(),
      deliveryZones: zones.map(zone => zone.city.trim() + ' | ' + n(zone.fee).toFixed(2).replace('.', ',') + ' | ' + n(zone.deliveryCost).toFixed(2).replace('.', ',') + ' | ' + (zone.requiresThermasAddress ? 'thermas' : '')).join('\n'),
      freeDeliveryMinValue: draft.freeDeliveryMinValue.trim(),
      freeDeliveryMinItems: draft.freeDeliveryMinItems.trim(),
      creditFeePercent: draft.creditFeePercent.trim(),
      debitFeePercent: draft.debitFeePercent.trim(),
      reservationMinutes: String(reservationMinutes)
    });
    state.deliveryDraft = null;
    save();
    toast('Frete e opções de entrega atualizados.');
    navigate('settings:delivery');
  }
  async function optimizeCatalogImages() {
    const candidates = [
      ...data.recipes.map(recipe => ({ owner: recipe, key: 'imageData', optimize: optimizeCatalogImageData })),
      ...['homeLogoDataUrl', 'headerLogoDataUrl', 'catalogLogoDataUrl'].map(key => ({ owner: data.settings, key, optimize: optimizeBrandImageData }))
    ].filter(item => String(item.owner?.[item.key] || '').startsWith('data:image/'));
    if (!candidates.length) { toast('Não há imagens cadastradas para otimizar.'); return; }
    toast('Otimizando imagens neste celular…');
    const optimized = await Promise.all(candidates.map(async item => ({ item, value: await item.optimize(item.owner[item.key]) })));
    let changed = 0;
    optimized.forEach(({ item, value }) => {
      const current = String(item.owner[item.key] || '');
      // Só trocamos quando existe economia real, para preservar a melhor
      // imagem possível em arquivos que já estavam reduzidos.
      if (value && value.length < current.length * 0.98) { item.owner[item.key] = value; changed += 1; }
    });
    if (!changed) { toast('As imagens atuais já estão leves.'); return; }
    save();
    toast(changed + (changed === 1 ? ' imagem foi otimizada.' : ' imagens foram otimizadas.'));
    render();
  }
  const catalogMediaTargets = () => [
    ...data.recipes.map(recipe => ({ owner: recipe, dataKey: 'imageData', urlKey: 'imageUrl', keyKey: 'imageKey', folder: 'recipes', id: recipe.id, label: recipe.name })),
    { owner: data.settings, dataKey: 'homeLogoDataUrl', urlKey: 'homeLogoUrl', keyKey: 'homeLogoKey', folder: 'branding', id: 'logo-inicial', label: 'logo inicial' },
    { owner: data.settings, dataKey: 'headerLogoDataUrl', urlKey: 'headerLogoUrl', keyKey: 'headerLogoKey', folder: 'branding', id: 'logo-cabecalho', label: 'logo do cabeçalho' },
    { owner: data.settings, dataKey: 'catalogLogoDataUrl', urlKey: 'catalogLogoUrl', keyKey: 'catalogLogoKey', folder: 'branding', id: 'logo-catalogo', label: 'logo do cardápio' }
  ];
  async function uploadCatalogMedia(item, source) {
    const uploaded = await window.GelatosCloud.uploadMedia(mediaKey(item.folder, item.id, source), source);
    // Não apagamos a cópia existente sem confirmar que o arquivo pode ser
    // lido pelo mesmo endereço público usado pelo cardápio do cliente.
    const check = await fetch(uploaded.url, { cache: 'no-store' });
    if (!check.ok || !String(check.headers.get('content-type') || '').startsWith('image/')) throw new Error('A imagem foi enviada, mas não pôde ser confirmada no armazenamento.');
    return uploaded;
  }
  async function moveCatalogMedia(candidates, recovery = false) {
    if (!candidates.length) { toast(recovery ? 'A cópia segura não possui imagens para recuperar.' : 'Não há fotos ou logos antigas para migrar.'); return; }
    let sent = 0;
    let failed = 0;
    for (const item of candidates) {
      toast('Movendo imagem ' + (sent + failed + 1) + ' de ' + candidates.length + ' para o armazenamento econômico…');
      try {
        const source = item.source || item.owner[item.dataKey];
        const uploaded = await uploadCatalogMedia(item, source);
        item.owner[item.urlKey] = uploaded.url;
        item.owner[item.keyKey] = uploaded.key;
        item.owner[item.dataKey] = '';
        sent += 1;
      } catch (_) { failed += 1; }
    }
    if (sent) { save(); await syncCloudNow(true); }
    render();
    toast(failed ? sent + ' imagem(ns) confirmada(s); ' + failed + ' ainda será(ão) tentada(s) depois.' : sent + (sent === 1 ? ' imagem foi confirmada' : ' imagens foram confirmadas') + ' no armazenamento econômico.');
  }
  async function migrateCatalogMedia() {
    if (!hasMediaStorage()) { toast('Entre na nuvem e conclua a configuração do armazenamento de imagens primeiro.'); return; }
    await moveCatalogMedia(catalogMediaTargets().filter(item => String(item.owner?.[item.dataKey] || '').startsWith('data:image/')));
  }
  async function recoverCatalogMedia() {
    if (!hasMediaStorage()) { toast('Entre na nuvem e conclua a configuração do armazenamento de imagens primeiro.'); return; }
    toast('Buscando somente as imagens na cópia segura da nuvem…');
    try {
      const backup = await window.GelatosCloud.getMediaRecovery();
      const recipes = new Map((Array.isArray(backup?.recipes) ? backup.recipes : []).map(item => [String(item?.id || ''), String(item?.imageData || '')]));
      const logos = backup?.logos && typeof backup.logos === 'object' ? backup.logos : {};
      const candidates = catalogMediaTargets().map(item => ({
        ...item,
        source: item.folder === 'recipes' ? recipes.get(String(item.id)) : String(logos[item.dataKey] || '')
      })).filter(item => String(item.source || '').startsWith('data:image/'));
      await moveCatalogMedia(candidates, true);
    } catch (error) {
      toast(error.message || 'Não foi possível acessar a cópia segura de imagens.');
    }
  }
  async function saveAppearance(form) {
    const f = form.elements;
    const files = [{ file: f.homeLogo.files[0], key: 'homeLogoDataUrl' }, { file: f.headerLogo.files[0], key: 'headerLogoDataUrl' }].filter(item => item.file);
    if (!files.length) {
      toast('Escolha ao menos uma imagem para trocar a logo.');
      return;
    }
    try {
      const items = await Promise.all(files.map(async item => ({ key: item.key, value: await optimizeBrandImage(item.file) })));
      for (const item of items) {
        const urlKey = item.key.replace('DataUrl', 'Url');
        data.settings[item.key] = item.value;
        if (hasMediaStorage()) {
          toast('Enviando a logo para o armazenamento econômico…');
          try {
            const uploaded = await window.GelatosCloud.uploadMedia(mediaKey('branding', urlKey, item.value), item.value);
            data.settings[urlKey] = uploaded.url;
            data.settings[item.key] = '';
          } catch (_) { toast('A logo foi mantida neste celular; o envio será tentado na migração.'); }
        }
      }
      save();
      toast('Logo atualizada.');
      navigate('settings:appearance');
    } catch (error) { toast(error.message || 'Não foi possível ler a logo.'); }
  }
  function markPaid(id) {
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order || order.status !== 'confirmed') return;
    order.status = 'paid';
    order.paidAt = today();
    addNotice('payment', 'Pagamento recebido: ' + order.customer, money(order.total) + ' entrou em ' + order.paymentMethod + '.', 'reports-finance', '', currentActorId());
    save();
    toast('Pagamento registrado. Esta venda agora entra no faturamento e lucro.');
    render();
  }
  async function approveOrder(id) {
    if (!await confirmLatestStock()) return;
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order || order.status !== 'reserved') {
      toast('Esta reserva não está mais aguardando aprovação. Atualize a lista para conferir.');
      return;
    }
    if (order.reservationExpiresAt && new Date(order.reservationExpiresAt).getTime() <= Date.now()) {
      toast('Esta reserva venceu. Atualizando o estoque agora.');
      forceCloudRefresh();
      return;
    }
    order.status = 'confirmed';
    order.approvedAt = new Date().toISOString();
    order.reservationExpiresAt = '';
    addNotice('order', 'Pedido aprovado: ' + order.customer, 'Total de ' + money(order.total) + ' aguardando pagamento.', 'orders-history', '', currentActorId());
    save();
    toast('Pedido aprovado. Agora você pode separar e enviar a confirmação.');
    render();
  }
  async function confirmReservedScheduledOrder(id) {
    if (!await confirmLatestStock()) return;
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!scheduledReadyToConfirm(order)) {
      toast('A reserva não está mais completa. Confira o pedido antes de confirmar.');
      return;
    }
    // Pedidos de encomenda do cardápio podem chegar 100% reservados e ainda
    // programados. A confirmação só muda a etapa, sem baixar o estoque de novo.
    order.status = 'confirmed';
    order.stockReserved = true;
    order.stockReservedAt = new Date().toISOString();
    save();
    toast('Encomenda confirmada. Todos os itens já estavam reservados; agora você pode receber o pagamento.');
    render();
  }
  function startScheduledProduction(id) {
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order || order.status !== 'scheduled') return;
    const pending = orderPendingQuantity(order);
    if (!(pending > 0)) {
      toast('Todos os itens desta encomenda já foram separados do estoque.');
      return;
    }
    order.status = 'production';
    order.productionStartedAt = new Date().toISOString();
    addNotice('order', 'Encomenda em produção: ' + order.customer, 'Produza ' + qtyText(pending) + ' geladinho(s) pendente(s) para ' + brDate(order.scheduledFor || order.dueDate) + '.', 'production', '', currentActorId());
    save();
    toast('Encomenda marcada como em produção. Os itens já separados continuam reservados; produza apenas o que falta.');
    render();
  }
  async function reserveScheduledOrder(id) {
    if (!await confirmLatestStock()) return;
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order || order.status !== 'production' || orderFullyReserved(order)) return;
    const snapshot = JSON.stringify(data.readyStock);
    const orderSnapshot = JSON.stringify(order);
    try {
      const result = reservePendingScheduledOrder(order, today(), 'Reserva de item pendente para encomenda');
      if (result.pendingQuantity <= 0) {
        order.status = 'confirmed';
        order.stockReserved = true;
        order.stockReservedAt = new Date().toISOString();
        addNotice('order', 'Encomenda pronta para separar: ' + order.customer, 'Todos os itens foram reservados para ' + brDate(order.scheduledFor || order.dueDate) + '.', 'orders-history', '', currentActorId());
      } else {
        addNotice('order', 'Reserva parcial atualizada: ' + order.customer, qtyText(result.reservedQuantity) + ' item(ns) separado(s); ainda faltam ' + qtyText(result.pendingQuantity) + '.', 'production', '', currentActorId());
      }
      save();
      toast(result.pendingQuantity <= 0
        ? 'Todos os itens pendentes foram reservados. Agora você pode separar e receber o pagamento.'
        : qtyText(result.reservedQuantity) + ' item(ns) foram separados. Ainda faltam ' + qtyText(result.pendingQuantity) + ' para produzir.');
      render();
    } catch (error) {
      data.readyStock = JSON.parse(snapshot);
      // A falha em um sabor não deve deixar no pedido a reserva de um sabor
      // anterior cujo movimento de estoque acabou de ser estornado.
      Object.assign(order, JSON.parse(orderSnapshot));
      toast(error.message || 'Não foi possível reservar os itens produzidos.');
    }
  }
  async function cancelOrder(id) {
    if (!await confirmLatestStock()) return;
    const order = data.orders.find(item => String(item.id) === String(id));
    const returnsStock = order?.orderKind === 'scheduled' ? hasScheduledReservation(order) : order?.stockReserved !== false;
    const question = order?.status === 'paid'
      ? 'Este pedido já foi marcado como pago. Confirme somente depois de devolver ou combinar o valor com o cliente. Cancelar' + (returnsStock ? ' devolverá os geladinhos ao estoque' : ' não movimentará estoque, pois a encomenda ainda não foi reservada') + ' e retirará a venda do faturamento.'
      : returnsStock ? 'Cancelar este pedido e devolver os geladinhos que já foram separados ao estoque?' : 'Cancelar esta encomenda? Nenhum geladinho será devolvido porque ainda não havia item separado.';
    if (!order || orderHistoryLocked(order) || !confirm(question)) return;
    returnOrder(order, today(), 'Pedido cancelado');
    order.status = 'cancelled';
    order.cancelledAt = today();
    save();
    toast(returnsStock ? 'Pedido cancelado e itens separados devolvidos ao estoque.' : 'Encomenda cancelada sem movimentar o estoque pronto.');
    render();
  }
  async function deleteOrder(id) {
    if (!await confirmLatestStock()) return;
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order || order.archived) return;
    if (order.status === 'paid') {
      toast('Pedidos pagos não podem ser arquivados como se nunca tivessem existido. Use Cancelar após tratar o reembolso.');
      return;
    }
    const closed = orderHistoryLocked(order);
    if (!confirm(closed ? 'Arquivar este pedido encerrado? Ele continuará nos relatórios.' : 'Cancelar e arquivar este pedido? Os geladinhos que já estavam reservados voltarão ao estoque e o histórico será preservado.')) return;
    if (!closed) {
      returnOrder(order, today(), 'Pedido cancelado e arquivado');
      order.status = 'cancelled';
      order.cancelledAt = today();
    }
    order.archived = true;
    save();
    toast('Pedido arquivado. O histórico continua nos relatórios.');
    render();
  }
  function deleteSupply(id) {
    const item = supplies()[id];
    if (!item || !confirm('Excluir este cadastro?')) return;
    const linked = data.recipes.some(recipe => recipe.items.some(line => String(line.supplyId) === String(id))) || data.productions.some(production => (production.consumed || []).some(line => String(line.supplyId) === String(id)));
    if (linked) {
      toast('Não é possível excluir: o item já é usado em uma receita ou produção. Edite-o em vez disso.');
      return;
    }
    const hasHistory = item.movements.length || data.purchases.some(entry => String(entry.supplyId) === String(id)) || data.expenses.some(entry => String(entry.supplyId) === String(id));
    if (hasHistory) {
      if (n(item.quantity) !== 0) {
        toast('Para arquivar este item com histórico, primeiro corrija a quantidade para zero e informe o motivo.');
        return;
      }
      item.active = false;
      item.archivedAt = today();
      save();
      toast('Item arquivado. Compras e financeiro foram preservados.');
      navigate('stock:' + (item.category === 'supply' ? 'supply' : 'ingredient'));
      return;
    }
    data.supplies = data.supplies.filter(entry => String(entry.id) !== String(id));
    save();
    toast('Cadastro excluído.');
    navigate('stock:ingredient');
  }
  function restoreSupply(id) {
    const item = supplies()[id];
    if (!item || item.active !== false) return;
    item.active = true;
    item.archivedAt = '';
    save();
    toast('Item reativado no estoque.');
    navigate('stock:' + (item.category === 'supply' ? 'supply' : 'ingredient'));
  }
  function deleteReady(id) {
    const item = ready()[id];
    if (!item || !confirm('Excluir este cadastro de estoque produzido?')) return;
    if (n(item.quantity) !== 0 || data.orders.some(order => order.status !== 'cancelled' && order.items.some(line => String(line.productId) === String(id)))) {
      toast('Somente um cadastro vazio, sem pedido ativo, pode ser excluído.');
      return;
    }
    data.readyStock = data.readyStock.filter(entry => String(entry.recipeId) !== String(id));
    save();
    toast('Cadastro excluído.');
    navigate('stock:ready');
  }
  function deleteRecipe(id) {
    const recipe = recipeById()[id];
    if (!recipe || !confirm('Excluir esta receita?')) return;
    const linked = data.productions.some(item => String(item.recipeId) === String(id)) || data.readyStock.some(item => String(item.recipeId) === String(id)) || data.orders.some(order => order.items.some(line => String(line.productId) === String(id)));
    if (linked) {
      toast('Não é possível excluir: há produção, estoque ou pedido relacionado. Oculte o sabor do cardápio se não quiser mais vendê-lo.');
      return;
    }
    data.recipes = data.recipes.filter(item => String(item.id) !== String(id));
    save();
    toast('Receita excluída.');
    render();
  }
  function deleteProduction(id) {
    const production = data.productions.find(item => String(item.id) === String(id));
    if (!production || !confirm('Excluir esta produção?')) return;
    try {
      reverseProduction(production);
      data.productions = data.productions.filter(item => String(item.id) !== String(id));
      save();
      toast('Produção excluída e insumos devolvidos.');
      navigate('production');
    } catch (error) { toast(error.message); }
  }
  function deleteExpense(id) {
    const expense = data.expenses.find(item => String(item.id) === String(id));
    if (!expense || expense.category === 'purchase' || !confirm('Anular esta conta paga? Ela sairá do resultado, mas ficará registrada no histórico.')) return;
    expense.voided = true;
    expense.voidedAt = today();
    state.editExpense = '';
    save();
    toast('Conta anulada. O histórico financeiro foi preservado.');
    navigate('finance:payable');
  }
  function restoreExpense(id) {
    const expense = data.expenses.find(item => String(item.id) === String(id));
    if (!expense || !expense.voided) return;
    expense.voided = false;
    expense.voidedAt = '';
    save();
    toast('Conta restaurada no financeiro.');
    navigate('finance:payable');
  }
  function deleteSupplier(id) {
    if (!data.suppliers.some(item => String(item.id) === String(id)) || !confirm('Excluir este fornecedor?')) return;
    data.suppliers = data.suppliers.filter(item => String(item.id) !== String(id));
    state.editSupplier = '';
    save();
    toast('Fornecedor excluído.');
    navigate('records:suppliers');
  }
  function deleteCategory(id) {
    const category = productCategories().find(item => String(item.id) === String(id));
    if (!category || !confirm('Excluir a categoria "' + category.name + '"?')) return;
    const linked = data.recipes.filter(recipe => categoryFor(recipe).id === category.id);
    if (linked.length) {
      toast('Não é possível excluir: ' + linked.length + (linked.length === 1 ? ' receita usa esta categoria.' : ' receitas usam esta categoria.'));
      return;
    }
    if (productCategories().length <= 1) {
      toast('Mantenha pelo menos uma categoria cadastrada.');
      return;
    }
    data.productCategories = productCategories().filter(item => item.id !== category.id);
    state.editProductCategory = '';
    save();
    toast('Categoria excluída.');
    navigate('records:categories');
  }
  function shareConfirmation(title, text, phone) {
    // No celular, a folha nativa permite escolher WhatsApp pessoal, Business
    // ou outro app. No computador, mantemos o link convencional como reserva.
    if (navigator.share) {
      navigator.share({ title, text }).catch(() => {});
      return;
    }
    const digits = String(phone || '').replace(/\D/g, '');
    const number = digits ? (digits.startsWith('55') ? digits : '55' + digits) : '';
    window.open('https://wa.me/' + number + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }
  function sendOrder(id) {
    const order = data.orders.find(item => String(item.id) === String(id));
    if (!order) return;
    const lines = order.items.length === 1
      ? round(order.items[0].quantity) + '  ' + order.items[0].productName
      : order.items.map(line => round(line.quantity) + '  ' + line.productName + '  ' + money(line.total)).join('\n');
    const text = data.settings.whatsappTemplate
      .replace(/\{nome\}/g, order.customer)
      .replace(/\{itens\}/g, lines)
      .replace(/\{total\}/g, money(order.total))
      .replace(/\{pix\}/g, data.settings.pixKey || 'A combinar')
      .replace(/\{data_entrega\}/g, brDate(order.scheduledFor || order.dueDate || order.date));
    shareConfirmation('Pedido Gelatos Lele', text, order.phone);
  }
  function sendResaleConfirmation(id) {
    const order = resaleOrders().find(item => String(item.id) === String(id));
    if (!order || ['cancelled', 'expired'].includes(order.status)) return;
    const reseller = resellerById()[order.resellerId];
    const recipient = reseller?.name || order.customer || 'revendedora';
    const lines = (order.items || []).map(line => round(line.quantity) + ' × ' + line.productName + ' — ' + money(line.total)).join('\n');
    const payment = order.status === 'paid' ? 'Pagamento: recebido' : 'Forma de pagamento: ' + (order.paymentMethod || 'a combinar');
    const due = order.dueDate ? '\nPrazo combinado: ' + brDate(order.dueDate) : '';
    const text = 'Olá, ' + recipient + '!\n\nSegue a confirmação da sua compra para revenda na Gelatos Lele.\n\n' + lines + '\n\nValor total: ' + money(order.total) + '\n' + payment + due;
    shareConfirmation('Confirmação de revenda Gelatos Lele', text, order.phone || reseller?.phone);
  }
  function backup() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'backup-gelatos-lele-' + today() + '.json');
    toast('Backup baixado.');
  }
  function restore(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        if (!Array.isArray(imported.supplies) || !Array.isArray(imported.recipes)) throw new Error();
        state.restorePreview = normalize(imported);
        state.screen = 'settings-restore-preview';
        toast('Confira o conteúdo do backup antes de restaurar.');
        render();
      } catch (_) { toast('Não foi possível restaurar este arquivo.'); }
    };
    reader.readAsText(file);
  }
  function copyCatalogLink() {
    const link = catalogLink();
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(() => toast('Link do cardápio copiado.')).catch(() => prompt('Copie este link para enviar ao cliente:', link));
    } else prompt('Copie este link para enviar ao cliente:', link);
  }
  function cloudAuthMessage(error) {
    const text = String(error?.message || '');
    if (window.GelatosCloud?.isConnectionError?.(error)) return 'A sincronização não está disponível agora. Sua senha não foi validada e nenhum dado foi alterado. Tente novamente mais tarde.';
    if (/invalid login credentials/i.test(text)) return 'E-mail ou senha não conferem. Confira e tente novamente.';
    if (/email not confirmed/i.test(text)) return 'Confirme o e-mail deste acesso antes de entrar.';
    return text || 'Não foi possível entrar agora. Tente novamente.';
  }
  async function authenticateCloud(form) {
    const email = String(form.elements.email.value || '').trim();
    const password = String(form.elements.password.value || '');
    state.cloudAuthEmail = email;
    state.cloudAuthError = '';
    if (!email || password.length < 8) { state.cloudAuthError = 'Informe seu e-mail e uma senha com pelo menos 8 caracteres.'; render({ preserveScroll: true }); return; }
    try {
      await window.GelatosCloud.signIn(email, password);
      try {
        const remote = await window.GelatosCloud.getState();
        data = normalize(remote.state);
        rememberCloudBase(data, remote.revision);
        setCloudDirty(false);
        cloudSaved();
        saveLocal();
        toast('Dados da empresa carregados da nuvem.');
        navigate('home');
      } catch (error) {
        window.GelatosCloud.signOut();
        clearCloudMetadata();
        state.cloudAuthError = cloudAuthMessage(error);
        render({ preserveScroll: true });
      }
    } catch (error) { state.cloudAuthError = cloudAuthMessage(error); render({ preserveScroll: true }); }
  }
  async function requestCloudPasswordReset(form) {
    const email = String(form.elements.email.value || '').trim();
    state.cloudAuthEmail = email;
    state.cloudAuthError = '';
    if (!email) { state.cloudAuthError = 'Informe o e-mail usado para entrar.'; render({ preserveScroll: true }); return; }
    try {
      await window.GelatosCloud.resetPassword(email);
      state.cloudAuthView = 'reset-sent';
      render({ preserveScroll: true });
    } catch (error) { state.cloudAuthError = cloudAuthMessage(error); render({ preserveScroll: true }); }
  }
  async function updateCloudPassword(form) {
    const password = String(form.elements.password.value || '');
    const confirmation = String(form.elements.confirmPassword.value || '');
    state.cloudAuthError = '';
    if (password.length < 8) { state.cloudAuthError = 'Use uma senha com pelo menos 8 caracteres.'; render({ preserveScroll: true }); return; }
    if (password !== confirmation) { state.cloudAuthError = 'As duas senhas precisam ser iguais.'; render({ preserveScroll: true }); return; }
    try {
      await window.GelatosCloud.updatePassword(password);
      state.cloudAuthView = 'signin';
      state.cloudAuthError = '';
      window.GelatosCloud.signOut();
      render({ preserveScroll: true });
      toast('Senha atualizada. Entre com a nova senha.');
    } catch (error) { state.cloudAuthError = cloudAuthMessage(error); render({ preserveScroll: true }); }
  }
  async function activateCloud(form) {
    const code = String(form.elements.activationCode.value || '').trim();
    if (!code) { toast('Informe o código de ativação.'); return; }
    try {
      const claimed = await window.GelatosCloud.claimStore(code);
      rememberCloudBase(data, claimed.revision);
      const saved = await window.GelatosCloud.saveState(data, cloudRevision);
      rememberCloudBase(data, saved.revision);
      setCloudDirty(false);
      cloudSaved();
      saveLocal();
      toast('Empresa ativada e dados enviados para a nuvem.');
      navigate('home');
    } catch (error) { toast(error.message || 'Não foi possível ativar a empresa.'); }
  }
  async function migrateCloudToCloudflare(form) {
    const email = String(form.elements.email.value || '').trim();
    const password = String(form.elements.password.value || '');
    const confirmation = String(form.elements.confirmPassword.value || '');
    const activationCode = String(form.elements.activationCode.value || '').trim();
    state.cloudAuthEmail = email;
    state.cloudAuthError = '';
    if (!email || password.length < 8 || !activationCode) {
      state.cloudAuthError = 'Informe e-mail, uma senha de pelo menos 8 caracteres e o código de migração.';
      render({ preserveScroll: true });
      return;
    }
    if (password !== confirmation) {
      state.cloudAuthError = 'As duas senhas precisam ser iguais.';
      render({ preserveScroll: true });
      return;
    }
    try {
      const migrated = await window.GelatosCloud.bootstrapMigration({ email, password, activationCode, localState: data });
      const remote = await window.GelatosCloud.getState();
      data = normalize(remote.state);
      rememberCloudBase(data, remote.revision || migrated.revision || 1);
      setCloudDirty(false);
      cloudSaved();
      saveLocal();
      toast('Empresa migrada para a nova nuvem. O Supabase foi preservado somente como cópia de segurança.');
      navigate('home');
    } catch (error) {
      state.cloudAuthError = cloudAuthMessage(error);
      render({ preserveScroll: true });
    }
  }
  async function forceCloudRefresh() {
    try {
      const remote = await window.GelatosCloud.getState();
      cloudRead();
      if (cloudDirty) {
        data = reconcileCloudState(remote.state).merged;
        rememberCloudBase(remote.state, remote.revision);
        setCloudDirty(!sameData(data, normalize(remote.state)));
        cloudSaved();
        saveLocal();
        render();
        queueCloudSave();
        toast('Alterações locais e da nuvem foram conciliadas.');
        return;
      }
      data = normalize(remote.state);
      rememberCloudBase(data, remote.revision);
      setCloudDirty(false);
      cloudSaved();
      saveLocal();
      render();
      toast('Dados atualizados pela nuvem.');
    } catch (error) { cloudFailed(error); toast(error.message || 'Não foi possível atualizar agora.'); }
  }
  async function loadTeamMembers() {
    if (!window.GelatosCloud?.hasSession()) {
      state.teamMembers = [];
      state.teamError = 'Entre na nuvem antes de gerenciar a equipe.';
      if (state.screen === 'settings-team') render();
      return;
    }
    state.teamError = '';
    try {
      const result = await window.GelatosCloud.listMembers();
      state.teamMembers = Array.isArray(result?.members) ? result.members : [];
    } catch (error) {
      state.teamError = error.message || 'Não foi possível carregar os acessos.';
    }
    if (state.screen === 'settings-team') render();
  }
  async function saveTeamMember(form) {
    const email = String(form.elements.email.value || '').trim();
    const role = String(form.elements.role.value || 'manager');
    const password = String(form.elements.password.value || '');
    if (!email || password.length < 8) { toast('Informe e-mail e uma senha provisória de pelo menos 8 caracteres.'); return; }
    try {
      await window.GelatosCloud.addMember(email, role, password);
      toast('Acesso criado para ' + email + '.');
      await loadTeamMembers();
    } catch (error) { toast(error.message || 'Não foi possível liberar este acesso.'); }
  }
  async function removeTeamMember(userId) {
    if (!confirm('Remover o acesso desta pessoa? Ela deixará de entrar nos dados da empresa.')) return;
    try {
      await window.GelatosCloud.removeMember(userId);
      toast('Acesso removido.');
      await loadTeamMembers();
    } catch (error) { toast(error.message || 'Não foi possível remover este acesso.'); }
  }
  async function loadServerBackups() {
    if (!window.GelatosCloud?.hasSession()) return;
    state.serverBackupError = '';
    try {
      const result = await window.GelatosCloud.listBackups();
      state.serverBackups = Array.isArray(result?.backups) ? result.backups : [];
    } catch (error) {
      state.serverBackups = [];
      state.serverBackupError = error.message || 'Não foi possível carregar o histórico da nuvem.';
    }
    if (state.screen === 'settings-backup') render();
  }
  async function restoreServerBackup(snapshotDate) {
    if (!confirm('Restaurar a cópia de ' + brDate(snapshotDate) + '? O estado atual também será guardado antes da restauração.')) return;
    try {
      const result = await window.GelatosCloud.restoreBackup(snapshotDate);
      data = normalize(result.state);
      rememberCloudBase(data, result.revision);
      setCloudDirty(false);
      saveLocal();
      toast('Versão restaurada da nuvem. Confira os dados antes de continuar.');
      navigate('home');
    } catch (error) { toast(error.message || 'Não foi possível restaurar esta versão.'); }
  }
  function downloadBlob(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  }
  function xmlText(value) { return esc(String(value ?? '')).replace(/\n/g, ' '); }
  function crc32(bytes) {
    let crc = 0 ^ -1;
    for (let i = 0; i < bytes.length; i += 1) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
    return (crc ^ -1) >>> 0;
  }
  const CRC_TABLE = (() => {
    const table = [];
    for (let i = 0; i < 256; i += 1) {
      let value = i;
      for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
      table[i] = value >>> 0;
    }
    return table;
  })();
  const u16 = value => [value & 255, (value >>> 8) & 255];
  const u32 = value => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
  function zip(files) {
    const encode = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    files.forEach(file => {
      const name = encode.encode(file.name);
      const body = encode.encode(file.body);
      const crc = crc32(body);
      const local = new Uint8Array([...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(body.length), ...u32(body.length), ...u16(name.length), ...u16(0), ...name, ...body]);
      parts.push(local);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(body.length), ...u32(body.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name]));
      offset += local.length;
    });
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    return new Blob([...parts, ...central, new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(centralSize), ...u32(offset), ...u16(0)])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function exportXlsx() {
    const kind = state.screen.replace('reports-', '');
    const rows = reportRows(kind);
    const contentRows = rows.map(row => kind === 'orders'
      ? [brDate(row.date), row.name, row.items, row.quantity, row.location, row.payment, row.status, row.value]
      : kind === 'finance'
        ? [brDate(row.date), row.name, row.type, row.payment, row.value]
        : kind === 'production'
          ? [row.name, row.quantity, row.batches, row.value, (row.flavors || []).join(' · ')]
        : [brDate(row.date), row.name, row.type, (row.quantity >= 0 ? '+ ' : '− ') + Math.abs(row.quantity) + ' ' + row.unit, row.value]);
    const sheets = [{ name: kind === 'orders' ? 'Pedidos' : 'Relatório', rows: [state.exportHeadings || [], ...contentRows] }];
    if (kind === 'orders') {
      const lines = rows.flatMap(row => row.lines.map(line => [row.orderId, brDate(row.date), row.name, row.status, line.name, line.quantity, line.pending]));
      const totals = summarizeFlavors(rows.map(row => row.lines));
      sheets.push({ name: 'Itens por pedido', rows: [['Pedido (ID)', 'Data', 'Cliente', 'Situação', 'Sabor', 'Quantidade', 'A produzir'], ...lines] });
      sheets.push({ name: 'Totais por sabor', rows: [['Sabor', 'Quantidade dos pedidos filtrados', 'A produzir'], ...totals.map(row => [row.name, row.quantity, row.pending]), ['TOTAL', qty(totals.reduce((sum, row) => sum + row.quantity, 0)), qty(totals.reduce((sum, row) => sum + row.pending, 0))]] });
    }
    const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const sheetXml = rows => {
      const cells = rows.map((row, rowIndex) => '<row r="' + (rowIndex + 1) + '">' + row.map((value, column) => '<c r="' + String.fromCharCode(65 + column) + (rowIndex + 1) + '" t="' + (typeof value === 'number' ? 'n' : 'inlineStr') + '">' + (typeof value === 'number' ? '<v>' + value + '</v>' : '<is><t>' + xmlText(value) + '</t></is>') + '</c>').join('') + '</row>').join('');
      const widths = (rows[0] || []).map((_, col) => Math.min(68, Math.max(13, ...rows.slice(0, 500).map(row => String(row[col] ?? '').length + 2))));
      return header + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map((width, index) => '<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + width + '" customWidth="1"/>').join('') + '</cols><sheetData>' + cells + '</sheetData></worksheet>';
    };
    const types = header + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i+1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
    const rels = header + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    const workbook = header + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((sheet, i) => '<sheet name="' + xmlText(sheet.name) + '" sheetId="' + (i+1) + '" r:id="rId' + (i+1) + '"/>').join('') + '</sheets></workbook>';
    const workbookRels = header + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => '<Relationship Id="rId' + (i+1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i+1) + '.xml"/>').join('') + '</Relationships>';
    downloadBlob(zip([{ name: '[Content_Types].xml', body: types }, { name: '_rels/.rels', body: rels }, { name: 'xl/workbook.xml', body: workbook }, { name: 'xl/_rels/workbook.xml.rels', body: workbookRels }, ...sheets.map((sheet, i) => ({ name: 'xl/worksheets/sheet' + (i+1) + '.xml', body: sheetXml(sheet.rows) }))]), 'relatorio-gelatos-lele-' + kind + '-' + today() + '.xlsx');
    toast('Relatório Excel baixado.');
  }
  function base64UrlToBytes(value) {
    const padded = String(value || '').replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - String(value || '').length % 4) % 4);
    const raw = atob(padded);
    return Uint8Array.from(raw, char => char.charCodeAt(0));
  }
  async function enablePushNotifications() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') throw new Error('Abra o aplicativo instalado pelo Chrome neste celular para receber notificações.');
      if (!window.GelatosCloud?.hasSession?.()) throw new Error('Entre na nuvem antes de ativar as notificações.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('A permissão de notificações não foi concedida neste celular.');
      const config = await window.GelatosCloud.getPushConfig();
      if (!config?.enabled || !config?.publicKey) throw new Error('As notificações ainda estão sendo preparadas na nuvem. Tente novamente em alguns minutos.');
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      // Uma inscrição antiga pode continuar sendo aceita pelo serviço de push
      // mesmo depois de o Android deixar de apresentá-la. Renovamos o vínculo
      // ao ativar novamente, para o aviso chegar sempre ao registro atual do
      // aplicativo instalado neste celular.
      if (subscription) {
        try { await window.GelatosCloud.unsubscribePush(subscription.endpoint); } catch (_) {}
        await subscription.unsubscribe();
      }
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(config.publicKey) });
      await window.GelatosCloud.subscribePush(subscription.toJSON());
      toast('Notificações ativadas e renovadas neste celular.');
      render({ preserveScroll: true });
    } catch (error) { toast(error.message || 'Não foi possível ativar as notificações.'); }
  }
  async function disablePushNotifications() {
    try {
      const registration = await navigator.serviceWorker?.ready;
      const subscription = await registration?.pushManager?.getSubscription();
      if (subscription) {
        await window.GelatosCloud?.unsubscribePush?.(subscription.endpoint);
        await subscription.unsubscribe();
      }
      toast('Notificações desativadas neste celular.');
      render({ preserveScroll: true });
    } catch (error) { toast(error.message || 'Não foi possível desativar as notificações.'); }
  }
  async function testPushNotifications() {
    try {
      if (!window.GelatosCloud?.hasSession?.()) throw new Error('Entre na nuvem antes de testar as notificações.');
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') throw new Error('Permita as notificações neste celular antes de fazer o teste.');
      const registration = await navigator.serviceWorker?.ready;
      if (!registration) throw new Error('O aplicativo ainda está sendo preparado. Feche e abra novamente antes de testar.');
      const result = await window.GelatosCloud.testPush();
      toast(result?.delivered ? 'Aviso enviado pela nuvem. Ele deve aparecer como “Teste de notificação”.' : 'Não foi possível entregar o aviso de teste.');
    } catch (error) { toast(error.message || 'Não foi possível testar as notificações.'); }
  }
  document.addEventListener('click', event => {
    const route = event.target.closest('[data-route]');
    if (route) {
      event.preventDefault();
      navigate(route.dataset.route);
      return;
    }
    const group = event.target.closest('[data-menu]');
    if (group) {
      state.menu = state.menu === group.dataset.menu ? '' : group.dataset.menu;
      document.querySelectorAll('.drawer [data-menu]').forEach(button => { const open = state.menu === button.dataset.menu; button.closest('.nav-group')?.classList.toggle('open', open); button.setAttribute('aria-expanded', String(open)); });
      return;
    }
    const actionNode = event.target.closest('[data-action]');
    if (!actionNode) {
      if (event.target.id === 'installCta' && deferredInstall) {
        deferredInstall.prompt();
        deferredInstall.userChoice.finally(() => { deferredInstall = null; $('#installCta')?.setAttribute('hidden', ''); });
      }
      return;
    }
    const action = actionNode.dataset.action;
    const id = actionNode.dataset.id;
    if (action === 'open-menu') { document.body.classList.add('drawer-open'); return; }
    if (action === 'close-menu') { document.body.classList.remove('drawer-open'); return; }
    if (action === 'go-back') { navigate(actionNode.dataset.route || 'home'); return; }
    if (action === 'capture-order-location') { captureOrderLocation(); return; }
    if (action === 'clear-order-location') { state.orderDraft = { ...orderDraftFromForm($('#orderForm') || $('#orderEditForm')), locationUrl: '' }; render({ preserveScroll: true }); return; }
    if (action === 'cloud-auth-reset') { state.cloudAuthView = 'reset'; state.cloudAuthError = ''; render({ preserveScroll: true }); return; }
    if (action === 'cloud-auth-signin') { state.cloudAuthView = 'signin'; state.cloudAuthError = ''; render({ preserveScroll: true }); return; }
    if (action === 'cloud-auth-migration') { state.cloudAuthView = 'migration'; state.cloudAuthError = ''; render({ preserveScroll: true }); return; }
    if (action === 'cloud-auth-change-password') { state.cloudAuthView = 'update-password'; state.cloudAuthError = ''; render({ preserveScroll: true }); return; }
    if (action === 'enable-push-notifications') { enablePushNotifications(); return; }
    if (action === 'test-push-notifications') { testPushNotifications(); return; }
    if (action === 'disable-push-notifications') { disablePushNotifications(); return; }
    if (action === 'open-notices') { state.notices = true; render(); return; }
    if (action === 'close-notices') { state.notices = false; render(); return; }
    if (action === 'read-notices') { visibleNotifications().forEach(item => item.read = true); save(); render(); return; }
    if (action === 'open-notice') {
      const notice = visibleNotifications().find(item => String(item.id) === String(id));
      if (notice) { notice.read = true; save(); navigate(notice.route || 'home'); }
      return;
    }
    if (action === 'info') { state.info = { title: actionNode.dataset.infoTitle || 'Informação', text: actionNode.dataset.infoText || '' }; render(); return; }
    if (action === 'close-info') { state.info = null; render(); return; }
    if (action === 'toggle-catalog-date') {
      const form = $('#catalogSettingsForm');
      const input = form?.elements?.catalogOpenDates;
      if (!input) return;
      const selected = new Set(String(input.value || '').split(',').filter(Boolean));
      const date = String(actionNode.dataset.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      if (selected.has(date)) selected.delete(date); else selected.add(date);
      input.value = Array.from(selected).sort().join(',');
      actionNode.classList.toggle('selected', selected.has(date));
      actionNode.setAttribute('aria-pressed', String(selected.has(date)));
      return;
    }
    if (action === 'add-delivery-zone') {
      state.deliveryDraft = deliveryDraftFromForm($('#deliverySettingsForm'));
      state.deliveryDraft.zones.push({ city: '', fee: '', deliveryCost: '', requiresThermasAddress: false });
      const index = state.deliveryDraft.zones.length - 1;
      render({ preserveScroll: true, focusSelector: '[data-zone-city="' + index + '"]' });
      return;
    }
    if (action === 'remove-delivery-zone') {
      state.deliveryDraft = deliveryDraftFromForm($('#deliverySettingsForm'));
      state.deliveryDraft.zones.splice(n(actionNode.dataset.index), 1);
      render({ preserveScroll: true });
      return;
    }
    if (action === 'shift-schedule-month') {
      const cursor = calendarCursor();
      cursor.setMonth(cursor.getMonth() + n(actionNode.dataset.offset));
      state.scheduleMonth = calendarMonthKey(cursor);
      state.scheduleDay = state.scheduleMonth + '-01';
      render({ preserveScroll: true });
      return;
    }
    if (action === 'schedule-today') {
      state.scheduleMonth = today().slice(0, 7);
      state.scheduleDay = today();
      render({ preserveScroll: true });
      return;
    }
    if (action === 'select-schedule-day') {
      state.scheduleDay = actionNode.dataset.date || today();
      state.scheduleMonth = state.scheduleDay.slice(0, 7);
      render({ preserveScroll: true });
      return;
    }
    if (action === 'choose-manual-order-kind') {
      rememberOrderDraft();
      const nextKind = actionNode.dataset.kind === 'scheduled' ? 'scheduled' : 'ready';
      state.orderDraft = { ...(state.orderDraft || {}), orderKind: nextKind };
      if (nextKind === 'scheduled' && (!state.orderDraft.scheduledFor || state.orderDraft.scheduledFor < scheduledMinDate())) state.orderDraft.scheduledFor = scheduledMinDate();
      if (nextKind === 'ready') {
        let removed = false;
        state.orderLines.forEach(line => {
          if (line.productId && (!(n(ready()[line.productId]?.quantity) > 0) || recipeById()[line.productId]?.active === false)) { line.productId = ''; removed = true; }
        });
        if (removed) toast('Itens sem estoque ou ocultos do cardápio foram removidos ao voltar para pronta entrega.');
      }
      render({ preserveScroll: true });
      return;
    }
    if (action === 'add-order-line') { rememberOrderDraft(); state.orderLines.push({ productId: '', quantity: 1, discountPerUnit: 0 }); render({ preserveScroll: true }); return; }
    if (action === 'remove-order-line') { rememberOrderDraft(); state.orderLines.splice(n(actionNode.dataset.index), 1); if (!state.orderLines.length) state.orderLines.push({ productId: '', quantity: 1, discountPerUnit: 0 }); render(); return; }
    if (action === 'new-reseller') { state.editReseller = ''; state.screen = 'resale-people-edit'; render(); return; }
    if (action === 'edit-reseller') { if (resellerById()[id]) { state.editReseller = id; state.screen = 'resale-people-edit'; render(); } return; }
    if (action === 'delete-reseller') { deleteReseller(id); return; }
    if (action === 'add-resale-line') { state.resaleDraft = resaleDraftFromForm(); state.resaleLines.push({ productId: '', quantity: 1, saleUnitPrice: '' }); render({ preserveScroll: true }); return; }
    if (action === 'remove-resale-line') { state.resaleLines.splice(n(actionNode.dataset.index), 1); if (!state.resaleLines.length) state.resaleLines.push({ productId: '', quantity: 1, saleUnitPrice: '' }); state.resaleDraft = resaleDraftFromForm(); render({ preserveScroll: true }); return; }
    if (action === 'edit-order') {
      const order = data.orders.find(item => String(item.id) === String(id));
      const matchingZone = deliveryZones(data.settings.deliveryZones).find(zone => zone.name === String(order?.deliveryZone || ''));
      if (orderHistoryLocked(order)) { toast('Pedido encerrado. Cadastre um novo pedido.'); return; }
      if (order) { state.editOrder = id; state.orderLines = order.items.map(line => ({ productId: line.productId, quantity: line.quantity, discountPerUnit: n(line.discountPerUnit) })); state.orderDraft = { customer: order.customer, phone: order.phone || '', payment: order.paymentMethod, date: order.date, dueDate: order.dueDate, orderKind: order.orderKind, scheduledFor: order.scheduledFor || order.dueDate, deliveryMode: order.deliveryMode || order.mode || defaultOrderDeliveryMode(), zoneId: order.zoneId || matchingZone?.id || '', address: order.address || '', thermasGleba: order.thermasGleba || '', thermasQuadra: order.thermasQuadra || '', thermasLote: order.thermasLote || '', thermasRua: order.thermasRua || '', thermasNumero: order.thermasNumero || '', locationUrl: order.locationUrl || '' }; state.screen = 'order-edit'; render(); }
      return;
    }
    if (action === 'approve-order') { approveOrder(id); return; }
    if (action === 'confirm-reserved-scheduled-order') { confirmReservedScheduledOrder(id); return; }
    if (action === 'start-scheduled-production') { startScheduledProduction(id); return; }
    if (action === 'reserve-scheduled-order') { reserveScheduledOrder(id); return; }
    if (action === 'mark-paid') { markPaid(id); return; }
    if (action === 'cancel-order') { cancelOrder(id); return; }
    if (action === 'delete-order') { deleteOrder(id); return; }
    if (action === 'send-order') { sendOrder(id); return; }
    if (action === 'send-resale-confirmation') { sendResaleConfirmation(id); return; }
    if (action === 'edit-supply') { state.editSupply = id; state.screen = 'supply-edit'; render(); return; }
    if (action === 'delete-supply') { deleteSupply(id); return; }
    if (action === 'restore-supply') { restoreSupply(id); return; }
    if (action === 'inspect-price') { state.compareSupply = id; state.comparePrice = ''; state.compareQuantity = ''; navigate('tools:compare'); return; }
    if (action === 'edit-ready') { state.editReady = id; state.screen = 'ready-edit'; render(); return; }
    if (action === 'delete-ready') { deleteReady(id); return; }
    if (action === 'new-ready') { state.screen = 'stock-ready-manual'; render(); return; }
    if (action === 'add-recipe-line') { state.recipeDraft = recipeDraftFromScreen(); state.recipeLines.push({ supplyId: '', quantity: '', unit: '' }); render({ preserveScroll: true, focusSelector: '[data-recipe-supply="' + (state.recipeLines.length - 1) + '"]' }); return; }
    if (action === 'remove-recipe-line') { state.recipeLines.splice(n(actionNode.dataset.index), 1); if (!state.recipeLines.length) state.recipeLines.push({ supplyId: '', quantity: '', unit: '' }); state.recipeDraft = recipeDraftFromScreen(); render({ preserveScroll: true }); return; }
    if (action === 'new-recipe') { state.editRecipe = ''; state.recipeLinesLoaded = false; state.recipeLines = [{ supplyId: '', quantity: '', unit: '' }]; state.recipeDraft = null; navigate('recipes'); return; }
    if (action === 'new-recipe-category') {
      const category = productCategories().find(item => String(item.id) === String(id));
      if (!category) { toast('Categoria não encontrada. Atualize a tela e tente novamente.'); return; }
      state.editRecipe = '';
      state.recipeLinesLoaded = false;
      state.recipeLines = [{ supplyId: '', quantity: '', unit: '' }];
      state.recipeDraft = { name: '', productCategoryId: category.id, yieldUnits: '', saleUnitPrice: '', laborAmount: '', laborMode: 'batch', preparation: '', description: '', active: true };
      navigate('recipes');
      return;
    }
    if (action === 'view-recipe') { state.viewRecipe = id; state.screen = 'recipe-view'; render(); return; }
    if (action === 'edit-recipe') {
      const recipe = recipeById()[id];
      if (recipe) { state.editRecipe = id; state.recipeLines = recipe.items.map(line => ({ ...line })); state.recipeLinesLoaded = true; state.recipeDraft = { ...recipe }; navigate('recipes'); }
      return;
    }
    if (action === 'cancel-recipe-edit') { state.editRecipe = ''; state.recipeLinesLoaded = false; state.recipeLines = [{ supplyId: '', quantity: '', unit: '' }]; state.recipeDraft = null; navigate('records:catalog'); return; }
    if (action === 'delete-recipe') { deleteRecipe(id); return; }
    if (action === 'toggle-catalog') {
      const recipe = recipeById()[id];
      if (recipe) { recipe.active = recipe.active === false; save(); toast(recipe.active ? 'Sabor mostrado no cardápio.' : 'Sabor ocultado do cardápio.'); render(); }
      return;
    }
    if (action === 'edit-production') { state.editProduction = id; state.screen = 'production-edit'; render(); return; }
    if (action === 'delete-production') { deleteProduction(id); return; }
    if (action === 'edit-expense') { state.editExpense = id; state.screen = 'finance-payable'; render(); return; }
    if (action === 'delete-expense') { deleteExpense(id); return; }
    if (action === 'restore-expense') { restoreExpense(id); return; }
    if (action === 'edit-supplier') { state.editSupplier = id; state.screen = 'supplier-edit'; render(); return; }
    if (action === 'delete-supplier') { deleteSupplier(id); return; }
    if (action === 'edit-category') { state.editProductCategory = id; state.screen = 'category-edit'; render(); return; }
    if (action === 'delete-category') { deleteCategory(id); return; }
    if (action === 'toggle-order-tag') {
      const tag = (data.orderTags || []).find(item => String(item.id) === String(id));
      if (tag) { tag.active = tag.active === false; save(); render(); }
      return;
    }
    if (action === 'delete-order-tag') {
      const tag = (data.orderTags || []).find(item => String(item.id) === String(id));
      if (!tag || !confirm('Excluir a tag "' + tag.name + '"? Pedidos antigos continuarão com o histórico preservado.')) return;
      data.orderTags = data.orderTags.filter(item => String(item.id) !== String(id));
      save(); render(); return;
    }
    if (action === 'toggle-report-filters') { state.reportFiltersOpen = !state.reportFiltersOpen; const fields = $('#reportFilterFields'); if (fields) fields.hidden = !state.reportFiltersOpen; actionNode.setAttribute('aria-expanded', String(state.reportFiltersOpen)); return; }
    if (action === 'clear-filter') { state.reportFilter = { start: '', end: '', min: '', max: '', query: '', payment: '', status: '', location: '', tag: '' }; render(); return; }
    if (action === 'new-order-from-history') {
      state.orderSelectionMode = false; state.selectedOrderIds.clear();
      state.orderDraft = null; state.orderLines = [{ productId: '', quantity: 1, discountPerUnit: 0 }];
      navigate('orders:new'); return;
    }
    if (action === 'toggle-order-selection') {
      state.orderSelectionMode = !state.orderSelectionMode; state.selectedOrderIds.clear(); render(); return;
    }
    if (action === 'select-visible-orders') {
      const orders = historyOrders().filter(selectableOrder);
      const allSelected = orders.length && selectedHistoryOrders().length === orders.length;
      state.selectedOrderIds = new Set(allSelected ? [] : orders.map(order => String(order.id)));
      render(); return;
    }
    if (action === 'view-order-summary') {
      if (selectedHistoryOrders().length) navigate('orders:summary');
      return;
    }
    if (action === 'export-xlsx') { exportXlsx(); return; }
    if (action === 'optimize-catalog-images') { optimizeCatalogImages(); return; }
    if (action === 'migrate-catalog-media') { migrateCatalogMedia(); return; }
    if (action === 'recover-catalog-media') { recoverCatalogMedia(); return; }
    if (action === 'copy-catalog-link') { copyCatalogLink(); return; }
    if (action === 'open-catalog-management') { location.href = managementCatalogLink(); return; }
    if (action === 'cloud-refresh') { forceCloudRefresh(); return; }
    if (action === 'cloud-signout') { clearTimeout(cloudSyncTimer); clearCloudMetadata(); window.GelatosCloud.signOut(); toast('Este celular saiu da nuvem. Os dados locais foram mantidos.'); navigate('settings:cloud'); return; }
    if (action === 'remove-member') { removeTeamMember(id); return; }
    if (action === 'backup') { backup(); return; }
    if (action === 'restore') { $('#restoreFile')?.click(); return; }
    if (action === 'restore-server-backup') { restoreServerBackup(id); return; }
    if (action === 'confirm-restore') {
      if (!state.restorePreview) return;
      data = normalize(state.restorePreview);
      state.restorePreview = null;
      save();
      toast('Backup restaurado. Os dados serão sincronizados com a nuvem quando houver internet.');
      navigate('home');
      return;
    }
    if (action === 'cancel-restore') { state.restorePreview = null; navigate('settings:backup'); return; }
    if (action === 'restore-default-logos') { data.settings.homeLogoDataUrl = ''; data.settings.headerLogoDataUrl = ''; data.settings.homeLogoUrl = ''; data.settings.headerLogoUrl = ''; save(); toast('Logo padrão restaurada.'); render(); }
  });
  document.addEventListener('change', event => {
    const target = event.target;
    if (target.matches('[data-resale-product]')) {
      state.resaleDraft = resaleDraftFromForm();
      const line = state.resaleLines[n(target.dataset.resaleProduct)];
      line.productId = target.value;
      line.saleUnitPrice = target.value ? suggestedResalePrice(target.value, state.resaleDraft.resellerId) : '';
      render({ preserveScroll: true });
      return;
    }
    if (target.matches('[data-resale-quantity]')) {
      state.resaleLines[n(target.dataset.resaleQuantity)].quantity = target.value;
      updateResalePreview();
      return;
    }
    if (target.matches('[data-resale-price]')) {
      state.resaleLines[n(target.dataset.resalePrice)].saleUnitPrice = target.value;
      updateResalePreview();
      return;
    }
    if (target.closest('#resaleForm') && ['resellerId', 'payment', 'date', 'dueDate', 'paidNow'].includes(target.name)) {
      state.resaleDraft = resaleDraftFromForm();
      if (target.name === 'resellerId') {
        state.resaleLines.forEach(line => { if (line.productId) line.saleUnitPrice = suggestedResalePrice(line.productId, state.resaleDraft.resellerId); });
        render({ preserveScroll: true });
      }
      return;
    }
    if (target.matches('[data-order-product]')) {
      state.orderLines[n(target.dataset.orderProduct)].productId = target.value;
      updateOrderPreview();
      return;
    }
    if (target.matches('[data-order-quantity]')) {
      state.orderLines[n(target.dataset.orderQuantity)].quantity = target.value;
      updateOrderPreview();
      return;
    }
    if (target.matches('[data-order-discount]')) {
      state.orderLines[n(target.dataset.orderDiscount)].discountPerUnit = target.value;
      updateOrderPreview();
      return;
    }
    if (target.closest('#orderForm, #orderEditForm') && ['deliveryMode', 'zoneId'].includes(target.name)) {
      rememberOrderDraft();
      render({ preserveScroll: true });
      return;
    }
    if (target.closest('#purchaseForm') && ['supplyId', 'expiryNotApplicable'].includes(target.name)) {
      state.purchaseDraft = purchaseDraftFromForm();
      render({ preserveScroll: true, focusSelector: '[name="' + target.name + '"]' });
      return;
    }
    if (target.matches('[data-recipe-supply]')) {
      const line = state.recipeLines[n(target.dataset.recipeSupply)];
      line.supplyId = target.value;
      const item = supplies()[target.value];
      if (item) {
        line.unit = item.unit;
        const unit = target.closest('.recipe-item')?.querySelector('[data-recipe-unit]');
        if (unit) unit.value = item.unit;
      }
      updateRecipePreview();
      return;
    }
    if (target.closest('#recipeForm') && target.name === 'resaleEnabled') {
      state.recipeDraft = recipeDraftFromScreen();
      render({ preserveScroll: true });
      return;
    }
    if (target.matches('[data-recipe-quantity]')) { state.recipeLines[n(target.dataset.recipeQuantity)].quantity = target.value; updateRecipePreview(); return; }
    if (target.matches('[data-recipe-unit]')) { state.recipeLines[n(target.dataset.recipeUnit)].unit = target.value; updateRecipePreview(); return; }
    if (target.matches('[data-pick]')) {
      const [orderId, index] = target.dataset.pick.split(':');
      const order = data.orders.find(item => String(item.id) === String(orderId));
      if (order?.items[n(index)]) { order.items[n(index)].picked = target.checked; save(); }
      return;
    }
    if (target.matches('[data-select-order]')) {
      const id = target.dataset.selectOrder;
      if (target.checked) state.selectedOrderIds.add(id); else state.selectedOrderIds.delete(id);
      render({ preserveScroll: true }); return;
    }
    if (target.matches('[data-order-tag-filter]')) { state.orderTagFilter = target.value; state.selectedOrderIds.clear(); render(); return; }
    if (target.matches('[data-filter]')) { state.reportFilter[target.dataset.filter] = target.value; render(); return; }
    if (target.id === 'productionRecipe') { state.productionRecipe = target.value; state.productionBatches = '1'; render(); return; }
    if (target.id === 'productionBatches') { state.productionBatches = target.value; render(); return; }
    if (target.id === 'restoreFile') { restore(target.files[0]); }
  });
  document.addEventListener('input', event => {
    const target = event.target;
    if (target.matches('[data-resale-quantity]')) {
      state.resaleLines[n(target.dataset.resaleQuantity)].quantity = target.value;
      updateResalePreview();
    }
    if (target.matches('[data-resale-price]')) {
      state.resaleLines[n(target.dataset.resalePrice)].saleUnitPrice = target.value;
      updateResalePreview();
    }
    if (target.closest('#resaleForm') && ['note'].includes(target.name)) state.resaleDraft = resaleDraftFromForm();
    if (target.closest('#purchaseForm')) state.purchaseDraft = purchaseDraftFromForm();
    if (target.matches('[data-order-quantity]')) {
      state.orderLines[n(target.dataset.orderQuantity)].quantity = target.value;
      updateOrderPreview();
    }
    if (target.matches('[data-order-discount]')) {
      state.orderLines[n(target.dataset.orderDiscount)].discountPerUnit = target.value;
      updateOrderPreview();
    }
    if (target.matches('[data-recipe-quantity]')) { state.recipeLines[n(target.dataset.recipeQuantity)].quantity = target.value; updateRecipePreview(); }
    if (target.matches('[data-recipe-unit]')) { state.recipeLines[n(target.dataset.recipeUnit)].unit = target.value; updateRecipePreview(); }
    if (target.closest('#recipeForm') && ['yieldUnits', 'saleUnitPrice', 'resaleUnitPrice', 'laborAmount', 'laborMode'].includes(target.name)) updateRecipePreview();
  });
  document.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    const formId = form.getAttribute('id');
    if (formId === 'cloudAuthForm') authenticateCloud(form);
    else if (formId === 'cloudPasswordResetForm') requestCloudPasswordReset(form);
    else if (formId === 'cloudPasswordUpdateForm') updateCloudPassword(form);
    else if (formId === 'cloudActivateForm') activateCloud(form);
    else if (formId === 'cloudMigrationForm') migrateCloudToCloudflare(form);
    else if (formId === 'teamMemberForm') saveTeamMember(form);
    else if (formId === 'orderForm') submitOrder(form, false);
    else if (formId === 'orderEditForm') submitOrder(form, true);
    else if (formId === 'resellerForm') saveReseller(form);
    else if (formId === 'resaleForm') submitResale(form);
    else if (formId === 'purchaseForm') savePurchase(form);
    else if (formId === 'supplyEditForm') saveSupplyEdit(form);
    else if (formId === 'readyEditForm') saveReadyEdit(form);
    else if (formId === 'manualReadyForm') saveManualReady(form);
    else if (formId === 'recipeForm') saveRecipe(form);
    else if (formId === 'productionForm') saveProduction(form);
    else if (formId === 'productionEditForm') saveProductionEdit(form);
    else if (formId === 'expenseForm') saveExpense(form, false);
    else if (formId === 'expenseEditForm') saveExpense(form, true);
    else if (formId === 'openingFinancialForm') saveOpeningFinancial(form);
    else if (formId === 'openingSettlementForm') saveOpeningSettlement(form);
    else if (formId === 'supplierForm') saveSupplier(form, false);
    else if (formId === 'supplierEditForm') saveSupplier(form, true);
    else if (formId === 'categoryForm') saveCategory(form, false);
    else if (formId === 'categoryEditForm') saveCategory(form, true);
    else if (formId === 'orderTagForm') saveOrderTag(form);
    else if (formId === 'compareForm') { state.compareSupply = form.elements.supplyId.value; state.comparePrice = form.elements.unitPrice.value; state.compareQuantity = form.elements.quantity.value; render(); }
    else if (formId === 'capacityForm') { state.capacityRecipe = form.elements.recipeId.value; render(); }
    else if (formId === 'appearanceForm') saveAppearance(form);
    else if (formId === 'messageForm') saveMessage(form);
    else if (formId === 'catalogSettingsForm') saveCatalogSettings(form);
    else if (formId === 'deliverySettingsForm') saveDeliverySettings(form);
  });
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstall = event;
    const button = $('#installCta');
    if (button) button.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    const button = $('#installCta');
    if (button) button.hidden = true;
    toast('Gelatos Lele instalado no celular.');
  });
  $('#app').innerHTML = '<div class="boot">Carregando Gelatos Lele…</div>';
  render();
  loadCloudOnStart();
  // Consulta só a revisão a cada minuto, e somente enquanto a gestão estiver
  // visível. Os dados completos são baixados apenas quando algo muda. Pedido e
  // estoque continuam sendo validados pelo servidor no momento da confirmação.
  setInterval(() => refreshFromCloud(true), 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshFromCloud(true);
  });
  window.addEventListener('focus', () => refreshFromCloud(true));
  window.addEventListener('online', () => {
    if (cloudRevision === null || cloudDirty) retryCloudSave();
    else refreshFromCloud(true);
  });
})();
