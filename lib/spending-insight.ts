/** 줄일 수 있는 지출 한 건(고정비는 빼고 넘긴다). description은 비공개 거래면 null. */
export type InsightTxn = { date: string; personId: string; amount: number; category: string; description: string | null };

export type SpendingGroup = {
  name: string;
  amount: number;
  monthly: number;
  count: number;
  /** 건강·경조사처럼 마음대로 줄이기 어려운 묶음은 false */
  easyToCut: boolean;
  places: { name: string; count: number; amount: number }[];
};
/** 한 가게에 쓴 돈의 합. date는 마지막으로 쓴 날 */
export type Splurge = { group: string; place: string; amount: number; count: number; date: string; personIds: string[] };
export type FoodTip = { title: string; now: string; action: string; yearlySaving: number };
export type SpendingInsight = { groups: SpendingGroup[]; splurges: Splurge[]; foodTips: FoodTip[] };

const UNKNOWN_PLACE = "상호가 안 나온 결제";
const PRIVATE_PLACE = "비공개";
const PLACES_PER_GROUP = 6;
const MAX_SPLURGES = 12;
const SPLURGE_MIN = 100_000;
const BIG_MEAL_MIN = 50_000;

/** 세부 분류를 생활에서 쓰는 말로 묶는다. 여기 없는 분류는 "분류가 필요한 돈"으로 간다. */
const GROUP_BY_CATEGORY: Record<string, string> = {
  식비: "외식", "술/유흥": "외식",
  카페: "카페·간식",
  식재료: "장보기",
  여행: "여행·나들이", 데이트: "여행·나들이", 렌트카: "여행·나들이",
  운동: "취미·운동", 취미: "취미·운동", 교육: "취미·운동",
  문화: "공연·문화",
  패션: "옷·미용", "패션/미용": "옷·미용", 미용: "옷·미용", 마사지: "옷·미용",
  온라인쇼핑: "쇼핑·생필품", 생필품: "쇼핑·생필품", 생활서비스: "쇼핑·생필품", 반려동물: "쇼핑·생필품", 육아: "쇼핑·생필품",
  병원: "건강", 영양제: "건강", 건강식품: "건강",
  선물: "선물·경조사", 경조사: "선물·경조사", 기부: "선물·경조사",
  자동차: "자동차·택시", 차량: "자동차·택시", 택시: "자동차·택시",
  구독: "구독",
};
const HARD_TO_CUT = new Set(["건강", "선물·경조사"]);
/** 병원 이름은 줄일 곳을 찾는 데 필요 없는 민감한 정보라 펼쳐 보여주지 않는다 */
const HIDE_PLACES = new Set(["건강"]);
/** 꼭 필요하지 않은데 크게 쓰기 쉬운 묶음 */
const SPLURGE_GROUPS = new Set(["외식", "여행·나들이", "취미·운동", "공연·문화", "옷·미용"]);
const DELIVERY_RE = /배달|배민|우아한형제들|쿠팡이츠|요기요|땡겨요/;

/** 결제대행사마다 다르게 찍히는 같은 가게를 하나로 모은다. */
const ALIASES: [RegExp, string][] = [
  [DELIVERY_RE, "배달앱"],
  [/놀유니버스|인터파크/, "놀유니버스(인터파크 티켓)"],
  [/예스이십사|예스24|yes24/i, "예스24"],
  [/스타벅스|에스씨케이컴퍼니/, "스타벅스"],
  [/코스트코/, "코스트코"],
  [/쿠팡/, "쿠팡"],
  [/엘지전자|LG전자/i, "LG전자"],
  [/올리브영/, "올리브영"],
  [/아이파크.*쇼핑센터/, "아이파크몰 고척"],
  [/BITSUKUKAMERA|BIC\s?CAMERA/i, "빅카메라(일본)"],
  [/MONBERU|MONTBELL/i, "몽벨(일본)"],
  [/드시모네/, "드시모네"],
  [/본우리집밥/, "본우리집밥"],
  [/꼬치의품격/, "꼬치의품격"],
  [/진성양꼬치/, "진성양꼬치"],
  [/(엠케이|mk).*볼링/i, "엠케이볼링"],
  [/NC구로|nc구로|NC신구로/, "NC백화점 구로"],
  [/아고다|agoda/i, "아고다"],
  [/오류항/, "오류항"],
  [/매머드/, "매머드커피"],
  [/투썸/, "투썸플레이스"],
];
const PAYMENT_ONLY_RE = /^(대표|간편결제|NHN\s?KCP|KCP|엔에이치엔케이씨피|이니시스|토스페이|네이버페이|카카오페이|삼성월렛|문화비|나이스|스마일페이|인터넷상거래|키오스크|출금 내역|송금 내역|입금 내역|ATM)/i;

