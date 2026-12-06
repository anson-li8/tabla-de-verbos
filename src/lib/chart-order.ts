// ─────────────────────────────────────────────────────────────
// chart-order — display order for the fill-in conjugation chart.
//
// Two layouts:
//   "app"  — the canonical order (TENSE_ROWS), grouped
//            básicos → indicativo → perfectos → subjuntivo → imperativo
//   "quiz" — the in-class quiz order: simple and perfect
//            indicative tenses interleaved, then the subjunctive,
//            then the commands.
//
// Only presentation changes: the row keys, answers, grading and
// the per-cell mastery keys are identical in both orders.
// ─────────────────────────────────────────────────────────────

import {
  ROW_META,
  TENSE_ROWS,
  type RowGroup,
  type RowKey,
  type RowMeta,
} from "./conjugator/types";

export type ChartOrder = "app" | "quiz";

/** section header labels (es / en) for each row group */
export const GROUP_META: Record<RowGroup, { es: string; en: string }> = {
  base: { es: "los básicos", en: "the basics" },
  indicative: { es: "indicativo", en: "the indicative" },
  perfect: { es: "los perfectos", en: "the perfect tenses" },
  subjunctive: { es: "el subjuntivo", en: "the subjunctive" },
  imperative: { es: "el imperativo", en: "the imperative" },
};

/** the 23 chart rows in in-class quiz order */
export const QUIZ_ROW_ORDER: readonly RowKey[] = [
  // base forms
  "inf",
  "ger",
  "part",
  // indicative — simple and perfect interleaved, as on the paper quiz
  "pres",
  "imp",
  "pret",
  "pres_perf",
  "plu_perf",
  "fut",
  "fut_perf",
  "cond",
  "cond_perf",
  // subjunctive
  "pres_subj",
  "imp_subj",
  "pres_perf_subj",
  "plu_perf_subj",
  // commands
  "tu_pos",
  "tu_neg",
  "ud",
  "uds",
  "vos_pos",
  "vos_neg",
  "nos",
];

/**
 * Quiz-order row labels — the paper sheet words a handful of rows
 * differently. Anything not listed keeps its standard label, so
 * deleting an entry falls back to the app's wording.
 */
const QUIZ_LABELS: Partial<Record<RowKey, { es: string; en: string }>> = {
  part: { es: "participio pasado", en: "past participle" },
  pres_subj: { es: "presente del subjuntivo", en: "present subjunctive" },
  imp_subj: { es: "imperfecto del subj.", en: "imperfect subjunctive" },
  pres_perf_subj: {
    es: "presente perf. del subj.",
    en: "present perfect subj.",
  },
  plu_perf_subj: {
    es: "pluscuamperfecto del subj.",
    en: "pluperfect subj.",
  },
};

/**
 * Quiz order folds the perfect tenses into the indicative block —
 * on the paper quiz they sit between the simple tenses instead of
 * in their own section.
 */
const QUIZ_GROUP_OVERRIDES: Partial<Record<RowKey, RowGroup>> = {
  pres_perf: "indicative",
  plu_perf: "indicative",
  fut_perf: "indicative",
  cond_perf: "indicative",
};

/** a chart section: one row group and the rows it holds */
export interface ChartGroup {
  group: RowGroup;
  rows: RowMeta[];
}

/** rows in chart order, with that order's labels and grouping */
export function chartRows(order: ChartOrder): RowMeta[] {
  if (order === "app") return TENSE_ROWS;
  return QUIZ_ROW_ORDER.map((key) => {
    const meta = ROW_META[key];
    const label = QUIZ_LABELS[key];
    const group = QUIZ_GROUP_OVERRIDES[key];
    if (!label && !group) return meta;
    return {
      ...meta,
      labelEs: label?.es ?? meta.labelEs,
      labelEn: label?.en ?? meta.labelEn,
      group: group ?? meta.group,
    };
  });
}

/**
 * Rows split into consecutive same-group sections.
 * App order → the five canonical sections; quiz order → four
 * (perfects inside "indicativo").
 */
export function chartGroups(order: ChartOrder): ChartGroup[] {
  const out: ChartGroup[] = [];
  for (const row of chartRows(order)) {
    const last = out[out.length - 1];
    if (last && last.group === row.group) last.rows.push(row);
    else out.push({ group: row.group, rows: [row] });
  }
  return out;
}