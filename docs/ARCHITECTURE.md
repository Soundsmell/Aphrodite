# Aphrodite 브라우저 아키텍처 및 디자인 명세서

> [!NOTE]
> 본 문서는 코드 구현에 앞서 **Aphrodite** 브라우저의 설계 철학, Windows 11 네이티브 합성 구조, 테마 엔진, 세로탭 UX, 유튜브 광고 차단, 키보드 웹드라이버(`WebHID`), 크롬 웹스토어 연동, 라프텔(Widevine DRM) 호환 및 로컬 보안 아키텍처를 확정하기 위한 기준 명세서입니다.

---

## 1. 프로젝트 비전 및 핵심 철학 (Vision & Anti-Goals)

**Aphrodite**는 **"Zero-AI, Pure Aesthetics, Lightweight Chromium"** 을 모토로 하는 **Windows 11 전용 크로미움 기반 세로탭 브라우저**입니다. 불필요한 인공지능 기능과 무거운 부가 기능을 완전히 덜어내고, 바탕화면이 비치는 반투명 유리 질감과 극도로 정제된 레이아웃, 그리고 핵심 웹 호환성에 모든 리소스를 집중합니다.

### 핵심 목표 (Core Goals)
1. **압도적인 미관과 테마 자유도**: 코드(`userChrome.css`)를 직접 수정하지 않아도 실시간 비주얼 스튜디오를 통해 Windows 11 DWM 반투명 재질, 표면 질감, 카멜레온 라이팅, 멀티 레이어 배경 및 사이트별 웹페이지 투과를 직관적으로 제어합니다.
2. **실질적인 경량화**: 가상 DOM 오버헤드가 없는 UI 프레임워크(Svelte 5)와 비활성 탭 메모리 자동 회수(Tab Sleep), 비활성 상태 GPU 연산 0% 정책을 통해 쾌적한 리소스 점유율을 유지합니다.
3. **크로미움 핵심 생태계 호환**: 커스텀 키보드 웹드라이버(`WebHID` / `WebUSB` / `WebSerial`), 크롬 웹스토어 확장 프로그램, 유튜브를 포함한 강력한 내장 광고 차단, 그리고 **라프텔(Laftel)·넷플릭스·스포티파이 등 Widevine DRM 스트리밍**을 기본 지원합니다.

### 엄격한 비목표 (Strict Non-Goals)
Aphrodite는 가벼움과 순수한 미관을 지키기 위해 아래 요소를 의도적으로 배제합니다.

- **Zero-AI**: AI 챗봇 사이드바, 페이지 요약, 작문 보조, 쇼핑 도우미, 온디바이스 LLM 등 모든 AI 관련 코드와 UI를 **100% 배제**합니다.
- **불필요한 탭 관리 복잡도 제거**: **워크스페이스(Spaces) 기능 완전 배제**, 화면 분할(Split View) 및 탭 폴더 그룹을 배제하여 직관적이고 가벼운 단일 세로탭 흐름에 집중합니다.
- **무계정 및 무텔레메트리**: 클라우드 계정 로그인 강제, 원격 동기화 서버, 뉴스 피드, 크립토 지갑, 스폰서 추천 타일을 일절 포함하지 않습니다.

---

## 2. 시스템 및 멀티뷰 합성 아키텍처 (Engine & View Compositing)

### 2.1 타겟 플랫폼 및 기술 스택
| 계층 | 선정 기술 | 선정 이유 |
| :--- | :--- | :--- |
| **운영체제** | **Windows 11 전용 (x64)** | DWM `Acrylic`, `Mica`, `Tabbed` 백드롭 API 및 DPAPI 네이티브 보안 극대화 |
| **코어 런타임** | **castLabs Electron (ECS, `+wvcus` 빌드 — `BrowserWindow` + `WebContentsView`)** | `WebHID`/`WebUSB` 100% 호환, 네이티브 `setBorderRadius()` 지원, 크롬 웹스토어 브릿지 연동 및 Widevine CDM + VMP 서명 지원(라프텔 등 DRM 재생) |
| **DRM / 패키징 서명** | **`castlabs-evs` (무료 VMP 서명 CLI) + `electron-builder`** | Windows 실행 파일에 정식 Widevine VMP(`.sig`) 서명을 주입하여 라프텔 등 상용 DRM 라이선스 검증 통과 |
| **빌드 파이프라인** | **electron-vite + TypeScript** | Main / Preload / Renderer 간 빠른 HMR 및 엄격한 타입 안정성 |
| **UI 프레임워크** | **Svelte 5 (Runes)** | 가상 DOM 없는 컴파일 타임 반응성으로 프레임 UI 메모리 및 CPU 부하 최소화 |
| **로컬 데이터/보안** | **Electron `safeStorage` (Windows DPAPI) + 로컬 JSON/SQLite** | 외부 서버 없는 순수 로컬 암호화 저장소 구축 |

