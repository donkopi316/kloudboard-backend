const ONE_GB = 1024 * 1024 * 1024;

/**
 * Maximum object size for a single PutObject (S3/B2). Multipart upload is required beyond this.
 * @see https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html
 */
export const MAX_SINGLE_PART_OBJECT_BYTES = 5 * ONE_GB;
