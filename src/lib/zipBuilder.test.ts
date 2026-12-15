import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCrc32, createZipBytes } from './zipBuilder';

test('computeCrc32 matches standard IEEE 802.3 check value for 123456789', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);
});

test('createZipBytes emits valid Local File Headers, Central Directory, and EOCD signatures', () => {
  const zip = createZipBytes([
    { path: 'Makefile', content: 'all:\n\techo qnx\n' },
    { path: 'src/neutrino_ipc_server.c', content: 'int main(void) { return 0; }\n' },
  ]);

  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // First local file header signature PK\x03\x04
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  // EOCD signature PK\x05\x06 at end (-22 bytes)
  const eocdOffset = zip.byteLength - 22;
  assert.equal(dv.getUint32(eocdOffset, true), 0x06054b50);
  // Total entries = 2
  assert.equal(dv.getUint16(eocdOffset + 8, true), 2);
  assert.equal(dv.getUint16(eocdOffset + 10, true), 2);
  // Central directory starts at offset indicated in EOCD
  const cdOffset = dv.getUint32(eocdOffset + 16, true);
  assert.equal(dv.getUint32(cdOffset, true), 0x02014b50);
});