### 2.2 창 및 뷰 Z-Order 레이어 구조 (Airspace 클리핑 원천 해결)
Electron에서 일반 HTML 요소가 네이티브 웹뷰(`WebContentsView`) 위에 자연스럽게 겹쳐 뜨도록 하려면 Z-Order 레이어를 명확히 분리해야 합니다. Aphrodite는 구형 `<webview>`나 지원 중단된 `BrowserView`를 사용하지 않고, **4계층 `WebContentsView` 합성 트리**로 구성합니다.

```mermaid
flowchart TD
    L0["Layer 0: Native Frameless Window (Windows 11 DWM Acrylic / Mica)"]
    L1["Layer 1: Shell Chrome UI (테마 배경 + 상단 슬림 바 + 좌측 세로탭)"]
    L2["Layer 2: Active Web Tab (WebContentsView + setBorderRadius 하드웨어 클리핑)"]
    L3["Layer 3: Floating Glass Overlay (최상위 투명 WebContentsView)"]

    L0 --> L1
    L0 --> L2
    L0 --> L3

    L3 -. "주소창 추천 / 호버 사이드바 / 테마 스튜디오 / WebHID 모달" .-> L2
```

1. **Layer 0 — Native Window (`BrowserWindow`)**
   - `frame: false`, `transparent: true`, Windows 11 `backgroundMaterial` 속성을 적용하여 창 전체가 바탕화면을 투과할 수 있도록 구성합니다.
   - **최대화 시 DWM 깨짐 방지 핸들러**: Frameless 투명 창에서 Windows 기본 최대화(`maximize`) 호출 시 DWM 아크릴 효과가 검은색으로 변하거나 모서리가 깨지는 현상을 방지하기 위해, 작업 표시줄 영역을 존중한 커스텀 최대화/복원 바운드 및 둥근 모서리 클리핑 보정을 구현합니다.
2. **Layer 1 — Shell Chrome UI (하단 배경 및 기본 프레임 레이어)**
   - 멀티 레이어 커스텀 배경(그라데이션, 이미지, 루프 비디오, 오로라 셰이더)을 렌더링합니다.
   - 상단 슬림 바(창 제어 버튼, 캡슐형 도메인 주소창, 확장 트레이)와 좌측 3단 세로탭 사이드바의 기본 도킹 영역을 담당합니다.
3. **Layer 2 — Active Web Tab (`WebContentsView`)**
   - 사용자가 설정한 프레임 여백(Padding) 안쪽 좌표에 배치되며, 네이티브 **`view.setBorderRadius(px)`** API를 통해 웹페이지 모서리를 하드웨어 레벨에서 둥글게 클리핑합니다.
   - **기본 불투명 플로팅 카드 모드**: 일반 웹 탐색 시 높은 가독성과 대비를 유지하기 위해 웹뷰 자체는 깔끔한 둥근 카드 형태로 뜹니다.
   - **사이트별 '웹페이지 배경 투과' 모드**: 상단 바의 투과 토글 클릭 시 해당 도메인에 대해 `view.setBackgroundColor('#00000000')`을 적용하고, 도메인별 투명화 스타일시트(`html, body` 단색 배경 제거 및 텍스트 대비 보호 필터)를 주입하여 웹페이지 너머로 바탕화면 블러가 은은하게 비치도록 전환합니다. 가독성이 떨어지는 페이지에서는 원클릭으로 즉시 불투명 상태로 복구할 수 있으며, 도메인별 설정이 자동 저장됩니다.
4. **Layer 3 — Floating Glass Overlay (최상위 투명 `WebContentsView`)**
   - 중앙 주소창 클릭 시 펼쳐지는 자동완성/검색 오버레이, 자동 숨김(Compact) 모드에서 마우스를 좌측 끝에 대면 슬라이드되는 호버 사이드바, 실시간 비주얼 테마 스튜디오 패널, 다운로드 팝오버, `WebHID` 기기 선택 모달, 크롬 확장 프로그램 팝업이 활성 웹뷰(`Layer 2`)에 가려지지 않도록 **최상위 Z-Order의 투명 `WebContentsView`** 로 분리 배치합니다.
   - 평상시 오버레이가 닫혀 있을 때는 `setIgnoreMouseEvents(true)` 상태(또는 바운드 축소)로 유지하여 웹페이지 클릭을 방해하지 않습니다.

