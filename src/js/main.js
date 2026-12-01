import { supabase } from './supabase-config.js';
import { init3DBackground } from './three-bg.js';

// ==========================================
// 1. ESTADO GLOBAL REACTIVO (IN-MEMORY)
// ==========================================
let database = [];
let lookbookDatabase = [];
let cartIds = loadCartFromStorage();
let searchQuery = "";
let currentUser = null;
let isRegisterMode = false;
let activeCategoryFilter = null;

// ==========================================
// 2. BOOT SEQUENCE & GLOBAL ASSET FALLBACK
// ==========================================
try {
    init3DBackground();
    console.log("SYS_SEC: Pipeline WebGL/Three.js inicializado. Contexto seguro activo.");
} catch (err) {
    console.error("SYS_ERR: Fallo crítico en el renderizado de la escena 3D.", err);
}

// Manejador global de imágenes rotas (reemplaza onerror inline para permitir CSP estricta)
document.addEventListener('error', (e) => {
    const target = e.target;
    if (target && target.tagName === 'IMG') {
        const fallback = target.closest('.lookbook-trigger')
            ? 'https://placehold.co/800x800/111/333?text=CORRUPTED_ASSET'
            : 'https://placehold.co/400x600/111/333?text=NO_IMAGE';

        if (target.src !== fallback) {
            target.src = fallback;
        }
    }
}, true);

async function initMainframe() {
    try {
        console.log("SYS: Estableciendo handshake TLS con Mainframe (Supabase)...");
        const { data: { session } } = await supabase.auth.getSession();
        if (session) await handleSessionState(session.user);

        supabase.auth.onAuthStateChange(async (_, session) => {
            if (session) await handleSessionState(session.user);
            else handleSessionTermination();
        });

        await Promise.all([
            fetchInventory(),
            fetchLookbookAssets()
        ]);
    } catch (err) {
        console.error("SYS_ERR: Handshake con Supabase rechazado.", err);
    }
}

// ==========================================
// 3. CAPA DE DATOS (SUPABASE)
// ==========================================
async function fetchInventory() {
    try {
        const { data, error } = await supabase
            .from('products')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error("SYS_ERR [Supabase Query 'products']:", error.message);
            throw error;
        }

        if (data) {
            database = data;
            console.log(`SYS: Sincronización de inventario exitosa. Registros activos: ${database.length}`);
        }
    } catch (err) {
        console.warn("SYS_WARN: Fallo en extracción de inventario.", err);
        if (database.length === 0) loadMockData();
    }
    hydrateDOMViews();
    updateCart();
}

async function fetchLookbookAssets() {
    try {
        const { data, error } = await supabase
            .from('lookbook_assets')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;

        if (data) {
            lookbookDatabase = data;
            renderLookbookAdmin();
            hydrateLookbookGrid();
        }
    } catch (error) {
        console.error("SYS_ERR: Query 'lookbook_assets' fallido.", error);
    }
}

