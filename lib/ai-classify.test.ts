// classifyUncategorizedWithAi 검증(PGlite, 가짜 분류기): 미분류·직접 고치지 않은 거래만 AI에 보내고, 허용된
// 카테고리만 저장하며(ai_classified=true), 집계 제외(자산수정)는 included=false로 둔다. 이후 rederiveTransactions가
// 규칙으로 미분류일 때 AI 분류를 지우지 않고, 규칙이 생기면 규칙이 이기는지도 확인한다.
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq, sql } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { budgetCategories, categoryKeywordRules, categoryMappings, transactions } from "@/lib/finance-db";
import { classifyUncategorizedWithAi, evaluateAiAccuracy, type AiClassifier } from "./ai-classify";
import { rederiveTransactions } from "./rederive-transactions";

const HOUSEHOLD_ID = "00000000-0000-4000-8000-000000000001";
const UPLOAD_ID = "00000000-0000-0000-0000-000000000001";

async function setup() {
  const db = drizzle(new PGlite());
  await db.execute(sql`
    CREATE TABLE transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), household_id uuid NOT NULL, upload_id uuid NOT NULL, person_id text NOT NULL,
      txn_date date NOT NULL, txn_time time, txn_type text NOT NULL, category text, subcategory text, description text,
      amount numeric NOT NULL, payment_method text, std_category text, included boolean NOT NULL DEFAULT true,
      is_internal_transfer boolean NOT NULL DEFAULT false, beneficiary text NOT NULL, category_locked boolean NOT NULL DEFAULT false,
      is_private boolean NOT NULL DEFAULT false, ai_classified boolean NOT NULL DEFAULT false
    )`);
  await db.execute(sql`
    CREATE TABLE budget_categories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), household_id uuid NOT NULL, name text NOT NULL, kind text NOT NULL,
      sort_order numeric NOT NULL DEFAULT 0, monthly_budget numeric, UNIQUE (household_id, name)
    )`);
  for (const table of ["category_mappings (txn_type text, raw_category text, raw_subcategory text, std_category text)",
    "category_rules (txn_type text, payment_method text, std_category text)"]) {
    await db.execute(sql.raw(`CREATE TABLE ${table.replace("(", "(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), household_id uuid NOT NULL, ")}`));
  }
  await db.execute(sql`
    CREATE TABLE category_keyword_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), household_id uuid NOT NULL, txn_type text NOT NULL, keyword text NOT NULL,
      std_category text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (household_id, keyword)
    )`);
  await db.insert(budgetCategories).values(
    ["관리비", "월급", "식비", "기타"].map((name) => ({ householdId: HOUSEHOLD_ID, name, kind: name === "월급" ? "고정수입" : "변동비" }))
  );
  return db;
}

function txnRow(overrides: Partial<typeof transactions.$inferInsert>) {
  return {
    householdId: HOUSEHOLD_ID,
    uploadId: UPLOAD_ID,
    personId: "wife",
    txnDate: "2026-09-22",
    txnType: "지출",
    category: "주거/통신",
    subcategory: "미분류",
    description: "아파트관리비",
    amount: "-250000",
    stdCategory: null,
    beneficiary: "wife",
    ...overrides,
  };
}

// 적요로 정답을 고르는 가짜 분류기. 보낸 거래 적요도 기록한다.
function fakeClassifier(sent: string[]): AiClassifier {
  const answers: Record<string, string> = { 아파트관리비: "관리비", 동네김밥: "식비", 이상한가게: "기타", 서울우유1: "월급", 웰컴저축은행: "자산수정", 모르는사람: "없는카테고리" };
  return async (candidates) => {
    sent.push(...candidates.map((c) => c.description ?? ""));
    return candidates.map((c) => answers[c.description ?? ""] ?? null);
  };
}

