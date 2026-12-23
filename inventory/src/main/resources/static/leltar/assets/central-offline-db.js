// The domain store uses the same queries and transactions in both login profiles.
const names = ['state', 'items', 'thumbnails', 'outbox'];
const catalogName = 'inventory-catalog-v1';
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', {fatal: true});
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const blobChunk = 8 * 1024 * 1024;
const keyPaths = {items: ['generation', 'id'], outbox: ['account', 'id']};
const indexes = {generation: ['generation'], listOrder: ['generation', 'name', 'id'], account: ['account']};
const indexKey = (row, fields) => fields.length === 1 ? row[fields[0]] : fields.map(field => row[field]);
const serialize = value => encode.encode(JSON.stringify(value)).buffer;
const idb = q => new Promise((resolve, reject) => {
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
});
const recordName = () => 'oth-' + crypto.randomUUID();
const keyString = key => JSON.stringify(key);
const matches = (range, key) => range == null || (key !== undefined &&
    (range instanceof IDBKeyRange ? range.includes(key) : indexedDB.cmp(range, key) === 0));

// Binary values are split off from JSON, so large outbox batches preserve byte-for-byte File/Blob data.
function pack(value) {
    const entries = [];
    function visit(node) {
        if (node instanceof Blob) {
            const parts = [];
            for (let offset = 0; offset < node.size; offset += blobChunk) {
                const name = recordName();
                entries.push({name, blob: node.slice(offset, offset + blobChunk)});
                parts.push(name);
            }
            return ['blob', node.type, node instanceof File ? [node.name, node.lastModified] : null, parts];
        }
        if (Array.isArray(node)) return ['array', node.map(visit)];
        if (node && typeof node === 'object') {
            if (![Object.prototype, null].includes(Object.getPrototypeOf(node))) throw new Error('Ismeretlen helyi adattípus.');
            return ['object', Object.entries(node).map(([k, v]) => [k, visit(v)])];
        }
        if (node === undefined) return ['undefined'];
        if (node === null || typeof node === 'string' || typeof node === 'boolean' || Number.isFinite(node)) return ['value', node];
        throw new Error('Ismeretlen helyi adattípus.');
    }
    const descriptor = visit(value);
    return {descriptor, entries};
}

async function unpack(node, read) {
    const [tag, value, file, parts] = node;
    if (tag === 'value') return value;
    if (tag === 'undefined') return undefined;
    if (tag === 'array') {
        const result = [];
        for (const item of value) result.push(await unpack(item, read));
        return result;
    }
    if (tag === 'object') {
        const result = [];
        for (const [key, item] of value) result.push([key, await unpack(item, read)]);
        return Object.fromEntries(result);
    }
    if (tag !== 'blob') throw new Error('Ismeretlen helyi adatformátum.');
    const buffers = [];
    for (const name of parts) buffers.push(await read(name));
    return file ? new File(buffers, file[0], {type:value, lastModified:file[1]}) : new Blob(buffers, {type:value});
}

async function readRecord(vault, name) {
    const record = await vault.read(name);
    if (!record) throw new Error('Hiányos titkosított helyi mentés.');
    return record.bytes;
}

async function getCatalog(vault) {
    const data = await vault.read(catalogName);
    return data ? {value: JSON.parse(decode.decode(data.bytes)), revision: data.revision} : {value:null, revision:undefined};
}

function empty(owner) {
    return {owner, complete:false, tables:Object.fromEntries(names.map(name => [name, {}]))};
}

// Upgrade the original DB without changing its records. Version-2 tabs must release their
// connections first. After the upgrade their version-2 opening cannot race the copy.
export async function assertLegacyOwner(root, owner) {
    const query = indexedDB.open('otthontar-offline:' + root);
    const db = await new Promise((ok, fail) => {
        let empty = false;
        query.onupgradeneeded = () => { empty = true; query.transaction.abort(); };
        query.onerror = () => empty ? ok(null) : fail(query.error);
        query.onsuccess = () => ok(query.result);
    });
    if (!db) return;
    try {
        if (!db.objectStoreNames.contains('state')) return;
        const state = await idb(db.transaction('state').objectStore('state').get('inventory'));
        if (state?.owner && state.owner !== owner) throw new Error('A korábbi offline leltár másik Otthontár-fiókhoz tartozik.');
    } finally { db.close(); }
}

