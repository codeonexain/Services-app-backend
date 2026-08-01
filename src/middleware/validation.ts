import { Request, Response, NextFunction } from 'express';
import {
  MAX_SKILLS_PER_PROVIDER,
  normalizeSkillset,
} from '../constants/serviceProviderSkills';
import { cleanupUploadedFiles } from '../utils/imageUpload';

export interface ValidationError {
  field: string;
  message: string;
}

/**
 * Multer writes uploads to disk before validation runs, so a rejected request
 * would otherwise leave orphaned CNIC/profile images behind.
 */
function discardUploads(req: Request): void {
  const files = req.files;
  if (!files) return;

  const uploaded = Array.isArray(files)
    ? files
    : Object.values(files).flat();
  cleanupUploadedFiles(uploaded);
}

export const validateServiceProvider = (req: Request, res: Response, next: NextFunction) => {
  const errors: ValidationError[] = [];

  if (!req.body || typeof req.body !== 'object') {
    discardUploads(req);
    return res.status(400).json({ errors: [{ field: 'body', message: 'Request body is missing or invalid. Ensure Content-Type is application/json.' }] });
  }

  const { name, city, skillset, contactNo, pin } = req.body;

  // Name validation
  if (!name || typeof name !== 'string') {
    errors.push({ field: 'name', message: 'Name is required and must be a string' });
  } else if (name.trim().length < 2) {
    errors.push({ field: 'name', message: 'Name must be at least 2 characters long' });
  } else if (name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Name cannot exceed 100 characters' });
  }

  // City validation
  if (!city || typeof city !== 'string') {
    errors.push({ field: 'city', message: 'City is required and must be a string' });
  } else if (city.trim().length < 2) {
    errors.push({ field: 'city', message: 'City must be at least 2 characters long' });
  } else if (city.trim().length > 100) {
    errors.push({ field: 'city', message: 'City cannot exceed 100 characters' });
  }

  // Skillset validation — must resolve to canonical skills from the published list.
  // On success req.body.skillset is rewritten to its canonical form so routes persist
  // consistent values (e.g. "tiling, bijli wala" -> "Tiler, Electrician").
  if (!skillset || typeof skillset !== 'string') {
    errors.push({ field: 'skillset', message: 'Skillset is required and must be a string' });
  } else {
    const { skills, unknown } = normalizeSkillset(skillset);

    if (unknown.length > 0) {
      errors.push({
        field: 'skillset',
        message: `Unrecognized service(s): ${unknown.join(', ')}. Choose from the services list.`,
      });
    } else if (skills.length === 0) {
      errors.push({ field: 'skillset', message: 'At least one service is required' });
    } else if (skills.length > MAX_SKILLS_PER_PROVIDER) {
      errors.push({
        field: 'skillset',
        message: `You can select up to ${MAX_SKILLS_PER_PROVIDER} services only`,
      });
    } else {
      req.body.skillset = skills.join(', ');
    }
  }

  // Contact number validation
  if (!contactNo || typeof contactNo !== 'string') {
    errors.push({ field: 'contactNo', message: 'Contact number is required and must be a string' });
  } else if (contactNo.trim().length < 10) {
    errors.push({ field: 'contactNo', message: 'Contact number must be at least 10 characters long' });
  } else if (contactNo.trim().length > 20) {
    errors.push({ field: 'contactNo', message: 'Contact number cannot exceed 20 characters' });
  } else {
    // Allow international phone numbers with + prefix and 6-15 digits
    const phoneRegex = /^\+?[0-9]{6,15}$/;
    if (!phoneRegex.test(contactNo.replace(/[\s\-\(\)]/g, ''))) {
      errors.push({ field: 'contactNo', message: 'Please enter a valid contact number (6-15 digits with optional + prefix)' });
    }
  }

  // PIN validation (optional; omit or leave blank to keep current PIN)
  if (pin !== undefined && pin !== null && String(pin).trim() !== '') {
    if (typeof pin !== 'string') {
      errors.push({ field: 'pin', message: 'PIN must be a string' });
    } else if (!/^[0-9]{4}$/.test(pin)) {
      errors.push({ field: 'pin', message: 'PIN must be exactly 4 digits (0-9)' });
    }
  }

  if (errors.length > 0) {
    discardUploads(req);
    return res.status(400).json({
      success: false,
      // Clients surface only `message`, so lead with the first specific problem
      // rather than a generic "Validation failed".
      message: errors[0]?.message ?? 'Validation failed',
      errors
    });
  }

  next();
};

export const validateForgotPassword = (req: Request, res: Response, next: NextFunction) => {
  const errors: ValidationError[] = [];
  const { contactNo, newPin, otpCode } = req.body;

  // Contact number validation
  if (!contactNo || typeof contactNo !== 'string') {
    errors.push({ field: 'contactNo', message: 'Contact number is required and must be a string' });
  } else if (contactNo.trim().length < 10) {
    errors.push({ field: 'contactNo', message: 'Contact number must be at least 10 characters long' });
  } else if (contactNo.trim().length > 20) {
    errors.push({ field: 'contactNo', message: 'Contact number cannot exceed 20 characters' });
  } else {
    // Allow international phone numbers with + prefix and 6-15 digits
    const phoneRegex = /^\+?[0-9]{6,15}$/;
    if (!phoneRegex.test(contactNo.replace(/[\s\-\(\)]/g, ''))) {
      errors.push({ field: 'contactNo', message: 'Please enter a valid contact number (6-15 digits with optional + prefix)' });
    }
  }

  // New PIN validation
  if (!newPin || typeof newPin !== 'string') {
    errors.push({ field: 'newPin', message: 'New PIN is required and must be a string' });
  } else if (!/^[0-9]{4}$/.test(newPin)) {
    errors.push({ field: 'newPin', message: 'New PIN must be exactly 4 digits (0-9)' });
  }

  // OTP code validation
  if (!otpCode || typeof otpCode !== 'string') {
    errors.push({ field: 'otpCode', message: 'OTP code is required and must be a string' });
  } else if (!/^[0-9]{4,8}$/.test(otpCode)) {
    errors.push({ field: 'otpCode', message: 'OTP code must be 4-8 digits (0-9)' });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

export const validatePinResetRequest = (req: Request, res: Response, next: NextFunction) => {
  const errors: ValidationError[] = [];
  const { contactNo } = req.body;

  // Contact number validation only
  if (!contactNo || typeof contactNo !== 'string') {
    errors.push({ field: 'contactNo', message: 'Contact number is required and must be a string' });
  } else if (contactNo.trim().length < 10) {
    errors.push({ field: 'contactNo', message: 'Contact number must be at least 10 characters long' });
  } else if (contactNo.trim().length > 20) {
    errors.push({ field: 'contactNo', message: 'Contact number must not exceed 20 characters' });
  } else {
    // Allow international phone numbers with + prefix and 6-15 digits
    const phoneRegex = /^\+?[0-9]{6,15}$/;
    if (!phoneRegex.test(contactNo.replace(/[\s\-\(\)]/g, ''))) {
      errors.push({ field: 'contactNo', message: 'Please enter a valid contact number (6-15 digits with optional + prefix)' });
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors
    });
  }

  next();
};

