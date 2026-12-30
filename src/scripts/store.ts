import { CATEGORY_META, type Product, type SiteConfig } from '../schemas/catalog';
import {
  buildCartOrderMessage,
  buildQuickOrderMessage,
  buildWhatsAppUrl,
  formatMoney,
  sanitizeText,
} from './whatsapp';

interface BootstrapPayload {
  site: SiteConfig;
  products: Product[];
}

interface CartEntry {
  id: string;
  size: string;
  qty: number;
}

const CART_STORAGE_KEY = 'ftg-cart-v1';
const THEME_STORAGE_KEY = 'ftg-color-scheme';
const MAX_ITEM_QTY = 20;

function isSafeProductImageSrc(src: string): boolean {
  return (
    typeof src === 'string' &&
    /^\/images\/products\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9][a-z0-9._-]*\.webp$/.test(src) &&
    !src.includes('..')
  );
}

function readBootstrap(): BootstrapPayload | null {
  const el = document.getElementById('ftg-bootstrap');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent) as BootstrapPayload;
  } catch {
    return null;
  }
}

function initThemeToggle(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const btn = document.getElementById('theme-toggle');
  if (!meta || !btn) return;

  const applyTheme = (theme: 'light' | 'dark'): void => {
    meta.content = theme;
    if (theme === 'dark') {
      document.documentElement.dataset.theme = 'dark';
      btn.setAttribute('aria-label', 'Switch to light theme');
      btn.setAttribute('title', 'Switch to light theme');
    } else {
      delete document.documentElement.dataset.theme;
      btn.setAttribute('aria-label', 'Switch to dark theme');
      btn.setAttribute('title', 'Switch to dark theme');
    }
  };

  const initial: 'light' | 'dark' =
    meta.content === 'dark' || document.documentElement.dataset.theme === 'dark'
      ? 'dark'
      : 'light';
  applyTheme(initial);

  btn.addEventListener('click', () => {
    const next: 'light' | 'dark' = meta.content === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    applyTheme(event.newValue === 'dark' ? 'dark' : 'light');
  });
}

function initDialogLightDismissFallback(): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }
}

function defaultSizeFor(product: Product): string {
  return product.sizes.includes('M') ? 'M' : product.sizes[0] ?? 'M';
}

