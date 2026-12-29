import { z } from 'zod';

export const TICKET_STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'];
export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'critical'];
export const USER_ROLES = ['user', 'agent', 'admin'];
export const TAG_COLORS = ['slate', 'red', 'rose', 'orange', 'amber', 'emerald', 'blue', 'indigo', 'purple'];

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Nieprawidłowy adres e-mail.').max(150),
  fullName: z.string().trim().min(2, 'Imię i nazwisko musi mieć min. 2 znaki.').max(100),
  password: z.string().min(10, 'Hasło musi mieć min. 10 znaków.').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Nieprawidłowy adres e-mail.').max(150),
  password: z.string().min(1, 'Hasło jest wymagane.').max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Obecne hasło jest wymagane.').max(128),
  newPassword: z.string().min(10, 'Nowe hasło musi mieć min. 10 znaków.').max(128),
});

export const createTicketSchema = z.object({
  title: z.string().trim().min(4, 'Temat musi mieć co najmniej 4 znaki.').max(180),
  description: z.string().trim().min(10, 'Opis musi mieć co najmniej 10 znaków.').max(5000),
  categoryId: z.coerce.number().int().positive(),
  priority: z.enum(TICKET_PRIORITIES).default('medium'),
  tagIds: z.array(z.coerce.number().int().positive()).max(10).optional().default([]),
});

export const updateTicketSchema = z.object({
  title: z.string().trim().min(4).max(180).optional(),
  description: z.string().trim().min(10).max(5000).optional(),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  assignedTo: z.coerce.number().int().positive().nullable().optional(),
});

export const bulkUpdateTicketsSchema = z.object({
  ticketIds: z.array(z.coerce.number().int().positive()).min(1).max(50),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  assignedTo: z.coerce.number().int().positive().nullable().optional(),
});

export const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Treść komentarza nie może być pusta.').max(4000),
  isInternal: z.boolean().optional().default(false),
});

export const createTagSchema = z.object({
  name: z.string().trim().min(2, 'Nazwa tagu musi mieć min. 2 znaki.').max(30),
  color: z.enum(TAG_COLORS).default('indigo'),
});

export const createWorklogSchema = z.object({
  minutes: z.coerce.number().int().min(1, 'Minimalny czas to 1 minuta.').max(1440, 'Maksymalny wpis to 1440 minut (24h).'),
  note: z.string().trim().max(400).optional().default(''),
});

export const createChecklistItemSchema = z.object({
  title: z.string().trim().min(2, 'Treść zadania musi mieć min. 2 znaki.').max(200),
});

export const updateChecklistItemSchema = z.object({
  isDone: z.boolean(),
});

export const createRatingSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional().default(''),
});

export const createMacroSchema = z.object({
  title: z.string().trim().min(2, 'Tytuł szablonu jest wymagany.').max(100),
  shortcut: z
    .string()
    .trim()
    .regex(/^\/[a-z0-9_-]{2,24}$/i, 'Skrót musi zaczynać się od / i zawierać 2-24 znaki (np. /powitanie).'),
  body: z.string().trim().min(5, 'Treść szablonu jest wymagana.').max(4000),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
});

export const createKbArticleSchema = z.object({
  title: z.string().trim().min(4, 'Tytuł musi mieć min. 4 znaki.').max(180),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  content: z.string().trim().min(10, 'Treść musi mieć min. 10 znaków.').max(15000),
  published: z.boolean().optional().default(true),
});

// partial() keeps the default, so without this override editing a draft would publish it
export const updateKbArticleSchema = createKbArticleSchema.partial().extend({ published: z.boolean().optional() });

export const adminCreateUserSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(150),
  fullName: z.string().trim().min(2).max(100),
  password: z.string().min(10).max(128),
  role: z.enum(USER_ROLES),
});

export const adminUpdateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
  unlock: z.boolean().optional(),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().default(''),
});

export function parseBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    return {
      ok: false,
      error: firstIssue?.message || 'Nieprawidłowe dane wejściowe.',
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  }
  return { ok: true, data: result.data };
}
