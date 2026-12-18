import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import type { DiscoveredRouterCandidate, DiscoveryMethodStatus, EngineStatus } from '../src/types/netscope';
import { DB_PATH } from './db';
import { isPrivateLanHost, probeDlinkDevice } from './dlinkAdapter';

const execFileAsync = promisify(execFile);

const startedAt = Date.now();

async function commandExists(cmd: string): Promise<boolean> {
  try {
    await execFileAsync('which', [cmd], { timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

export function getLocalInterfaces(): EngineStatus['detectedInterfaces'] {
  const ifaces = os.networkInterfaces();
  const result: EngineStatus['detectedInterfaces'] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue;
    for (const entry of list) {
      if (entry.family === 'IPv4' && !entry.internal) {
        result.push({
          name,
          ip: entry.address,
          mac: entry.mac || '00:00:00:00:00:00',
          netmask: entry.netmask,
          cidr: entry.cidr ?? null,
        });
      }
    }
  }
  return result;
}

export async function detectDefaultGateway(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('ip', ['route', 'show', 'default'], { timeout: 2000 });
    const match = stdout.match(/default via (\d{1,3}(?:\.\d{1,3}){3})/);
    if (match) return match[1];
  } catch {
    // Fallback for Android Termux / environments where `ip` command is restricted
  }
  try {
    const raw = fs.readFileSync('/proc/net/route', 'utf8');
    const lines = raw.trim().split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 3 && cols[1] === '00000000' && /^[0-9A-Fa-f]{8}$/.test(cols[2]) && cols[2] !== '00000000') {
        const hex = cols[2];
        const octets = [
          parseInt(hex.slice(6, 8), 16),
          parseInt(hex.slice(4, 6), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(0, 2), 16),
        ];
        return octets.join('.');
      }
    }
  } catch {
    // /proc/net/route unavailable or unreadable
  }
  return null;
}

export async function autoDiscoverRouters(): Promise<{
  gateway: string | null;
  isolated: boolean;
  candidates: DiscoveredRouterCandidate[];
  noteAr: string;
  noteEn: string;
}> {
  const gateway = await detectDefaultGateway();
  const interfaces = getLocalInterfaces();
  const hasLanInterface = interfaces.some((i) => isPrivateLanHost(i.ip));

  const targets = Array.from(
    new Set(
      [gateway, '192.168.0.1', '192.168.1.1', '192.168.100.1']
        .filter((ip): ip is string => Boolean(ip) && isPrivateLanHost(ip!))
    )
  );

  const probes = await Promise.all(
    targets.map(async (host): Promise<DiscoveredRouterCandidate> => {
      const result = await probeDlinkDevice(host, 80);
      return {
        host: result.host,
        port: result.port,
        reachable: result.reachable,
        isDlink: result.isDlink,
        protocol: result.protocol,
        model: result.model,
        firmwareVersion: result.firmwareVersion,
        vendorName: result.vendorName,
        capabilities: result.capabilities,
        error: result.error,
      };
    })
  );

  const reachableCount = probes.filter((p) => p.reachable).length;
  const isolated = !hasLanInterface && reachableCount === 0;

  return {
    gateway,
    isolated,
    candidates: probes,
    noteAr: reachableCount > 0
      ? `تم العثور على ${reachableCount} جهاز بوابة مستجيب على الشبكة المحلية.`
      : isolated
        ? 'بيئة التشغيل الحالية معزولة عن شبكتك المنزلية، لذا لا يمكنها الوصول إلى عنوان 192.168.0.1 أو 192.168.1.1. شغّل المحرك عبر Termux على هاتفك أو جهاز على نفس شبكة Wi-Fi لاكتشاف راوتر D-Link تلقائياً.'
        : 'لم يستجب أي راوتر على العناوين الافتراضية. أدخل عنوان IP يدوياً (مثل 192.168.0.1).',
    noteEn: reachableCount > 0
      ? `Found ${reachableCount} responding gateway device(s) on your LAN.`
      : isolated
        ? 'This runtime is isolated from your home LAN and cannot reach 192.168.0.1 or 192.168.1.1. Run the engine via Termux on your phone or a device on the same Wi-Fi to auto-detect your D-Link router.'
        : 'No router responded on default gateway addresses. Enter your router IP manually (e.g. 192.168.0.1).',
  };
}

