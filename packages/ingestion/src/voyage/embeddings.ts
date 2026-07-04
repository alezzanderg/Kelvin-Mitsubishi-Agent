import {
  DEFAULT_EMBEDDING_CONFIG,
  type EmbeddingConfig,
  type VoyageInputType,
} from "../pipeline/generate-embeddings.js";

const VOYAGE_EMBEDDINGS_URL = "https://api.voyageai.com/v1/embeddings";
const MAX_BATCH_SIZE = 128;
const MAX_RETRIES = 6;

interface VoyageEmbeddingItem {
  embedding: number[];
  index: number;
}

interface VoyageEmbeddingsResponse {
  data: VoyageEmbeddingItem[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function mergeConfig(config?: Partial<EmbeddingConfig>): EmbeddingConfig {
  return { ...DEFAULT_EMBEDDING_CONFIG, ...config };
}

async function postEmbeddings(
  texts: string[],
  apiKey: string,
  config: EmbeddingConfig,
): Promise<number[][]> {
  const response = await fetch(VOYAGE_EMBEDDINGS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input: texts,
      model: config.model,
      input_type: config.inputType,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const error = new Error(
      `Voyage embeddings failed (${String(response.status)}): ${body}`,
    ) as Error & { status: number };
    error.status = response.status;
    throw error;
  }

  const payload = (await response.json()) as VoyageEmbeddingsResponse;
  const sorted = [...payload.data].sort((a, b) => a.index - b.index);

  return sorted.map((item) => item.embedding);
}

async function postEmbeddingsWithRetry(
  texts: string[],
  apiKey: string,
  config: EmbeddingConfig,
): Promise<number[][]> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await postEmbeddings(texts, apiKey, config);
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      if (status !== 429 || attempt >= MAX_RETRIES) {
        throw error;
      }

      const delayMs = Math.min(30_000, 2 ** attempt * 1_000 + Math.random() * 500);
      await sleep(delayMs);
    }
  }

  throw new Error("Voyage embeddings failed after retries");
}

export async function embedTexts(
  texts: string[],
  apiKey: string,
  inputType: VoyageInputType = "document",
  config?: Partial<EmbeddingConfig>,
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const resolved = mergeConfig({ ...config, inputType });
  const embeddings: number[][] = [];

  for (let start = 0; start < texts.length; start += MAX_BATCH_SIZE) {
    const batch = texts.slice(start, start + MAX_BATCH_SIZE);
    const batchEmbeddings = await postEmbeddingsWithRetry(batch, apiKey, resolved);
    embeddings.push(...batchEmbeddings);
  }

  return embeddings;
}

export async function embedQuery(
  query: string,
  apiKey: string,
  config?: Partial<EmbeddingConfig>,
): Promise<number[]> {
  const embeddings = await embedTexts([query], apiKey, "query", config);
  const embedding = embeddings[0];
  if (embedding === undefined) {
    throw new Error("Voyage returned no embedding for query");
  }
  return embedding;
}
