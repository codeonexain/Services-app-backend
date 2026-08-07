
import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { validateServiceProvider } from '../middleware/validation';
import { prismaService } from '../services/prisma.service';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
// Optional OCR dependency - tesseract.js. Install with: npm i tesseract.js
// We'll require tesseract.js lazily inside the OCR function to avoid CJS/ESM interop issues.
// SMS helper service (TextBee wrapper)
import { SmsService } from '../sms/sms.module';
import { assertRegistrationOtpVerified } from '../services/registrationOtp.service';
import { PAKISTAN_CITIES, mergeCityLists } from '../constants/pakistanCities';
import {
  SERVICE_PROVIDER_SKILLS,
  SKILL_GROUPS,
  normalizeSkill,
} from '../constants/serviceProviderSkills';
import { sanitizeServiceProvider, ProviderAudience } from '../utils/sanitizeResponse';
import { parseBooleanFlag } from '../utils/booleanFlag';
import { isProductionEnv } from '../utils/env';
import { signAccessToken, signRefreshToken } from '../utils/jwt';
import { requireAuth, requireSelfParam, requireUserType } from '../middleware/auth';
import {
  buildLockoutResponse,
  isAccountLocked,
  nextFailedLoginState,
  successfulLoginReset,
} from '../utils/accountLockout';
import { contactNoWhereClause, validateContactNo } from '../utils/contactNo';
import { validateEmail } from '../utils/email';
import { signInLimiter } from '../middleware/rateLimiters';
import {
  cleanupUploadedFiles,
  validateImageFilePath,
} from '../utils/imageUpload';
import { recordLoginAttempt } from '../utils/loginAttempt';

const router = Router();

// Setup multer storage for CNIC uploads
const uploadDir = path.join(__dirname, '..', '..', 'public', 'uploads', 'cnic');
fs.mkdirSync(uploadDir, { recursive: true });
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.jpg';
    const base = `${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    cb(null, `${base}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 3 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return cb(new Error('Invalid file type. Only JPEG, PNG, and WebP images are allowed.'));
    }
    cb(null, true);
  },
});

const registrationUpload = upload.fields([
  { name: 'cnicFront', maxCount: 1 },
  { name: 'cnicBack', maxCount: 1 },
  { name: 'profilePic', maxCount: 1 },
]);

const profilePicUpdateUpload = upload.fields([{ name: 'profilePic', maxCount: 1 }]);

function handleRegistrationUpload(
  req: Request,
  res: Response,
  next: (err?: unknown) => void
) {
  registrationUpload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Each image must be 5 MB or smaller.'
          : err.message;
      return res.status(400).json({ success: false, message });
    }
    const message =
      err instanceof Error
        ? err.message
        : 'Invalid upload. Only JPEG, PNG, and WebP images are allowed.';
    return res.status(400).json({ success: false, message });
  });
}

function handleProfilePicUpdateUpload(
  req: Request,
  res: Response,
  next: (err?: unknown) => void
) {
  profilePicUpdateUpload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Profile picture must be 5 MB or smaller.'
          : err.message;
      return res.status(400).json({ success: false, message });
    }
    const message =
      err instanceof Error
        ? err.message
        : 'Invalid upload. Only JPEG, PNG, and WebP images are allowed.';
    return res.status(400).json({ success: false, message });
  });
}

function sendStoredUploadFile(res: Response, storedPath: string | null | undefined) {
  if (!storedPath) {
    return res.status(404).json({
      success: false,
      message: 'Image not found',
    });
  }

  const filename = path.basename(storedPath);
  const filePath = path.resolve(uploadDir, filename);
  const rootResolved = path.resolve(uploadDir);
  if (!filePath.startsWith(rootResolved)) {
    return res.status(400).json({ success: false, message: 'Invalid file path' });
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ success: false, message: 'Image file not found' });
  }

  return res.sendFile(filePath);
}

