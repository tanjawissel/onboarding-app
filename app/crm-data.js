// Stammdaten, Statuswerte, Beispielentwürfe ohne KI. Diese Datei ist die Quelle: hier ändern.
// (Ursprung: Klick-Prototyp „Prototyp CRM“ vom 20.10.2026, seit 15.11.2026 in _archiv/.)
/* Stammdaten des CRM-Prototyps. Quelle: „CRM - Datenmodell und Skizzen“ (freigegeben 20.10.2026)
   und „Persoenlichkeitsprofil/01 Wortstil-Probe“ (freigegeben 19.10.2026). */
window.CRM_DATA = (function () {
  // Statuswerte in der Reihenfolge aus Video 3. fu = Follow-up-Vorschlag in Tagen, art = Entwurfsart dafür.
  const STATUS = [
    { key: 'neu',             icon: '🌱', name: 'Neu',                 text: 'eingetragen, noch nicht angesprochen', fu: null, art: 'erstkontakt' },
    { key: 'angesprochen',    icon: '💬', name: 'Angesprochen',        text: 'Erstkontakt verschickt',                fu: 3,    art: 'nachfassen' },
    { key: 'test_eingeladen', icon: '🔗', name: 'Zum Test eingeladen', text: 'Link zum Test geschickt',               fu: 3,    art: 'nachfassen' },
    { key: 'test_gemacht',    icon: '📋', name: 'Test gemacht',        text: 'Mail von Superpatch: Test gemacht',     fu: 1,    art: 'gespraech_auswertung' },
    { key: 'probiert',        icon: '🧪', name: 'Probiert',            text: 'hat einen Testpatch',                   fu: 7,    art: 'nachfassen' },
    { key: 'kunde',           icon: '🛒', name: 'Kunde',               text: 'hat bestellt',                          fu: 14,   art: 'danke_pflege' },
    { key: 'partner',         icon: '🤝', name: 'Partner',             text: 'ist selbst als Affiliate dabei',        fu: null, art: 'nachfassen' },
    { key: 'gerade_nicht',    icon: '⏸', name: 'Gerade nicht',        text: 'im Moment kein Interesse, ohne Wertung', fu: 90,  art: 'nachfassen' },
  ];

  // Entwurfsarten. next = Status, den die App nach dem Kopieren vorschlägt (null = Status bleibt).
  const ARTS = [
    // Erstkontakt mit Video (Tanja 15.11.2026, Webinar Küffner): sagt, worum es geht, Video vorausgewählt.
    // Video seit 15.11.2026: Einladungsvideo „Dein Körper hört zu“ (A2, Tanja: „Beides erledigen“); vorher Signal-Score (vision6).
    { key: 'erstkontakt',            name: 'Erstkontakt',               short: 'Erstkontakt',   next: 'angesprochen', video: true, defaultVideo: 'koerper' },
    // Antwort „Erzähl mir mehr“ auf das Einladungsvideo (Tanja 15.11.2026, A2): Erklärvideo Technologie schicken, kein Business-Thema. ohneFu = nicht als Follow-up-Art wählbar.
    { key: 'erklaervideo',           name: 'Erklärvideo schicken',      short: 'Erklärvideo',   next: null, video: true, defaultVideo: 'technologie', ohneFu: true },
    { key: 'einladung_test',         name: 'Einladung zum Test',        short: 'Einladung Test', next: 'test_eingeladen' },
    { key: 'gespraech_auswertung',   name: 'Gespräch zur Auswertung',   short: 'Auswertung',    next: null },
    // siebener = 7er-Pack darf vorkommen (Tanja 21.11.2026, nur Europa/€): Häkchen „Favorite Four“ + Info-Karte für Partner
    { key: 'einladung_ausprobieren', name: 'Zum Ausprobieren einladen', short: 'Ausprobieren',  next: null, siebener: true },
    // 7er-Pakete (Einführungsmail Superpatch 20.11.2026, Freigabe Tanja 21.11.2026): Neukunden „eine Woche ausprobieren“, Kunden „neuen Patch entdecken“
    { key: 'woche_ausprobieren',     name: 'Eine Woche ausprobieren (7er-Pack)', short: '7er: eine Woche', next: 'probiert', siebener: true },
    { key: 'neuer_patch',            name: 'Neuen Patch entdecken (7er-Pack)',   short: '7er: neuer Patch', next: null, siebener: true },
    { key: 'nachfassen',            name: 'Nachfassen',                short: 'Nachfassen',    next: null },
    { key: 'danke_pflege',           name: 'Danke & Kundenpflege',      short: 'Danke & Pflege', next: null },
    // Nur sichtbar, wenn beim Kontakt „Offen für das Business-Thema“ an ist (Tanja 09.11.2026)
    { key: 'business_einladung',     name: 'Business-Einladung',        short: 'Business-Einladung', next: null, business: true, video: true },
    // Um einen Gefallen bitten (Tanja 09.11.2026): Video anschauen + ehrliches Feedback. Nach 3 Tagen Danke + Empfehlungsfrage (zwei getrennte Schritte).
    { key: 'feedback_bitte',         name: 'Um Feedback bitten',        short: 'Feedback-Bitte', next: 'angesprochen', video: true, fu: { tage: 3, art: 'feedback_danke' } },
    { key: 'feedback_danke',         name: 'Danke fürs Feedback & Empfehlung', short: 'Feedback-Danke', next: null },
    // Abgleich KI Networker, Vorschlag 1 (Tanja 21.11.2026): Antwort auf eine Frage oder ein Bedenken, in jedem Schritt wählbar. frage = Eingabefeld „Was hat … geschrieben?“
    { key: 'frage_antworten',        name: 'Auf Frage oder Bedenken antworten', short: 'Frage beantworten', next: null, frage: true, ohneFu: true },
  ];

  // Einladungsweg in 3 Schritten (Tanja 15.11.2026, Webinar Küffner „Duplikation“, A1).
  // Die Seite „Nachricht an …“ zeigt den Schritt zum Status und nur diese Arten; alle Arten bleiben unter „alle Nachrichten zeigen“.
  const SCHRITTE = [
    { nr: 1, name: 'Neugierig machen', status: ['neu', 'angesprochen', 'gerade_nicht'],       arts: ['erstkontakt', 'erklaervideo', 'feedback_bitte', 'nachfassen', 'woche_ausprobieren', 'frage_antworten'] },
    { nr: 2, name: 'Ausprobieren',     status: ['test_eingeladen', 'test_gemacht', 'probiert'], arts: ['einladung_test', 'gespraech_auswertung', 'einladung_ausprobieren', 'woche_ausprobieren', 'nachfassen', 'frage_antworten'] },
    { nr: 3, name: 'Weitergeben',      status: ['kunde', 'partner'],                            arts: ['danke_pflege', 'neuer_patch', 'feedback_danke', 'business_einladung', 'nachfassen', 'frage_antworten'] },
  ];

  // Videos zum Weiterleiten (Tanja 09.11.2026: mehrere zur Auswahl, nicht jedes passt für jeden).
  // Neues Video: eine Zeile ergänzen. url leer = noch nicht online, wird in der Liste als „kommt bald“ gezeigt.
  // Stand 09.11.2026 (Tanja): Visions-Videos 4 und 5 und Erklärvideo Technologie hochgeladen (videos/), Fassung 3 vorerst aus der Liste genommen.
  // Fassung 1–3 bewusst nicht in der Liste. Zeile + titel/worum/fuer ergänzen, sobald Tanja sie freigibt.
  const VIDEOS = [
    // Dateinamen ohne Zielgruppe, weil Kontakte den Link sehen (Tanja 09.11.2026). Die alten Dateien in /videos bleiben liegen, damit schon verschickte Links weiter gehen.
    // Fassung 7 ersetzt Fassung 6 (Tanja 11.11.2026: „F6 ersetzen“): verständlicher, Tanjas eigene Stimme, nur ein Ziel (der Test). Key bleibt 'vision6'.
    // Datei: Videos/Tanja-Wissel_Visions-Video_Fassung-7_9x16_klein.mp4. F6 liegt weiter unter /videos/signal-score.mp4, damit verschickte Links gehen.
    // Einladungsvideo A2 „Dein Körper hört zu“ (Webinar Küffner), Tanjas eigene Stimme, 1:38, abgenommen 15.11.2026.
    // Datei: Videos/Tanja-Wissel_Einladungsvideo-Dein-Koerper-hoert-zu_9x16_klein.mp4. Endet mit „Test“ oder „Erzähl mir mehr“ (→ Erklärvideo).
    { key: 'koerper',     titel: 'Video „Dein Körper hört zu“', dauer: '1,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/dein-koerper-hoert-zu.mp4',
      worum: 'Voller Alltag, eine ganz andere Art, auf die Signale des Körpers zu hören: kleine Patches, kurzer Test, Erklärvideo auf Wunsch',
      fuer: 'für alle Kontakte als erstes Video; der Kontakt antwortet mit „Test“ (Link zum Test) oder „Erzähl mir mehr“ (Erklärvideo)' },
    { key: 'vision6',     titel: 'Video „Signal-Score“', dauer: '1,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/signal-score-test.mp4',
      worum: 'Kleine Patches für die Haut und der kurze Test (anonym, ca. 5 Min.): herausfinden, welche passen könnten',
      // Test-Link nur auf Anfrage (Tanja 09.11.2026): kein automatischer Anhang mehr (früher test: true)
      fuer: 'für Kundenkontakte jeden Alters; den Test-Link schickst du erst, wenn der Kontakt danach fragt' },
    // Fassung 8 als 3D-Animationsfilm „Deine Stärke hat ihren Platz“, Name „Vision“ (Tanja 25.11.2026: „als Visionsvideo in der App zur Verfügung stellen“).
    // Datei: Videos/Tanja-Wissel_Visions-Video_Fassung-8-3D_9x16.mp4, Handy-Fassung 720p. F4 und F5 bleiben vorerst in der Liste.
    { key: 'vision8',     titel: 'Visions-Video „Vision“', dauer: '2,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/vision.mp4',
      worum: 'Animationsfilm: Wo stehst du gerade? Vier Arten, wie Menschen etwas bewegen, und die Vision, eine neue Art der Lösung für den Alltag in die Welt zu bringen',
      fuer: 'für alle Altersgruppen und Lebenslagen; jede Art findet darin ihren Platz' },
    // Tanja 25.11.2026: „Blende die anderen Visionsvideos in der App aus“ → F4 und F5 ausgeblendet, „Vision“ (F8) ersetzt sie.
    // Die Dateien bleiben unter /videos liegen, damit schon verschickte Links weiter gehen. Zum Zurückholen die Zeilen wieder einkommentieren.
    // Fassung 4 „Der Zug ins nächste Kapitel“, abgenommen 09.11.2026, neu ohne Verneinungen 09.11.2026. Datei: Videos/Tanja-Wissel_Visions-Video_Fassung-4_9x16_klein.mp4
    // { key: 'vision4',     titel: 'Visions-Video „Nächstes Kapitel“', dauer: '1,5 Min.',
    //   url: 'https://app.tanjawissel.ch/videos/naechstes-kapitel.mp4',
    //   worum: 'Die Geschäftsidee und die Vision: etwas Eigenes aufbauen, rund ums eigene Leben',
    //   fuer: 'für Menschen mit Lebenserfahrung, die etwas Eigenes aufbauen und selbstbestimmt für sich sorgen wollen' },
    // Fassung 5 „Etwas Besseres aufbauen“, abgenommen 09.11.2026. Datei: Videos/Tanja-Wissel_Visions-Video_Fassung-5_9x16_klein.mp4
    // { key: 'vision5',     titel: 'Visions-Video „Etwas Besseres aufbauen“', dauer: '1,5 Min.',
    //   url: 'https://app.tanjawissel.ch/videos/etwas-besseres-aufbauen.mp4',
    //   worum: 'Neben Job, Studium oder Familie etwas Eigenes starten und dabei wachsen',
    //   fuer: 'für Jüngere, die neben Job, Studium oder Familie etwas Eigenes starten wollen' },
    // Fassung 3 „Ein guter Moment zum Einsteigen“, abgenommen 07.11.2026. Gesprächsbaustein V1 (Tanja 09.11.2026): Fassung 3 für den Kundenweg.
    // Tanja 09.11.2026: „erstmal von der Liste entfernen“. Zum Zurückholen die Zeile wieder einkommentieren.
    // Datei: Videos/Tanja-Wissel_Visions-Video_Fassung-3_9x16_klein.mp4
    // { key: 'vision3',     titel: 'Visions-Video „Guter Moment“', dauer: '1,5 Min.', url: '',
    //   worum: 'Selbst ausprobieren und entdecken, wo du gerade stehst, mit Ausblick auf etwas Eigenes',
    //   fuer: 'für alle, bei denen erst das Ausprobieren zählt (Kundenweg)' },
    // Erklärvideo Technologie, abgenommen 05.11.2026. Datei: Videos/Tanja-Wissel_Erklaervideo-Technologie_9x16_klein.mp4 (Tanja 09.11.: auch für Kunden)
    { key: 'technologie', titel: 'Erklärvideo Technologie',  dauer: '3,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/erklaervideo-technologie.mp4',
      worum: 'Die Technologie hinter Superpatch, ruhig erklärt',
      fuer: 'für Kunden und Interessenten, die wissen wollen, wie es funktioniert, oder als nächster Schritt nach dem Visions-Video' },
    // Produktvideos Fassung 4, im Stil der offiziellen Präsentation 11/2026, Stimme Despina (KI). Aufgeteilt in zwei Videos und korrigiert
    // nach Feedback (Liberty = iOS, Freedom = Schmerzen, Ignite = Ruhestoffwechsel …). Tanja 01.12.2026: „Lade beide Videos im Hochformat in die App und ersetze die vorherige Version“.
    // Dateien: Videos/Tanja-Wissel_So-funktioniert-Super-Patch_9x16_klein.mp4 und Videos/Tanja-Wissel_Produktvideo_Finde-dein-Patch_9x16_klein.mp4
    // Fassung 3 (ein Video, 8:49) liegt in Videos/_archiv; der Link finde-dein-patch.mp4 zeigt jetzt Fassung 4.
    { key: 'sofunktioniert', titel: 'Video „So funktioniert Super Patch“', dauer: '3,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/so-funktioniert-super-patch.mp4',
      worum: 'Die Vision von Jay Dhaliwal und die Technologie: wie das Muster auf der Haut zum Signal wird, Liberty als Betriebssystem, die anderen Patches als Apps',
      fuer: 'für Kunden und Interessenten als erstes der beiden Produktvideos; danach „Finde dein Patch“' },
    { key: 'produkt',     titel: 'Produktvideo „Finde dein Patch“', dauer: '5,5 Min.',
      url: 'https://app.tanjawissel.ch/videos/finde-dein-patch.mp4',
      worum: 'Alle 15 Patches mit ihrem Thema, zum Beispiel Schmerzen, Schlaf, Energie oder Schutz; am Ende der Hinweis auf den Link, über den Super Patch direkt ein passendes Patch empfiehlt',
      fuer: 'für Kunden und Interessenten, die wissen wollen, welches Patch zu ihnen passt; den Empfehlungs-Link schickst du, wenn der Kontakt danach fragt' },
    // Kurzfassung Podcast Mind Pump #2867 mit Jay Dhaliwal, deutsche Untertitel (Nutzung erlaubt laut Tanja 20.10.2026; in der Liste seit 29.11.2026: „stelle es auch in der APP zur Verfügung“).
    // Datei: Videos/MindPump-Kurzfassung_Jay-Dhaliwal_DE_klein.mp4. Griechische Fassung nur per Link: /videos/mindpump-jay-dhaliwal-gr.mp4
    // Enthält Studienzahlen von Jay (Schmerz, Schlaf, Sport), darum nur für Business-Interessenten und Partner, nicht für Kundenkontakte.
    { key: 'mindpump',    titel: 'Jay Dhaliwal im Podcast Mind Pump (Kurzfassung)', dauer: '21 Min.',
      url: 'https://app.tanjawissel.ch/videos/mindpump-jay-dhaliwal-de.mp4',
      worum: 'Der Gründer erzählt, wie aus der Suche nach Hilfe für seine Mutter die Technologie entstand (Englisch mit deutschen Untertiteln)',
      fuer: 'für Business-Interessenten und neue Partner, die die Geschichte hinter Superpatch kennenlernen wollen; enthält Studienzahlen aus dem Gespräch, darum nicht für Kundenkontakte' },
  ];

  const TYPES = {
    pfeil:    { icon: '🏹', name: 'Pfeil',    tempo: 'schnell', fokus: 'sache',    merkmal: 'Kommt schnell zum Punkt, fragt: „Was bringt mir das?“', weg: 'Fass dich kurz, nenn den Nutzen und lass entscheiden.' },
    funke:    { icon: '✨', name: 'Funke',    tempo: 'schnell', fokus: 'menschen', merkmal: 'Erzählt viel, lacht, springt von Thema zu Thema', weg: 'Erzähl ein Erlebnis und lade ein, es selbst auszuprobieren.' },
    anker:    { icon: '⚓', name: 'Anker',    tempo: 'bedacht', fokus: 'menschen', merkmal: 'Fragt, wie es dir geht, entscheidet nicht sofort', weg: 'Nimm dir Zeit, erzähl ehrlich, bleib in Kontakt.' },
    kristall: { icon: '💎', name: 'Kristall', tempo: 'bedacht', fokus: 'sache',    merkmal: 'Stellt genaue Fragen, will Hintergründe', weg: 'Lad zum Test auf deiner Seite ein, erklär die Hintergründe, gib Zeit und dräng nicht.' },
  };
  const TYPE_ORDER = ['pfeil', 'funke', 'anker', 'kristall'];

  const HERKUNFT = [['freundeskreis', 'Freundeskreis'], ['familie', 'Familie'], ['arbeit', 'Arbeit'], ['hobby', 'Hobby'], ['empfehlung', 'Empfehlung'], ['online', 'Online'], ['sonstiges', 'Sonstiges']]; // „Online“ seit 22.11.2026 (D3)
  // D3 (Tanja 22.11.2026): Gedächtnisstütze „Wer fällt dir ein?“, je Bereich 3 Anstoß-Fragen und die vorbelegte Herkunft
  const WER = [
    { key: 'familie', icon: '👨‍👩‍👧', name: 'Familie und Freunde', herkunft: 'freundeskreis', fragen: ['Mit wem hast du zuletzt so richtig gelacht?', 'Wer aus deiner Familie freut sich über Neues?', 'Wen lädst du zu deinem Geburtstag ein?'] },
    { key: 'arbeit', icon: '🧶', name: 'Arbeit und Hobby', herkunft: 'arbeit', fragen: ['Mit wem arbeitest du gern zusammen, heute oder früher?', 'Wen triffst du im Verein, beim Sport oder im Kurs?', 'Wen siehst du regelmäßig: beim Coiffeur, in der Nachbarschaft, auf dem Spielplatz?'] },
    { key: 'online', icon: '📱', name: 'Social Media', herkunft: 'online', fragen: ['Mit wem schreibst du immer wieder auf Instagram, Facebook oder WhatsApp?', 'Wessen Beiträge gefallen dir?', 'Wer aus einer Online-Gruppe ist dir sympathisch?'] },
    { key: 'neu', icon: '✨', name: 'Neu kennengelernt', herkunft: 'sonstiges', fragen: ['Wen hast du in den letzten Wochen kennengelernt?', 'Wen hat dir jemand vorgestellt?', 'Wer war neugierig, als du von deinen Patches erzählt hast?'] },
  ];
  const KANAL = [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['sms', 'SMS'], ['email', 'E-Mail'], ['telefon', 'Telefon'], ['persoenlich', 'persönlich']];

  // Beispielentwürfe für den Prototyp (ohne KI), in einem Beispiel-Wortstil „herzlich-direkt, Hey + Emoji, LG“.
  // In der App schreibt die KI sie aus Wortstil-Steckbrief + Typ + Notizen. {name} und {link} werden ersetzt.
  // Feste Regeln: keine Krankheiten/Beschwerden, keine Preise, keine Patch-Anzahl, keine 7er-Probierpakete, kein Druck.
  // Ausnahme seit 21.11.2026 (Tanja): Arten mit siebener: true nennen das 7er-Pack mit dem Europa-Preis von Superpatch, immer „zzgl. MwSt. und Versand“.
  // Stand 09.11.2026: Gesprächsbausteine mit rotem Faden aus den Visions-Videos (E2–E4, E6, N1, K3, N5, N7, V3, B1–B6, R1–R10).
  const DRAFTS = {
    // Neu 15.11.2026 (Tanja, A1): sagt, worum es geht, mit Video. Superpatch-Name und Test-Link erst später.
    erstkontakt: {
      pfeil:     'Hallo {name} 😊 kurz und knapp: Ich hab kleine Patches für die Haut entdeckt und bin begeistert. Worum es geht, siehst du in 1,5 Minuten: [Video-Link] Wie findest du es?',
      funke:     'Hallo {name} 😄 Lange nichts gehört! Ich hab etwas entdeckt, das mich richtig begeistert: kleine Patches, die man auf die Haut klebt. Schau mal rein, das Video dauert 1,5 Minuten: [Video-Link] Ich bin so gespannt, was du sagst!',
      anker:     'Hallo {name} 😊 wie geht’s dir? Ist schon eine Weile her. Ich beschäftige mich gerade mit kleinen Patches, die man auf die Haut klebt, und das macht mir richtig Freude. Wenn du magst, schau dir in Ruhe dieses kurze Video an (1,5 Min.): [Video-Link] Ich freu mich, von dir zu hören.',
      kristall:  'Hallo {name} 😊 ich beschäftige mich gerade mit kleinen Patches für die Haut und mit der Technologie dahinter. Worum es geht, zeigt dieses Video (1,5 Min.): [Video-Link] Mich interessiert deine ehrliche Einschätzung. Die Hintergründe erkläre ich dir gern. LG',
      neutral:   'Hallo {name} 😊 ich hab etwas entdeckt, das mich gerade richtig begeistert: kleine Patches, die man auf die Haut klebt. In einem kurzen Video (1,5 Min.) siehst du, worum es geht: [Video-Link] Sag mir einfach ehrlich deine Meinung 😊',
    },
    // Antwort „Erzähl mir mehr“ (Tanja 15.11.2026): Erklärvideo Technologie, Fragen anbieten, kein Business, kein Test-Link
    erklaervideo: {
      pfeil:    'Hallo {name} 😊 schön, dass du mehr wissen willst! Hier ist das Erklärvideo zur Technologie (3,5 Min.): [Video-Link] Sag mir danach einfach, was du denkst.',
      funke:    'Hallo {name} 😄 wie schön, dass du neugierig bist! Hier kommt das Erklärvideo, da siehst du, wie die Patches funktionieren (3,5 Min.): [Video-Link] Ich bin gespannt, was du sagst!',
      anker:    'Hallo {name} 😊 danke für deine Antwort, das freut mich. Hier ist das kurze Erklärvideo zur Technologie, schau es dir ganz in Ruhe an (3,5 Min.): [Video-Link] Wenn Fragen auftauchen, bin ich gern für dich da.',
      kristall: 'Hallo {name}, danke für dein Interesse. Hier ist das Erklärvideo zur Technologie, ruhig und sachlich erklärt (3,5 Min.): [Video-Link] Wenn du danach Fragen hast, beantworte ich sie gern. LG',
      neutral:  'Hallo {name} 😊 schön, dass du mehr wissen magst! Hier ist das Erklärvideo zur Technologie (3,5 Min.): [Video-Link] Sag mir gern, was du darüber denkst. LG',
    },
    // {link} = direkter Link zum Signalscore-Test der Person (signal.superpatch.com/de-DE/survey?rsu=…), erzeugt aus ihrem Superpatch-Link (Tanja 09.11.2026)
    einladung_test: {
      pfeil:    'Hallo {name}, ich schick dir gern den Link zum Test, dauert ca. 5 Minuten und ist anonym: {link}\nTrag am Ende deine E-Mail ein, dann bekommst du dein Ergebnis und ich eine kurze Info 😊',
      funke:    'Hallo {name} 😄 wie versprochen, hier ist der Test: {link}\nIch bin gespannt, was bei dir herauskommt! Trag am Ende deine E-Mail ein, dann kommt dein Ergebnis per Mail.',
      anker:    'Hallo {name} 😊 danke, dass du offen dafür bist. Ich schick dir gern den Link: ein paar kurze Fragen, ganz in Ruhe, wann es dir passt (ca. 5 Minuten, anonym). Danach siehst du, welche Patches zu dir passen könnten: {link}\nTrag am Ende gern deine E-Mail ein, dann bekommst du dein Ergebnis, ich sehe, dass du fertig bist, und wir können zusammen draufschauen.',
      kristall: 'Hallo {name}, hier ist der Link zum Test (ca. 5 Minuten, anonym): {link}\nAm Ende siehst du deinen Signalscore und welche Art von Patches Superpatch dir empfiehlt. Wenn du deine E-Mail einträgst, bekommst du die Auswertung zugeschickt und ich eine kurze Info. Dann erkläre ich dir gern die Hintergründe. LG',
      neutral:  'Hallo {name} 😊 ich schick dir gern den Link zum Test, dauert ca. 5 Minuten und ist anonym. So siehst du, wo du gerade stehst: {link}\nTrag am Ende gern deine E-Mail ein, dann bekommst du dein Ergebnis und ich weiß Bescheid. LG',
    },
    gespraech_auswertung: {
      pfeil:    'Hallo {name}, danke fürs Mitmachen! Hast du Lust, kurz über dein Ergebnis zu sprechen? Passt es dir eher unter der Woche oder am Wochenende?',
      funke:    'Hallo {name}, du hast den Test gemacht, wie cool! Was hat dich an deinem Ergebnis am meisten überrascht? Lass uns kurz drüber quatschen, eher abends oder tagsüber?',
      anker:    'Hallo {name}, danke dir, dass du den Test gemacht hast. Wie ist das Ergebnis bei dir angekommen? Wenn du magst, schauen wir es uns in Ruhe zusammen an. Passt dir eher ein Abend unter der Woche oder das Wochenende?',
      kristall: 'Hallo {name}, danke, dass du den Test gemacht hast. Wenn du magst, gehen wir dein Ergebnis zusammen durch und ich erkläre dir gern die Hintergründe. Passt es dir eher unter der Woche oder am Wochenende?',
      neutral:  'Hallo {name}, danke, dass du den Test gemacht hast! Was hat dich an deinem Ergebnis am meisten überrascht? Magst du kurz mit mir drüber sprechen, eher unter der Woche oder am Wochenende?',
    },
    einladung_ausprobieren: {
      pfeil:    'Hallo {name}, ich hab gesehen, dass du den Test gemacht hast 😊 Wollen wir kurz über dein Ergebnis sprechen? Am besten probierst du es selbst aus. Ich kann dir einen Testpatch geben, oder du startest mit einem 7er-Pack, einer Woche zum Ausprobieren für 26 € (zzgl. MwSt. und Versand): {link}',
      funke:    'Hallo {name} 😄 du hast den Test gemacht, wie cool! Was sagst du zu deinem Ergebnis? Lass uns kurz drüber quatschen, und wenn du Lust hast, bring ich dir einen Testpatch mit. Oder du holst dir gleich ein 7er-Pack, eine ganze Woche zum Entdecken für 26 € (zzgl. MwSt. und Versand): {link} Sag mir, wie du es findest!',
      anker:    'Hallo {name} 😊 danke dir, dass du den Test gemacht hast. Wenn du magst, schauen wir uns dein Ergebnis in Ruhe zusammen an. Und falls es sich für dich gut anfühlt, kannst du es ganz unverbindlich selbst ausprobieren, in deinem Tempo: mit einem Testpatch von mir oder einem 7er-Pack, einer Woche für 26 € (zzgl. MwSt. und Versand): {link}',
      kristall: 'Hallo {name}, danke, dass du den Test gemacht hast. Wenn du magst, gehen wir dein Ergebnis und die Empfehlung zusammen durch, ich erkläre dir gern die Hintergründe. Wenn du es danach selbst prüfen möchtest: Ich geb dir gern einen Testpatch, oder du startest mit einem 7er-Pack, einer Woche für 26 € (zzgl. MwSt. und Versand): {link}\nLass dir Zeit. LG',
      neutral:  'Hallo {name} 😊 ich hab gesehen, dass du den Test gemacht hast, danke dir! Magst du kurz über dein Ergebnis sprechen? Am besten probierst du es selbst aus: Ich geb dir gern einen Testpatch, oder du startest mit einem 7er-Pack, einer Woche zum Ausprobieren für 26 € (zzgl. MwSt. und Versand): {link}',
    },
    // 7er-Pack für Neukunden (Tanja 21.11.2026, Vorschlag Punkt 1). {link} = Shop-Link der Person.
    woche_ausprobieren: {
      pfeil:    'Hallo {name}, der einfachste Start: das 7er-Pack, eine Woche zum Ausprobieren, 26 € (zzgl. MwSt. und Versand). Hier geht’s lang: {link} Welcher Patch interessiert dich am meisten?',
      funke:    'Hallo {name} 😄 du willst es ausprobieren, wie schön! Mit dem 7er-Pack hast du eine ganze Woche zum Entdecken, für 26 € (zzgl. MwSt. und Versand): {link} Ich bin gespannt, welchen du dir aussuchst!',
      anker:    'Hallo {name} 😊 wenn du magst, startest du ganz in Ruhe mit einem 7er-Pack: eine Woche zum Ausprobieren, für 26 € (zzgl. MwSt. und Versand). Schau es dir an, wann es dir passt: {link} Ich helfe dir gern beim Aussuchen.',
      kristall: 'Hallo {name}, für einen ersten Eindruck gibt es das 7er-Pack: eine Woche Super Patch für 26 € (zzgl. MwSt. und Versand). Hier findest du alle Details: {link} Wenn du Fragen zur Auswahl hast, erkläre ich dir gern die Hintergründe. LG',
      neutral:  'Hallo {name} 😊 schön, dass du neugierig bist! Ein einfacher Start ist das 7er-Pack: eine Woche Super Patch zum Ausprobieren, für 26 € (zzgl. MwSt. und Versand). Hier kannst du es dir anschauen: {link} Sag mir gern, welcher dich anspricht, dann suchen wir zusammen den passenden aus.',
    },
    // 7er-Pack für Kunden: einen weiteren Patch kennenlernen (Tanja 21.11.2026, Vorschlag Punkt 3)
    neuer_patch: {
      pfeil:    'Hallo {name}, kurze Idee: Mit dem 7er-Pack testest du einen neuen Patch eine Woche lang, für 26 € (zzgl. MwSt. und Versand): {link} Welcher reizt dich?',
      funke:    'Hallo {name} 😄 Lust auf etwas Neues? Mit dem 7er-Pack probierst du einen weiteren Patch eine Woche lang aus, für 26 € (zzgl. MwSt. und Versand): {link} Ich bin gespannt, welchen du nimmst!',
      anker:    'Hallo {name} 😊 wie geht es dir? Falls du Lust hast, einen weiteren Patch kennenzulernen: Mit dem 7er-Pack geht das ganz entspannt, eine Woche lang, für 26 € (zzgl. MwSt. und Versand): {link} Ich bin gern für dich da, wenn du Fragen hast.',
      kristall: 'Hallo {name}, falls du einen weiteren Patch kennenlernen möchtest: Das 7er-Pack ist eine Woche Super Patch für 26 € (zzgl. MwSt. und Versand): {link} Ich erkläre dir gern, worin sich die Patches unterscheiden. LG',
      neutral:  'Hallo {name} 😊 wie geht’s dir? Lust, mal einen neuen Patch auszuprobieren? Mit dem 7er-Pack geht das ganz einfach: eine Woche für 26 € (zzgl. MwSt. und Versand): {link} Erzähl mir gern, was dich gerade interessiert.',
    },
    nachfassen: {
      pfeil:    'Hallo {name}, kurze Frage: Bist du schon dazu gekommen, reinzuschauen? Welche Frage ist bei dir noch offen? 😊',
      funke:    'Hallo {name} 😄 wie geht’s dir? Bist du schon dazu gekommen, reinzuschauen? Mich würde interessieren, was dir hängen geblieben ist!',
      anker:    'Hallo {name} 😊 wie geht’s dir? Ich wollte mich einfach mal melden, ganz in Ruhe. Sag einfach, wenn du Fragen hast. Drück dich',
      kristall: 'Hallo {name}, konntest du dir schon ein Bild machen? Wenn Fragen offen sind, beantworte ich sie gern. Und falls du den kurzen Test noch machen magst, schick ich dir gern den Link. LG',
      neutral:  'Hallo {name} 😊 wie geht’s dir? Bist du schon dazu gekommen, reinzuschauen? Welche Frage ist bei dir noch offen? LG',
    },
    danke_pflege: {
      pfeil:    'Danke für deine Bestellung, {name}! Sag mir einfach Bescheid, wie es dir damit geht 😊',
      funke:    'Du bist dabei 😄 danke dir, {name}! Ich bin so gespannt, was du erzählst. Meld dich, sobald du’s ausprobiert hast!',
      anker:    'Danke dir von Herzen für dein Vertrauen, {name} 😊 Wenn du Fragen hast oder einfach erzählen magst, wie es dir damit geht: Ich bin da. LG',
      kristall: 'Danke für deine Bestellung, {name}. Wenn du Fragen zur Anwendung hast, melde dich jederzeit. Ich melde mich in ein paar Wochen und frag nach deiner Erfahrung. LG',
      neutral:  'Danke dir für deine Bestellung, {name} 😊 Ich bin gespannt auf deine Erfahrung. Meld dich gern jederzeit. LG',
    },
    // Kompliment → Grund → worum es geht → Entscheidung beim Kontakt, am Ende ein Video ohne Druck (Bausteine B1–B6, Visions-Video Fassung 4)
    business_einladung: {
      pfeil:    'Hallo {name} 😊 du packst Dinge an, statt lange zu reden. Ich denk an dich, weil [Grund]. Ich bau mir gerade nebenbei etwas Eigenes auf, rund um mein Leben und auf einem Fundament, das schon steht. Hier ein kurzes Video dazu, 1,5 Minuten: [Video-Link] Ob es was für dich ist, entscheidest nur du.',
      funke:    'Hallo {name} 😄 du bringst Menschen zusammen wie kaum jemand, und ich hab an dich gedacht, weil [Grund]. Ich bau mir gerade mit tollen Menschen etwas Eigenes auf, rund um mein Leben. Ich teile das gern mit dir: Magst du dir ein kurzes Video dazu anschauen? [Video-Link] Ich bin gespannt, was du sagst, und ein Nein ist auch völlig okay!',
      anker:    'Hallo {name} 😊 ich schätze sehr, wie viel Erfahrung du mitbringst und wie gut du mit Menschen kannst. Ich denk an dich, weil [Grund]. Ich hab für mich etwas Eigenes angefangen, das ich mir so einteilen kann, wie es zu meinem Leben passt. Wenn du magst, schau dir in Ruhe dieses kurze Video an: [Video-Link] Ganz in deinem Tempo, du entscheidest.',
      kristall: 'Hallo {name}, du schaust dir Dinge genau an, das schätze ich an dir. Ich denk an dich, weil [Grund]. Ich bau mir gerade nebenberuflich etwas Eigenes auf, auf einem Fundament, das schon steht, und erklär dir gern in Ruhe, wie das funktioniert. Als Einstieg ein kurzes Video: [Video-Link] Lass dir Zeit und sag mir einfach, ob du mehr wissen möchtest. LG',
      neutral:  'Hallo {name} 😊 als ich überlegt hab, mit wem ich das teilen möchte, hab ich an dich gedacht, weil [Grund]. Ich bau mir gerade nebenbei etwas Eigenes auf, rund um mein Leben und nicht umgekehrt. Magst du dir ein kurzes Video dazu anschauen? [Video-Link] Ganz unverbindlich, du entscheidest. LG',
    },
    // Um einen Gefallen bitten: ehrlicher Anlass, kurzes Video, ehrliches Feedback, ohne Test-Link (Tanja 09.11.2026)
    feedback_bitte: {
      pfeil:    'Hallo {name} 😊 kurze Bitte an dich: Ich hab hier ein Video, 1,5 Minuten: [Video-Link] Magst du es dir anschauen und mir ehrlich sagen, ob du es gut und spannend findest? Danke dir!',
      funke:    'Hallo {name} 😄 wir hören uns ja eher selten, umso mehr freu ich mich, dich um etwas zu bitten: Schau dir doch mal dieses kurze Video an: [Video-Link] Ich bin gespannt auf deine ehrliche Meinung, findest du es gut und spannend?',
      anker:    'Hallo {name} 😊 wie geht’s dir? Wir hören uns ja eher selten, darum freu ich mich, dass ich dich um einen kleinen Gefallen bitten darf. Ich hab ein kurzes Video: [Video-Link] Magst du es dir in Ruhe anschauen und mir ehrlich sagen, wie es auf dich wirkt? Ganz in deinem Tempo.',
      kristall: 'Hallo {name}, ich hätte eine Bitte an dich: Ich hab ein kurzes Video, 1,5 Minuten: [Video-Link] Mir ist deine ehrliche Einschätzung wichtig: Ist es verständlich, gut gemacht und spannend? Danke dir! LG',
      neutral:  'Hallo {name} 😊 wir hören uns ja eher selten, umso mehr freu ich mich, dass ich dich um etwas bitten darf. Ich hab ein kurzes Video, 1,5 Minuten: [Video-Link] Magst du es dir anschauen und mir ehrlich sagen, ob du es gut und spannend findest? Danke dir!',
    },    // Zweiter Schritt: nach dem Feedback fragen, danken, dann erst um Menschen im Umfeld bitten (Situation statt Kategorie, Entlastung)
    feedback_danke: {
      pfeil:    'Hallo {name} 😊 hast du kurz ins Video geschaut? Was ist dir hängen geblieben? Und noch eine Frage: Kennst du jemanden, der offen für etwas Neues ist und das spannend finden könnte? Gib den Link einfach weiter, das reicht völlig.',
      funke:    'Hallo {name} 😄 danke dir schon mal fürs Reinschauen! Was hat dir am besten gefallen? Und sag mal: Fällt dir jemand ein, der gerade offen für etwas Neues ist und das spannend finden könnte? Dann leite ihm das Video einfach weiter, er meldet sich, wenn er mag.',
      anker:    'Hallo {name} 😊 wie geht’s dir? Danke, dass du dir Zeit genommen hast. Was hat dir am besten gefallen? Und falls dir jemand einfällt, der gern wissen möchte, wo er gerade steht: Gib das Video einfach weiter, ganz in deinem Tempo. Die Person meldet sich, wenn sie mag.',
      kristall: 'Hallo {name}, danke, dass du dir das Video angesehen hast. Wie war deine ehrliche Einschätzung? Und eine Frage noch: Kennst du jemanden, der offen für neue Wege ist und sich das gern anschauen würde? Du kannst den Link einfach weitergeben, mehr braucht es nicht. LG',
      neutral:  'Hallo {name} 😊 danke dir, dass du ins Video geschaut hast! Was hat dir am besten gefallen? Und falls dir jemand einfällt, der offen für etwas Neues ist und das spannend finden könnte: Gib das Video einfach weiter. Das reicht völlig, die Person meldet sich, wenn sie mag.',
    },
    // Antwort auf eine Frage (ohne KI nur ein allgemeiner Rahmen): Verständnis → Kern im Gespräch → öffnende Frage
    frage_antworten: {
      pfeil:    'Hallo {name}, gute Frage, danke dir! Das erklär ich dir am besten kurz am Telefon, dann kann ich genau darauf eingehen. Passt dir heute oder morgen besser?',
      funke:    'Hallo {name} 😊 danke, dass du so offen fragst, das mag ich! Lass uns kurz telefonieren, dann erzähl ich dir, wie ich das selbst erlebt habe. Wann passt es dir?',
      anker:    'Hallo {name} 😊 danke, dass du mir das so ehrlich schreibst. Ich verstehe gut, dass du dir darüber Gedanken machst. Magst du mir erzählen, was dich dabei am meisten beschäftigt? Dann schauen wir es uns ganz in Ruhe zusammen an.',
      kristall: 'Hallo {name}, danke für deine Frage, die ist berechtigt. Ich möchte sie dir lieber richtig beantworten als nur kurz per Nachricht. Sollen wir uns die Hintergründe zusammen anschauen? LG',
      neutral:  'Hallo {name} 😊 danke für deine Frage, die ist berechtigt. Am besten erklär ich dir das kurz persönlich, dann kann ich genau darauf eingehen. Was beschäftigt dich dabei am meisten?',
    },
  };
  // Begleittext zu Videos mit test: true. {link} = direkter Link zum Signalscore-Test der Person.
  const VIDEO_TEST_TEXT = 'Wenn du neugierig bist, mach danach gern den kurzen Test (ca. 5 Minuten, anonym): {link}';
  // Beispielentwurf je Video und Art (ohne KI), ersetzt dann DRAFTS[art]. Die KI bekommt dieselbe Vorgabe (VIDEO_KONTEXT in wortstil-prompts.js).
  // Signal-Score (Fassung 7), Tanja 12.11.2026 freigegeben: nach Feedback auf F6 sagt die Nachricht, worum es geht und was die Bitte ist. Test-Link nur auf Anfrage.
  const VIDEO_DRAFTS = {
    vision6: {
      feedback_bitte: 'Hallo {name}, wie geht’s dir? Wir hören uns ja eher selten, deshalb freut es mich umso mehr, wenn ich dich mal was fragen darf. Ich beschäftige mich gerade mit kleinen Patches, die man auf die Haut klebt. Dazu gibt es einen kurzen, anonymen Test (ca. 5 Minuten), mit dem du herausfindest, welche davon zu dir passen könnten. Worum es geht, siehst du in diesem Video (knapp anderthalb Minuten): [Video-Link] Schau es dir gern an und sag mir ehrlich, wie du es findest. Wenn du den Test machen möchtest, schick ich dir deinen persönlichen Link. Und wenn gerade keine Zeit ist, ist das total okay. Danke dir 😊',
    },
  };
  // Indirekte Ansprache (Tanja 09.11.2026), nur beim Nachfassen, nie in der ersten Nachricht: wenn es für den Kontakt selbst nicht passt, nach Menschen im Umfeld fragen. Situation statt Kategorie, kein Druck.
  const EMPFEHLUNG_LINE = 'Falls es für dich selbst gerade nicht passt: Kennst du jemanden in deinem Umfeld, der offen für etwas Neues ist oder gern wissen möchte, wo er gerade steht? Weitergeben reicht völlig. Sag mir einfach Bescheid, dann schick ich dir den Link dafür.';
  // Nur wenn beim Kontakt „Offen für das Business-Thema“ an ist UND im Entwurf ausdrücklich gewählt.
  const BUSINESS_LINE = 'Übrigens: Falls du Lust hast, das selbst weiterzuempfehlen, erzähl ich dir gern, wie ich das mache. Ganz unverbindlich.';
  // 7er-Pakete (Tanja 21.11.2026): nur Europa, nur Euro. Häkchen „Favorite Four“ hängt diese Zeile an (ohne KI).
  const FAVORITE_LINE = 'Und wenn du gleich mehrere entdecken möchtest: Kombinier vier 7er-Packs nach Wahl für 89 € statt 104 € (zzgl. MwSt. und Versand), der Rabatt kommt an der Kasse automatisch.';
  // Info-Karte für Partner, erscheint bei Arten mit siebener: true
  const SIEBENER_INFO = [
    'Eine Woche Super Patch zum günstigeren Einstieg. Die normalen Packungen bleiben, wie sie sind, SmartShip läuft weiter wie bisher.',
    'Verfügbar für Kontakte in der EU und in Norwegen. In der Schweiz und in Großbritannien gibt es die 7er noch nicht, dort wählst du eine andere Nachricht.',
    'Preis: 26 € je 7er-Pack, Favorite Four (vier 7er-Packs gemischt) 89 € statt 104 €, jeweils zzgl. MwSt. und Versand.',
    'Favorite Four bestellt dein Kontakt selbst über deinen Shop-Link, der Rabatt kommt an der Kasse automatisch.',
    'Für dich im BackOffice: Im Warenkorb gibt es 7er-Packs als Bündel aus 4 Packs derselben Technologie (z. B. 4× Defend). Gemischt bestellen geht nur im Kundenshop.',
    'Gib ein 7er-Pack am besten als Ganzes weiter.',
  ];

  // Wortstil-Steckbrief: gleiche Felder wie in supabase/functions/_shared/wortstil-prompts.js
  const STECKBRIEF_FIELDS = [
    ['satzlaenge', 'Satzlänge'], ['anrede', 'Anrede / Begrüßung'], ['verabschiedung', 'Verabschiedung'],
    ['emojis', 'Emojis'], ['ton', 'Ton'], ['schreibweise', 'Schreibweise'],
    ['lieblingswoerter', 'Lieblingswörter'], ['nie', 'Würde nie sagen'], ['sprache', 'Sprachnachricht vs. Text'],
  ];

  return { STECKBRIEF_FIELDS, STATUS, ARTS, SCHRITTE, VIDEOS, TYPES, TYPE_ORDER, HERKUNFT, WER, KANAL, DRAFTS, VIDEO_DRAFTS, BUSINESS_LINE, VIDEO_TEST_TEXT, EMPFEHLUNG_LINE, FAVORITE_LINE, SIEBENER_INFO,
    HANDBUCH: 'https://heyzine.com/flip-book/e2bfcd5caf.html' };
})();
