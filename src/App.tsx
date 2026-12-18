import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Gauge,
  Globe,
  Laptop,
  LayoutDashboard,
  Moon,
  Router,
  Settings,
  Sun,
} from 'lucide-react';
import type {
  ActivityLogRecord,
  AppSettings,
  AuthStatus,
  DashboardSummary,
  DeviceRecord,
  EngineStatus,
  Language,
  NavTab,
  NetworkRecord,
  NotificationSettings,
  RouterAdapterMeta,
  RouterConfigRecord,
  SpeedTestRecord,
  ThemeMode,
  TrafficSampleRecord,
  WsMessage,
} from './types/netscope';
import { ApiError, api } from './services/api';
import { t } from './i18n/translations';
import { DashboardView } from './components/DashboardView';
import { DevicesView } from './components/DevicesView';
import { DeviceDetailDrawer } from './components/DeviceDetailDrawer';
import { ActivityView } from './components/ActivityView';
import { SpeedTestView } from './components/SpeedTestView';
import { TrafficView } from './components/TrafficView';
import { RoutersView } from './components/RoutersView';
import { SettingsView } from './components/SettingsView';
import { OfflineBanner } from './components/OfflineBanner';
import { AdminAuthModal } from './components/AdminAuthModal';
import {
  STATIC_ROUTER_ADAPTERS,
  buildBrowserOnlyDemoDataset,
  buildBrowserOnlyEngineStatus,
  buildBrowserOnlyNetwork,
  buildBrowserOnlySummary,
} from './data/staticAdapters';

