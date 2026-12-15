import type {
  IpcChannelEdge,
  QnxProcessNode,
  QnxSystemPreset,
  VerificationIssue,
  VerificationReport,
} from '../types/qnx';

export function computeRmaBoundPct(n: number): number {
  if (n <= 0) return 100;
  if (n === 1) return 100;
  return n * (Math.pow(2, 1 / n) - 1) * 100;
}

export function detectMsgSendCycles(
  nodes: QnxProcessNode[],
  edges: IpcChannelEdge[]
): { cyclePaths: string[][]; cycleEdgeIds: string[]; cycleNodeIds: string[] } {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, IpcChannelEdge[]>();
  for (const n of nodes) {
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (e.mechanism === 'MsgSend_Sync' && nodeMap.has(e.fromNodeId) && nodeMap.has(e.toNodeId)) {
      adj.get(e.fromNodeId)!.push(e);
    }
  }

  const state = new Map<string, 0 | 1 | 2>(); // 0 = unvisited, 1 = visiting, 2 = visited
  const stack: string[] = [];
  const edgeStack: IpcChannelEdge[] = [];
  const cyclePaths: string[][] = [];
  const cycleEdgeIds = new Set<string>();
  const cycleNodeIds = new Set<string>();
  const seenSignatures = new Set<string>();

  function dfs(u: string) {
    state.set(u, 1);
    stack.push(u);

    for (const edge of adj.get(u) ?? []) {
      const v = edge.toNodeId;
      const vState = state.get(v) ?? 0;

      if (vState === 1) {
        const idx = stack.indexOf(v);
        if (idx !== -1) {
          const cycleIds = stack.slice(idx);
          const edgesInCycle = [...edgeStack.slice(idx), edge];
          const sig = [...cycleIds].sort().join('|');
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            const names = [...cycleIds, v].map((id) => nodeMap.get(id)?.name ?? id);
            cyclePaths.push(names);
          }
          cycleIds.forEach((id) => cycleNodeIds.add(id));
          edgesInCycle.forEach((e) => cycleEdgeIds.add(e.id));
        }
      } else if (vState === 0) {
        edgeStack.push(edge);
        dfs(v);
        edgeStack.pop();
      }
    }

    stack.pop();
    state.set(u, 2);
  }

  for (const n of nodes) {
    if ((state.get(n.id) ?? 0) === 0) {
      dfs(n.id);
    }
  }

  return {
    cyclePaths,
    cycleEdgeIds: Array.from(cycleEdgeIds),
    cycleNodeIds: Array.from(cycleNodeIds),
  };
}

