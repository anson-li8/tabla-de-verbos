// ─────────────────────────────────────────────────────────────
// chart-snapshot — renders a verb chart as a PNG picture.
//
// Same approach as practice/share-card.ts: draw everything on a
// canvas with the app's own fonts and palette, then hand the blob
// to the browser as a download. No image library, no server — it
// works offline in the PWA and always matches the chart on screen
// (same row order, same labels, same answers).
//
// The chart is rendered in "reference" form: every row shows the
// answers, whether or not reveal mode is on.
// ─────────────────────────────────────────────────────────────

import { buildRevealData } from "./chart-check";
import type { RevealData } from "./types";
import {
  chartGroups,
  GROUP_META,
  type ChartOrder,
} from "@/lib/chart-order";
import {
  SUBJECTS,
  verbGlosses,
  verbLevel,
  type RowKey,
  type SubjectKey,
} from "@/lib/conjugator/types";

export interface ChartSnapshotOptions {
  verb: string;
  subject: SubjectKey;
  /** share the chart's order, so the PNG matches the screen */
  order: ChartOrder;
  /** rows mastered for this verb+subject — marked with a ✓ */
  masteredRows?: Set<RowKey>;
}

/** one printed row: label + the Spanish and English answers */
export interface SnapshotRow {
  labelEs: string;
  labelEn: string;
  /** canonical Spanish form (punctuation and " - " alternates stripped) */
  spanish: string;
  /** extra accepted Spanish forms, e.g. "frito · freído" */
  spanishAlt: string;
  english: string;
  englishAlt: string;
  mastered: boolean;
}

export interface SnapshotSection {
  /** section header, e.g. "los básicos" */
  labelEs: string;
  labelEn: string;
  rows: SnapshotRow[];
}

// ── pure helpers (kept DOM-free so they can be unit-tested) ───

/** one clean answer form: drop " - " alternates and command punctuation */
export function cleanForm(form: string): string {
  return form
    .split(" - ")[0]
    .replace(/[¡!]/g, "")
    .trim();
}

/** filename-safe slug — reír → reir */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

/** "also:" line for a cell — up to two distinct alternates */
function alternates(forms: string[], primary: string): string {
  const seen = new Set([primary]);
  const out: string[] = [];
  for (const form of forms) {
    const clean = cleanForm(form);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length === 2) break;
  }
  return out.join(" · ");
}

/**
 * The whole snapshot model — sections in chart order with cleaned
 * answers. No DOM, no canvas: this is the part worth testing.
 */
export function buildSnapshotSections(
  data: RevealData,
  order: ChartOrder,
  masteredRows?: Set<RowKey>
): SnapshotSection[] {
  return chartGroups(order).map((group) => ({
    labelEs: GROUP_META[group.group].es,
    labelEn: GROUP_META[group.group].en,
    rows: group.rows.map((row) => {
      const cell = data[row.key];
      const spanishForms = cell?.spanish ?? [];
      const englishForms = cell?.english ?? [];
      const spanish = spanishForms.length ? cleanForm(spanishForms[0]) : "";
      const english = englishForms.length ? cleanForm(englishForms[0]) : "";
      return {
        labelEs: row.labelEs,
        labelEn: row.labelEn,
        spanish,
        spanishAlt: alternates(spanishForms, spanish),
        english,
        englishAlt: alternates(englishForms, english),
        mastered: masteredRows?.has(row.key) ?? false,
      };
    }),
  }));
}

// ── canvas rendering ──────────────────────────────────────────

const W = 1080;
const MARGIN = 44;
/** three columns: form label · español · english */
const COL = { es: 400, en: 724 } as const;
const LABEL_W = 260;
const ES_W = 300;
const EN_W = 280;
const ROW_H = 50;
const GROUP_H = 66;
const HEAD_Y = 372;

// palette (mirrors share-card — light paper, theme-independent)
const PAPER = "#f7f0e1";
const INK = "#2b2118";
const INK_MUTED = "rgba(43, 33, 24, 0.62)";
const INK_FAINT = "rgba(43, 33, 24, 0.3)";
const HAIRLINE = "rgba(43, 33, 24, 0.16)";
const BRICK = "#b03d2c";
const GREEN = "#5c8a4e";

