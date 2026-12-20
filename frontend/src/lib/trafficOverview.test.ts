import { describe, expect, it } from 'vitest';
import { buildOverviewModel } from './trafficOverview';
import type { TrafficRecord } from '../types/models';

function baseRecord(overrides: Partial<TrafficRecord> = {}): TrafficRecord {
  return {
    id: '1',
    sequence: 1,
    method: 'GET',
    scheme: 'http',
    host: 'example.com',
    port: '80',
    path: '/hello',
    url: 'http://example.com/hello',
    protocol: 'HTTP/1.1',
    remoteAddr: '93.184.216.34:80',
    clientAddr: '127.0.0.1:54321',
    statusCode: 200,
    state: 'completed',
    appName: 'curl',
    appId: 'com.apple.curl',
    appPath: '/usr/bin/curl',
    pid: 1234,
    mediaCategory: 'text',
    reqHeaders: [{ key: 'Host', value: 'example.com' }],
    reqBodySize: 0,
    reqIsBinary: false,
    respHeaders: [{ key: 'Content-Type', value: 'text/plain' }],
    respBodySize: 12,
    respIsBinary: false,
    contentType: 'text/plain',
    timing: {
      startMs: 1700000000000,
      dnsMs: 1,
      connectMs: 2,
      tlsMs: 0,
      sendMs: 0.5,
      waitMs: 5,
      receiveMs: 1,
      totalMs: 9.5,
      reqStartUs: 1700000000000000,
      reqEndUs: 1700000000000500,
      respStartUs: 1700000000005500,
      respEndUs: 1700000000006500,
    },
    keepAlive: true,
    bookmarked: false,
    ...overrides,
  };
}

