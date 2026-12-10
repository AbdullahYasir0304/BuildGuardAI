// Structured rule metadata for the LDA Building and Zoning Regulations 2019
// (amendments approved through 28-01-2020), residential/internal sections.
//
// This file is pure data - no evaluation logic. Evaluation lives in
// src/services/ldaRuleEngine.service.ts, which looks rules up by id so the
// name/source shown in results and reports always stays in sync with this
// table.
//
// Only rules explicitly listed in the Phase 2 spec are included. Plot/marla
// -size-dependent rules (ground coverage, FAR, setbacks, max height/storeys,
// plot-dependent parking/open-space/rainwater/septic requirements) are
// intentionally excluded until the app can supply plot size.

export type RuleCategory =
  | "room"
  | "kitchen"
  | "sanitation"
  | "ventilation"
  | "staircase"
  | "height"
  | "basement"
  | "air_well";

export type EvaluationType =
  | "min_area"
  | "min_width"
  | "min_height"
  | "max_value"
  | "min_value"
  | "ratio_threshold"
  | "count_threshold"
  | "conditional_manual";

export interface RuleSource {
  regulation: string;
  section: string;
}

export interface RuleDefinition {
  id: string;
  name: string;
  category: RuleCategory;
  source: RuleSource;
  description: string;
  applicability: string;
  required_data: string[];
  requirement: string;
  evaluation_type: EvaluationType;
}

export const REGULATION_NAME = "LDA Building and Zoning Regulations 2019";
export const REGULATION_AMENDMENTS = "Amendments approved through 28-01-2020";

/** Room types (from the Gemini extraction schema) treated as "habitable rooms" under 5.2.2(a). */
export const HABITABLE_ROOM_TYPES = [
  "bedroom",
  "master_bedroom",
  "living_room",
  "drawing_room",
  "dining_room",
  "study",
  "office",
] as const;

function source(section: string): RuleSource {
  return { regulation: REGULATION_NAME, section };
}

