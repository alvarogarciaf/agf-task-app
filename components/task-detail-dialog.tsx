"use client"

import React, { useEffect, useRef, useState } from "react"
import {
  ArrowLeftRight,
  Calendar,
  Check,
  CircleCheck,
  Circle,
  FileText,
  FolderKanban,
  Maximize2,
  Tag,
  User,
  X,
  Pencil,
  Trash2,
  Undo2,
  Redo2,
  Share2,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { shareTaskLink } from "@/lib/public-pages-client"
import {
  PageSettingsMenu,
  PublicPageBadge,
  useToggleTaskPublic,
} from "@/components/page-settings-menu"
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog"
import { renderMarkdown } from "@/lib/markdown"
import {
  Label,
  ObjectEditFields,
  ObjectDetailsEditor,
  useObjectDraft,
} from "@/components/object-editor-shared"
import type { ListViewMode } from "@/components/list-editor"
import { useOpenObjectFullScreen } from "@/components/tab-object-context"
import {
  discardHeldBackTask,
  commitHeldBackTask,
  isHeldBack,
} from "@/lib/sync-coordinator"
import type { Context, Person, Project, Tag as TagType, Task, UrgencyLevel } from "@/lib/types"

interface TaskDetailDialogProps {
  task: Task | null
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: Project[]
  persons: Person[]
  contexts: Context[]
  tags?: TagType[]
  urgencies: UrgencyLevel[]
  onUpdate: (task: Task) => void
  onDelete?: (id: string) => void
  onDuplicate?: (task: Task) => Promise<void> | void
  inboxMode?: boolean
  mode?: "view" | "edit"
  onModeChange?: (mode: "view" | "edit") => void
  portalContainer?: HTMLElement | null
  /** Desktop: expand into the active tab's full-screen editor (e.g. from search modal). */
  onExpandFullScreen?: (taskId: string, mode: "view" | "edit") => void
  isCreating?: boolean
  selectDescriptionOnOpen?: boolean
  onDescriptionSelected?: () => void
  onNavigateProject?: (projectId: string) => void
  variant?: "dialog" | "sidebar"
}

export function TaskDetailDialog({
  task,
  open,
  onOpenChange,
  projects,
  persons,
  contexts,
  tags = [],
  urgencies,
  onUpdate,
  onDelete,
  onDuplicate,
  inboxMode,
  mode = "view",
  onModeChange,
  portalContainer,
  onExpandFullScreen,
  isCreating = false,
  selectDescriptionOnOpen = false,
  onDescriptionSelected,
  onNavigateProject: onNavigateProjectProp,
  variant = "dialog",
}: TaskDetailDialogProps) {
  const isMobileViewport = useIsMobile()
  const isSidebar = variant === "sidebar"
  const isMobile = isSidebar ? false : isMobileViewport
  const tabObject = useOpenObjectFullScreen()
  const expandFullScreen =
    onExpandFullScreen ?? tabObject?.openObjectFullScreen

  const isActuallyCreating = isCreating || (!!task && isHeldBack(task.id))

  const isSavedRef = useRef(false)
  const isDiscardingRef = useRef(false)

  // Track the active task key to reset discard and save flags synchronously when switching or opening tasks
  const lastActiveTaskKeyRef = useRef<string | null>(null)
  const currentTaskKey = open && task ? `${task.id}:${isActuallyCreating}` : null
  if (currentTaskKey !== lastActiveTaskKeyRef.current) {
    lastActiveTaskKeyRef.current = currentTaskKey
    isSavedRef.current = false
    isDiscardingRef.current = false
  }

  useEffect(() => {
    if (open) {
      isSavedRef.current = false
      isDiscardingRef.current = false
    }
  }, [open, task?.id])


  const {
    draft,
    setDraft,
    update,
    updatePublicState,
    dirty,
    autoProcess,
    setAutoProcess,
    sortedUrgencies,
    save,
    saveWithoutClose,
    cancel,
    convertType,
    handleToggleTask,
    undo,
    redo,
    canUndo,
    canRedo,
    updateListItems,
    updateListCategories,
    updateListFields,
    updateListSort,
    updateListBatch,
    updateListItemsBackground,
  } = useObjectDraft({
    task,
    projects,
    urgencies,
    onUpdate,
    onClose: () => onOpenChange(false),
    autosave: true,
  })

  const { togglingPublic, togglePublic } = useToggleTaskPublic({
    task: draft,
    onApply: updatePublicState,
  })

  const [listViewMode, setListViewMode] = useState<ListViewMode>("list")
  useEffect(() => {
    setListViewMode("list")
  }, [task?.id])

  const handleDiscard = async () => {
    if (isDiscardingRef.current || isSavedRef.current) return
    isDiscardingRef.current = true
    cancel()
    const idToDiscard = task?.id
    if (idToDiscard) {
      discardHeldBackTask(idToDiscard)
      if (onDelete) {
        onDelete(idToDiscard)
      }
    }
    onOpenChange(false)
  }

  const handleSaveAndClose = async () => {
    if (!draft || !(draft.description || "").trim()) return
    isSavedRef.current = true
    const finalDraft = { ...draft }
    if (autoProcess) finalDraft.processed = true
    save()
    await commitHeldBackTask(finalDraft.id, finalDraft)
  }

  const handleClose = () => {
    save()
  }

  const handleShare = async () => {
    if (!draft?.id) return
    await shareTaskLink(draft, { isMobile })
  }

  // Keyboard shortcut listener for Undo (Ctrl+Z / Cmd+Z) and Redo (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y)
  useEffect(() => {
    if (!open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      if (target?.closest?.(".rich-editor")) return
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key.toLowerCase() === "z") {
        if (e.shiftKey) {
          if (canRedo) {
            e.preventDefault()
            redo()
          }
        } else {
          if (canUndo) {
            e.preventDefault()
            undo()
          }
        }
      } else if (e.key.toLowerCase() === "y") {
        if (canRedo) {
          e.preventDefault()
          redo()
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open, undo, redo, canUndo, canRedo])

  const handleDelete = () => {
    if (!draft || !onDelete) return
    if (isActuallyCreating) {
      handleDiscard()
      return
    }
    if (window.confirm(draft.type === "note" ? "Are you sure you want to delete this note?" : "Are you sure you want to delete this task?")) {
      onDelete(draft.id)
      onOpenChange(false)
    }
  }

  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  const detailsRef = useRef<HTMLDivElement>(null)
  const onDescriptionSelectedRef = useRef(onDescriptionSelected)
  onDescriptionSelectedRef.current = onDescriptionSelected

  const focusAndSelectDescription = () => {
    const el = descriptionRef.current
    if (!el) return
    el.focus()
    el.select()
    el.setSelectionRange(0, el.value.length)
  }

  useEffect(() => {
    if (open && selectDescriptionOnOpen && draft && (!task || draft.id === task.id)) {
      const timer = setTimeout(() => {
        focusAndSelectDescription()
        onDescriptionSelectedRef.current?.()
      }, 80)
      return () => clearTimeout(timer)
    }

    if (open && (isActuallyCreating || draft?.description === "New task" || draft?.description === "New note")) {
      if (draft?.description === "New task" || draft?.description === "New note") {
        setDraft((prev) => (prev ? { ...prev, description: "" } : prev))
      }
      const timer = setTimeout(() => {
        if (descriptionRef.current) {
          descriptionRef.current.focus()
          const len = descriptionRef.current.value.length
          descriptionRef.current.setSelectionRange(len, len)
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open, selectDescriptionOnOpen, isActuallyCreating, task?.id, draft?.id])

  // Press E in view mode to jump into edit (e.g. after opening from search).
  useEffect(() => {
    const switchToEdit = onModeChange
    if (!open || mode !== "view" || !switchToEdit) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== "e") return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable ||
        target.closest("[contenteditable]")
      ) {
        return
      }
      e.preventDefault()
      if (switchToEdit) switchToEdit("edit")
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open, mode, onModeChange])

  // Track latest state in refs so sidebar unmount/task-switch flushes pending edits or discards empty drafts
  const draftRef = useRef(draft)
  const dirtyRef = useRef(dirty)
  const isActuallyCreatingRef = useRef(isActuallyCreating)
  const autoProcessRef = useRef(autoProcess)
  const onUpdateRef = useRef(onUpdate)
  const onDeleteRef = useRef(onDelete)
  const taskIdRef = useRef(task?.id)
  draftRef.current = draft
  dirtyRef.current = dirty
  isActuallyCreatingRef.current = isActuallyCreating
  autoProcessRef.current = autoProcess
  onUpdateRef.current = onUpdate
  onDeleteRef.current = onDelete
  taskIdRef.current = task?.id

  useEffect(() => {
    if (!isSidebar) return
    return () => {
      if (isSavedRef.current || isDiscardingRef.current) return
      const currentDraft = draftRef.current
      if (isActuallyCreatingRef.current) {
        if (currentDraft && (currentDraft.description || "").trim()) {
          isSavedRef.current = true
          const finalDraft = { ...currentDraft, updated_at: Date.now() }
          if (autoProcessRef.current) finalDraft.processed = true
          onUpdateRef.current(finalDraft)
          void commitHeldBackTask(finalDraft.id, finalDraft)
        } else if (taskIdRef.current) {
          isDiscardingRef.current = true
          discardHeldBackTask(taskIdRef.current)
          onDeleteRef.current?.(taskIdRef.current)
        }
      } else if (dirtyRef.current && currentDraft && (currentDraft.description || "").trim()) {
        const finalDraft = { ...currentDraft, updated_at: Date.now() }
        if (autoProcessRef.current && !finalDraft.processed) {
          finalDraft.processed = true
        }
        onUpdateRef.current(finalDraft)
      }
    }
  }, [isSidebar, task?.id])

  // Also flush pending debounced edits when an open dialog unmounts (e.g. resizing across mobile/desktop breakpoint)
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    if (isSidebar) return
    return () => {
      if (!openRef.current || isSavedRef.current || isDiscardingRef.current || isActuallyCreatingRef.current) return
      const currentDraft = draftRef.current
      if (dirtyRef.current && currentDraft && (currentDraft.description || "").trim()) {
        const finalDraft = { ...currentDraft, updated_at: Date.now() }
        if (autoProcessRef.current && !finalDraft.processed) {
          finalDraft.processed = true
        }
        onUpdateRef.current(finalDraft)
      }
    }
  }, [isSidebar])

  // Close sidebar on Escape when no popover/dialog is open
  useEffect(() => {
    if (!isSidebar || !open) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return
      const openOverlay = document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"]')
      if (openOverlay) return
      e.preventDefault()
      if (isActuallyCreatingRef.current) {
        void handleDiscard()
      } else {
        handleClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isSidebar, open])

  if (!draft) return null

  const canExpand = !isMobile && !!expandFullScreen && !!task
  function expand() {
    if (!task || !expandFullScreen) return
    if (isActuallyCreating) {
      isSavedRef.current = true
      save()
      void commitHeldBackTask(task.id, draft ? { ...draft } : undefined)
    } else {
      isSavedRef.current = true
      save()
    }
    expandFullScreen(task.id, "edit")
    onOpenChange(false)
  }

  const isNote = draft.type === "note"
  const urgency = urgencies.find(u => u.id === draft.urgency_id) || urgencies[0]
  const created = new Date(draft.date_created)

  const selectedProject = draft.project_id ? projects.find(p => p.id === draft.project_id) : null;
  const isProjectShared = !!(selectedProject && selectedProject.linked_person_id);

  const editorContent = (
    <>
      {/* Edit Mode Header */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 border-b border-border bg-card px-4 md:px-5 py-3 shrink-0">
        {isNote ? (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary shrink-0">
            <FileText className="h-3.5 w-3.5" />
            Note
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => update("processed", !draft.processed)}
              className={cn(
                "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors shrink-0 md:px-2.5 md:py-1 md:text-xs whitespace-nowrap",
                draft.processed
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {draft.processed ? (
                <CircleCheck className="h-3.5 w-3.5" />
              ) : (
                <Circle className="h-3.5 w-3.5" />
              )}
              {draft.processed ? "Processed" : "Inbox"}
            </button>

            <button
              type="button"
              onClick={() => update("status", draft.status === "Open" ? "Done" : "Open")}
              className={cn(
                "inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors shrink-0 md:px-2.5 md:py-1 md:text-xs whitespace-nowrap",
                draft.status === "Done"
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {draft.status === "Done" ? (
                <CircleCheck className="h-3.5 w-3.5" />
              ) : (
                <Circle className="h-3.5 w-3.5" />
              )}
              {draft.status === "Done" ? "Mark as undone" : "Mark as done"}
            </button>

            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs uppercase tracking-wider text-muted-foreground shrink-0 whitespace-nowrap"
            >
              {urgency ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: urgency.color }} />
                  {urgency.name}
                </>
              ) : "No urgency"}
            </span>
          </>
        )}

        {!isActuallyCreating && draft.is_public && draft.public_id && (
          <PublicPageBadge publicId={draft.public_id} />
        )}

        <div className="ml-auto flex items-center gap-1 shrink-0">
          {canExpand && (
            <button
              type="button"
              onClick={expand}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Expand to full screen"
              title="Expand to full screen"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
          {!isActuallyCreating && (
            <>
              <button
                type="button"
                onClick={handleShare}
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={
                  draft.is_public
                    ? "Copy public link"
                    : isNote
                      ? "Share note link"
                      : "Share task link"
                }
                title={
                  draft.is_public
                    ? "Copy public link"
                    : isNote
                      ? "Share note link"
                      : "Share task link"
                }
              >
                <Share2 className="h-4 w-4" />
              </button>
              <PageSettingsMenu
                task={draft}
                onTogglePublic={togglePublic}
                togglingPublic={togglingPublic}
                onDuplicate={
                  onDuplicate
                    ? () => {
                        if (dirty) saveWithoutClose()
                        void onDuplicate(draft)
                      }
                    : undefined
                }
                isMobile={isMobile}
              />
            </>
          )}
          {onDelete && !isActuallyCreating && (
            <button
              type="button"
              onClick={handleDelete}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive active:scale-95"
              aria-label={isNote ? "Delete note" : "Delete task"}
              title={isNote ? "Delete note" : "Delete task"}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={isActuallyCreating ? handleDiscard : handleClose}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={isActuallyCreating ? "Discard" : "Close"}
            title={isActuallyCreating ? "Discard" : "Close"}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Edit Mode Body */}
      <div className={cn("overflow-y-auto px-4 py-4 md:px-5 md:py-5", (isMobile || isSidebar) ? "flex-1 min-h-0" : "max-h-[70vh]")}>
        <div className="mb-3 flex items-center justify-between text-xs font-mono text-muted-foreground">
          <span>
            Created {created.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-sans font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-sans font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span>Redo</span>
            </button>
          </div>
        </div>

        <ObjectEditFields
          draft={draft}
          setDraft={setDraft}
          update={update}
          isNote={isNote}
          projects={projects}
          persons={persons}
          contexts={contexts}
          tags={tags}
          sortedUrgencies={sortedUrgencies}
          isProjectShared={isProjectShared}
          descriptionRef={descriptionRef}
          detailsRef={detailsRef}
          isMobile={isMobile}
          defaultPropertiesOpen={inboxMode}
          onSubmit={isActuallyCreating ? handleSaveAndClose : save}
          onNavigateProject={(projectId) => {
            if (isActuallyCreating) {
              if (draft.description.trim()) {
                isSavedRef.current = true
                saveWithoutClose()
                const finalDraft = { ...draft }
                if (autoProcess) finalDraft.processed = true
                if (task?.id) {
                  void commitHeldBackTask(task.id, finalDraft)
                }
              } else {
                isDiscardingRef.current = true
                cancel()
                if (task?.id) {
                  discardHeldBackTask(task.id)
                  if (onDelete) onDelete(task.id)
                }
              }
            } else {
              isSavedRef.current = true
              saveWithoutClose()
            }
            if (onNavigateProjectProp) {
              onNavigateProjectProp(projectId)
            } else {
              window.dispatchEvent(
                new CustomEvent("navigate-to-project", {
                  detail: { projectId },
                })
              )
            }
          }}
        />

        <div className="mt-5">
          <ObjectDetailsEditor
            value={draft.details ?? ""}
            onChange={(val) => update("details", val)}
            containerRef={detailsRef}
            isListMode={!!draft.is_list}
            listItems={draft.list_items}
            onListItemsChange={updateListItems}
            listCategories={draft.list_categories}
            onListCategoriesChange={updateListCategories}
            listFields={draft.list_fields}
            onListFieldsChange={updateListFields}
            listSort={draft.list_sort}
            onListSortChange={updateListSort}
            onListBatchChange={updateListBatch}
            onListItemsBackgroundUpdate={updateListItemsBackground}
            onListViewModeChange={setListViewMode}
            listId={draft.id}
            projectId={draft.project_id}
          />
        </div>
      </div>

      {/* Edit Mode Footer */}
      <div 
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/40 px-4 md:px-5 pt-3 shrink-0 transition-[padding] duration-200"
        style={{ paddingBottom: "calc(0.75rem + var(--keyboard-toolbar-height, 0px))" }}
      >
        <div className="flex items-center">
          {task && !task.processed && !draft.processed && (
            <label className="flex items-center gap-1.5 cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap">
              <input
                type="checkbox"
                checked={autoProcess}
                onChange={(e) => setAutoProcess(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border bg-background accent-primary"
              />
              Processed
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
          <button
            type="button"
            onClick={convertType}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs sm:px-3.5 sm:py-2 sm:text-sm text-muted-foreground transition-colors hover:text-foreground md:px-3 md:py-1.5 md:text-xs whitespace-nowrap"
            title={isNote ? "Convert this note into a task" : "Convert this task into a note"}
          >
            <ArrowLeftRight className="h-3 w-3" />
            {isNote ? "To task" : "To note"}
          </button>
          {onDelete && !isActuallyCreating && (
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs sm:px-3 sm:py-2 sm:text-sm font-medium text-destructive transition-colors hover:bg-destructive/20 md:px-2.5 md:py-1.5 md:text-xs whitespace-nowrap"
              title={isNote ? "Delete note" : "Delete task"}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={isActuallyCreating ? handleDiscard : handleClose}
            className="rounded-md border border-border bg-background px-3 py-2 text-xs sm:px-3.5 sm:py-2 sm:text-sm text-muted-foreground transition-colors hover:text-foreground md:px-3 md:py-1.5 md:text-xs whitespace-nowrap"
          >
            {isActuallyCreating ? "Discard" : "Close"}
          </button>
          <button
            type="button"
            onClick={isActuallyCreating ? handleSaveAndClose : saveWithoutClose}
            disabled={isActuallyCreating ? !(draft.description || "").trim() : (!dirty || !(draft.description || "").trim())}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs sm:px-3.5 sm:py-2 sm:text-sm font-medium transition-colors md:px-3.5 md:py-1.5 md:text-xs whitespace-nowrap",
              (isActuallyCreating ? !!(draft.description || "").trim() : dirty)
                ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs"
                : "bg-muted text-muted-foreground border border-border/40 cursor-not-allowed opacity-60"
            )}
          >
            <Check className="h-3.5 w-3.5" />
            {isActuallyCreating
              ? (isNote ? "Create note" : "Create task")
              : (dirty ? "Save now" : "Saved")}
          </button>
        </div>
      </div>
    </>
  )

  if (isSidebar) {
    if (!open) return null
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-card">
        {editorContent}
      </div>
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          if (isActuallyCreating) {
            if (!isSavedRef.current && !isDiscardingRef.current) {
              handleDiscard()
            }
          } else {
            saveWithoutClose()
          }
          isSavedRef.current = false
          isDiscardingRef.current = false
        }
      }}
    >
      <DialogContent
        onOpenAutoFocus={(e) => {
          if (selectDescriptionOnOpen) {
            e.preventDefault()
            setTimeout(() => {
              focusAndSelectDescription()
            }, 80)
            return
          }
          if (isActuallyCreating || draft?.description === "New task" || draft?.description === "New note") {
            e.preventDefault()
            if (draft?.description === "New task" || draft?.description === "New note") {
              setDraft((prev) => (prev ? { ...prev, description: "" } : prev))
            }
            setTimeout(() => {
              if (descriptionRef.current) {
                descriptionRef.current.focus()
                const len = descriptionRef.current.value.length
                descriptionRef.current.setSelectionRange(len, len)
              }
            }, 50)
          }
        }}
        showCloseButton={false}
        portalContainer={isMobile ? null : portalContainer}
        disableTabPortal={isMobile || !!portalContainer}
        overlayClassName={isMobile ? "hidden" : ""}
        className={cn(
          "gap-0 overflow-hidden p-0",
          isMobile 
            ? "fixed inset-0 z-50 flex h-[100dvh] w-full max-w-none sm:max-w-none translate-x-0 translate-y-0 flex-col rounded-none border-none duration-200 shadow-none" 
            : draft.is_list && (listViewMode === "table" || listViewMode === "cards")
              ? cn(portalContainer && "max-h-[calc(100%-2rem)]", "w-[calc(100%-2rem)] max-w-[calc(100%-2rem)] sm:max-w-[min(56rem,calc(100%-2rem))] lg:max-w-[min(64rem,calc(100%-2rem))] sm:rounded-lg")
              : cn(portalContainer && "max-h-[calc(100%-2rem)]", "w-[calc(100%-2rem)] max-w-[calc(100%-2rem)] sm:max-w-[min(42rem,calc(100%-2rem))] sm:rounded-lg")
        )}
      >
        <DialogTitle className="sr-only">
          {draft.description || "Task details"}
        </DialogTitle>
        {editorContent}
      </DialogContent>
    </Dialog>
  )
}
