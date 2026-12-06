import {
  REVIEW_STAGE_LIST,
  REVIEW_STAGE_META,
  computeFsrsQueue,
  escapeHtml,
  formatMinutes,
  getBlockPlannedMinutes,
  getDisciplineById,
  getItemProgress,
  getItemRef,
  getModuleById,
  getModuleReviewCard,
  getModuleReviewQuestions,
  getSwatch,
  getWeekDays,
  getWeekReviewConflicts,
  layoutDayBlocks,
  slotToTime,
  toISODate,
} from './state.js';

const SLOT_HEIGHT = 26; // 15 min = 26px, 1 hour = 104px

let activePreviewCleanup = null;
let activePreviewBlockId = null;

function closeBlockPreview() {
  if (activePreviewCleanup) {
    activePreviewCleanup();
    activePreviewCleanup = null;
  }
  activePreviewBlockId = null;
  const existing = document.getElementById('block-preview-popover');
  if (existing) existing.remove();
  document.querySelectorAll('.time-block.is-preview-open').forEach((el) => {
    el.classList.remove('is-preview-open');
  });
}

function buildPreviewPopoverHtml(block, state) {
  const isPersonal = block.kind === 'personal';
  const timeLabel = `${slotToTime(block.startSlot)}–${slotToTime(block.endSlot)} (${formatMinutes(getBlockPlannedMinutes(block))})`;
  const titleText = getBlockPrimaryTitle(block);

  let bodyHtml = '';
  if (isPersonal) {
    bodyHtml = `
      <div class="preview-personal-meta">
        <span class="pill-badge">${escapeHtml(block.category || 'Agenda pessoal')}</span>
      </div>
    `;
  } else {
    const entries = Array.isArray(block.entries) ? block.entries : [];
    if (entries.length === 0) {
      bodyHtml = '<p class="preview-empty">Nenhum módulo vinculado a este horário.</p>';
    } else {
      bodyHtml = entries
        .map((entry) => {
          const disc = getDisciplineById(entry.disciplineId);
          const mod = getModuleById(entry.disciplineId, entry.moduleId);
          const sw = getSwatch(disc?.colorKey || 'cobalt');
          const modTitle = mod ? `${disc?.name || ''} — ${mod.name}` : disc?.name || 'Disciplina';
          const itemIds = Array.isArray(entry.itemIds) ? entry.itemIds : [];

          const activeStagesHtml = block.isReviewBlock
            ? (() => {
                const tags = [];
                for (const stg of REVIEW_STAGE_LIST) {
                  const card = getModuleReviewCard(state, entry.moduleId, stg);
                  if (!card?.dueDate) continue;
                  tags.push(
                    `<span class="preview-review-stage-pill">${escapeHtml(REVIEW_STAGE_META[stg]?.shortLabel || stg)} · ${escapeHtml(card.dueDate.slice(5).split('-').reverse().join('/'))}</span>`,
                  );
                }
                return tags.length > 0
                  ? `<div class="preview-review-stages">${tags.join('')}</div>`
                  : '<div class="preview-empty-module">Revisão FSRS do módulo</div>';
              })()
            : '';

          const lessonsHtml =
            itemIds.length === 0
              ? block.isReviewBlock
                ? activeStagesHtml
                : '<div class="preview-empty-module">Módulo inteiro (sem aulas específicas selecionadas)</div>'
              : `<ul class="preview-lesson-list">
                  ${itemIds
                    .map((id) => {
                      const ref = getItemRef(id);
                      if (!ref) return '';
                      const prog = getItemProgress(state, ref.item);
                      return `
                        <li class="preview-lesson-row">
                          <button
                            type="button"
                            class="preview-status ${prog.isDone ? 'is-done' : ''}"
                            data-preview-action="complete"
                            data-item-id="${escapeHtml(ref.item.id)}"
                            title="${prog.isDone ? 'Desmarcar conclusão' : 'Concluir tudo'}"
                            aria-label="${prog.isDone ? 'Desmarcar conclusão de ' : 'Concluir '}${escapeHtml(ref.item.title)}"
                          >${prog.isDone ? '✓' : ''}</button>
                          <span class="preview-lesson-title ${prog.isDone ? 'is-done-text' : ''}" title="${escapeHtml(ref.item.title)}">${escapeHtml(ref.item.title)}</span>
                          <span class="preview-lesson-meta tabular">
                            ${prog.needsReview ? '<span class="preview-review-chip">Rever</span>' : ''}
                            <span class="preview-stepper" role="group" aria-label="Atividades concluídas">
                              <button
                                type="button"
                                class="preview-step-btn"
                                data-preview-action="dec"
                                data-item-id="${escapeHtml(ref.item.id)}"
                                ${prog.doneCount <= 0 ? 'disabled' : ''}
                                aria-label="Diminuir"
                              >-</button>
                              <span class="preview-step-count">${prog.doneCount}/${ref.item.totalCount}</span>
                              <button
                                type="button"
                                class="preview-step-btn"
                                data-preview-action="inc"
                                data-item-id="${escapeHtml(ref.item.id)}"
                                ${prog.doneCount >= ref.item.totalCount ? 'disabled' : ''}
                                aria-label="Aumentar"
                              >+</button>
                            </span>
                          </span>
                        </li>
                      `;
                    })
                    .join('')}
                </ul>`;

          const flaggedForMod = block.isReviewBlock
            ? getModuleReviewQuestions(state, entry.disciplineId, entry.moduleId)
            : [];
          const flaggedPopoverHtml =
            flaggedForMod.length > 0
              ? `<div class="preview-flagged-questions"><strong>Revisitar questões:</strong> ${escapeHtml(
                  Array.from(new Set(flaggedForMod.map((q) => q.questionRef)))
                    .slice(0, 8)
                    .join(', '),
                )}</div>`
              : '';

          return `
            <div class="preview-module-group">
              <div class="preview-module-head">
                <span class="disc-swatch" style="background: ${sw.color}"></span>
                <span class="preview-module-name">${escapeHtml(modTitle)}</span>
              </div>
              ${flaggedPopoverHtml}
              ${lessonsHtml}
            </div>
          `;
        })
        .join('');
    }
  }

  const notesHtml =
    block.notes && block.notes.trim()
      ? `<div class="preview-notes">${escapeHtml(block.notes.trim())}</div>`
      : '';

  return `
    <div class="preview-header">
      <div class="preview-header-text">
        <div class="preview-time tabular">${escapeHtml(timeLabel)}</div>
        <div class="preview-title">${escapeHtml(titleText)}</div>
      </div>
      <button type="button" class="icon-btn preview-close-btn" aria-label="Fechar resumo">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
    <div class="preview-body">
      ${bodyHtml}
      ${notesHtml}
    </div>
    <div class="preview-footer">
      <button type="button" class="ghost-btn preview-edit-btn">Editar bloco</button>
      ${block.isReviewBlock ? '<button type="button" class="ghost-btn preview-reviews-btn">Avaliar em Revisões</button>' : ''}
      <button type="button" class="primary-btn preview-timer-btn">Cronômetro</button>
    </div>
  `;
}

