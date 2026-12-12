/**
 * Pexels 검색 키워드 생성 — 관광지(명소) 우선, 규칙 기반 + 최소 보정.
 * 한국어 상품 메타를 Pexels에서 의미 있는 영어 검색어로 변환.
 * REGRESSION-FREEZE[pexels-keyword-taiwan-poi]: 대만·타이페이 routeText 한글 명소 — manifest
 * REGRESSION-FREEZE[schedule-segment-poi-oceania-japan-europe]: NZ·AU·일본·유럽·중동·남미 routeText 세그먼트 — manifest
 * REGRESSION-FREEZE[ybtour-nhatrang-dalat-route-kw]: 나트랑·달랏 패키지 POI — manifest
 * REGRESSION-FREEZE[register-schedule-trip-image-keyword-dedupe]: 퀸스타운(스) Queenstown alias — manifest
 * REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 보홀·세부·방콕·발리 한글 route — manifest
 * REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 사해≠Shanghai — Dead Sea (요르단) — manifest
 * REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 2030 live emptyKw route POI — manifest
 * REGRESSION-FREEZE[register-schedule-sea-poi-kw]: empty edge route must not keep other-day landmarks — manifest
 * REGRESSION-FREEZE[modetour-barcelona-lim-recital-day-owned-poi]: 바르셀로나 일차 스팟 — manifest
 * REGRESSION-FREEZE[pexels-normalize-da-nang-not-da]: 다낭·테를지 POI — Da Nang / Terelj National Park — manifest
 */

import { normalizeToPlaceName } from '@/lib/pexels-place-name-keyword'

/** 도시·지역명 → Pexels 검색용 영어 (소규모 매핑) */
const DESTINATION_MAP: Record<string, string> = {
  다낭: 'Da Nang',
  호이안: 'Hoi An',
  바나힐: 'Ba Na Hills',
  바나힐스: 'Ba Na Hills',
  방콕: 'Bangkok',
  파타야: 'Pattaya',
  치앙마이: 'Chiang Mai',
  푸켓: 'Phuket',
  싱가포르: 'Singapore',
  발리: 'Bali',
  세부: 'Cebu',
  보홀: 'Bohol',
  보라카이: 'Boracay',
  마닐라: 'Manila',
  마나도: 'Manado',
  비엔티안: 'Vientiane',
  방비엥: 'Vang Vieng',
  나트랑: 'Nha Trang',
  호치민: 'Ho Chi Minh',
  하노이: 'Hanoi',
  푸꾸옥: 'Phu Quoc',
  델리: 'Delhi',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Henan/Yogya/India/Lucerne dest bare — manifest
  낙양: 'Luoyang',
  개봉: 'Kaifeng',
  정주: 'Zhengzhou',
  족자카르타: 'Yogyakarta',
  우다이푸르: 'Udaipur',
  조드푸르: 'Jodhpur',
  루체른: 'Lucerne',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: residual14 dest bare cities — manifest
  대리: 'Dali',
  곤명: 'Kunming',
  카트만두: 'Kathmandu',
  포카라: 'Pokhara',
  나가르코트: 'Nagarkot',
  마두라이: 'Madurai',
  첸나이: 'Chennai',
  마드라스: 'Chennai',
  마이소르: 'Mysore',
  아르수아: 'Arzua',
  퀘백: 'Quebec',
  볼티모어: 'Baltimore',
  프레즈노: 'Fresno',
  포르토: 'Porto',
  깔라파테: 'Calafate',
  '엘 깔라파테': 'Calafate',
  칼라파테: 'Calafate',
  '엘 칼라파테': 'Calafate',
  도쿄: 'Tokyo',
  교토: 'Kyoto',
  오사카: 'Osaka',
  후쿠오카: 'Fukuoka',
  나고야: 'Nagoya',
  다카야마: 'Takayama',
  마츠야마: 'Matsuyama',
  유후인: 'Yufuin',
  벳푸: 'Beppu',
  히로시마: 'Hiroshima',
  가고시마: 'Kagoshima',
  미야자키: 'Miyazaki',
  사가: 'Saga',
  가라쓰: 'Karatsu',
  가라츠: 'Karatsu',
  사파: 'Sapa',
  삿포로: 'Sapporo',
  // REGRESSION-FREEZE[hanatour-register-schedule-2030]: 홋카이도 dest → Sapporo return/edge fill — manifest
  홋카이도: 'Sapporo',
  북해도: 'Sapporo',
  /** 공급사 표기 축약(삿포) — bare 방문도시 soft-dup용 (Odori Park 랜드마크는 POI 맵) */
  삿포: 'Sapporo',
  니가타: 'Niigata',
  칸자와: 'Kanazawa',
  /** 일본 나라(奈良)만 — mapDestination·POI는 koreanHaystackIncludesMapToken으로 부분매칭 차단 */
  나라: 'Nara',
  고베: 'Kobe',
  요코하마: 'Yokohama',
  하코다테: 'Hakodate',
  오타루: 'Otaru',
  센다이: 'Sendai',
  아그라: 'Agra',
  자이푸르: 'Jaipur',
  뭄바이: 'Mumbai',
  바라나시: 'Varanasi',
  오키나와: 'Okinawa',
  미야코지마: 'Miyakojima',
  제주: 'Jeju',
  제주도: 'Jeju',
  홍콩: 'Hong Kong',
  마카오: 'Macau',
  상하이: 'Shanghai',
  /** modetour routeText 허브 — POI 아님, movement 1일차 도시명 SSOT */
  상해: 'Shanghai',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 사해≠Shanghai — Dead Sea (요르단) — manifest
  // 「사해」를 상해 오타 별칭으로 쓰면 EMP135 등 중동 일정이 Shanghai로 환각한다.
  사해: 'Dead Sea Jordan',
  '사해 해변': 'Dead Sea Jordan',
  베이징: 'Beijing',
  북경: 'Beijing',
  // REGRESSION-FREEZE[register-schedule-trip-image-keyword-dedupe]: 장가계→Zhangjiajie return soft-dup — manifest
  장가계: 'Zhangjiajie',
  장사: 'Changsha',
  하와이: 'Hawaii',
  괌: 'Guam',
  사이판: 'Saipan',
  시드니: 'Sydney',
  멜버른: 'Melbourne',
  멜번: 'Melbourne',
  오클랜드: 'Auckland',
  로토루아: 'Rotorua',
  퀸즈타운: 'Queenstown',
  '퀸즈 타운': 'Queenstown',
  퀸스타운: 'Queenstown',
  '퀸스 타운': 'Queenstown',
  크라이스트처치: 'Christchurch',
  골드코스트: 'Gold Coast',
  '골드 코스트': 'Gold Coast',
  케언즈: 'Cairns',
  퍼스: 'Perth',
  브리즈번: 'Brisbane',
  울루루: 'Uluru',
  호주: 'Australia',
  뉴질랜드: 'New Zealand',
  리우데자네이로: 'Rio de Janeiro',
  리우데자네이루: 'Rio de Janeiro',
  마라케시: 'Marrakech',
  파리: 'Paris',
  스페인: 'Spain',
  산티아고: 'Santiago de Compostela',
  순례길: 'Camino de Santiago',
  마드리드: 'Madrid',
  테살로니키: 'Thessaloniki',
  아테네: 'Athens',
  세고비아: 'Segovia',
  톨레도: 'Toledo',
  루고: 'Lugo',
  사리아: 'Sarria',
  포르토마린: 'Portomarin',
  팔레스데레이: 'Palas de Rei',
  레온: 'Leon',
  바르셀로나: 'Barcelona',
  세비야: 'Seville',
  그라나다: 'Granada',
  런던: 'London',
  암스테르담: 'Amsterdam',
  두바이: 'Dubai',
  나이로비: 'Nairobi',
  케이프타운: 'Cape Town',
  아루샤: 'Arusha',
  이스탄불: 'Istanbul',
  이집트: 'Egypt',
  카이로: 'Cairo',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour EMP151 카이=카이로 truncation — Day2 empty 금지 — manifest
  카이: 'Cairo',
  암만: 'Amman',
  룩소르: 'Luxor',
  아스완: 'Aswan',
  후르가다: 'Hurghada',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: 스위스 호수도시 bare soft-dup — manifest
  인터라켄: 'Interlaken',
  루가노: 'Lugano',
  아스코나: 'Ascona',
  로카르노: 'Locarno',
  취리히: 'Zurich',
  함마메트: 'Hammamet',
  캔디: 'Kandy',
  누와라엘리야: 'Nuwara Eliya',
  '누와라 엘리야': 'Nuwara Eliya',
  벤토타: 'Bentota',
  콜롬보: 'Colombo',
  기자: 'Giza',
  아부심벨: 'Abu Simbel',
  에드푸: 'Edfu',
  콤옴보: 'Kom Ombo',
  비엔나: 'Vienna',
  부다페스트: 'Budapest',
  프라하: 'Prague',
  산토리니: 'Santorini',
  몰디브: 'Maldives',
  // REGRESSION-FREEZE[register-schedule-trip-image-keyword-dedupe]: return empty route soft-dup bare city — manifest
  알래스카: 'Seattle',
  타슈켄트: 'Tashkent',
  사마르칸트: 'Samarkand',
  알마티: 'Almaty',
  비슈케크: 'Bishkek',
  오슬로: 'Oslo',
  베르겐: 'Bergen',
  코펜하겐: 'Copenhagen',
  스톡홀름: 'Stockholm',
  헬싱키: 'Helsinki',
  빌뉴스: 'Vilnius',
  빌니우스: 'Vilnius',
  탈린: 'Tallinn',
  오르후스: 'Aarhus',
  오덴세: 'Odense',
  뉴델리: 'Delhi',
  // 델리·아그라·룩소르·아스완·기자·후르가다 — earlier KO_CITY_TO_EN entries (duplicate keys break next build)
  후루가다: 'Hurghada',
  브라티슬라바: 'Bratislava',
  잘츠부르크: 'Salzburg',
  할슈타트: 'Hallstatt',
  인스부르크: 'Innsbruck',
  체스키크룸로프: 'Cesky Krumlov',
  '체스키 크룸로프': 'Cesky Krumlov',
  체스키크롬로프: 'Cesky Krumlov',
  '체스키 크롬로프': 'Cesky Krumlov',
  부르노: 'Brno',
  포르투갈: 'Portugal',
  리스본: 'Lisbon',
  // REGRESSION-FREEZE[schedule-poi-porto-europa-osaka]: before bare 포르투 — manifest
  포르투유럽: 'Porto Europa Osaka',
  '포르투 유럽': 'Porto Europa Osaka',
  포르투: 'Porto',
  브라가: 'Braga',
  신트라: 'Sintra',
  카스카이스: 'Cascais',
  파티마: 'Fatima',
  아베이루: 'Aveiro',
  오비두스: 'Obidos',
  알부페이라: 'Albufeira',
  라고스: 'Lagos',
  사그레스: 'Sagres',
  까보다로까: 'Cabo da Roca',
  기마랑이스: 'Guimaraes',
  크라쿠프: 'Krakow',
  류블랴나: 'Ljubljana',
  자그레브: 'Zagreb',
  코타키나발루: 'Kota Kinabalu',
  '코타 키나발루': 'Kota Kinabalu',
  쿠알라룸푸르: 'Kuala Lumpur',
  말라카: 'Malacca',
  말레이시아: 'Malaysia',
  칭다오: 'Qingdao',
  청도: 'Qingdao',
  대만: 'Taipei',
  타이페이: 'Taipei',
  타이베이: 'Taipei',
  타오위uan: 'Taoyuan',
  桃園: 'Taoyuan',
  기룽: 'Keelung',
  리마: 'Lima',
  쿠스코: 'Cusco',
  라파즈: 'La Paz',
  우유니: 'Uyuni',
  이과수: 'Iguazu',
  리오데자네이로: 'Rio de Janeiro',
  상파울로: 'Sao Paulo',
  로스엔젤레스: 'Los Angeles',
  // REGRESSION-FREEZE[register-schedule-trip-image-keyword-dedupe]: 로스앤젤레스(앤) DEST soft-dup — manifest
  로스앤젤레스: 'Los Angeles',
  뉴욕: 'New York',
  워싱턴: 'Washington DC',
  토론토: 'Toronto',
  몬트리올: 'Montreal',
  퀘벡: 'Quebec City',
  나이아가라: 'Niagara Falls',
  밴쿠버: 'Vancouver',
  시애틀: 'Seattle',
  샌프란시스코: 'San Francisco',
  라스베가스: 'Las Vegas',
  시카고: 'Chicago',
  보스턴: 'Boston',
  플래츠버그: 'Plattsburgh',
}

const DESTINATION_MAP_KEYS_SORTED = Object.keys(DESTINATION_MAP).sort((a, b) => b.length - a.length)

/** 대표 지역(primaryRegion) → 영어 */
const REGION_MAP: Record<string, string> = {
  동남아: 'Southeast Asia',
  동남아시아: 'Southeast Asia',
  유럽: 'Europe',
  일본: 'Japan',
  중국: 'China',
  괌사이판: 'Guam Saipan',
  하와이: 'Hawaii',
  오세아니아: 'Oceania',
  미주: 'Americas',
  중동: 'Middle East',
  아시아: 'Asia',
}

/**
 * 일정/POI에 자주 나오는 한글 명소·구간 → Pexels용 영어(2~4단어 우선).
 * 긴 키를 먼저 매칭하도록 호출부에서 길이 내림차순 순회.
 */
