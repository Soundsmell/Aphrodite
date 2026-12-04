<script lang="ts">
  import {
    ArrowDown,
    ArrowUp,
    Download,
    Folder,
    FolderPlus,
    Pencil,
    Plus,
    Trash2,
    Upload,
    X
  } from 'lucide-svelte';
  import type {
    BookmarkItem,
    BrowserSnapshot,
    HistoryEntry,
    HistoryRange
  } from '@shared/types/settings';
  import { extractDisplayDomain, getHostname } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  let activeTab = $state<'bookmarks' | 'history'>('bookmarks');
  let bookmarkQuery = $state('');
  let historyQuery = $state('');
  let folderFilter = $state('all');
  let busy = $state(false);
  let bookmarkStatus = $state('');
  let historyStatus = $state('');

  let editorOpen = $state(false);
  let editingBookmarkId = $state<string | null>(null);
  let draftTitle = $state('');
  let draftUrl = $state('');
  let draftFolderId = $state<string | null>(null);

  let foldersOpen = $state(false);
  let newFolderName = $state('');
  let renamingFolderId = $state<string | null>(null);
  let renameValue = $state('');
  let historyRange = $state<HistoryRange>('all');

  const rangeLabels: Record<HistoryRange, string> = {
    hour: '지난 1시간',
    day: '지난 24시간',
    week: '지난 7일',
    month: '지난 30일',
    all: '전체 기간'
  };

  function folderName(folderId: string | null): string {
    if (!folderId) return '북마크';
    return snapshot.bookmarkFolders.find((folder) => folder.id === folderId)?.name ?? '북마크';
  }

  const filteredBookmarks = $derived.by(() => {
    const query = bookmarkQuery.trim().toLowerCase();
    return snapshot.bookmarks.filter((bookmark) => {
      if (folderFilter === 'root' && bookmark.folderId !== null) return false;
      if (folderFilter !== 'all' && folderFilter !== 'root' && bookmark.folderId !== folderFilter) {
        return false;
      }
      if (!query) return true;
      return (
        bookmark.title.toLowerCase().includes(query) ||
        bookmark.url.toLowerCase().includes(query) ||
        folderName(bookmark.folderId).toLowerCase().includes(query)
      );
    });
  });

  const filteredHistory = $derived.by(() => {
    const query = historyQuery.trim().toLowerCase();
    if (!query) return snapshot.history;
    return snapshot.history.filter(
      (entry) =>
        entry.title.toLowerCase().includes(query) || entry.url.toLowerCase().includes(query)
    );
  });

  const historyGroups = $derived.by(() => {
    const groups: Array<{ key: string; label: string; items: HistoryEntry[] }> = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = today.getTime() - 24 * 60 * 60 * 1000;
    for (const entry of filteredHistory) {
      const date = new Date(entry.visitedAt);
      const day = new Date(date);
      day.setHours(0, 0, 0, 0);
      const key = day.toISOString();
      let group = groups.find((item) => item.key === key);
      if (!group) {
        const label = day.getTime() === today.getTime()
          ? '오늘'
          : day.getTime() === yesterday
            ? '어제'
            : date.toLocaleDateString('ko-KR', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                weekday: 'short'
              });
        group = { key, label, items: [] };
        groups.push(group);
      }
      group.items.push(entry);
    }
    return groups;
  });

  function openNewBookmark(): void {
    editingBookmarkId = null;
    draftTitle = '';
    draftUrl = '';
    draftFolderId = folderFilter !== 'all' && folderFilter !== 'root' ? folderFilter : null;
    editorOpen = true;
  }

  function openBookmarkEditor(bookmark: BookmarkItem): void {
    editingBookmarkId = bookmark.id;
    draftTitle = bookmark.title;
    draftUrl = bookmark.url;
    draftFolderId = bookmark.folderId;
    editorOpen = true;
  }

  async function saveBookmark(): Promise<void> {
    if (busy || !draftUrl.trim()) return;
    busy = true;
    try {
      const draft = {
        title: draftTitle.trim(),
        url: draftUrl.trim(),
        folderId: draftFolderId
      };
      const ok = editingBookmarkId
        ? await window.aphrodite.updateBookmark(editingBookmarkId, draft)
        : await window.aphrodite.addBookmark(draft);
      bookmarkStatus = ok
        ? editingBookmarkId
          ? '북마크를 수정했습니다.'
          : '새 북마크를 추가했습니다.'
        : '주소가 올바르지 않거나 같은 주소의 북마크가 이미 있습니다.';
      if (ok) editorOpen = false;
    } catch {
      bookmarkStatus = '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function moveVisibleBookmark(bookmarkId: string, delta: number): Promise<void> {
    const visibleIndex = filteredBookmarks.findIndex((bookmark) => bookmark.id === bookmarkId);
    const target = filteredBookmarks[visibleIndex + delta];
    if (!target) return;
    const targetIndex = snapshot.bookmarks.findIndex((bookmark) => bookmark.id === target.id);
    if (targetIndex >= 0) await window.aphrodite.moveBookmark(bookmarkId, targetIndex);
  }

  async function createFolder(): Promise<void> {
    if (!newFolderName.trim() || busy) return;
    busy = true;
    try {
      const folderId = await window.aphrodite.createBookmarkFolder(newFolderName);
      if (folderId) {
        newFolderName = '';
        draftFolderId = folderId;
        bookmarkStatus = '폴더를 추가했습니다.';
      }
    } catch {
      bookmarkStatus = '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function renameFolder(folderId: string): Promise<void> {
    if (!renameValue.trim()) return;
    const ok = await window.aphrodite.renameBookmarkFolder(folderId, renameValue);
    bookmarkStatus = ok ? '폴더 이름을 변경했습니다.' : '같은 이름의 폴더가 이미 있습니다.';
    if (ok) renamingFolderId = null;
  }

  async function deleteFolder(folderId: string): Promise<void> {
    const folder = snapshot.bookmarkFolders.find((item) => item.id === folderId);
    if (!folder) return;
    if (!window.confirm(`“${folder.name}” 폴더를 삭제할까요?\n안의 북마크는 기본 북마크 목록으로 이동합니다.`)) return;
    await window.aphrodite.removeBookmarkFolder(folderId);
    if (folderFilter === folderId) folderFilter = 'all';
    if (draftFolderId === folderId) draftFolderId = null;
  }

  async function importBookmarks(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const added = await window.aphrodite.importBookmarksHtml();
      bookmarkStatus = added > 0 ? `북마크 ${added}개를 가져왔습니다.` : '가져올 새 북마크가 없습니다.';
    } catch {
      bookmarkStatus = '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function exportBookmarks(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const ok = await window.aphrodite.exportBookmarksHtml();
      if (ok) bookmarkStatus = '폴더 구조를 포함한 HTML 파일로 내보냈습니다.';
    } catch {
      bookmarkStatus = '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function clearSelectedHistory(): Promise<void> {
    if (snapshot.history.length === 0) return;
    if (!window.confirm(`${rangeLabels[historyRange]}의 방문 기록을 삭제할까요?`)) return;
    await window.aphrodite.clearHistory(historyRange);
    historyStatus = `${rangeLabels[historyRange]}의 방문 기록을 삭제했습니다.`;
  }

  async function removeHistorySite(url: string): Promise<void> {
    const host = getHostname(url);
    if (!host) return;
    await window.aphrodite.removeHistoryByHost(host);
    historyStatus = `${host} 사이트의 방문 기록을 삭제했습니다.`;
  }
</script>

<div class="sp-stack library-settings">
  <div class="sp-tabs" role="tablist" aria-label="라이브러리 종류">
    <button
      class="sp-tab"
      class:active={activeTab === 'bookmarks'}
      role="tab"
      aria-selected={activeTab === 'bookmarks'}
      onclick={() => (activeTab = 'bookmarks')}
    >
      북마크 {snapshot.bookmarks.length}
    </button>
    <button
      class="sp-tab"
      class:active={activeTab === 'history'}
      role="tab"
      aria-selected={activeTab === 'history'}
      onclick={() => (activeTab = 'history')}
    >
      방문 기록 {snapshot.history.length}
    </button>
  </div>

  {#if activeTab === 'bookmarks'}
    <section class="sp-card">
      <div class="sp-row wrap">
        <input
          class="sp-input grow"
          bind:value={bookmarkQuery}
          type="search"
          placeholder="제목, 주소 또는 폴더 검색"
          aria-label="북마크 검색"
        />
        <div class="sp-actions">
          <select class="sp-select" bind:value={folderFilter} aria-label="북마크 폴더 필터">
            <option value="all">모든 북마크</option>
            <option value="root">기본 북마크</option>
            {#each snapshot.bookmarkFolders as folder (folder.id)}
              <option value={folder.id}>{folder.name}</option>
            {/each}
          </select>
          <button class="sp-btn primary" onclick={openNewBookmark}>
            <Plus size={13} /> 새 북마크
          </button>
        </div>
      </div>
      <div class="sp-row wrap">
        <div class="sp-actions">
          <button class="sp-btn" onclick={() => (foldersOpen = !foldersOpen)}>
            <Folder size={13} /> 폴더 관리 ({snapshot.bookmarkFolders.length})
          </button>
        </div>
        <div class="sp-actions">
          <button class="sp-btn" disabled={busy} onclick={importBookmarks}>
            <Upload size={13} /> HTML 가져오기
          </button>
          <button class="sp-btn" disabled={busy || snapshot.bookmarks.length === 0} onclick={exportBookmarks}>
            <Download size={13} /> HTML 내보내기
          </button>
        </div>
      </div>
      <div class="sp-status" aria-live="polite">{bookmarkStatus}</div>
    </section>

    {#if foldersOpen}
      <section class="sp-card">
        <div class="sp-copy">
          <div class="sp-title">북마크 폴더</div>
          <div class="sp-desc">폴더를 삭제해도 안의 북마크는 유지됩니다.</div>
        </div>
        <div class="sp-row">
          <input
            class="sp-input grow"
            bind:value={newFolderName}
            placeholder="새 폴더 이름"
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void createFolder();
              } else if (e.key === 'Escape') {
                newFolderName = '';
              }
            }}
          />
          <button class="sp-btn primary" disabled={!newFolderName.trim()} onclick={createFolder}>
            <FolderPlus size={13} /> 폴더 추가
          </button>
        </div>
        {#if snapshot.bookmarkFolders.length > 0}
          <div class="sp-list">
            {#each snapshot.bookmarkFolders as folder (folder.id)}
              <div class="sp-list-row">
                {#if renamingFolderId === folder.id}
                  <input
                    class="sp-input grow"
                    bind:value={renameValue}
                    aria-label="폴더 새 이름"
                    onkeydown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void renameFolder(folder.id);
                      } else if (e.key === 'Escape') {
                        renamingFolderId = null;
                      }
                    }}
                  />
                  <div class="sp-actions">
                    <button class="sp-btn primary" onclick={() => renameFolder(folder.id)}>저장</button>
                    <button class="sp-icon-btn" aria-label="이름 변경 취소" onclick={() => (renamingFolderId = null)}>
                      <X size={13} />
                    </button>
                  </div>
                {:else}
                  <div class="sp-list-main">
                    <Folder size={15} />
                    <div class="sp-list-copy">
                      <div class="sp-title">{folder.name}</div>
                      <div class="sp-desc">
                        북마크 {snapshot.bookmarks.filter((bookmark) => bookmark.folderId === folder.id).length}개
                      </div>
                    </div>
                  </div>
                  <div class="sp-actions">
                    <button
                      class="sp-icon-btn"
                      title="이름 변경"
                      aria-label={`${folder.name} 이름 변경`}
                      onclick={() => {
                        renamingFolderId = folder.id;
                        renameValue = folder.name;
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      class="sp-icon-btn"
                      title="폴더 삭제"
                      aria-label={`${folder.name} 삭제`}
                      onclick={() => deleteFolder(folder.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if editorOpen}
      <section class="sp-card bookmark-editor">
        <div class="sp-row">
          <div class="sp-title">{editingBookmarkId ? '북마크 수정' : '새 북마크'}</div>
          <button class="sp-icon-btn" aria-label="편집 닫기" onclick={() => (editorOpen = false)}>
            <X size={14} />
          </button>
        </div>
        <div class="sp-form-grid">
          <label class="sp-field">
            <span>이름</span>
            <input
              class="sp-input"
              bind:value={draftTitle}
              placeholder="북마크 이름"
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void saveBookmark();
                } else if (e.key === 'Escape') {
                  editorOpen = false;
                }
              }}
            />
          </label>
          <label class="sp-field">
            <span>폴더</span>
            <select class="sp-select" bind:value={draftFolderId}>
              <option value={null}>기본 북마크</option>
              {#each snapshot.bookmarkFolders as folder (folder.id)}
                <option value={folder.id}>{folder.name}</option>
              {/each}
            </select>
          </label>
        </div>
        <label class="sp-field">
          <span>주소</span>
          <input
            class="sp-input"
            bind:value={draftUrl}
            placeholder="https://example.com"
            spellcheck="false"
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void saveBookmark();
              } else if (e.key === 'Escape') {
                editorOpen = false;
              }
            }}
          />
        </label>
        <div class="sp-actions editor-actions">
          <button class="sp-btn" onclick={() => (editorOpen = false)}>취소</button>
          <button class="sp-btn primary" disabled={busy || !draftUrl.trim()} onclick={saveBookmark}>
            {editingBookmarkId ? '변경 저장' : '북마크 추가'}
          </button>
        </div>
      </section>
    {/if}

    <section class="sp-card">
      <div class="sp-row">
        <div class="sp-title">북마크 {filteredBookmarks.length}개</div>
        <div class="sp-desc">위·아래 버튼으로 순서를 바꿀 수 있습니다.</div>
      </div>
      {#if filteredBookmarks.length === 0}
        <div class="sp-empty">
          {snapshot.bookmarks.length === 0 ? '저장된 북마크가 없습니다. 새 북마크를 추가하거나 Ctrl+D를 눌러 보세요.' : '검색 조건에 맞는 북마크가 없습니다.'}
        </div>
      {:else}
        <div class="sp-list">
          {#each filteredBookmarks as bookmark, index (bookmark.id)}
            <div class="sp-list-row">
              <div class="sp-list-main">
                <FaviconBadge src={bookmark.favicon} url={bookmark.url} title={bookmark.title} size={17} />
                <button class="sp-link" title={`${bookmark.url}을 새 탭에서 열기`} onclick={() => window.aphrodite.createTab(bookmark.url)}>
                  <div class="sp-list-copy">
                    <div class="sp-title">{bookmark.title}</div>
                    <div class="sp-desc">{bookmark.url}</div>
                  </div>
                </button>
                {#if bookmark.folderId}<span class="sp-badge">{folderName(bookmark.folderId)}</span>{/if}
              </div>
              <div class="sp-actions">
                <button class="sp-icon-btn" disabled={index === 0} title="위로 이동" aria-label={`${bookmark.title} 위로 이동`} onclick={() => moveVisibleBookmark(bookmark.id, -1)}>
                  <ArrowUp size={13} />
                </button>
                <button class="sp-icon-btn" disabled={index === filteredBookmarks.length - 1} title="아래로 이동" aria-label={`${bookmark.title} 아래로 이동`} onclick={() => moveVisibleBookmark(bookmark.id, 1)}>
                  <ArrowDown size={13} />
                </button>
                <button class="sp-icon-btn" title="수정" aria-label={`${bookmark.title} 수정`} onclick={() => openBookmarkEditor(bookmark)}>
                  <Pencil size={13} />
                </button>
                <button class="sp-icon-btn" title="삭제" aria-label={`${bookmark.title} 삭제`} onclick={() => window.aphrodite.removeBookmark(bookmark.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {:else}
    <section class="sp-card">
      <div class="sp-row wrap">
        <input class="sp-input grow" bind:value={historyQuery} type="search" placeholder="제목 또는 주소 검색" aria-label="방문 기록 검색" />
        <div class="sp-actions">
          <select class="sp-select" bind:value={historyRange} aria-label="삭제할 기록 기간">
            {#each Object.entries(rangeLabels) as [value, label] (value)}
              <option {value}>{label}</option>
            {/each}
          </select>
          <button class="sp-btn danger" disabled={snapshot.history.length === 0} onclick={clearSelectedHistory}>
            <Trash2 size={13} /> 기간별 삭제
          </button>
        </div>
      </div>
      <div class="sp-desc">각 방문을 날짜별로 보여줍니다. 제목이나 파비콘이 바뀌어도 방문 횟수가 중복 기록되지 않습니다.</div>
      <div class="sp-status" aria-live="polite">{historyStatus}</div>
    </section>

    <section class="sp-card">
      <div class="sp-row">
        <div class="sp-title">방문 기록 {filteredHistory.length}개</div>
        <div class="sp-desc">사이트별로 한 번에 삭제할 수도 있습니다.</div>
      </div>
      {#if historyGroups.length === 0}
        <div class="sp-empty">{historyQuery ? '검색 조건에 맞는 방문 기록이 없습니다.' : '방문 기록이 없습니다.'}</div>
      {:else}
        {#each historyGroups as group (group.key)}
          <div class="sp-date-heading">{group.label}</div>
          <div class="sp-list">
            {#each group.items as entry (entry.id)}
              <div class="sp-list-row">
                <div class="sp-list-main">
                  <FaviconBadge src={entry.favicon} url={entry.url} title={entry.title} size={17} />
                  <button class="sp-link" title={`${entry.url}을 새 탭에서 열기`} onclick={() => window.aphrodite.createTab(entry.url)}>
                    <div class="sp-list-copy">
                      <div class="sp-title">{entry.title}</div>
                      <div class="sp-desc">
                        {extractDisplayDomain(entry.url).domain} · {new Date(entry.visitedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </div>
                    </div>
                  </button>
                </div>
                <div class="sp-actions">
                  <button class="sp-btn" title="이 사이트의 모든 기록 삭제" onclick={() => void removeHistorySite(entry.url)}>
                    사이트 삭제
                  </button>
                  <button class="sp-icon-btn" title="이 기록만 삭제" aria-label={`${entry.title} 기록 삭제`} onclick={() => window.aphrodite.removeHistoryItem(entry.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            {/each}
          </div>
        {/each}
      {/if}
    </section>
  {/if}
</div>

<style>
  .sp-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
  }

  .sp-btn :global(svg),
  .sp-list-main > :global(svg) {
    display: block;
    flex-shrink: 0;
  }

  .sp-select {
    max-width: 190px;
  }

  .editor-actions {
    justify-content: flex-end;
  }

  .bookmark-editor {
    border-color: var(--ink-3);
  }
</style>
