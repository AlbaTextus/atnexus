"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { Link } from "next-view-transitions"
import { ArrowRight, Check, Circle, CircleCheck, CircleX, ClipboardCheck, Clock3, FileClock, TriangleAlert, X } from "lucide-react"
import { api } from "@/lib/api"
import { feedback } from "@/lib/feedback"
import { novelStatus, safeContentURL, type ContentAuthor, type ContentPlatform, type ContentTag, type IllustrationBlock, type Novel, type NovelIllustration } from "@/lib/athub/athub-client"
import { contentErrorMessage } from "@/lib/athub/athub-errors"
import { type ReviewItem, type RolePolicy, allowsEndpoint, endpointNames, hasOperation, operationNames } from "@/lib/athub/athub-permissions"
import { isIllustrationBlock, isPositiveNumber } from "@/lib/novel/illustration-layout"
import { readAllContent } from "@/lib/novel/novel-view-models"
import type { AccountUser } from "@/components/account/account-shell"
import { IllustrationImage } from "@/components/novel/illustration-image"
import { IllustrationLayoutPreview } from "@/components/novel/illustration-layout-preview"
import { NovelCover } from "@/components/novel/novel-cover"
import { UnifiedDiffCard, buildTextDiffModel } from "@/components/novel/novel-diff-card"
import { useNovelAccess } from "@/components/novel/novel-access"
import { UserAvatar } from "@/components/shared/user-avatar"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

