(() => {
    'use strict';

    // Opravy překlepů v názvech pozadí uložených v administraci.
    const corrections = {
        'bíle s květiny': 'bílé s květinami',
        'černé s bokeh': 'černé s bokehem',
        'černé s zlatými třpytky': 'černé se zlatými třpytkami',
        'černo barevné': 'černobarevné'
    };
    const correct = (text) => {
        const value = String(text || '').trim().replace(/\s+/g, ' ');
        const wrong = Object.keys(corrections).find((key) => value.toLocaleLowerCase('cs').startsWith(key));
        const fixed = wrong ? corrections[wrong] + value.slice(wrong.length) : value;
        return fixed.charAt(0).toLocaleUpperCase('cs') + fixed.slice(1);
    };

    function render(gallery, items) {
        if (!gallery || !Array.isArray(items) || !items.length) return;
        gallery.innerHTML = '';
        items.forEach((item) => {
            const figure = document.createElement('figure');
            if (item.fit === 'contain') figure.classList.add('budka-gallery-contain');
            const image = document.createElement('img');
            image.src = item.image;
            image.alt = correct(item.alt || item.title);
            image.loading = 'lazy';
            image.decoding = 'async';
            const caption = document.createElement('figcaption');
            caption.textContent = correct(item.title);
            figure.append(image, caption);
            gallery.append(figure);
        });
    }

    async function init() {
        try {
            const response = await fetch('/api/fotobudka-galleries.php', { headers: { Accept: 'application/json' }, cache: 'no-store' });
            const data = response.ok ? await response.json() : null;
            if (data?.ok) {
                render(document.querySelector('[data-gallery-kind="photos"] .budka-gallery'), data.galleries?.photos);
                render(document.querySelector('[data-gallery-kind="backgrounds"] .budka-gallery'), data.galleries?.backgrounds);
            }
        } catch (_) {
            // Statické fotografie v HTML zůstávají bezpečnou zálohou.
        }

        document.querySelectorAll('[data-photo-gallery]').forEach((shell) => {
            const gallery = shell.querySelector('.budka-gallery');
            if (!gallery) return;
            window.IVRollingSlider?.setup({
                root: shell,
                viewport: gallery,
                itemSelector: 'figure',
                previous: shell.querySelector('[data-gallery-prev]'),
                next: shell.querySelector('[data-gallery-next]'),
                speed: 27
            });
        });
    }

    document.addEventListener('DOMContentLoaded', init);
})();
