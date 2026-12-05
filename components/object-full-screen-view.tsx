"use client"

import { useEffect, useRef, useState } from "react"
import { useDatabase } from "@/components/db-provider"
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Circle,
  CircleCheck,
  FileText,
  Trash2,
  Undo2,
  Redo2,
  Share2,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { shareTaskLink } from "@/lib/public-pages-client"
import {
  PageSettingsMenu,
  PublicPageBadge,
  useToggleTaskPublic,
} from "@/components/page-settings-menu"
import {
  ObjectEditFields,
  ObjectDetailsEditor,
  useObjectDraft,
} from "@/components/object-editor-shared"
import type { ListViewMode } from "@/components/list-editor"
import type {
  Context,
  Person,
  Project,
  Tag as TagType,
  Task,
  UrgencyLevel,
} from "@/lib/types"

interface ObjectFullScreenViewProps {
  task: Task | null
  objectId?: string
  previousLabel: string
  onBack: () => void
  projects: Project[]
  persons: Person[]
  contexts: Context[]
  tags?: TagType[]
  urgencies: UrgencyLevel[]
  onUpdate: (task: Task) => void
  onDeleteTask?: (id: string) => void
  onDuplicate?: (task: Task) => Promise<void> | void
  selectDescriptionOnOpen?: boolean
  onDescriptionSelected?: () => void
}

