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
                if (account) blob = OfflineOutbox.preview(id) || await store.thumbnail(account, id);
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
                if (!navigator.onLine) {
                    await store.resume().catch(() => null);
                    await onAvailability('offline');
                    return;
                }
                let account;
                try {
                    account = await AccountAuth.init({interactive:false, signal:AbortSignal.timeout(5000)});
                } catch (error) {
                    await onAvailability(unavailable(error) ? 'offline' : 'locked', error.status);
                    return;
                }
                try { await store.authorize(account.id); }
                catch (error) {
                    await onAvailability('online');
                    announce('Az offline másolat zárolva maradt. ' + error.message);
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
        document.addEventListener('otthontar-offline-locked', () => {
            running?.abort();
            onAvailability('locked');
        });
        window.addEventListener('storage', event => {
            if (event.key === store.ownerKey && event.oldValue && event.newValue !== event.oldValue) {
                running?.abort();
                onAvailability('locked');
            }
        });
        setInterval(probe, 12000);
        check();
    }

    return {enabled, read, watch, unavailable, localPreviews, releasePreviews,
        refreshSoon() { nextUpdate = 0; }};
})();

window.OfflineOutbox = (() => {
    const store = OfflineInventoryStore;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const encode = new TextEncoder();
    const wifiLimit = 100_000_000;
    const settled = entry => Boolean(entry?.receivedAt);
    const editable = entry => settled(entry) || !entry?.attempted || ['conflict', 'invalid'].includes(entry.state);
    const labels = {
        pending: 'Helyben mentve · feltöltésre vár', sending: 'Szinkronizálás alatt',
        conflict: 'Szinkronütközés', invalid: 'Javításra vár', error: 'Feltöltési hiba · helyben megmaradt',
        synced: 'Szinkronizálva'
    };
    let rows = new Map(), currentOwner, networkReady = false, dismissed = '', running;
    document.addEventListener('otthontar-offline-locked', () => {
        rows.clear();
        currentOwner = null;
        networkReady = false;
    });

    function account() {
        const owner = OfflineInventory.enabled && store.owner();
        if (!owner) throw new Error('A helyi mentéshez először jelentkezz be internetkapcsolattal.');
        return owner;
    }

    async function read() {
        const owner = OfflineInventory.enabled && store.owner();
        const entries = owner ? await store.pending(owner) : [];
        currentOwner = owner === store.owner() ? owner : null;
        rows = new Map(currentOwner ? entries.map(entry => [entry.id, entry]) : []);
        return [...rows.values()];
    }

    function get(id) {
        if (currentOwner && currentOwner === store.owner()) return rows.get(id);
    }

    function preview(photo) {
        if (!currentOwner || currentOwner !== store.owner()) return;
        for (const entry of rows.values()) {
            const found = entry.photos.find(picture => picture.key === photo);
            if (found) return found.preview;
        }
    }

    function merge(data, query, online) {
        if (!currentOwner || currentOwner !== store.owner()) return data;
        const changes = [...rows.values()].filter(entry => !online || !settled(entry));
        if (!data || !changes.length) return data;
        const places = new Map(data.places.map(place => [place.id, place]));
        const listing = data.rows && new Map(data.rows.map(row => [row.id, row]));
        for (const entry of changes) {
            if (entry.payload.place) places.set(entry.id, {id:entry.id, name:entry.payload.place.name});
            else if (query.id === entry.id) data.item = entry.row;
            else if (listing) {
                if (entry.row.trashed === query.trash) listing.set(entry.id, entry.row);
                else listing.delete(entry.id);
            }
        }
        data.places = [...places.values()].sort((a,b) => a.name.localeCompare(b.name, 'hu'));
        if (listing) data.rows = [...listing.values()].map(row => ({...row, place:places.get(row.location_id)?.name ?? row.place}))
            .sort((a,b) => (online ? Number(a.status === 'SOLD') - Number(b.status === 'SOLD') : 0)
                || a.name.localeCompare(b.name, 'hu'));
        return data;
    }

    async function edit(id, expected, build) {
        const owner = account();
        const result = await store.updatePending(owner, id, previous => {
            if (previous?.operation !== expected?.operation || !editable(previous)) {
                throw new Error('Ez a helyi adatlap időközben változott vagy feltöltésre vár. Nyisd meg újra.');
            }
            const entry = build(previous);
            if (!entry) return null;
            if (entry === previous) return previous;
            let device = localStorage.getItem('otthontar-device:' + store.root);
            if (!device) localStorage.setItem('otthontar-device:' + store.root, device = crypto.randomUUID());
            return {...entry, operation:crypto.randomUUID(), created:Date.now(), state:'pending',
                payload:{format:1, device, id, ...entry.payload}};
        });
        await read();
        dismissed = '';
        return result;
    }

    function storeItem(expected, draft, row, photos, order, removed, base, restoreOnSave = false) {
        return edit(draft.id, expected, previous => ({
            row, photos,
            base: settled(previous) ? base : previous?.state === 'conflict' ? base : previous?.base || base,
            payload:{version:draft.version, draft, photoOrder:order, removedPhotos:removed,
                uploads:photos.map(photo => photo.key), trashed:restoreOnSave ? false : settled(previous) ? null : previous?.payload.trashed}
        }));
    }

    function setTrash(row, value) {
        const expected = get(row.id);
        return edit(row.id, expected, previous => {
            if (settled(previous)) previous = null;
            const base = previous?.base || row;
            const trashed = base.trashed === value ? null : value;
            if (previous && !previous.payload.draft && trashed === null) return null;
            return {...previous, attempted:false, receivedAt:null, base, photos:previous?.photos || [],
                row:{...(previous?.row || row), trashed:value},
                payload:{...previous?.payload, version:base.version || 0, trashed}};
        });
    }

    function resolveTrash(entry, fresh) {
        return edit(entry.id, entry, previous => {
            const wanted = previous.payload.trashed;
            if (wanted === fresh.trashed) return null;
            return {base:fresh, row:{...fresh, trashed:wanted}, photos:[],
                payload:{version:fresh.version, trashed:wanted}};
        });
    }

    function storePlace(id, name, previousName, expected = get(id), rebase = false) {
        return edit(id, expected, previous => ({photos:[], payload:{version:0, place:{name,
            previousName:previous && !settled(previous) && !rebase
                ? previous.payload.place.previousName : previousName}}}));
    }

    async function discard(entry) {
        const owner = account();
        await store.updatePending(owner, entry.id, current => {
            if (current?.operation !== entry.operation || !editable(current)) {
                throw new Error('A mentés időközben megváltozott.');
            }
            return null;
        });
        await read();
    }

    const countable = entry => !settled(entry) && !['conflict', 'invalid'].includes(entry.state);
    const staged = photo => photo.stagedUntil > Date.now();
    const pendingBytes = entries => entries.reduce((sum, entry) => sum
        + encode.encode(JSON.stringify(entry.payload)).length
        + entry.photos.reduce((bytes, photo) => bytes + (staged(photo) ? 0 : photo.file.size + 1024), 0), 0);
    const photoBytes = entries => entries.flatMap(entry => entry.photos).reduce((sum, photo) => sum + photo.file.size, 0);

    async function permit(owner, entry, callback) {
        return store.updatePending(owner, entry.id, current => {
            if (current?.operation !== entry.operation || settled(current)) return current;
            return callback(current);
        });
    }

    async function send(owner, entry, signal, check, approvedPhotos) {
        let current = await permit(owner, entry, row => ({...row, state:'sending', attempted:true,
            attempts:(row.attempts || 0) + 1}));
        if (current?.operation !== entry.operation || settled(current)) return;
        const path = 'offline/v1/mutations/' + entry.operation;
        const post = () => {
            check();
            return AccountAuth.api(path, {method:'POST', signal:AbortSignal.any([signal, AbortSignal.timeout(60000)]),
                headers:{'Content-Type':'application/json'}, body:JSON.stringify(entry.payload)});
        };
        let receipt;
        try {
            try { receipt = await post(); }
            catch (error) {
                if (error.problem?.code !== 'PHOTO_UPLOAD_MISSING') throw error;
                const remaining = current.photos.filter(photo => !staged(photo));
                if (remaining.some(photo => !approvedPhotos.has(photo.key))) {
                    throw new Error('Az előfeltöltés lejárt. Hagyd jóvá a frissített csomagméretet.');
                }
                if (!remaining.length) {
                    await permit(owner, entry, row => ({...row, photos:row.photos.map(photo => ({...photo, stagedUntil:0}))}));
                    throw new Error('Az előfeltöltés lejárt. A következő jóváhagyás a fotók ismételt feltöltését is tartalmazza.');
                }
                for (const photo of remaining) {
                    check();
                    const body = new FormData();
                    body.append('file', photo.file, photo.filename);
                    await AccountAuth.api('items/uploads/' + photo.key, {method:'PUT', body,
                        signal:AbortSignal.any([signal, AbortSignal.timeout(120000)])});
                    await permit(owner, entry, row => ({...row, photos:row.photos.map(picture => picture.key === photo.key
                        ? {...picture, stagedUntil:Date.now() + 23 * 3600000} : picture)}));
                }
                receipt = await post();
            }
            const accepted = new Map((receipt?.item?.photos || []).map(photo => [photo.id, photo.originalBytes]));
            if (receipt?.format !== 1 || receipt.operation !== entry.operation
                || (entry.payload.place ? receipt.place : receipt.item)?.id !== entry.id
                || !entry.photos.every(photo => {
                    const id = receipt.photos?.[photo.key];
                    return uuid.test(id || '') && accepted.get(id) === photo.file.size;
                })) {
                throw new Error('A szerver nem adott ellenőrizhető mentési nyugtát.');
            }
            await permit(owner, entry, row => ({...row, state:'synced', receivedAt:Date.now(),
                row:receipt.item, payload:receipt.place ? {place:receipt.place} : {}, base:null,
                photos:row.photos.map(photo => ({key:receipt.photos[photo.key], preview:photo.preview}))}));
        } catch (error) {
            const code = error.problem?.code;
            const state = code === 'CALENDAR_LOCATION_APPROVAL' ? 'conflict'
                : code === 'PHOTO_UPLOAD_MISSING' ? 'error' : error.status === 409 ? 'conflict'
                    : [400,413,422].includes(error.status) ? 'invalid' : 'error';
            await permit(owner, entry, row => ({...row, state, detail:error.message,
                calendarProblem:code === 'CALENDAR_LOCATION_APPROVAL' ? error.problem : null,
                photos:code === 'PHOTO_UPLOAD_MISSING'
                    ? row.photos.map(photo => ({...photo, stagedUntil:0})) : row.photos}));
            throw error;
        }
    }

    async function approveCalendar(entry, approval) {
        return edit(entry.id, entry, () => ({...entry, attempted:false, calendarProblem:null,
            payload:{...entry.payload, calendarApproval:approval}}));
    }

    function signature(entries) { return entries.map(entry => entry.operation).sort().join(','); }

    async function offer({manual = false, wifi, onChange, onError} = {}) {
        const entries = (await read()).filter(countable);
        const batch = signature(entries);
        const dialog = document.querySelector('#sync-dialog');
        if (!networkReady || !entries.length || running || dialog.open || (!manual && dismissed === batch)) return;
        if (!manual && document.querySelector('dialog[open]')) return;
        const owner = account();
        dismissed = batch;
        const photos = entries.flatMap(entry => entry.photos).filter(photo => !staged(photo));
        const approvedPhotos = new Set(photos.map(photo => photo.key));
        const places = entries.filter(entry => entry.payload.place).length;
        const needsWifi = photoBytes(entries) > wifiLimit;
        dialog.querySelector('[data-summary]').textContent = `${entries.length - places} tárgy, ${places} helyszín, ${photos.length} fotó · becsült feltöltés ${formatBytes(pendingBytes(entries))}`;
        dialog.querySelector('[data-wifi]').hidden = !needsWifi;
        const accepted = await new Promise(resolve => {
            dialog.returnValue = '';
            dialog.addEventListener('close', () => resolve(dialog.returnValue === 'upload'), {once:true});
            dialog.showModal();
        });
        if (!accepted) return;
        const sync = async lock => {
            if (!lock || running || store.owner() !== owner) return;
            const controller = new AbortController();
            running = controller;
            let guard;
            try {
                if (needsWifi) guard = await OtthontarPhotos.wifiUpload(wifi, true);
                const signal = guard ? AbortSignal.any([controller.signal, guard.signal]) : controller.signal;
                const check = () => {
                    signal.throwIfAborted();
                    guard?.check();
                    if (store.owner() !== owner) throw new Error('Megváltozott a bejelentkezett fiók.');
                };
                const session = await AccountAuth.init({interactive:false, signal:AbortSignal.timeout(5000)});
                if (session.id !== owner) return;
                const approved = new Set(entries.map(entry => entry.operation));
                const queue = (await read()).filter(entry => approved.has(entry.operation) && countable(entry));
                queue.sort((a,b) => Number(Boolean(b.payload.place)) - Number(Boolean(a.payload.place)) || a.created - b.created);
                const deferred = new Set([...rows.values()].filter(entry => entry.payload.place
                    && !settled(entry) && !approved.has(entry.operation)).map(entry => entry.id));
                onChange?.();
                for (const entry of queue) {
                    const draft = entry.payload.draft;
                    if (draft && (deferred.has(draft.location) || deferred.has(draft.destination))) continue;
                    try { await send(owner, entry, signal, check, approvedPhotos); }
                    catch (error) {
                        if (entry.payload.place) deferred.add(entry.id);
                        onError?.(error);
                        if (!error.status || [401,403,408].includes(error.status) || error.status >= 500) break;
                    }
                }
            } catch (error) { onError?.(error); }
            finally {
                guard?.close();
                running = null;
                await read();
                onChange?.(true);
            }
        };
        if (navigator.locks?.request) await navigator.locks.request(store.root + 'offline-outbox:' + owner,
            {ifAvailable:true}, sync);
        else await sync(true);
    }

    function formatBytes(bytes) {
        const format = new Intl.NumberFormat('hu-HU', {maximumFractionDigits:2});
        if (bytes >= 1000000) return format.format(bytes / 1000000) + ' MB';
        return format.format(bytes / 1000) + ' kB';
    }

    const magic = 'OTTHONTAR-OFFLINE/1\n';
    async function exportFile() {
        const owner = account();
        const entries = (await read()).filter(entry => !settled(entry));
        const blobs = [];
        const packed = entries.map(({photos, ...entry}) => ({...entry, photos:photos.map(({file, preview, ...photo}) => {
            blobs.push(file, preview);
            return {...photo, bytes:file.size, previewBytes:preview.size};
        })}));
        const header = encode.encode(JSON.stringify({format:1, account:owner, entries:packed}));
        return new Blob([magic, String(header.byteLength), '\n', header, ...blobs], {type:'application/octet-stream'});
    }

    async function importFile(file) {
        const owner = account();
        const invalid = () => new Error('A helyi mentés hiányos, sérült vagy másik fiókhoz tartozik.');
        const prefix = await file.slice(0, 64).text();
        const length = prefix.slice(magic.length).match(/^([0-9]{1,8})\n/);
        if (!prefix.startsWith(magic) || !length) throw invalid();
        let offset = magic.length + length[0].length;
        const end = offset + Number(length[1]);
        if (end > file.size) throw invalid();
        const backup = JSON.parse(await file.slice(offset,end).text());
        if (backup.format !== 1 || backup.account !== owner || !Array.isArray(backup.entries)) throw invalid();
        offset = end;
        const ids = new Set();
        const operations = new Set();
        for (const entry of backup.entries) {
            const {payload, row, photos} = entry;
            if (!uuid.test(entry.id) || !uuid.test(entry.operation) || ids.has(entry.id) || operations.has(entry.operation)
                || entry.account !== owner || entry.receivedAt || payload?.id !== entry.id || payload.format !== 1
                || !uuid.test(payload.device) || !Array.isArray(photos) || !Number.isFinite(entry.created)
                || (payload.place ? typeof payload.place.name !== 'string' || photos.length > 0
                    : row?.id !== entry.id || !Array.isArray(row.photos)
                        || (payload.draft && payload.draft.id !== entry.id))) throw invalid();
            ids.add(entry.id);
            operations.add(entry.operation);
            if (JSON.stringify(photos.map(photo => photo.key)) !== JSON.stringify(payload.uploads || [])) throw invalid();
            for (const photo of photos) {
                if (!uuid.test(photo.key) || typeof photo.filename !== 'string'
                    || !Number.isSafeInteger(photo.bytes) || photo.bytes <= 0 || photo.bytes > 40 * 1024 * 1024
                    || !Number.isSafeInteger(photo.previewBytes) || photo.previewBytes <= 0
                    || photo.previewBytes > 1024 * 1024 || offset + photo.bytes + photo.previewBytes > file.size) throw invalid();
                photo.file = file.slice(offset, offset += photo.bytes, 'image/jpeg');
                photo.preview = file.slice(offset, offset += photo.previewBytes, 'image/jpeg');
                for (const blob of [photo.file, photo.preview]) {
                    const bytes = new Uint8Array(await blob.slice(0,3).arrayBuffer());
                    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw invalid();
                }
                photo.stagedUntil = 0;
            }
            if (entry.state === 'sending') entry.state = 'error';
        }
        if (offset !== file.size) throw invalid();
        const added = await store.restorePending(owner, backup.entries);
        await read();
        return added;
    }

    window.addEventListener('pagehide', () => running?.abort());
    window.addEventListener('offline', () => running?.abort());
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') running?.abort();
    });
    return {read, get, preview, merge, storeItem, setTrash, resolveTrash, storePlace, discard, editable, labels,
        approveCalendar, offer, exportFile, importFile, countable, isRunning:() => Boolean(running),
        connection(online) { if (!online && networkReady) dismissed = ''; networkReady = online; }};
})();
