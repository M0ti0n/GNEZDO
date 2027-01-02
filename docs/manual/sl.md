---
title: GNEZDO
subtitle: Navodila za uporabo
tagline: Program za gnezdenje za laserski in plazemski razrez pločevine
edition: Poglavja 1-9 - GNEZDO 1.0.4, 6. 12. 2026
footer: GNEZDO - Navodila za uporabo
page: Stran
---
# 1. Uvod

## 1.1 Kaj je GNEZDO?

GNEZDO je program za gnezdenje za laserski in plazemski razrez. Ravne dele, ki jih morate izrezati, razporedi po tablah materiala tako, da ostane čim manj odpada, ter pripravi rezalne poti in NC programe za stroj.

## 1.2 Čemu je namenjen?

GNEZDO pokrije celotno pot od datoteke z risbo do NC programa:

- Uvoz 2D delov iz datotek DXF, DWG in SVG ter popravljanje ali risanje geometrije (Import 2D); razvoj 3D pločevinastih delov iz datotek STEP (3D Extractor).

- Shranjevanje delov, nalog, projektov in ostankov (preostalega materiala) v bazo podatkov, z verzijami delov, ki jih lahko obnovite.

- Ustvarjanje nalog v seznamu delov naloge, z materiali, debelinami, količinami in tablami na zalogi.

- Samodejno gnezdenje (Fast, Thorough, Custom) ali ročno gnezdenje, s skupnim rezom, bloki in več rešitvami za primerjavo.

- Obdelava gnezd: vrstni red rezanja, vhodi in izhodi, mikrospoji, prekinjeni rezi, ostanki, simulacija in postprocesiranje v NC program vašega stroja.

- Poročila: poročilo gnezda in poročilo o stroških.

- Posebna orodja (Special tools): vtičniki, ki izdelajo ravne dele iz vpisanih vrednosti, na primer pločevinaste fazonske kose. Niso del samega programa in jih dodate posebej (6. poglavje).

## 1.3 Kako ga zaženete

GNEZDO lahko teče na dva načina.

- Strežniška različica. Teče na strežniku v vašem podjetju (na primer na računalniku z Windows), vsi pa delajo v brskalniku. Podatki so v bazi: SQL Server, PostgreSQL ali SQLite, ki jo izberete v brskalniku ob prvem zagonu strežnika. Uporabniki se prijavijo. Nov strežnik ima enega uporabnika, Admin, brez gesla; skrbnik nastavi geslo in doda druge uporabnike v Settings > Administration.

- Namizna različica za Windows in Linux. Namenjena je eni osebi na enem računalniku, ne potrebuje nastavljanja baze in hrani podatke (SQLite) v vaši mapi s podatki aplikacij. Njeno okno se odpre povečano čez cel zaslon (F11 ga razširi na cel zaslon brez naslovne vrstice). Zaprtje okna zapre GNEZDO, zato X vedno najprej vpraša. GNEZDO teče naprej, tudi če okno ostane odprto čez noč ali računalnik zaspi.

## 1.4 Osnovni potek dela

Večina dela poteka po istih korakih. Vsak je opisan v svojem poglavju v nadaljevanju.

| Korak | Kaj naredite |
|---|---|
| **1 Uvoz delov** | Spustite datoteke DXF, DWG ali SVG (ali STEP v 3D Extractor), preverite dele, odpravite napake in jih shranite v bazo. |
| **2 Nova naloga** | V seznamu delov naloge izberite dele, količine, material in table na zalogi. |
| **3 Gnezdenje** | GNEZDO samodejno razporedi dele, rezultat pa po potrebi popravite ročno. |
| **4 Obdelava** | Ustvarite rezalno pot, prilagodite vhode in vrstni red rezanja, nato postprocesirajte v NC program. |
| **5 Poročila** | Natisnite poročilo gnezda in poročilo o stroških; rezultat ostane shranjen z nalogo. |

## 1.5 Stanje razvoja

GNEZDO se aktivno razvija in se pogosto spreminja. Ta navodila sledijo različici **GNEZDO 1.0.4** (6. decembra 2026). Od različice 1.0 je vsaka izdaja svoja različica (1.0, 1.0.1, 1.0.2 ...), shranjena na strani izdaj na GitHubu; **Settings > About** pokaže, katero različico imate, **Check for updates** pa pove, ali je na voljo novejša. Gnezdenje cevi in profilov še ni narejeno. 3D Extractor cevi in profile razvrsti v lastne skupine in jih ne razvije (režejo se na dolžino, ne na laserju); z Unfold anyway enega vseeno razvijete, ko ga potrebujete. Nekatere funkcije se lahko v vaši različici nekoliko razlikujejo.

## 1.6 Levi stolpec in zgradba teh navodil

Levi stolpec aplikacije vsebuje spodnje razdelke, od zgoraj navzdol. Vsako poglavje o razdelku ima enako zgradbo: posnetek zaslona, kratek uvod, nato orodja, vsako z gumbom, kot je videti v aplikaciji, s tem, kaj naredi in kako ga uporabite. Aplikacija je v angleščini, zato so imena gumbov in razdelkov v teh navodilih zapisana tako kot na zaslonu.

| Gumb | Razdelek | Čemu je namenjen |
|---|---|---|
| ![](img/3_1.png) | **Home** | Začetni zaslon: nazadnje dodani deli in nedavne naloge. Razdelek 1.7. |
| ![](img/3_2.png) | **New job** | Začne novo nalogo in odpre delovni prostor naloge. 4. poglavje. |
| ![](img/3_3.png) | **Parts** | Iskanje in urejanje shranjenih delov. 5. poglavje. |
| ![](img/3_4.png) | **Import 2D** | Uvoz in popravljanje 2D delov ali risanje novega. Številka v oblačku pove, koliko delov čaka na obdelavo. 2. poglavje. |
| ![](img/3_5.png) | **3D Extractor** | Razvoji iz delov STEP. 3. poglavje. |
| ![](img/3_6.png) | **Special tools** | Vtičniki, ki izdelajo dele iz vrednosti, na primer fazonske kose. 6. poglavje. |
| ![](img/3_7.png) | **Jobs** | Iskanje nalog, stanje rezanja po tablah. 7. poglavje. |
| ![](img/3_8.png) | **Remnants** | Iskanje in urejanje shranjenih ostankov. 8. poglavje. |

Logotip GNEZDO levo zgoraj odpre nastavitve (Settings): stroje, tehnološke tabele, pravila, osebne nastavitve in podatke (9. poglavje). Ob njem so Save, Save as, Undo in Redo, nato zavihek za vsako odprto nalogo ali del. Ikone v teh navodilih so vzete iz aplikacije, zato orodje najdete po ikoni.

## 1.7 Home

![Home: levo nazadnje dodani deli, desno nedavne naloge (namizna različica).](img/4_1.jpg)

Home je začetni zaslon. Ima dva stolpca:

- Recently added parts: najnovejši deli z majhno sliko, projektom, materialom in debelino ter časom, odkar so bili dodani. Klik na del ali na All parts odpre ploščo Parts.

- Recent jobs: nazadnje ustvarjene ali spremenjene naloge z materiali in debelinami, ki jih uporabljajo, in njihovim stanjem: Nested (vsi deli zgnezdeni in vse table postprocesirane) ali In progress (nekaj je še treba narediti). Klik na nalogo jo odpre; All jobs odpre iskanje nalog.

V strežniški različici je stolpec z nalogami razdeljen: zgoraj Open now navaja naloge, ki so ta trenutek odprte, in kdo dela na njih, spodaj Recent pa ostale nedavne naloge. Home se samodejno osveži vsakih nekaj sekund.

## 1.8 Dobro je vedeti

- **GNEZDO is not answering.** Ko stran ne doseže programa GNEZDO, to pove oranžen pas na vrhu, skupaj s tem, kaj storiti. V namizni različici se je GNEZDO ustavil: zaženite ga znova z ikono in odprto okno se samo znova poveže, z vašim delom, kakršno je bilo (novo okno, ki se odpre, zaprite). V strežniški različici stran poskuša znova vsakih nekaj sekund. Dokler GNEZDO ne odgovori, ni mogoče ničesar shraniti; nato pas pove, da GNEZDO spet odgovarja, brez ponovnega nalaganja strani.

- **Restore unsaved work.** Vsak zavihek naloge z neshranjenimi spremembami se kopira vsakih nekaj sekund. Če se GNEZDO zapre (ali ustavi), preden shranite, naslednji zagon te naloge navede: **Restore** odpre nalogo, kakršna je bila, **Discard** kopijo zavrže, **Later** vpraša znova naslednjič. Gnezdenja, ki je še teklo, v kopiji ni: po obnovi ga zaženite znova.

- **Povečava strani je izklopljena.** Ctrl + kolesce miške, razpiranje prstov na sledilni ploščici ter Ctrl + / Ctrl - ne povečajo ali pomanjšajo cele strani. Risalni pogledi (Import 2D, Manual nest, 3D Extractor) obdržijo svojo povečavo s kolescem. Ctrl 0 vrne prej povečano stran na 100 %.

# 2. Import 2D

![Import 2D: del iz vzorčnih risb, zgoraj vrstica z orodji, desno plošča Geometry check.](img/5_1.jpg)

## 2.1 Kaj naredi

V Import 2D risba postane del. Uvozite datoteke DXF, DWG ali SVG, GNEZDO razvrsti črte glede na to, kaj bo stroj z njimi naredil, vi popravite, kar je narobe, nato pa del obdelate (Process), kar ga shrani v bazo, pripravljenega za naloge. Del lahko tudi narišete od začetka na platnu New part.

Črte so prepoznane po slojih in barvah kot:

- rezalne konture (zunanji obris in luknje),

- markiranje (graviranje: označeno, ne prerezano),

- odprti rezi (povezane rezalne črte znotraj dela),

- luknje, označene za počasno rezanje, in črte skupnega reza, ki si jih del deli s sosednjim.

## 2.2 Uvoz datotek

- Datoteke ali cele mape spustite na seznam Import 2D ali uporabite gumba Folder in File. Datoteke, spuščene drugam, niso sprejete; seznam se odpre z obvestilom. Ko je seznam prazen, Try it with two sample drawings naloži dva primera.

- DXF in SVG se bereta neposredno. Velikost SVG je vzeta iz širine in višine dokumenta; brez enote je ena enota en milimeter (seznam to pove).

- Datoteka, ki navaja, da je narisana v drugih enotah (na primer v palcih), se prebere v milimetrih in seznam to pove. Gumb Read as inches (oziroma z enoto, ki jo navaja datoteka) jo pretvori v milimetre; Undo to razveljavi.

- DWG potrebuje pretvornik na strežniku GNEZDO (brezplačni ODA File Converter ali dwg2dxf iz LibreDWG). Brez njega seznam to pove.

- New part (ob Folder in File) odpre prazno platno 1000 x 700 mm z izhodiščem 0,0 spodaj levo, en del naenkrat.

- Datoteka, ki je že v seznamu, ni dodana še enkrat; obvestilo to pove.

- Dvoklik na datoteko v seznamu jo odpre. Številka na gumbu v levem stolpcu šteje dele, ki čakajo na obdelavo. Del iz 3D Extractor ima oznako 3D s količino.

Vsak del ima svoj zavihek z oznako 2D.

## 2.3 Delo na platnu

