(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const list = $('inquiryList');
    if (!list) return;
    let offset = 0, total = 0, selected = '', listRequest = 0, detailRequest = 0;
    const labels = { accepted: 'Předáno k odeslání', failed: 'E-mail se nepodařilo předat', pending: 'Stav předání není potvrzen' };
    function element(tag, value, className) {
        const node = document.createElement(tag);
        node.textContent = value;
        if (className) node.className = className;
        return node;
    }
    const date = value => {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? 'Neznámé datum' : parsed.toLocaleString('cs-CZ');
    };
    async function api(query) {
        const response = await fetch('api/inquiries.php?' + new URLSearchParams(query), { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (response.status === 401) { location.href = 'login.php'; throw new Error('Přihlaste se znovu.'); }
        let data;
        try { data = await response.json(); } catch (_) { throw new Error('Server nevrátil platnou odpověď. Zkuste obnovit přehled.'); }
        if (!response.ok || !data.ok) throw new Error(data.error || 'Poptávky nelze načíst.');
        return data;
    }
    async function remove(item) {
        if (!confirm('Trvale smazat poptávku od ' + item.name + '? Tuto akci nelze vrátit. Kopie v e-mailové schránce zůstane.')) return;
        const target = $('inquiryDetail');
        try {
            const response = await fetch('api/inquiries.php', {
                method: 'POST',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': document.body.dataset.csrf },
                body: JSON.stringify({ action: 'delete', id: item.id })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.ok) throw new Error(data.error || 'Poptávku se nepodařilo smazat.');
            selected = '';
            if (offset > 0 && offset >= total - 1) offset -= 50;
            target.replaceChildren(element('p', 'Poptávka byla smazána.'));
            load();
        } catch (error) {
            alert(error.message);
        }
    }
    async function detail(id) {
        const request = ++detailRequest;
        selected = id;
        list.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.id === id)));
        const target = $('inquiryDetail');
        target.replaceChildren(element('p', 'Načítám poptávku…'));
        try {
            const { item } = await api({ id });
            if (request !== detailRequest) return;
            const reply = element('a', 'Odpovědět e-mailem', 'button');
            reply.href = item.email ? 'mailto:' + encodeURIComponent(item.email) + '?subject=' + encodeURIComponent('Re: ' + item.subject) : 'tel:' + String(item.phone || '').replace(/[^+\d]/g, '');
            if (!item.email) reply.textContent = 'Zavolat';
            const removeButton = element('button', 'Smazat poptávku', 'button');
            removeButton.type = 'button';
            removeButton.addEventListener('click', () => remove(item));
            target.replaceChildren(element('h3', item.subject), element('p', date(item.createdAt) + ' · ' + item.source), element('p', [item.name, item.email, item.phone].filter(Boolean).join(' · ')), element('p', labels[item.mailStatus] || labels.pending, 'inquiry-status ' + item.mailStatus), element('p', 'Stav potvrzuje pouze předání odesílacímu serveru. Doručení a složku ověřte ve své e-mailové schránce.'), reply, ' ', removeButton, element('pre', item.body), element('small', 'ID: ' + item.id));
            target.focus({ preventScroll: true });
        } catch (error) {
            if (request === detailRequest) target.replaceChildren(element('p', error.message));
        }
    }
    async function load() {
        const request = ++listRequest;
        $('inquiryState').textContent = 'Načítám poptávky…';
        list.setAttribute('aria-busy', 'true');
        try {
            const data = await api({ offset, search: $('inquirySearch').value.trim() });
            if (request !== listRequest) return;
            total = data.total;
            list.replaceChildren();
            for (const item of data.items) {
                const button = element('button', '', 'inquiry-item');
                button.type = 'button';
                button.dataset.id = item.id;
                button.setAttribute('aria-pressed', String(item.id === selected));
                button.append(element('strong', item.name), element('span', item.email || item.phone || ''), element('small', date(item.createdAt) + ' · ' + item.source), element('span', labels[item.mailStatus] || labels.pending, 'inquiry-status ' + item.mailStatus));
                button.addEventListener('click', () => detail(item.id));
                list.append(button);
            }
            $('inquiryState').textContent = total ? 'Celkem poptávek: ' + total : 'Zatím žádné poptávky. Evidence začíná nasazením této funkce.';
            $('inquiryPage').textContent = total ? `${offset + 1}–${offset + data.items.length} z ${total}` : '';
            $('inquiryPrevious').disabled = offset === 0;
            $('inquiryNext').disabled = offset + 50 >= total;
        } catch (error) {
            if (request === listRequest) $('inquiryState').textContent = error.message;
        } finally {
            if (request === listRequest) list.removeAttribute('aria-busy');
        }
    }
    document.querySelectorAll('[data-view="inquiries"], [data-go="inquiries"]').forEach(button => button.addEventListener('click', load));
    $('refreshInquiries').addEventListener('click', load);
    $('inquirySearchForm').addEventListener('submit', event => { event.preventDefault(); offset = 0; load(); });
    $('inquiryPrevious').addEventListener('click', () => { offset = Math.max(0, offset - 50); load(); });
    $('inquiryNext').addEventListener('click', () => { if (offset + 50 < total) { offset += 50; load(); } });
})();
