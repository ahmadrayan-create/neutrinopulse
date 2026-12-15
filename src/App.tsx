import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { DEFAULT_QNX_PRESETS } from './data/presets';
import { generateQnxArtifacts } from './engine/qnxArtifactGenerator';
import { autoFixQnxSystem, verifyQnxSystem } from './engine/qnxDeterministicVerifier';
import {
  loadActivePresetId,
  loadStoredPresets,
  resetStoredPresets,
  saveActivePresetId,
  saveStoredPresets,
} from './lib/storage';
import {
  explainVerificationReport,
  synthesizeTopologyFromPrompt,
  type SynthesisSource,
} from './services/geminiService';
import type {
  IpcChannelEdge,
  QnxBoardProfile,
  QnxBuildConfig,
  QnxProcessNode,
  QnxSystemPreset,
  QnxTargetArch,
} from './types/qnx';
import { IpcTopologyCanvas } from './components/IpcTopologyCanvas';
import { WcetOscilloscope } from './components/WcetOscilloscope';
import { ProcessChannelInspector } from './components/ProcessChannelInspector';
import { VerifierAndArtifactsPane } from './components/VerifierAndArtifactsPane';
import { InteractiveCodelabView } from './components/InteractiveCodelabView';
import { QnxEvidenceMapView } from './components/QnxEvidenceMapView';
import { DemoWalkthroughBar } from './components/DemoWalkthroughBar';

type WorkspaceMode = 'workbench' | 'codelab' | 'evidence';

