import type { Metadata } from "next";
import { buildEsimSearchMetadata, esimSearchTitle } from "@/lib/seo/esim-search-metadata";
import { EsimBenefitPageShell } from "@/components/bongsim/EsimBenefitPageShell";
import { ESIM_TRAVELER_AUTH_BULLETS } from "@/lib/bongsim/esim-install-guide";

const TRAVELER_VERIFICATION_URL = "https://global.cmlink.com/en/real-name";

export const metadata: Metadata = {
  ...buildEsimSearchMetadata({
    title: esimSearchTitle("여행자 인증(실명 인증) 안내"),
    description:
      "대만·홍콩 eSIM(여행용)을 쓸 때 바우처 ICCID가 8985234로 시작하면 여행자 인증이 필요합니다. 인증 주소는 https://global.cmlink.com/en/real-name 입니다.",
    path: "/travel/esim/benefits/traveler-verification",
  }),
};

export default function EsimTravelerVerificationPage() {
  return (
    <EsimBenefitPageShell
      title="여행자 인증(실명 인증) 안내"
      subtitle="대만·홍콩에서 쓸 때, 바우처 ICCID가 8985234로 시작하면 여행자 인증이 필요해요"
      introHeading="여행자 인증이란"
      intro="일부 상품은 인증이 필요하지 않을 수 있어요. 받은 바우처의 ICCID가 8985234로 시작하는지만 확인해 주세요."
      introBullets={[...ESIM_TRAVELER_AUTH_BULLETS]}
      countriesHeading="ICCID 쉽게 확인하는 법"
      countriesText="이메일로 받은 바우처라면 아래쪽 '구매정보'에서 번호를 찾으면 돼요. 알림톡으로 받은 바우처라면 그 안에 있는 번호예요. 홈페이지라면 아래쪽 '내 데이터'를 누른 다음, 나라 이름 아래에 있는 번호가 8985234로 시작하는지 보면 돼요. 8985235나 90000으로 시작하면 인증이 필요 없어요."
      noticeHeading="인증 방법"
      noticeLink={{
        href: TRAVELER_VERIFICATION_URL,
        label: "여행자 인증 페이지 열기",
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
