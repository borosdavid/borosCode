# teszt-2026.12.02.1 – Otthontár egyesített tesztverzió

| Adat | Érték |
|---|---|
| Dátum | 2026-12-02 |
| Kiadás | Elkülönített, helyi asztali tesztverzió. A védett eszközpróba külön átvételi kör. |
| Forráskód | [dev `5cb881f4ec6a1cebd214bea381a2b75772449115`](https://github.com/borosdavid/borosCode/commit/5cb881f4ec6a1cebd214bea381a2b75772449115) |
| Promptverzió | [Tudástár `ddfe68bb808786e1b3e7456b9eb357d18356d189`](https://github.com/borosdavid/borosCode-knowledge/blob/ddfe68bb808786e1b3e7456b9eb357d18356d189/projects/otthontar/prompts/OTH-TEST-17.md) |
| Korábbi tesztállapot | [`37e45ee8ae94c7af6ab02dcdb02ecacebe1ed5aa`](https://github.com/borosdavid/borosCode/commit/37e45ee8ae94c7af6ab02dcdb02ecacebe1ed5aa) |
| Kiadásazonosítás | A `teszt-2026.12.02.1` annotált Git-címke a pontos kiadási commitot jelöli. |
| Futtatási alap | Docker Compose, MySQL-kép `26.10.0.1`, külön próbaadatok és egy helyi alkalmazásfiók. |

## Változások

- A korábbi naptár, webes felület és nagy fotófeltöltés mellé bekerült a többtárgyas költözéstervezés, az offline leltár és előnézettárolás, az offline képes módosítás és jóváhagyott szinkron, az eredetik együttes letöltése, valamint a telepítésazonosítás és a mentés próbavisszaállítása.
- A kiadási összevonás a korábbi tesztág saját README- és Ubuntu-frissítő beállításait őrzi. A leltár, képfeldolgozás, alkalmazástesztek és adatbázis-migrációk a dev-forrással azonosak.

## Ellenőrzések

A forrás [hét sikeres CI-feladata](https://github.com/borosdavid/borosCode/actions/runs/46832219830) Chromium és Edge PWA-t, Windows PowerShellt, Ubuntu backup fixture-t és három MySQL-verziót ellenőriz. A próbaarchívum visszaállítása során egyezett az eredeti és a kis JPEG SHA-256 lenyomata; a korábbi Inventory JAR is működött. A tesztági futás az [Actions nézetében](https://github.com/borosdavid/borosCode/actions?query=branch%3Ateszt) a verzió pontos commitjával azonosítható.

## Indítás helyben

A tesztverziót külön checkoutban indítsd. Hozz létre egy saját, verziókezelésből kihagyott `.local/teszt-2026.12.02.1.env` fájlt a `MYSQL_ROOT_PASSWORD`, `DB_PASSWORD` és `READER_PASSWORD` próbajelszavakkal. Tedd bele a `WEB_PORT=18749`, `DB_PORT=43319`, `OTTHONTAR_DB_VOLUME=otthontar_teszt_20261202_1_db` és `OTTHONTAR_PHOTO_VOLUME=otthontar_teszt_20261202_1_photos` értékeket. Azonos nevű, korábban exportált környezeti változókat tiszta shellben mellőzd. Használj tesztképeket és tesztadatokat.

```bash
docker compose --env-file .local/teszt-2026.12.02.1.env -p otthontar-teszt-20261202-1 up -d --build
docker compose --env-file .local/teszt-2026.12.02.1.env -p otthontar-teszt-20261202-1 exec inventory java -jar /app.jar account create proba
```

A fiók jelszavát a helyi parancs kéri be. Nyisd meg a [helyi leltárt](http://127.0.0.1:18749/leltar). A diagnosztikai státusz címkéhez tartozó natív Ubuntu-frissítést az [üzemeltetési leírás](../ubuntu-telepites-helyreallitas-05.md) szerint lehet külön próbálni.

## Kézi ellenőrzés és visszajelzés

| Lépés | Elvárt eredmény |
|---|---|
| Belépés és két szintetikus tárgy különböző helyeken | A leltár és a képek betöltenek, a védett elemek kijelentkezve nem érhetők el. |
| Többtárgyas költözés, egy tétel végrehajtása és másik átütemezése | A kiindulási csoportok, a megőrzött tényleges költözés és a hátralévő terv a naptárban követhető. |
| Három mentett fotó megnyitása és az összes eredeti letöltése | A méretek látszanak, az eredetik külön fájlként kerülnek a készülékre. |
| Védett HTTPS-en telepített iPhone PWA, amikor elérhető | Repülőgép módban elérhető a leltár és az előnézet; a helyi módosítás csak jóváhagyás után szinkronizálódik. |

A helyi loopback cím az asztali próba címe. Az iPhone-, Cloudflare- és élő Ubuntu-próba a szerverfrissítések után, a [saját átvételi prompt](https://github.com/borosdavid/borosCode-knowledge/blob/ddfe68bb808786e1b3e7456b9eb357d18356d189/projects/otthontar/prompts/OTH-TEST-17.md) alapján következik. A visszajelzésben adj verziót, készüléket/böngészőt és tapasztalt eredményt.

## Visszalépés

A külön tesztkonténerek leállításához ugyanezzel a projektnévvel futtasd a `docker compose ... down` parancsot a kötetek megőrzésével. A korábbi kiadás külön adatbázist és fotókönyvtárat használjon. A V8–V10 sémaváltás éles alkalmazása előtt igazolt DB- és fotómentés és próbavisszaállítás kell. Az éles példány telepítése és az élő adatbázis átállítása önálló lépés.
