import { Review as PrismaReview } from '@prisma/client';
import { prismaService } from './prisma.service';

export class ReviewService {
  private get prisma() {
    return prismaService.getPrismaClient();
  }

  async consumerCanReview(
    consumerId: number,
    serviceProviderId: number,
  ): Promise<boolean> {
    const conversation = await this.prisma.conversation.findUnique({
      where: {
        serviceProviderId_consumerId: { serviceProviderId, consumerId },
      },
      select: { id: true },
    });
    if (!conversation) {
      return false;
    }
    const messageCount = await this.prisma.message.count({
      where: { conversationId: conversation.id },
    });
    return messageCount > 0;
  }

  async createReview(data: {
    serviceProviderId: number;
    consumerId: number;
    rating: number;
    comment?: string;
  }): Promise<PrismaReview> {
    return this.prisma.review.create({ data });
  }

  async getProviderReviews(serviceProviderId: number): Promise<any[]> {
    return this.prisma.review.findMany({
      where: { serviceProviderId },
      include: {
        consumer: {
          select: {
            id: true,
            name: true,
            city: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getConsumerReviews(consumerId: number): Promise<any[]> {
    return this.prisma.review.findMany({
      where: { consumerId },
      include: {
        serviceProvider: {
          select: {
            id: true,
            name: true,
            city: true,
            skillset: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getProviderAverageRating(serviceProviderId: number): Promise<number | null> {
    const result = await this.prisma.review.aggregate({
      where: { serviceProviderId },
      _avg: { rating: true },
    });
    return result._avg.rating;
  }
}