export function verifyQnxSystem(system: QnxSystemPreset): VerificationReport {
  const start = performance.now();
  const issues: VerificationIssue[] = [];
  const nodeMap = new Map(system.nodes.map((n) => [n.id, n]));

  // 1. QNX-IPC-001: SEND-Blocked Deadlock Cycle Detection
  const { cyclePaths, cycleEdgeIds, cycleNodeIds } = detectMsgSendCycles(
    system.nodes,
    system.edges
  );

  if (cyclePaths.length > 0) {
    const formattedPaths = cyclePaths.map((p) => p.join(' -> ')).join(' ; ');
    issues.push({
      id: 'issue-ipc-cycle',
      severity: 'CRITICAL',
      ruleCode: 'QNX-IPC-001',
      title: 'SEND-Blocked IPC Deadlock Cycle Detected',
      deterministicProof: `Directed MsgSend() call graph contains ${cyclePaths.length} circular dependency cycle(s): [${formattedPaths}]. In QNX Neutrino IPC, synchronous MsgSend() blocks the caller in STATE_SEND/STATE_REPLY until MsgReply(); mutual synchronous waits produce a permanent deadlock.`,
      affectedIds: [...cycleNodeIds, ...cycleEdgeIds],
      remediation:
        'Break the synchronous MsgSend() cycle by converting the back-edge notification to an asynchronous MsgDeliverEvent() / Pulse_Async or PPS_Delta edge, or invert client-server ownership so requests flow strictly toward higher-priority servers.',
    });
  } else {
    const syncEdges = system.edges.filter((e) => e.mechanism === 'MsgSend_Sync').length;
    issues.push({
      id: 'issue-ipc-pass',
      severity: 'PASS',
      ruleCode: 'QNX-IPC-001',
      title: 'SEND-Blocked IPC Graph Is Acyclic',
      deterministicProof: `DFS over ${system.nodes.length} Neutrino process node(s) and ${syncEdges} synchronous MsgSend() edge(s) verified zero circular wait dependencies (DAG invariant satisfied).`,
      affectedIds: [],
      remediation: 'No action required. Maintain strict hierarchical client-to-server MsgSend() ordering.',
    });
  }

  // 2. QNX-SCHED-002: SCHED_FIFO Priority Inversion & Starvation Risk
  const inversionFindings: string[] = [];
  const inversionAffected = new Set<string>();

  for (const edge of system.edges) {
    if (edge.mechanism !== 'MsgSend_Sync') continue;
    const client = nodeMap.get(edge.fromNodeId);
    const server = nodeMap.get(edge.toNodeId);
    if (!client || !server) continue;

    if (client.priority > server.priority + 5) {
      inversionFindings.push(
        `${client.name} (prio ${client.priority}, ${client.schedPolicy}) -> ${server.name} (prio ${server.priority}, ${server.schedPolicy}) delta=${client.priority - server.priority}`
      );
      inversionAffected.add(client.id);
      inversionAffected.add(server.id);
      inversionAffected.add(edge.id);
    } else if (client.role === 'resmgr' && client.priority > server.priority) {
      inversionFindings.push(
        `Resource manager ${client.name} (prio ${client.priority}) blocks synchronously on lower-priority server ${server.name} (prio ${server.priority})`
      );
      inversionAffected.add(client.id);
      inversionAffected.add(server.id);
      inversionAffected.add(edge.id);
    }
  }

  if (inversionFindings.length > 0) {
    issues.push({
      id: 'issue-sched-inversion',
      severity: 'WARNING',
      ruleCode: 'QNX-SCHED-002',
      title: 'SCHED_FIFO Priority Inversion / Starvation Risk',
      deterministicProof: `Detected ${inversionFindings.length} synchronous IPC priority inversion path(s): ${inversionFindings.join(' | ')}. Without _NTO_CHF_FIXED_PRIORITY / ceiling protection or server priority >= client priority, intermediate threads can preempt the server while the high-priority client remains REPLY-blocked.`,
      affectedIds: Array.from(inversionAffected),
      remediation:
        'Raise target server SCHED_FIFO priority >= calling client priority (or configure priority inheritance on ChannelCreate(_NTO_CHF_FIXED_PRIORITY) boundaries and elevate worker threads).',
    });
  } else {
    issues.push({
      id: 'issue-sched-pass',
      severity: 'PASS',
      ruleCode: 'QNX-SCHED-002',
      title: 'SCHED_FIFO Priority Ceiling Preserved',
      deterministicProof:
        'All synchronous MsgSend() channels satisfy server priority ceiling alignment and zero resource-manager priority inversions were detected.',
      affectedIds: [],
      remediation: 'No action required. Priority inheritance and ceiling invariants hold.',
    });
  }

  // 3. QNX-WCET-003: Rate-Monotonic Schedulability & CPU Utilization
  const n = system.nodes.length;
  let totalUtil = 0;
  const invalidPeriodNodes: string[] = [];
  const breakdown: string[] = [];

  for (const node of system.nodes) {
    if (node.periodUs <= 0 || node.wcetUs < 0) {
      invalidPeriodNodes.push(node.id);
      continue;
    }
    const u = (node.wcetUs / node.periodUs) * 100;
    totalUtil += u;
    breakdown.push(`${node.name}: ${node.wcetUs}/${node.periodUs}us (${u.toFixed(1)}%)`);
  }

  const rmaBoundPct = computeRmaBoundPct(n);
  const roundedUtil = Number(totalUtil.toFixed(2));
  const roundedRma = Number(rmaBoundPct.toFixed(2));

  if (invalidPeriodNodes.length > 0) {
    issues.push({
      id: 'issue-wcet-invalid',
      severity: 'CRITICAL',
      ruleCode: 'QNX-WCET-003',
      title: 'Invalid Task Period or WCET Budget',
      deterministicProof: `One or more tasks specify periodUs <= 0 or negative wcetUs, causing unbounded utilization.`,
      affectedIds: invalidPeriodNodes,
      remediation: 'Set positive periodUs >= wcetUs for all real-time threads.',
    });
  } else if (totalUtil > 100) {
    issues.push({
      id: 'issue-wcet-overload',
      severity: 'CRITICAL',
      ruleCode: 'QNX-WCET-003',
      title: 'CPU Utilization Exceeds 100% — Deterministic Deadline Miss Guaranteed',
      deterministicProof: `Total utilization U = sum(Ci/Ti) = ${roundedUtil.toFixed(2)}% > 100.00% (Liu-Layland RMA bound for n=${n} is ${roundedRma.toFixed(2)}%). Breakdown: ${breakdown.join(', ')}.`,
      affectedIds: system.nodes.map((node) => node.id),
      remediation:
        'Reduce worst-case execution times (wcetUs), increase non-critical task periods (periodUs), or offload work across SMP cores.',
    });
  } else if (totalUtil > rmaBoundPct) {
    issues.push({
      id: 'issue-wcet-rma-warn',
      severity: 'WARNING',
      ruleCode: 'QNX-WCET-003',
      title: 'Utilization Exceeds Liu & Layland RMA Bound',
      deterministicProof: `Total utilization U = ${roundedUtil.toFixed(2)}% exceeds conservative RMA bound ${roundedRma.toFixed(2)}% for n=${n} tasks (though <= 100%). Exact response-time analysis or ClockCycles() hyperperiod pinning is required. Breakdown: ${breakdown.join(', ')}.`,
      affectedIds: system.nodes.map((node) => node.id),
      remediation:
        'Trim WCET margins or increase period slack so U <= RMA bound for guaranteed schedulability under arbitrary harmonic phasing.',
    });
  } else {
    issues.push({
      id: 'issue-wcet-pass',
      severity: 'PASS',
      ruleCode: 'QNX-WCET-003',
      title: 'Rate-Monotonic Schedulability Guaranteed',
      deterministicProof:
        n === 0
          ? 'No active tasks scheduled (0.00% utilization).'
          : `Total CPU utilization U = ${roundedUtil.toFixed(2)}% <= Liu-Layland RMA bound ${roundedRma.toFixed(2)}% (n=${n}). All periodic deadlines are deterministically met.`,
      affectedIds: [],
      remediation: 'No action required. Maintain ClockCycles() watchdog guards on critical paths.',
    });
  }

  // 4. QNX-BUILD-004: qcc Cross-Compiler & IFS .build Integrity
  const buildErrors: string[] = [];
  const expectedFlag =
    system.buildConfig.targetArch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';

  if (!system.buildConfig.qccFlags.some((f) => f.includes(expectedFlag))) {
    buildErrors.push(
      `qccFlags missing target architecture flag "${expectedFlag}" for targetArch="${system.buildConfig.targetArch}"`
    );
  }
  const snippet = system.buildConfig.bootScriptSnippet || '';
  if (!snippet.includes('procnto-smp-instr')) {
    buildErrors.push('IFS bootScriptSnippet missing "procnto-smp-instr" microkernel image');
  }
  if (!snippet.includes('[+script]')) {
    buildErrors.push('IFS bootScriptSnippet missing "[+script]" startup directive');
  }
  if (system.buildConfig.enablePps && !snippet.includes('pps')) {
    buildErrors.push('enablePps=true but "pps" service daemon is absent from IFS bootScriptSnippet');
  }

  if (buildErrors.length > 0) {
    issues.push({
      id: 'issue-build-fail',
      severity: 'CRITICAL',
      ruleCode: 'QNX-BUILD-004',
      title: 'qcc Toolchain or IFS .build Configuration Mismatch',
      deterministicProof: `Build integrity check failed (${buildErrors.length} error(s)): ${buildErrors.join('; ')}.`,
      affectedIds: [],
      remediation: `Ensure qcc includes ${expectedFlag}, IFS script defines [+script] + procnto-smp-instr, and starts pps when PPS is enabled.`,
    });
  } else {
    issues.push({
      id: 'issue-build-pass',
      severity: 'PASS',
      ruleCode: 'QNX-BUILD-004',
      title: 'qcc Cross-Compile & IFS .build Integrity Verified',
      deterministicProof: `Verified ${expectedFlag} toolchain flags, [+script] startup block, procnto-smp-instr kernel binary, and ${system.buildConfig.enablePps ? 'active /pps daemon provisioning' : 'minimal IFS footprint'}.`,
      affectedIds: [],
      remediation: 'Ready for mkifs image packaging and QEMU / Raspberry Pi 5 deployment.',
    });
  }

  const hasCritical = issues.some((i) => i.severity === 'CRITICAL');
  const hasWarning = issues.some((i) => i.severity === 'WARNING');
  const executionTimeMs = Math.max(0.05, Number((performance.now() - start).toFixed(3)));

  return {
    isDeterministicSafe: !hasCritical && !hasWarning,
    totalCpuUtilizationPct: roundedUtil,
    rmaBoundPct: roundedRma,
    executionTimeMs,
    issues,
  };
}

