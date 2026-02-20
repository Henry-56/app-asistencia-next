import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { TIMEZONE, COLABORADOR_DISCOUNTS } from '@/lib/constants';

/**
 * GET /api/cron/mark-absences
 * Called by Vercel Cron to automatically mark absences.
 * Verifies CRON_SECRET from Authorization header.
 * Query params: shift (optional, defaults to both AM and PM)
 */
export async function GET(request) {
  // Verify CRON_SECRET from Authorization header
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    console.error('CRON: CRON_SECRET not configured');
    return NextResponse.json({ error: 'SERVER_MISCONFIGURED' }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  try {
    const { searchParams } = request.nextUrl;
    const shiftParam = searchParams.get('shift');

    // If shift is specified, only mark that shift; otherwise mark both
    const shiftsToProcess = shiftParam
      ? [shiftParam]
      : ['AM', 'PM'];

    const results = [];

    for (const shift of shiftsToProcess) {
      const result = await markDailyAbsences(shift);
      results.push(result);
    }

    return NextResponse.json({
      success: true,
      results,
    });
  } catch (error) {
    console.error('CRON: Error in mark-absences endpoint', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

/**
 * Mark daily absences for users who did not register attendance.
 * @param {string} shift - 'AM' or 'PM'
 * @returns {Promise<{success: boolean, date: string, shift: string, totalUsers: number, absencesMarked: number}>}
 */
async function markDailyAbsences(shift) {
  try {
    const today = moment.tz(TIMEZONE).format('YYYY-MM-DD');
    const dayOfWeek = moment.tz(TIMEZONE).day(); // 0=Sunday, 1=Monday, ...

    console.log(`CRON: Starting absence marking for ${shift}`, { date: today, dayOfWeek });

    // 1. Get users with active schedule for today and this shift
    const usersWithSchedule = await prisma.userSchedule.findMany({
      where: {
        dayOfWeek: dayOfWeek,
        shift: shift,
        isActive: true,
        user: {
          isActive: true,
        },
      },
      include: {
        user: true,
      },
    });

    console.log(`CRON: Found ${usersWithSchedule.length} users with schedule for ${shift}`);

    let absencesMarked = 0;

    // 2. For each user, check if they already have a record for today
    for (const schedule of usersWithSchedule) {
      const userId = schedule.userId;
      const scheduleUser = schedule.user;

      // Check if record already exists for today in this shift
      const existingRecord = await prisma.attendanceRecord.findFirst({
        where: {
          userId: userId,
          attendanceDate: today,
          shift: shift,
        },
      });

      // If no record, create one with FALTA status
      if (!existingRecord) {
        const discountAmount =
          scheduleUser.role === 'COLABORADOR'
            ? COLABORADOR_DISCOUNTS.ABSENCE
            : 0;

        await prisma.attendanceRecord.create({
          data: {
            userId: userId,
            attendanceDate: today,
            shift: shift,
            status: 'FALTA',
            lateMinutes: 0,
            discountAmount: discountAmount,
            isJustified: false,
          },
        });

        // Create audit log entry
        await prisma.auditLog.create({
          data: {
            userId: userId,
            action: 'AUTO_ABSENCE',
            reason: `Marcado automaticamente como falta - Sin registro en turno ${shift}`,
            metadata: {
              date: today,
              shift: shift,
              discount: discountAmount,
            },
          },
        });

        absencesMarked++;
        console.log('CRON: Absence marked automatically', {
          userId,
          userName: scheduleUser.fullName,
          shift,
          discount: discountAmount,
        });
      }
    }

    console.log(`CRON: Completed - ${absencesMarked} absences marked for ${shift}`, {
      date: today,
      shift,
      totalUsers: usersWithSchedule.length,
      absencesMarked,
    });

    return {
      success: true,
      date: today,
      shift,
      totalUsers: usersWithSchedule.length,
      absencesMarked,
    };
  } catch (error) {
    console.error('CRON: Error marking automatic absences', {
      error: error.message,
      stack: error.stack,
      shift,
    });
    throw error;
  }
}
