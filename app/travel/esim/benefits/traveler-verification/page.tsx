import type { Metadata } from "next";
import { buildEsimSearchMetadata, esimSearchTitle } from "@/lib/seo/esim-search-metadata";
import { EsimBenefitPageShell } from "@/components/bongsim/EsimBenefitPageShell";
import { ESIM_TRAVELER_AUTH_BULLETS } from "@/lib/bongsim/esim-install-guide";

const TRAVELER_VERIFICATION_URL = "https://global.cmlink.com/en/real-name";

export const metadata: Metadata = {
  ...buildEsimSearchMetadata({
    title: esimSearchTitle("여행자 인증(실명 인증) 안내"),
    description:
      "홍콩·마카오·대만 eSIM(여행용) 중 상품 목록 신원인증(KYC)이 O인 상품만 여행자 인증이 필요합니다. 중국 본토 단독 상품은 신원인증이 X입니다.",
    path: "/travel/esim/benefits/traveler-verification",
  }),
};

export default function EsimTravelerVerificationPage() {
  return (
    <EsimBenefitPageShell
      title="여행자 인증(실명 인증) 안내"
      subtitle="홍콩·마카오·대만 상품 중 신원인증(KYC)이 O인 경우만 여행자 인증이 필요해요"
      introHeading="여행자 인증이란"
      intro="상품 페이지의 신원인증(KYC) 값이 O이면 여행자 인증 대상입니다. X이면 인증이 필요 없습니다."
      introBullets={[...ESIM_TRAVELER_AUTH_BULLETS]}
      countriesHeading="내 상품이 인증 대상인지 확인"
      countriesText="상품 페이지의 신원인증(KYC) 항목이 O인지 확인해 주세요. 홍콩, 마카오, 대만 상품도 상품에 따라 X일 수 있습니다."
      noticeHeading="인증 방법"
      noticeLink={{
        href: TRAVELER_VERIFICATION_URL,
        label: "여행자 인증 페이지 열기 (홍콩·마카오·대만)",
      }}
      noticeItems={[
        "여권 사진은 그림자·빛반사 없이, 가장자리 4면이 잘리지 않게 반듯하게 촬영해 주세요.",
        "승인 여부는 인증 시 입력한 이메일로 확인할 수 있어요.",
        "ICCID는 한 번에 3개까지 등록할 수 있어요(+Add).",
        "미성년자는 보호자가 대신 등록해 주세요.",
      ]}
    />
  );
}
