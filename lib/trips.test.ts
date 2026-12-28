import { describe, expect, test } from "vitest";
import { findTrips, tripPeriod, type TripTxn } from "./trips";

const t = (date: string, category: string, description: string, amount: number): TripTxn => ({ date, category, description, amount });
const txns = [
  t("2026-02-09", "데이트", "곤지암리조트", 16),
  t("2026-02-16", "식비", "해누리 곤지암IC점", 5),
  t("2026-02-17", "여행", "(주)디앤오 곤지암리조트", 4),
  t("2026-02-26", "여행", "(주)진에어_온라인", 55),
  t("2026-04-12", "패션", "프리미엄아울렛이천점", 19), // 쇼핑만 한 날은 여행이 아니다
  t("2026-05-18", "구독", "CURSOR, AI POWERED IDE   +18314259504 US", 3),
  t("2026-06-10", "식비", "MUSASHI   FUKUOKA   JP", 5),
  t("2026-06-12", "여행", "YAWARAGINOSATO   OITA   JP", 23),
  t("2026-06-13", "문화", "BIC CAMERA   Tokyo   JP", 27),
  t("2026-07-08", "식비", "춘천집", 1),
  t("2026-10-30", "여행", "에스케이렌터카 (주)경주지점", 1),
  t("2026-10-31", "여행", "보문한우", 9),
  t("2026-11-01", "카페", "치키차카초코경주점", 1),
  t("2026-11-30", "여행", "대한항공", 320_000),
];

describe("findTrips", () => {
  const trips = findTrips(txns);

  test("예약과 현지 지출을 묶어 다녀온 여행을 찾는다", () => {
    expect(trips.filter((x) => !x.upcoming).map((x) => [x.place, x.start, x.end, x.amount])).toEqual([
      ["곤지암", "2026-02-16", "2026-02-17", 25],
      ["일본 후쿠오카·오이타", "2026-06-10", "2026-06-13", 110],
      ["경주", "2026-10-30", "2026-11-01", 11],
    ]);
  });

  test("다녀온 기록이 없는 예약은 따로 둔다", () => {
    expect(trips.filter((x) => x.upcoming).map((x) => [x.place, x.amount])).toEqual([["대한항공", 320_000]]);
  });

  test("오래된 예약은 다음 여행으로 보지 않는다", () => {
    expect(findTrips([t("2026-02-09", "여행", "펜션 예약", 380_000), t("2026-08-31", "식비", "김밥", 5_000)])).toEqual([]);
  });

  test("한 거래는 한 여행에만 들어간다", () => {
    const all = trips.flatMap((x) => x.txns);
    expect(new Set(all).size).toBe(all.length);
  });
});

test("tripPeriod", () => {
  expect(tripPeriod({ start: "2026-06-10", end: "2026-06-14" })).toBe("6월 10일~14일 · 4박 5일");
  expect(tripPeriod({ start: "2026-10-30", end: "2026-11-01" })).toBe("10월 30일~11월 1일 · 2박 3일");
  expect(tripPeriod({ start: "2026-06-27", end: "2026-06-27" })).toBe("6월 27일 · 당일");
});
