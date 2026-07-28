import { Request } from 'express';

export type AdminAuditAction =
  | 'admin.stats'
  | 'admin.list_consumers'
  | 'admin.list_service_providers'
  | 'admin.view_consumer'
  | 'admin.view_service_provider'
  | 'admin.list_uploads'
  | 'admin.view_upload_file'
  | 'admin.list_conversations'
  | 'admin.view_conversation'
  | 'admin.list_reports'
  | 'admin.analytics_login_trends'
  | 'admin.analytics_last_seen'
  | 'admin.analytics_peak_usage'
  | 'admin.analytics_skill_distribution'
  | 'admin.analytics_user_distribution'
  | 'admin.analytics_growth_trends'
  | 'admin.analytics_error_tracking'
  | 'admin.analytics_file_uploads'
  | 'admin.analytics_overview'
  | 'admin.analytics_login_attempts';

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
