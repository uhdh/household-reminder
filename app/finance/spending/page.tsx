import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { budgetCategories } from "@/lib/finance-db";
import { resolveFinanceViewer } from "@/lib/require-household";
import { isVoucherPurchaseRecord } from "@/lib/voucher-exclusion";
import { suggestKeywordFromDescription } from "@/lib/spending-derive";
import {
  MONTH_RE,
  beneficiaryLabel,
  classifySpendingEmptyStateScoped,
  excludedReasonLabel,
  flowLabel,
  getActiveTransactionsInRange,
  getLatestVisibleMonth,
  getMerchantHistory,
  hasAnyTransaction,
  isBeneficiary,
  isExcludedFromTotals,
  isPersonId,
  shiftMonth,
  toNum,
  type PersonId,
} from "@/lib/spending-queries";
import { formatKRW } from "@/lib/finance-format";
import { SelectInput, TextInput } from "@/components/ui";
import { BeneficiarySelect } from "./beneficiary-select";
import { CategoryMergeToast, CategoryOptionsProvider, CategorySelect } from "./category-select";
import {
  buildMerchantCategoryIndex,
  buildMerchantCounts,
  buildRawCategoryIndex,
  findMatchingTransactionIds,
  findNextUnclassifiedId,
  merchantCountKey,
  recommendCategoriesForTransaction,
  topFrequentCategories,
} from "./category-suggest";
import { PersonFilter } from "./person-filter";
import { CategoryFilter } from "./category-filter";
import { FilterForm } from "./filter-form";
import { MonthlyNavigator } from "./monthly/monthly-navigator";
import { ManualTransactionForm } from "./manual-transaction-form";
import { rowMatchesCategory, rowMatchesQuery } from "@/lib/spending-private";
import { MaskedTransactionRow } from "./masked-row";
import { PrivateToggle } from "./private-toggle";
import { TransactionDeleteButton } from "./transaction-delete-button";
import { SelectAllTransactions, TransactionBulkDeleteForm, TransactionCheckbox } from "./transaction-bulk-delete";
import { DemoBanner } from "@/app/finance/_components/demo-banner";
import { FinanceEmptyState } from "@/app/finance/_components/empty-state";

export const dynamic = "force-dynamic";

