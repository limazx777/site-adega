import { db, collection, onSnapshot, query, orderBy, where } from './firebase-init.js';

let products = [];
let allProductsForCombo = []; // Fonte única de verdade para o sistema de combos
let categoriesData = [];
let unsubscribeProducts = null;

let itensDoCombo = []; // Lista temporária de itens do combo
let persistentComboSelections = {}; // Estado global: { productId: { checked: bool, qty: number } }
let currentFilter = 'all';
let searchTerm = '';
let visibleCount = 9;
const cart = {};

/**
 * Persistência de Dados (LocalStorage)
 */
function saveCart() {
    localStorage.setItem('adega_cart', JSON.stringify(cart));
}

function saveComboSelections() {
    localStorage.setItem('adega_combo_selections', JSON.stringify(persistentComboSelections));
}

function loadPersistedData() {
    try {
        const savedCart = localStorage.getItem('adega_cart');
        if (savedCart) Object.assign(cart, JSON.parse(savedCart));

        const savedCombo = localStorage.getItem('adega_combo_selections');
        if (savedCombo) Object.assign(persistentComboSelections, JSON.parse(savedCombo));
    } catch (e) {
        console.error("Erro ao carregar dados do LocalStorage:", e);
    }
}

function formatPrice(value) {
    const num = Number(value) || 0;
    return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

/**
 * Sistema de Monitoramento de Conexão
 */
const connAlert = document.getElementById('conn-alert');
function toggleConnAlert(isOffline) {
    if (!connAlert) return;
    if (isOffline) {
        connAlert.classList.remove('opacity-0', 'pointer-events-none');
        connAlert.classList.add('opacity-100');
    } else {
        connAlert.classList.add('opacity-0', 'pointer-events-none');
        connAlert.classList.remove('opacity-100');
    }
}

window.addEventListener('offline', () => toggleConnAlert(true));
window.addEventListener('online', () => toggleConnAlert(false));

/**
 * Escuta a coleção 'categorias' para criar os botões dinamicamente
 */
onSnapshot(collection(db, "categorias"), 
    (snapshot) => {
        // Mapeia os dados garantindo que pegamos o ID do documento e o nome
        categoriesData = snapshot.docs
            .map(doc => {
                const data = doc.data();
                console.log("Diagnóstico Categoria (Bruto):", doc.id, data);
                return { 
                    id: doc.id, 
                    nome: data.nome || data.name // Suporta ambos os mapeamentos
                };
            })
            .filter(cat => cat.nome); // Validação de segurança: remove categorias sem nome
            
        // Renderiza os botões de filtro assim que as categorias são carregadas
        renderFilters();
    }, 
    (error) => {
        console.error("Erro ao carregar categorias:", error);
        toggleConnAlert(true);
    }
);

/**
 * Inicializa ou atualiza o ouvinte de produtos com base no filtro
 */
function listenToProducts(categoryId = 'all') {
    // Para a escuta anterior antes de iniciar uma nova para evitar vazamento de memória e conflitos
    if (unsubscribeProducts) unsubscribeProducts();

    const grid = document.getElementById('products-grid');
    if (grid) {
        // Limpa a grid anterior e mostra o loader
        grid.innerHTML = '<div class="col-span-full py-16 text-center"><iconify-icon icon="lucide:loader-2" width="48" height="48" class="animate-spin text-gray-300 mx-auto mb-4"></iconify-icon><p class="text-gray-500 font-medium uppercase tracking-widest">Buscando no estoque...</p></div>';
    }

    let q;
    if (categoryId === 'all') {
        q = query(collection(db, "produtos"), orderBy("name", "asc"));
    } else {
        // Filtro dinâmico: busca onde o campo 'category' é igual ao ID da categoria selecionada
        // Nota: Removemos o orderBy aqui para garantir que a consulta funcione sem precisar criar índices manuais no console
        q = query(collection(db, "produtos"), where("category", "==", categoryId));
    }

    unsubscribeProducts = onSnapshot(q, (snapshot) => {
        // Limpa a grid antes de renderizar os novos resultados
        if (grid) grid.innerHTML = '';

        products = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data(),
            displayImage: doc.data().image || doc.data().img || 'default'
        }));
        
        console.log("Produtos recebidos do Firestore (Filtrados):", products);

        // Se estivermos na página de Montar Combo, renderizamos no container lateral
        if (document.getElementById('combo-page-products-list')) {
            renderComboOptionsInto('combo-page-products-list', products);
            updateComboTotalFor('combo-page-products-list', 'combo-page-total');
        }

        renderProducts();
        toggleConnAlert(false);
    }, (error) => {
        // Tratamento de erro robusto (ex: falta de índice)
        if (error.code === 'failed-precondition') {
            console.warn("⚠️ Firestore: Esta consulta exige um índice composto. Verifique o link no console para criá-lo.");
        }
        console.error("Erro ao carregar produtos:", error);
        toggleConnAlert(true);
        if (grid) {
            grid.innerHTML = `
                <div class="col-span-full py-16 text-center text-red-600 font-bold uppercase tracking-tight">
                    <iconify-icon icon="lucide:wifi-off" width="32" height="32" class="mx-auto mb-2"></iconify-icon>
                    Falha ao carregar o estoque.
                </div>`;
        }
    });
}

