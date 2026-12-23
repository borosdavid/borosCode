'use strict';
const content = document.querySelector('#content');
const message = document.querySelector('#message');
const confirmation = document.querySelector('#confirmation');
const appUrl = AccountAuth.url;
const rootPage = appUrl('leltar');
if (location.pathname === rootPage + '/offline') history.replaceState(history.state, '', rootPage);
const page = location.pathname.startsWith(rootPage + '/')
    ? location.pathname.slice(rootPage.length + 1) || 'targyak' : 'targyak';
const moving = page === 'koltoztetes';
const sale = page === 'eladas', trash = page === 'lomtar';
const statuses = {KEEP:'Megtartjuk', WAIT:'Meghirdetésre vár', LISTED:'Meghirdetve', SOLD:'Elkelt'};
const lists = new Set(['targyak','eladas','koltoztetes','lomtar']);
const offlineStatus = document.querySelector('#connection-status');
let actions = [], places = [], dirty = () => false, availability = 'loading';
let savedFilters = () => history.state?.inventoryFilters || {};
let updateEditorMode = () => {};
let loadRevision = 0;
const readOnly = () => availability !== 'online';

const canEdit = () => !readOnly() || (availability === 'offline' && OfflineInventory.enabled && !!OfflineInventoryStore.owner());
const queued = id => {
    const entry = OfflineOutbox.get(id);
    return entry && !entry.receivedAt ? entry : null;
};
const shouldQueue = id => OfflineInventory.enabled && (readOnly() || !navigator.onLine || Boolean(queued(id)));

function draftFrom(row) {
    return {id:row.id, version:row.version, name:row.name, description:row.description || '',
        location:row.location_id, status:row.status, asking:row.asking ?? null, link:row.link || '',
        actual:row.actual ?? null, soldDate:row.sold_date || null, cover:row.cover || '',
        actionId:row.action_id || '', destination:row.destination_id || null};
}

function localItem(draft, cover, photos, trashed) {
    return {id:draft.id, version:draft.version, name:draft.name.trim(), description:draft.description,
        location_id:draft.executeMove ? draft.destination : draft.location,
        status:draft.status, asking:draft.asking, link:draft.link, actual:draft.actual, sold_date:draft.soldDate,
        action_id:draft.executeMove ? null : draft.actionId, destination_id:draft.executeMove ? null : draft.destination,
        cover, photos, trashed:Boolean(trashed)};
}

async function saveLocalDraft(draft, base, expected, photos, pending, order, removed, cover, restoreOnSave) {
    const localPhotos = [];
    for (const photo of pending) {
        photo.preview ??= await OtthontarPhotos.preview(photo.file);
        localPhotos.push({key:photo.key, file:photo.file, filename:photo.file.name || photo.label, preview:photo.preview});
    }
    const byId = new Map(photos.map(photo => [photo.id, photo]));
    for (const photo of localPhotos) byId.set(photo.key, {id:photo.key, filename:photo.filename, originalBytes:photo.file.size});
    const row = localItem(draft, cover, order.map(id => byId.get(id)), restoreOnSave ? false : expected?.row?.trashed ?? base.trashed);
    await OfflineOutbox.storeItem(expected, draft, row, localPhotos, order, removed, base, restoreOnSave);
}

async function fullItem(id, expected = queued(id)) {
    if (expected?.row) return expected.row;
    if (readOnly() || !navigator.onLine) return (await OfflineInventory.read({id}))?.item;
    return api('items/' + id);
}

async function queueCardDraft(item, changes) {
    const expected = queued(item.id);
    if (expected?.state === 'conflict') throw new Error('Oldd fel az ütközést az adatlapon.');
    const full = await fullItem(item.id, expected);
    if (!full) throw new Error('A tárgy adatlapja még nem érhető el helyben.');
    const draft = {...(expected?.payload.draft || draftFrom(full)), ...changes};
    const row = localItem(draft, full.cover, full.photos, full.trashed);
    await OfflineOutbox.storeItem(expected || OfflineOutbox.get(item.id), draft, row, expected?.photos || [],
        full.photos.map(photo => photo.id), expected?.payload.removedPhotos || [], expected?.base || full);
}

function previewMarkup(id, label, lazy = false) {
    const source = OfflineInventory.enabled ? `data-preview="${esc(id)}"`
        : `src="${appUrl('api/photos/')}${encodeURIComponent(id)}/small"`;
    return `<img ${lazy ? 'loading="lazy"' : ''} alt="${esc(label)}" ${source}>`;
}

function photoSize(bytes) {
    if (!Number.isSafeInteger(bytes) || bytes < 0) return 'Fájlméret nem elérhető';
    const [value, unit] = bytes >= 1000000 ? [bytes / 1000000, 'MB']
        : bytes >= 1000 ? [bytes / 1000, 'KB'] : [bytes, 'B'];
    return new Intl.NumberFormat('hu-HU', {maximumFractionDigits:2}).format(value) + ' ' + unit;
}

function originalDownloads(photos) {
    const key = name => name.normalize('NFC').toLowerCase();
    const names = photos.map(photo => {
        let name = photo.filename.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_').replace(/[ .]+$/u, '');
        if (!name.trim()) name = 'fotó.jpg';
        if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?$/iu.test(name)) name = '_' + name;
        return name;
    });
    const reserved = new Set(names.map(key));
    const used = new Set();
    const next = new Map();
    return photos.map((photo, index) => {
        const name = names[index];
        const canonical = key(name);
        let sequence = 1, filename = name;
        if (used.has(canonical)) {
            const dot = name.lastIndexOf('.');
            const split = dot > 0 ? dot : name.length;
            sequence = next.get(canonical) || 2;
            do {
                filename = name.slice(0, split) + ' (' + sequence + ')' + name.slice(split);
                if (!reserved.has(key(filename)) && !used.has(key(filename))) break;
                sequence++;
            } while (true);
            next.set(canonical, sequence + 1);
        }
        used.add(key(filename));
        const href = appUrl('api/photos/' + encodeURIComponent(photo.id) + '/original?download=true'
            + (sequence === 1 ? '' : '&sequence=' + sequence));
        return {...photo, filename, href};
    });
}

const canDownloadOriginals = () => !readOnly() && navigator.onLine;

const photoDialog = document.querySelector('#original-photo');
const photoFrame = photoDialog.querySelector('.original-photo-frame');
let photoRequest, photoUrl;
function releaseOriginal() {
    photoRequest?.abort();
    photoRequest = null;
    photoFrame.replaceChildren();
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = null;
}
photoDialog.addEventListener('close', releaseOriginal);
window.addEventListener('pagehide', releaseOriginal);

function viewPreview(preview) {
    if (!preview.complete || !preview.naturalWidth) return;
    releaseOriginal();
    photoDialog.querySelector('h2').textContent = preview.alt;
    photoDialog.querySelector('p').textContent = '';
    const image = new Image();
    image.alt = preview.alt;
    image.src = preview.currentSrc;
    photoFrame.append(image);
    photoDialog.showModal();
}

