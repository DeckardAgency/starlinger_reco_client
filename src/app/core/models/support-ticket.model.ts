export interface SupportTicket {
  '@id': string;
  '@type': string;
  id: number;
  subject: string;
  message: string;
  orderId?: number;
  urgency: 'low' | 'medium' | 'high';
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  attachment?: {
    '@id': string;
    '@type': string;
    id: number;
    filename: string;
    mimeType: string;
    filePath: string;
    createdAt: string;
    updatedAt: string;
  };
  user?: {
    '@id': string;
    '@type': string;
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    phoneNumber?: string;
    roles: string[];
    createdAt: string;
    updatedAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketsResponse {
  '@context': string;
  '@id': string;
  '@type': string;
  'totalItems': number;
  'member': SupportTicket[];
  'view'?: {
    '@id': string;
    '@type': string;
    'first'?: string;
    'last'?: string;
    'previous'?: string;
    'next'?: string;
  };
}

export interface TransformedSupportTicketsResponse {
  tickets: SupportTicket[];
  totalTickets: number;
  pagination: {
    first?: string;
    last?: string;
    next?: string;
    previous?: string;
  };
  currentPage: number;
  totalPages: number;
}

/** Field messages of the ticket form; `form` holds what belongs to no single field. */
export interface SupportTicketFormErrors {
  subject?: string;
  message?: string;
  urgency?: string;
  form?: string;
}

// Same limits as the API (SupportTicket entity), so most mistakes are caught before the request.
const SUBJECT_MIN = 3;
const SUBJECT_MAX = 255;
const MESSAGE_MIN = 10;

/** Client-side check of the required ticket fields; an empty result means valid. */
export function validateSupportTicket(form: { subject: string; message: string }): SupportTicketFormErrors {
  const errors: SupportTicketFormErrors = {};
  const subject = form.subject.trim();
  const message = form.message.trim();

  if (!subject) {
    errors.subject = 'Subject is required';
  } else if (subject.length < SUBJECT_MIN || subject.length > SUBJECT_MAX) {
    errors.subject = `Subject must be between ${SUBJECT_MIN} and ${SUBJECT_MAX} characters long`;
  }
  if (!message) {
    errors.message = 'Message is required';
  } else if (message.length < MESSAGE_MIN) {
    errors.message = `Message must be at least ${MESSAGE_MIN} characters long`;
  }
  return errors;
}

/**
 * Messages of a rejected ticket. A 422 lists one violation per field
 * (`violations[].propertyPath` and `.message`); anything else becomes a form message.
 */
export function supportTicketErrorsFrom(error: unknown): SupportTicketFormErrors {
  const body = (error as { error?: { violations?: { propertyPath?: string; message?: string }[]; detail?: string } } | null)?.error;
  const errors: SupportTicketFormErrors = {};
  const other: string[] = [];

  for (const violation of body?.violations ?? []) {
    const field = violation.propertyPath;
    const message = violation.message ?? '';
    if (field === 'subject' || field === 'message' || field === 'urgency') {
      errors[field] ??= message;
    } else if (message) {
      other.push(message);
    }
  }
  if (other.length > 0) {
    errors.form = other.join(' ');
  } else if (Object.keys(errors).length === 0) {
    errors.form = (error as { status?: number } | null)?.status === 422 && body?.detail
      ? body.detail
      : 'The ticket could not be created. Please try again.';
  }
  return errors;
}
