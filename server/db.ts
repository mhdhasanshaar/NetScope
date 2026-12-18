import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ActivityEventType,
  ActivityLogRecord,
  AppSettings,
  DeviceRecord,
  DeviceType,
  NetworkRecord,
  RouterCapabilities,
  RouterConfigRecord,
  RouterVendorId,
  SpeedTestRecord,
  TrafficSampleRecord,
} from '../src/types/netscope';
import { decryptSecret, encryptSecret, maskSecretStatus } from './crypto';
import { getEmptyCapabilities, getRouterAdapter } from './routerAdapters';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DB_PATH = path.join(DATA_DIR, 'netscope.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS networks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ssid TEXT,
      subnet TEXT,
      gateway_ip TEXT,
      local_ip TEXT,
      public_ip TEXT,
      isp_name TEXT,
      internet_status TEXT NOT NULL DEFAULT 'unknown',
      is_active INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      auto_detect_fingerprint TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      network_id TEXT NOT NULL,
      hostname TEXT,
      hostname_source TEXT,
      custom_name TEXT,
      owner_name TEXT,
      ip TEXT NOT NULL,
      previous_ip TEXT,
      mac TEXT,
      is_random_mac INTEGER NOT NULL DEFAULT 0,
      vendor TEXT,
      device_type TEXT NOT NULL DEFAULT 'unknown',
      custom_icon TEXT,
      os TEXT,
      model TEXT,
      category TEXT,
      notes TEXT,
      connection_type TEXT NOT NULL DEFAULT 'unknown',
      signal_dbm INTEGER,
      status TEXT NOT NULL DEFAULT 'offline',
      trust_status TEXT NOT NULL DEFAULT 'unknown',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      is_paused INTEGER NOT NULL DEFAULT 0,
      is_current_device INTEGER NOT NULL DEFAULT 0,
      is_gateway INTEGER NOT NULL DEFAULT 0,
      download_limit_mbps REAL,
      upload_limit_mbps REAL,
      qos_priority TEXT,
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      observed_duration_seconds INTEGER NOT NULL DEFAULT 0,
      ping_ms REAL,
      down_mbps REAL,
      up_mbps REAL,
      total_download_mb REAL,
      total_upload_mb REAL,
      discovery_methods TEXT NOT NULL DEFAULT '[]',
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (network_id) REFERENCES networks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      network_id TEXT NOT NULL,
      device_id TEXT,
      device_name TEXT,
      owner_name TEXT,
      event_type TEXT NOT NULL,
      message_ar TEXT NOT NULL,
      message_en TEXT NOT NULL,
      details TEXT,
      timestamp TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (network_id) REFERENCES networks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS speed_tests (
      id TEXT PRIMARY KEY,
      network_id TEXT NOT NULL,
      download_mbps REAL NOT NULL,
      upload_mbps REAL NOT NULL,
      ping_ms REAL NOT NULL,
      jitter_ms REAL NOT NULL,
      packet_loss_pct REAL,
      source TEXT NOT NULL,
      server_label TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (network_id) REFERENCES networks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS traffic_samples (
      id TEXT PRIMARY KEY,
      network_id TEXT NOT NULL,
      device_id TEXT,
      timestamp TEXT NOT NULL,
      down_mbps REAL NOT NULL,
      up_mbps REAL NOT NULL,
      total_download_mb REAL NOT NULL,
      total_upload_mb REAL NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (network_id) REFERENCES networks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS routers (
      id TEXT PRIMARY KEY,
      network_id TEXT NOT NULL UNIQUE,
      vendor TEXT NOT NULL DEFAULT 'generic',
      model TEXT,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 80,
      username TEXT,
      encrypted_password TEXT,
      encrypted_api_token TEXT,
      connection_status TEXT NOT NULL DEFAULT 'unconfigured',
      last_checked_at TEXT,
      last_error TEXT,
      capabilities_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (network_id) REFERENCES networks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);

  // Safe idempotent schema migrations for router metadata
  const routerCols = db.prepare('PRAGMA table_info(routers)').all() as Array<{ name: string }>;
  const colNames = new Set(routerCols.map((c) => c.name));
  if (!colNames.has('firmware_version')) {
    db.exec('ALTER TABLE routers ADD COLUMN firmware_version TEXT;');
  }
  if (!colNames.has('protocol')) {
    db.exec('ALTER TABLE routers ADD COLUMN protocol TEXT;');
  }

  // Ensure default real network row exists so fresh installs have a valid workspace
  const existingNetworks = db.prepare('SELECT COUNT(*) as count FROM networks WHERE is_demo = 0').get() as { count: number };
  if (existingNetworks.count === 0) {
    const now = new Date().toISOString();
    const id = 'net-primary-local';
    db.prepare(`
      INSERT INTO networks (
        id, name, ssid, subnet, gateway_ip, local_ip, public_ip, isp_name,
        internet_status, is_active, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    `).run(
      id,
      'الشبكة المحلية',
      null,
      null,
      null,
      null,
      null,
      null,
      'unknown',
      now,
      now
    );
  }
}

export function defaultSettings(): AppSettings {
  const activeNet = db.prepare('SELECT id FROM networks ORDER BY is_active DESC, created_at ASC LIMIT 1').get() as { id: string } | undefined;
  return {
    language: 'ar',
    theme: 'dark',
    demoMode: false,
    engineUrl: '',
    activeNetworkId: activeNet?.id ?? null,
    notifications: {
      newUnknownDevice: true,
      specificDeviceEvents: true,
      internetOutage: true,
      dataLimitExceeded: false,
      routerUnreachable: true,
      engineStopped: true,
      dataLimitGb: 50,
      watchedDeviceIds: [],
    },
  };
}

export function getSettings(): AppSettings {
  const rows = db.prepare('SELECT key, value_json FROM settings').all() as Array<{ key: string; value_json: string }>;
  const settings = defaultSettings();
  for (const row of rows) {
    try {
      const val = JSON.parse(row.value_json);
      if (row.key === 'app_settings' && val && typeof val === 'object') {
        Object.assign(settings, val);
        if (val.notifications && typeof val.notifications === 'object') {
          settings.notifications = { ...defaultSettings().notifications, ...val.notifications };
        }
      }
    } catch {
      // ignore corrupted setting row
    }
  }
  return settings;
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const next: AppSettings = {
    ...current,
    ...partial,
    notifications: partial.notifications
      ? { ...current.notifications, ...partial.notifications }
      : current.notifications,
  };
  db.prepare(`
    INSERT INTO settings (key, value_json) VALUES ('app_settings', ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
  `).run(JSON.stringify(next));
  return next;
}

export function getAdminPasscodeHash(): string | null {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get('admin_passcode_hash') as
    | { value_json: string }
    | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value_json);
    return typeof parsed === 'string' && parsed.includes(':') ? parsed : null;
  } catch {
    return null;
  }
}

