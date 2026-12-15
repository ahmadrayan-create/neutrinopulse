import type { QnxSystemPreset } from '../types/qnx';

export const DEFAULT_QNX_PRESETS: QnxSystemPreset[] = [
  {
    id: 'sdv-aeb-nominal',
    name: 'SDV Autonomous Emergency Braking (Verified Deterministic)',
    domain: 'Automotive SDV',
    summary:
      'Deterministic QNX SDP 8.0 automotive emergency braking pipeline: user-space /dev/lidar0 resource manager -> sensor fusion engine -> brake actuator server with /pps/qnx/vehicle/aeb telemetry.',
    nodes: [
      {
        id: 'node-lidar-resmgr',
        name: 'lidar_resmgr',
        role: 'resmgr',
        priority: 24,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 420,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['resmgr_attach', 'iofunc_func_init', 'ClockCycles'],
        ppsPath: '/dev/lidar0',
        description:
          'User-space QNX resource manager exposing /dev/lidar0 point-cloud frames with zero monolithic kernel coupling.',
      },
      {
        id: 'node-fusion-engine',
        name: 'aeb_fusion_srv',
        role: 'server',
        priority: 28,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 850,
        periodUs: 10000,
        coreAffinity: 1,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply', 'MsgSend'],
        description:
          'Time-to-collision estimator receiving LiDAR frames and issuing synchronous emergency braking commands.',
      },
      {
        id: 'node-brake-actuator',
        name: 'brake_actuator_srv',
        role: 'server',
        priority: 32,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 210,
        periodUs: 5000,
        coreAffinity: 2,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply', 'ClockCycles'],
        description:
          'Highest-priority safety-critical brake actuator server enforcing bounded response time under SCHED_FIFO.',
      },
      {
        id: 'node-pps-telemetry',
        name: 'pps_vehicle_bridge',
        role: 'pps_broker',
        priority: 18,
        schedPolicy: 'SCHED_RR',
        wcetUs: 150,
        periodUs: 10000,
        coreAffinity: 3,
        apiPrimitives: ['open', 'write', 'MsgDeliverEvent'],
        ppsPath: '/pps/qnx/vehicle/aeb',
        description:
          'QNX POSIX Publish-Subscribe telemetry publisher streaming non-blocking state deltas to cockpit HMI.',
      },
    ],
    edges: [
      {
        id: 'edge-lidar-fusion',
        fromNodeId: 'node-lidar-resmgr',
        toNodeId: 'node-fusion-engine',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 512,
        timeoutUs: 1200,
        channelSymbol: 'FUSION_FRAME_CHID',
      },
      {
        id: 'edge-fusion-brake',
        fromNodeId: 'node-fusion-engine',
        toNodeId: 'node-brake-actuator',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 64,
        timeoutUs: 500,
        channelSymbol: 'BRAKE_CMD_CHID',
      },
      {
        id: 'edge-fusion-pps',
        fromNodeId: 'node-fusion-engine',
        toNodeId: 'node-pps-telemetry',
        mechanism: 'PPS_Delta',
        payloadBytes: 128,
        timeoutUs: 0,
        channelSymbol: 'PPS_AEB_DELTA',
      },
    ],
    buildConfig: {
      targetArch: 'x86_64',
      boardProfile: 'qemu-x86_64',
      qccFlags: ['-Vgcc_ntox86_64', '-Wall', '-O2', '-g'],
      enablePps: true,
      enableSlog2: true,
      bootScriptSnippet: `[virtual=x86_64,bios] .bootstrap = {
    startup-x86 -D8250
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v
}
[+script] .script = {
    slogger2 -s 16384 &
    pps -m /pps &
    waitfor /pps 4
    /proc/boot/brake_actuator_srv &
    /proc/boot/aeb_fusion_srv &
    /proc/boot/lidar_resmgr &
}`,
    },
  },
  {
    id: 'deadlock-inversion-trap',
    name: 'Fault Injection: SEND-Blocked Deadlock & Priority Inversion',
    domain: 'Robotics & Medical',
    summary:
      'Deliberately flawed robotics arm controller exhibiting a circular synchronous MsgSend() deadlock, SCHED_FIFO priority inversion (prio 30 -> prio 10), and RMA CPU over-utilization.',
    nodes: [
      {
        id: 'node-motion-safety',
        name: 'motion_safety_mon',
        role: 'server',
        priority: 30,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 3600,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['ChannelCreate', 'MsgSend', 'MsgReceive', 'MsgReply'],
        description:
          'High-priority robotic joint safety supervisor calling MsgSend() synchronously to a low-priority logger.',
      },
      {
        id: 'node-log-resmgr',
        name: 'diag_log_resmgr',
        role: 'resmgr',
        priority: 10,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 2200,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['resmgr_attach', 'iofunc_func_init', 'MsgSend'],
        ppsPath: '/dev/robot_diag',
        description:
          'Low-priority logging resource manager calling MsgSend() back into motion_safety_mon while holding its reply.',
      },
      {
        id: 'node-servo-loop',
        name: 'servo_torque_ctl',
        role: 'client',
        priority: 26,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 1400,
        periodUs: 10000,
        coreAffinity: 1,
        apiPrimitives: ['ConnectAttach', 'MsgSend', 'ClockCycles'],
        description:
          '100 Hz torque control client stalled behind the deadlocked safety supervisor.',
      },
    ],
    edges: [
      {
        id: 'edge-safety-to-log',
        fromNodeId: 'node-motion-safety',
        toNodeId: 'node-log-resmgr',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 256,
        timeoutUs: 2000,
        channelSymbol: 'DIAG_LOG_CHID',
      },
      {
        id: 'edge-log-to-safety',
        fromNodeId: 'node-log-resmgr',
        toNodeId: 'node-motion-safety',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 128,
        timeoutUs: 2000,
        channelSymbol: 'SAFETY_QUERY_CHID',
      },
      {
        id: 'edge-servo-to-safety',
        fromNodeId: 'node-servo-loop',
        toNodeId: 'node-motion-safety',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 64,
        timeoutUs: 1000,
        channelSymbol: 'SERVO_GATE_CHID',
      },
    ],
    buildConfig: {
      targetArch: 'x86_64',
      boardProfile: 'qemu-x86_64',
      qccFlags: ['-Vgcc_ntox86_64', '-Wall', '-O2'],
      enablePps: false,
      enableSlog2: true,
      bootScriptSnippet: `[virtual=x86_64,bios] .bootstrap = {
    startup-x86 -D8250
    procnto-smp-instr
}
[+script] .script = {
    slogger2 &
    /proc/boot/diag_log_resmgr &
    /proc/boot/motion_safety_mon &
    /proc/boot/servo_torque_ctl &
}`,
    },
  },
  {
    id: 'medical-infusion-resmgr',
    name: 'Medical Infusion Pump User-Space Resource Manager',
    domain: 'Robotics & Medical',
    summary:
      'IEC-62304 inspired QNX 8.0 microkernel architecture isolating /dev/infusion_valve in user space with a ClockCycles() dosage watchdog and non-blocking clinician telemetry.',
    nodes: [
      {
        id: 'node-valve-resmgr',
        name: 'infusion_valve_resmgr',
        role: 'resmgr',
        priority: 26,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 320,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['resmgr_attach', 'iofunc_func_init', 'ThreadCtl'],
        ppsPath: '/dev/infusion_valve',
        description:
          'User-space stepper valve resource manager enforcing hardware-isolated fault containment.',
      },
      {
        id: 'node-dosage-watchdog',
        name: 'dosage_watchdog_srv',
        role: 'server',
        priority: 31,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 240,
        periodUs: 5000,
        coreAffinity: 1,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply', 'ClockCycles'],
        description:
          'Sub-microsecond ClockCycles() jitter guard verifying flow rate bounds before valve actuation.',
      },
      {
        id: 'node-clinician-pps',
        name: 'clinician_hmi_pps',
        role: 'pps_broker',
        priority: 15,
        schedPolicy: 'SCHED_RR',
        wcetUs: 350,
        periodUs: 10000,
        coreAffinity: 2,
        apiPrimitives: ['open', 'write', 'Pulse_Async'],
        ppsPath: '/pps/medical/infusion',
        description:
          'Decoupled clinician UI bridge publishing alarm & flow status over QNX PPS.',
      },
    ],
    edges: [
      {
        id: 'edge-valve-watchdog',
        fromNodeId: 'node-valve-resmgr',
        toNodeId: 'node-dosage-watchdog',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 48,
        timeoutUs: 600,
        channelSymbol: 'WATCHDOG_CHECK_CHID',
      },
      {
        id: 'edge-watchdog-pps',
        fromNodeId: 'node-dosage-watchdog',
        toNodeId: 'node-clinician-pps',
        mechanism: 'PPS_Delta',
        payloadBytes: 96,
        timeoutUs: 0,
        channelSymbol: 'PPS_INFUSION_STATE',
      },
    ],
    buildConfig: {
      targetArch: 'aarch64le',
      boardProfile: 'qemu-aarch64le',
      qccFlags: ['-Vgcc_ntoaarch64le', '-Wall', '-O2', '-g'],
      enablePps: true,
      enableSlog2: true,
      bootScriptSnippet: `[virtual=aarch64le,raw] .bootstrap = {
    startup-qemu-virt
    procnto-smp-instr -v
}
[+script] .script = {
    slogger2 &
    pps -m /pps &
    /proc/boot/dosage_watchdog_srv &
    /proc/boot/infusion_valve_resmgr &
}`,
    },
  },
  {
    id: 'hailo8-pcie-pipeline',
    name: 'RPi 5 + Hailo-8 PCIe Inference Pipeline (aarch64le)',
    domain: 'Low-Level Driver',
    summary:
      'Raspberry Pi 5 (BCM2712) user-space PCIe DMA driver using ThreadCtl(_NTO_TCTL_IO) feeding a Hailo-8 inference worker and publishing detections to /pps/perception/objects.',
    nodes: [
      {
        id: 'node-pcie-dma',
        name: 'hailo8_pcie_resmgr',
        role: 'resmgr',
        priority: 26,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 460,
        periodUs: 5000,
        coreAffinity: 0,
        apiPrimitives: ['ThreadCtl', 'resmgr_attach', 'mmap_device_memory', 'ClockCycles'],
        ppsPath: '/dev/hailo0',
        description:
          'User-space BCM2712 PCIe Gen3 DMA resource manager acquiring I/O privileges via ThreadCtl(_NTO_TCTL_IO).',
      },
      {
        id: 'node-infer-worker',
        name: 'hailort_infer_srv',
        role: 'server',
        priority: 29,
        schedPolicy: 'SCHED_FIFO',
        wcetUs: 1350,
        periodUs: 10000,
        coreAffinity: 1,
        apiPrimitives: ['ChannelCreate', 'MsgReceive', 'MsgReply', 'ConnectAttach'],
        description:
          'Tensor post-processing server coordinating frame batches and bounded inference handoff.',
      },
      {
        id: 'node-perception-pps',
        name: 'perception_pps_pub',
        role: 'pps_broker',
        priority: 18,
        schedPolicy: 'SCHED_RR',
        wcetUs: 220,
        periodUs: 10000,
        coreAffinity: 2,
        apiPrimitives: ['open', 'write', 'MsgDeliverEvent'],
        ppsPath: '/pps/perception/objects',
        description:
          'QNX PPS object-list publisher notifying downstream planners on object delta updates.',
      },
    ],
    edges: [
      {
        id: 'edge-dma-infer',
        fromNodeId: 'node-pcie-dma',
        toNodeId: 'node-infer-worker',
        mechanism: 'MsgSend_Sync',
        payloadBytes: 1024,
        timeoutUs: 2500,
        channelSymbol: 'HAILO_DMA_CHID',
      },
      {
        id: 'edge-infer-pps',
        fromNodeId: 'node-infer-worker',
        toNodeId: 'node-perception-pps',
        mechanism: 'PPS_Delta',
        payloadBytes: 256,
        timeoutUs: 0,
        channelSymbol: 'PPS_PERCEPTION_OBJ',
      },
    ],
    buildConfig: {
      targetArch: 'aarch64le',
      boardProfile: 'rpi5-bcm2712',
      qccFlags: ['-Vgcc_ntoaarch64le', '-Wall', '-O2', '-g'],
      enablePps: true,
      enableSlog2: true,
      bootScriptSnippet: `[image=0x80000]
[virtual=aarch64le,raw] .bootstrap = {
    startup-bcm2712-rpi5 -v -D miniuart
    PATH=/proc/boot:/bin:/usr/bin LD_LIBRARY_PATH=/proc/boot:/lib:/usr/lib procnto-smp-instr -v
}
[+script] .script = {
    slogger2 -s 32768 &
    pps -m /pps &
    waitfor /pps 4
    /proc/boot/hailort_infer_srv &
    /proc/boot/hailo8_pcie_resmgr &
}`,
    },
  },
];
