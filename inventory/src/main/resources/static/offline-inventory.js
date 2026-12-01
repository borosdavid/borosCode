'use strict';

window.OfflineInventory = (() => {
    const store = window.OfflineInventoryStore;
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    const mobile = navigator.userAgentData?.mobile === true
        || /iPhone|iPad|Android/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const enabled = window.isSecureContext && standalone && mobile && Boolean(navigator.serviceWorker);
    const unavailable = error => !error?.status || error.status === 408 || error.status >= 500;
    const errorStatus = (response, message) => Object.assign(new Error(message), {status: response.status});
    const notice = document.querySelector('#offline-copy-status');
    const previewContainers = new WeakMap();
    let running, retryAt = 0, failures = 0, probing, nextUpdate = 0;

    function announce(text) {
        notice.textContent = text;
        notice.hidden = !text;
    }

    async function read(query) {
        const account = enabled && store.owner();
        if (!account) return null;
        return store.inventory(account, query);
    }

    function releasePreviews(host) {
        const entry = previewContainers.get(host);
        if (!entry) return;
        entry.observer?.disconnect();
        for (const url of entry.urls) URL.revokeObjectURL(url);
        previewContainers.delete(host);
    }

    function localPreviews(host, allowNetwork) {
        releasePreviews(host);
        const account = enabled && store.owner();
        if (!account && !allowNetwork) return;
        const entry = {urls: [], observer: null};
        previewContainers.set(host, entry);
        const display = async image => {
            const id = image.dataset.preview;
            let blob;
            try {
                if (account) blob = await store.thumbnail(account, id);
            } catch { /* The offline copy may be unavailable on this device. */ }
            if (!image.isConnected || previewContainers.get(host) !== entry) return;
            if (blob && store.owner() === account) {
                const src = URL.createObjectURL(blob);
                entry.urls.push(src);
                image.src = src;
            } else if (allowNetwork) {
                image.src = store.root + 'api/photos/' + encodeURIComponent(id) + '/small';
            }
        };
        const images = host.querySelectorAll('img[data-preview]:not([src])');
        if ('IntersectionObserver' in window) {
            entry.observer = new IntersectionObserver(records => {
                for (const record of records) {
                    if (!record.isIntersecting) continue;
                    entry.observer.unobserve(record.target);
                    display(record.target);
                }
            }, {rootMargin:'200px'});
            for (const image of images) entry.observer.observe(image);
        } else {
            for (const image of images) display(image);
        }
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

    async function download(account, token, signal, fresh, coordinated, onProgress) {
        signal.throwIfAborted();
        let {job} = await store.start(account, token, fresh, coordinated);
        while (!job.finished) {
            onProgress(job);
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
        if (account !== (await AccountAuth.init({interactive:false, signal:AbortSignal.any([signal, AbortSignal.timeout(5000)])})).id) {
            store.lock();
            throw new Error('A bejelentkezett fiók megváltozott.');
        }
        const saved = await store.publish(token);
        if (!job.base || job.base !== job.pin) await store.collect(account, saved.generation);
    }

    async function refresh(account, coordinated) {
        if (running) return;
        const controller = new AbortController();
        running = controller;
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]);
        const token = crypto.randomUUID();
        try {
            const local = await store.state();
            const active = local?.owner === account && local.active;
            const needsRepair = active && await store.missingThumbnails(account, active.generation);
            const progress = job => {
                if (!active && !job.base) announce(job.total > 0
                    ? `Az offline leltár előkészítése: ${job.received} / ${job.total} tárgy.`
                    : 'Az offline leltár előkészítése…');
            };
            if (!active) {
                try { await navigator.storage?.persist?.(); } catch {}
            }
            try { await download(account, token, signal, Boolean(needsRepair), coordinated, progress); }
            catch (error) {
                if (signal.aborted || ![409,410].includes(error.status)) throw error;
                await download(account, token, signal, true, coordinated, progress);
            }
            retryAt = 0;
            failures = 0;
            nextUpdate = Date.now() + 45000;
            announce('');
        } catch (error) {
            if ([401,403].includes(error.status)) store.lock();
            if (!error.busy && !controller.signal.aborted) {
                failures++;
                retryAt = Date.now() + Math.min(60000, 2000 * 2 ** Math.min(failures, 5));
                if (error.name === 'QuotaExceededError') {
                    let capacity = '';
                    try {
                        const {usage, quota} = await navigator.storage.estimate();
                        if (Number.isFinite(usage) && Number.isFinite(quota)) {
                            const free = Math.max(0, Math.round((quota - usage) / 1000000));
                            capacity = ` A böngésző szerint körülbelül ${free} MB hely maradt.`;
                        }
                    } catch { /* The browser may not report a capacity estimate. */ }
                    announce('Kevés a hely az offline leltárhoz. A korábbi teljes másolat megmaradt, ha volt ilyen.' + capacity);
                } else {
                    announce('Az offline másolat frissítése megszakadt. Az app automatikusan újrapróbálja.');
                }
            }
        } finally {
            try { await store.release(token); } catch { /* The lease also expires. */ }
            running = null;
        }
    }

    function scheduleRefresh(account) {
        if (navigator.locks?.request) {
            return navigator.locks.request(store.root + 'offline-inventory', {ifAvailable:true},
                lock => lock && refresh(account, true));
        }
        return refresh(account, false);
    }

    function watch(onAvailability) {
        if (!enabled) return;
        async function probe(force = false) {
            if (document.visibilityState === 'hidden' || probing) return;
            probing = true;
            try {
                if (!navigator.onLine) { await onAvailability('offline'); return; }
                let account;
                try {
                    account = await AccountAuth.init({interactive:false, signal:AbortSignal.timeout(5000)});
                } catch (error) {
                    await onAvailability(unavailable(error) ? 'offline' : 'locked', error.status);
                    return;
                }
                await onAvailability('online');
                if (Date.now() >= retryAt && (force || Date.now() >= nextUpdate)) {
                    scheduleRefresh(account.id).catch(() => announce('Az offline másolat később frissül.'));
                }
            } finally { probing = false; }
        }
        const check = () => probe(true);
        window.addEventListener('online', check);
        window.addEventListener('offline', () => { running?.abort(); check(); });
        window.addEventListener('focus', check);
        window.addEventListener('pagehide', () => running?.abort());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') running?.abort();
            else check();
        });
        document.addEventListener('otthontar-reauthenticated', check);
        window.addEventListener('storage', event => {
            if (event.key === store.ownerKey && event.oldValue && event.newValue !== event.oldValue) {
                running?.abort();
                onAvailability('locked');
            }
        });
        setInterval(probe, 12000);
        check();
    }

    return {enabled, read, watch, unavailable, localPreviews, releasePreviews};
})();
