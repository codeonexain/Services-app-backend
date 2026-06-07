import * as admin from 'firebase-admin';

export interface FCMNotificationPayload {
  title: string;
  body: string;
  data?: { [key: string]: string };
}

export interface FCMNotificationOptions {
  sound?: string;
  badge?: number;
  clickAction?: string;
  priority?: 'normal' | 'high';
}

export interface FCMSendResult {
  success: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
}

export class FCMService {
  private static instance: FCMService;
  private app: admin.app.App | null = null;

  private constructor() {
    this.initializeFirebase();
  }

  public static getInstance(): FCMService {
    if (!FCMService.instance) {
      FCMService.instance = new FCMService();
    }
    return FCMService.instance;
  }

  private initializeFirebase() {
    try {
      // Initialize Firebase Admin SDK with Hojaega project credentials
      const projectId = 'hojaega-9ad63';
      const storageBucket = 'hojaega-9ad63.firebasestorage.app';
      
      // Option 1: Use environment variable with service account key JSON
      if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
        this.app = admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
          projectId: projectId,
          storageBucket: storageBucket
        });
        console.log('Firebase Admin SDK initialized with service account key');
      }
      // Option 2: Use service account key file
      else if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
        this.app = admin.initializeApp({
          credential: admin.credential.cert(process.env.FIREBASE_SERVICE_ACCOUNT_PATH),
          projectId: projectId,
          storageBucket: storageBucket
        });
        console.log('Firebase Admin SDK initialized with service account file');
      }
      // Option 3: Use default credentials (for production with proper IAM roles)
      else {
        this.app = admin.initializeApp({
          projectId: projectId,
          storageBucket: storageBucket
        });
        console.log('Firebase Admin SDK initialized with default credentials');
      }
    } catch (error) {
      console.error('Error initializing Firebase Admin SDK:', error);
      console.warn('FCM push notifications will not work without proper Firebase setup');
    }
  }

  /**
   * Send push notification to a single device
   */
  async sendToDevice(
    token: string,
    payload: FCMNotificationPayload,
    options?: FCMNotificationOptions
  ): Promise<boolean> {
    const result = await this.sendToDeviceWithResult(token, payload, options);
    return result.success;
  }

  async sendToDeviceWithResult(
    token: string,
    payload: FCMNotificationPayload,
    options?: FCMNotificationOptions
  ): Promise<FCMSendResult> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return {
        success: false,
        errorCode: 'messaging/app-not-initialized',
        errorMessage: 'Firebase Admin SDK not initialized'
      };
    }

    try {
      const message: admin.messaging.Message = {
        token,
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: payload.data || {},
        android: {
          priority: options?.priority || 'high',
          notification: {
            sound: options?.sound || 'default',
            ...(options?.clickAction && { clickAction: options.clickAction }),
          },
        },
        apns: {
          headers: {
            'apns-priority': options?.priority === 'high' ? '10' : '5',
          },
          payload: {
            aps: {
              sound: options?.sound || 'default',
              ...(options?.badge !== undefined && { badge: options.badge }),
            },
          },
        },
      };

      const messageId = await admin.messaging().send(message);
      console.log('Successfully sent message:', messageId);
      return {
        success: true,
        messageId
      };
    } catch (error: unknown) {
      const firebaseError = error as { code?: string; message?: string };
      console.error('Error sending FCM message:', error);
      return {
        success: false,
        ...(firebaseError?.code ? { errorCode: firebaseError.code } : {}),
        ...(firebaseError?.message ? { errorMessage: firebaseError.message } : {})
      };
    }
  }

  
  async sendToMultipleDevices(
    tokens: string[],
    payload: FCMNotificationPayload,
    options?: FCMNotificationOptions
  ): Promise<{ successCount: number; failureCount: number }> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return { successCount: 0, failureCount: tokens.length };
    }

    try {
      const message: admin.messaging.MulticastMessage = {
        tokens,
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: payload.data || {},
        android: {
          priority: options?.priority || 'high',
          notification: {
            sound: options?.sound || 'default',
            ...(options?.clickAction && { clickAction: options.clickAction }),
          },
        },
        apns: {
          headers: {
            'apns-priority': options?.priority === 'high' ? '10' : '5',
          },
          payload: {
            aps: {
              sound: options?.sound || 'default',
              ...(options?.badge !== undefined && { badge: options.badge }),
            },
          },
        },
      };

      const response = await admin.messaging().sendEachForMulticast(message);
      console.log(`Successfully sent ${response.successCount} messages, ${response.failureCount} failed`);
      
      return {
        successCount: response.successCount,
        failureCount: response.failureCount
      };
    } catch (error) {
      console.error('Error sending FCM multicast message:', error);
      return { successCount: 0, failureCount: tokens.length };
    }
  }

  /**
   * Send push notification to a topic
   */
  async sendToTopic(
    topic: string,
    payload: FCMNotificationPayload,
    options?: FCMNotificationOptions
  ): Promise<boolean> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return false;
    }

    try {
      const message: admin.messaging.Message = {
        topic,
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: payload.data || {},
        android: {
          priority: options?.priority || 'high',
          notification: {
            sound: options?.sound || 'default',
            ...(options?.clickAction && { clickAction: options.clickAction }),
          },
        },
        apns: {
          headers: {
            'apns-priority': options?.priority === 'high' ? '10' : '5',
          },
          payload: {
            aps: {
              sound: options?.sound || 'default',
              ...(options?.badge !== undefined && { badge: options.badge }),
            },
          },
        },
      };

      const response = await admin.messaging().send(message);
      console.log('Successfully sent message to topic:', response);
      return true;
    } catch (error) {
      console.error('Error sending FCM message to topic:', error);
      return false;
    }
  }

  /**
   * Validate FCM token
   */
  async validateToken(token: string): Promise<boolean> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return false;
    }

    try {
      // Try to send a test message to validate the token
      const message: admin.messaging.Message = {
        token,
        data: {
          test: 'validation'
        }
      };

      await admin.messaging().send(message, true); // dry run
      return true;
    } catch (error) {
      console.error('FCM token validation failed:', error);
      return false;
    }
  }

  /**
   * Subscribe device to topic
   */
  async subscribeToTopic(tokens: string[], topic: string): Promise<boolean> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return false;
    }

    try {
      const response = await admin.messaging().subscribeToTopic(tokens, topic);
      console.log(`Successfully subscribed ${response.successCount} tokens to topic ${topic}`);
      return response.successCount > 0;
    } catch (error) {
      console.error('Error subscribing to topic:', error);
      return false;
    }
  }

  /**
   * Unsubscribe device from topic
   */
  async unsubscribeFromTopic(tokens: string[], topic: string): Promise<boolean> {
    if (!this.app) {
      console.error('Firebase Admin SDK not initialized');
      return false;
    }

    try {
      const response = await admin.messaging().unsubscribeFromTopic(tokens, topic);
      console.log(`Successfully unsubscribed ${response.successCount} tokens from topic ${topic}`);
      return response.successCount > 0;
    } catch (error) {
      console.error('Error unsubscribing from topic:', error);
      return false;
    }
  }
}

export const fcmService = FCMService.getInstance();
export default fcmService;