| Dejanje | Kako |
|---|---|
| **Premik pogleda** | Držite srednji gumb miške in vlecite. Pogled premika samo srednji gumb. |
| **Povečava** | Kolesce miške, povečuje okoli kazalca. |
| **Prikaži vse** | Gumb Fit ali dvoklik srednjega gumba (kolesca). |
| **Izbor črt** | Brez vklopljenega orodja: klik na črto, lok ali krog; Ctrl+klik doda nove; Esc počisti izbor. |
| **Izbor z oknom** | Vlecite brez vklopljenega orodja. Z leve proti desni izbere črte, ki so v celoti znotraj; z desne proti levi izbere črte, ki se jih okno dotika; Ctrl doda k izbranim. |
| **Izberi vse** | Ctrl+A brez vklopljenega orodja. |
| **Brisanje** | Tipka Delete izbriše izbrane črte. Undo (Ctrl+Z) jih vrne. |
| **Kopiraj in prilepi** | Ctrl+C kopira izbrane črte; Ctrl+V obesi kopijo na kazalec za njeno sredino. Vsak klik postavi kopijo; Esc ali desni klik konča. Kopijo lahko prilepite tudi v drug del. |
| **Korak nazaj** | Esc ali desni klik stopi korak nazaj ali konča trenutno orodje. |
| **Kartice z namigi** | Kazalec za 2 sekundi ustavite na gumbu orodja: kartica pokaže ime orodja, njegove tipke in kako ga uporabiti (sivo orodje najprej pove, zakaj ne deluje). Ostane še 3 sekunde, ko se umaknete; premik na drugo orodje takoj pokaže njegovo; klik jo zapre. Na tablici gumb pritisnite in držite. Enako v orodni vrstici naloge, v 3D Extractorju in v Special tools. |
| **Središče kroga** | Ko se s kazalcem ustavite na krogu ali loku, se njegovo središče pokaže kot majhen moder križ, z vklopljenim orodjem ali brez. |
| **Vlečenje za ročice** | Narisane črte imajo majhne modre ročice: vlecite konec črte, da jo podaljšate, ali sredino, da jo premaknete; središče kroga ali loka ga premakne, točka na njem spremeni polmer. Med vlečenjem se točke lovijo. |

Črte iz datoteke ostanejo en blok. Ko izberete eno, so izbrane vse, zato uvožen del vrtite, zrcalite ali premikate le v celoti. Črte, ki jih narišete v Import 2D, se premikajo posamično. Črte iz datoteke so zaklenjene: nimajo ročic, vsa orodja pa na njih še vedno delujejo.

Lovljenje točk. Med risanjem se kazalec lovi na konce, sredine, središča, kvadrante krogov in lokov, presečišča ter pravokotne in tangentne točke od zadnje točke. Katera lovljenja so vklopljena, nastavite v Settings > Rules > Import rules > Snapping while drawing. Znotraj 3 stopinj od vodoravne ali navpične se črta natančno poravna, kar pokaže črtkano vodilo (tudi to lahko tam izklopite).

Dinamični vnos. Okenca ob kazalcu med risanjem sprejemajo vpisane vrednosti. Tab premakne v naslednje okence, Enter potrdi, Esc stopi nazaj, prazno okence pa sledi kazalcu. Okenca sivo prikazujejo trenutno vrednost.

## 2.4 Vrstica z orodji

Vrstica vsebuje od leve proti desni: Extend, Trim, skupino Drawing, Align H, Align V, Erase, skupino Dimension, Annotation, Markings, Scale, skupino Manipulate, Trace, Open cut, Hole, Common cut, Color lines, Sweep, Check lines in Process. Gumb skupine (z majhnim trikotnikom) odpre njena orodja pod vrstico; dokler je eno od njih vklopljeno, ga gumb skupine prikazuje. Skupina ostane odprta, dokler uporabljate njena orodja; zapre jo gumb druge skupine ali ponoven klik na njen gumb. Ko je okno ozko, puščici na koncih pomikata vrstico.

![Skupina Drawing, odprta pod vrstico z orodji, z vklopljenim orodjem Polygon: okenca ob središču in trak FLAT / CORNER spodaj.](img/polygon.jpg)

## 2.5 Orodja za risanje

Narisane črte so rezalne črte.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/7_2.png) | **Drawing** | Odpre spodnja orodja za risanje. |
| ![](img/7_3.png) | **Line** | Kliknite začetek, nato konec, ali vpišite Dolžina [Tab] Kot + Enter (pozitiven kot zasuka v nasprotni smeri urinega kazalca, negativen v smeri urinega kazalca). |
| ![](img/7_4.png) | **Circle** | Kliknite središče, nato točko na krogu, ali vpišite premer (na primer 20) + Enter. |
| ![](img/7_5.png) | **Arc** | Kliknite začetek, točko, skozi katero gre lok, nato konec. |
| ![](img/7_6.png) | **Rect.** | Kliknite en vogal, nato nasprotnega, ali vpišite X [Tab] Y + Enter (na primer 200 [Tab] 100). |
| ![](img/ic_polygon.png) | **Polygon** | Mnogokotnik: kliknite središče, nato točko; ali vpišite in pritisnite Enter. Okenca ob središču: **Corners** (število vogalov 3 do 100; vaše zadnje število, na začetku 6), **velikost** in **Angle** (kot). Velikost je **FLAT**, širina med ploskvama (sredina stranice pristane, kamor kliknete), ali **CORNER**, premer kroga skozi vogale (vogal pristane, kamor kliknete). Preklopite s trakom spodaj, v okencih ali s F / C. Sodo število vogalov začne s FLAT, liho s CORNER. Najprej je aktivno okence velikosti (Tab: Angle, Corners); prazno okence sledi kazalcu. Mnogokotnik je iz navadnih povezanih rezalnih črt; en Ctrl+Z ga odstrani. |
| ![](img/7_7.png) | **Slot** | Kliknite središče enega konca, središče drugega, nato točko za polmer; ali prvo središče, nato Razdalja [Tab] Polmer [Tab] Kot. Črtkana sredinska črta ostane. |
| ![](img/7_8.png) | **Aid line** | Neskončna črtkana modra pomožna črta skozi dve točki ali skozi točko pod vpisanim kotom. S pritisnjeno tipko Ctrl kliknite črto, nato točko ali vzporedno črto, in pomožna črta gre na sredino med njima. Ko so črte izbrane in ni vklopljenega orodja, jih Aid line spremeni v pomožne črte (črtkane, nikoli rezane). |
| ![](img/8_1.png) | **Offset** | Kliknite črto, lok, krog ali pomožno črto, nato kliknite stran ali vpišite razdaljo + Enter. Razdalja je prikazana ob kazalcu. |
| ![](img/8_2.png) | **Radius** | Zaokroži vogal: kliknite vogal, kjer se stikata natanko dve črti, in vpišite R. Ne more biti večji, kot dopušča krajša črta. |
| ![](img/8_3.png) | **Chamfer** | Posnetje: kliknite vogal, nato vpišite Razdalja 1 [Tab] Razdalja 2. |

## 2.6 Orodja za kotiranje

Kote in pomožne črte se shranijo z delom in so znova prikazane samo v Import 2D; nikoli se ne režejo ali gnezdijo. Erase jih odstrani, izvoz pa ima potrditveno polje With dimensions and aid lines (sloja DIM in AID). Številke kot so zaradi berljivosti prikazane veliko.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/8_4.png) | **Dimension** | Odpre spodnja orodja za kotiranje. |
| ![](img/8_5.png) | **Length** | Kliknite dve stvari: končni točki, črti ali središči lokov in krogov. Nato kliknite, kam gre kota. Kota vzdolž črte same konture je narisana malo stran od črte, na strani, ki je stran od sredine dela, s pomožnimi črtami do merjenih točk. |
| ![](img/8_6.png) | **Diameter** | Kliknite krog ali lok, nato kam gre kota. |
| ![](img/8_7.png) | **Radius** | Kliknite lok ali krog, nato kam gre kota. |
| ![](img/8_9.png) | **Arc L** (dolžina loka) | Kliknite lok: ob njem se izriše njegova dolžina po loku, s pomožnima črtama od njegovih koncev. Sporočilo pove še polmer in kot. Krog nima koncev, zato pri krogu pove obseg. |
| ![](img/8_8.png) | **Angle** | Kliknite dve črti blizu koncev, ki tvorita kot, nato kam gre kota. |

## 2.7 Orodja za urejanje

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/9_1.png) | **Extend** | Kliknite črto blizu konca, da jo podaljšate do naslednje črte. Shift+klik jo namesto tega odreže. Ctrl+klik na dve ravni črti: obe se podaljšata (ali skrajšata) do presečišča. |
| ![](img/9_2.png) | **Trim** | Kliknite kos črte, ki ga želite odrezati; vse črte so rezalni robovi. Shift+klik jo namesto tega podaljša. |
| ![](img/9_3.png) | **Align H** | Kliknite ravno črto: celoten del se zasuče v nasprotni smeri urinega kazalca, dokler ta črta ni vodoravna. |
| ![](img/9_4.png) | **Align V** | Kliknite ravno črto: celoten del se zasuče v nasprotni smeri urinega kazalca, dokler ta črta ni navpična. |
| ![](img/9_5.png) | **Erase** | Odstrani črte, kote in pomožne črte, ki jih kliknete. Tipka Delete naredi isto za izbrane črte. |
| ![](img/9_6.png) | **Scale** | Kliknite črto, lok ali krog ali povlecite okno (Ctrl+A za vse; ali najprej izberite, nato Scale), nato v okence, ki se odpre, vpišite velikost z enoto (na primer 200mm) ali faktor (na primer 2). Enter spremeni velikost celotnega dela. |
| ![](img/9_7.png) | **Sweep** | Počisti risbo. Označene so: črte, ki ležijo na drugih črtah (znotraj 0,1 mm), črte zunaj obrisa dela in osamljene točke. Klik na označeno črto jo obdrži; Delete odstrani ostale. |
| ![](img/9_8.png) | **Check lines** | Prikaže ali skrije ploščo Geometry check (2.11). Ko je vse v redu, piše: All contours are closed: ready to process. |

## 2.8 Orodja za premikanje

Zelena skupina Manipulate premika in kopira črte. Rotate, Mirror in Move izbirajo enako: klik, Ctrl+klik ali okno, Ctrl+A za cel del, izbiro pa zaključite z Enter, spustom tipke Ctrl ali desnim klikom. Črte, izbrane pred vklopom orodja (brez vklopljenega orodja: klik, Ctrl+klik ali okno), orodje vzame takšne, kot so, in nadaljuje z naslednjim korakom; enako velja za Scale in oba vzorca.

![Skupina Manipulate, odprta pod vrstico z orodji.](img/9_9.jpg)

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/ic_manipulate.png) | **Manipulate** | Odpre spodnja orodja za premikanje. |
| ![](img/10_2.png) | **Rotate** | Po izbiri kliknite točko, okoli katere se vrti (konci, sredine in središča se lovijo), nato vrtite ročno (0 stopinj = desno; cele stopinje, ujete znotraj 3 stopinj od vsakih 45) ali vpišite kot + Enter (+ v nasprotni smeri urinega kazalca, - v smeri urinega kazalca). Predogled pokaže rezultat; Esc stopi nazaj. |
| ![](img/10_3.png) | **Mirror** | Po izbiri kliknite zrcalno os: katerokoli ravno črto (tudi črto samega dela) ali črtkano pomožno črto. Zrcalna slika je prikazana zeleno. Majhno okence ob kazalcu nato vpraša, kaj naj bo z izvirnikom: **Keep** (doda se zrcalna kopija) ali **Delete** (zrcaljenje na mestu). Kliknite eno ali pritisnite K / D; Enter vzame označeno (vašo zadnjo izbiro); Esc se vrne na izbiro osi. |
| ![](img/10_4.png) | **Move** | Po izbiri kliknite prijemno točko, nato novo mesto, ali vpišite razdalja [Tab] kot + Enter (0 stopinj = desno). |
| ![](img/10_5.png) | **Linear pat.** | Linearni vzorec: izberite, kaj kopirate, kliknite prijemno točko, nato vpišite število [Tab] razdalja [Tab] kot + Enter ali kliknite, kam gre naslednja kopija. Število vključuje izvirnik. En Undo odstrani vse kopije. |
| ![](img/10_6.png) | **Circular pat.** | Krožni vzorec: izberite, kaj kopirate, kliknite točko osi, vpišite število (z izvirnikom) + Enter, da jih enakomerno razporedi po celem krogu, ali [Tab] kot, da jih razporedi na manjšem loku. |

