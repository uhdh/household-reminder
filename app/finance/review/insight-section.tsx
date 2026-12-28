"use client";

import type { SpendingInsight } from "@/lib/spending-insight";
import { money } from "./money";

const dayLabel = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** 꼭 필요하지 않은데 돈이 많이 들어간 곳과, 식비를 줄이는 방법. */
export function InsightSection({ insight, names }: { insight: SpendingInsight; names: Record<string, string> }) {
  const splurgeTotal = insight.splurges.reduce((sum, s) => sum + s.amount, 0);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {insight.splurges.length > 0 && (
        <section className="seed-card p-5 shadow-none sm:p-6" aria-labelledby="review-splurge">
          <h2 id="review-splurge" className="text-[18px] font-extrabold text-ink">안 써도 됐을 수 있는 돈</h2>
          <p className="mt-1 text-[13px] text-ink-muted">외식·여행·취미·공연·옷에서 10만원 넘게 쓴 곳이에요. 누르면 내역이 보여요. 모두 <b className="text-ink">{money(splurgeTotal)}</b></p>
          <ol className="mt-3 divide-y divide-hairline2">
            {insight.splurges.map((s) => (
              <li key={`${s.group}-${s.place}`}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-ink">{s.place}</span>
                      <span className="text-[12px] text-ink-muted">
                        {s.group} · {s.when} · {s.personIds.map((id) => names[id] ?? id).join(", ")} <span aria-hidden className="inline-block transition-transform group-open:rotate-180">▾</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-[15px] font-extrabold tabular-nums text-ink">{money(s.amount)}</span>
                  </summary>
                  <ul className="mb-2.5 flex max-h-72 flex-col gap-1 overflow-y-auto rounded-r2 bg-bg-neutral-weak px-3 py-2 text-[12px]">
                    {s.items.map((i, index) => (
                      <li key={index} className="flex gap-3">
                        <span className="w-16 shrink-0 tabular-nums text-ink-muted">{dayLabel(i.date)}</span>
                        <span className="min-w-0 flex-1 truncate text-ink">{i.note}</span>
                        <span className="shrink-0 tabular-nums text-ink">{Math.round(i.amount).toLocaleString("ko-KR")}원</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
      {insight.foodTips.length > 0 && (
        <section className="seed-card p-5 shadow-none sm:p-6" aria-labelledby="review-food">
          <h2 id="review-food" className="text-[18px] font-extrabold text-ink">식비, 이렇게 줄여 보세요</h2>
          <p className="mt-1 text-[13px] text-ink-muted">많이 아끼는 순서예요. 다 지키면 1년에 <b className="text-ink">{money(insight.foodTips.reduce((sum, t) => sum + t.yearlySaving, 0))}</b></p>
          <ol className="mt-3 divide-y divide-hairline2">
            {insight.foodTips.map((t) => (
              <li key={t.title} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-semibold text-ink">{t.title}</span>
                  <span className="shrink-0 text-[15px] font-extrabold tabular-nums text-fg-positive">1년에 {money(t.yearlySaving)}</span>
                </div>
                <p className="mt-0.5 text-[12px] text-ink-muted">지금: {t.now}</p>
                <p className="mt-0.5 text-[13px] text-ink">{t.action}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
