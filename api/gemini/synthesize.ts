import { GoogleGenAI } from '@google/genai';

interface VercelRequest {
  method?: string;
  body?: Record<string, unknown>;
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  json: (payload: unknown) => void;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim() === '') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const topologySchema = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    domain: {
      type: 'string',
      enum: ['Automotive SDV', 'Robotics & Medical', 'Low-Level Driver'],
    },
    summary: { type: 'string' },
    targetArch: { type: 'string', enum: ['x86_64', 'aarch64le'] },
    boardProfile: {
      type: 'string',
      enum: ['qemu-x86_64', 'qemu-aarch64le', 'rpi5-bcm2712'],
    },
    enablePps: { type: 'boolean' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          role: {
            type: 'string',
            enum: ['client', 'server', 'resmgr', 'pps_broker'],
          },
          priority: { type: 'integer' },
          schedPolicy: { type: 'string', enum: ['SCHED_FIFO', 'SCHED_RR'] },
          wcetUs: { type: 'integer' },
          periodUs: { type: 'integer' },
          coreAffinity: { type: 'integer' },
          apiPrimitives: { type: 'array', items: { type: 'string' } },
          ppsPath: { type: 'string' },
          description: { type: 'string' },
        },
        required: [
          'id',
          'name',
          'role',
          'priority',
          'schedPolicy',
          'wcetUs',
          'periodUs',
          'coreAffinity',
          'apiPrimitives',
          'description',
        ],
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          fromNodeId: { type: 'string' },
          toNodeId: { type: 'string' },
          mechanism: {
            type: 'string',
            enum: ['MsgSend_Sync', 'Pulse_Async', 'PPS_Delta'],
          },
          payloadBytes: { type: 'integer' },
          timeoutUs: { type: 'integer' },
          channelSymbol: { type: 'string' },
        },
        required: [
          'id',
          'fromNodeId',
          'toNodeId',
          'mechanism',
          'payloadBytes',
          'timeoutUs',
          'channelSymbol',
        ],
      },
    },
  },
  required: [
    'name',
    'domain',
    'summary',
    'targetArch',
    'boardProfile',
    'enablePps',
    'nodes',
    'edges',
  ],
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  if (!prompt) {
    res.status(400).json({ error: 'Prompt is required.' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Design a realistic QNX SDP 8.0 Neutrino RTOS microkernel IPC & scheduling topology for: "${prompt}".
Return 3 to 5 QNX processes with priorities between 10 and 45 (SCHED_FIFO or SCHED_RR), realistic wcetUs (100-1200) and periodUs (2000-20000), valid QNX Neutrino API primitives (ChannelCreate, ConnectAttach, MsgSend, MsgReceive, MsgReply, resmgr_attach, iofunc_func_init, ThreadCtl, ClockCycles), and directed IPC channels where clients send to higher-priority servers so there are no SEND-blocked cycles unless requested.`,
      system_instruction:
        'You are a Principal QNX Neutrino RTOS 8.0 Systems Architect. Output strictly valid JSON matching the requested schema.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: topologySchema,
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Empty response from Gemini API.' });
      return;
    }
    const parsed = JSON.parse(raw);
    res.status(200).json({ topology: parsed, source: 'gemini' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini synthesis request failed.';
    res.status(502).json({ error: message });
  }
}
