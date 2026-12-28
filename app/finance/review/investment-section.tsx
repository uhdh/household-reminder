"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { InvestmentReview } from "@/lib/investment-review";
import { formatSignedPct } from "@/lib/finance-format";
import { money } from "./money";

const GAIN = "#2fbf8a";
const LOSS = "#f0616d";
const tick = { fontSize: 11, fill: "var(--finance-ink-muted)" };
const signed = (won: number) => `${won > 0 ? "+" : ""}${money(won)}`;
const tone = (n: number) => (n < 0 ? "text-fg-critical" : "text-fg-positive");
const monthLabel = (month: string) => `${Number(month.slice(5))}월`;

/** 투자 결산: 원금 대비 수익률, 월말 흐름, 어떤 업종·상품이 벌고 잃었는지. */
export function InvestmentSection({ review }: { review: InvestmentReview }) {
  const last = review.points[review.points.length - 1];
  const first = review.points[0];
  const chart = review.points.map((p) => ({ label: monthLabel(p.month), pct: Number(p.gainPct.toFixed(1)) }));
  const biggest = Math.max(...review.sectors.map((s) => Math.abs(s.gain)), 1);
  const worst = review.sectors[review.sectors.length - 1];
  const mostlyOneSector = review.gain < 0 && review.sectors.length > 1 && worst.gain <= review.gain * 0.5;
  const winners = review.products.filter((p) => p.gain > 0).slice(0, 3);
  const losers = review.products.filter((p) => p.gain < 0).slice(-3).reverse();

  return (
    <section className="seed-card p-5 shadow-none sm:p-7" aria-labelledby="review-invest">
      <h2 id="review-invest" className="text-[20px] font-extrabold text-ink">투자는 어땠나</h2>
      <p className={`mt-3 text-[36px] font-extrabold leading-tight tabular-nums ${tone(review.gain)}`}>{formatSignedPct(review.gainPct)}</p>
      <p className="mt-1 text-[14px] text-ink-muted">
        {monthLabel(last.month)} 말 기준 <b className="text-ink">{signed(review.gain)}</b> · 넣은 돈 {money(review.cost)} → 지금 {money(review.value)}
      </p>
      {mostlyOneSector && (
        <p className="mt-3 rounded-r3 bg-bg-neutral-weak px-4 py-3 text-[14px] text-ink">
          손실이 가장 큰 곳은 <b>{worst.name}</b>({money(worst.gain)})이고, 투자금의 {Math.round((worst.value / review.value) * 100)}%가 여기 있어요. 이곳을 빼면 <b className={tone(review.gain - worst.gain)}>{signed(review.gain - worst.gain)}</b>이에요.
        </p>
      )}

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {chart.length > 1 && (
          <div className="min-w-0">
            <h3 className="mb-2 text-[14px] font-bold text-ink">월말 수익률</h3>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--finance-hairline2)" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={tick} padding={{ left: 12, right: 12 }} />
                <YAxis axisLine={false} tickLine={false} width={40} tickFormatter={(v) => `${v}%`} tick={tick} />
                <Tooltip
                  contentStyle={{ backgroundColor: "var(--seed-color-bg-layer-floating)", border: "1px solid var(--seed-color-stroke-neutral-muted)", borderRadius: 10, fontSize: 12, color: "var(--seed-color-fg-neutral)" }}
                  formatter={(value) => [formatSignedPct(Number(value)), "수익률"]}
                />
                <ReferenceLine y={0} stroke="var(--finance-ink-muted)" strokeDasharray="4 4" />
                <Line dataKey="pct" stroke={review.gain < 0 ? LOSS : GAIN} strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <div>
          <h3 className="mb-2 text-[14px] font-bold text-ink">어디서 벌고 잃었나</h3>
          <ul className="flex flex-col gap-2.5">
            {review.sectors.map((s) => (
              <li key={s.name}>
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate font-semibold text-ink">{s.name}</span>
                  <span className="shrink-0 tabular-nums">
                    <b className={tone(s.gain)}>{signed(s.gain)}</b>
                    {s.gainPct !== null && <span className="ml-1.5 text-ink-muted">{formatSignedPct(s.gainPct)}</span>}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg-neutral-weak" aria-hidden>
                  <div className="h-full rounded-full" style={{ width: `${(Math.abs(s.gain) / biggest) * 100}%`, backgroundColor: s.gain < 0 ? LOSS : GAIN }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[
          { title: "잘한 투자", list: winners },
          { title: "아쉬운 투자", list: losers },
        ].filter((g) => g.list.length > 0).map((g) => (
          <div key={g.title} className="rounded-r3 bg-bg-neutral-weak p-4">
            <h3 className="text-[13px] font-bold text-ink">{g.title}</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-[13px]">
              {g.list.map((p) => (
                <li key={p.name} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate text-ink">{p.name}</span>
                  <span className="shrink-0 tabular-nums">
                    <b className={tone(p.gain)}>{signed(p.gain)}</b>
                    {p.gainPct !== null && <span className="ml-1.5 text-ink-muted">{formatSignedPct(p.gainPct)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[12px] leading-5 text-ink-muted">
        파일을 올린 {monthLabel(first.month)} 말부터의 기록이에요. 지금 들고 있는 상품만 계산했고, 이미 팔아서 생긴 손익과 받은 배당은 빠져 있어요.
      </p>
    </section>
  );
}
