import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import axios from 'axios';

// ─── Env parsing ───
function loadEnv(): void {
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

loadEnv();

const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const PORT = parseInt(process.env.PORT || '3847', 10);
const rawFrontendUrl = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
const isRender = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
const FRONTEND_URL =
  isRender && (!rawFrontendUrl || rawFrontendUrl.includes('localhost'))
    ? 'https://flagcopilot-cli-public.vercel.app'
    : rawFrontendUrl || 'https://flagcopilot-cli-public.vercel.app';
const BACKEND_URL = (
  process.env.BACKEND_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  `http://localhost:${PORT}`
).replace(/\/+$/, '');

if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
  console.error(' GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be set in server/.env');
  console.error('   Create a GitHub OAuth App at: https://github.com/settings/applications/new');
  console.error('   Callback URL: http://localhost:3847/api/auth/github/callback');
  process.exit(1);
}

// ─── Types ───

interface DeviceSession {
  sessionId: string;
  userCode: string;
  createdAt: number;
  expiresAt: number;
  status: 'pending' | 'github_authenticated' | 'authorized' | 'expired' | 'rejected';
  githubUser?: GitHubUser;
  codeAttempts: number;
}

interface GitHubUser {
  username: string;
  email: string;
  avatarUrl: string;
  profileUrl: string;
  accessToken: string;
}

// ─── In-memory session store ───
const sessions = new Map<string, DeviceSession>();
const userCodeIndex = new Map<string, string>(); // userCode -> sessionId
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CODE_ATTEMPTS = 5;
const CLEANUP_INTERVAL_MS = 60 * 1000;

// ─── Helpers ───

/** Generate a cryptographically secure user code (8 alphanumeric chars, uppercase) */
function generateUserCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No 0/O/1/I to avoid confusion
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[bytes[i] % chars.length];
  }
  // Format as XXXX-XXXX for readability
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Generate a secure session ID */
function generateSessionId(): string {
  return crypto.randomBytes(32).toString('hex');
}

/** Periodic cleanup of expired sessions */
function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now > session.expiresAt) {
      sessions.delete(id);
      userCodeIndex.delete(session.userCode);
    }
  }
}

setInterval(cleanupExpiredSessions, CLEANUP_INTERVAL_MS);

// ─── GitHub OAuth state store ───
const oauthStates = new Map<string, { createdAt: number }>(); // state -> metadata
const OAUTH_STATE_EXPIRY_MS = 10 * 60 * 1000;

// In-memory mapping: github-authenticated browser sessions
// After GitHub OAuth completes, we store the GitHub user info keyed by a browser session token
const browserSessions = new Map<string, { githubUser: GitHubUser; createdAt: number }>();

// ─── Express App ───

const app = express();
const allowedOrigins = new Set([
  FRONTEND_URL,
  'https://flagcopilot-cli-public.vercel.app',
  'https://flagcopilot-cli.onrender.com',
  'http://localhost:3847',
  'http://localhost:3000',
]);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin) || origin.endsWith('.vercel.app')) {
        callback(null, true);
      } else {
        callback(null, true);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'flagpilot-auth-server' });
});

// Serve static frontend
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

// ─── API Routes ───

/**
 * POST /api/auth/device/start
 * CLI calls this to start a device authorization flow.
 * Returns a session ID, user code, and verification URL.
 */
app.post('/api/auth/device/start', (_req, res) => {
  const sessionId = generateSessionId();
  const userCode = generateUserCode();
  const now = Date.now();
  const expiresAt = now + CODE_EXPIRY_MS;

  const session: DeviceSession = {
    sessionId,
    userCode,
    createdAt: now,
    expiresAt,
    status: 'pending',
    codeAttempts: 0,
  };

  sessions.set(sessionId, session);
  userCodeIndex.set(userCode, sessionId);

  res.json({
    sessionId,
    userCode,
    expiresAt: new Date(expiresAt).toISOString(),
    verificationUrl: `${FRONTEND_URL}/auth`,
    pollInterval: 3,
  });
});

/**
 * GET /api/auth/device/poll/:sessionId
 * CLI polls this to check if the user has authorized the session.
 */
