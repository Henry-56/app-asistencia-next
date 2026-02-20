import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * POST /api/attendance/justify
 * Admin endpoint to justify an absence.
 * Body: { attendanceId, reason }
 */
export async function POST(request) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const { attendanceId, reason } = await request.json();

    if (!attendanceId || !reason) {
      return NextResponse.json(
        { error: 'MISSING_DATA', message: 'Attendance ID and Reason are required' },
        { status: 400 }
      );
    }

    const record = await prisma.attendanceRecord.findUnique({
      where: { id: parseInt(attendanceId) },
    });

    if (!record) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Registro no encontrado' },
        { status: 404 }
      );
    }

    // Update record
    const updated = await prisma.attendanceRecord.update({
      where: { id: parseInt(attendanceId) },
      data: {
        status: 'JUSTIFICADO',
        discountAmount: 0.0,
        isJustified: true,
        justificationReason: reason,
      },
    });

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: user.userId, // Admin who did it
        action: 'JUSTIFY_ATTENDANCE',
        reason: `Justified ID ${attendanceId}: ${reason}`,
        ipAddress:
          request.headers.get('x-forwarded-for') ||
          request.headers.get('x-real-ip') ||
          null,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Asistencia justificada correctamente',
      data: updated,
    });
  } catch (error) {
    console.error('Error justifying attendance', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
