"use client"

import { useEffect, useState, Suspense, useRef, useCallback, useMemo } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { useDatabase, useSyncStatus } from "@/components/db-provider"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { AppSidebar } from "@/components/app-sidebar"
import { AppHeader } from "@/components/app-header"
import { TasksMobileNav, NotesMobileNav } from "@/components/mobile-nav"
import { MobileSelector } from "@/components/mobile-selectors"
import { WorkspaceViewContent } from "@/components/workspace-view-content"
import { WorkspaceTabBar } from "@/components/workspace-tab-bar"
import { ObjectFullScreenView } from "@/components/object-full-screen-view"
import { ProjectHeader, ProjectEditor } from "@/components/views/projects-view"
import { Search, ListChecks, StickyNote } from "lucide-react"
import useEmblaCarousel from "embla-carousel-react"
import { TabPortalProvider } from "@/components/tab-portal-context"
import { TabToolbarProvider, type TabToolbarState } from "@/components/tab-toolbar-context"
import { TabObjectProvider } from "@/components/tab-object-context"
import { useIsMobile } from "@/hooks/use-mobile"
import type { TabKey } from "@/components/views/settings-view"
import type { Context, Person, Project, Task, Tag, UrgencyLevel, ViewKey, SavedView } from "@/lib/types"
import {
  createEmptyTab,
  createTabFromRoute,
  getSidebarActive,
  routeFromSearchParams,
  syncUrlToRoute,
  VIEW_TITLES,
  type TabRoute,
  type TabUiState,
  type WorkspaceTab,
} from "@/lib/workspace-tabs"
import { syncCalendarToStorage } from "@/lib/calendar-sync-client"
import { createGoogleEvent, updateGoogleEvent, deleteGoogleEvent } from "@/lib/google-calendar"
import { useTodaySectionFilter, isTaskForTodaySection } from "@/lib/today-filter"
import { isTaskVisibleByShowOnRule } from "@/lib/show-on-filter"
import { useGoogleCalendar } from "@/components/google-calendar-provider"
import { SaveViewDialog } from "./save-view-dialog"
import { TaskDetailDialog } from "@/components/task-detail-dialog"
import { usePreloadProjectImages } from "@/lib/image-cache"
import { holdBackTask } from "@/lib/sync-coordinator"
import { useSubscription } from "@/hooks/use-subscription"
import { PaywallDialog } from "@/components/paywall-dialog"
import { TourProvider } from "@/components/onboarding/tour-provider"
import {
  syncPublicPageSetting,
  unpublishPublicPageQuietly,
} from "@/lib/public-pages-client"
import { buildDuplicatedTask } from "@/lib/duplicate-task"

const CACHE_PREFIX = "tasker_cache_"
function getCachedData<T>(key: string, defaultVal: T): T {
  if (typeof window === "undefined") return defaultVal
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    return raw ? JSON.parse(raw) : defaultVal
  } catch {
    return defaultVal
  }
}
function setCachedData(key: string, data: any) {
  if (typeof window === "undefined") return
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(data))
  } catch (err) {
    console.warn("Failed to cache data to localStorage", err)
  }
}

// Minimal user shape that works with both Firebase User and cached user
interface AppUser {
  uid: string
  displayName: string | null
  email: string | null
  metadata?: { creationTime?: string }
}

interface AppContentProps {
  user: AppUser
  onSignOut: () => void
}

