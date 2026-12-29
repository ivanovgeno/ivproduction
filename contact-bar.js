(() => {
    'use strict';
    // Spodní lišta s rychlým kontaktem na mobilu. Schová se u formuláře, aby ho nepřekrývala.
    document.addEventListener('DOMContentLoaded', () => {
        const form = document.querySelector('form[action="/kontakt-handler.php"], .withdrawal-form');
        const bar = document.createElement('nav');
        bar.className = 'contact-bar';
        bar.setAttribute('aria-label', 'Rychlý kontakt');
        bar.innerHTML = `
            <a href="tel:+420773210194">Zavolat</a>
            <a href="https://wa.me/420773210194" target="_blank" rel="noopener">WhatsApp</a>
            <a href="${document.getElementById('poptavka') ? '#poptavka' : '/kontakt/#poptavka'}">Poptat</a>`;
        document.body.append(bar);
        document.body.classList.add('has-contact-bar');
        if (form && 'IntersectionObserver' in window) {
            new IntersectionObserver(([entry]) => bar.classList.toggle('is-hidden', entry.isIntersecting)).observe(form);
        }
    });
})();
