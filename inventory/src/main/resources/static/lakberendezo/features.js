import {bounds, length, lerp, normal, openingFits, outline, point, polygonDistance, rectangle, transform, wallPieces} from './geometry.js';
import {wallEnds} from './project.js';

export const openingNames = {
    door: 'Nyíló ajtó', window: 'Ablak', passage: 'Átjáró', sliding: 'Tolóajtó', folding: 'Harmonikaajtó',
};
export const fixedNames = {radiator: 'Radiátor', column: 'Oszlop', builtIn: 'Beépített elem'};
export const fixtureNames = {outlet: 'Dugalj', switch: 'Kapcsoló'};
export const floorKeys = ['nodes', 'walls', 'openings', 'fixed', 'fixtures', 'roomNames', 'underlay'];
export const normalizeAngle = degrees => (degrees % 360 + 360) % 360;
export const boxPolygon = ({x, y, width, depth}) => rectangle(width, depth).map(p => point(p.x + x, p.y + y));
export function fixedPolygon(item) {
    if (item.shape !== 'ellipse') return boxPolygon(item);
    const {x, y, width, depth} = item;
    return Array.from({length: 48}, (_, i) => {
        const angle = 2 * Math.PI * i / 48;
        return point(x + width * (1 + Math.cos(angle)) / 2, y + depth * (1 + Math.sin(angle)) / 2);
    });
}

export function wallProjection(a, b, p) {
    const size = length(a, b), x = (b.x - a.x) / size, y = (b.y - a.y) / size;
    const offset = (p.x - a.x) * x + (p.y - a.y) * y;
    const nearest = lerp(a, b, Math.max(0, Math.min(1, offset / size)));
    return {offset, distance: length(p, nearest), size};
}

export function openingAvailable(candidate, wallSize, others) {
    return openingFits(candidate, wallSize) && !others.some(o => o.id !== candidate.id && o.wallId === candidate.wallId &&
        openingFits(o, wallSize) && o.offset < candidate.offset + candidate.width && candidate.offset < o.offset + o.width);
}

export function openingMotion(opening, a, b) {
    const size = length(a, b);
    if (!openingFits(opening, size)) return [];
    const first = lerp(a, b, opening.offset / size), last = lerp(a, b, (opening.offset + opening.width) / size);
    const n = normal(a, b);
    if (opening.type === 'door') {
        const hinge = opening.hinge === 'end' ? last : first, closed = hinge === first ? last : first;
        const vx = closed.x - hinge.x, vy = closed.y - hinge.y;
        const angle = (opening.angle ?? 90) * Math.PI / 180 * (opening.swing ?? 1) * (hinge === first ? 1 : -1);
        const steps = Math.max(4, Math.ceil(Math.abs(angle) / (Math.PI / 36)));
        return [hinge, ...Array.from({length: steps + 1}, (_, i) => {
            const r = angle * i / steps;
            return point(hinge.x + vx * Math.cos(r) - vy * Math.sin(r), hinge.y + vx * Math.sin(r) + vy * Math.cos(r));
        })];
    }
    const distance = opening.travel ?? opening.width;
    const side = opening.motionSide ?? 1;
    if (opening.type === 'sliding') {
        const extent = distance;
        const leading = side > 0 ? first : last;
        const tail = point(leading.x + (b.x - a.x) * (opening.width + extent) / size * side,
            leading.y + (b.y - a.y) * (opening.width + extent) / size * side);
        return [leading, tail, point(tail.x + n.x * 80, tail.y + n.y * 80), point(leading.x + n.x * 80, leading.y + n.y * 80)];
    }
    if (opening.type === 'folding') {
        const stacked = side < 0 ? first : last, opposite = side < 0 ? last : first;
        const stackWidth = Math.min(opening.width, Math.max(100, opening.width / 3));
        const edge = lerp(stacked, opposite, stackWidth / opening.width);
        return [opposite, stacked, point(stacked.x + n.x * distance, stacked.y + n.y * distance),
            point(edge.x + n.x * distance, edge.y + n.y * distance)];
    }
    return [];
}

