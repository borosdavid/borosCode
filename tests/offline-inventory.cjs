const assert = require('node:assert/strict');

function offlineFixture() {
    const cursor = number => number + ':00000000-0000-0000-0000-00000000000' + number;
    const item = (id, name, pictures, extra = {}) => ({
        id, name, description: '', status: 'KEEP', location_id:'place-1', cover:pictures[0],
        trashed:false, photos:pictures.map(id => ({id, filename:id + '.jpg'})), ...extra
    });
    const main = item('offline-lamp', 'Offline állólámpa', ['offline-cover', 'offline-detail']);
    const trash = item('offline-trash', 'Offline lomtári szék', [], {trashed:true});
    const newItem = item('offline-new', 'Offline új asztal', ['offline-new-photo']);
    const places = [{id:'place-1', name:'Lakás'}, {id:'place-2', name:'Raktár'}];
    const requests = [];
    let enabled = false, revision, missing, jpeg, largeTotal;

    function reset(image) {
        enabled = Boolean(image);
        revision = 1;
        missing = 'offline-detail';
        jpeg = image;
        requests.length = 0;
        largeTotal = 0;
    }

    function handle(req, res, route, params) {
        if (!enabled) return false;
        if (route.startsWith('/api/offline/v1/')) {
            const type = route.split('/').at(-1);
            const after = params.get('after');
            requests.push({type, after});
            assert.equal(req.headers['x-otthontar-user'], 'account-1');
            let page;
            if (type === 'snapshot' && largeTotal) {
                const start = Number(after?.split('-').at(-1) || 0);
                const end = Math.min(start + 50, largeTotal);
                const items = Array.from({length: end - start}, (_, i) => {
                    const number = start + i + 1;
                    return item('large-' + number, 'Méretpróba ' + String(number).padStart(4, '0'),
                        number % 25 === 0 ? ['offline-large-photo-' + number] : [],
                        {description: 'Szintetikus leírás. '.repeat(24)});
                });
                page = {items, total:largeTotal, next:end < largeTotal ? items.at(-1).id : null};
            } else if (type === 'snapshot') {
                page = after ? {items:[main], next:null} : {items:[trash], next:trash.id};
            } else if (after === cursor(1) && revision === 2) {
                page = {items:[{...main, location_id:'place-2'}, newItem], deleted:[trash.id], next:null};
            } else {
                page = {items:[], next:null};
            }
            res.writeHead(200, {'Content-Type':'application/json'});
            res.end(JSON.stringify({
                format:1, cursor:cursor(revision), total:type === 'snapshot' ? 2 : null, deleted:[],
                places, actions:[], ...page
            }));
            return true;
        }
        const photo = route.match(/^\/api\/photos\/(offline-[^/]+)\/(small|original)$/);
        if (!photo) return false;
        requests.push({type:photo[2], id:photo[1]});
        if (photo[1] === missing) { res.writeHead(404); res.end(); return true; }
        res.writeHead(200, {'Content-Type':'image/jpeg'});
        res.end(jpeg);
        return true;
    }
    return {
        reset, handle, requests,
        imagesAvailable: () => { missing = null; },
        scale: count => { largeTotal = count; missing = null; revision = 3; },
        change: () => { revision = 2; missing = 'offline-new-photo'; }
    };
}

