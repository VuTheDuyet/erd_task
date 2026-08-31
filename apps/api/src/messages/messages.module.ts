import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { buildMulterOptions } from '../common/interceptors/file.interceptor';
import { RequestsModule } from '../requests/requests.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RequestMessagesController } from './request-messages.controller';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

@Module({
  imports: [
    RequestsModule,
    NotificationsModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: buildMulterOptions,
    }),
  ],
  controllers: [RequestMessagesController, MessagesController],
  providers: [MessagesService],
})
export class MessagesModule {}
