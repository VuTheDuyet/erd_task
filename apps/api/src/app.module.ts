import { join } from 'path';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ClsModule } from 'nestjs-cls';
import { ValidationPipe } from '@nestjs/common';
import { PrismaModule } from './common/prisma/prisma.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { CompaniesModule } from './companies/companies.module';
import { DepartmentsModule } from './departments/departments.module';
import { UsersModule } from './users/users.module';
import { RequestsModule } from './requests/requests.module';
import { StorageModule } from './files/storage/storage.module';
import { FilesModule } from './files/files.module';
import { MessagesModule } from './messages/messages.module';
import { QueueModule } from './queue/queue.module';
import { EmailModule } from './email/email.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ActivityLogsModule } from './activity-logs/activity-logs.module';
import { ActivityLogInterceptor } from './common/interceptors/activity-log.interceptor';
import { CacheModule } from './cache/cache.module';
import { TimeEntriesModule } from './time-entries/time-entries.module';
import { CalendarModule } from './calendar/calendar.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardModule } from './dashboard/dashboard.module';

@Module({
  imports: [
    // The monorepo keeps a single .env at the repo root (not per-app — see
    // .env.example), so this is resolved relative to the compiled/ts-node
    // file location rather than assuming cwd. dotenv never overrides a key
    // already present in process.env, which is what lets tests force
    // DATABASE_URL to the test database before this module loads (see
    // test/setup-env.ts).
    ConfigModule.forRoot({ isGlobal: true, envFilePath: join(__dirname, '..', '..', '..', '.env') }),
    ClsModule.forRoot({ global: true, middleware: { mount: true } }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_ACCESS_SECRET'),
        signOptions: { expiresIn: config.get<string>('JWT_ACCESS_EXPIRES_IN') },
      }),
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    CompaniesModule,
    DepartmentsModule,
    UsersModule,
    RequestsModule,
    StorageModule,
    FilesModule,
    MessagesModule,
    QueueModule,
    EmailModule,
    NotificationsModule,
    ActivityLogsModule,
    CacheModule,
    TimeEntriesModule,
    CalendarModule,
    ReportsModule,
    DashboardModule,
  ],
  providers: [
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, transform: true }) },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    // tap()-only — never touches the response value/shape (see
    // activity-log.interceptor.ts). Order relative to ResponseInterceptor
    // doesn't matter for that reason.
    { provide: APP_INTERCEPTOR, useClass: ActivityLogInterceptor },
    // The e2e suite calls /auth/login far more than 5x/min across its
    // cases; rate limiting is a real production concern but not what
    // Phase 2's tenant-isolation/authz tests are exercising, so it's
    // skipped under NODE_ENV=test (set by test/setup-env.ts) rather than
    // tuned around incidentally.
    ...(process.env.NODE_ENV === 'test'
      ? []
      : [{ provide: APP_GUARD, useClass: ThrottlerGuard }]),
    // Order matters: Authentication → Role → Tenant, per
    // docs/AUTH_RBAC_TENANT_STRATEGY.md §2.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
  ],
})
export class AppModule {}
