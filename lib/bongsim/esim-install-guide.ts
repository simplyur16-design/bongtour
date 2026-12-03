/**
 * eSIM 설치 안내·여행자 인증 경로.
 * REGRESSION-FREEZE[bongsim-esim-install-guide-pages]: 설치 안내 공개·인증은 메뉴 밖 — manifest
 */
export const ESIM_INSTALL_GUIDE_PATH = "/travel/esim/guide/install";
export const ESIM_TRAVELER_AUTH_PATH = "/travel/esim/guide/traveler-auth";

/** 화면에는 이 주소만 두고, 이름은 데이터 라벨을 쓴다. */
export const ESIM_INSTALL_CS_URL = "https://www.usimsa.com/board/contact-channel/";

export const ESIM_INSTALL_FAQ_QUESTION = "eSIM 설치 방법";

/**
 * 여행자 인증 안내 문장. 유심사 공식 안내(ICCID 8985234)만 쓴다. 챗봇도 이 배열만 읽는다.
 * 출처: https://docs.channel.io/usimsa-cx-guide/ko/articles/usimsa_traveler_verification-633644b8
 * 사장님 12/3 16:29 상품별 배지 내림, 16:32 단계 예시.
 */
/** 기본으로 보여주는 1~3줄 요약. 단계는 ESIM_TRAVELER_AUTH_BULLETS 그대로. */
export const ESIM_TRAVELER_AUTH_SUMMARY =
  "대만·홍콩에서 쓸 때 ICCID가 8985234로 시작하면 여행자 인증이 필요해요. ICCID는 바우처 하단 '구매정보'에서 확인할 수 있어요.";

/** FAQ 기본 1줄. 사실은 SUMMARY의 첫 문장과 같다. */
export const ESIM_TRAVELER_AUTH_LINE =
  "대만·홍콩에서 쓸 때 ICCID가 8985234로 시작하면 여행자 인증이 필요해요.";

export const ESIM_TRAVELER_AUTH_BULLETS = [
  "대만·홍콩에서 쓸 때, 받은 바우처의 ICCID가 8985234로 시작하면 여행자 인증이 필요해요. 일부 상품은 인증이 필요하지 않을 수 있으니, 먼저 ICCID를 확인해 주세요.",
  "1. ICCID 쉽게 확인하는 법",
  "이메일로 받은 바우처라면, 아래쪽 '구매정보'에서 번호를 찾으면 돼요.",
  "알림톡으로 받은 바우처라면, 그 안에 있는 번호예요.",
  "홈페이지라면, 아래쪽 '내 데이터'를 누른 다음 나라 이름 아래에 있는 번호가 8985234로 시작하는지 보면 돼요.",
  "2. ICCID가 8985234로 시작하면 인증이 필요해요. 예: 8985234xxxxxxxxxxxx → 인증 필요. 8985235나 90000으로 시작하면 인증이 필요 없어요. 예: 8985235xxxxxxxxxxxx, 90000xxxxxxxxxxxxxx → 인증 불필요.",
  "3. eSIM을 휴대폰에 설치한 뒤(USIM은 끼운 뒤) https://global.cmlink.com/en/real-name 에 들어가 주세요.",
  "4. ICCID 입력칸에 번호를 넣고 여권 정보 인증을 진행해 주세요. 여권 사진은 그림자나 빛반사 없이, 가장자리 4면이 잘리지 않게, 사각형이 반듯하게 찍어 주세요. ICCID는 한 번에 3개까지 인증할 수 있어요(+ Add). 미성년자는 직접 인증할 수 없으니, 보호자가 대신 등록해 주세요.",
  "5. 승인 여부는 인증할 때 적어 주신 이메일에서 확인할 수 있어요. 여행자 인증이 필요한 경우, 국내에서 설치와 인증을 미리 마쳐도 날짜 차감은 시작되지 않아요.",
] as const
