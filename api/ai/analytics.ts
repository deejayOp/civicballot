import { GoogleGenAI, Type } from '@google/genai';

interface ServerlessReq {
  method?: string;
  body?: {
    electionSummary?: unknown;
    language?: string;
  };
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in environment variables.' });
      return;
    }

    const electionSummary = req.body?.electionSummary;
    const language = typeof req.body?.language === 'string' ? req.body.language : 'en';
    if (!electionSummary || typeof electionSummary !== 'object') {
      res.status(400).json({ error: 'Election summary payload is required.' });
      return;
    }

    const langLabel =
      language === 'ceb'
        ? 'Cebuano (Bisaya)'
        : language === 'fil'
          ? 'Filipino (Tagalog)'
          : 'English';

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze this election telemetry and produce an objective, data-grounded report in ${langLabel}. Election data: ${JSON.stringify(electionSummary)}`,
      config: {
        systemInstruction:
          'You are an impartial civic election analyst. Provide accurate, concise, factual analysis strictly grounded in the provided election figures. Never invent vote counts.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            turnoutAssessment: { type: Type.STRING },
            competitivenessInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
            anomalyCheck: { type: Type.STRING },
            recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'executiveSummary',
            'turnoutAssessment',
            'competitivenessInsights',
            'anomalyCheck',
            'recommendations',
          ],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText);
    res.status(200).json({ analysis: parsed, generatedAt: new Date().toISOString() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI analytics.';
    res.status(500).json({ error: message });
  }
}
