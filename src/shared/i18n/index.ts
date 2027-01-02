import type {
  AppLanguage,
  CommandDropdownDirection,
  CommandSuggestionOrder,
  HistoryRange,
  ResolvedLanguage,
  SearchEngine,
  ShortcutAction,
  SitePermissionKind,
  SitePermissionSetting
} from '../types/settings';
import type {
  BackdropMaterial,
  ColorScheme,
  DockNewTabPosition,
  ScrollTopBarMode,
  SidebarMode,
  SidebarPosition,
  UiDensity
} from '../types/theme';

export function resolveAppLanguage(
  setting: AppLanguage,
  systemLocale?: string
): ResolvedLanguage {
  if (setting === 'ko') return 'ko';
  if (setting === 'en') return 'en';
  const normalized = (systemLocale ?? '').trim().toLowerCase();
  return normalized.startsWith('ko') ? 'ko' : 'en';
}

export function getAcceptLanguageForLocale(lang: ResolvedLanguage): string {
  return lang === 'ko'
    ? 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'
    : 'en-US,en;q=0.9,ko;q=0.8';
}

export interface UiCopy {
  lang: ResolvedLanguage;
  dateLocale: string;
  common: {
    selectPlaceholder: string;
    save: string;
    cancel: string;
    close: string;
    delete: string;
    remove: string;
    edit: string;
    add: string;
    reset: string;
    confirm: string;
    open: string;
    enabled: string;
    disabled: string;
    on: string;
    off: string;
    done: string;
    searchPlaceholder: string;
    noResults: string;
  };
  colorPicker: {
    custom: string;
    title: string;
    svLabel: string;
    hueLabel: string;
    hexLabel: string;
  };
  studioOptions: {
    colorSchemes: Record<ColorScheme, string>;
    materials: Record<BackdropMaterial, string>;
    scrollTopBarModes: Record<ScrollTopBarMode, string>;
    commandDirections: Record<CommandDropdownDirection, string>;
    commandOrders: Record<CommandSuggestionOrder, string>;
    dockNewTabPositions: Record<DockNewTabPosition, string>;
    sidebarModes: Record<SidebarMode, string>;
    sidebarPositions: Record<SidebarPosition, string>;
    uiDensities: Record<UiDensity, string>;
    clockFormats: Record<'24h' | '12h', string>;
    searchEngines: Record<SearchEngine, string>;
    languageOptions: Record<AppLanguage, string>;
  };
  shell: {
    incognitoBadge: string;
    newTab: string;
    back: string;
    forward: string;
    reload: string;
    addressPlaceholder: string;
    bookmarkAdd: string;
    bookmarkRemove: string;
    adblockToggle: string;
    adblockActive: string;
    adblockPaused: string;
    transparencyToggle: string;
    downloads: string;
    extensions: string;
    quickSettings: string;
    settings: string;
    newWindow: string;
    newIncognitoWindow: string;
    minimize: string;
    maximize: string;
    restore: string;
    closeWindow: string;
  };
  dock: {
    newTab: string;
    pinnedSites: string;
    sleeping: string;
    closeTab: string;
    unmuteTab: string;
    muteTab: string;
  };
  notch: {
    emptyTitle: string;
    emptySubtitle: string;
    searchHint: string;
    incognitoTitle: string;
  };
  commandBar: {
    placeholder: string;
    emptyHint: string;
    groups: {
      suggestions: string;
      currentTab: string;
      openTab: string;
      bookmark: string;
      history: string;
    };
    searchWith: string;
    navigateTo: string;
    switchToTab: string;
  };
  quickSettings: {
    title: string;
    appearance: string;
    adblock: string;
    transparency: string;
    sidebar: string;
    openSettings: string;
    newIncognito: string;
    updateAvailable: string;
    updateReady: string;
    checkUpdates: string;
  };
  downloads: {
    title: string;
    empty: string;
    clearDone: string;
    showInFolder: string;
    cancel: string;
    completed: string;
    cancelled: string;
    interrupted: string;
    progressing: string;
  };
  passwordPrompt: {
    title: string;
    subtitle: string;
    usernameLabel: string;
    saveButton: string;
    neverButton: string;
    dismissButton: string;
  };
  autofillPicker: {
    title: string;
    empty: string;
  };
  devicePicker: {
    title: string;
    subtitle: string;
    selectDevice: string;
    noDevices: string;
    allowButton: string;
    cancelButton: string;
    kinds: {
      hid: string;
      usb: string;
      serial: string;
    };
  };
  settings: {
    modalTitle: string;
    sections: {
      general: { label: string; heading: string; subtitle: string };
      appearance: { label: string; heading: string; subtitle: string };
      tabs: { label: string; heading: string; subtitle: string };
      adblock: { label: string; heading: string; subtitle: string };
      privacy: { label: string; heading: string; subtitle: string };
      passwords: { label: string; heading: string; subtitle: string };
      library: { label: string; heading: string; subtitle: string };
      shortcuts: { label: string; heading: string; subtitle: string };
      updates: { label: string; heading: string; subtitle: string };
      system: { label: string; heading: string; subtitle: string };
    };
    rows: {
      language: { title: string; description: string };
      searchEngine: { title: string; description: string };
      customSearchUrl: { title: string; description: string; placeholder: string };
      searchTooltips: { title: string; description: string };
      restoreSession: { title: string; description: string };
      showEmptyClock: { title: string; description: string };
      clockFormat: { title: string; description: string };
      colorScheme: { title: string; description: string };
      material: { title: string; description: string };
      glassOpacity: { title: string; description: string };
      accentColor: { title: string; description: string };
      uiDensity: { title: string; description: string };
      padding: { title: string; description: string };
      borderRadius: { title: string; description: string };
      animations: { title: string; description: string };
      animationPreset: { title: string; description: string };
      sidebarMode: { title: string; description: string };
      sidebarPosition: { title: string; description: string };
      sidebarWidth: { title: string; description: string };
      dockNewTabPosition: { title: string; description: string };
      scrollTopBarMode: { title: string; description: string };
      addressBarWidth: { title: string; description: string };
      addressBarFormat: { title: string; description: string };
      commandDirection: { title: string; description: string };
      commandOrder: { title: string; description: string };
      commandAutocomplete: { title: string; description: string };
      commandSites: { title: string; description: string };
      essentialsEnabled: { title: string; description: string };
      alwaysShowTabClose: { title: string; description: string };
      tabSleepEnabled: { title: string; description: string };
      tabSleepMinutes: { title: string; description: string };
      defaultZoom: { title: string; description: string };
      rememberSiteZoom: { title: string; description: string };
      adblockEnabled: { title: string; description: string };
      youtubeScriptlet: { title: string; description: string };
      adblockUpdateFilters: { title: string; description: string; button: string; updating: string; updated: string; failed: string };
      adblockWhitelist: { title: string; description: string; empty: string; blockedCount: string };
      hardwareAcceleration: { title: string; description: string; pendingRestart: string; relaunchButton: string };
      backup: { title: string; description: string; exportButton: string; importButton: string; exported: string; imported: string; failed: string };
      runtimeInfo: {
        appVersion: string;
        electronVersion: string;
        chromeVersion: string;
        widevine: string;
        widevineReady: string;
        widevineNotReady: string;
        gpuActive: string;
        gpuDisabled: string;
      };
    };
    updates: {
      currentVersionLabel: string;
      latestVersionLabel: string;
      autoCheckTitle: string;
      autoCheckDescription: string;
      checkButton: string;
      checkingButton: string;
      downloadButton: string;
      downloadingButton: string;
      installButton: string;
      openReleaseButton: string;
      statusIdle: string;
      statusChecking: string;
      statusUpToDate: string;
      statusAvailable: string;
      statusDownloading: string;
      statusDownloaded: string;
      statusError: string;
      releaseNotesLabel: string;
      lastCheckedLabel: string;
    };
  };
  library: {
    bookmarksTab: string;
    historyTab: string;
    searchBookmarksPlaceholder: string;
    searchHistoryPlaceholder: string;
    newFolderPlaceholder: string;
    createFolder: string;
    allBookmarks: string;
    uncategorized: string;
    exportHtml: string;
    importHtml: string;
    addBookmark: string;
    bookmarkTitlePlaceholder: string;
    bookmarkUrlPlaceholder: string;
    emptyBookmarks: string;
    emptyHistory: string;
    confirmDeleteFolder: (name: string) => string;
    confirmClearHistory: (rangeLabel: string) => string;
    clearHistoryButton: string;
    historyRanges: Record<HistoryRange, string>;
  };
  privacy: {
    permissionsHeading: string;
    permissionsSubtitle: string;
    exceptionsHeading: string;
    clearAllExceptions: string;
    confirmClearExceptions: string;
    cookiesHeading: string;
    cookiesSubtitle: string;
    searchCookiesPlaceholder: string;
    clearAllCookies: string;
    clearCache: string;
    confirmClearAllCookies: string;
    confirmClearSiteData: (domain: string) => string;
    emptyCookies: string;
    emptyDevices: string;
    devicesHeading: string;
    revokeDevice: string;
    permissionKinds: Record<SitePermissionKind, string>;
    permissionSettings: Record<SitePermissionSetting, string>;
  };
  passwords: {
    savePromptTitle: string;
    savePromptDescription: string;
    savedHeading: string;
    savedSubtitle: string;
    empty: string;
    reveal: string;
    hide: string;
    copy: string;
    copied: string;
    deleteButton: string;
  };
  shortcuts: {
    heading: string;
    subtitle: string;
    pressKeys: string;
    resetDefaults: string;
    actions: Record<ShortcutAction, string>;
  };
  nativeMenus: {
    tab: {
      closeTab: string;
      unpinEssential: string;
      pinEssential: string;
      siteTransparency: string;
      siteAdblock: string;
      sleepTab: string;
      copyUrl: string;
      duplicateTab: string;
      unmuteTab: string;
      muteTab: string;
      closeOtherTabs: string;
      closeTabsBelow: string;
      recentlyClosed: string;
      reopenClosedTab: string;
    };
    essential: {
      open: string;
      unpin: string;
    };
    dialogs: {
      exportBookmarksTitle: string;
      importBookmarksTitle: string;
      htmlBookmarksFilter: string;
      exportBackupTitle: string;
      importBackupTitle: string;
      backupFilter: string;
    };
  };
}

