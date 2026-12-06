import {
  renderDisciplineProgressSvg,
  renderEvolutionSvg,
  renderPriorityBreakdownMarkup,
  renderQuestionDifficultyChartMarkup,
  renderTimePieChartMarkup,
} from './charts.js';
import { ANPEC_DISCIPLINES, escapeHtml, formatMinutes, getSwatch } from './state.js';

function sanitizeFileSlug(name) {
  const clean = (name || 'estudante')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'estudante';
}

function drawRoundedRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawProgressBar(ctx, x, y, w, h, pct, fill) {
  drawRoundedRect(ctx, x, y, w, h, h / 2, '#EEF1F5');
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped > 0) {
    drawRoundedRect(ctx, x, y, Math.max(h, (w * clamped) / 100), h, h / 2, fill);
  }
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function exportReportPng(payload) {
  const {
    studentName,
    generatedAtLabel,
    weekLabel,
    strategyLabel,
    metrics,
    evolution,
    timeData,
    timeScopeLabel,
    timeSourceLabel,
    evoPhase,
    evoMode,
    weekSummary,
    fsrsQueue,
    questionDifficulty,
    flaggedQuestionsCount = 0,
    sections,
  } = payload;

  const W = 960;
  const PAD = 32;
  const INNER_W = W - PAD * 2;
  const GAP = 18;

  // Compute total height dynamically from selected sections
  let H = 128; // Header + bottom padding
  if (sections.overview) H += 186 + GAP;
  if (sections.timePie || sections.disciplineProgress) H += 276 + GAP;
  if (sections.priorities) H += 188 + GAP;
  if (sections.evolution) H += 286 + GAP;
  if (sections.fsrsReviews && fsrsQueue) {
    const fsrsRows = Math.min(5, (fsrsQueue.dueNow?.length || 0) + (fsrsQueue.upcoming7?.length || 0));
    H += 136 + (fsrsRows > 0 ? 36 + fsrsRows * 24 : 32) + GAP;
  }
  if (sections.questionDifficulty && questionDifficulty) {
    const hardShown = Math.min(4, questionDifficulty.hardestModules?.length || 0);
    H += 156 + (hardShown > 0 ? 36 + hardShown * 24 : 28) + GAP;
  }
  if (sections.weeklyAndReview) {
    const revShown = Math.min(6, metrics.reviewItems.length);
    H += 132 + (revShown > 0 ? 44 + revShown * 24 : 36) + GAP;
  }

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Background
  ctx.fillStyle = '#F7F8FA';
  ctx.fillRect(0, 0, W, H);

  const logoImg = await loadImage('/assets/logo-anpec.png');

  // Header
  drawRoundedRect(ctx, PAD, 24, INNER_W, 74, 12, '#FFFFFF', '#E3E7EF');
  ctx.fillStyle = '#1D4ED8';
  drawRoundedRect(ctx, PAD + 18, 43, 10, 36, 4, '#1D4ED8');

  ctx.fillStyle = '#161B26';
  ctx.font = '700 20px "Plus Jakarta Sans", -apple-system, sans-serif';
  const headerTitle = studentName ? `Cronograma ANPEC — ${studentName}` : 'Cronograma ANPEC — Relatório de Acompanhamento';
  ctx.fillText(headerTitle, PAD + 38, 56);

  ctx.fillStyle = '#525E75';
  ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(`${strategyLabel}  |  Semana: ${weekLabel}  |  Gerado em ${generatedAtLabel}`, PAD + 38, 78);

  if (logoImg && logoImg.naturalWidth > 0) {
    const logoH = 24;
    const logoW = (logoImg.naturalWidth / logoImg.naturalHeight) * logoH;
    ctx.drawImage(logoImg, PAD + INNER_W - logoW - 20, 49, logoW, logoH);
  }

  let y = 114;

  // 1. Overview
  if (sections.overview) {
    const cardW = (INNER_W - GAP) / 2;
    const drawPhaseCard = (cx, title, stats, forecast, color, unit) => {
      drawRoundedRect(ctx, cx, y, cardW, 186, 12, '#FFFFFF', '#E3E7EF');
      ctx.fillStyle = '#161B26';
      ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(title, cx + 18, y + 30);

      ctx.fillStyle = '#525E75';
      ctx.font = '600 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(`Meta: ${forecast}`, cx + cardW - 135, y + 30);

      const pct = stats.includedCount > 0 ? Math.round((stats.doneCount / stats.includedCount) * 100) : 0;
      const cols = [
        ['Incluídas', String(stats.includedCount)],
        ['Concluídas', String(stats.doneCount)],
        ['Pendentes', String(stats.pendingCount)],
        ['Progresso', `${pct}%`],
      ];
      cols.forEach(([lbl, val], idx) => {
        const kx = cx + 18 + idx * 106;
        ctx.fillStyle = '#78849A';
        ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(lbl, kx, y + 60);
        ctx.fillStyle = '#161B26';
        ctx.font = '700 20px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(val, kx, y + 84);
      });

      drawProgressBar(ctx, cx + 18, y + 102, cardW - 36, 10, pct, color);

      [3, 2, 1].forEach((lvl, idx) => {
        const px = cx + 18 + idx * 140;
        const lbl = lvl === 3 ? 'Alta' : lvl === 2 ? 'Média' : 'Baixa';
        const b = stats.byPriority[lvl];
        const bp = b.included > 0 ? Math.round((b.done / b.included) * 100) : 0;
        ctx.fillStyle = '#525E75';
        ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(`${lbl}: ${b.done}/${b.included} (${bp}%)`, px, y + 140);
      });

      ctx.fillStyle = '#78849A';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      const paceText =
        stats.actualWeeklyRate > 0
          ? `Ritmo real: ${stats.actualWeeklyRate} ${unit}/sem → ${stats.actualForecastDate}`
          : `Ritmo real: 0 ${unit}/sem (${stats.actualForecastDate || 'Sem ritmo recente'})`;
      ctx.fillText(paceText, cx + 18, y + 166);
    };

    drawPhaseCard(PAD, 'Aprendendo (Atividades)', metrics.aprendendo, metrics.aprendendo.forecastDate, '#1D4ED8', 'ativ.');
    drawPhaseCard(PAD + cardW + GAP, 'Praticando (Questões)', metrics.praticando, metrics.praticando.forecastDate, '#0F766E', 'quest.');
    y += 186 + GAP;
  }

  // 2 & 3. Time Pie + Discipline Progress
  if (sections.timePie || sections.disciplineProgress) {
    const both = sections.timePie && sections.disciplineProgress;
    const cardW = both ? (INNER_W - GAP) / 2 : INNER_W;
    let curX = PAD;

    if (sections.timePie) {
      drawRoundedRect(ctx, curX, y, cardW, 276, 12, '#FFFFFF', '#E3E7EF');
      ctx.fillStyle = '#161B26';
      ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Divisão do tempo de estudo', curX + 18, y + 30);

      ctx.fillStyle = '#525E75';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(`${timeScopeLabel} · ${timeSourceLabel}`, curX + 18, y + 48);

      const dcx = curX + 105;
      const dcy = y + 158;
      const rOut = 72;
      const rIn = 44;
      const active = timeData.slices.filter((s) => s.minutes > 0);

      if (timeData.totalMinutes <= 0 || active.length === 0) {
        ctx.beginPath();
        ctx.arc(dcx, dcy, (rOut + rIn) / 2, 0, Math.PI * 2);
        ctx.strokeStyle = '#EEF1F5';
        ctx.lineWidth = rOut - rIn;
        ctx.stroke();
      } else {
        let startRad = -Math.PI / 2;
        for (const s of active) {
          const sweep = (s.minutes / timeData.totalMinutes) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(dcx, dcy, (rOut + rIn) / 2, startRad, startRad + sweep);
          ctx.strokeStyle = s.color;
          ctx.lineWidth = rOut - rIn;
          ctx.stroke();
          startRad += sweep;
        }
      }

      ctx.fillStyle = '#161B26';
      ctx.textAlign = 'center';
      ctx.font = '700 16px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(timeData.totalMinutes > 0 ? formatMinutes(timeData.totalMinutes) : '0m', dcx, dcy + 4);
      ctx.fillStyle = '#78849A';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('total', dcx, dcy + 20);
      ctx.textAlign = 'left';

      const legX = curX + 204;
      timeData.slices.forEach((s, idx) => {
        const ly = y + 96 + idx * 38;
        drawRoundedRect(ctx, legX, ly - 10, 10, 10, 3, s.color);
        ctx.fillStyle = '#161B26';
        ctx.font = '600 12px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(s.disc.name, legX + 18, ly);
        ctx.fillStyle = '#525E75';
        ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(`${formatMinutes(s.minutes)} (${s.pct}%)`, legX + 18, ly + 16);
      });

      curX += cardW + GAP;
    }

    if (sections.disciplineProgress) {
      drawRoundedRect(ctx, curX, y, cardW, 276, 12, '#FFFFFF', '#E3E7EF');
      ctx.fillStyle = '#161B26';
      ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Progresso por matéria', curX + 18, y + 30);

      ANPEC_DISCIPLINES.forEach((disc, idx) => {
        const rowY = y + 66 + idx * 48;
        const entry = metrics.byDiscipline.get(disc.id);
        const sw = getSwatch(disc.colorKey);
        const apPct = entry.aprendendo.includedCount > 0 ? Math.round((entry.aprendendo.doneCount / entry.aprendendo.includedCount) * 100) : 0;
        const prPct = entry.praticando.includedCount > 0 ? Math.round((entry.praticando.doneCount / entry.praticando.includedCount) * 100) : 0;

        drawRoundedRect(ctx, curX + 18, rowY, 6, 26, 2, sw.color);
        ctx.fillStyle = '#161B26';
        ctx.font = '600 12px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(disc.name, curX + 32, rowY + 17);

        const bx = curX + 150;
        const bw = cardW - 235;
        drawProgressBar(ctx, bx, rowY + 2, bw, 9, apPct, sw.color);
        ctx.fillStyle = '#525E75';
        ctx.font = '600 11px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(`${apPct}% Ap.`, bx + bw + 8, rowY + 10);

        ctx.globalAlpha = 0.55;
        drawProgressBar(ctx, bx, rowY + 16, bw, 9, prPct, sw.color);
        ctx.globalAlpha = 1;
        ctx.fillText(`${prPct}% Pr.`, bx + bw + 8, rowY + 24);
      });
    }

    y += 276 + GAP;
  }

  // 4. Priorities
  if (sections.priorities) {
    drawRoundedRect(ctx, PAD, y, INNER_W, 188, 12, '#FFFFFF', '#E3E7EF');
    ctx.fillStyle = '#161B26';
    ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText('Visão por prioridades', PAD + 18, y + 30);

    const colW = (INNER_W - 54) / 2;
    const drawPrioCol = (cx, heading, stats, unit, color) => {
      ctx.fillStyle = '#525E75';
      ctx.font = '700 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(heading, cx, y + 58);

      [3, 2, 1].forEach((lvl, idx) => {
        const ry = y + 80 + idx * 34;
        const lbl = lvl === 3 ? 'Alta (✪✪✪)' : lvl === 2 ? 'Média (✪✪)' : 'Baixa (✪)';
        const { included, done } = stats.byPriority[lvl];
        const pct = included > 0 ? Math.round((done / included) * 100) : 0;

        ctx.fillStyle = '#161B26';
        ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(lbl, cx, ry);
        ctx.fillStyle = '#525E75';
        ctx.fillText(`${done}/${included} ${unit} (${pct}%)`, cx + colW - 140, ry);
        drawProgressBar(ctx, cx, ry + 7, colW, 8, pct, color);
      });
    };

    drawPrioCol(PAD + 18, 'Aprendendo', metrics.aprendendo, 'ativ.', '#1D4ED8');
    drawPrioCol(PAD + 36 + colW, 'Praticando', metrics.praticando, 'quest.', '#0F766E');
    y += 188 + GAP;
  }

  // 5. Evolution
  if (sections.evolution) {
    drawRoundedRect(ctx, PAD, y, INNER_W, 286, 12, '#FFFFFF', '#E3E7EF');
    ctx.fillStyle = '#161B26';
    ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
    const evoTitle = `Evolução semanal — ${evoPhase === 'aprendendo' ? 'Atividades' : 'Questões'} (${evoMode === 'cumulative' ? 'Acumulado' : 'Por semana'})`;
    ctx.fillText(evoTitle, PAD + 18, y + 30);

    const series = evolution[evoPhase][evoMode];
    const count = evolution.labels.length;
    const rawMax = Math.max(10, ...series.total);
    const maxVal = Math.ceil(rawMax / 5) * 5;
    const gx = PAD + 56;
    const gy = y + 56;
    const gw = INNER_W - 84;
    const gh = 170;

    for (let t = 0; t <= 4; t += 1) {
      const val = Math.round((maxVal * t) / 4);
      const ly = gy + gh - (val / maxVal) * gh;
      ctx.strokeStyle = '#E3E7EF';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, ly);
      ctx.lineTo(gx + gw, ly);
      ctx.stroke();

      ctx.fillStyle = '#78849A';
      ctx.font = '500 10px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(val), gx - 8, ly + 4);
    }
    ctx.textAlign = 'left';

    const xAt = (i) => (count <= 1 ? gx + gw / 2 : gx + (i / (count - 1)) * gw);
    const yAt = (v) => gy + gh - (v / maxVal) * gh;

    ctx.textAlign = 'center';
    evolution.labels.forEach((lbl, i) => {
      ctx.fillStyle = '#78849A';
      ctx.fillText(lbl, xAt(i), gy + gh + 18);
    });
    ctx.textAlign = 'left';

    // Total dashed curve
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#161B26';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    series.total.forEach((v, i) => {
      if (i === 0) ctx.moveTo(xAt(i), yAt(v));
      else ctx.lineTo(xAt(i), yAt(v));
    });
    ctx.stroke();
    ctx.restore();

    ANPEC_DISCIPLINES.forEach((d) => {
      const sw = getSwatch(d.colorKey);
      const vals = series.byDisc[d.id];
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      vals.forEach((v, i) => {
        if (i === 0) ctx.moveTo(xAt(i), yAt(v));
        else ctx.lineTo(xAt(i), yAt(v));
      });
      ctx.stroke();
    });

    // Legend
    let lx = PAD + 18;
    const ly = y + 266;
    ctx.fillStyle = '#161B26';
    ctx.font = '600 11px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText('--- Total', lx, ly);
    lx += 78;
    ANPEC_DISCIPLINES.forEach((d) => {
      const sw = getSwatch(d.colorKey);
      drawRoundedRect(ctx, lx, ly - 9, 9, 9, 2, sw.color);
      ctx.fillStyle = '#525E75';
      ctx.fillText(d.name, lx + 14, ly);
      lx += 126;
    });

    y += 286 + GAP;
  }

  // 5.5. FSRS Spaced Repetition Summary
  if (sections.fsrsReviews && fsrsQueue) {
    const fsrsList = [...(fsrsQueue.dueNow || []), ...(fsrsQueue.upcoming7 || [])].slice(0, 5);
    const cardH = 136 + (fsrsList.length > 0 ? 36 + fsrsList.length * 24 : 32);
    drawRoundedRect(ctx, PAD, y, INNER_W, cardH, 12, '#FFFFFF', '#E3E7EF');

    ctx.fillStyle = '#161B26';
    ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
    const fsrsTitle = fsrsQueue.pauseAprendendo
      ? 'Revisões espaçadas (FSRS — Aprendendo pausado)'
      : 'Revisões espaçadas (FSRS)';
    ctx.fillText(fsrsTitle, PAD + 18, y + 30);

    const fsrsCols = [
      ['Atrasadas / Hoje', String(fsrsQueue.dueCount || 0)],
      ['Próximos 7 dias', String(fsrsQueue.upcoming7?.length || 0)],
      ['No ciclo FSRS', String(fsrsQueue.totalScheduled || 0)],
      ['Retenção média', fsrsQueue.totalScheduled > 0 ? `${fsrsQueue.avgRetentionPct}%` : '—'],
      ['Questões ★', String(flaggedQuestionsCount)],
    ];
    fsrsCols.forEach(([lbl, val], idx) => {
      const kx = PAD + 18 + idx * 172;
      ctx.fillStyle = '#78849A';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(lbl, kx, y + 60);
      ctx.fillStyle = '#161B26';
      ctx.font = '700 18px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(val, kx, y + 84);
    });

    if (fsrsList.length === 0) {
      ctx.fillStyle = '#78849A';
      ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Nenhuma revisão FSRS vencendo hoje ou nos próximos 7 dias.', PAD + 18, y + 124);
    } else {
      ctx.fillStyle = '#525E75';
      ctx.font = '700 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Próximas revisões FSRS:', PAD + 18, y + 118);
      fsrsList.forEach((entry, idx) => {
        const ry = y + 142 + idx * 24;
        drawRoundedRect(ctx, PAD + 18, ry - 9, 8, 8, 2, entry.color || '#6155F5');
        ctx.fillStyle = '#161B26';
        ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
        const refs =
          Array.isArray(entry.reviewQuestions) && entry.reviewQuestions.length > 0
            ? ` · Rever ★: ${Array.from(new Set(entry.reviewQuestions.map((q) => q.questionRef))).slice(0, 3).join(', ')}`
            : '';
        const line = `${entry.disc.shortName} — ${entry.mod.name} (${entry.stageMeta.shortLabel}) · ${entry.dueDate.slice(5).split('-').reverse().join('/')} · Ret. ${entry.retrievabilityPct}%${refs}`;
        ctx.fillText(line.slice(0, 108), PAD + 34, ry);
      });
    }

    y += cardH + GAP;
  }

  // 5.6. Question Difficulty Map
  if (sections.questionDifficulty && questionDifficulty) {
    const hardMods = (questionDifficulty.hardestModules || []).slice(0, 4);
    const cardH = 156 + (hardMods.length > 0 ? 36 + hardMods.length * 24 : 28);
    drawRoundedRect(ctx, PAD, y, INNER_W, cardH, 12, '#FFFFFF', '#E3E7EF');

    ctx.fillStyle = '#161B26';
    ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText('Mapa de dificuldade das questões ANPEC', PAD + 18, y + 30);

    const qCols = [
      ['Total registradas', String(questionDifficulty.total || 0), '#161B26'],
      ['Difíceis', `${questionDifficulty.dificil || 0} (${questionDifficulty.dificilPct || 0}%)`, '#DC2626'],
      ['Médias', `${questionDifficulty.media || 0} (${questionDifficulty.mediaPct || 0}%)`, '#D97706'],
      ['Fáceis', `${questionDifficulty.facil || 0} (${questionDifficulty.facilPct || 0}%)`, '#059669'],
    ];
    qCols.forEach(([lbl, val, col], idx) => {
      const kx = PAD + 18 + idx * 215;
      ctx.fillStyle = '#78849A';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(lbl, kx, y + 60);
      ctx.fillStyle = col;
      ctx.font = '700 18px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(val, kx, y + 84);
    });

    if (questionDifficulty.total > 0) {
      const barW = INNER_W - 36;
      const barY = y + 102;
      const dW = (barW * (questionDifficulty.dificilPct || 0)) / 100;
      const mW = (barW * (questionDifficulty.mediaPct || 0)) / 100;
      const fW = Math.max(0, barW - dW - mW);
      drawRoundedRect(ctx, PAD + 18, barY, barW, 10, 5, '#EEF1F5');
      if (dW > 0) { ctx.fillStyle = '#DC2626'; ctx.fillRect(PAD + 18, barY, dW, 10); }
      if (mW > 0) { ctx.fillStyle = '#F59E0B'; ctx.fillRect(PAD + 18 + dW, barY, mW, 10); }
      if (fW > 0) { ctx.fillStyle = '#10B981'; ctx.fillRect(PAD + 18 + dW + mW, barY, fW, 10); }
    }

    if (hardMods.length === 0) {
      ctx.fillStyle = '#78849A';
      ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Nenhuma questão classificada ainda na aba Questões.', PAD + 18, y + 144);
    } else {
      ctx.fillStyle = '#525E75';
      ctx.font = '700 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Módulos com maior concentração de dificuldade:', PAD + 18, y + 138);
      hardMods.forEach((m, idx) => {
        const ry = y + 162 + idx * 24;
        drawRoundedRect(ctx, PAD + 18, ry - 9, 8, 8, 2, m.color);
        ctx.fillStyle = '#161B26';
        ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
        const line = `${m.disc.shortName} — ${m.mod.name}: ${m.dificil} dif. (${m.dificilPct}%) · ${m.media} méd. · ${m.facil} fác. (total ${m.total})`;
        ctx.fillText(line.slice(0, 108), PAD + 34, ry);
      });
    }

    y += cardH + GAP;
  }

  // 6. Weekly & Review
  if (sections.weeklyAndReview) {
    const revShown = metrics.reviewItems.slice(0, 6);
    const cardH = 132 + (revShown.length > 0 ? 44 + revShown.length * 24 : 36);
    drawRoundedRect(ctx, PAD, y, INNER_W, cardH, 12, '#FFFFFF', '#E3E7EF');

    ctx.fillStyle = '#161B26';
    ctx.font = '700 15px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText('Tempo semanal e fila de revisão', PAD + 18, y + 30);

    const wkCols = [
      ['Estudo planejado', formatMinutes(weekSummary.plannedStudyMins)],
      ['Realizado (cronômetro)', formatMinutes(weekSummary.actualStudyMins)],
      ['Vida pessoal', formatMinutes(weekSummary.plannedPersonalMins)],
      ['Para revisar', `${metrics.reviewItems.length} item(ns)`],
    ];
    wkCols.forEach(([lbl, val], idx) => {
      const kx = PAD + 18 + idx * 215;
      ctx.fillStyle = '#78849A';
      ctx.font = '500 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(lbl, kx, y + 60);
      ctx.fillStyle = '#161B26';
      ctx.font = '700 18px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(val, kx, y + 84);
    });

    if (revShown.length === 0) {
      ctx.fillStyle = '#78849A';
      ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Nenhuma aula ou lista marcada como "Necessário rever".', PAD + 18, y + 124);
    } else {
      ctx.fillStyle = '#525E75';
      ctx.font = '700 12px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText('Itens marcados para revisão:', PAD + 18, y + 120);
      revShown.forEach((r, idx) => {
        const ry = y + 144 + idx * 24;
        const sw = getSwatch(r.disc.colorKey);
        drawRoundedRect(ctx, PAD + 18, ry - 9, 8, 8, 2, sw.color);
        ctx.fillStyle = '#161B26';
        ctx.font = '500 12px "Plus Jakarta Sans", -apple-system, sans-serif';
        const line = `${r.disc.name} — ${r.mod.name} · ${r.item.title}`;
        ctx.fillText(line.slice(0, 105), PAD + 34, ry);
      });
    }
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      const dateTag = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cronograma-anpec-${sanitizeFileSlug(studentName)}-${dateTag}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      resolve(true);
    }, 'image/png');
  });
}

