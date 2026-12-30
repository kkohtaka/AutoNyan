import { GenerativeModel, VertexAI } from '@google-cloud/vertexai';

const GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * The Gemini model every prompt of this function goes to
 * @param projectId Google Cloud project that is billed for the calls
 * @returns The model, in VERTEX_AI_LOCATION (us-central1 when unset)
 */
export function geminiModel(projectId: string): GenerativeModel {
  const vertexAI = new VertexAI({
    project: projectId,
    location: process.env.VERTEX_AI_LOCATION || 'us-central1',
  });

  return vertexAI.getGenerativeModel({
    model: GEMINI_MODEL,
  });
}