function toggleBlockPreview(block, btnEl, state, gridContainer, callbacks) {
  if (activePreviewBlockId === block.id) {
    closeBlockPreview();
    return;
  }

  closeBlockPreview();
  activePreviewBlockId = block.id;

  const blockEl = btnEl.closest('.time-block');
  if (blockEl) blockEl.classList.add('is-preview-open');

  const popover = document.createElement('div');
  popover.id = 'block-preview-popover';
  popover.className = 'block-preview-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', `Detalhes de ${getBlockPrimaryTitle(block)}`);
  popover.innerHTML = buildPreviewPopoverHtml(block, state);
  document.body.appendChild(popover);

  // Position beside the block without clipping off-screen
  const anchorRect = (blockEl || btnEl).getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const margin = 12;
  const gap = 10;

  let left = anchorRect.right + gap;
  if (left + popRect.width > window.innerWidth - margin) {
    left = anchorRect.left - popRect.width - gap;
  }
  if (left < margin) {
    left = Math.max(margin, window.innerWidth - popRect.width - margin);
  }

  let top = anchorRect.top;
  if (top + popRect.height > window.innerHeight - margin) {
    top = window.innerHeight - popRect.height - margin;
  }
  top = Math.max(margin, top);

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;

  popover.addEventListener('click', (ev) => {
    if (ev.target.closest('.preview-close-btn')) {
      closeBlockPreview();
      return;
    }

    if (ev.target.closest('.preview-edit-btn')) {
      const id = block.id;
      closeBlockPreview();
      callbacks.onEditBlock(id);
      return;
    }

    if (ev.target.closest('.preview-reviews-btn')) {
      const targetDate = block.date;
      closeBlockPreview();
      if (callbacks.onOpenReviews) {
        callbacks.onOpenReviews(targetDate);
      }
      return;
    }

    if (ev.target.closest('.preview-timer-btn')) {
      const id = block.id;
      closeBlockPreview();
      if (callbacks.onStartTimerForBlock) {
        callbacks.onStartTimerForBlock(id);
      }
      return;
    }

    const actionBtn = ev.target.closest('[data-preview-action]');
    if (actionBtn && callbacks.onItemAction) {
      const { previewAction, itemId } = actionBtn.dataset;
      callbacks.onItemAction(itemId, previewAction);

      const prevScroll = popover.querySelector('.preview-body')?.scrollTop || 0;
      popover.innerHTML = buildPreviewPopoverHtml(block, state);
      const bodyEl = popover.querySelector('.preview-body');
      if (bodyEl) bodyEl.scrollTop = prevScroll;

      const pillEl = blockEl?.querySelector('.block-progress-pill');
      const progress = getBlockProgress(state, block);
      if (pillEl && progress) {
        const reviewDot = progress.hasReview
          ? '<span class="block-review-dot" title="Contém aula marcada para revisão"></span>'
          : '';
        pillEl.innerHTML = `${reviewDot}${progress.done}/${progress.total}`;
      }
    }
  });

  const onOutsidePointerDown = (ev) => {
    if (ev.target.closest('#block-preview-popover')) return;
    if (ev.target.closest('.block-preview-btn')) return;
    closeBlockPreview();
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closeBlockPreview();
    }
  };

  const onGridScroll = () => {
    closeBlockPreview();
  };

  document.addEventListener('pointerdown', onOutsidePointerDown);
  document.addEventListener('keydown', onKeyDown);
  gridContainer.addEventListener('scroll', onGridScroll);
  window.addEventListener('resize', onGridScroll);

  activePreviewCleanup = () => {
    document.removeEventListener('pointerdown', onOutsidePointerDown);
    document.removeEventListener('keydown', onKeyDown);
    gridContainer.removeEventListener('scroll', onGridScroll);
    window.removeEventListener('resize', onGridScroll);
  };
}

