const assert = require('node:assert/strict');

const {view} = require('./lakberendezo.cjs');

const route = '/api/lakberendezo/projects';
function lakberendezoFixture() {
    const projects = new Map(), creations = new Map(), templates = new Map(), writes = [];
    const {randomUUID} = require('node:crypto');
    let hold;
    const reply = (res, code, body) => res.writeHead(code, {'Content-Type': code === 409 ? 'application/problem+json' : 'application/json'})
        .end(JSON.stringify(body));
    return {
        writes,
        clear() {projects.clear(); creations.clear(); templates.clear(); writes.length = 0; hold = null;},
        delay() {
            let release;
            const wait = new Promise(resolve => { release = resolve; });
            hold = wait;
            return release;
        },
        async handle(req, res, path, owner) {
            if (path !== route && !path.startsWith(route + '/')) return false;
            if (req.headers['x-otthontar-user'] !== owner) {
                reply(res, 403, {detail: 'A fiók megváltozott.'});
                return true;
            }
            const id = path.slice(route.length + 1);
            if (id === 'templates') {
                reply(res, 200, [...templates.values()].filter(t => t.owner === owner).map(({id, shape}) => ({id, shape})));
                return true;
            }
            if (id.startsWith('templates/')) {
                const key = id.split('/')[1];
                if (req.method === 'DELETE') {
                    templates.delete(owner + ':' + key);
                    res.writeHead(204).end();
                } else {
                    let text = '';
                    for await (const chunk of req) text += chunk;
                    const shape = JSON.parse(text);
                    templates.set(owner + ':' + key, {id: key, owner, shape});
                    reply(res, 200, {id: key, shape});
                }
                return true;
            }
            let current = projects.get(id);
            if (req.method === 'GET') {
                if (id) reply(res, current?.owner === owner ? 200 : 404, current?.owner === owner ? current.view : {});
                else reply(res, 200, [...projects.values()].filter(p => p.owner === owner)
                    .map(p => ({id: p.view.id, name: p.view.name, revision: p.view.revision})).reverse());
                return true;
            }
            let text = '';
            for await (const chunk of req) text += chunk;
            const body = JSON.parse(text), expected = body.expectedRevision ?? 0;
            const creation = owner + ':' + body.creationId;
            if (!id && !creations.has(creation)) creations.set(creation, randomUUID());
            const key = id || creations.get(creation);
            current = projects.get(key);
            writes.push({key, body});
            if (hold) {const wait = hold; hold = null; await wait;}
            if (current?.owner === owner && current.receipt === text) reply(res, id ? 200 : 201, current.view);
            else if ((current?.view.revision ?? 0) !== expected) reply(res, 409, {detail: 'A terv megváltozott.'});
            else {
                const view = {id: key, name: body.name, plan: body.plan, revision: expected + 1};
                projects.set(key, {owner, view, receipt: text});
                reply(res, id ? 200 : 201, view);
            }
            return true;
        },
    };
}
const save = page => page.locator('#lakb-save-status');
const field = (page, label) => page.locator('#lakb-fields').getByLabel(label, {exact: true});
const item = (page, label) => page.locator('#lakb-object').selectOption({label});
async function move(page, position) {
    await item(page, 'Dohányzóasztal');
    await field(page, 'X pozíció (cm)').fill(String(position));
    await page.locator('#lakb-fields').getByRole('button', {name: 'Alkalmazás', exact: true}).click();
}
const saved = page => save(page).getByText('A szerverre mentve.', {exact: true}).waitFor();

