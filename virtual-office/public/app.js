// Frontend controller for MIA Virtual AI Customer Support HQ

const state = {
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
  brandLogo: document.getElementById('brandLogo'),
  metricMessages: document.getElementById('metricMessages'),
  metricEscalations: document.getElementById('metricEscalations'),
  escalationPill: document.getElementById('escalationPill'),
  headerAvatar: document.getElementById('headerAvatar'),
  headerAgentName: document.getElementById('headerAgentName'),
  headerAgentRole: document.getElementById('headerAgentRole'),
  navChatCount: document.getElementById('navChatCount'),
  navEscCount: document.getElementById('navEscCount'),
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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
  const label = map[cat] || cat.toUpperCase();
  return `<span class="cat-pill ${escapeHtml(cat)}">${label}</span>`;
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.nav-item[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
  if (tab === 'kb') loadKnowledgeBase();
  if (tab === 'chats' || tab === 'escalations') loadSessions();
  if (tab === 'kpi') renderKpiBoard();
  if (tab === 'reports') loadReport();
}

// Navigation tabs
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

// Chat mode tabs (Agent vs Live WA)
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

// Fetch live HQ telemetry from PostgreSQL
async function loadState() {
  try {
    const res = await fetch('/api/state');
    if (!res.ok) return;
    const data = await res.json();

    state.agents = data.agents || [];
    els.brandLogo.textContent = `${data.brand || 'MIA'} HQ`;
    els.modelBadge.textContent = `Model: ${data.model || 'claude-sonnet-4-6'}`;
    els.metricMessages.textContent = `${data.stats.messagesToday} / ${data.stats.totalMessages}`;
    els.metricEscalations.textContent = `${data.stats.activeEscalations}`;
    els.escalationPill.classList.toggle('has-alert', data.stats.activeEscalations > 0);
    els.navChatCount.textContent = data.stats.totalSessions;
    els.navEscCount.textContent = data.stats.activeEscalations;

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
      return `
      <div class="agent-card ${a.status}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${escapeHtml(a.name)}</strong>
          <span class="status-pill ${a.status}">${a.status.toUpperCase()}</span>
        </div>
        <div style="font-size:12px; color:#9aa9cf;">${escapeHtml(a.role)}</div>
        <div>
          <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
            <span>KPI Score</span>
            <strong style="color:#7ee3ff;">${kpi.score}%</strong>
          </div>
          <div class="kpi-bar-outer"><div class="kpi-bar-inner ${tier}" style="width:${kpi.score}%"></div></div>
        </div>
        <div style="font-size:12px;">💬 ${escapeHtml(kpi.summary || a.bubble)}</div>
        <div class="btn-row">
          <button class="pixel-btn small" onclick="window.__focusAgent('${a.id}')">💬 Chat</button>
          <button class="pixel-btn primary small" onclick="window.__openAgentKpi('${a.id}')">🏆 Lihat KPI</button>
        </div>
      </div>`;
    })
    .join('');
}

window.__openAgentKpi = (id) => {
  if (els.kpiFilterSelect) els.kpiFilterSelect.value = id;
  switchTab('kpi');
};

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
                <span style="font-size:10px; color:#9aa9cf;">${formatTime(act.time)}</span>
              </div>
              <div class="kpi-act-detail">${escapeHtml(act.detail)}</div>
            </div>
          `).join('')
        : '<div class="kpi-act-detail" style="padding:4px 0;">Belum ada aktivitas tercatat untuk karyawan ini.</div>';

      return `
        <div class="kpi-card ${a.status}">
          <div class="kpi-card-top">
            <div>
              <strong style="font-size:15px;">${escapeHtml(a.name)}</strong>
              <span style="font-size:12px; color:#9aa9cf; margin-left:6px;">${escapeHtml(a.role)}</span>
            </div>
            <div class="btn-row">
              <span class="status-pill ${a.status}">${a.status.toUpperCase()}</span>
              <span class="kpi-score-badge ${tier}">${kpi.score}%</span>
            </div>
          </div>

          <div class="kpi-bar-outer">
            <div class="kpi-bar-inner ${tier}" style="width:${kpi.score}%"></div>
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

window.__focusAgent = (id) => {
  selectAgent(id);
  setChatMode('agent');
};

