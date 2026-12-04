"use client";

import { useActionState } from "react";
import { ActionButton, FeedbackMessage } from "@/components/ui";
import { aiAccuracyAction, aiClassifyAction, type AiAccuracyState, type AiClassifyState } from "./actions";

const initialState: AiClassifyState = {};
const initialAccuracyState: AiAccuracyState = {};
const formatAmount = (amount: number) => `${Math.abs(amount).toLocaleString("ko-KR")}원`;

// 규칙·매핑으로도 미분류로 남은 거래를 AI(Claude)에게 맡기는 카드. 새로 올리는 거래는 업로드 때 자동으로 분류되고,
// 이 버튼은 이미 쌓여 있는 미분류 거래용이다. AI가 고른 분류도 직접 고치면 그 분류가 우선한다.
export function AiClassifyCard({ enabled }: { enabled: boolean }) {
  const [state, action, isPending] = useActionState(aiClassifyAction, initialState);
  const [accuracy, accuracyAction, isChecking] = useActionState(aiAccuracyAction, initialAccuracyState);
  const report = accuracy.report;

  return (
    <div className="seed-card p-5 shadow-none sm:p-7">
      <h2 className="mb-1 text-[18px] font-extrabold text-ink">AI로 미분류·기타 분류</h2>
      <p className="mb-4 text-[14px] text-ink-muted">
        규칙으로 분류되지 않았거나 &quot;기타&quot;로 뭉뚱그려진 거래를 AI가 이 가구의 카테고리와 지금까지의 분류를 보고 다시
        분류해요. 확실하지 않은 거래는 그대로 남겨요. 거래 적요·금액이 Anthropic(Claude)으로 전송돼요.
      </p>

      {!enabled && (
        <FeedbackMessage tone="critical" className="mb-4">
          서버에 ANTHROPIC_API_KEY가 설정되지 않아 지금은 쓸 수 없어요.
        </FeedbackMessage>
      )}
      {state.error && <FeedbackMessage tone="critical" className="mb-4">{state.error}</FeedbackMessage>}
      {state.attempted !== undefined && (
        <FeedbackMessage tone="positive" className="mb-4">
          {state.attempted === 0
            ? "AI가 볼 미분류·기타 거래가 없습니다."
            : `미분류·기타 ${state.attempted}건 중 ${state.classified}건을 AI가 분류했습니다.`}
        </FeedbackMessage>
      )}

      <div className="flex flex-wrap gap-2">
        <form action={action}>
          <ActionButton type="submit" className="min-h-11 px-4 py-2" disabled={!enabled || isPending}>
            {isPending ? "분류하는 중..." : "AI로 분류하기"}
          </ActionButton>
        </form>
        <form action={accuracyAction}>
          <ActionButton type="submit" variant="secondary" className="min-h-11 px-4 py-2" disabled={!enabled || isChecking}>
            {isChecking ? "점검하는 중..." : "정확도 점검"}
          </ActionButton>
        </form>
      </div>
      <p className="mt-2 text-[12px] text-ink-muted">
        정확도 점검: 직접 고친 거래(가맹점마다 1건, 최대 60건)를 정답을 숨기고 AI에게 맡겨 비교해요. 분류는 바꾸지 않아요.
      </p>

      {accuracy.error && <FeedbackMessage tone="critical" className="mt-4">{accuracy.error}</FeedbackMessage>}
      {report && report.total === 0 && (
        <FeedbackMessage tone="neutral" className="mt-4">
          점검할 직접 고친 거래가 없어요. 거래 카테고리를 직접 몇 개 고친 뒤 다시 해 보세요.
        </FeedbackMessage>
      )}
      {report && report.total > 0 && (
        <div className="mt-4 rounded-r2 bg-bg-neutral-weak p-4 text-[14px]">
          <p className="font-bold text-ink">
            {report.total}건 중 {report.correct}건 일치 ({Math.round((report.correct / report.total) * 100)}%)
          </p>
          <p className="mt-1 text-[12px] text-ink-muted">
            판단 보류 {report.unsure}건(실제 분류에서는 그대로 남음) · 다르게 분류 {report.mismatches.length}건
          </p>
          {report.mismatches.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13px]">
              {report.mismatches.map((m, i) => (
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="text-ink">{m.description}</span>
                  <span className="text-ink-muted">{formatAmount(m.amount)}</span>
                  <span className="text-ink-muted">
                    내 분류 <b className="text-ink">{m.expected}</b> → AI <b className="text-fg-critical">{m.predicted}</b>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
