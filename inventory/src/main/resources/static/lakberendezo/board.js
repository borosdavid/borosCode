import {bounds, length, lerp, normal, openingFits, outline, point, polygonDistance, wallPieces} from './geometry.js';
import {boxPolygon, endpoint, fixedPolygon, fixtureNames, fixturePoint, localZones, openingMotion, openingNames} from './features.js';
import {rooms} from './placement.js';
import {wallEnds} from './project.js';

const namespace = 'http://www.w3.org/2000/svg';
const colors = {wall: '#778b80', wallSelected: '#1e6954', ink: '#24493a', opening: '#237f88', alert: '#a23826'};
const font = 'system-ui, sans-serif';
const toPoints = points => points.map(p => [p.x, p.y].join(',')).join(' ');
const formatter = new Intl.NumberFormat('hu-HU', {maximumFractionDigits: 1});
const areaFormatter = new Intl.NumberFormat('hu-HU', {maximumFractionDigits: 2});
export const cm = mm => formatter.format(mm / 10) + ' cm';

function svg(name, attributes, content) {
    const element = document.createElementNS(namespace, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (content !== undefined) element.textContent = content;
    return element;
}

function line(a, b, attrs) {
    return svg('line', {x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs});
}

function text(p, scale, label, attrs = {}) {
    return svg('text', {x: p.x, y: p.y, 'font-size': 12 * scale, 'font-family': font,
        'text-anchor': 'middle', 'dominant-baseline': 'middle', ...attrs}, label);
}

function target(kind, id, label) {
    const node = svg('g', {'data-kind': kind, 'data-id': id, 'aria-label': label});
    node.append(svg('title', {}, label));
    return node;
}

export function paint(board, project, layout, selection, view, draft = [], hover = null, warnings = new Map(), pending = null, settings = {}) {
    const {x, y, width, height, scale} = view;
    board.setAttribute('viewBox', [x, y, width, height].join(' '));
    const gridSize = 250 * Math.max(1, Math.ceil(8 * scale / 250));
    const gridId = board.id + '-grid';
    const pattern = svg('pattern', {id: gridId, width: gridSize, height: gridSize, patternUnits: 'userSpaceOnUse'});
    pattern.append(svg('path', {d: 'M 0 0 H ' + gridSize + ' M 0 0 V ' + gridSize,
        fill: 'none', stroke: '#cfdcd2', 'stroke-width': scale}));
    const defs = svg('defs', {});
    defs.append(pattern);
    const fragment = document.createDocumentFragment();
    fragment.append(defs, svg('rect', {x, y, width, height, fill: `url(#${gridId})`}));
    const {mode, group = new Set(), showFurniture = true, reference, roomList = rooms(project), trial, changed = new Set(),
        roomLabels = true, zoneLabels = true} = settings;
    if (project.underlay) {
        const {x, y, width, depth, image, opacity} = project.underlay;
        const underlay = svg('image', {x, y, width, height: depth, href: image, opacity, preserveAspectRatio: 'none',
            'pointer-events': 'none'});
        fragment.append(underlay);
    }
    const selected = (kind, id) => (selection?.kind === kind && selection.id === id) || (kind === 'furniture' && group.has(id));
    const picked = selection?.kind === 'furniture' ? layout.furniture.find(f => f.id === selection.id) : null;
    const pickedOutline = picked ? outline(picked) : null;
    const measurements = [];

    project.walls.forEach((wall, index) => {
        const [a, b] = wallEnds(project, wall);
        const size = length(a, b), openings = project.openings.filter(o => o.wallId === wall.id);
        const pieces = wallPieces(a, b, wall.thickness, openings);
        const group = target('wall', wall.id, 'Fal ' + (index + 1));
        const active = selected('wall', wall.id) || reference === wall.id;
        for (const contour of pieces) {
            group.append(svg('polygon', {points: toPoints(contour), fill: active ? colors.wallSelected : colors.wall}));
            if (pickedOutline) measurements.push({kind: 'wall', target: wall.id, ...polygonDistance(pickedOutline, contour)});
        }
        group.append(line(a, b, {stroke: 'transparent', 'stroke-width': Math.max(wall.thickness, 24 * scale)}));
        if (active) {
            const n = normal(a, b), middle = lerp(a, b, .5);
            group.append(text(point(middle.x + n.x * (wall.thickness + 14 * scale),
                middle.y + n.y * (wall.thickness + 14 * scale)), scale, cm(size), {fill: colors.ink}));
            for (const endpoint of mode === 'furnish' ? [] : [a, b]) group.append(svg('circle', {
                cx: endpoint.x, cy: endpoint.y, 'data-node': endpoint.id, r: 5 * scale, fill: '#fbfcf9',
                stroke: colors.wallSelected, 'stroke-width': 2 * scale,
            }));
        }
        fragment.append(group);
        for (const opening of openings) {
            const label = openingNames[opening.type];
            const openingGroup = target('opening', opening.id, label);
            const first = lerp(a, b, opening.offset / size), last = lerp(a, b, (opening.offset + opening.width) / size);
            const valid = openingFits(opening, size);
            const ink = valid ? colors.opening : colors.alert;
            openingGroup.append(line(first, last, {stroke: 'transparent', 'stroke-width': 26 * scale}),
                line(first, last, {stroke: ink, 'stroke-width': (selected('opening', opening.id) ? 5 : 3) * scale,
                    'stroke-dasharray': valid && opening.type === 'window' ? '' : [5 * scale, 4 * scale].join(' ')}));
            const motion = openingMotion(opening, a, b);
            if (motion.length) {
                openingGroup.append(svg('polygon', {points: toPoints(motion), fill: ink,
                    'fill-opacity': mode === 'furnish' ? .14 : .06, stroke: ink, 'stroke-width': scale,
                    'pointer-events': 'none', 'data-door-motion': opening.id}));
                if (opening.type === 'door') openingGroup.append(line(motion[0], motion.at(-1), {
                    stroke: ink, 'stroke-width': 2 * scale, 'pointer-events': 'none'}),
                svg('circle', {cx: motion[0].x, cy: motion[0].y, r: 3 * scale, fill: ink}));
            }
            if (!valid) openingGroup.append(text(last, scale, '!', {fill: colors.alert, 'font-weight': 700}));
            fragment.append(openingGroup);
        }
    });
    for (const item of project.fixed ?? []) {
        const contour = fixedPolygon(item), group = target('fixed', item.id, item.name);
        group.append(svg('polygon', {points: toPoints(contour), fill: '#d8c6a9',
            stroke: selected('fixed', item.id) ? colors.wallSelected : '#886b41', 'stroke-width': 2 * scale}),
        text(point(item.x + item.width / 2, item.y + item.depth / 2), scale, item.name,
            {'pointer-events': 'none', fill: colors.ink}));
        if (pickedOutline) measurements.push({kind: 'wall', target: item.id, ...polygonDistance(pickedOutline, contour)});
        fragment.append(group);
    }
    for (const strip of layout.strips ?? []) {
        const group = target('strip', strip.id, strip.name);
        group.append(svg('polygon', {points: toPoints(boxPolygon(strip)), fill: '#f6c95d', 'fill-opacity': .28,
            stroke: '#9b6b0d', 'stroke-width': scale, 'stroke-dasharray': [6 * scale, 4 * scale].join(' ')}));
        fragment.append(group);
    }
    for (const {area, anchor, label} of roomLabels ? roomList : []) {
        const group = target('room', label?.id ?? '', label?.name ?? 'Helyiség');
        const shown = area === null ? 'Terület nem számítható' : areaFormatter.format(area) + ' m²';
        group.append(text(anchor, scale, label ? label.name + ' · ' + shown : shown, {
            fill: '#455d50', stroke: '#fbfcf9', 'stroke-width': 3 * scale, 'paint-order': 'stroke', 'data-room-area': area ?? '',
        }));
        fragment.append(group);
    }
    for (const item of showFurniture ? layout.furniture : []) {
        const contour = outline(item);
        const active = selected('furniture', item.id);
        const isOther = pickedOutline && !active;
        const pair = isOther ? polygonDistance(pickedOutline, contour) : null;
        if (pair) measurements.push({kind: 'furniture', target: item.id, ...pair});
        const group = target('furniture', item.id, item.name);
        const flagged = warnings.has(item.id);
        if (flagged) group.dataset.placementWarning = 'true';
        if (mode === 'floor') {
            group.setAttribute('opacity', '.36');
            group.setAttribute('pointer-events', 'none');
        }
        if (zoneLabels && mode !== 'floor') for (const zone of localZones(item)) {
            group.append(svg('polygon', {points: toPoints(zone.polygon), fill: '#65a4bf', 'fill-opacity': .12,
                stroke: '#2d728c', 'stroke-width': scale, 'stroke-dasharray': [5 * scale, 4 * scale].join(' '),
                'pointer-events': 'none', 'data-clearance': zone.name}));
        }
        group.append(svg('polygon', {points: toPoints(contour), fill: changed.has(item.id) ? '#ffe4a1' : active ? '#bce6cf' : '#e0eddf',
            stroke: pair?.overlap || flagged ? colors.alert : active ? colors.wallSelected : '#5c7e69',
            'stroke-width': (active ? 2.5 : 1.5) * scale, 'data-furniture-outline': item.id}));
        const center = lerp(contour[0], contour[Math.floor(contour.length / 2)], .5);
        group.append(text(center, scale, item.name + (item.locked ? ' · rögzítve' : ''), {'pointer-events': 'none', fill: colors.ink}));
        if (mode === 'studio') {
            const {min, max, width, height} = bounds(contour);
            const offset = 16 * scale;
            const top = point((min.x + max.x) / 2, min.y - offset);
            const side = point(min.x - 26 * scale, (min.y + max.y) / 2);
            const front = point((min.x + max.x) / 2, max.y + offset);
            group.append(text(top, scale, cm(width), {fill: colors.ink}),
                text(side, scale, cm(height), {fill: colors.ink}),
                text(front, scale, 'Elöl', {fill: colors.opening}),
                line(point(min.x, max.y), point(max.x, max.y), {stroke: colors.opening, 'stroke-width': 2 * scale}));
        }
        fragment.append(group);
    }
    for (const fixture of project.fixtures ?? []) {
        const p = fixturePoint(project, fixture);
        if (!p) continue;
        const group = target('fixture', fixture.id, fixtureNames[fixture.type]);
        group.append(svg('circle', {cx: p.x, cy: p.y, r: (selected('fixture', fixture.id) ? 10 : 8) * scale,
            fill: '#fbfcf9', stroke: selected('fixture', fixture.id) ? colors.wallSelected : colors.opening, 'stroke-width': 2 * scale}),
        text(p, scale, fixture.type === 'outlet' ? 'D' : 'K', {fill: colors.ink, 'pointer-events': 'none'}));
        fragment.append(group);
    }
    for (const measure of layout.measures ?? []) {
        if (measure.hidden) continue;
        const a = endpoint(project, layout, measure.a), b = endpoint(project, layout, measure.b);
        const missing = a.missing || b.missing, group = target('measure', measure.id, 'Mérővonal');
        const active = selected('measure', measure.id);
        group.append(line(a, b, {stroke: 'transparent', 'stroke-width': 22 * scale}),
            line(a, b, {stroke: missing ? colors.alert : colors.opening, 'stroke-width': (active ? 3 : 1.5) * scale,
                'stroke-dasharray': missing ? [6 * scale, 4 * scale].join(' ') : '', 'data-measure-line': measure.id}),
            text(lerp(a, b, .5), scale, cm(length(a, b)) + (missing ? ' · hiányzó elem' : ''), {
                fill: missing ? colors.alert : colors.ink, stroke: '#fbfcf9', 'stroke-width': 4 * scale, 'paint-order': 'stroke',
            }));
        fragment.append(group);
    }
    if (trial) {
        const {a, b, accepted, label} = trial;
        fragment.append(line(a, b, {stroke: accepted ? colors.opening : colors.alert, 'stroke-width': 5 * scale,
            'stroke-opacity': .68, 'pointer-events': 'none', 'data-opening-trial': accepted}),
        text(lerp(a, b, .5), scale, label, {fill: accepted ? colors.ink : colors.alert, stroke: '#fbfcf9',
            'stroke-width': 4 * scale, 'paint-order': 'stroke', 'pointer-events': 'none'}));
    }
    if (pending) fragment.append(svg('polygon', {points: toPoints(outline(pending)), fill: '#bce6cf',
        'fill-opacity': .6, stroke: colors.wallSelected, 'stroke-width': 2 * scale,
        'stroke-dasharray': [6 * scale, 4 * scale].join(' '), 'pointer-events': 'none'}));
    const nearest = measurements.sort((a, b) => a.distance - b.distance);
    const collides = nearest.some(m => m.overlap);
    if (collides && pickedOutline) fragment.append(svg('polygon', {points: toPoints(pickedOutline), fill: 'none',
        stroke: colors.alert, 'stroke-width': 3 * scale, 'pointer-events': 'none', 'data-overlap': 'true'}));
    for (const kind of ['wall', 'furniture']) {
        const measure = nearest.find(m => m.kind === kind && !m.overlap);
        if (!measure || measure.distance > 1800) continue;
        const mark = svg('g', {'pointer-events': 'none', 'data-measure': kind, 'data-mm': Math.round(measure.distance)});
        mark.append(line(measure.from, measure.to, {stroke: colors.opening, 'stroke-width': 2 * scale}));
        const middle = lerp(measure.from, measure.to, .5);
        mark.append(text(point(middle.x, middle.y - 9 * scale), scale, cm(measure.distance), {
            fill: '#155962', stroke: '#f0f5ef', 'stroke-width': 4 * scale, 'paint-order': 'stroke', 'font-weight': 700,
        }));
        fragment.append(mark);
    }
    if (draft.length) {
        const points = hover ? [...draft, hover] : draft;
        fragment.append(svg('polyline', {points: toPoints(points), fill: 'none', stroke: colors.wallSelected,
            'stroke-width': 2 * scale, 'stroke-dasharray': [5 * scale, 4 * scale].join(' '), 'pointer-events': 'none'}));
        for (const p of draft) fragment.append(svg('circle', {cx: p.x, cy: p.y, r: 4 * scale, fill: colors.wallSelected}));
    }
    board.replaceChildren(fragment);
    return collides;
}
