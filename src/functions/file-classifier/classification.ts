import { GenerativeModel } from '@google-cloud/vertexai';
import {
  CategoryFolder,
  extractJsonObject,
  formatCategoryPath,
  logger,
  normalizeFolderDescription,
  PermanentError,
  replyText,
} from 'autonyan-shared';
import { geminiModel } from './gemini';
import { PageInfo, preparePromptInput } from './partial-input';

export interface ClassificationResult {
  // Top-level category the destination sits under.
  categoryName: string | null;
  // Folder names from the top-level category down to the destination.
  categoryPath: string[] | null;
  categoryFolderId: string | null;
  confidence: number;
  reasoning: string;
  summary: string;
}

interface GeminiResponse {
  category: string;
  confidence: number;
  reasoning: string;
  summary: string;
}

const UNCATEGORIZED = 'UNCATEGORIZED';

// A malformed reply is asked again once in the same invocation; a retry of the
// whole event would repeat every billable call before this one.
const MAX_REPLY_ATTEMPTS = 2;

class MalformedReplyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedReplyError';
  }
}

/**
 * Classify document text using Gemini AI
 * @param projectId GCP Project ID
 * @param text Extracted text from document
 * @param categories Category folders, subfolders included
 * @param pageInfo Page coverage of the text, when the writer recorded it
 * @returns Classification result with category, confidence, and reasoning
 */
export async function classifyWithGemini(
  projectId: string,
  text: string,
  categories: CategoryFolder[],
  pageInfo?: PageInfo
): Promise<ClassificationResult> {
  const model = geminiModel(projectId);

  // The description sits on its own line so the path stays the only thing on
  // the numbered line: the model answers with the path, and matching is by
  // path. A top-level category's path is its name.
  const categoriesList = categories
    .map((c, i) => {
      const label = formatCategoryPath(c.path);
      const description = normalizeFolderDescription(c.description);
      return description
        ? `${i + 1}. ${label}\n   説明: ${description}`
        : `${i + 1}. ${label}`;
    })
    .join('\n');

  // Said only when a subfolder exists, so the prompt for a flat category root
  // carries no instruction about paths it cannot contain.
  const subfolderInstructions = categories.some((c) => c.path.length > 1)
    ? `- 「/」で区切られたカテゴリーは、左側のカテゴリーの中にあるサブフォルダです。サブフォルダに当てはまる文書はそのサブフォルダを選び、どのサブフォルダにも当てはまらない文書は親のカテゴリー自体を選んでください
- サブフォルダを選ぶ場合、category には一覧に書かれているとおりに「/」を含むパス全体を記入してください
`
    : '';

  const { text: truncatedText, partialInputNote } = preparePromptInput(
    text,
    pageInfo
  );

  const prompt = `
あなたは文書分類の専門家です。以下のテキスト内容を分析し、最も適切なカテゴリーを選択してください。

【利用可能なカテゴリー】
${categoriesList}

${partialInputNote}【文書テキスト】
${truncatedText}

【指示】
- 上記のカテゴリーから最も適切なものを1つ選んでください
- カテゴリーに「説明」がある場合は、そのカテゴリーに入る文書の手がかりとして参考にしてください
- category にはカテゴリー名のみを記入してください（説明は含めないでください）
${subfolderInstructions}- どのカテゴリーにも当てはまらない場合は "${UNCATEGORIZED}" と答えてください
- 回答は以下のJSON形式で出力してください：

{
  "category": "選択したカテゴリー名",
  "confidence": 0.95,
  "reasoning": "選択理由の簡潔な説明",
  "summary": "文書内容の簡潔な要約（100文字程度）"
}

注意: confidence は 0.0 から 1.0 の範囲の数値で、分類の確信度を表してください。
`;

  const parsed = await askForClassification(model, prompt);

  const categoryFolder = categories.find(
    (c) => formatCategoryPath(c.path) === parsed.category
  );

  if (!categoryFolder && parsed.category !== UNCATEGORIZED) {
    // The path returned by Gemini doesn't match any folder
    return {
      categoryName: null,
      categoryPath: null,
      categoryFolderId: null,
      confidence: 0,
      reasoning: `Category "${parsed.category}" not found in available folders`,
      summary: parsed.summary,
    };
  }

  return {
    categoryName: categoryFolder?.path[0] ?? null,
    categoryPath: categoryFolder?.path ?? null,
    categoryFolderId: categoryFolder?.id || null,
    confidence: parsed.confidence,
    reasoning: parsed.reasoning,
    summary: parsed.summary,
  };
}

/**
 * Ask the model, and ask once more when the reply is malformed. A reply that
 * is still malformed is permanent: the same prompt keeps producing it. A
 * failed call (quota, network) is not caught here and stays retryable.
 */
async function askForClassification(
  model: GenerativeModel,
  prompt: string
): Promise<GeminiResponse> {
  for (let attempt = 1; ; attempt++) {
    const result = await model.generateContent(prompt);
    try {
      return parseGeminiResponse(replyText(result.response));
    } catch (error) {
      if (!(error instanceof MalformedReplyError)) {
        throw error;
      }
      if (attempt >= MAX_REPLY_ATTEMPTS) {
        throw new PermanentError(error.message);
      }
      logger.warn('Malformed classification reply from Gemini, asking again', {
        context: 'classifyWithGemini',
        attempt,
        error: error.message,
      });
    }
  }
}

/**
 * Parse JSON response from Gemini, extracting JSON block if wrapped in markdown
 * @param responseText Raw response text from Gemini
 * @returns Parsed classification data
 */
function parseGeminiResponse(responseText: string | undefined): GeminiResponse {
  if (!responseText) {
    throw new MalformedReplyError('No response from Gemini API');
  }
  let parsed: GeminiResponse | undefined;
  try {
    parsed = extractJsonObject(responseText) as GeminiResponse | undefined;
  } catch (error) {
    // A truncated object, or one with a trailing comma, still contains braces.
    throw new MalformedReplyError(
      `Invalid JSON in Gemini response: ${(error as Error).message}`
    );
  }
  if (!parsed) {
    throw new MalformedReplyError('No JSON object found in Gemini response');
  }

  // Validate response structure
  if (
    typeof parsed.category !== 'string' ||
    typeof parsed.confidence !== 'number' ||
    typeof parsed.reasoning !== 'string' ||
    typeof parsed.summary !== 'string'
  ) {
    throw new MalformedReplyError('Invalid response structure from Gemini');
  }

  // Ensure confidence is in valid range
  parsed.confidence = Math.max(0, Math.min(1, parsed.confidence));

  return parsed;
}
