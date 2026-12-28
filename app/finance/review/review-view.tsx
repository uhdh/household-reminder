"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { planNextYear, type YearReview } from "@/lib/year-review";

const INCOME = "#2fbf8a";
const EXPENSE = "#f2783c";
const CAP = "#6aa9ff";
const EXTRA = "#f0b429";
const TOP_CATEGORIES = 8;

const man = (won: number) => Math.round(won / 10_000);
/** 7,365만원 / 1억 5,066만원 */
function money(won: number): string {
  const value = man(won);
  const abs = Math.abs(value);
  const eok = Math.floor(abs / 10_000);
  const rest = abs % 10_000;
  const text = eok === 0 ? `${rest.toLocaleString("ko-KR")}만원` : `${eok}억${rest ? ` ${rest.toLocaleString("ko-KR")}만` : ""}원`;
  return value < 0 ? `-${text}` : text;
}

function Slider({ label, value, display, min, max, step, color, onChange, hint }: { label: string; value: number; display: string; min: number; max: number; step: number; color: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink">{label}</span>
        <span className="text-[20px] font-extrabold tabular-nums text-ink">{display}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={display} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full" style={{ accentColor: color }} />
      {hint && <span className="mt-0.5 block text-[12px] text-ink-muted">{hint}</span>}
    </label>
  );
}

