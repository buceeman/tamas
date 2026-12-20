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

    const topbar = document.querySelector('.site-topbar');
    const tocDrawer = document.getElementById('toc-drawer');
    const backdrop = document.createElement('div');
    backdrop.className = 'toc-backdrop';
    document.body.appendChild(backdrop);

    function syncTopbarHeight() {
      if (!topbar) return;
      document.documentElement.style.setProperty('--topbar-height', topbar.offsetHeight + 'px');
    }

    function syncBackdrop() {
      const isOpenMobile = tocDrawer && window.innerWidth <= 820 && !tocDrawer.classList.contains('collapsed');
      backdrop.classList.toggle('visible', Boolean(isOpenMobile));
    }

    function closeDrawer() {
      tocDrawer?.classList.add('collapsed');
      syncBackdrop();
    }

    let wasMobile = window.innerWidth <= 820;
    if (wasMobile && tocDrawer) {
      tocDrawer.classList.add('collapsed');
    }
    syncTopbarHeight();
    syncBackdrop();

    window.addEventListener('resize', () => {
      syncTopbarHeight();
      const isMobile = window.innerWidth <= 820;
      if (isMobile && !wasMobile && tocDrawer) {
        tocDrawer.classList.add('collapsed');
      }
      wasMobile = isMobile;
      syncBackdrop();
    });

    document.getElementById('btn-toggle-toc')?.addEventListener('click', () => {
      tocDrawer?.classList.toggle('collapsed');
      syncBackdrop();
    });

    backdrop.addEventListener('click', closeDrawer);

    document.querySelectorAll('.toc-link').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.index || 0);
        goToSection(idx);
        if (window.innerWidth <= 820) closeDrawer();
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
      if (e.key === 'Escape' && window.innerWidth <= 820) closeDrawer();
      if (e.key === 'ArrowRight') goToSection(state.sectionIdx + 1);
      if (e.key === 'ArrowLeft') goToSection(state.sectionIdx - 1);
    });

    // Restore from URL hash, or last read section when reopening the app
    const hash = location.hash.replace(/^#/, '');
    const sections = getSections();
    let matchIdx = hash ? sections.findIndex((s) => s.id === hash) : -1;
    if (matchIdx < 0 && !hash) {
      try {
        const saved = Number(localStorage.getItem('luminabook_last_section'));
        if (Number.isInteger(saved) && saved >= 0 && saved < sections.length) {
          matchIdx = saved;
        }
      } catch (_) {}
    }
    window.LuminaBook.onSectionChange((idx) => {
      try {
        localStorage.setItem('luminabook_last_section', String(idx));
      } catch (_) {}
    });
    goToSection(matchIdx >= 0 ? matchIdx : 0, false);

    // Register Service Worker for offline PWA support
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }

    // Native install prompt button when supported
    let deferredInstallPrompt = null;
    let installBtn = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn) return;
      installBtn = window.LuminaBook.registerToolbarButton({
        label: '📲 Install',
        title: 'Install as app',
        onClick: async () => {
          if (!deferredInstallPrompt) return;
          deferredInstallPrompt.prompt();
          await deferredInstallPrompt.userChoice.catch(() => {});
          deferredInstallPrompt = null;
          installBtn?.remove();
          installBtn = null;
        }
      });
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      installBtn?.remove();
      installBtn = null;
    });
  }

  init();
})();
