const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Pool } = require('pg');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT || 3000);
const BRAND_NAME = process.env.BRAND_NAME || 'MIA';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const FONNTE_TOKEN = process.env.FONNTE_TOKEN || '';
const ADMIN_WHATSAPP = process.env.ADMIN_WHATSAPP || '';
const KB_PATH = process.env.KB_PATH || '/data/knowledge-base/sop-knowledge-base.md';

// ============================================================================
// SECURITY CONFIG — FAIL FAST (K1, T6, S1, S2)
// ============================================================================
const OFFICE_ADMIN_USER = String(process.env.OFFICE_ADMIN_USER || '').trim();
const OFFICE_ADMIN_PASSWORD_HASH = String(process.env.OFFICE_ADMIN_PASSWORD_HASH || '').trim();
const OFFICE_SESSION_SECRET = String(process.env.OFFICE_SESSION_SECRET || '').trim();
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || 'false').toLowerCase() === 'true';
const CHAT_RETENTION_DAYS = Math.max(0, Math.min(3650, Number(process.env.CHAT_RETENTION_DAYS || 90)));

const ALLOWED_ORIGINS = new Set(
  String(process.env.OFFICE_ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const PUBLIC_BASE_URL = String(
  process.env.PUBLIC_BASE_URL ||
  Array.from(ALLOWED_ORIGINS).find((o) => o.startsWith('https://')) ||
  Array.from(ALLOWED_ORIGINS)[0] ||
  'http://localhost:3000'
).trim().replace(/\/+$/, '');

const TICKET_STATUS_LABELS = {
  open: 'Open (Menunggu Penanganan)',
  in_progress: 'In Progress (Sedang Ditangani)',
  waiting_user: 'Menunggu Konfirmasi Pelapor',
  resolved: 'Resolved (Selesai)',
  closed: 'Closed (Ditutup)'
};

const TICKET_STATUS_EMOJI = {
  open: '🟡',
  in_progress: '🔵',
  waiting_user: '🟠',
  resolved: '✅',
  closed: '⚫'
};

function generateTrackingToken() {
  return crypto.randomBytes(16).toString('hex');
}

function buildTrackingUrl(token) {
  return `${PUBLIC_BASE_URL}/t/${token}`;
}

function formatTicketCode(ticketId) {
  const nowJkt = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const ymd = `${nowJkt.getFullYear()}${pad(nowJkt.getMonth() + 1)}${pad(nowJkt.getDate())}`;
  return `MIA-${ymd}-${pad(ticketId, 4)}`;
}

// A.3: Pastikan nomor WA tidak pernah dipakai sebagai nama publik
function safePublicCustomerName(rawName) {
  const cleaned = String(rawName || '').trim().slice(0, 120);
  if (!cleaned || /^\+?[0-9\s()-]{8,20}$/.test(cleaned)) {
    return 'Pelanggan';
  }
  return cleaned;
}

// B.6: Ubah alasan teknis internal menjadi topik ramah baca untuk pelapor
function friendlyTicketSubject(rawReason, category) {
  const text = String(rawReason || '').trim().slice(0, 180);
  const isInternalReason = !text
    || /^Terdeteksi kata kunci eskalasi/i.test(text)
    || /^Sentimen pelanggan/i.test(text)
    || /^Eskalasi (otomatis|manual)/i.test(text);
  if (!isInternalReason) return text;
  const byCat = {
    bug: 'Laporan Gangguan Teknis / Bug Sistem',
    nanya_data: 'Permintaan Bantuan & Informasi Data',
    human_error: 'Bantuan Kendala Penggunaan / Akun',
    umum: 'Permintaan Bantuan Customer Support'
  };
  return byCat[category] || 'Permintaan Bantuan Customer Support';
}

function validateStartupConfig() {
  const errors = [];
  if (!OFFICE_ADMIN_USER) {
    errors.push('OFFICE_ADMIN_USER wajib diisi di .env');
  }
  if (!/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/i.test(OFFICE_ADMIN_PASSWORD_HASH)) {
    errors.push('OFFICE_ADMIN_PASSWORD_HASH wajib diisi dengan format scrypt$<salt>$<hash> (jalankan: node scripts/hash-password.js "<password>")');
  }
  if (OFFICE_SESSION_SECRET.length < 32) {
    errors.push('OFFICE_SESSION_SECRET wajib diisi minimal 32 karakter acak');
  }
  if (!process.env.PGPASSWORD) {
    errors.push('PGPASSWORD (OFFICE_DB_PASSWORD) wajib diisi di .env');
  }
  if (errors.length > 0) {
    console.error('[MIA HQ SECURITY] Konfigurasi wajib belum lengkap — server menolak start:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}

validateStartupConfig();

const pool = new Pool({
  host: process.env.PGHOST || 'postgres',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'cs_support',
  user: process.env.PGUSER || 'cs_office_user',
  password: process.env.PGPASSWORD
});

pool.on('error', (err) => {
  console.error('[MIA HQ ERROR] Koneksi database:', err.message);
});

// ============================================================================
// CRYPTO & SESSION HELPERS (K1, S1)
// ============================================================================
const SESSION_COOKIE_NAME = 'mia_sid';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam
const MAX_SESSIONS = 500;
const sessions = new Map(); // sid -> { user, csrfToken, createdAt, expiresAt }

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, hashHex] = parts;
  try {
    const derived = crypto.scryptSync(String(password || ''), saltHex, 64, {
      N: 16384,
      r: 8,
      p: 1
    });
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signSessionId(sid) {
  const sig = crypto
    .createHmac('sha256', OFFICE_SESSION_SECRET)
    .update(sid)
    .digest('hex');
  return `${sid}.${sig}`;
}

function verifySignedSessionCookie(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return null;
  const dotIdx = rawValue.indexOf('.');
  if (dotIdx <= 0) return null;
  const sid = rawValue.slice(0, dotIdx);
  const sig = rawValue.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', OFFICE_SESSION_SECRET)
    .update(sid)
    .digest('hex');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  return sid;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(res, signedValue, maxAgeSec) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(signedValue)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${maxAgeSec}`
  ];
  if (COOKIE_SECURE) {
    attrs.push('Secure');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res) {
  setSessionCookie(res, '', 0);
}

function getActiveSession(req) {
  const cookies = parseCookies(req);
  const sid = verifySignedSessionCookie(cookies[SESSION_COOKIE_NAME]);
  if (!sid) return null;
  const record = sessions.get(sid);
  if (!record) return null;
  if (Date.now() > record.expiresAt) {
    sessions.delete(sid);
    return null;
  }
  return { sid, ...record };
}

function createSession(username) {
  // Evict expired sessions & bound memory
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (now > v.expiresAt) sessions.delete(k);
  }
  if (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }

  const sid = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, {
    user: username,
    csrfToken,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  });
  return { sid, csrfToken };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (now > v.expiresAt) sessions.delete(k);
  }
}, 10 * 60 * 1000).unref();

// ============================================================================
// RATE LIMITER (S4)
// ============================================================================
function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map(); // ip -> number[]
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(ip);
      else hits.set(ip, fresh);
    }
  }, Math.max(windowMs, 60_000)).unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(ip) || []).filter((t) => t > cutoff);
    if (recent.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: message || 'Terlalu banyak permintaan. Coba lagi beberapa saat.' });
    }
    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}

const apiGeneralLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 180,
  message: 'Batas permintaan API tercapai. Tunggu sebentar.'
});
const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit.'
});
const aiChatLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Batas chat AI tercapai (20 pesan / 15 menit). Coba lagi nanti.'
});
const waActionLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Batas aksi WhatsApp tercapai (30 aksi / 15 menit). Coba lagi nanti.'
});
const publicTicketLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 30,
  message: 'Terlalu banyak permintaan pengecekan tiket. Coba lagi beberapa menit.'
});

// ============================================================================
// SECURITY HEADERS & GLOBAL MIDDLEWARE (K4, S1, S3)
// ============================================================================
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.json({ limit: '512kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/', apiGeneralLimiter);

// ============================================================================
// AUTH & CSRF MIDDLEWARE (K1, S1)
// ============================================================================
function extractRequestOrigin(req) {
  const origin = req.headers.origin;
  if (origin) return String(origin).trim().replace(/\/+$/, '');
  const referer = req.headers.referer;
  if (referer) {
    try {
      const parsed = new URL(referer);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return '';
    }
  }
  return '';
}

function isOriginAllowed(req) {
  const origin = extractRequestOrigin(req);
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin);
}

function requireAuth(req, res, next) {
  const session = getActiveSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Sesi tidak valid atau sudah berakhir. Silakan login kembali.' });
  }
  req.session = session;
  next();
}

function requireCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next();

  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Permintaan ditolak (Origin tidak diizinkan).' });
  }

  const token = String(req.headers['x-csrf-token'] || '');
  if (!req.session || !timingSafeEqualStr(token, req.session.csrfToken)) {
    return res.status(403).json({ error: 'Token CSRF tidak valid. Muat ulang halaman dan coba lagi.' });
  }
  next();
}

// ============================================================================
// VALIDATION & ERROR HELPERS (S3)
// ============================================================================
function isValidSessionId(sessionId) {
  return /^[0-9]{8,16}$/.test(String(sessionId || ''));
}

function handleInternalError(res, context, err) {
  console.error(`[MIA HQ ERROR] ${context}:`, err);
  return res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
}

function readKnowledgeBase() {
  try {
    return fs.readFileSync(KB_PATH, 'utf8');
  } catch {
    return '# Knowledge Base belum tersedia.';
  }
}

// ============================================================================
// PUBLIC ENDPOINTS (Health + Auth)
// ============================================================================
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('[MIA HQ ERROR] healthcheck:', err);
    res.status(500).json({ status: 'error' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const session = getActiveSession(req);
  if (!session) {
    return res.json({ authenticated: false, brand: BRAND_NAME });
  }
  return res.json({
    authenticated: true,
    user: session.user,
    csrfToken: session.csrfToken,
    brand: BRAND_NAME
  });
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  }

  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  const userOk = timingSafeEqualStr(username, OFFICE_ADMIN_USER);
  const passOk = verifyPassword(password, OFFICE_ADMIN_PASSWORD_HASH);

  if (!userOk || !passOk) {
    return res.status(401).json({ error: 'Username atau password salah.' });
  }

  const { sid, csrfToken } = createSession(OFFICE_ADMIN_USER);
  setSessionCookie(res, signSessionId(sid), Math.floor(SESSION_TTL_MS / 1000));

  return res.json({
    authenticated: true,
    user: OFFICE_ADMIN_USER,
    csrfToken,
    brand: BRAND_NAME
  });
});

app.post('/api/auth/logout', requireAuth, requireCsrf, (req, res) => {
  sessions.delete(req.session.sid);
  clearSessionCookie(res);
  return res.json({ ok: true });
});

// ============================================================================
// PUBLIC REPORTER TICKET TRACKING PORTAL (Read-Only, Unguessable Token, Zero PII)
// ============================================================================
app.get('/t/:token', (req, res) => {
  const token = String(req.params.token || '');
  if (!/^[0-9a-f]{24,64}$/i.test(token)) {
    return res.status(404).send('Tiket tidak ditemukan.');
  }
  return res.sendFile(path.join(__dirname, 'public', 'ticket.html'));
});

app.get('/api/public/tickets/:token', publicTicketLimiter, async (req, res) => {
  try {
    const token = String(req.params.token || '');
    if (!/^[0-9a-f]{24,64}$/i.test(token)) {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }

    // A.2 & A.3 ZERO PII: Jangan pernah kembalikan session_id (no. WA), summary mentah chat, atau username admin (updated_by)!
    const ticketRes = await pool.query(
      `SELECT id, ticket_code, customer_name, category, priority, status, subject,
              assigned_to, created_at, updated_at, resolved_at
       FROM support_tickets
       WHERE tracking_token = $1
       LIMIT 1`,
      [token]
    );
    if (ticketRes.rows.length === 0) {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }
    const ticket = ticketRes.rows[0];
    const updatesRes = await pool.query(
      `SELECT id, status, note, actor, created_at
       FROM ticket_updates
       WHERE ticket_id = $1 AND is_public = TRUE
       ORDER BY created_at ASC`,
      [ticket.id]
    );

    return res.json({
      brand: BRAND_NAME,
      ticket: {
        ticket_code: ticket.ticket_code,
        customer_name: safePublicCustomerName(ticket.customer_name),
        category: ticket.category,
        priority: ticket.priority,
        status: ticket.status,
        status_label: TICKET_STATUS_LABELS[ticket.status] || ticket.status,
        subject: friendlyTicketSubject(ticket.subject, ticket.category),
        assigned_to: ticket.assigned_to || 'Tim Support',
        created_at: ticket.created_at,
        updated_at: ticket.updated_at,
        resolved_at: ticket.resolved_at
      },
      updates: updatesRes.rows
    });
  } catch (err) {
    return handleInternalError(res, 'GET /api/public/tickets/:token', err);
  }
});

// ============================================================================
// ALL REMAINING /api/* ROUTES REQUIRE AUTHENTICATION + CSRF (K1, S1)
// ============================================================================
app.use('/api/', requireAuth, requireCsrf);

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

    let openTickets = 0;
    try {
      const tRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM support_tickets WHERE status IN ('open', 'in_progress', 'waiting_user')`
      );
      openTickets = tRes.rows[0]?.cnt || 0;
    } catch {
      openTickets = 0;
    }

    res.json({
      brand: BRAND_NAME,
      model: CLAUDE_MODEL,
      publicBaseUrl: PUBLIC_BASE_URL,
      stats: {
        totalMessages,
        messagesToday: stats.messages_today || 0,
        aiReplies,
        totalVision,
        totalSessions,
        activeEscalations: sess.active_escalations || 0,
        openTickets,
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
    return handleInternalError(res, 'GET /api/state', err);
  }
});

// List WhatsApp sessions with latest message preview & latest escalation/ticket metadata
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
        h.timestamp AS last_timestamp,
        e.id AS latest_escalation_id,
        e.ticket_approval_status,
        t.id AS ticket_id,
        t.ticket_code,
        t.tracking_token,
        t.status AS ticket_status
      FROM chat_sessions s
      LEFT JOIN LATERAL (
        SELECT message, sender, sentiment, timestamp
        FROM chat_history
        WHERE chat_history.session_id = s.session_id
        ORDER BY timestamp DESC
        LIMIT 1
      ) h ON TRUE
      LEFT JOIN LATERAL (
        SELECT id, ticket_approval_status, ticket_id
        FROM escalation_logs
        WHERE escalation_logs.session_id = s.session_id
        ORDER BY created_at DESC
        LIMIT 1
      ) e ON TRUE
      LEFT JOIN support_tickets t ON t.id = e.ticket_id
      ORDER BY COALESCE(h.timestamp, s.updated_at) DESC
      LIMIT 50
    `);
    res.json({ sessions: result.rows });
  } catch (err) {
    return handleInternalError(res, 'GET /api/sessions', err);
  }
});

// Get messages for a WhatsApp session
app.get('/api/messages/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'Format sessionId tidak valid.' });
    }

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
    return handleInternalError(res, 'GET /api/messages/:sessionId', err);
  }
});

// Pause or Resume bot for a session (Human-in-the-Loop — 100% controlled via Authenticated Web UI)
app.post('/api/sessions/:sessionId/toggle-pause', waActionLimiter, async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'Format sessionId tidak valid.' });
    }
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
    return handleInternalError(res, 'POST /api/sessions/:sessionId/toggle-pause', err);
  }
});

// Manual Escalation from Web Virtual Office (Pause Bot + Log Escalation + Notify Admin & Customer via Fonnte)
app.post('/api/sessions/:sessionId/escalate', waActionLimiter, async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'Format sessionId tidak valid.' });
    }

    const reason = String((req.body && req.body.reason) || '').trim().slice(0, 300) || 'Eskalasi manual dari MIA HQ Web';
    const notifyAdmin = req.body?.notifyAdmin !== false;
    const notifyCustomer = req.body?.notifyCustomer !== false;
    const rawPause = Number(req.body?.pauseMinutes || 120);
    const pauseMinutes = Number.isFinite(rawPause) ? Math.max(5, Math.min(10080, Math.round(rawPause))) : 120;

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
      } catch (err) {
        console.error('[MIA HQ WARN] Gagal kirim notifikasi customer Fonnte:', err.message);
      }
    }

    if (notifyAdmin && FONNTE_TOKEN && ADMIN_WHATSAPP) {
      const escId = logRes.rows[0].id;
      const alertText = [
        `🚨 *ESKALASI MANUAL (#ESC-${escId} — ${BRAND_NAME} HQ)* 🚨`,
        ``,
        `• *Pelapor*: ${customerName}`,
        `• *No. WA*: ${sessionId}`,
        `• *Kategori*: ${String(category).toUpperCase()}`,
        `• *Alasan*: ${reason}`,
        `• *Pesan Terakhir*: "${String(lastUserMsg).slice(0, 140)}"`,
        ``,
        `⏸️ *Bot otomatis di-PAUSE* selama ${pauseMinutes} menit.`,
        ``,
        `🎫 *Apakah ingin dibuatkan tiket monitoring untuk pelapor?*`,
        `• Balas *YA ${escId}* → Buat tiket & kirim link tracking ke pelapor`,
        `• Balas *TIDAK ${escId}* → Tidak perlu tiket`,
        `• Atau klik *Buat Tiket* / *Resume AI* di Dashboard: ${PUBLIC_BASE_URL}`
      ].join('\n');
      try {
        await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: FONNTE_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: ADMIN_WHATSAPP, message: alertText, countryCode: '62' })
        });
        adminNotified = true;
      } catch (err) {
        console.error('[MIA HQ WARN] Gagal kirim alert admin Fonnte:', err.message);
      }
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
    return handleInternalError(res, 'POST /api/sessions/:sessionId/escalate', err);
  }
});

