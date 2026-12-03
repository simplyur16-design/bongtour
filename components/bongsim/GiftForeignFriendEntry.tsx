"use client";

type Props = {
  className?: string;
  onClick?: () => void;
  /** outline: 이모지 없는 테두리 버튼 + 안내 한 줄(eSIM 랜딩 12/03 시안) */
  variant?: "card" | "outline";
};

export function GiftForeignFriendEntry({ className = "", onClick, variant = "card" }: Props) {
  if (variant === "outline") {
    return (
      <div className={className}>
        <button
          type="button"
          onClick={() => onClick?.()}
          className="flex min-h-[3.5rem] w-full items-center justify-center rounded-full border-2 border-[#1F1B2D] bg-white px-5 text-[17px] font-bold text-[#1F1B2D] transition hover:bg-slate-50 active:scale-[0.99]"
        >
          외국인 친구에게 eSIM 선물하기
        </button>
        <p className="mt-2 text-center text-[16px] leading-[1.5] text-slate-600">
          나라·요금을 고른 뒤 결제 화면에서 「선물하기」를 켜 주세요.
        </p>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onClick?.()}
      className={`w-full rounded-2xl border-2 border-dashed border-violet-300/90 bg-gradient-to-br from-violet-50 via-white to-sky-50 px-4 py-4 text-left shadow-sm ring-1 ring-violet-100/80 transition hover:border-violet-400 active:scale-[0.99] sm:px-5 sm:py-5 ${className}`}
      aria-label="외국인 친구에게 eSIM 선물하기"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-xl shadow-sm ring-1 ring-violet-100" aria-hidden>
          🎁
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-wide text-violet-700/90">대한민국 출발 · 선물 전용</p>
          <p className="mt-1 text-[15px] font-bold leading-snug text-violet-950 sm:text-[16px]">외국인 친구에게 eSIM 선물하기</p>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-600">
            상품을 고른 뒤 결제 화면에서 「선물하기」를 켜고 받는 분 연락처를 입력하세요.
          </p>
        </div>
      </div>
    </button>
  );
}
