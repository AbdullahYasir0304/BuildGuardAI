import {
  HABITABLE_ROOM_TYPES,
  RESIDENTIAL_LDA_RULES,
  type RuleDefinition,
} from "../rules/lda/residential.rules.js";
import type {
  AnalysisRoom,
  AnalysisStair,
  AnalysisWindow,
  FloorPlanAnalysis,
} from "../types/floorPlan.js";

export type ComplianceStatus = "PASS" | "FAIL" | "UNKNOWN" | "NOT_APPLICABLE";

export interface ComplianceResult {
  rule_id: string;
  rule_name: string;
  status: ComplianceStatus;
  severity: "error" | "warning" | "info";
  actual: unknown;
  required: unknown;
  unit: string | null;
  affected_element: string | null;
  reason: string | null;
  source: { regulation: string; section: string };
}

export interface ComplianceSummary {
  total_rules: number;
  passed: number;
  failed: number;
  unknown: number;
  not_applicable: number;
  overall_status: "PASS" | "FAIL" | "INCOMPLETE";
}

export interface ComplianceReport {
  summary: ComplianceSummary;
  results: ComplianceResult[];
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function rule(id: string): RuleDefinition {
  const found = RESIDENTIAL_LDA_RULES.find((r) => r.id === id);
  if (!found) {
    throw new Error(`Unknown LDA rule id: ${id}`);
  }
  return found;
}

function severityFor(status: ComplianceStatus): "error" | "warning" | "info" {
  if (status === "FAIL") return "error";
  if (status === "UNKNOWN") return "warning";
  return "info";
}

function makeResult(
  ruleId: string,
  status: ComplianceStatus,
  opts: {
    affected_element?: string | null;
    actual?: unknown;
    required?: unknown;
    unit?: string | null;
    reason?: string | null;
  } = {},
): ComplianceResult {
  const def = rule(ruleId);
  return {
    rule_id: def.id,
    rule_name: def.name,
    status,
    severity: severityFor(status),
    actual: opts.actual ?? null,
    required: opts.required ?? null,
    unit: opts.unit ?? null,
    affected_element: opts.affected_element ?? null,
    reason: opts.reason ?? null,
    source: def.source,
  };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const match = value.match(/-?\d+(\.\d+)?/);
    if (match) return Number.parseFloat(match[0]);
  }
  return null;
}