window.renderProducts = function() {
    const grid = document.getElementById('products-grid');
    if (!grid) return;

    let filtered = products;

    if (searchTerm) {
        const term = searchTerm.toLowerCase();
        filtered = filtered.filter(p => 
            (p.name || "").toLowerCase().includes(term) || 
            (p.origin || "").toLowerCase().includes(term)
        );
    }

    if (filtered.length === 0) {
        // Mensagem dinâmica: diferencia se é erro de busca ou categoria vazia
        const msg = searchTerm 
            ? `Não encontramos nada para "${searchTerm}".` 
            : "Nesta categoria ainda não temos itens disponíveis no estoque.";

        grid.innerHTML = `
            <div class="col-span-full py-20 text-center animate-fade-in">
                <iconify-icon icon="lucide:search-x" width="48" height="48" class="text-gray-300 mx-auto mb-4"></iconify-icon>
                <p class="text-xl font-heading font-bold text-br-blue uppercase tracking-tight">Copo Vazio!</p>
                <p class="text-gray-500 mt-2 font-medium">${msg}</p>
                ${searchTerm || currentFilter !== 'all' ? '<button onclick="window.filtrarProdutos(\'all\')" class="mt-6 text-sm font-bold text-br-blue hover:text-br-green transition-colors underline underline-offset-4 uppercase">Ver todo o estoque</button>' : ''}
            </div>
        `;
        const loadMoreBtn = document.getElementById('load-more-btn');
        if (loadMoreBtn) loadMoreBtn.style.display = 'none';
        return;
    }

    // Função auxiliar para validar imagem e evitar 404
    const getValidImage = (prod) => {
        if (prod.displayImage && (prod.displayImage.startsWith('data:image') || prod.displayImage.startsWith('http'))) {
            return prod.displayImage;
        }
        return `https://picsum.photos/seed/${prod.id}/600/450.jpg`;
    };

    const toShow = filtered.slice(0, visibleCount);

    grid.innerHTML = '';

    toShow.forEach(product => {
        // Busca o nome da categoria comparando com o nome salvo no produto (ex: "GIN")
        const categoryInfo = categoriesData.find(c => c.nome === product.category);
        const categoryLabel = categoryInfo ? categoryInfo.nome : (product.category || 'Geral');
        const categoryClass = 'bg-gray-100 text-gray-800'; // Estilo padrão para tags
        const imgSrc = getValidImage(product);

        const card = document.createElement('div');
        card.className = 'product-card bg-white border-2 border-gray-100 rounded-2xl overflow-hidden cursor-pointer';
        card.innerHTML = `
            <div class="aspect-[4/3] overflow-hidden relative">
                <img src="${imgSrc}" 
                     alt="${product.name}" 
                     class="w-full h-full object-cover hover:scale-110 transition-transform duration-300"
                     onerror="this.src='https://images.unsplash.com/photo-1514362545857-3bc16c4c7d1b?q=80&w=600&h=450&auto=format&fit=crop'">
                <div class="absolute top-3 left-3 ${categoryClass} text-[10px] font-heading font-bold px-3 py-1 rounded-full uppercase">${categoryLabel}</div>
            </div>
            <div class="p-5">
                <h3 class="font-heading text-xl font-bold text-br-blue uppercase tracking-tight mb-1">${product.name}</h3>
                <span class="text-sm text-gray-500 font-medium">${product.origin}</span>
                <p class="text-sm text-gray-600 mt-3">Escolha a quantidade e adicione ao carrinho.</p>
                <div class="mt-6 flex flex-wrap items-center gap-4">
                    <div class="flex items-center border border-gray-200 rounded-full overflow-hidden">
                        <button type="button" class="w-10 h-10 bg-gray-100 text-br-blue font-bold hover:bg-gray-200 transition-colors" onclick="changeQty(event, '${product.id}', -1)">-</button>
                        <input id="qty-${product.id}" type="text" value="1" readonly class="w-14 text-center text-sm font-bold text-br-blue bg-white" />
                        <button type="button" class="w-10 h-10 bg-gray-100 text-br-blue font-bold hover:bg-gray-200 transition-colors" onclick="changeQty(event, '${product.id}', 1)">+</button>
                    </div>
                    <span class="font-heading text-2xl font-bold text-br-green">${formatPrice(product.price)}</span>
                </div>
                <button type="button" class="mt-5 w-full inline-flex items-center justify-center gap-2 bg-br-blue text-white text-sm font-heading font-bold px-5 py-4 rounded-full hover:bg-br-green transition-colors" onclick="addToCart('${product.id}')">
                    <iconify-icon icon="lucide:shopping-cart" width="18" height="18"></iconify-icon>
                    Adicionar ao Carrinho
                </button>
            </div>
        `;
        // make clicking the card redirect to montar-combo with this product preselected
        card.setAttribute('data-product-id', product.id);
        card.addEventListener('click', (e) => {
            // if click came from a button inside card (like addToCart), ignore
            const path = e.composedPath ? e.composedPath() : (e.path || []);
            for (const el of path) {
                if (el && el.tagName && (el.tagName.toLowerCase() === 'button' || el.tagName.toLowerCase() === 'input')) return;
            }
            preselectAndGo(product.id);
        });
        grid.appendChild(card);
    });

    const loadMoreBtn = document.getElementById('load-more-btn');
    if (loadMoreBtn) loadMoreBtn.style.display = toShow.length >= filtered.length ? 'none' : 'inline-flex';
}

