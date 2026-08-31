import { Module } from '@nestjs/common';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [ActivityLogsModule],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
