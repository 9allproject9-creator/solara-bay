# 솔라라 베이 (Solara Bay)

브라우저에서 바로 하는 오리지널 오픈월드 액션 샌드박스 게임이에요.
해안 도시 솔라라 베이를 걷고, 차를 몰고, 7장짜리 스토리를 따라가거나 자유 모드에서 마음대로 돌아다닐 수 있어요.

**▶ 바로 플레이: https://9allproject9-creator.github.io/solara-bay/**

> 데스크톱 브라우저(Chrome·Edge 권장)와 키보드·마우스가 필요해요.
> 로딩이 끝나면 화면을 한 번 클릭해서 시작하세요.

## 특징

- **실사 인물**: 시민·경찰·특공대·군인 18명의 사실적인 3D 인물. 걷기·달리기·서 있기·대화·휴대폰은 실제 사람을 녹화한
  모션캡처 동작이고, 발이 땅에서 미끄러지지 않도록 디딘 발을 고정해요(IK). 조준·주먹·운전·차 탈취 같은 동작도 같은 몸으로 움직여요.
- **스토리 모드**: 3년 만에 도시로 돌아온 레이의 이야기, 7개 챕터 (추격, 네온 레이스, 280m 전망대, 화물선…)
- **자유 모드**: 차량 탈취, 가게 강도, 6단계 수배 (경찰 → 헬기 → 군대), 레이스·배달·스턴트 점프
- **전화로 받는 일거리**: 연락처가 전화로 일을 줘요(T로 받기). 차량 수배, 빚쟁이 손봐 주기, 급한 배달, 레이스 초대. 폰의 일자리 앱에서 먼저 걸 수도 있어요.
- **임무 완료 연출**: 잠깐의 슬로모션, 배너, 올라가는 보상금, 걸린 시간·처치 수 같은 기록
- **라디오**: 방송국마다 DJ가 있고 곡 사이에 징글·멘트·가짜 광고가 나와요. 시간대·날씨·경찰 추격에 맞춰 말해요.
- **맨손 격투**: 잽·스트레이트·훅 연타, 맞으면 고개가 젖혀지고 손으로 막고 뒤로 밀려요. 쓰러지면 손을 짚고 일어나요.
- **살아 있는 도시**: 신호를 지키는 교통, 무리 지어 다니고 맞으면 반격하거나 도망가는 시민, 들어갈 수 있는 가게와 건물
- **지역마다 다른 풍경**: 다운타운 마천루, 올드타운, 아트 디스트릭트, 컨테이너 항만과 화물선, 마리나, 등대, 스카이 타워
- **차량**: 가까이 있는 차는 텍스처를 입힌 3D 모델 7종(문이 열리고 문 테두리에 두께가 있고, 실내·운전대·브레이크
  캘리퍼가 있고, 밤에는 계기판에 불이 들어와요), 멀리 있는 차는 가벼운 코드 모델로 부드럽게 바꿔 그려요.
  운전석 시점에서는 두 손이 운전대를 잡고 같이 돌려요. 부딪히면 찌그러지고 유리가 깨지고 그 차의 범퍼가 떨어져 굴러요
- **무기**: 권총부터 산탄총, 저격총, 로켓, 경기관총, 미니건까지. 소총은 어깨에 견착하고 양손으로 잡으며, 쏘면 반동·슬라이드·탄피가, 장전하면 탄창 교체 동작이 나와요.
- **낮과 밤, 날씨**: 네온과 빛 번짐, 비 오는 거리. 하늘 전체를 광선 추적으로 그린 입체 뭉게구름(둥근 머리, 땅에 진 구름 그림자와 같은 자리),
  해 반대쪽이 차가워지는 대기 원근, 밝은 곳·어두운 곳에 천천히 맞춰 가는 눈 적응, 해를 보면 생기는 렌즈 빛,
  밤엔 도시 불빛이 구름 밑면과 바다에 비쳐요. 바다엔 실제로 오르내리는 너울이 밀려와요
