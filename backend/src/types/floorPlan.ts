// Loose, defensive types for the Gemini floor-plan analysis JSON (see
// src/prompts/floorPlanAnalysis.prompt.ts for the authoritative shape).
// Gemini is an LLM, not a schema-validated API - every field is optional and
// callers must guard against missing/malformed values.

export interface AnalysisMeasurement {
  value?: number | string | null;
  unit?: string | null;
  source?: "explicit" | "calculated" | "estimated" | "unknown" | string | null;
}

export interface AnalysisRoomDimensions {
  width?: number | string | null;
  length?: number | string | null;
  unit?: string | null;
  source?: string | null;
}

export interface AnalysisRoom {
  id?: string;
  label_as_printed?: string | null;
  name?: string | null;
  room_type?: string | null;
  certainty?: string;
  evidence?: string | null;
  area?: AnalysisMeasurement | null;
  dimensions?: AnalysisRoomDimensions | null;
}

export interface AnalysisWindow {
  id?: string;
  location?: string | null;
  serves_room?: string | null;
  dimensions?: AnalysisMeasurement | null;
  window_type?: string | null;
  certainty?: string;
}

export interface AnalysisStair {
  id?: string;
  location?: string | null;
  direction?: string | null;
  step_count?: number | string | null;
  width?: AnalysisMeasurement | null;
  has_landing?: boolean | string | null;
  connects_floors?: string | null;
  configuration?: string | null;
  certainty?: string;
}

export interface AnalysisStructuralElement {
  id?: string;
  type?: string | null;
  location?: string | null;
  certainty?: string;
}

export interface AnalysisService {
  id?: string;
  type?: string | null;
  room?: string | null;
  certainty?: string;
}

export interface AnalysisBuilding {
  type?: string | null;
  number_of_floors?: number | string | null;
  scale?: string | null;
  north_direction?: string | null;
  plot_dimensions?: string | null;
  building_dimensions?: string | null;
}

export interface FloorPlanAnalysis {
  analysis_metadata?: {
    image_quality?: string;
    overall_confidence?: string;
    notes?: string[];
  };
  building?: AnalysisBuilding;
  rooms?: AnalysisRoom[];
  windows?: AnalysisWindow[];
  stairs?: AnalysisStair[];
  structural_elements?: AnalysisStructuralElement[];
  services?: AnalysisService[];
  outdoor_spaces?: Array<{ type?: string | null; location?: string | null }>;
  limitations?: string[];
  [key: string]: unknown;
}
