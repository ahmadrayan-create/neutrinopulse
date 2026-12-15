import React from 'react';

interface EvidenceRow {
  primitive: string;
  repoPath: string;
  verification: string;
  targetUse: string;
}

const EVIDENCE_ROWS: EvidenceRow[] = [
  {
    primitive: 'dispatch_create() / name_attach(dpp, ...) / message_attach() / MsgReply()',
    repoPath: 'qnx-artifacts/src/neutrino_ipc_server.c:89-147 & src/engine/qnxArtifactGenerator.ts:162-215',
    verification: 'Rule QNX-IPC-001 (src/engine/qnxDeterministicVerifier.ts:16-119 DFS cycle check)',
    targetUse: 'Unified GNS + resource manager dispatch loop preventing orphaned channel descriptors',
  },
  {
    primitive: 'name_open() / TimerTimeout() / MsgSend() / ClockCycles()',
    repoPath: 'qnx-artifacts/src/neutrino_ipc_client.c:42-72 & src/engine/qnxArtifactGenerator.ts:285-305',
    verification: 'Rule QNX-IPC-001 & bounded SEND/REPLY timeout enforcement',
    targetUse: 'Deterministic microkernel IPC client with SYSPAGE_ENTRY(qtime)->cycles_per_sec latency logging',
  },
  {
    primitive: 'resmgr_attach() / iofunc_func_init() / ThreadCtl(_NTO_TCTL_IO)',
    repoPath: 'qnx-artifacts/src/neutrino_ipc_server.c:81-119 & src/data/presets.ts:10-25',
    verification: 'Rule QNX-SCHED-002 (src/engine/qnxDeterministicVerifier.ts:121-200 ceiling & RMPA)',
    targetUse: 'User-space hardware resource managers (/dev/lidar0, /dev/infusion_valve, /dev/hailo0)',
  },
  {
    primitive: 'SCHED_FIFO / SCHED_RR / SMP coreAffinity / Liu-Layland RMA',
    repoPath: 'src/engine/qnxDeterministicVerifier.ts:202-295 & src/components/WcetOscilloscope.tsx',
    verification: 'Rule QNX-WCET-003 (Per-core SMP coreMetrics utilization & 10ms swimlane oscilloscope)',
    targetUse: 'Deterministic multi-core scheduling & ClockCycles() execution slack telemetry',
  },
  {
    primitive: 'QNX POSIX Publish-Subscribe (/pps/...)',
    repoPath: 'src/data/presets.ts:52-65 & qnx-artifacts/neutrinopulse-rpi5.build:19-20',
    verification: 'Rule QNX-BUILD-004 (src/engine/qnxDeterministicVerifier.ts:297-339)',
    targetUse: 'Non-blocking delta state exchange (/pps/qnx/vehicle/aeb, /pps/perception/objects)',
  },
  {
    primitive: 'qcc (-Vgcc_ntox86_64, -Vgcc_ntoaarch64le) & CMake / Make',
    repoPath: 'qnx-artifacts/Makefile:1-35, CMakeLists.txt:1-11, qnx-toolchain.cmake:1-25',
    verification: 'Rule QNX-BUILD-004 (qcc target flag alignment + .zip project bundle export)',
    targetUse: 'Cross-compilation for QEMU x86_64 / aarch64le and Raspberry Pi 5',
  },
  {
    primitive: 'mkifs .build IFS Script (procnto-smp-instr, devc-serminiuart, slogger2)',
    repoPath: 'qnx-artifacts/neutrinopulse-rpi5.build:6-49 & src/engine/qnxArtifactGenerator.ts:389-447',
    verification: 'Rule QNX-BUILD-004 (Bootstrap, [+script], serial console reopen, kernel & slog2)',
    targetUse: 'Bootable QNX SDP 8.0 target IFS image packaging',
  },
];

