/** 집계에 들어가는 거래 한 건(집계 제외·중복은 호출하는 쪽에서 이미 뺀 것). amount는 항상 양수(원). */
export type ReviewTxn = { date: string; personId: string; income: boolean; amount: number; category: string; description: string };

export type ReviewMonth = { month: number; income: number; expense: number; forecast: boolean };

export type YearReview = {
  year: number;
  months: ReviewMonth[];
  /** 실제 기록만 더한 값 */
  actual: { income: number; expense: number; monthCount: number };
  /** 예측한 달까지 더한 한 해 값 */
  total: { income: number; expense: number };
  /** 기록한 달의 월평균 지출 */
  monthlyExpense: number;
  /** 최근 4개월 평균 수입(상여·추가 급여·환급은 뺀 평소 수입) */
  recentIncome: number;
  /** 올해 들어온 큰 상여 */
  bonus: number;
  /** 다시 들어온다는 보장이 없는 돈: 한 달에 두 번째로 들어온 급여와 세금 환급 */
  uncertain: number;
  /** 많이 쓴 순. fixed는 대출·관리비처럼 마음대로 못 줄이는 지출 */
  categories: { name: string; amount: number; monthly: number; fixed: boolean }[];
  incomeByPerson: { personId: string; amount: number }[];
};

const SALARY = new Set(["월급", "보너스"]);
const REFUND_RE = /세무서|국세|지방소득|환급/;
const RECENT_MONTHS = 4;

const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * 평소 월수입에 섞이면 안 되는 수입을 골라낸다.
 * 평소 급여는 달마다 가장 큰 급여의 중앙값이다(월급으로 분류된 소액 입금에 흔들리지 않게).
 * bonus: 평소 급여의 2.5배가 넘는 급여. extra: 같은 달에 한 번 더 들어온 급여(평소의 절반 이상).
 * 급여를 매달 나눠 받는 집은 extra가 1년에 4번 이상 잡히므로 그때는 평소 수입으로 본다.
 */
function findIrregularIncome(txns: ReviewTxn[], year: number) {
  const bonus = new Set<ReviewTxn>();
  const extra = new Set<ReviewTxn>();
  const refund = new Set(txns.filter((t) => t.income && !SALARY.has(t.category) && REFUND_RE.test(t.description)));
  const salary = txns.filter((t) => t.income && SALARY.has(t.category));
  for (const person of new Set(salary.map((t) => t.personId))) {
    const mine = salary.filter((t) => t.personId === person);
    const monthlyMax = new Map<string, number>();
    for (const t of mine) if (t.date.startsWith(`${year}-`)) monthlyMax.set(t.date.slice(0, 7), Math.max(monthlyMax.get(t.date.slice(0, 7)) ?? 0, t.amount));
    const usual = median([...monthlyMax.values()]);
    if (usual <= 0) continue;
    const byMonth = new Map<string, ReviewTxn[]>();
    for (const t of mine) {
      if (t.amount > usual * 2.5) bonus.add(t);
      else byMonth.set(t.date.slice(0, 7), [...(byMonth.get(t.date.slice(0, 7)) ?? []), t]);
    }
    const seconds = [...byMonth.values()].flatMap((list) => list.sort((a, b) => b.amount - a.amount).slice(1).filter((t) => t.amount >= usual * 0.5));
    if (seconds.length <= 3) seconds.forEach((t) => extra.add(t));
  }
  return { bonus, extra, refund };
}

/**
 * 한 해 결산. txns에는 그해와 전년도 거래를 넣고, 진행 중인 달(monthStart 이후)은 쓰지 않는다.
 * 마지막 기록 뒤의 달은 수입은 최근 평균, 지출은 그해 월평균으로 채운다. 기록이 없으면 null.
 */
