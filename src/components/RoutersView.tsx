import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Lock,
  MinusCircle,
  Power,
  Radar,
  RefreshCw,
  Router,
  Save,
  Shield,
  Trash2,
  Unlock,
  Wrench,
} from 'lucide-react';
import type {
  AuthStatus,
  CapabilityState,
  DiscoveredRouterCandidate,
  Language,
  RouterAdapterMeta,
  RouterConfigRecord,
  RouterVendorId,
} from '../types/netscope';
import { CAPABILITY_LABELS, t } from '../i18n/translations';
import { ApiError, api } from '../services/api';
import { ConfirmDialog } from './ConfirmDialog';

interface RoutersViewProps {
  lang: Language;
  networkId: string;
  detectedGateway: string | null;
  adapters: RouterAdapterMeta[];
  config: RouterConfigRecord | null;
  authStatus: AuthStatus;
  engineAvailable?: boolean;
  onRequireAuth: () => void;
  onLogout: () => void;
  onConfigUpdated: (next: RouterConfigRecord | null) => void;
}

function CapabilityIcon({ state }: { state: CapabilityState }) {
  if (state === 'supported') return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (state === 'partial') return <Wrench className="h-4 w-4 text-amber-500" />;
  if (state === 'requires_setup') return <Wrench className="h-4 w-4 text-sky-500" />;
  return <MinusCircle className="h-4 w-4 text-slate-400" />;
}

