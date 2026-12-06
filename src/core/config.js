// Graphics quality presets. pr = pixel ratio multiplier (capped by devicePixelRatio). carLod: metres within which
// cars are drawn with their textured model (farther ones use the procedural body).
export const QUALITY = {
  low: {
    id: 'low', label: '낮음', pr: 0.7, shadow: 0, shadowRange: 0, msaa: 0, bloom: false, fxaa: true,
    traffic: 18, peds: 20, parked: 10, carLod: 38, particles: 0.5, rain: 2500, env: 128, clouds: 0,
  },
  medium: {
    id: 'medium', label: '중간', pr: 0.9, shadow: 2048, shadowRange: 75, msaa: 0, bloom: true, fxaa: true, ao: true,
    traffic: 36, peds: 44, parked: 16, carLod: 60, particles: 0.8, rain: 4500, env: 128, clouds: 1024,
  },
  high: {
    id: 'high', label: '높음', pr: 1.0, shadow: 4096, shadowRange: 95, msaa: 4, bloom: true, fxaa: false, ao: true,
    traffic: 48, peds: 60, parked: 22, carLod: 85, particles: 1, rain: 6500, env: 256, clouds: 2048,
  },
  ultra: {
    id: 'ultra', label: '최상', pr: 1.6, shadow: 4096, shadowRange: 130, msaa: 4, bloom: true, fxaa: false, ao: true,
    traffic: 60, peds: 76, parked: 26, carLod: 120, particles: 1, rain: 8000, env: 256, clouds: 2048,
  },
};

export const GRAVITY = 20; // snappier than 9.8 for arcade feel (characters)
export const CAR_GRAVITY = 14;

export const CONTROLS = [
  [['W', 'A', 'S', 'D'], '이동 / 운전'],
  [['Shift'], '전력질주 · 차량 부스트(치트)'],
  [['Space'], '점프 (주먹 싸움 중엔 피하기) · 핸드브레이크 · 컷신 대사 넘기기'],
  [['F'], '차량 타기 / 내리기 (빼앗기)'],
  [['E'], '가게 메뉴 · 엘리베이터(스카이 타워 · 화물선) · 시체 주머니 뒤지기 · 정류장에 선 버스 타기 · 버스 안에서 하차 벨'],
  [['C'], '앉기 / 일어나기 (벤치 · 정류장 · 가게 의자 · 스툴 · 소파 · 부스 · 이발 의자 · 레이싱 게임 · 침대)'],
  [['우클릭'], '가게 직원에게 총 겨누면 강도 · 행인은 손들고 도망'],
  [['마우스'], '시점 · 좌클릭 공격 · 우클릭 조준 (주먹일 땐 막기)'],
  [['우클릭', 'Space'], '주먹 싸움: 우클릭 누르고 막기 · Space 피하기 (A·D로 방향) · 맞기 직전에 막거나 피하면 좌클릭 반격'],
  [['Q'], '주먹 싸움: 멱살 잡기 → 클릭 치기(무릎·어퍼컷·박치기, 무릎 뒤 바로 또 누르면 얼굴에 무릎) · Space 밀치기(바로 뒤에 벽·차가 있으면 처박기) · Q 넘어뜨리기 (W 다리 걸기 · A·D 돌려 던지기 · S 엎어뜨리기) · 잡히면 Space 연타로 뿌리치기'],
  [['Tab'], '누르고 있으면 무기 휠 (마우스로 고르고 떼면 선택)'],
  [['1', '–', '0'], '무기 선택 (휠도 가능) · 9 경기관총 · 0 미니건'],
  [['R'], '재장전 · 차 안에서 라디오 변경 · 스토리 임무 다시 시도'],
  [['H'], '경적'],
  [['V'], '카메라 전환 (차 안에서는 운전석 시점)'],
  [['T'], '폰 (차량 소환 · 치트 · 날씨 · 설정)'],
  [['M'], '전체 지도 · 목적지 지정'],
  [['P'], '포토 모드 (시간 정지 · 자유 카메라 · 필터 · Enter 로 사진 저장)'],
  [['Esc'], '일시정지'],
];
