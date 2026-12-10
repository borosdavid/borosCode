import {bounds, lerp, normal, point, outline, polygonDistance, simplePolygon, wallPieces} from './geometry.js';

const epsilon = 1e-6;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const difference = (a, b) => ({x: a.x - b.x, y: a.y - b.y});
const segments = polygon => polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]]);
const includes = ({min, max}, p) =>
    p.x >= min.x - epsilon && p.x <= max.x + epsilon && p.y >= min.y - epsilon && p.y <= max.y + epsilon;
const intersects = (a, b) => a.max.x >= b.min.x - epsilon && b.max.x >= a.min.x - epsilon &&
    a.max.y >= b.min.y - epsilon && b.max.y >= a.min.y - epsilon;
const key = (a, b) => `${a.id}|${b.id}`;

function boundedFaces(project, nodes) {
    const adjacent = new Map(project.nodes.map(n => [n.id, new Set()]));
    for (const wall of project.walls) {
        adjacent.get(wall.start).add(wall.end);
        adjacent.get(wall.end).add(wall.start);
    }
    // Walls that do not belong to a cycle still collide with furniture, but cannot bound a room.
    const visitedAt = new Map(), bridges = [];
    function findBridges(id, parent) {
        const order = visitedAt.size;
        visitedAt.set(id, order);
        let earliest = order;
        for (const other of adjacent.get(id)) {
            if (other === parent) continue;
            if (visitedAt.has(other)) {
                earliest = Math.min(earliest, visitedAt.get(other));
            } else {
                const reachable = findBridges(other, id);
                if (reachable > order) bridges.push([id, other]);
                earliest = Math.min(earliest, reachable);
            }
        }
        return earliest;
    }
    for (const id of adjacent.keys()) {
        if (!visitedAt.has(id)) findBridges(id);
    }
    for (const [a, b] of bridges) {
        adjacent.get(a).delete(b);
        adjacent.get(b).delete(a);
    }
    const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
    const ordered = new Map([...adjacent].map(([id, neighbors]) => [id, [...neighbors].map(id => nodes.get(id))
        .sort((a, b) => angle(nodes.get(id), a) - angle(nodes.get(id), b))]));
    const visited = new Set(), faces = [];
    for (const node of project.nodes) {
        for (const next of ordered.get(node.id)) {
            if (visited.has(key(node, next))) continue;
            const face = [];
            let a = node, b = next;
            while (!visited.has(key(a, b))) {
                visited.add(key(a, b));
                face.push(a);
                const neighbors = ordered.get(b.id);
                const i = neighbors.indexOf(a);
                [a, b] = [b, neighbors[(i + neighbors.length - 1) % neighbors.length]];
            }
            const edges = segments(face);
            if (edges.reduce((sum, [a, b]) => sum + cross(a, b), 0) > epsilon && simplePolygon(face)) {
                faces.push({edges, box: bounds(face)});
            }
        }
    }
    return faces;
}
function inside(p, face) {
    if (!includes(face.box, p)) return false;
    let hit = false;
    for (const [a, b] of face.edges) {
        const ab = difference(b, a), ap = difference(p, a);
        const distance = Math.abs(cross(ab, ap)) / Math.hypot(ab.x, ab.y);
        if (distance < epsilon && includes(bounds([a, b]), p)) return true;
        if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * ab.x / ab.y) hit = !hit;
    }
    return hit;
}
function intersectionFraction(a, b, c, d) {
    const ab = difference(b, a), cd = difference(d, c), ac = difference(c, a);
    const determinant = cross(ab, cd);
    if (Math.abs(determinant) < epsilon) return null;
    const t = cross(ac, cd) / determinant, u = cross(ac, ab) / determinant;
    return t > 0 && t < 1 && u >= -epsilon && u <= 1 + epsilon ? t : null;
}
function planContains(polygon, faces, perimeter) {
    const isInside = p => faces.some(face => inside(p, face));
    if (!polygon.every(isInside)) return false;
    return segments(polygon).every(([a, b]) => {
        const box = bounds([a, b]), splits = [0, 1];
        for (const {edge: [c, d], box: edgeBox} of perimeter) {
            if (!intersects(box, edgeBox)) continue;
            const t = intersectionFraction(a, b, c, d);
            if (t !== null) splits.push(t);
        }
        splits.sort((a, b) => a - b);
        return splits.slice(1).every((t, i) => isInside(lerp(a, b, (t + splits[i]) / 2)));
    });
}
export function placementWarnings(geometry, variants) {
    const nodes = new Map(geometry.nodes.map(n => [n.id, n]));
    const openings = new Map(geometry.walls.map(wall => [wall.id, []]));
    for (const opening of geometry.openings) openings.get(opening.wallId)?.push(opening);
    const walls = geometry.walls.flatMap(wall =>
        wallPieces(nodes.get(wall.start), nodes.get(wall.end), wall.thickness, openings.get(wall.id)))
        .map(polygon => ({polygon, box: bounds(polygon)}));
    const faces = boundedFaces(geometry, nodes);
    const boundary = new Map();
    for (const face of faces) {
        for (const edge of face.edges) {
            const [a, b] = edge;
            if (!boundary.delete(key(b, a))) boundary.set(key(a, b), {edge, box: bounds(edge)});
        }
    }
    const perimeter = [...boundary.values()];
    return new Map(variants.map(variant => {
        const problems = new Map();
        for (const item of variant.furniture) {
            const polygon = outline(item), box = bounds(polygon);
            const overlap = walls.some(wall => intersects(box, wall.box) && polygonDistance(polygon, wall.polygon).overlap);
            const outside = faces.length > 0 && !planContains(polygon, faces, perimeter);
            if (overlap || outside) problems.set(item.id, {overlap, outside});
        }
        return [variant.id, problems];
    }));
}


export function rooms(project) {
    const nodes = new Map(project.nodes.map(n => [n.id, n]));
    const directed = new Map(project.walls.flatMap(w => [[w.start + '|' + w.end, w], [w.end + '|' + w.start, w]]));
    const named = new Set();
    const results = boundedFaces(project, nodes).map(face => {
        const offsets = face.edges.map(([a, b]) => {
            const n = normal(a, b), half = directed.get(key(a, b)).thickness / 2;
            return [point(a.x + n.x * half, a.y + n.y * half), point(b.x + n.x * half, b.y + n.y * half)];
        });
        const polygon = offsets.map(([a, b], index) => {
            const [c, d] = offsets[(index + offsets.length - 1) % offsets.length];
            const ab = difference(b, a), cd = difference(d, c), determinant = cross(ab, cd);
            if (Math.abs(determinant) < epsilon) return a;
            const t = cross(difference(c, a), cd) / determinant;
            return lerp(a, b, t);
        });
        const area = segments(polygon).reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2;
        const valid = area > epsilon && simplePolygon(polygon) && polygon.every(p => inside(p, face));
        const first = polygon[0], center = lerp(first, polygon[1], .5), inward = normal(first, polygon[1]);
        const middle = lerp(face.box.min, face.box.max, .5);
        const label = (project.roomNames ?? []).find(item => !named.has(item.id) && inside(item, face));
        if (label) named.add(label.id);
        const anchor = label ?? (inside(middle, face) ? middle : point(center.x + inward.x * 100, center.y + inward.y * 100));
        return {area: valid ? area / 1e6 : null, anchor, label, face};
    });
    for (const label of project.roomNames ?? []) if (!named.has(label.id)) results.push({label, anchor: label, area: null});
    return results;
}


export function roomAt(project, location) {
    return rooms(project).find(room => room.face && inside(location, room.face));
}
