/*
  Barcode-Leser für Lebensmittel: EAN-13 (auch UPC-A) und EAN-8.
  Liest Bildzeilen, wandelt sie in Hell-Dunkel-Abschnitte um und vergleicht
  die Breiten mit den EAN-Mustern. Prüfziffer muss stimmen.
  Ohne fremde Bibliothek, läuft auch offline.
*/
(function () {
  'use strict';

  // Breiten der 4 Abschnitte je Ziffer (L- und R-Code; G-Code = rückwärts)
  var L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(function (s) {
    return s.split('').map(Number);
  });
  var G = L.map(function (w) { return w.slice().reverse(); });
  var PARITAET = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  function abstand(r, p, muster) {
    var sum = r[p] + r[p + 1] + r[p + 2] + r[p + 3], f = 7 / sum, d = 0;
    for (var k = 0; k < 4; k++) d += Math.abs(r[p + k] * f - muster[k]);
    return d;
  }

  function ziffer(r, p, links) {
    var beste = -1, besteD = 99, gerade = false, zweitD = 99;
    for (var z = 0; z < 10; z++) {
      var d = abstand(r, p, L[z]);
      if (d < besteD) { zweitD = besteD; besteD = d; beste = z; gerade = false; } else if (d < zweitD) zweitD = d;
      if (links) {
        d = abstand(r, p, G[z]);
        if (d < besteD) { zweitD = besteD; besteD = d; beste = z; gerade = true; } else if (d < zweitD) zweitD = d;
      }
    }
    if (besteD > 1.4) return null;
    return { z: beste, g: gerade };
  }

  // Randmuster (101 bzw. 01010): alle Abschnitte etwa ein Modul breit
  function rand(r, p, n, modul) {
    var s = 0;
    for (var k = 0; k < n; k++) s += r[p + k];
    var m = s / n;
    if (m < modul * 0.5 || m > modul * 2) return false;
    for (k = 0; k < n; k++) if (r[p + k] < m * 0.4 || r[p + k] > m * 1.9) return false;
    return true;
  }

  function pruefEan(code) {
    var s = 0, n = code.length;
    for (var i = 0; i < n - 1; i++) s += +code[i] * ((n - 1 - i) % 2 === 1 ? 3 : 1);
    return (10 - (s % 10)) % 10 === +code[n - 1];
  }

  /*
    Striche erscheinen auf Fotos oft dünner (Überstrahlung) oder dicker (Unschärfe,
    verlaufene Farbe). An den Randmustern (Strich und Lücke je 1 Modul) lässt sich
    messen, um wie viel; das wird dann bei allen Strichen und Lücken ausgeglichen.
    s: Abschnitte ab dem Startrand (gerade Indizes = Striche), mitte: Index des Mittelmusters.
  */
  function ausgleichen(s, mitte) {
    var d1 = (s[1] - (s[0] + s[2]) / 2) / 2;
    var d2 = ((s[mitte] + s[mitte + 2] + s[mitte + 4]) / 3 - (s[mitte + 1] + s[mitte + 3]) / 2) / 2;
    var n = s.length, d3 = (s[n - 2] - (s[n - 3] + s[n - 1]) / 2) / 2;
    var d = (d1 + d2 + d3) / 3;
    var modul = (s[0] + s[1] + s[2]) / 3;
    if (Math.abs(d) < modul * 0.08 || Math.abs(d) > modul * 0.6) return null; // nichts zu tun / unplausibel
    var k = new Array(n);
    for (var i = 0; i < n; i++) k[i] = i % 2 === 0 ? s[i] + d : s[i] - d;
    for (i = 0; i < n; i++) if (k[i] <= 0) return null;
    return k;
  }

  // r: Breiten der Abschnitte, i: Index eines dunklen Abschnitts (Startrand)
  function ean13(r, i) {
    if (i + 59 > r.length) return null;
    var modul0 = (r[i] + r[i + 1] + r[i + 2]) / 3;
    if (i > 0 && r[i - 1] < modul0 * 2.5) return null; // Ruhezone davor
    var s = r.slice(i, i + 59);
    var c = ean13Lesen(s);
    if (c) return c;
    var k = ausgleichen(s, 27);
    return k ? ean13Lesen(k) : null;
  }

  function ean13Lesen(r) {
    var i = 0;
    var modul = (r[i] + r[i + 1] + r[i + 2]) / 3;
    if (!rand(r, i, 3, modul)) return null;
    var p = i + 3, ziffern = '', par = '', z;
    for (var d = 0; d < 6; d++, p += 4) {
      z = ziffer(r, p, true); if (!z) return null;
      ziffern += z.z; par += z.g ? 'G' : 'L';
    }
    modul = (r[i + 3] + r[i + 4] + r[i + 5] + r[i + 6]) / 7 * 0.5 + (r[p - 4] + r[p - 3] + r[p - 2] + r[p - 1]) / 7 * 0.5;
    if (!rand(r, p, 5, modul)) return null;
    p += 5;
    for (d = 0; d < 6; d++, p += 4) {
      z = ziffer(r, p, false); if (!z) return null;
      ziffern += z.z;
    }
    modul = (r[p - 4] + r[p - 3] + r[p - 2] + r[p - 1]) / 7;
    if (!rand(r, p, 3, modul)) return null;
    var erste = PARITAET.indexOf(par);
    if (erste < 0) return null;
    var code = erste + ziffern;
    return pruefEan(code) ? code : null;
  }

  function ean8(r, i) {
    if (i + 43 > r.length) return null;
    var modul0 = (r[i] + r[i + 1] + r[i + 2]) / 3;
    if (i > 0 && r[i - 1] < modul0 * 2.5) return null;
    var s = r.slice(i, i + 43);
    var c = ean8Lesen(s);
    if (c) return c;
    var k = ausgleichen(s, 19);
    return k ? ean8Lesen(k) : null;
  }

  function ean8Lesen(r) {
    var i = 0;
    var modul = (r[i] + r[i + 1] + r[i + 2]) / 3;
    if (!rand(r, i, 3, modul)) return null;
    var p = i + 3, ziffern = '', z;
    for (var d = 0; d < 4; d++, p += 4) {
      z = ziffer(r, p, false); if (!z) return null;
      ziffern += z.z;
    }
    modul = (r[p - 4] + r[p - 3] + r[p - 2] + r[p - 1]) / 7;
    if (!rand(r, p, 5, modul)) return null;
    p += 5;
    for (d = 0; d < 4; d++, p += 4) {
      z = ziffer(r, p, false); if (!z) return null;
      ziffern += z.z;
    }
    modul = (r[p - 4] + r[p - 3] + r[p - 2] + r[p - 1]) / 7;
    if (!rand(r, p, 3, modul)) return null;
    return pruefEan(ziffern) ? ziffern : null;
  }

  function abschnitteLesen(r, ersteDunkel) {
    for (var i = 0; i < r.length; i++) {
      var dunkel = ersteDunkel ? i % 2 === 0 : i % 2 === 1;
      if (!dunkel) continue;
      var c = ean13(r, i) || ean8(r, i);
      if (c) return c;
    }
    return null;
  }

  // g: Graustufen einer Bildzeile (0 = schwarz, 255 = weiß)
  function zeileLesen(g) {
    var n = g.length;
    if (n < 60) return null;
    var s = new Float32Array(n), min = 255, max = 0, i;
    for (i = 0; i < n; i++) {
      s[i] = (g[i > 0 ? i - 1 : 0] + 2 * g[i] + g[i < n - 1 ? i + 1 : n - 1]) / 4;
      if (s[i] < min) min = s[i];
      if (s[i] > max) max = s[i];
    }
    if (max - min < 40) return null;
    var schwellen = [0.5, 0.4, 0.6];
    for (var t = 0; t < schwellen.length; t++) {
      var grenze = min + (max - min) * schwellen[t];
      var r = [], ersteDunkel = s[0] < grenze, aktuell = ersteDunkel, laenge = 0;
      for (i = 0; i < n; i++) {
        var dunkel = s[i] < grenze;
        if (dunkel === aktuell) laenge++;
        else { r.push(laenge); laenge = 1; aktuell = dunkel; }
      }
      r.push(laenge);
      if (r.length < 43) continue;
      var c = abschnitteLesen(r, ersteDunkel);
      if (c) return c;
      // rückwärts (Barcode steht auf dem Kopf)
      var rr = r.slice().reverse();
      var letzteDunkel = (r.length % 2 === 1) ? ersteDunkel : !ersteDunkel;
      c = abschnitteLesen(rr, letzteDunkel);
      if (c) return c;
    }
    return null;
  }

  function grau(daten, w, y) {
    var g = new Uint8ClampedArray(w), o = y * w * 4;
    for (var x = 0; x < w; x++, o += 4) g[x] = (daten[o] * 299 + daten[o + 1] * 587 + daten[o + 2] * 114) / 1000;
    return g;
  }
  function grauSpalte(daten, w, h, x) {
    var g = new Uint8ClampedArray(h);
    for (var y = 0; y < h; y++) {
      var o = (y * w + x) * 4;
      g[y] = (daten[o] * 299 + daten[o + 1] * 587 + daten[o + 2] * 114) / 1000;
    }
    return g;
  }

  /*
    Sucht einen Barcode in einem Bild (Canvas-Kontext).
    gruendlich = false: schnelle Suche für Kamerabilder (Zeilen in der Mitte).
    gruendlich = true: für Fotos, mehr Zeilen, auch senkrecht, Mehrheitsentscheid.
  */
  function ausBild(ctx, w, h, gruendlich) {
    var daten = ctx.getImageData(0, 0, w, h).data;
    var stimmen = {}, beste = null, besteZahl = 0;
    var zaehlen = function (c) {
      if (!c) return false;
      stimmen[c] = (stimmen[c] || 0) + 1;
      if (stimmen[c] > besteZahl) { besteZahl = stimmen[c]; beste = c; }
      return !gruendlich;
    };
    var von = gruendlich ? 0.05 : 0.3, bis = gruendlich ? 0.95 : 0.7, schritte = gruendlich ? 40 : 12;
    for (var k = 0; k <= schritte; k++) {
      var y = Math.round(h * (von + (bis - von) * k / schritte));
      if (zaehlen(zeileLesen(grau(daten, w, Math.min(h - 1, y))))) return beste;
    }
    if (gruendlich) {
      for (k = 0; k <= 30; k++) {
        var x = Math.round(w * (0.05 + 0.9 * k / 30));
        zaehlen(zeileLesen(grauSpalte(daten, w, h, Math.min(w - 1, x))));
      }
    }
    return beste;
  }

  window.BarcodeLeser = { ausBild: ausBild, zeileLesen: zeileLesen, pruefEan: pruefEan };
})();
