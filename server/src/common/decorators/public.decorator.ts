import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route/resolver as reachable without a JWT. The global JwtAuthGuard
 * checks for this metadata and skips authentication when present.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