---

## 3. 미관 및 테마 커스터마이징 시스템 (Aesthetic & Theme Engine)

Aphrodite의 테마 엔진은 업데이트 시 깨지기 쉬운 수동 CSS 해킹 없이, UI 내부 스튜디오에서 즉시 조작하고 결과를 실시간 미리보기로 확인하는 것을 목표로 합니다.

### 3.1 실시간 비주얼 테마 스튜디오
사용자는 슬라이더와 컬러 피커만으로 아래 속성을 실시간 조절할 수 있습니다.

- **Windows 11 DWM 백드롭 재질 전환**:
  - `Acrylic`: 바탕화면과 뒤 창이 진하게 비치는 반투명 간유리 질감
  - `Mica`: 바탕화면의 색조와 은은하게 동기화되는 차분한 시스템 재질
  - `Tabbed`: 탭 집중도에 맞춘 깊은 톤의 DWM 재질
  - `Pure Transparent`: 블러를 최소화하거나 커스텀 배경에 맡기는 순수 투명 모드
  - `Solid`: 집중 작업이나 절전이 필요할 때 선택하는 깔끔한 단색 모드
- **표면 질감 및 유리 디테일 제어**:
  - **배경 틴트 불투명도**: `0% ~ 100%` 세밀한 투명도 및 틴트 색상 조절
  - **노이즈/필름 그레인 강도**: 유리 표면의 고급스러운 질감을 살리는 미세 노이즈 오버레이(`0% ~ 100%`)
  - **유리 광택 외곽선(Specular Rim Border)**: 프레임과 웹뷰 테두리에 빛이 맺히는 듯한 미세 1px 하이라이트 테두리의 두께 및 밝기 조절
- **레이아웃 지오메트리**:
  - **웹뷰 바깥 액자 여백(Padding)**: `0px ~ 20px` (0px 설정 시 베젤리스 몰입 모드)
  - **웹뷰 모서리 곡률(Border Radius)**: `0px ~ 24px` (`WebContentsView.setBorderRadius()`와 실시간 동기화)
  - **사이드바 펼침 폭**: 사용자 취향에 따른 드래그 또는 슬라이더 폭 조절

### 3.2 다이나믹 카멜레온 라이팅 (Dynamic Chameleon Lighting)
- **색상 추출 파이프라인**: 현재 활성 탭의 `<meta name="theme-color">` 메타데이터를 우선 확인하고, 없을 경우 파비콘(Favicon)의 주요 색상 팔레트를 경량 샘플링으로 추출합니다.
- **시각적 안정성 보정**: 원색이 그대로 노출되어 눈이 피로해지거나 텍스트 대비가 무너지는 것을 막기 위해 명도(Lightness)와 채도(Saturation)를 안전한 범위로 클램핑(Clamping)한 뒤, CSS 변수 트랜지션을 통해 반투명 프레임의 빛깔이 부드럽게 물들도록 설계합니다. (스튜디오에서 즉시 ON/OFF 가능)

### 3.3 멀티 레이어 커스텀 배경 & Zero-Waste GPU 보호 정책
- **지원 배경 레이어**:
  1. 다중 포인트 메시 그라데이션 (색상·각도·블렌딩 커스텀)
  2. 로컬 고해상도 정적 이미지
  3. 저전력 루프 비디오 (MP4 / WebM)
  4. 은은한 WebGL 오로라 셰이더
- **경량화 GPU 보호 정책 (Zero-Waste GPU)**:
  - 브라우저 창이 포커스를 잃거나(`blur`), 최소화(`minimize`)되거나, 활성 웹뷰가 전체화면(Fullscreen) 영상 재생에 진입하면 배경 WebGL 셰이더 루프(`requestAnimationFrame`)와 루프 비디오 디코딩을 **즉시 일시정지**합니다. 백그라운드 상태에서 GPU/CPU 점유율이 0%에 수렴하도록 보장합니다.

---

## 4. 레이아웃, 네비게이션 및 세로탭 UX 설계

