// Kern der App: Login per E-Mail (Link oder 6-stelliger Code), Einladung annehmen,
// Profil und Team (Partner einladen, Sponsor-Ansicht, Mein Coach). CRM (crm.js) und Kompass (kompass.js)
// hängen sich über window.TW ein. Daten liegen in Supabase (Frankfurt), geschützt durch
// Row Level Security: Jede Abfrage sieht nur die eigenen Zeilen.
(() => {
  'use strict';

  const C = window.APP_CONFIG;
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tw-app-auth' },
  });

  const app = document.getElementById('app');
  const tabbar = document.getElementById('tabbar');
  const modalRoot = document.getElementById('modal-root');

  const state = {
    session: null,
    profil: null,
    ready: false,         // Daten nach dem Login geladen
    loginEmail: '',
    einladung: '',        // Code aus ?einladung=…
    neuerCode: null,      // gerade erzeugter Einladungscode (nur einmal sichtbar)
    coachWahl: false,     // Auswahlliste „Coach wechseln“ offen
    msg: null,            // { text, warm }
    busy: false,
  };

  // ---------- Hilfen ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const LINK = /^https:\/\/[a-z0-9-]+\.superpatch\.com(\/.*)?$/i;
  // Superpatch-Link aus der Eingabe holen und vervollständigen (Tanja 09.12.2026: „deinname.superpatch.com“ soll reichen).
  // Ergänzt https://, macht aus http:// https://, lässt ein www. davor weg, nimmt den Link auch aus Text drumherum.
  // Rückgabe: '' (leer), der fertige Link, oder null (kein Superpatch-Link erkennbar).
  function normLink(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const m = /(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.superpatch\.com)([/?#][^\s]*)?/i.exec(s);
    if (!m) return null;
    const rest = m[2] ? (m[2][0] === '/' ? m[2] : '/' + m[2]) : '';
    const link = 'https://' + m[1].toLowerCase() + rest;
    return LINK.test(link) && link.length <= 200 ? link : null;
  }
  // Signalscore-Test der Partnerin, aus ihrem Superpatch-Link erzeugt (Tanja 09.11.2026):
  // https://deinname.superpatch.com → https://signal.superpatch.com/de-DE/survey?rsu=deinname
  function testLink(link) {
    const m = /^https:\/\/([a-z0-9-]+)\.superpatch\.com/i.exec(String(link || '').trim());
    return m && !/^(www|signal)$/i.test(m[1]) ? `https://signal.superpatch.com/de-DE/survey?rsu=${m[1].toLowerCase()}` : '';
  }
  // #/name/id/sub?param=…
  function parseRoute() {
    const h = location.hash.replace(/^#\/?/, '') || 'heute';
    const [path, query] = h.split('?');
    const parts = path.split('/');
    return { name: parts[0], id: parts[1], sub: parts[2], params: Object.fromEntries(new URLSearchParams(query || '')) };
  }
  const route = () => parseRoute().name;
  const go = (r) => { const hash = r.startsWith('#') ? r : '#/' + r; if (location.hash === hash) render(); else location.hash = hash; };
  const say = (text, warm = false) => { state.msg = { text, warm }; };
  const notice = () => {
    if (!state.msg) return '';
    const m = state.msg; state.msg = null;
    return `<p class="notice${m.warm ? ' warm' : ''}" role="status">${esc(m.text)}</p>`;
  };
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' });

  function greeting() {
    const p = state.profil || {};
    const hm = (t, d) => { const [h, m] = String(t || d).split(':').map(Number); return h * 60 + (m || 0); };
    const now = new Date(); const min = now.getHours() * 60 + now.getMinutes();
    if (min < hm(p.begruessung_morgen_bis, '11:00')) return 'Guten Morgen';
    if (min >= hm(p.begruessung_abend_ab, '18:00')) return 'Guten Abend';
    return 'Hallo';
  }

  function authError(e) {
    const m = String(e?.message || e || '');
    if (/rate limit|too many|security purposes/i.test(m)) return 'Bitte warte eine Minute und versuch es dann noch einmal.';
    if (/expired|invalid/i.test(m)) return 'Der Code stimmt nicht oder ist abgelaufen. Fordere einfach einen neuen an.';
    return 'Das hat leider nicht geklappt. Bitte versuch es gleich noch einmal.';
  }

  // Hinweis unten
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // Kopieren: Clipboard-API, sonst der alte Weg über ein unsichtbares Textfeld.
  function copyText(text, msg) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* nichts */ }
      ta.remove(); toast(ok ? msg : 'Kopieren hat nicht geklappt. Markier den Text und kopier ihn selbst.');
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => toast(msg), fallback);
    else fallback();
  }

  // Dialoge
  function openModal(html, after) {
    modalRoot.innerHTML = `<div class="backdrop" data-act="modal-bg"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
    const first = modalRoot.querySelector('input, select, textarea, button');
    if (first) first.focus();
    if (after) after(modalRoot);
  }
  function closeModal() { modalRoot.innerHTML = ''; TW.onModalClose.forEach((f) => f()); }

  // Anfrage an die Server-Funktion „wortstil“ mit dem Login-Token. Fehler kommen als { code } zurück.
  async function callWortstil(payload) {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw { code: 'not_signed_in' };
    let res;
    try {
      res = await fetch(C.wortstilUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
        body: JSON.stringify(payload),
      });
    } catch (_) { throw { code: 'network' }; }
    let out = {};
    try { out = await res.json(); } catch (_) { /* leer */ }
    if (!res.ok || out.error) throw { code: out.error || 'upstream_error' };
    return out;
  }

  // Karte „Academy“ (Profil). Freischalten legt den Partner mit der Login-E-Mail in systeme.io an.
  function academyKarte() {
    if (state.profil?.academy_seit) return `
      <div class="card sand">
        <h2>Academy</h2>
        <p>Videos, Spickzettel und Startklar-Checkliste. Du meldest dich dort mit <strong>${esc(state.session?.user?.email)}</strong> und deinem eigenen Passwort an.</p>
        <p class="small muted">Erster Besuch? Such die Mail von der Academy (auch im Spam-Ordner) und wähl dort dein Passwort. In der Academy startest du mit Modul 1 „Willkommen“. Passwort vergessen? Auf der Anmeldeseite „Passwort vergessen?“ antippen.</p>
        <div class="actions split">
          <a class="btn secondary small" href="${esc(C.academyUrl)}" target="_blank" rel="noopener">Zur Academy</a>
          <a class="btn ghost small" href="${esc(C.academyLoginUrl)}" target="_blank" rel="noopener">Anmeldeseite</a>
        </div>
      </div>`;
    return `
      <div class="card sand">
        <h2>Academy</h2>
        <p>Videos, Spickzettel und Startklar-Checkliste. Die Academy hat einen eigenen Login und liegt bei systeme.io.</p>
        <p class="small muted">Wenn du auf „Academy freischalten“ tippst, gibt die App deinen Vornamen und deine E-Mail-Adresse (${esc(state.session?.user?.email)}) an systeme.io weiter. Du bekommst dann eine Mail, in der du dein Passwort wählst. Löschst du dein Konto in der App, wird auch dein Academy-Zugang gelöscht. Mehr in der <a href="datenschutz.html">Datenschutzerklärung</a>.</p>
        <div class="actions"><button class="btn small" data-act="academy-freischalten" ${state.busy ? 'disabled' : ''}>Academy freischalten</button></div>
      </div>`;
  }

  // Schnittstelle für crm.js und kompass.js
  const TW = window.TW = {
    sb, C, state, esc, say, notice, toast, copyText, openModal, closeModal, greeting, fmtDate, testLink,
    route: parseRoute, go, render: () => render(), callWortstil,
    views: {},         // name → { html(r) → string|Promise, after?(r), tab? }
    onLogin: [],       // async () → Daten laden
    onLogout: [],      // () → Zwischenstände im Speicher verwerfen
    onRoute: [],       // (r) → bei jedem Seitenwechsel
    onModalClose: [],
    sponsorAnsichtHtml: null, // kommt aus kompass.js
  };

  // ---------- Bildschirme ohne Login ----------
  function viewLogin() {
    return `
      <div class="eyebrow">Willkommen</div>
      <h1>Anmelden</h1>
      <p class="lead">Gib deine E-Mail-Adresse ein. Du bekommst einen 6-stelligen Code und gibst ihn hier in der App ein.</p>
      ${notice()}
      <form class="card" data-form="login" novalidate>
        <label class="field" for="email">E-Mail-Adresse</label>
        <input type="email" id="email" name="email" autocomplete="email" inputmode="email" required value="${esc(state.loginEmail)}">
        <div class="actions"><button class="btn block" ${state.busy ? 'disabled' : ''}>Login-Mail schicken</button></div>
      </form>
      <p class="muted small">Neu hier? Dann melde dich nicht hier an, sondern <a href="#/einladung">löse zuerst deinen Einladungscode ein</a>. Die App ist nur mit persönlicher Einladung nutzbar. Keinen Code? Frag die Person, die dich ins Team geholt hat.</p>
      <p class="muted small"><a href="#/code">Ich habe schon einen Code</a> · <a href="datenschutz.html">Datenschutz</a> · <a href="impressum.html">Impressum</a></p>`;
  }

  function viewCode() {
    return `
      <div class="eyebrow">Fast geschafft</div>
      <h1>Code eingeben</h1>
      <p class="lead">Wir haben dir eine Mail${state.loginEmail ? ` an <strong>${esc(state.loginEmail)}</strong>` : ''} geschickt. Gib hier den Code aus der Mail ein.</p>
      ${notice()}
      <form class="card" data-form="code" novalidate>
        ${state.loginEmail ? '' : `<label class="field" for="email">E-Mail-Adresse</label>
        <input type="email" id="email" name="email" autocomplete="email" inputmode="email" required>`}
        <label class="field" for="token">6-stelliger Code</label>
        <input type="text" id="token" name="token" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required
               style="font-size:1.6rem;letter-spacing:.3em;text-align:center">
        <div class="actions"><button class="btn block" ${state.busy ? 'disabled' : ''}>Anmelden</button></div>
      </form>
      <p class="muted small">Die Mail kann bis zu 10 Minuten brauchen. Schau auch im Spam-Ordner nach. Der Code gilt eine Stunde.</p>
      <p class="muted small"><strong>Keine Mail bekommen?</strong> Wenn du neu bist, <a href="#/einladung">löse zuerst deine Einladung ein</a>. Erst danach kommt eine Login-Mail.</p>
      <p class="muted small"><button class="linklike" data-act="anderemail">Andere E-Mail-Adresse</button></p>`;
  }

  function viewEinladung() {
    return `
      <div class="eyebrow">Einladung</div>
      <h1>Schön, dass du dabei bist</h1>
      <p class="lead">Mit deinem Einladungscode legst du deinen Zugang an. Danach bekommst du eine Mail zum Anmelden.</p>
      ${notice()}
      <form class="card" data-form="einladung" novalidate>
        <label class="field" for="code">Einladungscode</label>
        <input type="text" id="code" name="code" autocomplete="off" autocapitalize="characters" maxlength="12" required value="${esc(state.einladung)}"
               style="letter-spacing:.12em;text-transform:uppercase">
        <label class="field" for="vorname">Vorname</label>
        <input type="text" id="vorname" name="vorname" autocomplete="given-name" maxlength="40" required>
        <label class="field" for="email">E-Mail-Adresse</label>
        <input type="email" id="email" name="email" autocomplete="email" inputmode="email" required>
        <label class="check"><input type="checkbox" name="einwilligung" required>
          <span>Ich habe die <a href="datenschutz.html" target="_blank" rel="noopener">Datenschutzerklärung</a> gelesen. Mir ist klar, dass meine Angaben gespeichert werden, damit ich die App nutzen kann.</span></label>
        <div class="actions"><button class="btn block" ${state.busy ? 'disabled' : ''}>Zugang anlegen</button></div>
      </form>
      <p class="muted small">Du hast schon einen Zugang? <a href="#/login">Hier anmelden</a></p>`;
  }

  // ---------- Bildschirme mit Login ----------
  function viewProfil() {
    const p = state.profil || {};
    return `
      <h1>Profil</h1>
      ${notice()}
      <form class="card" data-form="profil" novalidate>
        <label class="field" for="vorname">Vorname</label>
        <input type="text" id="vorname" name="vorname" maxlength="40" value="${esc(p.vorname)}">
        <label class="field" for="link">Mein Superpatch-Link <span class="opt">(z. B. deinname.superpatch.com)</span></label>
        <input type="text" id="link" name="superpatch_link" maxlength="300" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="deinname.superpatch.com" value="${esc(p.superpatch_link)}">
        ${state.linkFehler ? (state.linkFehler = false, '<p class="notice warm" role="alert" style="margin-top:6px">Diesen Link kann die App nicht speichern. Trag deinen Superpatch-Link so ein: deinname.superpatch.com</p>') : ''}
        ${testLink(p.superpatch_link) ? `<p class="small" style="margin-top:6px">Dein Link zum Signalscore-Test <span class="muted">(erzeugt die App aus deinem Superpatch-Link, setzt ihn in deine Test-Einladungen ein)</span>:<br><a href="${esc(testLink(p.superpatch_link))}" target="_blank" rel="noopener">${esc(testLink(p.superpatch_link))}</a>
          <button type="button" class="btn ghost small" data-act="copy-test" data-text="${esc(testLink(p.superpatch_link))}">📋 Kopieren</button></p>`
          : '<p class="small muted" style="margin-top:6px">Sobald dein Superpatch-Link hier steht, erzeugt die App daraus deinen Link zum Signalscore-Test.</p>'}
        <label class="field" for="woche">Wochenziel: neue Kontakte ansprechen</label>
        <input type="number" id="woche" name="kontakte_pro_woche" min="1" max="30" value="${esc(p.kontakte_pro_woche ?? 5)}">
        <p class="small muted">Vorschlag aus deinem Freiheits-Kompass (Ziel D3): unter 3 Std. = 3 · 3–5 Std. = 5 · 5–10 Std. = 8 · mehr als 10 Std. = 14.</p>
        <h3>Begrüßung</h3>
        <div class="row2">
          <div><label class="field" for="morgen">„Guten Morgen“ bis</label>
            <input type="time" id="morgen" name="begruessung_morgen_bis" value="${esc(String(p.begruessung_morgen_bis || '11:00').slice(0, 5))}"></div>
          <div><label class="field" for="abend">„Guten Abend“ ab</label>
            <input type="time" id="abend" name="begruessung_abend_ab" value="${esc(String(p.begruessung_abend_ab || '18:00').slice(0, 5))}"></div>
        </div>
        <p class="small muted">Dazwischen steht „Hallo“.</p>
        <h3>KI für Entwürfe</h3>
        <label class="check"><input type="checkbox" id="ki" name="ki" ${p.einwilligung_ki_am ? 'checked' : ''}>
          <span>KI-Entwürfe einschalten<br><span class="muted small">Dann schreibt die KI deine Nachrichtenentwürfe und wertet deine Wortstil-Probe aus. Dafür gehen dein Steckbrief, die Art der Nachricht, der geschätzte Typ und deine letzten 3 Notizen zum Kontakt an Claude (Anthropic, USA). Den Vornamen des Kontakts ersetzt die App vorher durch „[Name]“; schreib in Notizen möglichst keine weiteren Namen oder heiklen Angaben. Anthropic nutzt die Daten nicht zum Training und löscht sie nach spätestens 30 Tagen. Ausschalten jederzeit hier.</span></span></label>
        <div class="actions"><button class="btn" ${state.busy ? 'disabled' : ''}>Speichern</button></div>
      </form>
      <a class="tile" href="#/erinnerungen" style="margin-bottom:16px">
        <div class="t-label">🔔 Erinnerungen</div>
        <div class="t-sub">Push, E-Mail, Uhrzeit und Ruhetage</div>
      </a>
      <a class="tile" href="#/coach" style="margin-bottom:16px">
        <div class="t-label">🤝 Mein Coach</div>
        <div class="t-sub">Eine Person aus deiner Linie über deinem Sponsor, mit der du dein Profil teilen kannst</div>
      </a>
      <div id="academy">${academyKarte()}</div>
      <div class="card">
        <p class="muted small">Angemeldet als <strong>${esc(state.session?.user?.email)}</strong></p>
        <div class="actions"><button class="btn ghost small" data-act="logout">Abmelden</button></div>
      </div>
      <p class="muted small"><a href="datenschutz.html">Datenschutz</a> · <a href="impressum.html">Impressum</a> · <a href="#/konto-loeschen">Konto löschen</a></p>`;
  }

  // Eigenes Konto löschen (DSGVO Art. 17). Wessen Konto, entscheidet die Server-Funktion allein am Login-Token.
  const LOESCHWORT = 'LÖSCHEN';
  function viewKontoLoeschen() {
    return `
      <p><a class="back" href="#/profil">← Profil</a></p>
      <h1>Konto löschen</h1>
      ${notice()}
      <div class="card">
        <p>Wenn du dein Konto löschst, ist alles weg, was du in der App gespeichert hast:</p>
        <ul>
          <li>dein Profil und deine Anmeldung</li>
          <li>deine Kontakte im CRM mit allen Notizen, Entwürfen und dem Verlauf</li>
          <li>dein Freiheits-Kompass, deine Ziele, dein Rahmen und dein Wortstil-Steckbrief</li>
          <li>deine 3 Schritte, Meilensteine, Erinnerungen, Push und das Kalender-Abo</li>
          <li>deine Einladungscodes, die noch niemand eingelöst hat</li>
          <li>dein Zugang zur Academy bei systeme.io</li>
        </ul>
        <p>Die Personen, die du ins Team geholt hast, behalten ihr Konto. Sie gehören dann direkt zu der Person, die dich eingeladen hat. Was sie dir freigegeben hatten, ist danach wieder privat.</p>
        <p class="muted small">Das Löschen lässt sich nicht rückgängig machen. Dein Konto bei Superpatch selbst bleibt davon unberührt.</p>
      </div>
      <div class="card">
        <h2>Vorher deine Kontakte sichern?</h2>
        <p class="muted small">Du bekommst eine Tabelle (CSV) mit deinen Kontakten und Notizen. Sie öffnet sich in Excel, Numbers oder Google Tabellen. Die Datei liegt danach nur auf deinem Gerät.</p>
        <div class="actions"><button class="btn secondary small" data-act="kontakte-csv">Kontakte herunterladen</button></div>
      </div>
      <form class="card" data-form="konto-loeschen" novalidate>
        <label class="field" for="loeschwort">Zum Bestätigen tippe <strong>${LOESCHWORT}</strong></label>
        <input type="text" id="loeschwort" name="wort" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <div class="actions"><button class="btn danger" ${state.busy ? 'disabled' : ''}>Konto endgültig löschen</button></div>
      </form>`;
  }

  // CSV mit Semikolon und BOM, damit Excel (de-CH) Umlaute und Spalten richtig erkennt
  async function kontakteCsv() {
    const [k, n] = await Promise.all([
      sb.from('kontakte').select('*').order('name'),
      sb.from('notizen').select('kontakt_id, text, erstellt_am').order('erstellt_am'),
    ]);
    if (k.error || n.error) throw k.error || n.error;
    const D = window.CRM_DATA;
    const name = (pairs, key) => (pairs.find((p) => p[0] === key) || [])[1] || key || '';
    const status = (key) => (D.STATUS.find((s) => s.key === key) || {}).name || key || '';
    const notizen = {};
    for (const x of n.data) (notizen[x.kontakt_id] ||= []).push(`${fmtDate(x.erstellt_am)}: ${x.text}`);
    const zelle = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s) && !/^\+?[0-9 ()/-]+$/.test(s)) s = "'" + s; // keine Formeln in Excel
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const kopf = ['Name', 'Kanal', 'Telefon', 'Woher', 'Status', 'Status seit', 'Typ (geschätzt)', 'Offen fürs Business', 'Follow-up am', 'Follow-up-Notiz', 'Angelegt am', 'Notizen'];
    const zeilen = k.data.map((c) => [
      c.name, name(D.KANAL, c.kanal), c.telefon, name(D.HERKUNFT, c.herkunft), status(c.status), fmtDate(c.status_seit),
      c.typ_geschaetzt ? (D.TYPES[c.typ_geschaetzt] || {}).name || c.typ_geschaetzt : '', c.business_offen ? 'ja' : 'nein',
      c.follow_up_am ? fmtDate(c.follow_up_am) : '', c.follow_up_notiz, fmtDate(c.erstellt_am), (notizen[c.id] || []).join('\n'),
    ]);
    const csv = '﻿' + [kopf, ...zeilen].map((z) => z.map(zelle).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `kontakte-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return k.data.length;
  }

  // Zwei Videos zur App für neue Partner (Fassung 2 ohne Kalender, abgenommen 23.11.2026).
  // Dateien: Videos/Tanja-Wissel_Team-App_Teaser_9x16_klein.mp4 und …_Anleitung_klein.mp4
  const TEAM_VIDEOS = [
    { titel: 'Deine Team-App kurz vorgestellt', dauer: '1:24', url: 'https://app.tanjawissel.ch/videos/team-app-teaser.mp4' },
    { titel: 'So nutzt du die Team-App', dauer: '5:44', url: 'https://app.tanjawissel.ch/videos/team-app-anleitung.mp4' },
  ];
  const teamVideoText = () => 'Zwei kurze Videos zu unserer Team-App:\n'
    + TEAM_VIDEOS.map((v) => `▶️ ${v.titel} (${v.dauer}): ${v.url}`).join('\n');
  function teamVideosCard() {
    const text = teamVideoText();
    return `<div class="card">
        <h2>Videos zur App für neue Partner</h2>
        <p class="muted small">Schick sie zusammen mit der Einladung. So sieht dein neuer Partner gleich, was die App kann und wie sie funktioniert.</p>
        ${TEAM_VIDEOS.map((v) => `<div class="video-item" style="margin-top:8px">
          <div><b>${esc(v.titel)}</b> <span class="small muted">· ${esc(v.dauer)}</span></div>
          <div class="actions" style="margin-top:6px">
            <a class="btn secondary small" href="${esc(v.url)}" target="_blank" rel="noopener">Ansehen</a>
            <button class="btn secondary small" data-act="copy-video" data-text="${esc(v.url)}">📋 Link kopieren</button>
          </div></div>`).join('')}
        <div class="actions" style="margin-top:10px">
          <button class="btn small" data-act="copy-video" data-text="${esc(text)}">Beide Links kopieren</button>
          ${navigator.share ? `<button class="btn secondary small" data-act="share-videos" data-text="${esc(text)}">Teilen</button>` : ''}
          <a class="btn olive small" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">WhatsApp</a>
        </div>
      </div>`;
  }

  async function viewTeam() {
    const myId = state.session.user.id;
    const [partner, codes, ansicht, coachees] = await Promise.all([
      sb.rpc('meine_partner'),
      sb.from('einladungscodes').select('id, notiz, max_nutzungen, genutzt, gueltig_bis, widerrufen_am, erstellt_am').order('erstellt_am', { ascending: false }).limit(20),
      // RLS: eigene Zeile (Vorschau) und die der DIREKTEN Partner
      sb.from('sponsor_ansicht').select('owner_id, ziele, fuehrung, rahmen, aktualisiert_am').neq('owner_id', myId),
      sb.rpc('meine_coachees'),
    ]);
    const coachList = coachees.data || [];
    const list = partner.data || [];
    const byOwner = Object.fromEntries((ansicht.data || []).map((a) => [a.owner_id, a]));
    const now = Date.now();
    const status = (c) => c.widerrufen_am ? 'widerrufen' : c.genutzt >= c.max_nutzungen ? 'eingelöst' : new Date(c.gueltig_bis) < now ? 'abgelaufen' : `gültig bis ${fmtDate(c.gueltig_bis)}`;
    const aktiv = (c) => !c.widerrufen_am && c.genutzt < c.max_nutzungen && new Date(c.gueltig_bis) >= now;
    // Nur offene Codes zeigen: eingelöste stehen als Partner oben, abgelaufene/widerrufene braucht niemand mehr
    const offen = (codes.data || []).filter(aktiv);
    const nc = state.neuerCode;
    const link = nc ? `${C.appUrl}?einladung=${encodeURIComponent(nc)}` : '';
    const text = nc ? `Hallo! Hier ist deine Einladung für unsere Team-App: ${link} (Code ${nc}, 14 Tage gültig).` : '';
    const partnerItem = (p) => {
      const a = byOwner[p.id];
      return `<li><div class="c-item"><div class="c-top"><span class="c-name">${esc(p.vorname || 'ohne Namen')}</span>
        <span class="due">${p.eingeladen_am ? 'seit ' + fmtDate(p.eingeladen_am) : ''}</span></div>
        ${a && TW.sponsorAnsichtHtml ? `<details class="partner-ansicht"><summary class="small">Freigegebenes Profil ansehen</summary>
          <div class="sponsor-view">${TW.sponsorAnsichtHtml(a, p.vorname)}
          <p class="muted small" style="margin-top:12px">Stand ${fmtDate(a.aktualisiert_am)}</p></div></details>`
        : '<div class="c-sub">Noch nichts freigegeben.</div>'}</div></li>`;
    };
    return `
      <h1>Team</h1>
      ${notice()}
      <div class="card">
        <h2>Partner einladen</h2>
        ${nc ? `<p>Dein neuer Einladungscode (nur jetzt sichtbar):</p>
          <p style="font-size:1.6rem;font-weight:700;letter-spacing:.12em;margin:.2em 0 .4em">${esc(nc)}</p>
          <p class="muted small" style="word-break:break-all">${esc(link)}</p>
          <div class="actions">
            <button class="btn small" data-act="copy-invite" data-text="${esc(text)}">Einladung kopieren</button>
            <a class="btn secondary small" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">In WhatsApp öffnen</a>
            <button class="btn secondary small" data-act="er-einladung-mail" data-code="${esc(nc)}">Per Mail schicken</button>
          </div>
          <p class="muted small">Du verschickst die Einladung selbst oder lässt sie per Mail schicken. Der Code gilt 14 Tage für eine Person.</p>`
        : `<p class="muted">Erzeuge einen Code für eine Person, die du ins Team holst. Sie wird damit dein direkter Partner.</p>
          <form data-form="einladen" novalidate>
            <label class="field" for="notiz">Für wen? <span class="opt">(nur für dich, z. B. „Maria“)</span></label>
            <input type="text" id="notiz" name="notiz" maxlength="80">
            <div class="actions"><button class="btn" ${state.busy ? 'disabled' : ''}>Einladungscode erzeugen</button></div>
          </form>`}
      </div>
      ${teamVideosCard()}
      <div class="card">
        <h2>Meine Partner</h2>
        ${partner.error || ansicht.error ? '<p class="notice warm">Die Partnerliste konnte nicht geladen werden. Bitte lade die Seite neu.</p>' : ''}
        ${list.length ? `<ul class="clist">${list.map(partnerItem).join('')}</ul>`
        : '<p class="empty">Noch keine Partner. Sobald jemand deinen Code einlöst, steht die Person hier.</p>'}
        <p class="muted small">Du siehst hier nur Vornamen und das, was deine Partner selbst freigeben: Ziele, Führungshinweise und Rahmen. Kontakte und Typ deiner Partner siehst du nie.</p>
      </div>
      <a class="tile" href="#/coach" style="margin-bottom:16px">
        <div class="t-label">🤝 Mein Coach</div>
        <div class="t-sub">Eine Person aus deiner Linie über deinem Sponsor, mit der du dein Profil teilen kannst</div>
      </a>
      ${coachList.length ? `<div class="card">
        <h2>Ich bin Coach für</h2>
        <ul class="clist">${coachList.map(coacheeItem).join('')}</ul>
        <p class="muted small">Diese Partner aus deiner Linie haben dich als Coach gewählt. Du siehst nur, was sie dir selbst freigeben.</p>
      </div>` : ''}
      ${offen.length ? `<div class="card">
        <h2>Meine offenen Einladungscodes</h2>
        <ul class="clist">${offen.map((c) => `<li><a><div class="c-top"><span class="c-name">${esc(c.notiz || 'ohne Notiz')}</span>
          <span class="due">${esc(status(c))}</span></div>
          <div class="c-sub"><button class="linklike" data-act="widerrufen" data-id="${esc(c.id)}">widerrufen</button></div></a></li>`).join('')}</ul>
      </div>` : ''}`;
  }

  // „Mein Coach“: eine Person aus der Upline über dem direkten Sponsor. Wählen, Wechseln und
  // Prüfen der Linie macht der Server (coach_waehlen). Eigene Schalter, Start aus.
  const COACH_SCHALTER = [
    ['coach_ziele', 'Ziele', 'WARUM, 12-Monats-Ziel, Kunden- und Partnerziel, Wachstumsziel'],
    ['coach_fuehrung', 'Führungshinweise', 'So begleitet dein Coach dich, Frühwarnzeichen, passendes Tempo (ohne Typnamen)'],
    ['coach_rahmen', 'Rahmen', 'Zeit, Energie, Kanäle, Lernstil, dein 30-Tage-Erkennungszeichen und deine Hänger-Absprache (ohne deine Notiz an den Sponsor)'],
  ];
  const ebeneText = (n) => n ? `${n} Ebenen über dir` : 'in deiner Linie';

  async function viewCoach() {
    const [mc, up, fr] = await Promise.all([
      sb.rpc('mein_coach'),
      sb.rpc('meine_upline'),
      sb.from('freigaben').select('coach_ziele, coach_fuehrung, coach_rahmen').maybeSingle(),
    ]);
    const fehler = mc.error || up.error || fr.error;
    const coach = (mc.data || [])[0];
    const upline = up.data || [];
    const f = fr.data || {};
    const auswahl = () => upline.length
      ? `<ul class="clist">${upline.map((u) => `<li><div class="c-item"><div class="c-top"><span class="c-name">${esc(u.vorname || 'ohne Namen')}</span>
          <span class="due">${esc(ebeneText(u.ebene))}</span></div>
          <div class="c-sub">${coach && coach.id === u.id ? 'dein Coach'
            : `<button class="btn secondary small" data-act="coach-waehlen" data-id="${esc(u.id)}" data-name="${esc(u.vorname || '')}" ${state.busy ? 'disabled' : ''}>Als Coach wählen</button>`}</div></div></li>`).join('')}</ul>`
      : '<p class="empty">In deiner Linie gibt es über deinem Sponsor noch niemanden in der App.</p>';
    const sw = ([key, title, desc]) => `
      <div class="toggle"><div><strong>${title}</strong><br><span class="muted small">${desc}</span></div>
        <label class="switch"><input type="checkbox" data-coach-share="${key}" ${f[key] ? 'checked' : ''} aria-label="${title} für den Coach freigeben"><span class="slider"></span></label></div>`;
    return `
      <h1>Mein Coach</h1>
      ${notice()}
      ${fehler ? '<p class="notice warm">Das konnte gerade nicht geladen werden. Bitte lade die Seite neu.</p>' : ''}
      <div class="card">
        <p>Neben deinem Sponsor kannst du dir eine Person aus deiner Linie weiter oben als Coach wählen, zum Beispiel für einen zweiten Blick von außen.</p>
        <p class="muted small">Dein Coach sieht nur, was du hier freigibst. Dein Sponsor erfährt nicht, wen du gewählt hast. Du kannst deinen Coach jederzeit wechseln oder entfernen, und dein Coach kann das Coaching auch selbst beenden.</p>
      </div>
      ${coach ? `
      <div class="card">
        <h2>${esc(coach.vorname || 'Dein Coach')}</h2>
        <p class="muted small">${esc(ebeneText(coach.ebene))} · dein Coach seit ${fmtDate(coach.seit)}</p>
        <h3>Mit meinem Coach teilen</h3>
        ${COACH_SCHALTER.map(sw).join('')}
        <div class="actions split">
          <button class="btn secondary small" data-act="coach-wechseln">Coach wechseln</button>
          <button class="btn ghost small" data-act="coach-entfernen">Coach entfernen</button>
        </div>
      </div>
      ${state.coachWahl ? `<div class="card"><h2>Neuen Coach wählen</h2>
        <p class="muted small">Beim Wechsel gehen alle Schalter aus. Du gibst für die neue Person bewusst neu frei.</p>
        ${auswahl()}
        <div class="actions"><button class="btn ghost small" data-act="coach-abbrechen">Abbrechen</button></div></div>` : ''}
      <div class="sponsor-view">
        <div class="eyebrow">Vorschau · Das sieht dein Coach</div>
        ${coach.ziele || coach.fuehrung || coach.rahmen ? TW.sponsorAnsichtHtml ? TW.sponsorAnsichtHtml(coach, state.profil?.vorname) : ''
          : '<p class="empty">Noch nichts freigegeben. Dein Coach sieht im Moment nichts aus deinem Profil.</p>'}
        <p class="muted small" style="margin-top:12px">Typ, Antriebe, Kontakte und Meilensteine sind nie Teil der Freigabe.</p>
      </div>`
      : `<div class="card"><h2>Coach wählen</h2>
        <p class="muted small">Zur Auswahl stehen alle, die in deiner Linie über deinem Sponsor stehen und die App nutzen. Danach ist erst einmal nichts freigegeben.</p>
        ${auswahl()}</div>`}
      <p style="margin-top:12px"><a class="linklike small" href="#/profil">← Zurück zum Profil</a></p>`;
  }

  // Team › „Ich bin Coach für“: Partner aus der Downline, die mich gewählt haben
  const coacheeItem = (p) => {
    const frei = p.ziele || p.fuehrung || p.rahmen;
    return `<li><div class="c-item"><div class="c-top"><span class="c-name">${esc(p.vorname || 'ohne Namen')}</span>
      <span class="due">seit ${fmtDate(p.seit)}</span></div>
      ${frei && TW.sponsorAnsichtHtml ? `<details class="partner-ansicht"><summary class="small">Freigegebenes Profil ansehen</summary>
        <div class="sponsor-view">${TW.sponsorAnsichtHtml(p, p.vorname)}</div></details>`
      : '<div class="c-sub">Noch nichts freigegeben.</div>'}
      <div class="c-sub"><button class="linklike" data-act="coaching-beenden" data-id="${esc(p.id)}" data-name="${esc(p.vorname || '')}">Coaching beenden</button></div></div></li>`;
  };

  TW.views.profil = { html: viewProfil };
  TW.views.team = { html: viewTeam };
  TW.views.coach = { html: viewCoach, tab: 'profil' };
  TW.views['konto-loeschen'] = { html: viewKontoLoeschen, tab: 'profil' };

  // ---------- Darstellen ----------
  let lastHash = null;
  let renderToken = 0;
  async function render() {
    const token = ++renderToken;
    const r = parseRoute();
    const loggedIn = !!state.session;
    tabbar.hidden = !loggedIn;

    let html, view = null;
    if (!loggedIn) {
      html = r.name === 'code' ? viewCode() : r.name === 'einladung' ? viewEinladung() : viewLogin();
    } else if (!state.ready) {
      html = '<p class="muted">Einen Moment …</p>';
    } else {
      view = TW.views[r.name] || TW.views.heute;
      html = await view.html(r);
    }
    if (token !== renderToken) return; // inzwischen neu gezeichnet
    const tab = view ? (view.tab || r.name) : '';
    tabbar.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));

    // Eingaben bleiben beim Neuzeichnen auf derselben Seite erhalten (z. B. nach einer Fehlermeldung)
    const keep = {};
    if (lastHash === location.hash && !(view && view.noKeep)) app.querySelectorAll('input[id]').forEach((i) => { keep[i.id] = i.type === 'checkbox' ? i.checked : i.value; });
    lastHash = location.hash;
    app.innerHTML = html;
    app.querySelectorAll('input[id]').forEach((i) => {
      if (!(i.id in keep)) return;
      if (i.type === 'checkbox') i.checked = keep[i.id]; else i.value = keep[i.id];
    });
    const first = app.querySelector('input:not([type=checkbox])');
    if (!loggedIn && first && !first.value) first.focus({ preventScroll: true });
    if (view && view.after) view.after(r);
  }

  async function loadProfil() {
    const { data, error } = await sb.from('profil').select('*').eq('id', state.session.user.id).maybeSingle();
    if (error) say('Dein Profil konnte nicht geladen werden. Bitte lade die Seite neu.', true);
    state.profil = data;
  }

  // Nach dem Login: Profil und die Daten der Module laden
  async function afterLogin() {
    state.ready = false;
    await loadProfil();
    await Promise.all(TW.onLogin.map((f) => f().catch((e) => { console.error(e); say('Ein Teil deiner Daten konnte nicht geladen werden. Bitte lade die Seite neu.', true); })));
    state.ready = true;
  }

  function afterLogout() {
    state.profil = null; state.neuerCode = null; state.ready = false;
    TW.onLogout.forEach((f) => f());
  }

  async function busy(fn) {
    state.busy = true; await render();
    try { await fn(); } finally { state.busy = false; await render(); }
  }

  // ---------- Formulare ----------
  app.addEventListener('submit', async (ev) => {
    const f = ev.target;
    const kind = f.dataset.form;
    if (!kind) return; // Formulare der Module
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));

    if (kind === 'login') {
      const email = String(d.email || '').trim().toLowerCase();
      if (!EMAIL.test(email)) { say('Bitte gib eine gültige E-Mail-Adresse ein.', true); return render(); }
      state.loginEmail = email;
      return busy(async () => {
        const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: C.appUrl } });
        // Gleiche Antwort für unbekannte Adressen: niemand soll prüfen können, wer dabei ist.
        if (error && /rate limit|too many|security purposes/i.test(error.message)) { say(authError(error), true); return; }
        location.hash = '#/code';
      });
    }

    if (kind === 'code') {
      const email = state.loginEmail || String(d.email || '').trim().toLowerCase();
      const token = String(d.token || '').replace(/\D/g, '');
      if (!EMAIL.test(email)) { say('Bitte gib deine E-Mail-Adresse ein.', true); return render(); }
      if (token.length !== 6) { say('Der Code hat 6 Ziffern.', true); return render(); }
      return busy(async () => {
        const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
        if (error) say(authError(error), true);
        else { state.loginEmail = ''; location.hash = '#/heute'; }
      });
    }

    if (kind === 'einladung') {
      const body = {
        code: String(d.code || '').trim(),
        vorname: String(d.vorname || '').trim(),
        email: String(d.email || '').trim().toLowerCase(),
        einwilligung: d.einwilligung === 'on',
      };
      if (!body.code || !body.vorname || !EMAIL.test(body.email)) { say('Bitte füll Code, Vorname und E-Mail-Adresse aus.', true); return render(); }
      if (!body.einwilligung) { say('Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.', true); return render(); }
      return busy(async () => {
        let res, out = {};
        try {
          res = await fetch(C.einladungUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
          out = await res.json().catch(() => ({}));
        } catch { say('Keine Verbindung. Bitte prüf dein Internet und versuch es noch einmal.', true); return; }
        if (res.ok) {
          state.loginEmail = body.email; state.einladung = '';
          history.replaceState(null, '', location.pathname + '#/code');
          say(out.mail === false ? 'Dein Zugang ist angelegt. Die Login-Mail konnte gerade nicht verschickt werden: Melde dich gleich unter „Anmelden“ mit deiner Adresse an.' : 'Dein Zugang ist angelegt.');
          return;
        }
        const msgs = {
          code_ungueltig: 'Der Einladungscode ist ungültig, schon benutzt oder abgelaufen. Frag nach einem neuen Code.',
          zu_viele_versuche: 'Zu viele Versuche. Bitte warte eine Stunde und versuch es dann noch einmal.',
          einwilligung_fehlt: 'Bitte bestätige, dass du die Datenschutzerklärung gelesen hast.',
          invalid_request: 'Bitte prüf deine Angaben (Code, Vorname, E-Mail-Adresse).',
        };
        say(msgs[out.error] || 'Das hat leider nicht geklappt. Bitte versuch es gleich noch einmal.', true);
      });
    }

    if (kind === 'profil') {
      // Fehler stehen oben auf der Seite; auf dem Handy ist man beim Speichern unten, darum zusätzlich der Hinweis unten.
      const fehler = (text) => { say(text, true); toast(text); return render(); };
      const link = normLink(d.superpatch_link);
      if (link === null) { state.linkFehler = true; return fehler('Nicht gespeichert: Trag deinen Superpatch-Link so ein: deinname.superpatch.com'); }
      if (f.elements.superpatch_link) f.elements.superpatch_link.value = link; // zeigt den vervollständigten Link
      const woche = Number(d.kontakte_pro_woche);
      if (!(woche >= 1 && woche <= 30)) return fehler('Nicht gespeichert: Wochenziel bitte als Zahl von 1 bis 30.');
      const ki = d.ki === 'on';
      return busy(async () => {
        const { data, error } = await sb.from('profil').update({
          vorname: String(d.vorname || '').trim() || null,
          superpatch_link: link || null,
          kontakte_pro_woche: woche,
          begruessung_morgen_bis: d.begruessung_morgen_bis || '11:00',
          begruessung_abend_ab: d.begruessung_abend_ab || '18:00',
          einwilligung_ki_am: ki ? (state.profil?.einwilligung_ki_am || new Date().toISOString()) : null,
        }).eq('id', state.session.user.id).select().maybeSingle();
        if (error || !data) { say('Speichern hat nicht geklappt. Bitte prüf deine Angaben.', true); toast('Speichern hat nicht geklappt.'); }
        else { state.profil = data; say('Gespeichert.'); toast('Gespeichert ✓'); }
      });
    }

    if (kind === 'konto-loeschen') {
      if (String(d.wort || '').trim().toUpperCase() !== LOESCHWORT) { say(`Bitte tippe ${LOESCHWORT}, um zu bestätigen.`, true); return render(); }
      return busy(async () => {
        const { data } = await sb.auth.getSession();
        const token = data.session?.access_token;
        let res;
        try {
          res = await fetch(C.kontoLoeschenUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, apikey: C.supabaseAnonKey },
            body: JSON.stringify({ bestaetigung: LOESCHWORT }),
          });
        } catch (_) { say('Keine Verbindung. Bitte prüf dein Internet und versuch es noch einmal.', true); return; }
        if (!res.ok) {
          say(res.status === 401 ? 'Bitte melde dich neu an und versuch es dann noch einmal.'
            : 'Das Löschen hat nicht geklappt. Bitte versuch es später noch einmal oder schreib an academy@tanjawissel.ch.', true);
          return;
        }
        // Konto ist weg: Sitzung nur noch hier im Browser beenden (vorher abmelden, damit kein zweites Neuzeichnen kommt)
        state.session = null; afterLogout();
        await sb.auth.signOut({ scope: 'local' }).catch(() => {});
        say('Dein Konto und alle deine Daten sind gelöscht. Danke, dass du dabei warst.');
        history.replaceState(null, '', location.pathname + '#/login');
      });
    }

    if (kind === 'einladen') {
      return busy(async () => {
        const { data, error } = await sb.rpc('einladungscode_erstellen', { p_notiz: String(d.notiz || '').trim() || null });
        if (error) say('Der Code konnte nicht erzeugt werden. Bitte versuch es noch einmal.', true);
        else state.neuerCode = data;
      });
    }
  });

  // ---------- Knöpfe ----------
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'modal-bg') { if (ev.target === b) closeModal(); return; }
    if (act === 'modal-close') { closeModal(); return; }
    if (act === 'anderemail') { state.loginEmail = ''; return go('login'); }
    if (act === 'logout') { await sb.auth.signOut(); afterLogout(); return go('login'); }
    if (act === 'kontakte-csv') {
      b.disabled = true;
      try { const n = await kontakteCsv(); toast(n ? `${n} Kontakte heruntergeladen` : 'Du hast noch keine Kontakte gespeichert'); }
      catch (e) { console.error(e); toast('Herunterladen hat nicht geklappt. Bitte versuch es noch einmal.'); }
      b.disabled = false;
      return;
    }
    if (act === 'academy-freischalten') {
      return busy(async () => {
        const { data } = await sb.auth.getSession();
        let res, out = {};
        try {
          res = await fetch(C.academyFreischaltenUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + data.session?.access_token, apikey: C.supabaseAnonKey },
            body: '{}',
          });
          out = await res.json().catch(() => ({}));
        } catch (_) { say('Keine Verbindung. Bitte prüf dein Internet und versuch es noch einmal.', true); return; }
        if (!res.ok || !out.academy_seit) {
          say(res.status === 401 ? 'Bitte melde dich neu an und versuch es dann noch einmal.'
            : res.status === 503 ? 'Die Academy ist noch nicht mit der App verbunden. Bitte versuch es später noch einmal.'
            : 'Die Academy hat gerade nicht geantwortet. Bitte versuch es gleich noch einmal oder schreib an academy@tanjawissel.ch.', true);
          return;
        }
        state.profil = { ...state.profil, academy_seit: out.academy_seit };
        say(out.neu ? 'Deine Academy ist freigeschaltet. Du bekommst gleich eine Mail von der Academy, darin wählst du dein Passwort. Schau auch im Spam-Ordner nach.'
          : 'Deine Academy ist freigeschaltet. Du hattest schon einen Zugang: Melde dich mit deinem Passwort an oder tipp auf der Anmeldeseite auf „Passwort vergessen?“.');
      });
    }
    if (act === 'copy-invite') { copyText(b.dataset.text, 'Einladung kopiert'); b.textContent = 'Kopiert ✓'; return; }
    if (act === 'copy-video') { copyText(b.dataset.text, 'Kopiert. Jetzt selbst verschicken.'); b.textContent = 'Kopiert ✓'; return; }
    if (act === 'share-videos') { navigator.share({ title: 'Videos zur Team-App', text: b.dataset.text }).catch(() => {}); return; }
    if (act === 'copy-test') { copyText(b.dataset.text, 'Test-Link kopiert'); b.textContent = 'Kopiert ✓'; return; }
    if (act === 'widerrufen') {
      if (!window.confirm('Diesen Einladungscode wirklich widerrufen?')) return;
      const { error } = await sb.rpc('einladungscode_widerrufen', { p_id: b.dataset.id });
      say(error ? 'Widerrufen hat nicht geklappt.' : 'Code widerrufen.', !!error);
      return render();
    }
    if (act === 'coach-wechseln') { state.coachWahl = true; return render(); }
    if (act === 'coach-abbrechen') { state.coachWahl = false; return render(); }
    if (act === 'coach-waehlen') {
      const name = b.dataset.name || 'Diese Person';
      return busy(async () => {
        const { error } = await sb.rpc('coach_waehlen', { p_coach: b.dataset.id });
        if (error) { say('Das hat nicht geklappt. Bitte lade die Seite neu und versuch es noch einmal.', true); return; }
        state.coachWahl = false;
        say(`${name} ist jetzt dein Coach. Noch ist nichts freigegeben: Du entscheidest unten, was ${name} sehen darf.`);
      });
    }
    if (act === 'coach-entfernen') {
      if (!window.confirm('Coach wirklich entfernen? Die Person sieht danach nichts mehr aus deinem Profil.')) return;
      return busy(async () => {
        const { error } = await sb.rpc('coach_entfernen');
        state.coachWahl = false;
        say(error ? 'Entfernen hat nicht geklappt.' : 'Dein Coach ist entfernt.', !!error);
      });
    }
    if (act === 'coaching-beenden') {
      if (!window.confirm(`Coaching für ${b.dataset.name || 'diese Person'} wirklich beenden? Du siehst danach nichts mehr aus dem Profil.`)) return;
      return busy(async () => {
        const { error } = await sb.rpc('coaching_beenden', { p_partner: b.dataset.id });
        say(error ? 'Beenden hat nicht geklappt.' : 'Coaching beendet.', !!error);
      });
    }
  });

  // Schalter „Mit meinem Coach teilen“
  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    const key = t.dataset && t.dataset.coachShare;
    if (!key) return;
    t.disabled = true;
    const { error } = await sb.from('freigaben').update({ [key]: t.checked }).eq('owner_id', state.session.user.id).select().single();
    if (error) { t.checked = !t.checked; toast('Speichern hat nicht geklappt. Bitte versuch es noch einmal.'); t.disabled = false; return; }
    toast('Gespeichert');
    render(); // Vorschau neu
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalRoot.innerHTML) closeModal(); });

  window.addEventListener('hashchange', () => {
    const r = parseRoute();
    if (r.name !== 'team') state.neuerCode = null;
    if (r.name !== 'coach') state.coachWahl = false;
    if (modalRoot.innerHTML) closeModal();
    window.scrollTo(0, 0);
    TW.onRoute.forEach((f) => f(r));
    render();
  });

  // ---------- Start ----------
  async function start() {
    const params = new URLSearchParams(location.search);
    const code = params.get('einladung');
    if (code) {
      state.einladung = code;
      history.replaceState(null, '', location.pathname + '#/einladung');
    }
    if (params.get('error_description')) say('Der Login-Link ist abgelaufen oder wurde schon benutzt. Fordere einfach einen neuen Code an.', true);

    // Mit dem Login-Link kommt ?code=… zurück; supabase-js tauscht ihn beim Start ein.
    const { data } = await sb.auth.getSession();
    state.session = data.session;
    if (params.has('code')) {
      history.replaceState(null, '', location.pathname + '#/heute');
      if (!state.session) say('Der Link hat in diesem Browser nicht geklappt. Gib einfach den 6-stelligen Code aus der Mail ein.', true);
    }
    if (state.session) { await render(); await afterLogin(); }
    else if (!['code', 'einladung'].includes(route())) history.replaceState(null, '', location.pathname + location.search + '#/login');
    await render();

    sb.auth.onAuthStateChange((event, session) => {
      const was = !!state.session;
      state.session = session;
      // Nicht direkt im Callback auf Supabase warten (sonst blockiert supabase-js), darum setTimeout
      if (session && !was) setTimeout(async () => {
        if (['login', 'code', 'einladung'].includes(route())) history.replaceState(null, '', location.pathname + '#/heute');
        await render(); await afterLogin(); render();
      }, 0);
      if (!session && was) { afterLogout(); go('login'); }
    });
  }

  // Erst starten, wenn crm.js und kompass.js sich eingehängt haben
  document.addEventListener('DOMContentLoaded', start);
})();
