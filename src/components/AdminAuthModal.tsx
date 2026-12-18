import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import type { AuthStatus, Language } from '../types/netscope';
import { t } from '../i18n/translations';
import { api } from '../services/api';

interface AdminAuthModalProps {
  open: boolean;
  lang: Language;
  authStatus: AuthStatus;
  onSuccess: (next: AuthStatus) => void;
  onClose: () => void;
}

export function AdminAuthModal({ open, lang, authStatus, onSuccess, onClose }: AdminAuthModalProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isSetup = !authStatus.claimed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (passcode.length < 6) {
      setError(t(lang, 'يجب أن يتكون رمز المرور من 6 أحرف على الأقل.', 'Passcode must be at least 6 characters.'));
      return;
    }
    if (isSetup && passcode !== confirmPasscode) {
      setError(t(lang, 'كلمتا المرور غير متطابقتين.', 'Passcodes do not match.'));
      return;
    }

    setSubmitting(true);
    try {
      const next = isSetup ? await api.claimAdminPasscode(passcode) : await api.loginAdmin(passcode);
      setPasscode('');
      setConfirmPasscode('');
      onSuccess(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#141a23] dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              {isSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="admin-auth-title" className="text-base font-bold">
                {isSetup
                  ? t(lang, 'إنشاء رمز مرور المسؤول المحلي', 'Set Local Admin Passcode')
                  : t(lang, 'تأكيد صلاحية المسؤول', 'Unlock Admin Controls')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isSetup
                  ? t(
                      lang,
                      'يُحفظ مشفّراً بخوارزمية scrypt لحماية أوامر الراوتر وبيانات الدخول ومنع تنفيذها بدون إذنك.',
                      'Hashed with scrypt to protect router credentials, sync/reboot, and device blocking.'
                    )
                  : t(
                      lang,
                      'أدخل رمز المرور لتفعيل جلسة آمنة محمية برمز CSRF في الذاكرة فقط.',
                      'Enter your passcode to start an in-memory session protected by a CSRF token.'
                    )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'إغلاق', 'Close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
            {isSetup ? t(lang, 'رمز المرور الجديد (6+ أحرف)', 'New Passcode (6+ chars)') : t(lang, 'رمز مرور المسؤول', 'Admin Passcode')}
            <input
              type="password"
              autoFocus
              required
              minLength={6}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
            />
          </label>

          {isSetup && (
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              {t(lang, 'تأكيد رمز المرور', 'Confirm Passcode')}
              <input
                type="password"
                required
                minLength={6}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                autoComplete="new-password"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#0c1017] dark:text-slate-100"
              />
            </label>
          )}

          {error && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {t(lang, 'إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {submitting
                ? t(lang, 'جارٍ التحقق...', 'Verifying...')
                : isSetup
                  ? t(lang, 'حفظ وتأمين', 'Save & Lock')
                  : t(lang, 'فتح الجلسة', 'Unlock')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
