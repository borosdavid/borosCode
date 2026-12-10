import {bounds, length, openingFits, point, simplePolygon} from './geometry.js';

export const coordinateLimit = 1000000;
export const maxFileSize = 1024 * 1024;
const idPattern = /^[A-Za-z0-9_-]{1,80}$/;
const types = ['floorPlan', 'furniture', 'project'];
const header = type => ({version: 1, type, unit: 'mm'});
const pair = ({x, y}) => [x, y];

function requireValue(valid, field, message) {
    if (!valid) throw new Error(`${field}: ${message}`);
}
function record(value, field) {
    requireValue(value && typeof value === 'object' && !Array.isArray(value), field, 'objektum szükséges.');
    return value;
}
function list(value, field, max, min = 0) {
    requireValue(Array.isArray(value) && value.length >= min && value.length <= max,
        field, `${min}–${max} elemű lista szükséges.`);
    return value;
}
function string(value, field, max = 80) {
    requireValue(typeof value === 'string' && value.trim().length && value.length <= max,
        field, `1–${max} karakteres szöveg szükséges.`);
    return value.trim();
}
function identifier(value, field) {
    requireValue(typeof value === 'string' && idPattern.test(value), field, 'érvénytelen azonosító.');
    return value;
}
function unique(value, used, field) {
    const key = identifier(value, field);
    requireValue(!used.has(key), field, 'ismétlődő azonosító.');
    used.add(key);
    return key;
}
function integer(value, field, min = -coordinateLimit, max = coordinateLimit) {
    requireValue(Number.isInteger(value) && value >= min && value <= max,
        field, `${min} és ${max} közötti egész milliméterérték szükséges.`);
    return value;
}
function coordinates(value, field) {
    const [x, y] = list(value, field, 2, 2);
    return point(integer(x, `${field}[0]`), integer(y, `${field}[1]`));
}
function contour(value, field) {
    const points = list(value, field, 64, 3).map((vertex, i) => coordinates(vertex, `${field}[${i}]`));
    requireValue(simplePolygon(points), field, 'egyszerű, önmetszés nélküli sokszög szükséges.');
    const {min, width, height} = bounds(points);
    requireValue(width <= coordinateLimit && height <= coordinateLimit, field, 'a kontúr befoglaló mérete túl nagy.');
    return points.map(p => point(p.x - min.x, p.y - min.y));
}
function floorGeometry(data, path, makeId) {
    const nodes = new Map(), wallIds = new Set(), openingIds = new Set(), bySource = new Map();
    function nodeAt(p) {
        const key = pair(p).join(',');
        if (!nodes.has(key)) nodes.set(key, {id: makeId('node'), ...p});
        return nodes.get(key).id;
    }
    const walls = list(data.walls, `${path}.walls`, 300).map((entry, i) => {
        const field = `${path}.walls[${i}]`, wall = record(entry, field);
        const source = unique(wall.id, wallIds, `${field}.id`);
        const a = coordinates(wall.from, `${field}.from`), b = coordinates(wall.to, `${field}.to`);
        const size = length(a, b);
        requireValue(size > 0, field, 'a fal két végpontja egybeesik.');
        const id = makeId('wall');
        bySource.set(source, {id, size});
        return {id, start: nodeAt(a), end: nodeAt(b), thickness: integer(wall.thickness, `${field}.thickness`, 1, 5000)};
    });
    const openings = list(data.openings, `${path}.openings`, 600).map((entry, i) => {
        const field = `${path}.openings[${i}]`, opening = record(entry, field);
        unique(opening.id, openingIds, `${field}.id`);
        const wall = bySource.get(identifier(opening.wallId, `${field}.wallId`));
        requireValue(wall, `${field}.wallId`, 'a hivatkozott fal nem létezik.');
        requireValue(['door', 'window'].includes(opening.type), `${field}.type`, 'door vagy window szükséges.');
        const result = {id: makeId('opening'), wallId: wall.id, type: opening.type,
            offset: integer(opening.offset, `${field}.offset`, 0, 3 * coordinateLimit),
            width: integer(opening.width, `${field}.width`, 1, 3 * coordinateLimit)};
        requireValue(openingFits(result, wall.size), field, 'a nyílászáró túlnyúlik a falon.');
        if (result.type === 'door') {
            requireValue([-1, 1].includes(opening.swing), `${field}.swing`, 'az ajtó nyitásiránya -1 vagy 1.');
            result.swing = opening.swing;
        }
        return result;
    });
    return {nodes: [...nodes.values()], walls, openings};
}
function furnitureShape(data, path) {
    return {name: string(data.name, `${path}.name`), points: contour(data.outline, `${path}.outline`)};
}
function readVariants(data, makeId) {
    const variantIds = new Set(), furnitureIds = new Map();
    let total = 0, vertices = 0;
    return list(data, 'variants', 30, 1).map((entry, i) => {
        const field = `variants[${i}]`, layout = record(entry, field), localIds = new Set();
        unique(layout.id, variantIds, `${field}.id`);
        const name = string(layout.name, `${field}.name`);
        const furniture = list(layout.furniture, `${field}.furniture`, 200).map((entry, index) => {
            const path = `${field}.furniture[${index}]`, item = record(entry, path);
            const source = unique(item.id, localIds, `${path}.id`);
            if (!furnitureIds.has(source)) furnitureIds.set(source, makeId('furniture'));
            requireValue(Number.isFinite(item.rotation) && item.rotation >= 0 && item.rotation < 360,
                `${path}.rotation`, '0 és 360 fok közötti érték szükséges, 360 nélkül.');
            const shape = furnitureShape(item, path);
            vertices += shape.points.length;
            requireValue(++total <= 1200 && vertices <= 12000, path, 'a projektben túl sok a bútor vagy a kontúrpont.');
            const {x, y} = coordinates(item.position, `${path}.position`);
            return {...shape, id: furnitureIds.get(source), x, y, rotation: item.rotation};
        });
        return {id: makeId('variant'), name, furniture};
    });
}
function reviewNotes(data) {
    return list(data === undefined ? [] : data, 'uncertainties', 100).map((entry, i) => {
        const path = `uncertainties[${i}]`, item = record(entry, path);
        requireValue(['estimated', 'missing'].includes(item.status), `${path}.status`, 'estimated vagy missing szükséges.');
        return {field: string(item.field, `${path}.field`, 160), status: item.status,
            note: string(item.note, `${path}.note`, 300)};
    });
}
export function readDocument(data, makeId) {
    let sequence = 0;
    makeId ??= kind => `${kind}-${++sequence}`;
    record(data, 'JSON');
    requireValue(types.includes(data.type), 'type', 'ismeretlen dokumentumtípus.');
    requireValue(data.version === 1, 'version', 'a szerkesztő az 1-es verziót kezeli.');
    requireValue(data.unit === 'mm', 'unit', 'mm mértékegység szükséges.');
    const result = {type: data.type, uncertainties: reviewNotes(data.uncertainties)};
    if (data.type === 'furniture') return {...result, furniture: furnitureShape(data, 'furniture')};
    if (data.type === 'floorPlan') return {...result,
        name: data.name === undefined ? undefined : string(data.name, 'name'), geometry: floorGeometry(data, 'floorPlan', makeId)};
    return {...result, project: {name: string(data.name, 'name'),
        ...floorGeometry(record(data.floorPlan, 'floorPlan'), 'floorPlan', makeId), variants: readVariants(data.variants, makeId)}};
}
export function parseDocument(text, makeId) {
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error('A fájl nem olvasható érvényes JSON-ként.');
    }
    return readDocument(data, makeId);
}
function writeGeometry(project) {
    const nodes = new Map(project.nodes.map(node => [node.id, node]));
    return {
        walls: project.walls.map(({id, start, end, thickness}) => ({id, from: pair(nodes.get(start)), to: pair(nodes.get(end)), thickness})),
        openings: project.openings.map(({id, type, wallId, offset, width, swing}) => ({id, type, wallId, offset, width, swing})),
    };
}
const writeShape = item => ({name: item.name, outline: item.points.map(pair)});
export function exportDocument(type, project, item) {
    let data;
    if (type === 'furniture') data = {...header(type), ...writeShape(item)};
    else if (type === 'floorPlan') data = {...header(type), name: project.name, ...writeGeometry(project)};
    else data = {...header(type), name: project.name, floorPlan: writeGeometry(project),
        variants: project.variants.map(({id, name, furniture}) => ({id, name, furniture: furniture.map(item =>
            ({id: item.id, ...writeShape(item), position: [item.x, item.y], rotation: item.rotation}))}))};
    readDocument(data);
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], {type: 'application/json;charset=utf-8'});
    requireValue(blob.size <= maxFileSize, 'JSON', 'az export túllépi az 1 MiB-os importálási határt.');
    return blob;
}
