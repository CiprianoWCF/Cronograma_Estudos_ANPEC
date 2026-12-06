import { priorityStars } from './anpec-catalog.js';
import { formatIntervalLabel, parseIsoDateLocal } from './fsrs.js';
import { enhanceAllPopups } from './macos-popup.js';
import {
  ANPEC_DISCIPLINES,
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

const DIFFICULTY_RATINGS = [
  { rating: 1, label: 'Muito difícil', cls: 'is-again' },
  { rating: 2, label: 'Difícil', cls: 'is-hard' },
  { rating: 3, label: 'Médio', cls: 'is-good' },
  { rating: 4, label: 'Fácil', cls: 'is-easy' },
];

function formatShortDatePt(iso) {
  const dt = parseIsoDateLocal(iso);
  if (!dt) return iso || '—';
  const wd = WEEKDAY_SHORT_JS[dt.getDay()];
  return `${wd}, ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;
}

function formatDayMonthPt(iso) {
  const dt = parseIsoDateLocal(iso);
  if (!dt) return iso || '—';
  return `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;
}

function getDueBadgeMarkup(entry) {
  if (entry.daysUntilDue < 0) {
    const late = Math.abs(entry.daysUntilDue);
    return `<span class="fsrs-due-badge is-overdue">${late === 1 ? '1 dia atrasado' : `${late} dias atrasado`}</span>`;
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

function renderRatingButtonsHtml(previews) {
  return DIFFICULTY_RATINGS.map(({ rating, label, cls }) => {
    const preview = previews[rating];
    const nextDateLabel = formatDayMonthPt(preview.dueDate);
    return `
      <button type="button" class="fsrs-rate-btn ${cls}" data-fsrs-rate="${rating}">
        <span class="fsrs-rate-name">${label}</span>
        <span class="fsrs-rate-interval tabular">${escapeHtml(preview.label)} · ${escapeHtml(nextDateLabel)}</span>
      </button>
    `;
  }).join('');
}

export function createReviewsController(deps) {
  let activeDisciplineId = 'all'; // 'all' | 'mat' | 'est' | 'micro' | 'macro'
  let unscheduledPage = 1;
  let expandedUpcomingModuleId = null;

  function render() {
    const container = document.getElementById('reviews-content');
    if (!container) return;

    const scrollParent = container.closest('.pane-scroll');
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    const state = deps.getState();
    const sched = getReviewScheduleSettings(state);
    const queue = computeFsrsQueue(state, { disciplineId: activeDisciplineId });

    const dueNow = queue.dueNow;
    const dueCardsHtml =
      dueNow.length === 0
        ? `<div class="empty-state">${
            queue.totalScheduled === 0
              ? 'Nenhum módulo está agendado ainda. Escolha a dificuldade geral de um módulo na lista abaixo ou conclua um módulo em <strong>Conteúdo</strong> para calcular a primeira data.'
              : 'Todas as revisões de módulos de hoje estão em dia. Confira as próximas datas abaixo ou no calendário semanal.'
          }</div>`
        : dueNow
            .map((entry) => {
              const tone = getRetentionTone(entry.retrievabilityPct);
              const stabLabel = formatIntervalLabel(Math.max(1, Math.round(entry.srs.stability || 1)));
              const reps = Number(entry.srs.reps || 0);
              const lastRevLabel = entry.srs.lastReview ? formatDayMonthPt(entry.srs.lastReview) : 'Início';
              const hardHint =
                entry.hardCount > 0
                  ? `<span class="fsrs-hard-hint">${entry.hardCount} ${entry.hardCount === 1 ? 'questão difícil' : 'questões difíceis'}</span>`
                  : '';

              return `
                <article class="fsrs-review-card" data-review-module-id="${escapeHtml(entry.moduleId)}">
                  <div class="fsrs-card-top">
                    <div class="fsrs-card-identity">
                      <div class="fsrs-card-breadcrumb">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-disc-name">${escapeHtml(entry.disc.name)}</span>
                        <span class="prio-stars" title="Prioridade ANPEC">${priorityStars(entry.priority)}</span>
                        <span class="stat-pill tabular">${entry.completion.pct}% em Conteúdo</span>
                        ${hardHint}
                      </div>
                      <h3 class="fsrs-item-title">${escapeHtml(entry.mod.name)}</h3>
                    </div>
                    <div class="fsrs-card-status">
                      ${getDueBadgeMarkup(entry)}
                      <button type="button" class="mini-link-btn" data-goto-disc="${escapeHtml(entry.disc.id)}" data-goto-mod="${escapeHtml(entry.mod.id)}">Abrir conteúdo</button>
                      ${
                        entry.hasStoredSrs
                          ? `<button type="button" class="icon-btn fsrs-remove-btn" data-remove-module-review="${escapeHtml(entry.moduleId)}" title="Remover módulo do ciclo de revisões" aria-label="Remover ${escapeHtml(entry.mod.name)} do ciclo">×</button>`
                          : ''
                      }
                    </div>
                  </div>

                  <div class="fsrs-metrics-strip tabular">
                    <div class="fsrs-retention-wrap">
                      <span class="fsrs-metric-label">Retenção estimada</span>
                      <div class="fsrs-retention-bar">
                        <div class="fsrs-retention-fill ${tone}" style="width:${entry.retrievabilityPct}%"></div>
                      </div>
                      <strong class="fsrs-retention-val ${tone}">${entry.retrievabilityPct}%</strong>
                    </div>
                    <span class="tabular-muted">Última: ${escapeHtml(lastRevLabel)}</span>
                    <span class="tabular-muted">Estabilidade: ${escapeHtml(stabLabel)}</span>
                    <span class="tabular-muted">${reps} ${reps === 1 ? 'revisão' : 'revisões'}</span>
                  </div>

                  <div class="fsrs-rating-prompt">Dificuldade geral do módulo nesta revisão:</div>
                  <div class="fsrs-rating-bar" role="group" aria-label="Informar dificuldade geral do módulo">
                    ${renderRatingButtonsHtml(entry.previews)}
                  </div>
                </article>
              `;
            })
            .join('');

    // Group ALL future scheduled reviews by date (upcoming 7 days + later)
    const futureByDate = new Map();
    for (const entry of queue.scheduledFuture) {
      if (!futureByDate.has(entry.dueDate)) futureByDate.set(entry.dueDate, []);
      futureByDate.get(entry.dueDate).push(entry);
    }

    const futureHtml =
      futureByDate.size === 0
        ? '<div class="empty-state">Nenhuma revisão futura agendada ainda.</div>'
        : Array.from(futureByDate.entries())
            .map(([iso, list]) => {
              const firstDays = list[0]?.daysUntilDue ?? 0;
              const horizonLabel =
                firstDays === 1 ? 'Amanhã' : firstDays <= 7 ? `Em ${firstDays} dias` : `Em ${firstDays} dias`;
              const rows = list
                .map((entry) => {
                  const isExpanded = expandedUpcomingModuleId === entry.moduleId;
                  return `
                    <div class="fsrs-upcoming-item" data-review-module-id="${escapeHtml(entry.moduleId)}">
                      <div class="fsrs-upcoming-row">
                        <div class="fsrs-upcoming-left">
                          <span class="disc-swatch" style="background:${entry.color}"></span>
                          <span class="fsrs-upcoming-title">${escapeHtml(entry.mod.name)}</span>
                          <span class="tabular-muted">${escapeHtml(entry.disc.name)} · ${entry.completion.pct}%</span>
                        </div>
                        <div class="fsrs-upcoming-right">
                          <span class="tabular-muted">Retenção: ${entry.retrievabilityPct}%</span>
                          <button type="button" class="ghost-btn fsrs-early-btn" data-toggle-early-rate="${escapeHtml(entry.moduleId)}">
                            ${isExpanded ? 'Fechar' : 'Revisar agora'}
                          </button>
                          ${
                            entry.hasStoredSrs
                              ? `<button type="button" class="icon-btn fsrs-remove-btn" data-remove-module-review="${escapeHtml(entry.moduleId)}" title="Remover do ciclo" aria-label="Remover ${escapeHtml(entry.mod.name)} do ciclo">×</button>`
                              : ''
                          }
                        </div>
                      </div>
                      ${
                        isExpanded
                          ? `
                            <div class="fsrs-inline-rate-panel">
                              <div class="fsrs-rating-prompt">Informe a dificuldade geral para recalcular a próxima data:</div>
                              <div class="fsrs-rating-bar" role="group" aria-label="Informar dificuldade geral do módulo">
                                ${renderRatingButtonsHtml(entry.previews)}
                              </div>
                            </div>
                          `
                          : ''
                      }
                    </div>
                  `;
                })
                .join('');
              return `
                <div class="fsrs-day-group">
                  <div class="fsrs-day-group-head">
                    <div class="fsrs-day-group-left">
                      <span class="fsrs-day-group-date">${escapeHtml(formatShortDatePt(iso))}</span>
                      <span class="tabular-muted">(${horizonLabel})</span>
                    </div>
                    <span class="stat-pill tabular">${list.length} ${list.length === 1 ? 'módulo' : 'módulos'}</span>
                  </div>
                  <div class="fsrs-upcoming-list">${rows}</div>
                </div>
              `;
            })
            .join('');

    // Unscheduled modules (quick 1-click general difficulty to enter FSRS schedule)
    const unscheduled = queue.unscheduled;
    const totalUnschedPages = Math.max(1, Math.ceil(unscheduled.length / PAGE_SIZE));
    unscheduledPage = Math.max(1, Math.min(unscheduledPage, totalUnschedPages));
    const uStart = (unscheduledPage - 1) * PAGE_SIZE;
    const uEnd = Math.min(uStart + PAGE_SIZE, unscheduled.length);
    const pageUnscheduled = unscheduled.slice(uStart, uEnd);

    const unscheduledHtml =
      pageUnscheduled.length === 0
        ? '<div class="empty-state">Todos os módulos deste filtro já estão agendados no ciclo FSRS.</div>'
        : `<div class="fsrs-upcoming-list">
            ${pageUnscheduled
              .map((entry) => {
                const btns = DIFFICULTY_RATINGS.map(({ rating, label, cls }) => {
                  const preview = entry.previews[rating];
                  const dtLabel = formatDayMonthPt(preview.dueDate);
                  return `
                    <button
                      type="button"
                      class="fsrs-quick-diff-btn ${cls}"
                      data-fsrs-rate="${rating}"
                      title="${label} → próxima revisão em ${preview.label} (${dtLabel})"
                    >
                      <span>${label}</span>
                      <span class="fsrs-quick-date tabular">${escapeHtml(dtLabel)}</span>
                    </button>
                  `;
                }).join('');

                return `
                  <div class="fsrs-unsched-row" data-review-module-id="${escapeHtml(entry.moduleId)}">
                    <div class="fsrs-unsched-info">
                      <div class="fsrs-upcoming-left">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-upcoming-title">${escapeHtml(entry.mod.name)}</span>
                      </div>
                      <div class="fsrs-unsched-meta tabular-muted">
                        <span>${escapeHtml(entry.disc.name)}</span>
                        <span>·</span>
                        <span>${entry.completion.pct}% concluído</span>
                        ${
                          entry.hardCount > 0
                            ? `<span>·</span><span class="fsrs-hard-text">${entry.hardCount} ${entry.hardCount === 1 ? 'difícil' : 'difíceis'}</span>`
                            : ''
                        }
                      </div>
                    </div>
                    <div class="fsrs-quick-diff-group" role="group" aria-label="Dificuldade geral de ${escapeHtml(entry.mod.name)}">
                      ${btns}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>`;

    const unschedPaginationHtml =
      unscheduled.length > PAGE_SIZE
        ? `
          <nav class="questions-pagination" aria-label="Paginação de módulos disponíveis">
            <span class="pagination-summary tabular-muted">Mostrando ${uStart + 1}–${uEnd} de ${unscheduled.length} módulos</span>
            <div class="pagination-controls">
              <button type="button" class="ghost-btn pagination-nav-btn" data-unsched-page="${unscheduledPage - 1}" ${unscheduledPage <= 1 ? 'disabled' : ''}>Anterior</button>
              <span class="tabular-muted">${unscheduledPage}/${totalUnschedPages}</span>
              <button type="button" class="ghost-btn pagination-nav-btn" data-unsched-page="${unscheduledPage + 1}" ${unscheduledPage >= totalUnschedPages ? 'disabled' : ''}>Próxima</button>
            </div>
          </nav>
        `
        : '';

    const weekdayOptionsHtml = [
      `<option value="auto" ${sched.weekdayIndex === 'auto' ? 'selected' : ''}>Automático (dia com mais revisões)</option>`,
      ...WEEKDAY_NAMES_FULL.map(
        (name, idx) => `<option value="${idx}" ${sched.weekdayIndex === idx ? 'selected' : ''}>${name}</option>`,
      ),
    ].join('');

    const disciplineTabsHtml = [
      `<button type="button" role="tab" aria-selected="${activeDisciplineId === 'all'}" class="phase-scope-btn ${activeDisciplineId === 'all' ? 'is-active' : ''}" data-rev-disc="all">
        <span>Todas</span>
        <span class="phase-count-badge tabular">${queue.dueByDiscipline.all}</span>
      </button>`,
      ...ANPEC_DISCIPLINES.map((disc) => {
        const isActive = activeDisciplineId === disc.id;
        const count = queue.dueByDiscipline[disc.id] || 0;
        return `
          <button type="button" role="tab" aria-selected="${isActive}" class="phase-scope-btn ${isActive ? 'is-active' : ''}" data-rev-disc="${disc.id}">
            <span>${escapeHtml(disc.name)}</span>
            <span class="phase-count-badge tabular">${count}</span>
          </button>
        `;
      }),
    ].join('');

    container.innerHTML = `
      <!-- Discipline Scope Switcher -->
      <div class="phase-scope-bar">
        <div class="phase-scope-segmented" role="tablist" aria-label="Filtrar revisões por disciplina">
          ${disciplineTabsHtml}
        </div>
        <span class="phase-scope-hint">Revisão por módulo completo — informe a dificuldade geral e o FSRS agenda a próxima data.</span>
      </div>

      <!-- KPIs -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Atrasados</div>
          <div class="kpi-value ${queue.overdue.length > 0 ? 'is-diff-dificil' : ''}">${queue.overdue.length}</div>
          <div class="kpi-sub">Módulos com data vencida</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Para hoje</div>
          <div class="kpi-value ${queue.today.length > 0 ? 'is-accent-text' : ''}">${queue.today.length}</div>
          <div class="kpi-sub">Agendados na data ideal hoje</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Próximos 7 dias</div>
          <div class="kpi-value">${queue.upcoming7.length}</div>
          <div class="kpi-sub">Marcados no calendário semanal</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Módulos no ciclo</div>
          <div class="kpi-value">${queue.scheduledByDiscipline.all}<span class="kpi-denom">/${queue.totalModules}</span></div>
          <div class="kpi-sub">${queue.totalScheduled > 0 ? `Retenção média estimada: ${queue.avgRetentionPct}%` : 'Agende módulos abaixo'}</div>
        </div>
      </div>

      <!-- Weekly Half-Workday Review Block & FSRS Settings -->
      <section class="analytics-panel fsrs-schedule-panel">
        <div class="fsrs-schedule-head">
          <div>
            <h2>Reserva semanal de revisão na grade (meio dia útil)</h2>
            <p class="chart-sub">Reserva automaticamente 4h em um dia útil da semana para revisar os módulos agendados. Você pode arrastar ou editar o bloco livremente na grade.</p>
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
              <option value="0.85" ${sched.retention === 0.85 ? 'selected' : ''}>85% (intervalos mais longos)</option>
              <option value="0.9" ${sched.retention === 0.9 ? 'selected' : ''}>90% (recomendado)</option>
              <option value="0.95" ${sched.retention === 0.95 ? 'selected' : ''}>95% (revisões mais frequentes)</option>
            </select>
          </label>
        </div>
      </section>

      <!-- Due Now Queue -->
      <section class="analytics-panel">
        <div class="fsrs-section-head">
          <div>
            <h2>Revisar agora (${dueNow.length})</h2>
            <p class="chart-sub">Após revisar o módulo, informe a dificuldade geral para o FSRS agendar a próxima data.</p>
          </div>
        </div>
        <div id="fsrs-due-list" class="fsrs-due-list">${dueCardsHtml}</div>
      </section>

      <!-- Full Upcoming Schedule -->
      <section class="analytics-panel">
        <div class="fsrs-section-head">
          <div>
            <h2>Agenda de revisões (${queue.scheduledFuture.length})</h2>
            <p class="chart-sub">Datas futuras calculadas pelo FSRS. Os dias com revisão também ficam marcados no cabeçalho da Grade semanal.</p>
          </div>
        </div>
        <div class="fsrs-upcoming-groups">${futureHtml}</div>
      </section>

      <!-- Unscheduled Modules -->
      <section class="analytics-panel">
        <div class="fsrs-section-head">
          <div>
            <h2>Agendar módulos (${unscheduled.length} disponíveis)</h2>
            <p class="chart-sub">Clique na dificuldade geral de qualquer módulo já estudado para calcular a próxima data de revisão. Módulos concluídos 100% em Conteúdo entram automaticamente.</p>
          </div>
        </div>
        ${unscheduledHtml}
        ${unschedPaginationHtml}
      </section>
    `;

    enhanceAllPopups(container);
    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }

    container.querySelectorAll('[data-rev-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.revDisc;
        if (next === activeDisciplineId) return;
        activeDisciplineId = next;
        unscheduledPage = 1;
        expandedUpcomingModuleId = null;
        render();
      });
    });

    container.querySelectorAll('[data-unsched-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = Number(btn.dataset.unschedPage);
        if (!Number.isFinite(p) || p < 1 || p > totalUnschedPages || p === unscheduledPage) return;
        unscheduledPage = p;
        render();
      });
    });

    container.querySelectorAll('[data-toggle-early-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modId = btn.dataset.toggleEarlyRate;
        expandedUpcomingModuleId = expandedUpcomingModuleId === modId ? null : modId;
        render();
      });
    });

    container.querySelectorAll('[data-fsrs-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const host = btn.closest('[data-review-module-id]');
        if (!host) return;
        const moduleId = host.dataset.reviewModuleId;
        const rating = Number(btn.dataset.fsrsRate);
        expandedUpcomingModuleId = null;
        deps.onRateModuleReview(moduleId, rating);
      });
    });

    container.querySelectorAll('[data-remove-module-review]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const moduleId = btn.dataset.removeModuleReview;
        if (!moduleId) return;
        expandedUpcomingModuleId = null;
        deps.onRemoveModuleReview(moduleId);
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