### 4.1 상단 슬림 바 & 정중앙 캡슐형 도메인 주소창
- **정중앙 캡슐(Pill) 배치**: 상단 슬림 바의 정중앙에 사파리(Safari) 스타일의 반투명 캡슐형 주소창을 배치합니다. 좌측에는 뒤로/앞으로/새로고침과 사이드바 전환 버튼, 우측에는 확장 프로그램 트레이·다운로드·테마 스튜디오·창 제어 버튼을 미니멀하게 둡니다.
- **주소 표시 개인화**:
  - 설정에서 캡슐 너비를 `240~720px`로 조절하고, 핵심 도메인·전체 호스트·프로토콜/호스트·경로·전체 URL 중 표시 형식을 선택할 수 있습니다.
  - **포커스 시(클릭 또는 `Ctrl+L`)**: 표시 형식과 관계없이 전체 URL이 즉시 드러나 편집·복사가 가능해지며, `Layer 3` 오버레이로 검색/방문기록/북마크 통합 추천 모달이 열립니다.
  - **로딩 진행 링**: 새로고침 아이콘을 무한 회전시키지 않고 Chromium의 탐색 시작·문서 커밋·DOM 준비·메인 프레임 완료 단계를 `0~100%` 링으로 표시합니다. 이 수치는 남은 시간을 예측하는 값이 아니라 실제 탐색 생명주기 진행 단계이며, 로딩 중 클릭하면 탐색을 중지합니다.
  - **창 드래그 영역**: 상단 바의 모든 빈 공간은 `-webkit-app-region: drag`로 창을 이동할 수 있게 하고, 실제 버튼과 주소 캡슐만 `no-drag`로 제한합니다. 좌우 컨트롤 컨테이너 전체를 `no-drag`로 지정하지 않습니다.

### 4.2 3단 세로탭 사이드바 (3-State Vertical Sidebar)
단축키 또는 상단 버튼으로 세 가지 상태를 순환 전환할 수 있습니다.

1. **펼침 모드 (Expanded)**: 파비콘, 탭 제목, 오디오 재생/음소거 버튼, 닫기 버튼이 여유롭게 표시되는 기본 세로탭.
2. **미니 레일 모드 (Mini Rail)**: 화면 공간을 넓게 쓰면서도 탭 전환을 한눈에 볼 수 있도록 파비콘만 남는 슬림 세로 바(`~48px`)로 축소.
3. **마우스 호버 자동 숨김 (Auto-Hide Compact)**: 웹뷰가 좌측 끝까지 확장되어 콘텐츠에 온전히 몰입하다가, 화면 좌측 끝(`6px` 핫존)에 마우스를 가져가면 `Layer 3` 오버레이로 반투명 유리 사이드바가 부드럽게 슬라이드되어 나옵니다. 여백이 0px여도 핫존이 웹뷰에 가려지지 않도록 네이티브 탭 경계에 핫존 폭을 예약합니다.

- **탭 탐색 단축키**: `Ctrl+1~8`은 해당 순서의 탭, `Ctrl+9`는 마지막 탭으로 이동하며 `Ctrl+Tab` / `Ctrl+PageUp·PageDown`도 지원합니다. 마우스 가운데 버튼으로 탭을 닫을 수 있고, 전환한 탭은 목록에서 자동으로 보이는 위치에 놓입니다.
- **모션 접근성**: Windows 및 Chromium의 `prefers-reduced-motion` 설정을 존중해 Shell·네이티브 뷰 Spring, 오버레이 전환, 배경 비디오·오로라 애니메이션을 즉시 정지하거나 최소화합니다.

### 4.3 상단 유리 타일 고정 탭 (Essentials — 완전 ON/OFF 지원)
- 자주 방문하는 사이트를 사이드바 최상단 아이콘 그리드(반투명 유리 타일) 형태로 고정해 빠르게 오갈 수 있습니다.
- **에센셜 기능 완전 끄기**: 설정에서 Essentials를 끄면 상단 타일 영역 자체가 레이아웃에서 흔적 없이 완전히 제거되어 순수한 일반 세로탭 목록만 깔끔하게 사용할 수 있습니다.

### 4.4 비활성 탭 메모리 자동 절약 (Tab Sleep)
- 설정된 유휴 시간(예: 기본 10분) 동안 사용하지 않은 백그라운드 탭은 URL·파비콘·제목 메타데이터만 메모리에 남기고 내부 `WebContentsView`를 해제(Destroy)하여 RAM 점유율을 대폭 낮춥니다. 현재 버전은 절전 후 해당 URL을 다시 로드하며 스크롤·DOM·JavaScript 상태는 보존하지 않습니다.
- **자동 예외 보호**: 오디오/비디오를 재생 중인 탭, 입력 폼에 작성 중인 내용이 있는 탭, `WebHID`/`WebUSB` 기기와 연결 중인 탭은 자동으로 슬립 대상에서 제외합니다.

