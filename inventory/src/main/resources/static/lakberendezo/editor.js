import {bounds, length, lerp, openingFits, point, rectangle, simplePolygon} from './geometry.js';
import {newProject, wallEnds} from './project.js';
import {cm, paint} from './board.js';
import {coordinateLimit} from './exchange.js';
import {placementWarnings} from './placement.js';
import {bindFileControls, problemText} from './file-controls.js';
import {autosaver, newId} from './autosave.js';

const byId = name => document.getElementById('lakb-' + name);
const board = byId('board'), projectPicker = byId('project'), variantPicker = byId('variant');
const objectPicker = byId('object'), fields = byId('fields'), status = byId('status');
const id = kind => kind === 'project' ? newId() : kind + '-' + newId();
const projects = new Map(), histories = new Map();
let project = newProject(id('project'), 'Mintalakás', true), variantId = 'n1', selection = null;
let tool = 'select', draft = [], hover = null, gesture = null;
let pendingFurniture = null, placementProblems = new Map();
const pointers = new Map();
let camera = {x: 2600, y: 1900, scale: 12};
projects.set(project.id, project);
histories.set(project.id, []);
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
            histories.set(first.id, []);
            switchProject(first.id);
        }
        ready = true;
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
        histories.set(value, []);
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
function view() {
    const rect = board.getBoundingClientRect();
    const width = Math.max(1, rect.width) * camera.scale, height = Math.max(1, rect.height) * camera.scale;
    return {scale: camera.scale, width, height, x: camera.x - width / 2, y: camera.y - height / 2};
}
function fromScreen(screen) {
    const rect = board.getBoundingClientRect(), shown = view();
    return point(shown.x + (screen.x - rect.left) * shown.scale, shown.y + (screen.y - rect.top) * shown.scale);
}
function screenPoint(event) {
    return point(event.clientX, event.clientY);
}
function draw() {
    const pending = pendingFurniture && hover ? furnitureAt(hover) : null;
    const overlap = paint(board, project, variant(), selection, view(), draft, hover, placementProblems, pending);
    board.dataset.overlap = String(overlap);
}
function fit() {
    const points = [...project.nodes, ...variant().furniture.map(item => point(item.x, item.y))];
    if (!points.length) points.push(point(0, 0), point(5500, 3900));
    const {min, max, width, height} = bounds(points);
    const rect = board.getBoundingClientRect();
    camera = {x: (min.x + max.x) / 2, y: (min.y + max.y) / 2,
        scale: Math.max(2, (width + 800) / Math.max(1, rect.width), (height + 800) / Math.max(1, rect.height))};
    draw();
}
function zoomAt(screen, anchor, scale) {
    const rect = board.getBoundingClientRect();
    camera.scale = Math.min(10000, Math.max(.8, scale));
    camera.x = anchor.x - (screen.x - rect.left - rect.width / 2) * camera.scale;
    camera.y = anchor.y - (screen.y - rect.top - rect.height / 2) * camera.scale;
    draw();
}
function zoom(factor) {
    const rect = board.getBoundingClientRect(), center = point(rect.left + rect.width / 2, rect.top + rect.height / 2);
    zoomAt(center, fromScreen(center), camera.scale * factor);
}
function toolState() {
    for (const button of document.querySelectorAll('button[data-tool]')) {
        button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
    board.dataset.tool = tool;
    byId('finish').hidden = tool !== 'polygon';
    byId('finish').disabled = draft.length < 3;
    byId('cancel-draft').hidden = draft.length === 0 && tool !== 'place';
    byId('place-center').hidden = tool !== 'place';
    byId('undo').disabled = histories.get(project.id).length === 0;
    byId('instruction').textContent = ({
        select: 'Jelölj ki egy falat, nyílászárót vagy bútort.',
        pan: 'Húzd a vásznat. Két ujjal nagyíthatsz.',
        wall: draft.length ? 'Jelöld ki a fal másik végpontját.' : 'Jelöld ki a fal első végpontját.',
        polygon: 'Jelöld ki sorban a bútor sarkait, majd zárd le a kontúrt.',
        place: pendingFurniture ? `Jelöld ki a bútor helyét az alaprajzon. ${pendingFurniture.name}` : '',
    })[tool];
}
function setTool(next) {
    tool = next;
    if (next !== 'place') pendingFurniture = null;
    draft = [];
    hover = null;
    toolState();
    draw();
}
function commit(change, before = structuredClone(project), refit = false) {
    const history = histories.get(project.id);
    history.push({before, refit});
    change();
    refresh();
    saving.queue(project);
}
function undo() {
    const history = histories.get(project.id);
    if (!history.length) return;
    cancelGesture();
    const {before, refit} = history.pop();
    project = before;
    projects.set(project.id, project);
    selection = null;
    if (tool === 'place') setTool('select');
    announce('Az előző állapot visszaállt.');
    refresh();
    if (refit) fit();
    saving.queue(project);
}
function options(picker, records, current) {
    picker.replaceChildren(...records.map(({value, label}) => new Option(label, value, false, value === current)));
}
function getSelected() {
    const {kind, id} = selection ?? {};
    if (kind === 'wall') return project.walls.find(w => w.id === id);
    if (kind === 'opening') return project.openings.find(o => o.id === id);
    if (kind === 'furniture') return variant().furniture.find(f => f.id === id);
    return null;
}
function refresh() {
    if (!variant()) variantId = project.variants[0].id;
    if (!getSelected()) selection = null;
    options(projectPicker, [...projects.values()].map(p => ({value: p.id, label: p.name})), project.id);
    options(variantPicker, project.variants.map(v => ({value: v.id, label: v.name})), variantId);
    options(objectPicker, [{value: '', label: 'Válassz elemet'}, ...project.walls.map((w, index) =>
        ({value: 'wall:' + w.id, label: 'Fal ' + (index + 1)})), ...project.openings.map((o, index) =>
        ({value: 'opening:' + o.id, label: (o.type === 'door' ? 'Ajtó ' : 'Ablak ') + (index + 1)})),
    ...variant().furniture.map(f => ({value: 'furniture:' + f.id, label: f.name}))],
    selection ? selection.kind + ':' + selection.id : '');
    document.querySelector('[data-export="furniture"]').disabled = selection?.kind !== 'furniture';
    const layout = variant(), list = byId('placement-warnings');
    placementProblems = placementWarnings(project, [layout]).get(layout.id);
    list.replaceChildren();
    list.hidden = placementProblems.size === 0;
    for (const item of layout.furniture) {
        const warning = placementProblems.get(item.id);
        if (!warning) continue;
        const row = document.createElement('li');
        row.append(button(`${item.name} – ${problemText(warning)}`, () => select('furniture', item.id)));
        list.append(row);
    }
    inspect();
    toolState();
    draw();
}
function select(kind, idValue) {
    selection = kind ? {kind, id: idValue} : null;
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
function input(name, field, value, {type = 'number', min = -inputLimit, max = inputLimit, wide = false} = {}) {
    const control = document.createElement('input');
    control.name = field;
    control.type = type;
    control.required = true;
    control.value = value;
    if (type === 'number') {
        control.inputMode = 'decimal';
        control.step = 'any';
        control.min = min;
        control.max = max;
    } else {
        control.maxLength = 80;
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
    fields.replaceChildren(form);
    return form;
}
function applyButton(form, text = 'Alkalmazás') {
    const control = document.createElement('button');
    control.type = 'submit';
    control.textContent = text;
    form.append(control);
}
const mm = (data, name) => Math.round(Number(data.get(name)) * 10);
const cmValue = value => Number((value / 10).toFixed(1));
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
    editor.append(button('Ajtó hozzáadása', () => openingInput(wall, null, 'door')),
        button('Ablak hozzáadása', () => openingInput(wall, null, 'window')));
    const invalid = project.openings.some(o => o.wallId === wall.id && !openingFits(o, length(a, b)));
    if (invalid) editor.append(paragraph('A falon van olyan nyílászáró, amely már nem fér el.', 'wide warning'));
}
function openingInput(wall, opening, type = opening?.type) {
    const wallLength = length(...wallEnds(project, wall));
    const labelText = type === 'door' ? 'Ajtó' : 'Ablak';
    const editor = form(opening ? labelText : 'Új ' + labelText.toLowerCase(), data => {
        const values = {type, wallId: wall.id, offset: mm(data, 'offset'), width: mm(data, 'width')};
        if (type === 'door') values.swing = Number(data.get('swing'));
        if (!openingFits(values, wallLength)) throw new Error('A nyílászáró nem fér el a falszakaszon.');
        commit(() => {
            const item = opening ?? {id: id('opening')};
            Object.assign(item, values);
            if (!opening) project.openings.push(item);
            selection = {kind: 'opening', id: item.id};
        });
    });
    editor.append(input('Eltolás a fal elejétől (cm)', 'offset', cmValue(opening?.offset ?? 0), {min: 0, max: 3 * inputLimit}),
        input('Szélesség (cm)', 'width', cmValue(opening?.width ?? Math.min(wallLength, type === 'door' ? 900 : 1200)),
            {min: .1, max: 3 * inputLimit}));
    if (type === 'door') {
        const picker = document.createElement('select');
        picker.name = 'swing';
        options(picker, [{value: '1', label: 'A fal egyik oldalára'}, {value: '-1', label: 'A fal másik oldalára'}], String(opening?.swing ?? 1));
        editor.append(label('Nyitás iránya', picker, true));
    }
    if (opening && !openingFits(opening, wallLength)) {
        editor.append(paragraph('A nyílászáró túlnyúlik a rövidített falon. Állítsd be újra a helyét vagy szélességét.', 'wide warning'));
    }
    applyButton(editor);
}
function contourPreview(points) {
    return points.map(p => cmValue(p.x) + ' ' + cmValue(p.y)).join('\n');
}
function contourFrom(text) {
    const result = text.trim().split(/\r?\n/).map(line => {
        const numbers = line.trim().split(/\s+/).map(value => Number(value.replace(',', '.')));
        if (numbers.length !== 2 || numbers.some(x => !Number.isFinite(x) || Math.abs(x) > inputLimit)) {
            throw new Error('A kontúr minden sorában két, szóközzel elválasztott koordináta legyen.');
        }
        return roundPoint(point(numbers[0] * 10, numbers[1] * 10));
    });
    if (result.length > 64 || !simplePolygon(result)) throw new Error('A kontúr 3–64 pontból álló, egyszerű sokszög legyen.');
    const {min} = bounds(result);
    return result.map(p => point(p.x - min.x, p.y - min.y));
}
function scaledContour(points, width, height) {
    if (width > coordinateLimit || height > coordinateLimit) throw new Error('A bútor befoglaló mérete túl nagy.');
    const size = bounds(points);
    const scaled = points.map(p => roundPoint(point(p.x * width / size.width, p.y * height / size.height)));
    if (!simplePolygon(scaled)) throw new Error('A megadott mérethez érvényes kontúr szükséges.');
    return scaled;
}
function applyFurniture(item, name, pose, shape, contourChanged) {
    const nameChanged = name !== item.name;
    const before = bounds(item.points), after = bounds(shape);
    const widthChanged = before.width !== after.width, depthChanged = before.height !== after.height;
    const sharedChange = nameChanged || contourChanged || widthChanged || depthChanged;
    const positionChanged = pose.x !== item.x || pose.y !== item.y || pose.rotation !== item.rotation;
    if (!sharedChange && !positionChanged) return;
    const related = project.variants.flatMap(v => v.furniture.filter(f => f.id === item.id));
    const save = all => {
        const updates = (all ? related : [item]).map(target => {
            const size = bounds(target.points);
            const points = contourChanged ? structuredClone(shape) :
                widthChanged || depthChanged ? scaledContour(target.points,
                    widthChanged ? after.width : size.width, depthChanged ? after.height : size.height) : target.points;
            return {target, points};
        });
        commit(() => {
            Object.assign(item, pose);
            for (const {target, points} of updates) {
                if (nameChanged) target.name = name;
                target.points = points;
            }
        });
    };
    if (related.length < 2 || !sharedChange) save(false);
    else askScope(save);
}
function furnitureInput(item = null, initial = null) {
    const shape = item?.points ?? initial?.points ?? rectangle(1200, 600);
    const original = bounds(shape);
    const rawContour = contourPreview(shape);
    const editor = form(item ? 'Bútor szerkesztése' : 'Új bútor', data => {
        const name = String(data.get('name')).trim();
        if (!name) throw new Error('Adj nevet a bútornak.');
        const position = {x: mm(data, 'x'), y: mm(data, 'y'), rotation: ((Number(data.get('rotation')) % 360) + 360) % 360};
        const raw = String(data.get('outline') ?? rawContour);
        const width = mm(data, 'width'), height = mm(data, 'height');
        const custom = raw === rawContour ? shape : contourFrom(raw);
        const size = bounds(custom);
        const desiredWidth = raw !== rawContour && width === original.width ? size.width : width;
        const desiredHeight = raw !== rawContour && height === original.height ? size.height : height;
        const scaled = scaledContour(custom, desiredWidth, desiredHeight);
        if (!item) {
            commit(() => {
                const created = {id: id('furniture'), name, ...position, points: scaled};
                variant().furniture.push(created);
                selection = {kind: 'furniture', id: created.id};
                draft = [];
                tool = 'select';
            });
            return;
        }
        applyFurniture(item, name, position, scaled, contourPreview(custom) !== rawContour);
    });
    editor.append(input('Bútor neve', 'name', item?.name ?? '', {type: 'text', wide: true}),
        input('Szélesség (cm)', 'width', cmValue(original.width), {min: .1}),
        input('Mélység (cm)', 'height', cmValue(original.height), {min: .1}),
        input('X pozíció (cm)', 'x', cmValue(item?.x ?? initial?.x ?? camera.x - original.width / 2)),
        input('Y pozíció (cm)', 'y', cmValue(item?.y ?? initial?.y ?? camera.y - original.height / 2)),
        input('Forgatás (°)', 'rotation', item?.rotation ?? 0, {min: -360, max: 360}));
    if (item || initial) {
        const contour = document.createElement('textarea');
        contour.name = 'outline';
        contour.value = rawContour;
        contour.spellcheck = false;
        editor.append(label('Kontúrpontok (cm, X Y soronként)', contour, true));
    }
    applyButton(editor, item ? 'Alkalmazás' : 'Bútor hozzáadása');
}
function inspect() {
    const item = getSelected();
    if (!item) {
        fields.replaceChildren(paragraph('Válassz ki egy elemet az alaprajzon vagy a listából.'));
        return;
    }
    if (selection.kind === 'wall') wallInput(item);
    if (selection.kind === 'opening') openingInput(project.walls.find(w => w.id === item.wallId), item);
    if (selection.kind === 'furniture') furnitureInput(item);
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
        selection = null;
        pendingFurniture = candidate.furniture;
        setTool('place');
        refresh();
        announce('A bútor elhelyezésre vár.');
    } else if (replace) {
        setTool('select');
        const before = structuredClone(project);
        commit(() => {
            Object.assign(project, candidate.geometry);
            selection = null;
        }, before, true);
        fit();
        announce('A közös alaprajz cseréje megtörtént.');
    } else {
        const created = newProject(id('project'), candidate.name ?? 'Importált alaprajz');
        Object.assign(created, candidate.project ?? candidate.geometry);
        openNewProject(created);
        announce('Az importált lakásprojekt elkészült.');
    }
}
function addDraftPoint(p) {
    if (tool === 'place') placeFurniture(p);
    else if (tool === 'wall') {
        if (!draft.length) draft.push(snap(p));
        else if (addWall(draft[0], snap(p))) setTool('select');
    } else if (tool === 'polygon' && draft.length < 64) {
        draft.push(snap(p));
    }
    toolState();
    draw();
}
function finishPolygon() {
    if (!simplePolygon(draft)) {
        announce('A kontúr legalább három különböző pontból álljon és ne metssze önmagát.', true);
        return;
    }
    const {min} = bounds(draft);
    furnitureInput(null, {x: min.x, y: min.y, points: draft.map(p => point(p.x - min.x, p.y - min.y))});
    fields.querySelector('[name="name"]').focus();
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
    variantId = project.variants[0].id;
    selection = null;
    setTool('select');
    refresh();
    fit();
    updateSaveStatus();
}
function openNewProject(created) {
    projects.set(created.id, created);
    histories.set(created.id, []);
    switchProject(created.id);
    saving.queue(created);
}
function copyVariant(name) {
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
    if (gesture?.kind !== 'drag') return;
    const {item, original} = gesture;
    Object.assign(item, original);
}
function cancelGesture() {
    restoreDrag();
    gesture = null;
    pointers.clear();
}
function down(event) {
    if (event.button !== 0 || pointers.size >= 2) return;
    const idValue = event.pointerId, screen = screenPoint(event);
    pointers.set(idValue, screen);
    board.setPointerCapture(idValue);
    if (pointers.size === 2) {
        restoreDrag();
        if (gesture && 'previousSelection' in gesture) selection = gesture.previousSelection;
        const {center, span} = pinchGeometry();
        gesture = {kind: 'pinch', origin: fromScreen(center), span, scale: camera.scale};
        refresh();
        return;
    }
    const hit = event.target.closest('[data-kind]');
    const world = fromScreen(screen);
    if (tool === 'pan') {
        gesture = {kind: 'pan', screen, original: point(camera.x, camera.y)};
    } else if (tool === 'select' && hit) {
        const {kind, id: targetId} = hit.dataset;
        const previousSelection = selection;
        select(kind, targetId);
        if (kind === 'furniture') {
            const item = getSelected();
            gesture = {kind: 'drag', item, world, previousSelection,
                original: point(item.x, item.y), before: structuredClone(project)};
        } else {
            gesture = {kind: 'selection', previousSelection};
        }
    } else {
        gesture = {kind: 'tap', screen};
    }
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
    } else if (gesture?.kind === 'drag') {
        const world = fromScreen(screen);
        gesture.item.x = Math.round(gesture.original.x + world.x - gesture.world.x);
        gesture.item.y = Math.round(gesture.original.y + world.y - gesture.world.y);
        if (Math.abs(gesture.item.x) > coordinateLimit || Math.abs(gesture.item.y) > coordinateLimit) restoreDrag();
    } else if (tool === 'place' || draft.length) {
        hover = tool === 'place' ? fromScreen(screen) : snap(fromScreen(screen));
    } else return;
    draw();
}
function up(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    const finished = gesture;
    gesture = null;
    const screen = screenPoint(event);
    if (finished?.kind === 'drag') {
        const {item, original, before} = finished;
        if (item.x !== original.x || item.y !== original.y) commit(() => {}, before);
        announce(board.dataset.overlap === 'true' ? 'A kijelölt bútor átfed egy másik elemet.' : '');
    } else if (finished?.kind === 'tap' && length(screen, finished.screen) < 8) {
        if (tool === 'select') select(null);
        else addDraftPoint(fromScreen(screen));
    }
}
function cancel(event) {
    if (!pointers.has(event.pointerId)) return;
    cancelGesture();
    refresh();
}
board.addEventListener('pointerdown', down);
board.addEventListener('pointermove', move);
board.addEventListener('pointerup', up);
board.addEventListener('pointercancel', cancel);
board.addEventListener('lostpointercapture', cancel);
board.addEventListener('wheel', event => {
    event.preventDefault();
    const screen = screenPoint(event);
    zoomAt(screen, fromScreen(screen), camera.scale * (event.deltaY < 0 ? .9 : 1.1));
}, {passive: false});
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
    refresh();
});
objectPicker.addEventListener('change', () => select(...objectPicker.value.split(':')));
document.querySelectorAll('button[data-tool]').forEach(control =>
    control.addEventListener('click', () => setTool(control.dataset.tool)));
byId('new-project').addEventListener('click', () => askName('Új lakásprojekt', '', name => {
    openNewProject(newProject(id('project'), name));
}));
byId('new-variant').addEventListener('click', () => askName('Berendezési változat másolása', variant().name + ' másolat', copyVariant));
byId('cancel-name').addEventListener('click', () => byId('name-dialog').close('cancel'));
byId('new-wall').addEventListener('click', () => wallInput());
byId('new-furniture').addEventListener('click', () => furnitureInput());
byId('undo').addEventListener('click', undo);
byId('finish').addEventListener('click', finishPolygon);
byId('cancel-draft').addEventListener('click', () => {
    setTool(tool === 'place' ? 'select' : tool);
    inspect();
});
byId('place-center').addEventListener('click', () => placeFurniture(point(camera.x, camera.y)));
byId('fit').addEventListener('click', fit);
byId('zoom-in').addEventListener('click', () => zoom(1 / 1.25));
byId('zoom-out').addEventListener('click', () => zoom(1.25));
new ResizeObserver(draw).observe(board);
bindFileControls({context: () => ({project, variant: variant(), item: getSelected()}), apply: applyImport, announce, makeId: id});
refresh();
fit();
void initialize();