describe("classifyUncategorizedWithAi", () => {
  test("미분류·직접 고치지 않은 거래만 보내고, 허용된 카테고리만 AI 분류로 저장한다", async () => {
    const db = await setup();
    await db.insert(transactions).values([
      txnRow({}),
      txnRow({ txnType: "이체", category: "저축", description: "서울우유1", amount: "3000000" }),
      txnRow({ txnType: "이체", category: "미분류", description: "웰컴저축은행", amount: "-500000" }),
      txnRow({ description: "모르는사람" }),
      txnRow({ description: "이미분류", stdCategory: "식비" }),
      txnRow({ description: "직접고친것", categoryLocked: true }),
    ]);
    const sent: string[] = [];
    const summary = await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, fakeClassifier(sent));

    expect(sent.sort()).toEqual(["모르는사람", "서울우유1", "아파트관리비", "웰컴저축은행"]);
    expect(summary).toEqual({ attempted: 4, classified: 3 });
    const rows = await db.select().from(transactions);
    const byDesc = Object.fromEntries(rows.map((r) => [r.description, r]));
    expect(byDesc["아파트관리비"]).toMatchObject({ stdCategory: "관리비", aiClassified: true, included: true });
    expect(byDesc["서울우유1"]).toMatchObject({ stdCategory: "월급", aiClassified: true, included: true });
    expect(byDesc["웰컴저축은행"]).toMatchObject({ stdCategory: "자산수정", aiClassified: true, included: false });
    expect(byDesc["모르는사람"]).toMatchObject({ stdCategory: null, aiClassified: false });
    expect(byDesc["직접고친것"]).toMatchObject({ stdCategory: null, aiClassified: false });
  });

  test("분류기가 실패해도 예외 없이 0건", async () => {
    const db = await setup();
    await db.insert(transactions).values([txnRow({})]);
    const failing: AiClassifier = async () => {
      throw new Error("network");
    };
    expect(await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, failing)).toEqual({ attempted: 1, classified: 0 });
  });

  test("다시 분류해도 규칙이 없으면 AI 분류를 지우지 않고, 규칙이 생기면 규칙이 이긴다", async () => {
    const db = await setup();
    await db.insert(transactions).values([txnRow({})]);
    await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, fakeClassifier([]));

    await rederiveTransactions(db, HOUSEHOLD_ID);
    let [row] = await db.select().from(transactions);
    expect(row).toMatchObject({ stdCategory: "관리비", aiClassified: true });

    await db.insert(categoryKeywordRules).values({ householdId: HOUSEHOLD_ID, txnType: "지출", keyword: "관리비", stdCategory: "식비" });
    await rederiveTransactions(db, HOUSEHOLD_ID);
    [row] = await db.select().from(transactions).where(eq(transactions.description, "아파트관리비"));
    expect(row).toMatchObject({ stdCategory: "식비", aiClassified: false });
  });
  test("매핑이 넣은 \"기타\"도 한 번 보내고, 더 나은 카테고리를 못 찾으면 기타로 둔 채 다시 보내지 않는다", async () => {
    const db = await setup();
    await db.insert(transactions).values([
      txnRow({ category: "미분류", description: "동네김밥", stdCategory: "기타" }),
      txnRow({ category: "미분류", description: "이상한가게", stdCategory: "기타" }),
      txnRow({ category: "미분류", description: "알수없음", stdCategory: "기타" }),
      txnRow({ description: "직접기타", stdCategory: "기타", categoryLocked: true }),
    ]);
    const sent: string[] = [];
    expect(await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, fakeClassifier(sent))).toEqual({ attempted: 3, classified: 1 });
    expect(sent.sort()).toEqual(["동네김밥", "알수없음", "이상한가게"]);
    const byDesc = Object.fromEntries((await db.select().from(transactions)).map((r) => [r.description, r]));
    expect(byDesc["동네김밥"]).toMatchObject({ stdCategory: "식비", aiClassified: true });
    expect(byDesc["이상한가게"]).toMatchObject({ stdCategory: "기타", aiClassified: true });
    expect(byDesc["알수없음"]).toMatchObject({ stdCategory: "기타", aiClassified: true });
    expect(byDesc["직접기타"]).toMatchObject({ stdCategory: "기타", aiClassified: false });

    // 두 번째 실행: 이미 본 "기타"는 다시 보내지 않는다.
    const again: string[] = [];
    expect(await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, fakeClassifier(again))).toEqual({ attempted: 0, classified: 0 });
    expect(again).toEqual([]);
  });

  test("요청이 실패한 \"기타\"는 본 것으로 표시하지 않아 다음에 다시 보낸다", async () => {
    const db = await setup();
    await db.insert(transactions).values([txnRow({ description: "동네김밥", stdCategory: "기타" })]);
    const failing: AiClassifier = async () => {
      throw new Error("network");
    };
    await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, failing);
    const [row] = await db.select().from(transactions);
    expect(row).toMatchObject({ stdCategory: "기타", aiClassified: false });
  });

  test("매핑 규칙이 \"기타\"만 내면 AI 분류가 남고, 구체적인 규칙이 생기면 규칙이 이긴다", async () => {
    const db = await setup();
    await db.insert(categoryMappings).values({ householdId: HOUSEHOLD_ID, txnType: "지출", rawCategory: "미분류", rawSubcategory: "미분류", stdCategory: "기타" });
    await db.insert(transactions).values([txnRow({ category: "미분류", description: "동네김밥", stdCategory: "기타" })]);
    await classifyUncategorizedWithAi(db, HOUSEHOLD_ID, undefined, fakeClassifier([]));

    await rederiveTransactions(db, HOUSEHOLD_ID);
    let [row] = await db.select().from(transactions);
    expect(row).toMatchObject({ stdCategory: "식비", aiClassified: true });

    await db.insert(categoryKeywordRules).values({ householdId: HOUSEHOLD_ID, txnType: "지출", keyword: "김밥", stdCategory: "관리비" });
    await rederiveTransactions(db, HOUSEHOLD_ID);
    [row] = await db.select().from(transactions);
    expect(row).toMatchObject({ stdCategory: "관리비", aiClassified: false });
  });
});

