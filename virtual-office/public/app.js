// Frontend controller for MIA Virtual AI Customer Support HQ
// Hardened: Mandatory Auth (K1), CSRF Token Header (S1), Zero Inline Handlers & Full Escaping (K4)

const state = {
  authenticated: false,
  currentUser: '',
  csrfToken: '',
  pollTimer: null,
  activeTab: 'office',
  chatMode: 'agent', // 'agent' | 'whatsapp'
  selectedAgentId: 'mia',
  selectedSessionId: '',
  agents: [],
  sessions: [],
  agentHistories: {
    mia: [],
    raka: [],
    dina: [],
    budi: [],
    sari: []
  },
  office: null
};

const els = {
  loginOverlay: document.getElementById('loginOverlay'),
  loginForm: document.getElementById('loginForm'),
  loginUser: document.getElementById('loginUser'),
  loginPass: document.getElementById('loginPass'),
  loginError: document.getElementById('loginError'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  logoutLabel: document.getElementById('logoutLabel'),
  brandLogo: document.getElementById('brandLogo'),
  metricMessages: document.getElementById('metricMessages'),
  metricEscalations: document.getElementById('metricEscalations'),
  escalationPill: document.getElementById('escalationPill'),
  headerAvatar: document.getElementById('headerAvatar'),
  headerAgentName: document.getElementById('headerAgentName'),
  headerAgentRole: document.getElementById('headerAgentRole'),
  navChatCount: document.getElementById('navChatCount'),
  navEscCount: document.getElementById('navEscCount'),
  navTicketCount: document.getElementById('navTicketCount'),
  hudKpiTitle: document.getElementById('hudKpiTitle'),
  hudKpiSummary: document.getElementById('hudKpiSummary'),
  energyValue: document.getElementById('energyValue'),
  energyBar: document.getElementById('energyBar'),
  workingAgentsValue: document.getElementById('workingAgentsValue'),
  openKpiTabBtn: document.getElementById('openKpiTabBtn'),
  kpiList: document.getElementById('kpiList'),
  kpiFilterSelect: document.getElementById('kpiFilterSelect'),
  refreshKpiBtn: document.getElementById('refreshKpiBtn'),
  modelBadge: document.getElementById('modelBadge'),
  agentsGrid: document.getElementById('agentsGrid'),
  sessionsList: document.getElementById('sessionsList'),
  escalationsList: document.getElementById('escalationsList'),
  kbEditor: document.getElementById('kbEditor'),
  kbSaveStatus: document.getElementById('kbSaveStatus'),
  analyticsCards: document.getElementById('analyticsCards'),
  activityFeed: document.getElementById('activityFeed'),
  chatCategoryFilter: document.getElementById('chatCategoryFilter'),
  analyticsCategoryFilter: document.getElementById('analyticsCategoryFilter'),
  waSessionBar: document.getElementById('waSessionBar'),
  waSessionSelect: document.getElementById('waSessionSelect'),
  togglePauseBtn: document.getElementById('togglePauseBtn'),
  chatMessages: document.getElementById('chatMessages'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  chatModeHint: document.getElementById('chatModeHint'),
  sendBtn: document.getElementById('sendBtn')
};

// K4: Escape ALL 5 HTML-sensitive characters including single & double quotes
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderCategoryBadge(cat) {
  if (!cat) return '';
  const map = {
    bug: '🐛 BUG',
    nanya_data: '📊 DATA',
    human_error: '🙋 HUMAN ERROR',
    umum: '💬 UMUM'
  };
  const safeCat = ['bug', 'nanya_data', 'human_error', 'umum'].includes(cat) ? cat : 'umum';
  const label = map[safeCat] || escapeHtml(String(cat).toUpperCase());
  return `<span class="cat-pill ${safeCat}">${label}</span>`;
}

// ============================================================================
// AUTHENTICATED & CSRF-PROTECTED FETCH WRAPPER (K1, S1)
// ============================================================================
function showLoginOverlay(message = '') {
  state.authenticated = false;
  state.csrfToken = '';
  state.currentUser = '';
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
  if (els.loginError) els.loginError.textContent = message;
  if (els.loginOverlay) els.loginOverlay.classList.remove('hidden');
  if (els.loginPass) els.loginPass.value = '';
  if (els.loginUser) els.loginUser.focus();
}

function onAuthenticated(user, csrfToken) {
  state.authenticated = true;
  state.currentUser = user || 'admin';
  state.csrfToken = csrfToken || '';
  if (els.logoutLabel) els.logoutLabel.textContent = `Log Out (${state.currentUser})`;
  if (els.loginError) els.loginError.textContent = '';
  if (els.loginOverlay) els.loginOverlay.classList.add('hidden');

  loadState();
  loadSessions();

  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (!state.authenticated) return;
    loadState();
    if (state.chatMode === 'whatsapp' && state.selectedSessionId) {
      loadSessionMessages(state.selectedSessionId);
    } else if (state.activeTab === 'chats' || state.activeTab === 'escalations') {
      loadSessions();
    } else if (state.activeTab === 'tickets') {
      loadTickets();
    }
  }, 3000);
}

async function apiFetch(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const headers = Object.assign({}, options.headers || {});
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && state.csrfToken) {
    headers['X-CSRF-Token'] = state.csrfToken;
  }
  const res = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'same-origin'
  });
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    showLoginOverlay('Sesi login berakhir. Silakan masuk kembali.');
  }
  return res;
}

async function checkAuth() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({ authenticated: false }));
    if (data.authenticated) {
      onAuthenticated(data.user, data.csrfToken);
    } else {
      showLoginOverlay('');
    }
  } catch {
    showLoginOverlay('Tidak dapat terhubung ke server MIA HQ.');
  }
}

if (els.loginForm) {
  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = (els.loginUser?.value || '').trim();
    const password = els.loginPass?.value || '';
    if (!username || !password) return;

    els.loginSubmitBtn.disabled = true;
    els.loginError.textContent = 'Memverifikasi kredensial...';
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        els.loginError.textContent = data.error || 'Login gagal.';
        return;
      }
      onAuthenticated(data.user, data.csrfToken);
    } catch {
      els.loginError.textContent = 'Gagal menghubungi server.';
    } finally {
      els.loginSubmitBtn.disabled = false;
    }
  });
}

if (els.logoutBtn) {
  els.logoutBtn.addEventListener('click', async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    showLoginOverlay('Anda telah keluar dari MIA HQ.');
  });
}

// ============================================================================
// NAVIGATION & CHAT MODE
// ============================================================================
function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.nav-item[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
  if (!state.authenticated) return;
  if (tab === 'kb') loadKnowledgeBase();
  if (tab === 'chats' || tab === 'escalations') loadSessions();
  if (tab === 'tickets') loadTickets();
  if (tab === 'kpi') renderKpiBoard();
  if (tab === 'reports') loadReport();
}

document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

if (els.openKpiTabBtn) {
  els.openKpiTabBtn.addEventListener('click', () => {
    if (els.kpiFilterSelect) els.kpiFilterSelect.value = state.selectedAgentId || 'all';
    switchTab('kpi');
  });
}

if (els.kpiFilterSelect) {
  els.kpiFilterSelect.addEventListener('change', () => renderKpiBoard());
}

if (els.refreshKpiBtn) {
  els.refreshKpiBtn.addEventListener('click', () => loadState());
}

document.querySelectorAll('.mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    setChatMode(btn.dataset.mode);
  });
});

