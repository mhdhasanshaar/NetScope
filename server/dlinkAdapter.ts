import crypto from 'node:crypto';
import type { DeviceType, RouterCapabilities } from '../src/types/netscope';

export interface DlinkProbeResult {
  reachable: boolean;
  isDlink: boolean;
  protocol: 'hnap' | 'http_legacy' | 'none';
  host: string;
  port: number;
  model: string | null;
  firmwareVersion: string | null;
  vendorName: string | null;
  soapActions: string[];
  capabilities: RouterCapabilities;
  error: string | null;
}

export interface DlinkClientEntry {
  hostname: string | null;
  nickname: string | null;
  ip: string;
  mac: string;
  connectionType: 'wifi' | 'ethernet' | 'unknown';
  deviceType: DeviceType;
  signalDbm: number | null;
}

export interface DlinkLoginResult {
  ok: boolean;
  cookie: string | null;
  privateKey: string | null;
  error: string | null;
}

export interface DlinkClientsResult {
  ok: boolean;
  clients: DlinkClientEntry[];
  error: string | null;
}

export interface DlinkActionResult {
  ok: boolean;
  messageAr: string;
  messageEn: string;
}

const HNAP_NS = 'http://purenetworks.com/HNAP1/';
const DEFAULT_TIMEOUT_MS = 4000;

export function isPrivateLanHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h === '::1') return false; // Disallow loopback to avoid local port confusion
  if (/^127\./.test(h) || /^169\.254\./.test(h) || /^0\./.test(h)) return false;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return isValidIpv4(h);
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return isValidIpv4(h);
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(h)) return isValidIpv4(h);
  return false;
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const n = Number(p);
    return /^\d{1,3}$/.test(p) && n >= 0 && n <= 255;
  });
}

export function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function unescapeXml(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  const val = unescapeXml(match[1].trim());
  return val.length > 0 ? val : null;
}

function extractAllTags(xml: string, tagName: string): string[] {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'gi');
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const val = unescapeXml(match[1].trim());
    if (val) results.push(val);
  }
  return results;
}

export function buildHnapEnvelope(action: string, innerXml: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    '<soap:Body>' +
    `<${action} xmlns="${HNAP_NS}">${innerXml}</${action}>` +
    '</soap:Body>' +
    '</soap:Envelope>'
  );
}

export function computeHnapPrivateKey(publicKey: string, password: string, challenge: string): string {
  return crypto
    .createHmac('md5', `${publicKey}${password}`)
    .update(challenge, 'utf8')
    .digest('hex')
    .toUpperCase();
}

export function computeHnapLoginPassword(privateKey: string, challenge: string): string {
  return crypto
    .createHmac('md5', privateKey)
    .update(challenge, 'utf8')
    .digest('hex')
    .toUpperCase();
}

export function buildHnapAuthHeader(privateKey: string, soapAction: string, timestampSec?: number): string {
  const ts = String(timestampSec ?? Math.floor(Date.now() / 1000));
  const fullAction = soapAction.startsWith('http') ? soapAction : `${HNAP_NS}${soapAction}`;
  const sig = crypto
    .createHmac('md5', privateKey)
    .update(`${ts}"${fullAction}"`, 'utf8')
    .digest('hex')
    .toUpperCase();
  return `${sig} ${ts}`;
}

export function mapDlinkCapabilitiesFromSoapActions(actions: string[]): RouterCapabilities {
  const set = new Set(
    actions.map((a) => {
      const idx = a.lastIndexOf('/');
      return (idx >= 0 ? a.slice(idx + 1) : a).trim().toLowerCase();
    })
  );

  const has = (...names: string[]) => names.some((n) => set.has(n.toLowerCase()));

  return {
    readDevices: has('GetClientInfo', 'GetConnectedDevices', 'GetClientInfoDemo') ? 'supported' : 'unsupported',
    readHostnames: has('GetClientInfo', 'GetConnectedDevices') ? 'supported' : 'unsupported',
    trafficMonitoring: has('GetInterfaceStatistics', 'GetStatistics', 'GetBandwidthStatistics')
      ? 'supported'
      : 'unsupported',
    blockDevice: has('SetMACFilters2', 'SetClientInfo', 'SetAccessControl') ? 'supported' : 'unsupported',
    pauseInternet: has('SetMACFilters2', 'SetClientInfo', 'SetScheduleSettings') ? 'partial' : 'unsupported',
    bandwidthLimit: has('SetQoSSettings', 'SetBandwidthControl', 'SetTrafficControl')
      ? 'partial'
      : 'unsupported',
    qosPriority: has('SetQoSSettings', 'GetQoSSettings') ? 'supported' : 'unsupported',
    scheduling: has('SetScheduleSettings', 'GetScheduleSettings') ? 'supported' : 'unsupported',
    blockedList: has('GetMACFilters2', 'SetMACFilters2') ? 'supported' : 'unsupported',
    rebootRouter: has('Reboot') ? 'supported' : 'unsupported',
  };
}