## 2.9 Besedilo in oznake

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/10_7.png) | **Annotation** | Povlecite okvir (ali kliknite) in pišite, kot z orodjem za besedilo v programu Slikar. Višino besedila (mm) nastavite v vrstici nad okvirjem. Besedilo se prelomi pri širini okvirja; Enter začne novo vrstico. Okvir premikate ali spreminjate z robom in 8 ročicami. Klik izven okvirja, OK ali drugo orodje ga postavi; Esc ali Cancel ga zavrže. Postavljeno besedilo postane markiranje (gravirane črte). |
| ![](img/10_8.png) | **Markings** | Kliknite, kam gre oznaka, nato v plošči izberite: 1. oznako (U, V, križ +, križ x, osmerokotnik s poševnico; klik ali tipke 1 do 5), 2. pripis (neobvezno, na primer M8; Enter), 3. velikost: SMALL (polovica), MEDIUM (12 mm), BIG (dvakrat). Klik na velikost oznako postavi. Oznaka je centrirana na izbranem mestu, pripis je desno od nje, vse pa se takoj markira. Najprej jo pokaže črtkan predogled; Esc ali Back stopi nazaj; desni klik jo zavrže. |

## 2.10 Vloge črt

Ta orodja spremenijo, kaj stroj naredi s črto.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/ic_trace.png) | **Trace** | Markiranje se gravira, ne prereže. Kliknite črto ali povlecite okno, da jo označite; ponovno, da oznako odstranite. |
| ![](img/ic_open_cut.png) | **Open cut** | Odprt rez znotraj dela, brez vhoda in izhoda, s prebodom natanko na enem koncu. Kliknite črto ali povlecite okno, da jo označite; ponovno, da oznako odstranite. |
| ![](img/10_11.png) | **Hole** | Označi luknje, ki jih stroji, ki to zmorejo (na primer plazma), režejo počasneje. Na stroju z nastavljeno kompenzacijo lukenj (Settings > Machines) se označene luknje režejo v tem odstotku narisane velikosti, na primer 115 % da luknjo 23 mm iz risbe 20 mm. |
| ![](img/11_1.png) | **Common cut** | Del z obkljukanim Common cut si lahko vsako ravno črto obrisa deli s sosednjim delom (prikazano modro). To orodje naredi obratno: kliknite črto ali jih nekaj zajemite z oknom, da jih izločite (režejo se same, črtkano); ponoven klik jih vrne. Luknje in loki nikoli niso skupni rez. |
| ![](img/11_2.png) | **Color lines** | Pobarva črte z barvo iz vaših seznamov barv, kar določi njihovo operacijo: rezalna kontura, markiranje ali odprt rez (natančne barve HEX in AutoCAD, katerikoli odtenek, sive). En vnos v seznamu je No common cut. |

## 2.11 Preverjanje geometrije

Deli iz datotek se preverjajo ves čas. Plošča navaja težave (odprte konture, sekajoče se konture, zlepke in podobno) z oblački na risbi. Nekaj preverjanj, ki jih je dobro poznati:

- No cutting outline: risba, katere črte so vse markiranje ali odprt rez, je označena in se ne obdela.

- Contours cross each other: prava presečišča (osmica, luknja čez rob) so najdena; tanko prekrivanje v ostrem vogalu ne.

- Arc with the same start and end: poln krog, narisan kot lok; Remove ga odstrani.

- Splines (zlepki) preprečijo obdelavo: seznam del označi (na primer splines (4)) in Process all ga izpusti, dokler jih **To polyline** ne pretvori v črte in loke znotraj tolerance, nastavljene v Settings > Rules > Import rules > Splines to polyline (0,001 do 1 mm, privzeto 0,1 mm). Undo vrne zlepke.

- Contour inside a hole (kontura v luknji, pogosto dvakrat narisana luknja, na primer krog 10 mm, ki ostane v utoru 10 mm): **Remove** jo odstrani. Do takrat seznam del označi in Process all ga izpusti.

- Loose ends: vsaka reža ali previs je naveden z velikostjo in gumbom Close, Trim ali Erase; Fix all under 1 mm popravi vse majhne naenkrat.

- Save as remnant: shrani obris risbe (največjo zaprto rezalno konturo, z zaprtimi konturami znotraj kot luknjami) kot ostanek, po pogovornem oknu za ime, material, debelino, število kosov in opombo.

- Save to list: poimenuje nedokončan del in ga pusti čakati v seznamu uvoza.

- Pri delu, narisanem v Import 2D, stanje nadomesti zelen gumb CHECK; preverjanje med risanjem ne teče. Process ga potrebuje.

Tu so prikazana tudi pravila gnezdenja dela (na primer samo 180 stopinj in brez zrcaljenja za razvoj iz 3D).

## 2.12 Lastnosti in obdelava

- Properties na vrhu seznama Import 2D: nastavite material in debelino, ki prideta samo iz tehnoloških tabel vaših strojev, projekt, opis in pravila gnezdenja (zasuki, Mirror, Filler, Common cut). Vsak del mora pripadati projektu.

- Check lines pod Properties preveri cel seznam; Process all shrani vse dele, ki so pripravljeni. Če projekt ni nastavljen, to pove namig pod gumbom, polje Project pa je označeno, tako kot Material in Thickness. Nov projekt, vpisan v polje Project, se shrani z **Enter** (ali Save new project); pri projektu, ki še ni shranjen, se polje Process odpre samo.

- Če del z istim projektom in imenom že obstaja, izberete, ali ga zamenjate; naloge, ki uporabljajo starega, ga obdržijo. Prejšnje verzije dela lahko pozneje obnovite.

- Zapiranje zavihka New part z nečim narisanim vpraša: Discard, Cancel, Add to the list ali Process.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/11_3.png) | **Process** | Shrani odprt del v bazo (njegov zavihek se zapre). Kot tukaj je siv, dokler del ima težave. |

# 3. 3D Extractor

![3D Extractor: seznam delov STEP, 3D del in njegov razvoj drug ob drugem, desno plošča dela.](img/12_1.jpg)

## 3.1 Kaj naredi

3D Extractor iz pločevinastih delov v datotekah STEP naredi razvoje in jih pošlje v Import 2D. Prebere dele in sestave STEP, najde pločevinaste dele, jih razvije po pregibih ter prikaže 3D del in njegov razvoj drug ob drugem. Od tu se v bazo ne shrani nič: končni razvoj gre v Import 2D, kjer se preveri in obdela kot vsak drug del.

## 3.2 Uvoz datotek STEP

- Uporabite Folder ali STEP files na seznamu ali spustite datoteke STEP na seznam 3D Extractor. Datoteke, spuščene drugam, niso sprejete; seznam se odpre z obvestilom. Datoteke se berejo v brskalniku.

- Vsako telo postane del v seznamu z imenom in količino. Pri sestavu je količina število, kolikokrat je del v njem uporabljen.

- Deli so razvrščeni v skupine Sheet metal, Surfaces, Tubes, Profiles, Other parts in Hardware, iskalno polje pa jih najde po imenu. Vrsta dela se presodi po njegovi lastni obliki in velikosti, zato ni odvisna od tega, kako je del postavljen v modelu. Dvoklik na del ga odpre.

- Hide hardware je privzeto vklopljen. Vijaki, matice, podložke, zatiči in podobno so najdeni po imenih (bolt, screw, nut, washer, številke DIN, ISO, EN, M8x20 in podobno) in po obliki.

- Barve in materiali se preberejo iz datoteke STEP, kjer jih ta vsebuje. Material, naveden v datoteki, postane material dela, ko ga vaše tehnološke tabele poznajo. Sicer plošča pokaže, kaj piše v datoteki, z gumbom use it.

- Gumb v levem stolpcu odpre del, ki ste ga imeli nazadnje odprtega, ali prazen zaslon, dokler ne spustite datoteke STEP. Zavihki 3D delov imajo oznako 3D.

## 3.3 Cevi in profili

Cevi (okrogle, kvadratne in pravokotne) in profili (kotniki, ploščati profili, okrogle palice in podobno) so v lastnih skupinah s prerezom in dolžino, na primer 48.3 x 2.6 - L 1200. Režejo se na dolžino, ne na laserju, zato se ne razvijejo: plošča pokaže Cut to length, Send to Import 2D pa je onemogočen. Unfold anyway enega vseeno razvije, ko njegov razvoj potrebujete.

![Cev: navedena pod Tubes s prerezom in dolžino, nerazvita, z gumbom Unfold anyway.](img/13_1.jpg)

## 3.4 Zaslon

Odprt del pokaže Part (3D) in njegov Flat pattern (razvoj) drug ob drugem, desno pa ploščo.

| Dejanje | Kako |
|---|---|
| **Vrtenje 3D dela** | Vlecite z miško. |
| **Premik 3D dela** | Vlečenje z desnim ali srednjim gumbom ali Shift + vlečenje. |
| **Povečava** | Kolesce miške, povečuje okoli kazalca. Razvoj ima tudi gumbe + / - in Fit. |
| **Prikaži vse** | Dvoklik srednjega gumba (kolesca): 3D pogled znova pokaže cel del; razvoj naredi Fit. |
| **Pogled na ploskev** | Dvoklik na ploskev ali Face view. |
| **Premik razvoja** | Vlecite ga (med merjenjem z desnim ali srednjim gumbom). |
| **Povečava enega podokna** | Kliknite puščico v naslovu podokna. Drugo podokno se zloži v ozek trak; klik na trak ju znova postavi drugo ob drugo. |

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/13_2.png) | **Solid / wireframe** | V naslovu podokna Part. Preklaplja med polnim delom in žičnim modelom; robovi za delom so v žičnem modelu črtkani. Osvetljen pomeni žični model. |
| ![](img/13_3.png) | **View** | V naslovu podokna Part. Odpre možnosti pogleda: debelina robnih črt in barve ploskev: Unfold (privzeto), STEP file (barve iz datoteke) ali Material (barva po materialu). Izbira se zapomni. |

## 3.5 Podatki o pločevini

Za pločevinast del plošča pokaže najdeno debelino, število pregibov (gor in dol), velikost razvoja, faktor K (dodatek za pregib uporablja notranji polmer + K x debelina) in tabelo pregibov s kotom, UP ali DOWN, notranjim polmerom in dolžino. Razvoj je vedno položen z zgornjo stranjo navzgor in po potrebi zrcaljen; razvoj krivljenega dela se pri gnezdenju nikoli ne zrcali (oznake pregibov bi bile spodaj). Stene, spojene v ostrih vogalih in ne čez pregibe, se ne razvijejo: plošča pove, koliko jih je in da jih združi **Stitch faces**. Mode izbere Sheet metal (razvoj po pregibih) ali Stitch faces (3.6).

Krivulje, ki so v datoteki iz številnih kratkih črt (okrogli razbremenilni izrezi čez pregibe, rezi skozi pregib), se združijo v črte in loke znotraj tolerance Splines to polyline (Settings > Rules > Import rules, privzeto 0,1 mm), da stroj v vogalih ne dela tisočev drobnih premikov. Privzeti faktor K profila Standard je 0,25.

