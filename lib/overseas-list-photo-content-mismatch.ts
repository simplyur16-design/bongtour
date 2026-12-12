/**
 * 이름·메타로는 맞아 보이지만 사진 내용이 다른 곳인 저장 사진(눈으로 확인, 봉실장 12/12 21:43 · 오대리 재확인).
 * 저장 이름(검색어)만 맞고 사진 사이트가 엉뚱한 사진을 준 경우 — 목록 대표사진 후보와 검사에서 뺀다. 파일 이름(디코드) 그대로.
 */
export const PHOTO_CONTENT_MISMATCH: ReadonlySet<string> = new Set<string>([
  '페루_Barranco_district_Lima_murals_Pixabay__mx1nmp83.webp', // 리마: 밤 사막 텐트
  '여강_Tiger_Leaping_Pexels__mvvnt45t.webp', // 여강: 뛰어오르는 백호(호도협 아님)
  '구이린_계화공사_칠성공원_Pexels__mvvni0of.webp', // 구이린: 한국 사찰 일주문
  '일본_료칸_객실_-_원하는_유후인_pexels__mum6kdth.webp', // 유후인: 후쿠오카 타워
  // 봉실장 12/12 23:1x 344장 내용 확인(오대리 눈 확인): 그 도시·그 도시 명소를 분명히 보여 주지 않거나 다른 곳인 사진
  '노보리베츠_노보리베츠_1_Pexels__mx03uyxi.webp', // 노보리베츠 3박4일: 눈 확인 23:2x
  'Niigata_Pexels__30590866.webp', // 니가타 4박5일: 눈 확인 23:2x
  'Aomori_Pexels__17091319.webp', // 아오모리 4박5일: 눈 확인 23:2x
  'Aomori_Pexels__40817664.webp', // 아오모리 6박7일: 눈 확인 23:2x
  '도쿠시마2_Tokushima_Ramen_pexels__mpzcxh5t.webp', // 도쿠시마 2박3일: 눈 확인 23:2x
  '센다이_Sendai_Pexels__mwsb1ivh.webp', // 센다이 6박7일: 눈 확인 23:2x
  'Lake_Tazawa_Akita_Pexels__31365953.webp', // 아키타 4박5일: 눈 확인 23:2x
  'Akita_Japan_Pexels__29410514.webp', // 아키타 6박7일: 눈 확인 23:2x
  'Ishigaki_Pexels__35394212.webp', // 이시가키 2박3일: 눈 확인 23:2x
  '시즈오카_Hakone_Shrine_Pexels__mwi8x94l.webp', // 하코네 3박4일: 눈 확인 23:2x
  '센다이_Hakodate_PhotoPool__mwrhu2n8.webp', // 하코다테 3박4일: 눈 확인 23:2x
  '연태_Yantai_Mountain_park_lighthouse_Pixabay__mx0kvyyo.webp', // 연태 2박3일: 눈 확인 23:2x
  '정주_Zhengzhou_Zhengzhou_Pixabay__mx0rndo6.webp', // 정주 3박4일: 눈 확인 23:2x
  '정주_Zhengzhou_Zhengzhou_Pixabay__mx1wbd9k.webp', // 정주 4박5일: 눈 확인 23:2x
  '곤명_Green_Lake_Park_Kunming_CC0__mwveg1wa.webp', // 곤명 4박6일: 눈 확인 23:2x
  '천진_천진_pixabay__mx8souc1.webp', // 천진 2박3일: 눈 확인 23:2x
  'KE_연길직항_외_4도시_Yanji_Korean_Quarter_Winter_pexels__mroh6w55.webp', // 연길 3박4일: 눈 확인 23:2x
  '푸저우_Fuzhou_Pexels__mxd1yf41.webp', // 푸저우 3박4일: 눈 확인 23:2x
  '나트랑_나트랑_1_Pexels__mvzbz1ef.webp', // 나트랑 3박5일: 눈 확인 23:2x
  '푸꾸옥_KE_NO옵션_Sunset_Sanato_Phu_Quoc_Beach_pexels__mrkmwdoj.webp', // 푸꾸옥 4박5일: 눈 확인 23:2x
  '세부_Mactan_Island_CC0__mwz5mqud.webp', // 세부 4박5일: 눈 확인 23:2x
  'Clark_Pampanga_golf_Pexels__9366517.webp', // 클락 3박5일: 눈 확인 23:2x
  '나이아가라_Central_Park_New_York_Pexels__mwrjpdjf.webp', // 뉴욕 8박10일: 눈 확인 23:2x
  'Los_Angeles_Pexels__35291222.webp', // 로스앤젤레스 5박7일: 눈 확인 23:2x
  '호놀룰루_Star_of_Honolulu_3_Star_pexels__mpv22fni.webp', // 호놀룰루 9박11일: 눈 확인 23:2x
  '하와이오아후_빅아일랜드_Kualoa_Ranch_pexels__mp134zj4.webp', // 빅아일랜드: 눈 확인 23:2x
  '방콕_Chatuchak_Weekend_Market_pexels__ms409bin.webp', // 방콕 3박5일: 눈 확인 23:2x
  '치앙마이_Chiang_Mai_Old_City_wall_Pexels__mwrk7y7r.webp', // 치앙마이 4박5일: 눈 확인 23:2x
  '유럽_비엔나_pexels__muyv7k67.webp', // 비엔나 8박9일: 눈 확인 23:2x
  '유럽_Hallstatt_Pexels__mwgsymml.webp', // 잘츠부르크 6박8일: 눈 확인 23:2x
  '오스트리아_Hallstatt_Lake_Village_Austria_Pexels__mwsa8nin.webp', // 잘츠부르크 7박9일: 눈 확인 23:2x
  '이탈리아_이탈리아_남부_9일_알베로벨로_마테라_아말피_카프리_이탈리아_pixabay__mxco4m5o.webp', // 마테라 7박9일: 눈 확인 23:2x
  '마나도_Bunaken_Manado_Pexels__16572718.webp', // 마나도 3박5일: 눈 확인 23:2x
  '마나도_Manado_Bunaken_National_Marine_Park_Pexels__mwquc35o.webp', // 마나도 4박5일: 눈 확인 23:2x
  '남부_발리4_Bali_pexels__mpzbzzzp.webp', // 발리 4박6일: 눈 확인 23:2x
  '미지정_Paris_scenic_train_Pexels__mws5054t.webp', // 파리 6박8일: 눈 확인 23:2x
  '프랑스_Promenade_des_Anglais_Nice_Beach_Pixabay__mx0usn33.webp', // 코트다쥐르 6박8일: 눈 확인 23:2x
  '카이로_카이로_3_slot2_Pexels__mvyk5nib.webp', // 카이로 7박10일: 눈 확인 23:2x
  '카이로_카이로_7_slot2_Pexels__mvyk62l3.webp', // 카이로 8박10일: 눈 확인 23:2x
  '룩소르_룩소르_1_Pexels__mvvn7tuj.webp', // 룩소르 7박9일: 눈 확인 23:2x
  '헝가리_Fisherman_Bastion_Budapest_Pixabay__mx2xce1s.webp', // 부다페스트 7박9일: 눈 확인 23:2x
  '터키_아테네_pexels__mu86lh3r.webp', // 아테네 9박11일: 눈 확인 23:2x
  '인도델리_바라나시_아그라_Delhi_pexels__mp8r8muv.webp', // 델리 4박6일: 눈 확인 23:2x
  'Oslo_Pexels__14458923.webp', // 오슬로 14박16일: 눈 확인 23:2x
  '중남미_Buenos_Aires_Obelisco_Avenue_Pexels__mwz95cjd.webp', // 부에노스아이레스 14박18일: 눈 확인 23:2x
  '아이슬란드_레이캬비크_pexels__mv26rr4n.webp', // 레이캬비크 5박8일: 눈 확인 23:2x
  '아이슬란드_레이캬비크_pexels__mu3ib0oe.webp', // 레이캬비크 7박8일: 눈 확인 23:2x
  'Almaty_Pexels__28993655.webp', // 알마티 3박5일: 눈 확인 23:2x
  '괌_Guam_Two_Lovers_Point_CC0__mwgdwqm6.webp', // 괌 3박5일: 눈 확인 23:2x
  '미지정_Skagway_Alaska_pexels__mrkdbnmk.webp', // 라파스: 눈 확인 23:2x
  'La_Paz_Bolivia_Pexels__36303147.webp', // 라파스: 눈 확인 23:2x
  '포르투갈_리스본_pexels__mvypudhf.webp', // 리스본 7박9일: 눈 확인 23:2x
  'Fiji_Pexels__34721541.webp', // 난디: 눈 확인 23:2x
  'Fiji_Pexels__4911906.webp', // 난디: 눈 확인 23:2x
  'Aomori_Pexels__40817696.webp', // 아오모리 4박5일: 눈 확인
  '도쿠시마2_Tokushima_Station_Clement_Plaza_pexels__mpzcxo3g.webp', // 도쿠시마 2박3일: 눈 확인
  'cruise_ship_at_sea_CC0__Kabira_bay_boat_trip_6_jpg.webp', // 이시가키 2박3일: 눈 확인
  'Seashells_Phu_Quoc_pexels__87f0ecda8f217e31.webp', // 푸꾸옥 4박5일: 눈 확인
  'Clark_Pampanga_golf_Pexels__40300794.webp', // 클락 3박5일: 눈 확인
  '라스베가스_Los_Angeles_Pexels__mwuu3jhr.webp', // 로스앤젤레스 5박7일: 눈 확인
  '오스트리아_Hallstatt_Lake_Village_Austria_Pexels__mwv26gh9.webp', // 잘츠부르크 6박8일: 눈 확인
  '남부_발리4_Jimbaran_pexels__mpzc0ktr.webp', // 발리 4박6일: 눈 확인
  '괌_Guam_Guam_Tumon_Beach_CC0__mwzsmyzt.webp', // 괌 3박5일: 눈 확인
  '미지정_Ketchikan_Alaska_pexels__mrkddg88.webp', // 라파스: 눈 확인
  'Fiji_Pexels__33732034.webp', // 난디: 눈 확인
  '도쿠시마_Tokushima_CC0__mxd0esu6.webp', // 도쿠시마 2박3일: 눈 확인
  'cruise_ship_at_sea_CC0__Kabira_bay_boat_trip_7_jpg.webp', // 이시가키 2박3일: 눈 확인
  'Phu_Quoc_Pepper_Farm_pexels__c6780f67e46cbf0c.webp', // 푸꾸옥 4박5일: 눈 확인
  'Clark_Pampanga_golf_Pexels__9207382.webp', // 클락 3박5일: 눈 확인
  '미서부_로스앤젤레스_라스베이거스_Las_Vegas_Strip_pexels__mp13edld.webp', // 로스앤젤레스 5박7일: 눈 확인
  'Fiji_Pexels__33732029.webp', // 난디: 눈 확인
  '여행일정_1일_푸꾸옥_pexels__mui3odpv.webp', // 푸꾸옥 4박5일: 눈 확인
  '미서부_로스앤젤레스_라스베이거스_Zion_National_Park_pexels__mp13eh2n.webp', // 로스앤젤레스 5박7일: 눈 확인
  'Fiji_Pexels__25068627.webp', // 난디: 눈 확인
  '일본_Miyakojima_Pixabay__mxenuo05.webp', // 미야코지마 3박4일: 눈 확인
  '히로시마_Itsukushima_Shrine_Pexels__mw6ravbf.webp', // 히로시마 2박4일: 눈 확인
  '센다이_Sendai_Pexels__mwqv5wf2.webp', // 센다이 6박7일: 눈 확인
  '미지정_Saga_Pexels__mwzk5m0f.webp', // 사가 2박3일: 눈 확인
  '연태_연태_3_Pexels__mvvphhaa.webp', // 연태 2박3일: 눈 확인
  '정주_Zhengzhou_Shaolin_Temple_CC0__mwgeevtu.webp', // 정주 3박4일: 눈 확인
  '정주_Zhengzhou_Shaolin_Temple_CC0__mwgef0if.webp', // 정주 4박5일: 눈 확인
  '세부_모알보알_Cebu_pexels__mpw67m2z.webp', // 세부 3박5일: 눈 확인
  '호놀룰루_Diamond_Head_CC0__mwzza5tn.webp', // 호놀룰루 9박11일: 눈 확인
  '괌_Kona_Pixabay__mxc98794.webp', // 빅아일랜드: 눈 확인
  '마나도_마나도_5_Pexels__mvvnmhfj.webp', // 마나도 3박5일: 눈 확인
  '가오슝_가오슝_3_slot2_Pexels__mvvnwff5.webp', // 가오슝 3박4일: 눈 확인
  '멕시코_Lima_Pexels__mwrs7gx4.webp', // 리마 9박12일: 눈 확인
  '페루_Larcomar_Miraflores_Lima_ocean_view_CC0__mx016zit.webp', // 리마 14박17일: 눈 확인
  '바라나시_Varanasi_Khajuraho_Temples_CC0__mx0xu6r8.webp', // 바라나시 7박9일: 눈 확인
  '괌_Plaza_de_Espana_Guam_Spanish_steps_Pexels__mwrj0xo0.webp', // 괌 3박5일: 눈 확인
  '멕시코_Cancun_Beach_Pexels__mw6dzg9y.webp', // 칸쿤 16박20일: 눈 확인
  '호놀룰루_La_Perouse_Bay_Pexels__mvyjwqgv.webp', // 라파스: 눈 확인
  '스페인_포르투갈_Santiago_de_Compostela_pexels__mpv20xzc.webp', // 산티아고 8박12일: 눈 확인
  '미야코지마_Miyakojima_CC0__mwz5r0b0.webp', // 미야코지마 6박7일: 눈 확인
  '괌_Kona_Pixabay__mxc98bu7.webp', // 빅아일랜드: 눈 확인
  '바라나시_Varanasi_Khajuraho_Temples_CC0__mx0xuabz.webp', // 바라나시 7박9일: 눈 확인
  '스페인_La_Rambla_Pexels__mwt3yu97.webp', // 라파스: 눈 확인
  'Miyakojima_Pexels__1717863.webp', // 미야코지마 6박7일: 눈 확인
  '타이중_타이중_2_slot2_Pexels__mvzcmmcw.webp', // 타이중 3박4일: 눈 확인
])
