import { ApiError, createPartFromBase64, createUserContent, GoogleGenAI, PartMediaResolutionLevel, ThinkingLevel } from "@google/genai";
import type { ContentListUnion, GenerateContentConfig } from "@google/genai";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { FLOOR_PLAN_ANALYSIS_PROMPT } from "../prompts/floorPlanAnalysis.prompt.js";

// Gemini results are cached on disk by image hash: re-uploading the same plan
// is instant and costs no quota. Delete .cache/ to force a fresh analysis.
// ponytail: cache never expires, so prompt changes need a manual .cache/ wipe.
const CACHE_DIR = new URL("../../.cache/", import.meta.url);

// Tried in order; the next one is used when a model is overloaded (503/429)
// or retired (404). gemini-flash-latest is Google's always-current alias, so
// the chain never ends on a dead model.
// Lite first: 6s vs 100s+ for full Flash on a real plan, same results on clear plans.
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"];
const SKIPPABLE = new Set([404, 429, 500, 503]);

type SupportedMediaType = "image/jpeg" | "image/png" | "image/webp";

// Constructed lazily: ESM import bodies run before the importing module's own
// top-level code, so building this eagerly would run before server.ts's
// dotenv.config() has loaded GEMINI_API_KEY into the environment.
let client: GoogleGenAI | undefined;
function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set.");
    }
    // One quick retry per model on overload (spikes often clear within seconds).
    // Not on 429: a used-up quota stays used up, and retrying burns more of it.
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { retryOptions: { attempts: 2, initialDelay: 2, maxDelay: 2, httpStatusCodes: [500, 503] } },
    });
  }
  return client;
}

export async function analyzeFloorPlanImage(
  imageBuffer: Buffer,
  mediaType: SupportedMediaType,
): Promise<unknown> {
  const cacheFile = new URL(`${createHash("sha256").update(imageBuffer).digest("hex")}.json`, CACHE_DIR);
  try {
    const cached = JSON.parse(readFileSync(cacheFile, "utf8"));
    console.log("Served analysis from cache");
    return cached;
  } catch {
    // Not cached yet.
  }

  const result = await generateJson(
    createUserContent([
      // High resolution so small printed dimensions stay legible.
      createPartFromBase64(imageBuffer.toString("base64"), mediaType, PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH),
      "Analyze this floor plan image and return the structured JSON described in your instructions.",
    ]),
    { systemInstruction: FLOOR_PLAN_ANALYSIS_PROMPT },
  );
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(result));
  return result;
}

/** Calls Gemini for a JSON response, falling back through MODELS. */
export async function generateJson(contents: ContentListUnion, config: GenerateContentConfig): Promise<unknown> {
  for (const [i, model] of MODELS.entries()) {
    try {
      return await generate(model, contents, config);
    } catch (err) {
      const skippable = err instanceof ApiError && SKIPPABLE.has(err.status);
      if (!skippable || i === MODELS.length - 1) throw toFriendlyError(err);
      console.warn(`${model} unavailable (${err.status}), trying ${MODELS[i + 1]}`);
    }
  }
  throw new Error("No Gemini models configured.");
}

// Thinking is most of the latency. LOW is much faster; raise to HIGH via
// GEMINI_THINKING_LEVEL if too many rules come back UNKNOWN. Read per call,
// since this module loads before dotenv runs (see getClient).
function thinkingLevel(): ThinkingLevel {
  return (process.env.GEMINI_THINKING_LEVEL as ThinkingLevel | undefined) ?? ThinkingLevel.LOW;
}

async function generate(model: string, contents: ContentListUnion, config: GenerateContentConfig): Promise<unknown> {
  const started = Date.now();
  const response = await getClient().models.generateContent({
    model,
    contents,
    config: {
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: thinkingLevel() },
      ...config,
    },
  });
  console.log(`${model} responded in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (!response.text) {
    throw new Error("Gemini did not return a text response.");
  }

  return parseGeminiJson(response.text);
}

function toFriendlyError(err: unknown): unknown {
  if (!(err instanceof ApiError)) return err;
  if (err.status === 401 || err.status === 403) {
    return new Error("Gemini API authentication failed - check GEMINI_API_KEY.");
  }
  if (err.status === 429) {
    return new Error("Gemini API rate limit exceeded - try again shortly.");
  }
  if (err.status === 503) {
    return new Error("Gemini is overloaded right now - try again in a minute.");
  }
  return new Error(`Gemini API error (${err.status}): ${err.message}`);
}

function parseGeminiJson(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error("Gemini returned a response that was not valid JSON.");
  }
}
