// Public read-only ticket tracking portal controller (CSP-safe, Zero XSS via textContent)
(function () {
  const pathMatch = window.location.pathname.match(/^\/t\/([0-9a-f]{24,64})$/i);
  const token = pathMatch ? pathMatch[1] : '';

  const loadingCard = document.getElementById('loadingCard');
  const stateMsg = document.getElementById('stateMsg');
  const ticketCard = document.getElementById('ticketCard');
  const timelineCard = document.getElementById('timelineCard');
  const timelineList = document.getElementById('timelineList');
  const refreshBtn = document.getElementById('refreshBtn');

  const CAT_LABELS = {
    bug: 'Bugs / Gangguan Sistem',
    nanya_data: 'Data / Informasi',
    human_error: 'Human Error',
    umum: 'Umum'
  };

  const STATUS_STEP = {
    open: 1,
    in_progress: 2,
    waiting_user: 3,
    resolved: 4,
    closed: 4
  };

  const STATUS_TEXT = {
    open: 'Open',
    in_progress: 'In Progress',
    waiting_user: 'Menunggu Konfirmasi',
    resolved: 'Resolved',
    closed: 'Closed'
  };

  function formatDateWib(iso) {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' WIB';
    } catch {
      return '-';
    }
  }

  function showError(msg) {
    loadingCard.classList.remove('hidden');
    ticketCard.classList.add('hidden');
    timelineCard.classList.add('hidden');
    stateMsg.textContent = msg;
  }

  function renderTicket(data) {
    const t = data.ticket;
    const updates = Array.isArray(data.updates) ? data.updates : [];

    document.getElementById('brandName').textContent = data.brand || 'MIA';
    document.title = `${t.ticket_code} — Pelacakan Tiket ${data.brand || 'MIA'}`;

    document.getElementById('ticketCode').textContent = t.ticket_code;
    document.getElementById('ticketSubject').textContent = t.subject;

    const pill = document.getElementById('ticketStatusPill');
    pill.textContent = t.status_label || STATUS_TEXT[t.status] || t.status;
    pill.className = `status-pill status-${t.status}`;

    const currentStep = STATUS_STEP[t.status] || 1;
    document.querySelectorAll('#stepper .step').forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.remove('done', 'active');
      if (n < currentStep || (currentStep === 4 && n === 4)) {
        el.classList.add('done');
      } else if (n === currentStep) {
        el.classList.add('active');
      }
    });

    document.getElementById('metaCustomer').textContent = t.customer_name || 'Pelanggan';
    document.getElementById('metaPic').textContent = t.assigned_to || 'Tim Support';
    const catLabel = CAT_LABELS[t.category] || t.category || '-';
    const prioLabel = String(t.priority || 'normal').toUpperCase();
    document.getElementById('metaCategory').textContent = `${catLabel} • Prioritas ${prioLabel}`;
    document.getElementById('metaUpdated').textContent = formatDateWib(t.updated_at || t.created_at);
    document.getElementById('ticketSummary').textContent = t.summary || '-';

    // Render timeline safely using DOM APIs (zero innerHTML)
    timelineList.textContent = '';
    if (updates.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'state-box';
      empty.textContent = 'Belum ada catatan pembaruan tambahan.';
      timelineList.appendChild(empty);
    } else {
      updates.slice().reverse().forEach((u) => {
        const item = document.createElement('div');
        item.className = `tl-item status-${u.status || 'open'}`;

        const head = document.createElement('div');
        head.className = 'tl-head';

        const actorSpan = document.createElement('span');
        actorSpan.className = 'tl-actor';
        actorSpan.textContent = `${u.actor || 'Tim Support'} • ${STATUS_TEXT[u.status] || u.status || ''}`;

        const timeSpan = document.createElement('span');
        timeSpan.textContent = formatDateWib(u.created_at);

        const noteDiv = document.createElement('div');
        noteDiv.className = 'tl-note';
        noteDiv.textContent = u.note || '';

        head.appendChild(actorSpan);
        head.appendChild(timeSpan);
        item.appendChild(head);
        item.appendChild(noteDiv);
        timelineList.appendChild(item);
      });
    }

    loadingCard.classList.add('hidden');
    ticketCard.classList.remove('hidden');
    timelineCard.classList.remove('hidden');
  }

  async function loadTicket() {
    if (!token) {
      showError('Tautan tiket tidak valid.');
      return;
    }
    try {
      refreshBtn.disabled = true;
      const res = await fetch(`/api/public/tickets/${encodeURIComponent(token)}`);
      if (res.status === 404) {
        showError('Tiket tidak ditemukan atau tautan sudah tidak valid.');
        return;
      }
      if (res.status === 429) {
        showError('Terlalu banyak permintaan. Coba muat ulang beberapa menit lagi.');
        return;
      }
      if (!res.ok) {
        showError('Gagal memuat data tiket. Silakan coba beberapa saat lagi.');
        return;
      }
      const data = await res.json();
      renderTicket(data);
    } catch {
      showError('Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
    } finally {
      refreshBtn.disabled = false;
    }
  }

  refreshBtn?.addEventListener('click', loadTicket);
  loadTicket();
})();
