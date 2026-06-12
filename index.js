window.showToast = function(message) {
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toast-message');
    toastMessage.textContent = message;
    toast.classList.add('show');
    setTimeout(() => { toast.classList.remove('show'); }, 2500);
}

function updateCartCountFromStorage() {
    try {
        const savedCart = localStorage.getItem('adega_cart');
        if (savedCart) {
            const cart = JSON.parse(savedCart);
            const count = Object.values(cart).reduce((sum, item) => sum + item.quantity, 0);
            const countEl = document.getElementById('cart-count');
            if (countEl) countEl.textContent = count;
        }
    } catch (e) { /* ignore error */ }
}

const contactForm = document.getElementById('contact-form');
if (contactForm) {
    contactForm.addEventListener('submit', function(e) {
        e.preventDefault();
        showToast('Mensagem enviada! É gol de placa! 🏆');
        this.reset();
    });
}

const mobileMenu = document.getElementById('mobile-menu');
const mobileToggle = document.getElementById('mobile-toggle');
if (mobileToggle) {
    mobileToggle.addEventListener('click', () => {
        if (mobileMenu) mobileMenu.classList.add('open');
        document.body.style.overflow = 'hidden';
    });
}

const mobileClose = document.getElementById('mobile-close');
if (mobileClose) {
    mobileClose.addEventListener('click', () => {
        if (mobileMenu) mobileMenu.classList.remove('open');
        document.body.style.overflow = '';
    });
}

document.querySelectorAll('.mobile-link').forEach(link => {
    link.addEventListener('click', () => {
        if (mobileMenu) {
            mobileMenu.classList.remove('open');
            document.body.style.overflow = '';
        }
    });
});

// Atualiza o contador do carrinho ao carregar a home
updateCartCountFromStorage();
