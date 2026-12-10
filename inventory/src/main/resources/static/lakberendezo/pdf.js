import {bounds, length, lerp, openingFits, outline, point} from './geometry.js';
import {boxPolygon, endpoint, fixedPolygon, fixturePoint, localZones, openingMotion, wallSolids} from './features.js';
import {rooms} from './placement.js';
import {wallEnds} from './project.js';

const mmToPoint = 72 / 25.4;
const sizes = {A4: [210, 297], A3: [297, 420]};
const margin = 12;
const head = 14;
const tail = 16;
const n = value => String(Math.round(value * 10000) / 10000);
const pdfText = value => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/g, '?')
    .replace(/[()\\]/g, value => '\\' + value);

export function printModel(project, layout, {scale, paper, orientation, content}) {
    const [a, b] = sizes[paper], [width, height] = orientation === 'landscape' ? [b, a] : [a, b];
    const walls = wallSolids(project), fixed = (project.fixed ?? []).map(item => ({polygon: fixedPolygon(item), name: item.name}));
    const underlay = project.underlay;
    const elements = content === 'layout' ? layout.furniture : [];
    const furniture = elements.map(item => ({polygon: outline(item), name: item.name}));
    const zones = elements.flatMap(localZones).map(zone => zone.polygon);
    const strips = content === 'layout' ? (layout.strips ?? []).map(boxPolygon) : [];
    const measures = content === 'layout' ? (layout.measures ?? []).filter(m => !m.hidden)
        .map(m => [endpoint(project, layout, m.a), endpoint(project, layout, m.b)]) : [];
    const openings = project.openings.flatMap(opening => {
        const [a, b] = wallEnds(project, project.walls.find(w => w.id === opening.wallId)), size = length(a, b);
        if (!openingFits(opening, size)) return [];
        const first = lerp(a, b, opening.offset / size), last = lerp(a, b, (opening.offset + opening.width) / size);
        return [{a: first, b: last, type: opening.type, motion: openingMotion(opening, a, b)}];
    });
    const roomLabels = rooms(project).map(({area, anchor, label}) => ({anchor,
        text: [label?.name, area === null ? null : n(area) + ' m2'].filter(Boolean).join(' / ')}));
    const fixtures = (project.fixtures ?? []).map(f => fixturePoint(project, f)).filter(Boolean);
    const all = [...walls, ...strips, ...zones, ...measures, ...fixed.map(o => o.polygon), ...furniture.map(o => o.polygon),
        ...openings.map(o => [o.a, o.b, ...o.motion]), ...(underlay ? [boxPolygon(underlay)] : [])].flat().concat(fixtures, project.nodes);
    const box = all.length ? bounds(all) : {min: point(0, 0), width: 0, height: 0};
    const available = {width: width - 2 * margin, height: height - 2 * margin - head - tail};
    const fits = box.width / scale <= available.width && box.height / scale <= available.height &&
        1000 / scale <= available.width;
    return {box, width, height, available, fits, scale, walls, fixed, furniture, zones, strips, measures,
        openings, fixtures, underlay, roomLabels, title: project.name + (content === 'layout' ? ' / ' + layout.name : '')};
}

function pdfObjects(stream, width, height, image) {
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(width) + ' ' + n(height) +
            '] /Resources << /Font << /F1 4 0 R >>' + (image ? ' /XObject << /Underlay 6 0 R >> /ExtGState << /ImageOpacity 7 0 R >>' : '') +
            ' >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    ];
    if (image) objects.push('<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ' +
        '/Width ' + image.width + ' /Height ' + image.height + ' /Length ' + image.binary.length +
        ' >>\nstream\n' + image.binary + '\nendstream',
        '<< /Type /ExtGState /ca ' + n(image.opacity) + ' /CA ' + n(image.opacity) + ' >>');
    let document = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((value, i) => {
        offsets.push(document.length);
        document += (i + 1) + ' 0 obj\n' + value + '\nendobj\n';
    });
    const xref = document.length;
    document += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
    document += offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
    document += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    return new Blob([Uint8Array.from(document, ch => ch.charCodeAt(0))], {type: 'application/pdf'});
}

