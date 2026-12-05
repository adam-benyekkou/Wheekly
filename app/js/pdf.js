/* Wheekly — pdf.js
   Per-pig history PDF with a locally bundled jsPDF, plus a printable fallback.
   The library ships in app/vendor/ and is precached by the service worker, so
   PDF export works offline and no third-party script is ever fetched. */
import { db, weightsFor } from './db.js';
import { esc } from './text.js';
import { toast } from './ui.js';
import { fmtDate, fmtShort, fmtGrams, fmtMoney, ageLabel, todayISO, taskTitle, taskEvery, everyLabel, treatmentSummary, treatmentStatus, treatmentTiming, concernTiming, upcomingAppointments, appointmentWhen } from './model.js';
import { getCurrency } from './prefs.js';
import { t } from './i18n/index.js';

const JSPDF_URL = new URL('../vendor/jspdf.umd.min.js', import.meta.url).href;
let jspdfPromise = null;

/* jsPDF's built-in Type1 fonts cover WinAnsi only: the narrow no-break space
   French grouping uses has no glyph there, so it becomes a plain space. */
export const pdfSafe = (text) => String(text)
  .replace(/[\u202F\u00A0]/g, ' ')
  .replace(/\u2026/g, '...');

/** File-name slug: ASCII words only, and never an empty name. */
export function pdfSlug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pig';
}

export function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (jspdfPromise) return jspdfPromise;
  jspdfPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let timer = null;
    const finish = (fn, value) => { clearTimeout(timer); timer = null; fn(value); };
    script.src = JSPDF_URL;
    script.async = true;
    script.onload = () => (window.jspdf && window.jspdf.jsPDF)
      ? finish(resolve, window.jspdf.jsPDF) : finish(reject, new Error('jsPDF missing'));
    script.onerror = () => finish(reject, new Error('jsPDF unavailable'));
    document.head.appendChild(script);
    /* Cleared as soon as the script answers: no stray reject nine seconds
       after a successful export. */
    timer = setTimeout(() => finish(reject, new Error('jsPDF timeout')), 9000);
  }).catch((err) => { jspdfPromise = null; throw err; });
  return jspdfPromise;
}

export async function gatherPigHistory(pigId) {
  const [pig, pts, tasks, logs, symptoms, visits, treatments, appointments] = await Promise.all([
    db.get('pigs', pigId),
    weightsFor(pigId),
    db.all('tasks'),
    db.all('logs'),
    db.byIndex('symptoms', 'pigId', pigId),
    db.byIndex('visits', 'pigId', pigId),
    db.byIndex('treatments', 'pigId', pigId),
    db.byIndex('appointments', 'pigId', pigId),
  ]);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const careLogs = logs
    .filter((l) => l.pigId === pigId || (l.pigId === null && tasks.find((task) => task.id === l.taskId && task.scope === 'household')))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 30)
    .map((l) => ({ date: l.date, name: taskById.has(l.taskId) ? taskTitle(taskById.get(l.taskId)) : t('care.title') }));
  const symptomList = [];
  const concernById = new Map(symptoms.map((s) => [s.id, s.title]));
  const careByConcern = {};
  for (const task of tasks) {
    if (task.concernId) (careByConcern[task.concernId] = careByConcern[task.concernId] || []).push(task);
  }
  for (const s of symptoms.sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    const photos = await db.byIndex('photos', 'symptomId', s.id);
    symptomList.push({
      ...s, photoCount: photos.length,
      treatments: treatments.filter((x) => x.symptomId === s.id),
      care: careByConcern[s.id] || [],
      timing: concernTiming(s),
    });
  }
  const alone = treatments.filter((x) => !x.symptomId);
  visits.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const visitList = visits.map((v) => ({ ...v, concernTitle: v.symptomId ? concernById.get(v.symptomId) || '' : '' }));
  /* Only the planned rows that still have a date: a PDF needs a day. */
  const planned = upcomingAppointments(appointments, todayISO())
    .filter((a) => a.date)
    .map((a) => ({ ...a, concernTitle: a.concernId ? concernById.get(a.concernId) || '' : '' }));
  return { pig, weights: pts, careLogs, symptoms: symptomList, alone, visits: visitList, appointments: planned, total: visits.reduce((n, v) => n + (Number(v.cost) || 0), 0) };
}

