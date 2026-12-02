# Döntési napló

Hiteles forrás: a `main` ág. A napló az elfogadott irányokat és a még eldöntendő javaslatokat külön kezeli. A döntés elfogadása nem bizonyítja a megvalósítás elkészültét; a készültséget a [projektállapot](ALLAPOT.md) és a feladatlapok jelzik.

## Bejegyzések

| Azonosító | Döntés | Döntési állapot | Dátum |
|---|---|---|---|
| D-001 | dev fejlesztési ág és külön tesztátadás | Elfogadott | 2026-11-17 |
| D-002 | main a promptok és roadmapek hiteles forrása | Elfogadott; korábbi szinkronszabály felváltva | 2026-11-17 |
| D-003 | Első iPhone-megoldásként PWA | Elfogadott fejlesztési irány | Rögzítve: 2026-11-17 |
| D-004 | Közös csempés alkalmazásgyűjtő, önálló modulokkal | Elfogadott távlati termékirány | 2026-11-17 |
| D-005 | Státuszok, projektállapot és címkézett tesztátadás | Elfogadott munkarend | 2026-11-17 |
| D-006 | Állandó szerver végleges gépe és hozzáférése | Részben feloldva D-007-tel; telepítési és üzemeltetési részletek nyitottak | 2026-11-17 |
| D-007 | Dedikált Debian-szerver, fejlesztés Windowsról és iPhone-ról | Hosszú távon elfogadott; D-011 szerint későbbre halasztva | 2026-11-17 |
| D-008 | Felhasználónév/jelszó és egyenlő alkalmazásjogok | Elfogadott követelmény; dev-megvalósítás ellenőrzött alapokkal, átadás folyamatban | 2026-11-17 |
| D-009 | Közös távoli hozzáférés: Tailscale/SSH és privát GitHub-műveletsor | Kidolgozott javaslat; telepítés/kapcsolat nem igazolt | 2026-11-17 |
| D-010 | Hibernate/JPA a meglévő Flyway-sémán, változatlan külső szerződéssel | Elfogadott architekturális irány; dev-megvalósítás ellenőrizve, felhasználói elfogadás nyitott | 2026-11-17 |
| D-011 | Átmeneti Windows-tesztszerver a Debian telepítése előtt | Elfogadott; kód dev-ben, helyi aktiválás/élő próba hátravan | 2026-11-17 |
| D-012 | BorosCode domain és védett Cloudflare-elérés az Otthontárhoz | A felhasználói címet a D-013 pontosítja | 2026-11-19 |
| D-013 | Otthontár a BorosCode főoldal alatt | Elfogadott | 2026-11-23 |
| D-014 | Jelenlegi elérés és webes felülettervezés az iPhone-fázisok előtt | Elfogadott fejlesztési irány | 2026-11-24 |
| D-015 | Ubuntu-mentés helyi kulcskezelése | Elfogadott | 2026-11-24 |
| D-016 | Költözési és eladási naptár az offline fázisok előtt | Elfogadott fejlesztési sorrend | 2026-11-27 |
| D-017 | A naptár dátuma, tárgykapcsolata és kézi lezárása | Elfogadott követelmények | 2026-11-27 |
| D-018 | Nagy fotófeltöltés Wi-Fi-n | Elfogadott követelmény, ellenőrizve a dev ágon | 2026-11-28 |
| D-019 | Az aktuális naptár- és fotófeltöltési változat saját próbája a `dev` ágon | Elfogadott erre az átadásra | 2026-11-30 |
| D-020 | Android Chrome-ban telepíthető közös Otthontár PWA | Elfogadott fejlesztési irány | 2026-11-30 |
| D-021 | Első naptári használhatósági fejlesztés a leltárból indított többtárgyas költözés | Elfogadott működési irány, tervezett megvalósítás | 2026-11-30 |
| D-022 | Naptár és nagy fotófeltöltés felhasználói próbája a teszt ágon | Elfogadott erre a változatra | 2026-11-30 |
| D-023 | Egységes Otthontár-promptazonosítók | Felhasználói kérés alapján rendezve | 2026-11-30 |
| D-024 | Offline leltár a közös leltárnézetben | A felületi és mobilos hatókör elfogadva, a hálózati kapcsolót és a felküldést D-025 pontosítja | 2026-12-01 |
| D-025 | Automatikus fotóelőnézet és jóváhagyott offline feltöltés | Elfogadott fejlesztési követelmény | 2026-12-01 |
| D-026 | A 06-os fotóletöltés előrevétele és a 04-es ellenőrzések időzítése | Felhasználói döntés | 2026-12-01 |
| D-027 | Egyszemélyes Otthontár-átvétel a szerverfrissítések után | Felhasználói döntés | 2026-12-02 |
| D-028 | Otthontár funkció- és sorrendazonosítók, összevont átvétel | Felhasználói döntés | 2026-12-02 |
| D-029 | Közös verziófrissítés ütemezése az eszközátvétel előtt | Felhasználói kérés | 2026-12-02 |

## D-001 – Fejlesztési és tesztágak

**Döntés:** az alkalmazásfejlesztés automatikus commit/push célja a `dev`. A `teszt` ágra csak a felhasználónak ténylegesen átadható, ellenőrzött feladatkör kerül. A `main` alkalmazáskódja külön kiadáskor frissül.

**Indok:** a folyamatban lévő munkát meg kell őrizni, közben egyértelmű legyen, melyik változat próbálható ki.

