import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import type { AppDb } from "@/lib/db";
import { budgetCategories, transactions } from "@/lib/finance-db";
import type { ParsedTransaction } from "@/lib/finance-parse/types";
import { CATCH_ALL_CATEGORY } from "@/lib/rederive-transactions";
import { computeIncluded, isTransferCandidate, suggestKeywordFromDescription } from "@/lib/spending-derive";

/**
 * 규칙(키워드·결제수단)·매핑·분류 이력으로도 분류되지 않은(미분류) 거래와, 기본 매핑이 뭉뚱그려 "기타"로 넣은
 * 거래(뱅크샐러드 미분류 지출 등)를 Claude에게 맡긴다.
 * 이 가구의 카테고리 목록과 이미 분류된 거래 예시를 함께 보내, 그 중 하나를 고르게 한다(확신이 없으면 미분류로 둔다).
 * ANTHROPIC_API_KEY가 없으면 아무것도 하지 않는다. 결과는 ai_classified=true로 저장되어 이후
 * rederiveTransactions가 규칙으로 미분류일 때 지우지 않고, 사용자가 직접 고치면 그 분류가 이긴다.
 */

const MODEL = "claude-sonnet-5-5";
// 한 번에 보내는 거래 수와, 한 번 실행에서 다루는 최대 거래 수(서버리스 함수 시간 안에 끝나도록).
const BATCH_SIZE = 100;
const MAX_ROWS_PER_RUN = 400;
const EXAMPLE_LIMIT = 80;
// "집계 제외"(자산수정): 내 계좌끼리 옮긴 돈·카드대금처럼 수입/지출이 아닌 돈의 이동.
const EXCLUDED_CATEGORY = "자산수정";
const UNSURE = "미분류";

/**
 * AI가 볼 거래: 미분류이거나, 아직 AI가 보지 않은 "기타". AI가 본 "기타"는 ai_classified=true가 되어
 * (더 맞는 카테고리를 못 찾았어도) 다시 보내지 않는다.
 */
function needsAiCondition() {
  return or(
    isNull(transactions.stdCategory),
    and(eq(transactions.stdCategory, CATCH_ALL_CATEGORY), eq(transactions.aiClassified, false))
  );
}

export type AiCandidate = {
  txnType: string;
  category: string | null;
  subcategory: string | null;
  description: string | null;
  amount: number;
  paymentMethod: string | null;
};

export type AiCategoryOption = { name: string; kind: string };

export type AiExample = { txnType: string; description: string; stdCategory: string };

/** 후보 거래 배열과 같은 순서로 카테고리(또는 확신이 없으면 null)를 돌려준다. */
export type AiClassifier = (
  candidates: AiCandidate[],
  categories: AiCategoryOption[],
  examples: AiExample[]
) => Promise<(string | null)[]>;

export function isAiClassifyEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const SYSTEM_PROMPT = `당신은 한국 가정의 가계부 거래를 분류합니다. 거래마다 이 가구의 카테고리 목록에서 정확히 하나를 고릅니다.

- 거래 정보: 유형(수입/지출/이체), 뱅크샐러드 원본 대분류·소분류(비어 있거나 "미분류"일 수 있음), 적요(가맹점·보낸 사람 등), 금액(음수는 나간 돈), 결제수단.
- 이 가구가 이미 분류한 거래 예시가 있으면 그 습관을 최우선으로 따릅니다(같은 가맹점·비슷한 적요).
- "${EXCLUDED_CATEGORY}"는 집계 제외입니다. 본인 계좌끼리 옮긴 돈, 카드대금 출금, 적금·투자 계좌로 옮긴 돈처럼 실제 수입·지출이 아닌 이체에만 씁니다.
- 급여·월급이 들어온 이체는 수입 카테고리(예: 월급)로 분류합니다.
- "${CATCH_ALL_CATEGORY}"는 다른 어떤 카테고리에도 맞지 않을 때만 고릅니다. 가맹점 이름으로 업종을 알 수 있으면(식당·카페→식비, 병원·약국→의료 등) 가장 가까운 카테고리를 고릅니다.
- 적요만으로 판단하기 어려운 거래(예: 사람 이름만 있는 이체)는 억지로 고르지 말고 "${UNSURE}"로 둡니다.`;

