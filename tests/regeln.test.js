// Regeltests der Auswertung (nfp.js). Aufruf im Repo-Ordner: node tests/regeln.test.js  → am Ende muss "ALL PASSED" stehen.
const N = require(require('path').join(__dirname, '..', 'nfp.js'));
let fails = 0;
function eq(name, a, b) { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fails++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name + (ok ? '' : `  got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`)); }

function rowsFrom(temps) { return temps.map(t => ({ day: t === null ? null : (typeof t === 'object' ? t : { temp: t }) })); }

// 1 Standardregel
let r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.65, 36.75]));
eq('standard rule', [r.done.rule, r.done.ehmIdx, r.done.completeIdx, r.done.line], ['standard', 6, 8, 3650]);
// 2 Ausnahme 1: 3. Wert < 0,2 -> 4. Wert über Linie
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.65, 36.6, 36.55]));
eq('ausnahme1', [r.done.rule, r.done.completeIdx], ['ausnahme1', 9]);
// Ausnahme 1 scheitert: 4. Wert auf Linie
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.65, 36.6, 36.5]));
eq('ausnahme1 fails', r.done, null);
// 3 Ausnahme 2: ein Wert fällt auf Linie, 3. gezählter >= 0,2
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.5, 36.65, 36.7]));
eq('ausnahme2', [r.done.rule, r.done.dropIdx, r.done.completeIdx], ['ausnahme2', 7, 9]);
// Ausnahme 2 + 3. Wert < 0,2 -> keine Kombination
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.5, 36.65, 36.65]));
eq('no combination', r.done, null);
// Zwei Werte fallen
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.5, 36.5, 36.8]));
eq('two drops fail', r.done ? r.done.ehmIdx : null, 9 === -1 ? 0 : null);
// Ausgeklammerter Wert wird übersprungen (Fieber unter den 6 tiefen)
r = N.evalTemperature(rowsFrom([36.4, { temp: 37.2, stoerung: true }, 36.5, 36.45, 36.4, 36.5, 36.45, 36.6, 36.65, 36.75]));
eq('excluded skipped', [r.done.rule, r.done.line, r.done.lowIdx], ['standard', 3650, [0, 2, 3, 4, 5, 6]]);
// Genau gleich der Linie zählt nicht als höher
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, 36.5, 36.6, 36.65, 36.75]));
eq('equal not higher; next EHM', [r.done.ehmIdx, r.done.rule], [7, 'standard']);
// Messortwechsel -> nicht auswerten
r = N.evalTemperature(rowsFrom([36.4, 36.5, 36.45, 36.4, 36.5, 36.45, { temp: 36.6, ort: 'vag' }, { temp: 36.65, ort: 'vag' }, { temp: 36.75, ort: 'vag' }]), 'mund');
eq('ort mismatch', r.done, null);

// Schleim
eq('mucus cats', [N.mucusCat({ gefuehl: 't' }), N.mucusCat({ gefuehl: 'f' }), N.mucusCat({ gefuehl: 't', aussehen: 'S' }), N.mucusCat({ gefuehl: 'n' }), N.mucusCat({ aussehen: 'none' }), N.mucusCat({})], [0, 2, 3, 4, 1, null]);
let M = N.evalMucusProgressive([0, 0, 2, 3, 4, 4, 3, 3, 0]);
eq('peak ok at peak+3', [M.okAt[7], M.okAt[8], M.peakAt[8]], [false, true, 5]);
M = N.evalMucusProgressive([0, 3, 3, 4, null, 3, 3, 3]);
eq('gap after peak restarts count', [M.okAt[6], M.okAt[7]], [false, true]);
M = N.evalMucusProgressive([2, 3, 3, 3, 0, 0, 4, 0, 0, 0]);
eq('later better quality resets', [M.okAt[6], M.okAt[7], M.peakAt[9], M.okAt[9]], [false, false, 6, true]);

// Gesamtablauf mit Zyklen
function mkCycle(start, len, ehmCd, peakCd, opts = {}) {
  const days = {};
  for (let i = 0; i < len; i++) {
    const d = N.addDays(start, i);
    const cd = i + 1;
    const day = { temp: cd < ehmCd ? (cd % 2 ? 36.4 : 36.45) : 36.75, zeit: '06:30' };
    if (cd <= 4) { day.blutung = 3; }
    else if (cd < peakCd - 4) { day.gefuehl = 't'; day.aussehen = 'none'; }
    else if (cd < peakCd - 1) { day.gefuehl = 'f'; day.aussehen = 'S'; }
    else if (cd <= peakCd) { day.gefuehl = 'n'; day.aussehen = 'S+'; }
    else { day.gefuehl = 't'; day.aussehen = 'S'; }
    if (cd === 1) day.zyklusstart = true;
    Object.assign(day, (opts[cd] || {}));
    days[d] = day;
  }
  return days;
}
let data = { days: {} };
let start = '2026-01-01';
const lens = [29, 28, 30, 27, 29, 31, 28, 29, 30, 28, 29, 28, 29];
const ehms = [16, 15, 17, 14, 16, 18, 15, 16, 17, 15, 16, 15, 16];
lens.forEach((L, k) => { Object.assign(data.days, mkCycle(start, L, ehms[k], ehms[k] - 1)); start = N.addDays(start, L); });
data.days[start] = { zyklusstart: true, blutung: 3 };
const today = N.addDays(start, 6);
const res = N.evaluateAll(data, { ort: 'mund', messzeit: '06:30' }, today);
eq('cycle count', res.length, 14);
eq('cycle1 vorsicht', [res[0].relRule, res[0].relEnd], ['vorsicht', 0]);
eq('cycle2 5tage', [res[1].relRule, res[1].relEnd], ['5tage', 5]);
console.log('  cycle2 status first 6:', res[1].status.slice(0, 6), 'q:', res[1].q.slice(0, 6));
eq('cycle1 infStart = peak+3 vs temp', [res[0].T.ehmCd, res[0].T.completeIdx + 1, res[0].peak + 1, res[0].infStart + 1], [16, 18, 15, 18]);
eq('cycle 14 uses minus8 (min ehm 14 -> 6)', [res[13].relRule, res[13].lastRel], ['minus8', 6]);
console.log('  cycle14 status:', res[13].status, res[13].hints.map(h => h.text));
// strict setting
const res2 = N.evaluateAll(data, { streng: true }, today);
eq('strict no rel', res2[5].relEnd, 0);
// ungeschützter Verkehr an fruchtbarem Tag
data.days[N.addDays(res[12].start, 12)].verkehr = 'u';
const res3 = N.evaluateAll(data, {}, today);
eq('warn unprotected', res3[12].hints.some(h => /Ungeschützter/.test(h.text)), true);
// Blutungstage ohne Schleimeintrag ok, heute ohne Eintrag -> relPending
const d2 = JSON.parse(JSON.stringify(data));
const s14 = res[13].start;
[1,2,3].forEach(k => d2.days[N.addDays(s14,k)] = { blutung: 3 });
d2.days[N.addDays(s14,4)] = { gefuehl:'t', aussehen:'none' };
const r4 = N.evaluateAll(d2, {}, N.addDays(s14,5));
eq('relPending today', r4[13].status, ['rel','rel','rel','rel','rel','relPending']);
d2.days[N.addDays(s14,5)] = { gefuehl:'f' };
const r5 = N.evaluateAll(d2, {}, N.addDays(s14,5));
eq('mucus ends rel', r5[13].status, ['rel','rel','rel','rel','rel','fert']);
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
