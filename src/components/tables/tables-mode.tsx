"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useAnimationControls } from "framer-motion";
import {
  Check,
  Dices,
  Download,
  Eraser,
  Eye,
  EyeOff,
  ListOrdered,
  Loader2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { type ChartOrder } from "@/lib/chart-order";
import {
  ALL_VERBS,
  SP5_VERBS,
  SP6_VERBS,
  SUBJECTS,
  SUBJECT_KEYS,
  TENSE_ROWS,
  type RowKey,
  type SubjectKey,
} from "@/lib/conjugator/types";
import { cn } from "@/lib/utils";

import { buildRevealData, checkChart } from "./chart-check";
import { ConjugationChart } from "./conjugation-chart";
import { downloadChartSnapshot } from "./chart-snapshot";
import { SubjectPicker } from "./subject-picker";
import { VerbOfDay } from "./verb-of-day";
import {
  countMasteredRows,
  MASTERY_THRESHOLD,
  useCellMastery,
} from "./use-cell-mastery";
import type {
  AnswersMap,
  CellLang,
  LevelFilter,
  RevealData,
  VerdictsMap,
} from "./types";
import { VerbPicker } from "./verb-picker";
import { VerbProfile } from "./verb-profile";

const STORAGE_KEY = "tdv-tables";
const LEVEL_OPTIONS = ["all", 5, 6] as const;

function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
      {children}
    </p>
  );
}

interface PersistedState {
  verb: string;
  subject: SubjectKey;
  level: LevelFilter;
  order: ChartOrder;
  answers: AnswersMap;
}

interface TablesModeProps {
  /** hand a verb to Practice mode for a focused quiz ("quiz me") */
  onQuizVerb?: (verb: string) => void;
}