describe("evaluateAiAccuracy", () => {
  test("직접 고친 거래를 가맹점마다 한 건씩 채점하고, 같은 가맹점은 예시에서 빼며, DB는 바꾸지 않는다", async () => {
    const db = await setup();
    await db.insert(transactions).values([
      txnRow({ description: "아파트관리비", stdCategory: "관리비", categoryLocked: true }),
      txnRow({ description: "아파트관리비", stdCategory: "관리비", categoryLocked: true, txnDate: "2026-08-22" }),
      txnRow({ description: "동네김밥", stdCategory: "관리비", categoryLocked: true }),
      txnRow({ description: "모르는사람", stdCategory: "식비", categoryLocked: true }),
      txnRow({ description: "자동분류", stdCategory: "식비" }),
    ]);
    const before = await db.select().from(transactions);
    let exampleMerchants: string[] = [];
    const classifier: AiClassifier = async (candidates, categories, examples) => {
      exampleMerchants = examples.map((e) => e.description);
      return fakeClassifier([])(candidates, categories, examples);
    };
    const report = await evaluateAiAccuracy(db, HOUSEHOLD_ID, undefined, classifier);

    expect(report).toMatchObject({ total: 3, correct: 1, unsure: 1, failed: false });
    expect(report.mismatches).toEqual([{ description: "동네김밥", amount: -250000, expected: "관리비", predicted: "식비" }]);
    expect(exampleMerchants).toEqual(["자동분류"]);
    expect(await db.select().from(transactions)).toEqual(before);
  });

  test("요청이 실패하면 failed", async () => {
    const db = await setup();
    await db.insert(transactions).values([txnRow({ stdCategory: "관리비", categoryLocked: true })]);
    const failing: AiClassifier = async () => {
      throw new Error("network");
    };
    expect(await evaluateAiAccuracy(db, HOUSEHOLD_ID, undefined, failing)).toMatchObject({ total: 1, failed: true });
  });
});
