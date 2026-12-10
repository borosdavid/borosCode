import {bounds, outline} from './geometry.js';
import {exportDocument, maxFileSize, parseDocument} from './exchange.js';
import {placementWarnings} from './placement.js';
import {paint} from './board.js';

const byId = name => document.getElementById('lakb-' + name);
const emptyVariant = {id: '', furniture: []};
const emptyGeometry = {nodes: [], walls: [], openings: []};
export const problemText = ({overlap, outside, messages = []}) =>
    [overlap && 'fallal ütközik', outside && 'az alaprajzon kívül van', ...messages].filter(Boolean).join(', ');

function previewDrawing(board, geometry, layout, warnings) {
    const points = [...geometry.nodes, ...layout.furniture.flatMap(outline)];
    if (!points.length) return board.replaceChildren();
    const {width: pixels, height: rows} = board.getBoundingClientRect();
    const {min, max, width, height} = bounds(points);
    const scale = Math.max(1, (width + 450) / Math.max(1, pixels), (height + 450) / Math.max(1, rows));
    const view = {scale, width: pixels * scale, height: rows * scale,
        x: (min.x + max.x - pixels * scale) / 2, y: (min.y + max.y - rows * scale) / 2};
    paint(board, geometry, layout, null, view, [], null, warnings);
}
function detail(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
}

export function bindFileControls({context, apply, announce, makeId}) {
    const dialog = byId('import-dialog'), fileInput = byId('import-file'), message = byId('import-message');
    const preview = byId('import-preview'), board = byId('import-board'), target = byId('import-target');
    const effect = byId('import-effect'), notes = byId('import-notes'), reviewed = byId('import-reviewed');
    const accept = byId('import-apply');
    let candidate = null, read = 0, redraw = null, acceptedType = null;

    function updateReview() {
        accept.disabled = !candidate || (candidate.uncertainties.length > 0 && !reviewed.checked);
    }
    function updatePreview() {
        const {project, variant} = context();
        const type = candidate.type;
        const replace = type === 'floorPlan' && target.value === 'replace';
        byId('import-target-label').hidden = type !== 'floorPlan';
        accept.textContent = replace ? 'Alaprajz cseréje' : type === 'furniture' ? 'Megnyitás a Bútorszerkesztőben' : 'Új projekt létrehozása';
        effect.replaceChildren();
        if (type === 'furniture') {
            const item = {...candidate.furniture, id: 'preview', x: 0, y: 0, rotation: 0};
            effect.append(detail('p', `${item.name} · szerkeszthető bútorvázlat`));
            redraw = () => previewDrawing(board, emptyGeometry, {furniture: [item]}, new Map());
        } else {
            const geometry = type === 'project' ? candidate.project : candidate.geometry;
            const layouts = replace ? project.variants : type === 'project' ? candidate.project.variants : [];
            const active = replace ? variant : layouts[0] ?? emptyVariant;
            const warnings = layouts.length ? placementWarnings(geometry, layouts) : new Map();
            effect.append(detail('p', `${geometry.walls.length} fal és ${geometry.openings.length} nyílászáró.`));
            if (replace) effect.append(detail('p', `Érintett projekt: ${project.name}. A bútorok helye és forgatása megmarad.`));
            if (layouts.length) {
                const list = document.createElement('ul');
                for (const layout of layouts) {
                    const flagged = warnings.get(layout.id);
                    const items = layout.furniture.filter(item => flagged.has(item.id));
                    const row = detail('li', `${layout.name} · ${layout.furniture.length} bútor, ${items.length} figyelmeztetés`);
                    if (items.length) {
                        const problems = document.createElement('ul');
                        problems.className = 'lakb-warnings';
                        for (const item of items) problems.append(detail('li', `${item.name} – ${problemText(flagged.get(item.id))}`));
                        row.append(problems);
                    }
                    list.append(row);
                }
                effect.append(list);
            }
            redraw = () => previewDrawing(board, geometry, active, warnings.get(active.id) ?? new Map());
        }
        notes.replaceChildren(...candidate.uncertainties.map(item =>
            detail('li', `${item.field} – ${item.status === 'estimated' ? 'becsült' : 'hiányzó'} · ${item.note}`)));
        notes.hidden = byId('import-reviewed-label').hidden = candidate.uncertainties.length === 0;
        preview.hidden = false;
        redraw();
        updateReview();
    }
    function clear() {
        read++;
        candidate = redraw = null;
        fileInput.value = '';
        target.value = 'new';
        reviewed.checked = false;
        preview.hidden = true;
        message.textContent = '';
        message.dataset.error = 'false';
        updateReview();
    }
    function open(type) {
        clear();
        acceptedType = type;
        dialog.showModal();
    }
    byId('import').addEventListener('click', () => open(context().mode === 'studio' ? 'furniture' : 'floorPlan'));
    byId('project-import').addEventListener('click', () => open('project'));
    byId('import-cancel').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { if (!dialog.open) clear(); });
    fileInput.addEventListener('change', async () => {
        const token = ++read, file = fileInput.files[0];
        candidate = redraw = null;
        reviewed.checked = false;
        target.value = 'new';
        preview.hidden = true;
        message.dataset.error = 'false';
        message.textContent = file ? 'Fájl ellenőrzése…' : '';
        updateReview();
        if (!file) return;
        try {
            if (file.size > maxFileSize) throw new Error('A fájl legfeljebb 1 MiB lehet.');
            const text = await file.text();
            if (token !== read || !dialog.open) return;
            candidate = parseDocument(text, makeId);
            if (candidate.type !== acceptedType) throw new Error({
                floorPlan: 'Alaprajzfájlt az Alaprajz nézetben lehet importálni.',
                furniture: 'Bútorfájlt a Bútorszerkesztőben lehet importálni.',
                project: 'Teljes projektfájlhoz a Projekt importálása gombot használd.',
            }[candidate.type]);
            message.textContent = file.name;
            updatePreview();
        } catch (error) {
            if (token !== read || !dialog.open) return;
            candidate = redraw = null;
            preview.hidden = true;
            updateReview();
            message.dataset.error = 'true';
            message.textContent = error.message;
        }
    });
    target.addEventListener('change', () => { if (candidate) updatePreview(); });
    reviewed.addEventListener('change', updateReview);
    accept.addEventListener('click', () => {
        if (accept.disabled) return;
        apply(candidate, target.value === 'replace');
        dialog.close();
    });
    new ResizeObserver(() => { if (!preview.hidden && dialog.open) redraw?.(); }).observe(board);

    document.querySelectorAll('button[data-export]').forEach(button => button.addEventListener('click', () => {
        try {
            const {project, item} = context(), type = button.dataset.export;
            const blob = exportDocument(type, project, item);
            const link = document.createElement('a');
            const title = type === 'furniture' ? item.name : project.name;
            const suffix = {floorPlan: 'alaprajz', furniture: 'butor', project: 'projekt'}[type];
            const name = title.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '') || 'lakberendezo';
            const url = URL.createObjectURL(blob);
            link.href = url;
            link.download = `${name}-${suffix}.json`;
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            announce('A JSON-fájl letöltése elindult.');
        } catch (error) {
            announce(`A letöltés nem indítható. ${error.message}`, true);
        }
    }));
}
