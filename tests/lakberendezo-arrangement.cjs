const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {view, coordinates, tapPlan, labelDialog} = require('./lakberendezo.cjs');

const field = (page, name) => page.locator('#lakb-fields').getByLabel(name, {exact: true});
const button = (page, name) => page.getByRole('button', {name, exact: true});
const choose = (page, label) => page.locator('#lakb-object').selectOption({label});
const apply = page => page.locator('#lakb-fields').getByRole('button', {name: 'Alkalmazás', exact: true}).click();
const saved = page => page.locator('#lakb-save-status').getByText('A szerverre mentve.', {exact: true}).waitFor();
async function drag(page, a, b) {
    await page.locator('#lakb-board').scrollIntoViewIfNeeded();
    const from = await coordinates(page, ...a), to = await coordinates(page, ...b);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, {steps: 12});
    await page.mouse.up();
}
async function download(page, name) {
    const target = page.waitForEvent('download');
    await button(page, name).click();
    const file = await target;
    assert.equal(await file.failure(), null);
    return fs.readFile(await file.path(), 'utf8');
}
async function geometryChecks() {
    const source = '../inventory/src/main/resources/static/lakberendezo/';
    const {point, outline, rectangle, polygonDistance} = await import(source + 'geometry.js');
    const {dragFitting, openingMotion, openingAvailable, localZones, endpoint, arrangement} = await import(source + 'features.js');
    const {rooms} = await import(source + 'placement.js');
    const {newProject} = await import(source + 'project.js');
    const {exportDocument, readDocument} = await import(source + 'exchange.js');
    const {printModel, planPdf} = await import(source + 'pdf.js');
    const project = newProject('p', 'Mintaszoba', true);
    assert.equal(rooms(project)[0].area, 19.61);
    assert.equal(rooms({...project, walls: project.walls.slice(0, 3)}).length, 0);
    const layout = project.variants[0], asymmetric = layout.furniture[0];
    const start = outline(asymmetric);
    asymmetric.flipX = true;
    asymmetric.flipY = true;
    assert.notDeepEqual(outline(asymmetric), start);
    asymmetric.flipX = false;
    asymmetric.flipY = false;
    assert.deepEqual(outline(asymmetric), start);

    const legacy = openingMotion(project.openings[0], project.nodes[2], project.nodes[3]);
    const swing = openingMotion({...project.openings[0], hinge: 'end', angle: 65}, project.nodes[2], project.nodes[3]);
    assert.deepEqual(legacy[0], point(4700, 3900));
    assert.deepEqual(swing[0], point(3800, 3900));
    assert.ok(swing.at(-1).y < 3900);
    const oblique = openingMotion({type: 'door', offset: 100, width: 300, hinge: 'end', angle: 120, swing: -1},
        point(0, 0), point(300, 400));
    assert.ok(oblique.length > 10);
    assert.equal(openingAvailable({wallId: 'ab', width: 500, offset: 1700}, 5500, project.openings), false);
    assert.equal(openingAvailable({wallId: 'bc', width: 500, offset: 1700}, 3900, project.openings), true);

    const item = {id: 'chair', name: 'Szék', points: rectangle(200, 200), x: 2000, y: 200, rotation: 0};
    const single = {id: 'test', furniture: [item]};
    const fit = dragFitting(project, single, [{item, x: item.x, y: item.y}]);
    // Use the solid wall before the sample window.
    item.x = 1000;
    const againstWall = dragFitting(project, single, [{item, x: item.x, y: item.y}]);
    againstWall(point(0, -50), true);
    const contact = againstWall(point(0, -78), true);
    assert.ok(Math.abs(contact.y + 100) < .001);
    const slide = againstWall(point(30, -122), true);
    assert.ok(Math.abs(slide.y + 100) < .001 && Math.abs(slide.x - 30) < .001);
    const forced = againstWall(point(0, -180), true);
    assert.equal(forced.y, -180);
    assert.deepEqual(fit(point(0, -125), false), point(0, -125));
    const touching = rectangle(100, 100), rotated = outline({points: rectangle(100, 100), x: 100, y: 0, rotation: 0});
    assert.equal(polygonDistance(touching, rotated).overlap, false);

    const measure = {id: 'line', hidden: false, a: {kind: 'wall', target: 'ab', x: 400, y: 100, t: 400/5500, side: 1},
        b: {kind: 'furniture', target: asymmetric.id, x: 850, y: 850, u: 0, v: 0}};
    layout.measures = [measure];
    assert.deepEqual(endpoint(project, layout, measure.b), point(850, 850));
    asymmetric.flipX = true;
    assert.deepEqual(endpoint(project, layout, measure.b), point(3300, 850));
    assert.equal(endpoint(project, {...layout, furniture: []}, measure.b).missing, true);
    asymmetric.zones = [{name: 'Fiók', x: 0, y: 800, width: 500, depth: 600}];
    assert.equal(localZones(asymmetric)[0].polygon[0].x, 3300);
    layout.furniture.push({...item, x: 3000, y: 1800});
    assert.ok(arrangement(project, layout).get(asymmetric.id)?.some(x => x.includes('Fiók')));
    layout.strips = [{id: 'lane', name: 'Sáv', x: 0, y: 800, width: 2000, depth: 300}];
    project.fixtures = [{id: 'socket', type: 'outlet', wallId: 'ab', offset: 1400, side: 1, height: 300}];
    project.roomNames = [{id: 'room', name: 'Nappali', x: 2700, y: 1950}];
    project.openings[0] = {...project.openings[0], hinge: 'end', angle: 65};
    const exported = JSON.parse(await exportDocument('project', project).text());
    assert.equal(exported.version, 2);
    assert.equal(exported.variants[0].furniture[0].flipX, true);
    const imported = readDocument(exported).project;
    assert.equal(imported.openings[0].hinge, 'end');
    assert.equal(imported.variants[1].furniture[0].flipX, undefined);
    assert.equal(imported.variants[0].measures[0].b.target, asymmetric.id);
    assert.equal(imported.fixtures[0].wallId, 'ab');
    assert.equal(imported.roomNames[0].name, 'Nappali');
    assert.equal(imported.variants[0].furniture[0].zones[0].name, 'Fiók');
    assert.equal(printModel(project, layout, {scale: 20, paper: 'A4', orientation: 'portrait', content: 'layout'}).fits, false);
    const model = printModel(project, layout, {scale: 50, paper: 'A4', orientation: 'landscape', content: 'layout'});
    const pdf = await (await planPdf(model)).text();
    const bar = pdf.match(/0 0 0 RG ([\d.]+) [\d.]+ m ([\d.]+) [\d.]+ l S/);
    assert.ok(bar);
    assert.ok(Math.abs((Number(bar[2]) - Number(bar[1])) * 25.4 / 72 - 20) < .0001);
}