// Lengths like 13'-6", 13' 6", "13 ft 6 in" -> 13.5. Plain numbers pass through.
function toFeet(value: unknown): number | null {
  if (typeof value === "string") {
    const m = value.match(/(\d+(?:\.\d+)?)\s*(?:'|’|ft|feet)\s*-?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|”|''|in))?/i);
    if (m) return Number.parseFloat(m[1]!) + (m[2] ? Number.parseFloat(m[2]) / 12 : 0);
  }
  return toNumber(value);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Width = the shorter side, so the minimum-width rules check the tight dimension.
function roomWidth(room: AnalysisRoom | null | undefined): number | null {
  if (!room || isNonFeetUnit(room.dimensions?.unit)) return null;
  const w = toFeet(room.dimensions?.width);
  const l = toFeet(room.dimensions?.length);
  if (w === null) return l === null ? null : round2(l);
  return round2(l === null ? w : Math.min(w, l));
}

// Reported area, or width x length when Gemini only read the dimensions.
function roomArea(room: AnalysisRoom | null | undefined): number | null {
  if (!room) return null;
  const area = toNumber(room.area?.value);
  if (area !== null) return area;
  if (isNonFeetUnit(room.dimensions?.unit)) return null;
  const w = toFeet(room.dimensions?.width);
  const l = toFeet(room.dimensions?.length);
  return w !== null && l !== null ? round2(w * l) : null;
}

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase().trim().replace(/\s+/g, " ") : "";
}

function normalizeRoomType(type: string | null | undefined): string {
  return normalizeText(type).replace(/[\s-]+/g, "_");
}

function roomLabel(room: AnalysisRoom, fallback = "Unnamed room"): string {
  return room.name || room.label_as_printed || room.id || fallback;
}

/** True when a reported unit clearly is NOT feet (metric, etc.) - we don't convert units in this prototype. */
function isNonFeetUnit(unit: string | null | undefined): boolean {
  if (!unit) return false;
  return /\bmeters?\b|\bmetres?\b|\bmm\b|\bcm\b|\byards?\b|\byd\b/i.test(unit);
}

function isAreaUnit(unit: string | null | undefined): boolean {
  if (!unit) return false;
  return /sq|square|ft2|ft²|m2|m²/i.test(unit);
}

function rooms(analysis: FloorPlanAnalysis): AnalysisRoom[] {
  return Array.isArray(analysis.rooms) ? analysis.rooms : [];
}

function windows(analysis: FloorPlanAnalysis): AnalysisWindow[] {
  return Array.isArray(analysis.windows) ? analysis.windows : [];
}

function stairs(analysis: FloorPlanAnalysis): AnalysisStair[] {
  return Array.isArray(analysis.stairs) ? analysis.stairs : [];
}

function roomsByType(analysis: FloorPlanAnalysis, ...types: string[]): AnalysisRoom[] {
  const wanted = new Set(types.map(normalizeRoomType));
  return rooms(analysis).filter((r) => wanted.has(normalizeRoomType(r.room_type)));
}

function habitableRooms(analysis: FloorPlanAnalysis): AnalysisRoom[] {
  return roomsByType(analysis, ...HABITABLE_ROOM_TYPES);
}

function windowsServingRoom(analysis: FloorPlanAnalysis, room: AnalysisRoom): AnalysisWindow[] {
  const candidates = [room.name, room.label_as_printed, room.id].map(normalizeText).filter(Boolean);
  if (candidates.length === 0) return [];
  return windows(analysis).filter((w) => {
    const served = normalizeText(w.serves_room);
    if (!served) return false;
    return candidates.some((c) => served === c || served.includes(c) || c.includes(served));
  });
}

function findSpaceByKeyword(
  analysis: FloorPlanAnalysis,
  keywordPattern: RegExp,
): { label: string; room: AnalysisRoom | null } | null {
  const match = rooms(analysis).find(
    (r) => keywordPattern.test(normalizeText(r.name)) || keywordPattern.test(normalizeText(r.label_as_printed)) || keywordPattern.test(normalizeText(r.room_type)),
  );
  if (match) {
    return { label: roomLabel(match), room: match };
  }

  const structural = (analysis.structural_elements ?? []).find(
    (e) => keywordPattern.test(normalizeText(e.type)) || keywordPattern.test(normalizeText(e.location)),
  );
  if (structural) {
    return { label: structural.type || structural.location || "Detected space", room: null };
  }

  return null;
}

// ---------------------------------------------------------------------------
// R001 / R002 - Habitable room area & width (Section 5.2.2(a)(i))
// ---------------------------------------------------------------------------

function evaluateHabitableRoomArea(analysis: FloorPlanAnalysis): ComplianceResult[] {
  return habitableRooms(analysis).map((room) => {
    const label = roomLabel(room);
    const unit = room.area?.unit ?? null;
    if (isNonFeetUnit(unit)) {
      return makeResult("R001", "UNKNOWN", {
        affected_element: label,
        required: 100,
        unit: "sq ft",
        reason: `Room area was reported in '${unit}', not feet; this prototype does not convert units.`,
      });
    }
    const area = roomArea(room);
    if (area === null) {
      return makeResult("R001", "UNKNOWN", {
        affected_element: label,
        required: 100,
        unit: "sq ft",
        reason: "Room area was not available from the floor plan analysis.",
      });
    }
    const pass = area >= 100;
    return makeResult("R001", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: area,
      required: 100,
      unit: "sq ft",
      reason: pass ? null : `Room area of ${area} sq ft is below the 100 sq ft minimum.`,
    });
  });
}

function evaluateHabitableRoomWidth(analysis: FloorPlanAnalysis): ComplianceResult[] {
  return habitableRooms(analysis).map((room) => {
    const label = roomLabel(room);
    const unit = room.dimensions?.unit ?? null;
    if (isNonFeetUnit(unit)) {
      return makeResult("R002", "UNKNOWN", {
        affected_element: label,
        required: 8,
        unit: "ft",
        reason: `Room width was reported in '${unit}', not feet; this prototype does not convert units.`,
      });
    }
    const width = roomWidth(room);
    if (width === null) {
      return makeResult("R002", "UNKNOWN", {
        affected_element: label,
        required: 8,
        unit: "ft",
        reason: "Room width was not available from the floor plan analysis.",
      });
    }
    const pass = width >= 8;
    return makeResult("R002", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: width,
      required: 8,
      unit: "ft",
      reason: pass ? null : `Room width of ${width} ft is below the 8 ft minimum.`,
    });
  });
}