// Send manual human admin reply directly to customer WhatsApp via Fonnte
app.post('/api/sessions/:sessionId/reply', waActionLimiter, async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({ error: 'Format sessionId tidak valid.' });
    }

    const text = String((req.body && req.body.message) || '').trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });

    if (!FONNTE_TOKEN) {
      return res.status(503).json({ error: 'Layanan WhatsApp gateway belum dikonfigurasi.' });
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

    res.json({ ok: true, id: inserted.rows[0].id, delivered: Boolean(fonnteRes.ok && fonnteData.status !== false) });
  } catch (err) {
    return handleInternalError(res, 'POST /api/sessions/:sessionId/reply', err);
  }
});

// Direct chat with AI Agents inside the Virtual Office (powered by Claude + SOP)
app.post('/api/agent-chat', aiChatLimiter, async (req, res) => {
  try {
    const { agentId = 'mia', message = '', history = [] } = req.body || {};
    const userMsg = String(message).trim().slice(0, 4000);
    if (!userMsg) return res.status(400).json({ error: 'Pesan kosong.' });
    if (!ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Layanan AI belum dikonfigurasi.' });

    const kb = readKnowledgeBase();
    const personas = {
      mia: `Anda adalah ${BRAND_NAME}, Lead Virtual AI Customer Support & Helpdesk. Jawab ramah, solutif, ringkas dalam Bahasa Indonesia berdasarkan SOP & Knowledge Base di bawah.`,
      raka: `Anda adalah Rei, Vision & Bug Analyst di tim Customer Support ${BRAND_NAME}. Fokus membantu menganalisa bug, kode error, dan panduan troubleshooting teknis berdasarkan SOP.`,
      dina: `Anda adalah Nalan, Escalation Monitor di tim ${BRAND_NAME}. Bantu admin memahami status eskalasi, SOP handoff, dan penanganan komplain berat.`,
      budi: `Anda adalah Aldi, Memory & DB Keeper di tim ${BRAND_NAME}. Bantu admin menjelaskan cara kerja memori percakapan windowing PostgreSQL dan struktur data chat.`,
      sari: `Anda adalah Renal, Knowledge Base Curator di tim ${BRAND_NAME}. Bantu admin mengecek atau merancang perbaikan isi SOP & Knowledge Base.`
    };

    const safeAgentId = Object.prototype.hasOwnProperty.call(personas, agentId) ? agentId : 'mia';
    const system = `${personas[safeAgentId]}\n\nJawab ringkas (2-5 kalimat atau bullet singkat) agar nyaman dibaca di panel chat Virtual Office. Jangan mengarang info di luar Knowledge Base.\n\n=== SOP & KNOWLEDGE BASE ===\n${kb}`;

    const messages = [];
    for (const h of Array.isArray(history) ? history.slice(-8) : []) {
      const role = h.role === 'assistant' ? 'assistant' : 'user';
      const content = String(h.content || '').trim().slice(0, 2000);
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

    const data = await claudeRes.json().catch(() => ({}));
    if (!claudeRes.ok) {
      console.error('[MIA HQ ERROR] Claude API upstream:', claudeRes.status, data?.error?.type || 'unknown');
      return res.status(502).json({ error: 'Gagal mendapatkan respon dari layanan AI.' });
    }

    const reply = (data.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n')
      .trim();

    res.json({ reply: reply || 'Maaf, saya tidak menerima respon.' });
  } catch (err) {
    return handleInternalError(res, 'POST /api/agent-chat', err);
  }
});

// Read & update SOP Knowledge Base right from the Virtual Office UI
app.get('/api/knowledge-base', (_req, res) => {
  res.json({ content: readKnowledgeBase() });
});

app.put('/api/knowledge-base', (req, res) => {
  try {
    const content = String((req.body && req.body.content) || '');
    if (!content.trim()) return res.status(400).json({ error: 'Isi Knowledge Base tidak boleh kosong.' });
    if (Buffer.byteLength(content, 'utf8') > 200 * 1024) {
      return res.status(413).json({ error: 'Ukuran Knowledge Base maksimal 200 KB.' });
    }
    fs.writeFileSync(KB_PATH, content, 'utf8');
    res.json({ ok: true });
  } catch (err) {
    return handleInternalError(res, 'PUT /api/knowledge-base', err);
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
    return handleInternalError(res, 'GET /api/reports', err);
  }
});

app.get('/api/reports/export.csv', async (req, res) => {
  try {
    const report = await buildReportData(req.query.period, req.query.date);
    const catLabel = { bug: 'Bugs', nanya_data: 'Data', human_error: 'Human Error', umum: 'Umum' };
    // Neutralize CSV formula injection (=, +, -, @, tab, CR)
    const escCsv = (val) => {
      let str = String(val || '').replace(/\r?\n/g, ' ');
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };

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
    res.send('\uFEFF' + lines.join('\r\n'));
  } catch (err) {
    return handleInternalError(res, 'GET /api/reports/export.csv', err);
  }
});

app.post('/api/reports/send-wa', waActionLimiter, async (req, res) => {
  try {
    if (!FONNTE_TOKEN || !ADMIN_WHATSAPP) {
      return res.status(503).json({ error: 'Konfigurasi WhatsApp gateway atau nomor admin belum lengkap.' });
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
    res.json({ ok: true, delivered: Boolean(fonnteRes.ok && fonnteData.status !== false) });
  } catch (err) {
    return handleInternalError(res, 'POST /api/reports/send-wa', err);
  }
});

// ============================================================================
// TICKETING & REPORTER MONITORING MANAGEMENT (Authenticated Admin APIs)
// ============================================================================
app.get('/api/tickets', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const allowedStatuses = ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'];
    const whereClause = allowedStatuses.includes(statusFilter) ? 'WHERE t.status = $1' : '';
    const params = allowedStatuses.includes(statusFilter) ? [statusFilter] : [];

    const [ticketsRes, pendingEscRes] = await Promise.all([
      pool.query(
        `SELECT
           t.id, t.ticket_code, t.tracking_token, t.escalation_id, t.session_id,
           t.customer_name, t.category, t.priority, t.status, t.subject, t.summary,
           t.assigned_to, t.created_by, t.created_at, t.updated_at, t.resolved_at,
           (SELECT COUNT(*)::int FROM ticket_updates u WHERE u.ticket_id = t.id) AS updates_count,
           (SELECT u.note FROM ticket_updates u WHERE u.ticket_id = t.id ORDER BY u.created_at DESC LIMIT 1) AS latest_note
         FROM support_tickets t
         ${whereClause}
         ORDER BY
           CASE t.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'waiting_user' THEN 3 WHEN 'resolved' THEN 4 ELSE 5 END,
           t.updated_at DESC
         LIMIT 100`,
        params
      ),
      pool.query(
        `SELECT e.id, e.session_id, COALESCE(NULLIF(s.customer_name, ''), e.session_id) AS customer_name,
                COALESCE(e.category, s.last_category, 'bug') AS category,
                e.reason, e.trigger_message, e.created_at
         FROM escalation_logs e
         LEFT JOIN chat_sessions s ON s.session_id = e.session_id
         WHERE e.ticket_approval_status = 'pending'
           AND e.ticket_id IS NULL
           AND e.resolved_at IS NULL
         ORDER BY e.created_at DESC
         LIMIT 25`
      )
    ]);

    return res.json({
      publicBaseUrl: PUBLIC_BASE_URL,
      tickets: ticketsRes.rows.map((t) => ({
        ...t,
        tracking_url: buildTrackingUrl(t.tracking_token)
      })),
      pendingEscalations: pendingEscRes.rows
    });
  } catch (err) {
    return handleInternalError(res, 'GET /api/tickets', err);
  }
});

app.get('/api/tickets/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID tiket tidak valid.' });
    }
    const [ticketRes, updatesRes] = await Promise.all([
      pool.query(`SELECT * FROM support_tickets WHERE id = $1`, [id]),
      pool.query(`SELECT * FROM ticket_updates WHERE ticket_id = $1 ORDER BY created_at ASC`, [id])
    ]);
    if (ticketRes.rows.length === 0) {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }
    const ticket = ticketRes.rows[0];
    return res.json({
      ticket: { ...ticket, tracking_url: buildTrackingUrl(ticket.tracking_token) },
      updates: updatesRes.rows
    });
  } catch (err) {
    return handleInternalError(res, 'GET /api/tickets/:id', err);
  }
});

