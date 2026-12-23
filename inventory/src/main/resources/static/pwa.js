/* PWA lifecycle is independent of the inventory API and persistence layer. */
'use strict';
(() => {
    const install = document.querySelector('#pwa-install');
    const note = document.querySelector('#pwa-update');
    const supportsPwa = window.isSecureContext && 'serviceWorker' in navigator;
    const userAgent = navigator.userAgent;
    const iphoneSafari = /\biPhone\b/.test(userAgent)
        && /\) Version\/[\d.]+ Mobile\/\w+ Safari\/[\d.]+$/.test(userAgent);
    const standalone = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (iphoneSafari && !standalone) {
        install.querySelector('#pwa-help').textContent = supportsPwa
            ? 'iPhone Safari: Megosztás → Hozzáadás a Főképernyőhöz. Telefonon előbb beállított, megbízható HTTPS-elérés szükséges.'
            : 'A telepítéshez nyisd meg az Otthontárat megbízható HTTPS-címen.';
        install.hidden = false;
    }
    if (!supportsPwa) return;
    window.addEventListener('load', async () => {
        try {
            const registration = await navigator.serviceWorker.register(AccountAuth.url(document.body.dataset.authMode === 'central' ? 'sw.js?auth=central' : 'sw.js'), {scope: AccountAuth.url('leltar'), updateViaCache: 'none'});
            const waiting = () => {
                const updateReady = Boolean(registration.active && registration.waiting);
                note.hidden = !updateReady;
                if (updateReady) note.textContent = 'Frissítés érhető el. Mentsd az adatlapot, majd zárd be az Otthontár-lapokat, és nyisd meg újra.';
            };
            waiting();
            navigator.serviceWorker.addEventListener('controllerchange', waiting);
            registration.addEventListener('updatefound', () => {
                registration.installing?.addEventListener('statechange', waiting);
            });
        } catch {
            note.hidden = false;
            note.textContent = 'Az offline alapfelület előkészítése nem sikerült. Online tovább használhatod az alkalmazást; később nyisd meg újra.';
        }
    });
})();
