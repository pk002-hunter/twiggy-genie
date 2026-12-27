import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { requireWebAuth } from "@/server/web-auth";
import { LIMITS, webClientKey, webRateLimit } from "@/server/security";
import { toRomanHinglish } from "@/lib/hinglish";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const DEFAULT_TRANSCRIBE_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

function extractTextFromInteraction(res: unknown): string {
  const obj = res as {
    outputs?: Array<{ type?: string; text?: string }>;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  const outputText = (obj.outputs ?? [])
    .filter((o) => o?.type === "text" && typeof o.text === "string")
    .map((o) => o.text!.trim())
    .filter(Boolean)
    .join(" ");
  if (outputText) return outputText;

  const stepText = (obj.steps ?? [])
    .flatMap((s) => s.content ?? [])
    .filter((c) => c?.type === "text" && typeof c.text === "string")
    .map((c) => c.text!.trim())
    .filter(Boolean)
    .join(" ");
  return stepText;
}

export async function POST(req: Request) {
  const limited = webRateLimit("voice-transcribe", webClientKey(req), LIMITS.chat);
  if (limited) return limited;

  const auth = await requireWebAuth(req);
  if ("error" in auth) return auth.error;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "VOICE_AI_UNAVAILABLE", message: "Gemini API key is not configured for AI audio transcription." },
      { status: 503 }
    );
  }

  let base64Audio = "";
  let mimeType = "audio/webm";
  let mode: "hinglish" | "en" = "hinglish";

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const file = form?.get("audio");
    const rawMode = form?.get("mode");
    if (rawMode === "en") mode = "en";
    if (!(file instanceof Blob)) {
      return NextResponse.json({ error: "BAD_REQUEST", message: "Missing audio file." }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "BAD_REQUEST", message: "Audio recording must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }
    const buf = Buffer.from(await file.arrayBuffer());
    base64Audio = buf.toString("base64");
    if (file.type) mimeType = file.type.split(";")[0].trim();
  } else {
    const body = (await req.json().catch(() => null)) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      mode?: unknown;
    } | null;
    if (!body || typeof body.audioBase64 !== "string" || !body.audioBase64.trim()) {
      return NextResponse.json({ error: "BAD_REQUEST", message: "Missing audioBase64 payload." }, { status: 400 });
    }
    if (Buffer.byteLength(body.audioBase64, "base64") > MAX_AUDIO_BYTES) {
      return NextResponse.json({ error: "BAD_REQUEST", message: "Audio exceeds 5 MB limit." }, { status: 400 });
    }
    base64Audio = body.audioBase64.trim();
    if (typeof body.mimeType === "string" && /^audio\/[a-z0-9.+-]+$/i.test(body.mimeType.split(";")[0].trim())) {
      mimeType = body.mimeType.split(";")[0].trim();
    }
    if (body.mode === "en") mode = "en";
  }

  const prompt =
    mode === "en"
      ? "Transcribe this short food-ordering voice clip verbatim into clear English text. Keep Indian dish names, quantities, prices, and dietary terms accurate. Return ONLY the transcript text with no quotes or preamble."
      : "Transcribe this short food-ordering voice clip verbatim into Romanized Hinglish / Indian English using ONLY Latin letters (A-Z), numbers, and basic punctuation. NEVER output Devanagari or non-Latin scripts. Keep Indian dish names (paneer, biryani, dosa, masala, jain, teekha, chatpata), prices, and dietary constraints accurate. Return ONLY the transcript text with no quotes or preamble.";

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: DEFAULT_TRANSCRIBE_MODEL,
      input: [
        { type: "text", text: prompt },
        { type: "audio", data: base64Audio, mime_type: mimeType },
      ] as never,
    });
    const raw = extractTextFromInteraction(interaction);
    const transcript = toRomanHinglish(raw).replace(/^["']|["']$/g, "").trim();
    return NextResponse.json({ transcript, model: DEFAULT_TRANSCRIBE_MODEL });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Audio transcription failed.";
    const status = /429|rate limit/i.test(msg) ? 429 : 502;
    return NextResponse.json(
      {
        error: status === 429 ? "RATE_LIMITED" : "TRANSCRIPTION_FAILED",
        message: status === 429 ? "Gemini rate limit reached. Please try again in a few seconds." : "Could not transcribe audio clip.",
      },
      { status }
    );
  }
}
