import type { AppServerClient } from '@daswork/codex-app-server-client'
import type { LoginAccountParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/LoginAccountParams'
import type { LoginAccountResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/LoginAccountResponse'
import type { LogoutAccountResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/LogoutAccountResponse'
import { privateSessionSchema, type PrivateSession } from '../auth/SessionStore'
import {
  NativeCredentialLifetime,
  type NativeCredentialAuthority
} from './NativeCredentialLifetime'
import type { NativeSessionThreadBootstrapIntent } from './NativeThreadBootstrap'

type Owner = Readonly<
  Pick<NativeSessionThreadBootstrapIntent, 'enterpriseId' | 'subjectId' | 'sessionRef'>
>
type AccountClient = Pick<AppServerClient, 'request'>
const unavailable = (): Error => new Error('Native session credential unavailable')

/** Installs the original enterprise Key once in the owning app-server's memory. */
export class NativeSessionCredential {
  private readonly lifetime: NativeCredentialLifetime
  private client?: AccountClient

  constructor(
    private readonly owner: Owner,
    authority: NativeCredentialAuthority
  ) {
    this.lifetime = new NativeCredentialLifetime(authority)
    this.lifetime.watch()
  }

  async install(raw: PrivateSession, signal: AbortSignal, client: AccountClient): Promise<void> {
    this.lifetime.requireCurrent(signal)
    const parsed = privateSessionSchema.safeParse(raw)
    if (!parsed.success) throw unavailable()
    const session = parsed.data,
      credential = session.modelCredential
    if (
      this.client ||
      session.purpose !== 'NORMAL' ||
      session.user.state !== 'ACTIVE' ||
      session.enterpriseId !== this.owner.enterpriseId ||
      session.user.id !== this.owner.subjectId ||
      session.sessionRef !== this.owner.sessionRef ||
      Date.parse(session.expiresAt) !== this.lifetime.deadline ||
      credential?.state !== 'READY' ||
      Date.parse(credential.expiresAt) <= this.lifetime.now()
    )
      throw unavailable()
    this.client = client
    this.lifetime.limitTo(Date.parse(credential.expiresAt))
    try {
      this.lifetime.requireCurrent(signal)
      const result = await client.request<LoginAccountResponse>(
        'account/login/start',
        { type: 'apiKey', apiKey: credential.key } satisfies LoginAccountParams,
        5000
      )
      if (result?.type !== 'apiKey') throw unavailable()
      this.lifetime.requireCurrent(signal)
    } catch {
      // The native slot might already hold the Key when the acknowledgement is lost.
      await this.close().catch(() => undefined)
      throw unavailable()
    }
  }

  useConnection(client: AccountClient): void {
    this.lifetime.requireCurrent()
    if (!this.client) throw unavailable()
    this.client = client
  }

  async clearKey(): Promise<void> {
    await this.client?.request<LogoutAccountResponse>('account/logout', undefined, 1000)
  }

  close(): Promise<void> {
    return this.lifetime.close()
  }
}
