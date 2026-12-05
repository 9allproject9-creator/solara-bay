// Ground-floor businesses and lobbies that fill almost every building. All names are original.
// sign: big word on the storefront sign; color: neon colour; greet: dialogue category of the staff;
// staff: subtitle label; menu: shop menu id (ui/shop.js); rob: register robbable; awning: fabric awning colours.
export const KINDS = {
  store: { name: ['24/7 편의점', '퀵스톱 마트', '코너 마켓', '썬앤고 편의점'], sign: '24/7 MART', color: '#ffd23f', greet: 'clerkGreet', staff: '점원', menu: 'store', rob: true },
  liquor: { name: ['골든 보틀', '라스트 콜 리커', '팜트리 와인앤스피릿'], sign: 'LIQUOR', color: '#ff5f5f', greet: 'liquorGreet', staff: '점원', menu: 'liquor', rob: true, awning: ['#7a1f2b', '#f2e6d0'] },
  pharmacy: { name: ['솔라라 약국', '케어플러스 약국', '그린크로스 드럭'], sign: 'PHARMACY', color: '#4dff88', greet: 'pharmacyGreet', staff: '약사', menu: 'pharmacy', rob: true },
  cafe: { name: ['선셋 커피', '코랄 로스터스', '모닝 브루', '빈 데어'], sign: 'COFFEE', color: '#ffb36b', greet: 'cafeGreet', staff: '바리스타', menu: 'cafe', rob: true, awning: ['#2f5d50', '#efe6d2'] },
  restaurant: { name: ['라 마리나', '오션 그릴', '블루 오이스터', '카사 솔'], sign: 'RESTAURANT', color: '#ffe08a', greet: 'dinerGreet', staff: '종업원', menu: 'restaurant', rob: true, awning: ['#5a1e1e', '#e8d7b0'] },
  diner: { name: ['선셋 다이너', '루트 9 다이너', '미드나잇 다이너'], sign: 'DINER', color: '#ff5fa2', greet: 'dinerGreet', staff: '종업원', menu: 'diner', rob: true },
  pizza: { name: ['토니스 피자', '슬라이스 오브 헤븐', '나폴리 박스'], sign: 'PIZZA', color: '#ff7a3d', greet: 'pizzaGreet', staff: '피자 가게 주인', menu: 'pizza', rob: true, awning: ['#c8261e', '#f5f5f0'] },
  bar: { name: ['더 앵커', '솔티 독 바', '네온 라운지', '라스트 오더'], sign: 'BAR', color: '#59d6ff', greet: 'barGreet', staff: '바텐더', menu: 'bar', rob: true },
  club: { name: ['클럽 펄스', '베이퍼웨이브', '마이애미 나이츠'], sign: 'CLUB', color: '#d26bff', greet: 'clubGreet', staff: '경비원', menu: 'bar', rob: false },
  clothes: { name: ['코스트 부티크', '스트리트 웨어', '팜비치 어패럴'], sign: 'FASHION', color: '#7be3ff', greet: 'clothesGreet', staff: '점원', menu: 'clothes', rob: true },
  electronics: { name: ['메가 일렉트로닉스', '픽셀 하우스', '볼트 디지털'], sign: 'ELECTRONICS', color: '#6bc2ff', greet: 'electronicsGreet', staff: '직원', menu: 'electronics', rob: true },
  barber: { name: ['클래식 컷', '페이드 스튜디오', '샤프 바버'], sign: 'BARBER', color: '#ff6b6b', greet: 'barberGreet', staff: '이발사', menu: 'barber', rob: true, awning: ['#1f3d7a', '#f2f2f2'] },
  laundry: { name: ['워시 앤 고', '버블 빨래방', '스핀 사이클'], sign: 'LAUNDRY', color: '#9ae7ff', greet: 'laundryGreet', staff: '관리인', menu: null, rob: false },
  gym: { name: ['아이언 짐', '비치 바디 피트니스', '펌프 하우스'], sign: 'GYM', color: '#ff4d4d', greet: 'gymGreet', staff: '트레이너', menu: 'gym', rob: false },
  bank: { name: ['솔라라 저축은행', '퍼스트 코스트 뱅크', '베이 트러스트'], sign: 'BANK', color: '#e8e8e8', greet: 'bankGreet', staff: '은행원', menu: 'bank', rob: true, bank: true },
  tattoo: { name: ['블랙 잉크', '세일러 타투', '네온 니들'], sign: 'TATTOO', color: '#ff3d7a', greet: 'tattooGreet', staff: '타투이스트', menu: null, rob: true },
  arcade: { name: ['픽셀 팰리스', '하이스코어', '레트로 존'], sign: 'ARCADE', color: '#ff57e6', greet: 'shopGreet', staff: '직원', menu: 'arcade', rob: false },
  surf: { name: ['웨이브 라이더', '솔트 앤 보드', '코랄 서프'], sign: 'SURF SHOP', color: '#3dffd6', greet: 'surfGreet', staff: '점원', menu: null, rob: true, awning: ['#0e7c86', '#f7e7a8'] },
  office: { name: ['비즈니스 센터', '솔라라 타워 로비', '코스탈 트레이드 센터'], sign: 'LOBBY', color: '#cfe3ff', greet: 'lobbyGreet', staff: '안내원', menu: null, rob: false, lobby: true },
  apartment: { name: ['오션뷰 레지던스', '팜 코트 아파트', '선셋 하이츠'], sign: 'RESIDENCE', color: '#ffe3b0', greet: 'lobbyGreet', staff: '경비원', menu: null, rob: false, lobby: true },
  hotel: { name: ['호텔 플라밍고', '더 코럴 호텔', '썬셋 그랜드'], sign: 'HOTEL', color: '#ff8ad8', greet: 'hotelGreet', staff: '프런트 직원', menu: 'hotel', rob: false, lobby: true },
  vacant: { name: ['임대 문의', '빈 점포'], sign: 'FOR LEASE', color: '#bbbbbb', greet: null, staff: null, menu: null, rob: false },
};

