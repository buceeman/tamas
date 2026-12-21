// Tamás Evangéliuma — Browser-Based Admin Studio
(function () {
  const TOKEN_KEY = 'tamas_admin_gh_token';
  const REPO_KEY = 'tamas_admin_gh_repo';

  const state = {
    book: null,
    originalHtml: '',
    editingIdx: -1, // -1 = new chapter
    dirty: false,
    pendingAssets: {}, // { assetKey: { path, base64, dataUrl, fileName } }
    currentImageKey: null,
    previewMode: false
  };

  const $ = (id) => document.getElementById(id);

  function setStatus(msg, type = '') {
    const bar = $('status-bar');
    bar.textContent = msg;
    bar.className = 'status-bar' + (type ? ' ' + type : '');
  }

  function clearStatus() {
    $('status-bar').className = 'status-bar hidden';
  }

  function setDirty(flag) {
    state.dirty = flag;
    $('dirty-indicator').classList.toggle('hidden', !flag);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function countWords(md) {
    const plain = String(md || '')
      .replace(/!\[[^\]]*\]\([^\)]+\)/g, ' ')
      .replace(/[#>*_`~-]/g, ' ')
      .trim();
    return plain ? plain.split(/\s+/).length : 0;
  }

  function formatInline(text) {
    let s = escapeHtml(text);
    // Links [text](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+|\.\/[^\s\)]+)\)/g, '<a href="$2">$1</a>');
    // Bold + italic ***text***
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    // Bold **text**
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Italic *text*
    s = s.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
    return s;
  }

  function resolveAssetUrl(url, chapterTitle, forPreview) {
    if (url.startsWith('lp-asset://')) {
      const key = url.slice('lp-asset://'.length);
      if (forPreview && state.pendingAssets[key]) {
        return state.pendingAssets[key].dataUrl;
      }
      if (state.book && state.book.assets && state.book.assets[key]) {
        return state.book.assets[key];
      }
      if (state.pendingAssets[key]) {
        return './' + state.pendingAssets[key].path;
      }
    }
    return url;
  }

  function markdownToHtml(md, chapterTitle, forPreview = false) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();

      if (!line) {
        closeLists();
        continue;
      }

      // Horizontal rule
      if (/^(\*\*\*|---)$/.test(line)) {
        closeLists();
        out.push('<hr />');
        continue;
      }

      // Standalone image ![alt](src)
      const imgMatch = line.match(/^!\[([^\]]*)\]\(([^\)]+)\)$/);
      if (imgMatch) {
        closeLists();
        const src = resolveAssetUrl(imgMatch[2].trim(), chapterTitle, forPreview);
        const alt = chapterTitle || imgMatch[1] || 'Illustration';
        out.push(`<figure class="book-figure"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" /></figure>`);
        continue;
      }

      // Headings
      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        closeLists();
        const lvl = Math.min(4, Math.max(2, hMatch[1].length));
        out.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
        continue;
      }

      // Blockquote
      if (line.startsWith('>')) {
        closeLists();
        const qText = line.replace(/^>\s*/, '').trim();
        if (qText) {
          out.push(`<blockquote>${formatInline(qText)}</blockquote>`);
        }
        continue;
      }

      // Unordered list
      const ulMatch = line.match(/^[-*]\s+(.+)$/);
      if (ulMatch) {
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${formatInline(ulMatch[1])}</li>`);
        continue;
      }

      // Ordered list
      const olMatch = line.match(/^\d+\.\s+(.+)$/);
      if (olMatch) {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push(`<li>${formatInline(olMatch[1])}</li>`);
        continue;
      }

      closeLists();
      out.push(`<p>${formatInline(line)}</p>`);
    }

    closeLists();
    return out.join('\n');
  }

  function suggestNextLabel() {
    if (!state.book || !Array.isArray(state.book.chapters) || !state.book.chapters.length) {
      return '1';
    }
    let maxNum = 0;
    state.book.chapters.forEach((ch) => {
      const m = String(ch.label || '').match(/\d+/);
      if (m) maxNum = Math.max(maxNum, Number(m[0]));
    });
    return String(maxNum + 1);
  }

  function renderChapterList() {
    const listEl = $('chapter-list');
    const query = $('search-chapters').value.trim().toLowerCase();
    const chapters = (state.book && state.book.chapters) || [];
    $('chapter-count').textContent = String(chapters.length);

    listEl.innerHTML = '';
    chapters.forEach((ch, idx) => {
      const badge = `${ch.kind || 'Saying'} ${ch.label || idx + 1}`;
      const hay = `${badge} ${ch.title || ''}`.toLowerCase();
      if (query && !hay.includes(query)) return;

      const item = document.createElement('div');
      item.className = 'chapter-item' + (idx === state.editingIdx ? ' active' : '');
      item.innerHTML = `
        <div class="chapter-item-top">
          <span>${escapeHtml(badge)}</span>
          <span>${countWords(ch.content)}w</span>
        </div>
        <div class="chapter-item-title">${escapeHtml(ch.title || '(Névtelen)')}</div>
        <div class="chapter-item-actions">
          <button type="button" class="btn btn-sm" data-act="up" title="Feljebb" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="btn btn-sm" data-act="down" title="Lejjebb" ${idx === chapters.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      `;

      item.addEventListener('click', (e) => {
        const actBtn = e.target.closest('button[data-act]');
        if (actBtn) {
          e.stopPropagation();
          const act = actBtn.dataset.act;
          if (act === 'up' && idx > 0) {
            [chapters[idx - 1], chapters[idx]] = [chapters[idx], chapters[idx - 1]];
            if (state.editingIdx === idx) state.editingIdx = idx - 1;
            else if (state.editingIdx === idx - 1) state.editingIdx = idx;
            setDirty(true);
            renderChapterList();
          } else if (act === 'down' && idx < chapters.length - 1) {
            [chapters[idx + 1], chapters[idx]] = [chapters[idx], chapters[idx + 1]];
            if (state.editingIdx === idx) state.editingIdx = idx + 1;
            else if (state.editingIdx === idx + 1) state.editingIdx = idx;
            setDirty(true);
            renderChapterList();
          }
          return;
        }
        loadChapterIntoEditor(idx);
      });

      listEl.appendChild(item);
    });
  }

  function renderImagePreview(assetKey) {
    const box = $('img-preview');
    if (!assetKey) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const url = resolveAssetUrl(`lp-asset://${assetKey}`, '', true);
    box.classList.remove('hidden');
    box.innerHTML = `
      <img src="${escapeHtml(url)}" alt="Illusztráció előnézet" />
      <button type="button" class="btn btn-sm btn-danger" id="btn-remove-img">Kép eltávolítása</button>
    `;
    box.querySelector('#btn-remove-img').addEventListener('click', () => {
      state.currentImageKey = null;
      $('ch-image').value = '';
      $('ch-content').value = $('ch-content').value
        .replace(/!\[[^\]]*\]\(lp-asset:\/\/[^\)]+\)\s*/g, '')
        .trimStart();
      renderImagePreview(null);
      updateWordCount();
    });
  }

  function loadChapterIntoEditor(idx) {
    const ch = state.book && state.book.chapters[idx];
    if (!ch) return;
    state.editingIdx = idx;
    $('editor-heading').textContent = `Szerkesztés: ${ch.kind || 'Saying'} ${ch.label || idx + 1}`;
    $('btn-delete-chapter').classList.remove('hidden');
    $('ch-kind').value = ch.kind || 'Saying';
    $('ch-label').value = ch.label || String(idx + 1);
    $('ch-title').value = ch.title || '';
    $('ch-epigraph').value = ch.epigraph || '';
    $('ch-content').value = ch.content || '';
    $('ch-image').value = '';

    const imgMatch = (ch.content || '').match(/!\[[^\]]*\]\(lp-asset:\/\/([^\)]+)\)/);
    state.currentImageKey = imgMatch ? imgMatch[1] : null;
    renderImagePreview(state.currentImageKey);
    updateWordCount();
    if (state.previewMode) renderPreview();
    renderChapterList();
  }

  function startNewChapter() {
    state.editingIdx = -1;
    $('editor-heading').textContent = 'Új fejezet hozzáadása';
    $('btn-delete-chapter').classList.add('hidden');
    $('ch-kind').value = 'Saying';
    $('ch-label').value = suggestNextLabel();
    $('ch-title').value = '';
    $('ch-epigraph').value = '';
    $('ch-content').value = '';
    $('ch-image').value = '';
    state.currentImageKey = null;
    renderImagePreview(null);
    updateWordCount();
    if (state.previewMode) renderPreview();
    renderChapterList();
    $('ch-title').focus();
  }

  function updateWordCount() {
    $('word-count').textContent = String(countWords($('ch-content').value));
  }

  function renderPreview() {
    $('preview-pane').innerHTML = markdownToHtml($('ch-content').value, $('ch-title').value.trim(), true);
  }

  function applyEditorToBook() {
    if (!state.book) return false;
    const title = $('ch-title').value.trim();
    const label = $('ch-label').value.trim().replace(/\.$/, '');
    const kind = $('ch-kind').value.trim() || 'Saying';
    const epigraph = $('ch-epigraph').value.trim();
    let content = $('ch-content').value.trim();

    if (!title) {
      setStatus('Adj meg egy fejezetcímet!', 'err');
      $('ch-title').focus();
      return false;
    }

    if (state.currentImageKey && !content.includes(`lp-asset://${state.currentImageKey}`)) {
      content = `![Illustration](lp-asset://${state.currentImageKey})\n\n${content}`;
    }

    const existing = state.editingIdx >= 0 ? state.book.chapters[state.editingIdx] : null;
    const chapterObj = {
      id: existing ? existing.id : `ch_${Date.now()}`,
      title,
      epigraph,
      content,
      kind,
      label,
      subtitle: existing ? existing.subtitle || '' : '',
      titleAlign: 'center',
      titleSize: 'standard',
      titleStyle: 'normal',
      titleDivider: 'ornament'
    };

    if (state.pendingAssets[state.currentImageKey]) {
      state.book.assets = state.book.assets || {};
      state.book.assets[state.currentImageKey] = './' + state.pendingAssets[state.currentImageKey].path;
    }

    if (state.editingIdx >= 0) {
      state.book.chapters[state.editingIdx] = chapterObj;
      setStatus(`Frissítve: ${kind} ${label} — ${title}. Ne felejtsd el közzétenni vagy letölteni!`, 'ok');
    } else {
      state.book.chapters.push(chapterObj);
      state.editingIdx = state.book.chapters.length - 1;
      $('btn-delete-chapter').classList.remove('hidden');
      $('editor-heading').textContent = `Szerkesztés: ${kind} ${label}`;
      setStatus(`Hozzáadva: ${kind} ${label} — ${title}. Ne felejtsd el közzétenni vagy letölteni!`, 'ok');
    }

    setDirty(true);
    renderChapterList();
    return true;
  }

  function buildUpdatedIndexHtml() {
    if (!state.originalHtml) {
      throw new Error('Nem sikerült betölteni a meglévő index.html sablont.');
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(state.originalHtml, 'text/html');
    const tocDrawer = doc.getElementById('toc-drawer');
    const bookStage = doc.querySelector('.book-stage');
    const chapterNav = bookStage && bookStage.querySelector('.chapter-nav');

    if (!tocDrawer || !bookStage || !chapterNav) {
      throw new Error('Az index.html szerkezete nem várt módon megváltozott.');
    }

    // Remove existing chapter TOC links (keep Cover=0 and Title & Dedication=1)
    Array.from(tocDrawer.querySelectorAll('.toc-link')).forEach((btn) => {
      const idx = Number(btn.getAttribute('data-index') || 0);
      if (idx >= 2) btn.remove();
    });

    // Remove existing chapter <article> sections
    Array.from(bookStage.querySelectorAll('article[data-book-section]')).forEach((art) => art.remove());

    const ornament = (state.book.design && state.book.design.ornament) || '✦  •  ✦';

    state.book.chapters.forEach((ch, i) => {
      const chNum = i + 1;
      const sectionIdx = i + 2;
      const badge = `${ch.kind || 'Saying'} ${ch.label || chNum}`;
      const words = countWords(ch.content);

      // TOC button
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'toc-link';
      btn.setAttribute('data-index', String(sectionIdx));
      btn.innerHTML = `<span>${escapeHtml(badge)}: ${escapeHtml(ch.title)}</span><small>${words}w</small>`;
      tocDrawer.appendChild(btn);

      // Chapter <article>
      const art = doc.createElement('article');
      art.id = `chapter-${chNum}`;
      art.setAttribute('data-book-section', '');
      art.className = 'book-page dropcap-classic hidden';

      const epigraphHtml = ch.epigraph
        ? `\n            <p class="chapter-epigraph">“${escapeHtml(ch.epigraph)}”</p>`
        : '';

      art.innerHTML = `
          <header class="chapter-header">
            <div class="chapter-badge">${escapeHtml(badge)}</div>
            <h2 class="chapter-title">${escapeHtml(ch.title)}</h2>${epigraphHtml}
            <div class="chapter-ornament">${escapeHtml(ornament)}</div>
          </header>
          <div class="book-prose">${markdownToHtml(ch.content, ch.title, false)}</div>
        `;
      bookStage.insertBefore(art, chapterNav);
    });

    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML + '\n';
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function githubGetSha(owner, repo, branch, path, token) {
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub GET ${path} hiba (${res.status})`);
    const data = await res.json();
    return data.sha || null;
  }

  async function githubPutFile(owner, repo, branch, path, base64Content, message, token) {
    const sha = await githubGetSha(owner, repo, branch, path, token);
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const body = { message, content: base64Content, branch };
    if (sha) body.sha = sha;

    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).message || ''; } catch (_) {}
      throw new Error(`GitHub PUT ${path} hiba (${res.status})${detail ? ': ' + detail : ''}`);
    }
    return res.json();
  }

  async function publishToGitHub() {
    const owner = $('gh-owner').value.trim();
    const repo = $('gh-repo').value.trim();
    const branch = $('gh-branch').value.trim() || 'main';
    const token = $('gh-token').value.trim();

    if (!token) {
      setStatus('A GitHub-ra való közzétevéshez add meg a Personal Access Tokened (vagy használd a ↓ book.json / ↓ index.html letöltést).', 'err');
      $('gh-token').focus();
      return;
    }

    if ($('ch-title').value.trim() && (state.editingIdx === -1 || state.dirty === false)) {
      // No auto-save surprise if user didn't click save on a new chapter
    }

    const publishBtn = $('btn-publish');
    publishBtn.disabled = true;
    setStatus('Közzététel folyamatban…');

    try {
      // 1. Upload any newly added images that are referenced in the book
      const usedKeys = new Set();
      state.book.chapters.forEach((ch) => {
        for (const m of String(ch.content || '').matchAll(/lp-asset:\/\/([^\s\)\"]+)/g)) {
          usedKeys.add(m[1]);
        }
      });

      for (const key of Object.keys(state.pendingAssets)) {
        if (!usedKeys.has(key)) continue;
        const asset = state.pendingAssets[key];
        setStatus(`Kép feltöltése: ${asset.path}…`);
        await githubPutFile(
          owner, repo, branch,
          asset.path,
          asset.base64,
          `Add illustration ${asset.fileName}`,
          token
        );
        delete state.pendingAssets[key];
      }

      // 2. Upload book.json
      setStatus('book.json feltöltése…');
      const bookJsonStr = JSON.stringify(state.book, null, 2) + '\n';
      await githubPutFile(
        owner, repo, branch,
        'book.json',
        toBase64Utf8(bookJsonStr),
        `Update chapters (${state.book.chapters.length} sayings)`,
        token
      );

      // 3. Upload regenerated index.html
      setStatus('index.html újragenerálása és feltöltése…');
      const updatedHtml = buildUpdatedIndexHtml();
      await githubPutFile(
        owner, repo, branch,
        'index.html',
        toBase64Utf8(updatedHtml),
        `Rebuild index.html (${state.book.chapters.length} sayings)`,
        token
      );

      state.originalHtml = updatedHtml;
      setDirty(false);
      setStatus(`Sikeresen közzétéve! (${state.book.chapters.length} fejezet a(z) ${owner}/${repo}@${branch} repóban — a GitHub Pages 1-2 percen belül frissül.)`, 'ok');
    } catch (err) {
      setStatus(err.message || 'Hiba történt a közzététel során.', 'err');
    } finally {
      publishBtn.disabled = false;
    }
  }

  function loadSavedGitHubConfig() {
    try {
      const savedToken = localStorage.getItem(TOKEN_KEY);
      if (savedToken) $('gh-token').value = savedToken;
      const savedRepo = JSON.parse(localStorage.getItem(REPO_KEY) || 'null');
      if (savedRepo) {
        if (savedRepo.owner) $('gh-owner').value = savedRepo.owner;
        if (savedRepo.repo) $('gh-repo').value = savedRepo.repo;
        if (savedRepo.branch) $('gh-branch').value = savedRepo.branch;
      }
    } catch (_) {}
  }

  function saveGitHubConfig() {
    try {
      localStorage.setItem(TOKEN_KEY, $('gh-token').value.trim());
      localStorage.setItem(REPO_KEY, JSON.stringify({
        owner: $('gh-owner').value.trim(),
        repo: $('gh-repo').value.trim(),
        branch: $('gh-branch').value.trim() || 'main'
      }));
      setStatus('GitHub beállítások elmentve a böngészőbe.', 'ok');
    } catch (_) {
      setStatus('Nem sikerült menteni a localStorage-ba.', 'err');
    }
  }

  function clearGitHubToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (_) {}
    $('gh-token').value = '';
    setStatus('Token törölve a böngészőből.', 'ok');
  }

  function bindEvents() {
    $('btn-new-chapter').addEventListener('click', startNewChapter);
    $('btn-apply-chapter').addEventListener('click', applyEditorToBook);
    $('btn-delete-chapter').addEventListener('click', () => {
      if (state.editingIdx < 0 || !state.book) return;
      const ch = state.book.chapters[state.editingIdx];
      if (!confirm(`Biztosan törlöd: ${ch.kind || 'Saying'} ${ch.label} — ${ch.title}?`)) return;
      state.book.chapters.splice(state.editingIdx, 1);
      setDirty(true);
      startNewChapter();
      setStatus('Fejezet törölve a listából. Ne felejtsd el közzétenni vagy letölteni!', 'ok');
    });

    $('search-chapters').addEventListener('input', renderChapterList);
    $('ch-content').addEventListener('input', updateWordCount);

    $('tab-edit').addEventListener('click', () => {
      state.previewMode = false;
      $('tab-edit').classList.add('active');
      $('tab-preview').classList.remove('active');
      $('ch-content').classList.remove('hidden');
      $('preview-pane').classList.add('hidden');
    });

    $('tab-preview').addEventListener('click', () => {
      state.previewMode = true;
      $('tab-preview').classList.add('active');
      $('tab-edit').classList.remove('active');
      $('ch-content').classList.add('hidden');
      $('preview-pane').classList.remove('hidden');
      renderPreview();
    });

    $('ch-image').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const key = `img_${Date.now()}`;
      const fileName = `${key}.${ext || 'jpg'}`;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        state.pendingAssets[key] = {
          path: `assets/${fileName}`,
          base64,
          dataUrl,
          fileName
        };
        state.currentImageKey = key;
        renderImagePreview(key);
        setStatus(`Kép előkészítve: assets/${fileName}. Kattints a „Fejezet mentése” gombra, majd a közzétételre.`, 'ok');
      };
      reader.readAsDataURL(file);
    });

    $('btn-save-token').addEventListener('click', saveGitHubConfig);
    $('btn-clear-token').addEventListener('click', clearGitHubToken);
    $('btn-publish').addEventListener('click', publishToGitHub);

    $('btn-download-json').addEventListener('click', () => {
      if (!state.book) return;
      downloadFile('book.json', JSON.stringify(state.book, null, 2) + '\n', 'application/json;charset=utf-8');
    });

    $('btn-download-html').addEventListener('click', () => {
      if (!state.book) return;
      try {
        downloadFile('index.html', buildUpdatedIndexHtml(), 'text/html;charset=utf-8');
      } catch (err) {
        setStatus(err.message, 'err');
      }
    });

    window.addEventListener('beforeunload', (e) => {
      if (state.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function init() {
    loadSavedGitHubConfig();
    bindEvents();
    try {
      const [bookRes, htmlRes] = await Promise.all([
        fetch('./book.json', { cache: 'no-store' }),
        fetch('./index.html', { cache: 'no-store' })
      ]);
      if (!bookRes.ok) throw new Error(`book.json betöltési hiba (${bookRes.status})`);
      if (!htmlRes.ok) throw new Error(`index.html betöltési hiba (${htmlRes.status})`);
      state.book = await bookRes.json();
      state.originalHtml = await htmlRes.text();
      startNewChapter();
      clearStatus();
    } catch (err) {
      setStatus(`Nem sikerült betölteni a könyv adatait (${err.message}). Nyisd meg GitHub Pages-en vagy helyi HTTP szerveren keresztül.`, 'err');
    }
  }

  init();
})();
