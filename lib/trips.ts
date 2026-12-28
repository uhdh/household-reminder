/** 여행을 찾는 데 쓰는 지출 한 건. description은 비공개 거래면 null. */
export type TripTxn = { date: string; amount: number; category: string; description: string | null };

export type Trip<T extends TripTxn = TripTxn> = {
  /** "일본 후쿠오카·오이타", "경주". upcoming이면 예약한 곳 이름 */
  place: string;
  start: string;
  end: string;
  /** 예약, 현지 숙소·식비·쇼핑까지 더한 돈 */
  amount: number;
  /** 예약만 하고 아직 다녀온 기록이 없는 여행 */
  upcoming: boolean;
  txns: T[];
};

const TRAVEL_CATEGORIES = new Set(["여행", "데이트"]);
const COUNTRIES: Record<string, string> = { JP: "일본", JPN: "일본", TW: "대만", TWN: "대만", VN: "베트남", VNM: "베트남", TH: "태국", THA: "태국", HK: "홍콩", HKG: "홍콩", PH: "필리핀", PHL: "필리핀", US: "미국", USA: "미국", SG: "싱가포르", SGP: "싱가포르", FR: "프랑스", FRA: "프랑스", IT: "이탈리아", ITA: "이탈리아", ES: "스페인", ESP: "스페인", GB: "영국", GBR: "영국" };
const CITIES: [RegExp, string][] = [
  [/FUKUOKA|HAKATA|TENJIN/i, "후쿠오카"], [/\bOITA|YUFUIN|BEPPU/i, "오이타"], [/OKINAWA|NAHA/i, "오키나와"],
  [/OSAKA/i, "오사카"], [/KYOTO/i, "교토"], [/SAPPORO|HOKKAIDO/i, "홋카이도"], [/NAGOYA/i, "나고야"],
];
/** 해외 가맹점이지만 집에서 결제하는 곳 */
const ONLINE_RE = /aliexpress|google|cursor|openai|anthropic|netflix|apple|online|dreamina|agoda|temu|shein/i;
const REGIONS = ["경주", "부산", "제주", "강릉", "속초", "양양", "여수", "전주", "곤지암", "이천", "태안", "대천", "춘천", "가평", "포항", "울산", "통영", "거제", "남해", "단양", "안동", "평창", "정선", "보령", "군산", "목포", "순천"];
const MAX_GAP_DAYS = 2;
const BOOKING_DAYS = 120;
const UPCOMING_MIN = 50_000;
/** 이보다 오래된 예약은 이미 다녀왔는데 현지 기록이 없는 것일 수 있어 '다음 여행'이라 하지 않는다 */
const UPCOMING_DAYS = 45;

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const total = (list: TripTxn[]) => list.reduce((s, t) => s + t.amount, 0);

function countryOf(t: TripTxn): string | null {
  const code = /\s([A-Z]{2,3})$/.exec(t.description ?? "")?.[1];
  return code && COUNTRIES[code] && !ONLINE_RE.test(t.description!) ? COUNTRIES[code] : null;
}
const regionOf = (t: TripTxn) => REGIONS.find((r) => t.description?.includes(r)) ?? null;

/** 날짜가 이어지는(이틀까지 비어도 됨) 거래끼리 묶는다. */
function cluster<T extends TripTxn>(list: T[]): T[][] {
  const out: T[][] = [];
  for (const t of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    const last = out[out.length - 1];
    if (last && dayNumber(t.date) - dayNumber(last[last.length - 1].date) <= MAX_GAP_DAYS) last.push(t);
    else out.push([t]);
  }
  return out;
}

/**
 * 카드 기록으로 여행을 추정한다. 해외는 현지 결제가 이어진 날, 국내는 지역 이름이 찍힌 결제가 이어지고
 * 그중 여행·데이트로 분류한 것이 있는 날을 한 여행으로 본다. 지역을 모르는 여행 결제(항공·숙소 예약)는
 * 그 뒤에 처음 간 여행에 붙인다. 카드를 안 쓴 날은 알 수 없어 기간은 대략이다.
 */
export function findTrips<T extends TripTxn>(txns: T[]): Trip<T>[] {
  const trips: Trip<T>[] = [];
  const used = new Set<T>();
  const push = (place: string, list: T[]) => {
    trips.push({ place, start: list[0].date, end: list[list.length - 1].date, amount: 0, upcoming: false, txns: [...list] });
    list.forEach((t) => used.add(t));
  };

  for (const list of cluster(txns.filter((t) => countryOf(t)))) {
    if (list.length < 2) continue;
    const country = countryOf(list[0])!;
    const cities = CITIES.filter(([re]) => list.some((t) => re.test(t.description!))).map(([, name]) => name);
    push([country, cities.join("·")].filter(Boolean).join(" "), list);
  }
  for (const region of REGIONS) {
    let bookings: T[] = [];
    const found = cluster(txns.filter((t) => !used.has(t) && regionOf(t) === region));
    found.forEach((list, i) => {
      if (!list.some((t) => TRAVEL_CATEGORIES.has(t.category))) return;
      // 여행 결제만 있고 곧 같은 곳에 간 기록이 있으면 예약이다.
      const next = found[i + 1];
      if (next && list.every((t) => TRAVEL_CATEGORIES.has(t.category)) && dayNumber(next[0].date) - dayNumber(list[0].date) <= BOOKING_DAYS) {
        bookings.push(...list);
        return;
      }
      push(region, list);
      trips[trips.length - 1].txns.push(...bookings);
      bookings.forEach((t) => used.add(t));
      bookings = [];
    });
  }
  trips.sort((a, b) => a.start.localeCompare(b.start));

  for (const t of txns) {
    if (used.has(t) || t.category !== "여행") continue;
    const trip = trips.find((x) => x.start <= t.date && t.date <= x.end) ?? trips.find((x) => x.start > t.date && dayNumber(x.start) - dayNumber(t.date) <= BOOKING_DAYS);
    if (trip) { trip.txns.push(t); used.add(t); }
  }
  const lastEnd = trips.reduce((max, x) => (x.end > max ? x.end : max), "");
  const latest = txns.reduce((max, t) => (t.date > max ? t.date : max), "");
  const upcoming = txns.filter((t) => !used.has(t) && t.category === "여행" && t.date > lastEnd && t.amount >= UPCOMING_MIN && dayNumber(latest) - dayNumber(t.date) <= UPCOMING_DAYS);
  if (upcoming.length > 0) {
    trips.push({ place: [...new Set(upcoming.map((t) => t.description ?? "비공개"))].join(", "), start: upcoming[0].date, end: upcoming[upcoming.length - 1].date, amount: 0, upcoming: true, txns: upcoming });
  }
  return trips.map((x) => ({ ...x, amount: total(x.txns) }));
}

/** "6월 10일~14일 · 4박 5일" / "6월 27일 · 당일" */
export function tripPeriod(trip: Pick<Trip, "start" | "end">): string {
  const [, sm, sd] = trip.start.split("-").map(Number);
  const [, em, ed] = trip.end.split("-").map(Number);
  const nights = dayNumber(trip.end) - dayNumber(trip.start);
  if (nights === 0) return `${sm}월 ${sd}일 · 당일`;
  return `${sm}월 ${sd}일~${em === sm ? "" : `${em}월 `}${ed}일 · ${nights}박 ${nights + 1}일`;
}
