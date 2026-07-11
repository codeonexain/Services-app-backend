import { Router, Request, Response } from 'express';
import { ReportReason } from '@prisma/client';
import { prismaService } from '../services/prisma.service';
import { requireAuth } from '../middleware/auth';
import { getConversationIfParticipant } from '../utils/conversationAccess';

// User-facing safety endpoints: report another user / message, and block /
// unblock a user. Standalone router (mounted at /api) so it is unaffected by
// the conversationRoutes path-filter gate. Each route uses requireAuth.
const router = Router();
const prisma = prismaService.getPrismaClient();

const VALID_USER_TYPES = ['consumer', 'service_provider'];
const VALID_REASONS: ReportReason[] = ['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'OTHER'];

/** POST /api/report — submit a report against a user (optionally a conversation/message). */
router.post('/report', requireAuth, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    const { reportedId, reportedType, conversationId, messageId, reason, note } =
      req.body as {
        reportedId?: number | string;
        reportedType?: string;
        conversationId?: number | string;
        messageId?: number | string;
        reason?: string;
        note?: string;
      };

    const parsedReportedId = Number(reportedId);
    if (!reportedId || Number.isNaN(parsedReportedId)) {
      return res.status(400).json({ success: false, message: 'reportedId is required' });
    }
    if (!reportedType || !VALID_USER_TYPES.includes(String(reportedType))) {
      return res.status(400).json({
        success: false,
        message: "reportedType must be 'consumer' or 'service_provider'",
      });
    }
    if (!reason || !VALID_REASONS.includes(String(reason) as ReportReason)) {
      return res.status(400).json({
        success: false,
        message: `reason must be one of: ${VALID_REASONS.join(', ')}`,
      });
    }

    // Prevent reporting yourself.
    if (auth.sub === parsedReportedId && auth.type === reportedType) {
      return res.status(400).json({ success: false, message: 'You cannot report yourself' });
    }

    // If a conversation is referenced, the reporter must be a participant.
    let parsedConversationId: number | null = null;
    if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
      parsedConversationId = Number(conversationId);
      if (Number.isNaN(parsedConversationId)) {
        return res.status(400).json({ success: false, message: 'conversationId must be a number' });
      }
      const access = await getConversationIfParticipant(parsedConversationId, auth);
      if (!access.ok) {
        return res.status(access.status).json({ success: false, message: access.message });
      }
    }

    let parsedMessageId: number | null = null;
    if (messageId !== undefined && messageId !== null && messageId !== '') {
      parsedMessageId = Number(messageId);
      if (Number.isNaN(parsedMessageId)) {
        return res.status(400).json({ success: false, message: 'messageId must be a number' });
      }
    }

    const report = await prisma.report.create({
      data: {
        reporterId: auth.sub,
        reporterType: auth.type,
        reportedId: parsedReportedId,
        reportedType: String(reportedType),
        conversationId: parsedConversationId,
        messageId: parsedMessageId,
        reason: String(reason) as ReportReason,
        note: note ? String(note).slice(0, 1000) : null,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Report submitted. Our team will review it.',
      data: { id: report.id },
    });
  } catch (error) {
    console.error('Error submitting report:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

/** POST /api/block — block a user (idempotent). */
router.post('/block', requireAuth, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    const { blockedId, blockedType } = req.body as {
      blockedId?: number | string;
      blockedType?: string;
    };

    const parsedBlockedId = Number(blockedId);
    if (!blockedId || Number.isNaN(parsedBlockedId)) {
      return res.status(400).json({ success: false, message: 'blockedId is required' });
    }
    if (!blockedType || !VALID_USER_TYPES.includes(String(blockedType))) {
      return res.status(400).json({
        success: false,
        message: "blockedType must be 'consumer' or 'service_provider'",
      });
    }
    if (auth.sub === parsedBlockedId && auth.type === blockedType) {
      return res.status(400).json({ success: false, message: 'You cannot block yourself' });
    }

    await prisma.userBlock.upsert({
      where: {
        blockerId_blockerType_blockedId_blockedType: {
          blockerId: auth.sub,
          blockerType: auth.type,
          blockedId: parsedBlockedId,
          blockedType: String(blockedType),
        },
      },
      create: {
        blockerId: auth.sub,
        blockerType: auth.type,
        blockedId: parsedBlockedId,
        blockedType: String(blockedType),
      },
      update: {},
    });

    return res.status(200).json({ success: true, message: 'User blocked' });
  } catch (error) {
    console.error('Error blocking user:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

/** DELETE /api/block — unblock a user. */
router.delete('/block', requireAuth, async (req: Request, res: Response) => {
  try {
    const auth = req.auth!;
    const { blockedId, blockedType } = req.body as {
      blockedId?: number | string;
      blockedType?: string;
    };

    const parsedBlockedId = Number(blockedId);
    if (!blockedId || Number.isNaN(parsedBlockedId)) {
      return res.status(400).json({ success: false, message: 'blockedId is required' });
    }
    if (!blockedType || !VALID_USER_TYPES.includes(String(blockedType))) {
      return res.status(400).json({
        success: false,
        message: "blockedType must be 'consumer' or 'service_provider'",
      });
    }

    await prisma.userBlock.deleteMany({
      where: {
        blockerId: auth.sub,
        blockerType: auth.type,
        blockedId: parsedBlockedId,
        blockedType: String(blockedType),
      },
    });

    return res.status(200).json({ success: true, message: 'User unblocked' });
  } catch (error) {
    console.error('Error unblocking user:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export { router as reportRoutes };
