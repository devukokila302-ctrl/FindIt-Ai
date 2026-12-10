import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles } from '../db/schema.ts';

export type ProfileRow = typeof profiles.$inferSelect;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: ProfileRow;
}

export function isConfiguredAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  const configured = (process.env['ADMIN_EMAIL'] || 'devukokila302@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return configured.includes(email.trim().toLowerCase());
}

export async function getOrCreateProfile(decoded: DecodedIdToken): Promise<ProfileRow> {
  const email = (decoded.email || '').trim().toLowerCase();
  const displayName = decoded.name || (email ? email.split('@')[0] : 'Community Detective');
  const avatarUrl = decoded.picture || '';
  const shouldBeAdmin = isConfiguredAdminEmail(email);

  try {
    const existing = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, decoded.uid))
      .limit(1);

    if (existing.length > 0) {
      const current = existing[0];
      if (shouldBeAdmin && current.role !== 'admin') {
        const updated = await db
          .update(profiles)
          .set({ role: 'admin', updatedAt: new Date() })
          .where(eq(profiles.id, current.id))
          .returning();
        return updated[0];
      }
      return current;
    }

    const inserted = await db
      .insert(profiles)
      .values({
        uid: decoded.uid,
        email: email || `${decoded.uid}@users.findit.local`,
        fullName: displayName,
        avatarUrl,
        role: shouldBeAdmin ? 'admin' : 'user',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email: email || `${decoded.uid}@users.findit.local`,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database profile upsert failed:', error);
    throw new Error('Authentication profile sync failed.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  try {
    const profile = await getOrCreateProfile(decoded);
    if (profile.isSuspended) {
      res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
      return;
    }
    req.user = decoded;
    req.profile = profile;
    next();
  } catch (error) {
    console.error('Profile sync error after auth verification:', error);
    res.status(503).json({ error: 'Database connection issue while syncing your profile. Please try again.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        const profile = await getOrCreateProfile(decoded);
        if (!profile.isSuspended) {
          req.user = decoded;
          req.profile = profile;
        }
      } catch {
        // Ignore invalid optional auth
      }
    }
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.profile || req.profile.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges are required for this action.' });
    return;
  }
  next();
};
