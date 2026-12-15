import React, { useState } from 'react';
import type { QnxBoardProfile, QnxProcessNode, VerificationReport } from '../types/qnx';

interface WcetOscilloscopeProps {
  nodes: QnxProcessNode[];
  report: VerificationReport;
  boardProfile: QnxBoardProfile;
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
}

interface ExecSegment {
  nodeId: string;
  coreId: number;
  startUs: number;
  endUs: number;
  deadlineUs: number;
  overrun: boolean;
}

const WINDOW_US = 10000; // 10 ms hyperperiod window
const QUANTUM_US = 100;

function simulateCoreScheduleWindow(coreId: number, coreNodes: QnxProcessNode[]): ExecSegment[] {
  if (coreNodes.length === 0) return [];
  const sorted = [...coreNodes].sort((a, b) => b.priority - a.priority);
  const remaining = new Map<string, number>();
  const deadlineMap = new Map<string, number>();

  for (const n of sorted) {
    remaining.set(n.id, Math.max(QUANTUM_US, n.wcetUs));
    deadlineMap.set(n.id, Math.max(QUANTUM_US, n.periodUs));
  }

  const segments: ExecSegment[] = [];
  for (let t = 0; t < WINDOW_US; t += QUANTUM_US) {
    for (const n of sorted) {
      const p = Math.max(QUANTUM_US, n.periodUs);
      if (t > 0 && t % p === 0) {
        remaining.set(n.id, (remaining.get(n.id) ?? 0) + n.wcetUs);
        deadlineMap.set(n.id, t + p);
      }
    }

    const active = sorted.find((n) => (remaining.get(n.id) ?? 0) > 0);
    if (!active) continue;

    const rem = remaining.get(active.id) ?? 0;
    remaining.set(active.id, Math.max(0, rem - QUANTUM_US));
    const deadlineUs = deadlineMap.get(active.id) ?? WINDOW_US;
    const overrun = t + QUANTUM_US > deadlineUs;

    const last = segments[segments.length - 1];
    if (
      last &&
      last.nodeId === active.id &&
      last.endUs === t &&
      last.overrun === overrun &&
      last.deadlineUs === deadlineUs
    ) {
      last.endUs = t + QUANTUM_US;
    } else {
      segments.push({
        nodeId: active.id,
        coreId,
        startUs: t,
        endUs: t + QUANTUM_US,
        deadlineUs,
        overrun,
      });
    }
  }

  return segments;
}

