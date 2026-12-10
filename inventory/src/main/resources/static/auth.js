'use strict';
window.AccountAuth = (() => {
    // Never persist a password or session credential in localStorage/IndexedDB.
    const appRoot = document.body.dataset.appRoot || '/';
    const url = path => appRoot + path;
    const {lakbOwner, lakbUsername} = document.body.dataset;
    let account = lakbOwner ? {id: lakbOwner, username: lakbUsername} : null;
    const offlineOwner = 'otthontar-offline-owner:' + appRoot;
    function lockOffline(unlessOwner) {
        try {
            if (localStorage.getItem(offlineOwner) !== unlessOwner) localStorage.removeItem(offlineOwner);
        } catch {}
    }
    document.querySelector('#logout-form')?.addEventListener('submit', event => {
        queueMicrotask(() => { if (!event.defaultPrevented) lockOffline(); });
    });
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'reauth-title');
    dialog.innerHTML = '<form><h2 id="reauth-title">Újbóli bejelentkezés</h2>' +
        (lakbOwner ? '<p>A nyitott terv ezen a lapon megmarad.</p>' :
            '<p>A nyitott piszkozat és a fotók ezen a lapon megmaradnak. Belépés után ismét nyomd meg a Mentés gombot.</p>') +
        '<label>Felhasználónév<input name="username" autocomplete="username" maxlength="64" required></label>' +
        '<label>Jelszó<input name="password" type="password" autocomplete="current-password" required></label>' +
        '<p role="alert" data-error></p><button class="primary">Bejelentkezés</button>' +
        '<button type="button" data-close>Mégse</button></form>';
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const error = dialog.querySelector('[data-error]');
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => { form.elements.password.value = ''; });

    function expired() {
        error.textContent = '';
        form.elements.username.value = account?.username || '';
        form.elements.username.readOnly = !!account;
        if (!dialog.open) dialog.showModal();
    }
    async function session({signal, interactive = true} = {}) {
        const response = await fetch(url('api/session'), {cache:'no-store', credentials:'same-origin', signal});
        if ([401, 403].includes(response.status)) lockOffline();
        if (response.status === 401 && interactive) expired();
        if (!response.ok) {
            const error = new Error('Nem sikerült ellenőrizni a bejelentkezést.');
            error.status = response.status;
            throw error;
        }
        const current = await response.json();
        if (!current?.id) throw new Error('Nem sikerült ellenőrizni a bejelentkezést.');
        return current;
    }
    async function init(options) {
        const current = await session(options);
        lockOffline(current.id);
        if (account && current.id !== account.id) {
            throw Object.assign(new Error('Másik fiók van bejelentkezve. A piszkozat megmarad.'), {status:403});
        }
        account = current;
        return account;
    }
    async function writeHeaders(signal) {
        const current = await session({signal});
        if (!account || current.id !== account.id) {
            expired();
            throw Object.assign(new Error('A fiók megváltozott. Jelentkezz be az eredeti fiókkal; a piszkozat megmarad.'), {status:403});
        }
        return {[current.headerName]:current.token, 'X-Otthontar-User':account.id};
    }
    form.onsubmit = async event => {
        event.preventDefault();
        error.textContent = '';
        const button = form.querySelector('button');
        button.disabled = true;
        try {
            const tokenResponse = await fetch(url('auth/csrf'), {cache:'no-store', credentials:'same-origin'});
            if (!tokenResponse.ok) throw new Error('A bejelentkezés most nem érhető el.');
            const csrf = await tokenResponse.json();
            const response = await fetch(url('login'), {method:'POST', credentials:'same-origin', cache:'no-store',
                headers:{'Accept':'application/json', [csrf.headerName]:csrf.token},
                body:new URLSearchParams({username:form.elements.username.value, password:form.elements.password.value})});
            if (!response.ok) throw new Error('Sikertelen bejelentkezés. Ellenőrizd az adatokat, vagy várj a próbálkozási korlát feloldásáig.');
            await init();
            dialog.close();
            document.dispatchEvent(new Event('otthontar-reauthenticated'));
        } catch (failure) { error.textContent = failure.message; }
        finally { form.elements.password.value = ''; button.disabled = false; }
    };
    async function api(path, options) {
        const writing = options?.method && !['GET','HEAD','OPTIONS'].includes(options.method.toUpperCase());
        const authHeaders = writing ? await writeHeaders(options?.signal) : {};
        let res, raw;
        try {
            res=await fetch(url('api/'+path), {...options, cache:'no-store', headers:{...options?.headers, ...authHeaders, 'X-Otthontar-Request':'1'}});
            raw=await res.text();
        } catch (cause) {
            const error = new Error('Megszakadt a kapcsolat. Próbáld újra.', {cause});
            error.outcomeUnknown = writing;
            throw error;
        }
        if(!res.ok) {
            if (res.status === 401) { lockOffline(); expired(); }
            let problem;
            try { problem=JSON.parse(raw); } catch {}
            const error=new Error(problem?.detail || 'A művelet sikertelen ('+res.status+'). Próbáld újra.');
            error.status=res.status;
            error.problem=problem;
            error.outcomeUnknown=writing && (res.status===408 || res.status>=500);
            error.applicationProblem=res.headers.get('Content-Type')?.startsWith('application/problem+json');
            throw error;
        }
        try { return raw ? JSON.parse(raw) : null; }
        catch (error) { error.outcomeUnknown=writing; throw error; }
    }
    return {init, writeHeaders, expired, url, api};
})();