export const POI_KO_TO_EN: Record<string, string> = {
  '마이파리 열대과수원': 'Miyakojima Tropical Fruit Garden',
  마이파리: 'Miyakojima Tropical Fruit Garden',
  '미야코지마 해중공원': 'Miyakojima Haejung Park',
  '17엔드': 'Yonaha Maehama Beach Miyakojima',
  '이라부 대교': 'Irabu Bridge Miyakojima',
  '히가시헨나 곶': 'Higashi-Hennazaki Cape Miyakojima',
  '유키시오 뮤지엄': 'Yuki Snow Museum Miyakojima',
  '시기라 오공 온센': 'Shigira Ogon Onsen Miyakojima',
  토오리이케: 'Toriike Pond Miyakojima',
  해중공원: 'Miyakojima Haejung Park',
  유키시오: 'Yuki Snow Museum Miyakojima',
  조개박물관: 'Miyakojima Shell Museum',
  유니버설스튜디오싱가포르: 'Universal Studios Singapore',
  '유니버설 스튜디오 싱가포르': 'Universal Studios Singapore',
  유니버설스튜디오재팬: 'Universal Studios Japan',
  유니버설스튜디오할리우드: 'Universal Studios Hollywood',
  '유니버설 스튜디오 할리우드': 'Universal Studios Hollywood',
  // REGRESSION-FREEZE[lottetour-singapore-register-quality]: bare 유니버설 → Japan 기본 금지 — manifest
  유니버설스튜디오재팬오사카: 'Universal Studios Japan',
  센토사: 'Sentosa',
  센토사섬: 'Sentosa',
  머를라이언: 'Merlion Park',
  머라이언: 'Merlion Park',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: ASP214 멀라이언·페라나칸·실로소 — manifest
  멀라이언: 'Merlion Park',
  '멀라이언 파크': 'Merlion Park',
  가든스바이더베이: 'Gardens by the Bay',
  마리나베이샌즈: 'Marina Bay Sands',
  마리나베이: 'Marina Bay Sands',
  '마리나베이 스카이파크': 'Marina Bay Sands SkyPark',
  스카이파크: 'Marina Bay Sands SkyPark',
  헨더슨웨이브: 'Henderson Waves Bridge',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Singapore/Henan/Yogya/Taiwan/Hawaii/India middle POI — manifest
  핸더슨웨이브: 'Henderson Waves Bridge',
  '핸더슨 웨이브': 'Henderson Waves Bridge',
  '핸더슨 웨이브 브릿지': 'Henderson Waves Bridge',
  '헨더슨 웨이브': 'Henderson Waves Bridge',
  하지레인: 'Haji Lane Singapore',
  '예술의 거리 하지레인': 'Haji Lane Singapore',
  리버원더스: 'River Wonders Singapore',
  '보타닉 가든': 'Singapore Botanic Gardens',
  보타닉가든: 'Singapore Botanic Gardens',
  '국립 식물원': 'Singapore Botanic Gardens',
  마리나베라지: 'Marina Bay Sands',
  '마리나 베라지': 'Marina Bay Sands',
  용문석굴: 'Longmen Grottoes Luoyang',
  소림사: 'Shaolin Temple Songshan',
  운대산: 'Yuntaishan Scenic Area',
  '운대산 풍경구': 'Yuntaishan Scenic Area',
  개봉부: 'Kaifeng Prefecture Palace',
  청명상하원: 'Qingming Riverside Landscape Garden',
  포공사: 'Bao Gong Temple Kaifeng',
  보로부두르: 'Borobudur Temple Yogyakarta',
  '보로부두르 사원': 'Borobudur Temple Yogyakarta',
  쁘람바난: 'Prambanan Temple Yogyakarta',
  '쁘람바난 사원': 'Prambanan Temple Yogyakarta',
  크라톤: 'Kraton Palace Yogyakarta',
  '크라톤 왕궁': 'Kraton Palace Yogyakarta',
  말리오보로: 'Malioboro Street Yogyakarta',
  '말리오보로 전통시장': 'Malioboro Street Yogyakarta',
  따만사리: 'Taman Sari Water Castle Yogyakarta',
  글라가비치: 'Glagah Beach Yogyakarta',
  머라피: 'Mount Merapi Yogyakarta',
  '머라피 지프': 'Mount Merapi Yogyakarta',
  중정기념당: 'Chiang Kai-shek Memorial Hall',
  시먼딩: 'Ximending Taipei',
  용산사: 'Longshan Temple Taipei',
  화서가: 'Huaxi Street Night Market Taipei',
  '화서가 야시장': 'Huaxi Street Night Market Taipei',
  쿠알로아: 'Kualoa Ranch Oahu',
  '쿠알로아 랜치': 'Kualoa Ranch Oahu',
  '화산 국립공원': 'Hawaii Volcanoes National Park',
  '빅아일랜드 화산 국립공원': 'Hawaii Volcanoes National Park',
  '브라이덜 베일 폭포': 'Bridal Veil Falls Wells Gray',
  웰스그레이: 'Wells Gray Provincial Park',
  '웰스그레이 주립공원': 'Wells Gray Provincial Park',
  작디쉬: 'Jagdish Temple Udaipur',
  '작디쉬 사원': 'Jagdish Temple Udaipur',
  '시티 팰리스': 'City Palace Udaipur',
  메헤랑가르성: 'Mehrangarh Fort Jodhpur',
  메헤랑가르: 'Mehrangarh Fort Jodhpur',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: residual14 Greece/Iceland/Nepal/India/Brunei/Camino/Patagonia — manifest
  고린도: 'Corinth Canal Greece',
  미케네: 'Mycenae ruins Greece',
  '미케네 유적지': 'Mycenae ruins Greece',
  나프플리오: 'Nafplio fortress Greece',
  요쿨살롱: 'Jokulsarlon Glacier Lagoon',
  요쿨살룬: 'Jokulsarlon Glacier Lagoon',
  바트나요쿨: 'Vatnajokull Glacier Iceland',
  스카프타펠: 'Skaftafell National Park Iceland',
  '스카프타펠 국립공원': 'Skaftafell National Park Iceland',
  '다이아몬드 비치': 'Diamond Beach Iceland',
  다이아몬드비치: 'Diamond Beach Iceland',
  '얼하이 호수': 'Erhai Lake Dali',
  얼하이: 'Erhai Lake Dali',
  쌍랑고진: 'Shuanglang Ancient Town Dali',
  해경공원: 'Haigeng Park Kunming',
  바스토: 'Barstow Route 66 California',
  프레즈노: 'Fresno California',
  맨스차이니스: 'TCL Chinese Theatre Hollywood',
  '맨스차이니스 극장': 'TCL Chinese Theatre Hollywood',
  '페와 호수': 'Phewa Lake Pokhara',
  '데비스 폭포': "Davis Falls Pokhara",
  데비스폭포: "Davis Falls Pokhara",
  '나가르코트 히말라야 전망대': 'Nagarkot Himalaya viewpoint',
  보우다나트: 'Boudhanath Stupa Kathmandu',
  스와얌부나트: 'Swayambhunath Stupa Kathmandu',
  '스와얌부나트 사원': 'Swayambhunath Stupa Kathmandu',
  '더르바르 광장': 'Durbar Square Kathmandu',
  호이살레스와라: 'Hoysaleswara Temple Halebidu',
  '호이살레스와라 사원': 'Hoysaleswara Temple Halebidu',
  마이소르궁전: 'Mysore Palace',
  '마이소르 궁전': 'Mysore Palace',
  스리미낙시: 'Meenakshi Temple Madurai',
  '스리미낙시 사원': 'Meenakshi Temple Madurai',
  마말라뿌람: 'Shore Temple Mahabalipuram',
  '해변사원': 'Shore Temple Mahabalipuram',
  '파이브 라타스': 'Pancha Rathas Mahabalipuram',
  '산토메 대성당': 'San Thome Cathedral Chennai',
  카팔라스와라: 'Kapaleeshwarar Temple Chennai',
  '카팔라스와라 사원': 'Kapaleeshwarar Temple Chennai',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Brunei POI landmark-hinted — manifest
  '반다르 세리 베가완': 'Omar Ali Saifuddien Mosque Brunei',
  이스타나누룰이만: 'Istana Nurul Iman palace Brunei',
  '이스타나 누룰이만': 'Istana Nurul Iman palace Brunei',
  '자미 아스르 하사닐 볼키아': 'Jame Asr Hassanil Bolkiah Mosque',
  '자미 아스르 하사닐 볼키아 모스크': 'Jame Asr Hassanil Bolkiah Mosque',
  '울루 템부롱': 'Ulu Temburong National Park',
  '울루 템부롱 국립공원': 'Ulu Temburong National Park',
  '깜퐁 아예르': 'Kampong Ayer water village Brunei',
  '후마윤의 묘': 'Humayun Tomb Delhi',
  '후마윤 묘': 'Humayun Tomb Delhi',
  '동 루이스 1세 다리': 'Dom Luis I Bridge Porto',
  '동 루이스 다리': 'Dom Luis I Bridge Porto',
  루르드: 'Lourdes Sanctuary France',
  팜플로나: 'Pamplona old town Spain',
  '이라체 수도원': 'Irache Monastery wine fountain',
  부르고스: 'Burgos Cathedral Spain',
  '쁘띠 샹플랭': 'Petit Champlain Quebec',
  '쁘띠 샹플랭 거리': 'Petit Champlain Quebec',
  우수아이아: 'Ushuaia Beagle Channel',
  '티에라 델 푸에고': 'Tierra del Fuego National Park',
  '티에라 델 푸에고 국립공원': 'Tierra del Fuego National Park',
  '토레스 델 파이네': 'Torres del Paine National Park',
  '토레스 델 파이네 국립공원': 'Torres del Paine National Park',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: 깔라파테(표기) Perito Moreno — manifest
  깔라파테: 'Perito Moreno Glacier',
  '엘 깔라파테': 'Perito Moreno Glacier',
  '엘깔라파테': 'Perito Moreno Glacier',
  칼라파테: 'Perito Moreno Glacier',
  '엘 칼라파테': 'Perito Moreno Glacier',
  클라우드포레스트: 'Gardens by the Bay',
  오차드로드: 'Orchard Road',
  차이나타운: 'Chinatown Singapore',
  리버보트: 'Singapore River',
  리버보트크루즈: 'Singapore River',
  '페라나칸 테라스 하우스': 'Peranakan terrace house Singapore',
  '페라나칸 플레이스': 'Peranakan Place Singapore',
  페라나칸: 'Peranakan Place Singapore',
  '센토사 실로소 비치': 'Siloso Beach Sentosa',
  실로소: 'Siloso Beach Sentosa',
  '실로소 비치': 'Siloso Beach Sentosa',
  '클럽 스트리트': 'Club Street Singapore',
  '안 시앙 로드': 'Ann Siang Road Singapore',
  '안 시앙': 'Ann Siang Hill Singapore',
  // 후르가다 — earlier KO_CITY_TO_EN city map (duplicate key breaks next build)
  홍해: 'Red Sea Egypt',
  그랜드이집션뮤지엄: 'Grand Egyptian Museum',
  '그랜드 이집션 뮤지엄': 'Grand Egyptian Museum',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour EMP151 그랜드뮤지엄·콥트 교회 — Day2/9 empty·bleed 금지 — manifest
  그랜드뮤지엄: 'Grand Egyptian Museum',
  '그랜드 뮤지엄': 'Grand Egyptian Museum',
  '행잉 교회': 'Hanging Church',
  행잉교회: 'Hanging Church',
  행잉처치: 'Hanging Church',
  '성조지 교회': 'Saint George Church',
  성조지교회: 'Saint George Church',
  '아기예수 피난 교회': 'Abu Serga Church',
  아기예수피난교회: 'Abu Serga Church',
  '아부 세르가': 'Abu Serga Church',
  아부세르가: 'Abu Serga Church',
  피라미드: 'Giza Pyramids',
  스핑크스: 'Great Sphinx of Giza',
  아부심벨: 'Abu Simbel',
  아스완하이댐: 'Aswan High Dam',
  미완성오벨리스크: 'Unfinished Obelisk',
  왕가의계곡: 'Valley of the Kings',
  카르낙신전: 'Karnak Temple',
  에드푸신전: 'Temple of Edfu',
  콤옴보신전: 'Kom Ombo Temple',
  칸엘칼릴리: 'Khan El-khalili',
  '칸 엘 칼릴리': 'Khan El-khalili',
  오사카성: 'Osaka Castle',
  나고야성: 'Nagoya Castle',
  '코끼리코 언덕': 'Xiangbi Shan',
  코끼리코언덕: 'Xiangbi Shan',
  상비산: 'Xiangbi Shan',
  '수크 와키프': 'Souq Waqif',
  수크와키프: 'Souq Waqif',
  타지마할: 'Taj Mahal',
  아그라성: 'Agra Fort',
  '아그라 성': 'Agra Fort',
  꾸뜹미나르: 'Qutub Minar',
  인디아게이트: 'India Gate',
  '인디아 게이트': 'India Gate',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: India AWP902 — Lodhi/Bahai/Akshardham — manifest
  로디가든: 'Lodhi Garden',
  '로디 가든': 'Lodhi Garden',
  미노르모스크: 'Minor Mosque',
  '미노르 모스크': 'Minor Mosque',
  초르수바자르: 'Chorsu Bazaar',
  '초르수 바자르': 'Chorsu Bazaar',
  '하르자트 이맘': 'Hazrati Imam Complex',
  하르자트이맘: 'Hazrati Imam Complex',
  황만금박물관: 'State Museum of History',
  '황만금 박물관': 'State Museum of History',
  '아미르 티무르 광장': 'Amir Timur Square',
  블랙캐년: 'Black Canyon',
  루나캐년: 'Luna Canyon',
  차른캐년: 'Charyn Canyon',
  '차른캐년 협곡': 'Charyn Canyon',
  악수온천: 'Aksu Hot Springs',
  백장협: 'Baizhang Gorge',
  칠성산: 'Seven Star Mountain',
  하룡공원: 'Helong Park',
  '천하제일교': 'First Bridge Under Heaven',
  '바하이 사원': 'Lotus Temple',
  바하이사원: 'Lotus Temple',
  악차르담: 'Akshardham Temple',
  '악차르담 사원': 'Akshardham Temple',
  사르나트: 'Sarnath',
  아르띠뿌자: 'Ganga Aarti',
  '아르띠 뿌자': 'Ganga Aarti',
  나하르가르성: 'Nahargarh Fort',
  '나하르가르 성': 'Nahargarh Fort',
  잔타르만타르: 'Jantar Mantar',
  '후마윤 무덤': 'Humayun Tomb',
  후마윤무덤: 'Humayun Tomb',
  '아바네리 찬드': 'Chand Baori',
  아바네리찬드: 'Chand Baori',
  아그라센키바올리: 'Agrasen Ki Baoli',
  '아그라센 키 바올리': 'Agrasen Ki Baoli',
  구르드와라방글라사힙: 'Gurudwara Bangla Sahib',
  '구르드와라 방글라 사힙': 'Gurudwara Bangla Sahib',
  레왕궁: 'Leh Palace',
  '레 왕궁': 'Leh Palace',
  레시장: 'Leh Market',
  '레 시장': 'Leh Market',
  알치곰파: 'Alchi Monastery',
  '알치 곰파': 'Alchi Monastery',
  알치: 'Alchi Monastery',
  라마유르곰파: 'Lamayuru Monastery',
  '라마유르 곰파': 'Lamayuru Monastery',
  라마유르: 'Lamayuru Monastery',
  마그네틱힐: 'Magnetic Hill Ladakh',
  '마그네틱 힐': 'Magnetic Hill Ladakh',
  문랜드: 'Moonland Ladakh',
  카르둥라: 'Khardung La',
  '카르둥 라': 'Khardung La',
  누브라밸리: 'Nubra Valley',
  '누브라 밸리': 'Nubra Valley',
  디스켓곰파: 'Diskit Monastery',
  '디스켓 곰파': 'Diskit Monastery',
  훈더르사막: 'Hunder Sand Dunes',
  '훈더르 사막': 'Hunder Sand Dunes',
  판공초: 'Pangong Lake',
  메락마을: 'Merak Village',
  '메락 마을': 'Merak Village',
  헤미스곰파: 'Hemis Monastery',
  '헤미스 곰파': 'Hemis Monastery',
  틱세곰파: 'Thiksey Monastery',
  '틱세 곰파': 'Thiksey Monastery',
  쉐이곰파: 'Shey Monastery',
  '쉐이 곰파': 'Shey Monastery',
  샨티스투파: 'Shanti Stupa',
  '샨티 스투파': 'Shanti Stupa',
  야리가다케: 'Mount Yari',
  신호다카온천: 'Shinhotaka Onsen',
  신호다카: 'Shinhotaka Onsen',
  히라유온천: 'Hirayu Onsen',
  사피섬: 'Sapi Island',
  '사피 아일랜드': 'Sapi Island',
  툰구압둘라만: 'Tunku Abdul Rahman National Park',
  '툰구압둘라만 해양국립공원': 'Tunku Abdul Rahman National Park',
  '선셋 반딧불': 'Kota Kinabalu Fireflies',
  '선셋 반딧불이': 'Kota Kinabalu Fireflies',
  '코타키나발루 시티 모스크': 'Kota Kinabalu City Mosque',
  '이슬람 사원': 'Kota Kinabalu City Mosque',
  만따나니: 'Mantanani Island',
  '만따나니 아일랜드': 'Mantanani Island',
  '키나발루 국립공원': 'Kinabalu Park',
  // bare 키나발루→Park — 코타키나발루 부분문자열은 poiKoMappingAllowed에서 deny (AYP261)
  키나발루: 'Kinabalu Park',
  카미코치: 'Kamikochi',
  도고온천: 'Dogo Onsen',
  마츠야마성: 'Matsuyama Castle',
  다자이후텐만구: 'Dazaifu Tenmangu',
  다자이후: 'Dazaifu Tenmangu',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: JKP135 시카노시마≠Tottori — manifest
  시카노시마: 'Shikanoshima Island Fukuoka coast',
  시카시마: 'Shikanoshima Island Fukuoka coast',
  '시카노시마 해안선': 'Shikanoshima Island Fukuoka coast',
  '시카시마 사이클링': 'Shikanoshima Island Fukuoka cycling',
  유후인온천: 'Yufuin Onsen',
  벳푸온천: 'Beppu Onsen',
  긴잔지: 'Kinkaku-ji',
  금각사: 'Kinkaku-ji',
  청수사: 'Kiyomizu-dera',
  기요미즈데라: 'Kiyomizu-dera',
  후시미이나리: 'Fushimi Inari',
  이타도신사: 'Itsukushima Shrine',
  미야지마: 'Itsukushima Shrine',
  도톤보리: 'Dotonbori',
  도톤: 'Dotonbori',
  시라카와고: 'Shirakawa-go',
  금손다리: 'Golden Bridge Da Nang',
  골든브릿지: 'Golden Bridge Da Nang',
  바나힐: 'Ba Na Hills',
  바나힐스: 'Ba Na Hills',
  호이안올드타운: 'Hoi An Ancient Town',
  호이안고성: 'Hoi An Ancient Town',
  포나가르탑: 'Po Nagar Cham Towers',
  포나가르: 'Po Nagar Cham Towers',
  '포나가르 참 사원': 'Po Nagar Cham Towers',
  '포나가 참 사원': 'Po Nagar Cham Towers',
  '포나가 참': 'Po Nagar Cham Towers',
  롱선사: 'Long Son Pagoda',
  롱선: 'Long Son Pagoda',
  빈원더스: 'VinWonders Nha Trang',
  빈원더: 'VinWonders Nha Trang',
  // REGRESSION-FREEZE[ybtour-nhatrang-dalat-route-kw]: 나트랑·달랏 패키지 POI — manifest
  '빈펄 하버랜드': 'Vinpearl Harbourland Nha Trang',
  빈펄하버랜드: 'Vinpearl Harbourland Nha Trang',
  '나트랑 빈펄 하버랜드': 'Vinpearl Harbourland Nha Trang',
  깜란: 'Cam Ranh Bay',
  깜란공항: 'Cam Ranh Bay',
  꾸란마을: 'Cu Lan Village Da Lat',
  '꾸란 마을': 'Cu Lan Village Da Lat',
  도멘드마리: 'Domaine de Marie Church',
  '도멘드마리 성당': 'Domaine de Marie Church',
  '달랏 도멘드마리 성당': 'Domaine de Marie Church',
  '달랏 화원': 'Da Lat Flower Garden',
  '달랏 화원 생태': 'Da Lat Flower Garden',
  담시장: 'Dam Market Nha Trang',
  나트랑: 'Nha Trang',
  나짱: 'Nha Trang',
  미케비치: 'My Khe Beach Da Nang',
  내원교: 'Japanese Covered Bridge',
  용다리: 'Dragon Bridge Da Nang',
  드래곤브릿지: 'Dragon Bridge Da Nang',
  타이페이101: 'Taipei 101 tower night',
  타이베이101: 'Taipei 101 tower night',
  // REGRESSION-FREEZE[register-hk-gogung-not-taipei-npm]: 국립=대만, 홍콩고궁≠Taipei — 맨손 고궁박물관 금지 — manifest
  국립고궁박물관: 'National Palace Museum Taipei',
  홍콩고궁박물관: 'Hong Kong Palace Museum',
  '홍콩 고궁박물관': 'Hong Kong Palace Museum',
  예류지질공원: 'Yehliu Geopark',
  예류: 'Yehliu Geopark',
  지우펀: 'Jiufen old street Taiwan night',
  스펀천등: 'Shifen Old Street',
  스펀골목: 'Shifen Old Street',
  스펀: 'Shifen Old Street',
  우라이마을: 'Wulai Hot Spring',
  우라이: 'Wulai Hot Spring',
  솽바오: 'Sun Moon Lake',
  중정기념堂: 'Chiang Kai-shek Memorial Hall',
  청담: 'Cheongdam',
  하코네신사: 'Hakone Shrine',
  하코네: 'Hakone',
  아시호수유람선: 'Lake Ashi Cruise',
  아시호수: 'Lake Ashi',
  오와쿠다니: 'Owakudani Valley',
  시부야스크램블교차로: 'Shibuya Crossing',
  시부야: 'Shibuya',
  도쿄타워: 'Tokyo Tower',
  센소지: 'Sensoji Temple',
  아사쿠사: 'Asakusa',
  오다이바: 'Odaiba',
  디즈니랜드: 'Tokyo Disneyland',
  도쿄디즈니랜드: 'Tokyo Disneyland',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 홍콩 디즈니랜드 ≠ Tokyo/Shanghai — manifest
  '홍콩 디즈니랜드': 'Hong Kong Disneyland',
  홍콩디즈니랜드: 'Hong Kong Disneyland',
  '홍콩 디즈니': 'Hong Kong Disneyland',
  상하이디즈니랜드: 'Shanghai Disneyland',
  '상하이 디즈니랜드': 'Shanghai Disneyland',
  빅토리아산정: 'Victoria Peak',
  '빅토리아 산정': 'Victoria Peak',
  울루와뚜: 'Uluwatu Temple',
  빠당빠당비치: 'Padang Padang Beach',
  빠당빠당: 'Padang Padang Beach',
  가루다문화공원: 'Garuda Wisnu Kencana',
  '가루다 공원': 'Garuda Wisnu Kencana',
  가루다공원: 'Garuda Wisnu Kencana',
  멜라스티비치: 'Melasti Beach',
  '멜라스티 비치': 'Melasti Beach',
  멜라스티: 'Melasti Beach',
  테렐지국립공원: 'Terelj National Park',
  '테렐지 국립공원': 'Terelj National Park',
  테를지국립공원: 'Terelj National Park',
  '테를지 국립공원': 'Terelj National Park',
  테를지공원: 'Terelj National Park',
  테렐지공원: 'Terelj National Park',
  다낭대성당: 'Da Nang Cathedral',
  '다낭 대성당': 'Da Nang Cathedral',
  다낭: 'Da Nang',
  한시장: 'Han Market Da Nang',
  '한 시장': 'Han Market Da Nang',
  테를지: 'Terelj National Park',
  테렐지: 'Terelj National Park',
  '티벳불교 사원': 'Ariyabal Temple',
  티벳불교: 'Ariyabal Temple',
  야리야발사원: 'Ariyabal Temple',
  '야리야발 사원': 'Ariyabal Temple',
  아리iya발사원: 'Ariyabal Temple',
  // REGRESSION-FREEZE[register-schedule-mongolia-turtle-rock-terelj]: Pexels 실측 검색어 — manifest
  거북바위: 'Terelj Mongolia Rocky Hills',
  '거북 바위': 'Terelj Mongolia Rocky Hills',
  거북이바위: 'Terelj Mongolia Rocky Hills',
  '거북이 바위': 'Terelj Mongolia Rocky Hills',
  'Turtle Rock': 'Terelj Mongolia Rocky Hills',
  'Melkhii Khad': 'Terelj Mongolia Rocky Hills',
  아리야발사원: 'Ariyabal Temple',
  '아리야발 사원': 'Ariyabal Temple',
  아리야발: 'Ariyabal Temple',
  자이승전망대: 'Zaisan Memorial',
  자이승승전탑: 'Zaisan Memorial',
  자이승기념탑: 'Zaisan Memorial',
  수흐바타르광장: 'Sukhbaatar Square',
  '수흐바타르 광장': 'Sukhbaatar Square',
  '울란바토르 시내관광': 'Sukhbaatar Square',
  '울란바토르 시내': 'Sukhbaatar Square',
  칭기즈칸기마상: 'Genghis Khan Statue',
  '칭기즈칸 기마상': 'Genghis Khan Statue',
  '칭기즈칸 청동 기마상': 'Genghis Khan Statue',
  징기스칸기마상: 'Genghis Khan Statue',
  비치클럽: 'Tropical beach club coastline',
  '비치 클럽': 'Tropical beach club coastline',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 비치클럽≠Bali — Phu Quoc·동남아 공통 — manifest
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: Sonashi≠Beach Club same-day twin — manifest
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AVP257 Phu Quoc Crazy Hopping·free-day≠Beach Club — manifest
  '소나시 비치바': 'Sonashi Beach Bar Phu Quoc',
  소나시: 'Sonashi Beach Bar Phu Quoc',
  '크레이지 호핑': 'Phu Quoc Crazy Island Hopping',
  크레이지호핑: 'Phu Quoc Crazy Island Hopping',
  '더 피크 푸꾸옥': 'The Peak Phu Quoc viewpoint',
  더피크: 'The Peak Phu Quoc viewpoint',
  '푸꾸옥 손트랑': 'Phu Quoc Duong Dong night market',
  손트랑: 'Phu Quoc Duong Dong night market',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 2030 live emptyKw route POI — manifest
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 사해≠Shanghai — Dead Sea — manifest
  사해: 'Dead Sea Jordan',
  '사해 해변': 'Dead Sea Jordan',
  아마시아: 'Amasya Turkey riverside',
  '알착 다리': 'Alcak Bridge Amasya Turkey',
  알착: 'Alcak Bridge Amasya Turkey',
  술루아다: 'Suluada Island Antalya snorkeling',
  '술루아다 섬': 'Suluada Island Antalya snorkeling',
  술루다아섬: 'Suluada Island Antalya snorkeling',
  카발란: 'Kavalan Whisky Distillery Taiwan',
  '카발란 위스키': 'Kavalan Whisky Distillery Taiwan',
  장메이: 'Zhangmei Leisure Farm Taiwan',
  '차른 캐니언': 'Charyn Canyon Kazakhstan',
  차른협곡: 'Charyn Canyon Kazakhstan',
  '루나 캐니언': 'Valley of Castles Charyn Kazakhstan',
  '블랙 캐니언': 'Black Canyon Kazakhstan',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: CFP114 차른 캐니언·콜사이·카인디 — manifest
  콜사이: 'Kolsai Lakes Kazakhstan',
  '콜사이 호수': 'Kolsai Lakes Kazakhstan',
  카인디: 'Kaindy Lake Kazakhstan',
  '카인디 호수': 'Kaindy Lake Kazakhstan',
  침블락: 'Shymbulak Almaty Kazakhstan',
  침볼락: 'Shymbulak Almaty Kazakhstan',
  판시판: 'Fansipan peak Sapa Vietnam',
  '사파 정상': 'Fansipan peak Sapa Vietnam',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AVP205 롱비엔·하노이 구시가지 — manifest
  롱비엔: 'Long Bien Bridge Hanoi',
  '롱비엔 다리': 'Long Bien Bridge Hanoi',
  '하노이 구시가지': 'Hanoi Old Quarter',
  구시가지: 'Hanoi Old Quarter',
  '하노이 스트리트카': 'Hanoi Old Quarter',
  '깟깟 마을': 'Cat Cat Village Sapa Vietnam',
  깟깟: 'Cat Cat Village Sapa Vietnam',
  차임스: 'CHIJMES Singapore',
  '뎀시 힐': 'Dempsey Hill Singapore',
  티옹바루: 'Tiong Bahru Singapore',
  뎀시힐: 'Dempsey Hill Singapore',
  아라쿠라야마: 'Arakurayama Sengen Park Kawaguchiko',
  '아라쿠라야마 센겐공원': 'Arakurayama Sengen Park Kawaguchiko',
  오시노핫카이: 'Oshino Hakkai Fuji five lakes',
  '판랑 사막': 'Phan Rang white sand dunes Vietnam',
  '쯩선 사원': 'Po Klong Garai Cham Towers Phan Rang',
  짜뚜짝: 'Chatuchak Weekend Market Bangkok',
  짜뚜짝시장: 'Chatuchak Weekend Market Bangkok',
  '짜뚜짝 주말시장': 'Chatuchak Weekend Market Bangkok',
  딸랏노이: 'Talad Noi Bangkok alley',
  '딸랏노이 골목': 'Talad Noi Bangkok alley',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AAP218 방루앙·두짓≠NYC Central Park — manifest
  방루앙: 'Bang Luang Canal Village Bangkok',
  '방루앙 운하마을': 'Bang Luang Canal Village Bangkok',
  왓빡남: 'Wat Paknam Bangkok',
  '왓 빡남': 'Wat Paknam Bangkok',
  '아티스트 하우스': 'Artist House Bangkok canal',
  아티스트하우스: 'Artist House Bangkok canal',
  '두짓 센트럴 파크': 'Dusit Central Park Bangkok',
  두짓센트럴파크: 'Dusit Central Park Bangkok',
  'Dusit Central Park': 'Dusit Central Park Bangkok',
  동방지문: 'Gate of the Orient Suzhou',
  핑장루: 'Pingjiang Road Suzhou canal',
  '소주 운하': 'Suzhou canal Pingjiang',
  '시라오 가든': 'Sirao Flower Garden Cebu',
  '시라오 플라워 가든': 'Sirao Flower Garden Cebu',
  '레아 신전': 'Temple of Leah Cebu',
  '와디 럼': 'Wadi Rum desert Jordan',
  와디럼: 'Wadi Rum desert Jordan',
  아마노하시다테: 'Amanohashidate pine sandbar Japan',
  이네후나야: 'Ine Funaya boat houses Kyoto',
  이네후나만: 'Ine Funaya boat houses Kyoto',
  카사마츠공원: 'Kasamatsu Park Amanohashidate',
  류큐무라: 'Ryukyu Mura Okinawa',
  카비라만: 'Kabira Bay Ishigaki',
  '츄라우미 수족관': 'Churaumi Aquarium Okinawa',
  슈리성: 'Shuri Castle Okinawa',
  '우미카지 테라스': 'Umikaji Terrace Okinawa',
  // REGRESSION-FREEZE[register-pre-photo-poi-ko-own-route-gap]: 당일 route KO→EN — manifest
  '아메리칸 빌리지': 'American Village Okinawa',
  아메리칸빌리지: 'American Village Okinawa',
  '차탄 아메리칸 빌리지': 'American Village Okinawa',
  '나하 국제거리': 'Kokusai Street Naha',
  국제거리: 'Kokusai Street Naha',
  코우리대교: 'Kouri Bridge Okinawa',
  '코우리 오션 타워': 'Kouri Ocean Tower Okinawa',
  '황과수 폭포': 'Huangguoshu Waterfall',
  황과수: 'Huangguoshu Waterfall',
  '두파당 폭포': 'Doupotang Waterfall',
  '라평 유채꽃': 'Luoping Canola Flower Fields',
  라평유채꽃: 'Luoping Canola Flower Fields',
  만봉림: 'Wanfenglin Peak Forest',
  '청암고진': 'Qingyan Ancient Town',
  청암: 'Qingyan Ancient Town',
  '용궁': 'Longgong Cave Guizhou',
  마령하: 'Malinghe Canyon Guizhou',
  '마령하 대협곡': 'Malinghe Canyon Guizhou',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: 패키지 중간일 미매핑 KO→EN — manifest
  '황산 풍경구': 'Huangshan Scenic Area',
  황산풍경구: 'Huangshan Scenic Area',
  황산: 'Huangshan Scenic Area',
  쓰구냥산: 'Mount Siguniang',
  '쓰구냥 산': 'Mount Siguniang',
  쓰구냥: 'Mount Siguniang',
  쌍교구: 'Shuangqiaogou Valley Siguniang',
  당령설산: 'Danglang Snow Mountain',
  후루하이: 'Huluhai Lake Tibet',
  야라설산: 'Yala Snow Mountain',
  목석공원: 'Mushi Park Tagong',
  타공초원: 'Tagong Grassland',
  공가설산: 'Gongga Snow Mountain',
  관착항자: 'Kuanzhai Alley Chengdu',
  엘승타사르하이: 'Elsen Tasarkhai Sand Dunes',
  '엘승 타사르하이': 'Elsen Tasarkhai Sand Dunes',
  엘센타사르하이: 'Elsen Tasarkhai Sand Dunes',
  바르지아: 'Vardzia Cave City',
  보르조미: 'Borjomi Georgia',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Lugano Switzerland는 broken 2단어 — lake/piazza 힌트 — manifest
  루가노: 'Lugano Lake promenade',
  '호수마을 루가노': 'Lugano Lake promenade',
  아스코나: 'Ascona lakeside promenade',
  로카르노: 'Locarno Piazza Grande',
  융프라우: 'Jungfraujoch Swiss Alps',
  '융프라우 등정': 'Jungfraujoch Swiss Alps',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Eiger Express ≠ broken bare — manifest
  'Eiger Express': 'Jungfraujoch Eiger Express railway',
  아이거익스프레스: 'Jungfraujoch Eiger Express railway',
  '아이거 익스프레스': 'Jungfraujoch Eiger Express railway',
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Country-qualified POI + landmark hint — broken 2단어 금지 — manifest
  함마메트: 'Hammamet beach Mediterranean',
  시디부사이드: 'Sidi Bou Said blue village cliff',
  시기리야: 'Sigiriya Rock Sri Lanka',
  아누라다푸라: 'Anuradhapura ancient ruins',
  아누다라푸라: 'Anuradhapura ancient ruins',
  담불라: 'Dambulla Cave Temple',
  폴론나루와: 'Polonnaruwa ancient city ruins',
  갈비하라사원: 'Gal Vihara rock temple',
  나가사키: 'Nagasaki Japan',
  // 2030 보홀 요가·체험일 soft landmark (bare Bohol 중복 회피)
  할로망고: 'Bohol halo-halo cafe street',
  '헤난알로나비치': 'Alona Beach Bohol',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 2030 live emptyKw r2 remain — manifest
  카이저부르크: 'Kaiserburg Castle Nuremberg',
  '중앙 광장': 'Hauptmarkt Nuremberg',
  뉘른베르크: 'Nuremberg old town Germany',
  디화제: 'Dihua Street Taipei',
  다다오청: 'Dadaocheng Taipei',
  PIER5: 'Dadaocheng Pier 5 Taipei',
  '다다오청 PIER5': 'Dadaocheng Pier 5 Taipei',
  '코코 바구니배': 'Nha Trang basket boat coracle',
  코코배: 'Nha Trang basket boat coracle',
  바나나보트: 'Tunku Abdul Rahman Marine Park Kota Kinabalu',
  // 서핑은 목적지 의존 — 오키나와 전용 문구만 매핑 (가고시마 서핑→Okinawa 환각 금지)
  '오키나와 서핑': 'Okinawa surfing beach',
  '스타벅스 리저브': 'Starbucks Reserve Roastery New York',
  '내맘대로 채우는': 'Times Square New York',
  '뉴욕의 추천 명소': 'Times Square New York',
  다합: 'Dahab Egypt Red Sea',
  다합해변: 'Dahab Egypt Red Sea',
  '발리 해변': 'Bali beach sunset',
  발리해변: 'Bali beach sunset',
  프린스턴대학교: 'Princeton University campus',
  '프린스톤 대학교': 'Princeton University campus',
  필라델피아: 'Independence Hall Philadelphia',
  '필라델피아 독립기념관': 'Independence Hall Philadelphia',
  인디펜던스홀: 'Independence Hall Philadelphia',
  '인디펜던스 홀': 'Independence Hall Philadelphia',
  하버드대학교: 'Harvard University campus',
  '하버드 대학교': 'Harvard University campus',
  예일대학교: 'Yale University campus',
  '예일 대학교': 'Yale University campus',
  우드버리아울렛: 'Woodbury Common Premium Outlets',
  '우드버리 아울렛': 'Woodbury Common Premium Outlets',
  센트럴파크: 'Central Park New York',
  '센트럴 파크': 'Central Park New York',
  록펠러센터: 'Rockefeller Center Top of the Rock',
  '록펠러 센터': 'Rockefeller Center Top of the Rock',
  '9.11 메모리얼': '9/11 Memorial New York',
  황소동상: 'Wall Street Charging Bull New York',
  '황소 동상': 'Wall Street Charging Bull New York',
  짐바란: 'Jimbaran Beach',
  우붓재래시장: 'Ubud Market',
  우붓왕궁: 'Ubud Palace',
  사라스와띠사원: 'Saraswati Temple Ubud',
  뜨갈랄랑: 'Tegalalang Rice Terrace',
  뜨그눙안폭포: 'Tegenungan Waterfall',
  성바울성당: 'Ruins of St Paul Macau',
  세나도광장: 'Senado Square Macau',
  베네시안리조트: 'The Venetian Macao',
  하버시티: 'Harbour City Hong Kong',
  '하버 시티': 'Harbour City Hong Kong',
  하버플라자: 'Harbour City Hong Kong',
  할리우드로드: 'Hollywood Road Hong Kong',
  '할리우드 로드': 'Hollywood Road Hong Kong',
  // REGRESSION-FREEZE[pexels-hk-hollywood-road-not-la]: 헐리우드로드(홍콩) ≠ LA Hollywood — manifest
  헐리우드로드: 'Hollywood Road Hong Kong',
  '헐리우드 로드': 'Hollywood Road Hong Kong',
  소호거리: 'SoHo Hong Kong',
  '소호 거리': 'SoHo Hong Kong',
  웡타이신: 'Wong Tai Sin Temple',
  '웡타이신 사원': 'Wong Tai Sin Temple',
  낭만의거리: 'Avenue of Stars Hong Kong',
  '낭만의 거리': 'Avenue of Stars Hong Kong',
  미드레벨에스컬레이터: 'Mid-Levels Escalator',
  타이쿤: 'Tai Kwun',
  빅토리아피크: 'Victoria Peak',
  피크트램: 'Peak Tram',
  침사추이: 'Tsim Sha Tsui',
  연인의거리: 'Avenue of Stars Hong Kong',
  헤리티지1881: '1881 Heritage Hong Kong',
  유원: 'Yu Garden',
  예원: 'Yu Garden',
  외탄: 'The Bund',
  와탄: 'The Bund',
  난징로: 'Nanjing Road',
  신천지: 'Xintiandi',
  동방명주: 'Oriental Pearl Tower',
  주가각: 'Zhujiajiao',
  우캉루: 'Wukang Road',
  송성: 'Songcheng Park',
  송가무: 'Songcheng Park',
  항주: 'West Lake Hangzhou',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 서호 단독=하노이 (항주·西湖는 Hangzhou) — manifest
  서호: 'West Lake Hanoi',
  청황: 'City God Temple of Shanghai',
  청황묘: 'City God Temple of Shanghai',
  천안문광장: 'Tiananmen Square',
  천안문: 'Tiananmen Square',
  /** REGRESSION-FREEZE[modetour-register-ssot-freeze]: 북경 d2 kw2 — manifest */
  십찰해: 'Shichahai',
  '十刹海': 'Shichahai',
  이화원: 'Summer Palace',
  만리장성: 'Great Wall of China',
  '798예술구': '798 Art District',
  사랑의절벽: 'Two Lovers Point',
  '사랑의 절벽': 'Two Lovers Point',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: Iberia·남프랑스 ESP104 day-owned POI — 괌 스페인광장 ≠ 세비야 — manifest
  '괌 스페인광장': 'Plaza de Espana Guam',
  괌스페인광장: 'Plaza de Espana Guam',
  스페인광장: 'Plaza de Espana Seville',
  '스페인 광장': 'Plaza de Espana Seville',
  알함브라궁전: 'Alhambra Palace Granada',
  알함브라: 'Alhambra Palace Granada',
  마세나광장: 'Place Massena Nice',
  '마세나 광장': 'Place Massena Nice',
  프라도미술관: 'Prado Museum Madrid',
  프라도: 'Prado Museum Madrid',
  마드리드왕궁: 'Royal Palace Madrid',
  '마드리드 왕궁': 'Royal Palace Madrid',
  '푸에르타 델 솔': 'Puerta del Sol Madrid',
  푸에르타델솔: 'Puerta del Sol Madrid',
  히랄다탑: 'Giralda Tower Seville',
  히랄다: 'Giralda Tower Seville',
  '세비야 대성당': 'Seville Cathedral',
  황금의탑: 'Torre del Oro Seville',
  '황금의 탑': 'Torre del Oro Seville',
  구엘공원: 'Park Guell Barcelona',
  '구엘 공원': 'Park Guell Barcelona',
  리세우대극장: 'Gran Teatre del Liceu Barcelona',
  '리세우 대극장': 'Gran Teatre del Liceu Barcelona',
  람브라스: 'La Rambla Barcelona',
  '람브라스 거리': 'La Rambla Barcelona',
  몬주익: 'Montjuic Barcelona',
  '몬주익 언덕': 'Montjuic Barcelona',
  피카소미술관: 'Picasso Museum Barcelona',
  '피카소 미술관': 'Picasso Museum Barcelona',
  까탈루냐음악당: 'Palau de la Musica Catalana',
  '까탈루냐 음악당': 'Palau de la Musica Catalana',
  카탈루냐음악당: 'Palau de la Musica Catalana',
  시체스: 'Sitges Spain old town',
  '시체스 해변': 'Sitges Beach Spain',
  타라고나: 'Tarragona Roman amphitheatre',
  카사바뜨요: 'Casa Batllo Barcelona',
  카사밀라: 'Casa Mila Barcelona',
  '산토 토메교회': 'Santo Tome Church Toledo',
  산토토메: 'Santo Tome Church Toledo',
  까보다로카: 'Cabo da Roca Portugal',
  까보다로까: 'Cabo da Roca Portugal',
  '까보 다 로카': 'Cabo da Roca Portugal',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: POI_KO_TO_EN unique keys (로카곶) — manifest
  로카곶: 'Cabo da Roca Portugal',
  베나길: 'Benagil Cave Algarve',
  '베나길 해변': 'Benagil Cave Algarve',
  사그레스: 'Sagres fortress Portugal',
  상비센테곶: 'Cape St Vincent Portugal',
  '상비센테 곶': 'Cape St Vincent Portugal',
  알부페이라: 'Albufeira Algarve beach Portugal',
  그랑카지노: 'Monte Carlo Casino Monaco',
  '아비뇽 다리': 'Pont d Avignon',
  '아를 구시가지': 'Arles Amphitheatre Provence',
  '아를 구시가': 'Arles Amphitheatre Provence',
  아가나: 'Hagatna Cathedral',
  투몬: 'Tumon Bay',
  투몬베이: 'Tumon Bay',
  피시아이: 'Fish Eye Marine Park Guam',
  '피시 아이': 'Fish Eye Marine Park Guam',
  본다이비치: 'Bondi Beach',
  '본다이 비치': 'Bondi Beach',
  본다이: 'Bondi Beach',
  블루마운틴: 'Blue Mountains',
  '블루 마운틴': 'Blue Mountains',
  포트스티븐스: 'Port Stephens',
  포트스티븐: 'Port Stephens',
  '포트 스티븐': 'Port Stephens',
  '포트 스티븐스': 'Port Stephens',
  오페라하우스: 'Sydney Opera House',
  '오페라 하우스': 'Sydney Opera House',
  하버브리지: 'Sydney Harbour Bridge',
  '하버 브리지': 'Sydney Harbour Bridge',
  브라티슬라바성: 'Bratislava Castle',
  '브라티슬라바 성': 'Bratislava Castle',
  쇤브룬궁전: 'Schonbrunn Palace',
  '쇤브룬 궁전': 'Schonbrunn Palace',
  헝가리국회의사당: 'Hungarian Parliament',
  부다페스트국회의사당: 'Hungarian Parliament',
  어부의요새: "Fisherman's Bastion Budapest",
  '어부의 요새': "Fisherman's Bastion Budapest",
  부다왕궁: 'Buda Castle Budapest',
  '부다 왕궁': 'Buda Castle Budapest',
  영웅광장: 'Heroes Square Budapest',
  '영웅 광장': 'Heroes Square Budapest',
  제로니모스수도원: 'Jeronimos Monastery Lisbon',
  '제로니모스 수도원': 'Jeronimos Monastery Lisbon',
  제로니무스수도원: 'Jeronimos Monastery Lisbon',
  '제로니무스 수도원': 'Jeronimos Monastery Lisbon',
  벨렘탑: 'Belem Tower Lisbon',
  '벨렘 탑': 'Belem Tower Lisbon',
  코메르시우광장: 'Commerce Square Lisbon',
  '코메르시우 광장': 'Commerce Square Lisbon',
  헤갈레이라별장: 'Pena Palace Sintra',
  '헤갈레이라 별장': 'Pena Palace Sintra',
  페나궁전: 'Pena Palace Sintra',
  '까보다로까 로카곶': 'Cabo da Roca Portugal',
  봉헤수스두몬테: 'Bom Jesus do Monte Braga',
  '봉 헤수스 두 몬테 성당': 'Bom Jesus do Monte Braga',
  '봉 헤수스 두봉테 성당': 'Bom Jesus do Monte Braga',
  브라가대성당: 'Braga Cathedral',
  '브라가 대성당': 'Braga Cathedral',
  클레리구스종탑: 'Clerigos Tower Porto',
  '클레리구스 성당 및 종탑': 'Clerigos Tower Porto',
  '클레리고스 종탑': 'Clerigos Tower Porto',
  '포르투 유럽': 'Porto Europa Osaka',
  포르투유럽: 'Porto Europa Osaka',
  'Porto Europa': 'Porto Europa Osaka',
  포르투대성당: 'Porto Cathedral',
  '포르투 대성당': 'Porto Cathedral',
  상벤투역: 'Sao Bento Station Porto',
  '포르투 상 벤투역': 'Sao Bento Station Porto',
  몰리세이루: 'Moliceiro boats Aveiro',
  '몰리세이루 유람선 탑승': 'Moliceiro boats Aveiro',
  오비두스: 'Obidos medieval town',
  '왕비의 마을': 'Obidos medieval town',
  사그레스성: 'Sagres Fortress',
  '사그레스와 상비센테 곶': 'Cape St Vincent Sagres',
  카를교: 'Charles Bridge',
  '카를 교': 'Charles Bridge',
  프라하성: 'Prague Castle',
  '프라하 성': 'Prague Castle',
  스타피쉬비치: 'Starfish Beach',
  '스타피쉬 비치': 'Starfish Beach',
  사오비치: 'Sao Beach',
  '사오 비치': 'Sao Beach',
  호국사: 'Ho Quoc Pagoda',
  선셋사나토비치: 'Sunset Sanato Beach',
  '선셋 사나토 비치': 'Sunset Sanato Beach',
  선셋타운: 'Sunset Town',
  '선셋 타운': 'Sunset Town',
  키스브릿지: 'Kiss Bridge',
  '키스 브릿지': 'Kiss Bridge',
  부이페스트야시장: 'Vui Pnest Night Market',
  '부이페스트 야시장': 'Vui Pnest Night Market',
  '부이페스트 바자': 'Vui Pnest Night Market',
  부이페스트: 'Vui Pnest Night Market',
  그랜드월드: 'Grand World',
  '그랜드 월드': 'Grand World',
  코코넛수용소: 'Coconut Tree Prison',
  '코코넛 수용소': 'Coconut Tree Prison',
  소나시야시장: 'Sonasea Night Market',
  '소나시 야시장': 'Sonasea Night Market',
  소나씨야시장: 'Sonasea Night Market',
  '소나씨 야시장': 'Sonasea Night Market',
  치첸이사: 'Chichen Itza',
  타오르미나: 'Taormina Sicily old town',
  그단스크: 'Gdansk Old Town',
  이집트대박물관: 'Grand Egyptian Museum',
  '이집트 대박물관': 'Grand Egyptian Museum',
  혼똠: 'Phu Quoc Hon Thom Cable Car',
  혼똔: 'Phu Quoc Hon Thom Cable Car',
  '썬월드 혼똠': 'Phu Quoc Hon Thom Cable Car',
  썬월드: 'Phu Quoc Hon Thom Cable Car',
  딘커우: 'Dinh Cau Temple',
  '딘커우 사원': 'Dinh Cau Temple',
  쯔엉동야시장: 'Duong Dong Night Market',
  '쯔엉동 야시장': 'Duong Dong Night Market',
  쯔엉동: 'Duong Dong Night Market',
  후추농장: 'Phu Quoc Pepper Farm',
  '후추 농장': 'Phu Quoc Pepper Farm',
  팡아만해상국립공원: 'James Bond Island',
  '팡아만 해상 국립공원': 'James Bond Island',
  팡아만: 'James Bond Island',
  제임스본드섬: 'James Bond Island',
  '제임스 본드': 'James Bond Island',
  산호섬: 'Coral Island Phuket',
  칠바마켓: 'Chillva Market',
  '칠바 마켓': 'Chillva Market',
  푸켓올드타운: 'Phuket Old Town',
  올드타운: 'Phuket Old Town',
  부나켄국립해양공원: 'Bunaken National Marine Park',
  '부나켄 국립해양공원': 'Bunaken National Marine Park',
  부나켄: 'Bunaken National Marine Park',
  축복의그리스도: 'Christ Blessing Statue',
  '축복의 그리스도': 'Christ Blessing Statue',
  크리스트축복: 'Christ Blessing Statue',
  남능댐: 'Nam Ngum Dam',
  블루라군: 'Blue Lagoon Vang Vieng',
  탐짱동굴: 'Tham Chang Cave',
  '탐짱 동굴': 'Tham Chang Cave',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: ALP201 왓씨므앙·방비엥 액티비티 — manifest
  '왓 씨 므앙': 'Wat Si Muang Vientiane',
  왓씨므앙: 'Wat Si Muang Vientiane',
  카약킹: 'Vang Vieng kayaking Nam Song river',
  카약: 'Vang Vieng kayaking Nam Song river',
  짚라인: 'Vang Vieng zipline jungle',
  '라오스 열기구': 'Vang Vieng hot air balloon karst',
  '방비엥 열기구': 'Vang Vieng hot air balloon karst',
  열기구: 'Vang Vieng hot air balloon karst',
  라오아트뮤지엄: 'Lao National Museum Vientiane',
  '조각아트 박물관': 'Lao sculpture art museum Vientiane',
  Corebeer: 'Corebeer Brewery Vientiane',
  'Corebeer Brewery': 'Corebeer Brewery Vientiane',
  파탓루앙: 'Pha That Luang',
  빠뚜사이: 'Patuxai',
  독립기념탑: 'Patuxai',
  왓시사켓: 'Wat Sisaket',
  '왓 시사켓': 'Wat Sisaket',
  성미카엘성당: "St Michael's Cathedral",
  천주교당: "St Michael's Cathedral",
  잔교: 'Zhanqiao Pier',
  칭다오잔교: 'Zhanqiao Pier',
  청도54광장: 'May Fourth Square',
  '54광장': 'May Fourth Square',
  '5.4광장': 'May Fourth Square',
  칭다오올림픽요트경기장: 'Qingdao Olympic Sailing Center',
  올림픽요트경기장: 'Qingdao Olympic Sailing Center',
  지모루시장: 'Jimo Road Market',
  찌모루시장: 'Jimo Road Market',
  지모루: 'Jimo Road Market',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: CAP104 Qingdao 소어산≠Zhanqiao — manifest
  소어산: 'Signal Hill Qingdao',
  '소 어산': 'Signal Hill Qingdao',
  대복도: 'Dabaodao Historic District Qingdao',
  '대 복도': 'Dabaodao Historic District Qingdao',
  소청도: 'Small Qingdao Island Qingdao',
  '소 청도': 'Small Qingdao Island Qingdao',
  극지해양: 'Polar Ocean World',
  마추픽chu: 'Machu Picchu ancient ruins Peru',
  '마추 픽chu': 'Machu Picchu ancient ruins Peru',
  '세계 7대 불가사의 중 하나인 마추픽chu': 'Machu Picchu ancient ruins Peru',
  우유니사막: 'Salar de Uyuni salt flats Bolivia',
  '우유니 사막': 'Salar de Uyuni salt flats Bolivia',
  이과수폭포: 'Iguazu Falls waterfall panorama',
  '이과수 폭포': 'Iguazu Falls waterfall panorama',
  '세계 3대 폭포 이과수 폭포': 'Iguazu Falls waterfall panorama',
  링컨기념관: 'Lincoln Memorial Washington DC',
  '링컨 기념관': 'Lincoln Memorial Washington DC',
  제퍼슨기념관: 'Jefferson Memorial Washington DC',
  '제퍼슨 기념관': 'Jefferson Memorial Washington DC',
  엠파이어스테이트빌딩: 'Empire State Building New York',
  '엠파이어 스테이트 빌딩': 'Empire State Building New York',
  '나이아가라 폭포': 'Niagara Falls waterfall wide angle',
  스카이론전망대: 'Skylon Tower Niagara Falls',
  '스카이론 전망대': 'Skylon Tower Niagara Falls',
  노트르담대성당: 'Notre Dame Basilica Montreal interior',
  '노트르담 대성당': 'Notre Dame Basilica Montreal interior',
  몽모랑시폭포: 'Montmorency Falls Quebec',
  '몽모랑시 폭포': 'Montmorency Falls Quebec',
  그라운드제로: 'One World Trade Center New York',
  '그라운드 제로': 'One World Trade Center New York',
  천섬유람선: 'Thousand Islands St Lawrence River',
  '천섬 유람선': 'Thousand Islands St Lawrence River',
  /** REGRESSION-FREEZE[schedule-segment-poi-oceania-japan-europe]: NZ·AU routeText 세그먼트 — manifest */
  '로토루아 호수': 'Lake Rotorua',
  로토루아호수: 'Lake Rotorua',
  '아그로돔 양털깎이쇼': 'Agrodome Rotorua',
  아그로돜: 'Agrodome Rotorua',
  아그로돔: 'Agrodome Rotorua',
  '스카이라인 곤돌라': 'Skyline Rotorua gondola',
  스카이라인곤돌라: 'Skyline Rotorua gondola',
  '와카레와레와 마오리민속마을': 'Whakarewarewa Maori Village',
  '와카레와레와 마오리 민속마을': 'Whakarewarewa Maori Village',
  와카레와레와: 'Whakarewarewa Maori Village',
  '폴리네시안 스파': 'Polynesian Spa Rotorua',
  '쿠메우 지역 와이너리': 'Kumeu Valley wineries',
  쿠메우: 'Kumeu Valley wineries',
  미션베이: 'Mission Bay Auckland',
  '마이클 조셉 세비지 기념공원': 'Michael Joseph Savage Memorial Auckland',
  마이클조셉세비지기념공원: 'Michael Joseph Savage Memorial Auckland',
  에덴동산: 'Auckland Domain wintergardens',
  '퀸즈타운': 'Queenstown Lake Wakatipu',
  '퀸즈 타운': 'Queenstown Lake Wakatipu',
  퀸스타운: 'Queenstown Lake Wakatipu',
  '퀸스 타운': 'Queenstown Lake Wakatipu',
  크라이스트교회: 'Christ Church Cathedral Christchurch',
  '크라이스트 교회': 'Christ Church Cathedral Christchurch',
  '밀포드 사운드': 'Milford Sound New Zealand',
  밀포드사운드: 'Milford Sound New Zealand',
  '마운트 쿡': 'Mount Cook New Zealand',
  마운트쿡: 'Mount Cook New Zealand',
  '테카포 호수': 'Lake Tekapo Church of Good Shepherd',
  테카포: 'Lake Tekapo Church of Good Shepherd',
  '와이토모 동굴': 'Waitomo Glowworm Caves',
  와이토모: 'Waitomo Glowworm Caves',
  웨이티모: 'Waitomo Glowworm Caves',
  '그레이트 배리어 리프': 'Great Barrier Reef Cairns',
  그레이트배리어리프: 'Great Barrier Reef Cairns',
  '스카이 타워': 'Auckland Sky Tower',
  스카이타워: 'Auckland Sky Tower',
  '서퍼스 파라다이스': 'Surfers Paradise Gold Coast',
  '워너 브러더스': 'Warner Bros Movie World Gold Coast',
  '시드니 타워': 'Sydney Tower Eye',
  '하이드 파크': 'Hyde Park Sydney',
  '로얄 보타닉 가든': 'Royal Botanic Garden Sydney',
  세자매봉: 'Three Sisters Blue Mountains',
  '세 자매봉': 'Three Sisters Blue Mountains',
  '세 자매 봉': 'Three Sisters Blue Mountains',
  '에코 포인트': 'Echo Point Blue Mountains',
  에코포인트: 'Echo Point Blue Mountains',
  '시드니 동물원': 'Taronga Zoo Sydney',
  시드니동물원: 'Taronga Zoo Sydney',
  '시드니 ZOO': 'Taronga Zoo Sydney',
  '세인트 메리 대성당': 'St Marys Cathedral Sydney',
  '세인트 메리스 대성당': 'St Marys Cathedral Sydney',
  '세인트 매리 대성당': 'St Marys Cathedral Sydney',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour PAP100 Sydney — QVB≠Victoria BC Inner Harbour — manifest
  '퀸 빅토리아 빌딩': 'Queen Victoria Building Sydney',
  퀸빅토리아빌딩: 'Queen Victoria Building Sydney',
  달링하버: 'Darling Harbour Sydney',
  '달링 하버': 'Darling Harbour Sydney',
  바랑가루: 'Barangaroo Sydney',
  저비스베이: 'Jervis Bay dolphin cruise',
  '저비스 베이': 'Jervis Bay dolphin cruise',
  '저비스베이 돌핀크루즈': 'Jervis Bay dolphin cruise',
  '쿨랑가타 와이너리': 'Coolangatta Estate Winery',
  쿨랑가타와이너리: 'Coolangatta Estate Winery',
  '화이트 샌드 워크': 'White Sand Walk Jervis Bay',
  '로라 빌리지': 'Laura Village Blue Mountains',
  로라빌리지: 'Laura Village Blue Mountains',
  'MRS 맥콰리 체어': 'Mrs Macquaries Chair Sydney',
  '맥콰리 체어': 'Mrs Macquaries Chair Sydney',
  '록스 거리': 'The Rocks Sydney',
  록스거리: 'The Rocks Sydney',
  'NSW 미술관': 'Art Gallery of New South Wales',
  하버브릿지: 'Sydney Harbour Bridge',
  '하버 브릿지': 'Sydney Harbour Bridge',
  '테즈메이트 호수': 'Lake Te Anau New Zealand',
  테아나우: 'Te Anau glowworm caves New Zealand',
  '파랑이티 해변': 'Piha Beach Auckland',
  /** REGRESSION-FREEZE[schedule-segment-poi-oceania-japan-europe]: 일본·유럽·중동·남미 routeText 세그먼트 — manifest */
  후지산: 'Mount Fuji Japan',
  '후지 산': 'Mount Fuji Japan',
  닛코동조궁: 'Nikko Toshogu Shrine',
  '닛코 동조궁': 'Nikko Toshogu Shrine',
  콜로세움: 'Colosseum Rome',
  '콜로세움 경기장': 'Colosseum Rome',
  사그라다파밀리아: 'Sagrada Familia Barcelona',
  '사그라다 파밀리아': 'Sagrada Familia Barcelona',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: Iberia·남프랑스 ESP104 day-owned POI — manifest
  몬세라트: 'Montserrat Monastery Spain',
  '몬세라트 수도원': 'Montserrat Monastery Spain',
  '스위스 알프스': 'Swiss Alps Matterhorn',
  스위스알프스: 'Swiss Alps Matterhorn',
  페트라: 'Petra Treasury Jordan',
  '페트라 고대도시': 'Petra Treasury Jordan',
  마라케시: 'Marrakech Jemaa el-Fnaa',
  '마라케시 구시가': 'Marrakech medina Morocco',
  리우데자네이로: 'Rio de Janeiro Christ the Redeemer',
  리우데자네이루: 'Rio de Janeiro Christ the Redeemer',
  '예수상': 'Christ the Redeemer Rio de Janeiro',
  /** REGRESSION-FREEZE[schedule-segment-poi-oceania-japan-europe]: NZ 남섬·섬 routeText 세그먼트 — manifest */
  '카와라우 번지': 'Kawarau Gorge Suspension Bridge',
  '카와라우 번지점프대': 'Kawarau Gorge Suspension Bridge',
  카와라우: 'Kawarau Gorge Suspension Bridge',
  애로우타운: 'Arrowtown historic street',
  '카우리번지점프': 'Nevis Bungy Queenstown',
  '카우리 번지': 'Nevis Bungy Queenstown',
  '퀸즈타운 가든': 'Queenstown Gardens',
  퀸즈타운가든: 'Queenstown Gardens',
  거울호수: 'Mirror Lakes Milford Sound',
  '거울 호수': 'Mirror Lakes Milford Sound',
  '호머 터널': 'Homer Tunnel',
  호머터널: 'Homer Tunnel',
  '선한 양치기의 교회': 'Church of Good Shepherd Lake Tekapo',
  '푸카키 호수': 'Lake Pukaki Mount Cook view',
  푸카키: 'Lake Pukaki Mount Cook view',
  '해글리 공원': 'Hagley Park Christchurch',
  '에이번 강': 'Avon River Christchurch',
  '모나 베일': 'Mona Vale Garden Christchurch',
  모나베일: 'Mona Vale Garden Christchurch',
  바이아덕트: 'Christchurch Tram city',
  '크라이스트처치 시내': 'Hagley Park Christchurch',
  '크라이스트처치 시내관광': 'Hagley Park Christchurch',
  '해밀턴 가든': 'Hamilton Gardens',
  해밀턴가든: 'Hamilton Gardens',
  '하무라나 스프링스': 'Hamurana Springs',
  하무라나: 'Hamurana Springs',
  '타우포 호수': 'Lake Taupo',
  타우포: 'Lake Taupo',
  후카폭포: 'Huka Falls',
  '후카 폭포': 'Huka Falls',
  '와이키테 밸리': 'Wai-O-Tapu geothermal Rotorua',
  와이키테: 'Wai-O-Tapu geothermal Rotorua',
  '와이오타푸': 'Wai-O-Tapu geothermal Rotorua',
  '레드우드 수목원': 'Redwoods Whakarewarewa Forest',
  '로토루아 레드우드': 'Redwoods Whakarewarewa Forest',
  레드우드: 'Redwoods Whakarewarewa Forest',
  '마오리족 민속공연': 'Whakarewarewa Maori Village',
  // REGRESSION-FREEZE[register-facts-fetch-resilience]: US west routeText POI → imageKeyword — manifest
  요세미티: 'Yosemite National Park',
  '요세미티 국립공원': 'Yosemite National Park',
  '요세미티 국립 공원': 'Yosemite National Park',
  엘카피탄: 'El Capitan Yosemite',
  '면사포 폭포': 'Bridalveil Fall Yosemite',
  면사포폭포: 'Bridalveil Fall Yosemite',
  '인스피레이션 포인트': 'Inspiration Point Yosemite',
  그랜드캐년: 'Grand Canyon',
  '그랜드 캐년': 'Grand Canyon',
  자이언캐년: 'Zion National Park',
  '자이언 캐년': 'Zion National Park',
  브라이스캐년: 'Bryce Canyon',
  '브라이스 캐년': 'Bryce Canyon',
  홀슈밴드: 'Horseshoe Bend',
  '홀스슈 밴드': 'Horseshoe Bend',
  모뉴먼트밸리: 'Monument Valley',
  '모뉴먼트 밸리': 'Monument Valley',
  '어부의 선착장': "Fisherman's Wharf San Francisco",
  '팔레스 오브 파인 아트': 'Palace of Fine Arts San Francisco',
  트윈픽스: 'Twin Peaks San Francisco',
  앤텔로프캐년: 'Antelope Canyon',
  '앤텔로프 캐년': 'Antelope Canyon',
  // Alaska cruise / Seattle
  '퍼블릭 마켓': 'Pike Place Market Seattle',
  퍼블릭마켓: 'Pike Place Market Seattle',
  '스타벅스 1호점': 'Starbucks Original Store Seattle',
  '알카이 비치': 'Alki Beach Seattle',
  알카이비치: 'Alki Beach Seattle',
  글래시어베이: 'Glacier Bay Alaska',
  '글래시어 베이': 'Glacier Bay Alaska',
  주노: 'Juneau Alaska',
  스캐그웨이: 'Skagway Alaska',
  스케그웨이: 'Skagway Alaska',
  케치칸: 'Ketchikan Alaska',
  '화이트 패스': 'White Pass Yukon Railroad',
  화이트패스: 'White Pass Yukon Railroad',
  이너하버: 'Inner Harbour Victoria',
  '이너 하버': 'Inner Harbour Victoria',
  // REGRESSION-FREEZE[register-facts-fetch-resilience]: operator-batch emptyKw POI fill — manifest
  바스토우: 'Barstow Route 66 California',
  로스앤젤레스: 'Hollywood Sign Los Angeles',
  로스엔젤레스: 'Hollywood Sign Los Angeles',
  라스베이거스: 'Las Vegas Strip',
  라스베가스: 'Las Vegas Strip',
  라플린: 'Laughlin Colorado River',
  코닥극장: 'TCL Chinese Theatre Hollywood',
  '코닥 극장': 'TCL Chinese Theatre Hollywood',
  니지노마츠바라: 'Nijinomatsubara pine grove Saga',
  // REGRESSION-FREEZE[pexels-keyword-kk-fireflies-context]: KK 스타 라운지 → Signal Hill Kota Kinabalu (Petronas 중복키 금지) — manifest
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour AMP7017 KK — lounge waterfront over bare city hub — manifest
  // waterfront/sunset는 finalize trailing strip → bare Kota Kinabalu 회귀; Signal Hill로 고정
  'KK 스타 라운지': 'Signal Hill Kota Kinabalu',
  'KK스타라운지': 'Signal Hill Kota Kinabalu',
  'KK Star Lounge': 'Signal Hill Kota Kinabalu',
  '오르도스 박물관': 'Ordos Museum Inner Mongolia',
  마카테테: 'Makatete Hill',
  '마카테테 힐': 'Makatete Hill',
  '축복하는 예수상': 'Blessing Jesus Statue',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour AIP102 Manado day-route POI — bare city≠Jesus/Siladen — manifest
  반힝키옹: 'Ban Hing Kiong Temple',
  '반힝키옹 사원': 'Ban Hing Kiong Temple',
  '성모 마리아 대성당': 'Manado Cathedral',
  '센트럼 마나도 교회': 'Centrum Manado Church',
  '마나도 베이': 'Manado Bay',
  실라덴: 'Siladen Island',
  '실라덴섬': 'Siladen Island',
  '실라덴 섬': 'Siladen Island',
  '몰디브 리조트': 'Maldives overwater bungalow resort',
  베이커스필드: 'Bakersfield California',
  시애틀: 'Space Needle Seattle',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: Africa SEQP01 — Victoria Falls≠Victoria BC · safari day evidence — manifest
  // bare「빅토리아」캐나다 항구 — 빅토리아폭포·빅토리폴스 아프리카 문맥에서는 SPOT regex 우선
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 런던 V&A ≠ Victoria BC Inner Harbour — manifest
  '빅토리아 & 앨버트': 'Victoria and Albert Museum London',
  '빅토리아 앤드 앨버트': 'Victoria and Albert Museum London',
  '빅토리아앤드앨버트': 'Victoria and Albert Museum London',
  '빅토리아 앨버트': 'Victoria and Albert Museum London',
  'V&A 박물관': 'Victoria and Albert Museum London',
  'V&A박물관': 'Victoria and Albert Museum London',
  빅토리아항: 'Inner Harbour Victoria',
  '빅토리아 이너하버': 'Inner Harbour Victoria',
  /** Alaska cruise Victoria BC — bare「빅토리아」(폭포/폴스 없을 때). Falls는 schedule-poi-regex-ssot */
  빅토리아: 'Inner Harbour Victoria',
  죠잔케이: 'Jozankei',
  '죠잔 케이': 'Jozankei',
  가버먼트가든: 'Government Gardens Rotorua',
  '가버먼트 가든': 'Government Gardens Rotorua',
  '정부 정원': 'Government Gardens Rotorua',
  '식민지시대 관청': 'Government Gardens Rotorua',
  '식민지 시대 관청': 'Government Gardens Rotorua',
  '알칼리성 염화 온천': 'Polynesian Spa Rotorua',
  '염화 온천': 'Polynesian Spa Rotorua',
  바스타키아: 'Al Fahidi Historical Dubai',
  '알 파히디': 'Al Fahidi Historical Dubai',
  알파히디: 'Al Fahidi Historical Dubai',
  '셰이크 모하메드 궁전': 'Sheikh Mohammed Palace Dubai',
  '조이 아일랜드': 'Maldives Joy Island lagoon villa',
  조이아일랜드: 'Maldives Joy Island lagoon villa',
  '오버워터 빌라': 'Maldives overwater bungalow resort',
  오버워터빌라: 'Maldives overwater bungalow resort',
  라군빌라: 'Maldives lagoon villa turquoise water',
  '라군 빌라': 'Maldives lagoon villa turquoise water',
  시그나기: 'Signagi Georgia wine town',
  보드베: 'Bodbe Monastery Georgia',
  '보드베 교회': 'Bodbe Monastery Georgia',
  므츠헤타: 'Mtskheta Georgia ancient capital',
  아나누리: 'Ananuri Fortress Georgia',
  '아나누리 교회': 'Ananuri Fortress Georgia',
  즈바리: 'Jvari Monastery Mtskheta',
  '즈바리 수도원': 'Jvari Monastery Mtskheta',
  스베티츠호벨리: 'Svetitskhoveli Cathedral Mtskheta',
  '스베티츠호벨리 대성당': 'Svetitskhoveli Cathedral Mtskheta',
  '아일랜드 호핑': 'Kota Kinabalu island hopping',
  '아일랜드 투어': 'Kota Kinabalu island hopping',
  껌벽: 'Juneau Waterfront Alaska',
  '파인애플 농장': 'Pineapple Farm Hawaii',
  상파울: 'Sao Paulo Cathedral',
  상파울로: 'Sao Paulo Cathedral',
  비엔티엔: 'Patuxai Monument Vientiane',
  '비엔티엔 근교': 'Buddha Park Vientiane',
  비엔티안: 'Pha That Luang Vientiane',
  신닷: 'That Luang Vientiane',
  // 삿포/삿포로 bare city는 DESTINATION_MAP(Sapporo). 오도리공원은 명시 POI만.
  오도리공원: 'Odori Park Sapporo',
  '오도리 공원': 'Odori Park Sapporo',
  장백폭포: 'Changbai Waterfall',
  녹연담: 'Green Pool Changbai Mountain',
  지하삼림: 'Underground Forest Changbai',
  '온천지대': 'Changbai Hot Springs',
  '5D플라잉': 'Changbai Mountain Flight Theater',
  생테밀리옹: 'Saint Emilion Village France',
  '보르도 생테밀리옹 와이너리': 'Saint Emilion Winery Bordeaux',
  '프랑스/생테밀리옹': 'Saint Emilion Village France',
  카르카손: 'Carcassonne Castle',
  솔로프라: 'Solopaca Italy',
  '이탈리아/솔로프라': 'Solopaca Italy',
  '트롤리 마을': 'Trulli Houses Alberobello',
  마테라: 'Matera Cave Dwellings',
  '오래된동굴 주거군락': 'Matera Sassi Cave Houses',
  포덴차: 'Potenza Italy Historic Center',
  '레오디나스 청동상': 'Leonidas Monument Thermopylae',
  '레오디나스 청동상 조망': 'Leonidas Monument Thermopylae',
  테르모필레: 'Thermopylae Greece',
  '아테네 야경': 'Acropolis Athens night view',
  '티톱섬 전망대': 'Ti Top Island Halong Bay',
  '티톱섬': 'Ti Top Island Halong Bay',
  석회동굴: 'Surprise Cave Halong Bay',
  '하롱베이 석회동굴': 'Surprise Cave Halong Bay',
  '하롱 석회동굴': 'Surprise Cave Halong Bay',
  그랑거리: 'Grande Rue shopping Nice',
  '대분수 광장': 'Fontaine du Soleil Nice',
  '크루아제트 대': 'Croisette Cannes',
  '프롬나드 데 장글래': 'Promenade des Anglais Nice',
  '니스 해변': 'Promenade des Anglais Nice Beach',
  '니스 구시가지': 'Old Town Nice France',
  촐폰아타: 'Cholpon Ata Kyrgyzstan',
  '알라아르차 국립공원': 'Ala Archa National Park',
  알라아르차: 'Ala Archa National Park',
  이식쿨호수: 'Issyk Kul Lake',
  '이식쿨 호수': 'Issyk Kul Lake',
  이식쿨유람선: 'Issyk Kul Lake Cruise',
  '르호르도 종교관': 'Rukh Ordo Cultural Center',
  암각화박물관: 'Petroglyph Museum Cholpon Ata',
  알라투광장: 'Ala Too Square Bishkek',
  승리광장: 'Victory Square Bishkek',
  '바자르 시장': 'Osh Bazaar Bishkek',
  오르후스: 'Aarhus Cathedral Denmark',
  오덴세: 'Hans Christian Andersen Museum Odense',
  빌뉴스: 'Gediminas Tower Vilnius',
  '리투아니아/빌뉴스': 'Gediminas Tower Vilnius',
  '빌뉴스 대성당': 'Vilnius Cathedral',
  '새벽의 문': 'Gate of Dawn Vilnius',
  '성 안나 교회': 'St Anne Church Vilnius',
  '빌뉴스 대학교': 'Vilnius University Courtyard',
  갠지스강: 'Ganges River',
  '갠지스 강': 'Ganges River',
  // REGRESSION-FREEZE[schedule-image-keyword-dual-slot]: Khajuraho Complex≡Temples semantic — manifest
  '서부 사원군': 'Khajuraho Temples',
  '동부 사원군': 'Khajuraho Temples',
  '서부 사원군 & 동부 사원군': 'Khajuraho Temples',
  카주라호: 'Khajuraho Temples',
  '작은 인어상': 'Little Mermaid Copenhagen',
  '크리스티안스보르 궁전': 'Christiansborg Palace Copenhagen',
  '게피온 분수대': 'Gefion Fountain Copenhagen',
  라르달: 'Laerdal Norway Fjord',
  '천문시계': 'Prague Astronomical Clock',
  '하벨 시장': 'Havel Market Prague',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: EEP138 Dresden Semper·성모≠Prague — manifest
  '젬퍼 오페라': 'Semperoper Dresden',
  젬퍼오페라: 'Semperoper Dresden',
  '드레스덴 성모 교회': 'Dresden Frauenkirche Cathedral',
  '성모 교회': 'Dresden Frauenkirche Cathedral',
  '드레스덴 크리스마스마켓': 'Dresden Christmas Market',
  '드레스덴 크리스마스 마켓': 'Dresden Christmas Market',
  스트라호프: 'Strahov Monastery Prague',
  '스트라호프 수도원': 'Strahov Monastery Prague',
  '프라하 스트라호프 수도원': 'Strahov Monastery Prague',
  리에그로비: 'Riegrovy Sady Prague',
  '리에그로비 공원': 'Riegrovy Sady Prague',
  '라트란 거리': 'Latran Street Cesky Krumlov',
  라트란: 'Latran Street Cesky Krumlov',
  뜨르들: 'Trdelnik Old Town Prague',
  '클리브랜드 댐': 'Cleveland Dam Vancouver',
  '클리브랜드 댐 cleveland dam': 'Cleveland Dam Vancouver',
  '캐필라노 연어 부화장': 'Capilano Salmon Hatchery',
  '연어 양식장': 'Capilano Salmon Hatchery',
  씨월드: 'SeaWorld Abu Dhabi',
  '페라리 월드': 'Ferrari World Abu Dhabi',
  '워너 브라더스 월드': 'Warner Bros World Abu Dhabi',
  '야스아일랜드 테마파크': 'Yas Island Theme Park',
  // 사이판 PIC 일정 관용구 — 제주 새섬(Saeseom)과 혼동 금지
  '천혜의 자연 새섬': 'Saipan Bird Island',
  마나가하: 'Managaha Island Saipan',
  마나가하섬: 'Managaha Island Saipan',
  만세절벽: 'Suicide Cliff Saipan',
  '한국인 위령탑': 'Korean Peace Memorial Saipan',
  '조텐 쇼핑센터': 'Joeten Shopping Center Saipan',
  조텐: 'Joeten Shopping Center Saipan',
  '보홀 국립박물관': 'Bohol National Museum',
  '바클레욘 성당': 'Baclayon Church Bohol',
  '혈맹 기념비': 'Blood Compact Monument Bohol',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 보홀·세부·방콕·발리 한글 route — manifest
  초콜릿힐: 'Chocolate Hills Bohol',
  '초콜릿 힐': 'Chocolate Hills Bohol',
  '보홀 초콜릿힐': 'Chocolate Hills Bohol',
  밤부브릿지: 'Bamboo Bridge Bohol',
  '밤부 브릿지': 'Bamboo Bridge Bohol',
  '노스젠 밤부브릿지': 'Bamboo Bridge Bohol',
  알로나비치: 'Alona Beach Bohol',
  '알로나 비치': 'Alona Beach Bohol',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 보홀 발리카삭·버진아일랜드≠Bali bleed — manifest
  발리카삭: 'Balicasag Island Bohol',
  '발리카삭 섬': 'Balicasag Island Bohol',
  '버진 아일랜드': 'Virgin Island Bohol',
  버진아일랜드: 'Virgin Island Bohol',
  올랑고섬: 'Olango Island Cebu',
  올랑고: 'Olango Island Cebu',
  막탄: 'Mactan Island Cebu',
  '막탄 섬': 'Mactan Island Cebu',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AVP227 나트랑 해적호핑≠Cebu Pirate — manifest
  '나트랑 해적 호핑': 'Nha Trang Pirate Island Hopping',
  '나트랑 해적호핑': 'Nha Trang Pirate Island Hopping',
  '나트랑 레일웨이 카페': 'Nha Trang Railway Cafe',
  '나트랑 레일웨이카페': 'Nha Trang Railway Cafe',
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: APP221 Cebu 2030 해적호핑·정어리떼 — manifest
  해적호핑: 'Cebu Pirate Island Hopping',
  '해적 호핑': 'Cebu Pirate Island Hopping',
  정어리떼: 'Mactan Sardine Snorkeling',
  '정어리떼 스노클링': 'Mactan Sardine Snorkeling',
  정어리떼스노클링: 'Mactan Sardine Snorkeling',
  '막탄 정어리떼': 'Mactan Sardine Snorkeling',
  '막탄 정어리떼 스노클링': 'Mactan Sardine Snorkeling',
  왓아룬: 'Wat Arun Bangkok',
  '왓 아룬': 'Wat Arun Bangkok',
  짜오프라야: 'Chao Phraya River Bangkok',
  '방콕 왕궁': 'Grand Palace Bangkok',
  우루와투: 'Uluwatu Temple Bali',
  '우루와투 사원': 'Uluwatu Temple Bali',
  딴중아렌: 'Tanah Lot Temple Bali',
  '따나롯': 'Tanah Lot Temple Bali',
  돈키빌리지: 'Donkey Village',
  '마이크로네시아 몰': 'DFS Galleria Saipan',
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 대련 동관거리≠Russian Street — manifest
  '대련 동관거리': 'Dongguan Street Dalian',
  동관거리: 'Dongguan Street Dalian',
  러시아거리: 'Russian Street Dalian',
  '대련 러시아거리': 'Russian Street Dalian',
  '연화산 전망대': 'Yanhuashan Viewpoint Dalian',
  연화산: 'Yanhuashan Viewpoint Dalian',
  성해광장: 'Xinghai Square Dalian',
  동방수성: 'Oriental Water City Dalian',
  여순감옥: 'Lushun Prison Museum Dalian',
  '여순관동법원': 'Lushun Court Museum Dalian',
  프레이케스톨렌: 'Preikestolen Pulpit Rock Norway',
  프레이케스톨론: 'Preikestolen Pulpit Rock Norway',
  '십자가의 언덕': 'Hill of Crosses Lithuania',
  레르달: 'Laerdal Norway Fjord',
  '스웨덴 왕궁': 'Stockholm Royal Palace',
  '스톡홀름 왕궁': 'Stockholm Royal Palace',
  '스톡홀름 시청': 'Stockholm City Hall',
  카즈베즈: 'Mount Kazbek Georgia',
  '게르게티 츠민다 사메바 교회': 'Gergeti Trinity Church',
  '나리칼라 성': 'Narikala Fortress Tbilisi',
  시오니대성당: 'Sioni Cathedral Tbilisi',
  '성삼위 사메바 교회': 'Sameba Cathedral Tbilisi',
  알라베르디: 'Alaverdi Monastery Armenia',
  예레반: 'Cascade Complex Yerevan',
  '아그파트 수도원': 'Haghpat Monastery',
  꼬냑박물관: 'Ararat Cognac Museum Yerevan',
  코비랍: 'Khor Virap Monastery',
  '코비랍 수도원': 'Khor Virap Monastery',
  '게하르트 수도원': 'Geghard Monastery',
  '아라랏 산': 'Mount Ararat View',
  '가르니 신전': 'Garni Temple Armenia',
  '초베국립공원': 'Chobe National Park',
  '초베국립공원 보트사파리': 'Chobe River Boat Safari',
  '초베 사륜구동 게임 드라이브 사파리': 'Chobe Game Drive Safari',
  '빅토리 폴스': 'Victoria Falls',
  '미완성의 오벨리스크': 'Unfinished Obelisk Aswan',
  필레신전: 'Philae Temple Aswan',
  '누비안 빌리지': 'Nubian Village Aswan',
  '사카라+멤피스': 'Saqqara Pyramid Memphis',
  사카라: 'Saqqara Step Pyramid',
  멤피스: 'Memphis Egypt Ruins',
  '사막을 느낄 수 있는 낙타': 'Camel Ride Ordos Desert',
  '사막을 질주하는 오프로드 서핑카': 'Desert Offroad Ordos',
  향사완: 'Xiangshawan Desert Ordos',
  인컨타라: 'Xiangshawan Desert Ordos',
  '옌뜨 국립공원': 'Yen Tu National Park Vietnam',
  '옌뜨 국립공원+케이블카': 'Yen Tu National Park Cable Car',
  옌뜨: 'Yen Tu National Park Vietnam',
  '벨베데레 궁전': 'Belvedere Palace Vienna',
  '벨베데레 궁전 상궁': 'Belvedere Palace Vienna',
  '벨베데레 상궁': 'Belvedere Palace Vienna',
  '성 슈테판 성당': 'St Stephens Cathedral Vienna',
  '케른트너 거리': 'Kartner Strasse Vienna',
  루브르: 'Louvre Museum Paris',
  '사디얏 아일랜드': 'Saadiyat Island Abu Dhabi',
  '사디얏 아일랜드 문화': 'Saadiyat Island Cultural District',
  '아랍에미리트 대통령궁': 'Qasr Al Watan Presidential Palace',
  '마꾸꼬 사파리': 'Macuco Safari Iguazu Falls',
  '정글 속 짜릿한 모험 마꾸꼬 사파리': 'Macuco Safari Iguazu Falls',
}

