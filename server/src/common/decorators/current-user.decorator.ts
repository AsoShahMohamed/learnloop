import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { GqlContextType, GqlExecutionContext } from '@nestjs/graphql';

export interface AuthUser {
  userId: string;
  email: string;
  role: 'ADMIN' | 'LEARNER';
}

/**
 * Injects the authenticated user (set by JwtStrategy.validate) into a handler
 * parameter. Works for both REST controllers and GraphQL resolvers.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request =
      context.getType<GqlContextType>() === 'graphql'
        ? GqlExecutionContext.create(context).getContext().req
        : context.switchToHttp().getRequest();
    return request.user;
  },
);
