// URL helpers so routes are defined in one place.
export const categoryPath = (category: string) => `/loans/${category}`;
export const productPath = (category: string, product: string) => `/loans/${category}/${product}`;
