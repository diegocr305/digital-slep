import { SetMetadata } from '@nestjs/common';

export const CLAVEUNICA_CLIENT = Symbol('CLAVEUNICA_CLIENT');
export const GOOGLE_CLIENT = Symbol('GOOGLE_CLIENT');
export const Public = () => SetMetadata('public', true);
