import type {
  CoreRmaMetric,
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

  // 2. QNX-SCHED-002: SCHED_FIFO Priority Inversion & Per-Core RMPA Ordering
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

  // Check Rate-Monotonic Priority Assignment (shorter period should have >= priority on same coreAffinity)
  const nodesByCore = new Map<number, QnxProcessNode[]>();
  for (const node of system.nodes) {
    const list = nodesByCore.get(node.coreAffinity) ?? [];
    list.push(node);
    nodesByCore.set(node.coreAffinity, list);
  }
  for (const [coreId, coreNodes] of nodesByCore.entries()) {
    for (let i = 0; i < coreNodes.length; i++) {
      for (let j = i + 1; j < coreNodes.length; j++) {
        const a = coreNodes[i];
        const b = coreNodes[j];
        if (a.periodUs <= 0 || b.periodUs <= 0) continue;
        if (a.periodUs < b.periodUs && a.priority < b.priority) {
          inversionFindings.push(
            `RMPA violation on Core ${coreId}: ${a.name} (${a.periodUs}us, prio ${a.priority}) has shorter period than ${b.name} (${b.periodUs}us, prio ${b.priority})`
          );
          inversionAffected.add(a.id);
          inversionAffected.add(b.id);
        } else if (b.periodUs < a.periodUs && b.priority < a.priority) {
          inversionFindings.push(
            `RMPA violation on Core ${coreId}: ${b.name} (${b.periodUs}us, prio ${b.priority}) has shorter period than ${a.name} (${a.periodUs}us, prio ${a.priority})`
          );
          inversionAffected.add(a.id);
          inversionAffected.add(b.id);
        }
      }
    }
  }

  if (inversionFindings.length > 0) {
    issues.push({
      id: 'issue-sched-inversion',
      severity: 'WARNING',
      ruleCode: 'QNX-SCHED-002',
      title: 'SCHED_FIFO Priority Inversion / RMPA Violation',
      deterministicProof: `Detected ${inversionFindings.length} scheduling anomaly(s): ${inversionFindings.join(' | ')}. Without priority ceiling alignment and Rate-Monotonic Priority Assignment on shared SMP cores, higher-rate or higher-priority threads suffer unbounded preemption delay.`,
      affectedIds: Array.from(inversionAffected),
      remediation:
        'Raise target server SCHED_FIFO priority >= calling client priority and assign higher priorities to shorter-period tasks on the same coreAffinity.',
    });
  } else {
    issues.push({
      id: 'issue-sched-pass',
      severity: 'PASS',
      ruleCode: 'QNX-SCHED-002',
      title: 'SCHED_FIFO Priority Ceiling & RMPA Preserved',
      deterministicProof:
        'All synchronous MsgSend() channels satisfy server priority ceiling alignment and all shared-core tasks follow Rate-Monotonic Priority Assignment.',
      affectedIds: [],
      remediation: 'No action required. Priority ceiling and RMPA invariants hold.',
    });
  }

  // 3. QNX-WCET-003: SMP Multi-Core Rate-Monotonic Schedulability & CPU Utilization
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
    breakdown.push(`${node.name}[C${node.coreAffinity}]: ${node.wcetUs}/${node.periodUs}us (${u.toFixed(1)}%)`);
  }

  const coreMetrics: CoreRmaMetric[] = Array.from(nodesByCore.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([coreId, coreNodes]) => {
      const validNodes = coreNodes.filter((node) => node.periodUs > 0 && node.wcetUs >= 0);
      const util = validNodes.reduce((acc, node) => acc + (node.wcetUs / node.periodUs) * 100, 0);
      const bound = computeRmaBoundPct(validNodes.length);
      return {
        coreId,
        taskCount: validNodes.length,
        utilizationPct: Number(util.toFixed(2)),
        rmaBoundPct: Number(bound.toFixed(2)),
      };
    });

  const overloadedCores = coreMetrics.filter((c) => c.utilizationPct > 100);
  const rmaWarnCores = coreMetrics.filter(
    (c) => c.utilizationPct <= 100 && c.utilizationPct > c.rmaBoundPct
  );

  const rmaBoundPct = computeRmaBoundPct(n);
  const roundedUtil = Number(totalUtil.toFixed(2));
  const roundedRma = Number(rmaBoundPct.toFixed(2));
  const coreSummary = coreMetrics
    .map((c) => `Core ${c.coreId}=${c.utilizationPct.toFixed(1)}% (bound ${c.rmaBoundPct.toFixed(1)}%, n=${c.taskCount})`)
    .join(', ');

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
  } else if (overloadedCores.length > 0) {
    const badCoreIds = new Set(overloadedCores.map((c) => c.coreId));
    issues.push({
      id: 'issue-wcet-overload',
      severity: 'CRITICAL',
      ruleCode: 'QNX-WCET-003',
      title: 'SMP Core Utilization Exceeds 100% — Deterministic Deadline Miss Guaranteed',
      deterministicProof: `Per-core utilization exceeded 100% on [${overloadedCores.map((c) => `Core ${c.coreId}: ${c.utilizationPct.toFixed(2)}%`).join(', ')}]. SMP totals: ${coreSummary}. Task breakdown: ${breakdown.join(', ')}.`,
      affectedIds: system.nodes
        .filter((node) => badCoreIds.has(node.coreAffinity))
        .map((node) => node.id),
      remediation:
        'Reduce worst-case execution times (wcetUs), increase non-critical task periods (periodUs), or rebalance coreAffinity across idle SMP cores.',
    });
  } else if (rmaWarnCores.length > 0) {
    const warnCoreIds = new Set(rmaWarnCores.map((c) => c.coreId));
    issues.push({
      id: 'issue-wcet-rma-warn',
      severity: 'WARNING',
      ruleCode: 'QNX-WCET-003',
      title: 'SMP Core Utilization Exceeds Liu & Layland RMA Bound',
      deterministicProof: `Per-core utilization exceeds Liu-Layland bound on [${rmaWarnCores.map((c) => `Core ${c.coreId}: ${c.utilizationPct.toFixed(2)}% > ${c.rmaBoundPct.toFixed(2)}%`).join(', ')}]. SMP totals: ${coreSummary}.`,
      affectedIds: system.nodes
        .filter((node) => warnCoreIds.has(node.coreAffinity))
        .map((node) => node.id),
      remediation:
        'Trim WCET margins, increase period slack, or offload tasks to underutilized SMP cores so every core satisfies U_core <= RMA_core.',
    });
  } else {
    issues.push({
      id: 'issue-wcet-pass',
      severity: 'PASS',
      ruleCode: 'QNX-WCET-003',
      title: 'SMP Rate-Monotonic Schedulability Guaranteed',
      deterministicProof:
        n === 0
          ? 'No active tasks scheduled (0.00% utilization).'
          : `All ${coreMetrics.length} active SMP core(s) satisfy Liu & Layland RMA bounds (${coreSummary}; aggregate sum=${roundedUtil.toFixed(2)}%). All periodic deadlines are deterministically met.`,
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
    coreMetrics,
    executionTimeMs,
    issues,
  };
}

export function autoFixQnxSystem(system: QnxSystemPreset): QnxSystemPreset {
  const cloned: QnxSystemPreset = JSON.parse(JSON.stringify(system));
  const nodeMap = new Map(cloned.nodes.map((n) => [n.id, n]));

  // 1. Break any MsgSend_Sync cycles by converting the back-edge to Pulse_Async
  let safetyCounter = 0;
  while (safetyCounter < 25) {
    safetyCounter++;
    const { cycleEdgeIds } = detectMsgSendCycles(cloned.nodes, cloned.edges);
    if (cycleEdgeIds.length === 0) break;

    const candidateEdges = cloned.edges.filter(
      (e) => cycleEdgeIds.includes(e.id) && e.mechanism === 'MsgSend_Sync'
    );
    if (candidateEdges.length === 0) break;

    candidateEdges.sort((a, b) => {
      const pa = nodeMap.get(a.fromNodeId)?.priority ?? 0;
      const pb = nodeMap.get(b.fromNodeId)?.priority ?? 0;
      return pa - pb;
    });
    const edgeToBreak = candidateEdges[0];
    edgeToBreak.mechanism = 'Pulse_Async';
    edgeToBreak.channelSymbol = edgeToBreak.channelSymbol.replace('CHID', 'PULSE');
  }

  // 2. Fix WCET / Period budgets per SMP core so each core satisfies its Liu & Layland RMA bound
  for (const node of cloned.nodes) {
    if (node.periodUs <= 0) node.periodUs = 10000;
    if (node.wcetUs <= 0) node.wcetUs = 200;
  }

  const cores = new Map<number, QnxProcessNode[]>();
  for (const node of cloned.nodes) {
    const arr = cores.get(node.coreAffinity) ?? [];
    arr.push(node);
    cores.set(node.coreAffinity, arr);
  }

  for (const coreNodes of cores.values()) {
    const coreBound = computeRmaBoundPct(coreNodes.length);
    const coreUtil = coreNodes.reduce((acc, node) => acc + (node.wcetUs / node.periodUs) * 100, 0);
    if (coreUtil > coreBound - 2) {
      const targetUtil = Math.max(30, coreBound - 5);
      const scaleFactor = targetUtil / coreUtil;
      for (const node of coreNodes) {
        node.wcetUs = Math.max(50, Math.floor(node.wcetUs * scaleFactor));
      }
    }
  }

  // 3. Jointly enforce RMPA (per coreAffinity) and synchronous MsgSend_Sync server priority ceiling
  for (let pass = 0; pass < cloned.nodes.length + 4; pass++) {
    // RMPA monotonic priority per core (shorter period >= longer period priority)
    for (const coreNodes of cores.values()) {
      const sortedByPeriodDesc = [...coreNodes].sort((a, b) => b.periodUs - a.periodUs);
      for (let i = 0; i < sortedByPeriodDesc.length; i++) {
        for (let j = i + 1; j < sortedByPeriodDesc.length; j++) {
          const longer = sortedByPeriodDesc[i];
          const shorter = sortedByPeriodDesc[j];
          if (shorter.periodUs < longer.periodUs && shorter.priority < longer.priority) {
            shorter.priority = Math.min(63, longer.priority);
          }
        }
      }
    }

    // MsgSend_Sync priority ceiling alignment (server >= client)
    for (const edge of cloned.edges) {
      if (edge.mechanism !== 'MsgSend_Sync') continue;
      const client = nodeMap.get(edge.fromNodeId);
      const server = nodeMap.get(edge.toNodeId);
      if (!client || !server) continue;

      if (server.priority < client.priority) {
        server.priority = Math.min(63, client.priority);
      }
      if (client.role === 'resmgr' && client.priority > server.priority) {
        server.priority = Math.min(63, client.priority);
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
