import type { NextFunction, Request, Response } from 'express';
import type { AdminLoginInput } from '../types/admin.js';
import type { CreateLightPointInput, UpdateLightPointInput } from '../types/lightPoint.js';
import * as adminService from '../services/admin.service.js';

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await adminService.login(req.body as AdminLoginInput);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getLightPoints(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await adminService.getAdminLightPoints();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createLightPoint(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await adminService.createLightPoint(req.body as CreateLightPointInput, req.admin?.id ?? null, req.admin?.username ?? null);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateLightPoint(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await adminService.updateLightPoint(
      req.params.id,
      req.body as UpdateLightPointInput,
      req.admin?.id ?? null,
      req.admin?.username ?? null
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteLightPoint(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await adminService.deleteLightPoint(req.params.id, req.admin?.id ?? null, req.admin?.username ?? null);
    res.json({ success: true, message: 'Svetelný bod bol odstránený' });
  } catch (err) {
    next(err);
  }
}
