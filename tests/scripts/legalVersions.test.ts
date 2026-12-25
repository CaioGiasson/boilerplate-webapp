import { LEGAL_VERSIONS } from '@/constants/legal'

it('os scripts gravam as mesmas versões legais que o app', () => {
	expect(require('../../scripts/lib/legalVersions.cjs').LEGAL_VERSIONS).toEqual(LEGAL_VERSIONS)
})
