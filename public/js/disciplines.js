import { priorityStars } from './anpec-catalog.js';
import { diffDaysIso, getLocalTodayIso, parseIsoDateLocal } from './fsrs.js';
import {
  ANPEC_DISCIPLINES,
  MONTH_SHORT,
  REVIEW_STAGE_LIST,
  REVIEW_STAGES,
  escapeHtml,
  getAllModuleItems,
  getDisciplineById,
  getItemPriority,
  getItemProgress,
  getItemRef,
  getModuleReviewCard,
  getReviewScheduleSettings,
  getSwatch,
  recordProgressDelta,
  setItemProgressField,
} from './state.js';

export function createDisciplinesController(deps) {
  const board = document.getElementById('disciplines-board');
  const strategyBadge = document.getElementById('content-strategy-badge');

  let activeDisciplineId = ANPEC_DISCIPLINES[0].id;
  let searchQuery = '';
  let statusFilter = 'all'; // 'all' | 'pending' | 'review' | 'included'
  const expandedModuleIds = new Set();

  function setDisciplineAndModule(discId, modId) {
    if (discId) activeDisciplineId = discId;
    if (modId) expandedModuleIds.add(modId);
    render();
  }

  function itemMatchesFilters(item, prog, queryLower) {
    if (queryLower && !item.title.toLowerCase().includes(queryLower)) {
      return false;
    }
    if (statusFilter === 'pending') return prog.included && !prog.isDone;
    if (statusFilter === 'review') return prog.needsReview;
    if (statusFilter === 'included') return prog.included;
    return true;
  }

  function renderItemRow(item, state, strategy) {
    const prog = getItemProgress(state, item);
    const prio = getItemPriority(item, strategy);
    const unitLabel = item.phase === 'aprendendo' ? 'ativ.' : 'quest.';

    return `
      <div class="anpec-item-row ${prog.needsReview ? 'is-review-flagged' : ''} ${!prog.included ? 'is-excluded' : ''}" data-item-id="${escapeHtml(item.id)}">
        <div class="anpec-item-main">
          <label class="include-check" title="Incluir no seu estudo">
            <input type="checkbox" class="toggle-included-cb" data-item-id="${escapeHtml(item.id)}" ${prog.included ? 'checked' : ''} />
          </label>
          <div class="anpec-item-text">
            <div class="anpec-item-title-line">
              <span class="anpec-item-title ${prog.isDone ? 'is-done-text' : ''}">${escapeHtml(item.title)}</span>
              <span class="prio-stars" title="Prioridade nesta estratégia">${priorityStars(prio)}</span>
              ${item.listType === 'L2' && !prog.included ? '<span class="l2-hint">Ative quando estiver confortável com a Lista 1</span>' : ''}
            </div>
            <input
              type="text"
              class="item-note-input"
              data-item-id="${escapeHtml(item.id)}"
              value="${escapeHtml(prog.note)}"
              placeholder="Observação (ex.: revisar demonstração)..."
              aria-label="Observação de ${escapeHtml(item.title)}"
            />
          </div>
        </div>

        <div class="anpec-item-actions">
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
          >${prog.isDone ? 'Concluído' : 'Concluir'}</button>

          <button
            type="button"
            class="chip-action-btn ${prog.needsReview ? 'is-review' : ''}"
            data-action="review"
            data-item-id="${escapeHtml(item.id)}"
            title="Marcar para revisão"
          >${prog.needsReview ? 'Rever ★' : 'Rever'}</button>
        </div>
      </div>
    `;
  }

  function render() {
    const scrollParent = board?.closest('.pane-scroll');
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    const state = deps.getState();
    const strategy = state.settings?.strategy || 'extensivo';

    if (strategyBadge) {
      strategyBadge.textContent = strategy === 'intensivo' ? 'Estratégia: Intensivo (Sem EB)' : 'Estratégia: Extensivo (Sem EB+)';
    }

    const activeDisc = getDisciplineById(activeDisciplineId) || ANPEC_DISCIPLINES[0];
    activeDisciplineId = activeDisc.id;
    const queryLower = searchQuery.trim().toLowerCase();

    const tabsHtml = ANPEC_DISCIPLINES.map((disc) => {
      const sw = getSwatch(disc.colorKey);
      let inc = 0;
      let done = 0;
      for (const m of disc.modules) {
        for (const item of getAllModuleItems(m)) {
          const prog = getItemProgress(state, item);
          if (prog.included) {
            inc += item.totalCount;
            done += prog.doneCount;
          }
        }
      }
      const pct = inc > 0 ? Math.round((done / inc) * 100) : 0;
      const active = disc.id === activeDisc.id;
      return `
        <button type="button" class="disc-subtab ${active ? 'is-active' : ''}" data-disc-id="${disc.id}">
          <span class="disc-swatch" style="background: ${sw.color}"></span>
          <span>${escapeHtml(disc.name)}</span>
          <span class="disc-subtab-pct tabular">${pct}%</span>
        </button>
      `;
    }).join('');

    const modulesHtml = activeDisc.modules
      .map((mod) => {
        const modMatchQuery = queryLower && mod.name.toLowerCase().includes(queryLower);
        const effectiveQuery = modMatchQuery ? '' : queryLower;

        const visibleTopics = mod.topics.filter((t) => itemMatchesFilters(t, getItemProgress(state, t), effectiveQuery));
        const visibleLists = mod.lists.filter((l) => itemMatchesFilters(l, getItemProgress(state, l), effectiveQuery));

        if ((queryLower || statusFilter !== 'all') && visibleTopics.length === 0 && visibleLists.length === 0) {
          return '';
        }

        let apTotal = 0;
        let apDone = 0;
        for (const t of mod.topics) {
          const p = getItemProgress(state, t);
          if (p.included) {
            apTotal += t.totalCount;
            apDone += p.doneCount;
          }
        }

        let prTotal = 0;
        let prDone = 0;
        for (const l of mod.lists) {
          const p = getItemProgress(state, l);
          if (p.included) {
            prTotal += l.totalCount;
            prDone += p.doneCount;
          }
        }

        const isOpen = Boolean(queryLower || statusFilter !== 'all' || expandedModuleIds.has(mod.id));
        const todayIso = getLocalTodayIso();
        const { pauseAprendendo } = getReviewScheduleSettings(state);
        const revPills = [];
        for (const stg of REVIEW_STAGE_LIST) {
          if (pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO) continue;
          const card = getModuleReviewCard(state, mod.id, stg);
          if (!card || !card.dueDate) continue;
          const diff = diffDaysIso(todayIso, card.dueDate);
          const dt = parseIsoDateLocal(card.dueDate);
          const dateLabel = dt ? `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}` : card.dueDate;
          const shortTag =
            stg === REVIEW_STAGES.APRENDENDO ? 'Aprend.' : stg === REVIEW_STAGES.PRATICANDO_L1 ? 'L1' : 'L2';
          const toneCls =
            diff <= 0
              ? 'is-review-due'
              : stg === REVIEW_STAGES.PRATICANDO_L1
                ? 'is-review-l1'
                : stg === REVIEW_STAGES.PRATICANDO_L2
                  ? 'is-review-l2'
                  : 'is-review-scheduled';
          revPills.push(
            `<span role="button" tabindex="0" class="stat-pill is-clickable-pill ${toneCls}" data-open-review-disc="${escapeHtml(activeDisc.id)}" data-open-review-stage="${escapeHtml(stg)}" title="Abrir esta etapa em Revisões">${diff <= 0 ? `Rev. ${shortTag}: hoje` : `Rev. ${shortTag}: ${escapeHtml(dateLabel)}`}</span>`,
          );
        }
        const revPillHtml = revPills.join('');

        return `
          <section class="anpec-module-card" data-mod-id="${escapeHtml(mod.id)}">
            <button
              type="button"
              class="anpec-module-header"
              data-toggle-mod="${escapeHtml(mod.id)}"
              aria-expanded="${isOpen}"
            >
              <div class="anpec-module-header-left">
                <span class="chevron ${isOpen ? 'is-open' : ''}" aria-hidden="true">▸</span>
                <span class="anpec-module-title">${escapeHtml(mod.name)}</span>
              </div>
              <div class="anpec-module-header-stats tabular">
                ${revPillHtml}
                <span class="stat-pill">Aprendendo: ${apDone}/${apTotal} ativ.</span>
                ${mod.lists.length > 0 ? `<span class="stat-pill">Praticando: ${prDone}/${prTotal} quest.</span>` : ''}
              </div>
            </button>

            ${
              isOpen
                ? `
                  <div class="anpec-module-body">
                    ${
                      visibleTopics.length > 0
                        ? `
                          <div class="phase-group">
                            <h3 class="phase-group-title">Aprendendo (Aulas e tópicos)</h3>
                            <div class="anpec-item-list">
                              ${visibleTopics.map((t) => renderItemRow(t, state, strategy)).join('')}
                            </div>
                          </div>
                        `
                        : ''
                    }
                    ${
                      visibleLists.length > 0
                        ? `
                          <div class="phase-group">
                            <h3 class="phase-group-title">Praticando (Listas de questões)</h3>
                            <div class="anpec-item-list">
                              ${visibleLists.map((l) => renderItemRow(l, state, strategy)).join('')}
                            </div>
                          </div>
                        `
                        : ''
                    }
                  </div>
                `
                : ''
            }
          </section>
        `;
      })
      .filter(Boolean)
      .join('');

    board.innerHTML = `
      <div class="disc-subtabs" role="tablist" aria-label="Disciplinas ANPEC">${tabsHtml}</div>

      <div class="content-toolbar">
        <input
          id="anpec-search-input"
          type="search"
          class="search-input"
          value="${escapeHtml(searchQuery)}"
          placeholder="Buscar aula, lista ou módulo em ${escapeHtml(activeDisc.name)}..."
          aria-label="Buscar conteúdo"
        />
        <div class="filter-chips" role="group" aria-label="Filtrar itens">
          <button type="button" class="filter-chip ${statusFilter === 'all' ? 'is-active' : ''}" data-filter="all">Todos</button>
          <button type="button" class="filter-chip ${statusFilter === 'pending' ? 'is-active' : ''}" data-filter="pending">Pendentes</button>
          <button type="button" class="filter-chip ${statusFilter === 'review' ? 'is-active' : ''}" data-filter="review">Para revisar</button>
          <button type="button" class="filter-chip ${statusFilter === 'included' ? 'is-active' : ''}" data-filter="included">No meu estudo</button>
        </div>
        <button type="button" class="ghost-btn" id="toggle-all-modules-btn">
          ${activeDisc.modules.every((m) => expandedModuleIds.has(m.id)) ? 'Recolher tudo' : 'Expandir tudo'}
        </button>
      </div>

      <div class="anpec-modules-stack">
        ${modulesHtml || '<div class="empty-state">Nenhum conteúdo corresponde aos filtros selecionados.</div>'}
      </div>
    `;

    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }
  }

  board.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('.disc-subtab');
    if (tabBtn) {
      activeDisciplineId = tabBtn.dataset.discId;
      render();
      return;
    }

    const filterBtn = e.target.closest('.filter-chip');
    if (filterBtn) {
      statusFilter = filterBtn.dataset.filter;
      render();
      return;
    }

    if (e.target.closest('#toggle-all-modules-btn')) {
      const disc = getDisciplineById(activeDisciplineId);
      if (!disc) return;
      const allOpen = disc.modules.every((m) => expandedModuleIds.has(m.id));
      for (const m of disc.modules) {
        if (allOpen) expandedModuleIds.delete(m.id);
        else expandedModuleIds.add(m.id);
      }
      render();
      return;
    }

    const revPill = e.target.closest('[data-open-review-disc]');
    if (revPill) {
      e.stopPropagation();
      deps.onOpenReviews?.(revPill.dataset.openReviewDisc, revPill.dataset.openReviewStage);
      return;
    }

    const modToggle = e.target.closest('[data-toggle-mod]');
    if (modToggle) {
      const modId = modToggle.dataset.toggleMod;
      if (expandedModuleIds.has(modId)) expandedModuleIds.delete(modId);
      else expandedModuleIds.add(modId);
      render();
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const { action, itemId } = actionBtn.dataset;
      deps.onItemAction(itemId, action);
    }
  });

  board.addEventListener('input', (e) => {
    if (e.target.id === 'anpec-search-input') {
      const pos = e.target.selectionStart;
      searchQuery = e.target.value;
      render();
      const restored = document.getElementById('anpec-search-input');
      if (restored) {
        restored.focus();
        if (typeof pos === 'number') restored.setSelectionRange(pos, pos);
      }
      return;
    }

    if (e.target.classList.contains('item-note-input')) {
      const itemId = e.target.dataset.itemId;
      setItemProgressField(deps.getState(), itemId, { note: e.target.value });
      deps.onQuietSave();
    }
  });

  board.addEventListener('change', (e) => {
    if (e.target.classList.contains('toggle-included-cb')) {
      const itemId = e.target.dataset.itemId;
      const state = deps.getState();
      const ref = getItemRef(itemId);
      const prevProg = ref ? getItemProgress(state, ref.item) : null;
      const nextIncluded = Boolean(e.target.checked);
      setItemProgressField(state, itemId, { included: nextIncluded });
      if (ref && prevProg && prevProg.included !== nextIncluded && prevProg.doneCount > 0) {
        recordProgressDelta(state, ref.item, nextIncluded ? prevProg.doneCount : -prevProg.doneCount);
      }
      deps.onMutate();
    }
  });

  return {
    render,
    setDisciplineAndModule,
  };
}