export function isAdminClaimed(): boolean {
  return getAdminPasscodeHash() !== null;
}

export function claimAdminPasscodeHash(hash: string): boolean {
  const res = db
    .prepare('INSERT OR IGNORE INTO settings (key, value_json) VALUES (?, ?)')
    .run('admin_passcode_hash', JSON.stringify(hash));
  return Number(res.changes) > 0;
}

function mapNetwork(row: Record<string, unknown>): NetworkRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    ssid: row.ssid ? String(row.ssid) : null,
    subnet: row.subnet ? String(row.subnet) : null,
    gatewayIp: row.gateway_ip ? String(row.gateway_ip) : null,
    localIp: row.local_ip ? String(row.local_ip) : null,
    publicIp: row.public_ip ? String(row.public_ip) : null,
    ispName: row.isp_name ? String(row.isp_name) : null,
    internetStatus: String(row.internet_status) as NetworkRecord['internetStatus'],
    isActive: Number(row.is_active) === 1,
    isDemo: Number(row.is_demo) === 1,
    autoDetectFingerprint: row.auto_detect_fingerprint ? String(row.auto_detect_fingerprint) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapDevice(row: Record<string, unknown>): DeviceRecord {
  let methods: string[] = [];
  try {
    const parsed = JSON.parse(String(row.discovery_methods ?? '[]'));
    if (Array.isArray(parsed)) methods = parsed.map(String);
  } catch {
    methods = [];
  }
  return {
    id: String(row.id),
    networkId: String(row.network_id),
    hostname: row.hostname ? String(row.hostname) : null,
    hostnameSource: row.hostname_source ? String(row.hostname_source) : null,
    customName: row.custom_name ? String(row.custom_name) : null,
    ownerName: row.owner_name ? String(row.owner_name) : null,
    ip: String(row.ip),
    previousIp: row.previous_ip ? String(row.previous_ip) : null,
    mac: row.mac ? String(row.mac) : null,
    isRandomMac: Number(row.is_random_mac) === 1,
    vendor: row.vendor ? String(row.vendor) : null,
    deviceType: String(row.device_type) as DeviceType,
    customIcon: row.custom_icon ? (String(row.custom_icon) as DeviceType) : null,
    os: row.os ? String(row.os) : null,
    model: row.model ? String(row.model) : null,
    category: row.category ? String(row.category) : null,
    notes: row.notes ? String(row.notes) : null,
    connectionType: String(row.connection_type) as DeviceRecord['connectionType'],
    signalDbm: row.signal_dbm !== null && row.signal_dbm !== undefined ? Number(row.signal_dbm) : null,
    status: String(row.status) as DeviceRecord['status'],
    trustStatus: String(row.trust_status) as DeviceRecord['trustStatus'],
    isFavorite: Number(row.is_favorite) === 1,
    isBlocked: Number(row.is_blocked) === 1,
    isPaused: Number(row.is_paused) === 1,
    isCurrentDevice: Number(row.is_current_device) === 1,
    isGateway: Number(row.is_gateway) === 1,
    downloadLimitMbps: row.download_limit_mbps !== null && row.download_limit_mbps !== undefined ? Number(row.download_limit_mbps) : null,
    uploadLimitMbps: row.upload_limit_mbps !== null && row.upload_limit_mbps !== undefined ? Number(row.upload_limit_mbps) : null,
    qosPriority: row.qos_priority ? (String(row.qos_priority) as DeviceRecord['qosPriority']) : null,
    firstSeen: String(row.first_seen),
    lastSeen: String(row.last_seen),
    observedDurationSeconds: Number(row.observed_duration_seconds ?? 0),
    pingMs: row.ping_ms !== null && row.ping_ms !== undefined ? Number(row.ping_ms) : null,
    downMbps: row.down_mbps !== null && row.down_mbps !== undefined ? Number(row.down_mbps) : null,
    upMbps: row.up_mbps !== null && row.up_mbps !== undefined ? Number(row.up_mbps) : null,
    totalDownloadMb: row.total_download_mb !== null && row.total_download_mb !== undefined ? Number(row.total_download_mb) : null,
    totalUploadMb: row.total_upload_mb !== null && row.total_upload_mb !== undefined ? Number(row.total_upload_mb) : null,
    discoveryMethods: methods,
    isDemo: Number(row.is_demo) === 1,
  };
}

function mapActivity(row: Record<string, unknown>): ActivityLogRecord {
  return {
    id: String(row.id),
    networkId: String(row.network_id),
    deviceId: row.device_id ? String(row.device_id) : null,
    deviceName: row.device_name ? String(row.device_name) : null,
    ownerName: row.owner_name ? String(row.owner_name) : null,
    eventType: String(row.event_type) as ActivityEventType,
    messageAr: String(row.message_ar),
    messageEn: String(row.message_en),
    details: row.details ? String(row.details) : null,
    timestamp: String(row.timestamp),
    isDemo: Number(row.is_demo) === 1,
  };
}

function mapSpeedTest(row: Record<string, unknown>): SpeedTestRecord {
  return {
    id: String(row.id),
    networkId: String(row.network_id),
    downloadMbps: Number(row.download_mbps),
    uploadMbps: Number(row.upload_mbps),
    pingMs: Number(row.ping_ms),
    jitterMs: Number(row.jitter_ms),
    packetLossPct: row.packet_loss_pct !== null && row.packet_loss_pct !== undefined ? Number(row.packet_loss_pct) : null,
    source: String(row.source) as SpeedTestRecord['source'],
    serverLabel: String(row.server_label),
    timestamp: String(row.timestamp),
    isDemo: Number(row.is_demo) === 1,
  };
}

