import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHnapAuthHeader,
  computeHnapLoginPassword,
  computeHnapPrivateKey,
  escapeXml,
  isPrivateLanHost,
  mapDlinkCapabilitiesFromSoapActions,
  parseDlinkClientInfoXml,
  parseDlinkDeviceSettings,
} from './dlinkAdapter';

test('isPrivateLanHost allows RFC-1918 LAN IPs and blocks loopback/metadata/public IPs', () => {
  assert.equal(isPrivateLanHost('192.168.0.1'), true);
  assert.equal(isPrivateLanHost('192.168.1.1'), true);
  assert.equal(isPrivateLanHost('10.0.0.1'), true);
  assert.equal(isPrivateLanHost('172.16.5.1'), true);
  assert.equal(isPrivateLanHost('127.0.0.1'), false);
  assert.equal(isPrivateLanHost('localhost'), false);
  assert.equal(isPrivateLanHost('169.254.169.254'), false);
  assert.equal(isPrivateLanHost('8.8.8.8'), false);
  assert.equal(isPrivateLanHost('192.168.0.999'), false);
});

test('HNAP HMAC-MD5 challenge-response signatures are deterministic uppercase hex', () => {
  const priv = computeHnapPrivateKey('PUBKEY', 'secretPass', 'CHALLENGE123');
  assert.match(priv, /^[0-9A-F]{32}$/);
  const loginPwd = computeHnapLoginPassword(priv, 'CHALLENGE123');
  assert.match(loginPwd, /^[0-9A-F]{32}$/);
  const header = buildHnapAuthHeader(priv, 'GetClientInfo', 1700000000);
  assert.match(header, /^[0-9A-F]{32} 1700000000$/);
});

test('parseDlinkDeviceSettings extracts model, firmware, vendor, and SOAPActions', () => {
  const xml = `
    <GetDeviceSettingsResponse xmlns="http://purenetworks.com/HNAP1/">
      <GetDeviceSettingsResult>OK</GetDeviceSettingsResult>
      <VendorName>D-Link</VendorName>
      <ModelName>DIR-825</ModelName>
      <FirmwareVersion>3.02</FirmwareVersion>
      <SOAPActions>
        <string>http://purenetworks.com/HNAP1/GetClientInfo</string>
        <string>http://purenetworks.com/HNAP1/SetMACFilters2</string>
        <string>http://purenetworks.com/HNAP1/Reboot</string>
      </SOAPActions>
    </GetDeviceSettingsResponse>
  `;
  const parsed = parseDlinkDeviceSettings(xml);
  assert.equal(parsed.vendorName, 'D-Link');
  assert.equal(parsed.model, 'DIR-825');
  assert.equal(parsed.firmwareVersion, '3.02');
  assert.equal(parsed.soapActions.length, 3);

  const caps = mapDlinkCapabilitiesFromSoapActions(parsed.soapActions);
  assert.equal(caps.readDevices, 'supported');
  assert.equal(caps.blockDevice, 'supported');
  assert.equal(caps.rebootRouter, 'supported');
  assert.equal(caps.trafficMonitoring, 'unsupported');
  assert.equal(caps.bandwidthLimit, 'unsupported');
});

test('parseDlinkClientInfoXml reads connected clients with type and signal', () => {
  const xml = `
    <GetClientInfoResponse xmlns="http://purenetworks.com/HNAP1/">
      <GetClientInfoResult>OK</GetClientInfoResult>
      <ClientInfoLists>
        <ClientInfo>
          <MacAddress>a4:83:e7:92:11:f4</MacAddress>
          <IPv4Address>192.168.0.105</IPv4Address>
          <DeviceName>Galaxy-S24</DeviceName>
          <NickName>Hasan Phone</NickName>
          <Type>WiFi_5G</Type>
          <SignalStrength>-54</SignalStrength>
        </ClientInfo>
        <ClientInfo>
          <MacAddress>64:1C:AE:88:30:1D</MacAddress>
          <IPv4Address>192.168.0.112</IPv4Address>
          <DeviceName>Samsung-TV</DeviceName>
          <Type>LAN</Type>
        </ClientInfo>
      </ClientInfoLists>
    </GetClientInfoResponse>
  `;
  const clients = parseDlinkClientInfoXml(xml);
  assert.equal(clients.length, 2);
  assert.equal(clients[0].mac, 'A4:83:E7:92:11:F4');
  assert.equal(clients[0].connectionType, 'wifi');
  assert.equal(clients[0].deviceType, 'smartphone');
  assert.equal(clients[0].signalDbm, -54);
  assert.equal(clients[1].connectionType, 'ethernet');
  assert.equal(clients[1].deviceType, 'tv');
});

test('escapeXml neutralizes special characters in router credentials', () => {
  assert.equal(escapeXml(`p<a&s>"'`), 'p&lt;a&amp;s&gt;&quot;&apos;');
});
