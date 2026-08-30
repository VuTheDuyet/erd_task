import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'minio';
import { IStorageService, UploadResult } from './storage.interface';

// Production-shaped implementation — not exercised end-to-end in this
// environment (no local Docker/MinIO to connect to), but the same
// IStorageService contract as LocalDiskStorageService, and covered by a
// mocked unit test (minio-storage.service.spec.ts) that asserts the right
// bucket/object calls are made.
@Injectable()
export class MinioStorageService implements IStorageService, OnModuleInit {
  private readonly client: Client;
  private readonly bucket: string;

  constructor(private readonly config: ConfigService) {
    this.bucket = this.config.get<string>('STORAGE_BUCKET') ?? 'multi-tenant-platform';
    this.client = new Client({
      endPoint: this.config.get<string>('MINIO_ENDPOINT') ?? 'localhost',
      port: Number(this.config.get<string>('MINIO_PORT') ?? '9000'),
      useSSL: this.config.get<string>('MINIO_USE_SSL') === 'true',
      accessKey: this.config.get<string>('MINIO_ACCESS_KEY') ?? 'minioadmin',
      secretKey: this.config.get<string>('MINIO_SECRET_KEY') ?? 'minioadmin',
    });
  }

  async onModuleInit(): Promise<void> {
    const exists = await this.client.bucketExists(this.bucket).catch(() => false);
    if (!exists) {
      await this.client.makeBucket(this.bucket);
    }
  }

  async uploadFile(file: Express.Multer.File, storageKey: string): Promise<UploadResult> {
    await this.client.putObject(this.bucket, storageKey, file.buffer, file.buffer.length, {
      'Content-Type': file.mimetype,
    });
    return { storageKey };
  }

  async downloadFile(storageKey: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.bucket, storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  async getSignedUrl(storageKey: string, expiresInSeconds = 3600): Promise<string> {
    return this.client.presignedGetObject(this.bucket, storageKey, expiresInSeconds);
  }

  async deleteFile(storageKey: string): Promise<void> {
    await this.client.removeObject(this.bucket, storageKey);
  }
}