function setChatMode(mode) {
  state.chatMode = mode;
  document.querySelectorAll('.mode-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  if (mode === 'whatsapp') {
    state.lastRenderedWaSig = '';
    els.waSessionBar.classList.remove('hidden');
    els.chatInput.placeholder = 'Ketik balasan manual admin ke WhatsApp pelanggan...';
    els.chatModeHint.textContent = 'Mode: Balas Langsung ke WhatsApp (Fonnte)';
    loadSessions().then(() => {
      if (state.selectedSessionId) loadSessionMessages(state.selectedSessionId, true);
    });
  } else {
    els.waSessionBar.classList.add('hidden');
    const ag = getSelectedAgent();
    els.chatInput.placeholder = `Ketik pesan untuk ${ag.name}...`;
    els.chatModeHint.textContent = `Mode: Chat langsung dengan ${ag.name} (Claude AI)`;
    renderAgentChat();
  }
}

function getSelectedAgent() {
  return state.agents.find((a) => a.id === state.selectedAgentId) || {
    id: 'mia',
    name: 'MIA',
    role: 'Lead AI Customer Support'
  };
}

function kpiTier(score) {
  if (score >= 70) return 'high';
  if (score >= 35) return 'mid';
  return 'low';
}

function updateSelectedHudKpi(ag) {
  const kpi = ag.kpi || { score: 0, label: 'KPI', summary: 'Menunggu aktivitas...' };
  const score = Math.max(0, Math.min(100, Number(kpi.score || 0)));
  if (els.hudKpiTitle) els.hudKpiTitle.textContent = `KPI — ${ag.name} (${kpi.label})`;
  if (els.energyValue) els.energyValue.textContent = `${score}%`;
  if (els.energyBar) {
    els.energyBar.style.width = `${score}%`;
    els.energyBar.className = `energy-bar-inner ${kpiTier(score)}`;
  }
  if (els.hudKpiSummary) els.hudKpiSummary.textContent = kpi.summary || ag.bubble || '';
}

function selectAgent(agentId, skipChatRender = false) {
  state.selectedAgentId = agentId;
  if (state.office) state.office.setSelectedAgent(agentId);
  const ag = getSelectedAgent();
  els.headerAvatar.textContent = ag.name.slice(0, 1).toUpperCase();
  els.headerAgentName.textContent = ag.name;
  els.headerAgentRole.textContent = ag.role;
  updateSelectedHudKpi(ag);
  if (state.chatMode === 'agent') {
    els.chatInput.placeholder = `Ketik pesan untuk ${ag.name}...`;
    els.chatModeHint.textContent = `Mode: Chat langsung dengan ${ag.name} (Claude AI)`;
    if (!skipChatRender) renderAgentChat();
  }
}