// ---------------------------------------------------------------------------
// R003 / R004 - Kitchen area & width (Section 5.2.2(a)(ii))
// ---------------------------------------------------------------------------

function evaluateKitchenArea(analysis: FloorPlanAnalysis): ComplianceResult[] {
  return roomsByType(analysis, "kitchen").map((room) => {
    const label = roomLabel(room);
    const area = roomArea(room);
    if (isNonFeetUnit(room.area?.unit)) {
      return makeResult("R003", "UNKNOWN", { affected_element: label, required: 50, unit: "sq ft", reason: `Kitchen area was reported in '${room.area?.unit}', not feet.` });
    }
    if (area === null) {
      return makeResult("R003", "UNKNOWN", { affected_element: label, required: 50, unit: "sq ft", reason: "Kitchen area was not available from the floor plan analysis." });
    }
    const pass = area >= 50;
    return makeResult("R003", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: area,
      required: 50,
      unit: "sq ft",
      reason: pass ? null : `Kitchen area of ${area} sq ft is below the 50 sq ft minimum.`,
    });
  });
}

function evaluateKitchenWidth(analysis: FloorPlanAnalysis): ComplianceResult[] {
  return roomsByType(analysis, "kitchen").map((room) => {
    const label = roomLabel(room);
    const width = roomWidth(room);
    if (isNonFeetUnit(room.dimensions?.unit)) {
      return makeResult("R004", "UNKNOWN", { affected_element: label, required: 6, unit: "ft", reason: `Kitchen width was reported in '${room.dimensions?.unit}', not feet.` });
    }
    if (width === null) {
      return makeResult("R004", "UNKNOWN", { affected_element: label, required: 6, unit: "ft", reason: "Kitchen width was not available from the floor plan analysis." });
    }
    const pass = width >= 6;
    return makeResult("R004", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: width,
      required: 6,
      unit: "ft",
      reason: pass ? null : `Kitchen width of ${width} ft is below the 6 ft minimum.`,
    });
  });
}

// ---------------------------------------------------------------------------
// R005 / R006 - Heights (Section 5.2.2(a)(iii)-(v))
// The extraction schema carries no clear-height field for any space, so these
// are UNKNOWN whenever they apply - never inferred - per the spec.
// ---------------------------------------------------------------------------

function evaluateHabitableRoomHeight(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const applicable = habitableRooms(analysis);
  if (applicable.length === 0) {
    return [makeResult("R005", "NOT_APPLICABLE", { reason: "No habitable rooms were detected in the floor plan." })];
  }
  return [
    makeResult("R005", "UNKNOWN", {
      affected_element: "All habitable rooms",
      required: "9 ft 6 in",
      unit: "ft",
      reason: "Floor plan does not provide clear storey height.",
    }),
  ];
}

function evaluateInterFloorHeight(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const found = findSpaceByKeyword(analysis, /\bloft\b|\bmezzanine\b|inter-?floor/i);
  if (!found) {
    return [makeResult("R006", "NOT_APPLICABLE", { reason: "No inter-floor or loft space was detected in the floor plan." })];
  }
  return [
    makeResult("R006", "UNKNOWN", {
      affected_element: found.label,
      required: "7 ft 6 in (non-habitable) / 5 ft 6 in (inter-floor)",
      unit: "ft",
      reason: "Floor plan does not provide clear height for the detected inter-floor/non-habitable space.",
    }),
  ];
}

