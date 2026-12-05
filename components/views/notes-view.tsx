"use client"

import { FilteredTasks } from "@/components/filtered-tasks"
import type { Person, Project, Tag, Task, UrgencyLevel } from "@/lib/types"

interface NotesViewProps {
  tasks: Task[]
  projects: Project[]
  persons: Person[]
  tags: Tag[]
  urgencies: UrgencyLevel[]
  onToggleProcessed: (id: string) => void
  onToggleStatus: (id: string) => void
  onUpdate: (task: Task) => void
  onArchiveTask?: (id: string) => void
  onDeleteTask?: (id: string) => void
  onDeleteTasks?: (ids: string[]) => void
  onDuplicateTask?: (task: Task) => Promise<Task | null>
  initialTagId?: string | null
  fullWidthOnMobile?: boolean
  onCreate?: (input: {
    description: string
    contextIds: string[]
    projectId: string | null
    personId: string | null
    processed: boolean
    bookmarked?: boolean
  }) => Promise<string | void>
  hideDesktopAdd?: boolean
  defaultBookmarked?: boolean
}

export function NotesView(props: NotesViewProps) {
  const activeProjects = props.projects.filter((p) => p.status !== "Closed")
  return (
    <FilteredTasks
      {...props}
      projects={activeProjects}
      contexts={[]}
      notesMode
      itemNoun="note"
      storageKey="velocity:notes:columns"
      initialSortKey="order"
      initialSortDirection="asc"
      emptyTitle="No notes yet"
      emptyHint="Capture a thought to get started."
      defaultBookmarked={props.defaultBookmarked}
    />
  )
}
