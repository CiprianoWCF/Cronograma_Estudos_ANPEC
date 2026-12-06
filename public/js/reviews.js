import { priorityStars } from './anpec-catalog.js';
import { formatIntervalLabel, parseIsoDateLocal, previewFsrsRatings } from './fsrs.js';
import { enhanceAllPopups } from './macos-popup.js';
import {
  ANPEC_DISCIPLINES,
  MONTH_SHORT,
  REVIEW_STAGES,
  computeFsrsQueue,
  escapeHtml,
  getOrphanReviewQuestions,
  getReviewScheduleSettings,
  getWeekReviewConflicts,
} from './state.js';

const PAGE_SIZE = 10;

const WEEKDAY_NAMES_FULL = [
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
  'Domingo',
];

const WEEKDAY_SHORT_JS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const DIFFICULTY_RATINGS = [
  { rating: 1, label: 'Muito difícil', cls: 'is-again' },
  { rating: 2, label: 'Difícil', cls: 'is-hard' },
  { rating: 3, label: 'Médio', cls: 'is-good' },
  { rating: 4, label: 'Fácil', cls: 'is-easy' },
];

const STAGE_TABS = [
  {
    id: 'all',
    label: 'Geral',
    hint: 'Visão unificada de todas as revisões ativas. Novos agendamentos abaixo começam pelo Aprendendo (sem listas do Praticando).',
  },
  {
    id: REVIEW_STAGES.APRENDENDO,
    label: 'Aprendendo',
    hint: 'Revisão dos módulos sem listas do Praticando — inicia automaticamente ao concluir as aulas/Lista do Aprendendo.',
  },
  {
    id: REVIEW_STAGES.PRATICANDO_L1,
    label: 'Lista 1',
    hint: 'Revisões à parte das Listas 1 do Praticando (geralmente mais difíceis), ativadas quando você chegar nessa etapa.',
  },
  {
    id: REVIEW_STAGES.PRATICANDO_L2,
    label: 'Lista 2',
    hint: 'Revisões à parte das Listas 2 do Praticando (nível avançado), ativadas depois da Lista 1.',
  },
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

function getStageTagMarkup(stage, stageMeta) {
  return `<span class="fsrs-stage-tag is-${escapeHtml(stage)}">${escapeHtml(stageMeta?.pillLabel || stage)}</span>`;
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

function getUnscheduledHeaderCopy(targetStage) {
  if (targetStage === REVIEW_STAGES.PRATICANDO_L1) {
    return {
      title: 'Agendar Praticando · Lista 1',
      subtitle:
        'As Listas 1 operam à parte dentro do módulo quando você chegar nessa etapa. Módulos com Aprendendo já no ciclo aparecem primeiro.',
    };
  }
  if (targetStage === REVIEW_STAGES.PRATICANDO_L2) {
    return {
      title: 'Agendar Praticando · Lista 2',
      subtitle:
        'As Listas 2 (mais difíceis) operam à parte após a Lista 1. Módulos com Lista 1 já no ciclo aparecem primeiro.',
    };
  }
  return {
    title: 'Agendar módulos — Aprendendo',
    subtitle:
      'Revisões sem as listas do Praticando. Clique na dificuldade geral de um módulo já estudado ou conclua a parte Aprendendo em Conteúdo para agendar automaticamente.',
  };
}

function renderFlaggedQuestionChipsHtml(flaggedQuestions) {
  if (!Array.isArray(flaggedQuestions) || flaggedQuestions.length === 0) return '';
  return `
    <div class="fsrs-flagged-questions">
      <span class="fsrs-flagged-label">Questões para revisitar:</span>
      <div class="fsrs-flagged-chips">
        ${flaggedQuestions
          .map((q) => {
            const tip = q.note ? `${q.questionRef} — ${q.note}` : `${q.questionRef} (${q.difficulty})`;
            return `
              <span class="fsrs-flagged-chip" title="${escapeHtml(tip)}">
                <span>${escapeHtml(q.questionRef)}${q.note ? ` · <em>${escapeHtml(q.note.slice(0, 42))}${q.note.length > 42 ? '…' : ''}</em>` : ''}</span>
                <button
                  type="button"
                  class="fsrs-flagged-uncheck"
                  data-unflag-qlog="${escapeHtml(q.id)}"
                  title="Marcar como revisitada (remover da revisão)"
                  aria-label="Marcar ${escapeHtml(q.questionRef)} como revisitada"
                >×</button>
              </span>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

export function createReviewsController(deps) {
  let activeStage = 'all'; // 'all' | 'aprendendo' | 'praticando_l1' | 'praticando_l2'
  let activeDisciplineId = 'all'; // 'all' | 'mat' | 'est' | 'micro' | 'macro'
  let unscheduledPage = 1;
  let expandedUpcomingKey = null;
  let highlightedDateIso = null;

  function focusDate(isoDate) {
    activeStage = 'all';
    activeDisciplineId = 'all';
    highlightedDateIso = isoDate || null;
    render();
    requestAnimationFrame(() => {
      if (!isoDate) return;
      const group = document.querySelector(`.fsrs-day-group[data-review-date="${isoDate}"]`);
      if (group) {
        group.scrollIntoView({ behavior: 'smooth', block: 'center' });
        group.classList.add('is-focus-highlight');
        setTimeout(() => group.classList.remove('is-focus-highlight'), 2200);
        return;
      }
      const dueList = document.getElementById('fsrs-due-list');
      if (dueList) {
        dueList.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }

  function focusDisciplineAndStage(discId, stage = 'all') {
    activeDisciplineId = discId || 'all';
    activeStage = stage || 'all';
    unscheduledPage = 1;
    highlightedDateIso = null;
    render();
  }

  function render() {
    const container = document.getElementById('reviews-content');
    if (!container) return;

    const scrollParent = container.closest('.pane-scroll');
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    const state = deps.getState();
    const sched = getReviewScheduleSettings(state);
    const queue = computeFsrsQueue(state, { stage: activeStage, disciplineId: activeDisciplineId });
    const weekConflicts = deps.getWeekStart ? getWeekReviewConflicts(state, deps.getWeekStart()) : [];

    const stageTabMeta = STAGE_TABS.find((t) => t.id === activeStage) || STAGE_TABS[0];
    const isAprendendoPausedView = sched.pauseAprendendo && activeStage === REVIEW_STAGES.APRENDENDO;
    const unschedCopy = getUnscheduledHeaderCopy(queue.unscheduledTargetStage);

    const dueNow = queue.dueNow;
    const dueCardsHtml = isAprendendoPausedView
      ? `<div class="empty-state">As revisões do <strong>Aprendendo</strong> estão pausadas${
          queue.pausedAprendendoCount > 0
            ? ` (${queue.pausedAprendendoCount} ${queue.pausedAprendendoCount === 1 ? 'módulo preservado' : 'módulos preservados'})`
            : ''
        }. O cronograma está focado apenas em <strong>Praticando (Lista 1 e Lista 2)</strong>.<div style="margin-top:10px"><button type="button" class="ghost-btn" data-toggle-pause-aprendendo="false">Retomar revisões do Aprendendo</button></div></div>`
      : dueNow.length === 0
        ? `<div class="empty-state">${
            queue.totalScheduled === 0
              ? activeStage === REVIEW_STAGES.PRATICANDO_L1
                ? 'Nenhuma Lista 1 está no ciclo de revisões ainda. Quando chegar no Praticando, conclua a Lista 1 em <strong>Conteúdo</strong> ou informe sua dificuldade abaixo.'
                : activeStage === REVIEW_STAGES.PRATICANDO_L2
                  ? 'Nenhuma Lista 2 está no ciclo de revisões ainda. Ative abaixo quando avançar para as Listas 2.'
                  : sched.pauseAprendendo
                    ? 'As revisões do Aprendendo estão pausadas. Conclua uma <strong>Lista 1</strong> ou <strong>Lista 2</strong> em Conteúdo ou agende abaixo para começar no Praticando.'
                    : 'Nenhum módulo entrou no ciclo de revisões ainda. Conclua a parte <strong>Aprendendo</strong> em Conteúdo (sem precisar das listas do Praticando) ou escolha a dificuldade geral abaixo.'
              : 'Todas as revisões de hoje neste recorte estão em dia. Confira as próximas datas abaixo ou na Grade semanal.'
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

              const flaggedQuestions = Array.isArray(entry.reviewQuestions) ? entry.reviewQuestions : [];
              const flaggedHtml = renderFlaggedQuestionChipsHtml(flaggedQuestions);

              return `
                <article
                  class="fsrs-review-card"
                  data-review-module-id="${escapeHtml(entry.moduleId)}"
                  data-review-stage="${escapeHtml(entry.stage)}"
                >
                  <div class="fsrs-card-top">
                    <div class="fsrs-card-identity">
                      <div class="fsrs-card-breadcrumb">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-disc-name">${escapeHtml(entry.disc.name)}</span>
                        ${getStageTagMarkup(entry.stage, entry.stageMeta)}
                        <span class="prio-stars" title="Prioridade ANPEC">${priorityStars(entry.priority)}</span>
                        <span class="stat-pill tabular">${entry.completion.pct}% na etapa</span>
                        ${hardHint}
                      </div>
                      <h3 class="fsrs-item-title">${escapeHtml(entry.mod.name)}</h3>
                    </div>
                    <div class="fsrs-card-status">
                      ${getDueBadgeMarkup(entry)}
                      <button type="button" class="mini-link-btn" data-goto-disc="${escapeHtml(entry.disc.id)}" data-goto-mod="${escapeHtml(entry.mod.id)}">Abrir conteúdo</button>
                      ${
                        entry.hasStoredSrs
                          ? `<button type="button" class="icon-btn fsrs-remove-btn" data-remove-module-review="${escapeHtml(entry.moduleId)}" data-remove-stage="${escapeHtml(entry.stage)}" title="Remover esta etapa do ciclo" aria-label="Remover ${escapeHtml(entry.mod.name)} (${escapeHtml(entry.stageMeta.shortLabel)}) do ciclo">×</button>`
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

                  ${flaggedHtml}

                  <div class="fsrs-rating-prompt">Dificuldade geral de ${escapeHtml(entry.stageMeta.label)} nesta revisão:</div>
                  <div class="fsrs-rating-bar" role="group" aria-label="Informar dificuldade geral do módulo">
                    ${renderRatingButtonsHtml(entry.previews)}
                  </div>
                </article>
              `;
            })
            .join('');

    // Group ALL future scheduled reviews by date
    const futureByDate = new Map();
    for (const entry of queue.scheduledFuture) {
      if (!futureByDate.has(entry.dueDate)) futureByDate.set(entry.dueDate, []);
      futureByDate.get(entry.dueDate).push(entry);
    }

    const futureHtml =
      futureByDate.size === 0
        ? '<div class="empty-state">Nenhuma revisão futura agendada neste recorte ainda.</div>'
        : Array.from(futureByDate.entries())
            .map(([iso, list]) => {
              const firstDays = list[0]?.daysUntilDue ?? 0;
              const horizonLabel = firstDays === 1 ? 'Amanhã' : `Em ${firstDays} dias`;
              const rows = list
                .map((entry) => {
                  const isExpanded = expandedUpcomingKey === entry.reviewKey;
                  return `
                    <div
                      class="fsrs-upcoming-item"
                      data-review-module-id="${escapeHtml(entry.moduleId)}"
                      data-review-stage="${escapeHtml(entry.stage)}"
                    >
                      <div class="fsrs-upcoming-row">
                        <div class="fsrs-upcoming-left">
                          <span class="disc-swatch" style="background:${entry.color}"></span>
                          <span class="fsrs-upcoming-title">${escapeHtml(entry.mod.name)}</span>
                          ${getStageTagMarkup(entry.stage, entry.stageMeta)}
                          <span class="tabular-muted">${escapeHtml(entry.disc.name)}</span>
                          ${
                            Array.isArray(entry.reviewQuestions) && entry.reviewQuestions.length > 0
                              ? `<span class="fsrs-flagged-inline" title="Questões marcadas para revisitar">Rever: ${escapeHtml(
                                  Array.from(new Set(entry.reviewQuestions.map((q) => q.questionRef)))
                                    .slice(0, 4)
                                    .join(', '),
                                )}</span>`
                              : ''
                          }
                        </div>
                        <div class="fsrs-upcoming-right">
                          <span class="tabular-muted">Retenção: ${entry.retrievabilityPct}%</span>
                          <button type="button" class="ghost-btn fsrs-early-btn" data-toggle-early-rate="${escapeHtml(entry.reviewKey)}">
                            ${isExpanded ? 'Fechar' : 'Revisar agora'}
                          </button>
                          ${
                            entry.hasStoredSrs
                              ? `<button type="button" class="icon-btn fsrs-remove-btn" data-remove-module-review="${escapeHtml(entry.moduleId)}" data-remove-stage="${escapeHtml(entry.stage)}" title="Remover do ciclo" aria-label="Remover ${escapeHtml(entry.mod.name)} do ciclo">×</button>`
                              : ''
                          }
                        </div>
                      </div>
                      ${
                        isExpanded
                          ? `
                            <div class="fsrs-inline-rate-panel">
                              ${renderFlaggedQuestionChipsHtml(entry.reviewQuestions)}
                              <div class="fsrs-rating-prompt">Informe a dificuldade geral de ${escapeHtml(entry.stageMeta.label)} para recalcular a próxima data:</div>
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
                <div class="fsrs-day-group ${highlightedDateIso === iso ? 'is-focus-highlight' : ''}" data-review-date="${escapeHtml(iso)}">
                  <div class="fsrs-day-group-head">
                    <div class="fsrs-day-group-left">
                      <span class="fsrs-day-group-date">${escapeHtml(formatShortDatePt(iso))}</span>
                      <span class="tabular-muted">(${horizonLabel})</span>
                    </div>
                    <span class="stat-pill tabular">${list.length} ${list.length === 1 ? 'revisão' : 'revisões'}</span>
                  </div>
                  <div class="fsrs-upcoming-list">${rows}</div>
                </div>
              `;
            })
            .join('');

    // Unscheduled modules for the active target stage
    const unscheduled = queue.unscheduled;
    const totalUnschedPages = Math.max(1, Math.ceil(unscheduled.length / PAGE_SIZE));
    unscheduledPage = Math.max(1, Math.min(unscheduledPage, totalUnschedPages));
    const uStart = (unscheduledPage - 1) * PAGE_SIZE;
    const uEnd = Math.min(uStart + PAGE_SIZE, unscheduled.length);
    const pageUnscheduled = unscheduled.slice(uStart, uEnd);

    const unscheduledHtml =
      pageUnscheduled.length === 0
        ? '<div class="empty-state">Todos os módulos disponíveis nesta etapa já estão agendados no ciclo FSRS.</div>'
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

                let prereqPill = '';
                if (entry.stage === REVIEW_STAGES.PRATICANDO_L1) {
                  prereqPill = entry.prereqReady
                    ? '<span class="fsrs-prereq-pill is-ready">Aprendendo ✓</span>'
                    : '<span class="fsrs-prereq-pill">Aprendendo pendente</span>';
                } else if (entry.stage === REVIEW_STAGES.PRATICANDO_L2) {
                  prereqPill = entry.prereqReady
                    ? '<span class="fsrs-prereq-pill is-ready">Lista 1 ✓</span>'
                    : '<span class="fsrs-prereq-pill">Lista 1 pendente</span>';
                }

                return `
                  <div
                    class="fsrs-unsched-row"
                    data-review-module-id="${escapeHtml(entry.moduleId)}"
                    data-review-stage="${escapeHtml(entry.stage)}"
                  >
                    <div class="fsrs-unsched-info">
                      <div class="fsrs-upcoming-left">
                        <span class="disc-swatch" style="background:${entry.color}"></span>
                        <span class="fsrs-upcoming-title">${escapeHtml(entry.mod.name)}</span>
                        ${getStageTagMarkup(entry.stage, entry.stageMeta)}
                        ${prereqPill}
                      </div>
                      <div class="fsrs-unsched-meta tabular-muted">
                        <span>${escapeHtml(entry.disc.name)}</span>
                        <span>·</span>
                        <span>${entry.completion.pct}% na etapa</span>
                        ${
                          entry.hardCount > 0
                            ? `<span>·</span><span class="fsrs-hard-text">${entry.hardCount} ${entry.hardCount === 1 ? 'difícil' : 'difíceis'}</span>`
                            : ''
                        }
                      </div>
                    </div>
                    <div class="fsrs-quick-diff-group" role="group" aria-label="Dificuldade geral de ${escapeHtml(entry.mod.name)} (${escapeHtml(entry.stageMeta.shortLabel)})">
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

    const orphanGroups = getOrphanReviewQuestions(state, {
      disciplineId: activeDisciplineId,
      stage: activeStage,
    });
    const orphanPanelHtml =
      orphanGroups.length > 0
        ? `
          <section class="analytics-panel fsrs-orphan-questions-panel">
            <div class="fsrs-section-head">
              <div>
                <h2>Questões marcadas aguardando ciclo FSRS (${orphanGroups.reduce((acc, g) => acc + g.questions.length, 0)})</h2>
                <p class="chart-sub">Você marcou estas questões para revisitar, mas o módulo ainda não entrou no ciclo FSRS (ou está pausado). Agende abaixo para que apareçam automaticamente no calendário de revisão.</p>
              </div>
            </div>
            <div class="fsrs-upcoming-list">
              ${orphanGroups
                .map((group) => {
                  const previews = previewFsrsRatings(null, { todayIso: queue.todayIso, retention: sched.retention });
                  const quickBtns = DIFFICULTY_RATINGS.map(({ rating, label, cls }) => {
                    const p = previews[rating];
                    const dtLabel = formatDayMonthPt(p.dueDate);
                    return `
                      <button
                        type="button"
                        class="fsrs-quick-diff-btn ${cls}"
                        data-fsrs-rate="${rating}"
                        title="Agendar ${escapeHtml(group.mod.name)} (${escapeHtml(group.stageMeta.shortLabel)}) como ${label} → ${dtLabel}"
                      >
                        <span>${label}</span>
                        <span class="fsrs-quick-date tabular">${escapeHtml(dtLabel)}</span>
                      </button>
                    `;
                  }).join('');
                  return `
                    <div
                      class="fsrs-orphan-card"
                      data-review-module-id="${escapeHtml(group.moduleId)}"
                      data-review-stage="${escapeHtml(group.stage)}"
                    >
                      <div class="fsrs-orphan-head">
                        <div class="fsrs-upcoming-left">
                          <span class="disc-swatch" style="background:${group.color}"></span>
                          <span class="fsrs-upcoming-title">${escapeHtml(group.mod.name)}</span>
                          ${getStageTagMarkup(group.stage, group.stageMeta)}
                          <span class="tabular-muted">${escapeHtml(group.disc.name)}</span>
                        </div>
                        <button type="button" class="mini-link-btn" data-goto-disc="${escapeHtml(group.disc.id)}" data-goto-mod="${escapeHtml(group.mod.id)}">Abrir conteúdo</button>
                      </div>
                      ${renderFlaggedQuestionChipsHtml(group.questions)}
                      <div class="fsrs-orphan-footer">
                        ${
                          group.isAprendendoPaused
                            ? '<span class="tabular-muted">Revisões do Aprendendo estão pausadas.</span><button type="button" class="ghost-btn" data-toggle-pause-aprendendo="false">Retomar Aprendendo</button>'
                            : `<span class="tabular-muted">Agendar este módulo no FSRS:</span><div class="fsrs-quick-diff-group">${quickBtns}</div>`
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
        : '';

    const weekdayOptionsHtml = [
      `<option value="auto" ${sched.weekdayIndex === 'auto' ? 'selected' : ''}>Automático (dia com mais revisões, incl. sáb/dom)</option>`,
      ...WEEKDAY_NAMES_FULL.map(
        (name, idx) => `<option value="${idx}" ${sched.weekdayIndex === idx ? 'selected' : ''}>${name}</option>`,
      ),
    ].join('');

    const stageTabsHtml = STAGE_TABS.map((tab) => {
      const isActive = activeStage === tab.id;
      const isPausedTab = sched.pauseAprendendo && tab.id === REVIEW_STAGES.APRENDENDO;
      const dueCount = queue.dueByStage[tab.id] || 0;
      const schedCount = queue.scheduledByStage[tab.id] || 0;
      const badgeText = isPausedTab ? 'Pausado' : dueCount > 0 ? String(dueCount) : String(schedCount);
      const badgeTitle = isPausedTab
        ? 'Revisões do Aprendendo pausadas'
        : dueCount > 0
          ? `${dueCount} pendente(s) hoje`
          : `${schedCount} agendado(s) no ciclo`;
      return `
        <button
          type="button"
          role="tab"
          aria-selected="${isActive}"
          class="phase-scope-btn ${isActive ? 'is-active' : ''} ${isPausedTab ? 'is-paused-tab' : ''}"
          data-rev-stage="${tab.id}"
          title="${badgeTitle}"
        >
          <span>${escapeHtml(tab.label)}</span>
          <span class="phase-count-badge tabular ${dueCount > 0 ? 'is-due-count' : ''}">${badgeText}</span>
        </button>
      `;
    }).join('');

    const disciplineChipsHtml = [
      `<button type="button" class="filter-chip ${activeDisciplineId === 'all' ? 'is-active' : ''}" data-rev-disc="all">Todas</button>`,
      ...ANPEC_DISCIPLINES.map(
        (disc) => `
          <button type="button" class="filter-chip ${activeDisciplineId === disc.id ? 'is-active' : ''}" data-rev-disc="${disc.id}">
            ${escapeHtml(disc.name)}
          </button>
        `,
      ),
    ].join('');

    const activeStageSchedCount =
      activeStage === 'all' ? queue.scheduledByStage.all : queue.scheduledByStage[activeStage];
    const activeStageDenominatorHtml =
      activeStage === 'all'
        ? ''
        : `<span class="kpi-denom">/${queue.totalByStage[activeStage]}</span>`;
    const activeStageKpiSub =
      activeStage === 'all'
        ? sched.pauseAprendendo
          ? `Aprendendo pausado · ${queue.scheduledByStage.praticando_l1} L1 · ${queue.scheduledByStage.praticando_l2} L2`
          : `${queue.scheduledByStage.aprendendo} Aprend. · ${queue.scheduledByStage.praticando_l1} L1 · ${queue.scheduledByStage.praticando_l2} L2`
        : isAprendendoPausedView
          ? 'Pausado — foco em Praticando'
          : queue.totalScheduled > 0
            ? `Retenção média estimada: ${queue.avgRetentionPct}%`
            : 'Agende módulos abaixo';

    const pausedBannerHtml = sched.pauseAprendendo
      ? `
        <div class="fsrs-alert-banner is-info" role="status">
          <div class="fsrs-alert-text">
            <strong>Revisões do Aprendendo pausadas:</strong> apenas <strong>Praticando (Lista 1 e Lista 2)</strong> está ativo no cronograma${
              queue.pausedAprendendoCount > 0
                ? ` (${queue.pausedAprendendoCount} ${queue.pausedAprendendoCount === 1 ? 'módulo do Aprendendo preservado' : 'módulos do Aprendendo preservados'})`
                : ''
            }.
          </div>
          <button type="button" class="ghost-btn fsrs-alert-btn" data-toggle-pause-aprendendo="false">Retomar Aprendendo</button>
        </div>
      `
      : '';

    const conflictBannerHtml =
      weekConflicts.length > 0
        ? `
          <div class="fsrs-alert-banner is-warning" role="alert">
            <div class="fsrs-alert-text">
              <strong>Conflito de horário na grade:</strong> ${weekConflicts
                .map((c) => `“${escapeHtml(c.blockTitle)}” (${escapeHtml(c.blockRange)}) colide com a revisão (${escapeHtml(c.reviewRange)}) e a próxima faixa já está ocupada`)
                .join('; ')}. Ajuste manualmente na Grade semanal.
            </div>
            <button type="button" class="ghost-btn fsrs-alert-btn" id="fsrs-conflict-goto-grid-btn">Ajustar na grade</button>
          </div>
        `
        : '';

    const stageHintText =
      sched.pauseAprendendo && activeStage === 'all'
        ? 'Modo avançado: revisões do Aprendendo pausadas — apenas Praticando (Lista 1 e Lista 2) ativo.'
        : stageTabMeta.hint;

    container.innerHTML = `
      <!-- Stage Scope Switcher (Aprendendo → Lista 1 → Lista 2) -->
      <div class="fsrs-filter-stack">
        <div class="phase-scope-bar">
          <div class="phase-scope-segmented" role="tablist" aria-label="Filtrar revisões por etapa do módulo">
            ${stageTabsHtml}
          </div>
          <span class="phase-scope-hint">${escapeHtml(stageHintText)}</span>
          ${
            sched.pauseAprendendo
              ? ''
              : `<button
                  type="button"
                  class="ghost-btn fsrs-pause-btn"
                  data-toggle-pause-aprendendo="true"
                  title="Interromper todas as revisões do Aprendendo e manter apenas Praticando (Lista 1 e Lista 2)"
                >Pausar Aprendendo</button>`
          }
        </div>

        <div class="fsrs-disc-filter-bar">
          <span class="fsrs-disc-filter-label">Disciplina:</span>
          <div class="filter-chips" role="group" aria-label="Filtrar por disciplina">
            ${disciplineChipsHtml}
          </div>
        </div>
      </div>

      ${pausedBannerHtml}
      ${conflictBannerHtml}

      <!-- KPIs -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Atrasados</div>
          <div class="kpi-value ${queue.overdue.length > 0 ? 'is-diff-dificil' : ''}">${queue.overdue.length}</div>
          <div class="kpi-sub">Revisões com data vencida</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Para hoje</div>
          <div class="kpi-value ${queue.today.length > 0 ? 'is-accent-text' : ''}">${queue.today.length}</div>
          <div class="kpi-sub">Agendadas na data ideal hoje</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Próximos 7 dias</div>
          <div class="kpi-value">${queue.upcoming7.length}</div>
          <div class="kpi-sub">Marcadas no calendário semanal</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">No ciclo FSRS</div>
          <div class="kpi-value">${activeStageSchedCount}${activeStageDenominatorHtml}</div>
          <div class="kpi-sub">${escapeHtml(activeStageKpiSub)}</div>
        </div>
      </div>

      <!-- Weekly Half-Workday Review Block & FSRS Settings -->
      <section class="analytics-panel fsrs-schedule-panel">
        <div class="fsrs-schedule-head">
          <div>
            <h2>Reserva semanal de revisão na grade (meio dia útil)</h2>
            <p class="chart-sub">Cria automaticamente um bloco de 4h nas semanas com revisões vencendo. Se você arrastar ou editar o bloco, o dia e o horário ficam preservados enquanto a lista de módulos continua atualizada.</p>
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
            <span>Dia padrão</span>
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
            <p class="chart-sub">Informe a dificuldade geral de cada etapa revisada para o FSRS agendar a próxima data.</p>
          </div>
        </div>
        <div id="fsrs-due-list" class="fsrs-due-list">${dueCardsHtml}</div>
      </section>

      ${orphanPanelHtml}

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

      <!-- Unscheduled Modules for Current Stage -->
      ${
        isAprendendoPausedView
          ? ''
          : `
            <section class="analytics-panel">
              <div class="fsrs-section-head">
                <div>
                  <h2>${escapeHtml(unschedCopy.title)} (${unscheduled.length} disponíveis)</h2>
                  <p class="chart-sub">${escapeHtml(unschedCopy.subtitle)}</p>
                </div>
              </div>
              ${unscheduledHtml}
              ${unschedPaginationHtml}
            </section>
          `
      }
    `;

    enhanceAllPopups(container);
    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }

    container.querySelectorAll('[data-rev-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.revStage;
        if (next === activeStage) return;
        activeStage = next;
        unscheduledPage = 1;
        expandedUpcomingKey = null;
        render();
      });
    });

    container.querySelectorAll('[data-rev-disc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.revDisc;
        if (next === activeDisciplineId) return;
        activeDisciplineId = next;
        unscheduledPage = 1;
        expandedUpcomingKey = null;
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
        const key = btn.dataset.toggleEarlyRate;
        expandedUpcomingKey = expandedUpcomingKey === key ? null : key;
        render();
      });
    });

    container.querySelectorAll('[data-fsrs-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const host = btn.closest('[data-review-module-id]');
        if (!host) return;
        const moduleId = host.dataset.reviewModuleId;
        const stage = host.dataset.reviewStage || REVIEW_STAGES.APRENDENDO;
        const rating = Number(btn.dataset.fsrsRate);
        expandedUpcomingKey = null;
        deps.onRateModuleReview(moduleId, rating, stage);
      });
    });

    container.querySelectorAll('[data-remove-module-review]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const moduleId = btn.dataset.removeModuleReview;
        const stage = btn.dataset.removeStage || REVIEW_STAGES.APRENDENDO;
        if (!moduleId) return;
        expandedUpcomingKey = null;
        deps.onRemoveModuleReview(moduleId, stage);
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

    document.getElementById('fsrs-conflict-goto-grid-btn')?.addEventListener('click', () => {
      deps.onOpenGrid();
    });

    container.querySelectorAll('[data-toggle-pause-aprendendo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPaused = btn.dataset.togglePauseAprendendo === 'true';
        deps.onUpdateReviewSchedule({ pauseAprendendo: nextPaused });
      });
    });

    container.querySelectorAll('[data-unflag-qlog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const logId = btn.dataset.unflagQlog;
        if (logId && typeof deps.onUnflagReviewQuestion === 'function') {
          deps.onUnflagReviewQuestion(logId);
        }
      });
    });
  }

  return { render, focusDate, focusDisciplineAndStage };
}
