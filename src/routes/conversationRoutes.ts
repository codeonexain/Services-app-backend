import express, { Router, Request, Response } from 'express';
import { MessagingService } from '../services/messaging.service';
import { SocketService } from '../services/socket.service';
import { prismaService } from '../services/prisma.service';
import { requireAuth } from '../middleware/auth';
import { chatApiLimiter } from '../middleware/rateLimiters';
import { getConversationIfParticipant } from '../utils/conversationAccess';

const router = Router();
router.use(chatApiLimiter);

let messagingService: MessagingService;
let socketService: SocketService;

const initializeServices = (req: Request, res: Response, next: express.NextFunction) => {
  if (!messagingService || !socketService) {
    return res.status(500).json({ error: 'Services not initialized' });
  }
  next();
};

export const initializeConversationServices = (msgService: MessagingService, sockService: SocketService) => {
  messagingService = msgService;
  socketService = sockService;
};

// Only JWT-protect routes owned by this router. Other /api/* paths (e.g. /api/admin)
// must fall through via next('router') so they reach their own routers.
const conversationAuthPaths = [
  /^\/conversation(?:\/|$)/,
  /^\/message(?:\/|$)/,
  /^\/messages(?:\/|$)/,
  /^\/presence\//,
];

router.use((req, res, next) => {
  const isConversationRoute = conversationAuthPaths.some((pattern) =>
    pattern.test(req.path)
  );
  if (!isConversationRoute) {
    return next('router');
  }
  requireAuth(req, res, next);
});

router.post('/conversation', initializeServices, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;

    // Support conversations: any consumer or service provider can open one
    // with staff; there's no serviceProviderId to supply.
    if (req.body?.type === 'support') {
      if (auth.type !== 'consumer' && auth.type !== 'service_provider') {
        return res.status(403).json({ error: 'Only consumers and service providers can contact support' });
      }
      const conversation = await messagingService.getOrCreateSupportConversation(auth.sub, auth.type);
      return res.status(201).json({ success: true, conversation });
    }

    const { serviceProviderId, consumerId } = req.body;

    if (!serviceProviderId || !consumerId) {
      return res.status(400).json({ error: 'serviceProviderId and consumerId are required' });
    }

    if (typeof serviceProviderId !== 'number' || typeof consumerId !== 'number') {
      return res.status(400).json({
        error: 'serviceProviderId and consumerId must be numbers',
      });
    }

    const isConsumerInitiator = auth.type === 'consumer' && auth.sub === consumerId;
    const isProviderInitiator = auth.type === 'service_provider' && auth.sub === serviceProviderId;
    if (!isConsumerInitiator && !isProviderInitiator) {
      return res.status(403).json({ error: 'You can only create conversations you participate in' });
    }
    // Narrowed by the check above: only consumer/service_provider can reach here.
    const initiatorType = auth.type as 'consumer' | 'service_provider';

    const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findUnique({
      where: { id: serviceProviderId },
    });
    if (!serviceProvider) {
      return res.status(404).json({ error: `Service provider with ID ${serviceProviderId} not found` });
    }

    const consumer = await prismaService.getPrismaClient().consumer.findUnique({
      where: { id: consumerId },
    });
    if (!consumer) {
      return res.status(404).json({ error: `Consumer with ID ${consumerId} not found` });
    }

    const conversation = await messagingService.createConversation({
      serviceProviderId,
      consumerId,
      initiatedBy: { type: initiatorType, id: auth.sub },
    });

    res.status(201).json({ success: true, conversation });
  } catch (error: any) {
    console.error('Error creating conversation:', error);
    res.status(500).json({ error: error.message || 'Failed to create conversation' });
  }
});

