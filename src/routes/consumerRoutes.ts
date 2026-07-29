import express from 'express';
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';
import { CreateConsumerDto } from '../entities/Consumer';
import { validateForgotPassword } from '../middleware/validation';
import { assertRegistrationOtpVerified } from '../services/registrationOtp.service';
import { sanitizeConsumer } from '../utils/sanitizeResponse';
import { signAccessToken, signRefreshToken } from '../utils/jwt';
import { requireAuth, requireSelfParam, requireUserType } from '../middleware/auth';
import {
  buildLockoutResponse,
  isAccountLocked,
  nextFailedLoginState,
  successfulLoginReset,
} from '../utils/accountLockout';
import { validateContactNo } from '../utils/contactNo';
import { validateEmail } from '../utils/email';
import { logError } from '../utils/logger';
import { forgotPasswordLimiter, signInLimiter } from '../middleware/rateLimiters';
import { recordLoginAttempt } from '../utils/loginAttempt';

const router = express.Router();

// Create consumer
router.post('/consumer-create', async (req, res) => {
  try {
    const { name, city, email: rawEmail, contactNo, pin, fcmToken }: CreateConsumerDto & {
      fcmToken?: string;
    } = req.body;

    if (!name || !city || !rawEmail || !pin) {
      return res.status(400).json({
        error: 'Name, city, email and pin are required',
        message: 'Name, city, email and pin fields must be provided',
      });
    }

    if (name.trim().length === 0) {
      return res.status(400).json({
        error: 'Name cannot be empty',
        message: 'Name must contain valid characters',
      });
    }

    if (city.trim().length === 0) {
      return res.status(400).json({
        error: 'City cannot be empty',
        message: 'City must contain valid characters',
      });
    }

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({
        error: 'Invalid email',
        message: emailCheck.message,
      });
    }
    const email = emailCheck.email;

    let canonicalContactNo: string | null = null;
    if (contactNo !== undefined && contactNo !== null && String(contactNo).trim() !== '') {
      const phoneCheck = validateContactNo(String(contactNo));
      if (!phoneCheck.ok) {
        return res.status(400).json({
          error: 'Invalid contact number format',
          message: phoneCheck.message,
        });
      }
      canonicalContactNo = phoneCheck.canonical;
    }

    const existingConsumer = await prismaService.getPrismaClient().consumer.findFirst({
      where: { email },
    });

    if (existingConsumer) {
      return res.status(400).json({
        error: 'Email already exists',
        message: 'A consumer with this email already exists',
      });
    }

    const otpCheck = await assertRegistrationOtpVerified(email);
    if (!otpCheck.ok) {
      return res.status(403).json({
        error: 'Email not verified',
        message: otpCheck.message,
      });
    }

    if (!/^[0-9]{4}$/.test(pin)) {
      return res.status(400).json({
        error: 'Invalid pin format',
        message: 'Pin must be exactly 4 digits (0-9)',
      });
    }

    const saltRounds = 10;
    const hashedPin = await bcrypt.hash(pin, saltRounds);

    const consumer = await prismaService.getPrismaClient().consumer.create({
      data: {
        name: name.trim(),
        city: city.trim(),
        email,
        contactNo: canonicalContactNo,
        pin: hashedPin,
        ...(fcmToken ? { fcmToken: String(fcmToken) } : {}),
      },
    });

    res.status(201).json({
      success: true,
      message: 'Consumer created successfully',
      data: sanitizeConsumer({
        id: consumer.id,
        name: consumer.name,
        city: consumer.city,
        email: consumer.email,
        contactNo: consumer.contactNo,
        createdAt: consumer.createdAt,
        updatedAt: consumer.updatedAt,
      }),
    });
  } catch (error) {
    console.error('Error creating consumer:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to create consumer. Please try again later.',
    });
  }
});