/** resolve the app's next/font families for canvas use */
async function resolveFonts() {
  const cs = getComputedStyle(document.documentElement);
  const display = cs.getPropertyValue("--font-fraunces").trim() || "Georgia, serif";
  const mono = cs.getPropertyValue("--font-plex-mono").trim() || "monospace";
  try {
    await Promise.all([
      document.fonts.load(`600 italic 68px ${display}`),
      document.fonts.load(`500 26px ${display}`),
      document.fonts.load(`600 15px ${mono}`),
      document.fonts.load(`500 22px ${mono}`),
    ]);
    await document.fonts.ready;
  } catch {
    // best effort — fall back to system families
  }
  return { display, mono };
}

/** letterspaced mono label — canvas has no letter-spacing, so draw per char */
function monoSpaced(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  color: string,
  size: number,
  mono: string,
  align: "left" | "right" = "left"
) {
  const chars = [...text];
  const widths = chars.map((ch) => {
    ctx.font = `500 ${size}px "${mono}"`;
    return ctx.measureText(ch).width;
  });
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let cursor = align === "left" ? x : x - total;
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `500 ${size}px "${mono}"`;
  ctx.textBaseline = "middle";
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cursor, y);
    cursor += widths[i] + spacing;
  });
  ctx.restore();
}