function buildSchema(names: string[]) {
  return {
    type: "object",
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          properties: {
            i: { type: "integer", description: "거래 번호" },
            category: { type: "string", enum: [...names, UNSURE] },
          },
          required: ["i", "category"],
          additionalProperties: false,
        },
      },
    },
    required: ["results"],
    additionalProperties: false,
  };
}

export const claudeClassifier: AiClassifier = async (candidates, categories, examples) => {
  const client = new Anthropic();
  const names = [...new Set([...categories.map((c) => c.name), EXCLUDED_CATEGORY])];
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // Claude Sonnet 5.5가 안전 분류기로 거절하면 서버에서 대체 모델로 다시 시도한다.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: buildSchema(names) } },
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          categories: [...categories, { name: EXCLUDED_CATEGORY, kind: "집계 제외" }],
          examples,
          transactions: candidates.map((c, i) => ({ i, ...c })),
        }),
      },
    ],
  });
  if (response.stop_reason !== "end_turn") {
    console.warn(`[ai-classify] 분류 응답이 끝나지 않음: ${response.stop_reason}`);
    return candidates.map(() => null);
  }
  const text = response.content.find((block) => block.type === "text");
  if (!text || text.type !== "text") return candidates.map(() => null);
  const parsed = JSON.parse(text.text) as { results: { i: number; category: string }[] };
  const out: (string | null)[] = candidates.map(() => null);
  for (const r of parsed.results) {
    if (r.i >= 0 && r.i < out.length && names.includes(r.category)) out[r.i] = r.category;
  }
  return out;
};

/**
 * 이 가구의 카테고리 목록과, 가맹점(적요)마다 한 건씩 뽑은 분류 예시(직접 고친 것 먼저). excludeMerchants에 든
 * 가맹점은 예시에서 뺀다(정확도 점검에서 정답을 예시로 흘리지 않기 위해).
 */
async function loadClassificationContext(db: AppDb, householdId: string, excludeMerchants?: Set<string>) {
  const [categoryRows, exampleRows] = await Promise.all([
    db
      .select({ name: budgetCategories.name, kind: budgetCategories.kind })
      .from(budgetCategories)
      .where(eq(budgetCategories.householdId, householdId)),
    db
      .select({
        txnType: transactions.txnType,
        description: transactions.description,
        stdCategory: transactions.stdCategory,
        categoryLocked: transactions.categoryLocked,
      })
      .from(transactions)
      .where(and(eq(transactions.householdId, householdId), isNotNull(transactions.stdCategory), isNotNull(transactions.description)))
      .orderBy(desc(transactions.categoryLocked), desc(transactions.txnDate))
      .limit(EXAMPLE_LIMIT * 10),
  ]);

  // 가맹점(적요)마다 한 건씩만 예시로 보낸다.
  const examples: AiExample[] = [];
  const seenMerchants = new Set<string>();
  for (const row of exampleRows) {
    const merchant = suggestKeywordFromDescription(row.description);
    if (!merchant || !row.stdCategory || seenMerchants.has(`${row.txnType}|${merchant}`)) continue;
    if (excludeMerchants?.has(merchant)) continue;
    // 매핑이 자동으로 넣은 "기타"는 습관이 아니므로 예시로 쓰지 않는다(직접 "기타"로 고친 것만 쓴다).
    if (row.stdCategory === CATCH_ALL_CATEGORY && !row.categoryLocked) continue;
    seenMerchants.add(`${row.txnType}|${merchant}`);
    examples.push({ txnType: row.txnType, description: merchant, stdCategory: row.stdCategory });
    if (examples.length >= EXAMPLE_LIMIT) break;
  }
  return { categoryRows, examples };
}

/** attempted: AI에 보낸 거래 수, classified: 카테고리가 실제로 바뀐 거래 수. */
export type AiClassifySummary = { attempted: number; classified: number; skipped?: "disabled" };

/**
 * 가구의 미분류(std_category null)·AI가 아직 보지 않은 "기타" 거래 중 직접 고치지 않은 것을 AI로 분류해 저장한다.
 * candidateFilter로 범위를 좁힌다(예: 방금 올린 업로드, 조회자가 볼 수 있는 행).
 * 실패해도 예외를 던지지 않고 0건으로 돌려준다 - 업로드 같은 본 작업을 막지 않기 위해서다.
 */
