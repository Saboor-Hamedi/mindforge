/**
 * @file tests/security-and-appdata.test.ts
 * @description Regression tests for string-safe JSONC stripping, strict DB SSL verification,
 * and API Origin-guard enforcement.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { stripJsoncComments } from '../src/utils/appdata/appdataTransport';
import { buildSslConfig } from '../src/server/dbRoutes';
import { createApiOriginGuard } from '../src/server/securityHeaders';

test('stripJsoncComments strips comments and trailing commas without corrupting string literals', () => {
  const input = `{
    // line comment
    "brace": "keep, } intact",
    "bracket": "keep, ] intact",
    "url": "https://example.com/a/*not-comment*/b",
    "arr": [1, 2, /* inline */ ],
    "nested": { "k": "v", },
  }`;
  const parsed = JSON.parse(stripJsoncComments(input)) as Record<string, unknown>;
  assert.equal(parsed.brace, 'keep, } intact');
  assert.equal(parsed.bracket, 'keep, ] intact');
  assert.equal(parsed.url, 'https://example.com/a/*not-comment*/b');
  assert.deepEqual(parsed.arr, [1, 2]);
  assert.deepEqual(parsed.nested, { k: 'v' });
});

test('stripJsoncComments preserves double trailing commas as invalid JSON rather than masking syntax errors', () => {
  const stripped = stripJsoncComments('{"a": 1,,}');
  assert.throws(() => JSON.parse(stripped));
});

test('buildSslConfig enforces certificate verification for require and verify-full modes', () => {
  assert.deepEqual(buildSslConfig('require', 'postgresql'), { rejectUnauthorized: true });
  assert.deepEqual(buildSslConfig('verify-full', 'postgresql'), { rejectUnauthorized: true });
  assert.equal(buildSslConfig('disable', 'postgresql'), false);
  assert.equal(buildSslConfig('prefer', 'postgresql'), undefined);

  assert.deepEqual(buildSslConfig('require', 'mysql'), { rejectUnauthorized: true });
  assert.deepEqual(buildSslConfig('verify-full', 'mariadb'), { rejectUnauthorized: true });
  assert.equal(buildSslConfig('disable', 'mysql'), undefined);
  assert.equal(buildSslConfig('prefer', 'mariadb'), undefined);
});

function runOriginGuard(headers: Record<string, string>): { nextCalled: boolean; statusCode: number } {
  const guard = createApiOriginGuard();
  let nextCalled = false;
  let statusCode = 200;
  const req = {
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
  const res = {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: () => res,
  } as unknown as Response;

  guard(req, res, () => {
    nextCalled = true;
  });
  return { nextCalled, statusCode };
}

test('createApiOriginGuard allows same-origin, forwarded preview host, loopback, and missing origin', () => {
  assert.deepEqual(runOriginGuard({ host: 'example.com' }), { nextCalled: true, statusCode: 200 });
  assert.deepEqual(
    runOriginGuard({ origin: 'https://preview.run.app', 'x-forwarded-host': 'preview.run.app, proxy.internal' }),
    { nextCalled: true, statusCode: 200 }
  );
  assert.deepEqual(runOriginGuard({ origin: 'http://localhost:3000', host: 'localhost:3000' }), {
    nextCalled: true,
    statusCode: 200,
  });
  assert.deepEqual(runOriginGuard({ origin: 'http://127.0.0.1:1420', host: '127.0.0.1:3000' }), {
    nextCalled: true,
    statusCode: 200,
  });
  assert.deepEqual(runOriginGuard({ origin: 'https://tauri.localhost', host: '127.0.0.1:3000' }), {
    nextCalled: true,
    statusCode: 200,
  });
});

test('createApiOriginGuard blocks cross-origin and malformed browser Origin headers', () => {
  assert.deepEqual(
    runOriginGuard({ origin: 'https://evil.example', host: 'my-ide.run.app' }),
    { nextCalled: false, statusCode: 403 }
  );
  assert.deepEqual(
    runOriginGuard({ origin: 'not-a-valid-url', host: 'my-ide.run.app' }),
    { nextCalled: false, statusCode: 403 }
  );
});
