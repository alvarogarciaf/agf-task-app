import { ExtractDocumentTypeFromTypedRxJsonSchema, RxJsonSchema, toTypedRxJsonSchema } from 'rxdb';
import type { Task, Project, Person, Context } from '../types';

export const taskSchemaLiteral = {
  title: 'task schema',
  version: 21,
  description: 'describes a task or note (unified object)',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    type: { type: 'string', enum: ['task', 'note'], default: 'task' },
    icon: { type: ['string', 'null'] },
    color: { type: ['string', 'null'] },
    description: { type: 'string' },
    details: { type: ['string', 'null'] },
    date_created: { type: 'string' },
    updated_at: { type: ['number', 'null'] },
    show_on: { type: ['string', 'null'] },
    action_date: { type: ['string', 'null'] },
    project_id: { type: ['string', 'null'] },
    person_id: { type: ['string', 'null'] },
    context_ids: {
      type: 'array',
      items: { type: 'string' },
    },
    tag_ids: {
      type: 'array',
      items: { type: 'string' },
    },
    processed: { type: 'boolean', default: false },
    status: { type: 'string', enum: ['Open', 'Done'], default: 'Open' },
    urgency_id: { type: 'string' },
    archived: { type: 'boolean', default: false },
    google_event_id: { type: ['string', 'null'] },
    bookmarked: { type: 'boolean', default: false },
    order: { type: 'number', default: 0 },
    is_list: { type: ['boolean', 'null'], default: null },
    list_items: {
      type: ['array', 'null'],
      default: null,
      items: {
        type: 'object',
        properties: {
          id:           { type: 'string' },
          description:  { type: 'string' },
          status:       { type: 'string', enum: ['Open', 'Done'] },
          order:        { type: 'number' },
          date_created: { type: 'string' },
          category:     { type: ['string', 'null'] },
          category_id:  { type: ['string', 'null'] },
          details:      { type: ['string', 'null'] },
          custom_fields: {
            type: ['object', 'null'],
            additionalProperties: {
              anyOf: [
                { type: 'string' },
                { type: 'number' },
                { type: 'null' },
                { type: 'array', items: { type: 'string' } },
              ],
            },
          },
          link_previews: {
            type: ['object', 'null'],
            additionalProperties: {
              type: ['object', 'null'],
              properties: {
                url:         { type: 'string' },
                title:       { type: ['string', 'null'] },
                description: { type: ['string', 'null'] },
                domain:      { type: ['string', 'null'] },
                imageUrl:    { type: ['string', 'null'] },
                fetched_at:  { type: ['number', 'null'] },
              },
              required: ['url'],
            },
          },
        },
        required: ['id', 'description', 'status', 'order', 'date_created'],
      },
    },
    list_categories: {
      type: ['array', 'null'],
      default: null,
      items: {
        type: 'object',
        properties: {
          id:   { type: 'string' },
          name: { type: 'string' },
          color: { type: ['string', 'null'] },
          icon:  { type: ['string', 'null'] },
        },
        required: ['id', 'name'],
      },
    },
    list_fields: {
      type: ['array', 'null'],
      default: null,
      items: {
        type: 'object',
        properties: {
          id:       { type: 'string' },
          name:     { type: 'string' },
          type:     { type: 'string', enum: ['text', 'number', 'link', 'image', 'date', 'select'] },
          order:    { type: 'number' },
          multiple: { type: ['boolean', 'null'] },
          options: {
            type: ['array', 'null'],
            items: {
              type: 'object',
              properties: {
                id:    { type: 'string' },
                name:  { type: 'string' },
                color: { type: ['string', 'null'] },
                icon:  { type: ['string', 'null'] },
              },
              required: ['id', 'name'],
            },
          },
        },
        required: ['id', 'name', 'type', 'order'],
      },
    },
    list_sort: {
      type: ['object', 'null'],
      default: null,
      properties: {
        key:       { type: 'string' },
        direction: { type: 'string', enum: ['asc', 'desc'] },
      },
      required: ['key', 'direction'],
    },
    is_public: { type: ['boolean', 'null'], default: false },
    public_id: { type: ['string', 'null'], default: null },
  },
  required: ['id', 'description', 'date_created', 'context_ids', 'processed', 'status', 'urgency_id', 'order'],
  indexes: ['date_created', 'processed'],
} as const;

export const taskSchemaTyped = toTypedRxJsonSchema(taskSchemaLiteral);
export type TaskDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof taskSchemaTyped>;

