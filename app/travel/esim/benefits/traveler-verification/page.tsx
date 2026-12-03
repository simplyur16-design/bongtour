import type { Metadata } from "next";
import { buildEsimSearchMetadata, esimSearchTitle } from "@/lib/seo/esim-search-metadata";
import { EsimBenefitPageShell } from "@/components/bongsim/EsimBenefitPageShell";
import { TravelerAuthFaqFold } from "@/components/bongsim/esim/TravelerAuthFaqFold";
import { ESIM_TRAVELER_AUTH_SUMMARY } from "@/lib/bongsim/esim-install-guide";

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
      subtitle={ESIM_TRAVELER_AUTH_SUMMARY}
      introHeading="여행자 인증이란"
      intro={ESIM_TRAVELER_AUTH_SUMMARY}
      introBullets={[]}
      countriesHeading=""
      countriesText=""
      noticeHeading="인증 페이지"
      noticeLink={{
        href: TRAVELER_VERIFICATION_URL,
        label: "여행자 인증 페이지 열기",
      }}
      noticeItems={[]}
    >
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:mt-8 lg:p-6">
        <h2 className="text-lg font-bold lg:text-xl">인증 방법</h2>
        <TravelerAuthFaqFold />
      </section>
    </EsimBenefitPageShell>
  );
}
