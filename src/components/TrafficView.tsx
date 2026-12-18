import { ArrowDown, ArrowUp, BarChart3, Router } from 'lucide-react';
import type { DeviceRecord, Language, NavTab, TrafficSampleRecord } from '../types/netscope';
import { t } from '../i18n/translations';
import { formatUsageMb, getDeviceDisplayName } from '../utils/network';
import { DeviceIcon } from './DeviceIcon';

interface TrafficViewProps {
  lang: Language;
  available: boolean;
  isDemo: boolean;
  sourceLabel: string;
  samples: TrafficSampleRecord[];
  topDevices: DeviceRecord[];
  onNavigate: (tab: NavTab) => void;
}

export function TrafficView({
  lang,
  available,
  isDemo,
  sourceLabel,
  samples,
  topDevices,
  onNavigate,
}: TrafficViewProps) {
  if (!available) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'مراقبة استهلاك الإنترنت', 'Traffic & Bandwidth Monitoring')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(lang, 'متابعة الاستهلاك اللحظي والإجمالي لكل جهاز على الشبكة.', 'Track real-time and cumulative bandwidth usage per device.')}
          </p>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="max-w-xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <BarChart3 className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'بيانات حركة المرور غير متوفرة حالياً', 'Real-time traffic data is currently unavailable')}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {t(
                lang,
                'لأسباب أمنية، لا يعرض المتصفح استهلاك البيانات الخاص بالأجهزة الأخرى. للحصول على أرقام حقيقية وموثوقة، يتطلب NetScope أحد المصدرين التاليين:',
                'Browsers cannot inspect network traffic belonging to other LAN devices. NetScope requires one of these genuine sources:'
              )}
            </p>
            <ul className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              <li>{t(lang, '• ربط راوتر يدعم قراءة حركة البيانات (مثل MikroTik أو UniFi أو OpenWrt مع nlbwmon).', '• Linking a router with traffic counters (e.g. MikroTik, UniFi, or OpenWrt with nlbwmon).')}</li>
              <li>{t(lang, '• تشغيل محرك NetScope المحلي بصلاحية قراءة حركة الشبكة على جهاز يعمل كبوابة أو خادم مراقبة.', '• Running the NetScope Local Engine on a LAN gateway or monitoring host.')}</li>
            </ul>
            <button
              type="button"
              onClick={() => onNavigate('routers')}
              className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Router className="h-4 w-4" />
              {t(lang, 'إعداد تكامل الراوتر', 'Configure Router Integration')}
            </button>
          </div>
        </section>
      </div>
    );
  }

  const latest = samples[samples.length - 1];
  const totalDl = samples.reduce((acc, s) => acc + s.totalDownloadMb, 0);
  const totalUl = samples.reduce((acc, s) => acc + s.totalUploadMb, 0);
  const maxMbps = Math.max(10, ...samples.map((s) => Math.max(s.downMbps, s.upMbps)));
  const maxDeviceUsage = Math.max(
    1,
    ...topDevices.map((d) => (d.totalDownloadMb ?? 0) + (d.totalUploadMb ?? 0))
  );

  const dlPoints = samples
    .map((s, i) => {
      const x = 40 + (i / Math.max(1, samples.length - 1)) * 545;
      const y = 165 - (s.downMbps / maxMbps) * 135;
      return `${x},${y}`;
    })
    .join(' ');
  const ulPoints = samples
    .map((s, i) => {
      const x = 40 + (i / Math.max(1, samples.length - 1)) * 545;
      const y = 165 - (s.upMbps / maxMbps) * 135;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'مراقبة استهلاك الإنترنت', 'Traffic & Bandwidth Monitoring')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isDemo
              ? t(lang, 'المصدر: بيانات تجريبية لمعاينة الرسوم البيانية (Demo)', 'Source: Demo Preview Dataset')
              : `${t(lang, 'المصدر:', 'Source:')} ${sourceLabel}`}
          </p>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#141a23]">
          <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <ArrowDown className="h-3.5 w-3.5 text-sky-500" />
            {t(lang, 'التحميل اللحظي', 'Live Download')}
          </span>
          <p className="mt-1 flex items-baseline gap-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50" dir="ltr">
            <span>{latest?.downMbps.toFixed(1) ?? '0.0'}</span>
            <span className="text-xs font-normal text-slate-500">Mbps</span>
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#141a23]">
          <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            <ArrowUp className="h-3.5 w-3.5 text-emerald-500" />
            {t(lang, 'الرفع اللحظي', 'Live Upload')}
          </span>
          <p className="mt-1 flex items-baseline gap-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50" dir="ltr">
            <span>{latest?.upMbps.toFixed(1) ?? '0.0'}</span>
            <span className="text-xs font-normal text-slate-500">Mbps</span>
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#141a23]">
          <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'إجمالي التحميل (24 س)', 'Total Down (24h)')}</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50">
            <span dir="ltr" className="inline-block">{formatUsageMb(totalDl, lang)}</span>
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#141a23]">
          <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'إجمالي الرفع (24 س)', 'Total Up (24h)')}</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-50">
            <span dir="ltr" className="inline-block">{formatUsageMb(totalUl, lang)}</span>
          </p>
        </div>
      </div>

      {/* Live Area Chart */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(lang, 'حركة الشبكة خلال آخر 24 ساعة (Mbps)', 'Network Throughput — Last 24 Hours (Mbps)')}
        </h2>
        <div className="mt-4 overflow-x-auto">
          <svg viewBox="0 0 600 190" className="h-48 w-full min-w-[360px]">
            {[0, 0.5, 1].map((f) => {
              const y = 165 - f * 135;
              return (
                <g key={f}>
                  <line x1="36" y1={y} x2="585" y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
                  <text x="0" y={y + 4} className="fill-slate-400 font-mono text-[10px]">
                    {Math.round(maxMbps * f)}
                  </text>
                </g>
              );
            })}
            <polygon
              fill="#0ea5e9"
              fillOpacity="0.14"
              points={`40,165 ${dlPoints} 585,165`}
            />
            <polyline fill="none" stroke="#0ea5e9" strokeWidth="2.5" strokeLinejoin="round" points={dlPoints} />
            <polyline fill="none" stroke="#10b981" strokeWidth="2" strokeLinejoin="round" points={ulPoints} />
          </svg>
        </div>
      </section>

      {/* Top Consumers Ranking */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(lang, 'ترتيب الأجهزة الأكثر استهلاكاً', 'Top Bandwidth Consumers')}
        </h2>
        <ul className="mt-4 space-y-4">
          {topDevices.map((d) => {
            const total = (d.totalDownloadMb ?? 0) + (d.totalUploadMb ?? 0);
            const pct = Math.max(3, Math.round((total / maxDeviceUsage) * 100));
            return (
              <li key={d.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <DeviceIcon type={d.customIcon || d.deviceType} className="h-4 w-4 shrink-0 text-slate-500" />
                    <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {getDeviceDisplayName(d)}
                    </span>
                    {d.ownerName && (
                      <span className="hidden text-xs text-slate-500 sm:inline dark:text-slate-400">· {d.ownerName}</span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {formatUsageMb(total, lang)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