function getBlockProgress(state, block) {
  if (block.kind !== 'study' || !Array.isArray(block.entries)) return null;
  let totalItems = 0;
  let doneItems = 0;
  let hasReview = false;

  for (const entry of block.entries) {
    if (!Array.isArray(entry.itemIds)) continue;
    for (const itemId of entry.itemIds) {
      const ref = getItemRef(itemId);
      if (!ref) continue;
      const prog = getItemProgress(state, ref.item);
      totalItems += 1;
      if (prog.isDone) doneItems += 1;
      if (prog.needsReview) hasReview = true;
    }
  }
  return totalItems > 0 ? { done: doneItems, total: totalItems, hasReview } : null;
}

function getBlockPrimaryTitle(block) {
  if (block.title && block.title.trim()) return block.title.trim();
  if (block.kind === 'personal') return block.category || 'Agenda pessoal';
  if (block.entries && block.entries.length > 0) {
    const first = getDisciplineById(block.entries[0].disciplineId);
    if (first) return first.name;
  }
  return 'Bloco de estudo';
}

function blockMatchesFilter(block, filterDisciplineId) {
  if (!filterDisciplineId) return true;
  if (block.kind !== 'study' || !Array.isArray(block.entries)) return false;
  return block.entries.some((e) => e.disciplineId === filterDisciplineId);
}

