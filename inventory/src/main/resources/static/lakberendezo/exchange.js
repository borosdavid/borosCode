import {bounds, length, openingFits, point, simplePolygon} from './geometry.js';

export const coordinateLimit = 1000000;
export const maxFileSize = 1024 * 1024;
const idPattern = /^[A-Za-z0-9_-]{1,80}$/;
const types = ['floorPlan', 'furniture', 'project'];
const header = (type, version) => ({version, type, unit: 'mm'});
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
const subset = (item, keys) => Object.fromEntries(keys.filter(key => item[key] !== undefined).map(key => [key, item[key]]));
const optionalList = (value, field, max, parse) => list(value ?? [], field, max).map((entry, index) =>
    parse(record(entry, field), field + '[' + index + ']'));
function choice(value, values, field) {
    requireValue(values.includes(value), field, 'ismeretlen érték.');
    return value;
}
function fraction(value, field, min = 0, max = 1) {
    requireValue(Number.isFinite(value) && value >= min && value <= max, field, 'érvénytelen szám.');
    return value;
}
function readBox(value, field) {
    return {x: integer(value.x, field), y: integer(value.y, field), width: integer(value.width, field, 1),
        depth: integer(value.depth, field, 1)};
}
function readBoolean(value, field) {
    return choice(value, [true, false], field);
}
const shapeKeys = ['height', 'zones', 'note', 'url'];
const poseKeys = ['flipX', 'flipY', 'locked'];
export const imagePattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
function shapeDetails(data, path) {
    const result = {};
    if (data.height !== undefined) result.height = integer(data.height, path + '.height', 1);
    if (data.note !== undefined) result.note = string(data.note, path + '.note', 500);
    if (data.url !== undefined) {
        const url = string(data.url, path + '.url', 500);
        requireValue(/^https?:\/\/[^\s]+$/i.test(url), path + '.url', 'HTTP vagy HTTPS terméklink szükséges.');
        result.url = url;
    }
    if (data.zones !== undefined) result.zones = optionalList(data.zones, path + '.zones', 24, (zone, field) =>
        ({name: string(zone.name, field + '.name'), ...readBox(zone, field)}));
    return result;
}
function poseDetails(data, field) {
    return Object.fromEntries(poseKeys.filter(key => data[key] !== undefined)
        .map(key => [key, readBoolean(data[key], field + '.' + key)]));
}
function floorDetails(data, field, walls) {
    const seenFixed = new Set(), seenFixtures = new Set(), seenRooms = new Set();
    const fixed = optionalList(data.fixed, field + '.fixed', 200, (item, path) => ({
        id: unique(item.id, seenFixed, path), type: choice(item.type, ['radiator', 'column', 'builtIn'], path),
        name: string(item.name, path), ...readBox(item, path),
        ...(item.shape === undefined ? {} : {shape: choice(item.shape, ['rectangle', 'ellipse'], path)}),
        ...(item.base === undefined ? {} : {base: integer(item.base, path, 0)}),
    }));
    const fixtures = optionalList(data.fixtures, field + '.fixtures', 400, (item, path) => {
        requireValue(walls.has(item.wallId), path, 'a csatlakozó fala nem létezik.');
        return {id: unique(item.id, seenFixtures, path), type: choice(item.type, ['outlet', 'switch'], path),
            wallId: item.wallId, offset: integer(item.offset, path, 0, 3 * coordinateLimit),
            side: choice(item.side, [-1, 1], path), ...(item.height === undefined ? {} : {height: integer(item.height, path, 0)})};
    });
    const roomNames = optionalList(data.roomNames, field + '.roomNames', 150, (item, path) => ({
        id: unique(item.id, seenRooms, path), name: string(item.name, path), x: integer(item.x, path), y: integer(item.y, path),
    }));
    let underlay;
    if (data.underlay !== undefined) {
        const source = record(data.underlay, field + '.underlay'), path = field + '.underlay';
        requireValue(typeof source.image === 'string' && source.image.length <= 420000 &&
            imagePattern.test(source.image), path, 'érvényes JPEG képalátét szükséges.');
        underlay = {...readBox(source, path), image: source.image, opacity: fraction(source.opacity, path),
            locked: readBoolean(source.locked, path)};
    }
    return {fixed, fixtures, roomNames, ...(underlay ? {underlay} : {})};
}
function readEndpoint(entry, field) {
    const value = record(entry, field), {kind} = value;
    const known = point(integer(value.x, field), integer(value.y, field));
    if (kind === 'point') return {kind, ...known};
    const target = identifier(value.target, field);
    if (kind === 'wall') return {kind, target, ...known, t: fraction(value.t, field), side: choice(value.side, [-1, 1], field)};
    return {kind: choice(kind, ['furniture'], field), target, ...known, u: fraction(value.u, field), v: fraction(value.v, field)};
}
function layoutDetails(data, field) {
    const seenStrips = new Set(), seenMeasures = new Set();
    return {strips: optionalList(data.strips, field + '.strips', 150, (strip, path) =>
        ({id: unique(strip.id, seenStrips, path), name: string(strip.name, path), ...readBox(strip, path)})),
    measures: optionalList(data.measures, field + '.measures', 150, (measure, path) => ({
        id: unique(measure.id, seenMeasures, path), hidden: readBoolean(measure.hidden, path),
        a: readEndpoint(measure.a, path + '.a'), b: readEndpoint(measure.b, path + '.b'),
    }))};
}
function floorGeometry(data, path, makeId, version) {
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
        const id = version === 2 ? source : makeId('wall');
        bySource.set(source, {id, size});
        return {id, start: nodeAt(a), end: nodeAt(b), thickness: integer(wall.thickness, `${field}.thickness`, 1, 5000)};
    });
    const openings = list(data.openings, `${path}.openings`, 600).map((entry, i) => {
        const field = `${path}.openings[${i}]`, opening = record(entry, field);
        const source = unique(opening.id, openingIds, `${field}.id`);
        const wall = bySource.get(identifier(opening.wallId, `${field}.wallId`));
        requireValue(wall, `${field}.wallId`, 'a hivatkozott fal nem létezik.');
        choice(opening.type, version === 1 ? ['door', 'window'] : ['door', 'window', 'passage', 'sliding', 'folding'], field + '.type');
        const result = {id: version === 2 ? source : makeId('opening'), wallId: wall.id, type: opening.type,
            offset: integer(opening.offset, `${field}.offset`, 0, 3 * coordinateLimit),
            width: integer(opening.width, `${field}.width`, 1, 3 * coordinateLimit)};
        requireValue(openingFits(result, wall.size) || (version === 2 && opening.overhang === true),
            field, 'a nyílászáró túlnyúlik a falon.');
        if (result.type === 'door') {
            requireValue([-1, 1].includes(opening.swing), `${field}.swing`, 'az ajtó nyitásiránya -1 vagy 1.');
            result.swing = opening.swing;
            if (version === 2 && opening.hinge !== undefined) result.hinge = choice(opening.hinge, ['start', 'end'], field);
            if (version === 2 && opening.angle !== undefined) result.angle = fraction(opening.angle, field, 1, 180);
        }
        if (version === 2 && opening.base !== undefined) result.base = integer(opening.base, field, 0);
        if (result.type === 'sliding' || result.type === 'folding') {
            result.motionSide = choice(opening.motionSide, [-1, 1], field);
            result.travel = integer(opening.travel, field, 1);
        }
        return result;
    });
    const details = version === 2 ? floorDetails(data, path, wallIds) : {fixed: [], fixtures: [], roomNames: []};
    return {nodes: [...nodes.values()], walls, openings, ...details};
}
function furnitureShape(data, path, version) {
    return {name: string(data.name, `${path}.name`), points: contour(data.outline, `${path}.outline`),
        ...(version === 2 ? shapeDetails(data, path) : {})};
}
function readVariants(data, makeId, version) {
    const variantIds = new Set(), furnitureIds = new Map();
    let total = 0, vertices = 0;
    return list(data, 'variants', 30, 1).map((entry, i) => {
        const field = `variants[${i}]`, layout = record(entry, field), localIds = new Set();
        const layoutId = unique(layout.id, variantIds, `${field}.id`);
        const name = string(layout.name, `${field}.name`);
        const furniture = list(layout.furniture, `${field}.furniture`, 200).map((entry, index) => {
            const path = `${field}.furniture[${index}]`, item = record(entry, path);
            const source = unique(item.id, localIds, `${path}.id`);
            if (!furnitureIds.has(source)) furnitureIds.set(source, makeId('furniture'));
            requireValue(Number.isFinite(item.rotation) && item.rotation >= 0 && item.rotation < 360,
                `${path}.rotation`, '0 és 360 fok közötti érték szükséges, 360 nélkül.');
            const shape = furnitureShape(item, path, version);
            vertices += shape.points.length;
            requireValue(++total <= 1200 && vertices <= 12000, path, 'a projektben túl sok a bútor vagy a kontúrpont.');
            const {x, y} = coordinates(item.position, `${path}.position`);
            return {...shape, id: version === 2 ? source : furnitureIds.get(source), x, y, rotation: item.rotation,
                ...(version === 2 ? poseDetails(item, path) : {})};
        });
        return {id: version === 2 ? layoutId : makeId('variant'), name, furniture,
            ...(version === 2 ? layoutDetails(layout, field) : {})};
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
    const {version} = data;
    requireValue(version === 1 || version === 2, 'version', 'az 1-es és a 2-es verzió támogatott.');
    requireValue(data.unit === 'mm', 'unit', 'mm mértékegység szükséges.');
    const result = {type: data.type, uncertainties: reviewNotes(data.uncertainties)};
    if (data.type === 'furniture') return {...result, furniture: furnitureShape(data, 'furniture', version)};
    if (data.type === 'floorPlan') return {...result,
        name: data.name === undefined ? undefined : string(data.name, 'name'), geometry: floorGeometry(data, 'floorPlan', makeId, version)};
    return {...result, project: {name: string(data.name, 'name'),
        ...floorGeometry(record(data.floorPlan, 'floorPlan'), 'floorPlan', makeId, version), variants: readVariants(data.variants, makeId, version)}};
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
function writeGeometry(project, version) {
    const nodes = new Map(project.nodes.map(node => [node.id, node]));
    return {
        walls: project.walls.map(({id, start, end, thickness}) => ({id, from: pair(nodes.get(start)), to: pair(nodes.get(end)), thickness})),
        openings: project.openings.map(opening => {
            const basic = subset(opening, ['id', 'type', 'wallId', 'offset', 'width', 'swing']);
            if (version === 1) return basic;
            const wall = project.walls.find(w => w.id === opening.wallId);
            const extras = subset(opening, ['hinge', 'angle', 'base', 'motionSide', 'travel']);
            const overhang = !openingFits(opening, length(nodes.get(wall.start), nodes.get(wall.end)));
            return {...basic, ...extras, ...(overhang ? {overhang: true} : {})};
        }),
        ...(version === 2 ? subset(project, ['fixed', 'fixtures', 'roomNames', 'underlay']) : {}),
    };
}
const writeShape = (item, version) => ({name: item.name, outline: item.points.map(pair),
    ...(version === 2 ? subset(item, shapeKeys) : {})});
const hasShapeDetails = item => shapeKeys.some(key => item[key] !== undefined);
function usesFloorDetails(project) {
    if (project.underlay || ['fixed', 'fixtures', 'roomNames'].some(key => project[key]?.length)) return true;
    const nodes = new Map(project.nodes.map(node => [node.id, node]));
    const walls = new Map(project.walls.map(wall => [wall.id, wall]));
    return project.openings.some(o => {
        if (!['door', 'window'].includes(o.type) || ['hinge', 'angle', 'base'].some(key => o[key] !== undefined)) return true;
        const wall = walls.get(o.wallId);
        return !openingFits(o, length(nodes.get(wall.start), nodes.get(wall.end)));
    });
}
export function documentVersion(type, project, item) {
    if (type === 'furniture') return hasShapeDetails(item) ? 2 : 1;
    if (usesFloorDetails(project)) return 2;
    return type === 'project' && project.variants.some(layout => layout.strips?.length || layout.measures?.length ||
        layout.furniture.some(item => hasShapeDetails(item) || poseKeys.some(key => item[key] !== undefined))) ? 2 : 1;
}
export function exportDocument(type, project, item) {
    const version = documentVersion(type, project, item);
    let data;
    if (type === 'furniture') data = {...header(type, version), ...writeShape(item, version)};
    else if (type === 'floorPlan') data = {...header(type, version), name: project.name, ...writeGeometry(project, version)};
    else data = {...header(type, version), name: project.name, floorPlan: writeGeometry(project, version),
        variants: project.variants.map(layout => ({id: layout.id, name: layout.name,
            furniture: layout.furniture.map(item => ({id: item.id, ...writeShape(item, version), position: [item.x, item.y],
                rotation: item.rotation, ...(version === 2 ? subset(item, poseKeys) : {})})),
            ...(version === 2 ? subset(layout, ['strips', 'measures']) : {})}))};
    readDocument(data);
    let blob = new Blob([JSON.stringify(data, null, 2) + '\n'], {type: 'application/json;charset=utf-8'});
    if (blob.size > maxFileSize) blob = new Blob([JSON.stringify(data)], {type: blob.type});
    requireValue(blob.size <= maxFileSize, 'JSON', 'az export túllépi az 1 MiB-os importálási határt.');
    return blob;
}
