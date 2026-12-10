import type { Request, Response } from "express";
import { generateJson } from "../services/gemini.service.js";

// The app computes the schedule/budget numbers and levels itself (and shows them
// offline if this endpoint fails); Gemini only adds the weather risk and the wording.
// ponytail: Eid dates hard-coded through 2028; extend the list each year.
const RISK_PROMPT = `You are a construction risk advisor for building projects in Pakistan.
Write a short risk report for the site owner using ONLY the facts given.

Rules:
- Return exactly 3 risks: Schedule, Budget, Weather.
- Keep the schedule and budget levels given in the facts. Use the numbers as given; never recalculate or invent numbers.
- Weather: judge the 14-day forecast against the work done at the current stage (e.g. rain vs excavation, concrete, plaster, paint; heat above 40°C vs concrete curing; strong wind vs work at height). Name the specific dates. If forecast is null, set Weather level "Unknown".
- Labour leave: if Eid falls between today and the deadline, warn in Schedule that workers go home for about 1-2 weeks around it, with the date. Approximate Pakistan dates: Eid ul Fitr 2027-03-10, 2028-02-27; Eid ul Adha 2026-05-27, 2027-05-17, 2028-05-05. Likewise if April-May (wheat harvest, rural labour leaves) falls in that window.
- Plain English, no jargon. "why" and "action" max 2 sentences each. "title" max 8 words.
- Actions must be concrete and doable this week.
- "summary": one sentence on the most important thing to do now.`;

const REPORT_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    risks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: { type: "string", enum: ["Schedule", "Budget", "Weather"] },
          level: { type: "string", enum: ["High", "Medium", "Low", "Unknown"] },
          title: { type: "string" },
          why: { type: "string" },
          action: { type: "string" },
        },
        required: ["category", "level", "title", "why", "action"],
      },
    },
  },
  required: ["summary", "risks"],
};

export async function assessRisk(req: Request, res: Response): Promise<void> {
  const facts = req.body as Record<string, unknown> | undefined;
  if (!facts || typeof facts.city !== "string" || typeof facts.stage !== "string") {
    res.status(400).json({ error: "Send the project facts as JSON, including city and stage." });
    return;
  }

  const forecast = await getForecast(facts.city).catch((err: unknown) => {
    console.warn("Weather lookup failed:", err);
    return null;
  });

  try {
    const report = await generateJson(`FACTS:\n${JSON.stringify({ ...facts, forecast })}`, {
      systemInstruction: RISK_PROMPT,
      responseJsonSchema: REPORT_SCHEMA,
    });
    res.json(report);
  } catch (err) {
    console.error("Risk report failed:", err);
    res.status(502).json({ error: "Risk report failed.", details: err instanceof Error ? err.message : "Unknown error." });
  }
}

// Open-Meteo: free, no API key. countryCode=PK so e.g. "Hyderabad" resolves to Pakistan.
async function getForecast(city: string): Promise<unknown> {
  const geo = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&countryCode=PK&name=${encodeURIComponent(city)}`,
  );
  const place = geo.results?.[0];
  if (!place) return null;
  const weather = await fetchJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      "&forecast_days=14&timezone=auto" +
      "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
  );
  return { location: `${place.name}, ${place.country}`, units: weather.daily_units, daily: weather.daily };
}

async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${new URL(url).host} returned ${response.status}`);
  return response.json();
}