export function renderWeeklyGrid(container, ctx) {
  const prevScrollTop = container.scrollTop;
  const prevScrollLeft = container.scrollLeft;
  closeBlockPreview();

  const {
    state,
    weekStart,
    filterDisciplineId,
    onCreateRange,
    onEditBlock,
    onUpdateBlockTiming,
    onStartTimerForBlock,
    onItemAction,
    onOpenReviews,
  } = ctx;
  const rawStart = Math.trunc(Number(state.settings?.startHour ?? 6));
  const rawEnd = Math.trunc(Number(state.settings?.endHour ?? 23));
  const startHour = Number.isFinite(rawStart) ? Math.min(23, Math.max(0, rawStart)) : 6;
  const endHour = Number.isFinite(rawEnd) ? Math.min(24, Math.max(startHour + 1, rawEnd)) : 23;
  const minSlot = startHour * 4;
  const maxSlot = endHour * 4;
  const totalSlots = maxSlot - minSlot;

  const days = getWeekDays(weekStart);
  const todayIso = toISODate(new Date());
  const now = new Date();
  const nowSlotFloat = (now.getHours() * 60 + now.getMinutes()) / 15;

  const fsrsQueue = computeFsrsQueue(state, { stage: 'all', disciplineId: 'all', todayIso });

  // Build Header
  const headerCellsHtml = days
    .map((day) => {
      const dayStudyMins = state.blocks
        .filter((b) => b.date === day.iso && b.kind === 'study')
        .reduce((acc, b) => acc + getBlockPlannedMinutes(b), 0);
      const studyLabel = dayStudyMins > 0 ? `${(dayStudyMins / 60).toFixed(dayStudyMins % 60 === 0 ? 0 : 1)}h` : '';
      const dayReviews = fsrsQueue.byDate.get(day.iso) || [];
      const reviewTooltip =
        dayReviews.length > 0
          ? `Revisões FSRS (${dayReviews.length}): ${dayReviews
              .slice(0, 5)
              .map((r) => {
                const refs = Array.isArray(r.reviewQuestions) && r.reviewQuestions.length > 0
                  ? ` [Rever: ${Array.from(new Set(r.reviewQuestions.map((q) => q.questionRef))).slice(0, 3).join(', ')}]`
                  : '';
                return `${r.disc.shortName} — ${r.mod.name} (${r.stageMeta.shortLabel})${refs}`;
              })
              .join(' | ')}`
          : '';
      const isToday = day.iso === todayIso;
      return `
        <div class="day-header-cell ${isToday ? 'is-today' : ''}">
          <div class="day-header-left">
            <span class="day-weekday">${day.weekday}</span>
            <span class="day-date-num">${day.dayNum} ${day.monthShort}</span>
          </div>
          <div class="day-header-badges">
            ${
              dayReviews.length > 0
                ? `<button type="button" class="day-review-badge tabular" data-open-reviews-date="${day.iso}" title="${escapeHtml(reviewTooltip)}">${dayReviews.length} rev.</button>`
                : ''
            }
            ${studyLabel ? `<span class="day-study-badge">${studyLabel}</span>` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  // Build Time Gutter Labels
  let gutterHtml = '';
  for (let s = minSlot; s < maxSlot; s += 1) {
    const isHour = s % 4 === 0;
    gutterHtml += `<div class="time-slot-label">${isHour ? slotToTime(s) : ''}</div>`;
  }

  // Build Day Columns
  const columnsHtml = days
    .map((day) => {
      const isToday = day.iso === todayIso;
      let slotsHtml = '';
      for (let s = minSlot; s < maxSlot; s += 1) {
        const mod4 = s % 4;
        const cls = mod4 === 0 ? 'is-hour' : mod4 === 2 ? 'is-half' : '';
        slotsHtml += `<div class="slot-cell ${cls}" data-slot="${s}"></div>`;
      }

      const dayBlocks = state.blocks.filter((b) => b.date === day.iso);
      const laidOut = layoutDayBlocks(dayBlocks);

      const blocksHtml = laidOut
        .map(({ block, laneIndex, totalLanes }) => {
          const clampedStart = Math.max(minSlot, block.startSlot);
          const clampedEnd = Math.min(maxSlot, block.endSlot);
          if (clampedEnd <= clampedStart) return '';

          const topPx = (clampedStart - minSlot) * SLOT_HEIGHT + 1;
          const heightPx = Math.max(SLOT_HEIGHT - 2, (clampedEnd - clampedStart) * SLOT_HEIGHT - 2);
          const widthPct = 100 / totalLanes;
          const leftPct = laneIndex * widthPct;

          const isPersonal = block.kind === 'personal';
          const isReviewBlock = Boolean(block.isReviewBlock);
          const isSingleSlot = clampedEnd - clampedStart === 1;
          const isCompact = clampedEnd - clampedStart <= 2; // 30 min or less
          const isDimmed = !isReviewBlock && !blockMatchesFilter(block, filterDisciplineId);

          let styleVars = '';
          let railHtml = '';
          let entriesHtml = '';

          if (!isPersonal) {
            const entries = Array.isArray(block.entries) ? block.entries : [];
            const firstDisc = entries[0] ? getDisciplineById(entries[0].disciplineId) : null;
            const primarySwatch = getSwatch(firstDisc?.colorKey || 'cobalt');
            styleVars = isReviewBlock
              ? '--block-tint: rgba(97, 85, 245, 0.095); --block-border: rgba(97, 85, 245, 0.30);'
              : `--block-tint: ${primarySwatch.tint}; --block-border: ${primarySwatch.border};`;

            const colors = isReviewBlock
              ? ['#6155F5']
              : entries.length
                ? entries.map((e) => getSwatch(getDisciplineById(e.disciplineId)?.colorKey || 'cobalt').color)
                : [primarySwatch.color];
            railHtml = colors
              .map((color) => `<span class="block-rail-segment" style="background: ${color}"></span>`)
              .join('');

            if (!isCompact && entries.length > 0) {
              entriesHtml = `
                <div class="block-entries">
                  ${entries
                    .map((entry) => {
                      const d = getDisciplineById(entry.disciplineId);
                      const m = getModuleById(entry.disciplineId, entry.moduleId);
                      const sw = getSwatch(d?.colorKey || 'cobalt');
                      const label = m ? `${d?.shortName || d?.name || ''} — ${m.name}` : d?.name || 'Disciplina';
                      const flaggedRefs = isReviewBlock
                        ? Array.from(
                            new Set(
                              getModuleReviewQuestions(state, entry.disciplineId, entry.moduleId).map(
                                (q) => q.questionRef,
                              ),
                            ),
                          ).slice(0, 4)
                        : [];
                      return `
                        <div class="block-entry-chip">
                          <span class="block-entry-dot" style="background: ${sw.color}"></span>
                          <span class="block-entry-text">${escapeHtml(label)}</span>
                        </div>
                        ${
                          flaggedRefs.length > 0
                            ? `<div class="block-entry-questions" title="Questões marcadas para revisitar">Rever: ${escapeHtml(flaggedRefs.join(', '))}</div>`
                            : ''
                        }
                      `;
                    })
                    .join('')}
                </div>
              `;
            } else if (!isCompact && isReviewBlock) {
              entriesHtml = '<div class="block-personal-tag">Meio período reservado para revisões FSRS</div>';
            }
          } else {
            entriesHtml = !isCompact && block.category ? `<div class="block-personal-tag">${escapeHtml(block.category)}</div>` : '';
          }

          const progress = getBlockProgress(state, block);
          const reviewBadge = progress?.hasReview ? `<span class="block-review-dot" title="Contém aula marcada para revisão"></span>` : '';
          const progressHtml = progress
            ? `<span class="block-progress-pill">${reviewBadge}${progress.done}/${progress.total}</span>`
            : isReviewBlock
              ? '<span class="block-review-tag">FSRS</span>'
              : '';

          const showPreviewBtn = !isPersonal || Boolean(block.notes && block.notes.trim());
          const previewBtnHtml = showPreviewBtn
            ? `
              <button
                type="button"
                class="block-preview-btn"
                data-preview-block="${escapeHtml(block.id)}"
                aria-label="Ver módulos e aulas deste horário"
                title="Ver módulos e aulas"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <line x1="3" y1="6" x2="3.01" y2="6" />
                  <line x1="3" y1="12" x2="3.01" y2="12" />
                  <line x1="3" y1="18" x2="3.01" y2="18" />
                </svg>
              </button>
            `
            : '';

          return `
            <article
              class="time-block ${isPersonal ? 'is-personal' : ''} ${isReviewBlock ? 'is-review-block' : ''} ${isSingleSlot ? 'is-single-slot' : ''} ${isCompact ? 'is-compact' : ''} ${showPreviewBtn ? 'has-preview-btn' : ''} ${isDimmed ? 'is-dimmed' : ''}"
              data-block-id="${escapeHtml(block.id)}"
              style="top: ${topPx}px; height: ${heightPx}px; left: calc(${leftPct}% + 3px); width: calc(${widthPct}% - 6px); ${styleVars}"
              tabindex="0"
              role="button"
              aria-label="${escapeHtml(getBlockPrimaryTitle(block))}, ${slotToTime(block.startSlot)} às ${slotToTime(block.endSlot)}"
            >
              <div class="resize-handle top" data-resize="top" title="Arraste para ajustar início"></div>
              <div class="block-rail">${railHtml}</div>
              <div class="block-body">
                <div class="block-top-line">
                  <span class="block-time">${slotToTime(block.startSlot)}–${slotToTime(block.endSlot)}</span>
                  ${progressHtml}
                </div>
                <div class="block-title">${escapeHtml(getBlockPrimaryTitle(block))}</div>
                ${entriesHtml}
              </div>
              ${previewBtnHtml}
              <div class="resize-handle bottom" data-resize="bottom" title="Arraste para ajustar término"></div>
            </article>
          `;
        })
        .join('');

      let nowLineHtml = '';
      if (isToday && nowSlotFloat >= minSlot && nowSlotFloat <= maxSlot) {
        const nowTop = (nowSlotFloat - minSlot) * SLOT_HEIGHT;
        nowLineHtml = `<div class="now-line" style="top: ${nowTop}px"></div>`;
      }

      return `
        <div class="day-column ${isToday ? 'is-today' : ''}" data-date="${day.iso}" style="height: ${totalSlots * SLOT_HEIGHT}px">
          ${slotsHtml}
          ${nowLineHtml}
          ${blocksHtml}
        </div>
      `;
    })
    .join('');

  const weekConflicts = getWeekReviewConflicts(state, weekStart);
  const conflictBannerHtml =
    weekConflicts.length > 0
      ? `
        <div class="grid-conflict-banner" role="alert">
          <div class="grid-conflict-text">
            <strong>Conflito com a Revisão FSRS:</strong>
            ${weekConflicts
              .map(
                (c) =>
                  `“${escapeHtml(c.blockTitle)}” (${escapeHtml(c.blockRange)}) colide com a revisão (${escapeHtml(c.reviewRange)}) e a próxima faixa já está ocupada. Ajuste manualmente.`,
              )
              .join(' · ')}
          </div>
          <div class="grid-conflict-actions">
            ${weekConflicts
              .slice(0, 2)
              .map(
                (c) =>
                  `<button type="button" class="ghost-btn grid-conflict-btn" data-edit-conflict-block="${escapeHtml(c.blockId)}">Ajustar “${escapeHtml(c.blockTitle)}”</button>`,
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  container.innerHTML = `
    ${conflictBannerHtml}
    <div class="week-grid-header">
      <div class="gutter-corner">15m</div>
      ${headerCellsHtml}
    </div>
    <div class="week-grid-body">
      <div class="time-gutter">${gutterHtml}</div>
      ${columnsHtml}
    </div>
  `;

  container.scrollTop = prevScrollTop;
  container.scrollLeft = prevScrollLeft;

  container.querySelectorAll('[data-open-reviews-date]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof onOpenReviews === 'function') {
        onOpenReviews(btn.dataset.openReviewsDate);
      }
    });
  });

  container.querySelectorAll('[data-edit-conflict-block]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof onEditBlock === 'function') {
        onEditBlock(btn.dataset.editConflictBlock);
      }
    });
  });

  attachGridInteractions(container, {
    state,
    minSlot,
    maxSlot,
    onCreateRange,
    onEditBlock,
    onUpdateBlockTiming,
    onStartTimerForBlock,
    onItemAction,
    onOpenReviews,
  });
}

