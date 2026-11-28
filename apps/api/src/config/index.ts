import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';

const envCandidates = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), 'apps/api-fastify/.env'),
  resolve(process.cwd(), 'apps/api/.env'),
  resolve(__dirname, '../../.env'),
  resolve(__dirname, '../../../.env'),
];

for (const file of envCandidates) {
  if (existsSync(file)) {
    loadEnv({ path: file, override: false });
  }
}

function str(name: string, fallback = ''): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function num(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return value.toLowerCase() === 'true' || value === '1';
}

function list(name: string): string[] {
  return str(name)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Fastify's `trustProxy` accepts a boolean, an IP/subnet list, or a function.
 * Environment variables commonly store boolean-ish strings, but Fastify expects
 * a boolean, an IP/subnet list, or a trust function. Translate the value before
 * boot so proxy IP handling is explicit.
 */
function trustProxySetting(): boolean | string {
  const raw = str('TRUST_PROXY', str('NODE_ENV', 'development').toLowerCase() === 'production' ? '1' : '0');
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  return raw;
}

const LOCAL_DEV_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

const isProduction = str('NODE_ENV', 'development').toLowerCase() === 'production';

export const config = {
  env: str('NODE_ENV', 'development'),
  isProduction,
  port: num('PORT', 3000),
  host: str('HOST', '0.0.0.0'),
  logLevel: str('LOG_LEVEL', 'info'),
  trustProxy: trustProxySetting(),
  uploadsRoot: resolve(process.cwd(), 'uploads'),
  corsOrigins: isProduction
    ? Array.from(new Set(list('CORS_ORIGINS')))
    : Array.from(new Set([...list('CORS_ORIGINS'), ...LOCAL_DEV_CORS_ORIGINS])),
  realtimeEnabled: bool('REALTIME_ENABLED', true),
  jwt: {
    secret: str('JWT_SECRET', 'change-me'),
    refreshSecret: str('JWT_REFRESH_SECRET', 'change-me-too'),
    expiresIn: str('JWT_EXPIRES_IN', '15m'),
    refreshExpiresIn: str('JWT_REFRESH_EXPIRES_IN', '30d'),
    roleCacheTtlMs: num('AUTH_ROLE_CACHE_TTL_MS', 30_000),
  },
  rateLimit: {
    global: {
      windowMs: num('GLOBAL_RATE_LIMIT_WINDOW_MS', 60_000),
      max: num('GLOBAL_RATE_LIMIT_MAX', 600),
    },
    auth: {
      windowMs: num('AUTH_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
      loginMax: num('AUTH_LOGIN_RATE_LIMIT_MAX', 10),
      forgotMax: num('AUTH_FORGOT_RATE_LIMIT_MAX', 5),
      inviteMax: num('AUTH_INVITE_ACCEPT_RATE_LIMIT_MAX', 10),
    },
  },
} as const;

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (!config.isProduction) return true;
  if (config.corsOrigins.length === 0) return false;

  for (const allowed of config.corsOrigins) {
    if (allowed === origin) return true;
    // Support wildcard subdomain entries such as https://*.stanforteedge.com
    const wildcardMatch = /^(https?:\/\/)\*\.(.+)$/i.exec(allowed);
    if (wildcardMatch) {
      const [, scheme, baseDomain] = wildcardMatch;
      const lowerOrigin = origin.toLowerCase();
      const suffix = `.${baseDomain.toLowerCase()}`;
      if (lowerOrigin.startsWith(scheme.toLowerCase()) && lowerOrigin.endsWith(suffix)) {
        const hostPart = lowerOrigin.slice(scheme.length, lowerOrigin.length - suffix.length);
        if (hostPart.length > 0 && !hostPart.includes('/')) {
          return true;
        }
      }
    }
  }
  return false;
}

export function assertProductionSecrets(): void {
  if (!config.isProduction) return;
  const { secret, refreshSecret } = config.jwt;
  if (!secret || !refreshSecret || secret === 'change-me' || refreshSecret === 'change-me-too') {
    throw new Error('JWT secrets must be set to non-default values in production');
  }
}
