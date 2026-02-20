import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/auth/users
 * Return all users (admin only - verify role from JWT)
 */
export async function GET() {
  try {
    // Verify the user is authenticated
    const authUser = await getAuthUser();

    if (!authUser) {
      return NextResponse.json(
        { error: 'NO_TOKEN_PROVIDED' },
        { status: 401 }
      );
    }

    // Authorization: only ADMIN role
    if (authUser.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Solo administradores pueden ver la lista de usuarios' },
        { status: 403 }
      );
    }

    // Fetch all users
    const users = await prisma.user.findMany({
      orderBy: { fullName: 'asc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        isActive: true,
        employeeCode: true,
        loginCode: true,
      },
    });

    return NextResponse.json(users);
  } catch (error) {
    console.error('Error en getAllUsers:', error);
    return NextResponse.json(
      { error: 'INTERNAL_SERVER_ERROR', details: error.message },
      { status: 500 }
    );
  }
}