const KO_COPY: UiCopy = {
  lang: 'ko',
  dateLocale: 'ko-KR',
  common: {
    selectPlaceholder: '선택',
    save: '저장',
    cancel: '취소',
    close: '닫기',
    delete: '삭제',
    remove: '제거',
    edit: '편집',
    add: '추가',
    reset: '초기화',
    confirm: '확인',
    open: '열기',
    enabled: '사용',
    disabled: '사용 안 함',
    on: '켜짐',
    off: '꺼짐',
    done: '완료',
    searchPlaceholder: '검색',
    noResults: '결과가 없습니다.'
  },
  colorPicker: {
    custom: '직접',
    title: '색상 선택',
    svLabel: '채도 및 명도',
    hueLabel: '색상',
    hexLabel: 'HEX 색상 코드'
  },
  studioOptions: {
    colorSchemes: {
      system: '시스템',
      light: '라이트',
      dark: '다크'
    },
    materials: {
      acrylic: 'Acrylic (가우시안)',
      mica: 'Mica',
      tabbed: 'Tabbed',
      solid: '단색'
    },
    scrollTopBarModes: {
      'dynamic-pill': '다이나믹 핸들',
      'always-pill': '항상 핸들',
      fixed: '항상 고정'
    },
    commandDirections: {
      down: '아래로',
      up: '위로'
    },
    commandOrders: {
      'autocomplete-first': '자동완성 위',
      'sites-first': '연동 사이트 위'
    },
    dockNewTabPositions: {
      top: '상단',
      bottom: '하단'
    },
    sidebarModes: {
      expanded: '항상 표시',
      mini: '자동 숨김',
      compact: '자동 숨김'
    },
    sidebarPositions: {
      left: '좌측',
      right: '우측'
    },
    uiDensities: {
      compact: '컴팩트',
      comfortable: '여유'
    },
    clockFormats: {
      '24h': '24시간',
      '12h': '12시간'
    },
    searchEngines: {
      google: 'Google',
      naver: 'Naver',
      duckduckgo: 'DuckDuckGo',
      custom: '직접 입력'
    },
    languageOptions: {
      system: '시스템 기본값',
      ko: '한국어',
      en: 'English'
    }
  },
  shell: {
    incognitoBadge: '시크릿',
    newTab: '새 탭',
    back: '뒤로',
    forward: '앞으로',
    reload: '새로고침',
    addressPlaceholder: '검색어 또는 주소 입력',
    bookmarkAdd: '북마크 추가',
    bookmarkRemove: '북마크 해제',
    adblockToggle: '이 사이트 광고 차단 전환',
    adblockActive: '광고 차단 중',
    adblockPaused: '광고 차단 일시 중지됨',
    transparencyToggle: '이 사이트 배경 투과 전환',
    downloads: '다운로드',
    extensions: '확장 프로그램',
    quickSettings: '빠른 설정',
    settings: '설정',
    newWindow: '새 창',
    newIncognitoWindow: '새 시크릿 창',
    minimize: '최소화',
    maximize: '최대화',
    restore: '이전 크기로',
    closeWindow: '닫기'
  },
  dock: {
    newTab: '새 탭',
    pinnedSites: '고정 사이트',
    sleeping: '절전 중',
    closeTab: '탭 닫기',
    unmuteTab: '음소거 해제',
    muteTab: '탭 음소거'
  },
  notch: {
    emptyTitle: 'Aphrodite',
    emptySubtitle: '열린 탭이 없습니다',
    searchHint: '검색 또는 주소 입력',
    incognitoTitle: '시크릿 모드'
  },
  commandBar: {
    placeholder: '검색어 또는 주소 입력',
    emptyHint: '검색어를 입력하거나 URL을 붙여넣으세요',
    groups: {
      suggestions: '추천 검색어',
      currentTab: '현재 탭',
      openTab: '열린 탭',
      bookmark: '북마크',
      history: '기록'
    },
    searchWith: '검색',
    navigateTo: '이동',
    switchToTab: '탭 전환'
  },
  quickSettings: {
    title: '빠른 설정',
    appearance: '테마 및 재질',
    adblock: '광고 차단',
    transparency: '배경 투과',
    sidebar: '사이드바',
    openSettings: '전체 설정 열기',
    newIncognito: '새 시크릿 창',
    updateAvailable: '새 업데이트 있음',
    updateReady: '업데이트 설치 준비됨',
    checkUpdates: '업데이트 확인'
  },
  downloads: {
    title: '다운로드',
    empty: '다운로드 항목이 없습니다.',
    clearDone: '완료된 항목 지우기',
    showInFolder: '폴더에서 보기',
    cancel: '취소',
    completed: '완료됨',
    cancelled: '취소됨',
    interrupted: '중단됨',
    progressing: '다운로드 중'
  },
  passwordPrompt: {
    title: '비밀번호를 저장할까요?',
    subtitle: '이 사이트의 로그인 정보를 로컬 금고에 암호화하여 저장합니다.',
    usernameLabel: '사용자 이름',
    saveButton: '저장',
    neverButton: '나중에',
    dismissButton: '닫기'
  },
  autofillPicker: {
    title: '저장된 로그인 정보',
    empty: '일치하는 계정이 없습니다.'
  },
  devicePicker: {
    title: '하드웨어 장치 연결 요청',
    subtitle: '이 사이트가 다음 장치에 접근하려고 합니다.',
    selectDevice: '연결할 장치를 선택하세요',
    noDevices: '사용 가능한 장치가 없습니다.',
    allowButton: '연결 허용',
    cancelButton: '취소',
    kinds: {
      hid: 'HID 장치',
      usb: 'USB 장치',
      serial: '시리얼 포트'
    }
  },
  settings: {
    modalTitle: '설정',
    sections: {
      general: { label: '일반', heading: '일반', subtitle: '언어, 검색 엔진 및 시작 동작을 설정합니다.' },
      appearance: { label: '외관', heading: '외관 및 유리 재질', subtitle: '색상 테마, Windows 재질 및 애니메이션을 조정합니다.' },
      tabs: { label: '탭 및 독', heading: '탭, 플로팅 독 및 주소창', subtitle: '탭 절전, 플로팅 독 위치 및 명령 표시줄을 구성합니다.' },
      adblock: { label: '광고 차단', heading: '광고 및 추적 차단', subtitle: '내장 콘텐츠 차단기와 사이트별 예외를 관리합니다.' },
      privacy: { label: '개인정보', heading: '개인정보 및 권한', subtitle: '사이트 권한, 쿠키 및 연결된 하드웨어 장치를 관리합니다.' },
      passwords: { label: '비밀번호', heading: '비밀번호 금고', subtitle: '로컬에 암호화되어 저장된 로그인 정보를 관리합니다.' },
      library: { label: '라이브러리', heading: '북마크 및 방문 기록', subtitle: '북마크 폴더를 정리하거나 방문 기록을 삭제합니다.' },
      shortcuts: { label: '단축키', heading: '키보드 단축키', subtitle: '브라우저 주요 동작의 단축키를 사용자 지정합니다.' },
      updates: { label: '업데이트', heading: '소프트웨어 업데이트', subtitle: 'GitHub Releases에서 새 버전을 확인하고 설치합니다.' },
      system: { label: '시스템', heading: '시스템 및 백업', subtitle: '하드웨어 가속, 설정 백업 및 런타임 정보를 확인합니다.' }
    },
    rows: {
      language: { title: '표시 언어', description: '브라우저 UI와 웹 페이지 기본 언어를 선택합니다.' },
      searchEngine: { title: '기본 검색 엔진', description: '주소창 및 명령 표시줄에서 사용할 검색 엔진입니다.' },
      customSearchUrl: { title: '사용자 지정 검색 URL', description: '검색어 위치에 %s를 포함하세요.', placeholder: 'https://www.bing.com/search?q=%s' },
      searchTooltips: { title: '검색 힌트 표시', description: '명령 표시줄에 단축키 및 탐색 힌트를 표시합니다.' },
      restoreSession: { title: '시작 시 이전 탭 복원', description: '종료 전 열려 있던 탭을 다음 실행 시 다시 엽니다.' },
      showEmptyClock: { title: '빈 탭 시계 표시', description: '열린 탭이 없을 때 중앙에 시계와 날짜를 표시합니다.' },
      clockFormat: { title: '시계 형식', description: '빈 탭 시계의 시간 표기 방식을 선택합니다.' },
      colorScheme: { title: '색상 모드', description: '시스템 설정을 따르거나 라이트/다크 모드를 고정합니다.' },
      material: { title: '창 배경 재질', description: 'Windows 11 DWM 반투명 재질 효과를 선택합니다.' },
      glassOpacity: { title: '유리 불투명도', description: '창과 오버레이 패널의 배경 불투명도를 조절합니다.' },
      accentColor: { title: '강조 색상', description: '활성 요소와 포커스 링에 사용되는 포인트 색상입니다.' },
      uiDensity: { title: '인터페이스 밀도', description: '버튼과 목록 항목의 여백 크기를 조절합니다.' },
      padding: { title: '창 내부 여백', description: '웹 뷰 주변의 프레임 여백(px)을 설정합니다.' },
      borderRadius: { title: '모서리 둥글기', description: '웹 뷰와 카드의 곡률(px)을 설정합니다.' },
      animations: { title: '인터페이스 애니메이션', description: '모션 전환과 스프링 효과를 사용합니다.' },
      animationPreset: { title: '애니메이션 속도', description: '전환 모션의 탄성과 반응 속도를 선택합니다.' },
      sidebarMode: { title: '사이드바 표시 동작', description: '항상 표시로 두어도 영상·오디오 재생 중에는 화면을 가리지 않도록 자동으로 숨겨집니다.' },
      sidebarPosition: { title: '플로팅 독 위치', description: '화면의 좌측 또는 우측에 독을 배치합니다.' },
      sidebarWidth: { title: '플로팅 독 너비', description: '확장된 독 패널의 너비(px)를 설정합니다.' },
      dockNewTabPosition: { title: '새 탭 버튼 위치', description: '독 내부에서 새 탭 버튼의 위치를 선택합니다.' },
      scrollTopBarMode: { title: '스크롤 시 상단바 동작', description: '페이지 스크롤 시 상단바를 핸들로 접거나 고정합니다.' },
      addressBarWidth: { title: '주소창 너비', description: '상단바 주소 표시줄의 너비(px)를 설정합니다.' },
      addressBarFormat: { title: '주소 표시 형식', description: '주소창에 URL을 표시할 상세 수준을 선택합니다.' },
      commandDirection: { title: '명령 목록 방향', description: '명령 표시줄 제안 목록이 펼쳐지는 방향입니다.' },
      commandOrder: { title: '제안 정렬 순서', description: '자동완성 검색어와 방문 사이트의 표시 우선순위입니다.' },
      commandAutocomplete: { title: '검색어 자동완성', description: '입력 중 검색 엔진 추천 키워드를 표시합니다.' },
      commandSites: { title: '열린 탭 및 라이브러리 제안', description: '열린 탭, 북마크, 방문 기록을 결과에 포함합니다.' },
      essentialsEnabled: { title: '상단 고정 사이트 사용', description: '독 상단에 자주 방문하는 고정 사이트 그리드를 표시합니다.' },
      alwaysShowTabClose: { title: '탭 닫기 버튼 항상 표시', description: '마우스를 올리지 않아도 모든 탭에 닫기 버튼을 표시합니다.' },
      tabSleepEnabled: { title: '비활성 탭 자동 절전', description: '일정 시간 사용하지 않은 백그라운드 탭의 메모리를 해제합니다.' },
      tabSleepMinutes: { title: '절전 대기 시간 (분)', description: '탭을 절전 상태로 전환하기 전 대기할 시간입니다.' },
      defaultZoom: { title: '기본 페이지 확대/축소', description: '새로 여는 웹 페이지의 기본 배율입니다.' },
      rememberSiteZoom: { title: '사이트별 배율 기억', description: '특정 사이트에서 조정한 확대/축소 배율을 저장합니다.' },
      adblockEnabled: { title: '내장 광고 차단기 사용', description: '네트워크 요청 단계에서 광고와 트래커를 차단합니다.' },
      youtubeScriptlet: { title: 'YouTube 스크립틀릿 차단', description: 'YouTube 페이지 내 광고 요소를 추가로 정리합니다.' },
      adblockUpdateFilters: { title: '필터 목록 업데이트', description: '최신 차단 규칙을 가져와 로컬 엔진을 갱신합니다.', button: '지금 업데이트', updating: '업데이트 중...', updated: '필터가 최신 상태입니다.', failed: '필터 업데이트에 실패했습니다.' },
      adblockWhitelist: { title: '광고 차단 예외 사이트', description: '이 목록에 있는 사이트에서는 광고를 차단하지 않습니다.', empty: '예외로 등록된 사이트가 없습니다.', blockedCount: '차단된 요청' },
      hardwareAcceleration: { title: '하드웨어 가속 사용', description: 'GPU를 사용하여 렌더링 성능을 높입니다. 변경 후 재시작이 필요합니다.', pendingRestart: '변경 사항을 적용하려면 브라우저를 재시작하세요.', relaunchButton: '지금 재시작' },
      backup: { title: '로컬 설정 백업', description: '설정, 북마크 및 고정 사이트를 JSON 파일로 내보내거나 복원합니다.', exportButton: '백업 내보내기', importButton: '백업 복원', exported: '백업 파일을 저장했습니다.', imported: '백업을 복원했습니다.', failed: '백업 작업에 실패했습니다.' },
      runtimeInfo: {
        appVersion: 'Aphrodite 버전',
        electronVersion: 'Electron',
        chromeVersion: 'Chromium',
        widevine: 'Widevine DRM',
        widevineReady: '사용 가능',
        widevineNotReady: '준비되지 않음',
        gpuActive: '하드웨어 가속 활성',
        gpuDisabled: '소프트웨어 렌더링'
      }
    },
    updates: {
      currentVersionLabel: '현재 버전',
      latestVersionLabel: '최신 버전',
      autoCheckTitle: '시작 시 자동 업데이트 확인',
      autoCheckDescription: '브라우저를 실행할 때와 주기적으로 새 릴리스를 확인합니다.',
      checkButton: '업데이트 확인',
      checkingButton: '확인 중...',
      downloadButton: '업데이트 다운로드',
      downloadingButton: '다운로드 중...',
      installButton: '설치 및 재시작',
      openReleaseButton: 'GitHub에서 보기',
      statusIdle: '업데이트를 아직 확인하지 않았습니다.',
      statusChecking: 'GitHub에서 최신 릴리스를 확인하는 중입니다...',
      statusUpToDate: '최신 버전을 사용 중입니다.',
      statusAvailable: '새 버전을 사용할 수 있습니다.',
      statusDownloading: '설치 파일을 다운로드하는 중입니다...',
      statusDownloaded: '다운로드가 완료되었습니다. 설치를 시작할 수 있습니다.',
      statusError: '업데이트 확인 또는 다운로드 중 오류가 발생했습니다.',
      releaseNotesLabel: '릴리스 노트',
      lastCheckedLabel: '마지막 확인'
    }
  },
  library: {
    bookmarksTab: '북마크',
    historyTab: '방문 기록',
    searchBookmarksPlaceholder: '제목, 주소 또는 폴더 검색',
    searchHistoryPlaceholder: '제목 또는 주소 검색',
    newFolderPlaceholder: '새 폴더 이름',
    createFolder: '폴더 만들기',
    allBookmarks: '전체 북마크',
    uncategorized: '미분류',
    exportHtml: 'HTML 내보내기',
    importHtml: 'HTML 가져오기',
    addBookmark: '북마크 추가',
    bookmarkTitlePlaceholder: '북마크 이름',
    bookmarkUrlPlaceholder: 'https://example.com',
    emptyBookmarks: '저장된 북마크가 없습니다.',
    emptyHistory: '방문 기록이 없습니다.',
    confirmDeleteFolder: (name: string) =>
      `“${name}” 폴더를 삭제할까요?\n안의 북마크는 기본 북마크 목록으로 이동합니다.`,
    confirmClearHistory: (rangeLabel: string) => `${rangeLabel}의 방문 기록을 삭제할까요?`,
    clearHistoryButton: '기록 삭제',
    historyRanges: {
      hour: '지난 1시간',
      day: '오늘 (24시간)',
      week: '지난 7일',
      month: '지난 30일',
      all: '전체 기간'
    }
  },
  privacy: {
    permissionsHeading: '기본 사이트 권한',
    permissionsSubtitle: '웹 사이트가 장치나 정보에 접근을 요청할 때의 기본 동작입니다.',
    exceptionsHeading: '사이트별 권한 예외',
    clearAllExceptions: '예외 모두 삭제',
    confirmClearExceptions: '모든 사이트별 권한 예외를 삭제할까요?',
    cookiesHeading: '쿠키 및 사이트 데이터',
    cookiesSubtitle: '사이트별로 저장된 쿠키와 로컬 저장소를 확인하고 삭제합니다.',
    searchCookiesPlaceholder: '쿠키가 저장된 사이트 검색',
    clearAllCookies: '모든 쿠키 삭제',
    clearCache: '캐시 비우기',
    confirmClearAllCookies: '모든 쿠키를 삭제할까요? 대부분의 사이트에서 로그아웃됩니다.',
    confirmClearSiteData: (domain: string) =>
      `${domain}의 쿠키와 로컬 저장소를 삭제할까요?\n로그인 상태와 사이트 설정이 초기화될 수 있습니다.`,
    emptyCookies: '저장된 쿠키가 없습니다.',
    emptyDevices: '연결 허용된 하드웨어 장치가 없습니다.',
    devicesHeading: '허용된 하드웨어 장치',
    revokeDevice: '연결 해제',
    permissionKinds: {
      camera: '카메라',
      microphone: '마이크',
      geolocation: '위치 정보',
      notifications: '알림',
      midi: 'MIDI 장치',
      clipboard: '클립보드'
    },
    permissionSettings: {
      ask: '매번 묻기',
      allow: '허용',
      block: '차단'
    }
  },
  passwords: {
    savePromptTitle: '비밀번호 저장 제안',
    savePromptDescription: '로그인 시 로컬 금고에 비밀번호를 저장할지 물어봅니다.',
    savedHeading: '저장된 비밀번호',
    savedSubtitle: 'Windows DPAPI로 암호화되어 이 기기에만 안전하게 보관됩니다.',
    empty: '저장된 비밀번호가 없습니다.',
    reveal: '표시',
    hide: '숨기기',
    copy: '복사',
    copied: '복사됨',
    deleteButton: '삭제'
  },
  shortcuts: {
    heading: '키보드 단축키',
    subtitle: '단축키 입력란을 클릭한 뒤 원하는 키 조합을 누르세요.',
    pressKeys: '키 조합 입력...',
    resetDefaults: '기본값 복원',
    actions: {
      newTab: '새 탭',
      addressBar: '주소창 / 명령 표시줄 포커스',
      toggleSidebar: '사이드바 전환',
      reopenClosedTab: '닫은 탭 다시 열기',
      closeTab: '현재 탭 닫기',
      nextTab: '다음 탭',
      previousTab: '이전 탭',
      bookmark: '현재 페이지 북마크',
      googleAi: 'Google AI 검색'
    }
  },
  nativeMenus: {
    tab: {
      closeTab: '탭 닫기',
      unpinEssential: '상단 고정 해제',
      pinEssential: '상단 고정에 추가',
      siteTransparency: '이 사이트 배경 투과',
      siteAdblock: '이 사이트 광고 차단',
      sleepTab: '이 탭 절전',
      copyUrl: '주소 복사',
      duplicateTab: '탭 복제',
      unmuteTab: '음소거 해제',
      muteTab: '탭 음소거',
      closeOtherTabs: '다른 탭 모두 닫기',
      closeTabsBelow: '아래 탭 모두 닫기',
      recentlyClosed: '최근 닫은 탭',
      reopenClosedTab: '닫은 탭 다시 열기'
    },
    essential: {
      open: '열기',
      unpin: '상단 고정 해제'
    },
    dialogs: {
      exportBookmarksTitle: '북마크 HTML 내보내기',
      importBookmarksTitle: '북마크 HTML 가져오기',
      htmlBookmarksFilter: 'HTML 북마크',
      exportBackupTitle: 'Aphrodite 로컬 설정 백업 내보내기',
      importBackupTitle: 'Aphrodite 로컬 설정 백업 복원',
      backupFilter: 'Aphrodite Backup JSON'
    }
  }
};

