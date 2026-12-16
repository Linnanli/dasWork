import { useState } from 'react'
import { LockKeyholeIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  FieldError,
  FieldDescription,
  Field,
  FieldContent,
  FieldLabel
} from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectItem,
  SelectValue
} from '@/components/ui/select'
import {
  browserManageSchema,
  browserRuleOrigin,
  type BrowserSettingsPolicy,
  type BrowserRuleCell,
  type BrowserSiteRules,
  type BrowserPermission,
  type AiPermission,
  type AiDecision
} from '../../../../../shared/browserWorkspaceApi'
import { lockMessages, type Manage } from './useBrowserSettings'
import { permissionNames } from './browserReferenceContext'

type Props = { rules: BrowserSiteRules; manage: Manage }
const decisions = { ask: '询问', allow: '始终允许', block: '阻止' }
const aiNames = { access: '浏览网站', downloads: '下载文件', uploads: '上传文件' }
const choices = { ask: '询问', block: '阻止' }
const defaults = { default: '使用默认设置' }

export function Choice<T extends string>({
  label,
  value,
  items,
  disabled,
  disabledItem,
  change
}: {
  label: string
  value: T
  items: Partial<Record<T, string>>
  disabled?: boolean
  disabledItem?: T
  change: (key: T) => void
}): React.JSX.Element {
  return (
    <Select
      disabled={disabled}
      value={value}
      onValueChange={(key) => {
        if (key !== value) change(key as T)
      }}
    >
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.keys(items).map((key) => (
          <SelectItem key={key} value={key} disabled={disabledItem === key}>
            {items[key as T]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function Row({
  label,
  hint,
  children
}: {
  label: string
  hint?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Field orientation="horizontal" className="flex-wrap items-center justify-between gap-3 py-3.5">
      <FieldContent className="min-w-36 flex-1">
        <FieldLabel className="font-medium leading-5">{label}</FieldLabel>
        {hint && (
          <FieldDescription className="break-all text-[13px] leading-5">{hint}</FieldDescription>
        )}
      </FieldContent>
      {children}
    </Field>
  )
}
function AddRule({
  kind,
  manage,
  rules,
  policy
}: Props & {
  kind: 'site' | 'ai' | 'restricted'
  policy?: BrowserSettingsPolicy
}): React.JSX.Element {
  const [input, setInput] = useState('')
  const [permission, setPermission] = useState<AiPermission | BrowserPermission>(
    kind === 'ai' ? 'access' : 'notifications'
  )
  const [decision, setDecision] = useState<AiDecision>('block')
  const [error, setError] = useState('')
  const host = kind === 'restricted'
  const typedOrigin =
    kind === 'ai' ? browserRuleOrigin(input.trim().replace(/\/$/, ''))?.origin : undefined
  const cell = policy?.sites.find((site) => site.origin === typedOrigin)?.fields[
    permission as AiPermission
  ]
  const locked = kind === 'ai' && (policy?.control || cell?.lock)
  const allowed = kind === 'ai' && policy?.defaults[permission as AiPermission].value === 'allow'
  const effectiveDecision =
    allowed || (decision === 'allow' && cell?.noPersistent) ? 'block' : decision
  const label = host ? '受限主机名' : kind === 'site' ? '网站地址' : 'AI 网站地址'
  return (
    <form
      className="space-y-2 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (locked) return
        const url = URL.parse(input.trim())
        const origin =
          url &&
          !url.username &&
          !url.password &&
          url.pathname === '/' &&
          !url.search &&
          !url.hash &&
          (kind === 'ai' || !url.hostname.includes('*'))
            ? url.origin
            : ''
        const result = browserManageSchema.safeParse({
          version: 1,
          command: host
            ? { action: 'restricted', host: input, remove: false }
            : {
                action: kind === 'ai' ? 'aiException' : 'siteException',
                origin,
                permission,
                decision: effectiveDecision
              }
        })
        if (!result.success) {
          setError(
            host
              ? '请输入主机名，不含协议、路径或端口。'
              : '请填写完整的 HTTP 或 HTTPS 来源，可含端口，不含路径。'
          )
          return
        }
        setError('')
        const command = result.data.command
        if (
          command.action === 'aiException' &&
          command.decision === 'ask' &&
          rules.ai.defaults[command.permission] === 'allow'
        )
          manage({ ...command, decision: 'default' })
        else manage(command)
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 min-w-36 flex-1"
          aria-label={label}
          placeholder={
            host ? 'example.com' : kind === 'site' ? 'https://example.com' : 'https://*.example.com'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {!host && (
          <>
            <Choice
              label={label + '权限'}
              items={kind === 'ai' ? aiNames : permissionNames}
              value={permission}
              change={(key) => {
                setPermission(key)
                setDecision('block')
              }}
            />
            <Choice
              label={label + '规则'}
              items={kind === 'site' ? choices : allowed ? { block: '阻止' } : decisions}
              disabled={!!locked}
              disabledItem={cell?.noPersistent ? 'allow' : undefined}
              value={effectiveDecision}
              change={setDecision}
            />
          </>
        )}
        <Button type="submit" size="sm" variant="secondary" disabled={!input.trim() || !!locked}>
          {host ? '添加限制' : '添加例外'}
        </Button>
      </div>
      {locked && <FieldDescription>{lockMessages[locked]}</FieldDescription>}
      {error && <FieldError role="alert">{error}</FieldError>}
    </form>
  )
}

export function SiteRuleFields({
  rules,
  currentOrigin,
  manage,
  full
}: Props & { currentOrigin?: string; full?: boolean }): React.JSX.Element {
  const permissions = ['notifications', 'geolocation'] as const
  return (
    <div className="space-y-2 border-t pt-3">
      {!full && <h4>站点权限</h4>}
      <p className="text-muted-foreground">
        同一账号的所有窗口共用这些设置。允许一次仅对当前页面生效。
      </p>
      {permissions.map((permission) => {
        const label = '默认' + permissionNames[permission]
        return (
          <Row key={permission} label={label}>
            <Choice
              label={label}
              items={choices}
              value={rules.defaults[permission]}
              change={(decision) => manage({ action: 'siteDefault', permission, decision })}
            />
          </Row>
        )
      })}
      {currentOrigin && <p className="break-all">{currentOrigin}</p>}
      {currentOrigin &&
        permissions.map((permission) => {
          const label = '此站点的' + permissionNames[permission]
          return (
            <Row key={permission} label={label}>
              <Choice
                label={label}
                items={{ ...defaults, ...choices }}
                value={
                  rules.exceptions.find(
                    (item) => item.permission === permission && item.origin === currentOrigin
                  )?.decision ?? 'default'
                }
                change={(decision) =>
                  manage({ action: 'siteException', origin: currentOrigin, permission, decision })
                }
              />
            </Row>
          )
        })}
      {full && <AddRule kind="site" rules={rules} manage={manage} />}
      {rules.exceptions
        .filter((rule) => rule.origin !== currentOrigin)
        .map(({ origin, permission, decision }) => (
          <div key={origin + permission} className="flex items-center justify-between gap-3">
            <span className="break-all">
              {origin} · {permissionNames[permission]} · {choices[decision]}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                manage({ action: 'siteException', origin, permission, decision: 'default' })
              }
            >
              移除例外
            </Button>
          </div>
        ))}
    </div>
  )
}

function RuleRow({
  permission,
  cell,
  origin,
  global,
  manage
}: {
  permission: AiPermission
  cell: BrowserRuleCell
  origin?: string
  global: AiDecision
  manage: Manage
}): React.JSX.Element {
  const label = aiNames[permission]
  const reason = cell.lock
    ? lockMessages[cell.lock]
    : cell.noPersistent
      ? '组织策略不允许在此选择“始终允许”。'
      : undefined
  return (
    <Row
      label={label}
      hint={
        (origin || reason) && (
          <>
            {origin}
            {reason && (
              <span className="flex items-center gap-1">
                <LockKeyholeIcon className="size-3 shrink-0" aria-hidden />
                {reason}
              </span>
            )}
          </>
        )
      }
    >
      {cell.lock === 'access' ? (
        <span aria-label={reason}>—</span>
      ) : (
        <Choice<AiDecision | 'default'>
          label={origin ? origin + ' ' + label : label}
          value={cell.value}
          disabled={!!cell.lock}
          disabledItem={cell.noPersistent ? 'allow' : undefined}
          items={
            origin
              ? {
                  ...defaults,
                  ...(global === 'allow' && cell.value !== 'ask'
                    ? { allow: decisions.allow, block: decisions.block }
                    : decisions)
                }
              : decisions
          }
          change={(decision) => {
            if (origin)
              manage({
                action: 'aiException',
                permission,
                origin,
                decision: decision === 'ask' && global === 'allow' ? 'default' : decision
              })
            else if (decision !== 'default') manage({ action: 'aiDefault', permission, decision })
          }}
        />
      )}
    </Row>
  )
}

export function AiRuleFields({
  rules,
  manage,
  policy
}: Props & { policy: BrowserSettingsPolicy }): React.JSX.Element {
  const ai = rules.ai
  const permissions = ['access', 'downloads', 'uploads'] as const
  return (
    <>
      <FieldDescription>
        规则按协议、主机和端口匹配。*. 仅匹配子域，**. 也包含主域。强制限制优先。
      </FieldDescription>
      {permissions.map((permission) => (
        <RuleRow
          key={permission}
          permission={permission}
          cell={policy.defaults[permission]}
          global={ai.defaults[permission]}
          manage={manage}
        />
      ))}
      <AddRule kind="ai" rules={rules} manage={manage} policy={policy} />
      {policy.sites.map(({ origin, fields }) =>
        permissions.map((permission) => {
          const cell = fields[permission]
          if (
            !cell.lock &&
            !cell.noPersistent &&
            !ai.exceptions.some((item) => item.origin === origin && item.permission === permission)
          )
            return null
          return (
            <RuleRow
              key={origin + permission}
              origin={origin}
              permission={permission}
              cell={cell}
              global={ai.defaults[permission]}
              manage={manage}
            />
          )
        })
      )}
      <div className="space-y-1 pt-4">
        <h4 className="font-medium">受限站点</h4>
        <FieldDescription>
          限制 AI 操作和网页批注，不影响手动访问。按主机名精确匹配，移除后仍遵循强制限制。
        </FieldDescription>
        <AddRule kind="restricted" rules={rules} manage={manage} />
        {policy.mandatoryHosts.map((host) => (
          <div key={host} className="flex items-center justify-between gap-2">
            <span className="break-all">{host}</span>
            <span className="flex items-center gap-1 text-muted-foreground">
              <LockKeyholeIcon className="size-3" aria-hidden />
              {lockMessages.managed}
            </span>
          </div>
        ))}
        {ai.restricted
          .filter((host) => !policy.mandatoryHosts.includes(host))
          .map((host) => (
            <div key={host} className="flex items-center justify-between gap-2">
              <span className="break-all">{host}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={'移除限制 ' + host}
                onClick={() => manage({ action: 'restricted', host, remove: true })}
              >
                移除
              </Button>
            </div>
          ))}
      </div>
    </>
  )
}
