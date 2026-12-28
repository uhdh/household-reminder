import { and, eq, isNotNull } from "drizzle-orm";
import Link from "next/link";
import { AppShell } from "@/components/ui";
import { currentMonthStartKst } from "@/lib/completed-months";
import { getDb } from "@/lib/db";
import { assetItems, budgetCategories, uploads } from "@/lib/finance-db";
import { classifyInvestmentSector } from "@/lib/finance-parse/investment-sector";
import { buildInvestmentReview, type InvestmentSnapshot } from "@/lib/investment-review";
import { resolveFinanceViewer } from "@/lib/require-household";
import { countsInTotals, flowLabel, getActiveTransactionsInRange, toNum } from "@/lib/spending-queries";
import { buildSpendingInsight } from "@/lib/spending-insight";
import { findTrips } from "@/lib/trips";
import { buildYearReview } from "@/lib/year-review";
import { DemoBanner } from "../_components/demo-banner";
import { FinanceEmptyState } from "../_components/empty-state";
import { ReviewView } from "./review-view";

export const dynamic = "force-dynamic";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { year: yearParam } = await searchParams;
  const { householdId, readOnly, personId } = await resolveFinanceViewer();

  const monthStart = currentMonthStartKst();
  const thisYear = Number(monthStart.slice(0, 4));
  // 연초(1~3월)에는 막 끝난 작년을 결산하는 때라 작년을 먼저 보여준다.
  const defaultYear = Number(monthStart.slice(5, 7)) <= 3 ? thisYear - 1 : thisYear;
  const year = /^20\d{2}$/.test(yearParam ?? "") ? Math.min(Number(yearParam), thisYear) : defaultYear;

  const db = getDb();
  const [{ transactions, displayNameByPerson }, budgetRows, investmentRows] = await Promise.all([
    getActiveTransactionsInRange(householdId, `${year - 1}-01-01`, `${year + 1}-01-01`, personId),
    db.select().from(budgetCategories).where(eq(budgetCategories.householdId, householdId)),
    db
      .select({ uploadId: uploads.id, personId: uploads.personId, uploadedAt: uploads.uploadedAt, category: assetItems.category, productName: assetItems.productName, sector: assetItems.sector, amount: assetItems.amount, costBasis: assetItems.costBasis })
      .from(assetItems)
      .innerJoin(uploads, eq(uploads.id, assetItems.uploadId))
      .where(and(eq(assetItems.householdId, householdId), eq(assetItems.side, "asset"), isNotNull(assetItems.costBasis)))
      .orderBy(uploads.uploadedAt),
  ]);
  // 설정의 고정비에 연간비용(1년에 한 번 나가는 돈)을 더해 "못 줄이는 돈"으로 본다. 연간 내역 화면도 연간비용을 따로 다룬다.
  const fixed = new Set(["연간비용", ...budgetRows.filter((b) => b.kind === "고정비").map((b) => b.name)]);
  const review = buildYearReview(
    transactions.filter(countsInTotals).map((t) => ({
      date: t.txnDate,
      personId: t.personId,
      income: flowLabel(t) === "입금",
      amount: Math.abs(toNum(t.amount)),
      category: t.stdCategory ?? "미분류",
      description: t.description ?? "",
    })),
    year,
    monthStart,
    fixed
  );

  // 여행은 전년도에 미리 결제한 예약까지 봐야 하므로 전체 지출에서 찾고, 그해에 다녀온 것만 쓴다.
  const expenses = transactions
    .filter((t) => countsInTotals(t) && flowLabel(t) === "지출" && t.txnDate < monthStart)
    .map((t) => ({ date: t.txnDate, personId: t.personId, amount: Math.abs(toNum(t.amount)), category: t.stdCategory ?? "미분류", description: t.masked ? null : (t.description ?? "") }));
  const insight = buildSpendingInsight(
    expenses.filter((t) => t.date.startsWith(`${year}-`) && !fixed.has(t.category)),
    review?.actual.monthCount ?? 1,
    findTrips(expenses).filter((trip) => trip.end.startsWith(`${year}-`))
  );

  const snapshots = new Map<string, InvestmentSnapshot>();
  for (const row of investmentRows) {
    const snapshot = snapshots.get(row.uploadId) ?? { personId: row.personId, date: row.uploadedAt.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }), items: [] };
    const name = row.productName ?? row.category;
    snapshot.items.push({ name, sector: row.sector ?? classifyInvestmentSector(name) ?? "기타", value: toNum(row.amount), cost: toNum(row.costBasis!) });
    snapshots.set(row.uploadId, snapshot);
  }
  const investment = buildInvestmentReview([...snapshots.values()], year);

  return (
    <AppShell size="wide" className="font-office text-ink">
      {readOnly && <DemoBanner />}
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <h1 className="text-[24px] font-extrabold tracking-[-0.02em] text-ink sm:text-[28px]">연간 리뷰</h1>
        <div className="inline-flex items-center gap-0.5 rounded-r3 bg-bg-neutral-weak p-1 text-[14px]">
          <Link href={`/finance/review?year=${year - 1}`} aria-label={`${year - 1}년 리뷰`} className="flex h-9 items-center rounded-r2 px-3 text-ink-muted hover:text-ink">←</Link>
          <span className="flex h-9 items-center rounded-r2 bg-bg-layer-default px-4 font-bold text-ink">{year}년</span>
          {year < thisYear && (
            <Link href={`/finance/review?year=${year + 1}`} aria-label={`${year + 1}년 리뷰`} className="flex h-9 items-center rounded-r2 px-3 text-ink-muted hover:text-ink">→</Link>
          )}
        </div>
      </div>
      {review ? (
        <ReviewView key={year} review={review} insight={insight} investment={investment} showGoal={year >= defaultYear} names={Object.fromEntries(displayNameByPerson)} />
      ) : (
        <FinanceEmptyState title={`${year}년 기록이 아직 없어요`} description="한 달이 끝난 뒤 파일을 올리면 그해를 정리해 드려요." />
      )}
    </AppShell>
  );
}