async function checkOffline(browser, origin, fixture) {
    const context = await browser.newContext({viewport:{width:390,height:844}});
    try {
        const page = await context.newPage();
        await page.goto(origin + '/leltar');
        const jpeg = await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg'));
        fixture.reset(Buffer.from(jpeg.split(',')[1], 'base64'));
        await page.getByRole('link', {name:'Offline leltár'}).click();
        const sync = page.getByRole('button', {name:'Offline másolat frissítése'});
        await sync.click();
        await page.getByText('1 előnézet hiányzik ezen az oldalon.', {exact:false}).waitFor();
        await page.getByText('Nincs használható offline másolat ezen az eszközön.').waitFor();
        assert.deepEqual(fixture.requests.filter(row => row.type === 'snapshot').map(row => row.after),
            [null, 'offline-trash']);
        fixture.imagesAvailable();
        await sync.click();
        await page.getByText('A teljes offline leltár elérhető.', {exact:false}).waitFor();
        assert.deepEqual(fixture.requests.filter(row => row.type === 'snapshot').map(row => row.after),
            [null, 'offline-trash', 'offline-trash']);
        assert.ok(!fixture.requests.some(row => row.type === 'original'));
        await page.getByRole('button', {name:'Offline állólámpa', exact:false}).click();
        await page.locator('#offline-gallery img').nth(1).waitFor();
        assert.equal(await page.locator('#offline-gallery img').count(), 2);
        await page.getByRole('button', {name:'Teljes kép', exact:true}).first().click();
        await page.waitForFunction(() => !!document.querySelector('#offline-gallery img[src$="/original"]'));
        assert.equal(fixture.requests.filter(row => row.type === 'original').length, 1);
        await page.getByRole('button', {name:'Bezárás'}).click();
        fixture.change();
        await sync.click();
        await page.getByText('1 előnézet hiányzik ezen az oldalon.', {exact:false}).waitFor();
        await page.getByRole('button', {name:/Offline állólámpa.*Lakás/}).waitFor();
        assert.equal(await page.getByRole('button', {name:/Offline új asztal/}).count(), 0);
        await context.setOffline(true);
        const offline = await context.newPage();
        await offline.goto(origin + '/leltar/lomtar');
        await offline.getByRole('button', {name:/Offline lomtári szék/}).waitFor();
        await offline.getByLabel('Nézet').selectOption('items');
        await offline.getByRole('button', {name:/Offline állólámpa/}).click();
        await offline.locator('#offline-gallery img').nth(1).waitFor();
        assert.equal(await offline.locator('#offline-gallery img').count(), 2);
        assert.equal(await offline.getByRole('button', {name:'Teljes kép'}).count(), 0);
        await offline.close();
        await context.setOffline(false);
        fixture.imagesAvailable();
        await sync.click();
        await page.getByRole('button', {name:/Offline állólámpa.*Raktár/}).waitFor();
        await page.getByRole('button', {name:/Offline új asztal/}).waitFor();
        await page.getByLabel('Nézet').selectOption('trash');
        await page.getByText('Nincs találat.').waitFor();
        await page.goto(origin + '/leltar/beallitasok');
        await page.getByRole('button', {name:'Kijelentkezés'}).click();
        await page.waitForURL(origin + '/login');
        await context.setOffline(true);
        await page.goto(origin + '/leltar/offline');
        await page.getByText('Nincs használható offline másolat ezen az eszközön.').waitFor();
        assert.equal(await page.getByRole('button', {name:/Offline állólámpa/}).count(), 0);
        console.log('OK: ' + new URL(origin).pathname + ' offline pages, IndexedDB resume, galleries, atomic refresh, tombstones and logout.');
        if (new URL(origin).pathname === '/') {
            await context.setOffline(false);
            await page.goto(origin + '/login');
            await page.getByLabel('Felhasználónév').fill('alice');
            await page.getByLabel('Jelszó').fill('synthetic-password');
            await Promise.all([
                page.waitForResponse(response => response.url().endsWith('/login') && response.status() === 204),
                page.getByRole('button', {name:'Bejelentkezés'}).click()
            ]);
            await page.goto(origin + '/leltar/offline');
            await page.evaluate(() => new Promise((resolve, reject) => {
                const reset = indexedDB.deleteDatabase('otthontar-offline:/');
                reset.onsuccess = resolve;
                reset.onerror = reject;
            }));
            for (const count of [100, 1000, 5000]) {
                fixture.scale(count);
                const lastName = 'Méretpróba ' + String(count).padStart(4, '0');
                if (count === 100) await sync.click();
                else await page.getByRole('button', {name:'Teljes újraletöltés'}).click();
                await page.getByText('1–40 / ' + count + ' tárgy', {exact:true}).waitFor({timeout:45000});
                await page.getByLabel('Keresés').fill(lastName);
                await page.getByRole('button', {name:new RegExp(lastName)}).waitFor();
                await page.getByLabel('Keresés').clear();
                await page.getByText('1–40 / ' + count + ' tárgy', {exact:true}).waitFor();
                assert.equal(await page.locator('#offline-list li').count(), 40);
                console.log('OK: imported and searched ' + count + ' fixture inventory entries.');
            }
        }
    } finally { fixture.reset(null); await context.close(); }
}

module.exports = {offlineFixture, checkOffline};
