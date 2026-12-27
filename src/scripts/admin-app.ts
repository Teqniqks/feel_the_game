import type { Product, ProductImage, ProductsCatalog, SiteConfig } from '../schemas/catalog';

interface BootstrapResponse {
  csrfToken: string;
  username: string;
  totpEnabled: boolean;
  categories: Record<string, { label: string; shortLabel: string; description: string }>;
  site: SiteConfig;
  products: ProductsCatalog;
  photos: string[];
  orphans: string[];
  missing: string[];
}

const GUIDE_DISMISS_KEY = 'ftg-admin-guide-hidden';

const state: {
  csrfToken: string;
  categories: Record<string, { label: string }>;
  site: SiteConfig | null;
  catalog: ProductsCatalog | null;
  photos: string[];
  orphans: string[];
  missing: string[];
  editingIndex: number;
  editingImages: ProductImage[];
} = {
  csrfToken: '',
  categories: {},
  site: null,
  catalog: null,
  photos: [],
  orphans: [],
  missing: [],
  editingIndex: -1,
  editingImages: [],
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;

let alertTimer: number | undefined;
function showAlert(msg: string, kind: 'ok' | 'err' = 'ok'): void {
  const box = $('alert-box');
  if (!box) return;
  box.textContent = msg;
  box.className = `alert ${kind}`;
  box.hidden = false;
  window.clearTimeout(alertTimer);
  alertTimer = window.setTimeout(() => {
    box.hidden = true;
  }, 5000);
}

function setStatus(text: string): void {
  const el = $('save-status');
  if (el) el.textContent = text;
}

function slugify(str: string): string {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

class ApiError extends Error {
  details?: Record<string, unknown>;
}

async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.method && options.method !== 'GET') {
    headers.set('X-Admin-CSRF', state.csrfToken);
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    window.location.replace('/admin');
    throw new Error('Session expired. Please sign in again.');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`
    );
    err.details = data;
    throw err;
  }
  return data as T;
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
      if (pressedOutside && isOutside(e, dialog)) dialog.close();
      pressedOutside = false;
    });
  }
}

function switchTab(name: string): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    btn.setAttribute('aria-selected', btn.dataset.tab === name ? 'true' : 'false');
  }
  for (const panel of ['products', 'guide', 'json', 'photos', 'settings']) {
    const el = $(`panel-${panel}`);
    if (el) el.hidden = panel !== name;
  }
  if (name === 'json') syncJsonTextarea();
  if (name === 'photos') renderPhotoLibrary();
  if (name === 'settings') fillSiteForm();
}

function renderProducts(): void {
  const grid = $('admin-product-grid');
  if (!grid || !state.catalog) return;

  const q = ($<HTMLInputElement>('admin-search')?.value ?? '').trim().toLowerCase();
  const cat = $<HTMLSelectElement>('admin-cat-filter')?.value ?? 'all';
  const frag = document.createDocumentFragment();

  state.catalog.products.forEach((product, idx) => {
    if (cat !== 'all' && product.category !== cat) return;
    const hay = `${product.name} ${product.id} ${product.collection}`.toLowerCase();
    if (q && !hay.includes(q)) return;

    const card = document.createElement('article');
    card.className = 'p-card';

    const img = document.createElement('img');
    img.src = product.images[0]?.src ?? '';
    img.alt = product.images[0]?.alt ?? product.name;
    img.loading = 'lazy';

    const body = document.createElement('div');
    body.className = 'p-card-body';

    const title = document.createElement('h3');
    title.textContent = product.name;

    const meta = document.createElement('div');
    meta.className = 'p-meta';
    const catLabel = state.categories[product.category]?.label ?? product.category;
    const cur = state.site?.currencySymbol ?? 'Rs';
    meta.textContent = `${catLabel} · ${cur} ${product.price.toLocaleString('en-US')} · ${product.images.length} photo(s)`;

    const badges = document.createElement('div');
    badges.className = 'p-badges';
    const stockPill = document.createElement('span');
    stockPill.className = `pill ${product.inStock ? 'ok' : 'warn'}`;
    stockPill.textContent = product.inStock ? 'In Stock' : 'Out of Stock';
    badges.appendChild(stockPill);

    if (product.featured) {
      const feat = document.createElement('span');
      feat.className = 'pill';
      feat.textContent = 'Featured';
      badges.appendChild(feat);
    }
    if (product.badge) {
      const b = document.createElement('span');
      b.className = 'pill';
      b.textContent = product.badge;
      badges.appendChild(b);
    }

    const actions = document.createElement('div');
    actions.className = 'p-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-line';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => openProductDialog(idx));

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn btn-line';
    dupBtn.textContent = 'Duplicate';
    dupBtn.addEventListener('click', () => void duplicateProduct(idx));

    actions.append(editBtn, dupBtn);
    body.append(title, meta, badges, actions);
    card.append(img, body);
    frag.appendChild(card);
  });

  grid.replaceChildren(frag);

  const dl = $('slug-options');
  if (dl) {
    const dlFrag = document.createDocumentFragment();
    for (const p of state.catalog.products) {
      const opt = document.createElement('option');
      opt.value = p.id;
      dlFrag.appendChild(opt);
    }
    dl.replaceChildren(dlFrag);
  }
}

function renderPdImages(): void {
  const list = $('pd-images-list');
  if (!list) return;
  const frag = document.createDocumentFragment();

  state.editingImages.forEach((imgObj, idx) => {
    const row = document.createElement('div');
    row.className = 'pd-img-row';

    const img = document.createElement('img');
    img.src = imgObj.src;
    img.alt = imgObj.alt || '';

    const meta = document.createElement('div');
    meta.className = 'pd-img-meta';

    const code = document.createElement('code');
    code.textContent = `${idx === 0 ? '[PRIMARY] ' : ''}${imgObj.src} (${imgObj.width}×${imgObj.height})`;

    const altInput = document.createElement('input');
    altInput.type = 'text';
    altInput.className = 'field';
    altInput.value = imgObj.alt;
    altInput.placeholder = 'Alt text description';
    altInput.addEventListener('input', () => {
      state.editingImages[idx].alt = altInput.value;
    });
    meta.append(code, altInput);

    const controls = document.createElement('div');
    controls.className = 'btn-row';

    if (idx > 0) {
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-line';
      upBtn.textContent = '↑';
      upBtn.title = 'Move up / set as primary photo';
      upBtn.addEventListener('click', () => {
        const [moved] = state.editingImages.splice(idx, 1);
        state.editingImages.splice(idx - 1, 0, moved);
        renderPdImages();
      });
      controls.appendChild(upBtn);
    }

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'btn btn-danger';
    rmBtn.textContent = 'Remove';
    rmBtn.addEventListener('click', () => {
      state.editingImages.splice(idx, 1);
      renderPdImages();
    });
    controls.appendChild(rmBtn);

    row.append(img, meta, controls);
    frag.appendChild(row);
  });

  list.replaceChildren(frag);
}

function openProductDialog(idx = -1): void {
  if (!state.catalog) return;
  state.editingIndex = idx;
  const isNew = idx < 0;
  const p: Product = isNew
    ? {
        id: '',
        name: '',
        category: 'sport-shirt',
        collection: 'Match Day',
        subtitle: '',
        description: '',
        fabric: '100% Dry-Fit Polyester',
        fit: 'Athletic Fit',
        price: 3500,
        sizes: ['S', 'M', 'L', 'XL', 'XXL'],
        colors: ['Black'],
        featured: false,
        inStock: true,
        images: [],
      }
    : state.catalog.products[idx];

  const heading = $('pd-heading');
  if (heading) heading.textContent = isNew ? 'Add New Product' : `Edit: ${p.name}`;

  const setVal = (id: string, val: string) => {
    const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id);
    if (el) el.value = val;
  };

  setVal('pd-name', p.name);
  setVal('pd-id', p.id);
  const pdIdEl = $('pd-id');
  if (pdIdEl) pdIdEl.dataset.manual = isNew ? '' : '1';
  setVal('pd-category', p.category);
  setVal('pd-collection', p.collection);
  setVal('pd-price', String(p.price));
  setVal('pd-compare', p.compareAtPrice ? String(p.compareAtPrice) : '');
  setVal('pd-fit', p.fit);
  setVal('pd-badge', p.badge ?? '');
  setVal('pd-subtitle', p.subtitle);
  setVal('pd-fabric', p.fabric);
  setVal('pd-description', p.description);
  setVal('pd-sizes', p.sizes.join(', '));
  setVal('pd-colors', p.colors.join(', '));

  const feat = $<HTMLInputElement>('pd-featured');
  const stock = $<HTMLInputElement>('pd-instock');
  if (feat) feat.checked = Boolean(p.featured);
  if (stock) stock.checked = Boolean(p.inStock);

  const delBtn = $('pd-delete-btn');
  const errEl = $('pd-error');
  if (delBtn) delBtn.hidden = isNew;
  if (errEl) errEl.hidden = true;

  state.editingImages = p.images.map((im) => ({ ...im }));
  renderPdImages();
  $<HTMLDialogElement>('product-dialog')?.showModal();
}

async function saveCatalog(nextCatalog: unknown, successMsg: string): Promise<void> {
  setStatus('Saving…');
  const data = await apiFetch<{
    products: ProductsCatalog;
    photos: string[];
    orphans: string[];
    missing: string[];
  }>('/api/admin/products', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(nextCatalog),
  });
  state.catalog = data.products;
  state.photos = data.photos;
  state.orphans = data.orphans;
  state.missing = data.missing;
  renderProducts();
  syncJsonTextarea();
  renderPhotoLibrary();
  setStatus('Saved');
  showAlert(successMsg, 'ok');
}

async function duplicateProduct(idx: number): Promise<void> {
  if (!state.catalog) return;
  const src = state.catalog.products[idx];
  if (!src) return;
  const baseId = `${src.id}-copy`.slice(0, 58);
  let newId = baseId;
  let counter = 2;
  while (state.catalog.products.some((p) => p.id === newId)) {
    newId = `${baseId}-${counter}`;
    counter += 1;
  }
  const copy: Product = {
    ...src,
    id: newId,
    name: `${src.name} (Copy)`,
    featured: false,
    images: src.images.map((i) => ({ ...i })),
  };
  try {
    await saveCatalog(
      { ...state.catalog, products: [...state.catalog.products, copy] },
      `Duplicated "${src.name}" as "${newId}"`
    );
  } catch (err) {
    setStatus('Error');
    showAlert(err instanceof Error ? err.message : 'Duplicate failed', 'err');
  }
}

async function uploadFilesForSlug(
  files: File[],
  slug: string,
  baseName = ''
): Promise<ProductImage[]> {
  const cleanSlug = slugify(slug);
  if (cleanSlug.length < 2) {
    throw new Error('Enter a valid product slug (at least 2 letters/numbers) before uploading photos.');
  }
  const uploaded: ProductImage[] = [];
  for (const file of files) {
    const fd = new FormData();
    fd.append('slug', cleanSlug);
    fd.append('file', file);
    if (baseName) fd.append('name', baseName);
    const data = await apiFetch<{
      image: { src: string; width: number; height: number };
      photos: string[];
      orphans: string[];
    }>('/api/admin/photos/upload', {
      method: 'POST',
      body: fd,
    });
    state.photos = data.photos;
    state.orphans = data.orphans;
    uploaded.push({
      src: data.image.src,
      alt: '',
      width: data.image.width,
      height: data.image.height,
    });
  }
  return uploaded;
}

function syncJsonTextarea(): void {
  if (!state.catalog) return;
  const ta = $<HTMLTextAreaElement>('json-textarea');
  const errBox = $('json-error-box');
  if (ta) ta.value = JSON.stringify(state.catalog, null, 2);
  if (errBox) errBox.hidden = true;
}

function renderPhotoLibrary(): void {
  const grid = $('photo-library-grid');
  const orphanCount = $('orphan-count');
  if (orphanCount) orphanCount.textContent = String(state.orphans.length);
  if (!grid || !state.catalog) return;

  const orphanSet = new Set(state.orphans);
  const frag = document.createDocumentFragment();

  for (const src of state.photos) {
    const tile = document.createElement('div');
    tile.className = 'photo-tile';

    const img = document.createElement('img');
    img.src = src;
    img.alt = src;
    img.loading = 'lazy';

    const body = document.createElement('div');
    body.className = 'photo-tile-body';

    const code = document.createElement('code');
    code.textContent = src;

    const owners = state.catalog.products.filter((p) =>
      p.images.some((im) => im.src === src)
    );
    const pill = document.createElement('span');
    if (orphanSet.has(src)) {
      pill.className = 'pill warn';
      pill.textContent = 'Orphan (unused)';
    } else {
      pill.className = 'pill ok';
      pill.textContent = `Used by ${owners.map((o) => o.name).join(', ')}`;
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = orphanSet.has(src) ? 'btn btn-danger' : 'btn btn-line';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`Delete ${src} from disk?`)) return;
      try {
        const res = await apiFetch<{ photos: string[]; orphans: string[] }>(
          '/api/admin/photos',
          {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ src }),
          }
        );
        state.photos = res.photos;
        state.orphans = res.orphans;
        renderPhotoLibrary();
        showAlert(`Deleted ${src}`, 'ok');
      } catch (err) {
        showAlert(err instanceof Error ? err.message : 'Delete failed', 'err');
      }
    });

    body.append(code, pill, delBtn);
    tile.append(img, body);
    frag.appendChild(tile);
  }

  grid.replaceChildren(frag);
}

function fillSiteForm(): void {
  if (!state.site) return;
  const setVal = (id: string, val: string) => {
    const el = $<HTMLInputElement | HTMLTextAreaElement>(id);
    if (el) el.value = val;
  };
  setVal('site-wa-number', state.site.whatsappNumber);
  setVal('site-wa-display', state.site.whatsappDisplay);
  setVal('site-currency', state.site.currencySymbol);
  setVal('site-tagline', state.site.tagline);
  setVal('site-hero-eyebrow', state.site.hero.eyebrow);
  setVal('site-hero-lead', state.site.hero.lead);
  const enabled = $<HTMLInputElement>('site-offer-enabled');
  if (enabled) enabled.checked = Boolean(state.site.offer.enabled);
  setVal('site-offer-tag', state.site.offer.tag);
  setVal('site-offer-title', state.site.offer.title);
  setVal('site-offer-items', state.site.offer.items.join('\n'));
  setVal('site-offer-wa', state.site.offer.whatsappPackageLine);
}

function bindDropzone(
  zoneEl: HTMLElement | null,
  inputEl: HTMLInputElement | null,
  onFiles: (files: File[]) => void
): void {
  if (!zoneEl || !inputEl) return;
  zoneEl.addEventListener('click', () => inputEl.click());
  zoneEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputEl.click();
    }
  });
  zoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    zoneEl.classList.add('dragover');
  });
  zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('dragover'));
  zoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    zoneEl.classList.remove('dragover');
    if (e.dataTransfer?.files?.length) onFiles(Array.from(e.dataTransfer.files));
  });
  inputEl.addEventListener('change', () => {
    if (inputEl.files?.length) onFiles(Array.from(inputEl.files));
    inputEl.value = '';
  });
}

async function loadBootstrap(): Promise<void> {
  setStatus('Loading…');
  const data = await apiFetch<BootstrapResponse>('/api/admin/bootstrap');
  state.csrfToken = data.csrfToken;
  state.categories = data.categories;
  state.site = data.site;
  state.catalog = data.products;
  state.photos = data.photos;
  state.orphans = data.orphans;
  state.missing = data.missing;
  renderProducts();
  syncJsonTextarea();
  renderPhotoLibrary();
  fillSiteForm();
  setStatus(`${state.catalog.products.length} products`);
}

function initAdminApp(): void {
  if (!document.getElementById('admin-shell')) return;
  initDialogLightDismissFallback();

  // Quick guide strip preference
  const strip = $('quick-guide-strip');
  try {
    if (strip && localStorage.getItem(GUIDE_DISMISS_KEY) === '1') {
      strip.hidden = true;
    }
  } catch {
    // ignore storage errors
  }

  $('strip-dismiss')?.addEventListener('click', () => {
    if (strip) strip.hidden = true;
    try {
      localStorage.setItem(GUIDE_DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  });

  // Tab navigation
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.tab')) {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab) switchTab(btn.dataset.tab);
    });
  }
  $('open-guide-btn')?.addEventListener('click', () => switchTab('guide'));
  $('strip-open-guide')?.addEventListener('click', () => switchTab('guide'));
  $('guide-add-btn')?.addEventListener('click', () => {
    switchTab('products');
    openProductDialog(-1);
  });
  $('guide-photos-btn')?.addEventListener('click', () => switchTab('photos'));
  $('guide-json-btn')?.addEventListener('click', () => switchTab('json'));
  $('guide-settings-btn')?.addEventListener('click', () => switchTab('settings'));

  $('copy-template-btn')?.addEventListener('click', async () => {
    const pre = $('json-template-pre');
    if (!pre?.textContent) return;
    try {
      await navigator.clipboard.writeText(pre.textContent);
      showAlert('Copied sample product JSON template!', 'ok');
    } catch {
      showAlert('Select and copy the template manually.', 'err');
    }
  });

  // Logout
  $('logout-btn')?.addEventListener('click', async () => {
    try {
      await apiFetch('/api/admin/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
    } finally {
      window.location.replace('/admin');
    }
  });

  $('refresh-btn')?.addEventListener('click', () =>
    loadBootstrap()
      .then(() => showAlert('Reloaded latest data from disk', 'ok'))
      .catch((e) => showAlert(e instanceof Error ? e.message : 'Reload failed', 'err'))
  );
  $('admin-search')?.addEventListener('input', renderProducts);
  $('admin-cat-filter')?.addEventListener('change', renderProducts);
  $('add-product-btn')?.addEventListener('click', () => openProductDialog(-1));
  $('pd-close')?.addEventListener('click', () => $<HTMLDialogElement>('product-dialog')?.close());
  $('pd-cancel-btn')?.addEventListener('click', () => $<HTMLDialogElement>('product-dialog')?.close());

  // Auto-slug on new product name input
  $('pd-name')?.addEventListener('input', () => {
    const idInput = $<HTMLInputElement>('pd-id');
    const nameInput = $<HTMLInputElement>('pd-name');
    if (state.editingIndex === -1 && idInput && nameInput && !idInput.dataset.manual) {
      idInput.value = slugify(nameInput.value);
    }
  });
  $('pd-id')?.addEventListener('input', () => {
    const idInput = $<HTMLInputElement>('pd-id');
    if (idInput) idInput.dataset.manual = idInput.value ? '1' : '';
  });

  // Product editor photo dropzone
  bindDropzone($('pd-dropzone'), $<HTMLInputElement>('pd-file-input'), async (files) => {
    const errEl = $('pd-error');
    if (errEl) errEl.hidden = true;
    const idInput = $<HTMLInputElement>('pd-id');
    const nameInput = $<HTMLInputElement>('pd-name');
    const slug = idInput?.value || slugify(nameInput?.value ?? '');
    if (idInput && !idInput.value && slug) idInput.value = slug;
    try {
      setStatus('Uploading…');
      const uploaded = await uploadFilesForSlug(files, slug);
      for (const im of uploaded) {
        state.editingImages.push({
          ...im,
          alt: nameInput?.value.trim() || `${slug} product photo`,
        });
      }
      renderPdImages();
      setStatus('Uploaded');
      showAlert(`Uploaded & optimized ${uploaded.length} photo(s) to WebP`, 'ok');
    } catch (err) {
      setStatus('Error');
      if (errEl) {
        errEl.textContent = err instanceof Error ? err.message : 'Upload failed';
        errEl.hidden = false;
      }
    }
  });

  // Save product form
  $('product-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.catalog) return;
    const errEl = $('pd-error');
    if (errEl) errEl.hidden = true;

    if (state.editingImages.length === 0) {
      if (errEl) {
        errEl.textContent = 'Please upload at least one product photo.';
        errEl.hidden = false;
      }
      return;
    }

    const val = (id: string) =>
      ($<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)?.value ?? '').trim();

    const compareVal = val('pd-compare');
    const badgeVal = val('pd-badge');
    const product: Product = {
      id: val('pd-id'),
      name: val('pd-name'),
      category: val('pd-category') as Product['category'],
      collection: val('pd-collection'),
      subtitle: val('pd-subtitle'),
      description: val('pd-description'),
      fabric: val('pd-fabric'),
      fit: val('pd-fit') as Product['fit'],
      price: Number(val('pd-price')),
      ...(compareVal ? { compareAtPrice: Number(compareVal) } : {}),
      sizes: val('pd-sizes').split(',').map((s) => s.trim()).filter(Boolean),
      colors: val('pd-colors').split(',').map((s) => s.trim()).filter(Boolean),
      ...(badgeVal ? { badge: badgeVal } : {}),
      featured: Boolean($<HTMLInputElement>('pd-featured')?.checked),
      inStock: Boolean($<HTMLInputElement>('pd-instock')?.checked),
      images: state.editingImages.map((im) => ({
        src: im.src,
        alt: im.alt.trim() || val('pd-name'),
        width: im.width,
        height: im.height,
      })),
    };

    const nextProducts = [...state.catalog.products];
    if (state.editingIndex >= 0) {
      nextProducts[state.editingIndex] = product;
    } else {
      nextProducts.push(product);
    }

    try {
      await saveCatalog(
        { ...state.catalog, products: nextProducts },
        `Saved "${product.name}" — now live on the store!`
      );
      $<HTMLDialogElement>('product-dialog')?.close();
    } catch (err) {
      setStatus('Error');
      if (errEl) {
        const apiErr = err as ApiError;
        const issues = apiErr.details?.issues as
          | Array<{ path: string[]; message: string }>
          | undefined;
        errEl.textContent = issues
          ? issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ')
          : apiErr.message;
        errEl.hidden = false;
      }
    }
  });

  $('pd-delete-btn')?.addEventListener('click', async () => {
    if (!state.catalog) return;
    const p = state.catalog.products[state.editingIndex];
    if (!p) return;
    if (!window.confirm(`Delete product "${p.name}" from the catalog?`)) return;
    const nextProducts = state.catalog.products.filter((_, i) => i !== state.editingIndex);
    try {
      await saveCatalog({ ...state.catalog, products: nextProducts }, `Deleted "${p.name}"`);
      $<HTMLDialogElement>('product-dialog')?.close();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'Delete failed', 'err');
    }
  });

  // JSON Editor
  $('json-format-btn')?.addEventListener('click', () => {
    const ta = $<HTMLTextAreaElement>('json-textarea');
    const errBox = $('json-error-box');
    if (!ta) return;
    try {
      const parsed = JSON.parse(ta.value);
      ta.value = JSON.stringify(parsed, null, 2);
      if (errBox) errBox.hidden = true;
    } catch (err) {
      if (errBox) {
        errBox.textContent = `JSON Syntax Error: ${err instanceof Error ? err.message : String(err)}`;
        errBox.hidden = false;
      }
    }
  });

  $('json-save-btn')?.addEventListener('click', async () => {
    const ta = $<HTMLTextAreaElement>('json-textarea');
    const errBox = $('json-error-box');
    if (!ta) return;
    if (errBox) errBox.hidden = true;

    let parsed: unknown;
    try {
      parsed = JSON.parse(ta.value);
    } catch (err) {
      if (errBox) {
        errBox.textContent = `JSON Syntax Error: ${err instanceof Error ? err.message : String(err)}`;
        errBox.hidden = false;
      }
      return;
    }
    try {
      await saveCatalog(parsed, 'products.json validated and saved!');
    } catch (err) {
      setStatus('Error');
      if (errBox) {
        const apiErr = err as ApiError;
        errBox.textContent = JSON.stringify(apiErr.details || { error: apiErr.message }, null, 2);
        errBox.hidden = false;
      }
    }
  });

  $('json-export-btn')?.addEventListener('click', () => {
    if (!state.catalog) return;
    const blob = new Blob([JSON.stringify(state.catalog, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `products-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $('json-import-input')?.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const ta = $<HTMLTextAreaElement>('json-textarea');
    if (ta) ta.value = await file.text();
    input.value = '';
    showAlert('Loaded JSON file — click "Validate & Save JSON" to apply.', 'ok');
  });

  // Photo Library
  bindDropzone($('lib-dropzone'), $<HTMLInputElement>('lib-file-input'), async (files) => {
    try {
      const slug = $<HTMLInputElement>('lib-slug')?.value.trim() ?? '';
      const baseName = $<HTMLInputElement>('lib-name')?.value.trim() ?? '';
      const uploaded = await uploadFilesForSlug(files, slug, baseName);
      renderPhotoLibrary();
      showAlert(`Uploaded ${uploaded.length} photo(s) to /images/products/${slugify(slug)}/`, 'ok');
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'Upload failed', 'err');
    }
  });

  $('clean-orphans-btn')?.addEventListener('click', async () => {
    if (state.orphans.length === 0) {
      showAlert('No orphan photos to clean.', 'ok');
      return;
    }
    if (!window.confirm(`Delete ${state.orphans.length} unused photo(s) from disk?`)) return;
    try {
      const res = await apiFetch<{
        deleted: string[];
        photos: string[];
        orphans: string[];
      }>('/api/admin/photos/clean-orphans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      state.photos = res.photos;
      state.orphans = res.orphans;
      renderPhotoLibrary();
      showAlert(`Removed ${res.deleted.length} orphan photo(s).`, 'ok');
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'Cleanup failed', 'err');
    }
  });

  // Store Settings
  $('save-site-btn')?.addEventListener('click', async () => {
    if (!state.site) return;
    const val = (id: string) =>
      ($<HTMLInputElement | HTMLTextAreaElement>(id)?.value ?? '').trim();

    const nextSite: SiteConfig = {
      ...state.site,
      whatsappNumber: val('site-wa-number').replace(/\D/g, ''),
      whatsappDisplay: val('site-wa-display'),
      currencySymbol: val('site-currency'),
      tagline: val('site-tagline'),
      hero: {
        ...state.site.hero,
        eyebrow: val('site-hero-eyebrow'),
        lead: val('site-hero-lead'),
      },
      offer: {
        ...state.site.offer,
        enabled: Boolean($<HTMLInputElement>('site-offer-enabled')?.checked),
        tag: val('site-offer-tag'),
        title: val('site-offer-title'),
        items: val('site-offer-items').split('\n').map((s) => s.trim()).filter(Boolean),
        whatsappPackageLine: val('site-offer-wa'),
      },
    };

    try {
      const res = await apiFetch<{ site: SiteConfig }>('/api/admin/site', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSite),
      });
      state.site = res.site;
      showAlert('Store settings saved — live on storefront!', 'ok');
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'Save failed', 'err');
    }
  });

  void loadBootstrap().catch((err) => {
    setStatus('Error');
    showAlert(err instanceof Error ? err.message : 'Failed to load Admin Panel', 'err');
  });
}

initAdminApp();
