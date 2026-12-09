import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { admins, students } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from './crypto.ts';

export interface AuthenticatedAdmin {
  id: number;
  slotNumber: number;
  username: string;
  fullName: string;
  email: string | null;
}

export interface AuthenticatedStudent {
  id: number;
  studentCode: string;
  username: string;
  fullName: string;
  classId: number;
}

export interface AuthRequest extends Request {
  adminUser?: AuthenticatedAdmin;
  studentUser?: AuthenticatedStudent;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

export async function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in as an administrator.' });
    return;
  }

  // First check signed HMAC admin session token
  const session = verifySessionToken(token);
  if (session && session.role === 'admin') {
    try {
      const rows = await db
        .select({
          id: admins.id,
          slotNumber: admins.slotNumber,
          username: admins.username,
          fullName: admins.fullName,
          email: admins.email,
          isActive: admins.isActive,
        })
        .from(admins)
        .where(eq(admins.id, session.id))
        .limit(1);

      const admin = rows[0];
      if (!admin || !admin.isActive) {
        res.status(403).json({ error: 'Administrator account is inactive or unavailable.' });
        return;
      }
      req.adminUser = {
        id: admin.id,
        slotNumber: admin.slotNumber,
        username: admin.username,
        fullName: admin.fullName,
        email: admin.email,
      };
      next();
      return;
    } catch (error) {
      console.error('Admin verification DB error:', error);
      res.status(500).json({ error: 'Unable to verify administrator session.' });
      return;
    }
  }

  // Fallback: verify Firebase ID token if a linked admin uses Google Auth directly
  if (session && session.role === 'student') {
    res.status(403).json({ error: 'Forbidden: Administrator access required.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const byUid = await db
      .select({
        id: admins.id,
        slotNumber: admins.slotNumber,
        username: admins.username,
        fullName: admins.fullName,
        email: admins.email,
        isActive: admins.isActive,
      })
      .from(admins)
      .where(eq(admins.firebaseUid, decoded.uid))
      .limit(1);

    const admin = byUid[0];
    if (!admin || !admin.isActive) {
      res.status(403).json({ error: 'Google account is not authorized as an academy administrator.' });
      return;
    }
    req.adminUser = {
      id: admin.id,
      slotNumber: admin.slotNumber,
      username: admin.username,
      fullName: admin.fullName,
      email: admin.email,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

export async function requireStudent(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to the student portal.' });
    return;
  }

  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  if (session.role !== 'student') {
    res.status(403).json({ error: 'Student portal access requires a student login.' });
    return;
  }

  try {
    const rows = await db
      .select({
        id: students.id,
        studentCode: students.studentCode,
        username: students.username,
        fullName: students.fullName,
        classId: students.classId,
        isActive: students.isActive,
      })
      .from(students)
      .where(eq(students.id, session.id))
      .limit(1);

    const student = rows[0];
    if (!student) {
      res.status(401).json({ error: 'Student account not found.' });
      return;
    }
    if (!student.isActive) {
      res.status(403).json({
        error: 'Your student account is currently inactive. Contact Master Moorthi (9840161381).',
      });
      return;
    }

    req.studentUser = {
      id: student.id,
      studentCode: student.studentCode,
      username: student.username,
      fullName: student.fullName,
      classId: student.classId,
    };
    next();
  } catch (error) {
    console.error('Student verification DB error:', error);
    res.status(500).json({ error: 'Unable to verify student session.' });
  }
}
