const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

const {view} = require('./lakberendezo.cjs');

const loop = (points, first = 0) => points.map((from, i) => ({
    id: 'w' + (first + i), from, to: points[(i + 1) % points.length], thickness: 120,
}));
const floor = {version: 1, unit: 'mm', type: 'floorPlan', name: 'Kisebb lakás',
    walls: loop([[0, 0], [3000, 0], [3000, 2800], [0, 2800]]),
    openings: [{id: 'o1', type: 'door', wallId: 'w0', offset: 500, width: 900, swing: -1}]};
const chair = {version: 1, unit: 'mm', type: 'furniture', name: 'Importált sarokbútor',
    outline: [[0, 0], [800, 0], [800, 300], [300, 300], [300, 600], [0, 600]],
    uncertainties: [{field: 'outline[4]', status: 'estimated', note: 'Ellenőrizd a karfa mélységét.'}]};
const dialog = page => page.getByRole('dialog', {name: 'JSON importálása'});
const field = (page, label) => page.locator('#lakb-fields').getByLabel(label, {exact: true});
const item = (page, label) => page.locator('#lakb-object').selectOption({label});
const acceptEdits = page => page.locator('#lakb-fields').getByRole('button', {name: 'Alkalmazás', exact: true}).click();
const undo = page => page.getByRole('button', {name: 'Visszavonás', exact: true}).click();

async function openFile(page, data) {
    if (data.type !== 'project') await view(page, data.type === 'furniture' ? 'Bútorszerkesztő' : 'Alaprajz');
    await page.getByRole('button', {name: data.type === 'project' ? 'Projekt importálása' : 'JSON importálása', exact: true}).click();
    await dialog(page).locator('input[type="file"]').setInputFiles({
        name: 'minta.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
    });
    return dialog(page);
}
async function download(page, label) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: label, exact: true}).click()]);
    assert.match(download.suggestedFilename(), /\.json$/);
    return JSON.parse(await fs.readFile(await download.path(), 'utf8'));
}

async function badFiles(page) {
    const examples = [
        [{...floor, version: 3}, 'version'],
        [{...floor, openings: [{...floor.openings[0], wallId: 'missing'}]}, 'floorPlan.openings[0].wallId'],
        [{...floor, openings: [{...floor.openings[0], offset: 2600}]}, 'túlnyúlik'],
        [{...floor, walls: [floor.walls[0], floor.walls[0]]}, 'ismétlődő azonosító'],
        [{...chair, outline: [[0, 0], [500, 500], [0, 500], [500, 0]]}, 'furniture.outline'],
    ];
    for (const [data, error] of examples) {
        const modal = await openFile(page, data);
        await modal.getByText(error, {exact: false}).waitFor();
        assert.equal(await modal.getByRole('button', {name: 'Importálás', exact: true}).isDisabled(), true);
        await modal.getByRole('button', {name: 'Mégse', exact: true}).click();
        await view(page, 'Alaprajz');
        assert.equal(await page.locator('#lakb-board [data-kind=wall]').count(), 4);
        assert.equal(await page.locator('#lakb-board [data-kind=opening]').count(), 2);
    }
}
async function replacement(page) {
    await view(page, 'Bútorozás');
    await item(page, 'Dohányzóasztal');
    await field(page, 'Forgatás (°)').fill('27');
    await acceptEdits(page);
    for (const approve of [false, true]) {
        const modal = await openFile(page, floor);
        await modal.getByLabel('Alaprajz célja').selectOption('replace');
        await modal.getByText('Érintett projekt: Mintalakás.', {exact: false}).waitFor();
        await modal.getByText('N1 · 3 bútor, 3 figyelmeztetés').waitFor();
        await modal.getByText('N2 · 3 bútor, 3 figyelmeztetés').waitFor();
        await modal.getByText('TV-állvány – az alaprajzon kívül van').first().waitFor();
        assert.equal(await page.locator('#lakb-board [data-kind=opening]').count(), 2);
        await modal.getByRole('button', {name: approve ? 'Alaprajz cseréje' : 'Mégse', exact: true}).click();
    }
    assert.equal(await page.locator('#lakb-board [data-kind=opening]').count(), 1);
    await view(page, 'Bútorozás');
    assert.equal(await page.locator('#lakb-board [data-placement-warning=true]').count(), 3);
    await item(page, 'Dohányzóasztal');
    assert.equal(await field(page, 'Forgatás (°)').inputValue(), '27');
    assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '190');
    await page.locator('#lakb-variant').selectOption({label: 'N2'});
    await item(page, 'Dohányzóasztal');
    assert.equal(await field(page, 'Forgatás (°)').inputValue(), '0');
    assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '220');
    assert.equal(await page.locator('#lakb-board [data-placement-warning=true]').count(), 3);
    await field(page, 'Y pozíció (cm)').fill('115');
    await field(page, 'X pozíció (cm)').fill('180');
    await acceptEdits(page);
    const tableWarning = await page.locator('#lakb-placement-warnings button').filter({hasText: 'Dohányzóasztal'}).innerText();
    assert.match(tableWarning, /másik bútorral átfed/);
    assert.doesNotMatch(tableWarning, /alaprajzon kívül/);
    await undo(page);
    await view(page, 'Alaprajz');
    await undo(page);
    assert.equal(await page.locator('#lakb-board [data-kind=opening]').count(), 2);
    await view(page, 'Bútorozás');
    await item(page, 'Dohányzóasztal');
    assert.equal(await field(page, 'Y pozíció (cm)').inputValue(), '250');
}
async function roundTrip(page) {
    let modal = await openFile(page, chair);
    await modal.getByText('Ellenőrizd a karfa mélységét.', {exact: false}).waitFor();
    const place = modal.getByRole('button', {name: 'Megnyitás a Bútorszerkesztőben'});
    assert.equal(await place.isDisabled(), true);
    await modal.getByRole('checkbox', {name: 'Ellenőriztem a jelölt forrásadatokat.'}).check();
    await place.click();
    assert.equal(await page.locator('#lakb-board [data-kind=furniture]').count(), 1);
    assert.equal(await field(page, 'Szélesség (cm)').inputValue(), '80');
    await field(page, 'Szélesség (cm)').fill('85');
    await acceptEdits(page);
    const single = await download(page, 'Kijelölt bútor letöltése');
    assert.deepEqual(single.outline, [[0, 0], [850, 0], [850, 300], [319, 300], [319, 600], [0, 600]]);
    await page.getByRole('button', {name: 'Elhelyezés a berendezésben'}).click();
    await page.getByRole('button', {name: 'Elhelyezés középre'}).click();

    const original = await download(page, 'Teljes projekt letöltése');
    assert.equal(original.variants.length, 2);
    assert.deepEqual(original.variants.map(v => v.furniture.find(i => i.name === 'Dohányzóasztal').position[0]), [1900, 2200]);
    assert.equal(original.variants[0].furniture[1].id, original.variants[1].furniture[1].id);
    assert.equal(original.variants[0].furniture[1].rotation, 27);
    modal = await openFile(page, original);
    await modal.getByRole('button', {name: 'Új projekt létrehozása'}).click();
    assert.equal(await page.locator('#lakb-project option').count(), 2);
    await view(page, 'Bútorozás');
    await item(page, 'Dohányzóasztal');
    assert.equal(await field(page, 'Forgatás (°)').inputValue(), '27');
    await field(page, 'Bútor neve').fill('Asztal mindkét változatban');
    await acceptEdits(page);
    await page.getByRole('button', {name: 'Minden érintett változatban'}).click();
    await page.locator('#lakb-variant').selectOption({label: 'N2'});
    await item(page, 'Asztal mindkét változatban');
    assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '220');
    await item(page, 'Importált sarokbútor');
    assert.equal(await field(page, 'Szélesség (cm)').inputValue(), '85');
    await view(page, 'Alaprajz');
    const exported = await download(page, 'Alaprajz letöltése');
    assert.deepEqual(exported.walls.map(w => w.to), original.floorPlan.walls.map(w => w.to));
    modal = await openFile(page, exported);
    await modal.getByRole('button', {name: 'Új projekt létrehozása'}).click();
    assert.equal(await page.locator('#lakb-board [data-kind=furniture]').count(), 0);
    await item(page, 'Ablak 2');
    await field(page, 'Szélesség (cm)').fill('170');
    await acceptEdits(page);
    const edited = await download(page, 'Alaprajz letöltése');
    assert.equal(edited.openings[1].width, 1700);
}