/** fit text in a column — shrink, then ellipsis if it still overflows */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: (size: number) => string,
  base: number,
  min = 15
): string {
  if (!text) return "";
  ctx.font = font(base);
  if (ctx.measureText(text).width <= maxWidth) return text;
  let size = base;
  while (size > min) {
    size -= 1;
    ctx.font = font(size);
    if (ctx.measureText(text).width <= maxWidth) return text;
  }
  // still too wide — truncate with an ellipsis
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function paperBackground(ctx: CanvasRenderingContext2D, H: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(139, 116, 84, 0.16)";
  for (let y = 36; y < H; y += 36) {
    for (let x = 36 + ((y / 36) % 2) * 18; x < W; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function editorialFrame(ctx: CanvasRenderingContext2D, H: number) {
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(MARGIN, MARGIN, W - MARGIN * 2, H - MARGIN * 2);
  // corner ticks in brick
  ctx.strokeStyle = BRICK;
  ctx.lineWidth = 5;
  const tick = 26;
  const corners: [number, number, number, number][] = [
    [MARGIN, MARGIN, 1, 1],
    [W - MARGIN, MARGIN, -1, 1],
    [MARGIN, H - MARGIN, 1, -1],
    [W - MARGIN, H - MARGIN, -1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + sx * tick, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * tick);
    ctx.stroke();
  }
}

function hairline(ctx: CanvasRenderingContext2D, y: number, x1 = 80, x2 = W - 80) {
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
}

function drawChart(
  ctx: CanvasRenderingContext2D,
  d: ChartSnapshotOptions,
  sections: SnapshotSection[],
  fonts: { display: string; mono: string }
) {
  const { display, mono } = fonts;
  const subjectLabel = SUBJECTS.find((s) => s.key === d.subject)?.es ?? d.subject;

  paperBackground(ctx, snapshotHeight(sections));
  editorialFrame(ctx, snapshotHeight(sections));

  // ── masthead ──────────────────────────────────────────────
  monoSpaced(ctx, "EL CONJUGADOR", 80, 122, 10, INK, 26, mono);
  monoSpaced(ctx, "SPANISH VERB MASTERY", 80, 160, 5, INK_MUTED, 16, mono);

  // right-hand meta: subject + course level
  monoSpaced(ctx, subjectLabel.toUpperCase(), W - 80, 122, 6, BRICK, 22, mono, "right");
  monoSpaced(
    ctx,
    `ESPAÑOL ${verbLevel(d.verb)}`,
    W - 80,
    160,
    4,
    INK_MUTED,
    15,
    mono,
    "right"
  );

  // ── the verb ──────────────────────────────────────────────
  ctx.fillStyle = INK;
  ctx.font = `600 italic 74px "${display}"`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    fitText(ctx, d.verb, W - 320, (s) => `600 italic ${s}px "${display}"`, 74, 40),
    78,
    254
  );
  ctx.font = `500 19px "${mono}"`;
  ctx.fillStyle = INK_MUTED;
  ctx.fillText(verbGlosses(d.verb), 78, 292);

  // ── column headers ───────────────────────────────────────
  monoSpaced(ctx, "FORM", 78, HEAD_Y - 26, 8, INK_FAINT, 16, mono);
  monoSpaced(ctx, "ESPAÑOL", COL.es, HEAD_Y - 26, 8, INK_FAINT, 16, mono);
  monoSpaced(ctx, "ENGLISH", COL.en, HEAD_Y - 26, 8, INK_FAINT, 16, mono);
  hairline(ctx, HEAD_Y - 8, 78, W - 78);

  // ── sections + rows ──────────────────────────────────────
  let y = HEAD_Y + 10;
  for (const section of sections) {
    y += 18;
    monoSpaced(ctx, section.labelEs.toUpperCase(), 78, y + 14, 6, BRICK, 17, mono);
    monoSpaced(
      ctx,
      section.labelEn.toUpperCase(),
      W - 78,
      y + 14,
      5,
      INK_FAINT,
      13,
      mono,
      "right"
    );
    hairline(ctx, y + 32, 78, W - 78);
    y += GROUP_H - 22;

    for (const row of section.rows) {
      // ✓ for mastered rows, tucked left of the label
      if (row.mastered) {
        ctx.fillStyle = GREEN;
        ctx.font = `600 16px "${mono}"`;
        ctx.textBaseline = "middle";
        ctx.fillText("✓", 40, y + 8);
      }
      // label — Spanish name over the English gloss
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = INK;
      ctx.font = `500 23px "${display}"`;
      ctx.fillText(
        fitText(ctx, row.labelEs, LABEL_W, (s) => `500 ${s}px "${display}"`, 23, 15),
        78,
        y + 12
      );
      ctx.font = `italic 15px "${display}"`;
      ctx.fillStyle = INK_FAINT;
      ctx.fillText(
        fitText(ctx, row.labelEn, LABEL_W, (s) => `italic ${s}px "${display}"`, 15, 11),
        78,
        y + 32
      );
      // answers — Spanish in the display face, alternates in mono
      ctx.fillStyle = INK;
      ctx.font = `500 27px "${display}"`;
      ctx.fillText(
        fitText(ctx, row.spanish || "—", ES_W, (s) => `500 ${s}px "${display}"`, 27, 16),
        COL.es,
        y + 14
      );
      ctx.fillStyle = INK;
      ctx.font = `500 24px "${display}"`;
      ctx.fillText(
        fitText(ctx, row.english || "—", EN_W, (s) => `500 ${s}px "${display}"`, 24, 15),
        COL.en,
        y + 14
      );
      if (row.spanishAlt) {
        ctx.font = `500 13px "${mono}"`;
        ctx.fillStyle = INK_FAINT;
        ctx.fillText(
          fitText(ctx, `también: ${row.spanishAlt}`, ES_W, (s) => `500 ${s}px "${mono}"`, 13, 10),
          COL.es,
          y + 36
        );
      }
      if (row.englishAlt) {
        ctx.font = `500 13px "${mono}"`;
        ctx.fillStyle = INK_FAINT;
        ctx.fillText(
          fitText(ctx, `also: ${row.englishAlt}`, EN_W, (s) => `500 ${s}px "${mono}"`, 13, 10),
          COL.en,
          y + 36
        );
      }
      hairline(ctx, y + ROW_H - 6, 78, W - 78);
      y += ROW_H;
    }
  }

  // ── footer ───────────────────────────────────────────────
  const footerY = snapshotHeight(sections) - MARGIN - 34;
  hairline(ctx, footerY - 26, 78, W - 78);
  monoSpaced(
    ctx,
    d.order === "quiz" ? "IN-CLASS QUIZ ORDER" : "APP ORDER",
    78,
    footerY,
    6,
    INK_MUTED,
    16,
    mono
  );
  monoSpaced(ctx, "— ELCONJUGADOR —", W - 78, footerY, 6, INK_FAINT, 16, mono, "right");
}

/** canvas height for a section list — measured, never clipped */
export function snapshotHeight(sections: SnapshotSection[]): number {
  let h = HEAD_Y + 10;
  for (const section of sections) {
    h += 18 + (GROUP_H - 22) + section.rows.length * ROW_H;
  }
  return h + MARGIN + 40;
}



/** render the chart and trigger a PNG download; false on failure */
export async function downloadChartSnapshot(
  d: ChartSnapshotOptions
): Promise<boolean> {
  try {
    const data = buildRevealData(d.verb, d.subject);
    if (!data) return false;
    const sections = buildSnapshotSections(data, d.order, d.masteredRows);
    if (sections.length === 0) return false;

    const fonts = await resolveFonts();
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = snapshotHeight(sections);
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    drawChart(ctx, d, sections, fonts);

    return await new Promise<boolean>((resolve) => {
      try {
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(false);
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `tabla-${slugify(d.verb)}-${d.subject}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
          resolve(true);
        }, "image/png");
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}