async function viewOriginal(photo) {
    if (readOnly()) return;
    releaseOriginal();
    const status = photoDialog.querySelector('p');
    photoDialog.querySelector('h2').textContent = photo.label;
    status.textContent = 'Az eredeti kép betöltése…';
    photoDialog.showModal();
    const controller = new AbortController();
    photoRequest = controller;
    try {
        const response = await fetch(appUrl('api/photos/' + encodeURIComponent(photo.key) + '/original'),
            {cache:'no-store', signal:controller.signal});
        if ([401,403].includes(response.status)) {
            OfflineInventoryStore.lock();
            await showInventory('locked', response.status);
            return;
        }
        if (!response.ok || !response.headers.get('Content-Type')?.startsWith('image/')) {
            throw new Error('Az eredeti kép most nem elérhető.');
        }
        const blob = await response.blob();
        if (controller.signal.aborted || !photoDialog.open || readOnly()) return;
        photoUrl = URL.createObjectURL(blob);
        const image = new Image();
        image.alt = photo.label;
        image.src = photoUrl;
        await image.decode();
        if (controller.signal.aborted || !photoDialog.open) return;
        photoFrame.append(image);
        status.textContent = '';
    } catch {
        if (!controller.signal.aborted) {
            releaseOriginal();
            status.textContent = 'Az eredeti kép most nem tölthető be.';
        }
    }
}
function warn(e) {
    confirmation.hidden = true;
    message.textContent = e.message || String(e);
    message.hidden = false;
    message.scrollIntoView({block:'nearest'});
}
function confirmChange(text) {
    message.hidden = true;
    confirmation.textContent = text;
    confirmation.hidden = false;
}
function esc(v) {return String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
const api = AccountAuth.api;
function options(){return places.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');}
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=true;}});
function actionLabel(row) {
    const action=actions.find(a=>a.id===row.action_id);
    if(action?.kind==='MOVE')return action.name+' → '+(places.find(p=>p.id===row.destination_id)?.name||'');
    return action?.kind==='SALE'?action.name+' · '+statuses[row.status]:action?.name||'Nincs kijelölve';
}
function showActionSettings() {
    const host=document.querySelector('#actionSettings');
    host.innerHTML='<h2>Tárgyműveletek</h2><form class="actionform"><label>Új művelet neve<input maxlength="100" required></label><label>Típus<select><option value="CUSTOM">Egyszerű jelölés</option><option value="MOVE">Költöztetés célhelyszínnel</option></select></label><button>Hozzáadás</button></form><div class="actionlist"></div>';
    const create=host.querySelector('form');
    const post=body=>api('actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    function addRow(a){
        const f=document.createElement('form');
        f.className='place';
        f.innerHTML='<input required maxlength="100" aria-label="Művelet neve" value="'+esc(a.name)+'"><button>Mentés</button> <button type="button"></button>';
        const input=f.elements[0],toggle=f.elements[2];
        const render=()=>{toggle.textContent=a.active?'Kikapcsolás':'Visszakapcsolás';f.classList.toggle('inactive',!a.active);};
        async function save(enabled,name){
            try{await post({...a,name,active:enabled});a.active=enabled;a.name=name;input.defaultValue=name;render();confirmChange('Művelet mentve.');}catch(e){warn(e);}
        }
        toggle.onclick=()=>save(!a.active,a.name);
        f.onsubmit=e=>{e.preventDefault();save(a.active,input.value.trim());};
        host.querySelector('.actionlist').append(f);render();
    }
    actions.forEach(addRow);
    create.onsubmit=async e=>{
        e.preventDefault();
        try{const name=create.elements[0].value.trim();await post({name,kind:create.elements[1].value,active:true});
            actions=await api('actions');addRow(actions.find(a=>a.name===name));create.reset();confirmChange('Művelet hozzáadva.');
        }catch(err){warn(err);}
    };
}
function placeForm(p) {
    return '<form class="place" data-id="'+esc(p.id)+'"><input aria-label="Helyszín neve" required maxlength="180" value="'+esc(p.name)+'"><button'+(p.id?'':' class="primary"')+'>'+ (p.id?'Mentés':'Hozzáadás')+'</button></form>';
}
function showPlaces() {
    content.innerHTML='<div class="heading"><h1>Beállítások</h1></div><section id="places" class="panel"><h2>Új helyszín</h2>'+placeForm({})+'<h2>Helyszínek átnevezése</h2>'+places.map(placeForm).join('')+'</section><section id="actionSettings" class="panel"></section>';
    if (!readOnly()) showActionSettings();
    const forms=[...content.querySelectorAll('#places form')];
    dirty=()=>[...content.querySelectorAll('input, select')].some(el=>el.tagName==='INPUT'?el.value!==el.defaultValue:el.value!==el.options[0].value);
    for(const form of forms) form.onsubmit=async function(e){
        const f=e.currentTarget;
        e.preventDefault();
        try {
            const name=f.elements[0].value.trim();
            if (!name) throw new Error('Adj meg helyszínnevet.');
            if (shouldQueue(f.dataset.id)) {
                const id = f.dataset.id || crypto.randomUUID();
                const previous = places.find(place => place.id === id);
                await OfflineOutbox.storePlace(id, name, previous?.name || null);
                await redraw();
                confirmChange('Helyszín helyben mentve.');
                return;
            }
            await api('places',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:f.dataset.id||null,name})});
            if(f.dataset.id) f.elements[0].defaultValue=name;
            else {f.elements[0].value='';}
            places=await api('places');
            if(!f.dataset.id) {const added=places.find(p=>p.name===name); const saved=document.createElement('div'); saved.innerHTML=placeForm(added); const extra=saved.firstElementChild; content.querySelector('#places').append(extra);extra.onsubmit=f.onsubmit;}
            confirmChange('Helyszín mentve.');
        } catch(err){warn(err);}
    };
}
function showSaleDialog(item,filters) {
    const dialog=document.querySelector('#sale-dialog');
    const form=dialog.querySelector('form');
    const error=form.querySelector('[role=alert]');
    const today=new Date();
    today.setMinutes(today.getMinutes()-today.getTimezoneOffset());
    form.reset();
    form.elements.soldDate.value=today.toISOString().slice(0,10);
    form.querySelector('.item-name').textContent=item.name;
    error.hidden=true;
    form.querySelector('[type=button]').onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(form.inert)e.preventDefault();};
    form.onsubmit=async e=>{
        e.preventDefault();
        form.inert=true;
        try {
            const body={version:item.version,actual:form.elements.actual.value,soldDate:form.elements.soldDate.value};
            if (shouldQueue(item.id)) await queueCardDraft(item, {...body, status:'SOLD'});
            else await api('items/'+item.id+'/sold',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
        } catch(err){
            error.textContent=err.message;
            error.hidden=false;
            return;
        } finally {form.inert=false;}
        dialog.close();
        try {
            await redraw();
            confirmChange('Eladás rögzítve.');
            content.focus();
        } catch(err) { warn(err); }
    };
    dialog.showModal();
}
function searchable(value) {
    return String(value ?? '').toLocaleLowerCase('hu').normalize('NFD').replace(/\p{M}/gu, '');
}