// ---------------------------------------------------------------------------
// R007 - Room natural light / ventilation (Section 5.3.1)
// ---------------------------------------------------------------------------

function evaluateRoomVentilation(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const applicableRooms = roomsByType(analysis, ...HABITABLE_ROOM_TYPES, "kitchen");

  return applicableRooms.map((room) => {
    const label = roomLabel(room);
    const area = roomArea(room);

    if (area === null || isNonFeetUnit(room.area?.unit)) {
      return makeResult("R007", "UNKNOWN", {
        affected_element: label,
        unit: "sq ft",
        reason: "Room area was not available from the floor plan analysis, so the required 8% glazed-opening calculation could not be performed.",
      });
    }

    const requiredGlazedArea = area * 0.08;
    const servingWindows = windowsServingRoom(analysis, room);

    if (servingWindows.length === 0) {
      return makeResult("R007", "UNKNOWN", {
        affected_element: label,
        required: requiredGlazedArea,
        unit: "sq ft",
        reason: "No windows were identified as serving this room, so ventilation compliance could not be determined.",
      });
    }

    const withDimensions = servingWindows.map((w) => ({
      area: toNumber(w.dimensions?.value),
      isArea: isAreaUnit(w.dimensions?.unit),
      window: w,
    }));

    if (withDimensions.some((w) => w.area === null)) {
      return makeResult("R007", "UNKNOWN", {
        affected_element: label,
        required: requiredGlazedArea,
        unit: "sq ft",
        reason: "Window dimensions were not available from the floor plan, so the required 8% glazed-opening calculation could not be performed.",
      });
    }

    if (withDimensions.some((w) => !w.isArea)) {
      return makeResult("R007", "UNKNOWN", {
        affected_element: label,
        required: requiredGlazedArea,
        unit: "sq ft",
        reason: "Window dimensions did not include a computable glazed area, so the required 8% glazed-opening calculation could not be performed.",
      });
    }

    const actualGlazedArea = withDimensions.reduce((sum, w) => sum + (w.area ?? 0), 0);

    if (actualGlazedArea < requiredGlazedArea) {
      return makeResult("R007", "FAIL", {
        affected_element: label,
        actual: actualGlazedArea,
        required: requiredGlazedArea,
        unit: "sq ft",
        reason: `Combined glazed opening area of ${actualGlazedArea} sq ft is below the required 8% of room area (${requiredGlazedArea} sq ft).`,
      });
    }

    const operable = servingWindows.every((w) => /operable|openable|casement|sliding|awning/i.test(w.window_type ?? ""));
    const anyNonOperable = servingWindows.some((w) => /fixed|louvre|non-?operable/i.test(w.window_type ?? ""));

    if (operable && !anyNonOperable) {
      return makeResult("R007", "PASS", {
        affected_element: label,
        actual: actualGlazedArea,
        required: requiredGlazedArea,
        unit: "sq ft",
      });
    }

    return makeResult("R007", "UNKNOWN", {
      affected_element: label,
      actual: actualGlazedArea,
      required: requiredGlazedArea,
      unit: "sq ft",
      reason: "Glazed opening area meets the 8% threshold, but the floor plan does not explicitly confirm that at least 50% of the openings allow uninterrupted airflow.",
    });
  });
}

// ---------------------------------------------------------------------------
// R008 - Bathroom / WC ventilation (Section 5.3.2)
// ---------------------------------------------------------------------------