// Sign in consumer
router.post('/consumer-signin', signInLimiter, async (req, res) => {
  try {
    const { email: rawEmail, pin, fcmToken } = req.body;

    if (!rawEmail || !pin) {
      return res.status(400).json({
        error: 'Email and PIN are required',
        message: 'Both email and pin must be provided',
      });
    }

    const pinString = String(pin);
    if (!/^[0-9]{4}$/.test(pinString)) {
      return res.status(400).json({
        error: 'Invalid pin format',
        message: 'PIN must be exactly 4 digits (0-9)',
      });
    }

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({
        error: 'Invalid email',
        message: emailCheck.message,
      });
    }
    const email = emailCheck.email;

    const consumer = await prismaService.getPrismaClient().consumer.findFirst({
      where: { email },
    });

    if (!consumer) {
      await recordLoginAttempt({
        userType: 'consumer',
        success: false,
        email,
      });
      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Invalid email or PIN',
      });
    }

    if (isAccountLocked(consumer.lockedUntil)) {
      const lockout = buildLockoutResponse(consumer.lockedUntil!);
      return res.status(lockout.status).json(lockout.body);
    }

    const pinMatch = await bcrypt.compare(pinString, consumer.pin);
    if (!pinMatch) {
      const lockState = nextFailedLoginState(consumer.failedLoginAttempts);
      await prismaService.getPrismaClient().consumer.update({
        where: { id: consumer.id },
        data: lockState,
      });
      await recordLoginAttempt({
        userType: 'consumer',
        success: false,
        userId: consumer.id,
        email: consumer.email,
        contactNo: consumer.contactNo,
      });
      if (lockState.lockedUntil) {
        const lockout = buildLockoutResponse(lockState.lockedUntil);
        return res.status(lockout.status).json(lockout.body);
      }
      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Invalid email or PIN',
      });
    }

    await prismaService.getPrismaClient().consumer.update({
      where: { id: consumer.id },
      data: {
        ...(fcmToken ? { fcmToken: String(fcmToken) } : {}),
        lastLoginAt: new Date(),
        ...successfulLoginReset(),
      },
    });
    await recordLoginAttempt({
      userType: 'consumer',
      success: true,
      userId: consumer.id,
      email: consumer.email,
      contactNo: consumer.contactNo,
    });

    const tokenClaims = {
      sub: consumer.id,
      type: 'consumer' as const,
      email: consumer.email,
      ...(consumer.contactNo ? { contactNo: consumer.contactNo } : {}),
    };
    const token = signAccessToken(tokenClaims);
    const refreshToken = signRefreshToken(tokenClaims);

    res.json({
      success: true,
      message: 'Consumer signed in successfully',
      token,
      refreshToken,
      data: sanitizeConsumer({
        id: consumer.id,
        name: consumer.name,
        city: consumer.city,
        email: consumer.email,
        contactNo: consumer.contactNo,
        fcmToken: fcmToken || consumer.fcmToken,
        createdAt: consumer.createdAt,
        updatedAt: consumer.updatedAt,
      }),
    });
  } catch (error) {
    logError('consumer-signin', error, { requestBody: req.body as Record<string, unknown> });
    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to sign in consumer. Please try again later.',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Forgot password - Reset PIN (Unified for both consumers and service providers)
router.post('/forgot-password', forgotPasswordLimiter, validateForgotPassword, async (req, res) => {
  try {
    const { email: rawEmail, newPin, otpCode } = req.body;

    if (!rawEmail || !newPin || !otpCode) {
      return res.status(400).json({
        error: 'Email, new PIN, and OTP code are required',
        message: 'All three fields must be provided: email, newPin, and otpCode',
      });
    }

    if (!/^[0-9]{4}$/.test(newPin)) {
      return res.status(400).json({
        error: 'Invalid PIN format',
        message: 'New PIN must be exactly 4 digits (0-9)',
      });
    }

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({
        error: 'Invalid email',
        message: emailCheck.message,
      });
    }
    const email = emailCheck.email;

    const otpRecord = await prismaService.getPrismaClient().otpCode.findFirst({
      where: {
        email,
        purpose: 'PIN_RESET',
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord) {
      return res.status(404).json({
        error: 'No active OTP found',
        message: 'Please request a new PIN reset OTP',
      });
    }

    if (otpRecord.expiresAt.getTime() < Date.now()) {
      return res.status(400).json({
        error: 'OTP expired',
        message: 'OTP has expired. Please request a new one',
      });
    }

    const isOtpValid = await bcrypt.compare(String(otpCode), otpRecord.codeHash);
    if (!isOtpValid) {
      await prismaService.getPrismaClient().otpCode.update({
        where: { id: otpRecord.id },
        data: { attempts: otpRecord.attempts + 1 },
      });
      return res.status(401).json({
        error: 'Invalid OTP',
        message: 'OTP code is incorrect',
      });
    }

    let consumer = await prismaService.getPrismaClient().consumer.findFirst({
      where: { email },
    });

    let serviceProvider = null;
    if (!consumer) {
      serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
        where: { email },
      });
    }

    if (!consumer && !serviceProvider) {
      return res.status(404).json({
        error: 'User not found',
        message: 'No user found with this email',
      });
    }

    const saltRounds = 10;
    const hashedNewPin = await bcrypt.hash(newPin, saltRounds);

    if (consumer) {
      await prismaService.getPrismaClient().consumer.update({
        where: { id: consumer.id },
        data: { pin: hashedNewPin, ...successfulLoginReset() },
      });
    } else if (serviceProvider) {
      await prismaService.getPrismaClient().serviceProvider.update({
        where: { id: serviceProvider.id },
        data: { pin: hashedNewPin, ...successfulLoginReset() },
      });
    }

    await prismaService.getPrismaClient().otpCode.update({
      where: { id: otpRecord.id },
      data: { consumedAt: new Date() },
    });

    res.json({
      success: true,
      message: 'PIN updated successfully',
      userType: consumer ? 'consumer' : 'serviceProvider',
      email,
    });
  } catch (error) {
    console.error('Error updating PIN:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to update PIN. Please try again later.',
    });
  }
});

// Get conversations for a specific consumer
router.get('/consumer/:id/conversations', requireAuth, requireUserType('consumer'), requireSelfParam('id'), async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'ID parameter is required'
      });
    }

    console.log(`Fetching conversations for consumer ID: ${id}`);

    const consumerId = parseInt(id, 10);

    const conversations = await prismaService.getPrismaClient().conversation.findMany({
      where: { 
        consumerId,
      },
      include: {
        serviceProvider: {
          select: { 
            id: true, 
            name: true, 
            city: true,
            contactNo: true,
            skillset: true,
            profilePicPath: true,
          }
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            senderType: true,
            content: true,
            isRead: true,
            createdAt: true,
            messageType: true,
          },
        }
      },
      orderBy: { lastMessageAt: 'desc' }
    });

    const prisma = prismaService.getPrismaClient();
    const data = await Promise.all(
      conversations.map(async (conversation) => {
        const unreadCount = await prisma.message.count({
          where: {
            conversationId: conversation.id,
            isRead: false,
            senderType: 'service_provider',
          },
        });
        return { ...conversation, unreadCount };
      })
    );

    console.log(`Found ${data.length} conversations for consumer ${id}`);
    
    // Log the first conversation structure for debugging
    if (data.length > 0) {
      console.log('Sample conversation structure:', JSON.stringify(data[0], null, 2));
    }

    res.json({
      success: true,
      data,
      count: data.length,
      message: 'Consumer conversations retrieved successfully'
    });
  } catch (error) {
    console.error('Error fetching consumer conversations:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;


