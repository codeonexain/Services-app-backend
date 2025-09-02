import { PrismaClient, Review as PrismaReview } from "@prisma/client";

const prisma = new PrismaClient();

export class ReviewService {
  async createReview(data: {
    serviceProviderId: number;
    consumerId: number;
    rating: number;
    comment?: string;
  }): Promise<PrismaReview> {
    return prisma.review.create({ data });
  }

  async getProviderReviews(serviceProviderId: number): Promise<any[]> {
    return prisma.review.findMany({
      where: { serviceProviderId },
      include: {
        consumer: {
          select: {
            id: true,
            name: true,
            city: true
          }
        }
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getConsumerReviews(consumerId: number): Promise<any[]> {
    return prisma.review.findMany({
      where: { consumerId },
      include: {
        serviceProvider: {
          select: {
            id: true,
            name: true,
            city: true,
            skillset: true
          }
        }
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getProviderAverageRating(serviceProviderId: number): Promise<number | null> {
    const result = await prisma.review.aggregate({
      where: { serviceProviderId },
      _avg: { rating: true },
    });
    return result._avg.rating;
  }
}
