import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Gauge, Play, RefreshCw } from 'lucide-react';
import type { Language, SpeedTestRecord } from '../types/netscope';
import { t } from '../i18n/translations';
import { calculateJitterMs, calculateThroughputMbps, formatRelativeTime } from '../utils/network';
import { api } from '../services/api';

interface SpeedTestViewProps {
  lang: Language;
  networkId: string;
  history: SpeedTestRecord[];
  engineAvailable?: boolean;
  onSaved: (record: SpeedTestRecord) => void;
}

type TestPhase = 'idle' | 'ping' | 'download' | 'upload' | 'saving' | 'done' | 'error';

export function SpeedTestView({ lang, networkId, history, engineAvailable = true, onSaved }: SpeedTestViewProps) {
  const [phase, setPhase] = useState<TestPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [jitterMs, setJitterMs] = useState<number | null>(null);
  const [packetLossPct, setPacketLossPct] = useState<number | null>(null);
  const [downloadMbps, setDownloadMbps] = useState<number | null>(null);
  const [uploadMbps, setUploadMbps] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<'day' | 'week' | 'month'>('week');

  const isRunning = phase === 'ping' || phase === 'download' || phase === 'upload' || phase === 'saving';

  const runRealSpeedTest = async () => {
    if (!engineAvailable) {
      setErrorMsg(
        t(
          lang,
          'اختبار السرعة المباشر يحتاج إلى خادم NetScope المحلي (/api/speedtest). في الاستضافة الثابتة (مثل Vercel) لا تتوفر نقاط القياس.',
          'Live speed testing requires the NetScope Local Engine (/api/speedtest). Static hosts like Vercel do not include these endpoints.'
        )
      );
      setPhase('error');
      return;
    }
    setErrorMsg(null);
    setPhase('ping');
    setProgress(5);
    setCurrentSpeed(0);
    setPingMs(null);
    setJitterMs(null);
    setPacketLossPct(null);
    setDownloadMbps(null);
    setUploadMbps(null);

    try {
      // 1. Real Latency & Jitter Probes (8 sequential HTTP probes)
      const rtts: number[] = [];
      let failedProbes = 0;
      const probeCount = 8;

      for (let i = 0; i < probeCount; i++) {
        const t0 = performance.now();
        try {
          const resp = await fetch(`/api/speedtest/ping?i=${i}&t=${Date.now()}`, { cache: 'no-store' });
          if (!resp.ok) throw new Error('probe failed');
          await resp.json();
          rtts.push(performance.now() - t0);
        } catch {
          failedProbes++;
        }
        setProgress(5 + Math.round(((i + 1) / probeCount) * 20));
      }

      if (rtts.length === 0) {
        throw new Error(t(lang, 'تعذر قياس الاستجابة من الخادم.', 'Failed to measure ping against server.'));
      }

      const avgPing = Number((rtts.reduce((a, b) => a + b, 0) / rtts.length).toFixed(2));
      const jitter = calculateJitterMs(rtts);
      const loss = Number(((failedProbes / probeCount) * 100).toFixed(1));
      setPingMs(avgPing);
      setJitterMs(jitter);
      setPacketLossPct(loss);

      // 2. Real Streaming Download Test (6 MB payload from /api/speedtest/download)
      setPhase('download');
      const dlStart = performance.now();
      const dlBytesTarget = 6 * 1024 * 1024;
      const dlResp = await fetch(`/api/speedtest/download?bytes=${dlBytesTarget}&t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!dlResp.ok || !dlResp.body) {
        throw new Error(t(lang, 'تعذر بدء اختبار التحميل.', 'Download endpoint failed.'));
      }
      const reader = dlResp.body.getReader();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          const elapsed = Math.max(1, performance.now() - dlStart);
          const instant = calculateThroughputMbps(received, elapsed);
          setCurrentSpeed(instant);
          setProgress(25 + Math.min(35, Math.round((received / dlBytesTarget) * 35)));
        }
      }
      const finalDl = calculateThroughputMbps(received, Math.max(1, performance.now() - dlStart));
      setDownloadMbps(finalDl);

      // 3. Real Upload Test (2 MB binary payload to /api/speedtest/upload)
      setPhase('upload');
      const ulSize = 2 * 1024 * 1024;
      const payload = new Uint8Array(ulSize);
      const ulStart = performance.now();
      const ulResp = await fetch(`/api/speedtest/upload?t=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: payload,
      });
      if (!ulResp.ok) {
        throw new Error(t(lang, 'تعذر تنفيذ اختبار الرفع.', 'Upload endpoint failed.'));
      }
      const ulElapsed = Math.max(1, performance.now() - ulStart);
      const finalUl = calculateThroughputMbps(ulSize, ulElapsed);
      setCurrentSpeed(finalUl);
      setUploadMbps(finalUl);
      setProgress(90);

      // 4. Persist to SQLite
      setPhase('saving');
      const saved = await api.saveSpeedTest(networkId, {
        downloadMbps: finalDl,
        uploadMbps: finalUl,
        pingMs: avgPing,
        jitterMs: jitter,
        packetLossPct: loss,
        source: 'browser_to_server',
        serverLabel: t(lang, 'متصفح الهاتف ← خادم المحرك', 'Device Browser → Engine Server'),
      });
      onSaved(saved);
      setProgress(100);
      setPhase('done');
    } catch (err) {
      setErrorMsg((err as Error).message);
      setPhase('error');
    }
  };

  // Filtered trend data for SVG chart
  const trendData = useMemo(() => {
    const now = Date.now();
    const maxAge =
      chartRange === 'day' ? 86_400_000 : chartRange === 'week' ? 7 * 86_400_000 : 30 * 86_400_000;
    const filtered = history.filter((h) => now - Date.parse(h.timestamp) <= maxAge);
    const list = filtered.length > 0 ? filtered : history.slice(0, 12);
    return [...list].reverse();
  }, [history, chartRange]);

  const maxChartVal = Math.max(50, ...trendData.flatMap((d) => [d.downloadMbps, d.uploadMbps]));
  const gaugeMax = Math.max(100, Math.ceil((Math.max(currentSpeed, downloadMbps ?? 0) * 1.2) / 50) * 50);
  const gaugeFraction = Math.min(1, currentSpeed / gaugeMax);
  const arcLen = 283; // half-circle approximation
  const arcOffset = arcLen - arcLen * gaugeFraction;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-50">
            {t(lang, 'اختبار سرعة الإنترنت', 'Internet Speed Test')}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t(
              lang,
              'يتم تنفيذ قياس حقيقي (Ping / Download / Upload) من متصفح جهازك إلى نقطة اختبار محرك NetScope، وليس نتائج عشوائية.',
              'Runs a live HTTP throughput test (Ping / Download / Upload) from your device browser to the NetScope Engine endpoint—never simulated.'
            )}
          </p>
        </div>
        <span className="text-xs font-medium text-sky-600 dark:text-sky-400">
          {t(lang, 'المسار: جهازك ← خادم المحرك', 'Path: Your Device → Engine Server')}
        </span>
      </div>

      {/* Main Gauge Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-[#141a23]">
        <div className="mx-auto max-w-xs">
          <svg viewBox="0 0 220 130" className="w-full" aria-label={t(lang, 'مقياس السرعة', 'Speedometer gauge')}>
            <path
              d="M 20 110 A 90 90 0 0 1 200 110"
              fill="none"
              stroke="currentColor"
              strokeWidth="14"
              strokeLinecap="round"
              className="text-slate-200 dark:text-slate-800"
            />
            <path
              d="M 20 110 A 90 90 0 0 1 200 110"
              fill="none"
              stroke="currentColor"
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={arcLen}
              strokeDashoffset={arcOffset}
              className={`transition-all duration-150 ${
                phase === 'upload' ? 'text-emerald-500' : 'text-sky-500'
              }`}
            />
            <text
              x="110"
              y="88"
              textAnchor="middle"
              className="fill-slate-900 font-mono text-3xl font-bold dark:fill-slate-50"
            >
              {currentSpeed > 0 ? currentSpeed.toFixed(1) : downloadMbps !== null ? downloadMbps.toFixed(1) : '0.0'}
            </text>
            <text x="110" y="108" textAnchor="middle" className="fill-slate-500 text-[11px] font-medium">
              Mbps · {phase === 'ping' ? 'Ping' : phase === 'download' ? 'Download' : phase === 'upload' ? 'Upload' : t(lang, 'جاهز', 'Ready')}
            </text>
          </svg>
        </div>

        {/* Progress Bar */}
        {isRunning && (
          <div className="mx-auto mt-2 max-w-sm">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {phase === 'ping' && t(lang, 'جارٍ قياس Ping و Jitter وفقد الحزم...', 'Measuring ping, jitter, and packet loss...')}
              {phase === 'download' && t(lang, 'جارٍ قياس سرعة التحميل الفعلية...', 'Measuring real download throughput...')}
              {phase === 'upload' && t(lang, 'جارٍ قياس سرعة الرفع الفعلية...', 'Measuring real upload throughput...')}
              {phase === 'saving' && t(lang, 'جارٍ حفظ النتيجة في قاعدة البيانات...', 'Saving result to SQLite...')}
            </p>
          </div>
        )}

        {errorMsg && (
          <p className="mx-auto mt-3 max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
            {errorMsg}
          </p>
        )}

        <div className="mt-6">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void runRealSpeedTest()}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-sky-600 px-8 py-3 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60"
          >
            {isRunning ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {isRunning
              ? t(lang, 'الاختبار قيد التنفيذ...', 'Testing...')
              : t(lang, 'بدء اختبار السرعة الحقيقي', 'Start Live Speed Test')}
          </button>
        </div>

        {/* Metrics Row */}
        <dl className="mt-8 grid grid-cols-2 gap-4 border-t border-slate-100 pt-6 sm:grid-cols-5 dark:border-slate-800">
          <div>
            <dt className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
              <ArrowDown className="h-3.5 w-3.5 text-sky-500" />
              {t(lang, 'التحميل', 'Download')}
            </dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
              <span dir="ltr" className="inline-block">{downloadMbps !== null ? `${downloadMbps.toFixed(1)} Mbps` : '—'}</span>
            </dd>
          </div>
          <div>
            <dt className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
              <ArrowUp className="h-3.5 w-3.5 text-emerald-500" />
              {t(lang, 'الرفع', 'Upload')}
            </dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
              <span dir="ltr" className="inline-block">{uploadMbps !== null ? `${uploadMbps.toFixed(1)} Mbps` : '—'}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Ping</dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
              <span dir="ltr" className="inline-block">{pingMs !== null ? `${pingMs.toFixed(1)} ms` : '—'}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Jitter</dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
              <span dir="ltr" className="inline-block">{jitterMs !== null ? `${jitterMs.toFixed(1)} ms` : '—'}</span>
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'فقد الحزم', 'Packet Loss')}</dt>
            <dd className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
              <span dir="ltr" className="inline-block">{packetLossPct !== null ? `${packetLossPct.toFixed(1)}%` : '—'}</span>
            </dd>
          </div>
        </dl>
      </section>

      {/* Trend Chart */}
      {trendData.length > 1 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#141a23]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t(lang, 'مقارنة السرعة عبر الزمن', 'Speed History Trend')}
            </h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-[#0c1017]">
              {(['day', 'week', 'month'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setChartRange(r)}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    chartRange === r
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1d2633] dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {r === 'day' ? t(lang, 'يومي', 'Daily') : r === 'week' ? t(lang, 'أسبوعي', 'Weekly') : t(lang, 'شهري', 'Monthly')}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <svg viewBox="0 0 600 180" className="h-44 w-full min-w-[360px]">
              {[0, 0.5, 1].map((f) => {
                const y = 150 - f * 125;
                return (
                  <g key={f}>
                    <line x1="36" y1={y} x2="585" y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
                    <text x="0" y={y + 4} className="fill-slate-400 font-mono text-[10px]">
                      {Math.round(maxChartVal * f)}
                    </text>
                  </g>
                );
              })}
              {/* Download polyline */}
              <polyline
                fill="none"
                stroke="#0ea5e9"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={trendData
                  .map((d, i) => {
                    const x = 40 + (i / Math.max(1, trendData.length - 1)) * 540;
                    const y = 150 - (d.downloadMbps / maxChartVal) * 125;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
              {/* Upload polyline */}
              <polyline
                fill="none"
                stroke="#10b981"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={trendData
                  .map((d, i) => {
                    const x = 40 + (i / Math.max(1, trendData.length - 1)) * 540;
                    const y = 150 - (d.uploadMbps / maxChartVal) * 125;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
            </svg>
          </div>
          <div className="mt-2 flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-sm bg-sky-500" />
              {t(lang, 'التحميل (Mbps)', 'Download (Mbps)')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-sm bg-emerald-500" />
              {t(lang, 'الرفع (Mbps)', 'Upload (Mbps)')}
            </span>
          </div>
        </section>
      )}

      {/* History Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#141a23]">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t(lang, 'سجل الاختبارات السابقة', 'Saved Speed Test History')}
          </h2>
        </div>

        {history.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <Gauge className="h-6 w-6 text-slate-400" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t(lang, 'لا توجد اختبارات محفوظة لهذه الشبكة بعد.', 'No speed tests saved for this network yet.')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-100 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 text-start font-medium">{t(lang, 'الوقت', 'Time')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t(lang, 'تحميل', 'Download')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t(lang, 'رفع', 'Upload')}</th>
                  <th className="px-4 py-3 text-end font-medium">Ping</th>
                  <th className="px-4 py-3 text-end font-medium">Jitter</th>
                  <th className="px-5 py-3 text-start font-medium">{t(lang, 'المصدر', 'Source')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {history.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                      {formatRelativeTime(row.timestamp, lang)}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold text-sky-600 whitespace-nowrap dark:text-sky-400">
                      {row.downloadMbps.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold text-emerald-600 whitespace-nowrap dark:text-emerald-400">
                      {row.uploadMbps.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-end font-mono text-xs whitespace-nowrap">{row.pingMs.toFixed(1)} ms</td>
                    <td className="px-4 py-3 text-end font-mono text-xs whitespace-nowrap">{row.jitterMs.toFixed(1)} ms</td>
                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                      {row.source === 'demo' ? t(lang, 'معاينة (Demo)', 'Demo') : row.serverLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
