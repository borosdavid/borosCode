const assert = require('node:assert/strict');

const selectedField = (page, label) => page.locator('#lakb-fields').getByLabel(label, {exact: true});
const chooseItem = (page, label) => page.locator('#lakb-object').selectOption({label});
const apply = page => page.locator('#lakb-fields').getByRole('button', {name: 'Alkalmazás', exact: true}).click();
const moveTo = (page, x, y) => coordinates(page, x, y).then(p => page.mouse.move(p.x, p.y));
const coordinateTool = page => page.locator('#lakb-board').evaluate(board => {
    const {x, y, width, height} = board.viewBox.baseVal;
    const rect = board.getBoundingClientRect();
    return {x, y, scaleX: rect.width / width, scaleY: rect.height / height, left: rect.left, top: rect.top};
});
async function coordinates(page, x, y) {
    const v = await coordinateTool(page);
    return {x: v.left + (x - v.x) * v.scaleX, y: v.top + (y - v.y) * v.scaleY};
}
async function tapPlan(page, x, y, touch = false) {
    const target = await coordinates(page, x, y);
    const pointer = touch ? page.touchscreen : page.mouse;
    await pointer[touch ? 'tap' : 'click'](target.x, target.y);
}

async function labelDialog(page, title, name) {
    const dialog = page.getByRole('dialog', {name: title});
    await dialog.getByLabel('Név', {exact: true}).fill(name);
    await dialog.getByRole('button', {name: 'Létrehozás'}).click();
    await dialog.waitFor({state: 'hidden'});
}
const view = (page, name) => page.getByRole('navigation', {name: 'Szerkesztőnézetek'}).getByRole('button', {name, exact: true}).click();
const value = (page, name) => selectedField(page, name).inputValue();

