# Naptár és nagy fotófeltöltés – tesztági átadás

**Dátum:** 2026. november 30.  
**Forráskód:** [dev 0d8e9fe](https://github.com/borosdavid/borosCode/commit/0d8e9feb25e9d06113e383f552ea601975c05104)  
**Tervezési kiindulópont:** [privát tudástár b021925](https://github.com/borosdavid/borosCode-knowledge/tree/b021925a7fac5a0e4a59c5da11cc5e818476e1dd)  
**Tesztek:** a forráscommitra futó [GitHub Actions](https://github.com/borosdavid/borosCode/actions/runs/46373156379) sikeres. A háromutas összevonás megőrizte a tesztág saját README- és Ubuntu-indító módosítását. Az összevont alkalmazáskód és tesztkonfiguráció azonos a forráskódéval. Az Ubuntu-indító szintaxisa és a mentési fixture ellenőrzött.

## Tartalom

- Havi költözési és eladási naptár és időrendi lista. Tervezett és tényleges események, tárgykapcsolatok, helyváltoztatási megerősítés.
- A naptár 500-as hibájának javítása MySQL 9.7.4-en, megőrzött eladásazonosítókkal.
- Képenkénti előfeltöltés, ismételhető tárgymentés. Képenként 40 MiB, tárgymentésenként alapból 400 MiB új JPEG. 100 MB felett Wi-Fi szükséges. Ismeretlen kapcsolattípus esetén mobiladat kikapcsolása után kézi jóváhagyás kell.

## Indítás és ellenőrzés

1. A tesztággal külön tesztadatbázist és fotómappát használj. Windowson a [01B tesztprofil](../windows-tesztszerver-01b.md), Ubuntun külön tesztpéldány vagy mentésből visszaállított próbamásolat használható. Publikus vagy telefonos próba a hozzá tartozó védett HTTPS-címen, ismert alkalmazásfiókkal.
2. Jelentkezz be, hozz létre egy tárgyat és két helyszínt. A [naptárpróba](../naptar-01g.md) szerint tervezz, majd hajts végre egy költöztetést. A tárgy a célhelyre kerül, a megtörtént esemény a naptárban visszaolvasható.
3. A tárgyadatlapról tölts fel kis fotócsomagot. Próbáld az új nagy csomagot Wi-Fi-n, megszakítás után újrapróbálva. A végleges mentés egyszer kapcsolja a képeket a tárgyhoz.
4. Jelöld meg az észlelt hibánál a használt eszközt, böngészőt, az ág commitját, a lépést és az eredményt.

Az Ubuntu példány frissítése külön üzemeltetési művelet. A V5–V7 migráció előtt próba-visszaállítással ellenőrzött adatbázis- és fotómentés szükséges. Visszalépésnél az előző alkalmazás és az ahhoz tartozó séma/adatállapot együtt állítandó helyre. A kézi felhasználói és mobilpróba állapota függőben.