/** 테마 태그(themeTags) 한국어/혼용 → Pexels 검색용 영어 (후순위 fallback) */
const THEME_TAG_MAP: Record<string, string> = {
  해변: 'beach',
  오션뷰: 'ocean view',
  바다: 'beach',
  허니문: 'honeymoon',
  신혼: 'honeymoon',
  가족: 'family travel',
  가족여행: 'family travel',
  테마파크: 'theme park',
  놀이공원: 'theme park',
  야경: 'night view',
  럭셔리: 'luxury travel',
  리조트: 'resort',
  스파: 'spa resort',
  골프: 'golf',
  크루즈: 'cruise',
  자연: 'nature landscape',
  전통: 'traditional culture',
  힐링: 'nature relaxation',
  맛집: 'food travel',
  쇼핑: 'shopping',
  시티: 'city',
  도시: 'city',
  문화: 'culture',
  역사: 'historic',
  오지: 'nature',
}

const MAX_TERMS = 3
const MAX_LENGTH = 50
const MAX_ATTRACTION_WORDS = 4

const POI_KO_KEYS_SORTED = Object.keys(POI_KO_TO_EN).sort((a, b) => b.length - a.length)

/** 목적지 고정 명소 — 동일 텍스트에 해당 지역·허브 언급 없으면 매핑 금지(지역별 POI 테이블 대신 문맥 SSOT) */
// REGRESSION-FREEZE[pexels-keyword-kk-fireflies-context]: KK·말레이 명소 — 코타/키나발루 문맥 없으면 반딧불 등 매핑 금지 — manifest
const POI_KO_MAPPING_CONTEXT_RE: Record<string, RegExp> = {
  // REGRESSION-FREEZE[register-pre-photo-poi-ko-own-route-gap]: 국제거리·용궁 오매칭 방지 — manifest
  국제거리: /나하|오키나와|Naha|Okinawa|란타나|레아레아|츄라우미|슈리/i,
  용궁: /용궁|마령하|귀주|Guizhou|안순|라평|황과수|청암|Guiyang|뱃놀이|대협곡|동굴/i,
  '아일랜드 투어': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia/i,
  '선셋 반딧불': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|만따나니|Mantanani/i,
  '선셋 반딧불이': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|만따나니|Mantanani/i,
  '코타키나발루 시티 모스크': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia/i,
  '이슬람 사원': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|KK/i,
  키나발루: /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|국립\s*공원/i,
  '키나발루 국립공원': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia/i,
  만따나니: /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|Mantanani/i,
  '만따나니 아일랜드': /코타|키나발루|Kinabalu|Kota|말레이|Malaysia|Mantanani/i,
  나라: /(?:奈良|나라시|Nara|일본|Japan|오사카|Osaka|Kyoto|교토)/i,
  /** Manado·술라웨시 축복 예수상 — 리우 Christ와 분리. bare 리우 금지(불리우는). */
  예수상: /(?:리우\s*데|리오\s*데|Rio\s*de\s*Janeiro|브라질|Brazil|Corcovado|코르코바도)/i,
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: ALP201 왓씨므앙·방비엥 액티비티 — manifest
  카약킹: /방비엥|Vang\s*Vieng|라오스|Laos|Nam\s*Song/i,
  카약: /방비엥|Vang\s*Vieng|라오스|Laos|Nam\s*Song/i,
  짚라인: /방비엥|Vang\s*Vieng|라오스|Laos/i,
  열기구: /방비엥|Vang\s*Vieng|라오스|Laos/i,
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: ASP214 멀라이언·페라나칸·실로소 — manifest
  스카이파크: /싱가포르|Singapore|마리나|Marina/i,
  페라나칸: /싱가포르|Singapore|페라나칸|Peranakan/i,
  실로소: /센토사|Sentosa|실로소|Siloso|싱가포르|Singapore/i,
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: Singapore botanic/Haji Lane context — manifest
  '보타닉 가든': /싱가포르|Singapore|보타닉|Botanic/i,
  보타닉가든: /싱가포르|Singapore|보타닉|Botanic/i,
  '국립 식물원': /싱가포르|Singapore|보타닉|Botanic|식물원/i,
  하지레인: /싱가포르|Singapore|하지레인|Haji/i,
  리버원더스: /싱가포르|Singapore|리버원더|River\s*Wonders/i,
  '시티 팰리스': /우다이푸르|Udaipur|작디쉬|Jagdish|인도|India/i,
  '화산 국립공원': /빅아일랜드|하와이|Hawaii|킬라우에아|Volcanoes|오아후|Oahu/i,
  '빅아일랜드 화산 국립공원': /빅아일랜드|하와이|Hawaii|Volcanoes/i,
  // REGRESSION-FREEZE[register-pre-photo-pkg-middle-kw-fill]: residual14 POI context — manifest
  '해변사원': /마말라|Mahabalipuram|마말라뿌람|해변사원|Shore\s*Temple/i,
  고린도: /고린도|Corinth|미케네|나프플리오|그리스|Greece/i,
  루르드: /루르드|Lourdes|순례|생장|프랑스|France/i,
  레온: /레온|Leon|부르고스|Burgos|산티아고|순례|스페인|Spain/i,
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AVP205 롱비엔·하노이 구시가지 — manifest
  구시가지: /하노이|Hanoi|호안끼엠|스트리트카|베트남|Vietnam|롱비엔|Long\s*Bien/i,
  '하노이 구시가지': /하노이|Hanoi|호안끼엠|베트남|Vietnam/i,
  '하노이 스트리트카': /하노이|Hanoi|스트리트카|베트남|Vietnam/i,
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: EEP138 Dresden Semper·성모≠Prague — manifest
  '성모 교회': /드레스덴|Dresden|젬퍼|Semper|작센|Frauenkirche/i,
  '드레스덴 성모 교회': /드레스덴|Dresden|성모|Frauenkirche/i,
  /** NYC Central Park — 두짓·방콕·태국 문맥이면 Dusit 전용 키만 (아래 deny) */
}

