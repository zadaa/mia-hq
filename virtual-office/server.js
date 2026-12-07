const express = require('express');
const path = require('path');
const fs = require('fs');
const { Pool } = require('pg');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = Number(process.env.PORT || 3000);
const BRAND_NAME = process.env.BRAND_NAME || 'MIA';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const FONNTE_TOKEN = process.env.FONNTE_TOKEN || '';
const ADMIN_WHATSAPP = process.env.ADMIN_WHATSAPP || '';
const KB_PATH = process.env.KB_PATH || '/data/knowledge-base/sop-knowledge-base.md';

const pool = new Pool({
  host: process.env.PGHOST || 'postgres',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'cs_support',
  user: process.env.PGUSER || 'n8n_admin',
  password: process.env.PGPASSWORD || ''
});

function readKnowledgeBase() {
  try {
    return fs.readFileSync(KB_PATH, 'utf8');
  } catch (err) {
    return '# Knowledge Base belum tersedia.';
  }
}

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', brand: BRAND_NAME, model: CLAUDE_MODEL });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// Dashboard live state + per-employee KPI meters & work logs
app.get('/api/state', async (_req, res) => {
  try {
    const [
      msgStats,
      sessionStats,
      sentimentRows,
      recentChats,
      activeEscalations,
      miaReplies,
      visionLogs,
      escalationLogs,
      sessionSummaries,
      categoryRows
    ] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total_messages,
          COUNT(*) FILTER (WHERE sender = 'assistant')::int AS ai_replies,
          COUNT(*) FILTER (WHERE sender = 'user')::int AS user_messages,
          COUNT(*) FILTER (WHERE sender = 'admin')::int AS admin_replies,
          COUNT(*) FILTER (WHERE timestamp > NOW() - INTERVAL '24 hours')::int AS messages_today,
          COUNT(*) FILTER (WHERE sender = 'assistant' AND timestamp > NOW() - INTERVAL '24 hours')::int AS ai_replies_today,
          COUNT(*) FILTER (WHERE timestamp > NOW() - INTERVAL '2 minutes')::int AS recent_burst,
          COUNT(*) FILTER (WHERE media_url IS NOT NULL AND media_url <> '')::int AS total_vision,
          COUNT(*) FILTER (WHERE media_url IS NOT NULL AND media_url <> '' AND timestamp > NOW() - INTERVAL '5 minutes')::int AS recent_vision,
          COUNT(*) FILTER (WHERE sender = 'assistant' AND sentiment IN ('positive', 'neutral'))::int AS good_sentiment_replies,
          COUNT(*) FILTER (WHERE sender = 'assistant' AND sentiment IN ('negative', 'angry'))::int AS bad_sentiment_replies
        FROM chat_history
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_sessions,
          COUNT(*) FILTER (WHERE is_escalated = TRUE AND (bot_paused_until IS NULL OR bot_paused_until > NOW()))::int AS active_escalations
        FROM chat_sessions
      `),
      pool.query(`
        SELECT COALESCE(sentiment, 'neutral') AS sentiment, COUNT(*)::int AS count
        FROM chat_history
        WHERE sender = 'assistant'
        GROUP BY COALESCE(sentiment, 'neutral')
      `),
      pool.query(`
        SELECT h.session_id, COALESCE(NULLIF(s.customer_name, ''), h.session_id) AS customer_name,
               h.sender, LEFT(h.message, 110) AS message, h.media_url, h.sentiment,
               COALESCE(h.category, 'nanya_data') AS category, h.timestamp
        FROM chat_history h
        LEFT JOIN chat_sessions s ON s.session_id = h.session_id
        ORDER BY h.timestamp DESC
        LIMIT 25
      `),
      pool.query(`
        SELECT session_id, customer_name, last_category, escalation_reason, escalated_at, bot_paused_until
        FROM chat_sessions
        WHERE is_escalated = TRUE AND (bot_paused_until IS NULL OR bot_paused_until > NOW())
        ORDER BY escalated_at DESC
      `),
      pool.query(`
        SELECT h.session_id, COALESCE(NULLIF(s.customer_name, ''), h.session_id) AS customer_name,
               LEFT(h.message, 110) AS message, COALESCE(h.sentiment, 'neutral') AS sentiment,
               COALESCE(h.category, 'nanya_data') AS category, h.timestamp
        FROM chat_history h
        LEFT JOIN chat_sessions s ON s.session_id = h.session_id
        WHERE h.sender = 'assistant'
        ORDER BY h.timestamp DESC
        LIMIT 6
      `),
      pool.query(`
        SELECT h.session_id, COALESCE(NULLIF(s.customer_name, ''), h.session_id) AS customer_name,
               LEFT(h.message, 90) AS message, h.media_url, h.timestamp
        FROM chat_history h
        LEFT JOIN chat_sessions s ON s.session_id = h.session_id
        WHERE h.media_url IS NOT NULL AND h.media_url <> ''
        ORDER BY h.timestamp DESC
        LIMIT 6
      `),
      pool.query(`
        SELECT e.id, e.session_id, COALESCE(NULLIF(s.customer_name, ''), e.session_id) AS customer_name,
               e.trigger_type, LEFT(COALESCE(e.reason, ''), 90) AS reason,
               LEFT(COALESCE(e.trigger_message, ''), 80) AS trigger_message,
               e.admin_notified, e.resolved_at, e.created_at
        FROM escalation_logs e
        LEFT JOIN chat_sessions s ON s.session_id = e.session_id
        ORDER BY e.created_at DESC
        LIMIT 6
      `),
      pool.query(`
        SELECT s.session_id, COALESCE(NULLIF(s.customer_name, ''), s.session_id) AS customer_name,
               COUNT(h.id)::int AS msg_count, MAX(h.timestamp) AS last_at
        FROM chat_sessions s
        LEFT JOIN chat_history h ON h.session_id = s.session_id
        GROUP BY s.session_id, s.customer_name
        ORDER BY MAX(h.timestamp) DESC NULLS LAST
        LIMIT 6
      `),
      pool.query(`
        SELECT COALESCE(category, 'nanya_data') AS category, COUNT(*)::int AS count
        FROM chat_history
        WHERE sender = 'assistant'
        GROUP BY COALESCE(category, 'nanya_data')
      `)
    ]);

    const stats = msgStats.rows[0] || {};
    const sess = sessionStats.rows[0] || {};
    const latest = recentChats.rows[0] || null;
    const isMiaWorking = (stats.recent_burst || 0) > 0;
    const isVisionWorking = (stats.recent_vision || 0) > 0;
    const isEscalationAlert = (sess.active_escalations || 0) > 0;

    // Knowledge Base stats for Renal
    const kbText = readKnowledgeBase();
    let kbUpdatedAt = null;
    try {
      kbUpdatedAt = fs.statSync(KB_PATH).mtime.toISOString();
    } catch {}
    const kbSections = (kbText.match(/^##\s+.+$/gm) || []).map((h) => h.replace(/^##\s+/, '').trim());
    const kbFaqCount = (kbText.match(/^###\s+Q:/gm) || []).length;
    const kbWords = kbText.trim() ? kbText.trim().split(/\s+/).length : 0;

    // Compute realistic KPI scores (0-100%) per employee from real telemetry
    const aiReplies = stats.ai_replies || 0;
    const userMsgs = stats.user_messages || 0;
    const goodReplies = stats.good_sentiment_replies || 0;
    const miaResolutionRate = aiReplies > 0 ? Math.round((goodReplies / aiReplies) * 100) : 100;
    const miaResponseCoverage = userMsgs > 0 ? Math.min(100, Math.round((aiReplies / userMsgs) * 100)) : 0;
    const miaKpiScore = aiReplies > 0 ? Math.round((miaResolutionRate * 0.6) + (miaResponseCoverage * 0.4)) : 0;

    const totalVision = stats.total_vision || 0;
    const reiKpiScore = totalVision > 0 ? Math.min(100, 60 + totalVision * 10) : 0;

    const totalEscLogs = escalationLogs.rows.length;
    const resolvedEsc = escalationLogs.rows.filter((e) => Boolean(e.resolved_at)).length;
    const nalanKpiScore = totalEscLogs > 0
      ? Math.round((resolvedEsc / totalEscLogs) * 100)
      : (aiReplies > 0 ? 100 : 0);

    const totalMessages = stats.total_messages || 0;
    const totalSessions = sess.total_sessions || 0;
    const aldiKpiScore = totalMessages > 0 ? Math.min(100, 75 + Math.min(25, totalMessages * 3)) : 0;

    const renalKpiScore = Math.min(100, Math.round(
      Math.min(40, kbSections.length * 7) +
      Math.min(30, kbFaqCount * 10) +
      Math.min(30, Math.floor(kbWords / 15))
    ));

    const agents = [
      {
        id: 'mia',
        name: BRAND_NAME,
        role: 'Lead AI Customer Support',
        status: isMiaWorking ? 'working' : 'idle',
        bubble: isMiaWorking && latest
          ? `Membalas ${latest.session_id.slice(-4)}...`
          : (aiReplies > 0 ? `${aiReplies} chat dibalas (${miaResolutionRate}% puas)` : 'Siap bantu 24/7!'),
        kpi: {
          score: miaKpiScore,
          label: 'CSAT & Response KPI',
          summary: aiReplies > 0
            ? `Sudah membalas ${aiReplies} pesan di ${totalSessions} sesi WA (${miaResolutionRate}% sentimen positif/netral).`
            : 'Belum ada balasan WA tercatat.',
          metrics: [
            { label: 'Balasan AI', value: `${aiReplies}` },
            { label: 'Hari Ini', value: `${stats.ai_replies_today || 0}` },
            { label: 'Sentimen Baik', value: `${miaResolutionRate}%` }
          ],
          activities: miaReplies.rows.map((r) => ({
            time: r.timestamp,
            badge: r.sentiment,
            category: r.category,
            title: `Membalas ${r.customer_name}`,
            detail: r.message
          }))
        }
      },
      {
        id: 'raka',
        name: 'Rei',
        role: 'Vision & Bug Analyst',
        status: isVisionWorking ? 'working' : 'idle',
        bubble: isVisionWorking
          ? 'Menganalisa screenshot...'
          : (totalVision > 0 ? `${totalVision} screenshot dianalisa` : 'Standby analisa gambar'),
        kpi: {
          score: reiKpiScore,
          label: 'Vision Analysis KPI',
          summary: totalVision > 0
            ? `Sudah memproses ${totalVision} lampiran gambar/screenshot dari pengguna via Claude Vision.`
            : 'Belum ada screenshot error/gambar masuk — siap analisa kapan saja.',
          metrics: [
            { label: 'Gambar Dicek', value: `${totalVision}` },
            { label: '5 Menit Terakhir', value: `${stats.recent_vision || 0}` },
            { label: 'Engine', value: 'Vision ON' }
          ],
          activities: visionLogs.rows.map((v) => ({
            time: v.timestamp,
            badge: 'vision',
            title: `Analisa gambar dari ${v.customer_name}`,
            detail: v.message || v.media_url
          }))
        }
      },
      {
        id: 'dina',
        name: 'Nalan',
        role: 'Escalation Monitor',
        status: isEscalationAlert ? 'alert' : 'idle',
        bubble: isEscalationAlert
          ? `${sess.active_escalations} eskalasi butuh admin!`
          : (totalEscLogs > 0 ? `${resolvedEsc}/${totalEscLogs} eskalasi beres` : 'Semua sentimen aman'),
        kpi: {
          score: nalanKpiScore,
          label: 'Escalation Guard KPI',
          summary: totalEscLogs > 0
            ? `Mendeteksi ${totalEscLogs} eskalasi (${resolvedEsc} selesai, ${sess.active_escalations || 0} sedang ditangani admin).`
            : `Memantau ${aiReplies} respon AI — 0 komplain berat / eskalasi aktif.`,
          metrics: [
            { label: 'Eskalasi Aktif', value: `${sess.active_escalations || 0}` },
            { label: 'Total Log', value: `${totalEscLogs}` },
            { label: 'Negatif/Marah', value: `${stats.bad_sentiment_replies || 0}` }
          ],
          activities: escalationLogs.rows.map((e) => ({
            time: e.created_at,
            badge: e.resolved_at ? 'resolved' : 'alert',
            title: `${e.resolved_at ? 'Selesai' : 'Eskalasi'} • ${e.customer_name} (${e.trigger_type})`,
            detail: e.reason || e.trigger_message
          }))
        }
      },
      {
        id: 'budi',
        name: 'Aldi',
        role: 'Memory & DB Keeper',
        status: totalMessages > 0 ? 'working' : 'idle',
        bubble: `${totalMessages} pesan tersimpan`,
        kpi: {
          score: aldiKpiScore,
          label: 'Memory & DB KPI',
          summary: `Menyimpan ${totalMessages} pesan pada ${totalSessions} sesi aktif di PostgreSQL (Windowing maks 10 pesan/sesi).`,
          metrics: [
            { label: 'Total Pesan', value: `${totalMessages}` },
            { label: 'Total Sesi', value: `${totalSessions}` },
            { label: 'Balasan Admin', value: `${stats.admin_replies || 0}` }
          ],
          activities: sessionSummaries.rows.map((s) => ({
            time: s.last_at,
            badge: 'db',
            title: `Memori sesi ${s.customer_name} (${s.session_id})`,
            detail: `${s.msg_count} pesan tersimpan & terindeks di cs_support`
          }))
        }
      },
      {
        id: 'sari',
        name: 'Renal',
        role: 'Knowledge Base Curator',
        status: kbSections.length > 0 ? 'working' : 'idle',
        bubble: `${kbSections.length} bagian SOP aktif`,
        kpi: {
          score: renalKpiScore,
          label: 'SOP Readiness KPI',
          summary: `Menjaga ${kbSections.length} bab SOP, ${kbFaqCount} FAQ, dan ${kbWords} kata rujukan anti-halusinasi untuk Claude.`,
          metrics: [
            { label: 'Bab SOP', value: `${kbSections.length}` },
            { label: 'Jumlah FAQ', value: `${kbFaqCount}` },
            { label: 'Total Kata', value: `${kbWords}` }
          ],
          activities: kbSections.slice(0, 6).map((sec) => ({
            time: kbUpdatedAt,
            badge: 'sop',
            title: `SOP Aktif: ${sec}`,
            detail: 'Tersinkron real-time ke workflow n8n & Virtual Office'
          }))
        }
      }
    ];

    const workingCount = agents.filter((a) => a.status === 'working' || a.status === 'alert').length;

    const categories = { bug: 0, nanya_data: 0, human_error: 0, umum: 0 };
    for (const row of categoryRows.rows) {
      if (row.category in categories) categories[row.category] = row.count;
    }

    res.json({
      brand: BRAND_NAME,
      model: CLAUDE_MODEL,
      stats: {
        totalMessages,
        messagesToday: stats.messages_today || 0,
        aiReplies,
        totalVision,
        totalSessions,
        activeEscalations: sess.active_escalations || 0,
        workingAgents: workingCount,
        totalAgents: agents.length
      },
      categories,
      sentiments: sentimentRows.rows,
      agents,
      recentChats: recentChats.rows,
      activeEscalations: activeEscalations.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List WhatsApp sessions with latest message preview
app.get('/api/sessions', async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        s.session_id,
        COALESCE(NULLIF(s.customer_name, ''), s.session_id) AS customer_name,
        COALESCE(s.last_category, 'nanya_data') AS last_category,
        s.is_escalated,
        s.escalation_reason,
        s.escalated_at,
        s.bot_paused_until,
        (s.is_escalated = TRUE AND (s.bot_paused_until IS NULL OR s.bot_paused_until > NOW())) AS is_bot_paused,
        s.updated_at,
        h.message AS last_message,
        h.sender AS last_sender,
        h.sentiment AS last_sentiment,
        h.timestamp AS last_timestamp
      FROM chat_sessions s
      LEFT JOIN LATERAL (
        SELECT message, sender, sentiment, timestamp
        FROM chat_history
        WHERE chat_history.session_id = s.session_id
        ORDER BY timestamp DESC
        LIMIT 1
      ) h ON TRUE
      ORDER BY COALESCE(h.timestamp, s.updated_at) DESC
      LIMIT 50
    `);
    res.json({ sessions: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get messages for a WhatsApp session
app.get('/api/messages/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const [sessionRes, msgRes] = await Promise.all([
      pool.query(
        `SELECT session_id, customer_name, is_escalated, escalation_reason, bot_paused_until,
                (is_escalated = TRUE AND (bot_paused_until IS NULL OR bot_paused_until > NOW())) AS is_bot_paused
         FROM chat_sessions WHERE session_id = $1`,
        [sessionId]
      ),
      pool.query(
        `SELECT id, session_id, sender, message, media_url, sentiment, category, timestamp
         FROM chat_history WHERE session_id = $1 ORDER BY timestamp ASC LIMIT 100`,
        [sessionId]
      )
    ]);
    res.json({
      session: sessionRes.rows[0] || { session_id: sessionId, customer_name: sessionId, is_bot_paused: false },
      messages: msgRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Pause or Resume bot for a session (Human-in-the-Loop)
app.post('/api/sessions/:sessionId/toggle-pause', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const pause = Boolean(req.body && req.body.pause);

    if (pause) {
      await pool.query(
        `UPDATE chat_sessions
         SET is_escalated = TRUE,
             escalated_at = NOW(),
             escalation_reason = 'Di-pause manual dari Virtual Office',
             bot_paused_until = NOW() + INTERVAL '24 hours',
             updated_at = NOW()
         WHERE session_id = $1`,
        [sessionId]
      );
    } else {
      await pool.query(
        `UPDATE chat_sessions
         SET is_escalated = FALSE,
             bot_paused_until = NULL,
             escalation_reason = NULL,
             updated_at = NOW()
         WHERE session_id = $1`,
        [sessionId]
      );
      await pool.query(
        `UPDATE escalation_logs SET resolved_at = NOW() WHERE session_id = $1 AND resolved_at IS NULL`,
        [sessionId]
      );
    }

    res.json({ ok: true, sessionId, paused: pause });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manual Escalation from Web Virtual Office (Pause Bot + Log Escalation + Notify Admin & Customer via Fonnte)
app.post('/api/sessions/:sessionId/escalate', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const reason = String((req.body && req.body.reason) || '').trim() || 'Eskalasi manual dari MIA HQ Web';
    const notifyAdmin = req.body?.notifyAdmin !== false;
    const notifyCustomer = req.body?.notifyCustomer !== false;
    const pauseMinutes = Number(req.body?.pauseMinutes || 120);

    const [sessRes, lastMsgRes] = await Promise.all([
      pool.query(
        `SELECT session_id, COALESCE(NULLIF(customer_name, ''), session_id) AS customer_name, COALESCE(last_category, 'bug') AS last_category
         FROM chat_sessions WHERE session_id = $1`,
        [sessionId]
      ),
      pool.query(
        `SELECT message FROM chat_history WHERE session_id = $1 AND sender = 'user' ORDER BY timestamp DESC LIMIT 1`,
        [sessionId]
      )
    ]);

    const customerName = sessRes.rows[0]?.customer_name || sessionId;
    const category = sessRes.rows[0]?.last_category || 'bug';
    const lastUserMsg = lastMsgRes.rows[0]?.message || '-';

    // 1. Pause bot di chat_sessions & catat di escalation_logs (trigger_type = 'manual')
    await pool.query(
      `INSERT INTO chat_sessions (session_id, customer_name, is_escalated, escalated_at, escalation_reason, bot_paused_until, updated_at)
       VALUES ($1, $2, TRUE, NOW(), $3, NOW() + make_interval(mins => $4), NOW())
       ON CONFLICT (session_id) DO UPDATE SET
         is_escalated = TRUE,
         escalated_at = NOW(),
         escalation_reason = $3,
         bot_paused_until = NOW() + make_interval(mins => $4),
         updated_at = NOW()`,
      [sessionId, customerName, reason, pauseMinutes]
    );

    const logRes = await pool.query(
      `INSERT INTO escalation_logs (session_id, trigger_type, trigger_message, reason, category, admin_notified)
       VALUES ($1, 'manual', $2, $3, $4, $5)
       RETURNING id`,
      [sessionId, lastUserMsg, reason, category, Boolean(notifyAdmin && FONNTE_TOKEN && ADMIN_WHATSAPP)]
    );

    let adminNotified = false;
    let customerNotified = false;

    // 2. Kirim pesan pengalihan sopan ke Customer WA (opsional, default aktif)
    if (notifyCustomer && FONNTE_TOKEN) {
      const handoffText = `Halo Kak ${customerName}, percakapan Anda sedang dialihkan oleh tim kami ke *Admin / Tim Teknis ${BRAND_NAME}* untuk penanganan lebih lanjut. Mohon tunggu sebentar, tim kami akan segera menghubungi Anda di chat ini. 🙏`;
      try {
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: FONNTE_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: sessionId, message: handoffText, countryCode: '62' })
        });
        await pool.query(
          `INSERT INTO chat_history (session_id, sender, message, sentiment, category)
           VALUES ($1, 'admin', $2, 'neutral', $3)`,
          [sessionId, handoffText, category]
        );
        customerNotified = true;
      } catch {}
    }

    // 3. Kirim alert WA darurat ke Admin (opsional, default aktif)
    if (notifyAdmin && FONNTE_TOKEN && ADMIN_WHATSAPP) {
      const alertText = [
        `🚨 *ESKALASI MANUAL (WEB ${BRAND_NAME} HQ)* 🚨`,
        ``,
        `• *Customer*: ${customerName}`,
        `• *No. WA*: ${sessionId}`,
        `• *Kategori*: ${String(category).toUpperCase()}`,
        `• *Alasan*: ${reason}`,
        `• *Pesan Terakhir*: "${String(lastUserMsg).slice(0, 140)}"`,
        ``,
        `⏸️ *Bot otomatis di-PAUSE* selama ${pauseMinutes} menit.`,
        `👉 Jika sudah selesai ditangani, balas perintah berikut atau klik *Resume AI* di Virtual Office:`,
        ``,
        `*/resume ${sessionId}*`
      ].join('\n');
      try {
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: FONNTE_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: ADMIN_WHATSAPP, message: alertText, countryCode: '62' })
        });
        adminNotified = true;
      } catch {}
    }

    res.json({
      ok: true,
      escalationId: logRes.rows[0].id,
      sessionId,
      customerName,
      adminNotified,
      customerNotified
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Send manual human admin reply directly to customer WhatsApp via Fonnte
app.post('/api/sessions/:sessionId/reply', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const text = String((req.body && req.body.message) || '').trim();
    if (!text) return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });

    if (!FONNTE_TOKEN) {
      return res.status(500).json({ error: 'FONNTE_TOKEN belum dikonfigurasi.' });
    }

    const fonnteRes = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: FONNTE_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ target: sessionId, message: text, countryCode: '62' })
    });
    const fonnteData = await fonnteRes.json().catch(() => ({}));

    const inserted = await pool.query(
      `INSERT INTO chat_history (session_id, sender, message, sentiment)
       VALUES ($1, 'admin', $2, 'neutral') RETURNING id, timestamp`,
      [sessionId, text]
    );

    res.json({ ok: true, id: inserted.rows[0].id, fonnte: fonnteData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Direct chat with AI Agents inside the Virtual Office (powered by Claude + SOP)
app.post('/api/agent-chat', async (req, res) => {
  try {
    const { agentId = 'mia', message = '', history = [] } = req.body || {};
    const userMsg = String(message).trim();
    if (!userMsg) return res.status(400).json({ error: 'Pesan kosong.' });
    if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY belum terpasang.' });

    const kb = readKnowledgeBase();
    const personas = {
      mia: `Anda adalah ${BRAND_NAME}, Lead Virtual AI Customer Support & Helpdesk. Jawab ramah, solutif, ringkas dalam Bahasa Indonesia berdasarkan SOP & Knowledge Base di bawah.`,
      raka: `Anda adalah Rei, Vision & Bug Analyst di tim Customer Support ${BRAND_NAME}. Fokus membantu menganalisa bug, kode error, dan panduan troubleshooting teknis berdasarkan SOP.`,
      dina: `Anda adalah Nalan, Escalation Monitor di tim ${BRAND_NAME}. Bantu admin memahami status eskalasi, SOP handoff, dan penanganan komplain berat.`,
      budi: `Anda adalah Aldi, Memory & DB Keeper di tim ${BRAND_NAME}. Bantu admin menjelaskan cara kerja memori percakapan windowing PostgreSQL dan struktur data chat.`,
      sari: `Anda adalah Renal, Knowledge Base Curator di tim ${BRAND_NAME}. Bantu admin mengecek atau merancang perbaikan isi SOP & Knowledge Base.`
    };

    const system = `${personas[agentId] || personas.mia}\n\nJawab ringkas (2-5 kalimat atau bullet singkat) agar nyaman dibaca di panel chat Virtual Office. Jangan mengarang info di luar Knowledge Base.\n\n=== SOP & KNOWLEDGE BASE ===\n${kb}`;

    const messages = [];
    for (const h of Array.isArray(history) ? history.slice(-8) : []) {
      const role = h.role === 'assistant' ? 'assistant' : 'user';
      const content = String(h.content || '').trim();
      if (!content) continue;
      if (messages.length > 0 && messages[messages.length - 1].role === role) {
        messages[messages.length - 1].content += `\n${content}`;
      } else {
        messages.push({ role, content });
      }
    }
    while (messages.length > 0 && messages[0].role !== 'user') messages.shift();
    if (messages.length > 0 && messages[messages.length - 1].role === 'user') {
      messages[messages.length - 1].content += `\n${userMsg}`;
    } else {
      messages.push({ role: 'user', content: userMsg });
    }

    const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 600,
        temperature: 0.3,
        system,
        messages
      })
    });

    const data = await claudeRes.json();
    if (!claudeRes.ok) {
      return res.status(claudeRes.status).json({ error: (data.error && data.error.message) || 'Claude API error' });
    }

    const reply = (data.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n')
      .trim();

    res.json({ reply: reply || 'Maaf, saya tidak menerima respon.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Read & update SOP Knowledge Base right from the Virtual Office UI
app.get('/api/knowledge-base', (_req, res) => {
  res.json({ content: readKnowledgeBase(), path: KB_PATH });
});

app.put('/api/knowledge-base', (req, res) => {
  try {
    const content = String((req.body && req.body.content) || '');
    if (!content.trim()) return res.status(400).json({ error: 'Isi Knowledge Base tidak boleh kosong.' });
    fs.writeFileSync(KB_PATH, content, 'utf8');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// REPORTING ENGINE: DAILY, WEEKLY, MONTHLY (+ CSV EXPORT & SEND TO WA ADMIN)
// ============================================================================
function resolveDateRange(periodRaw, dateRaw) {
  const period = ['daily', 'weekly', 'monthly'].includes(String(periodRaw || '').toLowerCase())
    ? String(periodRaw).toLowerCase()
    : 'daily';

  const nowJkt = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n) => String(n).padStart(2, '0');
  const todayStr = `${nowJkt.getFullYear()}-${pad(nowJkt.getMonth() + 1)}-${pad(nowJkt.getDate())}`;

  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(dateRaw || '')) ? String(dateRaw) : todayStr;
  const [y, m, d] = refDate.split('-').map(Number);

  let startDate = refDate;
  let endExclusive = refDate;
  let label = '';

  if (period === 'daily') {
    const endObj = new Date(Date.UTC(y, m - 1, d + 1));
    endExclusive = endObj.toISOString().slice(0, 10);
    label = `Daily Report (${refDate})`;
  } else if (period === 'weekly') {
    const startObj = new Date(Date.UTC(y, m - 1, d - 6));
    const endObj = new Date(Date.UTC(y, m - 1, d + 1));
    startDate = startObj.toISOString().slice(0, 10);
    endExclusive = endObj.toISOString().slice(0, 10);
    label = `Weekly Report (${startDate} s/d ${refDate})`;
  } else {
    const startObj = new Date(Date.UTC(y, m - 1, 1));
    const endObj = new Date(Date.UTC(y, m, 1));
    startDate = startObj.toISOString().slice(0, 10);
    endExclusive = endObj.toISOString().slice(0, 10);
    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    label = `Monthly Report (${monthNames[m - 1]} ${y})`;
  }

  return {
    period,
    refDate,
    startDate,
    endExclusive,
    label,
    startIso: `${startDate}T00:00:00+07:00`,
    endIso: `${endExclusive}T00:00:00+07:00`
  };
}

async function buildReportData(periodRaw, dateRaw) {
  const range = resolveDateRange(periodRaw, dateRaw);
  const params = [range.startIso, range.endIso];

  const trendSql = range.period === 'daily'
    ? `SELECT TO_CHAR(timestamp AT TIME ZONE 'Asia/Jakarta', 'HH24:00') AS bucket,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE sender = 'assistant')::int AS ai_replies,
              COUNT(*) FILTER (WHERE sender = 'assistant' AND category = 'bug')::int AS bugs
       FROM chat_history
       WHERE timestamp >= $1 AND timestamp < $2
       GROUP BY bucket
       ORDER BY bucket ASC`
    : `SELECT TO_CHAR(timestamp AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS bucket,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE sender = 'assistant')::int AS ai_replies,
              COUNT(*) FILTER (WHERE sender = 'assistant' AND category = 'bug')::int AS bugs
       FROM chat_history
       WHERE timestamp >= $1 AND timestamp < $2
       GROUP BY bucket
       ORDER BY bucket ASC`;

  const [summaryRes, catRes, sentRes, escRes, trendRes, detailRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(DISTINCT session_id)::int AS unique_sessions,
        COUNT(*)::int AS total_messages,
        COUNT(*) FILTER (WHERE sender = 'user')::int AS user_messages,
        COUNT(*) FILTER (WHERE sender = 'assistant')::int AS ai_replies,
        COUNT(*) FILTER (WHERE sender = 'admin')::int AS admin_replies,
        COUNT(*) FILTER (WHERE media_url IS NOT NULL AND media_url <> '')::int AS vision_images,
        COUNT(*) FILTER (WHERE sender = 'assistant' AND sentiment IN ('positive', 'neutral'))::int AS good_sentiments
      FROM chat_history
      WHERE timestamp >= $1 AND timestamp < $2
    `, params),
    pool.query(`
      SELECT COALESCE(category, 'nanya_data') AS category, COUNT(*)::int AS count
      FROM chat_history
      WHERE sender = 'assistant' AND timestamp >= $1 AND timestamp < $2
      GROUP BY COALESCE(category, 'nanya_data')
    `, params),
    pool.query(`
      SELECT COALESCE(sentiment, 'neutral') AS sentiment, COUNT(*)::int AS count
      FROM chat_history
      WHERE sender = 'assistant' AND timestamp >= $1 AND timestamp < $2
      GROUP BY COALESCE(sentiment, 'neutral')
    `, params),
    pool.query(`
      SELECT
        COUNT(*)::int AS total_escalations,
        COUNT(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS resolved_escalations,
        COUNT(*) FILTER (WHERE resolved_at IS NULL)::int AS open_escalations
      FROM escalation_logs
      WHERE created_at >= $1 AND created_at < $2
    `, params),
    pool.query(trendSql, params),
    pool.query(`
      SELECT
        h.id,
        h.session_id,
        COALESCE(NULLIF(s.customer_name, ''), h.session_id) AS customer_name,
        h.sender,
        COALESCE(h.category, 'nanya_data') AS category,
        COALESCE(h.sentiment, 'neutral') AS sentiment,
        h.media_url,
        LEFT(h.message, 220) AS message,
        TO_CHAR(h.timestamp AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS time_wib
      FROM chat_history h
      LEFT JOIN chat_sessions s ON s.session_id = h.session_id
      WHERE h.sender = 'assistant' AND h.timestamp >= $1 AND h.timestamp < $2
      ORDER BY h.timestamp DESC
      LIMIT 200
    `, params)
  ]);

  const s = summaryRes.rows[0] || {};
  const e = escRes.rows[0] || {};
  const categories = { bug: 0, nanya_data: 0, human_error: 0, umum: 0 };
  for (const r of catRes.rows) {
    if (r.category in categories) categories[r.category] = r.count;
  }

  const sentiments = { positive: 0, neutral: 0, negative: 0, angry: 0 };
  for (const r of sentRes.rows) {
    if (r.sentiment in sentiments) sentiments[r.sentiment] = r.count;
  }

  const aiReplies = s.ai_replies || 0;
  const goodSentimentPct = aiReplies > 0 ? Math.round(((s.good_sentiments || 0) / aiReplies) * 100) : 0;
  const escResolutionPct = (e.total_escalations || 0) > 0
    ? Math.round(((e.resolved_escalations || 0) / e.total_escalations) * 100)
    : 100;

  return {
    brand: BRAND_NAME,
    generatedAt: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB',
    range,
    summary: {
      uniqueSessions: s.unique_sessions || 0,
      totalMessages: s.total_messages || 0,
      userMessages: s.user_messages || 0,
      aiReplies,
      adminReplies: s.admin_replies || 0,
      visionImages: s.vision_images || 0,
      goodSentimentPct,
      totalEscalations: e.total_escalations || 0,
      resolvedEscalations: e.resolved_escalations || 0,
      openEscalations: e.open_escalations || 0,
      escResolutionPct
    },
    categories,
    sentiments,
    trend: trendRes.rows,
    items: detailRes.rows
  };
}

app.get('/api/reports', async (req, res) => {
  try {
    const report = await buildReportData(req.query.period, req.query.date);
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reports/export.csv', async (req, res) => {
  try {
    const report = await buildReportData(req.query.period, req.query.date);
    const catLabel = { bug: 'Bugs', nanya_data: 'Data', human_error: 'Human Error', umum: 'Umum' };
    const escCsv = (val) => `"${String(val || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

    const lines = [
      ['Waktu (WIB)', 'No. WhatsApp', 'Nama Pengguna', 'Kategori', 'Sentimen', 'Ringkasan Balasan AI'].join(',')
    ];
    for (const row of report.items) {
      lines.push([
        escCsv(row.time_wib),
        escCsv(row.session_id),
        escCsv(row.customer_name),
        escCsv(catLabel[row.category] || row.category),
        escCsv(row.sentiment),
        escCsv(row.message)
      ].join(','));
    }

    const filename = `report-${report.range.period}-${report.range.refDate}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // Prefix UTF-8 BOM agar Excel langsung menampilkan karakter Indonesia rapi
    res.send('\uFEFF' + lines.join('\r\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reports/send-wa', async (req, res) => {
  try {
    if (!FONNTE_TOKEN || !ADMIN_WHATSAPP) {
      return res.status(400).json({ error: 'FONNTE_TOKEN atau ADMIN_WHATSAPP belum dikonfigurasi.' });
    }
    const { period = 'daily', date = '' } = req.body || {};
    const r = await buildReportData(period, date);
    const msg = [
      `📊 *${r.brand} — ${r.range.label.toUpperCase()}*`,
      `_Dibuat: ${r.generatedAt}_`,
      ``,
      `*Ringkasan Operasional*`,
      `• Sesi Unik: *${r.summary.uniqueSessions}*`,
      `• Total Pesan: *${r.summary.totalMessages}* (User: ${r.summary.userMessages}, AI: ${r.summary.aiReplies}, Admin: ${r.summary.adminReplies})`,
      `• Gambar / Vision (Rei): *${r.summary.visionImages}*`,
      `• Sentimen Baik (MIA): *${r.summary.goodSentimentPct}%*`,
      `• Eskalasi (Nalan): *${r.summary.totalEscalations}* (Selesai: ${r.summary.resolvedEscalations}, Aktif: ${r.summary.openEscalations})`,
      ``,
      `*Kategori Pengaduan*`,
      `• 🐛 Bugs: *${r.categories.bug}*`,
      `• 📊 Data: *${r.categories.nanya_data}*`,
      `• 🙋 Human Error: *${r.categories.human_error}*`,
      `• 💬 Umum: *${r.categories.umum}*`
    ].join('\n');

    const fonnteRes = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: FONNTE_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ target: ADMIN_WHATSAPP, message: msg, countryCode: '62' })
    });
    const fonnteData = await fonnteRes.json().catch(() => ({}));
    res.json({ ok: true, target: ADMIN_WHATSAPP, fonnte: fonnteData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[MIA Virtual Office] Running on http://localhost:${PORT}`);
});
