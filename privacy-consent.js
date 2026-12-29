(() => {
    'use strict';

    // Verze 3: samostatný souhlas pro každý účel a omezená platnost. Starší souhrnný souhlas se nepřebírá.
    const STORAGE_KEY = 'ivp_privacy_choice_v3';
    const LEGACY_KEY = 'ivp_privacy_choice_v2';
    const DAY = 24 * 60 * 60 * 1000;
    const CONSENT_DAYS = 365;
    const REFUSAL_DAYS = 180;
    const PURPOSES = ['external', 'analytics', 'marketing'];
    const NOTHING = { external: false, analytics: false, marketing: false };
    // Verze textu souhlasu s reklamou. Od verze 2 text uvádí i cílení reklamy na návštěvníky webu.
    const MARKETING_TERMS = 2;
    const WITHDRAWAL_PATH = '/odstoupeni-od-smlouvy/';
    // Návštěva této stránky může prozradit těhotenství, proto z ní reklamním službám nic neposíláme.
    const NO_ADS_PATHS = ['/tehotenska-a-newborn-videa/'];
    // Názvy, podle kterých se v Meta Ads tvoří publika zájemců o jednotlivé služby.
    const SERVICES = {
        '/svatby/': 'Svatby',
        '/plesy/': 'Maturitní plesy',
        '/reality/': 'Reality',
        '/ivbudka/': 'Fotobudky',
        '/ivbudka360/': 'Fotobudky',
        '/aftermovie-promo-hudebniklipy/': 'Firemní a promo video',
        '/reels/': 'Firemní a promo video',
        '/konference/': 'Firemní a promo video',
        '/podcast/': 'Firemní a promo video'
    };
    let memoryChoice = null;
    let integrationSettings = null;
    const loadedIntegrations = new Set();

    function validChoice(value) {
        if (!value || typeof value !== 'object' || !Number.isFinite(value.savedAt)) return null;
        const days = PURPOSES.some(purpose => value[purpose] === true) ? CONSENT_DAYS : REFUSAL_DAYS;
        const age = Date.now() - value.savedAt;
        if (age < 0 || age >= days * DAY) return null;
        // Dřívější souhlas s reklamou nezahrnoval cílení, proto se na něj zeptáme znovu.
        if (value.marketing === true && value.marketingTerms !== MARKETING_TERMS) return { ...value, marketing: false, undecided: true };
        return value;
    }

    function readChoice() {
        try {
            window.localStorage.removeItem(LEGACY_KEY);
            return validChoice(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null')) || validChoice(memoryChoice);
        } catch (_) {
            return validChoice(memoryChoice);
        }
    }

    function hasConsent(purpose) {
        return readChoice()?.[purpose] === true;
    }

    function currentPath() {
        return `${location.pathname.replace(/\/+$/, '')}/`;
    }

    function hasMarketingConsent() {
        return hasConsent('marketing') && !NO_ADS_PATHS.includes(currentPath());
    }

    function hasExternalConsent() {
        return hasConsent('external');
    }

    function clearTrackingCookies() {
        const pattern = /^(?:_ga|_gid|_gat|_gcl|_fb|_clck|_clsk|_hj|_tt|_pin|_li|_uet)/;
        const host = location.hostname.replace(/^www\./, '');
        document.cookie.split(';').map(item => item.split('=')[0].trim()).filter(name => pattern.test(name)).forEach((name) => {
            ['', `; domain=.${host}`, `; domain=${location.hostname}`].forEach((domain) => {
                document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
            });
        });
    }

    function applyChoice(choice, undecided = false) {
        const before = readChoice() || NOTHING;
        const next = { savedAt: Date.now() };
        PURPOSES.forEach((purpose) => { next[purpose] = choice[purpose] === true; });
        if (next.marketing) next.marketingTerms = MARKETING_TERMS;
        if (undecided) next.undecided = true;
        memoryChoice = next;
        if (!undecided) removeFirstVisitNotice();
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) { /* Storage can be unavailable. */ }

        if (next.external) activateEmbeds();
        else deactivateEmbeds();
        const withdrawn = ['analytics', 'marketing'].some(purpose => before[purpose] && !next[purpose]);
        if (withdrawn) deactivateIntegrations();
        else activateIntegrations();
        window.dispatchEvent(new CustomEvent('ivp:privacy-change', { detail: { external: next.external, analytics: next.analytics, marketing: next.marketing } }));
    }

    // Povolení videa nebo mapy není odpověď na otázku o měření, takže lišta zůstane nebo se ukáže příště.
    function allowExternalOnly() {
        const choice = readChoice();
        applyChoice({ ...(choice || NOTHING), external: true }, !choice || choice.undecided === true);
    }

    function activateEmbeds() {
        document.querySelectorAll('iframe[data-consent-src]').forEach((frame) => {
            const source = frame.dataset.consentSrc;
            if (source && !frame.getAttribute('src')) frame.src = source;
            frame.hidden = false;
            frame.closest('[data-consent-embed]')?.classList.add('is-consented');
        });
    }

    function loadScript(id, source) {
        if (loadedIntegrations.has(id)) return;
        loadedIntegrations.add(id);
        const script = document.createElement('script');
        script.id = `ivp-integration-${id}`;
        script.async = true;
        script.src = source;
        document.head.append(script);
    }

    function serviceDetails() {
        const service = SERVICES[currentPath()];
        return service ? { content_name: service, content_category: service } : {};
    }

    // Kliknutí na telefon, e-mail a chat. Odesílá se jen službám, které návštěvník povolil.
    function trackContact(method) {
        const providers = integrationSettings?.providers || {};
        if (hasConsent('analytics') && providers.ga4?.enabled && typeof window.gtag === 'function') window.gtag('event', 'contact_click', { method });
        if (hasMarketingConsent() && providers.metaPixel?.enabled && typeof window.fbq === 'function') window.fbq('track', 'Contact', serviceDetails());
    }

    function bindContactTracking() {
        document.addEventListener('click', (event) => {
            const href = event.target.closest?.('a[href]')?.getAttribute('href') || '';
            if (href.startsWith('tel:')) trackContact('telefon');
            else if (href.startsWith('mailto:')) trackContact('e-mail');
            else if (/^https:\/\/wa\.me\//.test(href)) trackContact('whatsapp');
            else if (/^https:\/\/m\.me\//.test(href)) trackContact('messenger');
        });
    }

    function fireLeadConversions() {
        if (!integrationSettings?.leadTracking || new URLSearchParams(location.search).get('status') !== 'sent') return;
        if (currentPath() === WITHDRAWAL_PATH) return;
        const marker = `ivp_lead_${location.pathname}_${location.search}`;
        try { if (sessionStorage.getItem(marker)) return; sessionStorage.setItem(marker, '1'); } catch (_) {}
        const providers = integrationSettings.providers || {};
        if (providers.ga4?.enabled && typeof window.gtag === 'function') window.gtag('event', 'generate_lead');
        if (providers.googleAds?.enabled && providers.googleAds.conversionLabel && typeof window.gtag === 'function') {
            window.gtag('event', 'conversion', { send_to: `${providers.googleAds.id}/${providers.googleAds.conversionLabel}` });
        }
        if (providers.metaPixel?.enabled && typeof window.fbq === 'function') window.fbq('track', 'Lead', serviceDetails());
        if (providers.tiktokPixel?.enabled && window.ttq?.track) window.ttq.track('SubmitForm');
        if (providers.pinterestTag?.enabled && typeof window.pintrk === 'function') window.pintrk('track', 'lead');
    }

    function activateIntegrations() {
        if (!integrationSettings) return;
        const analytics = hasConsent('analytics');
        const marketing = hasMarketingConsent();
        if (!analytics && !marketing) return;
        const providers = integrationSettings.providers || {};

        // Kontejner GTM může obsahovat měření i reklamu, proto vyžaduje oba souhlasy.
        if (analytics && marketing && providers.gtm?.enabled && providers.gtm.id && !loadedIntegrations.has('gtm')) {
            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
            loadScript('gtm', `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(providers.gtm.id)}`);
        }

        const googleIds = [analytics && providers.ga4, marketing && providers.googleAds].filter(item => item?.enabled && item.id).map(item => item.id);
        if (googleIds.length && !loadedIntegrations.has('google')) {
            window.dataLayer = window.dataLayer || [];
            window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
            window.gtag('js', new Date());
            window.gtag('consent', 'default', {
                analytics_storage: analytics ? 'granted' : 'denied',
                ad_storage: marketing ? 'granted' : 'denied',
                ad_user_data: marketing ? 'granted' : 'denied',
                ad_personalization: marketing ? 'granted' : 'denied'
            });
            googleIds.forEach(id => window.gtag('config', id));
            loadScript('google', `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleIds[0])}`);
        }

        if (marketing && providers.metaPixel?.enabled && providers.metaPixel.id && !loadedIntegrations.has('meta')) {
            const fbq = window.fbq = window.fbq || function () { fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments); };
            if (!fbq.queue) { fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = []; }
            window.fbq('consent', 'grant');
            // Bez automatického sběru: pixel by jinak ke každé návštěvě přikládal náš e-mail z patičky a četl formuláře.
            window.fbq('set', 'autoConfig', false, providers.metaPixel.id);
            window.fbq('init', providers.metaPixel.id);
            window.fbq('track', 'PageView');
            if (SERVICES[currentPath()]) window.fbq('track', 'ViewContent', serviceDetails());
            loadScript('meta', 'https://connect.facebook.net/en_US/fbevents.js');
        }

        if (analytics && providers.microsoftClarity?.enabled && providers.microsoftClarity.id && !loadedIntegrations.has('clarity')) {
            window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
            loadScript('clarity', `https://www.clarity.ms/tag/${encodeURIComponent(providers.microsoftClarity.id)}`);
        }

        if (marketing && providers.tiktokPixel?.enabled && providers.tiktokPixel.id && !loadedIntegrations.has('tiktok')) {
            const ttq = window.ttq = window.ttq || [];
            ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie'];
            ttq.setAndDefer = (target, method) => { target[method] = function () { target.push([method].concat([].slice.call(arguments))); }; };
            ttq.methods.forEach(method => ttq.setAndDefer(ttq, method));
            ttq.load = function (id) { ttq._i = ttq._i || {}; ttq._i[id] = []; ttq._i[id]._u = 'https://analytics.tiktok.com/i18n/pixel/events.js'; loadScript('tiktok', `${ttq._i[id]._u}?sdkid=${encodeURIComponent(id)}&lib=ttq`); };
            ttq.load(providers.tiktokPixel.id);
            ttq.page();
        }

        if (marketing && providers.linkedinInsight?.enabled && providers.linkedinInsight.id && !loadedIntegrations.has('linkedin')) {
            window._linkedin_partner_id = providers.linkedinInsight.id;
            window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
            window._linkedin_data_partner_ids.push(providers.linkedinInsight.id);
            loadScript('linkedin', 'https://snap.licdn.com/li.lms-analytics/insight.min.js');
        }

        if (marketing && providers.pinterestTag?.enabled && providers.pinterestTag.id && !loadedIntegrations.has('pinterest')) {
            const pintrk = window.pintrk = window.pintrk || function () { pintrk.queue.push(Array.prototype.slice.call(arguments)); };
            pintrk.queue = pintrk.queue || []; pintrk.version = '3.0';
            window.pintrk('load', providers.pinterestTag.id);
            window.pintrk('page');
            loadScript('pinterest', 'https://s.pinimg.com/ct/core.js');
        }

        if (marketing && providers.sklikRetargeting?.enabled && providers.sklikRetargeting.id && !loadedIntegrations.has('sklik')) {
            window.seznam_retargeting_id = Number(providers.sklikRetargeting.id);
            loadScript('sklik', 'https://c.seznam.cz/js/rc.js');
        }

        if (analytics && providers.hotjar?.enabled && providers.hotjar.id && !loadedIntegrations.has('hotjar')) {
            window.hj = window.hj || function () { (window.hj.q = window.hj.q || []).push(arguments); };
            window._hjSettings = { hjid: Number(providers.hotjar.id), hjsv: 6 };
            loadScript('hotjar', `https://static.hotjar.com/c/hotjar-${encodeURIComponent(providers.hotjar.id)}.js?sv=6`);
        }
        setTimeout(fireLeadConversions, 900);
    }

    function deactivateIntegrations() {
        if (typeof window.gtag === 'function') {
            window.gtag('consent', 'update', {
                analytics_storage: 'denied',
                ad_storage: 'denied',
                ad_user_data: 'denied',
                ad_personalization: 'denied'
            });
        }
        if (typeof window.fbq === 'function') window.fbq('consent', 'revoke');
        if (typeof window.ttq?.disableCookie === 'function') window.ttq.disableCookie();
        clearTrackingCookies();
        if (loadedIntegrations.size) window.setTimeout(() => window.location.reload(), 80);
    }

    async function loadIntegrationSettings() {
        try {
            const response = await fetch('/api/integrations.php', { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } });
            const data = response.ok ? await response.json() : null;
            if (!data?.ok) return;
            integrationSettings = data;
            activateIntegrations();
            showFirstVisitNotice();
        } catch (_) { /* Web zůstane plně funkční i bez měření. */ }
    }

    function deactivateEmbeds() {
        document.querySelectorAll('iframe[data-consent-src]').forEach((frame) => {
            frame.removeAttribute('src');
            frame.hidden = true;
            frame.closest('[data-consent-embed]')?.classList.remove('is-consented');
        });
    }

    function ensureEmbedPlaceholders() {
        document.querySelectorAll('iframe[data-consent-src]').forEach((frame) => {
            const container = frame.parentElement;
            if (!container) return;
            container.dataset.consentEmbed = '';
            if (container.querySelector(':scope > .privacy-embed-placeholder')) return;

            const service = frame.dataset.consentService || 'externí službu';
            const placeholder = document.createElement('div');
            placeholder.className = 'privacy-embed-placeholder';
            placeholder.innerHTML = `
                <p><strong>Externí obsah je vypnutý</strong></p>
                <p>Načtením služby ${service} může dojít k předání technických údajů jejímu poskytovateli.</p>
                <button type="button" class="privacy-button privacy-button--primary">Povolit a načíst</button>`;
            placeholder.querySelector('button').addEventListener('click', () => {
                allowExternalOnly();
                frame.focus();
            });
            container.prepend(placeholder);
        });
    }

    function ensurePrivacySettingsLinks() {
        document.querySelectorAll('.footer-legal, .family-footer nav, .article-footer__links').forEach((container) => {
            if (container.querySelector('[data-privacy-open]')) return;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'privacy-settings-link';
            button.dataset.privacyOpen = '';
            button.textContent = 'Nastavení soukromí';
            container.append(button);
        });
    }

    // Při první návštěvě se zeptáme jen tehdy, když je v administraci zapnuté nějaké měření nebo reklama.
    function showFirstVisitNotice() {
        const enabled = Object.values(integrationSettings?.providers || {}).some(item => item?.enabled && item.id);
        const choice = readChoice();
        if (!enabled || (choice && !choice.undecided) || document.querySelector('.privacy-notice, .privacy-banner.is-visible, .privacy-quick')) return;
        const notice = document.createElement('section');
        notice.className = 'privacy-notice';
        notice.setAttribute('aria-label', 'Souhlas s měřením a externím obsahem');
        notice.innerHTML = `
            <p>S vaším souhlasem měříme návštěvnost, zobrazujeme vám naši reklamu na jiných službách a načítáme videa a mapy. <a href="/ochrana-osobnich-udaju/#cookies">Podrobnosti</a></p>
            <div class="privacy-notice__actions">
                <button type="button" class="privacy-button" data-notice-refuse>Odmítnout</button>
                <button type="button" class="privacy-button" data-notice-settings>Nastavit</button>
                <button type="button" class="privacy-button" data-notice-allow>Povolit vše</button>
            </div>`;
        notice.querySelector('[data-notice-refuse]').addEventListener('click', () => applyChoice({ ...NOTHING, external: hasExternalConsent() }));
        notice.querySelector('[data-notice-allow]').addEventListener('click', () => applyChoice({ external: true, analytics: true, marketing: true }));
        notice.querySelector('[data-notice-settings]').addEventListener('click', () => window.IVPPrivacy.showSettings());
        document.body.append(notice);
        document.body.classList.add('has-privacy-notice');
    }

    function removeFirstVisitNotice() {
        document.querySelector('.privacy-notice')?.remove();
        document.body.classList.remove('has-privacy-notice');
    }

    // Rychlý souhlas u videa: povolí jen externí obsah, měření ani reklamu ne.
    function showQuickConsent(action) {
        document.querySelector('.privacy-quick')?.remove();
        const trigger = document.activeElement;
        const dialog = document.createElement('div');
        dialog.className = 'privacy-quick';
        dialog.innerHTML = `
            <div class="privacy-quick__box" role="dialog" aria-modal="true" aria-labelledby="privacy-quick-title" aria-describedby="privacy-quick-text">
                <h2 id="privacy-quick-title">Načíst obsah z jiné služby?</h2>
                <p id="privacy-quick-text">Videa přehráváme z YouTube, mapy z Google Maps a 3D prohlídky z Matterportu. Tyto služby mohou získat vaši IP adresu a uložit cookies. Povolíte je najednou, měření ani reklamu tím nezapnete.</p>
                <div class="privacy-quick__actions">
                    <button type="button" class="privacy-button privacy-button--primary" data-quick-allow>Povolit a přehrát</button>
                    <button type="button" class="privacy-button" data-quick-cancel>Teď ne</button>
                </div>
                <p><a href="/ochrana-osobnich-udaju/#cookies">Podrobnosti</a></p>
            </div>`;
        const focusable = () => [...dialog.querySelectorAll('button, a')];
        const close = () => { dialog.remove(); trigger?.focus?.(); };
        dialog.querySelector('[data-quick-allow]').addEventListener('click', () => {
            close();
            allowExternalOnly();
            if (typeof action === 'function') action();
        });
        dialog.querySelector('[data-quick-cancel]').addEventListener('click', close);
        dialog.addEventListener('click', (event) => { if (event.target === dialog) close(); });
        dialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') close();
            if (event.key !== 'Tab') return;
            const items = focusable();
            const edge = event.shiftKey ? items[0] : items[items.length - 1];
            if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? items[items.length - 1] : items[0]).focus(); }
        });
        document.body.append(dialog);
        dialog.querySelector('[data-quick-allow]').focus();
    }

    function createControls() {
        if (document.querySelector('[data-privacy-banner]')) return;

        const banner = document.createElement('section');
        banner.className = 'privacy-banner';
        banner.dataset.privacyBanner = '';
        banner.setAttribute('role', 'dialog');
        banner.setAttribute('aria-modal', 'true');
        banner.setAttribute('aria-labelledby', 'privacy-banner-title');
        banner.innerHTML = `
            <div class="privacy-banner__copy">
                <h2 id="privacy-banner-title">Nastavení soukromí</h2>
                <p>Bez vašeho souhlasu ukládáme jen vaši volbu soukromí. Vyberte, co dalšího povolíte. Volbu můžete kdykoli změnit v patičce webu.</p>
                <fieldset class="privacy-options">
                    <legend>Co povolit</legend>
                    <label><input type="checkbox" checked disabled><span><strong>Nezbytné</strong> – uložení vaší volby</span></label>
                    <label><input type="checkbox" data-privacy-purpose="external"><span><strong>Mapy, videa a 3D prohlídky</strong> – Google Maps, YouTube, Matterport</span></label>
                    <label><input type="checkbox" data-privacy-purpose="analytics"><span><strong>Měření návštěvnosti</strong> – jak lidé web používají</span></label>
                    <label><input type="checkbox" data-privacy-purpose="marketing"><span><strong>Reklama</strong> – měření reklam a jejich cílení na návštěvníky webu, například Meta Pixel</span></label>
                </fieldset>
                <a href="/ochrana-osobnich-udaju/#cookies">Podrobnosti o cookies a externích službách</a>
            </div>
            <div class="privacy-banner__actions">
                <button type="button" class="privacy-button" data-privacy-necessary>Pouze nezbytné</button>
                <button type="button" class="privacy-button" data-privacy-save>Uložit výběr</button>
                <button type="button" class="privacy-button" data-privacy-allow>Povolit vše</button>
            </div>`;

        const purposeInputs = [...banner.querySelectorAll('[data-privacy-purpose]')];

        function hideBanner() {
            banner.classList.remove('is-visible');
            banner.setAttribute('aria-hidden', 'true');
        }

        function showBanner() {
            const choice = readChoice() || NOTHING;
            purposeInputs.forEach((input) => { input.checked = choice[input.dataset.privacyPurpose] === true; });
            banner.classList.add('is-visible');
            banner.setAttribute('aria-hidden', 'false');
            banner.querySelector('[data-privacy-necessary]').focus();
        }

        function finish(choice) {
            hideBanner();
            applyChoice(choice);
        }

        banner.querySelector('[data-privacy-necessary]').addEventListener('click', () => finish(NOTHING));
        banner.querySelector('[data-privacy-allow]').addEventListener('click', () => finish({ external: true, analytics: true, marketing: true }));
        banner.querySelector('[data-privacy-save]').addEventListener('click', () => {
            finish(Object.fromEntries(purposeInputs.map(input => [input.dataset.privacyPurpose, input.checked])));
        });

        document.body.append(banner);

        window.IVPPrivacy = {
            hasExternalConsent,
            requestExternalConsent,
            showSettings: showBanner
        };

        if (hasExternalConsent()) activateEmbeds();
        else deactivateEmbeds();

        function requestExternalConsent(action) {
            if (hasExternalConsent()) {
                if (typeof action === 'function') action();
                return true;
            }
            showQuickConsent(action);
            return false;
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        ensureEmbedPlaceholders();
        ensurePrivacySettingsLinks();
        createControls();
        bindContactTracking();
        loadIntegrationSettings();
        document.querySelectorAll('[data-privacy-open]').forEach((control) => {
            control.addEventListener('click', () => window.IVPPrivacy?.showSettings());
        });
    });
})();