function poiKoMappingAllowed(ko: string, text: string): boolean {
  // REGRESSION-FREEZE[register-aurora-primary-image-keyword]: 오로라≠로라 — manifest
  // REGRESSION-FREEZE[register-schedule-city-soft-alt-day-route]: 오로라 빌리지≠Laura Village substring — manifest
  if (ko === '로라 빌리지' || ko === '로라빌리지') {
    if (/오로라/i.test(text)) return false
    if (!(/(?<![가-힣])로라\s*빌리지|(?<![가-힣])로라빌리지/u.test(text) || /Laura\s*Village/i.test(text))) {
      return false
    }
  }
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 홍콩 디즈니랜드 ≠ Tokyo/Shanghai — manifest
  if (ko === '디즈니랜드' || ko === '도쿄디즈니랜드') {
    if (/홍콩|Hong\s*Kong|香港/i.test(text)) return false
    if (/상하이|Shanghai/i.test(text)) return false
    if (ko === '도쿄디즈니랜드') return true
    return /도쿄|일본|오사카|Tokyo|Japan|디즈니씨/i.test(text)
  }
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: Africa SEQP01 — bare 빅토리아≠Falls/Peak — manifest
  if (ko === '빅토리아' && /폭포|폴스|피크|Peak|Falls/i.test(text)) return false
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: ModeTour PAP100 Sydney — QVB≠Victoria BC Inner Harbour — manifest
  if (
    ko === '빅토리아' &&
    /퀸\s*빅토리아|빅토리아\s*빌딩|Queen\s*Victoria\s*Building|\bQVB\b|시드니|Sydney|달링|Darling/i.test(text)
  ) {
    return false
  }
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: 런던 V&A ≠ Victoria BC Inner Harbour — manifest
  if (
    ko === '빅토리아' &&
    /앨버트|Albert|V\s*&\s*A|박물관|Museum|런던|London|켄싱턴|Kensington/i.test(text)
  ) {
    return false
  }
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: 두짓 센트럴 파크≠NYC Central Park — manifest
  if (
    (ko === '센트럴 파크' || ko === '센트럴파크') &&
    /두짓|Dusit|방콕|Bangkok|태국|Thailand|파타야|Pattaya/i.test(text)
  ) {
    return false
  }
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AVP227 나트랑 해적호핑≠Cebu Pirate — manifest
  if (
    (ko === '해적호핑' || ko === '해적 호핑') &&
    /나트랑|Nha\s*Trang|베트남|Vietnam|다낭|Da\s*Nang|푸꾸옥|Phu\s*Quoc/i.test(text) &&
    !/세부|Cebu|필리핀|Philippines|막탄|Mactan|보홀|Bohol/i.test(text)
  ) {
    return false
  }
  // REGRESSION-FREEZE[register-schedule-sea-poi-kw]: AYP261 코타키나발루≠Kinabalu Park — manifest
  if (ko === '키나발루') {
    const stripped = text.replace(/코\s*타\s*키나발루|Kota\s*Kinabalu/gi, ' ')
    if (!/키나발루|Kinabalu|국립\s*공원/i.test(stripped)) return false
  }
  if (ko === '산토리니') {
    // REGRESSION-FREEZE[pexels-normalize-da-nang-not-da]: 다낭 작은 산토리니 ≠ 그리스 — manifest
    if (/다낭|베트남|Da\s*Nang|Vietnam|손짜|한시장/i.test(text)) return false
  }
  // 선택관광 이름만 있는 「만따나니 아일랜드 호핑투어」는 도시명이 없어도 만따나니다.
  // 맥락 정규식이 코타키나발루를 요구하면 더 짧은 「아일랜드 호핑」으로 떨어진다.
  if (ko === '만따나니' || ko === '만따나니 아일랜드') return true
  const req = POI_KO_MAPPING_CONTEXT_RE[ko]
  if (!req) return true
  return req.test(text)
}