## 3.6 Izbira načina razvoja

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/14_1.png) | **Fixed face** | Kliknite ravno ploskev, od katere se razvija. Če je ne izberete, se uporabi največja ravna ploskev. |
| ![](img/14_2.png) | **Top side** | Kliknite ploskev na strani, ki na stroju leži zgoraj. Če je ne izberete, se za zgornjo vzame notranja stran večine pregibov. |
| ![](img/14_3.png) | **One face** | Kliknite eno ravno ploskev. Njen obris z luknjami postane razvoj, kakršen je, pripravljen za pošiljanje (Stitch s to eno ploskvijo). |
| ![](img/14_4.png) | **Stitch** | Za površinske modele in dele, narisane z ostrimi vogali. Kliknite ravne ploskve eno ob drugi (ponoven klik eno odstrani). Prva ostane; vsaka naslednja se položi ravno čez rob, ki ga deli z eno od prej izbranih. Top side: Turn over ali Auto. Compensate: No (ploskve, kakršne so, privzeto); Top side ali Bottom side (ploskve so ta stran pločevine in vsak pregib dobi dodatek, zmanjšan za odmike iz debeline, notranjega polmera in faktorja K); Direct (ploskve so zgornja stran in pri vsakem pregibu navzdol se debelina odšteje na obeh ploskvah). Kompenzacija, ki bi s ploskve odvzela več, kot je ta široka, je javljena: preverite debelino. Izbrati je mogoče tudi okrogle ploskve: cev se razvalja (okrogla cev se odpre na šivu, luknje in utori v njej se izrežejo); s Compensate se okrogla ploskev položi na nevtralni polmer pregiba. |
| ![](img/14_5.png) | **Add edge** | V načinu Stitch (tudi v plošči pod Added edges: Add, Del, Clear). Kliknite dve točki na obrisu ravne ploskve in ta se razdeli po črti med njima (zeleno). Vogali in sredine robov se lovijo; s pritisnjeno tipko Ctrl je druga točka pravokotno na rob pod kazalcem. Dodan rob je šiv (rez), zato se cev tam odpre. Klik vzdolž obstoječega roba (njegova konca) naredi ta rob šiv (rdeče črtkano); isti dve točki ga znova sešijeta. Del nato s klikom izbriše en dodan rob. Seams > Clear odstrani šive. |

## 3.7 Ogled in merjenje

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/15_1.png) | **Face view** | Obrne pogled naravnost na ploskev. Kliknite orodje in nato ploskev, ali dvokliknite ploskev. |
| ![](img/15_2.png) | **Measure 3D** | Kliknite ravno ploskev, okroglo ploskev, rob, luknjo (v njej ali na njenem robu) ali vogal; nato drugo. Ena izbira pove, kaj je (dolžina roba, premer luknje, vogal X Y Z). Dve izbiri dasta razmik med vzporednima ploskvama (debelina, utor, stopnica), kot med ploskvama, razdaljo med luknjama (os do osi ali soosni in kako daleč vzdolž, steno med njima, oba premera) ali razdaljo vogala, roba ali luknje od ploskve. Kazalec sveti rumeno, izbire oranžno. Plošča pokaže 1. in 2. izbiro s CLEAR, rezultat v velikem okencu ter dX dY dZ v okencih za kopiranje. |
| ![](img/15_3.png) | **Measure 2D** | Dva klika na razvoj. Vogali, središča lukenj, sredine ravnih robov ter konci in sredine pregibnih črt se lovijo; sicer se lovi katerakoli točka na črti. Vsaka meritev ostane na razvoju do **CLEAR** (spodaj levo). Measure 2D se vklaplja in izklaplja samostojno, zato je lahko vklopljen skupaj z Measure 3D za primerjavo; Esc izklopi oba. |

## 3.8 Luknje, oznake pregibov, folija in smer valjanja

To so razdelki plošče dela pod podatki o pločevini.

| Razdelek | Kaj naredi in kako ga uporabite |
|---|---|
| **Holes** | Navede okrogle luknje razvoja po velikosti (premer, koliko). Vsaka velikost je lahko Cut ali navoj (M2 do M24). Luknja z navojem se ne reže: majhen markiran križ jo označi za vrtanje in rezanje navoja, z navojem ob njem (na primer M8). Luknje velikosti svedra za navoj (6,8 mm za M8, 8,5 mm za M10 in tako naprej, metrični grobi navoj) dobijo navoj samodejno in oznako 'probably'; vsako velikost lahko spremenite. Oznake gredo v Import 2D kot markiranje in v izvoženi DXF na sloj THREAD. Križ in besedilo sta privzeto 15 mm, kar nastavite v razdelku Holes. |
| **Bend marks** | Označi pregibne črte na zgornji strani, samo pri pregibih UP: dolge 20 mm, 2 mm od obeh koncev (nastavljivo), kot Trace (privzeto), Open cut ali None. |
| **Angle, UP** | Off, Shown (samo na zaslonu) ali Engraved. Engraved markira oznako vsakega pregiba (na primer 60 deg UP) ob pregibni črti, v enočrtni pisavi, privzeto visoki 6 mm (pri kratkih pregibih manjši, da se prilega). V Import 2D gre kot markiranje, v izvoženi DXF pa na sloj BEND_TEXT. |
| **Foil / finish** | Foil / finish on the top side (folija ali obdelava na zgornji strani): del se pri gnezdenju nikoli ne zrcali. |
| **Grain** | Smer valjanja: None, X ali Y. Razvoj s smerjo vzdolž Y se zasuče za 90 stopinj, da poteka vzdolž table; gnezdenje ga nato vrti le za 180 stopinj. |
| **Profile** | Profil hrani nastavitve za kupca ali kot standard delavnice: faktor K, faktorje K po materialu in debelini, oznake pregibov, oznake kotov, privzeto folijo. Izberite ga v seznamu ob Profile ali uporabite Edit.... Profili so zaenkrat shranjeni v tem brskalniku. |

Smer valjanja in folija potujeta z delom. V obdelavi (Process) sta prikazani kot majhni ikoni ob velikosti dela, del s smerjo valjanja pa ima tri rjave črtkane črte vzdolž smeri. Te črte so samo prikazane; nikoli se ne režejo, markirajo ali zapišejo v NC program.

## 3.9 Ime, število kosov in material

Na vrhu plošče dela nastavite ime (Name) in število kosov (Pieces). Uporabite lahko tudi svinčnik v vrstici seznama ali F2. Ob številu kosov je Material dela, izbran med materiali vaših tehnoloških tabel (ali vpisan). Gre z delom v Import 2D, uporabi se namesto materiala iz Properties in izbere faktor K profila za ta material. Če je prazen, se uporabi material iz Properties v Import 2D. Material iz datoteke STEP je ponujen le, ko ga je mogoče uporabiti, torej ko je material tehnoloških tabel.

## 3.10 Pošiljanje v Import 2D in izvoz

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
|  | **Send sheet metal to Import 2D** | Zelen gumb na vrhu seznama: pošlje vse pločevinaste dele, ki še niso bili poslani. Številka v oblačku jih šteje. |
| ![](img/16_1.png) | **Send to Import 2D** | V vrstici z orodji: pošlje odprt del in ga pusti v seznamu 3D Extractor. Če del pošljete znova, nadomesti tistega, ki čaka v Import 2D. |
|  | **Send to Import 2D (plošča)** | Pod Name in Pieces: pošlje ta del z imenom, številom kosov in materialom ter ga odstrani s seznama; odpre se naslednji del v seznamu. Priročno za pregled seznama del za delom. |
| ![](img/16_2.png) | **Export to DXF** | Izvozi razvoj kot DXF, s celimi pregibnimi črtami na sloju BEND in oznakami na BEND_MARK. |
|  | **Open in 3D Extractor** | V Import 2D, pri delu, ki je prišel od tu: vrne se na njegov 3D del. |

- V Import 2D ima razvoj oznako 3D s količino, ki se shrani z delom.

- Najdena debelina, folija (brez zrcaljenja) in smer valjanja (samo 180 stopinj) se za ta del uporabijo namesto nastavitev Properties seznama.

- Številka na gumbu Import 2D šteje dele, ki čakajo na obdelavo.

# 4. New job (nova naloga)

![Naloga, odprta v razdelku Work parts: levo uvoženi deli, na sredini seznam delov naloge in zaloga.](img/17_1.jpg)

## 4.1 Kaj naredi

Naloga je skupek delov, ki jih je treba izrezati iz izbranega materiala na tablah. New job odpre zavihek naloge. Ime je predlagano iz vaših imen nalog (Settings > Personal) in naslednje proste številke ter iz lastnega imena izbranega stroja, če ste ga nastavili. V strežniški različici naloge, ki je odprta na drugem računalniku, ni mogoče znova odpreti; GNEZDO pove, kdo jo ima odprto. Orodna vrstica naloge ima pet razdelkov, ki sledijo delu po vrsti:

| Gumb | Razdelek | Čemu je namenjen |
|---|---|---|
| ![](img/17_2.png) | **Work parts** | Izbira delov, količin, materialov, debelin in tabel na zalogi. |
| ![](img/17_3.png) | **Automatic nest** | GNEZDO razporedi dele na table; rešitve lahko primerjate. |
| ![](img/17_4.png) | **Manual nest** | Ročno razporejanje ali popravljanje gnezda. |
| ![](img/17_5.png) | **Process** | Rezalna pot, vhodi, ostanki, simulacija in NC program. |
| ![](img/17_6.png) | **Report** | Poročilo gnezda in poročilo o stroških. |

Klik na razdelek odpre njegova orodja v orodni vrstici; puščica levo od odprtega razdelka ga zapre (ali Esc). Vsak odprt zavihek naloge si zapomni, na katerem razdelku je bil, v Manual nest pa tudi, katera tabla je bila odprta. Razdelki se odprejo na vseh tablah (Work parts, Report, Automatic nest) ali na eni tabli (gumb EDIT / VIEW na tabli; Automatic nest se, tako kot BACK, vrne na vse table). Manual nest in Process ohranita pogled, kakršen je.

## 4.2 Work parts

Seznam delov naloge vsebuje vse dele naloge: ime, material, debelino, zahtevano količino, zgnezdeno količino in največjo količino. Dele povlecite iz plošče Parts na levi ali jih izberite in pritisnite Add to nalogo. V Stock izberite velikost table in pritisnite Add; Job part list doda celo tablo za vsak material in debelino delov (tudi ko je na zalogi že ostanek ali tabla iz DXF tega materiala). Brez zaloge Automatic nest te table doda sam in začne, o tem pa izpiše obvestilo. Ko odprete Manual nest z zalogo, a brez rešitve, se zaloga razporedi kot prazne table, pripravljene za dele (ena tabla na vrstico zaloge, neomejena enkrat), zato za začetek Add sheet ni potreben.

- Seznama Material in Thickness ponujata, kar ima stroj naloge v tehnološki tabeli, ne le tega, kar uporabljajo deli v bazi. Thickness navaja debeline, ki jih ima tabela za material tega dela.

- Material in debelina sta zaklenjena, dokler je del na tablah katerekoli rešitve.

- Odstranitev zgnezdenega dela najprej vpraša in odstrani njegove kose s tabel. Tabla, ki ostane prazna, ostane, da jo lahko znova ročno zapolnite.

- Dela brez nastavljene zahtevane količine ni mogoče vleči v Manual nest; ploščica pove, zakaj.

- V strežniški različici Send to job... na plošči Parts pošlje izbrane dele v nalogo.

- **Add from Remnant** odpre shranjene ostanke za izbiro enega ali več: najprej samo tiste z materiali in debelinami naloge (**Job materials only**), iskanje po imenu, materialu ali opombi. Vsak gre na zalogo z obliko, velikostjo, materialom, debelino in številom kosov, zasukan za 90 stopinj, če se le tako prilega stroju. Ostanek, ki je že na zalogi te naloge, je označen **In stock**. Ostanek na zalogi druge shranjene naloge je rezerviran zanjo: pokaže **In** in ime naloge in ga ni mogoče izbrati. Ko je njegova tabla označena kot izrezana, se ostanek porabi (8. poglavje).

## 4.3 Automatic nest

![Automatic nest: table rešitve Fast in plošča Solutions s Solution info.](img/18_1.jpg)

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/18_2.png) | **Fast** | Hiter rezultat: približno 30 s do 1 min (pri velikih nalogah dlje). |
| ![](img/18_3.png) | **Thorough** | Približno 3 min, za manj in bolj polne table. Na strežniku tečeta dve gnezdenji vzporedno, obdrži se boljše. |
| ![](img/18_4.png) | **Custom** | Čas nastavite sami ali pa teče, dokler ga ne ustavite, in obdrži najboljšo razporeditev do tedaj. Konča se v nastavljenih minutah. Ima polje Common cut (glejte 4.4) za združevanje kopij po skupnih rezalnih črtah: kratki poskusi (vsak vsaj 15 s) najprej določijo velikost blokov, Solution info pa pove, ali je bil skupni rez uporabljen, ali zakaj ne (na primer ko je gnezdenje brez blokov potrebovalo manj tabel). |

