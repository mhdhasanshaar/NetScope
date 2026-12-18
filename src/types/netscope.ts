export type Language = 'ar' | 'en';
export type ThemeMode = 'dark' | 'light' | 'system';

export type NavTab =
  | 'dashboard'
  | 'devices'
  | 'activity'
  | 'speedtest'
  | 'traffic'
  | 'routers'
  | 'settings';

export type DeviceType =
  | 'router'
  | 'smartphone'
  | 'laptop'
  | 'desktop'
  | 'tablet'
  | 'tv'
  | 'console'
  | 'printer'
  | 'camera'
  | 'iot'
  | 'server'
  | 'unknown';

export type DeviceStatus = 'online' | 'offline';
export type TrustStatus = 'trusted' | 'unknown' | 'suspicious';
export type ConnectionType = 'wifi' | 'ethernet' | 'unknown';

export interface NetworkRecord {
  id: string;
  name: string;
  ssid: string | null;
  subnet: string | null;
  gatewayIp: string | null;
  localIp: string | null;
  publicIp: string | null;
  ispName: string | null;
  internetStatus: 'online' | 'offline' | 'degraded' | 'unknown';
  isActive: boolean;
  isDemo: boolean;
  autoDetectFingerprint: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceRecord {
  id: string;
  networkId: string;
  hostname: string | null;
  hostnameSource: string | null;
  customName: string | null;
  ownerName: string | null;
  ip: string;
  previousIp: string | null;
  mac: string | null;
  isRandomMac: boolean;
  vendor: string | null;
  deviceType: DeviceType;
  customIcon: DeviceType | null;
  os: string | null;
  model: string | null;
  category: string | null;
  notes: string | null;
  connectionType: ConnectionType;
  signalDbm: number | null;
  status: DeviceStatus;
  trustStatus: TrustStatus;
  isFavorite: boolean;
  isBlocked: boolean;
  isPaused: boolean;
  isCurrentDevice: boolean;
  isGateway: boolean;
  downloadLimitMbps: number | null;
  uploadLimitMbps: number | null;
  qosPriority: 'low' | 'normal' | 'high' | null;
  firstSeen: string;
  lastSeen: string;
  observedDurationSeconds: number;
  pingMs: number | null;
  downMbps: number | null;
  upMbps: number | null;
  totalDownloadMb: number | null;
  totalUploadMb: number | null;
  discoveryMethods: string[];
  isDemo: boolean;
}

export type ActivityEventType =
  | 'device_connected'
  | 'device_disconnected'
  | 'device_new'
  | 'device_returned'
  | 'ip_changed'
  | 'device_blocked'
  | 'device_unblocked'
  | 'speed_limit_changed'
  | 'internet_down'
  | 'internet_restored'
  | 'scan_completed';

export interface ActivityLogRecord {
  id: string;
  networkId: string;
  deviceId: string | null;
  deviceName: string | null;
  ownerName: string | null;
  eventType: ActivityEventType;
  messageAr: string;
  messageEn: string;
  details: string | null;
  timestamp: string;
  isDemo: boolean;
}

export interface SpeedTestRecord {
  id: string;
  networkId: string;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
  jitterMs: number;
  packetLossPct: number | null;
  source: 'browser_to_server' | 'local_engine' | 'demo';
  serverLabel: string;
  timestamp: string;
  isDemo: boolean;
}

export interface TrafficSampleRecord {
  id: string;
  networkId: string;
  deviceId: string | null;
  timestamp: string;
  downMbps: number;
  upMbps: number;
  totalDownloadMb: number;
  totalUploadMb: number;
  isDemo: boolean;
}

export type RouterVendorId =
  | 'dlink'
  | 'mikrotik'
  | 'openwrt'
  | 'tplink'
  | 'huawei'
  | 'asus'
  | 'unifi'
  | 'starlink'
  | 'generic';

export type CapabilityState = 'supported' | 'unsupported' | 'requires_setup' | 'partial';

export interface RouterCapabilities {
  readDevices: CapabilityState;
  readHostnames: CapabilityState;
  trafficMonitoring: CapabilityState;
  blockDevice: CapabilityState;
  pauseInternet: CapabilityState;
  bandwidthLimit: CapabilityState;
  qosPriority: CapabilityState;
  scheduling: CapabilityState;
  blockedList: CapabilityState;
  rebootRouter: CapabilityState;
}

export interface RouterAdapterMeta {
  id: RouterVendorId;
  name: string;
  protocol: string;
  descriptionAr: string;
  descriptionEn: string;
  defaultPort: number;
  authMethods: ('password' | 'token' | 'key')[];
  defaultCapabilities: RouterCapabilities;
  notesAr: string;
  notesEn: string;
}

export interface RouterConfigRecord {
  id: string;
  networkId: string;
  vendor: RouterVendorId;
  model: string | null;
  firmwareVersion: string | null;
  protocol: 'hnap' | 'http_legacy' | 'none' | null;
  host: string;
  port: number;
  username: string | null;
  hasPassword: boolean;
  hasApiToken: boolean;
  connectionStatus: 'connected' | 'disconnected' | 'error' | 'unconfigured';
  lastCheckedAt: string | null;
  lastError: string | null;
  capabilities: RouterCapabilities;
  updatedAt: string;
}

export interface AuthStatus {
  claimed: boolean;
  authenticated: boolean;
}

export interface DiscoveredRouterCandidate {
  host: string;
  port: number;
  reachable: boolean;
  isDlink: boolean;
  protocol: 'hnap' | 'http_legacy' | 'none';
  model: string | null;
  firmwareVersion: string | null;
  vendorName: string | null;
  capabilities: RouterCapabilities;
  error: string | null;
}

export interface DiscoveryMethodStatus {
  id: 'arp' | 'mdns' | 'ssdp' | 'netbios' | 'dns' | 'dhcp' | 'nmap' | 'router_api';
  label: string;
  available: boolean;
  reasonAr: string;
  reasonEn: string;
}

export interface EngineStatus {
  mode: 'local_engine' | 'server_bridge' | 'browser_only';
  connected: boolean;
  wsConnected: boolean;
  version: string;
  hostOs: string;
  hostname: string;
  uptimeSeconds: number;
  detectedInterfaces: Array<{
    name: string;
    ip: string;
    mac: string;
    netmask: string;
    cidr: string | null;
  }>;
  detectedGateway: string | null;
  publicIp: string | null;
  discoveryMethods: DiscoveryMethodStatus[];
  databasePath: string;
  trafficSourceAvailable: boolean;
  canRunRawScan: boolean;
  requiresElevationNoteAr: string;
  requiresElevationNoteEn: string;
}

export interface NotificationSettings {
  newUnknownDevice: boolean;
  specificDeviceEvents: boolean;
  internetOutage: boolean;
  dataLimitExceeded: boolean;
  routerUnreachable: boolean;
  engineStopped: boolean;
  dataLimitGb: number;
  watchedDeviceIds: string[];
}

export interface AppSettings {
  language: Language;
  theme: ThemeMode;
  demoMode: boolean;
  engineUrl: string;
  activeNetworkId: string | null;
  notifications: NotificationSettings;
}

export interface DashboardSummary {
  network: NetworkRecord | null;
  totalDevices: number;
  onlineCount: number;
  offlineCount: number;
  unknownCount: number;
  blockedCount: number;
  favoriteCount: number;
  liveDownMbps: number | null;
  liveUpMbps: number | null;
  totalUsageTodayMb: number | null;
  trafficAvailable: boolean;
  lastActivity: ActivityLogRecord[];
  latestSpeedTest: SpeedTestRecord | null;
  routerConfigured: boolean;
  routerStatus: RouterConfigRecord['connectionStatus'];
  engineStatus: EngineStatus;
}

export interface WsMessage {
  type:
    | 'engine_status'
    | 'scan_started'
    | 'scan_progress'
    | 'scan_completed'
    | 'device_updated'
    | 'activity_added'
    | 'speedtest_saved'
    | 'network_changed'
    | 'router_updated';
  payload: unknown;
  timestamp: string;
}
