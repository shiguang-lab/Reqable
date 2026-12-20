import type { HeaderEntry, TrafficRecord } from '../types/models';

export type CodegenLang = 'js' | 'python' | 'go' | 'java' | 'kotlin' | 'c' | 'php' | 'shell';

export type CodegenTarget = {
  id: string;
  label: string;
  /** CodeViewer language hint */
  language: CodegenLang;
};

/** Full official Reqable language / library list (docs/capture/view). */
export const CODEGEN_TARGETS: CodegenTarget[] = [
  { id: 'c-curl', label: 'C - cURL', language: 'c' },
  { id: 'go-native', label: 'Go - Native', language: 'go' },
  { id: 'java-asynchttp', label: 'Java - AsyncHttp', language: 'java' },
  { id: 'java-nethttp', label: 'Java - java.net.http', language: 'java' },
  { id: 'java-okhttp', label: 'Java - OkHttp', language: 'java' },
  { id: 'java-unirest', label: 'Java - Unirest', language: 'java' },
  { id: 'javascript-axios', label: 'Javascript - Axios', language: 'js' },
  { id: 'javascript-fetch', label: 'Javascript - Fetch', language: 'js' },
  { id: 'javascript-jquery', label: 'Javascript - Jquery', language: 'js' },
  { id: 'javascript-xhr', label: 'Javascript - XHR', language: 'js' },
  { id: 'kotlin-okhttp', label: 'Kotlin - OkHttp', language: 'kotlin' },
  { id: 'nodejs-axios', label: 'NodeJS - Axios', language: 'js' },
  { id: 'nodejs-fetch', label: 'NodeJS - Fetch', language: 'js' },
  { id: 'nodejs-native', label: 'NodeJS - Native', language: 'js' },
  { id: 'nodejs-request', label: 'NodeJS - Request', language: 'js' },
  { id: 'nodejs-unirest', label: 'NodeJS - Unirest', language: 'js' },
  { id: 'php-curl', label: 'PHP - cURL', language: 'php' },
  { id: 'php-guzzle', label: 'PHP - Guzzle', language: 'php' },
  { id: 'python-httpclient', label: 'Python - http.client', language: 'python' },
  { id: 'python-requests', label: 'Python - Requests', language: 'python' },
  { id: 'shell-curl', label: 'Shell - cURL', language: 'shell' },
];

export function codegenLanguage(targetId: string): CodegenLang {
  return CODEGEN_TARGETS.find((t) => t.id === targetId)?.language ?? 'js';
}

export function applyIndent(code: string, indent: '2' | '4' | 'tab'): string {
  if (indent === '4') return code;
  const from = '    ';
  const to = indent === '2' ? '  ' : '\t';
  return code
    .split('\n')
    .map((line) => {
      let out = '';
      let i = 0;
      while (line.startsWith(from, i)) {
        out += to;
        i += from.length;
      }
      return out + line.slice(i);
    })
    .join('\n');
}