function initStorefront(): void {
  initThemeToggle();
  initDialogLightDismissFallback();

  const payload = readBootstrap();
  if (!payload) return;

  const { site, products } = payload;
  const productMap = new Map<string, Product>(products.map((p) => [p.id, p]));
  const selectedSizes = new Map<string, string>(
    products.map((p) => [p.id, defaultSizeFor(p)])
  );

  // Elements
  const grid = document.getElementById('catalog-grid');
  const countEl = document.getElementById('catalog-count');
  const emptyEl = document.getElementById('catalog-empty');
  const chipsContainer = document.getElementById('category-chips');
  const collectionSelect = document.getElementById('collection-filter') as HTMLSelectElement | null;
  const sortSelect = document.getElementById('sort-select') as HTMLSelectElement | null;
  const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
  const resetFiltersBtn = document.getElementById('reset-filters-btn');

  const headerCartBtn = document.getElementById('header-cart-btn');
  const headerCartCount = document.getElementById('header-cart-count');
  const orderBar = document.getElementById('order-bar');
  const barCount = document.getElementById('bar-count');
  const barTotal = document.getElementById('bar-total');
  const openSheetBtn = document.getElementById('open-sheet');
  const toastEl = document.getElementById('toast');

  const sheetDialog = document.getElementById('order-sheet') as HTMLDialogElement | null;
  const closeSheetBtn = document.getElementById('close-sheet');
  const cartLinesEl = document.getElementById('cart-lines');
  const cartEmptyMsg = document.getElementById('cart-empty-msg');
  const sheetTotalEl = document.getElementById('sheet-total');
  const orderForm = document.getElementById('order-form') as HTMLFormElement | null;
  const custNameInput = document.getElementById('cust-name') as HTMLInputElement | null;
  const custAddrInput = document.getElementById('cust-addr') as HTMLTextAreaElement | null;
  const custNoteInput = document.getElementById('cust-note') as HTMLInputElement | null;
  const errNameEl = document.getElementById('err-name');
  const errAddrEl = document.getElementById('err-addr');
  const waFallback = document.getElementById('wa-fallback');
  const waFallbackLink = document.getElementById('wa-fallback-link') as HTMLAnchorElement | null;
  const clearCartBtn = document.getElementById('clear-cart-btn');

  const qvDialog = document.getElementById('quick-view') as HTMLDialogElement | null;
  const qvClose = document.getElementById('qv-close');
  const qvTitle = document.getElementById('qv-title');
  const qvEyebrow = document.getElementById('qv-eyebrow');
  const qvMainImg = document.getElementById('qv-main-img') as HTMLImageElement | null;
  const qvThumbs = document.getElementById('qv-thumbs');
  const qvPrice = document.getElementById('qv-price');
  const qvCompare = document.getElementById('qv-compare');
  const qvDesc = document.getElementById('qv-desc');
  const qvFabric = document.getElementById('qv-fabric');
  const qvFit = document.getElementById('qv-fit');
  const qvColors = document.getElementById('qv-colors');
  const qvStatus = document.getElementById('qv-status');
  const qvSizes = document.getElementById('qv-sizes');
  const qvAddBtn = document.getElementById('qv-add') as HTMLButtonElement | null;
  const qvWaLink = document.getElementById('qv-wa') as HTMLAnchorElement | null;

  let activeCategory = 'all';
  let activeQvProductId: string | null = null;
  let toastTimer: number | undefined;

  function showToast(msg: string): void {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  // Cart storage & validation against authoritative catalog
  function loadCart(): CartEntry[] {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const validated: CartEntry[] = [];
      for (const entry of parsed) {
        if (!entry || typeof entry.id !== 'string' || typeof entry.size !== 'string') continue;
        const product = productMap.get(entry.id);
        if (!product || !product.inStock) continue;
        if (!product.sizes.includes(entry.size)) continue;
        const qty = Math.min(MAX_ITEM_QTY, Math.max(1, Math.floor(Number(entry.qty) || 1)));
        const existing = validated.find((v) => v.id === entry.id && v.size === entry.size);
        if (existing) {
          existing.qty = Math.min(MAX_ITEM_QTY, existing.qty + qty);
        } else {
          validated.push({ id: entry.id, size: entry.size, qty });
        }
      }
      return validated;
    } catch {
      return [];
    }
  }

  let cart: CartEntry[] = loadCart();

  function saveCart(): void {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Storage unavailable
    }
  }

  function addToCart(productId: string, size: string): void {
    const product = productMap.get(productId);
    if (!product || !product.inStock) return;
    const validSize = product.sizes.includes(size) ? size : defaultSizeFor(product);
    const existing = cart.find((item) => item.id === productId && item.size === validSize);
    if (existing) {
      existing.qty = Math.min(MAX_ITEM_QTY, existing.qty + 1);
    } else {
      cart.push({ id: productId, size: validSize, qty: 1 });
    }
    saveCart();
    renderCart();
    showToast(`Added ${product.name} (${validSize})`);
  }

  function updateQty(productId: string, size: string, delta: number): void {
    const idx = cart.findIndex((item) => item.id === productId && item.size === size);
    if (idx === -1) return;
    const nextQty = cart[idx].qty + delta;
    if (nextQty <= 0) {
      cart.splice(idx, 1);
    } else {
      cart[idx].qty = Math.min(MAX_ITEM_QTY, nextQty);
    }
    saveCart();
    renderCart();
  }

  function removeItem(productId: string, size: string): void {
    cart = cart.filter((item) => !(item.id === productId && item.size === size));
    saveCart();
    renderCart();
  }

  function renderCart(): void {
    const totalCount = cart.reduce((sum, item) => sum + item.qty, 0);
    const totalPrice = cart.reduce((sum, item) => {
      const p = productMap.get(item.id);
      return sum + (p ? p.price * item.qty : 0);
    }, 0);

    if (headerCartCount) headerCartCount.textContent = String(totalCount);

    if (orderBar && barCount && barTotal) {
      orderBar.hidden = totalCount === 0;
      document.body.classList.toggle('has-order-bar', totalCount > 0);
      barCount.textContent = `${totalCount} ${totalCount === 1 ? 'item' : 'items'} in order`;
      barTotal.textContent = formatMoney(totalPrice, site.currencySymbol);
    }

    if (sheetTotalEl) {
      sheetTotalEl.textContent = formatMoney(totalPrice, site.currencySymbol);
    }

    if (cartEmptyMsg) {
      cartEmptyMsg.hidden = totalCount > 0;
    }

    if (waFallback && totalCount === 0) {
      waFallback.hidden = true;
    }

    if (!cartLinesEl) return;
    const frag = document.createDocumentFragment();

    for (const entry of cart) {
      const product = productMap.get(entry.id);
      if (!product) continue;

      const li = document.createElement('li');
      li.className = 'line';

      const img = document.createElement('img');
      const src = product.images[0]?.src ?? '';
      if (isSafeProductImageSrc(src)) {
        img.src = src;
      }
      img.alt = product.images[0]?.alt ?? product.name;
      img.width = 52;
      img.height = 64;
      img.loading = 'lazy';

      const info = document.createElement('div');
      info.className = 'line-info';
      const title = document.createElement('b');
      title.textContent = product.name;
      const meta = document.createElement('small');
      meta.textContent = `${CATEGORY_META[product.category].shortLabel} · Size ${entry.size} · ${formatMoney(product.price, site.currencySymbol)}`;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'line-remove';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => removeItem(entry.id, entry.size));
      info.append(title, meta, removeBtn);

      const qtyBox = document.createElement('div');
      qtyBox.className = 'qty';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.textContent = '−';
      minusBtn.setAttribute('aria-label', `Decrease quantity of ${product.name} size ${entry.size}`);
      minusBtn.addEventListener('click', () => updateQty(entry.id, entry.size, -1));

      const qtySpan = document.createElement('span');
      qtySpan.textContent = String(entry.qty);

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.textContent = '+';
      plusBtn.setAttribute('aria-label', `Increase quantity of ${product.name} size ${entry.size}`);
      plusBtn.addEventListener('click', () => updateQty(entry.id, entry.size, 1));

      qtyBox.append(minusBtn, qtySpan, plusBtn);
      li.append(img, info, qtyBox);
      frag.appendChild(li);
    }

    cartLinesEl.replaceChildren(frag);
  }

  // Filter & sort catalog cards
  const cardEls = grid
    ? Array.from(grid.querySelectorAll<HTMLElement>('article.card'))
    : [];

  function applyFiltersAndSort(): void {
    const query = (searchInput?.value ?? '').trim().toLowerCase();
    const collection = collectionSelect?.value ?? 'all';
    const sortMode = sortSelect?.value ?? 'featured';

    let visibleCount = 0;

    for (const card of cardEls) {
      const cat = card.dataset.category ?? '';
      const col = card.dataset.collection ?? '';
      const blob = card.dataset.search ?? '';

      const matchesCat = activeCategory === 'all' || cat === activeCategory;
      const matchesCol = collection === 'all' || col === collection;
      const matchesQuery = !query || blob.includes(query);
      const show = matchesCat && matchesCol && matchesQuery;

      card.hidden = !show;
      if (show) visibleCount += 1;
    }

    if (grid) {
      const sorted = [...cardEls].sort((a, b) => {
        if (sortMode === 'price-asc') {
          return Number(a.dataset.price) - Number(b.dataset.price);
        }
        if (sortMode === 'price-desc') {
          return Number(b.dataset.price) - Number(a.dataset.price);
        }
        if (sortMode === 'name-asc') {
          return (a.dataset.name ?? '').localeCompare(b.dataset.name ?? '');
        }
        const featDiff = Number(b.dataset.featured) - Number(a.dataset.featured);
        if (featDiff !== 0) return featDiff;
        return Number(a.dataset.originalIndex) - Number(b.dataset.originalIndex);
      });

      const frag = document.createDocumentFragment();
      for (const el of sorted) frag.appendChild(el);
      if (emptyEl) frag.appendChild(emptyEl);
      grid.appendChild(frag);
    }

    if (countEl) {
      countEl.textContent = `Showing ${visibleCount} of ${cardEls.length} items`;
    }
    if (emptyEl) {
      emptyEl.hidden = visibleCount !== 0;
    }
  }

  function setActiveCategory(cat: string): void {
    activeCategory = cat;
    if (chipsContainer) {
      for (const btn of chipsContainer.querySelectorAll<HTMLButtonElement>('.chip')) {
        btn.setAttribute('aria-pressed', btn.dataset.category === cat ? 'true' : 'false');
      }
    }
    applyFiltersAndSort();
  }

  chipsContainer?.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.chip');
    if (!target || !target.dataset.category) return;
    setActiveCategory(target.dataset.category);
  });

  // Top & footer category jump links
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-nav-cat]')) {
    link.addEventListener('click', () => {
      const cat = link.dataset.navCat;
      if (cat) setActiveCategory(cat);
    });
  }

  collectionSelect?.addEventListener('change', applyFiltersAndSort);
  sortSelect?.addEventListener('change', applyFiltersAndSort);
  searchInput?.addEventListener('input', applyFiltersAndSort);
  resetFiltersBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (collectionSelect) collectionSelect.value = 'all';
    if (sortSelect) sortSelect.value = 'featured';
    setActiveCategory('all');
  });

  // Per-card size selector + add to cart + quick view delegation
  function updateCardQuickWaLink(card: HTMLElement, product: Product, size: string): void {
    const waLink = card.querySelector<HTMLAnchorElement>('[data-quick-wa]');
    if (!waLink) return;
    waLink.href = buildWhatsAppUrl(
      site.whatsappNumber,
      buildQuickOrderMessage(site, product, size)
    );
  }

  grid?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const sizeBtn = target.closest<HTMLButtonElement>('[data-size-btn]');
    if (sizeBtn) {
      const card = sizeBtn.closest<HTMLElement>('article.card');
      const pid = card?.dataset.productId;
      const size = sizeBtn.dataset.sizeBtn;
      if (!card || !pid || !size) return;
      const product = productMap.get(pid);
      if (!product) return;

      selectedSizes.set(pid, size);
      for (const b of card.querySelectorAll<HTMLButtonElement>('[data-size-btn]')) {
        b.setAttribute('aria-pressed', b === sizeBtn ? 'true' : 'false');
      }
      updateCardQuickWaLink(card, product, size);
      return;
    }

    const addBtn = target.closest<HTMLButtonElement>('[data-add-cart]');
    if (addBtn) {
      const pid = addBtn.dataset.addCart;
      if (!pid) return;
      const product = productMap.get(pid);
      if (!product) return;
      addToCart(pid, selectedSizes.get(pid) ?? defaultSizeFor(product));
      return;
    }

    const qvBtn = target.closest<HTMLElement>('[data-quick-view]');
    if (qvBtn) {
      const pid = qvBtn.dataset.quickView;
      if (pid) openQuickView(pid);
    }
  });

  // Quick View Modal
  function updateQvWa(product: Product, size: string): void {
    if (!qvWaLink) return;
    qvWaLink.href = buildWhatsAppUrl(
      site.whatsappNumber,
      buildQuickOrderMessage(site, product, size)
    );
  }

  function openQuickView(productId: string): void {
    const product = productMap.get(productId);
    if (!product || !qvDialog) return;

    activeQvProductId = product.id;
    const currentSize = selectedSizes.get(product.id) ?? defaultSizeFor(product);

    if (qvTitle) qvTitle.textContent = product.name;
    if (qvEyebrow) {
      qvEyebrow.textContent = `${CATEGORY_META[product.category].label} · ${product.collection}`;
    }
    if (qvPrice) qvPrice.textContent = formatMoney(product.price, site.currencySymbol);
    if (qvCompare) {
      if (product.compareAtPrice) {
        qvCompare.textContent = formatMoney(product.compareAtPrice, site.currencySymbol);
        qvCompare.hidden = false;
      } else {
        qvCompare.hidden = true;
      }
    }
    if (qvDesc) qvDesc.textContent = product.description;
    if (qvFabric) qvFabric.textContent = product.fabric;
    if (qvFit) qvFit.textContent = product.fit;
    if (qvColors) qvColors.textContent = product.colors.join(', ');
    if (qvStatus) qvStatus.textContent = product.inStock ? 'In stock · Ready to ship' : 'Out of stock';

    const firstImg = product.images[0];
    if (qvMainImg && firstImg && isSafeProductImageSrc(firstImg.src)) {
      qvMainImg.src = firstImg.src;
      qvMainImg.alt = firstImg.alt;
      qvMainImg.width = firstImg.width;
      qvMainImg.height = firstImg.height;
    }

    if (qvThumbs) {
      const frag = document.createDocumentFragment();
      if (product.images.length > 1) {
        product.images.forEach((imgData, idx) => {
          if (!isSafeProductImageSrc(imgData.src)) return;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'qv-thumb';
          btn.setAttribute('aria-pressed', idx === 0 ? 'true' : 'false');
          btn.setAttribute('aria-label', `View photo ${idx + 1} of ${product.name}`);

          const thumbImg = document.createElement('img');
          thumbImg.src = imgData.src;
          thumbImg.alt = imgData.alt;
          thumbImg.width = 64;
          thumbImg.height = 76;
          btn.appendChild(thumbImg);

          btn.addEventListener('click', () => {
            if (qvMainImg) {
              qvMainImg.src = imgData.src;
              qvMainImg.alt = imgData.alt;
              qvMainImg.width = imgData.width;
              qvMainImg.height = imgData.height;
            }
            for (const other of qvThumbs.querySelectorAll('.qv-thumb')) {
              other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
            }
          });
          frag.appendChild(btn);
        });
      }
      qvThumbs.replaceChildren(frag);
    }

    if (qvSizes) {
      const frag = document.createDocumentFragment();
      for (const size of product.sizes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'size';
        btn.textContent = size;
        btn.setAttribute('aria-pressed', size === currentSize ? 'true' : 'false');
        btn.addEventListener('click', () => {
          selectedSizes.set(product.id, size);
          for (const other of qvSizes.querySelectorAll('.size')) {
            other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
          }
          // Sync underlying card size button too
          const card = grid?.querySelector<HTMLElement>(`article[data-product-id="${product.id}"]`);
          if (card) {
            for (const b of card.querySelectorAll<HTMLButtonElement>('[data-size-btn]')) {
              b.setAttribute('aria-pressed', b.dataset.sizeBtn === size ? 'true' : 'false');
            }
            updateCardQuickWaLink(card, product, size);
          }
          updateQvWa(product, size);
        });
        frag.appendChild(btn);
      }
      qvSizes.replaceChildren(frag);
    }

    if (qvAddBtn) {
      qvAddBtn.disabled = !product.inStock;
      qvAddBtn.textContent = product.inStock ? 'Add to Order' : 'Out of Stock';
    }
    if (qvWaLink) {
      if (product.inStock) {
        qvWaLink.removeAttribute('aria-disabled');
        qvWaLink.removeAttribute('tabindex');
      } else {
        qvWaLink.setAttribute('aria-disabled', 'true');
        qvWaLink.setAttribute('tabindex', '-1');
      }
    }

    updateQvWa(product, currentSize);
    qvDialog.showModal();
  }

  qvClose?.addEventListener('click', () => qvDialog?.close());
  qvAddBtn?.addEventListener('click', () => {
    if (!activeQvProductId) return;
    const product = productMap.get(activeQvProductId);
    if (!product) return;
    const size = selectedSizes.get(product.id) ?? defaultSizeFor(product);
    addToCart(product.id, size);
    qvDialog?.close();
  });

  // Order Sheet Open/Close
  const openOrderSheet = (): void => {
    renderCart();
    sheetDialog?.showModal();
  };

  openSheetBtn?.addEventListener('click', openOrderSheet);
  headerCartBtn?.addEventListener('click', openOrderSheet);
  closeSheetBtn?.addEventListener('click', () => sheetDialog?.close());

  clearCartBtn?.addEventListener('click', () => {
    if (cart.length === 0) return;
    cart = [];
    saveCart();
    renderCart();
    showToast('Order bag cleared');
  });

  // Form validation helpers
  function setFieldError(
    input: HTMLInputElement | HTMLTextAreaElement | null,
    errorEl: HTMLElement | null,
    message: string
  ): void {
    if (!input || !errorEl) return;
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      errorEl.textContent = message;
      errorEl.hidden = false;
    } else {
      input.removeAttribute('aria-invalid');
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
  }

  function validateName(): boolean {
    const val = sanitizeText(custNameInput?.value ?? '', 80);
    if (val.length < 2) {
      setFieldError(custNameInput, errNameEl, 'Please enter your name (at least 2 characters).');
      return false;
    }
    setFieldError(custNameInput, errNameEl, '');
    return true;
  }

  function validateAddress(): boolean {
    const val = sanitizeText(custAddrInput?.value ?? '', 250);
    if (val.length < 5) {
      setFieldError(custAddrInput, errAddrEl, 'Please enter your delivery address or city.');
      return false;
    }
    setFieldError(custAddrInput, errAddrEl, '');
    return true;
  }

  custNameInput?.addEventListener('blur', validateName);
  custNameInput?.addEventListener('input', () => {
    if (custNameInput.getAttribute('aria-invalid') === 'true') validateName();
  });

  custAddrInput?.addEventListener('blur', validateAddress);
  custAddrInput?.addEventListener('input', () => {
    if (custAddrInput.getAttribute('aria-invalid') === 'true') validateAddress();
  });

  orderForm?.addEventListener('submit', (event) => {
    event.preventDefault();

    if (cart.length === 0) {
      showToast('Add at least one item before ordering');
      return;
    }

    const nameOk = validateName();
    const addrOk = validateAddress();
    if (!nameOk) {
      custNameInput?.focus();
      return;
    }
    if (!addrOk) {
      custAddrInput?.focus();
      return;
    }

    const orderItems = cart
      .map((entry) => {
        const product = productMap.get(entry.id);
        if (!product) return null;
        return { product, size: entry.size, quantity: entry.qty };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (orderItems.length === 0) return;

    const message = buildCartOrderMessage(site, orderItems, {
      name: custNameInput?.value ?? '',
      address: custAddrInput?.value ?? '',
      note: custNoteInput?.value ?? '',
    });

    const waUrl = buildWhatsAppUrl(site.whatsappNumber, message);
    if (waFallback && waFallbackLink) {
      waFallbackLink.href = waUrl;
      waFallback.hidden = false;
    }

    const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      showToast('Tap the WhatsApp link below to send your order');
    } else {
      showToast('Opening WhatsApp order…');
    }
  });

  // Initial paint
  renderCart();
  applyFiltersAndSort();
}

initStorefront();
