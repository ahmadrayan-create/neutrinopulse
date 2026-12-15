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

test('verifyQnxSystem passes valid deterministic topology and computes SMP coreMetrics', () => {
  const report = verifyQnxSystem(baseSafePreset);
  assert.equal(report.isDeterministicSafe, true);
  assert.equal(report.totalCpuUtilizationPct, 12);
  assert.equal(report.coreMetrics.length, 2);
  assert.equal(report.coreMetrics[0].utilizationPct, 8);
  assert.equal(report.coreMetrics[1].utilizationPct, 4);
  assert.ok(report.issues.every((i) => i.severity === 'PASS'));
});

test('detectMsgSendCycles catches circular MsgSend deadlock, core overload, and autoFix resolves all', () => {
  const broken: QnxSystemPreset = {
    ...baseSafePreset,
    nodes: [
      { ...baseSafePreset.nodes[0], priority: 35, wcetUs: 3600, periodUs: 5000, coreAffinity: 0 },
      { ...baseSafePreset.nodes[1], priority: 10, wcetUs: 2200, periodUs: 5000, coreAffinity: 0 },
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

test('SMP multi-core: 60% on Core 0 + 60% on Core 1 passes QNX-WCET-003', () => {
  const smpBalanced: QnxSystemPreset = {
    ...baseSafePreset,
    nodes: [
      { ...baseSafePreset.nodes[0], wcetUs: 3000, periodUs: 5000, coreAffinity: 0, priority: 24 },
      { ...baseSafePreset.nodes[1], wcetUs: 3000, periodUs: 5000, coreAffinity: 1, priority: 30 },
    ],
  };
  const report = verifyQnxSystem(smpBalanced);
  assert.equal(report.totalCpuUtilizationPct, 120);
  assert.equal(report.isDeterministicSafe, true);
  assert.ok(report.issues.some((i) => i.ruleCode === 'QNX-WCET-003' && i.severity === 'PASS'));
});

test('RMPA check flags shorter-period task with lower priority on shared core and autoFix repairs it', () => {
  const rmpaBad: QnxSystemPreset = {
    ...baseSafePreset,
    nodes: [
      { ...baseSafePreset.nodes[0], wcetUs: 200, periodUs: 2000, priority: 15, coreAffinity: 0 },
      { ...baseSafePreset.nodes[1], wcetUs: 400, periodUs: 10000, priority: 25, coreAffinity: 0 },
    ],
    edges: [],
  };
  const before = verifyQnxSystem(rmpaBad);
  assert.equal(before.isDeterministicSafe, false);
  assert.ok(before.issues.some((i) => i.ruleCode === 'QNX-SCHED-002' && i.severity === 'WARNING'));

  const fixed = autoFixQnxSystem(rmpaBad);
  const after = verifyQnxSystem(fixed);
  assert.equal(after.isDeterministicSafe, true);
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
  assert.equal(report.coreMetrics.length, 0);
});
