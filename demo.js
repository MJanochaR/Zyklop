/* Zyklus – Demodaten: ein Jahr mit absichtlich unterschiedlichen Fällen.
 * Jeder Zyklus zeigt eine Regel oder eine Unsicherheit. Nur zum Ansehen, wird nie gespeichert.
 */
(function (root) {
  'use strict';
  const LOWS = [36.42, 36.38, 36.45, 36.40, 36.47, 36.43, 36.39, 36.44, 36.41, 36.46, 36.40, 36.37, 36.44, 36.42, 36.45, 36.39, 36.43, 36.41, 36.46, 36.40, 36.44, 36.38, 36.42, 36.45, 36.41, 36.43, 36.40, 36.44, 36.39, 36.42, 36.46, 36.41, 36.43, 36.40, 36.45];
  const HIGHS = [36.74, 36.79, 36.81, 36.77, 36.83, 36.78, 36.80, 36.76, 36.82, 36.79, 36.75, 36.81, 36.78, 36.80, 36.77, 36.72];

  // Szenarien: len, ehm (ZT der 1. höheren Messung), peak (ZT Schleimhöhepunkt), note, mod(day, cd)
  const SCEN = [
    { len: 29, ehm: 16, peak: 15, note: 'Erster Zyklus: keine relativ unfruchtbaren Tage (App-Vorsichtsregel), Standardregel.' },
    { len: 28, ehm: 15, peak: 14, note: '5-Tage-Regel, Standardregel.', mod: (d, cd) => { if (cd === 3) d.verkehr = 'g'; if (cd === 14) d.mittelschmerz = 'r'; } },
    { len: 30, ehm: 16, peak: 15, note: '1. Ausnahmeregel: 3. Wert unter +0,2 °C, 4. Wert entscheidet.',
      temps: { 16: 36.62, 17: 36.66, 18: 36.60, 19: 36.58 } },
    { len: 28, ehm: 15, peak: 14, note: '2. Ausnahmeregel: ein Wert fällt auf die Hilfslinie zurück.',
      temps: { 15: 36.65, 16: 36.45, 17: 36.70, 18: 36.74 } },
    { len: 29, ehm: 15, peak: 16, note: 'Störwert ausgeklammert (Alkohol) und Schleim später als Temperatur – Schleim entscheidet.',
      mod: (d, cd) => { if (cd === 11) { d.temp = 36.92; d.stoerung = true; d.stoergrund = 'Alkohol am Vorabend'; } } },
    { len: 36, ehm: null, peak: 17, note: 'Kein Temperaturanstieg (Zyklus ohne Eisprung?) – nicht sicher, ganzer Zyklus fruchtbar.' },
    { len: 28, ehm: 15, peak: 14, note: 'Nach Zyklus ohne Anstieg: keine relativ unfruchtbaren Tage. Fehlende Messung im Anstieg → zusätzlicher Wert.',
      mod: (d, cd) => { if (cd === 16) { delete d.temp; delete d.zeit; delete d.ort; } } },
    { len: 29, ehm: 15, peak: 15, note: 'Schleim an einem Tag nach dem Höhepunkt nicht eingetragen → Zählung beginnt neu.',
      mod: (d, cd) => { if (cd === 17) { delete d.gefuehl; delete d.aussehen; } } },
    { len: 30, ehm: 16, peak: 15, note: 'Messortwechsel (Mund → Scheide) mitten im Zyklus – Temperatur nicht auswertbar, nicht sicher.',
      mod: (d, cd) => { if (cd >= 14 && cd <= 22) { d.ort = 'vag'; if (d.temp) d.temp = Math.round((d.temp + 0.15) * 100) / 100; } } },
    { len: 28, ehm: 15, peak: 14, note: 'Messzeit bei einem tiefen Wert 2 h später – formal erfüllt, aber nicht freigegeben (Prüfung nötig). Ungeschützter Verkehr an fruchtbarem Tag.',
      mod: (d, cd) => { if (cd === 12) { d.zeit = '08:40'; d.temp = 36.47; } if (cd === 11) d.verkehr = 'u'; } },
    { len: 29, ehm: 17, peak: 16, note: 'Erster Anstiegsversuch verworfen (zwei Werte fallen zurück), späterer Anstieg ausgewertet.',
      temps: { 13: 36.60, 14: 36.45, 15: 36.44, 16: 36.46, 17: 36.76, 18: 36.80, 19: 36.84 } },
    { len: 27, ehm: 14, peak: 13, note: 'Standardregel, früher Eisprung.', mod: (d, cd) => { if (cd === 13) d.mittelschmerz = 'l'; } }
  ];
  const CUR_DAYS = 10; // laufender Zyklus

  function make(today, NFP) {
    const N = NFP;
    const d = { version: 1, settings: { ort: 'mund', messzeit: '06:30', streng: false, lastExport: null }, days: {}, notes: {} };
    const total = SCEN.reduce((a, s) => a + s.len, 0);
    let start = N.addDays(today, -(total + CUR_DAYS - 1));
    let hi = 0;
    SCEN.concat([{ len: CUR_DAYS, ehm: null, peak: 14, current: true, note: 'Laufender Zyklus – Auswertung offen.' }]).forEach((sc, k) => {
      d.notes[start] = sc.note;
      for (let i = 0; i < sc.len; i++) {
        const date = N.addDays(start, i), cd = i + 1, day = {};
        if (cd === 1) day.zyklusstart = true;
        if (cd <= 5) day.blutung = [4, 3, 3, 2, 1][cd - 1];
        let t = (sc.ehm && cd >= sc.ehm) ? HIGHS[(cd - sc.ehm + k) % HIGHS.length] : LOWS[(cd + k * 3) % LOWS.length];
        if (sc.ehm && cd >= sc.ehm && cd === sc.len) t = 36.62; // Abfall vor der Blutung
        if (sc.temps && sc.temps[cd] != null) t = sc.temps[cd];
        day.temp = t; day.zeit = '06:' + String(22 + ((cd * 7 + k) % 17)).padStart(2, '0'); day.ort = 'mund';
        const p = sc.peak;
        if (cd > 4) {
          if (cd < p - 5) { day.gefuehl = 't'; day.aussehen = 'none'; }
          else if (cd < p - 2) { day.gefuehl = 'f'; day.aussehen = 'none'; }
          else if (cd < p - 1) { day.gefuehl = 'f'; day.aussehen = 'S'; }
          else if (cd <= p) { day.gefuehl = 'n'; day.aussehen = 'S+'; }
          else if (cd <= p + 3) { day.gefuehl = 'f'; day.aussehen = 'S'; }
          else { day.gefuehl = 't'; day.aussehen = 'none'; }
          if (!sc.ehm && !sc.current && cd > p + 6 && cd % 9 === 0) { day.gefuehl = 'f'; day.aussehen = 'S'; } // Schleimflecken ohne Eisprung
        }
        if (sc.ehm && cd > sc.ehm + 6 && cd % 3 === 0) day.brust = true;
        if (sc.ehm && cd > sc.ehm + 4 && cd % 5 === 2) day.verkehr = 'u';
        if (cd > 6 && cd < (sc.ehm || 99) - 2 && cd % 6 === 1) day.verkehr = 'g';
        if (sc.mod) sc.mod(day, cd);
        d.days[date] = day;
      }
      start = N.addDays(start, sc.len);
    });
    return d;
  }
  const API = { make, SCEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.NFPDemo = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