function mapTraffic(row: Record<string, unknown>): TrafficSampleRecord {
  return {
    id: String(row.id),
    networkId: String(row.network_id),
    deviceId: row.device_id ? String(row.device_id) : null,
    timestamp: String(row.timestamp),
    downMbps: Number(row.down_mbps),
    upMbps: Number(row.up_mbps),
    totalDownloadMb: Number(row.total_download_mb),
    totalUploadMb: Number(row.total_upload_mb),
    isDemo: Number(row.is_demo) === 1,
  };
}

function mapRouter(row: Record<string, unknown>): RouterConfigRecord {
  let caps: RouterCapabilities = getEmptyCapabilities();
  try {
    caps = { ...caps, ...JSON.parse(String(row.capabilities_json ?? '{}')) };
  } catch {
    caps = getRouterAdapter(String(row.vendor) as RouterVendorId).defaultCapabilities;
  }
  return {
    id: String(row.id),
    networkId: String(row.network_id),
    vendor: String(row.vendor) as RouterVendorId,
    model: row.model ? String(row.model) : null,
    firmwareVersion: row.firmware_version ? String(row.firmware_version) : null,
    protocol: row.protocol ? (String(row.protocol) as RouterConfigRecord['protocol']) : null,
    host: String(row.host),
    port: Number(row.port ?? 80),
    username: row.username ? String(row.username) : null,
    hasPassword: maskSecretStatus(row.encrypted_password as string | null),
    hasApiToken: maskSecretStatus(row.encrypted_api_token as string | null),
    connectionStatus: String(row.connection_status) as RouterConfigRecord['connectionStatus'],
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    capabilities: caps,
    updatedAt: String(row.updated_at),
  };
}

export function listNetworks(includeDemo: boolean): NetworkRecord[] {
  const rows = includeDemo
    ? db.prepare('SELECT * FROM networks ORDER BY is_demo DESC, is_active DESC, created_at ASC').all()
    : db.prepare('SELECT * FROM networks WHERE is_demo = 0 ORDER BY is_active DESC, created_at ASC').all();
  return (rows as Record<string, unknown>[]).map(mapNetwork);
}

export function getNetworkById(id: string): NetworkRecord | null {
  const row = db.prepare('SELECT * FROM networks WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapNetwork(row) : null;
}

export function createNetwork(input: {
  name: string;
  ssid?: string | null;
  subnet?: string | null;
  gatewayIp?: string | null;
  ispName?: string | null;
  isDemo?: boolean;
}): NetworkRecord {
  const now = new Date().toISOString();
  const id = `net-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO networks (
      id, name, ssid, subnet, gateway_ip, local_ip, public_ip, isp_name,
      internet_status, is_active, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, 'unknown', 0, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    input.ssid?.trim() || null,
    input.subnet?.trim() || null,
    input.gatewayIp?.trim() || null,
    input.ispName?.trim() || null,
    input.isDemo ? 1 : 0,
    now,
    now
  );
  return getNetworkById(id)!;
}

export function updateNetwork(
  id: string,
  patch: Partial<Pick<NetworkRecord, 'name' | 'ssid' | 'subnet' | 'gatewayIp' | 'localIp' | 'publicIp' | 'ispName' | 'internetStatus'>>
): NetworkRecord | null {
  const existing = getNetworkById(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE networks
    SET name = ?, ssid = ?, subnet = ?, gateway_ip = ?, local_ip = ?, public_ip = ?,
        isp_name = ?, internet_status = ?, updated_at = ?
    WHERE id = ?
  `).run(
    patch.name?.trim() ?? existing.name,
    patch.ssid !== undefined ? patch.ssid : existing.ssid,
    patch.subnet !== undefined ? patch.subnet : existing.subnet,
    patch.gatewayIp !== undefined ? patch.gatewayIp : existing.gatewayIp,
    patch.localIp !== undefined ? patch.localIp : existing.localIp,
    patch.publicIp !== undefined ? patch.publicIp : existing.publicIp,
    patch.ispName !== undefined ? patch.ispName : existing.ispName,
    patch.internetStatus ?? existing.internetStatus,
    now,
    id
  );
  return getNetworkById(id);
}

export function setActiveNetwork(id: string): NetworkRecord | null {
  const target = getNetworkById(id);
  if (!target) return null;
  db.prepare('UPDATE networks SET is_active = 0').run();
  db.prepare('UPDATE networks SET is_active = 1 WHERE id = ?').run(id);
  saveSettings({ activeNetworkId: id });
  return getNetworkById(id);
}