/**
 * Renderiza filtros dinamicamente baseados na coleção 'categorias'
 */
window.renderFilters = function() {
    const filterContainer = document.getElementById('categories-filter-container');
    if (!filterContainer) return;
    filterContainer.innerHTML = '';

    const btnAll = document.createElement('button');
    btnAll.className = `filter-btn ${currentFilter === 'all' ? 'active' : 'text-br-blue border-br-blue'} text-sm font-heading font-bold px-5 py-2 rounded-full border-2 hover:bg-br-yellow transition-all uppercase`;
    btnAll.textContent = 'Todos';
    btnAll.onclick = () => window.filtrarProdutos('all');
    filterContainer.appendChild(btnAll);

    categoriesData.forEach(cat => {
        // Validação de segurança: Só cria o botão se o nome existir e não estiver vazio
        if (cat.nome) {
            const btn = document.createElement('button');
            // Agora comparamos o currentFilter com o nome para manter o estado 'active' correto
            btn.className = `filter-btn ${currentFilter === cat.nome ? 'active' : 'text-br-blue border-br-blue'} text-sm font-heading font-bold px-5 py-2 rounded-full border-2 hover:bg-br-yellow transition-all uppercase`;
            btn.textContent = cat.nome;
            btn.onclick = () => window.filtrarProdutos(cat.nome); // Filtra pelo nome exato (Case Sensitive)
            filterContainer.appendChild(btn);
        }
    });
}

/**
 * Filtra os produtos com base na categoria selecionada e redesenha a grid.
 * @param {string} categoria - O ID da categoria ou 'all' para todos.
 */
window.filtrarProdutos = function(categoria) {
    currentFilter = categoria;
    visibleCount = 9;
    searchTerm = ''; // Limpa a busca ao trocar de categoria para evitar resultados vazios
    if (document.getElementById('search-input')) document.getElementById('search-input').value = '';
    renderFilters();
    listenToProducts(categoria);
};

const loadMoreBtn = document.getElementById('load-more-btn');
if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
        visibleCount += 6;
        renderProducts();
    });
}

// Lógica de Busca
const searchInput = document.getElementById('search-input');
const searchBtn = document.getElementById('search-btn');

