/* CRM + Tagesdashboard. Übernommen aus „Prototyp CRM“, Daten jetzt in Supabase
   (kontakte, notizen, verlauf, entwuerfe, prioritaeten; RLS: nur die eigenen Zeilen).
   Verlauf „angelegt“ und „status“ sowie status_seit schreibt die Datenbank selbst.
   Nach dem Login liegen die eigenen Daten im Speicher (S); jede Änderung geht zuerst an
   die Datenbank, danach wird der Speicher mit der Antwort aktualisiert. */
(function () {
  'use strict';
  const T = window.TW;
  const C = window.CRM_DATA;
  const sb = T.sb;
  const esc = T.esc;

  // ---------- Hilfen ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // Zeitpunkte liegen im Speicher als lokale Zeit „JJJJ-MM-TTTHH:MM:SS“ (dann passen Tagesvergleiche)
  const loc = (ts) => { if (!ts) return null; const d = new Date(ts); return `${iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const now = () => loc(new Date());
  const today = () => iso(new Date());
  const addDays = (isoDate, n) => { const d = new Date(isoDate + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((new Date(b.slice(0, 10) + 'T12:00') - new Date(a.slice(0, 10) + 'T12:00')) / 86400000);
  const weekStart = () => { const d = new Date(); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); };
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const fmtDate = (isoDate) => { const d = new Date(isoDate.slice(0, 10) + 'T12:00'); return `${WD[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; };
  const fmtShort = (isoDate) => { const d = new Date(isoDate.slice(0, 10) + 'T12:00'); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; };
  const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '[Name]';
  const statusOf = (key) => C.STATUS.find((s) => s.key === key) || C.STATUS[0];
  const artOf = (key) => C.ARTS.find((a) => a.key === key);
  const statusIndex = (key) => C.STATUS.findIndex((s) => s.key === key);
  const profil = () => T.state.profil || {};
  const render = () => T.render();
  const go = (hash) => T.go(hash);
  const toast = T.toast;
  const crmView = (name) => ['heute', 'kontakte', 'kontakt', 'neu', 'sprachnotiz', 'entwurf', 'import', 'wer'].includes(name);

  // ---------- Speicher (nur im Arbeitsspeicher, Quelle ist die Datenbank) ----------
  const empty = () => ({ kontakte: [], notizen: [], verlauf: [], entwuerfe: [], prioritaeten: [] });
  let S = empty();

  const normK = (k) => Object.assign({}, k, {
    telefon: k.telefon || '', herkunft: k.herkunft || '', warum: k.warum || '', kanal: k.kanal || '', follow_up_notiz: k.follow_up_notiz || '',
    status_seit: loc(k.status_seit), erstellt_am: loc(k.erstellt_am), geaendert_am: loc(k.geaendert_am),
  });
  const normV = (v) => Object.assign({}, v, { von: v.von || '', nach: v.nach || '', am: loc(v.am) });
  const normN = (n) => Object.assign({}, n, { erstellt_am: loc(n.erstellt_am) });
  const normP = (p) => Object.assign({}, p, { erledigt_am: loc(p.erledigt_am) });

  // Fehler zeigen, Ergebnis oder null zurückgeben
  async function db(query, msg) {
    const { data, error } = await query;
    if (error) { console.error(error); toast(msg || 'Speichern hat nicht geklappt. Bitte versuch es nochmal.'); return null; }
    return data ?? true;
  }

  async function load() {
    const since = addDays(today(), -14);
    const res = await Promise.all([
      sb.from('kontakte').select('*'),
      sb.from('notizen').select('*'),
      sb.from('verlauf').select('*'),
      sb.from('entwuerfe').select('*'),
      sb.from('prioritaeten').select('*').gte('datum', since),
      sb.from('wortstil_steckbrief').select('steckbrief').maybeSingle(),
      sb.from('wortstil_muster').select('id, text, erstellt_am').order('erstellt_am', { ascending: false }),
    ]);
    const bad = res.find((r) => r.error);
    if (bad) throw bad.error;
    const [k, n, v, e, p, sbf, mu] = res.map((r) => r.data);
    S = { kontakte: k.map(normK), notizen: n.map(normN), verlauf: v.map(normV), entwuerfe: e.map(normN), prioritaeten: p.map(normP) };
    T.state.steckbrief = sbf ? sbf.steckbrief : null;
    T.state.muster = mu || [];
  }
  T.onLogin.push(load);
  T.onLogout.push(() => { S = empty(); DR = null; F = null; REC = null; IMP = null; listSearch = ''; T.state.steckbrief = null; T.state.muster = []; });

  const kontakt = (id) => S.kontakte.find((k) => k.id === id);
  const putK = (row) => { const k = normK(row); const i = S.kontakte.findIndex((x) => x.id === k.id); if (i >= 0) S.kontakte[i] = k; else S.kontakte.push(k); return k; };
  async function refreshVerlauf(kid) {
    const rows = await db(sb.from('verlauf').select('*').eq('kontakt_id', kid), 'Der Verlauf konnte nicht geladen werden.');
    if (rows) S.verlauf = S.verlauf.filter((v) => v.kontakt_id !== kid).concat(rows.map(normV));
  }
  // Nur follow_up_erledigt und entwurf_kopiert schreibt die App selbst
  async function log(kid, ereignis, von, nach) {
    const row = await db(sb.from('verlauf').insert({ kontakt_id: kid, ereignis, von: von || null, nach: nach || null }).select().single());
    if (row) S.verlauf.push(normV(row));
  }
  // Kontakt ändern; bei neuem Status schreibt die Datenbank Verlauf und status_seit
  async function updateK(k, patch) {
    if (patch.status && patch.status !== 'kunde') patch.smartship = false;
    // Partner geworden: „Offen für das Business-Thema“ ist erledigt (Tanja 22.11.2026)
    if (patch.status === 'partner') patch.business_offen = false;
    const row = await db(sb.from('kontakte').update(patch).eq('id', k.id).select().single());
    if (!row) return null;
    const before = k.status;
    const nk = putK(row);
    if (nk.status !== before) await refreshVerlauf(nk.id);
    return nk;
  }
  const fuPatch = (date, art, notiz) => ({ follow_up_am: date || null, follow_up_art: date ? (art || 'nachfassen') : null, follow_up_notiz: date ? (String(notiz || '').trim() || null) : null });
  async function addKontakt(fields) {
    const row = await db(sb.from('kontakte').insert(fields).select().single(), 'Der Kontakt konnte nicht gespeichert werden.');
    if (!row) return null;
    const k = putK(row);
    await refreshVerlauf(k.id);
    return k;
  }
  async function addNote(k, text) {
    const row = await db(sb.from('notizen').insert({ kontakt_id: k.id, art: 'text', text: text.slice(0, 2000) }).select().single(), 'Die Notiz konnte nicht gespeichert werden.');
    if (row) S.notizen.push(normN(row));
    return row;
  }

  // ---------- Fachlogik ----------
  const isDue = (k) => k.follow_up_am && k.follow_up_am <= today();
  const angesprochenDieseWoche = () => {
    const ws = weekStart();
    return new Set(S.verlauf.filter((v) => v.ereignis === 'status' && v.nach === 'angesprochen' && v.am.slice(0, 10) >= ws).map((v) => v.kontakt_id)).size;
  };
  const neuDieseWoche = () => S.kontakte.filter((k) => k.erstellt_am.slice(0, 10) >= weekStart()).length;

  function fuText(k) {
    const n = k.name;
    switch (k.follow_up_art) {
      case 'erstkontakt': return `${n} kontaktieren`;
      case 'einladung_test': return `${n} zum Test einladen`;
      case 'gespraech_auswertung': return `${n}: Gespräch zur Auswertung vereinbaren`;
      case 'einladung_ausprobieren': return `${n} zum Ausprobieren einladen`;
      case 'danke_pflege': return `${n}: Danke & Kundenpflege`;
      case 'erklaervideo': return `${n} das Erklärvideo schicken`;
      case 'feedback_bitte': return `${n} um Feedback zum Video bitten`;
      case 'feedback_danke': return `${n}: nach dem Feedback fragen, Danke & Empfehlung`;
      case 'sonstiges': return `${n}: ${k.follow_up_notiz || 'melden'}`;
      default: return `${n} nachfassen`;
    }
  }
  // Vorschlagslogik: 1. fällige Follow-ups (älteste zuerst) → 2. Kontakte im Status Neu → 3. neue Kunden ohne Danke
  function suggestPrios() {
    const used = new Set();
    const out = [];
    const add = (k, text) => { if (out.length < 3 && !used.has(k.id)) { used.add(k.id); out.push({ text: text.slice(0, 120), kontakt_id: k.id }); } };
    S.kontakte.filter(isDue).sort((a, b) => a.follow_up_am.localeCompare(b.follow_up_am)).forEach((k) => add(k, fuText(k)));
    S.kontakte.filter((k) => k.status === 'neu').sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am)).forEach((k) => add(k, `${k.name} kontaktieren`));
    S.kontakte.filter((k) => k.status === 'kunde' && daysBetween(k.status_seit, today()) <= 14
      && !S.verlauf.some((v) => v.kontakt_id === k.id && v.ereignis === 'entwurf_kopiert' && v.nach === 'danke_pflege' && v.am >= k.status_seit))
      .forEach((k) => add(k, `${k.name}: Danke für die Bestellung`));
    return out;
  }
  // Heutige Prioritäten; gibt es noch keine, werden die Vorschläge einmal pro Tag gespeichert
  let prioPending = null;
  function todaysPrios() {
    const T0 = today();
    let list = S.prioritaeten.filter((p) => p.datum === T0);
    if (!list.length) {
      if (prioPending && prioPending.datum === T0) return prioPending.list;
      const sug = suggestPrios();
      if (!sug.length) return [];
      list = sug.map((p, i) => ({ id: 'tmp' + i, datum: T0, position: i + 1, text: p.text, kontakt_id: p.kontakt_id, quelle: 'vorschlag', erledigt_am: null }));
      prioPending = { datum: T0, list };
      (async () => {
        const rows = list.map(({ datum, position, text, kontakt_id, quelle }) => ({ datum, position, text, kontakt_id, quelle }));
        // ignoreDuplicates: wurde in einem anderen Fenster schon gespeichert, bleibt jenes
        await sb.from('prioritaeten').upsert(rows, { onConflict: 'owner_id,datum,position', ignoreDuplicates: true });
        const fresh = await db(sb.from('prioritaeten').select('*').eq('datum', T0), 'Deine Prioritäten konnten nicht gespeichert werden.');
        prioPending = null;
        if (fresh) S.prioritaeten = S.prioritaeten.filter((p) => p.datum !== T0).concat(fresh.map(normP));
        if (T.route().name === 'heute') render();
      })();
    }
    return list.slice().sort((a, b) => a.position - b.position);
  }

  function dueLabel(k) {
    if (!k.follow_up_am) return '';
    const diff = daysBetween(today(), k.follow_up_am);
    if (diff < 0) return `<span class="due over">⏰ überfällig (${-diff} T.)</span>`;
    if (diff === 0) return '<span class="due today">⏰ heute</span>';
    if (diff === 1) return '<span class="due">⏰ morgen</span>';
    return `<span class="due">⏰ ${fmtDate(k.follow_up_am)}</span>`;
  }
  const seitText = (k) => { const d = daysBetween(k.status_seit, today()); return d === 0 ? 'seit heute' : d === 1 ? 'seit gestern' : `seit ${d} Tagen`; };
  const herkunftName = (key) => (C.HERKUNFT.find(([k]) => k === key) || [, ''])[1];
  const kanalName = (key) => (C.KANAL.find(([k]) => k === key) || [, ''])[1];

  // ---------- Dashboard ----------
  function viewHeute() {
    const p = profil();
    const prios = todaysPrios();
    const done = prios.filter((x) => x.erledigt_am).length;
    const aktiv = S.kontakte.filter((k) => k.status !== 'gerade_nicht').length;
    const due = S.kontakte.filter(isDue);
    const over = due.filter((k) => k.follow_up_am < today()).length;
    const goal = Math.max(1, Number(p.kontakte_pro_woche) || 5);
    const got = angesprochenDieseWoche();
    const rest = Math.max(0, goal - got);
    const daysLeft = 7 - ((new Date().getDay() + 6) % 7);
    const offen = [];
    if (!p.vorname) offen.push('Vorname');
    if (!p.superpatch_link) offen.push('Mein Superpatch-Link');
    return `
      <div class="greet">
        <h1>${esc(T.greeting())}${p.vorname ? ', ' + esc(p.vorname) : ''}!</h1>
        <p class="lead">Dein Business-Fokus für heute</p>
      </div>
      ${T.notice()}
      ${(T.heuteKarten || []).map((f) => f()).join('')}
      ${offen.length ? `<div class="card fu-box">
        <h2>Dein Profil</h2>
        <p>Es fehlt noch: ${offen.map(esc).join(', ')}. Den Superpatch-Link setzt die App in deine Nachrichten ein.</p>
        <div class="actions"><a class="btn small" href="#/profil">Profil ergänzen</a></div>
      </div>` : ''}
      <div class="tiles">
        <a class="tile" href="#/kontakte">
          <div class="t-label">👥 Kontakte</div>
          <div class="t-num">${aktiv}</div>
          <div class="t-sub">aktiv · ${neuDieseWoche()} neu diese Woche</div>
        </a>
        <a class="tile" href="#/kontakte?f=faellig">
          <div class="t-label">⏰ Follow-ups</div>
          <div class="t-num">${due.length}</div>
          <div class="t-sub ${over ? 'alert' : ''}">${due.length ? (over ? `fällig · davon ${over} überfällig` : 'heute fällig') : 'nichts fällig'}</div>
        </a>
      </div>

      <section class="card">
        <div class="card-head"><h2>Deine ${prios.length === 1 ? 'Priorität' : prios.length ? prios.length + ' Prioritäten' : 'Prioritäten'}</h2><span class="counter">${done} von ${prios.length} erledigt</span></div>
        ${prios.length ? `<ul class="prio">${prios.map((x) => `
          <li class="${x.erledigt_am ? 'done' : ''}">
            <input type="checkbox" data-act="prio-toggle" data-id="${esc(x.id)}" ${x.erledigt_am ? 'checked' : ''} ${String(x.id).startsWith('tmp') ? 'disabled' : ''} aria-label="${esc(x.text)} erledigt">
            <span class="p-text">${esc(x.text)}</span>
            ${x.kontakt_id && kontakt(x.kontakt_id) ? `<a class="go" href="#/kontakt/${esc(x.kontakt_id)}" aria-label="Zu ${esc(kontakt(x.kontakt_id).name)}">›</a>` : ''}
          </li>`).join('')}</ul>` : '<p class="muted">Heute ist nichts fällig. Trag dir eine eigene Priorität ein.</p>'}
        ${prios.length && done === prios.length ? '<p class="praise">Alles erledigt. Schön, dass du dranbleibst.</p>' : ''}
        <div class="actions end"><button class="btn ghost small" data-act="prio-edit">✎ anpassen</button></div>
      </section>

      <section class="card">
        <div class="card-head"><h2>Wochenziel</h2><span class="counter">${got} von ${goal}</span></div>
        <div class="muted">Neue Kontakte angesprochen (Mo–So)</div>
        <div class="goal-track" role="progressbar" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${got}"><div class="goal-fill ${got >= goal ? 'full' : ''}" style="width:${Math.min(100, (got / goal) * 100)}%"></div></div>
        <p class="small" style="margin:0">${got >= goal ? 'Wochenziel erreicht. Stark!' : `Noch ${rest} in ${daysLeft === 1 ? 'diesem letzten Tag' : `den nächsten ${daysLeft} Tagen`}. Du schaffst das.`}
          ${S.kontakte.some((k) => k.status === 'neu') ? ' <a href="#/kontakte?f=neu" class="small">Neue Kontakte ansehen ›</a>' : ''}</p>
      </section>

      <section class="card record-card">
        <h2>🎙 Gespräch dokumentieren</h2>
        <p class="muted">Halt kurz fest, was besprochen wurde.</p>
        <a class="rec-btn" href="#/sprachnotiz">🎙 Gespräch notieren</a>
        <p class="small muted" style="margin:10px 0 0">Sprechen statt tippen: mit dem Mikrofon deiner Tastatur.</p>
      </section>

      ${T.state.steckbrief ? '' : `<section class="card">
        <h2>✍️ Deine Wortstil-Probe</h2>
        <p class="muted">Drei kurze Schreibproben, dann klingen deine Nachrichtenentwürfe nach dir.</p>
        <div class="actions"><a class="btn secondary small" href="#/kompass">Zur Wortstil-Probe</a></div>
      </section>`}

      <div class="card sand">
        <h2>Academy</h2>
        <p>Videos, Spickzettel und Startklar-Checkliste.</p>
        <div class="actions">${T.state.profil?.academy_seit
          ? `<a class="btn secondary small" href="${esc(T.C.academyUrl)}" target="_blank" rel="noopener">Zur Academy</a>`
          : '<a class="btn secondary small" href="#/profil">Academy freischalten</a>'}</div>
      </div>`;
  }

  // ---------- Kontaktliste ----------
  let listSearch = '';
  function viewKontakte(r) {
    const f = r.params.f || 'alle';
    const counts = Object.fromEntries(C.STATUS.map((s) => [s.key, S.kontakte.filter((k) => k.status === s.key).length]));
    const nDue = S.kontakte.filter(isDue).length;
    const nBiz = S.kontakte.filter((k) => k.business_offen).length;
    const chips = [['alle', 'Alle'], ['faellig', `Fällig ${nDue}`]].concat(nBiz ? [['business', `💼 Business ${nBiz}`]] : [], C.STATUS.filter((s) => counts[s.key]).map((s) => [s.key, `${s.icon} ${s.name} ${counts[s.key]}`]));
    return `
      <div class="card-head"><h1>Kontakte</h1><span class="head-btns"><a class="btn secondary small" href="#/import">📲 Vom Handy</a><a class="btn small" href="#/neu">＋ Neu</a></span></div>
      <input type="search" class="search" id="search" placeholder="🔍 Suchen …" value="${esc(listSearch)}" aria-label="Kontakte suchen">
      <div class="chips" role="tablist">${chips.map(([k, l]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="filter" data-f="${k}" role="tab" aria-selected="${f === k}">${esc(l)}</button>`).join('')}</div>
      <div id="list">${listHtml(f)}</div>`;
  }
  function listHtml(f) {
    const q = listSearch.trim().toLowerCase();
    let list = S.kontakte.slice();
    if (f === 'faellig') list = list.filter(isDue);
    else if (f === 'business') list = list.filter((k) => k.business_offen);
    else if (f !== 'alle') list = list.filter((k) => k.status === f);
    if (q) list = list.filter((k) => k.name.toLowerCase().includes(q));
    list.sort((a, b) => {
      const da = isDue(a) ? 0 : 1, dbb = isDue(b) ? 0 : 1;
      if (da !== dbb) return da - dbb;
      if (!da) return a.follow_up_am.localeCompare(b.follow_up_am);
      return b.geaendert_am.localeCompare(a.geaendert_am);
    });
    if (!S.kontakte.length) return '<div class="card empty">Trag deinen ersten Kontakt ein. Nur Menschen, die du persönlich kennst.<div class="actions" style="justify-content:center"><a class="btn" href="#/neu">＋ Kontakt eintragen</a><a class="btn secondary" href="#/import">📲 Vom Handy übernehmen</a></div><p class="small" style="margin:10px 0 0">Dir fällt gerade niemand ein? <a href="#/wer">Wer fällt dir ein? ›</a></p></div>';
    if (!list.length) return '<div class="card empty">Hier ist gerade niemand.</div>';
    return `<ul class="clist">${list.map((k) => {
      const s = statusOf(k.status);
      return `<li><a href="#/kontakt/${esc(k.id)}">
        <div class="c-top"><span class="c-name">${esc(k.name)}${k.business_offen ? ' <span class="c-biz" title="Offen für das Business-Thema">💼 Business</span>' : ''}</span>${dueLabel(k)}</div>
        <div class="c-sub">${s.icon} ${s.name}${k.status === 'kunde' && k.smartship ? ' · SmartShip' : ''} · ${seitText(k)}${k.herkunft ? ' · ' + esc(herkunftName(k.herkunft)) : ''}</div>
      </a></li>`;
    }).join('')}</ul>`;
  }
  function afterKontakte() {
    const s = document.getElementById('search');
    s.addEventListener('input', () => { listSearch = s.value; document.getElementById('list').innerHTML = listHtml(T.route().params.f || 'alle'); });
  }

  // ---------- Kontaktdetail ----------
  function viewKontakt(r) {
    const k = kontakt(r.id);
    if (!k) return '<p>Diesen Kontakt gibt es nicht mehr.</p><a class="btn" href="#/kontakte">Zur Kontaktliste</a>';
    if (r.sub === 'bearbeiten') return viewForm(r, k);
    const s = statusOf(k.status);
    const t = k.typ_geschaetzt && C.TYPES[k.typ_geschaetzt];
    const timeline = S.notizen.filter((n) => n.kontakt_id === k.id).map((n) => ({ am: n.erstellt_am, html: `${n.art === 'sprache' ? '🎙' : '✎'} <span class="note">„${esc(n.text)}“</span>` }))
      .concat(S.verlauf.filter((v) => v.kontakt_id === k.id).map((v) => ({ am: v.am, html: verlaufText(v) })))
      .sort((a, b) => b.am.localeCompare(a.am));
    const saved = S.entwuerfe.filter((e) => e.kontakt_id === k.id).sort((a, b) => b.erstellt_am.localeCompare(a.erstellt_am));
    return `
      <a class="back" href="#/kontakte">← Kontakte</a>
      <div class="detail-head">
        <div>
          <h1>${esc(k.name)}</h1>
          <button class="pill" data-act="status" aria-label="Status ändern">${s.icon} ${s.name}${k.status === 'kunde' && k.smartship ? ' · SmartShip' : ''} · ${seitText(k)} ▾</button>
          <p class="muted" style="margin-top:8px">${[esc(herkunftName(k.herkunft)), esc(kanalName(k.kanal)), k.telefon ? '📱 ' + esc(k.telefon) : ''].filter(Boolean).join(' · ')}</p>
          ${k.warum ? `<p style="margin-top:6px"><span class="muted small">Warum ich an diesen Kontakt denke:</span><br>${esc(k.warum)}</p>` : ''}
          ${k.business_offen ? '<p style="margin-top:6px"><span class="c-biz">💼 Offen für das Business-Thema</span></p>' : ''}
        </div>
        <a class="btn secondary small" href="#/kontakt/${esc(k.id)}/bearbeiten" style="white-space:nowrap">✎ Bearbeiten</a>
      </div>

      <section class="card fu-box ${k.follow_up_am ? '' : 'none'}">
        ${k.follow_up_am ? `
          <div><b>⏰ Follow-up: ${daysBetween(today(), k.follow_up_am) === 0 ? 'heute' : fmtDate(k.follow_up_am)}</b> · ${esc((artOf(k.follow_up_art) || { name: 'Sonstiges' }).name)} ${dueLabel(k) && k.follow_up_am < today() ? dueLabel(k) : ''}</div>
          ${k.follow_up_notiz ? `<div class="muted">„${esc(k.follow_up_notiz)}“</div>` : ''}
          <div class="actions"><button class="btn olive small" data-act="fu-done">✓ Erledigt</button><button class="btn secondary small" data-act="fu-edit">Verschieben</button></div>`
        : `<div class="muted">Kein Follow-up eingetragen.</div><div class="actions"><button class="btn secondary small" data-act="fu-edit">＋ Follow-up eintragen</button></div>`}
      </section>

      ${['angesprochen', 'gerade_nicht'].includes(k.status) ? `<section class="card sand antwort-box">
        <p style="margin:0 0 6px"><b>Hat ${esc(firstName(k.name))} geantwortet?</b></p>
        <div class="actions" style="margin-top:0"><button class="btn secondary small" data-act="antwort-test">„Test“ → Link schicken</button><button class="btn secondary small" data-act="antwort-mehr">„Erzähl mir mehr“ → Erklärvideo</button></div>
      </section>` : ''}
      <div class="btn-grid" style="margin-bottom:16px">
        <a class="btn wide" href="#/entwurf/${esc(k.id)}">✉ Nachricht vorschlagen</a>
        <a class="btn secondary" href="#/sprachnotiz?k=${esc(k.id)}">🎙 Gespräch notieren</a>
        <button class="btn secondary" data-act="note">✎ Notiz</button>
        <button class="btn secondary" data-act="video-teilen">🎬 Video teilen</button>
      </div>

      <section class="card">
        <div class="card-head"><div><b>Typ (geschätzt):</b> ${t ? `${t.icon} ${t.name}` : '<span class="muted">weiß ich noch nicht</span>'}</div><button class="linklike small" data-act="guess">${t ? 'ändern' : 'Hilf mir schätzen'} ›</button></div>
        ${t ? `<div class="small muted">So erreichst du den Kontakt: ${esc(t.weg)}</div>` : ''}
        <div class="lock">🔒 Deine persönliche Einschätzung, nur für dich. Sie hilft dir, den richtigen Ton zu treffen, und ist kein Urteil über den Menschen.</div>
      </section>

      ${saved.length ? `<section class="card"><h2>Gemerkte Entwürfe</h2>${saved.map((e) => `
        <div class="small muted">${esc(artOf(e.art).name)} · ${fmtShort(e.erstellt_am)}</div>
        <div class="saved-draft">${esc(e.text)}</div>
        <div class="actions" style="margin-top:0"><button class="btn ghost small" data-act="copy-saved" data-id="${esc(e.id)}">📋 Kopieren</button><button class="btn ghost small" data-act="del-saved" data-id="${esc(e.id)}">Entfernen</button></div>`).join('')}</section>` : ''}

      <section class="card">
        <h2>Verlauf</h2>
        ${timeline.length ? `<ul class="timeline">${timeline.map((e) => `<li><span class="when">${fmtShort(e.am)}</span><span>${e.html}</span></li>`).join('')}</ul>` : '<p class="muted">Noch nichts.</p>'}
      </section>`;
  }
  function verlaufText(v) {
    switch (v.ereignis) {
      case 'angelegt': return 'angelegt';
      case 'status': return `Status → ${statusOf(v.nach).icon} ${statusOf(v.nach).name}`;
      case 'follow_up_erledigt': return `✓ Follow-up erledigt${v.nach ? ' (' + esc((artOf(v.nach) || { name: v.nach }).name) + ')' : ''}`;
      case 'entwurf_kopiert': return `✉ ${esc((artOf(v.nach) || { name: 'Entwurf' }).name)}-Entwurf ${v.von === 'whatsapp' ? 'in WhatsApp geöffnet' : 'kopiert'}`;
      default: return esc(v.ereignis);
    }
  }

  // ---------- Anfangshinweis (einmal pro Partner, entschieden 21.10.2026) ----------
  // Statt eines Einverständnis-Häkchens bei jedem Kontakt bestätigt der Partner einmal die Regeln.
  // Gespeichert wird nur der Zeitpunkt (profil.crm_hinweis_am).
  const hinweisOffen = () => !profil().crm_hinweis_am;
  const hinweisHtml = (checked, attr) => `<div class="card sand" style="margin:14px 0 4px">
      <p style="margin-top:0"><b>Bevor du deinen ersten Kontakt einträgst</b></p>
      <p class="small">Deine Kontakte und Notizen liegen auf einem Server in Frankfurt. Nur du kannst sie lesen, auch deine Sponsorin nicht. Trotzdem gilt: Angaben zur Gesundheit gehören nicht hierher.</p>
      <label class="check" style="margin-bottom:0"><input type="checkbox" ${attr} ${checked ? 'checked' : ''}><span class="small">Verstanden. Ich trage nur Menschen ein, die ich persönlich kenne, und notiere nur, was ich für unser Gespräch brauche. Keine Gesundheitsangaben (z. B. Beschwerden, für die jemand Patches ausprobiert), nichts über Dritte. Möchte jemand nicht notiert sein, lösche ich den Kontakt.</span></label>
    </div>`;
  async function hinweisBestaetigen() {
    const row = await db(sb.from('profil').update({ crm_hinweis_am: new Date().toISOString() }).eq('id', T.state.session.user.id).select().single());
    if (row) T.state.profil = row;
    return !!row;
  }

  // ---------- Kontakt anlegen / bearbeiten ----------
  let F = null; // Formular-Zwischenstand (bleibt erhalten, während die Schätzhilfe offen ist)
  function viewForm(r, k) {
    const editing = !!k;
    if (!F || F._for !== (k ? k.id : 'neu')) {
      F = k ? Object.assign({}, k, { _for: k.id }) : { _for: 'neu', name: '', herkunft: '', kanal: 'whatsapp', telefon: '', typ_geschaetzt: null, business_offen: false, hinweis: false, smartship: false };
    }
    const opt = (list, val) => list.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('');
    return `
      <a class="back" href="${editing ? '#/kontakt/' + esc(k.id) : '#/kontakte'}">← ${editing ? esc(k.name) : 'Kontakte'}</a>
      <h1>${editing ? 'Kontakt bearbeiten' : 'Neuer Kontakt'}</h1>
      ${editing ? '' : '<p class="small" style="margin-top:-4px">Schon im Handy gespeichert? <a href="#/import">Vom Handy übernehmen ›</a><br>Dir fällt gerade niemand ein? <a href="#/wer">Wer fällt dir ein? ›</a></p>'}
      <form id="kform" class="card" novalidate>
        <label class="field" for="f-name">Name *</label>
        <input type="text" id="f-name" name="name" maxlength="80" value="${esc(F.name)}" placeholder="so, wie du den Kontakt nennst, z. B. „Irene vom Yoga“" required>
        <div class="row2">
          <div><label class="field" for="f-herkunft">Woher kennt ihr euch? <span class="opt">(optional)</span></label>
            <select id="f-herkunft" name="herkunft"><option value="">–</option>${opt(C.HERKUNFT, F.herkunft)}</select></div>
          <div><label class="field" for="f-kanal">Kanal <span class="opt">(optional)</span></label>
            <select id="f-kanal" name="kanal"><option value="">–</option>${opt(C.KANAL, F.kanal)}</select></div>
        </div>
        <label class="field" for="f-warum">Warum denke ich an diesen Kontakt? <span class="opt">(optional)</span></label>
        <input type="text" id="f-warum" name="warum" maxlength="300" value="${esc(F.warum || '')}" placeholder="z. B. „war immer neugierig auf Neues“" aria-describedby="f-warum-hint">
        <p id="f-warum-hint" class="small muted" style="margin:4px 0 0">Ein Satz genügt. Keine Gesundheitsangaben.</p>
        <label class="field" for="f-tel">Telefon <span class="opt">(optional, nur für „In WhatsApp öffnen“)</span></label>
        <input type="tel" id="f-tel" name="telefon" maxlength="30" value="${esc(F.telefon)}" placeholder="+41 …">
        <label class="field" for="f-typ">Typ (geschätzt) <span class="opt">(optional)</span></label>
        <select id="f-typ" name="typ_geschaetzt"><option value="">weiß ich noch nicht</option>${C.TYPE_ORDER.map((t) => `<option value="${t}" ${F.typ_geschaetzt === t ? 'selected' : ''}>${C.TYPES[t].icon} ${C.TYPES[t].name}</option>`).join('')}</select>
        <p style="margin:6px 0 0"><button type="button" class="linklike small" data-act="guess-form">Hilf mir schätzen ›</button></p>
        <div class="lock">🔒 Deine persönliche Einschätzung, nur für dich. Sie hilft dir, den richtigen Ton zu treffen, und ist kein Urteil über den Menschen.</div>
        ${editing && F.status === 'kunde' ? `<label class="check"><input type="checkbox" name="smartship" ${F.smartship ? 'checked' : ''}><span>SmartShip (Vorzugskunde)</span></label>` : ''}
        <label class="check"><input type="checkbox" name="business_offen" ${F.business_offen ? 'checked' : ''}><span>Offen für das Business-Thema<br><span class="muted small">Nur dann bietet der Entwurf es an, und auch dann nur, wenn du es dort auswählst.</span></span></label>
        ${!editing && hinweisOffen() ? hinweisHtml(F.hinweis, 'name="hinweis"')
          : '<p class="small muted">Nur, was du für dein Gespräch brauchst: keine Gesundheitsangaben, nichts über Dritte. Löschen kannst du den Kontakt jederzeit, dann ist alles dazu weg.</p>'}
        <p id="f-err" class="notice warm" hidden></p>
        <div class="actions split">
          ${editing ? '<button type="button" class="btn danger small" data-act="delete">Kontakt löschen</button>' : '<span></span>'}
          <button class="btn" type="submit">Speichern</button>
        </div>
      </form>`;
  }
  function readForm() {
    const fm = document.getElementById('kform'); if (!fm) return;
    const d = new FormData(fm);
    ['name', 'herkunft', 'warum', 'kanal', 'telefon'].forEach((n) => { F[n] = String(d.get(n) || '').trim(); });
    F.typ_geschaetzt = d.get('typ_geschaetzt') || null;
    F.business_offen = d.get('business_offen') === 'on';
    F.smartship = d.get('smartship') === 'on';
    F.hinweis = d.get('hinweis') === 'on';
  }
  const TEL = /^\+?[0-9 ()/-]{4,30}$/;
  function afterForm(r) {
    const fm = document.getElementById('kform');
    if (!fm) return;
    fm.addEventListener('input', readForm);
    fm.addEventListener('change', readForm);
    fm.addEventListener('submit', async (e) => {
      e.preventDefault(); readForm();
      const err = document.getElementById('f-err');
      const fail = (m) => { err.textContent = m; err.hidden = false; };
      const editing = F._for !== 'neu';
      if (!F.name) return fail('Bitte gib einen Namen ein.');
      if (F.telefon && !TEL.test(F.telefon)) return fail('Die Telefonnummer darf nur Ziffern, Leerzeichen, + ( ) / - enthalten.');
      const confirm = !editing && hinweisOffen();
      if (confirm && !F.hinweis) return fail('Bitte bestätige einmal den Hinweis oben.');
      const btn = fm.querySelector('button[type=submit]'); btn.disabled = true;
      if (confirm && !await hinweisBestaetigen()) { btn.disabled = false; return; }
      const fields = { name: F.name, herkunft: F.herkunft || null, warum: (F.warum || '').slice(0, 300) || null, kanal: F.kanal || null, telefon: F.telefon || null, typ_geschaetzt: F.typ_geschaetzt, business_offen: F.business_offen };
      if (editing) {
        const k = kontakt(F._for);
        const nk = await updateK(k, Object.assign(fields, { smartship: k.status === 'kunde' ? F.smartship : false }));
        btn.disabled = false;
        if (!nk) return;
        F = null; toast('Gespeichert'); go('#/kontakt/' + nk.id);
      } else {
        const k = await addKontakt(fields);
        btn.disabled = false;
        if (!k) return;
        F = null; toast('Kontakt eingetragen'); go('#/kontakt/' + k.id);
      }
    });
    if (r.name === 'neu') document.getElementById('f-name').focus();
  }

  // ---------- Kontakte vom Handy übernehmen (Tanja, 09.11.2026) ----------
  // Nur, was die Person selbst auswählt; nur Name und Telefon; Vorschau mit Häkchen; Doppelte werden übersprungen.
  const KI = window.KONTAKT_IMPORT;
  const IMP_MAX = 300;
  let IMP = null; // { liste: [{ name, telefon, telVerworfen, doppelt, an }], ohneName, mehr, hinweis }
  const impGewaehlt = () => (IMP && IMP.liste ? IMP.liste.filter((x) => x.an && !x.doppelt).length : 0);
  const impKnopf = () => { const n = impGewaehlt(); return n === 1 ? '1 Kontakt übernehmen' : `${n} Kontakte übernehmen`; };
  function viewImport() {
    if (!IMP) IMP = { liste: null, ohneName: 0, mehr: 0, hinweis: false };
    if (!IMP.liste) {
      const picker = KI.pickerDa();
      return `
      <a class="back" href="#/kontakte">← Kontakte</a>
      <h1>Kontakte vom Handy</h1>
      <p>Hol dir Menschen, die schon in deinem Handy sind, mit ein paar Tipps in deine Liste. Du wählst selbst aus, wen. Die App übernimmt nur Name und Telefonnummer.</p>
      ${picker ? `<div class="card">
        <h2>Aus deinen Handy-Kontakten</h2>
        <p class="small muted">Dein Handy öffnet deine Kontakte. Tipp die an, die du übernehmen möchtest. Die App sieht nur diese.</p>
        <div class="actions"><button class="btn" data-act="imp-picker">📱 Aus Handy-Kontakten wählen</button></div>
      </div>` : ''}
      <div class="card${picker ? ' sand' : ''}">
        <h2>Kontakt-Datei laden</h2>
        <p class="small"><b>So geht’s auf dem iPhone:</b> App <b>Kontakte</b> › Kontakt antippen › <b>„Kontakt teilen“</b> › <b>„In Dateien sichern“</b>. Dann hier „Kontakt-Datei laden“ antippen und die Datei wählen.</p>
        <p class="small muted">Auch eine Datei mit mehreren Kontakten klappt (.vcf).</p>
        <div class="actions"><label class="btn${picker ? ' secondary' : ''} file-btn">📄 Kontakt-Datei laden<input type="file" id="imp-vcf" accept=".vcf,.vcard,text/vcard,text/x-vcard,text/directory"></label></div>
      </div>
      <div class="card sand">
        <h2>Mehrere aus einer Tabelle</h2>
        <p class="small">Eine Tabelle (CSV) mit den Spalten <b>Name</b> und <b>Telefon</b>. Die Datei aus „Kontakte herunterladen“ (Profil) passt auch.</p>
        <div class="actions"><label class="btn secondary small file-btn">📊 Tabelle laden<input type="file" id="imp-csv" accept=".csv,text/csv,text/comma-separated-values"></label></div>
      </div>
      <p class="small muted">🔒 Adressen, Geburtstage, Fotos und alles andere bleiben auf deinem Handy.</p>`;
    }
    const L = IMP.liste;
    const nDoppelt = L.filter((x) => x.doppelt).length;
    const infos = [];
    if (nDoppelt) infos.push(nDoppelt === 1 ? '1 Kontakt ist schon da (gleicher Name oder gleiche Nummer) und wird übersprungen.' : `${nDoppelt} Kontakte sind schon da (gleicher Name oder gleiche Nummer) und werden übersprungen.`);
    if (IMP.ohneName) infos.push(IMP.ohneName === 1 ? '1 Eintrag ohne Namen bleibt draußen.' : `${IMP.ohneName} Einträge ohne Namen bleiben draußen.`);
    if (IMP.mehr) infos.push(`Auf einmal gehen bis zu ${IMP_MAX}. Die übrigen ${IMP.mehr} lädst du danach einfach nochmal.`);
    if (L.some((x) => x.telVerworfen && !x.doppelt)) infos.push('Bei „ohne Nummer“ war die Nummer nicht lesbar. Du kannst sie später im Kontakt eintragen.');
    return `
      <button class="back" data-act="imp-reset">← Andere auswählen</button>
      <h1>Diese Kontakte übernehmen?</h1>
      <p class="small muted">Hak ab, wen du gerade nicht möchtest. Alle starten mit dem Status „Neu“.</p>
      ${infos.length ? `<p class="notice">${infos.map(esc).join('<br>')}</p>` : ''}
      <div class="actions" style="margin:0 0 8px"><button class="btn ghost small" data-act="imp-alle" data-on="1">Alle</button><button class="btn ghost small" data-act="imp-alle" data-on="">Keine</button></div>
      <ul class="clist imp-list">${L.map((x, i) => `<li><label class="imp-row${x.doppelt ? ' off' : ''}">
        <input type="checkbox" data-act="imp-toggle" data-i="${i}" ${x.an && !x.doppelt ? 'checked' : ''} ${x.doppelt ? 'disabled' : ''}>
        <span><span class="c-name">${esc(x.name)}</span><span class="c-sub">${x.telefon ? esc(x.telefon) : 'ohne Nummer'}${x.doppelt ? ' · schon da' : ''}</span></span>
      </label></li>`).join('')}</ul>
      ${hinweisOffen() ? hinweisHtml(IMP.hinweis, 'data-act="imp-hinweis"') : '<p class="small muted">Nur Menschen, die du persönlich kennst. Löschen kannst du jeden Kontakt jederzeit.</p>'}
      <div class="actions split"><button class="btn ghost" data-act="imp-reset">Abbrechen</button><button class="btn" data-act="imp-save" id="imp-save" ${impGewaehlt() ? '' : 'disabled'}>${impKnopf()}</button></div>`;
  }
  function impVorschau(list) {
    const v = KI.vorschau(list, S.kontakte);
    if (!v.liste.length) { toast('Da habe ich keine Kontakte mit Namen gefunden.'); return; }
    IMP = Object.assign(IMP || {}, { liste: v.liste.slice(0, IMP_MAX), ohneName: v.ohneName, mehr: Math.max(0, v.liste.length - IMP_MAX) });
    render(); window.scrollTo(0, 0);
  }
  async function impDatei(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('Die Datei ist zu groß. Nimm weniger Kontakte auf einmal.'); return; }
    let text;
    try {
      const buf = await file.arrayBuffer();
      text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf); // ältere Excel-Tabellen
    } catch (_) { toast('Die Datei ließ sich nicht öffnen.'); return; }
    if (/BEGIN:VCARD/i.test(text)) { impVorschau(KI.parseVcf(text)); return; }
    const r = KI.parseCsv(text);
    if (r.fehler === 'kopf') { toast('In der Tabelle fehlt eine Spalte „Name“.'); return; }
    if (!r.kontakte.length) { toast('In der Datei habe ich keine Kontakte gefunden.'); return; }
    impVorschau(r.kontakte);
  }
  function afterImport() {
    ['imp-vcf', 'imp-csv'].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) inp.addEventListener('change', () => { const f = inp.files[0]; inp.value = ''; impDatei(f); });
    });
  }
  async function impSpeichern() {
    // Vor dem Speichern nochmal gegen die aktuelle Liste abgleichen
    const v = KI.vorschau(IMP.liste.filter((x) => x.an && !x.doppelt), S.kontakte);
    const rows = v.liste.filter((x) => !x.doppelt).map((x) => ({ name: x.name, telefon: x.telefon || null, kanal: x.telefon ? 'whatsapp' : null }));
    if (!rows.length) { toast('Wähl mindestens einen Kontakt aus.'); return; }
    if (hinweisOffen()) {
      if (!IMP.hinweis) { toast('Bitte bestätige einmal den Hinweis unten.'); return; }
      if (!await hinweisBestaetigen()) return;
    }
    let n = 0;
    for (let i = 0; i < rows.length; i += 50) {
      const part = await db(sb.from('kontakte').insert(rows.slice(i, i + 50)).select(), 'Die Kontakte konnten nicht gespeichert werden. Bitte versuch es nochmal.');
      if (!part) break;
      part.forEach(putK); n += part.length;
      const ver = await db(sb.from('verlauf').select('*').in('kontakt_id', part.map((x) => x.id)), 'Der Verlauf konnte nicht geladen werden.');
      if (ver) S.verlauf = S.verlauf.concat(ver.map(normV));
    }
    if (!n) return;
    IMP = null;
    toast(n === 1 ? '1 Kontakt übernommen' : `${n} Kontakte übernommen`);
    go('#/kontakte?f=neu');
  }


  // ---------- D3: Gedächtnisstütze „Wer fällt dir ein?“ (Tanja 22.11.2026, Webinar Küffner) ----------
  // Nur, was die Person selbst eintippt. Nichts aus dem Netz, nichts aus Social Media.
  let WER_HINWEIS = false;
  const WER_ZIEL = 10;
  const werZaehler = () => `${Math.min(S.kontakte.length, WER_ZIEL)} von ${WER_ZIEL} eingetragen`;
  function viewWer() {
    return `
      <a class="back" href="#/kontakte">← Kontakte</a>
      <h1>Wer fällt dir ein?</h1>
      <p>Hier geht es um Menschen, die du kennst und magst. Zum Eintragen reicht ein Vorname, alles andere ergänzt du später.</p>
      <p class="small"><b id="wer-count">${werZaehler()}</b></p>
      ${C.WER.map((b) => `<div class="card wer-box">
        <h2>${b.icon} ${esc(b.name)}</h2>
        <ul class="wer-fragen">${b.fragen.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <form class="wer-form" data-feld="${b.key}" novalidate>
          <label class="sr-only" for="wer-${b.key}">Vorname (${esc(b.name)})</label>
          <input type="text" id="wer-${b.key}" maxlength="80" placeholder="Vorname" autocomplete="off">
          <button class="btn small" type="submit">Eintragen</button>
        </form>
        <ul class="wer-neu" id="wer-neu-${b.key}"></ul>
      </div>`).join('')}
      ${hinweisOffen() ? hinweisHtml(WER_HINWEIS, 'id="wer-hinweis"') : '<p class="small muted">Nur Menschen, die du persönlich kennst. Löschen kannst du jeden Kontakt jederzeit.</p>'}
      <div class="actions"><a class="btn secondary" href="#/kontakte?f=neu">Zu deinen Kontakten</a></div>`;
  }
  function afterWer() {
    const h = document.getElementById('wer-hinweis');
    if (h) h.addEventListener('change', () => { WER_HINWEIS = h.checked; });
    document.querySelectorAll('form.wer-form').forEach((form) => form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const b = C.WER.find((x) => x.key === form.dataset.feld);
      const inp = form.querySelector('input');
      const btn = form.querySelector('button');
      const name = inp.value.trim();
      if (!b || !name || working) return;
      if (S.kontakte.some((k) => k.name.trim().toLowerCase() === name.toLowerCase())) { toast(`${name} ist schon in deiner Liste.`); return; }
      if (hinweisOffen()) {
        if (!WER_HINWEIS) { toast('Bitte bestätige einmal den Hinweis unten.'); return; }
        working = true; btn.disabled = true;
        const ok = await hinweisBestaetigen();
        working = false; btn.disabled = false;
        if (!ok) return;
      }
      working = true; btn.disabled = true;
      try {
        const k = await addKontakt({ name, herkunft: b.herkunft });
        if (!k) return;
        inp.value = '';
        const li = document.createElement('li');
        li.textContent = `✓ ${k.name}`;
        document.getElementById(`wer-neu-${b.key}`).appendChild(li);
        document.getElementById('wer-count').textContent = werZaehler();
        const hBox = document.getElementById('wer-hinweis');
        if (hBox) hBox.closest('.card').outerHTML = '<p class="small muted">Nur Menschen, die du persönlich kennst. Löschen kannst du jeden Kontakt jederzeit.</p>';
        toast(`${k.name} eingetragen`);
      } finally { working = false; btn.disabled = false; inp.focus(); }
    }));
  }

  // ---------- Gespräch dokumentieren ----------
  // Entschieden 20.10.2026 (Variante A): Diktieren über das Mikrofon der Handy-Tastatur.
  // Die App nimmt selbst nichts auf und verarbeitet keine Audiodaten.
  let REC = null; // { text, kontakt_id, neuName, hinweis, status, fu }
  const fuLabel = (d) => d === 1 ? '1 Tag' : d >= 90 ? '3 Monaten' : `${d} Tagen`;
  function viewSprachnotiz(r) {
    if (!REC || REC._hash !== location.hash) {
      REC = { _hash: location.hash, text: '', kontakt_id: r.params.k || '', neuName: '', hinweis: false, status: '', fu: 'auto', danke: '', vorschlag: null, nbLoading: false, nbError: '' };
    }
    const fixed = r.params.k && kontakt(r.params.k);
    const back = fixed ? `#/kontakt/${esc(fixed.id)}` : '#/heute';
    const k = REC.kontakt_id && kontakt(REC.kontakt_id);
    const curStatus = k ? k.status : 'neu';
    const selStatus = REC.status || curStatus;
    const fuDays = statusOf(selStatus).fu;
    return `<a class="back" href="${back}">← ${fixed ? esc(fixed.name) : 'Heute'}</a>
      <h1>Gespräch dokumentieren</h1>
      ${fixed ? `<p class="lead">mit ${esc(fixed.name)}</p>` : ''}
      <section class="card">
        <div class="dictate">
          <span class="mic" aria-hidden="true">🎙</span>
          <span><b>Lieber sprechen als tippen?</b><br>Tipp ins Textfeld und dann aufs <b>Mikrofon deiner Tastatur</b>. Erzähl einfach, dein Handy schreibt mit.</span>
        </div>
        <label class="field" for="r-text">Was wurde besprochen?</label>
        <textarea id="r-text" data-rec="text" maxlength="2000" placeholder="z. B. Hat vom Urlaub erzählt, will den Test nächste Woche machen …">${esc(REC.text)}</textarea>
        <p class="small muted" style="margin-top:6px">Bitte keine Gesundheitsangaben. Lies den Text kurz durch, Diktate verhören sich manchmal.</p>
        ${fixed ? '' : `
          <label class="field" for="r-k">Zu welchem Kontakt?</label>
          <select id="r-k" data-rec="kontakt_id"><option value="">– bitte wählen –</option><option value="__neu" ${REC.kontakt_id === '__neu' ? 'selected' : ''}>＋ neuer Kontakt</option>
            ${S.kontakte.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => `<option value="${esc(x.id)}" ${REC.kontakt_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          ${REC.kontakt_id === '__neu' ? `<label class="field" for="r-new">Name des neuen Kontakts</label><input type="text" id="r-new" data-rec="neuName" value="${esc(REC.neuName)}" maxlength="80">
            ${hinweisOffen() ? hinweisHtml(REC.hinweis, 'data-rec="hinweis"') : ''}` : ''}`}
        ${nachbereitungHtml(k, curStatus)}
        <div class="row2">
          <div><label class="field" for="r-status">Status ändern?</label>
            <select id="r-status" data-rec="status">${C.STATUS.map((s) => `<option value="${s.key}" ${selStatus === s.key ? 'selected' : ''}>${s.icon} ${s.name}${s.key === curStatus ? ' (bleibt)' : ''}</option>`).join('')}</select></div>
          <div><label class="field" for="r-fu">Follow-up?</label>
            <select id="r-fu" data-rec="fu">
              <option value="auto" ${REC.fu === 'auto' ? 'selected' : ''}>${fuDays && selStatus !== curStatus ? `in ${fuLabel(fuDays)} (Vorschlag)` : 'unverändert'}</option>
              ${[1, 3, 7, 14].map((d) => `<option value="${d}" ${REC.fu === String(d) ? 'selected' : ''}>in ${fuLabel(d)}</option>`).join('')}
              <option value="none" ${REC.fu === 'none' ? 'selected' : ''}>kein Follow-up</option></select></div>
        </div>
        <p id="r-err" class="notice warm" hidden></p>
        <div class="actions end"><button class="btn" data-act="rec-save">Speichern</button></div>
      </section>`;
  }
  // Abgleich KI Networker, Vorschlag 2 (Tanja 21.11.2026): aus der Notiz eine Danke-Nachricht + Vorschlag für Status und Follow-up.
  // Die Person bestätigt alles selbst: Vorschlag steht unten in den Feldern, die Nachricht verschickt sie selbst.
  function nachbereitungHtml(k, curStatus) {
    if (!aiReady()) return '<p class="small muted">Tipp: Mit eingeschalteten KI-Entwürfen macht die App dir hier aus deiner Notiz eine Danke-Nachricht und schlägt Status und Follow-up vor.</p>';
    const name = k ? firstName(k.name) : (REC.neuName.trim() ? firstName(REC.neuName.trim()) : 'deinen Kontakt');
    const v = REC.vorschlag;
    const waNum = ((k && k.telefon) || '').replace(/[^\d]/g, '');
    const vText = v ? [v.status !== curStatus ? `Status „${esc(statusOf(v.status).name)}“` : 'Status bleibt', v.tage == null ? '' : v.tage ? `Follow-up in ${fuLabel(v.tage)}` : 'kein Follow-up'].filter(Boolean).join(', ') : '';
    return `<div class="card sand" style="margin-top:12px">
        <div class="card-head"><div>✨ <b>Danke-Nachricht an ${esc(name)}</b></div>
          <button class="btn secondary small" data-act="rec-danke" ${REC.nbLoading ? 'disabled' : ''}>${REC.danke ? '↻ Neu schreiben' : 'Aus der Notiz schreiben'}</button></div>
        ${REC.nbLoading ? '<div class="thinking"><span class="dot"></span>Die KI schreibt deine Danke-Nachricht …</div>' : ''}
        ${REC.nbError ? `<p class="notice warm small">${esc(REC.nbError)}</p>` : ''}
        ${REC.danke && !REC.nbLoading ? `
          <textarea id="r-danke" data-rec="danke" class="draft-area" maxlength="2000" style="margin-top:8px">${esc(REC.danke)}</textarea>
          ${v ? `<p class="small" style="margin:6px 0 0"><b>Vorschlag:</b> ${vText}.${v.grund ? ` ${esc(v.grund)}` : ''} <span class="muted">Steht schon unten in den Feldern, du kannst es ändern.</span></p>` : ''}
          <div class="actions"><button class="btn small" data-act="rec-danke-copy">📋 Kopieren</button>
            <a class="btn olive small" id="r-danke-wa" href="https://wa.me/${waNum}?text=${encodeURIComponent(REC.danke)}" target="_blank" rel="noopener">WhatsApp</a></div>
          <p class="small muted" style="margin-bottom:0">Lies sie kurz durch und verschick sie selbst. Danach unten speichern.</p>`
        : `<p class="small muted" style="margin-bottom:0">Die KI liest deine Notiz (ohne Namen), schreibt in deinem Ton eine kurze Danke-Nachricht und schlägt Status und Follow-up vor.</p>`}
      </div>`;
  }
  async function writeDanke() {
    if (!REC || REC.nbLoading) return;
    if (!REC.text.trim()) { toast('Schreib zuerst kurz auf, was besprochen wurde.'); return; }
    const k = REC.kontakt_id && REC.kontakt_id !== '__neu' ? kontakt(REC.kontakt_id) : null;
    const name = k ? k.name : REC.neuName.trim();
    if (!k && !(REC.kontakt_id === '__neu' && name)) { toast('Wähl zuerst den Kontakt aus.'); return; }
    const cur = k ? k.status : 'neu';
    const rec = REC;
    rec.nbLoading = true; rec.nbError = ''; render();
    let out = null, error = '';
    try {
      out = await T.callWortstil({
        action: 'crm_entwurf', art: 'gespraech_danke', nachbereitung: true, status: cur,
        gespraech: maskName(name, rec.text).slice(0, 2000), typ: (k && k.typ_geschaetzt) || null,
        profile: T.state.steckbrief || null, notes: k ? notesForAi(k) : [], warum: k ? warumForAi(k) : undefined, verlauf: k ? verlaufForAi(k) : undefined,
        muster: (T.state.muster || []).slice(0, MUSTER_MAX).map((m) => m.text),
      });
      if (!out || !out.text) error = 'upstream_error';
    } catch (e) { error = (e && e.code) || 'upstream_error'; }
    if (REC !== rec) return; // Seite inzwischen verlassen
    rec.nbLoading = false;
    if (error) {
      rec.nbError = (AI_ERRORS[error] || 'Das hat leider nicht geklappt. Versuch es bitte nochmal.') + ` (Fehlercode: ${error})`;
    } else {
      rec.danke = fillPlaceholders({ name }, out.text, 'gespraech_danke');
      const v = out.vorschlag || null;
      rec.vorschlag = v;
      if (v) {
        rec.status = v.status && v.status !== cur ? v.status : '';
        rec.fu = v.tage == null ? 'auto' : v.tage === 0 ? 'none' : String(v.tage);
      }
    }
    if (T.route().name === 'sprachnotiz') render();
  }
  function afterSprachnotiz() {
    const ta = document.getElementById('r-text');
    if (ta && !REC._focused) { REC._focused = true; ta.focus(); }
    const dk = document.getElementById('r-danke');
    if (dk) dk.addEventListener('input', () => { const wa = document.getElementById('r-danke-wa'); if (wa) wa.href = wa.href.split('?')[0] + '?text=' + encodeURIComponent(dk.value); });
    document.querySelectorAll('[data-rec]').forEach((el) => {
      const key = el.dataset.rec;
      const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        REC[key] = el.type === 'checkbox' ? el.checked : el.value;
        if (el.tagName !== 'SELECT' || key === 'fu') return;
        if (key === 'kontakt_id') REC.status = '';
        if (key === 'status') REC.fu = 'auto';
        render();
      });
    });
  }
  async function saveRec(btn) {
    const err = document.getElementById('r-err');
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!REC.text.trim()) return fail('Der Text ist noch leer.');
    let k;
    if (REC.kontakt_id === '__neu') {
      if (!REC.neuName.trim()) return fail('Bitte gib einen Namen für den neuen Kontakt ein.');
      if (hinweisOffen() && !REC.hinweis) return fail('Bitte bestätige einmal den Hinweis zu neuen Kontakten.');
    } else if (!kontakt(REC.kontakt_id)) return fail('Bitte wähl einen Kontakt aus.');
    btn.disabled = true;
    if (REC.kontakt_id === '__neu' && hinweisOffen() && !await hinweisBestaetigen()) { btn.disabled = false; return; }
    if (REC.kontakt_id === '__neu') {
      k = await addKontakt({ name: REC.neuName.trim(), kanal: 'whatsapp' });
      if (!k) { btn.disabled = false; return; }
      REC.kontakt_id = k.id;
    } else k = kontakt(REC.kontakt_id);
    if (!await addNote(k, REC.text.trim())) { btn.disabled = false; return; }
    const before = k.status;
    const patch = {};
    if (REC.status && REC.status !== k.status) patch.status = REC.status;
    const st = statusOf(patch.status || k.status);
    const days = REC.fu === 'auto' ? (patch.status && patch.status !== before ? st.fu : null) : REC.fu === 'none' ? 0 : Number(REC.fu);
    if (days) Object.assign(patch, fuPatch(addDays(today(), days), st.art));
    else if (REC.fu === 'none') Object.assign(patch, fuPatch(null));
    if (Object.keys(patch).length && !await updateK(k, patch)) { btn.disabled = false; return; }
    REC = null; toast('Gespräch gespeichert'); go('#/kontakt/' + k.id);
  }

  // ---------- Nachrichtenentwurf ----------
  // Mit eingeschalteter KI schreibt die Server-Funktion „wortstil“ (Aktion crm_entwurf), sonst ein fester Beispielentwurf.
  // An die KI gehen nur: Steckbrief, Art, Typ (geschätzt), die letzten 3 Notizen (Vorname ersetzt durch [Name]), Business ja/nein.
  const aiReady = () => !!profil().einwilligung_ki_am;
  const AI_ERRORS = {
    not_signed_in: 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.',
    rate_limited: 'Gerade sind es zu viele Anfragen. Versuch es in ein paar Minuten nochmal.',
    daily_limit: 'Für heute sind deine KI-Entwürfe aufgebraucht (50 pro Tag). Morgen geht es weiter. Bis dahin kannst du den Entwurf selbst anpassen.',
    refused: 'Die KI konnte dazu nichts schreiben. Versuch es nochmal oder schreib selbst.',
    network: 'Keine Verbindung zum Server. Prüf deine Internetverbindung.',
    server_config: 'Die KI ist gerade nicht richtig eingerichtet. Gib Tanja bitte kurz Bescheid.',
  };
  let DR = null; // { _for, art, business, text, source: 'ki'|'beispiel', loading, error, cache, token }
  const fillVideo = (text) => (DR && DR.video ? String(text).replace(/\[Video-Link\]/g, DR.video.url) : text);
  // Test-Einladung: direkter Link zum Signalscore-Test (aus dem Superpatch-Link erzeugt), sonst die Superpatch-Seite (Shop)
  const linkFor = (art) => (art === 'einladung_test' ? T.testLink(profil().superpatch_link) : profil().superpatch_link) || '[dein Link]';
  const testLinkOr = () => T.testLink(profil().superpatch_link) || '[dein Test-Link]';
  function fillPlaceholders(k, text, art) {
    return fillVideo(String(text || '').replace(/\[Name\]/g, firstName(k.name)).replace(/\[Test-Link\]/g, testLinkOr()).replace(/\[(?:Link|dein Link)\]/g, linkFor(art)));
  }
  // 7er-Pakete (Tanja 21.11.2026): Häkchen „Favorite Four“ gilt nur bei Arten mit siebener: true
  const isSiebener = (art) => !!(artOf(art) && artOf(art).siebener);
  const favOn = (art) => !!(DR && DR.favorite && isSiebener(art));
  function buildDraft(k, art, business, empfehlung) {
    const vd = DR && DR.video && C.VIDEO_DRAFTS[DR.video.key]; // eigener Text je Video (z. B. Signal-Score)
    const tpl = (vd && vd[art]) || (C.DRAFTS[art] || {})[k.typ_geschaetzt || 'neutral'] || C.DRAFTS[art].neutral;
    let text = tpl.replace(/\{name\}/g, firstName(k.name)).replace(/\{testlink\}/g, testLinkOr()).replace(/\{link\}/g, linkFor(art));
    if (business && art !== 'business_einladung') text += '\n\n' + C.BUSINESS_LINE;
    if (empfehlung && art === 'nachfassen') text += '\n\n' + C.EMPFEHLUNG_LINE;
    if (favOn(art)) text += '\n\n' + C.FAVORITE_LINE; // 7er-Pakete: Favorite Four (Tanja 21.11.2026)
    return fillVideo(text);
  }

  // ---------- Videos teilen (Tanja 09.11.2026) ----------
  // Feste Liste in crm-data.js (VIDEOS). Eigene Links liegen nur auf diesem Gerät (localStorage), nicht in der Datenbank.
  const OWN_KEY = 'tw-eigene-videos';
  function ownVideos() {
    try { const a = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return Array.isArray(a) ? a.filter((v) => v && v.url && v.titel) : []; } catch (_) { return []; }
  }
  function saveOwnVideos(list) {
    try { localStorage.setItem(OWN_KEY, JSON.stringify(list.slice(0, 10))); return true; } catch (_) { toast('Speichern hat auf diesem Gerät nicht geklappt.'); return false; }
  }
  const allVideos = () => C.VIDEOS.concat(ownVideos().map((v, i) => ({ key: 'eigen' + i, titel: v.titel, url: v.url, fuer: 'dein eigener Link', eigen: i })));
  const videoOf = (key) => allVideos().find((v) => v.key === key);
  // Link plus (bei Videos mit test: true) eigener Link zum Signalscore-Test
  const videoMsg = (v) => (v.test && T.testLink(profil().superpatch_link) ? v.url + '\n\n' + C.VIDEO_TEST_TEXT.replace(/\{link\}/g, T.testLink(profil().superpatch_link)) : v.url);
  const validUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:'; } catch (_) { return false; } };
  // mode: 'kontakt' (Link kopieren/teilen) oder 'entwurf' (in den Entwurf einsetzen)
  function videoDialog(k, mode) {
    M = { type: 'video', k, mode };
    renderVideoDialog();
  }
  function renderVideoDialog() {
    const { k, mode } = M;
    const share = !!navigator.share;
    const waNum = (k.telefon || '').replace(/[^\d]/g, '');
    const row = (v) => {
      const on = !!v.url;
      // Vorher ansehen (Tanja 11.12.2026): eigene MP4 spielen im Fenster, fremde Links öffnen einen neuen Tab
      const ansehen = !on ? '' : /\.mp4(\?|#|$)/i.test(v.url)
        ? `<button class="btn ghost small" data-act="video-play" data-key="${esc(v.key)}" aria-expanded="false">▶ Ansehen</button>`
        : `<a class="btn ghost small" href="${esc(v.url)}" target="_blank" rel="noopener">▶ Ansehen</a>`;
      const btns = !on ? '<span class="small muted">kommt bald</span>'
        : mode === 'entwurf' ? `<button class="btn small" data-act="video-use" data-key="${esc(v.key)}">In den Entwurf</button>`
        : `<button class="btn small" data-act="video-copy" data-key="${esc(v.key)}">📋 Link kopieren</button>
           ${share ? `<button class="btn secondary small" data-act="video-share" data-key="${esc(v.key)}">Teilen</button>` : ''}
           <a class="btn olive small" href="https://wa.me/${waNum}?text=${encodeURIComponent(videoMsg(v))}" target="_blank" rel="noopener">WhatsApp</a>`;
      return `<div class="video-item${on ? '' : ' off'}">
        <div><b>${esc(v.titel)}</b>${v.dauer ? ` <span class="small muted">· ${esc(v.dauer)}</span>` : ''}</div>
        ${v.worum ? `<div class="small">${esc(v.worum)}</div>` : ''}
        <div class="small muted">Passt ${esc(v.fuer)}</div>
        <div class="video-play"></div>
        <div class="actions" style="margin-top:6px">${ansehen}${btns}${v.eigen != null ? ` <button class="btn ghost small" data-act="video-own-del" data-i="${v.eigen}" aria-label="Eigenen Link entfernen">✕</button>` : ''}</div>
      </div>`;
    };
    openModal(`
      <h2>${mode === 'entwurf' ? 'Welches Video passt?' : `Video für ${esc(firstName(k.name))}`}</h2>
      <p class="small muted">Wähl das Video, das zu ${esc(firstName(k.name))} passt. Du verschickst es selbst.</p>
      <div class="video-list">${allVideos().map(row).join('')}</div>
      <details style="margin-top:10px"><summary class="small"><b>＋ Eigenen Video-Link ergänzen</b></summary>
        <p class="small muted">Nur auf diesem Gerät gespeichert. Bitte nur Videos, die du teilen darfst und die die festen Regeln einhalten (keine Heil- oder Einkommensversprechen).</p>
        <input type="text" id="m-vt" maxlength="60" placeholder="Titel, z. B. Mein Story-Video">
        <input type="url" id="m-vu" maxlength="300" placeholder="https://…" style="margin-top:6px">
        <div class="actions"><button class="btn secondary small" data-act="video-own-add">Hinzufügen</button></div>
      </details>
      <div class="actions end"><button class="btn ghost" data-act="modal-close">Schließen</button></div>`);
  }
  function notesForAi(k) {
    const words = [firstName(k.name)].filter((w) => w.length >= 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const hide = words.length ? new RegExp(`(^|[^\\p{L}])(${words.join('|')})(?![\\p{L}])`, 'giu') : null;
    // Letzte 5 Notizen, neueste zuerst, mit Alter („vor 3 Tagen“), damit die KI Frisches von Altem unterscheidet
    const alter = (n) => { const d = daysBetween(n.erstellt_am, today()); return d <= 0 ? 'heute' : d === 1 ? 'gestern' : d < 14 ? `vor ${d} Tagen` : d < 60 ? `vor ${Math.round(d / 7)} Wochen` : `vor ${Math.round(d / 30)} Monaten`; };
    return S.notizen.filter((n) => n.kontakt_id === k.id).sort((a, b) => b.erstellt_am.localeCompare(a.erstellt_am)).slice(0, 5)
      .map((n) => `(${alter(n)}) ${(hide ? n.text.replace(hide, '$1[Name]') : n.text).slice(0, 540)}`);
  }
  // „Warum denke ich an diesen Kontakt?“: Vor- und Nachname → [Name], wie bei den Notizen
  const warumForAi = (k) => maskName(k.name, k.warum || '').slice(0, 300) || undefined;
  // Stand: aktueller Status, Tage seit dem Wechsel, vorheriger Status (nur feste Werte, keine Freitexte)
  function verlaufForAi(k) {
    const last = S.verlauf.filter((v) => v.kontakt_id === k.id && v.ereignis === 'status').sort((a, b) => b.am.localeCompare(a.am))[0];
    return { status: k.status, tage: Math.max(0, daysBetween(k.status_seit, today())), davor: (last && last.von) || undefined };
  }
  // Vor- und Nachname des Kontakts → [Name] (für Text, den die Person für die KI eingibt: Frage des Kontakts, Gesprächsnotiz)
  function maskName(name, text) {
    const words = String(name || '').split(/\s+/).filter((w) => w.length >= 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) return String(text || '');
    return String(text || '').replace(new RegExp(`(^|[^\\p{L}])(${words.join('|')})(?![\\p{L}])`, 'giu'), '$1[Name]');
  }
  // Musternachrichten (max. 3, die Datenbank löscht das älteste): Vorname des Kontakts → [Name], eigener Link → [Link]
  const MUSTER_MAX = 3;
  function musterText(k, text) {
    let t = String(text || '').trim();
    const link = profil().superpatch_link;
    const test = T.testLink(link);
    if (test) t = t.split(test).join('[Link]');
    if (link) t = t.split(link).join('[Link]');
    const fn = k && firstName(k.name);
    if (fn && fn !== '[Name]' && fn.length >= 2) {
      t = t.replace(new RegExp(`(^|[^\\p{L}])(${fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}])`, 'giu'), '$1[Name]');
    }
    return t.slice(0, 600);
  }
  async function saveMuster(k, text) {
    const t = musterText(k, text);
    if (!t) return false;
    if ((T.state.muster || []).some((m) => m.text === t)) { toast('Diese Nachricht ist schon ein Muster.'); return false; }
    const row = await db(sb.from('wortstil_muster').insert({ text: t }).select('id, text, erstellt_am').single());
    if (!row) return false;
    T.state.muster = [row, ...(T.state.muster || [])].slice(0, MUSTER_MAX);
    return true;
  }
  // opts: { fresh: true } ignoriert den Zwischenspeicher, { feedback } für „Was soll anders sein?“
  async function generate(k, opts) {
    const o = opts || {};
    const mitFrage = !!artOf(DR.art).frage;
    const key = `${DR.art}|${DR.business ? 1 : 0}|${DR.empfehlung && DR.art === 'nachfassen' ? 1 : 0}|${(DR.video && DR.video.key) || ''}|${mitFrage ? DR.frage.trim() : ''}|${favOn(DR.art) ? 1 : 0}`;
    DR.error = ''; DR.kiText = '';
    if (!o.fresh && !o.feedback && DR.cache[key]) { Object.assign(DR, DR.cache[key]); DR.text = fillVideo(DR.text); render(); return; }
    if (!aiReady()) {
      DR.text = buildDraft(k, DR.art, DR.business, DR.empfehlung); DR.source = 'beispiel'; DR.loading = false; DR.varianten = null;
      DR.cache[key] = { text: DR.text, source: DR.source, varianten: null };
      render(); return;
    }
    const token = ++DR.token;
    const previous = DR.text;
    DR.loading = true; render();
    let text = '', error = '', varianten = null;
    try {
      const out = await T.callWortstil({
        action: 'crm_entwurf', art: DR.art, typ: k.typ_geschaetzt || null,
        profile: T.state.steckbrief || null, notes: notesForAi(k), warum: warumForAi(k), verlauf: verlaufForAi(k), business: !!DR.business, empfehlung: !!DR.empfehlung && DR.art === 'nachfassen', favorite: favOn(DR.art),
        muster: (T.state.muster || []).slice(0, MUSTER_MAX).map((m) => m.text),
        video: (DR.video && DR.video.key) || undefined, // nur der Schlüssel, den Text dazu hat der Server
        previous: o.feedback ? previous : undefined, feedback: o.feedback || undefined,
        frage: mitFrage ? maskName(k.name, DR.frage.trim()).slice(0, 600) : undefined,
        varianten: true, // Abgleich KI Networker, Vorschlag 3: zwei Fassungen in einem Aufruf (zählt einmal fürs Tageslimit)
      });
      if (!out.text) error = 'upstream_error'; else { text = out.text; varianten = Array.isArray(out.varianten) && out.varianten.length > 1 ? out.varianten : null; }
    } catch (e) { error = (e && e.code) || 'upstream_error'; }
    if (!DR || DR.token !== token) return; // Kontakt oder Art wurde inzwischen gewechselt
    DR.loading = false;
    if (error) {
      DR.error = (AI_ERRORS[error] || 'Das hat leider nicht geklappt. Versuch es bitte nochmal.') + ` (Fehlercode: ${error})`;
      // Bei einem neuen Versuch bleibt der bisherige Text stehen, sonst gibt es den Beispielentwurf.
      if (!previous) { DR.text = buildDraft(k, DR.art, DR.business, DR.empfehlung); DR.source = 'beispiel'; DR.varianten = null; }
    } else {
      const fill = (t) => {
        let x = fillPlaceholders(k, t, DR.art);
        if (DR.video && !x.includes(DR.video.url)) x = x.trim() + ' ' + DR.video.url;
        return x;
      };
      DR.varianten = varianten ? varianten.map((v) => { const t = fill(v.text); return { key: v.key, text: t, ki: t }; }) : null;
      DR.vIdx = 0;
      DR.text = DR.varianten ? DR.varianten[0].text : fill(text);
      DR.source = 'ki'; DR.kiText = DR.text;
      DR.cache[key] = { text: DR.text, source: DR.source, kiText: DR.kiText, varianten: DR.varianten, vIdx: 0 };
    }
    if (T.route().name === 'entwurf') render();
  }
  // Einladungsweg in 3 Schritten (Tanja 15.11.2026, A1): Schritt zum Status, darunter nur die passenden Arten
  const schrittOf = (status) => C.SCHRITTE.find((x) => x.status.includes(status)) || C.SCHRITTE[0];
  // Video zur Art vorauswählen. Beim Wechsel der Art (artWechsel) folgt das Video der neuen Art, außer es wurde von Hand gewählt (Tanja 15.11.2026:
  // bei „Erklärvideo schicken“ kam noch das Video vom Erstkontakt).
  function setDefaultVideo(artWechsel) {
    if (!DR) return;
    if (artWechsel && !DR.videoHand) DR.video = null;
    const dv = !DR.video && artOf(DR.art) && artOf(DR.art).defaultVideo;
    const v = dv && videoOf(dv);
    if (v && v.url) DR.video = { key: v.key, titel: v.titel, url: v.url };
  }
  function schrittHtml(k, off) {
    const cur = schrittOf(k.status);
    const visible = (a) => !a.business || k.business_offen || DR.art === a.key;
    const keys = cur.arts.slice();
    if (!keys.includes(DR.art)) keys.push(DR.art); // über „alle Nachrichten“ gewählt
    const chip = (a) => `<button class="chip ${DR.art === a.key ? 'on' : ''}" data-act="art" data-art="${a.key}" role="tab" aria-selected="${DR.art === a.key}" ${off}>${a.short}</button>`;
    const main = keys.map(artOf).filter((a) => a && visible(a));
    const rest = C.ARTS.filter((a) => visible(a) && !keys.includes(a.key));
    return `<div class="schritt-weg" aria-label="Einladungsweg">${C.SCHRITTE.map((x) => `<span class="schritt ${x.nr === cur.nr ? 'on' : x.nr < cur.nr ? 'done' : ''}"><span class="num">${x.nr}</span>${esc(x.name)}</span>`).join('')}</div>
      <p class="small muted" style="margin:0 0 4px">Dein nächster Schritt mit ${esc(firstName(k.name))}: <b>${esc(cur.name)}</b></p>
      <div class="art-chips" role="tablist">${main.map(chip).join('')}</div>
      ${rest.length ? (DR.alle ? `<div class="art-chips art-chips-rest" role="tablist">${rest.map(chip).join('')}</div><button class="linklike small" data-act="alle-arts" ${off}>▴ weniger zeigen</button>`
        : `<button class="linklike small" data-act="alle-arts" ${off}>▸ alle Nachrichten zeigen</button>`) : ''}`;
  }
  function viewEntwurf(r) {
    const k = kontakt(r.id);
    if (!k) return '<p>Diesen Kontakt gibt es nicht mehr.</p>';
    if (!DR || DR._for !== k.id) {
      DR = { _for: k.id, art: r.params.art || statusOf(k.status).art, business: false, text: '', source: '', loading: false, error: '', cache: {}, token: 0, started: false, alle: false, frage: '', varianten: null, vIdx: 0 };
    }
    setDefaultVideo();
    const p = profil();
    const t = k.typ_geschaetzt && C.TYPES[k.typ_geschaetzt];
    const hasSb = !!T.state.steckbrief;
    const needsLink = /einladung_test|einladung_ausprobieren|woche_ausprobieren|neuer_patch/.test(DR.art) && !p.superpatch_link;
    const isBiz = DR.art === 'business_einladung';
    const withVideo = !!artOf(DR.art).video; // Art lebt vom Video (Business-Einladung, Feedback-Bitte)
    // Empfehlungsfrage nie in der ersten Nachricht (Tanja 09.11.2026), nur beim Nachfassen; bei Feedback steckt sie in feedback_danke
    const noEmpf = DR.art !== 'nachfassen';
    const waNum = (k.telefon || '').replace(/[^\d]/g, '');
    const off = DR.loading ? 'disabled' : '';
    const hint = DR.source === 'ki'
      ? `Von der KI aus deinem Wortstil, dem Typ und deinen Notizen.${DR.varianten && DR.varianten.length > 1 ? ' Oben wählst du zwischen zwei Fassungen.' : ''} Bitte lies ihn durch und pass ihn an, bevor du ihn verschickst. Klingt das nach dir?`
      : 'Beispielentwurf ohne KI.';
    return `
      <a class="back" href="#/kontakt/${esc(k.id)}">← ${esc(k.name)}</a>
      <h1>Nachricht an ${esc(firstName(k.name))}</h1>
      ${DR.started ? '' : '<p style="margin-bottom:6px"><b>Welche Nachricht möchtest du schreiben?</b> <span class="small muted">Vorausgewählt ist der Vorschlag zum Status.</span></p>'}
      ${schrittHtml(k, off)}
      <p class="type-line">${t ? `Typ: ${t.icon} ${t.name} (geschätzt) bestimmt den Aufbau` : 'Typ: weiß ich noch nicht, darum ein neutraler Aufbau'} · Stimme: ${hasSb && aiReady() ? 'deine' : 'neutral'}</p>
      ${hasSb ? '' : '<p class="notice warm">Mach zuerst die <a href="#/kompass">Wortstil-Probe</a> (ca. 10 Min.), dann klingen die Entwürfe nach dir.</p>'}
      ${needsLink ? '<p class="notice warm">Trag im <a href="#/profil">Profil</a> „Mein Superpatch-Link“ ein, dann steht er direkt im Entwurf.</p>' : ''}
      ${aiReady() ? '' : `<div class="card sand">
        <p style="margin-top:0"><b>Entwürfe von der KI in deinem Ton?</b></p>
        <p class="small">Dafür gehen dein Steckbrief, deine Musternachrichten, die Art der Nachricht, der geschätzte Typ und deine letzten 3 Notizen zu diesem Kontakt (ohne Namen) an Claude (Anthropic). Gespeichert wird dort nichts. Du kannst das im Profil jederzeit wieder ausschalten.</p>
        <div class="actions" style="margin-top:6px"><button class="btn small" data-act="ki-on" ${off}>KI-Entwürfe einschalten</button></div></div>`}
      ${noEmpf ? '' : `<label class="check"><input type="checkbox" data-act="empfehlung" ${DR.empfehlung ? 'checked' : ''} ${off}><span>Zusätzlich nach Menschen im Umfeld von ${esc(firstName(k.name))} fragen <span class="muted small">(vielleicht fällt ${esc(firstName(k.name))} jemand ein, für den es gerade passt)</span></span></label>`}
      ${isSiebener(DR.art) ? `<details class="card sand siebener-info"><summary><b>📦 7er-Pack kurz erklärt</b> <span class="small muted">(nur für dich)</span></summary>
        <ul class="small">${C.SIEBENER_INFO.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>
        <label class="check"><input type="checkbox" data-act="favorite" ${DR.favorite ? 'checked' : ''} ${off}><span>Auswahl anbieten: Favorite Four <span class="muted small">(vier 7er-Packs gemischt, 89 € statt 104 €)</span></span></label>` : ''}
      ${k.business_offen && !isBiz ? `<label class="check"><input type="checkbox" data-act="business" ${DR.business ? 'checked' : ''} ${off}><span>Business-Thema erwähnen <span class="muted small">(nur weil du es beim Kontakt freigeschaltet hast)</span></span></label>` : ''}
      ${withVideo ? `<div class="card sand video-pick">
        <div class="card-head"><div>🎬 <b>Video:</b> ${DR.video ? esc(DR.video.titel) : '<span class="muted">noch keins gewählt</span>'}</div>
        <button class="btn secondary small" data-act="video-pick" ${off}>${DR.video ? 'ändern' : 'Video wählen'}</button></div>
        <div class="small muted">Es ersetzt [Video-Link] im Entwurf. Die Entscheidung bleibt bei ${esc(firstName(k.name))}: ${isBiz ? 'kein Druck, keine Zahlen, keine Versprechen' : 'ehrliches Feedback, ein Nein ist völlig in Ordnung'}.</div></div>`
        : `<div class="actions"><button class="btn ghost small" data-act="video-pick" ${off}>🎬 ${DR.video ? 'Video ändern: ' + esc(DR.video.titel) : 'Video in den Entwurf einfügen'}</button></div>`}
      ${artOf(DR.art).frage ? `<label class="field" for="d-frage">Was hat ${esc(firstName(k.name))} gefragt oder geschrieben?</label>
        <textarea id="d-frage" maxlength="600" rows="3" placeholder="z. B. Ist das nicht so ein Schneeballsystem?" ${off}>${esc(DR.frage)}</textarea>
        <p class="small muted" style="margin-top:6px">Kurz in deinen Worten oder hineinkopiert. Bitte keine Gesundheitsangaben. Bedenken sind meist Fragen: Die Antwort zeigt Verständnis, geht auf den Kern ein und endet mit einer Frage.</p>` : ''}
      ${!DR.started ? `<div class="actions" style="margin-top:14px"><button class="btn wide" data-act="start">✍ ${aiReady() ? 'Entwurf schreiben' : 'Beispielentwurf zeigen'}: ${esc(artOf(DR.art).name || 'Nachricht')}</button></div>
      <p class="small muted" style="text-align:center;margin-top:8px">Erst wählen, dann schreibt ${aiReady() ? 'die KI' : 'die App'} den Entwurf.</p>${musterCard()}` : `
      <label class="field" for="d-text">Entwurf <span class="opt">(bearbeitbar)</span></label>
      ${!DR.loading && DR.varianten && DR.varianten.length > 1 ? `<div class="art-chips" role="tablist" aria-label="Fassung wählen">${DR.varianten.map((v, i) => `<button class="chip ${DR.vIdx === i ? 'on' : ''}" data-act="variante" data-i="${i}" role="tab" aria-selected="${DR.vIdx === i}">${VARIANTE_LABEL[v.key] || `Fassung ${i + 1}`}</button>`).join('')}</div>` : ''}
      ${DR.loading ? '<div class="draft-area thinking-box"><div class="thinking"><span class="dot"></span>Die KI schreibt deinen Entwurf …</div></div>'
        : `<textarea id="d-text" class="draft-area" maxlength="2000">${esc(DR.text)}</textarea>`}
      ${DR.error ? `<p class="notice warm">${esc(DR.error)}</p>` : ''}
      <p id="grund-tipp" class="notice warm small" ${!DR.loading && /\[Grund\]/.test(DR.text) ? '' : 'hidden'}>Ersetze [Grund] durch deinen echten Grund, warum du an ${esc(firstName(k.name))} denkst. Das macht die Nachricht persönlich.</p>
      <p class="small muted" style="margin-top:6px">${esc(hint)}</p>
      <div class="actions">
        <button class="btn secondary small" data-act="retry" ${off}>↻ Neuer Versuch</button>
        <button class="btn secondary small" data-act="feedback" ${off}>✎ Was soll anders sein?</button>
        <button class="btn secondary small" data-act="remember" ${off}>☆ Merken</button>
        <button class="btn secondary small" data-act="muster-add" ${off}>★ Als Muster merken</button>
      </div>
      <p id="muster-tipp" class="notice warm small" ${DR.kiText && DR.text.trim() !== DR.kiText.trim() ? '' : 'hidden'}>Du hast den Entwurf angepasst. Merk dir deine Version als Muster, dann klingt der nächste Entwurf mehr nach dir.</p>
      ${musterCard()}
      <div class="btn-grid" style="margin-top:16px">
        <button class="btn" data-act="copy" ${off}>📋 Kopieren</button>
        ${DR.loading ? '<button class="btn olive" disabled>WhatsApp</button>'
          : `<a class="btn olive" data-act="wa" href="https://wa.me/${waNum}?text=${encodeURIComponent(DR.text)}" target="_blank" rel="noopener">${waNum ? 'In WhatsApp öffnen' : 'WhatsApp (Chat wählen)'}</a>`}
      </div>
      <p class="small muted" style="text-align:center;margin-top:10px">Du verschickst die Nachricht selbst. Die App versendet nie.</p>`}`;
  }
  function musterCard() {
    const list = T.state.muster || [];
    return `<details class="card" style="margin-top:12px">
      <summary><b>Meine Musternachrichten (${list.length}/${MUSTER_MAX})</b></summary>
      <p class="small muted">Echte Nachrichten von dir, an denen die KI deinen Ton ablesen kann. Gespeichert werden höchstens ${MUSTER_MAX}; eine neue ersetzt die älteste. Namen von Kontakten werden durch [Name] ersetzt.</p>
      ${list.length ? `<ul class="muster-list">${list.map((m) => `<li><span class="note">„${esc(m.text)}“</span> <button class="btn ghost small" data-act="muster-del" data-id="${esc(m.id)}" aria-label="Muster löschen">✕</button></li>`).join('')}</ul>`
        : '<p class="small">Noch keine. Schreib eine Nachricht, wie du sie wirklich verschicken würdest, oder merk dir einen angepassten Entwurf.</p>'}
      <div class="actions"><button class="btn secondary small" data-act="muster-new">+ Eigene Nachricht eintragen</button></div>
    </details>`;
  }
  const VARIANTE_LABEL = { persoenlicher: 'Persönlicher', kuerzer: 'Kürzer' };
  function afterEntwurf(r) {
    const fr = document.getElementById('d-frage');
    if (fr) fr.addEventListener('input', () => { DR.frage = fr.value; });
    const ta = document.getElementById('d-text');
    if (!ta) return;
    ta.addEventListener('input', () => {
      DR.text = ta.value;
      if (DR.varianten && DR.varianten[DR.vIdx]) DR.varianten[DR.vIdx].text = ta.value; // eigene Änderung bleibt beim Hin- und Herwechseln
      const tipp = document.getElementById('muster-tipp');
      if (tipp) tipp.hidden = !(DR.kiText && DR.text.trim() !== DR.kiText.trim());
      const gt = document.getElementById('grund-tipp');
      if (gt) gt.hidden = !/\[Grund\]/.test(DR.text);
      const wa = document.querySelector('[data-act=wa]');
      if (wa) wa.href = wa.href.split('?')[0] + '?text=' + encodeURIComponent(DR.text);
    });
  }
  async function afterSent(k, how) {
    const art = DR.art;
    await log(k.id, 'entwurf_kopiert', how, art);
    const next = artOf(art).next;
    const target = next && statusIndex(next) > statusIndex(k.status) ? next : k.status;
    statusDialog(k, target, 'Nachricht verschickt?', `Wenn du sie abgeschickt hast: ${target !== k.status ? 'Status und Follow-up' : 'Follow-up'} eintragen?`, true);
    // Art mit eigenem nächsten Schritt (z. B. Feedback-Bitte → nach 3 Tagen Danke + Empfehlungsfrage)
    const fu = artOf(art).fu;
    if (fu && M) { M.fuOn = true; M.fuDate = addDays(today(), fu.tage); M.fuArt = fu.art; renderStatusDialog(); }
  }

  // ---------- Dialoge ----------
  let M = null;
  T.onModalClose.push(() => { M = null; });
  const openModal = T.openModal;
  const closeModal = () => T.closeModal();

  // Status ändern + Follow-up-Vorschlag (auch nach dem Kopieren eines Entwurfs)
  // freshFu = true: immer den Vorschlag zeigen (z. B. nach dem Verschicken), sonst ein bestehendes Follow-up übernehmen.
  function statusDialog(k, preselect, title, lead, freshFu) {
    M = { type: 'status', k, title, lead, freshFu, smartship: k.smartship };
    pickStatus(preselect || k.status);
    renderStatusDialog();
  }
  function pickStatus(key) {
    const k = M.k, st = statusOf(key);
    M.sel = key;
    if (!M.freshFu && key === k.status && k.follow_up_am) { M.fuOn = true; M.fuDate = k.follow_up_am; M.fuArt = k.follow_up_art; return; }
    M.fuOn = !!st.fu; M.fuDate = addDays(today(), st.fu || 7); M.fuArt = st.art;
  }
  function renderStatusDialog() {
    const { k } = M;
    openModal(`
      <h2>${esc(M.title || 'Status von ' + k.name)}</h2>
      ${M.lead ? `<p class="muted">${esc(M.lead)}</p>` : ''}
      <div class="options compact">${C.STATUS.map((s) => `<button class="option ${M.sel === s.key ? 'selected' : ''}" data-act="pick-status" data-key="${s.key}" title="${esc(s.text)}">${s.icon} <b>${s.name}</b>${s.key === k.status ? '<small>aktuell</small>' : ''}</button>`).join('')}</div>
      <p class="small muted" style="margin:8px 0 0">${esc(statusOf(M.sel).icon + ' ' + statusOf(M.sel).name)}: ${esc(statusOf(M.sel).text)}</p>
      ${M.sel === 'kunde' ? `<label class="check"><input type="checkbox" id="m-ss" ${M.smartship ? 'checked' : ''}><span>SmartShip (Vorzugskunde)</span></label>` : ''}
      <h3>Follow-up</h3>
      <label class="check"><input type="checkbox" id="m-fuon" ${M.fuOn ? 'checked' : ''}><span>Follow-up eintragen ${statusOf(M.sel).fu ? `<span class="muted small">(Vorschlag: in ${fuLabel(statusOf(M.sel).fu)})</span>` : ''}</span></label>
      <div class="row2" ${M.fuOn ? '' : 'hidden'} id="m-furow">
        <div><label class="field" for="m-fudate">Datum</label><input type="date" id="m-fudate" value="${M.fuDate}" min="${today()}"></div>
        <div><label class="field" for="m-fuart">Art</label><select id="m-fuart">${C.ARTS.filter((a) => !a.ohneFu).map((a) => `<option value="${a.key}" ${M.fuArt === a.key ? 'selected' : ''}>${a.name}</option>`).join('')}<option value="sonstiges" ${M.fuArt === 'sonstiges' ? 'selected' : ''}>Sonstiges</option></select></div>
      </div>
      <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn" data-act="status-save">Übernehmen</button></div>`,
    (root) => {
      root.querySelector('#m-fuon').addEventListener('change', (e) => { M.fuOn = e.target.checked; root.querySelector('#m-furow').hidden = !M.fuOn; });
      root.querySelector('#m-fudate').addEventListener('change', (e) => { M.fuDate = e.target.value; });
      root.querySelector('#m-fuart').addEventListener('change', (e) => { M.fuArt = e.target.value; });
      const ss = root.querySelector('#m-ss'); if (ss) ss.addEventListener('change', (e) => { M.smartship = e.target.checked; });
    });
  }

  // Follow-up verschieben / neu eintragen
  function followUpDialog(k, afterDone) {
    const st = statusOf(k.status);
    const base = afterDone ? addDays(today(), st.fu || 7) : (k.follow_up_am && k.follow_up_am > today() ? k.follow_up_am : addDays(today(), 1));
    M = { type: 'fu', k, afterDone };
    openModal(`
      <h2>${afterDone ? 'Erledigt! Neues Follow-up?' : 'Follow-up für ' + esc(k.name)}</h2>
      ${afterDone ? `<p class="muted">Vorschlag für ${st.icon} ${st.name}: ${st.fu ? 'in ' + fuLabel(st.fu) : 'keins'}.</p>` : ''}
      <div class="chips">${[1, 3, 7, 14].map((d) => `<button class="chip" data-act="fu-quick" data-d="${d}">in ${fuLabel(d)}</button>`).join('')}</div>
      <div class="row2">
        <div><label class="field" for="m-fudate">Datum</label><input type="date" id="m-fudate" value="${base}" min="${today()}"></div>
        <div><label class="field" for="m-fuart">Art</label><select id="m-fuart">${C.ARTS.filter((a) => !a.ohneFu).map((a) => `<option value="${a.key}" ${(afterDone ? st.art : k.follow_up_art || st.art) === a.key ? 'selected' : ''}>${a.name}</option>`).join('')}<option value="sonstiges">Sonstiges</option></select></div>
      </div>
      <label class="field" for="m-funote">Notiz <span class="opt">(optional)</span></label>
      <input type="text" id="m-funote" maxlength="200" value="${afterDone ? '' : esc(k.follow_up_notiz)}" placeholder="z. B. nach dem Urlaub fragen">
      <div class="actions split"><button class="btn ghost" data-act="${afterDone ? 'fu-none' : 'modal-close'}">${afterDone ? 'Kein neues' : 'Abbrechen'}</button><button class="btn" data-act="fu-save">Eintragen</button></div>`);
  }

  // Schätzhilfe: zwei Fragen entlang der Achsen des Modells
  function guessDialog(onPick) {
    M = { type: 'guess', tempo: '', fokus: '', onPick };
    renderGuess();
  }
  function renderGuess() {
    const typ = M.tempo && M.fokus ? C.TYPE_ORDER.find((t) => C.TYPES[t].tempo === M.tempo && C.TYPES[t].fokus === M.fokus) : null;
    M.result = typ;
    const o = (field, val, label) => `<button class="option ${M[field] === val ? 'selected' : ''}" data-act="guess-pick" data-field="${field}" data-val="${val}">${label}</button>`;
    openModal(`
      <h2>Hilf mir schätzen</h2>
      <p><b>Wie wirkt der Kontakt auf dich?</b></p>
      <div class="two">${o('tempo', 'schnell', 'eher schnell und entschlossen')}${o('tempo', 'bedacht', 'eher ruhig und bedacht')}</div>
      <p style="margin-top:14px"><b>Worüber spricht der Kontakt lieber?</b></p>
      <div class="two">${o('fokus', 'menschen', 'eher über Menschen und Erlebnisse')}${o('fokus', 'sache', 'eher über Sachen, Zahlen und Fakten')}</div>
      ${typ ? `<div class="card sand" style="margin-top:16px"><div>Vermutlich: <b>${C.TYPES[typ].icon} ${C.TYPES[typ].name}</b></div>
        <div class="small">Daran erkennst du ihn: ${esc(C.TYPES[typ].merkmal)}</div>
        <div class="small muted">So erreichst du ihn: ${esc(C.TYPES[typ].weg)}</div></div>` : ''}
      <p class="small muted">🔒 Deine persönliche Einschätzung, nur für dich. Kein Urteil über den Menschen.</p>
      <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn" data-act="guess-take" ${typ ? '' : 'disabled'}>Übernehmen</button></div>`);
  }

  // Prioritäten anpassen
  function prioDialog() {
    const list = todaysPrios();
    M = { type: 'prio', rows: [0, 1, 2].map((i) => list[i] ? { text: list[i].text, kontakt_id: list[i].kontakt_id || '', erledigt_am: list[i].erledigt_am, quelle: list[i].quelle } : { text: '', kontakt_id: '', erledigt_am: null, quelle: 'eigen' }) };
    renderPrio();
  }
  function renderPrio() {
    const opts = (sel) => `<option value="">– ohne Kontakt –</option>` + S.kontakte.slice().sort((a, b) => a.name.localeCompare(b.name)).map((k) => `<option value="${esc(k.id)}" ${sel === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
    openModal(`
      <h2>Deine 3 Prioritäten für heute</h2>
      <p class="muted small">Vorschläge kommen aus fälligen Follow-ups, neuen Kontakten und neuen Kunden. Du kannst jeden Punkt ändern.</p>
      ${M.rows.map((r, i) => `
        <div class="card" style="padding:12px;margin-bottom:10px">
          <label class="field" for="pr-t${i}" style="margin-top:0">${i + 1}.</label>
          <input type="text" id="pr-t${i}" data-prio="text" data-i="${i}" maxlength="120" value="${esc(r.text)}" placeholder="z. B. Peter kontaktieren">
          <select data-prio="kontakt_id" data-i="${i}" style="margin-top:8px" aria-label="Kontakt zu Priorität ${i + 1}">${opts(r.kontakt_id)}</select>
        </div>`).join('')}
      <div class="actions split"><button class="btn ghost small" data-act="prio-suggest">↻ Vorschläge neu laden</button><button class="btn" data-act="prio-save">Speichern</button></div>`,
    (root) => root.querySelectorAll('[data-prio]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      const row = M.rows[Number(el.dataset.i)];
      row[el.dataset.prio] = el.value; row.quelle = 'eigen';
      if (el.dataset.prio === 'kontakt_id' && el.value && !row.text.trim()) { row.text = (kontakt(el.value).name + ' kontaktieren').slice(0, 120); renderPrio(); }
    })));
  }

  function noteDialog(k) {
    M = { type: 'note', k };
    openModal(`
      <h2>Notiz zu ${esc(k.name)}</h2>
      <textarea id="m-note" maxlength="2000" placeholder="Was möchtest du dir merken?"></textarea>
      <p class="small muted">Trag nur ein, was du für dein Gespräch brauchst. Keine Gesundheitsangaben (z. B. Beschwerden, für die jemand Patches ausprobiert), keine Infos über Dritte. Löschen kannst du den Kontakt jederzeit, dann ist alles dazu weg.</p>
      <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn" data-act="note-save">Speichern</button></div>`);
  }

  function menuDialog(k) {
    M = { type: 'menu', k };
    openModal(`
      <h2>${esc(k.name)}</h2>
      <div class="options">
        <a class="option" href="#/kontakt/${esc(k.id)}/bearbeiten">✎ Bearbeiten</a>
        <button class="option" data-act="delete">🗑 Kontakt löschen</button>
      </div>
      <div class="actions end"><button class="btn ghost" data-act="modal-close">Schließen</button></div>`);
  }
  function deleteDialog(k) {
    M = { type: 'delete', k };
    openModal(`
      <h2>${esc(k.name)} löschen?</h2>
      <p>Der Kontakt wird mit allen Notizen, dem Verlauf und gemerkten Entwürfen gelöscht. Das lässt sich nicht rückgängig machen.</p>
      <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn danger" data-act="delete-confirm">Endgültig löschen</button></div>`);
  }

  // ---------- Klicks ----------
  let working = false; // verhindert Doppelklicks, während gespeichert wird
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !T.state.session) return;
    const r = T.route();
    if (!crmView(r.name)) return;
    const act = el.dataset.act;
    const k = (M && M.k) || (r.id && kontakt(r.id));
    const once = async (fn) => { if (working) return; working = true; el.disabled = true; try { await fn(); } finally { working = false; el.disabled = false; } };
    switch (act) {
      // Dashboard
      case 'prio-toggle': {
        const p = S.prioritaeten.find((x) => x.id === el.dataset.id);
        if (!p) return;
        return once(async () => {
          const row = await db(sb.from('prioritaeten').update({ erledigt_am: el.checked ? new Date().toISOString() : null }).eq('id', p.id).select().single());
          if (!row) { render(); return; }
          Object.assign(p, normP(row)); render();
          const pk = p.erledigt_am && p.kontakt_id && kontakt(p.kontakt_id);
          if (pk && pk.status === 'neu') statusDialog(pk, 'angesprochen', `${pk.name} angesprochen?`, 'Dann setz den Status, das zählt fürs Wochenziel.', true);
          else if (pk && isDue(pk)) {
            await log(pk.id, 'follow_up_erledigt', '', pk.follow_up_art);
            if (await updateK(pk, fuPatch(null))) { render(); followUpDialog(kontakt(pk.id), true); }
          }
        });
      }
      case 'prio-edit': prioDialog(); return;
      case 'prio-suggest': {
        const sug = suggestPrios();
        M.rows = [0, 1, 2].map((i) => sug[i] ? { text: sug[i].text, kontakt_id: sug[i].kontakt_id, erledigt_am: null, quelle: 'vorschlag' } : { text: '', kontakt_id: '', erledigt_am: null, quelle: 'eigen' });
        renderPrio(); return;
      }
      case 'prio-save': return once(async () => {
        const T0 = today();
        let rows = M.rows.filter((x) => x.text.trim()).map((x, i) => ({ datum: T0, position: i + 1, text: x.text.trim().slice(0, 120), kontakt_id: x.kontakt_id || null, quelle: x.quelle, erledigt_am: x.erledigt_am ? new Date(x.erledigt_am).toISOString() : null }));
        if (!rows.length) rows = [{ datum: T0, position: 1, text: 'Einen Kontakt ansprechen', kontakt_id: null, quelle: 'eigen', erledigt_am: null }];
        if (!await db(sb.from('prioritaeten').delete().eq('datum', T0))) return;
        const saved = await db(sb.from('prioritaeten').insert(rows).select());
        prioPending = null;
        S.prioritaeten = S.prioritaeten.filter((p) => p.datum !== T0).concat((saved || []).map(normP));
        closeModal(); render();
      });

      // Liste
      case 'filter': go('#/kontakte' + (el.dataset.f === 'alle' ? '' : '?f=' + el.dataset.f)); return;

      // Kontakt
      case 'status': statusDialog(k); return;
      case 'pick-status': pickStatus(el.dataset.key); renderStatusDialog(); return;
      case 'status-save': return once(async () => {
        const patch = { status: M.sel };
        if (M.sel === 'kunde') patch.smartship = !!M.smartship;
        Object.assign(patch, M.fuOn && M.fuDate ? fuPatch(M.fuDate, M.fuArt, M.k.follow_up_am ? M.k.follow_up_notiz : '') : fuPatch(null));
        if (!await updateK(M.k, patch)) return;
        closeModal(); DR = null; render(); toast('Gespeichert');
      });
      case 'fu-done': return once(async () => {
        await log(k.id, 'follow_up_erledigt', '', k.follow_up_art);
        const nk = await updateK(k, fuPatch(null));
        render(); if (nk) followUpDialog(nk, true);
      });
      case 'fu-edit': followUpDialog(k, false); return;
      case 'fu-quick': document.getElementById('m-fudate').value = addDays(today(), Number(el.dataset.d)); return;
      case 'fu-none': closeModal(); render(); return;
      case 'fu-save': {
        const d = document.getElementById('m-fudate').value;
        if (!d) return;
        const art = document.getElementById('m-fuart').value, note = document.getElementById('m-funote').value;
        return once(async () => {
          if (!await updateK(M.k, fuPatch(d, art, note))) return;
          closeModal(); render(); toast('Follow-up eingetragen');
        });
      }
      case 'note': noteDialog(k); return;
      case 'note-save': {
        const t = document.getElementById('m-note').value.trim();
        if (!t) return;
        return once(async () => { if (!await addNote(M.k, t)) return; closeModal(); render(); toast('Notiz gespeichert'); });
      }
      case 'guess': guessDialog(async (typ) => { if (await updateK(k, { typ_geschaetzt: typ })) { render(); toast('Typ übernommen'); } }); return;
      case 'guess-form': readForm(); guessDialog((typ) => { F.typ_geschaetzt = typ; render(); toast('Typ übernommen'); }); return;
      case 'guess-pick': M[el.dataset.field] = el.dataset.val; renderGuess(); return;
      case 'guess-take': { const cb = M.onPick, t = M.result; closeModal(); cb(t); return; }
      case 'menu': menuDialog(k); return;
      case 'delete': if (r.sub === 'bearbeiten') readForm(); deleteDialog(k); return;
      case 'delete-confirm': return once(async () => {
        const id = M.k.id;
        if (!await db(sb.from('kontakte').delete().eq('id', id), 'Löschen hat nicht geklappt. Bitte versuch es nochmal.')) return;
        S.kontakte = S.kontakte.filter((x) => x.id !== id);
        ['notizen', 'verlauf', 'entwuerfe'].forEach((t) => { S[t] = S[t].filter((x) => x.kontakt_id !== id); });
        S.prioritaeten.forEach((p) => { if (p.kontakt_id === id) p.kontakt_id = null; });
        closeModal(); F = null; toast('Kontakt gelöscht'); go('#/kontakte');
      });
      case 'copy-saved': {
        const d = S.entwuerfe.find((x) => x.id === el.dataset.id);
        if (d) T.copyText(d.text, 'Kopiert');
        return;
      }
      case 'del-saved': return once(async () => {
        if (!await db(sb.from('entwuerfe').delete().eq('id', el.dataset.id))) return;
        S.entwuerfe = S.entwuerfe.filter((x) => x.id !== el.dataset.id); render();
      });

      // Vom Handy übernehmen
      case 'imp-picker':
        // muss direkt im Tipp passieren, sonst öffnet Chrome die Auswahl nicht
        navigator.contacts.select(['name', 'tel'], { multiple: true })
          .then((list) => { if (list && list.length) impVorschau(KI.fromPicker(list)); })
          .catch(() => toast('Die Auswahl hat nicht geklappt. Lade sonst eine Kontakt-Datei.'));
        return;
      case 'imp-toggle': {
        const x = IMP && IMP.liste && IMP.liste[Number(el.dataset.i)];
        if (x) x.an = el.checked;
        const b = document.getElementById('imp-save');
        if (b) { b.textContent = impKnopf(); b.disabled = !impGewaehlt(); }
        return;
      }
      case 'imp-alle': if (IMP && IMP.liste) { IMP.liste.forEach((x) => { x.an = !!el.dataset.on; }); render(); } return;
      case 'imp-hinweis': if (IMP) IMP.hinweis = el.checked; return;
      case 'imp-reset': IMP = null; render(); window.scrollTo(0, 0); return;
      case 'imp-save': if (working) return; working = true; el.disabled = true;
        try { await impSpeichern(); } finally { working = false; const b = document.getElementById('imp-save'); if (b) b.disabled = !impGewaehlt(); }
        return;

      // Gespräch
      case 'rec-save': return saveRec(el);
      case 'rec-danke': return writeDanke();
      case 'rec-danke-copy': if (REC && REC.danke.trim()) T.copyText(REC.danke, 'Kopiert. Jetzt selbst verschicken.'); return;

      // Entwurf
      // Erst wählen, dann schreiben (Tanja 15.11.2026): ein Wechsel startet die KI nicht, der Knopf „Entwurf schreiben“ erscheint wieder
      case 'art': if (DR.loading) return; DR.art = el.dataset.art; DR.text = ''; DR.started = false; setDefaultVideo(true); render(); return;
      case 'alle-arts': if (DR.loading) return; DR.alle = !DR.alle; render(); return;
      // Antwort auf den Erstkontakt mit Video (Tanja 15.11.2026, A1/A2): direkt zur passenden nächsten Nachricht
      case 'antwort-test': DR = null; go(`#/entwurf/${k.id}?art=einladung_test`); return;
      // „Erzähl mir mehr“ = Erklärvideo Technologie (Tanja 15.11.2026, Einladungsvideo A2), nicht mehr die Business-Einladung
      case 'antwort-mehr': DR = null; go(`#/entwurf/${k.id}?art=erklaervideo`); return;
      case 'start':
        if (DR.loading) return;
        if (artOf(DR.art).frage && !DR.frage.trim()) { toast(`Trag zuerst ein, was ${firstName(k.name)} gefragt oder geschrieben hat.`); const f = document.getElementById('d-frage'); if (f) f.focus(); return; }
        DR.started = true; DR.text = ''; generate(k); return;
      case 'variante': {
        const v = DR.varianten && DR.varianten[Number(el.dataset.i)];
        if (!v || DR.loading) return;
        DR.vIdx = Number(el.dataset.i); DR.text = v.text; DR.kiText = v.ki; render(); return;
      }
      case 'business': if (DR.loading) return; DR.business = el.checked; DR.text = ''; DR.started = false; render(); return;
      case 'empfehlung': if (DR.loading) return; DR.empfehlung = el.checked; DR.text = ''; DR.started = false; render(); return;
      case 'favorite': if (DR.loading) return; DR.favorite = el.checked; DR.text = ''; DR.started = false; render(); return;
      case 'ki-on': return once(async () => {
        const row = await db(sb.from('profil').update({ einwilligung_ki_am: new Date().toISOString() }).eq('id', T.state.session.user.id).select().single());
        if (!row) return;
        T.state.profil = row; DR.cache = {}; DR.text = ''; if (DR.started) generate(k); else render();
      });
      case 'retry':
        if (!aiReady()) { toast('Ohne KI gibt es pro Art und Typ einen Beispielentwurf.'); return; }
        generate(k, { fresh: true }); return;
      case 'feedback': {
        if (!aiReady()) { toast('Ohne KI kann der Entwurf nicht neu geschrieben werden. Pass ihn einfach selbst an.'); return; }
        M = { type: 'fb', k };
        openModal(`<h2>Was soll anders sein?</h2><input type="text" id="m-fb" maxlength="600" placeholder="z. B. kürzer, ohne Emoji, lockerer">
          <p class="small muted">Die KI schreibt dann einen neuen Versuch.</p>
          <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn" data-act="fb-send">Neuer Versuch</button></div>`);
        return;
      }
      case 'fb-send': {
        const fb = document.getElementById('m-fb').value.trim();
        if (!fb) return;
        const fk = M.k; closeModal(); generate(fk, { feedback: fb }); return;
      }
      case 'remember': {
        const text = DR.text.trim();
        if (!text) return;
        return once(async () => {
          const row = await db(sb.from('entwuerfe').insert({ kontakt_id: k.id, art: DR.art, text: text.slice(0, 2000) }).select().single());
          if (row) { S.entwuerfe.push(normN(row)); toast('Entwurf gemerkt'); }
        });
      }
      case 'muster-add': {
        if (!DR.text.trim()) return;
        return once(async () => {
          if (await saveMuster(k, DR.text)) { DR.kiText = DR.text; toast('Als Muster gemerkt. Der nächste Entwurf lernt davon.'); render(); }
        });
      }
      case 'muster-new': {
        M = { type: 'muster', k };
        openModal(`<h2>Eigene Musternachricht</h2>
          <p class="small muted">Schreib eine Nachricht so, wie du sie wirklich verschicken würdest, z. B. wie du jemandem vom Test erzählst. Bitte keine echten Namen.</p>
          <textarea id="m-muster" maxlength="600" rows="5"></textarea>
          <div class="actions split"><button class="btn ghost" data-act="modal-close">Abbrechen</button><button class="btn" data-act="muster-save">Speichern</button></div>`);
        return;
      }
      case 'muster-save': {
        const text = document.getElementById('m-muster').value.trim();
        if (!text) return;
        const mk = M.k;
        return once(async () => { if (await saveMuster(mk, text)) { closeModal(); toast('Muster gespeichert'); render(); } });
      }
      case 'muster-del': return once(async () => {
        if (!await db(sb.from('wortstil_muster').delete().eq('id', el.dataset.id))) return;
        T.state.muster = (T.state.muster || []).filter((m) => m.id !== el.dataset.id); render();
      });
      // Videos
      case 'video-teilen': videoDialog(k, 'kontakt'); return;
      case 'video-pick': if (DR.loading) return; videoDialog(k, 'entwurf'); return;
      case 'video-play': {
        const v = videoOf(el.dataset.key);
        const box = el.closest('.video-item')?.querySelector('.video-play');
        if (!v || !box) return;
        const offen = !!box.firstChild;
        // Immer nur ein Video gleichzeitig
        document.querySelectorAll('.video-play').forEach((b) => { b.innerHTML = ''; });
        document.querySelectorAll('[data-act="video-play"]').forEach((b) => { b.textContent = '▶ Ansehen'; b.setAttribute('aria-expanded', 'false'); });
        if (offen) return;
        box.innerHTML = `<video src="${esc(v.url)}" controls playsinline preload="metadata"></video>`;
        el.textContent = '■ Schließen'; el.setAttribute('aria-expanded', 'true');
        const vid = box.querySelector('video');
        vid.play().catch(() => {});
        box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      case 'video-copy': { const v = videoOf(el.dataset.key); if (v) T.copyText(videoMsg(v), 'Link kopiert. Jetzt selbst verschicken.'); return; }
      case 'video-share': {
        const v = videoOf(el.dataset.key);
        if (v && navigator.share) navigator.share({ title: v.titel, text: videoMsg(v) }).catch(() => {});
        return;
      }
      case 'video-use': {
        const v = videoOf(el.dataset.key);
        if (!v || !DR) return;
        const ta = document.getElementById('d-text');
        if (ta) DR.text = ta.value;
        const old = DR.video && DR.video.url;
        const ownText = (key) => !!(key && C.VIDEO_DRAFTS[key] && C.VIDEO_DRAFTS[key][DR.art]);
        const oldKey = DR.video && DR.video.key;
        DR.video = { key: v.key, titel: v.titel, url: v.url }; DR.videoHand = true;
        if (!DR.started) { closeModal(); render(); return; } // wird beim Schreiben eingesetzt
        // Video mit eigenem Text (z. B. Signal-Score) gewechselt: Entwurf passend neu schreiben
        // Video mit eigenem Text gewechselt: nicht selbst neu schreiben, sondern wieder „Entwurf schreiben“ anbieten (Tanja 15.11.2026)
        if (oldKey !== v.key && (ownText(oldKey) || ownText(v.key))) { DR.started = false; DR.text = ''; closeModal(); render(); return; }
        if (old && old !== v.url) DR.text = DR.text.split(old).join(v.url);
        if (/\[Video-Link\]/.test(DR.text)) DR.text = fillVideo(DR.text);
        else if (!DR.text.includes(v.url)) DR.text = DR.text.trim() + ' ' + v.url;
        closeModal(); render(); return;
      }
      case 'video-own-add': {
        const titel = document.getElementById('m-vt').value.trim(), url = document.getElementById('m-vu').value.trim();
        if (!titel || !validUrl(url)) { toast('Bitte einen Titel und einen Link mit https:// eintragen.'); return; }
        if (saveOwnVideos(ownVideos().concat({ titel: titel.slice(0, 60), url: url.slice(0, 300) }))) renderVideoDialog();
        return;
      }
      case 'video-own-del': {
        const list = ownVideos(); list.splice(Number(el.dataset.i), 1);
        if (saveOwnVideos(list)) renderVideoDialog();
        return;
      }
      case 'copy': T.copyText(DR.text, 'Kopiert. Jetzt selbst verschicken.'); afterSent(k, 'kopiert'); return;
      case 'wa': setTimeout(() => afterSent(k, 'whatsapp'), 300); return; // Link öffnet WhatsApp in neuem Tab
    }
  });

  T.onRoute.push((r) => { if (r.name !== 'import') IMP = null; if (r.name !== 'entwurf') DR = null; if (!(r.name === 'neu' || r.sub === 'bearbeiten')) F = null; });

  // Kontaktdetail und Formular teilen sich die Route #/kontakt/<id>[/bearbeiten]
  T.views.heute = { html: viewHeute };
  T.views.kontakte = { html: viewKontakte, after: afterKontakte };
  T.views.kontakt = { html: viewKontakt, after: (r) => { if (r.sub === 'bearbeiten') afterForm(r); }, tab: 'kontakte', noKeep: true };
  T.views.neu = { html: (r) => viewForm(r, null), after: afterForm, tab: 'kontakte', noKeep: true };
  T.views.sprachnotiz = { html: viewSprachnotiz, after: afterSprachnotiz, tab: 'heute', noKeep: true };
  T.views.entwurf = { html: viewEntwurf, after: afterEntwurf, tab: 'kontakte', noKeep: true };
  T.views.import = { html: viewImport, after: afterImport, tab: 'kontakte', noKeep: true };
  T.views.wer = { html: viewWer, after: afterWer, tab: 'kontakte', noKeep: true };
})();
