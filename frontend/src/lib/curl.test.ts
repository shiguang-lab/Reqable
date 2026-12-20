import { describe, expect, it } from 'vitest';
import { buildCurlFromParts, parseCurl } from './curl';

describe('parseCurl', () => {
  it('parses method headers and body', () => {
    const cmd = `curl -X POST 'https://httpbin.org/post' \\
  -H 'Content-Type: application/json' \\
  -H 'X-Token: abc' \\
  --data-raw '{"a":1}'`;
    const parsed = parseCurl(cmd);
    expect(parsed).not.toBeNull();
    expect(parsed!.method).toBe('POST');
    expect(parsed!.url).toBe('https://httpbin.org/post');
    expect(parsed!.headers).toEqual(
      expect.arrayContaining([
        { key: 'Content-Type', value: 'application/json' },
        { key: 'X-Token', value: 'abc' },
      ])
    );
    expect(parsed!.body).toBe('{"a":1}');
    expect(parsed!.bodyType).toBe('json');
  });

  it('defaults GET without body', () => {
    const parsed = parseCurl('curl https://example.com/path');
    expect(parsed?.method).toBe('GET');
    expect(parsed?.url).toBe('https://example.com/path');
  });

  it('parses and exports multipart form fields', () => {
    const parsed = parseCurl(`curl 'https://example.com/upload' -F 'title=hello' -F 'file=@photo.png'`);
    expect(parsed?.bodyType).toBe('form-data');
    expect(parsed?.body).toContain('title');
    expect(parsed?.body).toContain('photo.png');
    const exported = buildCurlFromParts('POST', 'https://example.com/upload', [], parsed?.body, 'form-data');
    expect(exported).toContain("-F 'title=hello'");
    expect(exported).toContain("-F 'file=@photo.png'");
  });

  it('round-trips with buildCurlFromParts', () => {
    const curl = buildCurlFromParts(
      'PUT',
      'https://api.example.com/v1',
      [{ key: 'Accept', value: 'application/json' }],
      '{"x":true}',
      'json'
    );
    const parsed = parseCurl(curl);
    expect(parsed?.method).toBe('PUT');
    expect(parsed?.url).toBe('https://api.example.com/v1');
    expect(parsed?.body).toContain('x');
  });

  it('preserves multiline JSON, ANSI-C quoting, -b cookies, and -G query data', () => {
    const multiline = `curl 'https://api.example.com/v1/items' \\
  -b 'sid=abc; theme=dark' \\
  -A 'CustomAgent/2.0' \\
  --data-raw $'{\\n  "name": "a   b"\\n}'`;
    const p1 = parseCurl(multiline);
    expect(p1).not.toBeNull();
    expect(p1!.method).toBe('POST');
    expect(p1!.bodyType).toBe('json');
    expect(p1!.body).toBe('{\n  "name": "a   b"\n}');
    expect(p1!.headers).toEqual(
      expect.arrayContaining([
        { key: 'Cookie', value: 'sid=abc; theme=dark' },
        { key: 'User-Agent', value: 'CustomAgent/2.0' },
      ])
    );

    const getWithData = `curl -G 'https://api.example.com/search' -d 'q=askable' -d 'page=2' -o out.json`;
    const p2 = parseCurl(getWithData);
    expect(p2).not.toBeNull();
    expect(p2!.method).toBe('GET');
    expect(p2!.url).toBe('https://api.example.com/search?q=askable&page=2');
    expect(p2!.body).toBe('');
    expect(p2!.bodyType).toBe('none');
  });
});