/**
 * 영문 키워드에 DESTINATION_MAP 허브가 들어 있는데 상품·당일 routeText에 근거가 없으면 true.
 * 지역별 POI 목록 없이 공용 도시 사전만으로 타 목적지 bleed 차단.
 */
export function scheduleKeywordEmbedsForeignDestinationHub(
  keyword: string | null | undefined,
  productDestination: string | null | undefined,
  rowHaystack: string,
): boolean {
  const raw = String(keyword ?? '').trim()
  if (!raw) return false
  const kwNorm = normalizeSemanticPoiKey(raw)
  if (!kwNorm) return false
  const evidence = [productDestination, rowHaystack].filter(Boolean).join('\n')
  const evidenceLower = evidence.toLowerCase()
  for (const [ko, en] of Object.entries(DESTINATION_MAP)) {
    const enNorm = normalizeSemanticPoiKey(en)
    if (!enNorm || enNorm.length < 4) continue
    if (!kwNorm.includes(enNorm) && !raw.toLowerCase().includes(en.toLowerCase())) continue
    if (evidence.includes(ko) || evidenceLower.includes(en.toLowerCase())) continue
    return true
  }
  return false
}

/**
 * 스크래퍼·공급사 페이지에 섞인 JSON/API 덤프가 title·destination 등에 들어오면
 * Pexels/Gemini 검색어가 `"gnbMenuEventTypeWebCode":null` 같은 문자열로 오염된다 — 미디어용으로 제외.
 */