export const QnxEvidenceMapView: React.FC = () => {
  return (
    <div data-testid="qnx-evidence-view" className="mx-auto max-w-6xl space-y-5">
      <div className="rounded-md border border-[#1F2937] bg-[#12171D] p-5">
        <h1 className="text-lg font-semibold text-[#F3F4F6]">
          Evidence of QNX SDP 8.0 Use &amp; Deterministic Architecture Boundary
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#9CA3AF]">
          Every QNX Neutrino RTOS primitive modeled in NeutrinoPulse Studio is mapped directly to verifiable source artifacts with exact file/line citations and sub-millisecond deterministic checks running with zero network dependency.
        </p>

        {/* Custom SVG Boundary Diagram */}
        <div className="mt-4 overflow-hidden rounded border border-[#1F2937] bg-[#0B0E11] p-3">
          <svg
            viewBox="0 0 840 185"
            className="w-full"
            role="img"
            aria-label="Deterministic RTOS Verification vs Probabilistic AI Boundary Diagram"
          >
            {/* Left Box: Probabilistic AI */}
            <rect x="16" y="22" width="246" height="140" rx="5" fill="#12171D" stroke="#38BDF8" strokeWidth="1.25" />
            <text x="30" y="46" fill="#38BDF8" fontSize="11" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              PROBABILISTIC LAYER (OPTIONAL)
            </text>
            <text x="30" y="70" fill="#F3F4F6" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">
              Gemini Topology Synthesizer
            </text>
            <text x="30" y="88" fill="#9CA3AF" fontSize="10" fontFamily="IBM Plex Sans, sans-serif">
              Natural language -&gt; candidate QNX graph
            </text>
            <text x="30" y="114" fill="#9CA3AF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              Offline Fallback: Local Synthesizer
            </text>
            <text x="30" y="138" fill="#F59E0B" fontSize="10" fontFamily="JetBrains Mono, monospace">
              Zero real-time authority
            </text>

            {/* Arrow 1 */}
            <line x1="262" y1="92" x2="298" y2="92" stroke="#38BDF8" strokeWidth="1.75" />
            <polygon points="298,87 308,92 298,97" fill="#38BDF8" />

            {/* Middle Box: Deterministic Engine */}
            <rect x="308" y="22" width="250" height="140" rx="5" fill="#12171D" stroke="#00E5A8" strokeWidth="1.5" />
            <text x="324" y="46" fill="#00E5A8" fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              DETERMINISTIC VERIFIER (&lt;2 ms)
            </text>
            <text x="324" y="70" fill="#F3F4F6" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              QNX-IPC-001: DFS MsgSend() Cycles
            </text>
            <text x="324" y="90" fill="#F3F4F6" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              QNX-SCHED-002: Ceiling &amp; RMPA
            </text>
            <text x="324" y="110" fill="#F3F4F6" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              QNX-WCET-003: SMP Core RMA Math
            </text>
            <text x="324" y="130" fill="#F3F4F6" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              QNX-BUILD-004: qcc &amp; .build IFS
            </text>
            <text x="324" y="149" fill="#00E5A8" fontSize="10" fontFamily="JetBrains Mono, monospace">
              100% Pure TypeScript · Air-gapped
            </text>

            {/* Arrow 2 */}
            <line x1="558" y1="92" x2="604" y2="92" stroke="#00E5A8" strokeWidth="1.75" />
            <polygon points="604,87 614,92 604,97" fill="#00E5A8" />

            {/* Right Box: QNX 8.0 Target Output */}
            <rect x="614" y="22" width="210" height="140" rx="5" fill="#12171D" stroke="#1F2937" strokeWidth="1.5" />
            <text x="630" y="46" fill="#F3F4F6" fontSize="11.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              QNX SDP 8.0 ARTIFACTS
            </text>
            <text x="630" y="70" fill="#9CA3AF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              neutrino_ipc_server.c
            </text>
            <text x="630" y="90" fill="#9CA3AF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              neutrino_ipc_client.c
            </text>
            <text x="630" y="110" fill="#9CA3AF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              Makefile + CMakeLists.txt
            </text>
            <text x="630" y="130" fill="#9CA3AF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              qnx-toolchain.cmake
            </text>
            <text x="630" y="150" fill="#00E5A8" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              mkifs target.build + .zip
            </text>
          </svg>
        </div>
      </div>

      {/* Mapping Matrix Table */}
      <div className="overflow-x-auto rounded-md border border-[#1F2937] bg-[#12171D]">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#1F2937] bg-[#0B0E11] font-mono text-[11px] text-[#9CA3AF]">
              <th className="px-4 py-3 font-semibold">QNX SDP 8.0 Primitive / Artifact</th>
              <th className="px-4 py-3 font-semibold">Exact Repository Path &amp; Lines</th>
              <th className="px-4 py-3 font-semibold">Deterministic Rule / Mechanism</th>
              <th className="px-4 py-3 font-semibold">Target Purpose</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1F2937]">
            {EVIDENCE_ROWS.map((row) => (
              <tr key={row.primitive} className="hover:bg-[#0B0E11]/60">
                <td className="px-4 py-3 font-mono text-[11px] text-[#00E5A8]">{row.primitive}</td>
                <td className="px-4 py-3 font-mono text-[11px] text-[#38BDF8]">{row.repoPath}</td>
                <td className="px-4 py-3 text-xs text-[#F3F4F6]">{row.verification}</td>
                <td className="px-4 py-3 text-xs text-[#9CA3AF]">{row.targetUse}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