if (searchInput && searchBtn) {
    const performSearch = () => {
        searchTerm = searchInput.value.trim();
        visibleCount = 9;
        renderProducts();
    };

    searchBtn.addEventListener('click', performSearch);
    searchInput.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') performSearch();
    });
}

window.clearSearch = function() {
    const input = document.getElementById('search-input');
    if (input) input.value = '';
    searchTerm = '';
    visibleCount = 9;
    renderProducts();
}

window.changeQty = function(event, productId, delta) {
    event.stopPropagation();
    const input = document.getElementById(`qty-${productId}`);
    const current = Number(input.value) || 1;
    const next = Math.max(1, current + delta);
    input.value = next;
}

window.addToCart = function(productId) {
    const input = document.getElementById(`qty-${productId}`);
    const qty = Number(input.value) || 1;
    const item = products.find(p => p.id === productId);
    if (!cart[productId]) {
        cart[productId] = { ...item, quantity: qty };
    } else {
        cart[productId].quantity += qty;
    }
    saveCart();
    updateCartUI();
    showToast(`${qty}x ${item.name} adicionado ao carrinho!`);
}

window.updateCartQuantity = function(productId, delta) {
    if (cart[productId]) {
        cart[productId].quantity += delta;
        if (cart[productId].quantity <= 0) {
            delete cart[productId];
        }
        saveCart();
        updateCartUI();
    }
}

window.removeFromCart = function(productId) {
    delete cart[productId];
    saveCart();
    updateCartUI();
}

