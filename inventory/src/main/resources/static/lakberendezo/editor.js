import {bounds, length, lerp, openingFits, point, rectangle, outline} from './geometry.js';
import {newProject, wallEnds} from './project.js';
import {cm, paint} from './board.js';
import {coordinateLimit} from './exchange.js';
import {placementWarnings, roomAt, rooms} from './placement.js';
import {arrangement, boxPolygon, dragFitting, endpoint, fixedNames, fixtureNames, floorKeys, normalizeAngle, openingAvailable,
    openingNames, rememberEndpoints, wallProjection} from './features.js';
import {cmValue, mm, optionalMm, furnitureFields, normalizedContour, scaledContour} from './studio.js';
import {bindFileControls, problemText} from './file-controls.js';
import {autosaver, newId} from './autosave.js';
import {bindPrint} from './pdf.js';

const byId = name => document.getElementById('lakb-' + name);
const board = byId('board'), projectPicker = byId('project'), variantPicker = byId('variant');
const objectPicker = byId('object'), fields = byId('fields'), status = byId('status');
const id = kind => kind === 'project' ? newId() : kind + '-' + newId();
const projects = new Map(), histories = new Map();
let project = newProject(id('project'), 'Mintalakás', true), variantId = 'n1', selection = null;
let tool = 'select', draft = [], hover = null, gesture = null;
let pendingFurniture = null, placementProblems = new Map();
let mode = 'floor', comparison = '', comparisonOnly = false, grouped = new Set(), reference = null;
let studio = {shape: {name: '', points: rectangle(1200, 600)}, history: [], templateId: null};
let measureBinding = null, openingFormTrial = null;
let templates = [], templateIssue = '', templateWrite = false, templateEpoch = 0;
const newHistory = () => ({floor: [], furnish: []});
const emptyLayout = {furniture: []}, emptyFloor = {nodes: [], walls: [], openings: []};
const currentHistory = () => mode === 'studio' ? studio.history : histories.get(project.id)[mode];
const pointers = new Map();
let camera = {x: 2600, y: 1900, scale: 12}, planCamera = camera, studioCamera = {x: 600, y: 300, scale: 4};
projects.set(project.id, project);
histories.set(project.id, newHistory());
const auth = window.AccountAuth;
const saving = autosaver(auth, document.body.dataset.lakbOwner, id => {
    if (id === project.id) updateSaveStatus();
});
let ready = false, openingProject = 0;

function updateSaveStatus() {
    const state = saving.status(project.id);
    byId('save-status').textContent = state.text;
    byId('save-retry').hidden = !state.retry;
    byId('save-reload').hidden = !state.conflict;
}

async function initialize() {
    byId('save-retry').hidden = true;
    byId('save-status').textContent = 'Projektek betöltése…';
    try {
        await saving.connect();
        const summaries = await saving.list();
        if (summaries.length) {
            const first = await saving.load(summaries[0].id);
            for (const summary of summaries) projects.set(summary.id, summary);
            projects.set(first.id, first);
            histories.set(first.id, newHistory());
            switchProject(first.id);
        }
        ready = true;
        void loadTemplates();
        byId('interactive').inert = false;
        updateSaveStatus();
    } catch (error) {
        byId('save-status').textContent = error.message;
        byId('save-retry').hidden = false;
        if (error.status === 403) auth.expired();
    }
}

async function openSaved(value, replace = false) {
    const request = ++openingProject;
    if (!replace && projects.get(value)?.variants) {
        switchProject(value);
        return;
    }
    byId('interactive').inert = true;
    try {
        const loaded = await saving.load(value);
        if (request !== openingProject) return;
        projects.set(value, loaded);
        histories.set(value, newHistory());
        switchProject(value);
    } catch (error) {
        if (request === openingProject) {
            projectPicker.value = project.id;
            announce(error.message, true);
            if (error.status === 403) auth.expired();
        }
    } finally {
        if (request === openingProject) byId('interactive').inert = false;
    }
}

const variant = () => project.variants.find(v => v.id === variantId);
const roundPoint = p => point(Math.round(p.x), Math.round(p.y));
const inputLimit = coordinateLimit / 10;
const clampCoordinate = value => Math.max(-coordinateLimit, Math.min(coordinateLimit, Math.round(value)));

