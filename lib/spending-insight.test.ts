import { describe, expect, test } from "vitest";
import { buildSpendingInsight, cleanPlace, spendingGroup, type InsightTxn } from "./spending-insight";
import { findTrips } from "./trips";

const t = (category: string, description: string | null, amount: number, date = "2026-03-01"): InsightTxn => ({ date, personId: "h", amount, category, description });

describe("cleanPlace", () => {
  test.each([
    ["놀유니버스티켓(문화비)_이니시스", "놀유니버스(인터파크 티켓)"],
    ["(주)우아한형제들_KCP", "배달앱"],
    ["TATSUSYO                 Tokyo        JP", "TATSUSYO"],
    ["(주)진에어_온라인", "진에어_온라인"],
    ["니콘내콘_나이스", "니콘내콘"],
    ["간편결제_에스에스지페이먼츠", "상호가 안 나온 결제"],
    ["삼성월렛머니", "상호가 안 나온 결제"],
  ])("%s → %s", (raw, expected) => expect(cleanPlace(raw)).toBe(expected));

  test("비공개 거래는 상호를 만들지 않는다", () => expect(cleanPlace(null)).toBe("비공개"));
});

test("식비에서 배달을 따로 떼고, 모르는 분류는 한곳에 모은다", () => {
  expect(spendingGroup({ category: "식비", description: "쿠팡이츠_KCP" })).toBe("배달");
  expect(spendingGroup({ category: "식비", description: "황제꽃소" })).toBe("외식");
  expect(spendingGroup({ category: "기타", description: "카카오페이" })).toBe("분류가 필요한 돈");
});

describe("buildSpendingInsight", () => {
  const txns = [
    t("문화", "놀유니버스티켓-문화비", 300_000), t("문화", "놀유니버스_KCP", 50_000),
    t("병원", "치과", 900_000),
    t("식비", "비싼집", 200_000), t("식비", "단골집", 10_000), t("식비", "단골집", 10_000),
    ...Array.from({ length: 4 }, () => t("식비", "배민", 50_000)),
  ];
  const r = buildSpendingInsight(txns, 2);

  test("묶음마다 같은 가게를 합치고, 묶음 합계가 전체와 같다", () => {
    expect(r.groups.find((g) => g.name === "공연·문화")).toMatchObject({ amount: 350_000, monthly: 175_000, places: [{ name: "놀유니버스(인터파크 티켓)", count: 2 }] });
    expect(r.groups.reduce((s, g) => s + g.amount, 0)).toBe(txns.reduce((s, x) => s + x.amount, 0));
    expect(r.groups.find((g) => g.name === "건강")?.easyToCut).toBe(false);
  });

  test("크게 쓴 것에는 병원비처럼 꼭 필요한 지출을 넣지 않는다", () => {
    expect(r.splurges.map((s) => [s.group, s.amount, s.when])).toEqual([["공연·문화", 350_000, "2번"], ["외식", 200_000, "3월 1일"]]);
    expect(r.splurges[0].items.map((i) => i.note)).toEqual(["놀유니버스티켓-문화비", "놀유니버스"]);
    expect(r.groups.find((g) => g.name === "건강")?.places).toEqual([]);
  });

  test("회사 점심은 외식에서 빼고 줄이라고 하지 않는다", () => {
    const lunch = Array.from({ length: 5 }, () => t("식비", "본우리집밥 한국공항점", 127_000));
    const x = buildSpendingInsight(lunch, 1);
    expect(x.groups.map((g) => [g.name, g.easyToCut])).toEqual([["회사 점심", false]]);
    expect(x.splurges).toEqual([]);
    expect(x.foodTips).toEqual([]);
  });

  test("여행은 현지 식비까지 한 건으로 묶고 다른 묶음에서 다시 세지 않는다", () => {
    const trip = [t("여행", "HOTEL   FUKUOKA   JP", 200_000, "2026-06-10"), t("문화", "BIC CAMERA   FUKUOKA   JP", 270_000, "2026-06-12")];
    const x = buildSpendingInsight(trip, 1, findTrips(trip));
    expect(x.splurges.map((s) => [s.place, s.when, s.amount])).toEqual([["일본 후쿠오카 여행", "6월 10일~12일 · 2박 3일", 470_000]]);
    expect(x.groups.find((g) => g.name === "여행·나들이")).toMatchObject({ note: "여행 1번", amount: 200_000, places: [{ name: "일본 후쿠오카 (6월 10일~12일 · 2박 3일)" }] });
  });

  test("식비 방법은 1년에 아끼는 돈이 큰 순서다", () => {
    expect(r.foodTips.map((x) => [x.title, x.yearlySaving])).toEqual([["비싼 외식 절반으로", 600_000], ["배달 절반으로", 600_000], ["단골집 덜 가기", 60_000]]);
  });
});
