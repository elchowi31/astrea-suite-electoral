import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APK_NAME, LATEST_APK_URL, describeRelease, detectPlatform, installPageUrl } from '../src/install/installInfo.ts';

test('el botón apunta siempre al APK más reciente con el nombre que publica el flujo', () => {
  assert.equal(LATEST_APK_URL, 'https://github.com/elchowi31/astrea-suite-electoral/releases/latest/download/Astrea-Suite-release.apk');
  const workflow = readFileSync('.github/workflows/android-release.yml', 'utf8');
  assert.ok(workflow.includes(`release/${APK_NAME}`));
  assert.ok(readFileSync('instalar.html', 'utf8').includes(LATEST_APK_URL));
});

test('el enlace compartido usa el dominio público fuera del navegador', () => {
  assert.equal(installPageUrl({ protocol: 'https:', hostname: 'localhost', origin: 'https://localhost' }), 'https://astrea-suite-electoral.vercel.app/instalar');
  assert.equal(installPageUrl({ protocol: 'https:', hostname: 'astrea.example', origin: 'https://astrea.example' }), 'https://astrea.example/instalar');
});

test('detecta Android, iPhone y computador', () => {
  assert.equal(detectPlatform('Mozilla/5.0 (Linux; Android 14; SM-A146M)'), 'android');
  assert.equal(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'ios');
  assert.equal(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'other');
});

test('resume la versión publicada y descarta versiones sin APK', () => {
  const info = describeRelease({ tag_name: 'v1.4.2', published_at: '2026-12-15T20:00:00Z', assets: [{ name: APK_NAME, size: 4718592, browser_download_url: 'https://github.com/x/y/releases/download/v1.4.2/Astrea-Suite-release.apk' }] });
  assert.equal(info?.version, '1.4.2');
  assert.match(info!.text, /^Versión 1\.4\.2 · publicada el 15 de diciembre de 2026 · 4\.5 MB$/);
  assert.equal(describeRelease({ tag_name: 'v1', assets: [] }), null);
});

test('Vercel sirve /instalar antes de la app y permite consultar la versión', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const sources = config.rewrites.map((rule: { source: string }) => rule.source);
  assert.ok(sources.indexOf('/instalar') >= 0 && sources.indexOf('/instalar') < sources.indexOf('/(.*)'));
  const csp = config.headers.flatMap((rule: { headers: { key: string; value: string }[] }) => rule.headers).find((header: { key: string }) => header.key === 'Content-Security-Policy').value;
  assert.match(csp, /connect-src[^;]*https:\/\/api\.github\.com/);
});
