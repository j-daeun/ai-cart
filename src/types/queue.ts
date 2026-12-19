// POST /api/queue 응답
export type IssueTokenResponse = {
  token: string; // QueueToken — sessionStorage에 저장
};

// GET /api/queue/[token] 응답 (can_proceed=false)
export type QueuePositionResponse = {
  position: number; // 현재 대기 순번
  estimatedWaitSecs: number; // 예상 대기 시간 (초)
  canProceed: false;
  nextPollAfterMs: number; // 다음 조회 권장 간격 (ms)
};

// GET /api/queue/[token] 응답 (can_proceed=true)
export type QueueReadyResponse = {
  position: 0;
  estimatedWaitSecs: 0;
  canProceed: true;
  nextPollAfterMs: number;
  admissionToken: string; // Set-Cookie로도 동시 전달됨
};

export type QueuePollResponse = QueuePositionResponse | QueueReadyResponse;

// 클라이언트 sessionStorage 저장 구조
export type QueueSession = {
  token: string; // QueueToken
  savedAt: number; // Date.now()
};