function cardMarkup(item, sourceQuery, selected) {
    const place = moving ? `${item.place} → ${places.find(p => p.id === item.destination_id)?.name ?? ''}` : item.place;
    const state = moving ? actions.find(a => a.id === item.action_id)?.name : actionLabel(item);
    const thumb = item.cover
        ? previewMarkup(item.cover, '', true)
        : '<span aria-hidden="true">▧</span>';
    const details = `<a class="card-link" href="${appUrl('leltar/')}${esc(item.id)}${sourceQuery}">Adatlap</a>`;
    const entry = OfflineOutbox.get(item.id);
    const status = entry && OfflineOutbox.labels[entry.state];
    const cardActions = !canEdit() || (entry && (!OfflineOutbox.editable(entry) || entry.state === 'conflict')) ? details : trash
        ? (OfflineInventory.enabled ? details : '') + '<button data-action="restore">Visszaállítás</button>'
            + (!readOnly() && !queued(item.id) ? '<button class="quiet danger" data-action="purge">Végleges törlés</button>' : '')
        : details + (moving ? '<button class="primary" data-action="move">Költöztetés végrehajtása</button>'
            : '<button class="quiet danger" data-action="trash">Lomtárba</button>');
    return `<article class="card${item.status === 'SOLD' ? ' sold' : ''}">
        <div class="card-thumb">${thumb}</div>
        <div class="card-details"><h2>${esc(item.name)}</h2><p>${esc(place)}</p><span class="tag">${esc(state)}</span>${status ? `<p>${esc(status)}</p>` : ''}</div>
        <div class="actions card-actions">
            ${canEdit() && sale && item.status !== 'SOLD' && OfflineOutbox.editable(entry) && entry?.state !== 'conflict' ? '<button class="primary" data-action="sold">Eladva</button>' : ''}
            ${selected ? `<label class="checkbox"><input type="checkbox" data-move-selection
                aria-label="${esc(item.name)} kijelölése költözéshez" ${selected.has(item.id) ? 'checked' : ''}> Kijelölés</label>` : ''}
            ${cardActions}
        </div>
    </article>`;
}

async function list(filters={}, knownRows) {
    const rows = knownRows ?? await api('items?trash='+trash);
    if (!content.isConnected || availability === 'locked') return;
    OfflineInventory.releasePreviews(content.querySelector('.cards'));
    updateEditorMode = () => {};
    const sourceQuery=(sale||moving)?'?from='+page:'';
    const title=moving?'Költöztetés':trash?'Lomtár':sale?'Eladás':'Tárgyak';
    const create = canEdit() && !trash && !moving ? `<a class="button" href="${places.length ? appUrl('leltar/uj') + sourceQuery : appUrl('leltar/beallitasok')}">
        <span aria-hidden="true">＋</span>${places.length ? 'Új tárgy' : 'Első helyszín felvétele'}</a>` : '';
    const overview = page === 'targyak';
    const selectionKey = appUrl('move-plan-selection');
    const selected = new Set();
    if (overview) {
        try {
            const saved = JSON.parse(sessionStorage.getItem(selectionKey) || '[]');
            for (const row of rows) if (saved.includes(row.id)) selected.add(row.id);
        } catch { /* The current page can still hold a selection. */ }
    }
    const summary = overview ? `<dl class="inventory-summary" aria-label="Leltár áttekintése">
        <div><dt>Tárgy a leltárban</dt><dd>${rows.length}</dd></div>
        <div><dt>Helyszín</dt><dd>${places.length}</dd></div>
        <div><dt>Borítóképes tárgy</dt><dd>${rows.filter(row => row.cover).length}</dd></div>
    </dl>` : '';
    const viewPicker = overview ? `<div class="view-picker" role="group" aria-label="Tárgylista nézete">
        <button type="button" data-view="gallery">Fotónézet</button>
        <button type="button" data-view="list">Lista</button>
    </div>` : '';
    content.innerHTML=`<div class="heading${overview ? ' inventory-heading' : ''}"><h1>${title}</h1>${create}</div>
        ${summary}
        ${overview && !readOnly() ? `<div class="actions"><a class="button" id="plan-selection" href="${appUrl('leltar/koltozesi-tervek')}">Költözés tervezése</a></div>` : ''}
        ${moving && !readOnly() ? `<a class="button" href="${appUrl('leltar/koltozesi-tervek')}">Költözési tervek és végrehajtás</a>` : ''}
        <div class="bar" role="group" aria-label="Keresés és szűrés">
            <label>Keresés<input id="itemSearch" type="search" placeholder="Tárgy neve vagy helyszíne" autocomplete="off"></label>
            <label>Helyszín<select id="locationFilter"><option value="">Minden helyszín</option>${options()}</select></label>
            ${!sale && !trash && !moving ? '<label class="checkbox"><input type="checkbox" id="saleFilter"> Csak eladó tárgyak</label>' : ''}
        </div>
        <div class="results-row"><p class="results" role="status"></p>${viewPicker}</div>
        <div class="cards"></div>
        <button type="button" class="more-items" hidden>További tárgyak</button>`;
    const filter = content.querySelector('#locationFilter');
    const search = content.querySelector('#itemSearch');
    const saleFilter = content.querySelector('#saleFilter');
    const results = content.querySelector('.results');
    const cards = content.querySelector('.cards');
    const more = content.querySelector('.more-items');
    const chunk = 80;
    let shown = filters.shown ?? chunk;
    if (overview) {
        const buttons = [...content.querySelectorAll('.view-picker button')];
        const key = appUrl('inventory-view');
        const selectView = view => {
            cards.dataset.view = view;
            for (const button of buttons) {
                button.setAttribute('aria-pressed', String(button.dataset.view === view));
            }
        };
        let savedView;
        try { savedView = sessionStorage.getItem(key); } catch { /* Storage may be unavailable. */ }
        selectView(savedView === 'list' ? 'list' : 'gallery');
        for (const button of buttons) button.addEventListener('click', () => {
            selectView(button.dataset.view);
            try { sessionStorage.setItem(key, button.dataset.view); } catch { /* Keep the current view. */ }
        });
    }
    const selectionLink = content.querySelector('#plan-selection');
    function showSelection() {
        if (!selectionLink) return;
        selectionLink.textContent = selected.size ? `Költözés tervezése (${selected.size} tárgy)` : 'Költözés tervezése';
        // The link also works on devices where sessionStorage is unavailable.
        selectionLink.href = appUrl('leltar/koltozesi-tervek' + (selected.size ? '#items=' + [...selected].join(',') : ''));
    }
    showSelection();
    filter.value = filters.place ?? '';
    search.value = filters.query ?? '';
    if (saleFilter) saleFilter.checked = filters.onlySale ?? false;
    const currentFilters = () => ({place: filter.value, query: search.value, onlySale: saleFilter?.checked, shown});
    savedFilters = currentFilters;
    const draw=()=>{
        OfflineInventory.releasePreviews(cards);
        history.replaceState({...history.state, inventoryFilters: currentFilters()}, '');
        const query = searchable(search.value.trim());
        const visible = rows.filter(row =>
            (!moving || actions.some(action => action.id === row.action_id && action.kind === 'MOVE')) &&
            (!filter.value || row.location_id === filter.value) &&
            (!(sale || saleFilter?.checked) || row.status !== 'KEEP') &&
            (!query || [row.name, row.place].some(value => searchable(value).includes(query)))
        );
        results.textContent = `${visible.length} tárgy`;
        more.hidden = shown >= visible.length;
        cards.innerHTML = visible.slice(0, shown)
            .map(row => cardMarkup(row, sourceQuery, overview && !readOnly() ? selected : null)).join('');
        if (OfflineInventory.enabled) OfflineInventory.localPreviews(cards, !readOnly());
        if (!visible.length) {
            let empty = 'Nincs megjeleníthető tárgy.';
            if (query || filter.value || saleFilter?.checked) empty = 'A keresés és a szűrők alapján nincs találat.';
            else if (moving) empty = 'Nincs költöztetésre kijelölt tárgy.';
            else if (trash) empty = 'A lomtár üres.';
            cards.innerHTML = `<p class="empty">${empty}</p>`;
        }
        [...cards.querySelectorAll('article')].forEach((card,i)=>{
            const selection = card.querySelector('[data-move-selection]');
            if (selection) selection.onchange = () => {
                if (selection.checked) selected.add(visible[i].id);
                else selected.delete(visible[i].id);
                try { sessionStorage.setItem(selectionKey, JSON.stringify([...selected])); } catch { /* Use the link. */ }
                showSelection();
            };
            for(const b of card.querySelectorAll('button')) b.onclick=async()=>{
                if (!canEdit()) return;
                const action=b.dataset.action,r=visible[i];
                if(action==='sold'){showSaleDialog(r,currentFilters());return;}
                if(action==='purge'&&!confirm('Végleg törlöd a következő tárgyat és az összes fotóját? '+r.name))return;
                b.disabled=true;
                try {
                    if (action !== 'purge' && shouldQueue(r.id)) {
                        if (action === 'move') await queueCardDraft(r, {executeMove:true});
                        else {
                            const full = await fullItem(r.id);
                            if (!full) throw new Error('A tárgy adatlapja még nem érhető el helyben.');
                            await OfflineOutbox.setTrash(full, action === 'trash');
                        }
                    } else await api('items/'+r.id+'/'+action+'?version='+r.version,{method:'POST'});
                    await redraw();
                    const labels = {move: 'Tárgy áthelyezve.', trash: 'Tárgy a lomtárba helyezve.',
                        restore: 'Tárgy visszaállítva.', purge: 'Tárgy végleg törölve.'};
                    confirmChange(labels[action]);
                    content.focus();
                } catch(e){b.disabled=false;warn(e);}
            };
        });
    };
    const filterChanged = () => { shown = chunk; draw(); };
    filter.addEventListener('change', filterChanged);
    saleFilter?.addEventListener('change', filterChanged);
    search.addEventListener('input', filterChanged);
    more.onclick = () => { shown += chunk; draw(); cards.children[shown - chunk]?.querySelector('a')?.focus(); };
    draw();
}
function confirmCalendarLocation(problem) {
    const dialog = document.querySelector('#calendar-location-dialog');
    const name = id => places.find(place => place.id === id)?.name || id;
    document.querySelector('#calendar-location-places').textContent =
        name(problem.approval.from) + ' → ' + name(problem.approval.to);
    const list = document.querySelector('#calendar-location-events');
    list.replaceChildren(...problem.events.map(event => {
        const row = document.createElement('li');
        row.textContent = event.title + ' (' + event.date + ')';
        return row;
    }));
    dialog.returnValue = 'cancel';
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'approve'), {once: true});
        dialog.showModal();
    });
}

