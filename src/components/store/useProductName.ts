import { useTranslations } from 'next-intl'
import { isProductKey } from '@/constants/products'

/** Produto que já saiu do código aparece pela chave. */
export function useProductName() {
	const t = useTranslations('billing')
	return (productKey: string) => (isProductKey(productKey) ? t(`products.${productKey}.name`) : productKey)
}