export async function exportPigPdf(pigId) {
  const data = await gatherPigHistory(pigId);
  const money = (n) => fmtMoney(n, getCurrency());
  if (!data.pig) { toast(t('toast.pig_missing')); return; }
  toast(t('toast.pdf_preparing'));
  try {
    const JsPDF = await loadJsPDF();
    const doc = new JsPDF({ unit: 'mm', format: 'a4' });
    const M = 16, W = 210;
    let y = 20;
    const ensure = (h) => { if (y + h > 282) { doc.addPage(); y = 20; } };
    const heading = (text) => {
      ensure(12); y += 3;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(92, 64, 51);
      doc.text(pdfSafe(text), M, y); y += 2;
      doc.setDrawColor(234, 220, 207); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 6;
    };
    const line = (text, opts = {}) => {
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 9.5); doc.setTextColor(62, 44, 36);
      const safe = pdfSafe(text).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
      const rows = doc.splitTextToSize(safe, W - 2 * M - (opts.indent || 0));
      ensure(rows.length * 4.6 + 2);
      doc.text(rows, M + (opts.indent || 0), y);
      y += rows.length * 4.6 + 1.4;
    };

    doc.setFillColor(243, 211, 208); doc.roundedRect(M, y - 8, W - 2 * M, 26, 5, 5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(92, 64, 51);
    doc.text(pdfSafe(data.pig.name), M + 6, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(138, 111, 96);
    const sub = [data.pig.birthdate ? t('pdf.born', { date: fmtDate(data.pig.birthdate) }) : null, ageLabel(data.pig.birthdate)].filter(Boolean).join(' · ');
    doc.text(pdfSafe(sub || t('pdf.record')), M + 6, y + 12);
    doc.text(pdfSafe(t('pdf.exported', { date: fmtDate(todayISO()) })), W - M - 6, y + 12, { align: 'right' });
    y += 28;

    heading(t('pdf.weight_history'));
    if (data.weights.length) {
      const last = data.weights[data.weights.length - 1];
      line(t('pdf.latest', { grams: fmtGrams(last.grams), date: fmtDate(last.at) }), { bold: true });
      data.weights.slice(-24).forEach((w) => {
        line(fmtDate(w.at) + '   ·   ' + fmtGrams(w.grams) + ' g');
      });
      if (data.weights.length > 24) line(t('pdf.earlier', { n: data.weights.length - 24 }), { size: 8.5 });
    } else line(t('pdf.no_weights'));

    heading(t('pdf.care'));
    if (data.careLogs.length) data.careLogs.forEach((c) => line(fmtDate(c.date) + '   ·   ' + c.name));
    else line(t('pdf.no_care'));

    heading(t('pdf.symptoms'));
    if (data.symptoms.length || (data.alone && data.alone.length)) {
      data.symptoms.forEach((s) => {
        line(`${fmtDate(s.startDate || s.date)}   ·   ${s.title}   ·   ${t(s.status === 'resolved' ? 'care.pill.resolved' : 'care.pill.open')}`, { bold: true });
        if (s.timing && s.timing.label) line(s.timing.label, { indent: 4, size: 9 });
        if (s.photoCount) line(t('pdf.photo', { n: s.photoCount }), { indent: 4, size: 8.5 });
        (s.treatments || []).forEach((x) => {
          const state = treatmentStatus(x) === 'active' ? t('treatment.status.active') : t('treatment.status.done');
          line(`${x.name}   ·   ${state}`, { indent: 4, size: 9.5 });
          const detail = [x.dose, x.frequency, x.perDay && !x.frequency ? `${x.perDay}/j` : ''].filter(Boolean).join('   ·   ');
          if (detail) line(detail, { indent: 8, size: 9 });
          const timing = treatmentTiming(x);
          const when = timing.state === 'done' ? timing.span : [timing.since, timing.total ? t('duration.day_of', { n: timing.day, total: timing.total }) : ''].filter(Boolean).join(', ');
          if (when) line(when, { indent: 8, size: 8.5 });
          if (x.notes) line(x.notes, { indent: 8, size: 8.5 });
        });
        (s.care || []).forEach((task) => {
          line(t('pdf.linked_care', { name: taskTitle(task), every: everyLabel(taskEvery(task)) }), { indent: 4, size: 8.5 });
        });
      });
      (data.alone || []).forEach((x) => {
        line(treatmentSummary(x), { bold: true });
        const timing = treatmentTiming(x);
        if (timing.state === 'done' && timing.span) line(timing.span, { indent: 4, size: 9 });
        if (x.notes) line(x.notes, { indent: 4, size: 8.5 });
      });
    } else line(t('pdf.no_symptoms'));

    heading(t('pdf.appointments'));
    if (data.appointments.length) {
      data.appointments.forEach((a) => {
        line(`${fmtDate(a.date)}   ·   ${a.title}   ·   ${appointmentWhen(a) || ''}`, { bold: true });
        if (a.place) line(a.place, { indent: 4, size: 9 });
        if (a.concernTitle) line(t('pdf.concern_line', { title: a.concernTitle }), { indent: 4, size: 9 });
      });
    } else line(t('pdf.no_appointments'));

    heading(t('pdf.visits'));
    if (data.visits.length) {
      data.visits.forEach((v) => {
        line(fmtDate(v.date) + '   ·   ' + (v.reason || t('pdf.visit')) + '   ·   ' + money(v.cost), { bold: true });
        if (v.concernTitle) line(t('pdf.concern_line', { title: v.concernTitle }), { indent: 4, size: 9 });
        if (v.treatment) line(v.treatment, { indent: 4, size: 9 });
        if (v.invoice) line(t('pdf.invoice_attached'), { indent: 4, size: 8.5 });
      });
      y += 2;
      line(t('pdf.total', { money: money(data.total) }), { bold: true, size: 11 });
    } else line(t('pdf.no_visits'));

    heading(t('pdf.notes'));
    line(data.pig.notes || t('pdf.no_notes'));
    ensure(14);
    doc.setFontSize(8); doc.setTextColor(150, 128, 113);
    doc.text(pdfSafe(t('pdf.footer')), M, 288);

    doc.save(`wheekly-${pdfSlug(data.pig.name)}-${todayISO()}.pdf`);
    toast(t('toast.pdf_saved'));
  } catch (err) {
    console.warn('jsPDF unavailable, falling back to print view', err);
    printableHistory(data);
    toast(t('toast.pdf_fallback'));
  }
}

/* ------------------------------------------------------------------ */
/* family vet invoices                                                  */
/* ------------------------------------------------------------------ */
/** Every visit of every Chon, newest first, with the family total. */
export async function gatherFamilyVisits() {
  const [pigs, visits, symptoms, tasks, appointments] = await Promise.all([db.all('pigs'), db.all('visits'), db.all('symptoms'), db.all('tasks'), db.all('appointments')]);
  const byId = new Map(pigs.map((pig) => [pig.id, pig]));
  const concernById = new Map(symptoms.map((s) => [s.id, s.title]));
  const rows = visits
    .filter((v) => byId.has(v.pigId))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((v) => ({ ...v, pigName: byId.get(v.pigId).name, concernTitle: v.symptomId ? concernById.get(v.symptomId) || '' : '' }));
  const planned = upcomingAppointments(appointments.filter((a) => byId.has(a.pigId)), todayISO())
    .filter((a) => a.date)
    .map((a) => ({ ...a, pigName: byId.get(a.pigId).name, concernTitle: a.concernId ? concernById.get(a.concernId) || '' : '' }));
  return { pigs, visits: rows, symptoms, tasks, appointments: planned, total: rows.reduce((n, v) => n + (Number(v.cost) || 0), 0) };
}

/**
 * One PDF for the whole family: every visit, grouped by year with that year's
 * total, then the family total. Same layout rules as the per-Chon export.
 */
export async function exportVetPdf() {
  const data = await gatherFamilyVisits();
  const money = (n) => fmtMoney(n, getCurrency());
  if (!data.visits.length) { toast(t('vet.empty')); return; }
  toast(t('toast.pdf_preparing'));
  try {
    const JsPDF = await loadJsPDF();
    const doc = new JsPDF({ unit: 'mm', format: 'a4' });
    const M = 16, W = 210;
    let y = 20;
    const ensure = (h) => { if (y + h > 282) { doc.addPage(); y = 20; } };
    const heading = (text, note) => {
      ensure(14); y += 3;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(92, 64, 51);
      doc.text(pdfSafe(text), M, y);
      if (note) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(138, 111, 96);
        doc.text(pdfSafe(note), W - M, y, { align: 'right' });
      }
      y += 2;
      doc.setDrawColor(234, 220, 207); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 6;
    };
    const line = (text, opts = {}) => {
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 9.5); doc.setTextColor(62, 44, 36);
      const safe = pdfSafe(text).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
      const rows = doc.splitTextToSize(safe, W - 2 * M - (opts.indent || 0));
      ensure(rows.length * 4.6 + 2);
      doc.text(rows, M + (opts.indent || 0), y);
      y += rows.length * 4.6 + 1.4;
    };

    doc.setFillColor(243, 211, 208); doc.roundedRect(M, y - 8, W - 2 * M, 26, 5, 5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(92, 64, 51);
    doc.text(pdfSafe(t('vet.title')), M + 6, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(138, 111, 96);
    doc.text(pdfSafe(t('vet.count', { n: data.visits.length })), M + 6, y + 12);
    doc.text(pdfSafe(t('pdf.exported', { date: fmtDate(todayISO()) })), W - M - 6, y + 12, { align: 'right' });
    y += 28;

    heading(t('pdf.appointments'));
    if (data.appointments.length) {
      data.appointments.forEach((a) => {
        line(`${fmtDate(a.date)}   ·   ${a.pigName}   ·   ${a.title}   ·   ${appointmentWhen(a) || ''}`, { bold: true });
        if (a.place) line(a.place, { indent: 4, size: 9 });
        if (a.concernTitle) line(t('pdf.concern_line', { title: a.concernTitle }), { indent: 4, size: 9 });
      });
    } else line(t('pdf.no_appointments'));

    const years = new Map();
    for (const visit of data.visits) {
      const year = (String(visit.date).match(/^(\d{4})/) || [])[1] || '';
      if (!years.has(year)) years.set(year, { year, visits: [], total: 0 });
      const bucket = years.get(year);
      bucket.visits.push(visit);
      bucket.total += Number(visit.cost) || 0;
    }
    [...years.values()].sort((a, b) => String(b.year).localeCompare(String(a.year))).forEach((bucket) => {
      heading(bucket.year || t('vet.no_date'), t('vet.year_total', { money: money(bucket.total) }));
      bucket.visits.forEach((v) => {
        line(fmtDate(v.date) + '   ·   ' + v.pigName + '   ·   ' + (v.reason || t('pdf.visit')) + '   ·   ' + money(v.cost), { bold: true });
        if (v.concernTitle) line(t('pdf.concern_line', { title: v.concernTitle }), { indent: 4, size: 9 });
        if (v.treatment) line(v.treatment, { indent: 4, size: 9 });
        if (v.invoice) line(t('pdf.invoice_attached'), { indent: 4, size: 8.5 });
      });
      y += 2;
    });
    ensure(16);
    /* Health concerns and their treatments, one short block per Chon. No
       advice line: this section only mirrors what was logged. */
    const [allSymptoms, allTreatments] = await Promise.all([db.all('symptoms'), db.all('treatments')]);
    const healthTasks = data.tasks || [];
    const healthPigs = data.pigs.filter((p) => allTreatments.some((x) => x.pigId === p.id)
      || allSymptoms.some((x) => x.pigId === p.id && x.status !== 'resolved'));
    if (healthPigs.length) {
      heading(t('pdf.symptoms'));
      healthPigs.forEach((p) => {
        line(p.name, { bold: true, size: 10.5 });
        allSymptoms.filter((x) => x.pigId === p.id).forEach((s) => {
          const timing = concernTiming(s);
          line(`${s.title}   ·   ${t(s.status === 'resolved' ? 'care.pill.resolved' : 'care.pill.open')}`, { indent: 4, size: 9.5 });
          if (timing && timing.label) line(timing.label, { indent: 8, size: 8.5 });
          allTreatments.filter((x) => x.symptomId === s.id).forEach((x) => {
            line(treatmentSummary(x), { indent: 8, size: 9 });
            const timingT = treatmentTiming(x);
            if (timingT.state === 'done' && timingT.span) line(timingT.span, { indent: 12, size: 8.5 });
            if (x.notes) line(x.notes, { indent: 12, size: 8.5 });
          });
          healthTasks.filter((x) => x.concernId === s.id).forEach((task) => {
            line(t('pdf.linked_care', { name: taskTitle(task), every: everyLabel(taskEvery(task)) }), { indent: 8, size: 8.5 });
          });
        });
        allTreatments.filter((x) => x.pigId === p.id && !x.symptomId).forEach((x) => {
          line(treatmentSummary(x), { indent: 4, size: 9 });
        });
        y += 1;
      });
    }
    line(t('pdf.total', { money: money(data.total) }), { bold: true, size: 12 });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(150, 128, 113);
    doc.text(pdfSafe(t('pdf.footer')), M, 288);

    doc.save(`wheekly-vet-${todayISO()}.pdf`);
    toast(t('toast.pdf_saved'));
  } catch (err) {
    console.warn('jsPDF unavailable, falling back to print view', err);
    printableVetHistory(data);
    toast(t('toast.pdf_fallback'));
  }
}

/** The no-library fallback for the family list: one printable table. */
/** The family table as text, no DOM: what the printable page is made of. */
export function printableVetHistoryHTML(data) {
  const money = (n) => fmtMoney(n, getCurrency());
  const years = [];
  for (const visit of data.visits) {
    const year = (String(visit.date).match(/^(\d{4})/) || [])[1] || '';
    const last = years[years.length - 1];
    if (last && last.year === year) last.visits.push(visit);
    else years.push({ year, visits: [visit] });
  }
  const sections = years.map((bucket) => {
    const total = bucket.visits.reduce((n, v) => n + (Number(v.cost) || 0), 0);
    const rows = bucket.visits.map((v) => `<tr><td>${esc(fmtDate(v.date))}</td><td>${esc(v.pigName)}</td><td>${esc(v.reason || '')}</td><td>${esc(v.treatment || '')}</td><td>${money(v.cost)}</td></tr>`).join('');
    return `<h2>${esc(bucket.year)} <span class="total">${esc(t('vet.year_total', { money: money(total) }))}</span></h2>
    <table><tr><th>${esc(t('pdf.date_col'))}</th><th>${esc(t('vet.chon_col'))}</th><th>${esc(t('pdf.reason_col'))}</th><th>${esc(t('pdf.treatment_col'))}</th><th>${esc(t('pdf.cost_col'))}</th></tr>${rows}</table>`;
  }).join('');
  const plannedRows = (data.appointments || []).map((a) => `<tr><td>${esc(fmtDate(a.date))}</td><td>${esc(a.pigName)}</td><td>${esc(a.title)}</td><td>${esc(a.place || '')}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html lang="${esc(document.documentElement.lang || 'en-GB')}"><head><meta charset="utf-8"><title>Wheekly — ${esc(t('vet.title'))}</title>
  <style>body{font-family:system-ui,sans-serif;color:#3E2C24;margin:28px;line-height:1.45}h1{font-size:22px;margin:0}h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#8A6F60;border-bottom:1px solid #EADCCF;padding-bottom:4px;margin:22px 0 8px;display:flex;justify-content:space-between;gap:12px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #F1E6DA;vertical-align:top}.muted{color:#8A6F60;font-size:12px}.total{font-weight:700;margin-top:10px;text-transform:none;letter-spacing:0}@media print{body{margin:14mm}}</style></head>
  <body><h1>${esc(t('vet.title'))}</h1><p class="muted">${esc(t('vet.count', { n: data.visits.length }))} · ${esc(t('pdf.exported', { date: fmtDate(todayISO()) }))}</p>
  <h2>${esc(t('pdf.appointments'))}</h2>${plannedRows ? `<table><tr><th>${esc(t('pdf.date_col'))}</th><th>${esc(t('vet.chon_col'))}</th><th>${esc(t('pdf.reason_col'))}</th><th>${esc(t('form.appointment.place'))}</th></tr>${plannedRows}</table>` : `<p class="muted">${esc(t('pdf.no_appointments'))}</p>`}
  ${sections}
  <p class="total">${esc(t('pdf.total', { money: money(data.total) }))}</p>
  <p class="muted mt-26">${esc(t('pdf.printed_from'))}</p>
  </body></html>`;
  return html;
}

/** Open the page in a hidden frame and let the person print it. */
function printHTML(html) {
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

export function printableVetHistory(data) {
  printHTML(printableVetHistoryHTML(data));
}

/** The per-Chon printable page as text, no DOM. */
export function printableHistoryHTML(data) {
  const money = (n) => fmtMoney(n, getCurrency());
  const rows = data.weights.slice(-40).map((w) => `<tr><td>${esc(fmtDate(w.at))}</td><td>${fmtGrams(w.grams)} g</td></tr>`).join('');
  const care = data.careLogs.map((c) => `<tr><td>${esc(fmtDate(c.date))}</td><td>${esc(c.name)}</td></tr>`).join('');
  const syms = data.symptoms.map((s) => `<tr><td>${esc(fmtDate(s.date))}</td><td>${esc(s.title)}</td><td>${s.photoCount}</td></tr>`).join('');
  const visits = data.visits.map((v) => `<tr><td>${esc(fmtDate(v.date))}</td><td>${esc(v.reason || '')}</td><td>${esc(v.treatment || '')}</td><td>${money(v.cost)}</td></tr>`).join('');
  const planned = (data.appointments || []).map((a) => `<tr><td>${esc(fmtDate(a.date))}</td><td>${esc(a.title)}</td><td>${esc(a.place || '')}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html lang="${esc(document.documentElement.lang || 'en-GB')}"><head><meta charset="utf-8"><title>Wheekly — ${esc(data.pig.name)}</title>
  <style>body{font-family:system-ui,sans-serif;color:#3E2C24;margin:28px;line-height:1.45}h1{font-size:22px;margin:0}h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#8A6F60;border-bottom:1px solid #EADCCF;padding-bottom:4px;margin:22px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #F1E6DA;vertical-align:top}.muted{color:#8A6F60;font-size:12px}.total{font-weight:700;margin-top:10px}@media print{body{margin:14mm}}</style></head>
  <body><h1>${esc(data.pig.name)}</h1><p class="muted">${data.pig.birthdate ? esc(t('pdf.born', { date: fmtDate(data.pig.birthdate) })) : ''} ${esc(ageLabel(data.pig.birthdate) || '')} · ${esc(t('pdf.exported', { date: fmtDate(todayISO()) }))}</p>
  <h2>${esc(t('pdf.weight_history'))}</h2>${rows ? `<table>${rows}</table>` : `<p class="muted">${esc(t('pdf.no_weights_short'))}</p>`}
  <h2>${esc(t('pdf.care'))}</h2>${care ? `<table>${care}</table>` : `<p class="muted">${esc(t('pdf.no_care_short'))}</p>`}
  <h2>${esc(t('pdf.symptoms'))}</h2>${syms ? `<table><tr><th>${esc(t('pdf.date_col'))}</th><th>${esc(t('pdf.entry_col'))}</th><th>${esc(t('pdf.photos_col'))}</th></tr>${syms}</table>` : `<p class="muted">${esc(t('pdf.no_entries_short'))}</p>`}
  <h2>${esc(t('pdf.appointments'))}</h2>${planned ? `<table><tr><th>${esc(t('pdf.date_col'))}</th><th>${esc(t('pdf.reason_col'))}</th><th>${esc(t('form.appointment.place'))}</th></tr>${planned}</table>` : `<p class="muted">${esc(t('pdf.no_appointments'))}</p>`}
  <h2>${esc(t('pdf.visits'))}</h2>${visits ? `<table><tr><th>${esc(t('pdf.date_col'))}</th><th>${esc(t('pdf.reason_col'))}</th><th>${esc(t('pdf.treatment_col'))}</th><th>${esc(t('pdf.cost_col'))}</th></tr>${visits}</table><p class="total">${esc(t('pdf.total_short', { money: money(data.total) }))}</p>` : `<p class="muted">${esc(t('pdf.no_visits_short'))}</p>`}
  <h2>${esc(t('pdf.notes'))}</h2><p>${esc(data.pig.notes || '—')}</p>
  <p class="muted mt-26">${esc(t('pdf.printed_from'))}</p>
  </body></html>`;
  return html;
}

export function printableHistory(data) {
  printHTML(printableHistoryHTML(data));
}
