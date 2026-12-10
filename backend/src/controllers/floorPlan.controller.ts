import type { Request, Response } from "express";
import { analyzeFloorPlanImage } from "../services/gemini.service.js";
import { evaluateLdaCompliance } from "../services/ldaRuleEngine.service.js";
import { writeComplianceReport } from "../services/reportGenerator.service.js";
import type { FloorPlanAnalysis } from "../types/floorPlan.js";

const SUPPORTED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type SupportedMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

function isSupportedMimeType(mimeType: string): mimeType is SupportedMimeType {
  return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mimeType);
}

export async function analyzeFloorPlan(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    res.status(400).json({ error: "No image provided. Upload a file using the 'image' field." });
    return;
  }

  if (!isSupportedMimeType(req.file.mimetype)) {
    res.status(400).json({ error: `Unsupported image type '${req.file.mimetype}'. Use JPEG, PNG, or WebP.` });
    return;
  }

  let analysis: FloorPlanAnalysis;
  try {
    const result = await analyzeFloorPlanImage(req.file.buffer, req.file.mimetype);
    analysis = (result && typeof result === "object" ? result : {}) as FloorPlanAnalysis;
  } catch (err) {
    console.error("Floor plan analysis failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error during analysis.";
    res.status(502).json({ error: "Floor plan analysis failed.", details: message });
    return;
  }

  const compliance = evaluateLdaCompliance(analysis);

  try {
    writeComplianceReport(analysis, compliance);
  } catch (err) {
    console.error("Compliance report generation failed:", err);
    res.status(500).json({ error: "Compliance report generation failed." });
    return;
  }

  res.json({ analysis, compliance });
}
