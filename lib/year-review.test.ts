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
    expect(r.recent).toEqual({ income: 500, expense: 300 });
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
    expect(review.recent.income).toBe(500);
    expect(review.uncertain).toBe(0);
  });

  test("월급으로 분류된 소액 입금이 많아도 평소 월급을 상여로 잡지 않는다", () => {
    const small = Array.from({ length: 11 }, (_, i) => [pay(`2026-${mm(i + 1)}-03`, 10), pay(`2026-${mm(i + 1)}-04`, 20)]).flat();
    const review = buildYearReview([...txns, ...small], 2026, "2026-12-01")!;
    expect(review.bonus).toBe(1500);
    expect(review.recent.income).toBe(530);
  });

  test("기록이 없으면 null", () => {
    expect(buildYearReview([], 2026, "2026-12-01")).toBeNull();
  });
});

describe("planNextYear", () => {
  const r = buildYearReview(txns, 2026, "2026-12-01")!;

  test("기본 + 지출 상한 + 불확실한 돈 + 모자란 돈 = 목표", () => {
    const p = planNextYear(r, 10_000, 200);
    expect(p).toEqual({ base: 500 * 12 + 1500 - 3600, fromCap: 1200, fromUncertain: 500, gap: 4400, monthlySetAside: 300 });
    expect(p.base + p.fromCap + p.fromUncertain + p.gap).toBe(10_000);
  });

  test("몇 달만 기록한 해도 지출을 12개월로 맞춘다", () => {
    const late = buildYearReview(txns.filter((t) => t.date >= "2026-10-01"), 2026, "2026-12-01")!;
    expect(planNextYear(late, 10_000, 300)).toMatchObject({ base: (500 - 300) * 12, fromCap: 0 });
  });

  test("목표를 넘으면 모자란 돈은 0", () => {
    expect(planNextYear(r, 1000, 200).gap).toBe(0);
  });
});
