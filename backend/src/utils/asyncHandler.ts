import type { NextFunction, Request, Response } from 'express';

/** Express 4 does not notice a rejected promise: this hands the error to the error middleware. */
export function asyncHandler(run: (request: Request, response: Response) => Promise<void>) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    try {
      await run(request, response);
    } catch (error) {
      next(error);
    }
  };
}