function announce(message, error = false) {
    status.dataset.error = error;
    status.textContent = message;
}
const activeBoard = () => comparisonOnly ? byId('compare-board') : board;
function view() {
    const rect = activeBoard().getBoundingClientRect();
    const width = Math.max(1, rect.width) * camera.scale, height = Math.max(1, rect.height) * camera.scale;
    return {scale: camera.scale, width, height, x: camera.x - width / 2, y: camera.y - height / 2};
}
function fromScreen(screen) {
    const rect = activeBoard().getBoundingClientRect(), shown = view();
    return point(shown.x + (screen.x - rect.left) * shown.scale, shown.y + (screen.y - rect.top) * shown.scale);
}
function screenPoint(event) {
    return point(event.clientX, event.clientY);
}
function draw() {
    const pending = pendingFurniture && hover ? furnitureAt(hover) : null;
    const shown = view(), compare = mode === 'furnish' && project.variants.find(v => v.id === comparison);
    const other = new Map(compare ? compare.furniture.map(item => [item.id, item]) : []);
    const changed = compare ? new Set(variant().furniture.filter(item =>
        JSON.stringify(item) !== JSON.stringify(other.get(item.id))).map(item => item.id)) : new Set();
    if (mode === 'studio') {
        const item = {...studio.shape, x: 0, y: 0, rotation: 0, id: 'studio'};
        paint(board, emptyFloor, {furniture: [item]}, null, shown, draft, hover, new Map(), null, {mode});
        return;
    }
    const shownPlan = openingFormTrial && mode === 'floor' && !gesture ? openingFormTrial.plan : project;
    const layout = mode === 'floor' ? {furniture: variant().furniture} : variant();
    const warnings = gesture?.kind === 'drag' ? warningsFor(layout) : placementProblems;
    const overlap = paint(board, shownPlan, layout, selection, shown, draft, hover, warnings, pending, {
        mode, group: grouped, showFurniture: mode !== 'floor' || byId('show-furniture').checked, reference,
        trial: gesture?.trial ?? openingFormTrial, changed,
    });
    board.dataset.overlap = String(overlap);
    if (compare) {
        const original = new Map(variant().furniture.map(item => [item.id, item]));
        const changedOther = new Set(compare.furniture.filter(item =>
            JSON.stringify(original.get(item.id)) !== JSON.stringify(item)).map(item => item.id));
        paint(byId('compare-board'), project, compare, null, shown, [], null, warningsFor(compare), null,
            {mode: 'furnish', changed: changedOther});
    }
}
function fit() {
    const points = mode === 'studio' ? [...studio.shape.points, ...(studio.shape.zones ?? []).flatMap(boxPolygon)] :
        [...project.nodes, ...variant().furniture.flatMap(outline), ...(project.fixed ?? []).flatMap(boxPolygon),
            ...(project.underlay ? boxPolygon(project.underlay) : [])];
    if (!points.length) points.push(point(0, 0), point(5500, 3900));
    const {min, max, width, height} = bounds(points);
    const rect = activeBoard().getBoundingClientRect();
    camera = {x: (min.x + max.x) / 2, y: (min.y + max.y) / 2,
        scale: Math.max(2, (width + 800) / Math.max(1, rect.width), (height + 800) / Math.max(1, rect.height))};
    draw();
}
function zoomAt(screen, anchor, scale) {
    const rect = activeBoard().getBoundingClientRect();
    camera.scale = Math.min(10000, Math.max(.8, scale));
    camera.x = anchor.x - (screen.x - rect.left - rect.width / 2) * camera.scale;
    camera.y = anchor.y - (screen.y - rect.top - rect.height / 2) * camera.scale;
    draw();
}
function zoom(factor) {
    const rect = activeBoard().getBoundingClientRect(), center = point(rect.left + rect.width / 2, rect.top + rect.height / 2);
    zoomAt(center, fromScreen(center), camera.scale * factor);
}
function toolState() {
    for (const button of document.querySelectorAll('button[data-tool]')) {
        button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    board.dataset.tool = tool;
    byId('finish').hidden = tool !== 'polygon';
    byId('finish').disabled = draft.length < 3;
    byId('cancel-draft').hidden = draft.length === 0 && !['place', 'measure', 'strip', 'zone', 'room', 'calibrate', 'underlay'].includes(tool);
    byId('place-center').hidden = tool !== 'place';
    byId('undo').disabled = currentHistory().length === 0;
    byId('instruction').textContent = ({
        select: ({floor: 'Válassz falat, nyílászárót vagy épületelemet.', furnish: 'Válassz bútort vagy referenciát.', studio: 'Add meg a méreteket vagy rajzolj kontúrt.'})[mode],
        pan: 'Húzd a vásznat. Két ujjal nagyíthatsz.',
        wall: draft.length ? 'Jelöld ki a fal másik végpontját.' : 'Jelöld ki a fal első végpontját.',
        polygon: 'Jelöld ki sorban a bútor sarkait, majd zárd le a kontúrt.',
        zone: draft.length ? 'Jelöld a zóna szemközti sarkát.' : 'Jelöld a zóna első sarkát.',
        measure: draft.length ? 'Válaszd ki a mérővonal másik pontját.' : 'Válassz egy pontot, falélt vagy bútort.',
        strip: draft.length ? 'Jelöld a sáv szemközti sarkát.' : 'Jelöld a sáv egyik sarkát.',
        room: 'Koppints a helyiség belsejére.',
        calibrate: draft.length ? 'Jelöld az ismert távolság másik végpontját.' : 'Jelöld az ismert távolság első végpontját.',
        underlay: 'Húzd a kép alátétet az új helyére.',
        place: pendingFurniture ? `Jelöld ki a bútor helyét az alaprajzon. ${pendingFurniture.name}` : '',
    })[tool];
}
function setTool(next) {
    tool = next;
    openingFormTrial = null;
    measureBinding = null;
    if (next !== 'place') pendingFurniture = null;
    draft = [];
    hover = null;
    toolState();
    draw();
}
function commit(change, before = structuredClone(project), refit = false) {
    const scope = mode;
    const history = currentHistory();
    rememberEndpoints(project);
    change();
    rememberEndpoints(project);
    const data = scope === 'floor' ? Object.fromEntries(floorKeys.map(key => [key, before[key]])) : before.variants;
    history.push({data, refit});
    refresh();
    saving.queue(project);
}
function undo() {
    const history = currentHistory();
    if (!history.length) return;
    cancelGesture();
    if (mode === 'studio') {
        studio.shape = history.pop();
        refresh();
        fit();
        return;
    }
    const {data, refit} = history.pop();
    if (mode === 'floor') {
        for (const key of floorKeys) {
            if (data[key] === undefined) delete project[key];
            else project[key] = data[key];
        }
    } else project.variants = data;
    rememberEndpoints(project);
    selection = null;
    grouped.clear();
    if (tool === 'place') setTool('select');
    announce('Az előző állapot visszaállt.');
    refresh();
    if (refit) fit();
    saving.queue(project);
}
function options(picker, records, current) {
    picker.replaceChildren(...records.map(({value, label}) => new Option(label, value, false, value === current)));
}
const collections = {wall: 'walls', opening: 'openings', fixed: 'fixed', fixture: 'fixtures',
    furniture: 'furniture', measure: 'measures', strip: 'strips'};
function getSelected() {
    const {kind, id} = selection ?? {};
    if (!kind || !collections[kind]) return null;
    const owner = ['furniture', 'measure', 'strip'].includes(kind) ? variant() : project;
    return owner[collections[kind]]?.find(item => item.id === id);
}
function warningsFor(layout) {
    const current = placementWarnings(project, [layout]).get(layout.id);
    for (const [id, messages] of arrangement(project, layout)) {
        current.set(id, {...current.get(id), messages});
    }
    return current;
}
function updateComparison() {
    const layout = mode === 'furnish' && project.variants.find(v => v.id === comparison && v.id !== variantId);
    if (!layout) {
        comparison = '';
        comparisonOnly = false;
    }
    byId('boards').classList.toggle('is-comparing', Boolean(layout));
    byId('boards').classList.toggle('compare-only', comparisonOnly);
    byId('compare-pane').hidden = byId('main-caption').hidden = !layout;
    byId('toggle-comparison').hidden = !layout || !matchMedia('(max-width: 720px)').matches;
    byId('toggle-comparison').textContent = comparisonOnly ? 'Aktív változat mutatása' : 'Másik változat mutatása';
    if (layout) {
        byId('main-caption').textContent = variant().name;
        byId('compare-caption').textContent = layout.name;
    }
}
function refresh() {
    openingFormTrial = null;
    if (!variant()) variantId = project.variants[0].id;
    if (!getSelected()) selection = null;
    const layout = variant();
    options(projectPicker, [...projects.values()].map(p => ({value: p.id, label: p.name})), project.id);
    options(variantPicker, project.variants.map(v => ({value: v.id, label: v.name})), variantId);
    updateComparison();
    options(byId('compare'), [{value: '', label: 'Kikapcsolva'}, ...project.variants.filter(v => v.id !== variantId)
        .map(v => ({value: v.id, label: v.name}))], comparison);
    const entries = (items, kind, description) => (items ?? []).map((item, index) =>
        ({value: kind + ':' + item.id, label: description(item, index + 1)}));
    const walls = entries(project.walls, 'wall', (_, index) => 'Fal ' + index);
    const fixtures = entries(project.fixtures, 'fixture', (item, index) => fixtureNames[item.type] + ' ' + index);
    const selectable = mode === 'floor' ? [...walls, ...entries(project.openings, 'opening', (o, i) => openingNames[o.type] + ' ' + i),
        ...entries(project.fixed, 'fixed', item => item.name), ...fixtures] : [...entries(layout.furniture, 'furniture', f => f.name),
        ...walls, ...fixtures, ...entries(layout.measures, 'measure', (_, i) => 'Mérővonal ' + i),
        ...entries(layout.strips, 'strip', strip => strip.name)];
    options(objectPicker, [{value: '', label: 'Válassz elemet'}, ...selectable], selection ? selection.kind + ':' + selection.id : '');
    for (const control of document.querySelectorAll('[data-views]')) control.hidden = !control.dataset.views.split(' ').includes(mode);
    for (const control of document.querySelectorAll('[data-view]')) control.setAttribute('aria-pressed', String(control.dataset.view === mode));
    byId('room-status').hidden = mode !== 'floor' || !project.walls.length || rooms(project).some(room => room.area !== null);
    byId('new-variant').hidden = mode !== 'furnish';
    byId('import').hidden = mode === 'furnish';
    document.querySelector('[data-export="floorPlan"]').hidden = mode !== 'floor';
    const exportFurniture = document.querySelector('[data-export="furniture"]');
    exportFurniture.hidden = mode !== 'studio';
    exportFurniture.disabled = !studio.shape.name;
    const list = byId('placement-warnings');
    placementProblems = mode === 'furnish' ? warningsFor(layout) : new Map();
    list.replaceChildren();
    list.hidden = placementProblems.size === 0;
    for (const item of layout.furniture) {
        const warning = placementProblems.get(item.id);
        if (!warning) continue;
        const row = document.createElement('li');
        row.append(button(`${item.name} – ${problemText(warning)}`, () => select('furniture', item.id)));
        list.append(row);
    }
    renderLibrary();
    inspect();
    toolState();
    draw();
}
function select(kind, idValue, toggle = false) {
    if (kind === 'furniture' && toggle) {
        if (grouped.has(idValue)) grouped.delete(idValue);
        else grouped.add(idValue);
        selection = grouped.has(idValue) ? {kind, id: idValue} :
            (grouped.size ? {kind, id: [...grouped].at(-1)} : null);
    } else {
        if (kind === 'wall' && mode === 'furnish') reference = idValue;
        else grouped = new Set(kind === 'furniture' ? [idValue] : []);
        selection = kind ? {kind, id: idValue} : null;
    }
    refresh();
}
function switchMode(next) {
    if (next === mode) return;
    cancelGesture();
    if (mode === 'studio') studioCamera = camera;
    else planCamera = camera;
    mode = next;
    camera = mode === 'studio' ? studioCamera : planCamera;
    grouped.clear();
    selection = null;
    setTool('select');
    refresh();
}
function button(label, fn, className = '') {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = className;
    control.textContent = label;
    control.addEventListener('click', fn);
    return control;
}
function label(name, control, wide = false) {
    const row = document.createElement('label');
    row.className = wide ? 'wide' : '';
    row.append(name, control);
    return row;
}
function input(name, field, value, {type = 'number', min = -inputLimit, max = inputLimit, wide = false, required = true, maxLength = 80} = {}) {
    const control = document.createElement('input');
    control.name = field;
    control.type = type;
    control.required = required;
    control.value = value;
    if (type === 'number') {
        control.inputMode = 'decimal';
        control.step = 'any';
        control.min = min;
        control.max = max;
    } else {
        control.maxLength = maxLength;
    }
    return label(name, control, wide);
}
function paragraph(value, className = '') {
    const node = document.createElement('p');
    node.className = className;
    node.textContent = value;
    return node;
}
function form(heading, submit) {
    const form = document.createElement('form'), title = document.createElement('h3');
    title.className = 'wide';
    title.textContent = heading;
    form.append(title);
    form.addEventListener('submit', event => {
        event.preventDefault();
        announce('');
        const data = new FormData(form);
        try {
            submit(data);
        } catch (error) {
            announce(error.message, true);
        }
    });
    openingFormTrial = null;
    fields.replaceChildren(form);
    return form;
}
function applyButton(form, text = 'Alkalmazás') {
    const control = document.createElement('button');
    control.type = 'submit';
    control.textContent = text;
    form.append(control);
}
function wallInput(wall = null) {
    const [a, b] = wall ? wallEnds(project, wall) : [point(0, 0), point(3000, 0)];
    const editor = form(wall ? 'Fal' : 'Új fal méretekkel', data => {
        const first = point(mm(data, 'start-x'), mm(data, 'start-y'));
        const last = point(mm(data, 'end-x'), mm(data, 'end-y'));
        const thickness = mm(data, 'thickness');
        if (length(first, last) < 1) throw new Error('A fal két végpontja legyen különböző.');
        if (!wall) {
            addWall(first, last, thickness);
            return;
        }
        const positions = new Map([[wall.start, first], [wall.end, last]]);
        const collapsesWall = project.walls.some(other => {
            const [start, end] = wallEnds(project, other);
            return length(positions.get(start.id) ?? start, positions.get(end.id) ?? end) < 1;
        });
        if (collapsesWall) throw new Error('A módosítás egy kapcsolódó falat túl rövidre húzna.');
        commit(() => {
            Object.assign(a, first);
            Object.assign(b, last);
            wall.thickness = thickness;
        });
    });
    editor.append(input('Kezdő X (cm)', 'start-x', cmValue(a.x)), input('Kezdő Y (cm)', 'start-y', cmValue(a.y)),
        input('Végpont X (cm)', 'end-x', cmValue(b.x)), input('Végpont Y (cm)', 'end-y', cmValue(b.y)),
        input('Falvastagság (cm)', 'thickness', cmValue(wall?.thickness ?? 200), {min: .1, max: 500}),
        paragraph('Falhossz: ' + cm(length(a, b)), 'wide'));
    applyButton(editor, wall ? 'Alkalmazás' : 'Fal hozzáadása');
    if (!wall) return;
    for (const [type, name] of Object.entries(openingNames)) {
        editor.append(button((type === 'door' ? 'Ajtó' : name) + ' hozzáadása', () => openingInput(wall, null, type)));
    }
    editor.append(button('Fal törlése', () => commit(() => {
        project.walls = project.walls.filter(w => w.id !== wall.id);
        project.openings = project.openings.filter(o => o.wallId !== wall.id);
        project.fixtures = (project.fixtures ?? []).filter(f => f.wallId !== wall.id);
        project.nodes = project.nodes.filter(n => project.walls.some(w => w.start === n.id || w.end === n.id));
    })));
    const invalid = project.openings.some(o => o.wallId === wall.id && !openingFits(o, length(a, b)));
    if (invalid) editor.append(paragraph('A falon van olyan nyílászáró, amely már nem fér el.', 'wide warning'));
}
function fieldSelect(title, name, entries, value) {
    const select = document.createElement('select');
    select.name = name;
    select.setAttribute('aria-label', title);
    options(select, entries.map(([value, label]) => ({value: String(value), label})), String(value));
    return label(title, select, true);
}
function wallOptions() {
    return project.walls.map((wall, index) => [wall.id, 'Fal ' + (index + 1)]);
}
function openingInput(wall, opening, type = opening?.type) {
    const size = length(...wallEnds(project, wall));
    const labelText = openingNames[type];
    function readValues(data) {
        const target = project.walls.find(w => w.id === data.get('wall'));
        const values = {id: opening?.id ?? id('opening'), type, wallId: target.id,
            offset: mm(data, 'offset'), width: mm(data, 'width')};
        if (type === 'door') Object.assign(values, {swing: Number(data.get('swing')), hinge: data.get('hinge'),
            angle: Number(data.get('angle'))});
        if (type === 'sliding' || type === 'folding') Object.assign(values, {motionSide: Number(data.get('motionSide')), travel: mm(data, 'travel')});
        const base = optionalMm(data, 'base');
        if (base !== undefined) values.base = base;
        return {target, values};
    }
    const editor = form(opening ? labelText : 'Új ' + labelText.toLowerCase(), data => {
        const {target, values} = readValues(data);
        if (!openingAvailable(values, length(...wallEnds(project, target)), project.openings)) {
            throw new Error('A nyílászáró nem fér el vagy másik nyílást fed.');
        }
        commit(() => {
            if (opening) project.openings[project.openings.indexOf(opening)] = values;
            else project.openings.push(values);
            selection = {kind: 'opening', id: values.id};
        });
    });
    editor.append(fieldSelect('Fal', 'wall', wallOptions(), wall.id),
        input('Eltolás a fal elejétől (cm)', 'offset', cmValue(opening?.offset ?? 0), {min: 0, max: 3 * inputLimit}),
        input('Szélesség (cm)', 'width', cmValue(opening?.width ?? Math.floor(Math.min(size, type === 'window' ? 1200 : 900))),
            {min: .1, max: 3 * inputLimit}), input(type === 'window' ? 'Párkánymagasság (cm)' : 'Nyílás alsó széle (cm)',
            'base', cmValue(opening?.base), {min: 0, required: false}));
    if (type === 'door') editor.append(
        fieldSelect('Pánt oldala', 'hinge', [['start', 'Nyílás kezdete'], ['end', 'Nyílás vége']], opening?.hinge ?? 'start'),
        fieldSelect('Nyitás iránya', 'swing', [[1, 'A fal iránya szerinti jobb oldal'], [-1, 'A fal iránya szerinti bal oldal']], opening?.swing ?? 1),
        input('Nyitási szög (°)', 'angle', opening?.angle ?? 90, {min: 1, max: 180}));
    if (type === 'sliding' || type === 'folding') editor.append(fieldSelect(type === 'sliding' ? 'Eltolás oldala' : 'Összecsukás oldala',
        'motionSide', [[1, type === 'sliding' ? 'Fal vége felé' : 'A nyílás végéhez'],
            [-1, type === 'sliding' ? 'Fal kezdete felé' : 'A nyílás kezdetéhez']], opening?.motionSide ?? 1),
        input('Mozgás helyigénye (cm)', 'travel', cmValue(opening?.travel ?? 900), {min: .1}));
    function preview() {
        if (mode !== 'floor' || !editor.isConnected) return;
        const {target, values} = readValues(new FormData(editor));
        const [a, b] = wallEnds(project, target), size = length(a, b);
        const accepted = openingAvailable(values, size, project.openings);
        const plan = accepted ? {...project, openings: [...project.openings.filter(o => o.id !== values.id), values]} : project;
        openingFormTrial = {plan, accepted, a: lerp(a, b, values.offset / size), b: lerp(a, b, (values.offset + values.width) / size),
            label: accepted ? cm(values.offset) : 'A nyílászáró nem fér el'};
        draw();
    }
    editor.addEventListener('change', event => { if (event.target.name !== 'type-change') preview(); });
    applyButton(editor);
    if (opening) {
        editor.append(button('Nyílászáró törlése', () => commit(() => {
            project.openings = project.openings.filter(o => o.id !== opening.id);
        })));
        if (opening.type !== 'window') editor.append(fieldSelect('Típus módosítása', 'type-change', Object.entries(openingNames), type));
        editor.elements['type-change']?.addEventListener('change', event => {
            openingInput(wall, opening, event.target.value);
            fields.querySelector('form').querySelector('[name="offset"]').dispatchEvent(new Event('change', {bubbles: true}));
        });
        if (!openingFits(opening, size)) editor.append(paragraph('A nyílászáró túlnyúlik a rövidített falon.', 'wide warning'));
    }
}

function furnitureInput(item) {
    const locked = item.locked, original = bounds(item.points);
    const editor = form(item.name, data => {
        const name = String(data.get('name')).trim();
        const width = mm(data, 'width'), depth = mm(data, 'depth');
        const pose = locked ? {} : {x: mm(data, 'x'), y: mm(data, 'y'), rotation: normalizeAngle(Number(data.get('rotation')))};
        if (!name) throw new Error('Adj nevet a bútornak.');
        const elevation = optionalMm(data, 'item-height'), note = String(data.get('note')).trim(), url = String(data.get('url')).trim();
        if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('HTTP vagy HTTPS terméklinket adj meg.');
        const shared = name !== item.name || width !== original.width || depth !== original.height || elevation !== item.height;
        const previousName = item.name, previousHeight = item.height;
        const related = project.variants.flatMap(v => v.furniture.filter(f => f.id === item.id));
        const save = all => {
            const updates = (all ? related : [item]).map(target => {
                const size = bounds(target.points);
                const w = width !== original.width ? width : size.width;
                const d = depth !== original.height ? depth : size.height;
                return {target, points: scaledContour(target.points, w, d)};
            });
            commit(() => {
                Object.assign(item, pose);
                if (note) item.note = note;
                else delete item.note;
                if (url) item.url = url;
                else delete item.url;
                for (const {target, points} of updates) {
                    if (shared && name !== previousName) target.name = name;
                    if (elevation !== previousHeight) {
                        if (elevation === undefined) delete target.height;
                        else target.height = elevation;
                    }
                    target.points = points;
                }
            });
        };
        if (shared && related.length > 1) askScope(save);
        else save(false);
    });
    const edit = changes => commit(() => Object.assign(item, changes));
    editor.append(input('Bútor neve', 'name', item.name, {type: 'text', wide: true}),
        input('Szélesség (cm)', 'width', cmValue(original.width), {min: .1}),
        input('Mélység (cm)', 'depth', cmValue(original.height), {min: .1}),
        input('Magasság (cm)', 'item-height', cmValue(item.height), {min: .1, required: false}),
        input('Megjegyzés', 'note', item.note ?? '', {type: 'text', wide: true, required: false, maxLength: 500}),
        input('Terméklink', 'url', item.url ?? '', {type: 'url', wide: true, required: false, maxLength: 500}));
    if (!locked) editor.append(input('X pozíció (cm)', 'x', cmValue(item.x)),
        input('Y pozíció (cm)', 'y', cmValue(item.y)), input('Forgatás (°)', 'rotation', item.rotation, {min: -360, max: 360}));
    applyButton(editor);
    editor.append(button(locked ? 'Rögzítés feloldása' : 'Bútor rögzítése', () => edit({locked: !locked})));
    if (!locked) {
        editor.append(button('90° balra', () => edit({rotation: normalizeAngle(item.rotation - 90)})),
            button('90° jobbra', () => edit({rotation: normalizeAngle(item.rotation + 90)})),
            button('Bal–jobb tükrözés', () => edit({flipX: !item.flipX})),
            button('Elöl–hátul tükrözés', () => edit({flipY: !item.flipY})));
        const align = button('Párhuzamos igazítás a referenciafalhoz', () => {
            const wall = project.walls.find(w => w.id === reference);
            if (!wall) return;
            const [a, b] = wallEnds(project, wall);
            edit({rotation: normalizeAngle(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI)});
        }, 'wide');
        align.disabled = !reference;
        editor.append(align);
    }
    if (!locked) editor.append(button('Bútor törlése', () => commit(() => {
        variant().furniture = variant().furniture.filter(f => f.id !== item.id);
        grouped.delete(item.id);
    })));
    editor.append(button('Másolat megnyitása a Bútorszerkesztőben', () => {
        openStudio(shapeOf(item));
    }, 'wide'));
    addPositionControls(editor);
}

function inspect() {
    if (mode === 'studio') {
        furnitureFields(studio.shape, {form, input, label, button, applyButton, apply: updateStudio, save: saveTemplate, place: preparePlacement});
        return;
    }
    const item = getSelected();
    fields.replaceChildren(paragraph('Válassz elemet a rajzon vagy a listából.'));
    if (!item) return;
    if (mode === 'floor') {
        if (selection.kind === 'wall') wallInput(item);
        if (selection.kind === 'opening') openingInput(project.walls.find(w => w.id === item.wallId), item);
        if (selection.kind === 'fixed') boxForm('fixed', item.type, item);
        if (selection.kind === 'fixture') fixtureForm(item.type, item);
    } else if (selection.kind === 'furniture') furnitureInput(item);
    else if (selection.kind === 'measure') measureForm(item);
    else if (selection.kind === 'strip') boxForm('strips', '', item);
    else if (selection.kind === 'wall') {
        fields.replaceChildren(paragraph('A kiválasztott fal az igazítás referenciája.'));
        if (grouped.size) {
            const editor = form('Kijelölt bútorok', () => {});
            addPositionControls(editor);
        }
    } else if (selection.kind === 'fixture') {
        fields.replaceChildren(paragraph(fixtureNames[item.type] + (item.height === undefined ? '' : ' · ' + cm(item.height))));
    }
}
function shapeOf(item) {
    const {name, points, height, zones, note, url} = item;
    return structuredClone({name, points, ...(height === undefined ? {} : {height}),
        ...(zones === undefined ? {} : {zones}), ...(note ? {note} : {}), ...(url ? {url} : {})});
}
function openStudio(shape = {name: '', points: rectangle(1200, 600)}, templateId = null) {
    studio = {shape: shapeOf(shape), history: [], templateId};
    switchMode('studio');
    setTool('select');
    refresh();
    fit();
}
function updateStudio(shape) {
    if (JSON.stringify(shape) !== JSON.stringify(studio.shape)) {
        studio.history.push(studio.shape);
        studio.shape = shape;
    }
    setTool('select');
    refresh();
    fit();
}
function preparePlacement(shape) {
    switchMode('furnish');
    pendingFurniture = shapeOf(shape);
    setTool('place');
    refresh();
    announce('Jelöld ki a bútor helyét.');
}
const templateEndpoint = 'lakberendezo/projects/templates';
const templateHeaders = () => ({'X-Otthontar-User': document.body.dataset.lakbOwner});
async function loadTemplates() {
    const epoch = ++templateEpoch;
    try {
        const records = await auth.api(templateEndpoint, {headers: templateHeaders()});
        if (epoch !== templateEpoch) return;
        templates = records;
        templateIssue = '';
    } catch (error) {
        if (epoch !== templateEpoch) return;
        templateIssue = 'A sablonok betöltése nem sikerült: ' + error.message;
    }
    renderLibrary();
}
async function saveTemplate(shape) {
    if (templateWrite) return;
    templateWrite = true;
    const draft = studio, key = draft.templateId ??= newId();
    try {
        const saved = await auth.api(templateEndpoint + '/' + key, {method: 'PUT',
            headers: {...templateHeaders(), 'Content-Type': 'application/json'}, body: JSON.stringify(shape)});
        templateEpoch++;
        templateIssue = '';
        templates = [...templates.filter(t => t.id !== key), saved];
        announce('A bútorsablon mentve.');
        renderLibrary();
    } catch (error) {
        announce(error.message, true);
    } finally {
        templateWrite = false;
    }
}
async function deleteTemplate(template) {
    if (!confirm('Törlöd a sablont? ' + template.shape.name)) return;
    try {
        await auth.api(templateEndpoint + '/' + template.id, {method: 'DELETE', headers: templateHeaders()});
        templateEpoch++;
        if (studio.templateId === template.id) studio.templateId = null;
        templates = templates.filter(t => t.id !== template.id);
        renderLibrary();
    } catch (error) {
        announce(error.message, true);
    }
}
function renderLibrary() {
    const library = byId('library');
    library.replaceChildren();
    if (mode === 'floor') return;
    if (templateIssue) library.append(paragraph(templateIssue, 'warning'), button('Sablonok újratöltése', loadTemplates));
    if (templates.length) {
        const picker = document.createElement('select');
        options(picker, [{value: '', label: 'Válassz sablont'}, ...templates.map(t => ({value: t.id, label: t.shape.name}))],
            studio.templateId ?? '');
        const action = button(mode === 'studio' ? 'Sablon megnyitása' : 'Sablon elhelyezése', () => {
            const template = templates.find(t => t.id === picker.value);
            if (!template) return;
            if (mode === 'studio') openStudio(template.shape, template.id);
            else preparePlacement(template.shape);
        });
        library.append(label('Saját bútorsablonok', picker), action);
        if (mode === 'studio') library.append(button('Sablon törlése', () => {
            const template = templates.find(t => t.id === picker.value);
            if (template) void deleteTemplate(template);
        }));
    }
    if (mode !== 'furnish') return;
    library.append(button('Új bútor a Bútorszerkesztőben', () => openStudio()));
    const items = variant().furniture;
    if (!items.length) return;
    const summary = new Map(), list = document.createElement('div'), heading = document.createElement('h3');
    heading.textContent = 'Bútorlista · ' + variant().name;
    list.className = 'lakb-list';
    for (const item of items) {
        const {width, height} = bounds(item.points), dimensions = cm(width) + ' × ' + cm(height) +
            (item.height ? ' × ' + cm(item.height) : '');
        const key = item.name + ' · ' + dimensions;
        const family = summary.get(key) ?? [];
        summary.set(key, [...family, item]);
        const control = button(key + ' · 1 db' + (item.note ? ' · ' + item.note : '') + (item.locked ? ' · rögzítve' : ''),
            event => select('furniture', item.id, byId('multi').checked || event.shiftKey || event.metaKey || event.ctrlKey));
        control.setAttribute('aria-pressed', grouped.has(item.id));
        list.append(control);
        if (item.url) {
            const link = document.createElement('a');
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = item.name + ' · termékoldal';
            list.append(link);
        }
    }
    for (const [name, items] of summary) if (items.length > 1) {
        list.append(button(items.length + ' db · ' + name, () => {
            grouped = new Set(items.map(item => item.id));
            selection = {kind: 'furniture', id: items[0].id};
            refresh();
        }));
    }
    library.append(heading, list);
}

function boxForm(collection, type, item = null) {
    const isFixed = collection === 'fixed', owner = isFixed ? project : variant();
    const name = isFixed ? fixedNames[type] : 'Szabadon tartandó sáv';
    const editor = form(name, data => {
        const value = {id: item?.id ?? id(collection), name: String(data.get('name')).trim(),
            x: mm(data, 'x'), y: mm(data, 'y'), width: mm(data, 'width'), depth: mm(data, 'depth')};
        if (!value.name) throw new Error('Adj nevet az elemnek.');
        if (isFixed) {
            value.type = type;
            value.shape = data.get('shape');
            const base = optionalMm(data, 'base');
            if (base !== undefined) value.base = base;
        }
        commit(() => {
            const items = owner[collection] ??= [];
            if (item && items.includes(item)) items[items.indexOf(item)] = value;
            else items.push(value);
            selection = {kind: isFixed ? 'fixed' : 'strip', id: value.id};
        });
    });
    editor.append(input('Név', 'name', item?.name ?? name, {type: 'text', wide: true}),
        input('X pozíció (cm)', 'x', cmValue(item?.x ?? Math.round(camera.x))),
        input('Y pozíció (cm)', 'y', cmValue(item?.y ?? Math.round(camera.y))),
        input('Szélesség (cm)', 'width', cmValue(item?.width ?? 800), {min: .1}),
        input('Mélység (cm)', 'depth', cmValue(item?.depth ?? 400), {min: .1}));
    if (isFixed) editor.append(fieldSelect('Kontúr alakja', 'shape', [['rectangle', 'Téglalap'], ['ellipse', 'Ellipszis']],
        item?.shape ?? (type === 'column' ? 'ellipse' : 'rectangle')),
        input('Alsó él magassága (cm)', 'base', cmValue(item ? item.base : 0), {min: 0, required: false}));
    applyButton(editor);
    if (item && owner[collection]?.includes(item)) editor.append(button('Elem törlése', () => commit(() => {
        owner[collection] = owner[collection].filter(o => o.id !== item.id);
    })));
}

function fixtureForm(type, item = null) {
    if (!project.walls.length) return announce('A csatlakozó elhelyezéséhez előbb rajzolj falat.', true);
    const editor = form(fixtureNames[type], data => {
        const wall = project.walls.find(w => w.id === data.get('wall')), offset = mm(data, 'offset');
        if (offset > length(...wallEnds(project, wall))) throw new Error('Az eltolás túlnyúlik a falon.');
        const height = optionalMm(data, 'height');
        const value = {id: item?.id ?? id('fixture'), type, wallId: wall.id, offset, side: Number(data.get('side')),
            ...(height === undefined ? {} : {height})};
        commit(() => {
            const fixtures = project.fixtures ??= [];
            if (item) fixtures[fixtures.indexOf(item)] = value;
            else fixtures.push(value);
            selection = {kind: 'fixture', id: value.id};
        });
    });
    editor.append(fieldSelect('Fal', 'wall', wallOptions(), item?.wallId ?? project.walls[0].id),
        fieldSelect('Fal oldala', 'side', [[1, 'Jobb oldal'], [-1, 'Bal oldal']], item?.side ?? 1),
        input('Eltolás a fal elejétől (cm)', 'offset', cmValue(item?.offset ?? 0), {min: 0, max: 3 * inputLimit}),
        input('Magasság (cm)', 'height', cmValue(item?.height), {min: 0, required: false}));
    applyButton(editor);
    if (item) editor.append(button('Csatlakozó törlése', () => commit(() => {
        project.fixtures = project.fixtures.filter(f => f.id !== item.id);
    })));
}
function binding(p, hit) {
    const snapped = point(clampCoordinate(p.x), clampCoordinate(p.y)), kind = hit?.dataset.kind;
    if (kind === 'wall') {
        const wall = project.walls.find(w => w.id === hit.dataset.id), [a, b] = wallEnds(project, wall);
        const projection = wallProjection(a, b, p);
        const t = Math.min(1, Math.max(0, projection.offset / projection.size));
        const side = Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) || 1;
        const raw = {kind, target: wall.id, t, side, ...snapped};
        return {...raw, ...roundPoint(endpoint(project, variant(), raw))};
    }
    if (kind === 'furniture') {
        const item = variant().furniture.find(f => f.id === hit.dataset.id), size = bounds(item.points);
        const center = point(item.x + size.width / 2, item.y + size.height / 2);
        const theta = item.rotation * Math.PI / 180, cos = Math.cos(theta), sin = Math.sin(theta);
        const dx = p.x - center.x, dy = p.y - center.y;
        const u = Math.min(1, Math.max(0, .5 + (dx * cos + dy * sin) * (item.flipX ? -1 : 1) / size.width));
        const v = Math.min(1, Math.max(0, .5 + (dy * cos - dx * sin) * (item.flipY ? -1 : 1) / size.height));
        return {kind, target: item.id, u, v, ...snapped};
    }
    return {kind: 'point', ...snapped};
}
function measureForm(item) {
    const editor = form('Mérővonal', () => {});
    const layout = variant(), a = endpoint(project, layout, item.a), b = endpoint(project, layout, item.b);
    editor.append(paragraph(cm(length(a, b)) + (a.missing || b.missing ? ' · hiányzó hivatkozás' : ''), 'wide'),
        button(item.hidden ? 'Megjelenítés' : 'Elrejtés', () => commit(() => { item.hidden = !item.hidden; })),
        button('Mérővonal törlése', () => commit(() => { layout.measures = layout.measures.filter(m => m.id !== item.id); })),
        ...['a', 'b'].map((side, i) => button((i + 1) + '. végpont újrakötése', () => {
            setTool('measure');
            measureBinding = {item, side};
            announce('Jelöld ki az új végpontot.');
        })));
}
let stepMm = 10;
const selectedFurniture = () => variant().furniture.filter(item => grouped.has(item.id));
function canMove(items) {
    const locked = items.find(item => item.locked);
    if (locked) announce('Rögzített bútor: ' + locked.name, true);
    return items.length > 0 && !locked;
}
function moveBy(dx, dy) {
    const items = selectedFurniture();
    if (!canMove(items)) return;
    if (items.some(item => Math.abs(item.x + dx) > coordinateLimit || Math.abs(item.y + dy) > coordinateLimit)) {
        return announce('A mozgatás túllépi a terv koordinátahatárát.', true);
    }
    commit(() => { for (const item of items) { item.x += dx; item.y += dy; } });
}
function arrangementFields(parent) {
    const boundaries = [['', 'Válassz határt'], ...wallOptions().map(([id, name]) => ['wall:' + id, name]),
        ...variant().furniture.filter(f => !grouped.has(f.id)).map(f => ['furniture:' + f.id, f.name])];
    const current = name => parent.querySelector('[name="' + name + '"]').value;
    parent.append(fieldSelect('Igazítás iránya', 'axis', [['x', 'Vízszintes'], ['y', 'Függőleges'], ['wall', 'Két falra merőleges']], 'x'),
        fieldSelect('Első határ', 'reference-first', boundaries, reference ? 'wall:' + reference : ''), fieldSelect('Második határ', 'reference-second', boundaries, ''),
        button('Középre igazítás', () => distribute(current('axis'), current('reference-first'), current('reference-second'), true), 'wide'),
        button('Egyenletes elosztás', () => distribute(current('axis'), current('reference-first'), current('reference-second'), false), 'wide'));
}
function projectedRange(polygon, axis) {
    const values = polygon.map(p => p.x * axis.x + p.y * axis.y);
    return {min: Math.min(...values), max: Math.max(...values)};
}
function distribute(direction, first, second, centered) {
    const items = selectedFurniture();
    if (!canMove(items)) return;
    if (centered ? items.length !== 1 : items.length < 2) return announce(centered ?
        'A középre igazításhoz jelölj ki egy bútort.' : 'Legalább két bútort jelölj ki.', true);
    const lookup = value => {
        if (!value) return null;
        const [kind, id] = value.split(':');
        if (kind === 'wall') {
            const wall = project.walls.find(w => w.id === id), [a, b] = wallEnds(project, wall);
            const size = length(a, b), n = point((a.y - b.y) / size, (b.x - a.x) / size);
            const x = n.x * wall.thickness / 2, y = n.y * wall.thickness / 2;
            return {shape: [point(a.x + x, a.y + y), point(a.x - x, a.y - y),
                point(b.x - x, b.y - y), point(b.x + x, b.y + y)], n};
        }
        const item = variant().furniture.find(f => f.id === id);
        return item ? {shape: outline(item)} : null;
    };
    const limits = [lookup(first), lookup(second)];
    if (centered && (!first || !second) || Boolean(first) !== Boolean(second) || first && first === second) {
        return announce('Válassz két különböző határt.', true);
    }
    if (direction === 'wall' && (!limits.every(item => item?.n) ||
        Math.abs(limits[0].n.x * limits[1].n.y - limits[0].n.y * limits[1].n.x) > .001)) {
        return announce('Válassz két párhuzamos falat.', true);
    }
    const axis = direction === 'wall' ? limits[0].n : direction === 'x' ? point(1, 0) : point(0, 1);
    const ordered = items.map(item => ({item, ...projectedRange(outline(item), axis)})).sort((a, b) => a.min - b.min);
    const ranks = limits.every(Boolean) ? limits.map(limit => projectedRange(limit.shape, axis)).sort((a, b) => a.min - b.min) : null;
    const start = ranks ? ranks[0].max : ordered[0].min;
    const end = ranks ? ranks[1].min : Math.max(...ordered.map(item => item.max));
    const total = ordered.reduce((sum, item) => sum + item.max - item.min, 0);
    const gap = (end - start - total) / (ranks ? ordered.length + 1 : ordered.length - 1);
    if (gap < 0) return announce('A bútorok nem férnek el a kijelölt tartományban.', true);
    let at = start + (ranks ? gap : 0);
    const poses = ordered.map(({item, min, max}) => {
        const delta = at - min;
        at += max - min + gap;
        return {item, x: Math.round(item.x + delta * axis.x), y: Math.round(item.y + delta * axis.y)};
    });
    if (poses.some(({x, y}) => Math.max(Math.abs(x), Math.abs(y)) > coordinateLimit)) {
        return announce('Az igazítás túllépi a koordinátahatárt.', true);
    }
    commit(() => { for (const {item, x, y} of poses) Object.assign(item, {x, y}); });
}
function addPositionControls(editor) {
    const step = input('Mozgatás lépésköze (cm)', 'step', cmValue(stepMm), {min: .1, max: 500, wide: true});
    step.querySelector('input').addEventListener('change', event => {
        if (event.target.reportValidity()) stepMm = Math.round(Number(event.target.value) * 10);
    });
    editor.append(step);
    for (const [name, x, y] of [['Balra', -1, 0], ['Jobbra', 1, 0], ['Fel', 0, -1], ['Le', 0, 1]]) {
        editor.append(button(name, () => moveBy(x * stepMm, y * stepMm)));
    }
    arrangementFields(editor);
}
async function imageUnderlay(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
        throw new Error('Legfeljebb 20 MiB-os JPEG, PNG vagy WebP kép választható.');
    }
    const url = URL.createObjectURL(file), image = new Image();
    try {
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
        for (const max of [1400, 1000, 720, 500]) {
            const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const jpeg = canvas.toDataURL('image/jpeg', .72);
            if (jpeg.length <= 420000) return {image: jpeg, ratio: canvas.width / canvas.height};
        }
        throw new Error('A képet nem sikerült a menthető méretre átalakítani.');
    } finally {
        URL.revokeObjectURL(url);
    }
}
function underlayForm() {
    const result = project.underlay;
    const editor = form('Képalátét', data => {
        if (!result) return;
        commit(() => {
            result.opacity = Number(data.get('opacity')) / 100;
            result.locked = data.has('locked');
            if (!result.locked) {
                result.x = mm(data, 'x');
                result.y = mm(data, 'y');
            }
        });
        underlayForm();
    });
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/jpeg,image/png,image/webp';
    picker.addEventListener('change', async () => {
        const active = project;
        if (!picker.files[0]) return;
        try {
            const {image, ratio} = await imageUnderlay(picker.files[0]);
            if (active !== project || mode !== 'floor') return;
            const width = Math.min(coordinateLimit, Math.round(Math.max(100, Math.min(6000, 6000 * ratio))));
            commit(() => { project.underlay = {image, x: clampCoordinate(camera.x - width / 2),
                y: clampCoordinate(camera.y - width / ratio / 2), width, depth: Math.max(1, Math.min(coordinateLimit, Math.round(width / ratio))),
                opacity: .48, locked: false}; });
            underlayForm();
        } catch (error) {
            announce(error.message, true);
        }
    });
    editor.append(label('Alaprajzkép', picker, true));
    if (!result) return;
    const locked = document.createElement('input');
    locked.type = 'checkbox';
    locked.name = 'locked';
    locked.checked = result.locked;
    editor.append(input('X pozíció (cm)', 'x', cmValue(result.x)), input('Y pozíció (cm)', 'y', cmValue(result.y)),
        input('Áttetszőség (%)', 'opacity', result.opacity * 100, {min: 0, max: 100}), label('Helyzet rögzítése', locked, true));
    applyButton(editor);
    if (!result.locked) editor.append(button('Kalibrálás két ponttal', () => setTool('calibrate')),
        button('Alátét mozgatása', () => setTool('underlay')));
    editor.append(button('Képalátét törlése', () => commit(() => { delete project.underlay; })));
}
function calibrate(a, b) {
    const distance = length(a, b), image = project.underlay;
    if (!image || image.locked || distance < 1) return announce('Válassz két külön pontot.', true);
    const editor = form('Képalátét méretaránya', data => {
        const scale = mm(data, 'distance') / distance;
        const width = Math.round(image.width * scale), depth = Math.round(image.depth * scale);
        const x = Math.round(a.x + (image.x - a.x) * scale), y = Math.round(a.y + (image.y - a.y) * scale);
        if (Math.max(width, depth, Math.abs(x), Math.abs(y)) > coordinateLimit || Math.min(width, depth) < 1) {
            throw new Error('A méretarány túllépi a koordinátahatárt.');
        }
        commit(() => Object.assign(image, {x, y, width, depth}));
        setTool('select');
        underlayForm();
    });
    editor.append(input('Valós távolság (cm)', 'distance', cmValue(distance), {min: .1, wide: true}));
    applyButton(editor, 'Méretarány beállítása');
}