### 4.5 이전 세션 복원 및 탭 편의 설정
- **이전 세션 복원**: 설정에서 일반 창의 마지막 탭 목록을 최대 30개까지 `session.json`에 저장하고 다음 실행 때 복원할 수 있습니다. 활성 탭만 즉시 로드하고 나머지는 `WebContentsView` 없이 절전 상태로 복원해 시작 시 네트워크·메모리 사용 급증을 방지합니다. 시크릿 창과 내부 설정 탭은 저장하지 않으며, 설정을 끄면 저장된 세션도 삭제합니다.
- **탭 닫기 버튼 항상 표시**: 기본값은 호버·키보드 초점 시에만 표시해 시각적 소음을 줄이지만, 설정에서 항상 보이도록 전환할 수 있습니다.
- **단축키 안내**: 설정의 일반 페이지에서 새 탭·주소 입력·사이드바·번호 탭·닫은 탭 복원 등 주요 단축키를 바로 확인할 수 있습니다.

---

## 5. 새 탭 페이지 (Minimal Glass Showcase)

새 탭을 열었을 때 광고, 뉴스 피드, 날씨 위젯 등 시각적 소음을 일절 배제하고 Aphrodite의 반투명 테마가 가장 아름답게 드러나는 공간을 제공합니다.

- **구성 요소**: 완전 투명 배경 위에 배치되는 **감각적인 타이포그래피 시계**, **반투명 유리 검색창**, **소수의 미니멀 유리 바로가기 타일**
- **개별 위젯 완전 숨김 옵션**: 시계, 검색창, 바로가기를 각각 개별 토글로 완전히 숨길 수 있습니다. 모든 위젯을 숨기면 오직 **바탕화면 투과 및 커스텀 테마 배경만 감상하는 순수 투명 쇼케이스 캔버스**로 동작합니다.

---

## 6. 유튜브 광고 차단, 키보드 웹드라이버, 크롬 웹스토어 & 라프텔(Widevine DRM) 호환성

### 6.1 유튜브 포함 내장 광고·트래커 차단기
네트워크 요청 차단만으로는 유튜브의 프리롤(Pre-roll) 광고나 광고 차단 감지 경고를 완벽히 막을 수 없습니다. Aphrodite는 **동기식 스크립틀릿 주입**을 결합한 2중 방어 구조를 채택합니다.

```mermaid
sequenceDiagram
    participant YT as "YouTube Page (MAIN World)"
    participant Preload as "Aphrodite Preload"
    participant Main as "Main Process (Blocker Engine)"

    Main->>Main: "EasyList / uAssets 필터 사전 컴파일 및 캐싱"
    YT->>Main: "네트워크 요청 (광고/트래커 도메인)"
    Main-->>YT: "즉시 차단 (cancel: true)"
    Note over Preload,YT: "document_start 시점 (유튜브 플레이어 초기화 이전)"
    Preload->>Main: "동기식 스크립틀릿 번들 요청"
    Main-->>Preload: "사전 컴파일된 uBlock 호환 스크립틀릿 반환"
    Preload->>YT: "MAIN 월드에 동기식 주입 (광고 객체 무력화)"
```

- **네트워크 레벨 차단**: `@ghostery/adblocker` 또는 `adblock-rs` 엔진 기반으로 `EasyList`, `EasyPrivacy`, `KoreanList`, `uBlock uAssets` 필터 리스트를 백그라운드 자동 업데이트하며 광고·추적 요청을 원천 차단합니다.
- **유튜브 동기식 스크립틀릿 주입**: 비동기 IPC 왕복 지연으로 유튜브 플레이어가 먼저 실행되는 현상을 막기 위해, 도메인별 코스메틱 필터와 `uBlock` 호환 스크립틀릿(`##+js(...)`)을 캐싱해 **`document_start` 시점(`MAIN` 월드)에 동기식으로 주입**합니다.
- **외부 확장과의 충돌 방지**: 사용자가 크롬 웹스토어에서 `uBlock Origin Lite`나 `SponsorBlock` 등 별도 확장을 사용할 경우 중복 감지를 피할 수 있도록 상단 바/설정에서 내장 차단기를 사이트별 또는 전역으로 손쉽게 끄고 켤 수 있습니다.

### 6.2 키보드 웹드라이버 100% 지원 (`WebHID` / `WebUSB` / `WebSerial`)
- Wootility(우팅), VIA, Vial, Keychron Launcher, ATK V-Hub 등 모든 크로미움 기반 커스텀 키보드 및 마우스 웹드라이버를 완벽히 지원합니다.
- Electron 세션의 `select-hid-device`, `select-usb-device`, `select-serial-port` 이벤트 및 `setDevicePermissionHandler`를 후킹하여, 기존 크롬의 투박한 시스템 팝업 대신 Aphrodite 디자인 언어에 맞춘 **반투명 글래스 기기 페어링 모달(`Layer 3`)** 을 띄워 사용자가 직관적으로 장치를 선택·연결할 수 있도록 구현합니다.
- **요청 및 세션 격리**: 각 선택 요청은 `requestId`·소유 창·요청 WebContents·Session과 연결되며, 다른 창의 오래된 응답이나 hotplug 이벤트로 완료되지 않습니다. 시크릿 창의 임시 권한과 리스너는 해당 창의 Session 단위로 관리하고 창을 닫을 때 즉시 파기합니다.

