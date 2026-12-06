import {
  renderDifficultyDonutSvg,
  renderDisciplineProgressSvg,
  renderEvolutionSvg,
  renderPriorityBreakdownMarkup,
  renderQuestionDifficultyChartMarkup,
  renderTimePieChartMarkup,
} from './charts.js';
import {
  computeAnpecMetrics,
  computeEvolutionSeries,
  computeQuestionDifficultyMetrics,
  computeStudyTimeSlices,
  computeWeekSummary,
  escapeHtml,
  formatMinutes,
  getSwatch,
  getWeekDays,
} from './state.js';

const chartPrefs = {
  panelPhase: 'all', // 'all' | 'aprendendo' | 'praticando'
  timeScope: null, // 'week' | 'all'
  timeSource: 'planned', // 'planned' | 'actual'
  evoPhase: 'aprendendo', // 'aprendendo' | 'praticando'
  evoMode: 'cumulative', // 'cumulative' | 'weekly'
};

const PANEL_PHASE_META = {
  all: {
    label: 'Geral',
    hint: 'Visão consolidada de Aprendendo, Praticando, tempo de estudo e revisões.',
  },
  aprendendo: {
    label: 'Aprendendo',
    hint: 'Métricas exclusivas de aulas, tópicos teóricos, evolução de atividades e questões de fixação.',
  },
  praticando: {
    label: 'Praticando',
    hint: 'Métricas exclusivas de Listas 1 e 2, evolução de questões e mapa de dificuldade na prática.',
  },
};

export function getAnalyticsChartState(state, weekStart) {
  const weekTime = computeStudyTimeSlices(state, weekStart, { scope: 'week', source: chartPrefs.timeSource });
  const resolvedScope = chartPrefs.timeScope || (weekTime.totalMinutes > 0 ? 'week' : 'all');
  const resolvedEvoPhase =
    chartPrefs.panelPhase === 'aprendendo' || chartPrefs.panelPhase === 'praticando'
      ? chartPrefs.panelPhase
      : chartPrefs.evoPhase;
  return {
    panelPhase: chartPrefs.panelPhase,
    timeScope: resolvedScope,
    timeSource: chartPrefs.timeSource,
    evoPhase: resolvedEvoPhase,
    evoMode: chartPrefs.evoMode,
  };
}