app.post('/api/tickets', waActionLimiter, async (req, res) => {
  let client = null;
  let inTx = false;
  try {
    const body = req.body || {};
    const escalationId = body.escalationId ? Number(body.escalationId) : null;
    if (escalationId !== null && (!Number.isInteger(escalationId) || escalationId <= 0)) {
      return res.status(400).json({ error: 'ID eskalasi tidak valid.' });
    }

    let sessionId = String(body.sessionId || '').trim();
    let rawCustomerName = String(body.customerName || '').trim().slice(0, 120);
    let category = String(body.category || '').trim();
    let subject = String(body.subject || '').trim().slice(0, 180);
    let summary = String(body.summary || '').trim().slice(0, 1500);
    const priority = ['low', 'normal', 'high', 'urgent'].includes(String(body.priority || '').toLowerCase())
      ? String(body.priority).toLowerCase()
      : 'normal';
    const assignedTo = String(body.assignedTo || '').trim().slice(0, 60);
    const notifyCustomer = body.notifyCustomer !== false;

    // B.2: Transaksi + SELECT ... FOR UPDATE mencegah duplikasi tiket saat request bersamaan
    client = await pool.connect();
    await client.query('BEGIN');
    inTx = true;

    if (escalationId) {
      const escRes = await client.query(
        `SELECT id, session_id, reason, trigger_message, category, ticket_id
         FROM escalation_logs
         WHERE id = $1
         FOR UPDATE`,
        [escalationId]
      );
      if (escRes.rows.length === 0) {
        await client.query('ROLLBACK');
        inTx = false;
        return res.status(404).json({ error: 'Data eskalasi tidak ditemukan.' });
      }
      const esc = escRes.rows[0];
      if (esc.ticket_id) {
        const existingRes = await client.query(`SELECT * FROM support_tickets WHERE id = $1`, [esc.ticket_id]);
        await client.query('COMMIT');
        inTx = false;
        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          return res.json({
            ok: true,
            alreadyExists: true,
            ticket: { ...existing, tracking_url: buildTrackingUrl(existing.tracking_token) },
            trackingUrl: buildTrackingUrl(existing.tracking_token),
            customerNotified: false
          });
        }
      }
      const sessInfo = await client.query(`SELECT customer_name FROM chat_sessions WHERE session_id = $1`, [esc.session_id]);
      sessionId = sessionId || esc.session_id;
      rawCustomerName = rawCustomerName || sessInfo.rows[0]?.customer_name || '';
      category = category || esc.category || 'bug';
      // Jangan pernah pakai esc.reason (catatan internal AI) sebagai topik publik; selalu ambil default kategori jika kosong
      if (!subject) subject = friendlyTicketSubject('', category);
      summary = summary || 'Laporan eskalasi Customer Support.';
    }

    if (!isValidSessionId(sessionId)) {
      await client.query('ROLLBACK');
      inTx = false;
      return res.status(400).json({ error: 'Format sessionId (nomor WA pelapor) tidak valid.' });
    }
    if (!rawCustomerName) {
      const sRes = await client.query(`SELECT customer_name FROM chat_sessions WHERE session_id = $1`, [sessionId]);
      rawCustomerName = sRes.rows[0]?.customer_name || '';
    }

    // A.3: Jangan pernah fallback ke nomor WA — pakai 'Pelanggan'
    const customerName = safePublicCustomerName(rawCustomerName);
    const safeCategory = ['bug', 'nanya_data', 'human_error', 'umum'].includes(category) ? category : 'bug';
    subject = subject ? friendlyTicketSubject(subject, safeCategory) : friendlyTicketSubject('', safeCategory);
    if (!summary) summary = subject;

    const trackingToken = generateTrackingToken();
    const tempCode = `TEMP-${crypto.randomBytes(6).toString('hex')}`;

    const insertRes = await client.query(
      `INSERT INTO support_tickets
         (ticket_code, tracking_token, escalation_id, session_id, customer_name, category, priority, status, subject, summary, assigned_to, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9, $10, 'admin_web')
       RETURNING *`,
      [tempCode, trackingToken, escalationId || null, sessionId, customerName, safeCategory, priority, subject, summary, assignedTo]
    );
    const created = insertRes.rows[0];
    const ticketCode = formatTicketCode(created.id);

    const updatedRes = await client.query(
      `UPDATE support_tickets SET ticket_code = $1 WHERE id = $2 RETURNING *`,
      [ticketCode, created.id]
    );
    const ticket = updatedRes.rows[0];

    // A.2: actor publik = PIC atau 'Tim Support'; username login disimpan di updated_by (internal only)
    const publicActor = assignedTo || 'Tim Support';
    await client.query(
      `INSERT INTO ticket_updates (ticket_id, status, note, actor, updated_by, is_public)
       VALUES ($1, 'open', $2, $3, $4, TRUE)`,
      [
        ticket.id,
        'Tiket pengaduan resmi dibuat dan sedang menunggu antrian penanganan Tim Support.',
        publicActor,
        req.session?.user || 'admin'
      ]
    );

    if (escalationId) {
      await client.query(
        `UPDATE escalation_logs SET ticket_approval_status = 'created', ticket_id = $1 WHERE id = $2`,
        [ticket.id, escalationId]
      );
    }

    await client.query('COMMIT');
    inTx = false;

    const trackingUrl = buildTrackingUrl(ticket.tracking_token);
    let customerNotified = false;

    if (notifyCustomer && FONNTE_TOKEN) {
      const waText = [
        `🎫 *TIKET LAPORAN ${BRAND_NAME} DIBUAT*`,
        ``,
        `Halo Kak ${customerName}, laporan Anda sudah resmi tercatat di sistem kami:`,
        `• *No. Tiket*: ${ticket.ticket_code}`,
        `• *Topik*: ${ticket.subject}`,
        `• *Status*: ${TICKET_STATUS_EMOJI.open} ${TICKET_STATUS_LABELS.open}`,
        ``,
        `🔍 *Pantau progres secara real-time di link berikut:*`,
        `${trackingUrl}`,
        ``,
        `Atau ketik *cek tiket ${ticket.ticket_code}* di chat ini kapan saja. Kami akan otomatis mengabari Anda setiap ada perkembangan. 🙏`
      ].join('\n');

      try {
        const fRes = await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: FONNTE_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: sessionId, message: waText, countryCode: '62' })
        });
        const fData = await fRes.json().catch(() => ({}));
        customerNotified = Boolean(fRes.ok && fData.status !== false);
        await pool.query(
          `INSERT INTO chat_history (session_id, sender, message, sentiment, category)
           VALUES ($1, 'admin', $2, 'neutral', $3)`,
          [sessionId, waText, safeCategory]
        );
      } catch (err) {
        console.error('[MIA HQ WARN] Gagal kirim WA tiket ke pelapor:', err.message);
      }
    }

    return res.json({
      ok: true,
      ticket: { ...ticket, tracking_url: trackingUrl },
      trackingUrl,
      customerNotified
    });
  } catch (err) {
    if (client && inTx) {
      await client.query('ROLLBACK').catch(() => {});
    }
    // B.2: Jika tetap terjadi unique violation pada escalation_id, kembalikan tiket yang sudah ada
    if (err && err.code === '23505' && req.body?.escalationId) {
      try {
        const existingRes = await pool.query(
          `SELECT * FROM support_tickets WHERE escalation_id = $1 LIMIT 1`,
          [Number(req.body.escalationId)]
        );
        if (existingRes.rows.length > 0) {
          const existing = existingRes.rows[0];
          return res.json({
            ok: true,
            alreadyExists: true,
            ticket: { ...existing, tracking_url: buildTrackingUrl(existing.tracking_token) },
            trackingUrl: buildTrackingUrl(existing.tracking_token),
            customerNotified: false
          });
        }
      } catch {}
    }
    return handleInternalError(res, 'POST /api/tickets', err);
  } finally {
    client?.release();
  }
});