window.updateCartUI = function() {
    const count = Object.values(cart).reduce((sum, item) => sum + item.quantity, 0);
    const total = Object.values(cart).reduce((sum, item) => sum + item.quantity * item.price, 0);
    const cartCountEl = document.getElementById('cart-count');
    if (cartCountEl) cartCountEl.textContent = count;

    const cartItems = document.getElementById('cart-items');
    if (count === 0) {
        cartItems.innerHTML = `
            <div class="flex flex-col items-center justify-center py-20 text-center">
                <div class="text-5xl mb-6 opacity-20 filter grayscale">🍻</div>
                <h3 class="font-heading font-bold text-br-blue text-lg uppercase mb-2 leading-tight">Copo Vazio!</h3>
                <p class="text-gray-500 text-sm font-medium mb-8 max-w-[240px] mx-auto">Navegue pelo nosso catálogo e adicione suas bebidas favoritas para o jogo.</p>
                <button type="button" onclick="window.closeCart()" class="bg-br-yellow text-br-blue px-8 py-4 rounded-full font-heading font-bold text-sm uppercase shadow-lg active:scale-95 transition-transform hover:bg-br-blue hover:text-white border-2 border-br-yellow">
                    Ver Catálogo de Bebidas
                </button>
            </div>
        `;
        // Busca consolidada para o total no rodapé
        const orderTotalEl = document.getElementById('order-total');
        if (orderTotalEl) orderTotalEl.textContent = formatPrice(0);
        return;
    }

    cartItems.innerHTML = Object.values(cart).map(item => {
        const itemId = typeof item.id === 'string' ? `'${item.id}'` : item.id;
        const imgPath = item.img ? `https://picsum.photos/seed/${item.img}/60/60.jpg` : "./img/kit.jfif";
        
        let subItemsHtml = '';
        if (item.items && Array.isArray(item.items)) {
            subItemsHtml = `<div class="mt-1">${item.items.map(i => `<div class="text-[10px] text-gray-500 font-medium">${i.qty}x ${i.name}</div>`).join('')}</div>`;
        }

        return `
            <div class="flex items-center gap-4 bg-white border-b border-gray-100 pb-4 last:border-0 last:pb-0">
                <img src="${imgPath}" alt="${item.name}" class="w-[60px] h-[60px] rounded-xl object-cover flex-shrink-0 border border-gray-100">
                <div class="flex-1 min-w-0">
                    <div class="flex justify-between items-start mb-1">
                        <div class="min-w-0">
                            <h4 class="font-heading font-bold text-br-blue truncate text-[clamp(0.85rem,2vw,1rem)] uppercase leading-tight">${item.name}</h4>
                            ${subItemsHtml}
                        </div>
                        <button type="button" class="text-gray-300 hover:text-red-500 transition-colors" onclick="removeFromCart(${itemId})">
                            <iconify-icon icon="lucide:trash-2" width="18" height="18"></iconify-icon>
                        </button>
                    </div>
                    <div class="flex justify-between items-center mt-2">
                        <span class="font-bold text-br-green text-sm">${formatPrice(item.price)}</span>
                        <div class="flex items-center border border-gray-200 rounded-lg bg-gray-50">
                            <button type="button" class="w-7 h-7 flex items-center justify-center text-br-blue font-bold hover:bg-gray-200 transition-colors text-xs" onclick="updateCartQuantity(${itemId}, -1)">-</button>
                            <span class="w-7 text-center text-[10px] font-bold text-br-blue">${item.quantity}</span>
                            <button type="button" class="w-7 h-7 flex items-center justify-center text-br-blue font-bold hover:bg-gray-200 transition-colors text-xs" onclick="updateCartQuantity(${itemId}, 1)">+</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    // Atualiza apenas o total consolidado no rodapé
    const orderTotalEl = document.getElementById('order-total');
    if (orderTotalEl) orderTotalEl.textContent = formatPrice(total);
}

function showToast(message) {
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toast-message');
    if (!toast || !toastMessage) return;
    toastMessage.textContent = message;
    toast.classList.add('show');
    setTimeout(() => { toast.classList.remove('show'); }, 2500);
}

/**
 * Sistema de Montagem de Combo Dinâmico
 */
window.carregarProdutosParaCombo = function() {
    const select = document.getElementById('selecao-produtos');

    // Usa onSnapshot para atualizar o select automaticamente se o estoque mudar
    onSnapshot(collection(db, "produtos"), (snapshot) => {
        allProductsForCombo = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        
        // Só popula o select se ele existir na página atual (Catálogo)
        if (select) {
            const valorAtual = select.value;
            select.innerHTML = '<option value="" disabled selected>Escolha um produto...</option>';
            
            snapshot.forEach((doc) => {
                const p = doc.data();
                const precoFormatado = Number(p.price || 0).toFixed(2).replace('.', ',');
                const option = document.createElement('option');
                option.value = doc.id;
                option.dataset.nome = p.name;
                option.dataset.preco = p.price;
                option.textContent = `${p.name} - R$ ${precoFormatado}`;
                select.appendChild(option);
            });

            if (valorAtual) select.value = valorAtual;
        }
        
        // Se estivermos na página de combo, atualiza o total global assim que os dados carregarem
        if (document.getElementById('combo-page-total')) {
            updateComboTotalFor('combo-page-products-list', 'combo-page-total');
        }
    });
};

window.adicionarItemAoCombo = function() {
    const select = document.getElementById('selecao-produtos');
    if (!select || !select.value) return;

    const option = select.options[select.selectedIndex];
    const novoItem = { id: select.value, nome: option.dataset.nome, preco: Number(option.dataset.preco) };
    
    itensDoCombo.push(novoItem);
    showToast(`${novoItem.nome} adicionado ao combo!`);
    console.log("Itens do Combo Atual:", itensDoCombo);
};

function setupCheckout() {
    const payment = document.getElementById('payment-method');
    const cashArea = document.getElementById('cash-area');
    const changeRow = document.getElementById('change-amount-row');
    if (!payment) return;

    if (cashArea) {
        payment.addEventListener('change', () => {
            if (payment.value === 'dinheiro') cashArea.classList.remove('hidden'); else cashArea.classList.add('hidden');
        });
    }

    Array.from(document.getElementsByName('needChange')).forEach(r => {
        r.addEventListener('change', () => {
            const yes = Array.from(document.getElementsByName('needChange')).find(x => x.checked && x.value === 'yes');
            if (changeRow) {
                if (yes) changeRow.classList.remove('hidden'); else changeRow.classList.add('hidden');
            }
        });
    });

    const checkoutForm = document.getElementById('checkout-form');
    if (checkoutForm) {
        checkoutForm.addEventListener('submit', function(e) {
            e.preventDefault();
            finalizeOrder();
        });
    }

}

function finalizeOrder() {
    if (Object.keys(cart).length === 0) {
        showToast('Seu carrinho está vazio');
        return;
    }
    // Proteção contra elementos nulos caso o checkout seja chamado em página sem o formulário
    const name = document.getElementById('cust-name')?.value.trim();
    const phone = document.getElementById('cust-phone')?.value.trim();
    const neighborhood = document.getElementById('addr-neighborhood')?.value.trim();
    const street = document.getElementById('addr-street')?.value.trim();
    const number = document.getElementById('addr-number')?.value.trim();
    const compEl = document.getElementById('addr-comp');
    const comp = compEl ? compEl.value.trim() : '';
    const payment = document.getElementById('payment-method')?.value;
    const needChange = Array.from(document.getElementsByName('needChange')).find(x => x.checked)?.value || 'no';
    const changeAmount = document.getElementById('change-amount') ? document.getElementById('change-amount').value : '';

    if (!name || !phone || !neighborhood || !street || !number) {
        showToast('Preencha nome, telefone e endereço (incluindo bairro)');
        return;
    }

    if (payment === 'dinheiro' && needChange === 'yes' && (!changeAmount || Number(changeAmount) <= 0)) {
        showToast('Informe o valor para troco');
        return;
    }

    const order = {
        customer: { name, phone, neighborhood, street, number, comp },
        payment: { method: payment, needChange: needChange === 'yes', changeAmount: changeAmount ? Number(changeAmount) : 0 },
        items: Object.values(cart).map(i => ({ id: i.id, name: i.name, qty: i.quantity, price: i.price })),
        total: Object.values(cart).reduce((s,i) => s + i.quantity * i.price, 0),
        createdAt: new Date().toISOString()
    };

    console.log('Order placed:', order);
    showToast('Pedido enviado! Em breve entraremos em contato.');
    for (const k of Object.keys(cart)) delete cart[k];
    saveCart();
    updateCartUI();
    closeCart();
    document.getElementById('checkout-form').reset();
}

// --- Combo builder logic ---
let comboDiscount = 0.10; // 10% discount on combos

window.openCombo = function() {
    const modal = document.getElementById('combo-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderComboOptions();
    updateComboTotal();
}

window.closeCombo = function() {
    const modal = document.getElementById('combo-modal');
    if (!modal) return;
    modal.classList.add('hidden');
}

function renderComboOptions() {
    const list = document.getElementById('combo-products-list');
    if (!list) return;
    
    // Usamos allProductsForCombo para que o usuário possa montar combos com itens 
    // de qualquer categoria, não apenas a que está filtrada na tela.
    list.innerHTML = allProductsForCombo.map(p => {
        const state = persistentComboSelections[p.id] || { checked: false, qty: 1 };
        const imgSrc = (p.image || p.img) ? (p.image || p.img) : `https://picsum.photos/seed/${p.id}/80/80.jpg`;
        return `
        <label class="flex items-center gap-3 p-3 border rounded-xl">
            <input type="checkbox" class="combo-check" data-id="${p.id}" ${state.checked ? 'checked' : ''}>
            <img src="${imgSrc}" class="w-16 h-16 object-cover rounded" />
            <div class="flex-1">
                <div class="font-heading font-bold text-br-blue">${p.name}</div>
                <div class="text-sm text-gray-500">${formatPrice(p.price)}</div>
            </div>
            <input type="number" min="1" value="${state.qty}" class="w-16 combo-qty border rounded px-2 py-1" data-id="${p.id}">
        </label>
    `}).join('');

    // Sincroniza o modal com o estado global persistente
    list.querySelectorAll('.combo-check, .combo-qty').forEach(el => {
        el.addEventListener('input', (e) => {
            const id = e.target.dataset.id;
            const row = list.querySelector(`.combo-check[data-id="${id}"]`);
            const qtyInput = list.querySelector(`.combo-qty[data-id="${id}"]`);
            
            if (row && qtyInput) {
                persistentComboSelections[id] = {
                    checked: row.checked,
                    qty: Number(qtyInput.value) || 1
                };
            saveComboSelections();
                updateComboTotal();
            }
        });
    });
}