export function ObjectFullScreenView({
  task,
  objectId,
  previousLabel,
  onBack,
  projects,
  persons,
  contexts,
  tags = [],
  urgencies,
  onUpdate,
  onDeleteTask,
  onDuplicate,
  selectDescriptionOnOpen = false,
  onDescriptionSelected,
}: ObjectFullScreenViewProps) {
  const db = useDatabase()
  const [dbTask, setDbTask] = useState<Task | null>(null)

  useEffect(() => {
    if (task) {
      setDbTask(null)
      return
    }
    setDbTask(null)
    const id = objectId
    if (!id || !db) return

    let isMounted = true
    db.tasks
      .findOne(id)
      .exec()
      .then((doc) => {
        if (isMounted && doc) setDbTask(doc.toJSON() as Task)
      })

    const sub = db.tasks.findOne(id).$.subscribe((doc) => {
      if (isMounted) setDbTask(doc ? (doc.toJSON() as Task) : null)
    })

    return () => {
      isMounted = false
      sub?.unsubscribe()
    }
  }, [task, objectId, db])

  const effectiveTask = task ?? dbTask

  // If the current object disappears (deleted elsewhere), return to the previous screen.
  const targetObjectId = objectId ?? task?.id ?? null
  const loadedObjectIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (effectiveTask && effectiveTask.id === targetObjectId) {
      loadedObjectIdRef.current = targetObjectId
    } else if (
      !effectiveTask &&
      loadedObjectIdRef.current &&
      loadedObjectIdRef.current === targetObjectId
    ) {
      onBack()
    }
  }, [effectiveTask, targetObjectId, onBack])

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
    autosaveStatus,
    undo,
    redo,
    canUndo,
    canRedo,
    updateListItems,
    updateListCategories,
    updateListFields,
    updateListBatch,
    updateListItemsBackground,
  } = useObjectDraft({
    task: effectiveTask,
    projects,
    urgencies,
    onUpdate,
    onClose: onBack,
    autosave: true,
  })

  const { togglingPublic, togglePublic } = useToggleTaskPublic({
    task: draft,
    onApply: updatePublicState,
  })

  const [listViewMode, setListViewMode] = useState<ListViewMode>("list")
  useEffect(() => {
    setListViewMode("list")
  }, [draft?.id])

  // Keyboard shortcut listener for Undo (Ctrl+Z / Cmd+Z) and Redo (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y)
  useEffect(() => {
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
  }, [undo, redo, canUndo, canRedo])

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
    if (!draft) return
    if (effectiveTask && draft.id !== effectiveTask.id) return

    if (selectDescriptionOnOpen) {
      const timer = setTimeout(() => {
        focusAndSelectDescription()
        onDescriptionSelectedRef.current?.()
      }, 80)
      return () => clearTimeout(timer)
    }

    if (draft.description === "New note" || draft.description === "New task") {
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
  }, [draft?.id, effectiveTask?.id, selectDescriptionOnOpen])

  if (!draft) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center p-6 text-center">
        <FileText className="h-10 w-10 text-muted-foreground/40 mb-3" />
        <h3 className="text-base font-semibold text-foreground mb-1">Item Not Found</h3>
        <p className="text-sm text-muted-foreground max-w-sm mb-4">
          This note or task doesn&apos;t exist or you don&apos;t have access to it.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {previousLabel || "Inbox"}
        </button>
      </div>
    )
  }

  const isNote = draft.type === "note"
  const urgency = urgencies.find((u) => u.id === draft.urgency_id) || urgencies[0]
  const selectedProject = draft.project_id
    ? projects.find((p) => p.id === draft.project_id)
    : null
  const isProjectShared = !!(selectedProject && selectedProject.linked_person_id)

  const handleExit = () => {
    if (dirty && (draft?.description || "").trim()) {
      save()
    } else {
      cancel()
    }
  }

  const handleShare = async () => {
    if (!draft?.id) return
    await shareTaskLink(draft)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top bar */}
      <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-2.5">
        <button
          type="button"
          onClick={handleExit}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          title={`Back to ${previousLabel}`}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {previousLabel}
        </button>

        {isNote ? (
          <div className="inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
            <FileText className="h-3.5 w-3.5" />
            Note
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => update("processed", !draft.processed)}
              className={cn(
                "inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs transition-colors",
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
              onClick={() =>
                update("status", draft.status === "Open" ? "Done" : "Open")
              }
              className={cn(
                "inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs transition-colors",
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
              {draft.status === "Done" ? "Done" : "Open"}
            </button>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {urgency ? (
                <>
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: urgency.color }}
                  />
                  {urgency.name}
                </>
              ) : (
                "No urgency"
              )}
            </span>
          </>
        )}

        {draft.is_public && draft.public_id && (
          <PublicPageBadge publicId={draft.public_id} />
        )}

        <div className="ml-auto flex items-center gap-2">
          {task && !task.processed && !draft.processed && (
            <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
              <input
                type="checkbox"
                checked={autoProcess}
                onChange={(e) => setAutoProcess(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border bg-background accent-primary"
              />
              Processed
            </label>
          )}
          <button
            type="button"
            onClick={convertType}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            title={
              isNote
                ? "Convert this note into a task"
                : "Convert this task into a note"
            }
          >
            <ArrowLeftRight className="h-3 w-3" />
            {isNote ? "To task" : "To note"}
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            title={
              draft.is_public
                ? "Copy public link"
                : isNote
                  ? "Share note link"
                  : "Share task link"
            }
          >
            <Share2 className="h-3 w-3" />
            <span>Share</span>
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
            triggerClassName="rounded-md border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground"
          />
          {onDeleteTask && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Are you sure you want to delete this?")) {
                  onDeleteTask(draft.id)
                  onBack()
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
              title="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="flex items-center gap-1 mr-1">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Undo</span>
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Redo</span>
            </button>
          </div>
          <button
            type="button"
            onClick={handleExit}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Close
          </button>
          <button
            type="button"
            onClick={saveWithoutClose}
            disabled={!dirty || !(draft.description || "").trim()}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              dirty
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-muted text-muted-foreground border border-border/40 cursor-not-allowed opacity-60"
            )}
          >
            <Check className="h-3.5 w-3.5" />
            {dirty ? "Save now" : "Saved"}
          </button>
        </div>
      </div>

      {/* Two columns */}
      <div className="flex min-h-0 flex-1">
        {/* Left: all fields */}
        <div className="w-[380px] shrink-0 overflow-y-auto border-r border-border px-5 py-5 lg:w-[440px]">
          <div className="mb-3 flex items-center justify-between text-xs font-mono text-muted-foreground">
            <span>
              Created {new Date(draft.date_created).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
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
            onNavigateProject={(projectId) => {
              saveWithoutClose()
              window.dispatchEvent(
                new CustomEvent("navigate-to-project", {
                  detail: { projectId },
                })
              )
            }}
          />
        </div>

        {/* Right: details editor only, capped to the maximized-editor width (widens for table & cards view) */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-5">
          <div className={cn("flex min-h-0 w-full flex-1 flex-col", draft.is_list && (listViewMode === "table" || listViewMode === "cards") ? "max-w-none" : "max-w-3xl")}>
            <ObjectDetailsEditor
              value={draft.details ?? ""}
              onChange={(val) => update("details", val)}
              fillHeight
              containerRef={detailsRef}
              isListMode={!!draft.is_list}
              listItems={draft.list_items}
              onListItemsChange={updateListItems}
              listCategories={draft.list_categories}
              onListCategoriesChange={updateListCategories}
              listFields={draft.list_fields}
              onListFieldsChange={updateListFields}
              onListBatchChange={updateListBatch}
              onListItemsBackgroundUpdate={updateListItemsBackground}
              onListViewModeChange={setListViewMode}
              listId={draft.id}
              projectId={draft.project_id}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
