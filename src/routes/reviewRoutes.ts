import { Router, Request, Response } from 'express';
import { ReviewService } from '../services/review.service';
import { requireAuth, requireUserType } from '../middleware/auth';

const router = Router();
const reviewService = new ReviewService();

router.post('/', requireAuth, requireUserType('consumer'), async (req: Request, res: Response) => {
  const { serviceProviderId, rating, comment } = req.body;
  const consumerId = req.auth!.sub;

  if (!serviceProviderId || !rating || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Invalid review data.' });
  }
  try {
    const canReview = await reviewService.consumerCanReview(
      consumerId,
      Number(serviceProviderId),
    );
    if (!canReview) {
      return res.status(403).json({
        error: 'Not allowed',
        message: 'You can only review a service provider after exchanging messages in chat.',
      });
    }

    const review = await reviewService.createReview({
      serviceProviderId,
      consumerId,
      rating,
      comment,
    });
    res.status(201).json(review);
  } catch (err: any) {
    if (
      (err.code === 'P2002' &&
        Array.isArray(err.meta?.target) &&
        err.meta.target.includes('serviceProviderId') &&
        err.meta.target.includes('consumerId')) ||
      (err.message &&
        err.message.includes('duplicate key value violates unique constraint') &&
        err.message.includes('reviews_serviceProviderId_consumerId_key'))
    ) {
      return res.status(400).json({ error: 'Consumer has already reviewed this provider.' });
    }
    console.error('Review creation error:', err);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

router.get('/provider/:id', async (req: Request, res: Response) => {
  const serviceProviderId = Number(req.params.id);
  try {
    const reviews = await reviewService.getProviderReviews(serviceProviderId);
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reviews.' });
  }
});

router.get('/consumer/:id', requireAuth, requireUserType('consumer'), async (req: Request, res: Response) => {
  const consumerId = Number(req.params.id);
  if (consumerId !== req.auth!.sub) {
    return res.status(403).json({ error: 'You can only view your own reviews.' });
  }
  try {
    const reviews = await reviewService.getConsumerReviews(consumerId);
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reviews.' });
  }
});

router.get('/provider/:id/average', async (req: Request, res: Response) => {
  const serviceProviderId = Number(req.params.id);
  try {
    const avg = await reviewService.getProviderAverageRating(serviceProviderId);
    res.json({ averageRating: avg });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch average rating.' });
  }
});

export default router;
