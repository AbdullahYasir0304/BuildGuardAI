import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { REGULATION_AMENDMENTS, REGULATION_NAME, type RuleCategory } from "../rules/lda/residential.rules.js";
import type { ComplianceReport, ComplianceResult } from "./ldaRuleEngine.service.js";
import type { FloorPlanAnalysis } from "../types/floorPlan.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// backend/src/services/reportGenerator.service.ts and backend/dist/services/...
// are both two levels under backend/, so this resolves to backend/report.txt
// in dev (tsx) and build alike.
const REPORT_PATH = path.resolve(__dirname, "../../report.txt");

const SECTION_ORDER: Array<{ category: RuleCategory; title: string }> = [
  { category: "room", title: "ROOM REQUIREMENTS" },
  { category: "kitchen", title: "KITCHEN REQUIREMENTS" },
  { category: "sanitation", title: "SANITATION" },
  { category: "ventilation", title: "VENTILATION" },
  { category: "air_well", title: "INTERNAL AIR WELL" },
  { category: "staircase", title: "STAIRCASE" },
  { category: "height", title: "HEIGHT" },
  { category: "basement", title: "BASEMENT" },
];

const RULE_CATEGORY_BY_ID: Record<string, RuleCategory> = {
  R001: "room",
  R002: "room",
  R003: "kitchen",
  R004: "kitchen",
  R005: "height",
  R006: "height",
  R007: "ventilation",
  R008: "ventilation",
  R009: "air_well",
  R010: "sanitation",
  R011: "staircase",
  R012: "staircase",
  R013: "staircase",
  R014: "staircase",
  R015: "staircase",
  R016: "basement",
  R017: "basement",
};

const DIVIDER = "=".repeat(60);
const SUB_DIVIDER = "-".repeat(60);

function statusLabel(status: ComplianceResult["status"]): string {
  return status === "NOT_APPLICABLE" ? "NOT APPLICABLE" : status;
}

function formatResultLine(result: ComplianceResult): string[] {
  const lines: string[] = [`[${statusLabel(result.status)}] ${result.rule_name}`];

  if (result.affected_element) {
    lines.push(`${labelForCategory(result)}: ${result.affected_element}`);
  }

  if (result.status === "PASS" || result.status === "FAIL") {
    if (result.actual !== null && result.actual !== undefined) {
      lines.push(`Actual: ${formatValue(result.actual)}${result.unit ? ` ${result.unit}` : ""}`);
    }
    if (result.required !== null && result.required !== undefined) {
      lines.push(`Required: ${formatValue(result.required)}${result.unit && typeof result.required !== "string" ? ` ${result.unit}` : ""}`);
    }
  } else if (result.reason) {
    lines.push("");
    lines.push("Reason:");
    lines.push(result.reason);
    if (result.required !== null && result.required !== undefined) {
      lines.push("");
      lines.push(`Required: ${formatValue(result.required)}${result.unit && typeof result.required !== "string" ? ` ${result.unit}` : ""}`);
    }
    lines.push("");
  }

  lines.push(`Source: ${result.source.section}`);
  lines.push("");
  return lines;
}

function labelForCategory(result: ComplianceResult): string {
  const category = RULE_CATEGORY_BY_ID[result.rule_id];
  if (category === "staircase") return "Staircase";
  if (category === "basement" || category === "air_well" || category === "height") return "Element";
  return "Room";
}

function formatValue(value: unknown): string {
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.00$/, "");
  }
  return String(value);
}

function formatBuildingDimensions(analysis: FloorPlanAnalysis): string {
  const dims: unknown = analysis.building?.building_dimensions;
  if (dims === null || dims === undefined || dims === "") return "Not available";
  if (typeof dims === "string" || typeof dims === "number") return String(dims);

  if (typeof dims === "object") {
    const obj = dims as { width?: unknown; length?: unknown; unit?: unknown; value?: unknown };
    if (obj.width !== undefined && obj.length !== undefined) {
      const unit = obj.unit ? ` ${String(obj.unit)}` : "";
      return `${String(obj.width)} x ${String(obj.length)}${unit}`;
    }
    if (obj.value !== undefined) {
      return `${String(obj.value)}${obj.unit ? ` ${String(obj.unit)}` : ""}`;
    }
  }

  return "Not available";
}