export async function classifyUncategorizedWithAi(
  db: AppDb,
  householdId: string,
  candidateFilter?: SQL,
  classifier: AiClassifier = claudeClassifier
): Promise<AiClassifySummary> {
  if (classifier === claudeClassifier && !isAiClassifyEnabled()) return { attempted: 0, classified: 0, skipped: "disabled" };

  const rows = await db
    .select({
      id: transactions.id,
      txnType: transactions.txnType,
      category: transactions.category,
      subcategory: transactions.subcategory,
      description: transactions.description,
      amount: transactions.amount,
      paymentMethod: transactions.paymentMethod,
      stdCategory: transactions.stdCategory,
      isInternalTransfer: transactions.isInternalTransfer,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.householdId, householdId),
        needsAiCondition(),
        eq(transactions.categoryLocked, false),
        eq(transactions.isInternalTransfer, false),
        candidateFilter
      )
    )
    .orderBy(desc(transactions.txnDate))
    .limit(MAX_ROWS_PER_RUN);
  if (rows.length === 0) return { attempted: 0, classified: 0 };

  const { categoryRows, examples } = await loadClassificationContext(db, householdId);
  if (categoryRows.length === 0) return { attempted: rows.length, classified: 0 };
  const allowed = new Set([...categoryRows.map((c) => c.name), EXCLUDED_CATEGORY]);

  const candidates: AiCandidate[] = rows.map((r) => ({
    txnType: r.txnType,
    category: r.category,
    subcategory: r.subcategory,
    description: r.description,
    amount: Number(r.amount),
    paymentMethod: r.paymentMethod,
  }));

  const batches: number[][] = [];
  for (let i = 0; i < rows.length; i += BATCH_SIZE) batches.push(rows.slice(i, i + BATCH_SIZE).map((_, j) => i + j));
  const predictions: (string | null)[] = rows.map(() => null);
  // 응답을 받은 거래(요청이 실패한 배치는 false - 다음에 다시 보낸다).
  const answered: boolean[] = rows.map(() => false);
  await Promise.all(
    batches.map(async (indexes) => {
      try {
        const result = await classifier(indexes.map((i) => candidates[i]), categoryRows, examples);
        indexes.forEach((rowIndex, j) => {
          predictions[rowIndex] = result[j] ?? null;
          answered[rowIndex] = true;
        });
      } catch (error) {
        console.error("[ai-classify] 분류 요청 실패", error);
      }
    })
  );

  // (카테고리, 집계 포함 여부)별로 묶어 한 번에 UPDATE한다.
  const buckets = new Map<string, { stdCategory: string; included: boolean; ids: string[] }>();
  // AI가 보고도 더 나은 카테고리를 못 찾은 "기타" - 카테고리는 그대로 두고 본 것으로만 표시한다.
  const reviewedCatchAllIds: string[] = [];
  rows.forEach((row, i) => {
    const predicted = predictions[i];
    const stdCategory = predicted && allowed.has(predicted) ? predicted : null;
    if (row.stdCategory === CATCH_ALL_CATEGORY && answered[i] && (stdCategory === null || stdCategory === CATCH_ALL_CATEGORY)) {
      reviewedCatchAllIds.push(row.id);
      return;
    }
    if (!stdCategory) return;
    const pseudo: ParsedTransaction = {
      txnDate: "1970-01-01",
      txnTime: null,
      txnType: row.txnType as ParsedTransaction["txnType"],
      category: row.category,
      subcategory: row.subcategory,
      description: row.description,
      amount: Number(row.amount),
      paymentMethod: row.paymentMethod,
    };
    const included = stdCategory !== EXCLUDED_CATEGORY && computeIncluded(pseudo, isTransferCandidate(pseudo), row.isInternalTransfer);
    const key = `${stdCategory}|${included}`;
    const bucket = buckets.get(key) ?? { stdCategory, included, ids: [] };
    bucket.ids.push(row.id);
    buckets.set(key, bucket);
  });

  let classified = 0;
  for (const bucket of buckets.values()) {
    await db
      .update(transactions)
      .set({ stdCategory: bucket.stdCategory, included: bucket.included, aiClassified: true })
      .where(
        and(
          eq(transactions.householdId, householdId),
          inArray(transactions.id, bucket.ids),
          // 그 사이 사용자가 직접 고쳤거나 규칙으로 분류된 거래는 건드리지 않는다.
          needsAiCondition(),
          eq(transactions.categoryLocked, false)
        )
      );
    classified += bucket.ids.length;
  }
  if (reviewedCatchAllIds.length > 0) {
    await db
      .update(transactions)
      .set({ aiClassified: true })
      .where(
        and(
          eq(transactions.householdId, householdId),
          inArray(transactions.id, reviewedCatchAllIds),
          eq(transactions.stdCategory, CATCH_ALL_CATEGORY),
          eq(transactions.categoryLocked, false)
        )
      );
  }
  return { attempted: rows.length, classified };
}

