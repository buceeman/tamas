// Tamás Evangéliuma — Time-based Random Daily Message Plugin
(function () {
  const STORAGE_KEY = 'luminabook_daily_prefs';

  const DEFAULT_PREFS = {
    enabled: false,
    time: '08:00',
    lastShownDate: '',
    lastMessageIdx: -1
  };

  let prefs = loadPrefs();
  let messages = [];
  let currentMsg = null;
  let modalEl = null;
  let checkTimer = null;

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed.enabled),
        time: typeof parsed.time === 'string' && /^\d{2}:\d{2}$/.test(parsed.time) ? parsed.time : '08:00',
        lastShownDate: typeof parsed.lastShownDate === 'string' ? parsed.lastShownDate : '',
        lastMessageIdx: Number.isInteger(parsed.lastMessageIdx) ? parsed.lastMessageIdx : -1
      };
    } catch (_) {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function getTodayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getNowHHMM() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  function stripMarkdown(text) {
    return text
      .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
      .replace(/\*\*\*|\*\*|\*/g, '')
      .replace(/^["'„“”]+|["'„“”]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function collectMessages() {
    const list = [];
    const book = window.LuminaBook && window.LuminaBook.data;

    if (book && Array.isArray(book.chapters)) {
      book.chapters.forEach((ch, i) => {
        const sectionIdx = i + 2; // 0 = cover, 1 = title page
        const label = `${ch.kind || 'Saying'} ${ch.label || i + 1}`;
        const title = ch.title || '';

        if (ch.epigraph && ch.epigraph.trim()) {
          list.push({
            text: ch.epigraph.trim(),
            source: label,
            title,
            sectionIdx
          });
        }

        // Extract the first blockquote (saying quote) from chapter content
        if (typeof ch.content === 'string') {
          const bqMatch = ch.content.match(/^>\s*(.+)$/m);
          if (bqMatch && bqMatch[1]) {
            const quote = stripMarkdown(bqMatch[1]);
            if (quote.length > 24 && quote.length <= 360) {
              list.push({
                text: quote,
                source: label,
                title,
                sectionIdx
              });
            }
          }
        }
      });
    }

    // Fallback: read epigraphs directly from DOM if book.json isn't loaded yet
    if (!list.length) {
      const sections = Array.from(document.querySelectorAll('[data-book-section]'));
      sections.forEach((sec, idx) => {
        const ep = sec.querySelector('.chapter-epigraph');
        if (!ep) return;
        const text = ep.textContent.replace(/^[“"]+|[”"]+$/g, '').trim();
        if (!text) return;
        const badge = sec.querySelector('.chapter-badge')?.textContent.trim() || '';
        const title = sec.querySelector('.chapter-title')?.textContent.trim() || '';
        list.push({ text, source: badge, title, sectionIdx: idx });
      });
    }

    return list;
  }

  function pickRandomMessage() {
    if (!messages.length) messages = collectMessages();
    if (!messages.length) return null;

    let idx = Math.floor(Math.random() * messages.length);
    if (messages.length > 1 && idx === prefs.lastMessageIdx) {
      idx = (idx + 1) % messages.length;
    }
    prefs.lastMessageIdx = idx;
    savePrefs();
    currentMsg = messages[idx];
    return currentMsg;
  }

  function showNotification(msg) {
    if (!msg || !('Notification' in window) || Notification.permission !== 'granted') return;
    const title = `Tamás Evangéliuma · ${msg.source}`;
    const options = {
      body: msg.text,
      icon: './assets/icon-192.png',
      badge: './assets/icon-192.png',
      tag: 'tamas-daily-message',
      data: { sectionId: `chapter-${Math.max(1, msg.sectionIdx - 1)}` }
    };

    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => {
          try { new Notification(title, options); } catch (_) {}
        });
    } else {
      try { new Notification(title, options); } catch (_) {}
    }
  }

  function renderMessageInModal(msg) {
    if (!modalEl || !msg) return;
    modalEl.querySelector('.dm-source').textContent = msg.title ? `${msg.source} — ${msg.title}` : msg.source;
    modalEl.querySelector('.dm-quote').textContent = `„${msg.text}”`;
  }

  function updateNotifStatus() {
    if (!modalEl) return;
    const btn = modalEl.querySelector('#dm-notif-btn');
    if (!btn) return;
    if (!('Notification' in window)) {
      btn.style.display = 'none';
      return;
    }
    if (Notification.permission === 'granted') {
      btn.textContent = '🔔 Értesítések aktívak';
      btn.disabled = true;
    } else if (Notification.permission === 'denied') {
      btn.textContent = '🔕 Értesítések letiltva';
      btn.disabled = true;
    } else {
      btn.textContent = '🔔 Értesítés engedélyezése';
      btn.disabled = false;
    }
  }

  function buildModal() {
    const el = document.createElement('div');
    el.id = 'daily-message-modal';
    el.className = 'dm-overlay hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'dm-heading');
    el.innerHTML = `
      <div class="dm-card">
        <div class="dm-header">
          <span id="dm-heading" class="dm-eyebrow">✦ Napi üzenet</span>
          <button type="button" class="dm-close" aria-label="Bezárás">✕</button>
        </div>

        <blockquote class="dm-quote"></blockquote>
        <div class="dm-source"></div>

        <div class="dm-actions">
          <button type="button" id="dm-new-btn" class="dm-btn dm-btn-primary">↻ Másik üzenet</button>
          <button type="button" id="dm-open-btn" class="dm-btn">Fejezet megnyitása →</button>
        </div>

        <div class="dm-schedule">
          <div class="dm-schedule-title">Időzített üzenet beállítása</div>
          <div class="dm-schedule-row">
            <label class="dm-toggle">
              <input type="checkbox" id="dm-enable" />
              <span>Napi emlékeztető</span>
            </label>
            <input type="time" id="dm-time" class="dm-time-input" aria-label="Emlékeztető ideje" />
          </div>
          <div class="dm-schedule-row">
            <button type="button" id="dm-notif-btn" class="dm-btn dm-btn-subtle">🔔 Értesítés engedélyezése</button>
            <span id="dm-save-status" class="dm-status" aria-live="polite"></span>
          </div>
          <p class="dm-hint">
            A választott időpont után az alkalmazás megnyitásakor (vagy ha nyitva van) automatikusan megjelenik egy véletlenszerű üzenet.
          </p>
        </div>
      </div>
    `;

    document.body.appendChild(el);

    const enableInput = el.querySelector('#dm-enable');
    const timeInput = el.querySelector('#dm-time');
    const statusEl = el.querySelector('#dm-save-status');

    enableInput.checked = prefs.enabled;
    timeInput.value = prefs.time;

    function flashStatus(text) {
      statusEl.textContent = text;
      clearTimeout(flashStatus._t);
      flashStatus._t = setTimeout(() => { statusEl.textContent = ''; }, 2200);
    }

    el.querySelector('.dm-close').addEventListener('click', closeModal);
    el.addEventListener('click', (e) => {
      if (e.target === el) closeModal();
    });

    el.querySelector('#dm-new-btn').addEventListener('click', () => {
      const msg = pickRandomMessage();
      renderMessageInModal(msg);
    });

    el.querySelector('#dm-open-btn').addEventListener('click', () => {
      if (currentMsg && window.LuminaBook) {
        window.LuminaBook.goToSection(currentMsg.sectionIdx);
      }
      closeModal();
    });

    enableInput.addEventListener('change', () => {
      prefs.enabled = enableInput.checked;
      savePrefs();
      flashStatus(prefs.enabled ? `Bekapcsolva (${prefs.time})` : 'Kikapcsolva');
      if (prefs.enabled) checkSchedule();
    });

    timeInput.addEventListener('change', () => {
      if (!/^\d{2}:\d{2}$/.test(timeInput.value)) return;
      prefs.time = timeInput.value;
      // Allow re-triggering today if the user picks a new time later than now or adjusts it
      if (getNowHHMM() < prefs.time) {
        prefs.lastShownDate = '';
      }
      savePrefs();
      flashStatus(`Mentve: ${prefs.time}`);
    });

    el.querySelector('#dm-notif-btn').addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      try {
        await Notification.requestPermission();
      } catch (_) {}
      updateNotifStatus();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.classList.contains('hidden')) closeModal();
    });

    updateNotifStatus();
    return el;
  }

  function openModal(msg) {
    if (!modalEl) modalEl = buildModal();
    updateNotifStatus();
    const chosen = msg || currentMsg || pickRandomMessage();
    renderMessageInModal(chosen);
    modalEl.classList.remove('hidden');
  }

  function closeModal() {
    modalEl?.classList.add('hidden');
  }

  function checkSchedule() {
    if (!prefs.enabled) return;
    const today = getTodayKey();
    if (prefs.lastShownDate === today) return;
    if (getNowHHMM() < prefs.time) return;

    const msg = pickRandomMessage();
    if (!msg) return;
    prefs.lastShownDate = today;
    savePrefs();
    openModal(msg);
    showNotification(msg);
  }

  function init() {
    if (!window.LuminaBook) return;

    window.LuminaBook.registerToolbarButton({
      label: '✦ Daily',
      title: 'Napi véletlenszerű üzenet',
      onClick: () => openModal(currentMsg || pickRandomMessage())
    });

    // Give reader.js a brief moment to finish fetching book.json before first schedule check
    setTimeout(() => {
      messages = collectMessages();
      checkSchedule();
    }, 600);

    checkTimer = setInterval(checkSchedule, 30000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkSchedule();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
