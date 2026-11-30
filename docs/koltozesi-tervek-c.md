# C – Többtárgyas költözéstervezés

A **Tárgyak** lapon jelölj ki több tárgyat, majd nyisd meg a **Költözés tervezése** felületet. A kijelölés kereséskor megmarad. A felület külön csoportot ad minden kiindulási címhez. Csoportonként választható új terv vagy azonos című meglévő terv. A nyitott eladási terv mellett jelzés látszik.

Dátum nélkül piszkozat készül. A Naptár piszkozatrészéből és a **Költöztetés** lapról ugyanaz a terv nyitható meg. Adj meg dátumot, indítsd a tervet, majd hajtsd végre egyenként a tárgymozgatást. A dátumok mentése az ugyanazon tervben még mozgatandó tételek ütemezését adja. A tényleges költözések helye és dátuma külön naptári tény. A **Megtörtént** gomb a teljes terv lezárása után megőrzi ezt az előzményt. Lezárt tervhez illeszkedő tárgy adható, külön **Utólag hozzáadva** jelöléssel és külön végrehajtási gombbal.

Régi naptári költözés azonosítható, egységes kiindulási címnél vagy üres eseménynél egészíthető ki. A célhelyszínt ilyenkor külön kell megadni. Vegyes vagy ismeretlen korábbi kiindulásnál külön terv készíthető. A már beírt naptári helyszínt és tényeket a kiegészítés megőrzi.

## Írási útvonalak és offline előkészítés

| Kérés | Hatás és ismétlés |
|---|---|
| `POST /api/move-plans` | Dátumos terv vagy piszkozat. Egy kérés egy kiindulási cím, saját kliens-UUID, legfeljebb 100 tárgy. Megismételhető ugyanazzal a csoportazonosítóval. |
| `POST /api/move-plans/{id}/items` | Kapcsolatokat ad hozzá. Az új kapcsolatokhoz ellenőrzi a tervverziót és a tárgyak állapotát. A már létező kapcsolat megmarad. |
| `PUT /api/move-plans/{id}/schedule` | A hátralévő munkák dátumozása. A tervazonosító, a meglévő tárgykapcsolatok és a tényleges események megmaradnak. |
| `POST /api/move-plans/{id}/start` | A tervet egyszer indítja el. A tárgyhely változatlan az egyedi végrehajtásig. |
| `POST /api/move-plans/{id}/items/{item}/execute` | A közös B költöztetési művelet írja a tárgyhelyet és a tervhez kötött naptári tényt. Ellenőrzi a terv- és tárgyverziót. Megismételt végrehajtás a meglévő tényt olvassa vissza. |
| `POST /api/move-plans/{id}/finish` | Lezárja a tervet, ha az elvégzendő tárgyak elkészültek. A tényleges dátumokból áll elő a teljesítés időszaka. |

Az offline változásnaplóban a tervlétrehozás, ütemezés, indítás és lezárás naptári változás. A hozzáadás az esemény és a tárgy kapcsolatát változtatja meg. A végrehajtás a tárgyhelyet, tárgyverziót és a tényleges naptári tényt egy tranzakcióban módosítja. A meglévő leltári költöztetés és az automatikus tervhez kapcsolás ugyanezen a rögzítési határon halad át.

## MySQL a fejlesztői Compose-ban

Az új Compose-alapértelmezés `mysql:26.10.0.1`. Az új adatbázis és fotók külön, `_mysql26` végű köteteket kapnak. Meglévő Windows Docker-profilnál a szokásos indító a korábbi 9.7.4-es adatbázis- és fotóköteteket használja, amíg azok léteznek és nincsenek explicit környezeti felülírások. Kézzel indított régi Compose-profilhoz állítsd be együtt az `OTTHONTAR_MYSQL_VERSION=9.7.4`, `OTTHONTAR_DB_VOLUME=<régi projekt>_db` és `OTTHONTAR_PHOTO_VOLUME=<régi projekt>_photos` értékeket.

Az elszigetelt CI-próba egy tényleges alkalmazásfiókot, tárgyat, eredeti fotót és előnézetet állít vissza 9.7.4-ről 26.10.0.1-re. Ellenőrzi a kapcsolatokhoz tartozó táblaszámokat, a visszaállított belépést és a két JPEG SHA-256 lenyomatát. A személyes vagy éles adatok mozgatása külön, mentéssel és visszalépési ponttal végzendő.