function confirmPhotoWifi() {
    const dialog = document.querySelector('#photo-wifi-dialog');
    dialog.returnValue = 'cancel';
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {once: true});
        dialog.showModal();
    });
}

function editor(item, currentServerPhotos) {
    OfflineInventory.releasePreviews(content.querySelector('#gallery'));
    content.replaceChildren(document.querySelector('#editor').content.cloneNode(true));
    const form=content.querySelector('form'), fields=form.elements;
    const source=new URLSearchParams(location.search).get('from');
    const returnPath=['koltoztetes','eladas'].includes(source)?appUrl('leltar/'+source):appUrl('leltar');
    form.querySelector('.back-link').href = returnPath;
    form.querySelector('h1').textContent = item.id ? item.name : 'Új tárgy';
    const calendarLink = form.querySelector('[data-calendar-event]');
    if (item.id && !item.trashed) {
        calendarLink.href = appUrl('leltar/naptar?item=' + encodeURIComponent(item.id));
        calendarLink.hidden = false;
    }
    const id = item.id || crypto.randomUUID();
    const expected = OfflineOutbox.get(id);
    const saved = queued(id);
    const ordering = OfflineInventory.enabled;
    let base = saved?.base || item;
    let version = item.version || 0, cover = item.cover || '', baseline;
    let restoreOnSave = false;
    let shownConflict = saved?.state === 'conflict' && !saved.calendarProblem;
    let pending = (saved?.photos || []).map(photo => ({...photo, original:photo.file,
        label:photo.filename, src:URL.createObjectURL(photo.preview)}));
    let photos = (item.photos || []).filter(photo => !pending.some(p => p.key === photo.id));
    let serverPhotos = currentServerPhotos ?? (saved ? saved.base?.photos || [] : photos);
    const downloads = form.querySelector('[data-original-downloads]');
    const downloadAll = downloads.querySelector('[data-download-all]');
    const downloadSize = downloads.querySelector('[data-download-size]');
    const downloadStatus = downloads.querySelector('[data-download-status]');
    const extraLinks = downloads.querySelector('[data-download-extra]');
    function reportDownload(text) {
        downloadStatus.textContent = text;
        downloadStatus.hidden = !text;
    }
    function downloadLink(photo) {
        const link = document.createElement('a');
        link.className = 'button';
        link.href = photo.href;
        link.download = photo.filename;
        link.textContent = 'Letöltés';
        link.addEventListener('click', event => {
            if (canDownloadOriginals()) return;
            event.preventDefault();
            reportDownload('Az eredeti képek letöltéséhez kapcsolat kell az Otthontár szerverével.');
        });
        return link;
    }
    let order = (item.photos || []).map(photo => photo.id);
    let removed = new Set(saved?.payload.removedPhotos || []);
    const editorWritable = () => canEdit() && (!item.trashed || Boolean(saved?.payload.draft)) && OfflineOutbox.editable(expected) && !shownConflict;
    const keys=['actionId','destination','name','description','location','status','asking','link','actual','soldDate'];
    const snapshot=()=>JSON.stringify([...keys.map(k=>fields[k].value),cover,order,[...removed],pending.map(p=>p.key)]);
    const values=r=>({...r,status:r.status==='KEEP'?'WAIT':r.status,actionId:r.action_id, destination:r.destination_id,location:r.location_id,soldDate:r.sold_date?.slice(0,10)});
    fields.location.innerHTML='<option value="">Válassz helyszínt</option>'+options();
    fields.actionId.innerHTML='<option value="">Nincs kijelölve</option>'+actions.filter(a=>a.active||a.id===item.action_id).map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>').join('');
    fields.destination.innerHTML='<option value="">Válassz célhelyszínt</option>'+options();
    function populate(row) {
        const v=values(row);
        for(const key of keys) fields[key].value=key==='status' && (!v.status||v.status==='KEEP')?'WAIT':v[key]??(key==='actionId'&&!item.id&&actions.some(a=>a.id==='KEEP'&&a.active)?'KEEP':'');
    }
    function visibility(){
        const kind=actions.find(a=>a.id===fields.actionId.value)?.kind;
        form.querySelectorAll('[data-sale]').forEach(el=>el.hidden=kind!=='SALE');
        form.querySelector('[data-move]').hidden=kind!=='MOVE';
        fields.destination.required=kind==='MOVE';
        for(const option of fields.destination.options)option.disabled=!!option.value&&option.value===fields.location.value;
        form.querySelector('[data-complete]').hidden=kind!=='MOVE'||!fields.destination.value||fields.destination.value===fields.location.value;
        form.querySelectorAll('[data-sold]').forEach(el=>el.hidden=kind!=='SALE'||fields.status.value!=='SOLD');
    }
    function gallery(){
        const all = [...photos.map(photo => ({key:photo.id, label:photo.filename, bytes:photo.originalBytes})), ...pending];
        const rows = order.map(id => all.find(photo => photo.key === id)).filter(Boolean);
        if(!rows.some(r=>r.key===cover)) cover=rows[0]?.key||'';
        const savedById = new Map(serverPhotos.map(photo => [photo.id, photo]));
        const displayed = rows.filter(row => savedById.has(row.key)).map(row => savedById.get(row.key));
        const displayedIds = new Set(displayed.map(photo => photo.id));
        const originals = originalDownloads([...displayed, ...serverPhotos.filter(photo => !displayedIds.has(photo.id))]);
        const originalById = new Map(originals.map(photo => [photo.id, photo]));
        const online = canDownloadOriginals();
        downloads.hidden = !originals.length;
        downloadAll.disabled = !online || !originals.length;
        const knownBytes = originals.map(photo => photo.originalBytes)
            .filter(bytes => Number.isSafeInteger(bytes) && bytes >= 0);
        const total = knownBytes.reduce((sum, bytes) => sum + bytes, 0);
        downloadSize.textContent = originals.length + ' kép · ' + (knownBytes.length === originals.length
            ? photoSize(total)
            : knownBytes.length ? 'Legalább ' + photoSize(total) + ' · néhány fájl mérete ismeretlen'
            : 'A teljes fájlméret nem elérhető');
        reportDownload(online || !originals.length ? '' : 'Az eredeti képek letöltéséhez kapcsolat kell az Otthontár szerverével.');
        const links = new Map();
        downloadAll.onclick = () => {
            if (!canDownloadOriginals()) {
                reportDownload('Az eredeti képek letöltéséhez kapcsolat kell az Otthontár szerverével.');
                return;
            }
            // Keep every direct download in the click's user activation.
            for (const photo of originals) links.get(photo.id).click();
            reportDownload('A letöltési kéréseket átadtuk a böngészőnek. Az egyes képeket külön is letöltheted.');
        };
        const host = form.querySelector('#gallery');
        OfflineInventory.releasePreviews(host);
        host.replaceChildren();
        for (const row of rows) {
            const figure = document.createElement('figure');
            const selected = row.key === cover;
            const image = row.original ? `<img alt="${esc(row.label)}" src="${esc(row.src)}">`
                : previewMarkup(row.key, row.label);
            const bytes = row.original ? (row.file || row.original).size : row.bytes;
            figure.innerHTML = `<button type="button" class="photo-preview" aria-label="Előnézet megnyitása: ${esc(row.label)}">${image}</button>
                <figcaption>${esc(row.label)} <span class="photo-size">${photoSize(bytes)}</span></figcaption>`;
            figure.querySelector('.photo-preview').onclick = () => viewPreview(figure.querySelector('img'));
            if (editorWritable() || (!row.original && !readOnly())) {
                const controls = document.createElement('div');
                controls.className = 'actions';
                controls.innerHTML = `<button type="button" class="cover" aria-pressed="${selected}">${selected ? 'Borítókép' : 'Legyen borítókép'}</button>`;
                const coverButton = controls.querySelector('.cover');
                coverButton.hidden = !editorWritable();
                coverButton.onclick = () => {
                    cover = row.key;
                    for (const [index, button] of [...host.querySelectorAll('.cover')].entries()) {
                        const pressed = rows[index].key === cover;
                        button.setAttribute('aria-pressed', String(pressed));
                        button.textContent = pressed ? 'Borítókép' : 'Legyen borítókép';
                    }
                };
                if (editorWritable() && (row.original || ordering)) {
                    const remove = document.createElement('button');
                    remove.className = 'remove quiet danger';
                    remove.type = 'button';
                    remove.textContent = row.original ? 'Kivétel' : 'Fotó eltávolítása';
                    remove.onclick = () => {
                        if (row.original) {
                            pending = pending.filter(photo => photo !== row);
                            URL.revokeObjectURL(row.src);
                        } else {
                            photos = photos.filter(photo => photo.id !== row.key);
                            removed.add(row.key);
                        }
                        order = order.filter(id => id !== row.key);
                        gallery();
                        form.querySelector('#picker').focus();
                    };
                    controls.append(remove);
                }
                if (ordering && editorWritable()) {
                    const index = order.indexOf(row.key);
                    for (const [step,label] of [[-1,'Előrébb'], [1,'Hátrébb']]) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = label;
                        button.disabled = !order[index + step];
                        button.onclick = () => {
                            [order[index], order[index + step]] = [order[index + step], order[index]];
                            gallery();
                        };
                        controls.append(button);
                    }
                }
                if (!row.original && !readOnly()) {
                    const view = document.createElement('button');
                    view.type = 'button';
                    view.textContent = 'Eredeti megtekintése';
                    view.onclick = () => viewOriginal(row);
                    controls.append(view);
                    const original = originalById.get(row.key);
                    if (online && original) {
                        const link = downloadLink(original);
                        links.set(row.key, link);
                        controls.append(link);
                    }
                }
                figure.append(controls);
            }
            if (row.error) {
                const error = document.createElement('p');
                error.setAttribute('role','alert');
                error.textContent = row.error;
                figure.append(error);
                const coverButton = figure.querySelector('.cover');
                if (coverButton) coverButton.disabled = true;
            }
            host.append(figure);
        }
        extraLinks.replaceChildren();
        if (online) {
            for (const photo of originals.filter(photo => !links.has(photo.id))) {
                const link = downloadLink(photo);
                links.set(photo.id, link);
                const entry = document.createElement('li');
                entry.append(photo.filename + ' · ' + photoSize(photo.originalBytes) + ' ', link);
                extraLinks.append(entry);
            }
        }
        extraLinks.hidden = !extraLinks.children.length;
        if (OfflineInventory.enabled) OfflineInventory.localPreviews(host, !readOnly());
    }
    const readonlyFields = new Set();
    updateEditorMode = freshPhotos => {
        if (freshPhotos !== undefined) serverPhotos = freshPhotos;
        for (const field of form.querySelectorAll('input, select, textarea, button')) {
            if (!editorWritable() && !field.disabled && !field.closest('#conflict, #gallery, [data-original-downloads]')) {
                field.disabled = true;
                readonlyFields.add(field);
            }
        }
        if (editorWritable()) {
            for (const field of readonlyFields) field.disabled = false;
            readonlyFields.clear();
        }
        form.classList.toggle('read-only-editor', !editorWritable());
        calendarLink.hidden = readOnly() || !item.id || item.trashed;
        gallery();
    };
    const storedDraft = saved?.payload.draft;
    populate(storedDraft ? {...item, location_id:storedDraft.location, action_id:storedDraft.actionId,
        destination_id:storedDraft.destination, status:storedDraft.status} : item);
    visibility();updateEditorMode();baseline=snapshot();dirty=()=>snapshot()!==baseline;
    if (expected) {
        const state = document.createElement('p');
        state.textContent = OfflineOutbox.labels[expected.state];
        form.querySelector('fieldset').before(state);
    }
    fields.status.onchange=visibility;
    fields.actionId.onchange=()=>{fields.destination.value='';visibility();};
    fields.location.onchange=()=>{if(fields.destination.value===fields.location.value)fields.destination.value='';visibility();};
    fields.destination.onchange=visibility;
    const moveButton = form.querySelector('[data-complete]');
    moveButton.type = 'submit';
    let preparing = false, saveAttempt = null;
    async function selectPhotos(e) {
        const files = [...e.target.files];
        preparing = true; form.inert = true;
        try {
            for (const original of files) {
                const entry = {key:crypto.randomUUID(),original,label:original.name,src:URL.createObjectURL(original)};
                pending.push(entry); // retain original even if conversion fails
                order.push(entry.key);
                try { entry.file = await OtthontarPhotos.prepare(original); }
                catch (err) { entry.error = err.message; warn(err); }
            }
        } finally { e.target.value=''; preparing=false;form.inert=false;gallery(); }
    }
    form.querySelector('#picker').onchange=selectPhotos;
    form.querySelector('#camera').onchange=selectPhotos;
    async function conflict() {
        const fresh=await api('items/'+id);
        serverPhotos = fresh.photos;
        const panel=form.querySelector('#conflict');panel.hidden=false;
        if (fresh.trashed) {
            if (!saved || !confirm(`A szerveren a tárgy a Lomtárban van: ${fresh.name}.\nVisszaállítod, és átnézed a telefonon mentett módosításokat?`)) {
                panel.textContent = 'A tárgy közben a Lomtárba került. Visszaállítás után menthető.';
                return;
            }
            restoreOnSave = true;
        }
        const v=values(fresh), labels={actionId:'Művelet',destination:'Célhelyszín',name:'Név',description:'Leírás',location:'Helyszín',status:'Állapot',asking:'Irányár',link:'Link',actual:'Tényleges ár',soldDate:'Eladás dátuma'};
        const display=(k,x)=>k==='actionId'?actions.find(a=>a.id===x)?.name||'Nincs kijelölve':['location','destination'].includes(k)?places.find(p=>p.id===x)?.name||x:k==='status'?statuses[x]:x;
        panel.innerHTML='<h2>Az adatlap közben megváltozott</h2><p>Válaszd ki a megtartandó értékeket, majd ments újra.</p>';
        for(const k of keys){
            const current=String(v[k]??'');
            if(current===fields[k].value)continue;
            const label=document.createElement('label');label.textContent=labels[k];
            const select=document.createElement('select');
            select.add(new Option('Saját: '+display(k,fields[k].value),fields[k].value));
            select.add(new Option('Mentett: '+display(k,current),current));
            select.onchange=()=>{fields[k].value=select.value;visibility();};
            label.append(select);panel.append(label);
        }
        if (saved) {
            base = fresh;
            const previous = new Map(photos.map(photo => [photo.id, photo]));
            photos = fresh.photos.filter(photo => !removed.has(photo.id));
            order = order.filter(key => photos.some(photo => photo.id === key) || pending.some(photo => photo.key === key));
            for (const photo of photos) if (!order.includes(photo.id)) order.push(photo.id);
            removed = new Set([...removed].filter(key => fresh.photos.some(photo => photo.id === key)));
            if (removed.size) {
                const keep = document.createElement('button');
                keep.type = 'button'; keep.textContent = 'A szerveren meglévő képek megtartása';
                keep.onclick = () => {
                    for (const photo of fresh.photos) if (!order.includes(photo.id)) order.push(photo.id);
                    photos = fresh.photos;
                    removed.clear(); keep.disabled = true; gallery();
                };
                panel.append(keep);
            }
            if (!previous.has(cover) && !pending.some(photo => photo.key === cover)) cover = fresh.cover;
            shownConflict = false;
            updateEditorMode();
        } else {
            photos = fresh.photos;
            order = [...photos.map(photo => photo.id), ...pending.map(photo => photo.key)];
        }
        gallery();
        const info=document.createElement('p');info.textContent='Frissen mentett borítókép: '+(photos.find(p=>p.id===fresh.cover)?.filename||'nincs')+'. A fotóknál választhatsz borítóképet.';panel.append(info);
        version=fresh.version;panel.scrollIntoView();
    }
    form.onsubmit=async e=>{
        e.preventDefault();
        if (!editorWritable()) return;message.hidden=true;
        if(preparing||form.inert)return;
        if(!saveAttempt){
            if(pending.some(p=>p.error)){warn(new Error('A hibás képet vedd ki, vagy válassz helyette JPEG-et. A többi mező és fotó megmarad.'));return;}
            const draft=Object.fromEntries(keys.map(k=>[k,fields[k].value]));
            if (!draft.name.trim()) { warn(new Error('Adj nevet a tárgynak.')); return; }
            Object.assign(draft,{id,version,cover:pending.some(p=>p.key===cover)?'new:'+pending.findIndex(p=>p.key===cover):cover});
            for(const k of ['asking','actual','soldDate'])if(!draft[k])draft[k]=null;
            const kind=actions.find(a=>a.id===draft.actionId)?.kind;
            if(e.submitter===moveButton || (kind==='MOVE' && storedDraft?.executeMove))draft.executeMove=true;
            if(kind!=='MOVE') draft.destination=null;
            if(kind!=='SALE') draft.status='KEEP';
            if(draft.status==='KEEP')Object.assign(draft,{link:'',asking:null});
            if(draft.status!=='SOLD')Object.assign(draft,{actual:null,soldDate:null});
            const json = new Blob([JSON.stringify(draft)], {type:'application/json'});
            let plan;
            try { plan = OtthontarPhotos.uploadPlan(pending.map(photo=>photo.file), json.size); }
            catch(err) { warn(err); return; }
            if (shouldQueue(id) || (ordering && (queued(draft.location) || queued(draft.destination) || removed.size || order.join() !== [...photos.map(photo=>photo.id), ...pending.map(photo=>photo.key)].join()))) {
                form.inert = true;
                try {
                    await saveLocalDraft(draft, base, expected, photos, pending, order, [...removed], cover, restoreOnSave);
                    dirty = () => false;
                    location.replace(returnPath);
                } catch (error) {
                    warn(error.name === 'QuotaExceededError' ? new Error('Kevés a tárhely. A korábbi helyi mentések és a nyitott piszkozat megmaradtak.') : error);
                    form.inert = false;
                }
                return;
            }
            const data = new FormData();
            data.append('draft', json);
            if (plan.staged) {
                data.append('uploadedPhotos', new Blob(
                    [JSON.stringify(pending.map(photo=>photo.key))], {type:'application/json'}));
            } else {
                pending.forEach(photo=>data.append('files',photo.file));
            }
            saveAttempt = {id:crypto.randomUUID(),data,uncertain:false,
                wifiOnly:plan.wifiOnly, staged:plan.staged ? [...pending] : []};
        }
        form.inert=true;
        let approved = false, guard, finalRequest = false;
        try {
            if (saveAttempt.wifiOnly && saveAttempt.staged.some(photo=>!photo.staged))
                guard = await OtthontarPhotos.wifiUpload(confirmPhotoWifi);
            const staged = saveAttempt.staged;
            for (const [index, photo] of staged.entries()) {
                if (photo.staged) continue;
                guard?.check();
                confirmChange(`Fotók feltöltése · ${index + 1} / ${staged.length}`);
                const body = new FormData();
                body.append('file', photo.file);
                await api('items/uploads/'+photo.key, {method:'PUT',body,signal:guard?.signal});
                photo.staged = true;
            }
            guard?.check();
            finalRequest = true;
            if (staged.length) confirmChange('Adatlap mentése…');
            await api('items',{method:'POST',body:saveAttempt.data,signal:guard?.signal,
                headers:{'X-Otthontar-Save-Id':saveAttempt.id}});
            dirty=()=>false;location.replace(returnPath);
        }catch(err){
            saveAttempt.uncertain ||= finalRequest && err.outcomeUnknown === true;
            if (!finalRequest) {
                if (!saveAttempt.uncertain) saveAttempt = null;
                if (guard?.signal.aborted) warn(new Error('Megváltozott a kapcsolat. Folytatáshoz csatlakozz Wi-Fihez.'));
                else warn(err);
                return;
            }
            // Keep the exact submitted data while its outcome is uncertain. An application-level
            // rejection of that same request can resolve the uncertainty and restore editing.
            const rejected=err.applicationProblem && [404,409,413,422].includes(err.status);
            if(rejected && err.problem?.code==='CALENDAR_LOCATION_APPROVAL'){
                const attempt=saveAttempt;
                saveAttempt=null;
                confirmation.hidden=true;
                if(await confirmCalendarLocation(err.problem)){
                    attempt.data.set('calendarApproval',new Blob([JSON.stringify(err.problem.approval)],{type:'application/json'}));
                    saveAttempt={...attempt,id:crypto.randomUUID(),uncertain:false};
                    approved=true;
                }else{
                    form.inert=false;
                    fields.location.focus();
                }
                return;
            }
            if(err.problem?.code==='PHOTO_UPLOAD_MISSING'){
                pending.forEach(photo=>{photo.staged=false;});
                saveAttempt=null;
                warn(err);
                return;
            }
            if(!saveAttempt.uncertain || rejected)saveAttempt=null;
            warn(saveAttempt ? new Error(err.message+' A mentés eredménye még bizonytalan. A Mentés gombbal ugyanazt a kérést próbálhatod újra.') : err);
            if(!saveAttempt && err.status===409)try{await conflict();}catch(other){warn(other);}
        }finally{
            guard?.close();
            form.querySelectorAll('fieldset, #conflict').forEach(part=>{part.inert=!!saveAttempt;});
            form.inert=false;
            if(approved)form.requestSubmit();
        }
    };
    if (saved?.state === 'conflict') {
        const panel = form.querySelector('#conflict');
        panel.hidden = false;
        panel.textContent = saved.detail || 'A helyi és a szerveren mentett adatlap eltér.';
        if (saved.calendarProblem) {
            const approve = document.createElement('button');
            approve.type = 'button'; approve.textContent = 'Naptárváltozás megtekintése';
            approve.onclick = async () => {
                try {
                    if (await confirmCalendarLocation(saved.calendarProblem)) {
                        await OfflineOutbox.approveCalendar(saved, saved.calendarProblem.approval);
                        await redraw();
                    }
                } catch (error) { warn(error); }
            };
            panel.append(approve);
        } else if (saved.payload.draft) {
            const compare = document.createElement('button');
            compare.type = 'button'; compare.textContent = 'Telefon és szerver összehasonlítása';
            compare.disabled = readOnly();
            compare.onclick = async () => {
                try { await conflict(); } catch (error) { warn(error); }
            };
            panel.append(compare);
        }
    }

}
function setOfflineStatus(text) {
    offlineStatus.textContent = text;
    offlineStatus.hidden = !text;
}