function renderAnalytics(data) {
  state.lastAnalyticsData = data;
  const cats = data.categories || { bug: 0, nanya_data: 0, human_error: 0, umum: 0 };

  els.analyticsCards.innerHTML = `
    <div class="stat-card" style="cursor:pointer; border-color:#ff4f6d;" onclick="window.__filterAnalyticsCat('bug')">
      <div>🐛 Bugs / Error Sistem</div>
      <div class="stat-num" style="color:#ff8ca1;">${cats.bug || 0}</div>
    </div>
    <div class="stat-card" style="cursor:pointer; border-color:#4ca8f5;" onclick="window.__filterAnalyticsCat('nanya_data')">
      <div>📊 Data</div>
      <div class="stat-num" style="color:#8ad4ff;">${cats.nanya_data || 0}</div>
    </div>
    <div class="stat-card" style="cursor:pointer; border-color:#f5b942;" onclick="window.__filterAnalyticsCat('human_error')">
      <div>🙋 Human Error</div>
      <div class="stat-num" style="color:#ffd67a;">${cats.human_error || 0}</div>
    </div>
    <div class="stat-card">
      <div>🚨 Eskalasi Aktif</div>
      <div class="stat-num" style="color:${data.stats.activeEscalations > 0 ? '#ff4f6d' : '#2ee55c'}">${data.stats.activeEscalations}</div>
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
      <div class="session-card" onclick="window.__openWaSession('${escapeHtml(c.session_id)}')">
        <div class="session-info">
          <div class="session-title">
            ${escapeHtml(c.customer_name || c.session_id)}
            ${renderCategoryBadge(c.category)}
          </div>
          <div class="session-preview">${escapeHtml(c.message)}</div>
        </div>
        <div style="font-size:11px; color:#9aa9cf;">${formatTime(c.timestamp)}</div>
      </div>
    `)
    .join('');
}

window.__filterAnalyticsCat = (cat) => {
  if (els.analyticsCategoryFilter) {
    els.analyticsCategoryFilter.value = els.analyticsCategoryFilter.value === cat ? 'all' : cat;
  }
  if (state.lastAnalyticsData) renderAnalytics(state.lastAnalyticsData);
};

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
  try {
    const res = await fetch('/api/sessions');
    if (!res.ok) return;
    const data = await res.json();
    state.sessions = data.sessions || [];

    // Update dropdown in right panel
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
          <div class="session-info" onclick="window.__openWaSession('${escapeHtml(s.session_id)}')">
            <div class="session-title">
              ${escapeHtml(s.customer_name)} <span style="font-weight:400; color:#9aa9cf;">(${escapeHtml(s.session_id)})</span>
              ${renderCategoryBadge(s.last_category)}
            </div>
            <div class="session-preview">${escapeHtml(s.last_message || 'Belum ada pesan')}</div>
          </div>
          <div class="btn-row">
            <span class="status-pill ${s.is_bot_paused ? 'alert' : 'working'}">${s.is_bot_paused ? 'PAUSED (HUMAN)' : 'AI ACTIVE'}</span>
            ${s.is_bot_paused
              ? `<button class="pixel-btn primary small" onclick="event.stopPropagation(); window.__togglePause('${escapeHtml(s.session_id)}', false)">▶ Resume AI</button>`
              : `<button class="pixel-btn danger small" onclick="event.stopPropagation(); window.__openEscalateModal('${escapeHtml(s.session_id)}', '${escapeHtml(s.customer_name)}')">🚨 Eskalasi</button>`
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
      .map((s) => `
        <div class="session-card escalated">
          <div class="session-info" onclick="window.__openWaSession('${escapeHtml(s.session_id)}')">
            <div class="session-title">🚨 ${escapeHtml(s.customer_name)} (${escapeHtml(s.session_id)}) ${renderCategoryBadge(s.last_category)}</div>
            <div class="session-preview">Alasan: ${escapeHtml(s.escalation_reason || 'Eskalasi ke Admin')}</div>
          </div>
          <div class="btn-row">
            <button class="pixel-btn small" onclick="window.__openWaSession('${escapeHtml(s.session_id)}')">💬 Balas</button>
            <button class="pixel-btn primary small" onclick="window.__togglePause('${escapeHtml(s.session_id)}', false)">▶ Resume AI</button>
          </div>
        </div>
      `)
      .join('');
  }
}

window.__openWaSession = (sessionId) => {
  state.selectedSessionId = sessionId;
  state.lastRenderedWaSig = '';
  els.waSessionSelect.value = sessionId;
  setChatMode('whatsapp');
  loadSessionMessages(sessionId, true);
};

