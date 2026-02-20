import { NextResponse } from 'next/server';
import moment from 'moment-timezone';
import prisma from '@/lib/prisma';
import { haversineDistance } from '@/lib/haversine';
import { calcLateAndDiscount } from '@/lib/calcLateAndDiscount';
import { GPS_ACCURACY_THRESHOLD, SCAN_WINDOWS, TIMEZONE } from '@/lib/constants';
import { getAuthUser } from '@/lib/auth';

/**
 * Helper: Audit logging
 */
async function logAudit(userId, qrId, action, reason, lat, lng, accuracy, request) {
  try {
    await prisma.auditLog.create({
      data: {
        userId,
        qrId,
        action,
        reason,
        latitude: lat ? parseFloat(lat) : null,
        longitude: lng ? parseFloat(lng) : null,
        accuracyM: accuracy ? parseFloat(accuracy) : null,
        ipAddress:
          request.headers.get('x-forwarded-for') ||
          request.headers.get('x-real-ip') ||
          null,
        userAgent: request.headers.get('user-agent'),
      },
    });
  } catch (error) {
    console.error('Error creating audit log', error.message);
  }
}

/**
 * POST /api/attendance/scan
 * Scan QR and register attendance.
 * Validates GPS, geofence (haversine), schedule, time windows, calculates late/discount.
 */