Med gnezdenjem ga Stop and keep konča z najboljšo razporeditvijo do tedaj. Rezultat je prikazan kot ena ali več rešitev s statistiko izkoristka materiala, da jih lahko primerjate. Plošča Solutions ima zavihke Solution info, Nest info in Parts info, pod tabelo pa gumb Export solution to DXF (ko je gnezdenje končano). Izvoz vsebuje tudi pomožne črte vseh delov (sloj AID) in kote (sloj DIM). Neuspela rešitev ne zaklene materiala dela. Fast, Thorough in Arrange delov nikoli ne združijo s skupnim rezom; to naredi le Custom z obkljukanim poljem Common cut. Stop and keep traja približno 10 s.

- **Zadnja tabla** (ali edina) je zložena v najmanjši pravokotnik pri izhodišču 0,0 stroja, da ostane preostanek table uporaben v obe smeri. Privzetek nastavite v Settings > Rules > Nesting rules > Last sheet: **Smallest box at 0,0**, **Shortest along X** ali **Shortest along Y**.

- Na plošči Solutions ima okence zadnje table spustni seznam s pravilom, s katerim je bila zgnezdena, in gumb za **osvežitev**. Izberite drugo pravilo in osvežite: samo ta tabla se zgnezdi znova s strategijo rešitve, ostale table ostanejo. Ponoven klik na gumb jo ustavi (najboljša razporeditev do tedaj se obdrži, če se prilegajo vsi deli). Če se vsi deli ne prilegajo, tabla ostane, kakršna je bila. Razporeditev, ki jo je tabla že imela, se vrne takoj, ko znova izberete njeno pravilo, zato lahko pravila primerjate. Deli, zaklenjeni v Manual nest, ostanejo na mestu.

- Okence vsake table pokaže material in debelino table ob njenem imenu (na primer Sheet 3 · S355 10 mm).

- Ponovno gnezdenje na zgnezdeni rešitvi s tablami na zalogi z določeno količino postavi manjkajoče dele najprej v prosti prostor že zgnezdenih tabel, na novo tablo pa le tisto, kar se tja ne prilega.

- Vsaka razporeditev se preveri. Ko so deli bližje od razmika med deli, se gnezdenje samo zažene znova z večjim razmikom (takrat traja približno dvakrat dlje). Razporeditev, ki ne prestane preverjanja, se nikoli ne uporabi: osvežena tabla ostane, kakršna je bila, in pove zakaj.

## 4.4 Manual nest

![Manual nest na eni tabli, desno deli naloge kot ploščice.](img/19_1.jpg)

Manual nest je delovni prostor za ročno postavljanje delov. Deli naloge čakajo kot ploščice ob tabli: ploščica je zelena od zahtevane do največje količine, rdeča pod in nad tem, čez največjo količino pa je ni mogoče vleči. Pri povečavi se tabla lahko premakne daleč čez robove. Klik na del ga izbere, Ctrl+klik ali okno izbere več delov. i ob imenu table odpre lastnosti table: velikost, vogal 0,0, razmike, material in debelino. Nova tabla vzame razmike iz vrstice tehnološke tabele stroja (Gaps: Parts, Sheet trim, Cutting: Kerf). Pri novi velikosti deli ostanejo, kjer so, merjeno od vogala 0,0, rezalna pot obdelane table pa se premakne z njimi.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/19_2.png) | **Add sheet** | Nova prazna tabla v zalogi in prikazani rešitvi, odprta v Manual nest. Najprej se odprejo njene lastnosti: ADD FROM REMNANT vzame shranjen ostanek, ADD FROM DXF vzame velikost in obliko iz datoteke DXF (delujeta tudi SVG in DWG). Ostanek ali tabla iz DXF se nikoli ne združi z enako tablo na zalogi. |
| ![](img/19_3.png) | **Mirror V** | Zrcali izbrane dele levo-desno. |
| ![](img/19_4.png) | **Mirror H** | Zrcali izbrane dele gor-dol. |
| ![](img/19_5.png) | **Arrange** | Izbrane dele (do 50) čim tesneje zgnezdi v prosti prostor: 1,5 s ali 3 s za več kot 20 delov. Druga kopija, zasukana za 180 stopinj, se poskusi postaviti ob prvo (trapezi in oblike L se zaskočijo). Blok skupnega reza premakne kot en kos. |
| ![](img/20_1.png) | **Stack V** | Kopije izbora vzdolž Y do roba ali naslednjega dela. |
| ![](img/20_2.png) | **Stack H** | Kopije izbora vzdolž X do roba ali naslednjega dela. |
| ![](img/20_3.png) | **Stack grid** | Vrstice in stolpci kopij izbora do robov ali drugih delov. |
| ![](img/20_4.png) | **Align edge** | Kliknite rob, ki ostane (rob dela ali table), nato rob dela, ki ga želite zasukati: zasuka se, dokler robova nista vzporedna. |
| ![](img/20_5.png) | **Common cut** | Dejanje, ne stikalo: izberite dele in ga pritisnite, kopije vsakega dela pa se združijo v najtesnejši blok (vrsta, mreža ali vsaka druga kopija zasukana za 180 stopinj), ki si deli označene črte, rezane enkrat, kjer se stikajo. Med enako tesnimi načini zmaga tisti vzdolž X ali Y. Trikotniki se združijo v kvadrate in v celo mrežo; šestkotniki naredijo pokončen blok (vsaka druga vrsta se zamakne nazaj). Kopije **enega dela** se razporedijo neposredno, **brez omejitve 50 delov**: mreža, ki sprejme vse kopije (dolge vrste vzdolž table; sicer polne vrste in ostanek kot svoja vrsta), ali vrste oziroma pari drug ob drugem, od vogala izbora, najbližjega 0,0, zasukani za 90 stopinj, če jih tako gre več. Ko se tam ne prilegajo, pove, koliko jih gre. Pri več delih omejitev 50 šteje kose po združitvi. Obvestilo pove, kateri deli niso bili združeni in zakaj. Del iz bloka odstranite tako, da ga povlečete ven. |

| Dejanje | Kako |
|---|---|
| **Zaklepanje** | Desni klik na del (ali izbor, v katerem je) ga zaklene na mestu ali odklene (Lock / Unlock). |
| **Kopiraj in prilepi** | Ctrl+C kopira izbrane dele; Ctrl+V obesi kopijo na kazalec, dokler je klik ne postavi (ne čez zahtevano ali največjo količino dela). |
| **Razveljavi / uveljavi** | Ctrl+Z in Ctrl+Y ali Undo in Redo v zgornji vrstici. Zaporedni premiki s puščicami se razveljavijo kot en korak. Esc počisti izbor. |
| **Premik in vrtenje s tipkami** | Privzete tipke: Numpad 5 ali puščica gor premakne gor, Numpad 2 ali dol navzdol, Numpad 1 ali levo levo, Numpad 3 ali desno desno, 1 mm na pritisk (ob držanju se ponavlja); Numpad 4 / 6 zasukata za 1 stopinjo, Numpad 7 / 9 za 45 stopinj. Premik se ustavi ob robu table (obrez), ne ob drugih delih: del lahko premaknete na drug del, ta pa nato sveti rdeče, obvestilo pod tablo pa šteje dele, ki se prekrivajo ali so preblizu. Tipke Numpad delujejo z vklopljenim ali izklopljenim Num Lock. Spremenite jih v Settings > Personal > Shortcuts; tipk Ctrl, Delete, Esc, Tab, Enter in črk A, C, V, Y in Z ni mogoče dodeliti dejanju v Manual nest. |
| **Pomožne črte** | Kliknite ravnilo X (ali vlecite z njega) za vodoravno pomožno črto, ravnilo Y za navpično; kliknite, kam gre, ali vpišite vrednost + Enter. Pomožne črte se lovijo na robove table in obreze. Pravkar postavljena ali premaknjena črta pokaže svojo številko z × spredaj: klik na × (ali desni klik na črto) jo odstrani. Črta ostane pri svoji številki na ravnilu, ko se velikost table spremeni. |
| **Lovljenje** | S pritisnjeno tipko Ctrl se vlečeni del lovi na razmik med deli. S pritisnjeno tipko za lovljenje skupnega reza (Shift, če je ne spremenite v Settings > Personal > Manual nest: move and turn keys) se označena črta skupnega reza ujame na črto drugega dela, oddaljeno za širino reza. |

## 4.5 Process

![Process po Auto cut: rezalna pot table, desno plošča Auto cut.](img/21_1.jpg)

