import { BadRequestException } from '@nestjs/common';
import { ZodTypeAny, z } from 'zod';

/** Valida un cuerpo con Zod y devuelve un error 400 estable con los problemas por campo. */
export function parse<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return r.data;
}
