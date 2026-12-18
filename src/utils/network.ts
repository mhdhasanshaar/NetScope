import type { ActivityLogRecord, DeviceRecord, DeviceType, Language } from '../types/netscope';

export function getDeviceDisplayName(device: Pick<DeviceRecord, 'customName' | 'hostname' | 'model' | 'vendor' | 'ip'>): string {
  return (
    device.customName?.trim() ||
    device.hostname?.trim() ||
    device.model?.trim() ||
    (device.vendor && device.vendor !== 'Randomized MAC' ? device.vendor : '') ||
    device.ip
  );
}

export function formatUsageMb(mb: number | null | undefined, lang: Language): string {
  if (mb === null || mb === undefined || !Number.isFinite(mb)) {
    return lang === 'ar' ? 'غير متاح' : 'N/A';
  }
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatDuration(seconds: number, lang: Language): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return lang === 'ar' ? 'أقل من دقيقة' : '< 1m';
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (lang === 'ar') {
    if (days > 0) return `${days} ي ${hours} س`;
    if (hours > 0) return `${hours} س ${minutes} د`;
    return `${Math.max(1, minutes)} د`;
  }
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

export function formatRelativeTime(iso: string, lang: Language, nowMs: number = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));

  if (diffSec < 60) return lang === 'ar' ? 'الآن' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'ar' ? `منذ ${diffMin} د` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'ar' ? `منذ ${diffHr} س` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return lang === 'ar' ? `منذ ${diffDay} يوم` : `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(lang === 'ar' ? 'ar' : 'en', {
    month: 'short',
    day: 'numeric',
  });
}

export function calculateThroughputMbps(bytes: number, durationMs: number): number {
  if (!Number.isFinite(bytes) || !Number.isFinite(durationMs) || bytes <= 0 || durationMs <= 0) {
    return 0;
  }
  const bits = bytes * 8;
  const seconds = durationMs / 1000;
  return Number((bits / seconds / 1_000_000).toFixed(2));
}

export function calculateJitterMs(rttSamples: number[]): number {
  const valid = rttSamples.filter((n) => Number.isFinite(n) && n >= 0);
  if (valid.length < 2) return 0;
  let totalDelta = 0;
  for (let i = 1; i < valid.length; i++) {
    totalDelta += Math.abs(valid[i] - valid[i - 1]);
  }
  return Number((totalDelta / (valid.length - 1)).toFixed(2));
}

export function isRandomMacClient(mac: string | null | undefined): boolean {
  if (!mac) return false;
  const cleaned = mac.replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length < 2) return false;
  const firstByte = parseInt(cleaned.slice(0, 2), 16);
  return (firstByte & 0x02) === 0x02;
}

export type DeviceFilterStatus = 'all' | 'online' | 'offline' | 'unknown' | 'trusted' | 'favorite' | 'blocked';
export type DeviceSortKey = 'name' | 'status' | 'type' | 'owner' | 'usage' | 'ping' | 'lastSeen';

export interface DeviceQueryOptions {
  search: string;
  statusFilter: DeviceFilterStatus;
  typeFilter: DeviceType | 'all';
  ownerFilter: string;
  sortBy: DeviceSortKey;
  sortDir: 'asc' | 'desc';
}

export function filterAndSortDevices(devices: DeviceRecord[], options: DeviceQueryOptions): DeviceRecord[] {
  const q = options.search.trim().toLowerCase();

  const filtered = devices.filter((d) => {
    if (options.statusFilter === 'online' && d.status !== 'online') return false;
    if (options.statusFilter === 'offline' && d.status !== 'offline') return false;
    if (options.statusFilter === 'unknown' && d.trustStatus !== 'unknown') return false;
    if (options.statusFilter === 'trusted' && d.trustStatus !== 'trusted') return false;
    if (options.statusFilter === 'favorite' && !d.isFavorite) return false;
    if (options.statusFilter === 'blocked' && !d.isBlocked) return false;

    if (options.typeFilter !== 'all' && (d.customIcon || d.deviceType) !== options.typeFilter) return false;
    if (options.ownerFilter !== 'all' && (d.ownerName || '') !== options.ownerFilter) return false;

    if (q) {
      const hay = [
        d.customName,
        d.hostname,
        d.ownerName,
        d.ip,
        d.mac,
        d.vendor,
        d.model,
        d.os,
        d.category,
        d.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const dir = options.sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (options.sortBy) {
      case 'name':
        return getDeviceDisplayName(a).localeCompare(getDeviceDisplayName(b)) * dir;
      case 'status': {
        const av = a.status === 'online' ? 1 : 0;
        const bv = b.status === 'online' ? 1 : 0;
        return (av - bv) * dir;
      }
      case 'type':
        return (a.customIcon || a.deviceType).localeCompare(b.customIcon || b.deviceType) * dir;
      case 'owner':
        return (a.ownerName || '').localeCompare(b.ownerName || '') * dir;
      case 'usage': {
        const au = (a.totalDownloadMb ?? 0) + (a.totalUploadMb ?? 0);
        const bu = (b.totalDownloadMb ?? 0) + (b.totalUploadMb ?? 0);
        return (au - bu) * dir;
      }
      case 'ping': {
        const ap = a.pingMs ?? Number.POSITIVE_INFINITY;
        const bp = b.pingMs ?? Number.POSITIVE_INFINITY;
        return (ap - bp) * dir;
      }
      case 'lastSeen':
      default:
        return (Date.parse(a.lastSeen) - Date.parse(b.lastSeen)) * dir;
    }
  });
}

export function csvEscapeCell(raw: string | null | undefined): string {
  const str = String(raw ?? '');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildActivityCsv(logs: ActivityLogRecord[], lang: Language): string {
  const headers =
    lang === 'ar'
      ? ['الوقت', 'نوع الحدث', 'الجهاز', 'صاحب الجهاز', 'الوصف', 'التفاصيل', 'تجريبي']
      : ['Timestamp', 'Event Type', 'Device', 'Owner', 'Message', 'Details', 'Demo'];

  const rows = logs.map((l) => [
    csvEscapeCell(l.timestamp),
    csvEscapeCell(l.eventType),
    csvEscapeCell(l.deviceName),
    csvEscapeCell(l.ownerName),
    csvEscapeCell(lang === 'ar' ? l.messageAr : l.messageEn),
    csvEscapeCell(l.details),
    csvEscapeCell(l.isDemo ? 'Yes' : 'No'),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}