Process iz gnezda naredi rezalno pot in NC program, tablo za tablo. Na tabli so prikazane rezalne in markirne črte delov; vhodi so zeleni, izhodi rdeči, prazni hodi črtkani, prebod je zelena pika, konec reza brez izhoda pa rdeča pika. Puščice smeri vzdolž reza in praznih hodov vklopite ali izklopite v Settings > Personal > Cut path. Dele, ki še niso obdelani, lahko še premikate; in pokažejo svoje markirne črte in odprte reze; obdelani deli ostanejo na mestu (za premik izbrišite rezalno pot). Orodja v vrstici sledijo delu: najprej Auto cut, na koncu Process del.

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/21_2.png) | **Auto cut** | Izračuna rezalno pot. Izberite Select mode: Multi sheet (vse table; novo nalogo najprej shrani), Selected sheet, Selected parts (pritisnite SELECT in klikajte dele v vrstnem redu rezanja; vrstni red spremenite z vlečenjem ali puščicami; polje za markiranje pri vsakem delu), Trace ali Cut internal. PROCESS nato naredi markiranje, luknje, nato obris; najprej dele v luknjah drugih delov; velike dele na koncu; nato pravilo poti (od spodaj navzgor, z leve na desno, z desne na levo, od zgoraj navzdol, najkrajša razdalja, od najmanjšega do največjega). Vhodi pridejo iz Leads and cutting in tehnološke tabele in se preverijo glede na sosednje dele in rob table; plošča javi premaknjene ali skrajšane vhode in rdeče opozori na tiste brez prostora. **Cut internal** reže samo notranjost izbranih delov (luknje, okna, markiranje in odprte reze) v izbranem vrstnem redu, za del, katerega obris je rob table, ali za pozabljene luknje na že izrezanih delih; vsak drug način začne pot table od začetka. Ostale izbire plošče so opisane pod tabelo. |
| ![](img/21_3.png) | **Manual cut** | Pritisnite SELECT, nato klikajte konture v vrstnem redu rezanja (tabla brez rezalne poti se najprej obdela, s pravilom, nazadnje izbranim v Auto cut). Seznam jih hrani v tem vrstnem redu (spremenite ga z vlečenjem ali Up / Down; ponovno kliknjena kontura zapusti seznam). PROCESS uveljavi vrstni red. Obris dela ne more biti pred njegovimi luknjami, markiranjem ali odprtimi rezi. |
| ![](img/21_4.png) | **Break cut** | Prekinjen rez je vhod z negativnim razmikom: rez se ustavi prej in pusti mostiček, da del ostane v tabli. ADD NEW + APPLY obesi oblaček BC na kazalec; spustite ga na obris. Z Manual gap distance selection dva oblačka označita, kje se rez ustavi (1) in kje znova začne (2). MODIFY EXISTING: kliknite vhod ali oblaček, spremenite vrednosti, APPLY. MOVE premakne oblaček. Keep the original lead in / out obris razreže na kose. RESET: kliknite del (ali njegovo črto). |
| ![](img/21_5.png) | **Micro joint** | Kratka nerezana mesta vzdolž konture, brez vhoda in izhoda. Dolžina in ponovni začetek prideta iz tehnološke tabele in ju lahko spremenite v plošči. Načini: MANUAL (klik na konturo), CORNERS, SIDES, OPPOSITE SIDES X / Y, OPPOSITE CORNERS X / Y. **Keep the original lead in / out** (vsi načini): kontura obdrži svoj vhod in mostički se dodajo (Corners in Sides 3, načini Opposite 2; mostiček Opposite na mestu vhoda ga nadomesti); izklopljeno se rez začne pri mostičku. Oblačke MJ1, MJ2 ... lahko izberete in spremenite; DELETE enega odstrani. RESET vrne vhode samodejnega reza: kliknite del (ali njegovo črto). |
| ![](img/22_1.png) | **Inline cut** | Leteči rez za mreže delov na tanki pločevini: stranice, ki ležijo v liniji, se režejo v prehodih čez tablo, najprej vzdolž X, nato vzdolž Y (ali najprej Y). Nastavite širino koridorja, zalet in prebod (Quick, Normal ali None). INLINE CUT uveljavi; RESET se vrne na samodejni rez. |
| ![](img/22_2.png) | **Common pierce** | Ena luknja za prebod v odpadu za obrise več delov; ostali začnejo v njej s hitrim prebodom, vsak s svojim vhodom. SELECT dele in JOIN, ali PLACE točko v odpadu in pridružijo se vsi obrisi, katerih vhod se začne znotraj polmera. Vhode lahko omejite na Any side / Left / Right. Z **To the corner** dobi vsak pridružen obris izhod dolžine Common pierce Lead-out iz vrstice tehnološke tabele, v liniji z zadnjim robom, kjer to ostane stran od delov. MOVE in DELETE spremenita ali odstranita točko preboda (oblaček CP). |
| ![](img/22_3.png) | **Lead in / out** | Kliknite vhod (ali njegov obris ali luknjo), da ga izberete. MOVE: kliknite vhod, nato novo mesto na isti konturi (znotraj 3 mm od ostrega vogala pristane na vogalu; vogalna vrsta vhoda gre na najbližji ostri vogal znotraj 25 mm). Izberite vrsto vhoda, nastavite vrednosti na sliki in pritisnite APPLY. RESET vrne vrsto samodejnega reza; DELETE jo nastavi na 0 / 0. Stikalo izbere samo ta del ali vse kopije na tabli. |
| ![](img/ic_corner_loop.png) | **Corner loop** | Ročne zanke na delih obdelane table: v ostrem vogalu gre rez naprej čez vogal, naredi zanko v odpadu in se vrne vzdolž naslednjega roba, zato vogal ostane oster. SELECT, nato kliknite dele (ponovno: odstranjeni). Izhod, polmer in vhod vpišete na sliko; začnejo z vrednostmi Loop corners iz vrstice tehnološke tabele ali 3 / 2 / 3 mm. APPLY postavi zanko v vsak prost oster vogal obrisov in lukenj izbranih delov, kjer je prostor (nikoli v vogal vhoda, v drug del ali čez tablo). RESET vrne, kar je naredil Auto cut; DELETE zanke odstrani. Stikalo: samo izbrani deli ali vse kopije na tabli. Zanke, postavljene tu, so ročne spremembe: ponovna obdelava table vpraša, ali jih obdržite. |
| ![](img/22_4.png) | **Movement** | Ureja prazne hode. SINGLE POINT: kliknite prazen hod, nato točko, skozi katero naj gre. MULTIPOINT: kliknite prazen hod, nato njegove točke eno za drugo in zaključite na vhodu; zaključek na drugem vhodu spremeni vrstni red rezanja. DELETE POINT odstrani točko. STRAIGHT RAPIDS odstrani vse točke table. |
| ![](img/22_5.png) | **Remnant** | Izračuna preostali material. Načini: TRIM (grob obris delov), RECTANGULAR (rez čez celo tablo in drugi do njega, vzdolž X ali Y), SKELET (okoli delov na najmanjši razdalji). Orodja: CUT V / CUT H (ročni rez od roba do roba; blizu vogala črte ostanka modri krog in črtkana črta pokažeta rez točno skozi ta vogal) in DELETE CUT; delujejo tudi s tabel drugo ob drugi in odprejo kliknjeno tablo. Ime ostanka gre v njegov največji odprt del. Ostanki se imenujejo REM_*S* (1 = največji); SAVE shrani obkljukane v skladišče ostankov, DISCARD jih označi kot odpad. |
| ![](img/22_7.png) | **Post process** | POST PROCESS SELECTED SHEET in POST PROCESS ALL SHEETS zapišeta eno NC datoteko na tablo s postprocesorjem stroja, poimenovano po imenu programa stroja (Settings > Machines > NC output), v njegovo mapo NC ali kot prenos. Tabla potrebuje rezalno pot in vrstico tehnološke tabele za svoj material in debelino. Polje Pre-pierce lahko za to tablo preglasi tabelo. Z vklopljenim predprebodom se tabla, katere prvi deli so bili obdelani ročno (Selected parts), zapiše kot dva programa, A in B (JOB_2A in JOB_2B), vsak s svojim prehodom predpreboda: zaženite A, nato B z istim izhodiščem 0,0. Post process se ustavi in navede del pri vhodu v tehnološki tabeli, krajšem od širine reza, pri obrisu s prebodom na lastni črti, pri sekajočih se konturah ali pri delu, ki bi bil izrezan za luknjo, v kateri leži. RESTART HELP (če je za stroj omogočen) pokaže, kje program ponovno začne konturo, ki jo kliknete. |
| ![](img/22_8.png) | **Simulation** | Predvaja rezanje table: deli ohranijo barve, dokler niso izrezani, nato postanejo prosojni. PLAY / PAUSE, STOP, drsnik predvajanja, kontura nazaj / naprej, hitrost 1x do 100x in kaj se trenutno reže. Časi pridejo iz hitrosti in časa preboda v vrstici tehnološke tabele. Predprebod se predvaja kot prvi prehod. |
| ![](img/22_6.png) | **Process del** | Delete remnant, Delete cut path, Delete process (oboje), Delete process all (vse table) in Delete selected (klikajte dele, da jim odstranite rezalno pot). Najprej vpraša; UNDO DELETE vrne zadnje brisanje, dokler je tabla nespremenjena. Brisanja imajo tudi svoje tipke in polja v menijih (Settings > Personal > Shortcuts, zavihek Job): delujejo takoj, brez panela in brez vprašanja, tudi v Manual nest (na odprti tabli ali tisti, izbrani med tablami), **Undo the last delete** pa zadnje brisanje vrne. Privzeti meni **Sheet** (X) ima Delete process, Delete cut path, Delete remnant, Undo delete, Fit view in **Auto cut, last settings**: Auto cut z nastavitvami, kot so v panelu, po še eni tipki: A vse table, S odprta ali izbrana tabla, Esc (ali katerakoli druga tipka) prekliče. Deli, spremenjeni ročno, obdržijo spremembe; posel, ki še ni bil shranjen, se najprej shrani. |

### Izbire Auto cut

- **Loop corners** (polje): zanke v ostrih vogalih obrisov (25 do 145 stopinj), kjer je prostor, z izhodom, polmerom in vhodom iz skupine Loop corners v vrstici tehnološke tabele. Zanka, manjša od širine reza, se ne naredi; polje to pove.

- **Round corners** (stolpca Radius in Tip radius v tehnološki tabeli; 0 ali prazno: izklopljeno): ostri vogali obrisov in lukenj se zaokrožijo z majhnim lokom, da glava obdrži hitrost; konica pod 5 stopinj se odreže toliko nazaj, kot zahteva zaokrožitev s Tip radius. Ne pri vhodu, reži, zanki, skupnem ali letečem rezu.

- **Common cut** izbere, kako se režejo bloki skupnega reza (sivo, ko jih tabla nima). **GRID**: luknje, nato ravne črte čez cel blok, na koncu njegov obris. **SNAKE** (privzeto): vrsto za vrsto, luknje vrste, nato ena pot skozi vrsto, ki dele sprošča enega za drugim, naslednja vrsta pa nazaj v drugo smer. Tudi trikotniki, šestkotniki in drugi deli z ravnimi stranicami gredo vrsto za vrsto: luknje vrste, njen bližnji rob, nato črte znotraj vrste (cik-cak, ki sprošča dele na bližnji strani enega za drugim), na koncu pa črta, ki jo vrsta deli z naslednjo, ki sprosti ostale. Vrsta pravokotnih trikotnikov, združenih v kvadrate, je ena pot: vzdolž spodnjega roba, gor ob strani, diagonala in gor čez vrsto, gor ob daljni strani, nazaj vzdolž zgornje črte. Nič se ne odreže od table, preden so izrezani njegovi deli, in vsaka pot se začne v že izrezani reži, kjer se da (šestkotniki potrebujejo približno eno pot vsak). Vrste sledijo pravilu **Path generation rule**: Bottom to top reže vrste od spodaj navzgor, Left to right stolpce od leve (Top to bottom in Right to left enako); pri Shortest distance ali Smallest to biggest vrste potekajo vzdolž daljše stranice bloka, od mesta, kjer je glava. Pri GRID gredo tudi skupne črte po vrstnem redu pravila. Bloki delov z zaobljenimi ali posnetimi vogali se režejo kot Grid. Razdelek pove, koliko je blokov in delov. Skupne črte se režejo na reži, kot je zgnezdeno (brez kompenzacije krmilja).

- Pravilo rezanja, Loop corners, Common cut ter možnosti Common pierce in Inline cut se **shranijo z nalogo**: kdorkoli jo obdela naslednji, dobi enako.

- **Vrstni red**: markiranje, luknje, nato obris. Del, ki leži v luknji drugega dela, se vedno izreže pred to luknjo, tudi pri Selected parts (vzame se zraven) in Manual cut (vrstni red, ki to krši, je zavrnjen).

- **Vhodi obrisov** gredo na mesto vhoda (vogal pravokotnika, privzeto spodaj desno), ko obris pride znotraj 25 mm od njega: raven vhod v ostrem vogalu, vhod pod 90 stopinj na polmeru ali robu. Vhod, ki se ne prilega, se najprej skrajša na mestu (75 %, nato 50 %, nikoli manj), nato premakne na naslednji ostri vogal. Prebod ostane vsaj pol obreza table od roba table. Vogal s topim kotom (nad 135 stopinj), kjer se raven vhod ne prilega, dobi vhod in izhod pod 45 stopinj.

![Auto cut z razdelkom Common cut na SNAKE: blok 144 šestkotnikov, pokončen, z rezalno potjo.](img/common_snake.jpg)

## 4.6 Report

![Report: strani poročila gnezda z možnostmi tiskanja.](img/23_1.jpg)

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/23_2.png) | **Nest report** | Ena stran A4 na tablo: stroj, naloga, podatki o tabli, ocenjeni časi, mase, tabla v merilu s številkami delov in ravnili, šrafirani ostanki in tabela delov. GENERATE, nato PRINT vseh strani, samo spremenjenih strani ali izbranih strani; **Add full page sheet view** doda stran samo s tablo, ležečo za tablo, daljšo v X (na zaslonu prikazano zasukano), sicer pokončno; poročilo z obema vrstama strani se natisne kot dva tiska, najprej pokončne strani. Majhen del, oštevilčen nad tablo, dobi eno številko in črto, na kopiji, ki je najvišje. Z rezalno potjo so časi, dolžina reza in prebodi iz rezalne poti; brez nje so prazni hodi ocenjeni od vogala 0,0 stroja. |
| ![](img/23_3.png) | **Cost report** | Cena na del iz mase in časa rezanja, po projektih, s cenami po materialu, fiksnim stroškom in vsoto takoj pod zadnjim delom. **Gross weight** (%) neto masi delov doda delež za odrezke in skelet (0 %: samo neto masa). Cene so skupne za vse; spremeni jih lahko samo skrbnik. |

Kolesce miške pomika vrsto strani vstran. **Efficiency** table šteje tablo do pravokotnika, ki ga deli zavzamejo od vogala 0,0; brez Process > Remnant so pasovi zunaj tega pravokotnika ostanek, ko so široki vsaj 100 mm.

