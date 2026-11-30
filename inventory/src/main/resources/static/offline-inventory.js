'use strict';

(() => {
    const store = window.OfflineInventoryStore;
    const main = document.querySelector('#offline-inventory');
    const find = selector => main.querySelector(selector);
    const status = find('#offline-status');
    const notice = find('#offline-notice');
    const listing = find('#offline-list');
    const browser = find('#offline-browser');
    const search = find('#offline-search');
    const filters = find('#offline-view');
    const locations = find('#offline-location');
    const controls = find('#offline-controls');
    const syncButton = find('#offline-sync');
    const pauseButton = find('#offline-pause');
    const clearButton = find('#offline-clear');
    const rebuildButton = find('#offline-rebuild');
    const progress = find('progress');
    const details = find('dialog');
    const gallery = find('#offline-gallery');
    const PAGE_SIZE = 40;
    const labels = {KEEP: 'Megtartás', WAIT: 'Meghirdetésre vár', LISTED: 'Meghirdetve', SOLD: 'Elkelt'};
    const routes = {eladas: 'sale', koltoztetes: 'move', lomtar: 'trash'};
    const listUrls = [];
    const detailUrls = [];
    let page = 0;
    let renderVersion = 0;
    let connectionVersion = 0;
    let currentAccount = null;
    let active = null;
    let reachable = false;
    let run;
    filters.value = routes[location.pathname.slice(store.root.length).split('/')[1]] || 'items';

    const element = (tag, value, className) => {
        const node = document.createElement(tag);
        if (value != null) node.textContent = value;
        if (className) node.className = className;
        return node;
    };
    const release = urls => { for (const url of urls.splice(0)) URL.revokeObjectURL(url); };
    const errorStatus = (response, message) => Object.assign(new Error(message), {status: response.status});
    const setNotice = text => { notice.textContent = text; notice.hidden = !text; };
    const localTime = time => new Intl.DateTimeFormat('hu-HU', {dateStyle:'medium', timeStyle:'short'}).format(time);

    async function session(signal) {
        const response = await fetch(store.root + 'api/session', {
            cache: 'no-store', headers: {Accept: 'application/json'}, signal
        });
        if (!response.ok) throw errorStatus(response, 'Jelentkezz be az offline leltár frissítéséhez.');
        return (await response.json()).id;
    }

    async function refresh() {
        const version = ++connectionVersion;
        let saved = store.owner();
        let online = null;
        try {
            online = await session(AbortSignal.timeout(5000));
        } catch (error) {
            if (version !== connectionVersion) return;
            if (error.status === 401 || error.status === 403) {
                store.lock();
                saved = null;
                setNotice('A munkamenet lejárt. Jelentkezz be az elérés visszaállításához.');
            }
        }
        if (version !== connectionVersion) return;
        if (online && saved && online !== saved) {
            store.lock();
            saved = null;
        }
        reachable = !!online;
        currentAccount = online || saved;
        controls.hidden = !currentAccount;
        syncButton.disabled = !reachable || !!run;
        const local = saved ? await store.state() : null;
        if (version !== connectionVersion) return;
        active = local?.owner === saved ? local?.active ?? null : null;
        browser.hidden = !active;
        rebuildButton.hidden = !active || !reachable;
        clearButton.hidden = !local && !active;
        if (!active) {
            ++renderVersion;
            release(listUrls);
            listing.replaceChildren();
            details.close();
            status.textContent = 'Nincs használható offline másolat ezen az eszközön.';
        } else {
            const missing = await store.missingThumbnails(currentAccount, active.generation);
            if (version !== connectionVersion) return;
            status.textContent = missing
                ? missing + ' előnézet hiányzik a helyi leltárból. Indíts teljes újraletöltést.'
                : 'A teljes offline leltár elérhető. Utolsó sikeres frissítés: ' + localTime(active.time);
            fillLocations();
            await render();
        }
        if (!run && local?.job && notice.hidden) setNotice('Van megkezdett frissítés. Kapcsolat esetén folytatható.');
        if (navigator.storage?.estimate) {
            try {
                const {usage, quota} = await navigator.storage.estimate();
                find('#offline-storage').textContent = quota
                    ? 'Becsült böngészőtárhely: ' + Math.round((usage || 0) / 1048576) + ' / ' + Math.round(quota / 1048576) + ' MB.'
                    : '';
            } catch {}
        }
    }

    function fillLocations() {
        const selected = locations.value;
        locations.replaceChildren(new Option('Minden helyszín', ''),
            ...active.places.map(place => new Option(place.name, place.id)));
        if (active.places.some(place => place.id === selected)) locations.value = selected;
    }

    function image(blob, alternative, urls) {
        const file = URL.createObjectURL(blob);
        urls.push(file);
        const img = element('img');
        img.src = file;
        img.alt = alternative;
        return img;
    }

    async function render() {
        const version = ++renderVersion;
        const cache = active;
        const account = currentAccount;
        const term = search.value.trim().toLocaleLowerCase('hu');
        const view = filters.value;
        const place = locations.value;
        const actionKinds = new Map(cache.actions.map(action => [action.id, action.kind]));
        const names = new Map(cache.places.map(location => [location.id, location.name]));
        const {rows, count} = await store.list(account, cache.generation, row => {
            if (row.trashed !== (view === 'trash') || (place && row.location_id !== place)) return false;
            if (view === 'move' && actionKinds.get(row.action_id) !== 'MOVE') return false;
            if (view === 'sale' && row.status === 'KEEP') return false;
            return !term || (row.name + ' ' + row.description).toLocaleLowerCase('hu').includes(term);
        }, page * PAGE_SIZE, PAGE_SIZE);
        if (version !== renderVersion || store.owner() !== account) return;
        const cards = await Promise.all(rows.map(async row => {
            const cover = row.photos.find(photo => photo.id === row.cover) || row.photos[0];
            const blob = cover && await store.thumbnail(account, cover.id);
            return {row, cover, blob};
        }));
        if (version !== renderVersion || store.owner() !== account) return;
        release(listUrls);
        listing.replaceChildren(...cards.map(({row, cover, blob}) => {
            const card = element('li');
            const button = element('button', null, 'offline-card');
            if (blob) button.append(image(blob, '', listUrls));
            else if (cover) button.append(element('span', 'Hiányzó előnézet', 'muted'));
            button.append(element('strong', row.name), element('span', names.get(row.location_id) || ''));
            button.addEventListener('click', () => show(row, account, names, cache.actions).catch(report));
            card.append(button);
            return card;
        }));
        if (cards.some(({cover, blob}) => cover && !blob)) {
            status.textContent = 'A helyi másolatból előnézet hiányzik. Frissítsd a teljes másolatot.';
        }
        find('#offline-count').textContent = count
            ? (page * PAGE_SIZE + 1) + '–' + (page * PAGE_SIZE + rows.length) + ' / ' + count + ' tárgy'
            : 'Nincs találat.';
        find('#offline-prev').disabled = page === 0;
        find('#offline-next').disabled = (page + 1) * PAGE_SIZE >= count;
    }

    async function show(row, account, names, actions) {
        const pictures = await Promise.all(row.photos.map(async photo => ({
            photo, blob: await store.thumbnail(account, photo.id)
        })));
        if (store.owner() !== account) return;
        release(detailUrls);
        find('#offline-detail-title').textContent = row.name;
        const fields = [
            ['Helyszín', names.get(row.location_id)], ['Állapot', labels[row.status]],
            ['Művelet', actions.find(action => action.id === row.action_id)?.name],
            ['Célhelyszín', names.get(row.destination_id)], ['Irányár', row.asking],
            ['Eladási ár', row.actual], ['Eladás dátuma', row.sold_date]
        ];
        find('#offline-detail-facts').replaceChildren(...fields
            .filter(([, value]) => value != null)
            .flatMap(([name, value]) => [element('dt', name), element('dd', value)]));
        find('#offline-detail-description').textContent = row.description;
        gallery.replaceChildren(...pictures.map(({photo, blob}) => {
            const figure = element('figure');
            const preview = blob ? image(blob, photo.filename, detailUrls) : null;
            if (preview) figure.append(preview);
            else {
                figure.append(element('p', 'Az előnézet hiányzik.'));
                status.textContent = 'A helyi másolatból előnézet hiányzik. Frissítsd a teljes másolatot.';
            }
            figure.append(element('figcaption', photo.filename));
            if (reachable) {
                const original = element('button', 'Teljes kép');
                original.type = 'button';
                original.onclick = async () => {
                    original.disabled = true;
                    try {
                        const login = await session(AbortSignal.timeout(5000));
                        if (login !== account || store.owner() !== account) throw new Error('A fiók megváltozott.');
                        const full = element('img');
                        full.alt = photo.filename;
                        full.src = store.root + 'api/photos/' + encodeURIComponent(photo.id) + '/original';
                        await full.decode();
                        if (store.owner() === account && details.open && figure.isConnected) {
                            if (preview) preview.replaceWith(full);
                            else figure.prepend(full);
                            original.remove();
                        }
                    } catch {
                        original.textContent = 'A teljes kép nem elérhető. Újrapróbálás';
                        original.disabled = false;
                    }
                };
                figure.append(original);
            }
            return figure;
        }));
        if (!details.open) details.showModal();
    }

    function report(error) {
        setNotice(error?.name === 'QuotaExceededError'
            ? 'Kevés a hely az eszközön. A korábbi teljes másolat megmaradt, ha volt ilyen.'
            : error?.message || 'A helyi leltár most nem érhető el.');
    }

    function showProgress(job) {
        progress.hidden = false;
        if (job.total > 0) {
            progress.max = job.total;
            progress.value = job.received;
        } else progress.removeAttribute('value');
        setNotice(job.base ? 'Változások letöltése…' : 'Offline másolat letöltése… ' + job.received
            + (job.total != null ? ' / ' + job.total : '') + ' tárgy ellenőrizve.');
    }

    async function thumbnail(account, id, token, signal) {
        if (await store.thumbnail(account, id)) return;
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const response = await fetch(store.root + 'api/photos/' + encodeURIComponent(id) + '/small', {
                    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), cache: 'no-store'
                });
                if (!response.ok) throw errorStatus(response, 'Nem sikerült letölteni egy előnézetet.');
                const blob = await response.blob();
                if (!blob.size || blob.type.split(';')[0] !== 'image/jpeg') throw new Error('Érvénytelen előnézet.');
                const signature = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
                if (signature[0] !== 255 || signature[1] !== 216 || signature[2] !== 255) {
                    throw new Error('Érvénytelen JPEG-előnézet.');
                }
                const url = URL.createObjectURL(blob);
                try {
                    const check = new Image();
                    check.src = url;
                    await check.decode();
                } finally { URL.revokeObjectURL(url); }
                await store.saveThumbnail(token, id, blob);
                return;
            } catch (error) {
                if (signal.aborted || attempt === 3 || (error.status && error.status < 500)
                    || error.name === 'QuotaExceededError') throw error;
                await new Promise(resolve => setTimeout(resolve, attempt * 350));
            }
        }
    }

    async function pageThumbnails(account, data, token, signal) {
        const ids = [...new Set(data.items.flatMap(row => row.photos.map(photo => photo.id)))];
        let next = 0;
        let missed = 0;
        let interrupted;
        await Promise.all(Array.from({length: Math.min(ids.length, 4)}, async () => {
            while (!signal.aborted && !interrupted && next < ids.length) {
                const id = ids[next++];
                try { await thumbnail(account, id, token, signal); }
                catch (error) {
                    if (signal.aborted || [401,403].includes(error.status) || error.name === 'QuotaExceededError') {
                        interrupted = error;
                    } else missed++;
                }
            }
        }));
        if (interrupted) throw interrupted;
        signal.throwIfAborted();
        if (missed) throw new Error(missed + ' előnézet hiányzik ezen az oldalon. A letöltés folytatható.');
    }

    async function download(account, token, signal, fresh) {
        let {job} = await store.start(account, token, fresh);
        while (!job.finished) {
            showProgress(job);
            const query = new URLSearchParams();
            if (job.pin) query.set('at', job.pin);
            if (job.after || job.base) query.set('after', job.after || job.base);
            const response = await fetch(store.root + 'api/offline/v1/' + (job.base ? 'changes' : 'snapshot')
                + '?' + query, {
                    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: 'no-store',
                    headers: {'X-Otthontar-User': account}
                });
            if (!response.ok) throw errorStatus(response, 'A leltár frissítése megszakadt.');
            const data = await response.json();
            if (data.format !== 1 || typeof data.cursor !== 'string') throw new Error('A leltár formátuma megváltozott.');
            await pageThumbnails(account, data, token, signal);
            job = await store.savePage(token, data, job.after);
        }
        signal.throwIfAborted();
        if (!job.base && job.received !== job.total) throw new Error('A leltár másolata hiányos.');
        if (account !== await session(AbortSignal.any([signal, AbortSignal.timeout(5000)]))) {
            store.lock();
            throw new Error('A bejelentkezett fiók megváltozott.');
        }
        const saved = await store.publish(token);
        await store.collect(account, saved.generation);
    }

    async function synchronize(rebuild = false) {
        if (run) return;
        run = new AbortController();
        const signal = run.signal;
        syncButton.disabled = true;
        pauseButton.hidden = false;
        clearButton.disabled = true;
        rebuildButton.disabled = true;
        try {
            if (!navigator.serviceWorker) throw new Error('Az offline használathoz megbízható HTTPS-elérés szükséges.');
            const registration = await navigator.serviceWorker.register(
                store.root + 'sw.js', {scope: store.root + 'leltar', updateViaCache:'none'});
            if (!registration.active) {
                await Promise.race([
                    navigator.serviceWorker.ready,
                    new Promise((_, reject) => AbortSignal.any([signal, AbortSignal.timeout(15000)])
                        .addEventListener('abort', () => reject(new Error('Az offline felület nem készült el időben.')), {once:true}))
                ]);
            }
            const account = await session(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
            try { await navigator.storage?.persist?.(); } catch {}
            const token = crypto.randomUUID();
            try { await download(account, token, signal, rebuild); }
            catch (error) {
                if (signal.aborted || ![409,410].includes(error.status)) throw error;
                await download(account, token, signal, true);
            }
            setNotice(registration.waiting ? 'Az offline felület frissítéséhez zárd be és nyisd újra az Otthontár lapjait.' : '');
        } catch (error) {
            if ([401,403].includes(error.status)) store.lock();
            if (signal.aborted) setNotice('A letöltés szünetel. A következő frissítés onnan folytatja, ahol megállt.');
            else report(error);
        } finally {
            run = null;
            progress.hidden = true;
            pauseButton.hidden = true;
            clearButton.disabled = false;
            rebuildButton.disabled = false;
            await refresh();
        }
    }

    function resetPage() { page = 0; if (active) render().catch(report); }
    syncButton.onclick = () => synchronize().catch(report);
    rebuildButton.onclick = () => synchronize(true).catch(report);
    pauseButton.onclick = () => run?.abort();
    clearButton.onclick = async () => {
        if (!confirm('Törlöd az offline leltárt erről az eszközről?')) return;
        await store.clear(currentAccount);
        setNotice('');
        await refresh();
    };
    search.oninput = resetPage;
    filters.onchange = resetPage;
    locations.onchange = resetPage;
    find('#offline-prev').onclick = () => { page--; render().catch(report); };
    find('#offline-next').onclick = () => { page++; render().catch(report); };
    details.addEventListener('close', () => { release(detailUrls); gallery.replaceChildren(); });
    function reload() { if (!run) refresh().catch(report); }
    window.addEventListener('online', reload);
    window.addEventListener('offline', reload);
    window.addEventListener('focus', reload);
    window.addEventListener('storage', event => {
        if (event.key === store.ownerKey) {
            details.close();
            ++renderVersion;
            release(listUrls);
            listing.replaceChildren();
            browser.hidden = true;
            run?.abort();
            reload();
        }
    });
    reload();
})();