export function RoutersView({
  lang,
  networkId,
  detectedGateway,
  adapters,
  config,
  authStatus,
  engineAvailable = true,
  onRequireAuth,
  onLogout,
  onConfigUpdated,
}: RoutersViewProps) {
  const [vendor, setVendor] = useState<RouterVendorId>('dlink');
  const [model, setModel] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('80');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [apiToken, setApiToken] = useState('');

  const [discovering, setDiscovering] = useState(false);
  const [discoveryNote, setDiscoveryNote] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<DiscoveredRouterCandidate[]>([]);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [rebooting, setRebooting] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmClearCreds, setConfirmClearCreds] = useState(false);
  const [confirmReboot, setConfirmReboot] = useState(false);

  useEffect(() => {
    if (config) {
      setVendor(config.vendor);
      setModel(config.model || '');
      setHost(config.host);
      setPort(String(config.port));
      setUsername(config.username || 'admin');
    } else {
      setHost(detectedGateway || '192.168.0.1');
      setUsername('admin');
    }
    setPassword('');
    setApiToken('');
  }, [config, detectedGateway]);

  const activeAdapter = adapters.find((a) => a.id === vendor) || adapters[0];
  const showingLiveCaps = Boolean(config && config.vendor === vendor && config.protocol === 'hnap');
  const displayedCapabilities = showingLiveCaps && config ? config.capabilities : activeAdapter?.defaultCapabilities;

  const handleAuthError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      onRequireAuth();
    }
    setErrorMsg((err as Error).message);
  };

  const handleVendorSelect = (id: RouterVendorId) => {
    setVendor(id);
    const meta = adapters.find((a) => a.id === id);
    if (meta) {
      setPort(String(meta.defaultPort));
      if (id === 'starlink' && (!host || host === '192.168.1.1' || host === '192.168.0.1')) {
        setHost('192.168.100.1');
      } else if (id === 'dlink' && (!host || host === '192.168.100.1')) {
        setHost('192.168.0.1');
      }
    }
  };

  const handleDiscover = async () => {
    if (!engineAvailable) {
      setDiscoveryNote(
        t(
          lang,
          'الاكتشاف التلقائي يتطلب تشغيل محرك NetScope المحلي داخل شبكتك (مثل Termux على Android وفتح http://localhost:3000). الاستضافة الثابتة مثل Vercel لا يمكنها الوصول إلى راوتر منزلك.',
          'Auto-detect requires running the NetScope Local Engine on your LAN (e.g. Termux on Android at http://localhost:3000). Static hosts like Vercel cannot reach your home router.'
        )
      );
      return;
    }
    setDiscovering(true);
    setDiscoveryNote(null);
    setErrorMsg(null);
    try {
      const res = await api.discoverRouters();
      setCandidates(res.candidates);
      setDiscoveryNote(lang === 'ar' ? res.noteAr : res.noteEn);
      const firstHit = res.candidates.find((c) => c.reachable);
      if (firstHit) {
        setHost(firstHit.host);
        setPort(String(firstHit.port));
        if (firstHit.model) setModel(firstHit.model);
        if (firstHit.isDlink) setVendor('dlink');
      } else if (res.gateway) {
        setHost(res.gateway);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setDiscovering(false);
    }
  };

  const handleSave = async () => {
    if (!engineAvailable) {
      setErrorMsg(
        t(
          lang,
          'حفظ بيانات دخول الراوتر وتشفيرها يتطلب تشغيل المحرك المحلي (Termux / PC) ولا يتم حفظ كلمات المرور داخل استضافة ثابتة.',
          'Saving encrypted router credentials requires the Local Engine (Termux / PC); secrets are never stored in browser storage.'
        )
      );
      return;
    }
    if (!authStatus.authenticated) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const saved = await api.saveRouterConfig(networkId, {
        vendor,
        model: model.trim() || undefined,
        host: host.trim(),
        port: Number(port) || activeAdapter?.defaultPort || 80,
        username: username.trim() || undefined,
        password: password || undefined,
        apiToken: apiToken || undefined,
      });
      setPassword('');
      setApiToken('');
      onConfigUpdated(saved);
      setNotice(
        t(
          lang,
          'تم حفظ إعدادات الراوتر وتشفير بيانات الدخول (AES-256-GCM) داخل المحرك المحلي.',
          'Router configuration saved with credentials encrypted (AES-256-GCM) inside the local engine.'
        )
      );
    } catch (err) {
      handleAuthError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!authStatus.authenticated) {
      onRequireAuth();
      return;
    }
    setTesting(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await api.testRouterConnection(networkId);
      onConfigUpdated(res.router);
      setNotice(lang === 'ar' ? res.messageAr : res.messageEn);
    } catch (err) {
      handleAuthError(err);
    } finally {
      setTesting(false);
    }
  };

  const handleSync = async () => {
    if (!authStatus.authenticated) {
      onRequireAuth();
      return;
    }
    setSyncing(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await api.syncRouterDevices(networkId);
      setNotice(lang === 'ar' ? res.messageAr : res.messageEn);
      onConfigUpdated(config);
    } catch (err) {
      handleAuthError(err);
    } finally {
      setSyncing(false);
    }
  };

  const handleReboot = async () => {
    setConfirmReboot(false);
    if (!authStatus.authenticated) {
      onRequireAuth();
      return;
    }
    setRebooting(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await api.rebootRouter(networkId);
      setNotice(lang === 'ar' ? res.messageAr : res.messageEn);
    } catch (err) {
      handleAuthError(err);
    } finally {
      setRebooting(false);
    }
  };

  const handleClearCreds = async () => {
    setConfirmClearCreds(false);
    if (!authStatus.authenticated) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.clearRouterCredentials(networkId);
      onConfigUpdated(res.router);
      setNotice(t(lang, 'تم حذف كلمات المرور ومفاتيح API المحفوظة.', 'Saved router credentials have been erased.'));
    } catch (err) {
      handleAuthError(err);
    }
  };

  const capLabel = (state: CapabilityState) => {
    if (state === 'supported') return t(lang, 'مدعوم', 'Supported');
    if (state === 'partial') return t(lang, 'جزئي حسب الموديل', 'Model dependent');
    if (state === 'requires_setup') return t(lang, 'يتطلب إعداداً', 'Requires setup');
    return t(lang, 'غير مدعوم', 'Unsupported');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'معالج ربط الراوتر (D-Link والمحوّلات)', 'Router Setup Wizard (D-Link & Adapters)')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              'اكتشاف تلقائي للبوابة والموديل و Firmware مع اتصال HNAP فعلي وقراءة قائمة الأجهزة مباشرة من الراوتر.',
              'Auto-detect gateway, model, and firmware with real HNAP login and live client sync directly from your router.'
            )}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!engineAvailable ? (
            <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-100 px-3 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
              <Lock className="h-3.5 w-3.5" />
              {t(lang, 'يتطلب محركاً محلياً', 'Local Engine Required')}
            </span>
          ) : authStatus.authenticated ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
            >
              <Unlock className="h-3.5 w-3.5" />
              {t(lang, 'جلسة آمنة · قفل', 'Unlocked · Lock')}
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequireAuth}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Lock className="h-3.5 w-3.5" />
              {authStatus.claimed
                ? t(lang, 'فتح صلاحية المسؤول', 'Unlock Admin')
                : t(lang, 'تعيين رمز مرور المسؤول', 'Set Admin Passcode')}
            </button>
          )}
        </div>
      </div>

      {/* Step 1: Auto-Detect Gateway & Model */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, '1. اكتشاف الراوتر تلقائياً على الشبكة المحلية', '1. Auto-Detect Router on Local LAN')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t(
                lang,
                'يفحص العناوين الشائعة (192.168.0.1 / 192.168.1.1 / البوابة الافتراضية) لقراءة الموديل وإصدار Firmware عبر HNAP.',
                'Probes common LAN gateways (192.168.0.1 / 192.168.1.1 / default route) to read model & firmware via HNAP.'
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={discovering}
            onClick={() => void handleDiscover()}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Radar className={`h-4 w-4 ${discovering ? 'animate-spin' : ''}`} />
            {discovering ? t(lang, 'جارٍ البحث...', 'Probing...') : t(lang, 'اكتشاف تلقائي', 'Auto-Detect')}
          </button>
        </div>

        {discoveryNote && (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-[#0c1017] dark:text-slate-300">
            {discoveryNote}
          </p>
        )}

        {candidates.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
            {candidates.map((c) => (
              <li key={`${c.host}:${c.port}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    <span dir="ltr" className="inline-block">
                      {c.host}:{c.port}
                    </span>
                    {c.model && (
                      <span className="ms-2 font-sans font-normal text-sky-600 dark:text-sky-400">
                        {c.model}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {c.reachable
                      ? `${c.protocol === 'hnap' ? 'HNAP' : c.protocol === 'http_legacy' ? 'HTTP Legacy' : 'HTTP'}${c.firmwareVersion ? ` · Firmware ${c.firmwareVersion}` : ''}`
                      : c.error && c.error !== 'fetch failed'
                        ? c.error
                        : t(lang, 'غير قابل للوصول من هذه البيئة', 'Unreachable from this runtime')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHost(c.host);
                    setPort(String(c.port));
                    if (c.model) setModel(c.model);
                    if (c.isDlink) setVendor('dlink');
                  }}
                  className="min-h-[34px] rounded-lg border border-slate-300 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t(lang, 'استخدام هذا العنوان', 'Use Address')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Adapter Selector Grid (Symmetric 3x3) */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {adapters.map((adapter) => {
          const selected = adapter.id === vendor;
          return (
            <button
              key={adapter.id}
              type="button"
              onClick={() => handleVendorSelect(adapter.id)}
              className={`rounded-2xl border p-3.5 text-start transition ${
                selected
                  ? 'border-sky-500 bg-sky-500/10 text-slate-900 dark:text-slate-50'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-[#141a23] dark:text-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Router className={`h-4 w-4 ${selected ? 'text-sky-500' : 'text-slate-400'}`} />
                {selected && <Check className="h-4 w-4 text-sky-500" />}
              </div>
              <p className="mt-2 text-sm font-semibold">{adapter.name}</p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
                :{adapter.defaultPort}
              </p>
            </button>
          );
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Step 2 & 3: Credentials Form + Live Sync / Reboot */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t(lang, '2. بيانات الدخول والاتصال الفعلي', '2. Credentials & Live Link')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {activeAdapter ? (lang === 'ar' ? activeAdapter.descriptionAr : activeAdapter.descriptionEn) : ''}
              </p>
              {config && (config.firmwareVersion || config.protocol) && (
                <p className="mt-1 font-mono text-[11px] text-sky-600 dark:text-sky-400" dir="ltr">
                  {[
                    config.protocol === 'hnap' ? 'Protocol: HNAP' : config.protocol === 'http_legacy' ? 'Protocol: HTTP Legacy' : null,
                    config.firmwareVersion ? `Firmware: ${config.firmwareVersion}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
            <Lock className="h-4 w-4 shrink-0 text-emerald-500" />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-slate-600 sm:col-span-2 dark:text-slate-400">
              {t(lang, 'عنوان IP الخاص بالراوتر', 'Router IP / Local Host')}
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                dir="ltr"
                placeholder={vendor === 'dlink' ? '192.168.0.1' : vendor === 'starlink' ? '192.168.100.1' : '192.168.1.1'}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'المنفذ (Port)', 'Port')}
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                dir="ltr"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'الموديل (يُملأ تلقائياً إن أمكن)', 'Model (auto-filled when detected)')}
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                dir="ltr"
                placeholder={vendor === 'dlink' ? 'DIR-825 / DIR-853 / DSL-2750U' : 'RB5009 / AX55'}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'اسم المستخدم', 'Username')}
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                dir="ltr"
                placeholder="admin"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'كلمة المرور', 'Password')}
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder={config?.hasPassword ? t(lang, '•••••• (محفوظة مشفرة)', '•••••• (encrypted)') : '••••••••'}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'مفتاح API / Token (اختياري)', 'API Token (optional)')}
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                autoComplete="new-password"
                placeholder={config?.hasApiToken ? t(lang, '•••••• (محفوظ مشفر)', '•••••• (encrypted)') : '••••••••'}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
          </div>

          <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>
              {t(
                lang,
                'تُشفّر كلمات المرور بـ AES-256-GCM داخل SQLite ولا تُخزن أبداً في LocalStorage، وتتطلب كل عمليات التعديل والتحكم جلسة مسؤول محمية بـ CSRF.',
                'Passwords are AES-256-GCM encrypted in SQLite (never LocalStorage). All router mutations require a CSRF-protected admin session.'
              )}
            </span>
          </p>

          {errorMsg && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
              {errorMsg}
            </p>
          )}
          {notice && (
            <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs leading-relaxed text-sky-800 dark:text-sky-300">
              {notice}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? t(lang, 'جارٍ الحفظ...', 'Saving...') : t(lang, 'حفظ الإعدادات', 'Save Config')}
            </button>
            <button
              type="button"
              disabled={testing || !config}
              onClick={() => void handleTest()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${testing ? 'animate-spin' : ''}`} />
              {t(lang, 'اختبار الاتصال', 'Test Connection')}
            </button>
            {(config?.hasPassword || config?.hasApiToken) && (
              <button
                type="button"
                onClick={() => setConfirmClearCreds(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-500/30 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t(lang, 'حذف كلمة المرور', 'Erase Secrets')}
              </button>
            )}
          </div>

          {/* Step 3: Live Client Sync & Reboot */}
          {config && config.vendor === 'dlink' && (
            <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t(lang, '3. قراءة الأجهزة المتصلة والتحكم المباشر (D-Link HNAP)', '3. Live Client Sync & Control (D-Link HNAP)')}
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleSync()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-400"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? t(lang, 'جارٍ المزامنة...', 'Syncing...') : t(lang, 'مزامنة الأجهزة الآن', 'Sync Connected Devices')}
                </button>
                <button
                  type="button"
                  disabled={rebooting}
                  onClick={() => setConfirmReboot(true)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                >
                  <Power className="h-3.5 w-3.5" />
                  {t(lang, 'إعادة تشغيل الراوتر', 'Reboot Router')}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Honest Capability Matrix */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t(lang, 'مصفوفة الصلاحيات والإمكانيات الفعلية', 'Honest Capability Matrix')}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {showingLiveCaps
                  ? t(
                      lang,
                      'مُستخرجة مباشرة من إجراءات SOAPActions التي أبلغ عنها راوتر D-Link.',
                      'Read directly from SOAPActions reported by your D-Link router.'
                    )
                  : activeAdapter
                    ? lang === 'ar'
                      ? activeAdapter.notesAr
                      : activeAdapter.notesEn
                    : ''}
              </p>
            </div>
          </div>

          <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
            {displayedCapabilities &&
              Object.entries(displayedCapabilities).map(([key, state]) => {
                const label = CAPABILITY_LABELS[key] || { ar: key, en: key };
                return (
                  <li key={key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="text-slate-800 dark:text-slate-200">{lang === 'ar' ? label.ar : label.en}</span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                      <CapabilityIcon state={state} />
                      <span>{capLabel(state)}</span>
                    </span>
                  </li>
                );
              })}
          </ul>
        </section>
      </div>

      <ConfirmDialog
        open={confirmClearCreds}
        lang={lang}
        destructive
        title={t(lang, 'حذف بيانات دخول الراوتر', 'Erase Router Credentials')}
        description={t(
          lang,
          'سيتم مسح كلمة المرور ومفتاح API المشفرين نهائياً من قاعدة البيانات المحلية.',
          'This will permanently remove the encrypted password and API token from SQLite.'
        )}
        confirmLabel={t(lang, 'حذف الآن', 'Erase')}
        onConfirm={() => void handleClearCreds()}
        onCancel={() => setConfirmClearCreds(false)}
      />

      <ConfirmDialog
        open={confirmReboot}
        lang={lang}
        destructive
        title={t(lang, 'إعادة تشغيل راوتر D-Link', 'Reboot D-Link Router')}
        description={t(
          lang,
          `سيتم إرسال أمر إعادة التشغيل إلى ${config?.host || host}. سينقطع اتصال جميع الأجهزة لمدة دقيقة تقريباً.`,
          `This sends a real reboot command to ${config?.host || host}. All devices will briefly disconnect.`
        )}
        confirmLabel={t(lang, 'إعادة التشغيل', 'Reboot Now')}
        onConfirm={() => void handleReboot()}
        onCancel={() => setConfirmReboot(false)}
      />
    </div>
  );
}
