// Shared response envelope, §19 of the master spec. apps/api's
// ResponseInterceptor / HttpExceptionFilter produce exactly this shape;
// apps/web's api client types against it.
export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
