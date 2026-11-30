/* Wheekly — pdf.js
   Per-pig history PDF with a locally bundled jsPDF, plus a printable fallback.
   The library ships in app/vendor/ and is precached by the service worker, so
   PDF export works offline and no third-party script is ever fetched. */
import { db, weightsFor } from './db.js';
import { esc } from './text.js';
import { toast } from './ui.js';
import { fmtDate, fmtGrams, fmtMoney, ageLabel, plural, todayISO } from './model.js';
import { getCurrency } from './prefs.js';

const JSPDF_URL = new URL('../vendor/jspdf.umd.min.js', import.meta.url).href;
let jspdfPromise = null;

export function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (jspdfPromise) return jspdfPromise;
  jspdfPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = JSPDF_URL;
    script.async = true;
    script.onload = () => (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF missing'));
    script.onerror = () => reject(new Error('jsPDF unavailable'));
    document.head.appendChild(script);
    setTimeout(() => reject(new Error('jsPDF timeout')), 9000);
  }).catch((err) => { jspdfPromise = null; throw err; });
  return jspdfPromise;
}

export async function gatherPigHistory(pigId) {
  const [pig, pts, tasks, logs, symptoms, visits] = await Promise.all([
    db.get('pigs', pigId),
    weightsFor(pigId),
    db.all('tasks'),
    db.all('logs'),
    db.byIndex('symptoms', 'pigId', pigId),
    db.byIndex('visits', 'pigId', pigId),
  ]);
  const taskName = new Map(tasks.map((t) => [t.id, t.name]));
  const careLogs = logs
    .filter((l) => l.pigId === pigId || (l.pigId === null && tasks.find((t) => t.id === l.taskId && t.scope === 'household')))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 30)
    .map((l) => ({ date: l.date, name: taskName.get(l.taskId) || 'Care' }));
  const symptomList = [];
  for (const s of symptoms.sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    const photos = await db.byIndex('photos', 'symptomId', s.id);
    symptomList.push({ ...s, photoCount: photos.length });
  }
  visits.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { pig, weights: pts, careLogs, symptoms: symptomList, visits, total: visits.reduce((n, v) => n + (Number(v.cost) || 0), 0) };
}