export default function TablesMode({ onQuizVerb }: TablesModeProps) {
  const { toast } = useToast();

  const [verb, setVerb] = useState("hablar");
  const [subject, setSubject] = useState<SubjectKey>("yo");
  const [level, setLevel] = useState<LevelFilter>("all");
  // chart layout — "quiz" matches the order of the in-class paper quizzes
  const [order, setOrder] = useState<ChartOrder>("app");
  const [answers, setAnswers] = useState<AnswersMap>({});
  const [verdicts, setVerdicts] = useState<VerdictsMap>({});
  const [revealMode, setRevealMode] = useState(false);
  const [checking, setChecking] = useState(false);
  // true while the PNG snapshot is being rendered (canvas is sync, the
  // blob round-trip is not — the button shows a spinner meanwhile)
  const [saving, setSaving] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // ── reveal mode: the reference chart, computed locally (the
  //    conjugation engine is pure shared code — no server)
  const revealData = useMemo<RevealData | null>(
    () => (revealMode ? buildRevealData(verb, subject) : null),
    [revealMode, verb, subject]
  );

  const checkPulse = useAnimationControls();

  // ── per-cell mastery (localStorage) ─────────────────────
  const { mastery, recordVerdicts } = useCellMastery();
  // rows with BOTH cells mastered for the current verb+subject
  const masteredRows = new Set<RowKey>();
  let masteredCount = 0;
  for (const row of TENSE_ROWS) {
    const es = mastery[`${verb}|${subject}|${row.key}|es`];
    const en = mastery[`${verb}|${subject}|${row.key}|en`];
    if (
      es &&
      en &&
      es.c >= MASTERY_THRESHOLD &&
      en.c >= MASTERY_THRESHOLD
    ) {
      masteredRows.add(row.key);
      masteredCount++;
    }
  }

  // ── hydrate persisted state ─────────────────────────────────
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<PersistedState>;
        if (
          typeof saved.verb === "string" &&
          ALL_VERBS.includes(saved.verb)
        ) {
          setVerb(saved.verb);
        }
        if (
          typeof saved.subject === "string" &&
          (SUBJECT_KEYS as string[]).includes(saved.subject)
        ) {
          setSubject(saved.subject as SubjectKey);
        }
        if (
          saved.level === "all" ||
          saved.level === 5 ||
          saved.level === 6
        ) {
          setLevel(saved.level);
        }
        if (saved.order === "app" || saved.order === "quiz") {
          setOrder(saved.order);
        }
        if (saved.answers && typeof saved.answers === "object") {
          const clean: AnswersMap = {};
          for (const row of TENSE_ROWS) {
            const cell = saved.answers[row.key];
            if (
              cell &&
              typeof cell === "object" &&
              typeof cell.es === "string" &&
              typeof cell.en === "string"
            ) {
              clean[row.key] = { es: cell.es, en: cell.en };
            }
          }
          setAnswers(clean);
        }
      }
    } catch {
      // corrupted payload — fall back to defaults
    }
    setHydrated(true);
  }, []);

  // ── persist state ───────────────────────────────────────────
  useEffect(() => {
    if (!hydrated) return;
    try {
      const state: PersistedState = { verb, subject, level, order, answers };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // storage unavailable — practice without persistence
    }
  }, [hydrated, verb, subject, level, order, answers]);

  // ── check answers ───────────────────────────────────────────
  const handleCheck = useCallback(() => {
    if (checking || revealMode) return;
    setChecking(true);
    try {
      // graded locally — the checker is pure, shared code
      const data = checkChart(verb, subject, answers);
      setVerdicts(data.verdicts ?? {});
      // fold the fresh verdicts into the mastery map
      recordVerdicts(
        verb,
        subject,
        Object.entries(data.verdicts ?? {}).flatMap(([row, cell]) => {
          const cells: {
            row: string;
            lang: string;
            correct: boolean;
            accentOnly?: boolean;
          }[] = [];
          if (cell?.es) {
            cells.push({
              row,
              lang: "es",
              correct: cell.es.correct,
              accentOnly: cell.es.accentOnly,
            });
          }
          if (cell?.en) {
            cells.push({
              row,
              lang: "en",
              correct: cell.en.correct,
            });
          }
          return cells;
        })
      );
      const correct = data.summary?.correctCells ?? 0;
      const total = data.summary?.totalCells ?? 0;
      const percent = total > 0 ? Math.round((correct / total) * 100) : 0;
      const TOTAL_CELLS = 46; // 23 forms × 2 languages
      if (total === TOTAL_CELLS && correct === total) {
        toast({
          title: "¡Perfecto!",
          description: "All 46 cells correct — bien hecho.",
        });
        void checkPulse.start({
          scale: [1, 1.06, 1],
          transition: { duration: 0.4, ease: "easeOut" },
        });
      } else if (total > 0 && correct === total) {
        toast({
          title: "Flawless so far",
          description: `${correct} / ${total} filled cells correct — ${percent}%. Fill all ${TOTAL_CELLS} for a perfect score.`,
        });
      } else {
        toast({
          title: "Chart checked",
          description: `${correct} / ${total} filled cells correct — ${percent}%`,
        });
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Something went wrong",
        description: "Your answers are safe — try checking again.",
      });
    } finally {
      setChecking(false);
    }
  }, [checking, revealMode, verb, subject, answers, toast, checkPulse, recordVerdicts]);

  // ── answer edits ────────────────────────────────────────────
  const handleAnswerChange = useCallback(
    (key: RowKey, lang: CellLang, value: string) => {
      setAnswers((prev) => ({
        ...prev,
        [key]: { es: prev[key]?.es ?? "", en: prev[key]?.en ?? "", [lang]: value },
      }));
      // editing a cell invalidates only that cell's verdict
      setVerdicts((prev) => {
        const cell = prev[key];
        if (!cell || !cell[lang]) return prev;
        const nextCell = { ...cell };
        delete nextCell[lang];
        const next = { ...prev };
        if (Object.keys(nextCell).length === 0) delete next[key];
        else next[key] = nextCell;
        return next;
      });
    },
    []
  );

  // ── selection changes (fresh chart → clear answers) ─────────
  const handleVerbChange = useCallback((next: string) => {
    setVerb(next);
    setAnswers({});
    setVerdicts({});
  }, []);

  const handleSubjectChange = useCallback(
    (next: SubjectKey) => {
      if (next === subject) return;
      setSubject(next);
      setAnswers({});
      setVerdicts({});
    },
    [subject]
  );

  const handleClear = useCallback(() => {
    setAnswers({});
    setVerdicts({});
  }, []);

  const handleRandom = useCallback(() => {
    const pool =
      level === "all" ? ALL_VERBS : level === 5 ? SP5_VERBS : SP6_VERBS;
    // don't re-pick the verb already on the chart
    const candidates = pool.filter((v) => v !== verb);
    const verbs = candidates.length > 0 ? candidates : pool;
    // mastery-aware pick: every verb × subject pair gets a weight of
    // (un-mastered rows + 1), so charts you've already mastered are
    // still possible but ~24× less likely than untouched ones. With
    // no mastery data every pair weighs the same → plain uniform.
    const rowKeys = TENSE_ROWS.map((r) => r.key);
    const pairs: { verb: string; subject: SubjectKey; weight: number }[] = [];
    for (const v of verbs) {
      for (const s of SUBJECTS) {
        const mastered = countMasteredRows(mastery, v, s.key, rowKeys);
        pairs.push({
          verb: v,
          subject: s.key,
          weight: rowKeys.length - mastered + 1,
        });
      }
    }
    const total = pairs.reduce((sum, p) => sum + p.weight, 0);
    let roll = Math.random() * total;
    let pick = pairs[pairs.length - 1];
    for (const p of pairs) {
      roll -= p.weight;
      if (roll <= 0) {
        pick = p;
        break;
      }
    }
    setVerb(pick.verb);
    setSubject(pick.subject);
    setAnswers({});
    setVerdicts({});
  }, [level, mastery, verb]);

  const handleRevealToggle = useCallback(() => {
    setRevealMode((prev) => !prev);
  }, []);

  const handleSnapshot = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = await downloadChartSnapshot({
        verb,
        subject,
        order,
        masteredRows,
      });
      toast({
        title: ok ? "chart saved" : "couldn't make the picture",
        description: ok
          ? `${verb} · ${subject} — answers included, in ${order} order`
          : "try again in a moment",
      });
    } finally {
      setSaving(false);
    }
  }, [saving, verb, subject, order, masteredRows, toast]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* ── verb of the day spotlight ── */}
      <VerbOfDay
        current={verb}
        onPick={handleVerbChange}
        onQuiz={(v) => onQuizVerb?.(v)}
      />

      {/* ── controls ── */}
      <Card className="bg-dotted gap-0 p-4 sm:p-6">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="flex min-w-[200px] flex-1 flex-col gap-2 sm:flex-none">
            <MicroLabel>verb</MicroLabel>
            <VerbPicker
              value={verb}
              level={level}
              onChange={handleVerbChange}
              subject={subject}
              mastery={mastery}
            />
          </div>

          <div className="flex flex-col gap-2">
            <MicroLabel>subject</MicroLabel>
            <SubjectPicker value={subject} onChange={handleSubjectChange} />
          </div>

          <div className="flex flex-col gap-2">
            <MicroLabel>level</MicroLabel>
            <div
              role="group"
              aria-label="Verb level filter"
              className="flex items-center gap-1 rounded-xl border bg-secondary/60 p-1"
            >
              {LEVEL_OPTIONS.map((option) => {
                const active = level === option;
                return (
                  <button
                    key={String(option)}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLevel(option)}
                    className={cn(
                      "inline-flex h-11 items-center rounded-lg px-3 font-mono text-xs outline-none transition-colors",
                      "focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      active
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    {option === "all" ? "all" : `sp ${option}`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Tooltip>
              <TooltipTrigger asChild>
                <motion.span
                  animate={checkPulse}
                  className="inline-flex rounded-xl"
                >
                  <Button
                    onClick={handleCheck}
                    disabled={checking || revealMode}
                    className="h-11 rounded-xl px-5 font-mono text-xs uppercase tracking-[0.14em]"
                  >
                    {checking ? (
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check className="size-4" aria-hidden="true" />
                    )}
                    check
                  </Button>
                </motion.span>
              </TooltipTrigger>
              <TooltipContent>
                Fill the chart, then check. Green = correct.
              </TooltipContent>
            </Tooltip>

            <Button
              variant="outline"
              onClick={handleClear}
              className="h-11 rounded-xl px-4 font-mono text-xs uppercase tracking-[0.14em]"
            >
              <Eraser className="size-4" aria-hidden="true" />
              clear
            </Button>

            <Button
              variant="outline"
              onClick={handleRevealToggle}
              aria-pressed={revealMode}
              className={cn(
                "h-11 rounded-xl px-4 font-mono text-xs uppercase tracking-[0.14em]",
                revealMode &&
                  "border-accent-foreground/30 bg-accent text-accent-foreground hover:bg-accent/80"
              )}
            >
              {revealMode ? (
                <EyeOff className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
              {revealMode ? "hide" : "reveal"}
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  onClick={() =>
                    setOrder((prev) => (prev === "app" ? "quiz" : "app"))
                  }
                  aria-pressed={order === "quiz"}
                  className={cn(
                    "h-11 rounded-xl px-4 font-mono text-xs uppercase tracking-[0.14em]",
                    order === "quiz" &&
                      "border-accent-foreground/30 bg-accent text-accent-foreground hover:bg-accent/80"
                  )}
                >
                  <ListOrdered className="size-4" aria-hidden="true" />
                  {order === "quiz" ? "quiz order" : "app order"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {order === "quiz"
                  ? "rows match the in-class quiz — click for the app order"
                  : "click to reorder the rows like the in-class quiz"}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  onClick={() => void handleSnapshot()}
                  disabled={saving}
                  className="h-11 rounded-xl px-4 font-mono text-xs uppercase tracking-[0.14em]"
                >
                  {saving ? (
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Download className="size-4" aria-hidden="true" />
                  )}
                  {saving ? "saving" : "png"}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                download a picture of this chart — all answers shown, in the
                current order
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  onClick={handleRandom}
                  className="h-11 rounded-xl px-4 font-mono text-xs uppercase tracking-[0.14em]"
                >
                  <Dices className="size-4" aria-hidden="true" />
                  random
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Weighted toward charts you haven't mastered yet.
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      </Card>

      {/* ── verb profile strip ── */}
      <VerbProfile verb={verb} />

      {/* ── the chart ── */}
      <ConjugationChart
        verb={verb}
        subject={subject}
        answers={answers}
        verdicts={verdicts}
        revealMode={revealMode}
        revealData={revealData}
        masteredRows={masteredRows}
        masteredCount={masteredCount}
        order={order}
        onAnswerChange={handleAnswerChange}
        onRequestCheck={handleCheck}
        onQuizVerb={onQuizVerb}
      />
    </div>
  );
}
