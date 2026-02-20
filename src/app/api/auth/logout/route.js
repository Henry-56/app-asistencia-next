import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser, AUTH_COOKIE_OPTIONS } from '@/lib/auth';

/**
 * POST /api/auth/logout
 * Clear auth_token cookie and create audit log entry
 */
export async function POST(request) {
  try {
    // Verify the user is authenticated
    const authUser = await getAuthUser();

    if (!authUser) {
      return NextResponse.json(
        { error: 'NO_TOKEN_PROVIDED' },
        { status: 401 }
      );
    }

    // Get client IP from headers (Next.js behind proxy)
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : 'unknown';

    // Create audit log entry
    await prisma.auditLog.create({
      data: {
        userId: authUser.userId,
        action: 'LOGOUT',
        reason: 'User logout',
        ipAddress: ip,
      },
    });

    // Build response and clear the cookie
    const response = NextResponse.json({
      success: true,
      message: 'Logout exitoso',
    });

    response.cookies.set('auth_token', '', {
      httpOnly: AUTH_COOKIE_OPTIONS.httpOnly,
      secure: AUTH_COOKIE_OPTIONS.secure,
      sameSite: AUTH_COOKIE_OPTIONS.sameSite,
      path: AUTH_COOKIE_OPTIONS.path,
      maxAge: 0, // Expire immediately
    });

    return response;
  } catch (error) {
    console.error('Error en logout:', error);
    return NextResponse.json(
      { error: 'INTERNAL_SERVER_ERROR' },
      { status: 500 }
    );
  }
}