export function AppContent({ user, onSignOut }: AppContentProps) {
  const db = useDatabase()
  const syncStatus = useSyncStatus()
  const searchParams = useSearchParams()
  const router = useRouter()
  
  const { isPro, isLegacy } = useSubscription(user.uid, user.metadata?.creationTime)
  const [paywallOpen, setPaywallOpen] = useState(false)
  const [paywallFeature, setPaywallFeature] = useState("")
  
  const checkLimit = (feature: string, current: number, limit: number) => {
    if (!isPro && current >= limit) {
      setPaywallFeature(feature)
      setPaywallOpen(true)
      return false
    }
    return true
  }

  const [activeView, setActiveView] = useState<ViewKey>(() => {
    if (typeof window === "undefined") return "home"
    const v = new URLSearchParams(window.location.search).get("view") as ViewKey
    return v || "home"
  })

  const [activeSavedViewId, setActiveSavedViewId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null
    return new URLSearchParams(window.location.search).get("savedViewId")
  })

  const workspaceLabel =
    user.displayName?.trim() ||
    user.email?.split("@")[0]?.trim() ||
    "Your workspace"
  const workspaceInitial = (workspaceLabel[0] ?? "?").toUpperCase()

  // Initial filter states for drill-down
  const [initialContextId, setInitialContextId] = useState<string | undefined>()
  const [initialPersonId, setInitialPersonId] = useState<string | undefined>()
  const [initialTagId, setInitialTagId] = useState<string | undefined>()
  const [initialProjectId, setInitialProjectId] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined
    return new URLSearchParams(window.location.search).get("project") || undefined
  })
  const lastOpenProjectIdRef = useRef<string | undefined>(undefined)

  // Data state — split tasks into two efficient streams
  const [inboxTasks, setInboxTasks] = useState<Task[]>(() => getCachedData("inboxTasks", []))
  const [activeTasks, setActiveTasks] = useState<Task[]>(() => getCachedData("activeTasks", []))
  const [notes, setNotes] = useState<Task[]>(() => getCachedData("notes", []))
  const [projects, setProjects] = useState<Project[]>(() =>
    [...getCachedData<Project[]>("projects", [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  )
  usePreloadProjectImages(projects)
  const [persons, setPersons] = useState<Person[]>(() => getCachedData("persons", []))
  const [contexts, setContexts] = useState<Context[]>(() =>
    [...getCachedData<Context[]>("contexts", [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  )
  const [tags, setTags] = useState<Tag[]>(() => getCachedData("tags", []))
  const [urgencies, setUrgencies] = useState<UrgencyLevel[]>(() =>
    [...getCachedData<UrgencyLevel[]>("urgencies", [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  )
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => getCachedData("savedViews", []))
  const [editingView, setEditingView] = useState<SavedView | null>(null)
  const [activeSettingsTab, setActiveSettingsTab] = useState<TabKey>(() => {
    if (typeof window === "undefined") return "contexts"
    const t = new URLSearchParams(window.location.search).get("tab") as TabKey
    return t || "contexts"
  })
  useEffect(() => {
    const savedViewId = searchParams.get("savedViewId")
    if (savedViewId !== activeSavedViewId) {
      setActiveSavedViewId(savedViewId || null)
    }

    const tab = searchParams.get("tab") as TabKey
    if (tab && tab !== activeSettingsTab) {
      setActiveSettingsTab(tab)
    }
  }, [searchParams])

  // Listen to popstate for browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search)
      const view = params.get("view") as ViewKey
      if (view) {
        setActiveView(view)
      }
      setActiveSavedViewId(params.get("savedViewId") || null)
      const tab = params.get("tab") as TabKey
      if (tab) {
        setActiveSettingsTab(tab)
      }
      const project = params.get("project") || undefined
      setInitialProjectId(project)
      if (project) {
        lastOpenProjectIdRef.current = project
      } else if (view === "projects") {
        lastOpenProjectIdRef.current = undefined
      }
    }
    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [])

  // Auto-upgrade project bookmarks to native project view
  useEffect(() => {
    if (activeView === "saved-view" && activeSavedViewId && savedViews.length > 0) {
      const sv = savedViews.find(v => v.id === activeSavedViewId)
      if (sv && sv.project_id && sv.context_ids.length === 0 && !sv.person_id) {
        setActiveView("projects")
        setActiveSavedViewId(null)
        setInitialProjectId(sv.project_id)
        
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search)
          params.set("view", "projects")
          params.delete("savedViewId")
          const newUrl = `${window.location.pathname}?${params.toString()}`
          window.history.replaceState(null, "", newUrl)
        }
      }
    }
  }, [activeView, activeSavedViewId, savedViews])

  // Global Backspace navigation when not in an input
  useEffect(() => {
    const handleBackspace = (e: KeyboardEvent) => {
      if (e.key === "Backspace") {
        const active = document.activeElement
        const isInput =
          active &&
          (active.tagName === "INPUT" ||
            active.tagName === "TEXTAREA" ||
            active.tagName === "SELECT" ||
            (active as HTMLElement).isContentEditable)

        if (!isInput) {
          e.preventDefault()
          window.history.back()
        }
      }
    }
    window.addEventListener("keydown", handleBackspace)
    return () => window.removeEventListener("keydown", handleBackspace)
  }, [])

  // Subscriptions â€” targeted queries so IndexedDB does the heavy filtering.
  // A unified object is a note when `type === 'note'`; everything else (including
  // legacy docs with a missing type) is treated as a task.
  useEffect(() => {
    if (!db) return
    const isNote = (t: Task) => t.type === "note"
    const subs = [
      // Inbox: only unprocessed, non-archived open tasks (notes never appear in the inbox)
      db.tasks.find({ selector: { archived: false, processed: false } }).$.subscribe(
        docs => {
          const data = docs.map(d => d.toJSON()).filter(t => !isNote(t) && t.status !== "Done")
          setInboxTasks(data)
          setCachedData("inboxTasks", data)
        }
      ),
      // Non-archived objects split into tasks (Active) and notes
      db.tasks.find({ selector: { archived: false } }).$.subscribe(
        docs => {
          const all = docs.map(d => d.toJSON())
          const active = all.filter(t => !isNote(t))
          const n = all.filter(isNote)
          setActiveTasks(active)
          setNotes(n)
          setCachedData("activeTasks", active)
          setCachedData("notes", n)
        }
      ),
      db.projects.find().$.subscribe(docs => {
        const data = docs
          .map(d => d.toJSON())
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        setProjects(data)
        setCachedData("projects", data)
      }),
      db.persons.find().$.subscribe(docs => {
        const data = docs.map(d => d.toJSON())
        setPersons(data)
        setCachedData("persons", data)
      }),
      db.contexts.find().$.subscribe(docs => {
        const data = docs
          .map(d => d.toJSON())
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        setContexts(data)
        setCachedData("contexts", data)
      }),
      db.tags.find().$.subscribe(docs => {
        const data = docs.map(d => d.toJSON())
        setTags(data)
        setCachedData("tags", data)
      }),
      db.urgencies.find().$.subscribe(docs => {
        const data = docs
          .map(d => d.toJSON())
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        setUrgencies(data)
        setCachedData("urgencies", data)
      }),
      db.saved_views.find({ sort: [{ order: 'asc' }] }).$.subscribe(docs => {
        const data = docs.map(d => d.toJSON())
        setSavedViews(data)
        setCachedData("savedViews", data)
      }),
    ]
    return () => subs.forEach((s) => s.unsubscribe())
  }, [db])

  // Handlers
  const undoStackRef = useRef<Array<{ label: string; reverse: () => Promise<void> }>>([])

  const handleUndo = useCallback(async () => {
    const action = undoStackRef.current.pop()
    if (action) {
      try {
        await action.reverse()
        toast.success("Action undone")
      } catch (e) {
        toast.error("Failed to undo")
      }
    } else {
      toast("Nothing to undo")
    }
  }, [])

  const handleCreateTask = async (input: {
    description: string
    details?: string | null
    contextIds: string[]
    projectId: string | null
    personId: string | null
    urgencyId?: string
    processed?: boolean
    showOn?: string | null
    actionDate?: string | null
    type?: "task" | "note"
    tagIds?: string[]
    holdBackSync?: boolean
    bookmarked?: boolean
  }) => {
    if (input.type !== "note") {
      const activeTaskCount = inboxTasks.length + activeTasks.length;
      if (!checkLimit("Unlimited Tasks", activeTaskCount, 50)) {
        return "";
      }
    }

    const byOrder = [...urgencies].sort((a, b) => a.order - b.order)
    const defaultUrgency = byOrder[0]?.id ?? "u_low"
    
    // Resolve project defaults (shared status, contexts)
    let finalPersonId = input.personId
    let finalContextIds = input.contextIds
    if (input.projectId) {
      const proj = projects.find(p => p.id === input.projectId)
      if (proj) {
        if (proj.linked_person_id) {
          finalPersonId = proj.linked_person_id
        }
        if (proj.default_context_ids && proj.default_context_ids.length > 0) {
          finalContextIds = Array.from(new Set([...finalContextIds, ...proj.default_context_ids]))
        }
      }
    }

    const isNote = input.type === "note"
    const taskId = crypto.randomUUID()
    if (input.holdBackSync) {
      holdBackTask(taskId)
    }

    const doc = await db.tasks.insert({
      id: taskId,
      type: input.type ?? "task",
      description: input.description,
      details: input.details ?? null,
      context_ids: finalContextIds ?? [],
      tag_ids: input.tagIds ?? [],
      project_id: input.projectId ?? null,
      person_id: finalPersonId ?? null,
      updated_at: Date.now(),
      // Notes carry no urgency semantics in the UI but the schema still expects a
      // value, so fall back to the default urgency to keep the insert valid.
      urgency_id: input.urgencyId || defaultUrgency,
      // Notes are not part of the inbox/triage flow, so they are created processed.
      processed: isNote ? true : (input.processed ?? false),
      status: "Open",
      date_created: new Date().toISOString(),
      archived: false,
      show_on: input.showOn ?? null,
      action_date: input.actionDate ?? null,
      google_event_id: null,
      bookmarked: input.bookmarked ?? false,
      order: 0,
      is_public: false,
      public_id: null,
    })
    return doc.id
  }

  const handleCreateNote = async (input: {
    description: string
    contextIds: string[]
    projectId: string | null
    personId: string | null
    processed: boolean
    holdBackSync?: boolean
    bookmarked?: boolean
  }) => {
    return handleCreateTask({
      description: input.description,
      contextIds: [],
      projectId: input.projectId,
      personId: input.personId,
      type: "note",
      tagIds: [],
      holdBackSync: input.holdBackSync,
      bookmarked: input.bookmarked,
    })
  }

  const handleUpdateTask = useCallback(async (task: Task) => {
    if (!db) return
    const doc = await db.tasks.findOne(task.id).exec()
    if (doc) {
      // Resolve project_id using incoming or current database value
      const projectId = task.project_id !== undefined ? task.project_id : doc.get("project_id")
      
      // Resolve person_id using incoming or current database value
      let personId = task.person_id !== undefined ? task.person_id : doc.get("person_id")
      
      // Enforce shared project partner override
      if (projectId) {
        const proj = projects.find(p => p.id === projectId)
        if (proj && proj.linked_person_id) {
          personId = proj.linked_person_id
        }
      }

      const prevData = doc.toJSON()
      // Construct clean patch object filtering out undefined fields
      const patchObj: Partial<Task> = {}
      let hasChanges = false
      for (const key of Object.keys(task) as Array<keyof Task>) {
        if (task[key] !== undefined) {
          if (JSON.stringify(task[key]) !== JSON.stringify(prevData[key])) {
            (patchObj as any)[key] = task[key]
            hasChanges = true
          }
        }
      }
      
      // Set the resolved person_id
      if (personId !== prevData.person_id) {
        patchObj.person_id = personId
        hasChanges = true
      }

      // If status is updated to Done and processed is false, ensure processed is true
      const finalStatus = patchObj.status !== undefined ? patchObj.status : prevData.status
      const finalProcessed = patchObj.processed !== undefined ? patchObj.processed : prevData.processed
      if (finalStatus === "Done" && !finalProcessed) {
        patchObj.processed = true
        hasChanges = true
      }

      if (hasChanges) {
        patchObj.updated_at = Date.now()
        await doc.incrementalPatch(patchObj)
        undoStackRef.current.push({
          label: "Undo update task",
          reverse: async () => {
            const d = await db.tasks.findOne(task.id).exec()
            if (d) await d.incrementalPatch({ ...prevData, updated_at: Date.now() })
          },
        })
      }
    }
  }, [db, projects])

  const handleToggleProcessed = useCallback(async (id: string) => {
    if (!db) return
    const doc = await db.tasks.findOne(id).exec()
    if (doc) {
      const current = doc.get("processed")
      const next = !current
      await doc.incrementalPatch({ processed: next, updated_at: Date.now() })
      undoStackRef.current.push({
        label: "Undo toggle processed",
        reverse: async () => {
          const d = await db.tasks.findOne(id).exec()
          if (d) await d.incrementalPatch({ processed: current, updated_at: Date.now() })
        },
      })
      toast(next ? "Marked as processed" : "Moved back to inbox", {
        action: { label: "Undo", onClick: () => handleUndo() },
      })
    }
  }, [db, handleUndo])

  const handleToggleStatus = useCallback(async (id: string) => {
    if (!db) return
    const doc = await db.tasks.findOne(id).exec()
    if (doc) {
      const current = doc.get("status")
      const currentProcessed = doc.get("processed")
      const next = current === "Open" ? "Done" : "Open"
      const patchObj: any = { status: next, updated_at: Date.now() }
      if (next === "Done" && !currentProcessed) {
        patchObj.processed = true
      }
      await doc.incrementalPatch(patchObj)
      undoStackRef.current.push({
        label: "Undo toggle status",
        reverse: async () => {
          const d = await db.tasks.findOne(id).exec()
          if (d) await d.incrementalPatch({ 
            status: current, 
            processed: currentProcessed, 
            updated_at: Date.now() 
          })
        },
      })
      toast(next === "Done" ? "Task marked as done" : "Task reopened", {
        action: { label: "Undo", onClick: () => handleUndo() },
      })
    }
  }, [db, handleUndo])

  const handleArchiveTask = useCallback(async (id: string) => {
    if (!db) return
    const doc = await db.tasks.findOne(id).exec()
    if (doc) {
      const current = doc.get("archived")
      await doc.incrementalPatch({ archived: true, updated_at: Date.now() })
      undoStackRef.current.push({
        label: "Undo archive",
        reverse: async () => {
          const d = await db.tasks.findOne(id).exec()
          if (d) await d.incrementalPatch({ archived: current, updated_at: Date.now() })
        },
      })
      toast("Task archived", {
        action: { label: "Undo", onClick: () => handleUndo() },
      })
    }
  }, [db, handleUndo])

  const handleDeleteTask = useCallback(async (id: string, options?: { silent?: boolean }) => {
    if (!db) return
    const doc = await db.tasks.findOne(id).exec()
    if (doc) {
      const data = doc.toJSON()
      await doc.remove()
      if (data.is_public || data.public_id) {
        void unpublishPublicPageQuietly(data.id, data.public_id)
      }
      undoStackRef.current.push({
        label: data.type === "note" ? "Undo delete note" : "Undo delete task",
        reverse: async () => {
          await db.tasks.insert(data)
          if (data.is_public && data.public_id) {
            void syncPublicPageSetting(data.id, true, data.public_id).catch(() => {})
          }
        },
      })
      if (!options?.silent) {
        toast(data.type === "note" ? "Note deleted" : "Task deleted", {
          action: { label: "Undo", onClick: () => handleUndo() },
        })
      }
    }
  }, [db, handleUndo])

  const handleDeleteTasks = useCallback(async (ids: string[]) => {
    if (!db || ids.length === 0) return
    if (ids.length === 1) {
      return handleDeleteTask(ids[0])
    }

    const docs = await Promise.all(ids.map((id) => db.tasks.findOne(id).exec()))
    const validDocs = docs.filter(Boolean) as any[]
    if (validDocs.length === 0) return

    const allData = validDocs.map((d) => d.toJSON())
    await Promise.all(validDocs.map((d) => d.remove()))
    for (const data of allData) {
      if (data.is_public || data.public_id) {
        void unpublishPublicPageQuietly(data.id, data.public_id)
      }
    }

    undoStackRef.current.push({
      label: `Undo delete ${allData.length} items`,
      reverse: async () => {
        await Promise.all(allData.map((data) => db.tasks.insert(data)))
        for (const data of allData) {
          if (data.is_public && data.public_id) {
            void syncPublicPageSetting(data.id, true, data.public_id).catch(() => {})
          }
        }
      },
    })

    const isNote = allData.every((d) => d.type === "note")
    const noun = isNote ? "note" : "task"
    toast(`${allData.length} ${noun}s deleted`, {
      action: { label: "Undo", onClick: () => handleUndo() },
    })
  }, [db, handleDeleteTask, handleUndo])

  const handleDuplicateTask = useCallback(async (sourceTask: Task): Promise<Task | null> => {
    if (!db) return null
    if (sourceTask.type !== "note") {
      const activeTaskCount = inboxTasks.length + activeTasks.length
      if (!isPro && activeTaskCount >= 50) {
        setPaywallFeature("Unlimited Tasks")
        setPaywallOpen(true)
        return null
      }
    }

    const byOrder = [...urgencies].sort((a, b) => a.order - b.order)
    const defaultUrgency = byOrder[0]?.id ?? "u_low"
    const duplicated = buildDuplicatedTask(sourceTask, defaultUrgency)

    await db.tasks.insert(duplicated)
    undoStackRef.current.push({
      label: duplicated.type === "note" ? "Undo duplicate note" : "Undo duplicate task",
      reverse: async () => {
        const d = await db.tasks.findOne(duplicated.id).exec()
        if (d) await d.remove()
      },
    })
    toast.success(duplicated.type === "note" ? "Note duplicated" : "Task duplicated")
    return duplicated
  }, [db, isPro, inboxTasks.length, activeTasks.length, urgencies])

  const handleDeleteAllTasks = async () => {
    const all = await db.tasks.find().exec()
    await Promise.all(all.map((doc) => doc.remove()))
  }

  const handleAddProject = async (p: Omit<Project, "id">) => {
    if (!checkLimit("Unlimited Projects", projects.length, 3)) {
      return;
    }
    
    const maxOrder = projects.reduce((max, proj) => Math.max(max, proj.order ?? -1), -1)
    await db.projects.insert({
      id: crypto.randomUUID(),
      name: p.name,
      details: p.details ?? null,
      status: p.status || "Ongoing",
      updated_at: Date.now(),
      linked_person_id: p.linked_person_id ?? null,
      icon: p.icon ?? null,
      color: p.color ?? null,
      background_image: p.background_image ?? null,
      order_dependent: p.order_dependent ?? false,
      order: p.order ?? maxOrder + 1,
    })
  }

  const handleUpdateProject = async (p: Project) => {
    const doc = await db.projects.findOne(p.id).exec()
    if (doc) {
      const prevLinkedPersonId = doc.get("linked_person_id")
      await doc.incrementalPatch({ ...p, updated_at: Date.now() })
      
      // Enforce: if project linked to a person, batch update all tasks in this project
      if (p.linked_person_id && p.linked_person_id !== prevLinkedPersonId) {
        const tasksToUpdate = await db.tasks.find({ selector: { project_id: p.id } }).exec()
        await Promise.all(tasksToUpdate.map(tDoc => tDoc.incrementalPatch({ person_id: p.linked_person_id, updated_at: Date.now() })))
        toast.success(`Synced all tasks in "${p.name}" with shared partner.`)
      }
    }
  }

  const handleDeleteProject = useCallback(
    async (id: string) => {
      if (!db) return
      try {
        const doc = await db.projects.findOne(id).exec()
        if (doc) await doc.remove()
        
        // Ensure no task continues linked to a deleted project
        const tasksToUpdate = await db.tasks.find({ selector: { project_id: id } }).exec()
        await Promise.all(tasksToUpdate.map(t => t.incrementalPatch({ project_id: null, updated_at: Date.now() })))
      } catch (err) {
        console.error("Failed to delete project", err)
      }
    },
    [db],
  )

  const handleReorderProjects = useCallback(
    async (activeId: string, overId: string) => {
      if (!db) return
      const sortedProjects = [...projects].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const oldIndex = sortedProjects.findIndex(p => p.id === activeId)
      const newIndex = sortedProjects.findIndex(p => p.id === overId)
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return

      const newItems = Array.from(sortedProjects)
      const [moved] = newItems.splice(oldIndex, 1)
      newItems.splice(newIndex, 0, moved)

      const reordered = newItems.map((item, index) => ({ ...item, order: index }))
      setProjects(reordered)
      setCachedData("projects", reordered)

      try {
        const updates = newItems.map((item, index) => {
          if (item.order !== index) {
            return db.projects.findOne(item.id).exec().then(doc => {
              if (doc) return doc.incrementalPatch({ order: index })
            })
          }
          return Promise.resolve()
        })
        await Promise.all(updates)
      } catch (err) {
        console.error("Failed to reorder projects", err)
      }
    },
    [db, projects],
  )

  const handleReorderContexts = useCallback(
    async (activeId: string, overId: string) => {
      if (!db) return
      const sortedContexts = [...contexts].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const oldIndex = sortedContexts.findIndex(c => c.id === activeId)
      const newIndex = sortedContexts.findIndex(c => c.id === overId)
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return

      const newItems = Array.from(sortedContexts)
      const [moved] = newItems.splice(oldIndex, 1)
      newItems.splice(newIndex, 0, moved)

      const reordered = newItems.map((item, index) => ({ ...item, order: index }))
      setContexts(reordered)
      setCachedData("contexts", reordered)

      try {
        const updates = newItems.map((item, index) => {
          if (item.order !== index) {
            return db.contexts.findOne(item.id).exec().then(doc => {
              if (doc) return doc.incrementalPatch({ order: index })
            })
          }
          return Promise.resolve()
        })
        await Promise.all(updates)
      } catch (err) {
        console.error("Failed to reorder contexts", err)
      }
    },
    [db, contexts],
  )

  const handleAddTag = async (t: Omit<Tag, "id">) => {
    const id = crypto.randomUUID()
    await db.tags.insert({ id, ...t })
    return id
  }

  const handleUpdateTag = async (t: Tag) => {
    const doc = await db.tags.findOne(t.id).exec()
    if (doc) await doc.incrementalPatch(t)
  }

  const handleDeleteTag = async (id: string) => {
    const doc = await db.tags.findOne(id).exec()
    if (doc) await doc.remove()
  }

  const isMobile = useIsMobile()
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false
    try {
      return localStorage.getItem("velocity:sidebar:collapsed") === "true"
    } catch {
      return false
    }
  })
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem("velocity:sidebar:collapsed", String(next))
      } catch {}
      return next
    })
  }, [])

  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const currentProject = useMemo(() => {
    return initialProjectId ? projects.find((p) => p.id === initialProjectId) || null : null
  }, [projects, initialProjectId])

  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => {
    if (typeof window === "undefined") {
      return [createTabFromRoute({ kind: "view", view: "home" })]
    }
    const cachedTabs = getCachedData<WorkspaceTab[]>("workspaceTabs", [])
    if (cachedTabs && cachedTabs.length > 0) {
      return cachedTabs
    }
    return [createTabFromRoute(routeFromSearchParams(window.location.search))]
  })
  const [activeTabId, setActiveTabId] = useState(() => {
    if (typeof window === "undefined") return tabs[0]?.id ?? ""
    const cachedId = getCachedData<string>("activeTabId", "")
    if (cachedId && tabs.some(t => t.id === cachedId)) {
      return cachedId
    }
    return tabs[0]?.id ?? ""
  })

  useEffect(() => {
    setCachedData("workspaceTabs", tabs)
  }, [tabs])

  useEffect(() => {
    setCachedData("activeTabId", activeTabId)
  }, [activeTabId])
  const [tabToolbar, setTabToolbar] = useState<TabToolbarState>({
    canAdd: false,
    addLabel: "",
    onAdd: null,
  })
  const [activePortalContainer, setActivePortalContainer] =
    useState<HTMLElement | null>(null)


  // Mobile specific state
  const [mobileSection, setMobileSection] = useState<"tasks" | "notes">("tasks")
  const [mobileSelectorType, setMobileSelectorType] = useState<"contexts" | "projects" | "tags" | "views" | null>(null)
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: false,
    watchDrag: isMobile,
    startIndex: mobileSection === "notes" ? 1 : 0,
  })

  useEffect(() => {
    const handler = (e: CustomEvent<"tasks" | "notes">) => {
      const section = e.detail
      if (section === "tasks" && emblaApi) {
        emblaApi.scrollTo(0)
      } else if (section === "notes" && emblaApi) {
        emblaApi.scrollTo(1)
      }
    }
    window.addEventListener("mobile-section-change", handler as EventListener)
    return () => window.removeEventListener("mobile-section-change", handler as EventListener)
  }, [emblaApi])

  useEffect(() => {
    if (!emblaApi) return
    const onSelect = () => {
      setMobileSection(emblaApi.selectedScrollSnap() === 0 ? "tasks" : "notes")
    }
    emblaApi.on("select", onSelect)
    return () => { emblaApi.off("select", onSelect) }
  }, [emblaApi])

  // Synchronize state with URL search params (for browser back/forward and initial loads)
  useEffect(() => {
    const view = searchParams.get("view") as ViewKey
    if (view && view !== activeView) {
      setActiveView(view)
      if (isMobile && emblaApi) {
        if ((view === "notes" || view === "bookmarks") && mobileSection !== "notes") {
          emblaApi.scrollTo(1)
        } else if (view !== "projects" && view !== "notes" && view !== "bookmarks" && mobileSection !== "tasks") {
          emblaApi.scrollTo(0)
        }
      }
    }
  }, [searchParams])
  const handleActivePortalContainer = useCallback(
    (el: HTMLElement | null) => setActivePortalContainer(el),
    [],
  )

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  )

  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const activeTabIdRef = useRef(activeTabId)
  activeTabIdRef.current = activeTabId
  const savedViewsRef = useRef(savedViews)
  savedViewsRef.current = savedViews

  const resetToolbar = useCallback(() => {
    setTabToolbar({ canAdd: false, addLabel: "", onAdd: null })
  }, [])

  const handleNavigate = (view: ViewKey, savedViewId?: string, settingsTab?: TabKey, objectId?: string, uiPatch?: Partial<TabUiState>) => {
    if (typeof window !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }

    let finalView = view
    let finalSavedViewId = savedViewId
    let finalUiPatch = uiPatch || {}

    if (view === "saved-view" && savedViewId) {
      const sv = savedViewsRef.current.find(v => v.id === savedViewId)
      if (sv && sv.project_id && sv.context_ids.length === 0 && !sv.person_id) {
        finalView = "projects"
        finalSavedViewId = undefined
        finalUiPatch = { ...finalUiPatch, initialProjectId: sv.project_id }
      }
    }

    if (finalUiPatch.initialProjectId) {
      lastOpenProjectIdRef.current = finalUiPatch.initialProjectId
    } else if (finalView === "projects" && !("initialProjectId" in (uiPatch || {}))) {
      // If we are ALREADY in the projects view and currently viewing a specific project,
      // clicking the Projects navbar button again returns to the general projects page showing all projects.
      const isAlreadyInSpecificProject = isMobile
        ? (activeView === "projects" && !!initialProjectId)
        : (activeTab.route.kind === "view" && activeTab.route.view === "projects" && (!!activeTab.ui.initialProjectId || !!activeTab.ui.objectId));

      if (isAlreadyInSpecificProject) {
        lastOpenProjectIdRef.current = undefined
        finalUiPatch = { ...finalUiPatch, initialProjectId: undefined }
      } else if (lastOpenProjectIdRef.current && projects.some(p => p.id === lastOpenProjectIdRef.current)) {
        finalUiPatch = { ...finalUiPatch, initialProjectId: lastOpenProjectIdRef.current }
      }
    }

    setInitialContextId(finalUiPatch.initialContextId ?? undefined)
    setInitialPersonId(finalUiPatch.initialPersonId ?? undefined)
    setInitialTagId(finalUiPatch.initialTagId ?? undefined)
    setInitialProjectId(finalUiPatch.initialProjectId ?? undefined)
    setActiveView(finalView)
    setActiveSavedViewId(finalSavedViewId || null)
    if (settingsTab) setActiveSettingsTab(settingsTab)
    setMobileSelectorType(null)

    if (emblaApi) {
      if (finalUiPatch.initialTagId || finalView === "notes" || finalView === "bookmarks") {
        setMobileSection("notes")
        emblaApi.scrollTo(1)
      } else if (finalView === "projects" || finalUiPatch.initialProjectId) {
        // Projects belongs to both environments! Keep current active environment (tasks or notes)
        if (mobileSection === "notes") {
          emblaApi.scrollTo(1)
        } else {
          emblaApi.scrollTo(0)
        }
      } else {
        setMobileSection("tasks")
        emblaApi.scrollTo(0)
      }
    }

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search)
      params.set("view", finalView)
      if (finalSavedViewId) params.set("savedViewId", finalSavedViewId)
      else params.delete("savedViewId")
      if (settingsTab) params.set("tab", settingsTab)
      else params.delete("tab")
      if (objectId) params.set("objectId", objectId)
      else params.delete("objectId")
      if (finalUiPatch.initialProjectId) params.set("project", finalUiPatch.initialProjectId)
      else params.delete("project")

      const newUrl = `${window.location.pathname}?${params.toString()}`
      const currentIdx = typeof window.history.state?.idx === "number" ? window.history.state.idx : 0
      const nextIdx = currentIdx + 1
      window.history.pushState({ idx: nextIdx }, "", newUrl)
      window.dispatchEvent(new CustomEvent("app-history-change", { detail: { idx: nextIdx } }))
    }
  }

  const handleBackFromProject = useCallback(() => {
    lastOpenProjectIdRef.current = undefined
    setInitialProjectId(undefined)
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search)
      params.delete("project")
      // If we are currently on the "projects" tab, just update the URL.
      // If for some reason we are on another tab (unlikely), this ensures we go to projects view.
      if (activeView !== "projects") {
        params.set("view", "projects")
        setActiveView("projects")
      }
      const qs = params.toString()
      const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
      const currentIdx = typeof window.history.state?.idx === "number" ? window.history.state.idx : 0
      const nextIdx = currentIdx + 1
      window.history.pushState({ idx: nextIdx }, "", newUrl)
      window.dispatchEvent(new CustomEvent("app-history-change", { detail: { idx: nextIdx } }))
    }
  }, [activeView])

  const navigateTab = useCallback(
    (
      tabId: string,
      view: ViewKey,
      savedViewId?: string,
      settingsTab?: TabKey,
      clearUi = true,
      objectId?: string,
      uiPatch?: Partial<TabUiState>
    ) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t
          return {
            ...t,
            route: {
              kind: "view",
              view,
              savedViewId: savedViewId ?? null,
              settingsTab,
            },
            ui: {
              ...(clearUi ? {} : t.ui),
              ...(objectId ? { objectId, objectEditing: false } : {}),
              ...uiPatch,
            },
          }
        }),
      )
    },
    [],
  )

  const navigateActiveTab = useCallback(
    (view: ViewKey, savedViewId?: string, settingsTab?: TabKey, objectId?: string, uiPatch?: Partial<TabUiState>) => {
      if (typeof window !== "undefined" && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }

      let finalView = view
      let finalSavedViewId = savedViewId
      let finalUiPatch = uiPatch || {}

      if (view === "saved-view" && savedViewId) {
        const sv = savedViewsRef.current.find(v => v.id === savedViewId)
        if (sv && sv.project_id && sv.context_ids.length === 0 && !sv.person_id) {
          finalView = "projects"
          finalSavedViewId = undefined
          finalUiPatch = { ...finalUiPatch, initialProjectId: sv.project_id }
        }
      }

      if (finalUiPatch.initialProjectId) {
        lastOpenProjectIdRef.current = finalUiPatch.initialProjectId
      } else if (finalView === "projects" && !("initialProjectId" in (uiPatch || {}))) {
        // If we are ALREADY in the projects view and currently viewing a specific project,
        // clicking the Projects navbar button again returns to the general projects page showing all projects.
        const isAlreadyInSpecificProject = 
          activeTab.route.kind === "view" && 
          activeTab.route.view === "projects" && 
          (!!activeTab.ui.initialProjectId || !!activeTab.ui.objectId);

        if (isAlreadyInSpecificProject) {
          lastOpenProjectIdRef.current = undefined
          finalUiPatch = { ...finalUiPatch, initialProjectId: undefined }
        } else if (lastOpenProjectIdRef.current && projects.some(p => p.id === lastOpenProjectIdRef.current)) {
          finalUiPatch = { ...finalUiPatch, initialProjectId: lastOpenProjectIdRef.current }
        }
      }

      navigateTab(activeTabId, finalView, finalSavedViewId, settingsTab, true, objectId, finalUiPatch)
      syncUrlToRoute({
        kind: "view",
        view: finalView,
        savedViewId: finalSavedViewId ?? null,
        settingsTab,
      })
      if (finalUiPatch.initialProjectId && typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search)
        params.set("project", finalUiPatch.initialProjectId)
        const qs = params.toString()
        const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
        window.history.replaceState(window.history.state, "", newUrl)
      }
    },
    [activeTabId, navigateTab, projects, activeTab],
  )

  const updateTabUi = useCallback((tabId: string, patch: Partial<TabUiState>) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, ui: { ...t.ui, ...patch } } : t,
      ),
    )
  }, [])

  const openObjectFullScreenOnTab = useCallback(
    (
      tabId: string,
      taskId: string,
      objectMode: "view" | "edit" = "edit",
      options?: { selectDescription?: boolean },
    ) => {
      setActiveTabId(tabId)
      updateTabUi(tabId, {
        objectId: taskId,
        objectMode,
        objectSelectDescription: options?.selectDescription ? true : undefined,
      })
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search)
        params.set("objectId", taskId)
        const qs = params.toString()
        const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
        const currentIdx = typeof window.history.state?.idx === "number" ? window.history.state.idx : 0
        const nextIdx = currentIdx + 1
        window.history.pushState({ idx: nextIdx }, "", newUrl)
        window.dispatchEvent(new CustomEvent("app-history-change", { detail: { idx: nextIdx } }))
      }
    },
    [updateTabUi],
  )

  const addTab = useCallback(() => {
    const tab = createEmptyTab()
    setTabs((prev) => [...prev, tab])
    setActiveTabId(tab.id)
    resetToolbar()
    syncUrlToRoute({ kind: "empty" })
  }, [resetToolbar])

  const closeTab = useCallback(
    (tabId: string) => {
      const prev = tabsRef.current
      const idx = prev.findIndex((t) => t.id === tabId)
      const wasActive = activeTabIdRef.current === tabId

      if (prev.length <= 1) {
        const empty = createEmptyTab()
        setTabs([empty])
        setActiveTabId(empty.id)
        resetToolbar()
        syncUrlToRoute({ kind: "empty" })
        return
      }

      const next = prev.filter((t) => t.id !== tabId)
      setTabs(next)
      if (wasActive) {
        const newActive = next[Math.max(0, idx - 1)]
        setActiveTabId(newActive.id)
        resetToolbar()
        syncUrlToRoute(newActive.route)
      }
    },
    [resetToolbar],
  )

  const selectTab = useCallback(
    (tabId: string) => {
      const tab = tabsRef.current.find((t) => t.id === tabId)
      setActiveTabId(tabId)
      resetToolbar()
      if (tab) {
        syncUrlToRoute(tab.route)
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search)
          if (tab.ui.initialProjectId) params.set("project", tab.ui.initialProjectId)
          else params.delete("project")
          if (tab.ui.objectId) params.set("objectId", tab.ui.objectId)
          else params.delete("objectId")
          const qs = params.toString()
          const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
          window.history.replaceState(window.history.state, "", newUrl)
        }
      }
    },
    [resetToolbar],
  )

  const [historyIndex, setHistoryIndex] = useState(0)
  const [maxHistoryIndex, setMaxHistoryIndex] = useState(0)

  // Initialize history state on mount and listen to app history changes
  useEffect(() => {
    if (typeof window === "undefined") return
    const currentState = window.history.state
    const currentIdx = (currentState && typeof currentState.idx === "number") ? currentState.idx : 0
    if (!currentState || typeof currentState.idx !== "number") {
      window.history.replaceState({ idx: 0 }, "", window.location.href)
    }
    setHistoryIndex(currentIdx)
    setMaxHistoryIndex(currentIdx)

    const handleHistoryChange = (e: CustomEvent<{ idx: number }>) => {
      const nextIdx = e.detail?.idx ?? 0
      setHistoryIndex(nextIdx)
      setMaxHistoryIndex(nextIdx)
    }

    window.addEventListener("app-history-change", handleHistoryChange as EventListener)
    return () => {
      window.removeEventListener("app-history-change", handleHistoryChange as EventListener)
    }
  }, [])

  // Listen to navigate-to-project events from task/note details
  useEffect(() => {
    const handleNavigateProject = (e: CustomEvent<{ projectId: string }>) => {
      const pid = e.detail?.projectId
      if (!pid) return
      setDirectOpenTask(null)
      if (isMobile) {
        handleNavigate("projects", undefined, undefined, undefined, { initialProjectId: pid })
      } else {
        navigateActiveTab("projects", undefined, undefined, undefined, { initialProjectId: pid })
      }
    }

    window.addEventListener("navigate-to-project", handleNavigateProject as EventListener)
    return () => {
      window.removeEventListener("navigate-to-project", handleNavigateProject as EventListener)
    }
  }, [isMobile, handleNavigate, navigateActiveTab])

  const handleDesktopBack = useCallback(() => {
    if (typeof window !== "undefined") {
      if (historyIndex > 0) {
        window.history.back()
      } else {
        if (activeTab.ui.objectId) {
          updateTabUi(activeTab.id, { objectId: undefined, objectMode: undefined })
        } else if (activeTab.ui.initialProjectId) {
          updateTabUi(activeTab.id, { initialProjectId: undefined })
        }
      }
    }
  }, [historyIndex, activeTab, updateTabUi])

  const handleDesktopForward = useCallback(() => {
    if (typeof window !== "undefined") {
      window.history.forward()
    }
  }, [])

  useEffect(() => {
    if (isMobile) return

    const handlePopState = (e: PopStateEvent) => {
      const search = window.location.search
      const params = new URLSearchParams(search)
      const hasView = params.has("view")
      const view = (params.get("view") as ViewKey) || "home"
      const savedViewId = params.get("savedViewId")
      const tab = (params.get("tab") as TabKey) || undefined
      const project = params.get("project") || undefined
      const objectId = params.get("objectId") || params.get("taskId") || params.get("noteId") || undefined

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTabIdRef.current) return t
          const route: TabRoute = hasView
            ? {
                kind: "view",
                view,
                savedViewId: savedViewId ?? null,
                settingsTab: tab,
              }
            : t.route.kind === "empty"
              ? { kind: "empty" }
              : {
                  kind: "view",
                  view: "home",
                  savedViewId: null,
                  settingsTab: tab,
                }
          return {
            ...t,
            route,
            ui: {
              ...t.ui,
              initialProjectId: project,
              objectId,
              objectSelectDescription: undefined,
            },
          }
        })
      )

      if (project) {
        lastOpenProjectIdRef.current = project
      } else if (view === "projects") {
        lastOpenProjectIdRef.current = undefined
      }

      if (e.state && typeof e.state.idx === "number") {
        setHistoryIndex(e.state.idx)
      } else {
        setHistoryIndex((prev) => Math.max(0, prev - 1))
      }
    }

    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [isMobile])

  const canDesktopGoBack = historyIndex > 0 || !!activeTab.ui.objectId || !!(activeTab.ui.initialProjectId && activeTab.route.kind === "view" && activeTab.route.view === "projects")
  const canDesktopGoForward = historyIndex < maxHistoryIndex

  const handleDeleteSavedView = async (id: string) => {
    if (confirm("Are you sure you want to delete this saved view?")) {
      const doc = await db.saved_views.findOne(id).exec()
      if (doc) {
        await doc.remove()
        if (
          !isMobile &&
          activeTab.route.kind === "view" &&
          activeTab.route.savedViewId === id
        ) {
          navigateActiveTab("home")
        } else if (isMobile && activeSavedViewId === id) {
          handleNavigate("home")
        }
        setTabs((prev) =>
          prev.map((t) => {
            if (
              t.route.kind === "view" &&
              t.route.view === "saved-view" &&
              t.route.savedViewId === id
            ) {
              return {
                ...t,
                route: { kind: "view", view: "home" as ViewKey },
                ui: {},
              }
            }
            return t
          }),
        )
      }
    }
  }

  const handleUpdateSavedView = async (data: Partial<SavedView>) => {
    if (!editingView) return
    const doc = await db.saved_views.findOne(editingView.id).exec()
    if (doc) {
      await doc.incrementalPatch(data)
    }
    setEditingView(null)
  }
  
  const handleReorderSavedViews = async (reordered: SavedView[]) => {
    // Update all views with their new order
    await Promise.all(reordered.map(async (v, index) => {
      const doc = await db.saved_views.findOne(v.id).exec()
      if (doc && doc.order !== index) {
        await doc.incrementalPatch({ order: index })
      }
    }))
  }

  const { accessToken: contextToken, selectedCalendarId, selectCalendar, refreshToken } = useGoogleCalendar()

  const [syncTrigger, setSyncTrigger] = useState(0)
  const syncedHashesRef = useRef(new Map<string, string>())

  useEffect(() => {
    const handleOnline = () => setSyncTrigger(t => t + 1)
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

  // Auto-sync calendar to Google Calendar (uses activeTasks â€” already excludes archived)
  useEffect(() => {
    if (!user.uid || activeTasks.length === 0 || !contextToken) return
    
    const timeoutId = setTimeout(async () => {
      let token = contextToken;

      /** Helper: call a Google Calendar API fn, retry once with a refreshed token on 401. */
      const withRetry = async <T,>(fn: (t: string) => Promise<T>): Promise<T> => {
        try {
          return await fn(token);
        } catch (err: any) {
          if (err.message?.includes("401") || err.message?.includes("Unauthorized") || err.message?.includes("Invalid Credentials")) {
            const refreshed = await refreshToken();
            if (refreshed) {
              token = refreshed;
              return await fn(token);
            }
          }
          throw err;
        }
      };

      // Sync only tasks with action dates that are open and not from closed projects
      const closedProjectIds = new Set(projects.filter(p => p.status === "Closed").map(p => p.id));
      const actionTasks = activeTasks.filter(t => t.action_date && t.status !== "Done" && !(t.project_id && closedProjectIds.has(t.project_id)));
      
      for (const task of actionTasks) {
        try {
          const hash = `${task.description}|${task.action_date}`;
          if (!task.google_event_id) {
            // Add a small sleep to avoid rate limits
            await new Promise((resolve) => setTimeout(resolve, 250));
            
            const eventId = await withRetry((t) => createGoogleEvent(task, t, selectedCalendarId));
            const doc = await db.tasks.findOne(task.id).exec();
            if (doc) await doc.incrementalPatch({ google_event_id: eventId });
            syncedHashesRef.current.set(task.id, hash);
            console.log(`Calendar: Created "${task.description}"`);
          } else {
            // Smart sync: only update if the fields actually changed
            if (!syncedHashesRef.current.has(task.id)) {
              // First time seeing this task in this session.
              // It already has a google_event_id, so it was previously successfully synced.
              // Just cache the current hash to prevent a useless update storm on page load.
              syncedHashesRef.current.set(task.id, hash);
            } else if (syncedHashesRef.current.get(task.id) !== hash) {
              // Add a small sleep to avoid rate limits
              await new Promise((resolve) => setTimeout(resolve, 250));
              
              try {
                await withRetry((t) => updateGoogleEvent(task, t, selectedCalendarId));
                syncedHashesRef.current.set(task.id, hash);
                console.log(`Updated calendar event for: ${task.description}`);
              } catch (err: any) {
                // If the event was not found or was deleted on Google Calendar, recreate it!
                if (err.message?.includes("Not Found") || err.message?.includes("not found") || err.message?.includes("404") || err.message?.includes("deleted") || err.message?.includes("410")) {
                  console.warn(`Event ${task.google_event_id} not found/deleted during auto-sync. Recreating...`);
                  const eventId = await withRetry((t) => createGoogleEvent(task, t, selectedCalendarId));
                  const doc = await db.tasks.findOne(task.id).exec();
                  if (doc) await doc.incrementalPatch({ google_event_id: eventId });
                  syncedHashesRef.current.set(task.id, hash);
                  console.log(`Calendar: Recreated "${task.description}"`);
                } else {
                  throw err;
                }
              }
            }
          }
        } catch (err: any) {
          console.error(`Auto-sync failed for task ${task.id}:`, err);
          if (!err.message?.includes("Failed to fetch")) { // Ignore offline errors for toasts
            toast.error(`Calendar Error: ${err.message || "Unknown error"}`);
          }
        }
      }

      // Cleanup: tasks with google_event_id but NO action_date, are Done, or belong to a closed project
      const staleTasks = activeTasks.filter(t => t.google_event_id && (!t.action_date || t.status === "Done" || (t.project_id && closedProjectIds.has(t.project_id))));
      for (const task of staleTasks) {
        try {
          // Add a small sleep to avoid rate limits
          await new Promise((resolve) => setTimeout(resolve, 250));
          
          await withRetry((t) => deleteGoogleEvent(task.google_event_id!, t, selectedCalendarId));
          const doc = await db.tasks.findOne(task.id).exec();
          if (doc) await doc.incrementalPatch({ google_event_id: null });
          syncedHashesRef.current.delete(task.id);
        } catch (err) {
          console.error(`Auto-cleanup failed for task ${task.id}:`, err);
        }
      }
    }, 3000) // 3 second debounce

    return () => clearTimeout(timeoutId)
  }, [activeTasks, user.uid, db, contextToken, selectedCalendarId, refreshToken, syncTrigger])

  const handleSyncCalendar = useCallback(
    async (token: string) => {
      const closedProjectIds = new Set(projects.filter((p) => p.status === "Closed").map((p) => p.id))
      const actionTasks = activeTasks.filter(
        (t) => t.action_date && t.status !== "Done" && !(t.project_id && closedProjectIds.has(t.project_id)),
      )
      let successCount = 0
      let errorCount = 0

      for (const task of actionTasks) {
        await new Promise((resolve) => setTimeout(resolve, 250))

        try {
          const hash = `${task.description}|${task.action_date}`
          if (!task.google_event_id) {
            const eventId = await createGoogleEvent(
              task,
              token,
              selectedCalendarId,
            )
            const doc = await db.tasks.findOne(task.id).exec()
            if (doc) await doc.incrementalPatch({ google_event_id: eventId })
            syncedHashesRef.current.set(task.id, hash)
            successCount++
          } else {
            try {
              await updateGoogleEvent(task, token, selectedCalendarId)
              syncedHashesRef.current.set(task.id, hash)
              successCount++
            } catch (err: unknown) {
              const message = err instanceof Error ? err.message : String(err)
              if (
                message.includes("Not Found") ||
                message.includes("not found") ||
                message.includes("404") ||
                message.includes("deleted") ||
                message.includes("410")
              ) {
                const eventId = await createGoogleEvent(
                  task,
                  token,
                  selectedCalendarId,
                )
                const doc = await db.tasks.findOne(task.id).exec()
                if (doc) await doc.incrementalPatch({ google_event_id: eventId })
                syncedHashesRef.current.set(task.id, hash)
                successCount++
              } else {
                throw err
              }
            }
          }
        } catch (err) {
          console.error(`Manual sync failed for task ${task.id}:`, err)
          errorCount++
        }
      }

      if (errorCount > 0) {
        toast.warning(
          `Sync completed with some errors: ${successCount} successfully synced, ${errorCount} failed.`,
        )
      } else {
        toast.success(
          `All ${successCount} tasks successfully pushed and synced!`,
        )
      }
    },
    [activeTasks, projects, selectedCalendarId, db],
  )

  // Ctrl+Tab / Ctrl+Shift+Tab (and Ctrl+PageDown / Ctrl+PageUp) cycle workspace tabs.
  // Registered in the *capture* phase so a focused editor, dialog, menu or table
  // cell can never swallow the event before it reaches us.
  useEffect(() => {
    if (isMobile) return
    function handleTabCycle(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key !== "Tab" && e.key !== "PageDown" && e.key !== "PageUp") return
      e.preventDefault()
      e.stopPropagation()
      const currentTabs = tabsRef.current
      if (currentTabs.length <= 1) return
      const activeIdx = currentTabs.findIndex((t) => t.id === activeTabIdRef.current)
      const currentIndex = activeIdx >= 0 ? activeIdx : 0
      const step = e.shiftKey || e.key === "PageUp" ? -1 : 1
      const nextTab = currentTabs[(currentIndex + step + currentTabs.length) % currentTabs.length]
      if (nextTab) selectTab(nextTab.id)
    }
    window.addEventListener("keydown", handleTabCycle, true)
    return () => window.removeEventListener("keydown", handleTabCycle, true)
  }, [isMobile, selectTab])

  // Keyboard shortcuts
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "t" && !isMobile) {
        e.preventDefault()
        addTab()
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "\\" && !isMobile) {
        e.preventDefault()
        toggleSidebar()
        return
      }

      if (((e.ctrlKey || e.metaKey) || e.altKey) && e.key.toLowerCase() === "n") {
        e.preventDefault()
        const currentTab = tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0]
        if (!isMobile && currentTab && currentTab.route.kind === "empty" && !currentTab.ui.objectId) {
          if (e.shiftKey || e.altKey) { // Note
            void (async () => {
              const newNoteId = await handleCreateNote({
                description: "New note",
                contextIds: [],
                projectId: null,
                personId: null,
                processed: true,
              })
              if (newNoteId) {
                openObjectFullScreenOnTab(currentTab.id, newNoteId, "edit")
              }
            })()
          } else { // Task
            void (async () => {
              const newTaskId = await handleCreateTask({
                description: "New task",
                contextIds: [],
                projectId: null,
                personId: null,
                processed: false,
              })
              if (newTaskId) {
                openObjectFullScreenOnTab(currentTab.id, newTaskId, "edit")
              }
            })()
          }
          return
        }

        if (e.shiftKey || e.altKey) { // Alt+N or Ctrl+Shift+N -> Note
          const event = new CustomEvent('global-create-note', { cancelable: true })
          if (window.dispatchEvent(event)) {
            const navigate = isMobile ? handleNavigate : navigateActiveTab
            navigate("notes")
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('global-create-note', { cancelable: true }))
            }, 150)
          }
        } else { // Ctrl+N -> Task
          const event = new CustomEvent('global-create-task', { cancelable: true })
          if (window.dispatchEvent(event)) {
            const navigate = isMobile ? handleNavigate : navigateActiveTab
            navigate("home")
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('global-create-task', { cancelable: true }))
            }, 150)
          }
        }
        return
      }
      
      if (e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault()
        const currentTab = tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0]
        if (!isMobile && currentTab && currentTab.route.kind === "empty" && !currentTab.ui.objectId) {
          void (async () => {
            const newTaskId = await handleCreateTask({
              description: "New task",
              contextIds: [],
              projectId: null,
              personId: null,
              processed: false,
            })
            if (newTaskId) {
              openObjectFullScreenOnTab(currentTab.id, newTaskId, "edit")
            }
          })()
          return
        }
        const event = new CustomEvent('global-create-task', { cancelable: true })
        if (window.dispatchEvent(event)) {
          const navigate = isMobile ? handleNavigate : navigateActiveTab
          navigate("home")
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('global-create-task', { cancelable: true }))
          }, 100)
        }
        return
      }

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest("[contenteditable]")))
      ) {
        return
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault()
        handleDesktopBack()
        return
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault()
        handleDesktopForward()
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      const navigate = isMobile ? handleNavigate : navigateActiveTab
      const key = e.key.toUpperCase()
      if (key === "I") navigate("home")
      if (key === "A") navigate("all")
      if (key === "P") navigate("projects")
      if (key === "C") navigate("contexts")
      if (key === "U") navigate("persons")
      if (key === "S") navigate("settings")
      if (key === "N") navigate("notes")
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [isMobile, addTab, toggleSidebar, selectTab, navigateActiveTab, handleNavigate, handleDesktopBack, handleDesktopForward])

  useEffect(() => {
    const viewParam = searchParams.get("view")
    if (viewParam?.startsWith("slot-") && savedViews.length > 0) {
      const slotIndex = parseInt(viewParam.split("-")[1], 10) - 1
      if (slotIndex >= 0) {
        const sorted = [...savedViews].sort(
          (a, b) =>
            new Date(a.date_created).getTime() -
            new Date(b.date_created).getTime(),
        )
        const targetView = sorted[slotIndex]
        if (targetView) {
          if (!isMobile) navigateActiveTab("saved-view", targetView.id)
          else handleNavigate("saved-view", targetView.id)
        } else {
          if (!isMobile) navigateActiveTab("home")
          else handleNavigate("home")
        }
      }
    }
  }, [searchParams, savedViews.length, isMobile, navigateActiveTab])

  const closedProjectIds = useMemo(() => {
    return new Set(projects.filter((p) => p.status === "Closed").map((p) => p.id))
  }, [projects])

  const inboxCount = useMemo(() => {
    return inboxTasks.filter(
      (t) =>
        isTaskVisibleByShowOnRule(t) &&
        t.status !== "Done" &&
        !(t.project_id && closedProjectIds.has(t.project_id)),
    ).length
  }, [inboxTasks, closedProjectIds])

  const totalCount = useMemo(() => {
    return activeTasks.filter(
      (t) => !(t.project_id && closedProjectIds.has(t.project_id)),
    ).length
  }, [activeTasks, closedProjectIds])

  const allTasks = useMemo(() => {
    const map = new Map<string, Task>()
    activeTasks.forEach((t) => map.set(t.id, t))
    inboxTasks.forEach((t) => map.set(t.id, t))
    return Array.from(map.values())
  }, [activeTasks, inboxTasks])

  const todayFilter = useTodaySectionFilter()
  const todayStr = new Date().toLocaleDateString("en-CA")
  const todayCount = useMemo(() => {
    return activeTasks.filter(
      (t) =>
        isTaskForTodaySection(t, todayFilter, todayStr) &&
        !(t.project_id && closedProjectIds.has(t.project_id)),
    ).length
  }, [activeTasks, todayFilter, todayStr, closedProjectIds])

  const workspaceContentProps = {
    inboxTasks,
    activeTasks,
    notes,
    projects,
    persons,
    contexts,
    tags,
    urgencies,
    savedViews,
    syncStatus,
    userUid: user.uid,
    userCreationTime: user.metadata?.creationTime,
    onSyncCalendar: handleSyncCalendar,
    onCreateTask: handleCreateTask,
    onCreateNote: handleCreateNote,
    onUpdateTask: handleUpdateTask,
    onToggleProcessed: handleToggleProcessed,
    onToggleStatus: handleToggleStatus,
    onArchiveTask: handleArchiveTask,
    onDeleteTask: handleDeleteTask,
    onDeleteTasks: handleDeleteTasks,
    onDuplicateTask: handleDuplicateTask,
    onAddProject: handleAddProject,
    onUpdateProject: handleUpdateProject,
    onDeleteProject: handleDeleteProject,
    onReorderProjects: handleReorderProjects,
    onAddTag: handleAddTag,
    onUpdateTag: handleUpdateTag,
    onDeleteTag: handleDeleteTag,
    onDeleteAllTasks: handleDeleteAllTasks,
    onResetDatabase: async () => {
      await db.remove()
      window.location.reload()
    },
    onInsertPerson: async (p: Omit<Person, "id">) => {
      await db.persons.insert({ id: crypto.randomUUID(), ...p })
    },
    onPatchPerson: async (p: Person) => {
      const doc = await db.persons.findOne(p.id).exec()
      if (doc) await doc.incrementalPatch(p)
    },
    onRemovePerson: async (id: string) => {
      const doc = await db.persons.findOne(id).exec()
      if (doc) await doc.remove()
    },
    onInsertContext: async (c: Omit<Context, "id">) => {
      const id = crypto.randomUUID()
      await db.contexts.insert({ id, ...c, order: c.order ?? contexts.length })
      return id
    },
    onPatchContext: async (c: Context) => {
      const doc = await db.contexts.findOne(c.id).exec()
      if (doc) await doc.incrementalPatch(c)
    },
    onRemoveContext: async (id: string) => {
      const doc = await db.contexts.findOne(id).exec()
      if (doc) await doc.remove()
    },
    onReorderContexts: handleReorderContexts,
    onInsertUrgency: async (u: Omit<UrgencyLevel, "id">) => {
      await db.urgencies.insert({ id: crypto.randomUUID(), ...u })
    },
    onPatchUrgency: async (u: UrgencyLevel) => {
      const doc = await db.urgencies.findOne(u.id).exec()
      if (doc) await doc.incrementalPatch(u)
    },
    onRemoveUrgency: async (id: string) => {
      const doc = await db.urgencies.findOne(id).exec()
      if (doc) await doc.remove()
    },
  }

  const renderMobileTasksContent = () => (
    <WorkspaceViewContent
      {...workspaceContentProps}
      route={{
        kind: "view",
        view: initialProjectId ? "projects" : (activeView === "notes" ? "home" : activeView),
        savedViewId: activeSavedViewId,
        settingsTab: activeSettingsTab,
      }}
      defaultProjectTab="tasks"
      ui={{
        initialContextId,
        initialPersonId,
        initialTagId: undefined,
        initialProjectId,
      }}
      onNavigate={handleNavigate}
      onUpdateUi={(patch) => {
        if ("initialContextId" in patch) setInitialContextId(patch.initialContextId)
        if ("initialPersonId" in patch) setInitialPersonId(patch.initialPersonId)
        if ("initialProjectId" in patch) {
          setInitialProjectId(patch.initialProjectId)
          lastOpenProjectIdRef.current = patch.initialProjectId || undefined
        }
      }}
    />
  )

  const renderMobileNotesContent = () => (
    <WorkspaceViewContent
      {...workspaceContentProps}
      route={{
        kind: "view",
        view: initialProjectId
          ? "projects"
          : activeView === "bookmarks"
            ? "bookmarks"
            : activeView === "projects"
              ? "projects"
              : activeView === "tags"
                ? "tags"
                : "notes",
      }}
      defaultProjectTab="notes"
      ui={{
        initialTagId,
        initialProjectId,
      }}
      onNavigate={handleNavigate}
      onUpdateUi={(patch) => {
        if ("initialTagId" in patch) setInitialTagId(patch.initialTagId)
        if ("initialProjectId" in patch) {
          setInitialProjectId(patch.initialProjectId)
          lastOpenProjectIdRef.current = patch.initialProjectId || undefined
        }
      }}
    />
  )

  const findObjectById = useCallback(
    (id: string): Task | null =>
      activeTasks.find((t) => t.id === id) ??
      notes.find((t) => t.id === id) ??
      inboxTasks.find((t) => t.id === id) ??
      null,
    [activeTasks, notes, inboxTasks],
  )

  const [directOpenTask, setDirectOpenTask] = useState<Task | null>(null)
  const [directOpenSelectDescription, setDirectOpenSelectDescription] = useState(false)
  const pendingOpenObjectIdRef = useRef<string | null>(null)
  const isNavigatingProjectDirectRef = useRef(false)

  // Preserve the open tab's view, filters, and open item when resizing between desktop and mobile viewports
  const prevIsMobileRef = useRef<boolean>(
    typeof window !== "undefined" ? window.innerWidth < 768 : false,
  )
  const pendingEmblaIndexRef = useRef<number | null>(null)

  useEffect(() => {
    const wasMobile = prevIsMobileRef.current
    if (wasMobile === isMobile) return
    prevIsMobileRef.current = isMobile

    if (isMobile) {
      // Desktop -> Mobile: sync active desktop tab into mobile state
      const currentTab =
        tabsRef.current.find((t) => t.id === activeTabIdRef.current) ??
        tabsRef.current[0]
      if (!currentTab) return

      const targetView: ViewKey =
        currentTab.route.kind === "view" ? currentTab.route.view : "home"
      const targetSavedViewId =
        currentTab.route.kind === "view"
          ? (currentTab.route.savedViewId ?? null)
          : null
      const targetSettingsTab =
        currentTab.route.kind === "view"
          ? currentTab.route.settingsTab
          : undefined

      setActiveView(targetView)
      setActiveSavedViewId(targetSavedViewId)
      if (targetSettingsTab) setActiveSettingsTab(targetSettingsTab)

      setInitialContextId(currentTab.ui.initialContextId)
      setInitialPersonId(currentTab.ui.initialPersonId)
      setInitialTagId(currentTab.ui.initialTagId)
      setInitialProjectId(currentTab.ui.initialProjectId)
      if (currentTab.ui.initialProjectId) {
        lastOpenProjectIdRef.current = currentTab.ui.initialProjectId
      }

      const openObj = currentTab.ui.objectId
        ? findObjectById(currentTab.ui.objectId)
        : null
      setDirectOpenTask(openObj)

      const isNotesSection =
        targetView === "notes" ||
        targetView === "bookmarks" ||
        targetView === "tags" ||
        !!currentTab.ui.initialTagId ||
        openObj?.type === "note"
      const nextSection: "tasks" | "notes" = isNotesSection ? "notes" : "tasks"
      setMobileSection(nextSection)
      pendingEmblaIndexRef.current = nextSection === "notes" ? 1 : 0
    } else {
      // Mobile -> Desktop: sync mobile state back into active desktop tab
      const targetTabId = activeTabIdRef.current || tabsRef.current[0]?.id
      if (!targetTabId) return

      const targetView: ViewKey = initialProjectId
        ? "projects"
        : mobileSection === "notes"
          ? activeView === "bookmarks"
            ? "bookmarks"
            : activeView === "projects"
              ? "projects"
              : activeView === "tags"
                ? "tags"
                : "notes"
          : activeView === "notes"
            ? "home"
            : activeView

      const urlObjId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("objectId") ||
            undefined
          : undefined
      const openObjectId = directOpenTask?.id || urlObjId

      setTabs((prev) =>
        prev.map((t) =>
          t.id === targetTabId
            ? {
                ...t,
                route: {
                  kind: "view",
                  view: targetView,
                  savedViewId: activeSavedViewId,
                  settingsTab: activeSettingsTab,
                },
                ui: {
                  ...t.ui,
                  initialContextId,
                  initialPersonId,
                  initialTagId,
                  initialProjectId,
                  objectId: openObjectId,
                  objectMode: openObjectId ? "edit" : undefined,
                },
              }
            : t,
        ),
      )
      if (directOpenTask) {
        setDirectOpenTask(null)
      }
    }
  }, [
    isMobile,
    activeView,
    activeSavedViewId,
    activeSettingsTab,
    initialContextId,
    initialPersonId,
    initialTagId,
    initialProjectId,
    mobileSection,
    directOpenTask,
    findObjectById,
  ])

  useEffect(() => {
    if (isMobile && emblaApi && pendingEmblaIndexRef.current !== null) {
      const targetIdx = pendingEmblaIndexRef.current
      pendingEmblaIndexRef.current = null
      emblaApi.scrollTo(targetIdx, true)
      setMobileSection(targetIdx === 1 ? "notes" : "tasks")
    }
  }, [isMobile, emblaApi])

  const openObjectById = useCallback(
    async (objectId: string) => {
      let task = findObjectById(objectId)
      if (!task && db) {
        try {
          const doc = await db.tasks.findOne(objectId).exec()
          if (doc) task = doc.toJSON() as Task
        } catch (e) {}
      }
      if (task) {
        if (isMobile) {
          if (task.type === "note") {
            setMobileSection("notes")
            emblaApi?.scrollTo(1)
          } else {
            setMobileSection("tasks")
            emblaApi?.scrollTo(0)
          }
          setDirectOpenTask(task)
        } else {
          updateTabUi(activeTabIdRef.current, { objectId: task.id, objectMode: "edit" })
        }
        return true
      }
      return false
    },
    [findObjectById, db, isMobile, emblaApi, updateTabUi],
  )

  // Always call the latest openObjectById from long-lived listeners without
  // re-subscribing. Previously this effect depended on openObjectById (which
  // changes on every task-list update) and re-read ?objectId= from the URL each
  // time, so any autosave while a task dialog was open (the URL carries
  // ?objectId= on mobile) re-opened a second dialog on top of the first.
  const openObjectByIdRef = useRef(openObjectById)
  openObjectByIdRef.current = openObjectById

  // Check URL on mount and on popstate for ?objectId=... (e.g. opened from notification or history back)
  useEffect(() => {
    if (typeof window === "undefined") return

    let notFoundTimer: NodeJS.Timeout | null = null

    const checkUrlForObject = () => {
      const params = new URLSearchParams(window.location.search)
      const objId = params.get("objectId") || params.get("taskId") || params.get("noteId")
      if (objId) {
        pendingOpenObjectIdRef.current = objId
        if (notFoundTimer) clearTimeout(notFoundTimer)

        openObjectByIdRef.current(objId).then((opened) => {
          if (opened) {
            pendingOpenObjectIdRef.current = null
          } else {
            // Give 2.5s for initial RxDB replication / stream hydration
            notFoundTimer = setTimeout(() => {
              if (pendingOpenObjectIdRef.current === objId) {
                pendingOpenObjectIdRef.current = null
                void (async () => {
                  try {
                    const res = await fetch(`/api/public/${encodeURIComponent(objId)}`)
                    if (res.ok) {
                      const data = await res.json().catch(() => null)
                      if (data?.public_id && typeof window !== "undefined") {
                        window.location.replace(`/p/${encodeURIComponent(data.public_id)}`)
                        return
                      }
                    }
                  } catch {}
                  if (typeof window !== "undefined") {
                    const p = new URLSearchParams(window.location.search)
                    p.delete("objectId")
                    p.delete("taskId")
                    p.delete("noteId")
                    p.delete("title")
                    p.delete("t")
                    p.delete("_t")
                    const qs = p.toString()
                    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
                    window.history.replaceState(window.history.state, "", newUrl)
                  }
                  updateTabUi(activeTabIdRef.current, { objectId: undefined, objectMode: undefined })
                  toast.error("This item doesn't exist or you don't have access to it.")
                })()
              }
            }, 2500)
          }
        })
      } else {
        setDirectOpenTask(null)
      }
    }

    checkUrlForObject()

    window.addEventListener("popstate", checkUrlForObject)
    
    const handleOpenTaskEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ taskId: string }>
      openObjectByIdRef.current(customEvent.detail.taskId)
    }
    window.addEventListener("open-task", handleOpenTaskEvent)

    return () => {
      if (notFoundTimer) clearTimeout(notFoundTimer)
      window.removeEventListener("popstate", checkUrlForObject)
      window.removeEventListener("open-task", handleOpenTaskEvent)
    }
  }, [])

  // When tasks update via RxDB replication, check if there's a pending object to open
  useEffect(() => {
    if (pendingOpenObjectIdRef.current) {
      openObjectById(pendingOpenObjectIdRef.current).then((opened) => {
        if (opened) {
          pendingOpenObjectIdRef.current = null
        }
      })
    }
  }, [activeTasks, notes, inboxTasks, openObjectById])

  // Listen for Service Worker notification click events while app is already open
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "OPEN_OBJECT" && event.data?.objectId) {
        const objId = event.data.objectId
        openObjectById(objId).then((opened) => {
          if (!opened) {
            pendingOpenObjectIdRef.current = objId
          }
        })
      }
    }

    navigator.serviceWorker.addEventListener("message", handleSwMessage)
    return () => {
      navigator.serviceWorker.removeEventListener("message", handleSwMessage)
    }
  }, [openObjectById])

  // Support W3C Web App Launch Handler API (e.g. Chrome / Edge / Android PWA link capture)
  useEffect(() => {
    if (typeof window === "undefined" || !("launchQueue" in window)) return

    try {
      // @ts-ignore
      window.launchQueue.setConsumer((launchParams: any) => {
        if (!launchParams?.targetURL) return
        try {
          const url = new URL(launchParams.targetURL)
          const objId = url.searchParams.get("objectId")
          if (objId) {
            openObjectById(objId).then((opened) => {
              if (!opened) {
                pendingOpenObjectIdRef.current = objId
              }
            })
          }
        } catch (err) {
          console.warn("[PWA] Error parsing targetURL from launchQueue:", err)
        }
      })
    } catch (e) {
      console.warn("[PWA] LaunchQueue registration error:", e)
    }
  }, [openObjectById])

  const routeLabel = useCallback(
    (route: TabRoute, task?: Task | null): string => {
      if (route.kind !== "view") return "New tab"
      if (route.view === "saved-view") {
        return savedViews.find((v) => v.id === route.savedViewId)?.name || "Saved View"
      }
      // When inside a project detail and viewing a note/task, show the project name
      if (
        (route.view === "projects" || route.view === "notes") &&
        task?.project_id
      ) {
        const proj = projects.find((p) => p.id === task.project_id)
        if (proj) return proj.name
      }
      return VIEW_TITLES[route.view]
    },
    [savedViews, projects],
  )

  const sidebarActive = isMobile
    ? { view: activeView, savedViewId: activeSavedViewId }
    : getSidebarActive(activeTab.route)

  const desktopSavedViewId =
    activeTab.route.kind === "view" && activeTab.route.view === "saved-view"
      ? activeTab.route.savedViewId
      : null
  const desktopSavedViewName = desktopSavedViewId
    ? savedViews.find((v) => v.id === desktopSavedViewId)?.name
    : undefined

  const desktopMainPadding = (route: TabRoute) =>
    route.kind === "view" &&
    (route.view === "all" ||
      route.view === "saved-view" ||
      route.view === "notes")
      ? "px-0 md:px-6 pt-0 pb-28 md:py-6"
      : "px-4 md:px-6 pt-6 pb-28 md:py-6"

  const [tourExpandedGroups, setTourExpandedGroups] = useState<Record<string, boolean>>({})

  const tourSampleFlags = useMemo(
    () => ({
      hasSampleTask: inboxTasks.some(
        (t) => t.id === "t_sample" || t.description === "This is a sample task",
      ),
      hasSampleProject: projects.some(
        (p) => p.id === "p_first" && p.status !== "Closed",
      ),
      hasSampleTags: tags.some(
        (t) => t.id === "tag_meeting_notes" || t.id === "tag_health",
      ),
    }),
    [inboxTasks, projects, tags],
  )

  const tourNavHelpers = useMemo(
    () => ({
      isMobile,
      navigateToHome: () => {
        if (isMobile) {
          handleNavigate("home")
        } else {
          navigateActiveTab("home")
        }
      },
      setSidebarExpandedGroup: (groupKey: string, expanded: boolean) => {
        setTourExpandedGroups((prev) => ({ ...prev, [groupKey]: expanded }))
      },
      switchMobileSection: (section: "tasks" | "notes") => {
        setMobileSection(section)
        if (emblaApi) {
          emblaApi.scrollTo(section === "notes" ? 1 : 0)
        }
        if (section === "notes") {
          handleNavigate("notes")
        }
      },
    }),
    [isMobile, handleNavigate, navigateActiveTab, emblaApi],
  )

  return (
    <TourProvider
      userUid={user.uid}
      userEmail={user.email}
      isMobile={isMobile}
      sampleFlags={tourSampleFlags}
      navHelpers={tourNavHelpers}
    >
    <div className="flex h-[100dvh] w-full bg-background overflow-hidden">
      <AppSidebar
        active={sidebarActive.view ?? "home"}
        activeSavedViewId={sidebarActive.savedViewId}
        sidebarSelectionActive={sidebarActive.view !== null}
        collapsed={sidebarCollapsed}
        onChange={isMobile ? handleNavigate : navigateActiveTab}
        onEditSavedView={setEditingView}
        onDeleteSavedView={handleDeleteSavedView}
        inboxCount={inboxCount}
        todayCount={todayCount}
        totalCount={totalCount}
        syncStatus={syncStatus}
        workspaceLabel={workspaceLabel}
        workspaceInitial={workspaceInitial}
        savedViews={savedViews}
        projects={projects}
        contexts={contexts}
        tags={tags}
        persons={persons}
        onReorderSavedViews={handleReorderSavedViews}
        onReorderContexts={handleReorderContexts}
        onReorderProjects={handleReorderProjects}
        user={user}
        onSignOut={onSignOut}
        showUserMenu={!isMobile}
        forceExpandedGroups={tourExpandedGroups}
        onAddContext={async (name) => {
          await workspaceContentProps.onInsertContext({ name, icon: "briefcase", color: "#6b7280" })
        }}
        onAddTag={async (name) => {
          await handleAddTag({ name, icon: "tag", color: "#6b7280" })
        }}
      />

      <div className="flex min-w-0 h-full flex-1 flex-col overflow-hidden">
        <AppHeader
          hideHeaderVisually={isMobile && !!initialProjectId}
          view={
            isMobile
              ? (mobileSection === "tasks" 
                ? (activeView === "all" && initialContextId ? "contexts" : activeView === "all" && initialProjectId ? "projects" : activeView)
                : (initialTagId ? "tags" : initialProjectId ? "projects" : activeView === "bookmarks" ? "bookmarks" : "notes")) as ViewKey
            : activeTab.route.kind === "view"
              ? activeTab.route.view
              : "home"
          }
          hideMobileTitle={
            isMobile && !!initialProjectId
          }
          savedViewName={
            isMobile
              ? savedViews.find((v) => v.id === activeSavedViewId)?.name
              : desktopSavedViewName
          }
          onNavigate={isMobile ? handleNavigate : navigateActiveTab}
          user={user}
          onSignOut={onSignOut}
          syncStatus={syncStatus}
          tasks={allTasks}
          notes={notes}
          projects={projects}
          persons={persons}
          contexts={contexts}
          tags={tags}
          urgencies={urgencies}
          onUpdateTask={handleUpdateTask}
          onDeleteTask={handleDeleteTask}
          onDuplicateTask={handleDuplicateTask}
          desktopTabs={!isMobile}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          onBack={handleDesktopBack}
          onForward={handleDesktopForward}
          canGoBack={canDesktopGoBack}
          canGoForward={canDesktopGoForward}
          tabBar={
            !isMobile ? (
              <WorkspaceTabBar
                tabs={tabs}
                activeTabId={activeTabId}
                savedViews={savedViews}
                projects={projects}
                contexts={contexts}
                persons={persons}
                tags={tags}
                onSelect={selectTab}
                onClose={closeTab}
                onAdd={addTab}
                onReorder={(sourceId, targetId) => {
                  setTabs((prev) => {
                    const arr = [...prev]
                    const srcIdx = arr.findIndex((t) => t.id === sourceId)
                    const tgtIdx = arr.findIndex((t) => t.id === targetId)
                    if (srcIdx === -1 || tgtIdx === -1) return prev
                    const [moved] = arr.splice(srcIdx, 1)
                    arr.splice(tgtIdx, 0, moved)
                    return arr
                  })
                }}
                resolveObjectTitle={(id) => findObjectById(id)?.description}
              />
            ) : undefined
          }
          tabToolbar={
            !isMobile && !activeTab.ui.objectId ? tabToolbar : undefined
          }
          tabPortalContainer={!isMobile ? activePortalContainer : null}
          onExpandFullScreen={
            !isMobile
              ? (taskId, objectMode) =>
                  openObjectFullScreenOnTab(activeTabId, taskId, objectMode)
              : undefined
          }
          mobileCenterContent={
            <div data-tour="mobile-section-toggle" className="flex bg-muted/50 rounded-lg p-1 w-[160px] relative">
              <div
                className={cn(
                  "absolute inset-y-1 w-[calc(50%-0.25rem)] rounded-md bg-background shadow-sm transition-transform duration-300 ease-in-out",
                  mobileSection === "notes" ? "translate-x-full" : "translate-x-0"
                )}
              />
              <button 
                onClick={() => emblaApi?.scrollTo(0)}
                className={cn("flex-1 flex items-center justify-center font-medium text-[13px] transition-colors relative z-10 py-1", mobileSection === "tasks" ? "text-foreground" : "text-muted-foreground")}
              >
                Tasks
              </button>
              <button 
                onClick={() => emblaApi?.scrollTo(1)}
                className={cn("flex-1 flex items-center justify-center font-medium text-[13px] transition-colors relative z-10 py-1", mobileSection === "notes" ? "text-foreground" : "text-muted-foreground")}
              >
                Notes
              </button>
            </div>
          }
        />

        <main
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-hidden",
            isMobile && "relative bg-background",
          )}
        >
          {isMobile ? (
            <div className="flex flex-col h-full w-full">
              {initialProjectId && currentProject && (
                <div className="bg-background">
                  <div className="px-2 pt-2">
                    <ProjectHeader
                      project={currentProject}
                      projects={projects}
                      tasks={activeTasks}
                      notes={notes}
                      persons={persons}
                      onBack={handleBackFromProject}
                      onUpdateProject={handleUpdateProject}
                      onDeleteProject={(id) => {
                        handleDeleteProject(id)
                        handleBackFromProject()
                      }}
                      onEdit={() => setEditingProject(currentProject)}
                    />
                  </div>
                  
                  {/* Static Project Tabs */}
                  <div className="mt-2 flex items-center gap-1 border-b border-border px-2 bg-background">
                    <button
                      type="button"
                      onClick={() => emblaApi?.scrollTo(0)}
                      className={cn(
                        "relative inline-flex items-center gap-1.5 px-3 py-2 text-sm transition-colors",
                        mobileSection === "tasks" ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Tasks
                      <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground font-medium">
                        {activeTasks.filter(t => t.project_id === currentProject.id && t.processed).length}
                      </span>
                      {mobileSection === "tasks" && (
                        <span className="absolute inset-x-0 -bottom-px h-px bg-primary" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => emblaApi?.scrollTo(1)}
                      className={cn(
                        "relative inline-flex items-center gap-1.5 px-3 py-2 text-sm transition-colors",
                        mobileSection === "notes" ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                      Notes
                      <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground font-medium">
                        {notes.filter(n => n.project_id === currentProject.id).length}
                      </span>
                      {mobileSection === "notes" && (
                        <span className="absolute inset-x-0 -bottom-px h-px bg-primary" />
                      )}
                    </button>
                  </div>
                </div>
              )}
              {/* Mobile Floating Search Button */}
              <div 
                style={{ bottom: "calc(var(--bottom-nav-height, 72px) + 76px)" }}
                className="fixed right-4 z-40 flex flex-col items-end gap-3 md:hidden"
              >
                <button
                  type="button"
                  data-tour="mobile-search"
                  onClick={() => window.dispatchEvent(new CustomEvent("open-search"))}
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground shadow-lg border border-border active:scale-95 transition-transform"
                  aria-label="Search"
                >
                  <Search className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-hidden" ref={emblaRef}>
                <div className="flex h-full">
                  <div className="flex-[0_0_100%] min-w-0 flex flex-col relative h-full transform-gpu">
                    <div className="flex-1 overflow-y-auto px-0 pt-0 pb-28">
                      {renderMobileTasksContent()}
                    </div>
                    <TasksMobileNav
                      active={mobileSelectorType || (activeView === "saved-view" ? "views" : (activeView === "all" && initialContextId) ? "contexts" : (activeView === "projects" || initialProjectId) ? "projects" : activeView)}
                      activeSavedViewId={activeSavedViewId}
                      onChange={handleNavigate}
                      onOpenSelector={(type) => setMobileSelectorType((prev) => (prev === type ? null : type))}
                      inboxCount={inboxCount}
                      todayCount={todayCount}
                    />
                  </div>

                  <div className="flex-[0_0_100%] min-w-0 flex flex-col relative h-full transform-gpu">
                    <div className="flex-1 overflow-y-auto px-0 pt-0 pb-28">
                      {renderMobileNotesContent()}
                    </div>
                    <NotesMobileNav
                      active={mobileSelectorType || (initialTagId ? "tags" : initialProjectId ? "projects" : activeView === "bookmarks" ? "bookmarks" : activeView === "projects" ? "projects" : "notes")}
                      onChange={handleNavigate}
                      onOpenSelector={(type) => setMobileSelectorType((prev) => (prev === type ? null : type))}
                    />
                  </div>
                </div>
              </div>
              
              <MobileSelector
                isOpen={mobileSelectorType !== null}
                type={mobileSelectorType}
                onClose={() => setMobileSelectorType(null)}
                contexts={contexts}
                projects={projects.filter((p) => p.status !== "Closed")}
                tags={tags}
                savedViews={savedViews}
                onReorderContexts={handleReorderContexts}
                onReorderProjects={handleReorderProjects}
                onSelectContext={(id) => { handleNavigate("all"); setInitialContextId(id) }}
                onSelectProject={(id) => { 
                  handleNavigate("projects", undefined, undefined, undefined, { initialProjectId: id })
                }}
                onSelectTag={(id) => { handleNavigate("notes"); setInitialTagId(id) }}
                onAddContext={async (name) => {
                  const id = await workspaceContentProps.onInsertContext({ name, icon: "briefcase", color: "#6b7280" })
                  handleNavigate("all")
                  setInitialContextId(id)
                }}
                onAddTag={async (name) => {
                  const id = await handleAddTag({ name, icon: "tag", color: "#6b7280" })
                  handleNavigate("notes")
                  setInitialTagId(id)
                }}
                onSelectView={(id) => { handleNavigate("saved-view", id) }}
                onEditView={(view) => setEditingView(view)}
                onDeleteView={handleDeleteSavedView}
              />
            </div>
          ) : (
            tabs.map((tab) => {
              const isActive = tab.id === activeTabId
              return (
                <TabPortalProvider
                  key={tab.id}
                  hidden={!isActive}
                  isActive={isActive}
                  onContainer={handleActivePortalContainer}
                >
                  <TabToolbarProvider
                    isActive={isActive}
                    onChange={setTabToolbar}
                  >
                    <TabObjectProvider
                      value={{
                        openObjectFullScreen: (taskId, objectMode, options) => {
                          openObjectFullScreenOnTab(tab.id, taskId, objectMode, options)
                        },
                        openObjectInNewTab: (taskId, objectMode, options) => {
                          const newTab = createTabFromRoute(tab.route)
                          newTab.ui = {
                            objectId: taskId,
                            objectMode,
                            objectSelectDescription: options?.selectDescription ? true : undefined,
                          }
                          setTabs((prev) => [...prev, newTab])
                          setActiveTabId(newTab.id)
                        },
                      }}
                    >
                      {tab.ui.objectId && (
                        <ObjectFullScreenView
                          task={findObjectById(tab.ui.objectId)}
                          objectId={tab.ui.objectId}
                          previousLabel={routeLabel(tab.route, findObjectById(tab.ui.objectId))}
                          selectDescriptionOnOpen={!!tab.ui.objectSelectDescription}
                          onDescriptionSelected={() => {
                            updateTabUi(tab.id, { objectSelectDescription: undefined })
                          }}
                          onBack={() => {
                            if (typeof window !== "undefined" && typeof window.history.state?.idx === "number" && window.history.state.idx > 0) {
                              window.history.back()
                            } else {
                              updateTabUi(tab.id, {
                                objectId: undefined,
                                objectMode: undefined,
                                objectSelectDescription: undefined,
                              })
                              if (typeof window !== "undefined") {
                                const params = new URLSearchParams(window.location.search)
                                params.delete("objectId")
                                params.delete("taskId")
                                params.delete("noteId")
                                params.delete("title")
                                params.delete("t")
                                params.delete("_t")
                                const qs = params.toString()
                                const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
                                window.history.replaceState(window.history.state, "", newUrl)
                              }
                            }
                          }}
                          projects={projects}
                          persons={persons}
                          contexts={contexts}
                          tags={tags}
                          urgencies={urgencies}
                          onUpdate={handleUpdateTask}
                          onDeleteTask={handleDeleteTask}
                          onDuplicate={async (t) => {
                            const dup = await handleDuplicateTask(t)
                            if (dup) {
                              openObjectFullScreenOnTab(tab.id, dup.id, "edit", {
                                selectDescription: true,
                              })
                            }
                          }}
                        />
                      )}
                      <div
                        className={cn(
                          "flex min-h-0 flex-1 flex-col overflow-y-auto",
                          desktopMainPadding(tab.route),
                          tab.ui.objectId && "hidden",
                        )}
                      >
                        <div className="min-h-full w-full">
                          <WorkspaceViewContent
                            {...workspaceContentProps}
                            hideDesktopAdd
                            route={tab.route}
                            ui={tab.ui}
                            onNavigate={(view, savedViewId, settingsTab) => {
                              navigateTab(
                                tab.id,
                                view,
                                savedViewId,
                                settingsTab,
                                false,
                              )
                              if (isActive) {
                                syncUrlToRoute({
                                  kind: "view",
                                  view,
                                  savedViewId: savedViewId ?? null,
                                  settingsTab,
                                })
                              }
                            }}
                            onUpdateUi={(patch) => {
                              updateTabUi(tab.id, patch)
                              // Selecting/clearing a project inside the Projects view must create a
                              // real history entry carrying ?project=, otherwise Back (app or browser)
                              // restores a URL without it and lands on All Projects.
                              if (
                                isActive &&
                                "initialProjectId" in patch &&
                                patch.initialProjectId !== tab.ui.initialProjectId &&
                                typeof window !== "undefined"
                              ) {
                                const params = new URLSearchParams(window.location.search)
                                if (patch.initialProjectId) params.set("project", patch.initialProjectId)
                                else params.delete("project")
                                params.delete("objectId")
                                params.delete("taskId")
                                params.delete("noteId")
                                const qs = params.toString()
                                const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
                                const currentIdx = typeof window.history.state?.idx === "number" ? window.history.state.idx : 0
                                const nextIdx = currentIdx + 1
                                window.history.pushState({ idx: nextIdx }, "", newUrl)
                                window.dispatchEvent(new CustomEvent("app-history-change", { detail: { idx: nextIdx } }))
                                if (patch.initialProjectId) lastOpenProjectIdRef.current = patch.initialProjectId
                              }
                            }}
                          />
                        </div>
                      </div>
                    </TabObjectProvider>
                  </TabToolbarProvider>
                </TabPortalProvider>
              )
            })
          )}
        </main>
      </div>

      <SaveViewDialog
        open={!!editingView}
        onOpenChange={(open) => !open && setEditingView(null)}
        onSave={handleUpdateSavedView}
        editingView={editingView}
        contexts={contexts}
        projects={projects}
        persons={persons}
      />
      {editingProject && (
        <ProjectEditor
          open={!!editingProject}
          onOpenChange={(open) => !open && setEditingProject(null)}
          project={editingProject}
          onSave={async (updated) => {
            await handleUpdateProject(updated as Project)
            setEditingProject(null)
          }}
          persons={persons}
          contexts={contexts}
        />
      )}
      {directOpenTask && (
        <TaskDetailDialog
          task={directOpenTask}
          open={directOpenTask !== null}
          onOpenChange={(open) => {
            if (!open) {
              setDirectOpenSelectDescription(false)
              if (isNavigatingProjectDirectRef.current) {
                isNavigatingProjectDirectRef.current = false
                setDirectOpenTask(null)
                return
              }
              setDirectOpenTask(null)
              if (typeof window !== "undefined") {
                const params = new URLSearchParams(window.location.search)
                if (params.has("objectId") || params.has("taskId") || params.has("noteId")) {
                  params.delete("objectId")
                  params.delete("taskId")
                  params.delete("noteId")
                  params.delete("title")
                  params.delete("t")
                  params.delete("_t")
                  const qs = params.toString()
                  const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
                  window.history.replaceState(window.history.state, "", newUrl)
                }
              }
            }
          }}
          onNavigateProject={(projectId) => {
            isNavigatingProjectDirectRef.current = true
            setDirectOpenSelectDescription(false)
            setDirectOpenTask(null)
            window.dispatchEvent(
              new CustomEvent("navigate-to-project", {
                detail: { projectId },
              })
            )
          }}
          projects={projects}
          persons={persons}
          contexts={contexts}
          tags={tags}
          urgencies={urgencies}
          onUpdate={(updatedTask) => {
            handleUpdateTask(updatedTask)
            setDirectOpenTask(updatedTask)
          }}
          onDelete={(id) => {
            handleDeleteTask(id)
            setDirectOpenSelectDescription(false)
            setDirectOpenTask(null)
          }}
          onDuplicate={async (t) => {
            const dup = await handleDuplicateTask(t)
            if (dup) {
              setDirectOpenSelectDescription(true)
              setDirectOpenTask(dup)
            }
          }}
          selectDescriptionOnOpen={directOpenSelectDescription}
          onDescriptionSelected={() => setDirectOpenSelectDescription(false)}
          mode="edit"
        />
      )}
      <PaywallDialog
        open={paywallOpen}
        onOpenChange={setPaywallOpen}
        featureName={paywallFeature}
      />
    </div>
    </TourProvider>
  )
}
