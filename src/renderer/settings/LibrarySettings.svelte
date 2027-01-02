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
  import { getUiCopy } from '@shared/i18n';
  import type {
    BookmarkItem,
    BrowserSnapshot,
    HistoryEntry,
    HistoryRange
  } from '@shared/types/settings';
  import { extractDisplayDomain, getHostname } from '@shared/utils/url';
  import FaviconBadge from '../components/FaviconBadge.svelte';
  import GlassSelect from '../components/GlassSelect.svelte';

  let { snapshot }: { snapshot: BrowserSnapshot } = $props();

  const lang = $derived(snapshot.resolvedLanguage ?? 'ko');
  const copy = $derived(getUiCopy(lang));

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

  const HISTORY_RANGE_OPTIONS = $derived<Array<{ value: HistoryRange; label: string }>>([
    { value: 'hour', label: copy.library.historyRanges.hour },
    { value: 'day', label: copy.library.historyRanges.day },
    { value: 'week', label: copy.library.historyRanges.week },
    { value: 'month', label: copy.library.historyRanges.month },
    { value: 'all', label: copy.library.historyRanges.all }
  ]);

  const rangeLabels = $derived(copy.library.historyRanges);

  const folderFilterOptions = $derived<Array<{ value: string; label: string }>>([
    { value: 'all', label: copy.library.allBookmarks },
    { value: 'root', label: copy.library.uncategorized },
    ...snapshot.bookmarkFolders.map((folder) => ({ value: folder.id, label: folder.name }))
  ]);

  const editorFolderOptions = $derived<Array<{ value: string | null; label: string }>>([
    { value: null, label: copy.library.uncategorized },
    ...snapshot.bookmarkFolders.map((folder) => ({ value: folder.id, label: folder.name }))
  ]);

  function folderName(folderId: string | null): string {
    if (!folderId) return copy.library.uncategorized;
    return snapshot.bookmarkFolders.find((folder) => folder.id === folderId)?.name ?? copy.library.uncategorized;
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
        const label =
          day.getTime() === today.getTime()
            ? (lang === 'en' ? 'Today' : '오늘')
            : day.getTime() === yesterday
              ? (lang === 'en' ? 'Yesterday' : '어제')
              : date.toLocaleDateString(copy.dateLocale, {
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
          ? (lang === 'en' ? 'Updated bookmark.' : '북마크를 수정했습니다.')
          : (lang === 'en' ? 'Added new bookmark.' : '새 북마크를 추가했습니다.')
        : (lang === 'en'
            ? 'Invalid URL or bookmark already exists.'
            : '주소가 올바르지 않거나 같은 주소의 북마크가 이미 있습니다.');
      if (ok) editorOpen = false;
    } catch {
      bookmarkStatus = lang === 'en' ? 'Could not complete action.' : '작업을 완료하지 못했습니다.';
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
        bookmarkStatus = lang === 'en' ? 'Folder created.' : '폴더를 추가했습니다.';
      }
    } catch {
      bookmarkStatus = lang === 'en' ? 'Could not complete action.' : '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function renameFolder(folderId: string): Promise<void> {
    if (!renameValue.trim()) return;
    const ok = await window.aphrodite.renameBookmarkFolder(folderId, renameValue);
    bookmarkStatus = ok
      ? (lang === 'en' ? 'Renamed folder.' : '폴더 이름을 변경했습니다.')
      : (lang === 'en' ? 'A folder with that name already exists.' : '같은 이름의 폴더가 이미 있습니다.');
    if (ok) renamingFolderId = null;
  }

  async function deleteFolder(folderId: string): Promise<void> {
    const folder = snapshot.bookmarkFolders.find((item) => item.id === folderId);
    if (!folder) return;
    if (!window.confirm(copy.library.confirmDeleteFolder(folder.name))) return;
    await window.aphrodite.removeBookmarkFolder(folderId);
    if (folderFilter === folderId) folderFilter = 'all';
    if (draftFolderId === folderId) draftFolderId = null;
  }

  async function importBookmarks(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const added = await window.aphrodite.importBookmarksHtml();
      bookmarkStatus =
        added > 0
          ? (lang === 'en' ? `Imported ${added} bookmarks.` : `북마크 ${added}개를 가져왔습니다.`)
          : (lang === 'en' ? 'No new bookmarks to import.' : '가져올 새 북마크가 없습니다.');
    } catch {
      bookmarkStatus = lang === 'en' ? 'Could not complete action.' : '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function exportBookmarks(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const ok = await window.aphrodite.exportBookmarksHtml();
      if (ok) {
        bookmarkStatus =
          lang === 'en'
            ? 'Exported bookmarks to HTML.'
            : '폴더 구조를 포함한 HTML 파일로 내보냈습니다.';
      }
    } catch {
      bookmarkStatus = lang === 'en' ? 'Could not complete action.' : '작업을 완료하지 못했습니다.';
    } finally {
      busy = false;
    }
  }

  async function clearSelectedHistory(): Promise<void> {
    if (snapshot.history.length === 0) return;
    if (!window.confirm(copy.library.confirmClearHistory(rangeLabels[historyRange]))) return;
    await window.aphrodite.clearHistory(historyRange);
    historyStatus =
      lang === 'en'
        ? `Cleared history for ${rangeLabels[historyRange]}.`
        : `${rangeLabels[historyRange]}의 방문 기록을 삭제했습니다.`;
  }

  async function removeHistorySite(url: string): Promise<void> {
    const host = getHostname(url);
    if (!host) return;
    await window.aphrodite.removeHistoryByHost(host);
    historyStatus =
      lang === 'en'
        ? `Cleared history for ${host}.`
        : `${host} 사이트의 방문 기록을 삭제했습니다.`;
  }
