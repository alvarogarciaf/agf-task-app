import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addListFields,
  addListItems,
  createContext,
  createItem,
  createPerson,
  createProject,
  createTag,
  deleteItem,
  deleteProject,
  getItemById,
  getTodayItems,
  getWorkspaceOverview,
  listContexts,
  listPersons,
  listProjects,
  listTags,
  listUrgencies,
  queryItems,
  removeListField,
  removeListItem,
  updateItem,
  updateListField,
  updateListItem,
  updateProject,
} from "@/lib/mcp/firestore-store";

function ok(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function fail(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: `Error: ${message}`,
      },
    ],
  };
}

export function createTaskerMcpServer(uid: string): McpServer {
  const server = new McpServer(
    {
      name: "tasker-agf",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
      instructions:
        "Tasker AGF is the user's personal task, note, list, and project manager. " +
        "Start by calling get_workspace_overview when you need to know the user's existing projects, contexts, tags, people, and urgency levels. " +
        "All tools accept either exact IDs or human-readable names for projects, contexts, tags, people, and urgencies. " +
        "Dates use YYYY-MM-DD format (e.g. 2026-12-10). " +
        "Tasks with processed=false appear in the Inbox for triage; set processed=true when filing directly into a project/context. " +
        "Notes always have type='note' and processed=true. " +
        "Lists are structured table/database notes or tasks with is_list=true, custom columns (list_fields of type text, number, link, image, date, or select with single/multiple mode and options), and rows (list_items). " +
        "When importing tabular or structured data (such as medical history, reading lists, places, or expenses), use create_note (or create_task) with list_fields and list_items where each row's custom_fields is keyed by column name (e.g. { 'Date': '2025-04-12', 'Place': 'Tokyo', 'Tags': ['Food', 'Must-see'] }). Select column values can be option names or IDs (new options are created automatically). " +
        "Use add_list_fields / update_list_field / remove_list_field to manage columns (including select options & single/multiple mode), and add_list_items / update_list_item / remove_list_item to manage rows on an existing list.",
    }
  );

  // ── Workspace Overview & Smart Views ──────────────────────────────────

  server.registerTool(
    "get_workspace_overview",
    {
      title: "Get Workspace Overview",
      description:
        "Returns a compact overview of the user's Tasker AGF workspace: task/note/inbox/today counts plus all projects, contexts, tags, people, urgencies, and saved views with their IDs and names.",
      inputSchema: {
        today_date: z
          .string()
          .optional()
          .describe("Optional local date in YYYY-MM-DD format to compute today/overdue counts accurately."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ today_date }) => {
      try {
        const overview = await getWorkspaceOverview(uid, today_date);
        return ok(overview);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "get_today_tasks",
    {
      title: "Get Today's Tasks",
      description:
        "Returns open tasks scheduled for today (and optionally overdue tasks), sorted by action date and urgency.",
      inputSchema: {
        date: z
          .string()
          .optional()
          .describe("Local date in YYYY-MM-DD format (defaults to server UTC date)."),
        include_overdue: z
          .boolean()
          .optional()
          .default(true)
          .describe("Include overdue tasks with action_date before today (default true)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ date, include_overdue }) => {
      try {
        const tasks = await getTodayItems(uid, { date, include_overdue });
        return ok({ count: tasks.length, tasks });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "get_inbox",
    {
      title: "Get Inbox Tasks",
      description: "Returns open, unprocessed tasks currently sitting in the user's Inbox.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).optional().default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit }) => {
      try {
        const tasks = await queryItems(uid, {
          type: "task",
          status: "Open",
          processed: false,
          archived: false,
          include_hidden_by_show_on: true,
          limit,
        });
        return ok({ count: tasks.length, tasks });
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ── Tasks & Notes: Read ───────────────────────────────────────────────

  server.registerTool(
    "list_items",
    {
      title: "Search & List Tasks, Notes, and Lists",
      description:
        "Query tasks, notes, and lists with flexible filters (type, status, project, context, tag, person, urgency, search query, date range, bookmarks, lists). Project/context/tag/person/urgency accept either ID or name.",
      inputSchema: {
        type: z.enum(["task", "note", "all"]).optional().default("all"),
        status: z.enum(["Open", "Done", "all"]).optional().default("Open"),
        processed: z.boolean().optional().describe("Filter by processed flag (false = Inbox)."),
        archived: z.boolean().optional().describe("Filter by archived flag (default excludes archived)."),
        bookmarked: z.boolean().optional().describe("Filter by bookmarked items."),
        is_list: z.boolean().optional().describe("Filter to only list objects (true) or non-lists (false)."),
        project: z.string().optional().describe("Project ID or name."),
        context: z.string().optional().describe("Context ID or name."),
        tag: z.string().optional().describe("Tag ID or name."),
        person: z.string().optional().describe("Person ID or name."),
        urgency: z.string().optional().describe("Urgency ID or name (e.g. High, Medium, Low)."),
        search: z.string().optional().describe("Case-insensitive text search in title, details, and list items."),
        due_before: z.string().optional().describe("Filter items with action_date <= YYYY-MM-DD."),
        due_after: z.string().optional().describe("Filter items with action_date >= YYYY-MM-DD."),
        include_hidden_by_show_on: z
          .boolean()
          .optional()
          .default(true)
          .describe("Include future show_on tasks (default true)."),
        limit: z.number().int().min(1).max(200).optional().default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const items = await queryItems(uid, args);
        return ok({ count: items.length, items });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "get_item",
    {
      title: "Get Task, Note, or List Details",
      description:
        "Fetch the complete record for a single task, note, or list by its ID, including full markdown details and all list_items.",
      inputSchema: {
        id: z.string().min(1).describe("The task/note ID."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const item = await getItemById(uid, id);
        if (!item) return fail(new Error(`Item not found: ${id}`));
        return ok(item);
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ── Tasks & Notes: Write ──────────────────────────────────────────────

  const listFieldTypeEnum = z.enum(["text", "number", "link", "image", "date", "select"]);

  const selectOptionInputSchema = z.object({
    id: z.string().optional().describe("Optional existing option ID (when updating options)."),
    name: z.string().min(1).describe("Option display name (e.g. 'Home', 'High', 'Tokyo')."),
    color: z.string().nullable().optional().describe("Optional hex color (e.g. '#3b82f6')."),
    icon: z.string().nullable().optional().describe("Optional Lucide icon name (e.g. 'MapPin', 'Tag')."),
  });

  const listFieldInputSchema = z.object({
    name: z.string().min(1).describe("Column display name (e.g. 'Date', 'Place name', 'Status', 'Cost')."),
    type: listFieldTypeEnum.describe(
      "Column data type: 'text', 'number', 'link', 'image', 'date' (YYYY-MM-DD), or 'select'."
    ),
    multiple: z
      .boolean()
      .optional()
      .describe("For type='select': false/omitted = single select, true = multi-select."),
    options: z
      .array(selectOptionInputSchema)
      .optional()
      .describe("For type='select': optional initial list of selectable options with icons/colors."),
  });

  const listCategoryInputSchema = z.object({
    name: z.string().min(1).describe("Deprecated: use a 'select' field in list_fields instead. If provided, creates/populates a 'Category' select field."),
    color: z.string().nullable().optional().describe("Optional hex color (e.g. '#3b82f6')."),
    icon: z.string().nullable().optional().describe("Optional Lucide icon name (e.g. 'HeartPulse')."),
  });

  const customFieldValueSchema = z.union([
    z.string(),
    z.number(),
    z.array(z.string()),
    z.null(),
  ]);

  const listItemInputSchema = z.object({
    description: z.string().min(1).describe("The list item title / primary cell text."),
    details: z.string().nullable().optional().describe("Optional extra notes/details for the list item."),
    category: z.string().nullable().optional().describe("Deprecated shorthand for a 'Category' select column (use custom_fields instead)."),
    status: z.enum(["Open", "Done"]).optional().default("Open"),
    custom_fields: z
      .record(customFieldValueSchema)
      .optional()
      .describe(
        "Optional map of custom column values keyed by column name (case-insensitive) or column ID. Dates use YYYY-MM-DD. Single-select accepts an option name or ID; multi-select accepts an array of option names or IDs (auto-created if new)."
      ),
  });

  server.registerTool(
    "create_task",
    {
      title: "Create Task",
      description:
        "Create a new task in Tasker AGF. Accepts project, contexts, tags, person, and urgency by either name or ID. Set processed=false (default) to place in Inbox, or processed=true when already organized. Supports creating a structured list with custom columns (list_fields), categories, and initial rows in one call.",
      inputSchema: {
        description: z.string().min(1).describe("Short task title / description."),
        details: z.string().nullable().optional().describe("Optional markdown notes/details."),
        action_date: z
          .string()
          .nullable()
          .optional()
          .describe("Optional due/action date in YYYY-MM-DD (or ISO) format."),
        show_on: z
          .string()
          .nullable()
          .optional()
          .describe("Optional defer/start date in YYYY-MM-DD format (hidden until this date)."),
        project: z.string().nullable().optional().describe("Optional project ID or name."),
        contexts: z.array(z.string()).optional().describe("Optional array of context IDs or names."),
        tags: z.array(z.string()).optional().describe("Optional array of tag IDs or names."),
        person: z.string().nullable().optional().describe("Optional person ID or name."),
        urgency: z.string().nullable().optional().describe("Optional urgency ID or name (defaults to Medium)."),
        processed: z
          .boolean()
          .optional()
          .default(false)
          .describe("false = place in Inbox for triage; true = filed directly."),
        bookmarked: z.boolean().optional().default(false),
        icon: z.string().nullable().optional(),
        color: z.string().nullable().optional(),
        is_list: z.boolean().optional().describe("Set true to make this task a checklist/list."),
        list_fields: z
          .array(listFieldInputSchema)
          .optional()
          .describe("Optional custom column definitions for this list (implies is_list=true)."),
        list_categories: z
          .array(listCategoryInputSchema)
          .optional()
          .describe("Optional category definitions with colors/icons (implies is_list=true)."),
        list_items: z
          .array(listItemInputSchema)
          .optional()
          .describe("Optional initial list rows (implies is_list=true). custom_fields keys can use column names from list_fields."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const created = await createItem(uid, { ...args, type: "task" });
        return ok(created);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Note or Structured List",
      description:
        "Create a new note or structured list database in Tasker AGF (type='note', processed=true). To import structured records (e.g. medical history, places, expenses, inventory), pass list_fields to define typed custom columns (text, number, link, image, date, select with single/multiple mode and options), and list_items with custom_fields keyed by column name.",
      inputSchema: {
        description: z.string().min(1).describe("Note title."),
        details: z.string().nullable().optional().describe("Markdown body of the note."),
        project: z.string().nullable().optional().describe("Optional project ID or name."),
        tags: z.array(z.string()).optional().describe("Optional array of tag IDs or names."),
        contexts: z.array(z.string()).optional().describe("Optional array of context IDs or names."),
        person: z.string().nullable().optional().describe("Optional person ID or name."),
        bookmarked: z.boolean().optional().default(false),
        icon: z.string().nullable().optional(),
        color: z.string().nullable().optional(),
        is_list: z.boolean().optional().describe("Set true to create a structured list note."),
        list_fields: z
          .array(listFieldInputSchema)
          .optional()
          .describe("Optional custom column definitions (implies is_list=true)."),
        list_categories: z
          .array(listCategoryInputSchema)
          .optional()
          .describe("Optional category definitions with colors/icons (implies is_list=true)."),
        list_items: z
          .array(listItemInputSchema)
          .optional()
          .describe("Optional initial list rows (implies is_list=true). custom_fields keys can use column names from list_fields."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const created = await createItem(uid, { ...args, type: "note", processed: true });
        return ok(created);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "update_item",
    {
      title: "Update Task or Note",
      description:
        "Update any fields on an existing task or note by ID. Omit fields you want to keep unchanged; pass null to clear nullable fields (project, person, action_date, show_on, details).",
      inputSchema: {
        id: z.string().min(1).describe("The task or note ID."),
        type: z.enum(["task", "note"]).optional(),
        description: z.string().min(1).optional(),
        details: z.string().nullable().optional(),
        status: z.enum(["Open", "Done"]).optional(),
        action_date: z.string().nullable().optional().describe("YYYY-MM-DD, ISO string, or null to clear."),
        show_on: z.string().nullable().optional().describe("YYYY-MM-DD, ISO string, or null to clear."),
        project: z.string().nullable().optional().describe("Project ID/name, or null to unassign."),
        contexts: z.array(z.string()).optional().describe("Full replacement array of context IDs/names."),
        tags: z.array(z.string()).optional().describe("Full replacement array of tag IDs/names."),
        person: z.string().nullable().optional().describe("Person ID/name, or null to unassign."),
        urgency: z.string().optional().describe("Urgency ID or name."),
        processed: z.boolean().optional(),
        archived: z.boolean().optional(),
        bookmarked: z.boolean().optional(),
        icon: z.string().nullable().optional(),
        color: z.string().nullable().optional(),
        is_list: z.boolean().nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const updated = await updateItem(uid, args);
        return ok(updated);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "complete_task",
    {
      title: "Complete or Reopen Task",
      description: "Shortcut to mark a task as Done (or reopen it as Open).",
      inputSchema: {
        id: z.string().min(1).describe("The task ID."),
        done: z.boolean().optional().default(true).describe("true to mark Done, false to reopen as Open."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id, done }) => {
      try {
        const updated = await updateItem(uid, { id, status: done ? "Done" : "Open" });
        return ok(updated);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "delete_item",
    {
      title: "Delete Task or Note",
      description:
        "Delete a task or note by ID (soft-deleted in Firestore so RxDB removes it across all synced devices).",
      inputSchema: {
        id: z.string().min(1).describe("The task or note ID to delete."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        const result = await deleteItem(uid, id);
        return ok(result);
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ── Lists, Custom Columns & List Items ────────────────────────────────

  server.registerTool(
    "add_list_fields",
    {
      title: "Add Custom Columns to a List",
      description:
        "Add one or more typed custom columns (list_fields) to an existing list note/task (automatically enables is_list=true). Supported types: text, number, link, image, date, select (single or multiple).",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent task/note ID of the list."),
        fields: z.array(listFieldInputSchema).min(1).describe("Custom columns to add."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ list_id, fields }) => {
      try {
        const result = await addListFields(uid, list_id, fields);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          added: result.added,
          list_fields: result.item.list_fields ?? [],
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "update_list_field",
    {
      title: "Update Custom Column on a List",
      description:
        "Rename, change type, toggle single/multiple mode, update select options, or reorder an existing custom column on a list (matches column by ID or name).",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent list task/note ID."),
        field: z.string().min(1).describe("Existing column ID or name."),
        name: z.string().min(1).optional().describe("New column name."),
        type: listFieldTypeEnum.optional().describe("New column type."),
        order: z.number().int().min(0).optional().describe("New display order index."),
        multiple: z
          .boolean()
          .optional()
          .describe("For type='select': switch between single (false) and multi-select (true)."),
        options: z
          .array(selectOptionInputSchema)
          .optional()
          .describe("For type='select': full replacement list of options (matched by ID or name to preserve existing selections)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ list_id, field, ...patch }) => {
      try {
        const result = await updateListField(uid, list_id, field, patch);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          updated_field: result.updated_field,
          list_fields: result.item.list_fields ?? [],
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "remove_list_field",
    {
      title: "Remove Custom Column from a List",
      description:
        "Delete a custom column definition from a list and clear its values from all rows (matches column by ID or name).",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent list task/note ID."),
        field: z.string().min(1).describe("Column ID or name to remove."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ list_id, field }) => {
      try {
        const result = await removeListField(uid, list_id, field);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          removed: result.removed,
          remaining_fields: result.item.list_fields ?? [],
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "add_list_items",
    {
      title: "Add Items to a List",
      description:
        "Append one or more rows to an existing list (automatically enables is_list if not yet set). custom_fields accepts keys by column name (case-insensitive) or column ID, and values are validated/normalized by column type.",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent task/note ID of the list."),
        items: z
          .array(
            z.object({
              description: z.string().min(1).describe("Item text."),
              details: z.string().nullable().optional(),
              category: z.string().nullable().optional().describe("Category name or ID (auto-created if new)."),
              status: z.enum(["Open", "Done"]).optional().default("Open"),
              custom_fields: z
                .record(customFieldValueSchema)
                .optional()
                .describe("Custom column values keyed by column name (case-insensitive) or column ID. Select accepts option name/ID (or string[] for multi-select)."),
            })
          )
          .min(1),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ list_id, items }) => {
      try {
        const result = await addListItems(uid, list_id, items);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          added_count: result.added.length,
          added: result.added,
          total_items: result.item.list_items?.length ?? 0,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "update_list_item",
    {
      title: "Update List Item",
      description:
        "Update a single row inside a list (toggle Open/Done, edit description, details, category, or merge custom_fields keyed by column name or ID). Set a custom_fields key to null to clear that column, or pass custom_fields=null to clear all columns on the row.",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent list task/note ID."),
        list_item: z.string().min(1).describe("The list item's ID or exact description."),
        description: z.string().min(1).optional(),
        status: z.enum(["Open", "Done"]).optional(),
        details: z.string().nullable().optional(),
        category: z.string().nullable().optional(),
        custom_fields: z
          .record(customFieldValueSchema)
          .nullable()
          .optional()
          .describe("Partial custom column updates keyed by column name or ID (merged with existing values). Select accepts option name/ID (or string[] for multi-select)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ list_id, list_item, ...patch }) => {
      try {
        const result = await updateListItem(uid, list_id, list_item, patch);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          updated_list_item: result.updated_list_item,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "remove_list_item",
    {
      title: "Remove List Item",
      description: "Remove an item from a list by its list item ID or exact description.",
      inputSchema: {
        list_id: z.string().min(1).describe("The parent list task/note ID."),
        list_item: z.string().min(1).describe("The list item's ID or exact description."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ list_id, list_item }) => {
      try {
        const result = await removeListItem(uid, list_id, list_item);
        return ok({
          list_id: result.item.id,
          list_name: result.item.description,
          removed: result.removed,
          remaining_items: result.item.list_items?.length ?? 0,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ── Projects ──────────────────────────────────────────────────────────

  server.registerTool(
    "list_projects",
    {
      title: "List Projects",
      description: "List all projects in the workspace, optionally filtered by status (Ongoing or Closed).",
      inputSchema: {
        status: z.enum(["Ongoing", "Closed", "all"]).optional().default("all"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ status }) => {
      try {
        let projects = await listProjects(uid);
        if (status !== "all") {
          projects = projects.filter((p) => p.status === status);
        }
        return ok({ count: projects.length, projects });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "create_project",
    {
      title: "Create Project",
      description: "Create a new project in Tasker AGF.",
      inputSchema: {
        name: z.string().min(1),
        details: z.string().nullable().optional(),
        status: z.enum(["Ongoing", "Closed"]).optional().default("Ongoing"),
        linked_person: z.string().nullable().optional().describe("Optional person ID or name."),
        icon: z.string().nullable().optional(),
        color: z.string().nullable().optional(),
        order_dependent: z.boolean().optional().default(false),
        default_contexts: z.array(z.string()).optional().describe("Optional context IDs or names."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        return ok(await createProject(uid, args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "update_project",
    {
      title: "Update Project",
      description: "Update an existing project by ID.",
      inputSchema: {
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        details: z.string().nullable().optional(),
        status: z.enum(["Ongoing", "Closed"]).optional(),
        linked_person: z.string().nullable().optional(),
        icon: z.string().nullable().optional(),
        color: z.string().nullable().optional(),
        order_dependent: z.boolean().optional(),
        default_contexts: z.array(z.string()).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return ok(await updateProject(uid, args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "delete_project",
    {
      title: "Delete Project",
      description: "Delete a project by ID (soft-deleted for RxDB sync).",
      inputSchema: {
        id: z.string().min(1),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      try {
        return ok(await deleteProject(uid, id));
      } catch (err) {
        return fail(err);
      }
    }
  );

  // ── Contexts, Tags, People, Urgencies ─────────────────────────────────

  server.registerTool(
    "list_contexts",
    {
      title: "List Contexts",
      description: "List all contexts (e.g. Home, Work, Errands) in the workspace.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const contexts = await listContexts(uid);
        return ok({ count: contexts.length, contexts });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "create_context",
    {
      title: "Create Context",
      description: "Create a new context (e.g. Office, Phone, Computer).",
      inputSchema: {
        name: z.string().min(1),
        icon: z.string().optional().default("Hash"),
        color: z.string().optional().default("#3b82f6"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        return ok(await createContext(uid, args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "list_tags",
    {
      title: "List Tags",
      description: "List all tags in the workspace.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const tags = await listTags(uid);
        return ok({ count: tags.length, tags });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "create_tag",
    {
      title: "Create Tag",
      description: "Create a new tag.",
      inputSchema: {
        name: z.string().min(1),
        icon: z.string().optional().default("Tag"),
        color: z.string().optional().default("#3b82f6"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        return ok(await createTag(uid, args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "list_people",
    {
      title: "List People",
      description: "List all people in the workspace.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const people = await listPersons(uid);
        return ok({ count: people.length, people });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "create_person",
    {
      title: "Create Person",
      description: "Add a new person to the workspace.",
      inputSchema: {
        name: z.string().min(1),
        initials: z.string().max(4).optional().describe("Optional 1-3 character initials (derived automatically if omitted)."),
        color: z.string().optional().default("#3b82f6"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        return ok(await createPerson(uid, args));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    "list_urgencies",
    {
      title: "List Urgency Levels",
      description: "List all urgency levels configured in the workspace, ordered from highest to lowest.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const urgencies = await listUrgencies(uid);
        return ok({ count: urgencies.length, urgencies });
      } catch (err) {
        return fail(err);
      }
    }
  );

  return server;
}