export default async function SpendingPage({
  searchParams,
}: {
  searchParams: Promise<{
    month?: string;
    person?: string;
    addError?: string;
    flow?: string;
    beneficiary?: string;
    category?: string;
    q?: string;
    review?: string;
    toastMerchant?: string;
    toastCategory?: string;
    toastTxnType?: string;
    toastTxnId?: string;
    manual?: string;
    hideExcluded?: string;
  }>;
}) {
  const {
    month: monthParam,
    person,
    addError,
    flow,
    beneficiary,
    category,
    q,
    review,
    toastMerchant,
    toastCategory,
    toastTxnType,
    toastTxnId,
    manual,
    hideExcluded,
  } = await searchParams;
  const reviewMode = review === "1";

  const { householdId, readOnly, personId } = await resolveFinanceViewer();
  const db = getDb();

  // 월 파라미터가 없으면(기본값) 가구 전체에서 가장 최근 월을 찾아야 하므로 그때만 조회한다.
  // 나머지(존재 여부·추천용 이력·카테고리 목록)는 월과 무관하게 항상 필요하므로 병렬로 가져온다.
  const monthNeedsLookup = !(monthParam && MONTH_RE.test(monthParam));
  const [householdHasAny, history, budgetRows, latestVisibleMonth] = await Promise.all([
    hasAnyTransaction(householdId),
    getMerchantHistory(householdId, personId),
    db.select().from(budgetCategories).where(eq(budgetCategories.householdId, householdId)),
    monthNeedsLookup ? getLatestVisibleMonth(householdId) : Promise.resolve(null),
  ]);
  const month = monthNeedsLookup ? latestVisibleMonth! : monthParam!;

  // 세부 내역은 조회 중인 월(+필터 조건)만 SQL로 가져온다. household_id + txn_date 범위 조건.
  const { transactions: monthRowsAll, displayNameByPerson } = await getActiveTransactionsInRange(
    householdId,
    `${month}-01`,
    `${shiftMonth(month, 1)}-01`,
    personId
  );

  const personIds = Array.from(displayNameByPerson.keys());
  const personFilter: "all" | PersonId = isPersonId(person, personIds) ? person : "all";
  const categoryOptions = [...budgetRows]
    .sort((a, b) => toNum(a.sortOrder) - toNum(b.sortOrder))
    .map((b) => ({ name: b.name, kind: b.kind }));
  const flowFilter = flow === "income" || flow === "expense" || flow === "excluded" ? flow : "all";
  const beneficiaryFilter = isBeneficiary(beneficiary, personIds) ? beneficiary : "all";
  const categoryFilter = category === "미분류" ? "미분류" : categoryOptions.some((option) => option.name === category) ? category! : "all";
  const query = q?.trim().slice(0, 50) ?? "";
  // "집계 제외 숨기기": 기본 목록에 함께 보이는 자산수정 등 집계 제외 행을 뺀다("집계 제외" 구분을 고르면 의미가 없어 무시).
  const hideExcludedRows = hideExcluded === "1" && flowFilter !== "excluded";
  // 자산수정은 집계에서는 제외하지만, 사용자가 다른 카테고리로 변경할 수 있도록
  // 세부 내역 화면에는 계속 노출한다. 다만 서울페이 상품권 구매 장부용 행은 집계 제외를 위한
  // 내부 기록일 뿐이라 예외적으로 숨긴다.
  const monthTx = monthRowsAll.filter((t) => (t.included || t.stdCategory === "자산수정") && !isVoucherPurchaseRecord(t));
  // "집계 제외"(flow=excluded) 필터 전용 목록: included=false인 거래(서울페이 상품권 구매
  // 장부 행은 여기서도 예외적으로 숨긴다). 기본 목록(monthTx)과는 별도로, 이 필터를 골랐을
  // 때만 기준 목록을 바꿔치기한다 - 기존 기본 목록 동작(monthTx)은 그대로다.
  const excludedTx = monthRowsAll.filter((t) => isExcludedFromTotals(t) && !isVoucherPurchaseRecord(t));
  // 가구 전체에 거래가 하나도 없을 때만 온보딩형 빈 상태를 보여준다. 필터·월 선택으로 인한
  // "이 조건엔 없음"은 아래 목록의 기존 안내 문구로 충분하다.
  const isHouseholdEmpty = classifySpendingEmptyStateScoped(householdHasAny, monthTx) === "onboarding";

  // 카테고리 추천/자주 쓰는/가맹점 건수 계산은 가구 전체 이력(history, 행 표시에 필요 없는
  // 컬럼은 뺀 최소 컬럼)으로 서버에서 한 번만 계산해 각 행에는 결과값만 내려준다.
  const merchantIndex = buildMerchantCategoryIndex(history);
  const rawIndex = buildRawCategoryIndex(history);
  const merchantCounts = buildMerchantCounts(history);

  // 병합 토스트가 실제로 바꿀 대상: 정규화 가맹점 키 + txnType이 정확히 같은 다른 거래만
  // (ILIKE 부분일치가 아님). 표시 건수 = 이 배열 길이이므로 항상 일치한다.
  const toastTxnIds =
    toastMerchant && toastCategory
      ? findMatchingTransactionIds(history, toastMerchant, toastTxnType ?? "지출", toastTxnId)
      : [];

  const monthPersonTx = personFilter === "all" ? monthTx : monthTx.filter((t) => t.personId === personFilter);
  const filterBaseTx =
    flowFilter === "excluded" ? (personFilter === "all" ? excludedTx : excludedTx.filter((t) => t.personId === personFilter)) : monthPersonTx;
  const passesBaseFilters = filterBaseTx
    .filter((t) => flowFilter === "all" || flowFilter === "excluded" || (flowFilter === "income" ? flowLabel(t) === "입금" : flowLabel(t) === "지출"))
    .filter((t) => beneficiaryFilter === "all" || t.beneficiary === beneficiaryFilter)
    .filter((t) => !hideExcludedRows || t.included);
  // 비공개 거래는 분류·검색 조건으로 내용을 유추할 수 없게 조건이 있으면 목록에서 빠진다(rowMatches* 참고).
  const filtered = passesBaseFilters
    .filter((t) => rowMatchesCategory(t, categoryFilter))
    .filter((t) => rowMatchesQuery(t, query))
    .sort((a, b) => (a.txnDate === b.txnDate ? (b.txnTime ?? "").localeCompare(a.txnTime ?? "") : b.txnDate.localeCompare(a.txnDate)));
  const hiddenByFilterCount = passesBaseFilters.filter((t) => t.masked).length - filtered.filter((t) => t.masked).length;

  // '자주 쓰는' 카테고리는 현재 화면에 보이는 목록 기준(마스킹 행의 분류는 세지 않는다).
  const frequentCategories = topFrequentCategories(filtered.filter((t) => !t.masked));

  // 분류 모드: 이번에 저장한 거래가 필터에서 빠지면서 목록의 첫 미분류 거래가 자연스럽게
  // "다음 미분류"가 된다. 그 다음 항목의 행 피커를 자동으로 연다.
  const autoOpenTxnId = reviewMode ? findNextUnclassifiedId(filtered.filter((t) => !t.masked)) : null;

  const reviewCandidates = monthPersonTx.filter((t) => !t.stdCategory && !t.masked);
  const unclassifiedCount = reviewCandidates.length;
  const unclassifiedAmount = reviewCandidates.reduce((sum, t) => sum + Math.abs(toNum(t.amount)), 0);

  const activeFilterParams: Record<string, string> = {};
  if (flowFilter !== "all") activeFilterParams.flow = flowFilter;
  if (beneficiaryFilter !== "all") activeFilterParams.beneficiary = beneficiaryFilter;
  if (categoryFilter !== "all") activeFilterParams.category = categoryFilter;
  if (query) activeFilterParams.q = query;
  if (hideExcludedRows) activeFilterParams.hideExcluded = "1";
  if (reviewMode) activeFilterParams.review = "1";
  const hrefFor = (m: string, p: "all" | PersonId, includeFilters = true) => {
    const params = new URLSearchParams({ month: m, ...(includeFilters ? activeFilterParams : {}) });
    if (p !== "all") params.set("person", p);
    return `/finance/spending?${params.toString()}`;
  };
  const returnTo = hrefFor(month, personFilter);
  const reviewParams = new URLSearchParams({ month, category: "미분류", review: "1" });
  if (personFilter !== "all") reviewParams.set("person", personFilter);
  const reviewHref = `/finance/spending?${reviewParams.toString()}`;

  const exportParams = new URLSearchParams({ month, ...(personFilter !== "all" ? { person: personFilter } : {}), ...activeFilterParams });
  const exportHref = `/api/finance/spending/export?${exportParams.toString()}`;

  const transactionsTable = (
    <>
      {!readOnly && (
        <div className="mb-2 flex items-center gap-2 px-1 text-[13px] text-ink-muted md:hidden">
          <SelectAllTransactions />
          <span>전체 선택</span>
        </div>
      )}
      <div className="seed-card relative overflow-x-auto shadow-none">
        <table className="block w-full text-[14px] md:table md:min-w-[760px]">
          <thead className="hidden md:table-header-group">
            <tr className="border-b border-stroke-neutral-muted text-left text-ink-muted">
              <th className="w-9 px-2 py-2 text-center">{!readOnly && <SelectAllTransactions />}</th>
              <th className="whitespace-nowrap px-2 py-2 text-[11px] font-semibold sm:px-3">날짜</th>
              <th className="whitespace-nowrap px-2 py-2 text-[11px] font-semibold sm:px-3">카테고리</th>
              <th className="whitespace-nowrap px-2 py-2 text-[11px] font-semibold sm:px-3">결제 · 사용</th>
              <th className="px-3 py-2 text-[11px] font-semibold">메모</th>
              <th className="whitespace-nowrap px-2 py-2 text-right text-[11px] font-semibold sm:px-3">금액</th>
              <th className="w-12 px-2 py-2 text-right text-[11px] font-semibold sm:px-3"><span className="sr-only">관리</span></th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {filtered.length === 0 && (
              <tr className="block md:table-row">
                <td colSpan={7} className="block px-3 py-8 text-center text-ink-muted md:table-cell">
                  해당 월에 표시할 거래가 없습니다.
                </td>
              </tr>
            )}
            {filtered.map((t) => {
              if (t.masked) return <MaskedTransactionRow key={t.id} t={t} displayNameByPerson={displayNameByPerson} />;
              const flow = flowLabel(t);
              const rawCategory = t.category ?? "미분류";
              const displayedCategory = t.stdCategory ?? "미분류";
              const payerLabel = beneficiaryLabel(t.personId, displayNameByPerson);
              const amount = toNum(t.amount);
              // 이 행 전용 값만 클라이언트로 내려보낸다: 추천 카테고리(최대 3개)와 같은 가맹점
              // 건수(숫자 1개). categoryOptions/frequentCategories 같은 가구 공통 데이터는
              // CategoryOptionsProvider가 한 번만 직렬화해 내려주므로 행마다 반복하지 않는다.
              const merchantKey = suggestKeywordFromDescription(t.description);
              const sameMerchantCount = merchantKey ? (merchantCounts[merchantCountKey(merchantKey, t.txnType)] ?? 0) - 1 : 0;
              return (
                <tr
                  key={t.id}
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 border-b border-stroke-neutral-muted/60 px-4 py-3 last:border-0 md:table-row md:p-0 md:[&>td]:py-3"
                >
                  <td className="col-start-1 row-span-3 row-start-1 self-start md:table-cell md:px-2 md:text-center">{!readOnly && <TransactionCheckbox transactionId={t.id} />}</td>
                  <td className="col-start-2 row-start-2 truncate text-[12px] text-ink-muted md:table-cell md:whitespace-nowrap md:px-3 md:text-[14px]">
                    {t.txnDate.slice(5)}
                    {/* 모바일 카드에서는 결제수단을 날짜 줄에 붙인다(표에서는 메모 칸 아래에 표시). */}
                    {t.paymentMethod && <span className="md:hidden"> · {t.paymentMethod}</span>}
                  </td>
                  <td className="col-start-2 row-start-3 min-w-0 md:table-cell md:whitespace-nowrap md:px-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 md:flex-col md:flex-nowrap md:items-start">
                      <CategorySelect
                        txnId={t.id}
                        value={t.stdCategory}
                        returnTo={returnTo}
                        description={t.description}
                        txnType={t.txnType}
                        recommendations={recommendCategoriesForTransaction(t, merchantIndex, rawIndex)}
                        sameMerchantCount={sameMerchantCount}
                        autoOpen={reviewMode && t.id === autoOpenTxnId}
                        readOnly={readOnly}
                      />
                      {t.aiClassified && (
                        <span
                          title="AI(Claude)가 고른 분류예요. 틀리면 카테고리를 바꿔 주세요."
                          className="rounded-r1 bg-bg-neutral-weak px-1.5 py-0.5 text-[10px] font-semibold text-fg-brand"
                        >
                          AI 분류
                        </span>
                      )}
                      {rawCategory !== displayedCategory && <span className="text-[10px] text-ink-muted/70">원본: {rawCategory}</span>}
                      {flowFilter === "excluded" && (
                        <span className="rounded-r1 bg-bg-neutral-weak px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          {excludedReasonLabel(t)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="col-start-3 row-start-2 justify-self-end md:table-cell md:whitespace-nowrap md:px-3">
                    <div className="flex items-center gap-1 text-[12px]">
                      {t.personId !== t.beneficiary && (
                        <span className="text-ink-muted">
                          {payerLabel}
                          <span className="mx-1 text-ink-muted/60">→</span>
                        </span>
                      )}
                      <BeneficiarySelect txnId={t.id} value={t.beneficiary} returnTo={returnTo} people={personIds.map((id) => ({ id, displayName: displayNameByPerson.get(id) ?? id }))} readOnly={readOnly} />
                    </div>
                  </td>
                  <td className="col-start-2 row-start-1 min-w-0 md:table-cell md:px-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="truncate font-semibold text-ink md:font-normal md:text-ink-muted">
                        {t.description ?? "-"}
                        {t.isPrivate && <span className="ml-2 rounded-r1 bg-bg-neutral-weak px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">나만 보기</span>}
                      </span>
                      {t.paymentMethod && <span className="hidden text-[10px] text-ink-muted/70 md:inline">{t.paymentMethod}</span>}
                    </div>
                  </td>
                  <td className="col-start-3 row-start-1 text-right text-[16px] font-extrabold tabular-nums md:table-cell md:whitespace-nowrap md:px-3 md:text-[14px] md:font-semibold">
                    <span className={flow === "입금" ? "text-fg-positive" : "text-ink"}>
                      {flow === "입금" ? "+" : "-"}
                      {formatKRW(Math.abs(amount))}
                    </span>
                  </td>
                  <td className="col-start-3 row-start-3 justify-self-end md:table-cell md:whitespace-nowrap md:px-3 md:text-right">
                    {!readOnly && (
                      <div className="flex items-center justify-end gap-1">
                        {personId && t.personId === personId && <PrivateToggle txnId={t.id} isPrivate={t.isPrivate} returnTo={returnTo} />}
                        <TransactionDeleteButton txnId={t.id} returnTo={returnTo} />
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );

  return (
    <div>
      {readOnly && <DemoBanner />}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-[24px] font-extrabold tracking-[-0.02em] text-ink sm:text-[28px]">세부 내역</h1>
          <MonthlyNavigator month={month} personFilter={personFilter} basePath="/finance/spending" extraParams={activeFilterParams} />
        </div>

        <PersonFilter pathname="/finance/spending" periodKey="month" periodValue={month} selected={personFilter} displayNameByPerson={displayNameByPerson} extraParams={activeFilterParams} />
      </div>

      {isHouseholdEmpty && (
        readOnly ? (
          <FinanceEmptyState
            title="샘플 데이터를 준비 중이에요"
            description="잠시 후 다시 확인하거나 로그인해서 내 가계부를 만들어보세요."
            primaryHref="/login"
            primaryLabel="로그인하러 가기"
          />
        ) : (
          <FinanceEmptyState secondaryHref="/finance/spending?manual=1#manual-entry" secondaryLabel="직접 입력하기" />
        )
      )}

      {!isHouseholdEmpty && (
      <>
      <FilterForm className="seed-card mb-4 flex flex-wrap items-end gap-3 p-4 shadow-none sm:p-5">
        <input type="hidden" name="month" value={month} />
        {personFilter !== "all" && <input type="hidden" name="person" value={personFilter} />}
        <label className="min-w-24 flex-1 text-[12px] font-medium text-ink-muted sm:flex-none">
          구분
          <SelectInput name="flow" defaultValue={flowFilter} className="mt-1.5 min-h-11 w-full px-3 py-2 text-[14px]">
            <option value="all">전체</option>
            <option value="expense">지출</option>
            <option value="income">입금</option>
            <option value="excluded">집계 제외</option>
          </SelectInput>
        </label>
        <label className="min-w-24 flex-1 text-[12px] font-medium text-ink-muted sm:flex-none">
          사용 대상
          <SelectInput name="beneficiary" defaultValue={beneficiaryFilter} className="mt-1.5 min-h-11 w-full px-3 py-2 text-[14px]">
            <option value="all">전체</option>
            {personIds.map((id) => (
              <option key={id} value={id}>
                {displayNameByPerson.get(id) ?? id}
              </option>
            ))}
            <option value="joint">우리</option>
          </SelectInput>
        </label>
        {/* label로 감싸면 팝오버 안을 클릭해도 트리거 버튼이 눌려 닫히므로 div를 쓴다. */}
        <div className="min-w-40 flex-1 text-[12px] font-medium text-ink-muted sm:flex-none">
          카테고리
          <CategoryFilter defaultValue={categoryFilter} options={categoryOptions} frequentCategories={frequentCategories} />
        </div>
        <label className="min-w-44 flex-[2] text-[12px] font-medium text-ink-muted">
          검색
          <TextInput name="q" defaultValue={query} placeholder="메모·결제수단·원본 분류 (Enter)" className="mt-1.5 min-h-11 w-full px-3 py-2 text-[14px]" />
        </label>
        {flowFilter !== "excluded" && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <input type="checkbox" name="hideExcluded" value="1" defaultChecked={hideExcludedRows} className="size-4" />
            집계 제외 숨기기
          </label>
        )}
        <Link href={hrefFor(month, personFilter, false)} className="seed-button seed-button-secondary min-h-11 px-4 py-2 text-[14px]">초기화</Link>
        <a
          href={exportHref}
          download
          className="seed-button seed-button-secondary inline-flex min-h-11 items-center gap-1.5 px-4 py-2 text-[14px]"
          title="현재 조건의 세부 내역을 엑셀 파일로 다운로드합니다"
        >
          <svg className="size-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          엑셀 다운로드
        </a>
        <span className="ml-auto pb-3 text-[13px] text-ink-muted">{filtered.length}건</span>
      </FilterForm>

      {hiddenByFilterCount > 0 && (
        <p className="mb-3 text-[12px] text-ink-muted">비공개 거래 {hiddenByFilterCount}건은 분류·검색 조건에 걸리지 않아 목록에서 빠져 있어요. 합계에는 포함돼요.</p>
      )}

      {unclassifiedCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-r3 border border-stroke-brand-weak bg-bg-brand-weak px-4 py-3 text-[14px] font-medium text-fg-neutral">
          <span>
            분류 안 된 거래 {unclassifiedCount}건 · {formatKRW(unclassifiedAmount)}
          </span>
          {!readOnly && (
            <div className="flex items-center gap-3">
              {reviewMode ? (
                <Link href={hrefFor(month, personFilter, false)} className="text-[12px] font-semibold text-ink-muted hover:text-ink">
                  분류 모드 종료
                </Link>
              ) : (
                <Link href={reviewHref} className="seed-button seed-button-primary px-4 py-1.5 text-[13px]">
                  분류 시작
                </Link>
              )}
              <Link href="/finance/spending/settings" className="text-[12px] font-semibold text-fg-brand">
                설정에서 매핑하기
              </Link>
            </div>
          )}
        </div>
      )}

      {!readOnly && toastMerchant && toastCategory && toastTxnIds.length > 0 && (
        <CategoryMergeToast
          merchantKey={toastMerchant}
          category={toastCategory}
          txnType={toastTxnType ?? "지출"}
          txnIds={toastTxnIds}
          returnTo={returnTo}
        />
      )}

      {addError && <div className="mb-3 rounded-r2 bg-bg-critical-weak px-3 py-2 text-[12px] text-fg-critical">{addError}</div>}
      </>
      )}

      {!readOnly && (
        <ManualTransactionForm
          month={month}
          defaultPerson={personFilter === "all" ? personIds[0] : personFilter}
          people={personIds.map((id) => ({ id, displayName: displayNameByPerson.get(id) ?? id }))}
          categories={categoryOptions}
          returnTo={returnTo}
          open={manual === "1"}
          canPrivate={personId !== null}
        />
      )}

      {!isHouseholdEmpty && (
      <CategoryOptionsProvider options={categoryOptions} frequentCategories={frequentCategories}>
        {readOnly ? (
          transactionsTable
        ) : (
          <TransactionBulkDeleteForm
            transactionIds={filtered.filter((transaction) => !transaction.masked).map((transaction) => transaction.id)}
            returnTo={returnTo}
            categoryOptions={categoryOptions}
            frequentCategories={frequentCategories}
          >
            {transactionsTable}
          </TransactionBulkDeleteForm>
        )}
      </CategoryOptionsProvider>
      )}
    </div>
  );
}
