import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const PORT = 3000;
const SERVER_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface SystemLogEntry {
  id: string;
  level: 'info' | 'warn' | 'security';
  event: string;
  path: string;
  method: string;
  device: string;
  timestamp: string;
}

const systemLogs: SystemLogEntry[] = [];

function pushSystemLog(level: SystemLogEntry['level'], event: string, req: Request) {
  const ua = parseUserAgent(req.headers['user-agent'] || '');
  systemLogs.unshift({
    id: crypto.randomUUID(),
    level,
    event,
    path: req.path,
    method: req.method,
    device: `${ua.browser} · ${ua.os} (${ua.deviceType})`,
    timestamp: new Date().toISOString(),
  });
  if (systemLogs.length > 200) {
    systemLogs.length = 200;
  }
}

function parseUserAgent(ua: string): { browser: string; os: string; deviceType: string } {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua) && !/Chrome\//.test(ua)
          ? 'Safari'
          : 'Unknown Browser';

  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad|iPod/.test(ua)
          ? 'iOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS';

  const deviceType = /Mobile|Android|iPhone/.test(ua)
    ? 'Mobile'
    : /iPad|Tablet/.test(ua)
      ? 'Tablet'
      : 'Desktop';

  return { browser, os, deviceType };
}

// --- Security Helpers (CSRF, JWT, Input Validation, TOTP) ---
function createCsrfToken(sessionNonce: string): string {
  const issuedAt = Date.now().toString();
  const payload = `${sessionNonce}.${issuedAt}`;
  const sig = crypto.createHmac('sha256', SERVER_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyCsrfToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, issuedAt, sig] = parts;
  if (!nonce || !issuedAt || !sig) return false;
  const ageMs = Date.now() - Number(issuedAt);
  if (Number.isNaN(ageMs) || ageMs < 0 || ageMs > 1000 * 60 * 60 * 12) return false;
  const expected = crypto.createHmac('sha256', SERVER_SECRET).update(`${nonce}.${issuedAt}`).digest('base64url');
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function signJwt(payload: Record<string, unknown>, expiresInSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + expiresInSeconds,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SERVER_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  if (!header || !body || !sig) return null;
  const expected = crypto.createHmac('sha256', SERVER_SECRET).update(`${header}.${body}`).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof decoded.exp === 'number' && decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateBase32Secret(length = 20): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i]! % BASE32_ALPHABET.length];
  }
  return out;
}