/**
 * Atualiza o total do combo no modal, consultando o estado global
 */
function updateComboTotal() {
    updateComboTotalFor('combo-products-list', 'combo-total');
}

// Render combo options into an arbitrary container (page variant)
function renderComboOptionsInto(containerId, productsToRender = allProductsForCombo) {
    const list = document.getElementById(containerId);
    if (!list) return;
    list.innerHTML = productsToRender.map(p => {
        // Busca o estado atual do produto no nosso objeto global
        const state = persistentComboSelections[p.id] || { checked: false, qty: 1 };
        const imgSrc = (p.image || p.img) ? (p.image || p.img) : `https://picsum.photos/seed/${p.id}/80/80.jpg`;
        return `
        <label class="flex items-center gap-3 p-3 border rounded-xl">
            <input type="checkbox" class="combo-check" data-id="${p.id}" ${state.checked ? 'checked' : ''}>
            <img src="${imgSrc}" class="w-16 h-16 object-cover rounded" />
            <div class="flex-1">
                <div class="font-heading font-bold text-br-blue">${p.name}</div>
                <div class="text-sm text-gray-500">${formatPrice(p.price)}</div>
            </div>
            <input type="number" min="1" value="${state.qty}" class="w-16 combo-qty border rounded px-2 py-1" data-id="${p.id}">
        </label>
    `}).join('');

    // Adiciona ouvintes para sincronizar o HTML com o Estado Global
    list.querySelectorAll('.combo-check, .combo-qty').forEach(el => {
        // Usamos 'input' para capturar mudanças imediatas e garantir que o estado global seja atualizado
        el.addEventListener('input', (e) => {
            const id = e.target.dataset.id;
            const row = list.querySelector(`.combo-check[data-id="${id}"]`);
            const qtyInput = list.querySelector(`.combo-qty[data-id="${id}"]`);
            
            if (row && qtyInput) {
            persistentComboSelections[id] = {
                checked: row.checked,
                qty: Number(qtyInput.value) || 1
            };
            updateComboTotalFor(containerId, containerId === 'combo-page-products-list' ? 'combo-page-total' : 'combo-total');
            saveComboSelections();
            }
        });
    });
}

