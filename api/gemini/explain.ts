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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const preset = req.body?.preset as
    | { name?: string; buildConfig?: { targetArch?: string }; nodes?: unknown; edges?: unknown }
    | undefined;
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
    res.status(200).json({ analysis, source: 'gemini' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini diagnostic request failed.';
    res.status(502).json({ error: message });
  }
}