const DEFAULT_SETTINGS: AppSettings = {
  language: 'ar',
  theme: 'dark',
  demoMode: false,
  engineUrl: '',
  activeNetworkId: null,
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

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [settings, setSettings] = useState<AppSettings>(() => {
    const savedLang = typeof window !== 'undefined' ? (localStorage.getItem('netscope_lang') as Language | null) : null;
    const savedTheme = typeof window !== 'undefined' ? (localStorage.getItem('netscope_theme') as ThemeMode | null) : null;
    return {
      ...DEFAULT_SETTINGS,
      language: savedLang === 'en' ? 'en' : 'ar',
      theme: savedTheme === 'light' || savedTheme === 'system' ? savedTheme : 'dark',
    };
  });

  const [networks, setNetworks] = useState<NetworkRecord[]>([]);
  const [activeNetworkId, setActiveNetworkId] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<DeviceRecord | null>(null);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [speedTests, setSpeedTests] = useState<SpeedTestRecord[]>([]);
  const [traffic, setTraffic] = useState<{
    available: boolean;
    isDemo: boolean;
    sourceLabel: string;
    samples: TrafficSampleRecord[];
    topDevices: DeviceRecord[];
  }>({ available: false, isDemo: false, sourceLabel: '', samples: [], topDevices: [] });
  const [adapters, setAdapters] = useState<RouterAdapterMeta[]>([]);
  const [routerConfig, setRouterConfig] = useState<RouterConfigRecord | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({ claimed: false, authenticated: false });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [engineAvailable, setEngineAvailable] = useState<boolean | null>(null);

  const activeNetworkRef = useRef<string | null>(null);
  activeNetworkRef.current = activeNetworkId;

  const lang = settings.language;

  // Apply RTL/LTR & lang attribute cleanly
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('netscope_lang', lang);
    } catch {
      // ignore storage quota errors
    }
  }, [lang]);

  // Apply Dark/Light theme class cleanly
  useEffect(() => {
    const applyTheme = () => {
      const isDark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', isDark);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0c1017' : '#f6f8fa');
    };
    applyTheme();
    try {
      localStorage.setItem('netscope_theme', settings.theme);
    } catch {
      // ignore storage quota errors
    }
    if (settings.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [settings.theme]);

  const loadNetworkData = useCallback(async (networkId: string) => {
    try {
      const [sum, devs, act, spd, trf, rtr] = await Promise.all([
        api.getDashboard(networkId),
        api.listDevices(networkId),
        api.listActivity(networkId),
        api.listSpeedTests(networkId),
        api.getTraffic(networkId),
        api.getRouterConfig(networkId),
      ]);
      setSummary(sum);
      setEngineStatus(sum.engineStatus);
      setDevices(devs);
      setLogs(act);
      setSpeedTests(spd);
      setTraffic(trf);
      setRouterConfig(rtr);
      setLoadError(null);
      setSelectedDevice((prev) => (prev ? devs.find((d) => d.id === prev.id) ?? null : null));
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);

  const enterBrowserOnlyMode = useCallback((enableDemo = false) => {
    const status = buildBrowserOnlyEngineStatus();
    setEngineAvailable(false);
    setEngineStatus(status);
    setAdapters(STATIC_ROUTER_ADAPTERS);
    setRouterConfig(null);
    setLoadError(null);

    if (enableDemo) {
      const demo = buildBrowserOnlyDemoDataset();
      setSettings((s) => ({ ...s, demoMode: true, activeNetworkId: demo.network.id }));
      setNetworks([demo.network]);
      setActiveNetworkId(demo.network.id);
      setDevices(demo.devices);
      setLogs(demo.logs);
      setSpeedTests(demo.speeds);
      setTraffic({
        available: true,
        isDemo: true,
        sourceLabel: 'Demo Preview Dataset',
        samples: demo.traffic,
        topDevices: demo.devices.filter((d) => (d.totalDownloadMb ?? 0) > 0),
      });
      setSummary(buildBrowserOnlySummary(demo.network, demo.devices, demo.logs, demo.speeds, demo.traffic, status));
      return;
    }

    const net = buildBrowserOnlyNetwork();
    setSettings((s) => ({ ...s, demoMode: false, activeNetworkId: net.id }));
    setNetworks([net]);
    setActiveNetworkId(net.id);
    setDevices([]);
    setLogs([]);
    setSpeedTests([]);
    setTraffic({
      available: false,
      isDemo: false,
      sourceLabel: 'Unavailable — static browser hosting without local engine',
      samples: [],
      topDevices: [],
    });
    setSummary(buildBrowserOnlySummary(net, [], [], [], [], status));
  }, []);

  const bootstrap = useCallback(async () => {
    const healthy = await api.checkEngineHealth();
    if (!healthy) {
      enterBrowserOnlyMode(false);
      return;
    }
    setEngineAvailable(true);
    try {
      const [srvSettings, netList, adapterList, status, auth] = await Promise.all([
        api.getSettings(),
        api.listNetworks(),
        api.listRouterAdapters(),
        api.getEngineStatus(),
        api.getAuthStatus().catch(() => ({ claimed: false, authenticated: false })),
      ]);
      setSettings(srvSettings);
      setNetworks(netList);
      setAdapters(adapterList);
      setEngineStatus(status);
      setAuthStatus(auth);

      const chosen =
        netList.find((n) => n.id === srvSettings.activeNetworkId) ||
        netList.find((n) => n.isActive) ||
        netList[0] ||
        null;
      if (chosen) {
        setActiveNetworkId(chosen.id);
        await loadNetworkData(chosen.id);
      }
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, [enterBrowserOnlyMode, loadNetworkData]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Real-time WebSocket connection to Local Network Engine (skipped on static hosting)
  useEffect(() => {
    if (engineAvailable !== true) {
      setWsConnected(false);
      return;
    }
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(url);
        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => {
          setWsConnected(false);
          if (!disposed) {
            retryTimer = window.setTimeout(connect, 4000);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as WsMessage;
            const currentId = activeNetworkRef.current;
            if (!currentId) return;
            if (
              msg.type === 'device_updated' ||
              msg.type === 'activity_added' ||
              msg.type === 'scan_completed' ||
              msg.type === 'speedtest_saved' ||
              msg.type === 'router_updated'
            ) {
              void loadNetworkData(currentId);
            }
          } catch {
            // ignore malformed ws message
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [engineAvailable, loadNetworkData]);

  const handleToggleDemo = async (enabled: boolean) => {
    setScanMessage(null);
    if (engineAvailable === false) {
      enterBrowserOnlyMode(enabled);
      return;
    }
    const res = await api.toggleDemo(enabled);
    setSettings(res.settings);
    setNetworks(res.networks);
    if (res.activeNetwork) {
      setActiveNetworkId(res.activeNetwork.id);
      await loadNetworkData(res.activeNetwork.id);
    }
  };

  const handleScan = async () => {
    if (!activeNetworkId) return;
    if (engineAvailable === false) {
      setScanMessage(
        settings.demoMode
          ? t(lang, 'يعمل في وضع المعاينة التجريبي على استضافة ثابتة. لا يتم فحص شبكة حقيقية.', 'Running in browser Demo preview on static hosting. No LAN scan executed.')
          : t(lang, 'لا يمكن فحص شبكتك من استضافة ثابتة مثل Vercel. شغّل المحرك محلياً عبر Termux وافتح http://localhost:3000.', 'Cannot scan your home LAN from static hosting (Vercel). Run the engine via Termux and open http://localhost:3000.')
      );
      return;
    }
    setScanning(true);
    setScanMessage(null);
    try {
      const res = await api.scanNetwork(activeNetworkId);
      setScanMessage(lang === 'ar' ? res.noteAr : res.noteEn);
      await loadNetworkData(activeNetworkId);
    } catch (err) {
      setScanMessage((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const handleSaveDevice = async (id: string, patch: Partial<DeviceRecord>) => {
    if (engineAvailable === false) {
      setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
      setSelectedDevice((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
      return;
    }
    try {
      const updated = await api.updateDevice(id, patch);
      setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setSelectedDevice(updated);
      if (activeNetworkId) {
        const [sum, act] = await Promise.all([
          api.getDashboard(activeNetworkId),
          api.listActivity(activeNetworkId),
        ]);
        setSummary(sum);
        setLogs(act);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setShowAuthModal(true);
      }
      throw err;
    }
  };

  const handleChangeLanguage = (nextLang: Language) => {
    setSettings((s) => ({ ...s, language: nextLang }));
    if (engineAvailable === true) {
      void api.updateSettings({ language: nextLang }).catch(() => {});
    }
  };

  const handleChangeTheme = (nextTheme: ThemeMode) => {
    setSettings((s) => ({ ...s, theme: nextTheme }));
    if (engineAvailable === true) {
      void api.updateSettings({ theme: nextTheme }).catch(() => {});
    }
  };

  const handleUpdateNotifications = (patch: Partial<NotificationSettings>) => {
    const merged = { ...settings.notifications, ...patch };
    setSettings((s) => ({ ...s, notifications: merged }));
    if (engineAvailable === true) {
      void api.updateSettings({ notifications: merged }).catch(() => {});
    }
  };

  const handleActivateNetwork = async (id: string) => {
    if (engineAvailable === false) {
      setActiveNetworkId(id);
      return;
    }
    await api.activateNetwork(id);
    setActiveNetworkId(id);
    setScanMessage(null);
    await loadNetworkData(id);
  };

  const handleCreateNetwork = async (input: { name: string; ssid?: string; subnet?: string; gatewayIp?: string }) => {
    if (engineAvailable === false) {
      setLoadError(t(lang, 'حفظ الشبكات يتطلب تشغيل محرك NetScope المحلي (SQLite).', 'Saving networks requires the local NetScope engine (SQLite).'));
      return;
    }
    const created = await api.createNetwork(input);
    const list = await api.listNetworks();
    setNetworks(list);
    await handleActivateNetwork(created.id);
  };

  const handleDeleteNetwork = async (id: string) => {
    if (engineAvailable === false) return;
    try {
      const res = await api.deleteNetwork(id);
      const list = await api.listNetworks();
      setNetworks(list);
      if (res.activeNetworkId) {
        setActiveNetworkId(res.activeNetworkId);
        await loadNetworkData(res.activeNetworkId);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setShowAuthModal(true);
      else setLoadError((err as Error).message);
    }
  };

  const handleClearLogs = async () => {
    if (!activeNetworkId) return;
    if (engineAvailable === false) {
      setLogs([]);
      return;
    }
    try {
      await api.clearActivity(activeNetworkId);
      await loadNetworkData(activeNetworkId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setShowAuthModal(true);
      else setLoadError((err as Error).message);
    }
  };

  const handlePurgeAll = async () => {
    if (engineAvailable === false) {
      enterBrowserOnlyMode(false);
      return;
    }
    try {
      await api.purgeAllData();
      await bootstrap();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setShowAuthModal(true);
      else setLoadError((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await api.logoutAdmin();
    const auth = await api.getAuthStatus().catch(() => ({ claimed: authStatus.claimed, authenticated: false }));
    setAuthStatus(auth);
  };

  const navItems: Array<{ id: NavTab; ar: string; en: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', ar: 'الرئيسية', en: 'Dashboard', icon: LayoutDashboard },
    { id: 'devices', ar: 'الأجهزة', en: 'Devices', icon: Laptop },
    { id: 'activity', ar: 'السجلات', en: 'Activity', icon: Clock },
    { id: 'speedtest', ar: 'السرعة', en: 'Speed Test', icon: Gauge },
    { id: 'traffic', ar: 'الاستهلاك', en: 'Traffic', icon: BarChart3 },
    { id: 'routers', ar: 'الراوتر', en: 'Routers', icon: Router },
    { id: 'settings', ar: 'الإعدادات', en: 'Settings', icon: Settings },
  ];

  // 5 primary thumb-zone tabs on mobile
  const mobileTabs: Array<{ id: NavTab; ar: string; en: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', ar: 'الرئيسية', en: 'Home', icon: LayoutDashboard },
    { id: 'devices', ar: 'الأجهزة', en: 'Devices', icon: Laptop },
    { id: 'activity', ar: 'السجلات', en: 'Activity', icon: Clock },
    { id: 'speedtest', ar: 'السرعة', en: 'Speed', icon: Gauge },
    { id: 'settings', ar: 'المزيد', en: 'More', icon: Settings },
  ];

  const isDarkNow =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="min-h-screen bg-[#f6f8fa] text-slate-900 transition-colors dark:bg-[#0c1017] dark:text-[#eef2f6]">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 flex-col border-e border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-[#101620]">
        <div className="flex h-16 items-center gap-2.5 px-5">
          <img src="/icon.svg" alt="NetScope" className="h-8 w-8 rounded-lg" />
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">NetScope</span>
        </div>

        {/* Network Switcher */}
        <div className="px-4 pb-3">
          <label className="sr-only" htmlFor="desktop-network-select">
            {t(lang, 'اختر الشبكة', 'Select network')}
          </label>
          <select
            id="desktop-network-select"
            value={activeNetworkId || ''}
            onChange={(e) => void handleActivateNetwork(e.target.value)}
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
          >
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-2" aria-label={t(lang, 'التنقل الرئيسي', 'Main navigation')}>
          {navItems.map(({ id, ar, en, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{t(lang, ar, en)}</span>
                {id === 'devices' && summary && summary.unknownCount > 0 && (
                  <span className="ms-auto font-mono text-xs font-semibold text-amber-600 dark:text-amber-400">
                    {summary.unknownCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Utility Controls */}
        <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Activity className={`h-3.5 w-3.5 ${wsConnected ? 'text-emerald-500' : 'text-slate-400'}`} />
              {engineAvailable === false
                ? t(lang, 'واجهة متصفح ثابتة', 'Static browser mode')
                : wsConnected
                  ? t(lang, 'بث لحظي نشط', 'Live link')
                  : t(lang, 'إعادة الاتصال...', 'Reconnecting...')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleChangeLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === 'ar' ? 'EN' : 'العربية'}
            </button>
            <button
              type="button"
              onClick={() => handleChangeTheme(isDarkNow ? 'light' : 'dark')}
              aria-label={t(lang, 'تبديل الوضع الداكن والفاتح', 'Toggle color theme')}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDarkNow ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {isDarkNow ? t(lang, 'فاتح', 'Light') : t(lang, 'داكن', 'Dark')}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Top Bar (52px) */}
      <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#101620]/90">
        <div className="flex min-w-0 items-center gap-2">
          <img src="/icon.svg" alt="NetScope" className="h-7 w-7 shrink-0 rounded-lg" />
          <span className="text-base font-bold tracking-tight whitespace-nowrap shrink-0">NetScope</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleChangeLanguage(lang === 'ar' ? 'en' : 'ar')}
            aria-label={t(lang, 'تبديل اللغة', 'Switch language')}
            className="flex h-9 min-w-[40px] items-center justify-center rounded-lg px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {lang === 'ar' ? 'EN' : 'ع'}
          </button>
          <button
            type="button"
            onClick={() => handleChangeTheme(isDarkNow ? 'light' : 'dark')}
            aria-label={t(lang, 'تبديل المظهر', 'Switch theme')}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isDarkNow ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="min-h-screen pb-24 lg:pb-10 lg:ps-64">
        <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
          {loadError && (
            <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
              {loadError}
            </div>
          )}

          {/* Secondary Mobile Sub-Navigation when browsing Traffic / Routers / Settings */}
          {(activeTab === 'traffic' || activeTab === 'routers' || activeTab === 'settings') && (
            <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
              {(['traffic', 'routers', 'settings'] as NavTab[]).map((tabId) => {
                const meta = navItems.find((i) => i.id === tabId)!;
                const active = activeTab === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setActiveTab(tabId)}
                    className={`min-h-[36px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition whitespace-nowrap ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 dark:bg-[#141a23] dark:border-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {t(lang, meta.ar, meta.en)}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              lang={lang}
              summary={summary}
              demoMode={settings.demoMode}
              scanning={scanning}
              scanMessage={scanMessage}
              onScan={() => void handleScan()}
              onToggleDemo={(enabled) => void handleToggleDemo(enabled)}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'devices' && (
            <DevicesView
              lang={lang}
              devices={devices}
              demoMode={settings.demoMode}
              scanning={scanning}
              onScan={() => void handleScan()}
              onToggleDemo={(enabled) => void handleToggleDemo(enabled)}
              onSelectDevice={setSelectedDevice}
            />
          )}

          {activeTab === 'activity' && activeNetworkId && (
            <ActivityView
              lang={lang}
              networkId={activeNetworkId}
              logs={logs}
              devices={devices}
              onClearLogs={handleClearLogs}
            />
          )}

          {activeTab === 'speedtest' && activeNetworkId && (
            <SpeedTestView
              lang={lang}
              networkId={activeNetworkId}
              history={speedTests}
              engineAvailable={engineAvailable !== false}
              onSaved={(rec) => {
                setSpeedTests((prev) => [rec, ...prev]);
                if (activeNetworkId && engineAvailable !== false) void api.getDashboard(activeNetworkId).then(setSummary);
              }}
            />
          )}

          {activeTab === 'traffic' && (
            <TrafficView
              lang={lang}
              available={traffic.available}
              isDemo={traffic.isDemo}
              sourceLabel={traffic.sourceLabel}
              samples={traffic.samples}
              topDevices={traffic.topDevices}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'routers' && activeNetworkId && (
            <RoutersView
              lang={lang}
              networkId={activeNetworkId}
              detectedGateway={engineStatus?.detectedGateway ?? summary?.network?.gatewayIp ?? null}
              adapters={adapters}
              config={routerConfig}
              authStatus={authStatus}
              engineAvailable={engineAvailable !== false}
              onRequireAuth={() => setShowAuthModal(true)}
              onLogout={() => void handleLogout()}
              onConfigUpdated={(next) => {
                setRouterConfig(next);
                if (activeNetworkId && engineAvailable !== false) void loadNetworkData(activeNetworkId);
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              lang={lang}
              theme={settings.theme}
              settings={settings}
              engineStatus={engineStatus}
              networks={networks}
              activeNetworkId={activeNetworkId}
              onChangeLanguage={handleChangeLanguage}
              onChangeTheme={handleChangeTheme}
              onUpdateNotifications={handleUpdateNotifications}
              onCreateNetwork={handleCreateNetwork}
              onActivateNetwork={handleActivateNetwork}
              onDeleteNetwork={handleDeleteNetwork}
              onPurgeAll={handlePurgeAll}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (~60px) — keeps total sticky height <= 15% */}
      <nav
        aria-label={t(lang, 'التنقل السفلي', 'Bottom navigation')}
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#101620]/95"
      >
        {mobileTabs.map(({ id, ar, en, icon: Icon }) => {
          const active =
            activeTab === id ||
            (id === 'settings' && (activeTab === 'traffic' || activeTab === 'routers'));
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition ${
                active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-[20px] w-[20px]" />
              <span className="truncate">{t(lang, ar, en)}</span>
            </button>
          );
        })}
      </nav>

      {/* Device Details Slide-Over */}
      <DeviceDetailDrawer
        lang={lang}
        device={selectedDevice}
        routerConfig={routerConfig}
        onClose={() => setSelectedDevice(null)}
        onSave={handleSaveDevice}
      />

      <AdminAuthModal
        open={showAuthModal}
        lang={lang}
        authStatus={authStatus}
        onSuccess={(next) => {
          setAuthStatus(next);
          setShowAuthModal(false);
        }}
        onClose={() => setShowAuthModal(false)}
      />

      <OfflineBanner lang={lang} />
    </div>
  );
}
