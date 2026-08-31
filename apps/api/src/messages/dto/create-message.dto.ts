import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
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

  // Structured, not parsed from "@name" in free text — see the Phase 5
  // plan for why (unreliable without a rich-text client that emits a
  // known token format). One MessageMention row is created per id, each
  // validated to belong to the same tenant as the request.
  // A multipart form field sent once arrives as a plain string, not a
  // 1-element array — normalize so validation always sees an array.
  @Transform(({ value }) => (value === undefined ? value : Array.isArray(value) ? value : [value]))
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  mentionedUserIds?: string[];
}
