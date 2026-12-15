import React from 'react';
import type { IpcChannelEdge, QnxProcessNode, VerificationReport } from '../types/qnx';

interface IpcTopologyCanvasProps {
  nodes: QnxProcessNode[];
  edges: IpcChannelEdge[];
  report: VerificationReport;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onAddFirstNode: () => void;
  onRestoreDefaults: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

function computeNodePositions(nodes: QnxProcessNode[]): Map<string, NodePos> {
  const positions = new Map<string, NodePos>();
  const count = nodes.length;
  if (count === 0) return positions;

  const width = 760;
  const height = 320;

  if (count === 1) {
    positions.set(nodes[0].id, { x: width / 2, y: height / 2 });
    return positions;
  }

  if (count === 3) {
    positions.set(nodes[0].id, { x: 180, y: 92 });
    positions.set(nodes[1].id, { x: 580, y: 92 });
    positions.set(nodes[2].id, { x: 380, y: 236 });
    return positions;
  }

  if (count <= 4) {
    const cols = 2;
    const rows = count === 2 ? 1 : 2;
    const xPad = 165;
    const yPad = rows === 1 ? height / 2 : 92;
    const xStep = width - xPad * 2;
    const yStep = rows === 1 ? 0 : 144;

    nodes.forEach((node, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      positions.set(node.id, {
        x: xPad + col * xStep,
        y: yPad + row * yStep,
      });
    });
    return positions;
  }

  // Circular/grid layout for 5+ nodes
  const cx = width / 2;
  const cy = height / 2;
  const rx = 250;
  const ry = 108;
  nodes.forEach((node, idx) => {
    const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
    positions.set(node.id, {
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  });

  return positions;
}

function getRoleAccent(role: QnxProcessNode['role']): string {
  switch (role) {
    case 'server':
      return '#00E5A8';
    case 'resmgr':
      return '#38BDF8';
    case 'pps_broker':
      return '#14B8A6';
    default:
      return '#9CA3AF';
  }
}

export const IpcTopologyCanvas: React.FC<IpcTopologyCanvasProps> = ({
  nodes,
  edges,
  report,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onAddFirstNode,
  onRestoreDefaults,
}) => {
  if (nodes.length === 0) {
    return (
      <div
        data-testid="ipc-topology-empty"
        className="flex h-[340px] flex-col items-center justify-center rounded-md border border-[#1F2937] bg-[#0B0E11] p-6 text-center"
      >
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#38BDF8" strokeWidth="1.5" className="mb-3">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <path d="M10 6.5h4.5a3 3 0 0 1 3 3V14" />
        </svg>
        <p className="text-sm font-medium text-[#F3F4F6]">No QNX Neutrino processes in topology</p>
        <p className="mt-1 max-w-sm text-xs text-[#9CA3AF]">
          Add your first QNX Neutrino process or load a verified preset to inspect IPC channels and Rate-Monotonic timing.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onAddFirstNode}
            className="rounded border border-[#00E5A8] bg-[#00E5A8]/10 px-4 py-2 text-xs font-medium text-[#00E5A8] transition-colors hover:bg-[#00E5A8]/20 whitespace-nowrap"
          >
            Add First QNX Process
          </button>
          <button
            type="button"
            onClick={onRestoreDefaults}
            className="rounded border border-[#1F2937] bg-[#12171D] px-4 py-2 text-xs font-medium text-[#F3F4F6] transition-colors hover:border-[#374151] whitespace-nowrap"
          >
            Load Default Presets
          </button>
        </div>
      </div>
    );
  }

  const positions = computeNodePositions(nodes);
  const criticalIds = new Set(
    report.issues.filter((i) => i.severity === 'CRITICAL').flatMap((i) => i.affectedIds)
  );
  const warningIds = new Set(
    report.issues.filter((i) => i.severity === 'WARNING').flatMap((i) => i.affectedIds)
  );

  // Count parallel/opposite edges between same pair so curves separate cleanly
  const pairSeen = new Map<string, number>();

  return (
    <div
      data-testid="ipc-topology-canvas"
      className="relative overflow-hidden rounded-md border border-[#1F2937] bg-[#0B0E11]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] bg-[#12171D] px-3 py-2 text-xs text-[#9CA3AF]">
        <span className="font-medium text-[#F3F4F6]">Neutrino Microkernel IPC & Priority Topology</span>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          <span className="text-[#00E5A8]">― MsgSend_Sync</span>
          <span className="text-[#38BDF8]">┄ Pulse_Async / PPS</span>
          <span className="text-[#EF4444]">✖ Deadlock / Fault</span>
        </div>
      </div>

      <svg
        viewBox="0 0 760 320"
        className="h-[310px] w-full select-none"
        role="img"
        aria-label="QNX Neutrino IPC Topology Graph"
      >
        <defs>
          <pattern id="qnx-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1F2937" strokeOpacity="0.45" strokeWidth="0.6" />
          </pattern>
          <marker id="arrow-emerald" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#00E5A8" />
          </marker>
          <marker id="arrow-cyan" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#38BDF8" />
          </marker>
          <marker id="arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#F59E0B" />
          </marker>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#EF4444" />
          </marker>
        </defs>

        <rect width="760" height="320" fill="url(#qnx-grid)" />

        {/* Edges */}
        {edges.map((edge) => {
          const from = positions.get(edge.fromNodeId);
          const to = positions.get(edge.toNodeId);
          if (!from || !to) return null;

          const pairKey = [edge.fromNodeId, edge.toNodeId].sort().join('::');
          const count = pairSeen.get(pairKey) ?? 0;
          pairSeen.set(pairKey, count + 1);

          const isCritical = criticalIds.has(edge.id);
          const isWarning = !isCritical && warningIds.has(edge.id);
          const isSelected = selectedEdgeId === edge.id;

          const strokeColor = isCritical
            ? '#EF4444'
            : isWarning
              ? '#F59E0B'
              : edge.mechanism === 'MsgSend_Sync'
                ? '#00E5A8'
                : '#38BDF8';

          const markerEnd = isCritical
            ? 'url(#arrow-red)'
            : isWarning
              ? 'url(#arrow-amber)'
              : edge.mechanism === 'MsgSend_Sync'
                ? 'url(#arrow-emerald)'
                : 'url(#arrow-cyan)';

          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;

          // Offset start/end away from node box edges (~88px x 32px half-size)
          const startX = from.x + ux * 84;
          const startY = from.y + uy * 28;
          const endX = to.x - ux * 88;
          const endY = to.y - uy * 30;

          // Curve offset if bidirectional or second edge
          const curveSign = edge.fromNodeId < edge.toNodeId ? 1 : -1;
          const hasOpposite = edges.some(
            (other) => other.fromNodeId === edge.toNodeId && other.toNodeId === edge.fromNodeId
          );
          const curveOffset = hasOpposite ? 36 * curveSign : count * 24;
          const midX = (startX + endX) / 2 - uy * curveOffset;
          const midY = (startY + endY) / 2 + ux * curveOffset;

          const pathD = `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
          const labelX = (startX + 2 * midX + endX) / 4;
          const labelY = (startY + 2 * midY + endY) / 4;

          return (
            <g
              key={edge.id}
              className="cursor-pointer"
              onClick={() => onSelectEdge(edge.id)}
              role="button"
              tabIndex={0}
              aria-label={`IPC Channel ${edge.channelSymbol} (${edge.mechanism})`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectEdge(edge.id);
                }
              }}
            >
              <path d={pathD} fill="none" stroke="transparent" strokeWidth="14" />
              <path
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isSelected ? 2.6 : 1.75}
                strokeDasharray={edge.mechanism === 'MsgSend_Sync' ? undefined : '5 4'}
                markerEnd={markerEnd}
              />
              <path
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeOpacity={0.55}
                strokeWidth={2.5}
                strokeDasharray="4 20"
                className="qnx-edge-flow"
              />
              <rect
                x={labelX - 48}
                y={labelY - 9}
                width="96"
                height="16"
                rx="3"
                fill="#12171D"
                stroke={isSelected ? strokeColor : '#1F2937'}
                strokeWidth="1"
              />
              <text
                x={labelX}
                y={labelY + 2.5}
                textAnchor="middle"
                fill={strokeColor}
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {edge.mechanism === 'MsgSend_Sync' ? 'MsgSend()' : edge.mechanism === 'Pulse_Async' ? 'Pulse' : 'PPS'}
              </text>
            </g>
          );
        })}

        {/* Nodes */}
        {nodes.map((node) => {
          const pos = positions.get(node.id);
          if (!pos) return null;
          const isCritical = criticalIds.has(node.id);
          const isWarning = !isCritical && warningIds.has(node.id);
          const isSelected = selectedNodeId === node.id;

          const borderColor = isCritical
            ? '#EF4444'
            : isWarning
              ? '#F59E0B'
              : isSelected
                ? '#00E5A8'
                : getRoleAccent(node.role);

          const w = 176;
          const h = 64;
          const x = pos.x - w / 2;
          const y = pos.y - h / 2;

          return (
            <g
              key={node.id}
              className="cursor-pointer"
              onClick={() => onSelectNode(node.id)}
              role="button"
              tabIndex={0}
              aria-label={`Process ${node.name}, priority ${node.priority}, ${node.role}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectNode(node.id);
                }
              }}
            >
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx="5"
                fill="#12171D"
                stroke={borderColor}
                strokeWidth={isSelected ? 2 : 1.25}
              />
              <text
                x={x + 10}
                y={y + 20}
                fill="#F3F4F6"
                fontSize="11"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {node.name.length > 19 ? `${node.name.slice(0, 18)}…` : node.name}
              </text>
              <text
                x={x + 10}
                y={y + 37}
                fill={getRoleAccent(node.role)}
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {node.role} · P{node.priority}
              </text>
              <text
                x={x + 10}
                y={y + 52}
                fill="#9CA3AF"
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {node.wcetUs}us / {node.periodUs}us
              </text>
              {isCritical && (
                <text
                  x={x + w - 8}
                  y={y + 18}
                  textAnchor="end"
                  fill="#EF4444"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  FAULT
                </text>
              )}
              {isWarning && (
                <text
                  x={x + w - 8}
                  y={y + 18}
                  textAnchor="end"
                  fill="#F59E0B"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  WARN
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
