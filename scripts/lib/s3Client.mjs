import { S3Client } from '@aws-sdk/client-s3'
import { resolveStorageEndpoint } from '../../src/config/storageEndpoint.cjs'

export { defaultStoragePublicBaseUrl, PENDING_UPLOAD_PREFIX } from '../../src/config/storageEndpoint.cjs'

export function createS3Client({ endpoint, accessKeyId, secretAccessKey }) {
	const { url, pathStyle } = resolveStorageEndpoint(endpoint)
	return new S3Client({
		region: 'us-east-1',
		endpoint: url,
		forcePathStyle: pathStyle,
		credentials: { accessKeyId, secretAccessKey },
	})
}