const outboxPanel = document.querySelector('#outbox');

function drawOutbox(entries = []) {
    outboxPanel.hidden = !OfflineInventory.enabled || availability === 'locked' || !OfflineInventoryStore.owner();
    const pending = entries.filter(entry => !entry.receivedAt);
    outboxPanel.querySelector('[data-sync]').disabled = readOnly() || !pending.some(OfflineOutbox.countable) || OfflineOutbox.isRunning();
    outboxPanel.querySelector('[data-export]').disabled = !pending.length;
    outboxPanel.querySelector('[data-sync-status]').textContent = OfflineOutbox.isRunning() ? 'Szinkronizálás folyamatban…'
        : pending.length ? `${pending.length} helyi mentés vár a szerverre.` : 'Minden helyi módosítás elküldve.';
    const list = outboxPanel.querySelector('[data-entries]');
    list.replaceChildren();
    for (const entry of pending) {
        const line = document.createElement('li');
        const name = entry.payload.place?.name || entry.row.name;
        const link = document.createElement('a');
        link.href = appUrl(entry.payload.place ? 'leltar/beallitasok' : 'leltar/' + entry.id);
        link.textContent = name;
        const status = document.createTextNode(' · ' + OfflineOutbox.labels[entry.state]);
        line.append(link, status);
        if (entry.detail) line.append(document.createTextNode(' · ' + entry.detail));
        if (entry.state === 'conflict' && !readOnly() && !entry.payload.place && !entry.payload.draft) {
            const compare = document.createElement('button');
            compare.type = 'button'; compare.textContent = 'Lomtárművelet összehasonlítása';
            compare.onclick = async () => {
                try {
                    const fresh = await api('items/' + entry.id);
                    const state = fresh.trashed ? 'a lomtárban van' : 'a leltárban van';
                    const wanted = entry.payload.trashed ? 'Lomtárba helyezed a szerver változatát?' : 'Visszaállítod a szerver változatát?';
                    if (confirm(`Szerveren: ${fresh.name}, ${state}.\n${wanted}`)) {
                        await OfflineOutbox.resolveTrash(entry, fresh);
                        await redraw();
                    }
                } catch (error) { warn(error); }
            };
            line.append(' ', compare);
        }
        if (entry.payload.place && entry.state === 'conflict' && !readOnly()) {
            const compare = document.createElement('button');
            compare.type = 'button'; compare.textContent = 'Helyszín összehasonlítása';
            compare.onclick = async () => {
                try {
                    const current = (await api('places')).find(place => place.id === entry.id);
                    if (!current) throw new Error('Ez a helyszínazonosító nincs a szerveren. Ellenőrizd, foglalt-e a név.');
                    if (confirm(`Szerveren: ${current.name}\nTelefonon: ${name}\nA telefonon lévő nevet küldöd el?`)) {
                        await OfflineOutbox.storePlace(entry.id, name, current.name, entry, true);
                        await redraw();
                    }
                } catch (error) { warn(error); }
            };
            line.append(' ', compare);
        }
        if (OfflineOutbox.editable(entry)) {
            const discard = document.createElement('button');
            discard.type = 'button'; discard.textContent = 'Helyi módosítás elvetése';
            discard.onclick = async () => {
                if (!confirm(`Elveted a helyi módosítást és a hozzá tartozó fel nem töltött fotókat? ${name}`)) return;
                try {
                    await OfflineOutbox.discard(entry);
                    if (page === entry.id) location.replace(rootPage);
                    else await redraw();
                } catch (error) { warn(error); }
            };
            line.append(' ', discard);
        }
        list.append(line);
    }
}

