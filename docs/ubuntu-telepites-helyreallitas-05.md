# Otthontár 05 – Ubuntu-frissítés és visszaállítás

## Ellenőrizd a futó példányt

Az Ubuntu gépen, az Otthontár felhasználójaként futtasd:

```bash
python3 scripts/otthontar_ops.py status
```

A parancs a két felhasználói systemd szolgáltatás állapotát és a futó folyamatok megnyitott JAR-jainak SHA-256 azonosítóját olvassa. Az updater által rögzített fájlpárból adja meg a forráscommitot. Régi vagy kézzel másolt buildnél a commit igazolatlan marad. Az Inventory saját helyi kapcsolatáról olvassa a profilt, a MySQL-verziót és a Flyway állapotát. A diagnosztikai HTTP-végpont helyi loopbackről érhető el. A kilépési kód 0 teljes igazolást, 1 elérhetetlenséget vagy hibát, 2 futó szolgáltatást hiányos azonosítással jelez.

## Egy fiókkal futtatható funkciópróba

Válassz a saját fiókodban egy szintetikus próbatárgyat, amelyhez van mentett eredeti kép és kis előnézet. A tárgy és a fotó UUID-ja konfigurálható. Írd a következő szerkezetet egy saját 600-as JSON-fájlba a repón kívül:

```json
{
  "origin": "http://127.0.0.1:18740/otthontar",
  "username": "<az alkalmazásfiókod>",
  "password": "<a fiók jelszava>",
  "item": "<a próbatárgy UUID-ja>",
  "photo": "<a próbakép UUID-ja>"
}
```

```bash
python3 scripts/otthontar_ops.py smoke "$HOME/.config/otthontar/smoke.json"
OTTHONTAR_SMOKE_CONFIG="$HOME/.config/otthontar/smoke.json" scripts/Update-Ubuntu.sh dev
```

Az önálló próba hitelesítés nélküli hozzáférést, sikertelen belépést, a saját fiók sikeres belépését, a tárgy és kép összerendelését, a naptárválaszt és mindkét JPEG-et ellenőrzi. A frissítő opcionálisan ugyanazt futtatja a két helyi health ellenőrzés után. A próbakliens a helyi loopback-kapcsolaton is megtartja a munkamenetet a szerver Secure cookie-beállításának módosítása nélkül. A nyilvános Cloudflare útvonalhoz külön próba-konfigurációban állítsd a címet `https://boroscode.com/otthontar/` értékre, és futtasd az önálló `smoke` parancsot. A próba az eredményt jelzi. A hitelesítő adat és a válasz törzse a kliensben marad.

## Mentés és visszalépés

```bash
python3 scripts/otthontar_ops.py backup-status /abszolút/mentési/könyvtár
```

Az időzítő utolsó jelzését, a mentőszolgáltatás utolsó indulását és befejezését, valamint a legfrissebb archívum nevét hasonlítsd össze. Ha közben kézzel is indult mentés, az időzített futást a `journalctl --user -u otthontar-backup.service` napló időpontjával igazold.

Az age archívum teljes próbájához használd a mentésben már szereplő próbatárgyat és fotót. A parancs külön ideiglenes fotókönyvtárat és kizárólag helyi Docker daemonnal indított MySQL-konténert használ. Python 3.11+, Java 21, age és a helyi Docker daemon kell hozzá. Az éles Ubuntu-futtatás továbbra is használhatja a natív telepítést.

```bash
python3 scripts/restore_ubuntu_backup.py \
  /út/mentés.tar.age /út/helyi-age-kulcs.txt \
  "$HOME/.config/otthontar/smoke.json" \
  /út/kipróbálandó-inventory.jar --previous-jar /út/korábbi-inventory.jar
```

A próba ellenőrzi az archívum SHA-256 jegyzékét, importálja az SQL-t, elindítja a jelölt JAR-t, és az alkalmazáson át ellenőrzi a tárgyhoz tartozó két JPEG lenyomatát. A jelentésben benne van a helyreállítás ideje, a visszanyert mentés kora, a MySQL-konténer címkéje, a MySQL-szerver és a Flyway verziója, valamint a kipróbált bináris lenyomata. A korábbi JAR próbája a jelölt által már használt sémán, kikapcsolt Flyway mellett fut. A 2-es kilépési kód sikeres helyreállítást és sikertelen korábbi binárispróbát jelent.

Sémaváltás előtt az utolsó ellenőrzött mentés archívumát, időpontját, valamint a korábbi Inventory és Imaging JAR-t egy visszalépési pontként jegyezd fel. Ha a régi bináris fut az új sémán, a JAR-pár visszatétele után ismételd meg a health- és funkciópróbát. Ha a kompatibilitási próba sikertelen vagy hiányzik, az előző JAR-párhoz az ellenőrzött archívumból új adatbázist és fotókönyvtárat állíts össze. Az átállítás előtt állítsd meg az új írásokat, őrizd meg a hibás példány adatbázisát és fotóit, majd az ellenőrzött helyreállított párra állítsd át a konfigurációt. A mentés után létrejött változásokat a régi mentésből külön kell egyeztetni. Az automatikus JAR-visszatétel után az adatbázisséma az utolsó Flyway-művelet állapotában van.