export function buildYearReview(txns: ReviewTxn[], year: number, monthStart: string, fixedCategories: ReadonlySet<string> = new Set()): YearReview | null {
  const done = txns.filter((t) => t.date < monthStart && t.date < `${year + 1}-01-01`);
  const mine = done.filter((t) => t.date.startsWith(`${year}-`));
  if (mine.length === 0) return null;

  const { bonus, extra, refund } = findIrregularIncome(done, year);
  const irregular = (t: ReviewTxn) => bonus.has(t) || extra.has(t) || refund.has(t);
  const recorded = [...new Set(done.map((t) => t.date.slice(0, 7)))].sort().slice(-RECENT_MONTHS);
  const recentIncome = sum(done.filter((t) => t.income && !irregular(t) && recorded.includes(t.date.slice(0, 7))).map((t) => t.amount)) / recorded.length;

  const monthNumbers = [...new Set(mine.map((t) => Number(t.date.slice(5, 7))))].sort((a, b) => a - b);
  const income = sum(mine.filter((t) => t.income).map((t) => t.amount));
  const expense = sum(mine.filter((t) => !t.income).map((t) => t.amount));
  const monthlyExpense = expense / monthNumbers.length;
  const last = monthNumbers[monthNumbers.length - 1];
  const months = Array.from({ length: 12 }, (_, i): ReviewMonth => {
    const month = i + 1;
    if (month > last) return { month, income: recentIncome, expense: monthlyExpense, forecast: true };
    const rows = mine.filter((t) => Number(t.date.slice(5, 7)) === month);
    return { month, income: sum(rows.filter((t) => t.income).map((t) => t.amount)), expense: sum(rows.filter((t) => !t.income).map((t) => t.amount)), forecast: false };
  });

  // 아직 안 온 달의 추가 급여는 작년 같은 달을 참고한다(작년에만 있던 큰 목돈은 이직·퇴직일 수 있어 기대하지 않는다).
  const expectedAgain = (t: ReviewTxn) => t.date.startsWith(`${year}-`) || (t.date.startsWith(`${year - 1}-`) && Number(t.date.slice(5, 7)) > last);
  const byCategory = new Map<string, number>();
  for (const t of mine) if (!t.income) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.amount);
  const byPerson = new Map<string, number>();
  for (const t of mine) if (t.income) byPerson.set(t.personId, (byPerson.get(t.personId) ?? 0) + t.amount);

  return {
    year,
    months,
    actual: { income, expense, monthCount: monthNumbers.length },
    total: { income: sum(months.map((m) => m.income)), expense: sum(months.map((m) => m.expense)) },
    monthlyExpense,
    recentIncome,
    bonus: sum([...bonus].filter((t) => t.date.startsWith(`${year}-`)).map((t) => t.amount)),
    uncertain: sum([...extra].filter(expectedAgain).map((t) => t.amount)) + sum([...refund].filter((t) => t.date.startsWith(`${year}-`)).map((t) => t.amount)),
    categories: [...byCategory]
      .map(([name, amount]) => ({ name, amount, monthly: amount / monthNumbers.length, fixed: fixedCategories.has(name) }))
      .sort((a, b) => b.amount - a.amount),
    incomeByPerson: [...byPerson].map(([personId, amount]) => ({ personId, amount })).sort((a, b) => b.amount - a.amount),
  };
}

export type GoalPlan = {
  /** 올해처럼 쓰면 모이는 돈 */
  base: number;
  /** 줄이기로 한 지출만큼 더 모이는 돈 */
  fromCut: number;
  /** 추가 급여·환급이 다시 들어오면 더해지는 돈 */
  fromUncertain: number;
  /** 목표까지 모자란 돈(넘으면 0) */
  gap: number;
  /** 평소 달에 월급에서 먼저 떼어 둘 돈 */
  monthlySetAside: number;
  /** 지출만 줄여서 목표를 채우려면 줄일 수 있는 돈의 몇 %를 줄여야 하는지. 100을 넘으면 지출만으로는 안 된다 */
  cutPctNeeded: number | null;
};

/** 내년 목표까지의 길. 고정비는 그대로 두고, 줄일 수 있는 지출에서 한 달에 monthlyCut만큼 아낀다고 본다. 모두 원 단위. */
export function planNextYear(review: YearReview, goal: number, monthlyCut: number): GoalPlan {
  const base = review.recentIncome * 12 + review.bonus - review.monthlyExpense * 12;
  const fromCut = monthlyCut * 12;
  const flexible = sum(review.categories.filter((c) => !c.fixed).map((c) => c.monthly)) * 12;
  const missing = Math.max(0, goal - base - review.uncertain);
  return {
    base,
    fromCut,
    fromUncertain: review.uncertain,
    gap: Math.max(0, missing - fromCut),
    monthlySetAside: Math.max(0, review.recentIncome - review.monthlyExpense + monthlyCut),
    cutPctNeeded: flexible > 0 ? (missing / flexible) * 100 : null,
  };
}