export function wallSolids(project) {
    return project.walls.flatMap(w => wallPieces(...wallEnds(project, w), w.thickness, project.openings.filter(o => o.wallId === w.id)));
}

export function fixturePoint(project, fixture) {
    const wall = project.walls.find(w => w.id === fixture.wallId);
    if (!wall) return null;
    const [a, b] = wallEnds(project, wall), size = length(a, b), n = normal(a, b);
    const center = lerp(a, b, Math.min(size, fixture.offset) / size);
    return point(center.x + n.x * (wall.thickness / 2 + 35) * fixture.side,
        center.y + n.y * (wall.thickness / 2 + 35) * fixture.side);
}
export function localZones(item) {
    return (item.zones ?? []).map(zone => ({name: zone.name, polygon: boxPolygon(zone).map(p => transform(item, p))}));
}

export function distances(first, second, padding = 0) {
    const a = bounds(first), b = bounds(second);
    if (a.max.x + padding < b.min.x || b.max.x + padding < a.min.x ||
        a.max.y + padding < b.min.y || b.max.y + padding < a.min.y) return {distance: Infinity, overlap: false};
    return polygonDistance(first, second);
}

export function endpoint(project, layout, end) {
    if (end.kind === 'wall') {
        const wall = project.walls.find(w => w.id === end.target);
        if (!wall) return {...end, missing: true};
        const [a, b] = wallEnds(project, wall), n = normal(a, b), p = lerp(a, b, end.t);
        return point(p.x + n.x * wall.thickness / 2 * end.side, p.y + n.y * wall.thickness / 2 * end.side);
    }
    if (end.kind === 'furniture') {
        const item = layout.furniture.find(f => f.id === end.target);
        return item ? transform(item, point(end.u * bounds(item.points).width, end.v * bounds(item.points).height)) :
            {...end, missing: true};
    }
    return end;
}

export function rememberEndpoints(project) {
    for (const layout of project.variants) for (const measure of layout.measures ?? []) {
        for (const end of [measure.a, measure.b]) {
            if (end.kind === 'point') continue;
            const location = endpoint(project, layout, end);
            if (!location.missing) Object.assign(end, point(Math.round(location.x), Math.round(location.y)));
        }
    }
}

export function arrangement(project, layout) {
    const walls = wallSolids(project);
    const fixed = (project.fixed ?? []).map(item => ({...item, polygon: fixedPolygon(item)}));
    const furniture = layout.furniture.map(item => ({id: item.id, polygon: outline(item)}));
    const motions = project.openings.map(o => openingMotion(o, ...wallEnds(project, project.walls.find(w => w.id === o.wallId))))
        .filter(p => p.length);
    const warnings = new Map();
    for (const item of layout.furniture) {
        const polygon = outline(item), messages = [];
        const overlap = other => distances(polygon, other).overlap;
        if (furniture.some(other => other.id !== item.id && overlap(other.polygon))) messages.push('másik bútorral átfed');
        if (motions.some(overlap)) messages.push('ajtó mozgástartományába lóg');
        if ((layout.strips ?? []).some(strip => overlap(boxPolygon(strip)))) messages.push('szabadon tartandó sávba lóg');
        for (const obstacle of fixed.filter(obstacle => overlap(obstacle.polygon))) {
            if (obstacle.base === undefined || item.height === undefined) messages.push('beépített elemnél a magasság ellenőrizendő');
            else if (item.height > obstacle.base) messages.push('beépített elemmel átfed');
        }
        for (const fixture of project.fixtures ?? []) {
            const p = fixturePoint(project, fixture);
            if (!p || !overlap(boxPolygon({x: p.x - 100, y: p.y - 100, width: 200, depth: 200}))) continue;
            if (item.height === undefined || fixture.height === undefined) messages.push('csatlakozó magassága ellenőrizendő');
            else if (item.height >= fixture.height) messages.push('csatlakozót eltakarhat');
        }
        for (const opening of project.openings.filter(o => o.type === 'window')) {
            const wall = project.walls.find(w => w.id === opening.wallId), [a, b] = wallEnds(project, wall);
            if (!openingFits(opening, length(a, b))) continue;
            const first = lerp(a, b, opening.offset / length(a, b));
            const last = lerp(a, b, (opening.offset + opening.width) / length(a, b));
            const n = normal(a, b), distance = wall.thickness / 2 + 110;
            const footprint = [point(first.x + n.x * distance, first.y + n.y * distance),
                point(last.x + n.x * distance, last.y + n.y * distance),
                point(last.x - n.x * distance, last.y - n.y * distance), point(first.x - n.x * distance, first.y - n.y * distance)];
            if (!overlap(footprint)) continue;
            if (opening.base === undefined || item.height === undefined) messages.push('ablakpárkánynál a magasság ellenőrizendő');
            else if (item.height > opening.base) messages.push('ablakpárkány alá nem fér');
        }
        for (const zone of localZones(item)) {
            if ([...walls, ...fixed.map(o => o.polygon), ...furniture.filter(o => o.id !== item.id).map(o => o.polygon)]
                .some(other => distances(zone.polygon, other).overlap)) messages.push(zone.name + ' zóna takarásban van');
        }
        if (messages.length) warnings.set(item.id, [...new Set(messages)]);
    }
    return warnings;
}

