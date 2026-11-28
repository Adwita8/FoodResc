import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../../models/User.model';
import { Donor } from '../../models/Donor.model';
import { NGO } from '../../models/NGO.model';
import { Volunteer } from '../../models/Volunteer.model';
import { Beneficiary } from '../../models/Beneficiary.model';
import { authenticateUser } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { authLimiter } from '../../middleware/rateLimiter';
import { successResponse, errorResponse } from '../../utils/response';
import { AppError, UnauthorizedError, ConflictError, ValidationError } from '../../utils/errors';
import { env } from '../../config/env';
import { UserRole, AccountStatus } from '../../types';
import { logger } from '../../utils/logger';

const router = Router();

// Google OAuth2 client — verifies ID tokens server-side
const googleClient = new OAuth2Client(env.GOOGLE_CLIENT_ID);

// ============ SCHEMAS ============

const googleAuthSchema = z.object({
  body: z.object({
    credential: z.string().min(1, 'Google credential is required'),
    role: z.enum(['DONOR', 'NGO', 'VOLUNTEER', 'BENEFICIARY']).optional(),
    // Role-specific optional fields (used only on first sign-in / registration)
    businessName: z.string().optional(),
    donorType: z.enum(['RESTAURANT', 'HOTEL', 'SUPERMARKET', 'GROCERY', 'BAKERY', 'CATERING', 'INDIVIDUAL']).optional(),
    organizationName: z.string().optional(),
    registrationNumber: z.string().optional(),
    address: z.object({
      street: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      pincode: z.string().optional(),
      country: z.string().default('India'),
    }).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  }),
});

// ============ HELPERS ============

function generateAccessToken(userId: string, role: string): string {
  return jwt.sign(
    { userId, role },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRY || '15m' } as jwt.SignOptions
  );
}

function generateRefreshToken(userId: string, role: string): string {
  return jwt.sign(
    { userId, role },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRY || '7d' } as jwt.SignOptions
  );
}

function setRefreshCookie(res: any, refreshToken: string) {
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    path: '/api/auth',
  });
}

// ============ ROUTES ============

// POST /api/auth/google — unified sign-in + registration with Google
router.post('/google', authLimiter, validateRequest(googleAuthSchema), async (req, res, next) => {
  try {
    const { credential, role, businessName, donorType, organizationName, registrationNumber, address, latitude, longitude } = req.body;

    // Verify the Google ID token with Google's servers
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.email || !payload.sub) {
      throw new UnauthorizedError('Invalid Google token: missing email or subject');
    }

    // Reject tokens not issued for our client
    if (payload.aud !== env.GOOGLE_CLIENT_ID) {
      throw new UnauthorizedError('Google token audience mismatch');
    }

    const { sub: googleId, email, name, picture, email_verified } = payload;

    if (!email_verified) {
      throw new UnauthorizedError('Your Google account email must be verified to sign in.');
    }

    // Look up existing user by googleId first, then by email
    let user = await User.findOne({ googleId });

    if (!user) {
      user = await User.findOne({ email: email.toLowerCase() });
    }

    const isNewUser = !user;

    if (user) {
      // ---- Existing user: sign them in ----

      // Check account status
      if (user.accountStatus === AccountStatus.SUSPENDED) {
        throw new UnauthorizedError('Your account has been suspended. Please contact support.');
      }
      if (user.accountStatus === AccountStatus.DEACTIVATED) {
        throw new UnauthorizedError('Your account has been deactivated.');
      }

      // Link Google ID if not yet linked (email-only account from before migration)
      if (!user.googleId) {
        user.googleId = googleId;
        user.authProvider = 'google';
      }

      // Update profile picture from Google if user doesn't have one
      if (!user.profileImage && picture) {
        user.profileImage = picture;
      }

      // Mark email as verified (Google already verified it)
      if (!user.isEmailVerified && email_verified) {
        user.isEmailVerified = true;
      }

    } else {
      // ---- New user: register them ----

      if (!role) {
        // The frontend must send a role for first-time registration
        return res.status(400).json({
          success: false,
          message: 'Role is required for new users. Please select a role and try again.',
          errorCode: 'ROLE_REQUIRED',
        });
      }

      user = await User.create({
        name: name || email.split('@')[0],
        email: email.toLowerCase(),
        role,
        googleId,
        authProvider: 'google',
        profileImage: picture || undefined,
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: email_verified ?? true,
      });

      // Create role-specific profile
      const locationData = latitude && longitude ? {
        type: 'Point' as const,
        coordinates: [longitude, latitude] as [number, number],
      } : undefined;

      if (role === UserRole.DONOR) {
        await Donor.create({
          userId: user._id,
          businessName: businessName || user.name,
          donorType: donorType || 'INDIVIDUAL',
          address: address || {},
          location: locationData,
          verificationStatus: env.NODE_ENV === 'development' ? 'APPROVED' : 'NOT_SUBMITTED',
          reliabilityScore: 85,
        });
      } else if (role === UserRole.NGO) {
        await NGO.create({
          userId: user._id,
          organizationName: organizationName || user.name,
          registrationNumber: registrationNumber || '',
          address: address || {},
          location: locationData,
          acceptedFoodCategories: [],
          storageFacilities: [],
          maximumCapacity: 500,
          availableCapacity: 500,
          operatingHours: [],
          transportationAvailability: false,
          verificationStatus: env.NODE_ENV === 'development' ? 'APPROVED' : 'NOT_SUBMITTED',
          reliabilityScore: 85,
        });
      } else if (role === UserRole.VOLUNTEER) {
        await Volunteer.create({
          userId: user._id,
          address: address || {},
          location: locationData,
          vehicleType: 'BICYCLE',
          availability: true,
          verificationStatus: 'NOT_SUBMITTED',
        });
      } else if (role === UserRole.BENEFICIARY) {
        await Beneficiary.create({
          userId: user._id,
          address: address || {},
          location: locationData,
        });
      }
    }

    // Generate JWT tokens
    const accessToken = generateAccessToken(user._id.toString(), user.role);
    const refreshToken = generateRefreshToken(user._id.toString(), user.role);

    // Store hashed refresh token (keep last 5 sessions)
    const hashedRefreshToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
    if (!user.refreshTokens) user.refreshTokens = [];
    user.refreshTokens = [...user.refreshTokens.slice(-4), hashedRefreshToken];
    user.lastLogin = new Date();
    await user.save();

    // Set refresh token cookie
    setRefreshCookie(res, refreshToken);

    // Get role-specific profile
    let profile = null;
    if (user.role === UserRole.DONOR) {
      profile = await Donor.findOne({ userId: user._id });
    } else if (user.role === UserRole.NGO) {
      profile = await NGO.findOne({ userId: user._id });
    } else if (user.role === UserRole.VOLUNTEER) {
      profile = await Volunteer.findOne({ userId: user._id });
    } else if (user.role === UserRole.BENEFICIARY) {
      profile = await Beneficiary.findOne({ userId: user._id });
    }

    const userResponse = {
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      profileImage: user.profileImage,
      isEmailVerified: user.isEmailVerified,
      accountStatus: user.accountStatus,
      profile,
    };

    return successResponse(res, 'Authentication successful', {
      user: userResponse,
      accessToken,
    }, isNewUser ? 201 : 200);
  } catch (error: any) {
    // Don't leak Google verification details
    if (error.message?.includes('Token used too late') || error.message?.includes('Invalid token')) {
      return next(new UnauthorizedError('Google authentication failed. Please try again.'));
    }
    next(error);
  }
});

