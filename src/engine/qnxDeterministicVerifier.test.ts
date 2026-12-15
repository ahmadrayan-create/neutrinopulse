import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoFixQnxSystem,
  computeRmaBoundPct,
  detectMsgSendCycles,
  verifyQnxSystem,
} from './qnxDeterministicVerifier';
import type { QnxSystemPreset } from '../types/qnx';

const baseSafePreset: QnxSystemPreset = {
  id: 'test-safe',
  name: 'Safe SDV Pipeline',
  domain: 'Automotive SDV',
  summary: 'Verified test topology',
  nodes: [
    {
      id: 'n1',
      name: 'lidar_resmgr',
      role: 'resmgr',
      priority: 24,
      schedPolicy: 'SCHED_FIFO',
      wcetUs: 400,
      periodUs: 5000,
      coreAffinity: 0,
      apiPrimitives: ['resmgr_attach', 'iofunc_func_init'],
      description: 'Sensor resource manager',
    },
    {
      id: 'n2',
      name: 'brake_srv',
      role: 'server',
      priority: 30,
      schedPolicy: 'SCHED_FIFO',
      wcetUs: 200,
      periodUs: 5000,
      coreAffinity: 1,
      apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply'],
      description: 'Brake actuator server',
    },
  ],
  edges: [
    {
      id: 'e1',
      fromNodeId: 'n1',
      toNodeId: 'n2',
      mechanism: 'MsgSend_Sync',
      payloadBytes: 128,
      timeoutUs: 1000,
      channelSymbol: 'BRAKE_CHID',
    },
  ],
  buildConfig: {
    targetArch: 'x86_64',
    boardProfile: 'qemu-x86_64',
    qccFlags: ['-Vgcc_ntox86_64', '-Wall', '-O2'],
    enablePps: true,
    enableSlog2: true,
    bootScriptSnippet: '[virtual=x86_64,bios]\nprocnto-smp-instr\n[+script]\n    pps -m /pps &',
  },
};

test('computeRmaBoundPct matches Liu & Layland formula', () => {
  assert.equal(computeRmaBoundPct(1), 100);
  const bound2 = computeRmaBoundPct(2);
  assert.ok(bound2 > 82.8 && bound2 < 82.9);
});

test('verifyQnxSystem passes valid deterministic topology', () => {
  const report = verifyQnxSystem(baseSafePreset);
  assert.equal(report.isDeterministicSafe, true);
  assert.equal(report.totalCpuUtilizationPct, 12);
  assert.ok(report.issues.every((i) => i.severity === 'PASS'));
});

test('detectMsgSendCycles catches circular MsgSend deadlock and autoFix resolves it', () => {
  const broken: QnxSystemPreset = {
    ...baseSafePreset,
    nodes: [
      { ...baseSafePreset.nodes[0], priority: 35, wcetUs: 4500, periodUs: 5000 },
      { ...baseSafePreset.nodes[1], priority: 10, wcetUs: 3000, periodUs: 5000 },
    ],
    edges: [
      ...baseSafePreset.edges,
      {
        id: 'e2',
        fromNodeId: 'n2',
        toNodeId: 'n1',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 64,
        timeoutUs: 500,
        channelSymbol: 'BACK_CHID',
      },
    ],
  };

  const cycles = detectMsgSendCycles(broken.nodes, broken.edges);
  assert.equal(cycles.cyclePaths.length, 1);

  const reportBefore = verifyQnxSystem(broken);
  assert.equal(reportBefore.isDeterministicSafe, false);
  assert.ok(reportBefore.issues.some((i) => i.ruleCode === 'QNX-IPC-001' && i.severity === 'CRITICAL'));
  assert.ok(reportBefore.issues.some((i) => i.ruleCode === 'QNX-SCHED-002' && i.severity === 'WARNING'));
  assert.ok(reportBefore.issues.some((i) => i.ruleCode === 'QNX-WCET-003' && i.severity === 'CRITICAL'));

  const fixed = autoFixQnxSystem(broken);
  const reportAfter = verifyQnxSystem(fixed);
  assert.equal(reportAfter.isDeterministicSafe, true);
});

test('verifyQnxSystem handles empty node list without NaN', () => {
  const emptyPreset: QnxSystemPreset = {
    ...baseSafePreset,
    nodes: [],
    edges: [],
  };
  const report = verifyQnxSystem(emptyPreset);
  assert.equal(Number.isNaN(report.totalCpuUtilizationPct), false);
  assert.equal(report.totalCpuUtilizationPct, 0);
});