export function isLikelyJsonOrWebApiDump(s: string | null | undefined): boolean {
  if (!s?.trim()) return false
  const t = s.trim()
  // 객체형 페이지/API 덤프 (상품명·목적지 필드에 붙는 경우)
  if (t.startsWith('{') && /"[^"]+"\s*:/.test(t)) return true
  if (t.includes('gnbMenuEventTypeWebCode') || t.includes('"gnbMenu')) return true
  if (t.includes('openapi.naver.com') || t.includes('nid.naver.com')) return true
  // `[` 로 시작하는 건 정상 schedule 배열일 수 있음 — 배열이 아닌 긴 덤프만
  const keyLike = t.match(/"[\w]+"\s*:/g)
  if (!t.startsWith('[') && keyLike && keyLike.length >= 4 && t.length > 80) return true
  return false
}

function mediaSafe(s: string | null | undefined): string | null {
  if (s == null || s === '') return s ?? null
  return isLikelyJsonOrWebApiDump(s) ? null : s
}

/** 일정 이미지·중복 제거용: 동일 명소 판별 */
export function normalizeSemanticPoiKey(s: string): string {
  // REGRESSION-FREEZE[register-fit-gemini-desc-verify]: Sacré-Cœur≡Sacre Coeur — manifest
  return s
    .trim()
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
}