### 6.3 크롬 웹스토어 원클릭 설치
- `electron-chrome-web-store` 및 `electron-chrome-extensions` 브릿지를 통합하여, 사용자가 별도 `.crx` 수동 추출 없이 `chromewebstore.google.com`에 접속해 원하는 확장 프로그램(Bitwarden, Dark Reader, Tampermonkey, Stylus 등)을 원클릭으로 설치·삭제·업데이트할 수 있습니다.
- 설치된 확장 프로그램 아이콘은 상단 우측 슬림 트레이에 깔끔하게 정리되며, 확장 팝업 UI 역시 `Layer 3` 플로팅 글래스 컨테이너와 연동됩니다.

### 6.4 라프텔(Laftel) 및 Widevine DRM 스트리밍 지원
- **별도 처리가 필요한 이유**: 라프텔(`laftel.net`) 웹 플레이어는 저작권 보호를 위해 Google Widevine DRM(DoveRunner 멀티 DRM)과 **VMP(Verified Media Path)** 서명 검증을 요구하므로, 순정 Electron 바이너리에서는 암호화 스트림 재생이 거부됩니다.
- **드롭인 런타임 교체 (`castlabs/electron-releases`)**: 순정 Electron과 100% 호환되는 구글 공식 Widevine 3PL 파트너 castLabs의 ECS(`+wvcus`) 빌드를 사용하여 기존 `WebContentsView`, `setBorderRadius()`, Windows 11 DWM 반투명, `WebHID` 구조를 그대로 유지하면서 Widevine CDM을 탑재합니다.
- **런타임 초기화 & User-Agent 정규화**: 앱 시작 시 `await components.whenReady()`로 최신 Widevine CDM을 로드하고, OTT 사이트가 비표준 브라우저로 오판해 차단하지 않도록 `Electron/...` 토큰을 제거한 순정 Chrome 호환 User-Agent를 웹뷰 세션에 기본 적용합니다.
- **무료 `castlabs-evs` 기반 자동 VMP 서명 파이프라인**:
  - 개발 모드(`dev`)의 기본 테스트 인증서만으로는 상용 DRM 서버가 `VMP required` 오류를 반환할 수 있으므로, `electron-builder` 패키징의 `afterSign` 훅(`scripts/sign-vmp.mjs`)에서 무료 가입 가능한 `castlabs-evs`(`python -m castlabs_evs.vmp sign-pkg`)를 자동 실행해 정식 Production VMP 서명(`.sig`)을 생성합니다. `npm run dist:win`은 서명 도구가 없거나 대상 실행 파일의 신규 `.sig`가 확인되지 않으면 빌드를 실패시켜 서명 누락 패키지가 배포되지 않게 합니다.
  - **바이너리 무결성 주의사항**: VMP 서명 이후 실행 파일이 변조되면 서명이 무효화되므로, 바이너리를 수정하는 후처리(`@electron/fuses` 등)는 사용하지 않거나 반드시 VMP 서명 이전 단계에서만 수행하도록 빌드 순서를 고정합니다.
- **전체화면 & 테마 연동**: 라프텔 전체화면 시청 시 3.3절의 Zero-Waste GPU 정책이 자동 작동하여 배경 셰이더/루프 비디오 연산을 즉시 멈추고 디코딩 자원을 영상 재생에 100% 할당합니다.

### 6.5 설치 마법사
- `npm run dist:win`은 같은 VMP 서명 패키지를 기반으로 **NSIS(`.exe`)와 MSI(`.msi`)**를 함께 생성합니다. 일반 사용자는 NSIS, 기존 MSI 배포가 필요한 환경은 MSI를 선택할 수 있습니다.
- NSIS는 한국어 환영·완료 문구, `Segoe UI`, Aphrodite 오로라 사이드바를 사용합니다. MSI도 한국어 템플릿과 읽기 쉬운 글꼴을 유지합니다.

---

## 7. 로컬 보안(Windows DPAPI 비밀번호) 및 기본 유틸리티