function evaluateBathroomVentilation(analysis: FloorPlanAnalysis): ComplianceResult[] {
  return roomsByType(analysis, "bathroom", "toilet").map((room) => {
    const label = roomLabel(room);
    const servingWindows = windowsServingRoom(analysis, room);

    if (servingWindows.length === 0) {
      return makeResult("R008", "UNKNOWN", {
        affected_element: label,
        required: 2,
        unit: "sq ft",
        reason: "No window/opening was identified for this bathroom/WC, so ventilation compliance could not be determined.",
      });
    }

    const areas = servingWindows.map((w) => (isAreaUnit(w.dimensions?.unit) ? toNumber(w.dimensions?.value) : null));

    if (areas.some((a) => a === null)) {
      return makeResult("R008", "UNKNOWN", {
        affected_element: label,
        required: 2,
        unit: "sq ft",
        reason: "Opening dimensions were not available from the floor plan analysis.",
      });
    }

    const total = areas.reduce((sum: number, a: number | null) => sum + (a ?? 0), 0);
    const pass = total >= 2;
    return makeResult("R008", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: total,
      required: 2,
      unit: "sq ft",
      reason: pass ? null : `Combined opening area of ${total} sq ft is below the required 2 sq ft.`,
    });
  });
}

// ---------------------------------------------------------------------------
// R009 - Internal air well (Section 5.3.3)
// ---------------------------------------------------------------------------

function evaluateInternalAirWell(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const found = findSpaceByKeyword(analysis, /air.?well|light.?well|internal.?well/i);
  if (!found) {
    return [makeResult("R009", "NOT_APPLICABLE", { reason: "No internal air well was detected in the floor plan." })];
  }

  if (!found.room) {
    return [
      makeResult("R009", "UNKNOWN", {
        affected_element: found.label,
        reason: "An internal air well was identified, but its area/width were not available from the floor plan.",
      }),
    ];
  }

  const floors = toNumber(analysis.building?.number_of_floors);
  if (floors === null) {
    return [
      makeResult("R009", "UNKNOWN", {
        affected_element: found.label,
        reason: "Number of storeys was not available, so the applicable air-well threshold (which scales with storey count) could not be determined.",
      }),
    ];
  }

  const thresholds = floors <= 2 ? { area: 50, width: 6 } : floors <= 7 ? { area: 100, width: 8 } : { area: 200, width: 10 };

  const area = roomArea(found.room);
  const width = roomWidth(found.room);

  if (area === null || width === null) {
    return [
      makeResult("R009", "UNKNOWN", {
        affected_element: found.label,
        required: `${thresholds.area} sq ft area / ${thresholds.width} ft width`,
        reason: "An internal air well was identified, but its area/width were not available from the floor plan.",
      }),
    ];
  }

  const pass = area >= thresholds.area && width >= thresholds.width;
  return [
    makeResult("R009", pass ? "PASS" : "FAIL", {
      affected_element: found.label,
      actual: `${area} sq ft / ${width} ft width`,
      required: `${thresholds.area} sq ft area / ${thresholds.width} ft width`,
      reason: pass ? null : `Air well of ${area} sq ft / ${width} ft width does not meet the ${thresholds.area} sq ft / ${thresholds.width} ft minimum for a ${floors}-storey building.`,
    }),
  ];
}

// ---------------------------------------------------------------------------
// R010 - Minimum sanitation (Section 5.6.3(a)(i))
// ---------------------------------------------------------------------------

function evaluateSanitation(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const wcRooms = roomsByType(analysis, "toilet").length;
  const wcServices = (analysis.services ?? []).filter((s) => /toilet|water.?closet|\bwc\b/i.test(normalizeText(s.type))).length;
  const wcCount = wcRooms + wcServices;
  const bathroomCount = roomsByType(analysis, "bathroom").length;

  const pass = wcCount >= 1 && bathroomCount >= 1;
  const results: ComplianceResult[] = [
    makeResult("R010", pass ? "PASS" : "FAIL", {
      actual: `${wcCount} WC(s), ${bathroomCount} bathroom(s)`,
      required: "At least 1 WC and 1 bathroom",
      reason: pass ? null : "Fewer than 1 WC and 1 bathroom were detected in the floor plan.",
    }),
  ];

  const bedroomCount = roomsByType(analysis, "bedroom", "master_bedroom").length;
  if (bedroomCount > 3) {
    results.push(
      makeResult("R010", "UNKNOWN", {
        affected_element: "Additional WC/bathroom provision for >3 bedrooms",
        reason: "LDA refers to the Building Code of Pakistan / NRM for additional provision; this prototype does not encode a numeric threshold for that requirement.",
      }),
    );
  }

  return results;
}

