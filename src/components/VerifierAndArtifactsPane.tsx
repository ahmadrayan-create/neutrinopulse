import React, { useState } from 'react';
import { Check, Copy, Download, ShieldCheck, Wrench, FileCode2, Archive } from 'lucide-react';
import type { GeneratedArtifacts, QnxSystemPreset, VerificationReport } from '../types/qnx';
import type { SynthesisSource } from '../services/geminiService';
import { createZipBlob } from '../lib/zipBuilder';

interface VerifierAndArtifactsPaneProps {
  preset: QnxSystemPreset;
  report: VerificationReport;
  artifacts: GeneratedArtifacts;
  onAutoFix: () => void;
  onExplainAudit: () => Promise<void>;
  auditAnalysis: string | null;
  auditSource: SynthesisSource | null;
  isExplaining: boolean;
}

type RightTab = 'verifier' | 'artifacts';
type ArtifactKey =
  | 'serverC'
  | 'clientC'
  | 'makefile'
  | 'cmakeLists'
  | 'cmakeToolchain'
  | 'ifsBuildFile';

const ARTIFACT_META: { key: ArtifactKey; label: string; filename: string }[] = [
  { key: 'serverC', label: 'server.c', filename: 'neutrino_ipc_server.c' },
  { key: 'clientC', label: 'client.c', filename: 'neutrino_ipc_client.c' },
  { key: 'makefile', label: 'Makefile', filename: 'Makefile' },
  { key: 'cmakeLists', label: 'CMakeLists.txt', filename: 'CMakeLists.txt' },
  { key: 'cmakeToolchain', label: 'Toolchain', filename: 'qnx-toolchain.cmake' },
  { key: 'ifsBuildFile', label: 'target.build', filename: 'neutrinopulse.build' },
];

function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function downloadTextFile(filename: string, content: string) {
  triggerBlobDownload(filename, new Blob([content], { type: 'text/plain;charset=utf-8' }));
}