const EN_COPY: UiCopy = {
  lang: 'en',
  dateLocale: 'en-US',
  common: {
    selectPlaceholder: 'Select',
    save: 'Save',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    remove: 'Remove',
    edit: 'Edit',
    add: 'Add',
    reset: 'Reset',
    confirm: 'Confirm',
    open: 'Open',
    enabled: 'Enabled',
    disabled: 'Disabled',
    on: 'On',
    off: 'Off',
    done: 'Done',
    searchPlaceholder: 'Search',
    noResults: 'No results found.'
  },
  colorPicker: {
    custom: 'Custom',
    title: 'Color Picker',
    svLabel: 'Saturation and Brightness',
    hueLabel: 'Hue',
    hexLabel: 'HEX Color Code'
  },
  studioOptions: {
    colorSchemes: {
      system: 'System',
      light: 'Light',
      dark: 'Dark'
    },
    materials: {
      acrylic: 'Acrylic (Gaussian)',
      mica: 'Mica',
      tabbed: 'Tabbed',
      solid: 'Solid'
    },
    scrollTopBarModes: {
      'dynamic-pill': 'Dynamic Handle',
      'always-pill': 'Always Handle',
      fixed: 'Always Fixed'
    },
    commandDirections: {
      down: 'Downward',
      up: 'Upward'
    },
    commandOrders: {
      'autocomplete-first': 'Suggestions First',
      'sites-first': 'Sites First'
    },
    dockNewTabPositions: {
      top: 'Top',
      bottom: 'Bottom'
    },
    sidebarModes: {
      expanded: 'Always Show',
      mini: 'Auto-hide',
      compact: 'Auto-hide'
    },
    sidebarPositions: {
      left: 'Left',
      right: 'Right'
    },
    uiDensities: {
      compact: 'Compact',
      comfortable: 'Comfortable'
    },
    clockFormats: {
      '24h': '24-hour',
      '12h': '12-hour'
    },
    searchEngines: {
      google: 'Google',
      naver: 'Naver',
      duckduckgo: 'DuckDuckGo',
      custom: 'Custom'
    },
    languageOptions: {
      system: 'System Default',
      ko: '한국어',
      en: 'English'
    }
  },
  shell: {
    incognitoBadge: 'Incognito',
    newTab: 'New Tab',
    back: 'Back',
    forward: 'Forward',
    reload: 'Reload',
    addressPlaceholder: 'Search or enter address',
    bookmarkAdd: 'Add Bookmark',
    bookmarkRemove: 'Remove Bookmark',
    adblockToggle: 'Toggle Ad Blocker for This Site',
    adblockActive: 'Ad Blocker Active',
    adblockPaused: 'Ad Blocker Paused',
    transparencyToggle: 'Toggle Background Transparency for This Site',
    downloads: 'Downloads',
    extensions: 'Extensions',
    quickSettings: 'Quick Settings',
    settings: 'Settings',
    newWindow: 'New Window',
    newIncognitoWindow: 'New Incognito Window',
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
    closeWindow: 'Close'
  },
  dock: {
    newTab: 'New Tab',
    pinnedSites: 'Pinned Sites',
    sleeping: 'Sleeping',
    closeTab: 'Close Tab',
    unmuteTab: 'Unmute Tab',
    muteTab: 'Mute Tab'
  },
  notch: {
    emptyTitle: 'Aphrodite',
    emptySubtitle: 'No open tabs',
    searchHint: 'Search or enter address',
    incognitoTitle: 'Incognito Mode'
  },
  commandBar: {
    placeholder: 'Search or enter address',
    emptyHint: 'Type a search query or paste a URL',
    groups: {
      suggestions: 'Suggestions',
      currentTab: 'Current Tab',
      openTab: 'Open Tab',
      bookmark: 'Bookmark',
      history: 'History'
    },
    searchWith: 'Search',
    navigateTo: 'Navigate',
    switchToTab: 'Switch to Tab'
  },
  quickSettings: {
    title: 'Quick Settings',
    appearance: 'Theme & Material',
    adblock: 'Ad Blocker',
    transparency: 'Transparency',
    sidebar: 'Sidebar',
    openSettings: 'Open All Settings',
    newIncognito: 'New Incognito Window',
    updateAvailable: 'Update Available',
    updateReady: 'Update Ready to Install',
    checkUpdates: 'Check for Updates'
  },
  downloads: {
    title: 'Downloads',
    empty: 'No downloads yet.',
    clearDone: 'Clear Completed',
    showInFolder: 'Show in Folder',
    cancel: 'Cancel',
    completed: 'Completed',
    cancelled: 'Cancelled',
    interrupted: 'Interrupted',
    progressing: 'Downloading'
  },
  passwordPrompt: {
    title: 'Save password?',
    subtitle: 'Encrypt and store these credentials in your local vault.',
    usernameLabel: 'Username',
    saveButton: 'Save',
    neverButton: 'Not Now',
    dismissButton: 'Dismiss'
  },
  autofillPicker: {
    title: 'Saved Logins',
    empty: 'No matching credentials.'
  },
  devicePicker: {
    title: 'Device Connection Request',
    subtitle: 'This site wants to connect to a hardware device.',
    selectDevice: 'Select a device to connect',
    noDevices: 'No compatible devices found.',
    allowButton: 'Allow',
    cancelButton: 'Cancel',
    kinds: {
      hid: 'HID Device',
      usb: 'USB Device',
      serial: 'Serial Port'
    }
  },
  settings: {
    modalTitle: 'Settings',
    sections: {
      general: { label: 'General', heading: 'General', subtitle: 'Configure language, search engine, and startup behavior.' },
      appearance: { label: 'Appearance', heading: 'Appearance & Glass', subtitle: 'Customize color scheme, Windows backdrop material, and motion.' },
      tabs: { label: 'Tabs & Dock', heading: 'Tabs, Floating Dock & Address Bar', subtitle: 'Configure tab sleep, floating dock layout, and command bar.' },
      adblock: { label: 'Ad Blocker', heading: 'Ad & Tracker Blocking', subtitle: 'Manage the built-in content blocker and site exceptions.' },
      privacy: { label: 'Privacy', heading: 'Privacy & Permissions', subtitle: 'Manage site permissions, cookies, and connected hardware devices.' },
      passwords: { label: 'Passwords', heading: 'Password Vault', subtitle: 'Manage credentials encrypted locally on this device.' },
      library: { label: 'Library', heading: 'Bookmarks & History', subtitle: 'Organize bookmark folders or clear browsing history.' },
      shortcuts: { label: 'Shortcuts', heading: 'Keyboard Shortcuts', subtitle: 'Customize key bindings for browser actions.' },
      updates: { label: 'Updates', heading: 'Software Updates', subtitle: 'Check for and install new releases from GitHub Releases.' },
      system: { label: 'System', heading: 'System & Backup', subtitle: 'Configure hardware acceleration, local backups, and runtime info.' }
    },
    rows: {
      language: { title: 'Display Language', description: 'Choose the browser interface and preferred web language.' },
      searchEngine: { title: 'Default Search Engine', description: 'Search provider used in the address bar and command bar.' },
      customSearchUrl: { title: 'Custom Search URL', description: 'Use %s as the placeholder for the search query.', placeholder: 'https://www.bing.com/search?q=%s' },
      searchTooltips: { title: 'Show Search Hints', description: 'Display keyboard and navigation hints in the command bar.' },
      restoreSession: { title: 'Restore Previous Tabs on Startup', description: 'Reopen tabs from your previous session when launching.' },
      showEmptyClock: { title: 'Show Clock on Empty Tab', description: 'Display the clock and date when no tabs are open.' },
      clockFormat: { title: 'Clock Format', description: 'Choose 24-hour or 12-hour time display.' },
      colorScheme: { title: 'Color Scheme', description: 'Follow system appearance or force light/dark mode.' },
      material: { title: 'Window Backdrop Material', description: 'Select the Windows 11 DWM translucency material.' },
      glassOpacity: { title: 'Glass Opacity', description: 'Adjust background opacity for windows and overlay panels.' },
      accentColor: { title: 'Accent Color', description: 'Highlight color used for active controls and focus rings.' },
      uiDensity: { title: 'UI Density', description: 'Adjust spacing and padding for controls and lists.' },
      padding: { title: 'Window Inner Padding', description: 'Frame margin (px) around the web viewport.' },
      borderRadius: { title: 'Corner Radius', description: 'Roundness (px) for the web viewport and cards.' },
      animations: { title: 'Interface Animations', description: 'Enable spring transitions and motion effects.' },
      animationPreset: { title: 'Animation Speed', description: 'Choose how snappy or gentle transitions feel.' },
      sidebarMode: { title: 'Dock Visibility', description: 'Even when set to Always Show, the dock automatically hides while video or audio is playing.' },
      sidebarPosition: { title: 'Floating Dock Position', description: 'Place the floating dock on the left or right edge.' },
      sidebarWidth: { title: 'Floating Dock Width', description: 'Width (px) of the expanded floating dock.' },
      dockNewTabPosition: { title: 'New Tab Button Position', description: 'Position of the New Tab button inside the dock.' },
      scrollTopBarMode: { title: 'Top Bar on Scroll', description: 'Collapse the top bar into a handle on scroll or keep it fixed.' },
      addressBarWidth: { title: 'Address Bar Width', description: 'Width (px) of the top bar address field.' },
      addressBarFormat: { title: 'Address Display Format', description: 'Choose how much of the URL is shown in the address bar.' },
      commandDirection: { title: 'Command List Direction', description: 'Direction in which command bar suggestions expand.' },
      commandOrder: { title: 'Suggestion Order', description: 'Prioritize search autocomplete or matching sites first.' },
      commandAutocomplete: { title: 'Search Autocomplete', description: 'Show search engine suggestions while typing.' },
      commandSites: { title: 'Open Tabs & Library Suggestions', description: 'Include open tabs, bookmarks, and history in results.' },
      essentialsEnabled: { title: 'Show Pinned Sites', description: 'Display the pinned sites grid at the top of the dock.' },
      alwaysShowTabClose: { title: 'Always Show Tab Close Buttons', description: 'Show close buttons on all tabs without hovering.' },
      tabSleepEnabled: { title: 'Auto-Sleep Inactive Tabs', description: 'Free memory from background tabs after an idle period.' },
      tabSleepMinutes: { title: 'Sleep Delay (Minutes)', description: 'Minutes of inactivity before putting a tab to sleep.' },
      defaultZoom: { title: 'Default Page Zoom', description: 'Default zoom level for newly opened web pages.' },
      rememberSiteZoom: { title: 'Remember Per-Site Zoom', description: 'Save custom zoom levels for individual sites.' },
      adblockEnabled: { title: 'Built-in Ad Blocker', description: 'Block ads and trackers at the network request level.' },
      youtubeScriptlet: { title: 'YouTube Scriptlets', description: 'Apply additional scriptlets to clean up YouTube ad elements.' },
      adblockUpdateFilters: { title: 'Update Filter Lists', description: 'Fetch the latest blocking rules and refresh the local engine.', button: 'Update Now', updating: 'Updating...', updated: 'Filters are up to date.', failed: 'Failed to update filters.' },
      adblockWhitelist: { title: 'Ad Blocker Exceptions', description: 'Ads are not blocked on sites listed below.', empty: 'No whitelisted sites.', blockedCount: 'Blocked requests' },
      hardwareAcceleration: { title: 'Hardware Acceleration', description: 'Use GPU acceleration for rendering. Requires a restart to apply.', pendingRestart: 'Restart the browser to apply hardware acceleration changes.', relaunchButton: 'Restart Now' },
      backup: { title: 'Local Settings Backup', description: 'Export or restore settings, bookmarks, and pinned sites as JSON.', exportButton: 'Export Backup', importButton: 'Import Backup', exported: 'Backup exported.', imported: 'Backup restored.', failed: 'Backup operation failed.' },
      runtimeInfo: {
        appVersion: 'Aphrodite Version',
        electronVersion: 'Electron',
        chromeVersion: 'Chromium',
        widevine: 'Widevine DRM',
        widevineReady: 'Ready',
        widevineNotReady: 'Not Ready',
        gpuActive: 'Hardware Acceleration Active',
        gpuDisabled: 'Software Rendering'
      }
    },
    updates: {
      currentVersionLabel: 'Current Version',
      latestVersionLabel: 'Latest Version',
      autoCheckTitle: 'Automatically Check for Updates',
      autoCheckDescription: 'Check for new releases on startup and periodically in the background.',
      checkButton: 'Check for Updates',
      checkingButton: 'Checking...',
      downloadButton: 'Download Update',
      downloadingButton: 'Downloading...',
      installButton: 'Install & Restart',
      openReleaseButton: 'View on GitHub',
      statusIdle: 'Updates have not been checked yet.',
      statusChecking: 'Checking GitHub for the latest release...',
      statusUpToDate: 'You are up to date.',
      statusAvailable: 'A new version is available.',
      statusDownloading: 'Downloading installer...',
      statusDownloaded: 'Download complete. Ready to install.',
      statusError: 'An error occurred while checking or downloading the update.',
      releaseNotesLabel: 'Release Notes',
      lastCheckedLabel: 'Last Checked'
    }
  },
  library: {
    bookmarksTab: 'Bookmarks',
    historyTab: 'History',
    searchBookmarksPlaceholder: 'Search title, URL, or folder',
    searchHistoryPlaceholder: 'Search title or URL',
    newFolderPlaceholder: 'New folder name',
    createFolder: 'Create Folder',
    allBookmarks: 'All Bookmarks',
    uncategorized: 'Uncategorized',
    exportHtml: 'Export HTML',
    importHtml: 'Import HTML',
    addBookmark: 'Add Bookmark',
    bookmarkTitlePlaceholder: 'Bookmark name',
    bookmarkUrlPlaceholder: 'https://example.com',
    emptyBookmarks: 'No saved bookmarks.',
    emptyHistory: 'No browsing history.',
    confirmDeleteFolder: (name: string) =>
      `Delete folder “${name}”?\nBookmarks inside will be moved to the default list.`,
    confirmClearHistory: (rangeLabel: string) => `Clear browsing history for ${rangeLabel}?`,
    clearHistoryButton: 'Clear History',
    historyRanges: {
      hour: 'Last Hour',
      day: 'Last 24 Hours',
      week: 'Last 7 Days',
      month: 'Last 30 Days',
      all: 'All Time'
    }
  },
  privacy: {
    permissionsHeading: 'Default Site Permissions',
    permissionsSubtitle: 'Default behavior when websites request access to features or devices.',
    exceptionsHeading: 'Site Permission Exceptions',
    clearAllExceptions: 'Clear All Exceptions',
    confirmClearExceptions: 'Remove all site-specific permission exceptions?',
    cookiesHeading: 'Cookies & Site Data',
    cookiesSubtitle: 'Inspect and clear cookies and local storage per site.',
    searchCookiesPlaceholder: 'Search sites with cookies',
    clearAllCookies: 'Clear All Cookies',
    clearCache: 'Clear Cache',
    confirmClearAllCookies: 'Clear all cookies? You will be signed out of most sites.',
    confirmClearSiteData: (domain: string) =>
      `Clear cookies and local storage for ${domain}?\nYou may be signed out and site settings reset.`,
    emptyCookies: 'No stored cookies.',
    emptyDevices: 'No permitted hardware devices.',
    devicesHeading: 'Permitted Hardware Devices',
    revokeDevice: 'Revoke',
    permissionKinds: {
      camera: 'Camera',
      microphone: 'Microphone',
      geolocation: 'Location',
      notifications: 'Notifications',
      midi: 'MIDI Devices',
      clipboard: 'Clipboard'
    },
    permissionSettings: {
      ask: 'Ask',
      allow: 'Allow',
      block: 'Block'
    }
  },
  passwords: {
    savePromptTitle: 'Offer to Save Passwords',
    savePromptDescription: 'Ask whether to save credentials to the local vault when signing in.',
    savedHeading: 'Saved Passwords',
    savedSubtitle: 'Encrypted with Windows DPAPI and stored only on this device.',
    empty: 'No saved passwords.',
    reveal: 'Show',
    hide: 'Hide',
    copy: 'Copy',
    copied: 'Copied',
    deleteButton: 'Delete'
  },
  shortcuts: {
    heading: 'Keyboard Shortcuts',
    subtitle: 'Click a shortcut field and press the desired key combination.',
    pressKeys: 'Press keys...',
    resetDefaults: 'Reset Defaults',
    actions: {
      newTab: 'New Tab',
      addressBar: 'Focus Address / Command Bar',
      toggleSidebar: 'Toggle Sidebar',
      reopenClosedTab: 'Reopen Closed Tab',
      closeTab: 'Close Current Tab',
      nextTab: 'Next Tab',
      previousTab: 'Previous Tab',
      bookmark: 'Bookmark Current Page',
      googleAi: 'Search with Google AI'
    }
  },
  nativeMenus: {
    tab: {
      closeTab: 'Close Tab',
      unpinEssential: 'Unpin from Top',
      pinEssential: 'Pin to Top',
      siteTransparency: 'Site Background Transparency',
      siteAdblock: 'Ad Blocker on This Site',
      sleepTab: 'Sleep Tab',
      copyUrl: 'Copy Address',
      duplicateTab: 'Duplicate Tab',
      unmuteTab: 'Unmute Tab',
      muteTab: 'Mute Tab',
      closeOtherTabs: 'Close Other Tabs',
      closeTabsBelow: 'Close Tabs Below',
      recentlyClosed: 'Recently Closed Tabs',
      reopenClosedTab: 'Reopen Closed Tab'
    },
    essential: {
      open: 'Open',
      unpin: 'Unpin from Top'
    },
    dialogs: {
      exportBookmarksTitle: 'Export Bookmarks as HTML',
      importBookmarksTitle: 'Import Bookmarks from HTML',
      htmlBookmarksFilter: 'HTML Bookmarks',
      exportBackupTitle: 'Export Aphrodite Local Settings Backup',
      importBackupTitle: 'Import Aphrodite Local Settings Backup',
      backupFilter: 'Aphrodite Backup JSON'
    }
  }
};

export const UI_COPY: Record<ResolvedLanguage, UiCopy> = {
  ko: KO_COPY,
  en: EN_COPY
};

export function getUiCopy(lang: ResolvedLanguage): UiCopy {
  return UI_COPY[lang];
}
