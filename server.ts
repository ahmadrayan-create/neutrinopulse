import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    const ai = getGeminiClient();
    res.json({ ok: true, geminiConfigured: Boolean(ai) });
  });

  app.post('/api/gemini/synthesize', async (req, res) => {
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
Return 3 to 5 QNX processes with priorities between 10 and 45 (SCHED_FIFO or SCHED_RR), realistic wcetUs (100-1200) and periodUs (2000-20000), valid QNX Neutrino API primitives (ChannelCreate, ConnectAttach, MsgSend, MsgReceive, MsgReply, resmgr_attach, iofunc_func_init, ThreadCtl, ClockCycles), and directed IPC channels where higher-priority or lower-priority clients send to higher-priority servers so there are no SEND-blocked cycles unless requested.`,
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
      res.json({ topology: parsed, source: 'gemini' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini synthesis request failed.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/gemini/explain', async (req, res) => {
    const preset = req.body?.preset;
    const report = req.body?.report;
    if (!preset || !report) {
      res.status(400).json({ error: 'Preset and verification report are required.' });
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
        input: `Analyze this QNX SDP 8.0 topology and its deterministic verification report. Provide concise, actionable systems-engineering remediation guidance referencing exact QNX Neutrino APIs (MsgSend, MsgReceive, MsgReply, ChannelCreate, resmgr_attach, SCHED_FIFO, ClockCycles).

System: ${JSON.stringify({ name: preset.name, arch: preset.buildConfig?.targetArch, nodes: preset.nodes, edges: preset.edges })}
Deterministic Report: ${JSON.stringify(report)}`,
        system_instruction:
          'You are a Principal QNX Neutrino RTOS 8.0 Systems Architect. Keep explanations crisp, technical, and strictly faithful to the deterministic verification output.',
        store: false,
      });

      const analysis = interaction.output_text?.trim();
      if (!analysis) {
        res.status(502).json({ error: 'Empty response from Gemini API.' });
        return;
      }
      res.json({ analysis, source: 'gemini' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gemini diagnostic request failed.';
      res.status(502).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeutrinoPulse Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