async function checkArrangement(browser, origin, reset) {
    await geometryChecks();
    reset();
    const context = await browser.newContext({viewport: {width: 1350, height: 960}, acceptDownloads: true});
    try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/lakberendezo/');
        await choose(page, 'Nyíló ajtó 1');
        assert.equal(await page.locator('#lakb-object option').filter({hasText: 'Sarokkanapé'}).count(), 0);
        const camera = await page.locator('#lakb-board').getAttribute('viewBox');
        await drag(page, [4250, 3900], [5500, 2500]);
        assert.equal(await page.locator('#lakb-fields [name="wall"]').inputValue(), 'bc');
        await view(page, 'Bútorozás');
        assert.equal(await page.locator('#lakb-board').getAttribute('viewBox'), camera);
        await choose(page, 'Sarokkanapé');
        const outline = page.locator('#lakb-board [data-furniture-outline="sofa"]');
        const initial = await outline.getAttribute('points');
        await button(page, 'Bal–jobb tükrözés').click();
        assert.notEqual(await outline.getAttribute('points'), initial);
        await button(page, 'Bal–jobb tükrözés').click();
        assert.equal(await outline.getAttribute('points'), initial);
        for (let i = 0; i < 4; i++) await button(page, '90° jobbra').click();
        assert.equal(await outline.getAttribute('points'), initial);
        await field(page, 'X pozíció (cm)').fill('95');
        await apply(page);
        await view(page, 'Alaprajz');
        await button(page, 'Visszavonás').click();
        await choose(page, 'Nyíló ajtó 1');
        assert.equal(await page.locator('#lakb-fields [name="wall"]').inputValue(), 'cd');
        await field(page, 'Pánt oldala').selectOption('end');
        await field(page, 'Nyitási szög (°)').fill('65');
        await apply(page);
        await page.locator('#lakb-fields [name="type-change"]').selectOption('passage');
        await apply(page);
        assert.equal(await page.locator('#lakb-board [data-door-motion]').count(), 0);
        await button(page, 'Visszavonás').click();
        assert.equal(await page.locator('#lakb-board [data-door-motion]').count(), 1);
        await page.locator('#lakb-build-type').selectOption('outlet');
        await field(page, 'Eltolás a fal elejétől (cm)').fill('120');
        await field(page, 'Magasság (cm)').fill('30');
        await apply(page);
        await choose(page, 'Dugalj 1');
        assert.equal(await field(page, 'Magasság (cm)').inputValue(), '30');

        await button(page, 'Helyiség elnevezése').click();
        await page.locator('#lakb-board').scrollIntoViewIfNeeded();
        await tapPlan(page, 2600, 1800);
        await labelDialog(page, 'Helyiség neve', 'Nappali');
        assert.equal(await page.locator('#lakb-board [data-room-area]').textContent(), 'Nappali · 19,61 m²');
        await page.locator('#lakb-build-type').selectOption('radiator');
        await field(page, 'Név').fill('Radiátor');
        await apply(page);
        await choose(page, 'Radiátor');
        assert.equal(await field(page, 'Alsó él magassága (cm)').inputValue(), '0');

        const sample = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 120; canvas.height = 80;
            const context = canvas.getContext('2d');
            context.fillStyle = '#ecead0';
            context.fillRect(0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/png').split(',')[1];
        });
        await button(page, 'Képalátét').click();
        await page.locator('#lakb-fields input[type=file]').setInputFiles({name: 'sample.png',
            mimeType: 'image/png', buffer: Buffer.from(sample, 'base64')});
        await page.locator('#lakb-board image').waitFor();
        const widthBefore = Number(await page.locator('#lakb-board image').getAttribute('width'));
        await button(page, 'Kalibrálás két ponttal').click();
        await page.locator('#lakb-board').scrollIntoViewIfNeeded();
        await tapPlan(page, 1500, 1100);
        await tapPlan(page, 2500, 1100);
        await field(page, 'Valós távolság (cm)').fill('50');
        await button(page, 'Méretarány beállítása').click();
        const widthAfter = Number(await page.locator('#lakb-board image').getAttribute('width'));
        assert.ok(Math.abs(widthAfter / widthBefore - .5) < .02);
        await field(page, 'Áttetszőség (%)').fill('30');
        await field(page, 'Helyzet rögzítése').check();
        await apply(page);
        assert.equal(await page.locator('#lakb-board image').getAttribute('opacity'), '0.3');

        await view(page, 'Bútorozás');
        await choose(page, 'Sarokkanapé');
        assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '95');
        await button(page, 'Visszavonás').click();
        await choose(page, 'Sarokkanapé');
        assert.equal(await field(page, 'X pozíció (cm)').inputValue(), '85');
        await button(page, 'Bútor rögzítése').click();
        assert.equal(await page.locator('#lakb-fields [name="rotation"]').count(), 0);
        await button(page, 'Rögzítés feloldása').click();
        await page.locator('#lakb-multi').check();
        await choose(page, 'Dohányzóasztal');
        await page.locator('#lakb-snap').uncheck();
        await drag(page, [2100, 2700], [2300, 2700]);
        let exported = JSON.parse(await download(page, 'Teljes projekt letöltése'));
        let poses = exported.variants[0].furniture;
        assert.ok(Math.abs(poses[0].position[0] - 1050) < 15);
        assert.ok(Math.abs(poses[1].position[0] - 2100) < 15);
        await button(page, 'Visszavonás').click();
        await page.locator('#lakb-compare').selectOption({label: 'N2'});
        assert.equal(await page.locator('#lakb-board').getAttribute('viewBox'), await page.locator('#lakb-compare-board').getAttribute('viewBox'));
        await page.locator('#lakb-compare').selectOption('');
        await button(page, 'Mérővonal').click();
        await tapPlan(page, 1050, 0);
        await tapPlan(page, 2100, 2700);
        assert.equal(await page.locator('#lakb-board [data-measure-line]').count(), 1);
        await button(page, 'Szabad sáv kijelölése').click();
        await tapPlan(page, 2000, 2400);
        await tapPlan(page, 2900, 2950);
        await apply(page);

        await view(page, 'Bútorszerkesztő');
        await field(page, 'Bútor neve').fill('Szekrény');
        await field(page, 'Magasság (cm)').fill('140');
        await button(page, 'Szabadon hagyandó zóna hozzáadása').click();
        await field(page, 'Zóna neve').fill('Fiók');
        await button(page, 'Mentés saját sablonként').click();
        await page.getByText('A bútorsablon mentve.').waitFor();
        await button(page, 'Elhelyezés a berendezésben').click();
        await button(page, 'Elhelyezés középre').click();
        await saved(page);
        await page.reload();
        await saved(page);
        await view(page, 'Bútorozás');
        assert.ok(await page.locator('#lakb-board [data-clearance="Fiók"]').count());
        await button(page, 'Méretarányos PDF').click();
        const notice = page.locator('#lakb-pdf-notice');
        await notice.getByText('20 mm', {exact: false}).waitFor();
        assert.ok((await download(page, 'PDF letöltése')).startsWith('%PDF-1.4'));
        exported = JSON.parse(await download(page, 'Teljes projekt letöltése'));
        assert.equal(exported.floorPlan.fixtures[0].height, 300);
        assert.equal(exported.floorPlan.underlay.locked, true);
        assert.equal(exported.floorPlan.underlay.opacity, .3);
        assert.equal(exported.floorPlan.roomNames[0].name, 'Nappali');
        assert.equal(exported.variants[0].measures.length, 1);
        assert.equal(exported.variants[0].strips.length, 1);
        assert.equal(exported.variants[0].furniture.at(-1).height, 1400);

        await button(page, 'Új projekt').click();
        await labelDialog(page, 'Új lakásprojekt', 'Másik lakás');
        await page.locator('#lakb-library select').selectOption({label: 'Szekrény'});
        await button(page, 'Sablon elhelyezése').click();
        await button(page, 'Elhelyezés középre').click();
        assert.equal(await page.locator('#lakb-board [data-kind=furniture]').count(), 1);
        assert.deepEqual(errors, []);
    } finally { await context.close(); }
    console.log('OK: LAKB-06 scoped views and undo, opening transfer, mirrored contour, grouped drag, fixtures, PDF scale, and cross-project templates.');
}

module.exports = {checkArrangement};
