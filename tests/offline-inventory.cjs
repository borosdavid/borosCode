const assert = require('node:assert/strict');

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
    let jpeg, revision, missing, largeTotal;

    function reset(image) {
        revision = 1;
        missing = 'offline-detail';
        jpeg = image;
        requests.length = 0;
        largeTotal = 0;
    }

    function handle(req, res, route, params) {
        if (!jpeg) return false;
        const json = result => { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(result)); };
        if (route.startsWith('/api/offline/v1/')) {
            const type = route.split('/').at(-1);
            const after = params.get('after');
            requests.push({type, after});
            assert.equal(req.headers['x-otthontar-user'], 'account-1');
            let page;
            if (type === 'snapshot' && largeTotal) {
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
        const photo = route.match(/^\/api\/photos\/(offline-[^/]+)\/(small|original)$/);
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
        reset, handle, requests, itemId:main.id, trashId:trash.id,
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
        await page.getByText('Az offline leltár csak olvasható.', {exact:false}).waitFor();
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
        assert.equal(await page.getByRole('button', {name:'Eredeti megtekintése'}).count(), 0);
        assert.equal(await page.getByRole('button', {name:'Mentés', exact:true}).count(), 0);
        await page.reload();
        await secondPreview.scrollIntoViewIfNeeded();
        await secondPreview.locator('img[src^="blob:"]').waitFor();
        assert.equal(new URL(page.url()).pathname, new URL(origin + '/leltar/' + fixture.itemId).pathname);

        await reconnect();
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

module.exports = {offlineFixture, checkOffline};