function updateComboTotalFor(containerId, totalId) {
    // Agora o cálculo usa exclusivamente o persistentComboSelections (Memória Global)
    // filtrando apenas o que está marcado como 'checked'
    const total = Object.keys(persistentComboSelections).reduce((acc, id) => {
        const selection = persistentComboSelections[id];
        if (selection.checked) {
            // Busca no estoque completo carregado pelo Snapshot global
            const p = allProductsForCombo.find(x => x.id === id);
            if (p) {
                const preco = parseFloat(p?.price?.toString().replace(',', '.') || 0);
                return acc + (preco * (selection.qty || 1));
            }
        }
        return acc;
    }, 0);

    const discounted = total > 0 ? total * (1 - comboDiscount) : 0;
    const totalEl = document.getElementById(totalId);
    if (totalEl) totalEl.textContent = formatPrice(discounted);
}

function preselectAndGo(productId) {
    const qtyInput = document.getElementById(`qty-${productId}`);
    const qty = Number(qtyInput?.value) || 1;
    const pre = [{ id: productId, qty }];
    try { sessionStorage.setItem('combo_preselect', JSON.stringify(pre)); } catch (e) {}
    window.location.href = 'montar-combo.html';
}

window.openComboPage = function() {
    const el = document.getElementById('montar-combo');
    if (!el) { openCombo(); return; }
    renderComboOptionsInto('combo-page-products-list');
    updateComboTotalFor('combo-page-products-list', 'combo-page-total');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-4', 'ring-br-yellow', 'ring-offset-4');
    setTimeout(() => el.classList.remove('ring-4', 'ring-br-yellow', 'ring-offset-4'), 1200);
}

