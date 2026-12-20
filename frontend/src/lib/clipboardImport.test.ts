import { describe, expect, it } from 'vitest';
import { classifyClipboardImport } from './clipboardImport';

describe('classifyClipboardImport', () => {
  it('treats an empty clipboard as a blank HTTP tab', () => {
    expect(classifyClipboardImport('')).toEqual({ kind: 'empty' });
    expect(classifyClipboardImport('   \n')).toEqual({ kind: 'empty' });
  });

  it('opens an HTTP tab for an http(s) URL and keeps the query in the address', () => {
    expect(classifyClipboardImport('https://askable.com/zh-CN/docs/rest/curl?from=clip')).toEqual({
      kind: 'http',
      method: 'GET',
      url: 'https://askable.com/zh-CN/docs/rest/curl?from=clip',
      title: 'askable.com',
      reqSubTab: 'params',
    });
  });

  it('parses a cURL command into an HTTP tab and lands on the body', () => {
    const imported = classifyClipboardImport(
      `curl -X POST 'https://api.example.com/v1/users?active=1' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer clip-token' \\\n  -d '{"name":"clip"}'`
    );
    expect(imported.kind).toBe('http');
    if (imported.kind !== 'http') return;
    expect(imported.method).toBe('POST');
    expect(imported.url).toBe('https://api.example.com/v1/users?active=1');
    expect(imported.title).toBe('api.example.com');
    expect(imported.body).toBe('{"name":"clip"}');
    expect(imported.bodyType).toBe('json');
    expect(imported.reqSubTab).toBe('body');
    expect(imported.headers).toEqual(
      expect.arrayContaining([{ key: 'Authorization', value: 'Bearer clip-token' }])
    );
  });

  it('opens the raw HTTP editor and builds the address from Host', () => {
    const raw = 'POST /v1/raw HTTP/1.1\r\nHost: raw.example.com\r\nContent-Type: text/plain\r\n\r\nhello-raw';
    expect(classifyClipboardImport(raw)).toEqual({
      kind: 'raw',
      method: 'POST',
      url: 'http://raw.example.com/v1/raw',
      title: 'raw.example.com',
      body: 'POST /v1/raw HTTP/1.1\nHost: raw.example.com\nContent-Type: text/plain\n\nhello-raw',
    });
  });

  it('opens a WebSocket tab for ws and wss URLs', () => {
    expect(classifyClipboardImport('wss://echo.websocket.org/room')).toEqual({
      kind: 'websocket',
      url: 'wss://echo.websocket.org/room',
      title: 'echo.websocket.org',
    });
    expect(classifyClipboardImport('ws://127.0.0.1:8080/socket').kind).toBe('websocket');
  });

  it('ignores plain text, hostless URLs, and a broken cURL command', () => {
    expect(classifyClipboardImport('just some notes, not a request')).toEqual({
      kind: 'unrecognized',
    });
    expect(classifyClipboardImport('https:///only-path')).toEqual({
      kind: 'unrecognized',
    });
    expect(classifyClipboardImport('wss:///only-path')).toEqual({
      kind: 'unrecognized',
    });
    expect(classifyClipboardImport('curl')).toEqual({ kind: 'unrecognized' });
  });

  it('extracts template host as title for URLs with env vars', () => {
    expect(classifyClipboardImport('https://{{host}}/v1/ping?from=clip')).toEqual({
      kind: 'http',
      method: 'GET',
      url: 'https://{{host}}/v1/ping?from=clip',
      title: '{{host}}',
      reqSubTab: 'params',
    });
  });
});