app.post('/api/escalations/:id/decline-ticket', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID eskalasi tidak valid.' });
    }
    await pool.query(
      `UPDATE escalation_logs SET ticket_approval_status = 'declined' WHERE id = $1 AND ticket_id IS NULL`,
      [id]
    );
    return res.json({ ok: true, id });
  } catch (err) {
    return handleInternalError(res, 'POST /api/escalations/:id/decline-ticket', err);
  }
});

app.post('/api/tickets/:id/update', waActionLimiter, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID tiket tidak valid.' });
    }
    const body = req.body || {};
    const status = String(body.status || '').toLowerCase();
    if (!['open', 'in_progress', 'waiting_user', 'resolved', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Status tiket tidak valid.' });
    }
    const note = String(body.note || '').trim().slice(0, 1500);
    if (!note) {
      return res.status(400).json({ error: 'Catatan progres tidak boleh kosong.' });
    }
    const priority = ['low', 'normal', 'high', 'urgent'].includes(String(body.priority || '').toLowerCase())
      ? String(body.priority).toLowerCase()
      : null;
    const assignedTo = body.assignedTo !== undefined ? String(body.assignedTo).trim().slice(0, 60) : null;
    const isPublic = body.isPublic !== false;
    const notifyCustomer = body.notifyCustomer !== false;

    const existingRes = await pool.query(`SELECT * FROM support_tickets WHERE id = $1`, [id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
    }

    // A.1: Cast eksplisit $1::varchar agar PostgreSQL tidak error 'inconsistent types deduced for parameter $1'
    const updatedRes = await pool.query(
      `UPDATE support_tickets
       SET status = $1::varchar,
           priority = COALESCE($2::varchar, priority),
           assigned_to = COALESCE($3::varchar, assigned_to),
           updated_at = NOW(),
           resolved_at = CASE WHEN $1::varchar IN ('resolved', 'closed') THEN COALESCE(resolved_at, NOW()) ELSE NULL END
       WHERE id = $4
       RETURNING *`,
      [status, priority, assignedTo, id]
    );
    const ticket = updatedRes.rows[0];

    // A.2: actor publik = nama PIC atau 'Tim Support' (JANGAN tampilkan username login req.session.user di halaman publik!)
    const publicActor = (assignedTo && assignedTo.trim()) || (ticket.assigned_to && ticket.assigned_to.trim()) || 'Tim Support';
    await pool.query(
      `INSERT INTO ticket_updates (ticket_id, status, note, actor, updated_by, is_public)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ticket.id, status, note, publicActor, req.session?.user || 'admin', isPublic]
    );

    // Jika tiket selesai (resolved/closed), otomatis tandai escalation_logs terkait sebagai resolved
    if (['resolved', 'closed'].includes(status) && ticket.escalation_id) {
      await pool.query(
        `UPDATE escalation_logs SET resolved_at = COALESCE(resolved_at, NOW()) WHERE id = $1`,
        [ticket.escalation_id]
      );
    }

    const trackingUrl = buildTrackingUrl(ticket.tracking_token);
    let customerNotified = false;

    if (isPublic && notifyCustomer && FONNTE_TOKEN) {
      const emoji = TICKET_STATUS_EMOJI[status] || '📌';
      const label = TICKET_STATUS_LABELS[status] || status;
      const waText = [
        `🔔 *UPDATE TIKET ${ticket.ticket_code}*`,
        ``,
        `Halo Kak ${ticket.customer_name}, ada pembaruan untuk laporan Anda:`,
        `• *Status Baru*: ${emoji} *${label}*`,
        ticket.assigned_to ? `• *PIC*: ${ticket.assigned_to}` : null,
        `• *Catatan Tim*: ${note}`,
        ``,
        `🔍 Lihat riwayat lengkap: ${trackingUrl}`
      ].filter(Boolean).join('\n');

      try {
        const fRes = await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: FONNTE_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: ticket.session_id, message: waText, countryCode: '62' })
        });
        const fData = await fRes.json().catch(() => ({}));
        customerNotified = Boolean(fRes.ok && fData.status !== false);
        await pool.query(
          `INSERT INTO chat_history (session_id, sender, message, sentiment, category)
           VALUES ($1, 'admin', $2, 'neutral', $3)`,
          [ticket.session_id, waText, ticket.category || 'bug']
        );
      } catch (err) {
        console.error('[MIA HQ WARN] Gagal kirim WA update tiket ke pelapor:', err.message);
      }
    }

    return res.json({
      ok: true,
      ticket: { ...ticket, tracking_url: trackingUrl },
      trackingUrl,
      customerNotified
    });
  } catch (err) {
    return handleInternalError(res, 'POST /api/tickets/:id/update', err);
  }
});

// ============================================================================
// DATA RETENTION CLEANUP JOB (S2 — Privasi & UU PDP)
// ============================================================================
async function runRetentionCleanup() {
  if (CHAT_RETENTION_DAYS <= 0) return;
  try {
    const [chatRes, escRes, ticketRes] = await Promise.all([
      pool.query(
        `DELETE FROM chat_history WHERE timestamp < NOW() - make_interval(days => $1)`,
        [CHAT_RETENTION_DAYS]
      ),
      pool.query(
        `DELETE FROM escalation_logs WHERE resolved_at IS NOT NULL AND resolved_at < NOW() - make_interval(days => $1)`,
        [CHAT_RETENTION_DAYS]
      ),
      // B.3: Hapus tiket selesai (resolved/closed) yang melewati masa retensi (otomatis cascade ke ticket_updates)
      pool.query(
        `DELETE FROM support_tickets
         WHERE status IN ('resolved', 'closed')
           AND COALESCE(resolved_at, updated_at) < NOW() - make_interval(days => $1)`,
        [CHAT_RETENTION_DAYS]
      )
    ]);
    if (chatRes.rowCount > 0 || escRes.rowCount > 0 || ticketRes.rowCount > 0) {
      console.log(
        `[MIA HQ RETENTION] Menghapus ${chatRes.rowCount} chat, ${escRes.rowCount} log eskalasi, & ${ticketRes.rowCount} tiket selesai lebih tua dari ${CHAT_RETENTION_DAYS} hari.`
      );
    }
  } catch (err) {
    console.error('[MIA HQ RETENTION] Gagal menjalankan pembersihan data:', err.message);
  }
}

if (CHAT_RETENTION_DAYS > 0) {
  setTimeout(runRetentionCleanup, 30_000).unref();
  setInterval(runRetentionCleanup, 6 * 60 * 60 * 1000).unref();
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[MIA Virtual Office] Running securely on port ${PORT} (retention=${CHAT_RETENTION_DAYS}d, cookieSecure=${COOKIE_SECURE})`);
});
