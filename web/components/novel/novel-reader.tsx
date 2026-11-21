"use client"

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Link } from "next-view-transitions"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  LibraryBig,
  ListTree,
  Maximize2,
  Minimize2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { ContentFailure, NovelAccessGate, useNovelAccess } from "@/components/novel/novel-access"
import { ReaderTocPanel } from "@/components/novel/reader/reader-toc-panel"
import { ReaderSettingsPanel } from "@/components/novel/reader/reader-settings-panel"
import { Slider } from "@/components/ui/slider"
import { contentDate, type Chapter, type Novel, type TableOfContents } from "@/lib/athub/athub-client"
import {
  DEFAULT_READER_SETTINGS,
  READER_FONT_OPTIONS,
  chapterReadHref,
  countNonWhitespaceChars,
  findChapterMatches,
  groupTocByVolume,
  loadReaderSettings,
  loadReadingProgress,
  parseChapterLines,
  saveReaderSettings,
  saveReadingProgress,
  type ReaderSettings,
} from "@/lib/novel/reading"

type Props = {
  novelId: number
  volumeId: number
  chapterId: number
}

function renderHighlightedText(
  text: string,
  query: string,
  startOccurrence: number,
  activeOccurrence: number | null,
): { nodes: ReactNode; nextOccurrence: number } {
  const needle = query.trim()
  if (!needle) return { nodes: text, nextOccurrence: startOccurrence }
  const lowerText = text.toLowerCase()
  const lowerNeedle = needle.toLowerCase()
  const parts: ReactNode[] = []
  let cursor = 0
  let occ = startOccurrence
  let index = lowerText.indexOf(lowerNeedle, cursor)
  if (index === -1) return { nodes: text, nextOccurrence: startOccurrence }

  while (index !== -1) {
    if (index > cursor) parts.push(text.slice(cursor, index))
    const matchText = text.slice(index, index + needle.length)
    const isActive = activeOccurrence === occ
    parts.push(
      <mark key={`${index}-${occ}`} className="novel-reader-mark" data-active={isActive || undefined} data-match-occ={occ}>
        {matchText}
      </mark>,
    )
    occ++
    cursor = index + needle.length
    index = lowerText.indexOf(lowerNeedle, cursor)
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return { nodes: <Fragment>{parts}</Fragment>, nextOccurrence: occ }
}

/** Authenticated wrapper for the novel reading page. */
export function NovelReaderPage({ novelId, volumeId, chapterId }: Props) {
  return <div className="novel-demo novel-reader-root">
    <NovelAccessGate>
      <ReaderWorkspace key={novelId} novelId={novelId} volumeId={volumeId} chapterId={chapterId} />
    </NovelAccessGate>
  </div>
}

function ReaderWorkspace({ novelId, volumeId, chapterId }: Props) {
  const router = useRouter()
  const { request } = useNovelAccess()
  const shellRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollStageRef = useRef<HTMLDivElement>(null)
  const pagedViewportRef = useRef<HTMLDivElement>(null)
  const pagedTrackRef = useRef<HTMLDivElement>(null)
  const pendingLandingRef = useRef<"start" | "last">("start")
  const restoredChapterRef = useRef<number | null>(null)

  const [book, setBook] = useState<Novel | null>(null)
  const [toc, setToc] = useState<TableOfContents | null>(null)
  const [metaError, setMetaError] = useState("")
  const [metaRevision, setMetaRevision] = useState(0)

  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [chapterLoading, setChapterLoading] = useState(true)
  const [chapterError, setChapterError] = useState("")
  const [chapterRevision, setChapterRevision] = useState(0)

  const [tocOpen, setTocOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS)
  const [settingsHydrated, setSettingsHydrated] = useState(false)
  const [systemDark, setSystemDark] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [activeMatchOcc, setActiveMatchOcc] = useState<number | null>(null)

  const [scrollRatio, setScrollRatio] = useState(0)
  const [pageIndex, setPageIndex] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [pagedMetrics, setPagedMetrics] = useState({ colWidth: 680, colGap: 32, frameWidth: 680, stride: 712, height: 600 })

  useEffect(() => {
    setSettings(loadReaderSettings())
    setSettingsHydrated(true)
    if (window.innerWidth >= 1120) setTocOpen(true)
  }, [])

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const sync = () => {
      const root = document.documentElement
      setSystemDark(root.classList.contains("dark") || (!root.classList.contains("light") && media.matches))
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    media.addEventListener("change", sync)
    return () => {
      observer.disconnect()
      media.removeEventListener("change", sync)
    }
  }, [])

  useEffect(() => {
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", onFullscreen)
    return () => document.removeEventListener("fullscreenchange", onFullscreen)
  }, [])

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch }
      saveReaderSettings(next)
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_READER_SETTINGS)
    saveReaderSettings(DEFAULT_READER_SETTINGS)
  }, [])

  // Load book metadata and table of contents once per novelId.
  useEffect(() => {
    const controller = new AbortController()
    setMetaError("")
    Promise.all([
      request<Novel>(`/api/v5/novelinfo?id=${novelId}`, controller.signal),
      request<TableOfContents>(`/api/v5/toc?novelId=${novelId}`, controller.signal),
    ])
      .then(([novelData, tocData]) => {
        if (controller.signal.aborted) return
        setBook(novelData)
        setToc(tocData)
      })
      .catch(reason => {
        if (!controller.signal.aborted) setMetaError(reason instanceof Error ? reason.message : "作品目录加载失败。")
      })
    return () => controller.abort()
  }, [novelId, request, metaRevision])

  const { orderedVolumes, orderedChapters } = useMemo(
    () => groupTocByVolume(toc?.volumes || [], toc?.chapters || []),
    [toc],
  )
  const currentIndex = useMemo(
    () => orderedChapters.findIndex(item => item.id === chapterId),
    [orderedChapters, chapterId],
  )
  const currentSummary = currentIndex >= 0 ? orderedChapters[currentIndex] : null
  const prevChapter = currentIndex > 0 ? orderedChapters[currentIndex - 1] : null
  const nextChapter = currentIndex >= 0 && currentIndex < orderedChapters.length - 1 ? orderedChapters[currentIndex + 1] : null
  const currentVolume = currentSummary?.volumeId !== null && currentSummary?.volumeId !== undefined
    ? orderedVolumes.find(vol => vol.id === currentSummary.volumeId) ?? null
    : null

  // Keep the URL canonical when a user opens an outdated or mismatched volumeId segment.
  useEffect(() => {
    if (!toc || !currentSummary) return
    const expected = currentSummary.volumeId ?? 0
    if (expected !== volumeId) {
      router.replace(chapterReadHref(novelId, currentSummary.volumeId, currentSummary.id), { scroll: false })
    }
  }, [toc, currentSummary, volumeId, novelId, router])

  // Fetch the active chapter body on demand using its (novelId, order).
  useEffect(() => {
    if (!toc) return
    if (!currentSummary) {
      setChapter(null)
      setChapterLoading(false)
      setChapterError("")
      return
    }
    const controller = new AbortController()
    setChapterLoading(true)
    setChapterError("")
    request<Chapter>(`/api/v5/content?novelId=${novelId}&order=${currentSummary.order}`, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        setChapter(data)
        setChapterLoading(false)
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setChapterLoading(false)
          setChapterError(reason instanceof Error ? reason.message : "章节内容加载失败。")
        }
      })
    return () => controller.abort()
  }, [toc, currentSummary, novelId, request, chapterRevision])

  // Update document title and persist reading progress when a chapter loads.
  useEffect(() => {
    if (!book || !currentSummary) return
    document.title = `${currentSummary.title} - ${book.title} · atnexus`
  }, [book, currentSummary])

  useEffect(() => {
    if (!chapter || !currentSummary) return
    const existing = loadReadingProgress(novelId)
    const isSameSaved = existing?.chapterId === chapter.id
    const initialRatio = isSameSaved ? existing.scrollRatio : 0
    if (restoredChapterRef.current === null && isSameSaved && initialRatio > 0.02 && settings.mode === "scroll") {
      requestAnimationFrame(() => {
        const el = scrollStageRef.current
        if (!el) return
        const maxScroll = el.scrollHeight - el.clientHeight
        if (maxScroll > 0) el.scrollTop = Math.round(maxScroll * initialRatio)
      })
    } else if (settings.mode === "scroll" && scrollStageRef.current) {
      scrollStageRef.current.scrollTop = 0
      setScrollRatio(0)
    }
    restoredChapterRef.current = chapter.id
    saveReadingProgress(novelId, {
      chapterId: chapter.id,
      volumeId: chapter.volumeId,
      order: chapter.order,
      title: chapter.title,
      scrollRatio: initialRatio,
      updatedAt: Date.now(),
    })
  }, [chapter, currentSummary, novelId, settings.mode])

  const parsedLines = useMemo(() => (chapter ? parseChapterLines(chapter.content) : []), [chapter])
  const chapterWordCount = useMemo(() => (chapter ? countNonWhitespaceChars(chapter.content) : 0), [chapter])
  const tocSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    return orderedChapters.filter(item => item.title.toLowerCase().includes(q)).slice(0, 20)
  }, [orderedChapters, searchQuery])
  const contentSearchResults = useMemo(
    () => findChapterMatches(parsedLines, searchQuery, 30),
    [parsedLines, searchQuery],
  )

  // Measure and compute CSS multi-column page geometry in paged mode.
  const recomputePagedLayout = useCallback(() => {
    const viewport = pagedViewportRef.current
    if (!viewport) return
    const width = viewport.clientWidth
    const height = viewport.clientHeight
    if (width <= 0 || height <= 0) return

    const useDouble = settings.pageLayout === "double"
      ? width >= 720
      : settings.pageLayout === "auto"
        ? width >= 960
        : false
    const columns = useDouble ? 2 : 1
    const colGap = columns === 2 ? 48 : 28
    const usableWidth = columns === 2
      ? Math.min(width, Math.max(settings.contentWidth + 240, 960))
      : Math.min(width, settings.contentWidth)
    const colWidth = columns === 2
      ? Math.max(240, Math.floor((usableWidth - colGap) / 2))
      : Math.max(260, Math.floor(usableWidth))
    const frameWidth = columns === 2 ? colWidth * 2 + colGap : colWidth
    const stride = frameWidth + colGap

    setPagedMetrics(prev =>
      prev.colWidth === colWidth && prev.colGap === colGap && prev.frameWidth === frameWidth && prev.stride === stride && prev.height === height
        ? prev
        : { colWidth, colGap, frameWidth, stride, height },
    )
  }, [settings.contentWidth, settings.pageLayout])

  useLayoutEffect(() => {
    if (settings.mode !== "paged") return
    recomputePagedLayout()
    const viewport = pagedViewportRef.current
    if (!viewport) return
    const observer = new ResizeObserver(recomputePagedLayout)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [settings.mode, tocOpen, settingsOpen, recomputePagedLayout])

  useLayoutEffect(() => {
    if (settings.mode !== "paged" || chapterLoading || !chapter) return
    const track = pagedTrackRef.current
    if (!track) return
    const measure = () => {
      const nextTotal = Math.max(1, Math.ceil((track.scrollWidth + pagedMetrics.colGap - 2) / pagedMetrics.stride))
      setTotalPages(nextTotal)
      setPageIndex(prev => {
        if (pendingLandingRef.current === "last") {
          pendingLandingRef.current = "start"
          return Math.max(0, nextTotal - 1)
        }
        pendingLandingRef.current = "start"
        return Math.min(prev, nextTotal - 1)
      })
    }
    measure()
    let cancelled = false
    void document.fonts?.ready.then(() => { if (!cancelled) measure() })
    return () => { cancelled = true }
  }, [settings.mode, settings.font, settings.fontSize, settings.lineHeight, pagedMetrics, chapter, chapterLoading])

  // Reset page index to 0 when chapter changes unless jumping backward.
  useEffect(() => {
    if (pendingLandingRef.current !== "last") setPageIndex(0)
  }, [chapterId])

  const navigateToChapter = useCallback((target: typeof currentSummary, landing: "start" | "last" = "start") => {
    if (!target) return
    pendingLandingRef.current = landing
    router.push(chapterReadHref(novelId, target.volumeId, target.id))
  }, [novelId, router])

  const turnPage = useCallback((delta: number) => {
    if (delta > 0) {
      if (pageIndex < totalPages - 1) setPageIndex(pageIndex + 1)
      else if (nextChapter) navigateToChapter(nextChapter, "start")
    } else if (delta < 0) {
      if (pageIndex > 0) setPageIndex(pageIndex - 1)
      else if (prevChapter) navigateToChapter(prevChapter, "last")
    }
  }, [pageIndex, totalPages, nextChapter, prevChapter, navigateToChapter])

  // Persist scroll progress gently while scrolling.
  const scrollSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleScroll = useCallback(() => {
    const el = scrollStageRef.current
    if (!el || !chapter) return
    const maxScroll = el.scrollHeight - el.clientHeight
    const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 1
    setScrollRatio(ratio)
    if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current)
    scrollSaveTimer.current = setTimeout(() => {
      saveReadingProgress(novelId, {
        chapterId: chapter.id,
        volumeId: chapter.volumeId,
        order: chapter.order,
        title: chapter.title,
        scrollRatio: ratio,
        updatedAt: Date.now(),
      })
    }, 300)
  }, [chapter, novelId])

  useEffect(() => () => { if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current) }, [])

  // Scroll or turn page to a matched occurrence in the current chapter.
  const jumpToMatch = useCallback((occurrence: number) => {
    setActiveMatchOcc(occurrence)
    setSearchOpen(false)
    requestAnimationFrame(() => {
      const mark = shellRef.current?.querySelector<HTMLElement>(`[data-match-occ="${occurrence}"]`)
      if (!mark) return
      if (settings.mode === "scroll") {
        mark.scrollIntoView({ block: "center", behavior: "smooth" })
      } else {
        const track = pagedTrackRef.current
        if (!track) return
        const trackRect = track.getBoundingClientRect()
        const markRect = mark.getBoundingClientRect()
        const scale = trackRect.width / pagedMetrics.frameWidth || 1
        const unshiftedLeft = (markRect.left - trackRect.left) / scale
        const targetPage = Math.max(0, Math.min(totalPages - 1, Math.floor(unshiftedLeft / pagedMetrics.stride)))
        setPageIndex(targetPage)
      }
    })
  }, [settings.mode, pagedMetrics.stride, totalPages])

  // Keyboard shortcuts for chapter/page turns, TOC, settings, and search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault()
        setSearchOpen(true)
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
        return
      }
      if (event.key === "Escape") {
        if (searchOpen) { setSearchOpen(false); return }
        if (settingsOpen) { setSettingsOpen(false); return }
        if (tocOpen && window.innerWidth < 1120) { setTocOpen(false); return }
        return
      }
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return

      if (settings.mode === "paged") {
        if (event.key === "ArrowRight" || event.key === "PageDown" || (event.key === " " && !event.shiftKey)) {
          event.preventDefault()
          turnPage(1)
        } else if (event.key === "ArrowLeft" || event.key === "PageUp" || (event.key === " " && event.shiftKey)) {
          event.preventDefault()
          turnPage(-1)
        }
      } else {
        if (event.key === "ArrowLeft" || event.key === "[") {
          if (prevChapter) { event.preventDefault(); navigateToChapter(prevChapter) }
        } else if (event.key === "ArrowRight" || event.key === "]") {
          if (nextChapter) { event.preventDefault(); navigateToChapter(nextChapter) }
        }
      }
      if (event.key.toLowerCase() === "t" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        setTocOpen(v => !v)
      } else if (event.key.toLowerCase() === "s" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        setSettingsOpen(v => !v)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [settings.mode, searchOpen, settingsOpen, tocOpen, turnPage, prevChapter, nextChapter, navigateToChapter])

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await (shellRef.current ?? document.documentElement).requestFullscreen()
      else await document.exitFullscreen()
    } catch { /* Fullscreen may be blocked by browser policy. */ }
  }

  const resolvedTheme = settings.theme === "system" ? (systemDark ? "night" : "default") : settings.theme
  const activeFontFamily = READER_FONT_OPTIONS.find(f => f.id === settings.font)?.family ?? READER_FONT_OPTIONS[0].family

  const articleBody = useMemo(() => {
    if (!chapter) return null
    let runningOcc = 0
    return parsedLines.map(line => {
      if (line.blank) return <div key={line.index} className="novel-reader-blank" aria-hidden="true" />
      const { nodes, nextOccurrence } = renderHighlightedText(line.text, searchQuery, runningOcc, activeMatchOcc)
      runningOcc = nextOccurrence
      return <p key={line.index} data-line-index={line.index}>{nodes}</p>
    })
  }, [chapter, parsedLines, searchQuery, activeMatchOcc])

  if (metaError) {
    return <div className="novel-reader-empty-state">
      <ContentFailure message={metaError} retry={() => setMetaRevision(v => v + 1)} />
      <Link href={`/library/books/${novelId}`} className="novel-reader-back-pill">返回作品详情</Link>
    </div>
  }

  if (!book || !toc) {
    return <div className="novel-reader-empty-state" role="status">正在准备阅读环境…</div>
  }

  const missingChapter = !currentSummary
  const firstChapter = orderedChapters[0] ?? null

  return <div
    ref={shellRef}
    className="novel-reader-shell"
    data-reader-theme={settingsHydrated ? resolvedTheme : "default"}
  >
    {/* Top Reader Toolbar */}
    <header className="novel-reader-topbar">
      <div className="novel-reader-topbar-left">
        <Link href={`/library/books/${novelId}`} className="novel-reader-icon-btn" title="返回作品详情" aria-label="返回作品详情">
          <ArrowLeft aria-hidden="true" />
        </Link>
        <div className="novel-reader-book-meta">
          <Link href={`/library/books/${novelId}`} className="novel-reader-book-title" title={book.title}>
            {book.title}
          </Link>
          {currentSummary && <span className="novel-reader-chapter-crumb" title={currentSummary.title}>
            {currentVolume ? `${currentVolume.title} · ` : ""}{currentSummary.title}
          </span>}
        </div>
      </div>

      <div className="novel-reader-search-wrap">
        <div className="novel-reader-search-box">
          <Search aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={event => {
              setSearchQuery(event.target.value)
              setActiveMatchOcc(null)
              setSearchOpen(true)
            }}
            placeholder="在本章或目录中搜索"
            aria-label="在本章或目录中搜索"
          />
          {searchQuery ? <button
            type="button"
            className="novel-reader-search-clear"
            aria-label="清空搜索"
            onClick={() => { setSearchQuery(""); setActiveMatchOcc(null) }}
          >
            <X aria-hidden="true" />
          </button> : <kbd className="novel-reader-kbd">Ctrl F</kbd>}
        </div>

        {searchOpen && searchQuery.trim().length > 0 && <div className="novel-reader-search-popover" role="region" aria-label="搜索结果">
          <div className="novel-reader-search-section">
            <h3>本章正文匹配 ({contentSearchResults.length})</h3>
            {contentSearchResults.length === 0 ? <p className="novel-reader-search-empty">本章没有匹配文本</p>
              : <ul>
                {contentSearchResults.map(match => <li key={match.occurrence}>
                  <button type="button" onClick={() => jumpToMatch(match.occurrence)}>
                    <span>{match.preview}</span>
                  </button>
                </li>)}
              </ul>}
          </div>
          <div className="novel-reader-search-section">
            <h3>目录章节匹配 ({tocSearchResults.length})</h3>
            {tocSearchResults.length === 0 ? <p className="novel-reader-search-empty">目录没有匹配标题</p>
              : <ul>
                {tocSearchResults.map(item => <li key={item.id}>
                  <Link
                    href={chapterReadHref(novelId, item.volumeId, item.id)}
                    onClick={() => setSearchOpen(false)}
                  >
                    <span>{item.title}</span>
                    <em>#{item.order}</em>
                  </Link>
                </li>)}
              </ul>}
          </div>
        </div>}
      </div>

      <div className="novel-reader-topbar-actions">
        <button
          type="button"
          className="novel-reader-icon-btn"
          data-active={tocOpen || undefined}
          onClick={() => setTocOpen(v => !v)}
          title="章节目录 (T)"
          aria-label="章节目录"
          aria-expanded={tocOpen}
        >
          <ListTree aria-hidden="true" />
        </button>
        <button
          type="button"
          className="novel-reader-icon-btn"
          data-active={settingsOpen || undefined}
          onClick={() => setSettingsOpen(v => !v)}
          title="阅读设置 (S)"
          aria-label="阅读设置"
          aria-expanded={settingsOpen}
        >
          <SlidersHorizontal aria-hidden="true" />
        </button>
        <button
          type="button"
          className="novel-reader-icon-btn"
          data-active={fullscreen || undefined}
          onClick={() => { void toggleFullscreen() }}
          title={fullscreen ? "退出全屏" : "全屏阅读"}
          aria-label={fullscreen ? "退出全屏" : "全屏阅读"}
        >
          {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </button>
        <Link href="/library" className="novel-reader-icon-btn" title="返回小说库" aria-label="返回小说库">
          <LibraryBig aria-hidden="true" />
        </Link>
      </div>
    </header>

    {/* Search backdrop dismissal */}
    {searchOpen && <div className="novel-reader-search-backdrop" onClick={() => setSearchOpen(false)} aria-hidden="true" />}

    {/* Main 3-Column Body */}
    <div className="novel-reader-body">
      <ReaderTocPanel
        novelId={novelId}
        volumes={toc.volumes}
        chapters={toc.chapters}
        activeChapterId={chapterId}
        open={tocOpen}
        onClose={() => setTocOpen(false)}
        onSelectChapter={() => { if (window.innerWidth < 1120) setTocOpen(false) }}
      />

      {/* Mobile drawer scrim */}
      {(tocOpen || settingsOpen) && <div
        className="novel-reader-drawer-scrim"
        onClick={() => { setTocOpen(false); setSettingsOpen(false) }}
        aria-hidden="true"
      />}

      {/* Center Reading Stage */}
      <div className="novel-reader-stage">
        {missingChapter ? <div className="novel-reader-center-state">
          <BookOpen className="novel-reader-state-icon" aria-hidden="true" />
          <h2>没有找到这一章</h2>
          <p>该章节可能已被移动、删除，或不属于这部作品。</p>
          <div className="novel-reader-state-actions">
            <Link href={`/library/books/${novelId}`} className="novel-reader-btn-secondary">返回作品详情</Link>
            {firstChapter && <Link href={chapterReadHref(novelId, firstChapter.volumeId, firstChapter.id)} className="novel-reader-btn-primary">
              阅读第一章
            </Link>}
          </div>
        </div>
          : chapterError ? <div className="novel-reader-center-state">
            <ContentFailure message={chapterError} retry={() => setChapterRevision(v => v + 1)} />
          </div>
          : chapterLoading || !chapter ? <div className="novel-reader-center-state" role="status">
            正在加载章节正文…
          </div>
          : settings.mode === "scroll" ? <div ref={scrollStageRef} className="novel-reader-scroll-stage" onScroll={handleScroll}>
            <article
              className="novel-reader-article"
              style={{
                maxWidth: `${settings.contentWidth}px`,
                fontFamily: activeFontFamily,
                fontSize: `${settings.fontSize}px`,
                lineHeight: settings.lineHeight,
              }}
            >
              <header className="novel-reader-chapter-header">
                {currentVolume && <span className="novel-reader-volume-pill">{currentVolume.title}</span>}
                <h1>{chapter.title}</h1>
                <div className="novel-reader-chapter-stats">
                  <span>第 {currentIndex + 1} / {orderedChapters.length} 章</span>
                  <span>{chapterWordCount.toLocaleString()} 字</span>
                  <span>更新于 {contentDate(chapter.updatedAt)}</span>
                </div>
              </header>

              <div className="novel-reader-prose">{articleBody}</div>

              <nav className="novel-reader-chapter-nav" aria-label="章节切换">
                {prevChapter ? <button type="button" className="novel-reader-nav-card" onClick={() => navigateToChapter(prevChapter)}>
                  <ChevronLeft aria-hidden="true" />
                  <div>
                    <small>上一章</small>
                    <span>{prevChapter.title}</span>
                  </div>
                </button> : <span className="novel-reader-nav-placeholder">已是第一章</span>}

                <button type="button" className="novel-reader-nav-toc" onClick={() => setTocOpen(true)}>
                  <ListTree aria-hidden="true" />
                  <span>目录</span>
                </button>

                {nextChapter ? <button type="button" className="novel-reader-nav-card is-next" onClick={() => navigateToChapter(nextChapter)}>
                  <div>
                    <small>下一章</small>
                    <span>{nextChapter.title}</span>
                  </div>
                  <ChevronRight aria-hidden="true" />
                </button> : <span className="novel-reader-nav-placeholder">已是最新章</span>}
              </nav>
            </article>
          </div>
          : <div className="novel-reader-paged-stage">
            <button
              type="button"
              className="novel-reader-page-zone is-prev"
              aria-label="上一页"
              disabled={pageIndex === 0 && !prevChapter}
              onClick={() => turnPage(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </button>

            <div ref={pagedViewportRef} className="novel-reader-paged-viewport">
              <div
                className="novel-reader-paged-frame"
                style={{ width: `${pagedMetrics.frameWidth}px`, height: `${pagedMetrics.height}px` }}
              >
                <div
                  ref={pagedTrackRef}
                  className="novel-reader-paged-track"
                  style={{
                    width: `${pagedMetrics.frameWidth}px`,
                    height: `${pagedMetrics.height}px`,
                    columnWidth: `${pagedMetrics.colWidth}px`,
                    columnGap: `${pagedMetrics.colGap}px`,
                    transform: `translate3d(${-pageIndex * pagedMetrics.stride}px, 0, 0)`,
                    fontFamily: activeFontFamily,
                    fontSize: `${settings.fontSize}px`,
                    lineHeight: settings.lineHeight,
                  }}
                >
                  <header className="novel-reader-chapter-header is-paged">
                    {currentVolume && <span className="novel-reader-volume-pill">{currentVolume.title}</span>}
                    <h1>{chapter.title}</h1>
                    <div className="novel-reader-chapter-stats">
                      <span>第 {currentIndex + 1} / {orderedChapters.length} 章</span>
                      <span>{chapterWordCount.toLocaleString()} 字</span>
                      <span>更新于 {contentDate(chapter.updatedAt)}</span>
                    </div>
                  </header>
                  <div className="novel-reader-prose">{articleBody}</div>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="novel-reader-page-zone is-next"
              aria-label="下一页"
              disabled={pageIndex >= totalPages - 1 && !nextChapter}
              onClick={() => turnPage(1)}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>}
      </div>

      <ReaderSettingsPanel
        settings={settings}
        onChange={updateSettings}
        onReset={resetSettings}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>

    {/* Bottom Status & Navigation Bar */}
    <footer className="novel-reader-bottombar">
      <div className="novel-reader-bottom-left">
        <button type="button" className="novel-reader-bottom-chapter" onClick={() => setTocOpen(v => !v)} title="切换目录">
          <span>{currentSummary?.title ?? "章节目录"}</span>
        </button>
      </div>

      <div className="novel-reader-bottom-center">
        <button
          type="button"
          className="novel-reader-bottom-step"
          disabled={!prevChapter}
          onClick={() => navigateToChapter(prevChapter)}
        >
          <ChevronLeft aria-hidden="true" />
          <span>上一章</span>
        </button>

        {settings.mode === "paged" ? <div className="novel-reader-bottom-progress">
          <span className="novel-reader-progress-text">第 {pageIndex + 1} / {totalPages} 页</span>
          <Slider
            aria-label="本章页码"
            min={1}
            max={Math.max(1, totalPages)}
            step={1}
            value={[pageIndex + 1]}
            disabled={totalPages <= 1}
            onValueChange={value => {
              const page = Array.isArray(value) ? value[0] : value
              setPageIndex(Math.max(0, Math.min(totalPages - 1, page - 1)))
            }}
            className="novel-reader-progress-slider"
          />
        </div> : <div className="novel-reader-bottom-progress">
          <span className="novel-reader-progress-text">
            {currentIndex >= 0 ? `第 ${currentIndex + 1} / ${orderedChapters.length} 章` : "—"}
          </span>
          <div className="novel-reader-progress-track" aria-hidden="true">
            <div className="novel-reader-progress-fill" style={{ width: `${Math.round(scrollRatio * 100)}%` }} />
          </div>
          <span className="novel-reader-progress-pct">{Math.round(scrollRatio * 100)}%</span>
        </div>}

        <button
          type="button"
          className="novel-reader-bottom-step"
          disabled={!nextChapter}
          onClick={() => navigateToChapter(nextChapter)}
        >
          <span>下一章</span>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>

      <div className="novel-reader-bottom-right">
        <span>{orderedChapters.length > 0 && currentIndex >= 0 ? `${Math.round(((currentIndex + 1) / orderedChapters.length) * 100)}% 全书` : ""}</span>
      </div>
    </footer>
  </div>
}
