import { Router, Request, Response } from 'express';
import { NotificationService } from '../services/notification.service';
import { isProductionEnv } from '../utils/env';
import { requireAuth } from '../middleware/auth';
import { adminAuth } from '../middleware/adminAuth';
import { SocketService } from '../services/socket.service';

const router = Router();

// Initialize notification service (will be set by main app)
let notificationService: NotificationService;

// Middleware to initialize services
const initializeServices = (req: Request, res: Response, next: any) => {
  if (!notificationService) {
    return res.status(500).json({ error: 'Notification service not initialized' });
  }
  next();
};

// Initialize notification service function (called from main app)
export const initializeNotificationServices = (notifService: NotificationService) => {
  notificationService = notifService;
};

// Get notifications for a user
router.get('/notifications', requireAuth, initializeServices, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    if (auth.type === 'support_agent') {
      return res.status(400).json({ success: false, message: 'Not applicable to support agents' });
    }
    const notifications = await notificationService.getUserNotifications(
      auth.sub,
      auth.type,
    );

    res.json({
      success: true,
      data: notifications,
      count: notifications.length,
      message: 'Notifications retrieved successfully'
    });
  } catch (error) {
    console.error('Error getting notifications:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});









// Delete notification
router.delete('/notifications/:id', requireAuth, initializeServices, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const auth = req.auth!;

    if (!id) {
      return res.status(400).json({ success: false, message: 'id is required' });
    }

    const notificationId = parseInt(id);
    if (isNaN(notificationId)) {
      return res.status(400).json({ success: false, message: 'id must be a valid number' });
    }
    if (auth.type === 'support_agent') {
      return res.status(400).json({ success: false, message: 'Not applicable to support agents' });
    }

    const success = await notificationService.deleteNotification(
      notificationId,
      auth.sub,
      auth.type,
    );

    if (success) {
      res.json({
        success: true,
        message: 'Notification deleted'
      });
    } else {
      res.status(404).json({
        success: false,
        message: 'Notification not found'
      });
    }
  } catch (error) {
    console.error('Error deleting notification:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Debug endpoint to check all notifications
router.get('/notifications/debug', initializeServices, async (req: Request, res: Response) => {
  if (isProductionEnv() || process.env.ENABLE_DEBUG_ROUTES !== 'true') {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  try {
    const allNotifications = await notificationService.getAllNotifications();
    
    res.json({
      success: true,
      data: allNotifications,
      count: allNotifications.length,
      message: 'All notifications retrieved for debugging'
    });
  } catch (error) {
    console.error('Error getting all notifications:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Create custom notification (admin/system use)
router.post('/notifications/create', adminAuth, initializeServices, async (req: Request, res: Response) => {
  try {
    const { recipientId, recipientType, title, message } = req.body;

    if (!recipientId || !recipientType || !title || !message) {
      return res.status(400).json({
        success: false,
        message: 'recipientId, recipientType, title, and message are required'
      });
    }

    if (!['service_provider', 'consumer'].includes(recipientType)) {
      return res.status(400).json({
        success: false,
        message: 'recipientType must be either "service_provider" or "consumer"'
      });
    }

    const notification = await notificationService.createNotification({
      recipientId: parseInt(recipientId),
      recipientType,
      type: 'SYSTEM_ANNOUNCEMENT', // Default type
      title,
      message,
      data: {}
    });

    res.status(201).json({
      success: true,
      data: notification,
      message: 'Notification created successfully'
    });
  } catch (error) {
    console.error('Error creating notification:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export { router as notificationRoutes };
