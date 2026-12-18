import { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Globe,
  HardDrive,
  Moon,
  Plus,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  EngineStatus,
  Language,
  NetworkRecord,
  NotificationSettings,
  ThemeMode,
} from '../types/netscope';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { ConfirmDialog } from './ConfirmDialog';

interface SettingsViewProps {
  lang: Language;
  theme: ThemeMode;
  settings: AppSettings;
  engineStatus: EngineStatus | null;
  networks: NetworkRecord[];
  activeNetworkId: string | null;
  onChangeLanguage: (lang: Language) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onUpdateNotifications: (patch: Partial<NotificationSettings>) => void;
  onCreateNetwork: (input: { name: string; ssid?: string; subnet?: string; gatewayIp?: string }) => Promise<void>;
  onActivateNetwork: (id: string) => Promise<void>;
  onDeleteNetwork: (id: string) => Promise<void>;
  onPurgeAll: () => Promise<void>;
}

export function SettingsView({
  lang,
  theme,
  settings,
  engineStatus,
  networks,
  activeNetworkId,
  onChangeLanguage,
  onChangeTheme,
  onUpdateNotifications,
  onCreateNetwork,
  onActivateNetwork,
  onDeleteNetwork,
  onPurgeAll,
}: SettingsViewProps) {
  const [newNetName, setNewNetName] = useState('');
  const [newNetSsid, setNewNetSsid] = useState('');
  const [newNetGw, setNewNetGw] = useState('');
  const [addingNet, setAddingNet] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [deleteNetTarget, setDeleteNetTarget] = useState<NetworkRecord | null>(null);

  const installCmd = 'npm install && npm run start';

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(installCmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleAddNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNetName.trim()) return;
    setAddingNet(true);
    try {
      await onCreateNetwork({
        name: newNetName.trim(),
        ssid: newNetSsid.trim() || undefined,
        gatewayIp: newNetGw.trim() || undefined,
      });
      setNewNetName('');
      setNewNetSsid('');
      setNewNetGw('');
    } finally {
      setAddingNet(false);
    }
  };

  const handleEnableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatus('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
    if (perm === 'granted') {
      new Notification('NetScope', {
        body: t(lang, 'تم تفعيل إشعارات الشبكة بنجاح.', 'Network notifications are now active.'),
        icon: '/pwa-192x192.png',
      });
    }
  };

  const notifItems: Array<{ key: keyof NotificationSettings; ar: string; en: string }> = [
    { key: 'newUnknownDevice', ar: 'اتصال جهاز جديد غير معروف', en: 'New unknown device connected' },
    { key: 'specificDeviceEvents', ar: 'اتصال أو انقطاع جهاز محدد', en: 'Specific device join / leave' },
    { key: 'internetOutage', ar: 'انقطاع الإنترنت وعودته', en: 'Internet outage and recovery' },
    { key: 'dataLimitExceeded', ar: 'تجاوز حد استهلاك بيانات محدد', en: 'Data usage threshold exceeded' },
    { key: 'routerUnreachable', ar: 'فشل الاتصال بالراوتر', en: 'Router unreachable' },
    { key: 'engineStopped', ar: 'توقف محرك المراقبة المحلي', en: 'Local monitoring engine stopped' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
          {t(lang, 'الشبكات والإعدادات والمحرك المحلي', 'Networks, Settings & Local Engine')}
        </h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {t(lang, 'إدارة شبكات متعددة، إعداد المراقبة المحلية، الإشعارات، المظهر، والخصوصية.', 'Manage multiple networks, Local Engine setup, alerts, appearance, and privacy.')}
        </p>
      </div>

      {/* Multi-Network Manager */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {t(lang, 'إدارة الشبكات المتعددة', 'Saved Networks')}
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {t(lang, 'لكل شبكة أجهزة وسجلات واختبارات سرعة وإعدادات راوتر مستقلة تماماً.', 'Each network keeps isolated devices, activity logs, speed tests, and router settings.')}
        </p>

        <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
          {networks.map((net) => {
            const isActive = net.id === activeNetworkId;
            return (
              <li key={net.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {net.name}
                    {isActive && (
                      <span className="ms-2 text-xs font-medium text-sky-600 dark:text-sky-400">
                        · {t(lang, 'نشطة', 'Active')}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {[net.ssid, net.subnet, net.gatewayIp].filter(Boolean).length > 0 ? (
                      <span dir="ltr" className="inline-block font-mono">
                        {[net.ssid, net.subnet, net.gatewayIp].filter(Boolean).join(' · ')}
                      </span>
                    ) : (
                      t(lang, 'بانتظار الاكتشاف', 'Awaiting discovery')
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => void onActivateNetwork(net.id)}
                      className="min-h-[36px] rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {t(lang, 'تفعيل', 'Switch')}
                    </button>
                  )}
                  {networks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setDeleteNetTarget(net)}
                      aria-label={t(lang, `حذف ${net.name}`, `Delete ${net.name}`)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        <form onSubmit={(e) => void handleAddNetwork(e)} className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-4 dark:border-slate-800">
          <input
            type="text"
            required
            value={newNetName}
            onChange={(e) => setNewNetName(e.target.value)}
            placeholder={t(lang, 'اسم الشبكة (مثال: المكتب)', 'Network name (e.g. Office)')}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
          />
          <input
            type="text"
            value={newNetSsid}
            onChange={(e) => setNewNetSsid(e.target.value)}
            placeholder={t(lang, 'SSID (اختياري)', 'SSID (optional)')}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
          />
          <input
            type="text"
            value={newNetGw}
            onChange={(e) => setNewNetGw(e.target.value)}
            placeholder={t(lang, 'البوابة (مثال: 10.0.0.1)', 'Gateway (e.g. 10.0.0.1)')}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={addingNet}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'إضافة شبكة', 'Add Network')}
          </button>
        </form>
      </section>

      {/* Local Monitoring Engine & Discovery Methods */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <HardDrive className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'محرك المراقبة المحلي (Local Network Engine)', 'Local Network Engine')}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {engineStatus ? (
                <>
                  {t(lang, 'نظام المضيف:', 'Host OS:')}{' '}
                  <span dir="ltr" className="inline-block font-mono">
                    {engineStatus.hostOs}
                  </span>{' '}
                  · WebSocket:{' '}
                  {engineStatus.wsConnected ? t(lang, 'متصل لحظياً', 'Connected') : t(lang, 'غير نشط', 'Idle')}
                </>
              ) : (
                t(lang, 'جارٍ فحص حالة المحرك...', 'Checking engine status...')
              )}
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-slate-950 p-3.5 text-slate-100">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" />
              {t(lang, 'تشغيل المحرك على جهاز داخل شبكتك المنزلية أو Raspberry Pi', 'Run on a LAN computer or Raspberry Pi')}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCmd()}
              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
            >
              {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCmd ? t(lang, 'تم النسخ', 'Copied') : t(lang, 'نسخ', 'Copy')}
            </button>
          </div>
          <code className="mt-2 block overflow-x-auto font-mono text-xs text-sky-300" dir="ltr">{installCmd}</code>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {t(
            lang,
            'لا يلزم إدخال أي متغيرات بيئة يدوياً: يقوم المحرك المحلي تلقائياً بتوليد مفتاح التشفير (AES-256-GCM) ورمز المصادقة عند أول تشغيل وحفظهما بشكل دائم داخل المجلد المحمي ./data.',
            'No manual environment variables required: the Local Engine automatically generates and persists both the AES-256-GCM encryption key and auth token inside ./data on first launch.'
          )}
        </p>

        {/* Android-only setup (Termux & Capacitor) */}
        <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0c1017]">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, 'التشغيل من هاتف Android فقط (بدون كمبيوتر أو Raspberry Pi)', 'Run on Android Only (No PC or Raspberry Pi)')}
          </h3>
          <code className="block overflow-x-auto rounded-lg bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300" dir="ltr">
            bash scripts/termux-setup.sh
          </code>
          <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{t(lang, 'المتصفح / PWA مباشرة:', 'Browser / PWA only:')}</strong>{' '}
              {t(
                lang,
                'الواجهة، الوضع التجريبي، الإعدادات، واختبار السرعة. لا يستطيع قراءة راوتر D-Link أو جدول ARP بسبب قيود المتصفح.',
                'UI, Demo Mode, settings, and speed test. Blocked from D-Link HTTP and ARP by browser sandbox.'
              )}
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{t(lang, 'الهاتف + Termux:', 'Phone + Termux:')}</strong>{' '}
              {t(
                lang,
                'يشغّل المحرك محلياً على http://localhost:3000 للاتصال الفعلي براوتر D-Link (HNAP) ومزامنة الأجهزة وإعادة التشغيل. (قراءة ARP الخام مقيدة بدون Root على Android 10+).',
                'Runs the local engine at http://localhost:3000 for live D-Link HNAP discovery, client sync, and reboot. (Raw ARP is restricted on Android 10+ without root).'
              )}
            </li>
            <li>
              <strong className="text-slate-800 dark:text-slate-200">{t(lang, 'خيار Capacitor APK:', 'Capacitor APK option:')}</strong>{' '}
              {t(
                lang,
                'تم تجهيز capacitor.config.ts لتغليف التطبيق كـ APK مع دعم HTTP على الشبكة المنزلية ومساحة لإضافات WifiManager و NSD/mDNS و Foreground Service.',
                'capacitor.config.ts is ready to package NetScope as an Android APK with LAN HTTP enabled and hooks for native WifiManager, NSD/mDNS, and Foreground Service plugins.'
              )}
            </li>
          </ul>
        </div>

        {engineStatus && (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {engineStatus.discoveryMethods.map((m) => (
              <li
                key={m.id}
                className="flex items-start justify-between gap-2 border-b border-slate-100 py-2 text-xs dark:border-slate-800/80"
              >
                <div>
                  <p className="font-semibold text-slate-800 dark:text-slate-200">{m.label}</p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">{lang === 'ar' ? m.reasonAr : m.reasonEn}</p>
                </div>
                <span
                  className={`shrink-0 font-medium ${
                    m.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {m.available ? t(lang, 'متاح', 'Available') : t(lang, 'غير متاح', 'Unavailable')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Appearance, Language & PWA Install */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, 'المظهر واللغة والتثبيت', 'Appearance, Language & PWA')}
          </h2>

          <div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t(lang, 'اللغة والاتجاه', 'Language & Direction')}
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeLanguage('ar')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border text-sm font-medium ${
                  lang === 'ar'
                    ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-400'
                    : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <Globe className="h-4 w-4" />
                العربية (RTL)
              </button>
              <button
                type="button"
                onClick={() => onChangeLanguage('en')}
                className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border text-sm font-medium ${
                  lang === 'en'
                    ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-400'
                    : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <Globe className="h-4 w-4" />
                English (LTR)
              </button>
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t(lang, 'سمة الواجهة', 'Color Theme')}
            </span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeTheme(mode)}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium ${
                    theme === mode
                      ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-400'
                      : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {mode === 'dark' ? <Moon className="h-3.5 w-3.5" /> : mode === 'light' ? <Sun className="h-3.5 w-3.5" /> : null}
                  {mode === 'dark' ? t(lang, 'داكن', 'Dark') : mode === 'light' ? t(lang, 'فاتح', 'Light') : t(lang, 'تلقائي', 'System')}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <PWAInstallButton lang={lang} />
          </div>
        </section>

        {/* Notifications */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t(lang, 'تفضيلات الإشعارات', 'Notification Alerts')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t(lang, `حالة إذن المتصفح: ${notifStatus}`, `Browser permission: ${notifStatus}`)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleEnableBrowserNotifications()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Bell className="h-3.5 w-3.5" />
              {t(lang, 'تفعيل الإشعارات', 'Enable Alerts')}
            </button>
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {notifItems.map((item) => {
              const checked = Boolean(settings.notifications[item.key]);
              return (
                <li key={item.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-slate-800 dark:text-slate-200">{t(lang, item.ar, item.en)}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => onUpdateNotifications({ [item.key]: e.target.checked })}
                    className="h-4 w-4 accent-sky-600"
                  />
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {/* Privacy & Data Reset */}
      <section className="flex flex-col gap-3 rounded-2xl border border-red-500/25 bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:bg-[#141a23]">
        <div>
          <h2 className="text-base font-semibold text-red-600 dark:text-red-400">
            {t(lang, 'الخصوصية وحذف البيانات', 'Privacy & Data Deletion')}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              'احذف جميع الأجهزة والسجلات ونتائج اختبارات السرعة وكلمات مرور الراوتر المشفّرة من قاعدة البيانات المحلية.',
              'Delete all devices, activity logs, speed tests, and encrypted router passwords from local SQLite.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmPurge(true)}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
        >
          <Trash2 className="h-4 w-4" />
          {t(lang, 'حذف جميع البيانات', 'Purge All Data')}
        </button>
      </section>

      <ConfirmDialog
        open={confirmPurge}
        lang={lang}
        destructive
        title={t(lang, 'تأكيد حذف جميع البيانات', 'Confirm Full Data Purge')}
        description={t(
          lang,
          'سيتم مسح جميع الشبكات والأجهزة وسجلات النشاط وكلمات مرور الراوتر المحفوظة نهائياً. لا يمكن التراجع عن هذا الإجراء.',
          'All saved networks, devices, logs, speed tests, and router credentials will be permanently deleted.'
        )}
        confirmLabel={t(lang, 'نعم، احذف كل شيء', 'Yes, Purge Everything')}
        onConfirm={() => {
          setConfirmPurge(false);
          void onPurgeAll();
        }}
        onCancel={() => setConfirmPurge(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteNetTarget)}
        lang={lang}
        destructive
        title={t(lang, 'حذف الشبكة', 'Delete Network')}
        description={t(
          lang,
          `سيتم حذف "${deleteNetTarget?.name}" مع جميع أجهزتها وسجلاتها وإعدادات الراوتر المرتبطة بها.`,
          `This removes "${deleteNetTarget?.name}" along with all its devices, logs, and router config.`
        )}
        confirmLabel={t(lang, 'حذف', 'Delete')}
        onConfirm={() => {
          const target = deleteNetTarget;
          setDeleteNetTarget(null);
          if (target) void onDeleteNetwork(target.id);
        }}
        onCancel={() => setDeleteNetTarget(null)}
      />
    </div>
  );
}
