import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { TIMEZONE } from '@/lib/constants';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/reports/day
 * Get detailed breakdown of all users for a specific day.
 * Query params: date, locationId (optional)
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
    const date = searchParams.get('date');

    if (!date) {
      return NextResponse.json({ error: 'MISSING_DATE' }, { status: 400 });
    }

    const targetDateStr = String(date);
    // Use UTC for DB query to match @db.Date storage
    const startUtc = moment.utc(targetDateStr).startOf('day');
    const endUtc = moment.utc(targetDateStr).endOf('day');

    // For shift calculation, use the weekday of the provided date
    const targetMoment = moment(targetDateStr);
    const dayOfWeekIso = targetMoment.isoWeekday();

    // 1. Get active users
    const users = await prisma.user.findMany({
      where: { isActive: true },
      include: { schedules: true },
      orderBy: { fullName: 'asc' },
    });

    // 2. Get attendance records for the day
    const attendances = await prisma.attendanceRecord.findMany({
      where: {
        attendanceDate: {
          gte: startUtc.toDate(),
          lte: endUtc.toDate(),
        },
      },
      include: { qr: { include: { location: true } } },
    });

    const report = [];

    for (const u of users) {
      const userShifts = u.schedules.filter(
        (s) => s.dayOfWeek === dayOfWeekIso && s.isActive
      );
      const processedShifts = new Set();

      // Add scheduled rows
      for (const s of userShifts) {
        processedShifts.add(s.shift);
        const record = attendances.find(
          (a) => a.userId === u.id && a.shift === s.shift
        );

        let status = 'FALTA';
        let info = {};

        if (record) {
          status = record.status;
          info = {
            id: record.id,
            check_in: record.checkInTime,
            late_minutes: record.lateMinutes,
            discount: record.discountAmount,
            location: record.qr?.location?.name,
          };
        } else {
          // If future date, mark as PENDIENTE
          if (targetMoment.isAfter(moment().tz(TIMEZONE), 'day')) {
            status = 'PENDIENTE';
          }
        }

        report.push({
          userId: u.id,
          fullName: u.fullName,
          role: u.role,
          shift: s.shift,
          status,
          ...info,
        });
      }

      // Check EXTRA records (not in scheduled shifts)
      const extraRecords = attendances.filter(
        (a) => a.userId === u.id && !processedShifts.has(a.shift)
      );
      for (const record of extraRecords) {
        report.push({
          userId: u.id,
          fullName: u.fullName,
          role: u.role,
          shift: record.shift,
          status: record.status,
          extra: true,
          id: record.id,
          check_in: record.checkInTime,
          late_minutes: record.lateMinutes,
          discount: record.discountAmount,
          location: record.qr?.location?.name,
        });
      }
    }

    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    console.error('Error in getDailyDetail', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