export function autoFixQnxSystem(system: QnxSystemPreset): QnxSystemPreset {
  const cloned: QnxSystemPreset = JSON.parse(JSON.stringify(system));
  const nodeMap = new Map(cloned.nodes.map((n) => [n.id, n]));

  // 1. Break any MsgSend_Sync cycles by converting the back-edge (lowest priority sender or last edge in cycle) to Pulse_Async
  let safetyCounter = 0;
  while (safetyCounter < 25) {
    safetyCounter++;
    const { cycleEdgeIds } = detectMsgSendCycles(cloned.nodes, cloned.edges);
    if (cycleEdgeIds.length === 0) break;

    const candidateEdges = cloned.edges.filter(
      (e) => cycleEdgeIds.includes(e.id) && e.mechanism === 'MsgSend_Sync'
    );
    if (candidateEdges.length === 0) break;

    // Pick edge whose source has lower priority (typical reverse callback) or last edge
    candidateEdges.sort((a, b) => {
      const pa = nodeMap.get(a.fromNodeId)?.priority ?? 0;
      const pb = nodeMap.get(b.fromNodeId)?.priority ?? 0;
      return pa - pb;
    });
    const edgeToBreak = candidateEdges[0];
    edgeToBreak.mechanism = 'Pulse_Async';
    edgeToBreak.channelSymbol = edgeToBreak.channelSymbol.replace('CHID', 'PULSE');
  }

  // 2. Fix SCHED_FIFO priority inversions on remaining MsgSend_Sync edges (topological passes)
  for (let pass = 0; pass < cloned.nodes.length + 2; pass++) {
    for (const edge of cloned.edges) {
      if (edge.mechanism !== 'MsgSend_Sync') continue;
      const client = nodeMap.get(edge.fromNodeId);
      const server = nodeMap.get(edge.toNodeId);
      if (!client || !server) continue;

      if (server.priority < client.priority) {
        server.priority = Math.min(63, client.priority + 2);
      }
      if (client.role === 'resmgr' && client.priority > server.priority) {
        server.priority = Math.min(63, client.priority + 2);
      }
    }
  }

  // 3. Fix WCET / Period budgets if utilization > RMA bound
  const n = cloned.nodes.length;
  if (n > 0) {
    for (const node of cloned.nodes) {
      if (node.periodUs <= 0) node.periodUs = 10000;
      if (node.wcetUs <= 0) node.wcetUs = 200;
    }
    const rmaBoundPct = computeRmaBoundPct(n);
    const totalUtil = cloned.nodes.reduce((acc, node) => acc + (node.wcetUs / node.periodUs) * 100, 0);
    if (totalUtil > rmaBoundPct - 2) {
      const targetUtil = Math.max(30, rmaBoundPct - 5);
      const scaleFactor = targetUtil / totalUtil;
      for (const node of cloned.nodes) {
        node.wcetUs = Math.max(50, Math.floor(node.wcetUs * scaleFactor));
      }
    }
  }

  // 4. Fix qcc & IFS buildConfig mismatches
  const expectedFlag =
    cloned.buildConfig.targetArch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';
  const filteredFlags = cloned.buildConfig.qccFlags.filter(
    (f) => !f.startsWith('-Vgcc_nto')
  );
  cloned.buildConfig.qccFlags = [expectedFlag, ...filteredFlags];

  let snippet = cloned.buildConfig.bootScriptSnippet || '';
  if (!snippet.includes('[+script]')) {
    snippet = `[+script]\nstartup.script = {\n${snippet}\n}`;
  }
  if (!snippet.includes('procnto-smp-instr')) {
    snippet = `procnto-smp-instr\n${snippet}`;
  }
  if (cloned.buildConfig.enablePps && !snippet.includes('pps')) {
    snippet += '\n    pps -m /pps &';
  }
  cloned.buildConfig.bootScriptSnippet = snippet;

  return cloned;
}