export const WcetOscilloscope: React.FC<WcetOscilloscopeProps> = ({
  nodes,
  report,
  boardProfile,
  selectedNodeId,
  onSelectNode,
}) => {
  const [hoveredSeg, setHoveredSeg] = useState<ExecSegment | null>(null);

  const cyclesPerUs = boardProfile === 'rpi5-bcm2712' || boardProfile === 'qemu-aarch64le' ? 1500 : 2400;
  const clockLabel = boardProfile === 'rpi5-bcm2712' || boardProfile === 'qemu-aarch64le' ? '1.5 GHz' : '2.4 GHz';

  // Group nodes by SMP coreAffinity
  const coreGroupsMap = new Map<number, QnxProcessNode[]>();
  for (const node of nodes) {
    const arr = coreGroupsMap.get(node.coreAffinity) ?? [];
    arr.push(node);
    coreGroupsMap.set(node.coreAffinity, arr);
  }
  const coreGroups = Array.from(coreGroupsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([coreId, coreNodes]) => ({
      coreId,
      nodes: [...coreNodes].sort((a, b) => b.priority - a.priority),
      metric: report.coreMetrics.find((m) => m.coreId === coreId),
      segments: simulateCoreScheduleWindow(coreId, coreNodes),
    }));

  const maxCoreUtil = report.coreMetrics.reduce(
    (max, m) => Math.max(max, m.utilizationPct),
    0
  );
  const worstCore =
    report.coreMetrics.find((m) => m.utilizationPct > 100) ??
    report.coreMetrics.find((m) => m.utilizationPct > m.rmaBoundPct) ??
    report.coreMetrics[0];
  const barColor = report.coreMetrics.some((m) => m.utilizationPct > 100)
    ? '#EF4444'
    : report.coreMetrics.some((m) => m.utilizationPct > m.rmaBoundPct)
      ? '#F59E0B'
      : '#00E5A8';

  const coreHeaderH = 18;
  const rowHeight = 23;
  const topPad = 10;
  const bottomAxisH = 20;

  let currentY = topPad;
  const layoutRows: (
    | { kind: 'core'; coreId: number; y: number; util: number; bound: number }
    | { kind: 'task'; coreId: number; node: QnxProcessNode; y: number; segs: ExecSegment[]; coreOverloaded: boolean }
  )[] = [];

  for (const group of coreGroups) {
    const util = group.metric?.utilizationPct ?? 0;
    const bound = group.metric?.rmaBoundPct ?? 100;
    layoutRows.push({ kind: 'core', coreId: group.coreId, y: currentY, util, bound });
    currentY += coreHeaderH;
    for (const node of group.nodes) {
      layoutRows.push({
        kind: 'task',
        coreId: group.coreId,
        node,
        y: currentY,
        segs: group.segments.filter((s) => s.nodeId === node.id),
        coreOverloaded: util > 100,
      });
      currentY += rowHeight;
    }
    currentY += 4;
  }

  const svgHeight = Math.max(112, currentY + bottomAxisH);
  const leftLabelW = 176;
  const plotW = 566;

  const hoveredNode = hoveredSeg ? nodes.find((n) => n.id === hoveredSeg.nodeId) : null;
  const hoveredDuration = hoveredSeg ? hoveredSeg.endUs - hoveredSeg.startUs : 0;
  const hoveredSlack = hoveredSeg ? hoveredSeg.deadlineUs - hoveredSeg.endUs : 0;
  const hoveredCycles = hoveredDuration * cyclesPerUs;

  return (
    <div
      data-testid="wcet-oscilloscope"
      className="rounded-md border border-[#1F2937] bg-[#12171D] p-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-[#F3F4F6]">
            SMP Multi-Core SCHED_FIFO &amp; ClockCycles() Timing Oscilloscope
          </h3>
          <p className="text-[11px] text-[#9CA3AF]">
            10,000 us window · Per-Core Rate-Monotonic Utilization vs Liu &amp; Layland Bound
          </p>
        </div>
        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span>
            <span className="text-[#9CA3AF]">Peak Core = </span>
            <span style={{ color: barColor }} className="font-semibold">
              {maxCoreUtil.toFixed(1)}%
            </span>
          </span>
          <span>
            <span className="text-[#9CA3AF]">Sum = </span>
            <span className="font-semibold text-[#F3F4F6]">
              {report.totalCpuUtilizationPct.toFixed(1)}%
            </span>
          </span>
        </div>
      </div>

      {/* Peak-Core Utilization bar */}
      <div className="relative mb-2.5 h-2.5 w-full overflow-hidden rounded-sm border border-[#1F2937] bg-[#0B0E11]">
        <div
          className="h-full transition-all duration-200"
          style={{
            width: `${Math.min(100, maxCoreUtil)}%`,
            backgroundColor: barColor,
          }}
        />
        {worstCore && (
          <div
            title={`Core ${worstCore.coreId} RMA Bound ${worstCore.rmaBoundPct.toFixed(1)}%`}
            className="absolute top-0 bottom-0 w-0.5 bg-[#F3F4F6]"
            style={{ left: `${Math.min(100, worstCore.rmaBoundPct)}%` }}
          />
        )}
      </div>

      {/* Hover ClockCycles() Telemetry Strip */}
      <div
        data-testid="oscilloscope-hover-readout"
        className="mb-2 flex min-h-[26px] flex-wrap items-center justify-between gap-2 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1 font-mono text-[10.5px] tabular-nums"
      >
        {hoveredSeg && hoveredNode ? (
          <>
            <span className="text-[#F3F4F6]">
              <span className="text-[#00E5A8]">{hoveredNode.name}</span> · Core {hoveredSeg.coreId} ·{' '}
              {hoveredNode.schedPolicy} P{hoveredNode.priority}
            </span>
            <span className="text-[#38BDF8]">
              [{hoveredSeg.startUs}-{hoveredSeg.endUs}us] · Slot {hoveredDuration}us · Slack{' '}
              <span className={hoveredSlack < 0 ? 'text-[#EF4444]' : 'text-[#00E5A8]'}>
                {hoveredSlack}us
              </span>{' '}
              · {hoveredCycles.toLocaleString()} ClockCycles() ({clockLabel})
            </span>
          </>
        ) : (
          <span className="text-[#9CA3AF]">
            Hover any execution bar to inspect ClockCycles() budget, slot interval, and deadline slack.
          </span>
        )}
      </div>

      {nodes.length === 0 ? (
        <div className="py-5 text-center font-mono text-xs text-[#9CA3AF]">
          Add a thread to render SMP SCHED_FIFO execution slots.
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${leftLabelW + plotW + 16} ${svgHeight}`}
          className="w-full"
          role="img"
          aria-label="QNX SMP SCHED_FIFO Hyperperiod Timing Oscilloscope"
        >
          {/* Time axis ticks */}
          {[0, 2500, 5000, 7500, 10000].map((tick) => {
            const tx = leftLabelW + (tick / WINDOW_US) * plotW;
            return (
              <g key={tick}>
                <line
                  x1={tx}
                  y1={topPad}
                  x2={tx}
                  y2={svgHeight - 16}
                  stroke="#1F2937"
                  strokeDasharray="2 3"
                />
                <text
                  x={tx}
                  y={svgHeight - 4}
                  textAnchor="middle"
                  fill="#9CA3AF"
                  fontSize="9.5"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick / 1000}ms
                </text>
              </g>
            );
          })}

          {layoutRows.map((item) => {
            if (item.kind === 'core') {
              const coreColor =
                item.util > 100 ? '#EF4444' : item.util > item.bound ? '#F59E0B' : '#00E5A8';
              return (
                <g key={`core-${item.coreId}`}>
                  <line
                    x1={0}
                    y1={item.y + 13}
                    x2={leftLabelW + plotW + 8}
                    y2={item.y + 13}
                    stroke="#1F2937"
                    strokeWidth="0.75"
                  />
                  <text
                    x={4}
                    y={item.y + 10}
                    fill={coreColor}
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    CORE {item.coreId} · U={item.util.toFixed(1)}% / RMA {item.bound.toFixed(1)}%
                  </text>
                </g>
              );
            }

            const { node, y, segs, coreOverloaded } = item;
            const isSelected = selectedNodeId === node.id;

            return (
              <g
                key={node.id}
                className="cursor-pointer"
                onClick={() => onSelectNode(node.id)}
              >
                <rect
                  x={0}
                  y={y}
                  width={leftLabelW + plotW + 8}
                  height={rowHeight - 2}
                  fill={isSelected ? '#1F2937' : '#0B0E11'}
                  fillOpacity={isSelected ? 0.55 : 0.65}
                  rx="2"
                />
                <text
                  x={8}
                  y={y + 14}
                  fill={isSelected ? '#00E5A8' : '#F3F4F6'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  P{node.priority} {node.name.slice(0, 18)}
                </text>

                {segs.map((seg, sIdx) => {
                  const sx = leftLabelW + (seg.startUs / WINDOW_US) * plotW;
                  const sw = Math.max(2, ((seg.endUs - seg.startUs) / WINDOW_US) * plotW);
                  const fill =
                    seg.overrun || coreOverloaded
                      ? '#EF4444'
                      : node.role === 'resmgr'
                        ? '#38BDF8'
                        : '#00E5A8';
                  const isHovered =
                    hoveredSeg &&
                    hoveredSeg.nodeId === seg.nodeId &&
                    hoveredSeg.startUs === seg.startUs;

                  return (
                    <rect
                      key={sIdx}
                      x={sx}
                      y={y + 4}
                      width={sw}
                      height={rowHeight - 10}
                      rx="1.5"
                      fill={fill}
                      stroke={isHovered ? '#F3F4F6' : 'none'}
                      strokeWidth={isHovered ? 1.2 : 0}
                      onMouseEnter={() => setHoveredSeg(seg)}
                      onMouseLeave={() => setHoveredSeg(null)}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
};
