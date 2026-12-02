const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

function offlineFixture() {
    const cursor = number => number + ':00000000-0000-0000-0000-00000000000' + number;
    const item = (id, name, pictures, extra = {}) => ({
        id, name, description: '', status: 'KEEP', location_id:'place-1', place:'Lakás',
        action_id:'KEEP', cover:pictures[0], version:1, trashed:false,
        photos:pictures.map(id => ({id, filename:id + '.jpg', originalBytes:2500000})), ...extra
    });
    const main = item('00000000-0000-0000-0000-000000000001', 'Offline állólámpa', ['offline-cover', 'offline-detail']);
    const trash = item('00000000-0000-0000-0000-000000000002', 'Offline lomtári szék', [], {trashed:true});
    const newItem = item('00000000-0000-0000-0000-000000000003', 'Offline új asztal', ['offline-new-photo']);
    const moved = {...main, location_id:'place-2', place:'Raktár', version:2};
    const places = [{id:'place-1', name:'Lakás'}, {id:'place-2', name:'Raktár'}];
    const actions = [{id:'KEEP', name:'Megtartás', kind:'CUSTOM', active:true}];
    const requests = [];
    let jpeg, revision, missing, largeTotal, editing;

    function reset(image) {
        revision = 1;
        missing = 'offline-detail';
        jpeg = image;
        requests.length = 0;
        largeTotal = 0;
        editing = null;
    }

    async function handle(req, res, route, params) {
        if (!jpeg) return false;
        const json = result => { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(result)); };
        if (editing && req.method === 'PUT' && route.startsWith('/api/items/uploads/')) {
            assert.equal(req.headers['x-otthontar-user'], 'account-1');
            if (editing.rejectPhoto) {
                editing.rejectPhoto = false;
                req.resume();
                res.writeHead(413, {'Content-Type':'application/problem+json'});
                res.end(JSON.stringify({detail:'A próba során a fotófeltöltés 413-at kapott.'}));
                return true;
            }
            for await (const chunk of req) assert.ok(chunk.length);
            editing.staged.add(route.split('/').at(-1));
            editing.transfers++;
            res.writeHead(204); res.end(); return true;
        }
        if (editing && req.method === 'POST' && route.startsWith('/api/offline/v1/mutations/')) {
            assert.equal(req.headers['x-csrf-token'], 'fixture-token');
            let raw = '';
            for await (const chunk of req) raw += chunk.toString();
            const value = JSON.parse(raw);
            const operation = route.split('/').at(-1);
            editing.writes++;
            const problem = (code, detail) => {
                res.writeHead(409, {'Content-Type':'application/problem+json'});
                res.end(JSON.stringify({code, detail})); return true;
            };
            if (editing.receipts.has(operation)) {
                json(editing.receipts.get(operation)); return true;
            }
            const old = editing.items.get(value.id);
            if (old && old.version !== value.version) return problem('STALE', 'Szerveroldali verzióütközés');
            if (value.uploads?.some(id => !editing.staged.has(id))) return problem('PHOTO_UPLOAD_MISSING', 'Hiányzó fotó');
            const photos = Object.fromEntries((value.uploads || []).map(id => [id, randomUUID()]));
            const draft = value.draft;
            const row = {...old, id:value.id, version:value.version + 1};
            if (draft) Object.assign(row, {name:draft.name, description:draft.description,
                status:draft.status, asking:draft.asking, location_id:draft.location, action_id:draft.actionId,
                destination_id:draft.destination, cover:draft.cover?.startsWith('new:')
                    ? photos[value.uploads[Number(draft.cover.slice(4))]] : draft.cover,
                photos:value.photoOrder.map(id => old?.photos.find(photo => photo.id === id)
                    || {id:photos[id], filename:'teszt.jpg', originalBytes:jpeg.length})});
            row.trashed = value.trashed ?? row.trashed ?? false;
            const receipt = {format:1, operation, item:row, photos};
            editing.items.set(value.id, row);
            editing.receipts.set(operation, receipt);
            revision++;
            if (editing.drop) {
                editing.drop = false;
                res.writeHead(200, {'Content-Type':'application/json', 'Content-Length':100});
                res.write('{', () => res.destroy());
            } else json(receipt);
            return true;
        }
        if (editing && route === '/api/items') {
            json([...editing.items.values()].filter(row => row.trashed === (params.get('trash') === 'true')));
            return true;
        }
        if (editing && route.startsWith('/api/items/')) {
            const row = editing.items.get(route.split('/').at(-1));
            if (row) json(row);
            else { res.writeHead(404); res.end(); }
            return true;
        }
        if (route.startsWith('/api/offline/v1/')) {
            const type = route.split('/').at(-1);
            const after = params.get('after');
            requests.push({type, after});
            assert.equal(req.headers['x-otthontar-user'], 'account-1');
            let page;
            if (editing) {
                const items = [...editing.items.values()];
                page = {items, total:type === 'snapshot' ? items.length : null, next:null};
            } else if (type === 'snapshot' && largeTotal) {
                const start = after ? Number(after.slice(-12)) : 0;
                const end = Math.min(start + 50, largeTotal);
                const items = Array.from({length: end - start}, (_, i) => {
                    const number = start + i + 1;
                    return item('00000000-0000-0000-0100-' + String(number).padStart(12, '0'),
                        'Méretpróba ' + String(number).padStart(4, '0'),
                        number % 25 === 0 ? ['offline-large-photo-' + number] : [],
                        {description: 'Szintetikus leírás. '.repeat(24)});
                });
                page = {items, total:largeTotal, next:end < largeTotal ? items.at(-1).id : null};
            } else if (type === 'snapshot') {
                page = after ? {items:[main], next:null} : {items:[trash], next:trash.id};
            } else if (after === cursor(1) && revision === 2) {
                page = {items:[moved, newItem], deleted:[trash.id], next:null};
            } else if (after !== cursor(revision)) {
                res.writeHead(410); res.end(); return true;
            } else {
                page = {items:[], next:null};
            }
            json({format:1, cursor:cursor(revision), total:type === 'snapshot' ? 2 : null,
                deleted:[], places, actions, ...page});
            return true;
        }
        if (route === '/api/items') {
            json(params.get('trash') === 'true' ? (revision === 1 ? [trash] : [])
                : revision === 1 ? [main] : [moved, newItem]);
            return true;
        }
        if (route === '/api/items/' + main.id) { json(revision === 1 ? main : moved); return true; }
        if (route === '/api/places') { json(places); return true; }
        if (route === '/api/actions') { json(actions); return true; }
        const photo = route.match(/^\/api\/photos\/(offline-[^/]+|[0-9a-f-]{36})\/(small|original)$/);
        if (!photo) return false;
        requests.push({type:photo[2], id:photo[1]});
        if (photo[1] === missing) { res.writeHead(404); res.end(); return true; }
        const headers = {'Content-Type':'image/jpeg'};
        if (params.get('download')) headers['Content-Disposition'] = 'attachment; filename="original.jpg"';
        res.writeHead(200, headers);
        res.end(jpeg);
        return true;
    }

    return {
        reset, handle, requests, edit:() => {
            missing = null;
            editing = {items:new Map([[main.id, {...main}]]), receipts:new Map(), staged:new Set(), transfers:0, writes:0, drop:true};
            return editing;
        }, itemId:main.id, trashId:trash.id,
        imagesAvailable: () => { missing = null; },
        change: () => { revision = 2; missing = 'offline-new-photo'; },
        scale: (count, sequence) => { largeTotal = count; missing = null; revision = sequence; }
    };
}

