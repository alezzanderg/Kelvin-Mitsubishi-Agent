const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
export const VISION_MODEL = "claude-sonnet-4-6";

export interface VisionImageInput {
  base64: string;
  mediaType?: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
}

interface AnthropicTextBlock {
  type: "text";
  text: string;
}

interface AnthropicImageBlock {
  type: "image";
  source: {
    type: "base64";
    media_type: string;
    data: string;
  };
}

interface AnthropicMessage {
  role: "user";
  content: Array<AnthropicTextBlock | AnthropicImageBlock>;
}

interface AnthropicResponse {
  content: Array<{ type: string; text?: string }>;
}

export async function callAnthropicVision(
  apiKey: string,
  prompt: string,
  image: VisionImageInput,
  model: string = VISION_MODEL,
  maxTokens: number = 8192,
): Promise<string> {
  const message: AnthropicMessage = {
    role: "user",
    content: [
      {
        type: "image",
        source: {
          type: "base64",
          media_type: image.mediaType ?? "image/png",
          data: image.base64,
        },
      },
      { type: "text", text: prompt },
    ],
  };

  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [message],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Anthropic API failed (${String(response.status)}): ${body}`);
  }

  const payload = (await response.json()) as AnthropicResponse;
  const text = payload.content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n")
    .trim();

  if (!text) {
    throw new Error("Anthropic API returned no text content");
  }

  return text;
}