window.__togglePause = async (sessionId, pause) => {
  await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/toggle-pause`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pause })
  });
  await Promise.all([loadState(), loadSessions()]);
  if (state.chatMode === 'whatsapp' && state.selectedSessionId === sessionId) {
    loadSessionMessages(sessionId);
  }
};

async function loadSessionMessages(sessionId, forceScroll = false) {
  if (!sessionId) {
    state.lastRenderedWaSig = '';
    els.chatMessages.innerHTML = '<div class="empty-state">Pilih sesi WhatsApp terlebih dahulu.</div>';
    return;
  }
  try {
    const res = await fetch(`/api/messages/${encodeURIComponent(sessionId)}`);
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

    // Jika tidak ada pesan baru & bukan pindah sesi, JANGAN render ulang agar posisi scroll & seleksi teks tidak terganggu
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
            <div class="msg-time">${formatTime(m.timestamp)}${m.sentiment ? ' • ' + escapeHtml(m.sentiment) : ''}</div>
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
  window.__togglePause(state.selectedSessionId, !currentlyPaused);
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

window.__openEscalateModal = (sessionId, customerName = '') => {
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
};

function closeEscalateModal() {
  escModal.backdrop.classList.add('hidden');
}

const manualEscBtn = document.getElementById('manualEscalateBtn');
if (manualEscBtn) {
  manualEscBtn.addEventListener('click', () => {
    window.__openEscalateModal(state.selectedSessionId);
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
    const res = await fetch(`/api/sessions/${encodeURIComponent(escModal.sessionId)}/escalate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason,
        notifyAdmin: escModal.notifyAdmin.checked,
        notifyCustomer: escModal.notifyCustomer.checked
      })
    });
    const data = await res.json();
    if (!res.ok) {
      escModal.status.textContent = `❌ Gagal eskalasi: ${data.error || 'Unknown error'}`;
      return;
    }

    escModal.status.textContent = `✅ Berhasil dieskalasi! Bot di-pause & dicatat oleh Nalan.`;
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
      const res = await fetch(`/api/sessions/${encodeURIComponent(state.selectedSessionId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json();
      if (!res.ok) alert(`Gagal kirim WA: ${data.error || 'Unknown error'}`);
      await loadSessionMessages(state.selectedSessionId, true);
    } else {
      const ag = getSelectedAgent();
      const hist = state.agentHistories[ag.id] || [];
      hist.push({ role: 'user', content: text });
      state.agentHistories[ag.id] = hist;
      renderAgentChat();

      const res = await fetch('/api/agent-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: ag.id, message: text, history: hist.slice(0, -1) })
      });
      const data = await res.json();
      hist.push({
        role: 'assistant',
        content: res.ok ? data.reply : `[Error: ${data.error || 'Gagal menghubungi Claude'}]`
      });
      renderAgentChat();
    }
  } finally {
    els.sendBtn.disabled = false;
    els.chatInput.focus();
  }
});

// Enter to send, Shift+Enter for newline
els.chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    els.chatForm.requestSubmit();
  }
});

// Knowledge Base editor
async function loadKnowledgeBase() {
  try {
    const res = await fetch('/api/knowledge-base');
    if (!res.ok) return;
    const data = await res.json();
    els.kbEditor.value = data.content || '';
  } catch (err) {
    console.error('loadKB error:', err);
  }
}

document.getElementById('saveKbBtn').addEventListener('click', async () => {
  els.kbSaveStatus.textContent = 'Menyimpan...';
  const res = await fetch('/api/knowledge-base', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: els.kbEditor.value })
  });
  if (res.ok) {
    els.kbSaveStatus.textContent = '✅ Tersimpan! Langsung aktif di WhatsApp & Office.';
    setTimeout(() => (els.kbSaveStatus.textContent = ''), 4000);
  } else {
    els.kbSaveStatus.textContent = '❌ Gagal menyimpan SOP.';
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
  if (!reportEls.container) return;
  const period = state.reportPeriod || 'daily';
  const date = (reportEls.dateInput && reportEls.dateInput.value) || getTodayJakartaStr();
  reportEls.container.innerHTML = '<div class="empty-state">Menyusun laporan...</div>';

  try {
    const res = await fetch(`/api/reports?period=${encodeURIComponent(period)}&date=${encodeURIComponent(date)}`);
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
          <div class="bar-row-val">${t.total} msg</div>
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
      <div class="stat-card"><div>Sesi Unik</div><div class="stat-num">${s.uniqueSessions}</div></div>
      <div class="stat-card"><div>Balasan AI (MIA)</div><div class="stat-num">${s.aiReplies}</div></div>
      <div class="stat-card"><div>Sentimen Baik</div><div class="stat-num" style="color:#2ee55c;">${s.goodSentimentPct}%</div></div>
      <div class="stat-card"><div>Vision (Rei)</div><div class="stat-num">${s.visionImages}</div></div>
      <div class="stat-card"><div>Eskalasi (Nalan)</div><div class="stat-num" style="color:${s.openEscalations > 0 ? '#ff4f6d' : '#2ee55c'};">${s.totalEscalations}</div></div>
    </div>

    <div class="report-grid-2">
      <div class="report-box">
        <h3>📂 Rekap Kategori Pengaduan</h3>
        <div class="bar-row">
          <div class="bar-row-label">🐛 Bugs</div>
          <div class="bar-row-track"><div class="bar-row-fill bug" style="width:${pct(c.bug, totalCat)}%"></div></div>
          <div class="bar-row-val">${c.bug} (${pct(c.bug, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">📊 Data</div>
          <div class="bar-row-track"><div class="bar-row-fill nanya_data" style="width:${pct(c.nanya_data, totalCat)}%"></div></div>
          <div class="bar-row-val">${c.nanya_data} (${pct(c.nanya_data, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">🙋 Human Error</div>
          <div class="bar-row-track"><div class="bar-row-fill human_error" style="width:${pct(c.human_error, totalCat)}%"></div></div>
          <div class="bar-row-val">${c.human_error} (${pct(c.human_error, totalCat)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">💬 Umum</div>
          <div class="bar-row-track"><div class="bar-row-fill" style="width:${pct(c.umum, totalCat)}%"></div></div>
          <div class="bar-row-val">${c.umum} (${pct(c.umum, totalCat)}%)</div>
        </div>
      </div>

      <div class="report-box">
        <h3>😊 Distribusi Sentimen Pengguna</h3>
        <div class="bar-row">
          <div class="bar-row-label">Positive</div>
          <div class="bar-row-track"><div class="bar-row-fill positive" style="width:${pct(sent.positive, totalSent)}%"></div></div>
          <div class="bar-row-val">${sent.positive} (${pct(sent.positive, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Neutral</div>
          <div class="bar-row-track"><div class="bar-row-fill nanya_data" style="width:${pct(sent.neutral, totalSent)}%"></div></div>
          <div class="bar-row-val">${sent.neutral} (${pct(sent.neutral, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Negative</div>
          <div class="bar-row-track"><div class="bar-row-fill human_error" style="width:${pct(sent.negative, totalSent)}%"></div></div>
          <div class="bar-row-val">${sent.negative} (${pct(sent.negative, totalSent)}%)</div>
        </div>
        <div class="bar-row">
          <div class="bar-row-label">Angry</div>
          <div class="bar-row-track"><div class="bar-row-fill bug" style="width:${pct(sent.angry, totalSent)}%"></div></div>
          <div class="bar-row-val">${sent.angry} (${pct(sent.angry, totalSent)}%)</div>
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
      const res = await fetch('/api/reports/send-wa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period, date })
      });
      const data = await res.json();
      if (res.ok) {
        reportEls.statusMsg.textContent = `✅ Report ${period.toUpperCase()} berhasil dikirim ke WA Admin (${data.target})!`;
      } else {
        reportEls.statusMsg.textContent = `❌ Gagal kirim WA: ${data.error || 'Unknown error'}`;
      }
      setTimeout(() => (reportEls.statusMsg.textContent = ''), 5000);
    } finally {
      reportEls.sendWaBtn.disabled = false;
    }
  });
}

// Initialize 2D Pixel Office & live polling
window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('officeCanvas');
  state.office = new window.PixelOffice(canvas, (agentId) => {
    selectAgent(agentId);
  });

  loadState();
  loadSessions();

  // Auto-sync live PostgreSQL & WhatsApp messages every 3 seconds
  setInterval(() => {
    loadState();
    if (state.chatMode === 'whatsapp' && state.selectedSessionId) {
      loadSessionMessages(state.selectedSessionId);
    } else if (state.activeTab === 'chats' || state.activeTab === 'escalations') {
      loadSessions();
    }
  }, 3000);
});
