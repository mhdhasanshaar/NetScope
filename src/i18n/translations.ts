import type { DeviceType, Language } from '../types/netscope';

export const DEVICE_TYPE_LABELS: Record<DeviceType, { ar: string; en: string }> = {
  router: { ar: 'راوتر / بوابة', en: 'Router / Gateway' },
  smartphone: { ar: 'هاتف ذكي', en: 'Smartphone' },
  laptop: { ar: 'لابتوب', en: 'Laptop' },
  desktop: { ar: 'حاسوب مكتبي', en: 'Desktop' },
  tablet: { ar: 'جهاز لوحي', en: 'Tablet' },
  tv: { ar: 'تلفاز ذكي', en: 'Smart TV' },
  console: { ar: 'منصة ألعاب', en: 'Game Console' },
  printer: { ar: 'طابعة', en: 'Printer' },
  camera: { ar: 'كاميرا مراقبة', en: 'Camera' },
  iot: { ar: 'إنترنت الأشياء', en: 'IoT Device' },
  server: { ar: 'خادم / NAS', en: 'Server / NAS' },
  unknown: { ar: 'غير معروف', en: 'Unknown' },
};

export const EVENT_TYPE_LABELS: Record<string, { ar: string; en: string }> = {
  device_connected: { ar: 'اتصال جهاز', en: 'Connected' },
  device_disconnected: { ar: 'انقطاع جهاز', en: 'Disconnected' },
  device_new: { ar: 'جهاز جديد', en: 'New Device' },
  device_returned: { ar: 'عودة جهاز معروف', en: 'Known Returned' },
  ip_changed: { ar: 'تغيّر IP', en: 'IP Changed' },
  device_blocked: { ar: 'حظر جهاز', en: 'Blocked' },
  device_unblocked: { ar: 'إلغاء حظر', en: 'Unblocked' },
  speed_limit_changed: { ar: 'تغيير حد السرعة', en: 'Speed Limit' },
  internet_down: { ar: 'انقطاع الإنترنت', en: 'Internet Down' },
  internet_restored: { ar: 'عودة الإنترنت', en: 'Internet Restored' },
  scan_completed: { ar: 'اكتمال الفحص', en: 'Scan Completed' },
};

export const CAPABILITY_LABELS: Record<string, { ar: string; en: string }> = {
  readDevices: { ar: 'قراءة الأجهزة المتصلة', en: 'Read connected devices' },
  readHostnames: { ar: 'جلب أسماء الأجهزة من الراوتر', en: 'Read router hostnames' },
  trafficMonitoring: { ar: 'مراقبة استهلاك كل جهاز', en: 'Per-device traffic monitoring' },
  blockDevice: { ar: 'حظر وإلغاء حظر جهاز', en: 'Block / unblock device' },
  pauseInternet: { ar: 'إيقاف وإعادة الإنترنت لجهاز', en: 'Pause / resume internet' },
  bandwidthLimit: { ar: 'تحديد سرعة التحميل والرفع', en: 'Download / upload speed limits' },
  qosPriority: { ar: 'إدارة الأولوية QoS', en: 'QoS priority' },
  scheduling: { ar: 'جدولة أوقات الإنترنت', en: 'Access scheduling' },
  blockedList: { ar: 'إدارة الأجهزة المحظورة', en: 'Manage blocked list' },
  rebootRouter: { ar: 'إعادة تشغيل الراوتر', en: 'Reboot router' },
};

export const t = (lang: Language, ar: string, en: string): string => (lang === 'ar' ? ar : en);
