/**
 * Apple macOS 27 Pop-Up Button & Liquid Glass Menu
 * Progressively enhances native <select> elements to match the macOS 27 UI Kit
 * while keeping full compatibility with existing form listeners and select.value bindings.
 */

const ENHANCED_ATTR = 'data-macos-popup-enhanced';
const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const nativeSelectedIndexDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');

const CHEVRON_SVG = `
  <svg class="macos-popup-chevron" width="11" height="12" viewBox="0 0 11 12" fill="none" aria-hidden="true">
    <path d="M2.75 4.25L5.5 1.5L8.25 4.25" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M2.75 7.75L5.5 10.5L8.25 7.75" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

const CHECK_SVG = `
  <svg class="macos-menu-check" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M2.25 6.35L4.8 8.9L9.75 3.35" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

let activeMenuState = null;

function closeActiveMenu({ restoreFocus = false } = {}) {
  if (!activeMenuState) return;
  const { menuEl, triggerBtn, cleanup } = activeMenuState;
  activeMenuState = null;
  cleanup();
  menuEl.remove();
  triggerBtn.classList.remove('is-open');
  triggerBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus && triggerBtn.isConnected) {
    triggerBtn.focus();
  }
}

function getSelectedOptionLabel(selectEl) {
  const idx = selectEl.selectedIndex;
  if (idx >= 0 && selectEl.options[idx]) {
    return selectEl.options[idx].textContent || '';
  }
  return selectEl.options[0]?.textContent || '';
}

function positionMenu(menuEl, triggerBtn) {
  const rect = triggerBtn.getBoundingClientRect();
  const margin = 8;
  const gap = 5;
  const minW = Math.max(rect.width, 150);
  const maxW = Math.min(360, window.innerWidth - margin * 2);

  menuEl.style.minWidth = `${Math.round(minW)}px`;
  menuEl.style.maxWidth = `${Math.round(maxW)}px`;

  const menuRect = menuEl.getBoundingClientRect();
  let left = rect.left;
  if (left + menuRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - menuRect.width - margin);
  }
  if (left < margin) left = margin;

  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  let top = rect.bottom + gap;

  if (menuRect.height > spaceBelow && spaceAbove > spaceBelow) {
    top = Math.max(margin, rect.top - menuRect.height - gap);
    menuEl.classList.add('is-above');
  } else {
    menuEl.classList.remove('is-above');
  }

  menuEl.style.left = `${Math.round(left)}px`;
  menuEl.style.top = `${Math.round(top)}px`;
}