### 7.1 Windows DPAPI 기반 로컬 비밀번호 저장소 & 자동완성
클라우드 계정 없이도 일상적인 웹서핑에 불편함이 없도록 Windows 운영체제 네이티브 암호화(`DPAPI`, Electron `safeStorage`)를 활용한 경량 비밀번호 관리자를 내장합니다.

- **암호화 저장 구조**: 로그인 성공 시 상단 우측에 미니멀한 반투명 저장 프롬프트가 뜨며, 승인 시 사용자 이름과 도메인 정보는 로컬 메타데이터로, 비밀번호 평문은 Windows 사용자 계정에 종속된 `safeStorage.encryptString()`(DPAPI)으로 암호화하여 로컬 디스크에 저장합니다.
- **저장된 비밀번호 조회**: 설정의 계정별 보기 버튼을 누를 때만 신뢰된 설정 WebContents에 선택한 비밀번호를 복호화해 표시합니다. 30초 후 자동으로 숨기고, 다른 설정 페이지로 이동하거나 창이 포커스를 잃으면 즉시 화면에서 제거합니다. 스냅숏에는 평문을 포함하지 않으며 시크릿 창에서는 조회할 수 없습니다.
- **보안 자동완성 브릿지**:
  - 정확한 오리진(`scheme + host`) 검증을 통과한 경우에만 Preload 브릿지를 통해 복호화된 자격 증명을 안전하게 채워 넣습니다.
  - 자동완성 드롭다운 UI는 웹페이지 DOM 내부에 주입하지 않고 `Layer 3` 오버레이로 띄워 웹페이지 스크립트가 저장된 비밀번호 목록을 탈취할 수 없도록 격리합니다.

### 7.2 필수 경량 유틸리티
- **북마크**: 로컬 폴더 구조, 추가·수정·삭제·순서 변경·폴더 관리와 표준 Netscape HTML 북마크 파일 가져오기/내보내기 지원
- **방문 기록**: 실제 탐색 단위 기록, 날짜 그룹 및 제목/주소 검색, 개별·사이트별·기간별(1시간/24시간/7일/30일/전체) 삭제. 제목·파비콘 갱신은 기존 항목의 메타데이터만 바꾸며 방문을 중복 추가하지 않습니다.
- **다운로드 팝오버**: 하단 상태바 없이 상단 바 아이콘에서 진행률만 조용히 보여주는 유리 팝오버
- **시크릿 창 (Incognito)**: 별도 비영구(In-memory) Electron `partition` 세션을 생성해 종료 시 쿠키·캐시·기록을 완전히 파기
- **로컬 백업/복원**: 테마 프리셋, 사이트별 투명화 규칙, 북마크, 일반 설정을 단일 JSON 아카이브로 내보내고 가져올 수 있는 로컬 백업 기능 (DPAPI 암호화 비밀번호는 보안상 명시적 사용자 선택 시에만 별도 내보내기 처리)

### 7.3 쿠키·사이트 데이터 및 권한 관리
- **쿠키/사이트 데이터**: 일반 프로필의 쿠키를 도메인별로 검색하고 개수를 확인하며, 전체 쿠키 또는 도메인별 쿠키·로컬 저장소·IndexedDB·서비스 워커를 삭제할 수 있습니다. 캐시는 별도로 비우며, 쿠키 값은 렌더러로 전달하지 않습니다.
- **기본 권한 및 사이트 예외**: 카메라·마이크·위치·알림·MIDI·클립보드 읽기에 대해 묻기/허용/차단 기본값과 오리진별 허용/차단 예외를 설정합니다. 권한 요청 대화상자에서 결정을 기억할 수 있고, 시크릿 창의 결정은 해당 세션에만 유지합니다.
- **장치 권한 분리**: HID·USB·시리얼은 기존 `WebDeviceBridge`의 장치 선택 모달과 장치별 권한 목록을 그대로 사용합니다. VIA 전용 설정 바로가기나 별도 연동은 두지 않습니다.

---

## 8. 프로젝트 디렉터리 구조 및 단계별 구현 로드맵

