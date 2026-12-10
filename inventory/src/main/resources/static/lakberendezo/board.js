import {length, lerp, normal, openingFits, outline, point, polygonDistance, wallContour, wallPieces} from './geometry.js';
import {wallEnds} from './project.js';

const namespace = 'http://www.w3.org/2000/svg';
const colors = {wall: '#778b80', wallSelected: '#1e6954', ink: '#24493a', opening: '#237f88', alert: '#a23826'};
const font = 'system-ui, sans-serif';
const toPoints = points => points.map(p => [p.x, p.y].join(',')).join(' ');
const formatter = new Intl.NumberFormat('hu-HU', {maximumFractionDigits: 1});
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

export function paint(board, project, layout, selection, view, draft = [], hover = null, warnings = new Map(), pending = null) {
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
    const selected = (kind, id) => selection?.kind === kind && selection.id === id;
    const picked = selection?.kind === 'furniture' ? layout.furniture.find(f => f.id === selection.id) : null;
    const pickedOutline = picked ? outline(picked) : null;
    const measurements = [];

    project.walls.forEach((wall, index) => {
        const [a, b] = wallEnds(project, wall);
        const size = length(a, b), openings = project.openings.filter(o => o.wallId === wall.id);
        const pieces = wallPieces(a, b, wall.thickness, openings);
        const group = target('wall', wall.id, 'Fal ' + (index + 1));
        const active = selected('wall', wall.id);
        for (const contour of pieces) {
            group.append(svg('polygon', {points: toPoints(contour), fill: active ? colors.wallSelected : colors.wall}));
            if (pickedOutline) measurements.push({kind: 'wall', target: wall.id, ...polygonDistance(pickedOutline, contour)});
        }
        group.append(line(a, b, {stroke: 'transparent', 'stroke-width': Math.max(wall.thickness, 24 * scale)}));
        if (active) {
            const n = normal(a, b), middle = lerp(a, b, .5);
            group.append(text(point(middle.x + n.x * (wall.thickness + 14 * scale),
                middle.y + n.y * (wall.thickness + 14 * scale)), scale, cm(size), {fill: colors.ink}));
            for (const endpoint of [a, b]) group.append(svg('circle', {
                cx: endpoint.x, cy: endpoint.y, r: 5 * scale, fill: '#fbfcf9',
                stroke: colors.wallSelected, 'stroke-width': 2 * scale,
            }));
        }
        fragment.append(group);
        const n = normal(a, b);
        for (const opening of openings) {
            const label = opening.type === 'door' ? 'Ajtó' : 'Ablak';
            const openingGroup = target('opening', opening.id, label);
            const first = lerp(a, b, opening.offset / size), last = lerp(a, b, (opening.offset + opening.width) / size);
            const valid = openingFits(opening, size);
            const ink = valid ? colors.opening : colors.alert;
            openingGroup.append(line(first, last, {stroke: 'transparent', 'stroke-width': 26 * scale}),
                line(first, last, {stroke: ink, 'stroke-width': (selected('opening', opening.id) ? 5 : 3) * scale,
                    'stroke-dasharray': valid && opening.type === 'window' ? '' : [5 * scale, 4 * scale].join(' ')}));
            if (valid && opening.type === 'door') {
                const end = point(first.x + n.x * opening.width * opening.swing, first.y + n.y * opening.width * opening.swing);
                openingGroup.append(line(first, end, {stroke: ink, 'stroke-width': 2 * scale}),
                    svg('path', {d: ['M', last.x, last.y, 'A', opening.width, opening.width, 0, 0,
                        opening.swing > 0 ? 1 : 0, end.x, end.y].join(' '), fill: 'none', stroke: ink, 'stroke-width': scale}));
            }
            if (!valid) openingGroup.append(text(last, scale, '!', {fill: colors.alert, 'font-weight': 700}));
            fragment.append(openingGroup);
        }
    });
    for (const item of layout.furniture) {
        const contour = outline(item);
        const active = picked?.id === item.id;
        const isOther = pickedOutline && !active;
        const pair = isOther ? polygonDistance(pickedOutline, contour) : null;
        if (pair) measurements.push({kind: 'furniture', target: item.id, ...pair});
        const group = target('furniture', item.id, item.name);
        const flagged = warnings.has(item.id);
        if (flagged) group.dataset.placementWarning = 'true';
        group.append(svg('polygon', {points: toPoints(contour), fill: active ? '#bce6cf' : '#e0eddf',
            stroke: pair?.overlap || flagged ? colors.alert : active ? colors.wallSelected : '#5c7e69',
            'stroke-width': (active ? 2.5 : 1.5) * scale, 'data-furniture-outline': item.id}));
        const center = lerp(contour[0], contour[Math.floor(contour.length / 2)], .5);
        group.append(text(center, scale, item.name, {'pointer-events': 'none', fill: colors.ink}));
        fragment.append(group);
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