export async function exportPigPdf(pigId) {
  const data = await gatherPigHistory(pigId);
  const money = (n) => fmtMoney(n, getCurrency());
  if (!data.pig) { toast('Pig not found'); return; }
  toast('Preparing PDF…');
  try {
    const JsPDF = await loadJsPDF();
    const doc = new JsPDF({ unit: 'mm', format: 'a4' });
    const M = 16, W = 210;
    let y = 20;
    const ensure = (h) => { if (y + h > 282) { doc.addPage(); y = 20; } };
    const heading = (text) => {
      ensure(12); y += 3;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(92, 64, 51);
      doc.text(text, M, y); y += 2;
      doc.setDrawColor(234, 220, 207); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 6;
    };
    const line = (text, opts = {}) => {
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 9.5); doc.setTextColor(62, 44, 36);
      const safe = String(text).replace(/[\u2014\u2013]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
      const rows = doc.splitTextToSize(safe, W - 2 * M - (opts.indent || 0));
      ensure(rows.length * 4.6 + 2);
      doc.text(rows, M + (opts.indent || 0), y);
      y += rows.length * 4.6 + 1.4;
    };

    doc.setFillColor(243, 211, 208); doc.roundedRect(M, y - 8, W - 2 * M, 26, 5, 5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(92, 64, 51);
    doc.text(data.pig.name, M + 6, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(138, 111, 96);
    const sub = [data.pig.birthdate ? 'Born ' + fmtDate(data.pig.birthdate) : null, ageLabel(data.pig.birthdate)].filter(Boolean).join(' · ');
    doc.text(sub || 'Wheekly health record', M + 6, y + 12);
    doc.text('Exported ' + fmtDate(todayISO()), W - M - 6, y + 12, { align: 'right' });
    y += 28;

    heading('Weight history');
    if (data.weights.length) {
      line('Latest: ' + fmtGrams(data.weights[data.weights.length - 1].grams) + ' g on ' + fmtDate(data.weights[data.weights.length - 1].at), { bold: true });
      data.weights.slice(-24).forEach((w) => {
        line(fmtDate(w.at) + '   —   ' + fmtGrams(w.grams) + ' g');
      });
      if (data.weights.length > 24) line('…and ' + (data.weights.length - 24) + ' earlier entries.', { size: 8.5 });
    } else line('No weigh-ins recorded.');

    heading('Care');
    if (data.careLogs.length) data.careLogs.forEach((c) => line(fmtDate(c.date) + '   —   ' + c.name));
    else line('No care logged yet.');

    heading('Symptom timeline');
    if (data.symptoms.length) data.symptoms.forEach((s) => line(fmtDate(s.date) + '   —   ' + s.title + ' (' + plural(s.photoCount, 'photo', 'photos') + ')'));
    else line('No symptom entries.');

    heading('Vet visits & costs');
    if (data.visits.length) {
      data.visits.forEach((v) => {
        line(fmtDate(v.date) + '   —   ' + (v.reason || 'Visit') + '   —   ' + money(v.cost), { bold: true });
        if (v.treatment) line(v.treatment, { indent: 4, size: 9 });
        if (v.invoice) line('Invoice photo attached in the app.', { indent: 4, size: 8.5 });
      });
      y += 2;
      line('Total vet costs: ' + money(data.total), { bold: true, size: 11 });
    } else line('No vet visits recorded.');

    heading('Notes');
    line(data.pig.notes || 'No notes.');
    ensure(14);
    doc.setFontSize(8); doc.setTextColor(150, 128, 113);
    doc.text("Wheekly keeps a record, not a diagnosis. Generated locally on the owner's device.", M, 288);

    const slug = data.pig.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pig';
    doc.save(`wheekly-${slug}-${todayISO()}.pdf`);
    toast('PDF saved');
  } catch (err) {
    console.warn('jsPDF unavailable, falling back to print view', err);
    printableHistory(data);
    toast('PDF library offline — opened a printable page instead');
  }
}

export function printableHistory(data) {
  const rows = data.weights.slice(-40).map((w) => `<tr><td>${esc(fmtDate(w.at))}</td><td>${fmtGrams(w.grams)} g</td></tr>`).join('');
  const care = data.careLogs.map((c) => `<tr><td>${esc(fmtDate(c.date))}</td><td>${esc(c.name)}</td></tr>`).join('');
  const syms = data.symptoms.map((s) => `<tr><td>${esc(fmtDate(s.date))}</td><td>${esc(s.title)}</td><td>${s.photoCount}</td></tr>`).join('');
  const visits = data.visits.map((v) => `<tr><td>${esc(fmtDate(v.date))}</td><td>${esc(v.reason || '')}</td><td>${esc(v.treatment || '')}</td><td>${money(v.cost)}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Wheekly — ${esc(data.pig.name)}</title>
  <style>body{font-family:system-ui,sans-serif;color:#3E2C24;margin:28px;line-height:1.45}h1{font-size:22px;margin:0}h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#8A6F60;border-bottom:1px solid #EADCCF;padding-bottom:4px;margin:22px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #F1E6DA;vertical-align:top}.muted{color:#8A6F60;font-size:12px}.total{font-weight:700;margin-top:10px}@media print{body{margin:14mm}}</style></head>
  <body><h1>${esc(data.pig.name)}</h1><p class="muted">${data.pig.birthdate ? 'Born ' + esc(fmtDate(data.pig.birthdate)) : ''} ${esc(ageLabel(data.pig.birthdate) || '')} · Exported ${esc(fmtDate(todayISO()))}</p>
  <h2>Weight</h2>${rows ? `<table>${rows}</table>` : '<p class="muted">No weigh-ins.</p>'}
  <h2>Care</h2>${care ? `<table>${care}</table>` : '<p class="muted">No care logged.</p>'}
  <h2>Symptom timeline</h2>${syms ? `<table><tr><th>Date</th><th>Entry</th><th>Photos</th></tr>${syms}</table>` : '<p class="muted">No entries.</p>'}
  <h2>Vet visits &amp; costs</h2>${visits ? `<table><tr><th>Date</th><th>Reason</th><th>Treatment</th><th>Cost</th></tr>${visits}</table><p class="total">Total: ${money(data.total)}</p>` : '<p class="muted">No visits.</p>'}
  <h2>Notes</h2><p>${esc(data.pig.notes || '—')}</p>
  <p class="muted" style="margin-top:26px">Wheekly keeps a record, not a diagnosis. Printed from the local copy of your data.</p>
  </body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open(); doc.write(html); doc.close();
  frame.onload = () => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { console.warn(e); }
    setTimeout(() => frame.remove(), 2000);
  };
}
