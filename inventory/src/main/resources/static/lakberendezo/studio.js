import {bounds, point, rectangle, simplePolygon} from './geometry.js';
import {coordinateLimit} from './exchange.js';

export const cmValue = value => value === undefined ? '' : Number((value / 10).toFixed(1));
export const mm = (data, name) => Math.round(Number(data.get(name)) * 10);
export const optionalMm = (data, name) => data.get(name) === '' ? undefined : mm(data, name);
export const contourText = points => points.map(p => cmValue(p.x) + ' ' + cmValue(p.y)).join('\n');

export function normalizedContour(points) {
    if (points.length > 64 || !simplePolygon(points)) throw new Error('A kontúr 3–64 pontból álló, egyszerű sokszög legyen.');
    const {min, width, height} = bounds(points);
    if (width > coordinateLimit || height > coordinateLimit) throw new Error('A bútor befoglaló mérete túl nagy.');
    return points.map(p => point(p.x - min.x, p.y - min.y));
}
function readContour(text) {
    return normalizedContour(text.trim().split(/\r?\n/).map(line => {
        const numbers = line.trim().split(/\s+/).map(value => Number(value.replace(',', '.')) * 10);
        if (numbers.length !== 2 || numbers.some(x => !Number.isFinite(x) || Math.abs(x) > coordinateLimit)) {
            throw new Error('A kontúr minden sorában két, szóközzel elválasztott koordináta legyen.');
        }
        return point(...numbers.map(Math.round));
    }));
}

export function scaledContour(points, width, depth) {
    const size = bounds(points);
    return normalizedContour(points.map(p => point(Math.round(p.x * width / size.width), Math.round(p.y * depth / size.height))));
}

export function furnitureFields(shape, dependencies) {
    const {form, input, label, button, applyButton, apply, save, place} = dependencies;
    const points = shape.points;
    const old = bounds(points), oldContour = contourText(points);
    const editor = form('Bútorvázlat', data => {
        const raw = String(data.get('outline'));
        const custom = raw === oldContour ? points : readContour(raw);
        const box = bounds(custom), w = mm(data, 'width'), d = mm(data, 'depth');
        const next = {name: String(data.get('name')).trim(),
            points: scaledContour(custom, raw !== oldContour && w === old.width ? box.width : w,
                raw !== oldContour && d === old.height ? box.height : d),
            zones: zoneFields.flatMap((node, i) => {
                if (!node) return [];
                const name = String(data.get('zone-name-' + i)).trim();
                if (!name) throw new Error('Adj nevet a zónának.');
                return [{name, x: mm(data, 'zone-x-' + i), y: mm(data, 'zone-y-' + i),
                    width: mm(data, 'zone-w-' + i), depth: mm(data, 'zone-d-' + i)}];
            })};
        const height = optionalMm(data, 'height'), note = String(data.get('note')).trim(), url = String(data.get('url')).trim();
        if (!next.name) throw new Error('Adj nevet a bútornak.');
        if (height !== undefined) next.height = height;
        if (note) next.note = note;
        if (url) {
            if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('HTTP vagy HTTPS terméklinket adj meg.');
            next.url = url;
        }
        const action = editor.dataset.action;
        apply(next);
        if (action === 'save') void save(next);
        if (action === 'place') place(next);
    });
    const text = document.createElement('textarea');
    text.name = 'outline';
    text.required = true;
    text.value = oldContour;
    text.spellcheck = false;
    const zones = document.createElement('div'), zoneFields = [];
    zones.className = 'wide lakb-list';
    function addZone(zone) {
        const i = zoneFields.length, fields = document.createElement('fieldset');
        fields.className = 'lakb-zone';
        fields.append(input('Zóna neve', 'zone-name-' + i, zone.name, {type: 'text', wide: true}),
            input('Helyi X (cm)', 'zone-x-' + i, cmValue(zone.x)), input('Helyi Y (cm)', 'zone-y-' + i, cmValue(zone.y)),
            input('Szélesség (cm)', 'zone-w-' + i, cmValue(zone.width), {min: .1}),
            input('Mélység (cm)', 'zone-d-' + i, cmValue(zone.depth), {min: .1}));
        fields.append(button('Zóna törlése', () => {
            zoneFields[i] = null;
            fields.remove();
        }, 'wide'));
        zoneFields.push(fields);
        zones.append(fields);
    }
    (shape.zones ?? []).forEach(addZone);
    const add = button('Szabadon hagyandó zóna hozzáadása', () => {
        if (zoneFields.filter(Boolean).length < 24) addZone({name: '', x: 0, y: old.height, width: old.width, depth: 600});
    }, 'wide');
    const custom = button('Téglalap kontúr', () => {
        if (!editor.reportValidity() && !text.value) return;
        const data = new FormData(editor);
        text.value = contourText(rectangle(mm(data, 'width'), mm(data, 'depth')));
    }, 'wide');
    const action = (name, value) => {
        const control = button(name, () => {
            editor.dataset.action = value;
            editor.requestSubmit();
            delete editor.dataset.action;
        }, 'wide');
        return control;
    };
    editor.append(input('Bútor neve', 'name', shape.name, {type: 'text', wide: true}),
        input('Szélesség (cm)', 'width', cmValue(old.width), {min: .1}),
        input('Mélység (cm)', 'depth', cmValue(old.height), {min: .1}),
        input('Magasság (cm)', 'height', cmValue(shape.height), {min: .1, required: false}),
        input('Megjegyzés', 'note', shape.note ?? '', {type: 'text', wide: true, required: false, maxLength: 500}),
        input('Terméklink', 'url', shape.url ?? '', {type: 'url', wide: true, required: false, maxLength: 500}),
        label('Kontúrpontok (cm, X Y soronként)', text, true), custom, zones, add);
    applyButton(editor);
    editor.append(action('Mentés saját sablonként', 'save'), action('Elhelyezés a berendezésben', 'place'));
}
