"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { InvestmentReview } from "@/lib/investment-review";
import { planNextYear, type YearReview } from "@/lib/year-review";
import type { SpendingInsight } from "@/lib/spending-insight";
import { InsightSection } from "./insight-section";
import { InvestmentSection } from "./investment-section";
import { man, money } from "./money";

const INCOME = "#2fbf8a";
const EXPENSE = "#f2783c";
const CUT = "#6aa9ff";
const FIXED = "#8b93a1";
const EXTRA = "#f0b429";
const TOP_CATEGORIES = 10;
const PRESETS = [0, 10, 20, 30];

export function ReviewView({ review, insight, investment, names, showGoal }: { review: YearReview; insight: SpendingInsight; investment: InvestmentReview | null; names: Record<string, string>; /** 이미 지난 해의 '내년 목표'는 의미가 없어 숨긴다 */ showGoal: boolean }) {
  const rows = insight.groups;
  // 건강·경조사는 마음대로 고르기 어려워 한꺼번에 줄이기 버튼에서 뺀다(직접 조절은 가능).
  const presetCuts = (pct: number) => Object.fromEntries(rows.map((r) => [r.name, r.easyToCut ? pct : 0]));

  const [goalMan, setGoalMan] = useState(10_000);
  // 항목별로 올해 월평균에서 몇 %를 줄일지
  const [cuts, setCuts] = useState<Record<string, number>>(() => presetCuts(20));

  const saved = review.total.income - review.total.expense;
  const rate = review.total.income > 0 ? (saved / review.total.income) * 100 : null;
  const forecastMonths = review.months.filter((m) => m.forecast);
  const forecastLabel = forecastMonths.length === 0 ? null : forecastMonths.length === 1 ? `${forecastMonths[0].month}월` : `${forecastMonths[0].month}~${forecastMonths[forecastMonths.length - 1].month}월`;
  const chart = review.months.map((m) => ({ label: `${m.month}월`, 수입: man(m.income), 지출: man(m.expense), forecast: m.forecast }));
  // 못 줄이는 돈은 분류 그대로, 줄일 수 있는 돈은 위와 같은 묶음으로 보여준다.
  const top = [...review.categories.filter((c) => c.fixed), ...rows.map((g) => ({ ...g, fixed: false }))].sort((a, b) => b.amount - a.amount).slice(0, TOP_CATEGORIES);

  const nextYear = review.year + 1;
  const goal = goalMan * 10_000;
  const monthlyCut = rows.reduce((sum, r) => sum + (r.monthly * (cuts[r.name] ?? 0)) / 100, 0);
  const flexibleMonthly = rows.reduce((sum, r) => sum + r.monthly, 0);
  const fixedMonthly = review.monthlyExpense - flexibleMonthly;
  const plan = planNextYear(review, goal, monthlyCut);
  const reached = plan.base + plan.fromCut + plan.fromUncertain;
  const steps = [
    { label: "올해처럼 쓰면", value: plan.base, color: INCOME },
    { label: "아래처럼 줄이면", value: plan.fromCut, color: CUT },
    { label: "추가 급여·세금 환급이 또 들어오면", value: plan.fromUncertain, color: EXTRA },
  ].filter((x) => x.color !== EXTRA || x.value > 0);
  const scale = Math.max(goal, reached, 1);
  const activePreset = PRESETS.find((pct) => rows.every((r) => cuts[r.name] === presetCuts(pct)[r.name]));

  return (
    <div className="flex flex-col gap-4">
      <section className="seed-card p-5 shadow-none sm:p-7" aria-labelledby="review-saved">
        <p id="review-saved" className="text-[15px] text-ink-muted">{review.year}년에 모은 돈{forecastLabel ? "(예상)" : ""}</p>
        <p className={`mt-1 text-[36px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums sm:text-[48px] ${saved < 0 ? "text-fg-critical" : "text-ink"}`}>{money(saved)}</p>
        <dl className="mt-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
          {[
            { label: "번 돈", value: money(review.total.income) },
            { label: "쓴 돈", value: money(review.total.expense) },
            { label: "저축률", value: rate === null ? "-" : `${rate.toFixed(0)}%` },
          ].map((x) => (
            <div key={x.label} className="rounded-r3 bg-bg-neutral-weak px-4 py-3">
              <dt className="text-[12px] text-ink-muted">{x.label}</dt>
              <dd className="mt-0.5 text-[18px] font-extrabold tabular-nums text-ink">{x.value}</dd>
            </div>
          ))}
        </dl>
        {review.incomeByPerson.length > 1 && (
          <p className="mt-3 text-[13px] text-ink-muted">번 돈 {review.incomeByPerson.map((p) => `${names[p.personId] ?? p.personId} ${money(p.amount)}`).join(" · ")}{forecastLabel ? " (기록된 달만)" : ""}</p>
        )}
        {forecastLabel && (
          <p className="mt-1 text-[13px] text-ink-muted">{forecastLabel}은 아직 기록이 없어 예상으로 채웠어요. 파일을 올리면 실제 값으로 바뀌어요.</p>
        )}
      </section>

      {showGoal && (
        <section className="seed-card p-5 shadow-none sm:p-7" aria-labelledby="review-goal">
          <h2 id="review-goal" className="text-[20px] font-extrabold text-ink">{nextYear}년에 {money(goal)} 모으기</h2>
          <p className="mt-1 text-[14px] text-ink-muted" aria-live="polite">
            {plan.gap > 0 ? <>이 계획이면 {money(reached)}. <b className="text-ink">매달 {money(plan.gap / 12)}씩 더 필요해요.</b></> : <b className="text-fg-positive">이 계획이면 {money(reached)}, 목표를 채울 수 있어요.</b>}
          </p>

          <label className="mt-4 block max-w-md">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">목표</span>
              <span className="text-[20px] font-extrabold tabular-nums text-ink">{money(goal)}</span>
            </span>
            <input type="range" min={1000} max={20_000} step={500} value={goalMan} aria-valuetext={money(goal)} onChange={(e) => setGoalMan(Number(e.target.value))} className="mt-2 w-full" style={{ accentColor: INCOME }} />
          </label>

          <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-bg-neutral-weak" aria-hidden>
            {steps.map((x) => <div key={x.color} className="h-full" style={{ width: `${(Math.max(0, x.value) / scale) * 100}%`, backgroundColor: x.color }} />)}
          </div>
          <ul className="mt-2 divide-y divide-hairline2 text-[14px]">
            {steps.map((x) => (
              <li key={x.color} className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2 text-ink"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: x.color }} />{x.label}</span>
                <span className="shrink-0 font-bold tabular-nums text-ink">{x.color !== INCOME && x.value > 0 ? "+" : ""}{money(x.value)}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 py-2.5">
              <span className="flex items-center gap-2 text-ink"><span aria-hidden className="size-2.5 shrink-0 rounded-full border border-stroke-neutral-subtle bg-bg-neutral-weak" />목표까지 모자란 돈</span>
              <span className={`shrink-0 font-extrabold tabular-nums ${plan.gap > 0 ? "text-fg-critical" : "text-fg-positive"}`}>{plan.gap > 0 ? money(plan.gap) : "없음"}</span>
            </li>
          </ul>

          {rows.length > 0 && (
            <>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-[16px] font-extrabold text-ink">줄일 수 있는 돈만 조절해 보세요</h3>
                  <p className="mt-0.5 text-[13px] text-ink-muted">대출·관리비·보험 같은 월 {money(fixedMonthly)}은 그대로 뒀어요. 아래 글씨를 누르면 어디에 썼는지 보여요.</p>
                </div>
                <div className="inline-flex rounded-r2 bg-bg-neutral-weak p-0.5 text-[13px] font-semibold" role="group" aria-label="한꺼번에 줄이기">
                  {PRESETS.map((pct) => (
                    <button key={pct} type="button" aria-pressed={activePreset === pct} onClick={() => setCuts(presetCuts(pct))} className={`min-h-9 rounded-r2 px-3 ${activePreset === pct ? "bg-bg-layer-default text-ink" : "text-ink-muted hover:text-ink"}`}>
                      {pct === 0 ? "올해만큼" : `-${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
              <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-2">
                {rows.map((r) => {
                  const pct = cuts[r.name] ?? 0;
                  const target = `${man(r.monthly * (1 - pct / 100)).toLocaleString("ko-KR")}만원`;
                  return (
                    <li key={r.name}>
                      <label className="block">
                        <span className="flex items-baseline justify-between gap-3 text-[14px]">
                          <span className="min-w-0 truncate font-semibold text-ink">{r.name}</span>
                          <span className="shrink-0 tabular-nums text-ink-muted">
                            월 {man(r.monthly).toLocaleString("ko-KR")}만{pct > 0 && <> → <b className="text-ink">{target}</b></>}
                          </span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={100 - pct}
                          aria-label={`${r.name} 한 달 목표`}
                          aria-valuetext={`월 ${target}`}
                          onChange={(e) => setCuts((prev) => ({ ...prev, [r.name]: 100 - Number(e.target.value) }))}
                          className="mt-1 w-full"
                          style={{ accentColor: EXPENSE }}
                        />
                      </label>
                      {r.places.length > 0 && (
                        <details className="group/places">
                          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 text-[12px] font-semibold text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                            <span className="min-w-0 truncate">{r.note ?? r.places.filter((x) => !x.name.startsWith("상호가")).slice(0, 2).map((x) => x.name).join(", ")}</span>
                            <span aria-hidden className="shrink-0 transition-transform group-open/places:rotate-180">▾</span>
                          </summary>
                          <ul className="mb-1 flex flex-col gap-1 rounded-r2 bg-bg-neutral-weak px-3 py-2 text-[12px]">
                            {r.places.map((x) => (
                              <li key={x.name} className="flex justify-between gap-3">
                                <span className="min-w-0 truncate text-ink">{x.name} <span className="text-ink-muted">{x.count}번</span></span>
                                <span className="shrink-0 tabular-nums text-ink">{money(x.amount)}</span>
                              </li>
                            ))}
                            <li className="flex justify-between gap-3 border-t-[0.8px] border-hairline pt-1 text-ink-muted"><span>올해 전체 {r.count}번</span><span className="tabular-nums">{money(r.amount)}</span></li>
                          </ul>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { title: "한 달 지출", value: `${money(review.monthlyExpense - monthlyCut)}까지`, note: `고정 ${money(fixedMonthly)} + 조절 ${money(flexibleMonthly - monthlyCut)}` },
              { title: "월급날 먼저 저축", value: `월 ${money(plan.monthlySetAside)}`, note: review.bonus > 0 ? `상여(올해 ${money(review.bonus)})는 모두 저축해요.` : "쓰고 남은 돈이 아니라 먼저 떼어 둬요." },
              plan.gap > 0
                ? {
                    title: "더 벌어야 할 돈",
                    value: `월 ${money(plan.gap / 12)}`,
                    note: plan.cutPctNeeded === null || plan.cutPctNeeded > 100 ? "줄일 수 있는 돈을 다 아껴도 목표에는 모자라요." : `지출만으로 채우려면 줄일 수 있는 돈을 ${Math.ceil(plan.cutPctNeeded)}% 줄여야 해요.`,
                  }
                : { title: "여유", value: money(reached - goal), note: "목표를 더 높여도 좋아요." },
            ].map((x) => (
              <li key={x.title} className="rounded-r3 bg-bg-neutral-weak p-4">
                <p className="text-[12px] text-ink-muted">{x.title}</p>
                <p className="mt-0.5 text-[18px] font-extrabold tabular-nums text-ink">{x.value}</p>
                <p className="mt-1 text-[13px] leading-5 text-ink-muted">{x.note}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12px] leading-5 text-ink-muted">
            최근 4개월 평균 수입({money(review.recentIncome)}){review.bonus > 0 ? "에 올해 상여를 더해" : "으로"} 계산했어요. 못 줄이는 돈은 설정의 고정비와 연간비용이에요.
          </p>
        </section>
      )}

      <InsightSection insight={insight} names={names} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="seed-card min-w-0 p-5 shadow-none sm:p-6" aria-labelledby="review-months">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="review-months" className="text-[16px] font-extrabold text-ink">달마다 번 돈과 쓴 돈</h2>
            <p className="flex items-center gap-3 text-[12px] text-ink-muted">
              <span className="flex items-center gap-1"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: INCOME }} />번 돈</span>
              <span className="flex items-center gap-1"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: EXPENSE }} />쓴 돈</span>
              {forecastLabel && <span>흐린 막대는 예상</span>}
            </p>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chart} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--finance-hairline2)" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} interval="preserveStartEnd" tick={{ fontSize: 11, fill: "var(--finance-ink-muted)" }} />
              <YAxis axisLine={false} tickLine={false} width={44} tickFormatter={(v) => Number(v).toLocaleString("ko-KR")} tick={{ fontSize: 11, fill: "var(--finance-ink-muted)" }} />
              <Tooltip
                cursor={{ fill: "var(--finance-hairline2)", opacity: 0.4 }}
                contentStyle={{ backgroundColor: "var(--seed-color-bg-layer-floating)", border: "1px solid var(--seed-color-stroke-neutral-muted)", borderRadius: 10, fontSize: 12, color: "var(--seed-color-fg-neutral)" }}
                formatter={(value, name) => [`${Number(value).toLocaleString("ko-KR")}만원`, name === "수입" ? "번 돈" : "쓴 돈"]}
              />
              {([["수입", INCOME], ["지출", EXPENSE]] as const).map(([key, color]) => (
                <Bar key={key} dataKey={key} fill={color} radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={false}>
                  {chart.map((m) => <Cell key={m.label} fillOpacity={m.forecast ? 0.4 : 1} />)}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </section>

        <section className="seed-card p-5 shadow-none sm:p-6" aria-labelledby="review-categories">
          <h2 id="review-categories" className="text-[16px] font-extrabold text-ink">어디에 많이 썼나</h2>
          <p className="mb-3 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-muted">
            <span className="flex items-center gap-1"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: FIXED }} />못 줄이는 돈 월 {money(fixedMonthly)}</span>
            <span className="flex items-center gap-1"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: EXPENSE }} />줄일 수 있는 돈 월 {money(flexibleMonthly)}</span>
          </p>
          <ul className="flex flex-col gap-2.5">
            {top.map((c) => (
              <li key={c.name}>
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate font-semibold text-ink">{c.name}</span>
                  <span className="shrink-0 tabular-nums text-ink">
                    {money(c.amount)} <span className="text-ink-muted">월 {man(c.monthly).toLocaleString("ko-KR")}만</span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg-neutral-weak" aria-hidden>
                  <div className="h-full rounded-full" style={{ width: `${(c.amount / top[0].amount) * 100}%`, backgroundColor: c.fixed ? FIXED : EXPENSE }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {investment && <InvestmentSection review={investment} />}
    </div>
  );
}
