/* Wheekly — forms.js
   Bottom-sheet form markup. No data access, no side effects.
   Every value that comes from the database is escaped: the same markup is
   used for records restored from an imported backup. */
import { sheetHead, icon, blobURL } from './ui.js';
import { esc } from './text.js';
import { todayISO, everyLabel, normalizeEvery, taskEvery } from './model.js';

const optional = '<span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span>';

/* ------------------------------------------------------------------ */
/* pig                                                                 */
/* ------------------------------------------------------------------ */
export function pigFormHTML(pig = null) {
  const editing = !!(pig && pig.id);
  return `${sheetHead(editing ? 'Edit pig' : 'Add a pig')}
  <form data-form="pig" data-id="${esc(pig && pig.id || '')}" novalidate>
    <div class="field">
      <label for="pig-name">Name</label>
      <input id="pig-name" name="name" type="text" required maxlength="40" placeholder="Mocha" autocomplete="off" value="${esc(pig && pig.name || '')}">
    </div>
    <div class="field">
      <label>Profile photo</label>
      <div class="photo-pick">
        <div class="photo-preview" id="pig-photo-preview">${pig && pig.photo instanceof Blob ? `<img src="${blobURL(pig.photo)}" alt="">` : icon('camera')}</div>
        <label class="btn ghost sm file-btn">${editing ? 'Change photo' : 'Take or choose photo'}
          <input type="file" name="photo" accept="image/*" data-preview="pig-photo-preview">
        </label>
      </div>
      ${editing ? '<div class="hint">Pick a new photo to replace the current one; otherwise it stays as it is.</div>' : '<div class="hint">Optional. It\'s cropped square on the pig\'s page.</div>'}
    </div>
    <div class="field">
      <label for="pig-birth">Birthday ${optional}</label>
      <input id="pig-birth" name="birthdate" type="date" max="${todayISO()}" value="${esc(pig && pig.birthdate || '')}">
    </div>
    <div class="field">
      <label for="pig-notes">Notes ${optional}</label>
      <textarea id="pig-notes" name="notes" maxlength="600" placeholder="Loves parsley, hates the vacuum…">${esc(pig && pig.notes || '')}</textarea>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">${editing ? 'Save changes' : 'Add pig'}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-pig" data-pig="${esc(pig.id)}">Delete ${esc(pig.name)}</button></div>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* care task                                                           */
/* ------------------------------------------------------------------ */
const ICON_CHOICES = [
  ['heart', 'Heart'], ['pill', 'Pill'], ['scissors', 'Scissors'], ['basket', 'Basket'],
  ['home', 'Home'], ['note', 'Note'], ['leaf', 'Leaf'], ['scale', 'Scale'],
  ['camera', 'Camera'], ['receipt', 'Receipt'],
];

export function taskFormHTML(task = null, pigs = []) {
  const editing = !!(task && task.id);
  const ev = normalizeEvery(editing ? taskEvery(task) : { n: 1, unit: 'week' });
  const scope = editing && task.scope === 'household' ? 'household' : 'pigs';
  const chosen = editing && Array.isArray(task.pigIds) ? task.pigIds : [];
  const start = (task && task.startDate) || todayISO();
  return `${sheetHead(editing ? 'Care task' : 'New care task')}
  <form data-form="task" data-id="${esc(task && task.id || '')}" novalidate>
    <div class="field"><label for="task-name">What needs doing?</label>
      <input id="task-name" name="name" type="text" required maxlength="60" placeholder="Fresh hay refill" autocomplete="off" value="${esc(task && task.name || '')}"></div>

    <div class="field"><label for="task-icon">Icon</label>
      <select id="task-icon" name="icon">${ICON_CHOICES.map(([v, l]) => `<option value="${v}" ${((task && task.icon) || 'heart') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>

    <div class="field"><label>How often?</label>
      <div class="field-row" style="display:flex;gap:8px;align-items:flex-end">
        <div class="field" style="margin:0;flex:0 0 92px"><label for="task-n">Every</label>
          <input id="task-n" name="n" type="number" inputmode="numeric" min="1" max="365" step="1" value="${ev.n}" style="width:100%"></div>
        <div class="field" style="margin:0;flex:1"><label for="task-unit">Unit</label>
          <select id="task-unit" name="unit">
            <option value="day" ${ev.unit === 'day' ? 'selected' : ''}>day(s)</option>
            <option value="week" ${ev.unit === 'week' ? 'selected' : ''}>week(s)</option>
            <option value="month" ${ev.unit === 'month' ? 'selected' : ''}>month(s)</option>
          </select></div>
      </div>
      <div class="hint" id="task-every-hint">${esc(everyLabel(ev))}</div>
    </div>

    <div class="field" id="task-pigs-field"><label>Who is it for?</label>
      <div class="radio-cards">
        <label><input type="radio" name="scope" value="pigs" ${scope === 'pigs' ? 'checked' : ''}><span>Chosen pigs<small>one reminder per pig</small></span></label>
        <label><input type="radio" name="scope" value="household" ${scope === 'household' ? 'checked' : ''}><span>The household<small>one shared reminder</small></span></label>
      </div>
      <div id="task-pigs-block"${scope === 'household' ? ' hidden' : ''}>
        <div class="chip-pick" id="task-pigs">
          ${pigs.length ? pigs.map((p) => `<label class="chip"><input type="checkbox" name="pigIds" value="${esc(p.id)}" ${chosen.includes(p.id) ? 'checked' : ''}><span>${esc(p.name)}</span></label>`).join('') : '<span class="tiny muted">Add a pig first — the task will then follow every pig.</span>'}
        </div>
        <div class="hint">Untick a pig and this task stops appearing on its page.</div>
      </div>
    </div>

    <div class="field"><label for="task-start">Start date</label>
      <input id="task-start" name="startDate" type="date" value="${esc(start)}" max="${todayISO()}">
      <div class="hint">The first reminder is counted from here until the first tick.</div>
    </div>

    <div class="field"><label class="row-check"><input type="checkbox" name="paused" ${editing && task.paused ? 'checked' : ''}> <span>Pause this task</span></label></div>

    <div class="btn-row"><button class="btn block" type="submit">${editing ? 'Save task' : 'Create task'}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block ghost" type="button" data-action="toggle-task-pause" data-task="${esc(task.id)}">${task.paused ? 'Resume task' : 'Pause task'}</button></div>
  <div class="btn-row"><button class="btn block ghost" type="button" data-action="toggle-task-archive" data-task="${esc(task.id)}">${task.archivedAt ? 'Unarchive task' : 'Archive task'}</button></div>
  <div class="btn-row"><button class="btn block danger" type="button" data-action="delete-task" data-task="${esc(task.id)}">Delete task</button></div>
  <p class="tiny muted" style="margin:10px 0 0">Archiving keeps the history and the PDF; deleting asks whether to keep the past check-ins.</p>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* symptom dossier + check-ins                                         */
/* ------------------------------------------------------------------ */
export function symptomFormHTML(pigId, pigs, symptom = null) {
  const editing = !!(symptom && symptom.id);
  const chosenPig = (symptom && symptom.pigId) || pigId || (pigs[0] && pigs[0].id) || '';
  return `${sheetHead(editing ? 'Edit symptom' : 'New symptom')}
  <form data-form="symptom" data-id="${esc(symptom && symptom.id || '')}" data-pig="${esc(chosenPig)}" novalidate>
    <div class="field"><label for="sym-pig">Pig</label>
      <select id="sym-pig" name="pigId" required ${editing ? 'disabled' : ''}>${pigs.map((p) => `<option value="${esc(p.id)}" ${p.id === chosenPig ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="sym-title">What did you notice?</label>
      <input id="sym-title" name="title" type="text" required maxlength="80" placeholder="Crusty nose, small bald patch…" autocomplete="off" value="${esc(symptom && symptom.title || '')}"></div>
    <div class="field"><label for="sym-date">Day 0 — when did it start?</label>
      <input id="sym-date" name="date" type="date" value="${esc(symptom && symptom.startDate || todayISO())}" max="${todayISO()}" required></div>
    ${editing ? '' : `<div class="field"><label>First photo</label>
      <label class="btn ghost sm file-btn" style="width:100%">Take or choose a photo
        <input type="file" name="photos" accept="image/*" multiple data-preview="sym-preview">
      </label>
      <div class="thumb-grid" id="sym-preview" style="margin-top:8px"></div>
      <div class="hint">Photos taken today; you can add dated check-ins later from the dossier.</div>
    </div>
    <div class="field"><label for="sym-note">Short note ${optional}</label>
      <input id="sym-note" name="note" type="text" maxlength="160" placeholder="Only on the left side…" autocomplete="off"></div>`}
    <div class="btn-row"><button class="btn block" type="submit">${editing ? 'Save' : 'Create dossier'}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-symptom" data-symptom="${esc(symptom.id)}">Delete this dossier</button></div>` : ''}`;
}

export function checkinFormHTML(symptom) {
  return `${sheetHead('Add a check-in')}
  <form data-form="checkin" data-id="${esc(symptom.id)}" novalidate>
    <div class="field"><label for="ci-date">Date</label>
      <input id="ci-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label>Photo</label>
      <label class="btn ghost sm file-btn" style="width:100%">Take or choose a photo
        <input type="file" name="photo" accept="image/*" data-preview="ci-preview" required>
      </label>
      <div class="photo-preview" id="ci-preview" style="margin-top:10px;aspect-ratio:4/3">${icon('camera')}</div>
    </div>
    <div class="field"><label for="ci-note">Short note ${optional}</label>
      <input id="ci-note" name="note" type="text" maxlength="160" placeholder="A little less red today…" autocomplete="off"></div>
    <div class="btn-row"><button class="btn block" type="submit">Save check-in</button></div>
  </form>`;
}

/* ------------------------------------------------------------------ */
/* weights                                                             */
/* ------------------------------------------------------------------ */
export function weightFormHTML(pig, weight) {
  return `${sheetHead('Edit weigh-in')}
  <form data-form="weight" data-id="${esc(weight.id)}" data-pig="${esc(pig.id)}" novalidate>
    <div class="field"><label for="edit-grams">Weight in grams</label>
      <input id="edit-grams" name="grams" type="number" inputmode="numeric" min="50" max="3000" step="1" value="${Number(weight.grams)}" required></div>
    <div class="field"><label for="edit-at">Date</label>
      <input id="edit-at" name="at" type="date" value="${esc(weight.at)}" max="${todayISO()}" required></div>
    <div class="btn-row"><button class="btn block" type="submit">Save</button></div>
  </form>
  <div class="btn-row"><button class="btn block danger" type="button" data-action="delete-weight" data-weight="${esc(weight.id)}" data-pig="${esc(pig.id)}">Delete this weigh-in</button></div>`;
}

/* ------------------------------------------------------------------ */
/* vet visits                                                          */
/* ------------------------------------------------------------------ */
export function visitFormHTML(pigId, pigs, visit = null) {
  const editing = !!(visit && visit.id);
  const chosenPig = (visit && visit.pigId) || pigId || (pigs[0] && pigs[0].id) || '';
  return `${sheetHead(editing ? 'Edit vet visit' : 'Vet visit')}
  <form data-form="visit" data-id="${esc(visit && visit.id || '')}" data-pig="${esc(chosenPig)}" novalidate>
    <div class="field"><label for="visit-pig">Pig</label>
      <select id="visit-pig" name="pigId" required>${pigs.map((p) => `<option value="${esc(p.id)}" ${p.id === chosenPig ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="visit-date">Date</label>
      <input id="visit-date" name="date" type="date" value="${esc(visit && visit.date || todayISO())}" max="${todayISO()}" required></div>
    <div class="field"><label for="visit-reason">Reason</label>
      <input id="visit-reason" name="reason" type="text" required maxlength="80" placeholder="Check-up, nail clip, sneezing…" autocomplete="off" value="${esc(visit && visit.reason || '')}"></div>
    <div class="field"><label for="visit-treatment">Treatment / notes ${optional}</label>
      <textarea id="visit-treatment" name="treatment" maxlength="400" placeholder="Antibiotics, dosage, follow-up…">${esc(visit && visit.treatment || '')}</textarea></div>
    <div class="field"><label for="visit-cost">Cost</label>
      <input id="visit-cost" name="cost" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="${visit && visit.cost != null ? Number(visit.cost) : ''}"></div>
    <div class="field"><label>Invoice photo ${optional}</label>
      <div class="photo-pick">
        <div class="photo-preview" id="invoice-preview">${visit && visit.invoice instanceof Blob ? `<img src="${blobURL(visit.invoice)}" alt="">` : icon('receipt')}</div>
        <label class="btn ghost sm file-btn">${editing && visit.invoice ? 'Change photo' : 'Add photo'}
          <input type="file" name="invoice" accept="image/*" data-preview="invoice-preview">
        </label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">${editing ? 'Save changes' : 'Save visit'}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-visit" data-visit="${esc(visit.id)}" data-pig="${esc(chosenPig)}">Delete this visit</button></div>` : ''}`;
}
