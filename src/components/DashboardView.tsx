import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Clock,
  Eye,
  Gauge,
  Globe,
  HardDrive,
  Laptop,
  RefreshCw,
  Router,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import type { DashboardSummary, Language, NavTab } from '../types/netscope';
import { EVENT_TYPE_LABELS, t } from '../i18n/translations';
import { formatRelativeTime, formatUsageMb } from '../utils/network';

interface DashboardViewProps {
  lang: Language;
  summary: DashboardSummary | null;
  demoMode: boolean;
  scanning: boolean;
  scanMessage: string | null;
  onScan: () => void;
  onToggleDemo: (enabled: boolean) => void;
  onNavigate: (tab: NavTab) => void;
}

export function DashboardView({
  lang,
  summary,
  demoMode,
  scanning,
  scanMessage,
  onScan,
  onToggleDemo,
  onNavigate,
}: DashboardViewProps) {
  if (!summary) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
          ))}
        </div>
      </div>
    );
  }

  const net = summary.network;
  const internetLabel =
    net?.internetStatus === 'online'
      ? t(lang, 'متصل بالإنترنت', 'Internet Online')
      : net?.internetStatus === 'offline'
        ? t(lang, 'منقطع', 'Internet Offline')
        : net?.internetStatus === 'degraded'
          ? t(lang, 'اتصال متذبذب', 'Degraded')
          : t(lang, 'بانتظار الفحص المحلي', 'Awaiting Local Check');

  const shortcuts: Array<{ id: NavTab; labelAr: string; labelEn: string; icon: typeof Laptop }> = [
    { id: 'devices', labelAr: 'الأجهزة', labelEn: 'Devices', icon: Laptop },
    { id: 'speedtest', labelAr: 'اختبار السرعة', labelEn: 'Speed Test', icon: Gauge },
    { id: 'activity', labelAr: 'سجل النشاط', labelEn: 'Activity Log', icon: Clock },
    { id: 'traffic', labelAr: 'الاستهلاك', labelEn: 'Traffic', icon: BarChart3 },
    { id: 'routers', labelAr: 'الراوتر', labelEn: 'Router', icon: Router },
  ];

  return (
    <div className="space-y-6">
      {/* Honest Mode Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#141a23]">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            {demoMode ? <Eye className="h-4 w-4" /> : <HardDrive className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {demoMode
                ? t(lang, 'وضع المعاينة التجريبي مُفعّل (بيانات عرض فقط)', 'Demo Preview Mode Enabled (Sample Data Only)')
                : summary.engineStatus.canRunRawScan
                  ? t(lang, 'محرك الشبكة المحلي جاهز للفحص', 'Local Engine Ready for Scanning')
                  : summary.engineStatus.mode === 'browser_only'
                    ? t(lang, 'واجهة سحابية ثابتة — بدون محرك محلي متصل', 'Static Web Hosting — No Local Engine Attached')
                    : t(lang, 'وضع المتصفح / خادم معزول — صلاحيات المسح محدودة', 'Browser / Isolated Host Mode — Limited LAN Access')}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {demoMode
                ? t(
                    lang,
                    'البيانات المعروضة حالياً مخصصة لمعاينة التصميم والتجربة وليست قراءات حقيقية من شبكتك. يمكنك إيقاف الوضع التجريبي في أي وقت.',
                    'Currently displaying sample data to preview the interface—not live readings from your LAN. Toggle off Demo Mode anytime.'
                  )
                : t(lang, summary.engineStatus.requiresElevationNoteAr, summary.engineStatus.requiresElevationNoteEn)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleDemo(!demoMode)}
          className={`min-h-[40px] shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition whitespace-nowrap ${
            demoMode
              ? 'border border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              : 'bg-sky-600 text-white hover:bg-sky-700'
          }`}
        >
          {demoMode ? t(lang, 'إيقاف المعاينة', 'Exit Demo') : t(lang, 'معاينة التصميم (Demo)', 'Preview Demo Mode')}
        </button>
      </div>

      {/* Primary Network Hero Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#141a23]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Wifi className="h-3.5 w-3.5 text-sky-500" />
                <span>{net?.ssid || t(lang, 'اسم الشبكة غير متاح من المتصفح', 'SSID unavailable in browser')}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  net?.internetStatus === 'online'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {internetLabel}
              </span>
              {net?.ispName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{net.ispName}</span>
                </>
              )}
            </div>

            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
              {net?.name || 'NetScope'}
            </h1>

            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:flex sm:flex-wrap sm:gap-x-8">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'IP المحلي', 'Local IP')}</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                  {net?.localIp || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'البوابة / الراوتر', 'Gateway / Router')}</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                  {net?.gatewayIp || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'IP العام', 'Public IP')}</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                  {net?.publicIp || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'نطاق الشبكة', 'Subnet')}</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                  {net?.subnet || '—'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            <button
              type="button"
              onClick={onScan}
              disabled={scanning}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? t(lang, 'جارٍ الفحص...', 'Scanning...') : t(lang, 'إعادة فحص الشبكة', 'Rescan Network')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-slate-500 underline-offset-4 hover:text-sky-600 hover:underline dark:text-slate-400 dark:hover:text-sky-400"
            >
              {t(lang, 'طريقة ربط المحرك المحلي', 'How to connect Local Engine')}
            </button>
          </div>
        </div>

        {scanMessage && (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            {scanMessage}
          </p>
        )}
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('devices')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-start transition hover:border-sky-500/40 dark:border-slate-800 dark:bg-[#141a23]"
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t(lang, 'الأجهزة المتصلة', 'Connected Devices')}
          </span>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 sm:text-3xl dark:text-slate-50">
              {summary.onlineCount}
            </span>
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {t(lang, `من أصل ${summary.totalDevices}`, `of ${summary.totalDevices}`)}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('devices')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-start transition hover:border-sky-500/40 dark:border-slate-800 dark:bg-[#141a23]"
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t(lang, 'غير متصلة', 'Offline Devices')}
          </span>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 sm:text-3xl dark:text-slate-50">
              {summary.offlineCount}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'محفوظة', 'Saved')}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('devices')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-start transition hover:border-amber-500/40 dark:border-slate-800 dark:bg-[#141a23]"
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t(lang, 'جديدة / غير معروفة', 'New / Unknown')}
          </span>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 sm:text-3xl dark:text-slate-50">
              {summary.unknownCount}
            </span>
            {summary.unknownCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                <ShieldAlert className="h-3.5 w-3.5" />
                {t(lang, 'مراجعة', 'Review')}
              </span>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'آمن', 'Clear')}</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('traffic')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-start transition hover:border-sky-500/40 dark:border-slate-800 dark:bg-[#141a23]"
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t(lang, 'الاستهلاك اللحظي', 'Live Throughput')}
          </span>
          {summary.trafficAvailable ? (
            <div className="mt-2 space-y-1">
              <div className="flex items-center gap-3 font-mono text-sm font-semibold text-slate-900 dark:text-slate-50">
                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                  <ArrowDown className="h-3.5 w-3.5" />
                  {summary.liveDownMbps?.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <ArrowUp className="h-3.5 w-3.5" />
                  {summary.liveUpMbps?.toFixed(1)}
                </span>
                <span className="text-[11px] font-normal text-slate-500">Mbps</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(lang, 'اليوم:', 'Today:')} {formatUsageMb(summary.totalUsageTodayMb, lang)}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {t(lang, 'يتطلب ربط راوتر داعم لمراقبة البيانات', 'Requires compatible router traffic API')}
            </p>
          )}
        </button>
      </section>

      {/* Quick Shortcuts */}
      <section className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3">
        {shortcuts.map(({ id, labelAr, labelEn, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-3 text-xs font-medium text-slate-700 transition hover:border-sky-500/40 hover:text-sky-600 dark:border-slate-800 dark:bg-[#141a23] dark:text-slate-300 dark:hover:text-sky-400"
          >
            <Icon className="h-5 w-5" />
            <span className="whitespace-nowrap">{t(lang, labelAr, labelEn)}</span>
          </button>
        ))}
      </section>

      {/* Split Grid: Latest Speed Test & Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'آخر اختبار سرعة', 'Latest Speed Test')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('speedtest')}
              className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400 whitespace-nowrap"
            >
              {t(lang, 'اختبار جديد', 'Run test')}
            </button>
          </div>

          {summary.latestSpeedTest ? (
            <div className="mt-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'التحميل', 'Download')}</p>
                  <p className="mt-1 flex items-baseline gap-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50" dir="ltr">
                    <span>{summary.latestSpeedTest.downloadMbps.toFixed(1)}</span>
                    <span className="text-xs font-normal text-slate-500">Mbps</span>
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'الرفع', 'Upload')}</p>
                  <p className="mt-1 flex items-baseline gap-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50" dir="ltr">
                    <span>{summary.latestSpeedTest.uploadMbps.toFixed(1)}</span>
                    <span className="text-xs font-normal text-slate-500">Mbps</span>
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span className="font-mono" dir="ltr">Ping {summary.latestSpeedTest.pingMs.toFixed(1)} ms</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono" dir="ltr">Jitter {summary.latestSpeedTest.jitterMs.toFixed(1)} ms</span>
                <span aria-hidden="true">·</span>
                <span>{formatRelativeTime(summary.latestSpeedTest.timestamp, lang)}</span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {summary.latestSpeedTest.source === 'demo'
                  ? t(lang, 'المصدر: بيانات تجريبية (Demo)', 'Source: Demo sample')
                  : t(lang, `المصدر: ${summary.latestSpeedTest.serverLabel}`, `Source: ${summary.latestSpeedTest.serverLabel}`)}
              </p>
            </div>
          ) : (
            <div className="mt-6 flex flex-col items-start gap-3 py-4">
              <Globe className="h-6 w-6 text-slate-400" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(
                  lang,
                  'لم يتم تنفيذ اختبار سرعة لهذه الشبكة بعد. يمكنك قياس السرعة مباشرة عبر خادم المحرك.',
                  'No speed test recorded for this network yet. Run a live test against the engine endpoint.'
                )}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('speedtest')}
                className="min-h-[40px] rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
              >
                {t(lang, 'ابدأ قياس السرعة', 'Start Speed Test')}
              </button>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'آخر نشاط على الشبكة', 'Recent Network Activity')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400 whitespace-nowrap"
            >
              {t(lang, 'عرض السجل الكامل', 'View full timeline')}
            </button>
          </div>

          {summary.lastActivity.length === 0 ? (
            <div className="mt-6 flex flex-col items-start gap-2 py-4">
              <Activity className="h-6 w-6 text-slate-400" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(
                  lang,
                  'لا توجد أحداث مسجلة بعد. عند تشغيل محرك المراقبة المحلي، سيتم تسجيل اتصال وانقطاع الأجهزة تلقائياً حتى عند إغلاق الواجهة.',
                  'No activity logged yet. Once the Local Engine is running, device joins and leaves are recorded continuously in the background.'
                )}
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
              {summary.lastActivity.slice(0, 5).map((item) => {
                const label = EVENT_TYPE_LABELS[item.eventType] || { ar: item.eventType, en: item.eventType };
                return (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {lang === 'ar' ? item.messageAr : item.messageEn}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>{lang === 'ar' ? label.ar : label.en}</span>
                        {item.ownerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.ownerName}</span>
                          </>
                        )}
                        {item.details && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11px]">{item.details}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {formatRelativeTime(item.timestamp, lang)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