router.get('/conversation', initializeServices, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    const {
      id,
      includeMessages,
      page = 1,
      limit = 50,
    } = req.query;

    if (id) {
      const conversationId = parseInt(id as string);
      if (isNaN(conversationId)) {
        return res.status(400).json({ error: 'Conversation ID must be a valid number' });
      }

      const access = await getConversationIfParticipant(conversationId, auth);
      if (!access.ok) {
        return res.status(access.status).json({ error: access.message });
      }

      const conversation = await prismaService.getPrismaClient().conversation.findUnique({
        where: { id: conversationId },
        include: {
          serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
          consumer: { select: { id: true, name: true, city: true } },
          ...(includeMessages === 'true' && {
            messages: {
              orderBy: { createdAt: 'desc' },
              take: parseInt(limit as string) || 50,
              skip: (parseInt(page as string) - 1) * (parseInt(limit as string) || 50),
              select: {
                id: true,
                conversationId: true,
                senderId: true,
                senderType: true,
                content: true,
                isRead: true,
                createdAt: true,
              },
            },
          }),
        },
      });

      let messageStats = null;
      if (includeMessages === 'true') {
        const totalMessages = await prismaService.getPrismaClient().message.count({
          where: { conversationId },
        });
        messageStats = {
          totalMessages,
          page: parseInt(page as string) || 1,
          limit: parseInt(limit as string) || 50,
          pages: Math.ceil(totalMessages / (parseInt(limit as string) || 50)),
        };
      }

      return res.json({
        success: true,
        conversation,
        ...(messageStats && { pagination: messageStats }),
      });
    }

    const userIdNum = auth.sub;

    if (auth.type === 'support_agent') {
      const conversations = await messagingService.getUserConversations(userIdNum, 'support_agent');
      return res.json({ success: true, conversations });
    }

    const conversations =
      auth.type === 'service_provider'
        ? await prismaService.getPrismaClient().conversation.findMany({
            where: { serviceProviderId: userIdNum },
            include: {
              serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
              consumer: { select: { id: true, name: true, city: true } },
              ...(includeMessages === 'true' && {
                messages: { orderBy: { createdAt: 'desc' }, take: 1 },
              }),
            },
            orderBy: { lastMessageAt: 'desc' },
          })
        : await prismaService.getPrismaClient().conversation.findMany({
            where: { consumerId: userIdNum },
            include: {
              serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
              consumer: { select: { id: true, name: true, city: true } },
              ...(includeMessages === 'true' && {
                messages: { orderBy: { createdAt: 'desc' }, take: 1 },
              }),
            },
            orderBy: { lastMessageAt: 'desc' },
          });

    return res.json({ success: true, conversations });
  } catch (error: any) {
    console.error('Error in universal GET API:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch data' });
  }
});

router.put('/conversation/:id/status', initializeServices, async (req: Request, res: Response) => {
  try {
    const conversationId = parseInt(req.params.id ?? '', 10);
    const { status } = req.body;

    if (isNaN(conversationId)) {
      return res.status(400).json({ error: 'Conversation ID must be a valid number' });
    }

    const access = await getConversationIfParticipant(conversationId, req.auth!);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    if (!['ACTIVE', 'COMPLETED', 'CANCELLED'].includes(status)) {
      return res.status(400).json({ error: 'Status must be ACTIVE, COMPLETED, or CANCELLED' });
    }

    const conversation = await prismaService.getPrismaClient().conversation.update({
      where: { id: conversationId },
      data: { status },
      include: {
        serviceProvider: { select: { id: true, name: true, city: true, skillset: true, profilePicPath: true } },
        consumer: { select: { id: true, name: true, city: true } },
      },
    });

    res.json({ success: true, conversation });
  } catch (error: any) {
    console.error('Error updating conversation status:', error);
    res.status(500).json({ error: error.message || 'Failed to update conversation status' });
  }
});

router.post('/message', initializeServices, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    const { id, content, replyToMessageId: rawReplyToMessageId, metadata } = req.body;
    const replyToMessageId =
      rawReplyToMessageId != null && rawReplyToMessageId !== ''
        ? Number(rawReplyToMessageId)
        : undefined;

    if (!id || !content) {
      return res.status(400).json({ error: 'id (conversation ID) and content are required' });
    }

    if (typeof id !== 'number') {
      return res.status(400).json({ error: 'id must be a number' });
    }

    const access = await getConversationIfParticipant(id, auth);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    const senderType = auth.type;
    const senderId = auth.sub;

    const message = await messagingService.sendMessage({
      conversationId: id,
      senderId,
      senderType,
      messageType: 'GENERAL',
      content,
      metadata:
        metadata != null && typeof metadata === 'object' && !Array.isArray(metadata)
          ? metadata
          : {},
      ...(replyToMessageId != null &&
        !Number.isNaN(replyToMessageId) && { replyToMessageId }),
    });

    res.status(201).json({ success: true, message });
  } catch (error: any) {
    console.error('Error sending message:', error);
    res.status(500).json({ error: error.message || 'Failed to send message' });
  }
});

