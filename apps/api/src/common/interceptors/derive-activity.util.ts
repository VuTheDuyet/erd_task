export interface DerivedActivity {
  action: string;
  entityType: string;
  entityId: string | null;
}

const METHOD_TO_ACTION: Record<string, string> = {
  POST: 'CREATE',
  PATCH: 'UPDATE',
  PUT: 'UPDATE',
  DELETE: 'DELETE',
};

const SEGMENT_TO_ENTITY_TYPE: Record<string, string> = {
  companies: 'COMPANY',
  departments: 'DEPARTMENT',
  users: 'USER',
  requests: 'REQUEST',
  messages: 'MESSAGE',
  files: 'FILE',
  auth: 'AUTH_SESSION',
  notifications: 'NOTIFICATION',
};

// A trailing path segment that names a specific sub-action gets a more
// precise `action` than the bare HTTP-method mapping above — e.g.
// POST /requests/:id/submit is still logically a REQUEST update, but
// "SUBMIT" is a lot more useful in an audit trail than "CREATE".
const ACTION_OVERRIDES: Record<string, string> = {
  submit: 'SUBMIT',
  cancel: 'CANCEL',
  close: 'CLOSE',
  claim: 'CLAIM',
  reassign: 'REASSIGN',
  login: 'LOGIN',
  logout: 'LOGOUT',
  refresh: 'REFRESH_TOKEN',
  'forgot-password': 'FORGOT_PASSWORD',
  'reset-password': 'RESET_PASSWORD',
  'mark-all-read': 'MARK_ALL_READ',
  read: 'MARK_READ',
  disable: 'DISABLE',
  enable: 'ENABLE',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Pure: derives {action, entityType, entityId} from an HTTP method + path
// for the global ActivityLogInterceptor. Returns null for methods that
// aren't worth logging (GET — see the Phase 5 plan for why list/view
// requests are excluded) or an empty path.
export function deriveActivity(method: string, path: string): DerivedActivity | null {
  const action = METHOD_TO_ACTION[method.toUpperCase()];
  if (!action) return null;

  const cleanPath = path.split('?')[0]?.replace(/^\/+|\/+$/g, '') ?? '';
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const first = segments[0] as string;
  const entityType = SEGMENT_TO_ENTITY_TYPE[first] ?? first.toUpperCase();
  const entityId = segments.find((s) => UUID_RE.test(s)) ?? null;

  const lastSegment = segments[segments.length - 1] as string;
  const override = UUID_RE.test(lastSegment) ? undefined : ACTION_OVERRIDES[lastSegment];

  return { action: override ?? action, entityType, entityId };
}
