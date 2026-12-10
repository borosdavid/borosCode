export const point = (x, y) => ({x, y});
const delta = (a, b) => point(b.x - a.x, b.y - a.y);
const cross = (a, b) => a.x * b.y - a.y * b.x;
const dot = (a, b) => a.x * b.x + a.y * b.y;
const epsilon = 1e-7;
export const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const lerp = (a, b, t) => point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const edges = polygon => polygon.map((p, index) => [p, polygon[(index + 1) % polygon.length]]);

export function bounds(points) {
    const min = point(Infinity, Infinity), max = point(-Infinity, -Infinity);
    for (const p of points) {
        min.x = Math.min(min.x, p.x);
        min.y = Math.min(min.y, p.y);
        max.x = Math.max(max.x, p.x);
        max.y = Math.max(max.y, p.y);
    }
    return {min, max, width: max.x - min.x, height: max.y - min.y};
}

export const rectangle = (width, height) =>
    [point(0, 0), point(width, 0), point(width, height), point(0, height)];

export function transform(item, p, size = bounds(item.points)) {
    const {width, height} = size;
    const radians = (item.rotation ?? 0) * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    const x = (p.x - width / 2) * (item.flipX ? -1 : 1);
    const y = (p.y - height / 2) * (item.flipY ? -1 : 1);
    return point(item.x + width / 2 + x * cos - y * sin, item.y + height / 2 + x * sin + y * cos);
}

export function outline(item) {
    const size = bounds(item.points);
    return item.points.map(p => transform(item, p, size));
}

function projection(p, a, b) {
    const ab = delta(a, b), size = dot(ab, ab);
    if (!size) return a;
    return lerp(a, b, Math.min(1, Math.max(0, dot(delta(a, p), ab) / size)));
}

function intersection(a, b, c, d) {
    const ab = delta(a, b), cd = delta(c, d), ac = delta(a, c);
    const determinant = cross(ab, cd);
    if (Math.abs(determinant) < epsilon) return null;
    const t = cross(ac, cd) / determinant, u = cross(ac, ab) / determinant;
    if (t < -epsilon || t > 1 + epsilon || u < -epsilon || u > 1 + epsilon) return null;
    return {p: lerp(a, b, t), crossing: t > epsilon && t < 1 - epsilon && u > epsilon && u < 1 - epsilon};
}

function nearestSegments(a, b, c, d) {
    const hit = intersection(a, b, c, d);
    if (hit) return {distance: 0, from: hit.p, to: hit.p, crossing: hit.crossing};
    const pairs = [[a, projection(a, c, d)], [b, projection(b, c, d)],
        [projection(c, a, b), c], [projection(d, a, b), d]];
    let closest = {distance: Infinity};
    for (const [from, to] of pairs) {
        const distance = length(from, to);
        if (distance < closest.distance) closest = {distance, from, to};
    }
    return closest;
}

function contains(p, polygon) {
    let inside = false;
    for (const [a, b] of edges(polygon)) {
        if (length(p, projection(p, a, b)) < epsilon) return false;
        if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) {
            inside = !inside;
        }
    }
    return inside;
}

const area = polygon => edges(polygon).reduce((sum, [a, b]) => sum + cross(a, b), 0);

function containsInterior(source, target) {
    if (source.some(p => contains(p, target))) return true;
    const orientation = Math.sign(area(source));
    return edges(source).some(([a, b]) => {
        const midpoint = lerp(a, b, 0.5);
        // Probe just inside the edge to distinguish coincident contours from touching edges.
        const n = normal(a, b);
        return contains(point(midpoint.x + n.x * orientation * 0.0001,
            midpoint.y + n.y * orientation * 0.0001), target);
    });
}

export function polygonDistance(first, second) {
    let closest = {distance: Infinity};
    for (const [a, b] of edges(first)) {
        for (const [c, d] of edges(second)) {
            const pair = nearestSegments(a, b, c, d);
            if (pair.crossing) return {...pair, overlap: true};
            if (pair.distance < closest.distance) closest = pair;
        }
    }
    const overlap = containsInterior(first, second) || containsInterior(second, first);
    return {...closest, overlap, distance: overlap ? 0 : closest.distance};
}

export function simplePolygon(points) {
    if (points.length < 3 || Math.abs(area(points)) < epsilon) return false;
    const segments = edges(points);
    for (let i = 0; i < segments.length; i++) {
        const [a, b] = segments[i];
        if (length(a, b) < epsilon) return false;
        const next = points[(i + 2) % points.length];
        if (Math.abs(cross(delta(a, b), delta(b, next))) < epsilon && dot(delta(a, b), delta(b, next)) < 0) {
            return false;
        }
        for (let j = i + 2; j < segments.length; j++) {
            if (i === 0 && j === segments.length - 1) continue;
            if (nearestSegments(a, b, ...segments[j]).distance < epsilon) return false;
        }
    }
    return true;
}

export function normal(a, b) {
    const size = length(a, b);
    return point((a.y - b.y) / size, (b.x - a.x) / size);
}

export function openingFits(opening, wallLength) {
    return opening.offset >= 0 && opening.width > 0 && opening.offset + opening.width <= wallLength + epsilon;
}

export function wallContour(a, b, thickness) {
    const n = normal(a, b), x = n.x * thickness / 2, y = n.y * thickness / 2;
    return [point(a.x + x, a.y + y), point(b.x + x, b.y + y),
        point(b.x - x, b.y - y), point(a.x - x, a.y - y)];
}

export function wallPieces(a, b, thickness, openings) {
    const distance = length(a, b);
    const intervals = openings.filter(o => openingFits(o, distance)).sort((first, second) => first.offset - second.offset);
    const shapes = [];
    let cursor = 0;
    for (const opening of intervals) {
        if (opening.offset > cursor) shapes.push([cursor, opening.offset]);
        cursor = Math.max(cursor, opening.offset + opening.width);
    }
    if (cursor < distance - epsilon) shapes.push([cursor, distance]);
    return shapes.map(([from, to]) => wallContour(lerp(a, b, from / distance), lerp(a, b, to / distance), thickness));
}