describe('buildOverviewModel', () => {
  it('omits TLS, cert, and request body row for plain HTTP GET', () => {
    const model = buildOverviewModel(baseRecord());
    expect(model.tlsRows).toBeNull();
    expect(model.certRows).toBeNull();
    expect(model.sizeRows!.some((r) => r.key === '请求体')).toBe(false);
    expect(model.sizeRows!.some((r) => r.key === '响应体')).toBe(true);
    expect(model.coreRows.some((r) => r.key === 'Keep Alive')).toBe(true);
  });

  it('shows TLS, server cert, and request body for HTTPS POST', () => {
    const model = buildOverviewModel(
      baseRecord({
        method: 'POST',
        scheme: 'https',
        port: '443',
        reqBodySize: 368,
        connection: {
          id: 38,
          connectedAtUs: 1700000000000000,
          frontendClientAddr: '127.0.0.1:57540',
          frontendServerAddr: '127.0.0.1:9000',
          backendClientAddr: '198.18.0.1:37041',
          backendServerAddr: '159.10.0.99:443',
        },
        tls: {
          version: 'TLS 1.2',
          serverName: 'api.example.com',
          alpn: 'http/1.1',
          clientAlpn: ['http/1.1'],
          clientCipherSuites: ['ECDHE-RSA-AES128-GCM-SHA256'],
          cipherSuite: 'ECDHE-RSA-AES128-GCM-SHA256',
          intercepted: true,
          certificate: {
            subject: { commonName: '*.example.com', country: 'CN' },
            issuer: { commonName: 'GlobalSign CA', country: 'BE' },
            notBeforeMs: 1700000000000,
            notAfterMs: 1730000000000,
            fingerprintSha1: 'AA:BB',
            serialNumber: '1234',
          },
        },
      })
    );
    expect(model.tlsRows).not.toBeNull();
    expect(model.tlsRows!.find((r) => r.key === '版本')?.value).toBe('TLSv1.2');
    expect(model.tlsRows!.find((r) => r.key === '加密算法列表')?.value).toBe('1项');
    expect(model.certRows).not.toBeNull();
    expect(model.certRows!.find((r) => r.key === '指纹SHA-1')?.value).toBe('AA:BB');
    expect(model.sizeRows!.some((r) => r.key === '请求体')).toBe(true);
    expect(model.connectionRows!.some((r) => r.key === '前端')).toBe(true);
    expect(model.connectionRows!.some((r) => r.key === '后端')).toBe(true);
  });

  it('omits response body for HEAD and omits size/response when failed tunnel has no payload', () => {
    const headModel = buildOverviewModel(baseRecord({ method: 'HEAD', respBodySize: 0 }));
    expect(headModel.sizeRows!.some((r) => r.key === '响应')).toBe(true);
    expect(headModel.sizeRows!.some((r) => r.key === '响应体')).toBe(false);

    const blockedModel = buildOverviewModel(
      baseRecord({
        method: 'CONNECT',
        protocol: 'TCP',
        statusCode: 0,
        remoteAddr: '',
        contentType: '',
        reqHeaders: [],
        respHeaders: [],
        respBodySize: 0,
        state: 'failed',
        errorMessage: 'Blocked by Gateway',
        appName: 'Local Process',
        appId: 'local',
        appPath: '',
        pid: 0,
        timing: {
          startMs: 1700000000000,
          dnsMs: 0,
          connectMs: 0,
          tlsMs: 0,
          sendMs: 0,
          waitMs: 0,
          receiveMs: 0,
          totalMs: 0,
        },
      })
    );
    expect(blockedModel.appRows).toBeNull();
    expect(blockedModel.coreRows.some((r) => r.key === 'Code')).toBe(false);
    expect(blockedModel.coreRows.some((r) => r.key === 'Keep Alive')).toBe(false);
    expect(blockedModel.coreRows.some((r) => r.key === '流')).toBe(false);
    expect(blockedModel.coreRows.some((r) => r.key === 'Content Type')).toBe(false);
    expect(blockedModel.coreRows.some((r) => r.key === '服务器地址')).toBe(false);
    expect(blockedModel.connectionRows!.some((r) => r.key === '后端')).toBe(false);
    expect(blockedModel.sizeRows).toBeNull();
    expect(blockedModel.timingRows.some((r) => r.key === '响应开始')).toBe(false);
    expect(blockedModel.timingRows.some((r) => r.key === '请求结束')).toBe(false);

    const udpTunnel = buildOverviewModel(
      baseRecord({
        method: 'UDP',
        protocol: 'UDP',
        scheme: 'udp',
        reqHeaders: [],
        respHeaders: [],
        reqBodySize: 120,
        respBodySize: 240,
      })
    );
    expect(udpTunnel.sizeRows!.map((r) => r.key)).toEqual(['发送', '接收', '总计']);
  });

  it('derives all 7 timing rows for historical completed records missing microsecond stamps', () => {
    const legacy = buildOverviewModel(
      baseRecord({
        timing: {
          startMs: 1700000000000,
          dnsMs: 1.2,
          connectMs: 0.2,
          tlsMs: 20,
          sendMs: 0.8,
          waitMs: 12.1,
          receiveMs: 0.4,
          totalMs: 34.7,
        },
      })
    );
    const keys = legacy.timingRows.map((r) => r.key);
    expect(keys).toEqual([
      '请求开始',
      '请求结束',
      '请求时长',
      '响应开始',
      '响应结束',
      '响应时长',
      '总时长',
    ]);
    expect(legacy.timingRows.find((r) => r.key === '请求时长')?.value).toBe('1ms');
    expect(legacy.timingRows.find((r) => r.key === '响应时长')?.value).toBe('1ms');
  });

  it('omits Keep Alive for WebSocket connections', () => {
    const wsModel = buildOverviewModel(
      baseRecord({
        scheme: 'wss',
        protocol: 'WebSocket',
        mediaCategory: 'websocket',
        statusCode: 101,
      })
    );
    expect(wsModel.coreRows.some((r) => r.key === 'Keep Alive')).toBe(false);
    expect(wsModel.coreRows.some((r) => r.key === '流')).toBe(true);
  });
});
