import React from 'react';
import type { QnxProcessNode, VerificationReport } from '../types/qnx';

interface WcetOscilloscopeProps {
  nodes: QnxProcessNode[];
  report: VerificationReport;
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
}

interface ExecSegment {
  nodeId: string;
  startUs: number;
  endUs: number;
  overrun: boolean;
}

const WINDOW_US = 10000; // 10 ms hyperperiod window
const QUANTUM_US = 100;

function simulateScheduleWindow(nodes: QnxProcessNode[]): ExecSegment[] {
  if (nodes.length === 0) return [];
  const sorted = [...nodes].sort((a, b) => b.priority - a.priority);
  const remaining = new Map<string, number>();
  const deadlineMap = new Map<string, number>();

  for (const n of sorted) {
    remaining.set(n.id, Math.max(QUANTUM_US, n.wcetUs));
    deadlineMap.set(n.id, Math.max(QUANTUM_US, n.periodUs));
  }

  const segments: ExecSegment[] = [];
  for (let t = 0; t < WINDOW_US; t += QUANTUM_US) {
    // Release periodic jobs at multiples of periodUs
    for (const n of sorted) {
      const p = Math.max(QUANTUM_US, n.periodUs);
      if (t > 0 && t % p === 0) {
        remaining.set(n.id, (remaining.get(n.id) ?? 0) + n.wcetUs);
        deadlineMap.set(n.id, t + p);
      }
    }

    // Pick highest-priority ready thread (SCHED_FIFO simulation)
    const active = sorted.find((n) => (remaining.get(n.id) ?? 0) > 0);
    if (!active) continue;

    const rem = remaining.get(active.id) ?? 0;
    remaining.set(active.id, Math.max(0, rem - QUANTUM_US));
    const overrun = t + QUANTUM_US > (deadlineMap.get(active.id) ?? WINDOW_US);

    const last = segments[segments.length - 1];
    if (last && last.nodeId === active.id && last.endUs === t && last.overrun === overrun) {
      last.endUs = t + QUANTUM_US;
    } else {
      segments.push({
        nodeId: active.id,
        startUs: t,
        endUs: t + QUANTUM_US,
        overrun,
      });
    }
  }

  return segments;
}

export const WcetOscilloscope: React.FC<WcetOscilloscopeProps> = ({
  nodes,
  report,
  selectedNodeId,
  onSelectNode,
}) => {
  const segments = simulateScheduleWindow(nodes);
  const utilPct = report.totalCpuUtilizationPct;
  const rmaPct = report.rmaBoundPct;
  const barColor =
    utilPct > 100 ? '#EF4444' : utilPct > rmaPct ? '#F59E0B' : '#00E5A8';

  const rowHeight = 24;
  const topPad = 24;
  const svgHeight = Math.max(112, topPad + nodes.length * rowHeight + 24);
  const leftLabelW = 172;
  const plotW = 570;

  return (
    <div
      data-testid="wcet-oscilloscope"
      className="rounded-md border border-[#1F2937] bg-[#12171D] p-3"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-[#F3F4F6]">
            Hyperperiod SCHED_FIFO &amp; ClockCycles() Timing Oscilloscope
          </h3>
          <p className="text-[11px] text-[#9CA3AF]">
            10,000 us window · Rate-Monotonic CPU Utilization vs Liu &amp; Layland Bound
          </p>
        </div>
        <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
          <span>
            <span className="text-[#9CA3AF]">U = </span>
            <span style={{ color: barColor }} className="font-semibold">
              {utilPct.toFixed(1)}%
            </span>
          </span>
          <span>
            <span className="text-[#9CA3AF]">RMA Bound = </span>
            <span className="text-[#F3F4F6] font-semibold">{rmaPct.toFixed(1)}%</span>
          </span>
        </div>
      </div>

      {/* Utilization bar */}
      <div className="relative mb-3 h-2.5 w-full overflow-hidden rounded-sm bg-[#0B0E11] border border-[#1F2937]">
        <div
          className="h-full transition-all duration-200"
          style={{
            width: `${Math.min(100, utilPct)}%`,
            backgroundColor: barColor,
          }}
        />
        <div
          title={`RMA Bound ${rmaPct.toFixed(1)}%`}
          className="absolute top-0 bottom-0 w-0.5 bg-[#F3F4F6]"
          style={{ left: `${Math.min(100, rmaPct)}%` }}
        />
      </div>

      {nodes.length === 0 ? (
        <div className="py-5 text-center font-mono text-xs text-[#9CA3AF]">
          Add a thread to render SCHED_FIFO execution slots.
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${leftLabelW + plotW + 16} ${svgHeight}`}
          className="w-full"
          role="img"
          aria-label="QNX SCHED_FIFO Hyperperiod Timing Oscilloscope"
        >
          {/* Time axis ticks */}
          {[0, 2500, 5000, 7500, 10000].map((tick) => {
            const tx = leftLabelW + (tick / WINDOW_US) * plotW;
            return (
              <g key={tick}>
                <line
                  x1={tx}
                  y1={topPad - 6}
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

          {nodes
            .slice()
            .sort((a, b) => b.priority - a.priority)
            .map((node, idx) => {
              const y = topPad + idx * rowHeight;
              const isSelected = selectedNodeId === node.id;
              const nodeSegs = segments.filter((s) => s.nodeId === node.id);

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
                    x={6}
                    y={y + 15}
                    fill={isSelected ? '#00E5A8' : '#F3F4F6'}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    P{node.priority} {node.name.slice(0, 18)}
                  </text>

                  {nodeSegs.map((seg, sIdx) => {
                    const sx = leftLabelW + (seg.startUs / WINDOW_US) * plotW;
                    const sw = Math.max(2, ((seg.endUs - seg.startUs) / WINDOW_US) * plotW);
                    const fill =
                      seg.overrun || utilPct > 100
                        ? '#EF4444'
                        : node.role === 'resmgr'
                          ? '#38BDF8'
                          : '#00E5A8';
                    return (
                      <rect
                        key={sIdx}
                        x={sx}
                        y={y + 4}
                        width={sw}
                        height={rowHeight - 10}
                        rx="1.5"
                        fill={fill}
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
