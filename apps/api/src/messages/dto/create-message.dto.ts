import { IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { MessageType } from '@prisma/client';

export class CreateMessageDto {
  // Required unless at least one file is attached — checked in
  // MessagesService, since that depends on the parsed multipart files,
  // not just this DTO's own fields.
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content?: string;

  @IsOptional()
  @IsEnum(MessageType)
  type?: MessageType;

  @IsOptional()
  @IsUUID()
  parentId?: string;
}
