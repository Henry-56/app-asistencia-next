import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { v4 as uuidv4 } from 'uuid';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

/**
 * POST /api/qr/fixed
 * Get or create a fixed (permanent) QR for a given shift.
 * Body: { shift: 'AM' | 'PM' }
 * Admin only.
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
    const { shift } = await request.json();

    if (!['AM', 'PM'].includes(shift)) {
      return NextResponse.json(
        { error: 'INVALID_SHIFT', message: 'Shift must be AM or PM' },
        { status: 400 }
      );
    }

    const location = await prisma.location.findFirst({
      where: { isActive: true },
    });

    if (!location) {
      return NextResponse.json({ error: 'NO_LOCATION' }, { status: 404 });
    }

    // Find existing fixed QR for this shift
    let qr = await prisma.qRCode.findFirst({
      where: {
        isFixed: true,
        shift: shift,
        qrType: 'IN', // Dummy type used for storage
      },
    });

    if (!qr) {
      // Create permanent QR
      qr = await prisma.qRCode.create({
        data: {
          qrToken: uuidv4(),
          qrDate: new Date(), // Dummy date
          qrType: 'IN',
          shift: shift,
          locationId: location.id,
          validFrom: new Date(),
          validUntil: new Date(new Date().setFullYear(2099)), // Far future
          isFixed: true,
        },
      });
    }

    const qrDataUrl = await QRCode.toDataURL(qr.qrToken, { width: 400 });

    return NextResponse.json({
      success: true,
      shift: shift,
      qr_token: qr.qrToken,
      qr_data_url: qrDataUrl,
    });
  } catch (error) {
    console.error('Error in getOrCreateFixedQR', {
      error: error.message,
      stack: error.stack,
    });
    return NextResponse.json({ error: 'INTERNAL_SERVER_ERROR' }, { status: 500 });
  }
}