export default function App() {
  const [presets, setPresets] = useState<QnxSystemPreset[]>(() => loadStoredPresets());
  const [activeId, setActiveId] = useState<string>(() => loadActivePresetId(loadStoredPresets()));
  const [mode, setMode] = useState<WorkspaceMode>('workbench');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [synthesisSource, setSynthesisSource] = useState<SynthesisSource | null>(null);

  const [isExplaining, setIsExplaining] = useState(false);
  const [auditAnalysis, setAuditAnalysis] = useState<string | null>(null);
  const [auditSource, setAuditSource] = useState<SynthesisSource | null>(null);

  const [walkthroughStep, setWalkthroughStep] = useState<number | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activeId) ?? presets[0] ?? DEFAULT_QNX_PRESETS[0],
    [presets, activeId]
  );

  useEffect(() => {
    saveStoredPresets(presets);
  }, [presets]);

  useEffect(() => {
    saveActivePresetId(activeId);
  }, [activeId]);

  const report = useMemo(() => verifyQnxSystem(activePreset), [activePreset]);
  const artifacts = useMemo(() => generateQnxArtifacts(activePreset), [activePreset]);

  const updateActivePreset = (updater: (prev: QnxSystemPreset) => QnxSystemPreset) => {
    setPresets((prevList) =>
      prevList.map((p) => (p.id === activePreset.id ? updater(p) : p))
    );
    setAuditAnalysis(null);
  };

  const handleSelectPreset = (id: string) => {
    setActiveId(id);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setAuditAnalysis(null);
  };

  const handleSwitchArch = (arch: QnxTargetArch) => {
    updateActivePreset((prev) => {
      const nextFlag = arch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';
      const cleanedFlags = prev.buildConfig.qccFlags.filter((f) => !f.startsWith('-Vgcc_nto'));
      const nextBoard: QnxBoardProfile =
        arch === 'x86_64'
          ? 'qemu-x86_64'
          : prev.buildConfig.boardProfile === 'rpi5-bcm2712'
            ? 'rpi5-bcm2712'
            : 'qemu-aarch64le';
      return {
        ...prev,
        buildConfig: {
          ...prev.buildConfig,
          targetArch: arch,
          boardProfile: nextBoard,
          qccFlags: [nextFlag, ...cleanedFlags],
        },
      };
    });
  };

  const handleSelectBoard = (board: QnxBoardProfile) => {
    updateActivePreset((prev) => {
      const nextArch: QnxTargetArch = board === 'qemu-x86_64' ? 'x86_64' : 'aarch64le';
      const nextFlag = nextArch === 'x86_64' ? '-Vgcc_ntox86_64' : '-Vgcc_ntoaarch64le';
      const cleanedFlags = prev.buildConfig.qccFlags.filter((f) => !f.startsWith('-Vgcc_nto'));
      return {
        ...prev,
        buildConfig: {
          ...prev.buildConfig,
          targetArch: nextArch,
          boardProfile: board,
          qccFlags: [nextFlag, ...cleanedFlags],
        },
      };
    });
  };

  const handleUpdateBuildConfig = (updater: (prev: QnxBuildConfig) => QnxBuildConfig) => {
    updateActivePreset((prev) => ({
      ...prev,
      buildConfig: updater(prev.buildConfig),
    }));
  };

  const handleAddNode = () => {
    const newId = `node-${Date.now().toString(36)}`;
    const newNode: QnxProcessNode = {
      id: newId,
      name: `worker_srv_${activePreset.nodes.length + 1}`,
      role: 'server',
      priority: 25,
      schedPolicy: 'SCHED_FIFO',
      wcetUs: 300,
      periodUs: 5000,
      coreAffinity: activePreset.nodes.length % 4,
      apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply'],
      description: 'Real-time QNX Neutrino worker process.',
    };
    updateActivePreset((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
    }));
    setSelectedNodeId(newId);
    setSelectedEdgeId(null);
  };

  const handleUpdateNode = (updated: QnxProcessNode) => {
    updateActivePreset((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
    }));
  };

  const handleDeleteNode = (id: string) => {
    updateActivePreset((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== id),
      edges: prev.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
    }));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const handleAddEdge = (edgeInput: Omit<IpcChannelEdge, 'id'>) => {
    const newEdge: IpcChannelEdge = {
      ...edgeInput,
      id: `edge-${Date.now().toString(36)}`,
    };
    updateActivePreset((prev) => ({
      ...prev,
      edges: [...prev.edges, newEdge],
    }));
    setSelectedEdgeId(newEdge.id);
  };

  const handleUpdateEdge = (updated: IpcChannelEdge) => {
    updateActivePreset((prev) => ({
      ...prev,
      edges: prev.edges.map((e) => (e.id === updated.id ? updated : e)),
    }));
  };

  const handleDeleteEdge = (id: string) => {
    updateActivePreset((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== id),
    }));
    if (selectedEdgeId === id) setSelectedEdgeId(null);
  };

  const handleAutoFix = () => {
    updateActivePreset((prev) => autoFixQnxSystem(prev));
  };

  const handleSynthesize = async (prompt: string) => {
    setIsSynthesizing(true);
    try {
      const result = await synthesizeTopologyFromPrompt(prompt);
      setPresets((prev) => [result.preset, ...prev]);
      setActiveId(result.preset.id);
      setSynthesisSource(result.source);
      setSelectedNodeId(result.preset.nodes[0]?.id ?? null);
      setSelectedEdgeId(null);
      setAuditAnalysis(null);
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleExplainAudit = async () => {
    setIsExplaining(true);
    try {
      const res = await explainVerificationReport(activePreset, report);
      setAuditAnalysis(res.analysis);
      setAuditSource(res.source);
    } finally {
      setIsExplaining(false);
    }
  };

  const handleResetDefaults = () => {
    const defaults = resetStoredPresets();
    setPresets(defaults);
    setActiveId(defaults[0].id);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setAuditAnalysis(null);
    setSynthesisSource(null);
  };

  const handleWalkthroughStep = (nextStep: number) => {
    setWalkthroughStep(nextStep);
    setMode('workbench');
    if (nextStep === 0) {
      handleSelectPreset('sdv-aeb-nominal');
    } else if (nextStep === 1) {
      handleSelectPreset('deadlock-inversion-trap');
    } else if (nextStep === 2) {
      if (activeId !== 'deadlock-inversion-trap') {
        setPresets((prev) =>
          prev.map((p) => (p.id === 'deadlock-inversion-trap' ? autoFixQnxSystem(p) : p))
        );
        setActiveId('deadlock-inversion-trap');
      } else {
        handleAutoFix();
      }
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#F3F4F6]">
      {/* Strict 3-Zone Top Bar */}
      <header className="border-b border-[#1F2937] bg-[#12171D]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 md:flex-nowrap md:gap-8 md:px-6">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setMode('workbench');
            }}
            className="text-base font-bold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0"
          >
            NeutrinoPulse Studio
          </a>

          {/* Zone 2: Clean navigation links */}
          <nav className="order-3 flex w-full items-center gap-5 border-t border-[#1F2937] pt-2 text-xs font-medium md:order-2 md:w-auto md:border-t-0 md:pt-0 md:gap-7 md:text-sm">
            <button
              type="button"
              onClick={() => setMode('workbench')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'workbench'
                  ? 'text-[#00E5A8] underline underline-offset-8'
                  : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
              }`}
            >
              Workbench
            </button>
            <button
              type="button"
              onClick={() => setMode('codelab')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'codelab'
                  ? 'text-[#00E5A8] underline underline-offset-8'
                  : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
              }`}
            >
              Interactive Codelab
            </button>
            <button
              type="button"
              onClick={() => setMode('evidence')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'evidence'
                  ? 'text-[#00E5A8] underline underline-offset-8'
                  : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
              }`}
            >
              QNX Evidence Map
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="order-2 shrink-0 md:order-3">
            <button
              type="button"
              onClick={() => handleWalkthroughStep(0)}
              className="rounded border border-[#00E5A8] bg-[#00E5A8]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00E5A8] transition-colors hover:bg-[#00E5A8]/20 whitespace-nowrap"
            >
              Demo Walkthrough
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-3 px-4 py-4 md:px-6">
        {walkthroughStep !== null && (
          <DemoWalkthroughBar
            step={walkthroughStep}
            onStepChange={handleWalkthroughStep}
            onClose={() => setWalkthroughStep(null)}
          />
        )}

        {mode === 'workbench' && (
          <>
            {/* Workspace Control Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#1F2937] bg-[#12171D] px-3.5 py-2.5">
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 lg:w-auto lg:flex-1">
                <label className="flex w-full min-w-0 items-center gap-2 text-xs text-[#9CA3AF] sm:w-auto">
                  <span className="whitespace-nowrap shrink-0">System Preset</span>
                  <select
                    aria-label="System Preset"
                    value={activePreset.id}
                    onChange={(e) => handleSelectPreset(e.target.value)}
                    className="w-full min-w-0 flex-1 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1.5 text-xs font-medium text-[#F3F4F6] focus:border-[#00E5A8] focus:outline-none sm:max-w-[300px]"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div
                  role="group"
                  aria-label="Target Architecture"
                  className="flex items-center rounded border border-[#1F2937] bg-[#0B0E11] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => handleSwitchArch('x86_64')}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                      activePreset.buildConfig.targetArch === 'x86_64'
                        ? 'bg-[#12171D] text-[#38BDF8]'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                    }`}
                  >
                    x86_64
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchArch('aarch64le')}
                    className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                      activePreset.buildConfig.targetArch === 'aarch64le'
                        ? 'bg-[#12171D] text-[#38BDF8]'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
                    }`}
                  >
                    aarch64le
                  </button>
                </div>

                <select
                  aria-label="Target Board Profile"
                  value={activePreset.buildConfig.boardProfile}
                  onChange={(e) => handleSelectBoard(e.target.value as QnxBoardProfile)}
                  className="rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1 font-mono text-[11px] text-[#F3F4F6] focus:border-[#38BDF8] focus:outline-none"
                >
                  <option value="qemu-x86_64">qemu-x86_64</option>
                  <option value="qemu-aarch64le">qemu-aarch64le</option>
                  <option value="rpi5-bcm2712">rpi5-bcm2712</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <span
                  data-testid="deterministic-status-text"
                  className={`font-mono text-xs font-semibold ${
                    report.isDeterministicSafe ? 'text-[#00E5A8]' : 'text-[#EF4444]'
                  }`}
                >
                  {report.isDeterministicSafe ? '● VERIFIED SAFE' : '✖ FAULT DETECTED'}
                </span>
                <span className="hidden font-mono text-xs text-[#9CA3AF] sm:inline">
                  {activePreset.domain}
                </span>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1 text-xs text-[#9CA3AF] transition-colors hover:border-[#374151] hover:text-[#F3F4F6] whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Defaults
                </button>
              </div>
            </div>

            {/* 3-Pane Engineering Workbench */}
            <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-12">
              <div className="lg:col-span-3">
                <ProcessChannelInspector
                  nodes={activePreset.nodes}
                  edges={activePreset.edges}
                  buildConfig={activePreset.buildConfig}
                  selectedNodeId={selectedNodeId}
                  selectedEdgeId={selectedEdgeId}
                  onSelectNode={setSelectedNodeId}
                  onSelectEdge={setSelectedEdgeId}
                  onAddNode={handleAddNode}
                  onUpdateNode={handleUpdateNode}
                  onDeleteNode={handleDeleteNode}
                  onAddEdge={handleAddEdge}
                  onUpdateEdge={handleUpdateEdge}
                  onDeleteEdge={handleDeleteEdge}
                  onUpdateBuildConfig={handleUpdateBuildConfig}
                  onSynthesize={handleSynthesize}
                  isSynthesizing={isSynthesizing}
                  synthesisSource={synthesisSource}
                />
              </div>

              <div className="space-y-3 lg:col-span-5">
                <IpcTopologyCanvas
                  nodes={activePreset.nodes}
                  edges={activePreset.edges}
                  report={report}
                  selectedNodeId={selectedNodeId}
                  selectedEdgeId={selectedEdgeId}
                  onSelectNode={setSelectedNodeId}
                  onSelectEdge={setSelectedEdgeId}
                  onAddFirstNode={handleAddNode}
                  onRestoreDefaults={handleResetDefaults}
                />
                <WcetOscilloscope
                  nodes={activePreset.nodes}
                  report={report}
                  boardProfile={activePreset.buildConfig.boardProfile}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={setSelectedNodeId}
                />
              </div>

              <div className="lg:col-span-4">
                <VerifierAndArtifactsPane
                  preset={activePreset}
                  report={report}
                  artifacts={artifacts}
                  onAutoFix={handleAutoFix}
                  onExplainAudit={handleExplainAudit}
                  auditAnalysis={auditAnalysis}
                  auditSource={auditSource}
                  isExplaining={isExplaining}
                />
              </div>
            </div>
          </>
        )}

        {mode === 'codelab' && (
          <InteractiveCodelabView
            onLoadFaultPresetInWorkbench={() => {
              handleSelectPreset('deadlock-inversion-trap');
              setMode('workbench');
            }}
            onLoadRpi5PresetInWorkbench={() => {
              handleSelectPreset('hailo8-pcie-pipeline');
              setMode('workbench');
            }}
          />
        )}

        {mode === 'evidence' && <QnxEvidenceMapView />}
      </main>
    </div>
  );
}
