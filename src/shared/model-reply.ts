// Helpers for reading a generative model's reply. They take the reply
// structurally and import no model SDK, because the shared code is copied
// into every function, including ones that do not depend on the SDK.

interface ModelReply {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

/**
 * Text of the first part of the first candidate
 * @param response The model's response
 * @returns The text, or undefined when the reply carries none
 */
export function replyText(response: ModelReply): string | undefined {
  return response.candidates?.[0]?.content?.parts?.[0]?.text;
}

/**
 * Parse the JSON object a model reply contains
 *
 * The object may be the whole reply, sit in a fenced `json` block, or have
 * text around it. Checking the object's shape, and choosing the error class
 * for a missing or malformed object, is the caller's.
 * @param text The reply text
 * @returns The parsed object, or undefined when the reply contains none
 * @throws SyntaxError from JSON.parse when the object is not valid JSON
 */
export function extractJsonObject(text: string): unknown {
  const fenced = text.match(/```json\s*([\s\S]*?)\s*```/);
  const jsonText = fenced ? fenced[1] : text;

  const objectMatch = jsonText.match(/\{[\s\S]*\}/);
  if (!objectMatch) {
    return undefined;
  }

  return JSON.parse(objectMatch[0]);
}
