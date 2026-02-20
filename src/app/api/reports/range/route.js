import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { TIMEZONE } from '@/lib/constants';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/reports/range
 * Get daily attendance stats for a date range.
 * Query params: start, end, locationId (optional)
 * Returns: { date: 'YYYY-MM-DD', present: 5, late: 2, absent: 1 } per day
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
    const { searchParams } = request.nextUrl;
    const start = searchParams.get('start');
    const end = searchParams.get('end');

    if (!start || !end) {
      return NextResponse.json(
        { error: 'MISSING_DATES', message: 'Start and End dates are required' },
        { status: 400 }
      );
    }

    // Use UTC for DB querying to ensure we catch all records stored as 'YYYY-MM-DD 00:00:00 UTC'
    const startDateUtc = moment.utc(start).startOf('day');
    const endDateUtc = moment.utc(end).endOf('day');

    // Loop logic uses input dates (YYYY-MM-DD)
    const viewStartDate = moment(start);
    const viewEndDate = moment(end);
    const daysDiff = viewEndDate.diff(viewStartDate, 'days') + 1;

    if (daysDiff > 31) {
      return NextResponse.json(
        { error: 'RANGE_TOO_LONG', message: 'Max 31 days' },
        { status: 400 }
      );
    }

    // 1. Get active users with their schedules
    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: { schedules: true },
    });

    // 2. Get attendance records in the range (UTC)
    const attendances = await prisma.attendanceRecord.findMany({
      where: {
        attendanceDate: {
          gte: startDateUtc.toDate(),
          lte: endDateUtc.toDate(),
        },
      },
      select: {
        userId: true,
        attendanceDate: true,
        shift: true,
        status: true,
      },
    });

    const stats = [];
    let currentDate = viewStartDate.clone();

    for (let i = 0; i < daysDiff; i++) {
      const dateStr = currentDate.format('YYYY-MM-DD');
      const dayOfWeekIso = currentDate.isoWeekday(); // 1=Mon

      // Filter records for this specific date (comparing against UTC date string)
      const dayRecords = attendances.filter(
        (a) => moment.utc(a.attendanceDate).format('YYYY-MM-DD') === dateStr
      );

      // Count explicit statuses from actual records
      const presentCount = dayRecords.filter((r) => r.status === 'PRESENTE').length;
      const lateCount = dayRecords.filter((r) => r.status === 'TARDE').length;
      const explicitAbsentCount = dayRecords.filter((r) => r.status === 'FALTA').length;

      // Calculate IMPLIED absences (Scheduled but no record)
      let impliedAbsentCount = 0;
      const isPastOrToday = currentDate.isSameOrBefore(moment().tz(TIMEZONE), 'day');

      if (isPastOrToday) {
        for (const u of users) {
          const userShifts = u.schedules.filter(
            (s) => s.dayOfWeek === dayOfWeekIso && s.isActive
          );

          for (const shift of userShifts) {
            const hasRecord = dayRecords.some(
              (r) => r.userId === u.id && r.shift === shift.shift
            );
            if (!hasRecord) {
              impliedAbsentCount++;
            }
          }
        }
      }

      stats.push({
        date: dateStr,
        present: presentCount,
        late: lateCount,
        absent: explicitAbsentCount + impliedAbsentCount,
      });

      currentDate.add(1, 'days');
    }

    return NextResponse.json({ success: true, data: stats });
  } catch (error) {
    console.error('Error in getRangeStats', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
