'use strict';
(() => {
    const {api, url} = AccountAuth;
    const byId = name => document.getElementById('move-' + name);
    const selectionKey = url('move-plan-selection');
    let selected = new Set();
    const fragment = new URLSearchParams(location.hash.slice(1)).get('items');
    try {
        selected = new Set(fragment == null ? JSON.parse(sessionStorage.getItem(selectionKey) || '[]') : fragment.split(','));
    } catch { if (fragment) selected = new Set(fragment.split(',')); }
    let places = new Map(), items = new Map(), sales = new Set(), plans = [];
    let opened = new URLSearchParams(location.search).get('plan'), busy = false;
    let keys = new Map();
    const keysStorage = url('pending-move-plan-ids');
    try { keys = new Map(JSON.parse(sessionStorage.getItem(keysStorage) || '[]')); } catch { /* Keep retries in memory. */ }
    function persistKeys() {
        try { sessionStorage.setItem(keysStorage, JSON.stringify([...keys])); } catch { /* Keep retries in memory. */ }
    }
    const settings = new Map(), groupSaves = [];
    function node(tag, text) {
        const element = document.createElement(tag);
        if (text != null) element.textContent = text;
        return element;
    }
    function button(text, action) {
        const result = node('button', text);
        result.type = 'button';
        result.onclick = action;
        return result;
    }
    function field(label, input) {
        const result = node('label', label + ' ');
        result.append(input);
        return result;
    }
    function select(entries, placeholder) {
        const result = node('select');
        result.append(new Option(placeholder, ''));
        for (const [id, name] of entries) result.append(new Option(name, id));
        return result;
    }
    function date(value) {
        const input = node('input');
        input.type = 'date';
        input.value = value || '';
        return input;
    }
    function message(text, error = false) {
        const host = byId(error ? 'error' : 'status');
        host.textContent = text;
        host.hidden = !text;
    }
    async function request(path, method, input) {
        return api(path, {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input)});
    }
    function status(plan) {
        if (plan.status === 'DONE') return 'Megtörtént';
        if (plan.started) return 'Elindítva';
        return plan.start ? 'Tervezett' : 'Piszkozat';
    }
    function label(plan) {
        return [plan.title, status(plan), places.get(plan.origin), plan.start].filter(Boolean).join(' · ');
    }
    function persistSelection() {
        try { sessionStorage.setItem(selectionKey, JSON.stringify([...selected])); } catch { /* Keep the current selection. */ }
        const hash = selected.size ? '#items=' + [...selected].join(',') : '';
        history.replaceState(null, '', location.pathname + location.search + hash);
    }
    function drawList() {
        const list = byId('list-content');
        list.replaceChildren();
        const sections = [
            ['Piszkozatok', plans.filter(plan => status(plan) === 'Piszkozat')],
            ['Elindított költözések', plans.filter(plan => status(plan) === 'Elindítva')],
            ['Tervezett költözések', plans.filter(plan => status(plan) === 'Tervezett')],
            ['Lezárt költözések', plans.filter(plan => status(plan) === 'Megtörtént')],
        ];
        for (const [heading, group] of sections) {
            if (!group.length) continue;
            const rows = node('ul');
            for (const plan of group) {
                const row = node('li');
                const link = node('a', label(plan));
                link.href = url('leltar/koltozesi-tervek?plan=' + encodeURIComponent(plan.id));
                row.append(link);
                rows.append(row);
            }
            list.append(node('h3', heading), rows);
        }
        if (!plans.length) list.append(node('p', 'Még nincs mentett költözési terv.'));
        byId('list').hidden = false;
    }
    function drawGroups() {
        const host = byId('groups');
        host.replaceChildren();
        groupSaves.length = 0;
        byId('selection').hidden = !selected.size;
        byId('selection-title').textContent = `Kijelölt tárgyak (${selected.size})`;
        const groups = new Map();
        for (const id of selected) {
            const item = items.get(id);
            const origin = item?.location_id || '';
            if (!groups.has(origin)) groups.set(origin, []);
            groups.get(origin).push(item || {id, name: 'Nem elérhető tárgy'});
        }
        for (const [origin, rows] of groups) {
            const section = node('fieldset');
            section.append(node('legend', places.get(origin) || 'Ismeretlen helyszín'));
            const list = node('ul');
            for (const item of rows) {
                const row = node('li', item.name + (sales.has(item.id) ? ' · Nyitott eladási terv' : '') + ' ');
                row.append(button('Kiveszem', () => { selected.delete(item.id); persistSelection(); drawGroups(); }));
                list.append(row);
            }
            section.append(list);
            host.append(section);
            if (!origin) {
                section.append(node('p', 'Vedd ki a nem elérhető tárgyat, vagy frissítsd az adatokat.'));
                continue;
            }
            if (rows.length > 100) {
                section.append(node('p', 'Tervenként legfeljebb 100 tárgy menthető. Csökkentsd a kijelölést.'));
                continue;
            }
            const compatible = plans.filter(plan => plan.origin === origin || !plan.origin && !plan.managed);
            const existing = select(compatible.map(plan => [plan.id, label(plan)]), 'Új költözés');
            const destination = select([...places].filter(([id]) => id !== origin), 'Válassz célhelyszínt');
            const title = node('input');
            title.maxLength = 200;
            title.value = ('Költözés – ' + places.get(origin)).slice(0, 200);
            const start = date(), end = date();
            const newFields = node('div');
            newFields.append(field('Terv neve', title), field('Kezdőnap', start), field('Zárónap', end));
            const destinationField = field('Célhelyszín', destination);
            const state = settings.get(origin);
            if (state) {
                existing.value = state.existing;
                destination.value = state.destination;
                title.value = state.title;
                start.value = state.start;
                end.value = state.end;
            }
            section.append(field('Mentés helye', existing), destinationField, newFields);
            function remember() {
                settings.set(origin, {existing: existing.value, destination: destination.value,
                    title: title.value, start: start.value, end: end.value});
                newFields.hidden = Boolean(existing.value);
                destinationField.hidden = compatible.some(plan => plan.id === existing.value && plan.managed);
            }
            section.addEventListener('input', remember);
            section.addEventListener('change', remember);
            remember();
            const save = async () => {
                const target = plans.find(plan => plan.id === existing.value);
                const input = {origin, items: rows.map(item => ({id: item.id, version: item.version})), destination: destination.value || null};
                if (!target?.managed && !input.destination) throw new Error('Válassz célhelyszínt.');
                if (!target && !title.value.trim()) throw new Error('Add meg a terv nevét.');
                if (target) {
                    input.version = target.version;
                    return request(`move-plans/${target.id}/items`, 'POST', input);
                }
                const identity = JSON.stringify([origin, input.destination, rows.map(item => item.id).sort()]);
                if (!keys.has(identity)) {
                    keys.set(identity, crypto.randomUUID());
                    persistKeys();
                }
                const created = await request('move-plans', 'POST', {...input, id: keys.get(identity), title: title.value,
                    start: start.value || null, end: end.value || null});
                keys.delete(identity);
                persistKeys();
                return created;
            };
            const group = {origin, rows, save};
            groupSaves.push(group);
            section.append(button('Csoport mentése', () => saveGroups([group])));
        }
        byId('save-groups').hidden = groupSaves.length < 2;
    }
    function rememberPlan(plan) {
        plans = [...plans.filter(item => item.id !== plan.id), plan];
    }
    async function saveGroups(groups) {
        if (busy) return;
        busy = true;
        byId('selection').inert = true;
        const successes = [], failures = [];
        message('', true);
        try {
            for (const {origin, rows, save} of groups) {
                try {
                    const detail = await save();
                    const {plan} = detail;
                    if (opened === plan.id) drawPlan(detail);
                    else rememberPlan(plan);
                    successes.push(plan.title);
                    for (const item of rows) selected.delete(item.id);
                    settings.delete(origin);
                } catch (error) { failures.push(`${places.get(origin)} · ${error.message}`); }
            }
            persistSelection();
            drawGroups();
            drawList();
            message(successes.length ? `Mentve: ${successes.join(', ')}.` : '');
            message(failures.join(' '), true);
        } finally {
            byId('selection').inert = false;
            busy = false;
        }
    }
    function drawPlan(detail) {
        const {plan, items: entries} = detail;
        rememberPlan(plan);
        drawList();
        byId('detail-title').textContent = label(plan);
        const panel = byId('plan');
        panel.replaceChildren();
        byId('detail').hidden = false;
        if (!plan.managed) {
            const link = node('a', 'Szerkesztés a naptárban');
            link.href = url('leltar/naptar?event=' + encodeURIComponent(plan.id));
            panel.append(link);
            return;
        }
        const base = `move-plans/${plan.id}`;
        async function change(path, method, input, confirmation) {
            if (busy) return;
            busy = true;
            panel.inert = true;
            try {
                drawPlan(await request(base + path, method, {version: plan.version, ...input}));
                message('', true);
                message(confirmation);
            } catch (error) { message(error.message, true); }
            finally { panel.inert = false; busy = false; }
        }
        panel.append(node('p', `${places.get(plan.origin)} → ${places.get(plan.destination)}`));
        if (plan.status !== 'DONE') {
            const start = date(plan.start), end = date(plan.end);
            const schedule = node('fieldset');
            schedule.append(node('legend', plan.started ? 'Hátralévő tárgyak átütemezése' : 'Ütemezés'),
                field('Kezdőnap', start), field('Zárónap', end), button('Dátumok mentése', () =>
                    change('/schedule', 'PUT', {start: start.value || null, end: end.value || null}, 'Ütemezés mentve.')));
            panel.append(schedule);
            if (!plan.started) {
                const startButton = button('Indítás', () => change('/start', 'POST', {}, 'Költözés elindítva.'));
                startButton.disabled = !plan.start;
                panel.append(startButton);
            }
        }
        const list = node('ul');
        for (const item of entries) {
            const row = node('li');
            const canMove = plan.started && (plan.status !== 'DONE' || item.afterClose) && !item.fact;
            row.append(node('strong', item.name));
            const details = [item.salePlan && 'Nyitott eladási terv', item.afterClose && 'Utólag hozzáadva'];
            if (item.fact) details.push(`Elvégezve ${item.fact.date} · ${places.get(item.fact.originLocationId) || '–'} → ${places.get(item.fact.destinationLocationId) || '–'}`);
            else if (canMove) details.push(item.blocked ? 'A tárgy kiindulási helye vagy állapota megváltozott' : 'Végrehajtásra vár');
            if (details.some(Boolean)) row.append(node('p', details.filter(Boolean).join(' · ')));
            if (canMove && !item.blocked) row.append(button('Költöztetés végrehajtása', () =>
                change(`/items/${item.id}/execute`, 'POST', {itemVersion: item.version}, 'Tárgy áthelyezve.')));
            list.append(row);
        }
        panel.append(node('h3', 'Tárgyak a tervben'), list);
        if (plan.started && plan.status !== 'DONE') {
            const finish = button('Megtörtént', () => change('/finish', 'POST', {}, 'Költözés lezárva.'));
            finish.disabled = !entries.length || entries.some(item => !item.fact);
            panel.append(finish);
        }
    }
    async function load() {
        if (busy) return;
        busy = true;
        message('', true);
        try {
            await AccountAuth.init();
            const [locations, inventory, scheduled, linked] = await Promise.all([
                api('places'), api('items?trash=false'), api('move-plans'), api('move-plans/sale-items'),
            ]);
            places = new Map(locations.map(place => [place.id, place.name]));
            items = new Map(inventory.map(item => [item.id, item]));
            sales = new Set(linked);
            plans = scheduled;
            drawList();
            drawGroups();
            message('');
            if (opened) drawPlan(await api('move-plans/' + encodeURIComponent(opened)));
        } catch (error) { message(error.message, true); }
        finally { busy = false; }
    }
    byId('refresh').onclick = load;
    byId('save-groups').onclick = () => saveGroups([...groupSaves]);
    load();
})();