/** 카드 명세의 상호를 읽을 수 있게 다듬는다. 결제대행사 이름만 있으면 가게를 알 수 없다고 표시한다. */
export function cleanPlace(description: string | null): string {
  if (description === null) return PRIVATE_PLACE;
  const alias = ALIASES.find(([re]) => re.test(description));
  if (alias) return alias[1];
  const text = description
    .replace(/\s{2,}.*$/, "") // 해외 결제는 상호 뒤에 빈칸을 두고 도시·국가가 붙는다
    .replace(/\(주\)|㈜|\(유\)|주식회사|유한회사/g, "")
    .replace(/_(이니시스|나이스|KCP|KICC|다날|스마트로|케이에스넷|TOSS).*$/i, "")
    .trim();
  return text === "" || PAYMENT_ONLY_RE.test(text) ? UNKNOWN_PLACE : text;
}

export function spendingGroup(t: Pick<InsightTxn, "category" | "description">): string {
  const group = GROUP_BY_CATEGORY[t.category] ?? "분류가 필요한 돈";
  return group === "외식" && DELIVERY_RE.test(t.description ?? "") ? "배달" : group;
}

const total = (list: { amount: number }[]) => list.reduce((s, t) => s + t.amount, 0);
const man = (won: number) => `${Math.round(won / 10_000).toLocaleString("ko-KR")}만원`;
/** 한 번에 쓴 돈처럼 작은 금액: 2.5만원 / 5,000원 */
const small = (won: number) => (won >= 10_000 ? `${Math.round(won / 1000) / 10}만원` : `${(Math.round(won / 100) * 100).toLocaleString("ko-KR")}원`);

function byPlace(list: InsightTxn[]) {
  const places = new Map<string, { count: number; amount: number }>();
  for (const t of list) {
    const p = places.get(cleanPlace(t.description)) ?? { count: 0, amount: 0 };
    places.set(cleanPlace(t.description), { count: p.count + 1, amount: p.amount + t.amount });
  }
  return [...places].map(([name, p]) => ({ name, ...p })).sort((a, b) => b.amount - a.amount);
}

/**
 * 꼭 필요하지 않은 묶음에서 돈이 많이 들어간 곳. 티켓·볼링처럼 여러 번 나눠 쓴 곳도 잡히게 가게별로 더한다.
 * 외식은 자주 가는 밥집이 아니라 한 번에 크게 쓴 것만 본다.
 */
function findSplurges(txns: InsightTxn[]): Splurge[] {
  const found = new Map<string, Splurge>();
  for (const t of txns) {
    const group = spendingGroup(t);
    const place = cleanPlace(t.description);
    if (!SPLURGE_GROUPS.has(group) || place === UNKNOWN_PLACE || place === PRIVATE_PLACE || (group === "외식" && t.amount < SPLURGE_MIN)) continue;
    const s = found.get(`${group}|${place}`);
    found.set(`${group}|${place}`, {
      group,
      place,
      amount: (s?.amount ?? 0) + t.amount,
      count: (s?.count ?? 0) + 1,
      date: s && s.date > t.date ? s.date : t.date,
      personIds: [...new Set([...(s?.personIds ?? []), t.personId])],
    });
  }
  return [...found.values()].filter((s) => s.amount >= SPLURGE_MIN).sort((a, b) => b.amount - a.amount).slice(0, MAX_SPLURGES);
}

