import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { buildMulterOptions } from '../common/interceptors/file.interceptor';
import { RequestsModule } from '../requests/requests.module';
import { RequestFilesController } from './request-files.controller';
import { MessageFilesController } from './message-files.controller';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  imports: [
    RequestsModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: buildMulterOptions,
    }),
  ],
  controllers: [RequestFilesController, MessageFilesController, FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
