import type { QnxSystemPreset, VerificationReport } from '../types/qnx';

export type SynthesisSource = 'gemini' | 'deterministic-fallback';

function buildDeterministicTopologyFromPrompt(prompt: string): QnxSystemPreset {
  const lower = prompt.toLowerCase();
  const isRpi5 = lower.includes('rpi') || lower.includes('raspberry') || lower.includes('arm') || lower.includes('aarch64');
  const isMedical = lower.includes('medical') || lower.includes('pump') || lower.includes('ecg') || lower.includes('patient');
  const isDriver = lower.includes('driver') || lower.includes('pcie') || lower.includes('spi') || lower.includes('can') || lower.includes('i2c');
  const wantsFault = lower.includes('deadlock') || lower.includes('fault') || lower.includes('inversion');

  const targetArch = isRpi5 ? 'aarch64le' : 'x86_64';
  const boardProfile = isRpi5 ? 'rpi5-bcm2712' : 'qemu-x86_64';
  const domain: QnxSystemPreset['domain'] = isMedical
    ? 'Robotics & Medical'
    : isDriver
      ? 'Low-Level Driver'
      : 'Automotive SDV';

  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'custom-qnx';

  const sensorName = isDriver ? 'pcie_dma_resmgr' : isMedical ? 'sensor_acq_resmgr' : 'can_gateway_resmgr';
  const workerName = isDriver ? 'ringbuf_worker_srv' : isMedical ? 'dosage_guard_srv' : 'control_planner_srv';
  const actuatorName = isDriver ? 'irq_dispatch_srv' : isMedical ? 'valve_actuator_srv' : 'drive_actuator_srv';

  return {
    id: `synth-${slug}-${Date.now().toString(36)}`,
    name: `Synthesized: ${prompt.slice(0, 48)}${prompt.length > 48 ? '...' : ''}`,
    domain,
    summary: `Synthesized QNX SDP 8.0 microkernel topology for "${prompt}" targeting ${boardProfile} (${targetArch}).`,
    nodes: [
      {
        id: 'synth-n1',
        name: sensorName,
        role: 'resmgr',
        priority: wantsFault ? 32 : 24,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 380,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['resmgr_attach', 'iofunc_func_init', 'ThreadCtl'],
        ppsPath: `/dev/${slug.slice(0, 12)}0`,
        description: 'User-space hardware acquisition resource manager isolated from kernel space.',
      },
      {
        id: 'synth-n2',
        name: workerName,
        role: 'server',
        priority: wantsFault ? 12 : 28,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 640,
        periodUs: 10000,
        coreAffinity: 1,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply', 'ClockCycles'],
        description: 'Deterministic SCHED_FIFO processing server handling synchronous IPC frames.',
      },
      {
        id: 'synth-n3',
        name: actuatorName,
        role: 'server',
        priority: 32,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 220,
        periodUs: 5000,
        coreAffinity: 2,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply'],
        description: 'High-priority actuation server guaranteeing bounded microsecond dispatch.',
      },
      {
        id: 'synth-n4',
        name: 'pps_telemetry_pub',
        role: 'pps_broker',
        priority: 16,
        schedPolicy: 'SCHED_RR',
        wcetUs: 180,
        periodUs: 10000,
        coreAffinity: 3,
        apiPrimitives: ['open', 'write', 'MsgDeliverEvent'],
        ppsPath: `/pps/${slug.slice(0, 12)}/status`,
        description: 'Non-blocking QNX POSIX Publish-Subscribe telemetry node.',
      },
    ],
    edges: [
      {
        id: 'synth-e1',
        fromNodeId: 'synth-n1',
        toNodeId: 'synth-n2',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 256,
        timeoutUs: 1000,
        channelSymbol: 'ACQ_TO_WORKER_CHID',
      },
      ...(wantsFault
        ? [
            {
              id: 'synth-e-fault',
              fromNodeId: 'synth-n2',
              toNodeId: 'synth-n1',
              mechanism: 'MsgSend_Sync' as const,
              payloadBytes: 64,
              timeoutUs: 1000,
              channelSymbol: 'FAULT_BACK_CHID',
            },
          ]
        : []),
      {
        id: 'synth-e2',
        fromNodeId: 'synth-n2',
        toNodeId: 'synth-n3',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 64,
        timeoutUs: 500,
        channelSymbol: 'ACTUATOR_CMD_CHID',
      },
      {
        id: 'synth-e3',
        fromNodeId: 'synth-n2',
        toNodeId: 'synth-n4',
        mechanism: 'PPS_Delta',
        payloadBytes: 128,
        timeoutUs: 0,
        channelSymbol: 'PPS_DELTA_NOTIFY',
      },
    ],
    buildConfig: {
      targetArch,
      boardProfile,
      qccFlags: [archFlag(targetArch), '-Wall', '-O2', '-g'],
      enablePps: true,
      enableSlog2: true,
      bootScriptSnippet: `[virtual=${targetArch},${targetArch === 'x86_64' ? 'bios' : 'raw'}] .bootstrap = {\n    procnto-smp-instr -v\n}\n[+script] .script = {\n    slogger2 &\n    pps -m /pps &\n}`,
    },
  };
}