document.addEventListener('DOMContentLoaded', () => {
    const addBtn = document.getElementById('add-combo-btn');
    if (addBtn) {
        addBtn.addEventListener('click', () => {
            const list = document.getElementById('combo-products-list');
            if (!list) return;
            const selections = [];

            // Construção do Combo baseada na sua sugestão de segurança
            Object.keys(persistentComboSelections).forEach(id => {
                const s = persistentComboSelections[id];
                if (!s.checked) return;

                const p = allProductsForCombo.find(x => x.id === id) || products.find(x => x.id === id);
                
                if (p) {
                    selections.push({ 
                        id: p.id, 
                        name: p?.name || "Produto sem nome", 
                        price: parseFloat(p?.price?.toString().replace(',', '.') || 0), 
                        qty: s.qty || 1 
                    });
                }
            }); // Fecha o forEach corretamente

            if (selections.length === 0) { showToast('Selecione pelo menos um produto para montar o combo'); return; }
            const base = selections.reduce((s, i) => s + i.price * i.qty, 0);
            const comboPrice = base * (1 - comboDiscount);
            const comboId = 'combo-' + Date.now();
            const qty = Number(document.getElementById('combo-qty')?.value) || 1;
            cart[comboId] = { id: comboId, name: `Combo personalizado (${selections.length})`, price: comboPrice, quantity: qty, items: selections };
            saveCart();
            updateCartUI();
            showToast('Combo adicionado ao carrinho!');
            closeCombo();
        });
    }

    // Initialize page combo area if present
    const pageList = document.getElementById('combo-page-products-list');
    if (pageList) {
        renderComboOptionsInto('combo-page-products-list');
        updateComboTotalFor('combo-page-products-list', 'combo-page-total');
        // apply any preselect from sessionStorage
        try {
            const raw = sessionStorage.getItem('combo_preselect');
            if (raw) {
                const pre = JSON.parse(raw);
                pre.forEach(p => {
                        persistentComboSelections[p.id] = { checked: true, qty: p.qty || 1 };
                });
                    renderComboOptionsInto('combo-page-products-list');
                updateComboTotalFor('combo-page-products-list', 'combo-page-total');
                sessionStorage.removeItem('combo_preselect');
            }
        } catch (e) { /* ignore */ }
        const pageAdd = document.getElementById('add-combo-page-btn');
        if (pageAdd) {
            pageAdd.addEventListener('click', () => {
                const list = document.getElementById('combo-page-products-list');
                if (!list) return;
                const selections = [];

                Object.keys(persistentComboSelections).forEach(id => {
                    const s = persistentComboSelections[id];
                    if (!s.checked) return;

                    const p = allProductsForCombo.find(x => x.id === id) || products.find(x => x.id === id);
                    
                    if (p) {
                        selections.push({ 
                            id: p.id, 
                            name: p?.name || "Produto sem nome", 
                            price: parseFloat(p?.price?.toString().replace(',', '.') || 0), 
                            qty: s.qty || 1 
                        });
                    }
                }); // Fecha o forEach corretamente

                if (selections.length === 0) { showToast('Selecione pelo menos um produto para montar o combo'); return; }
                const base = selections.reduce((s, i) => s + i.price * i.qty, 0);
                const comboPrice = base * (1 - comboDiscount);
                const comboId = 'combo-' + Date.now();
                const qty = Number(document.getElementById('combo-page-qty')?.value) || 1;
                cart[comboId] = { id: comboId, name: `Combo personalizado (${selections.length})`, price: comboPrice, quantity: qty, items: selections };
                saveCart();
                updateCartUI();
                showToast('Combo adicionado ao carrinho!');
                // Scroll to cart panel briefly
                openCart();
            });
        }
    }
});

window.openCart = function() {
    const cartPanel = document.getElementById('cart-panel');
    if (!cartPanel) return;
    cartPanel.classList.remove('hidden');
    cartPanel.classList.add('open');
    document.body.style.overflow = 'hidden';
    updateCartUI();
}
window.closeCart = function() {
    const cartPanel = document.getElementById('cart-panel');
    if (!cartPanel) return;
    cartPanel.classList.remove('open');
    cartPanel.classList.add('hidden');
    document.body.style.overflow = '';
}

const cartToggle = document.getElementById('cart-toggle');
if (cartToggle) cartToggle.addEventListener('click', openCart);

const cartClose = document.getElementById('cart-close');
if (cartClose) cartClose.addEventListener('click', closeCart);

document.addEventListener('keydown', (e) => { 
    const cartPanel = document.getElementById('cart-panel');
    if (e.key === 'Escape' && cartPanel && cartPanel.classList.contains('open')) closeCart(); 
});

const mobileToggle = document.getElementById('mobile-toggle');
const mobileMenu = document.getElementById('mobile-menu');

if (mobileToggle && mobileMenu) {
    mobileToggle.addEventListener('click', () => {
        mobileMenu.classList.add('open');
        document.body.style.overflow = 'hidden';
    });
}

const mobileClose = document.getElementById('mobile-close');
if (mobileClose && mobileMenu) {
    mobileClose.addEventListener('click', () => {
        mobileMenu.classList.remove('open');
        document.body.style.overflow = '';
    });
}

document.querySelectorAll('.mobile-link').forEach(link => {
    link.addEventListener('click', () => {
        if (mobileMenu) mobileMenu.classList.remove('open');
        document.body.style.overflow = '';
    });
});

// Inicialização via snapshots
loadPersistedData();
setupCheckout();
updateCartUI();
listenToProducts('all');
carregarProdutosParaCombo();