export function mapKoreanPoiSegment(segment: string): string {
  const t = segment.trim()
  if (!t) return ''
  const compact = t.replace(/\s+/g, '')
  for (const ko of POI_KO_KEYS_SORTED) {
    if (!koreanHaystackIncludesMapToken(t, ko) && !koreanHaystackIncludesMapToken(compact, ko)) continue
    if (!poiKoMappingAllowed(ko, t)) continue
    return POI_KO_TO_EN[ko] ?? ''
  }
  return ''
}

/** routeText·일정 본문에서 매핑 가능한 한글 POI를 긴 키 우선·중복 없이 모두 수집 */
export function findAllMappedKoreanPoisInText(text: string): string[] {
  return findMappedKoreanPoisInTextByMentionOrder(text).map((x) => x.en)
}

/** 본문 등장 순서대로 매핑된 한글 POI → 영문 (일정 1순위 명소 선택용) */
export function findMappedKoreanPoisInTextByMentionOrder(text: string): Array<{ en: string; idx: number }> {
  const t = String(text ?? '').trim()
  if (!t) return []
  const out: Array<{ en: string; idx: number }> = []
  const seen = new Set<string>()
  for (const ko of POI_KO_KEYS_SORTED) {
    if (!koreanHaystackIncludesMapToken(t, ko)) continue
    if (!poiKoMappingAllowed(ko, t)) continue
    const en = (POI_KO_TO_EN[ko] ?? '').trim()
    if (!en) continue
    const key = en.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ en, idx: t.indexOf(ko) })
  }
  out.sort((a, b) => a.idx - b.idx)
  return out
}

function normalize(s: string): string {
  return s.trim().replace(/\s+/g, ' ')
}

// 성능(12/06 PR #227 CI 시간 초과): 같은 토큰의 경계 정규식을 호출마다 새로 만들지 않는다(전역 플래그 없음 → 상태 없음, 결과 같음).
const koreanTokenBoundaryReMemo = new Map<string, RegExp>()
function koreanTokenBoundaryRe(ko: string): RegExp {
  let re = koreanTokenBoundaryReMemo.get(ko)
  if (!re) {
    const escaped = ko.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u')
    koreanTokenBoundaryReMemo.set(ko, re)
  }
  return re
}

/** 짧은 한글 토큰(나라 등) — "나라의" 같은 부분문자열 오매칭 방지 */
export function koreanHaystackIncludesMapToken(haystack: string, token: string): boolean {
  const t = haystack.trim()
  const ko = token.trim()
  if (!t || !ko) return false
  const compactHay = t.replace(/\s+/g, '')
  const compactKo = ko.replace(/\s+/g, '')
  if ([...ko].length <= 3) {
    if (koreanTokenBoundaryRe(ko).test(t)) return true
    if (compactKo.length <= 3 && compactHay.includes(compactKo)) {
      const idx = compactHay.indexOf(compactKo)
      const before = idx > 0 ? compactHay[idx - 1]! : ''
      const after = idx + compactKo.length < compactHay.length ? compactHay[idx + compactKo.length]! : ''
      const isHangul = (ch: string) => /\p{Script=Hangul}/u.test(ch)
      if (!isHangul(before) && !isHangul(after)) return true
    }
    return false
  }
  return t.includes(ko) || compactHay.includes(compactKo)
}

