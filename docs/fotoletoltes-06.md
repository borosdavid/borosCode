# 06 – Egy tárgy összes eredeti fotójának letöltése

Az adatlap **Fotók** részén az **Összes eredeti kép letöltése** a szerveren mentett képeket külön fájlokként adja át a böngészőnek. A képenkénti **Letöltés** a galériában akkor is elérhető, ha a böngésző a csoportos letöltéshez engedélyt kér. A fájlok helyét a böngésző letöltési felülete kezeli.

- Az összesített méret a szervertől kapott fájlméretekből számolódik. Hiányos méretadatnál a felület az ismert részösszeget jelzi. Offline a gomb mellett látható, hogy az eredetikhez szerverkapcsolat kell.
- A csoportos indítás a látható képsorrendet követi. A helyben eltávolított, szerveren még mentett képek a lista végére kerülnek. A még fel nem töltött képek kimaradnak. Ismétlődő fájlneveknél a második képtől sorszám kerül a kiterjesztés elé. A sorszám kihagyja a többi eredeti által már használt nevet.
- Az egyes fájlok a meglévő hitelesített, gyorsítótárazást tiltó `GET /api/photos/{id}/original?download=true` útvonalon érkeznek. Az opcionális `sequence` a letöltési nevet módosítja. A böngésző közvetlenül kapja a szerveren tárolt bájtokat és az UTF-8 csatolmánynevet. Hiányzó képnél a többi hivatkozás önállóan működik, így később bármelyik fájl egyenként újra megkísérelhető.

## Halasztott készülékpróba

A szerverfrissítések után asztalon, iPhone Safariban, Android Chrome-ban és a két telepített PWA-ban jegyezd fel, hogy elindult-e az összes fájl egyetlen műveletre, kellett-e böngészős engedély, illetve működik-e a képenkénti letöltés. Próbáld ki az ékezetes és ismétlődő neveket, egy megszakadt letöltés újrapróbálását és a nyitott piszkozat megőrzését.