const W = {
  downtown: { cafe: 3, restaurant: 3, bank: 2, electronics: 2, clothes: 2, pharmacy: 1.2, bar: 1.5, store: 1.2, gym: 1, club: 0.8, barber: 0.6, vacant: 0.4 },
  midtown: { cafe: 2, store: 2, restaurant: 1.6, barber: 1.6, pharmacy: 1.4, laundry: 1, bar: 1.8, clothes: 1.2, liquor: 1, pizza: 1.8, gym: 1, tattoo: 0.8, arcade: 0.8, electronics: 0.8, vacant: 0.5 },
  outer: { store: 2.6, liquor: 1.8, laundry: 1.8, barber: 1.6, pizza: 1.8, diner: 1.6, tattoo: 1, pharmacy: 1, gym: 0.8, arcade: 0.8, bar: 1, vacant: 1 },
  coast: { bar: 2.6, diner: 1.6, surf: 2, cafe: 2, store: 1.2, pizza: 1.2, club: 1, clothes: 1, restaurant: 1.4, tattoo: 0.6, vacant: 0.4 },
  luna: { bar: 3, club: 2.2, arcade: 1.6, restaurant: 2, diner: 1.2, cafe: 1.2, tattoo: 1, pizza: 1, store: 1, liquor: 0.8, clothes: 0.8, surf: 0.6, vacant: 0.2 },
};

export function pickKind(district, rnd) {
  const t = W[district] || W.outer;
  let sum = 0;
  for (const k in t) sum += t[k];
  let r = rnd() * sum;
  for (const k in t) { r -= t[k]; if (r <= 0) return k; }
  return 'store';
}
export const LOBBY_FOR = (style, district) => ((district === 'coast' || district === 'luna' || district === 'cove') && style === 4 ? 'hotel' : style === 2 ? 'apartment' : 'office');