async function legacySnapshot(root, owner) {
    const query = indexedDB.open('otthontar-offline:' + root, 3);
    const db = await new Promise((resolve, reject) => {
        let blocked = false;
        query.onblocked = () => { blocked = true; reject(new Error('Zárd be a régi Otthontár-lapokat, majd próbáld újra.')); };
        query.onerror = () => reject(query.error);
        query.onupgradeneeded = () => { if (blocked) query.transaction.abort(); };
        query.onsuccess = () => {
            if (blocked) query.result.close();
            else resolve(query.result);
        };
    });
    try {
        const existing = names.filter(name => db.objectStoreNames.contains(name));
        if (!existing.length) return [];
        const tx = db.transaction(existing);
        const inventory = existing.includes('state') ? idb(tx.objectStore('state').get('inventory')) : null;
        const queries = existing.map(name => {
            const table = tx.objectStore(name);
            if (name === 'outbox') return idb(table.index('account').getAll(owner)).then(rows =>
                rows.map(value => ({name, key:[owner, value.id], value})));
            return Promise.all([idb(table.getAllKeys()), idb(table.getAll())]).then(([keys, rows]) =>
                keys.map((key, index) => ({name, key, value:rows[index]})));
        });
        const [state, ...tables] = await Promise.all([inventory, ...queries]);
        if (state?.owner && state.owner !== owner) throw new Error('A korábbi offline leltár másik Otthontár-fiókhoz tartozik.');
        return tables.flat().filter(entry => entry.name === 'outbox' ||
            (state?.owner === owner && (entry.name !== 'state' || entry.key === 'inventory'))).map(entry => {
            if (entry.name === 'state') {
                delete entry.value.lease;
                delete entry.value.job;
            }
            return entry;
        }).filter(entry => entry.name !== 'items' || entry.value.generation === state?.active?.generation);
    } finally { db.close(); }
}

function info(name, value) {
    if (name === 'items') return {generation:value.generation, name:value.name, id:value.id};
    if (name === 'outbox') return {account:value.account};
    return {};
}

async function putRecord(name, table, id, key, value, changes, removeOld) {
    const {descriptor, entries} = pack(value);
    const record = recordName();
    const refs = entries.map(part => part.name);
    if (table[id]) removeOld(table[id]);
    for (const part of entries) changes.set(part.name, await part.blob.arrayBuffer());
    changes.set(record, serialize(descriptor));
    table[id] = {key, name:record, refs, fields:info(name, value)};
}

async function loadValue(vault, record) {
    if (!record) return undefined;
    const descriptor = JSON.parse(decode.decode(await readRecord(vault, record.name)));
    return unpack(descriptor, name => readRecord(vault, name));
}

async function commit(vault, value, revision, changes) {
    changes.set(catalogName, serialize(value));
    await vault.writeBatch(Array.from(changes, ([name, bytes]) => ({name, bytes})),
        {expected:new Map([[catalogName, revision]])});
}

async function verifyRecords(vault, changes) {
    for (const [name, expected] of changes) {
        if (name === catalogName) continue;
        const a = new Uint8Array(expected), b = new Uint8Array(await readRecord(vault, name));
        if (a.length !== b.length || a.some((byte, i) => byte !== b[i])) throw new Error('A helyi másolat ellenőrzése sikertelen.');
    }
}

export async function migrateInventory(vault, root, owner) {
    if (!uuid.test(owner)) throw new Error('Érvénytelen Otthontár-fiók.');
    let {value, revision} = await getCatalog(vault);
    if (value?.owner && value.owner !== owner) throw new Error('Az offline másolat másik fiókhoz tartozik.');
    if (value?.complete) return;
    const source = await legacySnapshot(root, owner);
    // Publish a complete catalog only after all mapped records can be read back. An interrupted
    // copy is retried against the sealed source, with no writes to the original records.
    value ??= empty(owner);
    let changes = new Map();
    async function flush() {
        if (!changes.size) return;
        await commit(vault, value, revision, changes);
        await verifyRecords(vault, changes);
        ({value, revision} = await getCatalog(vault));
        changes = new Map();
    }
    for (const {name, key, value:row} of source) {
        const table = value.tables[name];
        const entry = keyString(key);
        if (table[entry]) continue;
        const previous = changes.size;
        await putRecord(name, table, entry, key, row, changes, () => {});
        const stagedBytes = Array.from(changes.values()).reduce((size, value) => size + value.byteLength, 0);
        // CAS covers simultaneous migration attempts and stale browser tabs.
        if (stagedBytes >= 8 * 1024 * 1024 || previous >= 63) await flush();
    }
    await flush();
    // Re-read and compare the logical records, including blob contents, on every resumed copy.
    for (const {name, key, value:row} of source) {
        const current = await loadValue(vault, value.tables[name][keyString(key)]);
        if (!(await equal(current, row))) throw new Error('Az eredeti helyi mentés eltér a titkosított másolattól.');
    }
    value.complete = true;
    await commit(vault, value, revision, new Map());
}

