# 02 – Automatikus offline leltár és előnézetek

Az Otthontár főképernyőről elindított iPhone-os és androidos PWA-ja a **Tárgyak** nézet mellett automatikusan előkészíti a helyi leltárt. A letöltés Wi-Fi-n és mobilneten is működik. Szerverkieséskor a Tárgyak, Eladás, Költöztetés és Lomtár nézet az utolsó ellenőrzött helyi másolatból böngészhető. A kereső, szűrők, tárgyadatlap és kis fotók ugyanazon a felületen jelennek meg. Az offline adatlap olvasható, a nyitott online szerkesztő kitöltött mezői átmeneti kapcsolatvesztéskor a lapon maradnak.

A fotók mellett az eredeti fájl mérete is látható offline. A galériában az előnézetre koppintva a kis kép kapcsolat nélkül is külön megnyitható. Online az **Eredeti megtekintése** egyetlen, átmeneti nagy képet nyit meg. A **Letöltés** az eredeti fájlt a készülék letöltései közé menti. A képadatok helyi másolatában a kis előnézet és az eredeti fájlméret marad. A naptár, a költözési tervek és a beállítási műveletek szerverkapcsolatot használnak. A tartós offline tárgy- és fotómentés a 03-as fázis része.

## Szerver és helyi tárolás

- A `/api/offline/v1/snapshot` és a `/api/offline/v1/changes` a bejelentkezett fiók azonosítóját várja az `X-Otthontar-User` fejlécben. A szerver a leltárpozícióhoz tartozó lapokat, helyszíneket, műveleteket és az esetleges törléseket adja vissza. A `next` a következő lap határa, `at` a rögzített célpozíció. Változó lapozási pozíciónál 409, lejárt vagy ismeretlen helyi pozíciónál 410 indít új teljes letöltést.
- A fotó `originalBytes` értéke a védett fotótár eredeti fájljának mérete. Az alkalmazás ezt olvasáskor állapítja meg a fájl megnyitása nélkül. Régi, hiányzó eredetinél a méret nem elérhető. Az eredeti fénykép megtekintése és letöltése `no-store` választ használ.
- A V9 InnoDB változásnapló az üzleti írással együtt véglegesül. Az offline olvasás ismételhető MySQL-nézetet használ, és a lapozás közben azonos leltárpozíciót követ. A leltári mentés, eladás, áthelyezés, lomtár, végleges törlés és a helyszín- vagy műveletváltozás szerepel a naplóban. A naptárterv önálló szerkesztése online marad.
- Az IndexedDB a fiókhoz tartozó adatokat, a kis fotókat és a félbeszakadt letöltés helyét tárolja. A teljes vagy inkrementális másolat csak az elvárt sorok és előnézetek ellenőrzése után válik olvashatóvá. Régi offline másolatnál az app automatikusan pótolja a fájlméretet, és újra felhasználja a már letöltött előnézeteket. Egy fiókhoz és alkalmazásútvonalhoz egyszerre egy frissítés tartozik.
- A Service Worker az általános leltárfelületet és a statikus fájlokat tárolja. A `/offline.html` ugyanazt a sablont adja privát adatok és munkamenet-token nélkül. A megszokott URL marad meg az offline navigációkor. A korábbi `/leltar/offline` cím a tárgylistára vezet. Kijelentkezés és fiókváltás zárolja a korábbi fiók helyi nézetét.

## Kézi próba iPhone-on és Androidon

1. Nyisd meg a **védett dev HTTPS-címet**, telepítsd az appot, és a főképernyőről jelentkezz be. Nyiss meg egy többképes tárgyat, és jegyezd fel a fájlméretet. A letöltéshez és az eredeti megnyitásához külön művelet áll rendelkezésre.
2. Próbáld ki egyszer Wi-Fi-n, egyszer mobilneten. Szakítsd meg az első letöltést repülőgép móddal, majd kapcsold vissza az internetet. Az app a részleges másolatból folytatja a letöltést.
3. Nyiss meg egy szűrt listát, majd kapcsold ki a hálózatot. A szűrés és a kis képek megmaradnak. Nyiss meg egy tárgyat, zárd be és nyisd újra az appot a tárgy címén. A képek mellett ellenőrizd az eredeti fájlméretet.
4. Másik kliensen változtass meg egy tárgyat és egy fotót, majd törölj végleg egy lomtári tételt. Visszakapcsolás után ellenőrizd a frissítést. Próbáld ki a kijelentkezést és a sima böngészőlapot is. A korábbi fiók offline nézete nem nyílik meg.

## Visszalépés régebbi szerverre

Ha az offline naplót még nem használó szerververzióval vagy külső adatimporttal történt írás, az egységes változásnapló használata előtt a leállított alkalmazás mellett érvénytelenítsd a régi offline leltárpozíciókat. A 05-ös dokumentáció szerint előbb igazold az adatbázis és a képek visszaállítását.

```sql
START TRANSACTION;
UPDATE offline_revision SET revision = 0, token = UUID() WHERE singleton = 1;
DELETE FROM offline_change;
INSERT INTO offline_change (revision, token)
    SELECT revision, token FROM offline_revision WHERE singleton = 1;
COMMIT;
```
