"use client"

import { useState } from "react"
import { AtSign, ChevronRight, KeyRound, LockKeyhole, LogOut, Mail, Settings2, ShieldAlert, ShieldCheck } from "lucide-react"
import { useAccountUser } from "@/components/account/account-shell"
import { UserAvatar } from "@/components/shared/user-avatar"
import { UserIdentityCard } from "@/components/account/account-identity-card"
import { UserManagementDialog, type UserAction } from "@/components/admin/user-management-dialog"
import { canManageUser, type ManagedUser } from "@/lib/admin/users"
import { Badge } from "@/components/ui/badge"
import { UserDeviceCard } from "@/components/admin/user-device-card"
import { ManagedUserKey } from "@/components/admin/managed-user-key"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

export function UserDetailsRow({ user, onSaved }: { user: ManagedUser; onSaved: (message: string) => void }) {
  const actor = useAccountUser()
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<UserAction | null>(null)
  const [keyLocked, setKeyLocked] = useState(false)
  const name = user.display_name || (user.email_is_alias ? "第三方登录用户" : user.email.split("@")[0])
  const self = actor.id === user.id
  const manageable = canManageUser(actor, user)
  const StatusIcon = user.is_active ? ShieldCheck : ShieldAlert
  const EmailIcon = user.email_is_alias ? AtSign : Mail
  const details = [
    {
      label: "账户状态",
      icon: <StatusIcon className={user.is_active ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"} aria-hidden="true" />,
      value: <><Badge variant={user.is_active ? "success" : "secondary"}>{user.is_active ? "已启用" : "已停用"}</Badge>{self && <Badge variant="outline">当前账户</Badge>}</>,
    },
    {
      label: user.email_is_alias ? "登录标识" : "电子邮箱",
      icon: <EmailIcon className={user.email_is_alias ? "text-indigo-600 dark:text-indigo-400" : "text-blue-600 dark:text-blue-400"} aria-hidden="true" />,
      value: user.email,
    },
    {
      label: "密码状态",
      icon: <LockKeyhole className="text-amber-600 dark:text-amber-400" aria-hidden="true" />,
      value: user.has_password ? "已设置密码" : "第三方登录 / 未设置密码",
    },
  ]
  return <Dialog open={open} onOpenChange={value => { if (!action && !keyLocked) setOpen(value) }}>
    <DialogTrigger className="managed-user-row" aria-label={`查看 ${name} 的详细信息`}>
      <UserAvatar src={user.avatar_url} name={name} className="size-11" decorative />
      <span className="managed-user-summary"><span className="managed-user-name">{name}</span><span className="managed-user-id">ID {user.numeric_id}{self ? " · 当前账户" : ""}</span></span>
      <Badge variant="outline" aria-label={`等级 ${user.level}`}>LT{user.level}</Badge>
      <Badge variant={user.is_active ? "success" : "secondary"}>{user.is_active ? "已启用" : "已停用"}</Badge>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </DialogTrigger>
    <DialogContent showCloseButton={!keyLocked} className="center-dialog managed-user-dialog">
      <DialogHeader className="managed-user-dialog-heading"><DialogTitle>用户详情</DialogTitle><DialogDescription>查看账户信息、管理登录权限。</DialogDescription></DialogHeader>
      <div className="managed-user-dialog-body">
        <div className="managed-user-profile">
          <section className="managed-user-panel managed-user-identity" aria-label="身份信息"><UserIdentityCard user={user} /></section>
          <section className="managed-user-login managed-user-panel" aria-label="登录信息">
            <h3><Settings2 className="size-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />账户管理</h3>
            <dl>{details.map(detail => <div key={detail.label}><dt>{detail.icon}<span>{detail.label}</span></dt><dd>{detail.value}</dd></div>)}</dl>
            <div className="managed-user-dialog-actions" inert={keyLocked}>
              {manageable ? <><Button variant="outline" onClick={() => setAction({ kind: "edit", user })}><Settings2 data-icon="inline-start" className="text-blue-600 dark:text-blue-400" />编辑</Button>{!self && <><Button variant="outline" onClick={() => setAction({ kind: "password", user })}><KeyRound data-icon="inline-start" className="text-amber-600 dark:text-amber-400" />重置密码</Button><Button variant="outline" onClick={() => setAction({ kind: "revoke", user })}><LogOut data-icon="inline-start" className="text-rose-600 dark:text-rose-400" />撤销登录</Button></>}</> : <p className="text-xs text-muted-foreground">{self ? "个人资料与密码请在用户中心修改" : "由超级管理员管理"}</p>}
            </div>
          </section>
        </div>
        {open && manageable && !self && <ManagedUserKey user={user} onSaved={onSaved} onLockChange={setKeyLocked} />}
        <UserDeviceCard device={user.last_login_device} />
      </div>
      {action && <UserManagementDialog action={action} onClose={() => setAction(null)} onSaved={message => { setAction(null); setOpen(false); onSaved(message) }} />}
    </DialogContent>
  </Dialog>
}
