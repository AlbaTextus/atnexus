import type { TableOfContents } from "@/lib/athub/athub-client"

export type TocVolume = TableOfContents["volumes"][number]
export type TocChapter = TableOfContents["chapters"][number]

export type TocVolumeGroup = {
  key: number | "ungrouped"
  volumeId: number
  title: string
  chapters: TocChapter[]
}

export type ReaderTheme = "system" | "default" | "soft" | "warm" | "green" | "gray" | "night" | "black"
export type ReaderFont = "system" | "serif" | "kai" | "sans"
export type ReaderMode = "scroll" | "paged"
export type ReaderPageLayout = "auto" | "single" | "double"

export type ReaderSettings = {
  theme: ReaderTheme
  font: ReaderFont
  fontSize: number
  lineHeight: number
  contentWidth: number
  mode: ReaderMode
  pageLayout: ReaderPageLayout
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "system",
  font: "system",
  fontSize: 18,
  lineHeight: 1.85,
  contentWidth: 760,
  mode: "scroll",
  pageLayout: "auto",
}

export const READER_THEME_OPTIONS: { id: ReaderTheme; label: string; swatch: string; ink: string; dark?: boolean }[] = [
  { id: "system", label: "跟随系统", swatch: "linear-gradient(135deg, #ffffff 50%, #1f2228 50%)", ink: "#3d9b8f" },
  { id: "default", label: "默认", swatch: "#ffffff", ink: "#1f2937" },
  { id: "soft", label: "柔白", swatch: "#f7f6f2", ink: "#262626" },
  { id: "warm", label: "暖米", swatch: "#f4ecd8", ink: "#3b2f1e" },
  { id: "green", label: "淡绿", swatch: "#e3edcd", ink: "#22311d" },
  { id: "gray", label: "浅灰", swatch: "#e9ecef", ink: "#212529" },
  { id: "night", label: "夜间", swatch: "#1f2228", ink: "#d4d8df", dark: true },
  { id: "black", label: "深黑", swatch: "#0d0e11", ink: "#b8bec8", dark: true },
]

export const READER_FONT_OPTIONS: { id: ReaderFont; label: string; family: string }[] = [
  { id: "system", label: "默认", family: "var(--font-sans, system-ui, -apple-system, sans-serif)" },
  { id: "serif", label: "宋体", family: "\"Songti SC\", \"SimSun\", \"NSimSun\", \"Noto Serif SC\", Georgia, serif" },
  { id: "kai", label: "楷体", family: "\"Kaiti SC\", \"KaiTi\", \"STKaiti\", \"BiauKai\", \"FangSong\", serif" },
  { id: "sans", label: "黑体", family: "\"PingFang SC\", \"Microsoft YaHei\", \"Noto Sans SC\", sans-serif" },
]

export type ReadingProgressEntry = {
  chapterId: number
  volumeId: number | null
  order: number
  title: string
  scrollRatio: number
  updatedAt: number
}

export type ChapterTextLine = {
  index: number
  text: string
  blank: boolean
}

export type ChapterMatch = {
  lineIndex: number
  preview: string
  occurrence: number
}

const SETTINGS_STORAGE_KEY = "atnexus:reader-settings:v1"
const PROGRESS_STORAGE_KEY = "atnexus:reading-progress:v1"
const MAX_PROGRESS_BOOKS = 100

/** Build the canonical reading route for a novel chapter (0 represents ungrouped chapters). */
export function chapterReadHref(novelId: number, volumeId: number | null, chapterId: number): string {
  return `/library/books/${novelId}/read/${volumeId ?? 0}/${chapterId}`
}

/** Check whether a route segment represents a valid positive 32-bit integer ID. */
export function isPositiveIntParam(value: string): boolean {
  return /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647
}

/** Check whether a volume route segment is 0 (ungrouped) or a positive 32-bit integer ID. */
export function isVolumeParam(value: string): boolean {
  return /^(?:0|[1-9]\d*)$/.test(value) && Number(value) <= 2147483647
}

/** Sort TOC volumes and chapters by `order` ascending (then `id`) and group chapters by volume. */
export function groupTocByVolume(volumes: TocVolume[], chapters: TocChapter[]): {
  orderedVolumes: TocVolume[]
  orderedChapters: TocChapter[]
  volumeGroups: TocVolumeGroup[]
  ungrouped: TocChapter[]
} {
  const orderedVolumes = [...volumes].sort((a, b) => a.order - b.order || a.id - b.id)
  const orderedChapters = [...chapters].sort((a, b) => a.order - b.order || a.id - b.id)
  const groups = new Map(orderedVolumes.map(volume => [volume.id, [] as TocChapter[]]))
  const ungrouped: TocChapter[] = []
  for (const chapter of orderedChapters) {
    const group = chapter.volumeId === null ? undefined : groups.get(chapter.volumeId)
    if (group) group.push(chapter)
    else ungrouped.push(chapter)
  }
  const volumeGroups: TocVolumeGroup[] = orderedVolumes.map(volume => ({
    key: volume.id,
    volumeId: volume.id,
    title: volume.title,
    chapters: groups.get(volume.id)!,
  }))
  if (orderedVolumes.length && ungrouped.length) {
    volumeGroups.push({ key: "ungrouped", volumeId: 0, title: "未分卷", chapters: ungrouped })
  }
  return { orderedVolumes, orderedChapters, volumeGroups, ungrouped }
}

