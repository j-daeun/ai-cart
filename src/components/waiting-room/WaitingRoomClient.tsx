"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { QueuePollResponse } from "@/types/queue";
import { calcPollDelay } from "@/lib/queue/polling";
import { calcBackoffDelay } from "@/lib/queue/backoff";
import QueuePosition from "./QueuePosition";

// sessionStorage 키 이름을 상수로 관리 (FR-003)
const QUEUE_TOKEN_KEY = "queue_token";

interface Props {
  returnTo: string;
}

/**
 * 대기 화면 클라이언트 컴포넌트 — FR-001~FR-005
 * - mount 시 POST /api/queue로 토큰 발급 (sessionStorage에 없으면)
 * - GET /api/queue/[token] 반복 폴링
 * - can_proceed=true: admission_token 쿠키를 Set-Cookie로 받고 returnTo로 이동
 * - 오류 시 지수 백오프 + ±20% jitter
 */
export default function WaitingRoomClient({ returnTo }: Props) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [estimatedWaitSecs, setEstimatedWaitSecs] = useState<number | null>(null);
  const [canProceed, setCanProceed] = useState(false);
  const [isReady, setIsReady] = useState(false);

  const errorAttemptRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  const poll = useCallback(
    async (queueToken: string) => {
      if (!isMountedRef.current) return;

      try {
        const res = await fetch(`/api/queue/${queueToken}`);

        if (!isMountedRef.current) return;

        if (!res.ok) {
          if (res.status === 404) {
            // 토큰 만료 → 새 토큰 발급 (FR-003: 새로고침해도 sessionStorage 토큰 재사용)
            sessionStorage.removeItem(QUEUE_TOKEN_KEY);
            setToken(null);
            return;
          }
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as QueuePollResponse;
        errorAttemptRef.current = 0;

        setPosition(data.position);
        setEstimatedWaitSecs(data.estimatedWaitSecs);

        if (data.canProceed) {
          setCanProceed(true);
          setIsReady(true);
          // Set-Cookie는 서버 응답에 포함됨. 브라우저가 자동 저장.
          const dest = returnTo || "/checkout";
          router.push(dest);
          return;
        }

        // Retry-After 헤더 존재 시 우선 사용
        const retryAfterSec = res.headers.get("Retry-After");
        const retryAfterMs = retryAfterSec ? parseInt(retryAfterSec, 10) * 1000 : undefined;
        const delay = calcPollDelay(data.nextPollAfterMs, retryAfterMs);

        timerRef.current = setTimeout(() => poll(queueToken), delay);
      } catch {
        if (!isMountedRef.current) return;

        const delay = calcBackoffDelay(errorAttemptRef.current);
        errorAttemptRef.current += 1;
        timerRef.current = setTimeout(() => poll(queueToken), delay);
      }
    },
    [router, returnTo],
  );

  // 토큰 발급 또는 sessionStorage 재사용
  useEffect(() => {
    isMountedRef.current = true;

    async function initToken() {
      const saved = sessionStorage.getItem(QUEUE_TOKEN_KEY);
      if (saved) {
        setToken(saved);
        return;
      }

      try {
        const res = await fetch("/api/queue", { method: "POST" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { token: newToken } = (await res.json()) as { token: string };
        sessionStorage.setItem(QUEUE_TOKEN_KEY, newToken);
        if (isMountedRef.current) setToken(newToken);
      } catch {
        // 토큰 발급 실패 — 재시도 없이 대기 화면 유지
      }
    }

    void initToken();

    return () => {
      isMountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // 토큰이 생기면 폴링 시작
  useEffect(() => {
    if (!token) return;

    void poll(token);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [token, poll]);

  return (
    <div
      className="flex flex-col items-center justify-center min-h-dvh px-4 py-8 max-w-full overflow-x-hidden"
      data-testid="waiting-room"
    >
      <h1 className="text-xl font-semibold text-gray-800 mb-6">잠시만 기다려 주세요</h1>

      {position !== null && estimatedWaitSecs !== null ? (
        <QueuePosition position={position} estimatedWaitSecs={estimatedWaitSecs} />
      ) : (
        <p className="text-gray-500 text-sm" aria-live="polite">
          대기열에 등록 중...
        </p>
      )}

      <p className="mt-6 text-xs text-gray-400 text-center max-w-xs">
        새로고침해도 순번이 유지됩니다
      </p>

      {/* can_proceed 시 스크린리더 안내 — role="status"로 별도 영역 */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {isReady && "입장 순서가 되었습니다. 결제 화면으로 이동합니다."}
        {canProceed && !isReady && "입장 순서가 되었습니다."}
      </div>
    </div>
  );
}
