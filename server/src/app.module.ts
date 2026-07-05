import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { CoursesModule } from './courses/courses.module';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { ProgressModule } from './progress/progress.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    // Loads .env and exposes ConfigService app-wide.
    ConfigModule.forRoot({ isGlobal: true }),

    // Code-first GraphQL: the SDL schema is generated from the @ObjectType /
    // @Resolver classes at boot (in memory — `true` avoids writing a file,
    // which matters because the production container runs as a non-root user
    // on a read-only source tree). `context` forwards the express request so
    // the JWT guard can read the Authorization header on resolvers too.
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      sortSchema: true,
      context: ({ req }: { req: unknown }) => ({ req }),
    }),

    PrismaModule,
    RedisModule,
    AuthModule,
    CoursesModule,
    ProgressModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: authentication first, then role checks.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