const EVAL_SAMPLE_SIZE = 60;

export type AiAccuracyReport = {
  total: number;
  correct: number;
  /** AI가 "미분류"(판단 보류)로 둔 수. 실제 분류에서는 그대로 남으므로 틀린 것과 따로 센다. */
  unsure: number;
  failed: boolean;
  mismatches: { description: string; amount: number; expected: string; predicted: string }[];
};

/**
 * AI 분류 정확도 점검(DB는 읽기만 한다). 사용자가 직접 고친(잠긴) 거래를 가맹점마다 한 건씩 최대 60건 골라
 * 정답(현재 분류)을 숨기고 AI에게 맡긴 뒤 비교한다. 같은 가맹점은 예시에서 빼서, AI가 처음 보는 가맹점을
 * 얼마나 맞히는지 잰다 - 실제로 AI가 맡는 거래(규칙·이력으로 못 잡은 것)와 같은 조건이다.
 */
export async function evaluateAiAccuracy(
  db: AppDb,
  householdId: string,
  candidateFilter?: SQL,
  classifier: AiClassifier = claudeClassifier
): Promise<AiAccuracyReport> {
  const empty: AiAccuracyReport = { total: 0, correct: 0, unsure: 0, failed: false, mismatches: [] };
  const lockedRows = await db
    .select({
      txnType: transactions.txnType,
      category: transactions.category,
      subcategory: transactions.subcategory,
      description: transactions.description,
      amount: transactions.amount,
      paymentMethod: transactions.paymentMethod,
      stdCategory: transactions.stdCategory,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.householdId, householdId),
        eq(transactions.categoryLocked, true),
        isNotNull(transactions.stdCategory),
        isNotNull(transactions.description),
        eq(transactions.isInternalTransfer, false),
        candidateFilter
      )
    )
    .orderBy(desc(transactions.txnDate))
    .limit(EVAL_SAMPLE_SIZE * 10);

  const sample: typeof lockedRows = [];
  const sampleMerchants = new Set<string>();
  for (const row of lockedRows) {
    const merchant = suggestKeywordFromDescription(row.description);
    if (!merchant || sampleMerchants.has(merchant)) continue;
    sampleMerchants.add(merchant);
    sample.push(row);
    if (sample.length >= EVAL_SAMPLE_SIZE) break;
  }
  if (sample.length === 0) return empty;

  const { categoryRows, examples } = await loadClassificationContext(db, householdId, sampleMerchants);
  const allowed = new Set([...categoryRows.map((c) => c.name), EXCLUDED_CATEGORY]);
  const graded = sample.filter((row) => allowed.has(row.stdCategory!));
  if (graded.length === 0) return empty;

  let predictions: (string | null)[];
  try {
    predictions = await classifier(
      graded.map((r) => ({
        txnType: r.txnType,
        category: r.category,
        subcategory: r.subcategory,
        description: r.description,
        amount: Number(r.amount),
        paymentMethod: r.paymentMethod,
      })),
      categoryRows,
      examples
    );
  } catch (error) {
    console.error("[ai-classify] 정확도 점검 요청 실패", error);
    return { ...empty, total: graded.length, failed: true };
  }

  const report: AiAccuracyReport = { ...empty, total: graded.length };
  graded.forEach((row, i) => {
    // 목록에 없는 답은 실제 분류에서도 버려지므로(미분류로 남음) 판단 보류로 센다.
    const raw = predictions[i] ?? null;
    const predicted = raw && allowed.has(raw) ? raw : null;
    if (predicted === row.stdCategory) report.correct++;
    else if (predicted === null) report.unsure++;
    else
      report.mismatches.push({
        description: row.description ?? "",
        amount: Number(row.amount),
        expected: row.stdCategory!,
        predicted,
      });
  });
  return report;
}
