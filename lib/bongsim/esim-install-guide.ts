/**
 * eSIM 설치 안내·여행자 인증 경로.
 * REGRESSION-FREEZE[bongsim-esim-install-guide-pages]: 설치 안내 공개·인증은 메뉴 밖 — manifest
 */
export const ESIM_INSTALL_GUIDE_PATH = "/travel/esim/guide/install";
export const ESIM_TRAVELER_AUTH_PATH = "/travel/esim/guide/traveler-auth";

/** 화면에는 이 주소만 두고, 이름은 데이터 라벨을 쓴다. */
export const ESIM_INSTALL_CS_URL = "https://www.usimsa.com/board/contact-channel/";

export const ESIM_INSTALL_FAQ_QUESTION = "eSIM 설치 방법";

/** 여행자 인증 화면 문장. 상품 목록 신원인증(KYC) O/X 원문만 쓴다. 챗봇도 이 배열만 읽는다. */
export const ESIM_TRAVELER_AUTH_BULLETS = [
  "상품 목록의 신원인증(KYC)이 O인 상품만 여행자 인증이 필요합니다.",
  "해당되는 나라는 홍콩, 마카오, 대만입니다. 같은 나라 상품이어도 신원인증이 X이면 인증이 필요 없습니다.",
  "중국 본토 단독 상품은 신원인증이 X이며, 여행자 인증이 필요 없습니다.",
  "홍콩/마카오, 중국/홍콩/마카오, 아시아 13개국, 글로벌 151개국, BIZ 글로벌 151개국 상품 중에도 신원인증이 O인 상품이 있습니다.",
] as const