export function parseDlinkDeviceSettings(xml: string): {
  model: string | null;
  firmwareVersion: string | null;
  vendorName: string | null;
  soapActions: string[];
} {
  return {
    model: extractTag(xml, 'ModelName'),
    firmwareVersion: extractTag(xml, 'FirmwareVersion'),
    vendorName: extractTag(xml, 'VendorName'),
    soapActions: extractAllTags(xml, 'string'),
  };
}

function inferDeviceType(typeText: string | null, name: string | null): DeviceType {
  const combined = `${typeText || ''} ${name || ''}`.toLowerCase();
  if (/phone|iphone|android|galaxy|pixel|xiaomi|redmi/.test(combined)) return 'smartphone';
  if (/ipad|tablet/.test(combined)) return 'tablet';
  if (/macbook|laptop|thinkpad|notebook/.test(combined)) return 'laptop';
  if (/tv|samsung|lg|bravia|chromecast|roku/.test(combined)) return 'tv';
  if (/ps4|ps5|xbox|nintendo|switch/.test(combined)) return 'console';
  if (/printer|canon|epson|hp-|laserjet/.test(combined)) return 'printer';
  if (/cam|ipc|tapo|hikvision|dvr|nvr/.test(combined)) return 'camera';
  if (/nas|synology|server|raspberry|pi/.test(combined)) return 'server';
  if (/pc|desktop|windows|workstation/.test(combined)) return 'desktop';
  if (/esp|tuya|shelly|sonoff|bulb|plug|iot/.test(combined)) return 'iot';
  return 'unknown';
}

export function parseDlinkClientInfoXml(xml: string): DlinkClientEntry[] {
  const blocks = extractAllTags(xml, 'ClientInfo');
  const entries: DlinkClientEntry[] = [];
  for (const block of blocks) {
    const ip = extractTag(block, 'IPv4Address') || extractTag(block, 'IPAddress');
    const mac = extractTag(block, 'MacAddress');
    if (!ip || !mac) continue;
    const rawType = extractTag(block, 'Type') || '';
    const hostname = extractTag(block, 'DeviceName');
    const nickname = extractTag(block, 'NickName');
    const signalRaw = extractTag(block, 'SignalStrength');
    const signalNum = signalRaw !== null && Number.isFinite(Number(signalRaw)) ? Number(signalRaw) : null;

    let connectionType: DlinkClientEntry['connectionType'] = 'unknown';
    if (/wifi|wlan|2\.4|5g|wireless/i.test(rawType)) connectionType = 'wifi';
    else if (/lan|eth|wired/i.test(rawType)) connectionType = 'ethernet';

    entries.push({
      hostname,
      nickname,
      ip: ip.trim(),
      mac: mac.trim().toUpperCase(),
      connectionType,
      deviceType: inferDeviceType(rawType, nickname || hostname),
      signalDbm: signalNum,
    });
  }
  return entries;
}

