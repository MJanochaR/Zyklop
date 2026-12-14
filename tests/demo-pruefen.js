// Wertet das Demo-Jahr aus und listet pro Zyklus Regel, Freigabe und Hinweise. Aufruf: node tests/demo-pruefen.js [JJJJ-MM-TT]
const N = require(require('path').join(__dirname, '..', 'nfp.js'));
const Dm = require(require('path').join(__dirname, '..', 'demo.js'));
const today = process.argv[2] || N.todayStr();
const data = Dm.make(today, N);
const res = N.evaluateAll(data, data.settings, today);
res.forEach(r => {
  console.log(`\nZ${r.index + 1} ${r.start}..${r.end} len=${r.length} rel=${r.relRule}/${r.relEnd} T=${r.T ? r.T.rule + '@' + (r.T.completeIdx + 1) + ' ehm' + r.T.ehmCd : '-'} peak=${r.peak != null ? r.peak + 1 : '-'} mDone=${r.mucusDoneIdx != null ? r.mucusDoneIdx + 1 : '-'} inf=${r.infStart != null ? r.infStart + 1 : '-'} cert=${r.certainty}`);
  console.log('  note:', data.notes[r.start]);
  r.hints.forEach(h => console.log('  [' + h.level + '] ' + h.text));
});
