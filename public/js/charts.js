import { ANPEC_DISCIPLINES, escapeHtml, formatMinutes, getSwatch } from './state.js';

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(cx, cy, rOuter, rInner, startAngle, endAngle) {
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
  const p3 = polarToCartesian(cx, cy, rInner, endAngle);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function renderTimePieChartMarkup(timeData) {
  const { totalMinutes, slices } = timeData;
  const activeSlices = slices.filter((s) => s.minutes > 0);
  const cx = 100;
  const cy = 100;
  const rOuter = 82;
  const rInner = 50;

  let shapesHtml = '';
  if (totalMinutes <= 0 || activeSlices.length === 0) {
    shapesHtml = `<circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="rgba(0, 0, 0, 0.06)" stroke-width="${rOuter - rInner}" />`;
  } else if (activeSlices.length === 1) {
    const only = activeSlices[0];
    shapesHtml = `
      <circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="${only.color}" stroke-width="${rOuter - rInner}">
        <title>${escapeHtml(only.disc.name)}: ${formatMinutes(only.minutes)} (100%)</title>
      </circle>
    `;
  } else {
    let angle = 0;
    shapesHtml = activeSlices
      .map((s) => {
        const sweep = (s.minutes / totalMinutes) * 360;
        const start = angle;
        const end = angle + sweep;
        angle = end;
        const d = describeDonutArc(cx, cy, rOuter, rInner, start, end);
        return `
          <path d="${d}" fill="${s.color}" stroke="#FFFFFF" stroke-width="2">
            <title>${escapeHtml(s.disc.name)}: ${formatMinutes(s.minutes)} (${s.pct}%)</title>
          </path>
        `;
      })
      .join('');
  }

  const centerMain = totalMinutes > 0 ? formatMinutes(totalMinutes) : '0m';
  const centerSub = totalMinutes > 0 ? 'total' : 'sem estudo';

  const legendHtml = slices
    .map(
      (s) => `
        <div class="pie-legend-row">
          <span class="pie-legend-left">
            <span class="disc-swatch" style="background: ${s.color}"></span>
            <span class="pie-legend-name">${escapeHtml(s.disc.name)}</span>
          </span>
          <span class="pie-legend-val tabular">${formatMinutes(s.minutes)} <strong>(${s.pct}%)</strong></span>
        </div>
      `
    )
    .join('');

  const dominant = activeSlices.reduce((best, cur) => (!best || cur.minutes > best.minutes ? cur : best), null);
  const imbalanceHtml =
    totalMinutes > 0 && dominant && dominant.pct >= 60 && activeSlices.length < 4
      ? `<div class="balance-callout">Atenção: <strong>${escapeHtml(dominant.disc.name)}</strong> concentra ${dominant.pct}% do tempo neste período.</div>`
      : totalMinutes === 0
        ? `<div class="balance-callout is-muted">Agende blocos de estudo na grade ou registre minutos no cronômetro para visualizar a distribuição.</div>`
        : '';

  return `
    <div class="pie-layout">
      <svg class="pie-svg" viewBox="0 0 200 200" role="img" aria-label="Gráfico de pizza da divisão de tempo por disciplina">
        ${shapesHtml}
        <text x="${cx}" y="${cy - 3}" text-anchor="middle" class="pie-center-value">${escapeHtml(centerMain)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="pie-center-sub">${escapeHtml(centerSub)}</text>
      </svg>
      <div class="pie-legend">
        ${legendHtml}
        ${imbalanceHtml}
      </div>
    </div>
  `;
}

export function renderDisciplineProgressSvg(byDiscipline, { phase = 'all' } = {}) {
  const width = 460;
  const singlePhase = phase === 'aprendendo' || phase === 'praticando';
  const rowHeight = singlePhase ? 36 : 46;
  const topPad = 14;
  const height = topPad + ANPEC_DISCIPLINES.length * rowHeight + 24;
  const labelW = 128;
  const barW = 248;

  const rowsHtml = ANPEC_DISCIPLINES.map((disc, idx) => {
    const entry = byDiscipline.get(disc.id);
    const sw = getSwatch(disc.colorKey);
    const apPct = entry && entry.aprendendo.includedCount > 0 ? Math.round((entry.aprendendo.doneCount / entry.aprendendo.includedCount) * 100) : 0;
    const prPct = entry && entry.praticando.includedCount > 0 ? Math.round((entry.praticando.doneCount / entry.praticando.includedCount) * 100) : 0;
    const y = topPad + idx * rowHeight;

    if (singlePhase) {
      const pct = phase === 'aprendendo' ? apPct : prPct;
      const phaseLabel = phase === 'aprendendo' ? 'Aprendendo' : 'Praticando';
      const fillOpacity = phase === 'aprendendo' ? '1' : '0.78';
      return `
        <g transform="translate(0, ${y})">
          <rect x="0" y="5" width="8" height="20" rx="2" fill="${sw.color}" />
          <text x="14" y="19" class="svg-label-strong">${escapeHtml(disc.name)}</text>
          <rect x="${labelW}" y="9" width="${barW}" height="12" rx="6" fill="rgba(0, 0, 0, 0.06)" />
          <rect x="${labelW}" y="9" width="${Math.max(pct > 0 ? 4 : 0, (barW * pct) / 100).toFixed(1)}" height="12" rx="6" fill="${sw.color}" fill-opacity="${fillOpacity}">
            <title>${escapeHtml(disc.name)} — ${phaseLabel}: ${pct}%</title>
          </rect>
          <text x="${labelW + barW + 10}" y="19" class="svg-value">${pct}%</text>
        </g>
      `;
    }

    return `
      <g transform="translate(0, ${y})">
        <rect x="0" y="9" width="8" height="22" rx="2" fill="${sw.color}" />
        <text x="14" y="24" class="svg-label-strong">${escapeHtml(disc.name)}</text>
        <rect x="${labelW}" y="7" width="${barW}" height="10" rx="5" fill="rgba(0, 0, 0, 0.06)" />
        <rect x="${labelW}" y="7" width="${Math.max(apPct > 0 ? 4 : 0, (barW * apPct) / 100).toFixed(1)}" height="10" rx="5" fill="${sw.color}">
          <title>${escapeHtml(disc.name)} — Aprendendo: ${apPct}%</title>
        </rect>
        <text x="${labelW + barW + 8}" y="15" class="svg-value">${apPct}% Ap.</text>

        <rect x="${labelW}" y="22" width="${barW}" height="10" rx="5" fill="rgba(0, 0, 0, 0.06)" />
        <rect x="${labelW}" y="22" width="${Math.max(prPct > 0 ? 4 : 0, (barW * prPct) / 100).toFixed(1)}" height="10" rx="5" fill="${sw.color}" fill-opacity="0.52">
          <title>${escapeHtml(disc.name)} — Praticando: ${prPct}%</title>
        </rect>
        <text x="${labelW + barW + 8}" y="30" class="svg-value-muted">${prPct}% Pr.</text>
      </g>
    `;
  }).join('');

  const legendHtml =
    phase === 'aprendendo'
      ? `
        <g transform="translate(${labelW}, ${height - 10})">
          <rect x="0" y="-8" width="10" height="8" rx="2.5" fill="#0088FF" />
          <text x="15" y="-1" class="svg-legend-text">Aprendendo (atividades concluídas)</text>
        </g>
      `
      : phase === 'praticando'
        ? `
          <g transform="translate(${labelW}, ${height - 10})">
            <rect x="0" y="-8" width="10" height="8" rx="2.5" fill="#00B3BF" />
            <text x="15" y="-1" class="svg-legend-text">Praticando (questões das listas)</text>
          </g>
        `
        : `
          <g transform="translate(${labelW}, ${height - 10})">
            <rect x="0" y="-8" width="10" height="8" rx="2.5" fill="#0088FF" />
            <text x="15" y="-1" class="svg-legend-text">Aprendendo (atividades)</text>
            <rect x="155" y="-8" width="10" height="8" rx="2.5" fill="#0088FF" fill-opacity="0.48" />
            <text x="170" y="-1" class="svg-legend-text">Praticando (questões)</text>
          </g>
        `;

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Progresso por matéria">
      ${rowsHtml}
      ${legendHtml}
    </svg>
  `;
}

export function renderPriorityBreakdownMarkup(aprendendo, praticando, { phase = 'all' } = {}) {
  const renderCol = (title, stats, unit, barColor) => {
    const rows = [
      { lvl: 3, label: 'Alta (✪✪✪)' },
      { lvl: 2, label: 'Média (✪✪)' },
      { lvl: 1, label: 'Baixa (✪)' },
    ]
      .map(({ lvl, label }) => {
        const { included, done } = stats.byPriority[lvl];
        const pct = included > 0 ? Math.round((done / included) * 100) : 0;
        return `
          <div class="prio-bar-row">
            <div class="prio-bar-head">
              <span>${label}</span>
              <span class="tabular">${done}/${included} ${unit} (${pct}%)</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%;background:${barColor}"></div>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="prio-col-box">
        <h3 class="prio-col-title">${escapeHtml(title)}</h3>
        ${rows}
      </div>
    `;
  };

  if (phase === 'aprendendo') {
    return `<div class="prio-single-col">${renderCol('Aprendendo — Tópicos por prioridade', aprendendo, 'ativ.', 'var(--accent)')}</div>`;
  }
  if (phase === 'praticando') {
    return `<div class="prio-single-col">${renderCol('Praticando — Listas por prioridade', praticando, 'quest.', 'var(--apple-teal)')}</div>`;
  }

  return `
    <div class="prio-two-col">
      ${renderCol('Aprendendo — Tópicos por prioridade', aprendendo, 'ativ.', 'var(--accent)')}
      ${renderCol('Praticando — Listas por prioridade', praticando, 'quest.', 'var(--apple-teal)')}
    </div>
  `;
}

export function renderEvolutionSvg(evolutionData, { phase = 'aprendendo', mode = 'cumulative' } = {}) {
  const width = 640;
  const height = 220;
  const padLeft = 44;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const series = evolutionData[phase][mode];
  const count = evolutionData.labels.length;
  const rawMax = Math.max(10, ...series.total);
  const maxVal = Math.ceil(rawMax / 5) * 5;

  const xAt = (i) => (count <= 1 ? padLeft + plotW / 2 : padLeft + (i / (count - 1)) * plotW);
  const yAt = (val) => padTop + plotH - (val / maxVal) * plotH;

  // Horizontal gridlines
  const ticks = 4;
  let gridHtml = '';
  for (let t = 0; t <= ticks; t += 1) {
    const val = Math.round((maxVal * t) / ticks);
    const y = yAt(val);
    gridHtml += `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="rgba(0, 0, 0, 0.07)" stroke-width="1" />
      <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="svg-axis-text">${val}</text>
    `;
  }

  // X-axis week labels
  const xLabelsHtml = evolutionData.labels
    .map((lbl, i) => `<text x="${xAt(i).toFixed(1)}" y="${height - 8}" text-anchor="middle" class="svg-axis-text">${escapeHtml(lbl)}</text>`)
    .join('');

  // Total area & line
  const totalPts = series.total.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  const areaPath = `M ${xAt(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${totalPts.join(' L ')} L ${xAt(count - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

  // Discipline lines
  const discLinesHtml = ANPEC_DISCIPLINES.map((disc) => {
    const sw = getSwatch(disc.colorKey);
    const vals = series.byDisc[disc.id];
    const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
    const dots = vals
      .map(
        (v, i) => `
          <circle cx="${xAt(i).toFixed(1)}" cy="${yAt(v).toFixed(1)}" r="3" fill="${sw.color}">
            <title>${escapeHtml(disc.name)} (${evolutionData.labels[i]}): ${v}</title>
          </circle>
        `
      )
      .join('');
    return `
      <polyline fill="none" stroke="${sw.color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
      ${dots}
    `;
  }).join('');

  const totalDotsHtml = series.total
    .map(
      (v, i) => `
        <circle cx="${xAt(i).toFixed(1)}" cy="${yAt(v).toFixed(1)}" r="3.6" fill="#1A1A1A" stroke="#FFFFFF" stroke-width="1.4">
          <title>Total (${evolutionData.labels[i]}): ${v}</title>
        </circle>
      `
    )
    .join('');

  const unitLabel = phase === 'aprendendo' ? 'atividades' : 'questões';

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de evolução semanal de ${unitLabel}">
      ${gridHtml}
      ${xLabelsHtml}
      <path d="${areaPath}" fill="rgba(0, 136, 255, 0.05)" />
      <polyline fill="none" stroke="#1A1A1A" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round" stroke-linejoin="round" points="${totalPts.join(' ')}" />
      ${discLinesHtml}
      ${totalDotsHtml}
    </svg>
    <div class="evo-legend">
      <span class="evo-legend-item"><span class="evo-line-sample is-total"></span>Total (${unitLabel})</span>
      ${ANPEC_DISCIPLINES.map((d) => {
        const sw = getSwatch(d.colorKey);
        return `<span class="evo-legend-item"><span class="disc-swatch" style="background:${sw.color}"></span>${escapeHtml(d.name)}</span>`;
      }).join('')}
    </div>
  `;
}

const DIFFICULTY_SLICES_META = [
  { key: 'dificil', label: 'Difíceis', color: '#FF383C' },
  { key: 'media', label: 'Médias', color: '#FF8D28' },
  { key: 'facil', label: 'Fáceis', color: '#34C759' },
];

export function renderDifficultyDonutSvg({
  dificil = 0,
  media = 0,
  facil = 0,
  total = 0,
  centerValue = '0',
  centerSub = 'sem dados',
  centerAccent = false,
  className = 'diff-donut-svg',
  ariaLabel = 'Distribuição de dificuldade',
} = {}) {
  const cx = 64;
  const cy = 64;
  const rOuter = 54;
  const rInner = 34;

  const slices = [
    { ...DIFFICULTY_SLICES_META[0], count: Number(dificil || 0) },
    { ...DIFFICULTY_SLICES_META[1], count: Number(media || 0) },
    { ...DIFFICULTY_SLICES_META[2], count: Number(facil || 0) },
  ];
  const activeSlices = slices.filter((s) => s.count > 0);
  const sum = total > 0 ? total : activeSlices.reduce((acc, s) => acc + s.count, 0);

  let shapesHtml = '';
  if (sum <= 0 || activeSlices.length === 0) {
    shapesHtml = `<circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="rgba(0, 0, 0, 0.06)" stroke-width="${rOuter - rInner}" />`;
  } else if (activeSlices.length === 1) {
    const only = activeSlices[0];
    shapesHtml = `
      <circle cx="${cx}" cy="${cy}" r="${(rOuter + rInner) / 2}" fill="none" stroke="${only.color}" stroke-width="${rOuter - rInner}">
        <title>${only.label}: ${only.count} (100%)</title>
      </circle>
    `;
  } else {
    let angle = 0;
    shapesHtml = activeSlices
      .map((s) => {
        const sweep = (s.count / sum) * 360;
        const start = angle;
        const end = angle + sweep;
        angle = end;
        const pct = Math.round((s.count / sum) * 100);
        const d = describeDonutArc(cx, cy, rOuter, rInner, start, end);
        return `
          <path d="${d}" fill="${s.color}" stroke="#FFFFFF" stroke-width="2">
            <title>${s.label}: ${s.count} (${pct}%)</title>
          </path>
        `;
      })
      .join('');
  }

  return `
    <svg class="${className}" viewBox="0 0 128 128" role="img" aria-label="${escapeHtml(ariaLabel)}">
      ${shapesHtml}
      <text x="${cx}" y="${cy - 1}" text-anchor="middle" class="diff-donut-value ${centerAccent ? 'is-accent-danger' : ''}">${escapeHtml(String(centerValue))}</text>
      <text x="${cx}" y="${cy + 13}" text-anchor="middle" class="diff-donut-sub">${escapeHtml(String(centerSub))}</text>
    </svg>
  `;
}

export function renderQuestionDifficultyChartMarkup(diffMetrics) {
  const cardsHtml = diffMetrics.byDiscipline
    .map((item) => {
      const countsLabel =
        item.total > 0
          ? `${item.dificil} difíceis, ${item.media} médias, ${item.facil} fáceis (${item.total} no total)`
          : 'Sem registros';

      const donutSvg = renderDifficultyDonutSvg({
        dificil: item.dificil,
        media: item.media,
        facil: item.facil,
        total: item.total,
        centerValue: item.total > 0 ? String(item.total) : '0',
        centerSub: item.total === 1 ? 'questão' : item.total > 1 ? 'questões' : 'sem dados',
        className: 'diff-donut-svg',
        ariaLabel: `${item.disc.name}: ${countsLabel}`,
      });

      return `
        <div class="diff-pie-card">
          <div class="diff-pie-head">
            <span class="disc-swatch" style="background:${item.color}"></span>
            <span class="diff-pie-title">${escapeHtml(item.disc.name)}</span>
          </div>
          <div class="diff-pie-visual">
            ${donutSvg}
          </div>
          <div class="diff-pie-stats tabular">
            <div class="diff-pie-stat-row">
              <span class="diff-pie-stat-label"><span class="diff-legend-dot is-dificil"></span>Difíceis</span>
              <span class="diff-pie-stat-val">${item.dificil} <strong>(${item.dificilPct}%)</strong></span>
            </div>
            <div class="diff-pie-stat-row">
              <span class="diff-pie-stat-label"><span class="diff-legend-dot is-media"></span>Médias</span>
              <span class="diff-pie-stat-val">${item.media} <strong>(${item.mediaPct}%)</strong></span>
            </div>
            <div class="diff-pie-stat-row">
              <span class="diff-pie-stat-label"><span class="diff-legend-dot is-facil"></span>Fáceis</span>
              <span class="diff-pie-stat-val">${item.facil} <strong>(${item.facilPct}%)</strong></span>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="diff-pies-grid">${cardsHtml}</div>
    <div class="diff-chart-legend">
      <span class="diff-legend-item"><span class="diff-legend-dot is-dificil"></span>Difícil</span>
      <span class="diff-legend-item"><span class="diff-legend-dot is-media"></span>Média</span>
      <span class="diff-legend-item"><span class="diff-legend-dot is-facil"></span>Fácil</span>
    </div>
  `;
}
