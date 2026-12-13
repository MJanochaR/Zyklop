/* Zyklus – Auswertungslogik nach Sensiplan-Regelwerk (symptothermale Methode)
 * plus zusätzliche, ausdrücklich gekennzeichnete App-Vorsichtsregeln.
 * Reine Logik ohne Oberfläche, damit sie separat getestet werden kann.
 */
(function (root) {
  'use strict';

  // ---------- Datum ----------
  const DAY = 864e5;
  function parseD(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function fmtD(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(s, n) { return fmtD(parseD(s) + n * DAY); }
  function diffDays(a, b) { return Math.round((parseD(b) - parseD(a)) / DAY); }
  function todayStr(now) {
    const d = now || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // ---------- Zervixschleim ----------
  // Rangfolge Sensiplan: t < Ø < f < S < S+
  const Q_LABEL = ['t', 'Ø', 'f', 'S', 'S+'];
  const Q_TEXT = [
    't – trocken',
    'Ø – nichts gefühlt, nichts gesehen',
    'f – feucht, nichts gesehen',
    'S – dicklich, weißlich, klebrig',
    'S+ – glasig, spinnbar oder nass/rutschig'
  ];
  /** Tageskategorie 0..4 aus Gefühl und Aussehen (höchste Qualität zählt), null = keine Beobachtung */
  function mucusCat(day) {
    if (!day) return null;
    const g = day.gefuehl, a = day.aussehen;
    if (!g && !a) return null;
    let q = 1; // Ø, falls nur „nichts gesehen“ angegeben
    if (g === 't') q = 0;
    else if (g === 'o') q = 1;
    else if (g === 'f') q = 2;
    else if (g === 'n') q = 4;
    if (a === 'S') q = Math.max(q, 3);
    else if (a === 'S+') q = 4;
    return q;
  }

  // ---------- Temperatur ----------
  function tempH(day) { // Hundertstel als Ganzzahl, null wenn nicht vorhanden
    if (!day || day.temp == null || day.temp === '' || isNaN(day.temp)) return null;
    return Math.round(Number(day.temp) * 100);
  }
  function isExcluded(day) { return !!(day && (day.ausklammern || day.stoerung)); }

  /**
   * Temperaturauswertung „3 über 6“ mit beiden Ausnahmeregeln (nicht kombinierbar).
   * rows: [{day}] in Zyklusreihenfolge. Liefert {done, pending, attempts}.
   */
  function evalTemperature(rows, ort) {
    const V = [];
    rows.forEach((r, i) => {
      const t = tempH(r.day);
      if (t != null && !isExcluded(r.day)) V.push({ i, t, ort: (r.day.ort || ort || '') });
    });
    let pending = null;
    const attempts = [];
    for (let j = 6; j < V.length; j++) {
      const lows = V.slice(j - 6, j);
      const line = Math.max(...lows.map(v => v.t));
      if (!(V[j].t > line)) continue; // keine erste höhere Messung
      const ehm = V[j];
      const res = {
        ehmIdx: ehm.i, lowIdx: lows.map(v => v.i), line,
        highIdx: [ehm.i], dropIdx: null, completeIdx: null, rule: null, rise: ehm.t - line,
        ortMismatch: false, failReason: null, needFourth: false
      };
      if (lows.some(v => v.ort !== ehm.ort)) res.ortMismatch = true;
      let drops = 0;
      let failed = false;
      let completeK = null;
      for (let k = j + 1; k < V.length; k++) {
        const v = V[k];
        if (v.ort !== ehm.ort) res.ortMismatch = true;
        if (v.t > line) {
          res.highIdx.push(v.i);
          const n = res.highIdx.length;
          if (res.needFourth) {
            if (n === 4) { res.completeIdx = v.i; completeK = k; res.rule = 'ausnahme1'; break; }
          } else if (n === 3) {
            if (drops === 0) {
              if (v.t >= line + 20) { res.completeIdx = v.i; completeK = k; res.rule = 'standard'; break; }
              res.needFourth = true; // 1. Ausnahmeregel
            } else {
              if (v.t >= line + 20) { res.completeIdx = v.i; completeK = k; res.rule = 'ausnahme2'; break; }
              failed = true; res.failReason = 'Nach einem Wert auf/unter der Hilfslinie liegt der 3. höhere Wert nicht mindestens 0,2 °C über der Linie. Ausnahmeregeln dürfen nicht kombiniert werden.';
              break;
            }
          }
        } else {
          if (res.needFourth) { failed = true; res.failReason = 'Der 4. Wert (1. Ausnahmeregel) liegt nicht über der Hilfslinie.'; break; }
          if (drops === 0 && res.highIdx.length < 3) { drops = 1; res.dropIdx = v.i; continue; }
          failed = true; res.failReason = 'Mehr als ein Wert fällt auf oder unter die Hilfslinie.'; break;
        }
      }
      // App-Vorsichtsregel: fehlt zwischen 1. höherer Messung und Abschluss ein Messtag (kein Eintrag),
      // ist je fehlendem Tag ein zusätzlicher Wert über der Hilfslinie nötig.
      if (res.completeIdx != null && !res.ortMismatch) {
        const miss = [];
        for (let x = res.ehmIdx; x <= res.completeIdx; x++) if (tempH(rows[x].day) == null) miss.push(x);
        if (miss.length) {
          res.missHigh = miss;
          const firstDone = res.completeIdx;
          let got = 0, extraFail = false;
          res.completeIdx = null;
          for (let k2 = completeK + 1; k2 < V.length; k2++) {
            if (V[k2].ort !== ehm.ort) res.ortMismatch = true;
            if (V[k2].t > line) { got++; res.highIdx.push(V[k2].i); if (got === miss.length) { res.completeIdx = V[k2].i; break; } }
            else { extraFail = true; break; }
          }
          res.sensiplanIdx = firstDone;
          if (res.completeIdx == null) {
            if (extraFail) { res.failReason = `App-Vorsichtsregel: Wegen fehlender Messung (ZT ${miss.map(x => x + 1).join(', ')}) war ein zusätzlicher höherer Wert nötig – dieser lag nicht über der Hilfslinie.`; attempts.push(res); continue; }
            res.waitExtra = miss.length - got;
            if (!pending) pending = res;
            continue;
          }
        }
      }
      if (res.completeIdx != null) {
        if (res.ortMismatch) {
          // App-Vorsichtsregel: Werte verschiedener Messorte sind nicht vergleichbar
          res.failReason = 'Messort gewechselt – Werte nicht vergleichbar.';
          attempts.push(res);
          continue;
        }
        // Lücken (fehlende Tage) im Auswertungsbereich erkennen
        const from = res.lowIdx[0], to = res.completeIdx;
        res.gapDays = []; res.exclDays = [];
        for (let x = from; x <= to; x++) {
          if (tempH(rows[x].day) == null) res.gapDays.push(x);
          else if (isExcluded(rows[x].day)) res.exclDays.push(x);
        }
        res.ehmCd = res.ehmIdx + 1;
        return { done: res, pending: null, attempts };
      }
      if (failed) { attempts.push(res); continue; }
      if (!pending) pending = res; // Daten reichen noch nicht – Auswertung läuft
    }
    return { done: null, pending, attempts };
  }

  // ---------- Schleimhöhepunkt (progressiv, Tag für Tag) ----------
  function evalMucusProgressive(q) {
    const okAt = [], peakAt = [];
    let maxQ = -1;
    for (let d = 0; d < q.length; d++) {
      if (q[d] != null && q[d] > maxQ) maxQ = q[d];
      let peak = null;
      if (maxQ >= 2) {
        for (let x = d; x >= 0; x--) if (q[x] === maxQ) { peak = x; break; }
      }
      peakAt[d] = peak;
      // Vorsicht: die letzten 3 Tage vor der Freigabe müssen lückenlos beobachtet sein.
      // Fehlt nach dem Höhepunkt ein Eintrag, beginnt die 3-Tage-Zählung danach neu.
      let ok = false;
      if (peak != null && d - peak >= 3) ok = q[d] != null && q[d - 1] != null && q[d - 2] != null;
      okAt[d] = ok;
    }
    return { okAt, peakAt, maxQ };
  }

  // ---------- Zyklen ----------
  function buildCycles(data, today) {
    const days = data.days || {};
    const starts = Object.keys(days).filter(d => days[d] && days[d].zyklusstart && d <= today).sort();
    const cycles = [];
    for (let i = 0; i < starts.length; i++) {
      const start = starts[i];
      const complete = i + 1 < starts.length;
      const end = complete ? addDays(starts[i + 1], -1) : today;
      const dates = [];
      for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
      cycles.push({ index: i, start, end, complete, dates });
    }
    return cycles;
  }

  const RULE_TEXT = {
    standard: 'Standardregel: 3 höhere Werte über der Hilfslinie, der 3. mindestens 0,2 °C darüber',
    ausnahme1: '1. Ausnahmeregel: 3. Wert unter 0,2 °C – 4. Wert über der Hilfslinie',
    ausnahme2: '2. Ausnahmeregel: ein Wert auf/unter der Hilfslinie nicht gezählt – 3. gezählter Wert mindestens 0,2 °C darüber'
  };

  function fmtT(h) { return (h / 100).toFixed(2).replace('.', ','); }
  function hmToMin(s) { if (!s || !/^\d{1,2}:\d{2}$/.test(s)) return null; const [h, m] = s.split(':').map(Number); return h * 60 + m; }

  function evaluateCycle(cyc, data, prevResults, settings, today) {
    const days = data.days || {};
    const S = settings || {};
    const rows = cyc.dates.map((d, i) => ({ date: d, cd: i + 1, day: days[d] || null }));
    const n = rows.length;
    const q = rows.map(r => mucusCat(r.day));
    const hints = [];
    const temp = evalTemperature(rows, S.ort);
    const T = temp.done;
    const M = evalMucusProgressive(q);

    // Ende der fruchtbaren Zeit: doppelte Kontrolle – was zuletzt kommt
    let infRaw = null;
    if (T) {
      for (let d = T.completeIdx; d < n; d++) if (M.okAt[d]) { infRaw = d; break; }
    }
    const peak = infRaw != null ? M.peakAt[infRaw] : M.peakAt[n - 1];
    let mucusDoneIdx = null;
    if (peak != null) for (let d = peak + 3; d < n; d++) if (M.okAt[d] && M.peakAt[d] === peak) { mucusDoneIdx = d; break; }
    const mucusGap = [];
    if (peak != null) for (let d = peak + 1; d <= (mucusDoneIdx != null ? mucusDoneIdx : n - 1); d++) if (q[d] == null) mucusGap.push(d);

    // Prüfpunkte: Regeln formal erfüllt, aber Daten mit Auffälligkeiten -> erst nach Prüfung freigeben
    const concerns = [];
    const stdMin0 = hmToMin(S.messzeit);
    if (T) {
      const lowGaps = (T.gapDays || []).filter(x => x < T.ehmIdx);
      if (lowGaps.length) concerns.push(`Fehlende Temperaturwerte unter den 6 tiefen Werten (ZT ${lowGaps.map(x => x + 1).join(', ')}) – die Hilfslinie stützt sich auf weiter zurückliegende Tage.`);
      if (peak != null) {
        const dist = T.ehmIdx - peak;
        if (dist < -3 || dist > 4) concerns.push(`Temperaturanstieg (ZT ${T.ehmCd}) und Schleimhöhepunkt (ZT ${peak + 1}) liegen ungewöhnlich weit auseinander.`);
      }
      if (stdMin0 != null) {
        const used = T.lowIdx.concat(T.highIdx).filter(x => x <= T.completeIdx);
        const off = used.filter(x => { const m = hmToMin(rows[x].day.zeit); return m != null && Math.abs(m - stdMin0) > 60; });
        if (off.length) concerns.push(`Messzeit weicht bei einem für die Auswertung genutzten Wert um mehr als 1 Stunde ab (ZT ${off.map(x => x + 1).join(', ')}). Entweder ausklammern oder bewusst bestätigen.`);
      }
    }
    const reviewed = !!(days[cyc.start] && days[cyc.start].geprueft);
    let infStart = infRaw, pruefen = false;
    if (infRaw != null && concerns.length && !reviewed) { infStart = null; pruefen = true; }
    const dm = d => { const [y, m, dd] = d.split('-'); return dd + '.' + m + '.'; };

    // Begründung der unfruchtbaren Zeit
    const infLines = [];
    let lastBy = null;
    if (infRaw != null) {
      let tl = `Temperatur: ${RULE_TEXT[T.rule]} – erfüllt am ZT ${T.completeIdx + 1} (${dm(rows[T.completeIdx].date)}). Hilfslinie ${fmtT(T.line)} °C über den 6 tiefen Werten ZT ${T.lowIdx.map(x => x + 1).join(', ')}.`;
      if (T.missHigh) tl += ` App-Vorsichtsregel: Wegen fehlender Messung am ZT ${T.missHigh.map(x => x + 1).join(', ')} wurde ein zusätzlicher höherer Wert abgewartet (nach Sensiplan allein wäre ZT ${T.sensiplanIdx + 1} erfüllt gewesen).`;
      if (T.exclDays && T.exclDays.length) tl += ` Ausgeklammert und übersprungen: ZT ${T.exclDays.map(x => x + 1).join(', ')}.`;
      infLines.push(tl);
      let ml = `Schleim: Höhepunkt ZT ${peak + 1} (${Q_LABEL[q[peak]]}), danach 3 Tage mit schlechterer Qualität – erfüllt am ZT ${mucusDoneIdx + 1} (${dm(rows[mucusDoneIdx].date)}).`;
      if (mucusGap.length) ml += ` App-Vorsichtsregel: ZT ${mucusGap.map(x => x + 1).join(', ')} ohne Schleimeintrag – die 3-Tage-Zählung begann danach neu.`;
      infLines.push(ml);
      lastBy = mucusDoneIdx > T.completeIdx ? 'Schleim' : mucusDoneIdx < T.completeIdx ? 'Temperatur' : 'beide';
      infLines.push(`Doppelte Kontrolle („was zuletzt kommt“): ${lastBy === 'beide' ? 'beide Zeichen am selben Tag erfüllt' : 'zuletzt erfüllt war ' + (lastBy === 'Schleim' ? 'das Schleimzeichen' : 'die Temperatur')} → unfruchtbar ab dem Abend von ZT ${infRaw + 1} (${dm(rows[infRaw].date)}) bis zur nächsten Blutung.`);
      if (reviewed && concerns.length) infLines.push('Auffälligkeiten wurden als geprüft bestätigt: ' + concerns.join(' '));
    }
    // Offener Stand (wenn nicht freigegeben)
    const lastFail = temp.attempts.filter(a => a.failReason && (a.rise >= 10 || a.ortMismatch || a.missHigh)).slice(-1)[0] || null;
    const openLines = [];
    if (T) openLines.push(`Temperatur: erfüllt am ZT ${T.completeIdx + 1} (${RULE_TEXT[T.rule].split(':')[0]}).`);
    else if (temp.pending) openLines.push(`Temperatur: 1. höhere Messung ZT ${temp.pending.ehmIdx + 1}, Auswertung noch nicht abgeschlossen.`);
    else if (lastFail) openLines.push(`Temperatur: Anstieg ab ZT ${lastFail.ehmIdx + 1} nicht auswertbar – ${lastFail.failReason}`);
    else openLines.push(cyc.complete ? 'Temperatur: kein auswertbarer Anstieg.' : 'Temperatur: noch kein Anstieg – Tieflage.');
    if (mucusDoneIdx != null) openLines.push(`Schleim: Höhepunkt ZT ${peak + 1} + 3 Tage, erfüllt am ZT ${mucusDoneIdx + 1}.`);
    else if (peak != null) openLines.push(`Schleim: vorläufiger Höhepunkt ZT ${peak + 1}, noch keine 3 lückenlos beobachteten Tage mit schlechterer Qualität danach.`);
    else openLines.push('Schleim: kein Höhepunkt erkennbar (keine Tage mit f, S oder S+).');
    const pruefenLines = pruefen ? [`Die Regeln wären am ZT ${infRaw + 1} erfüllt, aber:`].concat(concerns, ['Deshalb gilt der Zyklus bis zur Prüfung weiter als fruchtbar. Nach Prüfung im Zyklusblatt freigeben.']) : [];
    let certainty;
    if (infStart != null) certainty = concerns.length ? 'geprueft' : 'sicher';
    else if (pruefen) certainty = 'pruefen';
    else if (cyc.complete) certainty = 'unsicher';
    else certainty = 'offen';

    // Beginn der fruchtbaren Zeit
    const evaluatedPrev = prevResults.filter(r => r.T);
    const recent12 = evaluatedPrev.slice(-12);
    const minus8 = recent12.length ? Math.min(...recent12.map(r => r.T.ehmCd)) - 8 : null;
    const prev = prevResults.length ? prevResults[prevResults.length - 1] : null;
    let lastRel = 0, relRule = null, relReason = '';
    if (S.streng) {
      relRule = 'streng';
      relReason = 'Strenge Einstellung: vor dem Eisprung gelten keine Tage als unfruchtbar.';
    } else if (!prev) {
      relRule = 'vorsicht';
      relReason = 'App-Vorsichtsregel: Für den ersten aufgezeichneten Zyklus fehlt ein Vorzyklus mit bestätigtem Temperaturanstieg. Deshalb keine relativ unfruchtbaren Tage, bis die Hochlage ausgewertet ist.';
    } else if (!prev.T) {
      relRule = 'vorsicht';
      relReason = 'App-Vorsichtsregel: Im Vorzyklus wurde kein Temperaturanstieg bestätigt. Deshalb keine relativ unfruchtbaren Tage in diesem Zyklus.';
    } else if (evaluatedPrev.length >= 12) {
      lastRel = minus8; relRule = 'minus8';
      relReason = `Minus-8-Regel: früheste 1. höhere Messung der letzten 12 Zyklen am ZT ${minus8 + 8}, minus 8 = ZT ${minus8}.`;
    } else if (minus8 != null && minus8 < 5) {
      lastRel = minus8; relRule = 'minus8';
      relReason = `Minus-8-Regel greift vor Ablauf von 12 Zyklen, weil sie früher ist als die 5-Tage-Regel: früheste 1. höhere Messung ZT ${minus8 + 8}, minus 8 = ZT ${minus8}.`;
    } else {
      lastRel = 5; relRule = '5tage';
      relReason = `5-Tage-Regel (Einsteigerinnen, ${evaluatedPrev.length} von 12 ausgewerteten Zyklen): ZT 1–5 relativ unfruchtbar, solange kein Schleim und kein Feuchtigkeitsgefühl auftritt.`;
    }
    lastRel = Math.max(0, lastRel);
    let relEnd = 0; // Anzahl relativ unfruchtbarer Tage (Index exklusiv)
    let relBreak = null, relBreakShort = null, relPendingIdx = null;
    for (let i = 0; i < Math.min(lastRel, n); i++) {
      const bleeding = (rows[i].day && rows[i].day.blutung >= 2);
      if (q[i] != null && q[i] >= 2) { relBreakShort = `ab ZT ${i + 1} Schleim`; relBreak = `Schleim/Feuchtigkeit (${Q_LABEL[q[i]]}) am ZT ${i + 1}: fruchtbare Zeit beginnt.`; break; }
      if (q[i] == null && !bleeding) {
        if (rows[i].date === today) { relPendingIdx = i; relEnd = i; break; }
        relBreakShort = `ab ZT ${i + 1} kein Schleimeintrag`; relBreak = `App-Vorsichtsregel: Am ZT ${i + 1} wurde kein Schleim eingetragen – ab diesem Tag fruchtbar.`; break;
      }
      relEnd = i + 1;
    }

    const RS = { standard: 'Standardregel', ausnahme1: '1. Ausnahmeregel', ausnahme2: '2. Ausnahmeregel' };
    const facts = [];
    let rs = { '5tage': '5-Tage-Regel', minus8: `Minus-8-Regel (bis ZT ${lastRel})`, vorsicht: 'keine – Vorsichtsregel (Vorzyklus ohne bestätigten Anstieg)', streng: 'keine – strenger Modus' }[relRule];
    if (relRule === 'vorsicht' && !prevResults.length) rs = 'keine – erster Zyklus (Vorsichtsregel)';
    if (relEnd) rs += ` · ZT 1–${relEnd}`;
    if (relBreakShort) rs += ` · ${relBreakShort}`;
    facts.push(['Beginn', rs]);
    if (T) {
      let v = `${RS[T.rule]} · erfüllt ZT ${T.completeIdx + 1} · HL ${fmtT(T.line)} °C`;
      if (T.missHigh) v += ` · +1 Wert wegen Lücke ZT ${T.missHigh.map(x => x + 1).join(', ')}`;
      if (T.exclDays && T.exclDays.length) v += ` · ZT ${T.exclDays.map(x => x + 1).join(', ')} ausgeklammert`;
      facts.push(['Temperatur', v]);
    } else if (temp.pending) facts.push(['Temperatur', `1. höhere Messung ZT ${temp.pending.ehmIdx + 1} · HL ${fmtT(temp.pending.line)} °C · läuft`]);
    else if (lastFail) facts.push(['Temperatur', 'nicht auswertbar – ' + (lastFail.ortMismatch ? 'Messort gewechselt' : lastFail.missHigh ? 'Lücke im Anstieg' : 'Werte fielen zurück')]);
    else facts.push(['Temperatur', cyc.complete ? 'kein Anstieg' : 'noch Tieflage']);
    if (mucusDoneIdx != null) facts.push(['Schleim', `Höhepunkt ZT ${peak + 1} (${Q_LABEL[q[peak]]}) · +3 erfüllt ZT ${mucusDoneIdx + 1}` + (mucusGap.length ? ` · Lücke ZT ${mucusGap.map(x => x + 1).join(', ')}` : '')]);
    else facts.push(['Schleim', peak != null ? `vorläufiger Höhepunkt ZT ${peak + 1} · +3 noch offen` : 'kein Höhepunkt']);
    if (infRaw != null) facts.push(['Entscheidend', lastBy === 'beide' ? 'beide am selben Tag' : lastBy + ' (zuletzt erfüllt)']);
    const status = rows.map((r, i) => {
      if (i < relEnd) return 'rel';
      if (i === relPendingIdx) return 'relPending';
      if (infStart != null && i === infStart) return 'infEve';
      if (infStart != null && i > infStart) return 'inf';
      return 'fert';
    });

    // ----- Hinweise -----
    if (cyc.index < 3) hints.push({ level: 'info', text: `Lernphase (Zyklus ${cyc.index + 1}): Auswertung mit dem Sensiplan-Buch oder einer Beraterin gegenprüfen.` });
    if (relBreak) hints.push({ level: 'info', text: relBreak });
    if (relPendingIdx != null) hints.push({ level: 'warn', text: 'Heute ist noch kein Schleim eingetragen. Relativ unfruchtbar nur, wenn den ganzen Tag weder Schleim noch Feuchtigkeit bemerkt wird – abends prüfen und eintragen.' });

    if (T) {
      if (T.rule !== 'standard') hints.push({ level: 'info', text: RULE_TEXT[T.rule] + ' angewendet.' });
      if (T.missHigh) hints.push({ level: 'warn', text: `Fehlende Messung im Temperaturanstieg (ZT ${T.missHigh.map(x => x + 1).join(', ')}): zur Sicherheit zusätzlicher höherer Wert abgewartet.` });
      if (pruefen) hints.push({ level: 'danger', text: 'Nicht sicher – nicht freigegeben. ' + pruefenLines.join(' ') });
      if (lastFail && lastFail.ehmIdx < T.ehmIdx) hints.push({ level: 'info', text: `Erster Anstieg ab ZT ${lastFail.ehmIdx + 1} verworfen: ${lastFail.failReason}` });
      if (mucusGap.length && infStart != null) hints.push({ level: 'warn', text: `Schleim an ZT ${mucusGap.map(x => x + 1).join(', ')} nicht eingetragen – Freigabe dadurch später.` });
      if (infStart == null && !pruefen) {
        if (M.maxQ < 2) hints.push({ level: 'warn', text: 'Temperatur ist ausgewertet, aber es wurde kein Schleim (f, S, S+) beobachtet. Ohne Schleimhöhepunkt keine doppelte Kontrolle – weiter als fruchtbar werten.' });
        else hints.push({ level: 'info', text: 'Temperatur ist ausgewertet. Es fehlt noch der Abschluss des Schleimsymptoms (Höhepunkt + 3 Tage mit schlechterer Qualität, lückenlos eingetragen).' });
      }
      const hoch = n - T.ehmIdx;
      if (cyc.complete && hoch < 10) hints.push({ level: 'warn', text: `Kurze Hochlage (${hoch} Tage). Tritt das wiederholt auf, gynäkologisch abklären lassen.` });
      if (!cyc.complete && hoch >= 19) hints.push({ level: 'danger', text: `Hochlage seit ${hoch} Tagen ohne Blutung (mehr als 18 Tage): Eine Schwangerschaft ist möglich – Schwangerschaftstest machen.` });
    } else if (temp.pending) {
      const p = temp.pending;
      let need;
      if (p.needFourth) need = 'Der 3. Wert liegt weniger als 0,2 °C über der Linie – 1. Ausnahmeregel: ein 4. Wert über der Hilfslinie ist nötig.';
      else if (p.dropIdx != null) need = 'Ein Wert lag auf/unter der Linie (2. Ausnahmeregel): weitere Werte nötig, der 3. gezählte mindestens 0,2 °C über der Linie.';
      else if (p.waitExtra) need = `App-Vorsichtsregel: Wegen fehlender Messung (ZT ${p.missHigh.map(x => x + 1).join(', ')}) noch ${p.waitExtra} zusätzliche(r) höhere(r) Wert(e) nötig.`;
      else need = `Noch ${3 - p.highIdx.length} höhere(r) Wert(e) nötig, der 3. mindestens 0,2 °C über der Linie.`;
      hints.push({ level: 'info', text: `1. höhere Messung am ZT ${p.ehmIdx + 1}, Hilfslinie ${fmtT(p.line)} °C. ${need}` });
    } else if (cyc.complete) {
      hints.push({ level: 'danger', text: 'Nicht sicher: Kein Temperaturanstieg auswertbar (möglicherweise Zyklus ohne Eisprung, Messortwechsel oder zu viele Lücken). Der ganze Zyklus galt als fruchtbar. Im Folgezyklus gelten keine relativ unfruchtbaren Tage.' });
    }
    (lastFail ? [lastFail] : []).forEach(a => {
      if (!T) hints.push({ level: 'info', text: `Anstieg ab ZT ${a.ehmIdx + 1} nicht auswertbar: ${a.failReason} Es wird ein neuer Anstieg abgewartet.` });
    });

    // Messzeit und Messort
    const stdMin = hmToMin(S.messzeit);
    if (stdMin != null) {
      const off = rows.filter(r => r.day && tempH(r.day) != null && !isExcluded(r.day) && hmToMin(r.day.zeit) != null && Math.abs(hmToMin(r.day.zeit) - stdMin) > 60).map(r => r.cd);
      if (off.length) hints.push({ level: 'warn', text: `Messzeit weicht mehr als 1 Stunde ab (ZT ${off.join(', ')}). Solche Werte ggf. ausklammern.` });
    }
    const orte = new Set(rows.filter(r => tempH(r.day) != null && !isExcluded(r.day)).map(r => r.day.ort || S.ort || ''));
    if (orte.size > 1) hints.push({ level: 'warn', text: 'In diesem Zyklus wurde an verschiedenen Messorten gemessen. Werte sind nicht vergleichbar – pro Zyklus immer am selben Ort messen.' });

    // Verkehr an fruchtbaren Tagen
    rows.forEach((r, i) => {
      if (!r.day || r.day.verkehr !== 'u') return;
      const s = status[i];
      if (s === 'fert' || s === 'relPending') {
        const recent = diffDays(r.date, today) <= 5;
        hints.push({ level: recent ? 'danger' : 'warn', text: `Ungeschützter Verkehr an einem fruchtbaren Tag (ZT ${r.cd}).` + (recent ? ' Notfallverhütung („Pille danach“) wirkt nur zeitnah – möglichst sofort Apotheke oder Ärztin fragen.' : '') });
      } else if (s === 'infEve') {
        hints.push({ level: 'info', text: `Verkehr am ZT ${r.cd}: an diesem Tag gilt die unfruchtbare Zeit erst ab dem Abend.` });
      }
    });

    if (cyc.complete && T && infStart == null && !pruefen) hints.push({ level: 'danger', text: 'Nicht sicher: Temperatur war erfüllt, das Schleimzeichen aber nicht abgeschlossen. Keine unfruchtbare Zeit in diesem Zyklus.' });
    if (cyc.complete && (n < 24 || n > 38)) hints.push({ level: 'info', text: `Zykluslänge ${n} Tage liegt außerhalb des üblichen Bereichs (24–38 Tage). Bei häufigem Auftreten ärztlich abklären lassen.` });

    return {
      index: cyc.index, start: cyc.start, end: cyc.end, complete: cyc.complete, length: n,
      rows, q, status, T, tempPending: temp.pending, mucus: M, peak, mucusDoneIdx, infStart,
      lastRel, relRule, relReason, relEnd, relBreak, hints,
      infRaw, concerns, reviewed, pruefen, certainty, facts, relBreakShort, infLines, openLines, pruefenLines, lastBy, mucusGap
    };
  }

  function evaluateAll(data, settings, today) {
    const t = today || todayStr();
    const cycles = buildCycles(data, t);
    const results = [];
    cycles.forEach(c => results.push(evaluateCycle(c, data, results, settings || data.settings || {}, t)));
    return results;
  }

  const CERT_TEXT = {
    sicher: 'Ausgewertet – doppelte Kontrolle erfüllt',
    geprueft: 'Ausgewertet – nach Prüfung freigegeben',
    pruefen: 'Nicht sicher – Prüfung nötig',
    unsicher: 'Nicht sicher – keine unfruchtbare Zeit bestätigt',
    offen: 'Läuft – Auswertung offen'
  };
  function dmy(d) { const [y, m, dd] = d.split('-'); return dd + '.' + m + '.'; }
  /** Begründung für einen einzelnen Tag (rückwirkend) */
  function explainDay(r, i) {
    const st = r.status[i];
    const at = k => `ZT ${k + 1} (${dmy(r.rows[k].date)})`;
    if (st === 'rel') return { title: 'Relativ unfruchtbar', level: 'rel', sub: r.relRule === 'minus8' ? 'Minus-8-Regel, solange kein Schleim auftritt.' : '5-Tage-Regel, solange kein Schleim auftritt.', lines: [r.relReason, 'Kleines Restrisiko: Ein sehr früher Eisprung ist nie ganz auszuschließen.'] };
    if (st === 'relPending') return { title: 'Relativ unfruchtbar – vorläufig', level: 'rel', sub: 'Nur wenn heute kein Schleim auftritt – abends prüfen und eintragen.', lines: [r.relReason] };
    if (st === 'infEve') return { title: 'Ab dem Abend unfruchtbar', level: 'inf', sub: 'Doppelte Kontrolle heute erfüllt – tagsüber noch fruchtbar.', lines: r.infLines };
    if (st === 'inf') return { title: 'Unfruchtbar', level: 'inf', sub: `Seit dem Abend von ${at(r.infStart)} – doppelte Kontrolle erfüllt.`, lines: r.infLines };
    const lines = [];
    let title = 'Fruchtbar', level = 'fert', sub;
    if (i < r.lastRel && r.relBreak) { sub = r.relBreak; }
    if (r.infStart != null) { sub = sub || `Unfruchtbar erst ab dem Abend von ${at(r.infStart)}.`; lines.push(...r.infLines); }
    else if (r.pruefen && i < r.infRaw) { sub = sub || 'Fruchtbare Phase. Auswertung des Zyklus ist noch nicht freigegeben.'; lines.push(...r.pruefenLines); }
    else if (r.pruefen) { title = 'Fruchtbar – nicht sicher'; level = 'unsure'; sub = 'Regeln erfüllt, aber nicht freigegeben – Prüfung nötig.'; lines.push(...r.pruefenLines); }
    else if (r.complete) { title = 'Fruchtbar – nicht sicher'; level = 'unsure'; sub = 'In diesem Zyklus wurde keine unfruchtbare Zeit bestätigt.'; lines.push(...r.openLines); }
    else { sub = sub || 'Doppelte Kontrolle noch nicht erfüllt.'; lines.push(...r.openLines); }
    if (i < 5 && (r.relRule === 'vorsicht' || r.relRule === 'streng')) lines.unshift(r.relReason);
    return { title, level, sub, lines };
  }

  /** Status eines beliebigen Datums inkl. Zyklusbezug */
  function statusForDate(results, date) {
    for (let k = results.length - 1; k >= 0; k--) {
      const r = results[k];
      if (date >= r.start && date <= r.end) {
        const i = diffDays(r.start, date);
        return { cycle: r, i, cd: i + 1, status: r.status[i] };
      }
    }
    return null;
  }

  const STATUS_TEXT = {
    rel: 'Relativ unfruchtbar',
    relPending: 'Relativ unfruchtbar – nur ohne Schleim (abends prüfen)',
    fert: 'Fruchtbar',
    infEve: 'Unfruchtbar ab dem Abend',
    inf: 'Unfruchtbar (nach dem Eisprung)'
  };

  const API = {
    parseD, fmtD, addDays, diffDays, todayStr, mucusCat, tempH, isExcluded,
    evalTemperature, evalMucusProgressive, buildCycles, evaluateCycle, evaluateAll, statusForDate,
    Q_LABEL, Q_TEXT, RULE_TEXT, STATUS_TEXT, CERT_TEXT, fmtT, explainDay, dmy
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.NFP = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
