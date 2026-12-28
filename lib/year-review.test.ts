import { describe, expect, test } from "vitest";
import { buildYearReview, planNextYear, type ReviewTxn } from "./year-review";

const pay = (date: string, amount: number, description = "급여"): ReviewTxn => ({ date, personId: "h", income: true, amount, category: "월급", description });
const spend = (date: string, amount: number, category = "식비"): ReviewTxn => ({ date, personId: "h", income: false, amount, category, description: "" });
const mm = (m: number) => String(m).padStart(2, "0");

// 1~11월 월급 500·지출 300, 2월 상여 1500, 6월 환급 200, 작년 12월 추가 급여 300
const txns: ReviewTxn[] = [
  ...Array.from({ length: 11 }, (_, i) => [pay(`2026-${mm(i + 1)}-25`, 500), spend(`2026-${mm(i + 1)}-10`, 300)]).flat(),
  pay("2026-02-06", 1500),
  { ...pay("2026-06-17", 200, "구로세무서"), category: "금융수입" },
  pay("2025-12-18", 300),
  pay("2025-12-24", 500),
  pay("2026-12-02", 9999), // 진행 중인 달은 쓰지 않는다
];

describe("buildYearReview", () => {
  const r = buildYearReview(txns, 2026, "2026-12-01")!;

  test("기록이 없는 12월만 예측하고 합계에 넣는다", () => {
    expect(r.actual).toEqual({ income: 500 * 11 + 1500 + 200, expense: 3300, monthCount: 11 });
    expect(r.months[11]).toEqual({ month: 12, income: 500, expense: 300, forecast: true });
    expect(r.months.filter((m) => m.forecast)).toHaveLength(1);
    expect(r.total).toEqual({ income: 7700, expense: 3600 });
  });

  test("상여는 따로, 작년 12월 추가 급여와 환급은 불확실한 돈으로 본다", () => {
    expect(r.recentIncome).toBe(500);
    expect(r.monthlyExpense).toBe(300);
    expect(r.bonus).toBe(1500);
    expect(r.uncertain).toBe(500);
  });

  test("중간부터 쓰기 시작한 해의 앞쪽 빈 달은 예측으로 채우지 않는다", () => {
    const late = buildYearReview(txns.filter((t) => t.date >= "2026-10-01"), 2026, "2026-12-01")!;
    expect(late.months.map((m) => m.income)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 500, 500, 500]);
  });

  test("매달 급여를 두 번 받는 집은 두 번째 급여도 평소 수입이다", () => {
    const twice = Array.from({ length: 6 }, (_, i) => [pay(`2026-${mm(i + 1)}-10`, 250), pay(`2026-${mm(i + 1)}-25`, 250), spend(`2026-${mm(i + 1)}-11`, 100)]).flat();
    const review = buildYearReview(twice, 2026, "2026-07-01")!;
    expect(review.recentIncome).toBe(500);
    expect(review.uncertain).toBe(0);
  });

  test("월급으로 분류된 소액 입금이 많아도 평소 월급을 상여로 잡지 않는다", () => {
    const small = Array.from({ length: 11 }, (_, i) => [pay(`2026-${mm(i + 1)}-03`, 10), pay(`2026-${mm(i + 1)}-04`, 20)]).flat();
    const review = buildYearReview([...txns, ...small], 2026, "2026-12-01")!;
    expect(review.bonus).toBe(1500);
    expect(review.recentIncome).toBe(530);
  });

  test("기록이 없으면 null", () => {
    expect(buildYearReview([], 2026, "2026-12-01")).toBeNull();
  });
});

describe("planNextYear", () => {
  // 월 지출 300 = 대출 200(고정) + 식비 100
  const split = txns.flatMap((t) => (t.income ? [t] : [{ ...t, amount: 200, category: "대출원리금" }, { ...t, amount: 100 }]));
  const r = buildYearReview(split, 2026, "2026-12-01", new Set(["대출원리금"]))!;

  test("고정비와 줄일 수 있는 지출을 나눈다", () => {
    expect(r.categories.map((c) => [c.name, c.monthly, c.fixed])).toEqual([["대출원리금", 200, true], ["식비", 100, false]]);
  });

  test("기본 + 줄인 지출 + 불확실한 돈 + 모자란 돈 = 목표", () => {
    const p = planNextYear(r, 5000, 20);
    expect(p).toMatchObject({ base: 500 * 12 + 1500 - 3600, fromCut: 240, fromUncertain: 500, gap: 360, monthlySetAside: 220 });
    expect(p.base + p.fromCut + p.fromUncertain + p.gap).toBe(5000);
  });

  test("지출만으로 채우려면 줄일 수 있는 돈의 몇 %인지", () => {
    expect(planNextYear(r, 5000, 0).cutPctNeeded).toBe(50); // 모자란 600 / 식비 1200
    expect(planNextYear(r, 10_000, 0).cutPctNeeded).toBeGreaterThan(100);
    expect(planNextYear(r, 1000, 0)).toMatchObject({ gap: 0, cutPctNeeded: 0 });
  });

  test("몇 달만 기록한 해도 지출을 12개월로 맞춘다", () => {
    const late = buildYearReview(txns.filter((t) => t.date >= "2026-10-01"), 2026, "2026-12-01")!;
    expect(planNextYear(late, 10_000, 0).base).toBe((500 - 300) * 12);
  });
});
