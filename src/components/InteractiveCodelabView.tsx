import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Download, Play } from 'lucide-react';

interface InteractiveCodelabViewProps {
  onLoadFaultPresetInWorkbench: () => void;
  onLoadRpi5PresetInWorkbench: () => void;
}

interface CodelabStep {
  id: number;
  title: string;
  duration: string;
  summary: string;
  codeSnippet: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  actionLabel?: string;
  actionType?: 'fault' | 'rpi5';
}

const CODELAB_STEPS: CodelabStep[] = [
  {
    id: 1,
    title: '01. Synchronous MsgSend / MsgReceive / MsgReply vs. Linux Sockets',
    duration: '6 min',
    summary:
      'In QNX Neutrino RTOS 8.0, processes communicate across isolated virtual address spaces via deterministic synchronous message passing. Calling MsgSend() transitions the client thread directly into STATE_SEND and transfers payload bytes with minimal kernel copying until the server calls MsgReply().',
    codeSnippet: `int coid = name_open("brake_actuator_srv_ipc", 0);
uint64_t timeout = 500ULL * 1000ULL; /* 500 us bounded wait */
TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &timeout, NULL);
int status = MsgSend(coid, &req, sizeof(req), &rep, sizeof(rep));`,
    question: 'What state does a QNX Neutrino client thread enter after the server calls MsgReceive() but before MsgReply()?',
    options: [
      'STATE_REPLY (blocked waiting for the server reply)',
      'STATE_READY (scheduled immediately in parallel)',
      'STATE_SIGWAIT (sleeping on a POSIX signal)',
    ],
    correctIndex: 0,
    explanation:
      'Once the server retrieves the message with MsgReceive(), the client transitions from STATE_SEND to STATE_REPLY until MsgReply() completes the transaction.',
  },
  {
    id: 2,
    title: '02. Detecting & Eliminating SEND-Blocked IPC Cycles',
    duration: '8 min',
    summary:
      'If Process A calls MsgSend() to Process B while Process B calls MsgSend() back to Process A, both threads block permanently in STATE_SEND / STATE_REPLY. NeutrinoPulse detects this deterministically via DFS cycle analysis (Rule QNX-IPC-001) and breaks the cycle using asynchronous pulses or QNX PPS deltas.',
    codeSnippet: `/* Break synchronous cycle by delivering a non-blocking Pulse instead of MsgSend */
struct sigevent ev;
SIGEV_PULSE_INIT(&ev, coid, SIGEV_PULSE_PRIO_INHERIT, NP_PULSE_CODE_ALARM, 0);
MsgDeliverEvent(rcvid, &ev);`,
    question: 'Which QNX Neutrino mechanism safely breaks a bidirectional MsgSend() deadlock cycle?',
    options: [
      'Increasing stack size with pthread_attr_setstacksize()',
      'Replacing the reverse MsgSend() callback with a non-blocking Pulse / MsgDeliverEvent()',
      'Calling fork() inside the resource manager',
    ],
    correctIndex: 1,
    explanation:
      'Pulses are fixed-size asynchronous notifications queued by the microkernel without blocking the sender in STATE_REPLY.',
    actionLabel: 'Load Fault Preset into Workbench',
    actionType: 'fault',
  },
  {
    id: 3,
    title: '03. Preventing SCHED_FIFO Priority Inversion in Resource Managers',
    duration: '8 min',
    summary:
      'QNX device drivers run as unprivileged user-space resource managers using resmgr_attach() and iofunc_func_init(). If a priority-30 safety client sends a synchronous MsgSend() to a priority-10 resource manager without ceiling alignment, medium-priority threads can preempt the server and starve the safety client.',
    codeSnippet: `dispatch_t *dpp = dispatch_create();
iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
iofunc_attr_init(&io_attr, S_IFNAM | 0666, 0, 0);
resmgr_attach(dpp, &resmgr_attr, "/dev/lidar0", _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &io_attr);`,
    question: 'Why do QNX 8.0 resource managers improve fault isolation compared to monolithic kernel drivers?',
    options: [
      'They run in isolated user-space processes with MMU memory protection',
      'They disable hardware interrupts permanently',
      'They bypass SCHED_FIFO priority scheduling',
    ],
    correctIndex: 0,
    explanation:
      'A fault inside a QNX resource manager is contained within its user-space process boundary and can be restarted without crashing procnto-smp-instr.',
  },
  {
    id: 4,
    title: '04. Cross-Compiling with qcc & Running in QEMU',
    duration: '6 min',
    summary:
      'Source your QNX SDP 8.0 environment script (qnxsdp-env.sh) and cross-compile using qcc with explicit architecture variants (-Vgcc_ntox86_64 for QEMU x86_64 or -Vgcc_ntoaarch64le for ARM64 / Raspberry Pi 5).',
    codeSnippet: `source ~/qnx800/qnxsdp-env.sh
qcc -Vgcc_ntox86_64 -Wall -O2 -g -o build/neutrino_ipc_server src/neutrino_ipc_server.c
qcc -Vgcc_ntoaarch64le -Wall -O2 -g -o build/neutrino_ipc_server_arm64 src/neutrino_ipc_server.c`,
    question: 'Which qcc variant flag targets 64-bit little-endian ARMv8 (Raspberry Pi 5 / QEMU aarch64)?',
    options: [
      '-Vgcc_ntox86_64',
      '-Vgcc_ntoaarch64le',
      '-march=native',
    ],
    correctIndex: 1,
    explanation:
      'qcc uses -Vgcc_ntoaarch64le for 64-bit little-endian ARM targets running QNX Neutrino 8.0.',
  },
  {
    id: 5,
    title: '05. Packaging a Bootable QNX .build IFS Image for Raspberry Pi 5',
    duration: '7 min',
    summary:
      'Combine the BSP startup binary (startup-bcm2712-rpi5), microkernel (procnto-smp-instr), slogger2, QNX PPS (/pps), and your compiled IPC binaries into a bootable Image File System (IFS) using mkifs.',
    codeSnippet: `[image=0x80000]
[virtual=aarch64le,raw] .bootstrap = {
    startup-bcm2712-rpi5 -v -D miniuart
    PATH=/proc/boot:/bin:/usr/bin procnto-smp-instr -v
}
[+script] .script = {
    slogger2 -s 32768 &
    pps -m /pps &
    /proc/boot/hailort_infer_srv &
}`,
    question: 'Which QNX utility compiles a .build script into a bootable target IFS image?',
    options: [
      'mkifs',
      'ldconfig',
      'systemd-analyze',
    ],
    correctIndex: 0,
    explanation:
      'mkifs parses the .build bootstrap and [+script] directives to emit a self-contained bootable QNX IFS image.',
    actionLabel: 'Load RPi 5 Preset into Workbench',
    actionType: 'rpi5',
  },
];

