import { priorityStars } from './anpec-catalog.js';
import { formatIntervalLabel, parseIsoDateLocal } from './fsrs.js';
import { enhanceAllPopups } from './macos-popup.js';
import {
  MONTH_SHORT,
  computeFsrsQueue,
  escapeHtml,
  getReviewScheduleSettings,
} from './state.js';

const PAGE_SIZE = 10;

const WEEKDAY_NAMES_FULL = [
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
];

const WEEKDAY_SHORT_JS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const PHASE_HINTS = {
  all: 'Revisões agendadas pelo algoritmo FSRS-5 ordenadas por urgência de esquecimento.',
  aprendendo: 'Revisões de aulas e tópicos teóricos com maior risco de esquecimento.',
  praticando: 'Revisões de Listas 1 e 2 combinadas com questões difíceis para prática ativa.',
};

function formatShortDatePt(iso) {
  const dt = parseIsoDateLocal(iso);
  if (!dt) return iso || '—';
  const wd = WEEKDAY_SHORT_JS[dt.getDay()];
  return `${wd}, ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;
}

function getDueBadgeMarkup(entry) {
  if (entry.daysUntilDue < 0) {
    const late = Math.abs(entry.daysUntilDue);
    return `<span class="fsrs-due-badge is-overdue">${late === 1 ? '1 dia atrasada' : `${late} dias atrasada`}</span>`;
  }
  if (entry.daysUntilDue === 0) {
    return '<span class="fsrs-due-badge is-today">Para hoje</span>';
  }
  if (entry.daysUntilDue === 1) {
    return '<span class="fsrs-due-badge is-upcoming">Amanhã</span>';
  }
  return `<span class="fsrs-due-badge is-upcoming">Em ${entry.daysUntilDue} dias</span>`;
}

function getRetentionTone(pct) {
  if (pct < 75) return 'is-low';
  if (pct < 88) return 'is-mid';
  return 'is-high';
}

export function createReviewsController(deps) {
  let phaseTab = 'all'; // 'all' | 'aprendendo' | 'praticando'
  let currentPage = 1;

  function render() {
    const container = document.getElementById('reviews-content');
    if (!container) return;

    const scrollParent = container.closest('.pane-scroll');
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    const state = deps.getState();
    const sched = getReviewScheduleSettings(state);

    const queueAll = computeFsrsQueue(state, { phase: 'all' });
    const queueAp = computeFsrsQueue(state, { phase: 'aprendendo' });
    const queuePr = computeFsrsQueue(state, { phase: 'praticando' });
    const queue = phaseTab === 'aprendendo' ? queueAp : phaseTab === 'praticando' ? queuePr : queueAll;

    const dueNow = queue.dueNow;
    const totalPages = Math.max(1, Math.ceil(dueNow.length / PAGE_SIZE));
    currentPage = Math.max(1, Math.min(currentPage, totalPages));
    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, dueNow.length);
    const pageDue = dueNow.slice(startIdx, endIdx);

    const dueCardsHtml =
      pageDue.length === 0
        ? `<div class="empty-state">${
            queue.totalScheduled === 0
              ? 'Nenhum tópico ou lista entrou no ciclo FSRS ainda. Conclua aulas/listas em <strong>Conteúdo</strong> ou marque itens como <strong>Rever</strong> para que o algoritmo calcule automaticamente as datas ideais.'
              : 'Todas as revisões de hoje estão em dia. Confira abaixo as próximas datas agendadas no calendário.'
          }</div>`
        : pageDue
            .map((entry) => {
              const phaseLabel = entry.item.phase === 'aprendendo' ? 'Aprendendo' : 'Praticando';
              const tone = getRetentionTone(entry.retrievabilityPct);
              const stabLabel = formatIntervalLabel(Math.max(1, Math.round(entry.srs.stability || 1)));
              const reps = Number(entry.srs.reps || 0);
              const qChipsHtml =
                entry.relatedQuestions.length > 0
                  ? `
                    <div class="fsrs-active-recall">
                      <span class="fsrs-recall-label">Prática ativa recomendada:</span>
                      <div class="fsrs-recall-chips">
                        ${entry.relatedQuestions
                          .map(
                            (q) =>
                              `<span class="fsrs-recall-chip is-${q.difficulty}">${escapeHtml(q.questionRef)} · ${q.difficulty === 'dificil' ? 'Difícil' : 'Média'}</span>`,
                          )
                          .join('')}
                      </div>
                    </div>
                  `
                  : '';

              return `
                <article class="fsrs-review-card" data-review-item-id="${escapeHtml(entry.item.id)}">
                  <div class="fsrs-card-top">
                    <div class="fsrs-card-identity">
                      <div class="fsrs-card-breadcrumb">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-disc-name">${escapeHtml(entry.disc.name)}</span>
                        <span class="fsrs-sep">·</span>
                        <span class="fsrs-mod-name">${escapeHtml(entry.mod.name)}</span>
                        <span class="question-phase-tag is-${entry.item.phase}">${phaseLabel}</span>
                        <span class="prio-stars" title="Prioridade ANPEC">${priorityStars(entry.priority)}</span>
                      </div>
                      <h3 class="fsrs-item-title">${escapeHtml(entry.item.title)}</h3>
                      ${entry.progress.note ? `<div class="fsrs-item-note">Obs.: ${escapeHtml(entry.progress.note)}</div>` : ''}
                    </div>
                    <div class="fsrs-card-status">
                      ${getDueBadgeMarkup(entry)}
                      <button type="button" class="mini-link-btn" data-goto-disc="${escapeHtml(entry.disc.id)}" data-goto-mod="${escapeHtml(entry.mod.id)}">Abrir conteúdo</button>
                    </div>
                  </div>

                  <div class="fsrs-metrics-strip tabular">
                    <div class="fsrs-retention-wrap">
                      <span class="fsrs-metric-label">Retenção estimada hoje</span>
                      <div class="fsrs-retention-bar">
                        <div class="fsrs-retention-fill ${tone}" style="width:${entry.retrievabilityPct}%"></div>
                      </div>
                      <strong class="fsrs-retention-val ${tone}">${entry.retrievabilityPct}%</strong>
                    </div>
                    <span class="tabular-muted">Estabilidade: ${escapeHtml(stabLabel)}</span>
                    <span class="tabular-muted">${reps} ${reps === 1 ? 'revisão' : 'revisões'}</span>
                  </div>

                  ${qChipsHtml}

                  <div class="fsrs-rating-bar" role="group" aria-label="Avaliar lembrança">
                    <button type="button" class="fsrs-rate-btn is-again" data-fsrs-rate="1">
                      <span class="fsrs-rate-name">Esqueci</span>
                      <span class="fsrs-rate-interval tabular">${escapeHtml(entry.previews[1].label)}</span>
                    </button>
                    <button type="button" class="fsrs-rate-btn is-hard" data-fsrs-rate="2">
                      <span class="fsrs-rate-name">Difícil</span>
                      <span class="fsrs-rate-interval tabular">${escapeHtml(entry.previews[2].label)}</span>
                    </button>
                    <button type="button" class="fsrs-rate-btn is-good" data-fsrs-rate="3">
                      <span class="fsrs-rate-name">Bom</span>
                      <span class="fsrs-rate-interval tabular">${escapeHtml(entry.previews[3].label)}</span>
                    </button>
                    <button type="button" class="fsrs-rate-btn is-easy" data-fsrs-rate="4">
                      <span class="fsrs-rate-name">Fácil</span>
                      <span class="fsrs-rate-interval tabular">${escapeHtml(entry.previews[4].label)}</span>
                    </button>
                  </div>
                </article>
              `;
            })
            .join('');

    const paginationHtml =
      dueNow.length > PAGE_SIZE
        ? `
          <nav class="questions-pagination" aria-label="Paginação de revisões">
            <span class="pagination-summary tabular-muted">Mostrando ${startIdx + 1}–${endIdx} de ${dueNow.length}</span>
            <div class="pagination-controls">
              <button type="button" class="ghost-btn pagination-nav-btn" data-rev-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Anterior</button>
              <span class="tabular-muted">${currentPage}/${totalPages}</span>
              <button type="button" class="ghost-btn pagination-nav-btn" data-rev-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Próxima</button>
            </div>
          </nav>
        `
        : '';

    // Group upcoming 7 days by date
    const upcomingByDate = new Map();
    for (const entry of queue.upcoming7) {
      if (!upcomingByDate.has(entry.dueDate)) upcomingByDate.set(entry.dueDate, []);
      upcomingByDate.get(entry.dueDate).push(entry);
    }

    const upcomingHtml =
      upcomingByDate.size === 0
        ? '<div class="empty-state">Nenhuma revisão programada para os próximos 7 dias.</div>'
        : Array.from(upcomingByDate.entries())
            .map(([iso, list]) => {
              const rows = list
                .map(
                  (entry) => `
                    <div class="fsrs-upcoming-row" data-review-item-id="${escapeHtml(entry.item.id)}">
                      <div class="fsrs-upcoming-left">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-upcoming-title">${escapeHtml(entry.item.title)}</span>
                        <span class="tabular-muted">${escapeHtml(entry.disc.shortName)} · ${escapeHtml(entry.mod.name)}</span>
                      </div>
                      <div class="fsrs-upcoming-right">
                        <span class="tabular-muted">Retenção: ${entry.retrievabilityPct}%</span>
                        <button type="button" class="ghost-btn fsrs-early-btn" data-fsrs-rate="3" title="Antecipar revisão como Bom">Revisar agora</button>
                      </div>
                    </div>
                  `,
                )
                .join('');
              return `
                <div class="fsrs-day-group">
                  <div class="fsrs-day-group-head">
                    <span class="fsrs-day-group-date">${escapeHtml(formatShortDatePt(iso))}</span>
                    <span class="stat-pill tabular">${list.length} ${list.length === 1 ? 'revisão' : 'revisões'}</span>
                  </div>
                  <div class="fsrs-upcoming-list">${rows}</div>
                </div>
              `;
            })
            .join('');

    const weekdayOptionsHtml = [
      `<option value="auto" ${sched.weekdayIndex === 'auto' ? 'selected' : ''}>Automático (dia com mais revisões)</option>`,
      ...WEEKDAY_NAMES_FULL.map(
        (name, idx) => `<option value="${idx}" ${sched.weekdayIndex === idx ? 'selected' : ''}>${name}</option>`,
      ),
    ].join('');

    container.innerHTML = `
      <!-- Phase Scope Switcher -->
      <div class="phase-scope-bar">
        <div class="phase-scope-segmented" role="tablist" aria-label="Filtrar revisões por fase">
          <button type="button" role="tab" aria-selected="${phaseTab === 'all'}" class="phase-scope-btn ${phaseTab === 'all' ? 'is-active' : ''}" data-rev-phase="all">
            <span>Geral</span>
            <span class="phase-count-badge tabular">${queueAll.dueCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${phaseTab === 'aprendendo'}" class="phase-scope-btn ${phaseTab === 'aprendendo' ? 'is-active' : ''}" data-rev-phase="aprendendo">
            <span>Aprendendo</span>
            <span class="phase-count-badge tabular">${queueAp.dueCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${phaseTab === 'praticando'}" class="phase-scope-btn ${phaseTab === 'praticando' ? 'is-active' : ''}" data-rev-phase="praticando">
            <span>Praticando</span>
            <span class="phase-count-badge tabular">${queuePr.dueCount}</span>
          </button>
        </div>
        <span class="phase-scope-hint">${escapeHtml(PHASE_HINTS[phaseTab] || PHASE_HINTS.all)}</span>
      </div>

      <!-- KPIs -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Atrasadas</div>
          <div class="kpi-value ${queue.overdue.length > 0 ? 'is-diff-dificil' : ''}">${queue.overdue.length}</div>
          <div class="kpi-sub">Prioridade máxima de revisão</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Para hoje</div>
          <div class="kpi-value ${queue.today.length > 0 ? 'is-accent-text' : ''}">${queue.today.length}</div>
          <div class="kpi-sub">Vencem na data ideal hoje</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Próximos 7 dias</div>
          <div class="kpi-value">${queue.upcoming7.length}</div>
          <div class="kpi-sub">Marcadas no calendário semanal</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">No ciclo FSRS</div>
          <div class="kpi-value">${queue.totalScheduled}</div>
          <div class="kpi-sub">${queue.totalScheduled > 0 ? `Retenção média estimada: ${queue.avgRetentionPct}%` : 'Conclua itens para iniciar'}</div>
        </div>
      </div>

      <!-- Weekly Half-Workday Review Block & FSRS Settings -->
      <section class="analytics-panel fsrs-schedule-panel">
        <div class="fsrs-schedule-head">
          <div>
            <h2>Reserva semanal de revisão na grade (meio dia útil)</h2>
            <p class="chart-sub">Reserva automaticamente 4h em um dia útil da semana para revisões FSRS. Você pode arrastar ou editar o bloco livremente na grade.</p>
          </div>
          <div class="fsrs-schedule-actions">
            <button type="button" id="fsrs-sync-grid-btn" class="ghost-btn">Atualizar bloco na grade</button>
            <button type="button" id="fsrs-open-grid-btn" class="primary-btn capsule-btn">Ver na grade</button>
          </div>
        </div>

        <div class="fsrs-schedule-controls">
          <label class="field-label">
            <span>Reserva automática</span>
            <select id="fsrs-enabled-select" class="select-input">
              <option value="true" ${sched.enabled ? 'selected' : ''}>Ativada (4h por semana)</option>
              <option value="false" ${!sched.enabled ? 'selected' : ''}>Desativada</option>
            </select>
          </label>
          <label class="field-label">
            <span>Dia útil padrão</span>
            <select id="fsrs-weekday-select" class="select-input">${weekdayOptionsHtml}</select>
          </label>
          <label class="field-label">
            <span>Turno (meio período)</span>
            <select id="fsrs-shift-select" class="select-input">
              <option value="afternoon" ${sched.shift === 'afternoon' ? 'selected' : ''}>Tarde (14:00–18:00)</option>
              <option value="morning" ${sched.shift === 'morning' ? 'selected' : ''}>Manhã (08:00–12:00)</option>
            </select>
          </label>
          <label class="field-label">
            <span>Retenção alvo (FSRS)</span>
            <select id="fsrs-retention-select" class="select-input">
              <option value="0.85" ${sched.retention === 0.85 ? 'selected' : ''}>85% (carga leve)</option>
              <option value="0.9" ${sched.retention === 0.9 ? 'selected' : ''}>90% (recomendado)</option>
              <option value="0.95" ${sched.retention === 0.95 ? 'selected' : ''}>95% (alta intensidade)</option>
            </select>
          </label>
        </div>
      </section>

      <!-- Due Now Queue -->
      <section class="analytics-panel">
        <div class="fsrs-section-head">
          <div>
            <h2>Revisar agora (${dueNow.length})</h2>
            <p class="chart-sub">Tente lembrar os conceitos e resolva as questões sugeridas antes de escolher sua nota.</p>
          </div>
        </div>
        <div id="fsrs-due-list" class="fsrs-due-list">${dueCardsHtml}</div>
        ${paginationHtml}
      </section>

      <!-- Upcoming 7 Days -->
      <section class="analytics-panel">
        <div class="fsrs-section-head">
          <div>
            <h2>Próximos 7 dias (${queue.upcoming7.length})</h2>
            <p class="chart-sub">Estas datas também ficam sinalizadas no cabeçalho dos dias na Grade semanal.</p>
          </div>
        </div>
        <div class="fsrs-upcoming-groups">${upcomingHtml}</div>
      </section>
    `;

    enhanceAllPopups(container);
    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }

    container.querySelectorAll('[data-rev-phase]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.revPhase;
        if (next === phaseTab) return;
        phaseTab = next;
        currentPage = 1;
        render();
      });
    });

    container.querySelectorAll('[data-rev-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = Number(btn.dataset.revPage);
        if (!Number.isFinite(p) || p < 1 || p > totalPages || p === currentPage) return;
        currentPage = p;
        render();
      });
    });

    container.querySelectorAll('[data-fsrs-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = btn.closest('[data-review-item-id]');
        if (!card) return;
        const itemId = card.dataset.reviewItemId;
        const rating = Number(btn.dataset.fsrsRate);
        deps.onRateReview(itemId, rating);
      });
    });

    container.querySelectorAll('[data-goto-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deps.onGoToContent(btn.dataset.gotoDisc, btn.dataset.gotoMod);
      });
    });

    document.getElementById('fsrs-enabled-select')?.addEventListener('change', (e) => {
      deps.onUpdateReviewSchedule({ enabled: e.target.value === 'true' });
    });

    document.getElementById('fsrs-weekday-select')?.addEventListener('change', (e) => {
      const val = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
      deps.onUpdateReviewSchedule({ weekdayIndex: val });
    });

    document.getElementById('fsrs-shift-select')?.addEventListener('change', (e) => {
      deps.onUpdateReviewSchedule({ shift: e.target.value });
    });

    document.getElementById('fsrs-retention-select')?.addEventListener('change', (e) => {
      deps.onUpdateReviewSchedule({ retention: Number(e.target.value) });
    });

    document.getElementById('fsrs-sync-grid-btn')?.addEventListener('click', () => {
      deps.onForceSyncReviewBlock();
    });

    document.getElementById('fsrs-open-grid-btn')?.addEventListener('click', () => {
      deps.onOpenGrid();
    });
  }

  return { render };
}