// Reviewers see every submission and decide it; a submitter sees only their
// own and can only read them.
const views = {
  reviews: {
    title: "审核中心", icon: ClipboardCheck, endpoint: "/api/v4/admin/athub/reviews",
    login: "请先登录后查看审核中心。", list: "审核提交列表", pages: "审核列表分页",
  },
  submissions: {
    title: "我的提交", icon: FileClock, endpoint: "/api/v4/account/athub/submissions",
    login: "请先登录后查看我的提交。", list: "我的提交列表", pages: "提交列表分页",
  },
} as const
const statuses = { pending: "待审核", approved: "已通过", rejected: "已驳回", failed: "生效失败" } as const
const statusStyles = {
  pending: {
    icon: Clock3,
    color: "text-amber-800 dark:text-amber-400",
    badge: "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950",
    indicator: "[&>[data-slot=toggle-group-indicator]]:bg-amber-100 dark:[&>[data-slot=toggle-group-indicator]]:bg-amber-950",
  },
  approved: {
    icon: CircleCheck,
    color: "text-emerald-700 dark:text-emerald-400",
    badge: "border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950",
    indicator: "[&>[data-slot=toggle-group-indicator]]:bg-emerald-100 dark:[&>[data-slot=toggle-group-indicator]]:bg-emerald-950",
  },
  rejected: {
    icon: CircleX,
    color: "text-red-700 dark:text-red-400",
    badge: "border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950",
    indicator: "[&>[data-slot=toggle-group-indicator]]:bg-red-100 dark:[&>[data-slot=toggle-group-indicator]]:bg-red-950",
  },
  failed: {
    icon: TriangleAlert,
    color: "text-orange-700 dark:text-orange-400",
    badge: "border-orange-200 bg-orange-50 dark:border-orange-800 dark:bg-orange-950",
    indicator: "[&>[data-slot=toggle-group-indicator]]:bg-orange-100 dark:[&>[data-slot=toggle-group-indicator]]:bg-orange-950",
  },
} as const
const filterNames = { all: "全部", ...statuses } as const
const filterStyles = { all: { icon: Circle, color: "text-muted-foreground", indicator: "" }, ...statusStyles }
type ReviewFilter = keyof typeof filterNames
function ReviewStatusLabel({ status }: { status: ReviewItem["status"] }) {
  const { icon: Icon, color } = statusStyles[status]
  return <span className={`inline-flex items-center gap-1.5 ${color}`}><Icon aria-hidden="true" className="size-4 shrink-0" />{statuses[status]}</span>
}
function ReviewStatusBadge({ status }: { status: ReviewItem["status"] }) {
  return <Badge variant="outline" className={`h-6 ${statusStyles[status].badge}`}><ReviewStatusLabel status={status} /></Badge>
}
const approveButton = "bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
const rejectButton = "border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950 dark:hover:text-red-300"
const fields: Record<string, string> = {
  id: "编号", novelId: "小说编号", novel: "小说资料", platformId: "平台", authorId: "作者", authorName: "作者名称",
  tagIds: "标签", tagNames: "标签名称", volumes: "分卷", chapters: "章节", volumeId: "分卷编号", volumeOrder: "分卷顺序",
  order: "顺序", title: "标题", name: "名称", summary: "简介", coverUrl: "封面", url: "地址",
  status: "连载状态", content: "正文", sha256: "校验值", width: "宽度", height: "高度",
  revision: "布局版本", blocks: "图片块", imageId: "插图编号", x: "横向位置", y: "纵向位置",
}
type ReviewLookups = {
  tags: Map<number, string> | null
  authors: Map<number, string> | null
  platforms: Map<number, string> | null
}
function formatScalarField(fieldKey: string | undefined, value: unknown, lookups?: ReviewLookups): string {
  if (value === null || value === undefined || value === "") return "未设置"
  if (fieldKey === "status" && typeof value === "string") {
    return novelStatus(value as Novel["status"]) || value
  }
  if (fieldKey === "authorId" && typeof value === "number") {
    return lookups?.authors?.get(value) || `作者 #${value}`
  }
  if (fieldKey === "platformId" && typeof value === "number") {
    return lookups?.platforms?.get(value) || `平台 #${value}`
  }
  return String(value)
}
function CoverThumbnail({ url, label }: { url: string | null; label: string }) {
  const safe = url ? safeContentURL(url) : null
  if (!safe) return <span className="text-xs text-muted-foreground">{url ? "封面地址无效" : "未设置"}</span>
  return <div className="w-24 aspect-[3/4] overflow-hidden rounded-md border bg-muted [&>img]:h-full [&>img]:w-full [&>img]:object-cover [&>span]:flex [&>span]:h-full [&>span]:items-center [&>span]:justify-center [&>span]:p-2 [&>span]:text-center [&>span]:text-xs [&>span]:text-muted-foreground">
    <NovelCover src={safe} title={label} fallback="加载失败" />
  </div>
}
function SubmittedTags({ name, labels }: { name: string; labels: string[] }) {
  return <div className="min-w-0 text-sm">
    <p className="mb-1.5 font-medium">{name}</p>
    {labels.length > 0 ? <div className="flex flex-wrap gap-1.5">{labels.map((label, index) => <Badge key={`${label}-${index}`} variant="secondary">{label}</Badge>)}</div>
      : <p className="text-muted-foreground">未设置</p>}
  </div>
}
function SubmittedValue({ fieldKey, name, value, depth = 0, lookups }: { fieldKey?: string; name: string; value: unknown; depth?: number; lookups?: ReviewLookups }) {
  const [open, setOpen] = useState(false)
  if (depth > 6) return <p className="text-sm text-muted-foreground">内容层级过深</p>
  if (fieldKey === "tagIds" && Array.isArray(value) && value.every((item): item is number => typeof item === "number" && Number.isSafeInteger(item) && item > 0)) {
    return <SubmittedTags name={name} labels={value.map(id => lookups?.tags?.get(id) || `标签 #${id}`)} />
  }
  if (fieldKey === "tagNames" && Array.isArray(value) && value.every((item): item is string => typeof item === "string")) {
    return <SubmittedTags name={name} labels={value} />
  }
  if (fieldKey === "coverUrl" && (value === null || typeof value === "string")) {
    return <div className="min-w-0 space-y-1.5 text-sm"><p className="font-medium">{name}</p><CoverThumbnail url={value} label={name} /></div>
  }
  if (value !== null && typeof value === "object") {
    const entries = Array.isArray(value) ? value.map((item, index) => [String(index + 1), item] as const) : Object.entries(value)
    return <details className="rounded-lg border p-3" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">{name} · {entries.length} 项</summary>
      {open && <div className="mt-3 space-y-3">{entries.map(([key, item]) => <SubmittedValue key={key} fieldKey={Array.isArray(value) ? undefined : key} name={fields[key] || key} value={item} depth={depth + 1} lookups={lookups} />)}</div>}
    </details>
  }
  const text = formatScalarField(fieldKey, value, lookups)
  return <div className="min-w-0 text-sm"><p className="mb-1 font-medium">{name}</p>{text.length > 10000
    ? <details onToggle={event => setOpen(event.currentTarget.open)}><summary className="cursor-pointer">展开内容（{text.length.toLocaleString()} 字符）</summary>{open && <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-sans">{text}</pre>}</details>
    : <p className="whitespace-pre-wrap break-words text-muted-foreground">{text}</p>}</div>
}

function useReviewLookups(enabled: boolean): ReviewLookups {
  const { request } = useNovelAccess()
  const [lookups, setLookups] = useState<ReviewLookups>({ tags: null, authors: null, platforms: null })
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void Promise.allSettled([
      readAllContent<ContentTag>(request, "/api/v5/tags", controller.signal),
      readAllContent<ContentAuthor>(request, "/api/v5/authors", controller.signal),
      readAllContent<ContentPlatform>(request, "/api/v5/platforms", controller.signal),
    ]).then(([tagsResult, authorsResult, platformsResult]) => {
      if (controller.signal.aborted) return
      setLookups({
        tags: tagsResult.status === "fulfilled" ? new Map(tagsResult.value.map(tag => [tag.id, tag.name])) : null,
        authors: authorsResult.status === "fulfilled" ? new Map(authorsResult.value.map(author => [author.id, author.name || `作者 #${author.id}`])) : null,
        platforms: platformsResult.status === "fulfilled" ? new Map(platformsResult.value.map(platform => [platform.id, platform.name])) : null,
      })
    })
    return () => controller.abort()
  }, [enabled, request])
  return lookups
}

