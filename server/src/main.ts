import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  });

  // Every incoming DTO is validated by class-validator before it reaches a
  // controller. `whitelist` strips unknown properties; `transform` converts
  // plain JSON into typed DTO instances (and coerces e.g. path params).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Consistent JSON envelope for every REST response and error (GraphQL has
  // its own response format and is deliberately left untouched by both).
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('LearnLoop API')
    .setDescription(
      'Micro-learning platform API. REST endpoints documented here; the GraphQL endpoint lives at /graphql.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
  console.log(`LearnLoop API listening on http://localhost:${port}`);
  console.log(`Swagger docs:              http://localhost:${port}/api/docs`);
  console.log(`GraphQL endpoint:          http://localhost:${port}/graphql`);
}

bootstrap();