const redraw = () => showInventory(availability);
const offerSync = manual => OfflineOutbox.offer({manual, wifi:confirmPhotoWifi, onError:warn,
    onChange:finished => {
        if (finished) OfflineInventory.refreshSoon();
        redraw().catch(warn);
    }}).catch(warn);

outboxPanel.querySelector('[data-sync]').onclick = () => offerSync(true);
outboxPanel.querySelector('[data-export]').onclick = async () => {
    try {
        const url = URL.createObjectURL(await OfflineOutbox.exportFile());
        const download = document.createElement('a');
        download.href = url;
        download.download = 'otthontar-helyi-mentes.otthontar';
        document.body.append(download); download.click(); download.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { warn(error); }
};
outboxPanel.querySelector('[data-import]').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
        const count = await OfflineOutbox.importFile(file);
        await redraw();
        confirmChange(`${count} helyi mentés visszaállítva.`);
    } catch (error) { warn(error); }
    finally { event.target.value = ''; }
};

async function showInventory(target, status) {
    const revision = ++loadRevision;
    const filters = savedFilters();
    const login = document.querySelector('#offline-login');
    const query = lists.has(page) ? {trash} : /^[0-9a-f-]{36}$/i.test(page) ? {id:page} : {catalog:true};
    OfflineOutbox.connection(target === 'online');
    if (target === 'locked') {
        availability = target;
        if (OfflineInventoryStore.owner()) OfflineInventoryStore.lock();
        const syncDialog = document.querySelector('#sync-dialog');
        if (syncDialog.open) syncDialog.close();
        drawOutbox();
        if (photoDialog.open) photoDialog.close();
        releaseOriginal();
        OfflineInventory.releasePreviews(content.querySelector('.cards'));
        OfflineInventory.releasePreviews(content.querySelector('#gallery'));
        content.hidden = true;
        setOfflineStatus(status === 403 ? 'Ezzel a munkamenettel a helyi leltárhoz nincs hozzáférés.'
            : 'A leltár megnyitásához jelentkezz be újra.');
        login.hidden = false;
        return;
    }

    let data, entries = [];
    if (target === 'online') {
        const signal = AbortSignal.timeout(10000);
        const onlineItem = async () => {
            const local = queued(page);
            if (['uj','helyszinek','beallitasok'].includes(page) || (local && !local.base?.version)) return null;
            try { return await api('items/' + page, {signal}); }
            catch (error) {
                if (local && error.status === 404) return null;
                throw error;
            }
        };
        try {
            const account = await AccountAuth.init({signal});
            if (OfflineInventory.enabled) {
                try { await OfflineInventoryStore.authorize(account.id); }
                catch (error) {
                    if (document.body.dataset.authMode !== 'central') throw error;
                    if (error.freshLogin) AccountAuth.expired();
                    setOfflineStatus('Az offline másolat zárolva maradt. ' + error.message);
                }
                entries = await OfflineOutbox.read();
            }
            const [locations, choices, view] = await Promise.all([
                api('places', {signal}), api('actions', {signal}),
                lists.has(page) ? api('items?trash=' + trash, {signal})
                    : onlineItem()
            ]);
            data = {places:locations, actions:choices, item:view, rows:lists.has(page) ? view : null};
        } catch (error) {
            if (revision !== loadRevision) return;
            if ([401,403].includes(error.status)) return showInventory('locked', error.status);
            if (OfflineInventory.enabled && OfflineInventory.unavailable(error)) return showInventory('offline');
            throw error;
        }
    } else {
        await OfflineInventoryStore.resume().catch(() => null);
        entries = await OfflineOutbox.read();
        data = await OfflineInventory.read(query);
        if (data && !lists.has(page)) data.rows = null;
    }
    if (revision !== loadRevision) return;
    availability = target;
    const serverPhotos = target === 'online' ? data?.item?.photos || [] : undefined;
    if (OfflineInventory.enabled) data = OfflineOutbox.merge(data, query, target === 'online');
    drawOutbox(entries);
    content.hidden = false;
    login.hidden = true;
    if (readOnly()) {
        if (photoDialog.open) photoDialog.close();
        releaseOriginal();
        const lastUpdate = data?.lastUpdated ? ' A helyi másolat frissítve: '
            + new Intl.DateTimeFormat('hu-HU', {dateStyle:'short', timeStyle:'short'}).format(data.lastUpdated) + '.' : '';
        setOfflineStatus('A szerver nem érhető el. A telepített app helyben menti a módosításokat.' + lastUpdate);
    } else {
        setOfflineStatus('');
    }
    if (dirty() && content.querySelector('#itemform')) {
        updateEditorMode(serverPhotos);
        return;
    }
    if (target === 'online' && document.body.dataset.offlineShell === 'true'
        && location.pathname !== appUrl('offline.html')) {
        location.reload();
        return;
    }
    if (!data || (query.id && !data.item)) {
        const message = data ? 'Ez a tárgy még nem szerepel a helyi másolatban.'
            : lists.has(page) ? 'Nincs használható offline másolat ezen az eszközön.'
            : 'Ez a nézet szerverkapcsolatot igényel.';
        content.innerHTML = `<p class="empty">${message}</p>`;
        return;
    }
    ({places, actions} = data);
    if (lists.has(page)) { dirty = () => false; await list(filters, data.rows); }
    else if (['helyszinek','beallitasok'].includes(page)) showPlaces();
    else editor(page === 'uj' ? {} : data.item, serverPhotos);
}