// POST /api/auth/logout
router.post('/logout', authenticateUser, async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    
    if (refreshToken) {
      const hashedToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
      await User.updateOne(
        { _id: req.user!.userId },
        { $pull: { refreshTokens: hashedToken } }
      );
    }

    res.clearCookie('refreshToken', { path: '/api/auth' });
    return successResponse(res, 'Logged out successfully');
  } catch (error) {
    next(error);
  }
});

// POST /api/auth/refresh
router.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    
    if (!refreshToken) {
      throw new UnauthorizedError('Refresh token not provided');
    }

    // Verify refresh token
    let decoded: any;
    try {
      decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    // Find user and verify token exists
    const hashedToken = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const user = await User.findOne({
      _id: decoded.userId,
      refreshTokens: hashedToken,
    });

    if (!user) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    if (user.accountStatus !== AccountStatus.ACTIVE) {
      throw new UnauthorizedError('Account is not active');
    }

    // Rotate tokens
    const newAccessToken = generateAccessToken(user._id.toString(), user.role);
    const newRefreshToken = generateRefreshToken(user._id.toString(), user.role);

    // Replace old refresh token with new one
    const newHashedToken = crypto.createHash('sha256').update(newRefreshToken).digest('hex');
    user.refreshTokens = user.refreshTokens.filter((t: string) => t !== hashedToken);
    user.refreshTokens.push(newHashedToken);
    await user.save();

    setRefreshCookie(res, newRefreshToken);

    return successResponse(res, 'Token refreshed', {
      accessToken: newAccessToken,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/auth/me
router.get('/me', authenticateUser, async (req, res, next) => {
  try {
    const user = await User.findById(req.user!.userId);
    if (!user) {
      throw new UnauthorizedError('User not found');
    }

    // Get role-specific profile
    let profile = null;
    if (user.role === UserRole.DONOR) {
      profile = await Donor.findOne({ userId: user._id });
    } else if (user.role === UserRole.NGO) {
      profile = await NGO.findOne({ userId: user._id });
    } else if (user.role === UserRole.VOLUNTEER) {
      profile = await Volunteer.findOne({ userId: user._id });
    } else if (user.role === UserRole.BENEFICIARY) {
      profile = await Beneficiary.findOne({ userId: user._id });
    }

    return successResponse(res, 'User profile retrieved', {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        profileImage: user.profileImage,
        isEmailVerified: user.isEmailVerified,
        accountStatus: user.accountStatus,
        createdAt: user.createdAt,
      },
      profile,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