app.get('/api/auth/device/poll/:sessionId', (req, res) => {
  const session = sessions.get(req.params.sessionId);

  if (!session) {
    return res.status(404).json({ status: 'expired', error: 'Session not found or expired' });
  }

  if (Date.now() > session.expiresAt) {
    session.status = 'expired';
    sessions.delete(session.sessionId);
    userCodeIndex.delete(session.userCode);
    return res.json({ status: 'expired' });
  }

  if (session.status === 'authorized' && session.githubUser) {
    // Return user info and clean up
    const user = session.githubUser;
    sessions.delete(session.sessionId);
    userCodeIndex.delete(session.userCode);
    return res.json({
      status: 'authorized',
      user: {
        username: user.username,
        email: user.email,
        avatarUrl: user.avatarUrl,
        profileUrl: user.profileUrl,
        accessToken: user.accessToken,
      },
    });
  }

  if (session.status === 'rejected') {
    sessions.delete(session.sessionId);
    userCodeIndex.delete(session.userCode);
    return res.json({ status: 'rejected' });
  }

  return res.json({ status: 'pending' });
});

/**
 * GET /api/auth/github/login
 * Browser redirects here to start GitHub OAuth.
 * Accepts an optional ?browser_session=xxx query param.
 */
app.get('/api/auth/github/login', (req, res) => {
  const state = crypto.randomBytes(32).toString('hex');
  const browserSession = (req.query.browser_session as string) || '';
  oauthStates.set(state, { createdAt: Date.now() });

  // Encode the browser session into the state to pass through OAuth
  const encodedState = `${state}:${browserSession}`;

  const params = new URLSearchParams({
    client_id: GITHUB_CLIENT_ID,
    redirect_uri: `${FRONTEND_URL}/api/auth/github/callback`,
    scope: 'read:user user:email',
    state: encodedState,
  });

  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
});

/**
 * GET /api/auth/github/callback
 * GitHub redirects here after user authorizes.
 */
app.get('/api/auth/github/callback', async (req, res) => {
  const code = req.query.code as string;
  const rawState = req.query.state as string;

  if (!code || !rawState) {
    return res.redirect(`${FRONTEND_URL}/auth?error=missing_params`);
  }

  // Parse state
  const colonIdx = rawState.indexOf(':');
  const state = colonIdx > -1 ? rawState.slice(0, colonIdx) : rawState;
  const browserSession = colonIdx > -1 ? rawState.slice(colonIdx + 1) : '';

  // Validate CSRF state
  if (!oauthStates.has(state)) {
    return res.redirect(`${FRONTEND_URL}/auth?error=invalid_state`);
  }
  oauthStates.delete(state);

  try {
    // Exchange code for access token
    const tokenResponse = await axios.post(
      'https://github.com/login/oauth/access_token',
      {
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
      },
      {
        headers: { Accept: 'application/json' },
        timeout: 15000,
      }
    );

    const accessToken = tokenResponse.data.access_token;
    if (!accessToken) {
      return res.redirect(`${FRONTEND_URL}/auth?error=token_exchange_failed`);
    }

    // Fetch GitHub user profile
    const [userResponse, emailsResponse] = await Promise.all([
      axios.get('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 10000,
      }),
      axios.get('https://api.github.com/user/emails', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 10000,
      }).catch(() => ({ data: [] })),
    ]);

    const ghUser = userResponse.data;
    const emails = emailsResponse.data as Array<{ email: string; primary: boolean; verified: boolean }>;
    const primaryEmail = emails.find((e) => e.primary && e.verified)?.email
      || emails.find((e) => e.verified)?.email
      || ghUser.email
      || '';

    const githubUser: GitHubUser = {
      username: ghUser.login,
      email: primaryEmail,
      avatarUrl: ghUser.avatar_url || '',
      profileUrl: ghUser.html_url || '',
      accessToken,
    };

    // Store the GitHub user in the browser session
    let bsToken = browserSession;
    if (!bsToken) {
      bsToken = crypto.randomBytes(32).toString('hex');
    }
    browserSessions.set(bsToken, { githubUser, createdAt: Date.now() });

    // Redirect back to frontend with the browser session token
    res.redirect(`${FRONTEND_URL}/auth?github_connected=true&bs=${bsToken}`);
  } catch (err: any) {
    console.error('GitHub OAuth error:', err.message);
    res.redirect(`${FRONTEND_URL}/auth?error=github_auth_failed`);
  }
});