async function sharedFurnitureScope(page) {
    await view(page, 'Bútorozás');
    const layout = page.locator('#lakb-variant');
    await page.getByRole('link', {name: 'Lakberendező', exact: true}).waitFor();
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'X pozíció (cm)'), '190');
    await selectedField(page, 'X pozíció (cm)').fill('205');
    await apply(page);
    await layout.selectOption({label: 'N2'});
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'X pozíció (cm)'), '220');
    await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();
    await layout.selectOption({label: 'N1'});
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'X pozíció (cm)'), '190');
    await selectedField(page, 'Mélység (cm)').fill('65');
    await apply(page);
    const scope = page.getByRole('dialog', {name: 'Mely változatokban módosítsuk?'});
    await scope.getByRole('button', {name: 'Csak ebben'}).click();
    await scope.waitFor({state: 'hidden'});
    assert.equal(await value(page, 'Mélység (cm)'), '65');
    await layout.selectOption({label: 'N2'});
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'Mélység (cm)'), '55');
    await selectedField(page, 'Bútor neve').fill('Eldobandó név');
    await apply(page);
    await scope.getByRole('button', {name: 'Mégse'}).click();
    await scope.waitFor({state: 'hidden'});
    await chooseItem(page, 'Dohányzóasztal');
    await selectedField(page, 'Bútor neve').fill('Közös asztal');
    await selectedField(page, 'Szélesség (cm)').fill('110');
    await apply(page);
    await scope.getByRole('button', {name: 'Minden érintett változatban'}).click();
    await scope.waitFor({state: 'hidden'});
    await layout.selectOption({label: 'N1'});
    await chooseItem(page, 'Közös asztal');
    assert.equal(await value(page, 'Szélesség (cm)'), '110');
    assert.equal(await value(page, 'Mélység (cm)'), '65');
    assert.equal(await value(page, 'X pozíció (cm)'), '190');
    await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'Szélesség (cm)'), '102');
    await layout.selectOption({label: 'N2'});
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'Szélesség (cm)'), '102');
    assert.equal(await value(page, 'Mélység (cm)'), '55');

    await page.getByRole('button', {name: 'Változat másolása'}).click();
    await labelDialog(page, 'Berendezési változat másolása', 'N3');
    await layout.locator('option:checked').filter({hasText: /^N3$/}).waitFor({state: 'attached'});
    await chooseItem(page, 'Dohányzóasztal');
    assert.equal(await value(page, 'X pozíció (cm)'), '220');
}
async function wallsAndFurniture(page) {
    await view(page, 'Alaprajz');
    await chooseItem(page, 'Fal 1');
    await selectedField(page, 'Végpont X (cm)').fill('220');
    await apply(page);
    await chooseItem(page, 'Fal 2');
    assert.equal(await value(page, 'Kezdő X (cm)'), '220');
    await chooseItem(page, 'Ablak 2');
    await page.getByText('A nyílászáró túlnyúlik a rövidített falon.').waitFor();
    assert.equal(await value(page, 'Szélesség (cm)'), '180');
    await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();

    await page.getByRole('button', {name: 'Új projekt'}).click();
    await labelDialog(page, 'Új lakásprojekt', 'Geometriai próba');
    const projects = page.getByRole('combobox', {name: 'Lakásprojekt'});
    await projects.locator('option:checked').filter({hasText: /^Geometriai próba$/}).waitFor({state: 'attached'});
    await page.getByRole('button', {name: 'Fal méretekkel'}).click();
    await page.getByRole('button', {name: 'Fal hozzáadása', exact: true}).click();
    await page.getByRole('button', {name: 'Fal rajzolása'}).click();
    await tapPlan(page, 3000, 0);
    await tapPlan(page, 4500, 1700);
    assert.equal(await page.locator('#lakb-board [data-kind=wall]').count(), 2);
    await chooseItem(page, 'Fal 2');
    assert.equal(await value(page, 'Kezdő X (cm)'), '300');
    await page.getByRole('button', {name: 'Ajtó hozzáadása', exact: true}).click();
    await selectedField(page, 'Eltolás a fal elejétől (cm)').fill('30');
    await apply(page);
    assert.equal(await page.locator('#lakb-board [data-kind=opening]').count(), 1);

    await view(page, 'Bútorszerkesztő');
    for (const [label, entry] of Object.entries({
        'Bútor neve': 'Próbaszék', 'Szélesség (cm)': '40', 'Mélység (cm)': '50',
    })) await selectedField(page, label).fill(entry);
    await page.getByRole('button', {name: 'Elhelyezés a berendezésben'}).click();
    await page.getByRole('button', {name: 'Elhelyezés középre'}).click();
    await selectedField(page, 'X pozíció (cm)').fill('40');
    await selectedField(page, 'Y pozíció (cm)').fill('85');
    await apply(page);
    const wallDistance = page.locator('#lakb-board [data-measure="wall"]');
    assert.equal(await wallDistance.getAttribute('data-mm'), '750');
    await selectedField(page, 'Forgatás (°)').fill('180');
    await apply(page);
    assert.equal(await wallDistance.getAttribute('data-mm'), '750');
    await page.locator('#lakb-board').scrollIntoViewIfNeeded();
    await moveTo(page, 600, 1100);
    await page.mouse.down();
    await moveTo(page, 600, 1000);
    await page.mouse.up();
    const afterDrag = Number(await wallDistance.getAttribute('data-mm'));
    assert.ok(Math.abs(afterDrag - 650) <= 12, 'wall distance after drag: ' + afterDrag);
    const movedDistance = await wallDistance.getAttribute('data-mm');
    const beforeZoom = await page.locator('#lakb-board').getAttribute('viewBox');
    await page.getByRole('button', {name: 'Nagyítás', exact: true}).click();
    assert.notEqual(await page.locator('#lakb-board').getAttribute('viewBox'), beforeZoom);
    assert.equal(await wallDistance.getAttribute('data-mm'), movedDistance);
    await page.getByRole('button', {name: 'Visszavonás', exact: true}).click();
    await chooseItem(page, 'Próbaszék');
    assert.equal(await wallDistance.getAttribute('data-mm'), '750');
    await selectedField(page, 'Y pozíció (cm)').fill('0');
    await apply(page);
    assert.equal(await page.locator('#lakb-board [data-overlap=true]').count(), 1);

    await page.getByRole('button', {name: 'Illesztés'}).click();
    await view(page, 'Bútorszerkesztő');
    await page.getByRole('button', {name: 'Bútor rajzolása'}).click();
    for (const [x, y] of [[200, 200], [1000, 200], [1000, 400], [500, 400], [500, 600], [200, 600]]) {
        await tapPlan(page, x, y);
    }
    await page.getByRole('button', {name: 'Kontúr lezárása'}).click();
    await selectedField(page, 'Bútor neve').fill('Rajzolt sarokbútor');
    await page.getByRole('button', {name: 'Elhelyezés a berendezésben'}).click();
    await page.getByRole('button', {name: 'Elhelyezés középre'}).click();
    assert.equal(await page.locator('#lakb-object option:checked').innerText(), 'Rajzolt sarokbútor');
    await selectedField(page, 'Forgatás (°)').fill('35');
    await apply(page);
    assert.equal(await value(page, 'Forgatás (°)'), '35');
    await projects.selectOption({label: 'Mintalakás'});
    assert.equal(await page.locator('#lakb-board [data-kind="wall"]').count(), 4);
}

