import { NextResponse } from 'next/server';

// Note: jsonwebtoken doesn't work in Next.js middleware (Edge runtime).
// We do a simple base64 decode of the JWT payload to get the role.
// The actual verification happens in the API route handlers.

export function middleware(request) {
  const token = request.cookies.get('auth_token')?.value;
  const { pathname } = request.nextUrl;

  // Public routes - allow without token
  if (pathname === '/' || pathname.startsWith('/api/auth/login') || pathname.startsWith('/api/auth/register')) {
    // If user has token and tries to access login page, redirect to appropriate page
    if (pathname === '/' && token) {
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        if (payload.role === 'ADMIN') return NextResponse.redirect(new URL('/dashboard', request.url));
        return NextResponse.redirect(new URL('/scan', request.url));
      } catch {
        // Invalid token, let them stay on login
      }
    }
    return NextResponse.next();
  }

  // Protected routes need token
  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'NO_TOKEN_PROVIDED' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/', request.url));
  }

  // Role-based protection for page routes
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));

    if (pathname.startsWith('/dashboard') && payload.role !== 'ADMIN') {
      return NextResponse.redirect(new URL('/', request.url));
    }
    if (pathname.startsWith('/scan') && !['COLABORADOR', 'PRACTICANTE'].includes(payload.role)) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  } catch {
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.json|icons).*)'],
};