function openMenu(selectEl, triggerBtn, syncLabel) {
  if (activeMenuState && activeMenuState.triggerBtn === triggerBtn) {
    closeActiveMenu({ restoreFocus: true });
    return;
  }

  closeActiveMenu();
  if (selectEl.disabled) return;

  const options = Array.from(selectEl.options);
  if (options.length === 0) return;

  const menuEl = document.createElement('div');
  menuEl.className = 'macos-popup-menu';
  menuEl.setAttribute('role', 'listbox');

  let activeIdx = Math.max(0, selectEl.selectedIndex);

  const itemBtns = options.map((opt, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'macos-popup-menu-item';
    btn.setAttribute('role', 'option');
    const isSelected = idx === selectEl.selectedIndex;
    btn.setAttribute('aria-selected', String(isSelected));
    if (isSelected) btn.classList.add('is-selected');
    if (opt.disabled) btn.disabled = true;

    const checkSlot = document.createElement('span');
    checkSlot.className = 'macos-menu-check-slot';
    if (isSelected) checkSlot.innerHTML = CHECK_SVG;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'macos-menu-item-label';
    labelSpan.textContent = opt.textContent || '';

    btn.appendChild(checkSlot);
    btn.appendChild(labelSpan);

    btn.addEventListener('mouseenter', () => {
      setFocusedIndex(idx);
    });

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      commitSelection(idx);
    });

    menuEl.appendChild(btn);
    return btn;
  });

  function setFocusedIndex(nextIdx) {
    const clamped = Math.max(0, Math.min(itemBtns.length - 1, nextIdx));
    activeIdx = clamped;
    itemBtns.forEach((btn, i) => {
      btn.classList.toggle('is-highlighted', i === activeIdx);
    });
    itemBtns[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }

  function commitSelection(idx) {
    const chosen = options[idx];
    if (!chosen || chosen.disabled) return;
    const prevValue = nativeValueDesc.get.call(selectEl);
    nativeSelectedIndexDesc.set.call(selectEl, idx);
    syncLabel();
    closeActiveMenu({ restoreFocus: true });
    if (prevValue !== chosen.value) {
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  document.body.appendChild(menuEl);
  positionMenu(menuEl, triggerBtn);
  setFocusedIndex(activeIdx);

  triggerBtn.classList.add('is-open');
  triggerBtn.setAttribute('aria-expanded', 'true');

  const onPointerDown = (e) => {
    if (menuEl.contains(e.target) || triggerBtn.contains(e.target)) return;
    closeActiveMenu();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeActiveMenu({ restoreFocus: true });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex(activeIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex(activeIdx - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocusedIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setFocusedIndex(itemBtns.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commitSelection(activeIdx);
    } else if (e.key === 'Tab') {
      closeActiveMenu();
    }
  };

  const onViewportChange = (e) => {
    if (e && e.type === 'scroll' && menuEl.contains(e.target)) return;
    closeActiveMenu();
  };

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);

  activeMenuState = {
    menuEl,
    triggerBtn,
    cleanup: () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    },
  };
}

function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.tagName !== 'SELECT') return;
  if (selectEl.getAttribute(ENHANCED_ATTR) === '1') return;
  if (selectEl.multiple) return;

  selectEl.setAttribute(ENHANCED_ATTR, '1');
  selectEl.classList.add('macos-native-select');
  selectEl.setAttribute('aria-hidden', 'true');
  selectEl.tabIndex = -1;

  const isCompact = selectEl.classList.contains('compact-select');
  const isSidebar = Boolean(selectEl.closest('.select-field'));

  const triggerBtn = document.createElement('button');
  triggerBtn.type = 'button';
  triggerBtn.className = [
    'macos-popup-btn',
    isCompact ? 'is-compact' : '',
    isSidebar ? 'is-sidebar' : '',
  ]
    .filter(Boolean)
    .join(' ');
  triggerBtn.setAttribute('role', 'combobox');
  triggerBtn.setAttribute('aria-haspopup', 'listbox');
  triggerBtn.setAttribute('aria-expanded', 'false');
  if (selectEl.id) {
    triggerBtn.setAttribute('data-popup-for', selectEl.id);
  }

  const labelSpan = document.createElement('span');
  labelSpan.className = 'macos-popup-label';
  triggerBtn.appendChild(labelSpan);
  triggerBtn.insertAdjacentHTML('beforeend', CHEVRON_SVG);

  function syncLabel() {
    const text = getSelectedOptionLabel(selectEl);
    labelSpan.textContent = text;
    triggerBtn.title = text;
    triggerBtn.disabled = Boolean(selectEl.disabled);
    triggerBtn.hidden = Boolean(selectEl.hidden);
  }

  // Intercept programmatic select.value / select.selectedIndex updates
  if (nativeValueDesc) {
    Object.defineProperty(selectEl, 'value', {
      configurable: true,
      get() {
        return nativeValueDesc.get.call(this);
      },
      set(val) {
        nativeValueDesc.set.call(this, val);
        syncLabel();
      },
    });
  }

  if (nativeSelectedIndexDesc) {
    Object.defineProperty(selectEl, 'selectedIndex', {
      configurable: true,
      get() {
        return nativeSelectedIndexDesc.get.call(this);
      },
      set(idx) {
        nativeSelectedIndexDesc.set.call(this, idx);
        syncLabel();
      },
    });
  }

  selectEl.addEventListener('change', syncLabel);

  // Watch option mutations (e.g., populateTimeSelects / populateDateSelect)
  const optionObserver = new MutationObserver(() => {
    syncLabel();
  });
  optionObserver.observe(selectEl, { childList: true, subtree: true, attributes: true });

  triggerBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(selectEl, triggerBtn, syncLabel);
  });

  triggerBtn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      openMenu(selectEl, triggerBtn, syncLabel);
    }
  });

  selectEl.insertAdjacentElement('afterend', triggerBtn);
  syncLabel();
}

export function enhanceAllPopups(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('select').forEach((sel) => enhanceSelect(sel));
}

export function initMacosPopups() {
  enhanceAllPopups(document);

  const observer = new MutationObserver((mutations) => {
    if (activeMenuState && !activeMenuState.triggerBtn.isConnected) {
      closeActiveMenu();
    }
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'SELECT') {
          enhanceSelect(node);
        } else if (typeof node.querySelectorAll === 'function') {
          node.querySelectorAll('select').forEach((sel) => enhanceSelect(sel));
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}
