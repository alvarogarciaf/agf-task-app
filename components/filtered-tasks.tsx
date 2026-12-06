"use client"

import { useMemo, useState, useEffect, useRef, useCallback } from "react"
import { useRegisterTabAdd } from "@/components/tab-toolbar-context"
import { useIsTabActive } from "@/components/tab-portal-context"
import { CalendarClock, Filter, X, Check, LayoutList, Columns3, Plus, RotateCcw, Star, MoreHorizontal, ChevronDown, Calendar as CalendarIcon, GripVertical } from "lucide-react"
import { format } from "date-fns"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { TasksTable, TASK_COLUMNS, COLUMN_MAP } from "@/components/tasks-table"
import type { TaskColumnKey } from "@/components/tasks-table"
import { useTableColumns } from "@/hooks/use-table-columns"
import { useIsMobile, MobileOverrideProvider } from "@/hooks/use-mobile"
import { TaskDetailDialog } from "@/components/task-detail-dialog"
import { FormMultiSelect } from "@/components/form-multi-select"
import { DropdownListItem } from "@/components/ui/dropdown-list-item"
import { ProjectSelect } from "@/components/project-select"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Calendar } from "@/components/ui/calendar"
import type { Context, Person, Project, Tag, Task, UrgencyLevel, SavedView } from "@/lib/types"
import { useDatabase } from "./db-provider"
import { SaveViewDialog } from "./save-view-dialog"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { v4 as uuidv4 } from "uuid"
import {
  isTaskHiddenOnlyByShowOn,
  isTaskVisibleByShowOnRule,
} from "@/lib/show-on-filter"
import { COLOR_PALETTE, ICONS } from "@/lib/constants"
import {
  getDefaultFilterMatchMode,
  useDefaultFilterMatchMode,
  type FilterMatchMode,
} from "@/lib/filter-match-mode"
import type { DateRange } from "react-day-picker"

interface FilteredTasksProps {
  tasks: Task[]
  projects: Project[]
  persons: Person[]
  contexts: Context[]
  tags?: Tag[]
  urgencies: UrgencyLevel[]
  onToggleProcessed: (id: string) => void
  onToggleStatus: (id: string) => void
  onUpdate: (task: Task) => void
  onArchiveTask?: (id: string) => void
  onDeleteTask?: (id: string) => void
  onDeleteTasks?: (ids: string[]) => Promise<void> | void
  onDuplicateTask?: (task: Task) => Promise<Task | null>
  initialContextId?: string | null
  initialContextIds?: string[]
  initialTagId?: string | null
  initialTagIds?: string[]
  initialPersonId?: string | null
  initialProjectId?: string | null
  initialShowStatus?: "all" | "open" | "done"
  initialIsGroupedByProject?: boolean
  initialShowHiddenByShowOn?: boolean
  initialSortKey?: string
  initialSortDirection?: "asc" | "desc"
  initialFilterMode?: "and" | "or"
  hideFilters?: ("status" | "context" | "project" | "person")[]
  storageKey?: string
  emptyTitle?: string
  emptyHint?: string
  itemNoun?: string
  inboxMode?: boolean
  /** When true, render note-appropriate columns/filters (tags instead of contexts). */
  notesMode?: boolean
  onCreate?: (input: {
    description: string
    contextIds: string[]
    projectId: string | null
    personId: string | null
    processed: boolean
    holdBackSync?: boolean
    bookmarked?: boolean
  }) => Promise<string | void>
  hideFilterBar?: boolean
  fullWidthOnMobile?: boolean
  nestedOnMobile?: boolean
  allowUnprocessed?: boolean
  hideDesktopAdd?: boolean
  defaultBookmarked?: boolean
}