# 5. Parts (deli)

![Plošča Parts z iskanjem in deli kot ploščicami; v glavnem delu ostane Home.](img/24_1.jpg)

## 5.1 Kaj naredi

Plošča Parts je pogled za iskanje in urejanje vseh shranjenih delov. Odprete jo v levem stolpcu, takoj pod New job. Deli so prikazani od zadnje spremembe naprej, kot ploščice ali kot seznam.

- Iskanje po imenu, materialu, debelini, projektu, opisu, datumih nastanka in spremembe, velikosti X in Y ter po tem, ali ima del graviranje (zadnji pod More filters).

- Filtri datumov uporabljajo lasten koledar GNEZDO (ponedeljek prvi, z Today in Clear); datumi so prikazani in se vpisujejo kot 13. 11. 2026.

- Sort po datumu spremembe, imenu in drugem; puščica ob njem obrne vrstni red.

- Desni klik na del: Properties ali Versions (dvoklik odpre Properties).

- Lastnosti dela vsebujejo ime, projekt, material, debelino in pravila gnezdenja dela (koraki zasuka, Common cut obkljukan ali ne), s povezavo do verzij. Material in debelina prideta iz tehnoloških tabel.

- Vsak del pripada projektu. Lastnosti dela ne shranijo dela brez projekta. Sprememba projekta del premakne. Če ciljni projekt že ima del s tem imenom, ga lahko zamenjate (Replace; naloge, ki uporabljajo starega, ga obdržijo) ali se vrnete.

- Prejšnje verzije dela lahko obnovite.

- Ko je naloga odprta, dele povlecite vanjo ali jih izberite in pritisnite Add to nalogo. V strežniški različici jih Send to job... pošlje v nalogo.

Projekte urejate v Settings > Projects and parts (9. poglavje).

# 6. Special tools (posebna orodja)

![Special tools z odprtim orodjem Flange: vrednosti na sliki, del na platnu in Send to Import 2D.](img/25_1.jpg)

## 6.1 Kaj naredi

Posebna orodja izdelajo ravne dele iz vpisanih vrednosti, na primer pločevinaste fazonske kose za prezračevanje. Vsako posebno orodje je vtičnik: nobeno ni vgrajeno v GNEZDO, zato nova namestitev kaže prazen zaslon Special tools, dokler orodij ne dodate (6.3). Zaslon prikazuje vrednosti v okencih na sliki, dele orodja v seznamu in izbrani del na platnu. Posebna orodja dele samo izdelajo; obdela jih Import 2D, tako kot razvoje iz 3D Extractor.

- Vsako orodje ima svoj gumb v vrstici.

- V plošči nastavite vrednosti; sprejemajo jih tudi okenca na sliki. Pod njimi nastavite ime (deli so poimenovani po njem, z -A, -B ..., kjer jih je več), število kosov, material in debelino.

- Send to Import 2D postavi dele v seznam uvoza s količino, materialom in debelino. Ponovno pošiljanje nadomesti del, ki tam čaka. Material, debelina in projekt, ki tu niso nastavljeni, pridejo iz Properties v Import 2D. Clear vrne vrednosti na začetne.

- Vsaka krivulja je iz lokov in črt znotraj 0,01 mm (brez zlepkov). Oznake pregibov in oznake X so markiranje.

## 6.2 Primer: Flange (prirobnica)

Orodja niso del samega programa GNEZDO: vsako dodate posebej, kot datoteko .gnezdo-tool.zip v Settings > Special tools (6.3). Pripravljena orodja, na primer pločevinasti fazonski kosi, so kot datoteke orodij v mapi SPECIAL TOOLS. Eno od njih je orodje Flange na sliki zgoraj:

| Ikona | Orodje | Kaj naredi in kako ga uporabite |
|---|---|---|
| ![](img/25_2.png) | **Flange** | Ploščat obroč z ločnimi utori dolžine 25 mm. Z obkljukanim Sizes from the table pridejo B, E in N iz standardnih velikosti A80 do A820 (A med dvema velikostma se vzame kot manjša); brez kljukice jih vpišete sami. Combined ali Divided na tri odseke po 120 stopinj (samo pri A nad 100). Priporočena debelina je prikazana v oznaki dela. |

## 6.3 Dodajanje in pisanje orodij

Orodja dodate brez nove različice GNEZDO. Orodje je majhna mapa: tool.json (vrednosti, ki jih zahteva), tool.js (izračun) ter neobvezna ikona in slika. Dodate ga kot .gnezdo-tool.zip v Settings > Special tools > Add tool. Shrani se v bazo GNEZDO, zato ga na strežniku imajo vsi in ga vsebujejo varnostne kopije; tam orodja dodaja ali odstranjuje samo skrbnik. Vsako orodje lahko izklopite (ostane, a ni v vrstici), izvozite ali odstranite. V namizni različici lahko orodje tudi spustite v mapo orodij in pritisnete Reload; orodje iz mape ima prednost pred dodanim z istim id. Orodja tečejo v zaklenjenem peskovniku v brskalniku (brez omrežja, brez podatkov, ustavljena po 4 sekundah). Vodnik in primer orodja (Mounting plate) sta v mapi SPECIAL TOOLS.

# 7. Jobs (naloge)

![Iskanje nalog z izbrano nalogo: desno njeni deli, z Mark all as cut in Open job.](img/27_1.jpg)

## 7.1 Kaj naredi

Jobs je pogled za iskanje shranjenih nalog. Izberite nalogo, da vidite njene table, dele in stanje; Open job (ali dvoklik) jo odpre v zavihku za nadaljnje delo. Seznam, izbrana naloga in položaj drsnika ostanejo, medtem ko delate na drugih zaslonih.

- Iskanje po imenu, materialu, debelini, stroju, projektu, datumih nastanka in spremembe ter imenu dela (naloge, v katerih je del uporabljen). Izbira projekta pokaže naloge, ki vsebujejo dele tega projekta.

- Rezultati kažejo stanje, stolpec Machine ter materiale, debeline in projekte kot majhne oblačke; Columns izbere stolpce, predogled tabel pa je 2 x 2 ali ena na vrstico.

- Dele table lahko pošljete v nalogo, odprto v zavihku.

- Shranjeno gnezdo naloge je narisano, z rezalno potjo, kjer obstaja.

## 7.2 Rezanje po tablah

Vsaka tabla, poslana na stroj, ima na ploščici Sent ali Cut. Tako lahko veliko nalogo režete po nekaj tabel naenkrat, medtem ko druge čakajo na zapolnitev. Tabla iz ostanka porabi en kos tega ostanka, ko je označena kot izrezana; Not cut ga vrne.

| Gumb | Kaj naredi in kako ga uporabite |
|---|---|
| **Mark sheet N as cut** | Izberite tablo in ga pritisnite; ponoven pritisk pokaže Sheet N not cut. Naloga velja za izrezano, ko so izrezane vse njene table. |
| **Mark all as cut** | Označi celo nalogo kot izrezano in vsaka tabla pokaže Cut; Not cut to razveljavi. |
| **Zapis postprocesiranja** | Vsak NC program, zapisan ali prenesen za tablo shranjene naloge, je zabeležen s številom kosov vsakega dela na njej. Ponovno postprocesiranje čakajoče table pusti že izrezane table označene, če se njihovi deli niso spremenili. |

## 7.3 Status API (strežniška različica)

Druge aplikacije (aplikacija za kosovnice, pregled poteka dela) lahko GNEZDO vprašajo, kateri laserski deli naročila so uvoženi, v shranjeni nalogi, zgnezdeni in poslani na stroj, ter katere risbe naročila niso bile nikoli uvožene. Skrbnik naredi ključ za vsako aplikacijo v Settings > Administration > Status API keys (prikazan enkrat, odstranljiv; samo za branje, razen če je ob izdelavi obkljukano **May mark sheets as cut**: takrat lahko aplikacija, ki jo operaterji uporabljajo ob strojih, sporoči, da se tabla reže ali da je izrezana). Od začetka reza je tabla zaklenjena in označena s **CUTTING**: ni je mogoče spremeniti, izbrisati ali znova poslati na stroj, dokler je v Job search ne sprostiš (**Sheet N not being cut**). GET /api/v1/projects/{code} navede dele projekta z njihovimi nalogami ter zgnezdenimi in poslanimi kosi. POST /api/v1/projects/{code}/check sprejme risbe naročila in za vsako odgovori found ali missing. Imena delov se berejo kot risba_pozicija_kosi (na primer 1234-56-78_P2_3pcs). Podrobnosti so v docs/STATUS-API.md.

## 7.4 AI connector (strežniška različica)

Pomočnik z umetno inteligenco, v oblaku ali model na vašem strežniku, lahko z GNEZDOM dela prek AI connectorja (MCP, na `/api/mcp`). Lahko **gleda** dele, projekte, posle, gnezdenja, zalogo in ostanke ter **pripravlja** posle: naredi posel (brez imena: naslednja številka stroja), doda dele in table zaloge, zažene gnezdenje Fast ali Thorough, ki se shrani v posel kot nova rešitev. Obdelava, post processing in NC programi ostanejo ljudem; posel, odprt na zaslonu nekoga, se nikoli ne spremeni. Skrbnik ga vklopi v Settings > Administration > AI connector: **uporabniki naredijo svoj ključ** (Settings > Personal > AI connector; umetna inteligenca dela s pravicami tega uporabnika, spremembe se shranijo pod njegovim imenom) in / ali **skrbniki naredijo ključe za aplikacije** (vsak samo gleda ali gleda in pripravlja; shranjeno kot "AI: ime"). Ključ se pokaže samo enkrat; odstranjen takoj neha delovati. Aplikacija se poveže s ključem v glavi `Authorization: Bearer gzai_…`. Več v docs/AI-CONNECTOR.md (v angleščini).

# 8. Remnants (ostanki)

![Remnants: levo iskanje s podrobnostmi izbranega ostanka, desno ostanki kot ploščice.](img/29_1.jpg)

## 8.1 Kaj naredi

Remnants hrani preostali material, ki ste ga shranili, da ga lahko v poznejših nalogah znova uporabite kot zalogo. Shranjen ostanek hrani projekte delov svoje table ter kdaj je bil shranjen in spremenjen.

- Iskanje ostankov: ime naloge, material, debelina, projekt, datum nastanka in spremembe ter velikost X / Y. Ujema se tudi zasukan ostanek.

- Ostanki so prikazani kot enako velike ploščice, štiri v vrsti, z imenom, EDIT (ime, material, debelina, število kosov, opomba), DELETE, obrisom, velikostjo, materialom in debelino. Material in Thickness v oknih ostankov sta spustna seznama tehnoloških tabel.

- **Add to ▾** pod podrobnostmi izbranega ostanka navede naloge, odprte v zavihkih; izbira ene doda ostanek na zalogo te naloge, tako kot Stock > Add from Remnant.

- Ostanek na zalogi shranjene naloge je zanjo **rezerviran** in pokaže In in ime naloge; nobena druga naloga ga ne more vzeti. Ko je njegova tabla označena kot izrezana (Jobs > Mark sheet N as cut ali Mark all as cut), se porabi en kos; brez preostalih kosov izgine iz Remnants in izbirnikov.

- Klik na ploščico pokaže podrobnosti: velikost, maso, datum nastanka in spremembe s tem, koliko časa je minilo, kdo, od kod je prišel, projekte in opombo (na primer 'zaščitna folija zgoraj' ali 'močno opraskan').

- Import remnant uvozi ostanek, narisan v DXF, SVG ali DWG, z imenom, materialom, debelino, številom kosov in opombo. Ostanek z imenom že shranjenega ga ne zamenja brez vprašanja.

### Od kod pridejo ostanki

- V Process > Remnant SAVE shrani obkljukane ostanke table.

- V Import 2D Geometry check > Save as remnant shrani obris risbe kot ostanek.