**Megfontolt alternatíva:** minden fejlesztési commit automatikus átemelése a tesztágra.

**Következmény:** a tesztág létezése nem bizonyít tesztkiadást; hozzáférési előfeltétel, teszteredmény és átadási leírás is kell.

**Forrás:** a felhasználó 2026-11-17-i ágmunkarendre vonatkozó kérése; [ágkezelési munkarend](../docs/branch-workflow.md).

## D-002 – Tervezési dokumentáció a main ágon

**Döntés:** a promptok, roadmapek, archívumaik és a központi projektirányítási oldalak szerkesztési/hiteles forrása a `main`. A `dev` és `teszt` példányai maradhatnak, de nincs kötelező szinkron. A műszaki és tesztdokumentáció a kódot követi. A közös munkarendi szabályok minden használt ágon aktuálisak.

**Indok:** egyetlen aktuális tervlista; kevesebb párhuzamos szerkesztés és fölösleges dokumentációmásolás.

**Korábbi döntés:** a promptok és roadmapek minden módosításának szinkronizálása mindhárom ágra. Ez a szabály **felváltva**, nem alkalmazandó.

**Következmény:** fejlesztéskor a `main` adott commitjából olvassuk a feladatot; az aktuális terv készültsége eltérhet a main kódjától. Ágakat emiatt nem kell teljes egészében összefésülni.

