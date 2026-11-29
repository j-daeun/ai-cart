interface Props {
  position: number;
  estimatedWaitSecs: number;
}

/**
 * 대기 순번과 예상 대기 시간 표시 컴포넌트 — FR-002, FR-004
 * aria-live="polite": 폴링마다 갱신하되 스크린리더가 현재 읽는 내용을 방해하지 않음
 * aria-atomic="true": 순번·대기 시간을 한 덩어리로 읽어 정보가 잘림 없이 전달됨
 */
export default function QueuePosition({ position, estimatedWaitSecs }: Props) {
  const waitMin = Math.ceil(estimatedWaitSecs / 60);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="queue-position"
      className="text-center"
    >
      <p className="text-4xl font-bold text-gray-800" aria-label={`현재 대기 순번 ${position}번`}>
        {position}번
      </p>
      <p className="mt-2 text-sm text-gray-500">
        {estimatedWaitSecs < 60
          ? `약 ${estimatedWaitSecs}초 남았습니다`
          : `약 ${waitMin}분 남았습니다`}
      </p>
    </div>
  );
}
