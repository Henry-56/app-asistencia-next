import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/auth/me
 * Return authenticated user profile from auth_token cookie
 */
export async function GET() {
  try {
    // Read and verify JWT from cookie
    const authUser = await getAuthUser();

    if (!authUser) {
      return NextResponse.json(
        { error: 'NO_TOKEN_PROVIDED' },
        { status: 401 }
      );
    }

    // Fetch full user profile from database
    const user = await prisma.user.findUnique({
      where: { id: authUser.userId },
      select: {
        id: true,
        employeeCode: true,
        loginCode: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'USER_NOT_FOUND' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, user });
  } catch (error) {
    console.error('Error en getMe:', error);
    return NextResponse.json(
      { error: 'INTERNAL_SERVER_ERROR' },
      { status: 500 }
    );
  }
}
