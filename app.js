/*
  Kalorien-App: Essen erfassen (Foto, Suche, von Hand), Ziele aus dem Profil
  berechnen (Defizit, Halten, Aufbau), Gewicht und Verlauf verfolgen.
  Alle Daten liegen im localStorage dieses Geräts.
*/
(function () {
  'use strict';

  var VERSION = 'kalorien-v3';
  var K = {
    profil: 'kal.profil', eintraege: 'kal.eintraege', gewicht: 'kal.gewicht',
    eigene: 'kal.eigene', api: 'kal.apikey', sicherung: 'kal.sicherung'
  };
  var MODELL = 'claude-sonnet-5-5';
  var MAHLZEITEN = [['fruehstueck', 'Frühstück'], ['mittag', 'Mittagessen'], ['abend', 'Abendessen'], ['snack', 'Snacks']];
  var PAL = [
    [1.2, 'Kaum Bewegung (Büro, kein Sport)'],
    [1.375, 'Leicht aktiv (1–3× Sport pro Woche)'],
    [1.55, 'Mäßig aktiv (3–5× Sport pro Woche)'],
    [1.725, 'Sehr aktiv (6–7× Sport pro Woche)'],
    [1.9, 'Extrem aktiv (körperliche Arbeit und Sport)']
  ];
  var ZIELE = { defizit: 'Abnehmen (Defizit)', halten: 'Gewicht halten', aufbau: 'Muskelaufbau (Überschuss)' };
  var TEMPO = {
    defizit: { sanft: -300, normal: -500, stark: -750 },
    aufbau: { sanft: 200, normal: 300, stark: 500 },
    halten: { sanft: 0, normal: 0, stark: 0 }
  };
  var TEMPO_NAME = {
    defizit: { sanft: 'Sanft (−300 kcal)', normal: 'Normal (−500 kcal)', stark: 'Schnell (−750 kcal)' },
    aufbau: { sanft: 'Sauber (+200 kcal)', normal: 'Normal (+300 kcal)', stark: 'Schnell (+500 kcal)' }
  };
  var EIWEISS_STD = { defizit: 2.0, halten: 1.6, aufbau: 1.8 };

  /* ---------- Speicher ---------- */
  function lesen(k, def) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function schreiben(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { toast('Speicher voll. Bitte sichern und alte Einträge löschen.'); return false; }
  }

  var S = {
    profil: lesen(K.profil, null),
    eintraege: lesen(K.eintraege, []),
    gewicht: lesen(K.gewicht, []),
    eigene: lesen(K.eigene, []),
    tag: heute(),
    tab: 'heute',
    verlaufTage: 7
  };
  if (!Array.isArray(S.eintraege)) S.eintraege = [];
  if (!Array.isArray(S.gewicht)) S.gewicht = [];
  if (!Array.isArray(S.eigene)) S.eigene = [];

  function speichernEintraege() { return schreiben(K.eintraege, S.eintraege); }
  function speichernGewicht() { return schreiben(K.gewicht, S.gewicht); }

  /* ---------- Hilfen ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function zahl(v) {
    if (v == null) return null;
    var s = String(v).trim().replace(',', '.');
    if (s === '') return null;
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function r0(n) { return Math.round(n || 0); }
  function r1(n) { return Math.round((n || 0) * 10) / 10; }
  function fmt(n, stellen) {
    return (n || 0).toLocaleString('de-DE', { minimumFractionDigits: stellen || 0, maximumFractionDigits: stellen || 0 });
  }
  function fmtEin(n) { // für Eingabefelder: Komma, max. eine Nachkommastelle
    if (n == null || n === '') return '';
    return String(r1(n)).replace('.', ',');
  }
  function id(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function datumStr(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function heute() { return datumStr(new Date()); }
  function parseDatum(s) { var t = s.split('-'); return new Date(+t[0], +t[1] - 1, +t[2], 12); }
  function plusTage(s, n) { var d = parseDatum(s); d.setDate(d.getDate() + n); return datumStr(d); }
  var WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  var MON = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
  function tagName(s) {
    var h = heute();
    if (s === h) return 'Heute';
    if (s === plusTage(h, -1)) return 'Gestern';
    if (s === plusTage(h, 1)) return 'Morgen';
    var d = parseDatum(s);
    return WT[d.getDay()] + ', ' + d.getDate() + '. ' + MON[d.getMonth()];
  }
  function kurzDatum(s) { var d = parseDatum(s); return d.getDate() + '.' + (d.getMonth() + 1) + '.'; }
  function mahlzeitJetzt() {
    var d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    if (m < 630) return 'fruehstueck';
    if (m < 900) return 'mittag';
    if (m < 1050) return 'snack';
    return 'abend';
  }
  function normal(s) {
    return String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  var toastTimer;
  function toast(text) {
    var t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- Berechnung ---------- */
  function aktuellesGewicht() {
    if (S.gewicht.length) {
      var letzte = S.gewicht.slice().sort(function (a, b) { return a.datum < b.datum ? -1 : 1; }).pop();
      return letzte.kg;
    }
    return S.profil && S.profil.gewicht || null;
  }

  function profilVollstaendig(p) { return !!(p && p.gewicht && p.groesse && p.alter && p.geschlecht); }

  // Mifflin-St-Jeor-Formel für den Grundumsatz, mal Aktivitätsfaktor (PAL)
  function berechne(p, zielWahl, tempoWahl) {
    if (!profilVollstaendig(p)) return null;
    var kg = p.gewicht;
    var ziel = zielWahl || p.ziel || 'halten';
    var tempo = tempoWahl || p.tempo || 'normal';
    var bmr = 10 * kg + 6.25 * p.groesse - 5 * p.alter + (p.geschlecht === 'w' ? -161 : 5);
    var tdee = bmr * (p.aktivitaet || 1.375);
    var kcal = tdee + TEMPO[ziel][tempo];
    var minimum = p.geschlecht === 'w' ? 1200 : 1500;
    var hinweis = '';
    if (kcal < minimum) {
      kcal = minimum;
      hinweis = 'Auf das Minimum von ' + fmt(minimum) + ' kcal angehoben. Weniger solltest du nicht ohne ärztliche Begleitung essen.';
    }
    kcal = Math.round(kcal / 10) * 10;
    var gpk = p.eiweissProKg || EIWEISS_STD[ziel];
    var eiweiss = Math.round(kg * gpk);
    var fett = Math.round(Math.max(kcal * 0.27 / 9, kg * 0.8));
    var kh = Math.round((kcal - eiweiss * 4 - fett * 9) / 4);
    if (kh < 0) { kh = 0; fett = Math.max(0, Math.round((kcal - eiweiss * 4) / 9)); }
    var delta = kcal - tdee;
    return {
      kg: kg, bmr: Math.round(bmr), tdee: Math.round(tdee), kcal: kcal,
      eiweiss: eiweiss, fett: fett, kh: kh, gpk: gpk,
      delta: Math.round(delta), wocheKg: delta * 7 / 7700,
      bmi: kg / Math.pow(p.groesse / 100, 2), ziel: ziel, hinweis: hinweis
    };
  }

  // Profil mit dem zuletzt gewogenen Gewicht
  function profilAktuell() {
    if (!S.profil) return null;
    return Object.assign({}, S.profil, { gewicht: aktuellesGewicht() || S.profil.gewicht });
  }

  function ziele() {
    var b = berechne(profilAktuell());
    if (!b) return null;
    var e = S.profil.eigeneZiele;
    if (e && e.aktiv) {
      // Fehlende Werte passend zu den eigenen Kalorien neu verteilen
      var kcal = e.kcal || b.kcal;
      var eiweiss = e.eiweiss || (e.kcal ? Math.round(b.eiweiss) : b.eiweiss);
      var fett = e.fett || (e.kcal ? Math.round(Math.max(kcal * 0.27 / 9, b.kg * 0.8)) : b.fett);
      var kh = e.kh || Math.max(0, Math.round((kcal - eiweiss * 4 - fett * 9) / 4));
      return { kcal: kcal, eiweiss: eiweiss, kh: kh, fett: fett, eigen: true, tdee: b.tdee };
    }
    return b;
  }

  function summe(liste) {
    return liste.reduce(function (s, x) {
      s.kcal += x.kcal || 0; s.eiweiss += x.eiweiss || 0; s.kh += x.kh || 0; s.fett += x.fett || 0;
      return s;
    }, { kcal: 0, eiweiss: 0, kh: 0, fett: 0 });
  }
  function eintraegeAm(tag) { return S.eintraege.filter(function (x) { return x.datum === tag; }); }

  /* ---------- Rahmen ---------- */
  function render() {
    $$('#tabbar [data-tab]').forEach(function (b) { b.classList.toggle('aktiv', b.dataset.tab === S.tab); });
    var titel = { heute: tagName(S.tag), verlauf: 'Verlauf', gewicht: 'Gewicht', profil: 'Profil' }[S.tab];
    $('#titel').textContent = titel;
    $('#kopf-extra').innerHTML = S.tab === 'heute'
      ? '<div class="tagnav"><button data-act="tag" data-n="-1" aria-label="Vorheriger Tag">‹</button>' +
        (S.tag !== heute() ? '<button data-act="tag-heute">Heute</button>' : '') +
        '<button data-act="tag" data-n="1" aria-label="Nächster Tag">›</button></div>'
      : '';
    var html = S.tab === 'heute' ? viewHeute() : S.tab === 'verlauf' ? viewVerlauf()
      : S.tab === 'gewicht' ? viewGewicht() : viewProfil();
    $('#inhalt').innerHTML = html;
    if (S.tab === 'profil') profilVorschau();
  }

  /* ---------- Tag ---------- */
  function ring(wert, ziel) {
    var r = 56, u = 2 * Math.PI * r;
    var anteil = ziel ? Math.min(wert / ziel, 1) : 0;
    return '<svg class="ring" viewBox="0 0 136 136"><circle class="ring-bg" cx="68" cy="68" r="' + r + '"/>' +
      '<circle class="ring-fg' + (ziel && wert > ziel * 1.02 ? ' ueber' : '') + '" cx="68" cy="68" r="' + r + '" stroke-dasharray="' + u.toFixed(1) +
      '" stroke-dashoffset="' + (u * (1 - anteil)).toFixed(1) + '" transform="rotate(-90 68 68)"/></svg>';
  }
  function makroBalken(name, klasse, ist, soll) {
    var pz = soll ? Math.min(ist / soll * 100, 100) : 0;
    var ueber = klasse !== 'eiweiss' && soll && ist > soll * 1.1;
    return '<div><div class="makro-zeile"><span>' + name + '</span><b>' + fmt(ist) + (soll ? ' / ' + fmt(soll) : '') + ' g</b></div>' +
      '<div class="balken ' + klasse + '"><i class="' + (ueber ? 'ueber' : '') + '" style="width:' + pz.toFixed(1) + '%"></i></div></div>';
  }

  function viewHeute() {
    var liste = eintraegeAm(S.tag);
    var sum = summe(liste);
    var z = ziele();
    var h = '';

    if (!z) {
      h += '<div class="karte"><h3>Willkommen</h3><p class="leise">Trag zuerst Größe, Gewicht, Alter und dein Ziel ein. ' +
        'Dann rechnet die App aus, wie viele Kalorien und wie viel Eiweiß du pro Tag brauchst.</p>' +
        '<button class="knopf" data-act="tab" data-tab="profil">Profil anlegen</button></div>';
    }

    var rest = z ? z.kcal - sum.kcal : 0;
    h += '<div class="karte"><div class="uebersicht"><div class="ring-wrap">' + ring(sum.kcal, z && z.kcal) +
      '<div class="ring-mitte">' + (z
        ? '<b>' + fmt(Math.abs(rest)) + '</b><span>' + (rest >= 0 ? 'kcal übrig' : 'kcal drüber') + '</span>'
        : '<b>' + fmt(sum.kcal) + '</b><span>kcal</span>') + '</div></div>' +
      '<div class="makros">' +
      makroBalken('Eiweiß', 'eiweiss', sum.eiweiss, z && z.eiweiss) +
      makroBalken('Kohlenhydrate', 'kh', sum.kh, z && z.kh) +
      makroBalken('Fett', 'fett', sum.fett, z && z.fett) +
      '</div></div>';
    if (z) {
      h += '<div class="kennzahlen"><div><b>' + fmt(sum.kcal) + '</b><span>gegessen</span></div>' +
        '<div><b>' + fmt(z.kcal) + '</b><span>Ziel</span></div>' +
        '<div><b>' + fmt(Math.max(0, z.eiweiss - sum.eiweiss)) + ' g</b><span>Eiweiß fehlt</span></div></div>';
    }
    h += '</div>';

    h += '<div class="schnell">' +
      '<button class="haupt" data-act="neu" data-modus="foto"><svg viewBox="0 0 24 24"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.8l1.4-2h6.6l1.4 2h1.8A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.8"/></svg>Foto</button>' +
      '<button data-act="neu" data-modus="barcode"><svg viewBox="0 0 24 24"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>Barcode</button>' +
      '<button data-act="neu" data-modus="suche"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/></svg>Suchen</button>' +
      '<button data-act="neu" data-modus="manuell"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>Von Hand</button>' +
      '</div>';

    MAHLZEITEN.forEach(function (m) {
      var teil = liste.filter(function (x) { return x.mahlzeit === m[0]; })
        .sort(function (a, b) { return (a.erstellt || 0) - (b.erstellt || 0); });
      var s = summe(teil);
      h += '<div class="karte"><div class="mahlzeit-kopf"><h3>' + m[1] + '</h3><div class="rechts">' +
        (teil.length ? '<span class="leise zahl">' + fmt(s.kcal) + ' kcal · ' + fmt(s.eiweiss) + ' g E</span>' : '') +
        '<button class="mini-plus" data-act="neu" data-mahlzeit="' + m[0] + '" aria-label="' + m[1] + ' hinzufügen">+</button></div></div>';
      if (teil.length) {
        h += '<ul class="liste">' + teil.map(eintragZeile).join('') + '</ul>';
      } else {
        h += '<div class="leer">Noch nichts eingetragen.</div>';
      }
      h += '</div>';
    });

    if (liste.length && S.tag === heute()) {
      h += '<p class="leise klein" style="text-align:center">Tipp: Tippe auf einen Eintrag, um ihn zu ändern oder zu löschen.</p>';
    }
    return h;
  }

  function eintragZeile(x) {
    var bild = x.bild ? '<img src="' + esc(x.bild) + '" alt="">' : '<span class="ohne-bild">' + esc((x.name || '?').slice(0, 2)) + '</span>';
    return '<li><button class="eintrag" data-act="bearbeiten" data-id="' + esc(x.id) + '">' + bild +
      '<div class="mitte"><div class="name">' + esc(x.name) + '</div><div class="details">' +
      (x.menge ? fmt(x.menge) + ' g · ' : '') + 'E ' + fmt(x.eiweiss) + ' · KH ' + fmt(x.kh) + ' · F ' + fmt(x.fett) + '</div></div>' +
      '<div class="kcal">' + fmt(x.kcal) + ' kcal</div></button></li>';
  }

  /* ---------- Sheet ---------- */
  function sheetAuf(titel, html) {
    $('#sheet-titel').textContent = titel;
    $('#sheet-inhalt').innerHTML = html;
    $('#sheet').hidden = false;
    document.body.classList.add('gesperrt');
  }
  function sheetInhalt(html) { $('#sheet-inhalt').innerHTML = html; }
  function sheetZu() {
    if (A.abbruch) { try { A.abbruch.abort(); } catch (e) {} }
    A.abbruch = null;
    scanStoppen();
    $('#sheet').hidden = true;
    document.body.classList.remove('gesperrt');
    $('#sheet-inhalt').innerHTML = '';
    // Neuer Zustand: noch laufende Anfragen (Barcode, Foto, Online-Suche) prüfen
    // "meinA !== A" und schreiben dann nicht mehr in das geschlossene Fenster
    A = {};
  }

  /* ---------- Hinzufügen ---------- */
  var A = {}; // Zustand des Hinzufügen-Fensters

  function neuOeffnen(modus, mahlzeit) {
    A = {
      modus: modus || 'foto', mahlzeit: mahlzeit || (S.tag === heute() ? mahlzeitJetzt() : 'mittag'), datum: S.tag,
      bild: null, thumb: null, notiz: '', analyse: null, laeuft: false, fehler: '', abbruch: null,
      suche: '', auswahl: null, menge: null, off: null, offLaeuft: false, claudeApp: false
    };
    sheetAuf('Essen hinzufügen', '');
    neuRender();
  }

  function neuRender() {
    var h = '<div class="segment">' +
      [['foto', 'Foto'], ['barcode', 'Barcode'], ['suche', 'Suchen'], ['manuell', 'Von Hand']].map(function (m) {
        return '<button data-act="modus" data-modus="' + m[0] + '" class="' + (A.modus === m[0] ? 'aktiv' : '') + '">' + m[1] + '</button>';
      }).join('') + '</div>';
    h += '<div class="chips">' + MAHLZEITEN.map(function (m) {
      return '<button data-act="mahlzeit" data-mahlzeit="' + m[0] + '" class="' + (A.mahlzeit === m[0] ? 'aktiv' : '') + '">' + m[1].replace('essen', '') + '</button>';
    }).join('') + '</div>';
    if (A.datum !== heute()) h += '<p class="leise klein">Wird eingetragen für: <b>' + esc(tagName(A.datum)) + '</b></p>';
    h += A.modus === 'foto' ? fotoHtml() : A.modus === 'barcode' ? barcodeHtml() : A.modus === 'suche' ? sucheHtml() : manuellHtml();
    sheetInhalt(h);
    if (A.modus === 'barcode' && !A.barcodeLaeuft && !A.barcodeFehler) scanStarten(); else scanStoppen();
    var such = $('#such-feld');
    if (such && A.modus === 'suche' && !A.auswahl && !A.fokusGesetzt) { A.fokusGesetzt = true; setTimeout(function () { such.focus(); }, 60); }
  }

  /* ----- Barcode ----- */
  var SCAN = { stream: null, timer: null, letzter: null };
  var BARCODE_SVG = '<svg viewBox="0 0 24 24"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>';

  function barcodeHtml() {
    if (A.barcodeLaeuft) {
      return '<div class="laden"><div class="spinner"></div><div><b>Suche Produkt ' + esc(A.barcode) + ' …</b><div class="leise klein">in der Datenbank von Open Food Facts</div></div></div>';
    }
    if (A.barcodeFehler) {
      return '<div class="hinweis fehler">' + esc(A.barcodeFehler) + '</div>' +
        '<div class="knoepfe"><button class="knopf" data-act="scan-neu">Nochmal scannen</button>' +
        '<button class="knopf zweit" data-act="modus" data-modus="manuell">Von Hand eintragen</button></div>';
    }
    return '<div class="scanner"><video id="scan-video" playsinline muted autoplay></video><div class="scan-rahmen"><i></i></div></div>' +
      '<p class="leise klein" id="scan-status" style="text-align:center">Kamera wird gestartet …</p>' +
      '<div class="knoepfe"><label class="knopf zweit" for="barcode-foto">' + KAMERA_SVG + 'Stattdessen Foto vom Barcode</label></div>' +
      '<input class="datei-unsichtbar" type="file" id="barcode-foto" accept="image/*" capture="environment">' +
      '<label class="feld" style="margin-top:14px"><span>Oder die Nummer unter dem Barcode eintippen</span>' +
      '<div style="display:flex;gap:8px"><input type="text" inputmode="numeric" id="barcode-nummer" placeholder="z. B. 4000417025005" autocomplete="off">' +
      '<button class="knopf" style="width:auto" data-act="barcode-suchen">Suchen</button></div></label>';
  }

  function scanStatus(text) { var s = $('#scan-status'); if (s) s.textContent = text; }

  function scanStarten() {
    var v = $('#scan-video');
    if (!v) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanStatus('Die Kamera ist hier nicht verfügbar. Nimm „Foto vom Barcode“ oder tippe die Nummer ein.');
      return;
    }
    var los = function (stream) {
      SCAN.stream = stream;
      v.srcObject = stream;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      scanStatus('Halte den Barcode in den Rahmen.');
      scanSchleife();
    };
    if (SCAN.stream && SCAN.stream.active) { los(SCAN.stream); return; }
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false
    }).then(function (stream) {
      if (A.modus !== 'barcode' || $('#sheet').hidden || !$('#scan-video')) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        return;
      }
      v = $('#scan-video');
      los(stream);
    }).catch(function (e) {
      scanStatus(e && e.name === 'NotAllowedError'
        ? 'Die App darf die Kamera nicht nutzen. Erlaube es in den iPhone-Einstellungen (Safari → Kamera) oder nimm „Foto vom Barcode“.'
        : 'Die Kamera ließ sich nicht starten. Nimm „Foto vom Barcode“ oder tippe die Nummer ein.');
    });
  }

  function scanStoppen() {
    clearInterval(SCAN.timer);
    SCAN.timer = null;
    SCAN.letzter = null;
    if (SCAN.stream) {
      SCAN.stream.getTracks().forEach(function (t) { t.stop(); });
      SCAN.stream = null;
    }
  }

  function scanSchleife() {
    clearInterval(SCAN.timer);
    var c = document.createElement('canvas');
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var detektor = null, beschaeftigt = false;
    if ('BarcodeDetector' in window) {
      try { detektor = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] }); } catch (e) { detektor = null; }
    }
    SCAN.timer = setInterval(function () {
      var v = $('#scan-video');
      if (!v || v.readyState < 2 || beschaeftigt || !v.videoWidth) return;
      if (detektor) { // eingebauter Leser (z. B. Chrome auf Android)
        beschaeftigt = true;
        detektor.detect(v).then(function (r) {
          beschaeftigt = false;
          if (r && r[0] && r[0].rawValue) barcodeGefunden(r[0].rawValue, true);
        }).catch(function () { beschaeftigt = false; detektor = null; });
        return;
      }
      var f = Math.min(1, 1280 / v.videoWidth);
      c.width = Math.round(v.videoWidth * f);
      c.height = Math.round(v.videoHeight * f);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      var code = window.BarcodeLeser.ausBild(ctx, c.width, c.height, false);
      if (code) barcodeGefunden(code, false);
    }, 160);
  }

  // Zur Sicherheit muss derselbe Code zweimal hintereinander gelesen werden
  function barcodeGefunden(code, sicher) {
    if (!sicher && SCAN.letzter !== code) { SCAN.letzter = code; return; }
    scanStoppen();
    if (navigator.vibrate) navigator.vibrate(60);
    barcodeNachschlagen(code);
  }

  function barcodeAusFoto(datei) {
    var url = URL.createObjectURL(datei);
    var img = new Image();
    scanStatus('Lese den Barcode aus dem Foto …');
    img.onload = function () {
      // mehrere Größen probieren: kleine Barcodes brauchen mehr Pixel, große weniger Rauschen
      var code = null, groessen = [1600, 2600, 1000];
      for (var gi = 0; gi < groessen.length && !code; gi++) {
        var f = Math.min(1, groessen[gi] / Math.max(img.naturalWidth, img.naturalHeight));
        if (gi > 0 && f === 1 && groessen[gi] > groessen[0]) continue; // Bild ist schon voll gelesen
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
        var ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, c.width, c.height);
        code = window.BarcodeLeser.ausBild(ctx, c.width, c.height, true);
      }
      URL.revokeObjectURL(url);
      if (code) { scanStoppen(); barcodeNachschlagen(code); }
      else {
        scanStatus('Auf dem Foto wurde kein Barcode erkannt. Fotografiere ihn näher, gerade und scharf, oder tippe die Nummer ein.');
        toast('Kein Barcode erkannt');
      }
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast('Das Foto ließ sich nicht öffnen.'); };
    img.src = url;
  }

  // Produktdaten in ein Lebensmittel (Werte pro 100 g) umwandeln; null, wenn unbrauchbar
  function lebensmittelAusProdukt(name, brands, n, sq) {
    n = n || {};
    var k = zahl(n['energy-kcal_100g']);
    if (k == null && zahl(n['energy-kj_100g']) != null) k = zahl(n['energy-kj_100g']) / 4.184;
    if (k == null && zahl(n.energy_100g) != null) k = zahl(n.energy_100g) / 4.184;
    name = String(name || '').trim();
    if (!name || k == null || k > 900) return null;
    var e = zahl(n.proteins_100g) || 0, c = zahl(n.carbohydrates_100g) || 0, fe = zahl(n.fat_100g) || 0;
    var aus = 4 * e + 4 * c + 9 * fe;
    if (aus > 0 && Math.abs(k - aus) > Math.max(60, k * 0.35)) return null;
    var m = Array.isArray(brands) ? brands[0] : String(brands || '').split(',')[0];
    var marke = String(m || '').replace(/^[a-z]{2}:/, '').replace(/-/g, ' ').trim();
    sq = zahl(sq);
    return {
      n: (name + (marke && normal(name).indexOf(normal(marke)) < 0 ? ' (' + marke + ')' : '')).slice(0, 70),
      k: r0(k), e: r1(e), c: r1(c), f: r1(fe),
      p: sq && sq > 0 && sq < 2000 ? ['Portion', r0(sq)] : null, q: 'off'
    };
  }

  function barcodeNachschlagen(code) {
    code = String(code).replace(/\D/g, '');
    A.barcode = code; A.barcodeLaeuft = true; A.barcodeFehler = '';
    neuRender();
    var holen = function (c) {
      return fetch('https://world.openfoodfacts.org/api/v2/product/' + c + '.json?fields=product_name,product_name_de,brands,nutriments,serving_quantity')
        .then(function (r) {
          if (r.status === 404) return null;
          if (!r.ok) throw new Error('http');
          return r.json();
        })
        .then(function (d) { return d && d.status !== 0 && d.product ? d.product : null; });
    };
    var meinA = A;
    holen(code).then(function (p) {
      if (!p && code.length === 13 && code[0] === '0') return holen(code.slice(1)); // UPC-A
      return p;
    }).then(function (p) {
      if (meinA !== A) return;
      A.barcodeLaeuft = false;
      var lm = p && lebensmittelAusProdukt(p.product_name_de || p.product_name, p.brands, p.nutriments, p.serving_quantity);
      if (!lm) {
        A.barcodeFehler = p
          ? 'Produkt ' + code + ' gefunden, aber ohne brauchbare Nährwerte. Trag es bitte von Hand ein (Werte stehen auf der Packung).'
          : 'Barcode ' + code + ' ist in der Datenbank noch nicht vorhanden. Trag das Produkt bitte von Hand ein.';
        neuRender();
        return;
      }
      A.modus = 'suche'; A.auswahl = lm; A.menge = null;
      neuRender();
    }).catch(function () {
      if (meinA !== A) return;
      A.barcodeLaeuft = false;
      A.barcodeFehler = 'Die Produktdatenbank ist gerade nicht erreichbar (Barcode ' + code + '). Prüfe die Internetverbindung und versuche es noch einmal.';
      neuRender();
    });
  }

  /* ----- Foto ----- */
  var KAMERA_SVG = '<svg viewBox="0 0 24 24"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.8l1.4-2h6.6l1.4 2h1.8A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.8"/></svg>';

  function fotoHtml() {
    var h = '';
    if (!A.bild) {
      return '<div class="foto-wahl">' +
        '<label class="foto-gross" for="foto-kamera">' + KAMERA_SVG + 'Foto aufnehmen<span class="leise klein">Teller von oben, gut beleuchtet</span></label>' +
        '<input class="datei-unsichtbar" type="file" id="foto-kamera" accept="image/*" capture="environment">' +
        '<label class="knopf zweit" for="foto-galerie">Aus der Mediathek wählen</label>' +
        '<input class="datei-unsichtbar" type="file" id="foto-galerie" accept="image/*">' +
        '</div>' +
        '<p class="leise klein">Claude schätzt Lebensmittel, Menge, Kalorien, Eiweiß, Kohlenhydrate und Fett. Du kannst alles danach anpassen.</p>';
    }
    h += '<img class="foto-vorschau" src="' + A.bild + '" alt="Dein Foto">';

    if (A.laeuft) {
      return h + '<div class="laden"><div class="spinner"></div><div><b>Claude schaut sich dein Essen an …</b><div class="leise klein">Das dauert meist 5–15 Sekunden.</div></div></div>' +
        '<button class="knopf zweit" data-act="foto-abbrechen">Abbrechen</button>';
    }
    if (A.fehler) h += '<div class="hinweis fehler">' + esc(A.fehler) + '</div>';

    if (A.analyse) return h + analyseHtml();

    if (A.claudeApp) return h + claudeAppHtml();

    h += '<label class="feld"><span>Zusatzinfo (optional)</span><input type="text" id="foto-notiz" value="' + esc(A.notiz) +
      '" placeholder="z. B. mit Olivenöl gebraten, 200 g Reis"></label>';
    if (apiSchluessel()) {
      h += '<button class="knopf" data-act="analysieren">' + KAMERA_SVG + 'Kalorien berechnen</button>';
    } else {
      h += '<div class="hinweis">Für die automatische Erkennung brauchst du einmalig einen eigenen Anthropic-Schlüssel (kostet pro Foto etwa 1 Cent). ' +
        'Ohne Schlüssel geht es kostenlos über die Claude-App.</div>' +
        '<label class="feld"><span>Anthropic-Schlüssel</span><input type="password" id="api-neu" placeholder="sk-ant-…" autocomplete="off"></label>' +
        '<div class="knoepfe"><button class="knopf" data-act="api-speichern-foto">Schlüssel speichern und berechnen</button>' +
        '<button class="knopf zweit" data-act="claude-app">Ohne Schlüssel: über die Claude-App</button></div>' +
        '<p class="leise klein">Den Schlüssel bekommst du unter console.anthropic.com → API Keys. Er bleibt nur auf diesem Gerät.</p>';
    }
    h += '<div class="knoepfe"><button class="knopf-text" data-act="foto-neu">Anderes Foto wählen</button></div>';
    return h;
  }

  function anweisungText() {
    return FOTO_PROMPT + (A.notiz ? '\n\nZusatzinfo: ' + A.notiz : '');
  }
  function fotoDatei() {
    var teile = A.bild.split(','), roh = atob(teile[1]), bytes = new Uint8Array(roh.length);
    for (var i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
    return new File([bytes], 'essen.jpg', { type: 'image/jpeg' });
  }
  function kannTeilen() {
    try { return !!(navigator.share && navigator.canShare && A.bild && navigator.canShare({ files: [fotoDatei()] })); }
    catch (e) { return false; }
  }

  function claudeAppHtml() {
    var teilen = kannTeilen();
    return '<div class="hinweis"><b>So geht es ohne Schlüssel:</b><br>' +
      (teilen
        ? '1. Tippe auf „An Claude senden“ und wähle die Claude-App. Foto und Anweisung kommen zusammen an.<br>2. Schick die Nachricht in Claude ab.<br>'
        : '1. Tippe auf „Foto und Anweisung kopieren“.<br>2. Füge in der Claude-App ein. Das Foto ist mit dabei.<br>') +
      '3. Kopiere Claudes Antwort und füge sie hier unten ein.</div>' +
      '<div class="knoepfe" style="margin-top:0">' +
      (teilen ? '<button class="knopf" data-act="an-claude-teilen">' + KAMERA_SVG + 'An Claude senden</button>' : '') +
      '<button class="knopf' + (teilen ? ' zweit' : '') + '" data-act="foto-prompt-kopieren">Foto und Anweisung kopieren</button>' +
      '<button class="knopf-text" data-act="prompt-kopieren">Nur die Anweisung kopieren</button></div>' +
      '<label class="feld" style="margin-top:12px"><span>Antwort von Claude</span><textarea id="claude-antwort" placeholder="Antwort hier einfügen"></textarea></label>' +
      '<div class="knoepfe zwei"><button class="knopf zweit" data-act="claude-app-zurueck">Zurück</button><button class="knopf" data-act="antwort-uebernehmen">Übernehmen</button></div>';
  }

  function analyseHtml() {
    var a = A.analyse;
    var h = '';
    if (a.gericht) h += '<h3 style="margin:0 0 4px">' + esc(a.gericht) + '</h3>';
    if (a.sicherheit) h += '<p class="leise klein" style="margin:0 0 10px">Schätzung: ' + esc({ hoch: 'ziemlich sicher', mittel: 'mittel sicher', niedrig: 'unsicher – bitte Mengen prüfen' }[a.sicherheit] || a.sicherheit) + '</p>';
    if (a.hinweis) h += '<div class="hinweis">' + esc(a.hinweis) + '</div>';
    if (!a.positionen.length) {
      return h + '<div class="hinweis fehler">Auf dem Foto wurde kein Essen erkannt.</div><button class="knopf" data-act="foto-neu">Neues Foto</button>';
    }
    h += '<p class="leise klein">Prüfe die Mengen. Änderst du die Gramm, rechnet die App die Werte mit.</p>';
    h += a.positionen.map(function (p, i) {
      return '<div class="position" data-i="' + i + '"><div class="oben"><input type="text" data-feld="name" value="' + esc(p.name) + '" aria-label="Name">' +
        '<button class="weg" data-act="pos-weg" data-i="' + i + '" aria-label="Entfernen">×</button></div>' +
        '<div class="werte">' +
        posFeld('menge', 'Gramm', p.menge) + posFeld('kcal', 'kcal', p.kcal) + posFeld('eiweiss', 'Eiweiß', p.eiweiss) +
        posFeld('kh', 'KH', p.kh) + posFeld('fett', 'Fett', p.fett) + '</div></div>';
    }).join('');
    var s = summe(a.positionen);
    h += '<div class="summe" id="analyse-summe">' + summeText(s) + '</div>';
    h += '<div class="knoepfe"><button class="knopf" data-act="analyse-speichern">Eintragen</button>' +
      '<button class="knopf zweit" data-act="pos-neu">Position hinzufügen</button>' +
      '<button class="knopf-text" data-act="foto-neu">Verwerfen und neues Foto</button></div>';
    return h;
  }
  function posFeld(feld, label, wert) {
    return '<label>' + label + '<input type="text" inputmode="decimal" data-feld="' + feld + '" value="' + fmtEin(wert) + '"></label>';
  }
  function summeText(s) {
    return '<span>Gesamt: ' + fmt(s.kcal) + ' kcal</span><span>E ' + fmt(s.eiweiss) + ' g · KH ' + fmt(s.kh) + ' g · F ' + fmt(s.fett) + ' g</span>';
  }

  // Bild verkleinern: für die Analyse ~1280 px, als Vorschaubild 96 px
  function bildLaden(datei) {
    return new Promise(function (ok, fehler) {
      var url = URL.createObjectURL(datei);
      var img = new Image();
      img.onload = function () {
        try {
          var gross = skalieren(img, 1280, 0.85);
          var klein = skalieren(img, 112, 0.7, true);
          URL.revokeObjectURL(url);
          ok({ bild: gross, thumb: klein });
        } catch (e) { fehler(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); fehler(new Error('bild')); };
      img.src = url;
    });
  }
  function skalieren(img, max, qualitaet, quadrat) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var c = document.createElement('canvas');
    var ctx = c.getContext('2d');
    if (quadrat) {
      var seite = Math.min(w, h);
      c.width = c.height = max;
      ctx.drawImage(img, (w - seite) / 2, (h - seite) / 2, seite, seite, 0, 0, max, max);
    } else {
      var f = Math.min(1, max / Math.max(w, h));
      c.width = Math.round(w * f); c.height = Math.round(h * f);
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
    return c.toDataURL('image/jpeg', qualitaet);
  }

  var FOTO_PROMPT = [
    'Du bist Ernährungsexperte. Schätze für das Essen auf dem Foto die Nährwerte so genau wie möglich.',
    'Erkenne jede Komponente einzeln (z. B. Reis, Hähnchen, Soße, Gemüse, Getränk) und schätze die Menge in Gramm anhand von Tellergröße, Besteck und Verpackungen.',
    'Denk an verstecktes Fett (Öl, Butter, Soßen). Ist eine Verpackung mit Nährwerttabelle zu sehen, nutze diese Werte.',
    'Antworte ausschließlich mit JSON in genau dieser Form, ohne weiteren Text:',
    '{"gericht":"kurzer Name","sicherheit":"hoch|mittel|niedrig","hinweis":"kurzer Hinweis oder leer","positionen":[{"name":"Lebensmittel auf Deutsch","menge_g":150,"kcal":200,"eiweiss":20,"kh":10,"fett":8}]}',
    'Die Werte gelten für die ganze geschätzte Menge, nicht pro 100 g. Zahlen ohne Einheit. Ist kein Essen zu sehen, gib "positionen":[] zurück und erkläre es im Hinweis.'
  ].join('\n');

  function apiSchluessel() {
    var k = lesen(K.api, null);
    if (k) return k;
    try { return localStorage.getItem('training.apikey') || null; } catch (e) { return null; } // aus der Training-App übernehmen
  }

  function fehlerText(e) {
    var c = e && e.code;
    if (c === 'api_key') return 'Der Anthropic-Schlüssel wird nicht angenommen. Prüfe ihn im Profil unter „Foto-Erkennung“.';
    if (c === 'guthaben') return 'Dein Guthaben bei Anthropic ist aufgebraucht. Lade es unter console.anthropic.com (Billing) auf.';
    if (c === 'rate_limited') return 'Gerade zu viele Anfragen. Bitte in einer Minute noch einmal versuchen.';
    if (c === 'netz') return 'Keine Internetverbindung. Bitte noch einmal versuchen.';
    if (c === 'json') return 'Die Antwort konnte nicht gelesen werden. Bitte noch einmal versuchen.';
    if (c === 'ueberlastet') return 'Claude ist gerade überlastet. Bitte gleich noch einmal versuchen.';
    return 'Die Erkennung hat nicht geklappt' + (e && e.message ? ' (' + e.message + ')' : '') + '. Bitte noch einmal versuchen.';
  }

  function claudeAnfrage(inhalt, maxTokens, signal) {
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiSchluessel(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({ model: MODELL, max_tokens: maxTokens, messages: [{ role: 'user', content: inhalt }] })
    }).then(function (res) {
      return res.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        if (!res.ok) {
          var msg = j && j.error && j.error.message || '';
          throw {
            code: res.status === 401 || res.status === 403 ? 'api_key'
              : res.status === 429 ? 'rate_limited'
              : res.status === 529 || res.status === 503 ? 'ueberlastet'
              : /credit|balance|billing/i.test(msg) ? 'guthaben' : 'fehler',
            message: msg || ('HTTP ' + res.status)
          };
        }
        if (!j || !Array.isArray(j.content)) throw { code: 'json' };
        return j.content.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
      });
    }, function (e) {
      if (e && e.name === 'AbortError') throw { code: 'abbruch' };
      throw { code: 'netz' };
    });
  }

  function analyseLesen(text) {
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw { code: 'json' };
    var j;
    try { j = JSON.parse(text.slice(a, b + 1)); } catch (e) { throw { code: 'json' }; }
    var pos = Array.isArray(j.positionen) ? j.positionen : Array.isArray(j.items) ? j.items : [];
    return {
      gericht: String(j.gericht || '').slice(0, 80),
      sicherheit: ['hoch', 'mittel', 'niedrig'].indexOf(j.sicherheit) >= 0 ? j.sicherheit : '',
      hinweis: String(j.hinweis || '').slice(0, 300),
      positionen: pos.map(function (p) {
        return {
          name: String(p.name || 'Unbekannt').slice(0, 60),
          menge: Math.max(0, r0(zahl(p.menge_g != null ? p.menge_g : p.menge))),
          kcal: Math.max(0, r0(zahl(p.kcal))),
          eiweiss: Math.max(0, r1(zahl(p.eiweiss))),
          kh: Math.max(0, r1(zahl(p.kh != null ? p.kh : p.kohlenhydrate))),
          fett: Math.max(0, r1(zahl(p.fett)))
        };
      }).filter(function (p) { return p.kcal > 0 || p.menge > 0; })
    };
  }

  function analysieren() {
    var notiz = $('#foto-notiz');
    if (notiz) A.notiz = notiz.value.trim();
    A.laeuft = true; A.fehler = '';
    A.abbruch = window.AbortController ? new AbortController() : null;
    neuRender();
    var inhalt = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: A.bild.split(',')[1] } },
      { type: 'text', text: FOTO_PROMPT + (A.notiz ? '\n\nZusatzinfo vom Nutzer: ' + A.notiz : '') }
    ];
    var meinA = A;
    claudeAnfrage(inhalt, 1500, A.abbruch && A.abbruch.signal).then(function (text) {
      if (meinA !== A) return;
      A.analyse = analyseLesen(text);
      A.laeuft = false;
      neuRender();
    }).catch(function (e) {
      if (meinA !== A) return;
      A.laeuft = false;
      A.fehler = e && e.code === 'abbruch' ? '' : fehlerText(e);
      neuRender();
    });
  }

  function analyseAusFormular() {
    $$('.position').forEach(function (el) {
      var p = A.analyse.positionen[+el.dataset.i];
      if (!p) return;
      p.name = $('[data-feld="name"]', el).value.trim() || 'Unbekannt';
      ['menge', 'kcal', 'eiweiss', 'kh', 'fett'].forEach(function (f) {
        var v = zahl($('[data-feld="' + f + '"]', el).value);
        p[f] = v == null ? 0 : Math.max(0, f === 'menge' || f === 'kcal' ? r0(v) : r1(v));
      });
    });
  }

  /* ----- Suche ----- */
  function zuletztGegessen() {
    var gesehen = {}, liste = [];
    S.eintraege.slice().sort(function (a, b) { return (b.erstellt || 0) - (a.erstellt || 0); }).forEach(function (x) {
      var key = normal(x.name);
      if (gesehen[key] || !x.menge) return;
      gesehen[key] = true;
      var f = 100 / x.menge;
      liste.push({ n: x.name, k: r0(x.kcal * f), e: r1(x.eiweiss * f), c: r1(x.kh * f), f: r1(x.fett * f), p: ['wie zuletzt', x.menge], q: 'zuletzt' });
    });
    return liste;
  }
  function alleLebensmittel() {
    return S.eigene.map(function (x) { return Object.assign({ q: 'eigen' }, x); })
      .concat(zuletztGegessen())
      .concat((window.LEBENSMITTEL || []).map(function (x) { return Object.assign({ q: 'db' }, x); }));
  }
  function sucheTreffer(text) {
    var woerter = normal(text).split(/\s+/).filter(Boolean);
    var alle = alleLebensmittel();
    if (!woerter.length) return alle.filter(function (x) { return x.q !== 'db'; }).slice(0, 12);
    var gesehen = {};
    return alle.filter(function (x) {
      var n = normal(x.n);
      if (gesehen[n]) return false;
      var ok = woerter.every(function (w) { return n.indexOf(w) >= 0; });
      if (ok) gesehen[n] = true;
      return ok;
    }).sort(function (a, b) {
      var w = woerter[0], an = normal(a.n).indexOf(w) === 0 ? 0 : 1, bn = normal(b.n).indexOf(w) === 0 ? 0 : 1;
      return an - bn;
    }).slice(0, 30);
  }

  function sucheHtml() {
    if (A.auswahl) return auswahlHtml();
    var h = '<input type="search" id="such-feld" placeholder="z. B. Haferflocken, Banane, Skyr" value="' + esc(A.suche) + '" autocomplete="off">';
    h += '<div id="such-ergebnis" style="margin-top:8px">' + sucheListeHtml() + '</div>';
    return h;
  }
  function trefferZeile(x, i, quelle) {
    var marke = { eigen: 'Eigenes', zuletzt: 'Zuletzt', off: 'Produkt' }[x.q] || '';
    return '<li><button data-act="waehlen" data-quelle="' + quelle + '" data-i="' + i + '"><div><div class="name">' + esc(x.n) + '</div>' +
      '<div class="details">' + fmt(x.k) + ' kcal · E ' + fmt(x.e, x.e < 10 && x.e % 1 ? 1 : 0) + ' g pro 100 g' + (x.p && x.q !== 'zuletzt' ? ' · ' + esc(x.p[0]) + ' ' + fmt(x.p[1]) + ' g' : '') + '</div></div>' +
      (marke ? '<span class="marke">' + marke + '</span>' : '') + '</button></li>';
  }
  function sucheListeHtml() {
    A.trefferListe = sucheTreffer(A.suche);
    var h = '';
    if (!A.suche.trim() && A.trefferListe.length) h += '<p class="leise klein" style="margin:4px 0">Zuletzt gegessen und eigene Lebensmittel</p>';
    if (A.trefferListe.length) {
      h += '<ul class="treffer">' + A.trefferListe.map(function (x, i) { return trefferZeile(x, i, 'lokal'); }).join('') + '</ul>';
    } else if (A.suche.trim()) {
      h += '<p class="leer">Nichts in der eingebauten Liste gefunden.</p>';
    } else {
      h += '<p class="leer">Tippe ein Lebensmittel ein. Fertigprodukte findest du über die Online-Suche.</p>';
    }
    if (A.suche.trim().length >= 2) {
      if (A.offLaeuft) h += '<div class="laden" style="margin-top:10px"><div class="spinner"></div>Suche Produkte online …</div>';
      else if (A.off && A.off.text === A.suche.trim()) {
        h += A.off.fehler ? '<div class="hinweis fehler" style="margin-top:10px">' + esc(A.off.fehler) + '</div>'
          : A.off.liste.length ? '<p class="leise klein" style="margin:14px 0 4px">Produkte (Open Food Facts)</p><ul class="treffer">' +
            A.off.liste.map(function (x, i) { return trefferZeile(x, i, 'off'); }).join('') + '</ul>'
          : '<p class="leer">Online keine passenden Produkte gefunden.</p>';
        if (!A.off.fehler && A.off.fehlend >= 2) {
          h += '<div class="hinweis" style="margin-top:10px">Einige Produkte konnten gerade nicht geladen werden (Open Food Facts begrenzt die Anfragen). ' +
            'Warte kurz und tippe dann auf „Nochmal suchen“.</div><button class="knopf zweit" data-act="off-suche">Nochmal suchen</button>';
        }
      } else {
        h += '<div class="knoepfe"><button class="knopf zweit" data-act="off-suche">„' + esc(A.suche.trim()) + '“ online suchen (Fertigprodukte)</button></div>';
      }
    }
    h += '<div class="knoepfe"><button class="knopf-text" data-act="modus" data-modus="manuell">Nicht dabei? Von Hand eintragen</button></div>';
    return h;
  }

  var OFF_CACHE = {}; // bereits geladene Produkte (Barcode → Nährwerte)

  function offSuchen() {
    var text = A.suche.trim();
    A.offLaeuft = true;
    $('#such-ergebnis').innerHTML = sucheListeHtml();
    // 1. Schnelle Suche (search.openfoodfacts.org) findet passende Produkte,
    // 2. die Nährwerte kommen je Produkt über die Produkt-Schnittstelle.
    var suche = function (filter) {
      var url = 'https://search.openfoodfacts.org/search?page_size=12&langs=de&sort_by=-unique_scans_n' +
        '&fields=code,product_name,product_name_de,brands,serving_quantity&q=' + encodeURIComponent(text + filter);
      return fetch(url).then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); }).then(function (j) {
        return (j.hits || []).filter(function (h) { return h.code && (h.product_name_de || h.product_name); });
      });
    };
    var meinA = A;
    var fehlend = 0;
    // Zuerst in Deutschland verkaufte Produkte, bei wenigen Treffern weltweit
    suche(' countries:"en:germany"').catch(function () { return []; }).then(function (hits) {
      return hits.length >= 4 ? hits : suche('').then(function (welt) {
        var codes = hits.map(function (h) { return h.code; });
        return hits.concat(welt.filter(function (h) { return codes.indexOf(h.code) < 0; })).slice(0, 12);
      });
    }).then(function (hits) {
      fehlend = 0;
      return Promise.all(hits.slice(0, 10).map(function (h) {
        if (OFF_CACHE[h.code]) return { h: h, p: OFF_CACHE[h.code] };
        return fetch('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(h.code) + '.json?fields=nutriments,serving_quantity')
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            if (!d || !d.product) return null;
            OFF_CACHE[h.code] = d.product;
            return { h: h, p: d.product };
          })
          .catch(function () { fehlend++; return null; });
      }));
    }).then(function (paare) {
      var gesehen = {};
      var liste = paare.filter(Boolean).map(function (x) {
        // Unplausible Einträge (kcal passen nicht zu den Makros) sortiert die Umwandlung aus
        var lm = lebensmittelAusProdukt(x.h.product_name_de || x.h.product_name, x.h.brands, x.p.nutriments,
          x.p.serving_quantity != null ? x.p.serving_quantity : x.h.serving_quantity);
        if (!lm || gesehen[normal(lm.n)]) return null;
        gesehen[normal(lm.n)] = true;
        return lm;
      }).filter(Boolean);
      if (meinA !== A) return;
      A.off = { text: text, liste: liste, fehlend: fehlend };
    }).catch(function () {
      if (meinA !== A) return;
      A.off = { text: text, liste: [], fehler: 'Die Online-Suche ist gerade nicht erreichbar. Prüfe die Internetverbindung.' };
    }).then(function () {
      if (meinA !== A) return;
      A.offLaeuft = false;
      var el = $('#such-ergebnis');
      if (el) el.innerHTML = sucheListeHtml();
    });
  }

  function auswahlHtml() {
    var x = A.auswahl;
    if (A.menge == null) A.menge = x.p ? x.p[1] : 100;
    var h = '<div class="auswahl-kopf"><div><h3 style="margin:0">' + esc(x.n) + '</h3><div class="leise klein">' + fmt(x.k) + ' kcal pro 100 g</div></div>' +
      '<button class="knopf-text" data-act="auswahl-zurueck">Ändern</button></div>';
    h += '<label class="feld"><span>Menge in Gramm</span><input type="text" inputmode="decimal" id="menge-feld" value="' + fmtEin(A.menge) + '"></label>';
    var vorschlaege = [];
    if (x.p) vorschlaege.push([x.p[1], (x.q === 'zuletzt' ? 'Wie zuletzt' : '1 ' + x.p[0]) + ' (' + fmt(x.p[1]) + ' g)']);
    if (x.p && x.q !== 'zuletzt') vorschlaege.push([x.p[1] * 2, '2 × ' + x.p[0]]);
    [50, 100, 150, 200, 250].forEach(function (g) {
      if (!vorschlaege.some(function (v) { return v[0] === g; })) vorschlaege.push([g, g + ' g']);
    });
    h += '<div class="chips">' + vorschlaege.map(function (v) { return '<button data-act="menge" data-g="' + v[0] + '">' + esc(v[1]) + '</button>'; }).join('') + '</div>';
    h += '<div class="ergebnis-werte" id="auswahl-werte">' + auswahlWerteHtml() + '</div>';
    h += '<button class="knopf" data-act="auswahl-speichern">Eintragen</button>';
    return h;
  }
  function auswahlWerte() {
    var x = A.auswahl, f = (A.menge || 0) / 100;
    return { kcal: r0(x.k * f), eiweiss: r1(x.e * f), kh: r1(x.c * f), fett: r1(x.f * f) };
  }
  function auswahlWerteHtml() {
    var w = auswahlWerte();
    return '<div><b>' + fmt(w.kcal) + '</b><span>kcal</span></div><div><b>' + fmt(w.eiweiss, 1) + '</b><span>Eiweiß g</span></div>' +
      '<div><b>' + fmt(w.kh, 1) + '</b><span>KH g</span></div><div><b>' + fmt(w.fett, 1) + '</b><span>Fett g</span></div>';
  }

  /* ----- Von Hand ----- */
  function manuellHtml() {
    return '<label class="feld"><span>Was hast du gegessen?</span><input type="text" id="m-name" placeholder="z. B. Protein-Shake"></label>' +
      '<label class="feld"><span>Menge in Gramm (optional)</span><input type="text" inputmode="decimal" id="m-menge" placeholder="z. B. 300"></label>' +
      '<div class="reihe"><label class="feld"><span>Kalorien (kcal)</span><input type="text" inputmode="decimal" id="m-kcal"></label>' +
      '<label class="feld"><span>Eiweiß (g)</span><input type="text" inputmode="decimal" id="m-eiweiss"></label></div>' +
      '<div class="reihe"><label class="feld"><span>Kohlenhydrate (g)</span><input type="text" inputmode="decimal" id="m-kh"></label>' +
      '<label class="feld"><span>Fett (g)</span><input type="text" inputmode="decimal" id="m-fett"></label></div>' +
      '<label class="schalter"><span>Als eigenes Lebensmittel merken<br><span class="leise klein">Dann findest du es später in der Suche (Menge nötig).</span></span><input type="checkbox" id="m-merken"></label>' +
      '<button class="knopf" data-act="manuell-speichern">Eintragen</button>';
  }

  function eintragNeu(w) {
    var x = {
      id: id('e_'), datum: A.datum, mahlzeit: A.mahlzeit, name: w.name, menge: w.menge || 0,
      kcal: r0(w.kcal), eiweiss: r1(w.eiweiss), kh: r1(w.kh), fett: r1(w.fett),
      quelle: w.quelle, erstellt: Date.now()
    };
    if (w.bild) x.bild = w.bild;
    S.eintraege.push(x);
    return x;
  }

  function nachDemSpeichern(text) {
    if (!speichernEintraege()) return;
    var datum = A.datum;
    sheetZu();
    S.tab = 'heute';
    S.tag = datum;
    render();
    toast(text);
  }

  /* ---------- Eintrag bearbeiten ---------- */
  var B = null;
  function bearbeitenOeffnen(eid) {
    var x = S.eintraege.find(function (e) { return e.id === eid; });
    if (!x) return;
    B = { id: eid, basis: { menge: x.menge, kcal: x.kcal, eiweiss: x.eiweiss, kh: x.kh, fett: x.fett } };
    var h = (x.bild ? '<img class="foto-vorschau" style="max-height:140px;width:140px" src="' + esc(x.bild) + '" alt="">' : '') +
      '<label class="feld"><span>Name</span><input type="text" id="b-name" value="' + esc(x.name) + '"></label>' +
      '<label class="feld"><span>Menge in Gramm' + (x.menge ? ' (Werte rechnen mit)' : '') + '</span><input type="text" inputmode="decimal" id="b-menge" value="' + fmtEin(x.menge || '') + '"></label>' +
      '<div class="reihe"><label class="feld"><span>Kalorien (kcal)</span><input type="text" inputmode="decimal" id="b-kcal" value="' + fmtEin(x.kcal) + '"></label>' +
      '<label class="feld"><span>Eiweiß (g)</span><input type="text" inputmode="decimal" id="b-eiweiss" value="' + fmtEin(x.eiweiss) + '"></label></div>' +
      '<div class="reihe"><label class="feld"><span>Kohlenhydrate (g)</span><input type="text" inputmode="decimal" id="b-kh" value="' + fmtEin(x.kh) + '"></label>' +
      '<label class="feld"><span>Fett (g)</span><input type="text" inputmode="decimal" id="b-fett" value="' + fmtEin(x.fett) + '"></label></div>' +
      '<div class="reihe"><label class="feld"><span>Mahlzeit</span><select id="b-mahlzeit">' + MAHLZEITEN.map(function (m) {
        return '<option value="' + m[0] + '"' + (m[0] === x.mahlzeit ? ' selected' : '') + '>' + m[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label class="feld"><span>Datum</span><input type="date" id="b-datum" value="' + esc(x.datum) + '"></label></div>' +
      '<div class="knoepfe"><button class="knopf" data-act="b-speichern">Speichern</button>' +
      (x.datum !== heute() ? '<button class="knopf zweit" data-act="b-kopie">Heute nochmal essen</button>' : '<button class="knopf zweit" data-act="b-kopie">Nochmal eintragen</button>') +
      '<button class="knopf gefahr" data-act="b-loeschen">Löschen</button></div>';
    sheetAuf('Eintrag', h);
  }

  /* ---------- Verlauf ---------- */
  function viewVerlauf() {
    var n = S.verlaufTage, h0 = heute();
    var tage = [];
    for (var i = n - 1; i >= 0; i--) tage.push(plusTage(h0, -i));
    var proTag = tage.map(function (t) { var l = eintraegeAm(t); return { tag: t, n: l.length, s: summe(l) }; });
    // Der laufende Tag ist noch nicht vorbei und zählt nicht zum Durchschnitt
    var mitDaten = proTag.filter(function (d) { return d.n > 0 && d.tag !== h0; });
    if (!mitDaten.length) mitDaten = proTag.filter(function (d) { return d.n > 0; });
    var ohneHeute = mitDaten.every(function (d) { return d.tag !== h0; }) && proTag.some(function (d) { return d.tag === h0 && d.n > 0; });
    var z = ziele();
    var h = '<div class="segment">' + [[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage']].map(function (o) {
      return '<button data-act="verlauf" data-n="' + o[0] + '" class="' + (n === o[0] ? 'aktiv' : '') + '">' + o[1] + '</button>';
    }).join('') + '</div>';

    var schnitt = mitDaten.length ? summe(mitDaten.map(function (d) { return d.s; })) : null;
    var t = mitDaten.length || 1;
    h += '<div class="karte"><div class="karte-kopf"><h3>Ø pro Tag</h3><span class="leise klein">' + mitDaten.length + ' Tage erfasst' + (ohneHeute ? ', ohne heute' : '') + '</span></div>';
    if (schnitt) {
      h += '<div class="kennzahlen" style="grid-template-columns:repeat(4,1fr);margin-top:4px">' +
        '<div><b>' + fmt(schnitt.kcal / t) + '</b><span>kcal</span></div>' +
        '<div><b>' + fmt(schnitt.eiweiss / t) + '</b><span>Eiweiß g</span></div>' +
        '<div><b>' + fmt(schnitt.kh / t) + '</b><span>KH g</span></div>' +
        '<div><b>' + fmt(schnitt.fett / t) + '</b><span>Fett g</span></div></div>';
      if (z) {
        var diff = schnitt.kcal / t - z.kcal;
        var bilanz = z.tdee ? schnitt.kcal / t - z.tdee : null;
        h += '<p class="leise klein" style="margin:10px 0 0">' +
          (Math.abs(diff) < 50 ? 'Du liegst genau bei deinem Ziel.' : 'Im Schnitt ' + fmt(Math.abs(diff)) + ' kcal ' + (diff > 0 ? 'über' : 'unter') + ' deinem Ziel von ' + fmt(z.kcal) + ' kcal.') +
          (bilanz != null ? ' Gegenüber deinem Verbrauch (' + fmt(z.tdee) + ' kcal) entspricht das etwa ' + (bilanz > 0 ? '+' : '−') + fmt(Math.abs(bilanz * 7 / 7700), 2) + ' kg pro Woche.' : '') + '</p>';
      }
    } else {
      h += '<p class="leer">Noch keine Einträge in diesem Zeitraum.</p>';
    }
    h += '</div>';

    h += '<div class="karte"><h3>Kalorien</h3>' + balkenDiagramm(proTag, z && z.kcal, 'kcal') +
      '<div class="legende"><span><i style="background:var(--akzent)"></i>gegessen</span>' + (z ? '<span><i style="background:var(--text2)"></i>Ziel ' + fmt(z.kcal) + '</span>' : '') +
      '<span><i style="background:var(--gefahr)"></i>über Ziel</span></div></div>';
    h += '<div class="karte"><h3>Eiweiß</h3>' + balkenDiagramm(proTag, z && z.eiweiss, 'eiweiss') +
      (z ? '<div class="legende"><span><i style="background:var(--text2)"></i>Ziel ' + fmt(z.eiweiss) + ' g</span></div>' : '') + '</div>';

    h += '<div class="karte"><h3>Tage</h3><ul class="tage-liste">' + proTag.slice().reverse().map(function (d) {
      var farbe = !d.n ? 'var(--flaeche2)' : !z ? 'var(--akzent)' : Math.abs(d.s.kcal - z.kcal) <= z.kcal * 0.1 ? 'var(--gut)' : d.s.kcal > z.kcal ? 'var(--gefahr)' : 'var(--fett)';
      return '<li><button data-act="zum-tag" data-tag="' + d.tag + '"><span><span class="ampel" style="background:' + farbe + '"></span>' + esc(tagName(d.tag)) + '</span>' +
        '<span class="leise zahl">' + (d.n ? fmt(d.s.kcal) + ' kcal · ' + fmt(d.s.eiweiss) + ' g E' : '–') + '</span></button></li>';
    }).join('') + '</ul><div class="legende"><span><span class="ampel" style="background:var(--gut)"></span>im Ziel (±10 %)</span><span><span class="ampel" style="background:var(--fett)"></span>darunter</span><span><span class="ampel" style="background:var(--gefahr)"></span>darüber</span></div></div>';
    return h;
  }

  function balkenDiagramm(proTag, ziel, feld) {
    var W = 320, H = 150, L = 30, U = 18, O = 8;
    var werte = proTag.map(function (d) { return d.s[feld]; });
    var max = Math.max.apply(null, werte.concat([ziel || 0, feld === 'kcal' ? 500 : 50])) * 1.12;
    var n = proTag.length, breite = (W - L - 4) / n;
    var y = function (v) { return O + (H - O - U) * (1 - v / max); };
    var s = '<svg class="diagramm" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (feld === 'kcal' ? 'Kalorien' : 'Eiweiß') + ' pro Tag">';
    var schritt = feld === 'kcal' ? (max > 3500 ? 1000 : 500) : (max > 250 ? 100 : 50);
    for (var g = 0; g <= max; g += schritt) {
      s += '<line class="achse" x1="' + L + '" x2="' + W + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '" opacity="' + (g ? .5 : 1) + '"/>' +
        '<text x="' + (L - 4) + '" y="' + (y(g) + 3).toFixed(1) + '" text-anchor="end">' + (g >= 1000 ? (g / 1000) + 'k' : g) + '</text>';
    }
    proTag.forEach(function (d, i) {
      var v = d.s[feld], x = L + 2 + i * breite + breite * 0.15, bw = breite * 0.7;
      var klasse = !d.n ? 'leer' : ziel && feld === 'kcal' && v > ziel * 1.1 ? 'ueber' : '';
      var hoehe = d.n ? Math.max(1.5, y(0) - y(v)) : 3;
      s += '<rect class="bar ' + klasse + '" x="' + x.toFixed(1) + '" y="' + (y(0) - hoehe).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hoehe.toFixed(1) + '" rx="2"><title>' +
        esc(tagName(d.tag)) + ': ' + fmt(v) + (feld === 'kcal' ? ' kcal' : ' g') + '</title></rect>';
      var zeigen = n <= 7 || (n <= 14 ? i % 2 === (n - 1) % 2 : i % 5 === (n - 1) % 5);
      if (zeigen) {
        var lab = n <= 7 ? WT[parseDatum(d.tag).getDay()] : kurzDatum(d.tag);
        var lx = x + bw / 2, anker = lx > W - 16 ? 'end' : 'middle';
        s += '<text x="' + (anker === 'end' ? W : lx).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="' + anker + '">' + lab + '</text>';
      }
    });
    if (ziel) s += '<line class="ziel" x1="' + L + '" x2="' + W + '" y1="' + y(ziel).toFixed(1) + '" y2="' + y(ziel).toFixed(1) + '"/>';
    return s + '</svg>';
  }

  /* ---------- Gewicht ---------- */
  function gewichtSortiert() { return S.gewicht.slice().sort(function (a, b) { return a.datum < b.datum ? -1 : 1; }); }

  function viewGewicht() {
    var liste = gewichtSortiert();
    var akt = aktuellesGewicht();
    var h = '<div class="karte"><h3>Gewicht eintragen</h3><div class="reihe"><label class="feld"><span>Gewicht (kg)</span>' +
      '<input type="text" inputmode="decimal" id="g-kg" placeholder="' + (akt ? fmtEin(akt) : 'z. B. 80,5') + '"></label>' +
      '<label class="feld"><span>Datum</span><input type="date" id="g-datum" value="' + heute() + '" max="' + heute() + '"></label></div>' +
      '<button class="knopf" data-act="g-speichern">Speichern</button>' +
      '<p class="leise klein" style="margin:10px 0 0">Am besten morgens nach dem Aufstehen wiegen. Dein aktuelles Gewicht fließt automatisch in die Kalorienberechnung ein.</p></div>';

    if (liste.length) {
      var erst = liste[0], letzt = liste[liste.length - 1];
      var diff = letzt.kg - erst.kg;
      var b = berechne(profilAktuell());
      h += '<div class="karte"><div class="kennzahlen" style="margin-top:0">' +
        '<div><b>' + fmt(letzt.kg, 1) + '</b><span>aktuell kg</span></div>' +
        '<div><b>' + (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmt(Math.abs(diff), 1) + '</b><span>seit ' + kurzDatum(erst.datum) + '</span></div>' +
        '<div><b>' + (b ? fmt(b.bmi, 1) : '–') + '</b><span>BMI</span></div></div>';
      var woche = wochenTrend(liste);
      if (woche != null) {
        h += '<p class="leise klein" style="margin:10px 0 0">Trend: ' + (woche > 0 ? '+' : woche < 0 ? '−' : '±') + fmt(Math.abs(woche), 2) + ' kg pro Woche' +
          (b && S.profil.ziel !== 'halten' ? ', geplant sind ' + (b.wocheKg > 0 ? '+' : '−') + fmt(Math.abs(b.wocheKg), 2) + ' kg pro Woche.' : '.') + '</p>';
      }
      h += '</div>';
      if (liste.length >= 2) {
        h += '<div class="karte"><h3>Verlauf</h3>' + gewichtDiagramm(liste.slice(-60)) +
          '<div class="legende"><span><i style="background:var(--akzent)"></i>Gewicht</span><span><i style="background:var(--eiweiss)"></i>Durchschnitt 7 Tage</span></div></div>';
      }
      h += '<div class="karte"><h3>Einträge</h3><ul class="tage-liste">' + liste.slice().reverse().map(function (g, i, arr) {
        var vor = arr[i + 1];
        var d = vor ? g.kg - vor.kg : null;
        return '<li><button data-act="g-loeschen" data-datum="' + g.datum + '"><span>' + esc(tagName(g.datum)) + '</span><span class="zahl"><b>' + fmt(g.kg, 1) + ' kg</b>' +
          (d != null ? ' <span class="leise">' + (d > 0 ? '+' : d < 0 ? '−' : '±') + fmt(Math.abs(d), 1) + '</span>' : '') + '</span></button></li>';
      }).join('') + '</ul><p class="leise klein" style="margin:8px 0 0">Tippe auf einen Eintrag, um ihn zu löschen.</p></div>';
    } else {
      h += '<div class="karte"><p class="leer">Noch kein Gewicht eingetragen.</p></div>';
    }
    return h;
  }

  // Steigung (kg pro Woche) per linearer Regression über die letzten 28 Tage
  function wochenTrend(liste) {
    var grenze = plusTage(heute(), -28);
    var l = liste.filter(function (g) { return g.datum >= grenze; });
    if (l.length < 3) return null;
    var t0 = parseDatum(l[0].datum).getTime();
    var xs = l.map(function (g) { return (parseDatum(g.datum).getTime() - t0) / 864e5; });
    if (xs[xs.length - 1] < 6) return null;
    var ys = l.map(function (g) { return g.kg; });
    var mx = xs.reduce(function (a, b) { return a + b; }) / xs.length, my = ys.reduce(function (a, b) { return a + b; }) / ys.length;
    var z = 0, nn = 0;
    xs.forEach(function (x, i) { z += (x - mx) * (ys[i] - my); nn += (x - mx) * (x - mx); });
    return nn ? z / nn * 7 : null;
  }

  function gewichtDiagramm(liste) {
    var W = 320, H = 170, L = 34, U = 18, O = 10;
    var t0 = parseDatum(liste[0].datum).getTime(), t1 = parseDatum(liste[liste.length - 1].datum).getTime();
    var spanne = Math.max(1, t1 - t0);
    var kgs = liste.map(function (g) { return g.kg; });
    var min = Math.min.apply(null, kgs), max = Math.max.apply(null, kgs);
    if (max - min < 2) { var m = (max + min) / 2; min = m - 1; max = m + 1; }
    var pad = (max - min) * 0.12; min -= pad; max += pad;
    var x = function (d) { return L + (W - L - 8) * (parseDatum(d).getTime() - t0) / spanne; };
    var y = function (v) { return O + (H - O - U) * (1 - (v - min) / (max - min)); };
    var s = '<svg class="diagramm" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Gewichtsverlauf">';
    var schritt = max - min > 10 ? 5 : max - min > 4 ? 2 : 1;
    for (var g = Math.ceil(min / schritt) * schritt; g <= max; g += schritt) {
      s += '<line class="achse" opacity=".5" x1="' + L + '" x2="' + W + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '"/>' +
        '<text x="' + (L - 4) + '" y="' + (y(g) + 3).toFixed(1) + '" text-anchor="end">' + g + '</text>';
    }
    s += '<text x="' + L + '" y="' + (H - 4) + '">' + kurzDatum(liste[0].datum) + '</text>' +
      '<text x="' + (W - 8) + '" y="' + (H - 4) + '" text-anchor="end">' + kurzDatum(liste[liste.length - 1].datum) + '</text>';
    s += '<polyline class="linie" points="' + liste.map(function (g) { return x(g.datum).toFixed(1) + ',' + y(g.kg).toFixed(1); }).join(' ') + '"/>';
    var trend = liste.map(function (g) {
      var von = plusTage(g.datum, -6);
      var fenster = liste.filter(function (h) { return h.datum >= von && h.datum <= g.datum; });
      var avg = fenster.reduce(function (a, h) { return a + h.kg; }, 0) / fenster.length;
      return x(g.datum).toFixed(1) + ',' + y(avg).toFixed(1);
    });
    if (liste.length >= 4) s += '<polyline class="trend" points="' + trend.join(' ') + '"/>';
    if (liste.length <= 31) liste.forEach(function (g) { s += '<circle class="punkt" cx="' + x(g.datum).toFixed(1) + '" cy="' + y(g.kg).toFixed(1) + '" r="3"><title>' + kurzDatum(g.datum) + ': ' + fmt(g.kg, 1) + ' kg</title></circle>'; });
    return s + '</svg>';
  }

  function gewichtSetzen(datum, kg) {
    var vorhanden = S.gewicht.find(function (g) { return g.datum === datum; });
    if (vorhanden) vorhanden.kg = kg; else S.gewicht.push({ datum: datum, kg: kg });
    speichernGewicht();
    if (S.profil) {
      S.profil.gewicht = aktuellesGewicht();
      schreiben(K.profil, S.profil);
    }
  }

  /* ---------- Profil ---------- */
  function viewProfil() {
    var p = S.profil || {};
    var ziel = p.ziel || 'defizit';
    var h = '<div class="karte"><h3>Deine Daten</h3>' +
      '<div class="segment" id="p-geschlecht">' + [['m', 'Mann'], ['w', 'Frau']].map(function (g) {
        return '<button data-act="p-geschlecht" data-wert="' + g[0] + '" class="' + (p.geschlecht === g[0] ? 'aktiv' : '') + '">' + g[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="reihe3">' +
      '<label class="feld"><span>Alter</span><input type="text" inputmode="numeric" id="p-alter" value="' + esc(p.alter || '') + '" placeholder="Jahre"></label>' +
      '<label class="feld"><span>Größe (cm)</span><input type="text" inputmode="numeric" id="p-groesse" value="' + esc(p.groesse || '') + '" placeholder="180"></label>' +
      '<label class="feld"><span>Gewicht (kg)</span><input type="text" inputmode="decimal" id="p-gewicht" value="' + fmtEin(aktuellesGewicht() || '') + '" placeholder="80"></label>' +
      '</div>' +
      '<label class="feld"><span>Alltag und Sport</span><select id="p-aktivitaet">' + PAL.map(function (a) {
        return '<option value="' + a[0] + '"' + ((p.aktivitaet || 1.55) === a[0] ? ' selected' : '') + '>' + a[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label class="feld"><span>Ziel</span><select id="p-ziel">' + Object.keys(ZIELE).map(function (k) {
        return '<option value="' + k + '"' + (ziel === k ? ' selected' : '') + '>' + ZIELE[k] + '</option>';
      }).join('') + '</select></label>' +
      '<label class="feld" id="p-tempo-feld"' + (ziel === 'halten' ? ' hidden' : '') + '><span>Tempo</span><select id="p-tempo">' + tempoOptionen(ziel, p.tempo || 'normal') + '</select></label>' +
      '<label class="feld"><span>Eiweiß pro kg Körpergewicht (leer = empfohlen)</span><input type="text" inputmode="decimal" id="p-gpk" value="' + fmtEin(p.eiweissProKg || '') + '" placeholder="Empfehlung: ' + fmtEin(EIWEISS_STD[ziel]) + ' g"></label>' +
      '<button class="knopf" data-act="p-speichern">Speichern</button></div>';

    h += '<div class="karte" id="p-ergebnis"></div>';

    var e = p.eigeneZiele || {};
    h += '<div class="karte"><details' + (e.aktiv ? ' open' : '') + '><summary>Eigene Ziele festlegen</summary>' +
      '<label class="schalter"><span>Eigene Werte statt der Berechnung nutzen</span><input type="checkbox" id="e-aktiv"' + (e.aktiv ? ' checked' : '') + '></label>' +
      '<div class="reihe"><label class="feld"><span>Kalorien</span><input type="text" inputmode="numeric" id="e-kcal" value="' + esc(e.kcal || '') + '"></label>' +
      '<label class="feld"><span>Eiweiß (g)</span><input type="text" inputmode="numeric" id="e-eiweiss" value="' + esc(e.eiweiss || '') + '"></label></div>' +
      '<div class="reihe"><label class="feld"><span>Kohlenhydrate (g)</span><input type="text" inputmode="numeric" id="e-kh" value="' + esc(e.kh || '') + '"></label>' +
      '<label class="feld"><span>Fett (g)</span><input type="text" inputmode="numeric" id="e-fett" value="' + esc(e.fett || '') + '"></label></div>' +
      '<p class="leise klein">Leere Felder übernehmen den berechneten Wert.</p>' +
      '<button class="knopf zweit" data-act="e-speichern">Eigene Ziele speichern</button></details></div>';

    var schl = lesen(K.api, null);
    var ausTraining = !schl && apiSchluessel();
    h += '<div class="karte"><details><summary>Foto-Erkennung (Anthropic-Schlüssel)</summary>' +
      (apiSchluessel()
        ? '<p class="leise">Ein Schlüssel ist gespeichert' + (ausTraining ? ' (aus deiner Training-App übernommen)' : '') + ': <b>…' + esc(apiSchluessel().slice(-4)) + '</b></p>' +
          '<div class="knoepfe zwei"><button class="knopf zweit" data-act="api-test">Testen</button><button class="knopf gefahr" data-act="api-weg">Entfernen</button></div>'
        : '<p class="leise klein">Mit eigenem Schlüssel erkennt die App Essen auf Fotos (Modell Claude Sonnet, etwa 1 Cent pro Foto). Erstellen unter console.anthropic.com → API Keys.</p>' +
          '<label class="feld"><span>Schlüssel</span><input type="password" id="api-feld" placeholder="sk-ant-…" autocomplete="off"></label>' +
          '<button class="knopf zweit" data-act="api-speichern">Speichern</button>') +
      '</details></div>';

    var sich = lesen(K.sicherung, null);
    h += '<div class="karte"><details><summary>Sichern und Übertragen</summary>' +
      '<p class="leise klein">Alle Daten liegen nur auf diesem Gerät. Sichere sie ab und zu, z. B. in der Dateien-App oder in Notizen.' +
      (sich ? ' Zuletzt gesichert: ' + esc(tagName(datumStr(new Date(sich)))) + '.' : ' Noch nie gesichert.') + '</p>' +
      '<div class="knoepfe zwei"><button class="knopf zweit" data-act="export-datei">Als Datei sichern</button><button class="knopf zweit" data-act="export-kopie">Als Text kopieren</button></div>' +
      '<label class="feld" style="margin-top:14px"><span>Sicherung einfügen</span><textarea id="import-text" placeholder="Text der Sicherung"></textarea></label>' +
      '<div class="knoepfe zwei"><label class="knopf zweit" for="import-datei">Datei wählen</label><button class="knopf zweit" data-act="import">Zusammenführen</button></div>' +
      '<input class="datei-unsichtbar" type="file" id="import-datei" accept=".json,application/json,text/plain">' +
      '<div class="knoepfe"><button class="knopf gefahr" data-act="alles-loeschen">Alle Daten löschen</button></div>' +
      '</details></div>';
    h += '<p class="leise klein" style="text-align:center">Kalorien · ' + VERSION + ' · Richtwerte, keine medizinische Beratung</p>';
    return h;
  }

  function tempoOptionen(ziel, wahl) {
    if (ziel === 'halten') return '<option value="normal">–</option>';
    return ['sanft', 'normal', 'stark'].map(function (t) {
      return '<option value="' + t + '"' + (wahl === t ? ' selected' : '') + '>' + TEMPO_NAME[ziel][t] + '</option>';
    }).join('');
  }

  function profilAusFormular() {
    var gesch = $('#p-geschlecht .aktiv');
    var groesse = zahl($('#p-groesse').value);
    if (groesse && groesse > 1 && groesse < 2.5) groesse = groesse * 100; // 1,80 m → 180 cm
    return {
      geschlecht: gesch ? gesch.dataset.wert : null,
      alter: r0(zahl($('#p-alter').value)) || null,
      groesse: r0(groesse) || null,
      gewicht: r1(zahl($('#p-gewicht').value)) || null,
      aktivitaet: zahl($('#p-aktivitaet').value) || 1.55,
      ziel: $('#p-ziel').value,
      tempo: $('#p-tempo').value || 'normal',
      eiweissProKg: zahl($('#p-gpk').value) || null,
      eigeneZiele: S.profil && S.profil.eigeneZiele || null
    };
  }

  function profilFehler(p) {
    if (!p.geschlecht) return 'Bitte Mann oder Frau wählen (für die Grundumsatz-Formel).';
    if (!p.alter || p.alter < 14 || p.alter > 100) return 'Bitte ein Alter zwischen 14 und 100 eintragen.';
    if (!p.groesse || p.groesse < 120 || p.groesse > 230) return 'Bitte die Größe in Zentimetern eintragen (120–230).';
    if (!p.gewicht || p.gewicht < 35 || p.gewicht > 300) return 'Bitte das Gewicht in Kilogramm eintragen (35–300).';
    if (p.eiweissProKg && (p.eiweissProKg < 0.6 || p.eiweissProKg > 3.5)) return 'Eiweiß pro kg bitte zwischen 0,6 und 3,5 g.';
    return '';
  }

  // Zeigt die Berechnung live, auch bevor gespeichert wird
  function profilVorschau() {
    var el = $('#p-ergebnis');
    if (!el) return;
    var p = profilAusFormular();
    if (profilFehler(p)) {
      el.innerHTML = '<h3>Deine Berechnung</h3><p class="leer">Fülle Geschlecht, Alter, Größe und Gewicht aus. Dann erscheinen hier dein Verbrauch und deine Ziele.</p>';
      return;
    }
    var b = berechne(p);
    var vergleich = [['defizit', 'Defizit'], ['halten', 'Halten'], ['aufbau', 'Aufbau']].map(function (z) {
      return [z, berechne(p, z[0], z[0] === p.ziel ? p.tempo : 'normal')];
    });

    var h = '<h3>Deine Berechnung</h3>' +
      '<div class="reihe" style="margin-bottom:12px"><div><div class="leise klein">Grundumsatz</div><div class="gross-zahl" style="font-size:24px">' + fmt(b.bmr) + ' <span class="leise klein">kcal</span></div></div>' +
      '<div><div class="leise klein">Gesamtverbrauch pro Tag</div><div class="gross-zahl" style="font-size:24px">' + fmt(b.tdee) + ' <span class="leise klein">kcal</span></div></div></div>' +
      '<div class="hinweis"><div class="leise klein">Dein Tagesziel · ' + esc(ZIELE[b.ziel]) + '</div><div class="gross-zahl">' + fmt(b.kcal) + ' kcal</div>' +
      '<div class="zahl" style="margin-top:4px">Eiweiß <b>' + fmt(b.eiweiss) + ' g</b> · KH <b>' + fmt(b.kh) + ' g</b> · Fett <b>' + fmt(b.fett) + ' g</b></div>' +
      '<div class="leise klein" style="margin-top:6px">' + (b.ziel === 'halten' ? 'Damit hältst du dein Gewicht.' :
        (b.delta < 0 ? 'Defizit ' : 'Überschuss ') + fmt(Math.round(Math.abs(b.delta) / 10) * 10) + ' kcal pro Tag → etwa ' + (b.wocheKg > 0 ? '+' : '−') + fmt(Math.abs(b.wocheKg), 2) + ' kg pro Woche, ' +
        (b.wocheKg > 0 ? '+' : '−') + fmt(Math.abs(b.wocheKg * 4.345), 1) + ' kg pro Monat.') + ' Eiweiß: ' + fmt(b.gpk, 1) + ' g pro kg.</div>' +
      (b.hinweis ? '<div class="klein" style="margin-top:6px;color:var(--gefahr)">' + esc(b.hinweis) + '</div>' : '') + '</div>';
    h += '<table class="ziel-tabelle"><tr><th>Ziel</th><th>kcal</th><th>Eiweiß</th><th>KH</th><th>Fett</th><th>pro Woche</th></tr>' +
      vergleich.map(function (v) {
        var r = v[1];
        return '<tr class="' + (v[0][0] === b.ziel ? 'gewaehlt' : '') + '"><td>' + v[0][1] + '</td><td>' + fmt(r.kcal) + '</td><td>' + fmt(r.eiweiss) + ' g</td><td>' + fmt(r.kh) + ' g</td><td>' + fmt(r.fett) + ' g</td><td>' +
          (Math.abs(r.wocheKg) < 0.01 ? '±0' : (r.wocheKg > 0 ? '+' : '−') + fmt(Math.abs(r.wocheKg), 2)) + ' kg</td></tr>';
      }).join('') + '</table>';
    h += '<p class="leise klein" style="margin:10px 0 0">BMI ' + fmt(b.bmi, 1) + ' · Berechnet mit der Mifflin-St-Jeor-Formel. Das sind Richtwerte: Beobachte 2–3 Wochen dein Gewicht und passe die Kalorien dann um 100–200 kcal an.</p>';
    if (S.profil && S.profil.eigeneZiele && S.profil.eigeneZiele.aktiv) h += '<p class="klein" style="color:var(--akzent);margin:8px 0 0">Hinweis: Du nutzt gerade eigene Ziele (siehe unten).</p>';
    el.innerHTML = h;
  }

  /* ---------- Sichern ---------- */
  function exportDaten() {
    return JSON.stringify({ app: 'kalorien', version: 1, erstellt: new Date().toISOString(), profil: S.profil, eintraege: S.eintraege, gewicht: S.gewicht, eigene: S.eigene });
  }
  function importieren(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { toast('Das ist keine gültige Sicherung.'); return; }
    if (!j || j.app !== 'kalorien') { toast('Das ist keine Sicherung dieser App.'); return; }
    var ids = {};
    S.eintraege.forEach(function (x) { ids[x.id] = true; });
    var neu = 0;
    (j.eintraege || []).forEach(function (x) { if (x && x.id && !ids[x.id]) { S.eintraege.push(x); neu++; } });
    var gTage = {};
    S.gewicht.forEach(function (g) { gTage[g.datum] = true; });
    (j.gewicht || []).forEach(function (g) { if (g && g.datum && !gTage[g.datum]) S.gewicht.push(g); });
    var eNamen = {};
    S.eigene.forEach(function (x) { eNamen[normal(x.n)] = true; });
    (j.eigene || []).forEach(function (x) { if (x && x.n && !eNamen[normal(x.n)]) S.eigene.push(x); });
    if (!S.profil && j.profil) S.profil = j.profil;
    speichernEintraege(); speichernGewicht(); schreiben(K.eigene, S.eigene); schreiben(K.profil, S.profil);
    render();
    toast(neu + ' Einträge übernommen.');
  }

  /* ---------- Ereignisse ---------- */
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act], [data-tab]');
    if (!el) return;
    var act = el.dataset.act;
    if (!act && el.dataset.tab) { S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); return; }
    var fn = AKTIONEN[act];
    if (fn) { ev.preventDefault(); fn(el); }
  });

  var AKTIONEN = {
    'tab': function (el) { S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
    'tag': function (el) { S.tag = plusTage(S.tag, +el.dataset.n); render(); },
    'tag-heute': function () { S.tag = heute(); render(); },
    'zum-tag': function (el) { S.tag = el.dataset.tag; S.tab = 'heute'; render(); window.scrollTo(0, 0); },
    'verlauf': function (el) { S.verlaufTage = +el.dataset.n; render(); },
    'sheet-zu': sheetZu,
    'neu': function (el) { neuOeffnen(el.dataset.modus, el.dataset.mahlzeit); },
    'modus': function (el) { A.modus = el.dataset.modus; A.fehler = ''; neuRender(); },
    'mahlzeit': function (el) {
      if (A.analyse) analyseAusFormular();
      A.mahlzeit = el.dataset.mahlzeit;
      if (A.modus === 'manuell') { // Eingaben behalten
        $$('.chips [data-act="mahlzeit"]').forEach(function (b) { b.classList.toggle('aktiv', b === el); });
        return;
      }
      neuRender();
    },

    // Foto
    'foto-neu': function () { A.bild = null; A.thumb = null; A.analyse = null; A.fehler = ''; A.claudeApp = false; neuRender(); },
    'analysieren': analysieren,
    'foto-abbrechen': function () { if (A.abbruch) A.abbruch.abort(); },
    'api-speichern-foto': function () {
      var v = ($('#api-neu').value || '').trim();
      if (!/^sk-ant-/.test(v)) { toast('Der Schlüssel beginnt mit „sk-ant-“.'); return; }
      schreiben(K.api, v);
      analysieren();
    },
    'claude-app': function () {
      var notiz = $('#foto-notiz');
      if (notiz) A.notiz = notiz.value.trim();
      A.claudeApp = true; A.fehler = ''; neuRender();
    },
    'claude-app-zurueck': function () { A.claudeApp = false; neuRender(); },
    'prompt-kopieren': function () {
      kopieren(anweisungText(), 'Anweisung kopiert. Jetzt in der Claude-App mit dem Foto einfügen.');
    },
    // Foto und Anweisung zusammen über das Teilen-Menü an die Claude-App
    'an-claude-teilen': function () {
      var datei = fotoDatei();
      navigator.share({ files: [datei], text: anweisungText() }).then(function () {
        toast('Gesendet. Kopiere danach Claudes Antwort hierher.');
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        toast('Teilen ging nicht. Nimm „Foto und Anweisung kopieren“.');
      });
    },
    // Foto und Anweisung zusammen in die Zwischenablage (Bild + Text)
    'foto-prompt-kopieren': function () {
      var text = anweisungText();
      if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) {
        kopieren(text, 'Nur die Anweisung wurde kopiert. Häng das Foto in Claude selbst an.');
        return;
      }
      // Promise direkt übergeben, damit Safari die Tipp-Geste anerkennt
      var png = new Promise(function (ok, fehler) {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement('canvas');
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          c.toBlob(function (b) { b ? ok(b) : fehler(new Error('png')); }, 'image/png');
        };
        img.onerror = fehler;
        img.src = A.bild;
      });
      var eintrag;
      try {
        eintrag = new ClipboardItem({ 'image/png': png, 'text/plain': new Blob([text], { type: 'text/plain' }) });
      } catch (e) { eintrag = null; }
      if (!eintrag) { kopieren(text, 'Nur die Anweisung wurde kopiert. Häng das Foto in Claude selbst an.'); return; }
      navigator.clipboard.write([eintrag]).then(function () {
        toast('Foto und Anweisung kopiert. Jetzt in der Claude-App einfügen.');
      }).catch(function () {
        kopieren(text, 'Das Foto ließ sich nicht kopieren, nur die Anweisung. Häng das Foto in Claude selbst an.');
      });
    },
    'antwort-uebernehmen': function () {
      var t = $('#claude-antwort').value;
      try { A.analyse = analyseLesen(t); A.fehler = ''; A.claudeApp = false; }
      catch (e) { A.fehler = 'In der Antwort wurde kein passender JSON-Block gefunden. Bitte die ganze Antwort von Claude einfügen.'; }
      neuRender();
    },
    'pos-weg': function (el) { analyseAusFormular(); A.analyse.positionen.splice(+el.dataset.i, 1); neuRender(); },
    'pos-neu': function () { analyseAusFormular(); A.analyse.positionen.push({ name: '', menge: 0, kcal: 0, eiweiss: 0, kh: 0, fett: 0 }); neuRender(); },
    'analyse-speichern': function () {
      analyseAusFormular();
      var pos = A.analyse.positionen.filter(function (p) { return p.kcal > 0 || p.menge > 0; });
      if (!pos.length) { toast('Keine Position mit Werten.'); return; }
      pos.forEach(function (p) {
        eintragNeu({ name: p.name, menge: p.menge, kcal: p.kcal, eiweiss: p.eiweiss, kh: p.kh, fett: p.fett, quelle: 'foto', bild: A.thumb });
      });
      var s = summe(pos);
      nachDemSpeichern(fmt(s.kcal) + ' kcal eingetragen');
    },

    // Barcode
    'scan-neu': function () { A.barcodeFehler = ''; A.barcode = ''; A.modus = 'barcode'; neuRender(); },
    'barcode-suchen': function () {
      var nr = ($('#barcode-nummer').value || '').replace(/\D/g, '');
      if (nr.length < 8 || nr.length > 14) { toast('Bitte die 8 oder 13 Ziffern unter dem Barcode eintippen.'); return; }
      scanStoppen();
      barcodeNachschlagen(nr);
    },

    // Suche
    'off-suche': offSuchen,
    'waehlen': function (el) {
      var liste = el.dataset.quelle === 'off' ? A.off.liste : A.trefferListe;
      A.auswahl = liste[+el.dataset.i];
      A.menge = null;
      neuRender();
    },
    'auswahl-zurueck': function () { A.auswahl = null; A.fokusGesetzt = false; neuRender(); },
    'menge': function (el) {
      A.menge = +el.dataset.g;
      $('#menge-feld').value = fmtEin(A.menge);
      $('#auswahl-werte').innerHTML = auswahlWerteHtml();
    },
    'auswahl-speichern': function () {
      if (!A.menge || A.menge <= 0) { toast('Bitte eine Menge eintragen.'); return; }
      var w = auswahlWerte();
      eintragNeu({ name: A.auswahl.n, menge: r0(A.menge), kcal: w.kcal, eiweiss: w.eiweiss, kh: w.kh, fett: w.fett, quelle: A.auswahl.q === 'off' ? 'produkt' : 'suche' });
      nachDemSpeichern(A.auswahl.n + ' eingetragen');
    },

    // Von Hand
    'manuell-speichern': function () {
      var name = $('#m-name').value.trim();
      var kcal = zahl($('#m-kcal').value);
      if (!name) { toast('Bitte einen Namen eintragen.'); return; }
      if (kcal == null || kcal < 0) { toast('Bitte die Kalorien eintragen.'); return; }
      var menge = zahl($('#m-menge').value) || 0;
      var w = { name: name, menge: r0(menge), kcal: kcal, eiweiss: zahl($('#m-eiweiss').value) || 0, kh: zahl($('#m-kh').value) || 0, fett: zahl($('#m-fett').value) || 0, quelle: 'manuell' };
      if ($('#m-merken').checked) {
        if (!menge) { toast('Zum Merken bitte die Menge in Gramm angeben.'); return; }
        var f = 100 / menge;
        S.eigene = S.eigene.filter(function (x) { return normal(x.n) !== normal(name); });
        S.eigene.unshift({ n: name, k: r0(kcal * f), e: r1(w.eiweiss * f), c: r1(w.kh * f), f: r1(w.fett * f), p: ['Portion', r0(menge)] });
        schreiben(K.eigene, S.eigene);
      }
      eintragNeu(w);
      nachDemSpeichern(name + ' eingetragen');
    },

    // Bearbeiten
    'bearbeiten': function (el) { bearbeitenOeffnen(el.dataset.id); },
    'b-speichern': function () {
      var x = S.eintraege.find(function (e) { return e.id === B.id; });
      if (!x) return;
      var kcal = zahl($('#b-kcal').value);
      if (kcal == null) { toast('Bitte die Kalorien eintragen.'); return; }
      x.name = $('#b-name').value.trim() || x.name;
      x.menge = r0(zahl($('#b-menge').value) || 0);
      x.kcal = r0(kcal);
      x.eiweiss = r1(zahl($('#b-eiweiss').value) || 0);
      x.kh = r1(zahl($('#b-kh').value) || 0);
      x.fett = r1(zahl($('#b-fett').value) || 0);
      x.mahlzeit = $('#b-mahlzeit').value;
      x.datum = $('#b-datum').value || x.datum;
      speichernEintraege(); sheetZu(); render(); toast('Gespeichert');
    },
    'b-kopie': function () {
      var x = S.eintraege.find(function (e) { return e.id === B.id; });
      if (!x) return;
      var kopie = Object.assign({}, x, { id: id('e_'), datum: heute(), erstellt: Date.now() });
      S.eintraege.push(kopie);
      speichernEintraege(); sheetZu(); S.tag = heute(); render(); toast(x.name + ' für heute eingetragen');
    },
    'b-loeschen': function () {
      if (!confirm('Diesen Eintrag löschen?')) return;
      S.eintraege = S.eintraege.filter(function (e) { return e.id !== B.id; });
      speichernEintraege(); sheetZu(); render(); toast('Gelöscht');
    },

    // Gewicht
    'g-speichern': function () {
      var kg = zahl($('#g-kg').value);
      var datum = $('#g-datum').value || heute();
      if (!kg || kg < 30 || kg > 300) { toast('Bitte ein Gewicht in kg eintragen.'); return; }
      if (datum > heute()) { toast('Das Datum liegt in der Zukunft.'); return; }
      gewichtSetzen(datum, r1(kg));
      render();
      toast(fmt(kg, 1) + ' kg gespeichert');
    },
    'g-loeschen': function (el) {
      var d = el.dataset.datum;
      if (!confirm('Gewicht vom ' + tagName(d) + ' löschen?')) return;
      S.gewicht = S.gewicht.filter(function (g) { return g.datum !== d; });
      speichernGewicht();
      if (S.profil && S.gewicht.length) { S.profil.gewicht = aktuellesGewicht(); schreiben(K.profil, S.profil); }
      render();
    },

    // Profil
    'p-geschlecht': function (el) {
      $$('#p-geschlecht button').forEach(function (b) { b.classList.toggle('aktiv', b === el); });
      profilVorschau();
    },
    'p-speichern': function () {
      var p = profilAusFormular();
      var f = profilFehler(p);
      if (f) { toast(f); return; }
      var gewichtVorher = aktuellesGewicht();
      S.profil = p;
      schreiben(K.profil, p);
      if (!S.gewicht.length || Math.abs((gewichtVorher || 0) - p.gewicht) >= 0.05) gewichtSetzen(heute(), p.gewicht);
      render();
      toast('Profil gespeichert. Dein Ziel: ' + fmt(ziele().kcal) + ' kcal');
    },
    'e-speichern': function () {
      if (!S.profil) { toast('Bitte zuerst das Profil speichern.'); return; }
      S.profil.eigeneZiele = {
        aktiv: $('#e-aktiv').checked,
        kcal: r0(zahl($('#e-kcal').value)) || null, eiweiss: r0(zahl($('#e-eiweiss').value)) || null,
        kh: r0(zahl($('#e-kh').value)) || null, fett: r0(zahl($('#e-fett').value)) || null
      };
      schreiben(K.profil, S.profil);
      render();
      toast(S.profil.eigeneZiele.aktiv ? 'Eigene Ziele aktiv' : 'Berechnete Ziele aktiv');
    },
    'api-speichern': function () {
      var v = ($('#api-feld').value || '').trim();
      if (!/^sk-ant-/.test(v)) { toast('Der Schlüssel beginnt mit „sk-ant-“.'); return; }
      schreiben(K.api, v); render(); toast('Schlüssel gespeichert');
    },
    'api-weg': function () {
      if (!confirm('Schlüssel von diesem Gerät entfernen?')) return;
      try { localStorage.removeItem(K.api); localStorage.removeItem('training.apikey'); } catch (e) {}
      render();
    },
    'api-test': function (el) {
      el.disabled = true; el.textContent = 'Teste …';
      claudeAnfrage('Antworte nur mit: OK', 5).then(function () { toast('Der Schlüssel funktioniert.'); })
        .catch(function (e) { toast(fehlerText(e)); })
        .then(function () { el.disabled = false; el.textContent = 'Testen'; });
    },
    'export-datei': function () {
      var name = 'kalorien-sicherung-' + heute() + '.json';
      var datei = new Blob([exportDaten()], { type: 'application/json' });
      var fertig = function () { schreiben(K.sicherung, Date.now()); };
      try {
        var f = new File([datei], name, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: 'Kalorien-Sicherung' }).then(fertig).catch(function () {});
          return;
        }
      } catch (e) {}
      var a = document.createElement('a');
      a.href = URL.createObjectURL(datei); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      fertig();
    },
    'export-kopie': function () { kopieren(exportDaten(), 'Sicherung kopiert'); schreiben(K.sicherung, Date.now()); },
    'import': function () {
      var t = $('#import-text').value.trim();
      if (!t) { toast('Bitte zuerst die Sicherung einfügen oder eine Datei wählen.'); return; }
      importieren(t);
    },
    'alles-loeschen': function () {
      if (!confirm('Wirklich alle Einträge, das Gewicht und das Profil löschen? Das lässt sich nicht rückgängig machen.')) return;
      [K.profil, K.eintraege, K.gewicht, K.eigene, K.sicherung].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      S.profil = null; S.eintraege = []; S.gewicht = []; S.eigene = [];
      S.tab = 'heute'; S.tag = heute();
      render(); toast('Alles gelöscht');
    }
  };

  function kopieren(text, meldung) {
    var weiter = function () { toast(meldung); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(weiter, function () { altKopieren(text); weiter(); });
    } else { altKopieren(text); weiter(); }
  }
  function altKopieren(text) {
    var t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch (e) {}
    t.remove();
  }

  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.id === 'foto-kamera' || el.id === 'foto-galerie') {
      var datei = el.files && el.files[0];
      if (!datei) return;
      A.fehler = '';
      bildLaden(datei).then(function (b) {
        A.bild = b.bild; A.thumb = b.thumb; A.analyse = null;
        neuRender();
      }).catch(function () {
        A.fehler = 'Das Bild konnte nicht geöffnet werden. Bitte ein anderes Foto wählen.';
        neuRender();
        toast(A.fehler);
      });
    } else if (el.id === 'barcode-foto') {
      var bf = el.files && el.files[0];
      if (bf) barcodeAusFoto(bf);
      el.value = '';
    } else if (el.id === 'import-datei') {
      var f = el.files && el.files[0];
      if (!f) return;
      f.text().then(importieren);
      el.value = '';
    } else if (el.id === 'p-ziel') {
      $('#p-tempo').innerHTML = tempoOptionen(el.value, 'normal');
      $('#p-tempo-feld').hidden = el.value === 'halten';
      $('#p-gpk').placeholder = 'Empfehlung: ' + fmt(EIWEISS_STD[el.value], 1) + ' g';
      profilVorschau();
    } else if (el.closest && el.closest('#v-profil, .karte') && /^p-/.test(el.id)) {
      profilVorschau();
    }
  });

  var suchTimer;
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.id === 'such-feld') {
      A.suche = el.value;
      clearTimeout(suchTimer);
      suchTimer = setTimeout(function () { var e = $('#such-ergebnis'); if (e) e.innerHTML = sucheListeHtml(); }, 120);
    } else if (el.id === 'menge-feld') {
      A.menge = zahl(el.value) || 0;
      $('#auswahl-werte').innerHTML = auswahlWerteHtml();
    } else if (el.id === 'b-menge' && B && B.basis.menge) {
      var neu = zahl(el.value);
      if (!neu) return;
      var f = neu / B.basis.menge;
      $('#b-kcal').value = fmtEin(r0(B.basis.kcal * f));
      ['eiweiss', 'kh', 'fett'].forEach(function (k) { $('#b-' + k).value = fmtEin(B.basis[k] * f); });
    } else if (el.dataset && el.dataset.feld && el.closest('.position')) {
      positionGeaendert(el);
    } else if (/^p-/.test(el.id)) {
      profilVorschau();
    }
  });

  // Gramm geändert → Nährwerte im gleichen Verhältnis mitrechnen
  function positionGeaendert(el) {
    var box = el.closest('.position');
    var p = A.analyse.positionen[+box.dataset.i];
    if (!p) return;
    if (!p.basis) p.basis = { menge: p.menge, kcal: p.kcal, eiweiss: p.eiweiss, kh: p.kh, fett: p.fett };
    if (el.dataset.feld === 'menge') {
      var neu = zahl(el.value);
      p.menge = neu ? r0(neu) : 0;
      if (neu && p.basis.menge) {
        var f = neu / p.basis.menge;
        ['kcal', 'eiweiss', 'kh', 'fett'].forEach(function (k) {
          p[k] = k === 'kcal' ? r0(p.basis[k] * f) : r1(p.basis[k] * f);
          $('[data-feld="' + k + '"]', box).value = fmtEin(p[k]);
        });
      }
    } else if (el.dataset.feld !== 'name') {
      var v = zahl(el.value);
      p[el.dataset.feld] = v == null ? 0 : v;
      // Von Hand geänderte Werte gelten ab jetzt als Ausgangswerte
      p.basis = { menge: p.menge, kcal: p.kcal, eiweiss: p.eiweiss, kh: p.kh, fett: p.fett };
    } else {
A
      p.name = el.value;
    }
    var s = $('#analyse-summe');
    if (s) s.innerHTML = summeText(summe(A.analyse.positionen));
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !$('#sheet').hidden) sheetZu();
    if (ev.key === 'Enter' && ev.target.id === 'menge-feld') AKTIONEN['auswahl-speichern']();
    if (ev.key === 'Enter' && ev.target.id === 'barcode-nummer') AKTIONEN['barcode-suchen']();
  });

  // Beim Zurückkehren in die App auf den neuen Tag springen
  var letzterTag = heute();
  document.addEventListener('visibilitychange', function () {
    // Kamera aus, wenn die App in den Hintergrund geht; beim Zurückkommen neu starten
    if (document.visibilityState === 'hidden') scanStoppen();
    else if (A.modus === 'barcode' && !$('#sheet').hidden && !A.barcodeLaeuft && !A.barcodeFehler) scanStarten();
    if (document.visibilityState === 'visible' && heute() !== letzterTag) {
      if (S.tag === letzterTag) S.tag = heute();
      letzterTag = heute();
      render();
    }
  });

  if (!S.profil) S.tab = 'heute';
  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  // Für Tests im Browser
  window.__kal = { S: S, berechne: berechne, ziele: ziele, analyseLesen: analyseLesen, render: render };
})();