export async function POST(request) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'NO_TOKEN' }, { status: 401 });
  }

  const userId = user.userId;
  let latitude, longitude, accuracy_m, qr_token;

  try {
    const body = await request.json();
    ({ qr_token, latitude, longitude, accuracy_m } = body);
  } catch {
    return NextResponse.json(
      { error: 'INVALID_BODY', message: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  const serverTime = moment.tz(TIMEZONE);

  try {
    // 1. Validate required fields
    if (
      !qr_token ||
      latitude === undefined ||
      longitude === undefined ||
      accuracy_m === undefined
    ) {
      await logAudit(userId, null, 'SCAN_FAIL', 'MISSING_FIELDS', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        {
          error: 'MISSING_FIELDS',
          message: 'QR token, latitud, longitud y accuracy son requeridos',
        },
        { status: 400 }
      );
    }

    // 2. Validate QR exists
    const qr = await prisma.qRCode.findUnique({
      where: { qrToken: qr_token },
      include: { location: true },
    });

    if (!qr) {
      await logAudit(userId, null, 'SCAN_FAIL', 'INVALID_QR_TOKEN', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        { error: 'INVALID_QR_TOKEN', message: 'Codigo QR invalido' },
        { status: 400 }
      );
    }

    // 3. Get user from DB
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!dbUser || !dbUser.isActive) {
      await logAudit(userId, qr.id, 'SCAN_FAIL', 'USER_INACTIVE', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        { error: 'USER_INACTIVE', message: 'Usuario inactivo' },
        { status: 403 }
      );
    }

    // --- DATE AND VALIDATION LOGIC ---
    let attendanceDate = qr.qrDate; // Default for dynamic
    let isExpired = false;
    let scheduledStartTime = null;

    // Determine target date: for fixed QR it is TODAY, for dynamic it is qr.qrDate
    let targetDate = qr.qrDate;
    if (qr.isFixed) {
      targetDate = serverTime.toDate();
    }

    // Map DayOfWeek for Schedule (1=Monday ... 7=Sunday)
    const currentIsoDay = moment(targetDate).tz(TIMEZONE).isoWeekday();

    // If FIXED, validate user schedule and time windows
    if (qr.isFixed) {
      // Validate Schedule
      const schedule = await prisma.userSchedule.findUnique({
        where: {
          userId_dayOfWeek_shift: {
            userId: userId,
            dayOfWeek: currentIsoDay,
            shift: qr.shift,
          },
        },
      });

      if (!schedule || !schedule.isActive) {
        await logAudit(userId, qr.id, 'SCAN_FAIL', 'SCHEDULE_MISMATCH', latitude, longitude, accuracy_m, request);
        return NextResponse.json(
          {
            error: 'SCHEDULE_MISMATCH',
            message: 'No tiene turno programado para hoy en este horario.',
          },
          { status: 403 }
        );
      }

      // Check if user already has a check-in for today in this shift
      const existingRecord = await prisma.attendanceRecord.findFirst({
        where: {
          userId: userId,
          attendanceDate: {
            gte: moment(targetDate).tz(TIMEZONE).startOf('day').toDate(),
            lte: moment(targetDate).tz(TIMEZONE).endOf('day').toDate(),
          },
          shift: qr.shift,
        },
      });

      const actionType = existingRecord ? 'OUT' : 'IN';
      const windowKey = `${actionType}_${qr.shift}`; // e.g. IN_AM, OUT_PM
      const windowCfg = SCAN_WINDOWS[windowKey];

      // Use schedule start time for late calculation
      scheduledStartTime = schedule.startTime || null;

      if (!windowCfg) {
        isExpired = true;
      } else {
        const checkTimeStart = windowCfg.from;
        const checkTimeEnd = windowCfg.until;
        const todayStr = moment(targetDate).tz(TIMEZONE).format('YYYY-MM-DD');
        const startWindow = moment.tz(`${todayStr} ${checkTimeStart}`, TIMEZONE);
        const endWindow = moment.tz(`${todayStr} ${checkTimeEnd}`, TIMEZONE);

        if (!serverTime.isBetween(startWindow, endWindow, null, '[]')) {
          const isEarly = serverTime.isBefore(startWindow);

          await logAudit(userId, qr.id, 'SCAN_FAIL', 'OUT_OF_WINDOW', latitude, longitude, accuracy_m, request);
          return NextResponse.json(
            {
              error: 'OUT_OF_WINDOW',
              message: isEarly
                ? `Aun no es hora de marcar. Inicio: ${checkTimeStart}`
                : `El horario de marcacion ha terminado. Fin: ${checkTimeEnd}`,
            },
            { status: 410 }
          );
        }
      }

      // Override qrDate with current date for the record
      attendanceDate = targetDate;
      // Override qrType for downstream logic
      qr.qrType = actionType; // 'IN' or 'OUT'
    } else {
      // Legacy logic (Dynamic QR) - only if NOT Fixed
      if (dbUser.role === 'PRACTICANTE') {
        const serverDateStr = serverTime.format('YYYY-MM-DD');
        const qrDateStr = moment.utc(qr.qrDate).format('YYYY-MM-DD');
        const isSameDay = serverDateStr === qrDateStr;
        const validFromMoment = moment(qr.validFrom).tz(TIMEZONE);
        const isTooEarly = serverTime.isBefore(validFromMoment);

        if (!isSameDay || isTooEarly) {
          isExpired = true;
        }
      } else {
        // Colaboradores / Admin (Dynamic)
        if (serverTime.isBefore(qr.validFrom) || serverTime.isAfter(qr.validUntil)) {
          isExpired = true;
        }
      }
    }

    // Check universal expiration
    if (isExpired) {
      await logAudit(userId, qr.id, 'SCAN_FAIL', 'QR_EXPIRED', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        { error: 'QR_EXPIRED', message: 'Codigo QR expirado o invalido' },
        { status: 410 }
      );
    }

    // 5. Validate GPS accuracy
    if (accuracy_m > GPS_ACCURACY_THRESHOLD) {
      await logAudit(userId, qr.id, 'SCAN_FAIL', 'GPS_ACCURACY_TOO_LOW', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        {
          error: 'GPS_ACCURACY_TOO_LOW',
          message: `Senal GPS insuficiente (${accuracy_m}m).`,
          accuracy: accuracy_m,
          threshold: GPS_ACCURACY_THRESHOLD,
        },
        { status: 422 }
      );
    }

    // 6. Validate geofence (haversine distance)
    const distance = haversineDistance(
      parseFloat(latitude),
      parseFloat(longitude),
      parseFloat(qr.location.latitude),
      parseFloat(qr.location.longitude)
    );

    const allowedRadius = qr.location.radiusMeters;
    if (distance > allowedRadius) {
      await logAudit(userId, qr.id, 'SCAN_FAIL', 'LOCATION_OUT_OF_RANGE', latitude, longitude, accuracy_m, request);
      return NextResponse.json(
        {
          error: 'LOCATION_OUT_OF_RANGE',
          message: 'Esta fuera del area permitida',
          distance_meters: Math.round(distance),
          max_allowed: allowedRadius,
        },
        { status: 403 }
      );
    }

    // 7. Find or create attendance record
    const startOfDay = moment(attendanceDate).tz(TIMEZONE).startOf('day').toDate();
    const endOfDay = moment(attendanceDate).tz(TIMEZONE).endOf('day').toDate();

    let attendance = await prisma.attendanceRecord.findFirst({
      where: {
        userId: userId,
        attendanceDate: {
          gte: startOfDay,
          lte: endOfDay,
        },
        shift: qr.shift,
      },
    });

    // 8. IN/OUT logic
    if (qr.qrType === 'IN') {
      // Validate duplicate check-in
      if (attendance && attendance.checkInTime) {
        await logAudit(userId, qr.id, 'SCAN_FAIL', 'DUPLICATE_CHECK_IN', latitude, longitude, accuracy_m, request);
        return NextResponse.json(
          { error: 'DUPLICATE_CHECK_IN', message: 'Ya registro entrada en este turno' },
          { status: 409 }
        );
      }

      const { lateMinutes, discountAmount, status } = calcLateAndDiscount(
        qr.shift,
        serverTime,
        dbUser.role,
        scheduledStartTime
      );

      if (!attendance) {
        attendance = await prisma.attendanceRecord.create({
          data: {
            userId: userId,
            qrId: qr.id,
            attendanceDate: startOfDay, // Normalize to date only
            shift: qr.shift,
            checkInTime: serverTime.toDate(),
            checkInLat: parseFloat(latitude),
            checkInLng: parseFloat(longitude),
            checkInAccuracyM: parseFloat(accuracy_m),
            lateMinutes,
            discountAmount,
            status,
          },
        });
      } else {
        // Edge case: record exists but no checkInTime
        attendance = await prisma.attendanceRecord.update({
          where: { id: attendance.id },
          data: {
            checkInTime: serverTime.toDate(),
            checkInLat: parseFloat(latitude),
            checkInLng: parseFloat(longitude),
            checkInAccuracyM: parseFloat(accuracy_m),
            lateMinutes,
            discountAmount,
            status,
          },
        });
      }

      await logAudit(userId, qr.id, 'SCAN_SUCCESS', 'CHECK_IN', latitude, longitude, accuracy_m, request);
      return NextResponse.json({
        success: true,
        message:
          lateMinutes > 0
            ? `Entrada registrada (${lateMinutes} min tarde)`
            : 'Entrada registrada exitosamente',
        data: {
          attendance_id: attendance.id,
          type: 'IN',
          shift: qr.shift,
          timestamp: attendance.checkInTime,
          late_minutes: lateMinutes,
          discount_amount: parseFloat(discountAmount),
          status: status,
        },
      });
    } else if (qr.qrType === 'OUT') {
      if (!attendance || !attendance.checkInTime) {
        await logAudit(userId, qr.id, 'SCAN_FAIL', 'CHECK_IN_REQUIRED', latitude, longitude, accuracy_m, request);
        return NextResponse.json(
          { error: 'CHECK_IN_REQUIRED', message: 'Debe registrar entrada antes de la salida' },
          { status: 400 }
        );
      }

      if (attendance.checkOutTime) {
        await logAudit(userId, qr.id, 'SCAN_FAIL', 'DUPLICATE_CHECK_OUT', latitude, longitude, accuracy_m, request);
        return NextResponse.json(
          { error: 'DUPLICATE_CHECK_OUT', message: 'Ya registro salida en este turno' },
          { status: 409 }
        );
      }

      attendance = await prisma.attendanceRecord.update({
        where: { id: attendance.id },
        data: {
          checkOutTime: serverTime.toDate(),
          checkOutLat: parseFloat(latitude),
          checkOutLng: parseFloat(longitude),
          checkOutAccuracyM: parseFloat(accuracy_m),
        },
      });

      await logAudit(userId, qr.id, 'SCAN_SUCCESS', 'CHECK_OUT', latitude, longitude, accuracy_m, request);
      return NextResponse.json({
        success: true,
        message: 'Salida registrada exitosamente',
        data: {
          attendance_id: attendance.id,
          type: 'OUT',
          shift: qr.shift,
          timestamp: attendance.checkOutTime,
        },
      });
    }

    // If qrType is neither IN nor OUT (should not happen)
    return NextResponse.json(
      { error: 'INVALID_QR_TYPE', message: 'Tipo de QR invalido' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error in scanQR', {
      error: error.message,
      stack: error.stack,
      userId,
      qrToken: qr_token,
    });
    await logAudit(userId, null, 'SCAN_FAIL', 'SERVER_ERROR', latitude, longitude, accuracy_m, request);
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