export function generateComplianceReportText(analysis: FloorPlanAnalysis, compliance: ComplianceReport): string {
  const lines: string[] = [];
  const { summary, results } = compliance;

  lines.push(DIVIDER);
  lines.push("              LDA FLOOR PLAN COMPLIANCE REPORT");
  lines.push(DIVIDER);
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString().slice(0, 10)}`);
  lines.push("");
  lines.push("REGULATION");
  lines.push(REGULATION_NAME);
  lines.push(REGULATION_AMENDMENTS);
  lines.push("");

  lines.push(SUB_DIVIDER);
  lines.push("OVERALL RESULT");
  lines.push(SUB_DIVIDER);
  lines.push("");
  lines.push(`Status: ${summary.overall_status === "INCOMPLETE" ? "INCOMPLETE" : summary.overall_status}`);
  lines.push("");
  lines.push(`Rules Checked: ${summary.total_rules}`);
  lines.push(`Passed: ${summary.passed}`);
  lines.push(`Failed: ${summary.failed}`);
  lines.push(`Unknown: ${summary.unknown}`);
  lines.push(`Not Applicable: ${summary.not_applicable}`);
  lines.push("");

  lines.push(SUB_DIVIDER);
  lines.push("BUILDING INFORMATION");
  lines.push(SUB_DIVIDER);
  lines.push("");
  lines.push(`Type: ${analysis.building?.type ?? "Not available"}`);
  lines.push(`Floors: ${analysis.building?.number_of_floors ?? "Not available"}`);
  lines.push(`Building Dimensions: ${formatBuildingDimensions(analysis)}`);
  lines.push("");

  for (const section of SECTION_ORDER) {
    const sectionResults = results.filter((r) => RULE_CATEGORY_BY_ID[r.rule_id] === section.category);
    if (sectionResults.length === 0) continue;

    lines.push(SUB_DIVIDER);
    lines.push(section.title);
    lines.push(SUB_DIVIDER);
    lines.push("");
    for (const result of sectionResults) {
      lines.push(...formatResultLine(result));
    }
  }

  lines.push(SUB_DIVIDER);
  lines.push("FAILED RULES");
  lines.push(SUB_DIVIDER);
  lines.push("");
  const failedResults = results.filter((r) => r.status === "FAIL");
  if (failedResults.length === 0) {
    lines.push("No failed rules detected.");
  } else {
    for (const result of failedResults) {
      lines.push(`- ${result.rule_name}${result.affected_element ? ` (${result.affected_element})` : ""}: ${result.reason ?? "Requirement not met."}`);
    }
  }
  lines.push("");

  lines.push(SUB_DIVIDER);
  lines.push("UNKNOWN / INCOMPLETE RULES");
  lines.push(SUB_DIVIDER);
  lines.push("");
  const unknownResults = results.filter((r) => r.status === "UNKNOWN");
  if (unknownResults.length === 0) {
    lines.push("No unknown or incomplete rules.");
  } else {
    for (const result of unknownResults) {
      lines.push(`- ${result.rule_name}${result.affected_element ? ` (${result.affected_element})` : ""}: ${result.reason ?? "Insufficient information."}`);
    }
  }
  lines.push("");

  lines.push(SUB_DIVIDER);
  lines.push("IMPORTANT LIMITATIONS");
  lines.push(SUB_DIVIDER);
  lines.push("");
  lines.push("This prototype evaluates only the LDA requirements");
  lines.push("implemented in the current rule engine.");
  lines.push("");
  lines.push("Plot-size-dependent requirements such as:");
  lines.push("- FAR");
  lines.push("- ground coverage");
  lines.push("- setbacks");
  lines.push("- maximum height");
  lines.push("- maximum storeys");
  lines.push("- plot-dependent parking");
  lines.push("");
  lines.push("are NOT evaluated in this phase because plot/marla");
  lines.push("information has not yet been integrated.");
  lines.push("");
  lines.push("UNKNOWN does not mean the building violates the regulation.");
  lines.push("It means the available floor-plan information is insufficient");
  lines.push("to determine compliance.");
  lines.push("");

  lines.push(DIVIDER);
  lines.push("END OF REPORT");
  lines.push(DIVIDER);
  lines.push("");

  return lines.join("\n");
}

export function writeComplianceReport(analysis: FloorPlanAnalysis, compliance: ComplianceReport): void {
  const text = generateComplianceReportText(analysis, compliance);
  fs.writeFileSync(REPORT_PATH, text, "utf-8");
}