- **제트스키**: 서쪽 해변 물가와 마리나 부두 끝에 있어요(폰으로 가까운 물가에 부를 수도 있어요). 물 위를 미끄러지며 꺾이고,
  회전할 때 기울고, 뒤로 물보라가 솟고 흰 항적이 남아요. Space로 점프, 빠르게 너울을 넘으면 저절로 떠요.
  앞바다엔 다른 사람도 타고 다니고, 수배 중에 바다로 도망치면 경찰 제트스키가 쫓아와요
- 실사 인물, 자동차 모델, 로딩 화면 그림을 빼면 도시 그래픽과 소리(총소리, 목소리, 음악)를 전부 코드로 만들어요.
  CDN에서는 Three.js와 웹 폰트만 불러와요.

## 조작법

| 키 | 동작 |
|---|---|
| W A S D | 이동 / 운전 |
| Shift | 전력질주 · 차량 부스트(치트) |
| Space | 점프 · 핸드브레이크 · 컷신 대사 넘기기 |
| F | 차량 · 제트스키 타기 / 내리기 (빼앗기) |
| E | 가게 메뉴 · 엘리베이터 · 시체 주머니 뒤지기 |
| 마우스 | 시점 · 좌클릭 공격 · 우클릭 조준 |
| 우클릭 | 가게 직원에게 총을 겨누면 강도 |
| 1 – 0 / 휠 | 무기 선택 (9 경기관총 · 0 미니건) |
| R | 재장전 · 차 안에서 라디오 변경 · 스토리 임무 다시 시도 |
| H | 경적 |
| V | 카메라 전환 (차 안에서는 운전석 시점) |
| T | 폰 (차량 소환 · 치트 · 날씨 · 설정) |
| M | 전체 지도 · 목적지 지정 |
| Esc | 일시정지 |

## 내 컴퓨터에서 실행하기