/**
 * GET /api/auth/github/user?bs=xxx
 * Frontend calls this to get the authenticated GitHub user for the browser session.
 */
app.get('/api/auth/github/user', (req, res) => {
  const bsToken = req.query.bs as string;
  if (!bsToken) {
    return res.status(400).json({ error: 'Missing browser session' });
  }

  const bs = browserSessions.get(bsToken);
  if (!bs) {
    return res.status(404).json({ error: 'Browser session not found' });
  }

  const user = bs.githubUser;
  // Don't send the access token to the frontend
  res.json({
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl,
    profileUrl: user.profileUrl,
  });
});

/**
 * POST /api/auth/device/verify
 * Frontend calls this to associate a user code with the GitHub-authenticated browser session.
 */
app.post('/api/auth/device/verify', (req, res) => {
  const { userCode, browserSessionToken } = req.body;

  if (!userCode || !browserSessionToken) {
    return res.status(400).json({ error: 'Missing user code or browser session' });
  }

  // Normalize code (remove dashes, uppercase)
  const normalizedCode = userCode.replace(/[-\s]/g, '').toUpperCase();
  const formattedCode = normalizedCode.length === 8
    ? `${normalizedCode.slice(0, 4)}-${normalizedCode.slice(4)}`
    : userCode.trim().toUpperCase();

  // Find session by user code
  const sessionId = userCodeIndex.get(formattedCode);
  if (!sessionId) {
    return res.status(404).json({ error: 'Invalid or expired authorization code' });
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session expired' });
  }

  // Check expiry
  if (Date.now() > session.expiresAt) {
    session.status = 'expired';
    sessions.delete(sessionId);
    userCodeIndex.delete(formattedCode);
    return res.status(410).json({ error: 'Authorization code has expired' });
  }

  // Check brute-force protection
  session.codeAttempts++;
  if (session.codeAttempts > MAX_CODE_ATTEMPTS) {
    session.status = 'rejected';
    return res.status(429).json({ error: 'Too many attempts. Please restart authentication.' });
  }

  // Verify browser session has a GitHub user
  const bs = browserSessions.get(browserSessionToken);
  if (!bs || !bs.githubUser) {
    return res.status(401).json({ error: 'GitHub authentication required first' });
  }

  // Associate the GitHub user with the device session
  session.githubUser = bs.githubUser;
  session.status = 'authorized';

  // Clean up browser session
  browserSessions.delete(browserSessionToken);

  res.json({ success: true, message: 'CLI authorized successfully' });
});

/**
 * POST /api/auth/logout
 * CLI calls this to revoke a session (best-effort).
 */
app.post('/api/auth/logout', async (req, res) => {
  const { accessToken } = req.body;

  if (accessToken) {
    // Try to revoke the GitHub token
    try {
      await axios.delete(
        `https://api.github.com/applications/${GITHUB_CLIENT_ID}/token`,
        {
          auth: { username: GITHUB_CLIENT_ID, password: GITHUB_CLIENT_SECRET },
          data: { access_token: accessToken },
          timeout: 10000,
        }
      );
    } catch {
      // Best-effort — token may already be revoked
    }
  }

  res.json({ success: true, message: 'Logged out successfully' });
});

// ─── Catch-all: serve the SPA for unknown routes ───
app.get('*', (_req, res) => {
  const indexPath = path.join(publicDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send('Frontend not found. Run from the server directory.');
  }
});

// ─── Periodic cleanup of stale browser sessions & OAuth states ───
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of browserSessions.entries()) {
    if (now - val.createdAt > CODE_EXPIRY_MS) browserSessions.delete(key);
  }
  for (const [key, val] of oauthStates.entries()) {
    if (now - val.createdAt > OAUTH_STATE_EXPIRY_MS) oauthStates.delete(key);
  }
}, CLEANUP_INTERVAL_MS);

// ─── Start ───

app.listen(PORT, () => {
  console.log('');
  console.log('  🚩 FlagPilot Auth Server');
  console.log(`  ─────────────────────────────────────`);
  console.log(`  🌐 Frontend:  ${FRONTEND_URL}/auth`);
  console.log(`  🔌 API:       ${FRONTEND_URL}/api/auth`);
  console.log(`  📋 Callback:  ${FRONTEND_URL}/api/auth/github/callback`);
  console.log(`  ─────────────────────────────────────`);
  console.log('');
});