- Naloga > Stock > Add from Remnant in Manual nest > Add sheet > ADD FROM REMNANT uporabita shranjen ostanek kot tablo.

# 9. Settings (nastavitve)

![Settings > Machines, zavihek Machine.](img/30_1.jpg)

## 9.1 Kaj naredi

Logotip GNEZDO levo zgoraj odpre nastavitve. Njihovi razdelki so navedeni na levi; Close (ali Esc) se vrne nazaj. V strežniški različici so skupne nastavitve enake za vse in jih spreminja samo skrbnik; uporabnik jih vidi sivo.

| Razdelek | Kaj vsebuje |
|---|---|
| **Stock and remnants** | Globalna velikost table, privzete table, izračun ostankov. |
| **Machines** | Vsak stroj: Machine (z mapami), Technology, Leads & cutting, NC output. |
| **Rules** | Zavihka Import rules in Nesting rules; zadnji uporabljeni zavihek se zapomni. |
| **Special tools** | Dodajanje in urejanje vtičnikov. |
| **Projects and parts** | Vsi shranjeni projekti in njihovi deli. |
| **Personal** | Imena nalog, prikaz rezalne poti, bližnjice Manual nest in seznam delov naloge. |
| **Data** | Kje so podatki, varnostna kopija, datoteka nastavitev, Start fresh (namizna različica). |
| **Diagnostic log** | Dnevnik, iz katerega pozneje ugotovite, kaj je šlo narobe, in Report a problem. |
| **Administration** | Strežniška različica, samo skrbniki: uporabniki in ključi Status API. |
| **About** | Različica in čas izdelave, licenca (GNU AGPL-3.0, s povezavo do izvorne kode), povezavi do README in teh navodil, kontaktni naslov (gnezdo.nest@proton.me) in **Check for updates**, ki pove, ali je na voljo novejša različica, s povezavo do strani izdaj. |

## 9.2 Machines (stroji)

Stroji so navedeni kot zavihki na vrhu (zvezdica označuje privzetega za nove naloge); + Add machine doda stroj kot kopijo prikazanega, brez njegovih map (nastavite jih v Folders). Vsak stroj ima štiri zavihke. Stroj lahko izvozite in uvozite kot .zip (Export machine / Import machine), ki vsebuje tudi njegov postprocesor. Pripravljene datoteke strojev (laserski in plazemski stroj) so v mapi POST PROCESSOR; po posodobitvi jih znova uvozite, da dobite nove vrednosti. Datoteka stroja se ob branju preveri: števila, kjer gredo števila, velikosti nad 0, znana tehnologija, vogal 0,0 in vrste vhodov; sicer je zavrnjena z imenom polja.

| Zavihek | Kaj vsebuje |
|---|---|
| **Machine** | Ime in tehnologija (laser ali plazma), Default for new jobs, Delete machine. Kaj stroj reže (skupni rez, odprt rez, markiranje, luknje), pravila vrstnega reda rezanja (najprej luknje in najprej deli v drugih delih veljata vedno; Big parts last ostane možnost), delovno območje, hitrost praznega hoda za oceno časa (prazno: 15.000 mm/min pri plazmi, 20.000 pri ostalih), kompenzacija lukenj (50 do 200 %; luknje, označene z orodjem Hole v Import 2D, se režejo v tej velikosti, na primer 115 % izreže luknjo 20 mm kot 23 mm), izhodišče table (0,0) in razmiki nove table. Folders: mapa NC (obvezna, ali obkljukajte prenos NC programov v brskalniku) in mapa nalog, z možnostjo, da se vsaka shranjena naloga zapiše tudi kot datoteka. Check preizkusi mapo. |
| **Technology** | Rezalne tabele po debelinah: širina reza, hitrosti, čas preboda, vhodi, razmiki (Gaps: Parts, Sheet trim), koti, dolžina in ponovni začetek mikrospoja, razmiki za rez ostankov, čas spusta / dviga gorilnika (plazma). Skupine stolpcev vključujejo Loop corners (izhod, polmer, vhod), Round corners (Radius, Tip radius) in Common pierce Lead-out. Laserski stroji imajo štiri hitrosti rezanja (E001 Fast, E002 Medium, E003 Slow, E004 Trace, kot jih imenuje pripravljeni laserski postprocesor), omejitve velikosti za Medium in Slow, stolpce Pre-pierce, Quick pierce in Tech program ter Trace shortest. Stolpec For materials in opomba (Note) pri vsaki tehnologiji določata, kje velja. Tabele se odprejo zaklenjene; Unlock all ali ključavnica na vrstici ali stolpcu omogoči spreminjanje. **Import table** prebere tabelo materialov (.DBF) ali CSV, na primer shranjenega z Export CSV in spremenjenega v preglednici; tehnologija z istim imenom se zamenja. |
| **Leads & cutting** | Šest vrst parov vhod / izhod s slikami in katerega Auto cut uporabi v ostrih vogalih in drugje, za obrise in luknje. Tudi vhod skupnega reza (v liniji od zunaj, pod kotom ali brez) in vhod reza ostanka (vključno z In line, from outside). |
| **NC output** | Postprocesor stroja (datoteka JavaScript, ki jo stroj nosi s seboj; Load postprocessor ali Start from the generic ISO one), končnica datoteke in Try it on a sample plate. Program name poimenuje vsako NC datoteko iz {jobname} in {#} (številka table), na primer {jobname}_{#}. Z obkljukanim letters and digits only se vsak drug znak nadomesti z znakom iz okenca ob njem (na primer S namesto _). Polje Restart help omogoči RESTART HELP v Post process. |

## 9.3 Pravila, osebne nastavitve, zaloga in ostali razdelki

![Settings > Personal: imena nalog, rezalna pot in bližnjice Manual nest.](img/31_1.jpg)

| Razdelek | Kaj vsebuje |
|---|---|
| **Stock and remnants** | Global sheet size (velikost, ki jo doda Job part list), štiri Default sheets plošče STOCK naloge (rdeče: večje, kot jih stroj lahko reže), in nastavitve Remnants: najmanjša razdalja do delov, najmanjši rob, najmanjši ostanek (odstotek table), prvi rez RECTANGULAR vzdolž X ali Y ter polmer loka, od katerega SKELET sledi loku dela (privzeto 20 mm). |
| **Rules** | Import rules: dovoli zrcaljenje za dele brez markiranja (markirani deli se nikoli ne zrcalijo), število kosov iz imena datoteke, privzeti zasuki, Filler in Common cut obkljukana za nove dele (privzeto izklopljeno), vsi sloji kot en sloj, pravila barv, toleranca Splines to polyline (0,001 do 1 mm, privzeto 0,1 mm) in lovljenje med risanjem (katera lovljenja so vklopljena, vodoravno / navpično vodilo). Nesting rules: kako gnezdenje obravnava dele, in **Last sheet** (Smallest box at 0,0, Shortest along X ali Shortest along Y; glejte 4.3). |
| **Special tools** | Add tool (.gnezdo-tool.zip) ter za vsako orodje On, Export in Remove; v namizni različici tudi mapa orodij in Reload. Glejte 6.3. |
| **Projects and parts** | Vsi shranjeni projekti z deli: iskanje po šifri, imenu ali kupcu, po imenu dela, ustvarjen od / do, Show projects without parts in Delete za projekte brez delov. Nastavite Default project, ki je ponujen delom, uvoženim brez projekta. Projekta ni mogoče preimenovati. Desni klik na del: Properties ali Versions. |
| **Personal** | **Shortcuts** (vaše, shranjene pri vašem uporabniku na strežniku, zato vam sledijo na vsak računalnik): tipka in druga tipka za vsako orodje in dejanje, na zavihkih Import 2D, Job, Manual nest, Process in Everywhere. Tipka je črka, Shift + črka ali stranski gumb miške (4 ali 5); kombinacije s Ctrl in Alt ostanejo, kot so. Polje tipke odpre tipkovnico, na kateri so že uporabljene tipke sive; ponoven pritisk uporabljene tipke jo vzame njenemu orodju. Tipke orodja so na njegovi kartici z namigom (kazalec za 2 sekundi ustavite na gumbu). Tipke delujejo samo tam, kjer deluje njihovo orodje: drugje obvestilo pove, kje (Arrange: na tabli čez cel zaslon v Manual nest). Dokler je odprto besedilno polje ali izpolnjeno polje za vnos, gredo črke vanj; v praznem polju za vnos v Import 2D (orodje čaka na dolžino) tipka zamenja orodje. Reset to defaults vrne privzeti nabor (L Line, C Circle, A Arc, R Rect., T Trim, E Extend, O Offset, M Move, v Manual nest A Arrange in G Stack grid, F Fit; meniji Drawing D, Nest N, Cut C, Sheet X). **Pies** (pod tipkami, po zavihkih): šest polj okoli kazalca. Držite tipko menija, pokažite na polje in spustite; ali tipko samo pritisnite in kliknite polje (1 do 6 izbere polje, Esc ali ista tipka ga zapre). **Tool pie** ima gumbe orodij tega zaslona; **action pie** ima dejanja, ki se izvedejo takoj, z vseh zaslonov (action pie, narejen na zavihku Everywhere, se odpre na vsakem zaslonu). Meni z zavihka Manual nest ali Process deluje povsod v odprti nalogi in najprej odpre svoj del: meni Cut iz Work parts odpre Process in nato meni; meni Nest odpre Manual nest z izbrano tablo v načinu urejanja. Meni z zavihka Job (Sheet) se odpre tam, kjer ste, in ne spremeni ničesar. Polje, ki tam, kjer ste, ne more delovati, je sivo, in ko pokažete nanj, pove, zakaj. Vsak meni ima ime, barvo, tipko in drugo tipko ter šest polj; New tool pie, New action pie, Delete pie. Desni klik na gumb orodja odpre **Pin to a pie**: kliknite polje menija, da orodje postavite tja (ponoven klik na njegovo polje ga odstrani), ali New pie z njim. Ostalo je shranjeno v tem brskalniku. Job names: vaše ime naloge (na primer JOHN); nova naloga dobi naslednjo številko za vašimi shranjenimi (s shranjenimi JOHN231 do JOHN233 je to JOHN234); + Add job name da imenu lasten stroj. Cut path: puščice smeri na praznih hodih in na rezalnih konturah. Manual nest: move and turn keys: dve za vsako dejanje, in tipke za lovljenje (Ctrl za razmik med deli; privzeto Shift za skupni rez). Manual nest: job parts list: dva stolpca ploščic ali en stolpec širših ploščic. Shortcuts and list: reset to defaults. |
| **Data** | Mapa s podatki namizne različice (odpri, Back up) in baza strežnika (skrbnik jo lahko spremeni; prvi zagon strežnika vpraša za bazo v brskalniku). Settings file: Export settings in Import settings zapišeta in prebereta skupne nastavitve kot eno datoteko (stroji, zaloga in ostanki, pravila uvoza in gnezdenja, dodana posebna orodja; brez osebnih nastavitev); Share this browser's settings prenese nastavitve, ki so še shranjene v brskalniku, na strežnik za vse. Samo skrbniki. Start fresh (namizna različica) naredi varnostno kopijo v data\backups, izbriše vse dele, naloge, projekte, ostanke, stroje in nastavitve ter se potrdi z vpisom DELETE. |
| **Diagnostic log** | Keep a diagnostic log (privzeto vklopljeno; skrbnik ga lahko izklopi), Report a problem (nekaj besed gre v dnevnik kot označen vnos, s tem, kar je brskalnik naredil tik pred tem) in Download log za pošiljanje. |
| **Administration** | Strežniška različica, samo skrbniki. Users: dodajanje uporabnika (ime, neobvezno geslo), dodelitev skrbniških pravic, nastavitev ali sprememba gesla, preimenovanje ali odstranitev uporabnika ter čas zadnje prijave. Opozorilo ostane, dokler je skrbnik brez gesla. Status API keys: glejte 7.3. AI connector: glejte 7.4. |

