import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { generateUniqueLoginCode } from '@/lib/auth';
import { registerSchema } from '@/lib/validations/auth';

/**
 * POST /api/auth/register
 * Create new user with unique loginCode and employeeCode
 */
export async function POST(request) {
  try {
    const body = await request.json();

    // Validate input with Zod
    const parsed = registerSchema.safeParse(body);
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

    const { full_name, email, role } = parsed.data;

    // Generate unique loginCode
    const loginCode = await generateUniqueLoginCode();

    // Generate unique employeeCode (EMP-YYYY-XXXX)
    const year = new Date().getFullYear();
    const count = await prisma.user.count();
    const employeeCode = `EMP-${year}-${String(count + 1).padStart(4, '0')}`;

    // Create user
    const user = await prisma.user.create({
      data: {
        email: email || null,
        fullName: full_name,
        role: role || 'COLABORADOR',
        employeeCode,
        loginCode,
      },
      select: {
        id: true,
        employeeCode: true,
        loginCode: true,
        email: true,
        fullName: true,
        role: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Registro exitoso! Guarde su codigo de acceso.',
        data: {
          employee_code: user.employeeCode,
          login_code: user.loginCode,
          full_name: user.fullName,
          role: user.role,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error en register:', error);
    return NextResponse.json(
      { error: 'INTERNAL_SERVER_ERROR' },
      { status: 500 }
    );
  }
}