[Node.js](https://nodejs.org/) 18 이상이 필요해요.

```bash
npm install
npm run build
npm run dev
```

그다음 브라우저에서 http://localhost:5173 을 여세요.

## 수정하고 다시 올리기

1. `src/` 안의 코드를 고쳐요.
2. `npm run build`를 실행해요. `dist/`와 GitHub Pages용 `docs/index.html`이 함께 다시 만들어져요.
3. 커밋하고 푸시하면 1~2분 뒤 플레이 링크에 반영돼요.

## 폴더 구성

```
src/
  main.js        게임 시작, 메인 루프, 타이틀·모드 선택
  core/          설정, 조작키 목록, 공용 상태·수학 함수
  engine/        렌더러(HDR·블룸), 카메라, 입력, 하늘·날씨
  fx/            총구 화염, 피, 연기, 파편 같은 효과
  world/         도시 배치, 도로, 건물, 항만·마리나·스카이 타워, 실내
  actors/        플레이어와 사람 (realbody.js: 실사 인물·모션캡처·발 고정 IK, humanoid.js: 동작 계산)
  ai/            시민, 교통, 경찰·군대
  vehicles/      차량 물리·파손, 헬기
  combat/        무기
  game/          스토리 모드, 미션, 대사
  audio/         효과음 합성, 목소리, 라디오, 인트로 음악
  ui/            HUD, 지도, 폰, 상점, 로딩 화면
docs/            GitHub Pages로 서비스되는 게임 (index.html은 빌드 결과)
  assets/people/ 실사 인물 모델(.glb)·텍스처(.webp)·모션캡처 동작(clips.bin)
  assets/props/  거리 소품 3D 모델(.glb): 벤치, 소화전, 자판기, 공중전화, 신문 판매함, 핫도그 노점
  assets/cars/   자동차 3D 모델 7종(.bin: 게임용으로 압축한 형식)·텍스처(.webp)·목록과 크레딧(cars.json)
art/rodin-refs/  거리 소품을 만들 때 넣은 참고 그림 6장
tools/           개발 도구: Rocketbox 원본 변환기(convert.html), 동작 점검용 포즈 랩(lab.js), 소품 텍스처 줄이기(glbopt.html),
                 자동차 모델 변환기(cars.html + carconvert.js)
index.template.html  화면 레이아웃과 스타일
build.mjs        esbuild로 한 개의 HTML 파일로 묶기
server.mjs       로컬 개발 서버
```

기술: [Three.js](https://threejs.org/) r170, [esbuild](https://esbuild.github.io/)

## 사용한 외부 자료

- 실사 인물 모델·텍스처·모션캡처 동작: [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox)
  (MIT 라이선스, Copyright (c) 2020 Microsoft). 게임용으로 변환(정점 정리, 텍스처 축소, 동작 압축)해서 넣었어요.
  라이선스 전문은 [docs/assets/people/LICENSE.txt](docs/assets/people/LICENSE.txt)에 있어요.
- 로딩 화면 그림 4장 ([docs/assets/loader](docs/assets/loader)): 이미지 생성 AI(GPT 이미지)로 이 게임을 위해 만든 그림이에요. 불러오지 못하면 코드로 그린 그림이 대신 나와요.
- 거리 소품 3D 모델 6종 ([docs/assets/props](docs/assets/props)): GPT 이미지로 그린 참고 그림([art/rodin-refs](art/rodin-refs))을
  [Hyper3D Rodin](https://hyper3d.ai)(Gen-2.5, 면 약 6천 개, 노멀 맵 포함)으로 3D로 만든 뒤, 텍스처를 웹용 WebP로 줄여서 넣었어요.
  모델을 불러오지 못하면 벤치·소화전은 코드로 만든 모양이 대신 나오고, 나머지 소품은 나오지 않아요.
- 자동차 3D 모델 7종 ([docs/assets/cars](docs/assets/cars)): [Daniel Zhabotinsky](https://sketchfab.com/DanielZhabotinsky)의
  "Low poly model" 시리즈, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ko) 라이선스.
  게임에 맞게 바꿨어요: 형식을 게임용 바이너리로 변환, 텍스처 크기 축소(WebP), 문·램프·범퍼 영역 표시, 그림자(AO) 굽기, 크기·방향 맞추기,
  머슬카 앞 범퍼를 떼어지는 조각으로 분리, 밴 실내 텍스처에서 대시보드에 잘못 입혀지던 부분을 옆 무늬의 평균색으로 칠하기,
  머슬카 계기판을 코드로 다시 그리기.
  - [Ace '11 - Low Poly model](https://sketchfab.com/3d-models/ace-11-low-poly-model-055ff8a21b8d4d279debca089e2fafcd): 소형차
  - [Kiri '86 - Low poly model](https://sketchfab.com/3d-models/kiri-86-low-poly-model-5c17c582ef9549798f694b660feea42a): 세단
  - [Fairheaven LT '80 - Low poly model](https://sketchfab.com/3d-models/fairheaven-lt-80-low-poly-model-e2678da920cc4be68dbc193727919ffb): 택시, 경찰차
  - [Phoenix 455 '71 - Low poly model](https://sketchfab.com/3d-models/phoenix-455-71-low-poly-model-955edc733c6d44fabc0ad7c246a15896): 머슬카
  - [Shvan '92 - Low poly model](https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f): 밴
  - [Urban '10 - Low poly model](https://sketchfab.com/3d-models/urban-10-low-poly-model-2866efdfa943484391ef8313768e074d): SUV
  - [JDM Sport '99 - Low Poly model](https://sketchfab.com/3d-models/jdm-sport-99-low-poly-model-6dd4ae19c454414d9eed2bc524515d78): 스포츠카

  게임 안에서는 폰 → 설정 맨 아래 "사용한 외부 자료"에서 볼 수 있어요. 모델을 불러오지 못하면 그 차종은 코드로 만든 모양이 대신 나와요.
- 라디오 DJ·광고에 나오는 이름과 상표는 모두 지어낸 거예요.
