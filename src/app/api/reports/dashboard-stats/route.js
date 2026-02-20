import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { TIMEZONE } from '@/lib/constants';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/reports/dashboard-stats
 * Get dashboard summary stats: total users, present today, late today.
 * Admin only.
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
    const todayStart = moment().tz(TIMEZONE).startOf('day').toDate();
    const todayEnd = moment().tz(TIMEZONE).endOf('day').toDate();

    // 1. Total active users
    const usersCount = await prisma.user.count({
      where: { isActive: true },
    });

    // 2. Attendance stats for today
    const attendancesToday = await prisma.attendanceRecord.findMany({
      where: {
        attendanceDate: {
          gte: todayStart,
          lte: todayEnd,
        },
      },
      select: { status: true },
    });

    const presentToday = attendancesToday.length;
    const lateToday = attendancesToday.filter((a) => a.status === 'TARDE').length;

    return NextResponse.json({
      success: true,
      data: {
        usersCount,
        presentToday,
        lateToday,
      },
    });
  } catch (error) {
    console.error('Error in getDashboardStats', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
