export interface UploadResult {
  storageKey: string;
}

// Shared contract for every storage backend (local disk for this
// environment, MinIO/S3 in an environment with Docker/real cloud creds).
// FilesService only ever talks to this interface — swapping
// STORAGE_DRIVER never touches call sites.
export interface IStorageService {
  uploadFile(file: Express.Multer.File, storageKey: string): Promise<UploadResult>;
  downloadFile(storageKey: string): Promise<Buffer>;
  getSignedUrl(storageKey: string, expiresInSeconds?: number): Promise<string>;
  deleteFile(storageKey: string): Promise<void>;
}

export const STORAGE_SERVICE = 'STORAGE_SERVICE';
