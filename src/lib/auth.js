import { cookies } from 'next/headers';
import jwt from 'jsonwebtoken';
import prisma from '@/lib/prisma';

export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: 7 * 24 * 60 * 60, // 7 days in seconds
};

export function signToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

export function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

export function generateLoginCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export async function generateUniqueLoginCode() {
  let code;
  let isUnique = false;
  while (!isUnique) {
    code = generateLoginCode();
    const existing = await prisma.user.findUnique({ where: { loginCode: code } });
    if (!existing) isUnique = true;
  }
  return code;
}

/**
 * Reads the auth_token cookie, verifies the JWT, and returns the user from DB.
 * Returns null if no token, invalid token, or user not found/inactive.
 *
 * @param {Request} [request] - Optional Request object for Authorization header fallback
 * @returns {Promise<{id: string, userId: string, role: string, email: string, fullName: string} | null>}
 */
export async function getAuthUser(request) {
  try {
    const JWT_SECRET = process.env.JWT_SECRET;
    if (!JWT_SECRET) {
      console.error('FATAL: JWT_SECRET not configured');
      return null;
    }

    let token = null;

    // 1. Try cookie first (Next.js server-side cookies)
    try {
      const cookieStore = await cookies();
      token = cookieStore.get('auth_token')?.value || null;
    } catch {
      // cookies() may throw outside of a request context
    }

    // 2. Fallback: Authorization header from Request object
    if (!token && request) {
      const authHeader = request.headers.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        token = authHeader.substring(7);
      }
    }

    if (!token) return null;

    // 3. Verify JWT
    const decoded = jwt.verify(token, JWT_SECRET);

    // 4. Fetch user from DB to ensure they still exist and are active
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        employeeCode: true,
        loginCode: true,
      },
    });

    if (!user || !user.isActive) return null;

    // Return user with userId alias for backward compatibility
    return {
      ...user,
      userId: user.id,
    };
  } catch (error) {
    console.error('Auth error:', error.message);
    return null;
  }
}