const CODELAB_MARKDOWN = `# QNX SDP 8.0 Codelab: Building Deadlock-Free Neutrino IPC & User-Space Resource Managers

**Duration:** ~35 minutes  
**QNX Version:** QNX SDP 8.0 (QNX Everywhere)  
**Targets:** QEMU (x86_64 / aarch64le) and Raspberry Pi 5 (bcm2712)  
**Toolchain:** \`qcc\` (\`-Vgcc_ntox86_64\`, \`-Vgcc_ntoaarch64le\`), GNU Make, CMake, \`mkifs\`

${CODELAB_STEPS.map(
  (s) => `## ${s.title}
${s.summary}

\`\`\`c
${s.codeSnippet}
\`\`\`
`
).join('\n')}
`;

export const InteractiveCodelabView: React.FC<InteractiveCodelabViewProps> = ({
  onLoadFaultPresetInWorkbench,
  onLoadRpi5PresetInWorkbench,
}) => {
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const step = CODELAB_STEPS[activeStepIdx];
  const selectedAns = answers[step.id];
  const completedCount = Object.entries(answers).filter(([id, ans]) => {
    const found = CODELAB_STEPS.find((s) => s.id === Number(id));
    return found && found.correctIndex === ans;
  }).length;

  const handleDownloadCodelab = () => {
    const blob = new Blob([CODELAB_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'CODELAB.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div data-testid="interactive-codelab-view" className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#1F2937] bg-[#12171D] p-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-[#00E5A8]">
            <BookOpen className="h-4 w-4" />
            <span>QNX SDP 8.0 Hands-On Codelab</span>
          </div>
          <h1 className="mt-1 text-lg font-semibold text-[#F3F4F6]">
            Building Deadlock-Free Neutrino IPC &amp; User-Space Resource Managers
          </h1>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            Completed checks: <span className="font-mono tabular-nums text-[#00E5A8]">{completedCount}/{CODELAB_STEPS.length}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCodelab}
          className="inline-flex items-center gap-1.5 rounded border border-[#38BDF8] bg-[#38BDF8]/10 px-3.5 py-2 text-xs font-medium text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          Download CODELAB.md
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Step Rail */}
        <nav className="lg:col-span-4 flex flex-col gap-2 rounded-md border border-[#1F2937] bg-[#12171D] p-3">
          {CODELAB_STEPS.map((item, idx) => {
            const isCurrent = idx === activeStepIdx;
            const isSolved = answers[item.id] === item.correctIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveStepIdx(idx)}
                className={`flex items-start justify-between gap-2 rounded border p-2.5 text-left transition-colors ${
                  isCurrent
                    ? 'border-[#00E5A8] bg-[#00E5A8]/10 text-[#F3F4F6]'
                    : 'border-[#1F2937] bg-[#0B0E11] text-[#9CA3AF] hover:text-[#F3F4F6]'
                }`}
              >
                <div>
                  <div className="text-xs font-medium text-[#F3F4F6]">{item.title}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#9CA3AF]">{item.duration}</div>
                </div>
                {isSolved && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00E5A8]" />}
              </button>
            );
          })}
        </nav>

        {/* Active Step Content */}
        <article className="lg:col-span-8 space-y-4 rounded-md border border-[#1F2937] bg-[#12171D] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3">
            <h2 className="text-base font-semibold text-[#F3F4F6]">{step.title}</h2>
            <span className="font-mono text-xs text-[#9CA3AF]">{step.duration}</span>
          </div>

          <p className="text-sm leading-relaxed text-[#D1D5DB]">{step.summary}</p>

          <pre className="overflow-x-auto rounded border border-[#1F2937] bg-[#0B0E11] p-3.5 font-mono text-xs leading-relaxed text-[#E5E7EB]">
            {step.codeSnippet}
          </pre>

          {step.actionLabel && (
            <div>
              <button
                type="button"
                onClick={
                  step.actionType === 'fault'
                    ? onLoadFaultPresetInWorkbench
                    : onLoadRpi5PresetInWorkbench
                }
                className="inline-flex items-center gap-1.5 rounded border border-[#00E5A8] bg-[#00E5A8]/15 px-3.5 py-2 text-xs font-semibold text-[#00E5A8] transition-colors hover:bg-[#00E5A8]/25"
              >
                <Play className="h-3.5 w-3.5" />
                {step.actionLabel}
              </button>
            </div>
          )}

          {/* Check Your Understanding */}
          <div className="space-y-2.5 rounded border border-[#1F2937] bg-[#0B0E11] p-4">
            <div className="text-xs font-semibold text-[#38BDF8]">Check Your Understanding</div>
            <p className="text-xs font-medium text-[#F3F4F6]">{step.question}</p>
            <div className="space-y-1.5">
              {step.options.map((opt, oIdx) => {
                const isChosen = selectedAns === oIdx;
                const isCorrect = oIdx === step.correctIndex;
                let borderCls = 'border-[#1F2937] bg-[#12171D] text-[#D1D5DB] hover:border-[#374151]';
                if (isChosen) {
                  borderCls = isCorrect
                    ? 'border-[#00E5A8] bg-[#00E5A8]/10 text-[#00E5A8]'
                    : 'border-[#EF4444] bg-[#EF4444]/10 text-[#EF4444]';
                }
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [step.id]: oIdx }))}
                    className={`w-full rounded border px-3 py-2 text-left text-xs transition-colors ${borderCls}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
            {selectedAns !== undefined && (
              <p
                className={`text-xs ${
                  selectedAns === step.correctIndex ? 'text-[#00E5A8]' : 'text-[#F59E0B]'
                }`}
              >
                {selectedAns === step.correctIndex ? '● Verified: ' : '▲ Hint: '}
                {step.explanation}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={activeStepIdx === 0}
              onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
              className="rounded border border-[#1F2937] bg-[#0B0E11] px-3 py-1.5 text-xs text-[#F3F4F6] disabled:opacity-40"
            >
              Previous Step
            </button>
            <button
              type="button"
              disabled={activeStepIdx === CODELAB_STEPS.length - 1}
              onClick={() => setActiveStepIdx((i) => Math.min(CODELAB_STEPS.length - 1, i + 1))}
              className="rounded border border-[#00E5A8] bg-[#00E5A8]/10 px-3 py-1.5 text-xs font-medium text-[#00E5A8] disabled:opacity-40"
            >
              Next Step
            </button>
          </div>
        </article>
      </div>
    </div>
  );
};
