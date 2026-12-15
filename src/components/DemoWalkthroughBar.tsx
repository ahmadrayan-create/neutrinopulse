import React from 'react';
import { X, ArrowRight } from 'lucide-react';

interface DemoWalkthroughBarProps {
  step: number;
  onStepChange: (step: number) => void;
  onClose: () => void;
}

const WALKTHROUGH_STEPS = [
  {
    title: '1. Inspect Verified SDV Pipeline',
    detail:
      'Review the deterministic Autonomous Emergency Braking topology: /dev/lidar0 resource manager -> Fusion Server -> Brake Actuator Server + QNX PPS telemetry.',
    actionLabel: 'Next: Inject Deadlock & Inversion',
  },
  {
    title: '2. Inject IPC Deadlock & Priority Inversion',
    detail:
      'Loaded Fault Injection preset: circular MsgSend() cycle (motion_safety_mon <-> diag_log_resmgr), SCHED_FIFO priority inversion (P30 -> P10), and RMA over-utilization.',
    actionLabel: 'Next: Run Auto-Fix Audit',
  },
  {
    title: '3. Deterministic Audit & Auto-Fix',
    detail:
      'Pure TypeScript verifier broke the synchronous MsgSend() cycle into Pulse_Async, aligned SCHED_FIFO server ceilings, and scaled WCET budgets below the RMA bound.',
    actionLabel: 'Next: Inspect Codelab & Evidence',
  },
  {
    title: '4. QNX 8.0 Artifacts & Codelab Ready',
    detail:
      'Switch to the QNX 8.0 Artifacts tab to download the compiled C/Makefile/CMake/IFS bundle, or explore the Interactive Codelab and QNX Evidence Map.',
    actionLabel: 'Finish Walkthrough',
  },
];

export const DemoWalkthroughBar: React.FC<DemoWalkthroughBarProps> = ({
  step,
  onStepChange,
  onClose,
}) => {
  const current = WALKTHROUGH_STEPS[step] ?? WALKTHROUGH_STEPS[0];

  return (
    <div
      data-testid="demo-walkthrough-bar"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#38BDF8] bg-[#12171D] px-4 py-2.5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#38BDF8]">
          <span>DEMO WALKTHROUGH ({step + 1}/4)</span>
          <span className="text-[#F3F4F6]">— {current.title}</span>
        </div>
        <p className="mt-0.5 text-xs text-[#9CA3AF]">{current.detail}</p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            if (step < WALKTHROUGH_STEPS.length - 1) {
              onStepChange(step + 1);
            } else {
              onClose();
            }
          }}
          className="inline-flex items-center gap-1.5 rounded border border-[#00E5A8] bg-[#00E5A8]/15 px-3 py-1.5 text-xs font-semibold text-[#00E5A8] hover:bg-[#00E5A8]/25 whitespace-nowrap"
        >
          {current.actionLabel}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Close Demo Walkthrough"
          onClick={onClose}
          className="rounded border border-[#1F2937] bg-[#0B0E11] p-1.5 text-[#9CA3AF] hover:text-[#F3F4F6]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