function base32ToBuffer(base32: string): Buffer {
  const cleaned = base32.replace(/=+$/, '').toUpperCase();
  let bits = '';
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function computeTotp(secret: string, stepOffset = 0): string {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code =
    (((hmac[offset]! & 0x7f) << 24) |
      ((hmac[offset + 1]! & 0xff) << 16) |
      ((hmac[offset + 2]! & 0xff) << 8) |
      (hmac[offset + 3]! & 0xff)) %
    1000000;
  return code.toString().padStart(6, '0');
}

function containsDangerousPayload(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (typeof value === 'string') {
    const xssPattern = /<\s*script|javascript:|onerror\s*=|onload\s*=/i;
    const sqliPattern = /(\bUNION\s+SELECT\b|\bDROP\s+TABLE\b|\bOR\s+1\s*=\s*1\b|--\s*$)/i;
    return xssPattern.test(value) || sqliPattern.test(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsDangerousPayload(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some((v) => containsDangerousPayload(v, depth + 1));
  }
  return false;
}

const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'CivicBallot Election & Voting API',
    version: '1.0.0',
    description:
      'REST API for cryptographic voter authentication, CSRF/JWT session security, 2FA TOTP verification, device detection, and Gemini AI election analytics.',
  },
  servers: [{ url: '/api', description: 'Primary Application Server' }],
  paths: {
    '/health': {
      get: {
        summary: 'System health & device diagnostics',
        responses: { '200': { description: 'Healthy service response with parsed User-Agent metadata' } },
      },
    },
    '/security/csrf': {
      get: {
        summary: 'Issue signed CSRF token',
        responses: { '200': { description: 'Signed HMAC CSRF token' } },
      },
    },
    '/auth/hash-password': {
      post: {
        summary: 'Hash password using bcrypt',
        responses: { '200': { description: 'Salted bcrypt hash' } },
      },
    },
    '/auth/verify-password': {
      post: {
        summary: 'Verify password against bcrypt hash',
        responses: { '200': { description: 'Boolean match status' } },
      },
    },
    '/auth/jwt': {
      post: {
        summary: 'Issue signed HS256 JWT session token',
        responses: { '200': { description: 'JWT token and expiration metadata' } },
      },
    },
    '/auth/verify-jwt': {
      post: {
        summary: 'Verify JWT session token',
        responses: { '200': { description: 'Decoded claims if valid' } },
      },
    },
    '/auth/2fa/generate': {
      post: {
        summary: 'Generate TOTP 2FA secret and otpauth URI',
        responses: { '200': { description: 'Base32 secret, otpauth URI, and preview code' } },
      },
    },
    '/auth/2fa/verify': {
      post: {
        summary: 'Verify 6-digit TOTP 2FA token',
        responses: { '200': { description: 'Verification status' } },
      },
    },
    '/ai/analytics': {
      post: {
        summary: 'Generate Gemini AI-powered election analytics and anomaly review',
        responses: { '200': { description: 'Structured multilingual analytics report' } },
      },
    },
    '/system/logs': {
      get: {
        summary: 'Retrieve recent server security and request logs',
        responses: { '200': { description: 'Log entry list' } },
      },
    },
  },
};

async function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Baseline Security Headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });

  // Input Sanitization & SQLi/XSS Guard
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && containsDangerousPayload(req.body)) {
      pushSystemLog('security', 'Blocked suspicious XSS/SQLi payload', req);
      res.status(400).json({ error: 'Invalid input: potentially unsafe characters detected.' });
      return;
    }
    next();
  });

  // Health & Device Detection
  app.get('/api/health', (req, res) => {
    const device = parseUserAgent(req.headers['user-agent'] || '');
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      device,
    });
  });

  // CSRF Issuance
  app.get('/api/security/csrf', (req, res) => {
    const token = createCsrfToken(crypto.randomBytes(12).toString('hex'));
    pushSystemLog('info', 'Issued CSRF token', req);
    res.json({ csrfToken: token });
  });

  // Require CSRF token on mutating API calls
  const requireCsrf = (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers['x-csrf-token'] as string | undefined;
    if (!verifyCsrfToken(token)) {
      pushSystemLog('security', 'Rejected request missing/invalid CSRF token', req);
      res.status(403).json({ error: 'Invalid or expired CSRF token.' });
      return;
    }
    next();
  };

  // Bcrypt Password Hashing
  app.post('/api/auth/hash-password', requireCsrf, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    const hash = await bcrypt.hash(password, 10);
    pushSystemLog('security', 'Hashed credential via bcrypt', req);
    res.json({ hash });
  });

  app.post('/api/auth/verify-password', requireCsrf, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const hash = typeof req.body?.hash === 'string' ? req.body.hash : '';
    if (!password || !hash) {
      res.status(400).json({ error: 'Password and hash are required.' });
      return;
    }
    const valid = await bcrypt.compare(password, hash);
    pushSystemLog('security', `Password verification ${valid ? 'succeeded' : 'failed'}`, req);
    res.json({ valid });
  });

  // JWT Issuance & Verification
  app.post('/api/auth/jwt', requireCsrf, (req, res) => {
    const uid = typeof req.body?.uid === 'string' ? req.body.uid : '';
    const role = typeof req.body?.role === 'string' ? req.body.role : 'voter';
    const rememberMe = Boolean(req.body?.rememberMe);
    const timeoutMinutes = Number(req.body?.sessionTimeoutMinutes || 30);
    if (!uid) {
      res.status(400).json({ error: 'User ID is required.' });
      return;
    }
    const ttlSeconds = rememberMe ? 60 * 60 * 24 * 7 : Math.max(300, timeoutMinutes * 60);
    const token = signJwt({ sub: uid, role }, ttlSeconds);
    pushSystemLog('info', `Issued JWT (${rememberMe ? '7d' : `${timeoutMinutes}m`})`, req);
    res.json({ token, expiresInSeconds: ttlSeconds });
  });

  app.post('/api/auth/verify-jwt', requireCsrf, (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const claims = verifyJwt(token);
    if (!claims) {
      res.status(401).json({ valid: false, error: 'Invalid or expired JWT.' });
      return;
    }
    res.json({ valid: true, claims });
  });

  // Two-Factor Authentication (TOTP)
  app.post('/api/auth/2fa/generate', requireCsrf, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : 'voter@civicballot.org';
    const secret = generateBase32Secret(20);
    const otpauthUrl = `otpauth://totp/CivicBallot:${encodeURIComponent(email)}?secret=${secret}&issuer=CivicBallot`;
    const currentCode = computeTotp(secret, 0);
    pushSystemLog('security', 'Generated 2FA TOTP secret', req);
    res.json({ secret, otpauthUrl, currentCode });
  });

  app.post('/api/auth/2fa/verify', requireCsrf, (req, res) => {
    const secret = typeof req.body?.secret === 'string' ? req.body.secret : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!secret || !/^\d{6}$/.test(code)) {
      res.status(400).json({ valid: false, error: 'Valid 6-digit code and secret are required.' });
      return;
    }
    const valid = [-1, 0, 1].some((offset) => computeTotp(secret, offset) === code);
    pushSystemLog('security', `2FA verification ${valid ? 'passed' : 'failed'}`, req);
    res.json({ valid });
  });

  // Email Notification Dispatch (Verification / Reset / Election Alerts)
  app.post('/api/auth/email-action', requireCsrf, (req, res) => {
    const to = typeof req.body?.to === 'string' ? req.body.to : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject : 'CivicBallot Notification';
    const kind = typeof req.body?.kind === 'string' ? req.body.kind : 'notification';
    if (!to || !to.includes('@')) {
      res.status(400).json({ error: 'Valid recipient email is required.' });
      return;
    }
    const verificationCode = crypto.randomInt(100000, 999999).toString();
    pushSystemLog('info', `Dispatched ${kind} email notice to ${to}`, req);
    res.json({
      dispatched: true,
      to,
      subject,
      kind,
      code: kind === 'reset' || kind === 'verify' ? verificationCode : undefined,
      sentAt: new Date().toISOString(),
    });
  });

  // AI-Powered Election Analytics (Gemini API)
  app.post('/api/ai/analytics', requireCsrf, async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
        return;
      }

      const electionSummary = req.body?.electionSummary;
      const language = typeof req.body?.language === 'string' ? req.body.language : 'en';
      if (!electionSummary || typeof electionSummary !== 'object') {
        res.status(400).json({ error: 'Election summary payload is required.' });
        return;
      }

      const langLabel =
        language === 'ceb'
          ? 'Cebuano (Bisaya)'
          : language === 'fil'
            ? 'Filipino (Tagalog)'
            : 'English';

      const response = await getAiClient().models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze this election telemetry and produce an objective, data-grounded report in ${langLabel}. Election data: ${JSON.stringify(electionSummary)}`,
        config: {
          systemInstruction:
            'You are an impartial civic election analyst. Provide accurate, concise, factual analysis strictly grounded in the provided election figures. Never invent vote counts.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              executiveSummary: {
                type: Type.STRING,
                description: '2-3 sentence overview of election status, participation, and leading trends.',
              },
              turnoutAssessment: {
                type: Type.STRING,
                description: 'Analysis of registered voter turnout rate and invalid/abstained ballot ratio.',
              },
              competitivenessInsights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Key observations on closest races and decisive margins by position.',
              },
              anomalyCheck: {
                type: Type.STRING,
                description: 'Objective integrity assessment based on turnout, invalid votes, and ballot pacing.',
              },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 practical recommendations for election officers to boost engagement or verification.',
              },
            },
            required: [
              'executiveSummary',
              'turnoutAssessment',
              'competitivenessInsights',
              'anomalyCheck',
              'recommendations',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      pushSystemLog('info', `Generated Gemini AI election analytics (${langLabel})`, req);
      res.json({ analysis: parsed, generatedAt: new Date().toISOString() });
    } catch (error: unknown) {
      console.error('Gemini AI analytics error:', error);
      const message = error instanceof Error ? error.message : 'Failed to generate AI analytics.';
      res.status(500).json({ error: message });
    }
  });

  // OpenAPI / Swagger JSON
  app.get('/api/openapi.json', (_req, res) => {
    res.json(OPENAPI_SPEC);
  });

  // System Logs
  app.get('/api/system/logs', (_req, res) => {
    res.json({ logs: systemLogs });
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: { server: httpServer }, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicBallot server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