function useNovelInfo(novelId: number | null, cache?: { current: Map<number, Novel> }) {
  const { request } = useNovelAccess()
  const cached = novelId !== null ? cache?.current.get(novelId) : undefined
  const [loaded, setLoaded] = useState<{ novelId: number; novel?: Novel; error?: string } | null>(
    cached ? { novelId: novelId!, novel: cached } : null,
  )
  useEffect(() => {
    if (novelId === null) return
    const cachedNovel = cache?.current.get(novelId)
    if (cachedNovel) setLoaded({ novelId, novel: cachedNovel })
    const controller = new AbortController()
    request<Novel>(`/api/v5/novelinfo?id=${novelId}`, controller.signal)
      .then(novel => {
        if (controller.signal.aborted) return
        cache?.current.set(novelId, novel)
        setLoaded({ novelId, novel })
      })
      .catch(reason => {
        if (!controller.signal.aborted && !cachedNovel) {
          setLoaded({ novelId, error: contentErrorMessage(reason, "原小说资料加载失败。") })
        }
      })
    return () => controller.abort()
  }, [novelId, request, cache])
  if (loaded?.novelId === novelId) return loaded
  if (cached && novelId !== null) return { novelId, novel: cached }
  return null
}

const novelFieldOrder = ["title", "status", "authorId", "platformId", "tagIds", "coverUrl", "summary"]
const normalizeTagList = (value: unknown) =>
  Array.isArray(value) ? Array.from(new Set(value.filter((item): item is number => typeof item === "number" && Number.isSafeInteger(item) && item > 0))).sort((a, b) => a - b) : []
const normalizeTagNameList = (value: unknown) =>
  Array.isArray(value) ? Array.from(new Set(value.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean))) : []
const normalizeText = (value: unknown) => (typeof value === "string" ? value.trim() : "")

function diffItems<T>(beforeItems: T[], afterItems: T[]) {
  const beforeSet = new Set(beforeItems), afterSet = new Set(afterItems)
  return {
    removed: beforeItems.filter(item => !afterSet.has(item)),
    added: afterItems.filter(item => !beforeSet.has(item)),
    kept: afterItems.filter(item => beforeSet.has(item)),
  }
}

function getTagDiff(beforeIdsValue: unknown, afterIdsValue: unknown, afterNamesValue: unknown, lookups: ReviewLookups) {
  const tagLabel = (id: number) => lookups.tags?.get(id) || `标签 #${id}`
  const beforeIds = normalizeTagList(beforeIdsValue)
  const afterIds = normalizeTagList(afterIdsValue)
  if (Array.isArray(afterNamesValue)) {
    const beforeLabels = Array.from(new Set(beforeIds.map(tagLabel)))
    const afterLabels = Array.from(new Set([...afterIds.map(tagLabel), ...normalizeTagNameList(afterNamesValue)]))
    return diffItems(beforeLabels, afterLabels)
  }
  const { removed, added, kept } = diffItems(beforeIds, afterIds)
  return { removed: removed.map(tagLabel), added: added.map(tagLabel), kept: kept.map(tagLabel) }
}

function isNovelFieldChanged(key: string, current: Record<string, unknown>, payload: Record<string, unknown>, lookups: ReviewLookups) {
  if (key === "tagIds") {
    const { removed, added } = getTagDiff(current.tagIds, payload.tagIds, payload.tagNames, lookups)
    return removed.length > 0 || added.length > 0
  }
  if (key === "authorId" && typeof payload.authorName === "string" && payload.authorId == null) {
    return formatScalarField("authorId", current.authorId, lookups) !== (normalizeText(payload.authorName) || "未设置")
  }
  if (key === "title" || key === "summary" || key === "coverUrl") {
    return normalizeText(current[key]) !== normalizeText(payload[key])
  }
  return (current[key] ?? null) !== (payload[key] ?? null)
}

