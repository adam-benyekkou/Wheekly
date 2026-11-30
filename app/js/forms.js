/* Wheekly — forms.js
   Bottom-sheet form markup. No data access, no side effects. */
import { sheetHead, icon } from './ui.js';
import { esc } from './text.js';
import { todayISO } from './model.js';

export function pigFormHTML() {
  return `${sheetHead('Add a pig')}
  <form data-form="pig" novalidate>
    <div class="field">
      <label for="pig-name">Name</label>
      <input id="pig-name" name="name" type="text" required maxlength="40" placeholder="Mocha" autocomplete="off">
    </div>
    <div class="field">
      <label>Profile photo</label>
      <div class="photo-pick">
        <div class="photo-preview" id="pig-photo-preview">${icon('camera')}</div>
        <label class="btn ghost sm file-btn">Take or choose photo
          <input type="file" name="photo" accept="image/*" data-preview="pig-photo-preview">
        </label>
      </div>
      <div class="hint">Optional. It's cropped square on the pig's page.</div>
    </div>
    <div class="field">
      <label for="pig-birth">Birthday <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <input id="pig-birth" name="birthdate" type="date" max="${todayISO()}">
    </div>
    <div class="field">
      <label for="pig-notes">Notes <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <textarea id="pig-notes" name="notes" maxlength="600" placeholder="Loves parsley, hates the vacuum…"></textarea>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">Add pig</button></div>
  </form>`;
}

export function taskFormHTML() {
  return `${sheetHead('New care task')}
  <form data-form="task" novalidate>
    <div class="field"><label for="task-name">What needs doing?</label>
      <input id="task-name" name="name" type="text" required maxlength="60" placeholder="Fresh hay refill" autocomplete="off"></div>
    <div class="field"><label for="task-every">How often?</label>
      <select id="task-every" name="everyDays">
        <option value="1">Every day</option>
        <option value="2">Every 2 days</option>
        <option value="3">Every 3 days</option>
        <option value="7">Every week</option>
        <option value="14">Every 2 weeks</option>
        <option value="28" selected>Every 4 weeks</option>
        <option value="30">Every month</option>
        <option value="90">Every 3 months</option>
      </select></div>
    <div class="field"><label>Who is it for?</label>
      <div class="radio-cards">
        <label><input type="radio" name="scope" value="pig" checked><span>Each pig<small>one reminder per pig</small></span></label>
        <label><input type="radio" name="scope" value="household"><span>The household<small>one shared reminder</small></span></label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">Create task</button></div>
  </form>`;
}

export function symptomFormHTML(pigId, pigs) {
  return `${sheetHead('Symptom photo entry')}
  <form data-form="symptom" data-pig="${esc(pigId || '')}" novalidate>
    <div class="field"><label for="sym-pig">Pig</label>
      <select id="sym-pig" name="pigId" required>${pigs.map((p) => `<option value="${esc(p.id)}" ${p.id === pigId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="sym-title">What did you notice?</label>
      <input id="sym-title" name="title" type="text" required maxlength="80" placeholder="Crusty nose, small bald patch…" autocomplete="off"></div>
    <div class="field"><label for="sym-date">Date</label>
      <input id="sym-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label>Photos</label>
      <label class="btn ghost sm file-btn" style="width:100%">Take or choose photos
        <input type="file" name="photos" accept="image/*" multiple data-preview="sym-preview">
      </label>
      <div class="thumb-grid" id="sym-preview" style="margin-top:8px"></div>
      <div class="hint">Add one photo now; you can add more later as a new entry.</div>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">Save entry</button></div>
  </form>`;
}

export function visitFormHTML(pigId, pigs) {
  return `${sheetHead('Vet visit')}
  <form data-form="visit" data-pig="${esc(pigId || '')}" novalidate>
    <div class="field"><label for="visit-pig">Pig</label>
      <select id="visit-pig" name="pigId" required>${pigs.map((p) => `<option value="${esc(p.id)}" ${p.id === pigId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="visit-date">Date</label>
      <input id="visit-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label for="visit-reason">Reason</label>
      <input id="visit-reason" name="reason" type="text" required maxlength="80" placeholder="Check-up, nail clip, sneezing…" autocomplete="off"></div>
    <div class="field"><label for="visit-treatment">Treatment / notes <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <textarea id="visit-treatment" name="treatment" maxlength="400" placeholder="Antibiotics, dosage, follow-up…"></textarea></div>
    <div class="field"><label for="visit-cost">Cost (USD)</label>
      <input id="visit-cost" name="cost" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"></div>
    <div class="field"><label>Invoice photo <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <div class="photo-pick">
        <div class="photo-preview" id="invoice-preview">${icon('receipt')}</div>
        <label class="btn ghost sm file-btn">Add photo
          <input type="file" name="invoice" accept="image/*" data-preview="invoice-preview">
        </label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">Save visit</button></div>
  </form>`;
}