/** 식비를 줄이는 방법을 실제 기록에서 뽑고, 1년에 얼마를 아끼는지로 줄 세운다. */
function foodTips(groups: Map<string, InsightTxn[]>, monthCount: number): FoodTip[] {
  const yearly = (won: number) => (won / monthCount) * 12;
  const perMonth = (n: number) => Math.max(1, Math.round(n / monthCount));
  const tips: FoodTip[] = [];
  const add = (tip: FoodTip) => { if (tip.yearlySaving >= 50_000) tips.push(tip); };

  const out = groups.get("외식") ?? [];
  const big = out.filter((t) => t.amount >= BIG_MEAL_MIN);
  if (big.length > 0) {
    add({ title: "비싼 외식 절반으로", now: `한 번에 5만원 넘는 외식 ${big.length}번, 모두 ${man(total(big))}`, action: "두 번 중 한 번은 집에서 먹거나 5만원 아래로 골라요.", yearlySaving: yearly(total(big)) / 2 });
  }
  const regular = byPlace(out.filter((t) => t.amount < BIG_MEAL_MIN)).find((p) => p.count >= monthCount && p.name !== UNKNOWN_PLACE && p.name !== PRIVATE_PLACE);
  if (regular) {
    add({ title: `${regular.name} 덜 가기`, now: `5만원 넘는 식사를 빼고 ${regular.count}번, 모두 ${man(regular.amount)} (한 번에 ${small(regular.amount / regular.count)})`, action: "가장 자주 가는 곳이에요. 절반만 도시락이나 집밥으로 바꿔요.", yearlySaving: yearly(regular.amount) / 2 });
  }
  const delivery = groups.get("배달") ?? [];
  if (delivery.length > 0) {
    add({ title: "배달 절반으로", now: `한 달에 ${perMonth(delivery.length)}번, 한 번에 ${small(total(delivery) / delivery.length)}`, action: "직접 가서 포장하면 배달비도 아껴요.", yearlySaving: yearly(total(delivery)) / 2 });
  }
  const cafe = groups.get("카페·간식") ?? [];
  if (cafe.length > 0) {
    add({ title: "카페 두 번에 한 번만", now: `한 달에 ${perMonth(cafe.length)}번, 한 번에 ${small(total(cafe) / cafe.length)}`, action: "텀블러나 회사 커피로 바꿔요.", yearlySaving: yearly(total(cafe)) / 2 });
  }
  const market = byPlace(groups.get("장보기") ?? [])[0];
  if (market && market.count > 1 && market.name !== UNKNOWN_PLACE) {
    add({ title: `${market.name} 장보기 20% 줄이기`, now: `${market.count}번, 한 번에 ${small(market.amount / market.count)}`, action: "살 것을 적어 가고, 있는 재료부터 먹어요.", yearlySaving: yearly(market.amount) * 0.2 });
  }
  return tips.sort((a, b) => b.yearlySaving - a.yearlySaving);
}

export function buildSpendingInsight(txns: InsightTxn[], monthCount: number): SpendingInsight {
  const byGroup = new Map<string, InsightTxn[]>();
  for (const t of txns) byGroup.set(spendingGroup(t), [...(byGroup.get(spendingGroup(t)) ?? []), t]);
  return {
    groups: [...byGroup]
      .map(([name, list]) => ({ name, amount: total(list), monthly: total(list) / monthCount, count: list.length, easyToCut: !HARD_TO_CUT.has(name), places: HIDE_PLACES.has(name) ? [] : byPlace(list).slice(0, PLACES_PER_GROUP) }))
      .sort((a, b) => b.amount - a.amount),
    splurges: findSplurges(txns),
    foodTips: foodTips(byGroup, monthCount),
  };
}
