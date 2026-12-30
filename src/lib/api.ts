let cachedCsrfToken: string | null = null;

async function getCsrfToken(forceRefresh = false): Promise<string | null> {
  if (cachedCsrfToken && !forceRefresh) return cachedCsrfToken;
  try {
    const res = await fetch('/api/security/csrf');
    if (!res.ok) return null;
    const data = (await res.json()) as { csrfToken?: string };
    cachedCsrfToken = data.csrfToken || null;
    return cachedCsrfToken;
  } catch {
    return null;
  }
}

async function securePost<T>(url: string, body: unknown): Promise<T> {
  let csrfToken = await getCsrfToken();
  const makeHeaders = (tok: string | null): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(tok ? { 'X-CSRF-Token': tok } : {}),
  });

  let res = await fetch(url, {
    method: 'POST',
    headers: makeHeaders(csrfToken),
    body: JSON.stringify(body),
  });

  if (res.status === 403) {
    csrfToken = await getCsrfToken(true);
    res = await fetch(url, {
      method: 'POST',
      headers: makeHeaders(csrfToken),
      body: JSON.stringify(body),
    });
  }

  const text = await res.text();
  let data: (T & { error?: string }) | null = null;
  try {
    data = JSON.parse(text) as T & { error?: string };
  } catch {
    throw new Error(`API unavailable (status ${res.status}).`);
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export const apiClient = {
  getHealth: async () => {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error('Health check failed');
    return res.json() as Promise<{
      status: string;
      timestamp: string;
      device: { browser: string; os: string; deviceType: string };
    }>;
  },
  hashPassword: (password: string) => securePost<{ hash: string }>('/api/auth/hash-password', { password }),
  verifyPassword: (password: string, hash: string) =>
    securePost<{ valid: boolean }>('/api/auth/verify-password', { password, hash }),
  issueJwt: (uid: string, role: string, rememberMe: boolean, sessionTimeoutMinutes: number) =>
    securePost<{ token: string; expiresInSeconds: number }>('/api/auth/jwt', {
      uid,
      role,
      rememberMe,
      sessionTimeoutMinutes,
    }),
  verifyJwt: (token: string) => securePost<{ valid: boolean; claims?: Record<string, unknown> }>('/api/auth/verify-jwt', { token }),
  generate2fa: (email: string) =>
    securePost<{ secret: string; otpauthUrl: string; currentCode: string }>('/api/auth/2fa/generate', { email }),
  verify2fa: (secret: string, code: string) =>
    securePost<{ valid: boolean }>('/api/auth/2fa/verify', { secret, code }),
  dispatchEmailAction: (to: string, subject: string, kind: 'verify' | 'reset' | 'notification') =>
    securePost<{ dispatched: boolean; to: string; subject: string; kind: string; code?: string; sentAt: string }>(
      '/api/auth/email-action',
      { to, subject, kind },
    ),
  generateAiAnalytics: (electionSummary: unknown, language: string) =>
    securePost<{ analysis: import('../types/election').AiElectionAnalysis; generatedAt: string }>(
      '/api/ai/analytics',
      { electionSummary, language },
    ),
  getOpenApiSpec: async () => {
    const res = await fetch('/api/openapi.json');
    if (!res.ok) throw new Error('Failed to load OpenAPI spec');
    return res.json() as Promise<Record<string, unknown>>;
  },
  getSystemLogs: async () => {
    const res = await fetch('/api/system/logs');
    if (!res.ok) throw new Error('Failed to load system logs');
    return res.json() as Promise<{
      logs: { id: string; level: string; event: string; path: string; method: string; device: string; timestamp: string }[];
    }>;
  },
};
