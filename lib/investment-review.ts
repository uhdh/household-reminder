import { normalizeInvestmentProductName } from "@/lib/finance-parse/investment-utils";

/** 업로드 한 번에 남은 투자 상품들(원금을 아는 것만). date는 올린 날(YYYY-MM-DD, 한국 시간). */
export type InvestmentSnapshot = { personId: string; date: string; items: { name: string; sector: string; value: number; cost: number }[] };

type Result = { name: string; value: number; cost: number; gain: number; gainPct: number | null };

export type InvestmentReview = {
  /** 월말 수익률 흐름. month는 YYYY-MM */
  points: { month: string; value: number; cost: number; gainPct: number }[];
  value: number;
  cost: number;
  gain: number;
  gainPct: number;
  /** 손익이 큰 순(이익 → 손실) */
  sectors: Result[];
  products: Result[];
};

/** 월초(10일까지)에 올린 파일은 지난달 말 상태로 본다. */
function closingMonth(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (d > 10) return date.slice(0, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * 같은 상품을 여러 계좌에 나눠 들고 있으면 은행 자료가 원금을 한 줄에 몰아 적는다(나머지는 0).
 * 그래서 이름이 같은 상품은 가구 전체로 합친 뒤에 손익을 계산해야 한다.
 */
function group(items: InvestmentSnapshot["items"], keyOf: (i: InvestmentSnapshot["items"][number]) => string): Result[] {
  const sums = new Map<string, { value: number; cost: number }>();
  for (const i of items) {
    const s = sums.get(keyOf(i)) ?? { value: 0, cost: 0 };
    sums.set(keyOf(i), { value: s.value + i.value, cost: s.cost + i.cost });
  }
  return [...sums]
    .map(([name, s]) => ({ name, ...s, gain: s.value - s.cost, gainPct: s.cost > 0 ? ((s.value - s.cost) / s.cost) * 100 : null }))
    .sort((a, b) => b.gain - a.gain);
}

/** 그해 월말마다 사람별 마지막 업로드를 합쳐 수익률을 본다. 투자하는 사람 모두의 기록이 갖춰진 달부터 센다. */
export function buildInvestmentReview(snapshots: InvestmentSnapshot[], year: number): InvestmentReview | null {
  const mine = snapshots
    .filter((s) => s.items.length > 0 && closingMonth(s.date) <= `${year}-12`)
    .sort((a, b) => a.date.localeCompare(b.date));
  const people = new Set(mine.map((s) => s.personId));
  const months = [...new Set(mine.map((s) => closingMonth(s.date)))].sort();
  const latest = new Map<string, InvestmentSnapshot>();
  const points: InvestmentReview["points"] = [];
  for (const month of months) {
    for (const s of mine) if (closingMonth(s.date) === month) latest.set(s.personId, s);
    if (latest.size < people.size || !month.startsWith(`${year}-`)) continue;
    const items = [...latest.values()].flatMap((s) => s.items);
    const value = items.reduce((sum, i) => sum + i.value, 0);
    const cost = items.reduce((sum, i) => sum + i.cost, 0);
    if (cost > 0) points.push({ month, value, cost, gainPct: ((value - cost) / cost) * 100 });
  }
  const last = points[points.length - 1];
  if (!last) return null;
  const items = [...latest.values()].flatMap((s) => s.items);
  return {
    points,
    value: last.value,
    cost: last.cost,
    gain: last.value - last.cost,
    gainPct: last.gainPct,
    sectors: group(items, (i) => i.sector),
    products: group(items, (i) => normalizeInvestmentProductName(i.name)),
  };
}