export async function planPdf(model) {
    if (!model.fits) throw new Error('A rajz nem fér el a választott papíron.');
    const {box, width, height, scale, available} = model;
    const xStart = margin + (available.width - box.width / scale) / 2;
    const yStart = height - margin - head - (available.height - box.height / scale) / 2;
    const px = (value) => n(value * mmToPoint);
    const xy = p => px(xStart + (p.x - box.min.x) / scale) + ' ' + px(yStart - (p.y - box.min.y) / scale);
    const content = ['0.6 w'];
    const label = (x, y, value, size = 9) =>
        content.push('0.12 0.19 0.16 rg BT /F1 ' + size + ' Tf ' + px(x) + ' ' + px(y) + ' Td (' + pdfText(value) + ') Tj ET');
    const polygon = (shape, ink, fill) => {
        if (!shape?.length) return;
        content.push(ink + ' RG', fill ? fill + ' rg' : '', shape.map((p, i) => xy(p) + (i ? ' l' : ' m')).join(' '),
            'h ' + (fill ? 'B' : 'S'));
    };
    let image;
    if (model.underlay) {
        const {x, y, width, depth, opacity, image: source} = model.underlay;
        const bitmap = new Image();
        bitmap.src = source;
        await bitmap.decode();
        image = {width: bitmap.naturalWidth, height: bitmap.naturalHeight, opacity, binary: atob(source.split(',')[1])};
        content.push('q /ImageOpacity gs ' + px(width / scale) + ' 0 0 ' + px(depth / scale) + ' ' +
            xy(point(x, y + depth)) + ' cm /Underlay Do Q');
    }
    for (const shape of model.walls) polygon(shape, '0.30 0.37 0.33', '0.51 0.58 0.54');
    for (const opening of model.openings) {
        polygon(opening.motion, '0.38 0.64 0.65');
        if (opening.type === 'window') content.push('0.18 0.44 0.52 RG ' + xy(opening.a) + ' m ' + xy(opening.b) + ' l S');
    }
    for (const shape of model.strips) polygon(shape, '0.60 0.48 0.12', '0.99 0.96 0.82');
    for (const shape of model.zones) polygon(shape, '0.32 0.50 0.67');
    for (const {polygon: shape, name} of model.fixed.concat(model.furniture)) {
        const boundsOfItem = bounds(shape);
        polygon(shape, '0.26 0.43 0.37', '0.87 0.93 0.88');
        label(xStart + (boundsOfItem.min.x - box.min.x + boundsOfItem.width / 2) / scale,
            yStart - (boundsOfItem.min.y - box.min.y + boundsOfItem.height / 2) / scale, name.slice(0, 45), 6);
    }
    for (const p of model.fixtures) {
        polygon([point(p.x - 50, p.y - 50), point(p.x + 50, p.y - 50), point(p.x + 50, p.y + 50),
            point(p.x - 50, p.y + 50)], '0.18 0.44 0.52', '1 1 1');
    }
    for (const [a, b] of model.measures) {
        content.push('0.18 0.44 0.52 RG ' + xy(a) + ' m ' + xy(b) + ' l S');
        label(xStart + ((a.x + b.x) / 2 - box.min.x) / scale,
            yStart - ((a.y + b.y) / 2 - box.min.y) / scale, n(length(a, b) / 10) + ' cm', 7);
    }

    for (const room of model.roomLabels) if (room.text) label(xStart + (room.anchor.x - box.min.x) / scale,
        yStart - (room.anchor.y - box.min.y) / scale, room.text.slice(0, 60), 7);

    label(margin, height - margin, model.title.slice(0, 120), 13);
    const bar = 1000 / scale;
    const lineY = margin + 6;
    content.push('0 0 0 RG ' + px(margin) + ' ' + px(lineY) + ' m ' + px(margin + bar) + ' ' + px(lineY) + ' l S');
    for (const x of [margin, margin + bar]) content.push(px(x) + ' ' + px(lineY - 1) + ' m ' + px(x) + ' ' + px(lineY + 1) + ' l S');
    label(margin, margin, '100 cm ellenorzo szakasz | 1:' + scale + ' | Nyomtatas 100%-on, meretezes nelkul');
    return pdfObjects(content.join('\n'), width * mmToPoint, height * mmToPoint, image);
}

export function bindPrint(dialog, context, announce) {
    const form = dialog.querySelector('form'), notice = dialog.querySelector('[role="status"]');
    const download = form.querySelector('#lakb-pdf-download');
    const model = () => {
        const settings = Object.fromEntries(new FormData(form));
        settings.scale = Number(settings.scale);
        const {project, layout} = context();
        return printModel(project, layout, settings);
    };
    function showFit() {
        const current = model();
        notice.textContent = current.fits ? 'Az ellenőrző szakasz hossza a PDF-ben ' +
            n(1000 / current.scale) + ' mm.' : 'A terv nem fér el. Válassz nagyobb papírt, más tájolást vagy kisebb rajzi léptéket.';
        download.disabled = !current.fits;
    }
    form.addEventListener('change', showFit);
    form.addEventListener('submit', async event => {
        if (event.submitter?.value !== 'download') return;
        event.preventDefault();
        download.disabled = true;
        try {
            const blob = await planPdf(model());
            const link = document.createElement('a'), url = URL.createObjectURL(blob);
            link.href = url;
            link.download = 'lakberendezo.pdf';
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            dialog.close();
        } catch (error) {
            notice.textContent = error.message;
            download.disabled = false;
            announce(error.message, true);
        }
    });
    return content => {
        form.elements.content.value = content;
        showFit();
        dialog.showModal();
    };
}
