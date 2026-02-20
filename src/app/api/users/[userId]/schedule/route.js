import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * GET /api/users/[userId]/schedule
 * Get a user's active schedule.
 * Admin only.
 */
export async function GET(request, { params }) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const { userId } = await params;

    const schedule = await prisma.userSchedule.findMany({
      where: { userId, isActive: true },
      orderBy: [{ dayOfWeek: 'asc' }, { shift: 'asc' }],
    });

    return NextResponse.json({
      success: true,
      data: schedule,
    });
  } catch (error) {
    console.error('Error getting schedule', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}

/**
 * PUT /api/users/[userId]/schedule
 * Replace a user's full schedule.
 * Body: { schedule: [{ dayOfWeek: 1, shift: 'AM', isActive: true, startTime, endTime }, ...] }
 * Admin only.
 */
export async function PUT(request, { params }) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const { userId } = await params;
    const { schedule } = await request.json();

    if (!Array.isArray(schedule)) {
      return NextResponse.json(
        { error: 'INVALID_FORMAT', message: 'Schedule must be an array' },
        { status: 400 }
      );
    }

    // Transaction: delete all existing and create new ones
    await prisma.$transaction(async (tx) => {
      // Delete all existing schedule items for this user
      await tx.userSchedule.deleteMany({
        where: { userId },
      });

      // Create new schedule items
      if (schedule.length > 0) {
        await tx.userSchedule.createMany({
          data: schedule.map((item) => ({
            userId,
            dayOfWeek: item.dayOfWeek,
            shift: item.shift,
            isActive: item.isActive ?? true,
            startTime: item.startTime || null,
            endTime: item.endTime || null,
          })),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Schedule updated successfully',
    });
  } catch (error) {
    console.error('Error updating schedule', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
