import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QNX_PRESETS } from '../data/presets';
import { generateQnxArtifacts } from './qnxArtifactGenerator';

test('generateQnxArtifacts produces unified dispatch_t QNX SDP 8.0 C, Makefile, CMakeLists, and IFS outputs', () => {
  const artifacts = generateQnxArtifacts(DEFAULT_QNX_PRESETS[0]);
  assert.ok(artifacts.serverC.includes('<sys/neutrino.h>'));
  assert.ok(artifacts.serverC.includes('<sys/stat.h>'));
  assert.ok(artifacts.serverC.includes('dispatch_create()'));
  assert.ok(artifacts.serverC.includes('name_attach(dpp,'));
  assert.ok(artifacts.serverC.includes('resmgr_attach('));
  assert.ok(artifacts.serverC.includes('message_attach('));
  assert.ok(artifacts.serverC.includes('dispatch_handler(ctp)'));
  assert.ok(artifacts.clientC.includes('TimerTimeout('));
  assert.ok(artifacts.clientC.includes('MsgSend('));
  assert.ok(artifacts.makefile.includes('-Vgcc_ntox86_64'));
  assert.ok(artifacts.cmakeLists.includes('add_executable('));
  assert.ok(artifacts.cmakeToolchain.includes('set(CMAKE_SYSTEM_NAME QNX)'));
  assert.ok(artifacts.ifsBuildFile.includes('procnto-smp-instr'));
  assert.ok(artifacts.ifsBuildFile.includes('devc-ser8250'));
  assert.ok(artifacts.ifsBuildFile.includes('reopen /dev/ser1'));
});

test('generateQnxArtifacts switches qcc flags and serial driver for aarch64le RPi 5 preset', () => {
  const rpi5Preset = DEFAULT_QNX_PRESETS[3];
  const artifacts = generateQnxArtifacts(rpi5Preset);
  assert.ok(artifacts.ifsBuildFile.includes('startup-bcm2712-rpi5'));
  assert.ok(artifacts.ifsBuildFile.includes('devc-serminiuart'));
  assert.ok(artifacts.cmakeToolchain.includes('-Vgcc_ntoaarch64le'));
});

test('generateQnxArtifacts emits Pulse_Async code and avoids 1-node Makefile target collision', () => {
  const singleNodeWithPulse = {
    ...DEFAULT_QNX_PRESETS[1],
    nodes: [DEFAULT_QNX_PRESETS[1].nodes[0]],
    edges: [
      {
        id: 'e-pulse',
        fromNodeId: DEFAULT_QNX_PRESETS[1].nodes[0].id,
        toNodeId: DEFAULT_QNX_PRESETS[1].nodes[0].id,
        mechanism: 'Pulse_Async' as const,
        payloadBytes: 64,
        timeoutUs: 0,
        channelSymbol: 'SELF_PULSE',
      },
    ],
  };
  const artifacts = generateQnxArtifacts(singleNodeWithPulse);
  assert.ok(artifacts.clientC.includes('MsgSendPulse('));
  assert.ok(artifacts.makefile.includes('build/motion_safety_mon_client'));
  assert.equal(artifacts.ifsBuildFile.includes('libpps.so'), false);
});
