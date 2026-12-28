import { describe, expect, test } from "vitest";
import { buildInvestmentReview, type InvestmentSnapshot } from "./investment-review";

const item = (name: string, sector: string, value: number, cost: number) => ({ name, sector, value, cost });
const snaps: InvestmentSnapshot[] = [
  { personId: "h", date: "2026-07-31", items: [item("A", "반도체", 100, 100)] }, // 배우자 기록이 갖춰지기 전
  { personId: "h", date: "2026-08-31", items: [item("A", "반도체", 120, 100)] },
  { personId: "w", date: "2026-08-31", items: [item("B", "미국 지수", 110, 100)] },
  { personId: "h", date: "2026-12-01", items: [item("A", "반도체", 50, 0), item("C", "금", 10, 5)] },
  { personId: "w", date: "2026-12-01", items: [item(" A ", "반도체", 20, 150), item("B", "미국 지수", 120, 100)] },
];

describe("buildInvestmentReview", () => {
  const r = buildInvestmentReview(snaps, 2026)!;

  test("월초 업로드는 지난달 말로 보고, 모두의 기록이 있는 달부터 센다", () => {
    expect(r.points.map((p) => [p.month, Math.round(p.gainPct)])).toEqual([["2026-08", 15], ["2026-11", -22]]);
    expect(r).toMatchObject({ value: 200, cost: 255, gain: -55 });
  });

  test("원금이 한 계좌에 몰려 있어도 같은 상품끼리 합쳐 손익을 낸다", () => {
    expect(r.products.map((p) => [p.name, p.gain])).toEqual([["B", 20], ["C", 5], ["A", -80]]);
    expect(r.sectors.map((s) => s.name)).toEqual(["미국 지수", "금", "반도체"]);
  });

  test("그해 기록이 없으면 null", () => {
    expect(buildInvestmentReview(snaps, 2025)).toBeNull();
    expect(buildInvestmentReview([], 2026)).toBeNull();
  });
});