**Bizonyíték:** a felhasználó kifejezett jóváhagyása; [átállító commit](https://github.com/borosdavid/borosCode/commit/040dad1f0f1f24ab33d824257e8b3e9a03a3f8b7).

## D-003 – iPhone PWA

**Döntés:** az első iPhone-os megoldás a meglévő webes rendszerre épülő, főképernyőre telepíthető PWA, tervezett offline leltárral és későbbi szinkronnal.

**Indok:** a felhasználónak nincs Macje; a cél saját iPhone-os használat App Store-kiadás nélkül, a meglévő backend újrahasznosításával.

**Alternatíva:** natív iOS-alkalmazás. A PWA választása nem zár ki későbbi natív alkalmazást; új igénynél külön mérlegelendő.

**Következmény:** a biztonságos HTTPS-elérés, a Safari/eszközös ellenőrzés és a böngészőtárhelyből eredő adatmegőrzési korlátok külön feladatok. A teljes offline működés nem azonos a jelenlegi PWA-alappal.

**Forrás:** [közös PWA-szabályok](../prompts/00-KOZOS-UTASITASOK.md), [01-es feladat](../prompts/01-PWA-HTTPS-MOBIL-ALAP.md). A korábbi irány pontos elfogadási napját nem állapítottuk meg; a fenti dátum a naplóba rögzítés napja.

## D-004 – Alkalmazásgyűjtő

**Döntés:** távlati cél egy közös webes/iOS/Android kezdőképernyő, csempékről indítható Otthontár-, naptár-, sport/táplálkozás- és játékmodulokkal. Az Otthontár önálló modul marad.

**Indok:** a felhasználó több különálló funkciót szeretne ugyanazon megoldásban összefogni.

**Alternatíva:** a későbbi funkciók közvetlen beépítése a leltár saját felületébe és adatmodelljébe.

**Következmény:** külön funkcionális felelősségek; ez nem automatikus döntés mikroszolgáltatásokról, frontend-keretrendszerről vagy natív appokról. A Snake helyi játékmenete és közös szerveres ranglistája egyelőre specifikálandó terv.

**Forrás:** a felhasználó 2026-11-17-i bővítési kérése; [alkalmazásgyűjtő](../roadmap/ALKALMAZASGYUJTO-KEZDOKEPERNYO.md), [Snake](../roadmap/SNAKE.md).

## D-005 – Követhető állapot és tesztátadás

**Döntés:** egységes életciklus, bizonyítékokkal karbantartott projektállapot, változáslistával kísért és annotált Git-taggel rögzített alkalmazás-tesztátadás, valamint döntési napló.

**Indok:** a több beszélgetésben és gépen folyó munka folytatható legyen, a felhasználói visszajelzés pontos verzióhoz kapcsolódjon.

**Alternatíva:** kizárólag beszélgetési előzmények és mozgó branchnevek használata.

**Következmény:** a fejlesztő az érdemi munkához kapcsolódóan aktualizálja a központi oldalakat. Ez nem folyamatos háttérfigyelés. Kiadási címkét csak valóban átadható alkalmazásverzió kap; a jelenlegi dokumentációs változás nem új PWA-kiadás.

**Forrás:** a felhasználó 2026-11-17-i „ezeket ebben a sorrendben csináld is meg” utasítása; [státuszok](STATUSZOK.md), [projektállapot](ALLAPOT.md), [tesztverziók](TESZTVERZIOK.md).

## D-006 – Állandó szerver és távoli kezelés

**Frissítés, 2026-11-17:** az alábbi eredeti kérdésfelvetés gépszerepekre és alapösszeállításra vonatkozó részét D-007 feloldotta. Az eredeti állapotot előzményként megőrizzük; a hardver, jogosultságok, mentési cél és a tényleges vezérlési csatorna részletei még nyitottak.

**Igazolt cél:** folyamatos szerverháttér, védett internetes hozzáférés, tartós adat- és képtárolás, automatikus indulás és külső, visszaállítható mentés. A felhasználó meglévő Linux-laptop használatát vetette fel.

**Még javaslat:** Debian/Xfce, Docker Compose, Tailscale/SSH és privát HTTPS. A konkrét hardverrel való kompatibilitás, a telepített szoftverek és a ChatGPT-ből ténylegesen használható hitelesített vezérlési csatorna nem igazoltak. Ez a napló nem ellenőrzi az ajánlott termékek aktuális támogatását.

**Nyitott kérdések:** a laptop hardvere; a Windows-fejlesztőgép és Linux-üzemi gép pontos szerepe; a beállítás első helyi lépései; jogosultságok, mentési célhely és elérési mód.

**Megfontolt alternatívák:** bérelt VPS, Raspberry Pi, mini PC és meglévő laptop. Végleges hardver- vagy szolgáltatásvásárlási döntést ez a dokumentációs munka nem hoz.

**Következmény:** a [01B Windows-feladat](../prompts/01B-WINDOWS-TAVOLI-ELERES-VEZERLES.md) átírása vagy végrehajtása előtt a gépszerepeket tisztázni kell. Az azonos fiók és a Tailscale önmagában nem biztosít ebből a beszélgetésből géphozzáférést.

**Forrás:** a szerveres beszélgetésben felvetett célok és alternatívák; [automatizálási távlati terv](../roadmap/AI-FEJLESZTES-ES-SZERVERAUTOMATIZALAS.md). Nem kész telepítés.

## D-007 – Dedikált Debian-szerver és távoli fejlesztés

**Későbbi pontosítás:** D-011 a Debian telepítését későbbre halasztja; a következő 01B kör célpontja átmenetileg a Windows-gép. Az alábbi eredeti hosszú távú döntést előzményként megőrizzük.

**Döntési állapot:** Elfogadott irány, 2026-11-17. A D-006 gépszerepekre és javasolt alapösszeállításra vonatkozó nyitott részét feloldja; az üzemeltetési részleteket nem zárja le.

**Döntés:** a meglévő laptop kizárólag szerverfeladatot kap. Tervezett alapja Debian 13/Xfce, Docker Engine és Compose, Tailscale/SSH és privát HTTPS. Az alkalmazásszolgáltatások, a MySQL és a tartós képtárolás ezen a gépen futnak majd, automatikus indulással és külső, visszaállítható mentéssel. Az Xfce a szükség szerinti helyi beállítást segítheti; nem teszi a szervert napi fejlesztőgéppé.

| Eszköz | Szerep |
|---|---|
| Debian-laptop | Dedikált, folyamatosan működő szerver; alkalmazás és adattárolás |
| Windows-gép | Fejlesztés, helyi build és tesztek; a meglévő helyi munka megőrzése |
| iPhone | Fejlesztések kezdeményezése, követése és ellenőrzése ChatGPT/Codex felületen, valamint PWA-próbák; a kódvégrehajtás és build helyét külön kell igazolni |

**Indok:** az alkalmazás elérhetősége ne függjön a Windows-fejlesztőgép bekapcsolásától. A felhasználó Windowsról és iPhone-ról szeretné folytatni a fejlesztést.

**Alternatíva:** a Windows-gép használata folyamatos szerverként, illetve a szerver és napi fejlesztés ugyanazon laptopra helyezése. Ezek helyett a dedikált Debian-szerep lett kiválasztva.

**Következmény:** a 01B feladat szerveroldali célpontja Debian; a Windows-oldali fejlesztési állapot követése megmarad, de a PowerShell-indítók nem Linuxos szerverindítók. A szerverre lehetőleg ellenőrzött buildtermék kerül; a végleges build/telepítési folyamat még kialakítandó. A PWA használata és az adminisztratív vezérlés külön jogosultságú kapcsolat legyen.

**Nyitva marad:** hardver és kompatibilitás, első helyi telepítési lépések, felhasználók/jogosultságok, külső mentés célhelye, és az ebből a ChatGPT-környezetből ténylegesen működő hitelesített vezérlési csatorna. Az iPhone-os fejlesztési igény nem jelent automatikus helyi buildkörnyezetet az iPhone-on.

**Bizonyíték:** a felhasználó 2026-11-17-i pontosítása: „a javasolt összeállítás mentén tervezek menni, a Debianes laptop csak szervernek lesz használva, a fejlesztés windowsról és iphone-ról menne”.

**Megvalósítás:** ez elfogadott terv, nem igazolt telepítés vagy már létrejött távoli hozzáférés. A szoftvertámogatást és kompatibilitást a telepítés előtt ténylegesen ellenőrizni kell.

## D-008 – Alkalmazásfiókok

**Döntési állapot:** Elfogadott követelmény, 2026-11-17.

**Döntés:** az alkalmazáshoz felhasználónév és jelszó kell; minden aktív bejelentkezett felhasználó egyelőre minden alkalmazásfunkcióhoz és közös adathoz hozzáfér. Nem vezetünk be felhasználónként külön leltárt vagy modulonként eltérő szerepkört.

**Indok:** a felhasználó kifejezett kérése. A Tailscale-es hálózati hozzáférés mellett önálló alkalmazásbelépés kell.

**Következmény:** Spring Security-alapú belépés, megfelelő jelszóhash, session, CSRF és az API/képek védelme szükséges. Az egyenlő alkalmazásjog nem Linux/SSH/GitHub/szerveradminisztrációs jog. Kezdeti technikai alapértelmezésként a fiókok védett helyi karbantartói folyamattal jönnek létre; önregisztráció nincs. A későbbi alkalmazásbeli fiókkezelő felület külön pontosítandó.

**Bizonyíték:** a felhasználó 2026-11-17-i kérése: „az alkalmazáshoz felhasználói fiókok kellenek, egyelőre mindenhez hozzáferhet egy felhasználó, miután van felhasználóneve és jelszava”.

**Megvalósítás:** [01A fiókfeladat](../prompts/01A-FELHASZNALOI-FIOKOK.md), Fejlesztés alatt. A dev-kód elkészült: [`815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c`](https://github.com/borosdavid/borosCode/commit/815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c); 18 Java-teszt és 4 headless böngészős csoport sikeres. A valódi MySQL/Windows/Docker/HTTPS-iPhone átadási próbák még hátravan, nincs felhasználói elfogadás. [Riport](https://github.com/borosdavid/borosCode/blob/815dcb2cacd55b5477ae8066fa1c7d48c4b6a83c/docs/fiokok-01a.md).

## D-009 – Közös távoli hozzáférés megoldási javaslata

**Későbbi pontosítás:** D-011 szerint a szűk műveleti csatorna első implementációja Windowsra készült. A Debian/SSH rész későbbi cél marad; élő kapcsolat még nem igazolt.

**Döntési állapot:** kidolgozott javaslat, 2026-11-17. A közös hozzáférés célját a felhasználó kérte; az itt választott konkrét műveletsor még nem telepített és nem kipróbált rendszer.

**Javaslat:** Dávid Windowsról/iPhone-ról Tailscale + saját SSH-kulcs segítségével adminisztrál. A ChatGPT a meglévő GitHub fájlíró/olvasó képességével egy külön privát vezérlőrepóban engedélyezett kéréseket ad át; a Debianon kifelé kapcsolódó, korlátozott helyi ügynök hajtja végre és szűrt eredményt ad vissza.

**Indok:** ebben a ChatGPT-környezetben nincs közvetlen privát SSH/Tailscale-kapcsolat és új Actions workflow_dispatch indítására szolgáló eszköz. A GitHub fájlírás/olvasás használható kapcsolódási felület. A nyilvános alkalmazásrepóba nem kerülnek szervernaplók vagy műveleti eredmények.

**Alternatívák:** közvetlen hitelesített SSH/MCP-integráció, ha később ténylegesen elérhető; általános self-hosted Actions runner a szerveren, amelyet az első verzióban nem választunk; publikus általános shell-végpont, amelyet nem építünk.

**Korlát:** külön privát vezérlőrepó és annak csatlakoztatása, helyi ügynök, szűk jogosultság és élő próba még szükséges. A kezdő műveletek status/diagnostics/start/stop/restart, izolált tesztkörnyezeten. Ez nem teljes értékű távoli shell vagy kész telepítési csatorna.

**Részletek:** [távoli hozzáférési terv](SZERVER-TAVOLI-HOZZAFERES.md). A D-006 vezérlési kérdésére ez konkrét javaslatot ad; a telepítéshez szükséges hardver, mentési célhely és helyi beállítások továbbra is nyitottak.

## D-010 – Hibernate/JPA perzisztenciaréteg

**Döntési állapot:** Elfogadott architekturális irány a felhasználó 00A végrehajtási kéréséből; a megvalósítás felhasználói elfogadása külön, még nyitott lépés. Rögzítve: 2026-11-17.

**Döntés:** az Inventory adatkezelése Hibernate ORM + Spring Data JPA alapú. Flyway marad a sémaváltoztatás egyetlen eszköze; Hibernate csak validál. Az explicit REST DTO-k, az induló 1-es és feltételesen növelt tárgyverzió, a 409-es ütközésjelzés és a tartós fotótörlési sor megmaradnak. Személyes adat nem tesztcélpont.

**Indok:** a felhasználó tanulási és hosszú távú karbantarthatósági célú, új funkció nélküli perzisztencia-refaktort kért, adat- és API-kompatibilitással.

**Megfontolt alternatívák:** a kézi JdbcTemplate-adatelérés megtartása; automatikus Hibernate-sémamódosítás; eltérő verziószámozás. Az utóbbi kettő sértené a megadott adatmegőrzési és kompatibilitási feltételeket. A konkrét verziófeltételes JPQL és fájlkompenzáció indokait a kód melletti műszaki leírás rögzíti.

**Bizonyíték:** [00A feladat](../prompts/00A-HIBERNATE-JPA-ATALLAS.md), eredeti [JPA-commit](https://github.com/borosdavid/borosCode/commit/4ab60617c225714ba9cfdd7a19aa5d6fc0e0caea), [dev összeillesztés](https://github.com/borosdavid/borosCode/commit/dae1224627a983217296ffe2dd47a339caacdb59), [újrafuttatott ellenőrzések](https://github.com/borosdavid/borosCode/blob/dae1224627a983217296ffe2dd47a339caacdb59/docs/jpa-dev-integracio.md).

**Következmény és korlát:** 24 Java-teszt és 7 Windowsos acceptance csoport sikeres. A külön, változatlan PWA offline deep-link próba Edge alatt sikertelen; oka nyitott. Docker- és iPhone-próba nincs igazolva. Nem készült tesztági kiadás vagy elfogadási címke; a prompt aktív marad.

## D-011 – Átmeneti Windows-tesztszerver

**Döntési állapot:** Elfogadott, 2026-11-17. A D-007 azonnali Debian-telepítésre és a következő 01B célpontjára vonatkozó részét felváltja; a dedikált Debian-szerepet későbbre halasztja.

**Döntés:** a jelenlegi Windows fejlesztőgép átmenetileg tesztszerver is, amíg be van kapcsolva. Natív, izolált acceptance profil, privát Tailscale HTTPS, külön privát GitHub-műveleti csatorna és korlátozott helyi Windows-ügynök készül. Az alkalmazás session/fiókvédelme megmarad. A személyes profil nem tesztcélpont.

**Indok:** a felhasználónak most nincs ideje a Debian-laptop beállítására; a fejlesztés és eszközös tesztek haladjanak addig is.

**Alternatívák:** várakozás a Debianra; külön VPS/új hardver. Egyikre sincs szükség a most kért ideiglenes teszthez.

**Következmény:** a Windows alvása/kikapcsolása megszünteti az online tesztelérést. Nincs gépébresztés, automatikus energia-/tűzfalállítás vagy állandó szerverüzem ígérve. A telepített HTTPS-origin Debianra költözése külön adat-/PWA-migrációs kérdés. SSH, systemd/Compose, külső mentés és a laptop hardverfelmérése későbbre marad.

**Bizonyíték:** a felhasználó utasítása: „a debian szervert egyelőre hagyjuk későbbre … csináljuk meg átmenetileg a szervert ezen a gépen, tesztelni tudunk rajta, amíg be van kapcsolva”. Az „ezen a gépen” a projekt Windows fejlesztőgépére értendő, nem az itteni felhős futtatókörnyezetre.

**Megvalósítás és korlát:** dev [cf191426810ded4ef4b362d56c35735165321cb4](https://github.com/borosdavid/borosCode/commit/cf191426810ded4ef4b362d56c35735165321cb4), 71 sikeres PowerShell assertion Linux/PS 7.5.13 alatt. A valódi Windows/DPAPI/CIM/MySQL, privát repo és innen adott status-válasz, valamint Tailscale/iPhone HTTPS még helyi aktiválást és próbát igényel. Nincs tesztági kiadás vagy élő szerverigazolás. [Részletes leírás](https://github.com/borosdavid/borosCode/blob/cf191426810ded4ef4b362d56c35735165321cb4/docs/windows-tesztszerver-01b.md).

## D-012 – BorosCode domain és Cloudflare-elérés

**Későbbi módosítás:** az Otthontár felhasználói címét és a belépési folyamatot a [D-013](#d-013--otthontár-a-boroscode-főoldal-alatt) pontosítja.

**Kérdés és döntés:** hogyan érhetők el a BorosCode fejlesztései saját domainen? A `boroscode.com` a nyilvános projektfőoldal, az `otthontar.boroscode.com` az Otthontár állandó, védett címe. A további önálló projektek saját aldomaint kaphatnak. Az Otthontárhoz Cloudflare Tunnel és Access a tervezett irány.

**Indok:** az alkalmazások külön címen és hozzáférési feltételekkel működhetnek, és az Otthontár címe a háttérszerver cseréjekor is megőrizhető.

**Alternatíva:** az Otthontár végleges elérése a privát Tailscale-címen. Ez marad az átmeneti iPhone-próba útvonala a D-011 szerint.

**Következmény:** meg kell határozni az Access felhasználói körét, hozzá kell igazítani az alkalmazás HTTPS-beállítását, és ellenőrizni kell az iPhone-os belépést. A részleteket és az átállási feltételeket a [Cloudflare-roadmap](../roadmap/CLOUDFLARE-BOROSCODE-DOMAIN.md) tartalmazza.

**Bizonyíték:** Dávid 2026-11-19-én jelezte a domain megvásárlását, és jóváhagyta a javasolt Cloudflare-tervet. A megvalósítás státusza Tervezett.

## D-013 – Otthontár a BorosCode főoldal alatt

**Döntési állapot:** Elfogadott, 2026-11-23. A felhasználó a jelszóval védett aloldal megvalósítását és ingyenes Cloudflare-csomagot kért.

**Döntés:** a felhasználói cím `https://boroscode.com/otthontar/`. A weboldal Workere ezt az útvonalat továbbítja az Otthontár szerverére. A tunnel külön háttérhostját Cloudflare Access Service Auth védi. A látogató az Otthontár saját fiókjával lép be.

**Indok és alternatíva:** a címsorban a BorosCode fődomain marad, és használható a meglévő alkalmazásbelépés. A D-012 korábbi, közvetlen aldomaines terve egyszerűbb proxybeállítás lenne. A választott megoldásban a főoldal és az Otthontár ugyanazon a böngészős originen van, ezért az alkalmazás munkamenete és PWA-hatálya az aloldal útvonalához igazodik.

**Következmény:** a Worker, a Tunnel és az Access az ingyenes csomag korlátai között működik. A jelenleg használt kiszolgálót és a szerver üzemeltetési útvonalát a [D-014](#d-014--jelenlegi-elérés-és-a-webes-felület-sorrendje) rögzíti. [Megvalósítás és ellenőrzések](../roadmap/CLOUDFLARE-BOROSCODE-DOMAIN.md).

## D-014 – Jelenlegi elérés és a webes felület sorrendje

**Döntési állapot:** Elfogadott, 2026-11-24.

**Döntés:** az Otthontár webes eléréséhez a D-013 szerinti Cloudflare-es cím tartozik, Ubuntu háttérpéldánnyal. A szerver iPhone-os adminisztrációja iSH-ból, SSH-val a Tailscale hálózatán történik. A működő webes felület grafikai és használhatósági fejlesztését a [01C prompt](../prompts/01C-WEB-FELULET.md) írja le, a 02–04 offline iPhone-fázisok előtt.

**Indok és sorrend:** a jelenlegi weboldal működése megfelelő a felhasználó szerint. Az új PWA-funkciók a közösen használt webes felületre épülnek, ezért az elrendezés, a vizuális rendszer és a mobilos használhatóság kialakítása megelőzi az offline funkciók beépítését. A D-011 szerinti külön Windows-próba a saját munkarendjében követhető.

**Forrás:** a felhasználó 2026-11-24-i visszajelzése és kérése, valamint a [Cloudflare útvonal ellenőrzései](../roadmap/CLOUDFLARE-BOROSCODE-DOMAIN.md).

A D-014 sorrendjét a [D-016](#d-016--költözési-és-eladási-naptár-az-offline-fázisok-előtt) pontosítja. A webes felület után az online naptár kerül be a 02–04 offline fázisok elé.

## D-015 – Az Ubuntu-mentés helyi kulcskezelése

**Döntési állapot:** Elfogadott, 2026-11-24, az Ubuntu-példányra.

A felhasználó a szerver védett elhelyezése miatt egyszerűbb kulcskezelést kért. Az archívum `age` titkosítású maradt, a privát kulcs ugyanazon a szerveren, a felhasználó privát konfigurációs könyvtárában van. Külön eszközön is tárolható lenne, de a választott megoldás egyszerűbb helyi üzemeltetést tesz lehetővé. Gép- vagy lemezvesztéskor a mentés és a kulcs együtt elveszhet.

[Üzembe helyezési bizonyíték](https://github.com/borosdavid/borosCode/blob/694a1701787b11188b38a4e298b2d6eccc8d19ed/docs/KNOWHOW-ubuntu-napi-mentes.md).

## D-016 – Költözési és eladási naptár az offline fázisok előtt

**Döntési állapot** — Elfogadott fejlesztési sorrend, 2026-11-27.

A 01C webes felülete után az online naptár következik, három lépésben. A 01E adatmodellt és API-t, a 01F webes naptárfelületet, a 01G a tényleges eladások és költöztetések megjelenítését, valamint az átadást tartalmazza. A korábbi ütemezés a 02-es offline leltárral folytatódott volna. Az új sorrendben a naptár a meglévő online leltárban már használható lesz, amikor az offline szinkron szerződése készül.

A sorrend forrása Dávid 2026-11-27-i kérése. A becslés és az első verzió műszaki határai a privát tudástárban szerepelnek. [Részletes ütemezés](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/KOLTOZESI-NAPTAR.md#ütemezés)

## D-017 – A naptár dátuma, tárgykapcsolata és kézi lezárása

A naptár nap pontosságú. Új esemény a tárgy adatlapjáról is indítható, a tárgy előre ki van választva. Egy tárgy nem lehet egyidejűleg eladás és költöztetés alatt. A csoportos esemény lezárása a külön **Megtörtént** gombbal történik. A követelményeket Dávid a 2026-11-27-i egyeztetésen erősítette meg. Az 5–8. kérdésre adott döntések pontosítása. Ugyanarra a tárgyra eltérő napokra lehet nyitott eladási és költöztetési terv. A péntektől vasárnapig tartó költözés egyetlen háromnapos eseményként kezelhető. Ha az eladásnak egyetlen, azonos tárgyhoz tartozó nyitott eladási terve van, a leltártétel automatikusan hozzákapcsolódik, és a kapcsolat a naptárban is megjelenik. A csoportos esemény lezárása külön **Megtörtént** művelet. Az elmúlt dátumú terv nyitva marad **Lejárt** jelzéssel. A 9–13. kérdésre adott pontosítás. A többnapos esemény tényleges kezdő- és végdátummal zárható le. Az egymást átfedő eladási és költözési tervek menthetők figyelmeztetés mellett. Tárgyhely módosításakor az app jelzi a kapcsolódó nyitott eseményeket, és jóváhagyáskor frissíti az érintett kiindulási helyet. Tárgyanként egy nyitott eladási terv engedélyezett. A naptárból indítható eladásról az első változat kipróbálása után születik döntés. A 14–16. kérdésre adott pontosítás. A jóváhagyott helyváltoztatás a nyitott eseményben csak az érintett tárgy kiindulási helyét frissíti. Elutasításkor az app mentés nélkül visszatér a tárgy szerkesztéséhez, és megtartja a kitöltött mezőket. A **Költöztetés végrehajtása** automatikusan kapcsolódik az egyetlen egyező nyitott költözési tervhez. Az eseményt a külön **Megtörtént** gomb zárja le. [Naptárterv](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/KOLTOZESI-NAPTAR.md#első-próba-utáni-döntés) [Részletes naptárterv](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/KOLTOZESI-NAPTAR.md#első-próba-utáni-döntés)

## Új döntés vagy módosítás

Új bejegyzéshez használd a [döntési sablont](sablonok/DONTES.md). Legyen benne azonosító, dátum, állapot, kérdés, választás, indok, alternatívák, következmények és a felhasználói döntés vagy bizonyíték hivatkozása.

Elfogadott döntést ne írj át csendben: új bejegyzésben hivatkozd és váltsd fel a régit, a régiben jelöld a felváltást. A javaslatból csak tényleges felhasználói döntés vagy már megadott végrehajtási felhatalmazás alapján legyen Elfogadott. Nyitott, a végrehajtást befolyásoló kérdésnél kérdezz; a jóváhagyott rutinmunkát ne állítsd meg újabb megerősítéssel.

Az itt használt döntési állapotok (Javasolt, Elfogadott, Felváltva, Elvetett, Nyitott) különböznek a funkciók megvalósítási státuszától.


## D-018 – Nagy fotófeltöltés Wi-Fi-n

100 MB feletti kész képcsomag csak Wi-Fi-n tölthető fel. Ha az iPhone PWA nem látja a kapcsolat típusát, a felhasználó a teljes feltöltés idejére kikapcsolja a mobiladatot, majd ezt a webappban megerősíti. Ismert mobilkapcsolaton a feltöltés és a folytatás blokkolva van.

Dávid kérte a korlát növelését, és megerősítette az iPhone-os kézi eljárást. A Cloudflare ingyenes csomagjának 100 MB-os kéréskorlátja miatt a nagy csomag képenként kerül a szerverre. A 03-as fázis offline szinkronizációja is megtartja ezt a szabályt. [Megvalósítás](https://github.com/borosdavid/borosCode/commit/17099c03fdccc844f4f721bb61163f711fabfc6b) · [Cloudflare kérésméretkorlát](https://developers.cloudflare.com/workers/platform/limits/#request-and-response-limits)

A felhasználó a kézi megerősítést választotta a minden ismeretlen kapcsolatra kiterjedő tiltás helyett.


## D-019 – Saját próba a dev ágon

A felhasználó az aktuális naptár- és fotófeltöltési változatot közvetlenül a [`dev` ágról](https://github.com/borosdavid/borosCode/commit/17099c03fdccc844f4f721bb61163f711fabfc6b) próbálja ki. Ehhez most külön `teszt` kiadás nem készül; a kézi elfogadás eredménye még nyitott. A felhasználó a jelenlegi egyfelhasználós használat miatt döntött így. A külön tesztkiadás akkor kerül elő ismét, amikor arra szükség lesz. A felhasználói próba és az éles adatbázis-migráció előtti mentési ellenőrzés továbbra is külön követhető.

## D-020 – Közös Otthontár PWA Androidra

Dávid jóváhagyta a meglévő PWA használatát Androidon. A korai online Chrome-próba elvégezhető a 02-es fázis előtt. Az iPhone és az Android ugyanazt az offline tárolást, szinkront és szerveroldali API-t használja. A teljes androidos eszközátadás a 04-es iPhone-átadás után következik. A közös megoldás kisebb párhuzamos fejlesztési és üzemeltetési munkával jár. Natív kliens és áruházi csomagolás akkor kerül elő újra, ha erre konkrét igény merül fel. [Android-roadmap](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/roadmap/ANDROID.md)

## D-021 – Több tárgyból összeállított költözés a leltárból

Dávid megerősítette a többtárgyas leltári költözés szabályait. A külön kiindulási címek külön költözések, a dátum nélküli piszkozat a két nézetből érhető el, a végrehajtás külön indul, a hátralévő tárgyak a terven belül ütemezhetők át, és lezárt tervhez is hozzáadható tétel. Az eladási terv tárgyankénti figyelmeztetés, azonos költöztetési folyamattal. Elkészült a feladatprompt, a megvalósítás tervezett. A Következő teendők nézet későbbi felvetésként szerepel. [Feladatprompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-CAL-10.md)

## D-022 – Naptár és nagy fotófeltöltés a teszt ágon

Dávid a D-019-ben eredetileg dev-próbára kijelölt állapot tesztágra emelését kérte. A korábbi tesztági tartalom megőrzésével szabályos merge készült. A 01H lépés külön a dev ágra került. [Tesztági útmutató](https://github.com/borosdavid/borosCode/blob/37e45ee8ae94c7af6ab02dcdb02ecacebe1ed5aa/docs/tesztkiadasok/2026-11-30-naptar-fotofeltoltes.md) · [01H fejlesztés](https://github.com/borosdavid/borosCode/commit/6a410491dc03ba867e0a57e6b7be2d8b7c6f5847)

## D-023 – Egységes Otthontár-promptazonosítók

Dávid kérte az eredeti promptszámozás egységesítését a következő fejlesztés előtt. A 01H és 01I az online költözési fejlesztés, a 02 és 03 az offline leltár és szinkron. Az egységes azonosítók a meglévő promptfolytonosságot segítik. A korábbi kettős jelölés az index megfeleltetési táblájából követhető. [Központi döntés](https://github.com/borosdavid/borosCode-knowledge/blob/main/knowledge/DONTESI_NAPLO.md#2026-11-30--egységes-otthontár-promptazonosítók) · [Promptindex](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/README.md#korábbi-jelölések)

## D-024 – Automatikus offline leltár a közös leltárnézetben

A letöltési beállításokat és az automatikus felküldést a D-025 döntés váltotta fel.

A felhasználó kérésére az offline böngészés a meglévő leltárnézetből érhető el, automatikus előkészítéssel és frissítéssel. A külön Offline leltár menüpont a korábbi [dev-kiinduló állapot része](https://github.com/borosdavid/borosCode/blob/720ee0797e5dbe81ece829b326c9ead90237e309/docs/offline-leltar-02.md). A 03 ugyanebben a nézetben ad helyi szerkesztést és automatikus szinkront. Az offline funkció kizárólag a telepített mobilappban él. A Beállításokban a mobilnetes másolatfrissítés alapból kikapcsolt. Szerverkieséskor használható az ellenőrzött helyi másolat. A szerveren tárolt eredetik online, egyedi megtekintésre vagy felhasználói mentésre tölthetők le. Az app a megtekintési példányt bezáráskor felszabadítja. Az ismeretlen kapcsolattípus egyszeri jóváhagyása és a 03 kisebb függő feltöltéseinek szabálya nyitott. [02-es prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/megvalositott/OTH-OFFLINE-11.md) [Központi döntés](https://github.com/borosdavid/borosCode-knowledge/blob/main/knowledge/DONTESI_NAPLO.md#2026-12-01--offline-leltár-az-online-leltár-felületén)

## D-025 – Automatikus fotóelőnézet és jóváhagyott offline feltöltés

A telepített mobilapp minden elérhető hálózaton automatikusan letölti és helyben tárolja az előnézeteket. Az eredeti fájlméret a tárgyadatlapon offline is látható, az eredeti kép online megtekinthető vagy külön letölthető. A letöltési kapcsoló és a külön offline letöltési beállítások kikerülnek. A 03-ban az offline adatok és fotók helyben maradnak. Bármilyen internetkapcsolat visszatérésekor a várható adatmennyiség kijelzése után az app jóváhagyást kér a feltöltéshez. A korábbi 100 MB feletti Wi-Fi-feltétel a tényleges fotófeltöltéshez továbbra is szerepel a 03-ban. [Tudástár döntése](https://github.com/borosdavid/borosCode-knowledge/blob/main/knowledge/DONTESI_NAPLO.md#2026-12-01--automatikus-előnézet-jóváhagyott-offline-feltöltés)

A 03 fiókonkénti helyi műveleti sort és tartós szerveroldali nyugtát használ a meglévő képenkénti előfeltöltés és a közös V9 változásnapló mellett. A nyugta a közzétett szerveroldali fotóazonosítókat és fájlméreteket kapcsolja az elfogadott művelethez. [Megvalósítás és próbamenet](https://github.com/borosdavid/borosCode/blob/a682cf162e51761fb204607e98ad8128d4edc4fb/docs/offline-szerkesztes-03.md)

## D-026 – A 06-os fotóletöltés előrevétele

Dávid kérésére az önálló 06-os fotóletöltési fejlesztés előbbre kerül. A 04-es átvételi ellenőrzéseket a tervezett szerverfrissítések után folytatjuk. A készülékpróbák elfogadási feltételei továbbra is szerepelnek a promptban. [Fotóletöltés megvalósítása](https://github.com/borosdavid/borosCode/commit/4ea5edc3c6b7dc09cac32b7683839c3b2ff47cec)

## D-027 – Egyszemélyes Otthontár-átvétel a szerverfrissítések után

**Döntés:** az 05-ös üzemeltetési eszközök a meglévő Ubuntu-frissítőre és 01D mentésre épülnek. A korábbi nyitott próbák rövid, saját fiókos menetet kapnak az iPhone és az asztali böngésző használatával a szerverfrissítések után.

**Indok:** a jelenlegi átvétel egyetlen felhasználó napi működését igazolja. A több eszköz közti szinkron ugyanazon fiókkal ellenőrizhető. Megismételhető automatizált próbák igazolják a nagyobb adatmennyiséget és a visszaállítási eljárást.

**Megfontolt alternatíva:** az egyes fázisok összes kézi próbájának külön, teljes körű futtatása minden eszközön. A 08 az eszköz használatához és a megváltozott funkcióhoz igazítja az ismétlést. A még el nem végzett élő próbák megőrzik a nyitott státuszukat.

**Forrás:** a felhasználó 2026-12-02-i kérése. [Összevont 08-as próba](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/OTH-TEST-17.md) · [05-ös üzemeltetési leírás](https://github.com/borosdavid/borosCode/blob/5cb881f4ec6a1cebd214bea381a2b75772449115/docs/ubuntu-telepites-helyreallitas-05.md).

## D-028 – Funkció és sorrend az Otthontár-promptnevekben

**Döntés.** Az Otthontár promptazonosítója `OTH-TÉMA-NN`. A téma a funkció, az NN a teljes sor ajánlott végrehajtási helye. A 06-ig elkészült munka kódbizonyítéka a saját funkciólapján olvasható. A nyitott tételeket az OTH-TEST-17 egyesíti.

**Indok.** A feladat már a nevéből felismerhető. Egyetlen nyitott körből követhető az elfogadás, az eredeti követelmények és fázisszámok visszakereshetők.

**Korábbi megoldás.** A D-023 szerinti szám- és betűs fázisok a régi keresések és hivatkozások értelmezéséhez maradnak.

**Forrás.** Dávid 2026-12-02-i kérése. [Promptindex](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/otthontar/prompts/README.md).

## D-029 – Közös verziófrissítés az eszközátvétel előtt

**Döntés.** A 2026-12-02-i audit verziófrissítései a közös karbantartási prompt szerint következnek. A hivatkozott belépő-erőforrás 404-es hibája külön ellenőrzési tétel. Az OTH-TEST-17 szerveres előellenőrzése a szükséges éles változtatások előtt, a saját fiókos átvétel a kijelölt tesztelt verzión utánuk esedékes.

**Indok.** A változtatások külön ellenőrizhetők, és az átvétel azon a builden történik, amelyet ténylegesen használni fog a felhasználó.

**Forrás.** Dávid 2026-12-02-i kérése és a verzióaudit. [Ütemezett prompt](https://github.com/borosdavid/borosCode-knowledge/blob/main/projects/VERZIOFRISSITES.md#menetrend)
