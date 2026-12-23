# Projektállapot – Otthontár

## OTH-AUTH-03 – Központi hitelesítés és offline migráció – 2026-12-23

- **Státusz** · Dev fejlesztés és automatizált ellenőrzés kész, éles átvétel nyitott.
- **Megvalósítás** · [Dev 638e16b](https://github.com/borosdavid/borosCode/commit/638e16bec2a2a07444eea1d18c910aa82214af9f), [CI 7/7](https://github.com/borosdavid/borosCode/actions/runs/51365911053). Azonos Otthontár UUID és Lakberendező-session, ellenőrzött, újraindítható titkosított offline másolás, kijelentkezési zárás, meglévő forrásmegőrzés.
- **Hátralévő** · Valós Keycloak-fiókkötés, fizikai eszközátvétel, Apollo DB/fotó/kulcsmentés és visszaállítás. A privát [tudástár](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/OTH-AUTH-03.md) és [kiadási jegyzőkönyv](https://github.com/borosdavid/borosCode/blob/638e16bec2a2a07444eea1d18c910aa82214af9f/docs/central-offline-migration.md) adja a részleteket.

## LAKB-06 – Lakberendező szerkesztőnézetek, 2026-12-10

- **Státusz** · Fejlesztés alatt. A megvalósítás és az elkülönített ellenőrzés elkészült.
- **Pontosítás** · A védett Ubuntu-átvételhez és a fizikai iPhone Safari ellenőrzéshez saját tesztkörnyezet szükséges.
- **Megvalósítás** · Otthontár `dev`, [`b573f88` commit](https://github.com/borosdavid/borosCode/commit/b573f889d757748356edc32627bc38f8d2975b07).
- **Ellenőrzés** · 2026-12-10. Sikeres 28 Java-egységteszt és 40 MySQL 8.4.8 integrációs teszt, a Chromium PWA csomag és a Spring Boot belépéses mentési próba. [Tudástár](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/lakberendezo/LAKB-06-ATADAS.md) · [GitHub CI](https://github.com/borosdavid/borosCode/actions/runs/48634557556)
- **Felhasználói teszt** · Nincs átadva.
- **Frissítve** · 2026-12-10


**Frissítve:** 2026-12-02. Ez a `main` ágon karbantartott állapotfelvétel, nem élő szervermonitor és nem a `main` kódjának funkciólistája.

## Otthontár – teszt-2026.12.02.1 és rendezett promptok – 2026-12-02

**Státusz: Tesztelhető elkülönített, asztali környezetben.** A meglévő fejlesztések a `teszt` ágra kerültek. Az annotált `teszt-2026.12.02.1` címke ezt a pontos commitot jelöli: [`e981354cd3f407ef667910963593a47e8c9c9d0b`](https://github.com/borosdavid/borosCode/commit/e981354cd3f407ef667910963593a47e8c9c9d0b). Az összevonás megtartotta a tesztág saját Ubuntu-frissítő választási lehetőségét. [Címke](https://github.com/borosdavid/borosCode/tree/teszt-2026.12.02.1) · [Átadási lap](https://github.com/borosdavid/borosCode/blob/teszt-2026.12.02.1/docs/tesztkiadasok/teszt-2026.12.02.1.md)

**Ellenőrzés.** A kiadási commit hét CI-feladata sikeres, köztük a három MySQL-integráció, a Chromium és Edge, a Windows PowerShell, az Ubuntu-mentés és az elkülönített DB- és fotó-visszaállítás. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46840654865)

**Hátralévő.** Az [OTH-TEST-17](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/OTH-TEST-17.md) vezeti a saját fiókos átvételt, az otthoni Ubuntu és mentés ellenőrzését, az élő MySQL-váltás előkészítését és a védett eszközpróbát.

## Otthontár 05 és 08 – Telepítés, helyreállítás és saját átvétel – 2026-12-02

**Státusz: Fejlesztés alatt.** A `dev` a két futó JAR és a forráscommit azonosítását, a MySQL/Flyway-adatok helyi lekérdezését, az opcionális saját fiókos funkciópróbát és a 01D mentés elkülönített visszaállítási próbáját tartalmazza. [Dev-commit](https://github.com/borosdavid/borosCode/commit/5cb881f4ec6a1cebd214bea381a2b75772449115) · [Üzemeltetési leírás](https://github.com/borosdavid/borosCode/blob/5cb881f4ec6a1cebd214bea381a2b75772449115/docs/ubuntu-telepites-helyreallitas-05.md)

**Ellenőrzés.** A 26 helyi Maven-teszt, az 5 új üzemeltetési próba és mind a 7 CI-feladat sikeres. A mesterséges 01D mentésből 15 másodperc alatt visszaállt az adatbázis és az alkalmazáson át ellenőrzött két JPEG. Egyeztek az SHA-256 lenyomatok. A korábbi Inventory JAR Flyway-módosítás nélkül futott a visszaállított sémán. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46832219830)

**Hátralévő.** Az otthoni Ubuntu futó verziójának és időzített mentésének ellenőrzése, a saját archívum DB- és fotó-visszaállítása, a tényleges korábbi JAR kompatibilitása és a Cloudflare-funkciópróba élő hozzáférést igényel. A korábbi nyitott eszközpróbák egy fiókkal, iPhone-on és asztali böngészőben folytatódnak a szerverfrissítések után. [08-as átvételi prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/OTH-TEST-17.md)

## Otthontár 06 – Eredeti tárgyfotók letöltése – 2026-12-01

**Státusz: Fejlesztés alatt.** A `dev` tárgyadatlapjáról az összes mentett eredeti kép külön fájlként tölthető le. A felület összesíti az ismert méreteket, sorszámozza az ütköző neveket és megőrzi a képenkénti letöltést. [Dev-commit](https://github.com/borosdavid/borosCode/commit/4ea5edc3c6b7dc09cac32b7683839c3b2ff47cec)

**Ellenőrzés.** A 25 helyi Maven-teszt, a Chromium- és Edge-PWA-futás és mindhárom MySQL-verzió integrációs tesztje sikeres. A böngészős próba három letöltött eredeti SHA-256 összegét, az ékezetes és ütköző fájlneveket, a képenkénti letöltést, a piszkozat megőrzését és az offline jelzést ellenőrizte. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46649310503)

**Hátralévő.** A valódi iPhone-os és androidos böngésző- és PWA-próbát, valamint a 04-es átvételi ellenőrzéseket a felhasználó kérésére a tervezett szerverfrissítések után folytatjuk. [Próbamenet](https://github.com/borosdavid/borosCode/blob/4ea5edc3c6b7dc09cac32b7683839c3b2ff47cec/docs/fotoletoltes-06.md)

## Otthontár 03 – Offline szerkesztés és jóváhagyott szinkron – 2026-12-01

**Státusz: Fejlesztés alatt.** A telepített PWA-ban tárgyat és helyszínt lehet létrehozni és szerkeszteni. A helyi sor megőrzi a lomtárműveletet, a költöztetést, az eladás adatait, az eredeti JPEG-eket és az előnézeteket. A felhasználó a becsült adatmennyiség kijelzése után hagyja jóvá a feltöltést. Van Wi-Fi-feltétel, ütközésfeloldás és visszaimportálható mentés. [Dev-commit](https://github.com/borosdavid/borosCode/commit/a682cf162e51761fb204607e98ad8128d4edc4fb)

**Ellenőrzés.** A 25 helyi Maven-teszt, a Chromium- és Edge-PWA-próba és a MySQL 8.4.8, 9.7.4, valamint 26.10.0.1 integrációs tesztjei sikeresek. A próbák lefedték a 10 tárgy és 20 fotó helyi mentését, az exportot és importot, a megszakadt nyugtát, a konfliktust, illetve a 105 MB-os csomag Wi-Fi-feltételét és 413-as hibáját. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46643829055)

**Kézi próba.** A valódi iPhone-os és androidos kamera-, háttértár- és hálózati próba a védett dev HTTPS-példányon nyitott. A 03 a fejlesztői ágon érhető el. Az eszközpróbákhoz a kód melletti útmutató használható. [Próbamenet](https://github.com/borosdavid/borosCode/blob/a682cf162e51761fb204607e98ad8128d4edc4fb/docs/offline-szerkesztes-03.md)

## Otthontár 02 – Automatikus offline előnézetek a leltárban – 2026-12-01

**Státusz: Fejlesztés alatt.** A módosított 02 megvalósítása elkészült a [`dev` ágon](https://github.com/borosdavid/borosCode/commit/e60f652a739cc29aea7eb8a213e7d4b22db10aa5). A telepített iPhone-os és androidos PWA a megszokott leltárban bármely működő internetkapcsolaton automatikusan tölti és tárolja a kis előnézeteket. Offline ugyanaz a lista, kereső, szűrők, adatlap és galéria használható. Az adatlap az eredeti fájlméretet offline is megmutatja, az eredeti kép online külön megnyitható vagy letölthető. A külön offline menü megszűnt. A 02-ben offline a leltár olvasható. [02-es prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-OFFLINE-11.md)

**Automatikus ellenőrzés.** A helyi Maven-tesztek, valamint a GitHub Chromium- és Edge-próbája sikeres. A böngészőteszt az automatikus frissítést, a megszakítás utáni folytatást, a képek kezelését és az offline keresést 5000 tételig ellenőrizte. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46615475111)

**Kézi próba.** A telepített PWA kipróbálása valódi iPhone-on és Androidon a védett dev HTTPS-példányon nyitott. A 03 offline tárgy- és fotómentése, illetve a feltöltés előtti méretkijelzés és jóváhagyás a következő fázis. [Kézi próbamenet](https://github.com/borosdavid/borosCode/blob/e60f652a739cc29aea7eb8a213e7d4b22db10aa5/docs/offline-leltar-02.md) · [03-as prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-OFFLINE-12.md)

## Otthontár 02 – Offline leltár és előnézetek – 2026-11-30

**Státusz: Fejlesztés alatt.** A kód és az automatikus ellenőrzés kész a `dev` ágon. [Prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-OFFLINE-11.md)

A [`dev` `720ee07`](https://github.com/borosdavid/borosCode/commit/720ee0797e5dbe81ece829b326c9ead90237e309) commitban az Otthontár a leltár összes adatát és minden kis fotóját letölti az eszközre. A V9 két táblában tárolja a változásnaplót és a leltárpozíciót. A változás és a napló együtt véglegesül, a megszakadt letöltés folytatható, a korábbi teljes másolat közben használható. Az eredeti képet az adott fotó megnyitása kéri le. A 02 hatóköre az offline leltár olvasása, a naptár saját offline használata külön döntés.

**Automatikus ellenőrzés:** a GitHub-futás mind a hét ellenőrzése sikeres. A MySQL 8.4.8, 9.7.4 és 26.10.0.1 alatt az eltérő commit-sorrendet, visszagörgetést, végleges törlést, lapozást és a teljes képlistát is ellenőriztük. A Chromium és Edge böngészőpróba 100, 1000 és 5000 tételt importált és keresett. [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46511141221)

**Kézi próba:** valódi iPhone Safari és Android Chrome a védett dev HTTPS-példányon, repülőgép módban. A 01I kézi próbája és az éles telepítés külön követhető. A 03 a kézi próba után az offline szerkesztésre és szinkronra épít tovább. [Próbamenet és adatszerződés](https://github.com/borosdavid/borosCode/blob/720ee0797e5dbe81ece829b326c9ead90237e309/docs/offline-leltar-02.md)

## Otthontár tesztági átadás – naptár és nagy fotófeltöltés – 2026-11-30

A felhasználó kérésére a korábbi dev `0d8e9fe` állapotot a `teszt` ágra emeltük. Az összevonás megőrizte a tesztág saját README- és Ubuntu-indító módosítását. A [tesztcommit](https://github.com/borosdavid/borosCode/commit/37e45ee8ae94c7af6ab02dcdb02ecacebe1ed5aa) mind a 6 [GitHub-ellenőrzése](https://github.com/borosdavid/borosCode/actions/runs/46431723598) sikeres. A kézi próba külön tesztadatokon esedékes. Az alkalmazás éles Ubuntu-frissítése nem része az ágátemelésnek. Az annotált címke létrehozását a közvetlen Git-írási hozzáférés hiánya akadályozta. [Tesztági útmutató](https://github.com/borosdavid/borosCode/blob/37e45ee8ae94c7af6ab02dcdb02ecacebe1ed5aa/docs/tesztkiadasok/2026-11-30-naptar-fotofeltoltes.md)

## Otthontár 01I – többtárgyas költözési tervek – 2026-11-30

A leltári többtárgyas kijelölésből kiindulási cím szerint külön, dátum nélkül is menthető költözési tervek készülnek. Ugyanahhoz a tervhez a Naptár és a Költöztetés felől is el lehet jutni. A tárgy helyét az indítás utáni egyedi végrehajtás a naptári ténnyel egy tranzakcióban módosítja. A hátralévő tárgyak ugyanazon tervben ütemezhetők át. Nyitott és lezárt terv bővíthető. A nyitott eladási terv tájékoztató jelzés, az eladási adatok megmaradnak. A V8 migráció a terv útvonalát, az indítást és az utólagos hozzárendelést külön rögzíti. A [dev 587de35](https://github.com/borosdavid/borosCode/commit/587de35c6e0fa55787e42a57a0ccb391e4392e88) ellenőrzése MySQL 8.4.8, 9.7.4 és 26.10.0.1 alatt, Chromiumban és Edge-ben sikeres. A védett dev-példányon végzett kézi iPhone és Android próba hátravan. [Útmutató és offline írási útvonalak](https://github.com/borosdavid/borosCode/blob/587de35c6e0fa55787e42a57a0ccb391e4392e88/docs/koltozesi-tervek-c.md) · [CI](https://github.com/borosdavid/borosCode/actions/runs/46437764433)

Az [elszigetelt CI-migráció](https://github.com/borosdavid/borosCode/actions/runs/46435940991) 9.7.4-ről 26.10.0.1-re működött fiókkal, tárggyal, eredeti képpel és előnézettel. A visszaállított alkalmazás mindkét kép SHA-256 lenyomatát igazolta. Új dev Compose-példányokhoz 26.10.0.1 és külön adatbázis-/fotókötet az alapértelmezés. A meglévő Windows Docker-profil indítója a korábbi köteteket a 9.7.4-gyel tudja megtartani. A meglévő adatok és az éles Ubuntu átállása külön üzemeltetési lépés.

## Otthontár 01H – közös költöztetési művelet – 2026-11-30

A két meglévő költöztetés a közös `ItemMoves` műveletet hívja. A már verziófeltételes helyváltoztatás után a naptár egy szűk adatszerződésen kapja meg a tényt, és ugyanabban a tranzakcióban rögzíti. Az eltérő verzió vagy párhuzamos kérés nem hoz létre még egy tényt. Megmaradt a meglévő HTTP-szerződés, helyváltoztatási jóváhagyás, eladási működés és Flyway-séma. Kód a [dev `6a41049`](https://github.com/borosdavid/borosCode/commit/6a410491dc03ba867e0a57e6b7be2d8b7c6f5847) commiton. [Teszt a refaktor előtt](https://github.com/borosdavid/borosCode/actions/runs/46432252901) · [Teszt a refaktor után](https://github.com/borosdavid/borosCode/actions/runs/46432512280). Mindkét futás mind a 7 ellenőrzése sikeres, MySQL 8.4.8, 9.7.4 és 26.10.0.1 alatt, Chromiumban és Edge-ben is. A 01I felületi fejlesztés és a MySQL Compose-/Ubuntu-váltása külön fázis.

## BorosCode teljes projekt verzióleltár és frissítés – 2026-11-30

Az Otthontár, a website és az üzemeltetés kiinduló verziói és frissítési jelöltjei rögzítve. A 05 és a 01H mellett indulhat az eszközök és a CI ellenőrzése. A 01H után a Spring Boot, MySQL, Connector/J és Flyway célkombinációja készül a következő sémához. A website külön preview-n, az Ubuntu és hozzáférési eszközök külön ütemben frissíthetők. A tervben rögzített célok telepítése tervezett, a gépek aktuális verzióiról külön leltár kell. [Verziófrissítési menetrend](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/VERZIOFRISSITES.md)

## Otthontár MySQL-frissítés – 2026-11-30

A cél a MySQL Community Server **26.10.0.1 Innovation**. A `dev` Compose jelenleg 9.7.4-et használ, a CI 8.4.8 és 9.7.4 alatt fut. A célverzió CI-kompatibilitási próbája a 05 és a 01H mellett előkészíthető. A 01H után az izolált migráció és a dev Compose-átállás következik a 01I sémájának véglegesítése előtt. Az élő Ubuntu verziója és a migráció útvonala előzetes ellenőrzést igényel. A fejlesztési és üzemeltetési végrehajtás státusza tervezett. [Feladat és ütemezés](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-DB-15.md)

## Otthontár architektúrafeladatok és promptok – 2026-11-30

A tanulmány ütemezése végrehajtható promptokhoz kapcsolódik. Párhuzamosan előkészíthető a telepítési és restore-ellenőrzés, valamint a közös költöztetési művelet. A többtárgyas költözés a közös műveletre épül, majd az offline olvasás, írás és eszközátadás következik. A teljesítménymunka mérési alaphoz kötött. A fejlesztési célág `dev`, a jelenlegi felhasználói próba ezen a verzión történik. A promptok státusza tervezett. Első kódlépés a 01H fázis. Az Ubuntu helyreállítás és a valódi eszközpróbák végrehajtása függőben van. [Ütemezett promptok a tudástárban](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/README.md#fejlesztési-sorrend)

## Otthontár architektúrafelmérés – 2026-11-30

Elkészült az Otthontár teljes technológiai és architektúrafelmérése, a nyilvános weboldal és a tudástár kapcsolódó részeivel. A kiindulópont a [dev kód](https://github.com/borosdavid/borosCode/commit/0d8e9feb25e9d06113e383f552ea601975c05104). Helyben 23 Java-egységteszt és 30 MySQL 9.7.4 integrációs teszt, 8 website Worker-teszt és az Ubuntu backup fixture sikeres. A kapcsolódó dev GitHub-futás mind a 6 ellenőrzése sikeres. Az üzemelő Ubuntu, a Cloudflare és a valódi telefonok közvetlen ellenőrzése hátravan. A következő javasolt kódlépés a két jelenlegi tényleges költöztetési út közös műveletének leválasztása. A későbbi refaktort a felmérés javaslatként rögzíti. [Tanulmány](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/ARCHITEKTURA-TANULMANY-2026-11-30.md)

## Otthontár többtárgyas költözéstervezés – 2026-11-30

Dávid megerősítette a többtárgyas leltári költözés szabályait. A külön kiindulási címek külön költözések, a dátum nélküli piszkozat a két nézetből érhető el, a végrehajtás külön indul, a hátralévő tárgyak a terven belül ütemezhetők át, és lezárt tervhez is hozzáadható tétel. Az eladási terv tárgyankénti figyelmeztetés, azonos költöztetési folyamattal. Elkészült a feladatprompt, a megvalósítás tervezett. [Feladatprompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-CAL-10.md)

## Otthontár naptár 500-as hiba – 2026-11-30

Dávid 500-as hibát jelzett a naptárban. A korábbi lekérdezés hibáját izolált MySQL 9.7.4-en reprodukáltuk. A MySQL 9.6-tól az MD5 SQL-függvény külön komponenshez került. A javítás az eladások stabil azonosítóit a meglévő Java-kóddal számítja, az adatbázis-séma és a már kiosztott azonosítók változatlanok. A helyi Maven-futtatás 23 egységtesztet és 30 MySQL 9.7.4 integrációs tesztet teljesített. A GitHubon a MySQL 8.4.8 és 9.7.4 Java/MySQL integrációs lépései, valamint a Chromium- és Edge-próbák sikeresek. A javított verzió Ubuntu-telepítése és a felhasználói visszaellenőrzés hátravan. [Dev-javítás](https://github.com/borosdavid/borosCode/commit/0d8e9feb25e9d06113e383f552ea601975c05104) · [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46373156379) · [MySQL 9.6 kiadási jegyzetek](https://dev.mysql.com/doc/relnotes/mysql/9.7/en/news-9-6-0.html)

## Otthontár tárgyfotók letöltése – 2026-11-30

A felhasználó kérésére elkészült a külön feladatprompt egy tárgy összes mentett eredeti képének letöltésére. A felhasználó pontosítása szerint a képek külön, változatlan eredeti fájlokként tölthetők le. A gomb ahol lehet, egy művelettel indítja az összes letöltést. Böngészőkorlát esetén képenkénti letöltés érhető el. A kiinduló egyedi képletöltést a [`dev` ágon](https://github.com/borosdavid/borosCode/commit/17099c03fdccc844f4f721bb61163f711fabfc6b) ellenőriztük. A funkció státusza Tervezett. A kódmódosítás és a mobilos eszközpróba a prompt végrehajtásakor következik. [Feladatprompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-IMAGE-13.md)

## Otthontár saját dev-próba és Android PWA – 2026-11-30

A felhasználó az aktuális naptár- és fotófeltöltési változatot közvetlenül a [`dev` ágról](https://github.com/borosdavid/borosCode/commit/17099c03fdccc844f4f721bb61163f711fabfc6b) próbálja ki. Ehhez most külön `teszt` kiadás nem készül; a kézi elfogadás eredménye még nyitott.

Dávid jóváhagyta a közös PWA-t Androidra. A jelenlegi online alkalmazás rövid Android Chrome-próbát kap, a 02–03 offline fejlesztése közös iPhone-on és Androidon. A teljes Android-eszközátadás a 04-es iPhone-átadás után következik. A valódi készülékes Android-próba és az offline fejlesztés hátravan. [Android-roadmap](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/ANDROID.md).

## Otthontár nagy fotófeltöltés – 2026-11-28

Az új korlát képenként 40 MiB, tárgymentésenként alapból 400 MiB új JPEG. A 100 MB-os határ az adott mentésben továbbítandó fájlok összegére vonatkozik. Ismert mobilkapcsolaton a kliens blokkol. Ismeretlen kapcsolattípusnál a felhasználó a mobiladat kikapcsolása után kézzel erősíti meg a Wi-Fi használatát. A nagy csomag képenkénti, újrapróbálható előfeltöltéssel működik. Az adatlap, a képsorrend és a borító együtt rögzül. A V7 Flyway-migráció fiókhoz köti az előfeltöltött fotókat. [Kód a `dev` ágon](https://github.com/borosdavid/borosCode/commit/17099c03fdccc844f4f721bb61163f711fabfc6b) · [API és üzembe helyezés](https://github.com/borosdavid/borosCode/blob/17099c03fdccc844f4f721bb61163f711fabfc6b/README.md#fényképfeltöltés)

Sikeres 23 Java-egységteszt és 29 MySQL 8.4.8 integrációs teszt. A MySQL-próba 105 000 000 bájtnyi új képet mentett, és ellenőrizte az egyszeri hozzárendelést, a visszagörgetést és a lejárati törlést. A csomagolt alkalmazás belépési és fotópróbája sikeres. Chromiumban a gyökéren és az `/otthontar` alatt ellenőriztük a mobilhálózatos tiltást, a kapcsolatváltást és a kézi jóváhagyást. A valódi iPhone-os és a Cloudflare-en át végzett próba a dev-verzió HTTPS-es elérésén esedékes.

## Otthontár 01G fejlesztése – 2026-11-28

A dátumozott leltári eladások, a végrehajtott költöztetések, az automatikus és kézi tervkapcsolás, valamint a jóváhagyott helyváltoztatás elérhető a [`dev` ágon](https://github.com/borosdavid/borosCode/commit/5822b97b761b110ceb1bbb471ce5e26e04c8066c). A csoport a **Megtörtént** művelettel zárható le. 23 Java-egységteszt, 27 MySQL 8.4.8 integrációs teszt, a Chromium-regresszió asztali és mobil nézetben a gyökérúton és az `/otthontar` alatt, valamint a csomagolt alkalmazás HTTP-próbája sikeres. A V6 új adatait külön MySQL-sémába visszaállítottuk, és összehasonlítottuk az eredeti leltári és naptári adatokkal. [Kézi próba és a 02-es fázis adatszerződése](https://github.com/borosdavid/borosCode/blob/5822b97b761b110ceb1bbb471ce5e26e04c8066c/docs/naptar-01g.md).

Dávid a naptárat és a nagy fotófeltöltést közvetlenül a `dev` ágon próbálja ki. A külön címkézett tesztkiadást most elhalasztotta. A kézi próba eredménye még nincs rögzítve. Az Ubuntu időzített mentését és fotó-visszaállítását éles sémaváltás előtt igazolni kell.

## 01F naptárfelület fejlesztése – 2026-11-27

Elkészült a havi naptár, az időrendi lista és a többtárgyas eseményszerkesztő. Az esemény tárgyadatlapról is indítható. A mentési hibák és az ütközések megőrzik a kitöltött űrlapot. Második nyitott eladási tervnél a meglévő terv linkje látszik. Kód a `dev` ágon ([`a6de08e`](https://github.com/borosdavid/borosCode/commit/a6de08e97ca75c13880deb5aee081404021b44a0)). Chromiumban sikeres a mobil- és asztali naptárteszt a gyökérútvonalon és `/otthontar` alatt, valamint a leltár/PWA regressziós csomag. 23 Java-egységteszt és 23 MySQL 8.4.8 integrációs teszt sikeres. A csomagolt alkalmazás `/otthontar` előtaggal is kiszolgálja a verziózott naptárfájlokat. A leltárműveletek párosítását a fenti 01G állapot követi. Az éles frissítés és a valódi iPhone Safari-próba hátravan. [Kézi próba asztalon és iPhone-on](https://github.com/borosdavid/borosCode/blob/a6de08e97ca75c13880deb5aee081404021b44a0/docs/naptar-01f.md)

## 01E naptár adatmodell és API – 2026-11-27

Elkészült a V5 Flyway-migráció, a hitelesített `/api/calendar`, a napokra szűrhető tervezett és tényleges időszak, valamint a tárgyankénti kiindulási hely. A mentés verziófeltételes. Az átfedő tervek figyelmeztetést adnak, tárgyanként egyszerre egy eladási terv lehet nyitva. Forrás a `dev` ágon [`5a03348`](https://github.com/borosdavid/borosCode/commit/5a0334872ebad9b36a4e2bf3c3c48efdab1c1ab6). 23 Java-egységteszt és 23 valódi MySQL 8.4.8 integrációs teszt sikeres, közülük 7 naptári teszt. A V5 migrációt meglévő V4-es sémán adatokkal, valamint üres sémán is ellenőriztük. Az első fiók, a HTTP-fotófeltöltés és az újraindítási próba az `/otthontar` előtaggal sikeres. A Chromium PWA-regresszió sikeres a gyökéren és az `/otthontar` alatt. A 01F erre az API-ra épül. A leltárműveletek kapcsolása és a teljes felhasználói átadás a 01G része. [API-szerződés](https://github.com/borosdavid/borosCode/blob/5a0334872ebad9b36a4e2bf3c3c48efdab1c1ab6/docs/naptar-api-01e.md)

## 01D-ig ellenőrzött ágfrissítés – 2026-11-27

A 00A és 01–01D fejlesztései, a 01C két korábbi javítása és a tárgyadatlap új képigazítása a `teszt` ([`051fc7f`](https://github.com/borosdavid/borosCode/commit/051fc7fd1146e6cbddc5a6fe5bb257ee8301b9e5)) és a `main` ([`6964fb8`](https://github.com/borosdavid/borosCode/commit/6964fb82a4eeead95fba38e0b29e55be5cf89b40)) ágon van. Új képjavítás a `dev` ágon ([`760bd81`](https://github.com/borosdavid/borosCode/commit/760bd81b95568867ade5862662910e7f2bd93991)): a mentett és feltöltésre kiválasztott képek középre igazítva, teljes egészében a keretbe férnek. A PWA gyorsítótára v10.

A Chromium PWA-teszt sikeres a gyökéren és az `/otthontar` útvonalon. Sikeres a Maven build, 23 Java-egységteszt, 16 MySQL 8.4.8 integrációs teszt, az első fiók és fotófeltöltés csomagolt JAR-próbája, 77 PowerShell-ellenőrzés Linuxon és az Ubuntu mentési fixture. [Tesztpróba](https://github.com/borosdavid/borosCode/blob/051fc7fd1146e6cbddc5a6fe5bb257ee8301b9e5/docs/tesztkiadasok/teszt-2026.11.27.1.md)

Éles szervertelepítés, valódi iPhone Safari-próba, élő Windows/Tailscale próba, illetve az Ubuntu automatikus mentése és fotó-visszaállítása továbbra is igazolásra vár. A `teszt-2026.11.27.1` annotált címke helyben létrejött, távoli közzétételéhez a GitHub-csatlakozó nem kínál tagműveletet és a Git kliensnek nincs hitelesítése.

## PWA telepítési útmutató – 2026-11-27

A „Telepítés iPhone-ra” blokk csak az iPhone Safari böngészőlapján jelenik meg. A főképernyőről önálló módban indított appban, asztali böngészőben és más iPhone-böngészőben rejtve marad. Megvalósítás a `dev` ágon ([`1db81eb`](https://github.com/borosdavid/borosCode/commit/1db81ebb57e8f9d3076586e630dbb3c713aa50a3)). A Chromium PWA-teszt sikeres a gyökér és az `/otthontar` útvonalon, iPhone Safari, önálló mód, iPhone Chrome és asztali Safari szimulált profiljaival. A PWA gyorsítótár v9-re lépett. Az éles telepítés és a valódi iPhone-próba hátravan.

## 01C borítóképek – 2026-11-27

A javítás a `dev` ágon van ([`ddba180`](https://github.com/borosdavid/borosCode/commit/ddba180dde71bcabb2ad5badbec111597aaad814)). A tárgykártyák borítóképe a Fotónézetben és a Listában középre igazítva, az eredeti képarányt megtartva, teljes egészében kitölti a rendelkezésre álló helyet az egyik tengely mentén. A keret szabadon maradó része szimmetrikus. A PWA gyorsítótár v8-ra lépett. A Chromium PWA-teszt 390 és 1440 px szélességen, álló és fekvő képekkel, a gyökér és az `/otthontar` útvonalon sikeres. Az Ubuntu-telepítés és a valódi iPhone Safari-próba hátravan.

## 01D napi Ubuntu-mentés – 2026-11-24

**Állapot: Fejlesztés alatt, az Ubuntu-mentés aktiválva.** A helyi előellenőrzés, az első éles titkosított archívum visszafejtése és SHA-256 ellenőrzése, valamint az elkülönített, hálózat nélküli MySQL-visszaállítás sikeres. Mind a 8 tábla és a táblánkénti rekordszám egyezett. A fotómappa üres volt. A napi systemd timer aktív, a linger engedélyezve van. Az első automatikus futás ellenőrzése és a valódi fotófájl visszaállítási próbája hátravan. [Üzembe helyezési napló](https://github.com/borosdavid/borosCode/blob/694a1701787b11188b38a4e298b2d6eccc8d19ed/docs/KNOWHOW-ubuntu-napi-mentes.md).

A napi mentés egy archívumfájlt készít futásonként, a fotók és DB konzisztenciája miatt az Inventory szolgáltatást a pillanatkép elkészültéig leállítja. A csak ugyanazon szerveren tartott mentés nem véd gépvesztés ellen; külső titkosított másodpéldány külön további feladat.

## Most hol tartunk?

A leltár, a naptár, a többtárgyas költözés, az offline leltár és szinkron, az eredetik letöltése és a mentés-helyreállítás eszközei a kiadási forrás részei. A pontos kódbizonyíték és az egyes területek státusza a [promptindexben](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/README.md) található. A fenti dátumozott szakaszok korábbi állapotfelvételeket őriznek.

## Következő teendő és akadályok

A [közös verziófrissítési prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/VERZIOFRISSITES.md#menetrend) szerint először a futó verzió és a belépő JavaScript-hivatkozásának 404-es hibája ellenőrizendő. Ezután a build, a backend és a portál frissítése elkülönített környezetben próbálható. Az [OTH-TEST-17](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/OTH-TEST-17.md) szerveres előellenőrzése és visszaállítási próbája megelőzi az élő váltásokat. Az iPhone-os és asztali saját fiókos átvétel a kijelölt, ellenőrzött kiadáson következik. Az Android- és Windows-átvétel az adott eszköz használatához igazodik.

## Ellenőrzött források és korlátok

A dokumentációs feladat kezdetén az alábbi távoli állapotokat olvastuk. Ezek rögzített ellenőrzési pontok; az utána készült munkarendi commitok miatt a branch feje továbbmozdulhat.

| Forrás | Rögzített állapot | Mit bizonyít? |
|---|---|---|
| dev | [`6824ba30bcaa634cc8d96bef134d32774c4f5e75`](https://github.com/borosdavid/borosCode/commit/6824ba30bcaa634cc8d96bef134d32774c4f5e75) | A helyi PWA-kód és riport jelen van |
| main (történeti pillanatkép) | [`040dad1f0f1f24ab33d824257e8b3e9a03a3f8b7`](https://github.com/borosdavid/borosCode/commit/040dad1f0f1f24ab33d824257e8b3e9a03a3f8b7) | Az átállás előtti tervek és munkarend; az aktuális prompt/roadmap már a privát tudástárban van |
| teszt | [`75ab347af6813290047232d45454190c43992655`](https://github.com/borosdavid/borosCode/commit/75ab347af6813290047232d45454190c43992655) | Alapállapot; önmagában nem tesztkiadás |
| dev – JPA összeillesztés | [`dae1224627a983217296ffe2dd47a339caacdb59`](https://github.com/borosdavid/borosCode/commit/dae1224627a983217296ffe2dd47a339caacdb59) | A korábbi PWA és a JPA együtt; a Windowsos újrafuttatás bizonyítékai és nyitott PWA-próba a kód melletti riportban |

- [PWA-riport](https://github.com/borosdavid/borosCode/blob/6824ba30bcaa634cc8d96bef134d32774c4f5e75/docs/pwa-01.md): korábbi, 2026-11-17-i 10 sikeres Java-teszt és 3 sikeres böngészős tesztcsoport. Ebben a dokumentációs feladatban ezeket nem futtattuk újra.
- A korábbi [Ledger](https://github.com/borosdavid/borosCode/blob/6824ba30bcaa634cc8d96bef134d32774c4f5e75/inventory/src/main/java/hu/boros/inventory/Ledger.java) és [inventory/pom.xml](https://github.com/borosdavid/borosCode/blob/6824ba30bcaa634cc8d96bef134d32774c4f5e75/inventory/pom.xml) még JdbcTemplate-et használt. Ezt a történeti állapotot a fenti JPA-commit felváltja; [architektúra és önálló fázisriport](https://github.com/borosdavid/borosCode/blob/dae1224627a983217296ffe2dd47a339caacdb59/docs/jpa-atallas.md).
- A korábbi PWA-riport proxyforgalomra 403-at jelzett. A 01A ezt explicit natív HTTPS-origin és belépési védelemmel bővítette; a 01B a Windows/Tailscale beállítót adja hozzá. A valódi eszközös proxypróba még szükséges.
- A Windows teljes acceptance és a natív, izolált MySQL-integráció most újra lefutott: [dev integrációs riport](https://github.com/borosdavid/borosCode/blob/dae1224627a983217296ffe2dd47a339caacdb59/docs/jpa-dev-integracio.md). A külön PWA offline próba nem sikeres; Docker-futtatás, valódi iPhone-próba és Debian-szerverkapcsolat továbbra sem igazolt.

## Hol mit keresünk?

| Tartalom | Hiteles forrás |
|---|---|
| Promptok, roadmapek, közös tervezés | privát `borosCode-knowledge/main/projects/otthontar/` |
| Projektspecifikus státuszok, tesztbizonyítékok és projektirányítás | `borosCode/main/projekt/` |
| Folyamatban lévő kód és hozzá illő műszaki riport | dev |
| Átadott tesztkiadás és pontos tesztútmutató | teszt; a későbbi kiadás címkéje rögzíti az állapotot |
| Munkarend | AGENTS.md és docs/branch-workflow.md minden használt ágon |

## Karbantartás

Feladatkezdéskor és érdemi állapotváltozáskor az adatlapok után ezt az oldalt is frissítsd: dátum, következő feladat, akadályok, commitok és átadott verzió. Távoli hozzáférés nélkül ne állíts élő szerverállapotot vagy nem pusholt asztali eredményt.

Kapcsolódás: [státuszszabályok](STATUSZOK.md). Az oldal frissítése a fejlesztő feladata; nincs automatikus időzített háttérfigyelés.

Tesztkiadások: [verziózás és átadási eljárás](TESZTVERZIOK.md), [átadási sablon](sablonok/TESZTATADAS.md). 2026-11-17-én nem volt Git-tag vagy GitHub Release; új alkalmazás-tesztkiadást a mostani dokumentációs feladat nem hozott létre.

Döntések és nyitott javaslatok: [döntési napló](DONTESI-NAPLO.md). A D-006 gépszerepekre és alapösszeállításra vonatkozó részét D-007 feloldotta. A hardver, jogosultságok, mentés és tényleges vezérlési kapcsolat részletei továbbra is tisztázandók.

A jogosultsági és vezérlési pontosítások: [D-008/D-009 a naplóban](DONTESI-NAPLO.md), [távoli hozzáférési terv](SZERVER-TAVOLI-HOZZAFERES.md). A külön privát vezérlőrepó még nincs igazoltan létrehozva/csatlakoztatva; a 01B Windows-ügynök kódja dev-be került, de helyi telepítése/élő próbája hátravan. Az alkalmazásfiók nem szerveradminisztrációs fiók.

## Legutóbbi fejlesztés – 01A, 2026-11-17

A JPA/PWA `dae1224` kódjára épített fiókfejlesztés: [815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c](https://github.com/borosdavid/borosCode/commit/815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c). Felhasználónév/jelszó, egyenlő közös alkalmazásjog, BCrypt-hash, session/CSRF, fiókletiltás és jelszócsere utáni online session-visszavonás, újrabelépéskor megőrzött nyitott piszkozat/fotó, fiókváltás ellen védett írás. Első fiókot helyben kell létrehozni; nincs alapjelszó.

Maven verify és 18 Java-teszt sikeres; a PWA fixture 4 csoportja Headless Chromium 131 alatt sikeres. A korábban jelzett Windows/Edge offline hibát ez nem zárja le. A módosított MySQL/Windows harness lefordult, de a valódi MySQL V3-migráció/karbantartás, Windows helper és acceptance, Docker, Tailscale/HTTPS és iPhone még nem volt ellenőrizhető. A natív explicit HTTPS-proxykonfiguráció tesztelve van szimulált kérésekkel; a Docker távoli proxy-topológiája külön szervertelepítési feladat.

Részletes, kódhoz kötött riport és fióklétrehozás: [01A átadási leírás](https://github.com/borosdavid/borosCode/blob/815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c/docs/fiokok-01a.md). A `teszt` ág és a kiadási címkék változatlanok. Következő gyakorlati lépés a valódi izolált adatbázisos/eszközös ellenőrzés és az alábbi 01B Windows-kód helyi aktiválása; a 02/03 offline fázisok még nem indultak el.

## Legutóbbi fejlesztés – 01B Windows, 2026-11-17

A 01A `815dcb2` dev-kódjára épülő [cf191426810ded4ef4b362d56c35735165321cb4](https://github.com/borosdavid/borosCode/commit/cf191426810ded4ef4b362d56c35735165321cb4) elkészíti az átmeneti natív Windows-tesztszerver indítását/állapotát/leállítását/újraindítását, a build-commit/JAR-hashek ellenőrzését, a Tailscale Serve HTTPS-beállítót és a DPAPI-védett, privát GitHub-kéréseket kezelő helyi ügynököt. Az alkalmazás leállítása a MySQL-t, személyes profilt, fotókat és a vezérlőt megtartja; a Stop-Process nem igazolt kulturált JVM-leállítás. A diagnostics jelenleg szűrt health/verzióösszesítés, nem nyersnapló-hozzáférés. A vezérlő kézzel indított előtérfolyamat, nem automatikus szolgáltatás.

71 sikeres assertion PowerShell 7.5.13/Linux alatt: parser, séma/cél/lejárat, lock/napló/replay/crash/timeout, eredményszűrés, valódi Git/buildjegyzék és módosított JAR/forrás, mock GitHub/HTTPS/tesztfolyamatok. Ez nem Windows-eszközteszt. Java-kód és migráció ebben a fázisban nem változott; Maven/01A teszteket most nem futtattuk újra.

[Helyi aktiválási parancsok és a hiányzó élő próbák](https://github.com/borosdavid/borosCode/blob/cf191426810ded4ef4b362d56c35735165321cb4/docs/windows-tesztszerver-01b.md). A Windows bekapcsolt/ébren lévő állapota és az elindított ügynök szükséges az online vezérléshez. A privát repo létrehozását/csatlakoztatását, helyi tokent és Tailscale-bejelentkezést ez a felhős munkamenet nem helyettesíti. A 01B aktív marad; nincs új tesztágas kiadás vagy címke. A D-011 döntés azonnali Debian-telepítés helyett átmeneti Windows-tesztet rögzít; az offline 02/03 továbbra is következő külön fejlesztés.

## A 2026-11-18-i projektátvizsgálás javításai

A dev [`f3c2f74`](https://github.com/borosdavid/borosCode/commit/f3c2f742fd57b4633a226f880d74685984549d1c) öt javítást tartalmaz. A tesztszerver újraindítása leállítás előtt ellenőrzi a buildet és a HTTPS-beállítást. Az átírt vezérlési kérés után a sor továbbhalad. A Windowsos böngészős teszt lapjai közös belépést használnak, és az első fiók létrehozása bekerült az indítási útmutatóba. A fotós mentés elveszett válasz után ugyanazzal a műveletazonosítóval biztonságosan újrapróbálható.

Az elkülönített MySQL 8.4.8 integráció 16 tesztje sikeres, beleértve a V2→V4 migrációt meglévő tesztadatokkal és a párhuzamos ismétlést. További 18 Java-egységteszt, 4 Chromium-tesztcsoport és 77 PowerShell-ellenőrzés sikeres. A Windowsos teljes próba, interaktív fiókkarbantartás, iPhone HTTPS és az élő privát vezérlés a gépeken ellenőrizendő. A fázisok státusza továbbra is Fejlesztés alatt.

## Automatikus tesztelés és első fiók, 2026-11-18

A [dev munkafolyamat](https://github.com/borosdavid/borosCode/commit/b44f8bd7ed91ec25af7079e77106222df246911d) a pull requesteknél és a projektágakra történő frissítéskor futtatja a Java/MySQL teszteket, a Chromium és Edge PWA-próbát, valamint a Windows PowerShell 5.1 ellenőrzést. Az első futás PowerShell 5.1 alatt kódolási hibát talált a fiókkezelő szkriptben. A javítás az azonos kódolású három Windows-szkriptet érinti. A [kódolási javítás](https://github.com/borosdavid/borosCode/commit/16ad22ba72ed86d0a806f5f6a58d2b851fdf2af3) után a Windows-ellenőrzés sikeres. [GitHub futás](https://github.com/borosdavid/borosCode/actions/runs/44285364279).

A [Linux/MySQL alkalmazáspróba](https://github.com/borosdavid/borosCode/commit/be040d584e1a26a10bfbc933ed5a2e53c43106db) üres tesztsémán, interaktív terminálon hozza létre az első fiókot a becsomagolt JAR-ral. Ellenőrzi a belépést, a valódi képszolgáltatással készülő előnézetet és az eredeti fotót a leltárszolgáltatás újraindítása után. A Windowsos szolgáltatásvezérlés, a saját iPhone-on működő Tailscale HTTPS és az élő privát távoli állapotlekérés még eszközpróbát igényel. [Ellenőrzőlista](https://github.com/borosdavid/borosCode/blob/16ad22ba72ed86d0a806f5f6a58d2b851fdf2af3/docs/windows-tesztszerver-01b.md#ellenőrzések-és-hátralévő-próbák).

A státuszfrissítéshez használt main kiindulási pont: `d53d8a8`.