export const urgencySchemaLiteral = {
  title: 'urgency schema',
  version: 0,
  description: 'describes an urgency level',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    color: { type: 'string' },
    order: { type: 'number' },
  },
  required: ['id', 'name', 'color', 'order'],
} as const;
export const urgencySchemaTyped = toTypedRxJsonSchema(urgencySchemaLiteral);
export type UrgencyDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof urgencySchemaTyped>;

export const projectSchemaLiteral = {
  title: 'project schema',
  version: 6,
  description: 'describes a project',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    details: { type: ['string', 'null'] },
    status: {
      type: 'string',
      enum: ['Ongoing', 'Closed'],
    },
    updated_at: { type: ['number', 'null'] },
    linked_person_id: { type: ['string', 'null'] },
    icon: { type: ['string', 'null'] },
    color: { type: ['string', 'null'] },
    background_image: { type: ['string', 'null'] },
    order_dependent: { type: 'boolean', default: false },
    order: { type: 'number', default: 0 },
    default_context_ids: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['id', 'name', 'status', 'order_dependent', 'order'],
} as const;
export const projectSchemaTyped = toTypedRxJsonSchema(projectSchemaLiteral);
export type ProjectDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof projectSchemaTyped>;

export const personSchemaLiteral = {
  title: 'person schema',
  version: 2,
  description: 'describes a person',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    initials: { type: 'string' },
    color: { type: 'string' },
    linked_uid: { type: ['string', 'null'] },
    linked_email: { type: ['string', 'null'] },
    pending_invite_email: { type: ['string', 'null'] },
  },
  required: ['id', 'name', 'initials', 'color'],
} as const;
export const personSchemaTyped = toTypedRxJsonSchema(personSchemaLiteral);
export type PersonDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof personSchemaTyped>;

export const contextSchemaLiteral = {
  title: 'context schema',
  version: 1,
  description: 'describes a context',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    icon: { type: 'string' },
    color: { type: 'string' },
    order: { type: 'number', default: 0 },
  },
  required: ['id', 'name', 'icon', 'color', 'order'],
} as const;
export const contextSchemaTyped = toTypedRxJsonSchema(contextSchemaLiteral);
export type ContextDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof contextSchemaTyped>;

export const tagSchemaLiteral = {
  title: 'tag schema',
  version: 0,
  description: 'describes a tag',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    icon: { type: 'string' },
    color: { type: 'string' },
  },
  required: ['id', 'name', 'icon', 'color'],
} as const;
export const tagSchemaTyped = toTypedRxJsonSchema(tagSchemaLiteral);
export type TagDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof tagSchemaTyped>;

export const savedViewSchemaLiteral = {
  title: 'saved view schema',
  version: 4,
  description: 'describes a saved view',
  primaryKey: 'id',
  type: 'object',
  properties: {
    id: { type: 'string', maxLength: 100 },
    name: { type: 'string' },
    icon: { type: 'string' },
    color: { type: 'string' },
    context_ids: {
      type: 'array',
      items: { type: 'string' },
    },
    project_id: { type: ['string', 'null'] },
    person_id: { type: ['string', 'null'] },
    show_status: { type: 'string', enum: ['all', 'open', 'done'] },
    is_grouped_by_project: { type: 'boolean' },
    show_hidden_by_show_on: { type: 'boolean' },
    sort_key: { type: 'string' },
    sort_direction: { type: 'string', enum: ['asc', 'desc'] },
    filter_mode: { type: 'string', enum: ['and', 'or'] },
    date_created: { type: 'string' },
    order: { type: 'number' },
  },
  required: ['id', 'name', 'icon', 'color', 'context_ids', 'show_status', 'is_grouped_by_project', 'show_hidden_by_show_on', 'sort_key', 'sort_direction', 'date_created', 'order'],
} as const;
export const savedViewSchemaTyped = toTypedRxJsonSchema(savedViewSchemaLiteral);
export type SavedViewDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof savedViewSchemaTyped>;

export const DatabaseCollections = {
  tasks: { schema: taskSchemaLiteral },
  urgencies: { schema: urgencySchemaLiteral },
  projects: { schema: projectSchemaLiteral },
  persons: { schema: personSchemaLiteral },
  contexts: { schema: contextSchemaLiteral },
  tags: { schema: tagSchemaLiteral },
  saved_views: { schema: savedViewSchemaLiteral },
};