(async () => {
    const source = new URLSearchParams(location.search).get('from');
    const section = ['eladas','koltoztetes','lomtar','beallitasok'].includes(page) ? page
        : page === 'helyszinek' ? 'beallitasok' : ['eladas','koltoztetes'].includes(source) ? source : '';
    const activePath = appUrl(section ? 'leltar/'+section : 'leltar');
    document.querySelectorAll('.tabs a').forEach(link => {
        if (link.pathname === activePath) link.setAttribute('aria-current','page');
    });
    try {
        await showInventory(OfflineInventory.enabled && !navigator.onLine ? 'offline' : 'online');
    } catch (error) {
        warn(error);
        const heading = document.body.dataset.offlineShell === 'true' ? '<h1>A szerver nem érhető el</h1>' : '';
        content.innerHTML = heading + '<div class="empty"><p>A leltár nem töltődött be.</p><a class="card-link" href="">Újrapróbálás</a></div>';
    } finally {
        content.removeAttribute('aria-busy');
        OfflineInventory.watch(async (target, status) => {
            try {
                if (availability !== target) await showInventory(target, status);
                if (availability === 'online' && target === 'online' && document.body.dataset.offlineShell !== 'true') offerSync(false);
            } catch (error) { warn(error); }
        });
    }
})();
if (!OfflineInventory.enabled) {
    for (const event of ['online','offline']) window.addEventListener(event, () => updateEditorMode());
}
document.querySelector('#logout-form')?.addEventListener('submit',event=>{
    if(dirty()&&!confirm('A nyitott, még nem mentett módosítások és fotók elvesznek. Biztosan kijelentkezel?'))event.preventDefault();
});
document.querySelector('#offline-lock')?.addEventListener('click', async () => {
    if (!OfflineInventoryStore.owner()) return;
    if (dirty() && !confirm('A megnyitott adatlap még nincs mentve. Zárolod a helyi leltárt?')) return;
    try {
        await window.OthOffline.lock();
        if (availability !== 'locked') await showInventory('locked');
    } catch (error) { warn(error); }
});
document.addEventListener('otthontar-reauthenticated',()=>{
    if (content.querySelector('#itemform')) confirmChange('Újra bejelentkeztél. A piszkozat megmaradt. A mentéshez nyomd meg újra a Mentés gombot.');
    else location.reload();
});
