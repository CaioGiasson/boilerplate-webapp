import { S3Client } from '@aws-sdk/client-s3'
import { resolveStorageEndpoint } from '../../src/config/storageEndpoint.cjs'

export { defaultStoragePublicBaseUrl } from '../../src/config/storageEndpoint.cjs'

export function createS3Client({ endpoint, accessKeyId, secretAccessKey, region = 'us-east-1' }) {
	const { url, pathStyle } = resolveStorageEndpoint(endpoint)
	return new S3Client({
		region,
		endpoint: url,
		forcePathStyle: pathStyle,
		credentials: { accessKeyId, secretAccessKey },
	})
}