### 8.1 `electron-vite` 기반 프로젝트 구조
```text
Aphrodite/
├── docs/
│   └── ARCHITECTURE.md              # 본 아키텍처 및 디자인 명세서
├── scripts/
│   └── sign-vmp.mjs                 # castlabs-evs 기반 Windows Widevine VMP 자동 서명 스크립트
├── electron.vite.config.ts          # Main / Preload / Renderer 빌드 설정
├── package.json
└── src/
    ├── shared/                      # Main-Renderer 공용 타입, IPC 채널, 테마 스키마
    │   ├── types/
    │   │   ├── tab.ts
    │   │   ├── theme.ts
    │   │   └── settings.ts
    │   └── ipc/channels.ts
    ├── main/                        # Electron Main Process (Node.js)
    │   ├── index.ts                 # 앱 진입점, 단일 인스턴스, 창 생명주기
    │   ├── window/
    │   │   ├── WindowManager.ts     # Frameless DWM, 커스텀 최대화, Z-Order 제어
    │   │   └── ViewCoordinator.ts   # Layer 1/2/3 WebContentsView 바운드 & 곡률 동기화
    │   ├── tabs/
    │   │   ├── TabManager.ts        # 탭 생성/전환/고정(Essentials)
    │   │   └── TabSleeper.ts        # 유휴 탭 메모리 회수 및 예외 보호
    │   ├── adblock/
    │   │   ├── BlockerService.ts    # 필터 업데이트 & 네트워크 차단
    │   │   └── ScriptletCache.ts    # 유튜브 등 document_start 스크립틀릿 캐시
    │   ├── media/
    │   │   └── WidevineService.ts   # castLabs ECS Widevine CDM 초기화 & 순정 Chrome UA 관리
    │   ├── extensions/
    │   │   └── ExtensionManager.ts  # electron-chrome-extensions & 웹스토어 연동
    │   ├── hardware/
    │   │   └── WebDeviceBridge.ts   # WebHID / WebUSB / WebSerial 권한 및 기기 브릿지
    │   ├── security/
    │   │   └── PasswordVault.ts     # Windows DPAPI(safeStorage) 암호화 저장소
    │   ├── privacy/
    │   │   ├── SiteDataManager.ts   # 쿠키·사이트 데이터·캐시 관리
    │   │   └── SitePermissionManager.ts # 기본 권한·오리진 예외·요청 처리
    │   └── theme/
    │       └── TransparencyStore.ts # 사이트별 웹페이지 배경 투과 규칙 저장
    ├── preload/                     # Context Isolation 보안 브릿지
    │   ├── shell.ts                 # Shell Chrome & Overlay UI 전용 브릿지
    │   └── webview.ts               # 웹페이지 document_start 스크립틀릿 & 폼 감지
    └── renderer/                    # Svelte 5 + TypeScript 프론트엔드
        ├── shell/                   # Layer 1: 배경, 상단 캡슐 바, 3단 세로탭 사이드바
        ├── overlay/                 # Layer 3: 주소창 모달, 테마 스튜디오, WebHID 모달
        └── newtab/                  # 미니멀 글래스 쇼케이스 새 탭 페이지
```

### 8.2 단계별 구현 로드맵 (Milestone Plan)
| 단계 | 목표 마일스톤 | 핵심 산출물 및 검증 기준 |
| :--- | :--- | :--- |
| **Phase 1** | **코어 글래스 셸 & 기본 탐색** | 처음부터 `castlabs/electron-releases` (`+wvcus`) 런타임 기반 세팅, Frameless Windows 11 DWM 창 + 커스텀 최대화 보정, 4계층 `WebContentsView` + `setBorderRadius()`, 상단 중앙 캡슐 도메인바, 3단 세로탭(ON/OFF 가능한 Essentials 포함), 미니멀 새 탭 페이지 |
| **Phase 2** | **테마 엔진 & 반투명 극대화** | 실시간 비주얼 테마 스튜디오(재질/질감/곡률/여백), 다이나믹 카멜레온 라이팅, 멀티 레이어 배경 + Zero-Waste GPU 일시정지, 사이트별 웹페이지 배경 투과 토글 |
| **Phase 3** | **유튜브 광고 차단 & 크로미움 생태계** | 내장 광고 차단기 + 유튜브 `document_start` 동기식 스크립틀릿 주입, `WebHID`/`WebUSB` 키보드 웹드라이버 반투명 모달, 크롬 웹스토어 원클릭 설치 및 확장 트레이, Widevine CDM 초기화 및 `castlabs-evs` VMP 패키징 서명 연동 (라프텔 재생 검증) |
| **Phase 4** | **보안 자동완성 & 경량 유틸리티** | Windows DPAPI 기반 비밀번호 저장·자동완성, Tab Sleep 자동 메모리 회수, 북마크/방문기록/다운로드 팝오버/시크릿 창 및 로컬 설정 백업 |

---

> [!IMPORTANT]
> 본 명세서에 수정이나 보완이 필요한 부분이 없다면 검토 완료 후 **Phase 1(코어 글래스 셸 & 세로탭·중앙 도메인바·새 탭)** 부터 순차적으로 구현을 시작할 수 있습니다.
