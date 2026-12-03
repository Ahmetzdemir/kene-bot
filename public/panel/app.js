/* ==========================================================================
   Keneş Komuta Otağı — Frontend İstemcisi (Vanilla ES2022, CSP uyumlu)
   Access Token yalnızca bu modül belleğinde tutulur (localStorage KULLANILMAZ).
   ========================================================================== */
(() => {
  'use strict';

  /** Yalnızca bellek içi oturum durumu */
  const state = {
    accessToken: null,
    guilds: [],
    guildId: null,
    overview: null,
    channels: [],
    roles: [],
    members: [],
    botMessages: [],
    principles: [],
    activeTab: 'overview',
    imagePreviewUrl: null,
  };

  const TAB_META = {
    overview: ['Komuta Özeti', 'Sunucu canlı durumu ve hızlı işlemler'],
    announce: ['Duyuru & Mesaj', 'Herhangi bir kanala görsel ve video destekli mesaj gönder'],
    texts: ['Metinleri Düzenle', 'Tüzük, ilkeler ve mevcut bot mesajlarını uzaktan güncelle'],
    roles: ['Roller & Üyeler', 'Üyelere uzaktan rol ver/al ve güvenli rol özelliklerini yönet'],
    records: ['Ban, Ticket & Oylama', 'Ortak ban listesi, destek talepleri ve 5/5 kararlar'],
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  /* ---------------------------------------------------------------------- */
  /* Yardımcılar                                                            */
  /* ---------------------------------------------------------------------- */

  function readCookie(name) {
    const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : '';
  }

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDiscordLite(text) {
    return escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function formatDate(ms) {
    if (!ms) return '—';
    return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
  }

  function formatUptime(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h} sa ${m} dk açık` : `${m} dk açık`;
  }

  function toast(message, kind = 'ok') {
    const root = $('#toast-root');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  /* ---------------------------------------------------------------------- */
  /* Güvenli API İstemcisi (Bearer + CSRF + sessiz refresh)                 */
  /* ---------------------------------------------------------------------- */

  async function refreshSession() {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) return false;
      const body = await res.json();
      if (body.success && body.data?.accessToken) {
        state.accessToken = body.data.accessToken;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function api(url, options = {}, retried = false) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    if (state.accessToken) headers.set('Authorization', `Bearer ${state.accessToken}`);
    if (method !== 'GET' && method !== 'HEAD') {
      headers.set('X-Requested-With', 'KenesPanel');
      const csrf = readCookie('kenes_csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
    if (res.status === 401 && !retried) {
      const refreshed = await refreshSession();
      if (refreshed) return api(url, options, true);
      showLogin('Oturum süresi doldu; lütfen tekrar giriş yapın.');
      throw new Error('Oturum süresi doldu.');
    }

    const body = await res.json().catch(() => ({ success: false, error: 'Sunucu yanıtı okunamadı.' }));
    if (!res.ok || !body.success) {
      throw new Error(body.error || `İstek başarısız (${res.status})`);
    }
    return body.data;
  }

  /* ---------------------------------------------------------------------- */
  /* Giriş / Çıkış                                                          */
  /* ---------------------------------------------------------------------- */

  function showLogin(msg = '') {
    state.accessToken = null;
    $('#app-shell').classList.add('hidden');
    $('#login-screen').classList.remove('hidden');
    $('#login-error').textContent = msg;
    $('#login-password').focus();
  }

  function showApp() {
    $('#login-screen').classList.add('hidden');
    $('#app-shell').classList.remove('hidden');
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#login-submit');
    const errEl = $('#login-error');
    const password = $('#login-password').value;
    errEl.textContent = '';

    if (!password) {
      errEl.textContent = 'Panel şifresi boş bırakılamaz.';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Doğrulanıyor…';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = await res.json().catch(() => ({ success: false, error: 'Bağlantı hatası.' }));
      if (!res.ok || !body.success) {
        errEl.textContent = body.error || 'Giriş başarısız.';
        return;
      }
      state.accessToken = body.data.accessToken;
      $('#login-password').value = '';
      showApp();
      await bootPanel();
    } catch {
      errEl.textContent = 'Sunucuya ulaşılamadı.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Otağa Giriş Yap';
    }
  });

  $('#logout-btn').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    showLogin('');
  });

  /* ---------------------------------------------------------------------- */
  /* Gezinme                                                                */
  /* ---------------------------------------------------------------------- */

  function switchTab(tab, subtab = null) {
    state.activeTab = tab;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
    const [title, sub] = TAB_META[tab] || ['Panel', ''];
    $('#page-title').textContent = title;
    $('#page-subtitle').textContent = sub;
    $('#sidebar').classList.remove('open');

    if (subtab) {
      const container = $(`#tab-${tab}`);
      container.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === subtab));
      container.querySelectorAll('.subtab-panel').forEach((p) => p.classList.toggle('active', p.id === `subtab-${subtab}`));
    }

    if (tab === 'texts') loadTextsTab();
    if (tab === 'roles') loadRolesTab();
    if (tab === 'records') loadRecordsTab();
  }

  $$('.nav-item').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  $$('.subtabs').forEach((bar) => {
    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('.subtab');
      if (!btn) return;
      const panel = bar.closest('.tab-panel');
      panel.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b === btn));
      panel.querySelectorAll('.subtab-panel').forEach((p) => p.classList.toggle('active', p.id === `subtab-${btn.dataset.subtab}`));
      if (btn.dataset.subtab === 'editmsg') loadBotMessagesForSelectedChannel();
    });
  });

  $('#mobile-open').addEventListener('click', () => $('#sidebar').classList.add('open'));
  $('#mobile-close').addEventListener('click', () => $('#sidebar').classList.remove('open'));
  $('#refresh-btn').addEventListener('click', () => loadGuildData(true));

  $$('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.jump, btn.dataset.subtab || null);
      if (btn.dataset.channelKey) {
        const match = state.channels.find((c) => c.key === btn.dataset.channelKey);
        if (match) {
          $('#ann-channel').value = match.id;
          updateAnnouncementPreview();
        }
      }
    });
  });

  /* ---------------------------------------------------------------------- */
  /* Sunucu Yükleme & Komuta Özeti                                          */
  /* ---------------------------------------------------------------------- */

  async function bootPanel() {
    try {
      state.guilds = await api('/api/guilds');
      const select = $('#guild-select');
      select.innerHTML = '';
      if (state.guilds.length === 0) {
        select.innerHTML = '<option value="">Bot hiçbir sunucuda değil</option>';
        return;
      }
      for (const g of state.guilds) {
        const opt = document.createElement('option');
        opt.value = g.id;
        opt.textContent = `${g.name} (${g.memberCount} üye)`;
        select.appendChild(opt);
      }
      // Varsayılan olarak SQUAD TÜRK KENEŞİ varsa onu seç
      const mainGuild = state.guilds.find((g) => g.name.toUpperCase().includes('KENEŞİ')) || state.guilds[0];
      state.guildId = mainGuild.id;
      select.value = state.guildId;
      await loadGuildData();
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  $('#guild-select').addEventListener('change', async (e) => {
    state.guildId = e.target.value;
    await loadGuildData();
  });

  async function loadGuildData(showToast = false) {
    if (!state.guildId) return;
    try {
      const [overview, channels, roles] = await Promise.all([
        api(`/api/guilds/${state.guildId}/overview`),
        api(`/api/guilds/${state.guildId}/channels`),
        api(`/api/guilds/${state.guildId}/roles`),
      ]);
      state.overview = overview;
      state.channels = channels;
      state.roles = roles;

      renderSidebarBot(overview);
      renderOverview(overview);
      populateChannelSelects(channels);
      populateRoleSelects(roles);
      populateAssetSelect(overview.assets.allFiles || []);
      updateAnnouncementPreview();

      if (state.activeTab === 'texts') await loadTextsTab();
      if (state.activeTab === 'roles') await loadRolesTab();
      if (state.activeTab === 'records') await loadRecordsTab();
      if (showToast) toast('Sunucu verileri güncellendi.');
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  function renderSidebarBot(ov) {
    $('#bot-tag').textContent = ov.bot.tag;
    $('#bot-ping').textContent = `${ov.bot.pingMs} ms • ${formatUptime(ov.bot.uptimeSec)}`;
    $('#prev-bot-name').textContent = ov.bot.tag.split('#')[0];
    if (ov.bot.avatarUrl) {
      $('#prev-avatar').innerHTML = `<img src="${escapeHtml(ov.bot.avatarUrl)}" alt="Bot" />`;
    }
  }

  function renderOverview(ov) {
    const ratingStr = ov.stats.avgRating ? `${ov.stats.avgRating} / 5 (${ov.stats.ratingCount} oy)` : 'Henüz oy yok';
    const cards = [
      { label: 'Toplam Üye', val: ov.guild.memberCount, sub: `${ov.guild.roleCount} yönetilebilir rol` },
      { label: 'Kanallar', val: ov.guild.textChannelCount + ov.guild.voiceChannelCount, sub: `${ov.guild.textChannelCount} metin • ${ov.guild.voiceChannelCount} ses` },
      { label: 'Ortak Ban', val: ov.stats.totalBans, sub: '#halka-acik-ban-listesi' },
      { label: 'Destek Talepleri', val: `${ov.stats.openTickets} açık`, sub: `${ov.stats.closedTickets} kapalı • ⭐ ${ratingStr}` },
      { label: 'Bekleyen 5/5 Karar', val: ov.stats.pendingProposals, sub: 'Kurucu Heyet sandığı' },
    ];
    $('#overview-stats').innerHTML = cards
      .map(
        (c) => `
      <div class="stat-card">
        <div class="stat-label">${escapeHtml(c.label)}</div>
        <div class="stat-val">${escapeHtml(c.val)}</div>
        <div class="stat-sub">${escapeHtml(c.sub)}</div>
      </div>`,
      )
      .join('');

    $('#overview-uptime').textContent = formatUptime(ov.bot.uptimeSec);

    const files = ov.assets.allFiles || [];
    const assetHtml = files.length
      ? files.map((f) => `<span class="tag tag-gold mono">${escapeHtml(f)}</span>`).join(' ')
      : '<span class="muted">assets/ klasörü boş — logo ve afişleri ekleyince otomatik algılanır.</span>';

    const keyList = Object.entries(ov.keyChannels || {})
      .map(([k, ch]) => `<span class="tag mono">#${escapeHtml(ch.name)}</span>`)
      .join(' ');

    $('#overview-assets').innerHTML = `
      <div><span class="micro-label">Algılanan Görseller (assets/)</span><div class="row-gap">${assetHtml}</div></div>
      <div><span class="micro-label">Bağlı Keneş Kanalları</span><div class="row-gap">${keyList || '<span class="muted">Kurulum bekleniyor</span>'}</div></div>
    `;
  }

  $('#quick-refresh-ticket').addEventListener('click', async () => {
    if (!state.guildId) return;
    try {
      await api(`/api/guilds/${state.guildId}/ticket-panel/refresh`, { method: 'POST' });
      toast('Destek paneli (#destek-ve-basvuru) yenilendi.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  function populateChannelSelects(channels) {
    const grouped = new Map();
    for (const ch of channels) {
      if (!grouped.has(ch.categoryName)) grouped.set(ch.categoryName, []);
      grouped.get(ch.categoryName).push(ch);
    }

    const buildOptions = (selectEl, preserveVal) => {
      const prev = preserveVal || selectEl.value;
      selectEl.innerHTML = '';
      for (const [cat, list] of grouped) {
        const og = document.createElement('optgroup');
        og.label = cat;
        for (const ch of list) {
          const opt = document.createElement('option');
          opt.value = ch.id;
          opt.textContent = `#${ch.name}${ch.isProtected ? ' 🛡️' : ''}`;
          og.appendChild(opt);
        }
        selectEl.appendChild(og);
      }
      if (prev && channels.some((c) => c.id === prev)) selectEl.value = prev;
    };

    const defaultAnn = channels.find((c) => c.key === 'duyuru')?.id || channels[0]?.id || '';
    buildOptions($('#ann-channel'), $('#ann-channel').value || defaultAnn);
    buildOptions($('#editmsg-channel'), $('#editmsg-channel').value || defaultAnn);

    // Hızlı kanal butonları (Duyuru, Takvim, Genel Sohbet, Tüzük)
    const quickKeys = [
      { key: 'duyuru', label: '📯 Duyurular' },
      { key: 'takvim', label: '🗓️ Etkinlik Takvimi' },
      { key: 'genelSohbet', label: '💬 Genel Sohbet' },
    ];
    const pillsRoot = $('#announce-quick-channels');
    pillsRoot.innerHTML = '';
    for (const q of quickKeys) {
      const ch = channels.find((c) => c.key === q.key);
      if (!ch) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pill';
      b.textContent = `${q.label} (#${ch.name})`;
      b.addEventListener('click', () => {
        $('#ann-channel').value = ch.id;
        updateAnnouncementPreview();
      });
      pillsRoot.appendChild(b);
    }
  }

  function populateRoleSelects(roles) {
    const pingSel = $('#ann-ping-role');
    const filterSel = $('#member-role-filter');
    const prevPing = pingSel.value;
    const prevFilter = filterSel.value;

    pingSel.innerHTML = '';
    filterSel.innerHTML = '<option value="">Tüm Üyeler</option>';

    for (const r of roles) {
      const o1 = document.createElement('option');
      o1.value = r.id;
      o1.textContent = `${r.name} (${r.memberCount})`;
      pingSel.appendChild(o1);

      const o2 = document.createElement('option');
      o2.value = r.id;
      o2.textContent = `${r.name} (${r.memberCount})`;
      filterSel.appendChild(o2);
    }
    if (prevPing) pingSel.value = prevPing;
    if (prevFilter) filterSel.value = prevFilter;
  }

  function populateAssetSelect(files) {
    const sel = $('#ann-local-asset');
    sel.innerHTML = '<option value="">Seçilmedi</option>';
    for (const f of files) {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f;
      sel.appendChild(opt);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* 2) DUYURU & MESAJ GÖNDER + CANLI ÖNİZLEME                              */
  /* ---------------------------------------------------------------------- */

  $$('.swatch').forEach((s) => {
    s.style.background = s.dataset.color;
    s.addEventListener('click', () => {
      $('#ann-color').value = s.dataset.color;
      updateAnnouncementPreview();
    });
  });

  function updateAnnouncementPreview() {
    const mode = $('#ann-mode').value;
    const ch = state.channels.find((c) => c.id === $('#ann-channel').value);
    const title = $('#ann-title').value.trim();
    const content = $('#ann-content').value;
    const color = $('#ann-color').value;
    const pingMode = $('#ann-ping').value;

    $('#ann-embed-fields').classList.toggle('hidden', mode !== 'embed');
    $('#ann-asset-row').classList.toggle('hidden', mode !== 'embed');
    $('#ann-ping-role-wrap').classList.toggle('hidden', pingMode !== 'role');

    const maxLen = mode === 'plain' ? 2000 : 4000;
    $('#ann-char-count').textContent = `${content.length} / ${maxLen}`;
    $('#prev-channel').textContent = ch ? `#${ch.name}` : '#kanal';

    const pingEl = $('#prev-ping');
    if (pingMode === 'everyone') {
      pingEl.textContent = '@everyone';
      pingEl.classList.remove('hidden');
    } else if (pingMode === 'here') {
      pingEl.textContent = '@here';
      pingEl.classList.remove('hidden');
    } else if (pingMode === 'role') {
      const role = state.roles.find((r) => r.id === $('#ann-ping-role').value);
      pingEl.textContent = role ? `@${role.name}` : '@rol';
      pingEl.classList.remove('hidden');
    } else {
      pingEl.classList.add('hidden');
    }

    if (mode === 'plain') {
      $('#prev-embed').classList.add('hidden');
      $('#prev-plain').classList.remove('hidden');
      $('#prev-plain').innerHTML = formatDiscordLite(content || 'Düz mesaj önizlemesi…');
    } else {
      $('#prev-plain').classList.add('hidden');
      $('#prev-embed').classList.remove('hidden');
      $('#prev-embed').style.borderLeftColor = color;
      $('#prev-embed-title').textContent = title;
      $('#prev-embed-title').classList.toggle('hidden', !title);
      $('#prev-embed-desc').innerHTML = formatDiscordLite(content || 'Mesaj metniniz burada canlı olarak görünür…');
    }

    const vid = $('#ann-video').files?.[0];
    const chip = $('#prev-video-chip');
    if (vid) {
      chip.textContent = `🎬 Ekli Video: ${vid.name} (${(vid.size / (1024 * 1024)).toFixed(2)} MB)`;
      chip.classList.remove('hidden');
    } else {
      chip.classList.add('hidden');
    }
  }

  ['ann-channel', 'ann-mode', 'ann-title', 'ann-content', 'ann-color', 'ann-ping', 'ann-ping-role', 'ann-video'].forEach((id) => {
    $(`#${id}`).addEventListener('input', updateAnnouncementPreview);
    $(`#${id}`).addEventListener('change', updateAnnouncementPreview);
  });

  $('#ann-image').addEventListener('change', () => {
    if (state.imagePreviewUrl) URL.revokeObjectURL(state.imagePreviewUrl);
    const file = $('#ann-image').files?.[0];
    const imgEl = $('#prev-embed-img');
    if (file) {
      state.imagePreviewUrl = URL.createObjectURL(file);
      imgEl.src = state.imagePreviewUrl;
      imgEl.classList.remove('hidden');
    } else {
      state.imagePreviewUrl = null;
      imgEl.classList.add('hidden');
    }
  });

  $('#ann-reset').addEventListener('click', () => {
    $('#announce-form').reset();
    $('#ann-color').value = '#C9A227';
    $('#ann-logo').checked = true;
    $('#prev-embed-img').classList.add('hidden');
    updateAnnouncementPreview();
  });

  $('#announce-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.guildId) return;
    const btn = $('#ann-submit');
    const content = $('#ann-content').value.trim();
    if (!content) {
      $('#ann-content-error').textContent = 'Mesaj metni boş bırakılamaz.';
      return;
    }
    $('#ann-content-error').textContent = '';

    const fd = new FormData();
    fd.append('channelId', $('#ann-channel').value);
    fd.append('mode', $('#ann-mode').value);
    fd.append('title', $('#ann-title').value.trim());
    fd.append('content', content);
    fd.append('color', $('#ann-color').value);
    fd.append('pingMode', $('#ann-ping').value);
    fd.append('pingRoleId', $('#ann-ping-role').value || '');
    fd.append('useKenesLogo', String($('#ann-logo').checked));
    fd.append('useDefaultBanner', String($('#ann-banner').checked));
    fd.append('localAssetName', $('#ann-local-asset').value || '');

    const img = $('#ann-image').files?.[0];
    const vid = $('#ann-video').files?.[0];
    if (img) fd.append('image', img);
    if (vid) fd.append('video', vid);

    btn.disabled = true;
    btn.textContent = 'Gönderiliyor…';
    try {
      const res = await api(`/api/guilds/${state.guildId}/messages`, { method: 'POST', body: fd });
      toast(`Mesaj #${res.channelName} kanalına yayınlandı.`);
      $('#ann-content').value = '';
      $('#ann-title').value = '';
      $('#ann-image').value = '';
      $('#ann-video').value = '';
      $('#prev-embed-img').classList.add('hidden');
      updateAnnouncementPreview();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Kanala Yayınla';
    }
  });

  /* ---------------------------------------------------------------------- */
  /* 3) METİNLERİ DÜZENLE (Tüzük, İlkeler, Mevcut Bot Mesajı)               */
  /* ---------------------------------------------------------------------- */

  async function loadTextsTab() {
    if (!state.guildId) return;
    try {
      const [charter, principles] = await Promise.all([
        api(`/api/guilds/${state.guildId}/charter`),
        api(`/api/guilds/${state.guildId}/principles`),
      ]);
      $('#charter-title').value = charter.title;
      $('#charter-body').value = charter.body;
      $('#charter-badge').textContent = charter.isCustomBody ? 'Özel Metin' : 'Standart Yapı';

      state.principles = principles.sections || [];
      renderPrinciplesEditor();
      await loadBotMessagesForSelectedChannel();
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  $('#charter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.guildId) return;
    try {
      const res = await api(`/api/guilds/${state.guildId}/charter`, {
        method: 'PUT',
        body: JSON.stringify({
          title: $('#charter-title').value.trim(),
          body: $('#charter-body').value.trim(),
          resetToDefault: false,
        }),
      });
      $('#charter-badge').textContent = res.isCustomBody ? 'Özel Metin' : 'Standart Yapı';
      toast('Keneş Tüzüğü güncellendi ve sabitlendi.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('#charter-reset-btn').addEventListener('click', async () => {
    if (!state.guildId || !confirm('Keneş Tüzüğü varsayılan standart metne sıfırlansın mı?')) return;
    try {
      const res = await api(`/api/guilds/${state.guildId}/charter`, {
        method: 'PUT',
        body: JSON.stringify({ title: 'Varsayılan', body: '', resetToDefault: true }),
      });
      $('#charter-title').value = res.title;
      $('#charter-body').value = res.body;
      $('#charter-badge').textContent = 'Standart Yapı';
      toast('Varsayılan Keneş Tüzüğü yeniden yayınlandı.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  function renderPrinciplesEditor() {
    const root = $('#principles-list');
    root.innerHTML = '';
    state.principles.forEach((sec, idx) => {
      const card = document.createElement('div');
      card.className = 'section-card';
      card.innerHTML = `
        <div class="card-head">
          <h4>Bölüm ${idx + 1}</h4>
          <div class="row-gap">
            <input type="color" class="sec-color" value="${escapeHtml(sec.color || '#C9A227')}" />
            <button type="button" class="btn btn-ghost btn-sm sec-del" ${state.principles.length <= 1 ? 'disabled' : ''}>Sil</button>
          </div>
        </div>
        <div class="field">
          <label>Bölüm Başlığı</label>
          <input type="text" class="sec-title" maxlength="256" value="${escapeHtml(sec.title)}" />
        </div>
        <div class="field">
          <label>Bölüm Metni</label>
          <textarea class="sec-desc" rows="7" maxlength="3900">${escapeHtml(sec.description)}</textarea>
        </div>
      `;
      card.querySelector('.sec-title').addEventListener('input', (e) => {
        state.principles[idx].title = e.target.value;
      });
      card.querySelector('.sec-desc').addEventListener('input', (e) => {
        state.principles[idx].description = e.target.value;
      });
      card.querySelector('.sec-color').addEventListener('input', (e) => {
        state.principles[idx].color = e.target.value;
      });
      card.querySelector('.sec-del').addEventListener('click', () => {
        state.principles.splice(idx, 1);
        renderPrinciplesEditor();
      });
      root.appendChild(card);
    });
  }

  $('#principles-add-btn').addEventListener('click', () => {
    if (state.principles.length >= 6) {
      toast('En fazla 6 bölüm ekleyebilirsiniz.', 'err');
      return;
    }
    state.principles.push({ title: `Yeni Bölüm ${state.principles.length + 1}`, description: '', color: '#C9A227' });
    renderPrinciplesEditor();
  });

  $('#principles-save-btn').addEventListener('click', async () => {
    if (!state.guildId) return;
    try {
      await api(`/api/guilds/${state.guildId}/principles`, {
        method: 'PUT',
        body: JSON.stringify({ sections: state.principles, resetToDefault: false }),
      });
      toast('#ilkeler-ve-calisma-mantigi güncellendi ve yayınlandı.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('#principles-reset-btn').addEventListener('click', async () => {
    if (!state.guildId || !confirm('İlkeler ve Çalışma Mantığı varsayılan 4 bölümlük resmi metne sıfırlansın mı?')) return;
    try {
      const res = await api(`/api/guilds/${state.guildId}/principles`, {
        method: 'PUT',
        body: JSON.stringify({ resetToDefault: true }),
      });
      state.principles = res.sections;
      renderPrinciplesEditor();
      toast('Varsayılan 4 bölümlük İlkeler ve Çalışma Mantığı yayınlandı.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Mevcut bot mesajlarını listele ve düzenle
  $('#editmsg-channel').addEventListener('change', loadBotMessagesForSelectedChannel);
  $('#editmsg-mode').addEventListener('change', () => {
    const isEmbed = $('#editmsg-mode').value === 'embed';
    $('#editmsg-title-wrap').classList.toggle('hidden', !isEmbed);
    $('#editmsg-color-wrap').classList.toggle('hidden', !isEmbed);
  });

  async function loadBotMessagesForSelectedChannel() {
    const channelId = $('#editmsg-channel').value;
    const listRoot = $('#editmsg-list');
    if (!state.guildId || !channelId) return;
    listRoot.innerHTML = '<span class="muted">Mesajlar yükleniyor…</span>';
    try {
      state.botMessages = await api(`/api/guilds/${state.guildId}/channels/${channelId}/messages`);
      if (state.botMessages.length === 0) {
        listRoot.innerHTML = '<span class="muted">Bu kanalda botun gönderdiği mesaj bulunamadı.</span>';
        return;
      }
      listRoot.innerHTML = '';
      for (const m of state.botMessages) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'msg-item';
        const heading = m.embedTitle || (m.hasEmbed ? '(Başlıksız Embed)' : '(Düz Mesaj)');
        const snippet = m.embedDescription || m.plainContent || '—';
        btn.innerHTML = `
          <div class="msg-item-title">${m.pinned ? '📌 ' : ''}${escapeHtml(heading)}</div>
          <div class="msg-item-snippet">${escapeHtml(snippet)}</div>
          <div class="mono muted" style="font-size:11px;margin-top:4px">${formatDate(m.createdAt)} • ID: ${m.id}</div>
        `;
        btn.addEventListener('click', () => {
          $$('.msg-item').forEach((x) => x.classList.remove('active'));
          btn.classList.add('active');
          $('#editmsg-id').value = m.id;
          $('#editmsg-id-label').textContent = `ID: ${m.id}`;
          const mode = m.hasEmbed ? 'embed' : 'plain';
          $('#editmsg-mode').value = mode;
          $('#editmsg-title-wrap').classList.toggle('hidden', mode !== 'embed');
          $('#editmsg-color-wrap').classList.toggle('hidden', mode !== 'embed');
          $('#editmsg-title').value = m.embedTitle;
          $('#editmsg-color').value = m.embedColor || '#C9A227';
          $('#editmsg-content').value = mode === 'embed' ? m.embedDescription : m.plainContent;
          $('#editmsg-submit').disabled = false;
        });
        listRoot.appendChild(btn);
      }
    } catch (err) {
      listRoot.innerHTML = `<span class="field-error">${escapeHtml(err.message)}</span>`;
    }
  }

  $('#editmsg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const messageId = $('#editmsg-id').value;
    if (!state.guildId || !messageId) return;
    const btn = $('#editmsg-submit');
    btn.disabled = true;
    try {
      await api(`/api/guilds/${state.guildId}/messages`, {
        method: 'PATCH',
        body: JSON.stringify({
          channelId: $('#editmsg-channel').value,
          messageId,
          mode: $('#editmsg-mode').value,
          title: $('#editmsg-title').value.trim(),
          content: $('#editmsg-content').value.trim(),
          color: $('#editmsg-color').value,
        }),
      });
      toast('Bot mesajı Discord üzerinde canlı güncellendi.');
      await loadBotMessagesForSelectedChannel();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------------------------------------------------------------------- */
  /* 4) ROLLER & ÜYELER                                                     */
  /* ---------------------------------------------------------------------- */

  let memberSearchTimer = null;
  $('#member-search').addEventListener('input', () => {
    clearTimeout(memberSearchTimer);
    memberSearchTimer = setTimeout(loadMembers, 240);
  });
  $('#member-role-filter').addEventListener('change', loadMembers);

  async function loadRolesTab() {
    if (!state.guildId) return;
    renderRolesList();
    await loadMembers();
  }

  function renderRolesList() {
    const root = $('#roles-list');
    root.innerHTML = '';
    for (const r of state.roles) {
      const row = document.createElement('div');
      row.className = 'role-row';
      const auditTag = r.hasForbiddenPerms
        ? '<span class="tag tag-danger">⚠️ Kritik Yetki</span>'
        : '<span class="tag tag-ok">Güvenli</span>';
      row.innerHTML = `
        <div class="row-gap" style="min-width:0">
          <span class="role-dot" style="background:${escapeHtml(r.color)}"></span>
          <div style="min-width:0">
            <strong>${escapeHtml(r.name)}</strong>
            <div class="mono muted" style="font-size:11px">${r.memberCount} üye • ${r.id}</div>
          </div>
        </div>
        <div class="row-gap">
          ${auditTag}
          ${r.editable && !r.managed ? '<button type="button" class="btn btn-secondary btn-sm role-edit-btn">Düzenle</button>' : '<span class="tag">Kilitli</span>'}
        </div>
      `;
      const editBtn = row.querySelector('.role-edit-btn');
      if (editBtn) {
        editBtn.addEventListener('click', () => {
          $('#role-edit-form').classList.remove('hidden');
          $('#role-edit-heading').textContent = `Düzenle: ${r.name}`;
          $('#role-edit-id').value = r.id;
          $('#role-edit-name').value = r.name;
          $('#role-edit-color').value = r.color;
          $('#role-edit-hoist').checked = r.hoist;
          $('#role-edit-mention').checked = r.mentionable;
          $('#role-edit-form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      root.appendChild(row);
    }
  }

  $('#role-edit-close').addEventListener('click', () => $('#role-edit-form').classList.add('hidden'));

  $('#role-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const roleId = $('#role-edit-id').value;
    if (!state.guildId || !roleId) return;
    try {
      await api(`/api/guilds/${state.guildId}/roles/${roleId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: $('#role-edit-name').value.trim(),
          color: $('#role-edit-color').value,
          hoist: $('#role-edit-hoist').checked,
          mentionable: $('#role-edit-mention').checked,
        }),
      });
      toast('Rol güncellendi.');
      $('#role-edit-form').classList.add('hidden');
      state.roles = await api(`/api/guilds/${state.guildId}/roles`);
      populateRoleSelects(state.roles);
      renderRolesList();
      await loadMembers();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  async function loadMembers() {
    if (!state.guildId) return;
    const q = encodeURIComponent($('#member-search').value.trim());
    const roleId = encodeURIComponent($('#member-role-filter').value);
    const root = $('#members-list');
    try {
      const data = await api(`/api/guilds/${state.guildId}/members?q=${q}&roleId=${roleId}`);
      state.members = data.items;
      $('#members-count').textContent = `${data.totalMatched} üye`;
      if (data.items.length === 0) {
        root.innerHTML = '<span class="muted">Eşleşen üye bulunamadı.</span>';
        return;
      }

      const roleMap = new Map(state.roles.map((r) => [r.id, r]));
      const editableRoles = state.roles.filter((r) => r.editable && !r.managed);
      root.innerHTML = '';

      for (const m of data.items) {
        const card = document.createElement('div');
        card.className = 'member-row';

        const assignedSet = new Set(m.roleIds);
        const chipsHtml = m.roleIds
          .map((rid) => roleMap.get(rid))
          .filter(Boolean)
          .map(
            (r) => `
            <span class="role-chip">
              <span class="role-dot" style="background:${escapeHtml(r.color)}"></span>
              <span>${escapeHtml(r.name)}</span>
              ${r.editable && !r.managed ? `<button type="button" data-remove="${r.id}" title="Rolü kaldır">×</button>` : ''}
            </span>`,
          )
          .join('');

        const addable = editableRoles.filter((r) => !assignedSet.has(r.id));
        const optionsHtml = addable.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('');

        card.innerHTML = `
          <div class="member-top">
            <div class="member-ident">
              <img class="member-avatar" src="${escapeHtml(m.avatarUrl)}" alt="" />
              <div>
                <strong>${escapeHtml(m.displayName)}</strong> ${m.isOwner ? '<span class="tag tag-gold">Sahip</span>' : ''}
                <div class="mono muted" style="font-size:11px">@${escapeHtml(m.username)} • ${m.id}</div>
              </div>
            </div>
          </div>
          <div class="member-roles">${chipsHtml || '<span class="muted" style="font-size:12px">Özel rol yok</span>'}</div>
          ${
            addable.length
              ? `<div class="member-add-row">
                   <select class="select add-role-sel">${optionsHtml}</select>
                   <button type="button" class="btn btn-secondary btn-sm add-role-btn">+ Rol Ver</button>
                 </div>`
              : ''
          }
        `;

        card.querySelectorAll('[data-remove]').forEach((btn) => {
          btn.addEventListener('click', () => mutateMemberRole(m.id, btn.dataset.remove, 'remove'));
        });
        const addBtn = card.querySelector('.add-role-btn');
        if (addBtn) {
          addBtn.addEventListener('click', () => {
            const rid = card.querySelector('.add-role-sel').value;
            if (rid) mutateMemberRole(m.id, rid, 'add');
          });
        }
        root.appendChild(card);
      }
    } catch (err) {
      root.innerHTML = `<span class="field-error">${escapeHtml(err.message)}</span>`;
    }
  }

  async function mutateMemberRole(memberId, roleId, action) {
    if (!state.guildId) return;
    try {
      await api(`/api/guilds/${state.guildId}/members/${memberId}/roles`, {
        method: 'POST',
        body: JSON.stringify({ roleId, action }),
      });
      toast(action === 'add' ? 'Rol üyeye verildi.' : 'Rol üyeden alındı.');
      state.roles = await api(`/api/guilds/${state.guildId}/roles`);
      renderRolesList();
      await loadMembers();
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  /* ---------------------------------------------------------------------- */
  /* 5) ORTAK BAN, TICKET VE 5/5 OYLAMALAR                                  */
  /* ---------------------------------------------------------------------- */

  async function loadRecordsTab() {
    if (!state.guildId) return;
    try {
      const [bans, tickets, proposals] = await Promise.all([
        api(`/api/guilds/${state.guildId}/bans`),
        api(`/api/guilds/${state.guildId}/tickets`),
        api(`/api/guilds/${state.guildId}/proposals`),
      ]);
      renderBans(bans);
      renderTickets(tickets);
      renderProposals(proposals);
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  function renderBans(bans) {
    $('#bans-count').textContent = `${bans.length} kayıt`;
    const root = $('#bans-list');
    if (bans.length === 0) {
      root.innerHTML = '<span class="muted">Henüz ortak ban kaydı yok.</span>';
      return;
    }
    root.innerHTML = '';
    for (const b of bans) {
      const item = document.createElement('div');
      item.className = 'record-item';
      item.innerHTML = `
        <div class="record-top">
          <strong>#${b.id} • ${escapeHtml(b.player_name)}</strong>
          <div class="row-gap">
            <span class="tag tag-danger mono">${escapeHtml(b.steam_id64)}</span>
            <button type="button" class="btn btn-ghost btn-sm ban-del">Kaydı Sil</button>
          </div>
        </div>
        <div>${escapeHtml(b.reason)}</div>
        <div class="muted" style="font-size:12px">
          <a href="${escapeHtml(b.evidence_url)}" target="_blank" rel="noopener noreferrer">Kanıt Linki ↗</a>
          ${b.evidence_video ? ` • 🎬 ${escapeHtml(b.evidence_video)}` : ''}
          • ${formatDate(b.created_at)}
        </div>
      `;
      item.querySelector('.ban-del').addEventListener('click', async () => {
        if (!confirm(`#${b.id} (${b.player_name}) ban kaydı veritabanından silinsin mi?`)) return;
        try {
          await api(`/api/guilds/${state.guildId}/bans/${b.id}`, { method: 'DELETE' });
          toast(`Ban kaydı #${b.id} silindi.`);
          await loadRecordsTab();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
      root.appendChild(item);
    }
  }

  $('#ban-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.guildId) return;
    const fd = new FormData();
    fd.append('playerName', $('#ban-player').value.trim());
    fd.append('steamId64', $('#ban-steam').value.trim());
    fd.append('reason', $('#ban-reason').value.trim());
    fd.append('evidenceUrl', $('#ban-evidence').value.trim());
    const img = $('#ban-image').files?.[0];
    const vid = $('#ban-video').files?.[0];
    if (img) fd.append('image', img);
    if (vid) fd.append('video', vid);

    try {
      const res = await api(`/api/guilds/${state.guildId}/bans`, { method: 'POST', body: fd });
      toast(`Ortak ban #${res.record.id} yayınlandı.`);
      $('#ban-form').reset();
      await loadRecordsTab();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  function renderTickets(tickets) {
    $('#tickets-count').textContent = `${tickets.length} talep`;
    const root = $('#tickets-list');
    if (tickets.length === 0) {
      root.innerHTML = '<span class="muted">Henüz destek talebi kaydı yok.</span>';
      return;
    }
    root.innerHTML = tickets
      .map((t) => {
        const badge = t.status === 'OPEN' ? '<span class="tag tag-ok">AÇIK</span>' : '<span class="tag">KAPALI</span>';
        const stars = t.rating ? `<span class="tag tag-gold">${'⭐'.repeat(t.rating)} (${t.rating}/5)</span>` : '';
        return `
          <div class="record-item">
            <div class="record-top">
              <strong>Talep #${String(t.id).padStart(4, '0')} • ${escapeHtml(t.type)}</strong>
              <div class="row-gap">${badge}${stars}</div>
            </div>
            <div class="mono muted" style="font-size:12px">
              Açan ID: ${escapeHtml(t.user_id)} • Açılış: ${formatDate(t.created_at)}
              ${t.closed_at ? ` • Kapanış: ${formatDate(t.closed_at)}` : ''}
            </div>
          </div>`;
      })
      .join('');
  }

  function renderProposals(proposals) {
    $('#proposals-count').textContent = `${proposals.length} öneri`;
    const root = $('#proposals-list');
    if (proposals.length === 0) {
      root.innerHTML = '<span class="muted">Henüz 5/5 öneri kaydı yok.</span>';
      return;
    }
    root.innerHTML = proposals
      .map((p) => {
        const statusTag =
          p.status === 'approved'
            ? '<span class="tag tag-ok">✅ 5/5 KABUL</span>'
            : p.status === 'vetoed'
              ? '<span class="tag tag-danger">⛔ VETO</span>'
              : '<span class="tag tag-gold">⏳ OYLAMADA</span>';
        const votesStr = (p.votes || [])
          .map((v) => `${v.vote === 'approve' ? '✅' : '⛔'} ${v.founder_key.toUpperCase()}`)
          .join(' • ');
        return `
          <div class="record-item">
            <div class="record-top">
              <strong>Öneri #${p.id} • ${escapeHtml(p.title)}</strong>
              ${statusTag}
            </div>
            <div class="muted">${escapeHtml(p.description.slice(0, 220))}</div>
            <div class="mono muted" style="font-size:12px">Oylar: ${votesStr || 'Henüz oy yok'} • ${formatDate(p.created_at)}</div>
          </div>`;
      })
      .join('');
  }

  /* ---------------------------------------------------------------------- */
  /* Başlangıç: mevcut HttpOnly refresh çerezi varsa sessiz giriş dene      */
  /* ---------------------------------------------------------------------- */

  (async function init() {
    const ok = await refreshSession();
    if (ok) {
      showApp();
      await bootPanel();
    } else {
      showLogin('');
    }
  })();
})();