function NovelFieldDiffRow({ fieldKey, current, payload, lookups }: { fieldKey: string; current: Record<string, unknown>; payload: Record<string, unknown>; lookups: ReviewLookups }) {
  const label = fields[fieldKey] || fieldKey
  const before = current[fieldKey]
  const after = payload[fieldKey]
  if (fieldKey === "title" || fieldKey === "summary") {
    return <div className="novel-history-view">
      <UnifiedDiffCard spec={{ title: label, build: () => buildTextDiffModel(normalizeText(before), normalizeText(after)) }} />
    </div>
  }
  if (fieldKey === "coverUrl") {
    return <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">{label}</p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="space-y-1"><span className="text-xs text-muted-foreground">修改前</span><CoverThumbnail url={typeof before === "string" ? before : null} label="修改前封面" /></div>
        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <div className="space-y-1"><span className="text-xs text-muted-foreground">修改后</span><CoverThumbnail url={typeof after === "string" ? after : null} label="修改后封面" /></div>
      </div>
    </div>
  }
  if (fieldKey === "tagIds") {
    const { removed, added, kept } = getTagDiff(current.tagIds, payload.tagIds, payload.tagNames, lookups)
    return <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {removed.map(name => <Badge key={`del-${name}`} variant="outline" className="border-red-200 bg-red-50 text-red-700 line-through dark:border-red-800 dark:bg-red-950 dark:text-red-300">− {name}</Badge>)}
        {added.map(name => <Badge key={`add-${name}`} variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">+ {name}</Badge>)}
        {kept.map(name => <Badge key={`keep-${name}`} variant="secondary">{name}</Badge>)}
        {!removed.length && !added.length && !kept.length && <span className="text-muted-foreground">未设置</span>}
      </div>
    </div>
  }
  const beforeText = formatScalarField(fieldKey, before, lookups)
  const afterText = fieldKey === "authorId" && typeof payload.authorName === "string" && payload.authorId == null
    ? normalizeText(payload.authorName) || "未设置"
    : formatScalarField(fieldKey, after, lookups)
  return <div className="space-y-1.5 rounded-lg border p-3 text-sm">
    <p className="font-medium">{label}</p>
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded bg-red-50 px-2 py-0.5 text-red-700 line-through dark:bg-red-950 dark:text-red-300">{beforeText}</span>
      <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{afterText}</span>
    </div>
  </div>
}

function SubmittedPayload({ item, lookups, novelCache }: { item: ReviewItem; lookups: ReviewLookups; novelCache?: { current: Map<number, Novel> } }) {
  const payload = item.payload
  const isNovelUpdate = item.path === "/api/v2/novelinfo" && item.method === "PUT" && item.status !== "approved"
  const rawNovelId = isNovelUpdate ? Number(new URLSearchParams(item.query).get("id") || payload?.id) : NaN
  const novelId = Number.isSafeInteger(rawNovelId) && rawNovelId > 0 ? rawNovelId : null
  const live = useNovelInfo(novelId, novelCache)

  if (!payload) return null
  if (novelId !== null) {
    if (!live) return <Skeleton className="h-40 w-full" />
    if (live.novel) {
      const current = live.novel as Record<string, unknown>
      const rawKeys = Object.keys(payload).filter(key => key !== "id")
      const keys = rawKeys.filter(key => !(key === "tagNames" && rawKeys.includes("tagIds")) && !(key === "authorName" && rawKeys.includes("authorId")))
        .map(key => key === "tagNames" ? "tagIds" : key === "authorName" ? "authorId" : key)
      keys.sort((a, b) => {
        const ai = novelFieldOrder.indexOf(a), bi = novelFieldOrder.indexOf(b)
        return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
      })
      const changed = keys.filter(key => isNovelFieldChanged(key, current, payload, lookups))
      return <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">《{live.novel.title}》</span>
          <Badge variant="outline">{changed.length > 0 ? `共 ${changed.length} 项改动` : "无字段改动"}</Badge>
        </div>
        {changed.length === 0 ? <p className="text-sm text-muted-foreground">提交内容与当前书库中的资料完全一致。</p>
          : <div className="space-y-3">{changed.map(key => <NovelFieldDiffRow key={key} fieldKey={key} current={current} payload={payload} lookups={lookups} />)}</div>}
      </div>
    }
  }
  const hasTagNames = Array.isArray(payload.tagNames)
  const hasEmptyTagIds = Array.isArray(payload.tagIds) && payload.tagIds.length === 0
  return <div className="space-y-4">
    {live?.error && <p className="text-xs text-muted-foreground">{live.error}以下为提交的完整内容。</p>}
    {Object.entries(payload)
      .filter(([key]) => !(key === "tagIds" && hasTagNames && hasEmptyTagIds) && !(key === "authorId" && typeof payload.authorName === "string" && payload.authorId == null))
      .map(([key, value]) => <SubmittedValue key={key} fieldKey={key} name={key === "tagNames" && hasEmptyTagIds ? fields.tagIds : key === "authorName" ? fields.authorId : fields[key] || key} value={value} lookups={lookups} />)}
  </div>
}

type IllustrationChange =
  | { kind: "upload"; image: Pick<NovelIllustration, "url" | "width" | "height"> }
  | { kind: "delete"; novelId: number; id: number }
  | { kind: "layout"; novelId: number; blocks: IllustrationBlock[] }
// An illustration submission is only a URL, a pair of ids or coordinates. It is
// shown as the picture or layout it stands for; one without the expected shape
// is left to the plain field list.
function illustrationChange(item: ReviewItem): IllustrationChange | null {
  if (item.path === "/api/v2/illustrations" && item.method === "POST") {
    const { url, width, height } = item.payload || {}
    return typeof url === "string" && isPositiveNumber(width) && isPositiveNumber(height) ? { kind: "upload", image: { url, width, height } } : null
  }
  const query = new URLSearchParams(item.query)
  const novelId = Number(query.get("novelId")), id = Number(query.get("id"))
  if (!Number.isSafeInteger(novelId) || novelId <= 0) return null
  if (item.path === "/api/v2/illustrations" && item.method === "DELETE") {
    return Number.isSafeInteger(id) && id > 0 ? { kind: "delete", novelId, id } : null
  }
  if (item.path === "/api/v2/illustration-layout" && item.method === "PUT") {
    const blocks = item.payload?.blocks
    return Array.isArray(blocks) && blocks.every(isIllustrationBlock) ? { kind: "layout", novelId, blocks } : null
  }
  return null
}
function useNovelIllustrations(novelId: number | null) {
  const { request } = useNovelAccess()
  const [loaded, setLoaded] = useState<{ novelId: number; images?: NovelIllustration[]; error?: string } | null>(null)
  useEffect(() => {
    if (novelId === null) return
    const controller = new AbortController()
    readAllContent<NovelIllustration>(request, `/api/v4/account/athub/novels/${novelId}/illustrations`, controller.signal)
      .then(images => { if (!controller.signal.aborted) setLoaded({ novelId, images }) })
      .catch(reason => { if (!controller.signal.aborted) setLoaded({ novelId, error: contentErrorMessage(reason, "插图加载失败。") }) })
    return () => controller.abort()
  }, [novelId, request])
  return loaded?.novelId === novelId ? loaded : null
}
const picture = "[&>img]:h-auto [&>img]:max-h-80 [&>img]:w-auto [&>img]:max-w-full [&>img]:rounded-lg"
function SubmittedIllustration({ item }: { item: ReviewItem }) {
  const change = illustrationChange(item)
  const library = useNovelIllustrations(change && change.kind !== "upload" ? change.novelId : null)
  if (!change) return null
  if (change.kind === "upload") return <div className={picture}><IllustrationImage image={change.image} label="提交的插图" preview /></div>
  if (!library) return <Skeleton className="h-40 w-full" />
  if (!library.images) return <p role="alert" className="text-sm text-destructive">{library.error}</p>
  const images = new Map(library.images.map(image => [image.id, image]))
  if (change.kind === "delete") {
    const image = images.get(change.id)
    return image ? <div className={picture}><IllustrationImage image={image} label="申请删除的插图" preview /></div>
      : <p className="text-sm text-muted-foreground">这张插图已不在作品中。</p>
  }
  return <IllustrationLayoutPreview blocks={change.blocks} images={images} label="提交的插图布局" />
}

const date = (value: string) => new Date(value).toLocaleString("zh-CN", { hour12: false })
const failure = (reason: unknown, login: string) => contentErrorMessage(reason, "请求失败，请重试。", { 401: login })
const subject = (item: ReviewItem) => `${operationNames[item.operation]} · ${endpointNames[item.path] || "内容"}`
// The content API explains a refused change only in English, so the status it
// answered with is put into words; its own sentence follows for the exact cause.
// A submission is refused as overtaken only when what it alters was removed or
// replaced, or what it removes was changed. That always has the same remedy, so
// it is given the remedy in place of that sentence.
function failureReason(item: ReviewItem) {
  const status = item.result_status
  const cause = typeof item.result === "object" && item.result !== null && "error" in item.result ? String(item.result.error) : ""
  const reason = status === 404 ? "提交涉及的内容已不存在"
    : status === 409 ? "与书库中的现有内容冲突"
    : status === 412 ? "提交要改动的内容在提交后已被删除或替换，或要删除的内容已有其他修改"
    : status === 413 ? "提交内容过大"
    : status === 422 ? "提交引用的封面或插图已不在图床中"
    : status !== undefined && status >= 400 && status < 500 ? "内容校验或引用检查未通过"
    : "内容未能写入书库"
  if (status === 412) return `${reason}，请按当前内容重新提交。`
  return cause ? `${reason}（${cause}）。` : `${reason}，请核对提交内容后重新提交。`
}

function ReviewBoard({ view }: { view: keyof typeof views }) {
  const { title, icon: TitleIcon, endpoint, login, list, pages } = views[view]
  const own = view === "submissions"
  const pathname = usePathname()
  const { ready: accessReady, authenticated } = useNovelAccess()
  const [user, setUser] = useState<AccountUser | null>(null)
  const [policy, setPolicy] = useState<RolePolicy | null>(null)
  const [denied, setDenied] = useState(false)
  const [status, setStatus] = useState<ReviewFilter>("all")
  const [offset, setOffset] = useState(0)
  const [items, setItems] = useState<ReviewItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<ReviewItem | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState("")
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [decisionError, setDecisionError] = useState("")
  const listCacheRef = useRef(new Map<string, { items: ReviewItem[]; total: number }>())
  const detailCacheRef = useRef(new Map<string, ReviewItem>())
  const novelCacheRef = useRef(new Map<number, Novel>())
  const lastRevisionRef = useRef(0)
  if (lastRevisionRef.current !== revision) {
    lastRevisionRef.current = revision
    listCacheRef.current.clear()
    detailCacheRef.current.clear()
    novelCacheRef.current.clear()
  }
  const lookups = useReviewLookups(authenticated && (own || (Boolean(policy) && !denied)))
  useEffect(() => {
    if (own || !accessReady || !authenticated) return
    const controller = new AbortController()
    void Promise.all([
      api<AccountUser>("/api/v1/user", { signal: controller.signal }),
      api<RolePolicy>("/api/v1/account/athub/permissions", { signal: controller.signal }),
    ]).then(([actor, permissions]) => {
      if (controller.signal.aborted) return
      setUser(actor); setPolicy(permissions)
      setDenied(actor.level < 3 || !hasOperation(permissions, "review"))
    }).catch(reason => { if (!controller.signal.aborted) { setDenied(true); setError(failure(reason, login)) } })
    return () => controller.abort()
  }, [own, accessReady, authenticated, login])
  useEffect(() => {
    if (!accessReady || !authenticated) { if (accessReady && !authenticated) setLoading(false); return }
    if (!own && (!policy || denied)) { if (denied) setLoading(false); return }
    const controller = new AbortController()
    const query = new URLSearchParams({ offset: String(offset) })
    if (status !== "all") query.set("status", status)
    const cacheKey = `${endpoint}|${status}|${offset}`
    const cached = listCacheRef.current.get(cacheKey)
    setError("")
    if (cached) {
      setItems(cached.items); setTotal(cached.total); setHasLoaded(true); setLoading(false)
    } else {
      setLoading(true)
    }
    api<{ items: ReviewItem[]; total: number }>(`${endpoint}?${query}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        listCacheRef.current.set(cacheKey, { items: result.items, total: result.total })
        setItems(result.items); setTotal(result.total); setHasLoaded(true)
      })
      .catch(reason => { if (!controller.signal.aborted && !cached) setError(failure(reason, login)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [own, accessReady, authenticated, endpoint, login, policy, denied, status, offset, revision])
  useEffect(() => {
    setDetailError(""); setNote("")
    if (!selected || !accessReady || !authenticated) { setDetail(null); setDetailLoading(false); return }
    const controller = new AbortController()
    const cacheKey = `${endpoint}|${selected}`
    const cached = detailCacheRef.current.get(cacheKey)
    if (cached) {
      setDetail(cached); setDetailLoading(false)
    } else {
      setDetailLoading(true)
    }
    api<ReviewItem>(`${endpoint}/${selected}`, { signal: controller.signal })
      .then(item => {
        if (controller.signal.aborted) return
        detailCacheRef.current.set(cacheKey, item)
        setDetail(item)
      })
      .catch(reason => { if (!controller.signal.aborted && !cached) { setDetail(null); setDetailError(failure(reason, login)) } })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
    return () => controller.abort()
  }, [endpoint, login, selected, accessReady, authenticated, revision])
  async function decide() {
    if (own || !detail || !decision || busy) return
    if (decision === "reject" && !note.trim()) { setDecisionError("请填写驳回原因。"); return }
    setBusy(true); setDecisionError("")
    try {
      const updated = await api<ReviewItem>(`${endpoint}/${detail.id}`, { method: "POST", body: JSON.stringify({ decision, note: note.trim() }) })
      setDetail(updated); setDecision(null); setRevision(value => value + 1)
      feedback.success(updated.status === "approved" ? "审核通过，内容已生效" : updated.status === "rejected" ? "已驳回提交" : "内容未能生效，请查看处理结果")
    } catch (reason) { setDecisionError(failure(reason, login)) }
    finally { setBusy(false) }
  }
  const canApprove = detail && policy && allowsEndpoint(policy, detail.operation, detail.method, detail.path) && detail.user_id !== user?.id
  const destructiveAlert = "border-red-200 bg-red-50/70 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 *:data-[slot=alert-description]:text-current"
  return <div className="max-w-6xl space-y-6 py-7">
    <div className="flex items-center gap-3"><TitleIcon aria-hidden="true" /><h1 className="text-2xl font-semibold">{title}</h1></div>
    {error && <Alert variant="destructive" className={destructiveAlert}><AlertDescription>{error}</AlertDescription></Alert>}
    {!accessReady ? <Skeleton className="h-60 w-full" /> : !authenticated ? <Card><CardContent className="flex flex-wrap items-center justify-between gap-4 py-6"><p className="text-sm text-muted-foreground">{login}</p><Button nativeButton={false} render={<Link href={`/login?return_to=${encodeURIComponent(pathname)}`} />}>登录</Button></CardContent></Card> : denied ? <Card><CardContent className="py-6">此页面仅供拥有审核权限的 LT3、LT4 用户使用。</CardContent></Card> : <>
      <ToggleGroup value={[status]} disabled={busy} variant="pill" aria-label="审核状态" className="flex-wrap" onValueChange={values => {
        if (!values[0]) return
        const nextStatus = values[0] as ReviewFilter
        const nextCached = listCacheRef.current.get(`${endpoint}|${nextStatus}|0`)
        setStatus(nextStatus); setOffset(0)
        setSelected(current => current && nextCached?.items.some(item => item.id === current) ? current : null)
      }}>
        {(Object.keys(filterNames) as ReviewFilter[]).map(value => {
          const Icon = filterStyles[value].icon
          return <Tooltip key={value}>
            <TooltipTrigger render={<ToggleGroupItem value={value} aria-label={filterNames[value]} className={`size-8 p-0 ${filterStyles[value].indicator}`} />}>
              <Icon aria-hidden="true" className={`size-4 ${filterStyles[value].color}`} />
            </TooltipTrigger>
            <TooltipContent>{filterNames[value]}</TooltipContent>
          </Tooltip>
        })}
      </ToggleGroup>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3" aria-label={list} aria-busy={loading}>
          {!hasLoaded && loading ? <Skeleton className="h-60 w-full" /> : !error && !items.length ? <Card className={`transition-opacity duration-150 ${loading ? "opacity-60" : ""}`}><CardContent className="py-6 text-center text-muted-foreground">{status === "all" ? "暂无提交" : `暂无${statuses[status]}提交`}</CardContent></Card> :
            <div className={`space-y-3 transition-opacity duration-150 ${loading ? "pointer-events-none opacity-60" : ""}`}>
              {items.map(item => <Card key={item.id} onClick={() => setSelected(item.id)} className={`cursor-pointer transition-colors hover:bg-muted/40 ${selected === item.id ? "ring-1 ring-primary bg-muted/20" : ""}`}><CardContent className="space-y-3 py-4">
                {own ? <div className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate font-medium">{subject(item)}</span><ReviewStatusBadge status={item.status} /></div> : <>
                  <div className="flex items-center gap-3"><UserAvatar src={item.contributor.avatar} name={item.contributor.name} decorative className="size-8 shrink-0" /><span className="min-w-0 flex-1 truncate font-medium">{item.contributor.name}</span><ReviewStatusBadge status={item.status} /></div>
                  <p className="text-sm">{subject(item)}</p>
                </>}
                <div className="flex flex-wrap items-center justify-between gap-2"><time className="text-xs text-muted-foreground">{date(item.created_at)}</time><Button variant="outline" size="sm" disabled={busy} onClick={event => { event.stopPropagation(); setSelected(item.id) }}>查看提交</Button></div>
              </CardContent></Card>)}
            </div>}
          <nav aria-label={pages} className="flex items-center justify-between gap-2 text-sm"><Button variant="outline" disabled={busy || loading || offset === 0} onClick={() => setOffset(value => value - 20)}>上一页</Button><span>{Math.floor(offset / 20) + 1} / {Math.max(1, Math.ceil(total / 20))}</span><Button variant="outline" disabled={busy || loading || offset + 20 >= total} onClick={() => setOffset(value => value + 20)}>下一页</Button></nav>
        </div>
        <Card className="min-w-0 self-start"><CardHeader><CardTitle><h2>提交详情</h2></CardTitle></CardHeader><CardContent className={`space-y-5 transition-opacity duration-150 ${detailLoading && detail ? "opacity-60" : ""}`}>
          {!selected ? <p className="text-sm text-muted-foreground">选择一项提交查看内容。</p> : detailError ? <Alert variant="destructive" className={destructiveAlert}><AlertDescription>{detailError}</AlertDescription></Alert> : !detail ? <Skeleton className="h-48 w-full" /> : <div key={detail.id} className="space-y-5">
            {!detail.payload && !illustrationChange(detail) && detail.query && <dl className="space-y-2">{Array.from(new URLSearchParams(detail.query)).map(([key, value]) => <div key={key} className="flex gap-3 text-sm"><dt>{key === "id" && detail.path === "/api/v2/illustrations" ? fields.imageId : fields[key] || key}</dt><dd>{value}</dd></div>)}</dl>}
            <SubmittedIllustration item={detail} />
            <SubmittedPayload item={detail} lookups={lookups} novelCache={novelCacheRef} />
            {!own && detail.status === "pending" && detail.user_id === user?.id && <p className="text-sm text-muted-foreground">不能审核自己的提交。</p>}
            {detail.status === "pending" ? own ? <div className="border-t pt-4 text-sm"><ReviewStatusBadge status={detail.status} /></div> : <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" className={rejectButton} disabled={busy || detail.user_id === user?.id} onClick={() => { setDecision("reject"); setDecisionError("") }}><X />驳回</Button>
              <Button className={approveButton} disabled={busy || !canApprove} onClick={() => { setDecision("approve"); setDecisionError("") }}><Check />通过并生效</Button>
            </div> : <div className="space-y-2 border-t pt-4 text-sm"><div className="flex flex-wrap items-center gap-2">
              <ReviewStatusBadge status={detail.status} />
              <span aria-hidden="true">·</span>
              <span className="inline-flex min-w-0 items-center gap-2">
                <UserAvatar src={detail.reviewer?.avatar} name={detail.reviewer?.name || "审核人员"} decorative className="size-6 shrink-0" />
                <span className="truncate">{detail.reviewer?.name || "审核人员"}</span>
              </span>
              {detail.reviewed_at && <><span aria-hidden="true">·</span><time dateTime={detail.reviewed_at}>{date(detail.reviewed_at)}</time></>}
            </div>{detail.note && <p className="whitespace-pre-wrap break-words">{detail.note}</p>}{detail.status === "failed" && <p className="break-words text-destructive">{failureReason(detail)}</p>}</div>}
          </div>}
        </CardContent></Card>
      </div>
    </>}
    {!own && <Dialog open={Boolean(decision)} onOpenChange={open => { if (!open && !busy) setDecision(null) }}>
      <DialogContent showCloseButton={!busy}><DialogHeader><DialogTitle>{decision === "approve" ? "通过这项提交？" : "驳回这项提交？"}</DialogTitle><DialogDescription>{decision === "approve" ? "通过后，只将这项提交改动的内容写入正式书库并记录变更历史；同一处在提交之后已有其他修改时，以这项提交为准，其余修改不受影响。" : "提交内容不会写入书库，提交者可以查看驳回原因。"}</DialogDescription></DialogHeader>
        <label className="space-y-2 text-sm"><span>{decision === "reject" ? "驳回原因" : "审核备注（可选）"}</span><Textarea aria-label={decision === "reject" ? "驳回原因" : "审核备注"} maxLength={1000} value={note} disabled={busy} onChange={event => setNote(event.target.value)} /></label>
        {decisionError && <Alert variant="destructive"><AlertDescription>{decisionError}</AlertDescription></Alert>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setDecision(null)}>取消</Button><Button variant={decision === "reject" ? "destructive" : "default"} className={decision === "approve" ? approveButton : undefined} disabled={busy} onClick={() => void decide()}>{busy ? "处理中…" : decision === "approve" ? "确认通过" : "确认驳回"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>}
  </div>
}

export function NovelReviews() { return <ReviewBoard view="reviews" /> }
export function NovelSubmissions() { return <ReviewBoard view="submissions" /> }