router.get('/messages', initializeServices, async (req: Request, res: Response) => {
  try {
    const { id } = req.query;

    if (!id || typeof id !== 'string') {
      return res.status(400).json({ error: 'id (conversation ID) query param is required' });
    }

    const conversationId = parseInt(id);
    if (isNaN(conversationId)) {
      return res.status(400).json({ error: 'id must be a valid number' });
    }

    const access = await getConversationIfParticipant(conversationId, req.auth!);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    const auth = req.auth!;
    const limit = Math.min(parseInt((req.query.limit as string) || '50', 10) || 50, 100);
    const beforeIdRaw = req.query.beforeId as string | undefined;
    const beforeId =
      beforeIdRaw !== undefined && beforeIdRaw !== ''
        ? parseInt(beforeIdRaw, 10)
        : undefined;

    if (beforeIdRaw !== undefined && beforeIdRaw !== '' && isNaN(beforeId!)) {
      return res.status(400).json({ error: 'beforeId must be a valid number' });
    }

    const result = await messagingService.getConversationMessages(
      conversationId,
      auth.sub,
      auth.type,
      limit,
      beforeId
    );

    return res.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Error fetching messages:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch messages' });
  }
});

router.put('/message/:id', initializeServices, async (req: Request, res: Response) => {
  try {
    const messageId = parseInt(req.params.id ?? '', 10);
    const auth = req.auth!;
    const { content } = req.body;

    if (isNaN(messageId)) {
      return res.status(400).json({ error: 'Message ID must be a valid number' });
    }
    if (!content || typeof content !== 'string') {
      return res.status(400).json({ error: 'content is required' });
    }

    const message = await prismaService.getPrismaClient().message.findUnique({
      where: { id: messageId },
      select: { conversationId: true },
    });
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const access = await getConversationIfParticipant(message.conversationId, auth);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    const updated = await messagingService.editMessage(
      messageId,
      auth.sub,
      auth.type,
      content
    );

    res.json({ success: true, message: updated });
  } catch (error: any) {
    console.error('Error editing message:', error);
    res.status(400).json({ error: error.message || 'Failed to edit message' });
  }
});

router.delete('/message/:id', initializeServices, async (req: Request, res: Response) => {
  try {
    const messageId = parseInt(req.params.id ?? '', 10);
    const auth = req.auth!;
    const scope = (req.query.scope as string) === 'for_all' ? 'for_all' : 'for_me';

    if (isNaN(messageId)) {
      return res.status(400).json({ error: 'Message ID must be a valid number' });
    }

    const message = await prismaService.getPrismaClient().message.findUnique({
      where: { id: messageId },
      select: { conversationId: true },
    });
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const access = await getConversationIfParticipant(message.conversationId, auth);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    const result = await messagingService.deleteMessage(
      messageId,
      auth.sub,
      auth.type,
      scope
    );

    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('Error deleting message:', error);
    res.status(400).json({ error: error.message || 'Failed to delete message' });
  }
});

router.put('/conversation/:id/read', initializeServices, async (req: Request, res: Response) => {
  try {
    const conversationId = parseInt(req.params.id ?? '', 10);
    const auth = req.auth!;

    if (isNaN(conversationId)) {
      return res.status(400).json({ error: 'Conversation ID must be a valid number' });
    }

    const access = await getConversationIfParticipant(conversationId, auth);
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message });
    }

    const result = await messagingService.markMessagesAsRead(
      conversationId,
      auth.sub,
      auth.type
    );

    res.json({
      success: true,
      message: `Marked ${result.count} messages as read`,
      count: result.count,
    });
  } catch (error: any) {
    console.error('Error marking messages as read:', error);
    res.status(500).json({ error: error.message || 'Failed to mark messages as read' });
  }
});

router.get('/presence/:userType/:userId', initializeServices, async (req: Request, res: Response) => {
  try {
    const userType = req.params.userType;
    const userId = parseInt(req.params.userId ?? '', 10);

    if (userType !== 'consumer' && userType !== 'service_provider') {
      return res.status(400).json({ error: 'userType must be consumer or service_provider' });
    }
    if (isNaN(userId)) {
      return res.status(400).json({ error: 'userId must be a valid number' });
    }

    const isOnline = socketService.isUserOnline(userId, userType);
    const lastSeenAt = await socketService.getLastSeenAt(userId, userType);

    return res.json({
      success: true,
      userId,
      userType,
      isOnline,
      lastSeenAt,
    });
  } catch (error: any) {
    console.error('Error fetching user presence:', error);
    return res.status(500).json({ error: error.message || 'Failed to fetch user presence' });
  }
});

export { router as conversationRoutes };
