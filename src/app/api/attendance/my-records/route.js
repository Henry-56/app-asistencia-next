import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/attendance/my-records
 * Get the authenticated user's own attendance records with optional date filter.
 * Query params: start_date, end_date, limit (default 30)
 */
export async function GET(request) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }

  try {
    const { searchParams } = request.nextUrl;
    const start_date = searchParams.get('start_date');
    const end_date = searchParams.get('end_date');
    const limit = parseInt(searchParams.get('limit') || '30', 10);

    const where = { userId: user.userId };

    if (start_date && end_date) {
      where.attendanceDate = {
        gte: new Date(start_date),
        lte: new Date(end_date),
      };
    }

    const records = await prisma.attendanceRecord.findMany({
      where,
      orderBy: { attendanceDate: 'desc' },
      take: limit,
      include: {
        qr: {
          include: { location: true },
        },
      },
    });

    return NextResponse.json({
      success: true,
      records,
    });
  } catch (error) {
    console.error('Error in getMyRecords', {
      error: error.message,
      stack: error.stack,
      userId: user.userId,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
