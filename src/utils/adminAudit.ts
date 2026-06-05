import { Request } from 'express';

export type AdminAuditAction =
  | 'admin.stats'
  | 'admin.list_consumers'
  | 'admin.list_service_providers'
  | 'admin.view_consumer'
  | 'admin.view_service_provider'
  | 'admin.list_uploads'
  | 'admin.view_upload_file'
  | 'admin.list_conversations';

export function logAdminAction(
  action: AdminAuditAction,
  req: Request,
  details?: Record<string, unknown>,
): void {
  const entry = {
    type: 'admin_audit',
    timestamp: new Date().toISOString(),
    action,
    ip: req.ip,
    method: req.method,
    path: req.originalUrl,
    ...details,
  };
  console.log(JSON.stringify(entry));
}