</script>

<div class="sp-stack library-settings">
  <div class="sp-tabs" role="tablist" aria-label={lang === 'en' ? 'Library Category' : '라이브러리 종류'}>
    <button
      type="button"
      class="sp-tab tabular-nums"
      class:active={activeTab === 'bookmarks'}
      role="tab"
      aria-selected={activeTab === 'bookmarks'}
      onclick={() => (activeTab = 'bookmarks')}
    >
      {copy.library.bookmarksTab} {snapshot.bookmarks.length}
    </button>
    <button
      type="button"
      class="sp-tab tabular-nums"
      class:active={activeTab === 'history'}
      role="tab"
      aria-selected={activeTab === 'history'}
      onclick={() => (activeTab = 'history')}
    >
      {copy.library.historyTab} {snapshot.history.length}
    </button>
  </div>

  {#if activeTab === 'bookmarks'}
    <section class="sp-group">
      <div class="sp-row wrap">
        <input
          class="sp-input grow"
          bind:value={bookmarkQuery}
          type="search"
          placeholder={copy.library.searchBookmarksPlaceholder}
          aria-label={copy.library.searchBookmarksPlaceholder}
        />
        <div class="sp-actions">
          <div class="select-box">
            <GlassSelect
              options={folderFilterOptions}
              value={folderFilter}
              placeholder={copy.common.selectPlaceholder}
              ariaLabel={lang === 'en' ? 'Bookmark folder filter' : '북마크 폴더 필터'}
              onchange={(val) => (folderFilter = val)}
            />
          </div>
          <button type="button" class="sp-btn primary" onclick={openNewBookmark}>
            <Plus size={13} strokeWidth={2} /> {copy.library.addBookmark}
          </button>
        </div>
      </div>

      <div class="sp-row wrap toolbar-sub">
        <div class="sp-actions">
          <button
            type="button"
            class="sp-btn"
            class:accent-soft={foldersOpen}
            onclick={() => (foldersOpen = !foldersOpen)}
          >
            <Folder size={13} strokeWidth={1.8} /> {lang === 'en' ? 'Folders' : '폴더 관리'} ({snapshot.bookmarkFolders.length})
          </button>
        </div>
        <div class="sp-actions">
          <button type="button" class="sp-btn" disabled={busy} onclick={importBookmarks}>
            <Upload size={13} strokeWidth={1.8} /> {copy.library.importHtml}
          </button>
          <button
            type="button"
            class="sp-btn"
            disabled={busy || snapshot.bookmarks.length === 0}
            onclick={exportBookmarks}
          >
            <Download size={13} strokeWidth={1.8} /> {copy.library.exportHtml}
          </button>
        </div>
      </div>

      {#if bookmarkStatus}
        <div class="group-status" aria-live="polite">{bookmarkStatus}</div>
      {/if}
    </section>

    {#if foldersOpen}
      <div class="sp-section-title">{lang === 'en' ? 'Folders' : '폴더 관리'}</div>
      <section class="sp-group">
        <div class="sp-row">
          <div class="sp-copy">
            <div class="sp-title">{lang === 'en' ? 'Bookmark Folders' : '북마크 폴더'}</div>
            <div class="sp-desc">
              {lang === 'en'
                ? 'Deleting a folder moves its bookmarks to the uncategorized list.'
                : '폴더를 삭제해도 안의 북마크는 기본 목록으로 유지됩니다.'}
            </div>
          </div>
          <button
            type="button"
            class="sp-icon-btn"
            aria-label={copy.common.close}
            onclick={() => (foldersOpen = false)}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
        </div>

        <div class="sp-row">
          <input
            class="sp-input grow"
            bind:value={newFolderName}
            placeholder={copy.library.newFolderPlaceholder}
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void createFolder();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                newFolderName = '';
              }
            }}
          />
          <button
            type="button"
            class="sp-btn primary"
            disabled={!newFolderName.trim()}
            onclick={createFolder}
          >
            <FolderPlus size={13} strokeWidth={1.8} /> {copy.library.createFolder}
          </button>
        </div>

        {#if snapshot.bookmarkFolders.length > 0}
          <div class="flush-list">
            {#each snapshot.bookmarkFolders as folder (folder.id)}
              <div class="flush-row">
                {#if renamingFolderId === folder.id}
                  <input
                    class="sp-input grow"
                    bind:value={renameValue}
                    aria-label={lang === 'en' ? 'New folder name' : '폴더 새 이름'}
                    onkeydown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void renameFolder(folder.id);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        renamingFolderId = null;
                      }
                    }}
                  />
                  <div class="sp-actions">
                    <button type="button" class="sp-btn primary" onclick={() => renameFolder(folder.id)}>
                      {copy.common.save}
                    </button>
                    <button
                      type="button"
                      class="sp-icon-btn"
                      aria-label={copy.common.cancel}
                      onclick={() => (renamingFolderId = null)}
                    >
                      <X size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                {:else}
                  <div class="sp-list-main">
                    <span class="row-icon" aria-hidden="true">
                      <Folder size={14} strokeWidth={1.75} />
                    </span>
                    <div class="sp-list-copy">
                      <div class="sp-title">{folder.name}</div>
                      <div class="sp-desc tabular-nums">
                        {lang === 'en'
                          ? `${snapshot.bookmarks.filter((bookmark) => bookmark.folderId === folder.id).length} bookmarks`
                          : `북마크 ${snapshot.bookmarks.filter((bookmark) => bookmark.folderId === folder.id).length}개`}
                      </div>
                    </div>
                  </div>
                  <div class="sp-actions">
                    <button
                      type="button"
                      class="sp-icon-btn"
                      title={copy.common.edit}
                      aria-label={`${folder.name} ${copy.common.edit}`}
                      onclick={() => {
                        renamingFolderId = folder.id;
                        renameValue = folder.name;
                      }}
                    >
                      <Pencil size={13} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      class="sp-icon-btn danger"
                      title={copy.common.delete}
                      aria-label={`${folder.name} ${copy.common.delete}`}
                      onclick={() => deleteFolder(folder.id)}
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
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
      <div class="sp-section-title">
        {editingBookmarkId
          ? (lang === 'en' ? 'Edit Bookmark' : '북마크 수정')
          : copy.library.addBookmark}
      </div>
      <section class="sp-group bookmark-editor">
        <div class="sp-row">
          <div class="sp-title">
            {editingBookmarkId
              ? (lang === 'en' ? 'Edit Bookmark' : '북마크 수정')
              : copy.library.addBookmark}
          </div>
          <button
            type="button"
            class="sp-icon-btn"
            aria-label={copy.common.close}
            onclick={() => (editorOpen = false)}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
        </div>

        <div class="editor-body">
          <div class="sp-form-grid">
            <label class="sp-field">
              <span>{lang === 'en' ? 'Title' : '이름'}</span>
              <input
                class="sp-input"
                bind:value={draftTitle}
                placeholder={copy.library.bookmarkTitlePlaceholder}
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void saveBookmark();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    editorOpen = false;
                  }
                }}
              />
            </label>
            <div class="sp-field">
              <span>{lang === 'en' ? 'Folder' : '폴더'}</span>
              <div class="full-select">
                <GlassSelect
                  options={editorFolderOptions}
                  value={draftFolderId}
                  placeholder={copy.common.selectPlaceholder}
                  ariaLabel={lang === 'en' ? 'Select bookmark folder' : '북마크 폴더 선택'}
                  onchange={(val) => (draftFolderId = val)}
                />
              </div>
            </div>
          </div>

          <label class="sp-field">
            <span>{lang === 'en' ? 'URL' : '주소'}</span>
            <input
              class="sp-input"
              bind:value={draftUrl}
              placeholder={copy.library.bookmarkUrlPlaceholder}
              spellcheck="false"
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void saveBookmark();
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  editorOpen = false;
                }
              }}
            />
          </label>

          <div class="sp-actions editor-actions">
            <button type="button" class="sp-btn" onclick={() => (editorOpen = false)}>
              {copy.common.cancel}
            </button>
            <button
              type="button"
              class="sp-btn primary"
              disabled={busy || !draftUrl.trim()}
              onclick={saveBookmark}
            >
              {editingBookmarkId ? copy.common.save : copy.library.addBookmark}
            </button>
          </div>
        </div>
      </section>
    {/if}

    <div class="sp-section-title">{lang === 'en' ? 'Saved Bookmarks' : '저장된 북마크'}</div>
    <section class="sp-group">
      <div class="sp-row">
        <div class="sp-title tabular-nums">
          {lang === 'en' ? `${filteredBookmarks.length} bookmarks` : `북마크 ${filteredBookmarks.length}개`}
        </div>
        <div class="sp-desc">
          {lang === 'en' ? 'Use up/down arrows to reorder.' : '위·아래 버튼으로 순서를 바꿀 수 있습니다.'}
        </div>
      </div>

      {#if filteredBookmarks.length === 0}
        <div class="group-empty">
          {snapshot.bookmarks.length === 0 ? copy.library.emptyBookmarks : copy.common.noResults}
        </div>
      {:else}
        <div class="flush-list">
          {#each filteredBookmarks as bookmark, index (bookmark.id)}
            <div class="flush-row">
              <div class="sp-list-main">
                <FaviconBadge src={bookmark.favicon} url={bookmark.url} title={bookmark.title} size={16} />
                <button
                  type="button"
                  class="sp-link"
                  title={bookmark.url}
                  onclick={() => window.aphrodite.createTab(bookmark.url)}
                >
                  <div class="sp-list-copy">
                    <div class="sp-title">{bookmark.title}</div>
                    <div class="sp-desc">{bookmark.url}</div>
                  </div>
                </button>
                {#if bookmark.folderId}
                  <span class="sp-badge">{folderName(bookmark.folderId)}</span>
                {/if}
              </div>
              <div class="sp-actions">
                <button
                  type="button"
                  class="sp-icon-btn"
                  disabled={index === 0}
                  title={lang === 'en' ? 'Move up' : '위로 이동'}
                  aria-label={`${bookmark.title} ${lang === 'en' ? 'move up' : '위로 이동'}`}
                  onclick={() => moveVisibleBookmark(bookmark.id, -1)}
                >
                  <ArrowUp size={13} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  class="sp-icon-btn"
                  disabled={index === filteredBookmarks.length - 1}
                  title={lang === 'en' ? 'Move down' : '아래로 이동'}
                  aria-label={`${bookmark.title} ${lang === 'en' ? 'move down' : '아래로 이동'}`}
                  onclick={() => moveVisibleBookmark(bookmark.id, 1)}
                >
                  <ArrowDown size={13} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  class="sp-icon-btn"
                  title={copy.common.edit}
                  aria-label={`${bookmark.title} ${copy.common.edit}`}
                  onclick={() => openBookmarkEditor(bookmark)}
                >
                  <Pencil size={13} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  class="sp-icon-btn danger"
                  title={copy.common.delete}
                  aria-label={`${bookmark.title} ${copy.common.delete}`}
                  onclick={() => window.aphrodite.removeBookmark(bookmark.id)}
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {:else}
    <section class="sp-group">
      <div class="sp-row wrap">
        <input
          class="sp-input grow"
          bind:value={historyQuery}
          type="search"
          placeholder={copy.library.searchHistoryPlaceholder}
          aria-label={copy.library.searchHistoryPlaceholder}
        />
        <div class="sp-actions">
          <div class="select-box">
            <GlassSelect
              options={HISTORY_RANGE_OPTIONS}
              value={historyRange}
              placeholder={copy.common.selectPlaceholder}
              ariaLabel={lang === 'en' ? 'History range to clear' : '삭제할 기록 기간'}
              onchange={(val) => (historyRange = val)}
            />
          </div>
          <button
            type="button"
            class="sp-btn danger"
            disabled={snapshot.history.length === 0}
            onclick={clearSelectedHistory}
          >
            <Trash2 size={13} strokeWidth={1.8} /> {copy.library.clearHistoryButton}
          </button>
        </div>
      </div>

      <div class="group-footnote no-top-border">
        {lang === 'en'
          ? 'Shows visits grouped by date without duplicating entries when titles or favicons change.'
          : '각 방문을 날짜별로 보여줍니다. 제목이나 파비콘이 바뀌어도 방문 횟수가 중복 기록되지 않습니다.'}
      </div>
      {#if historyStatus}
        <div class="group-status" aria-live="polite">{historyStatus}</div>
      {/if}
    </section>

    <div class="sp-section-title">{copy.library.historyTab}</div>
    <section class="sp-group">
      <div class="sp-row">
        <div class="sp-title tabular-nums">
          {lang === 'en' ? `${filteredHistory.length} visits` : `방문 기록 ${filteredHistory.length}개`}
        </div>
        <div class="sp-desc">
          {lang === 'en' ? 'You can also clear all history for a site.' : '사이트별로 한 번에 삭제할 수도 있습니다.'}
        </div>
      </div>

      {#if historyGroups.length === 0}
        <div class="group-empty">
          {historyQuery ? copy.common.noResults : copy.library.emptyHistory}
        </div>
      {:else}
        {#each historyGroups as group (group.key)}
          <div class="date-band tabular-nums">{group.label}</div>
          <div class="flush-list">
            {#each group.items as entry (entry.id)}
              <div class="flush-row">
                <div class="sp-list-main">
                  <FaviconBadge src={entry.favicon} url={entry.url} title={entry.title} size={16} />
                  <button
                    type="button"
                    class="sp-link"
                    title={entry.url}
                    onclick={() => window.aphrodite.createTab(entry.url)}
                  >
                    <div class="sp-list-copy">
                      <div class="sp-title">{entry.title}</div>
                      <div class="sp-desc tabular-nums">
                        {extractDisplayDomain(entry.url).domain} · {new Date(entry.visitedAt).toLocaleTimeString(copy.dateLocale, {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit'
                        })}
                      </div>
                    </div>
                  </button>
                </div>
                <div class="sp-actions">
                  <button
                    type="button"
                    class="sp-btn"
                    title={lang === 'en' ? 'Clear all history for this site' : '이 사이트의 모든 기록 삭제'}
                    onclick={() => void removeHistorySite(entry.url)}
                  >
                    {lang === 'en' ? 'Clear Site' : '사이트 삭제'}
                  </button>
                  <button
                    type="button"
                    class="sp-icon-btn danger"
                    title={copy.common.delete}
                    aria-label={`${entry.title} ${copy.common.delete}`}
                    onclick={() => window.aphrodite.removeHistoryItem(entry.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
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
  .toolbar-sub {
    background: transparent;
  }

  .select-box {
    flex-shrink: 0;
  }

  .full-select :global(.glass-select-trigger) {
    width: 100%;
  }

  .bookmark-editor {
    background: var(--group-bg);
  }

  .editor-body {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .editor-actions {
    justify-content: flex-end;
    padding-top: 2px;
  }

  .flush-list {
    display: flex;
    flex-direction: column;
  }

  .flush-row {
    min-width: 0;
    padding: 9px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    transition: background 110ms var(--ease-apple);
  }

  .flush-row + .flush-row {
    border-top: 1px solid var(--row-divider);
  }

  .flush-row:hover {
    background: var(--fill-2);
  }

  .row-icon {
    color: var(--ink-3);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .date-band {
    padding: 7px 14px;
    border-bottom: 1px solid var(--row-divider);
    background: var(--modal-sidebar-bg);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 600;
  }

  .flush-list + .date-band {
    border-top: 1px solid var(--row-divider);
  }

  .group-empty {
    padding: 18px 14px;
    color: var(--ink-3);
    font-size: 12px;
    text-align: center;
  }

  .group-footnote,
  .group-status {
    padding: 9px 14px;
    border-top: 1px solid var(--row-divider);
    color: var(--ink-2);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .group-footnote.no-top-border {
    border-top: none;
  }

  .group-status {
    color: var(--accent);
  }

  @media (max-width: 680px) {
    .flush-row {
      flex-wrap: wrap;
      align-items: flex-start;
    }

    .flush-row > .sp-actions {
      width: 100%;
      justify-content: flex-end;
    }
  }
</style>
