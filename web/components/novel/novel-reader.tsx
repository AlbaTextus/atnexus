"use client"

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { Link } from "next-view-transitions"
import { useParams, useRouter } from "next/navigation"
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  LibraryBig,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  Search,
  Settings,
  X,
} from "lucide-react"
import { ContentFailure, NovelAccessGate, useNovelAccess } from "@/components/novel/novel-access"
import { ReaderTocPanel } from "@/components/novel/reader/reader-toc-panel"
import { ReaderSettingsPanel } from "@/components/novel/reader/reader-settings-panel"
import { ReaderInfoPopover } from "@/components/novel/reader/reader-info-popover"
import { Slider } from "@/components/ui/slider"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { type Chapter, type ContentAuthor, type Novel, type TableOfContents } from "@/lib/athub/athub-client"
import {
  DEFAULT_READER_SETTINGS,
  READER_FONT_OPTIONS,
  chapterReadHref,
  countNonWhitespaceChars,
  findChapterMatches,
  groupTocByVolume,
  isPositiveIntParam,
  isVolumeParam,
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

/** Memoized chapter block in continuous scroll mode so appended chapters stay 60fps. */
const StreamChapterArticle = memo(function StreamChapterArticle({
  chapter,
  showDivider,
  isActive,
  searchQuery,
  activeMatchOcc,
  articleStyle,
}: {
  chapter: Chapter
  showDivider: boolean
  isActive: boolean
  searchQuery: string
  activeMatchOcc: number | null
  articleStyle: CSSProperties
}) {
  const lines = useMemo(() => parseChapterLines(chapter.content), [chapter.content])
  const body = useMemo(() => {
    let runningOcc = 0
    return lines.map(line => {
      if (line.blank) return <div key={line.index} className="novel-reader-blank" aria-hidden="true" />
      if (!isActive || !searchQuery.trim()) return <p key={line.index} data-line-index={line.index}>{line.text}</p>
      const { nodes, nextOccurrence } = renderHighlightedText(line.text, searchQuery, runningOcc, activeMatchOcc)
      runningOcc = nextOccurrence
      return <p key={line.index} data-line-index={line.index}>{nodes}</p>
    })
  }, [lines, isActive, searchQuery, activeMatchOcc])

  return <article className="novel-reader-article" data-stream-chapter-id={chapter.id} style={articleStyle}>
    {showDivider && <header className="novel-reader-stream-divider">
      <span>{chapter.title}</span>
    </header>}
    <div className="novel-reader-prose">{body}</div>
  </article>
})

/** Persistent reader shell across chapter route transitions for the same book. */
export function NovelReaderRouteShell({ novelId, children }: { novelId: number; children: ReactNode }) {
  const params = useParams<{ volumeId?: string; chapterId?: string }>()
  const volumeParam = typeof params.volumeId === "string" ? params.volumeId : ""
  const chapterParam = typeof params.chapterId === "string" ? params.chapterId : ""
  if (!isVolumeParam(volumeParam) || !isPositiveIntParam(chapterParam)) {
    return <>{children}</>
  }
  return <NovelReaderPage novelId={novelId} volumeId={Number(volumeParam)} chapterId={Number(chapterParam)} />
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
  const prevScrollTopRef = useRef(0)
  const restoringScrollRef = useRef(false)
  const skipScrollResetRef = useRef(false)
  const scrollSyncedChapterRef = useRef<number | null>(null)
  const appendingIdRef = useRef<number | null>(null)

  const [book, setBook] = useState<Novel | null>(null)
  const [author, setAuthor] = useState<ContentAuthor | null>(null)
  const [toc, setToc] = useState<TableOfContents | null>(null)
  const [metaError, setMetaError] = useState("")
  const [metaRevision, setMetaRevision] = useState(0)

  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [streamChapters, setStreamChapters] = useState<Chapter[]>([])
  const [activeChapterId, setActiveChapterId] = useState(chapterId)
  const [chapterLoading, setChapterLoading] = useState(true)
  const [chapterError, setChapterError] = useState("")
  const [chapterRevision, setChapterRevision] = useState(0)
  const [appendingNext, setAppendingNext] = useState(false)
  const [appendError, setAppendError] = useState("")
  const streamChaptersRef = useRef<Chapter[]>([])
  streamChaptersRef.current = streamChapters

  const [tocOpen, setTocOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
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

  const closePopovers = useCallback(() => {
    setSearchOpen(false)
    setInfoOpen(false)
    setSettingsOpen(false)
  }, [])

  // Load book metadata, table of contents, and author once per novelId.
  useEffect(() => {
    const controller = new AbortController()
    setMetaError("")
    setAuthor(null)
    Promise.all([
      request<Novel>(`/api/v5/novelinfo?id=${novelId}`, controller.signal),
      request<TableOfContents>(`/api/v5/toc?novelId=${novelId}`, controller.signal),
    ])
      .then(([novelData, tocData]) => {
        if (controller.signal.aborted) return
        setBook(novelData)
        setToc(tocData)
        if (novelData.authorId !== null) {
          void request<ContentAuthor>(`/api/v5/authors?id=${novelData.authorId}`, controller.signal)
            .then(value => { if (!controller.signal.aborted) setAuthor(value) })
            .catch(() => { /* Author name falls back to authorId when unavailable. */ })
        }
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
  const effectiveChapterId = settings.mode === "scroll" ? activeChapterId : chapterId
  const routeSummary = useMemo(
    () => orderedChapters.find(item => item.id === chapterId) ?? null,
    [orderedChapters, chapterId],
  )
  const currentIndex = useMemo(
    () => orderedChapters.findIndex(item => item.id === effectiveChapterId),
    [orderedChapters, effectiveChapterId],
  )
  const currentSummary = currentIndex >= 0 ? orderedChapters[currentIndex] : null
  const prevChapter = currentIndex > 0 ? orderedChapters[currentIndex - 1] : null
  const nextChapter = currentIndex >= 0 && currentIndex < orderedChapters.length - 1 ? orderedChapters[currentIndex + 1] : null
  const currentVolume = currentSummary?.volumeId !== null && currentSummary?.volumeId !== undefined
    ? orderedVolumes.find(vol => vol.id === currentSummary.volumeId) ?? null
    : null
  const activeChapter = useMemo(
    () => (settings.mode === "scroll" ? streamChapters.find(item => item.id === effectiveChapterId) : null) ?? chapter,
    [settings.mode, streamChapters, effectiveChapterId, chapter],
  )
  const nextStreamSummary = useMemo(() => {
    const last = streamChapters[streamChapters.length - 1]
    if (!last) return null
    const idx = orderedChapters.findIndex(item => item.id === last.id)
    return idx >= 0 && idx < orderedChapters.length - 1 ? orderedChapters[idx + 1] : null
  }, [streamChapters, orderedChapters])

  // Keep the URL canonical when a user opens an outdated or mismatched volumeId segment.
  useEffect(() => {
    if (!toc || !routeSummary) return
    const expected = routeSummary.volumeId ?? 0
    if (expected !== volumeId) {
      router.replace(chapterReadHref(novelId, routeSummary.volumeId, routeSummary.id), { scroll: false })
    }
  }, [toc, routeSummary, volumeId, novelId, router])

  // Fetch the active chapter body on demand using its (novelId, order).
  useEffect(() => {
    if (!toc) return
    if (scrollSyncedChapterRef.current === chapterId) {
      scrollSyncedChapterRef.current = null
      const matched = streamChaptersRef.current.find(item => item.id === chapterId)
      if (matched) {
        skipScrollResetRef.current = true
        setChapter(matched)
        return
      }
    }
    setActiveChapterId(chapterId)
    if (!routeSummary) {
      setChapter(null)
      setStreamChapters([])
      setChapterLoading(false)
      setChapterError("")
      return
    }
    const controller = new AbortController()
    appendingIdRef.current = null
    setAppendingNext(false)
    setAppendError("")
    setChapterLoading(true)
    setChapterError("")
    request<Chapter>(`/api/v5/content?novelId=${novelId}&order=${routeSummary.order}`, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        setChapter(data)
        setStreamChapters([data])
        setChapterLoading(false)
      })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setChapterLoading(false)
          setChapterError(reason instanceof Error ? reason.message : "章节内容加载失败。")
        }
      })
    return () => controller.abort()
  }, [toc, chapterId, routeSummary, novelId, request, chapterRevision])

  // Update document title and persist reading progress when a chapter loads.
  useEffect(() => {
    if (!book || !currentSummary) return
    document.title = `${currentSummary.title} - ${book.title} · atnexus`
  }, [book, currentSummary])

  useEffect(() => {
    if (!chapter || !routeSummary) return
    if (skipScrollResetRef.current) {
      skipScrollResetRef.current = false
      return
    }
    const existing = loadReadingProgress(novelId)
    const isSameSaved = existing?.chapterId === chapter.id
    const initialRatio = isSameSaved ? existing.scrollRatio : 0
    if (restoredChapterRef.current === null && isSameSaved && initialRatio > 0.02 && settings.mode === "scroll") {
      restoringScrollRef.current = true
      requestAnimationFrame(() => {
        const el = scrollStageRef.current
        if (!el) {
          restoringScrollRef.current = false
          return
        }
        const maxScroll = el.scrollHeight - el.clientHeight
        if (maxScroll > 0) {
          el.scrollTop = Math.round(maxScroll * initialRatio)
          prevScrollTopRef.current = el.scrollTop
        }
        requestAnimationFrame(() => { restoringScrollRef.current = false })
      })
    } else if (settings.mode === "scroll" && scrollStageRef.current) {
      scrollStageRef.current.scrollTop = 0
      prevScrollTopRef.current = 0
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
  }, [chapter, routeSummary, novelId, settings.mode])

  const parsedLines = useMemo(() => (activeChapter ? parseChapterLines(activeChapter.content) : []), [activeChapter])
  const chapterWordCount = useMemo(() => (activeChapter ? countNonWhitespaceChars(activeChapter.content) : 0), [activeChapter])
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
      : Math.max(200, Math.floor(usableWidth))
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
  }, [settings.mode, tocOpen, recomputePagedLayout])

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

  // Append the next chapter seamlessly below the current stream in scroll mode.
  const appendNextChapter = useCallback(() => {
    if (!nextStreamSummary || settings.mode !== "scroll" || chapterLoading) return
    if (appendingIdRef.current !== null) return
    if (streamChaptersRef.current.some(item => item.id === nextStreamSummary.id)) return
    const target = nextStreamSummary
    appendingIdRef.current = target.id
    setAppendingNext(true)
    setAppendError("")
    void request<Chapter>(`/api/v5/content?novelId=${novelId}&order=${target.order}`)
      .then(data => {
        setStreamChapters(prev => (prev.some(item => item.id === data.id) ? prev : [...prev, data]))
      })
      .catch(reason => {
        setAppendError(reason instanceof Error ? reason.message : "下一章加载失败。")
      })
      .finally(() => {
        if (appendingIdRef.current === target.id) {
          appendingIdRef.current = null
          setAppendingNext(false)
        }
      })
  }, [chapterLoading, nextStreamSummary, novelId, request, settings.mode])

  // Prefill the scroll stage when the rendered chapters do not yet overflow enough.
  useEffect(() => {
    if (settings.mode !== "scroll" || chapterLoading || !nextStreamSummary || appendError) return
    const el = scrollStageRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 480) {
      appendNextChapter()
    }
  }, [settings.mode, chapterLoading, streamChapters, nextStreamSummary, appendError, appendNextChapter, settings.fontSize, settings.lineHeight, settings.contentWidth])

  // Persist scroll progress, track the active chapter in stream, and prefetch next chapter near bottom.
  const scrollSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleScroll = useCallback(() => {
    const el = scrollStageRef.current
    if (!el || settings.mode !== "scroll" || streamChaptersRef.current.length === 0) return
    prevScrollTopRef.current = el.scrollTop

    const articles = Array.from(el.querySelectorAll<HTMLElement>("[data-stream-chapter-id]"))
    let activeArticle: HTMLElement | null = articles[0] ?? null
    let activeIndex = 0
    if (el.scrollTop > 4) {
      const probe = el.scrollTop + Math.min(140, el.clientHeight * 0.25)
      for (let i = 0; i < articles.length; i++) {
        if (articles[i].offsetTop <= probe) {
          activeArticle = articles[i]
          activeIndex = i
        } else {
          break
        }
      }
    }

    const detectedId = activeArticle ? Number(activeArticle.dataset.streamChapterId) : activeChapterId
    const detectedChapter = streamChaptersRef.current.find(item => item.id === detectedId) ?? activeChapter
    let ratio = 0
    if (activeArticle) {
      const start = activeArticle.offsetTop
      const span = activeIndex === articles.length - 1
        ? Math.max(1, el.scrollHeight - start - el.clientHeight)
        : Math.max(1, activeArticle.offsetHeight)
      ratio = Math.min(1, Math.max(0, (el.scrollTop - start) / span))
    }
    setScrollRatio(ratio)

    if (detectedChapter && detectedChapter.id !== activeChapterId) {
      setActiveChapterId(detectedChapter.id)
      const summary = orderedChapters.find(item => item.id === detectedChapter.id)
      if (summary) {
        scrollSyncedChapterRef.current = detectedChapter.id
        window.history.replaceState(null, "", chapterReadHref(novelId, summary.volumeId, summary.id))
      }
    }

    if (el.scrollHeight - el.scrollTop - el.clientHeight < 640 && !restoringScrollRef.current && !appendError) {
      appendNextChapter()
    }

    if (!detectedChapter) return
    if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current)
    scrollSaveTimer.current = setTimeout(() => {
      saveReadingProgress(novelId, {
        chapterId: detectedChapter.id,
        volumeId: detectedChapter.volumeId,
        order: detectedChapter.order,
        title: detectedChapter.title,
        scrollRatio: ratio,
        updatedAt: Date.now(),
      })
    }, 300)
  }, [activeChapter, activeChapterId, appendError, appendNextChapter, novelId, orderedChapters, settings.mode])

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
  }, [settings.mode, pagedMetrics.frameWidth, pagedMetrics.stride, totalPages])

  // Keyboard shortcuts for chapter/page turns, TOC, info, settings, and search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault()
        setInfoOpen(false)
        setSettingsOpen(false)
        setSearchOpen(true)
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
        return
      }
      if (event.key === "Escape") {
        if (searchOpen || infoOpen || settingsOpen) {
          closePopovers()
          return
        }
        if (tocOpen) {
          setTocOpen(false)
          return
        }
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
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const lower = event.key.toLowerCase()
        if (lower === "t") {
          setSearchOpen(false)
          if (window.innerWidth < 1120) {
            setInfoOpen(false)
            setSettingsOpen(false)
          }
          setTocOpen(v => !v)
        } else if (lower === "i") {
          setSettingsOpen(false)
          setSearchOpen(false)
          if (window.innerWidth < 1120) setTocOpen(false)
          setInfoOpen(v => !v)
        } else if (lower === "s") {
          setInfoOpen(false)
          setSearchOpen(false)
          if (window.innerWidth < 1120) setTocOpen(false)
          setSettingsOpen(v => !v)
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [settings.mode, searchOpen, infoOpen, settingsOpen, tocOpen, closePopovers, turnPage, prevChapter, nextChapter, navigateToChapter])

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await (shellRef.current ?? document.documentElement).requestFullscreen()
      else await document.exitFullscreen()
    } catch { /* Fullscreen may be blocked by browser policy. */ }
  }

  const resolvedTheme = settings.theme === "system" ? (systemDark ? "night" : "default") : settings.theme
  const activeFontFamily = READER_FONT_OPTIONS.find(f => f.id === settings.font)?.family ?? READER_FONT_OPTIONS[0].family
  const streamArticleStyle = useMemo<CSSProperties>(() => ({
    maxWidth: `${settings.contentWidth}px`,
    fontFamily: activeFontFamily,
    fontSize: `${settings.fontSize}px`,
    lineHeight: settings.lineHeight,
  }), [settings.contentWidth, activeFontFamily, settings.fontSize, settings.lineHeight])

  const articleBody = useMemo(() => {
    if (!activeChapter) return null
    let runningOcc = 0
    return parsedLines.map(line => {
      if (line.blank) return <div key={line.index} className="novel-reader-blank" aria-hidden="true" />
      const { nodes, nextOccurrence } = renderHighlightedText(line.text, searchQuery, runningOcc, activeMatchOcc)
      runningOcc = nextOccurrence
      return <p key={line.index} data-line-index={line.index}>{nodes}</p>
    })
  }, [activeChapter, parsedLines, searchQuery, activeMatchOcc])

  if (metaError) {
    return <div className="novel-reader-empty-state">
      <ContentFailure message={metaError} retry={() => setMetaRevision(v => v + 1)} />
      <Link href={`/library/books/${novelId}`} className="novel-reader-back-pill">返回作品详情</Link>
    </div>
  }

  if (!book || !toc) {
    return <div className="novel-reader-empty-state" role="status">正在准备阅读环境…</div>
  }

  const missingChapter = !routeSummary && !currentSummary
  const firstChapter = orderedChapters[0] ?? null
  const bookProgress = orderedChapters.length > 0 && currentIndex >= 0
    ? Math.round(((currentIndex + 1) / orderedChapters.length) * 100)
    : null
  const hasPopover = searchOpen || infoOpen || settingsOpen

  const toggleToc = () => {
    setSearchOpen(false)
    if (window.innerWidth < 1120) {
      setInfoOpen(false)
      setSettingsOpen(false)
    }
    setTocOpen(v => !v)
  }

  const toggleInfo = () => {
    setSearchOpen(false)
    setSettingsOpen(false)
    if (window.innerWidth < 1120) setTocOpen(false)
    setInfoOpen(v => !v)
  }

  const toggleSettings = () => {
    setSearchOpen(false)
    setInfoOpen(false)
    if (window.innerWidth < 1120) setTocOpen(false)
    setSettingsOpen(v => !v)
  }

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
        <button
          type="button"
          className="novel-reader-icon-btn novel-reader-tool-header"
          data-active={tocOpen || undefined}
          aria-expanded={tocOpen}
          title="章节目录 (T)"
          aria-label="章节目录"
          onClick={toggleToc}
        >
          <PanelLeftClose aria-hidden="true" />
        </button>
        <button
          type="button"
          className="novel-reader-icon-btn novel-reader-tool-settings"
          data-active={settingsOpen || undefined}
          aria-expanded={settingsOpen}
          title="阅读设置 (S)"
          aria-label="阅读设置"
          onClick={toggleSettings}
        >
          <Settings aria-hidden="true" />
        </button>
        <button
          type="button"
          className="novel-reader-icon-btn novel-reader-tool-fullscreen"
          data-active={fullscreen || undefined}
          onClick={() => { void toggleFullscreen() }}
          title={fullscreen ? "退出全屏" : "全屏阅读"}
          aria-label={fullscreen ? "退出全屏" : "全屏阅读"}
        >
          {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </button>
      </div>

      <div className="novel-reader-topbar-center">
        {currentSummary?.title.trim() && <button
          type="button"
          className="novel-reader-topbar-title"
          title={`${currentSummary.title}（点击查看卷章信息）`}
          onClick={toggleInfo}
        >
          {currentSummary.title}
        </button>}
      </div>

      <div className="novel-reader-topbar-right">
        <div className="novel-reader-search-wrap" data-open={searchOpen || undefined}>
          <div className="novel-reader-search-box">
            <Search aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => {
                setInfoOpen(false)
                setSettingsOpen(false)
                setSearchOpen(true)
              }}
              onChange={event => {
                setSearchQuery(event.target.value)
                setActiveMatchOcc(null)
                setInfoOpen(false)
                setSettingsOpen(false)
                setSearchOpen(true)
              }}
              placeholder="搜索本章或目录"
              aria-label="搜索本章或目录"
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
          <Link href="/library" className="novel-reader-icon-btn novel-reader-tool-library" title="返回小说库" aria-label="返回小说库">
            <LibraryBig aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>

    {/* Click-outside backdrop for search, info, and settings popovers */}
    {hasPopover && <div
      className="novel-reader-popover-backdrop"
      data-modal={infoOpen || settingsOpen || undefined}
      onClick={closePopovers}
      aria-hidden="true"
    />}

    <ReaderInfoPopover
      novelId={novelId}
      book={book}
      author={author}
      totalWords={toc.wordCount}
      totalChapters={orderedChapters.length}
      currentIndex={currentIndex}
      currentVolumeTitle={currentVolume?.title ?? null}
      currentChapter={currentSummary}
      chapterWordCount={chapterWordCount}
      open={infoOpen}
      onClose={() => setInfoOpen(false)}
    />

    <ReaderSettingsPanel
      settings={settings}
      onChange={updateSettings}
      onReset={resetSettings}
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
    />

    {/* Main Reading Area */}
    <div className="novel-reader-body">
      <ReaderTocPanel
        novelId={novelId}
        volumes={toc.volumes}
        chapters={toc.chapters}
        activeChapterId={effectiveChapterId}
        open={tocOpen}
        onClose={() => setTocOpen(false)}
      />

      {tocOpen && <div
        className="novel-reader-drawer-scrim"
        onClick={() => setTocOpen(false)}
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
          : chapterLoading || !activeChapter ? <div className="novel-reader-center-state" role="status">
            正在加载章节正文…
          </div>
          : settings.mode === "scroll" ? <div ref={scrollStageRef} className="novel-reader-scroll-stage" onScroll={handleScroll}>
            {(streamChapters.length > 0 ? streamChapters : [activeChapter]).map((item, index) => (
              <StreamChapterArticle
                key={item.id}
                chapter={item}
                showDivider={index > 0}
                isActive={item.id === effectiveChapterId}
                searchQuery={searchQuery}
                activeMatchOcc={activeMatchOcc}
                articleStyle={streamArticleStyle}
              />
            ))}
            {appendingNext && <div className="novel-reader-stream-status" role="status">正在衔接下一章…</div>}
            {!appendingNext && appendError && <div className="novel-reader-stream-status">
              <span>{appendError}</span>
              <button type="button" onClick={appendNextChapter}>重试</button>
            </div>}
            {!appendingNext && !appendError && !nextStreamSummary && <div className="novel-reader-stream-status">已至全书末章</div>}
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
    </div>

    {/* Bottom Status & Navigation Bar */}
    <footer className="novel-reader-bottombar">
      <div className="novel-reader-bottom-left">
        {currentVolume?.title.trim() && <button
          type="button"
          className="novel-reader-bottom-chapter"
          onClick={toggleToc}
          title={currentVolume.title}
        >
          <span>{currentVolume.title}</span>
        </button>}
      </div>

      <div className="novel-reader-bottom-center">
        <button
          type="button"
          className="novel-reader-bottom-step"
          disabled={!prevChapter}
          aria-label="上一章"
          title={prevChapter ? `上一章：${prevChapter.title}` : "已是第一章"}
          onClick={() => navigateToChapter(prevChapter)}
        >
          <ChevronLeft aria-hidden="true" />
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
          <div className="novel-reader-progress-track" aria-hidden="true">
            <div className="novel-reader-progress-fill" style={{ width: `${Math.round(scrollRatio * 100)}%` }} />
          </div>
          <span className="novel-reader-progress-pct">{Math.round(scrollRatio * 100)}%</span>
        </div>}

        <button
          type="button"
          className="novel-reader-bottom-step"
          disabled={!nextChapter}
          aria-label="下一章"
          title={nextChapter ? `下一章：${nextChapter.title}` : "已是最新章"}
          onClick={() => navigateToChapter(nextChapter)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>

      <div className="novel-reader-bottom-right">
        {bookProgress !== null && <Tooltip>
          <TooltipTrigger
            render={<div />}
            tabIndex={0}
            className="novel-reader-book-ring"
            aria-label={`全书进度 ${bookProgress}%（第 ${currentIndex + 1} / ${orderedChapters.length} 章）`}
          >
            <svg viewBox="0 0 24 24" className="size-full" role="progressbar" aria-label="全书阅读进度"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={bookProgress}>
              <circle cx="12" cy="12" r="9" fill="none" stroke="var(--reader-border)" strokeWidth="2.5" />
              {bookProgress > 0 && <circle cx="12" cy="12" r="9" fill="none" stroke="var(--reader-accent)" strokeWidth="2.5"
                strokeLinecap="round" pathLength="100" strokeDasharray={`${bookProgress} 100`} transform="rotate(-90 12 12)" />}
            </svg>
          </TooltipTrigger>
          <TooltipContent side="top" align="end">全书 {bookProgress}% · 第 {currentIndex + 1} / {orderedChapters.length} 章</TooltipContent>
        </Tooltip>}
      </div>
    </footer>
  </div>
}
