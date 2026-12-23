import {OfflineVault} from './central-vault/index.js';
import {assertLegacyOwner, inventoryOwner, inventoryTransaction, migrateInventory} from './central-offline-db.js';

const issuer = 'https://auth.boroscode.com/realms/boroscode';
const root = document.body.dataset.appRoot || '/';
let storage, owner = null, authorization, generation = 0;
let writes = Promise.resolve();

function vault() {
    storage ??= OfflineVault.create({app:'otthontar', issuer}).then(instance => {
        instance.onLock(clear);
        return instance;
    }).catch(error => { storage = null; throw error; });
    return storage;
}

function clear() {
    const hadOwner = owner !== null;
    owner = null;
    if (hadOwner) document.dispatchEvent(new Event('otthontar-offline-locked'));
}

export {clear};
export const account = () => owner;

export async function lock() {
    generation++;
    clear();
    await (await vault()).lock();
}

function reserve(fn) {
    if (authorization) return authorization;
    const epoch = generation;
    authorization = fn(epoch).finally(() => { authorization = null; });
    return authorization;
}

export async function openOnline(expected) {
    if (owner && owner !== expected) await lock();
    if (owner === expected) return owner;
    await reserve(async epoch => {
        const instance = await vault();
        const sessionUrl = root + 'api/offline/v1/access';
        const keyUrl = root + 'api/offline/v1/key';
        async function unlockAndMigrate() {
            await assertLegacyOwner(root, expected);
            await instance.openOnline({sessionUrl, keyUrl, fetcher:async (url, options) => {
                const response = await fetch(url, {...options, signal:AbortSignal.timeout(8000),
                    headers:{...options.headers, 'X-Otthontar-User':expected, 'X-Otthontar-Request':'1'}});
                if (options.method === 'POST' && response.status === 403) {
                    throw Object.assign(new Error('Az offline másolathoz friss BorosCode-belépés szükséges.'),
                        {freshLogin:true});
                }
                return response;
            }});
            if (epoch !== generation) throw new Error('A helyi bejelentkezés megszakadt.');
            await migrateInventory(instance, root, expected);
        }
        if (navigator.locks?.request) await navigator.locks.request(root + 'offline-auth-migration', unlockAndMigrate);
        else await unlockAndMigrate();
        if (epoch !== generation || instance.locked) throw new Error('A helyi leltár zárolva van.');
        try { localStorage.removeItem('otthontar-offline-owner:' + root); } catch {}
        owner = expected;
    });
    if (owner !== expected) throw new Error('A helyi mentés másik fiókhoz tartozik.');
    return owner;
}

export async function resume() {
    if (navigator.onLine) return null;
    if (owner) return owner;
    return reserve(async epoch => {
        const instance = await vault();
        await instance.resumeOffline();
        const id = await inventoryOwner(instance);
        if (epoch === generation && !instance.locked && !navigator.onLine) owner = id;
        return owner;
    });
}

export async function run(tables, mode, action) {
    const expected = owner, epoch = generation;
    if (!expected) throw new Error('A helyi leltár zárolva van.');
    const operation = async () => {
        if (expected !== owner || epoch !== generation) throw new Error('A helyi leltár zárolva van.');
        return inventoryTransaction(await vault(), expected, tables, mode, action);
    };
    let result;
    if (navigator.locks?.request) {
        result = await navigator.locks.request(root + 'offline-vault-transaction',
            {mode:mode === 'readwrite' ? 'exclusive' : 'shared'}, operation);
    } else if (mode === 'readwrite') {
        const task = writes.then(operation);
        writes = task.catch(() => {});
        result = await task;
    } else result = await operation();
    if (expected !== owner || epoch !== generation) throw new Error('A helyi leltár zárolva van.');
    return result;
}