function attachGridInteractions(container, opts) {
  const { state, minSlot, maxSlot, onCreateRange, onEditBlock, onUpdateBlockTiming, onStartTimerForBlock, onItemAction, onOpenReviews } = opts;
  const dayColumns = Array.from(container.querySelectorAll('.day-column'));

  function clientYToSlot(columnEl, clientY) {
    const rect = columnEl.getBoundingClientRect();
    const relY = Math.max(0, Math.min(rect.height - 1, clientY - rect.top));
    const offset = Math.floor(relY / SLOT_HEIGHT);
    return Math.max(minSlot, Math.min(maxSlot - 1, minSlot + offset));
  }

  function findColumnByClientX(clientX) {
    for (const col of dayColumns) {
      const rect = col.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right) {
        return col;
      }
    }
    return null;
  }

  for (const col of dayColumns) {
    col.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.time-block')) return;

      e.preventDefault();
      col.setPointerCapture(e.pointerId);

      const date = col.dataset.date;
      const anchorSlot = clientYToSlot(col, e.clientY);
      let currentSlot = anchorSlot;

      const ghost = document.createElement('div');
      ghost.className = 'drag-selection-ghost';
      col.appendChild(ghost);

      function updateGhost() {
        const s = Math.min(anchorSlot, currentSlot);
        const end = Math.max(anchorSlot, currentSlot) + 1;
        ghost.style.top = `${(s - minSlot) * SLOT_HEIGHT + 1}px`;
        ghost.style.height = `${(end - s) * SLOT_HEIGHT - 2}px`;
        ghost.textContent = `${slotToTime(s)} – ${slotToTime(end)}`;
      }
      updateGhost();

      function onMove(ev) {
        currentSlot = clientYToSlot(col, ev.clientY);
        updateGhost();
      }

      function onUp() {
        col.removeEventListener('pointermove', onMove);
        col.removeEventListener('pointerup', onUp);
        col.removeEventListener('pointercancel', onCancel);
        ghost.remove();

        const s = Math.min(anchorSlot, currentSlot);
        const end = Math.min(maxSlot, Math.max(anchorSlot, currentSlot) + 1);
        onCreateRange(date, s, end);
      }

      function onCancel() {
        col.removeEventListener('pointermove', onMove);
        col.removeEventListener('pointerup', onUp);
        col.removeEventListener('pointercancel', onCancel);
        ghost.remove();
      }

      col.addEventListener('pointermove', onMove);
      col.addEventListener('pointerup', onUp);
      col.addEventListener('pointercancel', onCancel);
    });
  }

  const previewBtns = container.querySelectorAll('.block-preview-btn');
  for (const btn of previewBtns) {
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const blockId = btn.dataset.previewBlock;
      const block = state.blocks.find((b) => b.id === blockId);
      if (!block) return;
      toggleBlockPreview(block, btn, state, container, { onEditBlock, onStartTimerForBlock, onItemAction, onOpenReviews });
    });
  }

  const blockEls = container.querySelectorAll('.time-block');
  for (const blockEl of blockEls) {
    blockEl.addEventListener('keydown', (e) => {
      if (e.target.closest('.block-preview-btn')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onEditBlock(blockEl.dataset.blockId);
      }
    });

    blockEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.block-preview-btn')) return;
      e.stopPropagation();
      e.preventDefault();

      const blockId = blockEl.dataset.blockId;
      const block = state.blocks.find((b) => b.id === blockId);
      if (!block) return;

      const resizeEdge = e.target.dataset?.resize || null;
      const startX = e.clientX;
      const startY = e.clientY;
      const origStartSlot = block.startSlot;
      const origEndSlot = block.endSlot;
      const origDate = block.date;
      const durationSlots = origEndSlot - origStartSlot;

      let hasDragged = false;
      let previewDate = origDate;
      let previewStart = origStartSlot;
      let previewEnd = origEndSlot;

      const origCol = blockEl.closest('.day-column');
      let ghost = null;

      blockEl.setPointerCapture(e.pointerId);

      function ensureGhost(targetCol) {
        if (!ghost) {
          ghost = document.createElement('div');
          ghost.className = 'drag-selection-ghost';
          blockEl.classList.add('is-dragging');
        }
        if (targetCol && ghost.parentElement !== targetCol) {
          targetCol.appendChild(ghost);
        }
        ghost.style.top = `${(previewStart - minSlot) * SLOT_HEIGHT + 1}px`;
        ghost.style.height = `${Math.max(SLOT_HEIGHT - 2, (previewEnd - previewStart) * SLOT_HEIGHT - 2)}px`;
        ghost.textContent = `${slotToTime(previewStart)} – ${slotToTime(previewEnd)}`;
      }

      function onMove(ev) {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!hasDragged && Math.hypot(dx, dy) < 5) return;
        hasDragged = true;

        const slotDelta = Math.round(dy / SLOT_HEIGHT);

        if (resizeEdge === 'top') {
          previewStart = Math.max(minSlot, Math.min(origEndSlot - 1, origStartSlot + slotDelta));
          previewEnd = origEndSlot;
          ensureGhost(origCol);
        } else if (resizeEdge === 'bottom') {
          previewStart = origStartSlot;
          previewEnd = Math.min(maxSlot, Math.max(origStartSlot + 1, origEndSlot + slotDelta));
          ensureGhost(origCol);
        } else {
          const targetCol = findColumnByClientX(ev.clientX) || origCol;
          previewDate = targetCol.dataset.date;
          const clampedStart = Math.max(minSlot, Math.min(maxSlot - durationSlots, origStartSlot + slotDelta));
          previewStart = clampedStart;
          previewEnd = clampedStart + durationSlots;
          ensureGhost(targetCol);
        }
      }

      function cleanup() {
        blockEl.removeEventListener('pointermove', onMove);
        blockEl.removeEventListener('pointerup', onUp);
        blockEl.removeEventListener('pointercancel', onCancel);
        blockEl.classList.remove('is-dragging');
        if (ghost) ghost.remove();
      }

      function onUp() {
        cleanup();
        if (!hasDragged) {
          onEditBlock(blockId);
          return;
        }
        if (previewDate !== origDate || previewStart !== origStartSlot || previewEnd !== origEndSlot) {
          onUpdateBlockTiming(blockId, previewDate, previewStart, previewEnd);
        }
      }

      function onCancel() {
        cleanup();
      }

      blockEl.addEventListener('pointermove', onMove);
      blockEl.addEventListener('pointerup', onUp);
      blockEl.addEventListener('pointercancel', onCancel);
    });
  }
}