/** `DESTINATION_MAP` 단일 단어 도시·국가명만 — 복합 지명(타지마할·Palas de Rei 등)은 false */
export function isKnownDestinationCityEnglishKeyword(kw: string): boolean {
  const words = kw.trim().split(/\s+/).filter(Boolean)
  if (words.length !== 1) return false
  const k = normalizeSemanticPoiKey(kw)
  if (!k) return false
  for (const en of Object.values(DESTINATION_MAP)) {
    if (en.trim().split(/\s+/).filter(Boolean).length !== 1) continue
    if (normalizeSemanticPoiKey(en) === k) return true
  }
  return false
}

/** `DESTINATION_MAP` 영문 값과 동일 — Hong Kong·Kota Kinabalu 등 복합 허브 도시명 */
export function isDestinationMapEnglishHubKeyword(kw: string): boolean {
  const nk = normalizeSemanticPoiKey(kw)
  if (!nk) return false
  for (const en of Object.values(DESTINATION_MAP)) {
    if (normalizeSemanticPoiKey(en) === nk) return true
  }
  return false
}

/** 상품 목적지와 동일한 허브 도시·지역(Phu Quoc 등 복합 지명 포함) */
export function isDestinationHubEnglishKeyword(
  kw: string,
  productDestination: string | null | undefined,
): boolean {
  if (isKnownDestinationCityEnglishKeyword(kw)) return true
  const destEn = mapDestination(String(productDestination ?? '').trim())
  if (!destEn) return false
  return normalizeSemanticPoiKey(kw) === normalizeSemanticPoiKey(destEn)
}

export function mapDestination(destination: string | null): string {
  if (!destination) return ''
  if (isLikelyJsonOrWebApiDump(destination)) return ''
  const t = normalize(destination)
  if (!t) return ''
  for (const ko of DESTINATION_MAP_KEYS_SORTED) {
    if (koreanHaystackIncludesMapToken(t, ko)) return DESTINATION_MAP[ko] ?? ''
  }
  // REGRESSION-FREEZE[schedule-poi-regex-ssot]: Africa SEQP01 — Victoria Falls≠Victoria BC · safari day evidence — manifest
  // 권역명(아프리카/Asia) identity 통과 금지 — 귀국 soft-dup·destination hub 오용
  if (
    /^(?:유럽|아시아|아프리카|중동|중남미|북미|오세아니아|동남아|동남아시아|미주)$/u.test(t) ||
    /^(?:Europe|Asia(?:\s*Pacific)?|Africa|Americas?|Oceania|Middle\s*East|Southeast\s*Asia)$/i.test(t)
  ) {
    return ''
  }
  return t
}

function mapRegion(region: string | null): string {
  if (!region) return ''
  if (isLikelyJsonOrWebApiDump(region)) return ''
  const t = normalize(region)
  if (!t) return ''
  for (const [ko, en] of Object.entries(REGION_MAP)) {
    if (t.includes(ko)) return en
  }
  return t
}

/** themeTags 쉼표 구분에서 첫 번째 유효 태그를 영어로 매핑 */
function mapFirstThemeTag(themeTags: string | null): string {
  if (!themeTags) return ''
  if (isLikelyJsonOrWebApiDump(themeTags)) return ''
  const tags = themeTags
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const tag of tags) {
    const lower = tag.toLowerCase()
    for (const [ko, en] of Object.entries(THEME_TAG_MAP)) {
      if (tag.includes(ko) || lower === ko.toLowerCase()) return en
    }
    if (/^[a-zA-Z\s]+$/.test(tag) && tag.length <= 20) return tag
  }
  return ''
}

/** 2~4단어, 짧은 실전 검색어 */
export function sanitizeAttractionPhrase(s: string | null | undefined): string {
  if (!s) return ''
  let t = normalize(s)
  if (!t) return ''
  const words = t.split(/\s+/).filter(Boolean).slice(0, MAX_ATTRACTION_WORDS)
  t = words.join(' ')
  if (t.length > MAX_LENGTH) t = t.slice(0, MAX_LENGTH).trim()
  return t
}

/**
 * 일정/POI 한 줄에서 Pexels용 **영문 관광지명**을 우선 추출.
 * 1) `POI_KO_TO_EN` 매핑 2) 괄호 안 라틴 구문 3) 짧은 라틴만으로 된 토큰
 */
export function extractEnglishPoiFromLabel(label: string | null | undefined): string {
  if (!label?.trim()) return ''
  const t = label.trim()
  const mapped = mapKoreanPoiSegment(t)
  if (mapped) {
    const q = sanitizeAttractionPhrase(mapped)
    if (q) return q
  }
  const paren = t.match(/\(\s*([A-Za-z][A-Za-z0-9\s,.'-]{2,48})\s*\)/)
  if (paren?.[1]) {
    const q = sanitizeAttractionPhrase(paren[1])
    if (q && isLatinAttractionName(q)) return q
  }
  if (isLatinAttractionName(t)) return sanitizeAttractionPhrase(t)
  return ''
}

/** 라틴 문자 위주인 명소명(편명·검색에 적합) */
function isLatinAttractionName(s: string): boolean {
  if (!s || s.length < 2) return false
  const letters = s.replace(/[^a-zA-Z]/g, '').length
  return letters >= Math.min(4, s.length * 0.5)
}

/** poiNamesRaw: 매핑된 한글 명소 → 영어, 없으면 첫 라틴 구간 */
function firstPoiFromRaw(poiNamesRaw: string | null | undefined): string {
  if (isLikelyJsonOrWebApiDump(poiNamesRaw)) return ''
  const hit = firstPoiSearchTermExcluding(poiNamesRaw, new Set())
  return hit ?? ''
}

/**
 * 이전 일차에서 이미 쓴 명소(semantic key)는 제외하고 첫 검색어 후보 반환.
 */
export function firstPoiSearchTermExcluding(
  poiNamesRaw: string | null | undefined,
  excludeKeys: Set<string>
): string | null {
  if (!poiNamesRaw?.trim()) return null
  const parts = poiNamesRaw.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
  for (const p of parts) {
    const mapped = mapKoreanPoiSegment(p)
    if (mapped) {
      const q = sanitizeAttractionPhrase(mapped)
      if (q) {
        if (excludeKeys.has(normalizeSemanticPoiKey(q))) continue
        return q
      }
    }
    const q = sanitizeAttractionPhrase(p)
    if (!q) continue
    if (!isLatinAttractionName(q)) continue
    if (excludeKeys.has(normalizeSemanticPoiKey(q))) continue
    return q
  }
  return null
}

/**
 * 상품명 등에서 라틴 명소·지명 구만 추출 (짧은 영문 슬러그 우선).
 * 목적지+테마보다 앞에 두어 "여행 분위기" 키워드보다 실제 장소 이미지에 가깝게 한다.
 */
export function extractLatinPhraseFromTitle(title: string | null): string {
  if (!title?.trim()) return ''
  if (isLikelyJsonOrWebApiDump(title)) return ''
  const chunks = title
    .split(/[|·/\\[\]()\n\r]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const tryPhrase = (chunk: string): string => {
    const m = chunk.match(
      /\b([A-Za-z][A-Za-z0-9]*(?:\s+[A-Za-z][A-Za-z0-9]*){1,3})\b/
    )
    if (!m?.[1]) return ''
    const q = sanitizeAttractionPhrase(m[1])
    return q && isLatinAttractionName(q) ? q : ''
  }
  for (const chunk of chunks) {
    const hit = tryPhrase(chunk)
    if (hit) return hit
  }
  const whole = tryPhrase(title)
  return whole
}

/**
 * Product.schedule JSON에서 imageKeyword(영문 장소) 우선, 없으면 짧은 title.
 */
export function extractAttractionFromScheduleJson(scheduleJson: string | null | undefined): string {
  if (!scheduleJson || typeof scheduleJson !== 'string') return ''
  if (isLikelyJsonOrWebApiDump(scheduleJson)) return ''
  try {
    const arr = JSON.parse(scheduleJson) as unknown
    if (!Array.isArray(arr)) return ''
    for (const item of arr) {
      const o = item as Record<string, unknown>
      const kw =
        typeof o.imageKeyword === 'string'
          ? o.imageKeyword.trim()
          : typeof (o as { image_keyword?: string }).image_keyword === 'string'
            ? String((o as { image_keyword?: string }).image_keyword).trim()
            : ''
      if (kw && !isLikelyJsonOrWebApiDump(kw)) {
        const segment = kw.split(' / ')[0]?.trim() ?? kw
        const place = normalizeToPlaceName(segment)
        if (place) return place
        const q = sanitizeAttractionPhrase(segment)
        if (q) return normalizeToPlaceName(q) || q
      }
    }
    for (const item of arr) {
      const o = item as Record<string, unknown>
      const title = typeof o.title === 'string' ? o.title.trim() : ''
      if (title && title.length <= 45 && !isLikelyJsonOrWebApiDump(title)) {
        const q = sanitizeAttractionPhrase(title)
        if (q && isLatinAttractionName(q)) return q
      }
    }
  } catch {
    return ''
  }
  return ''
}

/**
 * 상품/일정 기반 Pexels 검색 키워드 생성 (관광지 우선).
 * 우선순위: 1) attractionName 2) poiNamesRaw(한글 명소 매핑 → 영어, 또는 라틴 구) 3) schedule.imageKeyword·일정 제목
 * 4) 상품명에서 추출한 짧은 라틴 명소 구 5) 도시 + landmark / attraction / travel landmark
 * 6) 목적지 + 테마·지역 7) 상품명 단어 8) travel
 * displayCategory는 검색어에 넣지 않음.
 */
export type TravelSubjectEnMediaOptions = {
  destination: string | null
  primaryRegion: string | null
  themeTags: string | null
  title: string | null
  /** 관리자/추출에서 넘긴 명소 1순위 (영문 권장) */
  attractionName?: string | null
  /** ItineraryDay.poiNamesRaw 등 — 쉼표 구분 */
  poiNamesRaw?: string | null
  /** Product.schedule JSON 문자열 */
  scheduleJson?: string | null
}

/**
 * Pexels 검색어·Gemini 장면 묘사의 공통 **영문 주제** SSOT (짧은 키워드 조각).
 * `buildPexelsKeyword` / `buildGeminiImagePrompt`는 각각 검색·이미지 지시문으로만 감싼다.
 */
export function resolveTravelSubjectEnForMedia(options: TravelSubjectEnMediaOptions): string {
  const { destination, primaryRegion, themeTags, title, attractionName, poiNamesRaw, scheduleJson } = options
  const destIn = mediaSafe(destination) ?? null
  const titleIn = mediaSafe(title) ?? null
  const attrIn = mediaSafe(attractionName) ?? null
  const themeIn = mediaSafe(themeTags) ?? null
  const regionIn = mediaSafe(primaryRegion) ?? null

  const destEn = mapDestination(destIn)
  const themeEn = mapFirstThemeTag(themeIn)
  const regionEn = mapRegion(regionIn)

  const explicit = normalizeToPlaceName(attrIn ?? '')
  if (explicit) return explicit

  const fromPoi = firstPoiFromRaw(poiNamesRaw)
  if (fromPoi) {
    const n = normalizeToPlaceName(fromPoi)
    if (n) return n
  }

  const fromSchedule = extractAttractionFromScheduleJson(scheduleJson ?? null)
  if (fromSchedule) return fromSchedule

  const fromTitleLatin = extractLatinPhraseFromTitle(titleIn)
  if (fromTitleLatin) {
    const n = normalizeToPlaceName(fromTitleLatin)
    if (n) return n
  }

  if (destEn) {
    const cityOnly = normalizeToPlaceName(destEn)
    if (cityOnly) return cityOnly
  }

  const parts: string[] = []
  if (destEn) parts.push(destEn)
  if (themeEn) parts.push(themeEn)
  else if (regionEn && !destEn) parts.push(regionEn)
  else if (regionEn && destEn && parts.length < 2) parts.push(regionEn)

  let query = parts.slice(0, MAX_TERMS).join(' ')
  if (query.length > MAX_LENGTH) query = query.slice(0, MAX_LENGTH).trim()
  if (query) {
    const n = normalizeToPlaceName(query)
    return n || query
  }

  const titleWords = (titleIn ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
  query = titleWords.join(' ')
  if (query.length > MAX_LENGTH) query = query.slice(0, MAX_LENGTH).trim()
  const n = normalizeToPlaceName(query)
  return n || query || destEn || ''
}

export function buildPexelsKeyword(options: TravelSubjectEnMediaOptions): string {
  return resolveTravelSubjectEnForMedia(options)
}

/**
 * 영문 지명(도시·명소) → 한글 지명. DESTINATION_MAP·POI_KO_TO_EN 역매핑 (긴 한글 키 우선).
 * 일정 요약·routeText 에 영문 도시명(Lucerne·Cairo·Cebu)이 남지 않게 하는 SSOT.
 * REGRESSION-FREEZE[register-schedule-day-summary-ko-place]: EN→KO place name — manifest
 */
let EN_TO_KO_PLACE_CACHE: Map<string, string> | null = null

function enToKoPlaceMap(): Map<string, string> {
  if (EN_TO_KO_PLACE_CACHE) return EN_TO_KO_PLACE_CACHE
  const m = new Map<string, string>()
  const add = (ko: string, en: string) => {
    const key = normalizeSemanticPoiKey(en)
    if (!key || !/[가-힣]/u.test(ko)) return
    if (/[A-Za-z]/.test(ko)) return
    const prev = m.get(key)
    // 같은 영문에 여러 한글 키 — 긴(정식) 이름 우선 (카이 < 카이로)
    if (!prev || ko.replace(/\s+/g, '').length > prev.replace(/\s+/g, '').length) m.set(key, ko)
  }
  for (const [ko, en] of Object.entries(DESTINATION_MAP)) add(ko, en)
  for (const [ko, en] of Object.entries(POI_KO_TO_EN)) {
    if (!m.has(normalizeSemanticPoiKey(en))) add(ko, en)
  }
  EN_TO_KO_PLACE_CACHE = m
  return m
}

export function koreanPlaceNameFromEnglish(en: string | null | undefined): string | null {
  const key = normalizeSemanticPoiKey(String(en ?? ''))
  if (!key) return null
  return enToKoPlaceMap().get(key) ?? null
}

/** 영문 도시·국가명(DESTINATION_MAP 값) → 한글. 명소(POI)는 제외 — 키워드 도시 수식어 판정용 */
let EN_TO_KO_CITY_CACHE: Map<string, string> | null = null
export function koreanCityNameFromEnglish(en: string | null | undefined): string | null {
  const key = normalizeSemanticPoiKey(String(en ?? ''))
  if (!key) return null
  if (!EN_TO_KO_CITY_CACHE) {
    const m = new Map<string, string>()
    for (const [ko, v] of Object.entries(DESTINATION_MAP)) {
      const k = normalizeSemanticPoiKey(v)
      if (!k || !/[가-힣]/u.test(ko) || /[A-Za-z]/.test(ko)) continue
      const prev = m.get(k)
      if (!prev || ko.replace(/\s+/g, '').length > prev.replace(/\s+/g, '').length) m.set(k, ko)
    }
    EN_TO_KO_CITY_CACHE = m
  }
  return EN_TO_KO_CITY_CACHE.get(key) ?? null
}

/** 한글 텍스트에 등장하는 DESTINATION_MAP 지명의 영문 키 집합 */
export function destinationEnKeysInKoreanText(text: string | null | undefined): Set<string> {
  const t = String(text ?? '')
  const out = new Set<string>()
  if (!t) return out
  for (const ko of DESTINATION_MAP_KEYS_SORTED) {
    if (/[A-Za-z]/.test(ko) || ko.length < 2) continue
    if (t.includes(ko)) out.add(normalizeSemanticPoiKey(DESTINATION_MAP[ko]!))
  }
  return out
}