async function untilStored(page, predicate, expected, timeout = 30000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        try {
            if (await page.evaluate(predicate, expected)) return;
        } catch (error) {
            if (!/Execution context was destroyed|Cannot find context|OfflineInventoryStore is not defined/.test(error.message)) throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.fail('Timed out waiting for the offline database.');
}

async function checkOffline(browser, origin, fixture) {
    const context = await browser.newContext({
        viewport:{width:390,height:844}, userAgent:'Mozilla/5.0 (Linux; Android 15) Chrome/143.0.0.0 Mobile Safari/537.36'
    });
    // Playwright opens browser tabs. Emulate the display-mode signal from the installed PWA.
    await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', {value:true}));
    try {
        const page = await context.newPage();
        async function reconnect() {
            await context.setOffline(false);
            await page.locator('body[data-offline-shell="false"]').waitFor();
            await page.waitForLoadState('load');
        }
        const jpeg = await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg'));
        fixture.reset(Buffer.from(jpeg.split(',')[1], 'base64'));
        await page.goto(origin + '/leltar');
        await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
        await untilStored(page, async () => {
            const copy = await OfflineInventoryStore.state();
            return !!copy?.job?.after && !copy.lease && !copy.active;
        });
        await page.getByText('Az offline másolat frissítése megszakadt.', {exact:false}).waitFor();
        assert.equal(await page.getByRole('link', {name:'Offline leltár', exact:true}).count(), 0);
        const firstPages = () => fixture.requests.filter(row => row.type === 'snapshot').map(row => row.after);
        assert.deepEqual(firstPages(), [null, fixture.trashId]);
        fixture.imagesAvailable();
        await untilStored(page, async () => !!(await OfflineInventoryStore.state())?.active);
        assert.deepEqual(firstPages(), [null, fixture.trashId, fixture.trashId]);
        assert.equal(fixture.requests.filter(row => row.type === 'original').length, 0);

        await page.getByRole('searchbox', {name:'Keresés', exact:true}).fill('állólámpa');
        await context.setOffline(true);
        await page.getByText('A telepített app helyben menti a módosításokat.', {exact:false}).waitFor();
        assert.equal(await page.getByRole('searchbox', {name:'Keresés', exact:true}).inputValue(), 'állólámpa');
        await page.locator('.card-thumb img[src^="blob:"]').waitFor();
        await page.getByRole('link', {name:'Adatlap'}).click();
        await page.getByRole('heading', {name:'Offline állólámpa'}).waitFor();
        const secondPreview = page.locator('#gallery figure').nth(1);
        await secondPreview.scrollIntoViewIfNeeded();
        await secondPreview.locator('img[src^="blob:"]').waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#gallery img')[1]?.naturalWidth > 0);
        await secondPreview.getByRole('button', {name:'Előnézet megnyitása:', exact:false}).click();
        await page.locator('#original-photo img[src^="blob:"]').waitFor();
        await page.getByRole('button', {name:'Bezárás'}).click();
        assert.equal(fixture.requests.filter(row => row.type === 'original').length, 0);
        assert.equal(await page.locator('.photo-size').first().textContent(), '2,5 MB');
        const downloadAll = page.getByRole('button', {name:'Összes eredeti kép letöltése'});
        assert.ok(await downloadAll.isDisabled());
        assert.equal(await page.getByRole('button', {name:'Eredeti megtekintése'}).count(), 0);
        assert.ok(await page.getByRole('button', {name:'Mentés', exact:true}).first().isEnabled());
        await page.reload();
        await secondPreview.scrollIntoViewIfNeeded();
        await secondPreview.locator('img[src^="blob:"]').waitFor();
        assert.equal(new URL(page.url()).pathname, new URL(origin + '/leltar/' + fixture.itemId).pathname);

        await reconnect();
        await page.locator('[data-download-all]:enabled').waitFor();
        await page.getByRole('button', {name:'Eredeti megtekintése'}).first().click();
        await page.locator('#original-photo img[src^="blob:"]').waitFor();
        assert.equal(fixture.requests.filter(row => row.type === 'original').length, 1);
        await page.getByRole('button', {name:'Bezárás'}).click();
        await page.waitForFunction(() => !document.querySelector('#original-photo img'));
        const downloadStarted = page.waitForEvent('download');
        await page.getByRole('link', {name:'Letöltés', exact:true}).first().click();
        const download = await downloadStarted;
        assert.equal(await download.failure(), null);

        fixture.change();
        await page.reload();
        await page.getByText('Az offline másolat frissítése megszakadt.', {exact:false}).waitFor();
        await context.setOffline(true);
        await page.goto(origin + '/leltar/lomtar');
        await page.getByRole('heading', {name:'Offline lomtári szék'}).waitFor();
        fixture.imagesAvailable();
        await reconnect();
        await untilStored(page, async () =>
            (await OfflineInventoryStore.state())?.active?.cursor.startsWith('2:'));
        await context.setOffline(true);
        await page.goto(origin + '/leltar');
        await page.getByRole('heading', {name:'Offline új asztal'}).waitFor();

        if (new URL(origin).pathname === '/') {
            await reconnect();
            for (const [i,count] of [100, 1000, 5000].entries()) {
                fixture.scale(count, i + 3);
                await page.reload();
                await untilStored(page, async seq =>
                    (await OfflineInventoryStore.state())?.active?.cursor.startsWith(seq + ':'), i + 3, 80000);
                await context.setOffline(true);
                await page.goto(origin + '/leltar');
                await page.getByRole('searchbox', {name:'Keresés', exact:true}).fill('Méretpróba ' + String(count).padStart(4, '0'));
                await page.locator('.results').getByText('1 tárgy', {exact:true}).waitFor();
                await reconnect();
                console.log('OK: imported and searched ' + count + ' fixture inventory entries.');
            }
        } else await reconnect();
        await page.goto(origin + '/leltar/beallitasok');
        await page.getByRole('button', {name:'Kijelentkezés'}).click();
        await page.waitForURL(origin + '/login');
        await context.setOffline(true);
        await page.goto(origin + '/leltar/offline');
        await page.getByText('Nincs használható offline másolat ezen az eszközön.').waitFor();
        assert.equal(new URL(page.url()).pathname, new URL(origin + '/leltar').pathname);
        assert.equal(await page.locator('.card').count(), 0);
        console.log('OK: matching online/offline views, silent preview sync, file sizes, retry and logout at ' + new URL(origin).pathname);
    } finally { fixture.reset(null); await context.close(); }
}

async function checkOfflineEditing(browser, origin, fixture) {
    const context = await browser.newContext({
        userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        viewport:{width:390,height:844}, hasTouch:true, isMobile:true
    });
    await context.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', {value:true});
        const connection = new EventTarget();
        Object.defineProperty(connection, 'type', {get:() => sessionStorage.getItem('fixture-network') || undefined});
        Object.defineProperty(navigator, 'connection', {value:connection});
    });
    try {
        const page = await context.newPage();
        const jpeg = Buffer.from((await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg'))).split(',')[1], 'base64');
        fixture.reset(jpeg);
        const server = fixture.edit();
        await page.goto(origin + '/leltar');
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await untilStored(page, async () => !!(await OfflineInventoryStore.state())?.active);
        await context.setOffline(true);
        for (let index = 1; index <= 10; index++) {
            await page.goto(origin + '/leltar/uj');
            await page.getByLabel('Név', {exact:true}).fill('Helyi tárgy ' + index);
            await page.locator('#itemform select[name=location]').selectOption('place-1');
            await page.locator('#picker').setInputFiles(['első.jpg','második.jpg'].map(name => ({name, mimeType:'image/jpeg', buffer:jpeg})));
            await page.locator('#gallery figure').nth(1).waitFor();
            await page.locator('#gallery figure').nth(1).getByRole('button', {name:'Legyen borítókép'}).click();
            await page.getByRole('button', {name:'Mentés', exact:true}).first().click();
            await page.waitForURL(origin + '/leltar');
            await page.getByRole('heading', {name:'Helyi tárgy ' + index, exact:true}).waitFor();
        }
        await page.reload();
        await page.locator('#outbox summary').click();
        const reading = () => page.evaluate(async () => (await OfflineOutbox.read()).map(entry => ({
            id:entry.id, operation:entry.operation, state:entry.state, sizes:entry.photos.map(photo=>photo.file?.size),
            previews:entry.photos.map(photo=>photo.preview.size)
        })));
        const local = await reading();
        assert.equal(local.length, 10);
        assert.equal(local.flatMap(entry => entry.sizes).length, 20);
        for (const entry of local) {
            assert.deepEqual(entry.sizes, [jpeg.length, jpeg.length]);
            assert.ok(entry.previews.every(size => size > 0));
        }
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', {name:'Helyi mentés exportálása'}).click();
        const backup = await (await downloaded).path();
        await page.evaluate(async () => {
            const account = OfflineInventoryStore.owner();
            for (const entry of await OfflineOutbox.read()) await OfflineInventoryStore.updatePending(account, entry.id, () => null);
        });
        await page.locator('[data-import]').setInputFiles(backup);
        await page.getByText('10 helyi mentés visszaállítva.').waitFor();
        assert.deepEqual(await reading(), local);
        await context.setOffline(false);
        const dialog = page.getByRole('dialog', {name:'Helyi módosítások feltöltése'});
        await dialog.getByText('10 tárgy, 0 helyszín, 20 fotó', {exact:false}).waitFor();
        assert.equal(server.writes, 0);
        await dialog.getByRole('button', {name:'Most nem'}).click();
        await page.waitForTimeout(300);
        assert.equal(server.writes, 0);
        assert.equal(server.transfers, 0);
        await page.reload();
        await dialog.waitFor();
        assert.equal(server.writes, 0);
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        await page.getByText('Feltöltési hiba · helyben megmaradt', {exact:false}).first()
            .waitFor({state:'attached', timeout:12000}).catch(async error => {
                console.error({writes:server.writes, transfers:server.transfers, receipts:server.receipts.size,
                    message:await page.locator('#message').textContent(), local:await reading()});
                throw error;
            });
        assert.equal(server.receipts.size, 1);
        assert.equal(server.transfers, 2);
        await page.locator('#outbox').evaluate(element => { element.open = true; });
        await page.getByRole('button', {name:'Szinkronizálás', exact:true}).click();
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        await untilStored(page, async () => !(await OfflineOutbox.read()).some(entry => !entry.receivedAt));
        assert.equal(server.items.size, 11);
        assert.equal(server.receipts.size, 10);
        assert.equal(server.transfers, 20);
        const target = server.items.get(fixture.itemId);
        await page.goto(origin + '/leltar/' + target.id);
        await page.getByLabel('Név', {exact:true}).waitFor();
        await context.setOffline(true);
        await page.getByText('A telepített app helyben menti a módosításokat.', {exact:false}).waitFor();
        await page.getByLabel('Név', {exact:true}).fill('Telefonon átírva');
        await page.getByLabel('Leírás').fill('Telefonos leírás');
        await page.getByRole('button', {name:'Mentés', exact:true}).first().click();
        await page.waitForURL(origin + '/leltar');
        target.name = 'Asztalon átírva'; target.version++;
        await context.setOffline(false);
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        await page.getByText('Szinkronütközés', {exact:true}).first().waitFor();
        await page.getByRole('article').filter({hasText:'Telefonon átírva'}).getByRole('link', {name:'Adatlap'}).click();
        await page.getByRole('button', {name:'Telefon és szerver összehasonlítása'}).click();
        await page.locator('#conflict select').first().selectOption('Asztalon átírva');
        await page.getByRole('button', {name:'Mentés', exact:true}).first().click();
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        await untilStored(page, async () => !(await OfflineOutbox.read()).some(entry => !entry.receivedAt));
        assert.equal(server.items.get(target.id).name, 'Asztalon átírva');
        assert.equal(server.items.get(target.id).description, 'Telefonos leírás');
        await context.setOffline(true);
        await page.goto(origin + '/leltar/uj');
        await page.getByLabel('Név', {exact:true}).fill('Nagy offline csomag');
        await page.locator('#itemform select[name=location]').selectOption('place-1');
        await page.evaluate(async () => {
            sessionStorage.setItem('fixture-network', 'cellular');
            const jpeg = await new Promise(resolve => document.createElement('canvas').toBlob(resolve, 'image/jpeg'));
            const padding = new Uint8Array(35_000_000 - jpeg.size);
            const chosen = new DataTransfer();
            for (let i = 0; i < 3; i++) chosen.items.add(new File([jpeg, padding], 'próba-' + i + '.jpg', {type:'image/jpeg'}));
            const input = document.querySelector('#picker');
            input.files = chosen.files;
            input.dispatchEvent(new Event('change', {bubbles:true}));
        });
        await page.locator('#gallery figure').nth(2).waitFor();
        await page.getByRole('button', {name:'Mentés', exact:true}).first().click();
        await page.waitForURL(origin + '/leltar');
        const beforeLarge = server.writes;
        await context.setOffline(false);
        await dialog.getByText('100 MB feletti fotócsomag.', {exact:false}).waitFor();
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        await page.getByText('A képek helyben el vannak mentve.', {exact:false}).waitFor();
        assert.equal(server.writes, beforeLarge);
        await page.evaluate(() => { sessionStorage.removeItem('fixture-network'); });
        await page.locator('#outbox').evaluate(element => { element.open = true; });
        await page.getByRole('button', {name:'Szinkronizálás', exact:true}).click();
        await dialog.getByRole('button', {name:'Feltöltés és szinkronizálás'}).click();
        const wifi = page.getByRole('dialog', {name:'Nagy feltöltés Wi-Fin'});
        await wifi.waitFor();
        assert.equal(server.writes, beforeLarge);
        server.rejectPhoto = true;
        await wifi.getByRole('button', {name:'Wi-Fin vagyok, a mobiladat ki van kapcsolva'}).click();
        await page.getByText('A próba során a fotófeltöltés 413-at kapott.', {exact:true}).waitFor();
        const large = (await reading()).find(entry => entry.state === 'invalid');
        assert.deepEqual(large.sizes, [35_000_000, 35_000_000, 35_000_000]);
        console.log('OK: offline 105 MB package gates cellular and unknown connections and retains originals on 413.');
        console.log('OK: 10 offline items, 20 original photographs, backup/restore, consent, lost receipt and conflict merge.');
    } finally { fixture.reset(null); await context.close(); }
}

module.exports = {offlineFixture, checkOffline, checkOfflineEditing};