// Debug endpoint: accept a single image and return raw OCR text (local use only)
router.post('/debug/ocr', upload.single('image'), async (req: Request, res: Response) => {
  if (isProductionEnv() || process.env.ENABLE_DEBUG_ROUTES !== 'true') {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  try {
    const file = req.file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ success: false, message: 'No image uploaded (field name: image)' });
    }

    const imagePath = path.join(uploadDir, file.filename);

    // Lazy require tesseract
    let tesseract: any = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      tesseract = require('tesseract.js');
    } catch (e) {
      tesseract = null;
    }

    if (!tesseract) {
      return res.status(500).json({ success: false, message: 'tesseract.js not installed on server' });
    }

    let text = '';
    try {
      if (typeof tesseract.recognize === 'function') {
        const result = await tesseract.recognize(imagePath, 'eng');
        text = result?.data?.text || '';
      } else {
        const localCreateWorker = tesseract.createWorker || tesseract.default?.createWorker;
        if (!localCreateWorker) return res.status(500).json({ success: false, message: 'tesseract worker API not available' });
        const worker = localCreateWorker();
        try {
          if (typeof worker.load === 'function') {
            await worker.load();
            await worker.loadLanguage('eng');
            await worker.initialize('eng');
            const { data } = await worker.recognize(imagePath);
            text = data?.text || '';
          } else if (typeof worker.recognize === 'function') {
            const { data } = await worker.recognize(imagePath);
            text = data?.text || '';
          } else {
            return res.status(500).json({ success: false, message: 'worker API not usable' });
          }
        } finally {
          try { if (worker && worker.terminate) await worker.terminate(); } catch (e) {}
        }
      }
    } catch (err) {
      console.error('Debug OCR error:', err);
      return res.status(500).json({ success: false, message: 'OCR failed', error: err instanceof Error ? err.message : String(err) });
    }

    return res.json({ success: true, text });
  } catch (error) {
    console.error('Debug OCR route error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error', error: error instanceof Error ? error.message : String(error) });
  }
});

// Helper function to get service provider with conversation IDs
async function getServiceProviderWithConversations(
  serviceProvider: any,
  audience: ProviderAudience = 'public'
): Promise<Record<string, unknown>> {
  const conversations = await prismaService.getPrismaClient().conversation.findMany({
    where: { serviceProviderId: serviceProvider.id },
    select: { id: true }
  });

  const conversationIds = conversations.map(conv => conv.id);

  return sanitizeServiceProvider(
    {
      ...serviceProvider,
      conversationId: conversationIds,
    },
    audience
  );
}

interface ServiceProviderRequestBody {
  name: string;
  city: string;
  skillset: string;
  email: string;
  contactNo?: string;
  showContactNo?: boolean | string;
  pin?: string; // plain pin from frontend, will be hashed
  description?: string;
  experience?: string;
  fcmToken?: string;
}


interface FilterRequestBody {
  city?: string;
  skillset?: string;
  experience?: string;
  name?: string;
  search?: string; 
}


interface TypedRequest extends Request {
  body: ServiceProviderRequestBody;
}


interface FilterRequest extends Request {
  body: FilterRequestBody;
}

router.get('/sp-list', async (req: Request, res: Response) => {
  try {
    const serviceProviders = await prismaService.getPrismaClient().serviceProvider.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' }
    });

    // Get conversation IDs and reviews for all service providers
    const serviceProvidersWithDetails = await Promise.all(
      serviceProviders.map(async (sp) => {
        const conversations = await prismaService.getPrismaClient().conversation.findMany({
          where: { serviceProviderId: sp.id },
          select: { id: true }
        });
        const conversationIds = conversations.map(conv => conv.id);

        // Get reviews for this provider
        const reviews = await prismaService.getPrismaClient().review.findMany({
          where: { serviceProviderId: sp.id }
        });
        const avgRating = reviews.length > 0 ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) : null;

        // Return skillset as array (pin omitted from public responses)
        return sanitizeServiceProvider({
          ...sp,
          skillset: sp.skillset ? sp.skillset.split(',').map((s: string) => s.trim()).filter((s: string) => s) : [],
          conversationId: conversationIds,
          reviews,
          reviewCount: reviews.length,
          averageRating: avgRating,
        } as Record<string, unknown>);
      })
    );

    res.json({
      success: true,
      data: serviceProvidersWithDetails,
      count: serviceProvidersWithDetails.length,
      message: 'Service providers retrieved successfully'
    });
  } catch (error) {
    console.error('Error fetching service providers:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


router.get('/sp/:id/profile-picture', async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id ?? '', 10);
    if (!id || Number.isNaN(id)) {
      return res.status(400).json({
        success: false,
        message: 'Valid service provider ID is required',
      });
    }

    const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { id, isActive: true },
      select: { profilePicPath: true },
    });

    if (!serviceProvider?.profilePicPath) {
      return res.status(404).json({
        success: false,
        message: 'Profile picture not found',
      });
    }

    const filename = path.basename(serviceProvider.profilePicPath);
    const filePath = path.resolve(uploadDir, filename);
    const rootResolved = path.resolve(uploadDir);
    if (!filePath.startsWith(rootResolved)) {
      return res.status(400).json({ success: false, message: 'Invalid file path' });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Profile picture file not found' });
    }

    return res.sendFile(filePath);
  } catch (error) {
    console.error('Error serving profile picture:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error',
    });
  }
});

