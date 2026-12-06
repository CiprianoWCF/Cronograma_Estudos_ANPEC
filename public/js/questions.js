import { enhanceAllPopups } from './macos-popup.js';
import {
  ANPEC_DISCIPLINES,
  REVIEW_STAGES,
  createId,
  escapeHtml,
  getDisciplineById,
  getItemProgress,
  getModuleById,
  getQuestionContentTargets,
  getSwatch,
  inferQuestionStage,
  makeQuestionDupKey,
  moduleHasReviewStage,
  normalizeQuestionRefInput,
  toISODate,
} from './state.js';
import { formatClock, parseQuestionRefs } from './timer-sync.js';

const PAGE_SIZE = 10;

const DIFFICULTY_META = {
  facil: { label: 'Fácil', cls: 'is-facil' },
  media: { label: 'Média', cls: 'is-media' },
  dificil: { label: 'Difícil', cls: 'is-dificil' },
};

const STAGE_BADGE_LABEL = {
  aprendendo: 'Aprendendo',
  praticando_l1: 'Lista 1',
  praticando_l2: 'Lista 2',
};

const PHASE_SCOPE_META = {
  all: {
    label: 'Geral',
    hint: 'Visão consolidada das questões de Aprendendo, Lista 1 e Lista 2.',
    kpiSub: 'Total nas fases',
    historyTitle: 'Histórico geral',
  },
  aprendendo: {
    label: 'Aprendendo',
    hint: 'Questões feitas durante aulas, leitura e Lista do Aprendendo.',
    kpiSub: 'Na fase Aprendendo',
    historyTitle: 'Histórico — Aprendendo',
  },
  praticando: {
    label: 'Praticando',
    hint: 'Questões das Listas 1 e 2, provas anteriores e simulados.',
    kpiSub: 'Na fase Praticando',
    historyTitle: 'Histórico — Praticando',
  },
};

function buildPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);
  if (left > 2) pages.push('…');
  for (let p = left; p <= right; p += 1) pages.push(p);
  if (right < totalPages - 1) pages.push('…');
  pages.push(totalPages);
  return pages;
}

function resolveStageForMod(mod, desiredStage) {
  if (!mod) return REVIEW_STAGES.APRENDENDO;
  if (desiredStage === REVIEW_STAGES.PRATICANDO_L2 && moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2)) {
    return REVIEW_STAGES.PRATICANDO_L2;
  }
  if (desiredStage === REVIEW_STAGES.PRATICANDO_L1 && moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1)) {
    return REVIEW_STAGES.PRATICANDO_L1;
  }
  if (desiredStage === REVIEW_STAGES.APRENDENDO) {
    return REVIEW_STAGES.APRENDENDO;
  }
  if (moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1)) return REVIEW_STAGES.PRATICANDO_L1;
  if (moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2)) return REVIEW_STAGES.PRATICANDO_L2;
  return REVIEW_STAGES.APRENDENDO;
}

