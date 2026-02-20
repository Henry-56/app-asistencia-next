import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { signToken, AUTH_COOKIE_OPTIONS } from '@/lib/auth';
import { loginSchema } from '@/lib/validations/auth';

/**
 * POST /api/auth/login
 * Authenticate user with 4-character login code, set httpOnly cookie
 */
export async function POST(request) {
  try {
    const body = await request.json();

    // Validate input with Zod
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Datos de entrada invalidos',
          details: parsed.error.errors.map((err) => ({
            field: err.path.join('.'),
            message: err.message,
          })),
        },
        { status: 400 }
      );
    }

    const { login_code } = parsed.data;

    // Look up user by loginCode
    const user = await prisma.user.findUnique({
      where: { loginCode: login_code.toUpperCase() },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'INVALID_CODE', message: 'Codigo de acceso invalido' },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: 'USER_INACTIVE', message: 'Usuario inactivo' },
        { status: 403 }
      );
    }

    // Generate JWT
    const token = signToken({
      userId: user.id,
      loginCode: user.loginCode,
      role: user.role,
    });

    // Build response with user data (token is NOT in the body)
    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        employeeCode: user.employeeCode,
        loginCode: user.loginCode,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
    });

    // Set httpOnly cookie
    response.cookies.set('auth_token', token, AUTH_COOKIE_OPTIONS);

    return response;
  } catch (error) {
    console.error('Error en login:', error);
    return NextResponse.json(
      { error: 'INTERNAL_SERVER_ERROR' },
      { status: 500 }
    );
  }
}
