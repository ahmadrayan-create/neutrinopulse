export type QnxTargetArch = 'x86_64' | 'aarch64le';

export type QnxBoardProfile = 'qemu-x86_64' | 'qemu-aarch64le' | 'rpi5-bcm2712';

export type QnxProcessRole = 'client' | 'server' | 'resmgr' | 'pps_broker';

export type QnxSchedPolicy = 'SCHED_FIFO' | 'SCHED_RR';

export type IpcMechanism = 'MsgSend_Sync' | 'Pulse_Async' | 'PPS_Delta';

export interface QnxProcessNode {
  id: string;
  name: string;
  role: QnxProcessRole;
  priority: number;
  schedPolicy: QnxSchedPolicy;
  wcetUs: number;
  periodUs: number;
  coreAffinity: number;
  apiPrimitives: string[];
  ppsPath?: string;
  description: string;
}

export interface IpcChannelEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  mechanism: IpcMechanism;
  payloadBytes: number;
  timeoutUs: number;
  channelSymbol: string;
}

export interface QnxBuildConfig {
  targetArch: QnxTargetArch;
  boardProfile: QnxBoardProfile;
  qccFlags: string[];
  enablePps: boolean;
  enableSlog2: boolean;
  bootScriptSnippet: string;
}

export interface QnxSystemPreset {
  id: string;
  name: string;
  domain: 'Automotive SDV' | 'Robotics & Medical' | 'Low-Level Driver';
  summary: string;
  nodes: QnxProcessNode[];
  edges: IpcChannelEdge[];
  buildConfig: QnxBuildConfig;
}

export type VerificationSeverity = 'CRITICAL' | 'WARNING' | 'PASS';

export interface VerificationIssue {
  id: string;
  severity: VerificationSeverity;
  ruleCode: 'QNX-IPC-001' | 'QNX-SCHED-002' | 'QNX-WCET-003' | 'QNX-BUILD-004';
  title: string;
  deterministicProof: string;
  affectedIds: string[];
  remediation: string;
}

export interface CoreRmaMetric {
  coreId: number;
  taskCount: number;
  utilizationPct: number;
  rmaBoundPct: number;
}

export interface VerificationReport {
  isDeterministicSafe: boolean;
  totalCpuUtilizationPct: number;
  rmaBoundPct: number;
  coreMetrics: CoreRmaMetric[];
  executionTimeMs: number;
  issues: VerificationIssue[];
}

export interface GeneratedArtifacts {
  serverC: string;
  clientC: string;
  makefile: string;
  cmakeLists: string;
  cmakeToolchain: string;
  ifsBuildFile: string;
}