function escapeSingle(s: string): string {
  return s.replace(/'/g, `'\\''`);
}

function headerLines(headers: HeaderEntry[] | undefined): HeaderEntry[] {
  return (headers ?? []).filter(
    (h) => !h.disabled && h.key && !/^content-length$/i.test(h.key)
  );
}

function bodyText(rec: TrafficRecord): string {
  if (rec.reqIsBinary || !rec.reqBodyText) return '';
  return rec.reqBodyText;
}

export type CodegenRequestParts = {
  method: string;
  url: string;
  headers?: HeaderEntry[];
  body?: string;
};

export function generateRequestCode(rec: TrafficRecord, targetId: string, curlFallback = ''): string {
  return generateCodeFromParts(
    {
      method: rec.method || 'GET',
      url: rec.url || '',
      headers: rec.reqHeaders,
      body: bodyText(rec),
    },
    targetId,
    curlFallback
  );
}

export function generateCodeFromParts(
  parts: CodegenRequestParts,
  targetId: string,
  curlFallback = ''
): string {
  const method = (parts.method || 'GET').toUpperCase();
  const url = parts.url || '';
  const headers = headerLines(parts.headers);
  const body = parts.body || '';

  switch (targetId) {
    case 'shell-curl':
    case 'c-curl':
      return curlFallback || buildCurl(method, url, headers, body);
    case 'python-requests':
      return buildPythonRequests(method, url, headers, body);
    case 'python-httpclient':
      return buildPythonHttpClient(method, url, headers, body);
    case 'javascript-fetch':
    case 'nodejs-fetch':
      return buildFetch(method, url, headers, body);
    case 'javascript-axios':
    case 'nodejs-axios':
      return buildAxios(method, url, headers, body);
    case 'javascript-jquery':
      return buildJquery(method, url, headers, body);
    case 'javascript-xhr':
      return buildXhr(method, url, headers, body);
    case 'nodejs-native':
      return buildNodeNative(method, url, headers, body);
    case 'nodejs-request':
      return buildNodeRequest(method, url, headers, body);
    case 'nodejs-unirest':
      return buildNodeUnirest(method, url, headers, body);
    case 'go-native':
      return buildGo(method, url, headers, body);
    case 'java-okhttp':
    case 'kotlin-okhttp':
      return buildJavaOkHttp(method, url, headers, body, targetId === 'kotlin-okhttp');
    case 'java-nethttp':
      return buildJavaNetHttp(method, url, headers, body);
    case 'java-asynchttp':
      return buildJavaAsyncHttp(method, url, headers, body);
    case 'java-unirest':
      return buildJavaUnirest(method, url, headers, body);
    case 'php-curl':
      return buildPhpCurl(method, url, headers, body);
    case 'php-guzzle':
      return buildPhpGuzzle(method, url, headers, body);
    default:
      return curlFallback || buildCurl(method, url, headers, body);
  }
}

function buildCurl(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const parts = [`curl -X ${method} '${escapeSingle(url)}'`];
  for (const h of headers) {
    parts.push(`  -H '${escapeSingle(h.key)}: ${escapeSingle(h.value)}'`);
  }
  if (body) parts.push(`  --data-raw '${escapeSingle(body)}'`);
  return parts.join(' \\\n');
}

function buildPythonRequests(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdr =
    headers.length === 0
      ? '{}'
      : '{\n' +
        headers.map((h) => `    ${JSON.stringify(h.key)}: ${JSON.stringify(h.value)},`).join('\n') +
        '\n}';
  const lines = [
    'import requests',
    '',
    `url = ${JSON.stringify(url)}`,
    '',
    `headers = ${hdr}`,
    '',
  ];
  if (body) {
    lines.push(`payload = ${JSON.stringify(body)}`);
    lines.push('');
    lines.push(`response = requests.request(${JSON.stringify(method)}, url, headers=headers, data=payload)`);
  } else {
    lines.push(`response = requests.request(${JSON.stringify(method)}, url, headers=headers)`);
  }
  lines.push('');
  lines.push('print(response.text)');
  return lines.join('\n');
}

function buildPythonHttpClient(method: string, url: string, headers: HeaderEntry[], body: string): string {
  let host = '';
  let path = '/';
  let useHttps = true;
  try {
    const u = new URL(url);
    host = u.host;
    path = `${u.pathname}${u.search}`;
    useHttps = u.protocol === 'https:';
  } catch {
    /* keep defaults */
  }
  const lines = [
    'import http.client',
    '',
    useHttps ? `conn = http.client.HTTPSConnection(${JSON.stringify(host)})` : `conn = http.client.HTTPConnection(${JSON.stringify(host)})`,
    `payload = ${JSON.stringify(body)}`,
    'headers = {',
    ...headers.map((h) => `    ${JSON.stringify(h.key)}: ${JSON.stringify(h.value)},`),
    '}',
    `conn.request(${JSON.stringify(method)}, ${JSON.stringify(path)}, payload, headers)`,
    'res = conn.getresponse()',
    'print(res.read().decode("utf-8"))',
  ];
  return lines.join('\n');
}

function buildFetch(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  const opts: string[] = [`  method: ${JSON.stringify(method)}`];
  if (headers.length) opts.push(`  headers: ${JSON.stringify(hdrObj, null, 2).replace(/\n/g, '\n  ')}`);
  if (body) opts.push(`  body: ${JSON.stringify(body)}`);
  return `fetch(${JSON.stringify(url)}, {\n${opts.join(',\n')}\n})\n  .then((res) => res.text())\n  .then(console.log)\n  .catch(console.error);`;
}

function buildAxios(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  const lines = [
    'import axios from "axios";',
    '',
    'axios({',
    `  method: ${JSON.stringify(method.toLowerCase())},`,
    `  url: ${JSON.stringify(url)},`,
  ];
  if (headers.length) {
    lines.push(`  headers: ${JSON.stringify(hdrObj, null, 2).split('\n').join('\n  ')},`);
  }
  if (body) lines.push(`  data: ${JSON.stringify(body)},`);
  lines.push('}).then((res) => console.log(res.data)).catch(console.error);');
  return lines.join('\n');
}

function buildJquery(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  return [
    '$.ajax({',
    `  url: ${JSON.stringify(url)},`,
    `  method: ${JSON.stringify(method)},`,
    headers.length ? `  headers: ${JSON.stringify(hdrObj, null, 2).split('\n').join('\n  ')},` : null,
    body ? `  data: ${JSON.stringify(body)},` : null,
    '  success: function (data) { console.log(data); }',
    '});',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildXhr(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const lines = [
    'var xhr = new XMLHttpRequest();',
    `xhr.open(${JSON.stringify(method)}, ${JSON.stringify(url)});`,
    ...headers.map((h) => `xhr.setRequestHeader(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)});`),
    'xhr.onreadystatechange = function () {',
    '  if (xhr.readyState === 4) console.log(xhr.responseText);',
    '};',
    body ? `xhr.send(${JSON.stringify(body)});` : 'xhr.send();',
  ];
  return lines.join('\n');
}

function buildNodeNative(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  return [
    'const https = require("https");',
    'const http = require("http");',
    '',
    `const url = new URL(${JSON.stringify(url)});`,
    'const lib = url.protocol === "https:" ? https : http;',
    'const options = {',
    '  hostname: url.hostname,',
    '  port: url.port || (url.protocol === "https:" ? 443 : 80),',
    '  path: url.pathname + url.search,',
    `  method: ${JSON.stringify(method)},`,
    `  headers: ${JSON.stringify(hdrObj, null, 2).split('\n').join('\n  ')}`,
    '};',
    '',
    'const req = lib.request(options, (res) => {',
    "  let data = '';",
    "  res.on('data', (chunk) => (data += chunk));",
    "  res.on('end', () => console.log(data));",
    '});',
    "req.on('error', console.error);",
    body ? `req.write(${JSON.stringify(body)});` : null,
    'req.end();',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildNodeRequest(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  return [
    'var request = require("request");',
    'var options = {',
    `  method: ${JSON.stringify(method)},`,
    `  url: ${JSON.stringify(url)},`,
    `  headers: ${JSON.stringify(hdrObj, null, 2).split('\n').join('\n  ')},`,
    body ? `  body: ${JSON.stringify(body)}` : null,
    '};',
    'request(options, function (error, response) {',
    '  if (error) throw new Error(error);',
    '  console.log(response.body);',
    '});',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildNodeUnirest(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  return [
    'var unirest = require("unirest");',
    `var req = unirest(${JSON.stringify(method)}, ${JSON.stringify(url)})`,
    `  .headers(${JSON.stringify(hdrObj, null, 2).split('\n').join('\n  ')})`,
    body ? `  .send(${JSON.stringify(body)})` : null,
    '  .end(function (res) {',
    '    if (res.error) throw new Error(res.error);',
    '    console.log(res.body);',
    '  });',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildGo(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const lines = [
    'package main',
    '',
    'import (',
    '\t"fmt"',
    '\t"io"',
    '\t"net/http"',
    '\t"strings"',
    ')',
    '',
    'func main() {',
  ];
  if (body) {
    lines.push(`\tbody := strings.NewReader(${JSON.stringify(body)})`);
    lines.push(`\treq, err := http.NewRequest(${JSON.stringify(method)}, ${JSON.stringify(url)}, body)`);
  } else {
    lines.push(`\treq, err := http.NewRequest(${JSON.stringify(method)}, ${JSON.stringify(url)}, nil)`);
  }
  lines.push('\tif err != nil { panic(err) }');
  for (const h of headers) {
    lines.push(`\treq.Header.Set(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`);
  }
  lines.push('\tresp, err := http.DefaultClient.Do(req)');
  lines.push('\tif err != nil { panic(err) }');
  lines.push('\tdefer resp.Body.Close()');
  lines.push('\tdata, _ := io.ReadAll(resp.Body)');
  lines.push('\tfmt.Println(string(data))');
  lines.push('}');
  return lines.join('\n');
}

function buildJavaOkHttp(
  method: string,
  url: string,
  headers: HeaderEntry[],
  body: string,
  kotlin: boolean
): string {
  if (kotlin) {
    const lines = [
      'val client = OkHttpClient()',
      body
        ? `val body = ${JSON.stringify(body)}.toRequestBody("text/plain".toMediaType())`
        : 'val body: RequestBody? = null',
      'val request = Request.Builder()',
      `  .url(${JSON.stringify(url)})`,
      `  .method(${JSON.stringify(method)}, body)`,
      ...headers.map((h) => `  .addHeader(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`),
      '  .build()',
      'client.newCall(request).execute().use { response ->',
      '  println(response.body?.string())',
      '}',
    ];
    return lines.join('\n');
  }
  const lines = [
    'OkHttpClient client = new OkHttpClient();',
    '',
  ];
  if (body) {
    lines.push(`RequestBody body = RequestBody.create(${JSON.stringify(body)}, MediaType.parse("text/plain"));`);
    lines.push('Request request = new Request.Builder()');
    lines.push(`  .url(${JSON.stringify(url)})`);
    lines.push(`  .method(${JSON.stringify(method)}, body)`);
  } else {
    lines.push('Request request = new Request.Builder()');
    lines.push(`  .url(${JSON.stringify(url)})`);
    lines.push(`  .method(${JSON.stringify(method)}, null)`);
  }
  for (const h of headers) {
    lines.push(`  .addHeader(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`);
  }
  lines.push('  .build();');
  lines.push('');
  lines.push('try (Response response = client.newCall(request).execute()) {');
  lines.push('  System.out.println(response.body().string());');
  lines.push('}');
  return lines.join('\n');
}

function buildJavaNetHttp(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const lines = [
    'HttpClient client = HttpClient.newHttpClient();',
    'HttpRequest.Builder builder = HttpRequest.newBuilder()',
    `  .uri(URI.create(${JSON.stringify(url)}))`,
  ];
  for (const h of headers) {
    lines.push(`  .header(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`);
  }
  if (body) {
    lines.push(`  .method(${JSON.stringify(method)}, HttpRequest.BodyPublishers.ofString(${JSON.stringify(body)}));`);
  } else {
    lines.push(`  .method(${JSON.stringify(method)}, HttpRequest.BodyPublishers.noBody());`);
  }
  lines.push('HttpResponse<String> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());');
  lines.push('System.out.println(response.body());');
  return lines.join('\n');
}

function buildJavaAsyncHttp(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const prepare =
    method === 'GET' ? 'prepareGet'
      : method === 'PUT' ? 'preparePut'
        : method === 'DELETE' ? 'prepareDelete'
          : method === 'PATCH' ? 'preparePatch'
            : 'preparePost';
  return [
    'AsyncHttpClient client = Dsl.asyncHttpClient();',
    `Request request = client.${prepare}(${JSON.stringify(url)})`,
    ...headers.map((h) => `  .addHeader(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`),
    body ? `  .setBody(${JSON.stringify(body)})` : null,
    '  .build();',
    'Response response = client.executeRequest(request).get();',
    'System.out.println(response.getResponseBody());',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildJavaUnirest(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const lines = [
    `HttpResponse<String> response = Unirest.${method.toLowerCase()}(${JSON.stringify(url)})`,
    ...headers.map((h) => `  .header(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`),
    body ? `  .body(${JSON.stringify(body)})` : null,
    '  .asString();',
    'System.out.println(response.getBody());',
  ];
  return lines.filter(Boolean).join('\n');
}

function buildPhpCurl(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrArr = headers.map((h) => JSON.stringify(`${h.key}: ${h.value}`)).join(',\n  ');
  const lines = [
    '<?php',
    '$ch = curl_init();',
    `curl_setopt($ch, CURLOPT_URL, ${JSON.stringify(url)});`,
    'curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);',
    `curl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${JSON.stringify(method)});`,
  ];
  if (headers.length) lines.push(`curl_setopt($ch, CURLOPT_HTTPHEADER, [\n  ${hdrArr}\n]);`);
  if (body) lines.push(`curl_setopt($ch, CURLOPT_POSTFIELDS, ${JSON.stringify(body)});`);
  lines.push('$response = curl_exec($ch);');
  lines.push('curl_close($ch);');
  lines.push('echo $response;');
  return lines.join('\n');
}

function buildPhpGuzzle(method: string, url: string, headers: HeaderEntry[], body: string): string {
  const hdrObj = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  return [
    '<?php',
    '$client = new \\GuzzleHttp\\Client();',
    '$response = $client->request(',
    `  ${JSON.stringify(method)},`,
    `  ${JSON.stringify(url)},`,
    '  [',
    `    'headers' => ${JSON.stringify(hdrObj, null, 2).split('\n').join('\n    ')},`,
    body ? `    'body' => ${JSON.stringify(body)},` : null,
    '  ]',
    ');',
    'echo $response->getBody();',
  ]
    .filter(Boolean)
    .join('\n');
}