function addWall(a, b, thickness = 200) {
    if (length(a, b) < 1) {
        announce('A fal két végpontja legyen különböző.', true);
        return false;
    }
    const nodeAt = p => {
        const existing = project.nodes.find(n => n.x === p.x && n.y === p.y);
        if (existing) return existing.id;
        const node = {id: id('node'), ...p};
        project.nodes.push(node);
        return node.id;
    };
    commit(() => {
        const wall = {id: id('wall'), start: nodeAt(a), end: nodeAt(b), thickness};
        project.walls.push(wall);
        selection = {kind: 'wall', id: wall.id};
    });
    return true;
}
function snap(p) {
    const existing = project.nodes.find(n => length(n, p) < 13 * camera.scale);
    return existing ? point(existing.x, existing.y) :
        point(clampCoordinate(Math.round(p.x / 50) * 50), clampCoordinate(Math.round(p.y / 50) * 50));
}
function furnitureAt(position) {
    const {width, height} = bounds(pendingFurniture.points);
    return {...pendingFurniture, x: clampCoordinate(position.x - width / 2), y: clampCoordinate(position.y - height / 2), rotation: 0};
}
function placeFurniture(position) {
    const item = {...furnitureAt(position), id: id('furniture')};
    commit(() => {
        variant().furniture.push(item);
        selection = {kind: 'furniture', id: item.id};
        setTool('select');
    });
    announce('A bútor elhelyezve.');
}
function applyImport(candidate, replace) {
    cancelGesture();
    if (candidate.type === 'furniture') {
        openStudio(candidate.furniture);
        announce('A bútorvázlat megnyílt a Bútorszerkesztőben.');
    } else if (replace) {
        setTool('select');
        const before = structuredClone(project);
        commit(() => {
            for (const key of floorKeys) {
                if (candidate.geometry[key] === undefined) delete project[key];
                else project[key] = candidate.geometry[key];
            }
            selection = null;
        }, before, true);
        fit();
        announce('A közös alaprajz cseréje megtörtént.');
    } else {
        const created = newProject(id('project'), candidate.name ?? 'Importált alaprajz');
        Object.assign(created, candidate.project ?? candidate.geometry);
        switchMode('floor');
        openNewProject(created);
        announce('Az importált lakásprojekt elkészült.');
    }
}
function addDraftPoint(p, hit) {
    if (tool === 'place') placeFurniture(p);
    else if (tool === 'wall') {
        if (!draft.length) draft.push(snap(p));
        else if (addWall(draft[0], snap(p))) setTool('select');
    } else if (tool === 'polygon' && draft.length < 64) draft.push(roundPoint(p));
    else if (tool === 'room') {
        const room = roomAt(project, p);
        const current = room?.label;
        askName('Helyiség neve', current?.name ?? '', name => {
            commit(() => {
                if (current) current.name = name;
                else (project.roomNames ??= []).push({id: id('room'), name, x: clampCoordinate(p.x), y: clampCoordinate(p.y)});
            });
            setTool('select');
        });
        if (!room) announce('A helyiség határa nyitott vagy bizonytalan.');
    } else if (tool === 'measure') {
        const next = binding(p, hit), layout = variant();
        if (measureBinding) {
            const {item, side} = measureBinding;
            commit(() => { item[side] = next; });
            setTool('select');
        } else if (!draft.length) draft.push(next);
        else {
            const item = {id: id('measure'), a: draft[0], b: next, hidden: false};
            commit(() => {
                (layout.measures ??= []).push(item);
                selection = {kind: 'measure', id: item.id};
            });
            setTool('select');
        }
    } else if (tool === 'strip' || tool === 'calibrate' || tool === 'zone') {
        if (!draft.length) draft.push(roundPoint(p));
        else {
            const a = draft[0], b = roundPoint(p);
            if (tool === 'calibrate') {
                calibrate(a, b);
                draft = [];
            } else {
                const {min, width, height} = bounds([a, b]);
                if (!width || !height) return announce('A sávhoz két külön sarkot válassz.', true);
                if (tool === 'zone') {
                    if ((studio.shape.zones ?? []).length >= 24) return announce('Legfeljebb 24 zóna adható meg.', true);
                    askName('Szabadon hagyandó zóna neve', '', name => updateStudio({...studio.shape,
                        zones: [...(studio.shape.zones ?? []), {name, ...min, width, depth: height}]}));
                } else {
                    setTool('select');
                    boxForm('strips', '', {...min, width, depth: height});
                }
            }
        }
    }
    toolState();
    draw();
}
function finishPolygon() {
    try {
        updateStudio({...studio.shape, points: normalizedContour(draft)});
        fields.querySelector('[name="name"]').focus();
    } catch (error) {
        announce(error.message, true);
    }
}
function showConfirmation(dialog, action) {
    dialog.querySelector('form').onsubmit = event => {
        event.preventDefault();
        const choice = event.submitter?.value;
        dialog.close(choice);
        try {
            action(choice);
        } catch (error) {
            announce(error.message, true);
        }
    };
    dialog.showModal();
}
function askScope(action) {
    showConfirmation(byId('scope-dialog'), choice => {
        if (choice === 'all' || choice === 'current') action(choice === 'all');
    });
}
function askName(title, proposed, action) {
    const dialog = byId('name-dialog');
    byId('name-title').textContent = title;
    const input = dialog.querySelector('input');
    input.value = proposed;
    showConfirmation(dialog, choice => {
        const name = input.value.trim();
        if (choice === 'confirm' && name) action(name);
    });
    input.select();
}
function switchProject(value) {
    cancelGesture();
    project = projects.get(value);
    grouped.clear();
    comparison = '';
    reference = null;
    variantId = project.variants[0].id;
    selection = null;
    setTool('select');
    refresh();
    fit();
    updateSaveStatus();
}
function openNewProject(created) {
    projects.set(created.id, created);
    histories.set(created.id, newHistory());
    switchProject(created.id);
    saving.queue(created);
}
function copyVariant(name) {
    if (mode !== 'furnish') return;
    commit(() => {
        const copy = structuredClone(variant());
        copy.id = id('variant');
        copy.name = name;
        project.variants.push(copy);
        variantId = copy.id;
        selection = null;
    });
}
function pinchGeometry() {
    const [a, b] = [...pointers.values()];
    return {center: lerp(a, b, .5), span: Math.max(1, length(a, b))};
}
function restoreDrag() {
    if (gesture?.kind === 'drag') for (const {item, x, y} of gesture.entries) Object.assign(item, {x, y});
    if (['opening', 'underlay', 'node'].includes(gesture?.kind)) Object.assign(gesture.item, gesture.original);
}
function cancelGesture() {
    restoreDrag();
    gesture = null;
    pointers.clear();
}
function down(event) {
    if (event.button !== 0 || pointers.size >= 2) return;
    const idValue = event.pointerId, screen = screenPoint(event), surface = event.currentTarget;
    pointers.set(idValue, screen);
    surface.setPointerCapture(idValue);
    if (pointers.size === 2) {
        restoreDrag();
        if (gesture && 'previousSelection' in gesture) {
            selection = gesture.previousSelection;
            grouped = gesture.previousGroup;
        }
        const {center, span} = pinchGeometry();
        gesture = {kind: 'pinch', origin: fromScreen(center), span, scale: camera.scale};
        refresh();
        return;
    }
    const hit = event.target.closest('[data-kind]');
    const world = fromScreen(screen);
    if (tool === 'pan' || surface !== board && comparisonOnly) {
        gesture = {kind: 'pan', screen, original: point(camera.x, camera.y)};
        return;
    }
    if (surface !== board) return;
    if (tool === 'underlay' && project.underlay && !project.underlay.locked) {
        const item = project.underlay;
        gesture = {kind: 'underlay', item, world, screen, original: point(item.x, item.y)};
        return;
    }
    if (tool !== 'select' || !hit) {
        gesture = {kind: 'tap', screen, hit};
        return;
    }
    const {kind, id: targetId} = hit.dataset;
    const permitted = mode === 'floor' ? ['wall', 'opening', 'fixed', 'fixture'] :
        mode === 'furnish' ? ['furniture', 'wall', 'fixture', 'measure', 'strip'] : [];
    if (!permitted.includes(kind)) return;
    const previousSelection = selection, previousGroup = new Set(grouped);
    const toggle = kind === 'furniture' && (byId('multi').checked || event.shiftKey || event.metaKey || event.ctrlKey);
    const inGroup = kind === 'furniture' && grouped.has(targetId) && grouped.size > 1;
    if (!inGroup && !toggle) select(kind, targetId);
    if (kind === 'furniture') {
        const item = variant().furniture.find(f => f.id === targetId);
        if (!item) return;
        const items = grouped.has(targetId) ? selectedFurniture() : [item];
        const entries = items.map(item => ({item, x: item.x, y: item.y}));
        gesture = {kind: 'drag', entries, world, screen, previousSelection, previousGroup,
            fitting: dragFitting(project, variant(), entries), locked: items.find(item => item.locked), toggle, item};
    } else if (kind === 'opening' && mode === 'floor') {
        const item = getSelected(), [a, b] = wallEnds(project, project.walls.find(w => w.id === item.wallId));
        const projection = wallProjection(a, b, world);
        const handle = Math.max(0, Math.min(item.width, projection.offset - item.offset));
        gesture = {kind: 'opening', item, original: {wallId: item.wallId, offset: item.offset},
            handle, screen, previousSelection, previousGroup};
    } else if (kind === 'wall' && mode === 'floor' && event.target.dataset.node) {
        const item = project.nodes.find(n => n.id === event.target.dataset.node);
        gesture = {kind: 'node', item, original: point(item.x, item.y), previousSelection, previousGroup, screen};
    } else gesture = {kind: 'selection', previousSelection, previousGroup};
}
function moveOpening(world) {
    const {item, handle} = gesture;
    const walls = project.walls.map(wall => {
        const [a, b] = wallEnds(project, wall);
        return {wall, a, b, ...wallProjection(a, b, world)};
    }).sort((a, b) => a.distance - b.distance);
    const candidate = walls[0];
    if (!candidate || candidate.distance > Math.max(250, camera.scale * 24)) {
        gesture.trial = null;
        return;
    }
    const {wall, a, b, size, offset} = candidate;
    const value = {...item, wallId: wall.id,
        offset: Math.max(0, Math.min(Math.floor(size - item.width), Math.round(offset - handle)))};
    const accepted = openingAvailable(value, size, project.openings);
    const label = 'Fal ' + (project.walls.indexOf(wall) + 1) + ' · ' + cm(value.offset);
    if (accepted) Object.assign(item, {wallId: value.wallId, offset: value.offset});
    gesture.trial = {a: lerp(a, b, value.offset / size), b: lerp(a, b, (value.offset + value.width) / size), accepted, label};
    const trial = gesture.trial;
    if (!accepted) trial.label += ' · nem fér el';
}
function move(event) {
    const screen = screenPoint(event);
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, screen);
    if (gesture?.kind === 'pinch' && pointers.size === 2) {
        const {center, span} = pinchGeometry();
        zoomAt(center, gesture.origin, gesture.scale * gesture.span / span);
        return;
    }
    if (gesture?.kind === 'pan') {
        camera.x = gesture.original.x - (screen.x - gesture.screen.x) * camera.scale;
        camera.y = gesture.original.y - (screen.y - gesture.screen.y) * camera.scale;
    } else if (['drag', 'opening', 'underlay', 'node'].includes(gesture?.kind)) {
        if (!gesture.moved && length(screen, gesture.screen) < 3) return;
        gesture.moved = true;
        const world = fromScreen(screen);
        if (gesture.kind === 'opening') moveOpening(world);
        if (gesture.kind === 'underlay') Object.assign(gesture.item, {
            x: clampCoordinate(gesture.original.x + world.x - gesture.world.x),
            y: clampCoordinate(gesture.original.y + world.y - gesture.world.y),
        });
        if (gesture.kind === 'node') {
            const next = point(clampCoordinate(Math.round(world.x / 10) * 10), clampCoordinate(Math.round(world.y / 10) * 10));
            const connects = project.walls.filter(w => w.start === gesture.item.id || w.end === gesture.item.id);
            if (connects.every(w => wallEnds(project, w).every(other => other === gesture.item || length(next, other) >= 1))) {
                Object.assign(gesture.item, next);
            }
        }
        if (gesture.kind === 'drag') {
            if (gesture.locked) return announce('Rögzített bútor: ' + gesture.locked.name, true);
            const desired = point(world.x - gesture.world.x, world.y - gesture.world.y);
            const delta = gesture.fitting(desired, byId('snap').checked);
            const contact = length(desired, delta) > .01;
            if (contact !== gesture.contact) {
                gesture.contact = contact;
                announce(contact ? 'Érintkezés · továbbhúzással feloldható.' : '');
            }
            if (gesture.entries.every(({x, y}) => Math.max(Math.abs(x + delta.x), Math.abs(y + delta.y)) <= coordinateLimit)) {
                for (const {item, x, y} of gesture.entries) Object.assign(item, {x: Math.round(x + delta.x), y: Math.round(y + delta.y)});
            }
        }
    } else if (tool === 'place' || draft.length) {
        hover = tool === 'wall' ? snap(fromScreen(screen)) : fromScreen(screen);
    } else return;
    draw();
}
function up(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    const finished = gesture, screen = screenPoint(event);
    if (finished?.kind === 'drag') {
        const {entries, moved, toggle, locked, item} = finished;
        const changes = entries.map(({item, x, y}) => ({item, x: item.x, y: item.y, moved: item.x !== x || item.y !== y}));
        restoreDrag();
        gesture = null;
        if (toggle && !moved) select('furniture', item.id, true);
        else if (toggle && moved && !grouped.has(item.id)) select('furniture', item.id, true);
        if (!locked && changes.some(change => change.moved)) {
            commit(() => { for (const {item, x, y} of changes) Object.assign(item, {x, y}); });
            announce(board.dataset.overlap === 'true' ? 'A kijelölt bútor átfed egy másik elemet.' : '');
        }
        return;
    }
    if (['opening', 'underlay', 'node'].includes(finished?.kind)) {
        const {item, original} = finished;
        const values = Object.fromEntries(Object.keys(original).map(key => [key, item[key]]));
        const changed = Object.keys(values).some(key => values[key] !== original[key]);
        restoreDrag();
        gesture = null;
        if (changed) commit(() => Object.assign(item, values));
        else draw();
        if (finished.kind === 'underlay') underlayForm();
        return;
    }
    gesture = null;
    if (finished?.kind === 'tap' && length(screen, finished.screen) < 8) {
        if (tool === 'select') select(null);
        else addDraftPoint(fromScreen(screen), finished.hit);
    }
}
function cancel(event) {
    if (!pointers.has(event.pointerId)) return;
    cancelGesture();
    refresh();
}
for (const surface of [board, byId('compare-board')]) {
    surface.addEventListener('pointerdown', down);
    surface.addEventListener('pointermove', move);
    surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', cancel);
    surface.addEventListener('lostpointercapture', cancel);
    surface.addEventListener('wheel', event => {
        event.preventDefault();
        const screen = screenPoint(event);
        const anchor = surface === board || comparisonOnly ? fromScreen(screen) : point(camera.x, camera.y);
        const rect = activeBoard().getBoundingClientRect();
        zoomAt(surface === board || comparisonOnly ? screen : point(rect.left + rect.width / 2, rect.top + rect.height / 2),
            anchor, camera.scale * (event.deltaY < 0 ? .9 : 1.1));
    }, {passive: false});
}
projectPicker.addEventListener('change', () => void openSaved(projectPicker.value));
byId('save-retry').addEventListener('click', () => ready ? saving.retry(project.id) : void initialize());
byId('save-reload').addEventListener('click', () => {
    if (window.confirm('Megnyitod a szerververziót? Ezzel elveted a helyi módosításokat.')) {
        void openSaved(project.id, true);
    }
});
document.addEventListener('otthontar-reauthenticated', () => {
    if (ready) {
        for (const id of projects.keys()) saving.retry(id);
    } else void initialize();
});
window.addEventListener('beforeunload', event => {
    if (saving.hasUnsaved()) {
        event.preventDefault();
        event.returnValue = true;
    }
});
variantPicker.addEventListener('change', () => {
    cancelGesture();
    if (tool === 'place') setTool('select');
    variantId = variantPicker.value;
    selection = null;
    grouped.clear();
    refresh();
});
objectPicker.addEventListener('change', () => select(...objectPicker.value.split(':'), byId('multi').checked));
document.querySelectorAll('button[data-tool]').forEach(control =>
    control.addEventListener('click', () => setTool(control.dataset.tool)));