export function createQuestionsController(deps) {
  let phaseTab = 'all'; // 'all' | 'aprendendo' | 'praticando'

  let formState = {
    disciplineId: ANPEC_DISCIPLINES[0].id,
    moduleId: ANPEC_DISCIPLINES[0].modules[0].id,
    stage: REVIEW_STAGES.PRATICANDO_L1,
    questionText: '',
    difficulty: 'media',
    elapsedMinutes: '',
    note: '',
    includeInReview: false,
    syncContentProgress: true,
  };

  let filters = {
    disciplineId: 'all',
    difficulty: 'all',
    onlyReview: false,
    search: '',
  };

  let editingLogId = null;
  let currentPage = 1;

  function getSelectedDiscipline() {
    return getDisciplineById(formState.disciplineId) || ANPEC_DISCIPLINES[0];
  }

  function formatDisplayDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return '';
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}/${y}`;
  }

  function buildContentTargetSummary(appState, discId, modId, stage) {
    const targets = getQuestionContentTargets(discId, modId, stage);
    if (targets.length === 0) return null;
    let done = 0;
    let total = 0;
    for (const item of targets) {
      const prog = getItemProgress(appState, item);
      done += prog.doneCount;
      total += item.totalCount;
    }
    const label =
      stage === REVIEW_STAGES.PRATICANDO_L1
        ? 'Lista 1'
        : stage === REVIEW_STAGES.PRATICANDO_L2
          ? 'Lista 2'
          : 'Lista do Aprendendo';
    return { label, done, total };
  }

  function render() {
    const container = document.getElementById('questions-content');
    if (!container) return;

    const scrollParent = container.closest('.pane-scroll');
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    const appState = deps.getState();
    const allLogs = Array.isArray(appState?.questionLogs) ? appState.questionLogs : [];

    const selectedDisc = getSelectedDiscipline();
    if (!selectedDisc.modules.some((m) => m.id === formState.moduleId)) {
      formState.moduleId = selectedDisc.modules[0].id;
    }
    const selectedMod = getModuleById(selectedDisc.id, formState.moduleId) || selectedDisc.modules[0];
    formState.stage = resolveStageForMod(selectedMod, formState.stage);
    const formPhase = formState.stage === REVIEW_STAGES.APRENDENDO ? 'aprendendo' : 'praticando';

    const hasL1 = moduleHasReviewStage(selectedMod, REVIEW_STAGES.PRATICANDO_L1);
    const hasL2 = moduleHasReviewStage(selectedMod, REVIEW_STAGES.PRATICANDO_L2);
    const targetSummary = buildContentTargetSummary(appState, selectedDisc.id, selectedMod.id, formState.stage);

    const totalAllCount = allLogs.length;
    const totalAprendendoCount = allLogs.filter((q) => q.phase === 'aprendendo').length;
    const totalPraticandoCount = allLogs.filter((q) => q.phase !== 'aprendendo').length;

    const scopedLogs =
      phaseTab === 'all'
        ? allLogs
        : phaseTab === 'aprendendo'
          ? allLogs.filter((q) => q.phase === 'aprendendo')
          : allLogs.filter((q) => q.phase !== 'aprendendo');

    const scopedTotal = scopedLogs.length;
    const facilCount = scopedLogs.filter((q) => q.difficulty === 'facil').length;
    const mediaCount = scopedLogs.filter((q) => q.difficulty === 'media').length;
    const dificilCount = scopedLogs.filter((q) => q.difficulty === 'dificil').length;
    const reviewFlaggedCount = scopedLogs.filter((q) => Boolean(q.includeInReview)).length;

    const searchLower = filters.search.trim().toLowerCase();
    const filteredLogs = [...scopedLogs]
      .reverse()
      .filter((entry) => {
        if (filters.disciplineId !== 'all' && entry.disciplineId !== filters.disciplineId) return false;
        if (filters.difficulty !== 'all' && entry.difficulty !== filters.difficulty) return false;
        if (filters.onlyReview && !entry.includeInReview) return false;
        if (searchLower) {
          const disc = getDisciplineById(entry.disciplineId);
          const mod = getModuleById(entry.disciplineId, entry.moduleId);
          const hay = `${entry.questionRef || ''} ${entry.note || ''} ${disc?.name || ''} ${mod?.name || ''}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
    currentPage = Math.max(1, Math.min(currentPage, totalPages));
    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, filteredLogs.length);
    const pageLogs = filteredLogs.slice(startIdx, endIdx);

    const scopeMeta = PHASE_SCOPE_META[phaseTab] || PHASE_SCOPE_META.all;

    const discOptionsHtml = ANPEC_DISCIPLINES.map(
      (d) => `<option value="${d.id}" ${d.id === selectedDisc.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`,
    ).join('');

    const modOptionsHtml = selectedDisc.modules
      .map((m) => `<option value="${m.id}" ${m.id === formState.moduleId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
      .join('');

    const filterDiscOptionsHtml = [
      `<option value="all" ${filters.disciplineId === 'all' ? 'selected' : ''}>Todas as disciplinas</option>`,
      ...ANPEC_DISCIPLINES.map(
        (d) => `<option value="${d.id}" ${filters.disciplineId === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`,
      ),
    ].join('');

    const rowsHtml =
      pageLogs.length === 0
        ? `<div class="empty-state">${
            scopedTotal === 0
              ? phaseTab === 'all'
                ? 'Nenhuma questão registrada. Use o formulário acima para adicionar questões e classificar a dificuldade.'
                : `Nenhuma questão registrada na fase ${scopeMeta.label}. Adicione acima para começar.`
              : filters.onlyReview
                ? 'Nenhuma questão marcada com <strong>Na revisão ★</strong> corresponde aos filtros.'
                : 'Nenhuma questão corresponde aos filtros selecionados.'
          }</div>`
        : pageLogs
            .map((entry) => {
              const disc = getDisciplineById(entry.disciplineId) || ANPEC_DISCIPLINES[0];
              const mod = getModuleById(disc.id, entry.moduleId);
              const sw = getSwatch(disc.colorKey);
              const entryStage = inferQuestionStage(entry);
              const stageTagLabel = entryStage
                ? STAGE_BADGE_LABEL[entryStage]
                : entry.phase === 'aprendendo'
                  ? 'Aprendendo'
                  : 'Praticando';
              const stageTagCls = entryStage
                ? `is-${entryStage}`
                : `is-${entry.phase === 'aprendendo' ? 'aprendendo' : 'praticando'}`;
              const secs = Number(entry.elapsedSeconds || 0);
              const timeText = secs > 0 ? formatClock(secs) : '';
              const isEditing = editingLogId === entry.id;

              const editStageOptions = [
                { id: REVIEW_STAGES.APRENDENDO, label: 'Aprendendo', enabled: true },
                { id: REVIEW_STAGES.PRATICANDO_L1, label: 'Praticando · Lista 1', enabled: !mod || moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1) },
                { id: REVIEW_STAGES.PRATICANDO_L2, label: 'Praticando · Lista 2', enabled: !mod || moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2) },
              ];
              const currentEditStage = entryStage || (entry.phase === 'aprendendo' ? REVIEW_STAGES.APRENDENDO : REVIEW_STAGES.PRATICANDO_L1);
              const currentMins = secs > 0 ? Math.round(secs / 60) : '';

              return `
                <div class="question-log-row ${isEditing ? 'is-editing' : ''}" data-qlog-id="${escapeHtml(entry.id)}">
                  <div class="question-log-row-main-line">
                    <div class="question-log-main">
                      <div class="question-log-top">
                        <span class="disc-swatch" style="background:${sw.color}"></span>
                        <span class="question-ref-badge">${escapeHtml(entry.questionRef)}</span>
                        <span class="question-phase-tag ${stageTagCls}">${escapeHtml(stageTagLabel)}</span>
                        <span class="question-mod-text">${escapeHtml(disc.shortName)} · ${escapeHtml(mod?.name || entry.moduleId)}</span>
                      </div>
                      ${
                        entry.note && !isEditing
                          ? `<div class="question-log-note">${escapeHtml(entry.note)}</div>`
                          : ''
                      }
                    </div>
                    <div class="question-log-meta">
                      <button
                        type="button"
                        class="qlog-review-btn ${entry.includeInReview ? 'is-active' : ''}"
                        data-qlog-toggle-review="1"
                        title="${entry.includeInReview ? 'Remover das observações de revisão deste módulo' : 'Incluir esta questão nas observações da revisão deste módulo no calendário'}"
                      >${entry.includeInReview ? 'Na revisão ★' : 'Rever na revisão'}</button>
                      <div class="diff-inline-group" role="group" aria-label="Alterar dificuldade">
                        ${['facil', 'media', 'dificil']
                          .map(
                            (key) => `
                              <button
                                type="button"
                                class="diff-pill ${DIFFICULTY_META[key].cls} ${entry.difficulty === key ? 'is-active' : ''}"
                                data-qlog-diff="${key}"
                              >${DIFFICULTY_META[key].label}</button>
                            `,
                          )
                          .join('')}
                      </div>
                      ${timeText ? `<span class="question-time-chip tabular" title="Tempo registrado">${timeText}</span>` : ''}
                      <span class="question-date-text tabular-muted">${formatDisplayDate(entry.date)}</span>
                      <button
                        type="button"
                        class="icon-btn question-edit-btn ${isEditing ? 'is-active' : ''}"
                        data-qlog-edit-toggle="1"
                        title="Editar observação, etapa, data ou tempo"
                        aria-label="Editar registro"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                        </svg>
                      </button>
                      <button type="button" class="icon-btn question-delete-btn" data-qlog-delete="1" title="Remover registro" aria-label="Remover registro">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  ${
                    isEditing
                      ? `
                        <form class="qlog-inline-edit-form" data-qlog-edit-form="${escapeHtml(entry.id)}">
                          <label class="field-label qedit-note-field">
                            <span>Observação</span>
                            <input type="text" name="note" class="text-input compact-input" maxlength="500" value="${escapeHtml(entry.note || '')}" placeholder="Ex.: Revisar teorema ou erro de sinal" />
                          </label>
                          <label class="field-label">
                            <span>Etapa</span>
                            <select name="stage" class="select-input compact-select">
                              ${editStageOptions
                                .filter((o) => o.enabled || o.id === currentEditStage)
                                .map(
                                  (o) => `<option value="${o.id}" ${o.id === currentEditStage ? 'selected' : ''}>${o.label}</option>`,
                                )
                                .join('')}
                            </select>
                          </label>
                          <label class="field-label">
                            <span>Data</span>
                            <input type="date" name="date" class="text-input compact-input" value="${escapeHtml(entry.date || toISODate(new Date()))}" required />
                          </label>
                          <label class="field-label qedit-mins-field">
                            <span>Tempo (min)</span>
                            <input type="number" name="minutes" class="text-input compact-input tabular" min="0" max="600" value="${escapeHtml(String(currentMins))}" placeholder="0" />
                          </label>
                          <div class="qedit-actions">
                            <button type="button" class="ghost-btn" data-qlog-edit-cancel="1">Cancelar</button>
                            <button type="submit" class="primary-btn">Salvar</button>
                          </div>
                        </form>
                      `
                      : ''
                  }
                </div>
              `;
            })
            .join('');

    const paginationHtml =
      filteredLogs.length > PAGE_SIZE
        ? `
          <nav class="questions-pagination" aria-label="Paginação de questões">
            <span class="pagination-summary tabular-muted">
              Mostrando ${startIdx + 1}–${endIdx} de ${filteredLogs.length}
            </span>
            <div class="pagination-controls">
              <button
                type="button"
                class="ghost-btn pagination-nav-btn"
                data-qpage="${currentPage - 1}"
                ${currentPage <= 1 ? 'disabled' : ''}
              >Anterior</button>
              <div class="pagination-pages" role="group" aria-label="Páginas">
                ${buildPageNumbers(currentPage, totalPages)
                  .map((p) =>
                    p === '…'
                      ? '<span class="pagination-ellipsis" aria-hidden="true">…</span>'
                      : `<button type="button" class="pagination-page-btn tabular ${p === currentPage ? 'is-active' : ''}" data-qpage="${p}" aria-current="${p === currentPage ? 'page' : 'false'}">${p}</button>`,
                  )
                  .join('')}
              </div>
              <button
                type="button"
                class="ghost-btn pagination-nav-btn"
                data-qpage="${currentPage + 1}"
                ${currentPage >= totalPages ? 'disabled' : ''}
              >Próxima</button>
            </div>
          </nav>
        `
        : filteredLogs.length > 0
          ? `<div class="questions-pagination is-single"><span class="pagination-summary tabular-muted">Mostrando 1–${filteredLogs.length} de ${filteredLogs.length}</span></div>`
          : '';

    container.innerHTML = `
      <!-- Phase Scope Switcher (Geral | Aprendendo | Praticando) -->
      <div class="phase-scope-bar">
        <div class="phase-scope-segmented" role="tablist" aria-label="Filtrar questões por fase">
          <button type="button" role="tab" aria-selected="${phaseTab === 'all'}" class="phase-scope-btn ${phaseTab === 'all' ? 'is-active' : ''}" data-qphase-tab="all">
            <span>Geral</span>
            <span class="phase-count-badge tabular">${totalAllCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${phaseTab === 'aprendendo'}" class="phase-scope-btn ${phaseTab === 'aprendendo' ? 'is-active' : ''}" data-qphase-tab="aprendendo">
            <span>Aprendendo</span>
            <span class="phase-count-badge tabular">${totalAprendendoCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${phaseTab === 'praticando'}" class="phase-scope-btn ${phaseTab === 'praticando' ? 'is-active' : ''}" data-qphase-tab="praticando">
            <span>Praticando</span>
            <span class="phase-count-badge tabular">${totalPraticandoCount}</span>
          </button>
        </div>
        <span class="phase-scope-hint">${escapeHtml(scopeMeta.hint)}</span>
      </div>

      <section class="analytics-panel question-form-card">
        <div class="question-form-head">
          <div>
            <h2>${phaseTab === 'all' ? 'Adicionar questões' : `Adicionar questões — ${scopeMeta.label}`}</h2>
            <p class="chart-sub">Escolha a disciplina, o módulo, a etapa (Aprendendo, Lista 1 ou Lista 2) e informe códigos no padrão AAAA/Q1–Q15.</p>
          </div>
        </div>

        <form id="question-entry-form" class="question-entry-form">
          <div class="question-form-grid">
            <label class="field-label">
              <span>Disciplina</span>
              <select id="qform-disc" class="select-input">${discOptionsHtml}</select>
            </label>

            <label class="field-label">
              <span>Módulo</span>
              <select id="qform-mod" class="select-input">${modOptionsHtml}</select>
            </label>

            <div class="field-label">
              <span>Etapa</span>
              <div class="segmented-control" role="group" aria-label="Etapa do módulo">
                <button type="button" class="seg-btn ${formState.stage === REVIEW_STAGES.APRENDENDO ? 'is-active' : ''}" data-qstage="${REVIEW_STAGES.APRENDENDO}">Aprendendo</button>
                <button type="button" class="seg-btn ${formState.stage === REVIEW_STAGES.PRATICANDO_L1 ? 'is-active' : ''}" data-qstage="${REVIEW_STAGES.PRATICANDO_L1}" ${hasL1 ? '' : 'disabled'}>Lista 1</button>
                <button type="button" class="seg-btn ${formState.stage === REVIEW_STAGES.PRATICANDO_L2 ? 'is-active' : ''}" data-qstage="${REVIEW_STAGES.PRATICANDO_L2}" ${hasL2 ? '' : 'disabled'}>Lista 2</button>
              </div>
            </div>
          </div>

          <div class="question-form-grid question-form-grid-bottom is-4col">
            <label class="field-label">
              <span>Questões (AAAA/Q1–Q15)</span>
              <input id="qform-refs" type="text" class="text-input" maxlength="240" value="${escapeHtml(formState.questionText)}" placeholder="2024/Q5, 2024/Q6" />
            </label>

            <div class="field-label">
              <span>Dificuldade</span>
              <div class="segmented-control" role="group" aria-label="Dificuldade">
                <button type="button" class="seg-btn diff-opt is-facil ${formState.difficulty === 'facil' ? 'is-active' : ''}" data-qdiff="facil">Fácil</button>
                <button type="button" class="seg-btn diff-opt is-media ${formState.difficulty === 'media' ? 'is-active' : ''}" data-qdiff="media">Média</button>
                <button type="button" class="seg-btn diff-opt is-dificil ${formState.difficulty === 'dificil' ? 'is-active' : ''}" data-qdiff="dificil">Difícil</button>
              </div>
            </div>

            <label class="field-label">
              <span>Tempo (min, opcional)</span>
              <input id="qform-minutes" type="number" class="text-input tabular" min="0" max="600" value="${escapeHtml(String(formState.elapsedMinutes))}" placeholder="Ex.: 15" />
            </label>

            <label class="field-label">
              <span>Observação (opcional)</span>
              <input id="qform-note" type="text" class="text-input" maxlength="500" value="${escapeHtml(formState.note)}" placeholder="Revisar mudança de variáveis ou teorema" />
            </label>
          </div>

          <div class="question-form-actions">
            <div class="qform-toggles-group">
              <label class="qform-review-toggle ${formState.includeInReview ? 'is-checked' : ''}">
                <input id="qform-include-review" type="checkbox" ${formState.includeInReview ? 'checked' : ''} />
                <span>Incluir na revisão do módulo</span>
              </label>
              ${
                targetSummary
                  ? `
                    <label class="qform-sync-toggle ${formState.syncContentProgress ? 'is-checked' : ''}" title="Avança automaticamente o contador em Conteúdo, Painel ANPEC e dispara o FSRS ao completar">
                      <input id="qform-sync-content" type="checkbox" ${formState.syncContentProgress ? 'checked' : ''} />
                      <span>Contabilizar em Conteúdo (${escapeHtml(targetSummary.label)}: <strong class="tabular">${targetSummary.done}/${targetSummary.total}</strong>)</span>
                    </label>
                  `
                  : ''
              }
            </div>
            <button type="submit" class="primary-btn">Adicionar questões</button>
          </div>
        </form>
      </section>

      <div class="kpi-grid questions-kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Registradas</div>
          <div class="kpi-value">${scopedTotal}</div>
          <div class="kpi-sub">${escapeHtml(scopeMeta.kpiSub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Fáceis</div>
          <div class="kpi-value is-diff-facil">${facilCount}</div>
          <div class="kpi-sub">${scopedTotal > 0 ? Math.round((facilCount / scopedTotal) * 100) : 0}% do total</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Médias</div>
          <div class="kpi-value is-diff-media">${mediaCount}</div>
          <div class="kpi-sub">${scopedTotal > 0 ? Math.round((mediaCount / scopedTotal) * 100) : 0}% do total</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Difíceis</div>
          <div class="kpi-value is-diff-dificil">${dificilCount}</div>
          <div class="kpi-sub">${scopedTotal > 0 ? Math.round((dificilCount / scopedTotal) * 100) : 0}% do total</div>
        </div>
      </div>

      <section class="analytics-panel questions-history-panel">
        <div class="questions-list-head">
          <div>
            <h2>${escapeHtml(scopeMeta.historyTitle)} (${filteredLogs.length})</h2>
            <p class="chart-sub">Exibição em blocos de ${PAGE_SIZE} questões. Use <strong>Na revisão ★</strong> para filtrar lembretes ou clique no lápis para editar.</p>
          </div>
          <div class="questions-filter-bar">
            <button
              type="button"
              id="qfilter-review-only"
              class="filter-chip ${filters.onlyReview ? 'is-active' : ''}"
              title="Mostrar apenas questões marcadas para revisitar na revisão"
            >Na revisão ★ (${reviewFlaggedCount})</button>
            <input id="qfilter-search" type="search" class="text-input compact-input" value="${escapeHtml(filters.search)}" placeholder="Buscar questão ou módulo..." />
            <select id="qfilter-disc" class="select-input compact-select">${filterDiscOptionsHtml}</select>
            <select id="qfilter-diff" class="select-input compact-select">
              <option value="all" ${filters.difficulty === 'all' ? 'selected' : ''}>Todas as dificuldades</option>
              <option value="dificil" ${filters.difficulty === 'dificil' ? 'selected' : ''}>Difícil</option>
              <option value="media" ${filters.difficulty === 'media' ? 'selected' : ''}>Média</option>
              <option value="facil" ${filters.difficulty === 'facil' ? 'selected' : ''}>Fácil</option>
            </select>
          </div>
        </div>

        <div id="questions-log-list" class="questions-log-list">${rowsHtml}</div>
        ${paginationHtml}
      </section>
    `;

    enhanceAllPopups(container);
    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }

    container.querySelectorAll('[data-qphase-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.qphaseTab;
        if (nextTab === phaseTab) return;
        phaseTab = nextTab;
        if (nextTab === 'aprendendo') {
          formState.stage = REVIEW_STAGES.APRENDENDO;
        } else if (nextTab === 'praticando' && formState.stage === REVIEW_STAGES.APRENDENDO) {
          formState.stage = resolveStageForMod(selectedMod, REVIEW_STAGES.PRATICANDO_L1);
        }
        currentPage = 1;
        render();
      });
    });

    const discSel = document.getElementById('qform-disc');
    const modSel = document.getElementById('qform-mod');
    const refsInput = document.getElementById('qform-refs');
    const minsInput = document.getElementById('qform-minutes');
    const noteInput = document.getElementById('qform-note');

    discSel.addEventListener('change', () => {
      formState.disciplineId = discSel.value;
      const nextDisc = getSelectedDiscipline();
      formState.moduleId = nextDisc.modules[0].id;
      formState.stage = resolveStageForMod(nextDisc.modules[0], formState.stage);
      render();
    });

    modSel.addEventListener('change', () => {
      formState.moduleId = modSel.value;
      const nextMod = getModuleById(formState.disciplineId, formState.moduleId);
      formState.stage = resolveStageForMod(nextMod, formState.stage);
      render();
    });

    refsInput.addEventListener('input', () => {
      formState.questionText = refsInput.value;
    });

    minsInput?.addEventListener('input', () => {
      formState.elapsedMinutes = minsInput.value;
    });

    noteInput.addEventListener('input', () => {
      formState.note = noteInput.value;
    });

    const includeReviewCb = document.getElementById('qform-include-review');
    includeReviewCb?.addEventListener('change', () => {
      formState.includeInReview = Boolean(includeReviewCb.checked);
      includeReviewCb.closest('.qform-review-toggle')?.classList.toggle('is-checked', formState.includeInReview);
    });

    const syncContentCb = document.getElementById('qform-sync-content');
    syncContentCb?.addEventListener('change', () => {
      formState.syncContentProgress = Boolean(syncContentCb.checked);
      syncContentCb.closest('.qform-sync-toggle')?.classList.toggle('is-checked', formState.syncContentProgress);
    });

    container.querySelectorAll('[data-qstage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        formState.stage = btn.dataset.qstage;
        render();
      });
    });

    container.querySelectorAll('[data-qdiff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formState.difficulty = btn.dataset.qdiff;
        render();
      });
    });

    document.getElementById('question-entry-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const rawRefs = parseQuestionRefs(refsInput.value);
      if (rawRefs.length === 0) {
        deps.onNotify('Informe pelo menos uma questão no formato AAAA/Q1–Q15 (ex.: 2024/Q5).');
        refsInput.focus();
        return;
      }

      const normalizedRefs = [];
      for (const raw of rawRefs) {
        const res = normalizeQuestionRefInput(raw);
        if (!res.ok) {
          deps.onNotify(res.error);
          refsInput.focus();
          return;
        }
        if (!normalizedRefs.includes(res.normalized)) {
          normalizedRefs.push(res.normalized);
        }
      }

      const todayIso = toISODate(new Date());
      const existingDupKeys = new Set(allLogs.map((q) => makeQuestionDupKey(q)));
      const noteText = noteInput.value.trim().slice(0, 500);
      const rawMins = Number(minsInput?.value || 0);
      const totalSecs =
        Number.isFinite(rawMins) && rawMins > 0 ? Math.min(86400, Math.round(rawMins * 60)) : 0;
      const perQuestionSecs =
        totalSecs > 0 ? Math.max(1, Math.round(totalSecs / normalizedRefs.length)) : 0;

      const entries = [];
      const duplicateRefs = [];
      for (const ref of normalizedRefs) {
        const candidate = {
          id: createId('qlog'),
          date: todayIso,
          disciplineId: formState.disciplineId,
          moduleId: formState.moduleId,
          phase: formPhase,
          stage: formState.stage,
          questionRef: ref,
          difficulty: formState.difficulty,
          elapsedSeconds: perQuestionSecs,
          ...(noteText ? { note: noteText } : {}),
          ...(formState.includeInReview ? { includeInReview: true } : {}),
        };
        const dupKey = makeQuestionDupKey(candidate);
        if (existingDupKeys.has(dupKey)) {
          duplicateRefs.push(ref);
          continue;
        }
        existingDupKeys.add(dupKey);
        entries.push(candidate);
      }

      if (entries.length === 0) {
        deps.onNotify(
          duplicateRefs.length === 1
            ? `Questão ${duplicateRefs[0]} já foi registrada hoje neste módulo.`
            : `Todas as questões informadas (${duplicateRefs.join(', ')}) já foram registradas hoje neste módulo.`,
        );
        return;
      }

      const syncRequested = Boolean(targetSummary && formState.syncContentProgress);
      const chosenStage = formState.stage;

      formState.questionText = '';
      formState.elapsedMinutes = '';
      formState.note = '';
      formState.includeInReview = false;
      currentPage = 1;
      deps.onAddQuestionLogs(entries, {
        syncContentProgress: syncRequested,
        stage: chosenStage,
        skippedDuplicates: duplicateRefs,
      });
    });

    document.getElementById('qfilter-review-only')?.addEventListener('click', () => {
      filters.onlyReview = !filters.onlyReview;
      currentPage = 1;
      render();
    });

    const searchInput = document.getElementById('qfilter-search');
    searchInput.addEventListener('input', () => {
      filters.search = searchInput.value;
      currentPage = 1;
      const selStart = searchInput.selectionStart;
      render();
      const restored = document.getElementById('qfilter-search');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(selStart, selStart);
      }
    });

    document.getElementById('qfilter-disc').addEventListener('change', (e) => {
      filters.disciplineId = e.target.value;
      currentPage = 1;
      render();
    });

    document.getElementById('qfilter-diff').addEventListener('change', (e) => {
      filters.difficulty = e.target.value;
      currentPage = 1;
      render();
    });

    container.querySelectorAll('[data-qpage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPage = Number(btn.dataset.qpage);
        if (!Number.isFinite(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) {
          return;
        }
        currentPage = nextPage;
        render();
        const historyPanel = container.querySelector('.questions-history-panel');
        historyPanel?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    const listEl = document.getElementById('questions-log-list');
    listEl.addEventListener('click', (e) => {
      const row = e.target.closest('[data-qlog-id]');
      if (!row) return;
      const id = row.dataset.qlogId;

      const diffBtn = e.target.closest('[data-qlog-diff]');
      if (diffBtn) {
        deps.onUpdateQuestionDifficulty(id, diffBtn.dataset.qlogDiff);
        return;
      }

      if (e.target.closest('[data-qlog-toggle-review]')) {
        deps.onToggleQuestionReview?.(id);
        return;
      }

      if (e.target.closest('[data-qlog-edit-toggle]')) {
        editingLogId = editingLogId === id ? null : id;
        render();
        return;
      }

      if (e.target.closest('[data-qlog-edit-cancel]')) {
        editingLogId = null;
        render();
        return;
      }

      if (e.target.closest('[data-qlog-delete]')) {
        if (editingLogId === id) editingLogId = null;
        deps.onDeleteQuestionLog(id);
      }
    });

    listEl.addEventListener('submit', (e) => {
      const editForm = e.target.closest('[data-qlog-edit-form]');
      if (!editForm) return;
      e.preventDefault();
      const id = editForm.dataset.qlogEditForm;
      const note = String(editForm.elements.note?.value || '').trim().slice(0, 500);
      const stage = editForm.elements.stage?.value || REVIEW_STAGES.PRATICANDO_L1;
      const phase = stage === REVIEW_STAGES.APRENDENDO ? 'aprendendo' : 'praticando';
      const date = String(editForm.elements.date?.value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        deps.onNotify('Informe uma data válida.');
        return;
      }
      const rawMins = Number(editForm.elements.minutes?.value || 0);
      const elapsedSeconds =
        Number.isFinite(rawMins) && rawMins > 0 ? Math.min(86400, Math.round(rawMins * 60)) : 0;

      editingLogId = null;
      deps.onUpdateQuestionLog?.(id, { note, stage, phase, date, elapsedSeconds });
    });
  }

  return { render };
}
