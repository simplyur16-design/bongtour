import { USIMSA_CX_CONTACT_URL } from "@/lib/bongsim/constants";
import { ESIM_VERIFICATION_GUIDE_HOURS } from "@/components/bongsim/esim/EsimVerificationGuideContent";

type Props = {
  className?: string;
  /** true: 제목·보조 안내 포함 (기본), false: 버튼·보조만 */
  showHeading?: boolean;
};

/** eSIM 구매 전·가이드·혜택 등 — 고객센터는 유심사 문의 페이지만 (11/14 00:16) */
export function EsimBongsimCsLinks({
  className = "mt-3 flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center",
  showHeading = true,
}: Props) {
  return (
    <div className={className}>
      {showHeading ? (
        <p className="w-full text-sm font-semibold text-slate-800">
          {ESIM_VERIFICATION_GUIDE_HOURS}
        </p>
      ) : null}
      <a
        href={USIMSA_CX_CONTACT_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-10 items-center text-sm font-medium text-teal-700 underline decoration-teal-300 underline-offset-4 transition hover:text-teal-800 hover:decoration-teal-500"
      >
        고객센터
      </a>
      <p className="w-full text-xs leading-relaxed text-slate-500 sm:text-sm">
        챗봇·고객센터 24시간 운영. 불편사항은 마이페이지 → 내 eSIM에서도 문의할 수 있어요.
      </p>
    </div>
  );
}
