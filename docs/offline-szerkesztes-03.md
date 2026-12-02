# 03 – Offline szerkesztés és szinkron

## Használat

1. Nyisd meg a védett fejlesztői HTTPS-címet, telepítsd az Otthontár PWA-t, jelentkezz be, és várd meg az első offline leltár letöltését.
2. Repülőgép módban a **Tárgyak**, **Eladás**, **Költöztetés** és **Lomtár** nézetből dolgozhatsz. A **Mentés** a módosított adatlapot és az előkészített JPEG-eket együtt rögzíti. A helyi előnézet, a borító és a fotósorrend újranyitás után is elérhető. A **Beállítások** alatt helyszínt is felvehetsz és átnevezhetsz.
3. Visszakapcsolódáskor ellenőrizd a tárgyak, helyszínek és fotók számát, valamint a becsült adatforgalmat. A **Most nem** megőrzi a sort. Később a **Helyi mentések → Szinkronizálás** úton indítható. 100 MB feletti fotócsomagnál Wi-Fi szükséges. Ismeretlen hálózattípus esetén kapcsold ki a mobiladatot és erősítsd meg ezt az alkalmazásban.
4. Szinkronütközéskor nyisd meg a tárgyat, hasonlítsd össze a két változat mezőit és fotóit, majd mentsd és hagyd jóvá a választott eredményt. Helyváltoztatáskor a naptár jóváhagyása külön megjelenhet.
5. A **Helyi mentések** menüben exportáld a még függő sort. Ugyanazon fiókban a fájlt a **Helyi mentés visszaállítása** mezőn át importálhatod. A fájl a tárgyak adatait és a teljes feltöltendő fotókat tartalmazza. A böngésző tárhelyének ürítése az eszközön lévő másolatot törölheti, ezért a mentés megőrzéséhez a letöltött fájlra van szükség.

## Adatszerződés

- Az IndexedDB 2-es változata megőrzi a 02 leltárát, és fiókonkénti helyi sort ad hozzá. Az egy művelethez tartozó adatlap, eredeti JPEG-ek és előnézetek egy írási tranzakcióban kerülnek a sorba. Függő helyi írás esetén a lista és az adatlap a helyi változatot mutatja. A jóváhagyás a bemutatott műveletazonosítókra érvényes.
- A `POST /api/offline/v1/mutations/{operation}` JSON-kérésének és nyugtájának verziója `1`. A V10 MySQL-migráció tárolja a fiók és a műveletazonosító szerinti nyugtát, a kérés SHA-256 lenyomatát és a helyi fotóazonosítók szerveroldali párját. A tartalomtól eltérő ismétlés 409-et kap. Az üzleti írás, a nyugta és a V9 leltárnapló együtt véglegesül. Az elveszett HTTP-válasz után a megismételt kérés ugyanazt a nyugtát kapja.
- A fotók a meglévő fiókhoz kötött végponton, képenként kerülnek előfeltöltésre. Lejárt vagy megszakadt feltöltésnél az app megtartja a helyi állományokat. A visszaigazolt nyugta után a helyi sorból felszabadul az eredeti JPEG, a kis előnézet az új szerverazonosítóhoz kapcsolódik a következő leltárfrissítésig.
- A helyszín létrehozása helyi UUID-val történik. Átnevezéskor a korábban látott név szolgál az ütközés ellenőrzésére. A tárgyon meglévő egyedi művelet offline kijelölhető. A műveletkatalógus szerkesztése, a végleges tárgytörlés és az önálló naptártervek szerkesztése online érhető el.
- Az offline JavaScript-fájlok a `/leltar/assets/` alatt találhatók, amelyet az `/otthontar/` útvonalhoz tartozó Cloudflare Worker továbbít. A service worker a PWA indítófelületéhez az új útvonalakról tölti le a fájlokat.

## Eszközpróba

- iPhone-on és Androidon külön futtasd le a 10 tárgyas, 20 fotós repülőgép módú próbát. Válassz fotót a galériából, készíts képet kamerával, állíts borítót, rendezd át a képeket, majd zárd be és nyisd újra az appot. Ellenőrizd a kis előnézeteket és a fájlméreteket.
- Mobilnettel, Wi-Fi-vel és ismeretlen kapcsolattípussal próbáld ki az elutasítást, a jóváhagyást és a 100 MB feletti teljes csomagot. Szakíts meg egy előfeltöltést, próbálj ki egy 413-as választ és egy újraindítást. Szinkron után ugyanazok a tárgyak és fotók egyszer szerepeljenek a szerveren.
- Ugyanazt a tárgyat módosítsd asztali böngészőből és offline telefonról. Az összehasonlítás segítségével válassz mezőket mindkét változatból. Ellenőrizd a lomtárat, a visszaállítást, a költöztetést és az eladás nyomát az online naptárban.
- Exportáld a várakozó mentéseket, importáld őket üres helyi sorba, és próbálj egy másik fiókkal is importálni. A visszaállított sor a saját fiókban a régi műveletazonosítókkal és fotókkal jelenjen meg. Próbálkozz kis maradék tárhellyel és hibás vagy megszakadt exportfájllal is.
