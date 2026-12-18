import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types/netscope';
import { t } from '../i18n/translations';

export function PWAInstallButton({ lang }: { lang: Language }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
        {t(lang, 'مثبّت كتطبيق مستقل على جهازك', 'Installed as a standalone app')}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-700 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        {t(lang, 'تثبيت NetScope كتطبيق', 'Install NetScope App')}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#141a23]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isIOS
                  ? t(lang, 'التثبيت على iPhone / iPad', 'Install on iPhone / iPad')
                  : t(lang, 'تثبيت تطبيق الويب (PWA)', 'Install Web App (PWA)')}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={t(lang, 'إغلاق', 'Close')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                <li className="flex items-center gap-2">
                  <Share className="h-4 w-4 shrink-0 text-sky-500" />
                  <span>{t(lang, '1. اضغط على زر المشاركة في شريط Safari.', '1. Tap the Share button in Safari.')}</span>
                </li>
                <li>{t(lang, '2. مرّر للأسفل واختر «إضافة إلى الشاشة الرئيسية».', '2. Scroll down and select "Add to Home Screen".')}</li>
                <li>{t(lang, '3. اضغط «إضافة» ليظهر NetScope كتطبيق مستقل.', '3. Tap "Add" to launch NetScope standalone.')}</li>
              </ol>
            ) : (
              <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {t(
                  lang,
                  'افتح قائمة المتصفح (Chrome / Edge / Samsung Internet) واختر «تثبيت التطبيق» أو «الإضافة إلى الشاشة الرئيسية». يتوفر الزر التلقائي عند فتح التطبيق عبر HTTPS.',
                  'Open your browser menu (Chrome / Edge / Samsung Internet) and choose "Install app" or "Add to Home screen". Automatic install prompts appear over HTTPS.'
                )}
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[40px] w-full rounded-xl bg-slate-100 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {t(lang, 'حسناً', 'Got it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
