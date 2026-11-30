/* Wheekly — views/home.js
   "What do I do right now?" in that order: weight alerts, what is due,
   the herd, and a gentle backup nudge. Nothing else competes for the top. */
import { getPigs, careRows, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, daysBetween, todayISO, todoCount, groupCareRows } from '../model.js';
import { t, localeTag } from '../i18n/index.js';
import { careGroupHTML } from './care.js';

const WEIGH_AFTER_DAYS = 7;
const BACKUP_AFTER_DAYS = 14;

export function lastExportISO() {
  try { return localStorage.getItem('wheekly.lastExport') || ''; } catch { return ''; }
}

function weighRowHTML(pig, days, never) {
  const when = never
    ? t('home.no_weigh')
    : t('home.last_weighed', { n: days });
  return `<div class="care-row weigh-due">
    <span class="care-icon" aria-hidden="true">${icon('scale')}</span>
    <span class="grow"><b>${esc(pig.name)}</b><span class="meta">${esc(when)}</span></span>
    <a class="btn sm soft" href="#/weigh?pig=${esc(pig.id)}">${esc(t('pig.weigh'))}</a>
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
        <b>${esc(last ? t('home.backup_last', { n: days }) : t('home.backup_never'))}</b>
        <p class="tiny muted mt-2">${esc(t('home.backup_body'))}</p>
      </div>
    </div>
    <div class="btn-row"><button class="btn ghost sm" data-action="export-backup">${icon('download')} ${esc(t('home.export_backup'))}</button></div>
  </div>`;
}

export async function viewHome() {
  const pigs = await getPigs();
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');
  const dateLine = new Date().toLocaleDateString(localeTag(), { weekday: 'long', day: 'numeric', month: 'long' });

  if (!pigs.length) {
    return `${pageHead(greet, dateLine)}
    <div class="card start-card">
      <div class="empty-art big" aria-hidden="true">${icon('pig')}</div>
      <h2>${esc(t('home.start_title'))}</h2>
      <p class="muted">${esc(t('home.start_body'))}</p>
      <button class="btn block" data-action="open-pig-form">${icon('plus')} ${esc(t('home.add_first_pig'))}</button>
      <p class="tiny muted center mt-10"><button class="link-plain" type="button" data-action="pick-import">${esc(t('home.restore'))}</button></p>
      <p class="tiny muted center mt-14">${esc(t('home.start_foot'))}</p>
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
      <h2>${esc(t('home.todo'))}${careTodo ? ` <span class="count-dot">${careTodo}</span>` : ''}</h2>
      ${attention.length ? `<a href="#/care">${esc(t('home.all_care'))}</a>` : ''}
    </div>
    ${todo.length
      ? `${todo.join('')}${hidden > 0 ? `<p class="tiny muted more-line">${esc(t('home.more_in_care', { n: hidden }))}</p>` : ''}`
      : `<div class="card calm-card">
          <span class="empty-art" aria-hidden="true">${icon('leaf')}</span>
          <div>
            <b>${esc(t('home.nothing_title'))}</b>
            <p class="tiny muted mt-2">${esc(t('home.nothing_body'))}</p>
          </div>
        </div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>${esc(t('home.herd'))}</h2><a href="#/pigs">${esc(t('home.manage'))}</a></div>
    <div class="pig-strip">
      ${pigs.map((p) => `<a class="pig-chip" href="#/pig/${esc(p.id)}">${pigAvatar(p)}<span>${esc(p.name)}</span></a>`).join('')}
      <a class="pig-chip add-chip" href="#/pigs" data-action="open-pig-form"><span class="avatar" aria-hidden="true">+</span><span>${esc(t('home.add_pig'))}</span></a>
    </div>
    <p class="tiny muted strip-note">${pigs.map((p) => `${esc(p.name)}${p._grams ? ' ' + fmtGrams(p._grams) + ' g' : ''}`).join(' · ')}</p>
  </div>

  ${backupNudge(pigs)}`;
}