// ---------------------------------------------------------------------------
// R011-R015 - Staircase (Section 6.4.1)
// ---------------------------------------------------------------------------

function evaluateStaircaseWidth(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const list = stairs(analysis);
  if (list.length === 0) {
    return [makeResult("R011", "NOT_APPLICABLE", { reason: "No staircase was detected in the analyzed floor plan." })];
  }

  const floors = toNumber(analysis.building?.number_of_floors);
  const moreThanThreeStoreys = floors !== null && floors > 3;
  const required = moreThanThreeStoreys ? 4 : 3.5;
  const requiredNote = floors === null ? " (assumed <=3 storeys - storey count was not available)" : "";

  return list.map((stair, index) => {
    const label = stair.location || `Staircase ${index + 1}`;
    const width = toNumber(stair.width?.value);
    if (width === null) {
      return makeResult("R011", "UNKNOWN", {
        affected_element: label,
        required: `${required} ft${requiredNote}`,
        unit: "ft",
        reason: "Stair width was not available from the floor plan.",
      });
    }
    const pass = width >= required;
    return makeResult("R011", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: width,
      required: `${required} ft${requiredNote}`,
      unit: "ft",
      reason: pass ? null : `Stair width of ${width} ft is below the ${required} ft minimum.`,
    });
  });
}

function evaluateStairRiser(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const list = stairs(analysis);
  if (list.length === 0) {
    return [makeResult("R012", "NOT_APPLICABLE", { reason: "No staircase was detected in the analyzed floor plan." })];
  }
  return list.map((stair, index) => {
    const label = stair.location || `Staircase ${index + 1}`;
    const riser = toNumber((stair as { riser?: unknown }).riser);
    if (riser === null) {
      return makeResult("R012", "UNKNOWN", { affected_element: label, required: 7.5, unit: "in", reason: "Stair riser height was not available from the floor plan." });
    }
    const pass = riser <= 7.5;
    return makeResult("R012", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: riser,
      required: 7.5,
      unit: "in",
      reason: pass ? null : `Stair riser of ${riser} in exceeds the 7.5 in maximum.`,
    });
  });
}

function evaluateStairTread(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const list = stairs(analysis);
  if (list.length === 0) {
    return [makeResult("R013", "NOT_APPLICABLE", { reason: "No staircase was detected in the analyzed floor plan." })];
  }
  return list.map((stair, index) => {
    const label = stair.location || `Staircase ${index + 1}`;
    const tread = toNumber((stair as { tread?: unknown }).tread);
    if (tread === null) {
      return makeResult("R013", "UNKNOWN", { affected_element: label, required: 10, unit: "in", reason: "Stair tread depth was not available from the floor plan." });
    }
    const pass = tread >= 10;
    return makeResult("R013", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: tread,
      required: 10,
      unit: "in",
      reason: pass ? null : `Stair tread of ${tread} in is below the 10 in minimum.`,
    });
  });
}

function evaluateMaxRisersBetweenLandings(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const list = stairs(analysis);
  if (list.length === 0) {
    return [makeResult("R014", "NOT_APPLICABLE", { reason: "No staircase was detected in the analyzed floor plan." })];
  }
  return list.map((stair, index) => {
    const label = stair.location || `Staircase ${index + 1}`;
    const risers = toNumber((stair as { risers_between_landings?: unknown }).risers_between_landings);
    if (risers === null) {
      return makeResult("R014", "UNKNOWN", { affected_element: label, required: 15, reason: "Riser count between landings was not reliably determinable from the floor plan." });
    }
    const pass = risers <= 15;
    return makeResult("R014", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: risers,
      required: 15,
      reason: pass ? null : `${risers} risers between landings exceeds the maximum of 15.`,
    });
  });
}

