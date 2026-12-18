import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import {
  addActivityLog,
  claimAdminPasscodeHash,
  clearActivityLogs,
  createNetwork,
  deleteNetwork,
  deleteRouterCredentials,
  getAdminPasscodeHash,
  getDecryptedRouterCredentials,
  getDeviceById,
  getNetworkById,
  getRouterConfig,
  getSettings,
  initDatabase,
  isAdminClaimed,
  listActivityLogs,
  listDevices,
  listNetworks,
  listSpeedTests,
  listTrafficSamples,
  purgeAllUserData,
  purgeDemoWorkspace,
  saveRouterConfig,
  saveSettings,
  saveSpeedTest,
  seedDemoWorkspace,
  setActiveNetwork,
  updateDeviceUserFields,
  updateNetwork,
  updateRouterMetadata,
  updateRouterStatus,
  upsertDeviceFromDiscovery,
} from './server/db';
import {
  autoDiscoverRouters,
  detectDefaultGateway,
  getEngineStatusSnapshot,
  getLocalInterfaces,
  isRandomMacAddress,
  runLocalArpScan,
} from './server/discovery';
import {
  fetchDlinkClients,
  isPrivateLanHost,
  loginDlinkHnap,
  probeDlinkDevice,
  rebootDlinkRouter,
} from './server/dlinkAdapter';
import {
  createAdminSession,
  csrfGuard,
  dnsRebindingGuard,
  extractBearerToken,
  getAdminSession,
  hashPasscode,
  revokeAdminSession,
  verifyPasscode,
} from './server/auth';
import { ROUTER_ADAPTERS, getRouterAdapter } from './server/routerAdapters';
import { getOrCreateEngineToken, initializeSecurityKeys } from './server/crypto';
import { attachWsHub, broadcastWs, getWsClientCount } from './server/wsHub';
import type { DashboardSummary, DeviceType, RouterVendorId, SpeedTestRecord } from './src/types/netscope';
import { buildActivityCsv } from './src/utils/network';

initDatabase();
initializeSecurityKeys();

const PORT = Number(process.env.PORT) || 3000;
// Automatically generated and persisted inside ./data/.engine-token (0600) on first launch.
// Never exposed to the browser UI.
const { token: ENGINE_TOKEN } = getOrCreateEngineToken();
const STRICT_TOKEN_MODE = process.env.NETSCOPE_STRICT_TOKEN === 'true';
const ALLOWED_ORIGINS = (process.env.NETSCOPE_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));

// DNS Rebinding protection: verify Host / X-Forwarded-Host header
app.use('/api', dnsRebindingGuard);

// Restricted CORS (never wildcard * with credentials)
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-NetScope-Client,X-CSRF-Token');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Anti-CSRF guard on mutating requests (requires X-NetScope-Client + same Origin)
app.use('/api', csrfGuard);

// Protect API against unauthorized cross-origin / remote access:
// - Cross-origin requests MUST present a valid Bearer token matching ENGINE_TOKEN.
// - Same-origin built-in UI requests work out of the box with zero manual env vars
//   unless NETSCOPE_STRICT_TOKEN=true is explicitly enabled for headless remote engines.
app.use('/api', (req, res, next) => {
  if (req.path === '/health') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : '';
  const host = forwardedHost || req.headers.host || '';
  const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : '';

  let isCrossOrigin = false;
  if (origin && host) {
    try {
      isCrossOrigin = new URL(origin).host !== host;
    } catch {
      isCrossOrigin = true;
    }
  } else if (secFetchSite === 'cross-site') {
    isCrossOrigin = true;
  }

  if (!STRICT_TOKEN_MODE && !isCrossOrigin) {
    next();
    return;
  }

  const auth = req.headers.authorization || '';
  const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const expectedBuf = Buffer.from(ENGINE_TOKEN, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    res.status(401).json({ error: 'Unauthorized: invalid local engine bearer token.' });
    return;
  }
  next();
});

// In-memory brute-force throttle for admin passcode login
const loginAttempts = new Map<string, { fails: number; lockedUntil: number }>();

// In-memory D-Link HNAP session cache (never returned to frontend or written to disk)
const dlinkSessions = new Map<
  string,
  { cookie: string; privateKey: string; host: string; port: number; expiresAt: number }
>();

function requireAdminAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (!isAdminClaimed()) {
    res.status(401).json({
      error: 'Admin passcode is not configured yet. Please set your passcode first.',
      code: 'ADMIN_NOT_CLAIMED',
    });
    return;
  }
  const token = extractBearerToken(req);
  const session = getAdminSession(token);
  if (!session) {
    res.status(401).json({
      error: 'Admin authentication required for this action.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const providedCsrf = typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'].trim() : '';
    const expectedBuf = Buffer.from(session.csrfToken, 'utf8');
    const providedBuf = Buffer.from(providedCsrf, 'utf8');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      res.status(403).json({
        error: 'Forbidden: invalid session CSRF token.',
        code: 'CSRF_INVALID',
      });
      return;
    }
  }
  next();
}

