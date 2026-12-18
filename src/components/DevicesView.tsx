import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Wifi,
  Cable,
  Ban,
} from 'lucide-react';
import type { DeviceRecord, DeviceType, Language } from '../types/netscope';
import { DEVICE_TYPE_LABELS, t } from '../i18n/translations';
import {
  filterAndSortDevices,
  formatRelativeTime,
  formatUsageMb,
  getDeviceDisplayName,
  type DeviceFilterStatus,
  type DeviceSortKey,
} from '../utils/network';
import { DeviceIcon } from './DeviceIcon';

interface DevicesViewProps {
  lang: Language;
  devices: DeviceRecord[];
  demoMode: boolean;
  scanning: boolean;
  onScan: () => void;
  onToggleDemo: (enabled: boolean) => void;
  onSelectDevice: (device: DeviceRecord) => void;
}

export function DevicesView({
  lang,
  devices,
  demoMode,
  scanning,
  onScan,
  onToggleDemo,
  onSelectDevice,
}: DevicesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<DeviceFilterStatus>('all');
  const [typeFilter, setTypeFilter] = useState<DeviceType | 'all'>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<DeviceSortKey>('status');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const owners = useMemo(() => {
    const set = new Set<string>();
    for (const d of devices) {
      if (d.ownerName) set.add(d.ownerName);
    }
    return Array.from(set).sort();
  }, [devices]);

  const filtered = useMemo(
    () =>
      filterAndSortDevices(devices, {
        search,
        statusFilter,
        typeFilter,
        ownerFilter,
        sortBy,
        sortDir,
      }),
    [devices, search, statusFilter, typeFilter, ownerFilter, sortBy, sortDir]
  );

  const statusTabs: Array<{ id: DeviceFilterStatus; ar: string; en: string }> = [
    { id: 'all', ar: 'الكل', en: 'All' },
    { id: 'online', ar: 'متصلة', en: 'Online' },
    { id: 'offline', ar: 'غير متصلة', en: 'Offline' },
    { id: 'unknown', ar: 'غير معروفة', en: 'Unknown' },
    { id: 'trusted', ar: 'موثوقة', en: 'Trusted' },
    { id: 'favorite', ar: 'المفضلة', en: 'Favorites' },
    { id: 'blocked', ar: 'محظورة', en: 'Blocked' },
  ];

  const Chevron = lang === 'ar' ? ChevronLeft : ChevronRight;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'الأجهزة المتصلة والمعروفة', 'Network Devices')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              `إجمالي ${devices.length} جهاز · معروض ${filtered.length} · يعتمد الاكتشاف الكامل على ARP / mDNS / SSDP / NetBIOS / DHCP / Nmap`,
              `${devices.length} total · ${filtered.length} shown · Full discovery uses ARP / mDNS / SSDP / NetBIOS / DHCP / Nmap`
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onScan}
          disabled={scanning}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
          {scanning ? t(lang, 'جارٍ الفحص...', 'Scanning...') : t(lang, 'فحص الأجهزة', 'Scan Devices')}
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#141a23]">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(
              lang,
              'ابحث بالاسم أو صاحب الجهاز أو IP أو MAC أو الشركة المصنعة...',
              'Search by name, owner, IP, MAC, or vendor...'
            )}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pe-4 ps-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100 dark:focus:border-sky-400"
          />
        </div>

        {/* Interactive Status Segmented Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {statusTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[36px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t(lang, tab.ar, tab.en)}
              </button>
            );
          })}
        </div>

        {/* Dropdown Filters & Sort */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label={t(lang, 'تصفية حسب النوع', 'Filter by type')}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DeviceType | 'all')}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200"
          >
            <option value="all">{t(lang, 'جميع الأنواع', 'All Types')}</option>
            {Object.entries(DEVICE_TYPE_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {lang === 'ar' ? label.ar : label.en}
              </option>
            ))}
          </select>

          <select
            aria-label={t(lang, 'تصفية حسب صاحب الجهاز', 'Filter by owner')}
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200"
          >
            <option value="all">{t(lang, 'جميع الأشخاص', 'All Owners')}</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>

          <div className="col-span-2 flex items-center gap-2 sm:ms-auto">
            <select
              aria-label={t(lang, 'ترتيب حسب', 'Sort by')}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as DeviceSortKey)}
              className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 sm:flex-none dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200"
            >
              <option value="status">{t(lang, 'الحالة', 'Status')}</option>
              <option value="name">{t(lang, 'الاسم', 'Name')}</option>
              <option value="type">{t(lang, 'النوع', 'Type')}</option>
              <option value="owner">{t(lang, 'صاحب الجهاز', 'Owner')}</option>
              <option value="usage">{t(lang, 'الاستهلاك', 'Usage')}</option>
              <option value="ping">{t(lang, 'سرعة الاستجابة', 'Ping')}</option>
              <option value="lastSeen">{t(lang, 'آخر ظهور', 'Last Seen')}</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              aria-label={t(lang, 'عكس الترتيب', 'Toggle sort direction')}
              className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {devices.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#141a23]">
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, 'لم يتم اكتشاف أجهزة بعد على هذه الشبكة', 'No devices discovered on this network yet')}
          </p>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {t(
              lang,
              'للحماية، لا يستطيع المتصفح فحص الشبكة المحلية مباشرة. شغّل محرك NetScope المحلي داخل شبكتك لاكتشاف جميع الأجهزة بأسمائها وعناوين MAC، أو فعّل وضع المعاينة لتجربة واجهة إدارة الأجهزة.',
              'For browser security, LAN scanning requires the NetScope Local Engine inside your network. You can also turn on Demo Mode to preview the device management workflow.'
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onScan}
              className="min-h-[42px] rounded-xl bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              {t(lang, 'إعادة المحاولة', 'Try Scan')}
            </button>
            {!demoMode && (
              <button
                type="button"
                onClick={() => onToggleDemo(true)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t(lang, 'معاينة الأجهزة التجريبية', 'Load Demo Preview')}
              </button>
            )}
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#141a23] dark:text-slate-400">
          {t(lang, 'لا توجد أجهزة مطابقة لخيارات البحث والتصفية الحالية.', 'No devices match your current search and filter criteria.')}
        </div>
      ) : (
        /* Responsive Devices List */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#141a23]">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filtered.map((device) => {
              const name = getDeviceDisplayName(device);
              const iconType = device.customIcon || device.deviceType;
              const typeLabel = DEVICE_TYPE_LABELS[iconType] || DEVICE_TYPE_LABELS.unknown;
              const totalUsage =
                device.totalDownloadMb !== null || device.totalUploadMb !== null
                  ? (device.totalDownloadMb ?? 0) + (device.totalUploadMb ?? 0)
                  : null;

              return (
                <li key={device.id}>
                  <button
                    type="button"
                    onClick={() => onSelectDevice(device)}
                    className="flex min-h-[72px] w-full items-center gap-3.5 px-4 py-3 text-start transition hover:bg-slate-50 sm:px-5 dark:hover:bg-slate-800/40"
                  >
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        device.isBlocked
                          ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                          : device.status === 'online'
                            ? 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      <DeviceIcon type={iconType} className="h-5 w-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {name}
                        </span>
                        {device.isFavorite && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />}
                        {device.isBlocked && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                            <Ban className="h-3 w-3" />
                            {t(lang, 'محظور', 'Blocked')}
                          </span>
                        )}
                        {device.trustStatus === 'unknown' && !device.isBlocked && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            {t(lang, 'غير معروف', 'Unknown')}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono text-slate-700 dark:text-slate-300">{device.ip}</span>
                        <span aria-hidden="true">·</span>
                        <span>{lang === 'ar' ? typeLabel.ar : typeLabel.en}</span>
                        {device.ownerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{device.ownerName}</span>
                          </>
                        )}
                        {device.vendor && (
                          <>
                            <span aria-hidden="true" className="hidden sm:inline">·</span>
                            <span className="hidden sm:inline">{device.vendor}</span>
                          </>
                        )}
                        {device.isRandomMac && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t(lang, 'MAC عشوائي', 'Random MAC')}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right-side Metrics (desktop) */}
                    <div className="hidden shrink-0 items-center gap-6 text-end md:flex">
                      <div className="w-20">
                        <div className="flex items-center justify-end gap-1 text-xs text-slate-500 dark:text-slate-400">
                          {device.connectionType === 'wifi' ? (
                            <Wifi className="h-3.5 w-3.5" />
                          ) : device.connectionType === 'ethernet' ? (
                            <Cable className="h-3.5 w-3.5" />
                          ) : null}
                          <span>
                            {device.status === 'online'
                              ? t(lang, 'متصل', 'Online')
                              : t(lang, 'غير متصل', 'Offline')}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {device.pingMs !== null ? `${device.pingMs.toFixed(1)} ms` : formatRelativeTime(device.lastSeen, lang)}
                        </div>
                      </div>
                      <div className="w-24">
                        <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                          {formatUsageMb(totalUsage, lang)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {t(lang, 'إجمالي البيانات', 'Total Usage')}
                        </div>
                      </div>
                    </div>

                    <Chevron className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
