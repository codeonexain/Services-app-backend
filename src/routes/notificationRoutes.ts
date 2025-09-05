import { Router, Request, Response } from 'express';
import { NotificationService } from '../services/notification.service';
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
router.get('/notifications', initializeServices, async (req: Request, res: Response) => {
  try {
    const { userId, userType } = req.query;

    if (!userId || !userType) {
      return res.status(400).json({
        success: false,
        message: 'userId and userType are required'
      });
    }

    if (!['service_provider', 'consumer'].includes(userType as string)) {
      return res.status(400).json({
        success: false,
        message: 'userType must be either "service_provider" or "consumer"'
      });
    }

    const userIdNum = parseInt(userId as string);
    if (isNaN(userIdNum)) {
      return res.status(400).json({
        success: false,
        message: 'userId must be a valid number'
      });
    }

    const notifications = await notificationService.getUserNotifications(
      userIdNum,
      userType as 'service_provider' | 'consumer'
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
router.delete('/notifications/:id', initializeServices, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { userId, userType } = req.body;

    if (!id || !userId || !userType) {
      return res.status(400).json({
        success: false,
        message: 'id, userId, and userType are required'
      });
    }

    if (!['service_provider', 'consumer'].includes(userType)) {
      return res.status(400).json({
        success: false,
        message: 'userType must be either "service_provider" or "consumer"'
      });
    }

    const notificationId = parseInt(id);
    const userIdNum = parseInt(userId);
    
    if (isNaN(notificationId) || isNaN(userIdNum)) {
      return res.status(400).json({
        success: false,
        message: 'id and userId must be valid numbers'
      });
    }

    const success = await notificationService.deleteNotification(
      notificationId,
      userIdNum,
      userType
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
router.post('/notifications/create', initializeServices, async (req: Request, res: Response) => {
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