byId('new-project').addEventListener('click', () => askName('Új lakásprojekt', '', name => {
    openNewProject(newProject(id('project'), name));
}));
byId('new-variant').addEventListener('click', () => askName('Berendezési változat másolása', variant().name + ' másolat', copyVariant));
byId('cancel-name').addEventListener('click', () => byId('name-dialog').close('cancel'));
byId('new-wall').addEventListener('click', () => wallInput());
byId('new-furniture').addEventListener('click', () => openStudio());
byId('undo').addEventListener('click', undo);
byId('finish').addEventListener('click', finishPolygon);
byId('cancel-draft').addEventListener('click', () => {
    setTool('select');
    inspect();
});
byId('place-center').addEventListener('click', () => placeFurniture(point(camera.x, camera.y)));
byId('fit').addEventListener('click', fit);
byId('zoom-in').addEventListener('click', () => zoom(1 / 1.25));
byId('zoom-out').addEventListener('click', () => zoom(1.25));
new ResizeObserver(draw).observe(board);
bindFileControls({context: () => ({project, variant: variant(), item: mode === 'studio' ? studio.shape : getSelected(), mode}), apply: applyImport, announce, makeId: id});
const openPdf = bindPrint(byId('pdf-dialog'), () => ({project, layout: variant()}), announce);
byId('pdf').addEventListener('click', () => openPdf(mode === 'floor' ? 'floor' : 'layout'));
document.querySelectorAll('[data-view]').forEach(control =>
    control.addEventListener('click', () => switchMode(control.dataset.view)));