export const SNAP_GAP = 30;
export const SNAP_RELEASE = 50;
export function dragFitting(project, layout, entries) {
    const excluded = new Set(entries.map(({item}) => item.id));
    const obstacles = [...wallSolids(project), ...(project.fixed ?? []).map(fixedPolygon),
        ...layout.furniture.filter(item => !excluded.has(item.id)).map(outline)];
    const original = entries.map(({item, x, y}) => outline({...item, x, y}));
    let lock = null, last = point(0, 0), ignored = null;
    const shifted = (shape, delta) => shape.map(p => point(p.x + delta.x, p.y + delta.y));
    function compare(delta, i, j) {
        return distances(shifted(original[i], delta), obstacles[j], SNAP_GAP + SNAP_RELEASE);
    }
    return (desired, enabled) => {
        if (!enabled) return desired;
        if (ignored && compare(desired, ignored.i, ignored.j).distance > SNAP_GAP) ignored = null;
        if (lock) {
            const push = (desired.x - lock.at.x) * lock.n.x + (desired.y - lock.at.y) * lock.n.y;
            const sliding = point(desired.x - push * lock.n.x, desired.y - push * lock.n.y);
            if (push > SNAP_RELEASE) {
                ignored = lock;
                lock = null;
            } else if (push < -SNAP_GAP || compare(sliding, lock.i, lock.j).distance > SNAP_GAP) lock = null;
            else {
                last = sliding;
                return sliding;
            }
        }
        let nearest = null;
        for (let i = 0; i < original.length; i++) for (let j = 0; j < obstacles.length; j++) {
            if (ignored?.i === i && ignored.j === j) continue;
            let at = desired, d = compare(at, i, j);
            if (d.distance > SNAP_GAP) continue;
            if (d.overlap) {
                if (compare(last, i, j).overlap) continue;
                let lo = 0, hi = 1;
                for (let step = 0; step < 14; step++) {
                    const mid = (lo + hi) / 2;
                    if (compare(lerp(last, desired, mid), i, j).overlap) hi = mid;
                    else lo = mid;
                }
                at = lerp(last, desired, lo);
                d = compare(at, i, j);
            }
            if (!d.from || d.overlap) continue;
            let toward = point(d.to.x - d.from.x, d.to.y - d.from.y);
            if (length(point(0, 0), toward) < 1e-5) {
                const earlier = compare(lerp(last, at, .99), i, j);
                if (!earlier.from) continue;
                toward = point(earlier.to.x - earlier.from.x, earlier.to.y - earlier.from.y);
            }
            const size = length(point(0, 0), toward);
            if (!size) continue;
            const n = point(toward.x / size, toward.y / size);
            if ((desired.x - last.x) * n.x + (desired.y - last.y) * n.y <= 0) continue;
            const contact = point(at.x + d.to.x - d.from.x, at.y + d.to.y - d.from.y);
            if (!nearest || length(last, contact) < length(last, nearest.at)) nearest = {at: contact, n, i, j};
        }
        lock = nearest;
        last = lock?.at ?? desired;
        return last;
    };
}
