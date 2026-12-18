import { useEffect, useState } from 'react';
import { Ban, Check, Pause, Play, Save, ShieldCheck, Star, X } from 'lucide-react';
import type { DeviceRecord, DeviceType, Language, RouterConfigRecord, TrustStatus } from '../types/netscope';
import { DEVICE_TYPE_LABELS, t } from '../i18n/translations';
import { formatDuration, formatRelativeTime, formatUsageMb, getDeviceDisplayName } from '../utils/network';
import { DeviceIcon } from './DeviceIcon';
import { ConfirmDialog } from './ConfirmDialog';

interface DeviceDetailDrawerProps {
  lang: Language;
  device: DeviceRecord | null;
  routerConfig: RouterConfigRecord | null;
  onClose: () => void;
  onSave: (id: string, patch: Partial<DeviceRecord>) => Promise<void>;
}

export function DeviceDetailDrawer({
  lang,
  device,
  routerConfig,
  onClose,
  onSave,
}: DeviceDetailDrawerProps) {
  const [customName, setCustomName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('unknown');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [trustStatus, setTrustStatus] = useState<TrustStatus>('unknown');
  const [isFavorite, setIsFavorite] = useState(false);
  const [downloadLimit, setDownloadLimit] = useState('');
  const [uploadLimit, setUploadLimit] = useState('');
  const [qosPriority, setQosPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'block' | 'pause' | null>(null);

  useEffect(() => {
    if (!device) return;
    setCustomName(device.customName || '');
    setOwnerName(device.ownerName || '');
    setDeviceType(device.customIcon || device.deviceType);
    setCategory(device.category || '');
    setNotes(device.notes || '');
    setTrustStatus(device.trustStatus);
    setIsFavorite(device.isFavorite);
    setDownloadLimit(device.downloadLimitMbps !== null ? String(device.downloadLimitMbps) : '');
    setUploadLimit(device.uploadLimitMbps !== null ? String(device.uploadLimitMbps) : '');
    setQosPriority(device.qosPriority || 'normal');
    setSavedNotice(false);
    setErrorMsg(null);
  }, [device]);

  if (!device) return null;

  const isProtected = device.isCurrentDevice || device.isGateway;
  const routerConnected = routerConfig?.connectionStatus === 'connected';

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setSavedNotice(false);
    try {
      const dl = downloadLimit.trim() === '' ? null : Number(downloadLimit);
      const ul = uploadLimit.trim() === '' ? null : Number(uploadLimit);
      await onSave(device.id, {
        customName: customName.trim() || null,
        ownerName: ownerName.trim() || null,
        deviceType,
        customIcon: deviceType,
        category: category.trim() || null,
        notes: notes.trim() || null,
        trustStatus,
        isFavorite,
        downloadLimitMbps: dl !== null && Number.isFinite(dl) && dl >= 0 ? dl : null,
        uploadLimitMbps: ul !== null && Number.isFinite(ul) && ul >= 0 ? ul : null,
        qosPriority,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBlock = async () => {
    setConfirmAction(null);
    setErrorMsg(null);
    try {
      await onSave(device.id, { isBlocked: !device.isBlocked });
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleTogglePause = async () => {
    setConfirmAction(null);
    setErrorMsg(null);
    try {
      await onSave(device.id, { isPaused: !device.isPaused });
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-detail-title"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-s border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#141a23]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <DeviceIcon type={deviceType} className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 id="device-detail-title" className="truncate text-lg font-bold text-slate-900 dark:text-slate-50">
                {getDeviceDisplayName(device)}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono">{device.ip}</span>
                <span aria-hidden="true">·</span>
                <span>{device.status === 'online' ? t(lang, 'متصل الآن', 'Online') : t(lang, 'غير متصل', 'Offline')}</span>
                {device.isCurrentDevice && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-600 dark:text-sky-400">{t(lang, 'جهازك الحالي', 'This device')}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsFavorite((f) => !f)}
              aria-label={t(lang, 'تبديل المفضلة', 'Toggle favorite')}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Star className={`h-5 w-5 ${isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t(lang, 'إغلاق التفاصيل', 'Close details')}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Discovered Identity Grid */}
          <section>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'بيانات الاكتشاف والاتصال', 'Discovery & Network Identity')}
            </h3>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'اسم الجهاز الأصلي (Hostname)', 'Original Hostname')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">{device.hostname || '—'}</span>
                </dd>
                {device.hostnameSource && (
                  <dd className="text-[11px] text-slate-500">{t(lang, `المصدر: ${device.hostnameSource}`, `Source: ${device.hostnameSource}`)}</dd>
                )}
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'عنوان MAC', 'MAC Address')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">{device.mac || '—'}</span>
                </dd>
                {device.isRandomMac && (
                  <dd className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t(lang, 'عنوان عشوائي خاص — لا يُدمج تلقائياً مع أجهزة أخرى', 'Randomized private MAC — won’t auto-merge')}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'عنوان IP الحالي / السابق', 'Current / Previous IP')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">
                    {device.ip}
                    {device.previousIp && <span className="ms-1.5 text-xs text-slate-500">({device.previousIp})</span>}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'الشركة المصنعة', 'Vendor')}</dt>
                <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">{device.vendor || '—'}</span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'النظام / الموديل', 'OS / Model')}</dt>
                <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">
                    {[device.os, device.model].filter(Boolean).join(' · ') || '—'}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'الاتصال والإشارة', 'Link & Signal')}</dt>
                <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">
                    {device.connectionType === 'wifi'
                      ? `Wi-Fi${device.signalDbm !== null ? ` · ${device.signalDbm} dBm` : ''}`
                      : device.connectionType === 'ethernet'
                        ? 'Ethernet'
                        : '—'}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'أول ظهور / آخر ظهور', 'First / Last Seen')}</dt>
                <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">
                  {formatRelativeTime(device.firstSeen, lang)} / {formatRelativeTime(device.lastSeen, lang)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'مدة الاتصال المرصودة', 'Observed Duration')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  {formatDuration(device.observedDurationSeconds, lang)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'الاستجابة (Ping)', 'Ping Latency')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">
                    {device.pingMs !== null ? `${device.pingMs.toFixed(1)} ms` : '—'}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">{t(lang, 'إجمالي البيانات (تحميل / رفع)', 'Total Data (Down / Up)')}</dt>
                <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                  <span dir="ltr" className="inline-block">
                    {formatUsageMb(device.totalDownloadMb, lang)} / {formatUsageMb(device.totalUploadMb, lang)}
                  </span>
                </dd>
              </div>
            </dl>
            {device.discoveryMethods.length > 0 && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                {t(lang, 'وسائل الاكتشاف:', 'Discovery methods:')}{' '}
                <span className="font-mono uppercase">{device.discoveryMethods.join(' · ')}</span>
              </p>
            )}
          </section>

          {/* Editable User Metadata */}
          <section className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'تخصيص معلومات الجهاز (محفوظة محلياً)', 'Customize Device Metadata (Persisted in SQLite)')}
            </h3>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'اسم مخصص للجهاز', 'Custom Name')}
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={device.hostname || device.ip}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                />
              </label>

              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'صاحب الجهاز', 'Owner Name')}
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder={t(lang, 'مثال: حسن، العائلة...', 'e.g. Hasan, Family...')}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                />
              </label>

              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'نوع وأيقونة الجهاز', 'Device Type & Icon')}
                <select
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value as DeviceType)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                >
                  {Object.entries(DEVICE_TYPE_LABELS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {lang === 'ar' ? label.ar : label.en}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'تصنيف الجهاز', 'Category')}
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder={t(lang, 'مثال: عمل، ترفيه، أمان...', 'e.g. work, media, security...')}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                />
              </label>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'حالة الثقة', 'Trust Status')}
              </span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(['trusted', 'unknown', 'suspicious'] as TrustStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTrustStatus(st)}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition ${
                      trustStatus === st
                        ? st === 'trusted'
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : st === 'suspicious'
                            ? 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-400'
                            : 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {st === 'trusted' && <ShieldCheck className="h-3.5 w-3.5" />}
                    {st === 'trusted'
                      ? t(lang, 'موثوق', 'Trusted')
                      : st === 'unknown'
                        ? t(lang, 'غير معروف', 'Unknown')
                        : t(lang, 'مشبوه', 'Suspicious')}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'ملاحظات', 'Notes')}
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t(lang, 'أضف ملاحظة حول مكان الجهاز أو استخدامه...', 'Add notes about device location or usage...')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
          </section>

          {/* Router Control Policies */}
          <section className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t(lang, 'التحكم عبر الراوتر وحدود السرعة', 'Router Control & Speed Limits')}
              </h3>
              {!routerConnected && !device.isDemo && (
                <p className="mt-1 text-xs leading-relaxed text-amber-600 dark:text-amber-400">
                  {t(
                    lang,
                    'الراوتر غير متصل حالياً عبر المحرك المحلي. ستُحفظ التفضيلات محلياً ولن تُطبّق على الشبكة الفعلية إلا بعد تفعيل تكامل راوتر داعم.',
                    'No router adapter is currently connected. Limits are saved locally and require a compatible router integration to enforce.'
                  )}
                </p>
              )}
              {isProtected && (
                <p className="mt-1 text-xs text-sky-600 dark:text-sky-400">
                  {t(
                    lang,
                    'حماية فعّالة: لا يمكن حظر جهازك الحالي أو البوابة الافتراضية لتجنب قطع الوصول.',
                    'Safeguard active: your current device and the network gateway cannot be blocked.'
                  )}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'حد التحميل (Mbps)', 'Down Limit')}
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={downloadLimit}
                  onChange={(e) => setDownloadLimit(e.target.value)}
                  placeholder="∞"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'حد الرفع (Mbps)', 'Up Limit')}
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={uploadLimit}
                  onChange={(e) => setUploadLimit(e.target.value)}
                  placeholder="∞"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'الأولوية QoS', 'QoS Priority')}
                <select
                  value={qosPriority}
                  onChange={(e) => setQosPriority(e.target.value as 'low' | 'normal' | 'high')}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
                >
                  <option value="low">{t(lang, 'منخفضة', 'Low')}</option>
                  <option value="normal">{t(lang, 'عادية', 'Normal')}</option>
                  <option value="high">{t(lang, 'عالية', 'High')}</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isProtected}
                onClick={() => (device.isPaused ? void handleTogglePause() : setConfirmAction('pause'))}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {device.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {device.isPaused ? t(lang, 'استئناف الإنترنت', 'Resume Internet') : t(lang, 'إيقاف الإنترنت مؤقتاً', 'Pause Internet')}
              </button>

              <button
                type="button"
                disabled={isProtected}
                onClick={() => (device.isBlocked ? void handleToggleBlock() : setConfirmAction('block'))}
                className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  device.isBlocked
                    ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400'
                    : 'bg-red-600 text-white hover:bg-red-700'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                {device.isBlocked ? t(lang, 'إلغاء الحظر', 'Unblock Device') : t(lang, 'حظر الجهاز', 'Block Device')}
              </button>
            </div>
          </section>

          {errorMsg && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer Save Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-[#0c1017]/80">
          <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {savedNotice && (
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5" />
                {t(lang, 'تم حفظ التعديلات في قاعدة البيانات', 'Saved to SQLite database')}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? t(lang, 'جارٍ الحفظ...', 'Saving...') : t(lang, 'حفظ التعديلات', 'Save Changes')}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction === 'block'}
        lang={lang}
        destructive
        title={t(lang, 'تأكيد حظر الجهاز', 'Confirm Device Block')}
        description={t(
          lang,
          `هل تريد بالتأكيد حظر "${getDeviceDisplayName(device)}" عن الشبكة؟${routerConnected ? '' : ' (سيتم حفظ الحالة لحين ربط راوتر داعم.)'}`,
          `Are you sure you want to block "${getDeviceDisplayName(device)}"?${routerConnected ? '' : ' (Saved locally until a compatible router is linked.)'}`
        )}
        confirmLabel={t(lang, 'نعم، احظر الجهاز', 'Yes, Block')}
        onConfirm={() => void handleToggleBlock()}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        open={confirmAction === 'pause'}
        lang={lang}
        title={t(lang, 'تأكيد إيقاف الإنترنت مؤقتاً', 'Confirm Pause Internet')}
        description={t(
          lang,
          `سيؤدي هذا الإجراء إلى قطع الوصول للإنترنت عن "${getDeviceDisplayName(device)}" حتى تقوم باستئنافه.`,
          `This will pause internet access for "${getDeviceDisplayName(device)}" until resumed.`
        )}
        confirmLabel={t(lang, 'إيقاف مؤقت', 'Pause')}
        onConfirm={() => void handleTogglePause()}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