router.get(
  '/sp/:id/cnic/:side',
  requireAuth,
  requireUserType('service_provider'),
  requireSelfParam('id'),
  async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id ?? '', 10);
      const side = req.params.side;
      if (!id || Number.isNaN(id)) {
        return res.status(400).json({
          success: false,
          message: 'Valid service provider ID is required',
        });
      }
      if (side !== 'front' && side !== 'back') {
        return res.status(400).json({
          success: false,
          message: 'CNIC side must be front or back',
        });
      }

      const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
        where: { id, isActive: true },
        select: { cnicFrontPath: true, cnicBackPath: true },
      });

      if (!serviceProvider) {
        return res.status(404).json({
          success: false,
          message: 'Service provider not found',
        });
      }

      const storedPath =
        side === 'front' ? serviceProvider.cnicFrontPath : serviceProvider.cnicBackPath;
      return sendStoredUploadFile(res, storedPath);
    } catch (error) {
      console.error('Error serving CNIC image:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal server error',
      });
    }
  }
);

router.get(
  '/sp/:id/my-profile',
  requireAuth,
  requireUserType('service_provider'),
  requireSelfParam('id'),
  async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id ?? '', 10);
      if (!id || Number.isNaN(id)) {
        return res.status(400).json({
          success: false,
          message: 'Valid service provider ID is required',
        });
      }

      const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
        where: { id, isActive: true },
      });

      if (!serviceProvider) {
        return res.status(404).json({
          success: false,
          message: 'Service provider not found',
        });
      }

      const reviews = await prismaService.getPrismaClient().review.findMany({
        where: { serviceProviderId: serviceProvider.id },
      });
      const reviewCount = reviews.length;
      const averageRating =
        reviewCount > 0
          ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
          : null;

      const skillsetRaw = serviceProvider.skillset;
      const payload = sanitizeServiceProvider(
        {
          ...serviceProvider,
          reviewCount,
          averageRating,
          skillset: skillsetRaw
            ? skillsetRaw.split(',').map((s: string) => s.trim()).filter((s: string) => s)
            : [],
        },
        'private'
      );

      return res.json({ success: true, data: payload });
    } catch (error) {
      console.error('Error fetching own service provider profile:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal server error',
      });
    }
  }
);

