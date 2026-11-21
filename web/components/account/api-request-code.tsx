import { cn } from "cn"
import { publicEndpointPath } from "@/lib/athub/athub-permissions"

const methodColors: Record<string, string> = {
  GET: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  HEAD: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  POST: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  PUT: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  PATCH: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  DELETE: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
  OPTIONS: "bg-slate-500/10 text-slate-700 dark:text-slate-400",
}

const endpointColors: Record<string, string> = {
  "/api/v5/novelinfo": "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  "/api/v5/platforms": "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  "/api/v4/history": "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "/api/v5/authors": "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "/api/v5/content": "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "/api/v4/account/athub/novels/{id}/illustrations": "bg-pink-500/10 text-pink-700 dark:text-pink-300",
  "/api/v4/account/athub/novels/{id}/illustrations/{illustrationId}": "bg-pink-500/10 text-pink-700 dark:text-pink-300",
  "/api/v5/tags": "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  "/api/v5/toc": "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  "/api/v4/contributors": "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  "/api/v5/volumes": "bg-purple-500/10 text-purple-700 dark:text-purple-300",
  "/api/v5/upload": "bg-lime-500/10 text-lime-700 dark:text-lime-300",
  "/api/v4/account/athub/novels/{id}/illustration-layout": "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
  "/api/v4/account/athub/cover": "bg-rose-500/10 text-rose-700 dark:text-rose-300",
}

const fallbackEndpointColors = [
  "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  "bg-pink-500/10 text-pink-700 dark:text-pink-300",
  "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
]

function endpointColor(displayPath: string) {
  if (endpointColors[displayPath]) return endpointColors[displayPath]
  let hash = 0
  for (let i = 0; i < displayPath.length; i++) hash = (hash * 31 + displayPath.charCodeAt(i)) >>> 0
  return fallbackEndpointColors[hash % fallbackEndpointColors.length]
}

export function APIRequestCode({ method, path, className }: { method: string; path: string; className?: string }) {
  const displayPath = publicEndpointPath(path, method)
  return <span className={cn("inline-flex items-center gap-3 font-mono text-xs", className)}>
    <span className={cn("inline-flex min-w-14 shrink-0 justify-center rounded-md px-2 py-1 font-semibold", methodColors[method.toUpperCase()] || "bg-muted text-muted-foreground")}>{method}</span>
    <code className={cn("min-w-0 break-all rounded-md px-2 py-1", endpointColor(displayPath))}>{displayPath}</code>
  </span>
}

export function HTTPStatusCode({ status }: { status: number | null }) {
  const color = status === null ? "bg-muted text-muted-foreground"
    : status >= 500 ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
    : status >= 400 ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
    : status >= 300 ? "bg-sky-500/10 text-sky-700 dark:text-sky-400"
    : status >= 200 ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : "bg-muted text-muted-foreground"

  return <span className={cn("inline-flex min-w-12 justify-center whitespace-nowrap rounded-md px-2 py-1 font-mono text-xs font-medium tabular-nums", color)}>{status ?? "处理中"}</span>
}