export function buildPrintReportHtml(payload) {
  const {
    studentName,
    generatedAtLabel,
    weekLabel,
    strategyLabel,
    metrics,
    evolution,
    timeData,
    timeScopeLabel,
    timeSourceLabel,
    evoPhase,
    evoMode,
    weekSummary,
    fsrsQueue,
    questionDifficulty,
    flaggedQuestionsCount = 0,
    sections,
  } = payload;

  const apPct = metrics.aprendendo.includedCount > 0 ? Math.round((metrics.aprendendo.doneCount / metrics.aprendendo.includedCount) * 100) : 0;
  const prPct = metrics.praticando.includedCount > 0 ? Math.round((metrics.praticando.doneCount / metrics.praticando.includedCount) * 100) : 0;

  let blocksHtml = '';

  if (sections.overview) {
    const apPace =
      metrics.aprendendo.actualWeeklyRate > 0
        ? `Ritmo real: ${metrics.aprendendo.actualWeeklyRate} ativ./sem → ${escapeHtml(metrics.aprendendo.actualForecastDate)}`
        : `Ritmo real: 0 ativ./sem (${escapeHtml(metrics.aprendendo.actualForecastDate || 'Sem ritmo recente')})`;
    const prPace =
      metrics.praticando.actualWeeklyRate > 0
        ? `Ritmo real: ${metrics.praticando.actualWeeklyRate} quest./sem → ${escapeHtml(metrics.praticando.actualForecastDate)}`
        : `Ritmo real: 0 quest./sem (${escapeHtml(metrics.praticando.actualForecastDate || 'Sem ritmo recente')})`;
    blocksHtml += `
      <div class="print-two-col">
        <section class="print-card">
          <div class="print-card-head">
            <h2>Aprendendo (Atividades)</h2>
            <span class="pill-badge tabular">Meta: ${escapeHtml(metrics.aprendendo.forecastDate)}</span>
          </div>
          <div class="phase-kpi-row tabular">
            <div><div class="kpi-label">Incluídas</div><div class="kpi-value">${metrics.aprendendo.includedCount}</div></div>
            <div><div class="kpi-label">Concluídas</div><div class="kpi-value">${metrics.aprendendo.doneCount}</div></div>
            <div><div class="kpi-label">Pendentes</div><div class="kpi-value">${metrics.aprendendo.pendingCount}</div></div>
            <div><div class="kpi-label">Progresso</div><div class="kpi-value">${apPct}%</div></div>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${apPct}%;background:#1D4ED8"></div></div>
          <p class="tabular-muted" style="margin:8px 0 0;font-size:11px">${apPace}</p>
        </section>

        <section class="print-card">
          <div class="print-card-head">
            <h2>Praticando (Listas)</h2>
            <span class="pill-badge tabular">Meta: ${escapeHtml(metrics.praticando.forecastDate)}</span>
          </div>
          <div class="phase-kpi-row tabular">
            <div><div class="kpi-label">Incluídas</div><div class="kpi-value">${metrics.praticando.includedCount}</div></div>
            <div><div class="kpi-label">Concluídas</div><div class="kpi-value">${metrics.praticando.doneCount}</div></div>
            <div><div class="kpi-label">Pendentes</div><div class="kpi-value">${metrics.praticando.pendingCount}</div></div>
            <div><div class="kpi-label">Progresso</div><div class="kpi-value">${prPct}%</div></div>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${prPct}%;background:#0F766E"></div></div>
          <p class="tabular-muted" style="margin:8px 0 0;font-size:11px">${prPace}</p>
        </section>
      </div>
    `;
  }

  if (sections.timePie || sections.disciplineProgress) {
    blocksHtml += `
      <div class="print-two-col">
        ${
          sections.timePie
            ? `<section class="print-card">
                <div class="print-card-head">
                  <h2>Divisão do tempo de estudo</h2>
                  <span class="tabular-muted">${escapeHtml(timeScopeLabel)} · ${escapeHtml(timeSourceLabel)}</span>
                </div>
                ${renderTimePieChartMarkup(timeData)}
              </section>`
            : ''
        }
        ${
          sections.disciplineProgress
            ? `<section class="print-card">
                <div class="print-card-head"><h2>Progresso por matéria</h2></div>
                ${renderDisciplineProgressSvg(metrics.byDiscipline)}
              </section>`
            : ''
        }
      </div>
    `;
  }

  if (sections.priorities) {
    blocksHtml += `
      <section class="print-card">
        <div class="print-card-head"><h2>Visão por prioridades</h2></div>
        ${renderPriorityBreakdownMarkup(metrics.aprendendo, metrics.praticando)}
      </section>
    `;
  }

  if (sections.evolution) {
    const evoLabel = `${evoPhase === 'aprendendo' ? 'Atividades' : 'Questões'} (${evoMode === 'cumulative' ? 'Acumulado' : 'Por semana'})`;
    blocksHtml += `
      <section class="print-card">
        <div class="print-card-head">
          <h2>Evolução semanal — ${escapeHtml(evoLabel)}</h2>
        </div>
        ${renderEvolutionSvg(evolution, { phase: evoPhase, mode: evoMode })}
      </section>
    `;
  }

  if (sections.fsrsReviews && fsrsQueue) {
    const fsrsRows = [...(fsrsQueue.dueNow || []), ...(fsrsQueue.upcoming7 || [])]
      .slice(0, 8)
      .map((entry) => {
        const refs =
          Array.isArray(entry.reviewQuestions) && entry.reviewQuestions.length > 0
            ? ` <em>(Rever ★: ${escapeHtml(Array.from(new Set(entry.reviewQuestions.map((q) => q.questionRef))).slice(0, 4).join(', '))})</em>`
            : '';
        return `<li><strong>${escapeHtml(entry.disc.name)}</strong> — ${escapeHtml(entry.mod.name)} (${escapeHtml(entry.stageMeta.shortLabel)}): venc. ${escapeHtml(entry.dueDate.slice(5).split('-').reverse().join('/'))} · retenção ${entry.retrievabilityPct}%${refs}</li>`;
      })
      .join('');
    blocksHtml += `
      <section class="print-card">
        <div class="print-card-head">
          <h2>Revisões espaçadas (FSRS)${fsrsQueue.pauseAprendendo ? ' — Aprendendo pausado' : ''}</h2>
          <span class="tabular-muted">Questões marcadas ★: ${flaggedQuestionsCount}</span>
        </div>
        <div class="phase-kpi-row tabular">
          <div><div class="kpi-label">Atrasadas / Hoje</div><div class="kpi-value">${fsrsQueue.dueCount || 0}</div></div>
          <div><div class="kpi-label">Próximos 7 dias</div><div class="kpi-value">${fsrsQueue.upcoming7?.length || 0}</div></div>
          <div><div class="kpi-label">No ciclo FSRS</div><div class="kpi-value">${fsrsQueue.totalScheduled || 0}</div></div>
          <div><div class="kpi-label">Retenção média</div><div class="kpi-value">${fsrsQueue.totalScheduled > 0 ? `${fsrsQueue.avgRetentionPct}%` : '—'}</div></div>
        </div>
        ${
          fsrsRows
            ? `<ul class="print-review-list">${fsrsRows}</ul>`
            : '<p class="tabular-muted">Nenhuma revisão FSRS vencendo hoje ou nos próximos 7 dias.</p>'
        }
      </section>
    `;
  }

  if (sections.questionDifficulty && questionDifficulty) {
    const hardRows = (questionDifficulty.hardestModules || [])
      .slice(0, 6)
      .map(
        (m) =>
          `<li><strong>${escapeHtml(m.disc.name)}</strong> — ${escapeHtml(m.mod.name)}: ${m.dificil} difíceis (${m.dificilPct}%), ${m.media} médias, ${m.facil} fáceis (total ${m.total})</li>`,
      )
      .join('');
    blocksHtml += `
      <section class="print-card">
        <div class="print-card-head">
          <h2>Mapa de dificuldade nas questões ANPEC</h2>
          <span class="tabular-muted">Total: ${questionDifficulty.total || 0} · Difíceis: ${questionDifficulty.dificilPct || 0}% · Médias: ${questionDifficulty.mediaPct || 0}% · Fáceis: ${questionDifficulty.facilPct || 0}%</span>
        </div>
        ${renderQuestionDifficultyChartMarkup(questionDifficulty)}
        ${
          hardRows
            ? `<ul class="print-review-list">${hardRows}</ul>`
            : '<p class="tabular-muted">Nenhuma questão classificada na aba Questões.</p>'
        }
      </section>
    `;
  }

  if (sections.weeklyAndReview) {
    const revList = metrics.reviewItems
      .map(
        (r) =>
          `<li><strong>${escapeHtml(r.disc.name)}</strong> — ${escapeHtml(r.mod.name)}: ${escapeHtml(r.item.title)}${
            r.progress.note ? ` <em>(${escapeHtml(r.progress.note)})</em>` : ''
          }</li>`
      )
      .join('');

    blocksHtml += `
      <section class="print-card">
        <div class="print-card-head"><h2>Tempo semanal e fila de revisão</h2></div>
        <div class="phase-kpi-row tabular">
          <div><div class="kpi-label">Estudo planejado</div><div class="kpi-value">${formatMinutes(weekSummary.plannedStudyMins)}</div></div>
          <div><div class="kpi-label">Realizado (cronômetro)</div><div class="kpi-value">${formatMinutes(weekSummary.actualStudyMins)}</div></div>
          <div><div class="kpi-label">Vida pessoal</div><div class="kpi-value">${formatMinutes(weekSummary.plannedPersonalMins)}</div></div>
          <div><div class="kpi-label">Para revisar</div><div class="kpi-value">${metrics.reviewItems.length}</div></div>
        </div>
        ${
          metrics.reviewItems.length > 0
            ? `<ul class="print-review-list">${revList}</ul>`
            : '<p class="tabular-muted">Nenhuma aula ou lista marcada como "Necessário rever".</p>'
        }
      </section>
    `;
  }

  const titleText = studentName ? `Cronograma ANPEC — ${studentName}` : 'Cronograma ANPEC — Relatório de Acompanhamento';

  return `
    <div class="print-report-sheet">
      <header class="print-report-header">
        <div>
          <h1>${escapeHtml(titleText)}</h1>
          <p>${escapeHtml(strategyLabel)} | Semana: ${escapeHtml(weekLabel)} | Gerado em ${escapeHtml(generatedAtLabel)}</p>
        </div>
        <img src="/assets/logo-anpec.png" alt="ANPEC" class="print-brand-logo" />
      </header>
      ${blocksHtml}
    </div>
  `;
}

export function exportReportPdf(payload) {
  const root = document.getElementById('print-report-root');
  if (!root) return;
  root.innerHTML = buildPrintReportHtml(payload);

  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    root.innerHTML = '';
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
