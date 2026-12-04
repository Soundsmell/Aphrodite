!define MUI_BGCOLOR "FFFFFF"

!macro customHeader
  BrandingText " "
  !define MUI_FONT "Segoe UI"
  !define MUI_FONTSIZE "10"
!macroend

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Aphrodite에 오신 것을 환영합니다"
  !define MUI_WELCOMEPAGE_TEXT "세로 탭과 맑은 유리 질감에 집중한 가벼운 브라우저입니다.$\r$\n$\r$\nWebHID 키보드 설정과 Widevine DRM 콘텐츠를 지원합니다.$\r$\n$\r$\n설치를 계속하려면 [다음]을 눌러 주세요."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function LaunchAphrodite
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  !define MUI_FINISHPAGE_TITLE "Aphrodite 설치 완료"
  !define MUI_FINISHPAGE_TEXT "Aphrodite가 준비되었습니다. 지금 브라우저를 실행해 새 탭을 시작해 보세요."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Aphrodite 실행"
  !define MUI_FINISHPAGE_RUN_FUNCTION "LaunchAphrodite"
  !define MUI_FINISHPAGE_NOREBOOTSUPPORT
  !insertmacro MUI_PAGE_FINISH
!macroend
