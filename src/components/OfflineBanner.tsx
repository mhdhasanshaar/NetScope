import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { Language } from '../types/netscope';
import { t } from '../i18n/translations';

export function OfflineBanner({ lang }: { lang: Language }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 start-4 end-4 z-50 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500 px-4 py-2.5 text-sm font-medium text-white shadow-lg lg:bottom-4 lg:start-auto lg:end-4 lg:max-w-sm"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>{t(lang, 'وضع عدم الاتصال — يتم عرض البيانات المخزنة مؤقتاً.', 'Offline Mode — Showing cached data.')}</span>
    </div>
  );
}
