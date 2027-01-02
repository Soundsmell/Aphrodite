<p align="center">
  <img src="resources/icon.png" width="120" alt="Aphrodite" />
</p>

<h1 align="center">Aphrodite</h1>

<p align="center">Windows 11용 반투명 플로팅 세로 독 Chromium 브라우저</p>

<p align="center"><a href="README.md">English</a> · <strong>한국어</strong></p>

<p align="center">
  <a href="https://github.com/Soundsmell/Aphrodite/releases">
    <img src="https://img.shields.io/github/v/release/Soundsmell/Aphrodite?include_prereleases&style=flat-square&color=6366f1" alt="Releases" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-ec4899?style=flat-square" alt="MIT License" />
  </a>
</p>

<p align="center"><img src="resources/preview.png" alt="Aphrodite Browser Preview" width="880" /></p>

---

## 주요 기능

- **플로팅 세로 독 & 직관적인 탭 제어**: 화면 가장자리에 떠 있는 세로 독에서 마우스 호버로 **라이브 미리보기**를 확인하고, **우클릭**으로 탭을 즉시 닫을 수 있습니다(`Shift+우클릭`으로 컨텍스트 메뉴 호출).
- **스크롤 연동 Caelestia 상단 노치**: 페이지 스크롤 방향에 맞춰 자연스럽게 반응하는 상단 노치로 넓은 웹 콘텐츠 시야를 확보합니다.
- **0-탭 시계 화면 즉시 검색**: 열린 탭이 없을 때 표시되는 미니멀 시계 화면에서 별도 창이나 클릭 없이 한글·영문 입력만으로 즉시 검색합니다.
- **Windows 11 네이티브 반투명 효과**: 시스템 **Acrylic / Mica / Tabbed** 백드롭을 지원해 Windows 11 데스크톱과 자연스럽게 어우러집니다.
- **내장 Widevine DRM**: 추가 프로그램이나 별도 플러그인 설치 없이 Netflix, Disney+ 등 DRM 보호 스트리밍 콘텐츠를 바로 재생할 수 있습니다.
- **강력한 브라우징 편의 기능**: `@ghostery/adblocker-electron` 기반 광고 차단, Chrome 확장 프로그램 지원, Windows DPAPI 암호화 비밀번호 저장, WebHID 지원, 비활성 탭 자동 절전 기능을 기본 제공합니다.

## 기본 조작 및 단축키

| 입력 / 단축키 | 동작 |
| :--- | :--- |
| `좌클릭` | 탭 전환 |
| `우클릭` / `휠 클릭` | 즉시 탭 닫기 |
| `Shift+우클릭` | 탭 컨텍스트 메뉴 열기 |
| `Ctrl+T` | 새 탭 열기 |
| `Ctrl+L` | 주소 입력창 포커스 |
| `Ctrl+W` | 현재 탭 닫기 |
| `Ctrl+Shift+T` | 최근 닫은 탭 복원 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 다음 / 이전 탭으로 이동 |
| `Ctrl+D` | 현재 페이지 북마크 |
| `Ctrl+,` | 설정 열기 |
| `F11` | 전체화면 전환 |

## 설치 방법

1. [Releases 페이지](https://github.com/Soundsmell/Aphrodite/releases)에서 최신 버전의 `Aphrodite-Setup-*.exe` 설치 파일을 다운로드합니다.
2. 다운로드한 설치 파일을 실행해 안내에 따라 설치합니다.

## 로컬 개발 및 빌드

### 요구 사항

- **OS**: Windows 11 x64
- **Node.js**: 22 이상
- **Python**: 3.12 이상 *(Widevine VMP 서명 시 필요)*

### 명령어

```powershell
# 의존성 설치
npm install

# 개발 모드 실행
npm run dev

# TypeScript 타입 체크
npm run typecheck

# 프로덕션 번들 빌드
npm run build

# 스모크 테스트 실행
npm run smoke

# Windows x64 설치 파일 패키징
npm run dist:win
```

## GitHub Actions CI 배포

`v*` 형식의 태그(예: `v0.1.0`)를 원격 저장소에 푸시하면 GitHub Actions 워크플로가 자동으로 Windows 빌드 및 GitHub Release를 생성합니다.

### 필요한 Repository Secrets

| Secret | 필수 여부 | 설명 |
| :--- | :---: | :--- |
| `EVS_ACCOUNT` | 필수 | Castlabs EVS VMP 서명 계정 |
| `EVS_PASSWORD` | 필수 | Castlabs EVS VMP 서명 비밀번호 |
| `CSC_LINK` | 선택 | Windows 코드 서명 인증서(`.pfx` Base64 또는 URL) |
| `CSC_KEY_PASSWORD` | 선택 | 코드 서명 인증서 비밀번호 |

## 라이선스

이 프로젝트는 [MIT 라이선스](LICENSE) 하에 배포됩니다.