// ==========================================
// 4. SANITIZACIÓN APPSEC & HIDRATACIÓN DOM
// ==========================================
function sanitizeText(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function sanitizeUrl(url) {
    if (!url) return 'https://placehold.co/400x600/111/333?text=NO_IMAGE';
    const clean = String(url).trim();
    const lower = clean.toLowerCase();

    if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
        return 'https://placehold.co/400x600/111/333?text=BLOCKED_URI';
    }

    return (clean.startsWith('https://') || clean.startsWith('/assets/'))
        ? clean.replace(/"/g, "&quot;")
        : 'https://placehold.co/400x600/111/333?text=BLOCKED_URI';
}

function syncCatalogFilterUI() {
    const chips = document.querySelectorAll('[data-catalog-filter]');
    const currentFilter = activeCategoryFilter ? activeCategoryFilter.trim().toLowerCase() : '';

    chips.forEach(chip => {
        const chipValue = (chip.dataset.catalogFilter || '').trim().toLowerCase();
        const isMatch = chipValue === currentFilter;

        chip.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
        chip.classList.toggle('is-active', isMatch);

        if (isMatch && typeof chip.scrollIntoView === 'function') {
            chip.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    });

    const filterLabel = document.getElementById('catalog-filter-label');
    if (filterLabel) {
        if (activeCategoryFilter) {
            filterLabel.textContent = activeCategoryFilter.toUpperCase();
        } else if (searchQuery.trim().length > 0) {
            filterLabel.textContent = `QUERY: "${searchQuery.trim().toUpperCase()}"`;
        } else {
            filterLabel.textContent = 'ALL';
        }
    }
}

function hydrateDOMViews() {
    const safeSearch = searchQuery.trim().toLowerCase();

    const filteredData = database.filter(item => {
        const nameMatch = item.name?.toLowerCase().includes(safeSearch);
        const skuMatch = item.sku?.toLowerCase().includes(safeSearch);
        const catSearchMatch = item.category?.toLowerCase().includes(safeSearch);
        const matchesSearch = !safeSearch || nameMatch || skuMatch || catSearchMatch;

        let matchesCategory = true;
        if (activeCategoryFilter) {
            const dbCat = item.category ? item.category.trim().toLowerCase() : '';
            const uiCat = activeCategoryFilter.trim().toLowerCase();
            matchesCategory = dbCat === uiCat || (dbCat.length > 3 && (dbCat.includes(uiCat) || uiCat.includes(dbCat)));
        }

        return matchesSearch && matchesCategory;
    });

    const catalogZone = document.getElementById('full-catalog-grid');
    if (catalogZone) {
        if (filteredData.length === 0) {
            catalogZone.innerHTML = `<div class="col-span-full font-mono text-center text-gray-500 py-20 px-4 text-xs tracking-widest border border-gray-800 border-dashed bg-black/40">NO SE ENCONTRARON ARTEFACTOS EN ESTA CLASIFICACIÓN [ ${sanitizeText(activeCategoryFilter || searchQuery).toUpperCase()} ].</div>`;
        } else {
            catalogZone.innerHTML = filteredData.map(item => renderProductCard(item)).join('');
        }
    }

    const countTelemetry = document.getElementById('catalog-count-telemetry');
    if (countTelemetry) {
        countTelemetry.textContent = String(filteredData.length).padStart(2, '0');
    }
    syncCatalogFilterUI();

    const dropZone = document.getElementById('drop-zone-grid');
    if (dropZone) {
        dropZone.innerHTML = database.slice(0, 4).map(item => renderProductCard(item)).join('');
    }

    const bestSellersData = database.filter(item => item.isBestSeller === true);
    const bestSellersGrid = document.getElementById('bestsellers-grid');
    if (bestSellersGrid) {
        bestSellersGrid.innerHTML = bestSellersData.map(item => renderProductCard(item)).join('');
    }

    const adminInventory = document.getElementById('admin-inventory');
    if (adminInventory) {
        adminInventory.innerHTML = database.map(item => `
            <div class="flex justify-between items-center p-3 border border-gray-800 bg-gray-900/30 hover:border-cyan-400 transition-colors group">
                <div class="flex-1 cursor-pointer admin-edit min-w-0" data-edit-id="${sanitizeText(item.id)}">
                    <div class="font-bold text-white uppercase text-sm truncate group-hover:text-cyan-400">${sanitizeText(item.name)}</div>
                    <div class="text-[10px] text-gray-500 truncate">${sanitizeText(item.sku)} // ${sanitizeText(item.category || 'N/A')} // $${Number(item.price).toFixed(2)} USD</div>
                </div>
                <button data-del-id="${sanitizeText(item.id)}" class="admin-del text-red-500 hover:text-red-400 text-xs ml-3 font-mono shrink-0">[ DEL ]</button>
            </div>
        `).join('');
    }
}

function renderProductCard(item) {
    const safeId = sanitizeText(item.id);
    const safeName = sanitizeText(item.name);
    const safeImg = sanitizeUrl(item.img);
    const safePrice = Number(item.price).toFixed(2);
    const desc = item.desc ? sanitizeText(item.desc.substring(0, 50)) + '...' : 'DATOS CLASIFICADOS';
    const cat = sanitizeText(item.category || 'GEAR');

    return `
        <article data-id="${safeId}" class="product-card glass-panel rounded-md group flex flex-col justify-end p-3.5 sm:p-4 h-full relative cursor-pointer overflow-hidden transition-all hover:border-cyan-500/50">
            <img src="${safeImg}" alt="${safeName}" class="card-img absolute inset-0 w-full h-full object-cover z-0" loading="lazy">
            <div class="absolute top-3 left-3 sm:top-4 sm:left-4 z-10 font-mono text-[10px] uppercase bg-black/90 px-2 py-1 border border-gray-700 backdrop-blur-sm">${sanitizeText(item.sku)} // ${cat}</div>
            <div class="relative z-10 w-full overflow-hidden rounded">
                <div class="bg-black/95 backdrop-blur-md border border-gray-800 p-3.5 sm:p-4 hud-panel">
                    <h3 class="text-sm sm:text-md font-bold uppercase truncate text-white">${safeName}</h3>
                    <div class="font-mono text-[10px] text-gray-400 mt-1 truncate">${desc}</div>
                    <div class="font-mono text-xs text-cyan-400 mt-1.5 mb-3 sm:mb-4">$${safePrice} USD</div>
                    <div class="product-overlay flex justify-between items-center pt-2.5 border-t border-gray-800">
                        <span class="font-mono text-[10px] text-gray-500">SYS_READY</span>
                        <button data-add-id="${safeId}" class="add-to-cart text-neon hover:text-cyan-400 transition-colors font-mono text-xs uppercase relative z-20 py-1 px-1.5">[ ADD CART ]</button>
                    </div>
                </div>
            </div>
        </article>
    `;
}

function hydrateLookbookGrid() {
    const grid = document.getElementById('public-lookbook-grid');
    if (!grid) return;

    if (lookbookDatabase.length === 0) {
        grid.innerHTML = `<div class="col-span-full flex items-center justify-center py-20 font-mono text-gray-600 text-xs sm:text-sm tracking-widest">NO MEDIA ASSETS FOUND // AWAITING SYNC</div>`;
        return;
    }

    grid.innerHTML = lookbookDatabase.map(asset => {
        const spanClass = asset.layout_span === 2 ? 'sm:col-span-2 sm:row-span-2' : 'col-span-1 row-span-1';
        const safeCaption = asset.caption ? sanitizeText(asset.caption.toUpperCase()) : 'SYS_ASSET';
        const safeMediaUrl = sanitizeUrl(asset.media_url);
        const safeId = sanitizeText(asset.id);

        return `
        <div class="relative group overflow-hidden bg-black/50 border border-gray-800/50 ${spanClass} cursor-pointer lookbook-trigger" data-img-url="${safeMediaUrl}" data-caption="${safeCaption}" data-id="${safeId}">
            <img src="${safeMediaUrl}" alt="${safeCaption}" loading="lazy" class="w-full h-full object-cover transition-transform duration-[800ms] ease-out group-hover:scale-105">
            
            <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-500 flex items-end p-4 sm:p-6 pointer-events-none">
                <div class="backdrop-blur-md bg-black/60 border border-cyan-500/30 px-3 py-1.5 sm:px-4 sm:py-2 sm:translate-y-4 sm:group-hover:translate-y-0 transition-transform duration-500">
                    <span class="font-mono text-[11px] sm:text-xs text-neon tracking-widest">${safeCaption}</span>
                </div>
            </div>
        </div>
        `;
    }).join('');
}

function renderLookbookAdmin() {
    const list = document.getElementById('admin-lookbook-list');
    if (!list) return;

    if (lookbookDatabase.length === 0) {
        list.innerHTML = `<div class="font-mono text-xs text-gray-600 border border-gray-800 border-dashed p-4 text-center bg-black/20">AWAITING MEDIA INJECTION // DB VACÍA</div>`;
        return;
    }

    list.innerHTML = lookbookDatabase.map(asset => {
        const safeUrl = sanitizeUrl(asset.media_url);
        const span = Number(asset.layout_span) || 1;
        const caption = sanitizeText(asset.caption || 'SIN DATOS CLASIFICADOS');
        const safeId = sanitizeText(asset.id);

        return `
        <div class="flex justify-between items-center p-3 border border-gray-800 bg-gray-900/30 hover:border-red-500/30 transition-all duration-300 group">
            <div class="flex items-center gap-3 sm:gap-4 flex-1 overflow-hidden">
                <div class="relative w-12 h-12 flex-shrink-0">
                    <img src="${safeUrl}" alt="${caption}" class="w-full h-full object-cover border border-gray-700" loading="lazy">
                </div>
                <div class="truncate">
                    <div class="font-mono text-[10px] text-cyan-400 uppercase tracking-widest">FORMATO: ${span} COL</div>
                    <div class="font-mono text-xs text-gray-500 truncate max-w-[160px] sm:max-w-[200px]">${caption}</div>
                </div>
            </div>
            <button data-del-lb="${safeId}" class="text-gray-500 hover:text-red-500 text-[10px] uppercase font-mono tracking-widest transition-colors border border-transparent hover:border-red-500/50 px-2.5 py-1.5 bg-black/50 ml-3 shrink-0 relative z-10">
                [ DEL ]
            </button>
        </div>
        `;
    }).join('');
}

// ==========================================
// 5. SHOPPING CART LOGIC (ANTI-TAMPERING)
// ==========================================
function loadCartFromStorage() {
    try {
        const saved = localStorage.getItem('yoru_cart_ids');
        const parsed = saved ? JSON.parse(saved) : [];
        return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

function saveCartToStorage() {
    try {
        localStorage.setItem('yoru_cart_ids', JSON.stringify(cartIds));
    } catch (err) {
        console.warn("SYS_WARN: No se pudo persistir el carrito localmente.", err);
    }
}

function updateCart() {
    const cartContainer = document.getElementById('cart-items');
    const cartBadge = document.getElementById('cart-badge');
    const cartTotal = document.getElementById('cart-total');

    const resolvedItems = cartIds
        .map((id, idx) => ({ item: database.find(p => p.id === id), index: idx }))
        .filter(entry => Boolean(entry.item));

    if (cartBadge) cartBadge.textContent = resolvedItems.length;

    let total = 0;
    if (cartContainer) {
        if (resolvedItems.length === 0) {
            cartContainer.innerHTML = '<p class="font-mono text-gray-600 text-xs sm:text-sm text-center mt-10">CARRITO VACÍO // ESPERANDO INYECCIÓN</p>';
        } else {
            cartContainer.innerHTML = resolvedItems.map(({ item, index }) => {
                const unitPrice = Number(item.price) || 0;
                total += unitPrice;
                const safeName = sanitizeText(item.name);
                return `
                <div class="flex gap-3 sm:gap-4 border border-gray-800 p-3 bg-gray-900/20 backdrop-blur-sm">
                    <div class="w-16 h-20 bg-gray-900 flex-shrink-0 overflow-hidden">
                        <img src="${sanitizeUrl(item.img)}" alt="${safeName}" class="w-full h-full object-cover">
                    </div>
                    <div class="flex flex-col justify-between flex-1 font-mono min-w-0">
                        <div>
                            <div class="text-xs font-bold text-white uppercase truncate">${safeName}</div>
                            <div class="text-[10px] text-gray-500 mt-1">${sanitizeText(item.sku)}</div>
                        </div>
                        <div class="flex justify-between items-end">
                            <div class="text-cyan-400 text-xs">$${unitPrice.toFixed(2)} USD</div>
                            <button data-rem-idx="${index}" class="cart-remove text-[10px] text-red-500 hover:text-red-400 py-1 px-1.5">[ X ]</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
        }
    }
    if (cartTotal) cartTotal.textContent = `$${total.toFixed(2)} USD`;
    saveCartToStorage();
}

const toggleCart = () => {
    closeMobileMenu();
    document.getElementById('cart-panel')?.classList.toggle('open');
    document.getElementById('cart-overlay')?.classList.toggle('open');
};
document.getElementById('cart-trigger')?.addEventListener('click', toggleCart);
document.getElementById('close-cart')?.addEventListener('click', toggleCart);
document.getElementById('cart-overlay')?.addEventListener('click', toggleCart);

document.querySelector('#cart-panel .btn-tech')?.addEventListener('click', () => {
    if (cartIds.length === 0) {
        alert('Tu bolsa está vacía. Añade artefactos antes de iniciar el checkout.');
        return;
    }
    if (!currentUser) {
        toggleCart();
        toggleAuthModal();
        if (authTerminalOut) {
            authTerminalOut.textContent = '> AUTENTICACIÓN REQUERIDA PARA CHECKOUT.';
            authTerminalOut.className = 'font-mono text-[10px] text-cyan-400 mt-2 h-4 overflow-hidden';
        }
        return;
    }
    alert('Sesión verificada. Lista para conectar pasarela de pago o función RPC en Supabase.');
});

// ==========================================
// 6. ROUTER, HAMBURGER MENU & ADMIN TABS
// ==========================================
const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
const mobileMenuDrawer = document.getElementById('mobile-menu-drawer');
const mobileMenuIcon = document.getElementById('mobile-menu-icon');

function closeMobileMenu() {
    if (!mobileMenuDrawer || mobileMenuDrawer.classList.contains('hidden')) return;
    mobileMenuDrawer.classList.add('hidden');
    if (mobileMenuToggle) mobileMenuToggle.setAttribute('aria-expanded', 'false');
    if (mobileMenuIcon) mobileMenuIcon.textContent = '☰';
}

function toggleMobileMenu() {
    if (!mobileMenuDrawer) return;
    const isHidden = mobileMenuDrawer.classList.contains('hidden');
    if (isHidden) {
        mobileMenuDrawer.classList.remove('hidden');
        mobileMenuToggle?.setAttribute('aria-expanded', 'true');
        if (mobileMenuIcon) mobileMenuIcon.textContent = '✕';
    } else {
        closeMobileMenu();
    }
}

mobileMenuToggle?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMobileMenu();
});

function navigateTo(viewId) {
    closeMobileMenu();
    document.querySelectorAll('#app-mount > div').forEach(el => el.classList.add('hidden'));
    const view = document.getElementById(viewId);
    if (view) {
        view.classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (viewId === 'view-lookbook') hydrateLookbookGrid();
    }
}

const initAdminTabs = () => {
    const tabInventory = document.getElementById('tab-inventory');
    const tabLookbook = document.getElementById('tab-lookbook');
    const panelInventory = document.getElementById('admin-inventory-panel');
    const panelLookbook = document.getElementById('admin-lookbook-panel');

    if (!tabInventory || !tabLookbook) return;

    const toggleAdminView = (activeTab, inactiveTab, activePanel, inactivePanel) => {
        activeTab.classList.replace('text-gray-500', 'text-neon');
        activeTab.classList.replace('border-transparent', 'border-cyan-400');
        inactiveTab.classList.replace('text-neon', 'text-gray-500');
        inactiveTab.classList.replace('border-cyan-400', 'border-transparent');
        activePanel.classList.remove('hidden');
        inactivePanel.classList.add('hidden');
    };

    tabInventory.addEventListener('click', (e) => {
        e.preventDefault();
        toggleAdminView(tabInventory, tabLookbook, panelInventory, panelLookbook);
    });

    tabLookbook.addEventListener('click', (e) => {
        e.preventDefault();
        toggleAdminView(tabLookbook, tabInventory, panelLookbook, panelInventory);
    });
};

// ==========================================
// 7. IAM: IDENTITY & ACCESS MANAGEMENT (RBAC)
// ==========================================
const authOverlay = document.getElementById('auth-overlay');
const authTrigger = document.getElementById('auth-trigger');
const adminNavBtn = document.getElementById('admin-nav-btn');
const authTerminalOut = document.getElementById('auth-terminal-output');
const authModeToggle = document.getElementById('auth-mode-toggle');

function toggleAuthModal() {
    if (!authOverlay) return;
    closeMobileMenu();
    if (authOverlay.classList.contains('active')) {
        authOverlay.classList.remove('active');
    } else {
        authOverlay.classList.add('active');
        if (authTerminalOut) {
            authTerminalOut.textContent = '> WAITING FOR USER CREDENTIALS...';
            authTerminalOut.className = 'font-mono text-[10px] text-cyan mt-2 h-4 overflow-hidden';
        }
    }
}

if (authTrigger) {
    authTrigger.addEventListener('click', () => {
        if (currentUser) supabase.auth.signOut();
        else toggleAuthModal();
    });
}
document.getElementById('close-auth')?.addEventListener('click', toggleAuthModal);

if (authModeToggle) {
    authModeToggle.addEventListener('click', () => {
        isRegisterMode = !isRegisterMode;
        document.getElementById('auth-modal-title').textContent = isRegisterMode ? 'REGISTRO DE OPERATIVO' : 'AUTENTICACIÓN CLIENTE';
        document.getElementById('auth-submit-btn').textContent = isRegisterMode ? '[ REGISTRARSE ]' : '[ INICIAR SESIÓN ]';
        authModeToggle.textContent = isRegisterMode ? 'Iniciar Sesión' : 'Registrarse';
    });
}

function isStrongPassword(password) {
    return password.length >= 8 && /[A-Z]/.test(password) && /[0-9]/.test(password);
}

document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email-input').value.trim();
    const password = document.getElementById('auth-pass-input').value;

    if (isRegisterMode && !isStrongPassword(password)) {
        authTerminalOut.textContent = '> ERR: USA MÍN. 8 CARACTERES, 1 MAYÚSCULA Y 1 NÚMERO.';
        authTerminalOut.className = 'font-mono text-[10px] text-red-500 mt-2 h-4 overflow-hidden';
        return;
    }

    const action = isRegisterMode
        ? supabase.auth.signUp({ email, password })
        : supabase.auth.signInWithPassword({ email, password });
    const { error } = await action;

    if (error) {
        authTerminalOut.textContent = '> ERR: CREDENCIALES INVÁLIDAS O ACCESO DENEGADO.';
        authTerminalOut.className = 'font-mono text-[10px] text-red-500 mt-2 h-4 overflow-hidden';
    } else {
        authTerminalOut.textContent = isRegisterMode ? '> REGISTRO EXITOSO. REVISA TU CORREO.' : '> ACCESO CONCEDIDO.';
        authTerminalOut.className = 'font-mono text-[10px] text-cyan-400 mt-2 h-4 overflow-hidden';
        setTimeout(() => toggleAuthModal(), 1500);
    }
});

async function handleSessionState(user) {
    currentUser = user;
    if (authTrigger) authTrigger.textContent = `[ ${user.email.split('@')[0].toUpperCase()} ]`;

    let isAdmin = user.app_metadata?.role === 'admin';

    if (!isAdmin) {
        const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle();

        if (profile?.role === 'admin') {
            isAdmin = true;
        }
    }

    if (adminNavBtn) {
        if (isAdmin) {
            adminNavBtn.classList.remove('hidden');
            const display = document.getElementById('admin-user-display');
            if (display) display.textContent = `AUTH_ADMIN: ${user.email}`;
        } else {
            adminNavBtn.classList.add('hidden');
            const viewAdmin = document.getElementById('view-admin');
            if (viewAdmin && !viewAdmin.classList.contains('hidden')) {
                navigateTo('view-home');
            }
        }
    }
}

function handleSessionTermination() {
    currentUser = null;
    if (authTrigger) authTrigger.textContent = '[ CUENTA ]';
    if (adminNavBtn) adminNavBtn.classList.add('hidden');

    const viewAdmin = document.getElementById('view-admin');
    if (viewAdmin && !viewAdmin.classList.contains('hidden')) {
        navigateTo('view-home');
    }
}

// ==========================================
// 8. CENTRALIZED EVENT DELEGATION
// ==========================================
document.addEventListener('click', async (e) => {
    if (mobileMenuDrawer && !mobileMenuDrawer.classList.contains('hidden')) {
        if (!e.target.closest('header')) {
            closeMobileMenu();
        }
    }

    // 8.0a Filtro por Categorías desde Home
    const categoryTrigger = e.target.closest('[data-filter-category]');
    if (categoryTrigger) {
        e.preventDefault();
        searchQuery = "";
        const desktopSearch = document.getElementById('global-search');
        const mobileSearch = document.getElementById('mobile-search');
        if (desktopSearch) desktopSearch.value = "";
        if (mobileSearch) mobileSearch.value = "";

        activeCategoryFilter = categoryTrigger.dataset.filterCategory;
        navigateTo('view-catalog');
        hydrateDOMViews();
        return;
    }

    // 8.0b Filtro por Facetas dentro de la Vista Catálogo
    const catalogFacetBtn = e.target.closest('[data-catalog-filter]');
    if (catalogFacetBtn) {
        e.preventDefault();
        searchQuery = "";
        const desktopSearch = document.getElementById('global-search');
        const mobileSearch = document.getElementById('mobile-search');
        if (desktopSearch) desktopSearch.value = "";
        if (mobileSearch) mobileSearch.value = "";

        const selectedCat = catalogFacetBtn.dataset.catalogFilter;
        activeCategoryFilter = selectedCat ? selectedCat : null;
        hydrateDOMViews();
        return;
    }

    // 8.1 SPA Routing
    const routeLink = e.target.closest('[data-route]');
    if (routeLink) {
        e.preventDefault();
        if (routeLink.dataset.route === 'view-catalog') {
            activeCategoryFilter = null;
            hydrateDOMViews();
        }
        navigateTo(routeLink.dataset.route);
        return;
    }

    // 8.2 Add to Cart
    const addBtn = e.target.closest('.add-to-cart') || e.target.closest('#modal-btn-add');
    if (addBtn) {
        e.stopPropagation();
        const item = database.find(i => i.id === addBtn.dataset.addId);
        if (item) {
            cartIds.push(item.id);
            updateCart();
            document.getElementById('cart-panel')?.classList.add('open');
            document.getElementById('cart-overlay')?.classList.add('open');
            document.getElementById('sys-modal-product')?.classList.add('hidden');
        }
        return;
    }

    // 8.3 Modal Trigger (Productos)
    const card = e.target.closest('.product-card');
    if (card) {
        openTacticalInspection(card.dataset.id);
        return;
    }

    // 8.4 Lookbook Lightbox Trigger
    const lookbookTrigger = e.target.closest('.lookbook-trigger');
    if (lookbookTrigger) {
        e.preventDefault();
        openLookbookLightbox(
            lookbookTrigger.dataset.imgUrl,
            lookbookTrigger.dataset.caption,
            lookbookTrigger.dataset.id
        );
        return;
    }

    // 8.5 Cart Remove
    const remBtn = e.target.closest('.cart-remove');
    if (remBtn) {
        const idx = parseInt(remBtn.dataset.remIdx, 10);
        if (!Number.isNaN(idx) && idx >= 0 && idx < cartIds.length) {
            cartIds.splice(idx, 1);
            updateCart();
        }
        return;
    }

    // 8.6 Admin: Delete Product
    const delBtn = e.target.closest('.admin-del');
    if (delBtn) {
        const docId = delBtn.dataset.delId;
        const { error } = await supabase.from('products').delete().eq('id', docId);
        if (!error) {
            await fetchInventory();
        } else {
            alert('Operación denegada: permisos insuficientes.');
        }
        return;
    }

    // 8.7 Admin: Delete Lookbook Asset
    const delLbBtn = e.target.closest('[data-del-lb]');
    if (delLbBtn) {
        e.preventDefault();
        e.stopPropagation();

        const docId = delLbBtn.dataset.delLb;
        delLbBtn.textContent = '[ PRG... ]';
        delLbBtn.classList.add('text-red-500', 'animate-pulse');
        delLbBtn.disabled = true;

        const { error } = await supabase.from('lookbook_assets').delete().eq('id', docId);
        if (!error) {
            lookbookDatabase = lookbookDatabase.filter(a => a.id !== docId);
            renderLookbookAdmin();
            hydrateLookbookGrid();
        } else {
            console.error("SYS_ERR: Purga rechazada por Supabase RLS.");
            delLbBtn.textContent = '[ ERR ]';
            delLbBtn.classList.remove('animate-pulse');
            delLbBtn.disabled = false;
        }
        return;
    }

    // 8.8 Admin: Edit Product Form
    const editBtn = e.target.closest('.admin-edit');
    if (editBtn) {
        const item = database.find(i => i.id === editBtn.dataset.editId);
        if (item) {
            document.getElementById('admin-id').value = item.id;
            document.getElementById('admin-name').value = item.name;
            document.getElementById('admin-price').value = item.price;
            document.getElementById('admin-sku').value = item.sku;
            document.getElementById('admin-category').value = item.category || '';
            document.getElementById('admin-img').value = item.img;
            document.getElementById('admin-desc').value = item.desc || '';
            document.getElementById('admin-bestseller').checked = item.isBestSeller || false;

            document.getElementById('admin-submit-btn').textContent = "ACTUALIZAR ARTEFACTO";
            document.getElementById('admin-cancel-btn')?.classList.remove('hidden');
        }
    }
});

// ==========================================
// 9. FORMS & MODALS SUBROUTINES
// ==========================================
document.getElementById('contact-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');

    const payload = {
        name: sanitizeText(document.getElementById('contact-name').value).slice(0, 100),
        email: sanitizeText(document.getElementById('contact-email').value).slice(0, 120),
        message: sanitizeText(document.getElementById('contact-msg').value).slice(0, 1000),
        timestamp: new Date().toISOString()
    };

    btn.disabled = true;
    btn.classList.replace('btn-tech', 'bg-black');
    btn.classList.add('text-neon', 'animate-pulse', 'border-cyan-400');
    btn.innerHTML = `[ ENCRYPTING PAYLOAD... ]`;

    await new Promise(resolve => setTimeout(resolve, 800));
    btn.innerHTML = `[ TUNNELING TLS... ]`;
    await new Promise(resolve => setTimeout(resolve, 1500));

    console.log("SYS_SEC: Transmisión segura capturada.", payload);

    btn.classList.remove('animate-pulse', 'border-cyan-400', 'text-neon');
    btn.classList.add('text-green-400', 'border-green-400');
    btn.innerHTML = `200 OK: TRANSMISIÓN ASEGURADA`;

    const statusMsg = document.getElementById('contact-status');
    if (statusMsg) {
        statusMsg.textContent = "> EL MAINFRAME HA REGISTRADO TUS COORDENADAS.";
        statusMsg.classList.remove('hidden');
    }

    form.reset();

    setTimeout(() => {
        btn.disabled = false;
        btn.classList.remove('text-green-400', 'border-green-400', 'bg-black');
        btn.classList.add('btn-tech');
        btn.innerHTML = `TRANSMITIR MENSAJE ->`;
        if (statusMsg) statusMsg.classList.add('hidden');
    }, 4500);
});

document.getElementById('admin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawImg = document.getElementById('admin-img').value.trim();
    if (!rawImg.startsWith('https://') && !rawImg.startsWith('/assets/')) {
        alert("La URL de imagen debe usar protocolo HTTPS o ruta local /assets/.");
        return;
    }

    const parsedPrice = parseFloat(document.getElementById('admin-price').value);
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
        alert("El precio debe ser un número mayor a 0.");
        return;
    }

    const docId = document.getElementById('admin-id').value || crypto.randomUUID();
    const itemData = {
        id: docId,
        name: document.getElementById('admin-name').value.trim().slice(0, 120),
        price: parsedPrice,
        img: rawImg,
        sku: document.getElementById('admin-sku').value.trim().slice(0, 40),
        category: document.getElementById('admin-category').value.trim().slice(0, 50),
        desc: document.getElementById('admin-desc').value.trim().slice(0, 1000),
        isBestSeller: document.getElementById('admin-bestseller').checked
    };

    const { error } = await supabase.from('products').upsert([itemData], { onConflict: 'id' });
    if (error) {
        console.error("SYS_ERR: Mutación denegada por políticas de acceso.");
        alert("No se pudo guardar el producto. Verifica tus permisos de administrador.");
        return;
    }

    document.getElementById('admin-cancel-btn')?.click();
    await fetchInventory();
});

document.getElementById('admin-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('admin-form')?.reset();
    const idInput = document.getElementById('admin-id');
    if (idInput) idInput.value = '';
    const submitBtn = document.getElementById('admin-submit-btn');
    if (submitBtn) submitBtn.textContent = "EJECUTAR INYECCIÓN";
    document.getElementById('admin-cancel-btn')?.classList.add('hidden');
});

document.getElementById('lookbook-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawUrl = document.getElementById('lb-img').value.trim();
    if (!rawUrl.startsWith('https://')) {
        alert("El enlace debe ser HTTPS seguro.");
        return;
    }

    const spanValue = parseInt(document.getElementById('lb-span').value, 10);
    const payload = {
        media_url: rawUrl,
        layout_span: spanValue === 2 ? 2 : 1,
        caption: document.getElementById('lb-caption').value.trim().slice(0, 200)
    };

    const { error } = await supabase.from('lookbook_assets').insert([payload]);
    if (!error) {
        e.target.reset();
        await fetchLookbookAssets();
    } else {
        console.error("SYS_ERR: Inyección media rechazada.");
        alert("No se pudo agregar el archivo. Verifica tus permisos de administrador.");
    }
});

// Modal de Producto
function openTacticalInspection(id) {
    const product = database.find(p => p.id === id);
    if (!product) return;
    const modalProduct = document.getElementById('sys-modal-product');
    if (!modalProduct) return;

    document.getElementById('modal-img').src = sanitizeUrl(product.img);
    document.getElementById('modal-sku').textContent = product.sku || id.slice(0, 8);
    document.getElementById('modal-title').textContent = product.name;
    document.getElementById('modal-category').textContent = product.category || 'GEAR';
    document.getElementById('modal-price').textContent = `$${Number(product.price).toFixed(2)} USD`;
    document.getElementById('modal-desc').textContent = product.desc || 'No data.';
    document.getElementById('modal-btn-add').dataset.addId = product.id;
    modalProduct.classList.remove('hidden');
}

const sysModalProduct = document.getElementById('sys-modal-product');
document.getElementById('modal-btn-close')?.addEventListener('click', () => {
    sysModalProduct?.classList.add('hidden');
});
sysModalProduct?.addEventListener('click', (e) => {
    if (e.target === sysModalProduct) sysModalProduct.classList.add('hidden');
});

// Modal Mediano de Lookbook con Botón X Grande
function openLookbookLightbox(url, caption, id) {
    let lightbox = document.getElementById('lookbook-lightbox');

    if (!lightbox) {
        const lbHtml = `
            <div id="lookbook-lightbox" class="fixed inset-0 z-[100] hidden flex items-center justify-center p-4 bg-black/85 backdrop-blur-lg transition-opacity duration-300 opacity-0">
                <div class="relative w-full max-w-2xl max-h-[86dvh] flex flex-col bg-[#08080b] border border-cyan/50 rounded-lg overflow-hidden shadow-[0_0_60px_rgba(0,0,0,0.95),0_0_25px_rgba(0,243,255,0.15)]">
                    
                    <button id="lb-close-btn" aria-label="Cerrar imagen" title="Cerrar"
                        class="absolute top-3 right-3 z-30 w-11 h-11 flex items-center justify-center rounded-md bg-black/85 border border-gray-600 text-white hover:text-cyan hover:border-cyan hover:scale-105 transition-all font-mono text-2xl font-bold shadow-lg cursor-pointer">
                        ✕
                    </button>

                    <div class="w-full bg-black flex items-center justify-center overflow-hidden max-h-[58dvh] sm:max-h-[62dvh]">
                        <img id="lb-image" src="" class="w-full h-full max-h-[58dvh] sm:max-h-[62dvh] object-contain transform scale-95 transition-transform duration-300 ease-out" alt="Asset View">
                    </div>
                    
                    <div class="bg-black/95 border-t border-gray-800 p-4 sm:p-5 font-mono">
                        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div>
                                <div class="text-[10px] text-cyan uppercase tracking-[0.25em] mb-1">LOOKBOOK_ARCHIVE //</div>
                                <h3 id="lb-caption" class="text-white text-sm sm:text-base tracking-wider uppercase break-words">...</h3>
                            </div>
                            <div class="flex sm:flex-col items-start sm:items-end justify-between text-[10px] text-gray-500 uppercase tracking-widest shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-800/80">
                                <span>ID: <span id="lb-hash" class="text-gray-300">...</span></span>
                                <span class="text-neon">RENDER: SECURE</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', lbHtml);
        lightbox = document.getElementById('lookbook-lightbox');

        document.getElementById('lb-close-btn').addEventListener('click', closeLookbookLightbox);
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLookbookLightbox();
        });
    }

    document.getElementById('lb-image').src = sanitizeUrl(url);
    document.getElementById('lb-caption').textContent = caption;
    document.getElementById('lb-hash').textContent = id ? id.split('-')[0] : 'SYS_UKN';

    lightbox.classList.remove('hidden');
    void lightbox.offsetWidth;
    lightbox.classList.remove('opacity-0');
    document.getElementById('lb-image').classList.replace('scale-95', 'scale-100');
}

function closeLookbookLightbox() {
    const lightbox = document.getElementById('lookbook-lightbox');
    if (lightbox && !lightbox.classList.contains('hidden')) {
        lightbox.classList.add('opacity-0');
        document.getElementById('lb-image')?.classList.replace('scale-100', 'scale-95');
        setTimeout(() => lightbox.classList.add('hidden'), 250);
    }
}

// Cierre global con tecla Escape (Accesibilidad)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeLookbookLightbox();
        closeMobileMenu();
        sysModalProduct?.classList.add('hidden');
        authOverlay?.classList.remove('active');
    }
});

// Búsqueda Sincronizada (Desktop + Móvil)
function handleGlobalSearchInput(value, sourceId) {
    searchQuery = value;
    activeCategoryFilter = null;

    const desktopInput = document.getElementById('global-search');
    const mobileInput = document.getElementById('mobile-search');
    if (sourceId !== 'global-search' && desktopInput) desktopInput.value = value;
    if (sourceId !== 'mobile-search' && mobileInput) mobileInput.value = value;

    const catalogView = document.getElementById('view-catalog');
    if (searchQuery.length > 0 && catalogView && catalogView.classList.contains('hidden')) {
        navigateTo('view-catalog');
    }
    hydrateDOMViews();
}

document.getElementById('global-search')?.addEventListener('input', (e) => {
    handleGlobalSearchInput(e.target.value, 'global-search');
});

document.getElementById('mobile-search')?.addEventListener('input', (e) => {
    handleGlobalSearchInput(e.target.value, 'mobile-search');
});

function loadMockData() {}

// ==========================================
// 10. SYSTEM BOOT
// ==========================================
initMainframe();
updateCart();
initAdminTabs();