export interface ParsedArpEntry {
  ip: string;
  mac: string;
  iface: string | null;
}

export function parseArpOutput(stdout: string): ParsedArpEntry[] {
  const entries: ParsedArpEntry[] = [];
  const seen = new Set<string>();
  const lines = stdout.split('\n');
  for (const line of lines) {
    // Matches `ip neigh show` or `arp -an`
    const ipMatch = line.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
    const macMatch = line.match(/([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})/);
    if (!ipMatch || !macMatch) continue;
    const ip = ipMatch[1];
    const mac = macMatch[1].toUpperCase();
    if (mac === '00:00:00:00:00:00' || mac === 'FF:FF:FF:FF:FF:FF') continue;
    const key = `${ip}|${mac}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const devMatch = line.match(/\bdev\s+([a-zA-Z0-9._-]+)/);
    entries.push({ ip, mac, iface: devMatch ? devMatch[1] : null });
  }
  return entries;
}

export function isRandomMacAddress(mac: string | null | undefined): boolean {
  if (!mac) return false;
  const cleaned = mac.replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length < 2) return false;
  const firstByte = parseInt(cleaned.slice(0, 2), 16);
  // Locally administered bit (bit 1 = 0x02) indicates randomized/private MAC
  return (firstByte & 0x02) === 0x02;
}

export async function runLocalArpScan(): Promise<{
  entries: ParsedArpEntry[];
  methodsUsed: string[];
  noteAr: string;
  noteEn: string;
}> {
  const methodsUsed: string[] = [];
  const entries: ParsedArpEntry[] = [];

  try {
    const { stdout } = await execFileAsync('ip', ['neigh', 'show'], { timeout: 3000 });
    const parsed = parseArpOutput(stdout);
    entries.push(...parsed);
    if (parsed.length > 0) methodsUsed.push('arp');
  } catch {
    try {
      const { stdout } = await execFileAsync('arp', ['-an'], { timeout: 3000 });
      const parsed = parseArpOutput(stdout);
      entries.push(...parsed);
      if (parsed.length > 0) methodsUsed.push('arp');
    } catch {
      // Neither `ip neigh` nor `arp` available or permitted in this environment
    }
  }

  return {
    entries,
    methodsUsed,
    noteAr:
      entries.length > 0
        ? `تمت قراءة ${entries.length} إدخال من جدول الجوار (ARP) في نظام المضيف.`
        : 'بيئة الاستضافة الحالية معزولة ولا تكشف أجهزة شبكتك المنزلية عبر ARP. ثبّت محرك NetScope المحلي على جهازك أو Raspberry Pi لاكتشاف جميع الأجهزة.',
    noteEn:
      entries.length > 0
        ? `Read ${entries.length} neighbor entries from the host ARP table.`
        : 'This host environment is isolated from your home LAN. Run the NetScope Local Engine on a LAN device or Raspberry Pi to discover all devices.',
  };
}

export async function probeDiscoveryMethods(routerConnected: boolean): Promise<DiscoveryMethodStatus[]> {
  const [hasIp, hasArp, hasNmap, hasAvahi] = await Promise.all([
    commandExists('ip'),
    commandExists('arp'),
    commandExists('nmap'),
    commandExists('avahi-browse'),
  ]);

  return [
    {
      id: 'arp',
      label: 'ARP / Neighbor Table',
      available: hasIp || hasArp,
      reasonAr: hasIp || hasArp ? 'الأمر متاح على نظام تشغيل المحرك.' : 'يتطلب تشغيل المحرك المحلي بصلاحيات الشبكة.',
      reasonEn: hasIp || hasArp ? 'Available on the engine host OS.' : 'Requires running the local engine with LAN access.',
    },
    {
      id: 'dns',
      label: 'Reverse DNS / PTR',
      available: true,
      reasonAr: 'مدعوم عبر محلل DNS القياسي في Node.js.',
      reasonEn: 'Supported via standard Node.js DNS resolver.',
    },
    {
      id: 'mdns',
      label: 'mDNS / Bonjour',
      available: hasAvahi,
      reasonAr: hasAvahi ? 'متاح لاكتشاف أجهزة Apple والطابعات الذكية.' : 'يتطلب حزمة avahi-utils على المحرك المحلي.',
      reasonEn: hasAvahi ? 'Available for Apple and smart printer discovery.' : 'Requires avahi-utils on the local engine host.',
    },
    {
      id: 'ssdp',
      label: 'SSDP / UPnP',
      available: false,
      reasonAr: 'يتطلب صلاحية multicast UDP على الشبكة المحلية.',
      reasonEn: 'Requires multicast UDP access on the physical LAN.',
    },
    {
      id: 'netbios',
      label: 'NetBIOS',
      available: false,
      reasonAr: 'يتطلب nmblookup على المحرك المحلي لاكتشاف أسماء Windows/NAS.',
      reasonEn: 'Requires nmblookup on the local engine for Windows/NAS names.',
    },
    {
      id: 'dhcp',
      label: 'DHCP Leases',
      available: routerConnected,
      reasonAr: routerConnected ? 'متصل بمصدر الراوتر.' : 'يتوفر بعد ربط راوتر يدعم قراءة DHCP.',
      reasonEn: routerConnected ? 'Connected to router lease source.' : 'Available after connecting a supported router.',
    },
    {
      id: 'nmap',
      label: 'Nmap Host Probe',
      available: hasNmap,
      reasonAr: hasNmap ? 'أداة Nmap مثبتة على المضيف.' : 'اختياري؛ يُثبت على المحرك المحلي لزيادة دقة اكتشاف الأنظمة.',
      reasonEn: hasNmap ? 'Nmap binary installed on host.' : 'Optional; install on local engine for deeper OS detection.',
    },
    {
      id: 'router_api',
      label: 'Router API',
      available: routerConnected,
      reasonAr: routerConnected ? 'تكامل الراوتر نشط.' : 'غير مرتبط بعد — راجع تبويب الراوتر.',
      reasonEn: routerConnected ? 'Router adapter connected.' : 'Not linked yet — configure in Routers tab.',
    },
  ];
}

export async function getEngineStatusSnapshot(routerConnected: boolean, wsConnectedCount: number): Promise<EngineStatus> {
  const interfaces = getLocalInterfaces();
  const [gateway, methods] = await Promise.all([
    detectDefaultGateway(),
    probeDiscoveryMethods(routerConnected),
  ]);

  const lanInterfaces = interfaces.filter(
    (i) =>
      i.ip.startsWith('192.168.') ||
      i.ip.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(i.ip)
  );
  const isLocalLan = lanInterfaces.length > 0;

  return {
    mode: isLocalLan ? 'local_engine' : 'server_bridge',
    connected: true,
    wsConnected: wsConnectedCount > 0,
    version: '1.0.0',
    hostOs: `${os.platform()} ${os.release()}`,
    hostname: os.hostname(),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    detectedInterfaces: isLocalLan ? lanInterfaces : [],
    detectedGateway: gateway,
    publicIp: null,
    discoveryMethods: methods,
    databasePath: DB_PATH,
    trafficSourceAvailable: routerConnected,
    canRunRawScan: isLocalLan && methods.some((m) => m.id === 'arp' && m.available),
    requiresElevationNoteAr:
      'المتصفح وتطبيق PWA لا يستطيعان قراءة عناوين MAC أو جدول ARP أو حركة بيانات الأجهزة الأخرى مباشرة. للحصول على مسح حقيقي كامل ومراقبة مستمرة في الخلفية، شغّل محرك NetScope المحلي على جهاز داخل شبكتك المنزلية.',
    requiresElevationNoteEn:
      'Browsers and PWAs cannot read LAN MAC addresses, ARP tables, or other devices’ traffic directly. Run the NetScope Local Engine on a host inside your LAN for full live discovery and background logging.',
  };
}