function makeBaseUrl(host: string, port: number): string {
  const scheme = port === 443 ? 'https' : 'http';
  return `${scheme}://${host}:${port}`;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

async function postHnap(
  host: string,
  port: number,
  action: string,
  innerXml: string,
  cookie?: string | null,
  privateKey?: string | null
): Promise<{ status: number; text: string }> {
  const fullAction = `${HNAP_NS}${action}`;
  const headers: Record<string, string> = {
    'Content-Type': 'text/xml; charset=utf-8',
    SOAPAction: `"${fullAction}"`,
  };
  if (cookie) headers.Cookie = `uid=${cookie}`;
  if (privateKey) headers.HNAP_AUTH = buildHnapAuthHeader(privateKey, fullAction);

  const resp = await fetchWithTimeout(`${makeBaseUrl(host, port)}/HNAP1/`, {
    method: 'POST',
    headers,
    body: buildHnapEnvelope(action, innerXml),
  });
  const text = await resp.text();
  return { status: resp.status, text };
}

export async function probeDlinkDevice(host: string, port = 80): Promise<DlinkProbeResult> {
  const emptyCaps: RouterCapabilities = {
    readDevices: 'unsupported',
    readHostnames: 'unsupported',
    trafficMonitoring: 'unsupported',
    blockDevice: 'unsupported',
    pauseInternet: 'unsupported',
    bandwidthLimit: 'unsupported',
    qosPriority: 'unsupported',
    scheduling: 'unsupported',
    blockedList: 'unsupported',
    rebootRouter: 'unsupported',
  };

  if (!isPrivateLanHost(host)) {
    return {
      reachable: false,
      isDlink: false,
      protocol: 'none',
      host,
      port,
      model: null,
      firmwareVersion: null,
      vendorName: null,
      soapActions: [],
      capabilities: emptyCaps,
      error: 'Blocked by SSRF guard: only private LAN IPv4 addresses (192.168.x.x / 10.x.x.x / 172.16-31.x.x) are allowed.',
    };
  }

  // Step 1: Attempt real HNAP GetDeviceSettings metadata probe
  try {
    const res = await postHnap(host, port, 'GetDeviceSettings', '');
    if (res.status >= 200 && res.status < 500 && /GetDeviceSettingsResponse/i.test(res.text)) {
      const parsed = parseDlinkDeviceSettings(res.text);
      const isDlink =
        /d-?link/i.test(parsed.vendorName || '') ||
        /^(dir|dsl|covr|dwr|dap|r15|r32|m15|m32)/i.test(parsed.model || '') ||
        parsed.soapActions.length > 0;
      return {
        reachable: true,
        isDlink,
        protocol: 'hnap',
        host,
        port,
        model: parsed.model,
        firmwareVersion: parsed.firmwareVersion,
        vendorName: parsed.vendorName || (isDlink ? 'D-Link' : null),
        soapActions: parsed.soapActions,
        capabilities:
          parsed.soapActions.length > 0
            ? mapDlinkCapabilitiesFromSoapActions(parsed.soapActions)
            : {
                ...emptyCaps,
                readDevices: 'partial',
                readHostnames: 'partial',
                blockDevice: 'partial',
                rebootRouter: 'supported',
              },
        error: null,
      };
    }
  } catch {
    // Fall through to HTTP legacy probe
  }

  // Step 2: Legacy HTTP header/title fingerprint (e.g. older DSL-2750U web UI)
  try {
    const resp = await fetchWithTimeout(`${makeBaseUrl(host, port)}/`, { method: 'GET' });
    const html = await resp.text();
    const serverHdr = resp.headers.get('server') || '';
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : '';
    const isDlink = /d-?link|dir-\d|dsl-\d|covr/i.test(`${title} ${serverHdr} ${html.slice(0, 2000)}`);
    const modelMatch = `${title} ${html.slice(0, 3000)}`.match(/\b((?:DIR|DSL|COVR|DWR|DAP)-[A-Z0-9]+)\b/i);
    return {
      reachable: true,
      isDlink,
      protocol: isDlink ? 'http_legacy' : 'none',
      host,
      port,
      model: modelMatch ? modelMatch[1].toUpperCase() : null,
      firmwareVersion: null,
      vendorName: isDlink ? 'D-Link' : serverHdr || null,
      soapActions: [],
      capabilities: isDlink
        ? {
            ...emptyCaps,
            readDevices: 'requires_setup',
            readHostnames: 'requires_setup',
            rebootRouter: 'requires_setup',
          }
        : emptyCaps,
      error: isDlink ? null : 'Router responded over HTTP, but HNAP / D-Link signature was not detected.',
    };
  } catch (err) {
    const msg = (err as Error).name === 'AbortError' ? 'Connection timed out' : (err as Error).message;
    return {
      reachable: false,
      isDlink: false,
      protocol: 'none',
      host,
      port,
      model: null,
      firmwareVersion: null,
      vendorName: null,
      soapActions: [],
      capabilities: emptyCaps,
      error: msg,
    };
  }
}

export async function loginDlinkHnap(
  host: string,
  port: number,
  username: string,
  password: string
): Promise<DlinkLoginResult> {
  if (!isPrivateLanHost(host)) {
    return { ok: false, cookie: null, privateKey: null, error: 'Only private LAN IPv4 addresses are allowed.' };
  }

  try {
    // 1. Challenge request
    const step1 = await postHnap(
      host,
      port,
      'Login',
      `<Action>request</Action><Username>${escapeXml(username)}</Username><LoginPassword></LoginPassword><Captcha></Captcha>`
    );
    const challenge = extractTag(step1.text, 'Challenge');
    const cookie = extractTag(step1.text, 'Cookie');
    const publicKey = extractTag(step1.text, 'PublicKey');
    if (!challenge || !cookie || !publicKey) {
      return {
        ok: false,
        cookie: null,
        privateKey: null,
        error: 'Router did not return HNAP challenge (model may use legacy web UI instead of HNAP).',
      };
    }

    // 2. Compute HMAC-MD5 response
    const privateKey = computeHnapPrivateKey(publicKey, password, challenge);
    const loginPassword = computeHnapLoginPassword(privateKey, challenge);

    const step2 = await postHnap(
      host,
      port,
      'Login',
      `<Action>login</Action><Username>${escapeXml(username)}</Username><LoginPassword>${loginPassword}</LoginPassword><Captcha></Captcha>`,
      cookie,
      privateKey
    );

    const result = extractTag(step2.text, 'LoginResult');
    if (result?.toLowerCase() === 'success') {
      return { ok: true, cookie, privateKey, error: null };
    }
    return { ok: false, cookie: null, privateKey: null, error: `Router rejected login (${result || 'failed'}).` };
  } catch (err) {
    return {
      ok: false,
      cookie: null,
      privateKey: null,
      error: (err as Error).name === 'AbortError' ? 'Router connection timed out.' : (err as Error).message,
    };
  }
}

export async function fetchDlinkClients(
  host: string,
  port: number,
  cookie: string,
  privateKey: string
): Promise<DlinkClientsResult> {
  try {
    const res = await postHnap(host, port, 'GetClientInfo', '', cookie, privateKey);
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, clients: [], error: `HTTP ${res.status} while reading GetClientInfo.` };
    }
    const resultTag = extractTag(res.text, 'GetClientInfoResult');
    if (resultTag && resultTag.toUpperCase() !== 'OK') {
      return { ok: false, clients: [], error: `Router returned ${resultTag} for GetClientInfo.` };
    }
    return { ok: true, clients: parseDlinkClientInfoXml(res.text), error: null };
  } catch (err) {
    return { ok: false, clients: [], error: (err as Error).message };
  }
}

export async function rebootDlinkRouter(
  host: string,
  port: number,
  cookie: string,
  privateKey: string
): Promise<DlinkActionResult> {
  try {
    const res = await postHnap(host, port, 'Reboot', '', cookie, privateKey);
    const resultTag = extractTag(res.text, 'RebootResult');
    if (resultTag?.toUpperCase() === 'OK' || resultTag?.toUpperCase() === 'REBOOT') {
      return {
        ok: true,
        messageAr: 'تم إرسال أمر إعادة التشغيل إلى راوتر D-Link بنجاح.',
        messageEn: 'Reboot command sent to D-Link router successfully.',
      };
    }
    return {
      ok: false,
      messageAr: `لم يؤكد الراوتر إعادة التشغيل (${resultTag || 'غير مدعوم'}).`,
      messageEn: `Router did not confirm reboot (${resultTag || 'unsupported'}).`,
    };
  } catch (err) {
    return {
      ok: false,
      messageAr: `تعذر إرسال أمر إعادة التشغيل: ${(err as Error).message}`,
      messageEn: `Failed to send reboot command: ${(err as Error).message}`,
    };
  }
}