export function renderAnalyticsView(container, badgeEl, state, weekStart, callbacks) {
  const scrollParent = container?.closest('.pane-scroll');
  const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

  const weekDays = getWeekDays(weekStart);
  if (badgeEl) {
    const first = weekDays[0];
    const last = weekDays[6];
    badgeEl.textContent = `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort}`;
  }

  const panelPhase = chartPrefs.panelPhase;
  const isAll = panelPhase === 'all';
  const isAprendendo = panelPhase === 'aprendendo';
  const isPraticando = panelPhase === 'praticando';
  const phaseMeta = PANEL_PHASE_META[panelPhase] || PANEL_PHASE_META.all;

  const metrics = computeAnpecMetrics(state);
  const { aprendendo, praticando, byDiscipline, reviewItems, strategy } = metrics;
  const { plannedStudyMins, actualStudyMins, plannedPersonalMins, weekDiscMins } = computeWeekSummary(state, weekStart);

  const chartState = getAnalyticsChartState(state, weekStart);
  const timeData = computeStudyTimeSlices(state, weekStart, {
    scope: chartState.timeScope,
    source: chartState.timeSource,
  });
  const evolution = computeEvolutionSeries(state);
  const diffMetrics = computeQuestionDifficultyMetrics(state, { phase: panelPhase });

  const scopedReviewItems = isAll
    ? reviewItems
    : reviewItems.filter(({ item }) => item.phase === panelPhase);

  const weeklyActivitiesGoal = Number(state.settings?.weeklyActivitiesGoal ?? 100);
  const weeklyQuestionsGoal = Number(state.settings?.weeklyQuestionsGoal ?? 100);

  const apPct = aprendendo.includedCount > 0 ? Math.round((aprendendo.doneCount / aprendendo.includedCount) * 100) : 0;
  const prPct = praticando.includedCount > 0 ? Math.round((praticando.doneCount / praticando.includedCount) * 100) : 0;

  const aprendendoCardHtml = `
    <section class="analytics-panel phase-summary-card">
      <div class="phase-summary-head">
        <h2>Aprendendo (Aulas e atividades)</h2>
        <span class="pill-badge tabular">Previsão: ${escapeHtml(aprendendo.forecastDate)}</span>
      </div>
      <div class="phase-kpi-row tabular">
        <div><div class="kpi-label">Incluídas</div><div class="kpi-value">${aprendendo.includedCount}</div></div>
        <div><div class="kpi-label">Concluídas</div><div class="kpi-value">${aprendendo.doneCount}</div></div>
        <div><div class="kpi-label">Pendentes</div><div class="kpi-value">${aprendendo.pendingCount}</div></div>
        <div><div class="kpi-label">Progresso</div><div class="kpi-value">${apPct}%</div></div>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${apPct}%;background:var(--accent)"></div></div>
    </section>
  `;

  const praticandoCardHtml = `
    <section class="analytics-panel phase-summary-card">
      <div class="phase-summary-head">
        <h2>Praticando (Listas 1 e 2)</h2>
        <span class="pill-badge tabular">Previsão: ${escapeHtml(praticando.forecastDate)}</span>
      </div>
      <div class="phase-kpi-row tabular">
        <div><div class="kpi-label">Incluídas</div><div class="kpi-value">${praticando.includedCount}</div></div>
        <div><div class="kpi-label">Concluídas</div><div class="kpi-value">${praticando.doneCount}</div></div>
        <div><div class="kpi-label">Pendentes</div><div class="kpi-value">${praticando.pendingCount}</div></div>
        <div><div class="kpi-label">Progresso</div><div class="kpi-value">${prPct}%</div></div>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${prPct}%;background:var(--apple-teal)"></div></div>
    </section>
  `;

  const overviewHtml = isAll
    ? `<div class="overview-two-col">${aprendendoCardHtml}${praticandoCardHtml}</div>`
    : isAprendendo
      ? aprendendoCardHtml
      : praticandoCardHtml;

  const disciplineRowsHtml = Array.from(byDiscipline.values())
    .map(({ disc, aprendendo: dAp, praticando: dPr }) => {
      const sw = getSwatch(disc.colorKey);
      const apDiscPct = dAp.includedCount > 0 ? Math.round((dAp.doneCount / dAp.includedCount) * 100) : 0;
      const prDiscPct = dPr.includedCount > 0 ? Math.round((dPr.doneCount / dPr.includedCount) * 100) : 0;
      const wk = weekDiscMins.get(disc.id) || { planned: 0, actual: 0 };
      const goalHrs = Number(state.settings?.disciplineGoals?.[disc.id] ?? disc.defaultWeeklyGoalHours);

      const apBarHtml = `
        <div class="mini-progress-block">
          <div class="mini-progress-labels tabular">
            <span>Aprendendo</span>
            <span>${dAp.doneCount}/${dAp.includedCount} ativ. (${apDiscPct}%)</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${apDiscPct}%;background:${sw.color}"></div></div>
        </div>
      `;

      const prBarHtml = `
        <div class="mini-progress-block">
          <div class="mini-progress-labels tabular">
            <span>Praticando</span>
            <span>${dPr.doneCount}/${dPr.includedCount} quest. (${prDiscPct}%)</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${prDiscPct}%;background:${sw.color};opacity:0.75"></div></div>
        </div>
      `;

      return `
        <div class="anpec-disc-row">
          <div class="anpec-disc-name-col">
            <span class="disc-swatch" style="background:${sw.color}"></span>
            <div>
              <div class="anpec-disc-name">${escapeHtml(disc.name)}</div>
              <div class="tabular-muted">Semana: ${formatMinutes(wk.planned)} planejado · ${formatMinutes(wk.actual)} cronômetro</div>
            </div>
          </div>

          <div class="anpec-disc-bars ${isAll ? '' : 'is-single'}">
            ${isAll || isAprendendo ? apBarHtml : ''}
            ${isAll || isPraticando ? prBarHtml : ''}
          </div>

          <label class="goal-input-wrap">
            <span class="tabular-muted">Meta h/sem</span>
            <input
              type="number"
              class="disc-goal-input tabular"
              data-disc-id="${disc.id}"
              min="1"
              max="60"
              step="0.5"
              value="${goalHrs}"
            />
          </label>
        </div>
      `;
    })
    .join('');

  const reviewHtml =
    scopedReviewItems.length === 0
      ? `<div class="empty-state">${
          isAll
            ? 'Nenhuma aula ou lista marcada como <strong>Necessário rever</strong> ainda. Use o botão <em>Rever</em> ao estudar conteúdos que precisam de reforço.'
            : `Nenhum item da fase <strong>${phaseMeta.label}</strong> marcado para revisão.`
        }</div>`
      : `
        <div class="review-list">
          ${scopedReviewItems
            .map(({ disc, mod, item, progress }) => {
              const sw = getSwatch(disc.colorKey);
              return `
                <div class="review-item-card">
                  <div class="review-item-info">
                    <span class="disc-swatch" style="background:${sw.color}"></span>
                    <div>
                      <div class="review-item-title">${escapeHtml(disc.name)} — ${escapeHtml(mod.name)} · <strong>${escapeHtml(item.title)}</strong></div>
                      ${progress.note ? `<div class="review-item-note">Obs.: ${escapeHtml(progress.note)}</div>` : ''}
                    </div>
                  </div>
                  <div class="review-item-actions">
                    <button type="button" class="ghost-btn goto-content-btn" data-disc-id="${disc.id}" data-mod-id="${mod.id}">Abrir conteúdo</button>
                    <button type="button" class="primary-btn clear-review-btn" data-item-id="${escapeHtml(item.id)}">Concluir revisão</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const progressCardHtml = `
    <section class="analytics-panel chart-card">
      <div class="chart-card-head">
        <div>
          <h2>${isAll ? 'Progresso por matéria' : `Progresso por matéria — ${phaseMeta.label}`}</h2>
          <p class="chart-sub">${
            isAll
              ? 'Comparativo visual de atividades (Aprendendo) e questões (Praticando).'
              : isAprendendo
                ? 'Percentual concluído de aulas e atividades em cada disciplina.'
                : 'Percentual concluído das questões das Listas 1 e 2 em cada disciplina.'
          }</p>
        </div>
      </div>
      ${renderDisciplineProgressSvg(byDiscipline, { phase: panelPhase })}
    </section>
  `;

  const priorityCardHtml = `
    <section class="analytics-panel chart-card">
      <div class="chart-card-head">
        <div>
          <h2>${isAll ? 'Visão por prioridades' : `Visão por prioridades — ${phaseMeta.label}`}</h2>
          <p class="chart-sub">Distribuição do avanço por nível de prioridade da estratégia selecionada.</p>
        </div>
      </div>
      ${renderPriorityBreakdownMarkup(aprendendo, praticando, { phase: panelPhase })}
    </section>
  `;

  const chartsRowHtml = isAll
    ? `
      <div class="analytics-charts-grid">
        <section class="analytics-panel chart-card">
          <div class="chart-card-head">
            <div>
              <h2>Divisão do tempo de estudo por matéria</h2>
              <p class="chart-sub">Identifique se alguma disciplina está recebendo horas demais ou de menos.</p>
            </div>
            <div class="chart-toggles">
              <div class="mini-toggle-group" role="group" aria-label="Período do tempo">
                <button type="button" class="mini-toggle ${chartState.timeScope === 'week' ? 'is-active' : ''}" data-time-scope="week">Semana</button>
                <button type="button" class="mini-toggle ${chartState.timeScope === 'all' ? 'is-active' : ''}" data-time-scope="all">Tudo</button>
              </div>
              <div class="mini-toggle-group" role="group" aria-label="Fonte do tempo">
                <button type="button" class="mini-toggle ${chartState.timeSource === 'planned' ? 'is-active' : ''}" data-time-source="planned">Grade</button>
                <button type="button" class="mini-toggle ${chartState.timeSource === 'actual' ? 'is-active' : ''}" data-time-source="actual">Cronômetro</button>
              </div>
            </div>
          </div>
          ${renderTimePieChartMarkup(timeData)}
        </section>

        ${progressCardHtml}
      </div>
    `
    : `
      <div class="analytics-charts-grid">
        ${progressCardHtml}
        ${priorityCardHtml}
      </div>
    `;

  container.innerHTML = `
    <!-- Phase Scope Switcher (Geral | Aprendendo | Praticando) -->
    <div class="phase-scope-bar">
      <div class="phase-scope-segmented" role="tablist" aria-label="Filtrar painel por fase">
        <button type="button" role="tab" aria-selected="${isAll}" class="phase-scope-btn ${isAll ? 'is-active' : ''}" data-panel-phase="all">
          <span>Geral</span>
        </button>
        <button type="button" role="tab" aria-selected="${isAprendendo}" class="phase-scope-btn ${isAprendendo ? 'is-active' : ''}" data-panel-phase="aprendendo">
          <span>Aprendendo</span>
          <span class="phase-count-badge tabular">${apPct}%</span>
        </button>
        <button type="button" role="tab" aria-selected="${isPraticando}" class="phase-scope-btn ${isPraticando ? 'is-active' : ''}" data-panel-phase="praticando">
          <span>Praticando</span>
          <span class="phase-count-badge tabular">${prPct}%</span>
        </button>
      </div>
      <span class="phase-scope-hint">${escapeHtml(phaseMeta.hint)}</span>
    </div>

    <!-- Strategy & Weekly Pace Controls -->
    <div class="analytics-panel strategy-strip">
      <div class="strategy-group">
        <span class="strategy-label">Estratégia ANPEC</span>
        <div class="kind-toggle strategy-toggle" role="group" aria-label="Selecionar estratégia">
          <button type="button" class="kind-btn ${strategy === 'extensivo' ? 'is-active' : ''}" data-strategy="extensivo">Extensivo (Sem EB+)</button>
          <button type="button" class="kind-btn ${strategy === 'intensivo' ? 'is-active' : ''}" data-strategy="intensivo">Intensivo (Sem EB)</button>
        </div>
      </div>

      <div class="pace-inputs">
        ${
          isAll || isAprendendo
            ? `
              <label class="field-inline">
                <span>Ritmo Aprendendo (ativ./sem)</span>
                <input id="pace-activities-input" type="number" min="1" max="1000" value="${weeklyActivitiesGoal}" />
              </label>
            `
            : ''
        }
        ${
          isAll || isPraticando
            ? `
              <label class="field-inline">
                <span>Ritmo Praticando (quest./sem)</span>
                <input id="pace-questions-input" type="number" min="1" max="1000" value="${weeklyQuestionsGoal}" />
              </label>
            `
            : ''
        }
      </div>
    </div>

    <!-- Phase Summary Overview -->
    ${overviewHtml}

    <!-- Visual Charts Row -->
    ${chartsRowHtml}

    <!-- Evolution Chart -->
    <section class="analytics-panel chart-card">
      <div class="chart-card-head">
        <div>
          <h2>${
            isAll
              ? 'Evolução semanal de atividades e questões'
              : isAprendendo
                ? 'Evolução semanal — Aprendendo (atividades)'
                : 'Evolução semanal — Praticando (questões)'
          }</h2>
          <p class="chart-sub">Acompanhamento acumulado ou semanal nas quatro disciplinas.</p>
        </div>
        <div class="chart-toggles">
          ${
            isAll
              ? `
                <div class="mini-toggle-group" role="group" aria-label="Fase da evolução">
                  <button type="button" class="mini-toggle ${chartState.evoPhase === 'aprendendo' ? 'is-active' : ''}" data-evo-phase="aprendendo">Atividades</button>
                  <button type="button" class="mini-toggle ${chartState.evoPhase === 'praticando' ? 'is-active' : ''}" data-evo-phase="praticando">Questões</button>
                </div>
              `
              : ''
          }
          <div class="mini-toggle-group" role="group" aria-label="Modo da evolução">
            <button type="button" class="mini-toggle ${chartState.evoMode === 'cumulative' ? 'is-active' : ''}" data-evo-mode="cumulative">Acumulado</button>
            <button type="button" class="mini-toggle ${chartState.evoMode === 'weekly' ? 'is-active' : ''}" data-evo-mode="weekly">Por semana</button>
          </div>
        </div>
      </div>
      ${renderEvolutionSvg(evolution, { phase: chartState.evoPhase, mode: chartState.evoMode })}
    </section>

    <!-- Priority Breakdown Visual (General view renders full-width 2-col card) -->
    ${isAll ? priorityCardHtml : ''}

    ${
      isAll
        ? `
          <!-- Weekly Time Control KPIs (General View) -->
          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-label">Estudo planejado na semana</div>
              <div class="kpi-value">${formatMinutes(plannedStudyMins)}</div>
              <div class="kpi-sub">Soma dos blocos na grade atual</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Tempo realizado (cronômetro)</div>
              <div class="kpi-value">${formatMinutes(actualStudyMins)}</div>
              <div class="kpi-sub">${plannedStudyMins > 0 ? Math.round((actualStudyMins / plannedStudyMins) * 100) : 0}% do planejado</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Vida pessoal na semana</div>
              <div class="kpi-value">${formatMinutes(plannedPersonalMins)}</div>
              <div class="kpi-sub">Descanso, treino e rotina</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Marcados para revisão</div>
              <div class="kpi-value">${reviewItems.length}</div>
              <div class="kpi-sub">Itens sinalizados como rever</div>
            </div>
          </div>
        `
        : ''
    }

    <!-- Question Difficulty Map (Donut Charts) -->
    <section class="analytics-panel chart-card">
      <div class="chart-card-head">
        <div>
          <h2>${isAll ? 'Mapa de dificuldade nas questões ANPEC' : `Mapa de dificuldade — ${phaseMeta.label}`}</h2>
          <p class="chart-sub">${
            isAll
              ? 'Identifique em quais disciplinas e módulos você encontrou maior dificuldade ao resolver questões.'
              : `Distribuição de dificuldade considerando apenas questões da fase ${phaseMeta.label}.`
          }</p>
        </div>
        <div class="diff-summary-pills tabular">
          <span class="diff-stat-pill">Total: ${diffMetrics.total}</span>
          <span class="diff-stat-pill is-dificil">Difíceis: ${diffMetrics.dificil} (${diffMetrics.dificilPct}%)</span>
          <span class="diff-stat-pill is-media">Médias: ${diffMetrics.media} (${diffMetrics.mediaPct}%)</span>
          <span class="diff-stat-pill is-facil">Fáceis: ${diffMetrics.facil} (${diffMetrics.facilPct}%)</span>
        </div>
      </div>

      ${renderQuestionDifficultyChartMarkup(diffMetrics)}

      <div class="hard-modules-wrap">
        <h3 class="hard-modules-title">${isAll ? 'Módulos com maior dificuldade' : `Módulos com maior dificuldade — ${phaseMeta.label}`}</h3>
        ${
          diffMetrics.hardestModules.length === 0
            ? `<div class="empty-state">${
                isAll
                  ? 'Nenhuma questão classificada. Use a aba <strong>Questões</strong> para registrar e classificar questões como fáceis, médias ou difíceis.'
                  : `Nenhuma questão classificada na fase <strong>${phaseMeta.label}</strong> ainda.`
              }</div>`
            : `<div class="hard-modules-grid">${diffMetrics.hardestModules
                .slice(0, 8)
                .map(
                  (m) => `
                    <div class="hard-module-card">
                      <div class="hard-module-head">
                        <div class="hard-module-meta">
                          <span class="disc-swatch" style="background:${m.color}"></span>
                          <span class="hard-module-disc">${escapeHtml(m.disc.shortName)}</span>
                          <span class="hard-module-name">${escapeHtml(m.mod.name)}</span>
                        </div>
                        <button type="button" class="mini-link-btn goto-content-btn" data-disc-id="${escapeHtml(m.disc.id)}" data-mod-id="${escapeHtml(m.mod.id)}">Abrir módulo</button>
                      </div>
                      <div class="hard-module-body">
                        ${renderDifficultyDonutSvg({
                          dificil: m.dificil,
                          media: m.media,
                          facil: m.facil,
                          total: m.total,
                          centerValue: `${m.dificilPct}%`,
                          centerSub: 'dif.',
                          centerAccent: m.dificil > 0,
                          className: 'hard-module-donut-svg',
                          ariaLabel: `${m.mod.name}: ${m.dificil} difíceis, ${m.media} médias, ${m.facil} fáceis`,
                        })}
                        <div class="hard-module-stats tabular">
                          <div class="hard-module-stat-line">
                            <span class="diff-pie-stat-label"><span class="diff-legend-dot is-dificil"></span>Difíceis</span>
                            <span class="is-diff-dificil">${m.dificil} (${m.dificilPct}%)</span>
                          </div>
                          <div class="hard-module-stat-line">
                            <span class="diff-pie-stat-label"><span class="diff-legend-dot is-media"></span>Médias</span>
                            <span class="is-diff-media">${m.media} (${m.mediaPct}%)</span>
                          </div>
                          <div class="hard-module-stat-line">
                            <span class="diff-pie-stat-label"><span class="diff-legend-dot is-facil"></span>Fáceis</span>
                            <span class="is-diff-facil">${m.facil} (${m.facilPct}%)</span>
                          </div>
                          ${
                            isAll
                              ? `<div class="hard-module-phase-meta tabular-muted">${m.aprendendoCount} apr. · ${m.praticandoCount} prat.</div>`
                              : `<div class="hard-module-phase-meta tabular-muted">${m.total} ${m.total === 1 ? 'questão' : 'questões'} em ${phaseMeta.label}</div>`
                          }
                        </div>
                      </div>
                      ${
                        m.hardRefs.length > 0
                          ? `<div class="hard-refs-row">${m.hardRefs
                              .map((r) => `<span class="hard-ref-chip">${escapeHtml(r)}</span>`)
                              .join('')}</div>`
                          : ''
                      }
                    </div>
                  `,
                )
                .join('')}</div>`
        }
      </div>
    </section>

    <!-- Progress by Discipline -->
    <section class="analytics-panel">
      <h2>${isAll ? 'Metas semanais e detalhamento por disciplina' : `Detalhamento por disciplina — ${phaseMeta.label}`}</h2>
      <div class="anpec-disc-table">${disciplineRowsHtml}</div>
    </section>

    <!-- Review Queue -->
    <section class="analytics-panel">
      <h2>${isAll ? 'Fila de revisão (Necessário rever)' : `Fila de revisão — ${phaseMeta.label} (${scopedReviewItems.length})`}</h2>
      ${reviewHtml}
    </section>
  `;

  if (scrollParent) {
    scrollParent.scrollTop = prevScrollTop;
  }

  container.querySelectorAll('[data-panel-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPhase = btn.dataset.panelPhase;
      if (nextPhase === chartPrefs.panelPhase) return;
      chartPrefs.panelPhase = nextPhase;
      renderAnalyticsView(container, badgeEl, state, weekStart, callbacks);
    });
  });

  container.querySelectorAll('[data-strategy]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onChangeStrategy(btn.dataset.strategy));
  });

  container.querySelectorAll('[data-time-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartPrefs.timeScope = btn.dataset.timeScope;
      renderAnalyticsView(container, badgeEl, state, weekStart, callbacks);
    });
  });

  container.querySelectorAll('[data-time-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartPrefs.timeSource = btn.dataset.timeSource;
      renderAnalyticsView(container, badgeEl, state, weekStart, callbacks);
    });
  });

  container.querySelectorAll('[data-evo-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartPrefs.evoPhase = btn.dataset.evoPhase;
      renderAnalyticsView(container, badgeEl, state, weekStart, callbacks);
    });
  });

  container.querySelectorAll('[data-evo-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartPrefs.evoMode = btn.dataset.evoMode;
      renderAnalyticsView(container, badgeEl, state, weekStart, callbacks);
    });
  });

  const paceActInput = container.querySelector('#pace-activities-input');
  const paceQInput = container.querySelector('#pace-questions-input');
  paceActInput?.addEventListener('change', () => {
    callbacks.onChangePace('weeklyActivitiesGoal', Math.max(1, Number(paceActInput.value) || 100));
  });
  paceQInput?.addEventListener('change', () => {
    callbacks.onChangePace('weeklyQuestionsGoal', Math.max(1, Number(paceQInput.value) || 100));
  });

  container.querySelectorAll('.disc-goal-input').forEach((input) => {
    input.addEventListener('change', () => {
      callbacks.onChangeDisciplineGoal(input.dataset.discId, Math.max(1, Number(input.value) || 6));
    });
  });

  container.querySelectorAll('.goto-content-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onGoToContent(btn.dataset.discId, btn.dataset.modId);
    });
  });

  container.querySelectorAll('.clear-review-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onClearReview(btn.dataset.itemId);
    });
  });
}