async function mobile(browser, origin) {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/lakberendezo/');
        await page.getByRole('heading', {name: 'Lakberendező'}).waitFor();
        await view(page, 'Bútorozás');
        await page.locator('#lakb-board').scrollIntoViewIfNeeded();
        await tapPlan(page, 2600, 2750, true);
        assert.equal(await value(page, 'X pozíció (cm)'), '190');
        const cdp = await context.newCDPSession(page);
        const first = await coordinates(page, 2200, 2650), last = await coordinates(page, 2650, 2650);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...first, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{...last, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []});
        assert.equal(await value(page, 'X pozíció (cm)'), '190');
        assert.equal(await page.getByRole('button', {name: 'Visszavonás', exact: true}).isDisabled(), true);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...first, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{...last, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        assert.ok(Number(await value(page, 'X pozíció (cm)')) > 225);
        const viewport = await page.locator('#lakb-board').getAttribute('viewBox');
        const center = await coordinates(page, 2150, 1750);
        const fingers = span => [{x: center.x - span, y: center.y, id: 1}, {x: center.x + span, y: center.y, id: 2}];
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: fingers(26)});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: fingers(55)});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        assert.notEqual(await page.locator('#lakb-board').getAttribute('viewBox'), viewport);
        await page.getByRole('button', {name: 'Vászonmozgatás'}).click();
        await page.locator('#lakb-board').scrollIntoViewIfNeeded();
        const afterZoom = await page.locator('#lakb-board').getAttribute('viewBox');
        const panStart = await coordinates(page, 2150, 1750);
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...panStart, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{...panStart, x: panStart.x + 45, id: 1}]});
        await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        assert.notEqual(await page.locator('#lakb-board').getAttribute('viewBox'), afterZoom);
        assert.ok(Number(await value(page, 'X pozíció (cm)')) > 225);
        await selectedField(page, 'X pozíció (cm)').fill('200');
        await apply(page);
        assert.equal(await value(page, 'X pozíció (cm)'), '200');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
}

async function checkLakberendezo(browser, origin, reset = () => {}) {
    reset();
    const geometry = await import('../inventory/src/main/resources/static/lakberendezo/geometry.js');
    const {point, rectangle, polygonDistance, wallContour, outline, simplePolygon, length} = geometry;
    const wall = wallContour(point(0, 0), point(3000, 0), 200);
    const chair = {points: rectangle(400, 500), rotation: 180, x: 400, y: 850};
    assert.equal(polygonDistance(outline(chair), wall).distance, 750);
    chair.y -= 100;
    assert.equal(polygonDistance(outline(chair), wall).distance, 650);
    assert.equal(polygonDistance(rectangle(30, 30), rectangle(30, 30)).overlap, true);
    assert.equal(polygonDistance(rectangle(30, 30), outline({points: rectangle(30, 30), x: 30, y: 0, rotation: 0})).overlap, false);
    assert.equal(simplePolygon([point(0, 0), point(30, 30), point(0, 30), point(30, 0)]), false);
    const diagonalWall = wallContour(point(0, 0), point(300, 400), 10);
    assert.ok(Math.abs(length(diagonalWall[0], diagonalWall[1]) - 500) < 1e-8);

    const context = await browser.newContext({viewport: {width: 1340, height: 900}});
    try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/lakberendezo/');
        await sharedFurnitureScope(page);
        await wallsAndFurniture(page);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
    reset();
    await mobile(browser, origin);
    console.log('OK: Lakberendező geometry, variant isolation, scoped edits, undo, wall junctions and mobile gestures.');
}
module.exports = {checkLakberendezo, view, coordinates, tapPlan, labelDialog};