export const VerifierAndArtifactsPane: React.FC<VerifierAndArtifactsPaneProps> = ({
  preset,
  report,
  artifacts,
  onAutoFix,
  onExplainAudit,
  auditAnalysis,
  auditSource,
  isExplaining,
}) => {
  const [activeTab, setActiveTab] = useState<RightTab>('verifier');
  const [activeArtifact, setActiveArtifact] = useState<ArtifactKey>('serverC');
  const [copied, setCopied] = useState(false);

  const currentMeta = ARTIFACT_META.find((a) => a.key === activeArtifact) ?? ARTIFACT_META[0];
  const currentCode = artifacts[currentMeta.key];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API fallback ignored
    }
  };

  const handleDownloadZipBundle = () => {
    const targetReadme = `# NeutrinoPulse Studio — Exported QNX SDP 8.0 Project

- **Preset:** ${preset.name}
- **Target Architecture:** ${preset.buildConfig.targetArch}
- **Board Profile:** ${preset.buildConfig.boardProfile}

## Build with GNU Make
\`\`\`bash
source ~/qnx800/qnxsdp-env.sh
make ARCH=${preset.buildConfig.targetArch}
mkifs -v neutrinopulse.build neutrinopulse-${preset.buildConfig.targetArch}.ifs
\`\`\`

## Build with CMake
\`\`\`bash
source ~/qnx800/qnxsdp-env.sh
cmake -B build -DCMAKE_TOOLCHAIN_FILE=qnx-toolchain.cmake -DQNX_ARCH=${preset.buildConfig.targetArch}
cmake --build build
\`\`\`
`;

    const zipBlob = createZipBlob([
      { path: 'src/neutrino_ipc_server.c', content: artifacts.serverC },
      { path: 'src/neutrino_ipc_client.c', content: artifacts.clientC },
      { path: 'Makefile', content: artifacts.makefile },
      { path: 'CMakeLists.txt', content: artifacts.cmakeLists },
      { path: 'qnx-toolchain.cmake', content: artifacts.cmakeToolchain },
      { path: 'neutrinopulse.build', content: artifacts.ifsBuildFile },
      { path: 'README_TARGET.md', content: targetReadme },
    ]);
    triggerBlobDownload('neutrinopulse-qnx8-bundle.zip', zipBlob);
  };

  const handleDownloadShellInstaller = () => {
    const bundleScript = `#!/usr/bin/env bash
# NeutrinoPulse Studio — Full QNX SDP 8.0 Project Bundle Installer
# System: ${preset.name}
# Target: ${preset.buildConfig.targetArch} (${preset.buildConfig.boardProfile})
set -euo pipefail

mkdir -p neutrinopulse-qnx/src
cd neutrinopulse-qnx

cat << 'EOF_SERVER' > src/neutrino_ipc_server.c
${artifacts.serverC}
EOF_SERVER

cat << 'EOF_CLIENT' > src/neutrino_ipc_client.c
${artifacts.clientC}
EOF_CLIENT

cat << 'EOF_MAKEFILE' > Makefile
${artifacts.makefile}
EOF_MAKEFILE

cat << 'EOF_CMAKELISTS' > CMakeLists.txt
${artifacts.cmakeLists}
EOF_CMAKELISTS

cat << 'EOF_CMAKE' > qnx-toolchain.cmake
${artifacts.cmakeToolchain}
EOF_CMAKE

cat << 'EOF_IFS' > neutrinopulse.build
${artifacts.ifsBuildFile}
EOF_IFS

echo "Extracted NeutrinoPulse QNX SDP 8.0 project into ./neutrinopulse-qnx"
echo "Build with: make ARCH=${preset.buildConfig.targetArch}"
`;
    downloadTextFile('install_qnx_bundle.sh', bundleScript);
  };

  return (
    <section className="flex flex-col rounded-md border border-[#1F2937] bg-[#12171D]">
      {/* Top Tabs */}
      <div className="flex border-b border-[#1F2937] bg-[#0B0E11] p-1">
        <button
          type="button"
          onClick={() => setActiveTab('verifier')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'verifier'
              ? 'border border-[#1F2937] bg-[#12171D] text-[#00E5A8]'
              : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Deterministic Verifier
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('artifacts')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'artifacts'
              ? 'border border-[#1F2937] bg-[#12171D] text-[#38BDF8]'
              : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
          }`}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          QNX 8.0 Artifacts
        </button>
      </div>

      {activeTab === 'verifier' ? (
        <div className="flex flex-1 flex-col gap-3 p-3">
          {/* Runtime & Action Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1F2937] bg-[#0B0E11] px-3 py-2">
            <div className="font-mono text-xs tabular-nums">
              <span className="text-[#9CA3AF]">Audit Time: </span>
              <span className="font-semibold text-[#00E5A8]">
                {report.executionTimeMs.toFixed(2)} ms
              </span>
              <span className="mx-2 text-[#374151]">·</span>
              <span className="text-[#9CA3AF]">Offline Pure TS</span>
            </div>

            {!report.isDeterministicSafe && (
              <button
                type="button"
                onClick={onAutoFix}
                className="inline-flex items-center gap-1.5 rounded border border-[#00E5A8] bg-[#00E5A8]/15 px-3 py-1 text-xs font-semibold text-[#00E5A8] transition-colors hover:bg-[#00E5A8]/25 whitespace-nowrap"
              >
                <Wrench className="h-3.5 w-3.5" />
                Auto-Fix Faults
              </button>
            )}
          </div>

          {/* SMP Core Utilization Readout Strip */}
          {report.coreMetrics.length > 0 && (
            <div
              data-testid="smp-core-metrics"
              className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px] tabular-nums"
            >
              {report.coreMetrics.map((core) => {
                const statusColor =
                  core.utilizationPct > 100
                    ? '#EF4444'
                    : core.utilizationPct > core.rmaBoundPct
                      ? '#F59E0B'
                      : '#00E5A8';
                return (
                  <div
                    key={core.coreId}
                    className="flex items-center justify-between rounded border border-[#1F2937] bg-[#0B0E11] px-2 py-1"
                  >
                    <span className="text-[#9CA3AF]">
                      Core {core.coreId} (n={core.taskCount})
                    </span>
                    <span style={{ color: statusColor }} className="font-semibold">
                      {core.utilizationPct.toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Rule Cards */}
          <div className="flex flex-col gap-2.5 overflow-y-auto pr-0.5">
            {report.issues.map((issue) => {
              const color =
                issue.severity === 'CRITICAL'
                  ? '#EF4444'
                  : issue.severity === 'WARNING'
                    ? '#F59E0B'
                    : '#00E5A8';
              const glyph =
                issue.severity === 'CRITICAL'
                  ? '✖ CRITICAL'
                  : issue.severity === 'WARNING'
                    ? '▲ WARNING'
                    : '● PASS';

              return (
                <div
                  key={issue.id}
                  data-testid={`rule-${issue.ruleCode}`}
                  className="rounded border border-[#1F2937] bg-[#0B0E11] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#F3F4F6]">
                      {issue.ruleCode}
                    </span>
                    <span
                      className="font-mono text-[11px] font-semibold"
                      style={{ color }}
                    >
                      {glyph}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-[#F3F4F6]">
                    {issue.title}
                  </div>
                  <p className="mt-1 font-mono text-[11px] leading-relaxed text-[#9CA3AF]">
                    {issue.deterministicProof}
                  </p>
                  {issue.severity !== 'PASS' && (
                    <p className="mt-1.5 border-t border-[#1F2937] pt-1.5 text-[11px] text-[#F3F4F6]">
                      <span className="font-semibold text-[#38BDF8]">Remediation: </span>
                      {issue.remediation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Optional Diagnostic Explanation */}
          <div className="border-t border-[#1F2937] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onExplainAudit}
                disabled={isExplaining}
                className="rounded border border-[#1F2937] bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-[#38BDF8] transition-colors hover:border-[#38BDF8] disabled:opacity-50"
              >
                {isExplaining ? 'Analyzing Report...' : 'Diagnostic Summary'}
              </button>
              {auditSource && (
                <span className="font-mono text-[10px] text-[#9CA3AF]">
                  {auditSource === 'gemini' ? 'Gemini AI' : 'Deterministic Local'}
                </span>
              )}
            </div>
            {auditAnalysis && (
              <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-[#1F2937] bg-[#0B0E11] p-2 font-mono text-[11px] text-[#F3F4F6]">
                {auditAnalysis}
              </pre>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-2.5 p-3">
          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1 border-b border-[#1F2937] pb-2">
            {ARTIFACT_META.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveArtifact(item.key)}
                className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors whitespace-nowrap ${
                  activeArtifact === item.key
                    ? 'border-[#38BDF8] bg-[#38BDF8]/10 text-[#38BDF8]'
                    : 'border-[#1F2937] bg-[#0B0E11] text-[#9CA3AF] hover:text-[#F3F4F6]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-[#9CA3AF]">
              {currentMeta.filename}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1 text-xs text-[#F3F4F6] hover:border-[#38BDF8] whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#00E5A8]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => downloadTextFile(currentMeta.filename, currentCode)}
                className="inline-flex items-center gap-1 rounded border border-[#1F2937] bg-[#0B0E11] px-2.5 py-1 text-xs text-[#F3F4F6] hover:border-[#00E5A8] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download File
              </button>
            </div>
          </div>

          {/* Code Viewer */}
          <pre
            data-testid="artifact-code-viewer"
            className="max-h-[430px] min-h-[280px] flex-1 overflow-auto rounded border border-[#1F2937] bg-[#0B0E11] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB]"
          >
            {currentCode}
          </pre>

          {/* Cross-Platform Bundle Exports */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadZipBundle}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded border border-[#00E5A8] bg-[#00E5A8]/10 px-3 py-2 text-xs font-semibold text-[#00E5A8] transition-colors hover:bg-[#00E5A8]/20 whitespace-nowrap"
            >
              <Archive className="h-3.5 w-3.5" />
              Download QNX Project (.zip)
            </button>
            <button
              type="button"
              onClick={handleDownloadShellInstaller}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-[#1F2937] bg-[#0B0E11] px-3 py-2 text-xs text-[#9CA3AF] transition-colors hover:border-[#38BDF8] hover:text-[#F3F4F6] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              .sh Installer
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
