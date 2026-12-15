import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QNX_PRESETS } from '../data/presets';
import { generateQnxArtifacts } from './qnxArtifactGenerator';

test('generateQnxArtifacts produces authentic QNX SDP 8.0 C, Makefile, CMake, and IFS outputs', () => {
  const artifacts = generateQnxArtifacts(DEFAULT_QNX_PRESETS[0]);
  assert.ok(artifacts.serverC.includes('<sys/neutrino.h>'));
  assert.ok(artifacts.serverC.includes('resmgr_attach('));
  assert.ok(artifacts.serverC.includes('MsgReceive('));
  assert.ok(artifacts.clientC.includes('TimerTimeout('));
  assert.ok(artifacts.clientC.includes('MsgSend('));
  assert.ok(artifacts.makefile.includes('-Vgcc_ntox86_64'));
  assert.ok(artifacts.cmakeToolchain.includes('set(CMAKE_SYSTEM_NAME QNX)'));
  assert.ok(artifacts.ifsBuildFile.includes('procnto-smp-instr'));
});

test('generateQnxArtifacts switches qcc flags for aarch64le RPi 5 preset', () => {
  const rpi5Preset = DEFAULT_QNX_PRESETS[3];
  const artifacts = generateQnxArtifacts(rpi5Preset);
  assert.ok(artifacts.ifsBuildFile.includes('startup-bcm2712-rpi5'));
  assert.ok(artifacts.cmakeToolchain.includes('-Vgcc_ntoaarch64le'));
});
