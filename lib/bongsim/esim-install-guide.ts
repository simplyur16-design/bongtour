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
export const ESIM_TRAVELER_AUTH_BULLETS = [
  "대만·홍콩에서 쓸 때, 받은 바우처의 ICCID가 8985234로 시작하면 여행자 인증이 필요합니다. 일부 상품은 인증이 필요하지 않을 수 있으니 ICCID를 확인하세요.",
  "1. 이메일 바우처 하단 '구매정보', 알림톡 바우처, 또는 홈페이지 하단 '내 데이터'에서 ICCID를 확인하세요.",
  "2. ICCID가 8985234로 시작하면 인증이 필요합니다. 예: 8985234xxxxxxxxxxxx → 인증 필요. 8985235 또는 90000으로 시작하면 인증이 필요하지 않습니다. 예: 8985235xxxxxxxxxxxx, 90000xxxxxxxxxxxxxx → 인증 불필요.",
  "3. eSIM을 기기에 설치한 뒤(USIM은 장착한 뒤) https://global.cmlink.com/en/real-name 에 접속하세요.",
  "4. ICCID 입력칸에 번호를 넣고 여권 정보 인증을 진행하세요. 여권 사진은 그림자나 빛반사 없이, 가장자리 4면이 잘리지 않게, 사각형이 반듯하게 찍어 주세요. ICCID는 한 번에 3개까지 인증할 수 있습니다(+ Add). 미성년자는 인증할 수 없으니 보호자가 대신 등록해 주세요.",
  "5. 승인 여부는 인증할 때 입력한 이메일로 확인할 수 있습니다. 여행자 인증이 필요한 경우, 국내에서 설치와 인증을 미리 완료해도 날짜 차감이 시작되지 않습니다.",
] as const
