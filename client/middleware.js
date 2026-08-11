import { NextResponse } from 'next/server';

/* Gates the /admin pages by asking the FastAPI backend whether the session
   cookie is valid (GET /api/auth/me). All auth logic — credentials, cookie
   signing, verification — lives in server/app/auth.py; this middleware only
   forwards the cookie and acts on the answer, so the frontend holds no
   secrets. The admin API routes are enforced by FastAPI regardless; this is
   just the page-level gate. */

const API_URL = process.env.API_URL ?? 'http://localhost:8000';

async function isAuthenticated(request) {
  const cookie = request.headers.get('cookie');
  if (!cookie) return false;
  try {
    const res = await fetch(`${API_URL}/api/auth/me`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data.authenticated === true;
  } catch {
    // Backend unreachable — fail closed; the login page will surface it.
    return false;
  }
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;
  const authed = await isAuthenticated(request);

  if (pathname.startsWith('/admin/login')) {
    // Already signed in? Straight to the console.
    if (authed) {
      return NextResponse.redirect(new URL('/admin', request.url));
    }
    return NextResponse.next();
  }

  if (!authed) {
    return NextResponse.redirect(new URL('/admin/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/admin'],
};
