import { useMemo, useState } from 'react';
import { Clock, Download, Search, Trash2 } from 'lucide-react';
import type { ActivityEventType, ActivityLogRecord, DeviceRecord, Language } from '../types/netscope';
import { EVENT_TYPE_LABELS, t } from '../i18n/translations';
import { formatDuration, formatRelativeTime, getDeviceDisplayName } from '../utils/network';
import { ConfirmDialog } from './ConfirmDialog';

interface ActivityViewProps {
  lang: Language;
  networkId: string;
  logs: ActivityLogRecord[];
  devices: DeviceRecord[];
  onClearLogs: () => Promise<void>;
}

export function ActivityView({ lang, networkId, logs, devices, onClearLogs }: ActivityViewProps) {
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState<ActivityEventType | 'all'>('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [statsPeriod, setStatsPeriod] = useState<'day' | 'week' | 'month'>('week');
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const rangeMs =
      rangeFilter === '24h'
        ? 86_400_000
        : rangeFilter === '7d'
          ? 7 * 86_400_000
          : rangeFilter === '30d'
            ? 30 * 86_400_000
            : null;

    return logs.filter((item) => {
      if (eventFilter !== 'all' && item.eventType !== eventFilter) return false;
      if (rangeMs && now - Date.parse(item.timestamp) > rangeMs) return false;
      if (q) {
        const hay = [item.deviceName, item.ownerName, item.messageAr, item.messageEn, item.details]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, eventFilter, rangeFilter]);

  const topDurationDevices = useMemo(() => {
    const divisor = statsPeriod === 'day' ? 30 : statsPeriod === 'week' ? 4 : 1;
    return [...devices]
      .filter((d) => d.observedDurationSeconds > 0)
      .map((d) => ({
        id: d.id,
        name: getDeviceDisplayName(d),
        seconds: Math.round(d.observedDurationSeconds / divisor),
      }))
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 5);
  }, [devices, statsPeriod]);

  const maxSec = Math.max(1, ...topDurationDevices.map((d) => d.seconds));

  const handleExportCsv = () => {
    const url = `/api/networks/${encodeURIComponent(networkId)}/activity/export?lang=${lang}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `netscope-activity-${networkId}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'سجل الاتصالات والنشاط', 'Connections & Activity Log')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              'تسجيل دائم لأحداث الاتصال والانقطاع وتغير عناوين IP والحظر. يستمر في الخلفية عند تشغيل محرك المراقبة المحلي.',
              'Persistent timeline of joins, disconnects, IP changes, and blocks. Runs in the background via the Local Engine.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={logs.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-[#141a23] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4" />
            {t(lang, 'تصدير CSV', 'Export CSV')}
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={logs.length === 0}
            aria-label={t(lang, 'مسح السجل', 'Clear logs')}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-slate-600 transition hover:border-red-400 hover:text-red-600 disabled:opacity-40 dark:border-slate-700 dark:bg-[#141a23] dark:text-slate-300"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Observed Duration Stats */}
      {topDurationDevices.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'إحصائيات مدة الاتصال المرصودة', 'Observed Connection Duration')}
            </h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-[#0c1017]">
              {(['day', 'week', 'month'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setStatsPeriod(p)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                    statsPeriod === p
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1d2633] dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {p === 'day' ? t(lang, 'يومي', 'Daily') : p === 'week' ? t(lang, 'أسبوعي', 'Weekly') : t(lang, 'شهري', 'Monthly')}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {topDurationDevices.map((item) => {
              const pct = Math.max(4, Math.round((item.seconds / maxSec) * 100));
              return (
                <div key={item.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{item.name}</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {formatDuration(item.seconds, lang)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-12 dark:border-slate-800 dark:bg-[#141a23]">
        <div className="relative sm:col-span-6">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(lang, 'بحث بالجهاز أو صاحب الجهاز أو الوصف...', 'Search device, owner, or description...')}
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pe-3 ps-10 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
          />
        </div>
        <select
          aria-label={t(lang, 'نوع النشاط', 'Event type')}
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value as ActivityEventType | 'all')}
          className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 sm:col-span-3 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200"
        >
          <option value="all">{t(lang, 'جميع الأحداث', 'All Events')}</option>
          {Object.entries(EVENT_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {lang === 'ar' ? v.ar : v.en}
            </option>
          ))}
        </select>
        <select
          aria-label={t(lang, 'الفترة الزمنية', 'Time range')}
          value={rangeFilter}
          onChange={(e) => setRangeFilter(e.target.value as 'all' | '24h' | '7d' | '30d')}
          className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 sm:col-span-3 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200"
        >
          <option value="all">{t(lang, 'كل الفترات', 'All Time')}</option>
          <option value="24h">{t(lang, 'آخر 24 ساعة', 'Last 24h')}</option>
          <option value="7d">{t(lang, 'آخر 7 أيام', 'Last 7 days')}</option>
          <option value="30d">{t(lang, 'آخر 30 يوماً', 'Last 30 days')}</option>
        </select>
      </div>

      {/* Timeline */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
        {filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <Clock className="h-6 w-6 text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {t(lang, 'لا توجد سجلات نشاط مطابقة حالياً.', 'No activity logs match right now.')}
            </p>
            <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">
              {t(
                lang,
                'يبدأ التسجيل تلقائياً بمجرد تنفيذ فحص أو تشغيل محرك المراقبة المحلي في الخلفية.',
                'Events appear automatically after running scans or enabling the background Local Engine.'
              )}
            </p>
          </div>
        ) : (
          <ol className="relative space-y-5 border-s border-slate-200 ps-5 dark:border-slate-800">
            {filteredLogs.map((log) => {
              const label = EVENT_TYPE_LABELS[log.eventType] || { ar: log.eventType, en: log.eventType };
              return (
                <li key={log.id} className="relative">
                  <span
                    className={`absolute -start-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-[#141a23] ${
                      log.eventType === 'device_blocked' || log.eventType === 'internet_down'
                        ? 'bg-red-500'
                        : log.eventType === 'device_new' || log.eventType === 'ip_changed'
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                    }`}
                  />
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {lang === 'ar' ? log.messageAr : log.messageEn}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>{lang === 'ar' ? label.ar : label.en}</span>
                        {log.deviceName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{log.deviceName}</span>
                          </>
                        )}
                        {log.ownerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{log.ownerName}</span>
                          </>
                        )}
                        {log.details && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11px]">{log.details}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <time
                      dateTime={log.timestamp}
                      className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400"
                    >
                      {formatRelativeTime(log.timestamp, lang)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <ConfirmDialog
        open={confirmClear}
        lang={lang}
        destructive
        title={t(lang, 'مسح سجل النشاط', 'Clear Activity Log')}
        description={t(
          lang,
          'سيؤدي هذا إلى حذف جميع سجلات الاتصال والنشاط المحفوظة لهذه الشبكة نهائياً.',
          'This will permanently remove all saved connection and activity logs for this network.'
        )}
        confirmLabel={t(lang, 'مسح نهائي', 'Clear All')}
        onConfirm={() => {
          setConfirmClear(false);
          void onClearLogs();
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
