# 02 – Offline leltár és fotóelőnézetek

Az **Offline leltár** menüben az **Offline másolat frissítése** tölti le a tárgyakat, helyszíneket, nyilvántartott műveleteket, lomtárat és az összes kis képet. Az adatlap a teljes előnézet-galériával nyílik meg. A **Teljes kép** gomb egyetlen eredeti képet kér le az elérhető szervertől. Az offline nézetben a tárgyadatok olvashatók. A naptár és a költözési tervek online érhetők el.

Az első letöltés után a repülőgép módba váltott PWA a meglévő leltárútvonalról is megnyitja a helyi nézetet. A letöltés szüneteltethető. A képek és a már ellenőrzött adatlapok következő alkalommal felhasználhatók. Hiányos frissítésnél az utolsó teljes másolat használható. A **Teljes újraletöltés** hiányzó helyi bélyegképet is pótolhat. A tényleges tárhelykvótát a böngésző kezeli, és a helyi adatok törölhetők.

## Szerver és kliens közötti szerződés

Mindkét GET kérés a bejelentkezett fiók azonosítóját várja az `X-Otthontar-User` fejlécben. A válaszok `no-store` jelöléssel érkeznek. A formátum száma `1`. Az `items` a tárgyverziót, a teljes képlistát és sorrendjét, a borítót, az állapotot, a forrás- és célhelyszínt, a műveletet, az árakat és az eladási dátumot tartalmazza. A `places` és `actions` minden lapon azonos szervernézetből érkeznek.

| Kérés | Lapozás és érvényesség |
|---|---|
| `/api/offline/v1/snapshot` | Az első lap a `cursor` mezőben adja a teljes másolat vízjelét. Következő laphoz `at=cursor` és `after=next` kell. Az UUID-határ kizáró. A `total` a vízjelhez tartozó tételszám. |
| `/api/offline/v1/changes?after=<helyi cursor>` | A helyi cursor kizáró. Az első lap `cursor` értéke a célvízjel. Következő laphoz ugyanaz az `at=cursor` és az előző válasz `next` értéke szükséges az `after` mezőben. A `deleted` a már hiányzó tárgyak azonosítóit adja. |
| `limit` | Mindkét végponton 1–100, alapértelmezésben 50. `next: null` jelzi az utolsó lapot. |

Minden lap külön MySQL `REPEATABLE READ` tranzakció. Ha a vízjel megváltozik lapozás közben, a következő kérés 409-et kap. Ez megakadályozza eltérő szervernézetek összeillesztését. A kliens ilyenkor új teljes másolatot indít. A változásoknál a szerver a lap határain belül érintett tárgyakat a célvízjel szerinti állapotukkal adja vissza. A változásnapló utolsó 50 000 revíziója és az alsó határ cursorja marad meg. Lejárt vagy visszaállítás miatt eltérő cursor esetén a 410-es válasz teljes újraszinkront indít. A cursor a sorszámon kívül véletlen tokent is tartalmaz.

A V9 séma két InnoDB táblát ad hozzá. A normál írási belépők a következők:

- Helyszín létrehozása és átnevezése a `Ledger.place` útján, műveletbeállítás az `Actions.save` útján.
- Tárgy, fotólista és borító mentése a `Ledger.save` útján, beleértve az `ItemSaves` ismételhető mentéseit és az előfeltöltött fotók hozzárendelését. A még hozzárendelésre váró kép nem része a leltárnak.
- Eladás rögzítése a `Ledger.completeSale` útján. Lomtárba helyezés, visszaállítás és végleges törlés a `Ledger.transition` útján.
- Tényleges áthelyezés az `ItemMoves.complete` műveleten át, beleértve az adatlapot, a külön költöztetési nézetet és a 01I tervből indított végrehajtást. A naptárterv szerkesztése önállóan nem módosítja a 02-ben tárolt leltáradatokat.

A tranzakció a leltári írások kiürítése után zárolja a napló egyetlen sorrendjelző sorát. A napló és a vízjel ugyanabban az üzleti tranzakcióban véglegesül. A zárolási várakozás debug naplóban mérhető. A fájlok UUID-je feltöltéskor készül, és az eltárolt fotóhoz tartozó kis kép ugyanazon az azonosítón nem íródik felül. A kliens az engedélyezett méretű és párhuzamosságú letöltésből kapott JPEG-eket ellenőrzi és dekódolja, mielőtt a hozzájuk tartozó lapot helyben ellenőrzöttnek tekinti.

Az IndexedDB a következő lap és a vízjel állapotát is menti. A teljes új generáció vagy a változások várakozó tárolója csak az utolsó sikeres lap és kép után válik láthatóvá. Az alkalmazás ezután eltávolítja az aktív másolatban már nem hivatkozott kis képeket. A service worker kizárólag a nyilvános felületet és statikus fájlokat tárolja a Cache Storage-ban. A privát másolat egy eszközön, egy alkalmazásútvonalhoz és egy fiókhoz tartozik. Kijelentkezés és fiókváltás lezárja a helyi hozzáférést. Az explicit törlés a helyi leltárt és előnézeteket üríti.

## Kézi próba iPhone-on és Androidon

1. A védett dev HTTPS-címet nyisd meg iPhone Safariban és Android Chrome-ban, majd indítsd az alkalmazást a főképernyőről. A tesztadatokban legyen többképes tárgy, eladási állapot, eltérő helyszín és lomtári tárgy.
2. Indítsd az offline letöltést. Válts repülőgép módba letöltés közben, majd hozd vissza a kapcsolatot és folytasd. A kész jelzés után zárd be és nyisd meg újra a PWA-t repülőgép módban.
3. Ellenőrizd a tárgyakat, helyszíneket, lomtárat, borítót és minden kis képet. Online módban válassz ki egy eredeti képet. Figyeld meg, hogy ehhez az egy képhez indul kérés.
4. Másik kliensen helyezz át egy tárgyat, bővíts egy másikat fotóval, egy lomtári tételt pedig törölj végleg. A telefon frissítése után ellenőrizd mindhárom változást. Próbálj ki megszakadt frissítést és kijelentkezés utáni visszanyitást is.

## Éles átállás és visszalépés

A V9 additív migráció. Az éles telepítés előtt a 05-ös helyreállítási protokoll szerint ellenőrizd a DB és a fotók mentését, valamint egy elkülönített visszaállítást. A korábbi alkalmazásbináris nem ír a V9 naplójába. Ha a visszalépés után a régi bináris vagy külső adatimport írt a leltárba, a 02-es verzió újranyitása előtt, a leállított alkalmazás mellett érvénytelenítsd a korábbi offline cursorokat az alábbi tranzakcióval. Ettől új teljes másolat szükséges, a leltár üzleti tábláihoz a művelet nem nyúl.

```sql
START TRANSACTION;
UPDATE offline_revision SET revision = 0, token = UUID() WHERE singleton = 1;
DELETE FROM offline_change;
INSERT INTO offline_change (revision, token)
    SELECT revision, token FROM offline_revision WHERE singleton = 1;
COMMIT;
```