function renderAgentChat() {
  const ag = getSelectedAgent();
  const hist = state.agentHistories[ag.id] || [];
  if (hist.length === 0) {
    els.chatMessages.innerHTML = `
      <div class="msg assistant">
        <div class="msg-sender">${escapeHtml(ag.name)} — ${escapeHtml(ag.role)}</div>
        <div class="msg-text">Halo! Saya <b>${escapeHtml(ag.name)}</b>. ${escapeHtml(ag.bubble || 'Ada yang bisa saya bantu hari ini?')}</div>
      </div>
    `;
    return;
  }

  els.chatMessages.innerHTML = hist
    .map((m) => `
      <div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
        <div class="msg-sender">${m.role === 'user' ? 'You (Admin)' : escapeHtml(ag.name)}</div>
        <div class="msg-text">${escapeHtml(m.content)}</div>
      </div>
    `)
    .join('');
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

// ============================================================================
// TELEMETRY & RENDERING (ZERO INLINE onclick — DELEGATED VIA data-action)
// ============================================================================
async function loadState() {
  if (!state.authenticated) return;
  try {
    const res = await apiFetch('/api/state');
    if (!res.ok) return;
    const data = await res.json();

    state.agents = data.agents || [];
    els.brandLogo.textContent = `${data.brand || 'MIA'} HQ`;
    els.modelBadge.textContent = `Model: ${data.model || 'claude-sonnet-4-6'}`;
    els.metricMessages.textContent = `${data.stats.messagesToday} / ${data.stats.totalMessages}`;
    els.metricEscalations.textContent = `${data.stats.activeEscalations}`;
    els.escalationPill.classList.toggle('has-alert', data.stats.activeEscalations > 0);
    state.publicBaseUrl = data.publicBaseUrl || window.location.origin;
    els.navChatCount.textContent = data.stats.totalSessions;
    els.navEscCount.textContent = data.stats.activeEscalations;
    if (els.navTicketCount) els.navTicketCount.textContent = data.stats.openTickets || 0;

    const working = data.stats.workingAgents || 0;
    const total = data.stats.totalAgents || 5;
    els.workingAgentsValue.textContent = `${working}/${total}`;

    if (state.office) state.office.updateAgents(state.agents);
    selectAgent(state.selectedAgentId, true);
    renderAgentsGrid();
    renderKpiBoard();
    renderAnalytics(data);
  } catch (err) {
    console.error('loadState error:', err);
  }
}

function renderAgentsGrid() {
  els.agentsGrid.innerHTML = state.agents
    .map((a) => {
      const kpi = a.kpi || { score: 0, summary: '' };
      const tier = kpiTier(kpi.score);
      const safeStatus = ['working', 'idle', 'alert'].includes(a.status) ? a.status : 'idle';
      return `
      <div class="agent-card ${safeStatus}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${escapeHtml(a.name)}</strong>
          <span class="status-pill ${safeStatus}">${escapeHtml(safeStatus.toUpperCase())}</span>
        </div>
        <div style="font-size:12px; color:#9aa9cf;">${escapeHtml(a.role)}</div>
        <div>
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
            <span>KPI Score</span>
            <strong style="color:#7ee3ff;">${Number(kpi.score || 0)}%</strong>
          </div>
          <div class="kpi-bar-outer"><div class="kpi-bar-inner ${tier}" style="width:${Number(kpi.score || 0)}%"></div></div>
        </div>
        <div style="font-size:12px;">💬 ${escapeHtml(kpi.summary || a.bubble)}</div>
        <div class="btn-row">
          <button type="button" class="pixel-btn small" data-action="focus-agent" data-agent-id="${escapeHtml(a.id)}">💬 Chat</button>
          <button type="button" class="pixel-btn primary small" data-action="open-agent-kpi" data-agent-id="${escapeHtml(a.id)}">🏆 Lihat KPI</button>
        </div>
      </div>`;
    })
    .join('');
}

function renderKpiBoard() {
  if (!els.kpiList) return;
  const filter = els.kpiFilterSelect ? els.kpiFilterSelect.value : 'all';
  const list = filter === 'all'
    ? state.agents
    : state.agents.filter((a) => a.id === filter);

  if (list.length === 0) {
    els.kpiList.innerHTML = '<div class="empty-state">Data KPI belum tersedia.</div>';
    return;
  }

  els.kpiList.innerHTML = list
    .map((a) => {
      const kpi = a.kpi || { score: 0, label: 'KPI', summary: '', metrics: [], activities: [] };
      const tier = kpiTier(kpi.score);
      const safeStatus = ['working', 'idle', 'alert'].includes(a.status) ? a.status : 'idle';
      const metricsHtml = (kpi.metrics || [])
        .map((m) => `
          <div class="kpi-metric-box">
            <div class="kpi-metric-label">${escapeHtml(m.label)}</div>
            <div class="kpi-metric-val">${escapeHtml(m.value)}</div>
          </div>
        `)
        .join('');

      const acts = kpi.activities || [];
      const actsHtml = acts.length > 0
        ? acts.map((act) => `
            <div class="kpi-act-item ${escapeHtml(act.badge || '')}">
              <div class="kpi-act-top">
                <span>${escapeHtml(act.title)} ${act.category ? renderCategoryBadge(act.category) : ''}</span>
                <span style="font-size:10px; color:#9aa9cf;">${escapeHtml(formatTime(act.time))}</span>
              </div>
              <div class="kpi-act-detail">${escapeHtml(act.detail)}</div>
            </div>
          `).join('')
        : '<div class="kpi-act-detail" style="padding:4px 0;">Belum ada aktivitas tercatat untuk karyawan ini.</div>';

      return `
        <div class="kpi-card ${safeStatus}">
          <div class="kpi-card-top">
            <div>
              <strong style="font-size:15px;">${escapeHtml(a.name)}</strong>
              <span style="font-size:12px; color:#9aa9cf; margin-left:6px;">${escapeHtml(a.role)}</span>
            </div>
            <div class="btn-row">
              <span class="status-pill ${safeStatus}">${escapeHtml(safeStatus.toUpperCase())}</span>
              <span class="kpi-score-badge ${tier}">${Number(kpi.score || 0)}%</span>
            </div>
          </div>

          <div class="kpi-bar-outer">
            <div class="kpi-bar-inner ${tier}" style="width:${Number(kpi.score || 0)}%"></div>
          </div>

          <div style="font-size:12px; color:#dce5ff;">${escapeHtml(kpi.summary)}</div>

          <div class="kpi-metrics-row">${metricsHtml}</div>

          <div class="kpi-activities">
            <div class="kpi-act-header">📋 Yang Sudah Dikerjakan (${acts.length} log terbaru)</div>
            ${actsHtml}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderAnalytics(data) {
  state.lastAnalyticsData = data;
  const cats = data.categories || { bug: 0, nanya_data: 0, human_error: 0, umum: 0 };

  els.analyticsCards.innerHTML = `
    <div class="stat-card" style="cursor:pointer; border-color:#ff4f6d;" data-action="filter-analytics-cat" data-cat="bug">
      <div>🐛 Bugs / Error Sistem</div>
      <div class="stat-num" style="color:#ff8ca1;">${Number(cats.bug || 0)}</div>
    </div>
    <div class="stat-card" style="cursor:pointer; border-color:#4ca8f5;" data-action="filter-analytics-cat" data-cat="nanya_data">
      <div>📊 Data</div>
      <div class="stat-num" style="color:#8ad4ff;">${Number(cats.nanya_data || 0)}</div>
    </div>
    <div class="stat-card" style="cursor:pointer; border-color:#f5b942;" data-action="filter-analytics-cat" data-cat="human_error">
      <div>🙋 Human Error</div>
      <div class="stat-num" style="color:#ffd67a;">${Number(cats.human_error || 0)}</div>
    </div>
    <div class="stat-card">
      <div>🚨 Eskalasi Aktif</div>
      <div class="stat-num" style="color:${data.stats.activeEscalations > 0 ? '#ff4f6d' : '#2ee55c'}">${Number(data.stats.activeEscalations || 0)}</div>
    </div>
  `;

  const catFilter = els.analyticsCategoryFilter ? els.analyticsCategoryFilter.value : 'all';
  const aiLogs = (data.recentChats || []).filter((c) => c.sender === 'assistant');
  const filtered = catFilter === 'all' ? aiLogs : aiLogs.filter((c) => c.category === catFilter);

  if (filtered.length === 0) {
    els.activityFeed.innerHTML = '<div class="empty-state">Belum ada pengaduan pada kategori ini.</div>';
    return;
  }

  els.activityFeed.innerHTML = filtered
    .map((c) => `
      <div class="session-card" data-action="open-wa-session" data-session-id="${escapeHtml(c.session_id)}">
        <div class="session-info">
          <div class="session-title">
            ${escapeHtml(c.customer_name || c.session_id)}
            ${renderCategoryBadge(c.category)}
          </div>
          <div class="session-preview">${escapeHtml(c.message)}</div>
        </div>
        <div style="font-size:11px; color:#9aa9cf;">${escapeHtml(formatTime(c.timestamp))}</div>
      </div>
    `)
    .join('');
}

if (els.analyticsCategoryFilter) {
  els.analyticsCategoryFilter.addEventListener('change', () => {
    if (state.lastAnalyticsData) renderAnalytics(state.lastAnalyticsData);
  });
}

if (els.chatCategoryFilter) {
  els.chatCategoryFilter.addEventListener('change', () => renderSessionsLists());
}

// Load WhatsApp sessions
async function loadSessions() {
  if (!state.authenticated) return;
  try {
    const res = await apiFetch('/api/sessions');
    if (!res.ok) return;
    const data = await res.json();
    state.sessions = data.sessions || [];

    const prev = state.selectedSessionId;
    if (state.sessions.length === 0) {
      els.waSessionSelect.innerHTML = '<option value="">Belum ada chat WA</option>';
      state.selectedSessionId = '';
    } else {
      els.waSessionSelect.innerHTML = state.sessions
        .map((s) => `<option value="${escapeHtml(s.session_id)}">${s.is_bot_paused ? '⏸ ' : '🟢 '}${escapeHtml(s.customer_name)} (${escapeHtml(s.session_id)})</option>`)
        .join('');
      if (prev && state.sessions.some((s) => s.session_id === prev)) {
        state.selectedSessionId = prev;
      } else {
        state.selectedSessionId = state.sessions[0].session_id;
      }
      els.waSessionSelect.value = state.selectedSessionId;
    }

    renderSessionsLists();
  } catch (err) {
    console.error('loadSessions error:', err);
  }
}

function renderSessionsLists() {
  const catFilter = els.chatCategoryFilter ? els.chatCategoryFilter.value : 'all';
  const filteredSessions = catFilter === 'all'
    ? state.sessions
    : state.sessions.filter((s) => s.last_category === catFilter);

  if (filteredSessions.length === 0) {
    els.sessionsList.innerHTML = '<div class="empty-state">Tidak ada percakapan WhatsApp untuk filter kategori ini.</div>';
  } else {
    els.sessionsList.innerHTML = filteredSessions
      .map((s) => `
        <div class="session-card ${s.is_bot_paused ? 'escalated' : ''}">
          <div class="session-info" data-action="open-wa-session" data-session-id="${escapeHtml(s.session_id)}">
            <div class="session-title">
              ${escapeHtml(s.customer_name)} <span style="font-weight:400; color:#9aa9cf;">(${escapeHtml(s.session_id)})</span>
              ${renderCategoryBadge(s.last_category)}
            </div>
            <div class="session-preview">${escapeHtml(s.last_message || 'Belum ada pesan')}</div>
          </div>
          <div class="btn-row">
            <span class="status-pill ${s.is_bot_paused ? 'alert' : 'working'}">${s.is_bot_paused ? 'PAUSED (HUMAN)' : 'AI ACTIVE'}</span>
            ${s.is_bot_paused
              ? `<button type="button" class="pixel-btn primary small" data-action="toggle-pause" data-session-id="${escapeHtml(s.session_id)}" data-pause="false">▶ Resume AI</button>`
              : `<button type="button" class="pixel-btn danger small" data-action="open-escalate-modal" data-session-id="${escapeHtml(s.session_id)}" data-customer-name="${escapeHtml(s.customer_name)}">🚨 Eskalasi</button>`
            }
          </div>
        </div>
      `)
      .join('');
  }

  const escalated = state.sessions.filter((s) => s.is_bot_paused);
  if (escalated.length === 0) {
    els.escalationsList.innerHTML = '<div class="empty-state">Tidak ada eskalasi aktif — semua percakapan ditangani AI dengan aman!</div>';
  } else {
    els.escalationsList.innerHTML = escalated
      .map((s) => {
        const hasTicket = Boolean(s.ticket_code && s.tracking_token);
        const ticketUrl = hasTicket ? `${state.publicBaseUrl || window.location.origin}/t/${s.tracking_token}` : '';
        return `
        <div class="session-card escalated">
          <div class="session-info" data-action="open-wa-session" data-session-id="${escapeHtml(s.session_id)}">
            <div class="session-title">
              🚨 ${escapeHtml(s.customer_name)} (${escapeHtml(s.session_id)})
              ${renderCategoryBadge(s.last_category)}
              ${hasTicket ? `<span class="ticket-code-pill">🎫 ${escapeHtml(s.ticket_code)}</span>` : ''}
            </div>
            <div class="session-preview">Alasan: ${escapeHtml(s.escalation_reason || 'Eskalasi ke Admin')}</div>
          </div>
          <div class="btn-row">
            ${hasTicket
              ? `<button type="button" class="pixel-btn small" data-action="copy-ticket-link" data-url="${escapeHtml(ticketUrl)}">🔗 Copy Link</button>`
              : `<button type="button" class="pixel-btn primary small" data-action="open-create-ticket" data-session-id="${escapeHtml(s.session_id)}" data-escalation-id="${escapeHtml(s.latest_escalation_id || '')}" data-customer-name="${escapeHtml(s.customer_name)}" data-category="${escapeHtml(s.last_category || 'bug')}" data-reason="${escapeHtml(s.escalation_reason || '')}" data-summary="${escapeHtml(s.last_message || '')}">🎫 Buat Tiket</button>`
            }
            <button type="button" class="pixel-btn small" data-action="open-wa-session" data-session-id="${escapeHtml(s.session_id)}">💬 Balas</button>
            <button type="button" class="pixel-btn small" data-action="toggle-pause" data-session-id="${escapeHtml(s.session_id)}" data-pause="false">▶ Resume AI</button>
          </div>
        </div>
      `;
      })
      .join('');
  }
}

function openWaSession(sessionId) {
  if (!sessionId) return;
  state.selectedSessionId = sessionId;
  state.lastRenderedWaSig = '';
  els.waSessionSelect.value = sessionId;
  setChatMode('whatsapp');
  loadSessionMessages(sessionId, true);
}

async function togglePauseSession(sessionId, pause) {
  if (!sessionId) return;
  await apiFetch(`/api/sessions/${encodeURIComponent(sessionId)}/toggle-pause`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pause: Boolean(pause) })
  });
  await Promise.all([loadState(), loadSessions()]);
  if (state.chatMode === 'whatsapp' && state.selectedSessionId === sessionId) {
    loadSessionMessages(sessionId);
  }
}

// K4: Single delegated click handler replacing all inline onclick attributes
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;

  const action = target.dataset.action;
  if (action === 'focus-agent') {
    const id = target.dataset.agentId;
    if (id) {
      selectAgent(id);
      setChatMode('agent');
    }
  } else if (action === 'open-agent-kpi') {
    const id = target.dataset.agentId;
    if (id) {
      if (els.kpiFilterSelect) els.kpiFilterSelect.value = id;
      switchTab('kpi');
    }
  } else if (action === 'filter-analytics-cat') {
    const cat = target.dataset.cat;
    if (cat && els.analyticsCategoryFilter) {
      els.analyticsCategoryFilter.value = els.analyticsCategoryFilter.value === cat ? 'all' : cat;
      if (state.lastAnalyticsData) renderAnalytics(state.lastAnalyticsData);
    }
  } else if (action === 'open-wa-session') {
    openWaSession(target.dataset.sessionId);
  } else if (action === 'toggle-pause') {
    e.stopPropagation();
    togglePauseSession(target.dataset.sessionId, target.dataset.pause === 'true');
  } else if (action === 'open-escalate-modal') {
    e.stopPropagation();
    openEscalateModal(target.dataset.sessionId, target.dataset.customerName || '');
  } else if (action === 'open-create-ticket') {
    e.stopPropagation();
    openCreateTicketModal({
      sessionId: target.dataset.sessionId || '',
      escalationId: target.dataset.escalationId ? Number(target.dataset.escalationId) : null,
      customerName: target.dataset.customerName || '',
      category: target.dataset.category || 'bug',
      subject: target.dataset.reason || '',
      summary: target.dataset.summary || ''
    });
  } else if (action === 'decline-ticket') {
    e.stopPropagation();
    declineEscalationTicket(Number(target.dataset.escalationId));
  } else if (action === 'open-update-ticket') {
    e.stopPropagation();
    openUpdateTicketModal(Number(target.dataset.ticketId));
  } else if (action === 'copy-ticket-link') {
    e.stopPropagation();
    copyTrackingLink(target.dataset.url || '');
  } else if (action === 'open-ticket-portal') {
    e.stopPropagation();
    if (target.dataset.url) window.open(target.dataset.url, '_blank', 'noopener,noreferrer');
  }
});

async function loadSessionMessages(sessionId, forceScroll = false) {
  if (!state.authenticated) return;
  if (!sessionId) {
    state.lastRenderedWaSig = '';
    els.chatMessages.innerHTML = '<div class="empty-state">Pilih sesi WhatsApp terlebih dahulu.</div>';
    return;
  }
  try {
    const res = await apiFetch(`/api/messages/${encodeURIComponent(sessionId)}`);
    if (!res.ok) return;
    const data = await res.json();
    const isPaused = Boolean(data.session && data.session.is_bot_paused);

    els.togglePauseBtn.textContent = isPaused ? '▶ Resume AI' : '⏸ Pause AI';
    els.togglePauseBtn.classList.toggle('danger', !isPaused);
    els.togglePauseBtn.classList.toggle('primary', isPaused);
    els.togglePauseBtn.dataset.paused = String(isPaused);

    const msgs = data.messages || [];
    const lastMsg = msgs[msgs.length - 1];
    const sig = `${sessionId}:${msgs.length}:${lastMsg ? lastMsg.id : 0}`;

    if (!forceScroll && state.lastRenderedWaSig === sig) {
      return;
    }

    const prevScrollTop = els.chatMessages.scrollTop;
    const distanceFromBottom = els.chatMessages.scrollHeight - els.chatMessages.scrollTop - els.chatMessages.clientHeight;
    const isNearBottom = distanceFromBottom < 50;

    state.lastRenderedWaSig = sig;

    if (msgs.length === 0) {
      els.chatMessages.innerHTML = '<div class="empty-state">Belum ada riwayat pesan di sesi ini.</div>';
      return;
    }

    els.chatMessages.innerHTML = msgs
      .map((m) => {
        const cls = m.sender === 'user' ? 'user' : m.sender === 'admin' ? 'admin' : 'assistant';
        const label = m.sender === 'user'
          ? (data.session?.customer_name || m.session_id)
          : m.sender === 'admin'
            ? 'You (Admin WA)'
            : 'MIA AI';
        return `
          <div class="msg ${cls}">
            <div class="msg-sender">${escapeHtml(label)} ${m.category ? renderCategoryBadge(m.category) : ''}</div>
            <div class="msg-text">${escapeHtml(m.message)}</div>
            <div class="msg-time">${escapeHtml(formatTime(m.timestamp))}${m.sentiment ? ' • ' + escapeHtml(m.sentiment) : ''}</div>
          </div>
        `;
      })
      .join('');

    if (forceScroll || isNearBottom) {
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
    } else {
      els.chatMessages.scrollTop = prevScrollTop;
    }
  } catch (err) {
    console.error('loadSessionMessages error:', err);
  }
}

els.waSessionSelect.addEventListener('change', () => {
  state.selectedSessionId = els.waSessionSelect.value;
  loadSessionMessages(state.selectedSessionId, true);
});

els.togglePauseBtn.addEventListener('click', () => {
  if (!state.selectedSessionId) return;
  const currentlyPaused = els.togglePauseBtn.dataset.paused === 'true';
  togglePauseSession(state.selectedSessionId, !currentlyPaused);
});

// ============================================================================
// MANUAL ESCALATION MODAL FROM WEB VIRTUAL OFFICE
// ============================================================================
const escModal = {
  backdrop: document.getElementById('escalateModal'),
  target: document.getElementById('escModalTarget'),
  reasonInput: document.getElementById('escReasonInput'),
  notifyAdmin: document.getElementById('escNotifyAdmin'),
  notifyCustomer: document.getElementById('escNotifyCustomer'),
  status: document.getElementById('escModalStatus'),
  confirmBtn: document.getElementById('confirmEscModalBtn'),
  sessionId: ''
};

function openEscalateModal(sessionId, customerName = '') {
  if (!sessionId) {
    alert('Pilih sesi WhatsApp terlebih dahulu.');
    return;
  }
  const found = state.sessions.find((s) => s.session_id === sessionId);
  const labelName = customerName || found?.customer_name || sessionId;
  escModal.sessionId = sessionId;
  escModal.target.textContent = `Target: ${labelName} (${sessionId})`;
  escModal.reasonInput.value = '';
  escModal.status.textContent = '';
  escModal.backdrop.classList.remove('hidden');
  escModal.reasonInput.focus();
}

function closeEscalateModal() {
  escModal.backdrop.classList.add('hidden');
}

const manualEscBtn = document.getElementById('manualEscalateBtn');
if (manualEscBtn) {
  manualEscBtn.addEventListener('click', () => {
    openEscalateModal(state.selectedSessionId);
  });
}

document.getElementById('closeEscModalBtn')?.addEventListener('click', closeEscalateModal);
document.getElementById('cancelEscModalBtn')?.addEventListener('click', closeEscalateModal);
escModal.backdrop?.addEventListener('click', (e) => {
  if (e.target === escModal.backdrop) closeEscalateModal();
});

document.querySelectorAll('#escReasonChips .chip-btn').forEach((chip) => {
  chip.addEventListener('click', () => {
    escModal.reasonInput.value = chip.dataset.reason || '';
  });
});

escModal.confirmBtn?.addEventListener('click', async () => {
  if (!escModal.sessionId) return;
  const reason = escModal.reasonInput.value.trim() || 'Eskalasi manual dari MIA HQ Web';
  escModal.confirmBtn.disabled = true;
  escModal.status.textContent = 'Memproses eskalasi & mengirim notifikasi...';

  try {
    const res = await apiFetch(`/api/sessions/${encodeURIComponent(escModal.sessionId)}/escalate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason,
        notifyAdmin: escModal.notifyAdmin.checked,
        notifyCustomer: escModal.notifyCustomer.checked
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      escModal.status.textContent = `❌ Gagal eskalasi: ${data.error || 'Unknown error'}`;
      return;
    }

    escModal.status.textContent = '✅ Berhasil dieskalasi! Bot di-pause & dicatat oleh Nalan.';
    await Promise.all([loadState(), loadSessions()]);
    if (state.chatMode === 'whatsapp' && state.selectedSessionId === escModal.sessionId) {
      state.lastRenderedWaSig = '';
      await loadSessionMessages(escModal.sessionId, true);
    }
    setTimeout(closeEscalateModal, 900);
  } catch (err) {
    escModal.status.textContent = `❌ Error: ${err.message}`;
  } finally {
    escModal.confirmBtn.disabled = false;
  }
});

