import { enhanceAllPopups } from './macos-popup.js';
import {
  ANPEC_DISCIPLINES,
  createId,
  escapeHtml,
  getDisciplineById,
  getModuleById,
  getSwatch,
  toISODate,
} from './state.js';
import { formatClock, parseQuestionRefs } from './timer-sync.js';

const PAGE_SIZE = 10;

const DIFFICULTY_META = {
  facil: { label: 'Fácil', cls: 'is-facil' },
  media: { label: 'Média', cls: 'is-media' },
  dificil: { label: 'Difícil', cls: 'is-dificil' },
};

const PHASE_SCOPE_META = {
  all: {
    label: 'Geral',
    hint: 'Visão consolidada das questões de Aprendendo e Praticando.',
    kpiSub: 'Total nas duas fases',
    historyTitle: 'Histórico geral',
  },
  aprendendo: {
    label: 'Aprendendo',
    hint: 'Questões feitas durante aulas, leitura e fixação de teoria.',
    kpiSub: 'Na fase Aprendendo',
    historyTitle: 'Histórico — Aprendendo',
  },
  praticando: {
    label: 'Praticando',
    hint: 'Questões das listas de exercícios, provas anteriores e simulados.',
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

export function createQuestionsController(deps) {
  let phaseTab = 'all'; // 'all' | 'aprendendo' | 'praticando'

  let formState = {
    disciplineId: ANPEC_DISCIPLINES[0].id,
    moduleId: ANPEC_DISCIPLINES[0].modules[0].id,
    phase: 'praticando',
    questionText: '',
    difficulty: 'media',
    note: '',
    includeInReview: false,
  };

  let filters = {
    disciplineId: 'all',
    difficulty: 'all',
    search: '',
  };

  let currentPage = 1;

  function getSelectedDiscipline() {
    return getDisciplineById(formState.disciplineId) || ANPEC_DISCIPLINES[0];
  }

  function formatDisplayDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return '';
    const [y, m, d] = isoDate.split('-');
    return `${d}/${m}/${y}`;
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

    const searchLower = filters.search.trim().toLowerCase();
    const filteredLogs = [...scopedLogs]
      .reverse()
      .filter((entry) => {
        if (filters.disciplineId !== 'all' && entry.disciplineId !== filters.disciplineId) return false;
        if (filters.difficulty !== 'all' && entry.difficulty !== filters.difficulty) return false;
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
              : 'Nenhuma questão corresponde aos filtros selecionados.'
          }</div>`
        : pageLogs
            .map((entry) => {
              const disc = getDisciplineById(entry.disciplineId) || ANPEC_DISCIPLINES[0];
              const mod = getModuleById(disc.id, entry.moduleId);
              const sw = getSwatch(disc.colorKey);
              const phaseLabel = entry.phase === 'aprendendo' ? 'Aprendendo' : 'Praticando';
              const secs = Number(entry.elapsedSeconds || 0);
              const timeText = secs > 0 ? formatClock(secs) : '';
              return `
                <div class="question-log-row" data-qlog-id="${escapeHtml(entry.id)}">
                  <div class="question-log-main">
                    <div class="question-log-top">
                      <span class="disc-swatch" style="background:${sw.color}"></span>
                      <span class="question-ref-badge">${escapeHtml(entry.questionRef)}</span>
                      ${phaseTab === 'all' ? `<span class="question-phase-tag is-${entry.phase === 'aprendendo' ? 'aprendendo' : 'praticando'}">${phaseLabel}</span>` : ''}
                      <span class="question-mod-text">${escapeHtml(disc.shortName)} · ${escapeHtml(mod?.name || entry.moduleId)}</span>
                    </div>
                    ${
                      entry.note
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
                    <button type="button" class="icon-btn question-delete-btn" data-qlog-delete="1" title="Remover registro" aria-label="Remover registro">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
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
            <p class="chart-sub">Escolha a disciplina, o módulo, a fase e informe um ou mais códigos separados por vírgula.</p>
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
              <span>Fase</span>
              <div class="segmented-control" role="group" aria-label="Fase de estudo">
                <button type="button" class="seg-btn ${formState.phase === 'aprendendo' ? 'is-active' : ''}" data-qphase="aprendendo">Aprendendo</button>
                <button type="button" class="seg-btn ${formState.phase === 'praticando' ? 'is-active' : ''}" data-qphase="praticando">Praticando</button>
              </div>
            </div>
          </div>

          <div class="question-form-grid question-form-grid-bottom">
            <label class="field-label">
              <span>Questões</span>
              <input id="qform-refs" type="text" class="text-input" maxlength="240" value="${escapeHtml(formState.questionText)}" placeholder="ANPEC 2023/Q05, ANPEC 2023/Q06" />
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
              <span>Observação (opcional)</span>
              <input id="qform-note" type="text" class="text-input" maxlength="200" value="${escapeHtml(formState.note)}" placeholder="Revisar mudança de variáveis ou teorema" />
            </label>
          </div>

          <div class="question-form-actions">
            <label class="qform-review-toggle ${formState.includeInReview ? 'is-checked' : ''}">
              <input id="qform-include-review" type="checkbox" ${formState.includeInReview ? 'checked' : ''} />
              <span>Incluir na revisão do módulo</span>
            </label>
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
            <p class="chart-sub">Exibição em blocos de ${PAGE_SIZE} questões para manter a leitura limpa.</p>
          </div>
          <div class="questions-filter-bar">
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
        if (nextTab === 'aprendendo' || nextTab === 'praticando') {
          formState.phase = nextTab;
        }
        currentPage = 1;
        render();
      });
    });

    const discSel = document.getElementById('qform-disc');
    const modSel = document.getElementById('qform-mod');
    const refsInput = document.getElementById('qform-refs');
    const noteInput = document.getElementById('qform-note');

    discSel.addEventListener('change', () => {
      formState.disciplineId = discSel.value;
      const nextDisc = getSelectedDiscipline();
      formState.moduleId = nextDisc.modules[0].id;
      render();
    });

    modSel.addEventListener('change', () => {
      formState.moduleId = modSel.value;
    });

    refsInput.addEventListener('input', () => {
      formState.questionText = refsInput.value;
    });

    noteInput.addEventListener('input', () => {
      formState.note = noteInput.value;
    });

    const includeReviewCb = document.getElementById('qform-include-review');
    includeReviewCb?.addEventListener('change', () => {
      formState.includeInReview = Boolean(includeReviewCb.checked);
      includeReviewCb.closest('.qform-review-toggle')?.classList.toggle('is-checked', formState.includeInReview);
    });

    container.querySelectorAll('[data-qphase]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formState.phase = btn.dataset.qphase;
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
      const refs = parseQuestionRefs(refsInput.value);
      if (refs.length === 0) {
        deps.onNotify('Informe pelo menos uma questão (ANPEC 2023/Q05).');
        refsInput.focus();
        return;
      }
      const todayIso = toISODate(new Date());
      const noteText = noteInput.value.trim().slice(0, 500);
      const entries = refs.map((ref) => ({
        id: createId('qlog'),
        date: todayIso,
        disciplineId: formState.disciplineId,
        moduleId: formState.moduleId,
        phase: formState.phase,
        questionRef: ref,
        difficulty: formState.difficulty,
        elapsedSeconds: 0,
        ...(noteText ? { note: noteText } : {}),
        ...(formState.includeInReview ? { includeInReview: true } : {}),
      }));

      formState.questionText = '';
      formState.note = '';
      formState.includeInReview = false;
      currentPage = 1;
      deps.onAddQuestionLogs(entries);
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

    document.getElementById('questions-log-list').addEventListener('click', (e) => {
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

      if (e.target.closest('[data-qlog-delete]')) {
        deps.onDeleteQuestionLog(id);
      }
    });
  }

  return { render };
}
