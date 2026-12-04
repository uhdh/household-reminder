"use client";

import { useActionState } from "react";
import { ActionButton } from "@/components/ui";
import { aiClassifyAction, type AiClassifyState } from "../settings/actions";

const initialState: AiClassifyState = {};

// 연지출 변동비 차트의 "기타"(미분류 포함)를 AI로 다시 분류하는 작은 버튼. 설정의 AI 분류 카드와 같은 동작이다.
export function AiReclassifyButton() {
  const [state, action, isPending] = useActionState(aiClassifyAction, initialState);
  const message = state.error
    ? state.error
    : state.attempted === undefined
      ? null
      : state.attempted === 0
        ? "AI가 볼 기타 거래가 없어요."
        : `${state.attempted}건 중 ${state.classified}건 분류`;

  return (
    <form action={action} className="flex items-center gap-2">
      {message && (
        <span role="status" className={`text-[12px] ${state.error ? "text-fg-critical" : "text-ink-muted"}`}>
          {message}
        </span>
      )}
      <ActionButton type="submit" variant="secondary" className="min-h-9 px-3 py-1.5 text-[13px]" disabled={isPending}>
        {isPending ? "분류하는 중..." : "기타 AI로 분류"}
      </ActionButton>
    </form>
  );
}