// Send chat message (Agent AI or Live WhatsApp Admin Reply)
els.chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.authenticated) return;
  const text = els.chatInput.value.trim();
  if (!text) return;

  els.chatInput.value = '';
  els.sendBtn.disabled = true;

  try {
    if (state.chatMode === 'whatsapp') {
      if (!state.selectedSessionId) {
        alert('Belum ada sesi WhatsApp yang dipilih.');
        return;
      }
      const res = await apiFetch(`/api/sessions/${encodeURIComponent(state.selectedSessionId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) alert(`Gagal kirim WA: ${data.error || 'Unknown error'}`);
      await loadSessionMessages(state.selectedSessionId, true);
    } else {
      const ag = getSelectedAgent();
      const hist = state.agentHistories[ag.id] || [];
      hist.push({ role: 'user', content: text });
      state.agentHistories[ag.id] = hist;
      renderAgentChat();

      const res = await apiFetch('/api/agent-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: ag.id, message: text, history: hist.slice(0, -1) })
      });
      const data = await res.json().catch(() => ({}));
      hist.push({
        role: 'assistant',
        content: res.ok ? data.reply : `[Error: ${data.error || 'Gagal menghubungi layanan AI'}]`
      });
      renderAgentChat();
    }
  } finally {
    els.sendBtn.disabled = false;
    els.chatInput.focus();
  }
});

els.chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    els.chatForm.requestSubmit();
  }
});

// Knowledge Base editor
async function loadKnowledgeBase() {
  if (!state.authenticated) return;
  try {
    const res = await apiFetch('/api/knowledge-base');
    if (!res.ok) return;
    const data = await res.json();
    els.kbEditor.value = data.content || '';
  } catch (err) {
    console.error('loadKB error:', err);
  }
}

document.getElementById('saveKbBtn').addEventListener('click', async () => {
  els.kbSaveStatus.textContent = 'Menyimpan...';
  const res = await apiFetch('/api/knowledge-base', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: els.kbEditor.value })
  });
  if (res.ok) {
    els.kbSaveStatus.textContent = '✅ Tersimpan! Langsung aktif di WhatsApp & Office.';
    setTimeout(() => (els.kbSaveStatus.textContent = ''), 4000);
  } else {
    const data = await res.json().catch(() => ({}));
    els.kbSaveStatus.textContent = `❌ ${data.error || 'Gagal menyimpan SOP.'}`;
  }
});

document.getElementById('refreshChatsBtn').addEventListener('click', loadSessions);
document.getElementById('refreshEscBtn').addEventListener('click', loadSessions);

// ============================================================================
// DAILY / WEEKLY / MONTHLY REPORTS ENGINE
// ============================================================================
state.reportPeriod = 'daily';
const reportEls = {
  container: document.getElementById('reportContainer'),
  dateInput: document.getElementById('reportDateInput'),
  statusMsg: document.getElementById('reportStatusMsg'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  printBtn: document.getElementById('printReportBtn'),
  sendWaBtn: document.getElementById('sendWaReportBtn')
};

function getTodayJakartaStr() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

if (reportEls.dateInput) {
  reportEls.dateInput.value = getTodayJakartaStr();
  reportEls.dateInput.addEventListener('change', () => loadReport());
}

document.querySelectorAll('.period-switch button[data-period]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.reportPeriod = btn.dataset.period;
    document.querySelectorAll('.period-switch button[data-period]').forEach((b) => {
      b.classList.toggle('primary', b === btn);
    });
    loadReport();
  });
});

async function loadReport() {
  if (!reportEls.container || !state.authenticated) return;
  const period = state.reportPeriod || 'daily';
  const date = (reportEls.dateInput && reportEls.dateInput.value) || getTodayJakartaStr();
  reportEls.container.innerHTML = '<div class="empty-state">Menyusun laporan...</div>';

  try {
    const res = await apiFetch(`/api/reports?period=${encodeURIComponent(period)}&date=${encodeURIComponent(date)}`);
    if (!res.ok) throw new Error('Gagal memuat laporan');
    const r = await res.json();
    renderReport(r);
  } catch (err) {
    reportEls.container.innerHTML = `<div class="empty-state">❌ ${escapeHtml(err.message)}</div>`;
  }
}

function renderReport(r) {
  const s = r.summary || {};
  const c = r.categories || { bug: 0, nanya_data: 0, human_error: 0, umum: 0 };
  const sent = r.sentiments || { positive: 0, neutral: 0, negative: 0, angry: 0 };
  const totalCat = Math.max(1, (c.bug || 0) + (c.nanya_data || 0) + (c.human_error || 0) + (c.umum || 0));
  const totalSent = Math.max(1, (sent.positive || 0) + (sent.neutral || 0) + (sent.negative || 0) + (sent.angry || 0));

  const pct = (v, tot) => Math.round(((v || 0) / tot) * 100);

  const trend = r.trend || [];
  const maxTrend = Math.max(1, ...trend.map((t) => t.total || 0));
  const trendHtml = trend.length > 0
    ? trend.map((t) => `
        <div class="bar-row">
          <div class="bar-row-label">${escapeHtml(t.bucket)}</div>
          <div class="bar-row-track">
            <div class="bar-row-fill" style="width:${Math.round(((t.total || 0) / maxTrend) * 100)}%"></div>
          </div>
          <div class="bar-row-val">${Number(t.total || 0)} msg</div>
        </div>
      `).join('')
    : '<div style="font-size:12px; color:#9aa9cf;">Belum ada trafik pada periode ini.</div>';

  const items = r.items || [];
  const tableHtml = items.length > 0
    ? `
      <table class="report-table">
        <thead>
          <tr>
            <th>Waktu (WIB)</th>
            <th>Pengguna</th>
            <th>Kategori</th>
            <th>Sentimen</th>
            <th>Ringkasan Penanganan AI</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it) => `
            <tr>
              <td style="white-space:nowrap;">${escapeHtml(it.time_wib)}</td>
              <td><strong>${escapeHtml(it.customer_name)}</strong><br/><span style="font-size:10px; color:#9aa9cf;">${escapeHtml(it.session_id)}</span></td>
              <td>${renderCategoryBadge(it.category)}</td>
              <td><span class="status-pill ${it.sentiment === 'angry' || it.sentiment === 'negative' ? 'alert' : 'working'}">${escapeHtml(it.sentiment)}</span></td>
              <td>${escapeHtml(it.message)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `
    : '<div class="empty-state">Tidak ada catatan penanganan pengaduan pada periode ini.</div>';

  reportEls.container.innerHTML = `
    <div class="report-banner">
      <div>
        <div style="font-size:16px; font-weight:700;">${escapeHtml(r.brand)} — ${escapeHtml(r.range.label)}</div>
        <div style="font-size:12px; color:#9aa9cf;">Rentang: ${escapeHtml(r.range.startDate)} s/d ${escapeHtml(r.range.refDate)} • Dibuat: ${escapeHtml(r.generatedAt)}</div>
      </div>
      <span class="status-pill working">${escapeHtml(r.range.period.toUpperCase())}</span>
    </div>

    <div class="stats-grid" style="margin-bottom:0;">
      <div class="stat-card"><div>Sesi Unik</div><div class="stat-num">${Number(s.uniqueSessions || 0)}</div></div>
      <div class="stat-card"><div>Balasan AI (MIA)</div><div class="stat-num">${Number(s.aiReplies || 0)}</div></div>
      <div class="stat-card"><div>Sentimen Baik</div><div class="stat-num" style="color:#2ee55c;">${Number(s.goodSentimentPct || 0)}%</div></div>
      <div class="stat-card"><div>Vision (Rei)</div><div class="stat-num">${Number(s.visionImages || 0)}</div></div>
      <div class="stat-card"><div>Eskalasi (Nalan)</div><div class="stat-num" style="color:${s.openEscalations > 0 ? '#ff4f6d' : '#2ee55c'};">${Number(s.totalEscalations || 0)}</div></div>
    </div>

    <div class="report-grid-2">
      <div class="report-box">
        <h3>📂 Rekap Kategori Pengaduan</h3>
        <div class="bar-row">
          <div class="bar-row-label">🐛 Bugs</div>
          <div class="bar-row-track"><div class="bar-row-fill bug" style="width:${pct(c.bug, totalCat)}%"></div></div>
          <div class="bar-row-val">${Number(c.bug || 0)} (${pct(c.bug, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">📊 Data</div>
          <div class="bar-row-track"><div class="bar-row-fill nanya_data" style="width:${pct(c.nanya_data, totalCat)}%"></div></div>
          <div class="bar-row-val">${Number(c.nanya_data || 0)} (${pct(c.nanya_data, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">🙋 Human Error</div>
          <div class="bar-row-track"><div class="bar-row-fill human_error" style="width:${pct(c.human_error, totalCat)}%"></div></div>
          <div class="bar-row-val">${Number(c.human_error || 0)} (${pct(c.human_error, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">💬 Umum</div>
          <div class="bar-row-track"><div class="bar-row-fill" style="width:${pct(c.umum, totalCat)}%"></div></div>
          <div class="bar-row-val">${Number(c.umum || 0)} (${pct(c.umum, totalCat)}%)</div>
        </div>
      </div>

      <div class="report-box">
        <h3>😊 Distribusi Sentimen Pengguna</h3>
        <div class="bar-row">
          <div class="bar-row-label">Positive</div>
          <div class="bar-row-track"><div class="bar-row-fill positive" style="width:${pct(sent.positive, totalSent)}%"></div></div>
          <div class="bar-row-val">${Number(sent.positive || 0)} (${pct(sent.positive, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Neutral</div>
          <div class="bar-row-track"><div class="bar-row-fill nanya_data" style="width:${pct(sent.neutral, totalSent)}%"></div></div>
          <div class="bar-row-val">${Number(sent.neutral || 0)} (${pct(sent.neutral, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Negative</div>
          <div class="bar-row-track"><div class="bar-row-fill human_error" style="width:${pct(sent.negative, totalSent)}%"></div></div>
          <div class="bar-row-val">${Number(sent.negative || 0)} (${pct(sent.negative, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Angry</div>
          <div class="bar-row-track"><div class="bar-row-fill bug" style="width:${pct(sent.angry, totalSent)}%"></div></div>
          <div class="bar-row-val">${Number(sent.angry || 0)} (${pct(sent.angry, totalSent)}%)</div>
        </div>
      </div>
    </div>

    <div class="report-box">
      <h3>📈 Tren Volume Pesan (${r.range.period === 'daily' ? 'Per Jam' : 'Per Hari'})</h3>
      ${trendHtml}
    </div>

    <div class="report-box">
      <h3>📋 Detail Log Pengaduan (${items.length} entri)</h3>
      ${tableHtml}
    </div>
  `;
}

if (reportEls.exportCsvBtn) {
  reportEls.exportCsvBtn.addEventListener('click', () => {
    const period = state.reportPeriod || 'daily';
    const date = (reportEls.dateInput && reportEls.dateInput.value) || getTodayJakartaStr();
    window.location.href = `/api/reports/export.csv?period=${encodeURIComponent(period)}&date=${encodeURIComponent(date)}`;
  });
}

if (reportEls.printBtn) {
  reportEls.printBtn.addEventListener('click', () => window.print());
}

if (reportEls.sendWaBtn) {
  reportEls.sendWaBtn.addEventListener('click', async () => {
    const period = state.reportPeriod || 'daily';
    const date = (reportEls.dateInput && reportEls.dateInput.value) || getTodayJakartaStr();
    reportEls.statusMsg.textContent = 'Mengirim ringkasan report ke WA Admin...';
    reportEls.sendWaBtn.disabled = true;
    try {
      const res = await apiFetch('/api/reports/send-wa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period, date })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        reportEls.statusMsg.textContent = `✅ Report ${period.toUpperCase()} berhasil dikirim ke WA Admin!`;
      } else {
        reportEls.statusMsg.textContent = `❌ Gagal kirim WA: ${data.error || 'Unknown error'}`;
      }
      setTimeout(() => (reportEls.statusMsg.textContent = ''), 5000);
    } finally {
      reportEls.sendWaBtn.disabled = false;
    }
  });
}

// ============================================================================
// SUPPORT TICKETS & REPORTER TRACKING CONTROLLER
// ============================================================================
state.tickets = [];
state.pendingEscalations = [];

const ticketEls = {
  statusFilter: document.getElementById('ticketStatusFilter'),
  refreshBtn: document.getElementById('refreshTicketsBtn'),
  pendingSection: document.getElementById('pendingTicketsSection'),
  pendingList: document.getElementById('pendingTicketsList'),
  list: document.getElementById('ticketsList'),
  toast: document.getElementById('ticketsToast')
};

const createTicketModal = {
  backdrop: document.getElementById('createTicketModal'),
  target: document.getElementById('ctModalTarget'),
  subject: document.getElementById('ctSubjectInput'),
  summary: document.getElementById('ctSummaryInput'),
  priority: document.getElementById('ctPrioritySelect'),
  pic: document.getElementById('ctPicInput'),
  notify: document.getElementById('ctNotifyCustomer'),
  status: document.getElementById('ctModalStatus'),
  confirmBtn: document.getElementById('confirmCreateTicketBtn'),
  ctx: null
};

const updateTicketModal = {
  backdrop: document.getElementById('updateTicketModal'),
  target: document.getElementById('utModalTarget'),
  statusSelect: document.getElementById('utStatusSelect'),
  prioritySelect: document.getElementById('utPrioritySelect'),
  picInput: document.getElementById('utPicInput'),
  noteInput: document.getElementById('utNoteInput'),
  notify: document.getElementById('utNotifyCustomer'),
  historyBox: document.getElementById('utHistoryBox'),
  statusMsg: document.getElementById('utModalStatus'),
  confirmBtn: document.getElementById('confirmUpdateTicketBtn'),
  ticketId: null
};

const TICKET_STATUS_TEXT = {
  open: '🟡 OPEN',
  in_progress: '🔵 IN PROGRESS',
  waiting_user: '🟠 WAITING USER',
  resolved: '✅ RESOLVED',
  closed: '⚫ CLOSED'
};

function showTicketToast(msg) {
  if (!ticketEls.toast) return;
  ticketEls.toast.textContent = msg;
  setTimeout(() => {
    if (ticketEls.toast.textContent === msg) ticketEls.toast.textContent = '';
  }, 4500);
}

async function copyTrackingLink(url) {
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showTicketToast(`✅ Link tracking tersalin: ${url}`);
  } catch {
    window.prompt('Salin link tracking pelapor berikut:', url);
  }
}

