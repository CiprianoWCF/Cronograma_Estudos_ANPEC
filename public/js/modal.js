import { priorityStars } from './anpec-catalog.js';
import { enhanceAllPopups } from './macos-popup.js';
import {
  ANPEC_DISCIPLINES,
  REVIEW_STAGE_LIST,
  REVIEW_STAGE_META,
  createId,
  escapeHtml,
  formatMinutes,
  getAllModuleItems,
  getDisciplineById,
  getItemPriority,
  getItemProgress,
  getModuleById,
  getModuleReviewCard,
  getSwatch,
  getWeekDays,
  slotToTime,
} from './state.js';

export function createBlockModalController(deps) {
  const modal = document.getElementById('block-modal');
  const form = document.getElementById('block-form');
  const modalTitle = document.getElementById('block-modal-title');
  const durationHint = document.getElementById('block-modal-duration-hint');

  const kindBtns = Array.from(modal.querySelectorAll('.kind-btn'));
  const dateSelect = document.getElementById('block-date');
  const startSelect = document.getElementById('block-start-slot');
  const endSelect = document.getElementById('block-end-slot');
  const titleInput = document.getElementById('block-title');
  const actualMinutesInput = document.getElementById('block-actual-minutes');
  const notesInput = document.getElementById('block-notes');

  const studySection = document.getElementById('study-entries-section');
  const entriesList = document.getElementById('study-entries-list');
  const addEntryBtn = document.getElementById('add-study-entry-btn');

  const personalSection = document.getElementById('personal-section');
  const personalCategorySelect = document.getElementById('block-personal-category');

  const deleteBtn = document.getElementById('delete-block-btn');
  const startTimerBtn = document.getElementById('start-block-timer-btn');
  const closeBtn = document.getElementById('close-block-modal-btn');
  const cancelBtn = document.getElementById('cancel-block-modal-btn');

  let editingBlockId = null;
  let draftKind = 'study';
  let draftEntries = [];

  function populateTimeSelects(startSlot, endSlot) {
    startSelect.innerHTML = '';
    endSelect.innerHTML = '';
    for (let s = 0; s < 96; s += 1) {
      startSelect.add(new Option(slotToTime(s), String(s)));
    }
    for (let s = 1; s <= 96; s += 1) {
      const label = s === 96 ? '24:00' : slotToTime(s);
      endSelect.add(new Option(label, String(s)));
    }
    startSelect.value = String(startSlot);
    endSelect.value = String(Math.max(startSlot + 1, endSlot));
    updateDurationHint();
  }

  function populateDateSelect(weekStart, selectedIso) {
    const days = getWeekDays(weekStart);
    dateSelect.innerHTML = '';
    let hasSelected = false;
    for (const day of days) {
      const opt = new Option(`${day.weekday}, ${day.dayNum} ${day.monthShort}`, day.iso);
      if (day.iso === selectedIso) hasSelected = true;
      dateSelect.add(opt);
    }
    if (!hasSelected && selectedIso) {
      dateSelect.add(new Option(selectedIso, selectedIso));
    }
    dateSelect.value = selectedIso || days[0].iso;
  }

  function updateDurationHint() {
    const s = Number(startSelect.value);
    const e = Number(endSelect.value);
    const mins = Math.max(15, (e - s) * 15);
    durationHint.textContent = `${slotToTime(s)}–${e === 96 ? '24:00' : slotToTime(e)} · ${formatMinutes(mins)}`;
  }

  function setKind(kind) {
    draftKind = kind;
    for (const btn of kindBtns) {
      const active = btn.dataset.kind === kind;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    studySection.hidden = kind !== 'study';
    personalSection.hidden = kind !== 'personal';
  }

  function createDefaultEntry(state, discId = null) {
    const disc = (discId ? getDisciplineById(discId) : null) || ANPEC_DISCIPLINES[0];
    const firstMod = disc.modules[0];
    const pendingTopics = firstMod.topics.filter((t) => !getItemProgress(state, t).isDone);
    const initialIds = (pendingTopics.length > 0 ? pendingTopics.slice(0, 2) : firstMod.topics.slice(0, 2)).map((t) => t.id);
    return {
      disciplineId: disc.id,
      moduleId: firstMod.id,
      phaseFilter: 'aprendendo',
      itemIds: initialIds,
    };
  }

  function renderEntries() {
    const prevBodyScroll = form.scrollTop;
    const prevChecklistScrolls = new Map();
    entriesList.querySelectorAll('.study-entry-card').forEach((card) => {
      const idx = card.dataset.entryIdx;
      const listEl = card.querySelector('.entry-items-checklist');
      if (idx !== undefined && listEl) {
        prevChecklistScrolls.set(idx, listEl.scrollTop);
      }
    });

    const state = deps.getState();
    const strategy = state.settings?.strategy || 'extensivo';

    if (draftEntries.length === 0) {
      const quickBtns = ANPEC_DISCIPLINES.map((d) => {
        const sw = getSwatch(d.colorKey);
        return `
          <button type="button" class="ghost-btn modal-quick-disc-btn" data-quick-add-disc="${escapeHtml(d.id)}">
            <span class="disc-swatch" style="background:${sw.color}"></span>
            <span>+ ${escapeHtml(d.name)}</span>
          </button>
        `;
      }).join('');
      entriesList.innerHTML = `
        <div class="modal-empty-entries">
          <p class="section-help">Nenhuma matéria vinculada (este bloco será contabilizado como <strong>Estudo geral</strong>). Selecione uma disciplina para vincular módulos:</p>
          <div class="modal-quick-disc-row">${quickBtns}</div>
        </div>
      `;
      form.scrollTop = prevBodyScroll;
      return;
    }

    entriesList.innerHTML = draftEntries
      .map((entry, idx) => {
        const disc = getDisciplineById(entry.disciplineId) || ANPEC_DISCIPLINES[0];
        entry.disciplineId = disc.id;

        const modules = disc.modules;
        const mod = getModuleById(disc.id, entry.moduleId) || modules[0];
        entry.moduleId = mod.id;
        const phaseFilter = entry.phaseFilter || 'aprendendo';

        const discOptions = ANPEC_DISCIPLINES.map(
          (d) => `<option value="${escapeHtml(d.id)}" ${d.id === disc.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
        ).join('');

        const modOptions = modules
          .map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === mod.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
          .join('');

        const allModItems = getAllModuleItems(mod);
        const visibleItems = allModItems.filter((item) => {
          if (phaseFilter === 'aprendendo') return item.phase === 'aprendendo';
          if (phaseFilter === 'praticando') return item.phase === 'praticando';
          if (phaseFilter === 'review') return getItemProgress(state, item).needsReview;
          return true;
        });

        const fsrsBannerHtml =
          phaseFilter === 'review'
            ? (() => {
                const cards = REVIEW_STAGE_LIST.map((stg) => {
                  const c = getModuleReviewCard(state, mod.id, stg);
                  return c?.dueDate ? `${REVIEW_STAGE_META[stg]?.shortLabel}: ${c.dueDate.slice(5).split('-').reverse().join('/')}` : null;
                }).filter(Boolean);
                return cards.length > 0
                  ? `<div class="modal-fsrs-hint"><strong>Ciclo FSRS ativo neste módulo:</strong> ${escapeHtml(cards.join(' · '))}</div>`
                  : '';
              })()
            : '';

        const checklistHtml =
          visibleItems.length === 0
            ? `${fsrsBannerHtml}<div class="section-help">${
                phaseFilter === 'review'
                  ? 'Nenhuma aula/lista marcada manualmente como "Rever" neste módulo.'
                  : 'Nenhum item nesta categoria para este módulo.'
              }</div>`
            : `${fsrsBannerHtml}${visibleItems
                .map((item) => {
                  const prog = getItemProgress(state, item);
                  const includedInBlock = entry.itemIds.includes(item.id);
                  const prio = getItemPriority(item, strategy);
                  const unitLabel = item.phase === 'aprendendo' ? 'ativ.' : 'quest.';
                  return `
                    <div class="entry-item-row ${prog.needsReview ? 'is-review-flagged' : ''}">
                      <label class="entry-item-check">
                        <input type="checkbox" class="entry-include-cb" data-idx="${idx}" data-item-id="${escapeHtml(item.id)}" ${includedInBlock ? 'checked' : ''} />
                        <span class="${prog.isDone ? 'is-done-text' : ''}">${escapeHtml(item.title)}</span>
                        <span class="prio-stars" title="Prioridade">${priorityStars(prio)}</span>
                      </label>
                      <div class="entry-item-controls">
                        <div class="mini-stepper" role="group" aria-label="Progresso">
                          <button type="button" class="step-btn" data-action="dec" data-item-id="${escapeHtml(item.id)}" ${prog.doneCount <= 0 ? 'disabled' : ''}>-</button>
                          <span class="tabular step-readout">${prog.doneCount}/${item.totalCount} ${unitLabel}</span>
                          <button type="button" class="step-btn" data-action="inc" data-item-id="${escapeHtml(item.id)}" ${prog.doneCount >= item.totalCount ? 'disabled' : ''}>+</button>
                        </div>
                        <button
                          type="button"
                          class="chip-action-btn ${prog.isDone ? 'is-done' : ''}"
                          data-action="complete"
                          data-item-id="${escapeHtml(item.id)}"
                          title="${prog.isDone ? 'Desmarcar conclusão' : 'Concluir tudo'}"
                        >✓</button>
                        <button
                          type="button"
                          class="chip-action-btn ${prog.needsReview ? 'is-review' : ''}"
                          data-action="review"
                          data-item-id="${escapeHtml(item.id)}"
                          title="Necessário rever"
                        >Rever</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}`;

        return `
          <div class="study-entry-card" data-entry-idx="${idx}">
            <div class="study-entry-top">
              <label class="field">
                <span>Disciplina</span>
                <select class="entry-disc-select" data-idx="${idx}">${discOptions}</select>
              </label>
              <label class="field">
                <span>Módulo</span>
                <select class="entry-mod-select" data-idx="${idx}">${modOptions}</select>
              </label>
              <button
                type="button"
                class="icon-btn remove-entry-btn"
                data-idx="${idx}"
                aria-label="Remover módulo deste bloco"
                title="Remover módulo"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div class="entry-phase-bar">
              <div class="entry-phase-chips" role="group" aria-label="Filtrar itens do módulo">
                <button type="button" class="phase-chip ${phaseFilter === 'aprendendo' ? 'is-active' : ''}" data-idx="${idx}" data-phase="aprendendo">Aprendendo (${mod.topics.length})</button>
                <button type="button" class="phase-chip ${phaseFilter === 'praticando' ? 'is-active' : ''}" data-idx="${idx}" data-phase="praticando">Praticando (${mod.lists.length})</button>
                <button type="button" class="phase-chip ${phaseFilter === 'review' ? 'is-active' : ''}" data-idx="${idx}" data-phase="review">Para revisar</button>
              </div>
              <span class="tabular-muted">${entry.itemIds.length} selecionado(s)</span>
            </div>

            <div class="entry-items-checklist">
              ${checklistHtml}
            </div>
          </div>
        `;
      })
      .join('');

    enhanceAllPopups(entriesList);

    entriesList.querySelectorAll('.study-entry-card').forEach((card) => {
      const idx = card.dataset.entryIdx;
      const listEl = card.querySelector('.entry-items-checklist');
      if (idx !== undefined && listEl && prevChecklistScrolls.has(idx)) {
        listEl.scrollTop = prevChecklistScrolls.get(idx);
      }
    });
    form.scrollTop = prevBodyScroll;
  }

  function openNew({ date, startSlot, endSlot }) {
    const state = deps.getState();
    editingBlockId = null;
    modalTitle.textContent = 'Novo bloco';
    deleteBtn.hidden = true;
    startTimerBtn.hidden = true;

    setKind('study');
    populateDateSelect(deps.getWeekStart(), date);
    populateTimeSelects(startSlot, endSlot);
    titleInput.value = '';
    actualMinutesInput.value = '0';
    notesInput.value = '';
    personalCategorySelect.value = 'Saúde & Treino';
    draftEntries = [];
    renderEntries();
    enhanceAllPopups(modal);

    modal.hidden = false;
    form.scrollTop = 0;
    titleInput.focus();
  }

  function openEdit(blockId) {
    const state = deps.getState();
    const block = state.blocks.find((b) => b.id === blockId);
    if (!block) return;

    editingBlockId = block.id;
    modalTitle.textContent = 'Editar bloco';
    deleteBtn.hidden = false;
    startTimerBtn.hidden = false;

    setKind(block.kind || 'study');
    populateDateSelect(deps.getWeekStart(), block.date);
    populateTimeSelects(block.startSlot, block.endSlot);
    titleInput.value = block.title || '';
    actualMinutesInput.value = String(block.actualMinutes ?? 0);
    notesInput.value = block.notes || '';
    personalCategorySelect.value = block.category || 'Saúde & Treino';

    draftEntries = Array.isArray(block.entries)
      ? block.entries.map((e) => ({
          disciplineId: e.disciplineId,
          moduleId: e.moduleId,
          phaseFilter: 'aprendendo',
          itemIds: [...(e.itemIds || [])],
        }))
      : [];
    renderEntries();
    enhanceAllPopups(modal);

    modal.hidden = false;
    form.scrollTop = 0;
  }

  function close() {
    modal.hidden = true;
  }

  for (const btn of kindBtns) {
    btn.addEventListener('click', () => setKind(btn.dataset.kind));
  }

  startSelect.addEventListener('change', () => {
    const s = Number(startSelect.value);
    if (Number(endSelect.value) <= s) {
      endSelect.value = String(Math.min(96, s + 1));
    }
    updateDurationHint();
  });

  endSelect.addEventListener('change', () => {
    const s = Number(startSelect.value);
    if (Number(endSelect.value) <= s) {
      endSelect.value = String(Math.min(96, s + 1));
    }
    updateDurationHint();
  });

  addEntryBtn.addEventListener('click', () => {
    const state = deps.getState();
    draftEntries.push(createDefaultEntry(state));
    renderEntries();
  });

  entriesList.addEventListener('change', (e) => {
    if (e.target.classList.contains('entry-disc-select')) {
      const idx = Number(e.target.dataset.idx);
      const disc = getDisciplineById(e.target.value);
      const firstMod = disc?.modules?.[0];
      draftEntries[idx] = {
        disciplineId: disc?.id || 'mat',
        moduleId: firstMod?.id || '',
        phaseFilter: 'aprendendo',
        itemIds: [],
      };
      renderEntries();
      return;
    }

    if (e.target.classList.contains('entry-mod-select')) {
      const idx = Number(e.target.dataset.idx);
      const entry = draftEntries[idx];
      const mod = getModuleById(entry.disciplineId, e.target.value);
      entry.moduleId = mod?.id || '';
      entry.itemIds = [];
      renderEntries();
      return;
    }

    if (e.target.classList.contains('entry-include-cb')) {
      const idx = Number(e.target.dataset.idx);
      const itemId = e.target.dataset.itemId;
      const entry = draftEntries[idx];
      if (e.target.checked) {
        if (!entry.itemIds.includes(itemId)) entry.itemIds.push(itemId);
      } else {
        entry.itemIds = entry.itemIds.filter((id) => id !== itemId);
      }
      renderEntries();
    }
  });

  entriesList.addEventListener('click', (e) => {
    const quickDiscBtn = e.target.closest('[data-quick-add-disc]');
    if (quickDiscBtn) {
      const state = deps.getState();
      draftEntries.push(createDefaultEntry(state, quickDiscBtn.dataset.quickAddDisc));
      renderEntries();
      return;
    }

    const phaseBtn = e.target.closest('.phase-chip');
    if (phaseBtn) {
      const idx = Number(phaseBtn.dataset.idx);
      draftEntries[idx].phaseFilter = phaseBtn.dataset.phase;
      renderEntries();
      return;
    }

    const removeBtn = e.target.closest('.remove-entry-btn');
    if (removeBtn) {
      const idx = Number(removeBtn.dataset.idx);
      draftEntries.splice(idx, 1);
      renderEntries();
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const { action, itemId } = actionBtn.dataset;
      deps.onItemAction(itemId, action);
      renderEntries();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const startSlot = Number(startSelect.value);
    const endSlot = Math.max(startSlot + 1, Number(endSelect.value));

    const payload = {
      id: editingBlockId || createId('blk'),
      kind: draftKind,
      date: dateSelect.value,
      startSlot,
      endSlot,
      title: titleInput.value.trim(),
      notes: notesInput.value.trim(),
      actualMinutes: Math.max(0, Number(actualMinutesInput.value) || 0),
      category: draftKind === 'personal' ? personalCategorySelect.value : undefined,
      entries:
        draftKind === 'study'
          ? draftEntries
              .filter((en) => en.disciplineId)
              .map((en) => ({
                disciplineId: en.disciplineId,
                moduleId: en.moduleId,
                itemIds: [...en.itemIds],
              }))
          : [],
    };

    deps.onSaveBlock(payload, Boolean(editingBlockId));
    close();
  });

  deleteBtn.addEventListener('click', () => {
    if (!editingBlockId) return;
    deps.onDeleteBlock(editingBlockId);
    close();
  });

  startTimerBtn.addEventListener('click', () => {
    if (!editingBlockId) return;
    deps.onStartTimerForBlock(editingBlockId);
    close();
  });

  closeBtn.addEventListener('click', close);
  cancelBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  return {
    openNew,
    openEdit,
    close,
    isOpen: () => !modal.hidden,
  };
}