async function checkLakberendezoSave(browser, origin, fixture, session) {
    const context = await browser.newContext();
    const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    try {
        const page = await context.newPage();
        await page.goto(origin + '/lakberendezo/');
        await view(page, 'Bútorozás');
        const release = fixture.delay();
        await move(page, 205);
        await save(page).getByText('Mentés…').waitFor();
        await move(page, 215);
        await move(page, 225);
        assert.ok(fixture.writes.length <= 1);
        release();
        await saved(page);
        assert.equal(fixture.writes.length, 2);
        assert.equal(fixture.writes.at(-1).body.plan.variants[0].furniture[1].x, 2250);
        await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();
        await saved(page);
        assert.equal(fixture.writes.at(-1).body.plan.variants[0].furniture[1].x, 2150);

        await page.route('**/api/lakberendezo/projects/*', async route => {
            await route.fetch();
            await route.abort();
        }, {times: 1});
        await move(page, 230);
        const retry = page.getByRole('button', {name: 'Újrapróbálás'});
        await retry.click();
        await saved(page);
        assert.deepEqual(fixture.writes.at(-1).body, fixture.writes.at(-2).body);
        session.expire();
        await move(page, 235);
        const reauth = page.getByRole('dialog', {name: 'Újbóli bejelentkezés'});
        await reauth.getByLabel('Jelszó').fill('synthetic');
        await reauth.getByRole('button', {name: 'Bejelentkezés', exact: true}).click();
        await saved(page);
        session.change('account-2');
        const writesBefore = fixture.writes.length;
        await move(page, 238);
        await reauth.getByLabel('Jelszó').waitFor();
        assert.equal(fixture.writes.length, writesBefore);
        session.change('account-1');
        await reauth.getByLabel('Jelszó').fill('synthetic');
        await reauth.getByRole('button', {name: 'Bejelentkezés', exact: true}).click();
        await saved(page);

        const second = await mobile.newPage();
        await second.goto(origin + '/lakberendezo/');
        await saved(second);
        await view(second, 'Bútorozás');
        await item(second, 'Dohányzóasztal');
        assert.equal(await field(second, 'X pozíció (cm)').inputValue(), '238');
        assert.equal(await second.getByRole('button', {name: 'Visszavonás', exact: true}).isDisabled(), true);
        await move(second, 245);
        await saved(second);
        await move(page, 250);
        await save(page).getByText('Ütközés.', {exact: false}).waitFor();
        await item(page, 'Dohányzóasztal');
        assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '250');
        await move(page, 255);
        assert.equal(fixture.writes.at(-1).body.plan.variants[0].furniture[1].x, 2500);
        page.once('dialog', dialog => dialog.accept());
        await page.getByRole('button', {name: 'Szerververzió megnyitása'}).click();
        await saved(page);
        await item(page, 'Dohányzóasztal');
        assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '245');

        await view(page, 'Alaprajz');
        await page.getByRole('button', {name: 'JSON importálása', exact: true}).click();
        const importDialog = page.getByRole('dialog', {name: 'JSON importálása'});
        await importDialog.locator('input[type="file"]').setInputFiles({name: 'floor.json', mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify({version: 1, unit: 'mm', type: 'floorPlan',
                walls: [{id: 'outer', from: [0, 0], to: [3000, 0], thickness: 200}], openings: []}))});
        await importDialog.getByLabel('Alaprajz célja').selectOption('replace');
        await importDialog.getByRole('button', {name: 'Alaprajz cseréje'}).click();
        await saved(page);
        assert.equal(fixture.writes.at(-1).body.plan.walls.length, 1);
        await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();
        await saved(page);
        assert.equal(fixture.writes.at(-1).body.plan.walls.length, 4);
        await second.reload();
        await saved(second);
        await view(second, 'Bútorozás');
        await second.locator('#lakb-variant').selectOption({label: 'N2'});
        await item(second, 'Dohányzóasztal');
        assert.equal(await field(second, 'X pozíció (cm)').inputValue(), '220');
    } finally { await mobile.close(); await context.close(); }
    console.log('OK: Lakberendező autosave queue, undo, replay after response loss, session and concurrent-editor conflicts.');
}
module.exports = {lakberendezoFixture, checkLakberendezoSave};
