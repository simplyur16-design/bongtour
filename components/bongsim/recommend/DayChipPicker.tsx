"use client";

import { TripDayChipScrollRow } from "@/components/bongsim/recommend/TripDayChipScrollRow";
import {
  resolveDayChipVisualState,
  type DayChipVisualState,
} from "@/lib/bongsim/recommend/day-chip-visual-state";

export type { DayChipVisualState };
export { resolveDayChipVisualState };

type Props = {
  value: number | null;
  onChange: (days: number) => void;
  /** 카탈로그에 존재하는 일수만 — 빈 배열이면 안내 문구 */
  options: number[];
  /** 목적지별 기본 일수 — 선택 전 연한 파란 틴트 */
  recommendedDay?: number | null;
  label?: string;
  className?: string;
  /** 간결형: 큰 제목 + 선택 일수 한 줄 요약 (12/03 요금 화면 시안) */
  concise?: boolean;
};

/** usimsa·simplyur 혼합 — 개별 테두리 칩 + 선택 시 채움 + 기본일 틴트 + 스크롤 fade */
export function DayChipPicker({
  value,
  onChange,
  options,
  recommendedDay = null,
  label,
  className,
  concise = false,
}: Props) {
  if (options.length === 0) {
    return (
      <div className={className}>
        {label ? (
          <p className="text-[15px] font-semibold tracking-[-0.02em] text-[#111]">{label}</p>
        ) : null}
        <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] text-slate-600">
          선택 가능한 이용 일수를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      {label ? (
        <p
          className={
            concise
              ? "text-[20px] font-bold leading-[1.4] text-[#1F1B2D]"
              : "text-[15px] font-semibold tracking-[-0.02em] text-[#111]"
          }
        >
          {label}
        </p>
      ) : null}
      <div className="mt-3">
        <TripDayChipScrollRow
          options={options}
          value={value}
          onChange={onChange}
          recommendedDay={recommendedDay}
        />
      </div>
      {/* REGRESSION-FREEZE[bongsim-esim-duration-activation-copy]: 오늘 시작 혼동 금지 — manifest */}
      {concise ? (
        <p className="mt-2 text-[16px] leading-[1.5] text-slate-600">
          {value != null
            ? `${value}일 = 개통 후 ${value * 24}시간 · 오늘부터 쓰는 일정이 아닙니다`
            : "N일 = 개통 후 N×24시간 · 오늘부터 쓰는 일정이 아닙니다"}
        </p>
      ) : (
      <p className="mt-2 text-[13px] text-[#999]">
        판매 중인 요금제 일수만 표시됩니다 · N일=개통(활성화) 후 N×24시간 · 오늘부터 쓰는 일정이 아닙니다
        (상품별 상이)
      </p>
      )}
    </div>
  );
}
