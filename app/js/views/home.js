/* Wheekly — views/home.js
   "What do I do right now?" in that order: weight alerts, what is due,
   the herd, and a gentle backup nudge. Nothing else competes for the top. */
import { getPigs, careRows, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtShort, daysBetween, todayISO, plural, todoCount, groupCareRows } from '../model.js';
import { careGroupHTML } from './care.js';

const WEIGH_AFTER_DAYS = 7;
const BACKUP_AFTER_DAYS = 14;

export function lastExportISO() {
  try { return localStorage.getItem('wheekly.lastExport') || ''; } catch { return ''; }
}

function weighRowHTML(pig, days, never) {
  const when = never
    ? 'No weigh-in yet'
    : `Last weighed ${plural(days, 'day', 'days')} ago`;
  return `<div class="care-row weigh-due">
    <span class="care-icon" aria-hidden="true">${icon('scale')}</span>
    <span class="grow"><b>${esc(pig.name)}</b><span class="meta">${esc(when)}</span></span>
    <a class="btn sm soft" href="#/weigh?pig=${esc(pig.id)}">Weigh</a>
  </div>`;
}

function backupNudge(pigs) {
  const last = lastExportISO();
  const since = last ? String(last).slice(0, 10) : (pigs[0] ? String(pigs[0].createdAt).slice(0, 10) : todayISO());
  const days = daysBetween(since, todayISO());
  if (days < BACKUP_AFTER_DAYS) return '';
  return `<div class="card backup-nudge">
    <div class="card-row">
      <span class="empty-art" aria-hidden="true">${icon('download')}</span>
      <div class="grow">
        <b>${last ? `Last backup ${plural(days, 'day', 'days')} ago` : 'No backup yet'}</b>
        <p class="tiny muted mt-2">A single file keeps every photo and weigh-in safe if this browser is ever cleared.</p>
      </div>
    </div>
    <div class="btn-row"><button class="btn ghost sm" data-action="export-backup">${icon('download')} Export backup</button></div>
  </div>`;
}

export async function viewHome() {
  const pigs = await getPigs();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (!pigs.length) {
    return `${pageHead(greet, dateLine)}
    <div class="card start-card">
      <div class="empty-art big" aria-hidden="true">${icon('pig')}</div>
      <h2>Start with one small pig</h2>
      <p class="muted">A name and a photo is plenty. Everything you log after that stays on this device — no account, no cloud.</p>
      <button class="btn block" data-action="open-pig-form">${icon('plus')} Add your first pig</button>
      <p class="tiny muted center mt-10"><button class="link-plain" type="button" data-action="pick-import">Restore from a backup</button></p>
      <p class="tiny muted center mt-14">Weigh-ins, care reminders, symptom photos and vet costs — in one quiet place.</p>
    </div>`;
  }

  const rows = await careRows();
  const groups = groupCareRows(rows.filter((r) => !r.task.archivedAt));
  const attention = groups.filter((g) => g.state === 'overdue' || g.state === 'today');
  const alerts = [];
  const weighDue = [];

  for (const pig of pigs) {
    const pts = await weightsFor(pig.id);
    const alert = weightDropAlert(pts);
    if (alert) alerts.push({ pig, alert });
    const sum = weightSummary(pts);
    const since = sum.latest ? sum.latest.at : String(pig.createdAt).slice(0, 10);
    const days = daysBetween(since, todayISO());
    pig._lastAt = sum.latest ? sum.latest.at : null;
    pig._grams = sum.latest ? sum.latest.grams : null;
    if (days >= WEIGH_AFTER_DAYS) weighDue.push({ pig, days, never: !sum.latest });
  }
  weighDue.sort((a, b) => b.days - a.days);

  const careTodo = todoCount(rows);
  const shownCare = attention.slice(0, 4);
  const shownWeigh = weighDue.slice(0, 3);

  const todo = [];
  if (shownCare.length) todo.push(...shownCare.map((group) => careGroupHTML(group, { compact: true, showLast: false })));
  if (shownWeigh.length) todo.push(...shownWeigh.map(({ pig, days, never }) => weighRowHTML(pig, days, never)));
  const hidden = attention.length - shownCare.length;

  return `${pageHead(greet, dateLine)}

  ${alerts.map(({ pig, alert }) => alertBlock(alert, pig.name, { compact: true, pigId: pig.id })).join('')}

  <div class="section mt-18">
    <div class="section-head">
      <h2>To do now${careTodo ? ` <span class="count-dot">${careTodo}</span>` : ''}</h2>
      ${attention.length ? '<a href="#/care">All care</a>' : ''}
    </div>
    ${todo.length
      ? `${todo.join('')}${hidden > 0 ? `<p class="tiny muted more-line">+ ${hidden} more in Care</p>` : ''}`
      : `<div class="card calm-card">
          <span class="empty-art" aria-hidden="true">${icon('leaf')}</span>
          <div>
            <b>Nothing needs you right now</b>
            <p class="tiny muted mt-2">A good moment to sit with them, or weigh whoever feels lighter.</p>
          </div>
        </div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>Your herd</h2><a href="#/pigs">Manage</a></div>
    <div class="pig-strip">
      ${pigs.map((p) => `<a class="pig-chip" href="#/pig/${esc(p.id)}">${pigAvatar(p)}<span>${esc(p.name)}</span></a>`).join('')}
      <a class="pig-chip add-chip" href="#/pigs" data-action="open-pig-form"><span class="avatar" aria-hidden="true">+</span><span>Add pig</span></a>
    </div>
    <p class="tiny muted strip-note">${pigs.map((p) => `${esc(p.name)}${p._grams ? ' ' + fmtGrams(p._grams) + ' g' : ''}`).join(' · ')}</p>
  </div>

  ${backupNudge(pigs)}`;
}
