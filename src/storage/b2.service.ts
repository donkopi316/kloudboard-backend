import {
  Injectable,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getMaxUploadBytes } from '../common/upload-limits';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  type GetObjectCommandInput,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const B2_BUCKETS = {
  DRIVE_FILES: 'kloudboard-drive-files',
  CHAT_ATTACHMENTS: 'kloudboard-chat-attachments',
  USER_AVATARS: 'kloudboard-user-avatars',
  PROJECT_LOGOS: 'kloudboard-project-logos',
  DOCUMENT_IMAGES: 'kloudboard-document-images',
} as const;

export type B2Bucket = (typeof B2_BUCKETS)[keyof typeof B2_BUCKETS];

@Injectable()
export class B2Service {
  private s3Client: S3Client;

  private readonly ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'application/pdf',
    'text/plain',
    'text/csv',
    'text/markdown',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/wav',
    'audio/ogg',
    'audio/webm',
  ]);

  constructor(private configService: ConfigService) {
    const endpoint = this.configService.get<string>('B2_ENDPOINT');
    const accessKeyId = this.configService.get<string>('B2_APPLICATION_KEY_ID');
    const secretAccessKey =
      this.configService.get<string>('B2_APPLICATION_KEY');
    const region = this.configService.get<string>('B2_REGION');

    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'Missing B2 configuration. Required: B2_ENDPOINT, B2_APPLICATION_KEY_ID, B2_APPLICATION_KEY',
      );
    }

    this.s3Client = new S3Client({
      endpoint,
      region: region || 'us-west-004',
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      forcePathStyle: true,
    });
  }


  async uploadFile(
    bucket: B2Bucket,
    key: string,
    body: Buffer | Uint8Array,
    contentType: string,
    options?: {
      cacheControl?: string;
      metadata?: Record<string, string>;
      skipTypeValidation?: boolean;
    },
  ): Promise<{ key: string; bucket: B2Bucket; url: string }> {
    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid file key');
    }

    if (
      !options?.skipTypeValidation &&
      !this.ALLOWED_MIME_TYPES.has(contentType)
    ) {
      throw new BadRequestException(`File type not allowed: ${contentType}`);
    }

    if (body instanceof Buffer && body.length > getMaxUploadBytes()) {
      throw new BadRequestException('File too large');
    }

    try {
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: options?.cacheControl || 'max-age=31536000',
        Metadata: options?.metadata,
      });

      await this.s3Client.send(command);

      const endpoint = this.configService.get<string>('B2_ENDPOINT');
      const baseUrl = endpoint ? endpoint.replace(/\/$/, '') : '';
      const url = `${baseUrl}/${bucket}/${key}`;

      return { key, bucket, url };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(`Failed to upload file: ${message}`);
    }
  }


  async getSignedDownloadUrl(
    bucket: B2Bucket,
    key: string,
    expiresInSeconds: number = 3600,
  ): Promise<string> {
    const safeExpiry = Math.min(expiresInSeconds, 86400);

    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid file key');
    }

    try {
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      });

      return await getSignedUrl(this.s3Client, command, {
        expiresIn: safeExpiry,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(
        `Failed to generate signed URL: ${message}`,
      );
    }
  }


  async getSignedUploadUrl(
    bucket: B2Bucket,
    key: string,
    contentType: string,
    expiresInSeconds: number = 3600,
  ): Promise<string> {
    const safeExpiry = Math.min(expiresInSeconds, 86400);

    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid file key');
    }

    try {
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
      });

      return await getSignedUrl(this.s3Client, command, {
        expiresIn: safeExpiry,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(
        `Failed to generate signed upload URL: ${message}`,
      );
    }
  }


  async deleteFile(bucket: B2Bucket, key: string): Promise<void> {
    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid file key');
    }

    try {
      const command = new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      });

      await this.s3Client.send(command);
    } catch (error) {
    }
  }


  async deleteMultipleFiles(bucket: B2Bucket, keys: string[]): Promise<void> {
    for (const key of keys) {
      await this.deleteFile(bucket, key);
    }
  }


  async fileExists(bucket: B2Bucket, key: string): Promise<boolean> {
    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid file key');
    }

    try {
      const command = new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      });

      await this.s3Client.send(command);
      return true;
    } catch (error) {
      const isNotFound = error instanceof Error && error.name === 'NotFound';
      if (isNotFound) {
        return false;
      }
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new BadRequestException(
        `Failed to check file existence: ${message}`,
      );
    }
  }


  async fileToBuffer(file: File): Promise<Buffer> {
    const arrayBuffer = await file.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }


  getPublicUrl(bucket: B2Bucket, key: string): string {
    const endpoint = this.configService.get<string>('B2_ENDPOINT');
    const baseUrl = endpoint ? endpoint.replace(/\/$/, '') : '';
    return `${baseUrl}/${bucket}/${key}`;
  }

  /** Get an object from B2 as a buffer (for proxy/attachment serving). */
  async getObjectBuffer(
    bucket: B2Bucket,
    key: string,
  ): Promise<{ buffer: Buffer; contentType?: string }> {
    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid key');
    }
    const command = new GetObjectCommand({ Bucket: bucket, Key: key });
    const result = await this.s3Client.send(command);
    if (!result.Body) {
      throw new BadRequestException('Empty object');
    }
    const chunks: Uint8Array[] = [];
    for await (const chunk of result.Body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    return {
      buffer,
      contentType: result.ContentType ?? undefined,
    };
  }

  /**
   * Stream an object from B2 without buffering the whole file.
   * Pass `rangeHeader` as the raw Range header value (e.g. bytes=0-1048575).
   */
  async getObjectStream(
    bucket: B2Bucket,
    key: string,
    rangeHeader?: string,
  ): Promise<{
    body: Readable;
    statusCode: number;
    contentType?: string;
    contentLength?: number;
    contentRange?: string;
    etag?: string;
  }> {
    if (key.includes('..') || key.startsWith('/')) {
      throw new BadRequestException('Invalid key');
    }
    const input: GetObjectCommandInput = { Bucket: bucket, Key: key };
    const trimmed = rangeHeader?.trim();
    if (trimmed && /^bytes=/i.test(trimmed)) {
      input.Range = trimmed;
    }
    try {
      const result = await this.s3Client.send(new GetObjectCommand(input));
      if (!result.Body) {
        throw new BadRequestException('Empty object');
      }
      const body = Readable.from(
        result.Body as AsyncIterable<Uint8Array>,
      );
      const httpStatus = result.$metadata?.httpStatusCode;
      const statusCode =
        httpStatus === 206 || result.ContentRange
          ? 206
          : httpStatus && httpStatus >= 200 && httpStatus < 300
            ? httpStatus
            : 200;
      return {
        body,
        statusCode,
        contentType: result.ContentType ?? undefined,
        contentLength:
          result.ContentLength !== undefined
            ? Number(result.ContentLength)
            : undefined,
        contentRange: result.ContentRange ?? undefined,
        etag: result.ETag ?? undefined,
      };
    } catch (err: unknown) {
      const code = (err as { name?: string })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        ?.$metadata?.httpStatusCode;
      if (code === 'InvalidRange' || status === 416) {
        throw new HttpException('', HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE);
      }
      throw err;
    }
  }
}
