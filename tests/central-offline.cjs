// Real Chromium IndexedDB and the pinned Auth Common modules. The HTTP service is a fixture.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const statics = path.resolve(__dirname, '../inventory/src/main/resources/static');
const common = path.resolve(process.env.AUTH_OFFLINE_SOURCE || path.join(__dirname, '../.auth-common-ci/auth-offline'));
const issuer = 'https://auth.boroscode.com/realms/boroscode';
const owner = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const now = Math.floor(Date.now() / 1000);
let user = owner, authTime = now, keys = 0, revoked = false;
const account = () => createHash('sha256').update(issuer + '\n' + user).digest('hex');
const prefix = '/otthontar/';
const fixtureKey = Buffer.alloc(32, 49).toString('base64');
const server = http.createServer(async (req, res) => {
    try {
        const route = new URL(req.url, 'http://localhost').pathname.slice(prefix.length);
        const json = (code, data) => {
            res.writeHead(code, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
            res.end(JSON.stringify(data));
        };
        if (route === 'legacy' || route === 'central') {
            res.writeHead(200, {'Content-Type':'text/html'});
            res.end(`<body data-app-root="${prefix}" data-auth-mode="${route}">
                <script src="${prefix}auth.js"></script>
                <script src="${prefix}leltar/assets/offline-store.js"></script></body>`);
            return;
        }
        if (route === 'api/offline/v1/access' || route === 'api/offline/v1/key') {
            if (revoked || req.headers['x-otthontar-user'] !== user) return json(403, {});
            if (route.endsWith('/access')) return json(200, {account:account(), authTime, csrfHeader:'X-CSRF-TOKEN', csrfToken:'test'});
            assert.equal(req.method, 'POST');
            assert.equal(req.headers['x-csrf-token'], 'test');
            assert.equal(req.headers['x-otthontar-request'], '1');
            let raw = '';
            for await (const chunk of req) raw += chunk;
            keys++;
            return json(200, {app:'otthontar', issuer, account:account(), device:JSON.parse(raw).device, key:fixtureKey});
        }
        if (route === 'auth.js' || /^leltar\/assets\/(?:central-offline(?:-db)?|offline-store)\.js$/.test(route) ||
            /^leltar\/assets\/central-vault\/(?:index|store|crypto)\.js$/.test(route)) {
            const base = route.includes('/central-vault/') ? path.join(common, path.basename(route)) : path.join(statics, route);
            res.writeHead(200, {'Content-Type':'text/javascript'});
            res.end(await fs.readFile(base));
            return;
        }
        res.writeHead(404).end();
    } catch (error) { res.destroy(error); }
});

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        const executablePath = process.env.BROWSER_PATH;
        browser = await chromium.launch({executablePath, channel:process.platform === 'win32' && !executablePath ? 'msedge' : undefined,
            headless:true, args:['--no-sandbox']});
        const context = await browser.newContext();
        const base = `http://127.0.0.1:${server.address().port}${prefix}`;
        const first = await context.newPage();
        await first.goto(base + 'legacy');
        await first.evaluate(async owner => {
            const s = OfflineInventoryStore;
            const token = 'fixture';
            await s.start(owner, token, true, false);
            await s.saveThumbnail(token, 'preview', new Blob(['jpeg'], {type:'image/jpeg'}));
            await s.savePage(token, {cursor:'fixture-1', items:[{id:'one', name:'Migrált lámpa', trashed:false,
                photos:[{id:'preview'}]}], deleted:[], next:null, actions:[], places:[], total:1}, null);
            await s.publish(token);
            await s.release(token);
            await s.updatePending(owner, 'draft', () => ({text:'unsent', photos:[{file:new File(['photo'], 'fixture.jpg',
                {type:'image/jpeg', lastModified:1}), preview:new Blob(['tiny'], {type:'image/jpeg'})}]}));
        }, owner);
        const second = await context.newPage();
        const open = page => page.evaluate(owner => OfflineInventoryStore.authorize(owner), owner);
        await Promise.all([first.goto(base + 'central'), second.goto(base + 'central')]);
        await Promise.all([open(first), open(second)]);
        assert.equal(keys, 1, 'Only one browser key is needed across tabs');
        assert.deepEqual(await first.evaluate(async owner => {
            const s = OfflineInventoryStore;
            const [entry] = await s.pending(owner);
            return [(await s.inventory(owner, {trash:false})).rows[0].name, await (await s.thumbnail(owner, 'preview')).text(),
                entry.text, entry.photos[0].file.name, await entry.photos[0].file.text(), await entry.photos[0].preview.text()];
        }, owner), ['Migrált lámpa', 'jpeg', 'unsent', 'fixture.jpg', 'photo', 'tiny']);
        await Promise.all(['a','b','c'].map((id, i) => (i % 2 ? first : second).evaluate(([owner,id]) =>
            OfflineInventoryStore.updatePending(owner, id, () => ({text:id, photos:[]})), [owner,id])));
        assert.equal(await first.evaluate(async owner => (await OfflineInventoryStore.pending(owner)).length, owner), 4);
        await first.evaluate(() => OfflineInventoryStore.lock());
        await second.waitForFunction(() => OfflineInventoryStore.owner() === null);
        assert.equal(await first.evaluate(async issuer => {
            const database = await new Promise((ok, fail) => {
                const query = indexedDB.open('boroscode-offline-v1:otthontar:' + issuer);
                query.onsuccess = () => ok(query.result);
                query.onerror = () => fail(query.error);
            });
            try {
                const request = q => new Promise((ok, fail) => {
                    q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error);
                });
                const tx = database.transaction(['state', 'records']);
                const [state, records] = await Promise.all([
                    request(tx.objectStore('state').get('current')),
                    request(tx.objectStore('records').getAll())
                ]);
                return state.grant === undefined && records.length > 1 && records.every(record => record.chunks.length > 0);
            } finally { database.close(); }
        }, issuer), true, 'Logout removed the grant and preserved ciphertext');
        await context.setOffline(true);
        await assert.rejects(second.evaluate(() => OfflineInventoryStore.resume()), /Fresh online login required/);
        await context.setOffline(false);
        user = other;
        await assert.rejects(second.evaluate(other => OfflineInventoryStore.authorize(other), other), /másik Otthontár-fiókhoz|another account/);
        user = owner;
        authTime = now + 30;
        await open(second);
        await context.setOffline(true);
        // Clear only the JS realm. The persisted grant survives genuine offline reload.
        await second.evaluate(() => window.OthOffline.module().then(module => module.clear()));
        assert.equal(await second.evaluate(() => OfflineInventoryStore.resume()), owner);
        assert.equal(await second.evaluate(async owner => (await OfflineInventoryStore.pending(owner)).length, owner), 4);
        await context.setOffline(false);
        revoked = true;
        const third = await context.newPage();
        await third.goto(base + 'central');
        await assert.rejects(open(third), /Online session required/);
        await second.waitForFunction(() => OfflineInventoryStore.owner() === null);
        assert.equal(await first.evaluate(async () => {
            const db = await new Promise((ok, fail) => {
                const query = indexedDB.open('otthontar-offline:/otthontar/');
                query.onsuccess = () => ok(query.result);
                query.onerror = () => fail(query.error);
            });
            try {
                return await new Promise((ok, fail) => {
                    const q = db.transaction('outbox').objectStore('outbox').count();
                    q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error);
                });
            } finally { db.close(); }
        }), 1, 'Migration preserved the source outbox');
        console.log('Central offline migration, two tabs, photos, cross-account rejection, logout and online denial PASS');
    } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
