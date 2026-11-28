import { timingSafeEqual } from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import { researchCacheToken } from '@vehicles-marketplace/config';

export function POST(request: Request) {
  const secret = process.env.AUTH_SECRET;
  const authorization = request.headers.get('authorization');
  if (!secret || !authorization?.startsWith('Bearer ')) return new Response(null, { status: 401 });

  const token = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(researchCacheToken(secret));
  if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
    return new Response(null, { status: 401 });
  }
  revalidateTag('research-catalogue', { expire: 0 });
  revalidatePath('/research', 'layout');
  return new Response(null, { status: 204 });
}
