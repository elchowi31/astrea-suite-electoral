import test from 'node:test';
import assert from 'node:assert/strict';
process.env.ASTREA_FIREBASE_TEST_EMULATORS ??= 'false';
const { awaitServerAck } = await import('../src/lib/firebase.ts');

test('Una escritura que el servidor nunca confirma deja de esperar y explica la causa', async () => {
  await assert.rejects(awaitServerAck(new Promise<void>(() => {}), 'cargar', 30), /no confirmó.*cuota diaria/s);
});

test('Una escritura confirmada termina sin error', async () => {
  await awaitServerAck(Promise.resolve(), 'eliminar', 30);
});
