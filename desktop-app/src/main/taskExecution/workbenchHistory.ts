import type { AppServerHistoryClientLike } from '../conversations/AppServerThreadClient'
import type { TaskService } from './TaskService'

/** Never lists a personal/global CODEX_HOME or trusts a Renderer-supplied owner. */
export function workbenchHistory(tasks: TaskService): AppServerHistoryClientLike {
  return {
    async listAllThreads(input) {
      const owned = await tasks.listWorkbenchThreads()
      const rows = await Promise.all(
        owned.map(({ threadId }) =>
          tasks.withWorkbenchHistory(threadId, async (client) =>
            (await client.listAllThreads(input)).find((thread) => thread.id === threadId)
          )
        )
      )
      return rows.filter((thread) => thread !== undefined)
    },
    readThread: (id, input) =>
      tasks.withWorkbenchHistory(id, (client) => client.readThread(id, input)),
    listTurns: (id, input) =>
      tasks.withWorkbenchHistory(id, (client) => client.listTurns(id, input)),
    archiveThread: (id) => tasks.withWorkbenchHistory(id, (client) => client.archiveThread(id)),
    unarchiveThread: (id) => tasks.withWorkbenchHistory(id, (client) => client.unarchiveThread(id)),
    renameThread: (id, name) =>
      tasks.withWorkbenchHistory(id, (client) => client.renameThread(id, name)),
    getThreadGoal: (id) => tasks.withWorkbenchHistory(id, (client) => client.getThreadGoal(id)),
    clearThreadGoal: (id) => tasks.withWorkbenchHistory(id, (client) => client.clearThreadGoal(id))
  }
}