async function getValidDlinkSession(
  networkId: string,
  host: string,
  port: number,
  forceFresh = false
): Promise<{ ok: true; cookie: string; privateKey: string } | { ok: false; error: string }> {
  const existing = dlinkSessions.get(networkId);
  if (
    !forceFresh &&
    existing &&
    existing.host === host &&
    existing.port === port &&
    existing.expiresAt > Date.now()
  ) {
    return { ok: true, cookie: existing.cookie, privateKey: existing.privateKey };
  }
  const creds = getDecryptedRouterCredentials(networkId);
  if (!creds || (!creds.password && !creds.username)) {
    return { ok: false, error: 'Router credentials are missing. Save your D-Link login first.' };
  }
  const login = await loginDlinkHnap(host, port, creds.username || 'admin', creds.password || '');
  if (!login.ok || !login.cookie || !login.privateKey) {
    dlinkSessions.delete(networkId);
    return { ok: false, error: login.error || 'D-Link HNAP login failed.' };
  }
  dlinkSessions.set(networkId, {
    cookie: login.cookie,
    privateKey: login.privateKey,
    host,
    port,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
  return { ok: true, cookie: login.cookie, privateKey: login.privateKey };
}

function isPrivateOrLocalIp(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (h === 'localhost' || h === '::1') return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
}

function isValidHostOrIp(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 253) return false;
  return /^[a-zA-Z0-9.-]+$/.test(trimmed);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'netscope-local-engine', timestamp: new Date().toISOString() });
});

// Admin Authentication (First-run claim + scrypt password verification + session CSRF token)
app.get('/api/auth/status', (req, res) => {
  const claimed = isAdminClaimed();
  const session = getAdminSession(extractBearerToken(req));
  res.json({ claimed, authenticated: Boolean(session) });
});

app.post('/api/auth/claim', (req, res) => {
  if (isAdminClaimed()) {
    res.status(409).json({ error: 'Admin passcode has already been set.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (passcode.length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Passcode must be between 6 and 128 characters.' });
    return;
  }
  const hash = hashPasscode(passcode);
  if (!claimAdminPasscodeHash(hash)) {
    res.status(409).json({ error: 'Admin passcode has already been set.' });
    return;
  }
  const session = createAdminSession();
  res.status(201).json({
    claimed: true,
    authenticated: true,
    token: session.token,
    csrfToken: session.csrfToken,
  });
});

