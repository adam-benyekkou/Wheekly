/* Wheekly — forms.js
   Bottom-sheet form markup. No data access, no side effects.
   Every value that comes from the database is escaped: the same markup is
   used for records restored from an imported backup. Labels come from the
   active language; the text a person typed is never translated. */
import { sheetHead, icon, blobURL, pigAvatar } from './ui.js';
import { esc } from './text.js';
import { todayISO, everyTitle, normalizeEvery, taskEvery, taskTitle, isValidISODate } from './model.js';
import { t } from './i18n/index.js';

const optional = () => `<span class="muted label-plain">${esc(t('common.optional'))}</span>`;

/* Picking the Chon a dossier or a visit belongs to. A native <select> cannot
   show a photo, so the same .pig-check rows as the care scope carry the face.
   The radios keep the `pigId` field every form already reads. */
function lockedPigRow(pig) {
  return `<div class="pig-locked">
            ${pigAvatar(pig, 'xs', { cls: 'pig-check-avatar' })}
            <span class="pig-check-name">${esc(pig.name)}</span>
            <input type="hidden" name="pigId" value="${esc(pig.id)}">
          </div>`;
}

function pigChoiceRows(pigs, chosen, disabled = false) {
  return `<div class="pig-checks" role="radiogroup">${pigs.map((p) => `<label class="pig-check">
            <input type="radio" name="pigId" value="${esc(p.id)}" ${p.id === chosen ? 'checked' : ''} ${disabled ? 'disabled' : ''} required>
            ${pigAvatar(p, 'xs', { cls: 'pig-check-avatar' })}
            <span class="pig-check-name">${esc(p.name)}</span>
            <span class="pig-check-mark" aria-hidden="true">${icon('check')}</span>
          </label>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/* pig                                                                 */
/* ------------------------------------------------------------------ */
export function pigFormHTML(pig = null) {
  const editing = !!(pig && pig.id);
  /* A Chon can be here without a known birthday. The checkbox is the only
     thing that decides: checked means no date is stored at all. */
  const birthUnknown = editing && !pig.birthdate;
  return `${sheetHead(t(editing ? 'form.pig.edit_title' : 'form.pig.add_title'))}
  <form data-form="pig" data-id="${esc(pig && pig.id || '')}" novalidate>
    <div class="field">
      <label for="pig-name">${esc(t('form.pig.name'))}</label>
      <input id="pig-name" name="name" type="text" required maxlength="40" placeholder="${esc(t('form.pig.name_ph'))}" autocomplete="off" value="${esc(pig && pig.name || '')}">
    </div>
    <div class="field">
      <label>${esc(t('form.pig.photo'))}</label>
      <div class="photo-pick">
        <div class="photo-preview" id="pig-photo-preview">${pig && pig.photo instanceof Blob ? `<img src="${blobURL(pig.photo)}" alt="">` : icon('camera')}</div>
        <label class="btn ghost sm file-btn">${esc(t(editing ? 'form.pig.change_photo' : 'form.pig.pick_photo'))}
          <input type="file" name="photo" accept="image/*" data-preview="pig-photo-preview">
        </label>
      </div>
      <div class="hint">${esc(t(editing ? 'form.pig.photo_hint_edit' : 'form.pig.photo_hint_new'))}</div>
    </div>
    <div class="field">
      <label for="pig-birth">${esc(t('form.pig.birthday'))} ${optional()}</label>
      <input id="pig-birth" name="birthdate" type="date" max="${todayISO()}" value="${esc(pig && pig.birthdate || '')}"${birthUnknown ? ' disabled' : ''}>
    </div>
    <div class="field">
      <label class="row-check"><input type="checkbox" name="birthUnknown" ${birthUnknown ? 'checked' : ''}> <span>${esc(t('form.pig.birth_unknown'))}</span></label>
    </div>
    <div class="field">
      <label for="pig-notes">${esc(t('form.pig.notes'))} ${optional()}</label>
      <textarea id="pig-notes" name="notes" maxlength="600" placeholder="${esc(t('form.pig.notes_ph'))}">${esc(pig && pig.notes || '')}</textarea>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">${esc(t(editing ? 'common.save_changes' : 'form.pig.add_btn'))}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-pig" data-pig="${esc(pig.id)}">${esc(t('form.pig.delete', { name: pig.name }))}</button></div>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* care task                                                           */
/* ------------------------------------------------------------------ */
const ICON_CHOICES = ['heart', 'pill', 'scissors', 'basket', 'home', 'note', 'leaf', 'scale', 'camera', 'receipt'];

export function taskFormHTML(task = null, pigs = [], lockedPig = null) {
  const editing = !!(task && task.id);
  /* A task created from a Chon's page is already for that Chon: no scope
     question, no picker. Editing keeps the full form, a task can be shared. */
  const locked = !editing && !!lockedPig;
  const ev = normalizeEvery(editing ? taskEvery(task) : { n: 1, unit: 'week' });
  const scope = editing && task.scope === 'household' ? 'household' : 'pigs';
  const chosen = editing && Array.isArray(task.pigIds) ? task.pigIds : [];
  const start = (task && task.startDate) || todayISO();
  /* The date field starts on the task's own first due date when it has one,
     otherwise on its historical start date, otherwise today. */
  const prefill = editing && isValidISODate(task.firstDue) ? task.firstDue : start;
  return `${sheetHead(t(editing ? 'form.task.edit_title' : 'form.task.new_title'))}
  <form data-form="task" data-id="${esc(task && task.id || '')}" novalidate>
    <div class="field"><label for="task-name">${esc(t('form.task.name'))}</label>
      <input id="task-name" name="name" type="text" required maxlength="60" placeholder="${esc(t('form.task.name_ph'))}" autocomplete="off" value="${esc(editing ? taskTitle(task) : '')}"></div>

    <div class="field"><label for="task-icon">${esc(t('form.task.icon'))}</label>
      <select id="task-icon" name="icon">${ICON_CHOICES.map((v) => `<option value="${v}" ${((task && task.icon) || 'heart') === v ? 'selected' : ''}>${esc(t('icon.' + v))}</option>`).join('')}</select></div>

    <div class="field"><label>${esc(t('form.task.how_often'))}</label>
      <div class="field-row m-0">
        <div class="field m-0 every-n"><label for="task-n">${esc(t('form.task.every'))}</label>
          <input class="w-full" id="task-n" name="n" type="number" inputmode="numeric" min="1" max="365" step="1" value="${ev.n}"></div>
        <div class="field m-0 flex-1"><label for="task-unit">${esc(t('form.task.unit'))}</label>
          <select id="task-unit" name="unit">
            <option value="day" ${ev.unit === 'day' ? 'selected' : ''}>${esc(t('form.task.unit.day'))}</option>
            <option value="week" ${ev.unit === 'week' ? 'selected' : ''}>${esc(t('form.task.unit.week'))}</option>
            <option value="month" ${ev.unit === 'month' ? 'selected' : ''}>${esc(t('form.task.unit.month'))}</option>
          </select></div>
      </div>
      <div class="hint" id="task-every-hint" aria-live="polite">${esc(everyTitle(ev))}</div>
    </div>

    ${locked ? `<div class="field"><span class="field-label">${esc(t('form.task.for_whom'))}</span>
      ${lockedPigRow(lockedPig)}
      <input type="hidden" name="scope" value="pigs">
      <input type="hidden" name="pigIds" value="${esc(lockedPig.id)}">
    </div>` : `<div class="field" id="task-pigs-field"><label>${esc(t('form.task.for_whom'))}</label>
      <div class="radio-cards">
        <label><input type="radio" name="scope" value="pigs" ${scope === 'pigs' ? 'checked' : ''}><span>${esc(t('form.task.scope_pigs'))}<small>${esc(t('form.task.scope_pigs_sub'))}</small></span></label>
        <label><input type="radio" name="scope" value="household" ${scope === 'household' ? 'checked' : ''}><span>${esc(t('form.task.scope_household'))}<small>${esc(t('form.task.scope_household_sub'))}</small></span></label>
      </div>
      <div id="task-pigs-block"${scope === 'household' ? ' hidden' : ''}>
        <div class="pig-checks" id="task-pigs">
          ${pigs.length ? pigs.map((p) => `<label class="pig-check">
            <input type="checkbox" name="pigIds" value="${esc(p.id)}" ${chosen.includes(p.id) ? 'checked' : ''}>
            ${pigAvatar(p, 'xs', { cls: 'pig-check-avatar' })}
            <span class="pig-check-name">${esc(p.name)}</span>
            <span class="pig-check-mark" aria-hidden="true">${icon('check')}</span>
          </label>`).join('') : `<span class="tiny muted">${esc(t('form.task.no_pig_chip'))}</span>`}
        </div>
        <div class="hint">${esc(t('form.task.chip_hint'))}</div>
      </div>
    </div>`}

    <div class="field"><label for="task-first-due">${esc(t('form.task.start'))}</label>
      <input id="task-first-due" name="firstDue" type="date" value="${esc(prefill)}" data-prefill="${esc(prefill)}">
      <div class="hint">${esc(t('form.task.start_hint'))}</div>
    </div>

    <div class="field"><label class="row-check"><input type="checkbox" name="paused" ${editing && task.paused ? 'checked' : ''}> <span>${esc(t('form.task.pause'))}</span></label></div>

    <div class="btn-row"><button class="btn block" type="submit">${esc(t(editing ? 'form.task.save' : 'form.task.create'))}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block ghost" type="button" data-action="toggle-task-pause" data-task="${esc(task.id)}">${esc(t(task.paused ? 'form.task.resume' : 'form.task.pause_btn'))}</button></div>
  <div class="btn-row"><button class="btn block ghost" type="button" data-action="toggle-task-archive" data-task="${esc(task.id)}">${esc(t(task.archivedAt ? 'form.task.unarchive' : 'form.task.archive'))}</button></div>
  <div class="btn-row"><button class="btn block danger" type="button" data-action="delete-task" data-task="${esc(task.id)}">${esc(t('form.task.delete'))}</button></div>
  <p class="tiny muted mt-10">${t('form.task.foot')}</p>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* symptom dossier + check-ins                                         */
/* ------------------------------------------------------------------ */
export function symptomFormHTML(pigId, pigs, symptom = null, lockPig = false) {
  const editing = !!(symptom && symptom.id);
  const chosenPig = (symptom && symptom.pigId) || pigId || (pigs[0] && pigs[0].id) || '';
  /* Launched from a Chon's page, the dossier is already for that Chon. */
  const locked = !editing && lockPig ? pigs.find((p) => p.id === chosenPig) : null;
  return `${sheetHead(t(editing ? 'form.symptom.edit_title' : 'form.symptom.new_title'))}
  <form data-form="symptom" data-id="${esc(symptom && symptom.id || '')}" data-pig="${esc(chosenPig)}" novalidate>
    <div class="field"><span class="field-label">${esc(t('form.symptom.pig'))}</span>
      ${locked ? lockedPigRow(locked) : pigChoiceRows(pigs, chosenPig, editing)}</div>
    <div class="field"><label for="sym-title">${esc(t('form.symptom.what'))}</label>
      <input id="sym-title" name="title" type="text" required maxlength="80" placeholder="${esc(t('form.symptom.what_ph'))}" autocomplete="off" value="${esc(symptom && symptom.title || '')}"></div>
    <div class="field"><label for="sym-date">${esc(t('form.symptom.day0'))}</label>
      <input id="sym-date" name="date" type="date" value="${esc(symptom && symptom.startDate || todayISO())}" max="${todayISO()}" required></div>
    ${editing ? '' : `<div class="field"><label>${esc(t('form.symptom.first_photo'))}</label>
      <label class="btn ghost sm file-btn w-full">${esc(t('form.symptom.pick_photo'))}
        <input type="file" name="photos" accept="image/*" multiple data-preview="sym-preview">
      </label>
      <div class="thumb-grid mt-8" id="sym-preview"></div>
      <div class="hint">${esc(t('form.symptom.photo_hint'))}</div>
    </div>
    <div class="field"><label for="sym-note">${esc(t('form.symptom.note'))} ${optional()}</label>
      <input id="sym-note" name="note" type="text" maxlength="160" placeholder="${esc(t('form.symptom.note_ph'))}" autocomplete="off"></div>`}
    <div class="btn-row"><button class="btn block" type="submit">${esc(t(editing ? 'form.symptom.save' : 'form.symptom.create'))}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-symptom" data-symptom="${esc(symptom.id)}">${esc(t('form.symptom.delete'))}</button></div>` : ''}`;
}

export function checkinFormHTML(symptom) {
  return `${sheetHead(t('form.checkin.title'))}
  <form data-form="checkin" data-id="${esc(symptom.id)}" novalidate>
    <div class="field"><label for="ci-date">${esc(t('common.date'))}</label>
      <input id="ci-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label>${esc(t('form.checkin.photo'))}</label>
      <label class="btn ghost sm file-btn w-full">${esc(t('form.symptom.pick_photo'))}
        <input type="file" name="photo" accept="image/*" data-preview="ci-preview" required>
      </label>
      <div class="photo-preview mt-10 photo-preview-wide" id="ci-preview">${icon('camera')}</div>
    </div>
    <div class="field"><label for="ci-note">${esc(t('form.symptom.note'))} ${optional()}</label>
      <input id="ci-note" name="note" type="text" maxlength="160" placeholder="${esc(t('form.checkin.note_ph'))}" autocomplete="off"></div>
    <div class="btn-row"><button class="btn block" type="submit">${esc(t('form.checkin.save'))}</button></div>
  </form>`;
}

/* ------------------------------------------------------------------ */
/* weights                                                             */
/* ------------------------------------------------------------------ */
export function weightFormHTML(pig, weight) {
  return `${sheetHead(t('form.weight.title'))}
  <form data-form="weight" data-id="${esc(weight.id)}" data-pig="${esc(pig.id)}" novalidate>
    <div class="field"><label for="edit-grams">${esc(t('form.weight.grams'))}</label>
      <input id="edit-grams" name="grams" type="number" inputmode="numeric" min="50" max="3000" step="1" value="${Number(weight.grams)}" required></div>
    <div class="field"><label for="edit-at">${esc(t('common.date'))}</label>
      <input id="edit-at" name="at" type="date" value="${esc(weight.at)}" max="${todayISO()}" required></div>
    <div class="btn-row"><button class="btn block" type="submit">${esc(t('common.save'))}</button></div>
  </form>
  <div class="btn-row"><button class="btn block danger" type="button" data-action="delete-weight" data-weight="${esc(weight.id)}" data-pig="${esc(pig.id)}">${esc(t('form.weight.delete'))}</button></div>`;
}

/* ------------------------------------------------------------------ */
/* vet visits                                                          */
/* ------------------------------------------------------------------ */
export function visitFormHTML(pigId, pigs, visit = null, lockPig = false) {
  const editing = !!(visit && visit.id);
  const chosenPig = (visit && visit.pigId) || pigId || (pigs[0] && pigs[0].id) || '';
  /* An existing visit already belongs to one Chon: editing never asks again.
     A new one asks from Véto, and not from the Chon's own page. */
  const owner = pigs.find((p) => p.id === chosenPig);
  const locked = owner && (editing || lockPig) ? owner : null;
  return `${sheetHead(t(editing ? 'form.visit.edit_title' : 'form.visit.title'))}
  <form data-form="visit" data-id="${esc(visit && visit.id || '')}" data-pig="${esc(chosenPig)}" novalidate>
    <div class="field"><span class="field-label">${esc(t('form.symptom.pig'))}</span>
      ${locked ? lockedPigRow(locked) : pigChoiceRows(pigs, chosenPig)}</div>
    <div class="field"><label for="visit-date">${esc(t('common.date'))}</label>
      <input id="visit-date" name="date" type="date" value="${esc(visit && visit.date || todayISO())}" max="${todayISO()}" required></div>
    <div class="field"><label for="visit-reason">${esc(t('form.visit.reason'))}</label>
      <input id="visit-reason" name="reason" type="text" required maxlength="80" placeholder="${esc(t('form.visit.reason_ph'))}" autocomplete="off" value="${esc(visit && visit.reason || '')}"></div>
    <div class="field"><label for="visit-treatment">${esc(t('form.visit.treatment'))} ${optional()}</label>
      <textarea id="visit-treatment" name="treatment" maxlength="400" placeholder="${esc(t('form.visit.treatment_ph'))}">${esc(visit && visit.treatment || '')}</textarea></div>
    <div class="field"><label for="visit-cost">${esc(t('form.visit.cost'))}</label>
      <input id="visit-cost" name="cost" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="${visit && visit.cost != null ? Number(visit.cost) : ''}"></div>
    <div class="field"><label>${esc(t('form.visit.invoice'))} ${optional()}</label>
      <div class="photo-pick">
        <div class="photo-preview" id="invoice-preview">${visit && visit.invoice instanceof Blob ? `<img src="${blobURL(visit.invoice)}" alt="">` : icon('receipt')}</div>
        <label class="btn ghost sm file-btn">${esc(t(editing && visit.invoice ? 'form.pig.change_photo' : 'form.visit.add_photo'))}
          <input type="file" name="invoice" accept="image/*" data-preview="invoice-preview">
        </label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">${esc(t(editing ? 'common.save_changes' : 'form.visit.save'))}</button></div>
  </form>
  ${editing ? `<div class="btn-row"><button class="btn block danger" type="button" data-action="delete-visit" data-visit="${esc(visit.id)}" data-pig="${esc(chosenPig)}">${esc(t('form.visit.delete'))}</button></div>` : ''}`;
}