byId('show-furniture').addEventListener('change', draw);
byId('compare').addEventListener('change', () => { comparison = byId('compare').value; comparisonOnly = false; refresh(); });
byId('toggle-comparison').addEventListener('click', () => { comparisonOnly = !comparisonOnly; updateComparison(); draw(); });
matchMedia('(max-width: 720px)').addEventListener('change', () => { comparisonOnly = false; updateComparison(); draw(); });
byId('underlay').addEventListener('click', underlayForm);
const buildType = byId('build-type');
options(buildType, [{value: '', label: 'Válassz típust'}, ...Object.entries({...fixedNames, ...fixtureNames})
    .map(([value, name]) => ({value, label: name}))], '');
buildType.addEventListener('change', () => {
    const type = buildType.value;
    if (fixedNames[type]) boxForm('fixed', type);
    if (fixtureNames[type]) fixtureForm(type);
    buildType.value = '';
});
document.addEventListener('keydown', event => {
    if (!ready || byId('interactive').inert || document.querySelector('dialog[open]') ||
        event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape' && (gesture || tool !== 'select')) {
        cancelGesture();
        setTool('select');
        refresh();
    } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
    } else if (mode === 'furnish' && grouped.size) {
        const delta = {ArrowLeft: [-stepMm, 0], ArrowRight: [stepMm, 0], ArrowUp: [0, -stepMm], ArrowDown: [0, stepMm]}[event.key];
        if (delta) {
            event.preventDefault();
            moveBy(...delta);
        }
    }
});
refresh();
fit();
void initialize();
