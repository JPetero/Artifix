import { create } from "zustand"

import {
  createProject,
  deleteProject,
  listProjects,
  renameProject,
  touchProject,
} from "./actions"
import { unwrap, type ActionResult } from "./action-result"

export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

type ProjectsState = {
  projects: Project[]
  /** True once the first listProjects() answer arrived. */
  loaded: boolean
  /** The last failed project action, for the dock's error line. */
  error: string | null
  /** Loads the user's projects from the server; later calls refresh them. */
  load: () => Promise<void>
  create: (name: string) => Project
  rename: (id: string, name: string) => void
  remove: (id: string) => void
  touch: (id: string) => void
  clearError: () => void
}

const MAX_NAME = 80

/** A lower-case UUIDv4, which the server requires for project ids. */
function newId(): string {
  const random: Crypto = globalThis.crypto
  if (typeof random.randomUUID === "function") return random.randomUUID()
  // Insecure contexts (plain http) lack randomUUID; getRandomValues is still there.
  const bytes = random.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

/**
 * Puts `row` in place of the project `id` (removes it when undefined). A row
 * that is not in the list goes before the first older project.
 */
function place(
  projects: Project[],
  id: string,
  row: Project | undefined
): Project[] {
  if (!row) return projects.filter((p) => p.id !== id)
  if (projects.some((p) => p.id === id))
    return projects.map((p) => (p.id === id ? row : p))
  const at = projects.findIndex((p) => p.updatedAt <= row.updatedAt)
  return at < 0
    ? [...projects, row]
    : [...projects.slice(0, at), row, ...projects.slice(at)]
}

/**
 * The user's projects, kept in MongoDB. Every change shows at once and is
 * rolled back, with `error` set, if the server refuses it. `create` stays
 * synchronous: the id is chosen here so the caller can open the project.
 */
export const useProjects = create<ProjectsState>()((set, get) => {
  /** Each project as the server last confirmed it; absent until its create succeeds. */
  const confirmed = new Map<string, Project>()
  /** The latest change per project. Only it may roll the row back. */
  const latest = new Map<string, number>()
  let changes = 0

  /**
   * Applies one optimistic change (`next` undefined removes the row) and sends
   * it. Next runs server actions one at a time per client, so answers arrive
   * in order: a success records what the server now holds, and a failure
   * restores that state only when no later change has replaced the row. A
   * refused create is never put back, even by a later change's rollback.
   */
  const change = (
    id: string,
    next: Project | undefined,
    send: () => Promise<ActionResult<unknown>>,
    clearError = true
  ) => {
    const n = ++changes
    latest.set(id, n)
    set((state) => ({
      ...(clearError ? { error: null } : {}),
      projects: place(state.projects, id, next),
    }))
    send()
      .then(unwrap)
      .then(
        () => {
          if (next) confirmed.set(id, next)
          else confirmed.delete(id)
          if (latest.get(id) === n) latest.delete(id)
        },
        (caught: unknown) =>
          set((state) => {
            if (latest.get(id) !== n) return { error: message(caught) }
            latest.delete(id)
            return {
              error: message(caught),
              projects: place(state.projects, id, confirmed.get(id)),
            }
          })
      )
  }

  return {
    projects: [],
    loaded: false,
    error: null,
    load: async () => {
      try {
        const projects = unwrap(await listProjects())
        for (const project of projects) confirmed.set(project.id, project)
        set((state) => {
          // A row whose change is still in flight keeps its optimistic
          // state: this list may have been read before that change (a
          // second load, e.g. React's development double effect, answered
          // while a create was pending used to drop the new project).
          const current = new Map(state.projects.map((p) => [p.id, p]))
          let next = projects.filter((p) => !latest.has(p.id))
          for (const id of latest.keys()) {
            const row = current.get(id)
            if (row) next = place(next, id, row)
          }
          return { projects: next, loaded: true }
        })
      } catch (caught) {
        set({ error: message(caught), loaded: true })
      }
    },
    create: (name) => {
      const now = Date.now()
      const project: Project = {
        id: newId(),
        name: name.trim().slice(0, MAX_NAME) || "Untitled",
        createdAt: now,
        updatedAt: now,
      }
      change(project.id, project, () =>
        createProject({ id: project.id, name: project.name })
      )
      return project
    },
    rename: (id, name) => {
      const current = get().projects.find((p) => p.id === id)
      const next = name.trim().slice(0, MAX_NAME)
      if (!current || !next) return
      change(id, { ...current, name: next, updatedAt: Date.now() }, () =>
        renameProject({ id, name: next })
      )
    },
    remove: (id) => {
      if (!get().projects.some((p) => p.id === id)) return
      change(id, undefined, () => deleteProject(id))
    },
    touch: (id) => {
      const current = get().projects.find((p) => p.id === id)
      if (!current) return
      change(
        id,
        { ...current, updatedAt: Date.now() },
        () => touchProject(id),
        false
      )
    },
    clearError: () => set({ error: null }),
  }
})