export function FilteredTasks({
  tasks,
  projects,
  persons,
  contexts,
  tags = [],
  urgencies,
  onToggleProcessed,
  onToggleStatus,
  onUpdate,
  onArchiveTask,
  onDeleteTask,
  onDeleteTasks,
  onDuplicateTask,
  initialContextId,
  initialContextIds,
  initialTagId,
  initialTagIds,
  initialPersonId,
  initialProjectId,
  initialShowStatus,
  initialIsGroupedByProject,
  initialShowHiddenByShowOn,
  initialSortKey,
  initialSortDirection,
  initialFilterMode,
  hideFilters = [],
  storageKey,
  emptyTitle,
  emptyHint,
  itemNoun = "task",
  inboxMode = false,
  notesMode = false,
  onCreate,
  hideFilterBar = false,
  fullWidthOnMobile = false,
  nestedOnMobile = false,
  allowUnprocessed = false,
  hideDesktopAdd = false,
  defaultBookmarked = false,
}: FilteredTasksProps) {
  const isMobile = useIsMobile()
  const isTabActive = useIsTabActive()
  const defaultFilterMode = useDefaultFilterMatchMode()
  const [filterMode, setFilterMode] = useState<FilterMatchMode>(() => initialFilterMode ?? getDefaultFilterMatchMode())
  const [contextIds, setContextIds] = useState<string[]>(() => {
    if (initialContextIds) return initialContextIds
    if (initialContextId) return [initialContextId]
    return []
  })
  const [tagIds, setTagIds] = useState<string[]>(() => {
    if (initialTagIds) return initialTagIds
    if (initialTagId) return [initialTagId]
    return []
  })
  const [personId, setPersonId] = useState<string | null>(initialPersonId ?? null)
  const [projectIds, setProjectIds] = useState<string[]>(initialProjectId ? [initialProjectId] : [])
  // Single project when exactly one is selected; used for defaults (new task, saved view, grouping).
  const projectId = projectIds.length === 1 ? projectIds[0] : null
  const [showStatus, setShowStatus] = useState<"all" | "open" | "done">(initialShowStatus ?? "open")
  const [isCreating, setIsCreating] = useState(false)
  const [autoFocusTaskId, setAutoFocusTaskId] = useState<string | null>(null)
  const [prevTasksLength, setPrevTasksLength] = useState(tasks.length)
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" }>({
    key: initialSortKey ?? (notesMode ? "order" : "urgency"),
    direction: initialSortDirection ?? "asc",
  })
  /** When true, list only tasks hidden from the normal view because Show on is after today. */
  const [showHiddenByShowOn, setShowHiddenByShowOn] = useState(initialShowHiddenByShowOn ?? false)
  const [isGroupedByProject, setIsGroupedByProject] = useState(initialIsGroupedByProject ?? false)
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [actionDateRange, setActionDateRange] = useState<DateRange | undefined>()
  const [showMobileCalendar, setShowMobileCalendar] = useState(false)
  
  const activeFiltersCount =
    (!notesMode && showStatus !== "open" ? 1 : 0) +
    (!notesMode && contextIds.length > 0 ? 1 : 0) +
    (notesMode && tagIds.length > 0 ? 1 : 0) +
    (projectIds.length > 0 ? 1 : 0) +
    (personId ? 1 : 0) +
    (showHiddenByShowOn ? 1 : 0) +
    (isGroupedByProject ? 1 : 0) +
    (actionDateRange ? 1 : 0)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null)
  const db = useDatabase()

  // Column state lifted from TasksTable
  const defaultOrder = TASK_COLUMNS.map((c) => c.key) as TaskColumnKey[]
  const defaultVisibility = TASK_COLUMNS.reduce((acc, c) => {
    acc[c.key] = c.defaultVisible
    return acc
  }, {} as Record<TaskColumnKey, boolean>)
  // Notes show the tags column by default in place of task-only columns.
  if (notesMode) {
    defaultVisibility.tags = true
  }

  const columnState = useTableColumns<TaskColumnKey>(
    storageKey ?? "velocity:tasks-table:columns",
    defaultOrder,
    defaultVisibility,
  )
  
  // Sync state with initial props when they change (drill-down navigation)
  useEffect(() => {
    if (initialContextIds) {
      setContextIds(initialContextIds)
    } else {
      setContextIds(initialContextId ? [initialContextId] : [])
    }
    if (initialTagIds) {
      setTagIds(initialTagIds)
    } else {
      setTagIds(initialTagId ? [initialTagId] : [])
    }
    setPersonId(initialPersonId ?? null)
    setProjectIds(initialProjectId ? [initialProjectId] : [])
    setShowStatus(initialShowStatus ?? "open")
    setIsGroupedByProject(initialIsGroupedByProject ?? false)
    setShowHiddenByShowOn(initialShowHiddenByShowOn ?? false)
    if (initialFilterMode) {
      setFilterMode(initialFilterMode)
    }
    setSortConfig({
      key: initialSortKey ?? (notesMode ? "order" : "urgency"),
      direction: initialSortDirection ?? "asc",
    })
  }, [initialContextId, initialContextIds, initialTagId, initialTagIds, initialPersonId, initialProjectId, initialShowStatus, initialIsGroupedByProject, initialShowHiddenByShowOn, initialSortKey, initialSortDirection, initialFilterMode, notesMode])

  const firstOpenTaskIds = useMemo(() => {
    const map = new Set<string>()
    const orderDependentProjects = projects.filter(p => p.order_dependent)
    for (const project of orderDependentProjects) {
      const openTasks = tasks.filter(t => t.project_id === project.id && t.status === "Open")
      if (openTasks.length > 0) {
        openTasks.sort((a, b) => {
          const urgencyA = urgencies.find(u => u.id === a.urgency_id)?.order ?? 999
          const urgencyB = urgencies.find(u => u.id === b.urgency_id)?.order ?? 999
          if (urgencyA !== urgencyB) return urgencyA - urgencyB
          const orderA = a.order ?? 0
          const orderB = b.order ?? 0
          if (orderA !== orderB) return orderA - orderB
          return new Date(a.date_created).getTime() - new Date(b.date_created).getTime()
        })
        map.add(openTasks[0].id)
      }
    }
    return map
  }, [tasks, projects, urgencies])

  const filtered = useMemo(() => {
    return tasks
      .filter((t) => {
        // Each active filter dimension is a predicate. Dimensions hidden from the
        // filter bar are fixed scope (always required); the rest are combined with
        // the selected AND / OR mode.
        const fixed: ((t: Task) => boolean)[] = []
        const combinable: ((t: Task) => boolean)[] = []
        const add = (hidden: boolean, pred: (t: Task) => boolean) =>
          (hidden ? fixed : combinable).push(pred)

        if (!notesMode && contextIds.length > 0) {
          add(hideFilters.includes("context"), (x) =>
            filterMode === "and"
              ? contextIds.every((id) => (x.context_ids || []).includes(id))
              : contextIds.some((id) => (x.context_ids || []).includes(id)),
          )
        }
        if (notesMode && tagIds.length > 0) {
          add(false, (x) =>
            filterMode === "and"
              ? tagIds.every((id) => (x.tag_ids || []).includes(id))
              : tagIds.some((id) => (x.tag_ids || []).includes(id)),
          )
        }
        if (projectIds.length > 0) {
          add(hideFilters.includes("project"), (x) => !!x.project_id && projectIds.includes(x.project_id))
        }
        if (personId) {
          add(hideFilters.includes("person"), (x) => x.person_id === personId)
        }

        if (!fixed.every((p) => p(t))) return false
        if (combinable.length === 0) return true
        return filterMode === "and"
          ? combinable.every((p) => p(t))
          : combinable.some((p) => p(t))
      })
      .filter((t) => {
        // Tasks in closed projects stay hidden unless that project is explicitly selected
        if (t.project_id && !projectIds.includes(t.project_id)) {
          const project = projects.find((p) => p.id === t.project_id)
          if (project?.status === "Closed") return false
        }
        return true
      })
      .filter((t) => {
        // Order-dependent project logic
        if (!t.project_id) return true
        const project = projects.find(p => p.id === t.project_id)
        if (!project?.order_dependent) return true
        
        // If explicitly filtering by this project, show all tasks
        if (projectIds.includes(t.project_id)) return true
        
        // Otherwise, if the task is Open, only show it if it's the first one
        if (t.status === "Open") {
          return firstOpenTaskIds.has(t.id)
        }
        return true
      })
      .filter((t) => {
        // Notes have no inbox/processed/status semantics in the UI.
        if (notesMode) return true

        // 1. Visibility Rule: Inbox vs Everywhere Else
        if (inboxMode) {
          // Inbox only shows UNPROCESSED and OPEN tasks
          if (t.processed || t.status !== "Open") return false
        } else {
          // Everywhere else only shows PROCESSED tasks unless allowed (Done tasks are also visible in non-inbox views)
          if (!allowUnprocessed && !t.processed && t.status !== "Done") return false
          
          // 2. Status Filter: Open vs Done (only applies to non-inbox views)
          if (showStatus === "all") return true
          if (showStatus === "open") return t.status === "Open"
          return t.status === "Done"
        }

        return true
      })
      .filter((t) => true) // archived already excluded by RxDB query
      .filter((t) =>
        // Show-on hiding is a task-only concept.
        notesMode
          ? true
          : showHiddenByShowOn
            ? isTaskHiddenOnlyByShowOn(t)
            : isTaskVisibleByShowOnRule(t),
      )
      .filter((t) => {
        if (!actionDateRange?.from) return true
        if (!t.action_date) return false
        const tDate = new Date(t.action_date).toISOString().slice(0, 10)
        const fromStr = format(actionDateRange.from, "yyyy-MM-dd")
        if (tDate < fromStr) return false
        if (actionDateRange.to) {
          const toStr = format(actionDateRange.to, "yyyy-MM-dd")
          if (tDate > toStr) return false
        }
        return true
      })
      .sort((a, b) => {
        if (autoFocusTaskId) {
          if (a.id === autoFocusTaskId) return -1
          if (b.id === autoFocusTaskId) return 1
        }
        const { key, direction } = sortConfig
        let valA: any = ""
        let valB: any = ""

        if (key === "order" || key === "manual") {
          const orderA = a.order ?? 0
          const orderB = b.order ?? 0
          if (orderA !== orderB) return direction === "asc" ? (orderA - orderB) : (orderB - orderA)
          const dateA = new Date(a.date_created).getTime()
          const dateB = new Date(b.date_created).getTime()
          return dateB - dateA
        } else if (key === "urgency") {
          valA = urgencies.find((u) => u.id === a.urgency_id)?.order ?? 999
          valB = urgencies.find((u) => u.id === b.urgency_id)?.order ?? 999
          if (valA === valB) {
            const orderA = a.order ?? 0
            const orderB = b.order ?? 0
            if (orderA !== orderB) return direction === "asc" ? (orderA - orderB) : (orderB - orderA)
          }
        } else if (key === "date_created") {
          valA = new Date(a.date_created).getTime()
          valB = new Date(b.date_created).getTime()
          if (valA === valB) {
            const orderA = a.order ?? 0
            const orderB = b.order ?? 0
            if (orderA !== orderB) return direction === "asc" ? (orderA - orderB) : (orderB - orderA)
          }
        } else if (key === "description") {
          valA = a.description.toLowerCase()
          valB = b.description.toLowerCase()
        } else if (key === "status") {
          valA = a.status
          valB = b.status
        } else if (key === "project") {
          valA = projects.find((p) => p.id === a.project_id)?.name.toLowerCase() ?? ""
          valB = projects.find((p) => p.id === b.project_id)?.name.toLowerCase() ?? ""
        } else if (key === "person") {
          valA = persons.find((p) => p.id === a.person_id)?.name.toLowerCase() ?? ""
          valB = persons.find((p) => p.id === b.person_id)?.name.toLowerCase() ?? ""
        } else if (key === "action_date") {
          valA = a.action_date ? new Date(a.action_date).getTime() : 0
          valB = b.action_date ? new Date(b.action_date).getTime() : 0
        } else if (key === "show_on") {
          valA = a.show_on ? new Date(a.show_on).getTime() : 0
          valB = b.show_on ? new Date(b.show_on).getTime() : 0
        } else if (key === "contexts") {
          valA = contexts.filter((c) => (a.context_ids || []).includes(c.id)).map((c) => c.name).sort().join(",").toLowerCase()
          valB = contexts.filter((c) => (b.context_ids || []).includes(c.id)).map((c) => c.name).sort().join(",").toLowerCase()
        }

        if (valA < valB) return direction === "asc" ? -1 : 1
        if (valA > valB) return direction === "asc" ? 1 : -1
        return 0
      })
  }, [
    tasks,
    filterMode,
    contextIds,
    tagIds,
    personId,
    projectIds,
    hideFilters.join(","),
    showStatus,
    inboxMode,
    notesMode,
    sortConfig,
    urgencies,
    projects,
    persons,
    contexts,
    showHiddenByShowOn,
    allowUnprocessed,
    autoFocusTaskId,
    firstOpenTaskIds,
  ])

  const groupedByProject = useMemo(() => {
    if (!isGroupedByProject) return null

    const groups: Record<string, Task[]> = {}
    filtered.forEach((t) => {
      const pid = t.project_id || "none"
      if (!groups[pid]) groups[pid] = []
      groups[pid].push(t)
    })

    // Sort projects by user's custom project order, with "none" at the end
    return Object.entries(groups)
      .map(([pid, tasks]) => ({
        id: pid,
        name: pid === "none" ? "No Project" : projects.find((p) => p.id === pid)?.name || "Unknown Project",
        tasks,
      }))
      .sort((a, b) => {
        if (a.id === "none") return 1
        if (b.id === "none") return -1
        const projA = projects.find((p) => p.id === a.id)
        const projB = projects.find((p) => p.id === b.id)
        const orderA = projA?.order ?? 0
        const orderB = projB?.order ?? 0
        if (orderA !== orderB) return orderA - orderB
        return a.name.localeCompare(b.name)
      })
  }, [filtered, isGroupedByProject, contextIds, projects])

  useEffect(() => {
    setPrevTasksLength(tasks.length)
  }, [tasks])

  const [openTasksAs, setOpenTasksAs] = useState<"popup" | "fullscreen" | "sidebar">(() => {
    if (typeof window === "undefined") return "popup"
    return (localStorage.getItem("open_tasks_as") as "popup" | "fullscreen" | "sidebar") || "popup"
  })

  useEffect(() => {
    if (typeof window === "undefined") return
    const syncOpenTasksAs = () => {
      setOpenTasksAs((localStorage.getItem("open_tasks_as") as "popup" | "fullscreen" | "sidebar") || "popup")
    }
    window.addEventListener("open-tasks-as-changed", syncOpenTasksAs)
    window.addEventListener("storage", syncOpenTasksAs)
    return () => {
      window.removeEventListener("open-tasks-as-changed", syncOpenTasksAs)
      window.removeEventListener("storage", syncOpenTasksAs)
    }
  }, [])

  const [sidebarTaskId, setSidebarTaskId] = useState<string | null>(null)
  const [sidebarTaskFallback, setSidebarTaskFallback] = useState<Task | null>(null)
  const [sidebarIsCreating, setSidebarIsCreating] = useState(false)
  const [sidebarDetailMode, setSidebarDetailMode] = useState<"view" | "edit">(inboxMode ? "edit" : "view")
  const [sidebarSelectDescription, setSidebarSelectDescription] = useState(false)

  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const leftPaneRef = useRef<HTMLDivElement | null>(null)
  const sidebarPanelRef = useRef<HTMLElement | null>(null)
  const [leftPaneMeasuredWidth, setLeftPaneMeasuredWidth] = useState<number>(1200)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const saved = Number(localStorage.getItem("velocity:task-sidebar:width"))
      if (!Number.isNaN(saved) && saved >= 340 && saved <= 1200) return saved
    }
    return 520
  })
  const [isResizingSidebar, setIsResizingSidebar] = useState(false)

  const canUseTaskSidebar = !notesMode && !isMobile && openTasksAs === "sidebar"
  const foundSidebarTask = sidebarTaskId ? tasks.find((t) => t.id === sidebarTaskId) ?? null : null
  const activeSidebarTask = foundSidebarTask ?? sidebarTaskFallback
  const showTaskSidebar = canUseTaskSidebar && activeSidebarTask !== null

  useEffect(() => {
    const el = leftPaneRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    setLeftPaneMeasuredWidth(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setLeftPaneMeasuredWidth(entry.contentRect.width)
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [showTaskSidebar])

  const isLeftPaneNarrow = showTaskSidebar && leftPaneMeasuredWidth < 768
  const isLeftPaneMobile = isMobile || isLeftPaneNarrow

  const startResizeSidebar = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizingSidebar(true)
    const startX = e.clientX
    const startWidth = sidebarPanelRef.current?.getBoundingClientRect().width ?? sidebarWidth

    const onMouseMove = (moveEvt: MouseEvent) => {
      const delta = startX - moveEvt.clientX
      const containerWidth = splitContainerRef.current?.getBoundingClientRect().width ?? window.innerWidth
      const maxWidth = Math.max(360, Math.min(1150, Math.floor(containerWidth - 260)))
      const nextWidth = Math.max(340, Math.min(maxWidth, Math.round(startWidth + delta)))
      setSidebarWidth(nextWidth)
    }

    const onMouseUp = () => {
      setIsResizingSidebar(false)
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    }

    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
  }, [sidebarWidth])

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("velocity:task-sidebar:width", String(sidebarWidth))
    }
  }, [sidebarWidth])

  const handleOpenSidebarTask = useCallback((task: Task, mode: "view" | "edit", creating = false, selectDescription = false) => {
    setSidebarDetailMode(mode)
    setSidebarTaskId(task.id)
    setSidebarTaskFallback(task)
    setSidebarIsCreating(creating)
    setSidebarSelectDescription(selectDescription)
  }, [])

  const handleAddNewTask = async (overriddenProjectId?: string | null) => {
    if (!onCreate) return
    const openNotesAs = typeof window !== "undefined"
      ? (localStorage.getItem("open_notes_as") as "popup" | "fullscreen") || "popup"
      : "popup"
    const openTasksAsNow = typeof window !== "undefined"
      ? (localStorage.getItem("open_tasks_as") as "popup" | "fullscreen" | "sidebar") || "popup"
      : "popup"

    const willOpenFullScreen = notesMode
      ? openNotesAs === "fullscreen"
      : openTasksAsNow === "fullscreen"

    const id = await onCreate({
      description: notesMode ? "New note" : "New task",
      contextIds: contextIds,
      projectId: overriddenProjectId !== undefined ? overriddenProjectId : projectId,
      personId: personId,
      processed: !inboxMode,
      holdBackSync: !willOpenFullScreen,
      bookmarked: defaultBookmarked || undefined,
    })
    if (id) {
      setAutoFocusTaskId(id)
    }
    setIsCreating(true)
  }

  useRegisterTabAdd(
    onCreate ? () => void handleAddNewTask() : null,
    notesMode ? "Add note" : "Add task",
    !!onCreate && hideDesktopAdd,
  )

  const handleToggleSelection = (id: string, shiftKey?: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (shiftKey && lastSelectedId) {
        const order = filtered.map(t => t.id)
        const startIdx = order.indexOf(lastSelectedId)
        const endIdx = order.indexOf(id)
        if (startIdx !== -1 && endIdx !== -1) {
          const start = Math.min(startIdx, endIdx)
          const end = Math.max(startIdx, endIdx)
          for (let i = start; i <= end; i++) {
            next.add(order[i])
          }
        }
      } else {
        if (next.has(id)) next.delete(id)
        else next.add(id)
      }
      return next
    })
    setLastSelectedId(id)
  }

  const handleToggleAllSelection = (ids: string[]) => {
    if (ids.length === 0) {
      setSelectedIds(new Set())
      setLastSelectedId(null)
      return
    }
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const anyIncluded = ids.some(id => next.has(id))
      if (anyIncluded) {
        ids.forEach(id => next.delete(id))
      } else {
        ids.forEach(id => next.add(id))
      }
      return next
    })
  }

  const handleReorderTasks = async (activeId: string, overId: string) => {
    if (!db) return
    let taskList = filtered
    if (groupedByProject) {
      const group = groupedByProject.find((g) => g.tasks.some((t) => t.id === activeId))
      if (group && group.tasks.some((t) => t.id === overId)) {
        taskList = group.tasks
      } else {
        return // dragging across groups not supported here
      }
    }
    
    const oldIndex = taskList.findIndex((t) => t.id === activeId)
    const newIndex = taskList.findIndex((t) => t.id === overId)
    if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return

    const newItems = Array.from(taskList)
    const [moved] = newItems.splice(oldIndex, 1)
    newItems.splice(newIndex, 0, moved)

    setSortConfig({ key: "order", direction: "asc" })

    const hasDuplicateOrders = new Set(newItems.map((i) => i.order)).size !== newItems.length
    try {
      const updates = newItems.map((item, index) => {
        return db.tasks.findOne(item.id).exec().then((doc) => {
          if (doc && (hasDuplicateOrders || doc.get("order") !== index)) {
            return doc.incrementalPatch({ order: index, updated_at: Date.now() })
          }
        })
      })
      await Promise.all(updates)
    } catch (err) {
      console.error("Failed to reorder tasks", err)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return
    const idsToDelete = Array.from(selectedIds)
    setSelectedIds(new Set())

    if (onDeleteTasks) {
      await onDeleteTasks(idsToDelete)
      return
    }

    if (onDeleteTask) {
      if (idsToDelete.length === 1) {
        await onDeleteTask(idsToDelete[0])
      } else {
        for (const id of idsToDelete) {
          await onDeleteTask(id)
        }
      }
    }
  }

  const handleSort = (key: string) => {
    setSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }))
  }

  const handleSaveView = async (data: Partial<SavedView>) => {
    if (!db) return
    const existing = await db.saved_views.find().exec()
    const maxOrder = existing.reduce((max, v) => Math.max(max, v.order || 0), -1)
    
    const id = crypto.randomUUID()
    const newView: SavedView = {
      id,
      name: data.name || "Untitled View",
      icon: data.icon || "Star",
      color: data.color || COLOR_PALETTE[0],
      context_ids: data.context_ids ?? contextIds,
      project_id: data.project_id !== undefined ? data.project_id : projectId,
      person_id: data.person_id !== undefined ? data.person_id : personId,
      show_status: data.show_status ?? showStatus,
      is_grouped_by_project: data.is_grouped_by_project ?? isGroupedByProject,
      show_hidden_by_show_on: data.show_hidden_by_show_on ?? showHiddenByShowOn,
      sort_key: data.sort_key ?? sortConfig.key,
      sort_direction: data.sort_direction ?? sortConfig.direction,
      filter_mode: data.filter_mode ?? filterMode,
      date_created: new Date().toISOString(),
      order: maxOrder + 1,
    }
    await db.saved_views.insert(newView)
  }

  const isViewModified = 
    contextIds.length > 0 || 
    personId || 
    projectIds.length > 0 || 
    showStatus !== "open" || 
    isGroupedByProject || 
    showHiddenByShowOn ||
    filterMode !== (initialFilterMode ?? defaultFilterMode) ||
    sortConfig.key !== (initialSortKey ?? (notesMode ? "order" : "urgency")) ||
    sortConfig.direction !== (initialSortDirection ?? "asc")

  // Keyboard shortcut: Ctrl+N for new task (handled globally, we just intercept it)
  useEffect(() => {
    function handleGlobalCreateTask(e: Event) {
      if (!isTabActive) return
      if (!notesMode) {
        e.preventDefault()
        handleAddNewTask()
      }
    }
    
    function handleGlobalCreateNote(e: Event) {
      if (!isTabActive) return
      if (notesMode) {
        e.preventDefault()
        handleAddNewTask()
      }
    }

    window.addEventListener("global-create-task", handleGlobalCreateTask)
    window.addEventListener("global-create-note", handleGlobalCreateNote)

    return () => {
      window.removeEventListener("global-create-task", handleGlobalCreateTask)
      window.removeEventListener("global-create-note", handleGlobalCreateNote)
    }
  }, [handleAddNewTask, notesMode, isTabActive])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size > 0) {
        // Only trigger if we're not already in an input/textarea/contenteditable
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("[contenteditable]")))
        ) {
          return
        }
        e.preventDefault()
        handleBulkDelete()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [selectedIds, handleBulkDelete])

  const hasFilter = activeFiltersCount > 0

  const tableEmptyTitle = showHiddenByShowOn
    ? "No tasks hidden by Show on"
    : (emptyTitle ?? "No tasks match these filters")
  const tableEmptyHint = showHiddenByShowOn
    ? "Tasks with a Show on date after today appear here so you can change or clear the date."
    : (emptyHint ?? "Try clearing one or capturing a new task.")

  const hiddenCols: TaskColumnKey[] = notesMode
    ? ["status", "urgency", "contexts", "show_on", "action_date"]
    : ["tags"]

  const activeChips = []
  if (!notesMode && showStatus !== "open" && !hideFilters.includes("status")) {
    activeChips.push({ label: `Status: ${showStatus}`, onRemove: () => setShowStatus("open") })
  }
  if (!notesMode && contextIds.length > 0 && !hideFilters.includes("context")) {
    activeChips.push({ 
      label: `Context: ${contextIds.length === 1 ? contexts.find(c => c.id === contextIds[0])?.name : `${contextIds.length} selected (${filterMode.toUpperCase()})`}`, 
      onRemove: () => setContextIds([]) 
    })
  }
  if (notesMode && tagIds.length > 0) {
    activeChips.push({ 
      label: `Tag: ${tagIds.length === 1 ? tags.find(t => t.id === tagIds[0])?.name : `${tagIds.length} selected (${filterMode.toUpperCase()})`}`, 
      onRemove: () => setTagIds([]) 
    })
  }
  if (projectIds.length > 0 && !hideFilters.includes("project")) {
    activeChips.push({ 
      label: `Project: ${projectIds.length === 1 ? projects.find(p => p.id === projectIds[0])?.name : `${projectIds.length} selected`}`, 
      onRemove: () => setProjectIds([]) 
    })
  }
  if (personId && !hideFilters.includes("person")) {
    activeChips.push({ 
      label: `Person: ${persons.find(p => p.id === personId)?.name}`, 
      onRemove: () => setPersonId(null) 
    })
  }
  if (showHiddenByShowOn) {
    activeChips.push({ label: "Hidden by Show on", onRemove: () => setShowHiddenByShowOn(false) })
  }
  if (isGroupedByProject) {
    activeChips.push({ label: "Grouped by Project", onRemove: () => setIsGroupedByProject(false) })
  }
  if (!notesMode && actionDateRange?.from) {
    let label = actionDateRange.from.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    if (actionDateRange.to && actionDateRange.from.getTime() !== actionDateRange.to.getTime()) {
      label += ` - ${actionDateRange.to.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
    }
    activeChips.push({
      label: `Scheduled: ${label}`,
      onRemove: () => setActionDateRange(undefined)
    })
  }

  return (
    <div
      key={`${initialContextId}-${initialContextIds?.join(",")}-${initialTagId}-${initialTagIds?.join(",")}-${initialProjectId}-${initialPersonId}-${initialShowStatus}-${initialIsGroupedByProject}-${initialShowHiddenByShowOn}-${initialFilterMode}-${initialSortKey}-${initialSortDirection}`}
      ref={splitContainerRef}
      className={cn(
        "w-full min-w-0",
        showTaskSidebar && "flex items-start gap-0",
      )}
    >
      <div
        ref={leftPaneRef}
        className={cn(
          "flex flex-col min-w-0 overflow-hidden",
          showTaskSidebar ? "flex-1" : "w-full",
          isLeftPaneMobile ? "bg-transparent" : "bg-transparent md:bg-card",
          fullWidthOnMobile 
            ? (isLeftPaneMobile ? "border-0 rounded-none" : "border-0 rounded-none md:rounded-lg md:border md:border-border")
            : "rounded-lg border border-border"
        )}
      >
      {/* Filter bar */}
      {!hideFilterBar && (
        <div className={cn(
          "flex items-center border-b border-border bg-muted/20 p-2 gap-2",
          !isLeftPaneMobile && "md:flex-wrap",
          fullWidthOnMobile && (isLeftPaneMobile ? "border-0 bg-transparent px-0 pt-1 pb-2" : "border-0 bg-transparent px-0 pt-1 pb-2 md:border-b md:bg-muted/20 md:p-2")
        )}>
          
          {/* Scrollable left side: Mobile filter icon and active chips */}
          <div className={cn(isLeftPaneMobile ? "flex" : "flex md:hidden", "flex-1 min-w-0 items-center gap-2 overflow-x-auto no-scrollbar")}>
            <button
              onClick={() => setMobileFiltersOpen(true)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                activeFiltersCount > 0
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground"
              )}
            >
              <Filter className="h-3.5 w-3.5" />
              {activeFiltersCount > 0 && <span>{activeFiltersCount}</span>}
            </button>
            {activeChips.map((chip, i) => (
              <div key={i} className="flex shrink-0 items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs text-primary">
                <span>{chip.label}</span>
                <X className="h-3 w-3 cursor-pointer opacity-70 hover:opacity-100" onClick={chip.onRemove} />
              </div>
            ))}
          </div>

          {/* Desktop Filter Bar (hidden on mobile, flex on desktop) */}
          <div className={cn(isLeftPaneMobile ? "hidden" : "hidden md:flex", "flex-wrap items-center gap-2")}>
            <div
              className={cn(
                "flex items-center gap-1.5 px-1 font-mono text-xs uppercase tracking-wider",
                activeFiltersCount > 0 ? "text-primary" : "text-muted-foreground",
              )}
            >
              <Filter className="h-3.5 w-3.5" />
              {activeFiltersCount > 0 && (
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 font-mono text-xs tabular-nums text-primary font-medium">
                  {activeFiltersCount}
                </span>
              )}
            </div>

            {!notesMode && !hideFilters.includes("status") && (
              <Segmented
                value={showStatus}
                onChange={setShowStatus}
                defaultValue="open"
                options={[
                  { value: "all", label: "All" },
                  { value: "open", label: "Open" },
                  { value: "done", label: "Done" },
                ]}
              />
            )}

            {!notesMode && !hideFilters.includes("context") && (
              <FilterPill
                label="Context"
                value={
                  contextIds.length > 1 
                    ? `${contextIds.length} selected` 
                    : (contextIds.length === 1 ? contexts.find((c) => c.id === contextIds[0])?.name : undefined)
                }
                options={contexts.map((c) => ({ id: c.id, label: c.name, color: c.color }))}
                selectedIds={contextIds}
                onSelect={(id) => setContextIds((prev) => 
                  prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                )}
                onClear={() => setContextIds([])}
                multiSelect={true}
              />
            )}

            {notesMode && (
              <FilterPill
                label="Tag"
                value={
                  tagIds.length > 1 
                    ? `${tagIds.length} selected` 
                    : (tagIds.length === 1 ? tags.find((t) => t.id === tagIds[0])?.name : undefined)
                }
                options={tags.map((t) => ({ id: t.id, label: t.name, color: t.color }))}
                selectedIds={tagIds}
                onSelect={(id) => setTagIds((prev) => 
                  prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                )}
                onClear={() => setTagIds([])}
                multiSelect={true}
              />
            )}

            {((!notesMode && !hideFilters.includes("context")) || notesMode) && (
              <Segmented
                value={filterMode}
                onChange={setFilterMode}
                defaultValue={defaultFilterMode}
                options={[
                  { value: "and", label: "AND" },
                  { value: "or", label: "OR" },
                ]}
              />
            )}

            {!hideFilters.includes("project") && (
              <FilterPill
                label="Project"
                value={
                  projectIds.length > 1
                    ? `${projectIds.length} selected`
                    : (projectIds.length === 1 ? projects.find((p) => p.id === projectIds[0])?.name : undefined)
                }
                options={[...projects]
                  .filter((p) => p.status !== "Closed" || projectIds.includes(p.id))
                  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                  .map((p) => ({ id: p.id, label: p.name, color: p.color ?? undefined, icon: p.icon ?? "Layers" }))}
                selectedIds={projectIds}
                onSelect={(id) => setProjectIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                )}
                onClear={() => setProjectIds([])}
                multiSelect={true}
              />
            )}

            {!hideFilters.includes("person") && (
              <FilterPill
                label="Person"
                value={personId ? persons.find((p) => p.id === personId)?.name : undefined}
                options={persons.map((p) => ({ id: p.id, label: p.name, color: p.color ?? undefined }))}
                onSelect={(id) => setPersonId((p) => (p === id ? null : id))}
                onClear={() => setPersonId(null)}
              />
            )}

            {!notesMode && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      actionDateRange
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-muted"
                    )}
                  >
                    <CalendarIcon className="h-3.5 w-3.5" />
                    <span>Scheduled</span>
                    <ChevronDown className="h-3 w-3 opacity-50" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    initialFocus
                    mode="range"
                    defaultMonth={actionDateRange?.from}
                    selected={actionDateRange}
                    onSelect={setActionDateRange}
                    numberOfMonths={2}
                  />
                </PopoverContent>
              </Popover>
            )}
          </div>

          <div className="ml-auto flex shrink-0 items-center justify-end gap-1 md:gap-2">
            <span className="hidden lg:inline font-mono text-xs uppercase tracking-wider text-muted-foreground mr-2">
              {filtered.length} {filtered.length === 1 ? itemNoun : `${itemNoun}s`}
            </span>

            {/* Desktop-only individual toggle buttons */}
            <div className={cn(isLeftPaneMobile ? "hidden" : "hidden md:flex", "items-center gap-2")}>
              {!projectId && !hideFilters.includes("project") && (
                <button
                  type="button"
                  onClick={() => setIsGroupedByProject(!isGroupedByProject)}
                  className={cn(
                    toolbarBtnBase,
                    "px-2.5 py-1 text-xs font-medium",
                    isGroupedByProject ? toolbarBtnActive : toolbarBtnRest,
                  )}
                  title="Group tasks by project"
                >
                  <LayoutList className="h-3.5 w-3.5 shrink-0" />
                  <span>Group by project</span>
                </button>
              )}
              {!notesMode && (
                <ShowOnVisibilityToggle
                  active={showHiddenByShowOn}
                  onToggle={() => setShowHiddenByShowOn((v) => !v)}
                />
              )}
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(toolbarBtnBase, toolbarBtnRest, isLeftPaneMobile ? "hidden" : "hidden md:inline-flex", "px-2.5 py-1 text-xs font-medium")}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Columns</span>
                  <span className="ml-1 rounded bg-muted px-1.5 font-mono text-xs text-muted-foreground">
                    {columnState.order.filter(k => !hiddenCols.includes(k) && columnState.visibility[k]).length}/{columnState.order.filter(k => !hiddenCols.includes(k)).length}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                  Toggle columns
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {columnState.order.filter(k => !hiddenCols.includes(k)).map((key) => {
                  const label = inboxMode && key === "status" ? "Processed" : COLUMN_MAP[key].label
                  return (
                    <DropdownMenuCheckboxItem
                      key={key}
                      checked={columnState.visibility[key]}
                      onCheckedChange={() => columnState.toggle(key)}
                      onSelect={(e) => e.preventDefault()}
                    >
                      {label}
                    </DropdownMenuCheckboxItem>
                  )
                })}
                <DropdownMenuSeparator />
                <div className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                  Drag column headers in the table to reorder.
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => columnState.reset()} className="text-xs">
                  <RotateCcw className="mr-2 h-3 w-3" />
                  Reset to defaults
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {isViewModified && (
              <button
                type="button"
                onClick={() => setIsSaveDialogOpen(true)}
                className={cn(
                  toolbarBtnBase,
                  toolbarBtnRest,
                  "h-8 w-8 justify-center md:h-7 md:w-7 hover:text-primary",
                )}
                title="Save current view"
              >
                <Star className="h-3.5 w-3.5" />
              </button>
            )}

            {onCreate && (
              <button
                type="button"
                onClick={() => handleAddNewTask()}
                className={cn(
                  "items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90",
                  isMobile ? "hidden md:inline-flex" : "hidden md:inline-flex",
                  !isMobile && hideDesktopAdd && "md:hidden",
                )}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{notesMode ? "Add note" : "Add task"}</span>
              </button>
            )}

            {/* Mobile Three-dots Menu */}
            <div className={cn(isLeftPaneMobile ? "block" : "md:hidden")}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className={cn(toolbarBtnBase, toolbarBtnRest, "h-8 w-8 justify-center")}>
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {!projectId && !hideFilters.includes("project") && (
                    <DropdownMenuCheckboxItem
                      checked={isGroupedByProject}
                      onCheckedChange={() => setIsGroupedByProject(!isGroupedByProject)}
                      onSelect={(e) => e.preventDefault()}
                    >
                      Group by project
                    </DropdownMenuCheckboxItem>
                  )}
                  {!notesMode && (
                    <DropdownMenuCheckboxItem
                      checked={showHiddenByShowOn}
                      onCheckedChange={() => setShowHiddenByShowOn((v) => !v)}
                      onSelect={(e) => e.preventDefault()}
                    >
                      Show hidden by Show on
                    </DropdownMenuCheckboxItem>
                  )}
                  {((!notesMode && !hideFilters.includes("context")) || notesMode) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                        Multiple filters match
                      </DropdownMenuLabel>
                      <DropdownMenuCheckboxItem
                        checked={filterMode === "and"}
                        onCheckedChange={() => setFilterMode("and")}
                        onSelect={(e) => e.preventDefault()}
                      >
                        Match all (AND)
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuCheckboxItem
                        checked={filterMode === "or"}
                        onCheckedChange={() => setFilterMode("or")}
                        onSelect={(e) => e.preventDefault()}
                      >
                        Match any (OR)
                      </DropdownMenuCheckboxItem>
                    </>
                  )}
                  {hasFilter && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => {
                          setContextIds([])
                          setTagIds([])
                          setPersonId(null)
                          setProjectIds([])
                          setShowStatus("open")
                          setShowHiddenByShowOn(false)
                          setIsGroupedByProject(false)
                        }}
                        className="text-primary"
                      >
                        <X className="mr-2 h-4 w-4" />
                        Clear all filters
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {hasFilter && !isLeftPaneMobile && (
              <button
                type="button"
                onClick={() => {
                  setContextIds([])
                  setTagIds([])
                  setPersonId(null)
                  setProjectIds([])
                  setShowStatus("open")
                  setShowHiddenByShowOn(false)
                  setIsGroupedByProject(false)
                }}
                className="hidden md:inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
              >
                <X className="h-3.5 w-3.5" />
                <span>Clear all</span>
              </button>
            )}
          </div>
        </div>
      )}


      {hideFilterBar && (
        <div className="flex items-center justify-end p-2 border-b border-border bg-muted/20">
          <ShowOnVisibilityToggle
            active={showHiddenByShowOn}
            onToggle={() => setShowHiddenByShowOn((v) => !v)}
          />
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="mb-2 flex items-center justify-between px-4 py-2 bg-primary/10 border border-primary/20 rounded-xl animate-in slide-in-from-top duration-200">
          <span className="text-sm font-semibold text-primary">
            {selectedIds.size} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBulkDelete}
              className="rounded-lg bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive active:bg-destructive/20 hover:bg-destructive/15 transition-colors cursor-pointer"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => handleToggleAllSelection([])}
              className="rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary active:bg-primary/20 hover:bg-primary/15 transition-colors cursor-pointer"
            >
              Deselect
            </button>
          </div>
        </div>
      )}

      <MobileOverrideProvider value={isLeftPaneMobile}>
        <div className="min-h-0 min-w-0 w-full overflow-y-visible md:overflow-y-auto max-h-none md:max-h-[calc(100vh-180px)]">
          {groupedByProject ? (
            <div className="flex flex-col gap-8 p-0">
              {groupedByProject.map((group) => (
                <div key={group.id} className="flex flex-col gap-2">
                  <div className="sticky top-0 z-20 flex items-center justify-between bg-background/95 md:bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-background/75 md:supports-[backdrop-filter]:bg-card/75 py-2.5 px-4">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                      {group.name}
                      <span className="ml-2 font-mono text-xs uppercase tracking-wider text-muted-foreground font-normal">
                        {group.tasks.length} {group.tasks.length === 1 ? itemNoun : `${itemNoun}s`}
                      </span>
                    </h3>
                    {onCreate && (
                      <button
                        type="button"
                        onClick={() => handleAddNewTask(group.id === "none" ? null : group.id)}
                        className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" />
                        Add to project
                      </button>
                    )}
                  </div>
                  <TasksTable
                    tasks={group.tasks}
                    projects={projects}
                    persons={persons}
                    contexts={contexts}
                    tags={tags}
                    urgencies={urgencies}
                    notesMode={notesMode}
                    onToggleProcessed={onToggleProcessed}
                    onUpdate={onUpdate}
                    onArchiveTask={onArchiveTask}
                    onDeleteTask={onDeleteTask}
                    onDuplicateTask={onDuplicateTask}
                    hideColumns={hiddenCols}
                    columnState={columnState}
                    emptyTitle={tableEmptyTitle}
                    emptyHint={tableEmptyHint}
                    itemNoun={itemNoun}
                    inboxMode={inboxMode}
                    onCreate={onCreate ? () => handleAddNewTask(group.id === "none" ? null : group.id) : undefined}
                    onToggleStatus={onToggleStatus}
                    autoFocusTaskId={autoFocusTaskId}
                    onAutoFocusComplete={() => setAutoFocusTaskId(null)}
                    sortConfig={sortConfig}
                    onSort={handleSort}
                    selectedIds={selectedIds}
                    onToggleSelection={handleToggleSelection}
                    onToggleAll={handleToggleAllSelection}
                    onBulkDelete={handleBulkDelete}
                    onReorderTasks={handleReorderTasks}
                    hideToolbar
                    isNested={true}
                    activeSidebarTaskId={canUseTaskSidebar ? sidebarTaskId : null}
                    onOpenSidebarTask={canUseTaskSidebar ? handleOpenSidebarTask : undefined}
                  />
                </div>
              ))}
            </div>
          ) : (
            <TasksTable
              tasks={filtered}
              projects={projects}
              persons={persons}
              contexts={contexts}
              tags={tags}
              urgencies={urgencies}
              notesMode={notesMode}
              onToggleProcessed={onToggleProcessed}
              onUpdate={onUpdate}
              onArchiveTask={onArchiveTask}
              onDeleteTask={onDeleteTask}
              onDuplicateTask={onDuplicateTask}
              hideColumns={hiddenCols}
              columnState={columnState}
              emptyTitle={tableEmptyTitle}
              emptyHint={tableEmptyHint}
              itemNoun={itemNoun}
              inboxMode={inboxMode}
              onCreate={onCreate ? () => handleAddNewTask() : undefined}
              onToggleStatus={onToggleStatus}
              autoFocusTaskId={autoFocusTaskId}
              onAutoFocusComplete={() => setAutoFocusTaskId(null)}
              sortConfig={sortConfig}
              onSort={handleSort}
              selectedIds={selectedIds}
              onToggleSelection={handleToggleSelection}
              onToggleAll={handleToggleAllSelection}
              onBulkDelete={handleBulkDelete}
              onReorderTasks={handleReorderTasks}
              hideToolbar
              isNested={nestedOnMobile || isLeftPaneNarrow}
              activeSidebarTaskId={canUseTaskSidebar ? sidebarTaskId : null}
              onOpenSidebarTask={canUseTaskSidebar ? handleOpenSidebarTask : undefined}
            />
          )}
        </div>
      </MobileOverrideProvider>
      </div>

      {/* Resizable Desktop Task Sidebar */}
      {showTaskSidebar && activeSidebarTask && (
        <div className="hidden md:flex items-stretch shrink-0 sticky top-4">
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize task sidebar"
            onMouseDown={startResizeSidebar}
            className="group/handle relative flex w-3 -mx-0.5 z-20 cursor-col-resize items-center justify-center select-none"
          >
            <div
              className={cn(
                "h-full w-0.5 rounded-full transition-colors",
                isResizingSidebar
                  ? "bg-primary"
                  : "bg-transparent group-hover/handle:bg-primary/50",
              )}
            />
            <div
              className={cn(
                "absolute flex h-7 w-3.5 items-center justify-center rounded border border-border bg-card text-muted-foreground shadow-sm opacity-0 transition-opacity group-hover/handle:opacity-100",
                isResizingSidebar && "opacity-100 border-primary text-primary",
              )}
            >
              <GripVertical className="h-3 w-3" />
            </div>
          </div>

          <aside
            ref={sidebarPanelRef}
            style={{ width: `${sidebarWidth}px` }}
            className="flex flex-col rounded-xl border border-border bg-card shadow-xl overflow-hidden max-h-[calc(100dvh-5rem)] animate-in slide-in-from-right-4 duration-200"
          >
            <TaskDetailDialog
              key={activeSidebarTask.id}
              variant="sidebar"
              task={activeSidebarTask}
              open={true}
              onOpenChange={(o) => {
                if (!o) {
                  setSidebarTaskId(null)
                  setSidebarTaskFallback(null)
                  setSidebarIsCreating(false)
                  setSidebarSelectDescription(false)
                }
              }}
              onNavigateProject={(projId) => {
                setSidebarTaskId(null)
                setSidebarTaskFallback(null)
                setSidebarIsCreating(false)
                setSidebarSelectDescription(false)
                window.dispatchEvent(
                  new CustomEvent("navigate-to-project", {
                    detail: { projectId: projId },
                  })
                )
              }}
              isCreating={sidebarIsCreating}
              selectDescriptionOnOpen={sidebarSelectDescription}
              onDescriptionSelected={() => setSidebarSelectDescription(false)}
              projects={projects}
              persons={persons}
              contexts={contexts}
              tags={tags}
              urgencies={urgencies}
              onUpdate={(t) => {
                setSidebarTaskFallback(t)
                onUpdate(t)
              }}
              onDelete={(id) => {
                setSidebarTaskId(null)
                setSidebarTaskFallback(null)
                setSidebarIsCreating(false)
                setSidebarSelectDescription(false)
                onDeleteTask?.(id)
              }}
              onDuplicate={
                onDuplicateTask
                  ? async (t) => {
                      const dup = await onDuplicateTask(t)
                      if (dup) {
                        handleOpenSidebarTask(dup, "edit", false, true)
                      }
                    }
                  : undefined
              }
              inboxMode={inboxMode}
              mode={sidebarDetailMode}
              onModeChange={setSidebarDetailMode}
            />
          </aside>
        </div>
      )}

      {/* Mobile Actions Overlay */}
      <div 
        style={{ bottom: "calc(var(--bottom-nav-height, 72px) + 16px)" }}
        className="fixed right-4 z-40 flex flex-col items-end gap-3 md:hidden"
      >
        {onCreate && (
          <button
            type="button"
            onClick={() => handleAddNewTask()}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg active:scale-95 transition-transform"
            aria-label={notesMode ? "Add note" : "Add task"}
          >
            <Plus className="h-5 w-5" />
          </button>
        )}
      </div>

      <SaveViewDialog
        open={isSaveDialogOpen}
        onOpenChange={setIsSaveDialogOpen}
        onSave={handleSaveView}
        initialFilters={{
          context_ids: contextIds,
          project_id: projectId,
          person_id: personId,
          show_status: showStatus,
          is_grouped_by_project: isGroupedByProject,
          show_hidden_by_show_on: showHiddenByShowOn,
          sort_key: sortConfig.key,
          sort_direction: sortConfig.direction,
          filter_mode: filterMode,
        }}
        contexts={contexts}
        projects={projects}
        persons={persons}
      />

      {/* Mobile Filters Dialog */}
      <Dialog open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
        <DialogContent className="max-w-md flex flex-col gap-0 overflow-hidden p-0 bg-card sm:rounded-xl border border-border shadow-2xl max-h-[90vh]">
          <DialogTitle className="sr-only">{notesMode ? "Filter Notes" : "Filter Tasks"}</DialogTitle>
          
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-border bg-card px-5 py-4">
            <div className="flex items-center gap-2 text-primary">
              <Filter className="h-4.5 w-4.5" />
              <span className="text-sm font-semibold">{notesMode ? "Filter Notes" : "Filter Tasks"}</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body — dropdowns styled to match the task edit view */}
          <div className="flex-1 space-y-5 px-5 py-5 bg-card overflow-y-auto no-scrollbar">
            {/* Status Segmented Control (tasks only) */}
            {!notesMode && !hideFilters.includes("status") && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Status
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["all", "open", "done"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setShowStatus(s)}
                      className={cn(
                        "h-10 rounded-md border text-sm font-medium transition-all cursor-pointer",
                        showStatus === s
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:bg-muted"
                      )}
                    >
                      {s === "all" ? "All" : s === "open" ? "Open" : "Done"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Contexts (tasks only) */}
            {!notesMode && !hideFilters.includes("context") && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Contexts
                </label>
                <FormMultiSelect
                  options={contexts.map((c) => ({ id: c.id, label: c.name, color: c.color, icon: c.icon }))}
                  selectedIds={contextIds}
                  onChange={setContextIds}
                  placeholder="All contexts"
                />
              </div>
            )}

            {/* Tags (notes only) */}
            {notesMode && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Tags
                </label>
                <FormMultiSelect
                  options={tags.map((t) => ({ id: t.id, label: t.name, color: t.color }))}
                  selectedIds={tagIds}
                  onChange={setTagIds}
                  placeholder="All tags"
                />
              </div>
            )}

            {/* Multiple Filters Match (AND / OR) */}
            {((!notesMode && !hideFilters.includes("context")) || notesMode) && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Multiple filters match
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterMode("and")}
                    className={cn(
                      "h-10 rounded-md border text-sm font-medium transition-all cursor-pointer",
                      filterMode === "and"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                  >
                    Match all (AND)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode("or")}
                    className={cn(
                      "h-10 rounded-md border text-sm font-medium transition-all cursor-pointer",
                      filterMode === "or"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                  >
                    Match any (OR)
                  </button>
                </div>
              </div>
            )}

            {/* Project Select */}
            {!hideFilters.includes("project") && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Project
                </label>
                <FormMultiSelect
                  options={[...projects]
                    .filter((p) => p.status !== "Closed" || projectIds.includes(p.id))
                    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    .map((p) => ({ id: p.id, label: p.name, color: p.color ?? undefined, icon: p.icon ?? "Layers" }))}
                  selectedIds={projectIds}
                  onChange={setProjectIds}
                  placeholder="All projects"
                />
              </div>
            )}

            {/* Person Select */}
            {!hideFilters.includes("person") && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  Person
                </label>
                <Select
                  value={personId ?? "__none__"}
                  onValueChange={(v) => setPersonId(v === "__none__" ? null : v)}
                >
                  <SelectTrigger className="w-full border-border bg-background h-11 md:h-9">
                    <SelectValue placeholder="All people" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__" className="py-3 md:py-1.5">
                      <span className="text-muted-foreground">All people</span>
                    </SelectItem>
                    {persons.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="py-3 md:py-1.5">
                        <span className="flex items-center gap-2">
                          <span
                            className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold shrink-0"
                            style={{ backgroundColor: `color-mix(in oklch, ${p.color} 30%, transparent)` }}
                          >
                            {p.initials}
                          </span>
                          {p.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Date Range Select */}
            {!notesMode && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    Scheduled Date Range
                  </label>
                  {(showMobileCalendar || actionDateRange) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileCalendar(false)
                        setActionDateRange(undefined)
                      }}
                      className="text-xs text-destructive hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {showMobileCalendar || actionDateRange ? (
                  <div className="rounded-md border border-border bg-background p-3 flex justify-center">
                    <Calendar
                      initialFocus
                      mode="range"
                      defaultMonth={actionDateRange?.from}
                      selected={actionDateRange}
                      onSelect={setActionDateRange}
                      className="w-full"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowMobileCalendar(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border py-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <CalendarIcon className="h-4 w-4" />
                    Add Date Range Filter
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Footer with Clear All / Apply Buttons */}
          <div className="flex shrink-0 items-center gap-3 border-t border-border bg-background/40 px-5 py-4">
            {activeFiltersCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setShowStatus("all");
                  setContextIds([]);
                  setTagIds([]);
                  setProjectIds([]);
                  setPersonId(null);
                }}
                className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-md border border-destructive/20 bg-destructive/10 text-destructive text-sm font-semibold hover:bg-destructive/15 transition-colors cursor-pointer"
              >
                Clear All
              </button>
            ) : (
              <div className="flex-1 text-xs text-muted-foreground font-mono">No active filters</div>
            )}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="flex-1 h-10 inline-flex items-center justify-center rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors cursor-pointer"
            >
              Apply Filters
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const toolbarBtnBase =
  "inline-flex items-center gap-1.5 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

const toolbarBtnRest =
  "border-border bg-background text-foreground/80 shadow-sm hover:bg-muted hover:text-foreground hover:border-foreground/20"

const toolbarBtnActive = "border-primary bg-primary/10 text-primary shadow-sm"

function ShowOnVisibilityToggle({
  active,
  onToggle,
}: {
  active: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        toolbarBtnBase,
        "px-2.5 py-1 text-xs font-medium",
        active ? toolbarBtnActive : toolbarBtnRest,
      )}
      aria-pressed={active}
      title={
        active
          ? "Return to the normal list (Show on today or earlier, or unset)"
          : "List only tasks hidden because Show on is after today"
      }
    >
      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
      <span>{active ? "Due tasks" : "Hidden by date"}</span>
    </button>
  )
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  defaultValue,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  defaultValue?: T
}) {
  const isFiltering = defaultValue !== undefined && value !== defaultValue
  return (
    <div
      className={cn(
        "flex items-center gap-0.5 rounded-md border p-0.5 shadow-sm",
        isFiltering ? "border-primary bg-primary/5" : "border-border bg-background",
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:px-2.5 md:py-1 md:text-xs",
            value === o.value
              ? "bg-primary/10 text-primary"
              : "text-foreground/80 hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}


function FilterPill({
  label,
  value,
  options,
  selectedIds = [],
  onSelect,
  onClear,
  multiSelect = false,
}: {
  label: string
  value?: string
  options: { id: string; label: string; color?: string; icon?: string | null }[]
  selectedIds?: string[]
  onSelect: (id: string) => void
  onClear: () => void
  multiSelect?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <div
          role="button"
          tabIndex={0}
          className={cn(
            toolbarBtnBase,
            "px-3 py-2 text-sm md:px-2.5 md:py-1 md:text-xs cursor-pointer select-none",
            value ? toolbarBtnActive : toolbarBtnRest,
          )}
        >
          <span className="font-mono text-xs uppercase tracking-wider">{label}</span>
          {value ? (
            <>
              <span className="h-3 w-px bg-primary/30" />
              <span className="text-foreground">{value}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onClear()
                }}
                className="ml-0.5 rounded p-0.5 hover:bg-primary/20 transition-colors"
                aria-label="Clear"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </>
          ) : null}
        </div>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <div className="max-h-80 overflow-auto">
          {options.map((opt) => {
            const isSelected = selectedIds.includes(opt.id) || value === opt.label
            return (
              <DropdownListItem
                key={opt.id}
                id={opt.id}
                label={opt.label}
                color={opt.color}
                icon={opt.icon}
                isSelected={isSelected}
                onClick={() => {
                  onSelect(opt.id)
                  if (!multiSelect) setOpen(false)
                }}
                className="gap-3 px-4 py-3.5 md:px-2 md:py-1.5"
              />
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