export function deleteNetwork(id: string): boolean {
  const result = db.prepare('DELETE FROM networks WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function listDevices(networkId: string): DeviceRecord[] {
  const rows = db
    .prepare('SELECT * FROM devices WHERE network_id = ? ORDER BY status DESC, is_favorite DESC, last_seen DESC')
    .all(networkId) as Record<string, unknown>[];
  return rows.map(mapDevice);
}

export function getDeviceById(id: string): DeviceRecord | null {
  const row = db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapDevice(row) : null;
}

export function updateDeviceUserFields(
  id: string,
  patch: Partial<
    Pick<
      DeviceRecord,
      | 'customName'
      | 'ownerName'
      | 'deviceType'
      | 'customIcon'
      | 'notes'
      | 'category'
      | 'trustStatus'
      | 'isFavorite'
      | 'isBlocked'
      | 'isPaused'
      | 'downloadLimitMbps'
      | 'uploadLimitMbps'
      | 'qosPriority'
    >
  >
): DeviceRecord | null {
  const existing = getDeviceById(id);
  if (!existing) return null;

  const isBlocked = patch.isBlocked !== undefined ? (patch.isBlocked ? 1 : 0) : existing.isBlocked ? 1 : 0;
  const isPaused = patch.isPaused !== undefined ? (patch.isPaused ? 1 : 0) : existing.isPaused ? 1 : 0;

  db.prepare(`
    UPDATE devices
    SET custom_name = ?,
        owner_name = ?,
        device_type = ?,
        custom_icon = ?,
        notes = ?,
        category = ?,
        trust_status = ?,
        is_favorite = ?,
        is_blocked = ?,
        is_paused = ?,
        download_limit_mbps = ?,
        upload_limit_mbps = ?,
        qos_priority = ?
    WHERE id = ?
  `).run(
    patch.customName !== undefined ? (patch.customName?.trim() || null) : existing.customName,
    patch.ownerName !== undefined ? (patch.ownerName?.trim() || null) : existing.ownerName,
    patch.deviceType ?? existing.deviceType,
    patch.customIcon !== undefined ? patch.customIcon : existing.customIcon,
    patch.notes !== undefined ? (patch.notes?.trim() || null) : existing.notes,
    patch.category !== undefined ? (patch.category?.trim() || null) : existing.category,
    patch.trustStatus ?? existing.trustStatus,
    patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : existing.isFavorite ? 1 : 0,
    isBlocked,
    isPaused,
    patch.downloadLimitMbps !== undefined ? patch.downloadLimitMbps : existing.downloadLimitMbps,
    patch.uploadLimitMbps !== undefined ? patch.uploadLimitMbps : existing.uploadLimitMbps,
    patch.qosPriority !== undefined ? patch.qosPriority : existing.qosPriority,
    id
  );
  return getDeviceById(id);
}

export function addActivityLog(input: {
  networkId: string;
  deviceId?: string | null;
  deviceName?: string | null;
  ownerName?: string | null;
  eventType: ActivityEventType;
  messageAr: string;
  messageEn: string;
  details?: string | null;
  timestamp?: string;
  isDemo?: boolean;
}): ActivityLogRecord {
  const id = `act-${crypto.randomUUID().slice(0, 10)}`;
  const ts = input.timestamp ?? new Date().toISOString();
  db.prepare(`
    INSERT INTO activity_logs (
      id, network_id, device_id, device_name, owner_name,
      event_type, message_ar, message_en, details, timestamp, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.networkId,
    input.deviceId ?? null,
    input.deviceName ?? null,
    input.ownerName ?? null,
    input.eventType,
    input.messageAr,
    input.messageEn,
    input.details ?? null,
    ts,
    input.isDemo ? 1 : 0
  );
  const row = db.prepare('SELECT * FROM activity_logs WHERE id = ?').get(id) as Record<string, unknown>;
  return mapActivity(row);
}

export function listActivityLogs(networkId: string, limit = 250): ActivityLogRecord[] {
  const rows = db
    .prepare('SELECT * FROM activity_logs WHERE network_id = ? ORDER BY timestamp DESC LIMIT ?')
    .all(networkId, Math.max(1, Math.min(1000, limit))) as Record<string, unknown>[];
  return rows.map(mapActivity);
}

export function clearActivityLogs(networkId: string): number {
  const res = db.prepare('DELETE FROM activity_logs WHERE network_id = ?').run(networkId);
  return Number(res.changes);
}

export function saveSpeedTest(input: Omit<SpeedTestRecord, 'id'>): SpeedTestRecord {
  const id = `spd-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(`
    INSERT INTO speed_tests (
      id, network_id, download_mbps, upload_mbps, ping_ms, jitter_ms,
      packet_loss_pct, source, server_label, timestamp, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.networkId,
    input.downloadMbps,
    input.uploadMbps,
    input.pingMs,
    input.jitterMs,
    input.packetLossPct,
    input.source,
    input.serverLabel,
    input.timestamp,
    input.isDemo ? 1 : 0
  );
  const row = db.prepare('SELECT * FROM speed_tests WHERE id = ?').get(id) as Record<string, unknown>;
  return mapSpeedTest(row);
}

export function listSpeedTests(networkId: string, limit = 100): SpeedTestRecord[] {
  const rows = db
    .prepare('SELECT * FROM speed_tests WHERE network_id = ? ORDER BY timestamp DESC LIMIT ?')
    .all(networkId, Math.max(1, Math.min(500, limit))) as Record<string, unknown>[];
  return rows.map(mapSpeedTest);
}

export function listTrafficSamples(networkId: string, limit = 120): TrafficSampleRecord[] {
  const rows = db
    .prepare('SELECT * FROM traffic_samples WHERE network_id = ? ORDER BY timestamp DESC LIMIT ?')
    .all(networkId, Math.max(1, Math.min(500, limit))) as Record<string, unknown>[];
  return rows.map(mapTraffic).reverse();
}

export function getRouterConfig(networkId: string): RouterConfigRecord | null {
  const row = db.prepare('SELECT * FROM routers WHERE network_id = ?').get(networkId) as Record<string, unknown> | undefined;
  return row ? mapRouter(row) : null;
}

export function saveRouterConfig(input: {
  networkId: string;
  vendor: RouterVendorId;
  model?: string | null;
  host: string;
  port: number;
  username?: string | null;
  password?: string | null;
  apiToken?: string | null;
  clearCredentials?: boolean;
}): RouterConfigRecord {
  const existingRow = db.prepare('SELECT * FROM routers WHERE network_id = ?').get(input.networkId) as Record<string, unknown> | undefined;
  const adapter = getRouterAdapter(input.vendor);
  const now = new Date().toISOString();

  let encPassword = existingRow?.encrypted_password ? String(existingRow.encrypted_password) : null;
  let encToken = existingRow?.encrypted_api_token ? String(existingRow.encrypted_api_token) : null;

  if (input.clearCredentials) {
    encPassword = null;
    encToken = null;
  } else {
    if (input.password && input.password.trim().length > 0) {
      encPassword = encryptSecret(input.password);
    }
    if (input.apiToken && input.apiToken.trim().length > 0) {
      encToken = encryptSecret(input.apiToken);
    }
  }

  const id = existingRow ? String(existingRow.id) : `rtr-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO routers (
      id, network_id, vendor, model, host, port, username,
      encrypted_password, encrypted_api_token, connection_status,
      last_checked_at, last_error, capabilities_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'disconnected', NULL, NULL, ?, ?)
    ON CONFLICT(network_id) DO UPDATE SET
      vendor = excluded.vendor,
      model = excluded.model,
      host = excluded.host,
      port = excluded.port,
      username = excluded.username,
      encrypted_password = excluded.encrypted_password,
      encrypted_api_token = excluded.encrypted_api_token,
      capabilities_json = excluded.capabilities_json,
      updated_at = excluded.updated_at
  `).run(
    id,
    input.networkId,
    input.vendor,
    input.model?.trim() || null,
    input.host.trim(),
    Number.isFinite(input.port) ? Math.max(1, Math.min(65535, Math.round(input.port))) : adapter.defaultPort,
    input.username?.trim() || null,
    encPassword,
    encToken,
    JSON.stringify(adapter.defaultCapabilities),
    now
  );

  return getRouterConfig(input.networkId)!;
}

export function deleteRouterCredentials(networkId: string): boolean {
  const res = db
    .prepare(`UPDATE routers SET encrypted_password = NULL, encrypted_api_token = NULL, connection_status = 'unconfigured', updated_at = ? WHERE network_id = ?`)
    .run(new Date().toISOString(), networkId);
  return Number(res.changes) > 0;
}

export function updateRouterStatus(
  networkId: string,
  status: RouterConfigRecord['connectionStatus'],
  lastError: string | null
): RouterConfigRecord | null {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE routers SET connection_status = ?, last_checked_at = ?, last_error = ?, updated_at = ?
    WHERE network_id = ?
  `).run(status, now, lastError, now, networkId);
  return getRouterConfig(networkId);
}

export function hasDecryptedRouterSecret(networkId: string): boolean {
  const row = db.prepare('SELECT encrypted_password, encrypted_api_token FROM routers WHERE network_id = ?').get(networkId) as
    | { encrypted_password: string | null; encrypted_api_token: string | null }
    | undefined;
  if (!row) return false;
  return Boolean(
    (row.encrypted_password && decryptSecret(row.encrypted_password)) ||
      (row.encrypted_api_token && decryptSecret(row.encrypted_api_token))
  );
}

export function getDecryptedRouterCredentials(
  networkId: string
): { username: string; password: string; apiToken: string } | null {
  const row = db
    .prepare('SELECT username, encrypted_password, encrypted_api_token FROM routers WHERE network_id = ?')
    .get(networkId) as
    | { username: string | null; encrypted_password: string | null; encrypted_api_token: string | null }
    | undefined;
  if (!row) return null;
  const password = row.encrypted_password ? decryptSecret(row.encrypted_password) || '' : '';
  const apiToken = row.encrypted_api_token ? decryptSecret(row.encrypted_api_token) || '' : '';
  return {
    username: row.username || 'admin',
    password,
    apiToken,
  };
}

export function updateRouterMetadata(
  networkId: string,
  patch: {
    model?: string | null;
    firmwareVersion?: string | null;
    protocol?: RouterConfigRecord['protocol'];
    capabilities?: RouterCapabilities;
    status?: RouterConfigRecord['connectionStatus'];
    lastError?: string | null;
  }
): RouterConfigRecord | null {
  const existing = db.prepare('SELECT * FROM routers WHERE network_id = ?').get(networkId) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE routers
    SET model = ?,
        firmware_version = ?,
        protocol = ?,
        capabilities_json = ?,
        connection_status = ?,
        last_checked_at = ?,
        last_error = ?,
        updated_at = ?
    WHERE network_id = ?
  `).run(
    patch.model !== undefined ? patch.model : (existing.model ? String(existing.model) : null),
    patch.firmwareVersion !== undefined
      ? patch.firmwareVersion
      : (existing.firmware_version ? String(existing.firmware_version) : null),
    patch.protocol !== undefined ? patch.protocol : (existing.protocol ? String(existing.protocol) : null),
    patch.capabilities ? JSON.stringify(patch.capabilities) : String(existing.capabilities_json),
    patch.status ?? String(existing.connection_status),
    now,
    patch.lastError !== undefined ? patch.lastError : (existing.last_error ? String(existing.last_error) : null),
    now,
    networkId
  );
  return getRouterConfig(networkId);
}

export function upsertDeviceFromDiscovery(input: Partial<DeviceRecord> & { networkId: string; ip: string }): DeviceRecord {
  const now = new Date().toISOString();
  const existingRow = input.mac
    ? (db.prepare('SELECT * FROM devices WHERE network_id = ? AND mac = ? LIMIT 1').get(input.networkId, input.mac) as Record<string, unknown> | undefined)
    : (db.prepare('SELECT * FROM devices WHERE network_id = ? AND ip = ? LIMIT 1').get(input.networkId, input.ip) as Record<string, unknown> | undefined);

  if (existingRow) {
    const prev = mapDevice(existingRow);
    const previousIp = prev.ip !== input.ip ? prev.ip : prev.previousIp;
    const methods = Array.from(new Set([...(prev.discoveryMethods || []), ...(input.discoveryMethods || [])]));
    db.prepare(`
      UPDATE devices
      SET ip = ?, previous_ip = ?, hostname = COALESCE(?, hostname), hostname_source = COALESCE(?, hostname_source),
          vendor = COALESCE(?, vendor), os = COALESCE(?, os), model = COALESCE(?, model),
          status = ?, last_seen = ?, ping_ms = COALESCE(?, ping_ms),
          discovery_methods = ?, is_current_device = ?, is_gateway = ?
      WHERE id = ?
    `).run(
      input.ip,
      previousIp,
      input.hostname ?? null,
      input.hostnameSource ?? null,
      input.vendor ?? null,
      input.os ?? null,
      input.model ?? null,
      input.status ?? 'online',
      now,
      input.pingMs ?? null,
      JSON.stringify(methods),
      input.isCurrentDevice ? 1 : prev.isCurrentDevice ? 1 : 0,
      input.isGateway ? 1 : prev.isGateway ? 1 : 0,
      prev.id
    );
    return getDeviceById(prev.id)!;
  }

  const id = `dev-${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(`
    INSERT INTO devices (
      id, network_id, hostname, hostname_source, ip, mac, is_random_mac,
      vendor, device_type, os, model, connection_type, signal_dbm,
      status, trust_status, is_current_device, is_gateway,
      first_seen, last_seen, observed_duration_seconds, ping_ms,
      discovery_methods, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    input.networkId,
    input.hostname ?? null,
    input.hostnameSource ?? null,
    input.ip,
    input.mac ?? null,
    input.isRandomMac ? 1 : 0,
    input.vendor ?? null,
    input.deviceType ?? 'unknown',
    input.os ?? null,
    input.model ?? null,
    input.connectionType ?? 'unknown',
    input.signalDbm ?? null,
    input.status ?? 'online',
    input.isCurrentDevice ? 1 : 0,
    input.isGateway ? 1 : 0,
    now,
    now,
    input.pingMs ?? null,
    JSON.stringify(input.discoveryMethods ?? []),
    input.isDemo ? 1 : 0
  );
  return getDeviceById(id)!;
}

export function seedDemoWorkspace(): NetworkRecord {
  const existing = db.prepare('SELECT * FROM networks WHERE id = ?').get('net-demo-home') as Record<string, unknown> | undefined;
  if (existing) {
    return mapNetwork(existing);
  }

  const now = Date.now();
  const isoAgo = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

  // Demo Network 1: Home
  db.prepare(`
    INSERT INTO networks (
      id, name, ssid, subnet, gateway_ip, local_ip, public_ip, isp_name,
      internet_status, is_active, is_demo, created_at, updated_at
    ) VALUES ('net-demo-home', 'شبكة المنزل (تجريبي)', 'Home-Fiber-5G', '192.168.1.0/24', '192.168.1.1', '192.168.1.24', '185.203.112.44', 'Fiber / Starlink (Demo)', 'online', 1, 1, ?, ?)
  `).run(isoAgo(60 * 24 * 30), isoAgo(1));

  // Demo Network 2: Office
  db.prepare(`
    INSERT INTO networks (
      id, name, ssid, subnet, gateway_ip, local_ip, public_ip, isp_name,
      internet_status, is_active, is_demo, created_at, updated_at
    ) VALUES ('net-demo-office', 'شبكة العمل (تجريبي)', 'Studio-LAN', '10.10.20.0/24', '10.10.20.1', '10.10.20.15', '91.198.174.12', 'Business Fiber (Demo)', 'online', 0, 1, ?, ?)
  `).run(isoAgo(60 * 24 * 14), isoAgo(180));

  const demoDevices: Array<Record<string, unknown>> = [
    {
      id: 'demo-dev-router', network_id: 'net-demo-home', hostname: 'mikrotik-rb5009.lan', hostname_source: 'Router API',
      custom_name: 'الراوتر الرئيسي', owner_name: 'البنية التحتية', ip: '192.168.1.1', previous_ip: null, mac: 'D4:CA:6D:41:2B:08',
      is_random_mac: 0, vendor: 'MikroTik', device_type: 'router', os: 'RouterOS 7.16', model: 'RB5009UG+S+IN',
      category: 'infrastructure', notes: 'البوابة الافتراضية للمنزل مع تفعيل Simple Queues.', connection_type: 'ethernet', signal_dbm: null,
      status: 'online', trust_status: 'trusted', is_favorite: 1, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 1,
      first_seen: isoAgo(60 * 24 * 45), last_seen: isoAgo(0), observed_duration_seconds: 60 * 60 * 24 * 30, ping_ms: 1.2,
      down_mbps: 18.4, up_mbps: 4.1, total_download_mb: 14200, total_upload_mb: 2800, methods: ['arp', 'dns', 'router_api'],
    },
    {
      id: 'demo-dev-macbook', network_id: 'net-demo-home', hostname: 'Hasan-MacBook-Pro.local', hostname_source: 'mDNS',
      custom_name: 'لابتوب العمل', owner_name: 'حسن', ip: '192.168.1.24', previous_ip: '192.168.1.19', mac: 'A4:83:E7:92:11:F4',
      is_random_mac: 0, vendor: 'Apple Inc.', device_type: 'laptop', os: 'macOS Sequoia', model: 'MacBook Pro 14"',
      category: 'work', notes: 'جهازك الحالي لإدارة الشبكة.', connection_type: 'wifi', signal_dbm: -42,
      status: 'online', trust_status: 'trusted', is_favorite: 1, is_blocked: 0, is_paused: 0, is_current_device: 1, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 32), last_seen: isoAgo(0), observed_duration_seconds: 60 * 60 * 214, ping_ms: 3.4,
      down_mbps: 7.8, up_mbps: 2.3, total_download_mb: 48200, total_upload_mb: 11400, methods: ['arp', 'mdns', 'dhcp'],
    },
    {
      id: 'demo-dev-iphone', network_id: 'net-demo-home', hostname: 'iPhone-15-Pro.local', hostname_source: 'mDNS',
      custom_name: 'هاتف حسن', owner_name: 'حسن', ip: '192.168.1.32', previous_ip: null, mac: '3E:91:BC:44:7A:02',
      is_random_mac: 1, vendor: 'Randomized MAC', device_type: 'smartphone', os: 'iOS 18', model: 'iPhone 15 Pro',
      category: 'personal', notes: 'يستخدم عنوان MAC خاص عشوائي على شبكة Wi-Fi.', connection_type: 'wifi', signal_dbm: -51,
      status: 'online', trust_status: 'trusted', is_favorite: 1, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 18), last_seen: isoAgo(1), observed_duration_seconds: 60 * 60 * 142, ping_ms: 8.6,
      down_mbps: 2.4, up_mbps: 0.4, total_download_mb: 19400, total_upload_mb: 2900, methods: ['arp', 'mdns', 'dhcp'],
    },
    {
      id: 'demo-dev-tv', network_id: 'net-demo-home', hostname: 'Samsung-QLED-LivingRoom', hostname_source: 'SSDP',
      custom_name: 'تلفاز الصالة', owner_name: 'العائلة', ip: '192.168.1.45', previous_ip: null, mac: '64:1C:AE:88:30:1D',
      is_random_mac: 0, vendor: 'Samsung Electronics', device_type: 'tv', os: 'Tizen OS', model: 'QN90C 65"',
      category: 'media', notes: 'متصل عبر Ethernet لتفادي تقطيع البث بدقة 4K.', connection_type: 'ethernet', signal_dbm: null,
      status: 'online', trust_status: 'trusted', is_favorite: 0, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 40), last_seen: isoAgo(0), observed_duration_seconds: 60 * 60 * 320, ping_ms: 1.9,
      down_mbps: 6.2, up_mbps: 0.1, total_download_mb: 89400, total_upload_mb: 1200, methods: ['arp', 'ssdp', 'dhcp'],
    },
    {
      id: 'demo-dev-nas', network_id: 'net-demo-home', hostname: 'synology-nas.lan', hostname_source: 'NetBIOS',
      custom_name: 'خادم الملفات NAS', owner_name: 'النسخ الاحتياطي', ip: '192.168.1.10', previous_ip: null, mac: '00:11:32:9C:55:E1',
      is_random_mac: 0, vendor: 'Synology Inc.', device_type: 'server', os: 'DSM 7.2', model: 'DS923+',
      category: 'infrastructure', notes: 'يحتضن النسخ الاحتياطي التلقائي ومكتبة الوسائط.', connection_type: 'ethernet', signal_dbm: null,
      status: 'online', trust_status: 'trusted', is_favorite: 1, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 45), last_seen: isoAgo(0), observed_duration_seconds: 60 * 60 * 24 * 40, ping_ms: 0.9,
      down_mbps: 1.1, up_mbps: 1.2, total_download_mb: 34200, total_upload_mb: 68500, methods: ['arp', 'netbios', 'dns', 'router_api'],
    },
    {
      id: 'demo-dev-ps5', network_id: 'net-demo-home', hostname: 'PS5-客厅-912', hostname_source: 'DHCP',
      custom_name: 'PlayStation 5', owner_name: 'أحمد', ip: '192.168.1.58', previous_ip: null, mac: '28:DF:EB:12:4A:90',
      is_random_mac: 0, vendor: 'Sony Interactive', device_type: 'console', os: 'PlayStation OS', model: 'CFI-2000',
      category: 'gaming', notes: 'مضبوط بأولوية QoS عالية أثناء اللعب.', connection_type: 'ethernet', signal_dbm: null,
      status: 'offline', trust_status: 'trusted', is_favorite: 0, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 20), last_seen: isoAgo(210), observed_duration_seconds: 60 * 60 * 88, ping_ms: null,
      down_mbps: 0, up_mbps: 0, total_download_mb: 112500, total_upload_mb: 3400, methods: ['arp', 'dhcp'],
    },
    {
      id: 'demo-dev-cam', network_id: 'net-demo-home', hostname: 'tapo-cam-entrance', hostname_source: 'DHCP',
      custom_name: 'كاميرا المدخل', owner_name: 'الأمان', ip: '192.168.1.72', previous_ip: null, mac: 'B0:A7:B9:33:E2:15',
      is_random_mac: 0, vendor: 'TP-Link Systems', device_type: 'camera', os: 'Embedded Linux', model: 'Tapo C210',
      category: 'security', notes: 'محدودة بسرعة رفع 4 Mbps داخل شبكة IoT.', connection_type: 'wifi', signal_dbm: -64,
      status: 'online', trust_status: 'trusted', is_favorite: 0, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 38), last_seen: isoAgo(0), observed_duration_seconds: 60 * 60 * 24 * 28, ping_ms: 14.3,
      down_mbps: 0.2, up_mbps: 1.8, total_download_mb: 1200, total_upload_mb: 24500, methods: ['arp', 'ssdp', 'dhcp'],
    },
    {
      id: 'demo-dev-unknown', network_id: 'net-demo-home', hostname: null, hostname_source: null,
      custom_name: null, owner_name: null, ip: '192.168.1.91', previous_ip: null, mac: '7A:44:9E:01:C6:88',
      is_random_mac: 1, vendor: 'Randomized MAC', device_type: 'unknown', os: null, model: null,
      category: null, notes: null, connection_type: 'wifi', signal_dbm: -71,
      status: 'online', trust_status: 'unknown', is_favorite: 0, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(18), last_seen: isoAgo(0), observed_duration_seconds: 1080, ping_ms: 26.5,
      down_mbps: 0.7, up_mbps: 0.1, total_download_mb: 142, total_upload_mb: 18, methods: ['arp'],
    },
    {
      id: 'demo-dev-printer', network_id: 'net-demo-home', hostname: 'HP-LaserJet-M110w', hostname_source: 'mDNS',
      custom_name: 'طابعة المكتب', owner_name: 'المكتب المنزلي', ip: '192.168.1.60', previous_ip: '192.168.1.53', mac: 'FC:3F:DB:71:09:4C',
      is_random_mac: 0, vendor: 'HP Inc.', device_type: 'printer', os: 'HP Firmware', model: 'LaserJet M110w',
      category: 'office', notes: null, connection_type: 'wifi', signal_dbm: -59,
      status: 'offline', trust_status: 'trusted', is_favorite: 0, is_blocked: 0, is_paused: 0, is_current_device: 0, is_gateway: 0,
      first_seen: isoAgo(60 * 24 * 26), last_seen: isoAgo(60 * 14), observed_duration_seconds: 60 * 60 * 65, ping_ms: null,
      down_mbps: 0, up_mbps: 0, total_download_mb: 310, total_upload_mb: 44, methods: ['arp', 'mdns'],
    },
  ];

  const insertDev = db.prepare(`
    INSERT INTO devices (
      id, network_id, hostname, hostname_source, custom_name, owner_name, ip, previous_ip, mac,
      is_random_mac, vendor, device_type, custom_icon, os, model, category, notes, connection_type,
      signal_dbm, status, trust_status, is_favorite, is_blocked, is_paused, is_current_device, is_gateway,
      download_limit_mbps, upload_limit_mbps, qos_priority, first_seen, last_seen,
      observed_duration_seconds, ping_ms, down_mbps, up_mbps, total_download_mb, total_upload_mb,
      discovery_methods, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const d of demoDevices) {
    insertDev.run(
      d.id as string, d.network_id as string, (d.hostname as string) ?? null, (d.hostname_source as string) ?? null,
      (d.custom_name as string) ?? null, (d.owner_name as string) ?? null, d.ip as string, (d.previous_ip as string) ?? null,
      (d.mac as string) ?? null, Number(d.is_random_mac), (d.vendor as string) ?? null, d.device_type as string,
      (d.os as string) ?? null, (d.model as string) ?? null, (d.category as string) ?? null, (d.notes as string) ?? null,
      d.connection_type as string, (d.signal_dbm as number) ?? null, d.status as string, d.trust_status as string,
      Number(d.is_favorite), Number(d.is_blocked), Number(d.is_paused), Number(d.is_current_device), Number(d.is_gateway),
      d.id === 'demo-dev-cam' ? 4 : null, d.id === 'demo-dev-ps5' ? 'high' : 'normal',
      d.first_seen as string, d.last_seen as string, Number(d.observed_duration_seconds),
      (d.ping_ms as number) ?? null, (d.down_mbps as number) ?? null, (d.up_mbps as number) ?? null,
      (d.total_download_mb as number) ?? null, (d.total_upload_mb as number) ?? null, JSON.stringify(d.methods)
    );
  }

  // Activity logs
  const demoLogs: Array<[string | null, string | null, string | null, ActivityEventType, string, string, string | null, number]> = [
    ['demo-dev-unknown', '192.168.1.91', null, 'device_new', 'تم اكتشاف جهاز جديد غير معروف على الشبكة (MAC عشوائي)', 'New unknown device detected on the network (randomized MAC)', '192.168.1.91 · 7A:44:9E:01:C6:88', 18],
    ['demo-dev-iphone', 'هاتف حسن', 'حسن', 'device_returned', 'عاد جهاز معروف (هاتف حسن) للاتصال بالشبكة', 'Known device (Hasan iPhone) reconnected to network', 'RSSI -51 dBm', 42],
    ['demo-dev-macbook', 'لابتوب العمل', 'حسن', 'ip_changed', 'تغيّر عنوان IP لجهاز لابتوب العمل', 'IP address changed for Work Laptop', '192.168.1.19 → 192.168.1.24', 95],
    ['demo-dev-ps5', 'PlayStation 5', 'أحمد', 'device_disconnected', 'انقطع اتصال جهاز PlayStation 5', 'PlayStation 5 disconnected from network', 'Ethernet', 210],
    ['demo-dev-cam', 'كاميرا المدخل', 'الأمان', 'speed_limit_changed', 'تم تحديد سرعة الرفع لكاميرا المدخل إلى 4 Mbps', 'Upload limit updated to 4 Mbps for Entrance Camera', 'Simple Queue', 360],
    [null, null, null, 'internet_restored', 'عاد الاتصال بالإنترنت بعد انقطاع دام دقيقتين', 'Internet connection restored after 2-minute outage', 'ISP Gateway', 640],
    [null, null, null, 'internet_down', 'انقطاع مؤقت في الاتصال بالإنترنت عبر البوابة 192.168.1.1', 'Temporary internet outage detected at gateway 192.168.1.1', 'WAN Timeout', 642],
    ['demo-dev-printer', 'طابعة المكتب', 'المكتب المنزلي', 'device_disconnected', 'انقطع اتصال طابعة المكتب (وضع السكون)', 'Office Printer disconnected (sleep mode)', 'Wi-Fi', 840],
    [null, null, null, 'scan_completed', 'اكتمل فحص الشبكة: 7 أجهزة متصلة · جهاز واحد غير معروف', 'Network scan completed: 7 online · 1 unknown device', 'ARP / mDNS / SSDP', 1200],
  ];

  for (const [devId, devName, owner, type, ar, en, details, mins] of demoLogs) {
    addActivityLog({
      networkId: 'net-demo-home',
      deviceId: devId,
      deviceName: devName,
      ownerName: owner,
      eventType: type,
      messageAr: ar,
      messageEn: en,
      details,
      timestamp: isoAgo(mins),
      isDemo: true,
    });
  }

  // Speed test history (labeled explicitly as demo)
  const demoSpeeds = [
    [186.4, 42.1, 14.2, 2.1, 0, 60 * 24 * 12],
    [212.8, 48.9, 12.8, 1.7, 0, 60 * 24 * 7],
    [174.2, 39.5, 19.4, 4.3, 0.2, 60 * 24 * 4],
    [228.5, 51.4, 11.9, 1.4, 0, 60 * 24 * 2],
    [219.1, 49.8, 13.1, 1.9, 0, 60 * 6],
    [234.6, 53.2, 11.4, 1.2, 0, 48],
  ];
  for (const [dl, ul, ping, jitter, loss, mins] of demoSpeeds) {
    saveSpeedTest({
      networkId: 'net-demo-home',
      downloadMbps: dl,
      uploadMbps: ul,
      pingMs: ping,
      jitterMs: jitter,
      packetLossPct: loss,
      source: 'demo',
      serverLabel: 'Demo Preview Dataset',
      timestamp: isoAgo(mins),
      isDemo: true,
    });
  }

  // Traffic samples (24 hours)
  const insTraffic = db.prepare(`
    INSERT INTO traffic_samples (id, network_id, device_id, timestamp, down_mbps, up_mbps, total_download_mb, total_upload_mb, is_demo)
    VALUES (?, 'net-demo-home', NULL, ?, ?, ?, ?, ?, 1)
  `);
  for (let i = 23; i >= 0; i--) {
    const wave = Math.sin((24 - i) * 0.45) * 0.5 + 0.5;
    const dl = Number((4.5 + wave * 28.0).toFixed(1));
    const ul = Number((1.4 + wave * 8.2).toFixed(1));
    insTraffic.run(
      `trf-demo-${i}`,
      isoAgo(i * 60),
      dl,
      ul,
      Number((dl * 145).toFixed(1)),
      Number((ul * 95).toFixed(1))
    );
  }

  // Demo router configuration (no real password stored)
  db.prepare(`
    INSERT INTO routers (
      id, network_id, vendor, model, host, port, username,
      encrypted_password, encrypted_api_token, connection_status,
      last_checked_at, last_error, capabilities_json, updated_at
    ) VALUES (
      'rtr-demo-home', 'net-demo-home', 'mikrotik', 'RB5009UG+S+IN', '192.168.1.1', 443, 'netscope-ro',
      NULL, NULL, 'disconnected', ?, NULL, ?, ?
    )
  `).run(isoAgo(5), JSON.stringify(getRouterAdapter('mikrotik').defaultCapabilities), isoAgo(5));

  return getNetworkById('net-demo-home')!;
}

export function purgeDemoWorkspace(): void {
  db.prepare('DELETE FROM networks WHERE is_demo = 1').run();
}

export function purgeAllUserData(): void {
  db.prepare('DELETE FROM activity_logs').run();
  db.prepare('DELETE FROM speed_tests').run();
  db.prepare('DELETE FROM traffic_samples').run();
  db.prepare('DELETE FROM devices').run();
  db.prepare('DELETE FROM routers').run();
  db.prepare('DELETE FROM networks WHERE is_demo = 1').run();
  db.prepare(`UPDATE networks SET ssid = NULL, subnet = NULL, gateway_ip = NULL, local_ip = NULL, public_ip = NULL, isp_name = NULL, internet_status = 'unknown' WHERE is_demo = 0`).run();
}