export function ReviewView({ review, names, showGoal }: { review: YearReview; names: Record<string, string>; /** 이미 지난 해의 '내년 목표'는 의미가 없어 숨긴다 */ showGoal: boolean }) {
  const recentExpenseMan = Math.max(10, Math.round(man(review.recent.expense) / 10) * 10);
  const [goalMan, setGoalMan] = useState(10_000);
  const [capMan, setCapMan] = useState(recentExpenseMan);

  const saved = review.total.income - review.total.expense;
  const rate = review.total.income > 0 ? (saved / review.total.income) * 100 : null;
  const forecastMonths = review.months.filter((m) => m.forecast);
  const forecastLabel = forecastMonths.length === 0 ? null : forecastMonths.length === 1 ? `${forecastMonths[0].month}월` : `${forecastMonths[0].month}~${forecastMonths[forecastMonths.length - 1].month}월`;
  const chart = review.months.map((m) => ({ label: `${m.month}월`, 수입: man(m.income), 지출: man(m.expense), forecast: m.forecast }));
  const top = review.categories.slice(0, TOP_CATEGORIES);

  const nextYear = review.year + 1;
  const goal = goalMan * 10_000;
  const plan = planNextYear(review, goal, capMan * 10_000);
  const reached = plan.base + plan.fromCap + plan.fromUncertain;
  const steps = [
    { label: "올해처럼 쓰면", value: plan.base, color: INCOME },
    { label: `월 지출을 ${capMan.toLocaleString("ko-KR")}만원으로`, value: plan.fromCap, color: CAP },
    { label: "추가 급여·세금 환급이 또 들어오면", value: plan.fromUncertain, color: EXTRA },
  ].filter((s) => s.color !== EXTRA || s.value > 0);
  // 상한이 올해 지출보다 높으면 그만큼 첫 막대를 줄여 전체 길이가 예상 저축액과 맞게 한다.
  const barWidth = (s: { value: number; color: string }) => (Math.max(0, s.color === INCOME ? s.value + Math.min(0, plan.fromCap) : s.value) / scale) * 100;
  const scale = Math.max(goal, reached, 1);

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
          <h2 id="review-categories" className="mb-3 text-[16px] font-extrabold text-ink">어디에 많이 썼나</h2>
          <ul className="flex flex-col gap-2.5">
            {top.map((c) => (
              <li key={c.name}>
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate font-semibold text-ink">{c.name}</span>
                  <span className="shrink-0 tabular-nums text-ink">
                    {money(c.amount)} <span className="text-ink-muted">월 {man(c.amount / review.actual.monthCount).toLocaleString("ko-KR")}만</span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg-neutral-weak" aria-hidden>
                  <div className="h-full rounded-full" style={{ width: `${(c.amount / top[0].amount) * 100}%`, backgroundColor: EXPENSE }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {showGoal && <section className="seed-card p-5 shadow-none sm:p-7" aria-labelledby="review-goal">
        <h2 id="review-goal" className="text-[20px] font-extrabold text-ink">{nextYear}년에 {money(goal)} 모으기</h2>
        <p className="mt-1 text-[14px] text-ink-muted" aria-live="polite">
          {plan.gap > 0 ? <>이 계획이면 {money(reached)}. <b className="text-ink">매달 {money(plan.gap / 12)}씩 더 필요해요.</b></> : <b className="text-fg-positive">이 계획이면 {money(reached)}, 목표를 채울 수 있어요.</b>}
        </p>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr]">
          <div className="flex flex-col gap-5">
            <Slider label="목표" value={goalMan} display={money(goal)} min={1000} max={20_000} step={500} color={INCOME} onChange={setGoalMan} />
            <Slider
              label="한 달 지출 상한"
              value={capMan}
              display={`${capMan.toLocaleString("ko-KR")}만원`}
              min={10}
              max={Math.max(100, recentExpenseMan * 2)}
              step={10}
              color={CAP}
              onChange={setCapMan}
              hint={`최근 4개월 평균 ${money(review.recent.expense)}`}
            />
          </div>

          <div>
            <div className="flex h-4 overflow-hidden rounded-full bg-bg-neutral-weak" aria-hidden>
              {steps.map((s) => <div key={s.color} className="h-full" style={{ width: `${barWidth(s)}%`, backgroundColor: s.color }} />)}
            </div>
            <ul className="mt-3 divide-y divide-hairline2 text-[14px]">
              {steps.map((s) => (
                <li key={s.color} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-2 text-ink"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />{s.label}</span>
                  <span className="shrink-0 font-bold tabular-nums text-ink">{s.color !== INCOME && s.value > 0 ? "+" : ""}{money(s.value)}</span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-3 py-2.5">
                <span className="flex items-center gap-2 text-ink"><span aria-hidden className="size-2.5 shrink-0 rounded-full border border-stroke-neutral-subtle bg-bg-neutral-weak" />목표까지 모자란 돈</span>
                <span className={`shrink-0 font-extrabold tabular-nums ${plan.gap > 0 ? "text-fg-critical" : "text-fg-positive"}`}>{plan.gap > 0 ? money(plan.gap) : "없음"}</span>
              </li>
            </ul>
          </div>
        </div>

        <h3 className="mt-6 text-[15px] font-extrabold text-ink">이렇게 해 보세요</h3>
        <ul className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { title: "한 달 지출", value: `${capMan.toLocaleString("ko-KR")}만원까지`, note: "여행·운동·선물·쇼핑처럼 고를 수 있는 지출부터 줄여요." },
            { title: "월급날 먼저 저축", value: `월 ${money(plan.monthlySetAside)}`, note: review.bonus > 0 ? `상여(올해 ${money(review.bonus)})는 모두 저축해요.` : "쓰고 남은 돈이 아니라 먼저 떼어 둬요." },
            plan.gap > 0
              ? { title: "더 벌어야 할 돈", value: `월 ${money(plan.gap / 12)}`, note: `어렵다면 목표를 ${money(Math.max(0, Math.floor(man(reached) / 500) * 500 * 10_000))}으로 낮춰 보세요.` }
              : { title: "여유", value: money(reached - goal), note: "목표를 더 높여도 좋아요." },
          ].map((x) => (
            <li key={x.title} className="rounded-r3 bg-bg-neutral-weak p-4">
              <p className="text-[12px] text-ink-muted">{x.title}</p>
              <p className="mt-0.5 text-[18px] font-extrabold tabular-nums text-ink">{x.value}</p>
              <p className="mt-1 text-[13px] leading-5 text-ink-muted">{x.note}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[12px] leading-5 text-ink-muted">최근 4개월 평균 수입({money(review.recent.income)}){review.bonus > 0 ? "에 올해 상여를 더해" : "으로"} 계산했어요. 이사 같은 큰 지출은 들어 있지 않아요.</p>
      </section>}
    </div>
  );
}