router.get('/sp-get/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'ID parameter is required'
      });
    }

    const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { id: parseInt(id), isActive: true }
    });
    
    if (!serviceProvider) {
      return res.status(404).json({
        success: false,
        message: 'Service provider not found'
      });
    }

    const reviews = await prismaService.getPrismaClient().review.findMany({
      where: { serviceProviderId: serviceProvider.id },
    });
    const reviewCount = reviews.length;
    const averageRating =
      reviewCount > 0
        ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
        : null;

    // Get service provider with conversation IDs
    let serviceProviderWithConversations: Record<string, unknown> =
      await getServiceProviderWithConversations({
      ...serviceProvider,
      reviewCount,
      averageRating,
    });
    const skillsetRaw = serviceProviderWithConversations.skillset as
      | string
      | string[]
      | undefined;
    const skillsetList = Array.isArray(skillsetRaw)
      ? skillsetRaw
      : skillsetRaw
        ? skillsetRaw.split(',').map((s: string) => s.trim()).filter((s: string) => s)
        : [];
    serviceProviderWithConversations = {
      ...serviceProviderWithConversations,
      skillset: skillsetList,
    };
    res.json({
      success: true,
      data: serviceProviderWithConversations
    });
  } catch (error) {
    console.error('Error fetching service provider:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


// Accept multipart form data with required fields cnicFront, cnicBack, and profilePic
router.post('/sp-create', handleRegistrationUpload, validateServiceProvider, async (req: TypedRequest, res: Response) => {
  try {
  const { name, city, skillset, email: rawEmail, contactNo, showContactNo, pin, description, experience, fcmToken } = req.body;
  // Validated by validateServiceProvider; absent means "show it", the default.
  const showContactNoFlag = parseBooleanFlag(showContactNo) ?? true;
  // Extract uploaded files if present
  const files: any = req.files || {};
  const cnicFrontFile = files['cnicFront'] && files['cnicFront'][0] ? files['cnicFront'][0] : null;
  const cnicBackFile = files['cnicBack'] && files['cnicBack'][0] ? files['cnicBack'][0] : null;
  const profilePicFile = files['profilePic'] && files['profilePic'][0] ? files['profilePic'][0] : null;

  const uploadedFiles = [cnicFrontFile, cnicBackFile, profilePicFile];
  for (const file of uploadedFiles) {
    if (file && !validateImageFilePath(file.path)) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message:
          'One or more uploads are not valid images. Please use JPG, PNG, or WebP photos only.',
      });
    }
  }

  // Enforce CNIC and profile pic uploads as mandatory
  if (!cnicFrontFile || !cnicBackFile) {
    return res.status(400).json({
      success: false,
      message: 'Both CNIC front and CNIC back images are required. Please upload clear images of your CNIC.'
    });
  }

  if (!profilePicFile) {
    return res.status(400).json({
      success: false,
      message: 'Profile picture is required. Please upload a clear photo of yourself.'
    });
  }

  const emailCheck = validateEmail(rawEmail);
  if (!emailCheck.ok) {
    return res.status(400).json({
      success: false,
      message: emailCheck.message,
    });
  }
  const email = emailCheck.email;

  let canonicalContactNo: string | null = null;
  if (contactNo !== undefined && contactNo !== null && String(contactNo).trim() !== '') {
    const phoneCheck = validateContactNo(String(contactNo));
    if (!phoneCheck.ok) {
      return res.status(400).json({
        success: false,
        message: phoneCheck.message,
      });
    }
    canonicalContactNo = phoneCheck.canonical;
  }

  const otpCheck = await assertRegistrationOtpVerified(email);
  if (!otpCheck.ok) {
    return res.status(403).json({
      success: false,
      message: otpCheck.message,
    });
  }

  // Helper: send SMS to user using existing SmsService (only when phone provided)
  const smsService = new SmsService();
  const notifyReupload = async (phone: string | null, reason: string) => {
    if (!phone) return;
    try {
      const msg = `Please re-upload your CNIC: ${reason}. Make sure the date of birth is visible and clear.`;
      await smsService.sendSms([phone], msg);
    } catch (smsErr) {
      console.error('Failed to send SMS notification:', smsErr);
    }
  };

  // Helper: attempt OCR to extract a birth date string from an image file path
  const extractDobFromImage = async (imagePath: string): Promise<Date | null> => {
    // Lazy require to avoid import interop issues at startup
    let tesseract: any = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      tesseract = require('tesseract.js');
    } catch (e) {
      console.error('tesseract.js not installed:', e);
      return null;
    }

    if (!tesseract || typeof tesseract.recognize !== 'function') {
      console.error('tesseract.recognize not available');
      return null;
    }

    let text = '';
    try {
      // tesseract.js v5: use top-level recognize(image, lang) directly
      if (!isProductionEnv()) {
        console.log('Running OCR on uploaded image');
      }
      const result = await tesseract.recognize(imagePath, 'eng');
      text = result?.data?.text || '';
    } catch (err) {
      console.error('OCR extraction error:', err);
      return null;
    }

    // Normalize Arabic-Indic / Eastern Arabic digits to ASCII
    const normalizeDigits = (s: string): string =>
      s.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
       .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));

    const cleanText = normalizeDigits(text);

    // Date patterns: DD.MM.YYYY | DD/MM/YYYY | DD-MM-YYYY | YYYY-MM-DD | YYYY/MM/DD
    // Also match 8-digit compact: DDMMYYYY preceded/followed by non-digit
    const datePatterns = [
      /\b(\d{2})[.\-\/](\d{2})[.\-\/](\d{4})\b/g,  // DD.MM.YYYY / DD-MM-YYYY / DD/MM/YYYY
      /\b(\d{4})[.\-\/](\d{2})[.\-\/](\d{2})\b/g,  // YYYY-MM-DD
      /(?<!\d)(\d{8})(?!\d)/g,                        // DDMMYYYY compact
    ];

    for (const pat of datePatterns) {
      let m: RegExpExecArray | null;
      const regex = new RegExp(pat.source, pat.flags);
      while ((m = regex.exec(cleanText)) !== null) {
        let dt: Date | null = null;
        if (m.length === 4) {
          const p0 = m[1] ?? '';
          const p1 = m[2] ?? '';
          const p2 = m[3] ?? '';
          if (/^\d{4}$/.test(p0)) {
            // YYYY-MM-DD
            dt = new Date(`${p0}-${p1}-${p2}`);
          } else if (/^\d{4}$/.test(p2)) {
            // DD-MM-YYYY
            dt = new Date(`${p2}-${p1}-${p0}`);
          }
        } else if (m.length === 2 && m[1] && m[1].length === 8) {
          // DDMMYYYY compact
          const raw = m[1];
          dt = new Date(`${raw.slice(4)}-${raw.slice(2, 4)}-${raw.slice(0, 2)}`);
        }
        if (dt && !isNaN(dt.getTime()) && dt.getFullYear() > 1900 && dt.getFullYear() < 2100) {
          return dt;
        }
      }
    }

    return null;
  };

  // Try extracting DOB from front then back image
  let extractedDob: Date | null = null;
  try {
    const frontPath = path.join(uploadDir, cnicFrontFile.filename);
    const backPath = path.join(uploadDir, cnicBackFile.filename);
    extractedDob = await extractDobFromImage(frontPath);
    if (!extractedDob) extractedDob = await extractDobFromImage(backPath);
    if (!extractedDob) {
      // OCR not configured or DOB not detected - notify user to re-upload so server can verify
      await notifyReupload(canonicalContactNo, 'We could not read your CNIC automatically');
      return res.status(400).json({ success: false, message: 'Could not verify CNIC image. Please re-upload a clear image showing your date of birth.' });
    }

    if (!extractedDob) {
      await notifyReupload(canonicalContactNo, 'Date of birth not detected on CNIC');
      return res.status(400).json({ success: false, message: 'Could not detect date of birth from CNIC images. Please re-upload a clear image.' });
    }

    // Compute age
    const now = new Date();
    let age = now.getFullYear() - extractedDob.getFullYear();
    const m = now.getMonth() - extractedDob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < extractedDob.getDate())) {
      age--;
    }

    if (age < 18) {
      await notifyReupload(canonicalContactNo, 'Age verification failed (under 18)');
      return res.status(400).json({ success: false, message: 'You must be at least 18 years old to register.' });
    }
  } catch (ocrErr) {
    console.error('OCR pipeline error:', ocrErr);
    await notifyReupload(canonicalContactNo, 'Automatic CNIC verification failed');
    return res.status(400).json({ success: false, message: 'CNIC verification failed. Please re-upload a clear CNIC image.' });
  }

    // skillset is validated, canonicalized, and capped by validateServiceProvider

    // Validate 4-digit PIN
    if (pin && !/^[0-9]{4}$/.test(pin)) {
      return res.status(400).json({
        success: false,
        message: 'PIN must be exactly 4 digits (0-9)'
      });
    }

    const existingProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { email },
    });

    if (existingProvider) {
      return res.status(400).json({
        success: false,
        message: 'Service provider with this email already exists'
      });
    }

    // Hash the PIN if provided
    let hashedPin: string | null = null;
    if (pin) {
      const saltRounds = 10;
      hashedPin = await bcrypt.hash(pin, saltRounds);
    }

    // Use a transaction to create both service provider and consumer atomically
    const prisma = prismaService.getPrismaClient();
    let serviceProvider;
    try {
      const result = await prisma.$transaction(async (tx) => {
        // Check if consumer already exists for this email
        let consumer = await tx.consumer.findFirst({
          where: { email },
        });
        if (!consumer) {
          consumer = await tx.consumer.create({
            data: {
              name: name.trim(),
              city: city.trim(),
              email,
              contactNo: canonicalContactNo,
              pin: hashedPin ? hashedPin : ''
            }
          });
        }
        // Create service provider and link to consumer
    const sp = await tx.serviceProvider.create({
          data: {
            name,
            city,
            skillset,
            email,
            contactNo: canonicalContactNo,
            showContactNo: showContactNoFlag,
            pin: hashedPin || '',
            description: description || null,
            experience: experience || null,
      ...(cnicFrontFile ? { cnicFrontPath: `/uploads/cnic/${cnicFrontFile.filename}` } : {}),
      ...(cnicBackFile ? { cnicBackPath: `/uploads/cnic/${cnicBackFile.filename}` } : {}),
      ...(profilePicFile ? { profilePicPath: `/uploads/cnic/${profilePicFile.filename}` } : {}),
            isActive: true,
            status: 1,
            consumerId: consumer.id,
            ...(fcmToken ? { fcmToken: String(fcmToken) } : {})
          }
        });
        return sp;
      });
      serviceProvider = result;
    } catch (transactionError) {
      console.error('Error creating service provider and consumer atomically:', transactionError);
      return res.status(500).json({
        success: false,
        message: 'Failed to create service provider and consumer accounts. Please try again.',
        error: transactionError instanceof Error ? transactionError.message : 'Unknown error'
      });
    }

    // Get service provider with conversation IDs. This response goes back to the
    // provider who just registered, so it keeps their own number.
    const serviceProviderWithConversations = await getServiceProviderWithConversations(
      serviceProvider,
      'private'
    );

    res.status(201).json({
      success: true,
      data: serviceProviderWithConversations,
      message: 'Service provider created successfully'
    });
  } catch (error) {
    console.error('Error creating service provider:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


router.put('/sp-update/:id', requireAuth, requireUserType('service_provider'), requireSelfParam('id'), handleProfilePicUpdateUpload, validateServiceProvider, async (req: TypedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, city, skillset, email: rawEmail, contactNo, showContactNo, pin, description, experience } = req.body;
    // Omitting the field leaves the existing preference untouched.
    const showContactNoFlag = parseBooleanFlag(showContactNo);
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const profilePicFile =
      files && files['profilePic'] && files['profilePic'][0] ? files['profilePic'][0] : null;

    if (profilePicFile) {
      const ext = path.extname(profilePicFile.originalname).toLowerCase();
      if (
        !ALLOWED_EXTENSIONS.has(ext) ||
        !ALLOWED_IMAGE_TYPES.has(profilePicFile.mimetype)
      ) {
        return res.status(400).json({
          success: false,
          message:
            'Profile picture must be a valid JPG, PNG, or WebP image.',
        });
      }
    }

    // skillset is validated, canonicalized, and capped by validateServiceProvider

    // Validate 4-digit PIN
    if (pin && !/^[0-9]{4}$/.test(pin)) {
      return res.status(400).json({
        success: false,
        message: 'PIN must be exactly 4 digits (0-9)'
      });
    }

    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'ID parameter is required'
      });
    }

    const emailCheck = validateEmail(rawEmail);
    if (!emailCheck.ok) {
      return res.status(400).json({
        success: false,
        message: emailCheck.message,
      });
    }
    const email = emailCheck.email;

    let canonicalContactNo: string | null = null;
    if (contactNo !== undefined && contactNo !== null && String(contactNo).trim() !== '') {
      const phoneCheck = validateContactNo(String(contactNo));
      if (!phoneCheck.ok) {
        return res.status(400).json({
          success: false,
          message: phoneCheck.message,
        });
      }
      canonicalContactNo = phoneCheck.canonical;
    }

    // Check if service provider exists
    const existingProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { id: parseInt(id), isActive: true }
    });

    if (!existingProvider) {
      return res.status(404).json({
        success: false,
        message: 'Service provider not found'
      });
    }

    // Check for duplicate email (excluding current provider)
    const duplicateProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: {
        email,
        NOT: { id: parseInt(id) }
      }
    });

    if (duplicateProvider) {
      return res.status(400).json({
        success: false,
        message: 'Service provider with this email already exists'
      });
    }

    // Hash the PIN if a new 4-digit PIN was provided
    let hashedPin: string | null = null;
    if (pin && /^[0-9]{4}$/.test(String(pin))) {
      const saltRounds = 10;
      hashedPin = await bcrypt.hash(String(pin), saltRounds);
    }

    const updatedProvider = await prismaService.getPrismaClient().serviceProvider.update({
      where: { id: parseInt(id) },
      data: {
        name,
        city,
        skillset,
        email,
        contactNo: canonicalContactNo,
        ...(showContactNoFlag !== null ? { showContactNo: showContactNoFlag } : {}),
        ...(hashedPin !== null ? { pin: hashedPin } : {}),
        ...(profilePicFile
          ? { profilePicPath: `/uploads/cnic/${profilePicFile.filename}` }
          : {}),
        description: description || null,
        experience: experience || null
      }
    });

    res.json({
      success: true,
      data: sanitizeServiceProvider(updatedProvider as Record<string, unknown>, 'private'),
      message: 'Service provider updated successfully'
    });
  } catch (error) {
    console.error('Error updating service provider:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


router.delete('/sp-delete/:id', requireAuth, requireUserType('service_provider'), requireSelfParam('id'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'ID parameter is required'
      });
    }
    
    // Check if service provider exists
    const existingProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { id: parseInt(id), isActive: true }
    });

    if (!existingProvider) {
      return res.status(404).json({
        success: false,
        message: 'Service provider not found'
      });
    }

    // Soft delete by setting isActive to false
    await prismaService.getPrismaClient().serviceProvider.update({
      where: { id: parseInt(id) },
      data: { isActive: false }
    });

    res.json({
      success: true,
      message: 'Service provider deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting service provider:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


router.post('/sp-filter', async (req: FilterRequest, res: Response) => {
  try {
    const { city, skillset, experience, name, search } = req.body;
    
    const serviceProviders = await prismaService.getPrismaClient().serviceProvider.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' }
    });
    
    // Lower-case the query terms once rather than per provider.
    const cityTerm = typeof city === 'string' ? city.trim().toLowerCase() : '';
    const nameTerm = typeof name === 'string' ? name.trim().toLowerCase() : '';
    const skillsetTerm = typeof skillset === 'string' ? skillset.trim().toLowerCase() : '';
    const searchTerm = typeof search === 'string' ? search.trim().toLowerCase() : '';

    // Resolve Roman-Urdu and synonym terms to a canonical skill, so a search for
    // "bijli wala" or "AC wala" still finds Electricians and AC Technicians.
    const skillsetCanonical = normalizeSkill(skillsetTerm)?.toLowerCase() ?? '';
    const searchCanonical = normalizeSkill(searchTerm)?.toLowerCase() ?? '';

    const filteredProviders = serviceProviders.filter((provider: any) => {
      const providerSkills = (provider.skillset || '').toLowerCase();

      const matchesCity = cityTerm ? provider.city.toLowerCase().includes(cityTerm) : true;
      const matchesSkillset = skillsetTerm
        ? providerSkills.includes(skillsetTerm) ||
          (!!skillsetCanonical && providerSkills.includes(skillsetCanonical))
        : true;
      const matchesExperience = experience ? provider.experience === experience : true;
      const matchesName = nameTerm ? provider.name.toLowerCase().includes(nameTerm) : true;
      const matchesSearch = searchTerm
        ? provider.name.toLowerCase().includes(searchTerm) ||
          provider.city.toLowerCase().includes(searchTerm) ||
          providerSkills.includes(searchTerm) ||
          (!!searchCanonical && providerSkills.includes(searchCanonical))
        : true;

      return matchesCity && matchesSkillset && matchesExperience && matchesName && matchesSearch;
    });
    
    // Convert skillset to array for each filtered provider
    const filteredProvidersWithSkillsetArray = filteredProviders.map((provider: any) =>
      sanitizeServiceProvider({
        ...provider,
        skillset: provider.skillset ? provider.skillset.split(',').map((s: string) => s.trim()).filter((s: string) => s) : []
      })
    );
    res.json({
      success: true,
      data: filteredProvidersWithSkillsetArray,
      count: filteredProvidersWithSkillsetArray.length,
      message: 'Filtered service providers retrieved successfully'
    });
  } catch (error) {
    console.error('Error filtering service providers:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});


router.get('/sp-stats', async (req: Request, res: Response) => {
  try {
    const totalCount = await prismaService.getPrismaClient().serviceProvider.count({ where: { isActive: true } });
    
    const cityStats = await prismaService.getPrismaClient().serviceProvider.groupBy({
      by: ['city'],
      where: { isActive: true },
      _count: { _all: true }
    });
    
    const skillsetStats = await prismaService.getPrismaClient().serviceProvider.groupBy({
      by: ['skillset'],
      where: { isActive: true },
      _count: { _all: true }
    });
    
    res.json({
      success: true,
      data: {
        totalProviders: totalCount,
        byCity: cityStats,
        bySkillset: skillsetStats
      },
      message: 'Service provider statistics retrieved successfully'
    });
  } catch (error) {
    console.error('Error fetching service provider statistics:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Cities API — canonical Pakistan list merged with cities used by active providers
router.get('/cities', async (req: Request, res: Response) => {
  try {
    const cities = await prismaService.getPrismaClient().serviceProvider.findMany({
      where: { isActive: true },
      select: { city: true },
      distinct: ['city'],
      orderBy: { city: 'asc' },
    });

    const dbCities = cities.map((item) => item.city);
    const cityList = mergeCityLists([...PAKISTAN_CITIES], dbCities);

    res.json({
      success: true,
      data: cityList,
      count: cityList.length,
      message: 'Cities list retrieved successfully',
    });
  } catch (error) {
    console.error('Error fetching cities:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Service provider skills list for registration and profile updates
router.get('/sp-skills', async (_req: Request, res: Response) => {
  try {
    const skills = [...SERVICE_PROVIDER_SKILLS];
    res.json({
      success: true,
      // `data` stays a flat array for existing clients; `groups` is additive.
      data: skills,
      groups: SKILL_GROUPS.map((group) => ({
        name: group.name,
        skills: [...group.skills],
      })),
      count: skills.length,
      message: 'Service provider skills retrieved successfully',
    });
  } catch (error) {
    console.error('Error fetching service provider skills:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Record a search that returned nothing, so catalogue gaps surface as data
// rather than guesswork. Fire-and-forget from the client: this must never be
// able to break search, so every failure still answers 200.
router.post('/search-miss', async (req: Request, res: Response) => {
  try {
    const { query, city, source } = req.body ?? {};

    if (typeof query !== 'string') {
      return res.status(400).json({ success: false, message: 'query is required' });
    }

    const trimmed = query.trim().slice(0, 120);
    // Single characters are keystrokes, not intent.
    if (trimmed.length < 2) {
      return res.json({ success: true, message: 'Ignored' });
    }

    await prismaService.getPrismaClient().searchMiss.create({
      data: {
        query: trimmed,
        city: typeof city === 'string' && city.trim() ? city.trim().slice(0, 100) : null,
        source: typeof source === 'string' && source.trim() ? source.trim().slice(0, 40) : null,
      },
    });

    res.json({ success: true, message: 'Recorded' });
  } catch (error) {
    console.error('Error recording search miss:', error);
    // Deliberately not a 500 — the client ignores the response either way, and
    // a failed analytics write is not the caller's problem.
    res.json({ success: true, message: 'Recorded' });
  }
});

// Service Provider Sign-in
router.post('/sp-signin', signInLimiter, async (req: Request, res: Response) => {
  try {
    const { email: rawEmail, pin, fcmToken } = req.body;

    if (!rawEmail || !pin) {
      return res.status(400).json({
        error: 'Email and PIN are required',
        message: 'Both email and pin must be provided'
      });
    }

    // Validate pin format (exactly 4 digits)
    const pinString = String(pin);
    if (!/^[0-9]{4}$/.test(pinString)) {
      return res.status(400).json({
        error: 'Invalid pin format',
        message: 'PIN must be exactly 4 digits (0-9)'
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

    const serviceProvider = await prismaService.getPrismaClient().serviceProvider.findFirst({
      where: { email },
    });

    if (!serviceProvider) {
      await recordLoginAttempt({
        userType: 'service_provider',
        success: false,
        email,
      });
      return res.status(401).json({
        error: 'Invalid credentials',
        message: 'Invalid email or PIN',
      });
    }

    if (isAccountLocked(serviceProvider.lockedUntil)) {
      const lockout = buildLockoutResponse(serviceProvider.lockedUntil!);
      return res.status(lockout.status).json(lockout.body);
    }

    const pinMatch = await bcrypt.compare(pinString, serviceProvider.pin || '');
    if (!pinMatch) {
      const lockState = nextFailedLoginState(serviceProvider.failedLoginAttempts);
      await prismaService.getPrismaClient().serviceProvider.update({
        where: { id: serviceProvider.id },
        data: lockState,
      });
      await recordLoginAttempt({
        userType: 'service_provider',
        success: false,
        userId: serviceProvider.id,
        email: serviceProvider.email,
        contactNo: serviceProvider.contactNo,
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

    await prismaService.getPrismaClient().serviceProvider.update({
      where: { id: serviceProvider.id },
      data: {
        ...(fcmToken ? { fcmToken: String(fcmToken) } : {}),
        lastLoginAt: new Date(),
        ...successfulLoginReset(),
      },
    });
    await recordLoginAttempt({
      userType: 'service_provider',
      success: true,
      userId: serviceProvider.id,
      email: serviceProvider.email,
      contactNo: serviceProvider.contactNo,
    });

    const tokenClaims = {
      sub: serviceProvider.id,
      type: 'service_provider' as const,
      email: serviceProvider.email,
      ...(serviceProvider.contactNo ? { contactNo: serviceProvider.contactNo } : {}),
    };
    const token = signAccessToken(tokenClaims);
    const refreshToken = signRefreshToken(tokenClaims);

    res.json({
      success: true,
      message: 'Service provider signed in successfully',
      token,
      refreshToken,
      data: sanitizeServiceProvider(
        {
          ...serviceProvider,
          fcmToken: fcmToken || serviceProvider.fcmToken,
        } as Record<string, unknown>,
        'private'
      ),
    });
  } catch (error) {
    console.error('Error signing in service provider:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Failed to sign in service provider. Please try again later.',
      details: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});



// Get conversations for a specific service provider
router.get('/sp/:id/conversations', requireAuth, requireUserType('service_provider'), requireSelfParam('id'), async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'ID parameter is required'
      });
    }

    console.log(`Fetching conversations for service provider ID: ${id}`);

    const serviceProviderId = parseInt(id, 10);

    const conversations = await prismaService.getPrismaClient().conversation.findMany({
      where: { 
        serviceProviderId,
        serviceProvider: { isActive: true }
      },
      include: {
        serviceProvider: {
          select: { 
            id: true, 
            name: true, 
            city: true,
            skillset: true
          }
        },
        consumer: {
          select: { 
            id: true, 
            name: true, 
            city: true,
            contactNo: true  // Also include contact number for reference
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
            senderType: 'consumer',
          },
        });
        return { ...conversation, unreadCount };
      })
    );

    console.log(`Found ${data.length} conversations for service provider ${id}`);
    
    // Log the first conversation structure for debugging
    if (data.length > 0) {
      console.log('Sample conversation structure:', JSON.stringify(data[0], null, 2));
    }

    res.json({
      success: true,
      data,
      count: data.length,
      message: 'Service provider conversations retrieved successfully'
    });
  } catch (error) {
    console.error('Error fetching service provider conversations:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export { router as serviceProviderRoutes };
