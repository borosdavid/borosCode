'use strict';

window.OfflineInventoryStore = (() => {
    const root = document.body.dataset.appRoot || '/';
    const ownerKey = 'otthontar-offline-owner:' + root;
    const stores = ['state', 'items', 'thumbnails'];
    const metadataVersion = 2;
    const leaseDuration = 120000;
    const request = query => new Promise((resolve, reject) => {
        query.onsuccess = () => resolve(query.result);
        query.onerror = () => reject(query.error);
    });
    let connection;

    function open() {
        if (!connection) {
            const query = indexedDB.open('otthontar-offline:' + root, 1);
            query.onupgradeneeded = () => {
                const database = query.result;
                database.createObjectStore('state');
                const items = database.createObjectStore('items', {keyPath: ['generation', 'id']});
                items.createIndex('generation', 'generation');
                items.createIndex('listOrder', ['generation', 'name', 'id']);
                database.createObjectStore('thumbnails');
            };
            connection = request(query).then(database => {
                database.onversionchange = () => { database.close(); connection = null; };
                return database;
            }).catch(error => { connection = null; throw error; });
        }
        return connection;
    }

    async function run(names, mode, callback) {
        const transaction = (await open()).transaction(names, mode);
        const tables = Object.fromEntries(names.map(name => [name, transaction.objectStore(name)]));
        const committed = new Promise((resolve, reject) => {
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error || new Error('A helyi mentés megszakadt.'));
        });
        const result = Promise.resolve().then(() => callback(tables)).catch(error => {
            try { transaction.abort(); } catch {}
            throw error;
        });
        return (await Promise.all([result, committed]))[0];
    }

    function walk(source, range, visit) {
        return new Promise((resolve, reject) => {
            const query = source.openCursor(range);
            query.onerror = () => reject(query.error);
            query.onsuccess = () => {
                const cursor = query.result;
                if (!cursor) { resolve(); return; }
                try {
                    if (visit(cursor) === false) resolve();
                    else cursor.continue();
                } catch (error) { reject(error); }
            };
        });
    }

    const owner = () => localStorage.getItem(ownerKey);
    const lock = () => localStorage.removeItem(ownerKey);
    const state = () => run(['state'], 'readonly', ({state}) => request(state.get('inventory')));

    async function withJob(token, names, callback) {
        return run(['state', ...names], 'readwrite', async tables => {
            const current = await request(tables.state.get('inventory'));
            if (current?.lease?.token !== token || owner() !== current.owner) {
                throw Object.assign(new Error('A frissítést egy másik lap kezeli.'), {busy: true});
            }
            current.lease.until = Date.now() + leaseDuration;
            tables.state.put(current, 'inventory');
            return callback(tables, current);
        });
    }

    async function start(account, token, fresh, coordinated) {
        localStorage.setItem(ownerKey, account);
        return run(stores, 'readwrite', async ({state, items, thumbnails}) => {
            if (owner() !== account) throw new Error('A bejelentkezett fiók megváltozott.');
            let current = await request(state.get('inventory'));
            if (current?.owner !== account) {
                items.clear();
                thumbnails.clear();
                current = {owner: account};
            }
            if (current.lease?.token !== token && current.lease?.until > Date.now()
                && !(coordinated && current.lease.coordinated)) {
                throw Object.assign(new Error('A frissítést egy másik lap kezeli.'), {busy: true});
            }
            current.lease = {token, until: Date.now() + leaseDuration, coordinated};
            const rebuild = fresh || current.active?.metadataVersion !== metadataVersion;
            if (current.job && (fresh || current.job.metadataVersion !== metadataVersion)) {
                await walk(items.index('generation'), current.job.generation, cursor => cursor.delete());
                delete current.job;
            }
            current.job ??= {
                generation: crypto.randomUUID(),
                base: rebuild ? null : current.active?.cursor ?? null,
                pin: null, after: null, received: 0, finished: false, metadataVersion
            };
            state.put(current, 'inventory');
            return current;
        });
    }

    function saveThumbnail(token, id, blob) {
        return withJob(token, ['thumbnails'], ({thumbnails}) => thumbnails.put(blob, id));
    }

    function thumbnail(account, id) {
        return run(['state', 'thumbnails'], 'readonly', async ({state, thumbnails}) => {
            const current = await request(state.get('inventory'));
            if (owner() !== account || current?.owner !== account) return undefined;
            return request(thumbnails.get(id));
        });
    }

    function savePage(token, page, requestedAfter) {
        return withJob(token, ['items'], ({state, items}, current) => {
            const job = current.job;
            if (job.after !== requestedAfter || (job.pin && job.pin !== page.cursor)) {
                throw new Error('A lapozás megszakadt. Indítsd újra a frissítést.');
            }
            for (const row of page.items) items.put({generation: job.generation, id: row.id, name: row.name.toLocaleLowerCase('hu'), row});
            for (const id of page.deleted) items.put({generation: job.generation, id, row: null});
            Object.assign(job, {
                pin: page.cursor, after: page.next, finished: !page.next,
                received: job.received + page.items.length, places: page.places, actions: page.actions,
                total: page.total
            });
            state.put(current, 'inventory');
            return job;
        });
    }

    function publish(token) {
        return withJob(token, ['items'], async ({state, items}, current) => {
            const job = current.job;
            if (!job.finished || (job.base && current.active?.cursor !== job.base)) {
                throw new Error('Az offline másolat még hiányos.');
            }
            const generation = job.base ? current.active.generation : job.generation;
            if (job.base) {
                await walk(items.index('generation'), job.generation, cursor => {
                    const {id, name, row} = cursor.value;
                    if (row) items.put({generation, id, name, row});
                    else items.delete([generation, id]);
                    cursor.delete();
                });
            } else if (current.active) {
                await walk(items.index('generation'), current.active.generation, cursor => cursor.delete());
            }
            current.active = {
                generation, cursor: job.pin, time: Date.now(), places: job.places,
                actions: job.actions, metadataVersion: job.metadataVersion
            };
            delete current.job;
            state.put(current, 'inventory');
            return current.active;
        });
    }

    function collect(account, generation) {
        return run(stores, 'readwrite', async ({state, items, thumbnails}) => {
            const current = await request(state.get('inventory'));
            if (owner() !== account || current?.owner !== account || current.job
                || current.active?.generation !== generation) return;
            const photos = new Set();
            await walk(items.index('generation'), generation, cursor => {
                for (const picture of cursor.value.row.photos) photos.add(picture.id);
            });
            await walk(thumbnails, null, cursor => {
                if (!photos.has(cursor.primaryKey)) cursor.delete();
            });
        });
    }

    function inventory(account, query) {
        return run(['state', 'items'], 'readonly', async ({state, items}) => {
            const current = await request(state.get('inventory'));
            if (owner() !== account || current?.owner !== account || !current.active) return null;
            const {generation, places, actions, time:lastUpdated} = current.active;
            if (query.id) {
                const entry = await request(items.get([generation, query.id]));
                return {places, actions, item: entry?.row, lastUpdated};
            }
            const rows = [];
            const names = new Map(places.map(place => [place.id, place.name]));
            const bounds = IDBKeyRange.bound([generation], [generation, []], false, true);
            await walk(items.index('listOrder'), bounds, cursor => {
                const {id, name, location_id, status, action_id, destination_id, cover, trashed} = cursor.value.row;
                if (trashed !== query.trash) return;
                rows.push({id, name, location_id, status, action_id, destination_id, cover, trashed,
                    place: names.get(location_id)});
            });
            return {places, actions, rows, lastUpdated};
        });
    }

    function missingThumbnails(account, generation) {
        return run(stores, 'readonly', async ({state, items, thumbnails}) => {
            const current = await request(state.get('inventory'));
            if (owner() !== account || current?.owner !== account || current.active?.generation !== generation) return 0;
            const keys = new Set(await request(thumbnails.getAllKeys()));
            let missing = 0;
            await walk(items.index('generation'), generation, cursor => {
                for (const photo of cursor.value.row.photos) if (!keys.has(photo.id)) missing++;
            });
            return missing;
        });
    }

    function release(token) {
        return run(['state'], 'readwrite', async ({state}) => {
            const current = await request(state.get('inventory'));
            if (current?.lease?.token !== token) return;
            delete current.lease;
            state.put(current, 'inventory');
        });
    }

    document.querySelector('#sign-in-form')?.addEventListener('submit', lock);
    return {root, ownerKey, owner, lock, state, start, saveThumbnail, thumbnail, savePage, publish,
        collect, inventory, missingThumbnails, release};
})();