app.post('/api/auth/login', (req, res) => {
  const storedHash = getAdminPasscodeHash();
  if (!storedHash) {
    res.status(400).json({ error: 'Admin passcode not configured yet.', code: 'ADMIN_NOT_CLAIMED' });
    return;
  }
  const key = req.ip || 'local';
  const entry = loginAttempts.get(key);
  if (entry && entry.lockedUntil > Date.now()) {
    res.status(429).json({ error: 'Too many failed attempts. Try again shortly.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (!passcode || !verifyPasscode(passcode, storedHash)) {
    const fails = (entry?.fails ?? 0) + 1;
    loginAttempts.set(key, { fails, lockedUntil: fails >= 5 ? Date.now() + 30_000 : 0 });
    res.status(401).json({ error: 'Invalid admin passcode.' });
    return;
  }
  loginAttempts.delete(key);
  const session = createAdminSession();
  res.json({
    claimed: true,
    authenticated: true,
    token: session.token,
    csrfToken: session.csrfToken,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) revokeAdminSession(token);
  res.json({ ok: true });
});

app.get('/api/engine/status', async (_req, res) => {
  try {
    const settings = getSettings();
    const router = settings.activeNetworkId ? getRouterConfig(settings.activeNetworkId) : null;
    const status = await getEngineStatusSnapshot(router?.connectionStatus === 'connected', getWsClientCount());
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/settings', (_req, res) => {
  res.json(getSettings());
});

app.patch('/api/settings', (req, res) => {
  const body = req.body ?? {};
  const allowed: Record<string, unknown> = {};
  if (body.language === 'ar' || body.language === 'en') allowed.language = body.language;
  if (body.theme === 'dark' || body.theme === 'light' || body.theme === 'system') allowed.theme = body.theme;
  if (typeof body.demoMode === 'boolean') allowed.demoMode = body.demoMode;
  if (typeof body.engineUrl === 'string' && body.engineUrl.length <= 255) allowed.engineUrl = body.engineUrl.trim();
  if (typeof body.activeNetworkId === 'string') allowed.activeNetworkId = body.activeNetworkId;
  if (body.notifications && typeof body.notifications === 'object') {
    allowed.notifications = body.notifications;
  }
  const saved = saveSettings(allowed);
  res.json(saved);
});

app.post('/api/demo/toggle', (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  if (enabled) {
    const demoNet = seedDemoWorkspace();
    setActiveNetwork(demoNet.id);
    const settings = saveSettings({ demoMode: true, activeNetworkId: demoNet.id });
    broadcastWs('network_changed', { networkId: demoNet.id, demoMode: true });
    res.json({ settings, activeNetwork: demoNet, networks: listNetworks(true) });
    return;
  }
  purgeDemoWorkspace();
  const realNetworks = listNetworks(false);
  const fallback = realNetworks[0] ?? null;
  if (fallback) setActiveNetwork(fallback.id);
  const settings = saveSettings({ demoMode: false, activeNetworkId: fallback?.id ?? null });
  broadcastWs('network_changed', { networkId: fallback?.id ?? null, demoMode: false });
  res.json({ settings, activeNetwork: fallback, networks: realNetworks });
});

app.get('/api/networks', (_req, res) => {
  const settings = getSettings();
  const networks = listNetworks(settings.demoMode);
  res.json(networks);
});

app.post('/api/networks', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 80) {
    res.status(400).json({ error: 'Network name is required (max 80 chars).' });
    return;
  }
  const net = createNetwork({
    name,
    ssid: typeof req.body?.ssid === 'string' ? req.body.ssid : null,
    subnet: typeof req.body?.subnet === 'string' ? req.body.subnet : null,
    gatewayIp: typeof req.body?.gatewayIp === 'string' ? req.body.gatewayIp : null,
    ispName: typeof req.body?.ispName === 'string' ? req.body.ispName : null,
    isDemo: false,
  });
  res.status(201).json(net);
});

app.patch('/api/networks/:id', (req, res) => {
  const updated = updateNetwork(req.params.id, {
    name: typeof req.body?.name === 'string' ? req.body.name : undefined,
    ssid: req.body?.ssid === null || typeof req.body?.ssid === 'string' ? req.body.ssid : undefined,
    subnet: req.body?.subnet === null || typeof req.body?.subnet === 'string' ? req.body.subnet : undefined,
    gatewayIp: req.body?.gatewayIp === null || typeof req.body?.gatewayIp === 'string' ? req.body.gatewayIp : undefined,
    ispName: req.body?.ispName === null || typeof req.body?.ispName === 'string' ? req.body.ispName : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  res.json(updated);
});

app.post('/api/networks/:id/activate', (req, res) => {
  const activated = setActiveNetwork(req.params.id);
  if (!activated) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  broadcastWs('network_changed', { networkId: activated.id });
  res.json(activated);
});

app.delete('/api/networks/:id', requireAdminAuth, (req, res) => {
  const settings = getSettings();
  const networks = listNetworks(settings.demoMode);
  if (networks.length <= 1) {
    res.status(400).json({ error: 'Cannot delete the only remaining network.' });
    return;
  }
  const ok = deleteNetwork(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  dlinkSessions.delete(req.params.id);
  const remaining = listNetworks(settings.demoMode);
  if (remaining[0]) setActiveNetwork(remaining[0].id);
  res.json({ deleted: true, activeNetworkId: remaining[0]?.id ?? null });
});

app.get('/api/networks/:id/dashboard', async (req, res) => {
  try {
    const network = getNetworkById(req.params.id);
    if (!network) {
      res.status(404).json({ error: 'Network not found.' });
      return;
    }
    const devices = listDevices(network.id);
    const logs = listActivityLogs(network.id, 6);
    const speeds = listSpeedTests(network.id, 1);
    const router = getRouterConfig(network.id);
    const trafficSamples = listTrafficSamples(network.id, 24);
    const engineStatus = await getEngineStatusSnapshot(router?.connectionStatus === 'connected', getWsClientCount());

    const onlineDevices = devices.filter((d) => d.status === 'online');
    const offlineDevices = devices.filter((d) => d.status === 'offline');
    const unknownDevices = devices.filter((d) => d.trustStatus === 'unknown');
    const blockedDevices = devices.filter((d) => d.isBlocked);
    const favoriteDevices = devices.filter((d) => d.isFavorite);

    const hasTraffic = network.isDemo || router?.connectionStatus === 'connected';
    const liveDown = hasTraffic && trafficSamples.length > 0
      ? trafficSamples[trafficSamples.length - 1].downMbps
      : null;
    const liveUp = hasTraffic && trafficSamples.length > 0
      ? trafficSamples[trafficSamples.length - 1].upMbps
      : null;
    const totalUsageTodayMb = hasTraffic && trafficSamples.length > 0
      ? Number(
          trafficSamples
            .reduce((acc, s) => acc + s.totalDownloadMb + s.totalUploadMb, 0)
            .toFixed(1)
        )
      : null;

    // For real networks without detected info yet, reflect host OS interfaces honestly
    const enrichedNetwork = !network.isDemo
      ? {
          ...network,
          localIp: network.localIp ?? engineStatus.detectedInterfaces[0]?.ip ?? null,
          gatewayIp: network.gatewayIp ?? engineStatus.detectedGateway ?? null,
          subnet: network.subnet ?? engineStatus.detectedInterfaces[0]?.cidr ?? null,
        }
      : network;

    const summary: DashboardSummary = {
      network: enrichedNetwork,
      totalDevices: devices.length,
      onlineCount: onlineDevices.length,
      offlineCount: offlineDevices.length,
      unknownCount: unknownDevices.length,
      blockedCount: blockedDevices.length,
      favoriteCount: favoriteDevices.length,
      liveDownMbps: liveDown,
      liveUpMbps: liveUp,
      totalUsageTodayMb,
      trafficAvailable: hasTraffic && trafficSamples.length > 0,
      lastActivity: logs,
      latestSpeedTest: speeds[0] ?? null,
      routerConfigured: Boolean(router),
      routerStatus: router?.connectionStatus ?? 'unconfigured',
      engineStatus,
    };

    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/networks/:id/devices', (req, res) => {
  res.json(listDevices(req.params.id));
});

app.get('/api/devices/:id', (req, res) => {
  const device = getDeviceById(req.params.id);
  if (!device) {
    res.status(404).json({ error: 'Device not found.' });
    return;
  }
  res.json(device);
});

app.patch('/api/devices/:id', (req, res) => {
  const existing = getDeviceById(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Device not found.' });
    return;
  }
  const body = req.body ?? {};

  // Require admin session + CSRF verification before modifying router control policies on real devices
  const touchesControl =
    body.isBlocked !== undefined ||
    body.isPaused !== undefined ||
    body.downloadLimitMbps !== undefined ||
    body.uploadLimitMbps !== undefined ||
    body.qosPriority !== undefined;
  if (touchesControl && !existing.isDemo) {
    let passed = false;
    requireAdminAuth(req, res, () => {
      passed = true;
    });
    if (!passed) return;
  }

  // Safeguard: never accidentally block the user's current device or gateway
  if ((body.isBlocked === true || body.isPaused === true) && (existing.isCurrentDevice || existing.isGateway)) {
    res.status(400).json({
      error: 'Safeguard: cannot block or pause your current management device or the network gateway.',
    });
    return;
  }

  const validDeviceTypes: DeviceType[] = [
    'router', 'smartphone', 'laptop', 'desktop', 'tablet',
    'tv', 'console', 'printer', 'camera', 'iot', 'server', 'unknown',
  ];

  const updated = updateDeviceUserFields(existing.id, {
    customName: body.customName === null || typeof body.customName === 'string' ? body.customName : undefined,
    ownerName: body.ownerName === null || typeof body.ownerName === 'string' ? body.ownerName : undefined,
    deviceType: validDeviceTypes.includes(body.deviceType) ? body.deviceType : undefined,
    customIcon: body.customIcon === null ? null : validDeviceTypes.includes(body.customIcon) ? body.customIcon : undefined,
    notes: body.notes === null || typeof body.notes === 'string' ? body.notes : undefined,
    category: body.category === null || typeof body.category === 'string' ? body.category : undefined,
    trustStatus: ['trusted', 'unknown', 'suspicious'].includes(body.trustStatus) ? body.trustStatus : undefined,
    isFavorite: typeof body.isFavorite === 'boolean' ? body.isFavorite : undefined,
    isBlocked: typeof body.isBlocked === 'boolean' ? body.isBlocked : undefined,
    isPaused: typeof body.isPaused === 'boolean' ? body.isPaused : undefined,
    downloadLimitMbps:
      body.downloadLimitMbps === null
        ? null
        : typeof body.downloadLimitMbps === 'number' && Number.isFinite(body.downloadLimitMbps) && body.downloadLimitMbps >= 0
          ? body.downloadLimitMbps
          : undefined,
    uploadLimitMbps:
      body.uploadLimitMbps === null
        ? null
        : typeof body.uploadLimitMbps === 'number' && Number.isFinite(body.uploadLimitMbps) && body.uploadLimitMbps >= 0
          ? body.uploadLimitMbps
          : undefined,
    qosPriority:
      body.qosPriority === null
        ? null
        : ['low', 'normal', 'high'].includes(body.qosPriority)
          ? body.qosPriority
          : undefined,
  });

  if (updated) {
    if (body.isBlocked !== undefined && body.isBlocked !== existing.isBlocked) {
      const displayName = updated.customName || updated.hostname || updated.ip;
      const log = addActivityLog({
        networkId: updated.networkId,
        deviceId: updated.id,
        deviceName: displayName,
        ownerName: updated.ownerName,
        eventType: updated.isBlocked ? 'device_blocked' : 'device_unblocked',
        messageAr: updated.isBlocked ? `تم حظر الجهاز (${displayName})` : `تم إلغاء حظر الجهاز (${displayName})`,
        messageEn: updated.isBlocked ? `Device blocked (${displayName})` : `Device unblocked (${displayName})`,
        details: updated.isDemo ? 'Demo Mode state change' : 'Pending Router Adapter sync',
        isDemo: updated.isDemo,
      });
      broadcastWs('activity_added', log);
    }

    if (
      (body.downloadLimitMbps !== undefined && body.downloadLimitMbps !== existing.downloadLimitMbps) ||
      (body.uploadLimitMbps !== undefined && body.uploadLimitMbps !== existing.uploadLimitMbps)
    ) {
      const displayName = updated.customName || updated.hostname || updated.ip;
      const log = addActivityLog({
        networkId: updated.networkId,
        deviceId: updated.id,
        deviceName: displayName,
        ownerName: updated.ownerName,
        eventType: 'speed_limit_changed',
        messageAr: `تم تحديث حدود السرعة للجهاز (${displayName})`,
        messageEn: `Speed limits updated for (${displayName})`,
        details: `↓ ${updated.downloadLimitMbps ?? '∞'} Mbps · ↑ ${updated.uploadLimitMbps ?? '∞'} Mbps`,
        isDemo: updated.isDemo,
      });
      broadcastWs('activity_added', log);
    }

    broadcastWs('device_updated', updated);
  }

  res.json(updated);
});

app.post('/api/networks/:id/scan', async (req, res) => {
  const network = getNetworkById(req.params.id);
  if (!network) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }

  broadcastWs('scan_started', { networkId: network.id });

  if (network.isDemo) {
    const devices = listDevices(network.id);
    const log = addActivityLog({
      networkId: network.id,
      eventType: 'scan_completed',
      messageAr: `اكتمل الفحص التجريبي: ${devices.filter((d) => d.status === 'online').length} أجهزة متصلة`,
      messageEn: `Demo scan completed: ${devices.filter((d) => d.status === 'online').length} devices online`,
      details: 'Demo Mode Preview',
      isDemo: true,
    });
    broadcastWs('activity_added', log);
    broadcastWs('scan_completed', { networkId: network.id, count: devices.length, isDemo: true });
    res.json({
      ok: true,
      isDemo: true,
      discoveredCount: devices.length,
      methodsUsed: ['demo'],
      noteAr: 'يعمل في وضع المعاينة التجريبي (Demo Mode). لا يتم فحص شبكة حقيقية.',
      noteEn: 'Running in Demo Mode preview. No physical LAN scan was executed.',
      devices,
    });
    return;
  }

  const [scanResult, gateway] = await Promise.all([runLocalArpScan(), detectDefaultGateway()]);
  const interfaces = getLocalInterfaces();

  const discovered = [];
  for (const entry of scanResult.entries) {
    const isGw = gateway === entry.ip;
    const dev = upsertDeviceFromDiscovery({
      networkId: network.id,
      ip: entry.ip,
      mac: entry.mac,
      isRandomMac: isRandomMacAddress(entry.mac),
      deviceType: isGw ? 'router' : 'unknown',
      status: 'online',
      isGateway: isGw,
      discoveryMethods: scanResult.methodsUsed,
      isDemo: false,
    });
    discovered.push(dev);
  }

  if (interfaces[0]) {
    updateNetwork(network.id, {
      localIp: interfaces[0].ip,
      subnet: interfaces[0].cidr,
      gatewayIp: gateway,
    });
  }

  const log = addActivityLog({
    networkId: network.id,
    eventType: 'scan_completed',
    messageAr: scanResult.noteAr,
    messageEn: scanResult.noteEn,
    details: scanResult.methodsUsed.length > 0 ? scanResult.methodsUsed.join(', ').toUpperCase() : 'Host Isolated',
    isDemo: false,
  });
  broadcastWs('activity_added', log);
  broadcastWs('scan_completed', { networkId: network.id, count: discovered.length, isDemo: false });

  res.json({
    ok: true,
    isDemo: false,
    discoveredCount: discovered.length,
    methodsUsed: scanResult.methodsUsed,
    noteAr: scanResult.noteAr,
    noteEn: scanResult.noteEn,
    devices: listDevices(network.id),
  });
});

app.get('/api/networks/:id/activity', (req, res) => {
  const limit = Number(req.query.limit) || 250;
  res.json(listActivityLogs(req.params.id, limit));
});

app.delete('/api/networks/:id/activity', requireAdminAuth, (req, res) => {
  const removed = clearActivityLogs(req.params.id);
  res.json({ cleared: removed });
});

app.get('/api/networks/:id/activity/export', (req, res) => {
  const network = getNetworkById(req.params.id);
  if (!network) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  const lang = req.query.lang === 'en' ? 'en' : 'ar';
  const logs = listActivityLogs(network.id, 1000);
  const csv = buildActivityCsv(logs, lang);
  const safeName = network.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'network';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="netscope-activity-${safeName}.csv"`);
  res.send('\uFEFF' + csv);
});

app.get('/api/networks/:id/traffic', (req, res) => {
  const network = getNetworkById(req.params.id);
  if (!network) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  const router = getRouterConfig(network.id);
  const samples = listTrafficSamples(network.id, 120);
  const devices = listDevices(network.id);
  const available = network.isDemo || (router?.connectionStatus === 'connected' && samples.length > 0);
  res.json({
    available,
    isDemo: network.isDemo,
    sourceLabel: network.isDemo
      ? 'Demo Preview Dataset'
      : router?.connectionStatus === 'connected'
        ? `${getRouterAdapter(router.vendor).name} (${router.host})`
        : 'Unavailable — requires router traffic API or local engine capture',
    samples,
    topDevices: devices
      .filter((d) => (d.totalDownloadMb ?? 0) + (d.totalUploadMb ?? 0) > 0)
      .sort((a, b) => (b.totalDownloadMb ?? 0) + (b.totalUploadMb ?? 0) - ((a.totalDownloadMb ?? 0) + (a.totalUploadMb ?? 0))),
  });
});

// Real streaming speed test endpoints (NOT fake random numbers!)
app.get('/api/speedtest/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ ts: Date.now(), server: 'NetScope Engine Endpoint' });
});

app.get('/api/speedtest/download', (req, res) => {
  const requestedBytes = Number(req.query.bytes) || 4 * 1024 * 1024;
  const totalBytes = Math.max(64 * 1024, Math.min(20 * 1024 * 1024, requestedBytes));
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Length', String(totalBytes));

  const chunkSize = 64 * 1024;
  const chunk = Buffer.alloc(chunkSize, 0x5a);
  let sent = 0;

  const pump = () => {
    while (sent < totalBytes) {
      const remaining = totalBytes - sent;
      const toSend = remaining >= chunkSize ? chunk : chunk.subarray(0, remaining);
      sent += toSend.length;
      if (!res.write(toSend)) {
        res.once('drain', pump);
        return;
      }
    }
    res.end();
  };
  pump();
});

app.post('/api/speedtest/upload', (req, res) => {
  let bytesReceived = 0;
  const start = process.hrtime.bigint();
  req.on('data', (chunk: Buffer) => {
    bytesReceived += chunk.length;
    if (bytesReceived > 25 * 1024 * 1024) {
      req.destroy();
    }
  });
  req.on('end', () => {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ bytesReceived, elapsedMs: Number(elapsedMs.toFixed(2)) });
  });
});

app.get('/api/networks/:id/speedtests', (req, res) => {
  res.json(listSpeedTests(req.params.id, 100));
});

app.post('/api/networks/:id/speedtests', (req, res) => {
  const network = getNetworkById(req.params.id);
  if (!network) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  const b = req.body ?? {};
  const downloadMbps = Number(b.downloadMbps);
  const uploadMbps = Number(b.uploadMbps);
  const pingMs = Number(b.pingMs);
  const jitterMs = Number(b.jitterMs);
  const packetLossPct = b.packetLossPct === null || b.packetLossPct === undefined ? null : Number(b.packetLossPct);

  if (![downloadMbps, uploadMbps, pingMs, jitterMs].every((n) => Number.isFinite(n) && n >= 0)) {
    res.status(400).json({ error: 'Invalid speed test metrics.' });
    return;
  }

  const record = saveSpeedTest({
    networkId: network.id,
    downloadMbps: Number(downloadMbps.toFixed(2)),
    uploadMbps: Number(uploadMbps.toFixed(2)),
    pingMs: Number(pingMs.toFixed(2)),
    jitterMs: Number(jitterMs.toFixed(2)),
    packetLossPct: packetLossPct !== null && Number.isFinite(packetLossPct) ? Number(packetLossPct.toFixed(2)) : null,
    source: (['browser_to_server', 'local_engine', 'demo'].includes(b.source) ? b.source : 'browser_to_server') as SpeedTestRecord['source'],
    serverLabel: typeof b.serverLabel === 'string' ? b.serverLabel.slice(0, 80) : 'NetScope Engine Endpoint',
    timestamp: new Date().toISOString(),
    isDemo: false,
  });

  broadcastWs('speedtest_saved', record);
  res.status(201).json(record);
});

// Router Adapters, Auto-Discovery & Encrypted Credentials
app.get('/api/router/adapters', (_req, res) => {
  res.json(ROUTER_ADAPTERS);
});

app.post('/api/router/discover', async (_req, res) => {
  try {
    const result = await autoDiscoverRouters();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/networks/:id/router', (req, res) => {
  const config = getRouterConfig(req.params.id);
  res.json(config);
});

app.put('/api/networks/:id/router', requireAdminAuth, (req, res) => {
  const network = getNetworkById(req.params.id);
  if (!network) {
    res.status(404).json({ error: 'Network not found.' });
    return;
  }
  const b = req.body ?? {};
  const validVendors: RouterVendorId[] = ['dlink', 'mikrotik', 'openwrt', 'tplink', 'huawei', 'asus', 'unifi', 'starlink', 'generic'];
  const vendor = validVendors.includes(b.vendor) ? (b.vendor as RouterVendorId) : 'generic';
  const host = typeof b.host === 'string' ? b.host.trim() : '';

  if (!isValidHostOrIp(host) || !isPrivateOrLocalIp(host)) {
    res.status(400).json({ error: 'Enter a valid private LAN IP address (e.g. 192.168.0.1).' });
    return;
  }

  dlinkSessions.delete(network.id);
  const saved = saveRouterConfig({
    networkId: network.id,
    vendor,
    model: typeof b.model === 'string' ? b.model : null,
    host,
    port: Number(b.port) || getRouterAdapter(vendor).defaultPort,
    username: typeof b.username === 'string' ? b.username : null,
    password: typeof b.password === 'string' ? b.password : null,
    apiToken: typeof b.apiToken === 'string' ? b.apiToken : null,
    clearCredentials: Boolean(b.clearCredentials),
  });

  broadcastWs('router_updated', saved);
  res.json(saved);
});

app.delete('/api/networks/:id/router/credentials', requireAdminAuth, (req, res) => {
  dlinkSessions.delete(req.params.id);
  deleteRouterCredentials(req.params.id);
  const config = getRouterConfig(req.params.id);
  broadcastWs('router_updated', config);
  res.json({ cleared: true, router: config });
});

app.post('/api/networks/:id/router/test', requireAdminAuth, async (req, res) => {
  const config = getRouterConfig(req.params.id);
  if (!config) {
    res.status(404).json({ error: 'Router configuration not found.' });
    return;
  }
  if (!isPrivateLanHost(config.host)) {
    const updated = updateRouterStatus(
      req.params.id,
      'error',
      'Security guard: router host must be a private LAN IPv4 (192.168.x.x / 10.x.x.x / 172.16-31.x.x).'
    );
    res.status(400).json({
      ok: false,
      router: updated,
      messageAr: 'لحمايتك، يُسمح بالاتصال فقط بعناوين IP المحلية داخل شبكتك (مثل 192.168.0.1).',
      messageEn: 'For safety, only private LAN IPv4 addresses (e.g. 192.168.0.1) are allowed.',
    });
    return;
  }

  if (config.vendor === 'dlink') {
    const probe = await probeDlinkDevice(config.host, config.port);
    if (!probe.reachable) {
      dlinkSessions.delete(req.params.id);
      const updated = updateRouterMetadata(req.params.id, {
        protocol: 'none',
        status: 'disconnected',
        lastError: probe.error || 'Unreachable',
      });
      broadcastWs('router_updated', updated);
      res.json({
        ok: false,
        router: updated,
        probe,
        messageAr: `تعذر الوصول إلى راوتر D-Link على ${config.host}:${config.port} (${probe.error || 'مهلة الاتصال'}). إذا كنت تفتح التطبيق من المعاينة السحابية، شغّل المحرك عبر Termux على هاتفك داخل نفس شبكة Wi-Fi.`,
        messageEn: `Cannot reach D-Link router at ${config.host}:${config.port} (${probe.error || 'timeout'}). If using the cloud preview, run the engine via Termux on your phone on the same Wi-Fi.`,
      });
      return;
    }

    if (probe.protocol === 'hnap') {
      const creds = getDecryptedRouterCredentials(req.params.id);
      if (!creds?.password) {
        const updated = updateRouterMetadata(req.params.id, {
          model: probe.model || config.model,
          firmwareVersion: probe.firmwareVersion,
          protocol: 'hnap',
          capabilities: probe.capabilities,
          status: 'disconnected',
          lastError: 'HNAP detected, password required for login.',
        });
        broadcastWs('router_updated', updated);
        res.json({
          ok: false,
          router: updated,
          probe,
          messageAr: `تم اكتشاف راوتر D-Link عبر HNAP (${probe.model || 'غير معروف'}${probe.firmwareVersion ? ` · Firmware ${probe.firmwareVersion}` : ''}). أدخل كلمة مرور الراوتر واحفظها لإتمام تسجيل الدخول.`,
          messageEn: `D-Link HNAP router detected (${probe.model || 'unknown'}${probe.firmwareVersion ? ` · Firmware ${probe.firmwareVersion}` : ''}). Save your router password to complete login.`,
        });
        return;
      }

      const authRes = await getValidDlinkSession(req.params.id, config.host, config.port, true);
      if (authRes.ok) {
        const updated = updateRouterMetadata(req.params.id, {
          model: probe.model || config.model,
          firmwareVersion: probe.firmwareVersion,
          protocol: 'hnap',
          capabilities: probe.capabilities,
          status: 'connected',
          lastError: null,
        });
        updateNetwork(req.params.id, { gatewayIp: config.host });
        broadcastWs('router_updated', updated);
        res.json({
          ok: true,
          router: updated,
          probe,
          messageAr: `تم الاتصال بنجاح براوتر ${probe.model || 'D-Link'} عبر HNAP! يمكنك الآن مزامنة الأجهزة المتصلة.`,
          messageEn: `Connected to ${probe.model || 'D-Link'} via HNAP! You can now sync live connected devices.`,
        });
        return;
      }

      const updated = updateRouterMetadata(req.params.id, {
        model: probe.model || config.model,
        firmwareVersion: probe.firmwareVersion,
        protocol: 'hnap',
        capabilities: probe.capabilities,
        status: 'error',
        lastError: authRes.error,
      });
      broadcastWs('router_updated', updated);
      res.json({
        ok: false,
        router: updated,
        probe,
        messageAr: `وصل التطبيق إلى الراوتر لكن فشل تسجيل الدخول: ${authRes.error}`,
        messageEn: `Reached router, but login failed: ${authRes.error}`,
      });
      return;
    }

    // Legacy HTTP web UI without HNAP
    const updated = updateRouterMetadata(req.params.id, {
      model: probe.model || config.model,
      firmwareVersion: probe.firmwareVersion,
      protocol: probe.protocol,
      capabilities: probe.capabilities,
      status: 'disconnected',
      lastError: probe.error || 'Legacy HTTP UI detected without HNAP endpoint.',
    });
    broadcastWs('router_updated', updated);
    res.json({
      ok: false,
      router: updated,
      probe,
      messageAr: probe.isDlink
        ? `تم اكتشاف واجهة ويب قديمة لراوتر D-Link (${probe.model || 'غير محدد'}) بدون بروتوكول HNAP. قد لا يدعم هذا الموديل قراءة الأجهزة برمجياً.`
        : `استجاب الجهاز على ${config.host}:${config.port} لكن لم يتم التعرف على توقيع D-Link أو HNAP.`,
      messageEn: probe.isDlink
        ? `Detected legacy D-Link web UI (${probe.model || 'unknown'}) without HNAP support. Programmatic client sync may not be supported on this model.`
        : `Device responded at ${config.host}:${config.port}, but no D-Link/HNAP signature was detected.`,
    });
    return;
  }

  // Other vendors (planned/modular adapters)
  const updated = updateRouterStatus(
    req.params.id,
    'disconnected',
    'Direct probe currently implemented for D-Link HNAP. Run Local Engine inside your LAN for ARP/router integration.'
  );
  broadcastWs('router_updated', updated);
  res.json({
    ok: false,
    router: updated,
    messageAr: `الاختبار المباشر عبر HTTP/HNAP مُفعّل حالياً لراوتر D-Link. لمحوّل ${getRouterAdapter(config.vendor).name}، شغّل المحرك المحلي داخل شبكتك.`,
    messageEn: `Direct live probe is currently implemented for D-Link HNAP. For ${getRouterAdapter(config.vendor).name}, run the Local Engine on your LAN.`,
  });
});

app.post('/api/networks/:id/router/sync', requireAdminAuth, async (req, res) => {
  const network = getNetworkById(req.params.id);
  const config = getRouterConfig(req.params.id);
  if (!network || !config) {
    res.status(404).json({ error: 'Network or router configuration not found.' });
    return;
  }
  if (config.vendor !== 'dlink') {
    res.status(400).json({
      ok: false,
      messageAr: 'مزامنة الأجهزة المباشرة مدعومة حالياً لمحوّل D-Link (HNAP).',
      messageEn: 'Direct router client sync is currently implemented for the D-Link (HNAP) adapter.',
    });
    return;
  }
  if (!isPrivateLanHost(config.host)) {
    res.status(400).json({ error: 'Only private LAN IPv4 addresses are allowed.' });
    return;
  }

  let authRes = await getValidDlinkSession(network.id, config.host, config.port, false);
  if (!authRes.ok) {
    updateRouterStatus(network.id, 'error', authRes.error);
    res.status(502).json({
      ok: false,
      messageAr: `تعذر تسجيل الدخول إلى راوتر D-Link: ${authRes.error}`,
      messageEn: `Failed to authenticate with D-Link router: ${authRes.error}`,
    });
    return;
  }

  let clientsRes = await fetchDlinkClients(config.host, config.port, authRes.cookie, authRes.privateKey);
  if (!clientsRes.ok) {
    // Retry once with a fresh HNAP challenge/login in case session expired
    authRes = await getValidDlinkSession(network.id, config.host, config.port, true);
    if (authRes.ok) {
      clientsRes = await fetchDlinkClients(config.host, config.port, authRes.cookie, authRes.privateKey);
    }
  }

  if (!clientsRes.ok) {
    res.status(502).json({
      ok: false,
      messageAr: `تعذرت قراءة قائمة الأجهزة من الراوتر: ${clientsRes.error}`,
      messageEn: `Failed to fetch connected devices from router: ${clientsRes.error}`,
    });
    return;
  }

  const synced = [];
  for (const client of clientsRes.clients) {
    const dev = upsertDeviceFromDiscovery({
      networkId: network.id,
      ip: client.ip,
      mac: client.mac,
      isRandomMac: isRandomMacAddress(client.mac),
      hostname: client.hostname || client.nickname || null,
      hostnameSource: 'D-Link HNAP',
      deviceType: client.deviceType,
      connectionType: client.connectionType,
      signalDbm: client.signalDbm,
      status: 'online',
      isGateway: client.ip === config.host,
      discoveryMethods: ['router_api'],
      isDemo: false,
    });
    synced.push(dev);
  }

  updateRouterStatus(network.id, 'connected', null);
  updateNetwork(network.id, { gatewayIp: config.host, internetStatus: 'online' });

  const log = addActivityLog({
    networkId: network.id,
    eventType: 'scan_completed',
    messageAr: `تمت مزامنة ${synced.length} جهاز مباشرة من راوتر D-Link (${config.model || config.host}).`,
    messageEn: `Synced ${synced.length} live device(s) directly from D-Link router (${config.model || config.host}).`,
    details: 'D-Link HNAP GetClientInfo',
    isDemo: false,
  });
  broadcastWs('activity_added', log);
  broadcastWs('scan_completed', { networkId: network.id, count: synced.length, isDemo: false });

  res.json({
    ok: true,
    syncedCount: synced.length,
    devices: listDevices(network.id),
    messageAr: `تمت قراءة ومزامنة ${synced.length} جهاز حقيقي من راوتر D-Link.`,
    messageEn: `Read and synced ${synced.length} real device(s) from D-Link router.`,
  });
});

app.post('/api/networks/:id/router/reboot', requireAdminAuth, async (req, res) => {
  const config = getRouterConfig(req.params.id);
  if (!config || config.vendor !== 'dlink') {
    res.status(400).json({
      ok: false,
      messageAr: 'إعادة التشغيل عن بُعد مدعومة حالياً لمحوّل D-Link (HNAP) فقط.',
      messageEn: 'Remote reboot is currently implemented for D-Link (HNAP) only.',
    });
    return;
  }
  if (!isPrivateLanHost(config.host)) {
    res.status(400).json({ error: 'Only private LAN IPv4 addresses are allowed.' });
    return;
  }
  const authRes = await getValidDlinkSession(req.params.id, config.host, config.port, true);
  if (!authRes.ok) {
    res.status(502).json({
      ok: false,
      messageAr: `تعذر المصادقة مع الراوتر قبل إعادة التشغيل: ${authRes.error}`,
      messageEn: `Router authentication failed before reboot: ${authRes.error}`,
    });
    return;
  }
  const rebootRes = await rebootDlinkRouter(config.host, config.port, authRes.cookie, authRes.privateKey);
  if (rebootRes.ok) {
    dlinkSessions.delete(req.params.id);
    const log = addActivityLog({
      networkId: req.params.id,
      eventType: 'scan_completed',
      messageAr: `تم إرسال أمر إعادة تشغيل راوتر D-Link (${config.host}).`,
      messageEn: `Sent reboot command to D-Link router (${config.host}).`,
      details: 'D-Link HNAP Reboot',
      isDemo: false,
    });
    broadcastWs('activity_added', log);
  }
  res.status(rebootRes.ok ? 200 : 502).json(rebootRes);
});

app.post('/api/privacy/purge', requireAdminAuth, (req, res) => {
  dlinkSessions.clear();
  purgeAllUserData();
  const realNetworks = listNetworks(false);
  const first = realNetworks[0] ?? null;
  if (first) setActiveNetwork(first.id);
  saveSettings({ demoMode: false, activeNetworkId: first?.id ?? null });
  broadcastWs('network_changed', { networkId: first?.id ?? null, purged: true });
  res.json({ ok: true, activeNetworkId: first?.id ?? null });
});

async function start(): Promise<void> {
  const server = http.createServer(app);
  attachWsHub(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NetScope server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start NetScope server:', err);
  process.exit(1);
});