/** Split plain-text chapter content into renderable lines, capping runs of blank lines. */
export function parseChapterLines(content: string): ChapterTextLine[] {
  const raw = content.replace(/\r\n?/g, "\n").split("\n")
  const lines: ChapterTextLine[] = []
  let consecutiveBlanks = 0
  for (let i = 0; i < raw.length; i++) {
    const text = raw[i]
    const blank = text.trim().length === 0
    if (blank) {
      consecutiveBlanks++
      // Preserve single intentional blank lines as visual spacers without runaway gaps.
      if (consecutiveBlanks <= 1 && lines.length > 0) {
        lines.push({ index: i, text: "", blank: true })
      }
      continue
    }
    consecutiveBlanks = 0
    lines.push({ index: i, text, blank: false })
  }
  while (lines.length > 0 && lines[lines.length - 1].blank) lines.pop()
  return lines
}

/** Count non-whitespace Unicode characters in chapter text (consistent with ATHub wordCount). */
export function countNonWhitespaceChars(text: string): number {
  let count = 0
  for (const ch of text) {
    if (!/\s/.test(ch)) count++
  }
  return count
}

/** Search matches within the current chapter lines (case-insensitive, capped for responsiveness). */
export function findChapterMatches(lines: ChapterTextLine[], query: string, limit = 40): ChapterMatch[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const matches: ChapterMatch[] = []
  let occurrence = 0
  for (const line of lines) {
    if (line.blank) continue
    const lower = line.text.toLowerCase()
    let pos = lower.indexOf(needle)
    while (pos !== -1) {
      const start = Math.max(0, pos - 16)
      const end = Math.min(line.text.length, pos + needle.length + 28)
      const prefix = start > 0 ? "…" : ""
      const suffix = end < line.text.length ? "…" : ""
      matches.push({
        lineIndex: line.index,
        preview: `${prefix}${line.text.slice(start, end).trim()}${suffix}`,
        occurrence,
      })
      occurrence++
      if (matches.length >= limit) return matches
      pos = lower.indexOf(needle, pos + needle.length)
    }
  }
  return matches
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

/** Load persisted reader typography/theme settings from localStorage with safe defaults. */
export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return DEFAULT_READER_SETTINGS
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>
    const themes = new Set<ReaderTheme>(["system", "default", "soft", "warm", "green", "gray", "night", "black"])
    const fonts = new Set<ReaderFont>(["system", "serif", "kai", "sans"])
    const modes = new Set<ReaderMode>(["scroll", "paged"])
    const layouts = new Set<ReaderPageLayout>(["auto", "single", "double"])
    return {
      theme: parsed.theme && themes.has(parsed.theme) ? parsed.theme : DEFAULT_READER_SETTINGS.theme,
      font: parsed.font && fonts.has(parsed.font) ? parsed.font : DEFAULT_READER_SETTINGS.font,
      fontSize: Math.round(clampNumber(parsed.fontSize, 14, 28, DEFAULT_READER_SETTINGS.fontSize)),
      lineHeight: Math.round(clampNumber(parsed.lineHeight, 1.4, 2.4, DEFAULT_READER_SETTINGS.lineHeight) * 20) / 20,
      contentWidth: Math.round(clampNumber(parsed.contentWidth, 560, 1040, DEFAULT_READER_SETTINGS.contentWidth)),
      mode: parsed.mode && modes.has(parsed.mode) ? parsed.mode : DEFAULT_READER_SETTINGS.mode,
      pageLayout: parsed.pageLayout && layouts.has(parsed.pageLayout) ? parsed.pageLayout : DEFAULT_READER_SETTINGS.pageLayout,
    }
  } catch {
    return DEFAULT_READER_SETTINGS
  }
}

/** Save reader settings to localStorage (fails silently when storage is disabled). */
export function saveReaderSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch { /* Storage may be disabled. */ }
}

function readProgressMap(): Record<string, ReadingProgressEntry> {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as Record<string, ReadingProgressEntry>
  } catch {
    return {}
  }
}

/** Load the last-read chapter record for a specific novel from localStorage. */
export function loadReadingProgress(novelId: number): ReadingProgressEntry | null {
  const entry = readProgressMap()[String(novelId)]
  if (!entry || typeof entry.chapterId !== "number" || typeof entry.order !== "number") return null
  return entry
}

/** Persist the last-read chapter record for a novel, keeping the most recent entries bounded. */
export function saveReadingProgress(novelId: number, entry: ReadingProgressEntry): void {
  try {
    const map = readProgressMap()
    map[String(novelId)] = entry
    const sorted = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
      .slice(0, MAX_PROGRESS_BOOKS)
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(Object.fromEntries(sorted)))
  } catch { /* Storage may be disabled. */ }
}
