const assert = require('node:assert/strict');

async function checkMovePlans(browser, origin) {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true,
        hasTouch: true, serviceWorkers: 'block'});
    const page = await context.newPage();
    const plans = new Map(), requests = [];
    let firstWarehouseRequest = true;
    await page.route('**/api/move-plans**', async route => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname;
        const endpoint = pathname.slice(pathname.indexOf('/api/move-plans') + '/api/move-plans'.length);
        const reply = (json, status = 200) => route.fulfill({status, json});
        if (endpoint === '/sale-items') return reply(['fixture-1']);
        if (request.method() === 'GET') {
            if (!endpoint) return reply([...plans.values()].map(detail => detail.plan));
            return reply(plans.get(endpoint.slice(1)));
        }
        const input = request.postDataJSON();
        if (!endpoint) {
            assert.equal(request.headers()['x-otthontar-request'], '1');
            requests.push(input);
            if (input.origin === 'place-2' && firstWarehouseRequest) {
                firstWarehouseRequest = false;
                return reply({detail: 'A mentés válasza nem érkezett meg.'}, 503);
            }
            const plan = {...input, managed: true, status: 'PLANNED', started: false, version: 0};
            const detail = {plan, items: input.items.map(item => ({...item, name: item.id, fact: null}))};
            plans.set(input.id, detail);
            return reply(detail);
        }
        const [, id, operation] = endpoint.split('/');
        const detail = plans.get(id);
        if (operation === 'schedule') {
            detail.plan.start = input.start;
            detail.plan.end = input.end;
        } else if (operation === 'start') detail.plan.started = true;
        else throw new Error('Unexpected move operation ' + endpoint);
        detail.plan.version++;
        return reply(detail);
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
        await page.goto(origin + '/leltar');
        await page.getByRole('checkbox', {name: /Állólámpa kijelölése/}).check();
        const filter = page.getByRole('searchbox', {name: 'Keresés'});
        await filter.fill('Szék');
        await page.getByRole('checkbox', {name: /Szék.*kijelölése/}).check();
        await page.getByRole('link', {name: 'Költözés tervezése (2 tárgy)'}).click();
        await page.getByRole('heading', {name: 'Kijelölt tárgyak (2)'}).waitFor();
        const home = page.getByRole('group', {name: 'Lakás', exact: true});
        const warehouse = page.getByRole('group', {name: 'Raktár', exact: true});
        await home.getByText(/Nyitott eladási terv/).waitFor();
        await home.getByLabel('Célhelyszín').selectOption('place-2');
        await warehouse.getByLabel('Célhelyszín').selectOption('place-1');
        await page.getByRole('button', {name: 'Minden csoport mentése'}).click();
        await page.getByRole('alert').filter({hasText: 'Raktár'}).waitFor();
        await page.getByRole('heading', {name: 'Kijelölt tárgyak (1)'}).waitFor();
        await warehouse.getByRole('button', {name: 'Csoport mentése'}).click();
        await page.getByRole('link', {name: /Költözés – Raktár.*Piszkozat/}).waitFor();
        assert.deepEqual(requests.map(input => input.origin), ['place-1', 'place-2', 'place-2']);
        assert.equal(requests[1].id, requests[2].id);
        assert.equal(plans.size, 2);
        await page.goto(origin + '/leltar/naptar');
        await page.getByRole('region', {name: 'Költözési piszkozatok'})
            .getByRole('link', {name: 'Költözés – Lakás'}).click();
        const editor = page.locator('#move-detail');
        const start = editor.getByRole('button', {name: 'Indítás', exact: true});
        await start.waitFor();
        assert.equal(await start.isEnabled(), false);
        await editor.getByLabel('Kezdőnap').fill('2026-12-03');
        await editor.getByRole('button', {name: 'Dátumok mentése'}).click();
        await start.click();
        await editor.getByRole('button', {name: 'Költöztetés végrehajtása'}).waitFor();
        assert.deepEqual(errors, []);
        console.log('OK: move selection across filters, grouped drafts, partial retry and shared calendar start');
    } finally { await context.close(); }
}

module.exports = {checkMovePlans};