function evaluateStairLandingDepth(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const list = stairs(analysis);
  if (list.length === 0) {
    return [makeResult("R015", "NOT_APPLICABLE", { reason: "No staircase was detected in the analyzed floor plan." })];
  }
  return list.map((stair, index) => {
    const label = stair.location || `Staircase ${index + 1}`;
    const depth = toNumber((stair as { landing_depth?: unknown }).landing_depth);
    if (depth === null) {
      return makeResult("R015", "UNKNOWN", { affected_element: label, required: 3.5, unit: "ft", reason: "Landing depth was not available from the floor plan." });
    }
    const pass = depth >= 3.5;
    return makeResult("R015", pass ? "PASS" : "FAIL", {
      affected_element: label,
      actual: depth,
      required: 3.5,
      unit: "ft",
      reason: pass ? null : `Landing depth of ${depth} ft is below the 3.5 ft minimum.`,
    });
  });
}

// ---------------------------------------------------------------------------
// R016 / R017 - Basement (Section 5.2.1(d)-(e))
// ---------------------------------------------------------------------------

function evaluateBasementHeight(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const found = findSpaceByKeyword(analysis, /basement/i);
  if (!found) {
    return [makeResult("R016", "NOT_APPLICABLE", { reason: "No basement was detected." })];
  }
  return [
    makeResult("R016", "UNKNOWN", {
      affected_element: found.label,
      required: 8,
      unit: "ft",
      reason: "Basement was detected, but the floor plan does not provide its clear height.",
    }),
  ];
}

function evaluateBasementArea(analysis: FloorPlanAnalysis): ComplianceResult[] {
  const found = findSpaceByKeyword(analysis, /basement/i);
  if (!found) {
    return [makeResult("R017", "NOT_APPLICABLE", { reason: "No basement was detected." })];
  }

  const area = roomArea(found.room);
  if (area === null) {
    return [
      makeResult("R017", "UNKNOWN", {
        affected_element: found.label,
        required: 100,
        unit: "sq ft",
        reason: "Basement was detected, but its floor area was not available from the floor plan.",
      }),
    ];
  }

  const pass = area >= 100;
  return [
    makeResult("R017", pass ? "PASS" : "FAIL", {
      affected_element: found.label,
      actual: area,
      required: 100,
      unit: "sq ft",
      reason: pass ? null : `Basement area of ${area} sq ft is below the 100 sq ft minimum.`,
    }),
  ];
}

// ---------------------------------------------------------------------------
// Engine entry point
// ---------------------------------------------------------------------------

function buildSummary(results: ComplianceResult[]): ComplianceSummary {
  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  const unknown = results.filter((r) => r.status === "UNKNOWN").length;
  const notApplicable = results.filter((r) => r.status === "NOT_APPLICABLE").length;

  const overall_status: ComplianceSummary["overall_status"] = failed > 0 ? "FAIL" : unknown > 0 ? "INCOMPLETE" : "PASS";

  return {
    total_rules: results.length,
    passed,
    failed,
    unknown,
    not_applicable: notApplicable,
    overall_status,
  };
}

export function evaluateLdaCompliance(analysis: FloorPlanAnalysis): ComplianceReport {
  const results: ComplianceResult[] = [
    ...evaluateHabitableRoomArea(analysis),
    ...evaluateHabitableRoomWidth(analysis),
    ...evaluateKitchenArea(analysis),
    ...evaluateKitchenWidth(analysis),
    ...evaluateHabitableRoomHeight(analysis),
    ...evaluateInterFloorHeight(analysis),
    ...evaluateRoomVentilation(analysis),
    ...evaluateBathroomVentilation(analysis),
    ...evaluateInternalAirWell(analysis),
    ...evaluateSanitation(analysis),
    ...evaluateStaircaseWidth(analysis),
    ...evaluateStairRiser(analysis),
    ...evaluateStairTread(analysis),
    ...evaluateMaxRisersBetweenLandings(analysis),
    ...evaluateStairLandingDepth(analysis),
    ...evaluateBasementHeight(analysis),
    ...evaluateBasementArea(analysis),
  ];

  return { summary: buildSummary(results), results };
}
