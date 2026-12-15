import React from 'react';

interface EvidenceRow {
  primitive: string;
  repoPath: string;
  verification: string;
  targetUse: string;
}

const EVIDENCE_ROWS: EvidenceRow[] = [
  {
    primitive: 'ChannelCreate() / ConnectAttach() / MsgSend() / MsgReceive() / MsgReply()',
    repoPath: 'src/engine/qnxArtifactGenerator.ts & qnx-artifacts/src/neutrino_ipc_server.c',
    verification: 'Rule QNX-IPC-001 (DFS SEND-blocked deadlock cycle detector)',
    targetUse: 'Synchronous microkernel IPC & bounded TimerTimeout() client-server transport',
  },
  {
    primitive: 'resmgr_attach() / iofunc_func_init() / ThreadCtl(_NTO_TCTL_IO)',
    repoPath: 'src/data/presets.ts & qnx-artifacts/src/neutrino_ipc_server.c',
    verification: 'Rule QNX-SCHED-002 (Resource manager priority-ceiling check)',
    targetUse: 'User-space hardware drivers (/dev/lidar0, /dev/infusion_valve, /dev/hailo0)',
  },
  {
    primitive: 'SCHED_FIFO / SCHED_RR / ClockCycles() / SYSPAGE_ENTRY(qtime)',
    repoPath: 'src/engine/qnxDeterministicVerifier.ts & src/components/WcetOscilloscope.tsx',
    verification: 'Rule QNX-WCET-003 (Liu & Layland RMA utilization bound & 10ms oscilloscope)',
    targetUse: 'Deterministic sub-microsecond latency budgeting and thread preemption analysis',
  },
  {
    primitive: 'QNX POSIX Publish-Subscribe (/pps/...)',
    repoPath: 'src/data/presets.ts & qnx-artifacts/neutrinopulse-rpi5.build',
    verification: 'Rule QNX-BUILD-004 (Verifies pps -m /pps daemon startup when enablePps=true)',
    targetUse: 'Non-blocking delta state exchange (/pps/qnx/vehicle/aeb, /pps/perception/objects)',
  },
  {
    primitive: 'qcc (-Vgcc_ntox86_64, -Vgcc_ntoaarch64le) & CMake QNX Toolchain',
    repoPath: 'qnx-artifacts/Makefile & qnx-artifacts/qnx-toolchain.cmake',
    verification: 'Rule QNX-BUILD-004 (Validates qcc target flag alignment against targetArch)',
    targetUse: 'Cross-compilation for QEMU x86_64 / aarch64le and Raspberry Pi 5',
  },
  {
    primitive: 'mkifs .build IFS Script (procnto-smp-instr, [+script], slogger2)',
    repoPath: 'src/engine/qnxArtifactGenerator.ts & qnx-artifacts/neutrinopulse-rpi5.build',
    verification: 'Rule QNX-BUILD-004 (Bootstrap, [+script], kernel image & slog2 check)',
    targetUse: 'Bootable QNX 8.0 target system image generation',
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
          Every QNX Neutrino RTOS primitive modeled in NeutrinoPulse Studio is mapped directly to verifiable source artifacts and sub-millisecond deterministic checks running with zero network dependency.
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
              QNX-SCHED-002: SCHED_FIFO Inversion
            </text>
            <text x="324" y="110" fill="#F3F4F6" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              QNX-WCET-003: Liu-Layland RMA Math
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
              Makefile (qcc x86_64/arm64)
            </text>
            <text x="630" y="130" fill="#9CA3AF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              qnx-toolchain.cmake
            </text>
            <text x="630" y="150" fill="#00E5A8" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              mkifs target.build IFS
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
              <th className="px-4 py-3 font-semibold">Repository Path</th>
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
