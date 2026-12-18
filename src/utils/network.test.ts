import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityCsv,
  calculateJitterMs,
  calculateThroughputMbps,
  csvEscapeCell,
  filterAndSortDevices,
  formatDuration,
  formatUsageMb,
  getDeviceDisplayName,
  isRandomMacClient,
} from './network';
import type { ActivityLogRecord, DeviceRecord } from '../types/netscope';

const baseDevice = (overrides: Partial<DeviceRecord>): DeviceRecord => ({
  id: 'd1',
  networkId: 'n1',
  hostname: null,
  hostnameSource: null,
  customName: null,
  ownerName: null,
  ip: '192.168.1.20',
  previousIp: null,
  mac: 'A4:83:E7:92:11:F4',
  isRandomMac: false,
  vendor: 'Apple Inc.',
  deviceType: 'laptop',
  customIcon: null,
  os: null,
  model: null,
  category: null,
  notes: null,
  connectionType: 'wifi',
  signalDbm: -50,
  status: 'online',
  trustStatus: 'trusted',
  isFavorite: false,
  isBlocked: false,
  isPaused: false,
  isCurrentDevice: false,
  isGateway: false,
  downloadLimitMbps: null,
  uploadLimitMbps: null,
  qosPriority: null,
  firstSeen: '2026-12-01T10:00:00.000Z',
  lastSeen: '2026-12-18T12:00:00.000Z',
  observedDurationSeconds: 7200,
  pingMs: 12,
  downMbps: 5,
  upMbps: 1,
  totalDownloadMb: 1200,
  totalUploadMb: 300,
  discoveryMethods: ['arp'],
  isDemo: false,
  ...overrides,
});

test('getDeviceDisplayName prioritizes custom name then hostname then model then IP', () => {
  assert.equal(getDeviceDisplayName(baseDevice({ customName: 'My Mac', hostname: 'mac.local' })), 'My Mac');
  assert.equal(getDeviceDisplayName(baseDevice({ hostname: 'mac.local', model: 'MBP' })), 'mac.local');
  assert.equal(getDeviceDisplayName(baseDevice({ model: 'MBP' })), 'MBP');
  assert.equal(getDeviceDisplayName(baseDevice({ vendor: 'Randomized MAC', ip: '192.168.1.99' })), '192.168.1.99');
});

test('calculateThroughputMbps converts bytes and milliseconds accurately', () => {
  // 12,500,000 bytes in 1000ms = 100 Mbps
  assert.equal(calculateThroughputMbps(12_500_000, 1000), 100);
  assert.equal(calculateThroughputMbps(0, 1000), 0);
  assert.equal(calculateThroughputMbps(1000, 0), 0);
});

test('calculateJitterMs computes mean consecutive RTT delta', () => {
  assert.equal(calculateJitterMs([10, 14, 12, 16]), 3.33);
  assert.equal(calculateJitterMs([12]), 0);
});

test('isRandomMacClient detects locally administered bit', () => {
  assert.equal(isRandomMacClient('3E:91:BC:44:7A:02'), true);
  assert.equal(isRandomMacClient('7A:44:9E:01:C6:88'), true);
  assert.equal(isRandomMacClient('A4:83:E7:92:11:F4'), false);
  assert.equal(isRandomMacClient('00:11:32:9C:55:E1'), false);
});

test('formatUsageMb and formatDuration localize cleanly', () => {
  assert.equal(formatUsageMb(2048, 'en'), '2.00 GB');
  assert.equal(formatUsageMb(125.4, 'ar'), '125 MB');
  assert.equal(formatUsageMb(null, 'ar'), 'غير متاح');
  assert.equal(formatDuration(90000, 'en'), '1d 1h');
  assert.equal(formatDuration(7260, 'ar'), '2 س 1 د');
});

test('filterAndSortDevices filters by status, search, and sorts by usage', () => {
  const list = [
    baseDevice({ id: '1', customName: 'Alpha', status: 'online', totalDownloadMb: 500, totalUploadMb: 100 }),
    baseDevice({ id: '2', customName: 'Beta', status: 'offline', trustStatus: 'unknown', totalDownloadMb: 2000, totalUploadMb: 500 }),
    baseDevice({ id: '3', customName: 'Gamma', status: 'online', ownerName: 'Hasan', totalDownloadMb: 1500, totalUploadMb: 200 }),
  ];

  const onlineOnly = filterAndSortDevices(list, {
    search: '',
    statusFilter: 'online',
    typeFilter: 'all',
    ownerFilter: 'all',
    sortBy: 'usage',
    sortDir: 'desc',
  });
  assert.deepEqual(onlineOnly.map((d) => d.id), ['3', '1']);

  const searchHasan = filterAndSortDevices(list, {
    search: 'hasan',
    statusFilter: 'all',
    typeFilter: 'all',
    ownerFilter: 'all',
    sortBy: 'name',
    sortDir: 'asc',
  });
  assert.deepEqual(searchHasan.map((d) => d.id), ['3']);
});

test('csvEscapeCell neutralizes formula injection and quotes commas', () => {
  assert.equal(csvEscapeCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvEscapeCell('hello, "world"'), '"hello, ""world"""');

  const logs: ActivityLogRecord[] = [
    {
      id: 'l1',
      networkId: 'n1',
      deviceId: 'd1',
      deviceName: 'Mac',
      ownerName: 'Hasan',
      eventType: 'device_connected',
      messageAr: 'اتصال جهاز',
      messageEn: 'Device connected',
      details: 'Wi-Fi, 5GHz',
      timestamp: '2026-12-18T12:00:00.000Z',
      isDemo: false,
    },
  ];
  const csv = buildActivityCsv(logs, 'en');
  assert.ok(csv.includes('Timestamp,Event Type,Device,Owner,Message,Details,Demo'));
  assert.ok(csv.includes('"Wi-Fi, 5GHz"'));
});
