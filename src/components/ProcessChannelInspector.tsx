import React, { useState } from 'react';
import { Plus, Trash2, Cpu } from 'lucide-react';
import type {
  IpcChannelEdge,
  IpcMechanism,
  QnxBuildConfig,
  QnxProcessNode,
  QnxProcessRole,
  QnxSchedPolicy,
} from '../types/qnx';
import type { SynthesisSource } from '../services/geminiService';

interface ProcessChannelInspectorProps {
  nodes: QnxProcessNode[];
  edges: IpcChannelEdge[];
  buildConfig: QnxBuildConfig;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onAddNode: () => void;
  onUpdateNode: (node: QnxProcessNode) => void;
  onDeleteNode: (id: string) => void;
  onAddEdge: (edge: Omit<IpcChannelEdge, 'id'>) => void;
  onUpdateEdge: (edge: IpcChannelEdge) => void;
  onDeleteEdge: (id: string) => void;
  onUpdateBuildConfig: (updater: (prev: QnxBuildConfig) => QnxBuildConfig) => void;
  onSynthesize: (prompt: string) => Promise<void>;
  isSynthesizing: boolean;
  synthesisSource: SynthesisSource | null;
}

export const ProcessChannelInspector: React.FC<ProcessChannelInspectorProps> = ({
  nodes,
  edges,
  buildConfig,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onAddNode,
  onUpdateNode,
  onDeleteNode,
  onAddEdge,
  onUpdateEdge,
  onDeleteEdge,
  onUpdateBuildConfig,
  onSynthesize,
  isSynthesizing,
  synthesisSource,
}) => {
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  const [fromId, setFromId] = useState<string>(nodes[0]?.id ?? '');
  const [toId, setToId] = useState<string>(nodes[1]?.id ?? nodes[0]?.id ?? '');
  const [mechanism, setMechanism] = useState<IpcMechanism>('MsgSend_Sync');
  const [payloadBytes, setPayloadBytes] = useState<number>(256);
  const [aiPrompt, setAiPrompt] = useState<string>(
    'RPi 5 SPI IMU driver feeding a Kalman filter server and PPS telemetry'
  );

  const effectiveFromId = nodes.some((n) => n.id === fromId) ? fromId : (nodes[0]?.id ?? '');
  const effectiveToId = nodes.some((n) => n.id === toId)
    ? toId
    : (nodes[1]?.id ?? nodes[0]?.id ?? '');

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveFromId || !effectiveToId || effectiveFromId === effectiveToId) return;
    onAddEdge({
      fromNodeId: effectiveFromId,
      toNodeId: effectiveToId,
      mechanism,
      payloadBytes: Math.max(16, payloadBytes),
      timeoutUs: mechanism === 'MsgSend_Sync' ? 1000 : 0,
      channelSymbol: `NP_${mechanism === 'MsgSend_Sync' ? 'CHID' : mechanism === 'Pulse_Async' ? 'PULSE' : 'PPS'}_${edges.length + 1}`,
    });
  };

  const handleSynthesizeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || isSynthesizing) return;
    await onSynthesize(aiPrompt.trim());
  };

  return (
    <aside className="flex flex-col gap-3 rounded-md border border-[#1F2937] bg-[#12171D] p-3">
      {/* Process List Header */}
      <div className="flex items-center justify-between border-b border-[#1F2937] pb-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#00E5A8]" />
          <h2 className="text-xs font-semibold text-[#F3F4F6]">Neutrino Processes ({nodes.length})</h2>
        </div>
        <button
          type="button"
          onClick={onAddNode}
          className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1 text-xs font-medium text-[#00E5A8] transition-colors hover:border-[#00E5A8] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Process
        </button>
      </div>

      {/* Node Selector List */}
      <div className="flex max-h-36 flex-col gap-1 overflow-y-auto pr-1">
        {nodes.map((node) => {
          const active = selectedNode?.id === node.id;
          return (
            <div key={node.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectNode(node.id)}
                className={`flex flex-1 items-center justify-between rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? 'border-[#00E5A8] bg-[#00E5A8]/10 text-[#F3F4F6]'
                    : 'border-[#1F2937] bg-[#0B0E11] text-[#9CA3AF] hover:text-[#F3F4F6]'
                }`}
              >
                <span className="truncate font-mono">{node.name}</span>
                <span className="ml-2 shrink-0 font-mono text-[11px] tabular-nums text-[#38BDF8]">
                  C{node.coreAffinity} · P{node.priority}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Delete process ${node.name}`}
                onClick={() => onDeleteNode(node.id)}
                className="rounded border border-[#1F2937] bg-[#0B0E11] p-1.5 text-[#9CA3AF] transition-colors hover:border-[#EF4444] hover:text-[#EF4444]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Selected Node Properties */}
      {selectedNode && (
        <div className="space-y-2.5 border-t border-[#1F2937] pt-2.5">
          <div className="text-xs font-medium text-[#F3F4F6]">Selected Process Parameters</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 block text-[11px] text-[#9CA3AF]">
              Process Symbol
              <input
                type="text"
                value={selectedNode.name}
                onChange={(e) => onUpdateNode({ ...selectedNode, name: e.target.value })}
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              Role
              <select
                value={selectedNode.role}
                onChange={(e) =>
                  onUpdateNode({ ...selectedNode, role: e.target.value as QnxProcessRole })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              >
                <option value="resmgr">resmgr</option>
                <option value="server">server</option>
                <option value="client">client</option>
                <option value="pps_broker">pps_broker</option>
              </select>
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              Sched Policy
              <select
                value={selectedNode.schedPolicy}
                onChange={(e) =>
                  onUpdateNode({ ...selectedNode, schedPolicy: e.target.value as QnxSchedPolicy })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              >
                <option value="SCHED_FIFO">SCHED_FIFO</option>
                <option value="SCHED_RR">SCHED_RR</option>
              </select>
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              Priority (1-63)
              <input
                type="number"
                min={1}
                max={63}
                value={selectedNode.priority}
                onChange={(e) =>
                  onUpdateNode({
                    ...selectedNode,
                    priority: Math.max(1, Math.min(63, Number(e.target.value) || 1)),
                  })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs tabular-nums text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              Core Affinity
              <input
                type="number"
                min={0}
                max={7}
                value={selectedNode.coreAffinity}
                onChange={(e) =>
                  onUpdateNode({
                    ...selectedNode,
                    coreAffinity: Math.max(0, Math.min(7, Number(e.target.value) || 0)),
                  })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs tabular-nums text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              WCET (us)
              <input
                type="number"
                min={10}
                max={50000}
                step={10}
                value={selectedNode.wcetUs}
                onChange={(e) =>
                  onUpdateNode({
                    ...selectedNode,
                    wcetUs: Math.max(10, Number(e.target.value) || 10),
                  })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs tabular-nums text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] text-[#9CA3AF]">
              Period (us)
              <input
                type="number"
                min={100}
                max={100000}
                step={100}
                value={selectedNode.periodUs}
                onChange={(e) =>
                  onUpdateNode({
                    ...selectedNode,
                    periodUs: Math.max(100, Number(e.target.value) || 100),
                  })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs tabular-nums text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>

            <label className="col-span-2 block text-[11px] text-[#9CA3AF]">
              Device / PPS Namespace Path
              <input
                type="text"
                aria-label="Device or PPS Path"
                placeholder="/dev/neutrinopulse0 or /pps/qnx/state"
                value={selectedNode.ppsPath ?? ''}
                onChange={(e) =>
                  onUpdateNode({
                    ...selectedNode,
                    ppsPath: e.target.value,
                  })
                }
                className="mt-1 w-full rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1.5 font-mono text-xs text-[#F3F4F6] placeholder-[#6B7280] focus:border-[#00E5A8] focus:outline-none"
              />
            </label>
          </div>
        </div>
      )}

      {/* IPC Channels */}
      <div className="space-y-2 border-t border-[#1F2937] pt-2.5">
        <div className="text-xs font-medium text-[#F3F4F6]">IPC Channels ({edges.length})</div>
        <div className="flex max-h-28 flex-col gap-1 overflow-y-auto pr-1">
          {edges.map((edge) => {
            const fromName = nodes.find((n) => n.id === edge.fromNodeId)?.name ?? edge.fromNodeId;
            const toName = nodes.find((n) => n.id === edge.toNodeId)?.name ?? edge.toNodeId;
            const active = selectedEdgeId === edge.id;
            return (
              <div key={edge.id} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectEdge(edge.id)}
                  className={`flex min-w-0 flex-1 items-center justify-between rounded border px-2 py-1 text-left font-mono text-[11px] transition-colors ${
                    active
                      ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#F3F4F6]'
                      : 'border-[#1F2937] bg-[#0B0E11] text-[#9CA3AF] hover:text-[#F3F4F6]'
                  }`}
                >
                  <span className="truncate">
                    {fromName} → {toName}
                  </span>
                  <span className="ml-1 shrink-0 text-[#00E5A8]">
                    {edge.mechanism === 'MsgSend_Sync'
                      ? 'MsgSend'
                      : edge.mechanism === 'Pulse_Async'
                        ? 'Pulse'
                        : 'PPS'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete channel ${edge.channelSymbol}`}
                  onClick={() => onDeleteEdge(edge.id)}
                  className="rounded border border-[#1F2937] bg-[#0B0E11] p-1 text-[#9CA3AF] transition-colors hover:border-[#EF4444] hover:text-[#EF4444]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Selected IPC Channel Editor */}
        {selectedEdge && (
          <div
            data-testid="selected-edge-editor"
            className="space-y-2 rounded border border-[#38BDF8]/40 bg-[#0B0E11] p-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold text-[#38BDF8]">
                Selected IPC Channel
              </span>
              <button
                type="button"
                onClick={() => onDeleteEdge(selectedEdge.id)}
                className="text-[11px] font-medium text-[#EF4444] hover:underline"
              >
                Delete Channel
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="col-span-2 block text-[10px] text-[#9CA3AF]">
                Channel Symbol
                <input
                  type="text"
                  aria-label="Channel Symbol"
                  value={selectedEdge.channelSymbol}
                  onChange={(e) =>
                    onUpdateEdge({ ...selectedEdge, channelSymbol: e.target.value })
                  }
                  className="mt-0.5 w-full rounded border border-[#1F2937] bg-[#12171D] px-2 py-1 font-mono text-[11px] text-[#F3F4F6] focus:border-[#38BDF8] focus:outline-none"
                />
              </label>
              <label className="col-span-2 block text-[10px] text-[#9CA3AF]">
                Mechanism
                <select
                  aria-label="Selected Channel Mechanism"
                  value={selectedEdge.mechanism}
                  onChange={(e) =>
                    onUpdateEdge({
                      ...selectedEdge,
                      mechanism: e.target.value as IpcMechanism,
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[#1F2937] bg-[#12171D] px-2 py-1 font-mono text-[11px] text-[#F3F4F6] focus:border-[#38BDF8] focus:outline-none"
                >
                  <option value="MsgSend_Sync">MsgSend_Sync</option>
                  <option value="Pulse_Async">Pulse_Async</option>
                  <option value="PPS_Delta">PPS_Delta</option>
                </select>
              </label>
              <label className="block text-[10px] text-[#9CA3AF]">
                Payload (bytes)
                <input
                  type="number"
                  aria-label="Selected Channel Payload"
                  min={16}
                  max={4096}
                  value={selectedEdge.payloadBytes}
                  onChange={(e) =>
                    onUpdateEdge({
                      ...selectedEdge,
                      payloadBytes: Math.max(16, Math.min(4096, Number(e.target.value) || 64)),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[#1F2937] bg-[#12171D] px-2 py-1 font-mono text-[11px] tabular-nums text-[#F3F4F6]"
                />
              </label>
              <label className="block text-[10px] text-[#9CA3AF]">
                Timeout (us)
                <input
                  type="number"
                  aria-label="Selected Channel Timeout"
                  min={0}
                  max={100000}
                  step={50}
                  value={selectedEdge.timeoutUs}
                  onChange={(e) =>
                    onUpdateEdge({
                      ...selectedEdge,
                      timeoutUs: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-[#1F2937] bg-[#12171D] px-2 py-1 font-mono text-[11px] tabular-nums text-[#F3F4F6]"
                />
              </label>
            </div>
          </div>
        )}

        {nodes.length >= 2 && (
          <form onSubmit={handleAddChannel} className="grid grid-cols-2 gap-1.5 pt-1">
            <select
              aria-label="Source Process"
              value={effectiveFromId}
              onChange={(e) => setFromId(e.target.value)}
              className="rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1 font-mono text-[11px] text-[#F3F4F6]"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Target Process"
              value={effectiveToId}
              onChange={(e) => setToId(e.target.value)}
              className="rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1 font-mono text-[11px] text-[#F3F4F6]"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
            <select
              aria-label="IPC Mechanism"
              value={mechanism}
              onChange={(e) => setMechanism(e.target.value as IpcMechanism)}
              className="rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1 font-mono text-[11px] text-[#F3F4F6]"
            >
              <option value="MsgSend_Sync">MsgSend_Sync</option>
              <option value="Pulse_Async">Pulse_Async</option>
              <option value="PPS_Delta">PPS_Delta</option>
            </select>
            <div className="flex gap-1">
              <input
                type="number"
                aria-label="Payload Bytes"
                min={16}
                max={4096}
                value={payloadBytes}
                onChange={(e) => setPayloadBytes(Number(e.target.value) || 64)}
                className="w-16 rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1 font-mono text-[11px] tabular-nums text-[#F3F4F6]"
              />
              <button
                type="submit"
                disabled={effectiveFromId === effectiveToId}
                className="flex-1 rounded border border-[#38BDF8] bg-[#38BDF8]/10 px-2 py-1 text-[11px] font-medium text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 disabled:opacity-40 whitespace-nowrap"
              >
                Link
              </button>
            </div>
          </form>
        )}
      </div>

      {/* IFS Target Services */}
      <div className="space-y-1.5 border-t border-[#1F2937] pt-2.5">
        <div className="text-xs font-medium text-[#F3F4F6]">IFS Target Services</div>
        <div className="flex items-center gap-4 text-[11px] text-[#D1D5DB]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono">
            <input
              type="checkbox"
              checked={buildConfig.enablePps}
              onChange={(e) => {
                const nextPps = e.target.checked;
                onUpdateBuildConfig((prev) => {
                  let snippet = prev.bootScriptSnippet;
                  if (nextPps && !snippet.includes('pps')) {
                    snippet = snippet.replace(
                      '[+script] .script = {',
                      '[+script] .script = {\n    pps -m /pps &'
                    );
                  } else if (!nextPps) {
                    snippet = snippet
                      .replace(/\n?\s*pps -m \/pps &/g, '')
                      .replace(/\n?\s*waitfor \/pps 4/g, '');
                  }
                  return { ...prev, enablePps: nextPps, bootScriptSnippet: snippet };
                });
              }}
              className="accent-[#00E5A8]"
            />
            <span>QNX PPS (/pps)</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono">
            <input
              type="checkbox"
              checked={buildConfig.enableSlog2}
              onChange={(e) => {
                const nextSlog2 = e.target.checked;
                onUpdateBuildConfig((prev) => ({
                  ...prev,
                  enableSlog2: nextSlog2,
                }));
              }}
              className="accent-[#00E5A8]"
            />
            <span>slogger2</span>
          </label>
        </div>
      </div>

      {/* AI Architecture Synthesizer (Probabilistic Layer) */}
      <div className="space-y-2 border-t border-[#1F2937] pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#F3F4F6]">AI Architecture Synthesizer</span>
          {synthesisSource && (
            <span className="font-mono text-[10px] text-[#9CA3AF]">
              {synthesisSource === 'gemini' ? 'Gemini AI' : 'Deterministic Local'}
            </span>
          )}
        </div>
        <p className="text-[11px] leading-snug text-[#F59E0B]">
          Advisory AI Drafting — Generated topologies are untrusted proposals until verified by the deterministic QNX engine.
        </p>
        <form onSubmit={handleSynthesizeSubmit} className="space-y-2">
          <textarea
            rows={2}
            aria-label="Describe QNX 8.0 pipeline to synthesize"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Describe a QNX 8.0 driver, robotics, or SDV pipeline..."
            className="w-full resize-none rounded border border-[#1F2937] bg-[#0B0E11] p-2 text-xs text-[#F3F4F6] placeholder-[#6B7280] focus:border-[#38BDF8] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSynthesizing || !aiPrompt.trim()}
            className="w-full rounded border border-[#38BDF8] bg-[#38BDF8]/10 px-3 py-1.5 text-xs font-medium text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 disabled:opacity-50"
          >
            {isSynthesizing ? 'Synthesizing Topology...' : 'Synthesize QNX Topology'}
          </button>
        </form>
      </div>
    </aside>
  );
};
