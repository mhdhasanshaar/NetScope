import type {
  ActivityLogRecord,
  AppSettings,
  AuthStatus,
  DashboardSummary,
  DeviceRecord,
  DiscoveredRouterCandidate,
  EngineStatus,
  NetworkRecord,
  RouterAdapterMeta,
  RouterConfigRecord,
  RouterVendorId,
  SpeedTestRecord,
  TrafficSampleRecord,
} from '../types/netscope';

// Admin session token & CSRF token live strictly in JS memory (never localStorage/sessionStorage).
let memoryAdminToken: string | null = null;
let memoryCsrfToken: string | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function setAdminSessionTokens(token: string | null, csrfToken: string | null): void {
  memoryAdminToken = token;
  memoryCsrfToken = csrfToken;
}

export function hasAdminSessionToken(): boolean {
  return Boolean(memoryAdminToken);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-NetScope-Client': '1',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (memoryAdminToken) {
    headers.Authorization = `Bearer ${memoryAdminToken}`;
  }
  if (memoryCsrfToken && init?.method && !['GET', 'HEAD'].includes(init.method.toUpperCase())) {
    headers['X-CSRF-Token'] = memoryCsrfToken;
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(
      errBody.messageAr || errBody.error || `HTTP ${res.status}`,
      res.status,
      errBody.code
    );
  }
  return res.json() as Promise<T>;
}

export const api = {
  checkEngineHealth: async (): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return false;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return false;
      const body = (await res.json().catch(() => null)) as { ok?: boolean; service?: string } | null;
      return Boolean(body?.ok && body?.service === 'netscope-local-engine');
    } catch {
      return false;
    }
  },

  // Admin Auth
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  claimAdminPasscode: async (passcode: string) => {
    const res = await request<{ claimed: boolean; authenticated: boolean; token: string; csrfToken: string }>(
      '/api/auth/claim',
      { method: 'POST', body: JSON.stringify({ passcode }) }
    );
    setAdminSessionTokens(res.token, res.csrfToken);
    return { claimed: res.claimed, authenticated: res.authenticated };
  },
  loginAdmin: async (passcode: string) => {
    const res = await request<{ claimed: boolean; authenticated: boolean; token: string; csrfToken: string }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ passcode }) }
    );
    setAdminSessionTokens(res.token, res.csrfToken);
    return { claimed: res.claimed, authenticated: res.authenticated };
  },
  logoutAdmin: async () => {
    try {
      await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setAdminSessionTokens(null, null);
    }
  },

  getSettings: () => request<AppSettings>('/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  toggleDemo: (enabled: boolean) =>
    request<{ settings: AppSettings; activeNetwork: NetworkRecord | null; networks: NetworkRecord[] }>(
      '/api/demo/toggle',
      { method: 'POST', body: JSON.stringify({ enabled }) }
    ),

  getEngineStatus: () => request<EngineStatus>('/api/engine/status'),

  listNetworks: () => request<NetworkRecord[]>('/api/networks'),
  createNetwork: (input: { name: string; ssid?: string; subnet?: string; gatewayIp?: string; ispName?: string }) =>
    request<NetworkRecord>('/api/networks', { method: 'POST', body: JSON.stringify(input) }),
  updateNetwork: (id: string, patch: Partial<NetworkRecord>) =>
    request<NetworkRecord>(`/api/networks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  activateNetwork: (id: string) =>
    request<NetworkRecord>(`/api/networks/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
  deleteNetwork: (id: string) =>
    request<{ deleted: boolean; activeNetworkId: string | null }>(`/api/networks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getDashboard: (networkId: string) =>
    request<DashboardSummary>(`/api/networks/${encodeURIComponent(networkId)}/dashboard`),

  listDevices: (networkId: string) =>
    request<DeviceRecord[]>(`/api/networks/${encodeURIComponent(networkId)}/devices`),
  updateDevice: (id: string, patch: Partial<DeviceRecord>) =>
    request<DeviceRecord>(`/api/devices/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  scanNetwork: (networkId: string) =>
    request<{
      ok: boolean;
      isDemo: boolean;
      discoveredCount: number;
      methodsUsed: string[];
      noteAr: string;
      noteEn: string;
      devices: DeviceRecord[];
    }>(`/api/networks/${encodeURIComponent(networkId)}/scan`, { method: 'POST' }),

  listActivity: (networkId: string, limit = 250) =>
    request<ActivityLogRecord[]>(`/api/networks/${encodeURIComponent(networkId)}/activity?limit=${limit}`),
  clearActivity: (networkId: string) =>
    request<{ cleared: number }>(`/api/networks/${encodeURIComponent(networkId)}/activity`, { method: 'DELETE' }),

  getTraffic: (networkId: string) =>
    request<{
      available: boolean;
      isDemo: boolean;
      sourceLabel: string;
      samples: TrafficSampleRecord[];
      topDevices: DeviceRecord[];
    }>(`/api/networks/${encodeURIComponent(networkId)}/traffic`),

  listSpeedTests: (networkId: string) =>
    request<SpeedTestRecord[]>(`/api/networks/${encodeURIComponent(networkId)}/speedtests`),
  saveSpeedTest: (networkId: string, payload: Omit<SpeedTestRecord, 'id' | 'networkId' | 'timestamp' | 'isDemo'>) =>
    request<SpeedTestRecord>(`/api/networks/${encodeURIComponent(networkId)}/speedtests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listRouterAdapters: () => request<RouterAdapterMeta[]>('/api/router/adapters'),
  discoverRouters: () =>
    request<{
      gateway: string | null;
      isolated: boolean;
      candidates: DiscoveredRouterCandidate[];
      noteAr: string;
      noteEn: string;
    }>('/api/router/discover', { method: 'POST' }),
  getRouterConfig: (networkId: string) =>
    request<RouterConfigRecord | null>(`/api/networks/${encodeURIComponent(networkId)}/router`),
  saveRouterConfig: (
    networkId: string,
    payload: {
      vendor: RouterVendorId;
      model?: string;
      host: string;
      port: number;
      username?: string;
      password?: string;
      apiToken?: string;
      clearCredentials?: boolean;
    }
  ) =>
    request<RouterConfigRecord>(`/api/networks/${encodeURIComponent(networkId)}/router`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  clearRouterCredentials: (networkId: string) =>
    request<{ cleared: boolean; router: RouterConfigRecord | null }>(
      `/api/networks/${encodeURIComponent(networkId)}/router/credentials`,
      { method: 'DELETE' }
    ),
  testRouterConnection: (networkId: string) =>
    request<{ ok: boolean; router: RouterConfigRecord | null; messageAr: string; messageEn: string }>(
      `/api/networks/${encodeURIComponent(networkId)}/router/test`,
      { method: 'POST' }
    ),
  syncRouterDevices: (networkId: string) =>
    request<{ ok: boolean; syncedCount: number; devices: DeviceRecord[]; messageAr: string; messageEn: string }>(
      `/api/networks/${encodeURIComponent(networkId)}/router/sync`,
      { method: 'POST' }
    ),
  rebootRouter: (networkId: string) =>
    request<{ ok: boolean; messageAr: string; messageEn: string }>(
      `/api/networks/${encodeURIComponent(networkId)}/router/reboot`,
      { method: 'POST' }
    ),

  purgeAllData: () => request<{ ok: boolean; activeNetworkId: string | null }>('/api/privacy/purge', { method: 'POST' }),
};
