import { prismaService } from './prisma.service';
import { NotificationService } from './notification.service';
import { SocketService } from './socket.service';

export class SubscriptionService {
  /**
   * Check and update subscription status for all service providers
   */
  static async checkAndUpdateSubscriptions(): Promise<void> {
    try {
      const currentDate = new Date();
      const threeDaysFromNow = new Date();
      threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);
      
      // Find all active service providers
      const activeProviders = await prismaService.getPrismaClient().serviceProvider.findMany({
        where: { isActive: true }
      });

      const socketService = SocketService.getInstance();
      const notificationService = new NotificationService(socketService);

      for (const provider of activeProviders) {
        // Check if subscription is expiring in 3 days and notification not sent yet
        if (
          provider.subscriptionEndDate && 
          provider.subscriptionEndDate <= threeDaysFromNow &&
          provider.subscriptionEndDate > currentDate &&
          !provider.expiryWarningNotified &&
          provider.status === 1
        ) {
          const daysRemaining = Math.ceil((provider.subscriptionEndDate.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24));
          
          // Send notification about upcoming expiry
          await notificationService.createNotification({
            recipientId: provider.id,
            recipientType: 'service_provider',
            type: 'SUBSCRIPTION_EXPIRED',
            title: 'Subscription Expiring Soon',
            message: `Your subscription will expire in ${daysRemaining} day(s). Please renew to continue using our services.`,
            data: {
              subscriptionEndDate: provider.subscriptionEndDate,
              daysRemaining
            }
          });

          // Mark notification as sent
          await prismaService.getPrismaClient().serviceProvider.update({
            where: { id: provider.id },
            data: { expiryWarningNotified: true }
          });

          console.log(`Expiry warning sent to service provider ID: ${provider.id} - ${provider.name} (${daysRemaining} days remaining)`);
        }

        // Check if subscription has expired
        if (provider.subscriptionEndDate && provider.subscriptionEndDate < currentDate && provider.status !== 0) {
          // Update status to expired and set payment to pending
          await prismaService.getPrismaClient().serviceProvider.update({
            where: { id: provider.id },
            data: { 
              status: 0,
              is_payment: 0  // Set payment to pending after subscription expires
            }
          });
          
          console.log(`Subscription expired for service provider ID: ${provider.id} - ${provider.name}`);
        }
      }
    } catch (error) {
      console.error('Error checking subscriptions:', error);
    }
  }

  /**
   * Renew subscription for a service provider
   */
  static async renewSubscription(providerId: number, months: number = 1, screenshot: string): Promise<boolean> {
    try {
      const provider = await prismaService.getPrismaClient().serviceProvider.findFirst({
        where: { id: providerId, isActive: true }
      });

      if (!provider) {
        return false;
      }

      const newEndDate = new Date();
      newEndDate.setMonth(newEndDate.getMonth() + months);

      await prismaService.getPrismaClient().serviceProvider.update({
        where: { id: providerId },
        data: {
          status: 1,
          is_payment: 1,  // Set payment status to paid after renewal
          expiryWarningNotified: false,  // Reset expiry warning flag for next cycle
          subscriptionStartDate: new Date(),
          subscriptionEndDate: newEndDate
        }
      });

      // If screenshot is provided, create a payment record
      if (screenshot) {
        await prismaService.getPrismaClient().serviceProviderPayment.create({
          data: {
            serviceProviderId: providerId,
            amount: 0, // You might want to get this from the request
            screenshotPath: screenshot
          }
        });
      }

      console.log(`Subscription renewed for service provider ID: ${providerId} until ${newEndDate}`);
      return true;
    } catch (error) {
      console.error('Error renewing subscription:', error);
      return false;
    }
  }

  /**
   * Get subscription status for a service provider
   */
  static async getSubscriptionStatus(providerId: number): Promise<any> {
    try {
      const provider = await prismaService.getPrismaClient().serviceProvider.findFirst({
        where: { id: providerId, isActive: true },
        include: {
          payments: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });

      if (!provider) {
        return null;
      }

      const currentDate = new Date();
      const isExpired = provider.subscriptionEndDate ? provider.subscriptionEndDate < currentDate : false;
      const daysUntilExpiry = provider.subscriptionEndDate ? 
        Math.ceil((provider.subscriptionEndDate.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24)) : 0;

      // Get the latest payment screenshot if available
      const latestPayment = provider.payments[0];
      const screenshot = latestPayment?.screenshotPath || null;

      return {
        providerId: provider.id,
        name: provider.name,
        status: provider.status,
        isExpired,
        daysUntilExpiry: Math.max(0, daysUntilExpiry),
        subscriptionStartDate: provider.subscriptionStartDate,
        subscriptionEndDate: provider.subscriptionEndDate,
        screenshot: screenshot,
        message: isExpired ? 
          'Subscription period ended. Please complete your payment to continue services.' :
          `Subscription active. ${daysUntilExpiry} days remaining.`
      };
    } catch (error) {
      console.error('Error getting subscription status:', error);
      return null;
    }
  }
}