async function geometryChecks() {
    const {readDocument, exportDocument} = await import('../inventory/src/main/resources/static/lakberendezo/exchange.js');
    const {placementWarnings} = await import('../inventory/src/main/resources/static/lakberendezo/placement.js');
    const {rectangle} = await import('../inventory/src/main/resources/static/lakberendezo/geometry.js');
    const enclosure = { ...floor, openings: [], walls: [
        ...loop([[0, 0], [2500, 0], [5000, 0], [5000, 2000], [2500, 2000], [2500, 4000], [0, 4000]]),
        {id: 'partition', from: [2500, 0], to: [2500, 2000], thickness: 120},
    ]};
    const data = readDocument(enclosure).geometry;
    const furniture = [
        {id: 'outside', x: 2700, y: 2400, rotation: 12, points: rectangle(800, 400)},
        {id: 'wall', x: 2400, y: 400, rotation: 0, points: rectangle(600, 400)},
        {id: 'inside', x: 3000, y: 400, rotation: 12, points: rectangle(600, 400)},
    ];
    const lookup = (geometry, items = furniture) => placementWarnings(geometry, [{id: 'variant', furniture: items}]).get('variant');
    assert.deepEqual([...lookup(data)], [['outside', {overlap: false, outside: true}], ['wall', {overlap: true, outside: false}]]);
    assert.equal(lookup({...data, walls: data.walls.slice(0, 1)}).size, 0);
    const valid = readDocument(floor).geometry;
    valid.openings[0].offset = 2700;
    const overhang = JSON.parse(await exportDocument('floorPlan', {...valid, name: 'Test'}).text());
    assert.equal(overhang.version, 2);
    assert.equal(overhang.openings[0].overhang, true);
    assert.equal(readDocument(overhang).geometry.openings[0].offset, 2700);
}
async function checkLakberendezoExchange(browser, origin, reset = () => {}) {
    reset();
    await geometryChecks();
    const context = await browser.newContext({viewport: {width: 1330, height: 900}, acceptDownloads: true});
    try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/lakberendezo/');
        await page.getByRole('heading', {name: 'Lakberendező'}).waitFor();
        await badFiles(page);
        await replacement(page);
        await roundTrip(page);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
    reset();
    const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, acceptDownloads: true});
    try {
        const page = await mobile.newPage();
        await page.goto(origin + '/lakberendezo/');
        const file = await download(page, 'Teljes projekt letöltése');
        const modal = await openFile(page, file);
        await modal.getByRole('button', {name: 'Új projekt létrehozása'}).tap();
        assert.equal(await page.locator('#lakb-project option').count(), 2);
        assert.equal(await page.locator('#lakb-variant option').count(), 2);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    } finally { await mobile.close(); }
    console.log('OK: Lakberendező JSON validation, preview, replacement, undo and desktop/mobile export round-trip.');
}
module.exports = {checkLakberendezoExchange};