function archFlag(arch: 'x86_64' | 'aarch64le'): string {
  return arch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';
}

export async function synthesizeTopologyFromPrompt(
  prompt: string
): Promise<{ preset: QnxSystemPreset; source: SynthesisSource }> {
  try {
    const res = await fetch('/api/gemini/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });
    if (!res.ok) {
      return {
        preset: buildDeterministicTopologyFromPrompt(prompt),
        source: 'deterministic-fallback',
      };
    }
    const data = await res.json();
    const topo = data?.topology;
    if (!topo || !Array.isArray(topo.nodes) || topo.nodes.length === 0) {
      return {
        preset: buildDeterministicTopologyFromPrompt(prompt),
        source: 'deterministic-fallback',
      };
    }

    const arch: 'x86_64' | 'aarch64le' = topo.targetArch === 'aarch64le' ? 'aarch64le' : 'x86_64';
    const boardProfile =
      topo.boardProfile === 'rpi5-bcm2712' || topo.boardProfile === 'qemu-aarch64le'
        ? topo.boardProfile
        : arch === 'aarch64le'
          ? 'qemu-aarch64le'
          : 'qemu-x86_64';

    const preset: QnxSystemPreset = {
      id: `gemini-${Date.now().toString(36)}`,
      name: String(topo.name || 'Synthesized QNX Pipeline'),
      domain:
        topo.domain === 'Robotics & Medical' || topo.domain === 'Low-Level Driver'
          ? topo.domain
          : 'Automotive SDV',
      summary: String(topo.summary || prompt),
      nodes: topo.nodes,
      edges: Array.isArray(topo.edges) ? topo.edges : [],
      buildConfig: {
        targetArch: arch,
        boardProfile,
        qccFlags: [archFlag(arch), '-Wall', '-O2', '-g'],
        enablePps: Boolean(topo.enablePps ?? true),
        enableSlog2: true,
        bootScriptSnippet: `[virtual=${arch},${arch === 'x86_64' ? 'bios' : 'raw'}] .bootstrap = {\n    procnto-smp-instr -v\n}\n[+script] .script = {\n    slogger2 &\n    ${topo.enablePps !== false ? 'pps -m /pps &' : ''}\n}`,
      },
    };
    return { preset, source: 'gemini' };
  } catch {
    return {
      preset: buildDeterministicTopologyFromPrompt(prompt),
      source: 'deterministic-fallback',
    };
  }
}

export async function explainVerificationReport(
  preset: QnxSystemPreset,
  report: VerificationReport
): Promise<{ analysis: string; source: SynthesisSource }> {
  const buildLocalSummary = () => {
    const failed = report.issues.filter((i) => i.severity !== 'PASS');
    if (failed.length === 0) {
      return `Deterministic Audit Summary (${report.executionTimeMs.toFixed(2)} ms): All ${preset.nodes.length} QNX Neutrino processes satisfy acyclic MsgSend() ordering, SCHED_FIFO priority ceiling alignment, and Rate-Monotonic Utilization (${report.totalCpuUtilizationPct.toFixed(1)}% <= ${report.rmaBoundPct.toFixed(1)}% bound).`;
    }
    return failed
      .map((i) => `[${i.ruleCode} ${i.severity}] ${i.title} — ${i.remediation}`)
      .join('\n');
  };

  try {
    const res = await fetch('/api/gemini/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset, report }),
    });
    if (!res.ok) {
      return { analysis: buildLocalSummary(), source: 'deterministic-fallback' };
    }
    const data = await res.json();
    if (!data?.analysis) {
      return { analysis: buildLocalSummary(), source: 'deterministic-fallback' };
    }
    return { analysis: data.analysis, source: 'gemini' };
  } catch {
    return { analysis: buildLocalSummary(), source: 'deterministic-fallback' };
  }
}