async function loadTickets() {
  if (!state.authenticated || !ticketEls.list) return;
  try {
    const status = ticketEls.statusFilter ? ticketEls.statusFilter.value : 'all';
    const res = await apiFetch(`/api/tickets?status=${encodeURIComponent(status)}`);
    if (!res.ok) return;
    const data = await res.json();
    state.tickets = data.tickets || [];
    state.pendingEscalations = data.pendingEscalations || [];
    if (data.publicBaseUrl) state.publicBaseUrl = data.publicBaseUrl;
    renderTickets();
  } catch (err) {
    console.error('loadTickets error:', err);
  }
}

function renderTickets() {
  if (!ticketEls.list) return;

  if (ticketEls.pendingSection && ticketEls.pendingList) {
    if (state.pendingEscalations.length === 0) {
      ticketEls.pendingSection.classList.add('hidden');
      ticketEls.pendingList.innerHTML = '';
    } else {
      ticketEls.pendingSection.classList.remove('hidden');
      ticketEls.pendingList.innerHTML = state.pendingEscalations
        .map((e) => `
          <div class="session-card escalated">
            <div class="session-info">
              <div class="session-title">
                ⏳ #ESC-${Number(e.id)} • ${escapeHtml(e.customer_name)} (${escapeHtml(e.session_id)})
                ${renderCategoryBadge(e.category)}
              </div>
              <div class="session-preview">${escapeHtml(e.reason || e.trigger_message || 'Menunggu keputusan tiket')}</div>
            </div>
            <div class="btn-row">
              <button type="button" class="pixel-btn primary small" data-action="open-create-ticket" data-session-id="${escapeHtml(e.session_id)}" data-escalation-id="${Number(e.id)}" data-customer-name="${escapeHtml(e.customer_name)}" data-category="${escapeHtml(e.category || 'bug')}" data-reason="${escapeHtml(e.reason || '')}" data-summary="${escapeHtml(e.trigger_message || e.reason || '')}">🎫 Buat Tiket</button>
              <button type="button" class="pixel-btn small" data-action="decline-ticket" data-escalation-id="${Number(e.id)}">✕ Tidak Perlu</button>
            </div>
          </div>
        `)
        .join('');
    }
  }

  if (state.tickets.length === 0) {
    ticketEls.list.innerHTML = '<div class="empty-state">Belum ada tiket pada filter status ini.</div>';
    return;
  }

  ticketEls.list.innerHTML = state.tickets
    .map((t) => {
      const safeStatus = ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'].includes(t.status) ? t.status : 'open';
      const safePrio = ['low', 'normal', 'high', 'urgent'].includes(t.priority) ? t.priority : 'normal';
      return `
        <div class="session-card ${safeStatus === 'open' || safeStatus === 'in_progress' ? 'escalated' : ''}">
          <div class="session-info">
            <div class="session-title">
              <span class="ticket-code-pill">${escapeHtml(t.ticket_code)}</span>
              <span class="ticket-status-pill ${safeStatus}">${TICKET_STATUS_TEXT[safeStatus] || escapeHtml(safeStatus)}</span>
              <span class="ticket-prio-pill ${safePrio}">${escapeHtml(safePrio)}</span>
              ${renderCategoryBadge(t.category)}
            </div>
            <div style="font-size:13px; font-weight:600; margin-top:4px;">${escapeHtml(t.subject)}</div>
            <div class="session-preview">
              👤 ${escapeHtml(t.customer_name)} (${escapeHtml(t.session_id)})
              ${t.assigned_to ? ` • 🛠️ PIC: ${escapeHtml(t.assigned_to)}` : ''}
              • 🕒 ${escapeHtml(formatTime(t.updated_at || t.created_at))}
            </div>
            ${t.latest_note ? `<div class="session-preview" style="color:#b8c7ea;">📝 ${escapeHtml(t.latest_note)}</div>` : ''}
          </div>
          <div class="btn-row" style="flex-wrap:wrap; justify-content:flex-end;">
            <button type="button" class="pixel-btn primary small" data-action="open-update-ticket" data-ticket-id="${Number(t.id)}">✏️ Update</button>
            <button type="button" class="pixel-btn small" data-action="copy-ticket-link" data-url="${escapeHtml(t.tracking_url)}">🔗 Copy Link</button>
            <button type="button" class="pixel-btn small" data-action="open-ticket-portal" data-url="${escapeHtml(t.tracking_url)}">👁️ Portal</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function openCreateTicketModal(ctx) {
  createTicketModal.ctx = ctx;
  createTicketModal.target.textContent = `Pelapor: ${ctx.customerName || ctx.sessionId} (${ctx.sessionId})${ctx.escalationId ? ` • #ESC-${ctx.escalationId}` : ''}`;
  const rawSub = String(ctx.subject || '').trim();
  const isInternalReason = !rawSub || /^Terdeteksi kata kunci eskalasi|^Sentimen pelanggan|^Eskalasi (otomatis|manual)/i.test(rawSub);
  const defaultByCat = {
    bug: 'Laporan Gangguan Teknis / Bug Sistem',
    nanya_data: 'Permintaan Bantuan & Informasi Data',
    human_error: 'Bantuan Kendala Penggunaan / Akun',
    umum: 'Permintaan Bantuan Customer Support'
  };
  createTicketModal.subject.value = isInternalReason ? (defaultByCat[ctx.category] || 'Permintaan Bantuan Customer Support') : rawSub;
  createTicketModal.summary.value = ctx.summary || '';
  createTicketModal.priority.value = ctx.category === 'bug' ? 'high' : 'normal';
  createTicketModal.pic.value = '';
  createTicketModal.notify.checked = true;
  createTicketModal.status.textContent = '';
  createTicketModal.backdrop.classList.remove('hidden');
  createTicketModal.subject.focus();
}

function closeCreateTicketModal() {
  createTicketModal.backdrop.classList.add('hidden');
}

async function declineEscalationTicket(escalationId) {
  if (!escalationId) return;
  const res = await apiFetch(`/api/escalations/${encodeURIComponent(escalationId)}/decline-ticket`, { method: 'POST' });
  if (res.ok) {
    showTicketToast(`👌 Pembuatan tiket untuk #ESC-${escalationId} dilewati.`);
    await Promise.all([loadTickets(), loadSessions()]);
  }
}

async function openUpdateTicketModal(ticketId) {
  if (!ticketId) return;
  updateTicketModal.ticketId = ticketId;
  updateTicketModal.statusMsg.textContent = 'Memuat detail tiket...';
  updateTicketModal.noteInput.value = '';
  updateTicketModal.historyBox.innerHTML = '';
  updateTicketModal.backdrop.classList.remove('hidden');

  try {
    const res = await apiFetch(`/api/tickets/${encodeURIComponent(ticketId)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      updateTicketModal.statusMsg.textContent = `❌ ${data.error || 'Gagal memuat tiket.'}`;
      return;
    }
    const t = data.ticket;
    updateTicketModal.target.textContent = `${t.ticket_code} — ${t.customer_name} (${t.session_id})`;
    updateTicketModal.statusSelect.value = t.status || 'in_progress';
    updateTicketModal.prioritySelect.value = t.priority || 'normal';
    updateTicketModal.picInput.value = t.assigned_to || '';
    updateTicketModal.notify.checked = true;
    updateTicketModal.statusMsg.textContent = '';

    const updates = data.updates || [];
    updateTicketModal.historyBox.innerHTML = updates
      .slice(-5)
      .reverse()
      .map((u) => `
        <div class="ticket-history-row">
          <div class="ticket-history-meta">${escapeHtml(u.actor || 'Tim')} • ${escapeHtml(String(u.status || '').toUpperCase())} • ${escapeHtml(formatTime(u.created_at))}</div>
          <div>${escapeHtml(u.note)}</div>
        </div>
      `)
      .join('');
    updateTicketModal.noteInput.focus();
  } catch {
    updateTicketModal.statusMsg.textContent = '❌ Gagal menghubungi server.';
  }
}

function closeUpdateTicketModal() {
  updateTicketModal.backdrop.classList.add('hidden');
}

ticketEls.statusFilter?.addEventListener('change', loadTickets);
ticketEls.refreshBtn?.addEventListener('click', loadTickets);
document.getElementById('closeCreateTicketBtn')?.addEventListener('click', closeCreateTicketModal);
document.getElementById('cancelCreateTicketBtn')?.addEventListener('click', closeCreateTicketModal);
createTicketModal.backdrop?.addEventListener('click', (e) => {
  if (e.target === createTicketModal.backdrop) closeCreateTicketModal();
});
document.getElementById('closeUpdateTicketBtn')?.addEventListener('click', closeUpdateTicketModal);
document.getElementById('cancelUpdateTicketBtn')?.addEventListener('click', closeUpdateTicketModal);
updateTicketModal.backdrop?.addEventListener('click', (e) => {
  if (e.target === updateTicketModal.backdrop) closeUpdateTicketModal();
});

createTicketModal.confirmBtn?.addEventListener('click', async () => {
  const ctx = createTicketModal.ctx;
  if (!ctx || !ctx.sessionId) return;
  createTicketModal.confirmBtn.disabled = true;
  createTicketModal.status.textContent = 'Membuat tiket & mengirim link tracking ke pelapor...';

  try {
    const res = await apiFetch('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: ctx.sessionId,
        escalationId: ctx.escalationId,
        customerName: ctx.customerName,
        category: ctx.category,
        subject: createTicketModal.subject.value.trim(),
        summary: createTicketModal.summary.value.trim(),
        priority: createTicketModal.priority.value,
        assignedTo: createTicketModal.pic.value.trim(),
        notifyCustomer: createTicketModal.notify.checked
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      createTicketModal.status.textContent = `❌ ${data.error || 'Gagal membuat tiket.'}`;
      return;
    }
    createTicketModal.status.textContent = `✅ Tiket ${data.ticket.ticket_code} dibuat!${data.customerNotified ? ' Link tracking terkirim ke WA pelapor.' : ''}`;
    await Promise.all([loadState(), loadSessions(), loadTickets()]);
    setTimeout(closeCreateTicketModal, 900);
  } catch {
    createTicketModal.status.textContent = '❌ Gagal menghubungi server.';
  } finally {
    createTicketModal.confirmBtn.disabled = false;
  }
});

updateTicketModal.confirmBtn?.addEventListener('click', async () => {
  if (!updateTicketModal.ticketId) return;
  const note = updateTicketModal.noteInput.value.trim();
  if (!note) {
    updateTicketModal.statusMsg.textContent = '❌ Catatan progres wajib diisi.';
    return;
  }
  updateTicketModal.confirmBtn.disabled = true;
  updateTicketModal.statusMsg.textContent = 'Menyimpan pembaruan & mengirim notifikasi WA...';

  try {
    const res = await apiFetch(`/api/tickets/${encodeURIComponent(updateTicketModal.ticketId)}/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: updateTicketModal.statusSelect.value,
        priority: updateTicketModal.prioritySelect.value,
        assignedTo: updateTicketModal.picInput.value.trim(),
        note,
        notifyCustomer: updateTicketModal.notify.checked
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      updateTicketModal.statusMsg.textContent = `❌ ${data.error || 'Gagal memperbarui tiket.'}`;
      return;
    }
    updateTicketModal.statusMsg.textContent = `✅ Status tiket diperbarui!${data.customerNotified ? ' Notifikasi WA terkirim ke pelapor.' : ''}`;
    await Promise.all([loadState(), loadTickets(), loadSessions()]);
    setTimeout(closeUpdateTicketModal, 900);
  } catch {
    updateTicketModal.statusMsg.textContent = '❌ Gagal menghubungi server.';
  } finally {
    updateTicketModal.confirmBtn.disabled = false;
  }
});

// Initialize 2D Pixel Office & verify auth before polling
window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('officeCanvas');
  state.office = new window.PixelOffice(canvas, (agentId) => {
    selectAgent(agentId);
  });

  checkAuth();
});