export const RESIDENTIAL_LDA_RULES: RuleDefinition[] = [
  {
    id: "R001",
    name: "Minimum Habitable Room Area",
    category: "room",
    source: source("Section 5.2.2(a)(i)"),
    description: "Every habitable room must have a minimum floor area of 100 sq ft.",
    applicability: "Rooms whose extracted room_type is a habitable room type (bedroom, master bedroom, living/drawing/dining room, study, office).",
    required_data: ["room.room_type", "room.area.value"],
    requirement: "area >= 100 sq ft",
    evaluation_type: "min_area",
  },
  {
    id: "R002",
    name: "Minimum Habitable Room Width",
    category: "room",
    source: source("Section 5.2.2(a)(i)"),
    description: "Every habitable room must have a minimum width of 8 ft.",
    applicability: "Rooms whose extracted room_type is a habitable room type.",
    required_data: ["room.room_type", "room.dimensions.width"],
    requirement: "width >= 8 ft",
    evaluation_type: "min_width",
  },
  {
    id: "R003",
    name: "Minimum Kitchen Area",
    category: "kitchen",
    source: source("Section 5.2.2(a)(ii)"),
    description: "The kitchen must have a minimum floor area of 50 sq ft.",
    applicability: "Rooms whose extracted room_type is kitchen.",
    required_data: ["room.room_type", "room.area.value"],
    requirement: "area >= 50 sq ft",
    evaluation_type: "min_area",
  },
  {
    id: "R004",
    name: "Minimum Kitchen Width",
    category: "kitchen",
    source: source("Section 5.2.2(a)(ii)"),
    description: "The kitchen must have a minimum width of 6 ft.",
    applicability: "Rooms whose extracted room_type is kitchen.",
    required_data: ["room.room_type", "room.dimensions.width"],
    requirement: "width >= 6 ft",
    evaluation_type: "min_width",
  },
  {
    id: "R005",
    name: "Minimum Habitable Room Height",
    category: "height",
    source: source("Section 5.2.2(a)(iii)"),
    description: "Every habitable room must have a minimum clear height of 9 ft 6 in (9.5 ft).",
    applicability: "Rooms whose extracted room_type is a habitable room type, only when clear-height data is available.",
    required_data: ["room.clear_height"],
    requirement: "clear_height >= 9.5 ft",
    evaluation_type: "min_height",
  },
  {
    id: "R006",
    name: "Inter-Floor / Non-Habitable Space Height",
    category: "height",
    source: source("Section 5.2.2(a)(iv)-(v)"),
    description: "Non-habitable spaces require a minimum clear height of 7 ft 6 in; inter-floor spaces require a minimum clear height of 5 ft 6 in.",
    applicability: "Only when an inter-floor/loft/mezzanine space is actually detected in the floor plan.",
    required_data: ["space.clear_height"],
    requirement: "non-habitable clear_height >= 7.5 ft; inter-floor clear_height >= 5.5 ft",
    evaluation_type: "min_height",
  },
  {
    id: "R007",
    name: "Room Natural Light / Ventilation",
    category: "ventilation",
    source: source("Section 5.3.1"),
    description: "Unless mechanical arrangements are provided, combined glazed opening area must be at least 8% of room floor area, with 50% of those openings capable of uninterrupted air passage.",
    applicability: "Rooms with a known floor area and known serving window/opening dimensions.",
    required_data: ["room.area.value", "window.dimensions.value", "window.serves_room"],
    requirement: "glazed_area >= 8% of room area; >=50% of openings operable",
    evaluation_type: "ratio_threshold",
  },
  {
    id: "R008",
    name: "Bathroom / WC Ventilation",
    category: "ventilation",
    source: source("Section 5.3.2"),
    description: "Toilets, WCs, urinal stalls, and bathrooms must have daylighting and ventilation through openings in external walls, with a minimum combined opening area of 2 sq ft each, permitting free uninterrupted airflow.",
    applicability: "Rooms whose extracted room_type is bathroom or toilet.",
    required_data: ["room.room_type", "window.dimensions.value", "window.serves_room"],
    requirement: "opening_area >= 2 sq ft per WC/bathroom",
    evaluation_type: "min_area",
  },
  {
    id: "R009",
    name: "Internal Air Well",
    category: "air_well",
    source: source("Section 5.3.3"),
    description: "Internal air wells must meet minimum area/width thresholds that scale with the number of storeys (up to 2 storeys: 50 sq ft / 6 ft; 3-7 storeys: 100 sq ft / 8 ft; 8+ storeys: 200 sq ft / 10 ft).",
    applicability: "Only when an internal air well is actually identified in the floor plan.",
    required_data: ["air_well.area", "air_well.width", "building.number_of_floors"],
    requirement: "area/width thresholds scaled by storey count",
    evaluation_type: "min_area",
  },
  {
    id: "R010",
    name: "Minimum WC and Bathroom",
    category: "sanitation",
    source: source("Section 5.6.3(a)(i)"),
    description: "Every dwelling or independent residential unit must have at least 1 water closet and at least 1 bathroom.",
    applicability: "Always applicable to a residential unit.",
    required_data: ["rooms[].room_type", "services[].type"],
    requirement: "count(WC) >= 1 AND count(bathroom) >= 1",
    evaluation_type: "count_threshold",
  },
  {
    id: "R011",
    name: "Staircase Width",
    category: "staircase",
    source: source("Section 6.4.1(a)"),
    description: "For non-apartment residential buildings, minimum clear stair width is 3 ft 6 in up to 3 storeys, and 4 ft for more than 3 storeys.",
    applicability: "Only when a staircase is detected in the floor plan.",
    required_data: ["stair.width", "building.number_of_floors"],
    requirement: "width >= 3.5 ft (<=3 storeys) or >= 4 ft (>3 storeys)",
    evaluation_type: "min_width",
  },
  {
    id: "R012",
    name: "Stair Riser Height",
    category: "staircase",
    source: source("Section 6.4.1(c)"),
    description: "Maximum stair riser height is 7.5 inches.",
    applicability: "Only when a staircase's riser measurement is detected.",
    required_data: ["stair.riser"],
    requirement: "riser <= 7.5 in",
    evaluation_type: "max_value",
  },
  {
    id: "R013",
    name: "Stair Tread Depth",
    category: "staircase",
    source: source("Section 6.4.1(c)"),
    description: "Minimum stair tread depth is 10 inches.",
    applicability: "Only when a staircase's tread measurement is detected.",
    required_data: ["stair.tread"],
    requirement: "tread >= 10 in",
    evaluation_type: "min_value",
  },
  {
    id: "R014",
    name: "Maximum Risers Between Landings",
    category: "staircase",
    source: source("Section 6.4.1(d)"),
    description: "No more than 15 risers are permitted between landings.",
    applicability: "Only when a reliable riser count between landings is detected.",
    required_data: ["stair.step_count"],
    requirement: "risers_between_landings <= 15",
    evaluation_type: "max_value",
  },
  {
    id: "R015",
    name: "Stair Landing Depth",
    category: "staircase",
    source: source("Section 6.4.1(d)"),
    description: "Minimum stair landing depth is 3 ft 6 in.",
    applicability: "Only when a landing depth measurement is detected.",
    required_data: ["stair.landing_depth"],
    requirement: "landing_depth >= 3.5 ft",
    evaluation_type: "min_width",
  },
  {
    id: "R016",
    name: "Basement Room Height",
    category: "basement",
    source: source("Section 5.2.1(d)"),
    description: "Minimum basement room clear height is 8 ft.",
    applicability: "Only when a basement is detected in the floor plan.",
    required_data: ["basement.clear_height"],
    requirement: "clear_height >= 8 ft",
    evaluation_type: "min_height",
  },
  {
    id: "R017",
    name: "Basement Minimum Area",
    category: "basement",
    source: source("Section 5.2.1(e)"),
    description: "Minimum basement floor area is 100 sq ft.",
    applicability: "Only when a basement is detected in the floor plan.",
    required_data: ["basement.area"],
    requirement: "area >= 100 sq ft",
    evaluation_type: "min_area",
  },
];
