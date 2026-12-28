import Link from "next/link";
import { AppShell } from "@/components/ui";
import { currentMonthStartKst } from "@/lib/completed-months";
import { resolveFinanceViewer } from "@/lib/require-household";
import { countsInTotals, flowLabel, getActiveTransactionsInRange, toNum } from "@/lib/spending-queries";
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

  const { transactions, displayNameByPerson } = await getActiveTransactionsInRange(householdId, `${year - 1}-01-01`, `${year + 1}-01-01`, personId);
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
    monthStart
  );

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
        <ReviewView key={year} review={review} showGoal={year >= defaultYear} names={Object.fromEntries(displayNameByPerson)} />
      ) : (
        <FinanceEmptyState title={`${year}년 기록이 아직 없어요`} description="한 달이 끝난 뒤 파일을 올리면 그해를 정리해 드려요." />
      )}
    </AppShell>
  );
}
