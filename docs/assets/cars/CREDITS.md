# 자동차 3D 모델 크레딧

이 폴더의 자동차 모델 7종은 [Daniel Zhabotinsky](https://sketchfab.com/DanielZhabotinsky)의 "Low poly model" 시리즈이고,
[크리에이티브 커먼즈 저작자표시 4.0 국제 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/deed.ko) 라이선스를 따릅니다.

| 파일 | 원본 | 게임 속 차종 |
|---|---|---|
| ace11.bin | [Ace '11 - Low Poly model](https://sketchfab.com/3d-models/ace-11-low-poly-model-055ff8a21b8d4d279debca089e2fafcd) | 소형차 |
| kiri86.bin | [Kiri '86 - Low poly model](https://sketchfab.com/3d-models/kiri-86-low-poly-model-5c17c582ef9549798f694b660feea42a) | 세단 |
| fair80.bin | [Fairheaven LT '80 - Low poly model](https://sketchfab.com/3d-models/fairheaven-lt-80-low-poly-model-e2678da920cc4be68dbc193727919ffb) | 택시, 경찰차 |
| phoenix71.bin | [Phoenix 455 '71 - Low poly model](https://sketchfab.com/3d-models/phoenix-455-71-low-poly-model-955edc733c6d44fabc0ad7c246a15896) | 머슬카 |
| shvan92.bin | [Shvan '92 - Low poly model](https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f) | 밴 |
| urban10.bin | [Urban '10 - Low poly model](https://sketchfab.com/3d-models/urban-10-low-poly-model-2866efdfa943484391ef8313768e074d) | SUV |
| gallo99.bin | [JDM Sport '99 - Low Poly model](https://sketchfab.com/3d-models/jdm-sport-99-low-poly-model-6dd4ae19c454414d9eed2bc524515d78) | 스포츠카 |

## 바꾼 점

원본을 게임에 맞게 고쳤습니다 (`tools/carconvert.js`).

- 형식을 게임용 바이너리(.bin)로 바꿨습니다.
- 텍스처를 줄여 WebP로 바꿨습니다.
- 문·램프·범퍼 영역을 표시했습니다.
- 그림자(AO)를 정점에 구워 넣었습니다.
- 크기와 방향을 게임에 맞췄습니다.
- 브레이크 캘리퍼와 차체 금속·거칠기 텍스처는 뺐습니다.

`cars.json`에 차종별 치수와 크레딧이 들어 있습니다.