async function equal(a, b) {
    if (a === b) return true;
    if (a instanceof Blob && b instanceof Blob) {
        if (a.size !== b.size || a.type !== b.type || a.name !== b.name || a.lastModified !== b.lastModified) return false;
        for (let offset = 0; offset < a.size; offset += blobChunk) {
            const x = new Uint8Array(await a.slice(offset, offset + blobChunk).arrayBuffer());
            const y = new Uint8Array(await b.slice(offset, offset + blobChunk).arrayBuffer());
            if (x.some((byte, i) => byte !== y[i])) return false;
        }
        return true;
    }
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    for (const key of keys) if (!Object.hasOwn(b, key) || !(await equal(a[key], b[key]))) return false;
    return true;
}

export async function inventoryOwner(vault) {
    const {value} = await getCatalog(vault);
    return value?.complete && uuid.test(value.owner) ? value.owner : null;
}

export async function inventoryTransaction(vault, owner, tables, mode, action) {
    const {value, revision} = await getCatalog(vault);
    if (!value?.complete || value.owner !== owner) throw new Error('A helyi leltár zárolva van.');
    const pending = new Map();
    const changes = new Map();
    const mark = (name, key, row) => {
        if (mode !== 'readwrite') throw new Error('Csak olvasható helyi tranzakció.');
        const id = keyString(key);
        pending.set(`${name}:${id}`, {name, key, id, row});
    };
    const views = Object.fromEntries(tables.map(name => {
        const table = value.tables[name];
        const get = async key => {
            const id = keyString(key), marker = `${name}:${id}`;
            return pending.has(marker) ? structuredClone(pending.get(marker).row) : loadValue(vault, table[id]);
        };
        const rows = (fields, range) => {
            const current = new Map(Object.entries(table));
            for (const change of pending.values()) if (change.name === name) {
                if (change.row === undefined) current.delete(change.id);
                else current.set(change.id, {key:change.key, fields:info(name, change.row)});
            }
            return Array.from(current.values(), row => ({primaryKey:row.key, key:fields ? indexKey(row.fields, fields) : row.key}))
                .filter(row => row.key !== undefined && (!Array.isArray(row.key) || row.key.every(part => part !== undefined)) && matches(range, row.key))
                .sort((a, b) => indexedDB.cmp(a.key, b.key) || indexedDB.cmp(a.primaryKey, b.primaryKey));
        };
        const view = fields => ({
            async scan(range, visit) {
                for (const {primaryKey} of rows(fields, range)) {
                    const value = await get(primaryKey);
                    if (visit({primaryKey, value, delete:() => mark(name, primaryKey, undefined)}) === false) break;
                }
            },
            async getAll(range) { return Promise.all(rows(fields, range).map(row => get(row.primaryKey))); }
        });
        return [name, {...view(), get, index:key => view(indexes[key]),
            getAllKeys:async () => rows().map(row => row.primaryKey),
            put:(row, key = indexKey(row, keyPaths[name])) => mark(name, key, structuredClone(row)),
            delete:key => mark(name, key, undefined),
            clear:() => rows().forEach(row => mark(name, row.primaryKey, undefined))}];
    }));
    const result = await action(views);
    if (!pending.size) {
        if ((await getCatalog(vault)).revision !== revision) throw new Error('A helyi leltár egy másik lapon megváltozott.');
        return result;
    }
    function remove(row) {
        if (!row) return;
        for (const name of [row.name, ...row.refs]) changes.set(name, undefined);
    }
    for (const {name, key, id, row} of pending.values()) {
        const table = value.tables[name];
        if (row === undefined) { remove(table[id]); delete table[id]; }
        else await putRecord(name, table, id, key, row, changes, remove);
    }
    await commit(vault, value, revision, changes);
    return result;
}
