/* Wheekly — views/home.js */
import { getPigs, careRows, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, deltaChip, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtShort } from '../model.js';
import { careRowHTML } from './care.js';

export async function viewHome() {
  const pigs = await getPigs();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (!pigs.length) {
    return `${pageHead(greet, 'Wheekly', dateLine)}
    <div class="card" style="text-align:center;padding:30px 22px">
      <div class="empty-art" style="width:78px;height:78px;background:var(--rose)">${icon('pig')}</div>
      <h2 style="margin-top:10px">Start with one small pig</h2>
      <p class="muted" style="font-size:.92rem">Add a name and a photo. Everything you log after that stays on this device — no account, no cloud.</p>
      <button class="btn block" data-action="open-pig-form">${icon('plus')} Add your first pig</button>
      <p class="tiny muted" style="margin:14px 0 0">Weigh-ins, care reminders, symptom photos and vet costs — in one quiet place.</p>
    </div>`;
  }

  const rows = await careRows();
  const attention = rows.filter((r) => r.state === 'overdue' || r.state === 'today');
  const alerts = [];
  const cards = [];
  for (const pig of pigs) {
    const pts = await weightsFor(pig.id);
    const sum = weightSummary(pts);
    const alert = weightDropAlert(pts);
    if (alert) alerts.push({ pig, alert });
    cards.push(`<a class="pig-row" href="#/pig/${esc(pig.id)}">
      ${pigAvatar(pig)}
      <span class="grow"><strong>${esc(pig.name)}</strong>
        <span class="meta">${sum.latest ? fmtGrams(sum.latest.grams) + ' g · ' + fmtShort(sum.latest.at) : 'No weigh-in yet'}</span></span>
      <span class="last">${sum.latest ? `<b>${fmtGrams(sum.latest.grams)} g</b>${deltaChip(sum.delta)}` : `<span class="pill due">weigh</span>`}</span>
    </a>`);
  }

  return `${pageHead(greet, 'Today', dateLine)}

  <div class="pig-strip">
    ${pigs.map((p) => `<a class="pig-chip" href="#/pig/${esc(p.id)}">${pigAvatar(p)}<span>${esc(p.name)}</span></a>`).join('')}
    <a class="pig-chip add-chip" href="#/pigs" data-action="open-pig-form"><span class="avatar">+</span><span>Add pig</span></a>
  </div>

  <div class="section">
    <div class="card flat" style="background:var(--cream-2);border:0">
      <div class="card-row">
        <div class="grow">
          <span class="eyebrow">Weekly ritual</span>
          <h2 style="margin:8px 0 2px">Who's on the scale?</h2>
          <p class="muted" style="margin:0;font-size:.88rem">One step each week is enough to catch a trend early.</p>
        </div>
      </div>
      <div class="btn-row"><a class="btn block" href="#/weigh">${icon('scale')} Start a weigh-in</a></div>
    </div>
  </div>

  ${alerts.map(({ pig, alert }) => alertBlock(alert, pig.name)).join('')}

  ${attention.length ? `<div class="section">
    <div class="section-head"><h2>Due today</h2><a href="#/care">All care</a></div>
    ${attention.slice(0, 3).map(careRowHTML).join('')}
    ${attention.length > 3 ? `<p class="tiny muted" style="margin:2px 2px 0">+ ${attention.length - 3} more in Care</p>` : ''}
  </div>` : ''}

  <div class="section">
    <div class="section-head"><h2>Pigs</h2><a href="#/pigs">Manage</a></div>
    <div class="pig-list">${cards.join('')}</div>
  </div>

  <p class="tiny muted center" style="margin-top:26px">Everything lives in this browser. Back it up from More → Export backup.</p>`;
}
