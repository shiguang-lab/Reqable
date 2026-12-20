import type { CertNameInfo, HeaderEntry, TrafficRecord } from '../types/models';

export interface OverviewRow {
  id: string;
  key: string;
  value: string;
  isGroup?: boolean;
  indent?: boolean;
  action?: 'server-addr' | 'cert-actions';
  expandKey?: string;
  parentExpandKey?: string;
}

export interface OverviewModel {
  coreRows: OverviewRow[];
  appRows: OverviewRow[] | null;
  connectionRows: OverviewRow[] | null;
  tlsRows: OverviewRow[] | null;
  certRows: OverviewRow[] | null;
  timingRows: OverviewRow[];
  sizeRows: OverviewRow[] | null;
}

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function estimateHeadersBytes(headers: HeaderEntry[] | undefined): number {
  if (!headers || headers.length === 0) return 0;
  const encoder = new TextEncoder();
  let total = 0;
  for (const h of headers) {
    total += encoder.encode(`${h.key}: ${h.value}\r\n`).length;
  }
  return total;
}

export function formatTimestampUs(us?: number): string {
  if (!us || us <= 0) return '';
  const ms = Math.floor(us / 1000);
  const subUs = Math.floor(us % 1000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const frac = `${pad(d.getMilliseconds(), 3)}${pad(subUs, 3)}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${frac}`;
}

export function formatCertTimestampMs(ms?: number): string {
  if (!ms || ms <= 0) return '-';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function formatCertTimestampUtcMs(ms?: number): string {
  if (!ms || ms <= 0) return '-';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}Z`;
}

export function formatDurationShort(ms?: number): string {
  if (ms === undefined || ms === null || ms < 0) return '';
  if (ms === 0) return '0ms';
  if (ms < 1) return '1ms';
  if (ms < 1000) return `${Math.ceil(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function normalizeTlsVersion(version?: string): string {
  const v = String(version || '').trim();
  if (!v) return '';
  const m = v.match(/^TLS\s+(\d+\.\d+)$/i);
  if (m) return `TLSv${m[1]}`;
  return v;
}

function formatProtocol(protocol?: string): string {
  if (!protocol) return '';
  const lp = protocol.trim().toLowerCase();
  if (lp === 'h2' || lp.startsWith('http/2')) return 'HTTP/2';
  if (lp === 'h3' || lp.startsWith('http/3')) return 'HTTP/3';
  if (lp.startsWith('http/1.1')) return 'HTTP/1.1';
  if (lp.startsWith('http/1.0')) return 'HTTP/1.0';
  return protocol;
}

export function splitAddrPort(addr?: string): { host: string; port: string } {
  const raw = String(addr || '').trim();
  if (!raw) return { host: '', port: '' };
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end > 0) {
      const host = raw.slice(1, end);
      const rest = raw.slice(end + 1);
      const port = rest.startsWith(':') ? rest.slice(1) : '';
      return { host, port };
    }
  }
  const idx = raw.lastIndexOf(':');
  if (idx > 0 && raw.indexOf(':') === idx) {
    return { host: raw.slice(0, idx), port: raw.slice(idx + 1) };
  }
  return { host: raw, port: '' };
}

function appendCertNameRows(rows: OverviewRow[], prefix: string, title: string, name?: CertNameInfo) {
  rows.push({ id: `${prefix}-group`, key: title, value: '', isGroup: true });
  rows.push({ id: `${prefix}-cn`, key: '常用名称', value: name?.commonName || '-', indent: true });
  rows.push({ id: `${prefix}-c`, key: '国家或地区', value: name?.country || '-', indent: true });
  rows.push({ id: `${prefix}-st`, key: '省/市/自治区', value: name?.province || '-', indent: true });
  rows.push({ id: `${prefix}-l`, key: '所在地', value: name?.locality || '-', indent: true });
  rows.push({ id: `${prefix}-o`, key: '组织', value: name?.organization || '-', indent: true });
  rows.push({ id: `${prefix}-ou`, key: '组织单位', value: name?.organizationalUnit || '-', indent: true });
}

export function buildOverviewModel(detail: TrafficRecord): OverviewModel {
  const method = (detail.method || '').toUpperCase();
  const protoLower = (detail.protocol || '').trim().toLowerCase();
  const schemeLower = (detail.scheme || '').trim().toLowerCase();

  const isTunnel =
    method === 'CONNECT' ||
    protoLower === 'tcp' ||
    protoLower === 'tls' ||
    protoLower === 'udp' ||
    protoLower === 'quic';
  const isWebSocket =
    detail.mediaCategory === 'websocket' ||
    protoLower === 'websocket' ||
    schemeLower === 'ws' ||
    schemeLower === 'wss';
  const isHttp = !isTunnel && !isWebSocket;
  const bodyCapableMethod = !['GET', 'HEAD', 'OPTIONS', 'TRACE', 'CONNECT'].includes(method);
  const responseForbidsBody = method === 'HEAD' || detail.statusCode === 204 || detail.statusCode === 304;
  const hasResponse =
    detail.statusCode > 0 || (detail.respHeaders?.length ?? 0) > 0 || detail.respBodySize > 0;

  const stateLabel =
    detail.state === 'completed'
      ? 'Completed'
      : detail.state.charAt(0).toUpperCase() + detail.state.slice(1);

  const serverAddress = detail.connection?.backendServerAddr || detail.remoteAddr || '';
  const contentType = detail.contentType || detail.reqContentType || '';

  const coreRows: OverviewRow[] = [
    { id: 'state', key: '状态', value: stateLabel },
    { id: 'method', key: '方法', value: detail.method },
    { id: 'protocol', key: '协议', value: formatProtocol(detail.protocol) },
  ];
  if (detail.statusCode > 0) {
    coreRows.push({ id: 'code', key: 'Code', value: String(detail.statusCode) });
  }
  if (serverAddress) {
    coreRows.push({
      id: 'server-addr',
      key: '服务器地址',
      value: serverAddress,
      action: 'server-addr',
    });
  }
  if (isHttp) {
    coreRows.push({ id: 'keep-alive', key: 'Keep Alive', value: detail.keepAlive ? 'true' : 'false' });
  }
  if (!isTunnel) {
    coreRows.push({
      id: 'stream',
      key: '流',
      value: detail.streamId ? `#${detail.streamId}` : '#1',
    });
  }
  if (contentType) {
    coreRows.push({ id: 'content-type', key: 'Content Type', value: contentType });
  }
  if (detail.scheme) {
    coreRows.push({ id: 'scheme', key: '代理协议', value: detail.scheme });
  }
  if (detail.errorMessage) {
    coreRows.push({ id: 'error', key: '错误', value: detail.errorMessage });
  }
  if (detail.note) {
    coreRows.push({ id: 'note', key: '备注', value: detail.note });
  }

  // 应用程序: only when meaningful local app metadata exists
  const hasAppInfo =
    detail.pid > 0 ||
    Boolean(detail.appPath) ||
    (Boolean(detail.appId) && detail.appId !== 'local') ||
    (Boolean(detail.appName) && detail.appName !== 'Local Process');

  const appRows: OverviewRow[] | null = hasAppInfo
    ? [
        { id: 'app-name', key: '名称', value: detail.appName || '-' },
        { id: 'app-id', key: 'ID', value: detail.appId || '-' },
        { id: 'app-path', key: '路径', value: detail.appPath || '-' },
        { id: 'app-pid', key: '进程ID', value: detail.pid > 0 ? String(detail.pid) : '-' },
      ]
    : null;

  // 连接: frontend always when proxy socket exists; backend only when upstream was contacted
  const frontendClient = detail.connection?.frontendClientAddr || detail.clientAddr || '';
  const frontendServer = detail.connection?.frontendServerAddr || '';
  const backendClient = detail.connection?.backendClientAddr || '';
  const backendServer = detail.connection?.backendServerAddr || detail.remoteAddr || '';
  const hasFrontend = Boolean(frontendClient || frontendServer);
  const hasBackend = Boolean(backendClient || backendServer);

  let connectionRows: OverviewRow[] | null = null;
  if (detail.connection || hasFrontend || hasBackend) {
    connectionRows = [
      { id: 'conn-id', key: 'ID', value: String(detail.connection?.id || detail.sequence) },
    ];
    const connTime = formatTimestampUs(
      detail.connection?.connectedAtUs || (detail.timing.startMs > 0 ? detail.timing.startMs * 1000 : 0)
    );
    if (connTime) {
      connectionRows.push({ id: 'conn-time', key: '时间', value: connTime });
    }
    if (hasFrontend) {
      const fc = splitAddrPort(frontendClient);
      const fs = splitAddrPort(frontendServer);
      connectionRows.push({ id: 'conn-fe', key: '前端', value: '', isGroup: true });
      connectionRows.push({ id: 'conn-fe-ca', key: '客户端 地址', value: fc.host || '-', indent: true });
      connectionRows.push({ id: 'conn-fe-cp', key: '客户端 端口', value: fc.port || '-', indent: true });
      connectionRows.push({ id: 'conn-fe-sa', key: '服务端 地址', value: fs.host || '-', indent: true });
      connectionRows.push({ id: 'conn-fe-sp', key: '服务端 端口', value: fs.port || '-', indent: true });
    }
    if (hasBackend) {
      const bc = splitAddrPort(backendClient);
      const bs = splitAddrPort(backendServer);
      connectionRows.push({ id: 'conn-be', key: '后端', value: '', isGroup: true });
      connectionRows.push({ id: 'conn-be-ca', key: '客户端 地址', value: bc.host || '-', indent: true });
      connectionRows.push({ id: 'conn-be-cp', key: '客户端 端口', value: bc.port || '-', indent: true });
      connectionRows.push({ id: 'conn-be-sa', key: '服务端 地址', value: bs.host || '-', indent: true });
      connectionRows.push({ id: 'conn-be-sp', key: '服务端 端口', value: bs.port || '-', indent: true });
    }
  }

  // TLS: only when TLS is present (HTTPS / WSS / TLS handshake)
  let tlsRows: OverviewRow[] | null = null;
  if (detail.tls) {
    tlsRows = [];
    const ver = normalizeTlsVersion(detail.tls.version);
    if (ver) {
      tlsRows.push({ id: 'tls-ver', key: '版本', value: ver });
    }
    tlsRows.push({ id: 'tls-sni', key: 'SNI', value: detail.tls.serverName || detail.host || '-' });
    const offeredAlpn = detail.tls.clientAlpn?.length
      ? detail.tls.clientAlpn.join(', ')
      : detail.tls.alpn || '';
    if (offeredAlpn || ver) {
      tlsRows.push({ id: 'tls-alpn', key: 'ALPN', value: offeredAlpn || '-' });
    }
    if (ver) {
      tlsRows.push({ id: 'tls-neg-alpn', key: '协商ALPN', value: detail.tls.alpn || '-' });
    }
    if (detail.tls.clientCipherSuites && detail.tls.clientCipherSuites.length > 0) {
      tlsRows.push({
        id: 'tls-ciphers',
        key: '加密算法列表',
        value: `${detail.tls.clientCipherSuites.length}项`,
        isGroup: true,
        expandKey: 'tls-ciphers',
      });
      detail.tls.clientCipherSuites.forEach((suite, idx) => {
        tlsRows!.push({
          id: `tls-cipher-${idx}`,
          key: `算法${idx + 1}`,
          value: suite,
          indent: true,
          parentExpandKey: 'tls-ciphers',
        });
      });
    }
    if (detail.tls.cipherSuite) {
      tlsRows.push({ id: 'tls-chosen', key: '采用算法', value: detail.tls.cipherSuite });
    }
  }

  // 服务端证书: only when upstream leaf certificate was captured
  let certRows: OverviewRow[] | null = null;
  if (detail.tls?.certificate) {
    const cert = detail.tls.certificate;
    certRows = [];
    appendCertNameRows(certRows, 'cert-subj', '主题名称', cert.subject);
    appendCertNameRows(certRows, 'cert-iss', '签发者', cert.issuer);
    certRows.push({ id: 'cert-nb', key: '在此之前无效', value: formatCertTimestampMs(cert.notBeforeMs) });
    certRows.push({ id: 'cert-na', key: '在此之后无效', value: formatCertTimestampMs(cert.notAfterMs) });
    certRows.push({ id: 'cert-sha1', key: '指纹SHA-1', value: cert.fingerprintSha1 || '-' });
    certRows.push({ id: 'cert-serial', key: '序列号', value: cert.serialNumber || '-' });
    certRows.push({ id: 'cert-actions', key: '证书', value: '', action: 'cert-actions' });
  }

  // 时间: lifecycle timestamps (use recorded microsecond stamps, or derive for historical/replayed records)
  const t = detail.timing;
  const setupMs = (t.dnsMs || 0) + (t.connectMs || 0) + (t.tlsMs || 0);
  const reqStartUs =
    t.reqStartUs ||
    (t.startMs > 0 ? Math.round((t.startMs + setupMs) * 1000) : 0);
  const reqEndUs =
    t.reqEndUs ||
    (reqStartUs > 0 && (hasResponse || t.sendMs > 0 || detail.state === 'completed')
      ? Math.round(reqStartUs + Math.max(0, t.sendMs || 0) * 1000)
      : 0);
  const respStartUs =
    t.respStartUs ||
    (hasResponse && reqEndUs > 0
      ? Math.round(reqEndUs + Math.max(0, t.waitMs || 0) * 1000)
      : 0);
  const respEndUs =
    t.respEndUs ||
    (hasResponse && respStartUs > 0 && (detail.state === 'completed' || t.receiveMs > 0)
      ? Math.round(
          Math.max(
            respStartUs + Math.max(0, t.receiveMs || 0) * 1000,
            t.startMs > 0 && t.totalMs > 0 ? (t.startMs + t.totalMs) * 1000 : respStartUs
          )
        )
      : 0);

  const timingRows: OverviewRow[] = [];
  if (reqStartUs > 0) {
    timingRows.push({ id: 'time-req-start', key: '请求开始', value: formatTimestampUs(reqStartUs) });
  }
  if (reqEndUs > 0) {
    timingRows.push({ id: 'time-req-end', key: '请求结束', value: formatTimestampUs(reqEndUs) });
    if (reqStartUs > 0) {
      const reqDur = t.sendMs > 0 ? t.sendMs : Math.max(0, (reqEndUs - reqStartUs) / 1000);
      timingRows.push({
        id: 'time-req-dur',
        key: '请求时长',
        value: formatDurationShort(reqDur),
      });
    }
  }
  if (respStartUs > 0) {
    timingRows.push({ id: 'time-resp-start', key: '响应开始', value: formatTimestampUs(respStartUs) });
  }
  if (respEndUs > 0) {
    timingRows.push({ id: 'time-resp-end', key: '响应结束', value: formatTimestampUs(respEndUs) });
    if (respStartUs > 0) {
      const respDur = t.receiveMs > 0 ? t.receiveMs : Math.max(0, (respEndUs - respStartUs) / 1000);
      timingRows.push({
        id: 'time-resp-dur',
        key: '响应时长',
        value: formatDurationShort(respDur),
      });
    }
  }
  if (t.totalMs > 0 || respEndUs > 0) {
    const totalVal =
      t.totalMs > 0
        ? t.totalMs
        : reqStartUs > 0 && respEndUs > reqStartUs
          ? (respEndUs - reqStartUs) / 1000
          : 0;
    timingRows.push({ id: 'time-total', key: '总时长', value: formatDurationShort(totalVal) });
  }

  // 大小: conditional request body & response breakdown (tunnels without HTTP headers hide header rows)
  const reqHeaderBytes = estimateHeadersBytes(detail.reqHeaders);
  const respHeaderBytes = estimateHeadersBytes(detail.respHeaders);
  const isRawTunnelNoHttpHeaders =
    isTunnel && reqHeaderBytes === 0 && respHeaderBytes === 0;

  let sizeRows: OverviewRow[] | null = null;
  if (isRawTunnelNoHttpHeaders) {
    if (detail.reqBodySize > 0 || detail.respBodySize > 0) {
      sizeRows = [
        { id: 'size-tx', key: '发送', value: formatBytesCompact(detail.reqBodySize) },
        { id: 'size-rx', key: '接收', value: formatBytesCompact(detail.respBodySize) },
        {
          id: 'size-total',
          key: '总计',
          value: formatBytesCompact(detail.reqBodySize + detail.respBodySize),
        },
      ];
    }
  } else {
    const reqTotalBytes = reqHeaderBytes + detail.reqBodySize;
    const respTotalBytes = hasResponse ? respHeaderBytes + detail.respBodySize : 0;

    sizeRows = [
      { id: 'size-req', key: '请求', value: formatBytesCompact(reqTotalBytes), isGroup: true },
      { id: 'size-req-h', key: '请求头', value: formatBytesCompact(reqHeaderBytes), indent: true },
    ];
    if (bodyCapableMethod || detail.reqBodySize > 0) {
      sizeRows.push({
        id: 'size-req-b',
        key: '请求体',
        value: formatBytesCompact(detail.reqBodySize),
        indent: true,
      });
    }
    if (hasResponse) {
      sizeRows.push({
        id: 'size-resp',
        key: '响应',
        value: formatBytesCompact(respTotalBytes),
        isGroup: true,
      });
      sizeRows.push({
        id: 'size-resp-h',
        key: '响应头',
        value: formatBytesCompact(respHeaderBytes),
        indent: true,
      });
      if (!responseForbidsBody || detail.respBodySize > 0) {
        sizeRows.push({
          id: 'size-resp-b',
          key: '响应体',
          value: formatBytesCompact(detail.respBodySize),
          indent: true,
        });
      }
    }
    sizeRows.push({
      id: 'size-total',
      key: '总计',
      value: formatBytesCompact(reqTotalBytes + respTotalBytes),
    });
  }

  return {
    coreRows,
    appRows,
    connectionRows,
    tlsRows,
    certRows,
    timingRows,
    sizeRows,
  };
}
