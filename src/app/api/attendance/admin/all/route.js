import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { TIMEZONE } from '@/lib/constants';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/attendance/admin/all
 * Admin endpoint to get full attendance history.
 * Query params: start_date, end_date, user_id, limit (default 1000)
 */
export async function GET(request) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const { searchParams } = request.nextUrl;
    const start_date = searchParams.get('start_date');
    const end_date = searchParams.get('end_date');
    const user_id = searchParams.get('user_id');
    const limit = parseInt(searchParams.get('limit') || '1000', 10);

    const where = {};

    if (start_date && end_date) {
      where.attendanceDate = {
        gte: new Date(start_date),
        lte: new Date(end_date),
      };
    }

    if (user_id) {
      where.userId = user_id;
    }

    const records = await prisma.attendanceRecord.findMany({
      where,
      orderBy: { attendanceDate: 'desc' },
      take: limit,
      include: {
        user: {
          select: {
            fullName: true,
            employeeCode: true,
            role: true,
          },
        },
        qr: {
          include: { location: true },
        },
      },
    });

    // Format for report
    const formattedRecords = records.map((record) => ({
      id: record.id,
      employee: record.user.fullName,
      code: record.user.employeeCode,
      role: record.user.role,
      date: moment(record.attendanceDate).tz(TIMEZONE).format('YYYY-MM-DD'),
      shift: record.shift,
      check_in: record.checkInTime
        ? moment(record.checkInTime).tz(TIMEZONE).format('HH:mm:ss')
        : '-',
      check_out: record.checkOutTime
        ? moment(record.checkOutTime).tz(TIMEZONE).format('HH:mm:ss')
        : '-',
      late_minutes: record.lateMinutes,
      discount: parseFloat(record.discountAmount),
      status: record.status,
      location: record.qr?.location?.name || 'VIRTUAL/DESCONOCIDO',
    }));

    return NextResponse.json({
      success: true,
      count: formattedRecords.length,
      records: formattedRecords,
    });
  } catch (error) {
    console.error('Error in getAllRecords', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
