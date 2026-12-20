// LuminaPress Static Book Reader + Extension API
(function () {
  const state = {
    book: null,
    sectionIdx: 0,
    fontScale: 1,
    nightMode: false,
    hooks: {
      onSectionChange: []
    }
  };

  // Public API for future custom functions & plugins
  window.LuminaBook = {
    get data() { return state.book; },
    get currentSectionIndex() { return state.sectionIdx; },
    goToSection,
    onSectionChange(fn) {
      if (typeof fn === 'function') state.hooks.onSectionChange.push(fn);
    },
    registerToolbarButton({ label, title, onClick }) {
      const right = document.getElementById('topbar-right');
      if (!right) return null;
      const btn = document.createElement('button');
      btn.className = 'ui-btn';
      btn.textContent = label;
      if (title) btn.title = title;
      btn.addEventListener('click', onClick);
      right.prepend(btn);
      return btn;
    }
  };

  function getSections() {
    return Array.from(document.querySelectorAll('[data-book-section]'));
  }

  function goToSection(idx, updateHash = true) {
    const sections = getSections();
    if (!sections.length) return;
    const clamped = Math.max(0, Math.min(sections.length - 1, idx));
    state.sectionIdx = clamped;

    sections.forEach((sec, i) => {
      sec.classList.toggle('hidden', i !== clamped);
    });

    document.querySelectorAll('.toc-link').forEach((btn, i) => {
      btn.classList.toggle('active', i === clamped);
    });

    const pct = sections.length > 1 ? (clamped / (sections.length - 1)) * 100 : 100;
    const fill = document.getElementById('progress-fill');
    if (fill) fill.style.width = pct.toFixed(1) + '%';

    const prevBtn = document.getElementById('btn-prev');
    const nextBtn = document.getElementById('btn-next');
    if (prevBtn) prevBtn.disabled = clamped === 0;
    if (nextBtn) nextBtn.disabled = clamped === sections.length - 1;

    if (updateHash && sections[clamped].id) {
      history.replaceState(null, '', '#' + sections[clamped].id);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    state.hooks.onSectionChange.forEach((fn) => fn(clamped, sections[clamped]));
  }

  function applyFontScale() {
    const base = (state.book && state.book.design && state.book.design.fontSizePx) || 18;
    document.documentElement.style.setProperty('--book-font-size', Math.round(base * state.fontScale) + 'px');
  }

  function savePreferences() {
    try {
      localStorage.setItem('luminabook_prefs', JSON.stringify({
        fontScale: state.fontScale,
        nightMode: state.nightMode
      }));
    } catch (_) {}
  }

  function loadPreferences() {
    try {
      const raw = localStorage.getItem('luminabook_prefs');
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (typeof prefs.fontScale === 'number' && prefs.fontScale >= 0.8 && prefs.fontScale <= 1.4) {
        state.fontScale = prefs.fontScale;
      }
      if (typeof prefs.nightMode === 'boolean') {
        state.nightMode = prefs.nightMode;
      }
    } catch (_) {}
  }

  async function init() {
    try {
      const res = await fetch('./book.json');
      if (res.ok) state.book = await res.json();
    } catch (_) {}

    loadPreferences();
    applyFontScale();
    document.body.classList.toggle('mode-night', state.nightMode);

    const tocDrawer = document.getElementById('toc-drawer');
    if (window.innerWidth <= 820 && tocDrawer) {
      tocDrawer.classList.add('collapsed');
    }

    document.getElementById('btn-toggle-toc')?.addEventListener('click', () => {
      tocDrawer?.classList.toggle('collapsed');
    });

    document.querySelectorAll('.toc-link').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.index || 0);
        goToSection(idx);
        if (window.innerWidth <= 820) tocDrawer?.classList.add('collapsed');
      });
    });

    document.getElementById('btn-prev')?.addEventListener('click', () => goToSection(state.sectionIdx - 1));
    document.getElementById('btn-next')?.addEventListener('click', () => goToSection(state.sectionIdx + 1));

    document.getElementById('btn-font-dec')?.addEventListener('click', () => {
      state.fontScale = Math.max(0.8, +(state.fontScale - 0.1).toFixed(2));
      applyFontScale();
      savePreferences();
    });
    document.getElementById('btn-font-inc')?.addEventListener('click', () => {
      state.fontScale = Math.min(1.4, +(state.fontScale + 0.1).toFixed(2));
      applyFontScale();
      savePreferences();
    });

    document.getElementById('btn-night')?.addEventListener('click', () => {
      state.nightMode = !state.nightMode;
      document.body.classList.toggle('mode-night', state.nightMode);
      savePreferences();
    });

    document.getElementById('btn-print')?.addEventListener('click', () => window.print());

    document.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'ArrowRight') goToSection(state.sectionIdx + 1);
      if (e.key === 'ArrowLeft') goToSection(state.sectionIdx - 1);
    });

    // Restore from URL hash
    const hash = location.hash.replace(/^#/, '');
    const sections = getSections();
    const matchIdx = hash ? sections.findIndex((s) => s.id === hash) : 0;
    goToSection(matchIdx >= 0 ? matchIdx : 0, false);
  }

  init();
})();
